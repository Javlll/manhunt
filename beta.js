// Videos: Confession Cam -> re-roll the perk you're holding, or plead your way out of jail. Plus the highlight reel.
// On in every room unless the host switches Videos off.
import * as P from './perks.js?v=57';
import * as FX from './fx.js?v=57';
import { question, dare } from './confess.js?v=57';

let C; // { S, esc, nameOf, now, render, toast, beep, phase, isHost, showReel, faceDetector, micResult }
// full quality (1080p) turns on once video storage is set up for the project: rooms/SETTINGS/hdVideo = true.
// Until then videos are smaller, so they can't fill up the game database.
let hd = false, aiKey = ''; // aiKey: set = the AI picker is on
const checkHd = async () => { try { hd = !!(await C.S.db.get('rooms/SETTINGS/hdVideo')) && !!C.S.db.files; } catch (e) {} try { aiKey = (await C.S.db.get('rooms/SETTINGS/ai'))?.key || ''; } catch (e) {} };
export function initBeta(ctx) { C = ctx; checkHd(); if (!timer) timer = setInterval(() => { flush(); autoJudge(); }, 15000); flush(); }
const $L = () => document.getElementById('layer');
const MAX_S = 60, MIN_S = 3;
const clockS = (s) => `${Math.floor(s / 60)}:${String(Math.max(0, Math.ceil(s % 60)) % 60).padStart(2, '0')}`;
export const clipRoom = (code) => `rooms/${code}clip`; // its own spot in the database, so the live game never downloads videos

