// Perk wheels, recruiting and the camping check. Same db API as engine.js.
import { effectivePhase, log, bump, checkRoundEnd, videosOn } from './engine.js?v=57';
import { distM } from './geo.js?v=57';
export { catchCut } from './engine.js?v=57';

const R = (code) => `rooms/${code}`;
const SPIN_COOLDOWN = 120000;
// test mode (host toggle): short cooldowns so a 2-person park test can try everything fast
export const isFast = (room) => !!room?.settings?.fast;
export const spinCooldown = (room) => (room?.settings?.spinSec ? room.settings.spinSec * 1000 : isFast(room) ? 15000 : SPIN_COOLDOWN);
export const recruitLock = (room) => (isFast(room) ? 20000 : RECRUIT_LOCK);
export const pokeCooldown = (room) => (isFast(room) ? 10000 : POKE_COOLDOWN);
export const campSec = (room) => (isFast(room) ? 20 : CAMP_SEC);
export const campWarnSec = (room) => (isFast(room) ? 10 : CAMP_WARN);

export const SEEKER_WHEEL = [
  ['radar', 10], ['compass', 10], ['hotcold', 15], ['lastseen', 15], ['jingle', 15], ['jammer', 10], ['gas', 10], ['nothing', 10], ['snowed', 5],
];
export const HIDER_WHEEL = [
  ['invis', 10], ['sight', 15], ['closest', 20], ['ghost', 15], ['hotfeet', 10], ['clone', 10], ['nothing', 15], ['exposed', 5],
];
export const PERK = {
  radar: { name: 'RADAR', desc: 'See every hider for 10 seconds. Hiders with Ghost Mode get 5 seconds to block it.' },
  compass: { name: 'COMPASS', desc: 'An arrow points to the closest hider for 20 seconds.' },
  lastseen: { name: 'LAST SEEN', desc: 'Shows the hider who has stayed still the longest: their name, how far away they were, and an arrow in that direction.' },
  hotcold: { name: 'HOT & COLD', desc: '30 seconds of cold to HOT as you get closer to a hider.' },
  jingle: { name: 'JINGLE BELLS', desc: 'A random hider\'s phone plays HO HO HO and flashes.' },
  jammer: { name: 'JAMMER', desc: 'Hiders can\'t spin or use perks for 1 minute. They can still free people from jail, and Ghost Mode still works.' },
  gas: { name: 'GAS CLOSES IN', desc: 'Gas fills the edges for 1 minute. Hiders get 25 seconds to get inside the gold line, or you see where they are until they do.' },
  nothing: { name: 'NOTHING', desc: 'Better luck next time.' },
  snowed: { name: 'SNOWED IN', desc: 'Backfire! Don\'t move for 15 seconds. Hiders know.' },
  clone: { name: 'CLONE (BETA)', desc: 'Drop a fake dot near you with anyone\'s name on it. It lasts 1 minute and shows up on any Radar. Use it anytime, or when a seeker scans.' },
  invis: { name: 'INVULNERABILITY', desc: '20 seconds where tags don\'t count.' },
  sight: { name: 'SEEKER SIGHT', desc: 'See every seeker for 2 seconds.' },
  closest: { name: 'CLOSEST SEEKER', desc: 'Find the closest seeker for 8 seconds. Within 30 m (about 100 ft) you see their exact spot, and they get told. Farther away, you just see a circle they are somewhere in.' },
  ghost: { name: 'GHOST MODE', desc: 'Block one Radar scan. You\'ll get a popup when a seeker scans.' },
  hotfeet: { name: 'HOT FEET', desc: 'Your zone grows 50% for 2 minutes. Then gas slowly fills it back to normal.' },
  exposed: { name: 'EXPOSED!', desc: 'Backfire! Seekers see your spot for 8 seconds. MOVE!' },
};
// how long each effect lasts (ms)
export const DUR = { lastseen: 15000, radar: 10000, compass: 20000, hotcold: 30000, jingle: 6000, jammer: 60000, gas: 60000, snowed: 15000,
  invis: 20000, sight: 2000, closest: 8000, hotfeet: 165000, exposed: 8000, campfreeze: 20000 };
