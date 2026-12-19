import * as THREE from 'three';
import { buildMaterials, buildWorld, M, MAP_HALF, TOWNS, lootSpots, footprints, rayWorld, collide, insideSolid, makeGrass } from './world.js';
import { makeHumanoid, animateHumanoid, makeGun, makeParachute, makePlane, LOOKS, randomLook } from './models.js';
import * as A from './audio.js';
import * as TX from './textures.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';

const $ = id => document.getElementById(id);
const V3 = THREE.Vector3;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a, b) => a + Math.random() * (b - a);
const isTouch = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
// graphics quality: ?q=baixo|medio|alto, otherwise auto-detect
const QP = new URLSearchParams(location.search).get('q');
const weakDevice = (navigator.hardwareConcurrency || 4) <= 4 || (navigator.deviceMemory || 4) <= 3 || Math.min(screen.width, screen.height) * (devicePixelRatio || 1) < 700;
const QUALITY = ['baixo', 'medio', 'alto'].includes(QP) ? QP : (isTouch ? (weakDevice ? 'baixo' : 'medio') : 'alto');
const Q = {
  baixo: { pr: 1, shadow: 512, soft: false, grassN: 700, grassR: 16, tex: 'low', normals: false, hdr: false, far: 700, aniso: 2 },
  medio: { pr: 1.25, shadow: 1024, soft: true, grassN: 1800, grassR: 26, tex: 'med', normals: true, hdr: true, far: 1000, aniso: 4 },
  alto: { pr: 2, shadow: 2048, soft: true, grassN: 4200, grassR: 38, tex: '', normals: true, hdr: true, far: 1100, aniso: 8 },
}[QUALITY];
if (isTouch) document.body.classList.add('touch');

const setLoad = (p, t) => { $('ldbar').style.width = p + '%'; if (t) $('ldtxt').textContent = t; };
const nextFrame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));

// ---------------- renderer / scene ----------------
const renderer = new THREE.WebGLRenderer({ antialias: !isTouch, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, Q.pr));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = Q.soft ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
renderer.domElement.id = 'game'; document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
const FOG = new THREE.Color(0xc9d9e6);
scene.fog = new THREE.Fog(FOG, Q.far * 0.11, Q.far);
const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 4000);
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });

// sky
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: { sunDir: { value: new V3(0.45, 0.6, 0.35).normalize() } },
  vertexShader: 'varying vec3 vW; void main(){ vW = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0);} ',
  fragmentShader: `varying vec3 vW; uniform vec3 sunDir; void main(){ float h = clamp(vW.y,0.0,1.0);
    vec3 top = vec3(0.18,0.42,0.78); vec3 hor = vec3(0.79,0.85,0.9); vec3 c = mix(hor, top, pow(h,0.55));
    float s = max(dot(normalize(vW), sunDir),0.0); c += vec3(1.0,0.85,0.6)*pow(s,300.0)*2.5 + vec3(1.0,0.8,0.5)*pow(s,8.0)*0.25;
    if(vW.y<0.0) c = hor; gl_FragColor = vec4(c,1.0);} `
});
{ const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.35;
  if (Q.hdr) new RGBELoader().load('tex/sky.hdr', t => { t.mapping = THREE.EquirectangularReflectionMapping; scene.environment = pm.fromEquirectangular(t).texture; scene.environmentIntensity = 0.55; t.dispose(); }); }
const sky = new THREE.Mesh(new THREE.SphereGeometry(3000, 32, 16), skyMat); scene.add(sky);
const hemi = new THREE.HemisphereLight(0xcfe3ff, 0x5a5040, 1.1); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff0d8, 2.6);
sun.castShadow = true; sun.shadow.mapSize.set(Q.shadow, Q.shadow);
const SH = 45; Object.assign(sun.shadow.camera, { left: -SH, right: SH, top: SH, bottom: -SH, near: 1, far: 400 });
sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target);
const SUN_OFF = new V3(0.45, 0.6, 0.35).normalize().multiplyScalar(200);

// ---------------- weapons ----------------
const W = {
  punho: { id: 'punho', name: 'Punhos', dmg: 12, rate: 0.5, range: 1.8, tier: 0 },
  pistola: { id: 'pistola', name: 'P-9 Pistola', type: 'leve', dmg: 24, rate: 0.24, mag: 12, spread: 0.012, range: 160, auto: false, reload: 1.3, tier: 1, recoil: 0.012, pistol: true },
  smg: { id: 'smg', name: 'Vespa SMG', type: 'leve', dmg: 15, rate: 0.075, mag: 30, spread: 0.032, range: 130, auto: true, reload: 1.8, tier: 2, recoil: 0.007 },
  escopeta: { id: 'escopeta', name: 'Trovão 12', type: 'cartucho', dmg: 13, pellets: 8, rate: 0.85, mag: 6, spread: 0.075, range: 55, auto: false, reload: 2.4, tier: 2, recoil: 0.05 },
  fuzil: { id: 'fuzil', name: 'AR-K Fuzil', type: 'pesada', dmg: 27, rate: 0.115, mag: 30, spread: 0.016, range: 320, auto: true, reload: 2.2, tier: 3, recoil: 0.01 },
  sniper: { id: 'sniper', name: 'Falcão Sniper', type: 'pesada', dmg: 95, rate: 1.35, mag: 5, spread: 0.0015, range: 700, auto: false, reload: 2.8, tier: 4, recoil: 0.06, scope: true },
};
const GUN_IDS = ['pistola', 'pistola', 'smg', 'smg', 'escopeta', 'fuzil', 'fuzil', 'sniper'];
const AMMO_NAMES = { leve: 'Munição leve', pesada: 'Munição pesada', cartucho: 'Cartuchos' };

// ---------------- game state ----------------
const G = {
  phase: 'loading', t: 0, matchT: 0, fighters: [], player: null, loot: [], drops: [], dropI: 0, plane: null,
  planePath: null, planeT: 0, planeDur: 32, tracers: [], particles: [], alive: 0, look: 0,
  zone: null, landedAt: 0, result: null,
};
window.__G = G;

// ---------------- input ----------------
const input = { mx: 0, my: 0, fire: false, aim: false, sprint: false, jump: false, crouch: false, lookDX: 0, lookDY: 0, keys: {} };
const SENS_T = 0.0055, SENS_M = 0.0028;

// ---------------- fighter ----------------
const BOT_NAMES = ['Trovão_BR', 'NinjaBaiano', 'Capivara99', 'LoboGuará', 'Cacau.Sniper', 'Xaxado', 'Jaguar_Zé', 'Furacão', 'Mandacaru', 'TatuBola', 'Saci_Pro', 'BotoRosa', 'Moqueca', 'Caatinga', 'Piranha_X', 'Jabuti', 'Arara.Azul', 'Pequi', 'Sertanejo', 'Mangue.Beat', 'Carcará', 'Dendê'];
class Fighter {
  constructor(isPlayer, look, name) {
    this.isPlayer = isPlayer; this.name = name;
    this.m = makeHumanoid(look); scene.add(this.m.root);
    this.pos = new V3(); this.vel = new V3(); this.vy = 0; this.yaw = 0; this.pitch = 0;
    this.hp = 100; this.armor = 0; this.alive = true; this.state = 'plane';
    this.slots = [null, null]; this.cur = 0; this.ammo = { leve: 0, pesada: 0, cartucho: 0 }; this.meds = 0;
    this.kills = 0; this.cool = 0; this.reloading = 0; this.healing = 0; this.ph = 0; this.crouch = false; this.grounded = true;
    this.kick = 0; this.punch = 0; this.gunMesh = null; this.gunId = null; this.chute = null; this.aiming = false; this.deadT = 0;
    this.m.root.visible = false; this.speedN = 0; this.moveBack = false; this.stepT = 0;
    // bot
    this.ai = { seeT: Math.random() * 0.3, target: null, react: 0, strafe: 1, strafeT: 0, goal: null, stuckT: 0, lastPos: new V3(), burst: 0, skill: rand(0.75, 1.25), lootTarget: null, attacker: null, attackerT: 0, jumpAt: 0, land: null, chuteAt: rand(70, 110) };
  }
  get weapon() { const s = this.slots[this.cur]; return s ? W[s.id] : W.punho; }
  get inst() { return this.slots[this.cur]; }
  setGunModel() {
    const id = this.inst ? this.inst.id : null;
    if (id === this.gunId) return;
    if (this.gunMesh) { this.m.gunMount.remove(this.gunMesh); this.gunMesh = null; }
    this.gunId = id;
    if (id) { this.gunMesh = makeGun(id); this.m.gunMount.add(this.gunMesh); if (W[id].pistol) this.gunMesh.position.set(-0.02, 0.06, 0.32); }
  }
  muzzleWorld(out) {
    if (this.gunMesh) return this.gunMesh.userData.muzzle.getWorldPosition(out);
    return out.copy(this.pos).add(new V3(0, 1.35, 0));
  }
}

