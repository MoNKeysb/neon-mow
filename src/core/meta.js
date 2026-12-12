// Meta progression (across runs): which cards / boss relics are unlocked, which cards have been seen, run counters.
// Format: {v:1, unlocked:{cardId:true}, relics:{relicId:true}, seen:{cardId:true}, runs, wins, bestAct,
//          quits: n            (acceptance-m5a-2: runs abandoned, "放弃本局" / a new game over a saved run. NOT in runs:
//                             only the school_gravity batch accepts it; epics, codex stats, the import summary and
//                             later schools (laser: 2 really finished runs) count finished runs only)
//          cleared:{school:true}  (schools that cleared the game: run.starterSchool of a won run),
//          newUnlocks:[cardId|relicId] (fresh unlocks the player has not looked at: menu red dot),
//          viewed:{id:true}   (fresh unlocks seen in the codex: the red dot stays cleared on every device),
//          done:[seed]        (runs already settled by finishRun, newest last, capped),
//          last:{seed, cards, relics, groups}  (the last settlement, so the end screen can re-show it),
//          vet:true           (migrated veteran: had played before meta progress existed),
//          reveal:{key, cards, relics, schools, groups}  (hotfix-m5a: unlocks granted outside the end screen - catch-up on
//                             load / import, an abandoned run, veteran migration - waiting for the menu reveal),
//          shown:{key:true}   (reveal keys already played: a union, so a reveal plays once across devices),
//          endlessBest: n     (endless-1: most endless bosses one run beat, 0 = never; bestAct stays capped at the last
//                             act), endlessBy:{school: n} (the same per school, run.starterSchool),
//          log:[entry]        (runlog: battle reports of the last 10 finished / abandoned runs, newest last, one per run
//                             key; they ride along in the 「导出存档」 code for the dev team, tools/read-export.js. Format
//                             at logEntry below. Merge: union by key, the newest 10 by `at`)}
// Local key 'neon-meta-v1' in G.LocalStore (src/core/local-store.js; localStorage while it takes writes, else one in-memory
// copy for the whole visit, shared with G.Save / G.DailyStore).
// Cloud mirror (optional): attachRemote({get, set}). Merging is a UNION, never "newest wins": every id map is a union,
// counters take the max. Writes go out one at a time (latest value wins) and every write first reads the cloud copy
// and merges it in, so two devices / tabs never drop each other's unlocks.
// Rule layer: no DOM, no Math.random (finishRun uses G.RNG seeded by run.seed), storage only through here / G.Save.
(function () {
  // ===================== UNLOCK RULES (balance-2.md §8). Edit this table freely. =====================
  // Each batch: when `cond` holds (checked when a run ends, against the totals including that run) everything still
  // locked in it unlocks. Cards / relics in no batch are unlocked from the start (new cards always show up).
  //   cond kinds: {bossAct1:true} first act-1 boss beaten | {runs:n} runs finished (won or lost, never abandoned) |
  //               {quits:n} runs abandoned (only for school_gravity: "完成 1 局（放弃也算）") | {wins:n} games cleared |
  //               {cleared:school} cleared with that school (run.starterSchool) | {clearedSchools:n} | {any:[conds]}
  //   reason(st): the line shown in the end-screen reveal ("击败第 1 幕首领 → …"); hint: the codex text on locked cards
  const UNLOCK_RULES = [
    // m5a: a new school is an unlock of its own (rule.school). Until then its starter is not offered at the start and its
    // school cards (the starter included) stay out of every reward pool; its combo cards follow their own batches.
    // The reveal shows a "新流派" tile first, then the cards.
    // acceptance-m5a-2 S2-1: an abandoned run counts here (and only here)
    { id: 'school_gravity', name: '新流派：引力', school: 'gravity', cond: { any: [{ runs: 1 }, { quits: 1 }] },
      reason: (st) => (st.runs >= 1 ? '完成 1 局' : '放弃 1 局（也算）'), hint: '完成 1 局解锁（放弃也算）', short: ['完成 1 局', '解锁'],
      cards: ['gravity_pull', 'gravity_rail', 'crush', 'implode', 'gravity_barrier', 'tidal_force', 'slingshot',
        'high_gravity', 'singularity', 'graviton_burst', 'converge', 'crushing_weight',
        // hotfix-m5a (acceptance-m5a suggestion 7): the gravity x lightning combo no longer sits in the opening pool, it
        // would show an "攻击·引力" card before the school exists. It unlocks with the school.
        'magnet_crush',
        'newtons_cradle', 'repulsor', 'orbit_spin', 'white_hole'], relics: [] }, // time1: the 斥力 cards come with the school
    // m5b: laser opens after 2 finished runs (abandoned runs do not count: no quits here). Unlike gravity its school
    // relics are locked with it, so a real first run (and the second one) has exactly the old relic pools too.
    { id: 'school_laser', name: '新流派：雷射', school: 'laser', cond: { runs: 2 },
      reason: () => '完成 2 局', hint: '完成 2 局解锁', short: ['完成 2 局', '解锁'],
      cards: ['laser_bolt', 'sweep_beam', 'x_beam', 'prism_mark', 'focus_beam', 'charge_up', 'mirror_guard',
        'photon_reactor', 'prism_array', 'crossfire', 'spectrum_burst', 'diffraction', 'gravity_lens',
        'holo_mirror', // ns1a: 全息投影 is a laser card (players who already have the school get it via catchUp)
        'reflection', 'total_reflection', 'polarized_shield', 'grating_counter', 'heat_lens'], // time1: 反射 + 热透镜
      relics: ['focusing_lens', 'charge_crystal', 'mirror_shard', 'afterimage', 'prism_heart', 'polished_mirror', 'safety_goggles', 'two_way_mirror'] },
    // time1 (new-skills v2.1 E27): the time school opens after 3 finished runs (like laser: abandoned runs do not count).
    // Its relics come with it, plus 时空拖拽 (a gravity relic that only does something when enemies are rewound).
    { id: 'school_time', name: '新流派：时间', school: 'time', cond: { runs: 3 },
      reason: () => '完成 3 局', hint: '完成 3 局解锁', short: ['完成 3 局', '解锁'],
      cards: ['rewind_tap', 'rewind_shot', 'aftershock', 'second_hand', 'stopwatch', 'ebb_tide', 'wind_ahead', 'delay_fuse',
        'time_slash', 'replay', 'time_tear', 'rewind_row', 'time_capsule', 'stasis_field', 'backflow', 'eternal_corridor',
        'doomsday_clock', 'time_reversal', 'backburn'],
      relics: ['pocket_watch', 'hourglass', 'old_film', 'pendulum', 'end_of_time', 'heart_of_time', 'spacetime_drag'] },
    // playtest-3 S2: the epic cards come in three smaller steps instead of all 10 after the first act-1 boss
    { id: 'epic1', name: '史诗牌·引擎', cond: { any: [{ bossAct1: true }, { runs: 2 }] },
      reason: (st) => (st.bestAct >= 2 || st.wins > 0 ? '击败第 1 幕首领' : '累计打完 2 局'),
      hint: '击败第 1 幕首领或累计打完 2 局解锁', short: ['击败第1幕首领', '或打完2局'],
      cards: ['storm_core', 'inferno', 'shatter', 'overclock', 'event_horizon', 'laser_matrix', 'overflow'], relics: [] },  // m5a: + event_horizon, m5b: + laser_matrix, ns1a: + overflow (溢流; grid_link / plasma_ignition / evo_warhead are open from the start, holo_mirror comes with the laser school)
    { id: 'epic2', name: '史诗牌·大招', cond: { any: [{ bossAct2: true }, { runs: 4 }] },
      reason: (st) => (st.bestAct >= 3 || st.wins > 0 ? '击败第 2 幕首领' : '累计打完 4 局'),
      hint: '击败第 2 幕首领或累计打完 4 局解锁', short: ['击败第2幕首领', '或打完4局'],
      cards: ['thunder_god', 'hellfire', 'absolute_zero', 'drone_swarm', 'black_hole', 'rainbow_cannon'], relics: [] },  // m5a: + black_hole, m5b: + rainbow_cannon
    { id: 'epic3', name: '史诗牌·核心', cond: { any: [{ wins: 1 }, { runs: 6 }] },
      reason: (st) => (st.wins > 0 ? '首次通关' : '累计打完 6 局'),
      hint: '通关一次或累计打完 6 局解锁', short: ['通关一次', '或打完6局'],
      cards: ['chain_explosion', 'overload_core'], relics: [] },
    { id: 'combo_lightning', name: '雷电联动', cond: { cleared: 'lightning' }, reason: () => '雷电通关',
      hint: '用雷电流派通关解锁', short: ['用雷电通关', '解锁'],
      cards: ['plasma_arc'], relics: [] },  // cold_fracture: open from the start (playtest-3 G4)
    { id: 'combo_fire', name: '火焰联动', cond: { cleared: 'fire' }, reason: () => '火焰通关',
      hint: '用火焰流派通关解锁', short: ['用火焰通关', '解锁'],
      cards: ['steam_blast', 'thaw_burst'], relics: [] },  // deploy_flamer: open from the start (playtest-3 G4)
    { id: 'combo_frost', name: '冰霜联动', cond: { cleared: 'frost' }, reason: () => '冰霜通关',
      hint: '用冰霜流派通关解锁', short: ['用冰霜通关', '解锁'],
      cards: ['static_frost', 'rime_armor'], relics: [] },  // balance-4: rime_armor (霜甲); ice_wall is open from the start
    { id: 'combo_mech', name: '机械联动', cond: { cleared: 'mech' }, reason: () => '机械通关',
      hint: '用机械流派通关解锁', short: ['用机械通关', '解锁'],
      cards: ['ember_recycle'], relics: [] },
    { id: 'combo_gravity', name: '引力联动', cond: { cleared: 'gravity' }, reason: () => '引力通关',
      hint: '用引力流派通关解锁', short: ['用引力通关', '解锁'],
      cards: ['inferno_vortex', 'gravity_beacon'], relics: [] },  // magnet_crush: in school_gravity (hotfix-m5a)
    { id: 'combo_laser', name: '雷射联动', cond: { cleared: 'laser' }, reason: () => '雷射通关',
      hint: '用雷射流派通关解锁', short: ['用雷射通关', '解锁'],
      cards: ['ice_prism', 'laser_turret'], relics: [] },  // m5b: gravity_lens comes with the school
    { id: 'mix', name: '混搭牌', cond: { any: [{ wins: 2 }, { clearedSchools: 2 }] },
      reason: (st) => (st.wins >= 2 ? '通关 2 次' : '2 个流派通关'),
      hint: '通关 2 次，或用 2 个流派各通关一次解锁', short: ['通关2次或', '2流派通关'],
      cards: ['catalyst', 'prism_burst', 'momentum', 'echo'], relics: ['elemental_prism', 'twin_reactor'] },
  ];
  // a run that meets no new condition still unlocks GUARANTEE.n cards early, from the first batch (in this order) that
  // still has locked cards
  const GUARANTEE = { rules: ['epic1', 'epic2', 'epic3', 'combo_lightning', 'combo_fire', 'combo_frost', 'combo_mech', 'combo_gravity', 'combo_laser', 'mix'], n: 2, reason: '每局保底' };
  // veterans (played before meta progress existed) get these batches at once
  // (m5a: + school_gravity, m5b: + school_laser, time1: + school_time; migration only happens on pristine meta data with runs === 0, so the
  // runs:1 / runs:2 conditions alone would not hold for a veteran). hotfix-m5a: they apply to every vet:true player from
  // then on, so a batch added to this list later (school_gravity, school_laser) also reaches players migrated before it
  // existed (catchUp).
  const VETERAN_RULES = ['school_gravity', 'school_laser', 'school_time', 'epic1', 'epic2', 'epic3', 'mix']; // the owner had already cleared twice before meta progress existed
  const VETERAN_REASON = '老玩家直接开放';
  const DONE_CAP = 64;
  // runlog: the battle reports of the last LOG_CAP runs (st.log, newest last), see "battle report" below
  const LOG_CAP = 10, LOG_DECK = 60, LOG_RELICS = 30, LOG_FIGHTS = 5, LOG_STR = 24;
  const SCHOOLS = ['lightning', 'fire', 'frost', 'mech', 'gravity', 'laser', 'time']; // time1: + time

  const LOCKED_START = [].concat.apply([], UNLOCK_RULES.map((r) => r.cards));
  const LOCKED_RELICS = [].concat.apply([], UNLOCK_RULES.map((r) => r.relics));
  const CARD_RULE = {}, RELIC_RULE = {};
  for (const r of UNLOCK_RULES) { for (const id of r.cards) CARD_RULE[id] = r; for (const id of r.relics) RELIC_RULE[id] = r; }
  const SCHOOL_RULE = {};
  for (const r of UNLOCK_RULES) if (r.school) SCHOOL_RULE[r.school] = r;

  const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
  function blank() {
    return { v: 1, unlocked: {}, relics: {}, seen: {}, viewed: {}, cleared: {}, runs: 0, quits: 0, wins: 0, bestAct: 0, newUnlocks: [], done: [], last: null, vet: false, reveal: null, shown: {}, endlessBest: 0, endlessBy: {}, log: [] };
  }
  // ---- battle report (runlog) ----
  // Compact on purpose (it rides in the export code, 10 of them): defaults are left out.
  // entry = {key (run.uid, else the seed: the dedupe key), seed, at (Date.now() when logged, meta layer), rv (combat
  //   RULES_VERSION), school, result:'won'|'lost'|'quit', cleared? (game cleared), act, floor, endless? (endless bosses
  //   beaten), turns (all fights), hp, maxHp, gold,
  //   deck:['strike*5', 'arc+', 'arc+*2'] (card id, '+' = upgraded, '*n' = n copies; deck order, first copy's place),
  //   relics:[id],
  //   death? (lost only): {enc, act, type, ef? (endless fight n), source:'attack'|'pattern'|'selfDestruct'|'self'|'unknown',
  //     def, name, boss?, tier? (elite), row (the enemy), step, move (pattern step index / name), card | relic (self cost),
  //     dmg (hp lost to the hit), amount (before block, when more), hp, block (just before it), turn},
  //   fights?: [[enc, type, act, ef, won 1|0, turns, hpBefore, hpAfter]] (the last 5, oldest first),
  //   ovf?: [n, dmg] (polish-1, 溢流: carries that did damage and the damage they did, the whole run; left out when 0)}
  // Sanitized like the rest: unknown fields dropped, strings trimmed, lists capped; an entry without a key is dropped.
  function str(x, n) { return typeof x === 'string' ? x.slice(0, n || LOG_STR) : typeof x === 'number' && Number.isFinite(x) ? String(x).slice(0, n || LOG_STR) : ''; }
  function time(x) { x = Math.floor(Number(x)); return Number.isFinite(x) && x > 0 ? Math.min(x, 1e14) : 0; } // ms since 1970
  const DECK_RE = /^[A-Za-z0-9_-]{1,64}\+?(\*[1-9][0-9]?)?$/;
  // [{id, upgraded}] -> ['strike*5', 'arc+'] (grouped by id + upgrade, first-seen order)
  function deckTokens(deck) {
    const n = new Map();
    for (const c of deck || []) { if (!c || typeof c.id !== 'string') continue; const t = c.id + (c.upgraded ? '+' : ''); n.set(t, (n.get(t) || 0) + 1); }
    return Array.from(n, ([t, k]) => (k > 1 ? t + '*' + Math.min(k, 99) : t));
  }
  // a fight: run.fights object ({enc, type, act, ef, won, turns, hp0, hp1}) or a stored tuple -> the tuple
  function cleanFight(f) {
    if (Array.isArray(f)) f = { enc: f[0], type: f[1], act: f[2], ef: f[3], won: f[4] === 1 || f[4] === true, turns: f[5], hp0: f[6], hp1: f[7] };
    if (!f || typeof f !== 'object') return null;
    return [str(f.enc, 40), str(f.type, 8), nat(f.act), nat(f.ef), f.won === true ? 1 : 0, nat(f.turns), nat(f.hp0), nat(f.hp1)];
  }
  function cleanDeath(d) {
    if (!d || typeof d !== 'object' || Array.isArray(d)) return null;
    const out = { enc: str(d.enc, 40), act: nat(d.act), type: str(d.type, 8) };
    if (nat(d.ef)) out.ef = nat(d.ef);
    out.source = str(d.source, 16) || 'unknown';
    if (typeof d.def === 'string' && ID_RE.test(d.def)) out.def = d.def;
    if (d.name != null) out.name = str(d.name);
    if (d.boss === true) out.boss = true;
    else if (d.tier != null && d.tier !== 'normal' && d.tier !== 'boss') out.tier = str(d.tier, 8);
    if (d.row != null) out.row = nat(d.row);
    if (d.step != null) out.step = nat(d.step);
    if (d.move != null) out.move = str(d.move);
    if (typeof d.card === 'string' && ID_RE.test(d.card)) out.card = d.card;
    if (typeof d.relic === 'string' && ID_RE.test(d.relic)) out.relic = d.relic;
    out.dmg = nat(d.dmg);
    if (nat(d.amount) > out.dmg) out.amount = nat(d.amount);
    for (const k of ['hp', 'block', 'turn']) out[k] = nat(d[k]);
    return out;
  }
  function cleanEntry(e) {
    if (!e || typeof e !== 'object' || Array.isArray(e)) return null;
    const key = str(e.key, 48);
    if (!key || ['won', 'lost', 'quit'].indexOf(e.result) < 0) return null;
    const out = { key, seed: str(e.seed, 32), at: time(e.at), rv: str(e.rv, 16), school: SCHOOLS.indexOf(e.school) >= 0 ? e.school : null, result: e.result };
    if (e.cleared === true) out.cleared = true;
    out.act = nat(e.act); out.floor = nat(e.floor);
    if (nat(e.endless)) out.endless = nat(e.endless);
    out.turns = nat(e.turns); out.hp = nat(e.hp); out.maxHp = nat(e.maxHp); out.gold = nat(e.gold);
    out.deck = Array.isArray(e.deck) ? e.deck.filter((x) => typeof x === 'string' && DECK_RE.test(x)).slice(0, LOG_DECK) : [];
    out.relics = idList(e.relics).slice(0, LOG_RELICS);
    const death = e.result === 'lost' ? cleanDeath(e.death) : null;
    if (death) out.death = death;
    const fights = Array.isArray(e.fights) ? e.fights.map(cleanFight).filter(Boolean).slice(-LOG_FIGHTS) : [];
    if (fights.length) out.fights = fights;
    const ovf = Array.isArray(e.ovf) ? [nat(e.ovf[0]), nat(e.ovf[1])] : null;
    if (ovf && (ovf[0] || ovf[1])) out.ovf = ovf;
    return out;
  }
  // a list of entries -> clean, one per key (the first one wins), the newest LOG_CAP by `at` (stable: ties keep order)
  function logList(x) {
    const seen = {}, out = [];
    if (Array.isArray(x)) for (const e of x) { const c = cleanEntry(e); if (c && !seen[c.key]) { seen[c.key] = true; out.push(c); } }
    return out.map((e, i) => [e, i]).sort((p, q) => p[0].at - q[0].at || p[1] - q[1]).map((p) => p[0]).slice(-LOG_CAP);
  }
  // the battle report of a run that ends now (pure but for `at`). cs (optional): the combat that was just lost, when
  // G.Run.finishCombat has not written it into the run yet (combat.js persist settles a loss at once).
  function logEntry(run, result, cs) {
    const live = !!(cs && cs.status === 'lost' && !run.over && G.Run && G.Run.fightInfo);
    const fights = (Array.isArray(run.fights) ? run.fights.slice() : []);
    if (live) fights.push(G.Run.fightInfo(run, cs));
    const death = result !== 'lost' ? null : live ? G.Run.deathInfo(run, cs) : run.death || null;
    return cleanEntry({
      key: runKey(run), seed: run.seed, at: Date.now(), rv: G.Combat && G.Combat.RULES_VERSION, school: runSchool(run), result, cleared: !!run.cleared,
      act: run.act || 1, floor: run.floor || 0, endless: run.endless ? run.endlessDepth || 0 : 0,
      turns: (run.turns || 0) + (live ? cs.turn || 0 : 0), hp: result === 'lost' ? 0 : run.hp, maxHp: run.maxHp, gold: run.gold,
      deck: deckTokens(run.deck), relics: run.relics || [], death, fights,
      ovf: live && G.Run.addOverflow ? G.Run.addOverflow(run.ovf, cs) : run.ovf,
    });
  }
  // record a run's battle report once (by run key) -> true when it was added (the caller commits)
  function logRun(st, run, result, cs) {
    if (!run || run.seed == null) return false;
    const key = runKey(run);
    if (st.log.some((e) => e.key === key)) return false;
    const e = logEntry(run, result, cs);
    if (!e) return false;
    st.log = st.log.concat([e]).slice(-LOG_CAP);
    return true;
  }
  function nat(x) { x = Math.floor(Number(x)); return Number.isFinite(x) && x > 0 ? Math.min(x, 1e9) : 0; }
  // endless-1: {school: endless bosses beaten} for the known schools only
  function schoolNats(x) {
    const out = {};
    if (x && typeof x === 'object' && !Array.isArray(x)) for (const s of SCHOOLS) { const n = nat(x[s]); if (n) out[s] = n; }
    return out;
  }
  function lastAct() { return (G.Balance && G.Balance.acts) || 3; }
  function idSet(x) {
    const out = {};
    if (Array.isArray(x)) { for (const id of x) if (typeof id === 'string' && ID_RE.test(id)) out[id] = true; }
    else if (x && typeof x === 'object') { for (const id of Object.keys(x)) if (x[id] && ID_RE.test(id)) out[id] = true; }
    return out;
  }
  function idList(x) {
    const out = [];
    if (Array.isArray(x)) for (const id of x) if (typeof id === 'string' && ID_RE.test(id) && out.indexOf(id) < 0) out.push(id);
    return out;
  }
  function seedList(x) {
    const out = [];
    if (Array.isArray(x)) for (const s of x) { const k = String(s); if ((typeof s === 'string' || typeof s === 'number') && k.length <= 32 && out.indexOf(k) < 0) out.push(k); }
    return out.slice(-DONE_CAP);
  }
  function isFreshId(st, id) { return (st.unlocked[id] || st.relics[id]) && !st.viewed[id]; }
  function sanitizeLast(l) {
    if (!l || typeof l !== 'object' || (typeof l.seed !== 'string' && typeof l.seed !== 'number')) return null;
    const groups = Array.isArray(l.groups) ? l.groups.filter((g) => g && typeof g === 'object').slice(0, 12).map((g) => ({
      reason: typeof g.reason === 'string' ? g.reason.slice(0, 40) : '', name: typeof g.name === 'string' ? g.name.slice(0, 20) : '',
      school: SCHOOLS.indexOf(g.school) >= 0 ? g.school : undefined,
      cards: idList(g.cards), relics: idList(g.relics), news: g.news === true ? true : undefined })) : [];
    return { seed: String(l.seed), cards: idList(l.cards || l.ids), relics: idList(l.relics), schools: idList(l.schools).filter((x) => SCHOOLS.indexOf(x) >= 0), groups };
  }
  function sanitizeReveal(r) {
    if (!r || typeof r !== 'object' || typeof r.key !== 'string' || !ID_RE.test(r.key)) return null;
    const l = sanitizeLast({ seed: r.key, cards: r.cards, relics: r.relics, schools: r.schools, groups: r.groups });
    return { key: r.key, cards: l.cards, relics: l.relics, schools: l.schools, groups: l.groups };
  }
  // Any input (parsed JSON, garbage, older shapes) -> a valid meta object. Unknown / bad fields are dropped.
  function sanitize(o) {
    const d = blank();
    if (!o || typeof o !== 'object' || Array.isArray(o) || o.v !== 1) return d;
    d.unlocked = idSet(o.unlocked); d.relics = idSet(o.relics); d.seen = idSet(o.seen); d.viewed = idSet(o.viewed);
    const cl = idSet(o.cleared); for (const s of SCHOOLS) if (cl[s]) d.cleared[s] = true;
    d.runs = nat(o.runs); d.quits = nat(o.quits); d.wins = nat(o.wins); d.bestAct = nat(o.bestAct);
    d.endlessBest = nat(o.endlessBest); d.endlessBy = schoolNats(o.endlessBy);
    d.newUnlocks = idList(o.newUnlocks).filter((id) => isFreshId(d, id));
    d.done = seedList(o.done);
    d.last = sanitizeLast(o.last);
    d.vet = o.vet === true;
    d.shown = idSet(o.shown);
    d.reveal = sanitizeReveal(o.reveal);
    if (d.reveal && d.shown[d.reveal.key]) d.reveal = null;
    d.log = logList(o.log);
    return d;
  }
  function parseRaw(raw) {
    if (raw == null) return null;
    try { const o = typeof raw === 'string' ? JSON.parse(raw) : raw; return o && o.v === 1 ? sanitize(o) : null; } catch (e) { return null; }
  }
  // Union merge (commutative for everything but `last`, which is only a display hint).
  function merge(a, b) {
    a = sanitize(a); b = sanitize(b);
    const m = blank();
    for (const k of ['unlocked', 'relics', 'seen', 'viewed', 'cleared']) m[k] = Object.assign({}, a[k], b[k]);
    m.runs = Math.max(a.runs, b.runs); m.quits = Math.max(a.quits, b.quits); m.wins = Math.max(a.wins, b.wins); m.bestAct = Math.max(a.bestAct, b.bestAct);
    m.endlessBest = Math.max(a.endlessBest, b.endlessBest);
    for (const s of SCHOOLS) { const n = Math.max(a.endlessBy[s] || 0, b.endlessBy[s] || 0); if (n) m.endlessBy[s] = n; }
    m.newUnlocks = idList(a.newUnlocks.concat(b.newUnlocks)).filter((id) => isFreshId(m, id));
    m.done = seedList(a.done.concat(b.done.filter((s) => a.done.indexOf(s) < 0)));
    m.last = a.last || b.last;
    m.vet = a.vet || b.vet;
    m.shown = Object.assign({}, a.shown, b.shown);
    m.reveal = joinReveal(a.reveal && !m.shown[a.reveal.key] ? a.reveal : null, b.reveal && !m.shown[b.reveal.key] ? b.reveal : null);
    m.log = logList(a.log.concat(b.log)); // runlog: union by key, the newest LOG_CAP
    return m;
  }
  function sameData(a, b) { return JSON.stringify(sanitize(a)) === JSON.stringify(sanitize(b)); }

  // ---- pending reveal (hotfix-m5a) ----
  // Two pending reveals join into one, in a canonical order (table order), keyed by its content: the join is
  // commutative and idempotent, so the union merge stays a union and two devices that granted the same batches agree
  // on the key (once shown on one, shown on both).
  const ORDER = {};
  LOCKED_START.concat(LOCKED_RELICS).forEach((id, i) => { if (ORDER[id] == null) ORDER[id] = i; });
  const ordered = (ids) => idList(ids).sort((x, y) => (ORDER[x] != null ? ORDER[x] : 1e6) - (ORDER[y] != null ? ORDER[y] : 1e6) || (x < y ? -1 : x > y ? 1 : 0));
  function ruleIndex(name) { const i = UNLOCK_RULES.findIndex((r) => r.name === name); return i < 0 ? 1e6 : i; }
  function makeReveal(cards, relics, schools, groups) {
    const out = { key: '', cards: ordered(cards), relics: ordered(relics), schools: SCHOOLS.filter((x) => schools.indexOf(x) >= 0), groups: [] };
    const seen = {};
    for (const g of groups) { const k = g.name + '|' + g.reason; if (!seen[k]) { seen[k] = true; out.groups.push(g); } }
    out.groups.sort((x, y) => ruleIndex(x.name) - ruleIndex(y.name) || (x.reason < y.reason ? -1 : x.reason > y.reason ? 1 : 0));
    out.key = 'rv' + hashSeed(out.schools.concat(out.cards, ['|'], out.relics).join(',')).toString(36);
    return out;
  }
  function joinReveal(a, b) {
    if (!a || !b) return a || b ? JSON.parse(JSON.stringify(a || b)) : null;
    if (a.key === b.key) return JSON.parse(JSON.stringify(a));
    return makeReveal(a.cards.concat(b.cards), a.relics.concat(b.relics), a.schools.concat(b.schools), JSON.parse(JSON.stringify(a.groups.concat(b.groups))));
  }
  // add a grant result ({cards, relics, schools, groups}) to the pending reveal
  function addReveal(st, out) {
    if (!out.groups.length) return;
    const r = makeReveal(out.cards, out.relics, out.schools, JSON.parse(JSON.stringify(out.groups)));
    st.reveal = joinReveal(st.reveal && !st.shown[st.reveal.key] ? st.reveal : null, r);
  }

  // ns1a (advisor Q9): a returning player sees the release's open-from-start cards once in the menu reveal ("本版新牌").
  // Show only, nothing is unlocked; new players meet them in rewards anyway. Marked in st.shown so it never repeats.
  const NEWS = { key: 'news_ns1a', name: '本版新牌', reason: '新版本', cards: ['grid_link', 'plasma_ignition', 'evo_warhead', 'holo_mirror'] };
  function newsGroup(st) {
    if (st.shown[NEWS.key] || !(st.runs > 0 || st.vet || st.quits > 0)) return null;
    const c = cards();
    const ids = NEWS.cards.filter((id) => c[id] && (!CARD_RULE[id] || st.unlocked[id]));
    return ids.length ? { reason: NEWS.reason, name: NEWS.name, cards: ids, relics: [], news: true } : null;
  }

  // ---- conditions ----
  function holds(c, st) {
    if (!c) return false;
    if (c.any) return c.any.some((x) => holds(x, st));
    if (c.bossAct1) return st.bestAct >= 2 || st.wins > 0;
    if (c.bossAct2) return st.bestAct >= 3 || st.wins > 0;
    if (c.runs != null) return st.runs >= c.runs;
    if (c.quits != null) return (st.quits || 0) >= c.quits;
    if (c.wins != null) return st.wins >= c.wins;
    if (c.cleared) return !!st.cleared[c.cleared];
    if (c.clearedSchools != null) return Object.keys(st.cleared).length >= c.clearedSchools;
    return false;
  }

  // a batch is due when its condition holds, or for a migrated veteran when it is one of VETERAN_RULES
  function applies(rule, st) { return holds(rule.cond, st) || (st.vet && VETERAN_RULES.indexOf(rule.id) >= 0); }

  // ---- local storage (same fallback as G.Save) ----
  let storage = null, state = null, freshLoad = false;
  // fixes2 #1: the shared G.LocalStore (src/core/local-store.js); setStorage(s) injects another store (tests)
  function store() { return storage || G.LocalStore; }
  function S() {
    if (!state) {
      let raw = null;
      try { raw = store().getItem(Meta.KEY); } catch (e) { raw = null; }
      freshLoad = raw == null;
      state = parseRaw(raw) || blank();
    }
    return state;
  }
  function persistLocal() {
    const raw = JSON.stringify(state);
    store().setItem(Meta.KEY, raw);
  }
  function commit() { persistLocal(); pushRemote(); }

  // ---- cloud mirror: one write at a time, latest value wins; each write reads + merges the cloud copy first ----
  let remote = null, dirty = false, writing = false, flushP = null;
  function pushRemote() {
    if (!remote) return;
    dirty = true;
    if (!writing) flushP = flush();
  }
  async function flush() {
    if (writing || !remote) return;
    writing = true;
    try {
      while (dirty) {
        dirty = false;
        try {
          const rem = parseRaw(await remote.get());
          if (rem) { const m = merge(S(), rem); if (!sameData(m, state)) { state = m; persistLocal(); } }
        } catch (e) { /* offline: write our copy anyway */ }
        try { await remote.set(JSON.stringify(S())); } catch (e) { /* refused: local copy stays */ }
      }
    } finally { writing = false; }
  }

  function cards() { return (G.Data && G.Data.cards) || {}; }
  function relics() { return (G.Data && G.Data.relics) || {}; }
  function schoolOf(id) { const d = cards()[id]; return (d && d.school) || 'neutral'; }
  // the school a won run cleared with: run.starterSchool; older runs without it: the most common school in the deck
  function runSchool(run) {
    if (run.starterSchool && SCHOOLS.indexOf(run.starterSchool) >= 0) return run.starterSchool;
    const n = {};
    for (const c of run.deck || []) { const s = schoolOf(c && c.id); if (SCHOOLS.indexOf(s) >= 0) n[s] = (n[s] || 0) + 1; }
    let best = null;
    for (const s of SCHOOLS) if (n[s] && (!best || n[s] > n[best])) best = s;
    return best;
  }
  // rules in `ids` order, with the combo batch of `school` moved up to where the first combo batch was
  function schoolFirst(rules, school) {
    const out = rules.slice();
    const i = out.findIndex((r) => r.cond && r.cond.cleared === school), j = out.findIndex((r) => r.cond && r.cond.cleared);
    if (school && i > j && j >= 0) out.splice(j, 0, out.splice(i, 1)[0]);
    return out;
  }
  // a school with a rule that still has locked cards in st (the 4 base schools have no rule: always open)
  function schoolShut(st, school) {
    const r = SCHOOL_RULE[school], c = cards();
    return !!r && !r.cards.every((id) => !c[id] || !!st.unlocked[id]);
  }
  // integrate-m5b (laser-1 §9.2): a school card in a non-school batch (laser_matrix in epic1, rainbow_cannon in epic2)
  // waits while its school is locked: it is not granted, revealed or picked by the per-run guarantee with its own batch.
  // grantDue walks the table in order and the school rules come first, so the call that opens the school also grants
  // (and reveals) the cards that were waiting for it, under their own batch's name.
  function waiting(rule, id, st) { const d = cards()[id]; return !rule.school && !!d && schoolShut(st, d.school); }
  // what a batch still has to grant: locked, existing, and (unless `all`: the end-screen goal count) not waiting for a school
  function lockedIn(rule, st, all) {
    const c = cards(), r = relics();
    return { cards: rule.cards.filter((id) => c[id] && !st.unlocked[id] && (all || !waiting(rule, id, st))), relics: rule.relics.filter((id) => r[id] && !st.relics[id]) };
  }
  function grant(st, ids, kind) {
    for (const id of ids) {
      if (kind === 'relic') st.relics[id] = true; else st.unlocked[id] = true;
      if (st.newUnlocks.indexOf(id) < 0 && !st.viewed[id]) st.newUnlocks.push(id);
    }
  }
  // Grant everything still locked in every due batch (applies()). -> {cards, relics, schools, groups}; a group's reason
  // is the rule's own ("完成 1 局"), or VETERAN_REASON when only the veteran list made it due.
  function grantDue(st) {
    const out = { cards: [], relics: [], schools: [], groups: [] };
    for (const rule of UNLOCK_RULES) {
      if (!applies(rule, st)) continue;
      const l = lockedIn(rule, st);
      if (!l.cards.length && !l.relics.length) continue;
      grant(st, l.cards, 'card'); grant(st, l.relics, 'relic');
      out.cards.push.apply(out.cards, l.cards); out.relics.push.apply(out.relics, l.relics);
      const gr = { reason: holds(rule.cond, st) ? rule.reason(st) : VETERAN_REASON, name: rule.name, cards: l.cards, relics: l.relics };
      if (rule.school) { gr.school = rule.school; out.schools.push(rule.school); }
      out.groups.push(gr);
    }
    return out;
  }
  // the counters of a finished or abandoned run (once per run: the caller checks st.done)
  function countRun(st, run, won) {
    st.runs += 1;
    if (won) st.wins += 1;
    st.bestAct = Math.max(st.bestAct, Math.min(lastAct(), Math.floor(run.act || 1))); // endless-1: capped at the last act
    if (won) { const s = runSchool(run); if (s) st.cleared[s] = true; }
  }
  function runKey(run) { return run.uid != null ? String(run.uid) : String(run.seed); }

  const Meta = G.Meta = {
    KEY: 'neon-meta-v1',
    UNLOCK_RULES, GUARANTEE, LOCKED_START, LOCKED_RELICS,
    setStorage(s) { storage = G.LocalStore.wrap(s); state = null; },
    reload() { state = null; return S(); },
    get data() { return S(); },
    // true when this device had no meta save at all when it was first read (first load of the meta version)
    get freshLoad() { S(); return freshLoad; },
    sanitize, merge, parseRaw, holds, LOG_CAP,
    // runlog: the battle reports (a copy, newest last)
    log() { return JSON.parse(JSON.stringify(S().log)); },
    isUnlocked(id) { return !CARD_RULE[id] || !!S().unlocked[id]; },
    isRelicUnlocked(id) { return !RELIC_RULE[id] || !!S().relics[id]; },
    isSeen(id) { return !!S().seen[id]; },
    // the batch that unlocks a card / relic (null when it is free from the start)
    ruleOf(id) { return CARD_RULE[id] || RELIC_RULE[id] || null; },
    // the rule whose hint the codex shows on a locked card: its batch, or its school's rule when the card waits for its
    // school and opening the school is all it takes: the batch is already due (integrate-m5b: laser_matrix after an
    // act-1 boss), or the school's own run count also makes the batch due (acceptance-m5b suggestion 2: laser_matrix for
    // a brand-new player: "完成 2 局" opens laser AND epic batch 1). rainbow_cannon (epic 2: act-2 boss or 4 runs) keeps
    // its own hint until that batch is due.
    hintRule(id) {
      const r = Meta.ruleOf(id), d = cards()[id], st = S();
      if (!r || RELIC_RULE[id] === r || !waiting(r, id, st)) return r;
      const sr = SCHOOL_RULE[d.school];
      if (applies(r, st)) return sr;
      const n = sr.cond && sr.cond.runs;
      if (n != null && holds(r.cond, Object.assign({}, st, { runs: Math.max(st.runs, n) }))) return sr;
      return r;
    },
    // m5a: school unlocks. A school with no rule (the 4 base schools) is always open.
    schoolRule(school) { return UNLOCK_RULES.find((r) => r.school === school) || null; },
    isSchoolUnlocked(school) {
      const r = Meta.schoolRule(school);
      return !r || r.cards.every((id) => !cards()[id] || !!S().unlocked[id]);
    },
    // options for G.Run.newRun (main.js Flow.newGame): the locks, plus the starter of a school that was unlocked but
    // never offered yet (the first run after the unlock always offers it)
    runOpts() {
      const st = S(), c = cards();
      let ensure = null;
      for (const r of UNLOCK_RULES) {
        if (!r.school || !Meta.isSchoolUnlocked(r.school)) continue;
        const starter = r.cards.find((id) => c[id] && c[id].rarity === 'starter');
        if (starter && !st.seen[starter]) { ensure = starter; break; }
      }
      return { locked: Meta.lockedCards(), lockedRelics: Meta.lockedRelics(), ensure };
    },
    // ids still locked (only ones that exist in the data), in table order
    // m5b: a card of a school that is still locked stays locked even when its own batch came first (laser_matrix in
    // epic batch 1 can open on run 1, the laser school only after 2 runs)
    lockedCards() {
      const c = cards(), u = S().unlocked;
      const shut = {};
      for (const r of UNLOCK_RULES) if (r.school && !Meta.isSchoolUnlocked(r.school)) shut[r.school] = true;
      return LOCKED_START.filter((id) => c[id] && (!u[id] || (shut[c[id].school] && CARD_RULE[id] && !CARD_RULE[id].school)));
    },
    lockedRelics() { const r = relics(), u = S().relics; return LOCKED_RELICS.filter((id) => r[id] && !u[id]); },
    // A saved, unfinished run brought up to the current locks (main.js Flow.relock: on resume, after the cloud merge).
    // acceptance-m5b S2-1: unlocks only grow, so whatever is locked now was locked (or did not exist yet) when the run
    // started: recompute from the current table instead of patching the old lists. A run saved by an older version
    // (m5a / M4) then also locks content added since (laser_matrix in epic1, combo_laser, the laser relics); unlocks
    // since the run started (a cloud merge, a catch-up) come out. Cards the deck already holds and relics the run
    // already owns stay out of the lists (they are the player's). -> true when run.locked / run.lockedRelics changed.
    relockRun(run) {
      if (!run || run.over) return false;
      if (run.daily) return false; // daily-1: a daily run is always fully unlocked (docs/design/daily.md §2.4)
      const deck = new Set((run.deck || []).map((c) => c && c.id)), own = new Set(run.relics || []);
      const nl = Meta.lockedCards().filter((id) => !deck.has(id)), nr = Meta.lockedRelics().filter((id) => !own.has(id));
      const same = (a, b) => Array.isArray(b) && a.length === b.length && a.every((x, i) => x === b[i]);
      if (same(nl, run.locked) && same(nr, run.lockedRelics)) return false;
      run.locked = nl; run.lockedRelics = nr;
      return true;
    },
    // ids: card id, {id} or arrays of them. Returns the ids that were new.
    recordSeen(ids) {
      const st = S(), c = cards(), fresh = [];
      const list = Array.isArray(ids) ? ids : [ids];
      for (const x of list) {
        const id = x && typeof x === 'object' ? x.id : x;
        if (typeof id !== 'string' || !c[id] || st.seen[id]) continue;
        st.seen[id] = true; fresh.push(id);
      }
      if (fresh.length) commit();
      return fresh;
    },
    // everything the player can see in a run right now: the deck + the cards on offer (reward / shop / starter pick)
    recordRun(run) {
      if (!run || run.daily) return []; // daily-1: daily runs never touch meta progress (docs/design/daily.md §3.3)
      const ids = (run.deck || []).map((c) => c && c.id);
      const p = run.pending;
      if (p && p.payload) {
        if (p.kind === 'reward' || p.kind === 'starter') ids.push.apply(ids, p.payload.cardChoices || p.payload.choices || []);
        if (p.kind === 'shop') for (const it of p.payload.items || []) if (it && it.kind === 'card') ids.push(it.id);
      }
      return Meta.recordSeen(ids);
    },
    // Settle a finished run (won or lost): counters, then every batch whose condition now holds unlocks; when none
    // does, GUARANTEE unlocks one card early. Once per run.seed; a repeat call changes nothing and returns the same
    // result again when it is the last settled run (so the end screen can re-enter).
    // -> {cards:[id], relics:[id], groups:[{reason, name, cards, relics}]}
    // runlog: cs (optional, combat.js persist) is the combat just lost. The battle report is written once per run when
    // the run really ends (run.over, or a loss settled from the combat): not at 「继续 · 无尽」, which settles a run that
    // goes on; its report comes when the endless run ends (a death, 结束本局), even though finishRun dedupes by then.
    finishRun(run, result, cs) {
      const none = { cards: [], relics: [], schools: [], groups: [] };
      if (!run || run.seed == null || run.daily) return none; // daily-1: no counters, unlocks, battle report
      // dedupe key: run.uid (set at new game, acceptance-m4 S4: seeds alone can repeat); old saves fall back to the seed
      const st = S(), key = runKey(run);
      const ended = run.over === 'won' || run.over === 'lost' ? run.over : result === 'lost' ? 'lost' : null;
      const logged = ended ? logRun(st, run, ended, cs) : false;
      if (st.done.indexOf(key) >= 0) {
        if (logged) commit();
        return st.last && st.last.seed === key ? JSON.parse(JSON.stringify({ cards: st.last.cards, relics: st.last.relics, schools: st.last.schools || [], groups: st.last.groups })) : none;
      }
      const won = result === 'won' || run.over === 'won';
      countRun(st, run, won);
      const out = grantDue(st);
      if (!out.groups.length) {
        let rule = null, left = [];
        const order = schoolFirst(GUARANTEE.rules.map((rid) => UNLOCK_RULES.find((x) => x.id === rid)).filter(Boolean), runSchool(run));
        for (const r of order) {
          const l = lockedIn(r, st).cards;
          if (l.length) { rule = r; left = l; break; }
        }
        if (left.length) {
          const seedNum = typeof run.seed === 'number' ? run.seed : hashSeed(key);
          const rng = G.RNG.create(((seedNum >>> 0) ^ 0x6d657461) >>> 0);   // 'meta'
          // prefer the school this run played
          const sch = runSchool(run);
          const mine = left.filter((id) => schoolOf(id) === sch);
          const ids = rng.shuffle(mine).concat(rng.shuffle(left.filter((id) => schoolOf(id) !== sch))).slice(0, GUARANTEE.n);
          grant(st, ids, 'card');
          out.cards.push.apply(out.cards, ids);
          out.groups.push({ reason: GUARANTEE.reason, name: rule.name, cards: ids, relics: [] });
        }
      }
      st.done.push(key); if (st.done.length > DONE_CAP) st.done = st.done.slice(-DONE_CAP);
      st.last = { seed: key, cards: out.cards.slice(), relics: out.relics.slice(), schools: out.schools.slice(), groups: JSON.parse(JSON.stringify(out.groups)) };
      commit();
      return out;
    },
    // Migration: a player who played before meta progress existed gets VETERAN_RULES at once (only on pristine
    // meta data: no settled run, not migrated yet). Returns the unlocked ids, or [] when nothing happened.
    // hotfix-m5a: what it grants also goes to the menu reveal ("老玩家直接开放").
    migrateVeteran() {
      const st = S();
      if (st.vet || st.runs > 0 || st.done.length) return [];
      st.vet = true;
      const out = grantDue(st);
      addReveal(st, out);
      commit();
      return out.cards.concat(out.relics);
    },
    // hotfix-m5a (acceptance-m5a S1-1): grant every batch that is due but still has locked content. Batches only
    // grow (a new school, new cards in an old batch), and finishRun only checks them when a run ends, so a player whose
    // condition already held (runs >= 1, an act-1 boss beaten, a veteran) would wait a whole run for content they
    // already earned. Called after the meta loads, after the cloud copy merges in, and after a backup import.
    // The result is queued for the menu reveal (pendingReveal) and synced. -> {cards, relics, schools, groups}
    // opts.hold: a cloud copy may still merge in (boot inside claude.ai) - a player with no progress here is not yet
    // known to be new, so the 本版新牌 mark below waits for the catch-up after the merge.
    catchUp(opts) {
      const st = S();
      const out = grantDue(st);
      if (out.groups.length) addReveal(st, out);
      // ns1a (Q9): the release's new open cards join the menu reveal once; not part of the result (nothing unlocked).
      // A player with no progress yet meets them in play: marked as shown without a reveal (else they would get
      // "本版新牌" after their first run).
      const news = newsGroup(st);
      let quiet = false;
      if (news) { st.shown[NEWS.key] = true; addReveal(st, { cards: news.cards, relics: [], schools: [], groups: [news] }); }
      else if (!st.shown[NEWS.key] && !(opts && opts.hold)) { st.shown[NEWS.key] = true; quiet = true; }
      if (out.groups.length || news || quiet) commit();
      return out;
    },
    // hotfix-m5a (acceptance-m5a suggestion 5) / acceptance-m5a-2 S2-1: an abandoned run ("放弃本局", or a new game over
    // a saved run) is counted in st.quits, NOT in st.runs: it unlocks the gravity school (the only batch with a quits
    // condition) but never the "打完 N 局" epic batches, and it is never a win, and has no per-run guarantee. bestAct still
    // counts (an act-1 boss beaten in an abandoned run was beaten). Once per run (same key as finishRun). Its unlocks go
    // to the menu reveal. (Metas from 11857ec that counted abandons in runs can't be told apart: left as they are.)
    abandonRun(run) {
      const none = { cards: [], relics: [], schools: [], groups: [] };
      if (!run || run.seed == null || run.over || run.daily) return none;
      const st = S(), key = runKey(run);
      // runlog: an abandoned run (an endless run too, already settled at 「继续 · 无尽」) is reported as 'quit'
      const logged = logRun(st, run, 'quit');
      if (st.done.indexOf(key) >= 0) { if (logged) commit(); return none; }
      st.quits += 1;
      st.bestAct = Math.max(st.bestAct, Math.min(lastAct(), Math.floor(run.act || 1)));
      const out = grantDue(st);
      addReveal(st, out);
      st.done.push(key); if (st.done.length > DONE_CAP) st.done = st.done.slice(-DONE_CAP);
      commit();
      return out;
    },
    // endless-1: the endless record of a run (endless bosses beaten, overall and for its school). Separate from finishRun (which
    // settles a run once, at 「继续 · 无尽」): a max, so calling it again (the end screen re-entering, a run overwritten
    // by a new game) changes nothing. A run that beat no endless boss records nothing.
    // -> {depth, school, best, schoolBest, newBest, newSchoolBest}
    recordEndless(run) {
      const st = S();
      const depth = run && run.endless && !run.daily ? nat(run.endlessDepth) : 0;
      const school = run ? runSchool(run) : null;
      const out = { depth, school, best: st.endlessBest, schoolBest: (school && st.endlessBy[school]) || 0, newBest: false, newSchoolBest: false };
      if (run && run.daily) return out; // daily-1: no endless record, no battle report
      // runlog: an ended endless run (end screen: a death or 结束本局) gets its battle report here too (once per run)
      if (run && (run.over === 'won' || run.over === 'lost') && logRun(st, run, run.over)) commit();
      if (!depth) return out;
      if (depth > st.endlessBest) { st.endlessBest = depth; out.newBest = true; }
      if (school && depth > (st.endlessBy[school] || 0)) { st.endlessBy[school] = depth; out.newSchoolBest = true; }
      out.best = st.endlessBest; out.schoolBest = (school && st.endlessBy[school]) || 0;
      if (out.newBest || out.newSchoolBest) commit();
      return out;
    },
    // the reveal waiting for the menu (a copy), or null; its key only (cheap, for polling every frame)
    pendingReveal() { const st = S(); return st.reveal && !st.shown[st.reveal.key] ? JSON.parse(JSON.stringify(st.reveal)) : null; },
    revealKey() { const st = S(); return st.reveal && !st.shown[st.reveal.key] ? st.reveal.key : null; },
    // the menu played it: never again, on any device
    ackReveal(key) {
      const st = S();
      key = key || (st.reveal && st.reveal.key);
      if (!key || !ID_RE.test(key)) return;
      st.shown[key] = true;
      if (st.reveal && st.reveal.key === key) st.reveal = null;
      commit();
    },
    // write the current data locally and to the cloud mirror now (hotfix-m5a S2-1: after a backup import)
    sync() { S(); commit(); },
    // playtest-3 S2: the next things to unlock, for the end screen -> [{name, hint, n}] (table order, at most `max`);
    // `school` (optional) puts that school's combo batch first among the combo batches
    nextGoals(max, school) {
      const st = S(), out = [];
      for (const rule of schoolFirst(UNLOCK_RULES, school)) {
        const l = lockedIn(rule, st, true), n = l.cards.length + l.relics.length;
        if (!n || applies(rule, st)) continue;
        out.push(rule.school ? { name: rule.name, hint: rule.hint, n, school: rule.school } : { name: rule.name, hint: rule.hint, n });
        if (out.length >= (max || 2)) break;
      }
      return out;
    },
    // write the (possibly blank) data once so the next load is no longer "fresh"
    touch() { S(); persistLocal(); },
    // fresh unlocks the player has not looked at yet (menu red dot / codex highlight); cards and relics
    newUnlocks() { const st = S(); return st.newUnlocks.filter((id) => isFreshId(st, id)); },
    hasNew() { return Meta.newUnlocks().length > 0; },
    markViewed() {
      const st = S();
      if (!st.newUnlocks.length) return;
      for (const id of st.newUnlocks) st.viewed[id] = true;
      st.newUnlocks = [];
      commit();
    },
    // codex numbers: collected = unlocked and seen (cards only)
    stats() {
      const st = S(), ids = Object.keys(cards());
      let collected = 0, unlocked = 0;
      for (const id of ids) { if (Meta.isUnlocked(id)) { unlocked++; if (st.seen[id]) collected++; } }
      return { collected, unlocked, total: ids.length, runs: st.runs, wins: st.wins, bestAct: Math.min(st.bestAct, lastAct()), cleared: Object.keys(st.cleared),
        endlessBest: st.endlessBest, endlessBy: Object.assign({}, st.endlessBy) };
    },
    // remote = { get: async () => raw|null, set: async raw => void }. Merges the cloud copy into the local one
    // (union) and writes the result back. Returns {changed, existed}: the cloud added something locally / a cloud
    // copy existed at all.
    async attachRemote(r) {
      let raw = null, failed = false;
      try { raw = await r.get(); } catch (e) { raw = null; failed = true; }
      remote = r;
      const rem = parseRaw(raw);
      const before = S();
      let changed = false;
      if (rem) { const m = merge(before, rem); changed = !sameData(m, before); state = m; if (changed) persistLocal(); }
      if (!rem || !sameData(rem, state)) pushRemote();
      // existed: null = the read failed (unknown), not "the cloud has no meta" (acceptance-m4 S2)
      return { changed, existed: failed ? null : !!rem };
    },
    get remoteAttached() { return !!remote; },
    // tests: resolves when queued cloud writes are done
    async idle() { while (flushP) { const p = flushP; await p; if (p === flushP) flushP = null; } },
  };
  function hashSeed(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
})();
