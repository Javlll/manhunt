import { firebaseDB, memoryDB } from './db.js?v=57';
import * as E from './engine.js?v=57';
import { JOINVILLE, zoneStatus, nearJail, distM, bearingDeg } from './geo.js?v=57';
import { FACES } from './faces.js?v=57';
import * as P from './perks.js?v=57';
import * as PU from './perks-ui.js?v=57';
import * as FX from './fx.js?v=57';
import { openZoneEditor, savedZone } from './zone-edit.js?v=57';
import * as CH from './chat.js?v=57';
import { startUpdater, VERSION } from './update.js?v=57';
import { firebaseConfig } from './firebase-config.js?v=57';

const $app = document.getElementById('app');
const $modal = document.getElementById('modal');
const params = new URLSearchParams(location.search);
const TOUR = params.has('tour');
const DEMO = params.has('demo') || TOUR;
const S = {
  db: null, uid: null, code: null, pid: null, room: null, unsub: null,
  home: { step: 'code', code: (params.get('room') || '').toUpperCase(), roster: null, hosting: false, msg: '' },
  loc: null, locOn: false, lastSent: 0, lastPt: null, distBuf: 0, zone: 'in',
  userModal: null, modalKey: '', toast: '', toastT: 0, tickTimer: null, wake: null, audio: null,
  seen: JSON.parse(localStorage.getItem('mh-seen') || '{}'), prevPhase: null, prevN: 0, buzzT: 0,
};
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const saveSeen = () => localStorage.setItem('mh-seen', JSON.stringify(S.seen));
const now = () => S.db.now();
PU.initPerksUI({ beta: () => (E.videosOn(S.room) ? S.B : null), S, E, esc, nameOf: (p) => nameOf(p), now: () => now(), render: () => render(), openModal: (k, h) => openModal(k, h),
  closeModal: () => closeModal(), toast: (m) => toast(m), beep: (a, b) => beep(a, b), phase: () => phase(), myState: () => myState(),
  chooser: (a, b, c, d) => chooser(a, b, c, d), av: (p, z) => avatarHtml(p, z) });
CH.initChat({ S, esc, nameOf: (p) => nameOf(p), myState: () => myState(), toast: (m) => toast(m) });