// ---------------- effects ----------------
const tracerMat = new THREE.LineBasicMaterial({ color: 0xffe2a0, transparent: true, opacity: 0.9 });
const flashTex = (() => { const c = TX.mkCanvas(64), g = c.getContext('2d'); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,250,220,1)'); gr.addColorStop(0.3, 'rgba(255,190,80,0.9)'); gr.addColorStop(1, 'rgba(255,120,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); const t = new THREE.CanvasTexture(c); return t; })();
const puffTex = (() => { const c = TX.mkCanvas(64), g = c.getContext('2d'); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
function tracer(a, b) {
  const g = new THREE.BufferGeometry().setFromPoints([a.clone(), b.clone()]);
  const l = new THREE.Line(g, tracerMat.clone()); scene.add(l); G.tracers.push({ o: l, life: 0.07 });
}
function sprite(tex, pos, size, color, life, vel, blend = THREE.AdditiveBlending, grow = 0) {
  const m = new THREE.SpriteMaterial({ map: tex, color, transparent: true, blending: blend, depthWrite: false });
  const s = new THREE.Sprite(m); s.position.copy(pos); s.scale.setScalar(size); scene.add(s);
  G.particles.push({ o: s, life, max: life, vel: vel || new V3(), grow, size });
}
function muzzleFlash(p) { sprite(flashTex, p, 0.55, 0xffffff, 0.05); }
function impact(p, blood) {
  if (blood) for (let i = 0; i < 4; i++) sprite(puffTex, p, 0.25, 0xa01010, 0.35, new V3(rand(-1, 1), rand(0, 1.5), rand(-1, 1)), THREE.NormalBlending, 0.6);
  else for (let i = 0; i < 3; i++) sprite(puffTex, p, 0.3, 0xb8ae9c, 0.5, new V3(rand(-0.6, 0.6), rand(0.3, 1.2), rand(-0.6, 0.6)), THREE.NormalBlending, 1.2);
}

// ---------------- zone ----------------
const ZONE_PHASES = [{ wait: 75, shrink: 40, r: 300, dps: 2 }, { wait: 50, shrink: 30, r: 180, dps: 4 }, { wait: 40, shrink: 25, r: 105, dps: 6 }, { wait: 32, shrink: 20, r: 55, dps: 9 }, { wait: 25, shrink: 18, r: 22, dps: 14 }, { wait: 20, shrink: 20, r: 0, dps: 22 }];
const zoneMat = new THREE.ShaderMaterial({
  transparent: true, side: THREE.DoubleSide, depthWrite: false, uniforms: { t: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);} ',
  fragmentShader: 'varying vec2 vUv; uniform float t; void main(){ float s = smoothstep(0.4,0.5,fract(vUv.y*24.0 - t*0.6)) - smoothstep(0.5,0.6,fract(vUv.y*24.0 - t*0.6)); float a = (0.13 + 0.16*s) * (1.0 - vUv.y*0.9); gl_FragColor = vec4(0.25,0.55,1.0,a);} ',
});
const zoneWall = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 160, 96, 1, true), zoneMat); zoneWall.position.y = 70; scene.add(zoneWall);
function initZone() {
  G.zone = { i: 0, state: 'wait', timer: ZONE_PHASES[0].wait, cx: 0, cz: 0, r: 640, fx: 0, fz: 0, fr: 640, tx: 0, tz: 0, tr: 300, dps: 1 };
  pickNextZone();
}
function pickNextZone() {
  const z = G.zone, P = ZONE_PHASES[z.i]; if (!P) return;
  const maxOff = Math.max(0, Math.min(z.r, 460) - P.r) * 0.8; const a = Math.random() * 6.283, d = Math.random() * maxOff;
  z.tx = clamp(z.cx + Math.cos(a) * d, -MAP_HALF + P.r * 0.5, MAP_HALF - P.r * 0.5); z.tz = clamp(z.cz + Math.sin(a) * d, -MAP_HALF + P.r * 0.5, MAP_HALF - P.r * 0.5); z.tr = P.r;
  if (z.i === 0) { z.tx = rand(-150, 150); z.tz = rand(-150, 150); }
}
function updateZone(dt) {
  const z = G.zone; const P = ZONE_PHASES[z.i];
  if (P) {
    z.timer -= dt;
    if (z.state === 'wait' && z.timer <= 0) { z.state = 'shrink'; z.timer = P.shrink; z.fx = z.cx; z.fz = z.cz; z.fr = z.r; announce('A ZONA ESTÁ FECHANDO', 'Vá para o círculo branco no mapa'); A.sfxAlarm(); }
    else if (z.state === 'shrink') {
      const k = 1 - Math.max(0, z.timer) / P.shrink;
      z.cx = lerp(z.fx, z.tx, k); z.cz = lerp(z.fz, z.tz, k); z.r = lerp(z.fr, z.tr, k); z.dps = P.dps;
      if (z.timer <= 0) { z.i++; z.state = 'wait'; const N = ZONE_PHASES[z.i]; if (N) { z.timer = N.wait; pickNextZone(); } }
    }
  }
  zoneWall.position.x = z.cx; zoneWall.position.z = z.cz; zoneWall.scale.set(Math.max(0.5, z.r), 1, Math.max(0.5, z.r));
  zoneMat.uniforms.t.value = G.t;
}
const outsideZone = (p) => Math.hypot(p.x - G.zone.cx, p.z - G.zone.cz) > G.zone.r;

// ---------------- loot ----------------
const ringG = new THREE.RingGeometry(0.35, 0.5, 24).rotateX(-Math.PI / 2);
const TIER_COL = [0xcccccc, 0xd8d8d8, 0x5fd35f, 0x4aa8ff, 0xc77dff];
const ammoMat = { leve: new THREE.MeshStandardMaterial({ color: 0xc9a43a, roughness: 0.6 }), pesada: new THREE.MeshStandardMaterial({ color: 0x4a7a3a, roughness: 0.6 }), cartucho: new THREE.MeshStandardMaterial({ color: 0xa83a2a, roughness: 0.6 }) };
const medMat = new THREE.MeshStandardMaterial({ map: TX.texMedkit(), roughness: 0.5 });
const vestMat = new THREE.MeshStandardMaterial({ color: 0x2f5f8a, roughness: 0.7, map: TX.texFabric() });
const ringMats = TIER_COL.map(c => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.8, depthWrite: false }));
const beamG = new THREE.CylinderGeometry(0.05, 0.12, 3.2, 6, 1, true).translate(0, 1.6, 0);
const beamMats = [...TIER_COL, 0xff4a2a].map(c => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.38, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
let crateWood = null; const mkCrateWood = () => crateWood || (crateWood = new THREE.MeshStandardMaterial({ map: TX.PH.brown_planks_09?.map || TX.texWood(), normalMap: TX.PH.brown_planks_09?.normal || null, color: 0xb08a5a, roughness: 0.85 }));
const crateDrop = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, metalness: 0.15, map: TX.texCamo([[110, 130, 86], [82, 100, 66], [140, 146, 104]]) });
const crateTrim = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.6, metalness: 0.6 });
const crateStripe = new THREE.MeshStandardMaterial({ color: 0xff5a1a, roughness: 0.5, emissive: 0x551800 });
function makeCrate(drop) {
  const g = new THREE.Group(); const w = drop ? 1.3 : 0.95, h = drop ? 1.0 : 0.7;
  const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, w * 0.75), drop ? crateDrop : mkCrateWood()); b.position.y = h / 2; b.castShadow = true; g.add(b);
  for (const sx of [-1, 1]) { const t = new THREE.Mesh(new THREE.BoxGeometry(0.06, h + 0.02, w * 0.75 + 0.02), crateTrim); t.position.set(sx * (w / 2 - 0.08), h / 2, 0); g.add(t); }
  const lid = new THREE.Mesh(new THREE.BoxGeometry(w + 0.04, 0.06, w * 0.75 + 0.04), crateTrim); lid.position.y = h; g.add(lid);
  if (drop) { const st = new THREE.Mesh(new THREE.BoxGeometry(w + 0.02, 0.14, w * 0.75 + 0.02), crateStripe); st.position.y = h * 0.62; g.add(st); }
  return g;
}
function makeLoot(kind, x, z, extra = {}) {
  const g = new THREE.Group(); const inner = new THREE.Group(); g.add(inner);
  let tier = 1, label = '';
  if (kind === 'gun') { const gun = makeGun(extra.id); gun.rotation.y = Math.PI / 2; gun.scale.setScalar(1.4); inner.add(gun); tier = W[extra.id].tier; label = W[extra.id].name; }
  else if (kind === 'ammo') { const b = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.22, 0.28), ammoMat[extra.type]); inner.add(b); label = AMMO_NAMES[extra.type]; }
  else if (kind === 'med') { const b = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.2, 0.3), medMat); inner.add(b); label = 'Kit médico'; tier = 2; }
  else if (kind === 'armor') { const b = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.2, 4, 10), vestMat); b.scale.set(1.2, 1, 0.6); inner.add(b); label = 'Colete'; tier = 3; }
  else if (kind === 'crate') { const c = makeCrate(extra.drop); inner.add(c); label = extra.drop ? 'Suprimento' : 'Caixa de ' + extra.owner; tier = extra.drop ? 4 : 2; }
  inner.position.y = kind === 'crate' ? 0 : 0.45;
  const ring = new THREE.Mesh(ringG, ringMats[tier]); ring.position.y = 0.03; if (kind === 'crate') ring.scale.setScalar(2.4); g.add(ring);
  const beam = new THREE.Mesh(beamG, beamMats[kind === 'crate' && extra.drop ? 5 : tier]); beam.position.y = 0.05; if (kind === 'crate') beam.scale.set(2, extra.drop ? 6 : 1.6, 2); g.add(beam);
  g.position.set(x, 0, z); scene.add(g);
  const L = { kind, ...extra, g, inner, beam, label, tier, pos: g.position, taken: false };
  G.loot.push(L); return L;
}
function spawnLoot() {
  for (const s of lootSpots) {
    if (insideSolid(s.x, s.z)) continue;
    const k = Math.random();
    if (k < 0.6) { const id = GUN_IDS[Math.floor(Math.random() * GUN_IDS.length)]; makeLoot('gun', s.x, s.z, { id }); makeLoot('ammo', s.x + 0.8, s.z + 0.3, { type: W[id].type, n: W[id].mag * 2 }); }
    else if (k < 0.78) { const t = ['leve', 'pesada', 'cartucho'][Math.floor(Math.random() * 3)]; makeLoot('ammo', s.x, s.z, { type: t, n: t === 'cartucho' ? 12 : 40 }); }
    else if (k < 0.9) makeLoot('med', s.x, s.z, { n: 1 });
    else makeLoot('armor', s.x, s.z, { n: 50 });
  }
}
function takeLoot(f, L) {
  if (L.taken) return false;
  if (L.kind === 'gun') {
    let slot = f.slots[0] == null ? 0 : f.slots[1] == null ? 1 : f.cur;
    const old = f.slots[slot];
    f.slots[slot] = { id: L.id, mag: L.mag ?? W[L.id].mag }; f.cur = slot; f.reloading = 0;
    if (old) makeLoot('gun', f.pos.x + rand(-0.6, 0.6), f.pos.z + rand(-0.6, 0.6), { id: old.id, mag: old.mag });
  } else if (L.kind === 'ammo') f.ammo[L.type] += L.n;
  else if (L.kind === 'med') { if (f.meds >= 5) return false; f.meds += L.n; }
  else if (L.kind === 'armor') { if (f.armor >= 100) return false; f.armor = Math.min(100, f.armor + L.n); f.m.vest.visible = true; }
  L.taken = true; if (L.g) scene.remove(L.g);
  if (f.isPlayer) { A.sfxPickup(); toast('+ ' + L.label); }
  return true;
}
function botWants(b, L) {
  return L.kind === 'gun' ? (!b.slots[0] || !b.slots[1] || W[L.id].tier > Math.min(W[b.slots[0].id].tier, W[b.slots[1].id].tier)) : L.kind === 'ammo' ? (b.slots.some(s => s && W[s.id].type === L.type) && b.ammo[L.type] < 120) : L.kind === 'med' ? b.meds < 3 : L.n > b.armor + 10;
}
function crateItems(f) {
  const items = [];
  for (const s of f.slots) if (s) items.push({ kind: 'gun', id: s.id, mag: s.mag, label: W[s.id].name, tier: W[s.id].tier });
  for (const t in f.ammo) if (f.ammo[t] > 0) items.push({ kind: 'ammo', type: t, n: f.ammo[t], label: AMMO_NAMES[t] + ' ×' + f.ammo[t], tier: 1 });
  if (f.meds > 0) items.push({ kind: 'med', n: f.meds, label: 'Kit médico ×' + f.meds, tier: 2 });
  if (f.armor > 20) items.push({ kind: 'armor', n: Math.round(f.armor), label: 'Colete ' + Math.round(f.armor) + '%', tier: 3 });
  return items;
}
function takeFromCrate(f, C, it) {
  if (it.taken) return false;
  const ok = takeLoot(f, it); if (!ok) return false;
  C.items = C.items.filter(x => !x.taken);
  if (!C.items.length) { C.taken = true; scene.remove(C.g); }
  return true;
}
function spawnCrate(x, z, items, extra) {
  if (!items.length) return null;
  const C = makeLoot('crate', x, z, { items, ...extra }); C.inner.rotation.y = Math.random() * 6.28; return C;
}
// supply drops
const DROP_TIMES = [65, 150, 240];
function spawnSupplyDrop() {
  const z = G.zone; let x = 0, zz = 0;
  for (let k = 0; k < 30; k++) { const a = Math.random() * 6.283, r = Math.sqrt(Math.random()) * Math.min(z.tr, z.r) * 0.6; x = clamp(z.tx + Math.cos(a) * r, -MAP_HALF + 20, MAP_HALF - 20); zz = clamp(z.tz + Math.sin(a) * r, -MAP_HALF + 20, MAP_HALF - 20); if (!insideSolid(x, zz)) break; }
  const g1 = Math.random() < 0.5 ? 'sniper' : 'fuzil', g2 = g1 === 'sniper' ? 'fuzil' : (Math.random() < 0.5 ? 'escopeta' : 'smg');
  const items = [g1, g2].map(id => ({ kind: 'gun', id, mag: W[id].mag, label: W[id].name, tier: W[id].tier }));
  const ts = [...new Set([W[g1].type, W[g2].type])]; for (const t of ts) { const n = t === 'cartucho' ? 24 : 90; items.push({ kind: 'ammo', type: t, n, label: AMMO_NAMES[t] + ' ×' + n, tier: 1 }); }
  items.push({ kind: 'armor', n: 100, label: 'Colete 100%', tier: 3 }, { kind: 'med', n: 2, label: 'Kit médico ×2', tier: 2 });
  const C = spawnCrate(x, zz, items, { drop: true, landed: false }); C.g.position.y = 150; C.beam.visible = false;
  C.chute = makeParachute(); C.chute.scale.setScalar(0.75); C.chute.position.y = 4.4; C.g.add(C.chute);
  G.drops.push(C); announce('SUPRIMENTO A CAMINHO', 'Armas raras caindo de paraquedas · veja o mapa'); A.sfxAlarm();
}
function updateDrops(dt) {
  if (G.phase === 'play') while (G.dropI < DROP_TIMES.length && G.matchT > DROP_TIMES[G.dropI]) { G.dropI++; spawnSupplyDrop(); }
  for (const C of G.drops) {
    if (C.taken) continue;
    if (!C.landed) {
      C.g.position.y -= dt * 7; C.inner.rotation.y += dt * 0.3; C.g.rotation.z = Math.sin(G.t * 1.3) * 0.06;
      if (C.g.position.y <= 0) { C.g.position.y = 0; C.g.rotation.z = 0; C.landed = true; C.g.remove(C.chute); C.beam.visible = true; C.smokeT = 45; A.sfxLand?.(); }
    } else if (C.smokeT > 0) {
      C.smokeT -= dt; C._st = (C._st || 0) - dt;
      if (C._st <= 0 && C.g.visible) { C._st = 0.28; sprite(puffTex, new V3(C.pos.x + rand(-0.3, 0.3), 1.2, C.pos.z + rand(-0.3, 0.3)), 1.2, 0xc8705a, 4, new V3(rand(-0.4, 0.6), rand(2.2, 3.2), rand(-0.4, 0.4)), THREE.NormalBlending, 3.5); }
    }
  }
}
function dropAll(f) {
  if (f.state === 'ground' || f.pos.y < 2) { spawnCrate(f.pos.x, f.pos.z, crateItems(f), { owner: f.name }); return; }
  const p = f.pos; let i = 0; const spot = () => { const a = i++ * 1.3; return [p.x + Math.cos(a) * 0.9, p.z + Math.sin(a) * 0.9]; };
  for (const s of f.slots) if (s) { const [x, z] = spot(); makeLoot('gun', x, z, { id: s.id, mag: s.mag }); }
  for (const t in f.ammo) if (f.ammo[t] > 0) { const [x, z] = spot(); makeLoot('ammo', x, z, { type: t, n: f.ammo[t] }); }
  if (f.meds > 0) { const [x, z] = spot(); makeLoot('med', x, z, { n: f.meds }); }
}

