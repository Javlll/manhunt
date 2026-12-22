// Perk screens: selfie face check, spin reel, radar, compass, effect banners/popups,
// recruiting and the camping check. Plugged into app.js through the ctx object.
import * as P from './perks.js?v=57';
import { distM, bearingDeg, centroid, nearJail, inCampArea, zoneStatus, JOINVILLE } from './geo.js?v=57';
import * as FX from './fx.js?v=57';
import { nextFace } from './faces.js?v=57';

let C; // ctx from app.js: { S, E, esc, nameOf, now, render, openModal, closeModal, toast, beep, phase, myState, me }
export function initPerksUI(ctx) { C = ctx; }

const $layer = () => document.getElementById('layer');
const fresh = (l) => l && C.now() - l.t < 60000;

// ---------- zone with Gas / Hot Feet ----------
export const HOTFEET_BIG = 120000; // Hot Feet: 2 minutes big, then gas fills back in
// Gas: hiders get 25 s to get inside the gold line (75% of the zone)
export const GAS_CLOSE = 25000, GAS_TO = 0.75;
function scalePoly(poly, f) {
  const c = centroid(poly);
  return poly.map((p) => ({ lat: c.lat + (p.lat - c.lat) * f, lng: c.lng + (p.lng - c.lng) * f }));
}
export function myZone() {
  const S = C.S, room = S.room, now = C.now();
  const base = room?.zone || JOINVILLE.zone;
  if (!room || !['hide', 'seek'].includes(C.phase())) return base;
  const hf = P.activeEffects(room, now, 'hotfeet').find(([, e]) => e.by === S.pid);
  if (hf) {
    const e = hf[1], big = e.t + HOTFEET_BIG;
    const f = now < big ? 1.5 : 1.5 - 0.5 * Math.min(1, (now - big) / (e.until - big));
    return scalePoly(base, f);
  }
  return base;
}

// ---------- Gas: who's stuck in it. Worked out live from everyone's GPS on every phone, nothing saved,
// so it can't get stuck on screen: the second a hider is back inside the gold line, it's gone ----------
const gasSpot = (room, l) => (l ? zoneStatus(l, scalePoly(room.zone || JOINVILLE.zone, GAS_TO), l.acc) : 'in');
export function gasInfo() {
  const S = C.S, room = S.room, now = C.now();
  if (!room || C.phase() !== 'seek') return null;
  const g = P.activeEffects(room, now, 'gas')[0];
  if (!g) return null;
  const [k, e] = g, st = room.state?.[S.pid];
  const mine = st?.status === 'free' && S.loc && Date.now() - S.locT < 60000 ? gasSpot(room, S.loc) : 'in';
  const out = Object.entries(room.state || {}).filter(([pid, v]) => v.status === 'free' && pid !== S.pid && fresh(room.locs?.[pid]) && gasSpot(room, room.locs[pid]) === 'out').map(([pid]) => pid);
  return { k, e, closeAt: e.t + GAS_CLOSE, closed: now >= e.t + GAS_CLOSE, mine, out };
}
function gasStrip(g, st) {
  if (!g) return '';
  const box = (cls, html) => `<div class="banner ${cls}" style="justify-content:center;text-align:center"><span>${html}</span></div>`;
  const left = `<span data-clock="until:${g.closeAt}"></span>`;
  if (st.status === 'free') {
    if (g.mine === 'in') return box('mint', "You're safe. Stay inside the gold line");
    if (g.mine === 'edge') return box('gold', "You're right on the line. Take a few steps in");
    return g.closed ? box('red pulse', 'SEEKERS CAN SEE YOU! Get inside the gold line') : box('gold pulse', `GET INSIDE THE GOLD LINE! ${left}`);
  }
  if (st.status === 'seeker') {
    if (!g.closed) return box('cyan', `Hiders have ${left} to get inside`);
    if (!g.out.length) return box('cyan', 'No hiders stuck in the gas');
    // somebody who ran out of the park counts too, and the box says so
    const oob = (p) => zoneStatus(C.S.room.locs[p], C.S.room.zone || JOINVILLE.zone, C.S.room.locs[p].acc) === 'out';
    return box('red', `${C.esc(g.out.map((p) => C.nameOf(p) + (oob(p) ? ' (out of bounds)' : '')).join(', '))} ${g.out.length > 1 ? 'are' : 'is'} stuck in the gas! Go`);
  }
  return '';
}
// runs twice a second: keeps the dots and the message inside the gas box live
export function gasTick() {
  const S = C.S, g = gasInfo(), st = C.myState() || {};
  const show = g && g.closed && st.status === 'seeker' ? g.out : [];
  FX.updateGasMap(S.loc, show.map((pid) => ({ ...S.room.locs[pid], name: C.nameOf(pid) })));
  if (!g) return;
  const el = document.querySelector('[data-gasstrip]'), html = gasStrip(g, st);
  if (el && el.__h !== html) { el.__h = html; el.innerHTML = html; }
  // seekers: one ding per hider, and the popup tucks itself into the gas box after 8 s
  S.gasPop = S.gasPop || {};
  for (const pid of show) {
    const id = 'gx' + g.k + pid;
    if (!S.gasPop[id]) { S.gasPop[id] = Date.now(); FX.play('ding'); if (navigator.vibrate) navigator.vibrate([200, 80, 200]); }
    else if (Date.now() - S.gasPop[id] > 8000 && !S.minimized?.[id]) S.minimized = { ...(S.minimized || {}), [id]: 1 };
  }
}

// ---------- nearest player ----------
function nearest(filter) {
  const S = C.S, room = S.room;
  if (!S.loc) return null;
  let best = null;
  for (const [pid, st] of Object.entries(room.state || {})) {
    if (pid === S.pid || !filter(st, pid)) continue;
    const l = room.locs?.[pid];
    if (!fresh(l)) continue;
    const d = distM(S.loc, l);
    if (!best || d < best.d) best = { pid, d, bearing: bearingDeg(S.loc, l) };
  }
  return best;
}
const isFreeHider = (st) => st.status === 'free';
const isSeeker = (st) => st.status === 'seeker';

// ---------- perk card + recruit buttons (inside the game screen) ----------
export function perkCard(st, ph) {
  const S = C.S, room = S.room, now = C.now(), esc = C.esc;
  let out = '';
  const jailedN = Object.values(room.state || {}).filter((v) => v.status === 'jail').length;
  const lock = P.jailLock(room, now);
  // recruit controls
  if (ph === 'seek' && st.status === 'seeker') {
    if (lock && lock.by === S.pid) {
      // recruiting has its own selfie: it never spins the wheel or touches your perk, so the perk box steps aside
      return out + `<button class="btn cyan" data-act="recruit-selfie">TAKE RECRUIT SELFIE · <span data-clock="until:${lock.until}"></span></button>
        <p class="muted" style="text-align:center">This selfie only recruits. It doesn't spin or use your perk.</p>
        <button class="link" data-act="recruit-cancel">Cancel recruiting</button>`;
    } else if (jailedN && !lock) {
      const jail = room.jail || JOINVILLE.jail;
      const far = S.loc && !nearJail(S.loc, jail, S.loc.acc) && distM(S.loc, jail) > 40;
      out += `<button class="btn ghost sm" data-act="recruit-start" ${far ? 'disabled' : ''}>${far ? 'GO TO JAIL TO RECRUIT' : `START RECRUITING (${jailedN} IN JAIL)`}</button>`;
    }
  }
  if (room.settings?.perks && ph === 'hide' && ['seeker', 'free'].includes(st.status)) {
    return out + `<div class="card dash"><p class="label cyan">PERKS ON THIS ROUND</p><button class="btn ghost sm" disabled>PERKS UNLOCK IN <span data-clock="until:${room.round.seekStart}"></span></button></div>`;
  }
  if (!room.settings?.perks || ph !== 'seek' || !['seeker', 'free'].includes(st.status)) return out;
  const p = room.perks?.[S.pid] || {};
  const block = P.spinBlock(room, S.pid, now);
  const held = p.held;
  const heldHtml = held
    ? `<div class="row between"><div><p class="label cyan">YOUR PERK</p><p style="margin:4px 0 0;font-family:var(--hd);font-size:20px">${P.PERK[held].name}</p></div>
       ${held === 'ghost' ? '<span class="tag">READY</span>' : '<button class="btn cyan sm" style="width:auto" data-act="perk-use">USE</button>'}</div>
       <p class="soft" style="margin:0"><b>What it does:</b> ${P.PERK[held].desc}</p>`
    : `<p class="label cyan">NO PERK HELD</p>`;
  const spinLabel = 'SELFIE · SPIN';
  let spinBtn;
  if (!block) spinBtn = `<button class="btn" data-act="spin">${spinLabel}</button>`;
  else if (block === 'cooldown') spinBtn = `<button class="btn ghost sm" disabled>NEXT SPIN IN <span data-clock="until:${p.nextSpinAt}"></span></button>`;
  else spinBtn = `<button class="btn ghost sm" disabled>${esc(block.toUpperCase())}</button>`;
  return out + `<div class="card dash">${heldHtml}${spinBtn}${C.beta() ? C.beta().rerollBtn() + C.beta().savingHtml() : ''}</div>`;
}

