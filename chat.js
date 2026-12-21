// Party chat. Names show only the first letter, the rest is blurred.
// One public chat: everyone in the room sees every message.
let H = null; // { S, esc, nameOf, myState, toast }
export function initChat(h) { H = h; }

const MAX = 140;
export async function sendChat(db, code, pid, text, to) {
  const t = String(text || '').trim().slice(0, MAX);
  if (!t) return false;
  await db.push(`rooms/${code}/chat`, { by: pid, text: t, t: db.now(), to: 'all' });
  return true;
}

function msgs() {
  return Object.values(H.S.room?.chat || {}).filter((m) => !m.to || m.to === 'all').sort((a, b) => a.t - b.t).slice(-60);
}
function who(pid) {
  if (pid === H.S.pid) return '<b class="you">You</b>';
  const n = H.nameOf(pid) || '?';
  return `<b>${H.esc(n[0])}</b><span class="blurname">${H.esc(n.slice(1) || '•')}</span>`;
}
function line(m) {
  return `<p class="chat-line">${who(m.by)}: ${H.esc(m.text)}</p>`;
}

// small preview under the game feed
export function chatPreviewHtml() {
  const S = H.S, list = msgs();
  const seen = S.chatSeen || 0, fresh = list.filter((m) => m.t > seen && m.by !== S.pid).length;
  return `<div class="chat-prev">${list.slice(-2).map(line).join('') || '<p class="muted" style="margin:0">No messages yet.</p>'}
    <button class="btn ghost sm" data-act="chat-open">CHAT${fresh ? ` · ${fresh} NEW` : ''}</button></div>`;
}

// full chat in the overlay (not redrawn by the game screen, so typing isn't wiped)
export function openChat() {
  const S = H.S, L = document.getElementById('layer');
  S.chatOpen = true;
  L.hidden = false;
  L.innerHTML = `<div class="card chat">
    <div class="row between"><p class="label cyan">CHAT</p><button class="link" data-ch="close">Back to the game</button></div>
    <div class="chat-list" id="chat-list"></div>
    <p class="muted" style="margin:0">Everyone sees these, seekers too. Names are blurred.</p>
    <form class="row" id="chat-form" style="gap:8px"><input id="chat-in" class="field" maxlength="${MAX}" placeholder="Say something..." autocomplete="off" style="flex:1;height:44px">
      <button class="btn sm" style="width:auto;padding:0 16px">SEND</button></form></div>`;
  refreshChat(true);
  L.onclick = (ev) => {
    const b = ev.target.closest('[data-ch]'); if (!b) return;
    const a = b.dataset.ch;
    if (a === 'close') closeChat();
  };
  document.getElementById('chat-form').onsubmit = async (ev) => {
    ev.preventDefault();
    const inp = document.getElementById('chat-in');
    if (Date.now() - (S.chatLast || 0) < 1500) { H.toast('Slow down a little'); return; }
    S.chatLast = Date.now();
    const ok = await sendChat(S.db, S.code, S.pid, inp.value).catch(() => false);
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
  const list = msgs();
  const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
  el.innerHTML = list.map(line).join('') || '<p class="muted">No messages yet. Say hi.</p>';
  if (scroll || atBottom) el.scrollTop = el.scrollHeight;
  S.chatSeen = Date.now();
}