export const GHOST_WINDOW = 5000, INVIS_MAX_FREEZE = 15000, RECRUIT_LOCK = 60000, CAMP_SEC = 90, CAMP_WARN = 90;
const INSTANT = new Set(['nothing', 'snowed', 'exposed']);

export function activeEffects(room, now, type) {
  return Object.entries(room?.effects || {}).filter(([, e]) => now < e.until && (!type || e.type === type));
}
export function isJammed(room, now) { return activeEffects(room, now, 'jammer').length > 0; }
export function gasOn(room, now) { return activeEffects(room, now, 'gas').length > 0; }
export function jailLock(room, now) { const l = room?.jailLock; return l && now < l.until ? l : null; }
export function isInvisible(room, pid, now) { return activeEffects(room, now, 'invis').some(([, e]) => e.by === pid); }
export function isFrozen(room, pid, now) { return activeEffects(room, now).some(([, e]) => (e.type === 'snowed' || e.type === 'campfreeze') && e.by === pid); }

export function wheelFor(room, role) {
  if (role === 'seeker') return room?.comboUsed ? SEEKER_WHEEL.filter(([k]) => k !== 'radar' && k !== 'jammer') : SEEKER_WHEEL;
  return HIDER_WHEEL;
}
// luck rules: never 3 duds in a row (after 2, the next spin is a real perk),
// and at most 2 backfires (Snowed In / Exposed) per person per round
export const DUDS = new Set(['nothing', 'snowed', 'exposed']), BACKFIRES = new Set(['snowed', 'exposed']);
export function spinPool(wheel, hist = []) {
  let pool = wheel;
  if (hist.length >= 2 && DUDS.has(hist[hist.length - 1]) && DUDS.has(hist[hist.length - 2])) pool = pool.filter(([k]) => !DUDS.has(k));
  if (hist.filter((k) => BACKFIRES.has(k)).length >= 2) pool = pool.filter(([k]) => !BACKFIRES.has(k));
  return pool.length ? pool : wheel;
}
export function pick(wheel, rng = Math.random) {
  const total = wheel.reduce((a, [, w]) => a + w, 0);
  let x = rng() * total;
  for (const [k, w] of wheel) { if ((x -= w) < 0) return k; }
  return wheel[wheel.length - 1][0];
}

// can this player spin right now? returns '' if yes, else the reason
export function spinBlock(room, pid, now) {
  if (!room?.settings?.perks) return 'Perks are off';
  if (effectivePhase(room.round, now) !== 'seek') return 'Perks unlock when seeking starts';
  const st = room.state?.[pid];
  if (!st || !['seeker', 'free'].includes(st.status)) return 'Not right now';
  if (st.role === 'hider' && isJammed(room, now)) return 'Perks jammed!';
  if (isFrozen(room, pid, now)) return 'You\'re frozen';
  const p = room.perks?.[pid];
  if (p?.nextSpinAt && now < p.nextSpinAt) return 'cooldown';
  return '';
}

export async function spin(db, code, pid, rng = Math.random) {
  const room = await db.get(R(code));
  const now = db.now();
  const why = spinBlock(room, pid, now);
  if (why) return { ok: false, reason: why };
  const role = room.state[pid].role;
  const hist = room.perks?.[pid]?.hist || [];
  const perk = pick(spinPool(wheelFor(room, role), hist), rng);
  const res = await db.tx(`${R(code)}/perks/${pid}`, (cur) => {
    const c = cur || {};
    if (c.nextSpinAt && now < c.nextSpinAt) return undefined;
    return { ...c, held: INSTANT.has(perk) ? null : perk, nextSpinAt: now + spinCooldown(room), spins: (c.spins || 0) + 1, last: perk, hist: [...(c.hist || []), perk].slice(-12) };
  });
  if (!res.committed) return { ok: false, reason: 'cooldown' };
  await bump(db, code, pid, { spins: 1 });
  if (perk === 'snowed' || perk === 'exposed') {
    await addEffect(db, code, { type: perk, by: pid, t: now, until: now + DUR[perk] });
    await bump(db, code, pid, { unlucky: 1 });
    await log(db, code, perk === 'snowed' ? 'A seeker got Snowed In!' : 'A hider got Exposed!');
  }
  return { ok: true, perk };
}