// ---------- buttons that plug into the game ----------
export function rerollBtn() {
  const S = C.S, i = P.rerollInfo(S.room, S.pid, C.now());
  if (['Re-rolls are off', 'No perk to re-roll', 'Not right now', 'Only while seeking'].includes(i.why)) return '';
  const left = `${i.left} LEFT`;
  if (!i.why) return `<button class="btn cyan sm" data-act="reroll">🎥 DON'T LIKE IT? RE-ROLL · ${left}</button>`;
  if (i.why === 'cooldown') return `<button class="btn ghost sm" disabled>RE-ROLL IN <span data-clock="until:${i.readyAt}"></span> · ${left}</button>`;
  return `<button class="btn ghost sm" disabled>${C.esc(i.why.toUpperCase())}</button>`;
}
export function jailBtn() {
  const S = C.S, why = P.pleaInfo(S.room, S.pid, C.now());
  if (!why) return '<button class="btn" data-act="plead">🎥 RECORD A VIDEO, SPIN FOR FREEDOM</button><p class="muted" style="text-align:center;margin:0">5% chance you walk free. One try every 2 minutes.</p>';
  if (why === 'Not right now') return '';
  if (why === 'cooldown') return `<button class="btn ghost sm" disabled>FREEDOM SPIN IN <span data-clock="until:${P.pleaReadyAt(S.room, S.pid)}"></span></button>`;
  return `<button class="btn ghost sm" disabled>${C.esc(why.toUpperCase())}</button>`;
}
export function savingHtml() { return pending ? `<p class="label gold" style="text-align:center">SAVING ${pending} VIDEO${pending > 1 ? 'S' : ''}<span data-clip-pct>${pct ? ` · ${pct}%` : ''}</span>. KEEP THE APP OPEN</p>` : ''; }
// ---------- the GONG: while the reel plays, every phone gets a button. Half of them = next video ----------
// rooms/<CODE>/reel = { on, seq (goes up with every video), name, t (when it started), until, here: {pid: seq}, votes: {pid: seq} }
export const GONG_WAIT = 5000;
let playing = null; // set while THIS phone is the one playing the reel
export function gongState(reel, now) {
  if (!reel?.on || now > (reel.until || 0)) return null;
  const seq = reel.seq || 0, votes = seq ? Object.keys(reel.votes || {}).filter((p) => reel.votes[p] === seq) : [];
  const here = new Set([...Object.keys(reel.here || {}).filter((p) => reel.here[p] >= seq - 1), ...votes]); // phones that have the game open right now
  const need = Math.max(1, Math.ceil(here.size / 2));
  return { seq, name: reel.name || '', video: !!reel.t, opensAt: (reel.t || 0) + GONG_WAIT, open: !!reel.t && now >= reel.t + GONG_WAIT, votes: votes.length, need, hit: votes.length >= need, voted: (p) => votes.includes(p) };
}
const myGong = () => (C?.S?.room && !playing && !['hide', 'seek'].includes(C.phase()) ? gongState(C.S.room.reel, C.now()) : null);
export const gongOn = () => !!myGong();
export const gongSig = () => { const g = myGong(); return g ? [g.seq, g.open, g.video].join() : ''; };
let gongSeen = false;
export function gongTick() { // tells the TV phone "I'm here", so half means half of the phones that are really open
  const S = C?.S, g = myGong(); if (!g) { gongSeen = false; if (S) S.hereSeq = null; return; }
  if (!gongSeen) { gongSeen = true; window.scrollTo(0, 0); }
  if (!document.hidden && S.pid && S.room.reel.here?.[S.pid] !== g.seq && S.hereSeq !== g.seq) { S.hereSeq = g.seq; S.db.set(`rooms/${S.code}/reel/here/${S.pid}`, g.seq).catch(() => { S.hereSeq = null; }); }
}
export function gongCard() {
  const g = myGong(); if (!g) return '';
  const mine = g.voted(C.S.pid), out = g.video && g.hit;
  return `<div class="card gong-card"><p class="label gold">THE REEL IS PLAYING</p>
    <p class="big gong-who">${g.video ? C.esc(g.name) : 'PHOTOS FIRST'}</p>
    <button class="gong ${mine || out ? 'hit' : ''}" data-act="gong" ${g.open && !mine && !out ? '' : 'disabled'}>GONG</button>
    <p class="label ${g.votes ? 'coral' : ''}">${!g.video ? 'OPENS WHEN THE VIDEOS START' : out ? 'GONGED! NEXT VIDEO' : !g.open ? `OPENS IN <span data-clock="until:${g.opensAt}"></span>` : `${g.votes} OF ${g.need} VOTES`}</p>
    <p class="soft">${g.video && !mine ? 'Boring? Vote to skip it.' : mine ? 'You voted to skip this one.' : 'Watch the TV.'}</p></div>`;
}
async function hitGong() {
  const S = C.S, g = myGong(); if (!g?.open || g.voted(S.pid)) return;
  if (navigator.vibrate) navigator.vibrate(60);
  try { await S.db.set(`rooms/${S.code}/reel/votes/${S.pid}`, g.seq); } catch (e) { C.toast('No signal. Try again'); }
}
export function lobbyCard() {
  const S = C.S, reel = C.isHost() && (S.room.round?.n || 0) > 0 && !['hide', 'seek'].includes(C.phase()) ? `<button class="btn cyan" data-act="play-reel">PLAY THE HIGHLIGHT REEL</button>${ai.total ? `<p class="muted" style="text-align:center;margin:-4px 0 0" data-ai-line>${aiLine()}</p>` : ''}` : '';
  if (!S.room.settings?.beta) return savingHtml() + reel;
  return `<div class="card" style="border-color:var(--gold)"><p class="label gold">TEST ROOM · NOT THE PARTY ROOM</p><p class="soft">Fast timers and a Test Bot, so you can try things alone.</p>${savingHtml()}${reel}</div>`;
}
export async function action(act) {
  const S = C.S;
  if (act === 'reroll') { startReroll(); return true; }
  if (act === 'plead') { startPlea(); return true; }
  if (act === 'play-reel') { openReel(S.db, S.code); return true; }
  if (act === 'gong') { hitGong(); return true; }
  return false;
}
function startReroll() {
  const S = C.S, i = P.rerollInfo(S.room, S.pid, C.now());
  if (i.why) { C.toast(i.why === 'cooldown' ? 'Wait a minute between re-rolls' : i.why); return; }
  const role = S.room.state[S.pid].role;
  confess({ role, kind: 'reroll', title: 'RE-ROLL YOUR PERK', onDone: async () => {
    const r = await P.reroll(S.db, S.code, S.pid);
    if (r.ok) C.showReel(role, r.perk); else C.toast(`${r.reason}. Your video still made the reel`);
  } });
}
function startPlea() {
  const S = C.S, why = P.pleaInfo(S.room, S.pid, C.now());
  if (why) { C.toast(why === 'cooldown' ? 'One try every 2 minutes' : why); return; }
  confess({ role: 'jail', kind: 'jail', title: 'PLEAD YOUR CASE', onDone: () => {
    if (S.room?.state?.[S.pid]?.status === 'jail') freedomWheel(); else C.toast(['hide', 'seek'].includes(C.phase()) ? "You're already out of jail. Your video still made the reel" : 'Your video made the reel');
  } });
}
// after the jail video: a real wheel, 5% of it is green
export function freedomWheel() {
  const S = C.S, L = $L();
  const shut = () => { idle = null; jailOnly = null; L.onclick = null; L.hidden = true; L.innerHTML = ''; C.render(); };
  let spin = '', freed = false; // '' = not yet, 'wait' = asking, 'won' = your own 5%, 'lost'
  idle = shut; // round over? the wheel goes away too
  jailOnly = () => { if (spin === 'won') return; if (spin === 'wait') { freed = true; return; } shut(); }; // somebody else got you out
  L.hidden = false; L.classList.remove('ringlight');
  L.innerHTML = `<div class="card" style="text-align:center;border-color:var(--gold);align-items:center"><p class="label gold">SPIN FOR FREEDOM</p>
    <div class="fw"><div class="fw-wheel"><span style="transform:rotate(9deg)">FREE</span></div><div class="fw-pin"></div></div>
    <p class="big" style="font-size:30px;margin:0" data-fw-t>GREEN = YOU'RE OUT</p><p class="soft" style="margin:0" data-fw-s>95% you stay. 5% you walk.</p>
    <button class="btn" data-fw="spin" style="align-self:stretch">SPIN IT</button></div>`;
  L.onclick = async (ev) => {
    const b = ev.target.closest('[data-fw]'); if (!b || b.disabled) return;
    if (b.dataset.fw === 'close') return shut();
    b.disabled = true; b.textContent = 'COME ON...'; spin = 'wait';
    const r = await P.pleadCase(S.db, S.code, S.pid).catch(() => ({ ok: false, reason: 'No signal' }));
    const t = L.querySelector('[data-fw-t]'), s = L.querySelector('[data-fw-s]'), w = L.querySelector('.fw-wheel');
    if (!w) return;
    spin = r.ok && r.free ? 'won' : 'lost';
    if (freed && spin === 'lost') { shut(); return; }
    const end = (big, small, color, btn) => { t.textContent = big; t.style.color = color; s.textContent = small; b.disabled = false; b.textContent = btn; b.dataset.fw = 'close'; };
    if (!r.ok) { end('NO SPIN', `${r.reason}. Your video still made the reel.`, 'var(--gold)', 'OK'); return; }
    // green is 0-18 degrees. Losing sometimes stops right next to it, because that's funnier
    const a = r.free ? 4 + Math.random() * 10 : Math.random() < 0.35 ? (Math.random() < 0.5 ? 21 + Math.random() * 8 : 349 + Math.random() * 8) : 30 + Math.random() * 315;
    w.style.transform = `rotate(${360 * 7 + 360 - a}deg)`;
    for (let k = 0; k < 14; k++) setTimeout(() => { if (w.isConnected) C.beep(1, 500 + k * 12); }, 70 * k + k * k * 16);
    setTimeout(() => {
      if (!w.isConnected) return;
      if (r.free) { C.beep(4, 1200); end("YOU'RE FREE!", 'That was the 5%. RUN!', 'var(--mint)', 'GO GO GO'); } else { C.beep(1, 200); end('STILL IN JAIL', 'Try again in 2 minutes.', 'var(--coral)', 'FINE'); }
    }, 4600);
  };
}

