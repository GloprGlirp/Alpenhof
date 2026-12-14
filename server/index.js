import express from 'express';
import http from 'http';
import crypto from 'crypto';
import path from 'path';
import { Server } from 'socket.io';
import { initStore, loadRoom, saveRoom, listSavedRooms } from './store.js';
import {
  FIELDS, VDEF, START_VEHICLES, START, PRICES, AGRO, ZONES, S, CELL, WORLD_BOUND, MAX_VEHICLES, DEALER_SLOTS,
  GROWTH_STEP_MIN, fieldCols, fieldRows, cellCenter,
} from '../shared/config.js';

const PORT = process.env.PORT || 3000;
const MAX_ROOMS = 50, MAX_PLAYERS = 8;
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);

const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self' ws: wss:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});
app.use('/vendor', express.static(path.resolve('node_modules/three/build'), { maxAge: '7d' }));
app.use('/shared', express.static(path.resolve('shared')));
app.use(express.static(path.resolve('public')));

// --- einfache Rate-Limits ---------------------------------------------------
function bucket(rate, burst) { return { t: Date.now(), tokens: burst, rate, burst }; }
function take(b, n = 1) {
  const now = Date.now(); b.tokens = Math.min(b.burst, b.tokens + (now - b.t) / 1000 * b.rate); b.t = now;
  if (b.tokens < n) return false; b.tokens -= n; return true;
}
const apiBuckets = new Map();
app.get('/api/rooms', async (req, res) => {
  const ip = req.socket.remoteAddress || '?';
  if (!apiBuckets.has(ip)) apiBuckets.set(ip, bucket(1, 5));
  if (!take(apiBuckets.get(ip))) return res.status(429).json({ error: 'Zu viele Anfragen' });
  const live = [...rooms.values()].filter((r) => r.d.public).map((r) => ({ code: r.d.code, name: r.d.name, online: r.online.size }));
  const saved = (await listSavedRooms()).filter((r) => r.public && !rooms.has(r.code)).map((r) => ({ code: r.code, name: r.name, online: 0 }));
  res.json([...live, ...saved].slice(0, 40));
});

