import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as TX from './textures.js';

// ---------- seeded RNG for the map ----------
let seed = 20261219;
function rnd() { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
const R = (a, b) => a + rnd() * (b - a);
const RI = (a, b) => Math.floor(R(a, b + 1));
const pick = arr => arr[Math.floor(rnd() * arr.length)];

export const MAP_HALF = 500;
export const colliders = [];
export const lootSpots = [];
export const footprints = []; // for minimap {x,z,w,d,c}
export const TOWNS = [
  { name: 'Ruínas do Centro', x: 0, z: 0, r: 80, type: 'ruins' },
  { name: 'Vila Poeira', x: -250, z: -200, r: 75, type: 'village' },
  { name: 'Porto Ferrugem', x: 300, z: 290, r: 85, type: 'port' },
  { name: 'Usina Velha', x: 290, z: -250, r: 80, type: 'factory' },
  { name: 'Fazenda Sol', x: -300, z: 250, r: 80, type: 'farm' },
  { name: 'Base Serra', x: 20, z: 360, r: 75, type: 'military' },
  { name: 'Mirante', x: -390, z: -10, r: 55, type: 'village' },
  { name: 'Bairro Novo', x: 200, z: 40, r: 65, type: 'suburb' },
  { name: 'Estação Leste', x: 60, z: -330, r: 55, type: 'ruins' },
];
const ROADS = [[0, 1], [0, 7], [7, 2], [7, 3], [0, 4], [0, 5], [1, 6], [6, 4], [3, 8], [8, 1], [5, 2], [5, 4]];

// ---------- collider grid ----------
const CELL = 10; const grid = new Map(); let stamp = 1;
function gkey(ix, iz) { return ix * 100003 + iz; }
function addCol(minX, maxX, minY, maxY, minZ, maxZ) {
  const c = { minX, maxX, minY, maxY, minZ, maxZ, s: 0 };
  colliders.push(c);
  for (let ix = Math.floor(minX / CELL); ix <= Math.floor(maxX / CELL); ix++)
    for (let iz = Math.floor(minZ / CELL); iz <= Math.floor(maxZ / CELL); iz++) {
      const k = gkey(ix, iz); let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(c);
    }
}
export function queryCols(minX, maxX, minZ, maxZ, out) {
  out.length = 0; stamp++;
  for (let ix = Math.floor(minX / CELL); ix <= Math.floor(maxX / CELL); ix++)
    for (let iz = Math.floor(minZ / CELL); iz <= Math.floor(maxZ / CELL); iz++) {
      const a = grid.get(gkey(ix, iz)); if (!a) continue;
      for (const c of a) if (c.s !== stamp) { c.s = stamp; out.push(c); }
    }
  return out;
}

// ---------- geometry buckets ----------
const buckets = new Map();
function addStatic(mat, geo) { let b = buckets.get(mat); if (!b) buckets.set(mat, b = []); b.push(geo); }
function boxGeo(w, h, d, ts = 2) {
  const g = new THREE.BoxGeometry(w, h, d); const uv = g.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let i = 0; i < 4; i++) { const k = f * 4 + i; uv.setXY(k, uv.getX(k) * dims[f][0] / ts, uv.getY(k) * dims[f][1] / ts); }
  return g;
}
function box(mat, cx, y0, cz, w, h, d, o = {}) {
  const g = boxGeo(w, h, d, o.ts || 2.5);
  if (o.rx) g.rotateX(o.rx); if (o.rz) g.rotateZ(o.rz); if (o.ry) g.rotateY(o.ry);
  g.translate(cx, y0 + h / 2, cz); addStatic(mat, g);
  if (o.col !== false && !o.rx && !o.rz && !o.ry) addCol(cx - w / 2, cx + w / 2, y0, y0 + h, cz - d / 2, cz + d / 2);
  else if (o.col === 'approx') { const r = Math.max(w, d) / 2 * 0.8; addCol(cx - r, cx + r, y0, y0 + h, cz - r, cz + r); }
}
function cyl(mat, cx, y0, cz, r, h, o = {}) {
  const g = new THREE.CylinderGeometry(o.rt ?? r, r, h, o.seg || 10, 1, false);
  if (o.rx) g.rotateX(o.rx); if (o.rz) g.rotateZ(o.rz); if (o.ry) g.rotateY(o.ry);
  g.translate(cx, y0 + h / 2, cz); addStatic(mat, g);
  if (o.col) addCol(cx - r, cx + r, y0, y0 + h, cz - r, cz + r);
}
// axis-aligned wall with openings. axis 'x' -> from x=a..b at z=c ; 'z' -> z=a..b at x=c
function wall(mat, axis, a, b, c, h, t, openings = [], y0 = 0) {
  openings.sort((p, q) => p.c - q.c);
  const seg = (s, e, yb, hh) => {
    if (e - s < 0.05 || hh < 0.05) return;
    const L = e - s, m = (s + e) / 2;
    if (axis === 'x') box(mat, m, yb, c, L, hh, t); else box(mat, c, yb, m, t, hh, L);
  };
  let cur = a;
  for (const o of openings) {
    const s = o.c - o.w / 2, e = o.c + o.w / 2;
    seg(cur, s, y0, h);
    if (o.y0 > 0) seg(s, e, y0, o.y0);
    if (o.y1 < h) seg(s, e, y0 + o.y1, h - o.y1);
    cur = e;
  }
  seg(cur, b, y0, h);
}

