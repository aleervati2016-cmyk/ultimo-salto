let ctx = null, master, noiseBuf, windGain, engineGain, musicGain;
export function initAudio() {
  if (ctx) { ctx.resume(); return; }
  try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
  master = ctx.createGain(); master.gain.value = 0.7; master.connect(ctx.destination);
  const len = ctx.sampleRate * 2; noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  // wind loop
  const wn = ctx.createBufferSource(); wn.buffer = noiseBuf; wn.loop = true;
  const wf = ctx.createBiquadFilter(); wf.type = 'bandpass'; wf.frequency.value = 500; wf.Q.value = 0.6;
  windGain = ctx.createGain(); windGain.gain.value = 0; wn.connect(wf).connect(windGain).connect(master); wn.start();
  // engine drone
  engineGain = ctx.createGain(); engineGain.gain.value = 0;
  const ef = ctx.createBiquadFilter(); ef.type = 'lowpass'; ef.frequency.value = 380;
  for (const f of [52, 54.5, 104]) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.connect(ef); o.start(); }
  ef.connect(engineGain).connect(master);
  // ambient music pad: slow minor chord with tremolo
  musicGain = ctx.createGain(); musicGain.gain.value = 0.05; musicGain.connect(master);
  const mf = ctx.createBiquadFilter(); mf.type = 'lowpass'; mf.frequency.value = 900; mf.connect(musicGain);
  for (const f of [110, 130.8, 164.8, 220]) {
    const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = f;
    const g = ctx.createGain(); g.gain.value = 0.25;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.07 + Math.random() * 0.1; const lg = ctx.createGain(); lg.gain.value = 0.2; lfo.connect(lg).connect(g.gain); lfo.start();
    o.connect(g).connect(mf); o.start();
  }
}
export function setWind(v) { if (windGain) windGain.gain.setTargetAtTime(v, ctx.currentTime, 0.2); }
export function setEngine(v) { if (engineGain) engineGain.gain.setTargetAtTime(v, ctx.currentTime, 0.3); }
export function setMusic(v) { if (musicGain) musicGain.gain.setTargetAtTime(v, ctx.currentTime, 1); }

function noise(dur, freq, q, vol, type = 'lowpass', delay = 0) {
  const t = ctx.currentTime + delay;
  const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.playbackRate.value = 0.8 + Math.random() * 0.4;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
  s.connect(f).connect(g).connect(master); s.start(t, Math.random()); s.stop(t + dur + 0.05);
}
function tone(freq, dur, vol, type = 'sine', slide = 0, delay = 0) {
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t); if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * slide), t + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
  o.connect(g).connect(master); o.start(t); o.stop(t + dur + 0.05);
}
const GUN = { pistola: [2400, 0.18, 0.5], smg: [2000, 0.14, 0.45], fuzil: [1500, 0.22, 0.6], escopeta: [900, 0.45, 0.8], sniper: [1100, 0.9, 0.9], punho: [400, 0.08, 0.3] };
export function sfxShot(id, vol = 1) {
  if (!ctx || vol < 0.02) return;
  const [f, d, v] = GUN[id] || GUN.pistola;
  if (id === 'punho') { noise(0.08, 500, 1, 0.4 * vol); return; }
  noise(d, f, 0.7, v * vol); noise(d * 0.6, 7000, 0.5, v * 0.3 * vol, 'highpass');
  tone(id === 'escopeta' || id === 'sniper' ? 70 : 110, d * 0.8, v * 0.6 * vol, 'sine', 0.4);
  if (id === 'sniper' && vol > 0.2) noise(1.4, 400, 0.4, 0.15 * vol, 'lowpass', 0.12);
}
export function sfxHit(head) { if (!ctx) return; tone(head ? 1600 : 1100, 0.08, 0.25, 'square', 0.7); if (head) tone(2400, 0.12, 0.15, 'sine', 1, 0.03); }
export function sfxHurt() { if (!ctx) return; noise(0.15, 300, 1, 0.5); tone(160, 0.2, 0.3, 'sawtooth', 0.5); }
export function sfxPickup() { if (!ctx) return; tone(660, 0.07, 0.2, 'triangle'); tone(990, 0.1, 0.18, 'triangle', 1, 0.06); }
export function sfxReload() { if (!ctx) return; noise(0.05, 3000, 2, 0.3, 'bandpass'); noise(0.05, 2500, 2, 0.3, 'bandpass', 0.35); noise(0.06, 2000, 2, 0.35, 'bandpass', 0.9); }
export function sfxEmpty() { if (!ctx) return; noise(0.03, 4000, 3, 0.25, 'bandpass'); }
export function sfxStep(vol = 0.12) { if (!ctx) return; noise(0.07, 900, 1, vol); }
export function sfxChute() { if (!ctx) return; noise(0.6, 700, 0.5, 0.5); tone(90, 0.4, 0.3, 'sine', 0.6); }
export function sfxKill() { if (!ctx) return; tone(523, 0.12, 0.25, 'triangle'); tone(784, 0.18, 0.25, 'triangle', 1, 0.1); tone(1046, 0.3, 0.2, 'triangle', 1, 0.2); }
export function sfxAlarm() { if (!ctx) return; for (let i = 0; i < 3; i++) tone(700, 0.18, 0.18, 'square', 0.8, i * 0.3); }
export function sfxLand() { if (!ctx) return; noise(0.25, 250, 1, 0.6); }
