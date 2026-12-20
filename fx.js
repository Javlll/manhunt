// Sounds, pixel cats, the "tribute caught" animation and the live gas map.
import { centroid } from './geo.js?v=25';

// ---------- sound: real <audio> plays even when Web Audio is muted ----------
const SR = 22050;
const urls = {};
const A = typeof Audio !== 'undefined' ? new Audio() : null;
if (A) { A.setAttribute('playsinline', ''); A.preload = 'auto'; }
try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) {}

function wavUrl(samples) {
  const n = samples.length, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
  const w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, SR, true);
  v.setUint32(28, SR * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i])) * 32000, true);
  return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
}
function tone(out, start, dur, f, vol, shape = 'square') {
  const s0 = Math.floor(start * SR), n = Math.floor(dur * SR);
  for (let i = 0; i < n && s0 + i < out.length; i++) {
    const t = i / SR, env = Math.min(1, i / 200) * Math.exp(-3 * t / dur);
    const ph = (t * f) % 1;
    const x = shape === 'square' ? (ph < 0.5 ? 1 : -1) * 0.6 + Math.sin(2 * Math.PI * f * 2 * t) * 0.2 : Math.sin(2 * Math.PI * f * t);
    out[s0 + i] += x * vol * env;
  }
}
const SOUNDS = {
  silent: () => new Float32Array(SR / 10),
  jingle: () => {
    const E = 659, G = 784, C = 523, D = 587, q = 0.22, out = new Float32Array(SR * 6.4);
    const song = [E, E, [E, 2], E, E, [E, 2], E, G, [C, 1.5], [D, 0.5], [E, 4]];
    let t = 0;
    for (let rep = 0; rep < 2; rep++) for (const n of song) {
      const [f, len] = Array.isArray(n) ? n : [n, 1];
      tone(out, t, q * len * 0.95, f, 0.5); tone(out, t, q * len * 0.95, f / 2, 0.25, 'sine');
      t += q * len;
    }
    return out;
  },
  cannon: () => {
    const out = new Float32Array(SR * 2.6);
    let lp = 0;
    for (let i = 0; i < out.length; i++) {
      const t = i / SR;
      lp += (Math.random() * 2 - 1 - lp) * 0.06;
      const boom = Math.sin(2 * Math.PI * (48 - 18 * t) * t) * Math.exp(-2.2 * t) * 0.9 + lp * Math.exp(-3 * t) * 1.6;
      const echo = t > 0.45 ? (Math.sin(2 * Math.PI * 40 * (t - 0.45)) * Math.exp(-3 * (t - 0.45)) * 0.35) : 0;
      out[i] = boom + echo;
    }
    return out;
  },
  alarm: () => { const out = new Float32Array(SR * 1.6); for (let k = 0; k < 4; k++) { tone(out, k * 0.4, 0.18, 880, 0.55); tone(out, k * 0.4 + 0.2, 0.18, 660, 0.55); } return out; },
  reveal: () => { const out = new Float32Array(SR * 1.8); for (let k = 0; k < 3; k++) { tone(out, k * 0.55, 0.22, 1046, 0.6); tone(out, k * 0.55 + 0.25, 0.22, 784, 0.6); } return out; },
  tribute: () => {
    const out = new Float32Array(SR * 4.4);
    const notes = [[392, 0, 0.9], [392, 0.95, 0.45], [440, 1.45, 0.45], [349, 1.95, 1.6], [262, 0, 3.6]];
    for (const [fq, st, d] of notes) { tone(out, st + 0.2, d, fq, 0.32, 'sine'); tone(out, st + 0.2, d, fq * 2, 0.08, 'sine'); }
    return out;
  },
  ding: () => { const out = new Float32Array(SR * 0.9); tone(out, 0, 0.18, 988, 0.5); tone(out, 0.2, 0.18, 1319, 0.5); tone(out, 0.4, 0.4, 1568, 0.5); return out; },
};
function url(kind) { return urls[kind] || (urls[kind] = wavUrl(SOUNDS[kind]())); }
let unlocked = false;
export function unlockSound() {
  if (unlocked || !A) return;
  unlocked = true;
  try { A.src = url('silent'); A.play().then(() => A.pause()).catch(() => { unlocked = false; }); } catch (e) { unlocked = false; }
}
// hiders' phones stay silent so they never give away their spot (Jingle Bells and the caught cannon are the exceptions)
let quiet = () => false;
export function setQuiet(fn) { quiet = fn; }
export function play(kind) {
  // Jingle Bells, the caught cannon and the reveal alarm always play; everything else stays quiet for hiders
  if (!A || (!['jingle', 'cannon', 'reveal'].includes(kind) && quiet())) return;
  try { A.pause(); A.src = url(kind); A.currentTime = 0; A.volume = 1; A.play().catch(() => {}); } catch (e) {}
}

