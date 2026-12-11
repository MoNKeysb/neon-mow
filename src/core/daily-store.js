// G.DailyStore: the local daily-challenge record `neon-daily-v1` (docs/design/daily.md 3.1, 3.3, 5, 6).
// Record: {v: 1, days: {YYYYMMDD: day}, best: {s, d}|null, maxStreak, maxKey, open: {d, id, cur, ...}|null,
//          settled: [run.daily.id, up to 8, oldest first], last}.
//   day  = {s, raw, o: 'won'|'lost'|'quit', k, t, hp, mhp, sc, r, bo, dh, at, rv}   (official results only, 60 days)
//   open = {d, id, cur: {s, raw, k, t, n}, sc, r, bo, dh, hp, mhp}                (the official run in progress; the
//          problem fields let recover() write a full day record and let practice reuse the problem, 2.6)
//   last = {id, d, practice, quit, s, raw, parts: [kill, speed, boss, hp], dh, prevBest, newBest, streak, at}
// The streak is never stored (6.2): streak(today) counts back over the `days` keys.
// Storage is injectable like G.Save / G.Meta (setStorage re-reads). Every mutating call writes through at once.
// Date.now() is the only clock; date keys and scoring constants come from G.Daily (src/engine/daily.js).
(function () {
  const KEY = 'neon-daily-v1';
  const KEEP_DAYS = 60, KEEP_SETTLED = 8, MAX_SCORE = 99999;
  let storage = null, memory = null, state = null;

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

  // ---- cleaning (6.2 "读取时清洗") ----
  const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
  const isKey = (k) => typeof k === 'string' && /^\d{8}$/.test(k);
  const isNum = (x) => typeof x === 'number' && isFinite(x);
  function int(x, max) { return isNum(x) ? Math.max(0, Math.min(max == null ? MAX_SCORE : max, Math.floor(x))) : 0; }
  const str = (x) => (typeof x === 'string' && x.length <= 40 ? x : null);
  function strs(a) { return Array.isArray(a) ? a.filter((x) => str(x) !== null).slice(0, 4) : null; }
  function empty() {
    return { v: 1, days: {}, best: null, maxStreak: 0, maxKey: null, open: null, settled: [], last: null };
  }
  // copies the optional problem fields (school, rules, boss, Dh, hp) that are present and well formed
  function problem(src, out) {
    if (str(src.sc) !== null) out.sc = src.sc;
    if (strs(src.r)) out.r = strs(src.r);
    if (str(src.bo) !== null) out.bo = src.bo;
    if (isNum(src.dh)) out.dh = int(src.dh);
    if (isNum(src.hp)) out.hp = int(src.hp);
    if (isNum(src.mhp)) out.mhp = int(src.mhp);
    return out;
  }
  function cleanDay(x) {
    if (!isObj(x) || !isNum(x.s)) return null;
    const d = { s: int(x.s), raw: isNum(x.raw) ? int(x.raw) : int(x.s) };
    if (x.o === 'won' || x.o === 'lost' || x.o === 'quit') d.o = x.o;
    if (isNum(x.k)) d.k = int(x.k);
    if (isNum(x.t)) d.t = int(x.t);
    problem(x, d);
    if (isNum(x.at)) d.at = x.at;
    if (str(x.rv) !== null) d.rv = x.rv;
    return d;
  }
  function cleanCur(c) {
    if (!isObj(c)) return null;
    return { s: int(c.s), raw: int(c.raw), k: int(c.k), t: int(c.t), n: int(c.n) };
  }
  function cleanOpen(o) {
    if (!isObj(o) || !isKey(o.d) || typeof o.id !== 'string') return null;
    return problem(o, { d: o.d, id: o.id, cur: cleanCur(o.cur) });
  }
  function cleanLast(l) {
    if (!isObj(l) || typeof l.id !== 'string' || !isKey(l.d)) return null;
    const parts = Array.isArray(l.parts) ? l.parts.slice(0, 4).map((x) => int(x)) : [0, 0, 0, 0];
    while (parts.length < 4) parts.push(0);
    return {
      id: l.id, d: l.d, practice: !!l.practice, quit: !!l.quit, s: int(l.s), raw: int(l.raw), parts, dh: int(l.dh),
      prevBest: isNum(l.prevBest) ? int(l.prevBest) : null, newBest: !!l.newBest, streak: int(l.streak), at: isNum(l.at) ? l.at : 0,
    };
  }
  function trimDays(days) {
    const keys = Object.keys(days).sort();
    for (let i = 0; i < keys.length - KEEP_DAYS; i++) delete days[keys[i]];
    return days;
  }
  function sanitize(o) {
    const r = empty();
    if (!isObj(o) || o.v !== 1) return r;
    if (isObj(o.days)) {
      for (const k of Object.keys(o.days)) { const d = isKey(k) ? cleanDay(o.days[k]) : null; if (d) r.days[k] = d; }
      trimDays(r.days);
    }
    if (isObj(o.best) && isNum(o.best.s) && isKey(o.best.d)) r.best = { s: int(o.best.s), d: o.best.d };
    r.maxStreak = int(o.maxStreak);
    if (isKey(o.maxKey)) r.maxKey = o.maxKey;
    r.open = cleanOpen(o.open);
    if (Array.isArray(o.settled)) r.settled = o.settled.filter((x) => typeof x === 'string').slice(-KEEP_SETTLED);
    r.last = cleanLast(o.last);
    return r;
  }
  function parseRaw(raw) {
    if (raw == null) return null;
    try { const o = typeof raw === 'string' ? JSON.parse(raw) : raw; return isObj(o) && o.v === 1 ? sanitize(o) : null; } catch (e) { return null; }
  }

  function S() {
    if (!state) {
      let raw = null;
      try { raw = store().getItem(KEY); } catch (e) {}
      state = parseRaw(raw) || empty();
    }
    return state;
  }
  function write() {
    const raw = JSON.stringify(S());
    try { store().setItem(KEY, raw); } catch (e) { try { memStore().setItem(KEY, raw); } catch (e2) {} }
  }
  const copy = (x) => (x == null ? null : JSON.parse(JSON.stringify(x)));

  // ---- days, streaks ----
  const today = () => G.Daily.dateKey(Date.now());
  // streak counted back from `key` (today; when today has no result, from yesterday)
  function streakAt(days, key) {
    if (!isKey(key)) return 0;
    let k = days[key] ? key : G.Daily.prevKey(key), n = 0;
    while (days[k]) { n++; k = G.Daily.prevKey(k); }
    return n;
  }
  function longest(days) {
    let best = 0, n = 0, prev = null;
    for (const k of Object.keys(days).sort()) {
      n = prev !== null && G.Daily.prevKey(k) === prev ? n + 1 : 1;
      if (n > best) best = n;
      prev = k;
    }
    return best;
  }
  function maxDay(days) {
    let b = null;
    for (const k of Object.keys(days).sort()) if (!b || days[k].s > b.s) b = { s: days[k].s, d: k };
    return b;
  }

  // ---- scoring: G.Daily.score (5.1); this file only adds the counts k (capped kills), t (turns), n (fights) ----
  // run.daily.log entries: [type 'f'|'e'|'b', won 0|1, turns, kills, roster]
  const TYPE = { fight: 'f', elite: 'e', boss: 'b' };
  // the log of a run, plus the fatal fight from the live combat state (combat persist path, 5.1)
  function logOf(run, cs) {
    const log = (run.daily.log || []).slice();
    const pay = run.pending && run.pending.payload;
    if (cs && pay && TYPE[pay.type]) {
      const enc = pay.encounter || {};
      const kills = int(cs.stats && cs.stats.kills);
      log.push([TYPE[pay.type], 0, int(cs.turn), kills, isNum(enc.roster) ? int(enc.roster) : G.Daily.roster(enc)]);
    }
    return log;
  }
  // B and H come only from a won boss fight in the log (a quit or a death scores the fights so far). -> {s, raw, parts, k, t, n, dh}
  function scoreOf(run, log) {
    const d = run.daily, dh = isNum(d.Dh) ? int(d.Dh) : 100;
    const r = G.Daily.score(log, { hp: int(run.hp), maxHp: int(run.maxHp), Dh: dh, rules: d.rules || [] });
    let k = 0, t = 0;
    for (const e of log) {
      if (!Array.isArray(e)) continue;
      k += Math.min(int(e[3]), e[0] === 'b' ? G.Daily.KILL_CAP_BOSS : int(e[4]));
      t += int(e[2]);
    }
    return { s: int(r.s), raw: int(r.raw), parts: r.parts.map((x) => int(x)), k, t, n: log.length, dh };
  }
  const isDaily = (run) => !!(run && run.daily && isKey(run.daily.date));
  const runId = (run) => String(run.daily.id);
  function curOf(run) { const c = scoreOf(run, run.daily.log || []); return { s: c.s, raw: c.raw, k: c.k, t: c.t, n: c.n }; }
  function problemOf(run) {
    const d = run.daily;
    return { sc: d.school, r: (d.rules || []).slice(), bo: d.boss, dh: isNum(d.Dh) ? int(d.Dh) : 100, hp: int(run.hp), mhp: int(run.maxHp) };
  }

  // writes an official result into days (only when that date has none: the first one counts, 6.2 / A10).
  // Returns {prevBest, newBest, wrote}.
  function record(st, date, day) {
    const prevBest = st.best ? st.best.s : null;
    if (st.days[date]) return { prevBest, newBest: false, wrote: false };
    st.days[date] = day;
    trimDays(st.days);
    const newBest = prevBest === null || day.s > prevBest;
    if (newBest) st.best = { s: day.s, d: date };
    st.maxStreak = Math.max(st.maxStreak, longest(st.days));
    return { prevBest, newBest, wrote: true };
  }
  function markSettled(st, id) {
    if (st.settled.indexOf(id) < 0) st.settled.push(id);
    while (st.settled.length > KEEP_SETTLED) st.settled.shift();
  }
  // recover / begin: settle the open official run as 'quit' at open.cur (6.4)
  function settleOpen(st) {
    const o = st.open, c = o.cur || { s: 0, raw: 0, k: 0, t: 0, n: 0 };
    const day = problem(o, { s: c.s, raw: c.raw, o: 'quit', k: c.k, t: c.t });
    day.at = Date.now();
    if (G.Combat && G.Combat.RULES_VERSION) day.rv = G.Combat.RULES_VERSION;
    const res = record(st, o.d, cleanDay(day));
    markSettled(st, o.id);
    st.open = null;
    return { d: o.d, s: c.s, newBest: res.newBest, wrote: res.wrote };
  }
  // 8 newest ids: ids carry their start time ("seed:ms"); ids without one rank below, local before imported
  function mergeSettled(local, imp) {
    const all = local.concat(imp.filter((x) => local.indexOf(x) < 0));
    const rank = (id, i) => {
      const m = /:(\d+)$/.exec(id);
      return m ? +m[1] : i < local.length ? -1 : -2;
    };
    return all.map((id, i) => ({ id, i, r: rank(id, i) }))
      .sort((a, b) => a.r - b.r || a.i - b.i).slice(-KEEP_SETTLED).map((x) => x.id);
  }

  G.DailyStore = {
    KEY, KEEP_DAYS, KEEP_SETTLED,
    setStorage(s) { storage = s; state = null; },
    reload() { state = null; return copy(S()); },
    sanitize, parseRaw,
    // a copy of the whole record (UI)
    get data() { return copy(S()); },
    // the official result of a date (a copy) or null; practice runs reuse its problem (2.6)
    day(key) { return copy(S().days[key] || null); },
    get last() { return copy(S().last); },
    get best() { return copy(S().best); },

    // 6.3: 'clock' | 'stale' | 'running' | 'new' | 'practice' | 'done'. saveRun = G.Save.loadDaily() (the bare run) or null.
    status(day, saveRun) {
      const st = S();
      if (st.maxKey && day < st.maxKey) return 'clock';
      const slotId = isDaily(saveRun) ? runId(saveRun) : null;
      if (st.open && slotId === st.open.id) {
        if (st.open.d < day) return 'stale';
        if (st.open.d === day) return 'running';
      }
      if (!st.days[day]) return 'new';
      if (isDaily(saveRun) && saveRun.daily.practice && saveRun.daily.date === day) return 'practice';
      return 'done';
    },
    // the largest date key ever seen on the main menu (never lowered)
    touchMaxKey(day) {
      const st = S();
      if (isKey(day) && (!st.maxKey || day > st.maxKey)) st.maxKey = day;
      write();
      return st.maxKey;
    },
    // a new run starts. Official runs write `open`; practice runs leave the record alone. Returns true when opened.
    begin(run) {
      const st = S();
      let opened = false;
      if (isDaily(run) && !run.daily.practice) {
        const id = runId(run);
        // a different official run still open (its slot is about to be replaced): settle it first (6.4 defence)
        if (st.open && st.open.id !== id) settleOpen(st);
        if (!st.days[run.daily.date] && st.settled.indexOf(id) < 0) {
          st.open = problem(problemOf(run), { d: run.daily.date, id, cur: curOf(run) });
          opened = true;
        }
      }
      write();
      return opened;
    },
    // after each fight: open.cur = the result if the run were quit now
    checkpoint(run) {
      const st = S();
      if (isDaily(run) && st.open && st.open.id === runId(run)) {
        st.open.cur = curOf(run);
        st.open.hp = int(run.hp);
        st.open.mhp = int(run.maxHp);
      }
      write();
    },
    // the run ended: outcome 'won' | 'lost' | 'quit'. cs (combat persist on a loss) adds the fatal fight.
    // Re-entrant by run.daily.id. Returns the `last` record (a copy).
    settle(run, outcome, cs) {
      const st = S();
      if (!isDaily(run)) return null;
      const id = runId(run);
      if (st.settled.indexOf(id) >= 0) { write(); return st.last && st.last.id === id ? copy(st.last) : null; }
      const won = outcome === 'won', date = run.daily.date;
      const sc = scoreOf(run, logOf(run, cs));
      let practice = !!run.daily.practice, res = { prevBest: st.best ? st.best.s : null, newBest: false };
      if (!practice) {
        const day = problem(problemOf(run), { s: sc.s, raw: sc.raw, o: won ? 'won' : outcome === 'quit' ? 'quit' : 'lost', k: sc.k, t: sc.t });
        day.at = Date.now();
        if (G.Combat && G.Combat.RULES_VERSION) day.rv = G.Combat.RULES_VERSION;
        res = record(st, date, cleanDay(day));
        if (!res.wrote) practice = true; // the date already has its official result: this one does not count
      }
      if (st.open && st.open.id === id) st.open = null;
      markSettled(st, id);
      st.last = {
        id, d: date, practice, quit: outcome === 'quit', s: sc.s, raw: sc.raw, parts: sc.parts, dh: sc.dh,
        prevBest: res.prevBest, newBest: !practice && res.newBest, streak: streakAt(st.days, today()), at: Date.now(),
      };
      write();
      return copy(st.last);
    },
    // main menu: an open official run whose slot no longer holds it is settled as 'quit' at open.cur (6.4).
    // Returns {d, s, newBest} when it settled (for the menu notice), otherwise null.
    recover(day, saveRun) {
      const st = S();
      let out = null;
      if (st.open && !(isDaily(saveRun) && runId(saveRun) === st.open.id)) {
        const r = settleOpen(st);
        out = { d: r.d, s: r.s, newBest: r.newBest };
      }
      write();
      return out;
    },
    // derived, never stored (6.2)
    streak(day) { return streakAt(S().days, day); },
    get maxStreak() { return S().maxStreak; },
    // the raw string to put in a backup code: same record with open = null (6.1 / 6.4); null when unreadable
    exportRaw(raw) {
      const o = parseRaw(raw);
      if (!o) return null;
      o.open = null;
      return JSON.stringify(o);
    },
    // 6.5: merge a record carried in a backup code. Returns false (and changes nothing) when it is unreadable.
    mergeImport(raw) {
      const imp = parseRaw(raw);
      if (!imp) return false;
      const st = S();
      for (const k of Object.keys(imp.days)) if (!st.days[k]) st.days[k] = imp.days[k];
      trimDays(st.days);
      let best = st.best;
      for (const b of [imp.best, maxDay(st.days)]) if (b && (!best || b.s > best.s)) best = { s: b.s, d: b.d };
      st.best = best;
      st.maxStreak = Math.max(st.maxStreak, imp.maxStreak, longest(st.days));
      if (imp.maxKey && (!st.maxKey || imp.maxKey > st.maxKey)) st.maxKey = imp.maxKey;
      st.settled = mergeSettled(st.settled, imp.settled);
      if (imp.last && (!st.last || imp.last.at > st.last.at)) st.last = imp.last;
      // open: the local one is kept, the imported one is ignored
      write();
      return true;
    },
  };
})();
