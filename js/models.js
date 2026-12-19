import * as THREE from 'three';
import * as TX from './textures.js';

const fabric = TX.texFabric();
const matCache = new Map();
function cm(color, o = {}) {
  const k = color + JSON.stringify(o);
  if (!matCache.has(k)) matCache.set(k, new THREE.MeshStandardMaterial({ color, map: o.plain ? null : (o.map || fabric), roughness: o.r ?? 0.85, metalness: o.m ?? 0 }));
  return matCache.get(k);
}
const camoTex = {
  forest: TX.texCamo([[92, 104, 66], [58, 68, 42], [128, 116, 82], [40, 44, 30]]),
  desert: TX.texCamo([[186, 162, 118], [150, 122, 84], [210, 190, 150]]),
  urban: TX.texCamo([[120, 124, 128], [80, 84, 90], [170, 172, 176]]),
};

export const LOOKS = [
  { name: 'Kauã', desc: 'Batedor da Caatinga', skin: 0x9a6a48, shirt: 0xc9703a, pants: 0x3e4a33, pantsCamo: 'forest', boots: 0x3a2a1e, hair: 0x1a120c, hairStyle: 'short', vest: 0x4d5639, cap: 0x5c6b3a, sleeves: 'short' },
  { name: 'Iara', desc: 'Atiradora do Litoral', skin: 0xc58c64, shirt: 0x2b6e8a, pants: 0x2a2f38, boots: 0x222222, hair: 0x2b1a10, hairStyle: 'pony', vest: 0x30383f, sleeves: 'long' },
  { name: 'Bento', desc: 'Engenheiro de Demolição', skin: 0x6e4a32, shirt: 0xd4b04a, pants: 0x6a5a40, pantsCamo: 'desert', boots: 0x4a3524, hair: 0x0c0a08, hairStyle: 'buzz', vest: 0x6b5a3c, helmet: 0xd9a52b, sleeves: 'short' },
  { name: 'Luna', desc: 'Médica de Campo', skin: 0xe0b08a, shirt: 0xe8e4dc, pants: 0x55606e, pantsCamo: 'urban', boots: 0x2b2b2b, hair: 0x8a4a22, hairStyle: 'bob', vest: 0x7a2a2a, sleeves: 'long' },
];
export function randomLook() {
  const shirts = [0x8a3b2e, 0x2e5a8a, 0x4a6a3a, 0x6a4a7a, 0xb8862e, 0x2e2e34, 0x7a6a50, 0xa33a4a, 0x3a7a78];
  const skins = [0x6e4a32, 0x9a6a48, 0xc58c64, 0xe0b08a, 0x553826];
  const hairs = [0x0c0a08, 0x2b1a10, 0x5a3418, 0x8a4a22, 0x1a1a1a];
  const pk = a => a[Math.floor(Math.random() * a.length)];
  const camo = pk([null, 'forest', 'desert', 'urban', null]);
  return { skin: pk(skins), shirt: pk(shirts), pants: pk([0x2a2f38, 0x3e4a33, 0x5a4a38, 0x45403a]), pantsCamo: camo, boots: pk([0x222222, 0x3a2a1e]), hair: pk(hairs), hairStyle: pk(['short', 'buzz', 'pony', 'bob']), vest: pk([0x4d5639, 0x30383f, 0x6b5a3c]), helmet: Math.random() < 0.35 ? pk([0x4d5639, 0x3a3f44, 0x6b5a3c]) : null, cap: Math.random() < 0.25 ? pk([0x7a2a2a, 0x2a3a6a, 0x5c6b3a]) : null, sleeves: pk(['short', 'long']) };
}