// ---------- materials ----------
export const M = {};
export function buildMaterials(renderer) {
  // anisotropy is set by main.js according to the quality level
  const brick = TX.texBrick(), plaster = TX.texPlaster(), concrete = TX.texConcrete(), wood = TX.texWood(),
    roof = TX.texRoof(), metal = TX.texMetal(), sand = TX.texSandbag(), tile = TX.texTile(), planeT = TX.texPlane();
  const S = (o) => new THREE.MeshStandardMaterial(o);
  const P = (name, fb, o = {}) => { const ph = TX.PH[name]; if (ph && ph.map) { const m = S({ ...o, map: ph.map, normalMap: ph.normal || null, normalScale: new THREE.Vector2(o.ns ?? 1, o.ns ?? 1) }); delete m.ns; return m; } return S({ ...o, map: fb }); };
  M.brick = P('red_brick_03', brick, { roughness: 0.92 });
  M.plasterW = P('painted_plaster_wall', plaster, { color: 0xf3efe6, roughness: 0.95 });
  M.plasterY = P('painted_plaster_wall', plaster, { color: 0xf0d08a, roughness: 0.95 });
  M.plasterB = P('painted_plaster_wall', plaster, { color: 0x9fc3d6, roughness: 0.95 });
  M.plasterP = P('painted_plaster_wall', plaster, { color: 0xe8b09e, roughness: 0.95 });
  M.plasterG = P('painted_plaster_wall', plaster, { color: 0xb9d09c, roughness: 0.95 });
  M.concrete = P('concrete_wall_008', concrete, { roughness: 0.95 });
  M.concreteDark = P('concrete_wall_008', concrete, { color: 0x8a8580, roughness: 0.95 });
  M.wood = P('brown_planks_09', wood, { roughness: 0.85 });
  M.woodRed = P('brown_planks_09', wood, { color: 0xd06a5a, roughness: 0.85 });
  M.roof = P('clay_roof_tiles_02', roof, { roughness: 0.8 });
  M.metal = P('corrugated_iron', metal, { roughness: 0.6, metalness: 0.25 });
  M.metalRed = P('corrugated_iron', metal, { color: 0xc0503a, roughness: 0.6, metalness: 0.25 });
  M.metalBlue = P('corrugated_iron', metal, { color: 0x4a7fb0, roughness: 0.6, metalness: 0.25 });
  M.metalGreen = P('corrugated_iron', metal, { color: 0x5f8a58, roughness: 0.6, metalness: 0.25 });
  M.metalOrange = P('corrugated_iron', metal, { color: 0xe09a42, roughness: 0.6, metalness: 0.25 });
  M.burnt = P('corrugated_iron', metal, { color: 0x3b3430, roughness: 0.9, metalness: 0.3 });
  M.rebar = S({ color: 0x4a3426, roughness: 0.7, metalness: 0.6 });
  M.sand = S({ map: sand, roughness: 1 });
  M.tile = P('floor_tiles_02', tile, { roughness: 0.6 });
  M.glass = S({ color: 0x2b3c48, roughness: 0.1, metalness: 0.8 });
  M.trunk = P('bark_brown_02', wood, { roughness: 1 });
  M.leaf = S({ color: 0xffffff, roughness: 0.9, flatShading: true });
  M.rock = P('dry_ground_rocks', concrete, { color: 0xb0aaa0, roughness: 1 });
  M.hay = S({ color: 0xd8b85a, roughness: 1, map: TX.texFabric() });
  M.tire = S({ color: 0x1b1b1b, roughness: 0.9 });
  M.plane = S({ map: planeT, roughness: 0.55, metalness: 0.4 });
  M.planeDark = S({ color: 0x2a2f2a, roughness: 0.6, metalness: 0.5 });
  M.tent = S({ map: TX.texCamo([[85, 96, 62], [60, 70, 45], [120, 112, 80]]), roughness: 1, side: THREE.DoubleSide });
  return M;
}

// ---------- building types ----------
const plasters = () => pick([M.plasterW, M.plasterY, M.plasterB, M.plasterP, M.plasterG, M.brick]);

function house(x, z, w, d, door, o = {}) {
  const h = o.h || 3, t = 0.25, wm = o.mat || plasters();
  box(M.wood, x, -0.05, z, w - 0.1, 0.15, d - 0.1, { col: false });
  const x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2;
  const doorO = (c) => ({ c, w: 1.5, y0: 0, y1: 2.3 });
  const win = (c) => ({ c, w: 1.3, y0: 1.0, y1: 2.15 });
  const ops = [[], [], [], []]; // 0:z0 side (x-axis wall),1:z1,2:x0 (z-axis wall),3:x1
  ops[door].push(doorO(door < 2 ? x + R(-w / 4, w / 4) : z + R(-d / 4, d / 4)));
  for (let s = 0; s < 4; s++) {
    const len = s < 2 ? w : d; const base = s < 2 ? x : z;
    if (s !== door && len > 4) ops[s].push(win(base + R(-len / 5, len / 5)));
    if (len > 8) ops[s].push(win(base + (ops[s].length && ops[s][0].c > base ? -len / 3 : len / 3)));
  }
  wall(wm, 'x', x0, x1, z0 + t / 2, h, t, ops[0]);
  wall(wm, 'x', x0, x1, z1 - t / 2, h, t, ops[1]);
  wall(wm, 'z', z0 + t, z1 - t, x0 + t / 2, h, t, ops[2]);
  wall(wm, 'z', z0 + t, z1 - t, x1 - t / 2, h, t, ops[3]);
  // roof
  if (o.flat) {
    box(M.concrete, x, h, z, w + 0.3, 0.25, d + 0.3, { col: false });
    box(wm, x, h + 0.25, z0 - 0.0, w + 0.3, 0.5, 0.2, { col: false }); box(wm, x, h + 0.25, z1, w + 0.3, 0.5, 0.2, { col: false });
    box(wm, x0, h + 0.25, z, 0.2, 0.5, d + 0.3, { col: false }); box(wm, x1, h + 0.25, z, 0.2, 0.5, d + 0.3, { col: false });
    if (rnd() < 0.5) { cyl(M.metal, x + w / 4, h + 0.25, z, 0.6, 1.2); }
  } else {
    const rh = o.rh || R(1.4, 2.2);
    const g = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1); g.rotateY(Math.PI / 4);
    const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / 2, uv.getY(i) * 2);
    g.scale(w + 0.9, rh, d + 0.9); g.translate(x, h + rh / 2, z); addStatic(M.roof, g);
    box(M.wood, x, h - 0.15, z, w + 0.8, 0.15, d + 0.8, { col: false });
    if (rnd() < 0.4) box(M.brick, x + w / 4, h, z - d / 5, 0.6, rh + 0.6, 0.6, { col: false });
  }
  // interior props
  const props = RI(1, 3);
  for (let i = 0; i < props; i++) {
    const px = x + R(-w / 2 + 1.2, w / 2 - 1.2), pz = z + R(-d / 2 + 1.2, d / 2 - 1.2);
    const k = rnd();
    if (k < 0.4) { box(M.wood, px, 0, pz, 1.0, 0.9, 1.0, { ts: 1 }); }
    else if (k < 0.7) { box(M.wood, px, 0.72, pz, 1.4, 0.08, 0.8, { col: false }); for (const [a, b] of [[-0.6, -0.3], [0.6, -0.3], [-0.6, 0.3], [0.6, 0.3]]) box(M.wood, px + a, 0, pz + b, 0.07, 0.72, 0.07, { col: false }); addCol(px - 0.7, px + 0.7, 0, 0.8, pz - 0.4, pz + 0.4); }
    else { box(M.plasterW, px, 0, pz, 0.9, 0.5, 1.9, { ts: 1 }); }
  }
  lootSpots.push({ x: x + R(-w / 4, w / 4), z: z + R(-d / 4, d / 4) });
  if (w * d > 50) lootSpots.push({ x: x + R(-w / 3, w / 3), z: z + R(-d / 3, d / 3) });
  footprints.push({ x, z, w, d, c: '#a89d8d' });
}

