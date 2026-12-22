// Manhunt Live game engine. Every rule lives here, written against the small db API
// in db.js, so phones and the simulation run exactly the same code.

import { nearJail, JOINVILLE } from './geo.js?v=56';

export const ROSTER = ['Javi', 'Jeran', 'Michelle', 'Alisson', 'Tall Brian', 'Short Brian',
  'Esiake', 'Miles', 'Massion', 'Tami', 'Stacey'];
export const pidOf = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export const TEAM_NAME = { red: 'Candy Cane', green: 'Mistletoe' };

export const DEFAULTS = { seekers: 2, perks: false, hideSec: 120, seekSec: 900, catchRemindSec: 15, catchAutoSec: 30, rescueExpireSec: 30 };
export const POINTS = { catch: 3, rescue: 3, perMinute: 1, surviveRound: 5 };

const R = (code) => `rooms/${code}`;
const ACTIVE = ['hide', 'seek'];

export function effectivePhase(round, now) {
  if (!round) return 'lobby';
  if (round.phase === 'hide' && now >= round.seekStart) return 'seek';
  return round.phase;
}

export function makeCode(rng = Math.random) {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  return Array.from({ length: 4 }, () => A[Math.floor(rng() * A.length)]).join('');
}

// ---------- room + joining ----------
export async function createRoom(db, code, { hostName, uid, zone, jail, start, settings } = {}) {
  const hostPid = pidOf(hostName);
  const room = {
    createdAt: db.now(),
    host: hostPid,
    settings: { ...DEFAULTS, ...(settings || {}) },
    roster: Object.fromEntries(ROSTER.map((n) => [pidOf(n), n])),
    round: { n: 0, phase: 'lobby' },
    zone: zone || null,
    jail: jail || null,
    start: start || null,
    players: { [hostPid]: { name: hostName, uid: uid || 'host', approved: true, playing: true, joinedAt: db.now() } },
  };
  const res = await db.tx(R(code), (cur) => (cur ? undefined : room));
  if (!res.committed) throw new Error('Room code already in use');
  return code;
}

export async function addRosterName(db, code, name) {
  const pid = pidOf(name);
  if (!pid) return null;
  await db.set(`${R(code)}/roster/${pid}`, name.trim());
  return pid;
}

// returns 'approved' | 'pending' | 'taken'
export async function requestJoin(db, code, name, uid) {
  const pid = pidOf(name);
  let outcome = 'taken';
  await db.tx(`${R(code)}/players/${pid}`, (cur) => {
    if (cur && cur.uid !== uid) { outcome = 'taken'; return undefined; }
    if (cur) { outcome = cur.approved ? 'approved' : 'pending'; return undefined; }
    outcome = 'pending';
    return { name, uid, approved: false, playing: true, joinedAt: db.now() };
  });
  return { pid, outcome };
}

export async function approve(db, code, pid, ok) {
  if (ok) await db.update(`${R(code)}/players/${pid}`, { approved: true });
  else await db.remove(`${R(code)}/players/${pid}`);
}

// host frees a name so someone can rejoin from a new phone
export async function releaseName(db, code, pid) {
  await db.update(`${R(code)}/players/${pid}`, { uid: null, approved: false });
}

export async function setPlaying(db, code, pid, playing) {
  await db.update(`${R(code)}/players/${pid}`, { playing: !!playing });
}

export async function transferHost(db, code, pid) {
  await db.set(`${R(code)}/host`, pid);
  await log(db, code, `${await nameOf(db, code, pid)} is now the host`);
}

export async function setAvatar(db, code, pid, img) { await db.set(`${R(code)}/avatars/${pid}`, img); }
export async function setJail(db, code, point) { await db.set(`${R(code)}/jail`, point); }
export async function setStart(db, code, point) { await db.set(`${R(code)}/start`, point); }
export const BOT = { pid: 'testbot', name: 'Test Bot' };
export async function addBot(db, code) { await db.set(`${R(code)}/players/${BOT.pid}`, { name: BOT.name, uid: 'bot', bot: true, approved: true, playing: true, joinedAt: db.now() }); }
export async function removeBot(db, code) { await db.remove(`${R(code)}/players/${BOT.pid}`); }
export async function setSetting(db, code, key, val) { await db.set(`${R(code)}/settings/${key}`, val); }