// ---------------- combat ----------------
const _o = new V3(), _d = new V3(), _p = new V3(), _q = new V3();
const BODY = [[0.45, 0.27, 1], [0.95, 0.3, 1], [1.3, 0.3, 1], [1.64, 0.16, 2]];
function raySphere(o, d, c, r) { const ox = o.x - c.x, oy = o.y - c.y, oz = o.z - c.z; const b = ox * d.x + oy * d.y + oz * d.z; const cc = ox * ox + oy * oy + oz * oz - r * r; const h = b * b - cc; if (h < 0) return -1; const t = -b - Math.sqrt(h); return t; }
function castShot(o, d, range, shooter) {
  const w = rayWorld(o, d, range);
  let best = w.t, who = null, head = false;
  for (const f of G.fighters) {
    if (!f.alive || f === shooter || !f.m.root.visible) continue;
    const dx = f.pos.x - o.x, dz = f.pos.z - o.z; if (dx * dx + dz * dz > (best + 2) * (best + 2)) continue;
    const ys = f.state === 'ground' && f.crouch ? 0.68 : 1;
    for (const [y, r, mul] of BODY) {
      _p.set(f.pos.x, f.pos.y + y * ys, f.pos.z);
      const t = raySphere(o, d, _p, r);
      if (t > 0 && t < best) { best = t; who = f; head = mul === 2; }
    }
  }
  return { t: best, who, head, hitWorld: !!w.hit && !who };
}
function fire(f, origin, dir) {
  const w = f.weapon;
  if (f.cool > 0 || f.reloading > 0 || f.healing > 0) return;
  if (w.id === 'punho') {
    f.cool = w.rate; f.punch = 1; A.sfxShot('punho', volAt(f.pos));
    for (const o of G.fighters) {
      if (o === f || !o.alive || o.state !== 'ground') continue;
      const dx = o.pos.x - f.pos.x, dz = o.pos.z - f.pos.z, dd = Math.hypot(dx, dz);
      if (dd < w.range && (dx * Math.sin(f.yaw) + dz * Math.cos(f.yaw)) / dd > 0.5) { damage(o, w.dmg, f, false, 'punho'); break; }
    }
    return;
  }
  const inst = f.inst;
  if (inst.mag <= 0) { if (f.isPlayer) A.sfxEmpty(); startReload(f); f.cool = 0.25; return; }
  inst.mag--; f.cool = w.rate; f.kick = 1;
  const moving = f.speedN > 0.2;
  let spread = w.spread * (f.aiming ? 0.45 : 1) * (f.crouch ? 0.7 : 1) * (moving ? 1.7 : 1) * (f.state !== 'ground' ? 3 : 1) * (f.grounded ? 1 : 2.5);
  if (!f.isPlayer) spread += f.ai.err;
  const mz = f.muzzleWorld(_q);
  const n = w.pellets || 1; let hitAny = false, headAny = false;
  for (let i = 0; i < n; i++) {
    _d.copy(dir); _d.x += rand(-1, 1) * spread; _d.y += rand(-1, 1) * spread; _d.z += rand(-1, 1) * spread; _d.normalize();
    const r = castShot(origin, _d, w.range, f);
    const end = _p.copy(origin).addScaledVector(_d, r.t);
    if (i < 3) tracer(mz, end);
    if (r.who) {
      const dist = r.t; const fall = w.id === 'escopeta' ? clamp(1.25 - dist / 30, 0.25, 1) : clamp(1.15 - dist / w.range * 0.5, 0.6, 1);
      damage(r.who, w.dmg * fall * (r.head ? (w.id === 'sniper' ? 2.5 : 1.8) : 1), f, r.head, w.id, end);
      impact(end, true); hitAny = true; headAny = headAny || r.head;
    } else if (r.t < w.range) impact(end, false);
  }
  muzzleFlash(mz);
  A.sfxShot(w.id, volAt(f.pos));
  if (f.isPlayer) {
    const rc = w.recoil * (f.crouch ? 0.6 : 1) * 0.7; f.pitch += rc; f.recoilAcc = (f.recoilAcc || 0) + rc; f.yaw += rand(-0.5, 0.5) * w.recoil * 0.6;
    if (hitAny) { A.sfxHit(headAny); hitMarker(headAny); }
    if (inst.mag === 0 && f.ammo[w.type] > 0) startReload(f);
  }
}
function startReload(f) {
  const w = f.weapon; const inst = f.inst;
  if (!inst || f.reloading > 0 || inst.mag >= w.mag || f.ammo[w.type] <= 0) return;
  f.reloading = w.reload; if (f.isPlayer) A.sfxReload();
}
function finishReload(f) {
  const w = f.weapon, inst = f.inst; if (!inst) return;
  const need = w.mag - inst.mag, got = Math.min(need, f.ammo[w.type]); inst.mag += got; f.ammo[w.type] -= got;
}
function volAt(p) { const pl = G.player; if (!pl) return 0; const d = camera.position.distanceTo(p); return clamp(1 / (1 + d / 25), 0, 1); }
function damage(f, dmg, by, head, wid, at) {
  if (!f.alive) return;
  if (f.isPlayer && by && !by.isPlayer) dmg *= head ? 0.35 : 0.5; // bots hit the player softer
  if (f.armor > 0) { const ab = Math.min(f.armor, dmg * 0.5); f.armor -= ab; dmg -= ab; if (f.armor <= 0) f.m.vest.visible = false; }
  f.hp -= dmg;
  if (!f.isPlayer) { f.ai.attacker = by; f.ai.attackerT = 4; }
  if (by && by.isPlayer && at) dmgNumber(at, Math.round(dmg + 0.0001), head);
  if (f.isPlayer) { A.sfxHurt(); flashDamage(); if (by) dmgDir(by.pos); }
  if (f.hp <= 0) kill(f, by, wid, head);
}
function kill(f, by, wid, head) {
  f.alive = false; f.hp = 0; f.deadT = 0; f.reloading = 0; f.healing = 0;
  if (f.chute) { scene.remove(f.chute); f.chute = null; }
  if (by && by !== f) by.kills++;
  dropAll(f); f.slots = [null, null]; f.setGunModel();
  G.alive = G.fighters.filter(x => x.alive).length;
  addFeed(by && by !== f ? by.name : (wid === 'zona' ? 'Zona' : '—'), wid === 'zona' ? 'zona' : (W[wid]?.name || wid), f.name, (by && by.isPlayer) || f.isPlayer);
  if (by && by.isPlayer && by !== f) { A.sfxKill(); announce('VOCÊ ELIMINOU ' + f.name.toUpperCase(), head ? 'Tiro na cabeça' : (G.alive - 1) + ' inimigos restantes'); }
  if (f.isPlayer) setTimeout(() => endGame(false), 1800);
  else if (G.alive === 1 && G.player.alive) setTimeout(() => endGame(true), 1500);
}

