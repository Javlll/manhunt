// Story mode (?story=1): a TikTok-style walk through the best parts, with short timers.
import * as FX from './fx.js?v=17';
import * as PU from './perks-ui.js?v=17';
import * as P from './perks.js?v=17';
import { JOINVILLE } from './geo.js?v=17';

export function runStory({ esc, ROSTER, shrinkUrl, toast }) {
  const me = { name: 'Michelle', avatar: null };
  const friends = ['Jeran', 'Tall Brian', 'Esiake', 'Massion', 'Short Brian'];
  let i = 0, timers = [];
  const clear = () => { timers.forEach(clearTimeout); timers = []; };
  const later = (fn, ms) => timers.push(setTimeout(fn, ms));
  const face = (size) => me.avatar
    ? `<img src="${me.avatar}" alt="" style="width:${size}px;height:${size}px;border-radius:14px;border:4px solid #000;object-fit:cover">`
    : `<div style="width:${size}px;height:${size}px;border-radius:14px;border:4px solid #000;background:var(--mint);color:var(--bg);display:flex;align-items:center;justify-content:center;font-family:var(--hd);font-size:${size / 2.4}px">${esc(me.name[0])}</div>`;
  const big = (t) => `<button class="btn" data-s="do" style="min-height:64px;font-size:22px">${t}</button>`;
  let catN = 0;

  const SLIDES = [
    { t: 'MANHUNT LIVE', c: 'The glow-in-the-dark manhunt game for the Christmas party. Every phone is part of the game.', body: () => `<h1 class="logo" style="font-size:54px">MANHUNT<br>LIVE</h1><p class="label gold" style="text-align:center">WED · DEC 23 · JOINVILLE PARK</p>`, tip: 'Tap the right side to go next' },
    { t: 'WHO ARE YOU?', c: 'Everyone opens one link and taps their name. No typing, no app.', body: () => `<div class="grid2">${ROSTER.slice(0, 10).map((n) => `<button class="chip ${n === me.name ? 'on' : ''}" data-s="name" data-n="${esc(n)}">${esc(n)}</button>`).join('')}</div>` },
    { t: 'TAKE YOUR PLAYER PIC', c: 'A selfie becomes your pic for the whole night. It shows up everywhere.', body: () => `<div style="align-self:center">${face(150)}</div>${big(me.avatar ? 'RETAKE SELFIE' : 'TAKE MY SELFIE')}` },
    { t: "YOU'RE IN", c: 'Teams get shuffled every round. Seekers hunt, hiders survive.', body: () => `<div class="role hider" style="flex-direction:column;gap:12px;padding:22px">${face(110)}<p class="label" style="color:var(--bg)">TEAM MISTLETOE</p><h1 style="font-size:40px">${esc(me.name.toUpperCase())}</h1><h1 style="font-size:22px">HIDER</h1></div>` },
    { t: 'SPIN FOR PERKS', c: 'Take a selfie, spin the slot machine, get a power. Try it!', body: () => big('SPIN THE WHEEL'), act: () => { const wheel = Math.random() < 0.5 ? 'hider' : 'seeker'; PU.showReel(wheel, P.pick(wheel === 'hider' ? P.HIDER_WHEEL : P.SEEKER_WHEEL)); } },
    { t: 'GET CAUGHT = HUNGER GAMES', c: 'When anyone gets caught, every phone shows their face going up with a cannon boom.', body: () => big('GET ME CAUGHT'), act: () => FX.fallen({ name: esc(me.name.toUpperCase()), by: esc(friends[Math.floor(Math.random() * friends.length)]), avatar: me.avatar, initials: esc(me.name[0]) }) },
    { t: 'RADAR HITS YOU', c: 'A seeker uses Radar and your whole screen goes red. A fat cat is disappointed in you.', body: () => `<div data-s="red"></div>${big('GET REVEALED')}`, act: () => {
      const el = document.querySelector('[data-s="red"]'); const k = catN++ % 3;
      el.innerHTML = `<div class="card" style="background:#D7263D;border:none;color:#fff;text-align:center;align-items:center"><p class="label" style="color:#fff">ALERT</p><p class="big" style="font-size:30px">YOU'VE BEEN REVEALED</p>${FX.catSvg(k, 160)}<p class="label" style="color:#fff">${FX.CATS[k].name} IS DISAPPOINTED IN YOU</p></div>`;
      FX.play('reveal');
    } },
    { t: 'THE GAS CLOSES IN', c: 'A seeker perk: the safe zone slowly shrinks for everyone. (Sped up here.)', body: () => `<div data-s="gas"></div>${big('RELEASE THE GAS')}`, act: () => {
      const el = document.querySelector('[data-s="gas"]');
      el.innerHTML = FX.gasMapHtml(JOINVILLE.zone, Date.now() + 8000, 0);
      const g = el.querySelector('.gas-safe'); if (g) { g.style.animationDuration = '7s'; g.style.animationDelay = '0s'; }
      FX.updateGasMap({ lat: JOINVILLE.jail.lat + 0.0002, lng: JOINVILLE.jail.lng + 0.0008 });
    } },
    { t: 'HOT FEET', c: 'A hider perk: your zone gets way bigger. Then gas fills it back in. (Sped up.)', body: () => `<div data-s="hf"></div>${big('USE HOT FEET')}`, act: () => {
      const el = document.querySelector('[data-s="hf"]'); const t = Date.now(); const e = { t, until: t + 10000 };
      const draw = () => { el.innerHTML = FX.hotFeetMapHtml(JOINVILLE.zone, e, Date.now(), 4000); const g = el.querySelector('.hf-shrink'); if (g) { g.style.animationDuration = '6s'; g.style.animationDelay = '0s'; } };
      draw(); later(draw, 4000);
    } },
    { t: 'JINGLE BELLS', c: "A seeker perk: a random hider's phone blasts Jingle Bells. Good luck hiding.", body: () => `<div data-s="jb"></div>${big('RING IT')}`, act: () => {
      const el = document.querySelector('[data-s="jb"]');
      el.innerHTML = `<div class="card flash" style="text-align:center"><p class="big" style="font-size:44px">HO HO HO!</p></div>`;
      FX.play('jingle'); later(() => { el.innerHTML = ''; }, 6000);
    } },
    { t: 'POKE A SEEKER', c: "In jail? Poke a seeker to negotiate. You only see who it was by the first letter.", body: () => `<div class="grid2">${[1, 2, 3, 4, 5].map((n) => `<button class="chip" style="justify-content:center;font-family:var(--hd);font-size:18px" data-s="poke" data-n="${n}">SEEKER ${n}</button>`).join('')}</div><p data-s="pokeout" class="soft" style="text-align:center;font-size:20px"></p>` },
    { t: 'NO CAMPING', c: 'A seeker who camps the jail gets called out on every phone. Everyone in jail goes free.', body: () => `<div data-s="shame"></div>${big('CATCH A CAMPER')}`, act: () => {
      const who = friends[Math.floor(Math.random() * friends.length)];
      document.querySelector('[data-s="shame"]').innerHTML = `<div class="card" style="background:#D7263D;border:none;color:#fff;text-align:center"><p class="label" style="color:#fff">ALERT · ALERT · ALERT</p><p class="big" style="font-size:28px">${esc(who.toUpperCase())} IS BEING A LITTLE BITCH</p><p class="soft" style="color:#fff">Camped the jail. Frozen for 20 seconds.</p></div>`;
      FX.play('alarm');
    } },
    { t: 'NO CHEATING', c: "Frozen by a perk? If your phone moves, the GPS catches you.", body: () => `<div data-s="cheat"></div>${big('TRY TO SNEAK AWAY')}`, act: () => {
      document.querySelector('[data-s="cheat"]').innerHTML = `<div class="card" style="background:#D7263D;border:none;color:#fff;text-align:center"><p class="label" style="color:#fff">MOVEMENT DETECTED</p><p class="big" style="font-size:46px">CHEATER!</p><p class="soft" style="color:#fff">STAY STILL.</p></div>`;
      FX.play('alarm');
    } },
    { t: 'SEE YOU WEDNESDAY', c: 'Every selfie gets saved to a party album. Charge your phone.', body: () => `<div style="align-self:center">${face(130)}</div><h1 class="logo" style="font-size:40px">DEC 23</h1><button class="btn ghost" data-s="restart">WATCH AGAIN</button>` },
  ];

  const root = document.getElementById('app');
  document.body.classList.add('storymode');
  function show(n) {
    clear(); i = Math.max(0, Math.min(SLIDES.length - 1, n));
    const s = SLIDES[i];
    root.innerHTML = `<div class="story">
      <div class="bars">${SLIDES.map((_, k) => `<i class="${k < i ? 'done' : k === i ? 'on' : ''}"></i>`).join('')}</div>
      <div class="story-text"><h1>${s.t}</h1><p>${s.c}</p></div>
      <div class="story-body">${s.body()}</div>
      <p class="label" style="text-align:center;opacity:.7">${s.tip || 'TAP THE RIGHT SIDE FOR NEXT · LEFT TO GO BACK'}</p>
      <div class="tapzone left" data-s="back" aria-label="Back"></div><div class="tapzone right" data-s="next" aria-label="Next"></div></div>`;
  }
  root.onclick = async (ev) => {
    FX.unlockSound();
    const b = ev.target.closest('[data-s]'); if (!b) return;
    const a = b.dataset.s, s = SLIDES[i];
    if (a === 'next') return show(i + 1);
    if (a === 'back') return show(i - 1);
    if (a === 'restart') return show(0);
    if (a === 'name') { me.name = b.dataset.n; toast(`Hi ${me.name}!`); return show(i); }
    if (a === 'poke') { const nm = friends[(+b.dataset.n - 1) % friends.length]; document.querySelector('[data-s="pokeout"]').innerHTML = `You poked Seeker ${b.dataset.n}: it's <b>${esc(nm[0])}</b><span class="blurname">${esc(nm.slice(1))}</span>!`; FX.play('ding'); return; }
    if (a === 'do') {
      if (i === 2) { PU.openSelfie({ need: 1, allowUpload: true, title: 'YOUR PLAYER PIC', sub: 'Nothing gets saved in this demo.', onOk: async (f, photo) => { me.avatar = await shrinkUrl(photo, 200, 0.8); show(i); } }); return; }
      if (s.act) s.act();
    }
  };
  show(0);
}