// ---------- teams ----------
// keepApart / pairUp: arrays of [pidA, pidB] that must be on different teams / the same team
const teamsOk = (teams, keepApart = [], pairUp = []) => keepApart.every(([x, y]) => !(x in teams) || !(y in teams) || teams[x] !== teams[y])
  && pairUp.every(([x, y]) => !(x in teams) || !(y in teams) || teams[x] === teams[y]);
export function shuffleTeams(pids, keepApart = [], rng = Math.random, pairUp = []) {
  let teams = {};
  for (let attempt = 0; attempt < 400; attempt++) {
    const a = [...pids];
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    const half = Math.ceil(a.length / 2);
    teams = {};
    a.forEach((p, i) => { teams[p] = i < half ? 'green' : 'red'; });
    if (teamsOk(teams, keepApart, pairUp)) return teams;
  }
  return teams; // too few people for the rule (like 2 players who are paired up): play anyway
}
// how many seekers a round starts with. 0 = split everybody into two even teams
export const seekersN = (room) => { const n = room?.settings?.seekers; return n === 0 ? 0 : +n || 2; };
// everybody gets a turn: picks the group that has been seeker the least so far (random when tied)
export function pickSeekers(pids, count, sought = {}, { keepApart = [], pairUp = [], last = [], bots = [], rng = Math.random } = {}) {
  const n = Math.max(1, Math.min(count, pids.length - 1));
  const known = pids.map((p) => sought[p]).filter((x) => x != null), base = known.length ? Math.min(...known) : 0; // someone who joined late doesn't get stuck seeking to catch up
  const botCost = pids.filter((p) => !bots.includes(p)).length > n ? 1e6 : 0; // the Test Bot hides unless there's nobody else to seek
  let best = [], low = Infinity, any = [];
  const go = (i, cur) => {
    if (cur.length === n) {
      const teams = Object.fromEntries(pids.map((p) => [p, cur.includes(p) ? 'red' : 'green'])), ok = teamsOk(teams, keepApart, pairUp);
      if (!ok) { any.push(cur); return; }
      const cost = cur.reduce((t, p) => t + 10 * ((sought[p] ?? base) + 1) ** 2 + (last.includes(p) ? 3 : 0) + (bots.includes(p) ? botCost : 0), 0);
      if (cost < low) { low = cost; best = [cur]; } else if (cost === low) best.push(cur);
      return;
    }
    for (let k = i; k <= pids.length - (n - cur.length); k++) go(k + 1, [...cur, pids[k]]);
  };
  go(0, []);
  const from = best.length ? best : any;
  return from[Math.floor(rng() * from.length)];
}

function teamSizes(teams, pids) {
  const s = { red: 0, green: 0 };
  pids.forEach((p) => { if (teams[p]) s[teams[p]]++; });
  return s;
}