// ---------------- plane & spawning ----------------
let planeMesh;
function setupMatch() {
  // plane path across map
  const a = rand(0, Math.PI * 2);
  const off = rand(-160, 160);
  const dir = new V3(Math.cos(a), 0, Math.sin(a)); const perp = new V3(-dir.z, 0, dir.x);
  const start = dir.clone().multiplyScalar(-640).addScaledVector(perp, off); start.y = 280;
  const end = dir.clone().multiplyScalar(640).addScaledVector(perp, off); end.y = 280;
  G.planePath = { start, end, dir, yaw: Math.atan2(dir.x, dir.z) };
  G.planeT = 0;
  planeMesh.visible = true; planeMesh.rotation.set(0, G.planePath.yaw, 0);
  for (const f of G.fighters) {
    f.state = 'plane'; f.m.root.visible = false;
    if (!f.isPlayer) {
      const T = TOWNS[Math.floor(Math.random() * TOWNS.length)];
      f.ai.land = new V3(T.x + rand(-T.r * 0.7, T.r * 0.7), 0, T.z + rand(-T.r * 0.7, T.r * 0.7));
      // jump when plane is closest to target
      const rel = f.ai.land.clone().sub(start); const along = clamp(rel.dot(dir) / 1280, 0.08, 0.92);
      f.ai.jumpAt = clamp(along - rand(0.05, 0.18), 0.05, 0.9) * G.planeDur;
    }
  }
  initZone();
}
function planePos(out) { const k = G.planeT / G.planeDur; return out.copy(G.planePath.start).lerp(G.planePath.end, k); }
function jumpOut(f) {
  planePos(f.pos); f.pos.y -= 3; f.pos.addScaledVector(G.planePath.dir, -12);
  f.vel.set(0, 0, 0); f.vy = -5; f.state = 'fall'; f.m.root.visible = true; f.yaw = G.planePath.yaw;
  if (f.isPlayer) { $('jumpPlane').classList.add('hidden'); $('openChute').classList.remove('hidden'); $('planeInfo').classList.add('hidden'); A.setEngine(0.05); }
}
function openChute(f) {
  if (f.state !== 'fall') return;
  f.state = 'chute'; f.chute = makeParachute(); f.chute.scale.setScalar(0.1); scene.add(f.chute);
  if (f.isPlayer) { A.sfxChute(); $('openChute').classList.add('hidden'); }
}
function land(f) {
  f.state = 'ground'; f.pos.y = 0; f.vy = 0; f.grounded = true;
  if (f.chute) { scene.remove(f.chute); f.chute = null; }
  // avoid landing inside walls
  for (let i = 0; i < 20 && insideSolid(f.pos.x, f.pos.z); i++) { f.pos.x += rand(-2, 2); f.pos.z += rand(-2, 2); }
  if (f.isPlayer) {
    A.sfxLand(); A.setWind(0); $('altimeter').style.display = 'none'; $('openChute').classList.add('hidden');
    G.landedAt = G.matchT;
    const T = TOWNS.reduce((b, t) => Math.hypot(t.x - f.pos.x, t.z - f.pos.z) < Math.hypot(b.x - f.pos.x, b.z - f.pos.z) ? t : b);
    if (Math.hypot(T.x - f.pos.x, T.z - f.pos.z) < T.r + 40) showLocation(T.name); else showLocation('Campo aberto');
  }
}

// ---------------- player update ----------------
const camState = { dist: 3.2, fov: 70, shake: 0 };
function updatePlayer(dt) {
  const p = G.player; if (!p) return;
  // look
  p.yaw -= input.lookDX; p.pitch -= input.lookDY; input.lookDX = input.lookDY = 0;
  p.pitch = clamp(p.pitch, -1.1, 1.2);
  const kb = input.keys;
  let mx = input.mx + ((kb.KeyD ? 1 : 0) - (kb.KeyA ? 1 : 0)), my = input.my + ((kb.KeyW ? 1 : 0) - (kb.KeyS ? 1 : 0));
  const ml = Math.hypot(mx, my); if (ml > 1) { mx /= ml; my /= ml; }
  const fwd = new V3(Math.sin(p.yaw), 0, Math.cos(p.yaw)), right = new V3(-Math.cos(p.yaw), 0, Math.sin(p.yaw));
  const wish = fwd.clone().multiplyScalar(my).addScaledVector(right, mx);

  if (p.state === 'plane') { if (G.planeT >= G.planeDur - 0.5) jumpOut(p); return; }
  if (p.state === 'fall') {
    const dive = clamp(my, 0, 1);
    p.vel.x = lerp(p.vel.x, wish.x * 32, dt * 2); p.vel.z = lerp(p.vel.z, wish.z * 32, dt * 2);
    p.vy = lerp(p.vy, -(30 + dive * 22), dt * 2);
    p.pos.addScaledVector(p.vel, dt); p.pos.y += p.vy * dt;
    if (p.pos.y < 90) openChute(p);
    A.setWind(0.35 + dive * 0.25);
    p.dive = dive; clampMap(p.pos); return;
  }
  if (p.state === 'chute') {
    p.vel.x = lerp(p.vel.x, wish.x * 13, dt * 1.5); p.vel.z = lerp(p.vel.z, wish.z * 13, dt * 1.5);
    p.vy = lerp(p.vy, -7.5 - clamp(my, 0, 1) * 3, dt * 2);
    p.pos.addScaledVector(p.vel, dt); p.pos.y += p.vy * dt; A.setWind(0.12);
    clampMap(p.pos);
    if (p.pos.y <= 0) land(p); return;
  }
  if (p.state !== 'ground' || !p.alive) return;
  // ground movement
  p.crouch = input.crouch;
  p.aiming = input.aim;
  const sprint = (input.sprint || kb.ShiftLeft || (isTouch && ml > 0.95)) && !p.crouch && !input.fire && !p.aiming && my > 0.3;
  const sp = p.crouch ? 2.4 : p.aiming ? 3.2 : sprint ? 7.6 : 5.4;
  const target = wish.multiplyScalar(sp * (p.healing > 0 ? 0.4 : 1));
  const acc = p.grounded ? 14 : 3;
  p.vel.x = lerp(p.vel.x, target.x, Math.min(1, dt * acc)); p.vel.z = lerp(p.vel.z, target.z, Math.min(1, dt * acc));
  p.pos.x += p.vel.x * dt; p.pos.z += p.vel.z * dt;
  if ((input.jump || kb.Space) && p.grounded && !p.crouch) { p.vy = 6.2; p.grounded = false; input.jump = false; }
  p.vy -= 20 * dt; p.pos.y += p.vy * dt; if (p.pos.y <= 0) { if (!p.grounded) A.sfxStep(0.25); p.pos.y = 0; p.vy = 0; p.grounded = true; }
  collide(p.pos, 0.35);
  const hs = Math.hypot(p.vel.x, p.vel.z); p.speedN = hs / 5.4;
  p.moveBack = my < -0.2;
  p.ph += hs * dt * 1.55 * (p.moveBack ? -1 : 1);
  p.stepT -= hs * dt; if (p.stepT < 0 && p.grounded) { p.stepT = 1.6; A.sfxStep(0.08); }
  // shooting
  const w = p.weapon;
  if (input.fire && (w.auto || !p._fired || w.id === 'punho')) {
    if (p.cool <= 0) {
      camera.updateMatrixWorld();
      const dir = new V3(); camera.getWorldDirection(dir);
      const o = camera.position.clone();
      const chest = p.pos.clone().add(new V3(0, 1.4, 0));
      const t0 = Math.max(0, chest.clone().sub(o).dot(dir) - 0.3); o.addScaledVector(dir, t0);
      // light aim assist toward the closest enemy near the crosshair
      let bestA = isTouch ? 0.06 : 0.035, aimAt = null;
      for (const e of G.fighters) {
        if (e === p || !e.alive || e.state !== 'ground' || !e.m.root.visible) continue;
        const c = new V3(e.pos.x, e.pos.y + (e.crouch ? 0.85 : 1.25), e.pos.z); const v = c.sub(o); const L = v.length(); if (L > p.weapon.range) continue;
        const ang = Math.acos(clamp(v.dot(dir) / L, -1, 1)); if (ang < bestA) { bestA = ang; aimAt = v.divideScalar(L); }
      }
      if (aimAt) dir.lerp(aimAt, 0.75).normalize();
      fire(p, o, dir); p._fired = true;
    }
  }
  if (!input.fire) p._fired = false;
  if (p.recoilAcc > 0 && p.cool < -0.05) { const r = Math.min(p.recoilAcc, dt * 0.6); p.pitch -= r; p.recoilAcc -= r; }
  // pickup auto for ammo/med/armor; guns when empty-handed
  nearLoot = null; nearCrate = null; let nd = 2.2, cd = 9;
  for (const L of G.loot) {
    if (L.taken) continue; const d = Math.hypot(L.pos.x - p.pos.x, L.pos.z - p.pos.z);
    if (L.kind === 'crate') { if (d < 2.6 && L.landed !== false && d < cd) { cd = d; nearCrate = L; } continue; }
    if (d < 1.6 && L.kind !== 'gun') { takeLoot(p, L); continue; }
    if (L.kind === 'gun' && d < nd) { nd = d; nearLoot = L; }
  }
  if (nearCrate) { for (const it of nearCrate.items.slice()) if (it.kind === 'ammo' || (it.kind === 'med' && p.meds < 5) || (it.kind === 'armor' && it.n > p.armor)) { if (it.kind === 'armor') p.armor = 0; takeFromCrate(p, nearCrate, it); } if (nearCrate.taken) nearCrate = null; }
  if (nearCrate && !p.slots[0] && !p.slots[1]) { const g = nearCrate.items.find(i => i.kind === 'gun'); if (g) takeFromCrate(p, nearCrate, g); }
  if (nearLoot && p.slots[0] == null && p.slots[1] == null) { takeLoot(p, nearLoot); nearLoot = null; }
  if (input.keys.KeyE && nearLoot) { takeLoot(p, nearLoot); input.keys.KeyE = false; nearLoot = null; }
  else if (input.keys.KeyE && nearCrate) { const g = nearCrate.items.find(i => i.kind === 'gun'); if (g) takeFromCrate(p, nearCrate, g); input.keys.KeyE = false; }
  // zone damage
  zoneDamage(p, dt);
}
let nearLoot = null, nearCrate = null, grassUpd = null;
function zoneDamage(f, dt) {
  if (!outsideZone(f.pos) || f.state !== 'ground') { f._zt = 0; return; }
  f._zt = (f._zt || 0) + dt;
  if (f._zt >= 1) { f._zt -= 1; const dps = G.zone.dps; f.hp -= dps; if (f.isPlayer) { flashDamage(0.3); } if (f.hp <= 0) kill(f, null, 'zona'); }
}
function clampMap(p) { const l = MAP_HALF - 5; p.x = clamp(p.x, -l, l); p.z = clamp(p.z, -l, l); }

