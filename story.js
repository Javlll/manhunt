// Story mode (?story=1): a TikTok-style walk through every feature, with short timers.
import * as FX from './fx.js?v=41';
import * as PU from './perks-ui.js?v=41';
import * as P from './perks.js?v=41';
import { JOINVILLE } from './geo.js?v=41';

export function runStory({ esc, ROSTER, shrinkUrl, toast }) {
  const me = { name: 'Michelle', avatar: null };
  const friends = ['Jeran', 'Tall Brian', 'Esiake', 'Massion', 'Short Brian', 'Tami', 'Miles'];
  const rnd = (a) => a[Math.floor(Math.random() * a.length)];
  let i = 0, timers = [];
  const clear = () => { timers.forEach((t) => { clearTimeout(t); clearInterval(t); }); timers = []; };
  const later = (fn, ms) => timers.push(setTimeout(fn, ms));
  const every = (fn, ms) => timers.push(setInterval(fn, ms));
  const $ = (sel) => document.querySelector(sel);
  const face = (size) => me.avatar
    ? `<img src="${me.avatar}" alt="" style="width:${size}px;height:${size}px;border-radius:14px;border:4px solid #000;object-fit:cover">`
    : `<div style="width:${size}px;height:${size}px;border-radius:14px;border:4px solid #000;background:var(--mint);color:var(--bg);display:flex;align-items:center;justify-content:center;font-family:var(--hd);font-size:${size / 2.4}px">${esc(me.name[0])}</div>`;
  const btn = (t, cls = '') => `<button class="btn ${cls}" data-s="do" style="min-height:62px;font-size:21px">${t}</button>`;
  const red = (label, title, sub, extra = '') => `<div class="card" style="background:#D7263D;border:none;color:#fff;text-align:center;align-items:center"><p class="label" style="color:#fff">${label}</p><p class="big" style="font-size:32px">${title}</p>${extra}${sub ? `<p class="soft" style="color:#fff">${sub}</p>` : ''}</div>`;
  const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.max(0, s) % 60).padStart(2, '0')}`;
  const countdown = (sel, from, to, ms, onEnd) => { let v = from; $(sel).textContent = mmss(v); every(() => { v--; if ($(sel)) $(sel).textContent = mmss(v); if (v <= to) { clear(); onEnd && onEnd(); } }, ms); };
  // fake players placed around the middle of the real zone, on the same satellite map as the game
  const radar = (dots, color) => {
    const c = JOINVILLE.jail, mLat = 1 / 111320, mLng = 1 / (111320 * Math.cos((c.lat * Math.PI) / 180));
    const at = (x, y) => ({ lat: c.lat - y * 1.1 * mLat, lng: c.lng + x * 1.1 * mLng });
    const me = at(10, 35);
    return FX.parkMapHtml({ zone: JOINVILLE.zone, jail: JOINVILLE.jail, me, color: color.includes('coral') ? '#FF6B6B' : '#5EE6A8', W: 300, H: 300,
      pts: dots.map((d) => ({ ...at(d.x, d.y), name: d.n })) });
  };
  let catN = 0;

  const SLIDES = [
    // ---------- the basics ----------
    { sec: 'MANHUNT LIVE', t: 'MANHUNT LIVE', c: 'The glow-in-the-dark manhunt game for the Christmas party. Every phone is part of the game.', body: () => `<h1 class="logo" style="font-size:54px">MANHUNT<br>LIVE</h1><p class="label gold" style="text-align:center">WED · DEC 23 · JOINVILLE PARK</p>`, tip: 'TAP THE RIGHT SIDE TO START' },
    { sec: 'THE BASICS', t: 'WHO ARE YOU?', c: 'Everyone opens one link (or scans the QR on the TV) and taps their name. No typing, no app.', body: () => `<div class="grid2">${ROSTER.slice(0, 10).map((n) => `<button class="chip ${n === me.name ? 'on' : ''}" data-s="name" data-n="${esc(n)}">${esc(n)}</button>`).join('')}</div>` },
    { sec: 'THE BASICS', t: 'LIVE SELFIE', c: 'A live selfie becomes your player pic for the night. No uploads, it has to be real.', body: () => `<div style="align-self:center">${face(150)}</div>${btn(me.avatar ? 'RETAKE SELFIE' : 'TAKE MY SELFIE')}`, act: () => PU.openSelfie({ need: 1, title: 'YOUR PLAYER PIC', sub: 'Live camera only. Nothing gets saved in this demo.', onOk: async (f, photo) => { me.avatar = await shrinkUrl(photo, 200, 0.8); show(i); } }) },
    { sec: 'THE BASICS', t: "YOU'RE IN", c: 'Two teams: Candy Cane and Mistletoe. They take turns seeking and hiding.', body: () => `<div class="role hider" style="flex-direction:column;gap:12px;padding:22px">${face(110)}<p class="label" style="color:var(--bg)">TEAM MISTLETOE</p><h1 style="font-size:40px">${esc(me.name.toUpperCase())}</h1><h1 style="font-size:22px">HIDER</h1></div>` },
    { sec: 'THE BASICS', t: 'SAFETY FIRST', c: 'Before every round, everyone sees the rules.', body: () => `<div class="card"><p class="soft">Stay off the streets. No climbing. Stay away from the water. Gentle tags only. Keep it quiet, there are houses next door.</p><button class="btn" data-s="noop">GOT IT</button></div>` },
    { sec: 'THE BASICS', t: 'HIDE!', c: 'Hiders get 2 minutes. Seekers have to stay at the start, and hiders get warned if one leaves early. (Sped up.)', body: () => `<p class="timer" data-s="clk" style="font-size:64px">2:00</p><div data-s="go"></div>${btn('START HIDE TIME')}`, act: () => countdown('[data-s="clk"]', 120, 0, 30, () => { $('[data-s="go"]').innerHTML = `<div class="banner gold" style="justify-content:center;font-size:26px;font-family:var(--hd)">SEEKERS GO!</div>`; FX.play('ding'); }) },
    { sec: 'THE BASICS', t: 'THE GAME SCREEN', c: 'One timer, synced on every phone. 15-minute rounds. You always see who is left and who is in jail.', body: () => `<div class="role hider"><div><p class="label" style="color:var(--bg)">TEAM MISTLETOE</p><h1>HIDER</h1></div></div><div class="card" style="align-items:center"><p class="label cyan">TIME LEFT</p><p class="timer">11:59</p></div><div class="grid2"><div class="stat"><span class="label">HIDERS LEFT</span><b style="color:var(--mint)">4/5</b></div><div class="stat"><span class="label">IN JAIL</span><b style="color:var(--coral)">1</b></div></div>` },
    // ---------- getting caught ----------
    { sec: 'GETTING CAUGHT', t: 'DID JERAN TAG YOU?', c: "After a tag, the hider's phone asks. No answer in 30 seconds counts as caught.", body: () => `<div class="card" style="border-color:var(--coral);text-align:center"><p class="big">DID JERAN<br>TAG YOU?</p><p class="count" data-s="clk">30</p><div class="grid2"><button class="btn coral" data-s="yeah">YEAH</button><button class="btn ghost" data-s="nope">NOPE</button></div></div><p class="soft" data-s="out" style="text-align:center"></p>`, enter: () => { let v = 30; every(() => { v = Math.max(0, v - 1); if ($('[data-s="clk"]')) $('[data-s="clk"]').textContent = v; }, 200); } },
    { sec: 'GETTING CAUGHT', t: 'THE FALLEN', c: 'When anyone gets caught, the cannon fires and their face shows up in the night sky on every phone. Like the tributes in the Hunger Games.', body: () => btn('PLAY IT'), act: () => FX.fallen({ name: esc(me.name.toUpperCase()), by: esc(rnd(friends)), avatar: me.avatar, initials: esc(me.name[0]), team: 'TEAM MISTLETOE', round: 2 }) },
    { sec: 'GETTING CAUGHT', t: 'JAIL', c: 'Caught? Wait at jail. A teammate can tag you out, but they have to be at the jail, and each hider only gets 1 jailbreak per round. Tap I Got Freed and they confirm.', body: () => `<div class="card" style="text-align:center;border-color:var(--coral)"><p class="big">IN JAIL</p><p class="soft">Wait at jail. A teammate can tag you out.</p></div><div data-s="out"></div>${btn('I GOT FREED', 'mint')}`, act: () => { $('[data-s="out"]').innerHTML = `<div class="banner cyan">Waiting for Tami to confirm...</div>`; later(() => { $('[data-s="out"]').innerHTML = `<div class="banner gold" style="font-size:22px;justify-content:center">TAMI FREED YOU! RUN!</div>`; FX.play('ding'); }, 1600); } },
    { sec: 'GETTING CAUGHT', t: 'POKE A SEEKER', c: "Want to switch sides? Poke a seeker to negotiate. They don't know who poked them. You only get their first letter.", body: () => `<div class="grid2">${[1, 2, 3, 4, 5].map((n) => `<button class="chip" style="justify-content:center;font-family:var(--hd);font-size:18px" data-s="poke" data-n="${n}">SEEKER ${n}</button>`).join('')}</div><p data-s="out" class="soft" style="text-align:center;font-size:20px"></p>` },
    { sec: 'GETTING CAUGHT', t: 'RECRUITED', c: 'Seekers can recruit prisoners. Jail locks for 1 minute, they take a selfie together, and you switch teams.', body: () => `<div data-s="out"><div class="role hider" style="flex-direction:column;gap:10px;padding:18px">${face(90)}<h1 style="font-size:24px">HIDER (IN JAIL)</h1></div></div>${btn('GET RECRUITED')}`, act: () => { $('[data-s="out"]').innerHTML = `<div class="role seeker" style="flex-direction:column;gap:10px;padding:18px">${face(90)}<p class="label" style="color:var(--bg)">TEAM CANDY CANE</p><h1 style="font-size:28px">YOU'RE A SEEKER NOW</h1></div>`; FX.play('ding'); } },
    // ---------- perks ----------
    { sec: 'PERKS', t: 'SPIN FOR PERKS', c: 'Take a selfie, spin the slot machine, get a power. Hold one at a time, spin again every 2 minutes.', body: () => btn('SPIN THE WHEEL'), act: () => { const w = Math.random() < 0.5 ? 'hider' : 'seeker'; PU.showReel(w, P.pick(w === 'hider' ? P.HIDER_WHEEL : P.SEEKER_WHEEL)); } },
    { sec: 'SEEKER PERK', t: 'RADAR', c: 'Shows every hider on a radar for 10 seconds.', body: () => `<div data-s="out"></div>${btn('SCAN')}`, act: () => { $('[data-s="out"]').innerHTML = `<p class="big">SCANNING...</p><p class="count" data-s="clk">5</p>`; let v = 5; every(() => { v--; if (v > 0) { $('[data-s="clk"]').textContent = v; return; } clear(); $('[data-s="out"]').innerHTML = radar([{ x: -40, y: -50, n: 'Tami · 56m' }, { x: 55, y: 20, n: 'Alisson · 73m' }, { x: -20, y: 70, n: 'Short Brian · 110m' }], 'var(--mint)'); FX.play('ding'); }, 500); } },
    { sec: 'SEEKER PERK', t: 'COMPASS', c: 'An arrow points at the closest hider for 20 seconds. Gets real close? It says VERY CLOSE.', body: () => `<div style="width:220px;height:220px;align-self:center;border-radius:50%;background:#1B1638;border:4px solid #3A3270;display:flex;align-items:center;justify-content:center"><svg data-s="arrow" width="150" height="150" viewBox="0 0 100 100" style="transition:transform .6s"><path d="M50 8 L66 52 L54 48 L54 82 L46 82 L46 48 L34 52 Z" fill="#FFD23F" stroke="#000" stroke-width="3" stroke-linejoin="round"></path></svg></div><p class="big" data-s="dist" style="color:var(--mint)">~80 M</p>${btn('START COMPASS')}`, act: () => { let d = 80, a = 30; every(() => { d -= 7; a += (Math.random() - 0.5) * 40; $('[data-s="arrow"]').style.transform = `rotate(${a}deg)`; $('[data-s="dist"]').textContent = d < 15 ? 'VERY CLOSE' : `~${d} M`; if (d < 15) clear(); }, 450); } },
    { sec: 'SEEKER PERK', t: 'HOT & COLD', c: '30 seconds of hot or cold as you get closer to a hider.', body: () => `<div class="banner cyan" data-s="hc" style="justify-content:center;font-family:var(--hd);font-size:34px;min-height:90px">COLD</div>${btn('WALK CLOSER')}`, act: () => { const st = [['COLD', 'cyan'], ['COOL', 'cyan'], ['WARM', 'gold'], ['HOT', 'red'], ['BURNING!!', 'red']]; let k = 0; every(() => { k++; const el = $('[data-s="hc"]'); el.textContent = st[k][0]; el.className = 'banner ' + st[k][1]; if (k >= 4) clear(); }, 700); } },
    { sec: 'SEEKER PERK', t: 'JINGLE BELLS', c: "A random hider's phone blasts Jingle Bells and flashes. Good luck hiding.", body: () => `<div data-s="out"></div>${btn('RING IT')}`, act: () => { $('[data-s="out"]').innerHTML = `<div class="card flash" style="text-align:center"><p class="big" style="font-size:44px">HO HO HO!</p></div>`; FX.play('jingle'); later(() => { $('[data-s="out"]').innerHTML = ''; }, 6000); } },
    { sec: 'SEEKER PERK', t: 'JAMMER', c: "Hiders can't spin or use perks for a whole minute.", body: () => `<div data-s="out"><div class="card dash"><button class="btn">SELFIE · SPIN</button></div></div>${btn('JAM THEM', 'coral')}`, act: () => { $('[data-s="out"]').innerHTML = `<div class="banner red" style="justify-content:space-between">PERKS JAMMED <span data-s="clk">1:00</span></div><div class="card dash"><button class="btn ghost" disabled>PERKS JAMMED!</button></div>`; countdown('[data-s="clk"]', 60, 0, 60); } },
    { sec: 'SEEKER PERK', t: 'THE GAS', c: 'The safe zone slowly shrinks for everyone. Green is gas, red dot is you. (Sped up.)', body: () => `<div data-s="out"></div>${btn('RELEASE THE GAS')}`, act: () => { $('[data-s="out"]').innerHTML = FX.gasMapHtml(JOINVILLE.zone, Date.now() + 8000, 0, 0.75, { dur: 7, jail: JOINVILLE.jail }); FX.updateGasMap({ lat: JOINVILLE.jail.lat + 0.0002, lng: JOINVILLE.jail.lng + 0.0008 }); } },
    { sec: 'BACKFIRE', t: 'SNOWED IN', c: "Bad luck on the wheel: the seeker is frozen for 15 seconds, and the hiders get told.", body: () => `<div class="card" style="text-align:center;border-color:var(--cyan)"><p class="label cyan">BACKFIRE</p><p class="big">SNOWED IN</p><p class="timer" data-s="clk">0:15</p></div>${btn('FREEZE')}`, act: () => countdown('[data-s="clk"]', 15, 0, 250) },
    { sec: 'BACKFIRE', t: 'NO CHEATING', c: 'Frozen and try to sneak away? The GPS catches your phone moving.', body: () => `<div data-s="out"></div>${btn('TRY TO SNEAK AWAY')}`, act: () => { $('[data-s="out"]').innerHTML = red('MOVEMENT DETECTED', 'CHEATER!', 'STAY STILL.'); FX.play('alarm'); } },
    { sec: 'HIDER PERK', t: 'INVULNERABILITY', c: "20 seconds where tags don't count. If a seeker is close when it hits 1, it freezes there.", body: () => `<div class="card" style="text-align:center;border-color:var(--cyan)"><p class="label cyan" data-s="st">INVULNERABLE</p><p class="timer" data-s="clk">0:20</p></div>${btn('GO INVISIBLE')}`, act: () => countdown('[data-s="clk"]', 20, 1, 150, () => { $('[data-s="st"]').textContent = 'FROZEN: A SEEKER IS CLOSE'; }) },
    { sec: 'HIDER PERK', t: 'GHOST MODE', c: 'When a seeker scans with Radar, you get 5 seconds to hide. Too slow? Revealed.', body: () => `<div data-s="out"></div>${btn('A SEEKER SCANS...', 'coral')}`, act: () => {
      $('[data-s="out"]').innerHTML = `<div class="card" style="text-align:center;border-color:var(--coral)"><p class="big" style="font-size:24px">A SEEKER IS SCANNING FOR YOUR LOCATION!</p><p class="count" data-s="clk">5</p><button class="btn coral" data-s="ghost">USE GHOST MODE</button></div>`;
      let v = 5; every(() => { v--; if (v > 0) { if ($('[data-s="clk"]')) $('[data-s="clk"]').textContent = v; return; } clear(); const k = catN++ % 3; $('[data-s="out"]').innerHTML = red('TOO SLOW', "YOU'VE BEEN REVEALED", '', FX.catSvg(k, 130)); FX.play('reveal'); }, 1000);
    } },
    { sec: 'HIDER PERK', t: 'SEEKER SIGHT', c: 'See where every seeker is.', body: () => `<div data-s="out"></div>${btn('LOOK')}`, act: () => { $('[data-s="out"]').innerHTML = radar([{ x: 30, y: -60, n: 'Jeran · 38m' }, { x: -55, y: 10, n: 'Miles · 65m' }, { x: 40, y: 60, n: 'Massion · 119m' }], 'var(--coral)'); } },
    { sec: 'HIDER PERK', t: 'CLOSEST SEEKER', c: 'Within 30 m (about 100 ft) you see the closest seeker\'s exact spot, and they get told. Farther away, you only get a circle they\'re somewhere in.', body: () => `<div data-s="out"></div><div class="grid2">${btn('SEEKER FAR AWAY')}<button class="btn coral" data-s="act2">SEEKER CLOSE</button></div>`, act: () => { const j = JOINVILLE.jail, mLat = 1 / 111320; $('[data-s="out"]').innerHTML = FX.parkMapHtml({ zone: JOINVILLE.zone, jail: j, me: { lat: j.lat - 40 * mLat, lng: j.lng }, color: '#FF6B6B', W: 300, H: 280, areas: [{ lat: j.lat + 55 * mLat, lng: j.lng + 0.0004, r: 45, label: 'SEEKER IN HERE' }] }) + '<p class="soft" style="margin:0">More than 30 m away: just a circle. They don\'t know you looked.</p>'; }, act2: () => { const j = JOINVILLE.jail, mLat = 1 / 111320; $('[data-s="out"]').innerHTML = FX.parkMapHtml({ zone: JOINVILLE.zone, jail: j, me: { lat: j.lat - 40 * mLat, lng: j.lng }, color: '#FF6B6B', W: 300, H: 280, pts: [{ lat: j.lat - 18 * mLat, lng: j.lng + 0.00012, name: 'Jeran', dist: 23 }] }) + '<div class="banner red" style="justify-content:center">Jeran\'s phone: YOUR SPOT WAS REVEALED</div>'; FX.play('reveal'); } },
    { sec: 'HIDER PERK', t: 'HOT FEET', c: 'Your zone gets way bigger for 2 minutes. Then gas fills it back in. (Sped up.)', body: () => `<div data-s="out"></div>${btn('USE HOT FEET')}`, act: () => { const t = Date.now(), e = { t, until: t + 10000 }; const draw = () => { $('[data-s="out"]').innerHTML = FX.hotFeetMapHtml(JOINVILLE.zone, e, Date.now(), 4000, { dur: 6, jail: JOINVILLE.jail }); FX.updateGasMap({ lat: JOINVILLE.jail.lat + 0.0003, lng: JOINVILLE.jail.lng + 0.0011 }); }; draw(); later(draw, 4000); } },
    { sec: 'BACKFIRE', t: 'EXPOSED / REVEALED', c: 'Bad spin (5%)? EXPOSED: your whole screen flashes red, a fat cat is disappointed in you, and seekers see your spot for 8 seconds.', body: () => `<div data-s="out"></div>${btn('GET REVEALED')}`, act: () => { const k = catN++ % 3; $('[data-s="out"]').innerHTML = red('BACKFIRE', 'YOU GOT EXPOSED', '', `${FX.catSvg(k, 160)}<p class="label" style="color:#fff">${FX.CATS[k].name} IS DISAPPOINTED IN YOU</p>`); FX.play('reveal'); } },
    // ---------- rules ----------
    { sec: 'THE RULES', t: 'NO CAMPING', c: 'Seeker in the yellow jail area for 3 minutes gets a jail check: All good, or Doing my own thing. Red, or no answer in 1:30, frees everyone in jail, freezes them, and every phone calls them out.', body: () => `<div data-s="out"></div>${btn('CATCH A CAMPER')}`, act: () => { $('[data-s="out"]').innerHTML = red('ALERT · ALERT · ALERT', `${esc(rnd(friends).toUpperCase())} IS BEING A LITTLE BITCH`, 'Camped the jail. Frozen for 20 seconds.'); FX.play('alarm'); } },
    { sec: 'THE RULES', t: 'EMERGENCY STOP', c: 'Anyone can stop the game, but it takes 4 confirmations. Everyone sees who did it.', body: () => `<div data-s="out"></div>${btn('STOP THE GAME', 'coral')}`, act: () => {
      const qs = ['Stop the round for everyone?', 'Are you sure?', 'Are you triple sure?', "You're not just fat-fingering this, right?"]; let k = 0;
      const ask = () => { $('[data-s="out"]').innerHTML = k < 4 ? `<div class="card" style="text-align:center;border-color:var(--coral)"><p class="label coral">EMERGENCY STOP ${k + 1}/4</p><p class="big" style="font-size:22px">${qs[k]}</p><button class="btn coral" data-s="stopnext">YES</button></div>` : `<div class="banner red" style="justify-content:center">${esc(me.name)} stopped the game</div>`; };
      ask(); root._stop = () => { k++; ask(); };
    } },
    { sec: 'THE RULES', t: 'SILENT HIDERS', c: "Hiders' phones stay silent so they never give away their spot. Except Jingle Bells, the cannon, and getting revealed.", body: () => `<p class="big" style="font-size:80px">🤫</p>` },
    // ---------- end of night ----------
    { sec: 'END OF THE NIGHT', t: 'HIGH SCORES', c: 'Points for catches, rescues, recruits and surviving. Top 4 plus awards.', body: () => `<div class="list">${[me.name, 'Jeran', 'Tall Brian', 'Esiake'].map((n, k) => `<div class="score ${k === 0 ? 'first' : ''}"><span class="n">${['1ST', '2ND', '3RD', '4TH'][k]}</span><span class="who">${esc(n.toUpperCase())}</span><span class="pts">${[48, 41, 37, 33][k]}</span></div>`).join('')}</div><div class="grid2"><div class="award"><span class="label gold">BLOODHOUND</span><b>Jeran</b><span>Most catches</span></div><div class="award"><span class="label gold">GHOST</span><b>${esc(me.name)}</b><span>Dodged Radar</span></div></div>` },
    { sec: 'END OF THE NIGHT', t: 'SELFIE ALBUM', c: 'Every selfie from the night gets saved to laugh at later.', body: () => `<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px">${[0, 1, 2, 3, 4, 5].map((k) => k === 0 ? `<div style="aspect-ratio:3/4;overflow:hidden;border-radius:6px;border:2px solid var(--line)">${me.avatar ? `<img src="${me.avatar}" style="width:100%;height:100%;object-fit:cover">` : ''}</div>` : `<div style="aspect-ratio:3/4;border-radius:6px;border:2px solid var(--line);background:${['#FF6B6B', '#5EE6A8', '#4CC9F0', '#FFD23F', '#B892FF'][k - 1]}"></div>`).join('')}</div>` },
    { sec: 'SEE YOU THERE', t: 'SEE YOU WEDNESDAY', c: 'Charge your phone. Wear your glow sticks.', body: () => `<div style="align-self:center">${face(130)}</div><h1 class="logo" style="font-size:40px">DEC 23</h1><button class="btn ghost" data-s="restart">WATCH AGAIN</button>` },
  ];

  const root = document.getElementById('app');
  document.body.classList.add('storymode');
  function show(n) {
    clear(); i = Math.max(0, Math.min(SLIDES.length - 1, n));
    const s = SLIDES[i];
    root.innerHTML = `<div class="story">
      <div class="bars">${SLIDES.map((_, k) => `<i class="${k < i ? 'done' : k === i ? 'on' : ''}"></i>`).join('')}</div>
      <div class="story-text"><p class="label cyan">${s.sec} · ${i + 1}/${SLIDES.length}</p><h1>${s.t}</h1><p>${s.c}</p></div>
      <div class="story-body">${s.body()}</div>
      <p class="label" style="text-align:center;opacity:.7">${s.tip || 'TAP THE RIGHT SIDE FOR NEXT · LEFT TO GO BACK'}</p>
      <div class="tapzone left" data-s="back" aria-label="Back"></div><div class="tapzone right" data-s="next" aria-label="Next"></div></div>`;
    if (s.enter) s.enter();
  }
  root.onclick = async (ev) => {
    FX.unlockSound();
    const b = ev.target.closest('[data-s]'); if (!b) return;
    const a = b.dataset.s, s = SLIDES[i];
    if (a === 'next') return show(i + 1);
    if (a === 'back') return show(i - 1);
    if (a === 'restart') return show(0);
    if (a === 'name') { me.name = b.dataset.n; toast(`Hi ${me.name}!`); return show(i); }
    if (a === 'poke') { const nm = friends[(+b.dataset.n - 1) % friends.length]; $('[data-s="out"]').innerHTML = `You poked Seeker ${b.dataset.n}: it's <b>${esc(nm[0])}</b><span class="blurname">${esc(nm.slice(1))}</span>!`; FX.play('ding'); return; }
    if (a === 'yeah') { clear(); FX.fallen({ name: esc(me.name.toUpperCase()), by: 'Jeran', avatar: me.avatar, initials: esc(me.name[0]), team: 'TEAM MISTLETOE', round: 2 }); return; }
    if (a === 'nope') { clear(); $('[data-s="out"]').textContent = "Okay... Jeran says you're lying. Everyone's watching."; return; }
    if (a === 'ghost') { clear(); $('[data-s="out"]').innerHTML = `<div class="banner gold" style="justify-content:center;font-size:22px">GHOST MODE! You stayed hidden. +2</div>`; FX.play('ding'); return; }
    if (a === 'stopnext') { root._stop && root._stop(); return; }
    if (a === 'do' && s.act) s.act();
    if (a === 'act2' && s.act2) s.act2();
  };
  show(0);
}