// ---------- re-roll a perk you're holding (or a NOTHING), paid for with a confession video. 2 per round, 1 minute apart.
// Used your perk already? Then there's nothing to re-roll until you spin again ----------
export const REROLLS = 2;
export const rerollCooldown = (room) => (isFast(room) ? 15000 : 60000);
export function rerollInfo(room, pid, now) {
  const p = room?.perks?.[pid] || {}, st = room?.state?.[pid];
  const left = REROLLS - (p.rerolls || 0), readyAt = p.rerollAt ? p.rerollAt + rerollCooldown(room) : 0;
  let why = '';
  if (!videosOn(room) || !room?.settings?.perks) why = 'Re-rolls are off';
  else if (effectivePhase(room.round, now) !== 'seek') why = 'Only while seeking';
  else if (!st || !['seeker', 'free'].includes(st.status)) why = 'Not right now';
  else if (!p.held && p.last !== 'nothing') why = 'No perk to re-roll';
  else if (left <= 0) why = 'No re-rolls left this round';
  else if (st.role === 'hider' && isJammed(room, now)) why = 'Perks jammed!';
  else if (now < readyAt) why = 'cooldown';
  return { left: Math.max(0, left), readyAt, why };
}
export async function reroll(db, code, pid, rng = Math.random) {
  const room = await db.get(R(code)), now = db.now(), info = rerollInfo(room, pid, now);
  if (info.why) return { ok: false, reason: info.why === 'cooldown' ? 'Wait a minute between re-rolls' : info.why };
  const cur0 = room.perks[pid], role = room.state[pid].role;
  // never the same perk twice in a row, that would be a wasted video
  const pool = spinPool(wheelFor(room, role), cur0.hist || []).filter(([k]) => k !== cur0.last);
  const perk = pick(pool, rng);
  const res = await db.tx(`${R(code)}/perks/${pid}`, (c) => {
    if (!c || (c.rerolls || 0) !== (cur0.rerolls || 0)) return undefined;
    return { ...c, held: INSTANT.has(perk) ? null : perk, last: perk, rerolls: (c.rerolls || 0) + 1, rerollAt: now, hist: [...(c.hist || []), perk].slice(-12) };
  });
  if (!res.committed) return { ok: false, reason: 'Already re-rolled' };
  if (perk === 'snowed' || perk === 'exposed') {
    await addEffect(db, code, { type: perk, by: pid, t: now, until: now + DUR[perk] });
    await bump(db, code, pid, { unlucky: 1 });
    await log(db, code, perk === 'snowed' ? 'A seeker got Snowed In!' : 'A hider got Exposed!');
  }
  return { ok: true, perk, left: REROLLS - (cur0.rerolls || 0) - 1 };
}
// ---------- plead your case from jail: a video, then a wheel. 5% chance to walk, one try every 2 minutes ----------
export const JAIL_ODDS = 0.05;
export const pleaCooldown = (room) => (isFast(room) ? 20000 : 120000);
export const pleaReadyAt = (room, pid) => { const t = room?.state?.[pid]?.pleaded; return t ? t + pleaCooldown(room) : 0; };
export function pleaInfo(room, pid, now) {
  const st = room?.state?.[pid];
  if (!videosOn(room) || effectivePhase(room.round, now) !== 'seek' || st?.status !== 'jail') return 'Not right now';
  if (pleaReadyAt(room, pid) > now) return 'cooldown';
  if (jailLock(room, now)) return 'Jail is locked while they recruit';
  return '';
}
export async function pleadCase(db, code, pid, rng = Math.random) {
  const room = await db.get(R(code)), now = db.now(), why = pleaInfo(room, pid, now);
  if (why) return { ok: false, reason: why === 'cooldown' ? 'One try every 2 minutes' : why };
  const free = rng() < JAIL_ODDS;
  const res = await db.tx(`${R(code)}/state/${pid}`, (st) => {
    if (!st || st.status !== 'jail' || (st.pleaded || 0) + pleaCooldown(room) > now) return undefined;
    return free ? { ...st, status: 'free', freeSince: now, caughtAt: null, caughtBy: null, pleaded: null } : { ...st, pleaded: now };
  });
  if (!res.committed) return { ok: false, reason: 'Not in jail anymore' };
  if (free) await log(db, code, `${(await db.get(`${R(code)}/players/${pid}/name`)) || pid} talked their way out of jail!`);
  return { ok: true, free };
}

