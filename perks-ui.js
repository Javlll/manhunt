// Perk screens: selfie face check, spin reel, radar, compass, effect banners/popups,
// recruiting and the camping check. Plugged into app.js through the ctx object.
import * as P from './perks.js?v=12';
import { distM, bearingDeg, centroid, nearJail, JOINVILLE } from './geo.js?v=12';
import * as FX from './fx.js?v=12';

let C; // ctx from app.js: { S, E, esc, nameOf, now, render, openModal, closeModal, toast, beep, phase, myState, me }
export function initPerksUI(ctx) { C = ctx; }

const $layer = () => document.getElementById('layer');
const fresh = (l) => l && C.now() - l.t < 60000;

// ---------- zone with Gas / Hot Feet ----------
// gas closes in slowly: full size down to 75% over the first 45 seconds
export function gasScale(e, now) { return 1 - 0.25 * Math.min(1, Math.max(0, (now - e.t) / 45000)); }
function scalePoly(poly, f) {
  const c = centroid(poly);
  return poly.map((p) => ({ lat: c.lat + (p.lat - c.lat) * f, lng: c.lng + (p.lng - c.lng) * f }));
}
export function myZone() {
  const S = C.S, room = S.room, now = C.now();
  const base = room?.zone || JOINVILLE.zone;
  if (!room || !['hide', 'seek'].includes(C.phase())) return base;
  const gas = P.activeEffects(room, now, 'gas')[0];
  if (gas) return scalePoly(base, gasScale(gas[1], now));
  const hf = P.activeEffects(room, now, 'hotfeet').find(([, e]) => e.by === S.pid);
  if (hf) {
    const e = hf[1], big = e.t + 60000;
    const f = now < big ? 1.5 : 1.5 - 0.5 * Math.min(1, (now - big) / (e.until - big));
    return scalePoly(base, f);
  }
  return base;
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
       ${held === 'ghost' ? '<span class="tag">READY</span>' : '<button class="btn cyan sm" style="width:auto" data-act="perk-use">USE</button>'}</div>`
    : `<p class="label cyan">NO PERK HELD</p>`;
  const spinLabel = st.role === 'seeker' ? 'SQUAD SELFIE · SPIN' : 'SELFIE · SPIN';
  let spinBtn;
  if (!block) spinBtn = `<button class="btn" data-act="spin">${spinLabel}</button>`;
  else if (block === 'cooldown') spinBtn = `<button class="btn ghost sm" disabled>NEXT SPIN IN <span data-clock="until:${p.nextSpinAt}"></span></button>`;
  else spinBtn = `<button class="btn ghost sm" disabled>${esc(block.toUpperCase())}</button>`;
  return out + `<div class="card dash">${heldHtml}${spinBtn}</div>`;
}

// ---------- banners from live effects ----------
export function effectBanners(st) {
  const S = C.S, room = S.room, now = C.now(), out = [];
  const me = S.pid;
  const until = (t) => `<span data-clock="until:${t}"></span>`;
  const lock = P.jailLock(room, now);
  if (lock && lock.by !== me) out.push(`<div class="banner cyan">Jail is guarded: recruiting in progress ${until(lock.until)}</div>`);
  for (const [k, e] of P.activeEffects(room, now)) {
    if (S.minimized?.[k]) {
      if (e.type === 'radar' && st.status === 'free' && now >= e.revealAt && !e.ghosted?.[me]) out.push(revealedMini(k, e, "YOU'VE BEEN REVEALED"));
      if (e.type === 'exposed' && e.by === me) out.push(revealedMini(k, e, 'YOU GOT EXPOSED'));
      if (e.type === 'radar' && e.by === me && now >= e.revealAt) out.push(`<div class="minimap">${radarHtml('RADAR: ALL HIDERS', dots((s2, pid) => s2.status === 'free' && !e.ghosted?.[pid]), 'var(--mint)', e.until)}</div>`);
      if (e.type === 'sight' && e.by === me) out.push(`<div class="minimap">${radarHtml('SEEKER SIGHT', dots(isSeeker), 'var(--coral)', e.until)}</div>`);
      if (e.type === 'exposed' && st.role === 'seeker') out.push(`<div class="minimap">${radarHtml('A HIDER GOT EXPOSED', dots((s2, pid) => pid === e.by), 'var(--mint)', e.until)}</div>`);
    }
    switch (e.type) {
      case 'jammer': if (st.role === 'hider') out.push(`<div class="banner red">PERKS JAMMED ${until(e.until)}</div>`); break;
      case 'gas': out.push(FX.gasMapHtml(room.zone || JOINVILLE.zone, e.until, (now - e.t) / 1000)); break;
      case 'snowed': if (e.by !== me && st.role === 'hider') out.push(`<div class="banner cyan">A seeker is Snowed In! ${until(e.until)}</div>`); break;
      case 'campfreeze':
        if (e.by !== me && st.status === 'free' && (st.freeSince || 0) >= e.t - 1000) out.push(`<div class="banner gold pulse">YOU'RE FREE! RUN! ${until(e.until)}</div>`);
        else if (e.by !== me && st.role === 'seeker') out.push(`<div class="banner cyan">A seeker camped the jail and is frozen</div>`);
        break;
      case 'jingle': if (e.target !== me && st.role === 'seeker') out.push(`<div class="banner gold">JINGLE BELLS! Listen for HO HO HO</div>`); break;
      case 'radar':
        if (st.role === 'seeker' && now >= e.revealAt && e.ghosted && Object.keys(e.ghosted).length) out.push(`<div class="banner cyan">Someone used Ghost Mode</div>`);
        if (st.role === 'hider' && now < e.revealAt && !(room.perks?.[me]?.held === 'ghost')) out.push(`<div class="banner red">A seeker is scanning with Radar!</div>`);
        break;
      case 'invis':
        if (e.by === me) out.push(`<div class="card" style="border-color:var(--cyan);text-align:center;gap:8px"><p class="label cyan">${e.frozenAt ? 'FROZEN: A SEEKER IS CLOSE' : 'INVISIBLE'}</p>
          <p class="timer" style="font-size:40px" data-clock="until:${e.until}">0:20</p><button class="btn coral sm" data-act="invis-caught">SEEKER CAUGHT ME</button></div>`);
        break;
      case 'hotfeet':
        if (e.by === me) out.push(now < e.t + 60000 ? `<div class="banner gold">HOT FEET: BIGGER ZONE ${until(e.t + 60000)}</div>` : `<div class="banner red pulse">ZONE CLOSING BACK ${until(e.until)}</div>`);
        break;
      case 'closest':
        if (e.by === me) { const n = nearest(isSeeker); out.push(`<div class="banner cyan">Closest seeker: ${n ? '~' + Math.round(n.d) + ' m' : 'no signal'}</div>`); }
        break;
      case 'hotcold':
        if (e.by === me) {
          const n = nearest(isFreeHider);
          const lab = !n ? 'NO SIGNAL' : n.d < 15 ? 'BURNING!!' : n.d < 35 ? 'HOT' : n.d < 70 ? 'WARM' : n.d < 120 ? 'COOL' : 'COLD';
          out.push(`<div class="banner ${n && n.d < 35 ? 'red' : 'cyan'}" style="justify-content:space-between"><span style="font-family:var(--hd);font-size:22px">${lab}</span>${until(e.until)}</div>`);
        }
        break;
    }
  }
  return out.join('');
}