// ---------- rounds ----------
export async function startRound(db, code, { reshuffle = false, keepApart = [], pairUp = [], rng = Math.random } = {}) {
  const room = await db.get(R(code));
  if (!room) throw new Error('No room');
  const now = db.now();
  const ph = effectivePhase(room.round, now);
  if (ACTIVE.includes(ph)) throw new Error('A round is already running');
  const players = room.players || {};
  const pids = Object.keys(players).filter((p) => players[p].approved && players[p].playing);
  if (pids.length < 2) throw new Error('Need at least 2 players');

  let teams, seekTeam;
  const want = seekersN(room);
  if (want) {
    const last = Object.entries(room.state || {}).filter(([, v]) => v.role === 'seeker' && !v.recruited).map(([p]) => p);
    const seekers = pickSeekers(pids, want, room.sought || {}, { keepApart, pairUp, last, rng, bots: pids.filter((p) => players[p].bot) });
    seekTeam = 'red';
    teams = Object.fromEntries(pids.map((p) => [p, seekers.includes(p) ? 'red' : 'green']));
  } else {
    teams = { ...(room.teams || {}) };
    const missing = pids.some((p) => !teams[p]), prev = room.round?.seekTeam;
    const here = () => Object.fromEntries(pids.map((p) => [p, teams[p]]));
    if (reshuffle || missing) teams = shuffleTeams(pids, keepApart, rng, pairUp);
    let sizes = teamSizes(teams, pids);
    if (!sizes.red || !sizes.green) teams = shuffleTeams(pids, keepApart, rng, pairUp);
    // same teams as last round, but the Michelle switch changed: trade one person instead of mixing everybody up
    if (!teamsOk(here(), keepApart, pairUp)) {
      const [x, y] = [...pairUp, ...keepApart][0], other = pids.filter((p) => p !== x && p !== y && teams[p] !== teams[y]);
      if (other.length) { const t = other[Math.floor(rng() * other.length)]; [teams[t], teams[y]] = [teams[y], teams[t]]; } else teams = shuffleTeams(pids, keepApart, rng, pairUp);
    }
    // the teams take turns seeking. Odd number of people: one seeker hides this round, so hiders still get the extra person
    sizes = teamSizes(teams, pids);
    if (prev && !reshuffle && !missing) seekTeam = prev === 'red' ? 'green' : 'red';
    else seekTeam = sizes.red <= sizes.green ? 'red' : 'green';
    if (sizes[seekTeam] > pids.length / 2) {
      const special = [...pairUp, ...keepApart].flat(), can = pids.filter((p) => teams[p] === seekTeam && !special.includes(p));
      if (can.length) teams[can[Math.floor(rng() * can.length)]] = seekTeam === 'red' ? 'green' : 'red';
    }
  }

  const s = room.settings || DEFAULTS;
  const seekStart = now + s.hideSec * 1000;
  const round = {
    n: (room.round?.n || 0) + 1, phase: 'hide', seekTeam,
    hideStart: now, seekStart, endsAt: seekStart + s.seekSec * 1000,
    winner: null, endReason: null, scored: false,
  };
  const res = await db.tx(`${R(code)}/round`, (cur) => {
    if (cur && ACTIVE.includes(effectivePhase(cur, now))) return undefined;
    return round;
  });
  if (!res.committed) throw new Error('A round is already running');

  const state = {};
  Object.keys(players).forEach((p) => {
    if (!players[p].approved) return;
    if (!pids.includes(p)) { state[p] = { role: 'watch', status: 'watch' }; return; }
    const role = teams[p] === seekTeam ? 'seeker' : 'hider';
    state[p] = role === 'seeker'
      ? { role, status: 'seeker' }
      : { role, status: 'free', freeSince: seekStart, freeMs: 0 };
  });
  const sought = { ...(room.sought || {}) }, seeking = pids.filter((p) => teams[p] === seekTeam), floor = Math.min(...pids.map((p) => sought[p] ?? Infinity));
  for (const p of pids) sought[p] = (sought[p] ?? (Number.isFinite(floor) ? floor : 0)) + (seeking.includes(p) ? 1 : 0);
  await db.update(R(code), { teams, state, sought, catches: null, rescues: null, freedBy: null, perks: null, effects: null, jailLock: null, comboUsed: null, pokes: null });
  await log(db, code, want ? `Round ${round.n}: ${seeking.map((p) => players[p].name).join(' + ')} ${seeking.length > 1 ? 'are' : 'is'} seeking` : `Round ${round.n}: Team ${TEAM_NAME[seekTeam]} seeks`);
  return round;
}

function freeHiders(state) {
  return Object.entries(state || {}).filter(([, v]) => v.role === 'hider' && v.status === 'free').map(([k]) => k);
}

export async function endRound(db, code, winner, reason, extra = {}) {
  const now = db.now();
  const res = await db.tx(`${R(code)}/round`, (cur) => {
    if (!cur || !ACTIVE.includes(effectivePhase(cur, now))) return undefined;
    return { ...cur, phase: 'over', winner, endReason: reason, endedAt: now, ...extra };
  });
  if (!res.committed) return false;
  const label = { seekers: 'Seekers win!', hiders: 'Hiders win!', none: 'No winner' }[winner];
  await log(db, code, `Round over: ${label}${reason ? ' (' + reason + ')' : ''}`);
  await scoreRound(db, code);
  return true;
}