function mesh(g, m, x = 0, y = 0, z = 0) { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = true; return o; }
const G = {
  pelvis: new THREE.CapsuleGeometry(0.13, 0.12, 4, 10).rotateZ(Math.PI / 2),
  chest: new THREE.CapsuleGeometry(0.17, 0.26, 4, 12),
  belly: new THREE.CapsuleGeometry(0.14, 0.08, 4, 10),
  vest: new THREE.CapsuleGeometry(0.185, 0.2, 4, 12),
  neck: new THREE.CylinderGeometry(0.05, 0.055, 0.1, 8),
  head: new THREE.SphereGeometry(0.115, 16, 12),
  hairCap: new THREE.SphereGeometry(0.122, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
  helmet: new THREE.SphereGeometry(0.14, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5),
  brim: new THREE.CylinderGeometry(0.16, 0.16, 0.015, 16),
  eye: new THREE.SphereGeometry(0.014, 6, 6),
  nose: new THREE.BoxGeometry(0.025, 0.04, 0.03),
  upperArm: new THREE.CapsuleGeometry(0.055, 0.2, 4, 8),
  foreArm: new THREE.CapsuleGeometry(0.047, 0.19, 4, 8),
  hand: new THREE.SphereGeometry(0.052, 8, 8),
  thigh: new THREE.CapsuleGeometry(0.078, 0.28, 4, 10),
  shin: new THREE.CapsuleGeometry(0.062, 0.3, 4, 10),
  boot: new THREE.BoxGeometry(0.11, 0.1, 0.25),
  pack: new THREE.BoxGeometry(0.26, 0.3, 0.12),
  pony: new THREE.CapsuleGeometry(0.035, 0.14, 4, 6),
};

export function makeHumanoid(L) {
  const skin = cm(L.skin, { r: 0.6, plain: true });
  const shirt = cm(L.shirt);
  const pants = L.pantsCamo ? cm(0xffffff, { map: camoTex[L.pantsCamo] }) : cm(L.pants);
  const boots = cm(L.boots, { r: 0.5, plain: true });
  const hair = cm(L.hair, { r: 0.9 });
  const vestM = cm(L.vest, { r: 0.7 });
  const dark = cm(0x111111, { plain: true, r: 0.3 });

  const root = new THREE.Group();
  const pose = new THREE.Group(); pose.position.y = 0.95; root.add(pose);
  const hips = new THREE.Group(); pose.add(hips);
  hips.add(mesh(G.pelvis, pants, 0, 0, 0)).scale; hips.children[0].scale.set(1, 1, 0.85);
  const torso = new THREE.Group(); torso.position.y = 0.06; hips.add(torso);
  const belly = mesh(G.belly, shirt, 0, 0.06, 0); belly.scale.set(1.15, 1, 0.8); torso.add(belly);
  const chest = mesh(G.chest, shirt, 0, 0.3, 0); chest.scale.set(1.22, 1, 0.72); torso.add(chest);
  const vest = mesh(G.vest, vestM, 0, 0.28, 0); vest.scale.set(1.2, 1, 0.85); vest.visible = false; torso.add(vest);
  const pack = mesh(G.pack, vestM, 0, 0.3, -0.17); torso.add(pack);
  torso.add(mesh(G.neck, skin, 0, 0.54, 0));
  const head = new THREE.Group(); head.position.y = 0.58; torso.add(head);
  const hd = mesh(G.head, skin, 0, 0.11, 0.01); hd.scale.set(0.92, 1.08, 1); head.add(hd);
  head.add(mesh(G.eye, dark, 0.04, 0.13, 0.105), mesh(G.eye, dark, -0.04, 0.13, 0.105), mesh(G.nose, skin, 0, 0.1, 0.115));
  if (L.helmet) { const h = mesh(G.helmet, cm(L.helmet, { r: 0.6 }), 0, 0.13, 0); h.scale.set(1, 0.95, 1.05); head.add(h); }
  else if (L.cap) { const h = mesh(G.hairCap, cm(L.cap), 0, 0.12, 0); head.add(h); const b = mesh(G.brim, cm(L.cap), 0, 0.15, 0.08); b.scale.set(0.8, 1, 0.9); head.add(b); }
  else if (L.hairStyle !== 'buzz') { const h = mesh(G.hairCap, hair, 0, 0.12, -0.005); h.rotation.x = -0.15; if (L.hairStyle === 'bob') h.scale.set(1.08, 1.15, 1.1); head.add(h); }
  else { const h = mesh(G.hairCap, hair, 0, 0.125, 0); h.scale.set(0.97, 0.9, 0.97); head.add(h); }
  if (L.hairStyle === 'pony' && !L.helmet) { const p = mesh(G.pony, hair, 0, 0.08, -0.14); p.rotation.x = 0.4; head.add(p); }

  const arm = (side) => {
    const sh = new THREE.Group(); sh.position.set(side * 0.235, 0.44, 0); torso.add(sh);
    sh.add(mesh(G.upperArm, shirt, 0, -0.14, 0));
    const el = new THREE.Group(); el.position.y = -0.29; sh.add(el);
    el.add(mesh(G.foreArm, L.sleeves === 'long' ? shirt : skin, 0, -0.13, 0));
    el.add(mesh(G.hand, skin, 0, -0.28, 0));
    return [sh, el];
  };
  const [shL, elL] = arm(1), [shR, elR] = arm(-1);
  const leg = (side) => {
    const hp = new THREE.Group(); hp.position.set(side * 0.1, -0.04, 0); hips.add(hp);
    hp.add(mesh(G.thigh, pants, 0, -0.21, 0));
    const kn = new THREE.Group(); kn.position.y = -0.43; hp.add(kn);
    kn.add(mesh(G.shin, pants, 0, -0.2, 0));
    kn.add(mesh(G.boot, boots, 0, -0.43, 0.04));
    return [hp, kn];
  };
  const [hipL, knL] = leg(1), [hipR, knR] = leg(-1);
  const gunMount = new THREE.Group(); gunMount.position.set(-0.1, 0.36, 0.2); torso.add(gunMount);
  return { root, pose, hips, torso, head, shL, elL, shR, elR, hipL, knL, hipR, knR, gunMount, vest };
}

const lerp = (a, b, t) => a + (b - a) * t;
function rot(o, x, y, z, k) { o.rotation.x = lerp(o.rotation.x, x, k); o.rotation.y = lerp(o.rotation.y, y, k); o.rotation.z = lerp(o.rotation.z, z, k); }

// s: {mode:'ground'|'fall'|'chute'|'dead'|'plane', speed (0..1+), ph, armed, pistol, pitch, crouch, air, dt, shootKick}
export function animateHumanoid(m, s) {
  const k = Math.min(1, s.dt * 12);
  if (s.mode === 'dead') {
    const kk = Math.min(1, s.dt * 5);
    m.pose.rotation.x = lerp(m.pose.rotation.x, -1.5, kk); m.pose.position.y = lerp(m.pose.position.y, 0.22, kk);
    rot(m.shL, -0.3, 0, 1.2, kk); rot(m.shR, -0.3, 0, -1.2, kk); rot(m.hipL, -0.2, 0, 0.2, kk); rot(m.hipR, 0.1, 0, -0.2, kk);
    rot(m.knL, 0.4, 0, 0, kk); rot(m.knR, 0.1, 0, 0, kk); rot(m.torso, 0, 0, 0, kk); rot(m.elL, -0.4, 0, 0, kk); rot(m.elR, -0.2, 0, 0, kk);
    return;
  }
  if (s.mode === 'fall') {
    m.pose.rotation.x = lerp(m.pose.rotation.x, 1.25 + (s.dive || 0) * 0.25, k); m.pose.position.y = 0.95;
    const w = Math.sin(s.t * 9) * 0.05;
    rot(m.shL, -0.2, 0, 1.6 + w, k); rot(m.shR, -0.2, 0, -1.6 - w, k); rot(m.elL, -0.6, 0, 0, k); rot(m.elR, -0.6, 0, 0, k);
    rot(m.hipL, 0.25, 0, 0.25, k); rot(m.hipR, 0.25, 0, -0.25, k); rot(m.knL, 0.8 + w, 0, 0, k); rot(m.knR, 0.8 - w, 0, 0, k); rot(m.torso, -0.25, 0, 0, k);
    return;
  }
  if (s.mode === 'chute') {
    m.pose.rotation.x = lerp(m.pose.rotation.x, 0.05, k); m.pose.position.y = 0.95;
    const sw = Math.sin(s.t * 2) * 0.1;
    rot(m.shL, -0.2, 0, 2.6, k); rot(m.shR, -0.2, 0, -2.6, k); rot(m.elL, -0.4, 0, 0, k); rot(m.elR, -0.4, 0, 0, k);
    rot(m.hipL, -0.15 + sw, 0, 0.05, k); rot(m.hipR, -0.1 - sw, 0, -0.05, k); rot(m.knL, 0.3, 0, 0, k); rot(m.knR, 0.35, 0, 0, k); rot(m.torso, 0, 0, 0, k);
    return;
  }
  // ground
  const sp = Math.min(1.3, s.speed);
  const ph = s.ph;
  const cr = s.crouch ? 1 : 0;
  m.pose.rotation.x = lerp(m.pose.rotation.x, sp * 0.12 + cr * 0.15, k);
  const bob = Math.abs(Math.sin(ph)) * 0.05 * sp;
  const baseY = s.air ? 0.95 : lerp(0.95, 0.62, cr);
  m.pose.position.y = lerp(m.pose.position.y, baseY + bob, Math.min(1, s.dt * 20));
  const sw = Math.sin(ph) * 0.75 * sp, dir = s.back ? -1 : 1;
  if (s.air) {
    rot(m.hipL, -0.6, 0, 0.05, k); rot(m.hipR, 0.1, 0, -0.05, k); rot(m.knL, 1.0, 0, 0, k); rot(m.knR, 0.6, 0, 0, k);
  } else if (cr) {
    rot(m.hipL, -1.25 - sw * 0.3, 0, 0.12, k); rot(m.hipR, -0.85 + sw * 0.3, 0, -0.12, k);
    rot(m.knL, 1.7, 0, 0, k); rot(m.knR, 1.2, 0, 0, k);
  } else {
    rot(m.hipL, -sw * dir, 0, 0.04, k); rot(m.hipR, sw * dir, 0, -0.04, k);
    rot(m.knL, sp * (0.15 + 1.0 * Math.max(0, -Math.cos(ph) * dir)), 0, 0, k);
    rot(m.knR, sp * (0.15 + 1.0 * Math.max(0, Math.cos(ph) * dir)), 0, 0, k);
  }
  const pitch = s.pitch || 0;
  rot(m.torso, -pitch * 0.55 - cr * 0.05, 0, 0, k);
  rot(m.head, -pitch * 0.35, 0, 0, k);
  const kick = s.kick || 0;
  if (s.armed) {
    if (s.pistol) {
      rot(m.shR, -1.5, 0, -0.1 + 0, k); rot(m.elR, -0.05 - kick, 0, 0, k);
      rot(m.shL, -1.35, 0, -0.55, k); rot(m.elL, -0.35, 0, 0, k);
    } else {
      rot(m.shR, -0.95, 0.0, 0.15, k); rot(m.elR, -1.05 - kick * 0.5, 0, 0, k);
      rot(m.shL, -1.45, 0, -0.62, k); rot(m.elL, -0.35, 0, 0, k);
    }
  } else {
    rot(m.shL, sw * 0.8 * dir, 0, 0.12, k); rot(m.shR, -sw * 0.8 * dir, 0, -0.12, k);
    rot(m.elL, -0.35 - sp * 0.4, 0, 0, k); rot(m.elR, -0.35 - sp * 0.4 - (s.punch || 0) * 1.2, 0, 0, k);
    if (s.punch) m.shR.rotation.x = -1.5 * s.punch;
  }
}

// ---------- weapons ----------
const gm = {
  metal: new THREE.MeshStandardMaterial({ color: 0x2a2c2e, roughness: 0.35, metalness: 0.85 }),
  poly: new THREE.MeshStandardMaterial({ color: 0x1a1b1c, roughness: 0.7, metalness: 0.1 }),
  wood: new THREE.MeshStandardMaterial({ color: 0x7a4422, roughness: 0.6, map: TX.texWood() }),
  tan: new THREE.MeshStandardMaterial({ color: 0x9a865e, roughness: 0.7 }),
  glass: new THREE.MeshStandardMaterial({ color: 0x3a6a9a, roughness: 0.05, metalness: 0.9, emissive: 0x0a2040 }),
  accent: new THREE.MeshStandardMaterial({ color: 0xd06a2a, roughness: 0.5, metalness: 0.4 }),
};
function b(grp, m, w, h, d, x, y, z, rx = 0) { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.rotation.x = rx; o.castShadow = true; grp.add(o); return o; }
function c(grp, m, r, len, x, y, z) { const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 10).rotateX(Math.PI / 2), m); o.position.set(x, y, z); o.castShadow = true; grp.add(o); return o; }

