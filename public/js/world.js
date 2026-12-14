import * as THREE from '/vendor/three.module.js';
import { FIELDS, CELL, S, ZONES, ROADS, BUILDINGS, VILLAGE, DEALER_SLOTS, fieldCols, fieldRows, sampleRoad, roadClearance, fieldAt } from '/shared/config.js';
import * as Mdl from './models.js';

let seed = 12345;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

function noiseTexture(base, vary, size = 256, specks = 0) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const x = c.getContext('2d'); x.fillStyle = base; x.fillRect(0, 0, size, size);
  const img = x.getImageData(0, 0, size, size);
  for (let i = 0; i < img.data.length; i += 4) { const n = (rnd() - 0.5) * vary; img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n * 0.6; }
  x.putImageData(img, 0, 0);
  for (let i = 0; i < specks; i++) { x.fillStyle = `rgba(${rnd() > 0.5 ? '255,255,255' : '0,0,0'},0.08)`; x.fillRect(rnd() * size, rnd() * size, 2 + rnd() * 4, 2 + rnd() * 4); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

// Freie Fläche? (Abstand zu Straßen, Feldern, Gebäuden)
const ALL_BUILDINGS = [...BUILDINGS, ...VILLAGE];
const PASTURE = { x0: -165, x1: -100, z0: -62, z1: 0 };
const FARMYARD = { x0: -70, x1: 45, z0: -66, z1: 36 };
const inRect = (x, z, r, m = 0) => x > r.x0 - m && x < r.x1 + m && z > r.z0 - m && z < r.z1 + m;
export function isFree(x, z, roadGap = 8, margin = 4) {
  if (roadClearance(x, z) < roadGap) return false;
  for (const [dx, dz] of [[0, 0], [margin, 0], [-margin, 0], [0, margin], [0, -margin]]) if (fieldAt(x + dx, z + dz)) return false;
  for (const b of ALL_BUILDINGS) if (Math.abs(x - b.x) < b.hw + margin && Math.abs(z - b.z) < b.hd + margin) return false;
  for (const zn of Object.values(ZONES)) if (Math.hypot(x - zn.x, z - zn.z) < zn.r + margin) return false;
  if (inRect(x, z, PASTURE, margin) || inRect(x, z, FARMYARD, margin)) return false;
  return true;
}

export function buildWorld(scene) {
  scene.background = new THREE.Color(0x9cc7ea);
  scene.fog = new THREE.Fog(0xb7d3ea, 500, 3000);
  const hemi = new THREE.HemisphereLight(0xcfe6ff, 0x5a6b3a, 0.9); scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.2);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera; sc.left = -70; sc.right = 70; sc.top = 70; sc.bottom = -70; sc.near = 1; sc.far = 400;
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
  scene.add(sun, sun.target);
  return { sun, hemi };
}
export function buildEnv(renderer, scene) {
  const env = new THREE.Scene();
  const geo = new THREE.SphereGeometry(100, 32, 16), cols = [];
  const top = new THREE.Color(0x8fb8e8), hor = new THREE.Color(0xe8eef2), bot = new THREE.Color(0x56603e), c = new THREE.Color();
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) { const y = p.getY(i) / 100; if (y > 0) c.copy(hor).lerp(top, Math.pow(y, 0.6)); else c.copy(hor).lerp(bot, Math.min(1, -y * 4)); cols.push(c.r, c.g, c.b); }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  env.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const sunBlob = new THREE.Mesh(new THREE.SphereGeometry(10, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffffff })); sunBlob.position.set(50, 60, 30); env.add(sunBlob);
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(env, 0.02).texture; scene.environmentIntensity = 0.6;
}
export function buildScenery(scene) {
  const grassTex = noiseTexture('#5f7f38', 34, 256, 900); grassTex.repeat.set(1000, 1000);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(8000, 8000), new THREE.MeshStandardMaterial({ map: grassTex, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
  const padTex = noiseTexture('#8c8a82', 30, 128, 300); padTex.repeat.set(22, 20);
  const pad = new THREE.Mesh(new THREE.PlaneGeometry(FARMYARD.x1 - FARMYARD.x0, FARMYARD.z1 - FARMYARD.z0), new THREE.MeshStandardMaterial({ map: padTex, roughness: 0.95 }));
  pad.rotation.x = -Math.PI / 2; pad.position.set((FARMYARD.x0 + FARMYARD.x1) / 2, 0.02, (FARMYARD.z0 + FARMYARD.z1) / 2); pad.receiveShadow = true; scene.add(pad);
  buildRoads(scene);
  buildMountains(scene);
  buildFarm(scene);
  buildVillage(scene);
  buildGrainStation(scene);
  buildDealer(scene);
  buildVineyard(scene);
  buildPasture(scene);
  buildTrees(scene);
  for (const [k, z] of Object.entries(ZONES)) zoneMarker(scene, z, k === 'grainSell' ? 0xffc83d : k === 'dealer' ? 0xc98bff : 0x5ad1ff);
}

function stripMesh(points, width, material, y, uvScale = 1) {
  const pos = [], uv = [], idx = []; let len = 0;
  for (let i = 0; i < points.length; i++) {
    const [x, z] = points[i]; const p = points[Math.max(0, i - 1)], n = points[Math.min(points.length - 1, i + 1)];
    let dx = n[0] - p[0], dz = n[1] - p[1]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    if (i > 0) len += Math.hypot(x - points[i - 1][0], z - points[i - 1][1]);
    pos.push(x - dz * width / 2, y, z + dx * width / 2, x + dz * width / 2, y, z - dx * width / 2);
    uv.push(0, len / width * uvScale, 1, len / width * uvScale);
    if (i > 0) { const a = (i - 1) * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, material); m.receiveShadow = true; return m;
}
export function roadSamples() { return ROADS.map((r) => ({ r, pts: sampleRoad(r, 3) })); }

function buildRoads(scene) {
  const c = document.createElement('canvas'); c.width = 64; c.height = 256; const x = c.getContext('2d');
  x.fillStyle = '#3d3f42'; x.fillRect(0, 0, 64, 256);
  for (let i = 0; i < 1500; i++) { x.fillStyle = `rgba(${rnd() > 0.5 ? 255 : 0},${rnd() > 0.5 ? 255 : 0},${rnd() > 0.5 ? 255 : 0},0.06)`; x.fillRect(rnd() * 64, rnd() * 256, 1, 1); }
  x.fillStyle = '#e8e8e0'; x.fillRect(2, 0, 2, 256); x.fillRect(60, 0, 2, 256); x.fillRect(31, 0, 2, 120);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  const asphalt = new THREE.MeshStandardMaterial({ map: t, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const shoulder = new THREE.MeshStandardMaterial({ color: 0x7d7461, roughness: 1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  const gravel = new THREE.MeshStandardMaterial({ map: noiseTexture('#9b8c6c', 50, 64, 200), roughness: 1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  ROADS.forEach((r, i) => {
    const pts = sampleRoad(r, 3);
    if (r.gravel) { scene.add(stripMesh(pts, r.w, gravel, 0.045)); return; }
    scene.add(stripMesh(pts, r.w + 2, shoulder, 0.04 + i * 0.001));
    scene.add(stripMesh(pts, r.w, asphalt, 0.05 + i * 0.001, 0.25));
  });
  // Leitpfosten nur dort, wo frei (nicht im Dorf, nicht an Kreuzungen/Einfahrten)
  const post = new THREE.BoxGeometry(0.12, 1.0, 0.12), pm = Mdl.mat(0xf4f4f4, 0.5);
  const list = [];
  for (const r of ROADS) {
    if (r.gravel) continue;
    const pts = sampleRoad(r, 3);
    for (let i = 8; i < pts.length - 8; i += 17) {
      const [a, b] = [pts[i - 1], pts[i + 1]]; const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
      for (const s of [-1, 1]) {
        const px = pts[i][0] - dz / l * (r.w / 2 + 1.3) * s, pz = pts[i][1] + dx / l * (r.w / 2 + 1.3) * s;
        if (roadClearance(px, pz) < 1.0) continue; // zu nah an einer anderen Straße
        if (VILLAGE.some((h) => Math.hypot(px - h.x, pz - h.z) < 45)) continue;
        if (Math.hypot(px, pz - 45) < 60) continue; // Hofeinfahrt
        list.push([px, pz]);
      }
    }
  }
  const inst = new THREE.InstancedMesh(post, pm, list.length); const m4 = new THREE.Matrix4();
  list.forEach(([px, pz], i) => { m4.makeTranslation(px, 0.5, pz); inst.setMatrixAt(i, m4); });
  scene.add(inst);
}

function buildMountains(scene) {
  const rock = Mdl.mat(0x6f7378, 0.95), snow = Mdl.mat(0xf4f7fb, 0.7), forestG = Mdl.mat(0x3b5a2e, 1);
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2 + rnd() * 0.08, r = 2300 + rnd() * 500, h = 350 + rnd() * 600, w = 380 + rnd() * 320;
    const geo = new THREE.ConeGeometry(w, h, 9, 6); const p = geo.attributes.position;
    for (let k = 0; k < p.count; k++) { const y = p.getY(k); if (y < h / 2 - 1) { p.setX(k, p.getX(k) * (0.8 + rnd() * 0.4)); p.setZ(k, p.getZ(k) * (0.8 + rnd() * 0.4)); p.setY(k, y + (rnd() - 0.5) * 40); } }
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, h > 650 ? rock : forestG); m.position.set(Math.cos(a) * r, h / 2 - 25, Math.sin(a) * r); scene.add(m);
    if (h > 600) { const cap = new THREE.Mesh(new THREE.ConeGeometry(w * 0.33, h * 0.33, 9), snow); cap.position.set(m.position.x, h - h * 0.165 - 23, m.position.z); scene.add(cap); }
  }
  const hill = Mdl.mat(0x56783a, 1);
  for (let i = 0; i < 40; i++) { const a = rnd() * Math.PI * 2, r = 1500 + rnd() * 600; const s = new THREE.Mesh(new THREE.SphereGeometry(160 + rnd() * 160, 16, 8), hill); s.scale.y = 0.35; s.position.set(Math.cos(a) * r, -12, Math.sin(a) * r); scene.add(s); }
}

function place(scene, obj, x, z, ry = 0) { obj.position.set(x, 0, z); obj.rotation.y = ry; scene.add(obj); return obj; }
const B = (type) => BUILDINGS.find((b) => b.type === type);

function buildFarm(scene) {
  for (const t of ['farmhouse', 'silo', 'cowbarn']) { const b = B(t); place(scene, t === 'farmhouse' ? Mdl.farmhouse() : t === 'silo' ? Mdl.silo(4, 14) : Mdl.cowBarn(), b.x, b.z, b.rot); }
  const h = B('hall'); place(scene, Mdl.machineHall(), h.x, h.z, h.rot);
  const Z = ZONES.farmRefill;
  const tank = new THREE.Group(); place(scene, tank, Z.x - 7, Z.z - 8);
  const t = Mdl.cyl(1.2, 1.2, 4.5, Mdl.mat(0x2f6b3a, 0.4, 0.4), 18, tank); t.rotation.z = Math.PI / 2; t.position.y = 2.2;
  for (const s of [-1, 1]) Mdl.box(0.2, 1.1, 2, Mdl.M.darkSteel, s * 1.6, 0.55, 0, tank);
  Mdl.box(0.6, 1.6, 0.5, Mdl.mat(0xd9d4c4, 0.5), 3, 0.8, 1.6, tank);
  for (let i = 0; i < 6; i++) { const bx = Z.x + 7 + (i % 3) * 1.2, bz = Z.z - 9 + Math.floor(i / 3) * 1.2; Mdl.box(1.0, 1.1, 1.0, Mdl.mat(0xf0f0ea, 0.9), bx, 0.7, bz, scene); Mdl.box(1.2, 0.15, 1.2, Mdl.mat(0x9c7a4c, 0.9), bx, 0.08, bz, scene); }
  place(scene, Mdl.signBoard('Alpenhof', 'Hof-Tankstelle · Saatgut'), 14, 34, 0);
  const wood = Mdl.mat(0x7a5a34, 0.95);
  for (let i = 0; i < 9; i++) Mdl.box(1.2, 0.5, 0.5, wood, -34 + (i % 3) * 1.25, 0.25 + Math.floor(i / 3) * 0.5, -22, scene);
  for (let i = 0; i < 4; i++) Mdl.box(1.2, 0.15, 0.8, Mdl.mat(0xb89462, 0.9), 2 + i * 1.4, 0.08, -12, scene);
}

function buildVillage(scene) {
  const cols = [0xf3e3c3, 0xf0d6a8, 0xe7eef2, 0xf2d0c8, 0xe8f0d8, 0xf6f0e6, 0xf1e6cf];
  for (const h of VILLAGE) {
    if (h.type === 'church') { place(scene, Mdl.church(), h.x, h.z, h.rot); continue; }
    if (h.type === 'gasthaus') { place(scene, Mdl.house(0xefe1bd, 0x7d3423, 14, 12, 6.5), h.x, h.z, h.rot); continue; }
    place(scene, Mdl.house(cols[h.v % cols.length], h.v % 4 === 0 ? 0x5b5b5b : 0x8c3a24, 9 + (h.v % 3) * 1.5, 9 + (h.v % 2) * 2), h.x, h.z, h.rot);
  }
  const g = VILLAGE.find((h) => h.type === 'gasthaus');
  if (g) { const off = Math.sign(g.z - 200) || 1; place(scene, Mdl.signBoard('Gasthaus', 'Zum Kirchenwirt'), g.x + 10, g.z + off * 2, g.rot - Math.PI / 2); }
  place(scene, Mdl.signBoard('St. Florian am Hang', 'Gemeinde'), -345, 145, 0.5);
}

function buildGrainStation(scene) {
  const z = ZONES.grainSell, st = B('station');
  for (let i = 0; i < 4; i++) place(scene, Mdl.silo(4.5, 24), st.x + (i % 2) * 11 + 4, st.z - 8 + Math.floor(i / 2) * 11);
  Mdl.box(4, 34, 4, Mdl.mat(0xd8d6cf, 0.8), st.x - 10, 17, st.z - 2, scene);
  const pit = new THREE.Mesh(new THREE.PlaneGeometry(18, 22), Mdl.mat(0x2b2b2b, 0.9)); pit.rotation.x = -Math.PI / 2; pit.position.set(z.x, 0.06, z.z); scene.add(pit);
  for (let i = 0; i < 8; i++) Mdl.box(10, 0.08, 0.3, Mdl.M.steel, z.x, 0.1, z.z - 8 + i * 2.2, scene);
  place(scene, Mdl.signBoard('Getreideannahme', 'Kornspeicher · Waage'), z.x - 14, z.z - 12, 0);
}

function buildDealer(scene) {
  const z = ZONES.dealer, s = B('showroom');
  const pad = new THREE.Mesh(new THREE.PlaneGeometry(68, 48), Mdl.mat(0x8e8e88, 0.95)); pad.rotation.x = -Math.PI / 2; pad.position.set(z.x + 6, 0.025, z.z); pad.receiveShadow = true; scene.add(pad);
  const hall = Mdl.machineHall(); hall.scale.set(0.8, 0.9, 1.0); place(scene, hall, s.x, s.z, s.rot);
  for (const [x, zz] of DEALER_SLOTS) { const l = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 9), Mdl.mat(0xf2f2f2, 0.6)); l.rotation.x = -Math.PI / 2; l.position.set(x - 6, 0.03, zz); scene.add(l); }
  place(scene, Mdl.signBoard('Landtechnik Hinterberger', 'Händler · L = Shop'), z.x - 22, z.z + 18, -Math.PI / 2);
}

function buildVineyard(scene) {
  const x0 = -900, z0 = -420, rows = 30, len = 100;
  const post = new THREE.BoxGeometry(0.1, 1.8, 0.1), hedge = new THREE.BoxGeometry(0.7, 1.3, 1.5);
  const pm = Mdl.mat(0x6b5236, 0.9), hm = Mdl.mat(0x4d7a2a, 0.95);
  const pi = new THREE.InstancedMesh(post, pm, rows * 20), hi = new THREE.InstancedMesh(hedge, hm, rows * 66);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sv = new THREE.Vector3(); let np = 0, nh = 0;
  for (let r = 0; r < rows; r++) {
    const x = x0 + r * 2.6;
    for (let k = 0; k < 20; k++) { m4.makeTranslation(x, 0.9, z0 + k * (len / 19)); pi.setMatrixAt(np++, m4); }
    for (let k = 0; k < 66; k++) { sv.set(1, 0.85 + rnd() * 0.3, 1); m4.compose(new THREE.Vector3(x, 1.15, z0 + 0.8 + k * 1.48), q, sv); hi.setMatrixAt(nh++, m4); }
  }
  pi.castShadow = hi.castShadow = true; scene.add(pi, hi);
  place(scene, Mdl.signBoard('Weingarten Riede Sonnberg', 'Weinbau – kommt in Phase 2'), x0 + 38, z0 + len + 8, Math.PI);
}

export function tree(kind) {
  const g = new THREE.Group();
  if (kind === 'spruce') {
    const t = Mdl.cyl(0.18, 0.3, 4, Mdl.mat(0x4a3523, 1), 6, g); t.position.y = 2;
    for (let i = 0; i < 4; i++) { const c = new THREE.Mesh(new THREE.ConeGeometry(2.6 - i * 0.55, 4.2, 8), Mdl.mat(0x24452a, 0.95)); c.position.y = 3.5 + i * 2.6; c.castShadow = true; g.add(c); }
  } else {
    const t = Mdl.cyl(0.22, 0.32, 3.5, Mdl.mat(0x5b4430, 1), 6, g); t.position.y = 1.75;
    const c = new THREE.Mesh(new THREE.IcosahedronGeometry(3.2, 1), Mdl.mat(0x4f7a32, 0.95)); c.position.y = 5.5; c.scale.y = 0.85; c.castShadow = true; g.add(c);
  }
  return g;
}
function scatterInstanced(scene, proto, pts) {
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  proto.updateMatrixWorld(true);
  proto.traverse((o) => {
    if (!o.isMesh) return;
    const im = new THREE.InstancedMesh(o.geometry, o.material, pts.length); im.castShadow = true; im.receiveShadow = true;
    pts.forEach(([x, z, sc, r], i) => { q.setFromAxisAngle(up, r); s.setScalar(sc); p.set(x, 0, z); m4.compose(p, q, s).multiply(o.matrixWorld); im.setMatrixAt(i, m4); });
    scene.add(im);
  });
}
const VINEYARD = { x0: -906, x1: -817, z0: -428, z1: -300 };
function buildTrees(scene) {
  const spruce = [], broad = [];
  const tryAdd = (arr, x, z, gap = 9) => { if (!inRect(x, z, VINEYARD, 6) && isFree(x, z, gap, 5)) arr.push([x, z, 0.8 + rnd() * 0.7, rnd() * 6]); };
  for (let i = 0; i < 1400; i++) tryAdd(spruce, 600 + rnd() * 450, 250 + rnd() * 600, 12);   // Gemeindewald NO
  for (let i = 0; i < 900; i++) tryAdd(spruce, -1100 + rnd() * 180, -700 + rnd() * 1300, 12); // Waldrand West
  for (let i = 0; i < 500; i++) tryAdd(spruce, -600 + rnd() * 500, 600 + rnd() * 300, 12);   // Hangwald Nord
  // Alleebäume entlang der Landesstraße – im festen Abstand, nur wo frei
  for (const r of ROADS.filter((r) => !r.gravel)) {
    const pts = sampleRoad(r, 3);
    for (let i = 4; i < pts.length - 4; i += 9) {
      if (rnd() < 0.35) continue;
      const [a, b] = [pts[i - 1], pts[i + 1]]; const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
      const s = rnd() < 0.5 ? -1 : 1, off = r.w / 2 + 9 + rnd() * 3;
      tryAdd(broad, pts[i][0] - dz / l * off * s, pts[i][1] + dx / l * off * s, 8);
    }
  }
  for (const [x, z] of [[-8, -46], [8, -44], [-62, -30], [40, 10]]) broad.push([x, z, 1.1, 0]);
  for (let i = 0; i < 80; i++) tryAdd(broad, -560 + rnd() * 240, 60 + rnd() * 260, 10); // Dorfgärten
  scatterInstanced(scene, tree('spruce'), spruce);
  scatterInstanced(scene, tree('broad'), broad);
  place(scene, Mdl.signBoard('Gemeindewald', 'Forstwirtschaft – kommt in Phase 2'), 600, 245, Math.PI / 2);
}
export const cows = [];
function buildPasture(scene) {
  const wood = Mdl.mat(0x7a5a34, 0.95), { x0, x1, z0, z1 } = PASTURE;
  const post = new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, 1.2, 0.12), wood, 200); const m4 = new THREE.Matrix4(); let n = 0;
  for (let x = x0; x <= x1; x += 3.25) for (const z of [z0, z1]) { m4.makeTranslation(x, 0.6, z); post.setMatrixAt(n++, m4); }
  for (let z = z0; z <= z1; z += 3.1) for (const x of [x0, x1]) { m4.makeTranslation(x, 0.6, z); post.setMatrixAt(n++, m4); }
  post.count = n; scene.add(post);
  for (const [a, b, c, d] of [[x0, z0, x1, z0], [x0, z1, x1, z1], [x0, z0, x0, z1], [x1, z0, x1, z1]]) for (const y of [0.5, 1.0]) {
    const l = Math.hypot(c - a, d - b); Mdl.box(c === a ? 0.06 : l, 0.06, c === a ? l : 0.06, wood, (a + c) / 2, y, (b + d) / 2, scene);
  }
  for (let i = 0; i < 9; i++) { const c = Mdl.cow(); place(scene, c, x0 + 8 + rnd() * (x1 - x0 - 16), z0 + 8 + rnd() * (z1 - z0 - 16), rnd() * 6.28); cows.push(c); }
  place(scene, Mdl.signBoard('Weide', 'Tierwirtschaft – kommt in Phase 2'), x1 + 5, z1 - 6, Math.PI / 2);
}

function zoneMarker(scene, z, color) {
  const ring = new THREE.Mesh(new THREE.RingGeometry(z.r - 0.4, z.r, 48), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2; ring.position.set(z.x, 0.08, z.z); scene.add(ring);
}

// ---------------- Felder ----------------
const CROP = {
  [S.G1]: { h: 0.12, c: 0x7fb34a }, [S.G2]: { h: 0.3, c: 0x5e9b3a }, [S.G3]: { h: 0.65, c: 0x4f8a32 },
  [S.G4]: { h: 0.85, c: 0x9aa646 }, [S.READY]: { h: 0.95, c: 0xd9b24f },
};
function clumpGeometry() {
  const pos = [];
  for (let i = 0; i < 22; i++) {
    const x = (rnd() - 0.5) * CELL * 0.98, z = (rnd() - 0.5) * CELL * 0.98, a = rnd() * Math.PI, w = 0.11, h = 0.75 + rnd() * 0.3;
    const dx = Math.cos(a) * w, dz = Math.sin(a) * w, lean = (rnd() - 0.5) * 0.15;
    pos.push(x - dx, 0, z - dz, x + dx, 0, z + dz, x + lean, h, z + lean * 0.5);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); return g;
}
const SOIL = { stubble: [176, 152, 96], ploughed: [92, 66, 44], sown: [108, 80, 54], grow: [104, 84, 56] };

export class FieldView {
  constructor(scene, def) {
    this.def = def; this.cols = fieldCols(def); this.rows = fieldRows(def); this.n = this.cols * this.rows;
    this.cells = new Uint8Array(this.n); this.owner = null;
    const px = 8; // Pixel pro Zelle
    this.canvas = document.createElement('canvas'); this.canvas.width = this.cols * px; this.canvas.height = this.rows * px; this.px = px;
    this.ctx = this.canvas.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.canvas); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 8;
    this.group = new THREE.Group(); this.group.position.set(def.x, 0, def.z); this.group.rotation.y = -def.rot; scene.add(this.group);
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(this.cols * CELL, this.rows * CELL), new THREE.MeshStandardMaterial({ map: this.tex, roughness: 1 }));
    plane.rotation.x = -Math.PI / 2; plane.position.y = 0.06; plane.receiveShadow = true; this.group.add(plane);
    // Feldrand / Grasstreifen
    const edge = new THREE.Mesh(new THREE.PlaneGeometry(this.cols * CELL + 3, this.rows * CELL + 3), Mdl.mat(0x6c8a3c, 1)); edge.rotation.x = -Math.PI / 2; edge.position.y = 0.045; edge.receiveShadow = true; this.group.add(edge);
    this.crop = new THREE.InstancedMesh(clumpGeometry(), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, side: THREE.DoubleSide }), this.n);
    this.crop.castShadow = false; this.crop.receiveShadow = true; this.group.add(this.crop);
    this.m4 = new THREE.Matrix4(); this.col = new THREE.Color();
    this.label = null;
  }
  local(i) { const cx = i % this.cols, cz = Math.floor(i / this.cols); return [-this.def.w / 2 + (cx + 0.5) * CELL, -this.def.d / 2 + (cz + 0.5) * CELL, cx, cz]; }
  // Canvas: Bild-y nach unten = lokales +z (PlaneGeometry nach rotation.x=-PI/2: v-Achse = -z) -> wir zeichnen gespiegelt
  paintCell(i) {
    const s = this.cells[i], [lx, lz, cx, cz] = this.local(i); void lx; void lz;
    const px = this.px, X = cx * px, Y = cz * px, x = this.ctx;
    const h = ((i * 2654435761) >>> 0) % 100 / 100;
    const base = s === S.STUBBLE ? SOIL.stubble : s === S.PLOUGHED ? SOIL.ploughed : s === S.SOWN ? SOIL.sown : SOIL.grow;
    const v = (h - 0.5) * 16;
    x.fillStyle = `rgb(${base[0] + v},${base[1] + v},${base[2] + v})`; x.fillRect(X, Y, px, px);
    if (s === S.PLOUGHED || s === S.SOWN) { x.fillStyle = 'rgba(40,25,15,0.45)'; for (let k = 1; k < px; k += 3) x.fillRect(X, Y + k, px, 1); }
    if (s === S.STUBBLE) { x.fillStyle = 'rgba(230,210,150,0.55)'; for (let k = 0; k < 4; k++) x.fillRect(X + ((h * 37 + k * 3) % px), Y + ((h * 53 + k * 5) % px), 1, 2); }
    if (s === S.SOWN) { x.fillStyle = 'rgba(120,170,70,0.5)'; for (let k = 2; k < px; k += 3) x.fillRect(X + ((k * 3) % px), Y + k, 1, 1); }
  }
  setCrop(i) {
    const s = this.cells[i], [lx, lz] = this.local(i), c = CROP[s];
    if (!c) { this.m4.makeScale(0, 0, 0); this.crop.setMatrixAt(i, this.m4); return; }
    const h = ((i * 40503) % 17) / 100;
    this.m4.makeScale(1, c.h * (0.92 + h), 1); this.m4.setPosition(lx, 0.06, lz); this.crop.setMatrixAt(i, this.m4);
    this.col.setHex(c.c).offsetHSL(0, 0, (h - 0.08) * 0.4); this.crop.setColorAt(i, this.col);
  }
  setAll(cells, owner) {
    this.owner = owner;
    for (let i = 0; i < this.n; i++) { this.cells[i] = +cells[i] || 0; this.paintCell(i); this.setCrop(i); }
    this.flush();
  }
  setCells(idx, s) { for (const i of idx) { if (i < 0 || i >= this.n) continue; this.cells[i] = s; this.paintCell(i); this.setCrop(i); } this.flush(); }
  flush() { this.tex.needsUpdate = true; this.crop.instanceMatrix.needsUpdate = true; if (this.crop.instanceColor) this.crop.instanceColor.needsUpdate = true; }
  stats() { const c = new Array(8).fill(0); for (const s of this.cells) c[s]++; return c; }
}
export { FIELDS };
