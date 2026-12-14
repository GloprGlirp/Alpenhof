// Prozedurale Platzhalter-Modelle im Meter-Maßstab (Blickrichtung +Z).
// Aufbau wie im Asset-Dokument: getrennte Teile mit Pivots, später 1:1 durch GLB ersetzbar.
import * as THREE from '/vendor/three.module.js';

const matCache = new Map();
export function mat(color, rough = 0.6, metal = 0.0, extra = {}) {
  const key = color + '|' + rough + '|' + metal + JSON.stringify(extra);
  if (!matCache.has(key)) matCache.set(key, new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra }));
  return matCache.get(key);
}
export const M = {
  paintGreen: () => mat(0x2f5d34, 0.35, 0.4),
  black: mat(0x1b1b1b, 0.8, 0.1),
  rubber: mat(0x161616, 0.92, 0.0),
  steel: mat(0x8a8d90, 0.45, 0.75),
  darkSteel: mat(0x3a3d40, 0.55, 0.6),
  glass: new THREE.MeshStandardMaterial({ color: 0x9fc4d6, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.35 }),
  rim: mat(0xd9d4c4, 0.4, 0.5),
  light: mat(0xfff6d8, 0.2, 0, { emissive: 0xfff2c0, emissiveIntensity: 0.6 }),
  beacon: mat(0xff8a00, 0.3, 0, { emissive: 0xff7a00, emissiveIntensity: 0.8 }),
  redLight: mat(0xb01010, 0.3, 0, { emissive: 0x600000, emissiveIntensity: 0.5 }),
};

export function box(w, h, d, m, x = 0, y = 0, z = 0, parent) {
  const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z);
  o.castShadow = true; o.receiveShadow = true; if (parent) parent.add(o); return o;
}
export function cyl(rt, rb, h, m, seg = 16, parent) {
  const o = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m); o.castShadow = true; o.receiveShadow = true;
  if (parent) parent.add(o); return o;
}

// Reifen mit Ackerstollen + Felge. Gibt Pivot (Achsmitte) zurück, dreht um X.
export function wheel(r, w, lugs = true) {
  const pivot = new THREE.Group();
  const spin = new THREE.Group(); pivot.add(spin);
  const tyre = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.94, r * 0.94, w, 28), M.rubber);
  tyre.rotation.z = Math.PI / 2; tyre.castShadow = true; spin.add(tyre);
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.58, r * 0.58, w * 1.02, 20), M.rim);
  rim.rotation.z = Math.PI / 2; spin.add(rim);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.18, r * 0.18, w * 1.1, 10), M.darkSteel);
  hub.rotation.z = Math.PI / 2; spin.add(hub);
  if (lugs) {
    const n = Math.max(14, Math.round(r * 26)), g = new THREE.BoxGeometry(w * 0.46, r * 0.1, r * 0.14);
    for (let i = 0; i < n; i++) for (const side of [-1, 1]) {
      const a = (i / n) * Math.PI * 2 + (side > 0 ? Math.PI / n : 0);
      const l = new THREE.Mesh(g, M.rubber);
      l.position.set(side * w * 0.25, Math.cos(a) * r * 0.97, Math.sin(a) * r * 0.97);
      l.rotation.x = a; l.rotation.y = side * 0.45; spin.add(l);
    }
  }
  pivot.userData = { r, spin };
  return pivot;
}

function addLabelPlate(parent, z) { box(0.52, 0.12, 0.02, mat(0xffffff, 0.5), 0, 0.9, z, parent); }

// ---------------- Traktor ----------------
export function tractor(color, scale = 1, variant = '') {
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const paint = mat(color, 0.32, 0.45);
  const wb = 2.75;
  // Fahrgestell / Motorblock
  box(0.85, 0.55, 4.0, M.darkSteel, 0, 0.85, 0.35, body);
  // Motorhaube leicht verjüngt
  const hood = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.7, 2.35, 4, 1), paint);
  hood.rotation.set(Math.PI / 2, Math.PI / 4, 0); hood.scale.set(1, 1, 0.9); hood.position.set(0, 1.42, 1.55); hood.castShadow = true; body.add(hood);
  box(0.9, 0.62, 0.08, M.black, 0, 1.38, 2.74, body); // Kühlergrill
  for (const s of [-1, 1]) { box(0.16, 0.1, 0.05, M.light, s * 0.28, 1.6, 2.76, body); box(0.04, 0.3, 1.6, M.black, s * 0.5, 1.4, 1.6, body); }
  // Frontgewicht + Frontkraftheber
  box(0.9, 0.5, 0.35, M.darkSteel, 0, 0.85, 2.85, body);
  // Kabine
  const cab = new THREE.Group(); cab.position.set(0, 1.35, -0.55); body.add(cab);
  box(1.55, 0.12, 1.75, M.darkSteel, 0, 0.06, 0, cab);
  for (const [px, pz] of [[-0.74, 0.82], [0.74, 0.82], [-0.74, -0.82], [0.74, -0.82]]) box(0.07, 1.42, 0.07, M.black, px, 0.8, pz, cab);
  const gl = box(1.46, 1.3, 1.62, M.glass, 0, 0.78, 0, cab); gl.castShadow = false;
  box(1.72, 0.14, 1.95, paint, 0, 1.56, 0.02, cab);
  box(1.6, 0.08, 0.2, M.black, 0, 1.5, 0.92, cab);
  for (const s of [-0.5, 0.5]) box(0.18, 0.08, 0.05, M.light, s, 1.55, 1.0, cab); // Arbeitsscheinwerfer
  const beacon = cyl(0.09, 0.09, 0.16, M.beacon, 10, cab); beacon.position.set(-0.6, 1.71, -0.7);
  // Sitz, Lenkrad
  box(0.5, 0.5, 0.5, M.black, 0, 0.45, -0.2, cab);
  const steer = new THREE.Group(); steer.position.set(0, 0.95, 0.45); steer.rotation.x = -0.9; cab.add(steer);
  const sw = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.025, 6, 18), M.black); steer.add(sw);
  for (const s of [-1, 1]) { const mir = box(0.05, 0.28, 0.2, M.black, s * 1.0, 1.3, 0.75, cab); mir.rotation.y = s * 0.3; box(0.3, 0.03, 0.03, M.black, s * 0.85, 1.35, 0.75, cab); }
  // Auspuff
  const ex = cyl(0.06, 0.06, 1.4, M.darkSteel, 10, body); ex.position.set(0.42, 2.35, 0.55);
  // Kotflügel hinten
  for (const s of [-1, 1]) {
    const fender = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.05, 0.66, 16, 1, true, -Math.PI * 0.55, Math.PI * 1.1), paint);
    fender.rotation.z = Math.PI / 2; fender.position.set(s * 1.02, 0.95, -wb * 0.33); fender.material = paint; fender.castShadow = true; body.add(fender);
    box(0.25, 0.05, 0.3, M.darkSteel, s * 0.7, 0.55, -0.35, body); // Trittstufe
    box(0.05, 0.18, 0.12, M.redLight, s * 1.05, 1.45, -1.55, body);
  }
  // Dreipunkt-Heckhydraulik
  const hitch = new THREE.Group(); hitch.position.set(0, 0.6, -2.15); body.add(hitch);
  for (const s of [-1, 1]) { const arm = box(0.08, 0.08, 0.8, M.darkSteel, s * 0.38, 0, 0.1, hitch); arm.rotation.x = 0.25; }
  box(0.3, 0.3, 0.2, M.darkSteel, 0, 0.35, 0.25, hitch);
  addLabelPlate(body, -2.05);
  // Räder
  const fl = wheel(0.62, 0.42), fr = wheel(0.62, 0.42), rl = wheel(0.95, 0.6), rr = wheel(0.95, 0.6);
  fl.position.set(0.95, 0.62, wb * 0.67); fr.position.set(-0.95, 0.62, wb * 0.67);
  rl.position.set(1.02, 0.95, -wb * 0.33); rr.position.set(-1.02, 0.95, -wb * 0.33);
  g.add(fl, fr, rl, rr);
  if (variant === 'forest') { // Forstschutz: Frontschild, Kabinengitter, Seilwinde
    const steel = mat(0x2c2f31, 0.5, 0.6);
    box(2.3, 0.9, 0.18, steel, 0, 0.75, 3.15, body);
    for (let i = -3; i <= 3; i++) box(0.04, 1.3, 0.04, steel, i * 0.24, 2.15, 0.36, body);
    for (const s of [-1, 1]) for (let i = 0; i < 4; i++) box(0.04, 0.04, 1.7, steel, s * 0.82, 1.7 + i * 0.35, -0.55, body);
    const winch = box(2.2, 1.5, 0.45, mat(0xd1761a, 0.4, 0.4), 0, 1.1, -2.45, body);
    const drum = cyl(0.25, 0.25, 1.6, steel, 12, body); drum.rotation.z = Math.PI / 2; drum.position.set(0, 1.25, -2.15); void winch;
  }
  if (Array.isArray(scale)) g.scale.set(...scale); else g.scale.setScalar(scale);
  g.userData = { steerWheels: [fl, fr], wheels: [fl, fr, rl, rr], steeringWheel: sw, beacon };
  return g;
}

