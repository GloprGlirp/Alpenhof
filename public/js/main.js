import * as THREE from '/vendor/three.module.js';
import { io } from '/socket.io/socket.io.esm.min.js';
import {
  FIELDS, VDEF, ZONES, BLOCKERS, S, STATE_NAMES, PRICES, CELL, ROADS, WORLD_BOUND,
  DRIVABLE, MOUNTED, TOWED, SHOP_CATS, FORESTS, VINEYARDS, VINE_STATES, VINE_READY, VINE_ROW, TREES,
  fieldAt, cellsUnderTool, fmtMoney, sampleRoad, forestAt, forestArea, vineAt, vineArea, vineCellsUnderTool,
} from '/shared/config.js';
import * as Mdl from './models.js';
import { FarmNPC } from './npc.js';
import { buildWorld, buildEnv, buildScenery, FieldView, ForestView, PileView, VineyardView, cows } from './world.js';

const $ = (id) => document.getElementById(id);
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };

// ---------------------------------------------------------------- Lobby
const sock = io({ transports: ['websocket'], autoConnect: true });
$('name').value = store.get('alpenhof_name') || '';
async function loadRooms() {
  const ul = $('roomList');
  try {
    const list = await (await fetch('/api/rooms')).json();
    ul.replaceChildren();
    if (!Array.isArray(list) || !list.length) { ul.append(el('li', 'Noch keine offenen Räume', 'muted')); return; }
    for (const r of list) {
      const li = el('li'); li.append(el('span', r.name), el('span', `${r.code} · ${r.online} online`, 'muted'));
      li.onclick = () => joinRoom(r.code); ul.append(li);
    }
  } catch { ul.replaceChildren(el('li', 'Raumliste nicht verfügbar', 'muted')); }
}
loadRooms();
const joinParam = new URLSearchParams(location.search).get('join');
if (joinParam && /^[A-Za-z0-9]{6}$/.test(joinParam)) {
  $('code').value = joinParam.toUpperCase();
  $('lobbyErr').textContent = '';
  const hint = el('p', `Einladung zum Hof ${joinParam.toUpperCase()} – Namen eingeben und „Beitreten“ drücken.`, 'invite'); $('lobby').insertBefore(hint, $('lobby').children[2]);
  setTimeout(() => $('name').focus(), 50);
}
const lobbyErr = (m) => { $('lobbyErr').textContent = m || ''; };
$('createBtn').onclick = () => {
  lobbyErr();
  sock.emit('create', { roomName: $('roomName').value, public: $('public').checked }, (res) => { if (res?.error) return lobbyErr(res.error); joinRoom(res.code); });
};
$('joinBtn').onclick = () => joinRoom($('code').value);
$('code').addEventListener('keydown', (e) => { if (e.key === 'Enter') joinRoom($('code').value); });
function joinRoom(code) {
  code = String(code || '').toUpperCase().trim();
  const name = $('name').value.trim(); store.set('alpenhof_name', name);
  sock.emit('join', { code, name, token: store.get('alpenhof_tok_' + code) }, (res) => {
    if (!res || res.error) return lobbyErr(res?.error || 'Fehler beim Beitreten');
    store.set('alpenhof_tok_' + code, res.token);
    startGame(res);
  });
}

// ---------------------------------------------------------------- Szene
let renderer, scene, camera, sunLight, hemiLight;
const fields = new Map(), vehicles = new Map(), others = new Map(), vineyards = new Map();
let forest, piles, npc, forestOwners = {};
const me = { id: null, x: 0, z: 0, rot: 0, vid: null, obj: null, walk: 0 };
const drive = { speed: 0, steer: 0, fuelEmpty: false };
let econ = { hofMoney: 0, players: [], price: PRICES.wheatBase }, gameMin = 360, roomCode = '';
const cam = { yaw: Math.PI, pitch: 0.38, dist: 9, drag: false, lastDrag: 0 };
const keys = new Set();

function startGame(res) {
  document.activeElement?.blur(); $('lobby').classList.add('hidden'); $('hud').classList.remove('hidden');
  me.id = res.id; roomCode = res.state.code; $('roomCode').textContent = roomCode;
  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5)); renderer.setSize(innerWidth, innerHeight);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
  $('app').append(renderer.domElement);
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.2, 4000);
  const w = buildWorld(scene); sunLight = w.sun; hemiLight = w.hemi; buildEnv(renderer, scene); buildScenery(scene);
  for (const f of FIELDS) fields.set(f.id, new FieldView(scene, f));
  for (const v of VINEYARDS) vineyards.set(v.id, new VineyardView(scene, v));
  forest = new ForestView(scene); piles = new PileView(scene); npc = new FarmNPC(scene);
  applyState(res.state);
  me.x = res.spawn.x; me.z = res.spawn.z; me.rot = Math.PI;
  me.obj = Mdl.farmer(playerLook(res.id)); scene.add(me.obj);
  addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });
  setupInput();
  toast('Willkommen am Alpenhof! H = Hilfe. Raumcode zum Einladen: ' + roomCode);
  requestAnimationFrame(loop);
}

function applyState(st) {
  gameMin = st.gameMin;
  for (const [fid, f] of Object.entries(st.fields)) fields.get(+fid)?.setAll(f.cells, f.owner);
  for (const v of st.vehicles) upsertVehicle(v, true);
  forestOwners = st.forests; for (const id of st.felled) forest.set(id, true); piles.set(st.piles);
  for (const [id, v] of Object.entries(st.vineyards)) vineyards.get(+id)?.setAll(v);
  econ = st.econ; renderEcon();
}

function makeVehicleObj(type) {
  const def = VDEF[type];
  let o;
  switch (def.kind) {
    case 'tractor': return Mdl.tractor(def.color, def.scale, def.variant);
    case 'combine': return Mdl.combine();
    case 'harvester': return Mdl.harvester();
    case 'forwarder': return Mdl.forwarder();
    case 'grapeharvester': return Mdl.grapeHarvester();
    case 'plough': o = def.model === 'cultivator' ? Mdl.cultivator() : Mdl.plough(); break;
    case 'drill': o = Mdl.drill(); break;
    case 'trailer': o = Mdl.trailer(); break;
    case 'woodtrailer': o = Mdl.woodtrailer(); break;
    case 'vinemulch': o = Mdl.vineMulcher(); break;
    case 'vinespray': o = Mdl.vineSprayer(); break;
    case 'vinetrim': o = Mdl.vineTrimmer(); break;
  }
  if (def.scale) o.scale.set(...def.scale);
  return o;
}
function upsertVehicle(s, snapPose) {
  let v = vehicles.get(s.id);
  if (!v) {
    v = { id: s.id, type: s.type, def: VDEF[s.type], obj: makeVehicleObj(s.type), x: s.x, z: s.z, rot: s.rot, tx: s.x, tz: s.z, trot: s.rot, px: s.x, pz: s.z, prot: s.rot, steer: 0, pipeT: 0, lastGrain: 0 };
    scene.add(v.obj); vehicles.set(s.id, v);
  }
  const mine = me.vid && (s.id === me.vid || s.attachedTo === me.vid);
  if (!mine || snapPose) { v.tx = s.x; v.tz = s.z; v.trot = s.rot; if (snapPose) { v.x = s.x; v.z = s.z; v.rot = s.rot; } }
  if (['combine', 'grapeharvester'].includes(v.def.kind) && s.grain < v.lastGrain - 1) v.pipeT = 3;
  if (['forwarder', 'woodtrailer'].includes(v.def.kind) && s.grain > v.lastGrain + 0.05) v.craneT = 2.2;
  v.lastGrain = s.grain;
  Object.assign(v, { owner: s.owner, ctype: s.ctype, fuel: s.fuel, fill: s.fill, grain: s.grain, attached: s.attached, attachedTo: s.attachedTo, lowered: s.lowered, driver: s.driver, tip: s.tip });
  return v;
}

