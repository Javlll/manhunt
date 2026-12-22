// Sounds, pixel cats, the "tribute caught" animation and the live gas map.
import { centroid } from './geo.js?v=57';

// ---------- sound: real <audio> plays even when Web Audio is muted ----------
const SR = 22050;
const urls = {};
const A = typeof Audio !== 'undefined' ? new Audio() : null;
if (A) { A.setAttribute('playsinline', ''); A.preload = 'auto'; }
// 'playback' = loud, even with the silent switch on. But iPhones refuse to turn the mic on in that mode,
// so the mic gets 'play-and-record' while it's open, and we go back to 'playback' only after it's closed (switching earlier kills the mic).
function audioMode(m) { try { if (navigator.audioSession) navigator.audioSession.type = m; } catch (e) {} }
audioMode('playback');
export async function openMedia(want) {
  const gum = () => navigator.mediaDevices.getUserMedia(want);
  if (!want.audio) return gum();
  let err;
  for (const m of ['play-and-record', 'auto']) {
    audioMode(m);
    try { return await gum(); } catch (e) { err = e; if (e?.name === 'NotAllowedError' && !/audio ?session|capture ?device/i.test(e.message || '')) break; }
  }
  audioMode('playback'); throw err;
}
export function closeMedia(stream) { stream?.getTracks().forEach((t) => t.stop()); audioMode('playback'); }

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
  gaswarn: () => { const out = new Float32Array(SR * 0.7); tone(out, 0, 0.2, 740, 0.22, 'sine'); tone(out, 0.24, 0.4, 988, 0.22, 'sine'); return out; },
  free: () => { const out = new Float32Array(SR * 1.9); [523, 659, 784, 1046].forEach((f, k) => tone(out, k * 0.16, 0.15, f, 0.55)); [784, 1046].forEach((f, k) => tone(out, 0.75 + k * 0.18, k ? 0.8 : 0.16, f, 0.6)); return out; },
  gong: () => { // big metal plate: a thump, then a pile of off-key rings that fade slowly
    const out = new Float32Array(SR * 2.8), R = [[98, 0.5, 1.3], [146, 0.34, 1.6], [203, 0.3, 1.9], [277, 0.24, 2.3], [361, 0.18, 2.9], [489, 0.13, 3.8], [652, 0.09, 5]];
    for (let i = 0; i < out.length; i++) {
      const t = i / SR; let x = 0;
      for (const [f, a, d] of R) x += a * Math.sin(2 * Math.PI * f * t * (1 - 0.012 * t) + 0.6 * Math.sin(2 * Math.PI * 4.5 * t)) * Math.exp(-d * t);
      out[i] = (x + (Math.random() * 2 - 1) * 0.5 * Math.exp(-45 * t)) * Math.min(1, i / 60) * 0.6;
    }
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
  if (!A || (!['jingle', 'cannon', 'reveal', 'gaswarn', 'free'].includes(kind) && quiet())) return;
  try { A.pause(); A.src = url(kind); A.currentTime = 0; A.volume = 1; A.play().catch(() => {}); } catch (e) {}
}

// sound test: same player the game uses, but it tells us if the phone refused to play it
export async function playTest(kind) {
  if (!A) return false;
  try { A.pause(); A.src = url(kind); A.currentTime = 0; A.volume = 1; await A.play(); unlocked = true; return true; } catch (e) { return false; }
}
export function stopSound() { try { A?.pause(); } catch (e) {} }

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