function rubble(x, z, n, spread, mat = M.concrete) {
  for (let i = 0; i < n; i++) {
    const s = R(0.25, 1.1);
    box(mat, x + R(-spread, spread), -s * 0.3, z + R(-spread, spread), s * R(0.8, 1.6), s, s * R(0.8, 1.4), { rx: R(-0.6, 0.6), ry: R(0, 3), rz: R(-0.6, 0.6), col: false, ts: 1.5 });
  }
  const big = R(1.2, 2.2);
  box(mat, x, -0.2, z, big * 1.6, big * 0.7, big, { ry: R(0, 3), rx: 0.15, col: 'approx' });
}

function ruin(x, z, w, d, floors) {
  const fh = 3.3, t = 0.3;
  const mat = rnd() < 0.3 ? M.brick : M.concrete;
  box(M.concreteDark, x, -0.05, z, w, 0.15, d, { col: false });
  // columns
  const cols = [];
  for (let cx = -w / 2; cx <= w / 2 + 0.01; cx += w / Math.max(1, Math.round(w / 4))) for (let cz = -d / 2; cz <= d / 2 + 0.01; cz += d / Math.max(1, Math.round(d / 4))) cols.push([x + cx, z + cz]);
  for (const [cx, cz] of cols) {
    const hh = fh * floors * R(0.35, 1);
    box(M.concrete, cx, 0, cz, 0.45, hh, 0.45);
    if (rnd() < 0.6) for (let k = 0; k < 3; k++) box(M.rebar, cx + R(-0.15, 0.15), hh, cz + R(-0.15, 0.15), 0.04, R(0.4, 1.2), 0.04, { rx: R(-0.4, 0.4), rz: R(-0.4, 0.4), col: false });
  }
  // floor slabs (with holes)
  for (let f = 1; f <= floors; f++) {
    const n = 3;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      if (rnd() < 0.3 + f * 0.1) continue;
      const sw = w / n, sd = d / n;
      const sx = x - w / 2 + sw * (i + 0.5), sz = z - d / 2 + sd * (j + 0.5);
      if (rnd() < 0.15) box(M.concrete, sx, f * fh - 1.2, sz, sw, 0.25, sd, { rx: R(-0.4, 0.4), rz: R(-0.3, 0.3), col: false });
      else box(M.concrete, sx, f * fh - 0.25, sz, sw, 0.25, sd, { col: f * fh - 0.25 < 1.9 ? true : false });
    }
  }
  // walls, partially broken
  for (let f = 0; f < floors; f++) {
    const segLen = 2;
    for (const side of [0, 1, 2, 3]) {
      const len = side < 2 ? w : d; const n = Math.max(1, Math.round(len / segLen)); const sl = len / n;
      for (let i = 0; i < n; i++) {
        const k = rnd(); if (k < 0.25 + f * 0.12) continue;
        let hh = fh - 0.25; let yb = f * fh;
        if (k < 0.5) hh *= R(0.25, 0.8);
        if (f === 0 && i === Math.floor(n / 2) && side === 0) continue; // entrance
        const isWin = rnd() < 0.35 && hh > 2.5;
        const c = (side < 2 ? x - w / 2 : z - d / 2) + sl * (i + 0.5);
        const pos = side === 0 ? z - d / 2 : side === 1 ? z + d / 2 : side === 2 ? x - w / 2 : x + w / 2;
        const put = (yy, h2) => { if (side < 2) box(mat, c, yy, pos, sl, h2, t); else box(mat, pos, yy, c, t, h2, sl); };
        if (isWin) { put(yb, 1.0); put(yb + 2.2, hh - 2.2); }
        else put(yb, hh);
      }
    }
  }
  // rubble & a fallen slab
  const nR = RI(2, 4);
  for (let i = 0; i < nR; i++) rubble(x + R(-w / 2 - 3, w / 2 + 3), z + R(-d / 2 - 3, d / 2 + 3), RI(8, 16), 2.5, mat);
  if (rnd() < 0.7) { const side = rnd() < 0.5 ? -1 : 1; box(M.concrete, x + side * (w / 2 + 1.5), 0, z, 0.3, fh * 1.6, d * 0.6, { rz: side * 0.55, col: 'approx' }); }
  lootSpots.push({ x: x + R(-w / 4, w / 4), z: z + R(-d / 4, d / 4) }, { x: x + R(-w / 3, w / 3), z: z + R(-d / 3, d / 3) });
  footprints.push({ x, z, w, d, c: '#8d8a84' });
}

function warehouse(x, z, w, d, rotX = false) {
  const h = 7, t = 0.3, mat = pick([M.metal, M.metalBlue, M.metalGreen]);
  box(M.concreteDark, x, -0.05, z, w, 0.15, d, { col: false });
  const big = { c: x, w: 5, y0: 0, y1: 4.6 };
  wall(mat, 'x', x - w / 2, x + w / 2, z - d / 2, h, t, [big], 0);
  wall(mat, 'x', x - w / 2, x + w / 2, z + d / 2, h, t, [{ c: x + R(-w / 4, w / 4), w: 1.6, y0: 0, y1: 2.4 }], 0);
  wall(mat, 'z', z - d / 2, z + d / 2, x - w / 2, h, t, [{ c: z, w: 3, y0: 4.6, y1: 6 }], 0);
  wall(mat, 'z', z - d / 2, z + d / 2, x + w / 2, h, t, [{ c: z - d / 4, w: 1.6, y0: 0, y1: 2.4 }], 0);
  // roof with a hole
  const n = 4;
  for (let i = 0; i < n; i++) { if (rnd() < 0.2) continue; box(mat, x - w / 2 + w / n * (i + 0.5), h, z, w / n, 0.2, d + 0.6, { col: false }); }
  // interior
  for (let i = 0; i < RI(3, 6); i++) {
    const s = R(1, 1.4); const px = x + R(-w / 2 + 2, w / 2 - 2), pz = z + R(-d / 2 + 3, d / 2 - 2);
    box(M.wood, px, 0, pz, s, s, s, { ts: 1.2 });
    if (rnd() < 0.5) box(M.wood, px, s, pz, s * 0.8, s * 0.8, s * 0.8, { ts: 1.2, col: false });
  }
  lootSpots.push({ x: x + R(-w / 4, w / 4), z: z + R(-d / 4, d / 4) }, { x: x + R(-w / 3, w / 3), z: z + R(-d / 3, d / 3) });
  footprints.push({ x, z, w, d, c: '#7f8b94' });
}

function container(x, z, along, y0 = 0, mat) {
  mat = mat || pick([M.metalRed, M.metalBlue, M.metalGreen, M.metalOrange]);
  if (along) box(mat, x, y0, z, 6, 2.6, 2.4, { ts: 2.6 }); else box(mat, x, y0, z, 2.4, 2.6, 6, { ts: 2.6 });
  footprints.push({ x, z, w: along ? 6 : 2.4, d: along ? 2.4 : 6, c: '#9a6a50' });
}

