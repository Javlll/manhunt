// Host-only zone + jail editor on a satellite map. Saves to the room (every phone updates live)
// and to this phone, so the next room Javi hosts starts with the same zone.
import { JOINVILLE, zoneStatus, distM, JAIL_RADIUS_M, campArea } from './geo.js?v=35';

const LS = 'mh-zone';
export function savedZone() {
  try { const z = JSON.parse(localStorage.getItem(LS) || 'null'); if (z && z.zone?.length >= 3 && z.jail) return z; } catch (e) {}
  return null;
}

let leafletP = null;
export function loadLeaflet() {
  if (window.L) return Promise.resolve();
  if (leafletP) return leafletP;
  leafletP = new Promise((res, rej) => {
    const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'; document.head.appendChild(css);
    const s = document.createElement('script'); s.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'; s.onload = res; s.onerror = () => { leafletP = null; rej(new Error('Map did not load. Check signal and try again.')); }; document.head.appendChild(s);
  });
  return leafletP;
}

// put a new corner where it adds the least extra edge length
function insertPoint(poly, p) {
  let best = 0, bestCost = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const c = distM(a, p) + distM(p, b) - distM(a, b);
    if (c < bestCost) { bestCost = c; best = i + 1; }
  }
  const out = poly.slice(); out.splice(best, 0, p); return out;
}