// ---------- sound + buzz ----------
document.addEventListener('pointerdown', () => {
  FX.unlockSound();
  if (!S.audio) { try { S.audio = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {} }
  if (S.audio?.state === 'suspended') S.audio.resume();
}, { passive: true });
function isQuiet() {
  const st = S.room?.state?.[S.pid];
  return !!(st && st.status === 'free' && ['hide', 'seek'].includes(E.effectivePhase(S.room.round, S.db.now())));
}
FX.setQuiet(isQuiet);
function beep(times = 1, freq = 880) {
  if (isQuiet()) return;
  if (navigator.vibrate) navigator.vibrate(Array.from({ length: times * 2 - 1 }, (_, i) => (i % 2 ? 120 : 250)));
  const a = S.audio; if (!a) return;
  for (let i = 0; i < times; i++) {
    const o = a.createOscillator(), g = a.createGain();
    o.type = 'square'; o.frequency.value = freq; o.connect(g); g.connect(a.destination);
    const t = a.currentTime + i * 0.3; g.gain.setValueAtTime(0.2, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    o.start(t); o.stop(t + 0.25);
  }
}
function toast(msg, html) { S.toast = msg || (html ? ' ' : ''); S.toastHtml = html || null; const t = S.toastT = Date.now(); render(); setTimeout(() => { if (S.toast && S.toastT === t) { S.toast = ''; render(); } }, 3600); }

// ---------- start ----------
// ---------- videos (re-rolls, jail, highlight reel) live in beta.js. ?beta=1 makes a separate test room with fast timers and a bot ----------
const BETA = params.has('beta'), SAVE = BETA ? 'mh-beta' : 'mh';
function loadBeta() {
  if (S.B || S.betaLoading || !E.videosOn(S.room)) return;
  S.betaLoading = true;
  return import('./beta.js?v=57').then((m) => {
    m.initBeta({ demo: DEMO, S, esc, nameOf, now, render, toast, beep, phase, isHost, showReel: PU.showReel, faceDetector: PU.faceDetector, micResult: (ok) => { PU.setCam(true); PU.setMic(ok); } });
    S.B = m; render();
  }).catch(() => {}).finally(() => { S.betaLoading = false; });
}
const betaOn = () => (E.videosOn(S.room) ? S.B : null);

async function init() {
  if (params.has('spin')) {
    const m = await import('./spinlab.js?v=57');
    m.runSpinLab({ esc });
    return;
  }
  if (params.has('story')) {
    const m = await import('./story.js?v=57');
    m.runStory({ esc, ROSTER: E.ROSTER, shrinkUrl, toast: (t) => { const d = document.createElement('div'); d.className = 'toast'; d.textContent = t; document.body.appendChild(d); setTimeout(() => d.remove(), 2200); } });
    return;
  }
  // reopening the app drops you back in your room, and still has to start the loop + location below
  let resumed = false;
  try {
    S.db = DEMO ? memoryDB() : await firebaseDB(firebaseConfig);
    S.uid = S.db.uid || localStorage.getItem('mh-demo-uid') || ('demo-' + Math.random().toString(36).slice(2));
    if (TOUR) { await setupTour(); return; }
    if (DEMO) { localStorage.setItem('mh-demo-uid', S.uid); await setupDemo(); }
    if (params.get('album')) { render(); setInterval(loop, 500); return openAlbum(params.get('album').toUpperCase()); }
    if (params.get('reel')) {
      const code = params.get('reel').toUpperCase(), m = await import('./beta.js?v=57');
      const rd = await S.db.get(`rooms/${code}/round`).catch(() => null);
      render();
      return m.openReel(S.db, code, () => { location.href = location.pathname; }, !!rd && ['hide', 'seek'].includes(E.effectivePhase(rd, now())) && now() < (rd.endsAt || 0) + 120000);
    }
    const saved = JSON.parse(localStorage.getItem(SAVE) || 'null');
    if (!DEMO && saved && (!S.home.code || S.home.code === saved.code)) {
      const p = await S.db.get(`rooms/${saved.code}/players/${saved.pid}`);
      if (p && p.uid === S.uid) { enterRoom(saved.code, saved.pid); resumed = true; }
    }
    if (S.home.code && !resumed) await loadRoster();
  } catch (e) {
    S.home.msg = 'Could not connect. Check your signal and reload. (' + e.message + ')';
  }
  render();
  setInterval(loop, 500);
  autoLocation();
}

async function loadRoster() {
  const code = S.home.code.trim().toUpperCase();
  const room = await S.db.get(`rooms/${code}`);
  if (!room) { S.home.msg = `No game with code ${code}.`; S.home.step = 'code'; return; }
  S.home.code = code; S.home.roster = room; S.home.step = 'name'; S.home.msg = '';
}

function enterRoom(code, pid) {
  S.code = code; S.pid = pid;
  if (!DEMO) localStorage.setItem(SAVE, JSON.stringify({ code, pid }));
  if (S.unsub) S.unsub();
  S.unsub = S.db.on(`rooms/${code}`, (room) => { S.room = room; onRoom(); render(); });
}

function leaveRoom(msg) {
  if (S.unsub) S.unsub();
  S.unsub = null; S.code = null; S.pid = null; S.room = null;
  localStorage.removeItem(SAVE);
  S.home = { step: 'code', code: '', roster: null, hosting: false, msg: msg || '' };
  render();
}

// ---------- reacting to room changes ----------
function me() { return S.room?.players?.[S.pid]; }
function myState() { return S.room?.state?.[S.pid]; }
const secLabel = (v) => (v < 60 ? `${v} sec` : `${v / 60} min`);
function isHost() { return S.room?.host === S.pid; }
function phase() { return E.effectivePhase(S.room?.round, now()); }
function nameOf(pid) { return S.room?.players?.[pid]?.name || S.room?.roster?.[pid] || pid; }

function onRoom() {
  loadBeta();
  PU.noteLocs(S.room);
  CH.refreshChat();
  if (!S.room) return leaveRoom('That game was closed.');
  if (!me()) return leaveRoom('The host removed you from the game.');
  if (isHost() && !S.tickTimer) S.tickTimer = setInterval(() => E.tick(S.db, S.code).catch(() => {}), 1000);
  if (!isHost() && S.tickTimer) { clearInterval(S.tickTimer); S.tickTimer = null; }
  if (!S.backupTimer) S.backupTimer = setInterval(() => {
    if (!S.room || !S.code || isHost() || S.backupBusy) return;
    if (!E.overdue(S.room, now())) return;
    S.backupBusy = true; E.tick(S.db, S.code).catch(() => {}).finally(() => { S.backupBusy = false; });
  }, 2000);
}

// round ended, or you got caught: put away the camera, spinner, clone map and any half-done "who?" list
function clearRoundScreens() { PU.closeRoundLayer(); S.B?.closeIdle(); S.userModal = null; renderModal(true); }
function loop() {
  if (!S.room) { updateClocks(); return; }
  const ph = phase();
  const n = S.room.round?.n || 0;
  if (ph !== S.prevPhase || n !== S.prevN) {
    if (n !== S.prevN && ['hide', 'seek'].includes(ph)) S.B?.newRound(); // a video screen left open would cover the new round
    if (ph === 'hide' && n !== S.prevN) beep(2, 660);
    if (ph === 'seek' && S.prevPhase === 'hide') { PU.closeRoundLayer(); beep(3, 990); }
    if (ph === 'over' && ['hide', 'seek'].includes(S.prevPhase)) beep(4, 520);
    S.prevPhase = ph; S.prevN = n;
    if (roundOn() && S.album) { S.album = null; renderAlbum(); } // the album closes when a round starts
    if (roundOn()) { S.snd = null; FX.stopSound(); }
    if (ph === 'over') clearRoundScreens();
    render();
  }
  // screen stays on during rounds, and after one until everybody's back at the start
  if (roundOn() || backInfo() || betaOn()?.gongOn()) { if (!S.wake && Date.now() - (S.wakeTry || 0) > 5000) { S.wakeTry = Date.now(); keepAwake(); } } else if (S.wake) letSleep();
  const stNow = myState()?.status || '';
  if (stNow !== S.prevSt) { if (['jail', 'out'].includes(stNow) && S.prevSt) clearRoundScreens(); if (S.prevSt === 'jail' && stNow !== 'jail') S.B?.outOfJail(); S.prevSt = stNow; }
  // catch reminder buzz at 15 s
  const c = S.room.catches?.[S.pid];
  if (c?.status === 'pending') {
    const age = (now() - c.t) / 1000;
    if (age >= 15 && !S.seen['rem' + c.t]) { S.seen['rem' + c.t] = 1; beep(3, 1100); }
  }
  // out of zone buzz every 6 s
  if (['hide', 'seek'].includes(ph) && S.zone === 'out' && Date.now() - S.buzzT > 6000) { S.buzzT = Date.now(); beep(2, 300); }
  if (S.toast && Date.now() - S.toastT > 3500) { S.toast = ''; render(); }
  const st = myState();
  locWatchdog(); reportReady();
  document.querySelectorAll('[data-jaildist]').forEach((el) => { el.textContent = jailDist(); });
  try { PU.perkLoop(st); } catch (e) { console.error(e); }
  try { PU.gasTick(); backTick(); PU.tickReel(); } catch (e) { console.error(e); }
  try { checkFallen(); betaOn()?.gongTick(); } catch (e) { console.error(e); }
  if (S.loc && Date.now() - (S.zoneT || 0) > 2000) {
    S.zoneT = Date.now();
    const z = zoneStatus(S.loc, PU.myZone(), S.loc.acc);
    if (z !== S.zone) { S.zone = z; render(); }
  }
  const sig = JSON.stringify([P.activeEffects(S.room, now()).map(([k, e]) => k + (e.frozenAt ? 'f' : '') + (now() >= (e.revealAt || 0) ? 'r' : '')),
    P.jailLock(S.room, now())?.until || 0, S.room.perks?.[S.pid]?.held || '', P.spinBlock(S.room, S.pid, now()) === '', iAmAtJail(), backInfo()?.k || '', betaOn() ? P.rerollInfo(S.room, S.pid, now()).why + P.pleaInfo(S.room, S.pid, now()) : '', st?.status === 'jail' && !P.pokeReady(S.room, S.pid, now()), PU.campClock(st), S.campWarn?.k || '', betaOn()?.gongSig() || '',
    ['hide', 'seek'].includes(ph) || DEMO ? '' : JSON.stringify([E.notReady(S.room, now()), myMissing()])]);
  if (sig !== S.effSig) { S.effSig = sig; render(); }
  if (S.room.settings?.perks && ph === 'seek' && !S.detPre) { S.detPre = 1; PU.preloadDetector(); }
  renderModal();
  updateClocks();
  PU.updateCompass();
  if (S.distBuf > 0 && Date.now() - (S.distFlush || 0) > 30000 && ['hide', 'seek'].includes(ph)) {
    const d = S.distBuf; S.distBuf = 0; S.distFlush = Date.now();
    E.addDistance(S.db, S.code, S.pid, d).catch(() => {});
  }
}

function fmt(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
function updateClocks() {
  document.querySelectorAll('[data-clock]').forEach((el) => {
    const [kind, arg] = el.dataset.clock.split(':');
    const r = S.room?.round; const t = now();
    if (kind === 'round' && r) el.textContent = fmt(phase() === 'hide' ? r.seekStart - t : r.endsAt - t);
    if (kind === 'bar' && r) {
      const total = phase() === 'hide' ? r.seekStart - r.hideStart : r.endsAt - r.seekStart;
      const left = phase() === 'hide' ? r.seekStart - t : r.endsAt - t;
      el.style.width = Math.max(0, Math.min(100, (left / total) * 100)) + '%';
    }
    if (kind === 'until') el.textContent = fmt(+arg - t);
    if (kind === 'catch') { const c = S.room?.catches?.[arg]; if (c) el.textContent = Math.max(0, Math.ceil(((S.room.settings?.catchAutoSec || 30) * 1000 - (t - c.t)) / 1000)); }
  });
}

// ---------- location ----------
async function autoLocation() {
  if (DEMO) return;
  try {
    const p = await navigator.permissions?.query({ name: 'geolocation' });
    if (p?.state === 'granted' || localStorage.getItem('mh-loc') === '1') startLocation();
  } catch (e) { try { if (localStorage.getItem('mh-loc') === '1') startLocation(); } catch (x) {} }
}
const GEO = { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 };
function onGeoErr(err) {
  if (err.code === 1) { S.locErr = 'blocked'; S.locOn = false; try { localStorage.setItem('mh-loc', '0'); } catch (e) {} }
  else if (!S.loc) S.locErr = 'weak';
  render();
}
function watchLoc() {
  if (S.watchId != null) navigator.geolocation.clearWatch(S.watchId);
  S.locTry = Date.now();
  S.watchId = navigator.geolocation.watchPosition(onFix, onGeoErr, GEO);
}
function startLocation(force) {
  if (DEMO || !navigator.geolocation || (S.locOn && !force)) return;
  S.locOn = true; S.locErr = null;
  watchLoc();
  render();
}
// phones stop sending location when you stand still or lock the screen, so ask again if it goes quiet
function locWatchdog() {
  if (DEMO || !S.locOn || document.hidden) return;
  const quiet = Date.now() - (S.locT || 0);
  if (quiet > 12000 && Date.now() - (S.locTry || 0) > 12000) {
    S.locTry = Date.now();
    watchLoc();
    // standing still? some phones just stop answering. Restarting the tracking and asking at the same time wakes it up
    navigator.geolocation.getCurrentPosition(onFix, () => {}, { enableHighAccuracy: true, maximumAge: 3000, timeout: 5000 });
  }
}
const iAmAtJail = () => !!S.loc && Date.now() - S.locT < 60000 && nearJail(S.loc, S.room?.jail || JOINVILLE.jail, S.loc.acc);
async function sendLoc() {
  if (!S.code || !S.loc) return;
  S.lastSent = Date.now();
  await S.db.set(`rooms/${S.code}/locs/${S.pid}`, { ...S.loc, zone: S.zone || 'in', jailT: S.jailT || null }).catch(() => {});
}

// ---------- ready check (this phone) ----------
function myMissing() {
  const out = [];
  if (!S.loc || Date.now() - S.locT > 60000) out.push('location');
  if (!PU.camOK()) out.push('camera');
  if (!PU.motionOK()) out.push('compass');
  if (!PU.soundOK()) out.push('sound');
  if (E.videosOn(S.room) && !PU.micOK() && !PU.micFailed()) out.push('microphone');
  return out;
}
function reportReady() {
  if (DEMO || !S.room || !me()?.approved) return;
  // got a location before joining? send it now instead of waiting for the next GPS update
  if (S.loc && Date.now() - S.locT < 60000 && !((S.room.locs?.[S.pid]?.t || 0) >= S.loc.t) && Date.now() - (S.lastSent || 0) > 3000) sendLoc();
  const mine = { cam: PU.camOK(), motion: PU.motionOK(), sound: PU.soundOK(), mic: PU.micOK(), noMic: PU.micFailed() }, cur = S.room.ready?.[S.pid];
  if (cur && !!cur.cam === mine.cam && !!cur.motion === mine.motion && !!cur.sound === mine.sound && !!cur.mic === mine.mic && !!cur.noMic === mine.noMic) return;
  if (Date.now() - (S.readyT || 0) < 2000) return;
  S.readyT = Date.now();
  S.db.set(`rooms/${S.code}/ready/${S.pid}`, { ...mine, t: now() }).catch(() => {});
}
async function allowAll() {
  const motion = PU.startHeading(); // has to be first: iPhones only allow it straight from the tap
  startLocation(true);
  await motion;
  const wantMic = E.videosOn(S.room);
  if (!PU.camOK() || (wantMic && !PU.micOK())) {
    const ask = async (audio) => FX.closeMedia(await FX.openMedia({ video: { facingMode: 'user' }, audio }));
    try { await ask(wantMic); PU.setCam(true); if (wantMic) PU.setMic(true); }
    catch (e) { try { await ask(false); PU.setCam(true); if (wantMic) { PU.setMic(false); toast("The mic didn't start. You can still play, your videos just won't have sound"); } } catch (x) { PU.setCam(false); } }
  }
  S.askedAll = true; S.readyT = 0; reportReady(); render();
}
// ---------- sound test: plays the 3 sounds that matter, then asks if you heard them ----------
const SND = [['jingle', 'JINGLE BELLS', 3500], ['reveal', 'THE ALARM', 2100], ['cannon', 'THE CANNON', 2600]];
async function soundTest() {
  const run = S.sndRun = (S.sndRun || 0) + 1;
  for (let i = 0; i < SND.length; i++) {
    S.snd = { state: 'play', i }; render();
    const ok = await FX.playTest(SND[i][0]);
    if (run !== S.sndRun || !S.snd) return;
    if (!ok) { S.snd = { state: 'no' }; render(); return; }
    await new Promise((r) => setTimeout(r, SND[i][2]));
    if (run !== S.sndRun || !S.snd) return;
  }
  FX.stopSound(); S.snd = { state: 'ask' }; render();
}
function soundCard() {
  if ((DEMO && !S.tourReady) || (PU.soundOK() && !S.snd)) return '';
  const x = S.snd || {};
  let body;
  if (x.state === 'play') body = `<p class="soft">Now playing...</p><div class="list">${SND.map(([, n], i) => `<div class="row between"><b>${n}</b><span class="label ${i < x.i ? 'mint' : i === x.i ? 'gold' : ''}">${i < x.i ? 'PLAYED' : i === x.i ? 'LISTEN!' : 'NEXT'}</span></div>`).join('')}</div>`;
  else if (x.state === 'ask') body = `<p class="big" style="font-size:24px;text-align:center">DID YOU HEAR ALL 3?</p><div class="grid2"><button class="btn mint" data-act="snd-yes">YES, LOUD</button><button class="btn ghost" data-act="snd-no">NO</button></div><button class="link" data-act="sound-test">Play it again</button>`;
  else if (x.state === 'no') body = `<p class="soft">Try these, then play it again:</p><div class="list soft"><p class="soft">1. Turn the volume all the way up with the side buttons.</p><p class="soft">2. Turn off Silent Mode.</p><p class="soft">3. Disconnect AirPods or Bluetooth.</p><p class="soft">4. Close any app that's playing music.</p></div><button class="btn cyan" data-act="sound-test">PLAY IT AGAIN</button>`;
  else body = `<p class="soft">Turn your volume all the way up. You'll hear Jingle Bells, the alarm and the cannon.</p><button class="btn cyan" data-act="sound-test">PLAY THE SOUNDS</button>`;
  return `<div class="card" style="border-color:var(--cyan)"><p class="label cyan">SOUND TEST</p>${body}</div>`;
}
const roundOn = () => ['hide', 'seek'].includes(phase());

function onFix(pos) {
  const p = { lat: pos.coords.latitude, lng: pos.coords.longitude, acc: Math.round(pos.coords.accuracy), t: now() };
  S.loc = p; S.locT = Date.now(); S.locErr = null;
  try { if (!DEMO) localStorage.setItem('mh-loc', '1'); } catch (e) {}
  if (nearJail(p, S.room?.jail || JOINVILLE.jail, p.acc)) S.jailT = now();
  const prevZone = S.zone;
  S.zone = zoneStatus(p, PU.myZone(), p.acc);
  if (p.acc <= 25) {
    if (S.lastPt) { const d = distM(S.lastPt, p); if (d >= 3 && d < 60) S.distBuf += d; if (d >= 3) S.lastPt = p; } else S.lastPt = p;
  }
  if (S.code && (Date.now() - S.lastSent > 3000 || prevZone !== S.zone)) {
    sendLoc();
  }
  if (prevZone !== S.zone) render();
}
async function keepAwake() {
  try { if ('wakeLock' in navigator && !S.wake) { S.wake = await navigator.wakeLock.request('screen'); S.wake.addEventListener('release', () => { S.wake = null; }); } } catch (e) {}
}
function letSleep() { try { S.wake?.release(); } catch (e) {} S.wake = null; }
document.addEventListener('visibilitychange', () => { if (!document.hidden && ['hide', 'seek'].includes(phase())) keepAwake(); });

// ---------- rendering ----------
function render() {
  let html;
  if (!S.code) html = homeView();
  else if (!S.room || !me()) html = `<div class="screen center"><p class="muted">Connecting...</p></div>`;
  else if (!me().approved) html = pendingView();
  else {
    const ph = phase();
    html = ['hide', 'seek'].includes(ph) ? gameView(ph) : lobbyView(ph);
  }
  if (S.toast) html += `<div class="toast" role="status" data-act="toast-x"><button class="bx" data-act="toast-x" aria-label="Hide this">&#10005;</button>${S.toastHtml || esc(S.toast)}</div>`;
  $app.innerHTML = html;
  if (S.room && S.code) try { PU.gasTick(); } catch (e) { console.error(e); }
  updateClocks();
  renderModal(true);
  if (S.room && S.code) try { backTick(); } catch (e) { console.error(e); }
}

function homeView() {
  const h = S.home;
  const msg = h.msg ? `<div class="banner red">${esc(h.msg)}</div>` : '';
  if (h.step === 'name') {
    const room = h.roster || {};
    const names = h.hosting ? E.ROSTER : Object.values(room.roster || {});
    const taken = (n) => !h.hosting && room.players?.[E.pidOf(n)]?.uid && room.players[E.pidOf(n)].uid !== S.uid;
    return `<div class="screen">
      <p class="label cyan">${h.hosting ? 'HOST A GAME' : 'ROOM ' + esc(h.code)}</p>
      <h1 class="logo" style="font-size:32px;text-align:left">WHO ARE YOU?</h1>${msg}
      <div class="grid2">${names.map((n) => `<button class="chip ${taken(n) ? 'taken' : ''}" data-act="pick" data-name="${esc(n)}" ${taken(n) ? 'disabled' : ''}>${esc(n)}${taken(n) ? '<span class="tag">IN</span>' : ''}</button>`).join('')}</div>
      <button class="link" data-act="home-back">Back</button></div>`;
  }
  return `<div class="screen">
    <div style="text-align:center;padding-top:20px"><p class="label cyan">PLAYER SELECT</p><h1 class="logo">MANHUNT<br>LIVE</h1><p class="muted">Glow-in-the-dark edition</p>${BETA ? '<p class="label gold">TEST ROOM LINK · NOT THE PARTY ROOM</p>' : ''}</div>${msg}
    <div class="card"><label class="label" for="code">ROOM CODE</label>
      <input id="code" class="field code" maxlength="4" autocomplete="off" autocapitalize="characters" value="${esc(h.code)}" placeholder="----">
      <button class="btn" data-act="find">JOIN GAME</button>
      <p class="muted" style="text-align:center">Or scan the QR code on the TV</p></div>
    <div class="spacer"></div>
    <button class="link" data-act="host">Host a new game</button>
    ${DEMO ? '<p class="label coral" style="text-align:center">DEMO MODE · FAKE PLAYERS</p>' : ''}</div>`;
}

function pendingView() {
  return `<div class="screen center"><p class="label cyan">ROOM ${esc(S.code)}</p><h1 class="logo" style="font-size:30px">HOLD UP,<br>${esc(me().name.toUpperCase())}</h1>
    <p class="soft">Waiting for ${esc(nameOf(S.room.host))} to let you in.</p>${locationCard()}<button class="link" data-act="leave">Wrong name? Go back</button></div>`;
}

function jailDist() {
  if (!S.loc) return 'Turn on location first.';
  return `You're about ${Math.round(distM(S.loc, S.room?.jail || JOINVILLE.jail))} m from the jail.`;
}
const NEEDS = { sound: 'Sound test', location: 'Location', camera: 'Camera', microphone: 'Microphone (for videos)', compass: 'Motion (compass)' };
const needKeys = () => Object.keys(NEEDS).filter((k) => k !== 'microphone' || E.videosOn(S.room));
const FIX = {
  location: 'Location is blocked. iPhone: Settings > Privacy & Security > Location Services > Safari Websites > While Using. Then close and reopen the app.',
  camera: 'Camera is blocked. iPhone: Settings > Apps > Safari > Camera > Allow. Then close and reopen the app.',
  microphone: 'Tap ALLOW EVERYTHING again, then tap Allow for the microphone.',
  compass: 'Motion is blocked. Close the app fully, reopen it, tap ALLOW EVERYTHING, then tap Allow.',
};
function locationCard() {
  if (DEMO && !S.tourReady) return '';
  const miss = myMissing();
  if (!miss.length) return '';
  const finding = S.locOn && !S.locErr && miss.includes('location');
  const perms = miss.filter((k) => k !== 'sound');
  const stuck = perms.filter((k) => (k === 'location' ? S.locErr === 'blocked' : S.askedAll));
  return `<div class="card" style="border-color:var(--gold)"><p class="label gold">GET YOUR PHONE READY</p>
    <p class="soft">The round can't start until every phone has all ${needKeys().length}. ${perms.length ? 'Tap the button, then tap <b>Allow</b> each time.' : 'Just the sound test left, right above this.'}</p>
    <div class="list">${needKeys().map((k) => `<div class="row between"><b>${NEEDS[k]}</b><span class="label ${miss.includes(k) ? (k === 'location' && finding ? 'gold' : 'coral') : k === 'microphone' && PU.micFailed() ? 'gold' : 'mint'}">${miss.includes(k) ? (k === 'location' && finding ? 'FINDING YOU...' : 'NOT YET') : k === 'microphone' && PU.micFailed() ? 'NO SOUND' : 'READY'}</span></div>`).join('')}</div>
    ${stuck.map((k) => `<p class="muted" style="color:var(--coral)">${esc(FIX[k])}</p>`).join('')}
    ${!perms.length || (finding && perms.length === 1) ? '' : '<button class="btn cyan" data-act="allow-all">ALLOW EVERYTHING</button>'}</div>`;
}
const waitingOn = () => (DEMO && !S.tourReady ? [] : E.notReady(S.room, now()));
const needText = (m) => (m.length === needKeys().length ? "hasn't set up their phone" : 'needs ' + m.map((k) => (k === 'sound' ? 'sound test' : k)).join(' + '));
function readyList() {
  if (DEMO && !S.tourReady) return '';
  const w = waitingOn();
  if (!w.length) return `<p class="label mint" style="text-align:center">EVERYONE'S READY</p>`;
  return `<div class="card dash"><p class="label gold">NOT READY YET</p><div class="list">${w.map((x) => `<div class="row between"><span style="flex:none">${nameRow(x.pid, 26)}</span><span class="muted" style="text-align:right">${esc(needText(x.missing))}</span></div>`).join('')}</div></div>`;
}

function lobbyView(ph) {
  const room = S.room, players = room.players || {};
  const approved = Object.entries(players).filter(([, p]) => p.approved);
  const pending = Object.entries(players).filter(([, p]) => !p.approved);
  const r = room.round;
  let result = '';
  if (ph === 'over' && r) {
    const label = { seekers: 'SEEKERS WIN', hiders: 'HIDERS WIN', none: 'NO WINNER' }[r.winner] || 'ROUND OVER';
    const why = r.stoppedBy ? `${esc(r.stoppedBy)} stopped the game` : esc(r.endReason || '');
    result = `<div class="card" style="text-align:center"><p class="label cyan">ROUND ${r.n} OVER</p><p class="big" style="color:var(--gold)">${label}</p><p class="muted">${why}</p></div>`;
  }
  const hostBits = isHost() ? hostPanel(approved, pending) : playerPanel(approved);
  return `<div class="screen">
    <div class="row between"><p class="label">ROOM ${esc(S.code)}</p><p class="label">YOU: ${esc(me().name.toUpperCase())}${isHost() ? ' · HOST' : ''}</p></div>
    ${betaOn() ? betaOn().gongCard() + betaOn().lobbyCard() : ''}${result}${backCard()}${ph === 'over' ? '<button class="btn cyan" data-act="album">SELFIE ALBUM</button>' : ''}${soundCard()}${locationCard()}${readyList()}${hostBits}
    ${scoreboardHtml(ph === 'over' || (r?.n || 0) > 0)}
    ${CH.chatPreviewHtml()}
    ${profileBar()}
    <div class="row"><button class="link" data-act="howto">How to play</button><button class="link" data-act="more">More</button></div></div>`;
}

function hostPanel(approved, pending) {
  const room = S.room;
  const hasPair = room.players?.javi?.approved && room.players?.michelle?.approved;
  const ready = approved.filter(([, p]) => p.playing).length;
  const s = room.settings || E.DEFAULTS;
  const firstRound = !(room.round?.n), nSeek = E.seekersN(room), pairOn = !DEMO && S.pid === 'javi' && !!S.seen.pair, apartOn = !pairOn && S.seen.apart !== false;
  return `${pending.length ? `<div class="card"><p class="label gold">WANTS TO JOIN</p>${pending.map(([pid, p]) => `<div class="row between"><b>${nameRow(pid, 36)}</b><div class="row"><button class="btn mint sm" style="width:auto" data-act="approve" data-pid="${pid}">LET IN</button><button class="link danger" data-act="decline" data-pid="${pid}">No</button></div></div>`).join('')}</div>` : ''}
    <div class="card"><div class="row between"><h2>PLAYERS</h2><p class="label mint">${ready} PLAYING</p></div>
      <p class="muted">Tap a name to sit them out.</p>
      <div class="grid2">${approved.map(([pid, p]) => `<button class="chip ${p.playing ? '' : 'off'}" data-act="toggle" data-pid="${pid}">${nameRow(pid)}${nSeek ? '' : `<span class="dot ${teamDot(pid)}"></span>`}</button>`).join('')}</div>
      <label class="toggle">Perks on (try round 1 without)<input type="checkbox" id="perks" ${s.perks ? 'checked' : ''}></label>
      <label class="toggle">Videos (re-rolls + jail spin)<input type="checkbox" id="videos" ${E.videosOn(room) ? 'checked' : ''}></label>
      <label class="toggle">Test mode (fast timers)<input type="checkbox" id="fast" ${s.fast ? 'checked' : ''}></label>
      ${s.fast ? `<p class="muted" style="margin:-4px 0 4px">Spins every 15 s, catches and rescues confirm in 10 s, camping check after 20 s, recruit lock 20 s, poke every 10 s. Turn off for the party.</p>` : ''}
      <label class="label" for="seekers">SEEKERS TO START WITH<select id="seekers" class="field" style="height:44px;font-size:15px">${[1, 2, 3, 4, 5].filter((v) => v === 2 || v === nSeek || (v === 1 ? ready <= 4 : v < ready)).map((v) => `<option ${nSeek === v ? 'selected' : ''} value="${v}">${v === 1 ? '1 seeker (small tests)' : v + ' seekers'}</option>`).join('')}<option ${nSeek === 0 ? 'selected' : ''} value="0">Half of everybody (two teams)</option></select></label>
      ${nSeek ? '<p class="muted" style="margin:-4px 0 4px">New seekers every round, so everybody gets a turn.</p>' : `<label class="toggle">New teams this round<input type="checkbox" id="reshuffle" ${firstRound ? 'checked disabled' : S.reshuffle ? 'checked' : ''}></label>`}
      <div class="grid2"><label class="label" for="seekmin">SEEK TIME<select id="seekmin" class="field" style="height:44px;font-size:15px">${(s.fast ? [120, 300, 600, 900] : [600, 900, 1200]).map((v) => `<option ${s.seekSec === v ? 'selected' : ''} value="${v}">${secLabel(v)}</option>`).join('')}</select></label>
      <label class="label" for="hidemin">HIDE TIME<select id="hidemin" class="field" style="height:44px;font-size:15px">${(s.fast ? [15, 30, 60, 120] : [60, 120, 180]).map((v) => `<option ${s.hideSec === v ? 'selected' : ''} value="${v}">${secLabel(v)}</option>`).join('')}</select></label></div>
      <button class="btn ${waitingOn().length ? 'ghost' : ''}" data-act="start" ${ready < 2 ? 'disabled' : ''}>${waitingOn().length && ready >= 2 ? `WAITING ON ${waitingOn().length} PHONE${waitingOn().length > 1 ? 'S' : ''}` : `START ROUND ${(room.round?.n || 0) + 1}`}</button>
      <button class="btn ghost sm" data-act="qr">SHOW QR FOR THE TV</button>
      ${hasPair ? `<p class="label" style="margin-top:6px">ONLY THE HOST SEES THIS</p>
      ${!DEMO && S.pid === 'javi' ? `<label class="toggle">Put me on Michelle's team<input type="checkbox" id="pair" ${pairOn ? 'checked' : ''}></label>` : ''}
      <label class="toggle">Keep Javi &amp; Michelle apart<input type="checkbox" id="apart" ${apartOn ? 'checked' : ''} ${pairOn ? 'disabled' : ''}></label>
      <p class="muted" style="margin:-4px 0 0">${pairOn ? 'You two are on the same team until you turn this off.' : apartOn ? (nSeek ? 'Apart means one of you two is a seeker every round.' : 'You two are always on different teams.') : 'Both off: totally random.'}</p>` : ''}</div>`;
}

function avatarHtml(pid, size = 28) {
  const img = S.room?.avatars?.[pid];
  const nm = nameOf(pid) || '?';
  const style = `width:${size}px;height:${size}px;border-radius:${Math.max(4, size / 7)}px;border:2px solid #000;flex:none;object-fit:cover`;
  if (img) return `<img src="${img}" alt="" style="${style};display:block">`;
  const cols = ['#FF6B6B', '#5EE6A8', '#4CC9F0', '#FFD23F'];
  const c = cols[[...nm].reduce((a, ch) => a + ch.charCodeAt(0), 0) % 4];
  return `<span aria-hidden="true" style="${style};background:${c};color:#0E0B1F;display:inline-flex;align-items:center;justify-content:center;font-family:var(--hd);font-size:${Math.round(size * 0.45)}px">${esc(nm.split(' ').map((w) => w[0]).join('').slice(0, 2))}</span>`;
}
const nameRow = (pid, size = 28) => `<span style="display:inline-flex;align-items:center;gap:8px;min-width:0">${avatarHtml(pid, size)}<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(nameOf(pid))}</span></span>`;

function shrinkUrl(url, size, q) {
  return new Promise((res) => {
    const im = new Image();
    im.onload = () => {
      const c = document.createElement('canvas'); c.width = size; c.height = size;
      const sq = Math.min(im.width, im.height);
      c.getContext('2d').drawImage(im, (im.width - sq) / 2, (im.height - sq) / 2, sq, sq, 0, 0, size, size);
      res(c.toDataURL('image/jpeg', q));
    };
    im.onerror = () => res(null);
    im.src = url;
  });
}
function askProfile() {
  PU.openSelfie({ need: 1, title: 'PROFILE PIC', sub: 'Live selfie only. Your player pic for tonight. It shows next to your name, and when you get caught. Saved to the party album.',
    onOk: async (f, photo) => {
      const small = await shrinkUrl(photo, 160, 0.75);
      if (small) await E.setAvatar(S.db, S.code, S.pid, small);
      S.myPic = { code: S.code, pid: S.pid, img: photo };
      const key = await PU.savePhoto('profile', photo);
      // remember which album photo is the current profile pic, so the full-size one can be opened later
      if (key) await S.db.set(`rooms/${S.code}/avatarKeys/${S.pid}`, key).catch(() => {});
      toast(key ? 'Looking good! Saved to the album' : 'New pic is set, but it did not save to the album. Check signal');
    } });
}

// tap your profile at the bottom: full-screen photo, RETAKE PHOTO bottom right (live camera only)
const profileBar = () => `<button class="profile-bar" data-act="my-profile" aria-label="Open my profile picture">${avatarHtml(S.pid, 40)}<span class="pb-name">${esc(me().name)}</span><span class="label cyan">MY PIC</span></button>`;
async function openProfile() {
  const L = document.getElementById('layer'), code = S.code, pid = S.pid;
  const small = S.room?.avatars?.[pid];
  const mine = S.myPic && S.myPic.code === code && S.myPic.pid === pid ? S.myPic.img : null;
  const img = mine || small;
  L.hidden = false;
  L.innerHTML = `<div class="profile-full">${img ? `<img data-pf-img src="${img}" alt="Your profile picture">` : `<div class="pf-none">${avatarHtml(pid, 160)}<p class="soft">No photo yet.</p></div>`}
    <div class="pf-foot"><button class="btn ghost sm" data-pf="close">BACK</button><button class="btn sm" data-pf="retake">${img ? 'RETAKE PHOTO' : 'TAKE PHOTO'}</button></div></div>`;
  L.onclick = (ev) => {
    const b = ev.target.closest('[data-pf]'); if (!b) return;
    L.onclick = null; L.hidden = true; L.innerHTML = '';
    if (b.dataset.pf === 'retake') askProfile();
  };
  const key = S.room?.avatarKeys?.[pid];
  if (!mine && key) {
    const ph = await S.db.get(`photos/${code}/${key}`).catch(() => null);
    const el = L.querySelector('[data-pf-img]');
    if (ph?.img) { S.myPic = { code, pid, img: ph.img }; if (el) el.src = ph.img; }
  }
}

function playerPanel(approved) {
  const room = S.room, s = room.settings || E.DEFAULTS;
  const nSeek = E.seekersN(room), myTeam = nSeek ? null : room.teams?.[S.pid];
  const playing = approved.filter(([, p]) => p.playing);
  const sitting = approved.filter(([, p]) => !p.playing);
  return `<div class="card">
      ${myTeam ? `<div class="role ${myTeam === 'red' ? 'seeker' : 'hider'}" style="padding:10px 14px"><div><p class="label" style="color:var(--bg)">YOUR TEAM</p><h1 style="font-size:24px">${E.TEAM_NAME[myTeam].toUpperCase()}</h1></div></div>` : ''}
      <div class="row between"><h2>WHO'S HERE</h2><p class="label mint">${playing.length} PLAYING</p></div>
      <div class="grid2">${playing.map(([pid, p]) => `<div class="chip" style="cursor:default${pid === S.pid ? ';border-color:var(--gold)' : ''}">${nameRow(pid)}${pid === room.host ? '<span class="tag">HOST</span>' : nSeek ? '' : `<span class="dot ${teamDot(pid)}"></span>`}</div>`).join('')}</div>
      ${sitting.length ? `<p class="muted">Sitting out: ${esc(sitting.map(([, p]) => p.name).join(', '))}</p>` : ''}
      ${room.teams && !nSeek ? `<p class="muted"><span class="dot red" style="display:inline-block"></span> Candy Cane &nbsp; <span class="dot" style="display:inline-block"></span> Mistletoe</p>` : ''}
    </div>
    <div class="card flat"><p class="label cyan">NEXT ROUND</p>
      <div class="grid2"><div class="stat"><span class="label">HIDE</span><b style="font-size:22px">${secLabel(s.hideSec).toUpperCase()}</b></div>
      <div class="stat"><span class="label">SEEK</span><b style="font-size:22px">${secLabel(s.seekSec).toUpperCase()}</b></div></div>
      <p class="soft">Perks: <b style="color:${s.perks ? 'var(--mint)' : 'var(--muted)'}">${s.perks ? 'ON' : 'OFF'}</b>. ${nSeek ? `${nSeek} seekers to start, new ones every round. ` : ''}${esc(nameOf(room.host))} starts the round. Everyone starts at the play structure.</p></div>`;
}

function teamDot(pid) {
  const t = S.room?.teams?.[pid];
  return t === 'red' ? 'red' : t === 'green' ? '' : 'wait';
}

function scoreboardHtml(show) {
  const rows = E.leaderboard(S.room).slice(0, 4);
  if (!show || !rows.some((r) => r.pts > 0)) return '';
  const aw = E.awards(S.room);
  const ord = ['1ST', '2ND', '3RD', '4TH'];
  return `<div class="card flat"><h2>HIGH SCORES</h2><div class="list">${rows.map((r, i) => `<div class="score ${i === 0 ? 'first' : ''}"><span class="n">${ord[i]}</span>${avatarHtml(r.pid, 34)}<span class="who">${esc(r.name.toUpperCase())}</span><span class="pts">${r.pts}</span></div>`).join('')}</div>
    ${aw.length ? `<div class="grid2">${aw.map((a) => `<div class="award"><span class="label gold">${a.label}</span><b>${esc(a.name)}</b><span>${a.desc}</span></div>`).join('')}</div>` : ''}</div>`;
}

function gameView(ph) {
  const room = S.room, st = myState() || { role: 'watch', status: 'watch' };
  const states = room.state || {};
  const hiders = Object.entries(states).filter(([, v]) => v.role === 'hider');
  const free = hiders.filter(([, v]) => v.status === 'free');
  const jailed = hiders.filter(([, v]) => v.status === 'jail');
  const team = room.teams?.[S.pid];
  const roleName = st.role === 'seeker' ? 'SEEKER' : st.role === 'hider' ? 'HIDER' : 'WATCHING';
  const banners = gameBanners(ph, st, free);
  let main = '';
  if (st.status === 'jail') {
    const pokeAt = P.pokeReady(room, S.pid, now());
    const myRescue = room.rescues?.[S.pid];
    main = `<div class="card" style="text-align:center;border-color:var(--coral)"><p class="label coral">YOU GOT CAUGHT</p><p class="big">IN JAIL</p><p class="soft">Wait at jail. A teammate can tag you out.</p></div>
      ${myRescue?.status === 'pending' && myRescue.claimedBy === 'prisoner' ? PU.closable('wr' + myRescue.t, `<div class="banner cyan"><span>Waiting for ${esc(nameOf(myRescue.rescuer))} to confirm</span></div>`, Infinity) : ''}
      <div class="grid2"><button class="btn mint sm" data-act="freed" ${ph !== 'seek' ? 'disabled' : ''}>I GOT FREED</button>
        <button class="btn cyan sm" data-act="poke" ${ph !== 'seek' || pokeAt ? 'disabled' : ''}>${pokeAt ? `POKE IN <span data-clock="until:${pokeAt}"></span>` : 'POKE A SEEKER'}</button></div>
      ${betaOn() ? betaOn().jailBtn() + betaOn().savingHtml() : ''}
      <p class="muted" style="text-align:center">Got tagged out? Tap I got freed. Want to join the seekers? Poke one.</p>`;
  } else if (st.status === 'out') {
    main = `<div class="card flat"><p class="soft">You're out this round. You'll be back in next round.</p></div>`;
  } else if (st.status === 'watch') {
    main = `<div class="card flat"><p class="soft">You'll join at the next round.</p></div>`;
  } else if (st.role === 'seeker') {
    const mine = Object.entries(room.catches || {}).filter(([, c]) => c.seeker === S.pid && c.status === 'pending');
    main = `${mine.map(([h, c]) => PU.closable('wc' + h + c.t, `<div class="banner cyan"><span>Waiting for ${esc(nameOf(h))} to confirm (<span data-clock="catch:${h}"></span>s)</span></div>`, Infinity)).join('')}
      <button class="btn" data-act="tag" ${ph !== 'seek' ? 'disabled' : ''}>${ph === 'seek' ? 'I TAGGED SOMEONE' : 'STAY AT THE PLAY STRUCTURE'}</button>
      ${ph === 'hide' ? `<div class="card" style="border-color:var(--gold);text-align:center"><p class="label gold">WHILE YOU WAIT</p><p class="big" style="font-size:26px;margin:0">WANNA PLAY A LITTLE GAME?</p>
        <p class="soft" style="margin:0">Your friends' faces are popping out of the trees. Bonk them.</p><button class="btn" data-act="bonk">BONK A FRIEND</button></div>` : ''}`;
  } else if (st.role === 'hider') {
    const used = room.freedBy?.[S.pid];
    const here = iAmAtJail(), canGo = !used && ph === 'seek' && jailed.length;
    main = `<button class="btn mint" data-act="free" ${!canGo || !here ? 'disabled' : ''}>${used ? 'JAILBREAK USED' : canGo && !here ? 'GET TO THE JAIL TO FREE SOMEONE' : 'FREE SOMEONE FROM JAIL'}</button>
      <p class="muted" style="text-align:center">${used ? `You freed ${esc(nameOf(used))}. One jailbreak per round.` : (!jailed.length ? 'Nobody is in jail right now.' : here ? 'Tag them, then tap this.' : `<span data-jaildist>${jailDist()}</span>`) + ' You can only free 1 person per round.'}</p>`;
  }
  return `<div class="screen">
    <div class="row between"><p class="label">ROUND ${room.round.n}</p><p class="label">YOU: ${esc(me().name.toUpperCase())}</p></div>
    <div class="role ${st.role}"><div><p class="label" style="color:var(--bg)">${team ? 'TEAM ' + E.TEAM_NAME[team].toUpperCase() : ''}</p><h1>${roleName}</h1></div></div>
    ${banners}${PU.effectBanners(st)}
    <div class="card" style="align-items:center"><p class="label cyan">${ph === 'hide' ? (st.role === 'seeker' ? 'SEEKERS GO IN' : 'HIDE! TIME LEFT') : 'TIME LEFT'}</p>
      <p class="timer" data-clock="round">--:--</p><div class="bar"><div data-clock="bar"></div></div></div>
    <div class="grid2"><div class="stat"><span class="label">HIDERS LEFT</span><b style="color:var(--mint)">${free.length}<span style="font-size:18px;color:var(--muted)">/${hiders.length}</span></b></div>
      <div class="stat"><span class="label">IN JAIL</span><b style="color:var(--coral)">${jailed.length}</b></div></div>
    ${main}${PU.perkCard(st, ph)}
    <div class="feed">${feed(3)}</div>
    ${CH.chatPreviewHtml()}
    <div class="spacer"></div>
    ${profileBar()}
    <div class="row"><button class="link" style="flex:1" data-act="out">I'm out</button><button class="link danger" style="flex:1" data-act="stop">Stop game</button><button class="link" data-act="more">More</button></div></div>`;
}

function gameBanners(ph, st, free) {
  const room = S.room, out = [];
  if (!S.locOn || !S.loc) out.push(S.locErr ? `<div class="banner red">Your location isn't working. Text Javi!</div>` : `<button class="btn cyan sm" data-act="loc">TURN ON LOCATION</button>`);
  else if (Date.now() - S.locT > 45000) out.push(`<div class="banner red pulse">Location stopped. Reopen the app.</div>`);
  if (S.zone === 'out' && S.loc && !(st.status === 'free' && PU.gasInfo())) { // during gas, the gas box tells them where to go
    const myst = myState();
    if (ph === 'seek' && myst?.role === 'hider' && myst.status === 'free' && S.outSince) {
      const left = S.outSince + P.OUT_GRACE - Date.now();
      out.push(left > 0
        ? `<div class="banner red pulse">OUT OF THE ZONE! Seekers were told. Get back in <span data-clock="until:${now() + left}"></span> or they see where you are</div>`
        : `<div class="banner red pulse">SEEKERS CAN SEE YOU! Get back in the zone</div>`);
    } else out.push(`<div class="banner red pulse">GET BACK IN THE ZONE</div>`);
  }
  const jail = room.jail || JOINVILLE.jail;
  const locs = room.locs || {};
  const fresh = (l) => l && now() - l.t < 60000;
  const anyJailed = Object.values(room.state || {}).some((v) => v.status === 'jail');
  if (ph === 'seek' && anyJailed && st.role === 'seeker' && free.some(([pid]) => fresh(locs[pid]) && nearJail(locs[pid], jail, locs[pid].acc))) {
    out.push(PU.closable('nearjail', `<div class="banner cyan pulse">A hider is near the jail!</div>`));
  }
  if (ph === 'hide' && st.role === 'hider') {
    const left = Object.entries(room.state || {}).some(([pid, v]) => v.role === 'seeker' && fresh(locs[pid]) && distM(locs[pid], startSpot()) > 40 + Math.min(locs[pid].acc || 0, 20));
    if (left) out.push(PU.closable('early', `<div class="banner gold">A seeker left the start early!</div>`));
  }
  if (isHost()) {
    const lost = Object.entries(room.state || {}).filter(([pid, v]) => ['free', 'seeker'].includes(v.status) && locs[pid] && now() - locs[pid].t > 120000).map(([pid]) => nameOf(pid));
    if (lost.length) out.push(PU.closable('lost', `<div class="banner gold">Signal lost: ${esc(lost.join(', '))}</div>`));
    const outZone = Object.entries(locs).filter(([pid, l]) => fresh(l) && l.zone === 'out' && room.state?.[pid] && !['out', 'watch'].includes(room.state[pid].status)).map(([pid]) => nameOf(pid));
    if (outZone.length) out.push(PU.closable('outz', `<div class="banner gold">Out of zone: ${esc(outZone.join(', '))}</div>`));
  }
  return out.join('');
}

// "tribute caught" on every phone, the seeker who caught them included. If the phone was locked or closed
// when it happened, it plays when they come back (up to 2 min later, newest 3), and never twice.
const FALLEN_MS = 120000;
function checkFallen() {
  if (document.hidden) return; // nobody's looking, so wait until they are
  const caught = Object.entries(S.room.catches || {}).filter(([, c]) => (c.status === 'yes' || c.status === 'auto') && c.resolvedAt)
    .map(([h, c]) => ({ h, by: c.seeker, t: c.resolvedAt, k: h + c.resolvedAt }));
  const save = () => { if (!DEMO) try { localStorage.setItem('mh-fallen', JSON.stringify({ code: S.code, seen: S.fallenSeen })); } catch (e) {} };
  if (!S.fallenSeen || S.fallenCode !== S.code) {
    let old = null;
    if (!DEMO) try { old = JSON.parse(localStorage.getItem('mh-fallen') || 'null'); } catch (e) {}
    S.fallenCode = S.code;
    S.fallenSeen = old?.code === S.code && old.seen ? old.seen : Object.fromEntries(caught.map((c) => [c.k, 1]));
    save();
  }
  const fresh = caught.filter((c) => !S.fallenSeen[c.k]);
  if (!fresh.length) return;
  fresh.forEach((c) => { S.fallenSeen[c.k] = 1; });
  save();
  fresh.filter((c) => now() - c.t < FALLEN_MS).sort((x, y) => x.t - y.t).slice(-3).forEach((c) => showFallen(c.h, c.by));
}

// ---------- round over: everybody back to the play structure ----------
const startSpot = () => S.room?.start || JOINVILLE.start;
const FT = 3.281;
function backInfo() {
  const r = S.room?.round;
  if (!S.room || betaOn()?.gongOn() || phase() !== 'over' || !r?.endedAt || !me()?.approved || now() - r.endedAt > 15 * 60000) return null;
  const start = startSpot(), rows = [];
  for (const [pid, p] of Object.entries(S.room.players || {})) {
    if (!p.approved || p.bot || !(pid === S.pid || S.room.state?.[pid])) continue;
    const l = pid === S.pid && S.loc ? S.loc : S.room.locs?.[pid];
    if (!l) { rows.push({ pid, none: true }); continue; }
    const d = distM(l, start);
    rows.push({ pid, l, d, old: now() - l.t > 120000, back: d <= 25 + Math.min(l.acc || 0, 15) });
  }
  const out = rows.filter((x) => !x.back && !x.none);
  if (!out.length) return null; // everyone's back: the map goes away by itself
  return { k: 'back' + r.n + (S.room.epoch || ''), n: r.n, winner: r.winner, start, rows, out, mine: rows.find((x) => x.pid === S.pid) };
}
const backHidden = (b) => !b || !!S.hideBox?.[b.k];
const mapsFor = (W, H) => FX.backMapHtml({ zone: S.room.zone || JOINVILLE.zone, jail: S.room.jail || JOINVILLE.jail, start: startSpot(), W, H });
const backLive = '<p class="soft back-me" data-back-me></p>', backList = '<p class="muted" style="text-align:center" data-back-list></p>';
function backModal() {
  const b = backInfo();
  if (backHidden(b) || S.minimized?.[b.k]) return null;
  const win = { seekers: 'SEEKERS WIN', hiders: 'HIDERS WIN' }[b.winner];
  const W = Math.min(window.innerWidth, 520) - 28, H = Math.max(240, Math.min(window.innerHeight - 330, 620));
  return { key: b.k, min: b.k, cls: 'full', still: true, onShow: () => FX.play('ding'),
    html: `<div class="card fullcard"><p class="label cyan">ROUND ${b.n} OVER${win ? ` · ${win}` : ''}</p><p class="big">EVERYONE BACK TO THE PLAY STRUCTURE</p>
      ${backLive}${mapsFor(W, H)}${backList}<p class="label">TAP ANYWHERE TO SHRINK</p></div>` };
}
function backCard() {
  const b = backInfo();
  if (backHidden(b) || !S.minimized?.[b.k]) return '';
  return `<div class="card" style="border-color:var(--mint)"><div class="row between"><p class="label mint">BACK TO THE PLAY STRUCTURE</p><button class="bx" data-act="hide-box" data-k="${esc(b.k)}" aria-label="Hide this">&#10005;</button></div>
    ${backLive}${mapsFor(300, 240)}${backList}<button class="link" data-act="back-big" data-k="${esc(b.k)}">Full screen</button></div>`;
}
function backTick() {
  const b = backInfo();
  if (!b) { if (S.backOn) { S.backOn = false; if (phase() === 'over') toast("Everybody's back!"); } return; }
  S.backOn = true;
  const dots = b.rows.filter((x) => x.l && x.pid !== S.pid).sort((x, y) => y.back - x.back).map((x) => ({ lat: x.l.lat, lng: x.l.lng, color: x.back ? '#5EE6A8' : x.old ? '#A9A4C6' : '#FFD23F', r: x.back ? 5 : 7,
    name: x.back ? '' : nameOf(x.pid) + (x.old ? ` (${Math.round((now() - x.l.t) / 60000)} min ago)` : '') }));
  const m = b.mine;
  if (m?.l) dots.push({ lat: m.l.lat, lng: m.l.lng, color: '#2E86FF', r: 8, me: true, name: m.back ? '' : 'YOU' });
  FX.updateBackMap(dots);
  const el = document.querySelector('[data-back-me]'), ls = document.querySelector('[data-back-list]');
  if (el) {
    const deg = m?.l ? bearingDeg(m.l, b.start) : 0;
    const t = !m?.l ? 'Turn on your location to see how far you are.' : m.back ? "You're back. Hang tight for everyone else."
      : `${S.heading != null ? `<span class="back-arrow" style="transform:rotate(${Math.round(deg - S.heading)}deg)">&#11014;&#65038;</span> ` : ''}You're about ${m.d > 1600 ? `${(m.d / 1609).toFixed(1)} miles` : `${Math.round((m.d * FT) / 10) * 10} ft`} away. Head ${PU.dirName(deg)}.`;
    if (el.__h !== t) { el.__h = t; el.innerHTML = t; }
  }
  if (ls) {
    const total = b.rows.filter((x) => !x.none).length, t = `${total - b.out.length} of ${total} back. Still out: ${esc(b.out.map((x) => nameOf(x.pid)).join(', '))}`;
    if (ls.__h !== t) { ls.__h = t; ls.innerHTML = t; }
  }
}

function showFallen(pid, by) {
  const nm = nameOf(pid);
  const tm = S.room?.teams?.[pid];
  FX.fallen({ name: esc(nm.toUpperCase()), by: by ? (by === S.pid ? 'you' : esc(nameOf(by))) : '', avatar: S.room?.avatars?.[pid] || null, initials: esc(nm.split(' ').map((w) => w[0]).join('').slice(0, 2)),
    team: tm ? 'TEAM ' + E.TEAM_NAME[tm].toUpperCase() : '', round: S.room?.round?.n || 0 });
}

function feed(n) {
  const items = Object.values(S.room.log || {}).sort((a, b) => b.t - a.t).slice(0, n);
  return items.map((i) => `<p>${esc(i.text)}</p>`).join('');
}

// ---------- modals ----------
function renderModal(force) {
  if ((!S.room || !S.pid) && !S.userModal) { $modal.hidden = true; S.modalKey = ''; return; }
  let key = '', html = '', em = null, claim = null;
  const c = S.room?.catches?.[S.pid];
  const rs = S.room?.rescues?.[S.pid];
  const st = myState();
  const r = S.room?.round;
  if (c?.status === 'pending' && st?.status === 'free') {
    key = 'catch' + c.t;
    html = `<div class="card" style="border-color:var(--coral);text-align:center"><p class="label coral">HEADS UP</p>
      <p class="big">DID ${esc(nameOf(c.seeker).toUpperCase())}<br>TAG YOU?</p><p class="soft">Be honest. If you don't answer, it counts as a catch.</p>
      <p class="count" data-clock="catch:${S.pid}">30</p><p class="label">SECONDS</p>
      <div class="grid2"><button class="btn coral" data-act="catch-yes">YEAH</button><button class="btn ghost" data-act="catch-no">NOPE</button></div></div>`;
  } else if ((claim = Object.entries(S.room?.rescues || {}).find(([, r]) => r.status === 'pending' && r.claimedBy === 'prisoner' && r.rescuer === S.pid)) && st?.status === 'free') {
    key = 'claim' + claim[1].t;
    html = `<div class="card" style="border-color:var(--mint);text-align:center"><p class="label mint">JAILBREAK CHECK</p>
      <p class="big">DID YOU FREE<br>${esc(nameOf(claim[0]).toUpperCase())}?</p><p class="soft">They say you tagged them out of jail.</p>
      <div class="grid2"><button class="btn mint" data-act="claim-yes" data-pid="${claim[0]}">YES, I DID</button><button class="btn ghost" data-act="claim-no" data-pid="${claim[0]}">NO</button></div></div>`;
  } else if (rs?.status === 'pending' && rs.claimedBy !== 'prisoner' && st?.status === 'jail') {
    key = 'rescue' + rs.t;
    html = `<div class="card" style="border-color:var(--mint);text-align:center"><p class="label mint">JAILBREAK</p>
      <p class="big">DID ${esc(nameOf(rs.rescuer).toUpperCase())}<br>TAG YOU OUT?</p>
      <div class="grid2"><button class="btn mint" data-act="rescue-yes">YES, I'M FREE</button><button class="btn ghost" data-act="rescue-no">NO</button></div></div>`;
  } else if ((em = PU.effectModal(st || {}) || (S.userModal ? null : backModal()))) {
    key = em.key; html = em.html;
  } else if (S.userModal) {
    key = 'user' + S.userModal.key; html = S.userModal.html;
  } else if (r && phase() === 'hide' && !S.seen['safe' + S.code + (S.room.epoch || '') + r.n] && st && st.status !== 'watch') {
    key = 'safe' + r.n;
    html = `<div class="card"><p class="label gold">ROUND ${r.n} · SAFETY CHECK</p><h2>BEFORE YOU RUN</h2>
      <div class="list soft"><p class="soft">Stay off the streets and parking lots.</p><p class="soft">No climbing. Stay away from the water.</p><p class="soft">Don't go inside the swim center.</p><p class="soft">Gentle tags only. No tackling.</p><p class="soft">Keep it quiet, there are houses next door.</p></div>
      <button class="btn" data-act="safe-ok" data-n="${r.n}">GOT IT</button></div>`;
  } else if (me()?.approved && !S.seen.tut) {
    key = 'tut' + (S.tut || 0); html = tutorialHtml(S.tut || 0);
  }
  if (!key) { if (!$modal.hidden) { $modal.hidden = true; $modal.innerHTML = ''; } S.modalKey = ''; return; }
  if (em?.still && key === S.modalKey && !$modal.hidden) return; // the map stays put, only the dots move
  if (key !== S.modalKey || force) {
    if (key.startsWith('catch') && key !== S.modalKey) beep(3, 1100);
    if (key.startsWith('rescue') && key !== S.modalKey) beep(2, 990);
    if (em && key === em.key && key !== S.modalKey && em.onShow) em.onShow();
    // questions and alarms go over an open camera or chat, menus and the tutorial don't
    $modal.className = [em && key === em.key && em.cls, (em && key === em.key) || /^(catch|claim|rescue)/.test(key) ? 'top' : ''].filter(Boolean).join(' ');
    if (em && key === em.key && em.min) $modal.dataset.min = em.min; else delete $modal.dataset.min;
    if (key.startsWith('catch') && key !== S.modalKey) FX.play('alarm');
    S.modalKey = key; $modal.innerHTML = html; $modal.hidden = false; updateClocks(); PU.updateCompass();
  }
}

const TUT = [
  ['YOUR TEAM', 'The colored box at the top says if you are a SEEKER (red) or a HIDER (green). Teams change between rounds.'],
  ['TAGGING', 'Seekers: after a gentle tag, tap I TAGGED SOMEONE and pick who. Their phone asks them to confirm. No answer in 30 seconds counts as caught.'],
  ['JAIL + EXITS', 'Caught? Walk to jail. A free teammate can tag you out, but only at the jail, and each hider can only free 1 person per round. Bathroom or done? Tap I\'m out. Emergency? Tap Stop game.'],
  ['PERKS', 'When perks are on, you get a silly face to make. Take the selfie, then spin the wheel. Hold 1 perk, spin again every 2 minutes. Seekers can recruit prisoners with a selfie at jail. Your selfies are in the album after the round.'],
];
function tutorialHtml(i) {
  const [t, body] = TUT[i];
  return `<div class="card"><div class="steps">${TUT.map((_, j) => `<i class="${j === i ? 'on' : ''}"></i>`).join('')}</div>
    <p class="label cyan">HOW TO PLAY ${i + 1}/${TUT.length}</p><h2>${t}</h2><p class="soft">${body}</p>
    <div class="grid2"><button class="btn ghost" data-act="tut-back" ${i ? '' : 'disabled'}>BACK</button><button class="btn" data-act="tut-next">${i < TUT.length - 1 ? 'NEXT' : "LET'S GO"}</button></div>
    ${i < TUT.length - 1 ? '<button class="link" data-act="tut-close">Close</button>' : ''}</div>`;
}

function openModal(key, html) { S.userModal = { key, html }; renderModal(true); }
function closeModal() { S.userModal = null; renderModal(true); }

function chooser(title, label, items, act) {
  openModal(act + Date.now(), `<div class="card"><p class="label cyan">${label}</p><h2>${title}</h2>
    <div class="list">${items.length ? items.map(([pid, n]) => `<button class="chip" data-act="${act}" data-pid="${pid}">${nameRow(pid, 32)}</button>`).join('') : '<p class="muted">Nobody to pick right now.</p>'}</div>
    <button class="link" data-act="close">Cancel</button></div>`);
}

const STOP_STEPS = ['Stop the round for everyone?', 'Are you sure?', 'Are you triple sure?', "You're not just fat-fingering this, right?"];
function stopStep(i) {
  openModal('stop' + i, `<div class="card" style="text-align:center;border-color:var(--coral)"><p class="label coral">EMERGENCY STOP ${i + 1}/4</p>
    <p class="big" style="font-size:24px">${STOP_STEPS[i]}</p>
    <div class="grid2"><button class="btn coral" data-act="stop-next" data-i="${i}">${i < 3 ? 'YES' : 'STOP IT'}</button><button class="btn ghost" data-act="close">NEVER MIND</button></div></div>`);
}

function pokeChooser() {
  const nums = P.pokeReady(S.room, S.pid, now()) ? [] : P.seekerNumbers(S.room);
  const wait = P.pokeReady(S.room, S.pid, now());
  openModal('poke' + Date.now(), `<div class="card"><p class="label cyan">TAP A SEEKER ON THE SHOULDER</p><h2>POKE A SEEKER</h2>
    <p class="soft">Pick a number. They get a poke saying someone in jail wants to negotiate. They won't know it was you, but you'll find out who they are.</p>
    <div class="grid2">${P.seekerNumbers(S.room).map((p, i) => `<button class="chip" style="justify-content:center;font-family:var(--hd);font-size:18px" data-act="poke-pick" data-pid="${p}" data-n="${i + 1}" ${wait ? 'disabled' : ''}>SEEKER ${i + 1}</button>`).join('') || '<p class="muted">No seekers right now.</p>'}</div>
    <p class="muted">One poke every 30 seconds.</p><button class="link" data-act="close">Cancel</button></div>`);
}

function moreMenu() {
  const hostOpts = isHost()
    ? `${betaOn() && S.room?.settings?.beta && phase() === 'seek' ? '<button class="btn sm" data-act="beta-jail">PUT ME IN JAIL (BETA TEST)</button>' : ''}<button class="btn sm" data-act="edit-zone">EDIT ZONE &amp; JAIL ON MAP</button>
       <button class="btn ghost sm" data-act="set-jail">SET JAIL TO WHERE I'M STANDING</button>
       <button class="btn ghost sm" data-act="set-start">SET THE START TO WHERE I'M STANDING</button>
       ${S.room?.players?.[E.BOT.pid] ? `<button class="btn ghost sm" data-act="bot-remove">REMOVE TEST BOT</button>` : `<button class="btn ghost sm" data-act="bot-add">ADD TEST BOT (FAKE PLAYER)</button>`}
       <button class="btn ghost sm" data-act="add-name">ADD A NAME</button>
       <button class="btn ghost sm" data-act="release">LET SOMEONE REJOIN (NEW PHONE)</button>
       <button class="btn ghost sm" data-act="give-host">MAKE SOMEONE ELSE HOST</button>
       <button class="btn ghost sm" data-act="reset">RESET SCORES</button>
       <button class="btn coral sm" data-act="restart">START OVER AT ROUND 1</button>`
    : (S.pid === 'jeran' ? `<button class="btn ghost sm" data-act="take-host">TAKE OVER AS HOST</button>` : '');
  openModal('more', `<div class="card"><p class="label cyan">MORE</p>${hostOpts}
    ${roundOn() ? '<p class="muted" style="text-align:center;margin:0">The selfie album opens when the round is over.</p>' : '<button class="btn ghost sm" data-act="album">SELFIE ALBUM</button><button class="btn ghost sm" data-act="sound-test">TEST MY SOUND</button>'}
    <button class="btn ghost sm" data-act="reprofile">RETAKE PROFILE PIC</button>
    <button class="btn ghost sm" data-act="howto">HOW TO PLAY</button>
    <button class="link" data-act="close">Close</button>
    <p class="muted" style="text-align:center;margin:0">Version ${VERSION || 'local'}</p></div>`);
}

// ---------- selfie album ----------
async function openAlbum(code) {
  S.album = { code, items: null, open: null };
  renderAlbum();
  // no peeking during a round (the direct link too). A round someone forgot to end stops counting 2 min after its timer
  const rd = await S.db.get(`rooms/${code}/round`).catch(() => null);
  if (rd && ['hide', 'seek'].includes(E.effectivePhase(rd, now())) && now() < (rd.endsAt || 0) + 120000) { if (S.album) { S.album.locked = true; renderAlbum(); } return; }
  const raw = (await S.db.get(`photos/${code}`)) || {};
  if (!S.album) return;
  S.album.items = Object.entries(raw).map(([k, v]) => ({ k, ...v })).sort((x, y) => x.t - y.t);
  renderAlbum();
}
const KIND = { profile: 'PROFILE PIC', squad: 'SEEKER SELFIE', hider: 'HIDER SELFIE', recruit: 'RECRUIT' };
function polaroid(p) {
  return new Promise((res) => {
    const im = new Image();
    im.onerror = () => res(null);
    im.onload = () => {
      try {
        const w = 720, pad = 28, iw = w - pad * 2, ih = Math.round((im.height / im.width) * iw), c = document.createElement('canvas'), g = c.getContext('2d');
        const font = '700 38px Rubik, system-ui, sans-serif', lines = [];
        g.font = font;
        for (const word of p.face.split(' ')) { const l = lines.length - 1, t = l >= 0 ? `${lines[l]} ${word}` : word; if (l >= 0 && g.measureText(t).width <= iw - 20) lines[l] = t; else lines.push(word); }
        c.width = w; c.height = pad + ih + 84 + lines.length * 48 + 54;
        g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
        g.drawImage(im, pad, pad, iw, ih);
        g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#0E0B1F';
        g.font = '52px system-ui, sans-serif'; g.fillText(p.emo || '', w / 2, pad + ih + 44);
        g.font = font; lines.forEach((t, i) => g.fillText(t, w / 2, pad + ih + 100 + i * 48));
        g.fillStyle = '#6B6780'; g.font = '500 24px Rubik, system-ui, sans-serif'; g.fillText(`${p.name}${p.round ? ` · round ${p.round}` : ''}`, w / 2, c.height - 30);
        res(c.toDataURL('image/jpeg', 0.88));
      } catch (e) { res(null); }
    };
    im.src = p.img;
  });
}
function renderAlbum() {
  const A = S.album, L = document.getElementById('layer');
  if (!A) { L.hidden = true; L.innerHTML = ''; return; }
  L.hidden = false;
  if (A.locked) L.innerHTML = `<div class="card" style="text-align:center"><p class="label cyan">SELFIE ALBUM</p><p class="big" style="font-size:26px">NO PEEKING</p><p class="soft">There's a round going on. The album opens when it's over.</p><button class="link" data-alb="close">Close</button></div>`;
  else if (A.open) {
    const p = A.open;
    L.innerHTML = `<div class="card" style="text-align:center"><p class="label cyan">${KIND[p.kind] || 'SELFIE'}${p.round ? ` · ROUND ${p.round}` : ''}</p><h2>${esc(p.name)}</h2>
      <img data-alb-img src="${p.img}" alt="Selfie by ${esc(p.name)}" style="max-width:100%;max-height:58dvh;align-self:center;border-radius:10px;border:3px solid var(--line)">
      ${p.face ? `<p class="facebar" data-alb-face>${esc(p.emo || '')} ${esc(p.face)}</p>` : ''}
      <p class="muted">${new Date(p.t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}${p.perk ? ' · got ' + esc(P.PERK[p.perk]?.name || p.perk) : ''}</p>
      <a class="btn sm" data-alb-dl style="display:flex;align-items:center;justify-content:center;text-decoration:none" href="${p.img}" download="manhunt-${esc(p.name).replace(/\W+/g, '-')}-r${p.round}-${p.t}.jpg">DOWNLOAD</a>
      <p class="muted">On iPhone: press and hold the photo, then Save to Photos.</p>
      <button class="link" data-alb="back">Back to album</button></div>`;
    // swap in a polaroid with the face prompt printed on it, so saving the photo keeps the joke
    if (p.face) polaroid(p).then((u) => {
      if (!u || S.album?.open !== p) return;
      const im = L.querySelector('[data-alb-img]'), dl = L.querySelector('[data-alb-dl]'), cap = L.querySelector('[data-alb-face]');
      if (im) { im.src = u; im.style.border = '0'; } if (dl) dl.href = u; if (cap) cap.remove();
    });
  } else {
    const items = A.items;
    L.innerHTML = `<div class="card"><div class="row between"><p class="label cyan">SELFIE ALBUM · ROOM ${esc(A.code)}</p><p class="label">${items ? items.length : '...'}</p></div>
      ${!items ? '<p class="muted">Loading photos...</p>' : !items.length ? '<p class="muted">No selfies yet. Profile pics, spins and recruits show up here.</p>' :
      `<div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px 6px">${items.map((p, i) => `<button class="thumb" data-alb="open" data-i="${i}"><img src="${p.img}" alt="${esc(p.name)}"><span>${p.face ? `${esc(p.emo || '')} ${esc(p.face)}` : KIND[p.kind] === 'PROFILE PIC' ? `${esc(p.name)}'s profile pic` : esc(p.name)}</span></button>`).join('')}</div>`}
      <button class="link" data-alb="close">Close</button></div>`;
  }
  L.onclick = (ev) => {
    const b = ev.target.closest('[data-alb]'); if (!b) return;
    if (b.dataset.alb === 'close') { S.album = null; if (params.has('album')) location.href = location.pathname; }
    if (b.dataset.alb === 'open') S.album.open = S.album.items[+b.dataset.i];
    if (b.dataset.alb === 'back') S.album.open = null;
    renderAlbum();
  };
}

function qrModal() {
  const url = `${location.origin}${location.pathname}?room=${S.code}${S.room?.settings?.beta ? '&beta=1' : ''}`;
  let img = '';
  try { const q = window.qrcode(0, 'M'); q.addData(url); q.make(); img = q.createDataURL(8, 2); } catch (e) {}
  openModal('qr', `<div class="card" style="text-align:center"><p class="label cyan">SCAN TO JOIN</p>
    ${img ? `<div class="qr"><img src="${img}" alt="QR code to join room ${S.code}"></div>` : ''}
    <p class="big" style="letter-spacing:6px">${S.code}</p><p class="muted">${esc(url)}</p>
    <button class="btn ghost sm" data-act="copy-link">COPY LINK</button><button class="link" data-act="close">Close</button></div>`);
}

// ---------- taps ----------
document.addEventListener('click', async (ev) => {
  if (S.code && !DEMO) PU.wakeHeading();
  if ($modal.dataset.min && ev.target.closest('#modal') && !ev.target.closest('button')) {
    S.minimized = { ...(S.minimized || {}), ...Object.fromEntries($modal.dataset.min.split(',').map((k) => [k, 1])) };
    delete $modal.dataset.min; S.modalKey = ''; render(); return;
  }
  const el = ev.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const act = el.dataset.act, pid = el.dataset.pid;
  if (act === 'allow-all' || act === 'loc') { allowAll(); return; }
  if (act === 'sound-test') { closeModal(); soundTest(); return; } // has to start straight from the tap
  if (act === 'snd-yes' || act === 'snd-no') { S.sndRun = (S.sndRun || 0) + 1; S.snd = act === 'snd-no' ? { state: 'no' } : null; PU.setSound(act === 'snd-yes'); S.readyT = 0; reportReady(); render(); return; }
  const db = S.db, code = S.code;
  try {
    if (betaOn() && await betaOn().action(act)) return;
    if (await PU.perkAction(act, el)) { render(); return; }
    switch (act) {
      case 'find': S.home.code = document.getElementById('code').value.trim().toUpperCase(); S.home.hosting = false; await loadRoster(); render(); break;
      case 'host': S.home.hosting = true; S.home.step = 'name'; S.home.msg = ''; render(); break;
      case 'home-back': S.home.step = 'code'; S.home.hosting = false; render(); break;
      case 'pick': {
        const name = el.dataset.name;
        if (TOUR) { S.tourName = name; toast(`You're ${name} for this tour. Tap ▶`); break; }
        if (S.home.hosting) {
          let newCode;
          for (let i = 0; i < 5; i++) { newCode = E.makeCode(); try { const sz = savedZone(); await E.createRoom(db, newCode, { hostName: name, uid: S.uid, zone: sz ? sz.zone : JOINVILLE.zone, jail: sz ? sz.jail : JOINVILLE.jail, start: JOINVILLE.start,
            ...(BETA ? { settings: { beta: true, perks: true, fast: true, hideSec: 15, seekSec: 600 } } : {}) }); if (BETA) await E.addBot(db, newCode); break; } catch (e) { newCode = null; } }
          if (!newCode) throw new Error('Could not make a room, try again');
          enterRoom(newCode, E.pidOf(name));
        } else {
          const r = await E.requestJoin(db, S.home.code, name, S.uid);
          if (r.outcome === 'taken') { S.home.msg = `${name} is already in on another phone. Ask the host to let you rejoin.`; render(); break; }
          enterRoom(S.home.code, r.pid);
        }
        startLocation();
        setTimeout(askProfile, 400);
        break;
      }
      case 'leave': await db.remove(`rooms/${code}/players/${S.pid}`).catch(() => {}); leaveRoom(); break;
      case 'approve': await E.approve(db, code, pid, true); break;
      case 'decline': await E.approve(db, code, pid, false); break;
      case 'toggle': await E.setPlaying(db, code, pid, !S.room.players[pid].playing); break;
      case 'start': case 'start-anyway': {
        const w = waitingOn();
        if (w.length && act === 'start') {
          openModal('waiting', `<div class="card"><p class="label gold">CAN'T START YET</p><h2>WAITING ON ${w.length} PHONE${w.length > 1 ? 'S' : ''}</h2>
            <div class="list">${w.map((x) => `<div class="row between"><span style="flex:none">${nameRow(x.pid, 30)}</span><span class="muted" style="text-align:right">${esc(needText(x.missing))}</span></div>`).join('')}</div>
            <p class="soft">They need the app open, then the sound test and ALLOW EVERYTHING in their lobby. You can also close this and tap their name to sit them out.</p>
            <button class="btn" data-act="close">OK</button><button class="link danger" data-act="start-anyway">Phone's broken. Start anyway</button></div>`);
          break;
        }
        closeModal();
        const jm = [['javi', 'michelle']], pair = S.pid === 'javi' && !!S.seen.pair, keepApart = !pair && S.seen.apart !== false ? jm : [];
        const reshuffle = document.getElementById('reshuffle')?.checked || false;
        await E.startRound(db, code, { reshuffle, keepApart, pairUp: pair ? jm : [] });
        S.reshuffle = false;
        break;
      }
      case 'qr': qrModal(); break;
      case 'copy-link': await navigator.clipboard?.writeText(`${location.origin}${location.pathname}?room=${code}${S.room?.settings?.beta ? '&beta=1' : ''}`); toast('Link copied'); break;
      case 'tag': {
        const free = Object.entries(S.room.state || {}).filter(([, v]) => v.role === 'hider' && v.status === 'free').map(([p]) => [p, nameOf(p)]);
        chooser('WHO DID YOU TAG?', 'PICK THE HIDER', free, 'tag-pick'); break;
      }
      case 'tag-pick': { closeModal(); const r = await E.tagHider(db, code, S.pid, pid); toast(r.ok ? `Waiting for ${nameOf(pid)} to confirm` : r.reason); break; }
      case 'free': {
        const jailed = Object.entries(S.room.state || {}).filter(([, v]) => v.status === 'jail').map(([p]) => [p, nameOf(p)]);
        chooser('WHO DID YOU FREE?', 'TAG THEM AT JAIL FIRST', jailed, 'free-pick'); break;
      }
      case 'free-pick': { closeModal(); await sendLoc(); const r = await E.rescue(db, code, S.pid, pid); toast(r.ok ? `Waiting for ${nameOf(pid)} to confirm` : r.reason); break; }
      case 'catch-yes': await E.answerCatch(db, code, S.pid, true); break;
      case 'catch-no': await E.answerCatch(db, code, S.pid, false); break;
      case 'rescue-yes': await E.answerRescue(db, code, S.pid, true); break;
      case 'rescue-no': await E.answerRescue(db, code, S.pid, false); break;
      case 'safe-ok': S.seen['safe' + code + (S.room.epoch || '') + el.dataset.n] = 1; saveSeen(); renderModal(true); break;
      case 'tut-next': if ((S.tut || 0) < TUT.length - 1) S.tut = (S.tut || 0) + 1; else { S.seen.tut = 1; S.tut = 0; saveSeen(); } renderModal(true); break;
      case 'tut-back': S.tut = Math.max(0, (S.tut || 0) - 1); renderModal(true); break;
      case 'tut-close': S.seen.tut = 1; S.tut = 0; saveSeen(); renderModal(true); break;
      case 'toast-x': S.toast = ''; render(); break;
      case 'bonk': {
        const m = await import('./bonk.js?v=57'), st = S.room.state || {}, cols = ['#FF6B6B', '#5EE6A8', '#4CC9F0', '#FFD23F'];
        if (phase() !== 'hide') break;
        const pids = Object.keys(S.room.players || {}).filter((p) => p !== S.pid && S.room.players[p].approved), hid = pids.filter((p) => st[p]?.role === 'hider');
        const faces = (hid.length ? hid : pids).map((p, i) => ({ name: nameOf(p), img: S.room.avatars?.[p] || null, color: cols[i % 4] }));
        const shut = m.openBonk({ L: document.getElementById('layer'), esc, audio: S.audio, faces: faces.length ? faces : [{ name: 'Test Bot', color: cols[0] }],
          best: () => Object.entries(S.room?.bonk || {}).map(([p, v]) => ({ name: nameOf(p), score: v })),
          save: (n) => db.tx(`rooms/${code}/bonk/${S.pid}`, (c) => ((c || 0) >= n ? undefined : n)).catch(() => {}), onClose: () => { PU.setRoundLayer(null); updateClocks(); } });
        PU.setRoundLayer(shut); updateClocks();
        break;
      }
      case 'back-big': S.minimized = { ...(S.minimized || {}), [el.dataset.k]: 0 }; render(); break;
      case 'hide-box': S.hideBox = { ...(S.hideBox || {}), [el.dataset.k]: Date.now() }; render(); break;
      case 'howto': S.userModal = null; S.seen.tut = 0; S.tut = 0; renderModal(true); break;
      case 'out': openModal('out', `<div class="card" style="text-align:center"><p class="big" style="font-size:24px">SIT OUT THIS ROUND?</p><p class="soft">Bathroom break or done. You're back in next round.</p><div class="grid2"><button class="btn" data-act="out-yes">I'M OUT</button><button class="btn ghost" data-act="close">STAY IN</button></div></div>`); break;
      case 'out-yes': closeModal(); await E.imOut(db, code, S.pid); break;
      case 'stop': stopStep(0); break;
      case 'stop-next': { const i = +el.dataset.i; if (i < 3) stopStep(i + 1); else { closeModal(); await E.emergencyStop(db, code, S.pid); } break; }
      case 'freed': {
        const free = Object.entries(S.room.state || {}).filter(([p, v]) => v.status === 'free' && !E.breakUsed(S.room, p)).map(([p]) => [p, nameOf(p)]);
        if (!free.length) { toast('Every free hider already used their one jailbreak'); break; }
        chooser('WHO FREED YOU?', 'THEY CONFIRM ON THEIR PHONE', free, 'freed-pick'); break;
      }
      case 'freed-pick': { closeModal(); const r = await E.rescueClaim(db, code, S.pid, pid); toast(r.ok ? `Waiting for ${nameOf(pid)} to confirm` : r.reason); break; }
      case 'claim-yes': await E.answerRescue(db, code, pid, true); break;
      case 'claim-no': await E.answerRescue(db, code, pid, false); break;
      case 'poke': pokeChooser(); break;
      case 'poke-pick': {
        closeModal();
        const r = await P.pokeSeeker(db, code, S.pid, pid);
        const nmx = nameOf(pid);
        if (r.ok) toast('', `<span class="label cyan">POKE SENT</span><br>You poked Seeker ${esc(el.dataset.n)}: it's <b>${esc(nmx[0])}</b><span class="blurname">${esc(nmx.slice(1))}</span>!`); else toast(r.reason);
        break;
      }
      case 'more': moreMenu(); break;
      case 'album': closeModal(); await openAlbum(code); break;
      case 'reprofile': closeModal(); askProfile(); break;
      case 'my-profile': openProfile(); break;
      case 'close': closeModal(); break;
      case 'bot-add': await E.addBot(db, code); closeModal(); toast('Test Bot joined. It never moves and says yes to everything after 10-30 s.'); break;
      case 'bot-remove': await E.removeBot(db, code); closeModal(); toast('Test Bot removed'); break;
      case 'chat-open': CH.openChat(); break;
      case 'edit-zone': closeModal(); if (!S.locOn) startLocation(); await openZoneEditor(S, toast); break;
      case 'set-jail': if (!S.loc) { toast('Turn on location first'); break; } await E.setJail(db, code, { lat: S.loc.lat, lng: S.loc.lng, ...(S.room?.jail?.r ? { r: S.room.jail.r } : {}) }); closeModal(); toast('Jail moved to your spot'); break;
      case 'beta-jail': closeModal(); if (S.room?.settings?.beta && isHost()) await db.set(`rooms/${code}/state/${S.pid}`, { role: 'hider', status: 'jail', freeMs: 0, caughtAt: now() }); break;
      case 'set-start': { if (!S.loc) { toast('Turn on location first'); break; } const sp = { lat: S.loc.lat, lng: S.loc.lng }; await E.setStart(db, code, sp); JOINVILLE.start = sp; try { localStorage.setItem('mh-start', JSON.stringify(sp)); } catch (e) {} closeModal(); toast('Start moved to your spot'); break; }
      case 'add-name': { const n = prompt('Name to add'); if (n && n.trim()) { await E.addRosterName(db, code, n.trim()); toast(`${n.trim()} can join now`); } closeModal(); break; }
      case 'release': chooser('WHO GOT A NEW PHONE?', 'THEY CAN PICK THEIR NAME AGAIN', Object.entries(S.room.players).filter(([p]) => p !== S.pid).map(([p, v]) => [p, v.name]), 'release-pick'); break;
      case 'release-pick': await E.releaseName(db, code, pid); closeModal(); toast(`${nameOf(pid)} can rejoin`); break;
      case 'give-host': chooser('WHO SHOULD HOST?', 'NEW HOST', Object.entries(S.room.players).filter(([p, v]) => p !== S.pid && v.approved).map(([p, v]) => [p, v.name]), 'give-pick'); break;
      case 'give-pick': await E.transferHost(db, code, pid); closeModal(); break;
      case 'take-host': openModal('take', `<div class="card" style="text-align:center"><p class="big" style="font-size:24px">TAKE OVER AS HOST?</p><p class="soft">Only if ${esc(nameOf(S.room.host))}'s phone died.</p><div class="grid2"><button class="btn" data-act="take-yes">YES</button><button class="btn ghost" data-act="close">NO</button></div></div>`); break;
      case 'take-yes': if (S.pid !== 'jeran') { closeModal(); break; } await E.transferHost(db, code, S.pid); closeModal(); break;
      case 'restart': openModal('restart', `<div class="card" style="text-align:center;border-color:var(--coral)"><p class="big" style="font-size:24px">START OVER AT ROUND 1?</p>
        <p class="soft">Clears the round count, scores and teams for everyone. This can't be undone.</p><p class="soft">Players, pics, the zone, settings, chat and the album all stay.</p>
        <div class="grid2"><button class="btn coral" data-act="restart-yes">START OVER</button><button class="btn ghost" data-act="close">NEVER MIND</button></div></div>`); break;
      case 'restart-yes': { closeModal(); if (!isHost()) break; const r = await E.restartGame(db, code); toast(r.ok ? 'Back to Round 1' : r.reason); break; }
      case 'reset': if (confirm('Reset all scores?')) { await E.resetScores(db, code); } closeModal(); break;
    }
  } catch (e) { toast(e.message || 'Something went wrong'); }
});