// ---------------- Mähdrescher ----------------
export function combine() {
  const g = new THREE.Group();
  const paint = mat(0x8fae2a, 0.35, 0.35), white = mat(0xe8e6de, 0.45, 0.2);
  box(3.0, 2.7, 6.2, paint, 0, 2.3, -0.9, g);
  box(3.05, 0.4, 6.25, white, 0, 3.75, -0.9, g);
  box(2.6, 1.0, 3.4, paint, 0, 4.4, -1.6, g); // Korntank
  box(2.7, 0.12, 3.5, white, 0, 4.95, -1.6, g);
  // Fahrerhaus
  const cab = new THREE.Group(); cab.position.set(0, 3.1, 1.95); g.add(cab);
  box(1.9, 0.12, 1.6, M.darkSteel, 0, 0, 0, cab);
  const gl = box(1.8, 1.5, 1.5, M.glass, 0, 0.8, 0, cab); gl.castShadow = false;
  box(2.0, 0.15, 1.75, white, 0, 1.62, 0, cab);
  for (const s of [-0.6, -0.2, 0.2, 0.6]) box(0.16, 0.08, 0.05, M.light, s, 1.7, 0.88, cab);
  const beacon = cyl(0.09, 0.09, 0.16, M.beacon, 10, cab); beacon.position.set(0.8, 1.78, -0.5);
  box(0.55, 0.55, 0.55, M.black, 0, 0.4, -0.2, cab);
  // Einzugskanal
  box(1.5, 0.9, 2.0, paint, 0, 1.4, 2.6, g);
  // Strohhäcksler hinten, Leiter
  box(2.4, 0.7, 0.6, M.darkSteel, 0, 1.3, -4.2, g);
  for (let i = 0; i < 6; i++) box(0.5, 0.04, 0.22, M.steel, -1.6, 0.6 + i * 0.42, 1.6, g);
  // Abtankrohr (links, +X), klappbar
  const pipe = new THREE.Group(); pipe.position.set(1.3, 4.6, -0.2); g.add(pipe);
  const tube = cyl(0.2, 0.2, 5.4, paint, 12, pipe); tube.rotation.x = Math.PI / 2; tube.position.z = -2.7;
  box(0.4, 0.5, 0.4, paint, 0, -0.2, -5.4, pipe);
  pipe.rotation.y = 0; // 0 = eingeklappt (nach hinten), PI/2 = ausgeschwenkt nach links
  // Räder
  const fl = wheel(0.92, 0.75), fr = wheel(0.92, 0.75), rl = wheel(0.62, 0.45), rr = wheel(0.62, 0.45);
  fl.position.set(1.45, 0.92, 1.0); fr.position.set(-1.45, 0.92, 1.0); rl.position.set(1.25, 0.62, -2.8); rr.position.set(-1.25, 0.62, -2.8);
  g.add(fl, fr, rl, rr);
  // Schneidwerk (eigenes Asset, 6 m)
  const header = new THREE.Group(); header.position.set(0, 0.55, 4.3); g.add(header);
  box(6.0, 0.35, 1.6, M.darkSteel, 0, 0, 0, header);
  box(6.0, 0.9, 0.12, paint, 0, 0.4, -0.75, header);
  for (const s of [-1, 1]) { const tip = box(0.14, 0.5, 1.8, paint, s * 3.0, 0.15, 0.1, header); tip.rotation.x = 0.1; }
  const reel = new THREE.Group(); reel.position.set(0, 1.15, 0.2); header.add(reel);
  const axle = cyl(0.06, 0.06, 5.8, M.steel, 8, reel); axle.rotation.z = Math.PI / 2;
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; const bat = box(5.8, 0.05, 0.05, mat(0xd2a320, 0.5), 0, Math.sin(a) * 0.5, Math.cos(a) * 0.5, reel); bat.rotation.x = a; }
  g.userData = { steerWheels: [rl, rr], steerInvert: true, wheels: [fl, fr, rl, rr], header, reel, pipe, beacon };
  return g;
}