// ---------- three pixel-art fat cats that take turns ----------
const CAT = [
  '....o..........o....',
  '...oso........oso...',
  '...osso......osso...',
  '..obbbsoooooosbbbo..',
  '..obbbbsbbbbsbbbbo..',
  '.obbeebbbbbbbbeebbo.',
  '.obbewbbbbbbbbewbbo.',
  '.obbbbbbbppbbbbbbbo.',
  '.obbbbbbmbbmbbbbbbo.',
  'obbbbbbllllllbbbbbbo',
  'obbbbbllllllllbbbbbo',
  'obbbbbllllllllbbbbbo',
  'obbbbbllllllllbbbbbo',
  '.obbbbbllllllbbbbbo.',
  '..oobbbbbbbbbbbboo..',
  '....oooooooooooo....',
];
export const CATS = [
  { name: 'CHONK', pal: { o: '#2B1606', b: '#F4A340', s: '#C46E1A', l: '#FFE3B8', e: '#1B1B1B', w: '#FFFFFF', p: '#FF8FA3', m: '#2B1606' } },
  { name: 'SIR LOAF', pal: { o: '#22242E', b: '#9AA0B5', s: '#6E7488', l: '#E8EAF2', e: '#1B1B1B', w: '#FFFFFF', p: '#FF8FA3', m: '#22242E' } },
  { name: 'BIG MAMA', pal: { o: '#0B0B12', b: '#2B2B3A', s: '#2B2B3A', l: '#F4F1FF', e: '#FFD23F', w: '#0B0B12', p: '#FF8FA3', m: '#0B0B12' } },
];
export function catSvg(i, size = 180) {
  const c = CATS[i % CATS.length];
  const px = [];
  CAT.forEach((row, y) => [...row].forEach((ch, x) => { if (ch !== '.') px.push(`<rect x="${x}" y="${y}" width="1.02" height="1.02" fill="${c.pal[ch]}"></rect>`); }));
  return `<svg viewBox="0 0 20 16" width="${size}" height="${size * 0.8}" shape-rendering="crispEdges" role="img" aria-label="Pixel art fat cat named ${c.name}">${px.join('')}</svg>`;
}