// ---------- popups driven by effects (radar, compass, jingle, frozen, ghost prompt, camping) ----------
export function effectModal(st) {
  const S = C.S, room = S.room, now = C.now(), me = S.pid;
  if (!room || !['hide', 'seek'].includes(C.phase())) return null;
  const effs = P.activeEffects(room, now);
  // Ghost Mode prompt
  if (room.perks?.[me]?.held === 'ghost' && st.status === 'free') {
    const r = effs.find(([, e]) => e.type === 'radar' && now < e.revealAt);
    if (r) return { key: 'ghost' + r[0], html: `<div class="card" style="text-align:center;border-color:var(--coral)"><p class="label coral">RADAR SCAN INCOMING</p>
      <p class="big" style="font-size:26px">A SEEKER IS SCANNING FOR YOUR LOCATION!</p><p class="count" data-clock="until:${r[1].revealAt}">5</p>
      <button class="btn coral" data-act="ghost" data-key="${r[0]}">USE GHOST MODE</button></div>` };
  }
  const ordered = [...effs.filter(([, e]) => ['jingle', 'snowed', 'campfreeze'].includes(e.type)), ...effs.filter(([, e]) => !['jingle', 'snowed', 'campfreeze'].includes(e.type))];
  const nm = (p) => C.esc(C.nameOf(p));
  for (const [k, e] of ordered) {
    if (e.type === 'poke' && e.by === me && e.ack && !S.dismissed?.['ack' + k]) return { key: 'pokeack' + k, onShow: () => FX.play('ding'),
      html: `<div class="card" style="text-align:center;border-color:var(--cyan)"><p class="label cyan">POKE UPDATE</p><p class="big" style="font-size:28px">A SEEKER MIGHT BE ON THE WAY...</p>
        <p class="soft">We're not sure. Look alive.</p><button class="btn cyan" data-act="poke-ok" data-key="ack${k}">GOT IT</button></div>` };
    if ((e.type === 'snowed' || e.type === 'campfreeze') && e.by === me && S.cheatUntil > now) return { key: 'cheat' + k, cls: 'red', onShow: () => FX.play('alarm'),
      html: `<div class="card redcard" style="text-align:center"><p class="label">MOVEMENT DETECTED</p><p class="big" style="font-size:44px">CHEATER!</p>
        <p class="soft">Your phone moved while you're frozen. STAY STILL.</p><p class="timer" data-clock="until:${e.until}">0:15</p></div>` };
    if (e.type === 'campfreeze' && e.shame && e.by !== me && !S.dismissed?.['shame' + k]) return { key: 'shame' + k, cls: 'red', onShow: () => FX.play('alarm'),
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
      const pts = dots((st2, pid) => st2.status === 'free' && !e.ghosted?.[pid]);
      return { key: 'radar' + k + pts.sig, min: k, html: radarHtml('RADAR: ALL HIDERS', pts, 'var(--mint)', e.until, true) };
    }
    if (e.type === 'sight' && e.by === me) { const pts = dots(isSeeker); return { key: 'sight' + k + pts.sig, min: k, html: radarHtml('SEEKER SIGHT', pts, 'var(--coral)', e.until, true) }; }
    if (e.type === 'exposed' && st.role === 'seeker') { const pts = dots((s2, pid) => pid === e.by); return { key: 'exp' + k + pts.sig, min: k, html: radarHtml('A HIDER GOT EXPOSED', pts, 'var(--mint)', e.until, true) }; }
    if (e.type === 'compass' && e.by === me && !(S.hideCompass && S.hideCompass > e.t)) return { key: 'compass' + k, html: compassHtml(e) };
  }
  if (S.campAsk) return { key: 'camp', html: `<div class="card" style="text-align:center;border-color:var(--gold)"><p class="label gold">JAIL CHECK</p>
    <p class="big" style="font-size:26px">SEEKER, DON'T CAMP THE JAIL</p>
    <button class="btn mint" data-act="camp-ok">ALL GOOD, I'M NOT CAMPING</button><button class="btn coral" data-act="camp-red">NAH, I'M DOING MY OWN THING</button></div>` };
  return null;
}