// adds a little x to a box. Tapping it hides the box for `ms` (Infinity = for good)
export function closable(key, html, ms = 60000) {
  const at = C.S.hideBox?.[key];
  if (at && Date.now() - at < ms) return '';
  const i = html.lastIndexOf('</div>');
  return `${html.slice(0, i)}<button class="bx" data-act="hide-box" data-k="${C.esc(key)}" aria-label="Hide this">&#10005;</button></div>`;
}

// in the jail area for 8+ seconds: show how long is left before it counts as camping
export const campClock = (st) => !!(C.S.campSince && !C.S.campWarn && st?.status === 'seeker' && C.phase() === 'seek' && Date.now() - C.S.campSince > 8000);

// ---------- banners from live effects ----------
export function effectBanners(st) {
  const S = C.S, room = S.room, now = C.now(), out = [];
  const me = S.pid;
  const until = (t) => `<span data-clock="until:${t}"></span>`;
  const lock = P.jailLock(room, now);
  if (lock && lock.by !== me) out.push(closable('lock' + lock.t, `<div class="banner cyan">Jail is guarded: recruiting in progress ${until(lock.until)}</div>`, Infinity));
  if (campClock(st)) out.push(closable('camp' + S.campSince, `<div class="banner gold"><span>You're in the jail area. Camping check in ${until(now + S.campSince + P.campSec(room) * 1000 - Date.now())}</span></div>`, Infinity));
  if (S.campWarn && S.minimized?.[S.campWarn.k]) out.push(`<div class="card" style="border-color:var(--gold);gap:8px"><div class="row between"><p class="label gold">LEAVE THE JAIL AREA</p><p class="label gold"><span data-clock="until:${now + (S.campWarn.end - Date.now())}"></span></p></div>
    <div class="grid2"><button class="btn mint sm" data-act="camp-ok">ALL GOOD</button><button class="btn coral sm" data-act="camp-red">DOING MY OWN THING</button></div></div>`);
  const gi = gasInfo();
  for (const [k, e] of P.activeEffects(room, now)) {
    const from = out.length;
    if (S.minimized?.[k]) {
      if (e.type === 'radar' && st.status === 'free' && now >= e.revealAt && !e.ghosted?.[me]) out.push(revealedMini(k, e, "YOU'VE BEEN REVEALED"));
      if (e.type === 'exposed' && e.by === me) out.push(revealedMini(k, e, 'YOU GOT EXPOSED'));
      if (e.type === 'radar' && e.by === me && now >= e.revealAt) out.push(`<div class="minimap">${radarHtml('RADAR: ALL HIDERS', radarPts(e), 'var(--mint)', e.until, false, true)}</div>`);
      if (e.type === 'sight' && e.by === me) out.push(`<div class="minimap">${radarHtml('SEEKER SIGHT', dots(isSeeker), 'var(--coral)', e.until, false, true)}</div>`);
      if (e.type === 'exposed' && st.role === 'seeker') out.push(`<div class="minimap">${radarHtml('A HIDER GOT EXPOSED', dots((s2, pid) => pid === e.by), 'var(--mint)', e.until, false, true)}</div>`);
    }
    switch (e.type) {
      case 'jammer': if (st.role === 'hider') out.push(`<div class="card jam"><p class="label">A SEEKER USED JAMMER</p><p class="big">PERKS JAMMED</p><p class="timer" data-clock="until:${e.until}"></p><p class="soft">You can't spin or use perks until this runs out. You can still free people from jail.</p></div>`); break;
      case 'leftzone': if (st.role === 'seeker' && e.by !== me) out.push(`<div class="banner red pulse">${C.esc(C.nameOf(e.by))} LEFT THE ZONE! Their spot shows up if they're not back in 30 s</div>`); break;
      case 'outzone': if (st.role === 'seeker' && e.by !== me && !(gi?.closed && gi.out.includes(e.by))) out.push(`<div class="minimap">${radarHtml(`${C.esc(C.nameOf(e.by).toUpperCase())} IS OUT OF THE ZONE`, dots((s2, pid) => pid === e.by), 'var(--mint)', e.until, false, true)}</div>`); break;
      case 'gas': out.push(FX.gasMapHtml(room.zone || JOINVILLE.zone, e.until, (now - e.t) / 1000, GAS_TO, { jail: room.jail || JOINVILLE.jail, strip: gasStrip(gasInfo(), st), seeker: st.status === 'seeker' })); break;
      case 'snowed': if (e.by !== me && st.role === 'hider') out.push(`<div class="banner cyan">A seeker is Snowed In! ${until(e.until)}</div>`); break;
      case 'campfreeze':
        if (e.by !== me && st.status === 'free' && (st.freeSince || 0) >= e.t - 1000) out.push(`<div class="banner gold pulse">YOU'RE FREE! RUN! ${until(e.until)}</div>`);
        else if (e.by !== me && st.role === 'seeker') out.push(`<div class="banner cyan">A seeker camped the jail and is frozen</div>`);
        break;
      case 'jingle': if (e.target !== me && st.role === 'seeker') out.push(`<div class="banner gold">JINGLE BELLS! Listen for HO HO HO</div>`); break;
      case 'radar':
        if (st.role === 'seeker' && now >= e.revealAt && e.ghosted && Object.keys(e.ghosted).length) out.push(`<div class="banner cyan">Someone used Ghost Mode</div>`);
        if (st.role === 'hider' && st.status === 'free' && room.perks?.[me]?.held === 'clone' && now < e.until && (S.minimized?.['cl' + k] || S.cloneOpen === k)) {
          out.push(`<div class="card" style="border-color:var(--cyan);text-align:center;gap:8px"><p class="label cyan">RADAR SCAN! CLONE READY (BETA)</p>
            <p class="soft" style="margin:0">Drop a fake dot near you with anyone's name.</p>
            <button class="btn cyan" data-act="clone-open" data-key="${k}">${S.cloneOpen === k ? 'FINISH PLACING CLONE' : 'PLACE A CLONE'}</button>
            <p class="label">${now < e.revealAt ? 'RADAR REVEALS IN' : 'SCAN ENDS IN'} <span data-clock="until:${now < e.revealAt ? e.revealAt : e.until}"></span></p></div>`);
        } else if (st.role === 'hider' && now < e.revealAt && !(room.perks?.[me]?.held === 'ghost')) out.push(`<div class="banner red">A seeker is scanning with Radar!</div>`);
        break;
      case 'invis':
        if (e.by === me) out.push(`<div class="card" style="border-color:var(--cyan);text-align:center;gap:8px"><p class="label cyan">${e.frozenAt ? 'FROZEN: A SEEKER IS CLOSE' : 'INVULNERABLE'}</p>
          <p class="timer" style="font-size:40px" data-clock="until:${e.until}">0:20</p><button class="btn coral sm" data-act="invis-caught">SEEKER CAUGHT ME</button></div>`);
        break;
      case 'hotfeet':
        if (e.by === me) out.push(FX.hotFeetMapHtml(room.zone || JOINVILLE.zone, e, now, HOTFEET_BIG, { jail: room.jail || JOINVILLE.jail }));
        break;
      case 'closest':
        if (e.by === me) out.push(closestHtml(e));
        else if (e.exact && e.target === me && S.minimized?.[k]) out.push(revealedMini(k, e, 'A HIDER SEES YOUR SPOT'));
        break;
      case 'clone':
        if (e.by === me) out.push(`<div class="banner cyan" style="justify-content:space-between">Your clone is up as ${C.esc(C.nameOf(e.as))} ${until(e.until)}</div>`);
        break;
      case 'lastseen':
        if (e.by === me && S.minimized?.[k]) out.push(lastSeenHtml(k, e, true));
        break;
      case 'hotcold':
        if (e.by === me) {
          const n = nearest(isFreeHider);
          const lab = !n ? 'NO SIGNAL' : n.d < 15 ? 'BURNING!!' : n.d < 25 ? 'HOT' : n.d < 45 ? 'WARM' : n.d < 80 ? 'COOL' : 'COLD';
          out.push(`<div class="banner ${n && n.d < 25 ? 'red' : 'cyan'}" style="justify-content:space-between"><span style="font-family:var(--hd);font-size:22px">${lab}</span>${until(e.until)}</div>`);
        }
        break;
    }
    // every small box from this effect gets an x, and stays hidden once it's tapped
    for (let j = from; j < out.length; j++) if (out[j].startsWith('<div class="banner')) out[j] = closable('fx' + k, out[j], Infinity);
  }
  return out.join('');
}