async function scoreRound(db, code) {
  const g = await db.tx(`${R(code)}/round/scored`, (cur) => (cur ? undefined : true));
  if (!g.committed) return;
  const room = await db.get(R(code));
  const round = room.round;
  if (round.winner !== 'seekers' && round.winner !== 'hiders') return; // stopped or last hider quit: no survival points
  const end = round.endedAt;
  for (const [pid, st] of Object.entries(room.state || {})) {
    if (st.role !== 'hider') continue;
    let ms = st.freeMs || 0;
    if (st.status === 'free') ms += Math.max(0, end - Math.max(st.freeSince, round.seekStart));
    const mins = Math.floor(ms / 60000);
    const survived = st.status === 'free' && round.winner === 'hiders';
    await bump(db, code, pid, {
      pts: mins * POINTS.perMinute + (survived ? POINTS.surviveRound : 0),
      survivedMin: mins, survivedRounds: survived ? 1 : 0,
    });
  }
}

export async function checkRoundEnd(db, code) {
  const room = await db.get(R(code));
  if (!room || !ACTIVE.includes(effectivePhase(room.round, db.now()))) return;
  if (freeHiders(room.state).length === 0) {
    const anyCaught = Object.values(room.state || {}).some((v) => (v.role === 'hider' && v.status === 'jail') || v.recruited);
    if (anyCaught) await endRound(db, code, 'seekers', 'everyone caught');
    else await endRound(db, code, 'none', 'no hiders left');
  }
}

// ---------- catches (first tap wins, hider confirms, auto after 30 s) ----------
export async function tagHider(db, code, seekerPid, hiderPid) {
  const room = await db.get(R(code));
  const now = db.now();
  if (effectivePhase(room?.round, now) !== 'seek') return { ok: false, reason: 'Seeking has not started' };
  const s = room.state?.[seekerPid], h = room.state?.[hiderPid];
  if (!s || s.status !== 'seeker') return { ok: false, reason: 'Only seekers can tag' };
  if (!h || h.status !== 'free') return { ok: false, reason: 'That player is not free' };
  if (Object.values(room.effects || {}).some((x) => x.type === 'invis' && x.by === hiderPid && now < x.until)) return { ok: false, reason: "They're invulnerable! Tag doesn't count" };
  let reason = '';
  const res = await db.tx(`${R(code)}/catches/${hiderPid}`, (cur) => {
    if (cur && cur.status === 'pending') { reason = 'Someone already tagged them'; return undefined; }
    return { seeker: seekerPid, t: now, status: 'pending' };
  });
  if (!res.committed) return { ok: false, reason };
  return { ok: true };
}

export async function answerCatch(db, code, hiderPid, yes, how = 'hider') {
  const now = db.now();
  let seeker = null;
  const res = await db.tx(`${R(code)}/catches/${hiderPid}`, (cur) => {
    if (!cur || cur.status !== 'pending') return undefined;
    seeker = cur.seeker;
    return { ...cur, status: yes ? (how === 'auto' ? 'auto' : 'yes') : 'no', resolvedAt: now };
  });
  if (!res.committed) return false;
  if (!yes) { await log(db, code, `${await nameOf(db, code, hiderPid)} says they weren't tagged`); return true; }
  let jailed = false;
  await db.tx(`${R(code)}/state/${hiderPid}`, (st) => {
    if (!st || st.status !== 'free') return undefined;
    jailed = true;
    return { ...st, status: 'jail', caughtAt: now, caughtBy: seeker, pleaded: null,
      freeMs: (st.freeMs || 0) + Math.max(0, now - st.freeSince), freeSince: null };
  });
  if (!jailed) return true;
  await bump(db, code, seeker, { pts: POINTS.catch, catches: 1 });
  await bump(db, code, hiderPid, { jailed: 1 });
  await catchCut(db, code, seeker);
  await log(db, code, `${await nameOf(db, code, seeker)} caught ${await nameOf(db, code, hiderPid)}${how === 'auto' ? ' (auto)' : ''}`);
  await checkRoundEnd(db, code);
  return true;
}

// ---------- rescues (free hider tags a prisoner at jail, prisoner confirms) ----------
// one jailbreak per hider per round. Used = a confirmed rescue; a pending one also blocks starting another.
const ONE_BREAK = 'Only one jailbreak per round';
export const breakUsed = (room, pid) => !!room?.freedBy?.[pid];
const breakPending = (room, pid, except) => Object.entries(room?.rescues || {}).some(([p, r]) => p !== except && r.status === 'pending' && r.rescuer === pid);