async function addEffect(db, code, e) { return db.push(`${R(code)}/effects`, e); }
// out of zone: seekers are told right away; after 30 s outside, seekers see the hider on the map
export const OUT_GRACE = 30000;
export async function leftZone(db, code, pid) { const now = db.now(); return addEffect(db, code, { type: 'leftzone', by: pid, t: now, until: now + 8000 }); }
export async function outZonePing(db, code, pid) { const now = db.now(); return addEffect(db, code, { type: 'outzone', by: pid, t: now, until: now + 15000 }); }

export async function usePerk(db, code, pid) {
  const room = await db.get(R(code));
  const now = db.now();
  if (effectivePhase(room?.round, now) !== 'seek') return { ok: false, reason: 'Not during hide time' };
  const st = room.state?.[pid];
  if (!st || !['seeker', 'free'].includes(st.status)) return { ok: false, reason: 'Not right now' };
  const held = room.perks?.[pid]?.held;
  if (!held) return { ok: false, reason: 'No perk' };
  if (held === 'ghost') return { ok: false, reason: 'Ghost Mode works by itself when a seeker scans' };
  if (held === 'clone') return { ok: false, reason: 'Tap USE to place your clone on the map' };
  if (st.role === 'hider' && isJammed(room, now)) return { ok: false, reason: 'Perks jammed!' };
  const res = await db.tx(`${R(code)}/perks/${pid}/held`, (cur) => (cur === held ? null : undefined));
  if (!res.committed) return { ok: false, reason: 'Already used' };
  const e = { type: held, by: pid, t: now, until: now + DUR[held] };
  if (held === 'radar') {
    e.revealAt = now + GHOST_WINDOW; e.until = e.revealAt + DUR.radar;
    if (isJammed(room, now)) await db.set(`${R(code)}/comboUsed`, true);
  }
  if (held === 'jammer' && activeEffects(room, now, 'radar').length) await db.set(`${R(code)}/comboUsed`, true);
  if (held === 'jingle') {
    const free = Object.entries(room.state).filter(([, v]) => v.status === 'free').map(([k]) => k);
    if (!free.length) return { ok: true, perk: held, note: 'No hiders left' };
    e.target = free[Math.floor(Math.random() * free.length)];
  }
  if (held === 'closest') {
    const me = room.locs?.[pid];
    let best = null;
    for (const [sp, v] of Object.entries(room.state || {})) {
      const l = room.locs?.[sp];
      if (v.status !== 'seeker' || !l || !me || now - (l.t || 0) > 60000) continue;
      const d = distM(me, l);
      if (!best || d < best.d) best = { sp, d, l };
    }
    if (!best) e.none = true;
    else if (best.d <= CLOSEST_EXACT_M) { e.target = best.sp; e.exact = true; e.lat = best.l.lat; e.lng = best.l.lng; e.d = Math.round(best.d); }
    else {
      // vague: a 45 m circle that has the seeker somewhere inside, not in the middle
      const a = Math.random() * 2 * Math.PI, off = 10 + Math.random() * 25;
      e.target = best.sp; e.exact = false; e.r = 45;
      e.lat = best.l.lat + (off * Math.cos(a)) / 111320;
      e.lng = best.l.lng + (off * Math.sin(a)) / (111320 * Math.cos((best.l.lat * Math.PI) / 180));
    }
  }
  if (held === 'gas') {
    for (const [k, h] of activeEffects(room, now, 'hotfeet')) await db.set(`${R(code)}/effects/${k}/until`, now);
  }
  const key = await addEffect(db, code, e);
  const msg = { radar: 'A seeker is scanning with Radar!', jammer: 'Perks jammed for 1 minute!', gas: 'GAS! Get inside the gold line!',
    jingle: 'Jingle Bells! Listen for HO HO HO', lastseen: null, invis: null, hotfeet: null, compass: null, hotcold: null, sight: null, closest: null }[held];
  if (msg) await log(db, code, msg);
  return { ok: true, perk: held, key };
}