// ---------- popups driven by effects (radar, compass, jingle, frozen, ghost prompt, camping) ----------
// ---------- Last Seen: every phone keeps a short history of everyone's GPS, so the seeker's phone
// can tell which free hider moved the least in the last 60 seconds ----------
export function noteLocs(room) {
  const S = C.S; if (!room?.locs) return;
  S.locHist = S.locHist || {};
  const cut = Date.now() - 90000;
  for (const [pid, l] of Object.entries(room.locs)) {
    if (!l || !l.t) continue;
    const h = (S.locHist[pid] = (S.locHist[pid] || []).filter((x) => x.t >= cut));
    if (!h.length || h[h.length - 1].t !== l.t) h.push({ t: l.t, lat: l.lat, lng: l.lng });
  }
}
// Last Seen: who has stayed still the longest, with a rough arrow and the distance to where they were
function lastSeenHtml(k, e, mini) {
  const S = C.S, room = S.room;
  S.lastSeen = S.lastSeen || {};
  if (!S.lastSeen[k]) {
    const since = e.t - 60000, rows = [];
    for (const [pid, st2] of Object.entries(room.state || {})) {
      if (st2.status !== 'free' || st2.role !== 'hider') continue;
      const h = (S.locHist?.[pid] || []).filter((x) => x.t >= since && x.t <= e.t + 2000), l = room.locs?.[pid];
      if (!h.length && !fresh(l)) continue;
      let far = 0; for (const x of h) far = Math.max(far, distM(h[0], x));
      rows.push({ pid, far: h.length < 2 ? 999 : far, spot: h[h.length - 1] || l });
    }
    rows.sort((x, y) => x.far - y.far);
    S.lastSeen[k] = rows[0] ? { name: C.nameOf(rows[0].pid), spot: { lat: rows[0].spot.lat, lng: rows[0].spot.lng } } : { none: true };
  }
  const r = S.lastSeen[k];
  if (r.none) return `<div class="card" style="border-color:var(--gold);text-align:center"><p class="label gold">LAST SEEN</p><p class="soft">Nobody has a GPS signal right now.</p></div>`;
  return `<div class="card" style="border-color:var(--gold);text-align:center;gap:${mini ? 4 : 10}px;align-items:center"><p class="label gold">LAST SEEN · <span data-clock="until:${e.until}"></span></p>
    <p class="big" style="font-size:${mini ? 22 : 34}px;margin:0">${C.esc(r.name.toUpperCase())}</p>
    <svg data-ls="${C.esc(k)}" width="${mini ? 70 : 150}" height="${mini ? 70 : 150}" viewBox="0 0 100 100" role="img" aria-label="Arrow toward where they were" style="transition:transform .3s;transform:rotate(${lsTurn(r)}deg)"><path d="M50 6 L78 50 L60 46 L60 92 L40 92 L40 46 L22 50 Z" fill="#FFD23F" stroke="#000" stroke-width="4" stroke-linejoin="round"></path></svg>
    <p class="big" style="font-size:${mini ? 20 : 30}px;margin:0;color:var(--mint)" data-ls-dist>--</p>
    <p class="soft" style="margin:0" data-ls-tip></p>${mini ? '' : '<p class="soft" style="margin:0">Hasn\'t moved much in the last minute.</p><p class="label">TAP ANYWHERE TO SHRINK</p>'}</div>`;
}
const lsTurn = (r) => (C.S.loc && r.spot ? Math.round((bearingDeg(C.S.loc, r.spot) - (C.S.heading || 0)) / 45) * 45 : 0); // rough on purpose
function updateLastSeen() {
  const el = document.querySelector('[data-ls]'), S = C.S, r = el && S.lastSeen?.[el.dataset.ls];
  if (!r?.spot) return;
  const dist = document.querySelector('[data-ls-dist]'), tip = document.querySelector('[data-ls-tip]');
  if (!S.loc) { dist.textContent = '--'; tip.textContent = 'Turn on your location to see which way.'; return; }
  const b = bearingDeg(S.loc, r.spot);
  const turn = `rotate(${lsTurn(r)}deg)`; if (el.style.transform !== turn) el.style.transform = turn;
  dist.textContent = `ABOUT ${Math.max(5, Math.round(distM(S.loc, r.spot) / 5) * 5)} M`;
  tip.textContent = `${dirName(b)} of you${S.heading == null ? ' (up = north)' : ''}`.replace(/^./, (c) => c.toUpperCase());
}