function car(x, z, ry) {
  const g = new THREE.Group();
  // build into static with rotation by hand
  const parts = [];
  const add = (mat, cx, y0, cz, w, h, d) => {
    const geo = boxGeo(w, h, d, 2); geo.translate(cx, y0 + h / 2, cz); geo.rotateY(ry); geo.translate(x, 0, z); addStatic(mat, geo);
  };
  const m = rnd() < 0.6 ? M.burnt : pick([M.metalRed, M.metalBlue, M.metalOrange]);
  add(m, 0, 0.35, 0, 1.8, 0.7, 4.2); add(m, 0, 1.05, -0.2, 1.6, 0.6, 2.2); add(M.glass, 0, 1.1, 0.95, 1.5, 0.45, 0.05);
  for (const [a, b] of [[-0.85, 1.3], [0.85, 1.3], [-0.85, -1.3], [0.85, -1.3]]) {
    const w = new THREE.CylinderGeometry(0.36, 0.36, 0.25, 12); w.rotateZ(Math.PI / 2); w.translate(a, 0.36, b); w.rotateY(ry); w.translate(x, 0, z); addStatic(M.tire, w);
  }
  const r = 2.0; addCol(x - r * 0.8, x + r * 0.8, 0, 1.5, z - r * 0.8, z + r * 0.8);
  footprints.push({ x, z, w: 2, d: 2, c: '#555' });
}

function sandbags(x, z, len, along) {
  const n = Math.round(len / 1.0);
  for (let row = 0; row < 3; row++) for (let i = 0; i < n; i++) {
    const o = (i - n / 2 + 0.5 + (row % 2 ? 0.25 : 0)) * 1.0;
    if (along) box(M.sand, x + o, row * 0.33, z, 0.95, 0.33, 0.55, { col: false, ts: 1 }); else box(M.sand, x, row * 0.33, z + o, 0.55, 0.33, 0.95, { col: false, ts: 1 });
  }
  if (along) addCol(x - len / 2, x + len / 2, 0, 1, z - 0.3, z + 0.3); else addCol(x - 0.3, x + 0.3, 0, 1, z - len / 2, z + len / 2);
}

function tower(x, z, h = 7) {
  for (const [a, b] of [[-1.3, -1.3], [1.3, -1.3], [-1.3, 1.3], [1.3, 1.3]]) box(M.wood, x + a, 0, z + b, 0.25, h, 0.25);
  box(M.wood, x, h, z, 3.4, 0.2, 3.4, { col: false });
  for (const s of [-1, 1]) { box(M.wood, x + s * 1.65, h + 0.2, z, 0.1, 1, 3.4, { col: false }); box(M.wood, x, h + 0.2, z + s * 1.65, 3.4, 1, 0.1, { col: false }); }
  box(M.metal, x, h + 2.4, z, 3.8, 0.12, 3.8, { col: false });
  for (const [a, b] of [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]]) box(M.wood, x + a, h + 0.2, z + b, 0.12, 2.2, 0.12, { col: false });
  lootSpots.push({ x: x + 2.5, z });
}

function waterTower(x, z) {
  for (const [a, b] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) box(M.metal, x + a, 0, z + b, 0.3, 12, 0.3);
  cyl(M.metal, x, 12, z, 3, 4, { seg: 16 });
  const g = new THREE.ConeGeometry(3.2, 1.5, 16); g.translate(x, 16.75, z); addStatic(M.metal, g);
}

function chimney(x, z) {
  cyl(M.brick, x, 0, z, 2.2, 38, { rt: 1.4, seg: 14, col: true });
}

function fence(x0, z0, x1, z1) {
  const len = Math.hypot(x1 - x0, z1 - z0), n = Math.round(len / 2.5), ry = Math.atan2(x1 - x0, z1 - z0);
  for (let i = 0; i <= n; i++) {
    const t = i / n; box(M.wood, x0 + (x1 - x0) * t, 0, z0 + (z1 - z0) * t, 0.15, 1.2, 0.15, { col: false });
  }
  for (const y of [0.4, 0.9]) {
    const g = boxGeo(0.06, 0.12, len, 2); g.rotateY(ry); g.translate((x0 + x1) / 2, y, (z0 + z1) / 2); addStatic(M.wood, g);
  }
}

function tent(x, z, ry) {
  const g = new THREE.CylinderGeometry(2.2, 2.2, 5, 3, 1, true); g.rotateX(Math.PI / 2); g.rotateZ(Math.PI); g.translate(0, 1.1, 0); g.rotateY(ry); g.translate(x, 0, z); addStatic(M.tent, g);
  addCol(x - 1.6, x + 1.6, 0, 2, z - 1.6, z + 1.6);
  lootSpots.push({ x: x + 3, z });
}

function barn(x, z) {
  const w = 14, d = 10, h = 5;
  box(M.wood, x, -0.05, z, w, 0.15, d, { col: false });
  wall(M.woodRed, 'x', x - w / 2, x + w / 2, z - d / 2, h, 0.25, [{ c: x, w: 4, y0: 0, y1: 4 }]);
  wall(M.woodRed, 'x', x - w / 2, x + w / 2, z + d / 2, h, 0.25, [{ c: x + 3, w: 1.6, y0: 0, y1: 2.4 }]);
  wall(M.woodRed, 'z', z - d / 2, z + d / 2, x - w / 2, h, 0.25, [{ c: z, w: 1.4, y0: 2, y1: 3.2 }]);
  wall(M.woodRed, 'z', z - d / 2, z + d / 2, x + w / 2, h, 0.25, [{ c: z, w: 1.4, y0: 2, y1: 3.2 }]);
  const g = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1); g.rotateY(Math.PI / 4); g.scale(w + 1, 3, d + 1); g.translate(x, h + 1.5, z); addStatic(M.metalRed, g);
  for (let i = 0; i < 5; i++) cyl(M.hay, x + R(-w / 2 + 1.5, w / 2 - 1.5), 0, z + R(-d / 2 + 1.5, d / 2 - 1.5), 0.7, 1.2, { rz: Math.PI / 2, col: false });
  lootSpots.push({ x, z }, { x: x + 4, z: z + 2 });
  footprints.push({ x, z, w, d, c: '#9b4a3e' });
}

function bunker(x, z) {
  const w = 8, d = 6, h = 2.6;
  box(M.concreteDark, x, -0.05, z, w, 0.15, d, { col: false });
  wall(M.concrete, 'x', x - w / 2, x + w / 2, z - d / 2, h, 0.6, [{ c: x, w: 1.6, y0: 0, y1: 2.2 }]);
  wall(M.concrete, 'x', x - w / 2, x + w / 2, z + d / 2, h, 0.6, [{ c: x - 1.5, w: 3, y0: 1.4, y1: 1.8 }]);
  wall(M.concrete, 'z', z - d / 2, z + d / 2, x - w / 2, h, 0.6, []);
  wall(M.concrete, 'z', z - d / 2, z + d / 2, x + w / 2, h, 0.6, [{ c: z, w: 2.5, y0: 1.4, y1: 1.8 }]);
  box(M.concrete, x, h, z, w + 0.6, 0.6, d + 0.6, { col: false });
  lootSpots.push({ x, z });
  footprints.push({ x, z, w, d, c: '#777' });
}

