// G.LocalStore (fixes2 #1, 存档倒退): the one local key-value store every game script uses (G.Save, G.Meta,
// G.DailyStore, settings, stats, audio, 3D measurement). localStorage while it works; the first write that fails (quota
// full, private mode) or a probe that fails at the first use moves the whole visit to an in-memory copy: the neon-*
// keys already in localStorage are copied in first (reads usually still work when the storage is full, so old saves
// stay readable), then the new value is written. From then on every read and write goes to the copy, so the game never
// reads an older localStorage value back (before, a failed write went to a private memory map while load() kept
// reading localStorage: progress rolled back). The copy is gone when the page closes: onFail(fn) tells the UI once
// (main.js shows a banner suggesting 「导出存档」).
//   G.LocalStore.getItem(k) / setItem(k, v) -> true / removeItem(k)     never throw
//   G.LocalStore.memory      true after the switch to the in-memory copy
//   G.LocalStore.onFail(fn)  fn() once at the switch; a listener added after the switch is called at once. No
//                            localStorage at all is memory from the start and not a failure (as the old fallback).
//   G.LocalStore.create(backing) -> a separate store over `backing` (tests inject one through G.Save / G.Meta /
//                            G.DailyStore.setStorage, which wrap a plain storage object with this)
(function () {
  const PROBE = '__neon_probe', PREFIX = 'neon-';
  function create(backing) {
    // backing: a storage object, or a function returning one (the global localStorage, looked up lazily)
    let mem = null, probed = false, failed = false;
    const listeners = [];
    function base() {
      try { return (typeof backing === 'function' ? backing() : backing) || null; } catch (e) { return null; }
    }
    function fail() {
      if (failed) return;
      failed = true;
      for (const fn of listeners.splice(0)) { try { fn(); } catch (e) { /* the switch itself is done */ } }
    }
    // the switch: copy the neon-* keys that can still be read, then keep everything in memory
    function toMemory(quiet) {
      if (mem) return mem;
      mem = new Map();
      const b = base();
      try {
        const n = b ? b.length : 0;
        const keys = [];
        for (let i = 0; i < n; i++) { const k = b.key(i); if (typeof k === 'string' && k.indexOf(PREFIX) === 0) keys.push(k); }
        for (const k of keys) { const v = b.getItem(k); if (v != null) mem.set(k, String(v)); }
      } catch (e) { /* unreadable: start empty */ }
      if (!quiet) fail();
      return mem;
    }
    function probe() {
      if (probed || mem) return;
      probed = true;
      const b = base();
      // no localStorage at all (node, or blocked before anything was ever saved): memory from the start, as before, and
      // not a failure (nothing is being lost, no notice)
      if (!b) { toMemory(true); return; }
      try { b.setItem(PROBE, '1'); b.removeItem(PROBE); } catch (e) { toMemory(); }
    }
    const S = {
      isLocalStore: true,
      get memory() { probe(); return !!mem; },
      get failed() { return failed; },
      getItem(k) {
        probe();
        if (mem) return mem.has(k) ? mem.get(k) : null;
        try { const v = base().getItem(k); return v == null ? null : v; } catch (e) { toMemory(); return mem.has(k) ? mem.get(k) : null; }
      },
      setItem(k, v) {
        probe();
        if (!mem) {
          try { base().setItem(k, String(v)); return true; } catch (e) { toMemory(); }
        }
        mem.set(k, String(v));
        return true;
      },
      removeItem(k) {
        probe();
        if (!mem) {
          try { base().removeItem(k); return; } catch (e) { toMemory(); }
        }
        mem.delete(k);
        // also drop it from localStorage (removing needs no quota): a finished run must not come back next visit
        try { const b = base(); if (b) b.removeItem(k); } catch (e) { /* the copy is what counts */ }
      },
      onFail(fn) {
        if (typeof fn !== 'function') return;
        if (failed) { try { fn(); } catch (e) { /* ignore */ } return; }
        listeners.push(fn);
      },
    };
    return S;
  }
  G.LocalStore = create(() => (typeof localStorage !== 'undefined' ? localStorage : null));
  G.LocalStore.create = create;
  // a module's setStorage(s): a G.LocalStore instance is used as it is, a plain storage object gets wrapped
  G.LocalStore.wrap = (s) => (s && s.isLocalStore ? s : s ? create(s) : null);
})();