export function makeGun(id) {
  const g = new THREE.Group(); const muzzle = new THREE.Object3D(); g.add(muzzle);
  if (id === 'pistola') {
    b(g, gm.metal, 0.035, 0.045, 0.19, 0, 0.02, 0.05); b(g, gm.poly, 0.032, 0.1, 0.05, 0, -0.04, 0.0, 0.25); c(g, gm.metal, 0.008, 0.02, 0, 0.025, 0.15);
    muzzle.position.set(0, 0.025, 0.16);
  } else if (id === 'smg') {
    b(g, gm.poly, 0.05, 0.075, 0.3, 0, 0, 0.08); b(g, gm.metal, 0.035, 0.16, 0.04, 0, -0.1, 0.12); b(g, gm.poly, 0.035, 0.09, 0.045, 0, -0.07, -0.02, 0.3);
    c(g, gm.metal, 0.014, 0.12, 0, 0.01, 0.29); b(g, gm.metal, 0.012, 0.012, 0.22, 0, 0.0, -0.17); b(g, gm.accent, 0.052, 0.02, 0.08, 0, 0.045, 0.12);
    muzzle.position.set(0, 0.01, 0.36);
  } else if (id === 'fuzil') {
    b(g, gm.metal, 0.055, 0.085, 0.42, 0, 0, 0.06); b(g, gm.wood, 0.06, 0.07, 0.2, 0, -0.005, 0.32); c(g, gm.metal, 0.012, 0.3, 0, 0.01, 0.55);
    b(g, gm.metal, 0.04, 0.18, 0.06, 0, -0.12, 0.14, -0.35); b(g, gm.wood, 0.05, 0.1, 0.04, 0, -0.07, -0.05, 0.35);
    b(g, gm.wood, 0.055, 0.1, 0.26, 0, -0.02, -0.26); b(g, gm.metal, 0.012, 0.04, 0.02, 0, 0.06, 0.4); b(g, gm.metal, 0.03, 0.03, 0.1, 0, 0.06, 0.02);
    muzzle.position.set(0, 0.01, 0.71);
  } else if (id === 'escopeta') {
    c(g, gm.metal, 0.02, 0.6, 0, 0.02, 0.35); c(g, gm.metal, 0.016, 0.5, 0, -0.025, 0.3); b(g, gm.wood, 0.055, 0.06, 0.18, 0, -0.025, 0.36);
    b(g, gm.metal, 0.055, 0.08, 0.2, 0, 0, 0.0); b(g, gm.wood, 0.05, 0.11, 0.3, 0, -0.04, -0.22, 0.1); b(g, gm.wood, 0.045, 0.09, 0.04, 0, -0.07, -0.06, 0.4);
    muzzle.position.set(0, 0.02, 0.66);
  } else if (id === 'sniper') {
    b(g, gm.tan, 0.06, 0.08, 0.5, 0, 0, 0.05); c(g, gm.metal, 0.014, 0.55, 0, 0.015, 0.56); c(g, gm.metal, 0.024, 0.08, 0, 0.015, 0.85);
    c(g, gm.poly, 0.03, 0.3, 0, 0.085, 0.05); c(g, gm.glass, 0.032, 0.01, 0, 0.085, 0.2); b(g, gm.tan, 0.055, 0.12, 0.3, 0, -0.03, -0.3, 0.08);
    b(g, gm.metal, 0.03, 0.1, 0.05, 0, -0.08, 0.1); b(g, gm.poly, 0.04, 0.1, 0.04, 0, -0.08, -0.08, 0.35);
    muzzle.position.set(0, 0.015, 0.9);
  }
  g.userData.muzzle = muzzle;
  return g;
}