// ---------------- Pflug ----------------
export function plough() {
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const red = mat(0xb3261e, 0.4, 0.45);
  // Kopfbock + Drehwerk vorne
  box(0.9, 0.9, 0.3, red, 0, 0.85, 1.95, body);
  box(0.25, 0.25, 0.5, M.darkSteel, 0, 0.7, 1.65, body);
  // Hauptrahmen diagonal
  const beam = box(0.16, 0.2, 4.0, red, 0, 0.9, -0.1, body); beam.rotation.y = 0.32;
  for (let i = 0; i < 6; i++) {
    const t = i / 5, z = 1.35 - t * 3.0, x = Math.tan(0.32) * (z + 0.1);
    const leg = box(0.08, 0.7, 0.12, M.darkSteel, x, 0.55, z, body);
    const mb = box(0.04, 0.42, 0.65, M.steel, x - 0.18, 0.22, z - 0.12, body); mb.rotation.set(0.1, -0.7, -0.35); // Streichblech
    const sh = box(0.32, 0.03, 0.2, M.steel, x, 0.05, z + 0.2, body); sh.rotation.y = 0.5; // Schar
    void leg; void sh;
  }
  const sw = wheel(0.35, 0.18, false); sw.position.set(-0.6, 0.35, -1.7); body.add(sw);
  g.userData = { body, workY: -0.05, raiseY: 0.4, wheels: [] };
  return g;
}

// ---------------- Drillmaschine ----------------
export function drill() {
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const blue = mat(0x1f4f8f, 0.4, 0.4);
  box(3.0, 0.15, 0.3, M.darkSteel, 0, 0.6, 1.1, body);
  box(3.0, 0.9, 1.0, blue, 0, 1.25, 0.1, body); // Saatgutbehälter
  box(3.05, 0.08, 1.05, mat(0xcfd4d8, 0.4, 0.3), 0, 1.74, 0.1, body);
  for (let i = 0; i < 24; i++) {
    const x = -1.44 + i * 0.125;
    box(0.02, 0.6, 0.02, M.black, x, 0.55, -0.45, body); // Saatleitungen
    const disc = cyl(0.17, 0.17, 0.02, M.steel, 10, body); disc.rotation.z = Math.PI / 2; disc.position.set(x, 0.18, -0.55);
  }
  const packer = cyl(0.28, 0.28, 3.0, M.darkSteel, 14, body); packer.rotation.z = Math.PI / 2; packer.position.set(0, 0.28, -1.05);
  const fill = box(2.8, 0.05, 0.85, mat(0xc8a96b, 0.9), 0, 1.72, 0.1, body); // Füllstand
  g.userData = { body, workY: 0, raiseY: 0.35, fill, wheels: [] };
  return g;
}

// ---------------- Tandem-Kipper ----------------
export function trailer() {
  const g = new THREE.Group();
  const red = mat(0xa42a1f, 0.4, 0.4);
  box(0.12, 0.12, 2.0, M.darkSteel, 0, 0.75, 3.0, g); // Deichsel
  box(0.25, 0.1, 0.25, M.darkSteel, 0, 0.75, 3.95, g);
  box(1.1, 0.25, 5.0, M.darkSteel, 0, 0.95, 0.2, g); // Rahmen
  const tip = new THREE.Group(); tip.position.set(0, 1.1, -2.3); g.add(tip); // Kipp-Pivot hinten
  const bed = new THREE.Group(); bed.position.set(0, 0, 2.55); tip.add(bed);
  box(2.45, 0.1, 5.2, red, 0, 0.05, 0, bed);
  for (const s of [-1, 1]) { box(0.07, 1.3, 5.2, red, s * 1.2, 0.7, 0, bed); for (let i = 0; i < 5; i++) box(0.09, 1.3, 0.08, M.darkSteel, s * 1.24, 0.7, -2.2 + i * 1.1, bed); }
  box(2.45, 1.3, 0.07, red, 0, 0.7, 2.6, bed);
  const gate = new THREE.Group(); gate.position.set(0, 1.35, -2.6); bed.add(gate);
  box(2.45, 1.3, 0.07, red, 0, -0.65, 0, gate);
  const load = box(2.3, 1.2, 5.05, mat(0xd8b24a, 0.95), 0, 0.65, 0, bed); load.castShadow = false;
  const wheels = [];
  for (const z of [-0.55, -1.75]) for (const s of [-1, 1]) { const w = wheel(0.55, 0.45); w.position.set(s * 1.0, 0.55, z); g.add(w); wheels.push(w); }
  for (const s of [-1, 1]) box(0.12, 0.08, 0.04, M.redLight, s * 1.05, 0.95, -2.35, g);
  g.userData = { tip, gate, load, wheels };
  return g;
}

// ---------------- Spielfigur ----------------
// Karierter Hemdstoff (Canvas)
const shirtCache = new Map();
function checkTex(c1, c2) {
  const key = c1 + c2; if (shirtCache.has(key)) return shirtCache.get(key);
  const c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d');
  x.fillStyle = c1; x.fillRect(0, 0, 32, 32); x.fillStyle = c2; x.globalAlpha = 0.55; x.fillRect(0, 12, 32, 8); x.fillRect(12, 0, 8, 32);
  x.globalAlpha = 0.25; x.fillStyle = '#ffffff'; x.fillRect(0, 15, 32, 2); x.fillRect(15, 0, 2, 32);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(2, 2); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.NearestFilter;
  shirtCache.set(key, t); return t;
}
const rounded = (r, h, m, seg = 10) => { const o = new THREE.Mesh(new THREE.CapsuleGeometry(r, h, 4, seg), m); o.castShadow = true; return o; };