function revealed(k, e, title, sub) {
  const S = C.S;
  S.catFor = S.catFor || {};
  if (S.catFor[k] == null) { S.catFor[k] = (S.seen.catN || 0) % 3; S.seen.catN = (S.seen.catN || 0) + 1; try { localStorage.setItem('mh-seen', JSON.stringify(S.seen)); } catch (x) {} }
  return { key: 'revealed' + k, cls: 'red', min: k, onShow: () => FX.play('reveal'),
    html: `<div class="card redcard" style="text-align:center"><p class="label">ALERT</p><p class="big" style="font-size:36px">${title}</p>
      <div style="align-self:center">${FX.catSvg(S.catFor[k], 190)}</div><p class="label">${FX.CATS[S.catFor[k]].name} IS DISAPPOINTED IN YOU</p>
      <p class="soft">${sub}</p><p class="timer" style="font-size:36px" data-clock="until:${e.until}"></p><p class="label">TAP ANYWHERE TO SHRINK</p></div>` };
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

function radarHtml(title, pts, color, until, canShrink) {
  const S = C.S, R = 120, max = 200;
  const center = S.loc || centroid(S.room.zone || JOINVILLE.zone);
  const items = pts.list.map((d) => {
    const dist = distM(center, d.l), b = (bearingDeg(center, d.l) * Math.PI) / 180;
    const r = Math.min(R - 8, (dist / max) * R);
    const x = R + r * Math.sin(b), y = R - r * Math.cos(b);
    return `<g><rect x="${x - 6}" y="${y - 6}" width="12" height="12" fill="${color}" stroke="#000" stroke-width="2"></rect>
      <text x="${x > R ? x - 9 : x + 9}" y="${y + 4}" text-anchor="${x > R ? 'end' : 'start'}" fill="#F4F1FF" font-size="11" font-family="Rubik,sans-serif" font-weight="700">${C.esc(d.name)} · ${Math.round(dist)}m</text></g>`;
  }).join('');
  return `<div class="card" style="text-align:center"><p class="label cyan">${title}</p>
    <svg viewBox="0 0 ${2 * R} ${2 * R}" width="100%" style="max-width:300px;align-self:center" role="img" aria-label="${pts.list.length} players shown around you">
      <circle cx="${R}" cy="${R}" r="${R - 2}" fill="#15112D" stroke="#3A3270" stroke-width="3"></circle>
      <circle cx="${R}" cy="${R}" r="${R / 2}" fill="none" stroke="#3A3270" stroke-dasharray="4 4"></circle>
      <text x="${R}" y="16" text-anchor="middle" fill="#A9A3CC" font-size="11" font-family="monospace">N</text>
      <rect x="${R - 7}" y="${R - 7}" width="14" height="14" fill="#FFD23F" stroke="#000" stroke-width="2"></rect>${items}</svg>
    <p class="muted">${pts.list.length ? 'You are the gold square. North is up. Rings: 100 m, 200 m.' : 'Nobody has a GPS signal right now.'}</p>
    <p class="count" style="font-size:24px" data-clock="until:${until}"></p>${canShrink ? '<p class="label">TAP ANYWHERE TO SHRINK</p>' : ''}</div>`;
}

function compassHtml(e) {
  return `<div class="card" style="text-align:center"><p class="label cyan">PERK ACTIVE</p><p class="big" style="color:var(--gold)">COMPASS</p>
    <div style="width:240px;height:240px;align-self:center;border-radius:50%;background:#1B1638;border:4px solid #3A3270;box-shadow:6px 6px 0 #000;position:relative;display:flex;align-items:center;justify-content:center">
      <svg data-compass width="170" height="170" viewBox="0 0 100 100" role="img" aria-label="Arrow to the closest hider" style="transition:transform .3s"><path d="M50 8 L66 52 L54 48 L54 82 L46 82 L46 48 L34 52 Z" fill="#FFD23F" stroke="#000" stroke-width="3" stroke-linejoin="round"></path></svg>
      <span style="position:absolute;width:16px;height:16px;background:#FF6B6B;border:3px solid #000;border-radius:4px"></span></div>
    <div class="grid2"><div class="stat"><span class="label">CLOSEST HIDER</span><b style="color:var(--mint)" data-compass-dist>--</b></div>
      <div class="stat"><span class="label">PERK ENDS IN</span><b style="color:var(--gold);font-family:var(--px);font-size:22px" data-clock="until:${e.until}"></b></div></div>
    <p class="muted" data-compass-tip>Hold your phone flat.</p>
    ${C.S.heading == null ? '<button class="btn cyan sm" data-act="compass-live">TURN ON LIVE COMPASS</button>' : ''}<button class="link" data-act="compass-hide">Hide</button></div>`;
}

export function updateCompass() {
  const el = document.querySelector('[data-compass]');
  if (!el) return;
  const n = nearest(isFreeHider), S = C.S;
  const distEl = document.querySelector('[data-compass-dist]'), tip = document.querySelector('[data-compass-tip]');
  if (!n) { distEl.textContent = '--'; tip.textContent = 'No hider has a GPS signal right now.'; return; }
  if (n.d < 15) { el.style.transform = 'scale(0.6)'; distEl.textContent = 'VERY CLOSE'; tip.textContent = 'Under 15 m. Look around!'; return; }
  const heading = S.heading;
  const rot = heading == null ? n.bearing : n.bearing - heading;
  el.style.transform = `rotate(${rot}deg)`;
  distEl.textContent = `~${Math.round(n.d)} M`;
  tip.textContent = heading == null ? `Arrow is from north (turn on motion for a live compass). Hider is ${dirName(n.bearing)}.` : 'Hold your phone flat.';
}
const dirName = (b) => ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'][Math.round(b / 45) % 8];

export function startHeading() {
  const S = C.S;
  const on = (ev) => {
    if (ev.webkitCompassHeading != null) S.heading = ev.webkitCompassHeading;
    else if (ev.absolute && ev.alpha != null) S.heading = 360 - ev.alpha;
    updateCompass();
  };
  try {
    if (typeof DeviceOrientationEvent !== 'undefined' && DeviceOrientationEvent.requestPermission) {
      DeviceOrientationEvent.requestPermission().then((r) => { if (r === 'granted') window.addEventListener('deviceorientation', on); }).catch(() => {});
    } else {
      window.addEventListener('deviceorientationabsolute', on);
      window.addEventListener('deviceorientation', on);
    }
  } catch (e) {}
}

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
  if (!room || C.phase() !== 'seek' || !st) { S.campSince = null; return; }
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
  // camping: seeker inside the jail zone for 60 s straight
  const lock = P.jailLock(room, now);
  const jail = room.jail || JOINVILLE.jail;
  if (st.status === 'seeker' && S.loc && Date.now() - S.locT < 15000 && nearJail(S.loc, jail, S.loc.acc) && !(lock && lock.by === S.pid) && !P.isFrozen(room, S.pid, now)) {
    if (!S.campSince) S.campSince = Date.now();
    if (Date.now() - S.campSince > P.CAMP_SEC * 1000 && !S.campAsk) { S.campAsk = true; C.beep(2, 700); }
  } else if (!S.campAsk) S.campSince = null;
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
  if (!photo || !S.code) return;
  try {
    await S.db.push(`photos/${S.code}`, { by: S.pid, name: C.nameOf(S.pid), kind, t: C.now(), round: S.room?.round?.n || 0, img: photo, ...extra });
  } catch (e) {}
}