// ---------------- bots ----------------
const _v = new V3();
function canSee(a, b) {
  _o.set(a.pos.x, a.pos.y + 1.5, a.pos.z); _p.set(b.pos.x, b.pos.y + 1.3, b.pos.z);
  _d.copy(_p).sub(_o); const L = _d.length(); _d.divideScalar(L);
  return rayWorld(_o, _d, L).t >= L - 0.3;
}
function updateBot(b, dt) {
  const ai = b.ai;
  if (b.state === 'plane') { if (G.planeT >= ai.jumpAt) jumpOut(b); return; }
  if (b.state === 'fall' || b.state === 'chute') {
    _v.set(ai.land.x - b.pos.x, 0, ai.land.z - b.pos.z); const d = _v.length(); if (d > 1) _v.divideScalar(d);
    const hs = b.state === 'fall' ? 30 : 12;
    const want = Math.min(hs, d * 0.8);
    b.vel.x = lerp(b.vel.x, _v.x * want, dt * 2); b.vel.z = lerp(b.vel.z, _v.z * want, dt * 2);
    if (d > 2) b.yaw = Math.atan2(b.vel.x, b.vel.z);
    b.vy = b.state === 'fall' ? lerp(b.vy, -(d > 120 ? 30 : 48), dt * 2) : lerp(b.vy, -8, dt * 2);
    b.pos.addScaledVector(b.vel, dt); b.pos.y += b.vy * dt; clampMap(b.pos);
    if (b.state === 'fall' && b.pos.y < ai.chuteAt) openChute(b);
    if (b.state === 'chute' && b.pos.y <= 0) land(b);
    return;
  }
  if (!b.alive) return;
  const w = b.weapon, inst = b.inst;
  // perception
  ai.seeT -= dt; ai.attackerT -= dt;
  if (ai.seeT <= 0) {
    ai.seeT = 0.3 + Math.random() * 0.2;
    const range = w.id === 'sniper' ? 160 : w.id === 'fuzil' ? 110 : 75;
    let best = null, bd = range;
    for (const o of G.fighters) {
      if (o === b || !o.alive || o.state === 'plane' || o.state === 'fall') continue;
      const d = o.pos.distanceTo(b.pos); if (d > bd) continue;
      const facing = Math.cos(Math.atan2(o.pos.x - b.pos.x, o.pos.z - b.pos.z) - b.yaw);
      if (facing < -0.2 && d > 12 && ai.attacker !== o) continue; // can't see behind
      if (canSee(b, o)) { best = o; bd = d; }
    }
    if (ai.attacker && ai.attacker.alive && ai.attackerT > 0 && (!best || best !== ai.attacker) && canSee(b, ai.attacker)) best = ai.attacker;
    if (best && best !== ai.target) ai.react = rand(0.35, 0.8) / ai.skill * (best.isPlayer ? 1.8 : 1);
    ai.target = best;
  }
  let move = new V3(); let speed = 5.2; let face = null;
  const hasGun = inst && (inst.mag > 0 || b.ammo[w.type] > 0);
  const zone = G.zone;
  const distNext = Math.hypot(b.pos.x - zone.tx, b.pos.z - zone.tz);
  const needZone = outsideZone(b.pos) || (distNext > zone.tr * 0.85 && (zone.state === 'shrink' || zone.timer < 25));
  if (ai.target && ai.target.alive && hasGun) {
    const t = ai.target; _v.set(t.pos.x - b.pos.x, 0, t.pos.z - b.pos.z); const d = _v.length(); _v.divideScalar(d || 1);
    face = Math.atan2(_v.x, _v.z);
    const pref = { pistola: 14, smg: 12, escopeta: 6, fuzil: 28, sniper: 60 }[w.id] || 15;
    ai.strafeT -= dt; if (ai.strafeT <= 0) { ai.strafe = Math.random() < 0.5 ? -1 : 1; ai.strafeT = rand(0.6, 1.8); }
    const radial = d > pref + 4 ? 1 : d < pref - 4 ? -0.7 : 0;
    move.set(_v.x * radial + -_v.z * ai.strafe * 0.8, 0, _v.z * radial + _v.x * ai.strafe * 0.8);
    speed = 4.6; b.crouch = d > 40 && Math.random() < 0.002 ? !b.crouch : b.crouch && d > 40;
    ai.react -= dt;
    if (inst.mag <= 0) startReload(b);
    const yawErr = Math.abs(angDiff(b.yaw, face));
    if (ai.react <= 0 && yawErr < 0.25 && b.cool <= 0 && b.reloading <= 0) {
      ai.burst -= dt;
      if (ai.burst > -0.45 || !w.auto) {
        const tv = Math.hypot(t.vel.x, t.vel.z);
        ai.err = (0.012 + tv * 0.004 + d * 0.00018) / ai.skill * (t.isPlayer ? 2.1 : 1);
        _o.set(b.pos.x, b.pos.y + 1.5, b.pos.z);
        _d.set(t.pos.x, t.pos.y + (t.crouch ? 0.85 : 1.25), t.pos.z).sub(_o).normalize();
        b.pitch = Math.asin(clamp(_d.y, -1, 1));
        fire(b, _o.clone(), _d.clone());
      }
      if (ai.burst < -0.45 - rand(0.2, 0.6) * (t.isPlayer ? 2.2 : 1)) ai.burst = rand(0.3, 0.8) * (t.isPlayer ? 0.7 : 1);
    }
  } else {
    b.crouch = false; b.pitch = lerp(b.pitch, 0, dt * 3);
    if (inst && inst.mag < W[inst.id].mag && b.ammo[w.type] > 0 && !ai.target) startReload(b);
    if (b.hp < 65 && b.meds > 0 && b.healing <= 0 && !ai.target) { b.healing = 3; }
    // weapon swap to one with ammo
    if (b.inst && b.inst.mag <= 0 && b.ammo[b.weapon.type] <= 0) { const o = 1 - b.cur; if (b.slots[o]) b.cur = o; }
    if (ai.target && ai.target.alive && !hasGun) {
      // flee or punch
      const t = ai.target; _v.set(t.pos.x - b.pos.x, 0, t.pos.z - b.pos.z); const d = _v.length();
      if (d < 2.2) { face = Math.atan2(_v.x, _v.z); fire(b, null, null); }
      else { move.set(_v.x, 0, _v.z).normalize().multiplyScalar(d < 10 ? 1 : -1); }
    }
    if (move.lengthSq() === 0) {
      if (needZone) { ai.goal = new V3(zone.tx + rand(-zone.tr * 0.4, zone.tr * 0.4), 0, zone.tz + rand(-zone.tr * 0.4, zone.tr * 0.4)); speed = 7; ai.lootTarget = null; }
      else {
        if (!ai.lootTarget || ai.lootTarget.taken) {
          ai.lootTarget = null; let bd = b.slots[0] ? 55 : 110;
          for (const L of G.loot) {
            if (L.taken) continue; const d = Math.hypot(L.pos.x - b.pos.x, L.pos.z - b.pos.z);
            if (d > bd) continue;
            const want = L.kind === 'crate' ? (L.landed !== false && L.items.some(it => botWants(b, it))) : L.kind === 'gun' ? (!b.slots[0] || !b.slots[1] || W[L.id].tier > Math.min(W[b.slots[0].id].tier, W[b.slots[1].id].tier)) : L.kind === 'ammo' ? (b.slots.some(s => s && W[s.id].type === L.type) && b.ammo[L.type] < 90) : L.kind === 'med' ? b.meds < 3 : b.armor < 60;
            if (want) { bd = d; ai.lootTarget = L; }
          }
        }
        if (ai.lootTarget) ai.goal = ai.lootTarget.pos.clone();
        else if (!ai.goal || ai.goal.distanceTo(b.pos) < 3) { const r = Math.min(zone.tr, zone.r) * 0.8; ai.goal = new V3(zone.tx + rand(-r, r), 0, zone.tz + rand(-r, r)); }
      }
      if (ai.goal) { _v.set(ai.goal.x - b.pos.x, 0, ai.goal.z - b.pos.z); const d = _v.length(); if (d > 0.5) move.copy(_v).divideScalar(d); }
      if (ai.lootTarget && Math.hypot(ai.lootTarget.pos.x - b.pos.x, ai.lootTarget.pos.z - b.pos.z) < 1.5) {
        const L = ai.lootTarget;
        if (L.kind === 'gun' && b.slots[0] && b.slots[1]) b.cur = W[b.slots[0].id].tier <= W[b.slots[1].id].tier ? 0 : 1;
        if (L.kind === 'crate') { for (const it of L.items.slice()) if (botWants(b, it)) { if (it.kind === 'gun' && b.slots[0] && b.slots[1]) b.cur = W[b.slots[0].id].tier <= W[b.slots[1].id].tier ? 0 : 1; if (it.kind === 'armor') b.armor = 0; takeFromCrate(b, L, it); } }
        else takeLoot(b, L);
        ai.lootTarget = null;
        // prefer best gun
        if (b.slots[0] && b.slots[1]) b.cur = W[b.slots[0].id].tier >= W[b.slots[1].id].tier ? 0 : 1;
      }
    }
  }
  // stuck detection: detour
  ai.stuckT += dt;
  if (ai.stuckT > 1) { if (ai.lastPos.distanceTo(b.pos) < 0.8 && move.lengthSq() > 0) { ai.detour = rand(0.8, 1.6); ai.detourDir = Math.random() < 0.5 ? 1 : -1; } ai.lastPos.copy(b.pos); ai.stuckT = 0; }
  if (ai.detour > 0) { ai.detour -= dt; move.set(-move.z * ai.detourDir + move.x * 0.2, 0, move.x * ai.detourDir + move.z * 0.2); if (ai.lootTarget && ai.detour <= 0 && Math.random() < 0.4) ai.lootTarget.taken === false && (ai.skipLoot = ai.lootTarget, ai.lootTarget = null); }
  if (b.healing > 0) speed *= 0.4;
  if (b.crouch) speed = 2.4;
  const ml = move.length(); if (ml > 1) move.divideScalar(ml);
  b.vel.x = lerp(b.vel.x, move.x * speed, Math.min(1, dt * 10)); b.vel.z = lerp(b.vel.z, move.z * speed, Math.min(1, dt * 10));
  b.pos.x += b.vel.x * dt; b.pos.z += b.vel.z * dt; b.pos.y = 0;
  collide(b.pos, 0.35);
  const hs = Math.hypot(b.vel.x, b.vel.z); b.speedN = hs / 5.4;
  if (face == null && hs > 0.5) face = Math.atan2(b.vel.x, b.vel.z);
  if (face != null) b.yaw += clamp(angDiff(b.yaw, face), -6 * dt, 6 * dt);
  const fwdDot = hs > 0.1 ? (b.vel.x * Math.sin(b.yaw) + b.vel.z * Math.cos(b.yaw)) / hs : 1;
  b.moveBack = fwdDot < -0.3;
  b.ph += hs * dt * 1.55 * (b.moveBack ? -1 : 1);
  zoneDamage(b, dt);
}
const angDiff = (a, b) => { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };

// ---------------- common fighter timers ----------------
function updateTimers(f, dt) {
  f.cool -= dt; f.kick = Math.max(0, f.kick - dt * 8); f.punch = Math.max(0, f.punch - dt * 4);
  if (f.reloading > 0) { f.reloading -= dt; if (f.reloading <= 0) { f.reloading = 0; finishReload(f); } }
  if (f.healing > 0) { f.healing -= dt; if (f.healing <= 0) { f.healing = 0; if (f.meds > 0) { f.meds--; f.hp = Math.min(100, f.hp + 45); if (f.isPlayer) toast('+45 de vida'); } } }
  if (f.chute) { f.chute.position.copy(f.pos); f.chute.rotation.y = f.yaw; const s = Math.min(1, f.chute.scale.x + dt * 2.5); f.chute.scale.setScalar(s); }
}
function poseFighter(f, dt) {
  const r = f.m.root;
  r.position.copy(f.pos); r.rotation.y = f.yaw;
  f.setGunModel();
  const mode = !f.alive ? 'dead' : f.state === 'fall' ? 'fall' : f.state === 'chute' ? 'chute' : 'ground';
  if (!f.alive) f.deadT += dt;
  animateHumanoid(f.m, { mode, speed: f.speedN, ph: f.ph, armed: !!f.inst && mode === 'ground', pistol: f.inst && W[f.inst.id].pistol, pitch: f.pitch, crouch: f.crouch, air: !f.grounded, dt, t: G.t, kick: f.kick, punch: f.punch, dive: f.dive, back: f.moveBack });
  if (f.gunMesh) f.gunMesh.visible = mode === 'ground' || mode === 'dead' ? mode === 'ground' : false;
  if (f.gunMesh && f.healing > 0) f.gunMesh.visible = false;
  // remove corpse after a while
  if (!f.alive && f.deadT > 25) r.visible = false;
}