// Detaillierte Spielfigur: Gesicht, Haare, Hut/Kappe, Latzhose, kariertes Hemd, Arme mit Händen, Stiefel
export function farmer(opts = {}) {
  if (typeof opts === 'number') opts = { overall: opts };
  const { overall = 0x2a4f8a, shirt = ['#b8322a', '#5a1410'], skin = 0xe2b58f, hair = 0x5a3a22, hat = 'cap', hatColor = 0x2d5a27, apron = false, spheres = false } = opts;
  const g = new THREE.Group();
  const cloth = mat(overall, 0.85), skinM = mat(skin, 0.65), shirtM = new THREE.MeshStandardMaterial({ map: checkTex(...shirt), roughness: 0.9 });
  const boot = mat(0x2a1d14, 0.7), hairM = mat(hair, 0.9), dark = mat(0x161616, 0.5);
  // Beine mit Hüftgelenk
  const legs = [];
  for (const s of [-1, 1]) {
    const leg = new THREE.Group(); leg.name = s < 0 ? 'leg_R' : 'leg_L'; leg.position.set(s * 0.11, 0.92, 0); g.add(leg); legs.push(leg);
    const thigh = rounded(0.085, 0.36, cloth); thigh.position.y = -0.24; leg.add(thigh);
    const shin = rounded(0.075, 0.34, cloth); shin.position.y = -0.62; leg.add(shin);
    const b = box(0.15, 0.16, 0.28, boot, 0, -0.85, 0.04, leg); void b;
    box(0.16, 0.04, 0.3, mat(0x111111, 0.9), 0, -0.92, 0.04, leg);
  }
  // Rumpf: Hemd + Latzhose
  const torso = new THREE.Group(); torso.name = 'torso'; torso.position.y = 1.2; g.add(torso);
  const chest = rounded(0.2, 0.32, shirtM, 12); chest.scale.set(1.1, 1, 0.68); torso.add(chest);
  const bib = box(0.3, 0.28, 0.05, cloth, 0, -0.02, 0.13, torso);
  box(0.42, 0.22, 0.29, cloth, 0, -0.26, 0, torso); // Hosenbund
  for (const s of [-1, 1]) { const strap = box(0.05, 0.36, 0.02, cloth, s * 0.1, 0.16, 0.14, torso); strap.rotation.z = s * 0.12; box(0.035, 0.035, 0.02, mat(0xd8c070, 0.3, 0.8), s * 0.1, 0.08, 0.16, torso); }
  box(0.1, 0.07, 0.02, cloth, 0, 0.02, 0.16, torso); // Brusttasche
  void bib;
  if (apron) { const ap = box(0.36, 0.55, 0.02, mat(0xf4f1ea, 0.9), 0, -0.18, 0.17, torso); void ap; box(0.44, 0.03, 0.31, mat(0xf4f1ea, 0.9), 0, -0.02, 0, torso); }
  // Arme mit Schulter- und Ellbogengelenk, Hände
  const arms = [];
  for (const s of [-1, 1]) {
    const arm = new THREE.Group(); arm.name = s < 0 ? 'arm_R' : 'arm_L'; arm.position.set(s * 0.27, 0.2, 0); torso.add(arm); arms.push(arm);
    const upper = rounded(0.065, 0.24, shirtM); upper.position.y = -0.17; arm.add(upper);
    const fore = new THREE.Group(); fore.name = (s < 0 ? 'forearm_R' : 'forearm_L'); fore.position.y = -0.33; fore.rotation.x = -0.25; arm.add(fore);
    const lower = rounded(0.058, 0.22, shirtM); lower.position.y = -0.14; fore.add(lower);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), skinM); hand.scale.set(0.9, 1.15, 0.8); hand.position.y = -0.31; hand.castShadow = true; fore.add(hand);
    arm.userData.fore = fore;
  }
  // Kopf
  const head = new THREE.Group(); head.name = 'head'; head.position.y = 1.66; g.add(head);
  const neck = cyl(0.06, 0.07, 0.1, skinM, 8, head); neck.position.y = -0.12;
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.13, 18, 14), skinM); skull.scale.set(0.95, 1.08, 1); skull.castShadow = true; head.add(skull);
  for (const s of [-1, 1]) {
    const eyeW = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), mat(0xffffff, 0.3)); eyeW.position.set(s * 0.045, 0.02, 0.115); head.add(eyeW);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.012, 6, 5), dark); pupil.position.set(s * 0.045, 0.02, 0.133); head.add(pupil);
    box(0.05, 0.012, 0.01, hairM, s * 0.047, 0.058, 0.122, head); // Augenbrauen
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), skinM); ear.scale.set(0.5, 1, 0.8); ear.position.set(s * 0.125, 0.0, 0); head.add(ear);
  }
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.06, 6), skinM); nose.rotation.x = Math.PI / 2; nose.position.set(0, -0.01, 0.14); head.add(nose);
  box(0.06, 0.012, 0.01, mat(0x9a4a3a, 0.6), 0, -0.06, 0.122, head); // Mund
  const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.135, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), hairM); hairCap.position.y = 0.015; hairCap.rotation.x = -0.15; head.add(hairCap);
  box(0.24, 0.1, 0.06, hairM, 0, -0.01, -0.11, head);
  if (hat === 'cap') {
    const crown = new THREE.Mesh(new THREE.SphereGeometry(0.14, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), mat(hatColor, 0.8)); crown.position.y = 0.04; head.add(crown);
    const brim = box(0.2, 0.02, 0.14, mat(hatColor, 0.8), 0, 0.05, 0.17, head); void brim;
  } else if (hat === 'tracht') { // grüner Trachtenhut mit Feder
    const brim = cyl(0.21, 0.21, 0.02, mat(0x2f4a2a, 0.85), 18, head); brim.position.y = 0.09;
    const crown = cyl(0.11, 0.13, 0.14, mat(0x2f4a2a, 0.85), 16, head); crown.position.y = 0.16;
    const band = cyl(0.132, 0.132, 0.03, mat(0x6b3a1e, 0.7), 16, head); band.position.y = 0.11;
    const feather = box(0.02, 0.18, 0.04, mat(0xf0f0e8, 0.8), 0.1, 0.22, -0.04, head); feather.rotation.z = -0.4;
  } else if (hat === 'scarf') { // Kopftuch
    const sc = new THREE.Mesh(new THREE.SphereGeometry(0.142, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), mat(0xb8322a, 0.85)); sc.position.y = 0.02; sc.rotation.x = -0.25; head.add(sc);
    const knot = box(0.08, 0.06, 0.06, mat(0xb8322a, 0.85), 0, -0.03, -0.14, head); void knot;
  }
  // Kugeln vorne (Bauch) und hinten (Rücken) – Größe wird von außen gesetzt
  let sph = null;
  if (spheres) {
    const sm = new THREE.MeshStandardMaterial({ color: overall, roughness: 0.75 });
    const front = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 18), sm), back = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 18), sm);
    front.castShadow = back.castShadow = true; front.name = 'sphere_front'; back.name = 'sphere_back'; torso.add(front, back);
    sph = { front, back };
  }
  g.userData = { legs, arms, head, torso, spheres: sph };
  return g;
}
// Kugelradius in Metern setzen (Bauch vorne, Rücken hinten)
export function setSpheres(fig, r) {
  const s = fig.userData.spheres; if (!s) return;
  s.front.scale.setScalar(r); s.back.scale.setScalar(r);
  s.front.position.set(0, 0.04, 0.08 + r * 0.92); s.back.position.set(0, -0.22, -0.08 - r * 0.92);
}

