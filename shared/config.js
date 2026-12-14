// Gemeinsame Spieldaten für Server und Client (Einheiten: Meter, kg, Liter, Euro)
export const CELL = 2.5;            // Feldraster in Metern
export const TIME_SCALE = 60;       // 1 Echtsekunde = 1 Spielminute
export const GROWTH_STEP_MIN = 360; // alle 6 Spielstunden eine Wachstumsstufe

// Feldzustände
export const S = { STUBBLE: 0, PLOUGHED: 1, SOWN: 2, G1: 3, G2: 4, G3: 5, G4: 6, READY: 7 };
export const STATE_NAMES = ['Stoppel', 'Gepflügt', 'Gesät', 'Keimling', 'Bestockung', 'Schossen', 'Ährenschieben', 'Erntereif'];

export const PRICES = {
  landPerM2: 2.8,     // €/m² Ackerland
  seedPerKg: 0.65,    // Weizen-Saatgut
  fuelPerL: 1.55,     // Diesel
  wheatBase: 0.22,    // €/kg Weizen Basispreis
  grapesPerKg: 0.85,  // €/kg Trauben (Weinkellerei)
  woodPerFm: 95,      // €/fm³ Fichte Sägerundholz
  forestPerM2: 1.3,   // €/m² Wald
  vinePerM2: 6.5,     // €/m² Weingarten
};
export const AGRO = {
  seedRate: 0.018,    // kg/m² (180 kg/ha)
  yieldPerM2: 0.75,   // kg/m² (7,5 t/ha)
  grapeYieldPerM2: 0.8, // kg/m² (8 t/ha)
};
export const VINE_STATES = ['Gelesen', 'Austrieb', 'Blüte', 'Traubenansatz', 'Reifung', 'Lesereif'];
export const VINE_READY = 5;
export const TREE_REGROW_MIN = 20 * 1440; // 20 Spieltage

export const START = { hofMoney: 150000, playerMoney: 40000 };
export const WORLD_BOUND = 1150;

// Straßen als Catmull-Rom-Splines (weiche Kurven)
export const ROADS = [
  { id: 'R1', w: 6.5, pts: [[-1080, 330], [-900, 300], [-700, 255], [-480, 175], [-280, 85], [-90, 52], [150, 50], [400, 22], [640, -55], [880, -200], [1080, -270]] },
  { id: 'R2', w: 6.0, pts: [[300, -900], [235, -620], [175, -330], [152, -100], [150, 50]] },
  { id: 'R3', w: 6.0, pts: [[150, 50], [140, 250], [175, 520], [290, 820], [380, 1080]] },
  { id: 'R4', w: 4.5, gravel: true, pts: [[160, 555], [360, 578], [570, 588]] },
  { id: 'R5', w: 4.5, gravel: true, pts: [[-540, 185], [-542, 0], [-565, -160], [-650, -212], [-748, -214]] },
  { id: 'hof', w: 4.5, gravel: true, pts: [[0, 32], [0, 55]] },
  { id: 'korn', w: 5, gravel: true, pts: [[880, -197], [880, -168]] },
  { id: 'haendler', w: 5, gravel: true, pts: [[147, 322], [184, 322]] },
];
function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return [0, 1].map((k) => 0.5 * ((2 * p1[k]) + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3));
}
const sampleCache = new Map();
export function sampleRoad(r, step = 3) {
  const key = r.id + step; if (sampleCache.has(key)) return sampleCache.get(key);
  const P = r.pts, out = [];
  if (P.length === 2) { const n = Math.max(1, Math.round(Math.hypot(P[1][0] - P[0][0], P[1][1] - P[0][1]) / step)); for (let i = 0; i <= n; i++) out.push([P[0][0] + (P[1][0] - P[0][0]) * i / n, P[0][1] + (P[1][1] - P[0][1]) * i / n]); }
  else for (let i = 0; i < P.length - 1; i++) {
    const p0 = P[Math.max(0, i - 1)], p1 = P[i], p2 = P[i + 1], p3 = P[Math.min(P.length - 1, i + 2)];
    const n = Math.max(2, Math.round(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / step));
    for (let k = 0; k < n; k++) out.push(catmull(p0, p1, p2, p3, k / n));
    if (i === P.length - 2) out.push(P[P.length - 1]);
  }
  sampleCache.set(key, out); return out;
}
export function clearanceExcept(id, x, z) {
  let best = 1e9;
  for (const r of ROADS) { if (r.id === id) continue; for (const [a, b] of sampleRoad(r, 3)) { const d = Math.hypot(x - a, z - b) - r.w / 2; if (d < best) best = d; } }
  return best;
}
// Abstand zum nächsten Straßenrand (negativ = auf der Straße)
export function roadClearance(x, z) {
  let best = 1e9;
  for (const r of ROADS) for (const [a, b] of sampleRoad(r, 3)) { const d = Math.hypot(x - a, z - b) - r.w / 2; if (d < best) best = d; }
  return best;
}

