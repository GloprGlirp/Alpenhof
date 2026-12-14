// Hof-NPC „Resi“: läuft nach der Spieluhr (für alle Spieler gleich, kein Netzwerk nötig)
// und kocht zu den Essenszeiten im Bauernhaus (Rauch aus dem Kamin, Licht im Küchenfenster).
import * as THREE from '/vendor/three.module.js';
import * as Mdl from './models.js';

const DOOR = [-18.5, -17.3];
// Rundgang über den Hof – Wege an Gebäuden vorbei (geprüft gegen Hausecken, Halle, Silo)
const LOOP = [DOOR, [-12, -14], [-4, -8], [6, 0], [15, 12], [-2, 27], [-22, 24], [-29, 14], [-29, -10], [-30, -38], [-12, -40], [-8, -26], [-12, -15], DOOR];
const SPEED = 1.25; // m pro Spielminute (= pro Echtsekunde)
const MENUS = ['Schweinsbraten mit Knödel', 'Kaspressknödelsuppe', 'Tiroler Gröstl', 'Wiener Schnitzel', 'Krautfleckerl', 'Kaiserschmarrn', 'Brettljause', 'Speckknödel mit Sauerkraut'];
// Zeitfenster im Haus (Spielstunden)
const INSIDE = [
  { from: 6.0, to: 7.0, what: 'Frühstück' },
  { from: 11.0, to: 12.5, what: 'Mittagessen' },
  { from: 17.5, to: 19.0, what: 'Abendessen' },
  { from: 21.0, to: 30.0, what: 'schläft' }, // 21–6 Uhr
];

const segLens = []; let loopLen = 0;
for (let i = 1; i < LOOP.length; i++) { const l = Math.hypot(LOOP[i][0] - LOOP[i - 1][0], LOOP[i][1] - LOOP[i - 1][1]); segLens.push(l); loopLen += l; }
function along(d) {
  d = ((d % loopLen) + loopLen) % loopLen;
  for (let i = 0; i < segLens.length; i++) {
    if (d <= segLens[i]) { const t = d / segLens[i], a = LOOP[i], b = LOOP[i + 1]; return { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, rot: Math.atan2(b[0] - a[0], b[1] - a[1]) }; }
    d -= segLens[i];
  }
  return { x: DOOR[0], z: DOOR[1], rot: 0 };
}
// Zustand zur Spielzeit: im Haus (kochen/schlafen) oder unterwegs ab der letzten Haustür-Zeit
function stateAt(gameMin) {
  const day = Math.floor(gameMin / 1440), h = (gameMin % 1440) / 60;
  for (const w of INSIDE) {
    const hh = h < 6 && w.to > 24 ? h + 24 : h;
    if (hh >= w.from && hh < w.to) return { inside: true, what: w.what, day };
  }
  // seit wann draußen? letzte Fensterende-Zeit
  const ends = INSIDE.map((w) => (w.to > 24 ? w.to - 24 : w.to)).sort((a, b) => a - b);
  let since = ends.filter((e) => e <= h).pop(); if (since === undefined) since = ends[ends.length - 1] - 24;
  const walked = (h - since) * 60 * SPEED;
  // kurze Pausen: alle ~80 m bleibt sie 20 s stehen (schaut sich um)
  const cycle = 80 / SPEED + 20, tIn = (h - since) * 60, full = Math.floor(tIn / cycle), rest = tIn - full * cycle;
  const dist = full * 80 + Math.min(rest, 80 / SPEED) * SPEED;
  return { inside: false, day, d: dist, moving: rest < 80 / SPEED, walked };
}