export function openSelfie({ need, title, sub, onOk, allowUpload }) {
  const L = $layer();
  const S = C.S;
  if (S.seen.flash === undefined) S.seen.flash = true;
  L.hidden = false;
  L.innerHTML = `<div class="card selfie" style="text-align:center"><p class="label cyan">${title}</p><p class="soft">${sub}</p>
    <video playsinline muted autoplay style="width:100%;border-radius:10px;border:3px solid var(--line);transform:scaleX(-1);background:#000;aspect-ratio:3/4;object-fit:cover"></video>
    <canvas hidden></canvas><p class="label gold" data-selfie-msg>STARTING CAMERA...</p>
    <button class="btn" data-sel="snap" disabled>SNAP</button>
    ${allowUpload ? '<label class="btn ghost sm" style="display:flex;align-items:center;justify-content:center;cursor:pointer">CHOOSE FROM PHOTOS<input type="file" accept="image/*" data-sel-file hidden></label>' : ''}
    <div class="row"><button class="link" style="flex:1" data-sel="flash"></button><button class="link" style="flex:1" data-sel="cancel">Cancel</button></div></div>
    <div data-whiteout hidden style="position:fixed;inset:0;background:#fff;z-index:40"></div>`;
  const video = L.querySelector('video'), canvas = L.querySelector('canvas'), msg = L.querySelector('[data-selfie-msg]'), snap = L.querySelector('[data-sel="snap"]');
  const whiteout = L.querySelector('[data-whiteout]'), flashBtn = L.querySelector('[data-sel="flash"]');
  const paintFlash = () => {
    L.classList.toggle('ringlight', !!S.seen.flash);
    flashBtn.textContent = S.seen.flash ? 'Flash: ON' : 'Flash: OFF';
  };
  paintFlash();
  let stream = null, detector = null, detectorFailed = false;
  const close = () => { stream?.getTracks().forEach((t) => t.stop()); L.hidden = true; L.innerHTML = ''; L.classList.remove('ringlight'); };
  const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error('slow')), 9000));
  Promise.race([loadDetector(), timeout]).then((d) => { detector = d; }).catch(() => { detectorFailed = true; });
  navigator.mediaDevices?.getUserMedia({ video: { facingMode: 'user', width: { ideal: 720 } }, audio: false })
    .then((s) => { stream = s; video.srcObject = s; snap.disabled = false; msg.textContent = (need > 1 ? `GET ${need} FACES IN THE SHOT` : 'SHOW YOUR FACE') + (S.seen.flash ? ' · TURN YOUR BRIGHTNESS UP' : ''); })
    .catch(() => { msg.textContent = 'CAMERA BLOCKED. ALLOW CAMERA FOR THIS SITE IN SETTINGS.'; });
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
    if (b.dataset.sel === 'snap') {
      if (S.seen.flash) {
        // front flash: full white screen lights the faces, wait for the camera to adjust, then grab the frame
        whiteout.hidden = false;
        await new Promise((r) => setTimeout(r, 450));
      }
      canvas.width = video.videoWidth; canvas.height = video.videoHeight;
      canvas.getContext('2d').drawImage(video, 0, 0);
      whiteout.hidden = true;
      if (!detector && !detectorFailed) { msg.textContent = 'LOADING FACE CHECK... TAP SNAP AGAIN'; return; }
      let faces = need;
      if (detector) { try { faces = detector.detect(canvas).detections.length; } catch (e) { faces = need; } }
      if (faces >= need) {
        const photo = shrink(canvas, 640, 0.6);
        canvas.width = 1; close(); onOk(faces, photo);
      } else { msg.textContent = `FOUND ${faces} FACE${faces === 1 ? '' : 'S'}, NEED ${need}. TRY AGAIN`; canvas.width = 1; }
    }
  };
}