// ---------- towns ----------
function town(T) {
  const { x, z, r, type } = T;
  const placed = [];
  const free = (px, pz, rad) => placed.every(p => Math.hypot(p[0] - px, p[1] - pz) > p[2] + rad);
  const tryPlace = (rad, fn, tries = 30) => {
    for (let i = 0; i < tries; i++) {
      const a = R(0, Math.PI * 2), dd = R(0, r - rad);
      const px = x + Math.cos(a) * dd, pz = z + Math.sin(a) * dd;
      if (free(px, pz, rad)) { placed.push([px, pz, rad]); fn(px, pz); return true; }
    }
    return false;
  };
  if (type === 'village' || type === 'suburb') {
    const n = type === 'suburb' ? 13 : Math.round(r / 6);
    for (let i = 0; i < n; i++) tryPlace(7, (px, pz) => {
      const w = R(6, 10), d = R(6, 9);
      if (rnd() < 0.18) ruin(px, pz, w, d, 1); else house(px, pz, w, d, RI(0, 3), { flat: type === 'suburb' ? rnd() < 0.6 : rnd() < 0.25 });
    });
    for (let i = 0; i < 5; i++) tryPlace(3, (px, pz) => car(px, pz, R(0, 6)));
    tryPlace(5, (px, pz) => waterTower(px, pz));
    for (let i = 0; i < 4; i++) tryPlace(2.5, (px, pz) => rubble(px, pz, 10, 2));
  } else if (type === 'ruins') {
    const n = Math.round(r / 7);
    for (let i = 0; i < n; i++) tryPlace(9, (px, pz) => ruin(px, pz, R(8, 14), R(8, 12), RI(2, 4)));
    for (let i = 0; i < 4; i++) tryPlace(7, (px, pz) => house(px, pz, R(6, 8), R(6, 8), RI(0, 3), { flat: true }));
    for (let i = 0; i < 8; i++) tryPlace(3, (px, pz) => rubble(px, pz, 14, 3));
    for (let i = 0; i < 4; i++) tryPlace(3, (px, pz) => car(px, pz, R(0, 6)));
    // a fallen tower lying on its side
    tryPlace(14, (px, pz) => {
      const along = rnd() < 0.5;
      if (along) { box(M.concrete, px, 0, pz, 22, 4, 5, { ts: 3 }); } else { box(M.concrete, px, 0, pz, 5, 4, 22, { ts: 3 }); }
      for (let k = 0; k < 6; k++) box(M.glass, px + (along ? -9 + k * 3.5 : 2.55), 1.2, pz + (along ? 2.55 : -9 + k * 3.5), along ? 1.6 : 0.05, 1.4, along ? 0.05 : 1.6, { col: false });
      rubble(px + (along ? 12 : 0), pz + (along ? 0 : 12), 18, 3);
      footprints.push({ x: px, z: pz, w: along ? 22 : 5, d: along ? 5 : 22, c: '#8d8a84' });
      lootSpots.push({ x: px + (along ? 0 : 4), z: pz + (along ? 4 : 0) });
    });
  } else if (type === 'port') {
    for (let i = 0; i < 3; i++) tryPlace(14, (px, pz) => warehouse(px, pz, R(16, 22), R(12, 16)));
    for (let i = 0; i < 9; i++) tryPlace(5, (px, pz) => {
      const along = rnd() < 0.5; container(px, pz, along);
      if (rnd() < 0.5) container(px, pz, along, 2.6);
      if (rnd() < 0.5) container(px + (along ? 0 : 2.6), pz + (along ? 2.6 : 0), along);
      lootSpots.push({ x: px + (along ? 0 : 1.9), z: pz + (along ? 1.9 : 0) });
    });
    for (let i = 0; i < 3; i++) tryPlace(3, (px, pz) => car(px, pz, R(0, 6)));
    tryPlace(5, (px, pz) => tower(px, pz, 9));
  } else if (type === 'factory') {
    for (let i = 0; i < 3; i++) tryPlace(14, (px, pz) => warehouse(px, pz, R(16, 24), R(12, 18)));
    for (let i = 0; i < 2; i++) tryPlace(4, (px, pz) => chimney(px, pz));
    for (let i = 0; i < 3; i++) tryPlace(9, (px, pz) => ruin(px, pz, R(8, 12), R(8, 12), RI(2, 3)));
    tryPlace(5, (px, pz) => waterTower(px, pz));
    for (let i = 0; i < 5; i++) tryPlace(4, (px, pz) => container(px, pz, rnd() < 0.5));
    for (let i = 0; i < 4; i++) tryPlace(3, (px, pz) => rubble(px, pz, 12, 2.5));
  } else if (type === 'farm') {
    tryPlace(10, (px, pz) => barn(px, pz));
    for (let i = 0; i < 5; i++) tryPlace(7, (px, pz) => house(px, pz, R(6, 9), R(6, 8), RI(0, 3), { mat: pick([M.plasterW, M.plasterY, M.wood]) }));
    tryPlace(5, (px, pz) => waterTower(px, pz));
    for (let i = 0; i < 6; i++) tryPlace(2, (px, pz) => cyl(M.hay, px, 0, pz, 0.9, 1.6, { rz: Math.PI / 2, col: false }));
    fence(x - r, z - r * 0.9, x + r, z - r * 0.9); fence(x - r, z + r * 0.9, x + r, z + r * 0.9);
    for (let i = 0; i < 2; i++) tryPlace(3, (px, pz) => car(px, pz, R(0, 6)));
  } else if (type === 'military') {
    for (let i = 0; i < 4; i++) tryPlace(7, (px, pz) => bunker(px, pz));
    for (let i = 0; i < 4; i++) tryPlace(4, (px, pz) => tower(px, pz, 7));
    for (let i = 0; i < 5; i++) tryPlace(4, (px, pz) => tent(px, pz, R(0, 3)));
    for (let i = 0; i < 8; i++) tryPlace(3, (px, pz) => sandbags(px, pz, R(3, 6), rnd() < 0.5));
    tryPlace(14, (px, pz) => warehouse(px, pz, 20, 14));
    for (let i = 0; i < 4; i++) tryPlace(4, (px, pz) => container(px, pz, rnd() < 0.5, 0, M.metalGreen));
  }
  T.placed = placed;
}

