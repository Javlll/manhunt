// Data layer. The game engine only talks to this small API, so the same engine
// runs on real Firebase (phones) and on an in-memory copy (the simulation).
//   get(path) set(path,v) update(path,obj) push(path,v)->key remove(path)
//   tx(path, fn)->{committed,value}  on(path, cb)->unsubscribe  now()  onDisconnectSet(path,v)

// ---------- in-memory backend (simulation + offline tests) ----------
export function memoryDB(opts = {}) {
  let root = {};
  let clock = opts.clock || (() => Date.now());
  const subs = new Set();
  let keyN = 0;
  const parts = (p) => p.split('/').filter(Boolean);
  const clone = (v) => (v === undefined ? null : JSON.parse(JSON.stringify(v)));
  function read(p) {
    let cur = root;
    for (const k of parts(p)) { if (cur == null || typeof cur !== 'object') return null; cur = cur[k]; }
    return cur === undefined ? null : clone(cur);
  }
  function write(p, v) {
    const ks = parts(p);
    if (!ks.length) { root = clone(v) || {}; return; }
    let cur = root;
    for (let i = 0; i < ks.length - 1; i++) {
      if (cur[ks[i]] == null || typeof cur[ks[i]] !== 'object') cur[ks[i]] = {};
      cur = cur[ks[i]];
    }
    const last = ks[ks.length - 1];
    if (v === null || v === undefined) delete cur[last]; else cur[last] = clone(v);
  }
  function notify() { for (const s of [...subs]) s.cb(read(s.path)); }
  const api = {
    kind: 'memory',
    async get(p) { return read(p); },
    async set(p, v) { write(p, v); notify(); },
    async update(p, obj) { for (const [k, v] of Object.entries(obj)) write(p + '/' + k, v); notify(); },
    async push(p, v) { const k = 'k' + String(++keyN).padStart(6, '0'); write(p + '/' + k, v); notify(); return k; },
    async remove(p) { write(p, null); notify(); },
    async tx(p, fn) {
      const out = fn(read(p));
      if (out === undefined) return { committed: false, value: read(p) };
      write(p, out); notify();
      return { committed: true, value: read(p) };
    },
    on(p, cb) { const s = { path: p, cb }; subs.add(s); cb(read(p)); return () => subs.delete(s); },
    now() { return clock(); },
    setClock(fn) { clock = fn; },
    onDisconnectSet() {},
    dump() { return clone(root); },
  };
  return api;
}

// ---------- Firebase backend (real phones) ----------
export async function firebaseDB(config) {
  const V = '10.12.2';
  const appM = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-app.js`);
  const dbM = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-database.js`);
  const authM = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-auth.js`);
  const app = appM.initializeApp(config);
  const auth = authM.getAuth(app);
  const cred = await authM.signInAnonymously(auth);
  const db = dbM.getDatabase(app);
  let offset = 0;
  dbM.onValue(dbM.ref(db, '.info/serverTimeOffset'), (s) => { offset = s.val() || 0; });
  const r = (p) => dbM.ref(db, p);
  return {
    kind: 'firebase',
    uid: cred.user.uid,
    async get(p) { const s = await dbM.get(r(p)); return s.exists() ? s.val() : null; },
    async set(p, v) { await dbM.set(r(p), v); },
    async update(p, obj) { await dbM.update(r(p), obj); },
    async push(p, v) { const k = dbM.push(r(p)); await dbM.set(k, v); return k.key; },
    async remove(p) { await dbM.remove(r(p)); },
    async tx(p, fn) {
      // Firebase may first call with null when it has no local copy. Aborting then would
      // skip the real check, so we send null back and let the server retry with the real value.
      let changed = false;
      const res = await dbM.runTransaction(r(p), (cur) => {
        const v = fn(cur);
        if (v === undefined) { changed = false; return cur === null ? null : undefined; }
        changed = true; return v;
      }, { applyLocally: false });
      return { committed: res.committed && changed, value: res.snapshot.val() };
    },
    on(p, cb) { return dbM.onValue(r(p), (s) => cb(s.val())); },
    now() { return Date.now() + offset; },
    // big files (beta videos). Goes over its own connection, so uploads never slow down GPS or catches
    files: (() => {
      let st = null;
      const mod = async () => { if (!st) { const m = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-storage.js`); const s = m.getStorage(app); s.maxUploadRetryTime = 120000; st = { m, s }; } return st; };
      return {
        async put(path, blob, onPct) {
          const { m, s } = await mod(), t = m.uploadBytesResumable(m.ref(s, path), blob, { contentType: blob.type || 'video/mp4' });
          await new Promise((res, rej) => t.on('state_changed', (x) => onPct?.(Math.round((x.bytesTransferred / (x.totalBytes || 1)) * 100)), rej, res));
        },
        async url(path) { const { m, s } = await mod(); return m.getDownloadURL(m.ref(s, path)); },
      };
    })(),
    onDisconnectSet(p, v) { dbM.onDisconnect(r(p)).set(v); },
  };
}