// ---------------- Gebäude ----------------
function gableRoof(w, d, h, overhang, m) {
  const shape = new THREE.Shape();
  shape.moveTo(-w / 2 - overhang, 0); shape.lineTo(0, h); shape.lineTo(w / 2 + overhang, 0); shape.lineTo(-w / 2 - overhang, 0);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: d + overhang * 2, bevelEnabled: false });
  geo.translate(0, 0, -(d + overhang * 2) / 2);
  const o = new THREE.Mesh(geo, m); o.castShadow = true; o.receiveShadow = true; return o;
}
function windowAt(parent, x, y, z, ry, w = 1.0, h = 1.2, shutters = true) {
  const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry; parent.add(g);
  box(w + 0.16, h + 0.16, 0.06, mat(0xf4f1ea, 0.6), 0, 0, 0, g);
  box(w, h, 0.08, mat(0x2a3a44, 0.15, 0.3), 0, 0, 0.01, g);
  box(0.05, h, 0.1, mat(0xf4f1ea, 0.6), 0, 0, 0.02, g);
  if (shutters) for (const s of [-1, 1]) box(w * 0.5, h, 0.05, mat(0x3d5a2a, 0.7), s * (w * 0.78), 0, 0.02, g);
  return g;
}

export function farmhouse() {
  const g = new THREE.Group();
  const plaster = mat(0xf2ece0, 0.9), roof = mat(0x8c3a24, 0.8), wood = mat(0x6b4526, 0.85);
  const W = 14, D = 12, H = 6.2;
  box(W, 0.6, D, mat(0x9a9a92, 0.9), 0, 0.3, 0, g);
  box(W, H - 0.6, D, plaster, 0, 0.6 + (H - 0.6) / 2, 0, g);
  const r = gableRoof(D, W, 3.8, 0.8, roof); r.rotation.y = Math.PI / 2; r.position.y = H; g.add(r);
  for (const s of [-1, 1]) { // Giebelseiten
    const gs = new THREE.Shape(); gs.moveTo(-D / 2, 0); gs.lineTo(0, 3.7); gs.lineTo(D / 2, 0);
    const gm = new THREE.Mesh(new THREE.ShapeGeometry(gs), wood); gm.position.set(s * W / 2, H, 0); gm.rotation.y = s * Math.PI / 2; g.add(gm);
  }
  for (const fl of [1.9, 4.6]) for (const x of [-4.5, -1.5, 1.5, 4.5]) { if (fl < 3 && x === 1.5) continue; windowAt(g, x, fl, D / 2 + 0.03, 0); windowAt(g, x, fl, -D / 2 - 0.03, Math.PI); }
  for (const z of [-3, 0, 3]) for (const fl of [1.9, 4.6]) { windowAt(g, W / 2 + 0.03, fl, z, Math.PI / 2); windowAt(g, -W / 2 - 0.03, fl, z, -Math.PI / 2); }
  box(1.2, 2.2, 0.12, wood, 1.5, 1.7, D / 2 + 0.05, g); // Tür
  // Holzbalkon mit Blumen
  box(W - 1, 0.15, 1.3, wood, 0, 3.55, D / 2 + 0.65, g);
  for (let i = 0; i < 40; i++) box(0.06, 0.95, 0.04, wood, -W / 2 + 0.8 + i * 0.32, 4.05, D / 2 + 1.28, g);
  box(W - 1, 0.08, 0.1, wood, 0, 4.55, D / 2 + 1.28, g);
  box(W - 1.2, 0.22, 0.25, mat(0x8a5b33, 0.9), 0, 4.68, D / 2 + 1.3, g);
  for (let i = 0; i < 26; i++) { const f = box(0.25, 0.22, 0.25, mat([0xd8262e, 0xe85a9b, 0xf2f2f2][i % 3], 0.8), -W / 2 + 0.9 + i * 0.47, 4.86, D / 2 + 1.3, g); f.castShadow = false; }
  box(0.9, 2.4, 0.9, plaster, 3.5, H + 2.4, -2, g); // Kamin
  return g;
}

function corrugatedTexture(base = '#9aa0a4') {
  const c = document.createElement('canvas'); c.width = 128; c.height = 8;
  const x = c.getContext('2d'); x.fillStyle = base; x.fillRect(0, 0, 128, 8);
  for (let i = 0; i < 128; i += 8) { x.fillStyle = 'rgba(0,0,0,0.18)'; x.fillRect(i, 0, 3, 8); x.fillStyle = 'rgba(255,255,255,0.12)'; x.fillRect(i + 4, 0, 1, 8); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function machineHall() {
  const g = new THREE.Group();
  const W = 26, D = 18, H = 7;
  const tex = corrugatedTexture(); tex.repeat.set(W / 2, 1);
  const wall = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55, metalness: 0.5 });
  box(W, 0.2, D, mat(0x8d8d88, 0.95), 0, 0.1, 0, g);
  box(W, H, 0.2, wall, 0, H / 2, -D / 2, g);
  for (const s of [-1, 1]) box(0.2, H, D, wall, s * W / 2, H / 2, 0, g);
  box(W, 1.6, 0.2, wall, 0, H - 0.8, D / 2, g); // Sturz über Tor
  for (const x of [-W / 2 + 0.6, -4.3, 4.3, W / 2 - 0.6]) box(0.5, H - 1.6, 0.5, mat(0x5d6366, 0.5, 0.6), x, (H - 1.6) / 2, D / 2, g);
  const r = gableRoof(W, D, 1.6, 0.5, mat(0x5a2f22, 0.7, 0.3)); r.position.y = H; g.add(r);
  for (const x of [-8, 0, 8]) box(2.5, 0.05, 6, mat(0xcfe4ea, 0.2, 0.1, { transparent: true, opacity: 0.7 }), x, H + 0.85, 2, g);
  for (const s of [-1, 1]) box(0.3, 0.2, 0.2, M.light, s * 5, H - 0.3, D / 2 + 0.15, g);
  return g;
}

export function silo(r = 4, h = 14, color = 0xc8ccd0) {
  const g = new THREE.Group();
  const tex = corrugatedTexture('#c8ccd0'); tex.repeat.set(24, 1); tex.rotation = Math.PI / 2;
  const s = cyl(r, r, h, new THREE.MeshStandardMaterial({ color, map: tex, roughness: 0.4, metalness: 0.7 }), 28, g); s.position.y = h / 2;
  const c = new THREE.Mesh(new THREE.ConeGeometry(r * 1.03, r * 0.6, 28), mat(0xb5b9bd, 0.4, 0.7)); c.position.y = h + r * 0.3; c.castShadow = true; g.add(c);
  for (let i = 0; i < Math.floor(h / 0.5); i++) box(0.5, 0.04, 0.04, M.steel, 0, 0.5 + i * 0.5, r + 0.25, g);
  return g;
}