export async function openZoneEditor(S, toast) {
  const L0 = document.getElementById('layer');
  const room = S.room || {};
  const E = {
    zone: (room.zone || JOINVILLE.zone).map((p) => ({ lat: p.lat, lng: p.lng })),
    jail: { r: JAIL_RADIUS_M, ...(room.jail || JOINVILLE.jail) },
    mode: 'move', dirty: false, history: [],
  };
  L0.hidden = false;
  L0.innerHTML = `<div class="card ze">
    <p class="label cyan">HOST ONLY · EDIT ZONE</p>
    <p class="soft ze-help">Drag the gold dots to move corners. Drag the blue jail. Yellow dashed = no-camping area. Blue dot = you.</p>
    <div id="ze-status" class="label gold">GETTING YOUR LOCATION…</div>
    <div id="ze-map"><p class="muted" style="padding:20px">Loading map…</p></div>
    <div class="grid2">
      <button class="btn ghost sm" data-ze="mode-move">MOVE</button>
      <button class="btn ghost sm" data-ze="mode-add">TAP MAP TO ADD</button>
      <button class="btn ghost sm" data-ze="mode-del">TAP DOT TO DELETE</button>
      <button class="btn ghost sm" data-ze="undo">UNDO</button>
    </div>
    <div class="ze-size"><label for="ze-r" class="label cyan">JAIL SIZE</label><input type="range" id="ze-r" min="8" max="50" step="1"><span id="ze-rv" class="label gold"></span></div>
    <button class="btn ghost sm" data-ze="corner-here">ADD CORNER WHERE I'M STANDING</button>
    <button class="btn ghost sm" data-ze="jail-here">MOVE JAIL TO WHERE I'M STANDING</button>
    <button class="btn" data-ze="save">SAVE ZONE</button>
    <div class="grid2"><button class="link" data-ze="reset">Reset to original</button><button class="link" data-ze="close">Close</button></div>
  </div>`;

  try { await loadLeaflet(); } catch (e) { document.getElementById('ze-map').innerHTML = `<p class="coral" style="padding:20px">${e.message}</p>`; }
  const Lf = window.L;
  let map = null, poly, jailC, jailM, meM, meC, campP, corners = [];
  const ll = (p) => [p.lat, p.lng];

  function snapshot() { E.history.push(JSON.stringify({ zone: E.zone, jail: E.jail })); if (E.history.length > 30) E.history.shift(); }
  let changed = () => { E.dirty = true; drawShape(); status(); };

  function drawShape() {
    if (!map) return;
    poly.setLatLngs(E.zone.map(ll));
    jailC.setLatLng(ll(E.jail)); jailC.setRadius(E.jail.r); jailM.setLatLng(ll(E.jail)); campP.setLatLngs(campArea(E.jail).map(ll));
    corners.forEach((m) => m.remove()); corners = [];
    E.zone.forEach((p, i) => {
      const m = Lf.marker(ll(p), {
        draggable: E.mode === 'move',
        icon: Lf.divIcon({ className: '', html: `<div class="ze-dot${E.mode === 'del' ? ' del' : ''}">${i + 1}</div>`, iconSize: [30, 30], iconAnchor: [15, 15] }),
      }).addTo(map);
      m.on('dragstart', snapshot);
      m.on('drag', (ev) => { const q = ev.target.getLatLng(); E.zone[i] = { lat: q.lat, lng: q.lng }; poly.setLatLngs(E.zone.map(ll)); });
      m.on('dragend', changed);
      m.on('click', () => {
        if (E.mode !== 'del') return;
        if (E.zone.length <= 3) { toast('A zone needs at least 3 corners'); return; }
        snapshot(); E.zone.splice(i, 1); changed();
      });
      corners.push(m);
    });
  }

  function status() {
    const el = document.getElementById('ze-status'); if (!el) return;
    document.querySelectorAll('[data-ze^="mode-"]').forEach((b) => b.classList.toggle('on', b.dataset.ze === 'mode-' + E.mode));
    const save = document.querySelector('[data-ze="save"]'); if (save) save.textContent = E.dirty ? 'SAVE ZONE (NOT SAVED YET)' : 'SAVE ZONE';
    if (!S.loc) { el.textContent = 'TURN ON LOCATION TO SEE YOURSELF'; el.className = 'label gold'; return; }
    const z = zoneStatus(S.loc, E.zone, S.loc.acc);
    const dj = Math.round(distM(S.loc, E.jail));
    const inJ = dj <= (E.jail.r || JAIL_RADIUS_M);
    el.textContent = `YOU: ${z === 'out' ? 'OUT OF ZONE' : 'IN ZONE'} · ${inJ ? 'IN JAIL' : `JAIL ${dj} M AWAY`} · GPS ±${Math.round(S.loc.acc || 0)} M`;
    el.className = 'label ' + (z === 'out' ? 'coral' : 'mint');
  }

  if (Lf) {
    const host = document.getElementById('ze-map'); host.innerHTML = '';
    map = Lf.map(host, { zoomControl: true, attributionControl: true });
    Lf.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 20, maxNativeZoom: 19, attribution: 'Imagery © Esri' }).addTo(map);
    poly = Lf.polygon(E.zone.map(ll), { color: '#FFD23F', weight: 4, fillColor: '#FFD23F', fillOpacity: 0.12 }).addTo(map);
    campP = Lf.polygon(campArea(E.jail).map(ll), { color: '#FFD23F', weight: 2, dashArray: '6 5', fillColor: '#FFD23F', fillOpacity: 0.18, interactive: false }).addTo(map);
    jailC = Lf.circle(ll(E.jail), { radius: E.jail.r, color: '#4CC9F0', weight: 3, fillColor: '#4CC9F0', fillOpacity: 0.3, interactive: false }).addTo(map);
    jailM = Lf.marker(ll(E.jail), { draggable: true, icon: Lf.divIcon({ className: '', html: '<div class="ze-jail">JAIL</div>', iconSize: [52, 26], iconAnchor: [26, 13] }) }).addTo(map);
    jailM.on('dragstart', snapshot);
    jailM.on('drag', (ev) => { const q = ev.target.getLatLng(); E.jail = { ...E.jail, lat: q.lat, lng: q.lng }; jailC.setLatLng(q); campP.setLatLngs(campArea(E.jail).map(ll)); });
    jailM.on('dragend', changed);
    map.on('click', (ev) => { if (E.mode !== 'add') return; snapshot(); E.zone = insertPoint(E.zone, { lat: ev.latlng.lat, lng: ev.latlng.lng }); changed(); });
    map.fitBounds(poly.getBounds(), { padding: [20, 20] });
    drawShape();
  }
  status();
  const rIn = document.getElementById('ze-r'), rV = document.getElementById('ze-rv');
  const showR = () => { rIn.value = Math.round(E.jail.r); rV.textContent = `${Math.round(E.jail.r)} M (~${Math.round(E.jail.r * 3.28)} FT)`; };
  showR();
  rIn.addEventListener('pointerdown', snapshot);
  rIn.addEventListener('input', () => { E.jail.r = +rIn.value; if (jailC) jailC.setRadius(E.jail.r); rV.textContent = `${E.jail.r} M (~${Math.round(E.jail.r * 3.28)} FT)`; E.dirty = true; status(); });
  const _changed = changed; changed = () => { _changed(); showR(); };

  const meTimer = setInterval(() => {
    if (!document.getElementById('ze-map')) { clearInterval(meTimer); return; }
    if (map && S.loc) {
      if (!meM) {
        meC = Lf.circle(ll(S.loc), { radius: S.loc.acc || 10, color: '#2E86FF', weight: 1, fillOpacity: 0.12, interactive: false }).addTo(map);
        meM = Lf.circleMarker(ll(S.loc), { radius: 8, color: '#fff', weight: 3, fillColor: '#2E86FF', fillOpacity: 1, interactive: false }).addTo(map);
      } else { meM.setLatLng(ll(S.loc)); meC.setLatLng(ll(S.loc)); meC.setRadius(S.loc.acc || 10); }
    }
    status();
  }, 1500);

  function close() { clearInterval(meTimer); if (map) map.remove(); L0.onclick = null; L0.hidden = true; L0.innerHTML = ''; }

  L0.onclick = async (ev) => {
    const b = ev.target.closest('[data-ze]'); if (!b) return;
    ev.stopPropagation();
    const a = b.dataset.ze;
    if (a === 'mode-move' || a === 'mode-add' || a === 'mode-del') { E.mode = a.slice(5); drawShape(); status(); toast(E.mode === 'add' ? 'Tap the map where you want a new corner' : E.mode === 'del' ? 'Tap a gold dot to delete it' : 'Drag dots to move them'); }
    else if (a === 'undo') { const h = E.history.pop(); if (!h) { toast('Nothing to undo'); return; } const o = JSON.parse(h); E.zone = o.zone; E.jail = o.jail; changed(); }
    else if (a === 'corner-here') { if (!S.loc) { toast('Turn on location first'); return; } snapshot(); E.zone = insertPoint(E.zone, { lat: S.loc.lat, lng: S.loc.lng }); changed(); toast('Corner added where you are'); }
    else if (a === 'jail-here') { if (!S.loc) { toast('Turn on location first'); return; } snapshot(); E.jail = { ...E.jail, lat: S.loc.lat, lng: S.loc.lng }; changed(); toast('Jail moved to you'); }
    else if (a === 'reset') { if (!confirmReset()) return; snapshot(); E.zone = JOINVILLE.zone.map((p) => ({ ...p })); E.jail = { r: JAIL_RADIUS_M, ...JOINVILLE.jail }; changed(); if (map) map.fitBounds(poly.getBounds(), { padding: [20, 20] }); }
    else if (a === 'save') {
      const zone = E.zone.map((p) => ({ lat: +p.lat.toFixed(6), lng: +p.lng.toFixed(6) }));
      const jail = { lat: +E.jail.lat.toFixed(6), lng: +E.jail.lng.toFixed(6), r: Math.round(E.jail.r || JAIL_RADIUS_M) };
      localStorage.setItem(LS, JSON.stringify({ zone, jail, t: Date.now() }));
      if (S.code && S.db) { await S.db.set(`rooms/${S.code}/zone`, zone); await S.db.set(`rooms/${S.code}/jail`, jail); }
      E.dirty = false; status(); toast('Zone saved. Every phone in the room has it now.');
    }
    else if (a === 'close') { if (E.dirty && !confirmLeave()) return; close(); }
  };
  // simple in-page confirms (no browser popups)
  function confirmReset() { if (b2('reset')) return true; toast('Tap "Reset to original" again to confirm'); return false; }
  function confirmLeave() { if (b2('leave')) return true; toast('Not saved! Tap Close again to leave without saving'); return false; }
  const armed = {};
  function b2(k) { const t = Date.now(); if (armed[k] && t - armed[k] < 4000) { armed[k] = 0; return true; } armed[k] = t; return false; }
}