// Felder: Mittelpunkt, Breite (x), Tiefe (z), Drehung (rad). Alle abseits der Straßen (geprüft mit tools/check-map.mjs)
export const FIELDS = [
  { id: 1,  x: -10,  z: 135,  w: 120, d: 120, rot: 0.0,   init: S.READY,    owner: 'hof' },
  { id: 2,  x: -160, z: 150,  w: 130, d: 120, rot: 0.03,  init: S.STUBBLE,  owner: 'hof' },
  { id: 3,  x: 92,   z: -48,  w: 70,  d: 126, rot: 0.0,   init: S.PLOUGHED, owner: null },
  { id: 4,  x: -20,  z: -190, w: 180, d: 120, rot: -0.04, init: S.STUBBLE,  owner: null },
  { id: 5,  x: 310,  z: -160, w: 200, d: 160, rot: 0.06,  init: S.G3,       owner: null },
  { id: 6,  x: 310,  z: 175,  w: 180, d: 150, rot: -0.05, init: S.READY,    owner: null },
  { id: 7,  x: -380, z: -60,  w: 200, d: 160, rot: 0.0,   init: S.STUBBLE,  owner: null },
  { id: 8,  x: -700, z: 40,   w: 220, d: 180, rot: 0.05,  init: S.SOWN,     owner: null },
  { id: 9,  x: 550,  z: -330, w: 240, d: 180, rot: 0.1,   init: S.STUBBLE,  owner: null },
  { id: 10, x: -10,  z: -390, w: 250, d: 190, rot: 0.0,   init: S.READY,    owner: null },
  { id: 11, x: -330, z: -330, w: 220, d: 200, rot: -0.06, init: S.G4,       owner: null },
  { id: 12, x: 450,  z: 440,  w: 200, d: 200, rot: 0.0,   init: S.STUBBLE,  owner: null },
  { id: 13, x: -150, z: 420,  w: 240, d: 210, rot: 0.04,  init: S.PLOUGHED, owner: null },
  { id: 14, x: 700,  z: 110,  w: 160, d: 190, rot: -0.08, init: S.G2,       owner: null },
];

export const ZONES = {
  sawmill:    { x: 592, z: 586, r: 14, name: 'Sägewerk Pichler' },
  winery:     { x: -756, z: -214, r: 12, name: 'Weinkellerei Kellergasse' },
  farmRefill: { x: 12, z: 18, r: 9, name: 'Hof-Tankstelle & Saatgutlager' },
  grainSell:  { x: 880, z: -150, r: 14, name: 'Getreideannahme Kornspeicher' },
  dealer:     { x: 205, z: 322, r: 18, name: 'Landtechnik Hinterberger' },
};