export function cowBarn() {
  const g = new THREE.Group();
  const wood = mat(0x7a4f2c, 0.9), W = 20, D = 14, H = 4.5;
  box(W, 1.2, D, mat(0xb9b3a6, 0.9), 0, 0.6, 0, g);
  box(W, H - 1.2, D, wood, 0, 1.2 + (H - 1.2) / 2, 0, g);
  for (let i = 0; i < 6; i++) box(1.8, 0.9, 0.1, mat(0x2a2a2a, 0.8), -7.5 + i * 3, 3.3, D / 2 + 0.02, g); // Lüftungsöffnungen
  box(4, 3.6, 0.15, mat(0x5b3a1e, 0.9), 0, 1.8, D / 2 + 0.05, g);
  const r = gableRoof(W, D, 3.5, 0.9, mat(0x6e6e6e, 0.6, 0.4)); r.position.y = H; g.add(r);
  return g;
}

export function cow() {
  const g = new THREE.Group();
  const white = mat(0xf1efe8, 0.9), black = mat(0x222222, 0.9), pink = mat(0xd9a3a0, 0.8);
  box(0.75, 0.8, 1.9, white, 0, 1.15, 0, g);
  box(0.77, 0.5, 0.7, black, 0, 1.25, 0.3, g); box(0.77, 0.45, 0.5, black, 0, 1.05, -0.55, g);
  const head = new THREE.Group(); head.position.set(0, 1.3, 1.05); g.add(head);
  box(0.4, 0.45, 0.55, black, 0, 0, 0.15, head); box(0.36, 0.25, 0.18, pink, 0, -0.12, 0.45, head);
  for (const s of [-1, 1]) box(0.15, 0.05, 0.05, mat(0xe8e2c8, 0.5), s * 0.24, 0.22, 0, head);
  for (const [x, z] of [[-0.25, 0.7], [0.25, 0.7], [-0.25, -0.7], [0.25, -0.7]]) box(0.16, 0.8, 0.16, white, x, 0.4, z, g);
  box(0.3, 0.12, 0.3, pink, 0, 0.72, -0.5, g);
  g.userData = { head };
  return g;
}

// Kirche mit Zwiebelturm
export function church() {
  const g = new THREE.Group();
  const plaster = mat(0xf3e9c8, 0.9), roof = mat(0x7d3423, 0.8);
  box(10, 8, 20, plaster, 0, 4, 0, g);
  const r = gableRoof(10, 20, 5, 0.5, roof); r.position.y = 8; g.add(r);
  box(5, 20, 5, plaster, 0, 10, 11, g);
  for (const s of [-1, 1]) windowAt(g, s * 2.53, 16, 11, s * Math.PI / 2, 0.9, 2.2, false);
  const pts = []; // Zwiebelprofil
  const prof = [[2.7, 0], [2.9, 0.6], [3.3, 1.6], [3.1, 2.6], [2.2, 3.4], [1.0, 4.1], [0.5, 4.6], [0.35, 5.2], [0.6, 5.6], [0.4, 6.1], [0.05, 6.8]];
  for (const [x, y] of prof) pts.push(new THREE.Vector2(x, y));
  const dome = new THREE.Mesh(new THREE.LatheGeometry(pts, 24), mat(0x2e4d36, 0.4, 0.5)); dome.position.set(0, 20, 11); dome.castShadow = true; g.add(dome);
  const cross = new THREE.Group(); cross.position.set(0, 26.8, 11); g.add(cross);
  box(0.12, 1.4, 0.12, mat(0xd4af37, 0.3, 0.9), 0, 0.7, 0, cross); box(0.7, 0.12, 0.12, mat(0xd4af37, 0.3, 0.9), 0, 1.0, 0, cross);
  return g;
}

export function house(wallColor, roofColor = 0x8c3a24, w = 9, d = 10, h = 5.8) {
  const g = new THREE.Group();
  box(w, h, d, mat(wallColor, 0.9), 0, h / 2, 0, g);
  const r = gableRoof(w, d, 3.2, 0.6, mat(roofColor, 0.8)); r.position.y = h; g.add(r);
  for (const fl of [1.6, 4.2]) for (const x of [-w / 4, w / 4]) { windowAt(g, x, fl, d / 2 + 0.03, 0, 0.9, 1.1); windowAt(g, x, fl, -d / 2 - 0.03, Math.PI, 0.9, 1.1); }
  return g;
}