// ---------- ground ----------
function buildGround(scene) {
  const S = 1024, c = TX.mkCanvas(S), g = c.getContext('2d');
  const f = TX.fbmTile(S, [6, 12, 24, 48, 96]);
  const W = MAP_HALF * 2 + 200; // ground covers island + beach
  const toPx = v => (v + W / 2) / W * S;
  const im = g.createImageData(S, S); const d = im.data;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const n = f(x, y); const i = (y * S + x) * 4;
    const wx = x / S * W - W / 2, wz = y / S * W - W / 2;
    const edge = Math.max(Math.abs(wx), Math.abs(wz)) + (n - 0.5) * 40;
    let r, gg, b;
    const dry = Math.max(0, Math.min(1, (n - 0.45) * 3));
    r = 78 + dry * 70; gg = 112 + dry * 30; b = 46 + dry * 10;
    if (edge > MAP_HALF + 20) { const t = Math.min(1, (edge - MAP_HALF - 20) / 25); r = r + (206 - r) * t; gg = gg + (188 - gg) * t; b = b + (140 - b) * t; }
    const v = (Math.random() - 0.5) * 10;
    d[i] = r + v; d[i + 1] = gg + v; d[i + 2] = b + v; d[i + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  // town dirt
  for (const T of TOWNS) {
    const grd = g.createRadialGradient(toPx(T.x), toPx(T.z), 2, toPx(T.x), toPx(T.z), T.r / W * S * 1.1);
    grd.addColorStop(0, 'rgba(140,118,86,0.85)'); grd.addColorStop(0.7, 'rgba(140,118,86,0.55)'); grd.addColorStop(1, 'rgba(140,118,86,0)');
    g.fillStyle = grd; g.beginPath(); g.arc(toPx(T.x), toPx(T.z), T.r / W * S * 1.1, 0, 7); g.fill();
    if (T.type === 'farm') {
      g.strokeStyle = 'rgba(110,84,50,0.6)'; g.lineWidth = 2;
      for (let k = -8; k <= 8; k++) { g.beginPath(); g.moveTo(toPx(T.x + 60), toPx(T.z + k * 4)); g.lineTo(toPx(T.x + 130), toPx(T.z + k * 4)); g.stroke(); }
    }
  }
  // roads
  const roadSegs = [];
  for (const [a, b] of ROADS) {
    const A = TOWNS[a], B = TOWNS[b];
    const mx = (A.x + B.x) / 2 + R(-40, 40), mz = (A.z + B.z) / 2 + R(-40, 40);
    roadSegs.push([A.x, A.z, mx, mz, B.x, B.z]);
    g.lineCap = 'round';
    g.strokeStyle = 'rgba(95,90,82,1)'; g.lineWidth = 10 / W * S;
    g.beginPath(); g.moveTo(toPx(A.x), toPx(A.z)); g.quadraticCurveTo(toPx(mx), toPx(mz), toPx(B.x), toPx(B.z)); g.stroke();
    g.strokeStyle = 'rgba(60,58,56,1)'; g.lineWidth = 7.5 / W * S;
    g.beginPath(); g.moveTo(toPx(A.x), toPx(A.z)); g.quadraticCurveTo(toPx(mx), toPx(mz), toPx(B.x), toPx(B.z)); g.stroke();
    g.strokeStyle = 'rgba(210,190,120,0.5)'; g.lineWidth = 0.5; g.setLineDash([4, 6]);
    g.beginPath(); g.moveTo(toPx(A.x), toPx(A.z)); g.quadraticCurveTo(toPx(mx), toPx(mz), toPx(B.x), toPx(B.z)); g.stroke(); g.setLineDash([]);
  }
  const tex = TX.toTex(c); tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  const ph = TX.PH.sparse_grass; const detail = (ph && ph.map) || TX.texGrassDetail(); const isPhoto = !!(ph && ph.map);
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.97 });
  if (ph && ph.normal) { const n = ph.normal.clone(); n.needsUpdate = true; n.repeat.set(W / 3.5, W / 3.5); mat.normalMap = n; mat.normalScale.set(0.9, 0.9); }
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.detailMap = { value: detail };
    sh.fragmentShader = sh.fragmentShader.replace('#include <map_pars_fragment>', '#include <map_pars_fragment>\nuniform sampler2D detailMap;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec3 dt = texture2D(detailMap, vMapUv * ${(1).toFixed(1)} * DREP).rgb; vec3 dt2 = texture2D(detailMap, vMapUv * DREP * 0.13).rgb;
        #ifdef PHOTO
        float l1 = dot(dt, vec3(0.3,0.59,0.11)) / 0.054, l2 = dot(dt2, vec3(0.3,0.59,0.11)) / 0.054;
        diffuseColor.rgb *= clamp(l1, 0.25, 2.4) * 0.92 * (clamp(l2, 0.4, 1.8) * 0.3 + 0.7);
        #else
        diffuseColor.rgb *= (dt * 1.55 + 0.2) * (dt2 * 0.6 + 0.72);
        #endif`);
    sh.fragmentShader = (isPhoto ? '#define PHOTO\n' : '') + '#define DREP ' + (W / 3.5).toFixed(1) + '\n' + sh.fragmentShader;
  };
  const geo = new THREE.PlaneGeometry(W, W, 1, 1); geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, mat); mesh.receiveShadow = true; scene.add(mesh);
  // sea
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x2f6f8a, roughness: 0.15, metalness: 0.3 }));
  sea.position.y = -0.6; scene.add(sea);
  return { canvas: c, roadSegs, W };
}