// Ghost Mode: tap within 5 s of a Radar scan to stay hidden
export async function ghostDodge(db, code, pid, effectKey) {
  const now = db.now();
  const e = await db.get(`${R(code)}/effects/${effectKey}`);
  if (!e || e.type !== 'radar' || now >= e.revealAt) return false;
  const res = await db.tx(`${R(code)}/perks/${pid}/held`, (cur) => (cur === 'ghost' ? null : undefined));
  if (!res.committed) return false;
  await db.set(`${R(code)}/effects/${effectKey}/ghosted/${pid}`, true);
  await bump(db, code, pid, { pts: 2, ghosts: 1 });
  return true;
}

// Clone (beta): drop a fake dot near you with any player's name. Lasts 1 minute and shows up on any Radar
// used in that minute. Use it anytime, or right when a seeker scans (the button pops up for the whole scan).
export const CLONE_RADIUS = 40;
export const CLONE_LIFE = 60000;
export const CLOSEST_EXACT_M = 30;
export async function placeClone(db, code, pid, spot, asPid) {
  const now = db.now();
  const room = await db.get(R(code));
  if (effectivePhase(room?.round, now) !== 'seek') return { ok: false, reason: 'Not during hide time' };
  if (room.state?.[pid]?.status !== 'free') return { ok: false, reason: 'Only free hiders' };
  if (isJammed(room, now)) return { ok: false, reason: 'Perks jammed!' };
  const me = room.locs?.[pid];
  if (me && distM(me, spot) > CLONE_RADIUS + Math.min(me.acc || 0, 20)) return { ok: false, reason: `Too far. Stay within ${CLONE_RADIUS} m of you` };
  if (!room.players?.[asPid]) return { ok: false, reason: 'Pick a name' };
  const res = await db.tx(`${R(code)}/perks/${pid}/held`, (cur) => (cur === 'clone' ? null : undefined));
  if (!res.committed) return { ok: false, reason: 'No Clone perk' };
  await addEffect(db, code, { type: 'clone', by: pid, lat: spot.lat, lng: spot.lng, as: asPid, t: now, until: now + CLONE_LIFE });
  return { ok: true };
}

// Invisibility: the hider's phone keeps it frozen at 1 s while a seeker is close (max 15 s)
export async function holdInvis(db, code, effectKey) {
  const now = db.now();
  await db.tx(`${R(code)}/effects/${effectKey}`, (e) => {
    if (!e || e.type !== 'invis') return undefined;
    const frozenAt = e.frozenAt || now;
    if (now - frozenAt >= INVIS_MAX_FREEZE) return { ...e, until: now };
    return { ...e, frozenAt, until: Math.max(e.until, now + 1200) };
  });
}
export async function endInvis(db, code, effectKey) {
  await db.set(`${R(code)}/effects/${effectKey}/until`, db.now());
}

// ---------- recruiting ----------
export async function startRecruit(db, code, seekerPid) {
  const room = await db.get(R(code));
  const now = db.now();
  if (effectivePhase(room?.round, now) !== 'seek') return { ok: false, reason: 'Not during hide time' };
  if (room.state?.[seekerPid]?.status !== 'seeker') return { ok: false, reason: 'Only seekers can recruit' };
  if (!Object.values(room.state).some((v) => v.status === 'jail')) return { ok: false, reason: 'Nobody in jail' };
  let reason = 'Someone is already recruiting';
  const res = await db.tx(`${R(code)}/jailLock`, (cur) => (cur && now < cur.until ? undefined : { by: seekerPid, t: now, until: now + recruitLock(room) }));
  if (!res.committed) return { ok: false, reason };
  await log(db, code, 'Jail is guarded: recruiting in progress');
  return { ok: true };
}