// Holzschild mit Text (Canvas)
export function signBoard(text, sub = '') {
  const c = document.createElement('canvas'); c.width = 512; c.height = 160;
  const x = c.getContext('2d');
  x.fillStyle = '#2d5a27'; x.fillRect(0, 0, 512, 160); x.strokeStyle = '#f4f1ea'; x.lineWidth = 8; x.strokeRect(8, 8, 496, 144);
  x.fillStyle = '#f4f1ea'; x.font = 'bold 44px system-ui, sans-serif'; x.textAlign = 'center'; x.fillText(text, 256, sub ? 72 : 95);
  if (sub) { x.font = '30px system-ui, sans-serif'; x.fillText(sub, 256, 122); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const g = new THREE.Group();
  const face = new THREE.MeshStandardMaterial({ map: t, roughness: 0.8 });
  const board = new THREE.Mesh(new THREE.BoxGeometry(5, 1.56, 0.1), [M.black, M.black, M.black, M.black, face, face]);
  board.position.y = 2.6; board.castShadow = true; g.add(board);
  for (const s of [-1, 1]) box(0.14, 2.6, 0.14, mat(0x5a3b20, 0.9), s * 2.2, 1.3, -0.08, g);
  return g;
}

// ---------------- Grubber ----------------
export function cultivator() {
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const red = mat(0xb3261e, 0.4, 0.45);
  box(0.9, 0.9, 0.3, red, 0, 0.85, 1.35, body);
  for (const z of [0.8, 0, -0.7]) box(4.0, 0.14, 0.14, red, 0, 0.75, z, body);
  for (let i = 0; i < 13; i++) { const x = -1.8 + i * 0.3, z = i % 2 ? 0.5 : -0.25; const t = box(0.06, 0.75, 0.08, M.darkSteel, x, 0.38, z, body); t.rotation.x = 0.35; }
  const roll = cyl(0.27, 0.27, 4.0, M.darkSteel, 14, body); roll.rotation.z = Math.PI / 2; roll.position.set(0, 0.27, -1.2);
  g.userData = { body, workY: 0, raiseY: 0.4, wheels: [] };
  return g;
}

// ---------------- Forst ----------------
function crane(color, len = 7) {
  const base = new THREE.Group(); // dreht um Y
  const steel = mat(color, 0.45, 0.45);
  cyl(0.35, 0.45, 0.8, M.darkSteel, 12, base).position.y = 0.4;
  const boom = new THREE.Group(); boom.position.y = 0.9; boom.rotation.x = -0.5; base.add(boom);
  box(0.28, 0.32, len * 0.5, steel, 0, 0, len * 0.25, boom);
  const stick = new THREE.Group(); stick.position.z = len * 0.5; stick.rotation.x = 1.2; boom.add(stick);
  box(0.24, 0.26, len * 0.5, steel, 0, 0, len * 0.25, stick);
  const head = new THREE.Group(); head.position.z = len * 0.5; stick.add(head);
  return { base, boom, stick, head };
}
export function harvester() {
  const g = new THREE.Group(); const paint = mat(0x5e7a2e, 0.4, 0.4), dark = mat(0x2a2d2e, 0.6, 0.4);
  box(2.4, 1.1, 3.0, paint, 0, 1.5, -2.0, g);           // Motorrahmen hinten
  box(2.3, 0.9, 3.0, paint, 0, 1.35, 1.4, g);           // Vorderrahmen
  box(0.9, 0.6, 1.0, dark, 0, 1.2, -0.3, g);            // Knickgelenk
  const cab = new THREE.Group(); cab.position.set(0, 1.85, 1.0); g.add(cab);
  const gl = box(1.8, 1.6, 1.8, M.glass, 0, 0.8, 0, cab); gl.castShadow = false;
  for (const [x, z] of [[-0.88, 0.88], [0.88, 0.88], [-0.88, -0.88], [0.88, -0.88]]) box(0.08, 1.65, 0.08, dark, x, 0.8, z, cab);
  box(2.0, 0.14, 2.0, paint, 0, 1.68, 0, cab);
  for (const s of [-0.6, -0.2, 0.2, 0.6]) box(0.16, 0.08, 0.05, M.light, s, 1.6, 1.0, cab);
  const beacon = cyl(0.09, 0.09, 0.16, M.beacon, 10, cab); beacon.position.set(0.7, 1.8, -0.6);
  const cr = crane(0x5e7a2e, 9); cr.base.position.set(0, 1.8, 2.6); g.add(cr.base);
  const headBox = box(0.9, 1.1, 0.7, mat(0xd8a21c, 0.4, 0.4), 0, -0.5, 0, cr.head); void headBox;
  const saw = box(0.06, 0.12, 0.8, M.steel, 0.5, -0.9, 0.2, cr.head); void saw;
  const wheels = [];
  for (const z of [2.3, 0.9, -1.2, -2.6]) for (const sd of [-1, 1]) { const w = wheel(0.72, 0.6); w.position.set(sd * 1.25, 0.72, z); g.add(w); wheels.push(w); }
  g.userData = { wheels, steerWheels: [], crane: cr, beacon };
  return g;
}
function logLoad(cap, len = 4.2, wid = 2.2) {
  const grp = new THREE.Group(); const wood = mat(0x9b7348, 0.9), end = mat(0xd9b47c, 0.85);
  const n = 18, logs = [];
  for (let i = 0; i < n; i++) {
    const row = Math.floor(i / 6), col = i % 6;
    const l = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.2, len, 8), [wood, end, end]); l.rotation.x = Math.PI / 2;
    l.position.set(-wid / 2 + 0.2 + col * (wid - 0.4) / 5 + (row % 2) * 0.1, 0.2 + row * 0.34, 0); l.castShadow = true; grp.add(l); logs.push(l);
  }
  grp.userData = { logs, cap };
  return grp;
}
export function setLogLoad(load, amount) { const n = Math.ceil(Math.min(1, amount / load.userData.cap) * load.userData.logs.length); load.userData.logs.forEach((l, i) => { l.visible = i < n; }); }
function bunk(parent, z0, len, wid, color) {
  const steel = mat(color, 0.45, 0.45);
  for (let i = 0; i < 4; i++) { const z = z0 - i * (len / 3); box(wid, 0.15, 0.2, steel, 0, 0, z, parent); for (const s of [-1, 1]) box(0.12, 1.6, 0.12, steel, s * wid / 2, 0.8, z, parent); }
}
export function forwarder() {
  const g = new THREE.Group(); const paint = mat(0x5e7a2e, 0.4, 0.4), dark = mat(0x2a2d2e, 0.6, 0.4);
  box(2.3, 1.1, 3.3, paint, 0, 1.45, 3.0, g);
  const cab = new THREE.Group(); cab.position.set(0, 2.0, 3.5); g.add(cab);
  const gl = box(1.7, 1.5, 1.6, M.glass, 0, 0.75, 0, cab); gl.castShadow = false;
  box(1.9, 0.14, 1.8, paint, 0, 1.55, 0, cab);
  for (const s of [-0.5, 0, 0.5]) box(0.16, 0.08, 0.05, M.light, s, 1.48, 0.86, cab);
  const beacon = cyl(0.09, 0.09, 0.16, M.beacon, 10, cab); beacon.position.set(0.6, 1.7, -0.5);
  box(0.9, 0.6, 1.0, dark, 0, 1.2, 1.1, g);
  box(1.0, 0.4, 5.6, dark, 0, 1.15, -1.9, g);
  const bk = new THREE.Group(); bk.position.set(0, 1.4, 0); g.add(bk); bunk(bk, 0.2, 4.6, 2.5, 0x2a2d2e);
  const load = logLoad(14, 4.6, 2.4); load.position.set(0, 1.5, -2.1); g.add(load);
  const cr = crane(0x5e7a2e, 7); cr.base.position.set(0, 1.8, 1.2); cr.base.rotation.y = Math.PI; g.add(cr.base);
  box(0.6, 0.5, 0.6, dark, 0, -0.3, 0, cr.head);
  const wheels = [];
  for (const z of [3.5, 2.2, -1.6, -3.0]) for (const sd of [-1, 1]) { const w = wheel(0.72, 0.6); w.position.set(sd * 1.25, 0.72, z); g.add(w); wheels.push(w); }
  g.userData = { wheels, steerWheels: [], crane: cr, logs: load, beacon };
  return g;
}
export function woodtrailer() {
  const g = new THREE.Group(); const paint = mat(0xd1761a, 0.4, 0.4), dark = mat(0x2a2d2e, 0.6, 0.4);
  box(0.14, 0.14, 2.2, dark, 0, 0.75, 2.6, g);
  box(0.8, 0.25, 4.8, dark, 0, 0.95, 0.0, g);
  const bk = new THREE.Group(); bk.position.set(0, 1.1, 0); g.add(bk); bunk(bk, 1.6, 4.4, 2.2, 0xd1761a);
  const load = logLoad(9, 4.4, 2.1); load.position.set(0, 1.2, -0.6); g.add(load);
  const cr = crane(0xd1761a, 6); cr.base.position.set(0, 1.1, 2.1); cr.base.rotation.y = Math.PI; g.add(cr.base);
  box(0.5, 0.45, 0.5, dark, 0, -0.3, 0, cr.head);
  const wheels = [];
  for (const z of [-0.9, -2.0]) for (const sd of [-1, 1]) { const w = wheel(0.55, 0.45); w.position.set(sd * 1.0, 0.55, z); g.add(w); wheels.push(w); }
  void paint;
  g.userData = { wheels, crane: cr, logs: load };
  return g;
}
// Holzpolter (Stapel am Boden)
export function logPile() { const p = logLoad(15, 4.2, 2.6); p.userData.pile = true; return p; }