export function showReel(role, perk) {
  const L = $layer();
  const wheel = role === 'seeker' ? P.SEEKER_WHEEL : P.HIDER_WHEEL;
  const names = wheel.map(([k]) => P.PERK[k].name);
  L.hidden = false;
  L.innerHTML = `<div class="card" style="text-align:center"><p class="label cyan">SELFIE ACCEPTED</p><p class="big" style="color:var(--gold)">PERK SPIN</p>
    <div style="height:76px;background:var(--gold);color:var(--bg);border:3px solid #000;border-radius:10px;box-shadow:0 0 0 4px var(--coral);display:flex;align-items:center;justify-content:center"><span data-reel style="font-family:var(--hd);font-size:30px">...</span></div>
    <div data-result hidden class="card dash"><p class="label cyan">YOU GOT</p><p style="margin:0;font-family:var(--hd);font-size:22px">${P.PERK[perk].name}</p><p class="soft">${P.PERK[perk].desc}</p></div>
    <button class="btn" data-sel="ok" hidden>${perk === 'nothing' || perk === 'snowed' || perk === 'exposed' ? 'OK' : 'KEEP IT'}</button></div>`;
  const reel = L.querySelector('[data-reel]');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let i = 0, ticks = reduce ? 0 : 16;
  const step = () => {
    if (!reel.isConnected) return; // screen was closed mid-spin
    if (ticks-- > 0) { reel.textContent = names[i++ % names.length]; C.beep(1, 400 + (i % 4) * 80); setTimeout(step, 70 + (16 - ticks) * 12); return; }
    reel.textContent = P.PERK[perk].name;
    L.querySelector('[data-result]').hidden = false; L.querySelector('[data-sel="ok"]').hidden = false;
    C.beep(perk === 'nothing' || perk === 'snowed' || perk === 'exposed' ? 1 : 3, perk === 'snowed' || perk === 'exposed' ? 220 : 990);
  };
  step();
  L.onclick = (ev) => { if (ev.target.closest('[data-sel="ok"]')) { L.hidden = true; L.innerHTML = ''; } };
}