export function effectModal(st) {
  const S = C.S, room = S.room, now = C.now(), me = S.pid;
  if (!room || !['hide', 'seek'].includes(C.phase())) return null;
  const effs = P.activeEffects(room, now);
  // Ghost Mode prompt
  // Clone holder + Radar scan: big popup in the middle; tap anywhere else to shrink it into the game screen
  if (room.perks?.[me]?.held === 'clone' && st.status === 'free' && st.role === 'hider') {
    const r = effs.find(([k, e]) => e.type === 'radar' && now < e.until && !S.minimized?.['cl' + k] && S.cloneOpen !== k);
    if (r) return { key: 'cloneask' + r[0], min: 'cl' + r[0], onShow: () => { C.beep(2, 880); if (navigator.vibrate) navigator.vibrate([200, 80, 200]); },
      html: `<div class="card" style="text-align:center;border-color:var(--cyan)"><p class="label cyan">RADAR SCAN! CLONE READY (BETA)</p>
      <p class="big" style="font-size:26px">A SEEKER IS SCANNING!</p><p class="soft" style="margin:0">Drop a fake dot near you with anyone's name before the scan ends.</p>
      <p class="count" data-clock="until:${r[1].until}"></p>
      <button class="btn cyan" data-act="clone-open" data-key="${r[0]}">PLACE A CLONE</button>
      <p class="label">TAP ANYWHERE ELSE TO SHRINK</p></div>` };
  }
  if (room.perks?.[me]?.held === 'ghost' && st.status === 'free') {
    const r = effs.find(([, e]) => e.type === 'radar' && now < e.revealAt);
    if (r) return { key: 'ghost' + r[0], html: `<div class="card" style="text-align:center;border-color:var(--coral)"><p class="label coral">RADAR SCAN INCOMING</p>
      <p class="big" style="font-size:26px">A SEEKER IS SCANNING FOR YOUR LOCATION!</p><p class="count" data-clock="until:${r[1].revealAt}">5</p>
      <button class="btn coral" data-act="ghost" data-key="${r[0]}">USE GHOST MODE</button></div>` };
  }
  // a hider used Closest Seeker right next to you: full red cat alarm (stays 15 s so you have time to look down)
  const spotted = Object.entries(room.effects || {}).find(([k, e]) => e.type === 'closest' && e.exact && e.target === me && now >= e.t && now < e.t + 15000 && !S.minimized?.[k]);
  if (spotted) return revealed(spotted[0], spotted[1], 'YOUR SPOT WAS REVEALED', "A hider used Closest Seeker. They know exactly where you are, and they're within 100 feet of you.", true);
  const ordered = [...effs.filter(([, e]) => ['jingle', 'snowed', 'campfreeze'].includes(e.type)), ...effs.filter(([, e]) => !['jingle', 'snowed', 'campfreeze'].includes(e.type))];
  const nm = (p) => C.esc(C.nameOf(p));
  for (const [k, e] of ordered) {
    if (e.type === 'poke' && e.by === me && e.ack && !S.dismissed?.['ack' + k]) return { key: 'pokeack' + k, onShow: () => FX.play('ding'),
      html: `<div class="card" style="text-align:center;border-color:var(--cyan)"><p class="label cyan">POKE UPDATE</p><p class="big" style="font-size:28px">A SEEKER MIGHT BE ON THE WAY...</p>
        <p class="soft">We're not sure. Look alive.</p><button class="btn cyan" data-act="poke-ok" data-key="ack${k}">GOT IT</button></div>` };
    if ((e.type === 'snowed' || e.type === 'campfreeze') && e.by === me && S.cheatUntil > now) return { key: 'cheat' + k, cls: 'red', onShow: () => FX.play('alarm'),
      html: `<div class="card redcard" style="text-align:center"><p class="label">MOVEMENT DETECTED</p><p class="big" style="font-size:44px">CHEATER!</p>
        <p class="soft">Your phone moved while you're frozen. STAY STILL.</p><p class="timer" data-clock="until:${e.until}">0:15</p></div>` };
    if (e.type === 'campfreeze' && e.freed?.[me] && st.status === 'free' && (st.freeSince || 0) <= e.t + 1000 && !S.minimized?.[k]) return allFree(k, e);
    if (e.type === 'campfreeze' && e.shame && e.by !== me && !e.freed?.[me] && !S.dismissed?.['shame' + k]) return { key: 'shame' + k, cls: 'red', onShow: () => FX.play('alarm'),
      html: `<div class="card redcard" style="text-align:center"><p class="label">ALERT · ALERT · ALERT</p><div style="align-self:center">${C.av(e.by, 120)}</div>
        <p class="big" style="font-size:30px">${nm(e.by).toUpperCase()} IS BEING A LITTLE BITCH</p>
        <p class="soft">They camped the jail and refused to leave. Everyone in jail is free. They're frozen for 20 seconds.</p>
        <button class="btn" data-act="poke-ok" data-key="shame${k}">LMAO OK</button></div>` };
    if (S.minimized?.[k]) continue;
    if (e.type === 'radar' && st.status === 'free' && now >= e.revealAt && !e.ghosted?.[me]) return revealed(k, e, 'YOU\'VE BEEN REVEALED', 'A seeker used Radar. They can see your spot right now. MOVE!');
    if (e.type === 'exposed' && e.by === me) return revealed(k, e, 'YOU GOT EXPOSED', 'Backfire! The seekers can see your spot. MOVE!');
    if (e.type === 'poke' && e.target === me && !S.dismissed?.[k]) return { key: 'poke' + k, onShow: () => C.beep(3, 1200),
      html: `<div class="card" style="text-align:center;border-color:var(--gold)"><p class="label gold">TAP TAP</p><p class="big" style="font-size:40px;color:var(--gold)">POKE!</p>
        <p class="soft">Someone in jail tapped you on the shoulder. They want to negotiate. Head to jail?</p>
        <button class="btn" data-act="poke-ok" data-key="${k}" data-ack="1">ON MY WAY</button><button class="link" data-act="poke-ok" data-key="${k}">Ignore</button></div>` };
    if (e.type === 'jingle' && e.target === me) return { key: 'jingle' + k, flash: true, onShow: () => { FX.play('jingle'); if (navigator.vibrate) navigator.vibrate([300, 100, 300, 100, 600]); },
      html: `<div class="card flash" style="text-align:center"><p class="big" style="font-size:44px">HO HO HO!</p><p class="soft">A seeker rang Jingle Bells on you. Your phone is making noise!</p></div>` };
    if ((e.type === 'snowed' || e.type === 'campfreeze') && e.by === me) return { key: 'frozen' + k,
      html: `<div class="card" style="text-align:center;border-color:var(--cyan)"><p class="label cyan">${e.type === 'snowed' ? 'BACKFIRE' : 'CAUGHT CAMPING'}</p><p class="big">${e.type === 'snowed' ? 'SNOWED IN' : 'FROZEN'}</p>
        ${e.shame ? '<div class="banner red" style="justify-content:center">EVERYONE KNOWS YOU\'RE BEING A LITTLE BITCH</div>' : ''}
        <p class="soft">Don't move until the timer ends. Your phone is watching.</p><p class="timer" data-clock="until:${e.until}">0:15</p></div>` };
    if (e.type === 'radar' && e.by === me) {
      if (now < e.revealAt) return { key: 'scan' + k, html: `<div class="card" style="text-align:center"><p class="label cyan">RADAR</p><p class="big">SCANNING...</p><p class="count" data-clock="until:${e.revealAt}">5</p></div>` };
      const pts = radarPts(e);
      return { key: 'radar' + k + pts.sig, min: k, html: radarHtml('RADAR: ALL HIDERS', pts, 'var(--mint)', e.until, true) };
    }
    if (e.type === 'sight' && e.by === me) { const pts = dots(isSeeker); return { key: 'sight' + k + pts.sig, min: k, html: radarHtml('SEEKER SIGHT', pts, 'var(--coral)', e.until, true) }; }
    if (e.type === 'exposed' && st.role === 'seeker') { const pts = dots((s2, pid) => pid === e.by); return { key: 'exp' + k + pts.sig, min: k, html: radarHtml('A HIDER GOT EXPOSED', pts, 'var(--mint)', e.until, true) }; }
    if (e.type === 'lastseen' && e.by === me) return { key: 'lastseen' + k, min: k, html: lastSeenHtml(k, e) };
    if (e.type === 'compass' && e.by === me && !(S.hideCompass && S.hideCompass > e.t)) return { key: 'compass' + k, html: compassHtml(e) };
  }
  const g = gasInfo();
  if (g && st.status === 'free' && g.mine === 'out') {
    if (!g.closed && !S.minimized?.['gw' + g.k]) return { key: 'gaswarn' + g.k, min: 'gw' + g.k, onShow: () => { FX.play('gaswarn'); if (navigator.vibrate) navigator.vibrate([400, 150, 400]); },
      html: `<div class="card" style="text-align:center;border-color:var(--gold)"><p class="label gold">A SEEKER RELEASED GAS</p>
        <p class="big" style="font-size:30px">GET INSIDE THE GOLD LINE</p><p class="count" data-clock="until:${g.closeAt}"></p>
        <p class="soft">If you're still in the gas when this hits zero, seekers see where you are until you get inside.</p><p class="label">TAP ANYWHERE FOR THE MAP</p></div>` };
    if (g.closed && !S.minimized?.['ge' + g.k]) return revealed('ge' + g.k, g.e, "YOU'RE STUCK IN THE GAS", 'Seekers can see you right now. Get inside the gold line and you disappear again.');
  }
  if (g && g.closed && st.status === 'seeker') {
    const fresh2 = g.out.filter((pid) => !S.minimized?.['gx' + g.k + pid]);
    if (fresh2.length) {
      const pts = dots((s2, pid) => g.out.includes(pid));
      return { key: 'gasexp' + g.k + pts.sig, min: fresh2.map((pid) => 'gx' + g.k + pid).join(','), html: radarHtml(g.out.length > 1 ? `${g.out.length} HIDERS GOT EXPOSED BY THE GAS` : 'A HIDER GOT EXPOSED BY THE GAS', pts, 'var(--mint)', g.e.until, true) };
    }
  }
  if (S.campWarn && !S.minimized?.[S.campWarn.k]) return { key: 'campwarn' + S.campWarn.k, min: S.campWarn.k,
    html: `<div class="card" style="text-align:center;border-color:var(--gold)"><p class="label gold">JAIL CHECK</p>
    <p class="big" style="font-size:26px">YOU'RE CAMPING THE JAIL</p><p class="soft" style="margin:0">Get out of the jail area before the timer ends, or everyone in jail goes free and you get frozen.</p>
    <p class="count" data-clock="until:${C.S.db.now() + (S.campWarn.end - Date.now())}"></p>
    <button class="btn mint" data-act="camp-ok">ALL GOOD, I'M NOT CAMPING</button><button class="btn coral" data-act="camp-red">NAH, I'M DOING MY OWN THING</button>
    <p class="label">TAP ANYWHERE ELSE TO SHRINK</p></div>` };
  return null;
}

// a seeker pressed NAH, I'M DOING MY OWN THING: everyone who was in jail gets the green dog screen
function allFree(k, e) {
  const S = C.S, many = Object.keys(e.freed).length > 1, who = C.esc(C.nameOf(e.by));
  S.dogFor = S.dogFor || {};
  if (S.dogFor[k] == null) { S.dogFor[k] = (S.seen.dogN || 0) % FX.DOGS.length; S.seen.dogN = (S.seen.dogN || 0) + 1; try { localStorage.setItem('mh-seen', JSON.stringify(S.seen)); } catch (x) {} }
  const d = S.dogFor[k];
  return { key: 'allfree' + k, cls: 'green', min: k, onShow: () => { FX.play('free'); if (navigator.vibrate) navigator.vibrate([200, 80, 200, 80, 500]); },
    html: `<div class="card greencard" style="text-align:center"><p class="label">JAIL IS OPEN</p><p class="big" style="font-size:40px">${many ? "YOU'RE ALL FREE!" : "YOU'RE FREE!"}</p>
      <div style="align-self:center">${FX.dogSvg(d, 190)}</div><p class="label">${FX.DOGS[d].name} SAYS RUN</p>
      <p class="big" style="font-size:24px;margin:0">RUN AS FAST AS YOU CAN!</p>
      <p class="soft">${who} is being a cheater and camping the jail, so ${many ? 'everyone goes free' : 'you go free'}. ${who} is frozen for:</p>
      <p class="timer" style="font-size:36px" data-clock="until:${e.until}"></p><p class="label">TAP ANYWHERE TO SHRINK</p></div>` };
}
function revealed(k, e, title, sub, noClock) {
  const S = C.S;
  S.catFor = S.catFor || {};
  if (S.catFor[k] == null) { S.catFor[k] = (S.seen.catN || 0) % 3; S.seen.catN = (S.seen.catN || 0) + 1; try { localStorage.setItem('mh-seen', JSON.stringify(S.seen)); } catch (x) {} }
  return { key: 'revealed' + k, cls: 'red', min: k, onShow: () => FX.play('reveal'),
    html: `<div class="card redcard" style="text-align:center"><p class="label">ALERT</p><p class="big" style="font-size:36px">${title}</p>
      <div style="align-self:center">${FX.catSvg(S.catFor[k], 190)}</div><p class="label">${FX.CATS[S.catFor[k]].name} IS DISAPPOINTED IN YOU</p>
      <p class="soft">${sub}</p>${noClock ? '' : `<p class="timer" style="font-size:36px" data-clock="until:${e.until}"></p>`}<p class="label">TAP ANYWHERE TO SHRINK</p></div>` };
}
// the small version that sits inside the game screen after a tap
function revealedMini(k, e, title) {
  const S = C.S, i = S.catFor?.[k] ?? 0;
  return `<div class="card" style="background:#D7263D;border-color:#000;color:#fff;flex-direction:row;align-items:center;gap:12px;padding:10px 14px">
    <div style="flex:none">${FX.catSvg(i, 64)}</div><div style="flex:1"><p class="label" style="color:#fff">${FX.CATS[i].name} SAYS MOVE</p>
    <p style="margin:2px 0 0;font-family:var(--hd);font-size:18px">${title}</p></div>
    <p class="timer" style="font-size:22px" data-clock="until:${e.until}"></p></div>`;
}

