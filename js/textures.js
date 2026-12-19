import * as THREE from 'three';

let maxAniso = 4;
export function setAniso(a) { maxAniso = a; }

export function mkCanvas(s, h) { const c = document.createElement('canvas'); c.width = s; c.height = h || s; return c; }
export function toTex(c, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = maxAniso;
  return t;
}

// tileable value noise
function makeNoise(period) {
  const grid = new Float32Array(period * period);
  for (let i = 0; i < grid.length; i++) grid[i] = Math.random();
  const g = (a, b) => grid[(((b % period) + period) % period) * period + (((a % period) + period) % period)];
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const sx = xf * xf * (3 - 2 * xf), sy = yf * yf * (3 - 2 * yf);
    const a = g(xi, yi) + (g(xi + 1, yi) - g(xi, yi)) * sx;
    const b = g(xi, yi + 1) + (g(xi + 1, yi + 1) - g(xi, yi + 1)) * sx;
    return a + (b - a) * sy;
  };
}
export function fbmTile(size, periods = [4, 8, 16, 32]) {
  const ns = periods.map(p => makeNoise(p));
  return (x, y) => {
    let v = 0, a = 0.5, tot = 0;
    for (let i = 0; i < ns.length; i++) { v += a * ns[i](x * periods[i] / size, y * periods[i] / size); tot += a; a *= 0.5; }
    return v / tot;
  };
}

function pixelPass(g, s, fn) {
  const im = g.getImageData(0, 0, s, s); const d = im.data;
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const i = (y * s + x) * 4; fn(d, i, x, y);
  }
  g.putImageData(im, 0, 0);
}
function grain(g, s, amt, fbm, famt = 0) {
  pixelPass(g, s, (d, i, x, y) => {
    const n = (Math.random() - 0.5) * amt + (fbm ? (fbm(x, y) - 0.5) * famt : 0);
    d[i] = clamp8(d[i] + n); d[i + 1] = clamp8(d[i + 1] + n); d[i + 2] = clamp8(d[i + 2] + n);
  });
}
const clamp8 = v => v < 0 ? 0 : v > 255 ? 255 : v;

function cracks(g, s, n, color = 'rgba(30,30,30,0.5)') {
  g.strokeStyle = color; g.lineWidth = 1.2;
  for (let k = 0; k < n; k++) {
    let x = Math.random() * s, y = Math.random() * s, a = Math.random() * 6.28;
    g.beginPath(); g.moveTo(x, y);
    const len = 10 + Math.random() * 30;
    for (let i = 0; i < len; i++) { a += (Math.random() - 0.5) * 0.9; x += Math.cos(a) * 3; y += Math.sin(a) * 3; g.lineTo(x, y); }
    g.stroke();
  }
}

export function texGrassDetail() {
  const s = 512, c = mkCanvas(s), g = c.getContext('2d');
  const f = fbmTile(s, [8, 16, 32, 64]);
  pixelPass(g, s, (d, i, x, y) => { const v = 120 + (f(x, y) - 0.5) * 70 + (Math.random() - 0.5) * 40; d[i] = d[i + 1] = d[i + 2] = clamp8(v); d[i + 3] = 255; });
  for (let k = 0; k < 9000; k++) {
    const x = Math.random() * s, y = Math.random() * s, l = 3 + Math.random() * 6, a = -Math.PI / 2 + (Math.random() - 0.5) * 1.2;
    const v = Math.random() < 0.5 ? 90 + Math.random() * 30 : 160 + Math.random() * 40;
    g.strokeStyle = `rgba(${v},${v},${v},0.55)`; g.lineWidth = 1;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
    // wrap copies
    if (x < 8 || y < 8 || x > s - 8 || y > s - 8) { g.beginPath(); g.moveTo((x + s / 2) % s, (y + s / 2) % s); g.stroke(); }
  }
  return toTex(c, false);
}