export class FarmNPC {
  constructor(scene) {
    this.fig = Mdl.farmer({ overall: 0x6a2c4a, shirt: ['#f2e6c8', '#4a6a3a'], skin: 0xe8bf9a, hair: 0x8a8a8a, hat: 'scarf', apron: true, spheres: true });
    scene.add(this.fig);
    this.label = this.makeLabel(); this.fig.add(this.label); this.label.position.y = 2.25;
    this.walk = 0; this.lastText = '';
    // Kamin-Rauch (über Kamin bei Haus x=-20+3.5, z=-25-2, Höhe 6.2+2.4+1.2)
    this.smoke = [];
    const sm = new THREE.MeshStandardMaterial({ color: 0xd8d8d8, transparent: true, opacity: 0.5, depthWrite: false });
    for (let i = 0; i < 14; i++) { const p = new THREE.Mesh(new THREE.SphereGeometry(0.5, 8, 6), sm.clone()); p.visible = false; scene.add(p); this.smoke.push({ p, t: i / 14 }); }
    this.chimney = new THREE.Vector3(-16.5, 9.9, -27);
    // warmes Licht im Küchenfenster (Erdgeschoss vorne links)
    this.glow = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 1.2), new THREE.MeshBasicMaterial({ color: 0xffc46b, transparent: true, opacity: 0 }));
    this.glow.position.set(-24.5, 1.9, -18.86); scene.add(this.glow);
    this.lamp = new THREE.PointLight(0xffb85a, 0, 12, 2); this.lamp.position.set(-24.5, 2.0, -17.5); scene.add(this.lamp);
    // Sprechblase über dem Haus
    this.bubble = this.makeLabel(); this.bubble.position.set(-20, 13, -25); this.bubble.scale.set(16, 3, 1); scene.add(this.bubble);
  }
  makeLabel() {
    const c = document.createElement('canvas'); c.width = 512; c.height = 96;
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true })); s.scale.set(3.2, 0.6, 1);
    s.userData = { c, t }; return s;
  }
  setText(sprite, text) {
    if (sprite.userData.text === text) return; sprite.userData.text = text;
    const { c, t } = sprite.userData, x = c.getContext('2d');
    x.clearRect(0, 0, 512, 96); if (!text) { t.needsUpdate = true; return; }
    x.font = 'bold 34px system-ui'; const w = Math.min(500, x.measureText(text).width + 36);
    x.fillStyle = 'rgba(20,26,18,0.78)'; x.beginPath(); x.roundRect((512 - w) / 2, 14, w, 64, 18); x.fill();
    x.fillStyle = '#fff4dc'; x.textAlign = 'center'; x.fillText(text, 256, 58); t.needsUpdate = true;
  }
  // ha = Hektar im Besitz des Hofes -> Kugelradius wächst exponentiell (gedeckelt)
  update(gameMin, ha, dt) {
    const st = stateAt(gameMin);
    const r = Math.min(0.95, 0.12 * Math.pow(1.045, ha));
    Mdl.setSpheres(this.fig, r);
    const haTxt = ha.toLocaleString('de-AT', { maximumFractionDigits: 1 });
    const cooking = st.inside && st.what !== 'schläft';
    this.fig.visible = !st.inside;
    if (!st.inside) {
      const p = along(st.d);
      this.fig.position.set(p.x, 0, p.z); this.fig.rotation.y = st.moving ? p.rot : p.rot + Math.sin(gameMin * 0.7) * 0.8;
      if (st.moving) this.walk += dt * 7;
      const legs = this.fig.userData.legs, arms = this.fig.userData.arms, a = st.moving ? Math.sin(this.walk) * 0.5 : 0;
      legs[0].rotation.x = a; legs[1].rotation.x = -a; arms[0].rotation.x = -a * 0.8; arms[1].rotation.x = a * 0.8;
      this.setText(this.label, `Resi (Hofköchin) · ${haTxt} ha`);
    }
    const menu = MENUS[st.day % MENUS.length];
    this.setText(this.bubble, cooking ? `Resi kocht ${st.what}: ${menu}` : st.inside ? 'Resi schläft … zzz' : '');
    // Rauch & Licht
    this.glow.material.opacity += ((cooking ? 0.9 : st.inside ? 0.0 : 0.0) - this.glow.material.opacity) * Math.min(1, dt * 2);
    this.lamp.intensity += ((cooking ? 3 : 0) - this.lamp.intensity) * Math.min(1, dt * 2);
    for (const s of this.smoke) {
      s.t = (s.t + dt * 0.12) % 1;
      s.p.visible = cooking;
      if (!cooking) continue;
      s.p.position.set(this.chimney.x + Math.sin(s.t * 9 + s.p.id) * 0.4 + s.t * 2.5, this.chimney.y + s.t * 9, this.chimney.z + s.t * 1.2);
      s.p.scale.setScalar(0.5 + s.t * 2.2); s.p.material.opacity = 0.45 * (1 - s.t);
    }
  }
}