function dots(filter) {
  const S = C.S, room = S.room, list = [];
  for (const [pid, st] of Object.entries(room.state || {})) {
    if (pid === S.pid || !filter(st, pid)) continue;
    const l = room.locs?.[pid];
    if (!fresh(l)) continue;
    list.push({ pid, name: C.nameOf(pid), l });
  }
  return { list, sig: list.map((d) => d.pid + Math.round(d.l.lat * 1e5) + Math.round(d.l.lng * 1e5)).join('') };
}

// radar shows every free hider (minus Ghost Mode) plus any clones dropped during this scan
function radarPts(e) {
  const pts = dots((st2, pid) => st2.status === 'free' && !e.ghosted?.[pid]);
  for (const [ck, c] of P.activeEffects(C.S.room, C.now(), 'clone')) {
    pts.list.push({ pid: 'clone-' + ck, name: C.nameOf(c.as), l: { lat: c.lat, lng: c.lng, t: C.now() } });
    pts.sig += 'c' + ck;
  }
  return pts;
}

// ---------- Clone placer: zoomable satellite map in the overlay, with a way back to the game ----------
async function openClonePlacer(key) {
  const S = C.S, L0 = document.getElementById('layer');
  S.cloneOpen = key || 'any';
  if (key) S.minimized = { ...(S.minimized || {}), ['cl' + key]: 1 };
  const room = S.room, e = key ? room.effects?.[key] : null;
  const zone = room.zone || JOINVILLE.zone;
  const names = Object.entries(room.players || {}).filter(([, p]) => p.approved).map(([pid]) => [pid, C.nameOf(pid)]);
  const st = { spot: null, as: null };
  L0.hidden = false;
  L0.innerHTML = `<div class="card ze"><div class="row between"><p class="label cyan">CLONE (BETA)</p><p class="label gold">${e ? `SCAN ENDS <span data-clock="until:${e.until}"></span>` : 'LASTS 1 MIN'}</p></div>
    <p class="soft" style="margin:2px 0">1. Tap the map to drop your clone (inside the dashed circle). 2. Pick whose name it shows.</p>
    <div id="cl-map" style="height:42dvh;min-height:260px;border:3px solid #000;border-radius:10px;overflow:hidden;background:#1a1530"><p class="muted" style="padding:20px">Loading map…</p></div>
    <p class="label cyan" style="margin-top:6px">SHOW IT AS</p>
    <div class="grid2" id="cl-names">${names.map(([pid, n]) => `<button class="chip" data-cl-as="${pid}" style="justify-content:center">${C.esc(n)}</button>`).join('')}</div>
    <button class="btn cyan" data-cl="drop">DROP CLONE</button>
    <button class="link" data-cl="back">Back to the game</button></div>`;
  let Lf = null, map = null, marker = null;
  try { const ZE = await import('./zone-edit.js?v=57'); await ZE.loadLeaflet(); Lf = window.L; } catch (x) { document.getElementById('cl-map').innerHTML = '<p class="coral" style="padding:20px">Map did not load. Check signal.</p>'; }
  const me = S.loc ? [S.loc.lat, S.loc.lng] : null;
  if (Lf && document.getElementById('cl-map')) {
    const host = document.getElementById('cl-map'); host.innerHTML = '';
    map = Lf.map(host, { zoomControl: true });
    Lf.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 20, maxNativeZoom: 19, attribution: 'Imagery © Esri' }).addTo(map);
    Lf.polygon(zone.map((p) => [p.lat, p.lng]), { color: '#FFD23F', weight: 3, fillOpacity: 0.05, interactive: false }).addTo(map);
    if (me) {
      Lf.circle(me, { radius: P.CLONE_RADIUS, color: '#4CC9F0', weight: 2, dashArray: '6 6', fillOpacity: 0.08, interactive: false }).addTo(map);
      Lf.circleMarker(me, { radius: 8, color: '#fff', weight: 3, fillColor: '#2E86FF', fillOpacity: 1, interactive: false }).addTo(map);
      map.setView(me, 19);
    } else map.fitBounds(zone.map((p) => [p.lat, p.lng]));
    map.on('click', (ev) => {
      const spot = { lat: ev.latlng.lat, lng: ev.latlng.lng };
      if (S.loc && distM(S.loc, spot) > P.CLONE_RADIUS) { C.toast(`Too far. Stay within ${P.CLONE_RADIUS} m of you`); return; }
      st.spot = spot;
      if (marker) marker.setLatLng(ev.latlng);
      else marker = Lf.marker(ev.latlng, { icon: Lf.divIcon({ className: '', html: '<div class="ze-dot" style="background:#5EE6A8;box-shadow:0 0 0 2px #5EE6A8">?</div>', iconSize: [30, 30], iconAnchor: [15, 15] }) }).addTo(map);
    });
  }
  const close = () => { roundLayer = null; if (map) map.remove(); L0.onclick = null; L0.hidden = true; L0.innerHTML = ''; C.render(); };
  roundLayer = close;
  L0.onclick = async (ev) => {
    const asB = ev.target.closest('[data-cl-as]');
    if (asB) { st.as = asB.dataset.clAs; L0.querySelectorAll('[data-cl-as]').forEach((b) => b.classList.toggle('on', b === asB)); return; }
    const b = ev.target.closest('[data-cl]'); if (!b) return;
    if (b.dataset.cl === 'back') { close(); return; }
    if (!st.spot) { C.toast('Tap the map to drop your clone first'); return; }
    if (!st.as) { C.toast('Pick whose name it shows'); return; }
    const r = await P.placeClone(S.db, S.code, S.pid, st.spot, st.as);
    if (r.ok) { S.cloneOpen = null; close(); C.toast(`Clone dropped as ${C.nameOf(st.as)}. It lasts 1 minute`); } else C.toast(r.reason);
  };
}

// Closest Seeker: exact dot within 30 m, otherwise a circle they're somewhere inside
function closestHtml(e) {
  const S = C.S, room = S.room;
  const me = S.loc ? { lat: S.loc.lat, lng: S.loc.lng } : null;
  const base = { zone: room.zone || JOINVILLE.zone, jail: room.jail || JOINVILLE.jail, me, color: '#FF6B6B', W: 300, H: 300 };
  let map = '', line = '';
  if (e.none) line = 'No seeker has a GPS signal right now.';
  else if (e.exact) {
    map = FX.parkMapHtml({ ...base, pts: [{ lat: e.lat, lng: e.lng, name: C.nameOf(e.target), dist: me ? distM(me, e) : e.d }] });
    line = `Within ${P.CLOSEST_EXACT_M} m: that's their exact spot. They got told.`;
  } else {
    map = FX.parkMapHtml({ ...base, areas: [{ lat: e.lat, lng: e.lng, r: e.r, label: 'SEEKER IN HERE' }] });
    line = `More than ${P.CLOSEST_EXACT_M} m away. They're somewhere in the red circle. They don't know you looked.`;
  }
  return `<div class="card" style="text-align:center;border-color:var(--coral)"><div class="row between"><p class="label coral">CLOSEST SEEKER</p><p class="label gold" data-clock="until:${e.until}"></p></div>
    ${map}<p class="soft" style="margin:0">${line}</p></div>`;
}

function radarHtml(title, pts, color, until, canShrink, mini) {
  const S = C.S, room = S.room;
  const me = S.loc ? { lat: S.loc.lat, lng: S.loc.lng } : null;
  const list = pts.list.map((d) => ({ lat: d.l.lat, lng: d.l.lng, name: d.name, dist: me ? distM(me, d.l) : null }));
  const hex = color.includes('coral') ? '#FF6B6B' : '#5EE6A8';
  const big = FX.parkMapHtml({ zone: room.zone || JOINVILLE.zone, jail: room.jail || JOINVILLE.jail, pts: list, me, color: hex, W: 300, H: 320 });
  const map = mini ? `<div style="width:240px;height:256px;align-self:center;overflow:hidden;flex:none"><div style="transform:scale(.8);transform-origin:0 0;width:300px">${big}</div></div>` : big;
  return `<div class="card" style="text-align:center"><p class="label cyan">${title}</p>${map}
    <p class="muted">${pts.list.length ? 'Blue dot = you. Yellow line = the zone. North is up.' : 'Nobody has a GPS signal right now.'}</p>
    <p class="count" style="font-size:24px" data-clock="until:${until}"></p>${canShrink ? '<p class="label">TAP ANYWHERE TO SHRINK</p>' : ''}</div>`;
}