// freeing someone only works at the jail: same radius as the "A hider is near the jail!" alert.
// recentMs lets a prisoner say "I got freed" shortly after their rescuer ran off.
export function atJail(room, pid, now, recentMs = 0) {
  if (room?.players?.[pid]?.bot) return true;
  const l = room?.locs?.[pid], jail = room?.jail || JOINVILLE.jail;
  if (!l) return false;
  if (now - l.t < 60000 && nearJail(l, jail, l.acc)) return true;
  return recentMs > 0 && !!l.jailT && now - l.jailT < recentMs;
}

// ---------- ready check: nobody starts until every phone has location, camera and compass allowed, and passed the sound test ----------
export const READY_LOC_MS = 180000;
// videos (re-rolls + jail) are on unless the host turns them off
export const videosOn = (room) => room?.settings?.videos !== false;
export function missingFor(room, pid, now) {
  const p = room?.players?.[pid];
  if (!p || p.bot) return [];
  const out = [], l = room.locs?.[pid], r = room.ready?.[pid] || {};
  if (!l || now - l.t > READY_LOC_MS) out.push('location');
  if (!r.cam) out.push('camera');
  if (!r.motion) out.push('compass');
  if (!r.sound) out.push('sound');
  if (videosOn(room) && !r.mic && !r.noMic) out.push('microphone'); // tried and failed = videos with no sound, never a stuck game
  return out;
}
export function notReady(room, now) {
  return Object.entries(room?.players || {}).filter(([, p]) => p.approved && p.playing)
    .map(([pid]) => ({ pid, missing: missingFor(room, pid, now) })).filter((x) => x.missing.length);
}

export async function rescue(db, code, rescuerPid, prisonerPid) {
  const room = await db.get(R(code));
  const now = db.now();
  if (effectivePhase(room?.round, now) !== 'seek') return { ok: false, reason: 'Not during seeking' };
  if (room.state?.[rescuerPid]?.status !== 'free') return { ok: false, reason: 'Only free hiders can rescue' };
  if (breakUsed(room, rescuerPid)) return { ok: false, reason: `You already used yours. ${ONE_BREAK}` };
  if (breakPending(room, rescuerPid, prisonerPid)) return { ok: false, reason: `You're already freeing someone. ${ONE_BREAK}` };
  if (!atJail(room, rescuerPid, now)) return { ok: false, reason: 'Get to the jail first. You have to be there to free someone' };
  if (room.state?.[prisonerPid]?.status !== 'jail') return { ok: false, reason: 'They are not in jail' };
  if (room.jailLock && now < room.jailLock.until) return { ok: false, reason: 'Jail is guarded: recruiting in progress' };
  let reason = '';
  const res = await db.tx(`${R(code)}/rescues/${prisonerPid}`, (cur) => {
    if (cur && cur.status === 'pending') { reason = 'Someone is already freeing them'; return undefined; }
    return { rescuer: rescuerPid, t: now, status: 'pending' };
  });
  return res.committed ? { ok: true } : { ok: false, reason };
}

// prisoner says who freed them; the rescuer confirms on their phone (either side can start it)
export async function rescueClaim(db, code, prisonerPid, rescuerPid) {
  const room = await db.get(R(code));
  const now = db.now();
  if (effectivePhase(room?.round, now) !== 'seek') return { ok: false, reason: 'Not during seeking' };
  if (room.state?.[prisonerPid]?.status !== 'jail') return { ok: false, reason: "You're not in jail" };
  if (room.state?.[rescuerPid]?.status !== 'free') return { ok: false, reason: 'They are not a free hider' };
  if (breakUsed(room, rescuerPid) || breakPending(room, rescuerPid, prisonerPid)) return { ok: false, reason: `They already freed someone. ${ONE_BREAK}` };
  if (!atJail(room, rescuerPid, now, 60000)) return { ok: false, reason: "They haven't been at the jail" };
  if (room.jailLock && now < room.jailLock.until) return { ok: false, reason: 'Jail is guarded: recruiting in progress' };
  let reason = '';
  const res = await db.tx(`${R(code)}/rescues/${prisonerPid}`, (cur) => {
    if (cur && cur.status === 'pending') { reason = 'A rescue is already waiting'; return undefined; }
    return { rescuer: rescuerPid, t: now, status: 'pending', claimedBy: 'prisoner' };
  });
  return res.committed ? { ok: true } : { ok: false, reason };
}

