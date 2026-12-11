// Daily challenge rules layer (docs/design/daily.md §2, §4, §5). Pure: no DOM, no Math.random, no local time.
//   dateKey(ms)        'YYYYMMDD' of the Taiwan day (UTC+8, no DST) holding ms; never reads the device time zone
//   dayIndex(key)      days since 20260101 (= 0; earlier dates negative)       prevKey(key)  the day before
//   seedOf(key)        (fnv1a32('glory-daily|' + key) | 2^31) >>> 0: never equal to a normal-run seed (< 2^31)
//   schoolOf(key)      6-day blocks: each block a permutation of the six schools, no school twice in a row (§2.3)
//   spec(key, force?)  the day's challenge {date, seed, school, half, rules: [boon, bane], boss, pBoss, Dh};
//                      force = {school?, rules?, boss?} overrides the draw (sim). Draws come from pickRng only.
//   mods(run)          the merged rule mods of a daily run (G.Data.dailyRules[id].mod), {} shape for a normal run;
//                      .hooks = the rule ids with combat hooks (combat.js start -> cs.daily, hooks.js each)
//   roster(enc)        enemies listed in all of an encounter's waves (kill score cap of normal / elite fights)
//   score(log, end)    integer score of run.daily.log (§5.1) -> {s, raw, parts: [kill, speed, boss, hp]}
//   Dh(p)              difficulty percent: clamp(155 - p, 85, 115)
//   rulesHash()        FNV-1a hex over everything a whitelist was simulated with (§4.4); recomputed each call
// Rule data: src/data/daily.js (G.Data.dailyRules), whitelist src/data/daily-allowed.js (G.Data.dailyAllowed); both are
// read at call time (they load after this file).
(function () {
  // ---------- scoring (§5.1): integer math only (tests scan these bodies) ----------
  function Dh(p) {
    return Math.max(85, Math.min(115, 155 - p));
  }
  function nat(x) { return Number.isInteger(x) && x > 0 ? x : 0; }
  // the kill score percentage of a rule list: the lowest killMulPct among the rules (c_horde 85), else 100
  function killMulOf(rules) {
    let m = 100;
    const R = G.Data.dailyRules || {};
    for (const id of rules || []) if (R[id] && Number.isInteger(R[id].killMulPct)) m = Math.min(m, R[id].killMulPct);
    return m;
  }
  // log: run.daily.log = [[type 'f' | 'e' | 'b', won 1 | 0, turns, kills, roster], ...]
  // end: {hp, maxHp (or mhp), Dh (or dh), killMulPct? (else from rules), rules?}. The boss bonus and the hp score need a
  // won boss fight in the log (a death or a quit before it scores the fights only).
  function score(log, end) {
    const e = end || {};
    const D = G.Daily, S = D.SCORE, PAR = D.PAR, bossCap = D.KILL_CAP_BOSS;
    const dh = Number.isInteger(e.Dh) ? e.Dh : Number.isInteger(e.dh) ? e.dh : 100;
    const kmp = Number.isInteger(e.killMulPct) ? e.killMulPct : killMulOf(e.rules);
    let kill = 0, speed = 0, bossWon = false;
    for (const f of log || []) {
      if (!Array.isArray(f)) continue;
      const t = f[0], won = !!f[1];
      const k = Math.min(nat(f[3]), t === 'b' ? bossCap : nat(f[4]));
      kill += Math.floor((S.kill * k * kmp + 50) / 100);
      if (won) speed += S.speed * Math.max(0, nat(PAR[t]) - nat(f[2]));
      if (won && t === 'b') bossWon = true;
    }
    const mhp = nat(e.maxHp != null ? e.maxHp : e.mhp);
    const hp = Math.min(nat(e.hp), mhp);
    const boss = bossWon ? S.boss : 0;
    const hpPts = bossWon && mhp > 0 ? Math.floor((2 * S.hp * hp + mhp) / (2 * mhp)) : 0;
    const raw = kill + speed + boss + hpPts;
    return { s: Math.floor((raw * dh + 50) / 100), raw, parts: [kill, speed, boss, hpPts] };
  }

  // ---------- dates and seeds (§2.1, §2.2) ----------
  const DAY = 86400000, TZ_MS = 8 * 3600 * 1000, EPOCH = Date.UTC(2026, 0, 1);
  const SCHOOLS = ['lightning', 'fire', 'frost', 'mech', 'gravity', 'laser'];
  function fnv1a32(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function pad(n, w) { return String(n).padStart(w, '0'); }
  // the UTC calendar day of ms as a key (UTC getters only)
  function utcKey(ms) {
    const d = new Date(ms);
    return pad(d.getUTCFullYear(), 4) + pad(d.getUTCMonth() + 1, 2) + pad(d.getUTCDate(), 2);
  }
  function msOfKey(key) {
    const k = String(key);
    return Date.UTC(+k.slice(0, 4), +k.slice(4, 6) - 1, +k.slice(6, 8));
  }
  function dateKey(ms) { return utcKey(ms + TZ_MS); }
  function dayIndex(key) { return Math.floor((msOfKey(key) - EPOCH) / DAY); }
  function prevKey(key) { return utcKey(msOfKey(key) - DAY); }
  function seedOf(key) { return (fnv1a32('glory-daily|' + key) | 0x80000000) >>> 0; }

  // ---------- school rotation (§2.3 step 1) ----------
  function rawBlock(b) { return G.RNG.create(fnv1a32('glory-daily-block|' + b)).shuffle(SCHOOLS); }
  // block b's order: the raw permutation, positions 0 / 1 swapped when it would repeat the last school of block b - 1
  function block(b) {
    const p = rawBlock(b), q = rawBlock(b - 1);
    if (p[0] === q[5]) { const t = p[0]; p[0] = p[1]; p[1] = t; }
    return p;
  }
  function schoolOf(key) {
    const d = dayIndex(key);
    return block(Math.floor(d / 6))[((d % 6) + 6) % 6];
  }

  // ---------- the day's challenge (§2.3) ----------
  const HALVES = [['b_discount', 'b_draw', 'b_upgrade'], ['b_energy', 'b_relic', 'b_vamp']];
  const DEFAULT_P = 55;
  function isExcl(b, c) {
    const R = G.Data.dailyRules || {};
    return !!((R[b] && (R[b].excl || []).includes(c)) || (R[c] && (R[c].excl || []).includes(b)));
  }
  // every non-exclusive combo of a half, whitelist-entry shaped without numbers (no whitelist: never in a release)
  function allCombos(half) {
    const R = G.Data.dailyRules || {}, out = [];
    for (const b of HALVES[half]) for (const c of Object.keys(R)) if (R[c].kind === 'bane' && !isExcl(b, c)) out.push([b, c]);
    return out;
  }
  function pBossOf(entry, boss) {
    const A = G.Data.dailyAllowed, bosses = (A && A.meta && A.meta.bosses) || [];
    const i = bosses.indexOf(boss);
    return entry && Array.isArray(entry[6]) && i >= 0 && Number.isInteger(entry[6][i]) ? entry[6][i] : null;
  }
  // a whitelist combo counts for a boss when its p_boss for that boss is in the §4.4 step 6 band
  function okFor(entry, boss) { const p = pBossOf(entry, boss); return p != null && p >= 30 && p <= 80; }
  function spec(key, force) {
    const f = force || {};
    key = String(key);
    const seed = seedOf(key), d = dayIndex(key), half = ((d % 2) + 2) % 2;
    const school = f.school || schoolOf(key);
    const A = G.Data.dailyAllowed || {};
    let list = (A[school] || []).filter((e) => HALVES[half].includes(e[0]));
    const fallback = !list.length;
    if (fallback) list = allCombos(half);
    const pickRng = G.RNG.create((seed ^ 0x44414c59) >>> 0); // 'DALY'
    // 1. boss: the act-1 pool (data order), only bosses with a whitelist combo of this school and half
    const pool = G.Bosses.pool(1);
    let bosses = fallback ? pool : pool.filter((b) => list.some((e) => okFor(e, b)));
    if (!bosses.length) bosses = pool;
    let boss = pickRng.pick(bosses);
    // 2. combo: the whitelist combos of this school, half and boss (table order)
    let combos = fallback ? list : list.filter((e) => okFor(e, boss));
    if (!combos.length) combos = list;
    const pick = pickRng.pick(combos);
    let rules = pick ? [pick[0], pick[1]] : [];
    if (f.boss) boss = f.boss;
    if (Array.isArray(f.rules)) rules = f.rules.slice();
    const entry = (A[school] || []).find((e) => e[0] === rules[0] && e[1] === rules[1]);
    const p = pBossOf(entry, boss);
    const pBoss = p != null ? p : DEFAULT_P;
    return { date: key, seed, school, half, rules, boss, pBoss, Dh: Dh(pBoss) };
  }

  // ---------- rule mods (§4.1) ----------
  // multiplied keys; every other numeric key adds up (draw: b_draw +1 / c_poorhand -1 are exclusive anyway)
  const MUL = ['maxHpMul', 'enemyHp', 'enemyAtk'];
  function mods(run) {
    const out = { energy: 0, draw: 0, enemyHp: 1, enemyAtk: 1, hordeMotes: 0, killMulPct: 100, rules: [], hooks: [] };
    const rules = (run && run.daily && run.daily.rules) || [];
    const R = G.Data.dailyRules || {};
    for (const id of rules) {
      const r = R[id];
      if (!r) continue;
      out.rules.push(id);
      if (r.hooks && Object.keys(r.hooks).length) out.hooks.push(id);
      for (const k of Object.keys(r.mod || {})) {
        const v = r.mod[k];
        if (typeof v !== 'number') out[k] = v;
        else if (MUL.includes(k)) out[k] = (out[k] == null ? 1 : out[k]) * v;
        else out[k] = (out[k] || 0) + v;
      }
    }
    out.killMulPct = killMulOf(rules);
    return out;
  }

  // the daily base enemy hp multiplier of a school (G.Daily.BASE.hp is per school; a number = every school)
  function baseHp(school) {
    const h = G.Daily.BASE && G.Daily.BASE.hp;
    if (typeof h === 'number') return h;
    return (h && typeof h[school] === 'number' && h[school] > 0) ? h[school] : 1;
  }

  // the daily base enemy attack multiplier of a school (G.Daily.BASE.atk, optional; enemy attacks and boss pattern damage)
  function baseAtk(school) {
    const a = G.Daily.BASE && G.Daily.BASE.atk;
    if (typeof a === 'number') return a;
    return (a && typeof a[school] === 'number' && a[school] > 0) ? a[school] : 1;
  }

  function roster(enc) {
    let n = 0;
    for (const w of (enc && enc.waves) || []) n += ((w && w.enemies) || []).length;
    return n;
  }

  // ---------- whitelist binding (§4.4) ----------
  // a rule's hooks by name -> source text (whitespace collapsed): a changed hook changes the hash like a changed number
  function hookSrc(hooks) {
    const out = {};
    for (const k of Object.keys(hooks || {}).sort()) out[k] = String(hooks[k]).replace(/\s+/g, ' ');
    return out;
  }
  function rulesHash() {
    const D = G.Daily, R = G.Data.dailyRules || {};
    const rules = {};
    for (const id of Object.keys(R).sort()) {
      const r = R[id];
      rules[id] = { kind: r.kind, half: r.half == null ? null : r.half, mod: r.mod || {}, excl: (r.excl || []).slice().sort(),
        killMulPct: r.killMulPct == null ? null : r.killMulPct, relicBySchool: r.relicBySchool || null, hooks: hookSrc(r.hooks) };
    }
    const json = JSON.stringify({ rules, MAP: D.MAP, BASE: D.BASE, PAR: D.PAR, SCORE: D.SCORE, KILL_CAP_BOSS: D.KILL_CAP_BOSS, HALVES: D.HALVES });
    return pad(fnv1a32(json).toString(16), 8);
  }

  G.Daily = {
    dateKey, dayIndex, prevKey, seedOf, schoolOf, spec, mods, roster, score, Dh, rulesHash, fnv1a32, baseHp, baseAtk,
    SCHOOLS, HALVES,
    // §2.5: the daily map (the other keys come from G.Balance.map); no chest weight, chest fixed on row 4.
    // daily-sim (docs/reviews/daily-1.md): §2.5 fallback 2 - 9 floors, rest on row 7, minFights 3 (A14: the 10-floor map
    // and fallback 1 left frost / mech over 52 script turns a run)
    MAP: { floors: 9, fixedRows: { 0: 'fight', 4: 'chest', 7: 'rest' },
      weights: { fight: 35, event: 28, elite: 10, rest: 10, shop: 8 },
      eliteMinRow: 3, restMinRow: 3, shopMinRow: 2, minFights: 3 },
    // §4.4 tuning base, 实作调整 2026-12-11 (docs/reviews/daily-1.md): per school, every daily enemy's attack (boss
    // pattern damage too, like 凶暴) x atk[school] and hp x hp[school]; tuned so each school's no-rule win rate is ~55%.
    // Attack, not hp: more hp made fights longer (mech ~63 script turns a run). hp only where attack alone steps over
    // 50-60% (mech: atk 1.2 -> 61.5%, 1.25 -> ~30%)
    BASE: { hp: { lightning: 1, fire: 1, frost: 1, mech: 1.05, gravity: 1, laser: 1 },
      atk: { lightning: 1.3, fire: 1.3, frost: 1.15, mech: 1.2, gravity: 1.6, laser: 1.45 } },
    PAR: { f: 10, e: 13, b: 15 },            // speed score: turns under par, by fight type
    SCORE: { kill: 5, speed: 15, boss: 1000, hp: 600 },
    KILL_CAP_BOSS: 15,                       // kill score cap of the boss fight (§5.2)
  };
})();