// ---------------------------------------------------------------- Netz
sock.on('snap', (d) => {
  if (!scene) return;
  gameMin = d.t;
  for (const v of d.vehicles) upsertVehicle(v, false);
  const seen = new Set();
  for (const p of d.players) {
    if (p.id === me.id) continue; seen.add(p.id);
    let o = others.get(p.id);
    if (!o) { o = { obj: Mdl.farmer(playerLook(p.id)), label: nameSprite(p.name), x: p.x, z: p.z, rot: p.rot, walk: 0 }; o.obj.add(o.label); scene.add(o.obj); others.set(p.id, o); }
    Object.assign(o, { tx: p.x, tz: p.z, trot: p.rot, vid: p.vid, name: p.name });
  }
  for (const [id, o] of others) if (!seen.has(id)) { scene.remove(o.obj); others.delete(id); }
});
sock.on('left', (d) => { const o = others.get(d.id); if (o) { scene.remove(o.obj); others.delete(d.id); } });
sock.on('field', (d) => { fields.get(d.fid)?.setAll(d.cells, d.owner); if (shopOpen()) renderShop(); });
sock.on('cells', (d) => fields.get(d.fid)?.setCells(d.idx, d.s));
sock.on('trees', (d) => {
  for (const id of d.felled || []) forest.set(id, true);
  for (const id of d.regrow || []) forest.set(id, false);
  if (d.by && vehicles.get(d.by)) { const v = vehicles.get(d.by), t = TREES[d.felled[0]]; v.craneT = 3; v.craneTarget = Math.atan2(t.x - v.x, t.z - v.z) - v.rot; }
});
sock.on('piles', (d) => piles.set(d));
sock.on('vineyard', (d) => vineyards.get(d.vy)?.setAll(d));
sock.on('vcells', (d) => vineyards.get(d.vy)?.setCells(d.idx, d.s, d.b));
sock.on('land', (d) => { forestOwners = d.forests; for (const [id, v] of Object.entries(d.vineyards)) { const vv = vineyards.get(+id); if (vv) vv.owner = v.owner; } if (shopOpen()) renderShop(); });
sock.on('econ', (d) => { econ = d; renderEcon(); if (shopOpen()) renderShop(); });
sock.on('toast', (d) => toast(d.msg));
sock.on('chat', (d) => { const line = el('div'); line.append(el('b', d.from + ': '), el('span', d.text)); $('chatLog').append(line); while ($('chatLog').children.length > 8) $('chatLog').firstChild.remove(); setTimeout(() => line.remove(), 60000); });
sock.on('force', (d) => {
  if (me.vid) { const v = vehicles.get(me.vid); v.x = d.x; v.z = d.z; v.rot = d.rot; drive.speed = 0; drive.fuelEmpty = !!d.fuelEmpty; if (d.fuelEmpty) toast('Tank leer! Mit Fahrzeug zur Hof-Tankstelle schleppen… (R zum Tanken, wenn in der Zone)'); }
  else { me.x = d.x; me.z = d.z; }
});
sock.on('disconnect', () => toast('Verbindung verloren – Seite neu laden'));

function toast(msg) { const d = el('div', msg); $('toasts').append(d); setTimeout(() => d.remove(), 4600); while ($('toasts').children.length > 5) $('toasts').firstChild.remove(); }

// Jeder Spieler bekommt anhand seiner ID ein eigenes Outfit
const OVERALLS = [0x2a4f8a, 0x3d5a2a, 0x6b3a1e, 0x4a4a52, 0x7a2a2a, 0x2a5a5a];
const SHIRTS = [['#b8322a', '#5a1410'], ['#2a5a9a', '#10284a'], ['#3a7a3a', '#143814'], ['#c8a032', '#5a4410'], ['#7a3a8a', '#301438']];
const HATS = ['cap', 'tracht', 'cap', 'none'];
function playerLook(id) {
  let h = 0; for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return { overall: OVERALLS[h % OVERALLS.length], shirt: SHIRTS[(h >> 3) % SHIRTS.length], hat: HATS[(h >> 6) % HATS.length], hatColor: [0x2d5a27, 0x8a1c1c, 0x1f3f6b][(h >> 8) % 3], hair: [0x3a2414, 0x7a5a2a, 0x1a1a1a, 0xb08a4a][(h >> 10) % 4], skin: [0xe2b58f, 0xd09a74, 0xf0c8a8, 0xa8754f][(h >> 12) % 4] };
}
function hofHectares() {
  let m2 = 0;
  for (const f of FIELDS) if (fields.get(f.id)?.owner === 'hof') m2 += f.w * f.d;
  for (const v of VINEYARDS) if (vineyards.get(v.id)?.owner === 'hof') m2 += vineArea(v);
  for (const f of FORESTS) if (forestOwners[f.id]?.owner === 'hof') m2 += forestArea(f);
  return m2 / 10000;
}
function nameSprite(name) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64; const x = c.getContext('2d');
  x.fillStyle = 'rgba(0,0,0,0.5)'; x.fillRect(0, 8, 256, 48); x.fillStyle = '#fff'; x.font = 'bold 30px system-ui'; x.textAlign = 'center'; x.fillText(name, 128, 43);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false })); s.scale.set(2.4, 0.6, 1); s.position.y = 2.4; return s;
}