// ---------- taps ----------
export async function perkAction(act, el) {
  const S = C.S, db = S.db, code = S.code, st = C.myState();
  switch (act) {
    case 'spin': {
      const seeker = st.role === 'seeker';
      openSelfie({
        need: seeker ? 2 : 1,
        title: seeker ? 'SQUAD SELFIE' : 'HIDER SELFIE',
        sub: seeker ? 'You and a teammate, both faces in the shot. Saved to the party album.' : 'Just your face. Saved to the party album.',
        onOk: async (faces, photo) => {
          const r = await P.spin(db, code, S.pid);
          if (r.ok) { showReel(st.role, r.perk); savePhoto(seeker ? 'squad' : 'hider', photo, { perk: r.perk }); }
          else C.toast(r.reason === 'cooldown' ? 'Spin is cooling down' : r.reason);
        },
      });
      return true;
    }
    case 'perk-use': {
      const held = S.room.perks?.[S.pid]?.held;
      if (held === 'compass') startHeading();
      const r = await P.usePerk(db, code, S.pid);
      if (!r.ok) C.toast(r.reason); else if (r.note) C.toast(r.note);
      return true;
    }
    case 'ghost': { const ok = await P.ghostDodge(db, code, S.pid, el.dataset.key); C.toast(ok ? 'Ghost Mode! You stayed hidden' : 'Too late!'); return true; }
    case 'compass-hide': S.hideCompass = C.now(); return true;
    case 'compass-live': startHeading(); C.toast('Allow motion if your phone asks, then turn in a circle'); S.modalKey = ''; return true;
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
      openSelfie({
        need: 2, title: 'RECRUIT SELFIE', sub: 'You with the prisoner(s) who want to join the seekers. Everyone in it must agree. Saved to the party album.',
        onOk: (faces, photo) => {
          savePhoto('recruit', photo);
          const jailed = Object.entries(S.room.state).filter(([, v]) => v.status === 'jail').map(([p]) => p);
          S.recruitPick = new Set();
          C.openModal('recruit' + Date.now(), recruitHtml(jailed));
        },
      });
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
    case 'camp-ok': S.campAsk = false; S.campSince = Date.now(); return true;
    case 'camp-red': S.campAsk = false; S.campSince = null; await P.campingRelease(db, code, S.pid); return true;
  }
  return false;
}

function recruitHtml(jailed) {
  return `<div class="card"><p class="label cyan">WHO WAS IN THE SELFIE?</p><h2>NEW SEEKERS</h2>
    <div class="list">${jailed.map((p) => `<button class="chip" data-act="recruit-toggle" data-pid="${p}">${C.esc(C.nameOf(p))}</button>`).join('') || '<p class="muted">Nobody is in jail anymore.</p>'}</div>
    <button class="btn" data-act="recruit-go">RECRUIT THEM</button><button class="link" data-act="close">Cancel</button></div>`;
}