// cat = Shop-Kategorie. Preise ≈ österreichische Listenpreise (gerundet, fiktive Marken)
export const VDEF = {
  tractor_v: { cat: 'Traktoren', kind: 'tractor', variant: 'narrow', name: 'Alpentrac 75 V Schmalspur (75 PS)', price: 68000, maxSpeed: 11.1, fuelCap: 70, wheelbase: 2.1, len: 3.7, wid: 1.4, power: 75, color: 0x6f8a24, scale: [0.6, 0.85, 0.78] },
  tractor_c: { cat: 'Traktoren', kind: 'tractor', name: 'Alpentrac 90 Kompakt (90 PS)', price: 75000, maxSpeed: 11.1, fuelCap: 120, wheelbase: 2.3, len: 4.1, wid: 2.0, power: 90, color: 0xa8231c, scale: 0.84 },
  tractor_m: { cat: 'Traktoren', kind: 'tractor', name: 'Alpentrac 145 (145 PS)', price: 145000, maxSpeed: 11.1, fuelCap: 250, wheelbase: 2.75, len: 5.0, wid: 2.5, power: 145, color: 0x2f5d34, scale: 1 },
  tractor_f: { cat: 'Forst', kind: 'tractor', variant: 'forest', name: 'Alpentrac 160 Forst (160 PS)', price: 215000, maxSpeed: 11.1, fuelCap: 300, wheelbase: 2.8, len: 5.2, wid: 2.55, power: 160, color: 0xd1761a, scale: 1.04 },
  tractor_p: { cat: 'Traktoren', kind: 'tractor', name: 'Alpentrac 185 Profi (185 PS)', price: 198000, maxSpeed: 11.1, fuelCap: 330, wheelbase: 2.85, len: 5.3, wid: 2.6, power: 185, color: 0x55636b, scale: 1.08 },
  tractor_h: { cat: 'Traktoren', kind: 'tractor', name: 'Alpentrac 250 (250 PS)', price: 255000, maxSpeed: 13.9, fuelCap: 450, wheelbase: 3.05, len: 5.8, wid: 2.8, power: 250, color: 0x8a1c1c, scale: 1.17 },
  tractor_l: { cat: 'Traktoren', kind: 'tractor', name: 'Alpentrac 310 Großtraktor (310 PS)', price: 310000, maxSpeed: 13.9, fuelCap: 600, wheelbase: 3.4, len: 6.3, wid: 3.0, power: 310, color: 0x1f3f6b, scale: 1.26 },
  tractor_x: { cat: 'Traktoren', kind: 'tractor', name: 'Alpentrac 400 Titan (400 PS)', price: 395000, maxSpeed: 13.9, fuelCap: 800, wheelbase: 3.6, len: 6.8, wid: 3.2, power: 400, color: 0x2a2a2a, scale: 1.34 },
  combine:   { cat: 'Ackerbau', kind: 'combine', name: 'Kornmeister 560 Mähdrescher', price: 390000, maxSpeed: 6.9, workSpeed: 2.6, fuelCap: 600, tankCap: 9000, wheelbase: 3.8, len: 8.5, wid: 3.3, workWidth: 6.0 },
  plough_s:  { cat: 'Ackerbau', kind: 'plough', name: '3-Schar Pflug', price: 9500, workWidth: 1.3, workSpeed: 2.8, minPower: 55, len: 2.6, scale: [0.6, 0.85, 0.62] },
  plough:    { cat: 'Ackerbau', kind: 'plough', name: '6-Schar Volldrehpflug', price: 28000, workWidth: 2.7, workSpeed: 3.4, minPower: 120, len: 4.2 },
  plough_l:  { cat: 'Ackerbau', kind: 'plough', name: '9-Schar Volldrehpflug', price: 52000, workWidth: 4.0, workSpeed: 3.4, minPower: 230, len: 5.6, scale: [1.35, 1, 1.35] },
  cultivator:{ cat: 'Ackerbau', kind: 'plough', model: 'cultivator', name: 'Grubber 4 m', price: 34000, workWidth: 4.0, workSpeed: 4.2, minPower: 150, len: 3.0 },
  drill:     { cat: 'Ackerbau', kind: 'drill', name: 'Drillmaschine 3 m', price: 24000, workWidth: 3.0, workSpeed: 4.2, minPower: 80, seedCap: 1500, len: 2.6 },
  drill_l:   { cat: 'Ackerbau', kind: 'drill', name: 'Drillmaschine 6 m', price: 68000, workWidth: 6.0, workSpeed: 4.2, minPower: 160, seedCap: 3500, len: 2.8, scale: [2, 1, 1.05] },
  trailer_s: { cat: 'Transport', kind: 'trailer', name: 'Einachs-Kipper 5 t', price: 9500, cap: 5000, len: 4.2, scale: [0.8, 0.85, 0.62] },
  trailer:   { cat: 'Transport', kind: 'trailer', name: 'Tandem-Kipper 12 t', price: 26000, cap: 12000, len: 6.5 },
  trailer_l: { cat: 'Transport', kind: 'trailer', name: 'Dreiachs-Kipper 20 t', price: 42000, cap: 20000, len: 8.4, scale: [1.05, 1.1, 1.3] },
  harvester: { cat: 'Forst', kind: 'harvester', name: 'Waldmeister H8 Harvester', price: 545000, maxSpeed: 6.9, fuelCap: 400, wheelbase: 3.6, len: 7.6, wid: 2.9, reach: 11 },
  forwarder: { cat: 'Forst', kind: 'forwarder', name: 'Waldmeister F14 Forwarder (14 fm³)', price: 435000, maxSpeed: 6.9, fuelCap: 300, wheelbase: 4.2, len: 9.5, wid: 2.9, cap: 14, reach: 9 },
  woodtrailer:{ cat: 'Forst', kind: 'woodtrailer', name: 'Rückewagen mit Kran (9 fm³)', price: 62000, cap: 9, len: 6.2, minPower: 110, reach: 8 },
  grapeharv: { cat: 'Weinbau', kind: 'grapeharvester', name: 'Vinomat 4 Traubenvollernter', price: 285000, maxSpeed: 6.9, workSpeed: 1.4, fuelCap: 200, tankCap: 3200, wheelbase: 2.9, len: 5.6, wid: 2.6, workWidth: 2.6 },
  vinemulch: { cat: 'Weinbau', kind: 'vinemulch', name: 'Rebmulcher (Rebschnitt)', price: 11000, workWidth: 2.6, workSpeed: 2.2, minPower: 50, len: 1.8 },
  vinespray: { cat: 'Weinbau', kind: 'vinespray', name: 'Sprühgerät 1000 l (+15 % Ertrag)', price: 18000, workWidth: 2.6, workSpeed: 2.2, minPower: 55, len: 2.6 },
  vinetrim:  { cat: 'Weinbau', kind: 'vinetrim', name: 'Laubschneider (+15 % Ertrag)', price: 14000, workWidth: 2.6, workSpeed: 1.7, minPower: 55, len: 1.6 },
};
export const DRIVABLE = ['tractor', 'combine', 'grapeharvester', 'harvester', 'forwarder'];
export const MOUNTED = ['plough', 'drill', 'vinemulch', 'vinespray', 'vinetrim'];
export const TOWED = ['trailer', 'woodtrailer'];
export const SHOP_CATS = ['Traktoren', 'Ackerbau', 'Forst', 'Weinbau', 'Transport'];
export const MAX_VEHICLES = 40;

