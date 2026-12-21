// Spin Lab (?spin=1): practice the perk wheel. No selfie, no game, nothing saved.
// Spin every 5 seconds, see the real odds, and keep a tally of what comes up.
import * as P from './perks.js?v=31';
import * as FX from './fx.js?v=31';

const BAD = new Set(['snowed', 'exposed']);
const WAIT = 5000;

export function runSpinLab({ esc }) {
  const app = document.getElementById('app');
  const L = { role: 'seeker', hist: { seeker: [], hider: [] }, tally: { seeker: {}, hider: {} }, spins: { seeker: 0, hider: 0 }, last: null, readyAt: 0, spinning: false };
  const wheel = () => (L.role === 'seeker' ? P.SEEKER_WHEEL : P.HIDER_WHEEL);
  const total = () => wheel().reduce((a, [, w]) => a + w, 0);
  const kind = (k) => (k === 'nothing' ? 'nothing' : BAD.has(k) ? 'bad' : 'good');

  function draw() {
    const t = total(), n = L.spins[L.role], tal = L.tally[L.role];
    const rows = [...wheel()].sort((a, b) => b[1] - a[1]).map(([k, w]) => {
      const pct = (w / t) * 100, got = tal[k] || 0, gotPct = n ? (got / n) * 100 : 0;
      const col = kind(k) === 'bad' ? 'var(--coral)' : kind(k) === 'nothing' ? '#8A84B0' : L.role === 'seeker' ? 'var(--gold)' : 'var(--mint)';
      return `<div class="sl-row${L.last === k ? ' hit' : ''}"><div class="row between"><span class="sl-name">${esc(P.PERK[k].name)}</span>
        <span class="sl-num">${Math.round(pct)}%${n ? ` · got ${got}` : ''}</span></div>
        <div class="sl-bar"><i style="width:${pct}%;background:${col}"></i>${n ? `<b style="left:${Math.min(100, gotPct)}%"></b>` : ''}</div></div>`;
    }).join('');
    const wait = Math.max(0, L.readyAt - Date.now());
    const res = L.last ? `<div class="card dash" style="text-align:center;gap:4px"><p class="label ${kind(L.last) === 'bad' ? 'coral' : 'cyan'}">${kind(L.last) === 'bad' ? 'BACKFIRE!' : kind(L.last) === 'nothing' ? 'UNLUCKY' : 'YOU GOT'}</p>
      <p style="margin:0;font-family:var(--hd);font-size:24px">${esc(P.PERK[L.last].name)}</p><p class="soft" style="margin:0">${esc(P.PERK[L.last].desc)}</p></div>` : '';
    app.innerHTML = `<div class="screen" style="gap:12px">
      <div class="row between"><p class="label gold">SPIN LAB · PRACTICE</p><a class="label" href="./" style="color:var(--cyan)">EXIT</a></div>
      <h1 class="logo" style="font-size:34px;text-align:center;margin:0">PERK SPIN</h1>
      <div class="grid2"><button class="btn ${L.role === 'seeker' ? 'coral' : 'ghost'} sm" data-sl="seeker">SEEKER WHEEL</button>
        <button class="btn ${L.role === 'hider' ? 'mint' : 'ghost'} sm" data-sl="hider">HIDER WHEEL</button></div>
      <div style="height:76px;background:var(--gold);color:var(--bg);border:3px solid #000;border-radius:10px;box-shadow:0 0 0 4px ${L.role === 'seeker' ? 'var(--coral)' : 'var(--mint)'};display:flex;align-items:center;justify-content:center">
        <span data-reel style="font-family:var(--hd);font-size:28px;text-align:center">${L.last ? esc(P.PERK[L.last].name) : 'READY?'}</span></div>
      ${res}
      <button class="btn" data-sl="spin" ${L.spinning || wait ? 'disabled' : ''}>${L.spinning ? 'SPINNING...' : wait ? `NEXT SPIN IN ${Math.ceil(wait / 1000)}` : L.last ? 'SKIP · SPIN AGAIN' : 'SPIN'}</button>
      <div class="card"><div class="row between"><p class="label cyan">${L.role === 'seeker' ? 'SEEKER' : 'HIDER'} ODDS</p><p class="label">${n} SPIN${n === 1 ? '' : 'S'}</p></div>
        ${rows}<p class="muted" style="margin:4px 0 0">Bar = the real chance. White tick = how often you've actually gotten it.</p>
        <p class="muted" style="margin:4px 0 0">Luck rules: never 3 duds in a row, and max 2 backfires a round. A real round is about 5 to 8 spins. Reset = new round.</p>
        ${n ? '<button class="link" data-sl="reset">Reset (new round)</button>' : ''}</div>
      <p class="muted" style="text-align:center">Practice only. No selfie, nothing saved, nobody sees this.</p></div>`;
  }

  function spin() {
    if (L.spinning || Date.now() < L.readyAt) return;
    FX.unlockSound?.();
    const perk = P.pick(P.spinPool(wheel(), L.hist[L.role]));
    const names = wheel().map(([k]) => P.PERK[k].name);
    L.spinning = true; draw();
    const reel = app.querySelector('[data-reel]');
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let i = Math.floor(Math.random() * names.length), ticks = reduce ? 0 : 16;
    const step = () => {
      if (ticks-- > 0) { reel.textContent = names[i++ % names.length]; setTimeout(step, 70 + (16 - ticks) * 12); return; }
      L.spinning = false; L.last = perk; L.hist[L.role].push(perk); L.spins[L.role]++; L.tally[L.role][perk] = (L.tally[L.role][perk] || 0) + 1;
      L.readyAt = Date.now() + WAIT;
      FX.play(kind(perk) === 'bad' ? 'reveal' : kind(perk) === 'nothing' ? 'silent' : 'ding');
      draw();
    };
    step();
  }

  app.onclick = (ev) => {
    const b = ev.target.closest('[data-sl]'); if (!b) return;
    const a = b.dataset.sl;
    if (a === 'spin') spin();
    else if (a === 'seeker' || a === 'hider') { if (!L.spinning) { L.role = a; L.last = null; draw(); } }
    else if (a === 'reset') { L.tally[L.role] = {}; L.hist[L.role] = []; L.spins[L.role] = 0; L.last = null; draw(); }
  };
  setInterval(() => { if (!L.spinning && L.readyAt > Date.now() - 1500) draw(); }, 500);
  draw();
}