function compassHtml(e) {
  return `<div class="card" style="text-align:center"><p class="label cyan">PERK ACTIVE</p><p class="big" style="color:var(--gold)">COMPASS</p>
    <div style="width:240px;height:240px;align-self:center;border-radius:50%;background:#1B1638;border:4px solid #3A3270;box-shadow:6px 6px 0 #000;position:relative;display:flex;align-items:center;justify-content:center">
      <div data-compass-ring style="position:absolute;inset:6px;pointer-events:none"><b style="position:absolute;top:0;left:50%;transform:translateX(-50%);color:#8A84B0;font-family:var(--hd);font-size:18px">N</b></div>
      <svg data-compass width="160" height="160" viewBox="0 0 100 100" role="img" aria-label="Arrow to the closest hider"><path d="M50 8 L66 52 L54 48 L54 82 L46 82 L46 48 L34 52 Z" fill="#FFD23F" stroke="#000" stroke-width="3" stroke-linejoin="round"></path></svg>
      <span style="position:absolute;width:16px;height:16px;background:#FF6B6B;border:3px solid #000;border-radius:4px"></span></div>
    <div class="grid2"><div class="stat"><span class="label">CLOSEST HIDER</span><b style="color:var(--mint)" data-compass-dist>--</b></div>
      <div class="stat"><span class="label">PERK ENDS IN</span><b style="color:var(--gold);font-family:var(--px);font-size:22px" data-clock="until:${e.until}"></b></div></div>
    <p class="soft" data-compass-tip>Hold your phone flat.</p>
    ${C.S.heading == null ? '<button class="btn cyan sm" data-act="compass-live">TURN ON LIVE COMPASS</button>' : ''}<button class="link" data-act="compass-hide">Hide</button></div>`;
}

export function updateCompass() {
  updateLastSeen();
  const el = document.querySelector('[data-compass]');
  if (!el) return;
  const S = C.S, n = nearest(isFreeHider), heading = S.heading;
  const distEl = document.querySelector('[data-compass-dist]'), tip = document.querySelector('[data-compass-tip]');
  const ring = document.querySelector('[data-compass-ring]');
  if (ring) ring.style.transform = `rotate(${-(heading || 0)}deg)`;
  const live = document.querySelector('[data-act="compass-live"]');
  if (live && heading != null) live.remove();
  if (!S.loc) { distEl.textContent = '--'; tip.textContent = 'Your location is off. Turn it on so the arrow can point.'; return; }
  if (!n) { distEl.textContent = '--'; tip.textContent = 'No hider has a GPS signal right now.'; return; }
  if (n.d < 15) { el.style.transform = 'scale(0.6)'; distEl.textContent = 'VERY CLOSE'; tip.textContent = 'Under 15 m. Look around!'; return; }
  // take the short way around, so the arrow doesn't spin backwards when it passes north
  const want = n.bearing - (heading || 0), last = S.compassRot ?? want;
  S.compassRot = last + ((((want - last) % 360) + 540) % 360) - 180;
  el.style.transform = `rotate(${S.compassRot}deg)`;
  distEl.textContent = `~${Math.round(n.d)} M`;
  tip.textContent = `Hider is ${dirName(n.bearing)} of you. ${heading == null ? 'Your phone is not turning the arrow, so the top of the dial is north.' : 'Hold your phone flat and follow the arrow.'}`;
}
export const dirName = (b) => ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'][Math.round(b / 45) % 8];

// iPhones only allow the motion prompt straight from a tap, and ask again after every fresh open.
const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) {} return null; };
const motionNeedsAsk = () => typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function';
let headingOn = false;
function onHeading(ev) {
  const S = C.S, h = ev.webkitCompassHeading;
  if (typeof h === 'number') { if (h < 0) return; S.heading = h; }
  else if (ev.absolute && ev.alpha != null) S.heading = (360 - ev.alpha) % 360;
  else return;
  updateCompass();
}
function listenHeading() {
  if (headingOn) return;
  headingOn = true;
  window.addEventListener('deviceorientationabsolute', onHeading);
  window.addEventListener('deviceorientation', onHeading);
}
export const motionOK = () => !motionNeedsAsk() || store('mh-motion') === '1';
export async function startHeading() {
  if (headingOn) return true;
  if (!motionNeedsAsk()) { listenHeading(); return true; }
  try {
    const r = await DeviceOrientationEvent.requestPermission();
    store('mh-motion', r === 'granted' ? '1' : '0');
    if (r === 'granted') { listenHeading(); return true; }
  } catch (e) {}
  return false;
}
// allowed before? switch it back on with the first tap after opening the app
export function wakeHeading() { if (!headingOn && motionOK()) startHeading(); }
export const camOK = () => store('mh-cam') === '1';
export const setCam = (ok) => store('mh-cam', ok ? '1' : '0');
// new key on purpose: every iPhone saved a wrong "no" before v52
export const micOK = () => store('mh-mic2') === '1';
export const micFailed = () => store('mh-mic2') === '0';
export const setMic = (ok) => store('mh-mic2', ok ? '1' : '0');
// the sound test counts for the night (12 h), then you do it again
export const soundOK = () => Date.now() - +(store('mh-sound') || 0) < 12 * 3600000;
export const setSound = (ok) => store('mh-sound', ok ? String(Date.now()) : '0');

// ---------- sound ----------
function jingleSound() {
  const a = C.S.audio;
  if (navigator.vibrate) navigator.vibrate([300, 100, 300, 100, 600, 200, 300, 100, 300, 100, 600]);
  if (!a) return;
  const E5 = 659, G5 = 784, C5 = 523, D5 = 587;
  const song = [E5, E5, E5, 0, E5, E5, E5, 0, E5, G5, C5, D5, E5, 0, 0, 0];
  for (let rep = 0; rep < 2; rep++) song.forEach((f, i) => {
    if (!f) return;
    const o = a.createOscillator(), g = a.createGain();
    o.type = 'square'; o.frequency.value = f; o.connect(g); g.connect(a.destination);
    const t = a.currentTime + (rep * song.length + i) * 0.2;
    g.gain.setValueAtTime(0.35, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.18); o.start(t); o.stop(t + 0.19);
  });
}

// ---------- loop hooks: invisibility freeze + camping check ----------
let lastHold = 0;
export function perkLoop(st) {
  const S = C.S, room = S.room, now = C.now();
  if (!room || C.phase() !== 'seek' || !st) { S.campSince = null; S.campWarn = null; return; }
  // frozen (Snowed In / camping): if the phone walks away, that's cheating
  const fr = P.activeEffects(room, now).find(([, e]) => (e.type === 'snowed' || e.type === 'campfreeze') && e.by === S.pid);
  if (fr && S.loc && Date.now() - S.locT < 10000) {
    if (!S.frozenAt || S.frozenAt.k !== fr[0]) S.frozenAt = { k: fr[0], pos: { ...S.loc } };
    else if (distM(S.loc, S.frozenAt.pos) > Math.max(12, (S.loc.acc || 10) * 1.5)) {
      if (!(S.cheatUntil > now)) { S.cheatUntil = fr[1].until; if (navigator.vibrate) navigator.vibrate([500, 100, 500]); }
    }
  }
  if (!fr) S.frozenAt = null;
  // invisibility: freeze at 1 s while a seeker is within 15 m
  const inv = P.activeEffects(room, now, 'invis').find(([, e]) => e.by === S.pid);
  if (inv && Date.now() - lastHold > 900) {
    const left = inv[1].until - now, n = nearest(isSeeker);
    if (left <= 1300 && n && n.d < 15) { lastHold = Date.now(); P.holdInvis(S.db, S.code, inv[0]).catch(() => {}); }
  }
  // out of zone (free hiders, seeking): tell seekers now, show them the spot after 30 s, again every 30 s
  if (C.phase() === 'seek' && st.role === 'hider' && st.status === 'free' && S.loc && Date.now() - S.locT < 60000 && S.zone === 'out') {
    if (!S.outSince) { S.outSince = Date.now(); S.outPing = 0; P.leftZone(S.db, S.code, S.pid).catch(() => {}); if (navigator.vibrate) navigator.vibrate([300, 100, 300]); }
    else if (Date.now() - S.outSince >= P.OUT_GRACE && Date.now() - (S.outPing || 0) >= P.OUT_GRACE) { S.outPing = Date.now(); P.outZonePing(S.db, S.code, S.pid).catch(() => {}); }
  } else if (S.zone !== 'out' || st.status !== 'free') { S.outSince = null; S.outPing = 0; }
  // camping: seeker in the yellow jail area for 1:30 straight gets a 1:30 warning to leave.
  // Still there when it runs out = everyone in jail goes free + the camper is frozen. Leaving (or an empty jail) resets the timer.
  const lock = P.jailLock(room, now);
  const jail = room.jail || JOINVILLE.jail;
  const held = Object.values(room.state || {}).some((x) => x.status === 'jail'); // empty jail = nothing to camp
  const inside = held && st.status === 'seeker' && S.loc && Date.now() - S.locT < 60000 && inCampArea(S.loc, jail, S.loc.acc) && !(lock && lock.by === S.pid);
  if (inside && !P.isFrozen(room, S.pid, now)) {
    if (!S.campSince) S.campSince = Date.now();
    const warnAt = S.campSince + P.campSec(room) * 1000, endAt = warnAt + P.campWarnSec(room) * 1000;
    if (Date.now() >= warnAt && !S.campWarn) { S.campWarn = { at: warnAt, end: endAt, k: 'cw' + S.campSince }; C.beep(3, 700); if (navigator.vibrate) navigator.vibrate([400, 150, 400]); }
    if (S.campWarn && Date.now() >= S.campWarn.end && !S.campBusted) {
      S.campBusted = true; S.campWarn = null; S.campSince = null;
      P.campingRelease(S.db, S.code, S.pid).catch(() => {}).finally(() => { S.campBusted = false; });
    }
  } else if (!inside) { S.campSince = null; S.campWarn = null; }
}