// ---------------------------------------------------------------- Eingabe
let chatOpen = false;
function setupInput() {
  addEventListener('keydown', (e) => {
    if (chatOpen) { if (e.key === 'Enter') { const t = $('chatIn').value.trim(); if (t) sock.emit('chat', { text: t }); closeChat(); } else if (e.key === 'Escape') closeChat(); return; }
    if (e.target.tagName === 'INPUT') return;
    const k = e.key.toLowerCase(); keys.add(k);
    if (e.repeat) return;
    if (k === 'e') toggleVehicle();
    else if (k === 'q' && me.vid) sock.emit('attach', {});
    else if (k === 'v' && me.vid) sock.emit('lower', {});
    else if (k === 'u' && me.vid) sock.emit('unload', {});
    else if (k === 'k' && me.vid) sock.emit('sell', {});
    else if (k === 'r' && me.vid) sock.emit('refill', {});
    else if (k === 'f' && me.vid) forestAction();
    else if (k === 'f' && !me.vid) { const t = forest.near(me.x, me.z, 3.8)[0]; if (t) { sock.emit('fell', { tid: t.id }); toast('Motorsäge läuft…'); } }
    else if (k === 'b') buyCurrentField('me');
    else if (k === 'g') deposit();
    else if (k === 'h') $('help').classList.toggle('hidden');
    else if (k === 'm') $('bigmap').classList.toggle('hidden');
    else if (k === 'l') toggleShop();
    else if (k === 'i') toggleInvite();
    else if (k === 'escape') { $('shop').classList.add('hidden'); $('invite').classList.add('hidden'); }
    else if (k === 't' || k === 'enter') { e.preventDefault(); chatOpen = true; $('chatIn').classList.remove('hidden'); $('chatIn').focus(); }
  });
  addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
  addEventListener('blur', () => keys.clear());
  const cv = renderer.domElement;
  cv.addEventListener('pointerdown', (e) => { cam.drag = true; cv.setPointerCapture(e.pointerId); });
  cv.addEventListener('pointerup', () => { cam.drag = false; });
  cv.addEventListener('pointermove', (e) => { if (!cam.drag) return; cam.yaw -= e.movementX * 0.005; cam.pitch = Math.min(1.3, Math.max(0.05, cam.pitch + e.movementY * 0.004)); cam.lastDrag = performance.now(); });
  cv.addEventListener('wheel', (e) => { cam.dist = Math.min(70, Math.max(3, cam.dist * (e.deltaY > 0 ? 1.1 : 0.9))); }, { passive: true });
  $('bigmap').onclick = () => $('bigmap').classList.add('hidden');
  $('shopBtn').onclick = toggleShop; $('inviteBtn').onclick = toggleInvite;
  $('shopClose').onclick = () => $('shop').classList.add('hidden'); $('inviteClose').onclick = () => $('invite').classList.add('hidden');
  $('copyLink').onclick = async () => { try { await navigator.clipboard.writeText(inviteLink()); toast('Einladungslink kopiert'); } catch { $('inviteLink').select(); toast('Mit Cmd/Strg+C kopieren'); } };
  for (const t of document.querySelectorAll('#shop [data-tab]')) t.onclick = () => { shopTab = t.dataset.tab; renderShop(); };
}
function closeChat() { chatOpen = false; $('chatIn').value = ''; $('chatIn').blur(); $('chatIn').classList.add('hidden'); }

function nearestEnterable() {
  let best = null, bd = 1e9;
  for (const v of vehicles.values()) {
    if (!DRIVABLE.includes(v.def.kind) || v.driver || (v.owner !== 'hof' && v.owner !== me.id)) continue;
    const d = Math.hypot(v.x - me.x, v.z - me.z); const lim = v.def.kind === 'tractor' ? 4.5 : 6;
    if (d < lim && d < bd) { bd = d; best = v; }
  }
  return best;
}
function toggleVehicle() {
  if (me.vid) {
    sock.emit('exit', {}, (r) => { if (!r?.ok) return; me.vid = null; me.x = r.x; me.z = r.z; drive.speed = 0; me.obj.visible = true; cam.dist = 9; });
  } else {
    const v = nearestEnterable(); if (!v) return;
    sock.emit('enter', { vid: v.id }, (r) => {
      if (!r?.ok) return; me.vid = v.id; drive.speed = 0; drive.steer = 0; drive.fuelEmpty = false; me.obj.visible = false;
      cam.dist = v.def.kind === 'tractor' ? 13 : 20; cam.yaw = v.rot; cam.pitch = 0.35;
    });
  }
}
function forestAction() {
  const v = vehicles.get(me.vid);
  if (v.def.kind === 'harvester') {
    const t = forest.near(v.x, v.z, v.def.reach).sort((a, b) => Math.hypot(a.x - v.x, a.z - v.z) - Math.hypot(b.x - v.x, b.z - v.z))[0];
    if (!t) return toast('Kein Baum in Kranreichweite (11 m)');
    sock.emit('fell', { tid: t.id });
  } else sock.emit('loadWood', {});
}
function currentField() { const p = me.vid ? vehicles.get(me.vid) : me; return fieldAt(p.x, p.z); }
function buyCurrentField(from) {
  const f = currentField(); if (!f) return;
  const fv = fields.get(f.id); if (fv.owner) return toast('Dieses Feld ist nicht zu verkaufen');
  const price = Math.round(f.w * f.d * PRICES.landPerM2);
  if (confirm(`Feld ${f.id} (${(f.w * f.d / 10000).toLocaleString('de-AT', { maximumFractionDigits: 2 })} ha) für ${fmtMoney(price)} ${from === 'hof' ? 'aus der Hofkasse' : 'privat'} kaufen?`)) sock.emit('buyField', { fid: f.id, from });
}
function deposit() {
  const a = prompt('Wie viel Euro von deinem Privatkonto in die Hofkasse einzahlen?');
  if (a == null) return; const n = Math.floor(Number(a.replace(/[^\d]/g, '')));
  if (n > 0) sock.emit('deposit', { amount: n });
}