// ---------------- camera ----------------
const _camT = new V3(), _camP = new V3();
function updateCamera(dt) {
  const p = G.player;
  if (G.phase === 'menu') {
    const a = G.t * 0.04; camera.position.set(Math.cos(a) * 160, 70, Math.sin(a) * 160); camera.lookAt(0, 5, 0);
    camera.fov = 60; camera.updateProjectionMatrix(); return;
  }
  if (!p) return;
  let fov = 72;
  if (p.state === 'plane') {
    const pp = planePos(_camT);
    const fwd = new V3(Math.sin(p.yaw) * Math.cos(p.pitch), Math.sin(p.pitch), Math.cos(p.yaw) * Math.cos(p.pitch));
    _camP.copy(pp).addScaledVector(fwd, -48).add(new V3(0, 10, 0));
    camera.position.lerp(_camP, Math.min(1, dt * 6)); camera.lookAt(pp);
  } else {
    let dist = 3.1, h = 1.6, side = 0.55;
    if (p.state === 'fall') { dist = 7; h = 2; side = 0; fov = 78; }
    else if (p.state === 'chute') { dist = 9; h = 3.5; side = 0; }
    else if (!p.alive) { dist = 6; h = 2.5; side = 0; }
    else if (p.crouch) h = 1.15;
    if (p.aiming && p.state === 'ground' && p.alive) { dist = 1.4; side = 0.5; fov = p.weapon.scope ? 18 : 48; }
    const cp = Math.cos(p.pitch), fwd = new V3(Math.sin(p.yaw) * cp, Math.sin(p.pitch), Math.cos(p.yaw) * cp);
    const right = new V3(-Math.cos(p.yaw), 0, Math.sin(p.yaw));
    const pivot = _camT.copy(p.pos).add(new V3(0, h, 0)).addScaledVector(right, side);
    // camera collision
    const back = fwd.clone().negate();
    let d = dist;
    if (p.state === 'ground') { const r = rayWorld(pivot, back, dist + 0.3); d = Math.max(0.5, Math.min(dist, r.t - 0.25)); }
    camState.dist = lerp(camState.dist, d, Math.min(1, dt * (d < camState.dist ? 30 : 6)));
    _camP.copy(pivot).addScaledVector(back, camState.dist);
    if (_camP.y < 0.25) _camP.y = 0.25;
    camera.position.copy(_camP);
    camera.lookAt(pivot.x + fwd.x * 20, pivot.y + fwd.y * 20, pivot.z + fwd.z * 20);
  }
  camState.fov = lerp(camState.fov, fov, Math.min(1, dt * 12));
  if (Math.abs(camera.fov - camState.fov) > 0.05) { camera.fov = camState.fov; camera.updateProjectionMatrix(); }
  // shadow follows camera target
  const c = p.state === 'plane' ? planePos(_q) : p.pos;
  sun.target.position.set(c.x, 0, c.z); sun.position.copy(sun.target.position).add(SUN_OFF);
}

// ---------------- HUD ----------------
let msgTimer = 0;
function announce(t, sub) { const el = $('center-msg'); el.innerHTML = t + (sub ? `<small>${sub}</small>` : ''); el.classList.add('show'); clearTimeout(msgTimer); msgTimer = setTimeout(() => el.classList.remove('show'), 2600); }
let toastT = 0; function toast(t) { const el = $('location'); el.style.fontSize = '16px'; el.textContent = t; el.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), 1100); }
function showLocation(n) { const el = $('location'); el.style.fontSize = ''; el.textContent = n.toUpperCase(); el.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), 3000); }
function addFeed(a, w, v, me) { const d = document.createElement('div'); if (me) d.className = 'me'; d.innerHTML = `${esc(a)}<span class="w">[${esc(w)}]</span>${esc(v)}`; const kf = $('killfeed'); kf.prepend(d); while (kf.children.length > 5) kf.lastChild.remove(); setTimeout(() => d.remove(), 5000); }
const esc = s => String(s).replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]));
function hitMarker(head) { const h = $('hitmarker'); h.className = head ? 'head' : ''; h.style.opacity = 1; h.style.transition = 'none'; requestAnimationFrame(() => { h.style.transition = 'opacity .25s'; h.style.opacity = 0; }); }
function flashDamage(a = 1) { const e = $('dmgflash'); e.style.transition = 'none'; e.style.opacity = a; requestAnimationFrame(() => { e.style.transition = 'opacity .5s'; e.style.opacity = 0; }); }
function dmgDir(from) {
  const p = G.player; const ang = Math.atan2(from.x - p.pos.x, from.z - p.pos.z) - p.yaw;
  const i = document.createElement('i'); const r = 90; i.style.transform = `rotate(${-ang * 180 / Math.PI}deg) translateY(-${r}px)`; $('dmgdirs').append(i); setTimeout(() => i.remove(), 1000);
}
function dmgNumber(at, n, head) {
  const v = at.clone().project(camera); if (v.z > 1) return;
  const d = document.createElement('div'); d.className = 'dmgnum' + (head ? ' head' : ''); d.textContent = n;
  d.style.left = ((v.x + 1) / 2 * innerWidth + rand(-14, 14)) + 'px'; d.style.top = ((1 - v.y) / 2 * innerHeight) + 'px';
  $('hud').append(d); setTimeout(() => d.remove(), 800);
}
const compassStrip = $('compassStrip');
(() => { const dirs = ['N', '15', '30', 'NE', '60', '75', 'L', '105', '120', 'SE', '150', '165', 'S', '195', '210', 'SO', '240', '255', 'O', '285', '300', 'NO', '330', '345']; let h = ''; for (let k = 0; k < 3; k++) for (const d of dirs) h += `<span style="${d.length < 3 ? 'color:#ffb02e' : 'color:#ddd;font-size:11px'}">${d}</span>`; compassStrip.innerHTML = h; })();
let hudT = 0;
function updateHUD(dt) {
  const p = G.player; if (!p) return;
  hudT -= dt;
  // compass every frame (cheap). heading: yaw 0 faces +z. Define north = -z.
  let hdg = ((Math.PI - p.yaw) * 180 / Math.PI) % 360; if (hdg < 0) hdg += 360;
  const W0 = Math.min(320, innerWidth * 0.4);
  compassStrip.style.transform = `translateX(${W0 / 2 - (24 * 40 + hdg / 15 * 40 + 20)}px)`;
  if (hudT > 0) return; hudT = 0.1;
  $('alive').textContent = G.alive; $('kills').textContent = p.kills;
  const z = G.zone; const tt = Math.max(0, Math.ceil(z.timer));
  $('zonelbl').textContent = !ZONE_PHASES[z.i] ? 'ZONA FINAL' : z.state === 'wait' ? 'ZONA FECHA EM' : 'FECHANDO';
  $('zonetime').textContent = ZONE_PHASES[z.i] ? `${Math.floor(tt / 60)}:${String(tt % 60).padStart(2, '0')}` : '--';
  $('hpbar').style.width = Math.max(0, p.hp) + '%'; $('hptxt').textContent = Math.max(0, Math.ceil(p.hp));
  $('hpbar').style.background = p.hp < 30 ? 'linear-gradient(90deg,#c93030,#ff6060)' : '';
  $('armorbar').style.width = p.armor + '%';
  $('medcount').textContent = p.meds;
  document.querySelectorAll('.slot').forEach((el, i) => {
    const s = p.slots[i]; el.classList.toggle('act', i === p.cur && !!s);
    el.querySelector('.sname').innerHTML = s ? `<span class="t${W[s.id].tier}">${W[s.id].name}</span>` : (i === p.cur ? 'PUNHOS' : 'VAZIO');
    el.querySelector('.sammo').textContent = s ? `${s.mag} / ${p.ammo[W[s.id].type]}` : '';
  });
  const pk = $('pickup');
  if (nearLoot && p.state === 'ground' && p.alive) { pk.classList.remove('hidden'); $('pickupBtn').textContent = (isTouch ? 'PEGAR ' : '[E] PEGAR ') + nearLoot.label.toUpperCase(); } else pk.classList.add('hidden');
  const cp2 = $('cratePanel');
  if (nearCrate && p.state === 'ground' && p.alive && nearCrate.items.length) {
    const key = nearCrate.items.map(i => i.label).join('|') + p.slots.map(x => x?.id).join();
    if (cp2.dataset.k !== key) {
      cp2.dataset.k = key;
      cp2.innerHTML = `<div class="ctitle">${nearCrate.label.toUpperCase()}</div>` + nearCrate.items.map((it, i) => `<button class="citem t${it.tier}" data-i="${i}"><span class="cdot"></span>${it.label}<b>${it.kind === 'gun' ? (p.slots[0] && p.slots[1] ? 'TROCAR' : 'PEGAR') : 'PEGAR'}</b></button>`).join('');
      cp2._crate = nearCrate;
    }
    cp2.classList.remove('hidden');
  } else { cp2.classList.add('hidden'); cp2.dataset.k = ''; }
  const prog = $('progress');
  if (p.reloading > 0 || p.healing > 0) { prog.style.display = 'flex'; const tot = p.reloading > 0 ? p.weapon.reload : 3; const v = p.reloading > 0 ? p.reloading : p.healing; $('progtxt').textContent = p.reloading > 0 ? 'Recarregando' : 'Usando kit médico'; $('progbar').style.width = (100 - v / tot * 100) + '%'; } else prog.style.display = 'none';
  $('zonetint').style.opacity = outsideZone(p.pos) && p.state === 'ground' ? 1 : 0;
  const air = p.state === 'fall' || p.state === 'chute'; $('altimeter').style.display = air ? 'block' : 'none'; $('alt').textContent = Math.max(0, Math.round(p.pos.y));
  const showCross = p.state === 'ground' && p.alive && !(p.aiming && p.weapon.scope);
  $('crosshair').style.display = showCross ? 'block' : 'none';
  $('scope').style.display = p.state === 'ground' && p.aiming && p.weapon.scope ? 'block' : 'none';
  const sp = (p.weapon.spread || 0.02) * (p.aiming ? 0.45 : 1) * (p.speedN > 0.2 ? 1.7 : 1) * (p.crouch ? 0.7 : 1);
  const gap = 4 + sp * 500 + p.kick * 6;
  const ch = $('crosshair'); ch.children[0].style.top = (-gap - 8) + 'px'; ch.children[1].style.top = gap + 'px'; ch.children[2].style.left = (-gap - 8) + 'px'; ch.children[3].style.left = gap + 'px';
  if (p.state === 'plane') { const left = Math.max(0, Math.ceil(G.planeDur - G.planeT)); $('planeInfo').innerHTML = `No avião: ${G.fighters.filter(f => f.state === 'plane').length} · Pulo automático em ${left}s`; }
  drawMinimap();
}