export async function answerRescue(db, code, prisonerPid, yes) {
  const now = db.now();
  let rescuer = null;
  const res = await db.tx(`${R(code)}/rescues/${prisonerPid}`, (cur) => {
    if (!cur || cur.status !== 'pending') return undefined;
    rescuer = cur.rescuer;
    return { ...cur, status: yes ? 'yes' : 'no', resolvedAt: now };
  });
  if (!res.committed || !yes) return res.committed;
  const room = await db.get(R(code));
  if (effectivePhase(room.round, now) !== 'seek' || room.state?.[rescuer]?.status !== 'free') return false;
  // claim the rescuer's one jailbreak first, so two confirms at once can't both count
  const slot = await db.tx(`${R(code)}/freedBy/${rescuer}`, (cur) => (cur ? undefined : prisonerPid));
  if (!slot.committed) { await db.set(`${R(code)}/rescues/${prisonerPid}/status`, 'no'); return false; }
  let freed = false;
  await db.tx(`${R(code)}/state/${prisonerPid}`, (st) => {
    if (!st || st.status !== 'jail') return undefined;
    freed = true;
    return { ...st, status: 'free', freeSince: now, caughtAt: null, caughtBy: null };
  });
  if (!freed) { await db.remove(`${R(code)}/freedBy/${rescuer}`); return false; }
  await bump(db, code, rescuer, { pts: POINTS.rescue, rescues: 1 });
  await log(db, code, `${await nameOf(db, code, rescuer)} freed ${await nameOf(db, code, prisonerPid)}!`);
  return true;
}

// ---------- quitting + emergency stop ----------
export async function imOut(db, code, pid) {
  const now = db.now();
  let wasHider = false, wasSeeker = false;
  await db.tx(`${R(code)}/state/${pid}`, (st) => {
    if (!st || st.status === 'out' || st.status === 'watch') return undefined;
    wasHider = st.role === 'hider'; wasSeeker = st.role === 'seeker';
    const add = st.status === 'free' ? Math.max(0, now - st.freeSince) : 0;
    return { ...st, status: 'out', outAt: now, freeMs: (st.freeMs || 0) + add, freeSince: null };
  });
  await db.tx(`${R(code)}/catches/${pid}`, (c) => (c && c.status === 'pending' ? { ...c, status: 'cancelled' } : undefined));
  await log(db, code, `${await nameOf(db, code, pid)} is out this round`);
  const room = await db.get(R(code));
  if (!ACTIVE.includes(effectivePhase(room.round, now))) return;
  if (wasHider && freeHiders(room.state).length === 0) await endRound(db, code, 'none', 'last hider left');
  if (wasSeeker && !Object.values(room.state).some((v) => v.status === 'seeker')) await endRound(db, code, 'none', 'no seekers left');
}

export async function emergencyStop(db, code, pid) {
  const who = await nameOf(db, code, pid);
  return endRound(db, code, 'none', 'stopped', { stoppedBy: who });
}

// ---------- referee loop (runs on the host phone every second) ----------
// Backup referee: other phones run tick only when something is overdue (host phone asleep).
// Everything tick does is guarded by transactions, so two phones running it can't double up.
export function overdue(room, now, graceMs = 4000) {
  if (!room) return false;
  const s = room.settings || DEFAULTS;
  const ph = effectivePhase(room.round, now);
  if (room.round?.phase === 'hide' && ph === 'seek' && now - room.round.seekStart > graceMs) return true;
  const cAuto = (s.fast ? 10 : s.catchAutoSec) * 1000, rAuto = (s.fast ? 10 : s.rescueExpireSec) * 1000;
  if (Object.values(room.catches || {}).some((c) => c.status === 'pending' && now - c.t >= cAuto + graceMs)) return true;
  if (Object.values(room.rescues || {}).some((r) => r.status === 'pending' && now - r.t >= rAuto + graceMs)) return true;
  if (ph === 'seek' && room.round?.endsAt && now >= room.round.endsAt + graceMs) return true;
  return false;
}
export async function tick(db, code) {
  const room = await db.get(R(code));
  if (!room) return;
  const now = db.now();
  const s = room.settings || DEFAULTS;
  const ph = effectivePhase(room.round, now);
  if (room.round?.phase === 'hide' && ph === 'seek') {
    const go = await db.tx(`${R(code)}/round/phase`, (cur) => (cur === 'hide' ? 'seek' : undefined));
    if (go.committed) await log(db, code, 'SEEKERS GO!');
  }
  for (const [hider, c] of Object.entries(room.catches || {})) {
    if (c.status === 'pending' && now - c.t >= (s.fast ? 10 : s.catchAutoSec) * 1000) await answerCatch(db, code, hider, true, 'auto');
  }
  // no answer on a rescue in 30 s = it counts (same as catches)
  for (const [p, r] of Object.entries(room.rescues || {})) {
    if (r.status === 'pending' && now - r.t >= (s.fast ? 10 : s.rescueExpireSec) * 1000) await answerRescue(db, code, p, true);
  }
  const fresh = await db.get(`${R(code)}/round`);
  if (effectivePhase(fresh, now) === 'seek' && now >= fresh.endsAt) {
    const st = await db.get(`${R(code)}/state`);
    await endRound(db, code, freeHiders(st).length ? 'hiders' : 'seekers', "time's up");
  }
}