export async function recruit(db, code, seekerPid, pids) {
  const now = db.now();
  const room = await db.get(R(code));
  const lock = jailLock(room, now);
  if (!lock || lock.by !== seekerPid) return { ok: false, reason: 'Recruit time ran out' };
  let n = 0;
  for (const p of pids) {
    let did = false;
    await db.tx(`${R(code)}/state/${p}`, (st) => {
      if (!st || st.status !== 'jail') return undefined;
      did = true;
      return { ...st, role: 'seeker', status: 'seeker', recruited: true, recruitedBy: seekerPid };
    });
    if (did) { n++; await bump(db, code, seekerPid, { pts: 2, recruits: 1 }); }
  }
  await db.set(`${R(code)}/jailLock`, null);
  if (n) await log(db, code, `${n} prisoner${n > 1 ? 's' : ''} joined the seekers!`);
  await checkRoundEnd(db, code);
  return { ok: n > 0, count: n, reason: n ? '' : 'Nobody was recruited' };
}

export async function cancelRecruit(db, code, seekerPid) {
  await db.tx(`${R(code)}/jailLock`, (cur) => (cur && cur.by === seekerPid ? null : undefined));
}

// ---------- camping check ----------
// saidNah: the seeker pressed NAH, I'M DOING MY OWN THING. That is the ONLY time jail gets the green dog screen (Javi, Dec 21)
export async function campingRelease(db, code, seekerPid, saidNah = false) {
  const now = db.now();
  const room = await db.get(R(code));
  if (effectivePhase(room?.round, now) !== 'seek') return 0;
  let n = 0;
  const freed = {}; // on NAH, these phones get the green dog screen, everyone else gets the red one
  for (const [p, st] of Object.entries(room.state || {})) {
    if (st.status !== 'jail') continue;
    let did = false;
    await db.tx(`${R(code)}/state/${p}`, (s) => { did = !!(s && s.status === 'jail'); return did ? { ...s, status: 'free', freeSince: now, caughtAt: null, caughtBy: null } : undefined; });
    if (did) { n++; freed[p] = 1; }
  }
  if (!n) return 0; // nobody was in jail, so there was nothing to camp
  await addEffect(db, code, { type: 'campfreeze', by: seekerPid, t: now, until: now + DUR.campfreeze, shame: true, ...(saidNah ? { freed } : {}) });
  const who = (await db.get(`${R(code)}/players/${seekerPid}/name`)) || seekerPid;
  await log(db, code, `${who} camped the jail and is being a little bitch. ${n} prisoner${n === 1 ? '' : 's'} free!`);
  return n;
}

// ---------- poking a seeker from jail ----------
export const POKE_COOLDOWN = 30000;
// seekers get anonymous numbers, shuffled per round so the order gives nothing away
export function seekerNumbers(room) {
  const n = room?.round?.n || 0;
  const h = (s) => { let x = n * 7919; for (const ch of s) x = (x * 31 + ch.charCodeAt(0)) % 1000003; return x; };
  return Object.entries(room?.state || {}).filter(([, v]) => v.status === 'seeker').map(([p]) => p).sort((a, b) => h(a) - h(b));
}
export function pokeReady(room, pid, now) {
  const last = room?.pokes?.[pid] || 0;
  const cd = pokeCooldown(room);
  return now - last >= cd ? 0 : last + cd;
}
export async function pokeSeeker(db, code, prisonerPid, seekerPid) {
  const room = await db.get(R(code));
  const now = db.now();
  if (effectivePhase(room?.round, now) !== 'seek') return { ok: false, reason: 'Not during seeking' };
  if (room.state?.[prisonerPid]?.status !== 'jail') return { ok: false, reason: 'Only prisoners can poke' };
  if (room.state?.[seekerPid]?.status !== 'seeker') return { ok: false, reason: 'Not a seeker' };
  const res = await db.tx(`${R(code)}/pokes/${prisonerPid}`, (last) => (last && now - last < pokeCooldown(room) ? undefined : now));
  if (!res.committed) return { ok: false, reason: 'Wait for your next poke' };
  await db.push(`${R(code)}/effects`, { type: 'poke', by: prisonerPid, target: seekerPid, t: now, until: now + 20000 });
  return { ok: true };
}

// seeker tapped "On my way" on a poke: the prisoner gets a maybe-heads-up
export async function pokeAck(db, code, effectKey) {
  await db.tx(`${R(code)}/effects/${effectKey}`, (e) => (e && e.type === 'poke' && !e.ack ? { ...e, ack: db.now(), until: Math.max(e.until, db.now() + 15000) } : undefined));
}