// ---------------------------------------------------------------- Simulation
const fwd = (r) => ({ x: Math.sin(r), z: Math.cos(r) });
function collides(x, z, rad) {
  if (Math.abs(x) > WORLD_BOUND || Math.abs(z) > WORLD_BOUND) return true;
  if (forest) for (const t of forest.near(x, z, rad + 0.6)) if (Math.hypot(t.x - x, t.z - z) < rad + 0.35) return true;
  for (const b of BLOCKERS) { const cx = Math.max(b.x - b.hw, Math.min(x, b.x + b.hw)), cz = Math.max(b.z - b.hd, Math.min(z, b.z + b.hd)); if (Math.hypot(x - cx, z - cz) < rad) return true; }
  return false;
}
function toolOf(v) {
  if (['combine', 'grapeharvester'].includes(v.def.kind)) return v.lowered ? { kind: v.def.kind, def: v.def, src: v } : null;
  const a = v.attached && vehicles.get(v.attached);
  if (a && a.lowered && MOUNTED.includes(a.def.kind)) return { kind: a.def.kind, def: a.def, src: a };
  return null;
}
function simulate(dt) {
  if (me.vid) {
    const v = vehicles.get(me.vid), def = v.def;
    const thr = (keys.has('w') || keys.has('arrowup') ? 1 : 0) - (keys.has('s') || keys.has('arrowdown') ? 1 : 0);
    const tool = toolOf(v);
    const maxF = tool ? tool.def.workSpeed : def.maxSpeed, acc = def.kind === 'tractor' ? 2.4 : 1.4;
    if (drive.fuelEmpty && v.fuel <= 0) drive.speed *= 0.9;
    else if (thr > 0) drive.speed = drive.speed < 0 ? Math.min(0, drive.speed + 7 * dt) : Math.min(maxF, drive.speed + acc * dt);
    else if (thr < 0) drive.speed = drive.speed > 0.1 ? Math.max(0, drive.speed - 7 * dt) : Math.max(-4, drive.speed - acc * dt);
    else drive.speed -= Math.sign(drive.speed) * Math.min(Math.abs(drive.speed), 1.8 * dt);
    if (drive.speed > maxF) drive.speed = Math.max(maxF, drive.speed - 4 * dt);
    const st = (keys.has('a') || keys.has('arrowleft') ? 1 : 0) - (keys.has('d') || keys.has('arrowright') ? 1 : 0);
    const target = st * 0.6 / (1 + Math.abs(drive.speed) * 0.1);
    drive.steer += (target - drive.steer) * Math.min(1, dt * 4);
    const nrot = v.rot + drive.speed / def.wheelbase * Math.tan(drive.steer) * dt;
    const f = fwd(nrot), nx = v.x + f.x * drive.speed * dt, nz = v.z + f.z * drive.speed * dt;
    const rad = def.wid / 2 + 0.3;
    const front = { x: nx + f.x * def.len * 0.35, z: nz + f.z * def.len * 0.35 }, back = { x: nx - f.x * def.len * 0.35, z: nz - f.z * def.len * 0.35 };
    if (collides(front.x, front.z, rad) || collides(back.x, back.z, rad)) drive.speed = 0;
    else { v.x = nx; v.z = nz; v.rot = nrot; }
    v.steer = drive.steer;
    // Anbaugerät / Anhänger mitführen
    const a = v.attached && vehicles.get(v.attached);
    if (a) {
      const ff = fwd(v.rot), hx = v.x - ff.x * def.len / 2, hz = v.z - ff.z * def.len / 2;
      if (TOWED.includes(a.def.kind)) {
        const dx = hx - a.x, dz = hz - a.z, l = Math.hypot(dx, dz) || 1;
        a.x = hx - dx / l * a.def.len / 2; a.z = hz - dz / l * a.def.len / 2; a.rot = Math.atan2(dx, dz);
      } else { a.rot = v.rot; a.x = hx - ff.x * (a.def.len / 2 + 0.1); a.z = hz - ff.z * (a.def.len / 2 + 0.1); }
      a.tx = a.x; a.tz = a.z; a.trot = a.rot;
    }
    v.tx = v.x; v.tz = v.z; v.trot = v.rot;
    me.x = v.x; me.z = v.z;
  } else {
    const fx = (keys.has('w') || keys.has('arrowup') ? 1 : 0) - (keys.has('s') || keys.has('arrowdown') ? 1 : 0);
    const sx = (keys.has('a') || keys.has('arrowleft') ? 1 : 0) - (keys.has('d') || keys.has('arrowright') ? 1 : 0);
    if (fx || sx) {
      const sp = keys.has('shift') ? 7 : 4.2, f = fwd(cam.yaw), l = { x: f.z, z: -f.x };
      let mx = f.x * fx + l.x * sx, mz = f.z * fx + l.z * sx; const n = Math.hypot(mx, mz); mx /= n; mz /= n;
      const nx = me.x + mx * sp * dt, nz = me.z + mz * sp * dt;
      if (!collides(nx, nz, 0.4)) { me.x = nx; me.z = nz; }
      me.rot = Math.atan2(mx, mz); me.walk += dt * sp * 2.2;
    }
  }
}

// Arbeit an den Server melden
let workAcc = 0, poseAcc = 0;
function netTick(dt) {
  poseAcc += dt; workAcc += dt;
  if (poseAcc >= 0.066) {
    poseAcc = 0;
    if (me.vid) { const v = vehicles.get(me.vid), a = v.attached && vehicles.get(v.attached); sock.volatile.emit('pose', { x: v.x, z: v.z, rot: v.rot, att: a ? { x: a.x, z: a.z, rot: a.rot } : undefined }); }
    else sock.volatile.emit('pose', { x: me.x, z: me.z, rot: me.rot });
  }
  if (workAcc >= 0.12 && me.vid) {
    workAcc = 0;
    const v = vehicles.get(me.vid), tool = toolOf(v); if (!tool || Math.abs(drive.speed) < 0.3) return;
    let tx = tool.src.x, tz = tool.src.z;
    if (tool.kind === 'combine') { const f = fwd(v.rot); tx += f.x * 4.6; tz += f.z * 4.6; }
    if (['vinemulch', 'vinespray', 'vinetrim', 'grapeharvester'].includes(tool.kind)) {
      const vy = vineAt(tx, tz); if (!vy) return; const vv = vineyards.get(vy.id);
      const ok = (i) => { const st = vv.cells[i], b = vv.bonus[i]; return tool.kind === 'vinemulch' ? st === 0 : tool.kind === 'vinespray' ? st >= 1 && st < VINE_READY && !(b & 1) : tool.kind === 'vinetrim' ? st >= 2 && st < VINE_READY && !(b & 2) : st === VINE_READY; };
      const cells = vineCellsUnderTool(vy, tx, tz, tool.src.rot, tool.def.workWidth).filter(ok).slice(0, 60);
      if (cells.length) sock.emit('vwork', { vy: vy.id, cells });
      return;
    }
    if (!['plough', 'drill', 'combine'].includes(tool.kind)) return;
    const f = fieldAt(tx, tz); if (!f) return;
    const fv = fields.get(f.id);
    const need = tool.kind === 'plough' ? S.STUBBLE : tool.kind === 'drill' ? S.PLOUGHED : S.READY;
    const cells = cellsUnderTool(f, tx, tz, tool.src.rot, tool.def.workWidth).filter((i) => fv.cells[i] === need).slice(0, 80);
    if (cells.length) sock.emit('work', { fid: f.id, cells });
  }
}