// ---------- Confession Cam ----------
const MIMES = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp8,opus', 'video/webm'];
// the question slide closes when the round ends. A video you're already recording doesn't, so nobody loses one
let idle = null, open = null, wrapUp = null, jailOnly = null;
// one redo per video. Backing out and coming back doesn't give you another one
const redone = new Set();
export function closeAll() { const f = open; open = null; idle = null; wrapUp = null; jailOnly = null; if (f) f(); playing?.(); }
// a new round started: recorder, review screen, wheel or reel left open would hide your role
export function newRound() { const f = wrapUp; wrapUp = null; if (f) f(); else closeIdle(); }
// a teammate freed you (or you got recruited): nothing left to spin for
export function outOfJail() { const f = jailOnly; jailOnly = null; if (f) f(); }
export function closeIdle() { const f = idle; idle = null; if (f) f(); }
function confess({ role, kind, title, onDone }) {
  const S = C.S, L = $L(), esc = C.esc, round = S.room?.round?.n || 0;
  const opt = { question: question(role), dare: null };
  const rk = `${S.code}/${round}/${kind}`; if (C.demo) redone.delete(rk);
  let type = 'question', stream = null, rec = null, tick = null, url = null, dead = false;
  let sound = false, micErr = '', saved = false, wrapping = false;
  const stopCam = () => { clearInterval(tick); FX.closeMedia(stream); stream = null; };
  const close = () => { dead = true; idle = null; open = null; wrapUp = null; jailOnly = null; stopCam(); if (url) URL.revokeObjectURL(url); L.onclick = null; L.hidden = true; L.innerHTML = ''; L.classList.remove('ringlight'); C.render(); };
  open = close;
  const save = async (blob, dur) => {
    if (saved) return; saved = true;
    const id = 'c' + C.now().toString(36) + Math.random().toString(36).slice(2, 7);
    await keep({ id, code: S.code, blob, meta: { by: S.pid, name: C.nameOf(S.pid), role, round, kind, type, q: opt[type], t: C.now(), dur: Math.round(dur * 10) / 10, mime: blob.type || 'video/mp4', size: blob.size, ...(hd ? { hd: true } : {}) } });
    redone.delete(rk);
  };
  const keepIt = async (take) => { close(); if (take && take.dur >= 1) { await save(take.blob, take.dur); flush(); C.toast('New round! Your video was saved'); } };
  wrapUp = () => {
    if (rec?.state === 'recording') { wrapping = true; rec.stop(); setTimeout(() => { if (!dead) close(); }, 2500); } else keepIt(review.take);
  };
  const head = `<p class="label gold">CONFESSION CAM</p>`;

  function slide() {
    idle = close; if (kind === 'jail') jailOnly = close;
    L.hidden = false; L.classList.remove('ringlight');
    L.innerHTML = `<div class="card" style="text-align:center;border-color:var(--gold)">${head}<p class="label">${title} · ${type === 'dare' ? 'DARE' : 'QUESTION'}</p>
      <p class="big face-txt">${esc(opt[type])}</p>
      <p class="soft">${type === 'dare' ? 'Do it' : 'Answer it'} on video${kind === 'jail' ? ', then you spin to get out' : ' and you get a new perk'}. 1 minute max. Nobody sees it until the end of the night.${aiKey ? " Google's AI watches it to help pick the funniest ones." : ''}</p>
      <button class="btn" data-cc="cam">OPEN THE CAMERA</button>
      <button class="btn ghost sm" data-cc="swap">${type === 'dare' ? 'BACK TO THE QUESTION' : 'GIVE ME A DARE INSTEAD'}</button><button class="link" data-cc="cancel">Never mind</button></div>`;
  }
  async function cam() {
    idle = null; jailOnly = null;
    L.classList.toggle('ringlight', S.seen.flash !== false);
    L.innerHTML = `<div class="card selfie" style="text-align:center"><p class="facebar">${esc(opt[type])}</p>
      <video playsinline muted autoplay class="cc-video" style="transform:scaleX(-1)"></video><p class="label gold" data-cc-msg>STARTING CAMERA...</p>
      <button class="btn coral" data-cc="rec" disabled>RECORD</button><button class="link" data-cc="cancel">Cancel</button></div>`;
    const v = L.querySelector('video'), msg = L.querySelector('[data-cc-msg]'), b = L.querySelector('[data-cc="rec"]');
    if (typeof MediaRecorder === 'undefined') { msg.textContent = "THIS PHONE CAN'T RECORD VIDEO IN THE BROWSER. UPDATE IT FIRST"; return; }
    FX.stopSound();
    const size = hd ? { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30, max: 30 } } : { width: { ideal: 854 }, height: { ideal: 480 }, frameRate: { ideal: 24, max: 30 } };
    let err = null; stream = null; micErr = '';
    // best first, then simpler, then with no sound, so one blocked thing doesn't kill the whole video
    for (const want of [{ video: { facingMode: 'user', ...size }, audio: true }, { video: { facingMode: 'user' }, audio: true }, { video: { facingMode: 'user' }, audio: false }]) {
      try { stream = await FX.openMedia(want); break; } catch (e) { err = e; if (want.audio) micErr = e?.name || 'UNKNOWN'; }
    }
    if (dead) { stopCam(); return; }
    if (!stream) {
      msg.textContent = err?.name === 'NotAllowedError' ? 'YOUR CAMERA IS BLOCKED. IPHONE: SETTINGS > APPS > SAFARI > CAMERA > ALLOW. THEN REOPEN THE GAME'
        : ['NotReadableError', 'AbortError'].includes(err?.name) ? 'ANOTHER APP IS USING YOUR CAMERA. CLOSE IT (OR HANG UP) AND TRY AGAIN' : `CAMERA PROBLEM (${err?.name || 'UNKNOWN'}). TRY AGAIN`;
      b.disabled = false; b.textContent = 'TRY AGAIN'; b.dataset.cc = 'cam'; return;
    }
    sound = stream.getAudioTracks().length > 0;
    C.micResult(sound);
    v.muted = true; v.srcObject = stream; v.play().catch(() => {}); b.disabled = false;
    msg.textContent = sound ? 'FACE IN THE SHOT, THEN HIT RECORD' : `THE MIC DIDN'T START (${micErr.toUpperCase()}). YOU CAN STILL RECORD, JUST NO SOUND`;
  }
  function record() {
    const v = L.querySelector('video'), msg = L.querySelector('[data-cc-msg]'), b = L.querySelector('[data-cc="rec"]');
    const mime = MIMES.find((m) => { try { return MediaRecorder.isTypeSupported(m); } catch (e) { return false; } });
    const parts = [], t0 = Date.now();
    let face = null; // null = the face check never loaded, so don't nag
    try { rec = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), videoBitsPerSecond: hd ? 5000000 : 700000, audioBitsPerSecond: hd ? 128000 : 64000 }); } catch (e) { rec = new MediaRecorder(stream); }
    rec.ondataavailable = (e) => { if (e.data?.size) parts.push(e.data); };
    rec.onstop = () => {
      clearInterval(tick);
      const dur = Math.min(MAX_S, (Date.now() - t0) / 1000), blob = new Blob(parts, { type: (rec.mimeType || mime || 'video/mp4').split(';')[0] });
      stopCam();
      if (dead) return;
      if (wrapping) { keepIt(blob.size ? { blob, dur } : null); return; }
      if (!blob.size) { C.toast('That did not record. Try again'); slide(); return; }
      review(blob, dur, face === false);
    };
    rec.start();
    b.dataset.cc = 'stop'; b.disabled = true;
    const canvas = document.createElement('canvas');
    let det = null; C.faceDetector().then((d) => { det = d; }).catch(() => {});
    let n = 0;
    tick = setInterval(() => {
      const el = (Date.now() - t0) / 1000;
      b.disabled = el < MIN_S; b.textContent = `STOP · ${clockS(Math.max(0, Math.ceil(MAX_S - el)))} LEFT`;
      msg.textContent = '● RECORDING';
      if (det && ++n % 5 === 0 && face !== true && v.videoWidth) {
        try { const k = Math.min(1, 480 / Math.max(v.videoWidth, v.videoHeight)); canvas.width = Math.round(v.videoWidth * k); canvas.height = Math.round(v.videoHeight * k); canvas.getContext('2d').drawImage(v, 0, 0, canvas.width, canvas.height); face = det.detect(canvas).detections.length > 0; } catch (e) {}
      }
      if (el >= MAX_S && rec.state === 'recording') rec.stop();
    }, 250);
  }
  function review(blob, dur, noFace) {
    url = URL.createObjectURL(blob);
    L.classList.remove('ringlight');
    L.innerHTML = `<div class="card" style="text-align:center">${head}<p class="facebar">${esc(opt[type])}</p>
      <video playsinline muted autoplay loop class="cc-video" src="${url}"></video>
      ${noFace ? '<p class="soft" style="color:var(--gold)">We didn\'t see your face in that one.</p>' : `<p class="muted">${sound ? "Sound recorded. It's only muted here so you don't give yourself away." : "No sound on this one. The mic didn't start."}</p>`}
      ${redone.has(rk) ? '<p class="soft" style="margin:0">That was your one redo. This one counts.</p><button class="btn mint" data-cc="use">USE IT</button>'
    : '<div class="grid2"><button class="btn ghost" data-cc="again">REDO ONCE</button><button class="btn mint" data-cc="use">USE IT</button></div>'}</div>`;
    review.take = { blob, dur };
    review.done = async () => { await save(blob, dur); close(); flush(); await onDone(); };
  }
  L.onclick = async (ev) => {
    const b = ev.target.closest('[data-cc]'); if (!b || b.disabled) return;
    const a = b.dataset.cc;
    if (a === 'cancel') { if (rec?.state === 'recording') { dead = true; rec.stop(); } close(); }
    if (a === 'swap') { type = type === 'dare' ? 'question' : 'dare'; if (!opt.dare) opt.dare = dare(role); slide(); }
    if (a === 'cam') cam();
    if (a === 'rec') record();
    if (a === 'stop' && rec?.state === 'recording') rec.stop();
    if (a === 'again') { if (redone.has(rk)) return; redone.add(rk); review.take = null; if (url) { URL.revokeObjectURL(url); url = null; } cam(); }
    if (a === 'use') { b.disabled = true; b.textContent = 'SAVING...'; await review.done(); }
  };
  slide();
}