// host options save the moment they change, so a refresh never resets them
document.addEventListener('change', async (ev) => {
  const id = ev.target.id, db = S.db, code = S.code;
  if (!code || !isHost()) return;
  try {
    if (id === 'videos') await E.setSetting(db, code, 'videos', ev.target.checked);
    if (id === 'perks') await E.setSetting(db, code, 'perks', ev.target.checked);
    if (id === 'seekmin') await E.setSetting(db, code, 'seekSec', +ev.target.value);
    if (id === 'hidemin') await E.setSetting(db, code, 'hideSec', +ev.target.value);
    if (id === 'fast') {
      await E.setSetting(db, code, 'fast', ev.target.checked);
      if (ev.target.checked) { await E.setSetting(db, code, 'hideSec', 15); await E.setSetting(db, code, 'seekSec', 300); }
      else { await E.setSetting(db, code, 'hideSec', 120); await E.setSetting(db, code, 'seekSec', 900); }
    }
    if (id === 'reshuffle') S.reshuffle = ev.target.checked;
    if (id === 'seekers') await E.setSetting(db, code, 'seekers', +ev.target.value);
    if (id === 'pair') { S.seen.pair = ev.target.checked; saveSeen(); render(); }
    if (id === 'apart') { S.seen.apart = ev.target.checked; saveSeen(); render(); }
  } catch (e) { toast(e.message); }
});