export const START_VEHICLES = [
  { id: 't1', type: 'tractor_m', x: -6,  z: 14,  rot: Math.PI / 2 },
  { id: 't2', type: 'tractor_c', x: -6,  z: 22,  rot: Math.PI / 2 },
  { id: 'c1', type: 'combine',   x: -28, z: 24,  rot: Math.PI / 2 },
  { id: 'p1', type: 'plough',    x: -14, z: -4,  rot: Math.PI / 2 },
  { id: 'd1', type: 'drill',     x: -14, z: 4,   rot: Math.PI / 2, fill: 800 },
  { id: 'tr1',type: 'trailer',   x: 24,  z: 2,   rot: Math.PI / 2 },
  { id: 'wt1',type: 'woodtrailer', x: 24, z: 14, rot: Math.PI / 2 },
];
// Abholplätze beim Händler
export const DEALER_SLOTS = [[188, 340], [201, 340], [214, 340], [227, 340], [188, 306], [201, 306], [214, 306], [227, 306]];

// Gebäude (Kollision + Prüfung): x, z, halbe Breite/Tiefe
export const BUILDINGS = [
  { type: 'farmhouse', x: -20, z: -25, rot: 0, hw: 7.5, hd: 8 },
  { type: 'hall',      x: -45, z: 0,   rot: 0, hw: 13.5, hd: 9.5 },
  { type: 'silo',      x: 25,  z: -22, rot: 0, hw: 4.5, hd: 4.5 },
  { type: 'cowbarn',   x: -45, z: -55, rot: Math.PI, hw: 11, hd: 8 },
  { type: 'station',   x: 905, z: -120, rot: 0, hw: 22, hd: 16 },
  { type: 'showroom',  x: 245, z: 322, rot: -Math.PI / 2, hw: 10, hd: 14 },
  { type: 'sawmill',   x: 612, z: 622, rot: 0, hw: 18, hd: 12 },
  { type: 'winery',    x: -792, z: -240, rot: 0, hw: 12, hd: 9 },
];
// Straßendorf entlang R1: Häuser beidseitig, Giebel zur Straße
function villageLayout() {
  const out = [], pts = sampleRoad(ROADS[0], 3);
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  let lastT = -1e9, idx = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const [x, z] = pts[i]; if (x < -790 || x > -360) continue;
    if (i - lastT < 9) continue; lastT = i;
    const dx = pts[i + 1][0] - pts[i - 1][0], dz = pts[i + 1][1] - pts[i - 1][1], l = Math.hypot(dx, dz);
    const nx = -dz / l, nz = dx / l, rot = Math.atan2(dx, dz);
    for (const side of [-1, 1]) {
      idx++;
      if (clearanceExcept('R1', x + nx * side * 30, z + nz * side * 30) < 18) continue;
      if (idx === 11) { out.push({ type: 'church', x: x + nx * side * 32, z: z + nz * side * 32, rot: rot + (side > 0 ? Math.PI : 0), hw: 13, hd: 13 }); continue; }
      if (idx === 6) { out.push({ type: 'gasthaus', x: x + nx * side * 20, z: z + nz * side * 20, rot: rot + (side > 0 ? 0 : Math.PI) + Math.PI / 2, hw: 9, hd: 9 }); continue; }
      if (rnd() < 0.18) continue;
      const off = 18 + rnd() * 5;
      if (clearanceExcept('R1', x + nx * side * off, z + nz * side * off) < 14) continue;
      out.push({ type: 'house', x: x + nx * side * off, z: z + nz * side * off, rot: rot + Math.PI / 2 + (rnd() - 0.5) * 0.1, hw: 7, hd: 7, v: Math.floor(rnd() * 100) });
    }
  }
  return out;
}
export const VILLAGE = villageLayout();
export const BLOCKERS = [...BUILDINGS, ...VILLAGE].map((b) => ({ x: b.x, z: b.z, hw: b.hw, hd: b.hd }));