// ---------------- Weinbau ----------------
export function grapeHarvester() {
  const g = new THREE.Group(); const paint = mat(0xc5452a, 0.4, 0.4), dark = mat(0x2a2d2e, 0.6, 0.4);
  // Portalrahmen über der Rebzeile
  for (const s of [-1, 1]) { box(0.35, 2.6, 4.6, paint, s * 1.05, 1.9, 0, g); box(0.5, 0.5, 1.2, dark, s * 1.05, 0.9, 1.6, g); }
  box(2.5, 0.5, 4.6, paint, 0, 3.4, 0, g);
  for (const s of [-1, 1]) box(0.9, 1.0, 2.6, mat(0x9a9fa3, 0.4, 0.6), s * 0.8, 4.1, -0.9, g); // Traubenbunker
  const cab = new THREE.Group(); cab.position.set(0, 3.65, 1.4); g.add(cab);
  const gl = box(1.6, 1.4, 1.4, M.glass, 0, 0.7, 0, cab); gl.castShadow = false;
  box(1.8, 0.12, 1.6, paint, 0, 1.45, 0, cab);
  const beacon = cyl(0.09, 0.09, 0.16, M.beacon, 10, cab); beacon.position.set(0.6, 1.6, -0.5);
  const shaker = new THREE.Group(); shaker.position.set(0, 1.4, 0.8); g.add(shaker);
  for (const s of [-1, 1]) for (let i = 0; i < 5; i++) box(0.05, 0.05, 1.4, mat(0xe0d8c0, 0.5), s * 0.45, -0.3 + i * 0.22, 0, shaker);
  const fl = wheel(0.62, 0.42), fr = wheel(0.62, 0.42), rl = wheel(0.62, 0.42), rr = wheel(0.62, 0.42);
  fl.position.set(1.05, 0.62, 1.6); fr.position.set(-1.05, 0.62, 1.6); rl.position.set(1.05, 0.62, -1.6); rr.position.set(-1.05, 0.62, -1.6);
  g.add(fl, fr, rl, rr);
  g.userData = { wheels: [fl, fr, rl, rr], steerWheels: [fl, fr], shaker, beacon };
  return g;
}
export function vineMulcher() {
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const c = mat(0x2f6b8f, 0.4, 0.4);
  box(0.6, 0.6, 0.25, c, 0, 0.7, 0.75, body);
  box(1.7, 0.35, 1.1, c, 0, 0.3, 0, body);
  const roll = cyl(0.12, 0.12, 1.6, M.darkSteel, 10, body); roll.rotation.z = Math.PI / 2; roll.position.set(0, 0.12, -0.55);
  g.userData = { body, workY: 0, raiseY: 0.3, wheels: [] }; return g;
}
export function vineSprayer() {
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const tank = new THREE.Mesh(new THREE.SphereGeometry(0.75, 16, 10), mat(0xe8e6de, 0.35, 0.1)); tank.scale.set(1, 0.9, 1.2); tank.position.set(0, 1.05, 0.3); tank.castShadow = true; body.add(tank);
  box(0.9, 0.15, 1.6, M.darkSteel, 0, 0.35, 0.2, body);
  const fan = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.12, 8, 20), mat(0x2f6b8f, 0.4, 0.4)); fan.position.set(0, 0.95, -0.8); body.add(fan);
  for (const s of [-1, 1]) { const w = wheel(0.35, 0.22, false); w.position.set(s * 0.6, 0.35, 0.1); body.add(w); }
  g.userData = { body, workY: 0, raiseY: 0.05, wheels: [] }; return g;
}
export function vineTrimmer() {
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const c = mat(0x2f6b8f, 0.4, 0.4);
  box(0.25, 0.25, 0.6, c, 0, 1.1, 0.5, body);
  box(2.6, 0.12, 0.12, c, 0, 2.1, 0, body);
  for (const s of [-1, 1]) { box(0.1, 1.6, 0.12, c, s * 1.25, 1.3, 0, body); box(0.04, 1.5, 0.3, M.steel, s * 1.12, 1.3, 0, body); }
  box(2.3, 0.05, 0.3, M.steel, 0, 2.0, 0, body);
  g.userData = { body, workY: 0, raiseY: 0.2, wheels: [] }; return g;
}

// ---------------- Gebäude: Sägewerk, Weinkellerei ----------------
export function sawmill() {
  const g = new THREE.Group(); const wood = mat(0x7a5432, 0.9), steel = mat(0x8a8d90, 0.5, 0.6);
  box(36, 0.2, 24, mat(0x8d8d88, 0.95), 0, 0.1, 0, g);
  box(24, 7, 12, wood, -4, 3.5, 4, g);
  const r = gableRoof(24, 12, 2.2, 0.6, mat(0x5b5b5b, 0.6, 0.4)); r.position.set(-4, 7, 4); g.add(r);
  box(14, 0.8, 3, steel, 6, 1.2, -6, g); // Förderband
  const chimney = cyl(0.5, 0.6, 14, steel, 12, g); chimney.position.set(-14, 7, 8);
  for (let i = 0; i < 4; i++) { const p = logPile(); p.position.set(10 + (i % 2) * 5, 0, 2 + Math.floor(i / 2) * 6); g.add(p); }
  return g;
}
export function winery() {
  const g = new THREE.Group();
  const h = house(0xf3e9c8, 0x7d3423, 24, 18, 6); g.add(h);
  for (let i = 0; i < 4; i++) { const t = cyl(1.2, 1.2, 5.5, mat(0xc9ccd0, 0.25, 0.85), 16, g); t.position.set(-9 + i * 3.2, 2.75, 11.5); }
  for (let i = 0; i < 6; i++) { const b = cyl(0.55, 0.55, 1.1, mat(0x6b4526, 0.8), 12, g); b.rotation.x = Math.PI / 2; b.position.set(4 + (i % 3) * 1.3, 0.55 + Math.floor(i / 3) * 1.05, 11); }
  return g;
}
