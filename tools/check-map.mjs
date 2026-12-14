// Prüft das Map-Layout: nichts darf auf/zu nah an Straßen stehen, Felder dürfen sich nicht überlappen
import { FIELDS, ROADS, BUILDINGS, VILLAGE, ZONES, DEALER_SLOTS, START_VEHICLES, roadClearance, sampleRoad, fieldAt } from '../shared/config.js';
let bad = 0;
const err = (m) => { bad++; console.log('✗', m); };
function rectPts(x, z, hw, hd, rot = 0, step = 4) {
  const out = []; const c = Math.cos(rot), s = Math.sin(rot);
  for (let a = -hw; a <= hw; a += step) for (let b = -hd; b <= hd; b += step) out.push([x + a * c - b * s, z + a * s + b * c]);
  return out;
}
for (const f of FIELDS) {
  const m = Math.min(...rectPts(f.x, f.z, f.w / 2 + 1.5, f.d / 2 + 1.5, f.rot).map(([x, z]) => roadClearance(x, z)));
  if (m < 4) err(`Feld ${f.id} nur ${m.toFixed(1)} m von Straße`);
  for (const g of FIELDS) if (g.id > f.id) { if (rectPts(f.x, f.z, f.w / 2 + 4, f.d / 2 + 4, f.rot).some(([x, z]) => fieldAt(x, z)?.id === g.id)) err(`Feld ${f.id} überlappt ${g.id}`); }
}
for (const b of [...BUILDINGS, ...VILLAGE]) {
  const m = Math.min(...rectPts(b.x, b.z, b.hw, b.hd, 0, 2).map(([x, z]) => roadClearance(x, z)));
  if (m < 3) err(`${b.type} @${b.x.toFixed(0)},${b.z.toFixed(0)} nur ${m.toFixed(1)} m von Straße`);
  if (rectPts(b.x, b.z, b.hw + 3, b.hd + 3, 0, 3).some(([x, z]) => fieldAt(x, z))) err(`${b.type} @${b.x.toFixed(0)},${b.z.toFixed(0)} steht im Feld`);
}
const pasture = { x0: -165, x1: -100, z0: -62, z1: 0 };
for (const [x, z] of rectPts((pasture.x0 + pasture.x1) / 2, (pasture.z0 + pasture.z1) / 2, 34, 33)) if (roadClearance(x, z) < 6 || fieldAt(x, z)) { err('Weide kollidiert'); break; }
for (const [k, z] of Object.entries(ZONES)) if (fieldAt(z.x, z.z)) err('Zone im Feld ' + k);
for (const [x, z] of DEALER_SLOTS) if (roadClearance(x, z) < 3) err('Händlerplatz an Straße');
for (const v of START_VEHICLES) if (roadClearance(v.x, v.z) < 2 || fieldAt(v.x, v.z)) err('Startfahrzeug ' + v.id);
const len = ROADS.reduce((a, r) => a + sampleRoad(r).length * 3, 0);
const ha = FIELDS.reduce((a, f) => a + f.w * f.d, 0) / 10000;
console.log(`Straßen ${(len / 1000).toFixed(1)} km · ${FIELDS.length} Felder · ${ha.toFixed(1)} ha · ${VILLAGE.length} Dorfgebäude`);
console.log(bad ? `${bad} Probleme` : '✓ Layout sauber');
process.exit(bad ? 1 : 0);