// ---------- vegetation ----------
function vegetation(scene, roadSegs) {
  const nearTown = (x, z) => TOWNS.some(T => Math.hypot(T.x - x, T.z - z) < T.r + 8);
  const onRoad = (x, z) => roadSegs.some(s => { for (let t = 0; t <= 1; t += 0.05) { const a = (1 - t) * (1 - t), b = 2 * (1 - t) * t, c = t * t; const px = a * s[0] + b * s[2] + c * s[4], pz = a * s[1] + b * s[3] + c * s[5]; if (Math.hypot(px - x, pz - z) < 8) return true; } return false; });
  const pos = [];
  // clustered forests
  for (let k = 0; k < 40; k++) {
    const cx = R(-MAP_HALF + 30, MAP_HALF - 30), cz = R(-MAP_HALF + 30, MAP_HALF - 30);
    const n = RI(6, 18);
    for (let i = 0; i < n; i++) { const x = cx + R(-30, 30), z = cz + R(-30, 30); if (!nearTown(x, z) && !onRoad(x, z) && Math.abs(x) < MAP_HALF && Math.abs(z) < MAP_HALF) pos.push([x, z]); }
  }
  for (let i = 0; i < 250; i++) { const x = R(-MAP_HALF, MAP_HALF), z = R(-MAP_HALF, MAP_HALF); if (!nearTown(x, z) && !onRoad(x, z)) pos.push([x, z]); }
  const trunkG = new THREE.CylinderGeometry(0.18, 0.3, 1, 7); trunkG.translate(0, 0.5, 0);
  const leafG = new THREE.IcosahedronGeometry(1, 1);
  const pa = leafG.attributes.position; for (let i = 0; i < pa.count; i++) { const s = 0.85 + Math.random() * 0.3; pa.setXYZ(i, pa.getX(i) * s, pa.getY(i) * s, pa.getZ(i) * s); } leafG.computeVertexNormals();
  const trunks = new THREE.InstancedMesh(trunkG, M.trunk, pos.length);
  const leaves = new THREE.InstancedMesh(leafG, M.leaf, pos.length * 3);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3(), col = new THREE.Color();
  pos.forEach(([x, z], i) => {
    const h = R(4, 8); const kind = rnd();
    m4.compose(p.set(x, 0, z), q.identity(), sc.set(1 + h * 0.05, h, 1 + h * 0.05)); trunks.setMatrixAt(i, m4);
    for (let k = 0; k < 3; k++) {
      const s = kind < 0.5 ? R(1.6, 2.6) * (1 - k * 0.2) : R(2.2, 3.2) * (1 - k * 0.15);
      q.setFromEuler(new THREE.Euler(R(0, 3), R(0, 3), 0));
      m4.compose(p.set(x + R(-0.8, 0.8), h + k * (kind < 0.5 ? 1.3 : 0.7) - 0.5, z + R(-0.8, 0.8)), q, sc.set(s, s * (kind < 0.5 ? 0.9 : 0.6), s));
      leaves.setMatrixAt(i * 3 + k, m4);
      col.setHSL(R(0.22, 0.3), R(0.35, 0.55), R(0.2, 0.32)); leaves.setColorAt(i * 3 + k, col);
    }
    addCol(x - 0.35, x + 0.35, 0, h, z - 0.35, z + 0.35);
  });
  trunks.castShadow = leaves.castShadow = true; trunks.receiveShadow = leaves.receiveShadow = true;
  scene.add(trunks, leaves);
  // rocks and bushes
  const rockG = new THREE.DodecahedronGeometry(1, 0);
  const nR = 160; const rocks = new THREE.InstancedMesh(rockG, M.rock, nR);
  for (let i = 0; i < nR; i++) {
    const x = R(-MAP_HALF, MAP_HALF), z = R(-MAP_HALF, MAP_HALF), s = R(0.6, 2.4);
    if (nearTown(x, z)) { m4.makeScale(0, 0, 0); rocks.setMatrixAt(i, m4); continue; }
    q.setFromEuler(new THREE.Euler(R(0, 3), R(0, 3), R(0, 3)));
    m4.compose(p.set(x, s * 0.3, z), q, sc.set(s * R(1, 1.6), s * R(0.6, 1), s)); rocks.setMatrixAt(i, m4);
    if (s > 1.2) addCol(x - s, x + s, 0, s, z - s, z + s);
  }
  rocks.castShadow = rocks.receiveShadow = true; scene.add(rocks);
  const bushG = new THREE.IcosahedronGeometry(1, 1); const nB = 600; const bushes = new THREE.InstancedMesh(bushG, M.leaf, nB);
  for (let i = 0; i < nB; i++) {
    const x = R(-MAP_HALF, MAP_HALF), z = R(-MAP_HALF, MAP_HALF), s = R(0.5, 1.1);
    m4.compose(p.set(x, s * 0.4, z), q.setFromEuler(new THREE.Euler(0, R(0, 3), 0)), sc.set(s * 1.3, s * 0.8, s * 1.2)); bushes.setMatrixAt(i, m4);
    col.setHSL(R(0.2, 0.28), R(0.35, 0.5), R(0.18, 0.28)); bushes.setColorAt(i, col);
  }
  bushes.receiveShadow = true; scene.add(bushes);
  return pos;
}

// ---------- clouds ----------
function clouds(scene) {
  const g = new THREE.IcosahedronGeometry(1, 1);
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true, transparent: true, opacity: 0.92, emissive: 0x9aa6b4, emissiveIntensity: 0.35 });
  const N = 45, per = 7; const inst = new THREE.InstancedMesh(g, mat, N * per);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3();
  for (let i = 0; i < N; i++) {
    const cx = R(-900, 900), cz = R(-900, 900), cy = R(190, 340);
    for (let k = 0; k < per; k++) { const s = R(12, 26); m4.compose(p.set(cx + R(-30, 30), cy + R(-4, 6), cz + R(-20, 20)), q, sc.set(s * 1.4, s * 0.55, s)); inst.setMatrixAt(i * per + k, m4); }
  }
  scene.add(inst);
}

// ---------- scatter on open land: lone houses, ruins, cars on roads ----------
function scatter(roadSegs) {
  const nearTown = (x, z, m = 15) => TOWNS.some(T => Math.hypot(T.x - x, T.z - z) < T.r + m);
  for (let i = 0; i < 26; i++) {
    const x = R(-MAP_HALF + 40, MAP_HALF - 40), z = R(-MAP_HALF + 40, MAP_HALF - 40);
    if (nearTown(x, z)) continue;
    const k = rnd();
    if (k < 0.5) house(x, z, R(6, 9), R(6, 8), RI(0, 3));
    else if (k < 0.8) ruin(x, z, R(7, 10), R(7, 10), RI(1, 2));
    else { rubble(x, z, 16, 4); tower(x + 6, z, 6); }
  }
  for (const s of roadSegs) for (let t = 0.2; t < 0.85; t += 0.3) {
    if (rnd() < 0.5) continue;
    const a = (1 - t) * (1 - t), b = 2 * (1 - t) * t, c = t * t;
    const px = a * s[0] + b * s[2] + c * s[4], pz = a * s[1] + b * s[3] + c * s[5];
    if (!nearTown(px, pz, 0)) car(px + R(-2, 2), pz + R(-2, 2), R(0, 6));
  }
}

// ---------- build all ----------
export function buildWorld(scene) {
  const ground = buildGround(scene);
  for (const T of TOWNS) town(T);
  scatter(ground.roadSegs);
  vegetation(scene, ground.roadSegs);
  clouds(scene);
  for (const [mat, list] of buckets) {
    // split into chunks to keep frustum culling useful
    const chunks = new Map();
    for (const g of list) {
      g.computeBoundingBox(); const c = g.boundingBox.getCenter(new THREE.Vector3());
      const k = Math.floor(c.x / 160) + ':' + Math.floor(c.z / 160);
      let a = chunks.get(k); if (!a) chunks.set(k, a = []); a.push(g.index ? g.toNonIndexed() : g);
    }
    for (const arr of chunks.values()) {
      for (const g of arr) { for (const n of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(n)) g.deleteAttribute(n); }
      const merged = mergeGeometries(arr, false);
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, mat); mesh.castShadow = true; mesh.receiveShadow = true; scene.add(mesh);
    }
  }
  buckets.clear();
  return ground;
}

