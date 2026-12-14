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
};
export const AGRO = {
  seedRate: 0.018,    // kg/m² (180 kg/ha)
  yieldPerM2: 0.75,   // kg/m² (7,5 t/ha)
};

export const START = { hofMoney: 60000, playerMoney: 5000 };

// Felder: Mittelpunkt, Breite (x), Tiefe (z), Drehung (rad)
export const FIELDS = [
  { id: 1, x: 110, z: -20,  w: 95,  d: 70,  rot: 0.0,  init: S.READY,    owner: 'hof' },
  { id: 2, x: 110, z: 75,   w: 95,  d: 90,  rot: 0.0,  init: S.STUBBLE,  owner: 'hof' },
  { id: 3, x: 235, z: 10,   w: 110, d: 140, rot: 0.08, init: S.PLOUGHED, owner: null },
  { id: 4, x: 20,  z: -130, w: 130, d: 75,  rot: -0.05,init: S.STUBBLE,  owner: null },
  { id: 5, x: 190, z: -150, w: 85,  d: 95,  rot: 0.12, init: S.G3,       owner: null },
  { id: 6, x: -110,z: -40,  w: 80,  d: 110, rot: 0.0,  init: S.READY,    owner: null },
];

export const ZONES = {
  farmRefill: { x: 12, z: 26, r: 9, name: 'Hof-Tankstelle & Saatgutlager' },
  grainSell:  { x: 330, z: -230, r: 14, name: 'Getreideannahme Kornspeicher' },
};

export const VDEF = {
  tractor_m: { kind: 'tractor', name: 'Alpentrac 145 (145 PS)', maxSpeed: 11.1, fuelCap: 250, wheelbase: 2.75, len: 5.0, wid: 2.5, power: 145, color: 0x2f5d34 },
  tractor_c: { kind: 'tractor', name: 'Alpentrac 90 Kompakt (90 PS)', maxSpeed: 11.1, fuelCap: 120, wheelbase: 2.3, len: 4.1, wid: 2.0, power: 90, color: 0xa8231c },
  combine:   { kind: 'combine', name: 'Kornmeister 560 Mähdrescher', maxSpeed: 6.9, workSpeed: 2.6, fuelCap: 600, tankCap: 9000, wheelbase: 3.8, len: 8.5, wid: 3.3, workWidth: 6.0 },
  plough:    { kind: 'plough', name: '6-Schar Volldrehpflug', workWidth: 2.7, workSpeed: 3.4, minPower: 120, len: 4.2 },
  drill:     { kind: 'drill', name: 'Drillmaschine 3 m', workWidth: 3.0, workSpeed: 4.2, minPower: 80, seedCap: 1500, len: 2.6 },
  trailer:   { kind: 'trailer', name: 'Tandem-Kipper 12 t', cap: 12000, len: 6.5 },
};

export const START_VEHICLES = [
  { id: 't1', type: 'tractor_m', x: -6,  z: 14,  rot: Math.PI / 2 },
  { id: 't2', type: 'tractor_c', x: -6,  z: 22,  rot: Math.PI / 2 },
  { id: 'c1', type: 'combine',   x: -30, z: 40,  rot: Math.PI / 2 },
  { id: 'p1', type: 'plough',    x: -14, z: -4,  rot: Math.PI / 2 },
  { id: 'd1', type: 'drill',     x: -14, z: 4,   rot: Math.PI / 2, fill: 800 },
  { id: 'tr1',type: 'trailer',   x: 22,  z: 6,   rot: Math.PI / 2 },
];

// Gebäude-Kollision (Achsparallele Boxen: x, z, halbe Breite, halbe Tiefe)
export const BLOCKERS = [
  { x: -20, z: -25, hw: 7, hd: 6 },   // Bauernhaus
  { x: -45, z: 10,  hw: 13, hd: 9 },  // Maschinenhalle
  { x: 25,  z: -22, hw: 4, hd: 4 },   // Hofsilo
  { x: -45, z: -55, hw: 10, hd: 7 },  // Kuhstall
  { x: 345, z: -255,hw: 12, hd: 8 },  // Kornspeicher
];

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
export const fmtMoney = (v) => Math.round(v).toLocaleString('de-AT') + ' €';