export function fieldCols(f) { return Math.floor(f.w / CELL); }
export function fieldRows(f) { return Math.floor(f.d / CELL); }
// Welt -> lokale Feldkoordinaten
export function toFieldLocal(f, x, z) {
  const dx = x - f.x, dz = z - f.z, c = Math.cos(-f.rot), s = Math.sin(-f.rot);
  return { lx: dx * c - dz * s, lz: dx * s + dz * c };
}
export function cellCenter(f, i) {
  const cols = fieldCols(f), cx = i % cols, cz = Math.floor(i / cols);
  const lx = -f.w / 2 + (cx + 0.5) * CELL, lz = -f.d / 2 + (cz + 0.5) * CELL;
  const c = Math.cos(f.rot), s = Math.sin(f.rot);
  return { x: f.x + lx * c - lz * s, z: f.z + lx * s + lz * c };
}
export function fieldAt(x, z) {
  for (const f of FIELDS) {
    const { lx, lz } = toFieldLocal(f, x, z);
    if (Math.abs(lx) <= f.w / 2 && Math.abs(lz) <= f.d / 2) return f;
  }
  return null;
}
// Zellen unter einem Werkzeugbalken (Mitte x,z, Richtung rot, Breite w, Tiefe dep)
export function cellsUnderTool(f, x, z, rot, w, dep = 1.6) {
  const out = [];
  const cols = fieldCols(f), rows = fieldRows(f);
  const { lx, lz } = toFieldLocal(f, x, z);
  const r = rot + f.rot; // Richtung im Feldraum (Feld-Mesh nutzt rotation.y = -f.rot)
  const fx = Math.sin(r), fz = Math.cos(r);   // vorwärts
  const sx = Math.cos(r), sz = -Math.sin(r);  // seitwärts
  const reach = w / 2 + CELL;
  const c0 = Math.max(0, Math.floor((lx + f.w / 2 - reach) / CELL)), c1 = Math.min(cols - 1, Math.floor((lx + f.w / 2 + reach) / CELL));
  const r0 = Math.max(0, Math.floor((lz + f.d / 2 - reach) / CELL)), r1 = Math.min(rows - 1, Math.floor((lz + f.d / 2 + reach) / CELL));
  for (let cz = r0; cz <= r1; cz++) for (let cx = c0; cx <= c1; cx++) {
    const px = -f.w / 2 + (cx + 0.5) * CELL - lx, pz = -f.d / 2 + (cz + 0.5) * CELL - lz;
    const side = px * sx + pz * sz, fwd = px * fx + pz * fz;
    if (Math.abs(side) <= w / 2 && Math.abs(fwd) <= dep) out.push(cz * cols + cx);
  }
  return out;
}
// ---------------- Wald ----------------
export const FORESTS = [
  { id: 'W', name: 'Hofwald West', x0: -1100, x1: -930, z0: -320, z1: 120, owner: 'hof' },
  { id: 'A', name: 'Gemeindewald Nordost A', x0: 660, x1: 860, z0: 250, z1: 550, owner: null },
  { id: 'B', name: 'Gemeindewald Nordost B', x0: 860, x1: 1060, z0: 250, z1: 550, owner: null },
  { id: 'C', name: 'Gemeindewald Nordost C', x0: 660, x1: 860, z0: 550, z1: 850, owner: null },
  { id: 'D', name: 'Gemeindewald Nordost D', x0: 860, x1: 1060, z0: 550, z1: 850, owner: null },
  { id: 'N', name: 'Hangwald Nord', x0: -600, x1: -260, z0: 620, z1: 880, owner: null },
];
export const forestArea = (f) => (f.x1 - f.x0) * (f.z1 - f.z0);
export const forestAt = (x, z) => FORESTS.find((f) => x >= f.x0 && x <= f.x1 && z >= f.z0 && z <= f.z1) || null;
// Fichten im Raster mit Zufallsversatz (deterministisch, Server und Client identisch)
function makeTrees() {
  let seed = 4242; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const out = []; const SP = 11;
  for (const f of FORESTS) for (let x = f.x0 + 5; x < f.x1 - 4; x += SP) for (let z = f.z0 + 5; z < f.z1 - 4; z += SP) {
    const tx = x + (rnd() - 0.5) * 6, tz = z + (rnd() - 0.5) * 6, sc = 0.8 + rnd() * 0.7, r = rnd() * 6.28;
    if (rnd() < 0.08) continue; // Lichtungen
    if (roadClearance(tx, tz) < 6) continue;
    out.push({ id: out.length, x: +tx.toFixed(2), z: +tz.toFixed(2), s: +sc.toFixed(2), r: +r.toFixed(2), f: f.id, vol: +(0.6 + (sc - 0.8) * 2.4).toFixed(1) });
  }
  return out;
}
export const TREES = makeTrees();