// ---------- parachute ----------
export function makeParachute() {
  const g = new THREE.Group();
  const canopyG = new THREE.SphereGeometry(4.2, 16, 6, 0, Math.PI * 2, 0, Math.PI * 0.32);
  const canopy = new THREE.Mesh(canopyG, new THREE.MeshStandardMaterial({ map: TX.texParachute(), side: THREE.DoubleSide, roughness: 0.8 }));
  canopy.scale.set(1, 0.55, 0.75); canopy.position.y = 2.6; canopy.castShadow = true; g.add(canopy);
  const pts = [];
  const rr = 4.2 * Math.sin(Math.PI * 0.32), yy = 2.6 + 4.2 * Math.cos(Math.PI * 0.32) * 0.55;
  for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; pts.push(0, 1.45, 0, Math.cos(a) * rr, yy, Math.sin(a) * rr * 0.75); }
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  g.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0x222222 })));
  return g;
}

// ---------- airplane ----------
export function makePlane(M) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.2, 26, 18).rotateX(Math.PI / 2), M.plane); g.add(body);
  const nose = new THREE.Mesh(new THREE.SphereGeometry(2.4, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2), M.plane); nose.position.z = 13; nose.scale.z = 1.4; g.add(nose);
  const tail = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 0.6, 10, 18).rotateX(-Math.PI / 2), M.plane); tail.position.set(0, 0.8, -18); g.add(tail);
  const wing = new THREE.Mesh(new THREE.BoxGeometry(44, 0.5, 5), M.plane); wing.position.set(0, 1.9, 2); g.add(wing);
  const hstab = new THREE.Mesh(new THREE.BoxGeometry(14, 0.35, 3), M.plane); hstab.position.set(0, 1.6, -21.5); g.add(hstab);
  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.4, 7, 4), M.plane); fin.position.set(0, 5, -21); fin.rotation.x = -0.3; g.add(fin);
  const cockpit = new THREE.Mesh(new THREE.BoxGeometry(3, 0.9, 2), M.glass); cockpit.position.set(0, 1.4, 14.5); cockpit.rotation.x = -0.4; g.add(cockpit);
  const ramp = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.2, 5), M.planeDark); ramp.position.set(0, -1.6, -16); ramp.rotation.x = -0.35; g.add(ramp);
  const props = [];
  for (const x of [-14, -7, 7, 14]) {
    const eng = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.0, 4.5, 14).rotateX(Math.PI / 2), M.planeDark); eng.position.set(x, 1.3, 4); g.add(eng);
    const prop = new THREE.Group(); prop.position.set(x, 1.3, 6.4);
    for (let i = 0; i < 4; i++) { const bl = new THREE.Mesh(new THREE.BoxGeometry(0.25, 3.4, 0.08), M.planeDark); bl.rotation.z = i * Math.PI / 2; bl.position.set(0, 0, 0); prop.add(bl); }
    g.add(prop); props.push(prop);
  }
  for (let i = 0; i < 8; i++) { const w = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.5, 0.7), M.glass); w.position.set(2.42, 0.6, 8 - i * 2.6); g.add(w); const w2 = w.clone(); w2.position.x = -2.42; g.add(w2); }
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  g.userData.props = props;
  return g;
}
