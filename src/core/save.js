// Save. Format: {v: G.VERSION, run, at}. Corrupt or wrong-version saves are cleared and load() returns null.
// Local store: localStorage when it works, otherwise an in-memory map (so a run still works within one visit).
// Remote mirror (optional): attachRemote({get, set, del}) keeps a copy in the viewer's account (claude.ai db),
// because localStorage inside the claude.ai frame may not survive closing the app on a phone.
(function () {
  let storage = null;
  let memory = null;
  function memStore() {
    if (!memory) {
      const m = {};
      memory = {
        getItem: (k) => (Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null),
        setItem: (k, v) => { m[k] = String(v); },
        removeItem: (k) => { delete m[k]; },
      };
    }
    return memory;
  }
  function store() {
    if (storage) return storage;
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        localStorage.setItem('__neon_probe', '1');
        localStorage.removeItem('__neon_probe');
        return localStorage;
      }
    } catch (e) {}
    return memStore();
  }
  function parse(raw) {
    if (raw == null) return null;
    try {
      const obj = JSON.parse(raw);
      if (obj && obj.v === G.VERSION && obj.run && typeof obj.run === 'object') return obj;
    } catch (e) {}
    return null;
  }

  // ---- remote mirror: one write at a time, latest value wins ----
  let remote = null;
  let pendingSet = false, pendingVal = null, writing = false;
  function pushRemote(raw) {
    if (!remote) return;
    pendingSet = true; pendingVal = raw;
    flush();
  }
  async function flush() {
    if (writing || !remote) return;
    writing = true;
    try {
      while (pendingSet) {
        const v = pendingVal;
        pendingSet = false;
        try { if (v === null) await remote.del(); else await remote.set(v); } catch (e) { /* offline or refused: local copy stays */ }
      }
    } finally { writing = false; }
  }

  // daily-1 (docs/design/daily.md §3.3, §6.1): a run with run.daily lives in its own slot DAILY_KEY, same format. It
  // never touches the normal slot nor the remote mirror (the cloud copy is the normal run's).
  function isDaily(run) { return !!(run && run.daily); }
  G.Save = {
    KEY: 'neon-run-v1',
    DAILY_KEY: 'neon-daily-run-v1',
    setStorage(s) { storage = s; },
    save(run) {
      const raw = JSON.stringify({ v: G.VERSION, run, at: Date.now() });
      const key = isDaily(run) ? G.Save.DAILY_KEY : G.Save.KEY;
      let ok = false;
      try { store().setItem(key, raw); ok = true; } catch (e) {
        try { memStore().setItem(key, raw); ok = true; } catch (e2) {}
      }
      if (!isDaily(run)) pushRemote(raw);
      return ok;
    },
    load() {
      const st = store();
      const raw = st.getItem(G.Save.KEY);
      if (raw == null) return null;
      const obj = parse(raw);
      if (obj) return obj.run;
      G.Save.clear();
      return null;
    },
    // clear(): the normal slot (and its remote copy), as before. clear(run): the slot of that run (a daily run: the daily
    // slot only, nothing remote).
    clear(run) {
      if (isDaily(run)) {
        try { store().removeItem(G.Save.DAILY_KEY); } catch (e) {}
        return;
      }
      try { store().removeItem(G.Save.KEY); } catch (e) {}
      pushRemote(null);
    },
    has() { return G.Save.load() !== null; },
    // the saved daily run (a corrupt / old-version one is dropped), or null
    loadDaily() {
      const st = store();
      const raw = st.getItem(G.Save.DAILY_KEY);
      if (raw == null) return null;
      const obj = parse(raw);
      if (obj && isDaily(obj.run)) return obj.run;
      try { st.removeItem(G.Save.DAILY_KEY); } catch (e) {}
      return null;
    },
    hasDaily() { return G.Save.loadDaily() !== null; },
    // remote = { get: async () => raw|null, set: async raw => void, del: async () => void }
    // Returns true when the remote copy was newer and has been restored locally.
    async attachRemote(r) {
      let remoteRaw = null;
      try { remoteRaw = await r.get(); } catch (e) { remoteRaw = null; }
      remote = r;
      const st = store();
      const local = parse(st.getItem(G.Save.KEY));
      const rem = parse(remoteRaw);
      if (rem && (!local || (rem.at || 0) > (local.at || 0))) {
        try { st.setItem(G.Save.KEY, remoteRaw); } catch (e) { memStore().setItem(G.Save.KEY, remoteRaw); }
        return true;
      }
      if (local && (!rem || (local.at || 0) > (rem.at || 0))) pushRemote(st.getItem(G.Save.KEY));
      return false;
    },
    get remoteAttached() { return !!remote; },
  };

  // ---- backup code (export / import between devices, e.g. claude.ai artifact -> home-screen app) ----
  // Code: 'NEON1.' + base64(UTF-8 JSON) + '.' + FNV-1a hex of the base64 part. Whitespace is ignored on import
  // (long-press copy can add line breaks). Payload:
  //   {app:'neon-mower', fmt:1, at, ver:G.VERSION, run:{v,run,at}|null, meta:<G.Meta data>|null, prefs:{key: raw}}
  // Import overwrites the run save and the prefs it carries; meta progress is merged as a union (G.Meta.merge), so an
  // import never takes unlocks away. Pure logic (no DOM): base64 / UTF-8 are done by hand so the harness can run it.
  const APP = 'neon-mower', FMT = 1, PREFIX = 'NEON1';
  // other small local keys worth carrying over: settings, run stats, audio mute / volume
  const PREF_KEYS = ['neon-settings-v1', 'neon-runstats-v1', 'neon-muted', 'neon-volume', 'neon-daily-v1'];
  // daily record (docs/design/daily.md 6.1): 16384-char cap, exported with open = null, merged on import (never overwritten)
  const DAILY_PREF = 'neon-daily-v1';
  const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  function utf8Bytes(s) {
    const enc = encodeURIComponent(s), out = [];
    for (let i = 0; i < enc.length; i++) {
      if (enc[i] === '%') { out.push(parseInt(enc.substr(i + 1, 2), 16)); i += 2; } else out.push(enc.charCodeAt(i));
    }
    return out;
  }
  function utf8String(bytes) {
    let s = '';
    for (const b of bytes) s += '%' + (b < 16 ? '0' : '') + b.toString(16);
    return decodeURIComponent(s); // throws URIError on bad UTF-8
  }
  function b64Encode(bytes) {
    let out = '';
    for (let i = 0; i < bytes.length; i += 3) {
      const a = bytes[i], b = bytes[i + 1], c = bytes[i + 2];
      const n = (a << 16) | ((b || 0) << 8) | (c || 0);
      out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (b === undefined ? '=' : B64[(n >> 6) & 63]) + (c === undefined ? '=' : B64[n & 63]);
    }
    return out;
  }
  function b64Decode(s) {
    if (s.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(s)) throw new Error('bad base64');
    const out = [];
    for (let i = 0; i < s.length; i += 4) {
      const c = [0, 1, 2, 3].map((k) => (s[i + k] === '=' ? 0 : B64.indexOf(s[i + k])));
      const n = (c[0] << 18) | (c[1] << 12) | (c[2] << 6) | c[3];
      out.push((n >> 16) & 255);
      if (s[i + 2] !== '=') out.push((n >> 8) & 255);
      if (s[i + 3] !== '=') out.push(n & 255);
    }
    return out;
  }
  function fnv(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return ('0000000' + (h >>> 0).toString(16)).slice(-8);
  }
  function plainObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function prefOk(key, raw) {
    if (typeof raw !== 'string' || raw.length > (key === DAILY_PREF ? 16384 : 4096)) return false;
    if (key === 'neon-muted') return raw === '0' || raw === '1';
    if (key === 'neon-volume') { const v = parseFloat(raw); return v >= 0 && v <= 1; }
    try { return plainObj(JSON.parse(raw)); } catch (e) { return false; }
  }
  function getRaw(k) { try { return store().getItem(k); } catch (e) { return null; } }
  function setRaw(k, v) { try { store().setItem(k, v); } catch (e) { try { memStore().setItem(k, v); } catch (e2) {} } }

  G.Save.Backup = {
    PREFIX, PREF_KEYS,
    // everything on this device worth moving -> payload object
    collect() {
      const run = parse(getRaw(G.Save.KEY));
      let meta = null;
      if (G.Meta) meta = JSON.parse(JSON.stringify(G.Meta.data));
      else { try { meta = JSON.parse(getRaw('neon-meta-v1')); } catch (e) { meta = null; } }
      const prefs = {};
      for (const k of PREF_KEYS) {
        let raw = getRaw(k);
        if (k === DAILY_PREF && raw != null) raw = G.DailyStore ? G.DailyStore.exportRaw(raw) : null;
        if (raw != null && prefOk(k, raw)) prefs[k] = raw;
      }
      return { app: APP, fmt: FMT, at: Date.now(), ver: G.VERSION, run: run || null, meta: plainObj(meta) ? meta : null, prefs };
    },
    encode(payload) {
      const body = b64Encode(utf8Bytes(JSON.stringify(payload)));
      return PREFIX + '.' + body + '.' + fnv(body);
    },
    exportCode() { return G.Save.Backup.encode(G.Save.Backup.collect()); },
    // code -> {ok:true, data, info} | {ok:false, error}. data is cleaned: run (null when missing or from another
    // save version: info.runSkipped), meta (sanitized), prefs (known keys with valid values only).
    decode(code) {
      const s = String(code == null ? '' : code).replace(/\s+/g, '');
      if (!s) return { ok: false, error: '没有粘贴任何文字' };
      const m = /^NEON1\.([A-Za-z0-9+/=]+)\.([0-9a-fA-F]{8})$/.exec(s);
      if (!m) return { ok: false, error: '这不是荣耀的传说的存档码（应以 NEON1. 开头），请完整复制后再粘贴' };
      if (fnv(m[1]) !== m[2].toLowerCase()) return { ok: false, error: '校验失败：存档码不完整或被改动，请重新完整复制' };
      let obj;
      try { obj = JSON.parse(utf8String(b64Decode(m[1]))); } catch (e) { return { ok: false, error: '存档码已损坏，无法读取' }; }
      if (!plainObj(obj) || obj.app !== APP) return { ok: false, error: '这不是荣耀的传说的存档码' };
      if (obj.fmt !== FMT) return { ok: false, error: '存档码来自不同版本的游戏，无法导入' };
      const data = { at: Number(obj.at) || 0, run: null, meta: null, prefs: {} };
      const info = { runSkipped: false, run: null, meta: null };
      if (obj.run != null) {
        const r = parse(JSON.stringify(obj.run));
        if (r) { data.run = r; info.run = { act: r.run.act, floor: r.run.floor || 0, hp: r.run.hp, maxHp: r.run.maxHp }; } else info.runSkipped = data.runSkipped = true;
      }
      if (obj.meta != null) {
        const mt = G.Meta ? G.Meta.parseRaw(obj.meta) : (plainObj(obj.meta) && obj.meta.v === 1 ? obj.meta : null);
        if (mt) {
          data.meta = mt;
          info.meta = { runs: mt.runs || 0, wins: mt.wins || 0, unlocked: Object.keys(mt.unlocked || {}).length + Object.keys(mt.relics || {}).length };
        }
      }
      if (plainObj(obj.prefs)) for (const k of PREF_KEYS) if (prefOk(k, obj.prefs[k])) data.prefs[k] = obj.prefs[k];
      return { ok: true, data, info };
    },
    // write a decoded backup (decode().data) to this device (and the cloud mirror when attached)
    apply(data) {
      if (!data) return false;
      if (data.run) {
        // re-stamped as the newest copy, so the cloud mirror (newest wins) does not bring an older run back
        const raw = JSON.stringify({ v: G.VERSION, run: data.run.run, at: Date.now() });
        setRaw(G.Save.KEY, raw);
        pushRemote(raw);
      } else if (!data.runSkipped) G.Save.clear();
      if (data.meta && G.Meta) {
        const merged = G.Meta.merge(G.Meta.data, data.meta);
        setRaw(G.Meta.KEY, JSON.stringify(merged));
        G.Meta.setStorage(store()); // re-read from the store just written
        // hotfix-m5a: batches the imported progress already earned unlock now (S1-1, shown by the menu reveal), and the
        // merged meta goes to the cloud mirror right away like the run does (S2-1: inside the claude.ai frame the
        // localStorage can be wiped when the app closes; before, the import only reached the cloud on the next commit)
        try { G.Meta.catchUp(); } catch (e) { /* the import itself is done */ }
        G.Meta.sync();
      }
      for (const k of PREF_KEYS) {
        if (!data.prefs || data.prefs[k] == null) continue;
        if (k === DAILY_PREF) { if (G.DailyStore) G.DailyStore.mergeImport(data.prefs[k]); } else setRaw(k, data.prefs[k]);
      }
      return true;
    },
  };
})();