// ---------------------------------------------------------------- Darstellung
const wheatMat = Mdl.mat(0xd8b24a, 0.95), grapeMat = Mdl.mat(0x4a1f4f, 0.7);
const lerpAng = (a, b, t) => { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return a + d * t; };
function animateVehicles(dt) {
  const t = Math.min(1, dt * 10);
  for (const v of vehicles.values()) {
    const mine = me.vid && (v.id === me.vid || v.attachedTo === me.vid);
    if (!mine) { v.x += (v.tx - v.x) * t; v.z += (v.tz - v.z) * t; const r0 = v.rot; v.rot = lerpAng(v.rot, v.trot, t); v.steer = Math.max(-0.6, Math.min(0.6, (v.rot - r0) / Math.max(dt, 0.001) * 0.6)); }
    const d = Math.hypot(v.x - v.px, v.z - v.pz), f = fwd(v.rot), dir = Math.sign((v.x - v.px) * f.x + (v.z - v.pz) * f.z) || 1;
    v.px = v.x; v.pz = v.z;
    v.obj.position.set(v.x, 0, v.z); v.obj.rotation.y = v.rot;
    const ud = v.obj.userData;
    for (const w of ud.wheels || []) w.userData.spin.rotation.x += dir * d / w.userData.r;
    for (const w of ud.steerWheels || []) w.rotation.y = (ud.steerInvert ? -1 : 1) * v.steer;
    if (ud.steeringWheel) ud.steeringWheel.rotation.z = -v.steer * 3;
    if (ud.body && ud.workY !== undefined) { const ty = v.lowered ? ud.workY : (v.attachedTo ? ud.raiseY : 0); ud.body.position.y += (ty - ud.body.position.y) * Math.min(1, dt * 4); }
    if (ud.fill) { const fr = Math.max(0.02, (v.fill || 0) / v.def.seedCap); ud.fill.scale.y = 1; ud.fill.position.y = 0.85 + fr * 0.85; }
    if (ud.logs) Mdl.setLogLoad(ud.logs, v.grain || 0);
    if (ud.crane) { v.craneT = Math.max(0, (v.craneT || 0) - dt); const cr = ud.crane, act = v.craneT > 0, base = v.def.kind === 'harvester' ? 0 : Math.PI;
      const ty = act ? (v.def.kind === 'harvester' ? (v.craneTarget || 0) : base + Math.sin(performance.now() / 400) * 0.8) : base;
      cr.base.rotation.y += (ty - cr.base.rotation.y) * Math.min(1, dt * 3); cr.boom.rotation.x += ((act ? -0.2 : -0.5) - cr.boom.rotation.x) * Math.min(1, dt * 3); }
    if (ud.shaker) { ud.shaker.position.x = v.lowered && Math.abs(v.x - (v.lx ?? v.x)) + Math.abs(v.z - (v.lz ?? v.z)) > 0.001 ? Math.sin(performance.now() / 30) * 0.05 : 0; v.lx = v.x; v.lz = v.z; }
    if (ud.load) { const fr = (v.grain || 0) / v.def.cap; ud.load.material = v.ctype === 'grapes' ? grapeMat : wheatMat; ud.load.visible = fr > 0.002; ud.load.scale.y = Math.max(0.02, fr); ud.load.position.y = 0.1 + fr * 0.6; }
    if (ud.tip) { const target = v.tip > 0 ? -0.55 : 0; ud.tip.rotation.x += (target - ud.tip.rotation.x) * Math.min(1, dt * 2); ud.gate.rotation.x = ud.tip.rotation.x < -0.2 ? 0.9 : 0; }
    if (ud.pipe === undefined && v.pipeT) v.pipeT = Math.max(0, v.pipeT - dt);
    if (ud.header) { const ty = v.lowered ? 0.45 : 1.0; ud.header.position.y += (ty - ud.header.position.y) * Math.min(1, dt * 3); if (v.lowered) ud.reel.rotation.x -= dt * 3; }
    if (ud.pipe) { v.pipeT = Math.max(0, v.pipeT - dt); const ty = v.pipeT > 0 ? -Math.PI / 2 : 0; ud.pipe.rotation.y += (ty - ud.pipe.rotation.y) * Math.min(1, dt * 3); }
    if (ud.beacon) ud.beacon.material.emissiveIntensity = v.driver ? 0.5 + Math.abs(Math.sin(performance.now() / 180)) : 0.1;
  }
}
function animateFarmer(o, x, z, rot, walking, dt) {
  o.obj.position.set(x, 0, z); o.obj.rotation.y = rot;
  const { legs, arms } = o.obj.userData, a = walking ? Math.sin(o.walk) * 0.6 : 0, k = Math.min(1, dt * 12);
  legs[0].rotation.x += (a - legs[0].rotation.x) * k; legs[1].rotation.x += (-a - legs[1].rotation.x) * k;
  arms[0].rotation.x += (-a * 0.8 - arms[0].rotation.x) * k; arms[1].rotation.x += (a * 0.8 - arms[1].rotation.x) * k;
}
function updateSky() {
  const h = (gameMin / 60) % 24, el = Math.sin(((h - 6) / 12) * Math.PI); // >0 Tag
  const day = Math.max(0, el), tw = Math.max(0, Math.min(1, (el + 0.15) / 0.3));
  const target = me.vid ? vehicles.get(me.vid) : me;
  const az = ((h - 6) / 12) * Math.PI;
  sunLight.position.set(target.x + Math.cos(az) * 150, 20 + Math.max(0.15, el) * 160, target.z + 60);
  sunLight.target.position.set(target.x, 0, target.z); sunLight.target.updateMatrixWorld();
  sunLight.intensity = 0.15 + day * 2.3;
  hemiLight.intensity = 0.35 + tw * 0.7; scene.environmentIntensity = 0.15 + tw * 0.5;
  const sky = new THREE.Color(0x0e1630).lerp(new THREE.Color(h < 12 ? 0xa9cdef : 0x9cc7ea), tw);
  if (el > -0.1 && el < 0.25) sky.lerp(new THREE.Color(0xf2a86b), 0.35 * (1 - Math.abs(el - 0.07) / 0.18));
  scene.background.copy(sky); scene.fog.color.copy(sky);
}
function updateCamera(dt) {
  let tx, tz, ty;
  if (me.vid) {
    const v = vehicles.get(me.vid); tx = v.x; tz = v.z; ty = v.def.kind === 'combine' ? 3.5 : 2.2;
    if (performance.now() - cam.lastDrag > 2500 && Math.abs(drive.speed) > 0.5) cam.yaw = lerpAng(cam.yaw, drive.speed >= 0 ? v.rot : v.rot, Math.min(1, dt * 1.5));
  } else { tx = me.x; tz = me.z; ty = 1.6; }
  const f = fwd(cam.yaw), hd = Math.cos(cam.pitch) * cam.dist;
  camera.position.set(tx - f.x * hd, ty + Math.sin(cam.pitch) * cam.dist, tz - f.z * hd);
  camera.lookAt(tx, ty, tz);
}