// ---------------- Weingärten ----------------
export const VINE_ROW = 2.6, VINE_SEG = 2.5;
export const VINEYARDS = [
  { id: 1, name: 'Riede Sonnberg', x0: -906, z0: -428, rows: 30, len: 100, owner: null, init: VINE_READY },
  { id: 2, name: 'Riede Kellerberg', x0: -700, z0: -420, rows: 28, len: 110, owner: 'hof', init: 3 },
];
export const vineSegs = (v) => Math.floor(v.len / VINE_SEG);
export const vineArea = (v) => v.rows * VINE_ROW * v.len;
export const vineAt = (x, z) => VINEYARDS.find((v) => x >= v.x0 - VINE_ROW / 2 && x <= v.x0 + (v.rows - 0.5) * VINE_ROW && z >= v.z0 && z <= v.z0 + v.len) || null;
export function vineCellCenter(v, i) { const segs = vineSegs(v), r = Math.floor(i / segs), k = i % segs; return { x: v.x0 + r * VINE_ROW, z: v.z0 + (k + 0.5) * VINE_SEG }; }
export function vineCellsUnderTool(v, x, z, rot, w, dep = 1.6) {
  const out = [], segs = vineSegs(v), fx = Math.sin(rot), fz = Math.cos(rot), sx = Math.cos(rot), sz = -Math.sin(rot), reach = w / 2 + dep + 1;
  const r0 = Math.max(0, Math.floor((x - reach - v.x0) / VINE_ROW)), r1 = Math.min(v.rows - 1, Math.ceil((x + reach - v.x0) / VINE_ROW));
  const k0 = Math.max(0, Math.floor((z - reach - v.z0) / VINE_SEG)), k1 = Math.min(segs - 1, Math.ceil((z + reach - v.z0) / VINE_SEG));
  for (let r = r0; r <= r1; r++) for (let k = k0; k <= k1; k++) {
    const px = v.x0 + r * VINE_ROW - x, pz = v.z0 + (k + 0.5) * VINE_SEG - z;
    if (Math.abs(px * sx + pz * sz) <= w / 2 && Math.abs(px * fx + pz * fz) <= dep) out.push(r * segs + k);
  }
  return out;
}

export const fmtMoney = (v) => Math.round(v).toLocaleString('de-AT') + ' €';