// ---------------- maps ----------------
let mapBase;
function buildMapBase(groundCanvas, W0) {
  const S = 900, c = TX.mkCanvas(S), g = c.getContext('2d');
  g.fillStyle = '#2f6f8a'; g.fillRect(0, 0, S, S);
  const k = S / (MAP_HALF * 2 + 100);
  const off = (MAP_HALF * 2 + 100) / 2;
  // ground canvas covers W0
  const gx = (-W0 / 2 + off) * k, gs = W0 * k;
  g.drawImage(groundCanvas, gx, gx, gs, gs);
  for (const f of footprints) { g.fillStyle = f.c; g.fillRect((f.x - f.w / 2 + off) * k, (f.z - f.d / 2 + off) * k, Math.max(2, f.w * k), Math.max(2, f.d * k)); }
  mapBase = { c, k, off, S };
}
const mm = $('minimap'), mctx = mm.getContext('2d');
function w2m(x, z, cx, cz, scale, size) { return [(x - cx) * scale + size / 2, (z - cz) * scale + size / 2]; }
function drawMinimap() {
  const p = G.player; const S = mm.width; const range = 130; const scale = S / (range * 2);
  const c = p.state === 'plane' ? planePos(_q) : p.pos;
  mctx.fillStyle = '#2f6f8a'; mctx.fillRect(0, 0, S, S);
  const k = mapBase.k; const sx = (c.x - range + mapBase.off) * k, sz = (c.z - range + mapBase.off) * k;
  mctx.drawImage(mapBase.c, sx, sz, range * 2 * k, range * 2 * k, 0, 0, S, S);
  drawZoneOn(mctx, (x, z) => w2m(x, z, c.x, c.z, scale, S), scale);
  drawDrops(mctx, (x, z) => w2m(x, z, c.x, c.z, scale, S), 5);
  if (p.state === 'plane' || p.state === 'fall') drawPlanePath(mctx, (x, z) => w2m(x, z, c.x, c.z, scale, S));
  drawArrow(mctx, S / 2, S / 2, p.yaw, 9);
}
function drawDrops(ctx, tf, r) {
  for (const C of G.drops) { if (C.taken) continue; const [x, y] = tf(C.pos.x, C.pos.z); ctx.save(); ctx.fillStyle = C.landed ? '#ff4a2a' : 'rgba(255,74,42,' + (0.5 + 0.5 * Math.sin(G.t * 8)) + ')'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5; ctx.fillRect(x - r, y - r, r * 2, r * 2); ctx.strokeRect(x - r, y - r, r * 2, r * 2); ctx.restore(); }
}
function drawZoneOn(ctx, tf, scale) {
  const z = G.zone; if (!z) return;
  ctx.save(); ctx.lineWidth = 2.5;
  let [x, y] = tf(z.cx, z.cz); ctx.strokeStyle = '#4aa8ff'; ctx.beginPath(); ctx.arc(x, y, z.r * scale, 0, 7); ctx.stroke();
  if (ZONE_PHASES[z.i]) { [x, y] = tf(z.tx, z.tz); ctx.strokeStyle = '#ffffff'; ctx.setLineDash([6, 4]); ctx.beginPath(); ctx.arc(x, y, z.tr * scale, 0, 7); ctx.stroke(); }
  ctx.restore();
}
function drawPlanePath(ctx, tf) {
  const P = G.planePath; const [a, b] = tf(P.start.x, P.start.z), [c, d] = tf(P.end.x, P.end.z);
  ctx.save(); ctx.strokeStyle = 'rgba(255,176,46,.9)'; ctx.lineWidth = 2; ctx.setLineDash([8, 6]); ctx.beginPath(); ctx.moveTo(a, b); ctx.lineTo(c, d); ctx.stroke(); ctx.restore();
}
function drawArrow(ctx, x, y, yaw, s) {
  const dx = Math.sin(yaw), dz = Math.cos(yaw);
  ctx.save(); ctx.translate(x, y); ctx.rotate(Math.atan2(dz, dx) - Math.PI / 2);
  ctx.fillStyle = '#ffb02e'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(0, s); ctx.lineTo(-s * 0.7, -s * 0.7); ctx.lineTo(0, -s * 0.3); ctx.lineTo(s * 0.7, -s * 0.7); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
}
function drawBigMap() {
  const c = $('bigmapc'), g = c.getContext('2d'); const S = c.width;
  g.drawImage(mapBase.c, 0, 0, S, S);
  const k = S / (MAP_HALF * 2 + 100), off = (MAP_HALF * 2 + 100) / 2; const tf = (x, z) => [(x + off) * k, (z + off) * k];
  g.font = '600 18px Barlow, sans-serif'; g.textAlign = 'center';
  for (const T of TOWNS) { const [x, y] = tf(T.x, T.z); g.fillStyle = 'rgba(0,0,0,.55)'; const w = g.measureText(T.name).width + 12; g.fillRect(x - w / 2, y - 13, w, 24); g.fillStyle = '#fff'; g.fillText(T.name, x, y + 5); }
  drawZoneOn(g, tf, k); drawDrops(g, tf, 8);
  const p = G.player;
  if (p.state === 'plane' || p.state === 'fall') drawPlanePath(g, tf);
  const pc = p.state === 'plane' ? planePos(_q) : p.pos; const [x, y] = tf(pc.x, pc.z); drawArrow(g, x, y, p.yaw, 12);
}

// ---------------- input wiring ----------------
function bindTouch() {
  const base = $('joyBase'), knob = $('joyKnob');
  let joyId = null, joyC = [0, 0]; const looks = new Map();
  const R0 = 55;
  const setJoy = (x, y) => { let dx = x - joyC[0], dy = y - joyC[1]; const l = Math.hypot(dx, dy); if (l > R0) { dx *= R0 / l; dy *= R0 / l; } knob.style.transform = `translate(${dx}px,${dy}px)`; input.mx = dx / R0; input.my = -dy / R0; };
  const canvas = renderer.domElement;
  canvas.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse') return;
    if (e.clientX < innerWidth * 0.42 && e.clientY > innerHeight * 0.35 && joyId == null) {
      joyId = e.pointerId; const r = base.getBoundingClientRect(); joyC = [r.left + r.width / 2, r.top + r.height / 2];
      if (Math.hypot(e.clientX - joyC[0], e.clientY - joyC[1]) > 90) { base.style.left = (e.clientX - r.width / 2) + 'px'; base.style.bottom = (innerHeight - e.clientY - r.height / 2) + 'px'; joyC = [e.clientX, e.clientY]; }
      setJoy(e.clientX, e.clientY);
    } else looks.set(e.pointerId, [e.clientX, e.clientY]);
  });
  const onMove = e => {
    if (e.pointerId === joyId) { setJoy(e.clientX, e.clientY); return; }
    const l = looks.get(e.pointerId); if (!l) return;
    const s = SENS_T * (G.player?.aiming ? (G.player.weapon.scope ? 0.25 : 0.6) : 1);
    input.lookDX += (e.clientX - l[0]) * s; input.lookDY += (e.clientY - l[1]) * s; l[0] = e.clientX; l[1] = e.clientY;
  };
  const onUp = e => {
    if (e.pointerId === joyId) { joyId = null; input.mx = input.my = 0; knob.style.transform = ''; base.style.left = ''; base.style.bottom = ''; }
    looks.delete(e.pointerId);
  };
  addEventListener('pointermove', onMove); addEventListener('pointerup', onUp); addEventListener('pointercancel', onUp);
  const hold = (id, on, off) => { const el = $(id); el.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); A.initAudio(); on(e); el.classList.add('on'); }); const up = e => { off && off(e); el.classList.remove('on'); }; el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('pointerleave', up); };
  // fire button also lets you drag to aim
  for (const id of ['bFire', 'bFireL']) {
    const el = $(id);
    el.addEventListener('pointerdown', e => { e.preventDefault(); input.fire = true; looks.set(e.pointerId, [e.clientX, e.clientY]); el.classList.add('on'); el.setPointerCapture?.(e.pointerId); });
    const up = e => { input.fire = false; looks.delete(e.pointerId); el.classList.remove('on'); };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    el.addEventListener('pointermove', onMove);
  }
  hold('bAim', () => { input.aim = !input.aim; $('bAim').classList.toggle('on', input.aim); }, () => $('bAim').classList.toggle('on', input.aim));
  hold('bJump', () => { input.jump = true; });
  hold('bCrouch', () => { input.crouch = !input.crouch; }, () => $('bCrouch').classList.toggle('on', input.crouch));
  hold('bReload', () => G.player && startReload(G.player));
}
function bindCommon() {
  const tap = (id, fn) => $(id).addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); A.initAudio(); fn(); });
  tap('jumpPlane', () => G.player.state === 'plane' && jumpOut(G.player));
  tap('openChute', () => openChute(G.player));
  $('cratePanel').addEventListener('pointerdown', e => { e.stopPropagation(); const b = e.target.closest('.citem'); const C = $('cratePanel')._crate; if (!b || !C) return; const it = C.items[+b.dataset.i]; if (!it) return; if (it.kind === 'armor') G.player.armor = Math.min(G.player.armor, 0); if (!takeFromCrate(G.player, C, it)) toast('Inventário cheio'); $('cratePanel').dataset.k = ''; hudT = 0; });
  tap('pickupBtn', () => { if (nearLoot) { takeLoot(G.player, nearLoot); nearLoot = null; } });
  tap('bHeal', () => heal());
  document.querySelectorAll('.slot').forEach(el => el.addEventListener('pointerdown', e => { e.stopPropagation(); switchSlot(+el.dataset.slot); }));
  $('minimap').addEventListener('pointerdown', e => { e.stopPropagation(); toggleMap(); });
  $('bigmap').addEventListener('pointerdown', () => toggleMap());
  addEventListener('keydown', e => {
    input.keys[e.code] = true; A.initAudio();
    if (G.phase !== 'play') return;
    const p = G.player;
    if (e.code === 'KeyF') { if (p.state === 'plane') jumpOut(p); else openChute(p); }
    if (e.code === 'KeyR') startReload(p);
    if (e.code === 'KeyC') input.crouch = !input.crouch;
    if (e.code === 'KeyH') heal();
    if (e.code === 'Digit1') switchSlot(0); if (e.code === 'Digit2') switchSlot(1);
    if (e.code === 'KeyM') toggleMap();
    if (e.code === 'Space') e.preventDefault();
  });
  addEventListener('keyup', e => { input.keys[e.code] = false; });
  const cv = renderer.domElement;
  cv.addEventListener('contextmenu', e => e.preventDefault());
  cv.addEventListener('mousedown', e => {
    A.initAudio();
    if (G.phase !== 'play') return;
    if (e.button === 0) input.fire = true; if (e.button === 2) input.aim = true;
  });
  addEventListener('mouseup', e => { if (e.button === 0) input.fire = false; if (e.button === 2) input.aim = false; });
  addEventListener('mousemove', e => {
    if (G.phase !== 'play' || isTouchEvt(e)) return;
    if (e.buttons) {
      const s = SENS_M * (G.player?.aiming ? (G.player.weapon.scope ? 0.3 : 0.6) : 1);
      input.lookDX += e.movementX * s; input.lookDY += e.movementY * s;
    }
  });
}
const isTouchEvt = e => e.pointerType && e.pointerType !== 'mouse' || (e.sourceCapabilities && e.sourceCapabilities.firesTouchEvents);
function switchSlot(i) { const p = G.player; if (!p) return; if (p.cur === i) return; p.cur = i; p.reloading = 0; input.aim = false; $('bAim').classList.remove('on'); }
function heal() { const p = G.player; if (p && p.meds > 0 && p.hp < 100 && p.healing <= 0 && p.state === 'ground') { p.healing = 3; p.reloading = 0; } }
function toggleMap() { const bm = $('bigmap'); if (bm.classList.contains('hidden')) { drawBigMap(); bm.classList.remove('hidden'); } else bm.classList.add('hidden'); }