// ---------- saving: every video sits on the phone first, then uploads in small pieces in the background,
// so GPS and catches keep flowing and a dead spot can't lose it ----------
let timer = null, busy = false, pending = 0, pct = 0;
const memClips = new Map();
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('mh-clips', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('clips', { keyPath: 'id' });
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function store(mode, fn) { const d = await idb(); return new Promise((res, rej) => { const t = d.transaction('clips', mode), q = fn(t.objectStore('clips')); t.oncomplete = () => { d.close(); res(q?.result); }; t.onerror = () => { d.close(); rej(t.error); }; }); }
async function keep(c) { pending++; memClips.set(c.id, c); if (C.demo) return; try { const buf = await c.blob.arrayBuffer(); await store('readwrite', (s) => s.put({ id: c.id, code: c.code, meta: c.meta, buf })); } catch (e) {} }
async function waiting() {
  let list = [];
  if (!C.demo) try { list = (await store('readonly', (s) => s.getAll())) || []; } catch (e) {}
  const all = new Map([...memClips].map(([id, c]) => [id, c]));
  for (const c of list) if (!all.has(c.id)) all.set(c.id, { ...c, blob: new Blob([c.buf], { type: c.meta.mime }) });
  return [...all.values()];
}
const b64 = (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
const PIECE = 120000;
export async function flush() {
  if (busy || !C) return;
  busy = true;
  try {
    const list = await waiting();
    if (pending !== list.length) { pending = list.length; C.render(); }
    for (const c of list) {
      const base = clipRoom(c.code);
      pct = 0;
      if (c.meta.hd) {
        const path = `clips/${c.code}/${c.id}.${c.meta.mime.includes('webm') ? 'webm' : 'mp4'}`;
        try {
          await C.S.db.files.put(path, c.blob, (n) => { pct = n; const el = document.querySelector('[data-clip-pct]'); if (el) el.textContent = ` · ${n}%`; });
        } catch (e) {
          // videos can't be replaced once saved. If signal dropped right after it finished, it's already up there, so carry on
          try { await C.S.db.files.url(path); } catch (x) { throw e; }
        }
        await C.S.db.set(`${base}/meta/${c.id}`, { ...c.meta, path });
      } else {
        const s = await b64(c.blob), n = Math.ceil(s.length / PIECE);
        for (let i = 0; i < n; i++) await C.S.db.set(`${base}/data/${c.id}/${i}`, s.slice(i * PIECE, (i + 1) * PIECE));
        await C.S.db.set(`${base}/meta/${c.id}`, { ...c.meta, n });
      }
      memClips.delete(c.id);
      if (!C.demo) try { await store('readwrite', (st) => st.delete(c.id)); } catch (e) {}
      pending = Math.max(0, pending - 1); C.render();
    }
  } catch (e) { /* no signal: the timer tries again */ } finally { busy = false; }
}

// ---------- highlight reel: photos first (round by round), then the videos, 10 minutes of them at most ----------
export const REEL_MAX_S = 600, PHOTOS_MAX_S = 300;
const WHAT = { reroll: 'RE-ROLL CONFESSION', jail: 'PLEADING FROM JAIL', profile: 'PROFILE PIC', squad: 'SEEKER SELFIE', hider: 'HIDER SELFIE', recruit: 'RECRUIT SELFIE' };
// ---------- the AI picker (judge.js): watches every saved video between rounds and scores how funny it is ----------
const ai = { busy: false, done: 0, total: 0, rest: 0 };
const aiLine = () => (ai.done < ai.total ? `The AI watched ${ai.done} of ${ai.total} videos` : `The AI watched all ${ai.total} video${ai.total === 1 ? '' : 's'}`);
const roundOn = () => !!C?.S?.room && ['hide', 'seek'].includes(C.phase());
export async function judgeAll(db, code, onTick) {
  if (ai.busy || C?.demo) return; ai.busy = true;
  try { aiKey = (await db.get('rooms/SETTINGS/ai'))?.key || ''; } catch (e) {}
  if (!aiKey) { ai.busy = false; return; }
  const tick = () => { const el = document.querySelector('[data-ai-line]'); if (el) el.textContent = aiLine(); onTick?.(aiLine()); };
  try {
    const base = clipRoom(code), [meta, got] = await Promise.all([db.get(`${base}/meta`), db.get(`${base}/ai`)]);
    const list = Object.entries(meta || {}).filter(([, v]) => v.path), todo = list.filter(([k]) => !got?.[k]);
    ai.total = list.length; ai.done = list.length - todo.length; tick();
    if (!todo.length) return;
    const { judge } = await import('./judge.js?v=57'); let bad = 0; const again = new Set(); // one more try for a video that failed
    const worker = async () => {
      while (todo.length && bad < 4 && !roundOn()) {
        const [k, v] = todo.shift();
        try { const r = await judge(v, aiKey); await db.set(`${base}/ai/${k}`, { ...r, t: Date.now() }); bad = 0; ai.done++; tick(); } catch (e) { bad++; if (!again.has(k)) { again.add(k); todo.push([k, v]); } console.warn('AI picker', e?.message || e); }
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    if (bad >= 4) ai.rest = Date.now() + 120000; // not working right now: leave it alone for 2 minutes
  } catch (e) { ai.rest = Date.now() + 120000; } finally { ai.busy = false; }
}
let lastJudge = 0;
function autoJudge() { // the host's phone does it by itself, in the lobby between rounds
  try {
    const S = C?.S; if (!S?.room || C.demo || !C.isHost() || roundOn() || !(S.room.round?.n > 0) || Date.now() < ai.rest || Date.now() - lastJudge < 30000) return;
    lastJudge = Date.now(); judgeAll(S.db, S.code);
  } catch (e) {}
}
// 10 minutes of videos. Everybody's best one first, then the funniest of what's left. Then play them in the order they happened.
// No scores yet? Take turns person by person until it's full.
export function pickClips(clips, scores = null, max = REEL_MAX_S) {
  const by = {}, hash = (t) => [...String(t)].reduce((x, c) => (x * 31 + c.charCodeAt(0)) % 1000003, 7), out = []; let left = max;
  const take = (c) => { const d = c.dur || 10; if (d <= left) { out.push(c); left -= d; return true; } return false; };
  for (const c of clips) (by[c.by || c.name] = by[c.by || c.name] || []).push(c);
  if (scores && Object.keys(scores).length) {
    const val = (c) => { const x = scores[c.k]; return !x ? 4.5 : x.serious ? -1 : x.funny; }, rank = (a, b) => (val(b) - (b.dur || 10) / 60) - (val(a) - (a.dur || 10) / 60);
    const ok = (c) => val(c) >= 0, best = Object.values(by).map((l) => l.filter(ok).sort(rank)[0]).filter(Boolean);
    best.sort(rank).forEach(take);
    clips.filter((c) => !best.includes(c) && val(c) >= 2).sort(rank).forEach(take);
  } else {
    const lines = Object.values(by).map((l) => l.sort((a, b) => hash(a.k) - hash(b.k)));
    while (lines.some((l) => l.length)) for (const l of lines) { const c = l.shift(); if (c) take(c); }
  }
  return out.sort((a, b) => a.t - b.t);
}
export async function reelItems(db, code, every = false) {
  const base = clipRoom(code), [ph, cl, scores, picks] = await Promise.all([db.get(`photos/${code}`), db.get(`${base}/meta`), db.get(`${base}/ai`), db.get(`${base}/picks`)]);
  const photos = Object.entries(ph || {}).map(([k, v]) => ({ k, media: 'photo', cap: v.face ? `${v.emo || ''} ${v.face}` : '', ...v })).sort((a, b) => (a.round || 0) - (b.round || 0) || a.t - b.t);
  const clips = Object.entries(cl || {}).map(([k, v]) => ({ k, media: 'clip', cap: v.q, ...v })).sort((a, b) => a.t - b.t);
  const out = []; let r = null;
  if (!every) for (const it of photos) { if ((it.round || 0) !== r) { r = it.round || 0; out.push({ media: 'title', text: r ? `ROUND ${r}` : 'THE CAST' }); } out.push(it); }
  const vids = every ? clips : picks ? clips.filter((c) => picks[c.k]) : pickClips(clips, scores);
  if (vids.length) out.push({ media: 'title', text: every ? 'EVERY VIDEO' : 'THE VIDEOS' }, ...vids);
  out.photoS = Math.max(2, Math.min(4.5, PHOTOS_MAX_S / Math.max(1, photos.length))); // tons of photos? they go faster
  out.total = clips.length; out.shown = vids.length; out.clips = clips; out.scores = scores || {}; out.mine = !!picks; out.on = new Set(vids.map((c) => c.k));
  return out;
}
export async function openReel(db, code, onClose, locked) {
  const L = $L(), esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let items = [], i = -1, editing = false, on = null, back = null, timerId = null, paused = false, dead = false, wake = null, run = 0;
  const urls = new Map(), ahead = document.createElement('video'); // quietly loads the next video
  ahead.preload = 'auto'; ahead.muted = true;
  L.hidden = false; L.classList.remove('ringlight');
  L.innerHTML = `<div class="reel"><div class="reel-stage"><video playsinline hidden></video><img alt="" hidden><div class="reel-title"></div></div>
    <div class="reel-cap" hidden></div><div class="reel-bar"><i></i></div><a class="reel-save" target="_blank" rel="noopener" data-r="save" hidden>SAVE</a><button class="reel-gong" data-r="gong" hidden></button><button class="reel-x" data-r="close" aria-label="Close">&#10005;</button></div>`;
  const v = L.querySelector('video'), im = L.querySelector('img'), ti = L.querySelector('.reel-title'), cap = L.querySelector('.reel-cap'), bar = L.querySelector('.reel-bar i'), sv = L.querySelector('.reel-save'), gb = L.querySelector('.reel-gong');
  v.disableRemotePlayback = true; v.setAttribute('x-webkit-airplay', 'deny'); // screen sharing: keep the video inside the page, so the TV shows the names and the votes too
  // ---- gong: this phone is the referee. It tells everybody which video is on, counts the votes and skips
  const inRoom = !!C?.S?.room && C.S.code === code, RP = `rooms/${code}/reel`;
  let gongs = inRoom, live = false, seq = 0, unsub = null, reel = null, clipAt = 0, gonging = 0, gTimer = null;
  const say = (o) => { if (!live) return; db.onDisconnectSet?.(RP, null); db.update(RP, { on: true, ...o }).catch(() => {}); };
  const tally = () => {
    const g = live && clipAt && gonging !== run ? gongState(reel, db.now()) : null, ok = g && g.seq === seq && g.video;
    gb.hidden = !ok; if (!ok) return;
    const mine = inRoom && g.voted(C.S.pid), wait = Math.ceil((g.opensAt - db.now()) / 1000);
    gb.disabled = !g.open || mine || !inRoom; gb.classList.toggle('hot', g.votes > 0);
    gb.textContent = g.open ? `GONG ${g.votes} OF ${g.need}` : `GONG IN ${Math.max(1, wait)}`;
    if (g.open && g.hit) bong(items[i]);
  };
  async function gongStart() {
    if (!gongs || live || !items.some((x) => x.media === 'clip')) return;
    live = true; playing = close; seq = 0; clipAt = 0;
    try {
      if (!inRoom && !(await db.get(`rooms/${code}/host`))) { live = false; playing = null; return; } // that room is gone
      await db.set(RP, { on: true, seq: 0, t: 0, until: db.now() + 600000, ...(inRoom ? { here: { [C.S.pid]: 0 } } : {}) });
    } catch (e) {}
    if (dead || !live) { db.set(RP, null).catch(() => {}); return; }
    db.onDisconnectSet?.(RP, null); unsub = db.on(RP, (x) => { reel = x; tally(); }); gTimer = setInterval(tally, 500);
    if (items[i]?.media === 'clip' && !v.paused) onAir(items[i]); // the first video beat us to it
  }
  function onAir(it) { // a video really started
    if (!live || clipAt) return;
    clipAt = db.now(); seq++;
    say({ seq, name: it.name || '', t: clipAt, until: clipAt + ((it.dur || 20) + 60) * 1000, ...(inRoom ? { [`here/${C.S.pid}`]: seq } : {}) });
  }
  function offAir(on) { if (clipAt) { clipAt = 0; gb.hidden = true; if (!on) say({ t: 0, until: db.now() + 600000 }); } }
  function gongStop() { if (!live) return; live = false; playing = null; clearInterval(gTimer); unsub?.(); unsub = null; clipAt = 0; gb.hidden = true; db.set(RP, null).catch(() => {}); }
  function bong(it) {
    gonging = run; clearTimeout(timerId); v.onended = v.onerror = v.onplaying = v.onwaiting = null; v.pause(); gb.hidden = true; sv.hidden = true;
    message(`<div class="bong"><i></i><p class="logo">GONG!</p></div><p class="big">${esc(it?.name || '').toUpperCase()} GOT GONGED</p>`); FX.play('gong'); later(2200);
  }
  if (inRoom) wrapUp = () => close();
  const close = () => { gongStop(); if (inRoom) wrapUp = null; dead = true; clearTimeout(timerId); v.pause(); ahead.removeAttribute('src'); urls.forEach((u) => URL.revokeObjectURL(u)); wake?.release?.().catch(() => {}); L.onclick = null; L.hidden = true; L.innerHTML = ''; onClose?.(); };
  const message = (html) => { v.hidden = true; im.hidden = true; cap.hidden = true; ti.hidden = false; ti.innerHTML = html; };
  async function clipUrl(it) {
    if (urls.has(it.k)) return urls.get(it.k);
    if (it.path) { const u = await db.files.url(it.path); urls.set(it.k, u); return u; }
    const d = await db.get(`${clipRoom(code)}/data/${it.k}`), parts = Array.isArray(d) ? d : Object.keys(d || {}).sort((a, b) => a - b).map((k) => d[k]);
    if (!parts.length) throw new Error('missing');
    const bin = atob(parts.join('')), u8 = new Uint8Array(bin.length); for (let k = 0; k < bin.length; k++) u8[k] = bin.charCodeAt(k);
    const u = URL.createObjectURL(new Blob([u8], { type: it.mime || 'video/mp4' })); urls.set(it.k, u); return u;
  }
  const allBtn = () => (items.total > items.shown ? `<button class="btn ghost sm" data-r="every" style="max-width:300px">WATCH ALL ${items.total} VIDEOS</button>` : '');
  const next = () => show(i + 1), later = (ms) => { clearTimeout(timerId); timerId = setTimeout(next, ms); };
  async function show(n) {
    if (dead) return;
    const me = ++run; clearTimeout(timerId); v.pause(); sv.hidden = true; paused = false; i = Math.max(0, n);
    bar.style.width = `${Math.min(100, (i / items.length) * 100)}%`;
    const it0 = items[i]; if (i >= items.length) gongStop(); else offAir(it0.media === 'clip');
    if (i >= items.length) { message(`<p class="logo">THAT'S A WRAP</p><button class="btn" data-r="play" style="max-width:280px">PLAY IT AGAIN</button>${allBtn()}`); return; }
    const it = items[i];
    if (it.media === 'title') { message(`<p class="logo">${esc(it.text)}</p>`); later(1800); }
    else {
      ti.hidden = true; cap.hidden = false;
      cap.innerHTML = `<b>${esc(it.name)}</b><span>${it.round ? `ROUND ${it.round} · ` : ''}${it.media === 'clip' && it.type === 'dare' ? 'DARE' : WHAT[it.kind] || ''}</span>${it.cap ? `<p>${esc(it.cap)}</p>` : ''}`;
      if (it.media === 'photo') { v.hidden = true; im.hidden = false; im.src = it.img; sv.href = it.img; sv.download = `manhunt-${it.name}-r${it.round || 0}.jpg`; sv.hidden = false; later(items.photoS * 1000); }
      else {
        im.hidden = true; v.hidden = false; v.removeAttribute('src');
        try {
          const u = await clipUrl(it); if (me !== run || dead) return;
          v.src = u; v.muted = false; v.onended = next; v.onerror = () => later(400);
          later(15000); // never starts? skip it
          v.onplaying = () => { if (me === run) onAir(it); if (me === run && !paused) later(((it.dur || 20) - v.currentTime + 5) * 1000); }; // in case the phone never says "ended"
          v.onwaiting = () => { if (me === run && !paused) later(20000); };
          sv.href = u; sv.download = `manhunt-${it.name}-r${it.round || 0}.${(it.mime || '').includes('webm') ? 'webm' : 'mp4'}`; sv.hidden = false;
          await v.play().catch(async () => { v.muted = true; await v.play().catch(() => {}); });
        } catch (e) { if (me === run) later(400); }
      }
    }
    const up = items.slice(i + 1).find((x) => x.media === 'clip'); if (up) clipUrl(up).then((u) => { if (up.path && ahead.src !== u) ahead.src = u; }).catch(() => {});
    for (const [k, u] of urls) { const at = items.findIndex((x) => x.k === k); if (at < i - 2) { URL.revokeObjectURL(u); urls.delete(k); } }
  }
  // host only: see what everybody said and swap videos in or out. 10 minutes is the most that fits
  const mmss = (x) => `${Math.floor(x / 60)}:${String(Math.round(x) % 60).padStart(2, '0')}`, total = () => items.clips.reduce((a, c) => a + (on.has(c.k) ? c.dur || 10 : 0), 0);
  function editor(top = 0) {
    editing = true; back = null; const sc = (c) => items.scores[c.k];
    const rows = [...items.clips].sort((a, b) => (sc(b)?.funny ?? 4.5) - (sc(a)?.funny ?? 4.5));
    message(`<div class="picker"><div class="picker-top"><b data-pk-t>${mmss(total())} of 10:00</b><button class="btn sm" data-r="edit-done" style="width:auto">DONE</button></div>
      ${rows.map((c) => `<div class="pk"><input type="checkbox" id="pk-${esc(c.k)}" data-pk="${esc(c.k)}" ${on.has(c.k) ? 'checked' : ''}><label for="pk-${esc(c.k)}"><b>${esc(c.name)} · ${mmss(c.dur || 10)}</b><span>${esc(c.q)}</span>${sc(c)?.said ? `<i>"${esc(sc(c).said)}"</i>` : ''}${sc(c)?.serious ? '<span style="color:var(--coral)">Left out: this one sounded private or upset. Watch it before you add it.</span>' : ''}</label><div><em>${sc(c) ? sc(c).funny : '?'}</em><button class="btn ghost sm" data-r="peek" data-k="${esc(c.k)}">WATCH</button></div></div>`).join('')}
      <button class="btn ghost sm" data-r="edit-ai">LET THE AI PICK AGAIN</button></div>`);
    const el = L.querySelector('.picker'); el.scrollTop = top;
    el.onchange = (ev) => {
      const k = ev.target.dataset.pk, c = items.clips.find((x) => x.k === k); if (!c) return;
      if (ev.target.checked && total() + (c.dur || 10) > REEL_MAX_S) { ev.target.checked = false; el.querySelector('[data-pk-t]').textContent = '10 minutes is full. Take one out first'; return; }
      if (ev.target.checked) on.add(k); else on.delete(k);
      el.querySelector('[data-pk-t]').textContent = `${mmss(total())} of 10:00`;
    };
  }
  async function peek(k) {
    const top = L.querySelector('.picker')?.scrollTop || 0, it = items.clips.find((x) => x.k === k), me = ++run; if (!it) return;
    back = () => { run++; v.pause(); v.onended = v.onplaying = v.onwaiting = v.onerror = null; editor(top); };
    ti.hidden = true; im.hidden = true; cap.hidden = false; v.hidden = false; cap.innerHTML = `<b>${esc(it.name)}</b><p>${esc(it.cap)}</p><span>TAP ANYWHERE TO GO BACK</span>`;
    try { const u = await clipUrl(it); if (me !== run || dead) return; v.src = u; v.muted = false; v.onended = back; v.onerror = back; await v.play(); } catch (e) { if (me === run) back(); }
  }
  L.onclick = async (ev) => {
    if (back && !ev.target.closest('[data-r="close"]')) { back(); return; }
    const b = ev.target.closest('[data-r]');
    if (b?.dataset.r === 'edit') { on = new Set(items.on); v.load(); editor(); return; }
    if (b?.dataset.r === 'peek') { peek(b.dataset.k); return; }
    if (b?.dataset.r === 'edit-done' || b?.dataset.r === 'edit-ai') {
      const same = b.dataset.r === 'edit-done' && on.size === items.on.size && [...on].every((k) => items.on.has(k));
      b.disabled = true; try { if (!same) await db.set(`${clipRoom(code)}/picks`, b.dataset.r === 'edit-ai' ? null : on.size ? Object.fromEntries([...on].map((k) => [k, true])) : { none: true }); items = await reelItems(db, code); } catch (e) {}
      editing = false; title(); return;
    }
    if (b?.dataset.r === 'gong') { if (live && clipAt && inRoom) db.set(`${RP}/votes/${C.S.pid}`, seq).catch(() => {}); return; }
    if (b?.dataset.r === 'save') { if (clipAt) say({ until: db.now() + 900000 }); paused = true; clearTimeout(timerId); v.pause(); return; } // the link itself opens the file
    if (b?.dataset.r === 'close') return close();
    if (b?.dataset.r === 'every') { v.load(); FX.unlockSound(); try { items = await reelItems(db, code, true); gongStart(); show(0); } catch (e) {} return; }
    if (b?.dataset.r === 'play') { v.load(); FX.unlockSound(); gongStart(); try { wake = await navigator.wakeLock?.request('screen'); } catch (e) {} show(0); return; }
    if (i < 0 || i >= items.length) return;
    const x = ev.clientX / window.innerWidth;
    if (x < 0.3) show(i - 1); else if (x > 0.7) next();
    else if (paused) { paused = false; if (items[i].media === 'clip') v.play().catch(() => {}); else later(2500); }
    else { if (clipAt) say({ until: db.now() + 900000 }); paused = true; clearTimeout(timerId); v.pause(); }
  };
  L.querySelector('.reel').addEventListener('change', (ev) => { if (ev.target.matches('[data-gongs]')) gongs = ev.target.checked; });
  message('<p class="muted">Loading the reel...</p>');
  if (locked) { message('<p class="logo" style="font-size:32px">NO PEEKING</p><p class="soft">There\'s a round going on. The reel opens when it\'s over.</p>'); return; }
  try { items = await reelItems(db, code); } catch (e) { message('<p class="soft">Could not load it. Check your signal.</p>'); return; }
  if (dead) return;
  function title() {
    const nP = items.filter((x) => x.media === 'photo').length, clips = items.filter((x) => x.media === 'clip');
    const secs = items.reduce((a, x) => a + (x.media === 'title' ? 1.8 : x.media === 'photo' ? items.photoS : x.dur || 10), 0), judged = Object.keys(items.scores).length;
    if (!nP && !clips.length) { message('<p class="logo" style="font-size:32px">NOTHING YET</p><p class="soft">Selfies and videos show up here after a round.</p>'); return; }
    message(`<p class="label cyan">ROOM ${esc(code)}</p><p class="logo">THE HIGHLIGHT REEL</p><p class="soft">${nP} photo${nP === 1 ? '' : 's'} · ${clips.length} video${clips.length === 1 ? '' : 's'} · about ${secs < 90 ? `${Math.round(secs)} seconds` : `${Math.round(secs / 60)} minutes`}</p>
      ${clips.length && (items.mine || judged) ? `<p class="soft" style="margin:0">${items.mine ? 'You picked the videos.' : judged < items.clips.filter((c) => c.path).length * 0.9 ? `The AI has watched ${judged} of ${items.total} videos so far.` : `The AI picked the ${clips.length} funniest out of ${items.total}.`}</p>` : ''}${ai.total && ai.done < ai.total && ai.busy ? `<p class="label gold" data-ai-line>${aiLine()}</p>` : ''}
      <button class="btn" data-r="play" style="max-width:300px">PLAY THE REEL</button>${items.total && !C?.demo && C?.isHost?.() ? '<button class="btn ghost sm" data-r="edit" style="max-width:300px">ADD OR REMOVE VIDEOS</button>' : ''}${allBtn()}${clips.length ? `<label class="toggle reel-tog">GONG button on everyone's phone<input type="checkbox" data-gongs ${gongs ? 'checked' : ''}></label>` : ''}<p class="muted">Photos first, then the videos.</p><p class="muted">Tap the right side to skip, the left to go back, the middle to pause.</p>`);
  }
  title();
  // still some it hasn't watched? finish now, then pick again (unless you already hit play)
  judgeAll(db, code).then(async () => { if (dead || i >= 0 || editing) return; try { const n = await reelItems(db, code); if (dead || i >= 0 || editing) return; items = n; title(); } catch (e) {} });
}