// ---------- camera layer: selfie face check + spin reel ----------
let detectorP = null;
function loadDetector() {
  if (!detectorP) detectorP = (async () => {
    const V = '0.10.14';
    const m = await import(`https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${V}/vision_bundle.mjs`);
    const fs = await m.FilesetResolver.forVisionTasks(`https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${V}/wasm`);
    return m.FaceDetector.createFromOptions(fs, {
      baseOptions: { modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite' },
      runningMode: 'IMAGE', minDetectionConfidence: 0.5,
    });
  })();
  return detectorP;
}
export const faceDetector = () => loadDetector();
export function preloadDetector() { loadDetector().catch(() => {}); }

function shrink(src, max, q) {
  try {
    const k = Math.min(1, max / Math.max(src.width, src.height));
    const c = document.createElement('canvas');
    c.width = Math.round(src.width * k); c.height = Math.round(src.height * k);
    c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', q);
  } catch (e) { return null; }
}

// accepted selfies go to the party album (photos/<room>), kept apart from the live room data
export async function savePhoto(kind, photo, extra = {}) {
  const S = C.S;
  if (!photo || !S.code) return null;
  try {
    return await S.db.push(`photos/${S.code}`, { by: S.pid, name: C.nameOf(S.pid), kind, t: C.now(), round: S.room?.round?.n || 0, img: photo, ...extra });
  } catch (e) { return null; }
}

// Screens that belong to a round (face slide, game selfies, the spinner, the clone map).
// They close by themselves when the round ends or you get caught, so they can't sit on top of what you need to see.
let roundLayer = null;
export const setRoundLayer = (f) => { roundLayer = f; };
export function closeRoundLayer() { const f = roundLayer; roundLayer = null; if (f && !$layer().hidden) f(); }

// step 1 of every game selfie: the face you have to make
export function askFace(label, go) {
  const L = $layer(), f = nextFace(C.S.code);
  L.hidden = false; L.classList.remove('ringlight');
  L.innerHTML = `<div class="card" style="text-align:center;border-color:var(--gold)"><p class="label gold">${label}</p>
    <p class="face-emo">${f.e}</p><p class="big face-txt">${C.esc(f.t)}</p>
    <button class="btn" data-face="go">OPEN THE CAMERA</button><button class="link" data-face="cancel">Cancel</button></div>`;
  roundLayer = () => { L.onclick = null; L.hidden = true; L.innerHTML = ''; };
  L.onclick = (ev) => {
    const b = ev.target.closest('[data-face]'); if (!b) return;
    L.onclick = null; roundLayer = null;
    if (b.dataset.face === 'go') go(f); else { L.hidden = true; L.innerHTML = ''; }
  };
}

export function openSelfie({ need, title, sub, onOk, allowUpload, face }) {
  const L = $layer();
  const S = C.S;
  if (S.seen.flash === undefined) S.seen.flash = true;
  L.hidden = false;
  L.innerHTML = `<div class="card selfie" style="text-align:center"><p class="label cyan">${title}</p>${face ? `<p class="facebar">${face.e} ${C.esc(face.t)}</p>` : `<p class="soft">${sub}</p>`}
    <video playsinline muted autoplay style="width:100%;border-radius:10px;border:3px solid var(--line);transform:scaleX(-1);background:#000;aspect-ratio:3/4;object-fit:cover"></video>
    <canvas hidden></canvas><p class="label gold" data-selfie-msg>STARTING CAMERA...</p>
    <div class="snap-row"><button class="btn" data-sel="snap" disabled>SNAP</button><button class="btn ghost" data-sel="force" disabled>PHOTO NOT WORKING? TAKE IT ANYWAY</button></div>
    <div class="row"><button class="link" style="flex:1" data-sel="flash"></button><button class="link" style="flex:1" data-sel="cancel">Cancel</button></div></div>
    <div data-whiteout hidden style="position:fixed;inset:0;background:#fff;z-index:40"></div>`;
  const video = L.querySelector('video'), canvas = L.querySelector('canvas'), msg = L.querySelector('[data-selfie-msg]'), snap = L.querySelector('[data-sel="snap"]'), force = L.querySelector('[data-sel="force"]');
  const whiteout = L.querySelector('[data-whiteout]'), flashBtn = L.querySelector('[data-sel="flash"]');
  const paintFlash = () => {
    L.classList.toggle('ringlight', !!S.seen.flash);
    flashBtn.textContent = S.seen.flash ? 'Flash: ON' : 'Flash: OFF';
  };
  paintFlash();
  let stream = null, detector = null, detectorFailed = false;
  let shut = false;
  const close = () => { shut = true; roundLayer = null; stream?.getTracks().forEach((t) => t.stop()); L.onclick = null; L.hidden = true; L.innerHTML = ''; L.classList.remove('ringlight'); };
  roundLayer = face ? close : null; // profile pics aren't part of a round
  const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error('slow')), 9000));
  Promise.race([loadDetector(), timeout]).then((d) => { detector = d; }).catch(() => { detectorFailed = true; });
  navigator.mediaDevices?.getUserMedia({ video: { facingMode: 'user', width: { ideal: 720 } }, audio: false })
    .then((s) => { stream = s; if (shut) { s.getTracks().forEach((t) => t.stop()); return; } video.srcObject = s; snap.disabled = false; force.disabled = false; setCam(true); msg.textContent = (need > 1 ? `GET ${need} FACES IN THE SHOT` : 'SHOW YOUR FACE') + (S.seen.flash ? ' · TURN YOUR BRIGHTNESS UP' : ''); })
    .catch((e) => { if (e?.name === 'NotAllowedError') setCam(false); msg.textContent = 'CAMERA BLOCKED. ALLOW CAMERA FOR THIS SITE IN SETTINGS.'; });
  const fileIn = L.querySelector('[data-sel-file]');
  if (fileIn) fileIn.onchange = () => {
    const f = fileIn.files && fileIn.files[0]; if (!f) return;
    const im = new Image();
    im.onload = async () => {
      const k = Math.min(1, 1280 / Math.max(im.width, im.height));
      canvas.width = Math.round(im.width * k); canvas.height = Math.round(im.height * k);
      canvas.getContext('2d').drawImage(im, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(im.src);
      if (!detector && !detectorFailed) { try { detector = await Promise.race([loadDetector(), new Promise((_, r) => setTimeout(r, 6000))]); } catch (e) { detectorFailed = true; } }
      let faces = need;
      if (detector) { try { faces = detector.detect(canvas).detections.length; } catch (e) { faces = need; } }
      if (faces >= need) { const photo = shrink(canvas, 640, 0.7); canvas.width = 1; close(); onOk(faces, photo); }
      else msg.textContent = `NO FACE FOUND IN THAT PHOTO. TRY ANOTHER`;
    };
    im.src = URL.createObjectURL(f);
  };
  L.onclick = async (ev) => {
    const b = ev.target.closest('[data-sel]'); if (!b) return;
    if (b.dataset.sel === 'cancel') return close();
    if (b.dataset.sel === 'flash') { S.seen.flash = !S.seen.flash; localStorage.setItem('mh-seen', JSON.stringify(S.seen)); paintFlash(); return; }
    if (b.dataset.sel === 'snap' || b.dataset.sel === 'force') {
      const skip = b.dataset.sel === 'force'; // no face check, just take it
      if (!video.videoWidth) { msg.textContent = 'CAMERA IS STILL STARTING. TRY AGAIN'; return; }
      if (S.seen.flash) {
        // front flash: full white screen lights the faces, wait for the camera to adjust, then grab the frame
        whiteout.hidden = false;
        await new Promise((r) => setTimeout(r, 450));
        if (shut) return;
      }
      canvas.width = video.videoWidth; canvas.height = video.videoHeight;
      canvas.getContext('2d').drawImage(video, 0, 0);
      whiteout.hidden = true;
      if (skip) { const photo = shrink(canvas, 640, 0.6); canvas.width = 1; close(); onOk(need, photo); return; }
      if (!detector && !detectorFailed) { msg.textContent = 'LOADING FACE CHECK... TAP SNAP AGAIN'; return; }
      let faces = need;
      if (detector) { try { faces = detector.detect(canvas).detections.length; } catch (e) { faces = need; } }
      if (faces >= need) {
        const photo = shrink(canvas, 640, 0.6);
        canvas.width = 1; close(); onOk(faces, photo);
      } else { msg.textContent = `FOUND ${faces} FACE${faces === 1 ? '' : 'S'}, NEED ${need}. TRY AGAIN, OR TAP TAKE IT ANYWAY`; canvas.width = 1; }
    }
  };
}