// --- Hilfsfunktionen ---------------------------------------------------------
const CODE_ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from({ length: 6 }, () => CODE_ABC[crypto.randomInt(CODE_ABC.length)]).join('');
const newId = () => crypto.randomBytes(4).toString('hex');
const newToken = () => crypto.randomBytes(24).toString('hex');
function cleanName(s, fallback) {
  if (typeof s !== 'string') return fallback;
  s = s.normalize('NFKC').replace(/[^\p{L}\p{N} _.\-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 16);
  return s.length >= 2 ? s : fallback;
}
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const dist = (a, b, c, d) => Math.hypot(a - c, b - d);
const fwd = (rot) => ({ x: Math.sin(rot), z: Math.cos(rot) });
const left = (rot) => ({ x: Math.cos(rot), z: -Math.sin(rot) });

function freshRoomData(code, name, isPublic) {
  const fields = {};
  for (const f of FIELDS) fields[f.id] = { owner: f.owner, cells: String(f.init).repeat(fieldCols(f) * fieldRows(f)) };
  const vehicles = {};
  for (const v of START_VEHICLES) {
    const def = VDEF[v.type];
    vehicles[v.id] = { id: v.id, type: v.type, owner: 'hof', x: v.x, z: v.z, rot: v.rot, fuel: def.fuelCap ?? 0, fill: v.fill ?? 0,
      grain: {}, attached: null, attachedTo: null, lowered: false };
  }
  return { v: 2, code, name, public: isPublic, created: Date.now(), gameMin: 7 * 60 + 30, priceFactor: 1, hofMoney: START.hofMoney, players: {}, fields, vehicles };
}

// --- Raum --------------------------------------------------------------------
const rooms = new Map();
// Alte Spielstände an neue Map anpassen
function migrate(d) {
  for (const f of FIELDS) {
    const n = fieldCols(f) * fieldRows(f), cur = d.fields[f.id];
    if (!cur || cur.cells.length !== n) d.fields[f.id] = { owner: cur?.owner ?? f.owner, cells: String(f.init).repeat(n) };
  }
  for (const k of Object.keys(d.fields)) if (!FIELDS.some((f) => String(f.id) === k)) delete d.fields[k];
  for (const v of Object.values(d.vehicles)) { v.owner ??= 'hof'; if (Math.abs(v.x) > WORLD_BOUND || Math.abs(v.z) > WORLD_BOUND) { v.x = 0; v.z = 20; } }
  if ((d.v ?? 1) < 2) { d.hofMoney = Math.max(d.hofMoney, START.hofMoney); for (const p of Object.values(d.players)) p.money = Math.max(p.money, START.playerMoney); }
  d.v = 2; return d;
}

class Room {
  constructor(d) {
    migrate(d);
    this.d = d; this.online = new Map(); // socketId -> {token, id, x, z, rot, vid, lastPose, speed}
    this.dirty = false; this.emptySince = null;
    this.growthStep = Math.floor(d.gameMin / GROWTH_STEP_MIN);
    this.day = Math.floor(d.gameMin / 1440);
  }
  get ch() { return 'room:' + this.d.code; }
  playerById(id) { return Object.values(this.d.players).find((p) => p.id === id); }
  publicPlayers() { return Object.values(this.d.players).map((p) => ({ id: p.id, name: p.name, money: Math.round(p.money) })); }
  econ() { return { hofMoney: Math.round(this.d.hofMoney), players: this.publicPlayers(), price: +(PRICES.wheatBase * this.d.priceFactor).toFixed(3) }; }
  vehiclesPublic() {
    return Object.values(this.d.vehicles).map((v) => ({ id: v.id, type: v.type, owner: v.owner, x: +v.x.toFixed(2), z: +v.z.toFixed(2), rot: +v.rot.toFixed(3),
      fuel: Math.round(v.fuel), fill: Math.round(v.fill), grain: Math.round(Object.values(v.grain).reduce((a, b) => a + b, 0)),
      attached: v.attached, attachedTo: v.attachedTo, lowered: v.lowered, driver: this.driverOf(v.id), tip: v.tip || 0 }));
  }
  driverOf(vid) { for (const p of this.online.values()) if (p.vid === vid) return p.id; return null; }
  fullState() {
    const fields = {}; for (const [k, f] of Object.entries(this.d.fields)) fields[k] = { owner: f.owner, cells: f.cells };
    return { code: this.d.code, name: this.d.name, gameMin: this.d.gameMin, fields, vehicles: this.vehiclesPublic(), econ: this.econ() };
  }
  pay(owner, amount) {
    if (owner === 'hof') this.d.hofMoney += amount;
    else { const p = this.playerById(owner); if (p) p.money += amount; }
  }
  tick(dt) {
    if (this.online.size === 0) return;
    this.d.gameMin += dt; // TIME_SCALE 60: 1 s = 1 Spielminute
    const step = Math.floor(this.d.gameMin / GROWTH_STEP_MIN);
    if (step > this.growthStep) {
      this.growthStep = step;
      for (const [fid, f] of Object.entries(this.d.fields)) {
        let changed = false;
        const arr = f.cells.split('');
        for (let i = 0; i < arr.length; i++) { const s = +arr[i]; if (s >= S.SOWN && s < S.READY) { arr[i] = String(s + 1); changed = true; } }
        if (changed) { f.cells = arr.join(''); io.to(this.ch).emit('field', { fid: +fid, owner: f.owner, cells: f.cells }); }
      }
      this.dirty = true;
    }
    const day = Math.floor(this.d.gameMin / 1440);
    if (day > this.day) {
      this.day = day;
      this.d.priceFactor = Math.min(1.25, Math.max(0.8, this.d.priceFactor + (Math.random() - 0.5) * 0.12));
      io.to(this.ch).emit('econ', this.econ());
      io.to(this.ch).emit('toast', { msg: `Neuer Tag – Weizenpreis: ${(PRICES.wheatBase * this.d.priceFactor * 1000).toFixed(0)} €/t` });
    }
    for (const v of Object.values(this.d.vehicles)) {
      if (v.tip > 0) v.tip = Math.max(0, v.tip - dt);
    }
  }
}

async function getRoom(code) {
  if (rooms.has(code)) return rooms.get(code);
  const d = await loadRoom(code);
  if (!d) return null;
  if (rooms.has(code)) return rooms.get(code);
  const r = new Room(d); rooms.set(code, r); return r;
}

// --- Socket.io ---------------------------------------------------------------
const server = http.createServer(app);
const io = new Server(server, {
  maxHttpBufferSize: 16 * 1024,
  allowRequest: (req, cb) => {
    const origin = req.headers.origin;
    if (!origin) return cb(null, false);
    try {
      const host = new URL(origin).host;
      cb(null, host === req.headers.host || ALLOWED_ORIGINS.includes(origin));
    } catch { cb(null, false); }
  },
});

io.on('connection', (sock) => {
  const lim = bucket(60, 120), workLim = bucket(25, 40), chatLim = bucket(0.5, 3), joinLim = bucket(0.2, 3);
  let room = null, me = null;
  const on = (ev, fn, b = lim) => sock.on(ev, async (data, ack) => {
    if (!take(lim) || (b !== lim && !take(b))) return;
    try { await fn(data && typeof data === 'object' ? data : {}, typeof ack === 'function' ? ack : () => {}); }
    catch (e) { console.error(ev, e); }
  });
  const toast = (msg) => sock.emit('toast', { msg });
  const myV = () => (me?.vid ? room.d.vehicles[me.vid] : null);
  const myPlayer = () => room.d.players[me.token];
  const mayUse = (v) => v.owner === 'hof' || v.owner === me.id;
  const ownerName = (o) => (o === 'hof' ? 'dem Hof' : room.playerById(o)?.name || 'jemand anderem');

  on('create', async (data, ack) => {
    if (room) return ack({ error: 'Bereits in einem Raum' });
    if (rooms.size >= MAX_ROOMS) return ack({ error: 'Server voll' });
    let code; do { code = newCode(); } while (rooms.has(code) || (await loadRoom(code)));
    const r = new Room(freshRoomData(code, cleanName(data.roomName, 'Hof ' + code), data.public === true));
    rooms.set(code, r); await saveRoom(code, r.d);
    ack({ code });
  }, joinLim);

  on('join', async (data, ack) => {
    if (room) return ack({ error: 'Bereits in einem Raum' });
    const code = typeof data.code === 'string' ? data.code.toUpperCase().trim() : '';
    if (!/^[A-Z0-9]{6}$/.test(code)) return ack({ error: 'Ungültiger Raumcode' });
    const r = await getRoom(code);
    if (!r) return ack({ error: 'Raum nicht gefunden' });
    if (r.online.size >= MAX_PLAYERS) return ack({ error: 'Raum ist voll (max. 8)' });
    let token = typeof data.token === 'string' && /^[0-9a-f]{48}$/.test(data.token) && r.d.players[data.token] ? data.token : null;
    for (const p of r.online.values()) if (p.token === token) token = null; // schon online -> neuer Spieler
    const name = cleanName(data.name, 'Bauer' + crypto.randomInt(100, 999));
    if (!token) { token = newToken(); r.d.players[token] = { id: newId(), name, money: START.playerMoney }; }
    else r.d.players[token].name = name;
    const pl = r.d.players[token];
    room = r;
    me = { token, id: pl.id, x: 4 + Math.random() * 4, z: 30, rot: 0, vid: null, lastPose: Date.now(), speed: 0 };
    r.online.set(sock.id, me); r.emptySince = null; r.dirty = true;
    sock.join(r.ch);
    io.to(r.ch).emit('econ', r.econ());
    sock.to(r.ch).emit('toast', { msg: `${pl.name} ist beigetreten` });
    ack({ ok: true, token, id: pl.id, state: r.fullState(), spawn: { x: me.x, z: me.z } });
  }, joinLim);

  on('pose', (d) => {
    if (!room) return;
    const now = Date.now(), dt = Math.max(0.03, Math.min(1, (now - me.lastPose) / 1000));
    me.lastPose = now;
    const x = num(d.x), z = num(d.z), rot = num(d.rot);
    if (x === null || z === null || rot === null || Math.abs(x) > WORLD_BOUND + 30 || Math.abs(z) > WORLD_BOUND + 30) return;
    const v = myV();
    const ox = v ? v.x : me.x, oz = v ? v.z : me.z;
    const maxS = v ? VDEF[v.type].maxSpeed : 8;
    const moved = dist(x, z, ox, oz);
    if (moved > maxS * dt * 1.6 + 1.5 || (v && v.fuel <= 0 && moved > 0.3)) {
      return sock.emit('force', { x: ox, z: oz, rot: v ? v.rot : me.rot, fuelEmpty: !!(v && v.fuel <= 0) });
    }
    me.speed = me.speed * 0.6 + (moved / dt) * 0.4;
    if (v) {
      const def = VDEF[v.type];
      const att = v.attached ? room.d.vehicles[v.attached] : null;
      const working = (v.type === 'combine' && v.lowered) || (att && att.lowered);
      v.fuel = Math.max(0, v.fuel - moved * (working ? 0.0055 : 0.0004) - dt * 0.0008);
      v.x = x; v.z = z; v.rot = rot; me.x = x; me.z = z;
      if (att && d.att) {
        const ax = num(d.att.x), az = num(d.att.z), ar = num(d.att.rot);
        if (ax !== null && az !== null && ar !== null && dist(ax, az, x, z) < def.len / 2 + VDEF[att.type].len + 3) { att.x = ax; att.z = az; att.rot = ar; }
      }
    } else { me.x = x; me.z = z; me.rot = rot; }
  });

  on('enter', (d, ack) => {
    if (!room || me.vid) return;
    const v = room.d.vehicles[d.vid];
    if (!v || !['tractor', 'combine'].includes(VDEF[v.type].kind)) return;
    if (room.driverOf(v.id)) return toast('Fahrzeug ist besetzt');
    if (!mayUse(v)) return toast(`Gehört ${ownerName(v.owner)} (privat)`);
    if (dist(me.x, me.z, v.x, v.z) > 6) return toast('Zu weit entfernt');
    me.vid = v.id; me.lastPose = Date.now(); me.speed = 0;
    ack({ ok: true });
  });

  on('exit', (d, ack) => {
    if (!room || !me.vid) return;
    const v = myV(); const l = left(v.rot);
    me.x = v.x + l.x * (VDEF[v.type].wid / 2 + 1.2); me.z = v.z + l.z * (VDEF[v.type].wid / 2 + 1.2);
    me.vid = null; room.dirty = true;
    ack({ ok: true, x: me.x, z: me.z });
  });

  on('attach', () => {
    const v = room && myV(); if (!v || VDEF[v.type].kind !== 'tractor') return;
    if (v.attached) { // abkoppeln
      const a = room.d.vehicles[v.attached]; a.attachedTo = null; a.lowered = false; v.attached = null; room.dirty = true;
      return toast(`${VDEF[a.type].name} abgekoppelt`);
    }
    const f = fwd(v.rot), hx = v.x - f.x * VDEF[v.type].len / 2, hz = v.z - f.z * VDEF[v.type].len / 2;
    let best = null, bd = 3.5;
    for (const a of Object.values(room.d.vehicles)) {
      const k = VDEF[a.type].kind; if (!['plough', 'drill', 'trailer'].includes(k) || a.attachedTo || !mayUse(a)) continue;
      const af = fwd(a.rot), ax = a.x + af.x * VDEF[a.type].len / 2, az = a.z + af.z * VDEF[a.type].len / 2;
      const dd = dist(hx, hz, ax, az); if (dd < bd) { bd = dd; best = a; }
    }
    if (!best) return toast('Kein Gerät an der Heckhydraulik (rückwärts an die Deichsel/den Dreipunkt fahren)');
    best.attachedTo = v.id; v.attached = best.id; room.dirty = true;
    toast(`${VDEF[best.type].name} angekoppelt`);
  });

  on('lower', () => {
    const v = room && myV(); if (!v) return;
    if (v.type === 'combine') { v.lowered = !v.lowered; return; }
    const a = v.attached && room.d.vehicles[v.attached];
    if (!a || !['plough', 'drill'].includes(VDEF[a.type].kind)) return toast('Kein absenkbares Gerät angebaut');
    if (!a.lowered && VDEF[v.type].power < VDEF[a.type].minPower) return toast(`Zu wenig Leistung: ${VDEF[a.type].name} braucht ${VDEF[a.type].minPower} PS`);
    a.lowered = !a.lowered;
  });

  on('work', (d) => {
    const v = room && myV(); if (!v) return;
    const fdef = FIELDS.find((f) => f.id === d.fid); const fst = fdef && room.d.fields[fdef.id];
    if (!fst || !Array.isArray(d.cells) || d.cells.length === 0 || d.cells.length > 80) return;
    if (fst.owner !== 'hof' && fst.owner !== me.id) return toast('Dieses Feld gehört dir nicht');
    let tool, kind;
    if (v.type === 'combine') { if (!v.lowered) return; tool = v; kind = 'combine'; }
    else { const a = v.attached && room.d.vehicles[v.attached]; if (!a || !a.lowered) return; tool = a; kind = VDEF[a.type].kind; }
    const def = VDEF[tool.type];
    if (me.speed > def.workSpeed * 1.4 + 0.5) return toast(`Zu schnell! Max. ${Math.round(def.workSpeed * 3.6)} km/h beim Arbeiten`);
    let tx = tool.x, tz = tool.z;
    if (kind === 'combine') { const f = fwd(v.rot); tx += f.x * 4.6; tz += f.z * 4.6; }
    const total = fieldCols(fdef) * fieldRows(fdef);
    const arr = fst.cells.split(''); const changes = [];
    const cellKg = CELL * CELL;
    for (const i of d.cells) {
      if (!Number.isInteger(i) || i < 0 || i >= total) continue;
      const c = cellCenter(fdef, i);
      if (dist(c.x, c.z, tx, tz) > def.workWidth / 2 + 5) continue;
      const s = +arr[i];
      if (kind === 'plough' && s === S.STUBBLE) { arr[i] = String(S.PLOUGHED); changes.push(i); }
      else if (kind === 'drill' && s === S.PLOUGHED) {
        const need = AGRO.seedRate * cellKg; if (tool.fill < need) { toast('Saatgut leer – am Hof nachfüllen (R)'); break; }
        tool.fill -= need; arr[i] = String(S.SOWN); changes.push(i);
      } else if (kind === 'combine' && s === S.READY) {
        const kg = AGRO.yieldPerM2 * cellKg * (0.92 + Math.random() * 0.16);
        const inTank = Object.values(v.grain).reduce((a, b) => a + b, 0);
        if (inTank + kg > def.tankCap) { toast('Korntank voll – auf Anhänger überladen (U)'); break; }
        const owner = fst.owner; v.grain[owner] = (v.grain[owner] || 0) + kg; v.fill = inTank + kg;
        arr[i] = String(S.STUBBLE); changes.push(i);
      }
    }
    if (changes.length) {
      fst.cells = arr.join(''); room.dirty = true;
      io.to(room.ch).emit('cells', { fid: fdef.id, s: +arr[changes[0]], idx: changes });
    }
  }, workLim);

  on('unload', () => {
    const v = room && myV(); if (!v || v.type !== 'combine') return;
    const l = left(v.rot), px = v.x + l.x * 6, pz = v.z + l.z * 6;
    const tr = Object.values(room.d.vehicles).find((t) => VDEF[t.type].kind === 'trailer' && dist(t.x, t.z, px, pz) < 6);
    if (!tr) return toast('Kein Anhänger unter dem Abtankrohr (links neben dem Mähdrescher)');
    const space = VDEF[tr.type].cap - Object.values(tr.grain).reduce((a, b) => a + b, 0);
    const inTank = Object.values(v.grain).reduce((a, b) => a + b, 0);
    if (inTank <= 0) return toast('Korntank ist leer');
    const ratio = Math.min(1, space / inTank);
    for (const [o, kg] of Object.entries(v.grain)) { const m = kg * ratio; tr.grain[o] = (tr.grain[o] || 0) + m; v.grain[o] = kg - m; if (v.grain[o] < 0.5) delete v.grain[o]; }
    v.fill = Object.values(v.grain).reduce((a, b) => a + b, 0); room.dirty = true;
    toast(`${Math.round(inTank * ratio).toLocaleString('de-AT')} kg Weizen überladen${ratio < 1 ? ' – Anhänger voll!' : ''}`);
  });

  on('sell', () => {
    const v = room && myV(); if (!v) return;
    const tr = v.attached && room.d.vehicles[v.attached];
    if (!tr || VDEF[tr.type].kind !== 'trailer') return toast('Kein Anhänger angekoppelt');
    const z = ZONES.grainSell; if (dist(tr.x, tr.z, z.x, z.z) > z.r + 4) return toast('Zum Abkippen in die Getreideannahme fahren');
    const price = PRICES.wheatBase * room.d.priceFactor; let total = 0, kgAll = 0;
    for (const [o, kg] of Object.entries(tr.grain)) { room.pay(o, kg * price); total += kg * price; kgAll += kg; }
    if (kgAll <= 0) return toast('Anhänger ist leer');
    tr.grain = {}; tr.tip = 4; room.dirty = true;
    io.to(room.ch).emit('econ', room.econ());
    io.to(room.ch).emit('toast', { msg: `${myPlayer().name} verkauft ${(kgAll / 1000).toFixed(2)} t Weizen für ${Math.round(total).toLocaleString('de-AT')} €` });
  });

  on('refill', () => {
    const v = room && myV(); if (!v) return;
    const z = ZONES.farmRefill; if (dist(v.x, v.z, z.x, z.z) > z.r + 3) return toast('Zum Nachfüllen zur Hof-Tankstelle fahren');
    const p = myPlayer(); let cost = 0;
    const payFor = (amount) => { const fromHof = Math.min(amount, room.d.hofMoney); room.d.hofMoney -= fromHof; const rest = amount - fromHof; const fromMe = Math.min(rest, p.money); p.money -= fromMe; return fromHof + fromMe; };
    const fuelNeed = VDEF[v.type].fuelCap - v.fuel;
    if (fuelNeed > 1) { const paid = payFor(fuelNeed * PRICES.fuelPerL); v.fuel += paid / PRICES.fuelPerL; cost += paid; }
    const a = v.attached && room.d.vehicles[v.attached];
    if (a && VDEF[a.type].kind === 'drill') { const need = VDEF[a.type].seedCap - a.fill; if (need > 1) { const paid = payFor(need * PRICES.seedPerKg); a.fill += paid / PRICES.seedPerKg; cost += paid; } }
    room.dirty = true; io.to(room.ch).emit('econ', room.econ());
    toast(cost > 0 ? `Nachgefüllt für ${Math.round(cost).toLocaleString('de-AT')} € (zuerst aus der Hofkasse)` : 'Schon voll');
  });

  on('buyField', (d) => {
    if (!room) return;
    const fdef = FIELDS.find((f) => f.id === d.fid); const fst = fdef && room.d.fields[fdef.id];
    if (!fst || fst.owner) return toast('Feld ist nicht zu verkaufen');
    const price = Math.round(fdef.w * fdef.d * PRICES.landPerM2); const p = myPlayer();
    if (d.from === 'hof') { if (room.d.hofMoney < price) return toast('Zu wenig Geld in der Hofkasse'); room.d.hofMoney -= price; fst.owner = 'hof'; }
    else { if (p.money < price) return toast('Zu wenig Geld'); p.money -= price; fst.owner = me.id; }
    room.dirty = true;
    io.to(room.ch).emit('field', { fid: fdef.id, owner: fst.owner, cells: fst.cells });
    io.to(room.ch).emit('econ', room.econ());
    io.to(room.ch).emit('toast', { msg: `${p.name} kauft Feld ${fdef.id} ${d.from === 'hof' ? 'für den Hof' : 'privat'} (${price.toLocaleString('de-AT')} €)` });
  });

  on('buyVehicle', (d) => {
    if (!room) return;
    const def = typeof d.type === 'string' && Object.hasOwn(VDEF, d.type) ? VDEF[d.type] : null;
    if (!def) return toast('Unbekanntes Fahrzeug');
    if (Object.keys(room.d.vehicles).length >= MAX_VEHICLES) return toast(`Maximal ${MAX_VEHICLES} Fahrzeuge pro Hof`);
    const slot = DEALER_SLOTS.find(([x, z]) => !Object.values(room.d.vehicles).some((v) => dist(v.x, v.z, x, z) < 6));
    if (!slot) return toast('Händlerplatz voll – erst Fahrzeuge abholen');
    const p = myPlayer();
    if (d.from === 'hof') { if (room.d.hofMoney < def.price) return toast('Zu wenig Geld in der Hofkasse'); room.d.hofMoney -= def.price; }
    else { if (p.money < def.price) return toast('Zu wenig Geld auf deinem Konto'); p.money -= def.price; }
    let id; do { id = 'v' + newId(); } while (room.d.vehicles[id]);
    room.d.vehicles[id] = { id, type: d.type, owner: d.from === 'hof' ? 'hof' : me.id, x: slot[0], z: slot[1], rot: Math.PI / 2,
      fuel: def.fuelCap ?? 0, fill: 0, grain: {}, attached: null, attachedTo: null, lowered: false };
    room.dirty = true;
    io.to(room.ch).emit('econ', room.econ());
    io.to(room.ch).emit('toast', { msg: `${p.name} kauft ${def.name} ${d.from === 'hof' ? 'für den Hof' : 'privat'} – abholbereit bei Landtechnik Hinterberger` });
  });

  on('deposit', (d) => {
    if (!room) return; const p = myPlayer(); const a = num(d.amount);
    if (a === null || !Number.isInteger(a) || a <= 0 || a > p.money) return toast('Ungültiger Betrag');
    p.money -= a; room.d.hofMoney += a; room.dirty = true;
    io.to(room.ch).emit('econ', room.econ());
    io.to(room.ch).emit('toast', { msg: `${p.name} zahlt ${a.toLocaleString('de-AT')} € in die Hofkasse ein` });
  });

  on('chat', (d) => {
    if (!room || typeof d.text !== 'string') return;
    const t = d.text.normalize('NFKC').replace(/[\u0000-\u001f\u007f​-‏‪-‮⁦-⁩]/g, '').trim().slice(0, 140);
    if (t) io.to(room.ch).emit('chat', { from: myPlayer().name, text: t });
  }, chatLim);

  sock.on('disconnect', () => {
    if (!room) return;
    room.online.delete(sock.id); room.dirty = true;
    io.to(room.ch).emit('left', { id: me.id });
    if (room.online.size === 0) room.emptySince = Date.now();
  });
});

// --- Schleifen -----------------------------------------------------------------
let last = Date.now();
setInterval(() => {
  const now = Date.now(), dt = (now - last) / 1000; last = now;
  for (const r of rooms.values()) {
    r.tick(dt);
    if (r.online.size === 0) continue;
    const players = [...r.online.values()].map((p) => ({ id: p.id, name: r.d.players[p.token].name, x: +p.x.toFixed(2), z: +p.z.toFixed(2), rot: +p.rot.toFixed(3), vid: p.vid }));
    io.to(r.ch).volatile.emit('snap', { t: r.d.gameMin, players, vehicles: r.vehiclesPublic() });
  }
}, 100);

setInterval(async () => {
  for (const [code, r] of rooms) {
    if (r.dirty) { r.dirty = false; try { await saveRoom(code, r.d); } catch (e) { console.error('save', e); r.dirty = true; } }
    if (r.online.size === 0 && r.emptySince && Date.now() - r.emptySince > 60000 && !r.dirty) rooms.delete(code);
  }
}, 15000);

await initStore();
server.listen(PORT, () => console.log(`Alpenhof läuft auf http://localhost:${PORT}`));