// ---------- ray vs world ----------
const _cols = [];
export function rayWorld(o, d, maxT) {
  let best = maxT, hit = null;
  if (d.y < -1e-6) { const t = -o.y / d.y; if (t > 0 && t < best) { best = t; hit = 'ground'; } }
  // gather colliders along ray via sampled grid cells
  const ex = o.x + d.x * best, ez = o.z + d.z * best;
  const steps = Math.ceil(best / CELL) + 1; stamp++;
  for (let s = 0; s <= steps; s++) {
    const t = Math.min(best, s * CELL);
    const px = o.x + d.x * t, pz = o.z + d.z * t;
    const ix0 = Math.floor(px / CELL), iz0 = Math.floor(pz / CELL);
    for (let ix = ix0 - 1; ix <= ix0 + 1; ix++) for (let iz = iz0 - 1; iz <= iz0 + 1; iz++) {
      const a = grid.get(gkey(ix, iz)); if (!a) continue;
      for (const c of a) {
        if (c.s === stamp) continue; c.s = stamp;
        const t2 = rayBox(o, d, c); if (t2 >= 0 && t2 < best) { best = t2; hit = c; }
      }
    }
    if (t >= best) break;
  }
  return { t: best, hit };
}
function rayBox(o, d, c) {
  let tmin = 0, tmax = 1e9;
  for (const [oa, da, mn, mx] of [[o.x, d.x, c.minX, c.maxX], [o.y, d.y, c.minY, c.maxY], [o.z, d.z, c.minZ, c.maxZ]]) {
    if (Math.abs(da) < 1e-9) { if (oa < mn || oa > mx) return -1; continue; }
    let t1 = (mn - oa) / da, t2 = (mx - oa) / da; if (t1 > t2) { const k = t1; t1 = t2; t2 = k; }
    if (t1 > tmin) tmin = t1; if (t2 < tmax) tmax = t2; if (tmin > tmax) return -1;
  }
  return tmin;
}

// move with collision (horizontal), returns pos
export function collide(pos, r) {
  const list = queryCols(pos.x - r, pos.x + r, pos.z - r, pos.z + r, _cols);
  for (const c of list) {
    if (c.maxY < pos.y + 0.4 || c.minY > pos.y + 1.7) continue;
    const cx = Math.max(c.minX, Math.min(pos.x, c.maxX)), cz = Math.max(c.minZ, Math.min(pos.z, c.maxZ));
    let dx = pos.x - cx, dz = pos.z - cz; const d2 = dx * dx + dz * dz;
    if (d2 < r * r) {
      if (d2 > 1e-8) { const d = Math.sqrt(d2); pos.x += dx / d * (r - d); pos.z += dz / d * (r - d); }
      else {
        const pl = pos.x - c.minX, pr = c.maxX - pos.x, pb = pos.z - c.minZ, pf = c.maxZ - pos.z; const m = Math.min(pl, pr, pb, pf);
        if (m === pl) pos.x = c.minX - r; else if (m === pr) pos.x = c.maxX + r; else if (m === pb) pos.z = c.minZ - r; else pos.z = c.maxZ + r;
      }
    }
  }
  const lim = MAP_HALF - 2; pos.x = Math.max(-lim, Math.min(lim, pos.x)); pos.z = Math.max(-lim, Math.min(lim, pos.z));
}
export function insideSolid(x, z) {
  const list = queryCols(x - 0.6, x + 0.6, z - 0.6, z + 0.6, _cols);
  return list.some(c => c.minY < 1.5 && c.maxY > 0.4 && x > c.minX - 0.6 && x < c.maxX + 0.6 && z > c.minZ - 0.6 && z < c.maxZ + 0.6);
}

// ---------- grass tufts patch that follows the player ----------
export function makeGrass(scene, groundCanvas, W, N = 4200, R = 38) {
  const c = TX.mkCanvas(64, 64), g = c.getContext('2d');
  for (let i = 0; i < 22; i++) { const x = 4 + Math.random() * 56, h = 30 + Math.random() * 32, lean = (Math.random() - 0.5) * 18; const gr = g.createLinearGradient(0, 64, 0, 64 - h); gr.addColorStop(0, '#5f7f34'); gr.addColorStop(1, Math.random() < 0.3 ? '#c9c06a' : '#8fae4a'); g.strokeStyle = gr; g.lineWidth = 1.6 + Math.random() * 1.6; g.beginPath(); g.moveTo(x, 64); g.quadraticCurveTo(x + lean * 0.3, 64 - h * 0.6, x + lean, 64 - h); g.stroke(); }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 1 });
  const q1 = new THREE.PlaneGeometry(0.9, 0.55).translate(0, 0.27, 0), q2 = q1.clone().rotateY(Math.PI / 2);
  const geo = mergeGeometries([q1, q2]); for (const n of geo.attributes.normal.array.keys()) if (n % 3 === 1) geo.attributes.normal.array[n] = 1; else geo.attributes.normal.array[n] = 0;
  const mesh = new THREE.InstancedMesh(geo, mat, N); mesh.frustumCulled = false; scene.add(mesh);
  const img = groundCanvas.getContext('2d').getImageData(0, 0, groundCanvas.width, groundCanvas.height).data, S = groundCanvas.width;
  const grassy = (x, z) => { const px = Math.floor((x / W + 0.5) * S), pz = Math.floor((z / W + 0.5) * S); if (px < 0 || pz < 0 || px >= S || pz >= S) return false; const k = (pz * S + px) * 4; const r = img[k], gg = img[k + 1], b = img[k + 2]; return gg > r - 12 && gg > b + 14; };
  const h = (a, b) => { let t = Math.imul(a * 374761393 + b * 668265263, 1274126177); t ^= t >>> 13; t = Math.imul(t, 1274126177); return ((t ^ (t >>> 16)) >>> 0) / 4294967296; };
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), ps = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  let lx = 1e9, lz = 1e9;
  let lim = 1;
  const update = function (x, z) {
    if (Math.hypot(x - lx, z - lz) < 6) return; lx = x; lz = z;
    let n = 0; const step = 1.05; const x0 = Math.floor((x - R) / step), x1 = Math.floor((x + R) / step), z0 = Math.floor((z - R) / step), z1 = Math.floor((z + R) / step);
    for (let ix = x0; ix <= x1 && n < N; ix++) for (let iz = z0; iz <= z1 && n < N; iz++) {
      const r = h(ix, iz); if (r > 0.55 * lim) continue;
      const gx = (ix + h(iz, ix)) * step, gz = (iz + h(ix + 7, iz - 3)) * step;
      if ((gx - x) ** 2 + (gz - z) ** 2 > R * R || !grassy(gx, gz) || insideSolid(gx, gz)) continue;
      q.setFromAxisAngle(up, r * 20); const s = 0.7 + h(ix * 3, iz) * 0.9; sc.set(s, s * (0.8 + r), s); ps.set(gx, 0, gz);
      m4.compose(ps, q, sc); mesh.setMatrixAt(n++, m4);
    }
    mesh.count = n; mesh.instanceMatrix.needsUpdate = true; window.__grassN = n;
  };
  update.limit = (k) => { lim = k; mesh.visible = k > 0; lx = 1e9; };
  return update;
}