// ---------------------------------------------------------------- HUD
const shopOpen = () => !$('shop').classList.contains('hidden');
function renderEcon() {
  $('hofMoney').textContent = fmtMoney(econ.hofMoney);
  const mine = econ.players.find((p) => p.id === me.id); $('myMoney').textContent = fmtMoney(mine?.money ?? 0);
  $('price').textContent = `${Math.round(econ.price * 1000)} €/t · Trauben ${(econ.grapes ?? PRICES.grapesPerKg).toFixed(2).replace('.', ',')} €/kg · Holz ${Math.round(econ.wood ?? PRICES.woodPerFm)} €/fm³`;
  const box = $('players'); box.replaceChildren(el('b', 'Spieler (alle mit Konto)'));
  const online = new Set([me.id, ...others.keys()]);
  for (const p of econ.players) { const r = el('div'); r.append(el('span', (online.has(p.id) ? '● ' : '○ ') + p.name), el('span', fmtMoney(p.money), 'muted')); box.append(r); }
}
function bar(frac, cls = '') { const b = el('div', null, 'bar ' + cls); const i = el('i'); i.style.width = Math.round(Math.max(0, Math.min(1, frac)) * 100) + '%'; b.append(i); return b; }
let hudAcc = 0;
function updateHud(dt) {
  hudAcc += dt; if (hudAcc < 0.2) return; hudAcc = 0;
  const day = Math.floor(gameMin / 1440) + 1, h = Math.floor((gameMin / 60) % 24), m = Math.floor(gameMin % 60);
  $('clock').textContent = `Tag ${day} · ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  renderEcon();
  // Fahrzeug
  const vb = $('vehicleBox');
  if (me.vid) {
    const v = vehicles.get(me.vid), a = v.attached && vehicles.get(v.attached);
    vb.classList.remove('hidden'); vb.replaceChildren(el('b', v.def.name), el('div', v.owner === 'hof' ? 'Hof-Fahrzeug' : 'Privat', 'muted'), el('div', Math.abs(Math.round(drive.speed * 3.6)) + ' km/h', 'big'));
    vb.append(el('div', `Diesel ${Math.round(v.fuel)} / ${v.def.fuelCap} l`), bar(v.fuel / v.def.fuelCap, 'fuel'));
    if (v.def.kind === 'combine') vb.append(el('div', `Korntank ${Math.round(v.grain)} / ${v.def.tankCap} kg · Schneidwerk ${v.lowered ? 'EIN' : 'aus'}`), bar(v.grain / v.def.tankCap));
    if (v.def.kind === 'grapeharvester') vb.append(el('div', `Traubenbunker ${Math.round(v.grain)} / ${v.def.tankCap} kg · Ernte ${v.lowered ? 'EIN' : 'aus'}`), bar(v.grain / v.def.tankCap));
    if (v.def.kind === 'forwarder') vb.append(el('div', `Holz ${v.grain.toFixed(1)} / ${v.def.cap} fm³`), bar(v.grain / v.def.cap));
    if (a) {
      vb.append(el('div', `↳ ${a.def.name}${a.def.kind !== 'trailer' ? ' · ' + (a.lowered ? 'abgesenkt' : 'angehoben') : ''}`));
      if (a.def.kind === 'drill') vb.append(el('div', `Saatgut ${Math.round(a.fill)} / ${a.def.seedCap} kg`), bar(a.fill / a.def.seedCap));
      if (a.def.kind === 'trailer') vb.append(el('div', `Ladung ${Math.round(a.grain)} / ${a.def.cap} kg ${a.ctype === 'grapes' ? 'Trauben' : a.grain > 0 ? 'Weizen' : ''}`), bar(a.grain / a.def.cap));
      if (a.def.kind === 'woodtrailer') vb.append(el('div', `Holz ${a.grain.toFixed(1)} / ${a.def.cap} fm³`), bar(a.grain / a.def.cap));
    }
    const tool = toolOf(v); if (tool) vb.append(el('div', `Arbeitsgeschwindigkeit max. ${Math.round(tool.def.workSpeed * 3.6)} km/h`, 'muted'));
  } else vb.classList.add('hidden');
  // Feld
  const f = currentField(), fb = $('fieldBox');
  if (f) {
    const fv = fields.get(f.id), st = fv.stats(), owner = fv.owner === 'hof' ? 'Hof (gemeinsam)' : fv.owner ? (econ.players.find((p) => p.id === fv.owner)?.name || 'privat') + (fv.owner === me.id ? ' (du)' : '') : 'zu verkaufen';
    fb.classList.remove('hidden'); fb.replaceChildren(el('b', `Feld ${f.id} · ${(f.w * f.d / 10000).toLocaleString('de-AT', { maximumFractionDigits: 2 })} ha`), el('div', 'Besitzer: ' + owner));
    st.forEach((c, s) => { if (c) fb.append(el('div', `${STATE_NAMES[s]}: ${Math.round(c / fv.n * 100)} %`, 'muted')); });
    if (!fv.owner) {
      const price = Math.round(f.w * f.d * PRICES.landPerM2); fb.append(el('div', 'Preis: ' + fmtMoney(price)));
      const row = el('div', null, 'btnrow'); const b1 = el('button', 'Privat kaufen (B)'), b2 = el('button', 'Für Hof kaufen', 'secondary');
      b1.onclick = () => buyCurrentField('me'); b2.onclick = () => buyCurrentField('hof'); row.append(b1, b2); fb.append(row);
    }
  } else {
    const p = me.vid ? vehicles.get(me.vid) : me, vy = vineAt(p.x, p.z), fo = forestAt(p.x, p.z);
    const ownerOf = (o) => (o === 'hof' ? 'Hof (gemeinsam)' : o ? (econ.players.find((x) => x.id === o)?.name || 'privat') + (o === me.id ? ' (du)' : '') : 'zu verkaufen – Händler (L)');
    if (vy) {
      const vv = vineyards.get(vy.id), st = vv.stats(); fb.classList.remove('hidden');
      fb.replaceChildren(el('b', `Weingarten ${vy.name} · ${(vineArea(vy) / 10000).toLocaleString('de-AT', { maximumFractionDigits: 2 })} ha`), el('div', 'Besitzer: ' + ownerOf(vv.owner)));
      st.forEach((c, i) => { if (c) fb.append(el('div', `${VINE_STATES[i]}: ${Math.round(c / vv.n * 100)} %`, 'muted')); });
      fb.append(el('div', 'Gelesen → Rebmulcher · Pflege: Sprühgerät/Laubschneider · Lesereif → Vollernter', 'muted'));
    } else if (fo) {
      fb.classList.remove('hidden'); fb.replaceChildren(el('b', `${fo.name} · ${(forestArea(fo) / 10000).toLocaleString('de-AT', { maximumFractionDigits: 1 })} ha`), el('div', 'Besitzer: ' + ownerOf(forestOwners[fo.id]?.owner)));
      fb.append(el('div', 'Harvester: F = Baum fällen · Forwarder/Rückewagen: F = Holz laden', 'muted'));
    } else fb.classList.add('hidden');
  }
  // Hinweise
  const hints = [];
  if (!me.vid) { const n = nearestEnterable(); if (n) hints.push(`E – Einsteigen: ${n.def.name}`); if (forest.near(me.x, me.z, 3.8).length) hints.push('F – Baum mit der Motorsäge fällen'); }
  else {
    const v = vehicles.get(me.vid), a = v.attached && vehicles.get(v.attached);
    const z1 = ZONES.farmRefill, z2 = ZONES.grainSell;
    if (Math.hypot(v.x - z1.x, v.z - z1.z) < z1.r + 3) hints.push('R – Tanken / Saatgut füllen');
    if (v.def.kind === 'tractor' && !a) hints.push('Q – Gerät ankoppeln (rückwärts heran)');
    const carrier = v.def.kind === 'forwarder' ? v : a && TOWED.includes(a.def.kind) ? a : null;
    if (carrier && carrier.grain > 0) {
      const zn = carrier.ctype === 'wood' ? ZONES.sawmill : carrier.ctype === 'grapes' ? ZONES.winery : z2;
      if (Math.hypot(carrier.x - zn.x, carrier.z - zn.z) < zn.r + 5) hints.push('K – Abladen & verkaufen'); else hints.push(`Verkauf: ${zn.name}`);
    }
    if (a && MOUNTED.includes(a.def.kind)) hints.push(`V – ${a.lowered ? 'Anheben' : 'Absenken'}`);
    if (v.def.kind === 'combine') { hints.push(`V – Schneidwerk ${v.lowered ? 'aus' : 'ein'}`); if (v.grain > 0) hints.push('U – Überladen (Kipper links)'); }
    if (v.def.kind === 'grapeharvester') { hints.push(`V – Ernte ${v.lowered ? 'aus' : 'ein'}`); if (v.grain > 0) hints.push('U – Überladen (Kipper links)'); }
    if (v.def.kind === 'harvester') hints.push('F – Baum fällen');
    if (v.def.kind === 'forwarder' || (a && a.def.kind === 'woodtrailer')) hints.push('F – Holz laden');
    hints.push('E – Aussteigen');
  }
  $('prompt').textContent = hints.join('   ·   ');
  drawMap($('minimap'), me.x, me.z, 260);
  if (!$('bigmap').classList.contains('hidden')) drawMap($('bigmapC'), 0, 0, 2300);
}

const ownerColor = (o) => (o === 'hof' ? '#4fa3ff' : o === me.id ? '#7be05a' : o ? '#ff9b3d' : '#ffffff');
const stateColor = ['#b0985f', '#5c422c', '#6c5036', '#7fb34a', '#5e9b3a', '#4f8a32', '#9aa646', '#d9b24f'];
function drawMap(cv, cx, cz, span) {
  const x = cv.getContext('2d'), W = cv.width, k = W / span;
  const P = (wx, wz) => [W / 2 + (wx - cx) * k, W / 2 + (wz - cz) * k];
  x.fillStyle = '#4b6b33'; x.fillRect(0, 0, W, W);
  for (const r of ROADS) { x.strokeStyle = r.gravel ? '#9b8c6c' : '#3d3f42'; x.lineWidth = Math.max(r.gravel ? 1.5 : 2.5, r.w * k); x.lineJoin = 'round'; x.beginPath(); sampleRoad(r, 3).forEach(([a, b], i) => { const [px, py] = P(a, b); i ? x.lineTo(px, py) : x.moveTo(px, py); }); x.stroke(); }
  for (const f of FORESTS) { const [a, b] = P(f.x0, f.z0), [c, d] = P(f.x1, f.z1); x.fillStyle = '#2c4a26'; x.fillRect(a, b, c - a, d - b); x.strokeStyle = ownerColor(forestOwners[f.id]?.owner); x.lineWidth = 1.5; if (!forestOwners[f.id]?.owner) x.setLineDash([4, 3]); x.strokeRect(a, b, c - a, d - b); x.setLineDash([]); if (W > 400) { x.fillStyle = '#cfe3a8'; x.font = 'bold 12px system-ui'; x.textAlign = 'center'; x.fillText('Wald ' + f.id, (a + c) / 2, (b + d) / 2); } }
  for (const v of VINEYARDS) { const [a, b] = P(v.x0 - 1.3, v.z0), [c, d] = P(v.x0 + v.rows * VINE_ROW, v.z0 + v.len); x.fillStyle = '#6a7d3a'; x.fillRect(a, b, c - a, d - b); x.strokeStyle = ownerColor(vineyards.get(v.id).owner); x.lineWidth = 1.5; if (!vineyards.get(v.id).owner) x.setLineDash([4, 3]); x.strokeRect(a, b, c - a, d - b); x.setLineDash([]); }
  for (const p of piles.list) { const [a, b] = P(p.x, p.z); x.fillStyle = '#c9a36f'; x.fillRect(a - 2, b - 2, 4, 4); }
  for (const f of FIELDS) {
    const fv = fields.get(f.id), st = fv.stats(); let best = 0; st.forEach((c, i) => { if (c > st[best]) best = i; });
    x.save(); const [px, py] = P(f.x, f.z); x.translate(px, py); x.rotate(f.rot);
    x.fillStyle = stateColor[best]; x.fillRect(-f.w / 2 * k, -f.d / 2 * k, f.w * k, f.d * k);
    x.strokeStyle = ownerColor(fv.owner); x.lineWidth = 2; if (!fv.owner) x.setLineDash([4, 3]); x.strokeRect(-f.w / 2 * k, -f.d / 2 * k, f.w * k, f.d * k); x.setLineDash([]);
    x.fillStyle = '#fff'; x.font = `bold ${Math.max(10, 14 * W / 900 * 2)}px system-ui`; x.textAlign = 'center'; x.fillText(String(f.id), 0, 5); x.restore();
  }
  for (const [key, z] of Object.entries(ZONES)) { const [px, py] = P(z.x, z.z); x.fillStyle = key === 'dealer' ? '#c98bff' : key === 'grainSell' ? '#ffd24a' : key === 'sawmill' ? '#e0a060' : key === 'winery' ? '#d070c0' : '#5ad1ff'; x.beginPath(); x.arc(px, py, 5, 0, 7); x.fill(); if (W > 400) { x.fillStyle = '#fff'; x.font = 'bold 13px system-ui'; x.textAlign = 'left'; x.fillText(z.name, px + 8, py + 4); } }
  for (const v of vehicles.values()) { const [px, py] = P(v.x, v.z); x.fillStyle = v.def.kind === 'combine' ? '#c4e04a' : ['tractor'].includes(v.def.kind) ? '#e8e8e8' : '#999'; x.fillRect(px - 2.5, py - 2.5, 5, 5); }
  for (const o of others.values()) { const [px, py] = P(o.x, o.z); x.fillStyle = '#ff7b5a'; x.beginPath(); x.arc(px, py, 4, 0, 7); x.fill(); }
  const [mx, my] = P(me.x, me.z); x.fillStyle = '#fff'; x.save(); x.translate(mx, my); x.rotate(-(me.vid ? vehicles.get(me.vid).rot : me.rot) + Math.PI);
  x.beginPath(); x.moveTo(0, -7); x.lineTo(5, 5); x.lineTo(-5, 5); x.closePath(); x.fill(); x.restore();
}

// ---------------------------------------------------------------- Einladen & Händler
const inviteLink = () => `${location.origin}/?join=${roomCode}`;
function toggleInvite() {
  const p = $('invite'); p.classList.toggle('hidden'); $('shop').classList.add('hidden');
  $('inviteCode').textContent = roomCode; $('inviteLink').value = inviteLink();
}
let shopTab = 'Traktoren';
function toggleShop() { $('shop').classList.toggle('hidden'); $('invite').classList.add('hidden'); renderShop(); }
function renderShop() {
  const list = $('shopList'); list.replaceChildren();
  for (const t of document.querySelectorAll('#shop [data-tab]')) t.classList.toggle('active', t.dataset.tab === shopTab);
  const mine = econ.players.find((p) => p.id === me.id)?.money ?? 0;
  const buyRow = (title, info, price, onMe, onHof) => {
    const row = el('div', null, 'shopRow');
    const txt = el('div'); txt.append(el('b', title), el('div', info, 'muted'));
    const btns = el('div', null, 'btnrow'); btns.append(el('span', fmtMoney(price), 'price'));
    const b1 = el('button', 'Privat'); b1.disabled = mine < price; b1.onclick = onMe;
    const b2 = el('button', 'Hofkasse', 'secondary'); b2.disabled = econ.hofMoney < price; b2.onclick = onHof;
    btns.append(b1, b2); row.append(txt, btns); list.append(row);
  };
  if (shopTab !== 'land') {
    const tabsHere = SHOP_CATS.includes(shopTab) ? shopTab : SHOP_CATS[0];
    for (const [type, d] of Object.entries(VDEF)) {
      if (d.cat !== tabsHere) continue;
      const ww = d.workWidth ? String(d.workWidth).replace('.', ',') + ' m' : '';
      const info = d.kind === 'tractor' ? `${d.power} PS · ${d.fuelCap} l Tank · max. ${Math.round(d.maxSpeed * 3.6)} km/h${d.variant === 'narrow' ? ' · 1,4 m schmal, passt in die Rebzeilen' : d.variant === 'forest' ? ' · Forstschutz & Seilwinde' : ''}`
        : d.kind === 'combine' ? `${ww} Schneidwerk · ${d.tankCap / 1000} t Korntank`
        : d.kind === 'trailer' ? `${d.cap / 1000} t Nutzlast · Weizen oder Trauben`
        : d.kind === 'harvester' ? `fällt Bäume bis ${d.reach} m Kranreichweite und legt Holzpolter ab`
        : d.kind === 'forwarder' ? `${d.cap} fm³ Ladung · Kran ${d.reach} m · bringt Holz zum Sägewerk`
        : d.kind === 'woodtrailer' ? `${d.cap} fm³ · Kran ${d.reach} m · braucht ${d.minPower} PS`
        : d.kind === 'grapeharvester' ? `überfährt eine Rebzeile · ${d.tankCap / 1000} t Bunker · max. ${Math.round(d.workSpeed * 3.6)} km/h bei der Lese`
        : `${ww} Arbeitsbreite · braucht ${d.minPower} PS${d.seedCap ? ` · ${d.seedCap} kg Saatgut` : ''}`;
      const buy = (from) => () => { if (confirm(`${d.name} für ${fmtMoney(d.price)} ${from === 'hof' ? 'aus der Hofkasse' : 'privat'} kaufen?`)) sock.emit('buyVehicle', { type, from }); };
      buyRow(d.name, info, d.price, buy('me'), buy('hof'));
    }
    list.append(el('p', 'Gekaufte Fahrzeuge stehen bei Landtechnik Hinterberger (lila Punkt auf der Karte) zur Abholung. Private Fahrzeuge kann nur der Besitzer fahren.', 'muted'));
  } else {
    const ha = (m2) => (m2 / 10000).toLocaleString('de-AT', { maximumFractionDigits: 2 }) + ' ha';
    const ask = (label, price, from, send) => () => { if (confirm(`${label} für ${fmtMoney(price)} ${from === 'hof' ? 'aus der Hofkasse' : 'privat'} kaufen?`)) send(); };
    list.append(el('h3', 'Ackerland'));
    for (const f of FIELDS.filter((f) => !fields.get(f.id).owner)) {
      const price = Math.round(f.w * f.d * PRICES.landPerM2), st = fields.get(f.id).stats(); let best = 0; st.forEach((c, i) => { if (c > st[best]) best = i; });
      buyRow(`Feld ${f.id}`, `${ha(f.w * f.d)} · ${STATE_NAMES[best]}`, price, ask(`Feld ${f.id}`, price, 'me', () => sock.emit('buyField', { fid: f.id, from: 'me' })), ask(`Feld ${f.id}`, price, 'hof', () => sock.emit('buyField', { fid: f.id, from: 'hof' })));
    }
    list.append(el('h3', 'Wald (Holzrechte)'));
    for (const f of FORESTS.filter((f) => !forestOwners[f.id]?.owner)) {
      const price = Math.round(forestArea(f) * PRICES.forestPerM2), n = TREES.filter((t) => t.f === f.id).length;
      buyRow(f.name, `${ha(forestArea(f))} · ~${n} Fichten`, price, ask(f.name, price, 'me', () => sock.emit('buyLand', { kind: 'forest', id: f.id, from: 'me' })), ask(f.name, price, 'hof', () => sock.emit('buyLand', { kind: 'forest', id: f.id, from: 'hof' })));
    }
    list.append(el('h3', 'Weingärten'));
    for (const v of VINEYARDS.filter((v) => !vineyards.get(v.id).owner)) {
      const price = Math.round(vineArea(v) * PRICES.vinePerM2), st = vineyards.get(v.id).stats(); let best = 0; st.forEach((c, i) => { if (c > st[best]) best = i; });
      buyRow('Weingarten ' + v.name, `${ha(vineArea(v))} · ${v.rows} Zeilen · ${VINE_STATES[best]}`, price, ask(v.name, price, 'me', () => sock.emit('buyLand', { kind: 'vine', id: v.id, from: 'me' })), ask(v.name, price, 'hof', () => sock.emit('buyLand', { kind: 'vine', id: v.id, from: 'hof' })));
    }
  }
}

// ---------------------------------------------------------------- Loop
let last = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  gameMin += dt; // Zwischenwerte bis zum nächsten Snapshot
  simulate(dt); netTick(dt); animateVehicles(dt);
  me.obj.visible = !me.vid;
  if (!me.vid) animateFarmer(me, me.x, me.z, me.rot, keys.has('w') || keys.has('a') || keys.has('s') || keys.has('d'), dt);
  for (const o of others.values()) {
    o.x += (o.tx - o.x) * Math.min(1, dt * 10); o.z += (o.tz - o.z) * Math.min(1, dt * 10);
    const moving = Math.hypot(o.tx - o.x, o.tz - o.z) > 0.05; if (moving) o.walk += dt * 9;
    o.rot = lerpAng(o.rot, o.trot, Math.min(1, dt * 10)); o.obj.visible = !o.vid; animateFarmer(o, o.x, o.z, o.rot, moving, dt);
  }
  npc.update(gameMin, hofHectares(), dt);
  for (const [i, c] of cows.entries()) c.userData.head.rotation.x = 0.35 + Math.sin(now / 900 + i) * 0.3;
  updateSky(); updateCamera(dt); updateHud(dt);
  for (const vv of vineyards.values()) { const vis = Math.hypot(camera.position.x - vv.def.x0, camera.position.z - vv.def.z0) < 600; vv.hedge.visible = vv.grapes.visible = vis; }
  for (const fv of fields.values()) fv.crop.visible = Math.hypot(camera.position.x - fv.def.x, camera.position.z - fv.def.z) < 380 + Math.max(fv.def.w, fv.def.d) / 2;
  renderer.render(scene, camera);
  requestAnimationFrame(loop);
}
void CELL;