export function texBrick(hue = 14) {
  const s = 512, c = mkCanvas(s), g = c.getContext('2d');
  g.fillStyle = '#857d72'; g.fillRect(0, 0, s, s);
  const bw = 64, bh = 28;
  for (let r = 0; r < Math.ceil(s / bh); r++) for (let i = -1; i < s / bw + 1; i++) {
    const x = i * bw + (r % 2 ? bw / 2 : 0), y = r * bh;
    g.fillStyle = `hsl(${hue + Math.random() * 10 - 5},${38 + Math.random() * 18}%,${28 + Math.random() * 14}%)`;
    g.fillRect(x + 3, y + 3, bw - 5, bh - 5);
  }
  const f = fbmTile(s);
  grain(g, s, 30, f, 60); cracks(g, s, 6);
  return toTex(c);
}
export function texPlaster() {
  const s = 512, c = mkCanvas(s), g = c.getContext('2d');
  const f = fbmTile(s, [4, 8, 16, 32, 64]);
  pixelPass(g, s, (d, i, x, y) => {
    const n = f(x, y); const stain = Math.max(0, n - 0.55) * 260;
    const v = 228 - stain + (Math.random() - 0.5) * 16;
    d[i] = clamp8(v); d[i + 1] = clamp8(v - 4); d[i + 2] = clamp8(v - 12); d[i + 3] = 255;
  });
  cracks(g, s, 5, 'rgba(60,50,40,0.35)');
  return toTex(c);
}
export function texConcrete() {
  const s = 512, c = mkCanvas(s), g = c.getContext('2d');
  const f = fbmTile(s, [4, 8, 16, 32, 64]);
  pixelPass(g, s, (d, i, x, y) => {
    const n = f(x, y); const v = 150 + (n - 0.5) * 90 + (Math.random() - 0.5) * 28;
    d[i] = clamp8(v); d[i + 1] = clamp8(v - 2); d[i + 2] = clamp8(v - 6); d[i + 3] = 255;
  });
  // formwork lines
  g.strokeStyle = 'rgba(70,70,70,0.35)'; g.lineWidth = 2;
  for (let y = 0; y < s; y += 128) { g.beginPath(); g.moveTo(0, y); g.lineTo(s, y); g.stroke(); }
  for (let k = 0; k < 30; k++) { g.fillStyle = 'rgba(60,55,50,0.25)'; g.beginPath(); g.arc(Math.random() * s, Math.random() * s, 2 + Math.random() * 3, 0, 7); g.fill(); }
  cracks(g, s, 12);
  return toTex(c);
}
export function texWood() {
  const s = 512, c = mkCanvas(s), g = c.getContext('2d');
  const pw = 64;
  for (let p = 0; p < s / pw; p++) {
    const l = 30 + Math.random() * 12;
    g.fillStyle = `hsl(${26 + Math.random() * 8},${40 + Math.random() * 15}%,${l}%)`; g.fillRect(p * pw, 0, pw, s);
    for (let k = 0; k < 40; k++) {
      g.strokeStyle = `rgba(40,22,10,${0.15 + Math.random() * 0.25})`; g.lineWidth = 1 + Math.random();
      const x = p * pw + Math.random() * pw; g.beginPath(); g.moveTo(x, 0);
      for (let y = 0; y <= s; y += 32) g.lineTo(x + Math.sin(y * 0.02 + k) * 3, y); g.stroke();
    }
    g.fillStyle = 'rgba(20,10,5,0.8)'; g.fillRect(p * pw, 0, 2, s);
    const cut = Math.random() * s; g.fillRect(p * pw, cut, pw, 2);
  }
  grain(g, s, 18);
  return toTex(c);
}
export function texRoof() {
  const s = 512, c = mkCanvas(s), g = c.getContext('2d');
  g.fillStyle = '#5a2a1a'; g.fillRect(0, 0, s, s);
  const tw = 42, th = 32;
  for (let r = 0; r < s / th + 1; r++) for (let i = -1; i < s / tw + 1; i++) {
    const x = i * tw + (r % 2 ? tw / 2 : 0), y = r * th;
    const l = 34 + Math.random() * 12;
    const grd = g.createLinearGradient(x, 0, x + tw, 0);
    grd.addColorStop(0, `hsl(14,55%,${l - 10}%)`); grd.addColorStop(0.5, `hsl(16,60%,${l + 6}%)`); grd.addColorStop(1, `hsl(14,55%,${l - 12}%)`);
    g.fillStyle = grd; g.beginPath(); g.moveTo(x, y); g.lineTo(x + tw, y); g.lineTo(x + tw, y + th - 4); g.quadraticCurveTo(x + tw / 2, y + th + 4, x, y + th - 4); g.closePath(); g.fill();
  }
  grain(g, s, 26, fbmTile(s), 50);
  return toTex(c);
}
export function texMetal() {
  const s = 512, c = mkCanvas(s), g = c.getContext('2d');
  for (let x = 0; x < s; x++) { const v = 150 + Math.sin(x / s * Math.PI * 2 * 16) * 45; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(x, 0, 1, s); }
  const f = fbmTile(s, [4, 8, 16, 32, 64]);
  pixelPass(g, s, (d, i, x, y) => {
    const n = f(x, y); const rust = Math.max(0, n - 0.58) * 4;
    d[i] = clamp8(d[i] * (1 - rust * 0.3) + rust * 120); d[i + 1] = clamp8(d[i + 1] * (1 - rust * 0.5) + rust * 40); d[i + 2] = clamp8(d[i + 2] * (1 - rust * 0.7));
    const r = (Math.random() - 0.5) * 14; d[i] = clamp8(d[i] + r); d[i + 1] = clamp8(d[i + 1] + r); d[i + 2] = clamp8(d[i + 2] + r);
  });
  return toTex(c);
}
export function texFabric() {
  const s = 256, c = mkCanvas(s), g = c.getContext('2d');
  pixelPass(g, s, (d, i, x, y) => { const v = 200 + ((x + y) % 4 < 2 ? 14 : -14) + (Math.random() - 0.5) * 30; d[i] = d[i + 1] = d[i + 2] = clamp8(v); d[i + 3] = 255; });
  return toTex(c);
}
export function texCamo(cols) {
  const s = 256, c = mkCanvas(s), g = c.getContext('2d');
  const fs = cols.map(() => fbmTile(s, [4, 8, 16]));
  pixelPass(g, s, (d, i, x, y) => {
    let col = cols[0];
    for (let k = 1; k < cols.length; k++) if (fs[k](x, y) > 0.56) col = cols[k];
    const n = (Math.random() - 0.5) * 18;
    d[i] = clamp8(col[0] + n); d[i + 1] = clamp8(col[1] + n); d[i + 2] = clamp8(col[2] + n); d[i + 3] = 255;
  });
  return toTex(c);
}
export function texSandbag() {
  const s = 256, c = mkCanvas(s), g = c.getContext('2d');
  g.fillStyle = '#6e6048'; g.fillRect(0, 0, s, s);
  for (let r = 0; r < 4; r++) for (let i = -1; i < 3; i++) {
    const x = i * 128 + (r % 2 ? 64 : 0), y = r * 64;
    const grd = g.createRadialGradient(x + 64, y + 32, 5, x + 64, y + 32, 70);
    grd.addColorStop(0, '#b3a27c'); grd.addColorStop(1, '#6b5c42');
    g.fillStyle = grd; g.beginPath(); g.ellipse(x + 64, y + 32, 62, 29, 0, 0, 7); g.fill();
  }
  grain(g, s, 30);
  return toTex(c);
}
export function texTile() {
  const s = 256, c = mkCanvas(s), g = c.getContext('2d');
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
    const v = 170 + Math.random() * 30; g.fillStyle = `rgb(${v},${v - 8},${v - 20})`; g.fillRect(x * 64 + 1, y * 64 + 1, 62, 62);
  }
  g.fillStyle = '#555'; grain(g, s, 20);
  return toTex(c);
}
export function texMedkit() {
  const s = 128, c = mkCanvas(s), g = c.getContext('2d');
  g.fillStyle = '#eeeeea'; g.fillRect(0, 0, s, s);
  g.fillStyle = '#d8262b'; g.fillRect(48, 20, 32, 88); g.fillRect(20, 48, 88, 32);
  const t = toTex(c); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
}
export function texParachute() {
  const s = 512, c = mkCanvas(s, 64), g = c.getContext('2d');
  const cols = ['#e8562a', '#f4efe4', '#1f6f8b', '#f4efe4'];
  for (let i = 0; i < 16; i++) { g.fillStyle = cols[i % 4]; g.fillRect(i * 32, 0, 32, 64); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
export function texPlane() {
  const s = 512, c = mkCanvas(s), g = c.getContext('2d');
  g.fillStyle = '#6f7a5a'; g.fillRect(0, 0, s, s);
  g.strokeStyle = 'rgba(30,35,25,0.6)'; g.lineWidth = 2;
  for (let y = 0; y < s; y += 64) { g.beginPath(); g.moveTo(0, y); g.lineTo(s, y); g.stroke(); }
  for (let x = 0; x < s; x += 128) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, s); g.stroke(); }
  g.fillStyle = 'rgba(20,20,20,0.6)';
  for (let y = 4; y < s; y += 64) for (let x = 8; x < s; x += 16) g.fillRect(x, y, 2, 2);
  grain(g, s, 20, fbmTile(s), 40);
  return toTex(c);
}

// ---------- photo PBR textures (Poly Haven, CC0) ----------
export const PH = {};
const PHOTO = ['sparse_grass', 'red_brick_03', 'painted_plaster_wall', 'concrete_wall_008', 'brown_planks_09', 'clay_roof_tiles_02', 'corrugated_iron', 'floor_tiles_02', 'bark_brown_02', 'dry_ground_rocks'];
export function loadPhotos(opt = {}, onEach) {
  const dir = opt.dir ? 'tex/' + opt.dir + '/' : 'tex/';
  const L = new THREE.TextureLoader();
  const one = (url, srgb) => new Promise(res => L.load(url, t => { t.wrapS = t.wrapT = THREE.RepeatWrapping; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = maxAniso; onEach && onEach(); res(t); }, undefined, () => res(null)));
  return Promise.all(PHOTO.map(async n => { const [d, nm] = await Promise.all([one(`${dir}${n}_diff.jpg`, true), opt.normals === false ? null : one(`${dir}${n}_nor.jpg`, false)]); PH[n] = { map: d, normal: nm }; }));
}