// ---------------- menu / flow ----------------
function buildMenu() {
  const wrap = $('chars');
  LOOKS.forEach((L, i) => {
    const b = document.createElement('button'); b.className = 'char' + (i === 0 ? ' sel' : '');
    b.innerHTML = `<div class="sw" style="background:linear-gradient(90deg,#${L.shirt.toString(16).padStart(6, '0')},#${L.vest.toString(16).padStart(6, '0')})"></div><b>${L.name}</b><small>${L.desc}</small>`;
    b.onclick = () => { G.look = i; wrap.querySelectorAll('.char').forEach(x => x.classList.remove('sel')); b.classList.add('sel'); A.initAudio(); };
    wrap.append(b);
  });
  $('howto').innerHTML = isTouch
    ? 'Use o celular deitado. Joystick à esquerda para andar, arraste à direita para mirar, segure ATIRAR e arraste para acompanhar o alvo. Toque no minimapa para abrir o mapa.'
    : 'WASD para andar, mouse para mirar (clique na tela para travar o cursor), clique para atirar, botão direito para mirar, F para pular do avião e abrir o paraquedas, E para pegar armas, M para o mapa.';
  $('play').onclick = () => { A.initAudio(); startGame(); };
  $('again').onclick = () => location.reload();
}
function startGame() {
  $('menu').classList.add('hidden'); $('hud').classList.remove('hidden');
  const player = new Fighter(true, LOOKS[G.look], 'Você (' + LOOKS[G.look].name + ')');
  G.player = player; G.fighters.push(player);
  const names = [...BOT_NAMES].sort(() => Math.random() - 0.5);
  for (let i = 0; i < 19; i++) G.fighters.push(new Fighter(false, randomLook(), names[i]));
  G.alive = G.fighters.length;
  setupMatch();
  player.yaw = G.planePath.yaw + Math.PI * 0.15; player.pitch = -0.25;
  $('jumpPlane').classList.remove('hidden'); $('planeInfo').classList.remove('hidden');
  A.setEngine(0.18); A.setMusic(0.03);
  G.phase = 'play'; G.matchT = 0; zoneWall.visible = true;
  announce('BEM-VINDO À ILHA DE FERRO', 'Escolha onde pular pelo mapa');
}
function endGame(win) {
  if (G.phase === 'end') return;
  G.phase = 'end'; const p = G.player;
  $('end').classList.remove('hidden'); $('end').classList.toggle('win', win);
  $('endKicker').textContent = win ? 'PARTIDA VENCIDA' : 'FIM DE JOGO';
  $('endTitle').textContent = win ? 'ÚLTIMO DE PÉ' : 'ELIMINADO';
  $('endPlace').textContent = '#' + (win ? 1 : G.alive + 1);
  $('endKills').textContent = p.kills;
  const s = Math.floor(G.matchT); $('endTime').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  A.setEngine(0); A.setWind(0); A.setMusic(0.06);
  input.fire = false;
}

// ---------------- main loop ----------------
let cullT = 0;
function update(dt) {
  G.t += dt;
  if (G.phase === 'play' || G.phase === 'end') {
    G.matchT += G.phase === 'play' ? dt : 0;
    if (G.planeT < G.planeDur + 5) {
      G.planeT += dt; planePos(planeMesh.position); planeMesh.position.y += Math.sin(G.t) * 0.6; planeMesh.rotation.z = Math.sin(G.t * 0.7) * 0.03;
      for (const pr of planeMesh.userData.props) pr.rotation.z += dt * 40;
      if (G.planeT > G.planeDur + 4) planeMesh.visible = false;
      if (G.planeT >= G.planeDur && G.player.state !== 'plane') A.setEngine(0);
    }
    updateZone(dt); updateDrops(dt);
    if (G.phase === 'play') updatePlayer(dt);
    for (const f of G.fighters) { if (!f.isPlayer) updateBot(f, dt); updateTimers(f, dt); }
    // fall damage free; ensure bots didn't overlap
  }
  for (let i = G.tracers.length - 1; i >= 0; i--) { const t = G.tracers[i]; t.life -= dt; t.o.material.opacity = Math.max(0, t.life / 0.07); if (t.life <= 0) { scene.remove(t.o); t.o.geometry.dispose(); t.o.material.dispose(); G.tracers.splice(i, 1); } }
  for (let i = G.particles.length - 1; i >= 0; i--) { const q = G.particles[i]; q.life -= dt; q.o.position.addScaledVector(q.vel, dt); q.o.scale.setScalar(q.size * (1 + q.grow * (1 - q.life / q.max))); q.o.material.opacity = Math.max(0, q.life / q.max); if (q.life <= 0) { scene.remove(q.o); q.o.material.dispose(); G.particles.splice(i, 1); } }
  // loot spin & culling
  cullT -= dt;
  const cp = camera.position;
  if (cullT <= 0) {
    cullT = 0.4;
    for (const L of G.loot) if (!L.taken) L.g.visible = L.drop || Math.hypot(L.pos.x - cp.x, L.pos.z - cp.z) < (L.kind === 'crate' ? 160 : 95);
    for (const f of G.fighters) if (f.state !== 'plane' && (f.alive || f.deadT < 25)) f.m.root.visible = f.pos.distanceTo(cp) < 320;
  }
  for (const L of G.loot) if (L.g.visible && !L.taken && L.kind !== 'crate') { L.inner.rotation.y += dt * 1.2; L.inner.position.y = 0.45 + Math.sin(G.t * 2 + L.pos.x) * 0.06; }
  for (const f of G.fighters) if (f.m.root.visible) poseFighter(f, dt);
  updateCamera(dt);
  if (grassUpd && G.player && G.player.pos.y < 60) grassUpd(G.player.pos.x, G.player.pos.z);
  if (G.phase === 'play') updateHUD(dt);
}
const clock = new THREE.Clock();
let fpsF = 0, fpsT = 0, fps = 0; const dbg = $('debug');
function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(clock.getDelta(), 0.05);
  if (!window.__manual) update(dt);
  renderer.render(scene, camera);
  fpsF++; fpsT += dt; if (fpsT > 1) { fps = fpsF / fpsT; fpsF = 0; fpsT = 0; autoQuality(fps); dbg.textContent = `FPS ${fps.toFixed(0)} · draw ${renderer.info.render.calls} · tri ${(renderer.info.render.triangles / 1000).toFixed(0)}k`; }
}
let lowFpsN = 0, downgraded = 0;
function autoQuality(f) {
  if (G.phase !== 'play' || window.__manual || downgraded >= 2) return;
  lowFpsN = f < 24 ? lowFpsN + 1 : 0;
  if (lowFpsN < 5) return; lowFpsN = 0; downgraded++;
  if (downgraded === 1) { renderer.setPixelRatio(Math.min(renderer.getPixelRatio(), 1)); if (grassUpd) grassUpd.limit(0.4); }
  else { renderer.setPixelRatio(0.8); renderer.shadowMap.type = THREE.BasicShadowMap; sun.shadow.mapSize.set(512, 512); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } if (grassUpd) grassUpd.limit(0); }
  renderer.setSize(innerWidth, innerHeight); toast('Gráficos ajustados para rodar melhor');
}
window.advanceTime = (ms) => { window.__manual = true; const n = Math.max(1, Math.round(ms / (1000 / 60))); for (let i = 0; i < n; i++) update(1 / 60); renderer.render(scene, camera); };
window.render_game_to_text = () => {
  const p = G.player; const near = p ? G.fighters.filter(f => f !== p && f.alive && f.state === 'ground' && f.pos.distanceTo(p.pos) < 60).map(f => ({ n: f.name, x: +f.pos.x.toFixed(1), z: +f.pos.z.toFixed(1), hp: Math.round(f.hp) })) : [];
  return JSON.stringify({ coords: 'x east, z south, y up (m)', phase: G.phase, alive: G.alive, player: p && { state: p.state, x: +p.pos.x.toFixed(1), y: +p.pos.y.toFixed(1), z: +p.pos.z.toFixed(1), yaw: +p.yaw.toFixed(2), hp: Math.round(p.hp), armor: Math.round(p.armor), kills: p.kills, weapon: p.weapon.id, mag: p.inst?.mag, ammo: p.ammo, meds: p.meds }, zone: G.zone && { cx: Math.round(G.zone.cx), cz: Math.round(G.zone.cz), r: Math.round(G.zone.r), state: G.zone.state, t: Math.round(G.zone.timer) }, nearbyEnemies: near, nearLoot: nearLoot?.label, planeT: +G.planeT.toFixed(1) });
};
window.__input = input;
window.__dbg = { jumpOut: () => jumpOut(G.player), give: (id) => { const p = G.player; p.slots[0] = { id, mag: W[id].mag }; p.cur = 0; p.ammo[W[id].type] += 90; }, tp: (x, z) => { G.player.pos.set(x, 0, z); }, drop: () => { spawnSupplyDrop(); const C = G.drops[G.drops.length - 1]; C.g.position.set(G.player.pos.x + 4, 20, G.player.pos.z + 3); }, killNear: () => { const p = G.player; const b = G.fighters.find(f => f !== p && f.alive); b.state = 'ground'; b.pos.set(p.pos.x + 2.5, 0, p.pos.z - 2); if (!b.slots[0]) b.slots[0] = { id: 'fuzil', mag: 30 }; b.ammo.pesada = 60; b.meds = 2; kill(b, p, 'fuzil', false); }, crate: () => nearCrate && nearCrate.items.map(i => i.label) };

// ---------------- boot ----------------
(async function boot() {
  setLoad(5, 'Carregando texturas realistas…'); TX.setAniso(Math.min(Q.aniso, renderer.capabilities.getMaxAnisotropy()));
  let nTex = 0; await TX.loadPhotos({ dir: Q.tex, normals: Q.normals }, () => { nTex++; setLoad(5 + nTex * 1.4, 'Carregando texturas realistas…'); });
  setLoad(33, 'Gerando materiais…'); await nextFrame();
  buildMaterials(renderer);
  setLoad(35, 'Construindo cidades e ruínas…'); await nextFrame();
  const ground = buildWorld(scene);
  setLoad(70, 'Espalhando armas e suprimentos…'); await nextFrame();
  planeMesh = makePlane(M); planeMesh.visible = false; scene.add(planeMesh);
  spawnLoot();
  buildMapBase(ground.canvas, ground.W); grassUpd = makeGrass(scene, ground.canvas, ground.W, Q.grassN, Q.grassR);
  setLoad(90, 'Preparando o avião…'); await nextFrame();
  initZone(); zoneWall.visible = true;
  buildMenu(); bindTouch(); bindCommon();
  document.querySelectorAll('#quality button').forEach(b => { b.classList.toggle('on', b.dataset.q === QUALITY); b.onclick = () => { if (b.dataset.q === QUALITY) return; const u = new URL(location.href); u.searchParams.set('q', b.dataset.q); location.replace(u.toString()); }; });
  renderer.compile(scene, camera);
  setLoad(100); await nextFrame();
  $('loading').classList.add('hidden'); $('menu').classList.remove('hidden');
  G.phase = 'menu'; zoneWall.visible = false;
  frame();
})().catch(e => { $('ldtxt').textContent = 'Erro: ' + e.message; console.error(e); });
