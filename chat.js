// Party chat. Names show only the first letter, the rest is blurred.
// ALL = everyone in the room. TEAM = only your current team (seekers or hiders).
let H = null; // { S, esc, nameOf, myState, toast }
export function initChat(h) { H = h; }

const MAX = 140;
export async function sendChat(db, code, pid, text, to) {
  const t = String(text || '').trim().slice(0, MAX);
  if (!t) return false;
  await db.push(`rooms/${code}/chat`, { by: pid, text: t, t: db.now(), to: to || 'all' });
  return true;
}

function myTeam() { const st = H.myState(); return st?.role === 'seeker' || st?.role === 'hider' ? st.role : null; }
function visible(m) { return m.to === 'all' || (m.to && m.to === myTeam()); }
function msgs(tab) {
  const all = Object.values(H.S.room?.chat || {}).filter(visible).sort((a, b) => a.t - b.t);
  return (tab === 'team' ? all.filter((m) => m.to !== 'all') : all).slice(-60);
}
function who(pid) {
  if (pid === H.S.pid) return '<b class="you">You</b>';
  const n = H.nameOf(pid) || '?';
  return `<b>${H.esc(n[0])}</b><span class="blurname">${H.esc(n.slice(1) || '•')}</span>`;
}
function line(m) {
  const tag = m.to !== 'all' ? `<span class="chat-tag ${m.to}">${m.to === 'seeker' ? 'SEEKERS' : 'HIDERS'}</span>` : '';
  return `<p class="chat-line">${tag}${who(m.by)}: ${H.esc(m.text)}</p>`;
}

// small preview under the game feed
export function chatPreviewHtml() {
  const S = H.S, list = msgs('all');
  const seen = S.chatSeen || 0, fresh = list.filter((m) => m.t > seen && m.by !== S.pid).length;
  return `<div class="chat-prev">${list.slice(-2).map(line).join('') || '<p class="muted" style="margin:0">No messages yet.</p>'}
    <button class="btn ghost sm" data-act="chat-open">CHAT${fresh ? ` · ${fresh} NEW` : ''}</button></div>`;
}

// full chat in the overlay (not redrawn by the game screen, so typing isn't wiped)
export function openChat() {
  const S = H.S, L = document.getElementById('layer');
  S.chatOpen = true; S.chatTab = S.chatTab || 'all';
  L.hidden = false;
  L.innerHTML = `<div class="card chat">
    <div class="row between"><p class="label cyan">CHAT</p><button class="link" data-ch="close">Back to the game</button></div>
    <div class="grid2"><button class="btn sm" data-ch="all">EVERYONE</button><button class="btn sm" data-ch="team">MY TEAM</button></div>
    <div class="chat-list" id="chat-list"></div>
    <p class="muted" id="chat-note" style="margin:0"></p>
    <form class="row" id="chat-form" style="gap:8px"><input id="chat-in" class="field" maxlength="${MAX}" placeholder="Say something..." autocomplete="off" style="flex:1;height:44px">
      <button class="btn sm" style="width:auto;padding:0 16px">SEND</button></form></div>`;
  refreshChat(true);
  L.onclick = (ev) => {
    const b = ev.target.closest('[data-ch]'); if (!b) return;
    const a = b.dataset.ch;
    if (a === 'close') { closeChat(); return; }
    if (a === 'team' && !myTeam()) { H.toast('Teams start when the round starts'); return; }
    S.chatTab = a; refreshChat(true);
  };
  document.getElementById('chat-form').onsubmit = async (ev) => {
    ev.preventDefault();
    const inp = document.getElementById('chat-in');
    if (Date.now() - (S.chatLast || 0) < 1500) { H.toast('Slow down a little'); return; }
    const to = S.chatTab === 'team' ? myTeam() : 'all';
    if (S.chatTab === 'team' && !to) return;
    S.chatLast = Date.now();
    const ok = await sendChat(S.db, S.code, S.pid, inp.value, to).catch(() => false);
    if (ok) { inp.value = ''; inp.focus(); }
  };
}
export function closeChat() {
  const S = H.S, L = document.getElementById('layer');
  S.chatOpen = false; S.chatSeen = Date.now(); L.onclick = null; L.hidden = true; L.innerHTML = '';
}
export function refreshChat(scroll) {
  const S = H.S, el = document.getElementById('chat-list');
  if (!S.chatOpen || !el) return;
  document.querySelectorAll('[data-ch="all"],[data-ch="team"]').forEach((b) => b.classList.toggle('ghost', b.dataset.ch !== S.chatTab));
  const list = msgs(S.chatTab);
  const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
  el.innerHTML = list.map(line).join('') || '<p class="muted">No messages yet. Say hi.</p>';
  const note = document.getElementById('chat-note');
  if (note) note.textContent = S.chatTab === 'team' ? `Only your team sees these (${myTeam() === 'seeker' ? 'seekers' : 'hiders'}).` : 'Everyone sees these, seekers too. Names are blurred.';
  if (scroll || atBottom) el.scrollTop = el.scrollHeight;
  S.chatSeen = Date.now();
}