// beta: keeps the re-roll button inside the open spinner live, so it turns back on when its minute is up
export function tickReel() {
  const el = document.querySelector('#layer [data-again]:not([hidden])');
  if (!el || !C.beta?.()) return;
  const h = C.beta().rerollBtn();
  if (el.__h !== h) { el.__h = h; el.innerHTML = h; }
}
export function showReel(role, perk) {
  const L = $layer();
  const wheel = role === 'seeker' ? P.SEEKER_WHEEL : P.HIDER_WHEEL;
  const names = wheel.map(([k]) => P.PERK[k].name);
  L.hidden = false;
  L.innerHTML = `<div class="card" style="text-align:center"><p class="label cyan">SELFIE ACCEPTED</p><p class="big" style="color:var(--gold)">PERK SPIN</p>
    <div style="height:76px;background:var(--gold);color:var(--bg);border:3px solid #000;border-radius:10px;box-shadow:0 0 0 4px var(--coral);display:flex;align-items:center;justify-content:center"><span data-reel style="font-family:var(--hd);font-size:30px">...</span></div>
    <div data-result hidden class="card dash"><p class="label cyan">YOU GOT</p><p style="margin:0;font-family:var(--hd);font-size:22px">${P.PERK[perk].name}</p><p class="soft">${P.PERK[perk].desc}</p></div>
    <button class="btn" data-sel="ok" hidden>${perk === 'nothing' || perk === 'snowed' || perk === 'exposed' ? 'OK' : 'KEEP IT'}</button>
    <div data-again hidden style="display:contents"></div></div>`;
  roundLayer = () => { L.onclick = null; L.hidden = true; L.innerHTML = ''; };
  const reel = L.querySelector('[data-reel]');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let i = 0, ticks = reduce ? 0 : 16;
  const step = () => {
    if (!reel.isConnected) return; // screen was closed mid-spin
    if (ticks-- > 0) { reel.textContent = names[i++ % names.length]; C.beep(1, 400 + (i % 4) * 80); setTimeout(step, 70 + (16 - ticks) * 12); return; }
    reel.textContent = P.PERK[perk].name;
    L.querySelector('[data-result]').hidden = false; L.querySelector('[data-sel="ok"]').hidden = false;
    // don't like it? re-roll with a confession video
    if (C.beta?.()) setTimeout(() => { const el = L.querySelector('[data-again]'); if (el) { el.innerHTML = C.beta().rerollBtn(); el.hidden = false; } }, 350);
    C.beep(perk === 'nothing' || perk === 'snowed' || perk === 'exposed' ? 1 : 3, perk === 'snowed' || perk === 'exposed' ? 220 : 990);
  };
  step();
  L.onclick = (ev) => { if (ev.target.closest('[data-sel="ok"], [data-act="reroll"]')) { roundLayer = null; L.onclick = null; L.hidden = true; L.innerHTML = ''; } };
}

// ---------- taps ----------
export async function perkAction(act, el) {
  const S = C.S, db = S.db, code = S.code, st = C.myState();
  switch (act) {
    case 'spin': {
      const seeker = st.role === 'seeker';
      askFace('MAKE THIS FACE', (face) => openSelfie({
        need: 1, face,
        title: seeker ? 'SEEKER SELFIE' : 'HIDER SELFIE',
        sub: 'Just your face. Saved to the party album.',
        onOk: async (faces, photo) => {
          const r = await P.spin(db, code, S.pid);
          if (r.ok) { showReel(st.role, r.perk); savePhoto(seeker ? 'squad' : 'hider', photo, { perk: r.perk, face: face.t, emo: face.e }); }
          else C.toast(r.reason === 'cooldown' ? 'Spin is cooling down' : r.reason);
        },
      }));
      return true;
    }
    case 'perk-use': {
      const held = S.room.perks?.[S.pid]?.held;
      if (held === 'compass' || held === 'lastseen') { S.compassRot = null; startHeading(); }
      if (held === 'clone') { openClonePlacer(null); return true; }
      const r = await P.usePerk(db, code, S.pid);
      if (!r.ok) C.toast(r.reason); else if (r.note) C.toast(r.note);
      return true;
    }
    case 'clone-open': { openClonePlacer(el.dataset.key); return true; }
    case 'ghost': { const ok = await P.ghostDodge(db, code, S.pid, el.dataset.key); C.toast(ok ? 'Ghost Mode! You stayed hidden' : 'Too late!'); return true; }
    case 'compass-hide': S.hideCompass = C.now(); return true;
    case 'compass-live': { const ok = await startHeading(); C.toast(ok ? 'Compass on. Hold your phone flat' : 'Motion is blocked. Close the app fully, reopen it, then tap Allow'); S.modalKey = ''; return true; }
    case 'poke-ok':
      S.dismissed = { ...(S.dismissed || {}), [el.dataset.key]: 1 };
      if (el.dataset.ack) await P.pokeAck(db, code, el.dataset.key);
      return true;
    case 'invis-caught': {
      const seekers = Object.entries(S.room.state).filter(([, v]) => v.status === 'seeker').map(([p]) => [p, C.nameOf(p)]);
      C.chooser('WHO CAUGHT YOU?', 'HONOR SYSTEM', seekers, 'invis-caught-pick');
      return true;
    }
    case 'invis-caught-pick': {
      C.closeModal();
      const inv = P.activeEffects(S.room, C.now(), 'invis').find(([, e]) => e.by === S.pid);
      if (inv) await P.endInvis(db, code, inv[0]);
      const r = await C.E.tagHider(db, code, el.dataset.pid, S.pid);
      if (r.ok) await C.E.answerCatch(db, code, S.pid, true);
      return true;
    }
    case 'recruit-start': { const r = await P.startRecruit(db, code, S.pid); C.toast(r.ok ? 'Jail locked for 1 minute. Get the selfie!' : r.reason); return true; }
    case 'recruit-cancel': await P.cancelRecruit(db, code, S.pid); return true;
    case 'recruit-selfie':
      askFace('EVERYBODY MAKE THIS FACE', (face) => openSelfie({
        need: 2, face, title: 'RECRUIT SELFIE', sub: 'You with the prisoner(s) who want to join the seekers. Everyone in it must agree. Saved to the party album.',
        onOk: (faces, photo) => {
          savePhoto('recruit', photo, { face: face.t, emo: face.e });
          const jailed = Object.entries(S.room.state).filter(([, v]) => v.status === 'jail').map(([p]) => p);
          S.recruitPick = new Set();
          C.openModal('recruit' + Date.now(), recruitHtml(jailed));
        },
      }));
      return true;
    case 'recruit-toggle': {
      const p = el.dataset.pid; S.recruitPick.has(p) ? S.recruitPick.delete(p) : S.recruitPick.add(p);
      el.classList.toggle('on'); return true;
    }
    case 'recruit-go': {
      C.closeModal();
      const r = await P.recruit(db, code, S.pid, [...(S.recruitPick || [])]);
      C.toast(r.ok ? `${r.count} new seeker${r.count > 1 ? 's' : ''}!` : r.reason);
      return true;
    }
    case 'camp-ok': S.campWarn = null; S.campSince = Date.now(); C.toast("Okay. The 1:30 starts over"); return true;
    case 'camp-red': S.campWarn = null; S.campSince = null; await P.campingRelease(db, code, S.pid, true); return true;
  }
  return false;
}

function recruitHtml(jailed) {
  return `<div class="card"><p class="label cyan">WHO WAS IN THE SELFIE?</p><h2>NEW SEEKERS</h2>
    <div class="list">${jailed.map((p) => `<button class="chip" data-act="recruit-toggle" data-pid="${p}">${C.esc(C.nameOf(p))}</button>`).join('') || '<p class="muted">Nobody is in jail anymore.</p>'}</div>
    <button class="btn" data-act="recruit-go">RECRUIT THEM</button><button class="link" data-act="close">Cancel</button></div>`;
}