// ---------- "tribute caught": cannon, night sky, face projected into the sky ----------
const queue = [];
let showing = false;
let starsCss = null;
function stars() {
  if (starsCss) return starsCss;
  const pts = [];
  for (let k = 0; k < 90; k++) pts.push(`${Math.round(Math.random() * 100)}vw ${Math.round(Math.random() * 70)}vh 0 ${Math.random() < 0.15 ? 1 : 0}px rgba(255,255,255,${(0.35 + Math.random() * 0.65).toFixed(2)})`);
  return (starsCss = pts.join(','));
}
export function fallen({ name, by, avatar, initials, team, round }) {
  queue.push({ name, by, avatar, initials, team, round });
  if (!showing) next();
}
function next() {
  const item = queue.shift();
  let el = document.getElementById('fallen');
  if (!item) { showing = false; if (el) el.hidden = true; return; }
  showing = true;
  if (!el) { el = document.createElement('div'); el.id = 'fallen'; document.body.appendChild(el); }
  const face = item.avatar ? `<img src="${item.avatar}" alt="">` : `<div class="fallen-init">${item.initials}</div>`;
  el.innerHTML = `<div class="fallen-boom"></div>
    <div class="fallen-sky"><div class="fallen-stars" style="box-shadow:${stars()}"></div>
      <div class="fallen-proj"><div class="fallen-face">${face}<div class="fallen-scan"></div></div>
        ${item.team ? `<p class="fallen-team">${item.team}</p>` : ''}<p class="fallen-name">${item.name}</p>
        <p class="fallen-by">${item.by ? 'caught by ' + item.by : ''}${item.round ? ' · round ' + item.round : ''}</p></div>
      <svg class="fallen-trees" viewBox="0 0 400 80" preserveAspectRatio="none" aria-hidden="true"><path d="M0 80 L0 52 L14 30 L22 46 L34 18 L46 44 L58 26 L70 50 L84 22 L96 48 L110 34 L122 54 L136 20 L150 46 L162 30 L176 52 L190 16 L204 44 L216 28 L230 50 L244 24 L258 46 L270 34 L284 54 L298 22 L312 48 L324 30 L338 50 L352 18 L366 44 L378 32 L392 50 L400 40 L400 80 Z" fill="#05040A"></path></svg>
    </div>`;
  el.hidden = false;
  play('cannon');
  if (navigator.vibrate) navigator.vibrate([500, 200, 150]);
  setTimeout(() => play('tribute'), 1500);
  setTimeout(next, 7600);
}

// ---------- live gas map ----------
export function gasMapHtml(zone, until, elapsed = 0, scale = 0.75) {
  const lats = zone.map((p) => p.lat), lngs = zone.map((p) => p.lng);
  const box = { minLat: Math.min(...lats), maxLat: Math.max(...lats), minLng: Math.min(...lngs), maxLng: Math.max(...lngs) };
  const W = 300, H = 210, pad = 14;
  const sx = (W - 2 * pad) / (box.maxLng - box.minLng || 1), sy = (H - 2 * pad) / (box.maxLat - box.minLat || 1);
  const k = Math.min(sx, sy * 0.79);
  const proj = (p) => [pad + (p.lng - box.minLng) * k + ((W - 2 * pad) - (box.maxLng - box.minLng) * k) / 2, H - pad - (p.lat - box.minLat) * k / 0.79 - ((H - 2 * pad) - (box.maxLat - box.minLat) * k / 0.79) / 2];
  const pts = zone.map((p) => proj(p).map((n) => n.toFixed(1)).join(',')).join(' ');
  const [cx, cy] = proj(centroid(zone));
  window.__gasProj = proj;
  return `<div class="card gasmap"><div class="row between"><p class="label coral">GAS! ZONE SHRINKING</p><p class="label gold" data-clock="until:${until}"></p></div>
    <svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Map: the safe zone is shrinking, your dot shows where you are">
      <defs><pattern id="gasp" width="8" height="8" patternUnits="userSpaceOnUse"><rect width="8" height="8" fill="#2E5C2A"></rect><rect width="4" height="4" fill="#3F7A36"></rect></pattern></defs>
      <polygon points="${pts}" fill="url(#gasp)" stroke="#5EE6A8" stroke-width="2" stroke-dasharray="5 4" opacity="0.9"></polygon>
      <g class="gas-safe" style="transform-origin:${cx.toFixed(1)}px ${cy.toFixed(1)}px;--gs:${scale};animation-delay:-${Math.min(45, elapsed).toFixed(1)}s">
        <polygon points="${pts}" fill="#15112D" stroke="#FFD23F" stroke-width="3"></polygon></g>
      <circle data-gasme r="6" cx="-20" cy="-20" fill="#FF6B6B" stroke="#000" stroke-width="2"></circle>
    </svg>
    <p class="muted">The gold line closes in slowly. Stay inside it. Green is gas. Red dot = you.</p></div>`;
}
export function updateGasMap(loc) {
  const dot = document.querySelector('[data-gasme]');
  if (!dot || !loc || !window.__gasProj) return;
  const [x, y] = window.__gasProj(loc);
  dot.setAttribute('cx', x.toFixed(1)); dot.setAttribute('cy', y.toFixed(1));
}

