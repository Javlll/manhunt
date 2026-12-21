// Keeps every phone on the newest version. Checks when the app opens, when it comes back to the screen,
// and once a minute. Never reloads during a round or while the camera, chat, map or album is open.
export const VERSION = +((document.querySelector('script[src*="app.js?v="]')?.getAttribute('src') || '').match(/v=(\d+)/) || [])[1] || 0;

export function startUpdater(isBusy) {
  if (!VERSION) return; // local copy without version numbers
  let newest = VERSION, checking = false;
  const apply = () => {
    if (newest <= VERSION || isBusy()) return;
    // at most one reload per version every 45 s, so a half-finished upload can't loop
    let last = 0; const k = 'mh-upd-' + newest;
    try { last = +(sessionStorage.getItem(k) || 0); } catch (e) { return; }
    if (Date.now() - last < 45000) return;
    try { sessionStorage.setItem(k, String(Date.now())); } catch (e) { return; }
    const u = new URL(location.href); u.searchParams.set('u', newest); u.searchParams.delete('v');
    location.replace(u.href);
  };
  const check = async () => {
    if (checking || document.hidden) return;
    checking = true;
    try {
      const t = await (await fetch('./index.html?nc=' + Date.now(), { cache: 'no-store' })).text();
      const v = +(t.match(/app\.js\?v=(\d+)/) || [])[1] || 0;
      if (v > newest) newest = v;
    } catch (e) {} finally { checking = false; }
    apply();
  };
  check();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  setInterval(check, 60000);
  setInterval(apply, 5000);
}