// ---------- three pixel-art dogs for the "you're all free" screen, they take turns ----------
export const DOGS = [
  { name: 'SIR BARKS', pal: { o: '#2B1606', b: '#C98A4B', s: '#7A4A21', l: '#FFF1DC', e: '#1B1B1B', w: '#FFFFFF', n: '#1B1B1B', t: '#FF6F91', c: '#D7263D', g: '#FFD23F', x: '#1B1B1B' }, art: [
    '.....oooooooooo.....',
    '...oobbbbbbbbbboo...',
    '..osobbbbbbbbbboso..',
    '.ossobbbbbbbbbbosso.',
    '.ossobeebbbbeebosso.',
    '.ossobewbbbbwebosso.',
    '.ossobbllllllbbosso.',
    '.ossobllnnnnllbosso.',
    '.osooblloooollbooso.',
    '..oo.oblottolbo.oo..',
    '...ooooclttlcoooo...',
    '..obbbcccggcccbbbo..',
    '.obbbbllggggllbbbbo.',
    '.obbbbllllllllbbbbo.',
    '.obbobllllllllbobbo.',
    '.oooooooooooooooooo.',
  ] },
  { name: 'LONG JOHN', pal: { o: '#1C0F08', b: '#8A4B22', s: '#4E2811', l: '#D99A5B', e: '#0B0B12', w: '#FFFFFF', n: '#0B0B12', t: '#FF6F91', c: '#4CC9F0' }, art: [
    '......................oooo..',
    '.o...................obbbbo.',
    'obo.................osbbewbo',
    'obo.................osbbbbbn',
    'obo.................ossbblll',
    '.oboooooooooooooooooossbloot',
    '.obbbbbbbbbbbbbbbbbbbbsblot.',
    '.obbbbbbbbbbbbbbbbbbbccco...',
    '.obbbbbbbbbbbbbbbbbbbbbbo...',
    '.obllllllllllllllllllllbo...',
    '..oooooooooooooooooooooo....',
    '..obo.obo........obo.obo....',
    '..ooo.ooo........ooo.ooo....',
  ] },
  { name: 'MEATBALL', pal: { o: '#241A12', b: '#E8C48E', s: '#4A3728', l: '#FFF1DC', e: '#0B0B12', w: '#FFFFFF', n: '#0B0B12', t: '#FF6F91' }, art: [
    '..oooo........oooo..',
    '.ossssoooooooosssso.',
    '.osssbbbbbbbbbbssso.',
    '.ossbbbsbbbbsbbbsso.',
    '.oobwwwwbbbbwweeboo.',
    '..oeewwwwsswwweewo..',
    '..oeewwwwbbwwwwwwo..',
    '..obwwwwsnnswwwwbo..',
    '..obbsssnnnnsssbbo..',
    '..obbssssssssssbbo..',
    '..obbbsoooooosbbbo..',
    '...obbbsottosbbbo...',
    '..oobbbbttttbbbboo..',
    '.obbbbllttttllbbbbo.',
    '.obbobllllllllbobbo.',
    '.oooooooooooooooooo.',
  ] },
];
export function dogSvg(i, size = 190) {
  const d = DOGS[i % DOGS.length], w = d.art[0].length, h = d.art.length, px = [];
  d.art.forEach((row, y) => [...row].forEach((ch, x) => { if (ch !== '.') px.push(`<rect x="${x}" y="${y}" width="1.02" height="1.02" fill="${d.pal[ch]}"></rect>`); }));
  return `<svg viewBox="0 0 ${w} ${h}" width="${Math.round((size * w) / 20)}" height="${Math.round((size * h) / 20)}" style="max-width:100%" shape-rendering="crispEdges" role="img" aria-label="Pixel art dog named ${d.name}">${px.join('')}</svg>`;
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
let fallenTimers = [];
function next() {
  fallenTimers.forEach(clearTimeout); fallenTimers = [];
  const item = queue.shift();
  let el = document.getElementById('fallen');
  if (!item) { showing = false; if (el) el.hidden = true; return; }
  showing = true;
  if (!el) { el = document.createElement('div'); el.id = 'fallen'; el.addEventListener('click', (ev) => { ev.stopPropagation(); if (showing) next(); }); document.body.appendChild(el); }
  fallenTimers.push(setTimeout(next, 7600)); // set first, so one bad photo can never jam the ones after it
  const face = item.avatar ? `<img src="${item.avatar}" alt="">` : `<div class="fallen-init">${item.initials}</div>`;
  el.innerHTML = `<div class="fallen-boom"></div>
    <div class="fallen-sky"><div class="fallen-stars" style="box-shadow:${stars()}"></div>
      <div class="fallen-proj"><div class="fallen-face">${face}<div class="fallen-scan"></div></div>
        ${item.team ? `<p class="fallen-team">${item.team}</p>` : ''}<p class="fallen-name">${item.name}</p>
        <p class="fallen-by">${item.by ? 'caught by ' + item.by : ''}${item.round ? ' · round ' + item.round : ''}</p></div><p class="fallen-skip">TAP TO SKIP</p>
      <svg class="fallen-trees" viewBox="0 0 400 80" preserveAspectRatio="none" aria-hidden="true"><path d="M0 80 L0 52 L14 30 L22 46 L34 18 L46 44 L58 26 L70 50 L84 22 L96 48 L110 34 L122 54 L136 20 L150 46 L162 30 L176 52 L190 16 L204 44 L216 28 L230 50 L244 24 L258 46 L270 34 L284 54 L298 22 L312 48 L324 30 L338 50 L352 18 L366 44 L378 32 L392 50 L400 40 L400 80 Z" fill="#05040A"></path></svg>
    </div>`;
  el.hidden = false;
  play('cannon');
  if (navigator.vibrate) navigator.vibrate([500, 200, 150]);
  fallenTimers.push(setTimeout(() => play('tribute'), 1500));
}

// ---------- real satellite map of the park (Esri tiles drawn as plain <img>s, so it survives re-renders) ----------
const TILE = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile';
function wx(lng, z) { return ((lng + 180) / 360) * 256 * 2 ** z; }
function wy(lat, z) { const s = Math.sin((lat * Math.PI) / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 256 * 2 ** z; }
const escS = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// shared satellite background: fits the given points into W x H, returns tiles + projection
function satBase(fitPts, W, H, pad = 26) {
  const lat0 = Math.min(...fitPts.map((p) => p.lat)), lat1 = Math.max(...fitPts.map((p) => p.lat));
  const lng0 = Math.min(...fitPts.map((p) => p.lng)), lng1 = Math.max(...fitPts.map((p) => p.lng));
  // smooth zoom: fit exactly, then draw the nearest real tile level stretched to that zoom
  const w0 = wx(lng1, 0) - wx(lng0, 0) || 1e-9, h0 = wy(lat0, 0) - wy(lat1, 0) || 1e-9;
  const zf = Math.min(19.3, Math.log2(Math.min((W - 2 * pad) / w0, (H - 2 * pad) / h0)));
  const z = Math.max(1, Math.min(19, Math.floor(zf)));
  const cx = (wx(lng0, zf) + wx(lng1, zf)) / 2, cy = (wy(lat0, zf) + wy(lat1, zf)) / 2;
  const left = cx - W / 2, top = cy - H / 2;
  const X = (p) => wx(p.lng, zf) - left, Y = (p) => wy(p.lat, zf) - top;
  const ts = 256 * 2 ** (zf - z);
  let tiles = '';
  for (let tx = Math.floor(left / ts); tx <= Math.floor((left + W) / ts); tx++)
    for (let ty = Math.floor(top / ts); ty <= Math.floor((top + H) / ts); ty++)
      tiles += `<img src="${TILE}/${z}/${ty}/${tx}" alt="" draggable="false" style="position:absolute;left:${(tx * ts - left).toFixed(1)}px;top:${(ty * ts - top).toFixed(1)}px;width:${(ts + 0.5).toFixed(1)}px;height:${(ts + 0.5).toFixed(1)}px;max-width:none">`;
  const mpp = (lat) => (156543.03 * Math.cos((lat * Math.PI) / 180)) / 2 ** zf;
  return { tiles, X, Y, mpp, z };
}
const ptsStr = (poly, X, Y) => poly.map((p) => `${X(p).toFixed(1)},${Y(p).toFixed(1)}`).join(' ');
function jailSvg(jail, X, Y, mpp) {
  if (!jail) return '';
  const jr = Math.max(4, (jail.r || 20) / mpp(jail.lat));
  return `<circle cx="${X(jail).toFixed(1)}" cy="${Y(jail).toFixed(1)}" r="${jr.toFixed(1)}" fill="rgba(76,201,240,.3)" stroke="#4CC9F0" stroke-width="2"></circle>
      <text x="${X(jail).toFixed(1)}" y="${(Y(jail) + 4).toFixed(1)}" text-anchor="middle" fill="#fff" stroke="#000" stroke-width="3" paint-order="stroke" font-size="10" font-family="Rubik,sans-serif" font-weight="700">JAIL</text>`;
}
const frame = (W, H, inner) => `<div class="parkmap" style="position:relative;width:${W}px;height:${H}px;overflow:hidden;border:3px solid #000;border-radius:10px;background:#1a2a1a;align-self:center;flex:none">${inner}
    <span style="position:absolute;right:4px;bottom:2px;font-size:9px;color:#fff;text-shadow:0 0 2px #000">Imagery © Esri</span></div>`;

// pts: [{lat,lng,name,dist}], me: {lat,lng} or null
export function parkMapHtml({ zone, jail, pts = [], me = null, color = '#5EE6A8', W = 300, H = 300, areas = [] }) {
  const { tiles, X, Y, mpp } = satBase([...zone, ...pts, ...(me ? [me] : []), ...areas], W, H);
  const areaSvg = areas.map((a) => `<circle cx="${X(a).toFixed(1)}" cy="${Y(a).toFixed(1)}" r="${(a.r / mpp(a.lat)).toFixed(1)}" fill="${a.fill || 'rgba(255,107,107,.3)'}" stroke="${a.stroke || '#FF6B6B'}" stroke-width="3" stroke-dasharray="7 5"></circle>${a.label ? `<text x="${X(a).toFixed(1)}" y="${(Y(a) + 4).toFixed(1)}" text-anchor="middle" fill="#fff" stroke="#000" stroke-width="3" paint-order="stroke" font-size="12" font-family="Rubik,sans-serif" font-weight="700">${escS(a.label)}</text>` : ''}`).join('');
  const dot = (p) => {
    const x = X(p), y = Y(p), right = x > W * 0.6;
    return `<g><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="7" fill="${p.color || color}" stroke="#000" stroke-width="2.5"></circle>
      <text x="${(right ? x - 11 : x + 11).toFixed(1)}" y="${(y + 4).toFixed(1)}" text-anchor="${right ? 'end' : 'start'}" fill="#fff" stroke="#000" stroke-width="3" paint-order="stroke" font-size="12" font-family="Rubik,sans-serif" font-weight="700">${escS(p.name)}${p.dist != null ? ' · ' + Math.round(p.dist) + 'm' : ''}</text></g>`;
  };
  const meSvg = me ? `<g><circle cx="${X(me).toFixed(1)}" cy="${Y(me).toFixed(1)}" r="8" fill="#2E86FF" stroke="#fff" stroke-width="3"></circle>
      <text x="${X(me).toFixed(1)}" y="${(Y(me) - 13).toFixed(1)}" text-anchor="middle" fill="#fff" stroke="#000" stroke-width="3" paint-order="stroke" font-size="11" font-family="Rubik,sans-serif" font-weight="700">YOU</text></g>` : '';
  return frame(W, H, `${tiles}<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="position:absolute;inset:0" role="img" aria-label="Satellite map of the park with ${pts.length} players marked">
      <polygon points="${ptsStr(zone, X, Y)}" fill="rgba(255,210,63,.08)" stroke="#FFD23F" stroke-width="3"></polygon>
      ${jailSvg(jail, X, Y, mpp)}${areaSvg}${meSvg}${pts.map(dot).join('')}</svg>`);
}

// ---------- round over: the way back to the play structure. The map is drawn once, only the dots move ----------
export function backMapHtml({ zone, jail, start, W = 300, H = 300 }) {
  const { tiles, X, Y, mpp } = satBase([...zone, start], W, H, 16);
  window.__back = { X, Y, W, H };
  const x = X(start), y = Y(start), left = x > W * 0.55;
  return frame(W, H, `${tiles}<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="position:absolute;inset:0" role="img" aria-label="Satellite map of the park with everyone and the play structure marked">
      <polygon points="${ptsStr(zone, X, Y)}" fill="rgba(255,210,63,.06)" stroke="#FFD23F" stroke-width="2"></polygon>
      ${jailSvg(jail, X, Y, mpp)}
      <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="20" fill="rgba(94,230,168,.35)" stroke="#5EE6A8" stroke-width="3" stroke-dasharray="6 4"></circle>
      <path d="M0 -11 L3 -4 L11 -3 L5 2 L7 10 L0 6 L-7 10 L-5 2 L-11 -3 L-3 -4 Z" transform="translate(${x.toFixed(1)} ${y.toFixed(1)})" fill="#5EE6A8" stroke="#000" stroke-width="2"></path>
      <text x="${(x + (left ? -26 : 26)).toFixed(1)}" y="${(y + 30).toFixed(1)}" text-anchor="${left ? 'end' : 'start'}" fill="#5EE6A8" stroke="#000" stroke-width="4" paint-order="stroke" font-size="13" font-family="Rubik,sans-serif" font-weight="700">PLAY STRUCTURE</text>
      <g data-backdots></g></svg>`);
}
export function updateBackMap(dots) {
  const g = window.__back, el = document.querySelector('[data-backdots]');
  if (!g || !el) return;
  const used = []; // names of people standing together get spread out instead of piling up
  const html = dots.map((p) => {
    const x = Math.max(9, Math.min(g.W - 9, g.X(p))), y = Math.max(9, Math.min(g.H - 9, g.Y(p))), left = x > g.W * 0.6;
    let ly = y + 4;
    if (p.name) { for (let k = 0; k < 12 && used.some((u) => Math.abs(u.y - ly) < 14 && Math.abs(u.x - x) < 95); k++) ly += 14; used.push({ x, y: ly }); }
    const label = p.name ? `<text x="${(x + (left ? -12 : 12)).toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="${left ? 'end' : 'start'}" fill="#fff" stroke="#000" stroke-width="3" paint-order="stroke" font-size="13" font-family="Rubik,sans-serif" font-weight="700">${escS(p.name)}</text>` : '';
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${p.r || 7}" fill="${p.color}" stroke="${p.me ? '#fff' : '#000'}" stroke-width="2.5"></circle>${label}`;
  }).join('');
  if (el.__h !== html) { el.__h = html; el.innerHTML = html; }
}

// ---------- gas maps (Gas perk + Hot Feet) on the same satellite view ----------
// The safe line is redrawn a few times a second from the clock, so it works on every phone.
function scaledAround(poly, c, f) { return poly.map((p) => ({ lat: c.lat + (p.lat - c.lat) * f, lng: c.lng + (p.lng - c.lng) * f })); }
let gasTimer = null;
function gasLoop() {
  const g = window.__gas;
  const el = document.querySelector('[data-gaspath]');
  if (!g || !el) { clearInterval(gasTimer); gasTimer = null; return; }
  const t = Math.min(1, Math.max(0, (Date.now() - g.start) / (g.dur * 1000)));
  const f = g.from + (g.to - g.from) * t;
  const safe = scaledAround(g.zone, g.c, f);
  const outer = g.outer || g.zone;
  const d = (poly) => 'M' + poly.map((p) => `${g.X(p).toFixed(1)},${g.Y(p).toFixed(1)}`).join('L') + 'Z';
  el.setAttribute('d', Date.now() < g.start ? '' : d(outer) + d(safe));
  const sl = document.querySelector('[data-gassafe]'); if (sl) sl.setAttribute('points', ptsStr(safe, g.X, g.Y));
}
function startGas(state) {
  window.__gas = state;
  if (!gasTimer) gasTimer = setInterval(gasLoop, 250);
  setTimeout(gasLoop, 0);
}
// Gold line = where it's safe (it doesn't move). Green gas rolls in from the edges until it reaches it.
export function gasMapHtml(zone, until, elapsed = 0, scale = 0.75, opts = {}) {
  const W = 300, H = 280, c = centroid(zone);
  const { tiles, X, Y, mpp } = satBase(zone, W, H, 18);
  startGas({ zone, c, X, Y, start: Date.now() - elapsed * 1000, from: 1, to: scale, dur: opts.dur || 25 });
  return `<div class="card gasmap"><div class="row between"><p class="label coral">${opts.seeker ? 'GAS IS ON' : 'GAS! GET INSIDE THE GOLD LINE'}</p><p class="label gold" data-clock="until:${until}"></p></div>
    ${opts.strip != null ? `<div data-gasstrip>${opts.strip}</div>` : ''}
    ${frame(W, H, `${tiles}<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="position:absolute;inset:0" role="img" aria-label="Satellite map: the gold line is the safe zone, red dot is you">
      <path data-gaspath fill="rgba(94,230,168,.5)" fill-rule="evenodd" stroke="none"></path>
      <polygon points="${ptsStr(zone, X, Y)}" fill="none" stroke="#5EE6A8" stroke-width="2" stroke-dasharray="5 4"></polygon>
      <polygon points="${ptsStr(scaledAround(zone, c, scale), X, Y)}" fill="none" stroke="#FFD23F" stroke-width="3"></polygon>
      ${jailSvg(opts.jail, X, Y, mpp)}<g data-gasexp></g>
      <circle data-gasme r="7" cx="-20" cy="-20" fill="#FF6B6B" stroke="#000" stroke-width="2.5"></circle></svg>`)}
    <p class="muted">Gold line = safe. Green = gas. Red dot = you.${opts.seeker ? ' Yellow dots = hiders stuck in the gas.' : ''}</p></div>`;
}
export function updateGasMap(loc, stuck = []) {
  const dot = document.querySelector('[data-gasme]'), g = window.__gas;
  if (!dot || !g) return;
  if (loc) { dot.setAttribute('cx', g.X(loc).toFixed(1)); dot.setAttribute('cy', g.Y(loc).toFixed(1)); }
  const ex = document.querySelector('[data-gasexp]');
  if (!ex) return;
  const html = stuck.map((p) => {
    const x = Math.max(8, Math.min(292, g.X(p))), y = Math.max(8, Math.min(272, g.Y(p))), left = x > 200;
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="7" fill="#FFD23F" stroke="#000" stroke-width="2.5"></circle><text x="${(x + (left ? -11 : 11)).toFixed(1)}" y="${(y + 4).toFixed(1)}" text-anchor="${left ? 'end' : 'start'}" fill="#fff" stroke="#000" stroke-width="3" paint-order="stroke" font-size="13" font-family="Rubik,sans-serif" font-weight="700">${escS(p.name)}</text>`;
  }).join('');
  if (ex.__h !== html) { ex.__h = html; ex.innerHTML = html; }
}
export function hotFeetMapHtml(zone, e, now, bigMs, opts = {}) {
  const W = 300, H = 280, c = centroid(zone);
  const outer = scaledAround(zone, c, 1.5);
  const { tiles, X, Y, mpp } = satBase(outer, W, H, 14);
  const bigEnd = e.t + bigMs, shrinking = now >= bigEnd;
  startGas({ zone, outer, c, X, Y, start: bigEnd, from: 1.5, to: 1, dur: opts.dur || (e.until - bigEnd) / 1000 });
  return `<div class="card gasmap" style="border-color:${shrinking ? 'var(--coral)' : 'var(--cyan)'}">
    <div class="row between"><p class="label ${shrinking ? 'coral' : 'cyan'}">${shrinking ? 'HOT FEET: GAS FILLING BACK IN' : 'HOT FEET: YOUR ZONE IS BIGGER'}</p>
      <p class="label gold" data-clock="until:${shrinking ? e.until : bigEnd}"></p></div>
    ${frame(W, H, `${tiles}<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="position:absolute;inset:0" role="img" aria-label="Satellite map: your bigger Hot Feet zone around the normal zone">
      <path data-gaspath fill="rgba(94,230,168,.5)" fill-rule="evenodd" stroke="none"></path>
      <polygon data-gassafe points="${ptsStr(outer, X, Y)}" fill="none" stroke="#4CC9F0" stroke-width="3"></polygon>
      <polygon points="${ptsStr(zone, X, Y)}" fill="none" stroke="#FFD23F" stroke-width="2" stroke-dasharray="6 5"></polygon>
      ${jailSvg(opts.jail, X, Y, mpp)}
      <circle data-gasme r="7" cx="-20" cy="-20" fill="#FF6B6B" stroke="#000" stroke-width="2.5"></circle></svg>`)}
    <p class="muted">${shrinking ? 'Green gas is filling your extra space. Get back inside the gold dashed line before it closes.' : 'Blue line = your zone. Gold dashed line = normal zone. Red dot = you.'}</p></div>`;
}