// ---------- Hot Feet map: your bigger zone, then gas slowly filling it back ----------
function projector(polys, W, H, pad) {
  const all = polys.flat();
  const lats = all.map((p) => p.lat), lngs = all.map((p) => p.lng);
  const b = { a: Math.min(...lats), A: Math.max(...lats), o: Math.min(...lngs), O: Math.max(...lngs) };
  const k = Math.min((W - 2 * pad) / (b.O - b.o || 1), ((H - 2 * pad) / (b.A - b.a || 1)) * 0.79);
  const ox = (W - (b.O - b.o) * k) / 2, oy = (H - (b.A - b.a) * k / 0.79) / 2;
  return (p) => [ox + (p.lng - b.o) * k, H - oy - (p.lat - b.a) * k / 0.79];
}
function scaled(poly, f) { const c = centroid(poly); return poly.map((p) => ({ lat: c.lat + (p.lat - c.lat) * f, lng: c.lng + (p.lng - c.lng) * f })); }
export function hotFeetMapHtml(zone, e, now, bigMs) {
  const W = 300, H = 220;
  const outer = scaled(zone, 1.5);
  const proj = projector([outer], W, H, 10);
  const pts = (poly) => poly.map((p) => proj(p).map((n) => n.toFixed(1)).join(',')).join(' ');
  const [cx, cy] = proj(centroid(zone));
  const bigEnd = e.t + bigMs, shrinking = now >= bigEnd;
  const shrinkDur = (e.until - bigEnd) / 1000, into = Math.max(0, (now - bigEnd) / 1000);
  window.__gasProj = proj;
  return `<div class="card gasmap" style="border-color:${shrinking ? 'var(--coral)' : 'var(--cyan)'}">
    <div class="row between"><p class="label ${shrinking ? 'coral' : 'cyan'}">${shrinking ? 'HOT FEET: GAS FILLING BACK IN' : 'HOT FEET: YOUR ZONE IS BIGGER'}</p>
      <p class="label gold" data-clock="until:${shrinking ? e.until : bigEnd}"></p></div>
    <svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Map: your bigger Hot Feet zone around the normal park zone">
      <defs><pattern id="gasp2" width="8" height="8" patternUnits="userSpaceOnUse"><rect width="8" height="8" fill="#2E5C2A"></rect><rect width="4" height="4" fill="#3F7A36"></rect></pattern></defs>
      ${shrinking ? `<polygon points="${pts(outer)}" fill="url(#gasp2)" stroke="#5EE6A8" stroke-width="2" stroke-dasharray="5 4"></polygon>` : ''}
      <g class="${shrinking ? 'hf-shrink' : ''}" style="transform-origin:${cx.toFixed(1)}px ${cy.toFixed(1)}px;${shrinking ? `animation-duration:${shrinkDur.toFixed(1)}s;animation-delay:-${into.toFixed(1)}s` : ''}">
        <polygon points="${pts(outer)}" fill="#15112D" stroke="#4CC9F0" stroke-width="3"></polygon></g>
      <polygon points="${pts(zone)}" fill="none" stroke="#FFD23F" stroke-width="2" stroke-dasharray="6 5"></polygon>
      <circle data-gasme r="6" cx="-20" cy="-20" fill="#FF6B6B" stroke="#000" stroke-width="2"></circle>
    </svg>
    <p class="muted">${shrinking ? 'Green gas is filling your extra space. Get back inside the gold dashed line before it closes.' : 'Blue line = your zone. Gold dashed line = normal zone. Red dot = you.'}</p></div>`;
}