document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Enter' && ev.target.id === 'code') document.querySelector('[data-act="find"]')?.click();
});

// ---------- demo mode: fake players so the screens can be tried on one phone ----------
async function setupDemo() {
  const db = S.db, code = 'DEMO';
  await E.createRoom(db, code, { hostName: 'Javi', uid: S.uid, zone: JOINVILLE.zone, jail: JOINVILLE.jail, settings: { hideSec: 15, seekSec: 300, perks: true, fast: true, spinSec: 5 } });
  for (const n of E.ROSTER.slice(1, 10)) { await E.requestJoin(db, code, n, 'bot-' + n); await E.approve(db, code, E.pidOf(n), true); }
  await E.requestJoin(db, code, 'Stacey', 'bot-Stacey');
  S.home.code = code;
  enterRoom(code, 'javi');
  // fake GPS: me near jail, bots wandering around the park
  const jail = JOINVILLE.jail, z = JOINVILLE.zone;
  const lats = z.map((p) => p.lat), lngs = z.map((p) => p.lng);
  const botPos = {};
  S.locOn = true;
  setInterval(() => {
    onFix({ coords: { latitude: jail.lat + 0.0001, longitude: jail.lng + 0.0001, accuracy: 8 } });
    for (const n of E.ROSTER.slice(1, 10)) {
      const pid = E.pidOf(n);
      const cur = botPos[pid] || { lat: Math.min(...lats) + Math.random() * (Math.max(...lats) - Math.min(...lats)) * 0.8 + 0.0002, lng: Math.min(...lngs) + Math.random() * (Math.max(...lngs) - Math.min(...lngs)) * 0.8 + 0.0002 };
      cur.lat += (Math.random() - 0.5) * 0.00008; cur.lng += (Math.random() - 0.5) * 0.00008;
      botPos[pid] = cur;
      db.set(`rooms/${code}/locs/${pid}`, { lat: cur.lat, lng: cur.lng, acc: 8, t: db.now(), zone: 'in' });
    }
  }, 2000);
  setInterval(async () => {
    const room = await db.get(`rooms/${code}`);
    for (const [h, c] of Object.entries(room?.catches || {})) if (c.status === 'pending' && h !== 'javi' && db.now() - c.t > 3000) await E.answerCatch(db, code, h, true);
    for (const [p, r] of Object.entries(room?.rescues || {})) if (r.status === 'pending' && p !== 'javi' && db.now() - r.t > 3000) await E.answerRescue(db, code, p, true);
    if (E.effectivePhase(room?.round, db.now()) === 'seek' && Math.random() < 0.08) {
      const seekers = Object.entries(room.state).filter(([p, v]) => v.status === 'seeker' && p !== 'javi').map(([p]) => p);
      const free = Object.entries(room.state).filter(([, v]) => v.status === 'free').map(([p]) => p);
      if (seekers.length && free.length) await E.tagHider(db, code, seekers[0], free[Math.floor(Math.random() * free.length)]);
    }
  }, 1000);
}