// ---------- scores ----------
export async function bump(db, code, pid, add) {
  if (!pid) return;
  await db.tx(`${R(code)}/scores/${pid}`, (cur) => {
    const v = { pts: 0, catches: 0, rescues: 0, jailed: 0, survivedMin: 0, survivedRounds: 0, dist: 0, ...(cur || {}) };
    for (const [k, n] of Object.entries(add)) v[k] = (v[k] || 0) + n;
    return v;
  });
}

// catches cut 1 minute off the seeker's next spin, max once per minute
export async function catchCut(db, code, seekerPid) {
  const now = db.now();
  await db.tx(`${R(code)}/perks/${seekerPid}`, (c) => {
    if (!c || !c.nextSpinAt || now - (c.lastCut || 0) < 60000) return undefined;
    return { ...c, nextSpinAt: Math.max(now, c.nextSpinAt - 60000), lastCut: now };
  });
}

export async function addDistance(db, code, pid, meters) {
  if (meters > 0 && meters < 200) await bump(db, code, pid, { dist: Math.round(meters) });
}

export async function resetScores(db, code) {
  await db.update(R(code), { scores: null, log: null });
}

// host: back to Round 1. Keeps players, pics, zone, settings, chat and the album.
export async function restartGame(db, code) {
  const round = await db.get(`${R(code)}/round`);
  if (ACTIVE.includes(effectivePhase(round, db.now()))) return { ok: false, reason: 'Stop this round first, then start over' };
  await db.update(R(code), { round: null, state: null, teams: null, sought: null, scores: null, log: null, catches: null, rescues: null, freedBy: null,
    perks: null, effects: null, jailLock: null, comboUsed: null, pokes: null, epoch: db.now() });
  return { ok: true };
}

export function leaderboard(room) {
  const scores = room?.scores || {};
  const players = room?.players || {};
  return Object.keys(players).filter((p) => players[p].approved)
    .map((p) => ({ pid: p, name: players[p].name, ...(scores[p] || {}), pts: scores[p]?.pts || 0 }))
    .sort((a, b) => b.pts - a.pts || a.name.localeCompare(b.name));
}

export function awards(room) {
  const rows = leaderboard(room);
  const top = (key, label, desc) => {
    const best = rows.filter((r) => (r[key] || 0) > 0).sort((a, b) => b[key] - a[key])[0];
    return best ? { label, name: best.name, desc, value: best[key] } : null;
  };
  return [
    top('dist', 'MARATHON', 'Walked the farthest'),
    top('survivedMin', 'SURVIVOR', 'Most minutes free'),
    top('catches', 'BLOODHOUND', 'Most catches'),
    top('rescues', 'HERO', 'Most rescues'),
    top('jailed', 'JAILBIRD', 'Caught the most'),
    top('recruits', 'RECRUITER', 'Most recruited'),
    top('spins', 'GAMBLER', 'Most spins'),
    top('unlucky', 'UNLUCKIEST', 'Most Exposed + Snowed In'),
    top('ghosts', 'GHOST', 'Dodged Radar'),
  ].filter(Boolean);
}

// ---------- misc ----------
async function nameOf(db, code, pid) {
  return (await db.get(`${R(code)}/players/${pid}/name`)) || pid;
}

export async function log(db, code, text) {
  await db.push(`${R(code)}/log`, { t: db.now(), text });
}