// ---------- real satellite map of the park (Esri tiles drawn as plain <img>s, so it survives re-renders) ----------
const TILE = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile';
function wx(lng, z) { return ((lng + 180) / 360) * 256 * 2 ** z; }
function wy(lat, z) { const s = Math.sin((lat * Math.PI) / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 256 * 2 ** z; }
const escS = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// pts: [{lat,lng,name,dist}], me: {lat,lng} or null
export function parkMapHtml({ zone, jail, pts = [], me = null, color = '#5EE6A8', W = 300, H = 300 }) {
  const all = [...zone, ...pts, ...(me ? [me] : [])];
  const lat0 = Math.min(...all.map((p) => p.lat)), lat1 = Math.max(...all.map((p) => p.lat));
  const lng0 = Math.min(...all.map((p) => p.lng)), lng1 = Math.max(...all.map((p) => p.lng));
  const pad = 26;
  let z = 18;
  while (z > 12 && (wx(lng1, z) - wx(lng0, z) > W - 2 * pad || wy(lat0, z) - wy(lat1, z) > H - 2 * pad)) z--;
  const cx = (wx(lng0, z) + wx(lng1, z)) / 2, cy = (wy(lat0, z) + wy(lat1, z)) / 2;
  const left = cx - W / 2, top = cy - H / 2;
  const X = (p) => wx(p.lng, z) - left, Y = (p) => wy(p.lat, z) - top;
  let tiles = '';
  for (let tx = Math.floor(left / 256); tx <= Math.floor((left + W) / 256); tx++)
    for (let ty = Math.floor(top / 256); ty <= Math.floor((top + H) / 256); ty++)
      tiles += `<img src="${TILE}/${z}/${ty}/${tx}" alt="" draggable="false" style="position:absolute;left:${(tx * 256 - left).toFixed(1)}px;top:${(ty * 256 - top).toFixed(1)}px;width:256px;height:256px;max-width:none">`;
  const mpp = (156543.03 * Math.cos((jail.lat * Math.PI) / 180)) / 2 ** z;
  const jr = (jail.r || 20) / mpp;
  const poly = zone.map((p) => `${X(p).toFixed(1)},${Y(p).toFixed(1)}`).join(' ');
  const dot = (p, i) => {
    const x = X(p), y = Y(p), right = x > W * 0.6;
    return `<g><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="7" fill="${color}" stroke="#000" stroke-width="2.5"></circle>
      <text x="${(right ? x - 11 : x + 11).toFixed(1)}" y="${(y + 4).toFixed(1)}" text-anchor="${right ? 'end' : 'start'}" fill="#fff" stroke="#000" stroke-width="3" paint-order="stroke" font-size="12" font-family="Rubik,sans-serif" font-weight="700">${escS(p.name)}${p.dist != null ? ' · ' + Math.round(p.dist) + 'm' : ''}</text></g>`;
  };
  const meSvg = me ? `<g><circle cx="${X(me).toFixed(1)}" cy="${Y(me).toFixed(1)}" r="8" fill="#2E86FF" stroke="#fff" stroke-width="3"></circle>
      <text x="${X(me).toFixed(1)}" y="${(Y(me) - 13).toFixed(1)}" text-anchor="middle" fill="#fff" stroke="#000" stroke-width="3" paint-order="stroke" font-size="11" font-family="Rubik,sans-serif" font-weight="700">YOU</text></g>` : '';
  return `<div class="parkmap" style="position:relative;width:${W}px;height:${H}px;overflow:hidden;border:3px solid #000;border-radius:10px;background:#1a2a1a;align-self:center;flex:none">${tiles}
    <svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="position:absolute;inset:0" role="img" aria-label="Satellite map of the park with ${pts.length} players marked">
      <polygon points="${poly}" fill="rgba(255,210,63,.08)" stroke="#FFD23F" stroke-width="3"></polygon>
      <circle cx="${X(jail).toFixed(1)}" cy="${Y(jail).toFixed(1)}" r="${Math.max(4, jr).toFixed(1)}" fill="rgba(76,201,240,.3)" stroke="#4CC9F0" stroke-width="2"></circle>
      <text x="${X(jail).toFixed(1)}" y="${(Y(jail) + 4).toFixed(1)}" text-anchor="middle" fill="#fff" stroke="#000" stroke-width="3" paint-order="stroke" font-size="10" font-family="Rubik,sans-serif" font-weight="700">JAIL</text>
      ${meSvg}${pts.map(dot).join('')}</svg>
    <span style="position:absolute;right:4px;bottom:2px;font-size:9px;color:#fff;text-shadow:0 0 2px #000">Imagery © Esri</span></div>`;
}