// ---------- screen tour: every real screen with fake data, Next / Back ----------
async function setupTour() {
  const db = S.db, code = 'TOUR';
  const jail = JOINVILLE.jail;
  const off = (dn, de) => ({ lat: jail.lat + dn / 111320, lng: jail.lng + de / 88250 });
  const me = off(-45, 20);
  const names = E.ROSTER.slice(0, 10);
  const pid = (n) => E.pidOf(n);
  const spots = { jeran: off(-10, 35), michelle: off(30, -60), alisson: off(-70, -30), 'tall-brian': off(60, 40), 'short-brian': off(-25, 90),
    esiake: off(85, -10), miles: off(-110, 15), massion: off(20, 120), tami: off(-60, -95) };
  const seekersIfMeSeeker = ['javi', 'jeran', 'esiake', 'miles', 'massion'];
  const seekersIfMeHider = ['jeran', 'michelle', 'esiake', 'miles', 'massion'];
  let photos = null, fakeAv = null;
  // a spot in the Hot Feet extra space: outside the normal zone, inside the 150% zone
  const hfSpot = () => { const z = JOINVILLE.zone, c = { lat: z.reduce((a, p) => a + p.lat, 0) / z.length, lng: z.reduce((a, p) => a + p.lng, 0) / z.length }, v = z[5]; return { lat: c.lat + (v.lat - c.lat) * 1.22, lng: c.lng + (v.lng - c.lng) * 1.22 }; };
  // inside the normal zone, but in the gas
  const gasSpot = () => { const z = JOINVILLE.zone, c = { lat: z.reduce((a, p) => a + p.lat, 0) / z.length, lng: z.reduce((a, p) => a + p.lng, 0) / z.length }, v = z[7]; return { lat: c.lat + (v.lat - c.lat) * 0.93, lng: c.lng + (v.lng - c.lng) * 0.93 }; };
  function fakeAvatar(n, k) {
    const c = document.createElement('canvas'); c.width = 96; c.height = 96;
    const g = c.getContext('2d');
    g.fillStyle = ['#FF6B6B', '#5EE6A8', '#4CC9F0', '#FFD23F', '#B892FF'][k % 5]; g.fillRect(0, 0, 96, 96);
    g.fillStyle = ['#F2C9A0', '#C68A5E', '#8D5A3B', '#F5D5B5', '#A86B45'][k % 5]; g.beginPath(); g.arc(48, 52, 30, 0, 7); g.fill();
    g.fillStyle = '#1B1B1B'; g.fillRect(36, 44, 6, 6); g.fillRect(54, 44, 6, 6); g.fillRect(38, 62, 20, 4);
    g.fillStyle = '#2B1A10'; g.fillRect(18, 14, 60, 16);
    return c.toDataURL('image/jpeg', 0.8);
  }

  function room({ phase = 'seek', meRole = 'seeker', meStatus, host = 'jeran', perks = true, jailed = [], extra = {} } = {}) {
    const t = Date.now();
    const seekers = meRole === 'seeker' ? seekersIfMeSeeker : seekersIfMeHider;
    const players = {}, teams = {}, state = {}, locs = {}, scores = {};
    names.forEach((n, i) => {
      const p = pid(n);
      players[p] = { name: n, uid: p === 'javi' ? S.uid : 'bot', approved: true, playing: true, joinedAt: t };
      teams[p] = seekers.includes(p) ? 'red' : 'green';
      const role = seekers.includes(p) ? 'seeker' : 'hider';
      state[p] = role === 'seeker' ? { role, status: 'seeker' } : { role, status: jailed.includes(p) ? 'jail' : 'free', freeSince: t - 60000, freeMs: 0 };
      if (spots[p]) locs[p] = { ...spots[p], acc: 8, t, zone: 'in' };
      scores[p] = { pts: [21, 18, 15, 12, 9, 9, 6, 5, 3, 2][i], catches: [3, 4, 1, 0, 2, 0, 1, 0, 0, 0][i], rescues: [1, 0, 2, 1, 0, 0, 0, 1, 0, 0][i],
        jailed: [1, 0, 2, 3, 1, 2, 0, 1, 2, 1][i], survivedMin: [9, 4, 15, 12, 6, 8, 3, 7, 5, 2][i], dist: [820, 640, 1100, 540, 300, 450, 200, 700, 380, 260][i],
        spins: [4, 2, 3, 1, 5, 2, 1, 0, 2, 1][i], recruits: [1, 2, 0, 0, 0, 0, 0, 0, 1, 0][i], unlucky: [1, 0, 0, 2, 0, 1, 0, 0, 0, 0][i] };
    });
    if (meStatus) state.javi = { ...state.javi, status: meStatus };
    if (S.tourName) players.javi.name = S.tourName;
    const round = phase === 'lobby' ? { n: 0, phase: 'lobby' }
      : phase === 'hide' ? { n: 2, phase: 'hide', seekTeam: 'red', hideStart: t - 40000, seekStart: t + 80000, endsAt: t + 80000 + 900000 }
      : phase === 'over' ? { n: 2, phase: 'over', seekTeam: 'red', winner: 'hiders', endReason: "time's up", endedAt: t, scored: true }
      : { n: 2, phase: 'seek', seekTeam: 'red', hideStart: t - 300000, seekStart: t - 180000, endsAt: t + 720000 };
    const log = { a: { t: t - 90000, text: 'Round 2: Team Candy Cane seeks' }, b: { t: t - 60000, text: 'SEEKERS GO!' }, c: { t: t - 20000, text: 'Jeran caught Alisson' } };
    if (!fakeAv) fakeAv = Object.fromEntries(names.map((n, k) => [pid(n), fakeAvatar(n, k)]));
    return { createdAt: t, host, settings: { ...E.DEFAULTS, perks }, roster: Object.fromEntries(E.ROSTER.map((n) => [pid(n), n])),
      players, teams, state, locs, scores, round, zone: JOINVILLE.zone, jail, log, avatars: S.tourAvatar ? { ...fakeAv, javi: S.tourAvatar } : fakeAv, ...extra };
  }

  const vids = async () => { for (let k = 0; k < 40 && !S.B; k++) { loadBeta(); await new Promise((r) => setTimeout(r, 100)); } render(); document.querySelector('[data-act="reroll"],[data-act="plead"]')?.scrollIntoView({ block: 'center' }); };
  const fx = (type, o = {}) => ({ k1: { type, by: 'javi', t: Date.now(), until: Date.now() + 25000, ...o } });
  const STEPS = [
    ['Join screen', async () => { S.code = null; S.pid = null; S.room = null; S.home = { step: 'code', code: '', roster: null, hosting: false, msg: '' }; }],
    ['Pick your name (others already in)', async () => { await enter(room({ phase: 'lobby', host: 'javi' })); S.code = null; S.home = { step: 'name', code, roster: S.room, hosting: false, msg: '' }; }],
    ['Profile pic selfie', async () => { await enter(room({ phase: 'lobby', host: 'jeran' })); PU.openSelfie({ need: 1, title: 'PROFILE PIC', sub: 'Take a real one! It shows up as you for the rest of the tour. Nothing is saved.', onOk: async (f, photo) => { S.tourAvatar = await shrinkUrl(photo, 160, 0.75); toast('Looking good! Watch for your face later'); } }); }],
    ['Lobby (host view)', async () => { const r = room({ phase: 'lobby', host: 'javi' }); r.players.stacey = { name: 'Stacey', uid: 'bot', approved: false, playing: true }; r.scores = null; await enter(r); }],
    ['Phone check + sound test', async () => { const r = room({ phase: 'lobby', host: 'javi' }); r.ready = Object.fromEntries(names.slice(3).map((n) => [pid(n), { cam: true, motion: true, sound: true }])); r.ready.jeran = { cam: true, motion: true }; await enter(r); S.tourReady = true; }],
    ['Waiting to be let in (player)', async () => { const r = room({ phase: 'lobby', host: 'jeran' }); r.players.javi.approved = false; r.scores = null; await enter(r); }],
    ['Lobby (player view)', async () => { const r = room({ phase: 'lobby', host: 'jeran' }); r.scores = null; await enter(r); }],
    ['How to play', async () => { await enter(room({ phase: 'lobby', host: 'javi' })); S.seen.tut = 0; S.tut = 0; }],
    ['Safety check', async () => { await enter(room({ phase: 'hide', meRole: 'hider' })); delete S.seen['safe' + code + 2]; }],
    ['Hide time: seeker', async () => { await enter(room({ phase: 'hide', meRole: 'seeker' })); }],
    ['Hide time: hider', async () => { await enter(room({ phase: 'hide', meRole: 'hider' })); }],
    ['Seeking: seeker', async () => { await enter(room({ meRole: 'seeker', jailed: ['alisson'], extra: { perks: { javi: { held: 'compass', nextSpinAt: Date.now() + 74000 } } } })); }],
    ['Seeking: hider', async () => { await enter(room({ meRole: 'hider', jailed: ['alisson'] })); }],
    ['"Did Jeran tag you?"', async () => { await enter(room({ meRole: 'hider', extra: { catches: { javi: { seeker: 'jeran', t: Date.now() - 4000, status: 'pending' } } } })); }],
    ['Caught! (everyone sees this)', async () => { await enter(room({ meRole: 'hider', jailed: ['alisson'] })); setTimeout(() => showFallen(S.tourAvatar ? 'javi' : 'alisson', 'jeran'), 300); }],
    ['In jail', async () => { await enter(room({ meRole: 'hider', meStatus: 'jail', jailed: ['alisson'] })); }],
    ['Poke a seeker (prisoner)', async () => { await enter(room({ meRole: 'hider', meStatus: 'jail', jailed: ['alisson'] })); pokeChooser(); }],
    ['Poke sent (name blurred)', async () => { await enter(room({ meRole: 'hider', meStatus: 'jail', jailed: ['alisson'], extra: { pokes: { javi: Date.now() } } })); toast('', `<span class="label cyan">POKE SENT</span><br>You poked Seeker 3: it's <b>M</b><span class="blurname">iles</span>!`); S.toastT = Date.now() + 60000; }],
    ['Poke: seeker might be coming', async () => { await enter(room({ meRole: 'hider', meStatus: 'jail', jailed: ['alisson'], extra: { pokes: { javi: Date.now() }, effects: { k1: { type: 'poke', by: 'javi', target: 'miles', t: Date.now(), until: Date.now() + 20000, ack: Date.now() } } } })); S.dismissed = {}; }],
    ['Got poked (seeker)', async () => { await enter(room({ meRole: 'seeker', jailed: ['alisson'], extra: { effects: { k1: { type: 'poke', by: 'alisson', target: 'javi', t: Date.now(), until: Date.now() + 20000 } } } })); S.dismissed = {}; }],
    ['"Did you free Alisson?" (rescuer)', async () => { await enter(room({ meRole: 'hider', jailed: ['alisson'], extra: { rescues: { alisson: { rescuer: 'javi', t: Date.now(), status: 'pending', claimedBy: 'prisoner' } } } })); }],
    ['Rescue popup', async () => { await enter(room({ meRole: 'hider', meStatus: 'jail', extra: { rescues: { javi: { rescuer: 'michelle', t: Date.now(), status: 'pending' } } } })); }],
    ['Make this face', async () => { await enter(room({ meRole: 'seeker' })); PU.askFace('MAKE THIS FACE', (face) => PU.openSelfie({ need: 1, face, title: 'SEEKER SELFIE', sub: '', onOk: () => PU.showReel('seeker', 'radar') })); }],
    ['Selfie camera + flash', async () => { await enter(room({ meRole: 'seeker' })); PU.openSelfie({ need: 1, title: 'SEEKER SELFIE', sub: 'Tour: tap SNAP to see the flash. Nothing is saved.', onOk: () => PU.showReel('seeker', 'radar') }); }],
    ['Spin reel', async () => { await enter(room({ meRole: 'seeker' })); PU.showReel('seeker', 'radar'); }],
    ['Video re-roll: the button', async () => { const t = Date.now(); await enter(room({ meRole: 'seeker', extra: { perks: { javi: { held: 'compass', last: 'compass', nextSpinAt: t + 95000, hist: ['compass'] } } } })); await vids(); }],
    ['Video re-roll: the question', async () => { const t = Date.now(); await enter(room({ meRole: 'seeker', extra: { perks: { javi: { held: 'compass', last: 'compass', nextSpinAt: t + 95000, hist: ['compass'] } } } })); await vids(); S.B?.action('reroll'); }],
    ['Jail video: the button', async () => { await enter(room({ meRole: 'hider', meStatus: 'jail' })); await vids(); }],
    ['Jail video: the question', async () => { await enter(room({ meRole: 'hider', meStatus: 'jail' })); await vids(); S.B?.action('plead'); }],
    ['Jail video: the wheel', async () => { await enter(room({ meRole: 'hider', meStatus: 'jail' })); await vids(); S.B?.freedomWheel(); }],
    ['Radar (scan, then reveal)', async () => { const t = Date.now(); await enter(room({ meRole: 'seeker', extra: { effects: { k1: { type: 'radar', by: 'javi', t, revealAt: t + 5000, until: t + 20000 } } } })); }],
    ['Your spot was revealed (hider)', async () => { const t = Date.now(); await enter(room({ meRole: 'hider', extra: { effects: { k1: { type: 'radar', by: 'jeran', t: t - 5000, revealAt: t - 100, until: t + 20000 } } } })); }],
    ['Exposed! (what seekers see)', async () => { await enter(room({ meRole: 'seeker', extra: { effects: { k1: { type: 'exposed', by: 'michelle', t: Date.now(), until: Date.now() + 20000 } } } })); }],
    ['Exposed! (the unlucky hider)', async () => { await enter(room({ meRole: 'hider', extra: { effects: { k1: { type: 'exposed', by: 'javi', t: Date.now(), until: Date.now() + 20000 } } } })); }],
    ['Compass', async () => { await enter(room({ meRole: 'seeker', extra: { effects: fx('compass') } })); }],
    ['Clone (beta)', async () => { const t = Date.now(); await enter(room({ meRole: 'hider', extra: { perks: { javi: { held: 'clone' } }, effects: { k1: { type: 'radar', by: 'jeran', t, revealAt: t + 5000, until: t + 15000 } } } })); }],
    ['Radar with a clone', async () => { const t = Date.now(), j = JOINVILLE.jail; await enter(room({ meRole: 'seeker', extra: { effects: { k1: { type: 'radar', by: 'javi', t, revealAt: t - 1000, until: t + 20000 }, k2: { type: 'clone', by: 'tami', lat: j.lat - 0.0004, lng: j.lng + 0.0006, as: 'michelle', t, until: t + 60000 } } } })); }],
    ['Ghost Mode prompt', async () => { const t = Date.now(); await enter(room({ meRole: 'hider', extra: { perks: { javi: { held: 'ghost' } }, effects: { k1: { type: 'radar', by: 'jeran', t, revealAt: t + 5000, until: t + 7000 } } } })); }],
    ['Jingle Bells (on you)', async () => { await enter(room({ meRole: 'hider', extra: { effects: { k1: { type: 'jingle', by: 'jeran', target: 'javi', t: Date.now(), until: Date.now() + 8000 } } } })); }],
    ['Snowed In', async () => { await enter(room({ meRole: 'seeker', extra: { effects: fx('snowed', { until: Date.now() + 15000 }) } })); }],
    ['Snowed In: caught moving', async () => { await enter(room({ meRole: 'seeker', extra: { effects: fx('snowed', { until: Date.now() + 15000 }) } })); S.cheatUntil = Date.now() + 15000; S.frozenAt = { k: 'k1', pos: S.loc }; }],
    ['Invulnerability', async () => { await enter(room({ meRole: 'hider', extra: { effects: fx('invis', { until: Date.now() + 20000 }) } })); }],
    ['Hot & Cold', async () => { await enter(room({ meRole: 'seeker', extra: { effects: fx('hotcold', { until: Date.now() + 30000 }) } })); }],
    ['Last Seen', async () => { const t = Date.now(); await enter(room({ meRole: 'seeker', extra: { effects: { k1: { type: 'lastseen', by: 'javi', t, until: t + 15000 } } } })); S.lastSeen = {}; }],
    ['Closest Seeker (far)', async () => { const t = Date.now(), j = JOINVILLE.jail; await enter(room({ meRole: 'hider', extra: { effects: { k1: { type: 'closest', by: 'javi', t, until: t + 30000, target: 'jeran', exact: false, r: 45, lat: j.lat + 0.0006, lng: j.lng + 0.0004 } } } })); }],
    ['Closest Seeker (close)', async () => { const t = Date.now(), j = JOINVILLE.jail; await enter(room({ meRole: 'hider', extra: { effects: { k1: { type: 'closest', by: 'javi', t, until: t + 30000, target: 'jeran', exact: true, d: 22, lat: j.lat - 0.0002, lng: j.lng + 0.0001 } } } })); }],
    ['Closest Seeker: the seeker gets this', async () => { const t = Date.now(); await enter(room({ meRole: 'seeker', extra: { effects: { k1: { type: 'closest', by: 'michelle', t, until: t + 8000, target: 'javi', exact: true, d: 22, lat: me.lat, lng: me.lng } } } })); }],
    ['Chat', async () => { const t = Date.now(); await enter(room({ meRole: 'hider', extra: { chat: { a: { by: 'michelle', text: 'who is by the tennis courts lol', t: t - 40000, to: 'all' }, b: { by: 'tami', text: 'jeran is camping the jail AGAIN', t: t - 20000, to: 'all' }, c: { by: 'jeran', text: 'nah im just standing here', t: t - 5000, to: 'all' } } } })); }],
    ['Seeker Sight', async () => { await enter(room({ meRole: 'hider', extra: { effects: fx('sight') } })); }],
    ['Hot Feet: bigger zone (2 min)', async () => { const t = Date.now(); await enter(room({ meRole: 'hider', extra: { effects: { h: { type: 'hotfeet', by: 'javi', t, until: t + 165000 } } } })); S.loc = { ...hfSpot(), acc: 8, t }; }],
    ['Hot Feet: gas fills back in', async () => { const t = Date.now(); await enter(room({ meRole: 'hider', extra: { effects: { h: { type: 'hotfeet', by: 'javi', t: t - 121000, until: t + 44000 } } } })); S.loc = { ...hfSpot(), acc: 8, t }; }],
    ['Gas: live map', async () => { const t = Date.now(); await enter(room({ meRole: 'seeker', extra: { effects: { g: { type: 'gas', by: 'jeran', t, until: t + 60000 } } } })); }],
    ['Gas: get inside (hider)', async () => { const t = Date.now(); await enter(room({ meRole: 'hider', extra: { effects: { g: { type: 'gas', by: 'jeran', t, until: t + 60000 } } } })); S.loc = { ...gasSpot(), acc: 8, t }; }],
    ['Gas: too slow (hider)', async () => { const t = Date.now(); await enter(room({ meRole: 'hider', extra: { effects: { g: { type: 'gas', by: 'jeran', t: t - 26000, until: t + 34000 } } } })); S.loc = { ...gasSpot(), acc: 8, t }; }],
    ['Gas: a hider is stuck (seeker)', async () => { const t = Date.now(); const r = room({ meRole: 'seeker', extra: { effects: { g: { type: 'gas', by: 'jeran', t: t - 24000, until: t + 36000 } } } }); r.locs.michelle = { ...gasSpot(), acc: 8, t, zone: 'in' }; r.locs.tami = { ...off(20, 10), acc: 8, t, zone: 'in' }; await enter(r); }],
    ['Gas + Jammer (hider view)', async () => { const t = Date.now(); await enter(room({ meRole: 'hider', extra: { effects: { g: { type: 'gas', by: 'jeran', t, until: t + 60000 }, j: { type: 'jammer', by: 'esiake', t, until: t + 60000 } } } })); }],
    ['Recruiting', async () => { await enter(room({ meRole: 'seeker', jailed: ['alisson', 'tami'], extra: { jailLock: { by: 'javi', t: Date.now(), until: Date.now() + 60000 } } })); S.loc = { ...off(-5, 5), acc: 8, t: Date.now() }; }],
    ['Camping clock', async () => { await enter(room({ meRole: 'seeker', jailed: ['alisson'] })); S.loc = { ...JOINVILLE.jail, acc: 8, t: Date.now() }; S.locT = Date.now(); S.campSince = Date.now() - 20000; }],
    ['Camping popup', async () => { await enter(room({ meRole: 'seeker', jailed: ['alisson'] })); S.loc = { ...JOINVILLE.jail, acc: 8, t: Date.now() }; S.locT = Date.now(); S.campSince = Date.now() - 90000; S.campWarn = { at: Date.now(), end: Date.now() + 90000, k: 'cwtour' }; }],
    ['Camping: the people in jail', async () => { S.tourDog = ((S.tourDog ?? -1) + 1) % 3; S.dogFor = { k1: S.tourDog }; const t = Date.now(); await enter(room({ meRole: 'hider', extra: { effects: { k1: { type: 'campfreeze', by: 'jeran', t, until: t + 20000, shame: true, freed: { javi: 1, alisson: 1, tami: 1 } } } } })); }],
    ['Camping: what everyone sees', async () => { const t = Date.now(); await enter(room({ meRole: 'hider', extra: { effects: { k1: { type: 'campfreeze', by: 'jeran', t, until: t + 20000, shame: true } } } })); S.dismissed = {}; }],
    ['Camping: the camper', async () => { const t = Date.now(); await enter(room({ meRole: 'seeker', extra: { effects: { k1: { type: 'campfreeze', by: 'javi', t, until: t + 20000, shame: true } } } })); }],
    ['Ghost Mode worked (toast)', async () => { await enter(room({ meRole: 'hider' })); toast('Ghost Mode! You stayed hidden'); S.toastT = Date.now() + 60000; }],
    ['Emergency stop', async () => { await enter(room({ meRole: 'seeker' })); stopStep(0); }],
    ['Round over: get back to the start', async () => { const r = room({ phase: 'over', host: 'jeran' }); const st = JOINVILLE.start; for (const [i, p] of ['jeran', 'michelle', 'esiake', 'miles'].entries()) r.locs[p] = { lat: st.lat + (i - 1.5) * 0.00004, lng: st.lng + (i % 2 ? 0.00005 : -0.00005), acc: 8, t: Date.now(), zone: 'in' }; r.locs.tami = { ...off(-60, -95), acc: 8, t: Date.now() - 200000, zone: 'in' }; await enter(r); S.hideBox = {}; }],
    ['Round over (host view)', async () => { await enter(room({ phase: 'over', host: 'javi' })); }],
    ['Round over (player view)', async () => { await enter(room({ phase: 'over', host: 'jeran' })); }],
    ['Selfie album', async () => { await enter(room({ phase: 'over', host: 'javi' })); if (!photos) photos = fakePhotos(); await db.set(`photos/${code}`, photos); await openAlbum(code); }],
    ['Highlight reel', async () => { await enter(room({ phase: 'over', host: 'javi' })); if (!photos) photos = fakePhotos(); await db.set(`photos/${code}`, photos); await vids(); S.B?.openReel(db, code); }],
    ['The GONG', async () => { const t = Date.now(), up = ['jeran', 'michelle', 'tami', 'miles', 'stacey', 'alisson', 'esiake', 'javi']; await enter(room({ phase: 'over', host: 'jeran', extra: { reel: { on: true, seq: 3, name: 'Miles', t: t - 3000, until: t + 3600000, here: Object.fromEntries(up.map((p) => [p, 3])), votes: { tami: 3, jeran: 3, alisson: 3 } } } })); await vids(); }],
  ];
  let i = Math.max(0, Math.min(STEPS.length - 1, (+params.get('step') || 1) - 1));

  async function enter(r) {
    await db.set(`rooms/${code}`, r);
    S.code = code; S.pid = 'javi';
    if (!S.unsub) S.unsub = db.on(`rooms/${code}`, (rm) => { if (!rm) return; S.room = rm; render(); });
    S.room = await db.get(`rooms/${code}`);
  }
  function fakePhotos() {
    const out = {};
    ['Javi', 'Jeran', 'Michelle', 'Tall Brian', 'Tami', 'Massion'].forEach((n, k) => {
      const c = document.createElement('canvas'); c.width = 300; c.height = 400;
      const g = c.getContext('2d'); g.fillStyle = ['#FF6B6B', '#5EE6A8', '#4CC9F0', '#FFD23F', '#FF6B6B', '#5EE6A8'][k]; g.fillRect(0, 0, 300, 400);
      g.fillStyle = '#0E0B1F'; g.font = 'bold 36px sans-serif'; g.textAlign = 'center'; g.fillText(n.toUpperCase(), 150, 210);
      out['p' + k] = { by: pid(n), name: n, kind: k % 2 ? 'hider' : 'squad', t: Date.now() - (6 - k) * 300000, round: 1 + (k % 3), img: c.toDataURL('image/jpeg', 0.7), perk: ['radar', 'invis', 'nothing', 'compass', 'exposed', 'ghost'][k], face: FACES[[0, 23, 34, 11, 43, 7][k]][1], emo: FACES[[0, 23, 34, 11, 43, 7][k]][0] };
    });
    return out;
  }
  async function go(n) {
    i = (n + STEPS.length) % STEPS.length;
    S.userModal = null; S.campAsk = false; S.campWarn = null; S.campSince = null; S.album = null; S.tourReady = false; S.snd = null; S.hideBox = { back2: 1 }; S.gasPop = {}; S.dismissed = {}; S.minimized = {}; S.cheatUntil = 0; S.frozenAt = null; S.toast = '';
    FX.stopSound(); S.B?.closeAll(); PU.closeRoundLayer();
    const fl = document.getElementById('fallen'); if (fl) fl.hidden = true; S.hideCompass = 0; S.effSig = ''; S.modalKey = '';
    S.seen = { tut: 1, flash: S.seen.flash !== false, ...Object.fromEntries(Object.entries(S.seen).filter(([k]) => k.startsWith('safe'))) };
    S.seen['safe' + code + 2] = 1;
    const L = document.getElementById('layer'); L.hidden = true; L.innerHTML = ''; L.classList.remove('ringlight');
    S.loc = { ...me, acc: 8, t: Date.now() }; S.locOn = true; S.locT = Date.now(); S.zone = 'in';
    await STEPS[i][1]();
    history.replaceState(null, '', `?tour=1&step=${i + 1}`);
    render(); bar();
  }
const TOUR_CAP = {"Camping: the people in jail": "Only when a seeker taps NAH, I'M DOING MY OWN THING. 3 different dogs take turns. Tap ↻ to see the next one.", "Join screen": "Everyone opens one link or scans the QR on the TV. No app download, no accounts.", "Pick your name": "You tap your name from the list. No typing.", "Profile pic selfie": "First thing: a selfie. It becomes your player pic for the night (live camera only).", "Lobby (host view)": "Javi's screen: let people in, sit people out, keep Javi & Michelle apart, perks on/off, round times.", "Waiting to be let in": "Nobody gets in until the host taps Let In.", "Lobby (player view)": "Everyone sees their team, who's here, and the next round's settings. In the real game a round can't start until every phone allows location, camera and motion, and passes the sound test.", "Phone check + sound test": "Top of the lobby. The round can't start until every phone plays the 3 sounds and allows location, camera and motion.", "Make this face": "50 silly faces. You get one, then the camera opens with it at the top.", "Last Seen": "Seeker perk: who has stayed still the longest, how far they were, and a rough arrow.", "Closest Seeker: the seeker": "If a hider spots you within 100 feet, your phone goes full alarm so you look down.", "Gas: get inside": "Hiders outside the gold line get 25 seconds. Tap to shrink it into the map.", "Gas: too slow": "Still in the gas? Seekers see you until you step back inside.", "Gas: a hider is stuck": "Live dots, all in the gas box. The popup tucks itself away after 8 seconds.", "Camping clock": "Seekers in the jail area see how long they have before it counts as camping.", "How to play": "A quick 4-screen tutorial pops up the first time. Back and Next both work.", "Safety check": "Before every round: stay off streets, no climbing, stay away from the water.", "Hide time": "2 minutes to hide. Seekers have to stay at the start, and hiders get warned if one leaves early.", "Seeking": "15-minute round, same timer on every phone. Seekers tag, hiders survive and free friends from jail.", "Caught!": "When anyone gets caught, every phone shows their face rising up with a cannon boom. Took a selfie earlier? That's you. RIP.", "Did Jeran tag you": "After a tag, the hider confirms. No answer in 30 seconds counts as caught.", "In jail": "Caught? Wait at jail. Tap I Got Freed if a teammate tags you out, or poke a seeker to negotiate.", "Poke a seeker": "Seekers show up as numbers, not names. Pick one to tap them on the shoulder.", "Poke sent": "You find out who you poked, but only the first letter. The rest is blurred.", "Poke: seeker might": "If the seeker taps On My Way, you get a maybe. If they ignore you, you get nothing.", "Got poked": "The seeker never knows who poked them.", "Did you free": "Either side can start a rescue. The other confirms, or it goes through after 30 seconds.", "Rescue popup": "A free hider tagged you out of jail. Confirm and you're back in the game.", "Selfie camera": "Perks cost a selfie, just your face. The screen turns white like a ring light.", "Spin reel": "Then the slot machine spins. You can only hold one perk, and spin again every 2 minutes.", "Video re-roll: the button": "Holding a perk you don't like, or got NOTHING? Re-roll it with a video. 2 per round, 1 minute apart.", "Video re-roll: the question": "A quick question, or a dare. 1 minute max, and you only get one redo. Tap ↻ to see another question.", "Jail video: the button": "Stuck in jail? One try every 2 minutes.", "Jail video: the question": "Jail gets its own questions.", "Jail video: the wheel": "5% of it is green. Green = you walk out.", "The GONG": "Pops up at the top of every phone while the reel plays on the TV. Half the phones hit it = GONG, next video. Go ahead, you're the 4th vote.", "Highlight reel": "All the photos first, round by round. Then up to 10 minutes of videos. The host plays it at the end.", "Radar": "Seeker perk: see every hider for 10 seconds. Tap the screen to shrink it.", "Your spot was revealed": "If Radar catches you, your whole screen goes red and a fat cat is disappointed in you. Tap to shrink.", "Exposed! (what seekers": "Backfire perk: a hider's spot pings to all the seekers.", "Exposed! (the unlucky": "Bad spin as a hider? Everyone knows where you are. Different cat every time.", "Compass": "Seeker perk: an arrow points at the closest hider for 20 seconds.", "Clone (beta)": "Real timing: a seeker just scanned. You have the whole Radar (15 s) to tap PLACE A CLONE, tap the map, pick a name, DROP. Tap ↻ to retry.", "Radar with a clone": "The seeker sees two Michelles. One is fake. Someone has a clone.", "Ghost Mode prompt": "Hider perk: when a seeker scans, you get 5 seconds to hide from the radar.", "Jingle Bells": "Seeker perk: a random hider's phone plays Jingle Bells and flashes. Good luck hiding.", "Snowed In: caught": "Move while frozen and the GPS catches you. CHEATER. You can't close this one.", "Snowed In": "Backfire: the seeker is frozen for 15 seconds and the hiders get told.", "Invulnerability": "Hider perk: 20 seconds where tags don't count. It freezes at 1 second if a seeker is close.", "Hot & Cold": "Seeker perk: hot or cold as you get closer to a hider.", "Closest Seeker (far)": "Hider perk: seeker more than 30 m away? You only get a circle they're somewhere in.", "Closest Seeker (close)": "Within 30 m (about 100 feet) you see their exact spot, and their phone goes off.", "Chat": "One public chat for everyone. Names show only the first letter, the rest is blurred.", "Seeker Sight": "Hider perk: see where every seeker is.", "Hot Feet: bigger": "Hider perk: your zone gets 50% bigger for 2 minutes. Blue line = yours.", "Hot Feet: gas": "Then green gas slowly fills your extra space back in. Get back inside.", "Gas: live map": "Seeker perk: gas fills the edges. Hiders get 25 seconds to get inside the gold line. Red dot is you.", "Gas + Jammer": "Jammer: hiders can't use perks for a minute. They can still free people from jail.", "Recruiting": "Seekers can recruit prisoners with a selfie. Jail locks for 1 minute.", "Camping popup": "Seeker in the yellow jail area for 1:30 gets this. Green resets the timer, red frees everyone in jail. No answer in 1:30 = same as red.", "Camping: what everyone": "Still there when the 1:30 runs out? Every phone gets this, and everyone in jail goes free.", "Camping: the camper": "And the camper is frozen, and knows everyone knows.", "Ghost Mode worked": "Pop-up messages look like this.", "Emergency stop": "Anyone can stop the game. It takes 4 silly confirmations, and everyone sees who did it.", "Round over: get back": "Everyone's live spot and the play structure. Tap to shrink it. It goes away when everybody is back.", "Round over": "Points for catches, rescues, recruits and surviving. Top 4 plus funny awards.", "Selfie album": "Every selfie from the night is here with the face they had to make. It only opens when no round is going on."};
const capFor = (t) => { for (const k of Object.keys(TOUR_CAP).sort((a, b) => b.length - a.length)) if (t.startsWith(k)) return TOUR_CAP[k]; return ''; };
  function bar() {
    let b = document.getElementById('tourbar');
    if (!b) {
      b = document.createElement('div'); b.id = 'tourbar'; document.body.appendChild(b);
      b.addEventListener('click', (ev) => {
        const t = ev.target.closest('[data-tour]'); if (!t) return;
        ev.stopPropagation();
        if (t.dataset.tour === 'next') go(i + 1); if (t.dataset.tour === 'back') go(i - 1); if (t.dataset.tour === 'again') go(i);
      });
    }
    b.innerHTML = `<button data-tour="back" aria-label="Previous screen">&#9664;</button>
      <div><p class="label gold">SCREEN TOUR ${i + 1}/${STEPS.length}</p><b>${esc(STEPS[i][0])}</b>${capFor(STEPS[i][0]) ? `<span class="tourcap">${esc(capFor(STEPS[i][0]))}</span>` : ''}</div>
      <button data-tour="again" aria-label="Replay this screen">&#8635;</button><button data-tour="next" aria-label="Next screen">&#9654;</button>`;
  }
  setInterval(() => { S.locT = Date.now(); if (S.loc) S.loc.t = Date.now(); }, 2000);
  document.body.classList.add('touring');
  window.__mh = { S, E, go };
  setInterval(loop, 500);
  await go(i);
}

if (DEMO && !TOUR) window.__mh = { S, E };
startUpdater(() => {
  if (params.has('story') || params.has('spin') || TOUR) return false;
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '') && !!document.activeElement.value;
  return typing || !document.getElementById('layer').hidden || (S.room && ['hide', 'seek'].includes(phase()));
});
init();
