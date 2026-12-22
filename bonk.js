// "Bonk a Friend": something to do while seekers wait for everyone to hide.
// The hiders' faces pop out of the trees. Bonk them. Don't bonk the cat. Closes by itself when seeking starts.
import { catSvg } from './fx.js?v=55';
const YELLS = ['BONK!', 'OW!', 'MY HAIR!', 'BRO!', 'RUDE!', 'NOT THE FACE!', 'WHY ME', 'I\'M TELLING', 'STOPPP', 'OKAY OW'];
const RANKS = [[0, 'Were you even trying?'], [8, 'Your grandma bonks harder'], [16, 'Okay, not bad'], [26, 'Somebody has anger issues'], [38, 'Professional bonker'], [52, 'Please seek help']];
const GAME_S = 30;

export function openBonk({ L, esc, faces, audio, best, save, onClose }) {
  let score = 0, combo = 0, t0 = 0, timer = null, tick = null, dead = false, live = new Map();
  const blip = (f, d = 0.09, type = 'square', to) => {
    if (!audio) return;
    try { const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime; o.type = type; o.frequency.setValueAtTime(f, t); if (to) o.frequency.exponentialRampToValueAtTime(to, t + d); o.connect(g); g.connect(audio.destination); g.gain.setValueAtTime(0.16, t); g.gain.exponentialRampToValueAtTime(0.001, t + d); o.start(t); o.stop(t + d); } catch (e) {}
  };
  const stop = () => { clearTimeout(timer); clearInterval(tick); live.forEach((x) => clearTimeout(x.t)); live = new Map(); };
  const close = () => { if (dead) return; dead = true; stop(); L.onclick = null; L.onpointerdown = null; L.hidden = true; L.innerHTML = ''; onClose?.(); };
  const clock = '<p class="label gold" style="text-align:center">SEEKERS GO IN <span data-clock="round">--:--</span></p>';
  const face = (f) => (f.img ? `<img src="${f.img}" alt="${esc(f.name)}" draggable="false">` : `<b style="background:${f.color}">${esc(f.name.split(' ').map((w) => w[0]).join('').slice(0, 2))}</b>`);
  const top = () => { const b = best().sort((x, y) => y.score - x.score).slice(0, 3); return b.length ? `<p class="soft" style="text-align:center;margin:0">${b.map((x, i) => `${['🥇', '🥈', '🥉'][i]} ${esc(x.name)} ${x.score}`).join(' &nbsp; ')}</p>` : ''; };

  function menu(done) {
    stop();
    const rank = done ? [...RANKS].reverse().find(([n]) => score >= n)?.[1] || RANKS[0][1] : '';
    L.hidden = false; L.classList.remove('ringlight');
    L.innerHTML = `<div class="card" style="text-align:center;border-color:var(--gold)">${clock}
      <p class="big" style="font-size:32px;color:var(--gold)">${done ? `${score} BONK${score === 1 ? '' : 'S'}` : 'BONK A FRIEND'}</p>
      <p class="soft" style="margin:0">${done ? rank : 'Your friends pop out of the trees. Tap their faces as fast as you can. Tacos are worth 5. <b>Do not bonk the cat.</b>'}</p>${top()}
      <button class="btn" data-bk="go">${done ? 'AGAIN' : 'START BONKING'}</button><button class="link" data-bk="close">${done ? 'I\'m done' : 'No thanks'}</button></div>`;
  }
  function start() {
    stop(); score = 0; combo = 0; t0 = Date.now();
    L.innerHTML = `<div class="card bonk">${clock}<div class="row between"><p class="big" style="font-size:30px;margin:0" data-bk-score>0</p><p class="label mint" data-bk-combo></p><p class="big" style="font-size:30px;margin:0;color:var(--gold)" data-bk-time>${GAME_S}</p></div>
      <div class="holes">${Array.from({ length: 9 }, (_, i) => `<div class="hole" data-h="${i}"><div class="pop"></div><div class="tree">${['🎄', '🌲', '🎄'][i % 3]}</div></div>`).join('')}</div><button class="link" data-bk="close">Quit</button></div>`;
    tick = setInterval(() => {
      const left = GAME_S - (Date.now() - t0) / 1000, el = L.querySelector('[data-bk-time]');
      if (el) el.textContent = Math.max(0, Math.ceil(left));
      if (left <= 0) { blip(220, 0.4, 'sawtooth', 90); const s = score; menu(true); if (s > 0) save(s); }
    }, 200);
    pop();
  }
  function pop() {
    if (dead) return;
    const p = Math.min(1, (Date.now() - t0) / (GAME_S * 1000)), free = [...Array(9).keys()].filter((i) => !live.has(i));
    if (free.length > 3) {
      const h = free[Math.floor(Math.random() * free.length)], r = Math.random(), kind = r < 0.14 ? 'cat' : r < 0.21 ? 'taco' : 'face', el = L.querySelector(`[data-h="${h}"]`);
      if (el) {
        el.querySelector('.pop').innerHTML = kind === 'cat' ? catSvg(Math.floor(Math.random() * 3), 62) : kind === 'taco' ? '<span style="font-size:46px">🌮</span>' : face(faces[Math.floor(Math.random() * faces.length)]);
        el.classList.add('up');
        live.set(h, { kind, t: setTimeout(() => { if (live.get(h)?.kind === 'face') setCombo(0); down(h); }, 1350 - 650 * p) });
      }
    }
    timer = setTimeout(pop, 620 - 330 * p + Math.random() * 160);
  }
  function down(h) { const x = live.get(h); if (x) clearTimeout(x.t); live.delete(h); L.querySelector(`[data-h="${h}"]`)?.classList.remove('up'); }
  function setCombo(n) { combo = n; const el = L.querySelector('[data-bk-combo]'); if (el) el.textContent = n >= 3 ? `${n} IN A ROW${n >= 10 ? '!!!' : n >= 6 ? '!!' : '!'}` : ''; }
  function hit(h) {
    const x = live.get(h), el = L.querySelector(`[data-h="${h}"]`); if (!x || !el) return;
    let add = 1, say = YELLS[Math.floor(Math.random() * YELLS.length)];
    if (x.kind === 'cat') { add = -3; say = 'NOT CHONK!!'; setCombo(0); blip(160, 0.35, 'sawtooth', 70); el.closest('.bonk').classList.remove('shake'); void el.offsetWidth; el.closest('.bonk').classList.add('shake'); }
    else { setCombo(combo + 1); if (x.kind === 'taco') { add = 5; say = 'TACO! +5'; blip(880, 0.18, 'square', 1500); } else { if (combo >= 6) add = 2; blip(300 + Math.min(combo, 14) * 45, 0.1, 'square', 120); } }
    score = Math.max(0, score + add);
    const s = L.querySelector('[data-bk-score]'); if (s) s.textContent = score;
    const f = document.createElement('i'); f.className = 'yell'; f.textContent = say; el.appendChild(f); setTimeout(() => f.remove(), 650);
    el.classList.add('hit'); setTimeout(() => el.classList.remove('hit'), 160);
    down(h);
  }
  L.onpointerdown = (ev) => { const h = ev.target.closest('[data-h]'); if (h) { ev.preventDefault(); hit(+h.dataset.h); } };
  L.onclick = (ev) => { const b = ev.target.closest('[data-bk]'); if (!b) return; if (b.dataset.bk === 'go') start(); else close(); };
  menu(false);
  return close;
}
