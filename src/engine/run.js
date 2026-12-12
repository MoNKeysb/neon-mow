// One run: map navigation, node resolution, rewards, rest, events, acts. Auto-saves via G.Save.
// All run randomness flows through run.rngState (G.Run.useRng), so a reloaded save replays identically.
(function () {
  // ---- Tunable numbers: docs/content/balance.md §2 (Task 6 may still tune them). ----
  G.Balance = {
    acts: 3,
    startHp: 75,
    startGold: 99,
    startDeck: ['strike', 'strike', 'strike', 'strike', 'strike', 'defend', 'defend', 'defend', 'defend'],
    starterPool: ['static_arc', 'ignite', 'cold_snap', 'assemble_bot', 'gravity_pull', 'laser_bolt', 'rewind_tap'], // m5a: + gravity, m5b: + laser, time1: + time (each one locked until its school unlocks) // newRun offers `starterChoices` of these (pending 'starter')
    starterChoices: 3,
    startRelics: [],
    restHealPct: 0.3,          // rest: heal floor(maxHp * pct)
    actHealPct: 0.5,           // entering the next act heals this share of missing hp
    eventMinHp: 1,             // event hp loss never drops below this
    goldReward: {              // [lo, hi] per combat type and act
      fight: { 1: [14, 20], 2: [18, 24], 3: [22, 28] },
      elite: { 1: [30, 40], 2: [35, 45], 3: [40, 50] },
      boss: { 1: [70, 70], 2: [85, 85], 3: [85, 85] },
    },
    chestGold: { 1: [25, 40], 2: [30, 45], 3: [35, 50] }, // chest: gold + a relic if one is left
    cardChoices: 3,
    cardRarity: {              // weights per combat type
      fight: { common: 60, uncommon: 33, rare: 7 },
      elite: { common: 40, uncommon: 45, rare: 15 },
      boss: {                  // by act (qa 平衡请求 4): act 1 rares are all minAct 2, so act 1 gives uncommons on purpose
        1: { common: 0, uncommon: 100, rare: 0 },
        2: { common: 0, uncommon: 0, rare: 100 },
        3: { common: 0, uncommon: 0, rare: 100 },
      },
    },
    rarePerAct: 3,             // fight / elite rewards: rare weight +3 per act after act 1 (taken from common)
    rewardUpgrade: { 1: 0, 2: 0.10, 3: 0.25 }, // chance each reward card comes upgraded (not boss rewards)
    mainSchoolSlot: 0.75,      // reward slot 1 comes from the main school with this chance
    poolGrowth: true,          // 平衡调整第 1 轮: ...x (school pool now / the pool without the new-skills cards), at most 1 (G.Rewards.mainSlotChance)
    poolSchools: 4,            // m5b reward focus: unrelated schools together weigh as much as (poolSchools - related) schools
    offSchoolMin: 0.25,        // ...but each unrelated school card never weighs less than this (G.Rewards.schoolBias)
    firstFightStarter: true,   // fixes2 #3: the run's first fight deals the starter school card into the opening hand (G.Combat begin)
    starterSchoolBonus: 3,     // main school: the school picked at the start counts this many extra cards (balance-2 M1)
    secondSchoolSlot: 0.4,     // reward slot 2 comes from the second school (>= secondSchoolMin cards) with this chance
    secondSchoolMin: 2,
    freshness: { mult: 0.5, min: 0.125 }, // a card already offered this run: weight x mult per time seen, never below min
    shatter: { pct: 0.2, min: 2 }, // base rule: a frozen enemy that dies deals round(maxHp x pct) to the 8 cells around it
    // ns1a 溢流: carries per line (6 = a whole column; nerf step 1 = 2, docs/design/ns1a.md §9.3); ovf1
    // (docs/design/overflow-stack.md): every hop x (1 + stackBonus x (stacks - 1)), at most maxMul, each hop at most hopCap
    // balance-2 round 2 (rule 2', docs/advisor/2026-12-07-balance2-round2.md §3): killShare = each carrying kill passes
    // overkill + the victim's max hp x killShare (0 = the pre-bal2b carry: overkill only)
    overflow: { maxCarries: 6, stackBonus: 0.5, maxMul: 2.5, hopCap: 999, killShare: 1.0 },
    plasmaCap: 20,                 // ns1a 等离子点火: each lightning hit deals at most this (advisor Q11)
    haltNoAttack: true,        // 平衡调整第 1 轮: a 停摆 enemy neither moves nor attacks in the coming enemy turn (was: still attacks)
    timeGuard: true,           // time1 (E36): a rewound / halted / delayed enemy is immune to all three through the next player turn
    newSkills: true,           // time1: false keeps the new-skills cards / relics (set 'time1') out of the reward and shop pools (sim A/B)
    thawGuard: true,           // balance-3: a freeze that runs out leaves the enemy immune to freeze through its next enemy turn
    frostChill: true,          // balance-4: a freeze that can't land (thaw guard / freeze resist) gives weak instead...
    frostChillCap: 1,          // ...topping weak up to at most this many stacks
    frostChillRest: 2,         // ...and an enemy chilled in turn T can't be chilled again before turn T + 1 + rest (balance-4 sim: 0 -> ~60%)
    relicFeedMin: 2,           // 平衡调整第 1 轮: a style relic (relic.needs) is only offered with this many feeding cards in the deck (G.Rewards.relicFed)
    relicTilt: 0.5,            // elite / chest relics: chance to pick from main school + neutral
    relicRarity: { common: 50, uncommon: 33, rare: 17 },
    eliteRelic: true,
    bossRelic: true,
    bossRelicChoices: 3,       // boss reward: choose 1 of up to this many boss relics (G.Run.takeRelic)
    firstEliteGuarantee: true, // first elite reward: slot 1 = a main-school uncommon power not owned yet (§2.5)
    unitOverflowAtk: 1,        // summon with a full unit row: the weakest unit gets this much atk instead (balance-2)
    easyFights: 2,             // first N normal fights of an act use encounters[act].easy when that act has one
    ownedRelicGold: 60,        // event relic{id} already owned -> this much gold instead
    actScale: {                // enemy hp/atk multipliers per act (applied in G.Combat.spawn via encounter.scale)
      1: { hp: 1, atk: 1 },
      2: { hp: 2.0, atk: 2.0 },
      3: { hp: 1.8, atk: 2.6 },
    },
    // qa 平衡请求 2: enemies that join mid-combat (wave deploy / queue refill, not the opening board, not trait spawns) get
    // round(maxHp x act share) shield for one round (G.Combat: enemyShield{entry:true}, then {expired:true}). 0 = off.
    entryShield: { act: { 1: 0, 2: 0.5, 3: 0 } },
    // 无尽模式 v1 (docs/design/endless-1.md, 玩家改动：只有首领战): after the last act's boss the run may go on as a chain of
    // boss fights (G.Run.nextAct(run, {endless: true})): no map, no other nodes. Endless fight n (1, 2, ...) is a boss of
    // the data pool (G.Run.endlessPool), drawn at random with the run's rng, never the one fought last, scaled
    // endlessScale(n) = last act's actScale x hp^(n-1) / atk^(n-1). The run stays on the last act (its reward tables). Before each fight actHealPct of the missing hp
    // comes back; a boss reward with no boss relic left pays relicGold instead.
    // Calibrated with node sim/run-sim.js --endless (docs/reviews/endless-1.md; bosses-1 pool: docs/reviews/bosses-1.md
    // 第 4 轮): per fight hp x1.15 / atk x1.08, the live endless-1 curve (docs/decisions.md 2026-12-07: the player races
    // the boss with burst damage, so the boss must stay killable in a few turns and may hit hard; the 12-06 hp-heavy
    // 1.26 / 1.035 curve is withdrawn). The boss's pattern steps grow with atk too; its link follows the hp curve
    // (G.Bosses.tuneFor).
    endless: {
      hp: 1.15, atk: 1.08,
      // per boss (bosses-1 x endless-1: keyed by the boss def id, every G.Bosses.pool('endless') boss has its own; all
      // fight with the act-3 escort and their bossTune.endless, so these only even them out: the eye hits hardest
      // (bossTune.endless atkMul 2), the siege's hits grow with its row; each boss loses ~18% of all its endless fights)
      boss: {
        neon_eye: { pattern: 0.9 },
        fission_core: { hp: 1.1 },
        // balance-2 round 2: hp 0.95 - after the gravity defence cut the carrier was the hardest endless boss (4-boss spread 6.1 > 5)
        void_carrier: { hp: 0.95, pattern: 0.9 },
        // siege: no armour in endless (bossTune.endless.dropTraits, docs/decisions.md 引力无尽回落 B); hp 1.18 picked from the
        // 1.15 / 1.18 / 1.22 sweep (docs/reviews/bosses-1.md 第 5 轮: 1.15 lets fire reach median 7, 1.22 puts gravity fight-1 over 15%)
        siege_colossus: { hp: 1.18, pattern: 1.05 },
      },
      relicGold: 100,
    },
    map: {
      floors: 12, minWidth: 2, maxWidth: 4, slots: 7,
      diagonalChance: 0.5,     // staircase edges: chance to advance both sides at once (fewer branches)
      fixedRows: { 0: 'fight', 5: 'chest', 10: 'rest' },
      weights: { fight: 35, event: 28, elite: 10, rest: 10, shop: 8, chest: 5 },
      eliteMinRow: 4, restMinRow: 4, shopMinRow: 2,
      minFights: 4,            // every start-to-boss path has at least this many normal fights (qa 平衡请求 5, playtest P2)
      maxEventRun: 2,          // ...and never more than this many events in a row
    },
    shop: {
      cardSlots: ['main', 'main', 'school', 'school', 'neutral'], // main school / random school / neutral
      cardRarity: { common: 55, uncommon: 35, rare: 10 },
      cardPrice: { common: [45, 55], uncommon: [70, 85], rare: [135, 160] },
      discounts: 1, discountMult: 0.5,   // this many random cards at this price multiplier (discount:true)
      relicSlots: ['common', 'uncommon', { rare: 50, uncommon: 50 }],
      relicPrice: { common: [140, 160], uncommon: [190, 215], rare: [250, 280], boss: [300, 320] },
      removeBase: 75, removeStep: 25,
    },
  };

  // ---- helpers ----
  function useRng(run, fn) {
    const rng = G.RNG.fromState(run.rngState);
    const out = fn(rng);
    run.rngState = rng.getState();
    return out;
  }
  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function currentNode(run) { return run.nodeId ? G.Map.node(run.map, run.nodeId) : null; }
  function pendingKind(run) { return run.pending ? run.pending.kind : null; }
  function addRelic(run, id) {
    if (!id || run.relics.includes(id)) return false;
    run.relics.push(id);
    const def = G.Data.relics[id];
    if (def && def.counter != null && run.relicState[id] === undefined) run.relicState[id] = def.counter;
    return true;
  }
  function byAct(table, act) { return table[act] || table[1]; }

  // ---- 无尽模式 (endless-1) ----
  // enemy hp / atk multipliers of endless fight n (1 = the first): the last act's, then compounding per fight, times
  // the boss's own constant (G.Balance.endless.boss[id]: the act-1 / act-2 bosses are lighter fights by design).
  // pattern: a boss's pattern steps (attack / shields, otherwise final values) grow with the atk curve too (hooks.js).
  // Fresh object.
  function endlessScale(n, bossId) {
    const B = G.Balance, E = B.endless || {}, base = Object.assign({ hp: 1, atk: 1 }, (B.actScale || {})[B.acts] || {});
    const k = Math.max(0, (Math.floor(n) || 1) - 1), ga = Math.pow(E.atk || 1, k);
    // own constants by boss id (an endless encounter id ex_<id> works too)
    const key = E.boss && !E.boss[bossId] && /^ex_/.test(bossId || '') ? bossId.slice(3) : bossId;
    const own = (E.boss && E.boss[key]) || {};
    return { hp: base.hp * Math.pow(E.hp || 1, k) * (own.hp || 1), atk: base.atk * ga * (own.atk || 1), pattern: (E.patternGrowth === false ? 1 : ga) * (own.pattern || 1) };
  }
  // the boss an encounter is about: its boss def id (bosses-1 encounters carry `boss`), else the encounter id
  function bossKey(enc) { return (enc && (enc.boss || enc.id)) || null; }
  // the endless boss pool (bosses-1 x endless-1): one encounter per boss of G.Bosses.pool('endless') (data order; a boss
  // def marked endless: false, like 霓虹君王, is never in it) built by G.Bosses.encounter(id, 4) = endless fight 1
  // (act-3 escort, bossTune.endless, id ex_<id>), plus G.Data.endlessBosses; an encounter marked endless: false or
  // whose boss def is endless: false stays out; first one of a boss wins
  function endlessPool() {
    const all = [];
    const add = (e) => {
      if (!e || !e.id || e.endless === false) return;
      const d = e.boss && G.Data.enemies[e.boss];
      if (d && d.endless === false) return;
      if (all.some((x) => bossKey(x) === bossKey(e))) return;
      all.push(e);
    };
    for (const id of G.Bosses.pool('endless')) add(G.Bosses.encounter(id, (G.Balance.acts || 3) + 1));
    for (const e of G.Data.endlessBosses || []) add(e);
    return all;
  }
  // the bosses endless fight n may draw: the pool minus the one fought last (run.lastBoss = a boss id; an encounter id
  // from an older save works too), never back to back
  function endlessBosses(run) {
    const all = endlessPool(), last = run && run.lastBoss;
    const rest = all.filter((e) => bossKey(e) !== last && e.id !== last);
    return rest.length ? rest : all;
  }
  // Pure but for the rng (exported for the simulator): the encounter of endless fight n (a pool boss rebuilt for fight
  // n: its link follows the hp curve, G.Bosses.tuneFor; scale G.Run.endlessScale(n, boss id)).
  function pickEndlessBoss(run, n, rng) {
    const pool = endlessBosses(run);
    if (!pool.length) throw new Error('no boss encounters');
    let enc = clone(rng.pick(pool));
    if (enc.boss && G.Data.enemies[enc.boss]) enc = G.Bosses.encounter(enc.boss, (G.Balance.acts || 3) + Math.max(1, n));
    else enc.scale = endlessScale(n, bossKey(enc));
    return enc;
  }
  // the endless fight a run is at: the one being fought / lost / ended in, else the last one won (0 = never went on)
  function endlessFight(run) { return run && run.endless ? Math.max(run.endlessFight || 0, run.endlessDepth || 0) : 0; }

  // New run: 5 strike + 4 defend, then run.pending = {kind:'starter', payload:{choices:[3 school starters]}};
  // the UI calls chooseStarter(run, id). enterNode auto-picks one (seeded) if the choice was never made.
  // opts (m5a, optional): {locked, lockedRelics, ensure} from G.Meta.runOpts(): locked starters are not offered (a school
  // that is not unlocked yet), run.locked / run.lockedRelics are written, `ensure` is put among the choices
  // (ensureStarter). Without opts every starter of G.Balance.starterPool can be offered (sim, tests).
  // daily-1 (docs/design/daily.md §3.2): opts.daily = G.Daily.spec(key) (+ practice) makes a daily run: run.daily is in
  // the run from the start (so its first save goes to the daily slot), the daily map (G.Daily.MAP), no meta locks (ns1: only
  // the time school's content is locked, dailyLocked / dailyLockedRelics; other
  // opts ignored), no starter choice: the day's school starter is in the deck at once.
  function newRun(seed, opts) {
    if (opts && opts.daily) return newDailyRun(seed, opts.daily);
    const B = G.Balance;
    const rng = G.RNG.create(seed);
    const run = {
      seed, rngState: 0, act: 1, floor: 0,
      hp: B.startHp, maxHp: B.startHp, gold: B.startGold,
      deck: B.startDeck.map((id) => ({ id, upgraded: false })),
      relics: [], relicState: {},
      map: G.Map.generate(rng, 1), nodeId: null, visited: [], pending: null,
      removals: 0, seenEvents: [], seenCards: {}, over: null, actFights: 0,
    };
    const lockedStart = new Set((opts && opts.locked) || []);
    if (opts && Array.isArray(opts.locked)) run.locked = opts.locked.slice();
    if (opts && Array.isArray(opts.lockedRelics)) run.lockedRelics = opts.lockedRelics.slice();
    // time1: with G.Balance.newSkills === false (the sim's old-pool baseline) the new-skills starter is not offered either
    const setOff = (id) => G.Data.cards[id].set === 'time1' && B.newSkills === false;
    const pool = (B.starterPool || []).filter((id) => G.Data.cards[id] && !lockedStart.has(id) && !setOff(id));
    if (pool.length) run.pending = { kind: 'starter', payload: { choices: rng.shuffle(pool.slice()).slice(0, B.starterChoices) } };
    if (opts && opts.ensure && !lockedStart.has(opts.ensure)) ensureStarter(run, opts.ensure);
    run.rngState = rng.getState();
    for (const id of B.startRelics) addRelic(run, id);
    G.Save.save(run);
    return run;
  }
  // run.daily = {date, seed, school, rules: [boon, bane], boss, half, pBoss, Dh, practice, id, log}; id = seed:Date.now()
  // (settle dedupe), log = one [type, won, turns, kills, roster] per finished combat (finishCombat)
  // ns1 (new-skills x daily): the daily pool is the all-unlocked pool of the 6 rotation schools. The time school is not in
  // the rotation (G.Daily.SCHOOLS), so its cards and relics stay out of daily runs (the relics of the school, plus the
  // ones that only work with rewinds: 时空拖拽); the new cards / relics of the 6 old schools (2nd styles) are in.
  function dailyLocked() {
    const C = G.Data.cards;
    return Object.keys(C).filter((id) => C[id].school === 'time');
  }
  function dailyLockedRelics() {
    const R = G.Data.relics;
    return Object.keys(R).filter((id) => R[id].school === 'time' || (Array.isArray(R[id].needs) && R[id].needs.length && R[id].needs.every((n) => n === 'rewind')));
  }
  // A saved, unfinished daily run brought up to the daily lock (G.Save.loadDaily): a run saved before ns1 (daily1 on
  // master: locked / lockedRelics []) would otherwise offer time cards and relics no new daily run can see. Recomputed
  // from the current data like G.Meta.relockRun; whatever the deck / relics already hold stays out of the lists.
  // -> true when run.locked / run.lockedRelics changed.
  function relockDaily(run) {
    if (!run || !run.daily || run.over) return false;
    const deck = new Set((run.deck || []).map((c) => c && c.id)), own = new Set(run.relics || []);
    const nl = dailyLocked().filter((id) => !deck.has(id)), nr = dailyLockedRelics().filter((id) => !own.has(id));
    const same = (a, b) => Array.isArray(b) && a.length === b.length && a.every((x, i) => x === b[i]);
    if (same(nl, run.locked) && same(nr, run.lockedRelics)) return false;
    run.locked = nl; run.lockedRelics = nr;
    return true;
  }
  function newDailyRun(seed, sp) {
    const B = G.Balance;
    const rng = G.RNG.create(seed);
    const run = {
      seed, rngState: 0, act: 1, floor: 0,
      hp: B.startHp, maxHp: B.startHp, gold: B.startGold,
      deck: B.startDeck.map((id) => ({ id, upgraded: false })),
      relics: [], relicState: {},
      map: G.Map.generate(rng, 1, G.Daily.MAP), nodeId: null, visited: [], pending: null,
      removals: 0, seenEvents: [], seenCards: {}, over: null, actFights: 0,
      locked: dailyLocked(), lockedRelics: dailyLockedRelics(),
      daily: {
        date: sp.date, seed, school: sp.school, rules: (sp.rules || []).slice(), boss: sp.boss, half: sp.half,
        pBoss: sp.pBoss, Dh: sp.Dh, practice: !!sp.practice, id: seed + ':' + Date.now(), log: [],
      },
    };
    const starter = (B.starterPool || []).find((id) => G.Data.cards[id] && G.Data.cards[id].school === sp.school);
    if (starter) run.deck.push({ id: starter, upgraded: false });
    run.starterSchool = sp.school;
    run.rngState = rng.getState();
    for (const id of B.startRelics) addRelic(run, id);
    // daily-rules: start rules (no rng). 玻璃大炮: max hp x maxHpMul rounded up, full hp; 馈赠: the school's relic
    const m = G.Daily.mods(run);
    if (m.maxHpMul != null) { run.maxHp = Math.max(1, Math.ceil(run.maxHp * m.maxHpMul)); run.hp = run.maxHp; }
    if (m.startRelic) {
      const R = G.Data.dailyRules || {};
      for (const id of m.rules) if (R[id] && R[id].relicBySchool) addRelic(run, R[id].relicBySchool[sp.school]);
    }
    G.Save.save(run);
    return run;
  }

  // m5a: make sure a starter card is among the offered choices (a new school the player has never seen yet): when it is
  // missing it replaces the last choice. No rng is used, so the rest of the run is unchanged. Returns true when it is
  // offered afterwards.
  function ensureStarter(run, id) {
    if (pendingKind(run) !== 'starter' || !G.Data.cards[id]) return false;
    const ch = run.pending.payload.choices;
    if (!ch.includes(id)) {
      if (!ch.length) return false;
      ch[ch.length - 1] = id;
    }
    return true;
  }

  function chooseStarter(run, id) {
    if (pendingKind(run) !== 'starter' || !run.pending.payload.choices.includes(id)) return { ok: false };
    run.deck.push({ id, upgraded: false });
    const d = G.Data.cards[id];
    if (d && d.school && d.school !== 'neutral') run.starterSchool = d.school; // anchors G.Rewards.mainSchool
    run.pending = null;
    G.Save.save(run);
    return { ok: true, card: id };
  }

  function availableNodes(run) {
    if (run.over) return [];
    const cur = currentNode(run);
    if (!cur) return run.map.nodes.filter((n) => n.row === 0).map((n) => n.id);
    return cur.next.slice();
  }

  // Encounter tables: G.Data.encounters[act] = {easy?, normal, elite, boss}; falls back to the nearest lower act.
  // The act's own `easy` pool (never a fallback act's) serves the first G.Balance.easyFights normal fights.
  function encounterTable(act) {
    for (let a = act; a >= 1; a--) if (G.Data.encounters[a]) return G.Data.encounters[a];
    const keys = Object.keys(G.Data.encounters);
    return keys.length ? G.Data.encounters[keys[0]] : null;
  }
  // Pure (exported for the simulator): reads run.act / run.actFights, changes nothing but the rng.
  // enterNode counts run.actFights after each normal fight it picks.
  function pickEncounter(run, type, rng) {
    const table = encounterTable(run.act);
    const own = G.Data.encounters[run.act];
    let pool = null;
    if (type === 'fight' && own && own.easy && own.easy.length && (run.actFights || 0) < G.Balance.easyFights) pool = own.easy;
    const key = type === 'fight' ? 'normal' : type;
    if (!pool) pool = table && table[key] && table[key].length ? table[key] : table && table.normal;
    if (!pool || !pool.length) throw new Error('no encounters for act ' + run.act);
    // bosses-1: the boss slot draws from the act's boss pool, never a boss this run has already met (acts 1 / 2 differ)
    if (type === 'boss' && run.bossesSeen && run.bossesSeen.length) {
      const fresh = pool.filter((e) => !e.boss || !run.bossesSeen.includes(e.boss));
      if (fresh.length) pool = fresh;
    }
    // daily-1: the day's boss only (every player meets the same boss, whatever the path)
    if (type === 'boss' && run.daily && run.daily.boss) {
      const day = pool.filter((e) => e.boss === run.daily.boss);
      if (day.length) pool = day;
    }
    const enc = clone(rng.pick(pool));
    enc.scale = clone(G.Balance.actScale[run.act] || { hp: 1, atk: 1 });
    if (run.daily) {
      // daily-1: the daily base hp (G.Daily.BASE); roster = the kill score cap of normal / elite fights (G.Daily.score)
      // daily-rules: 硬皮 enemyHp, 凶暴 enemyAtk (+ boss pattern attacks, never shields: scale.patternAtk, bosses.js value),
      // 蜂拥 hordeMotes x hordeId at the end of the first wave of every combat (counted in the roster)
      const m = G.Daily.mods(run);
      enc.scale.hp = enc.scale.hp * G.Daily.baseHp(run.daily.school) * m.enemyHp;
      const ba = G.Daily.baseAtk(run.daily.school);
      enc.scale.atk = (enc.scale.atk || 1) * ba * m.enemyAtk;
      enc.scale.patternAtk = ba * m.enemyAtk;
      if (m.hordeMotes > 0 && enc.waves && enc.waves[0]) {
        const w0 = enc.waves[0];
        w0.enemies = (w0.enemies || []).slice();
        for (let i = 0; i < m.hordeMotes; i++) w0.enemies.push(m.hordeId || 'mote');
      }
      enc.roster = G.Daily.roster(enc);
    }
    return enc;
  }

  function pickFight(run, type) {
    const enc = useRng(run, (rng) => pickEncounter(run, type, rng));
    if (type === 'fight') run.actFights = (run.actFights || 0) + 1;
    if (type === 'boss' && enc.boss) (run.bossesSeen || (run.bossesSeen = [])).push(enc.boss);
    if (type === 'boss') run.lastBoss = bossKey(enc); // endless-1: the first endless boss is another one
    return enc;
  }

  function pickEvent(run, rng) {
    const all = Object.keys(G.Data.events).filter((id) => {
      const e = G.Data.events[id];
      return !e.acts || e.acts.includes(run.act);
    });
    let pool = all.filter((id) => !run.seenEvents.includes(id));
    if (!pool.length) pool = all;
    return pool.length ? rng.pick(pool) : null;
  }

  // Chest: gold by act + a relic (main-school tilt) if one is left. Granted at once.
  function openChest(run) {
    return useRng(run, (rng) => {
      const relic = G.Rewards.randomRelic(run, rng, null, { tilt: G.Balance.relicTilt });
      const range = byAct(G.Balance.chestGold, run.act);
      const gold = rng.int(range[0], range[1]);
      const res = { gold };
      if (relic) { addRelic(run, relic); res.relic = relic; }
      run.gold += gold;
      return res;
    });
  }

  // Enter a map node. Returns {kind, payload}, also kept in run.pending until the node is finished. Saves.
  //  combat: {type:'fight'|'elite'|'boss', encounter}   shop: shop object   rest: {heal}   event: {eventId}   chest: {gold, relic?}
  // Throws while a combat or event is pending (they must be finished first). A pending reward / shop / chest / rest is
  // left behind (= skipped); a pending starter choice is resolved with a seeded random pick.
  function enterNode(run, nodeId) {
    const pk = pendingKind(run);
    if (pk === 'combat' || pk === 'event') throw new Error('finish the current ' + pk + ' first');
    if (!availableNodes(run).includes(nodeId)) throw new Error('node not available: ' + nodeId);
    if (pk === 'starter') chooseStarter(run, useRng(run, (rng) => rng.pick(run.pending.payload.choices)));
    const node = G.Map.node(run.map, nodeId);
    run.nodeId = nodeId;
    run.visited.push(nodeId);
    run.floor = node.row + 1;
    run.pending = null;
    let res;
    switch (node.type) {
      case 'fight': case 'elite': case 'boss':
        res = { kind: 'combat', payload: { type: node.type, encounter: pickFight(run, node.type) } };
        break;
      case 'shop':
        res = { kind: 'shop', payload: G.Shop.create(run) };
        break;
      case 'rest':
        res = { kind: 'rest', payload: { heal: Math.floor(run.maxHp * G.Balance.restHealPct) } };
        break;
      case 'event': {
        const id = useRng(run, (rng) => pickEvent(run, rng));
        if (id) { run.seenEvents.push(id); res = { kind: 'event', payload: { eventId: id } }; }
        else res = { kind: 'combat', payload: { type: 'fight', encounter: pickFight(run, 'fight') } };
        break;
      }
      case 'chest':
        res = { kind: 'chest', payload: openChest(run) };
        break;
      default:
        throw new Error('unknown node type: ' + node.type);
    }
    run.pending = res;
    G.Save.save(run);
    return res;
  }

  // ---- runlog (battle report): pure readers of (run with its pending combat, cs); they change nothing ----
  const FIGHTS_KEPT = 5;
  // the fight being finished: {enc, act, type, ef (endless fight n, 0 = none), won, turns, hp0 (hp at the start), hp1}
  function fightInfo(run, cs) {
    const p = (run.pending && run.pending.kind === 'combat' && run.pending.payload) || {};
    return { enc: (p.encounter && p.encounter.id) || (cs && cs.encounter) || '', act: run.act || 1, type: p.type || 'fight',
      ef: p.endless || 0, won: !!(cs && cs.status === 'won'), turns: (cs && cs.turn) || 0,
      hp0: run.hp || 0, hp1: Math.max(0, Math.min(run.maxHp || 0, (cs && cs.hp) || 0)) };
  }
  // the hit that ended the run: cs.death (combat.js noteDeath) plus where it happened; null when the combat was not lost
  function deathInfo(run, cs) {
    if (!cs || cs.status !== 'lost') return null;
    const f = fightInfo(run, cs);
    return Object.assign({ enc: f.enc, act: f.act, type: f.type, ef: f.ef }, cs.death ? clone(cs.death) : { source: 'unknown', turn: cs.turn || 0 });
  }

  // polish-1 (战报 溢流): run.ovf [carries, damage] plus this fight's cs.stats.ovf (G.Effects ops.overflow) -> a new pair,
  // or the old value when the fight had no carry (undefined stays undefined: runs without 溢流 carry no field)
  function addOverflow(ovf, cs) {
    const o = cs && cs.stats && cs.stats.ovf;
    if (!o || !(o.n > 0)) return ovf;
    const a = Array.isArray(ovf) ? ovf : [0, 0];
    return [(a[0] || 0) + o.n, (a[1] || 0) + (o.dmg || 0)];
  }

  // After a combat (needs pending combat and a finished cs): writes hp/relicState back.
  // Won -> {ok, gold, cardChoices, upgraded:[bool], relic?, boss?, victory?}; gold and relic are granted now, the card
  // via takeCard. Lost -> run.over = 'lost', save cleared. Invalid call -> {ok:false, gold:0, cardChoices:[]}.
  function finishCombat(run, cs) {
    if (pendingKind(run) !== 'combat' || !cs || (cs.status !== 'won' && cs.status !== 'lost')) {
      return { ok: false, gold: 0, cardChoices: [] };
    }
    // runlog: the battle report's fight list (last FIGHTS_KEPT) and turn count; a loss keeps the killing hit (run.death).
    // Records only: nothing in the rules reads them (old saves without them are fine: [] / 0 / none).
    const fight = fightInfo(run, cs);
    run.fights = (Array.isArray(run.fights) ? run.fights : []).concat([fight]).slice(-FIGHTS_KEPT);
    run.turns = (run.turns || 0) + (cs.turn || 0);
    const ovf = addOverflow(run.ovf, cs);
    if (ovf) run.ovf = ovf;
    run.hp = Math.max(0, Math.min(run.maxHp, cs.hp));
    run.relicState = clone(cs.relicState || {});
    const type = run.pending.payload.type || 'fight';
    // daily-1: every finished combat goes into the score log: [type 'f' | 'e' | 'b', won, turns, kills, roster]
    if (run.daily) {
      const enc = run.pending.payload.encounter || {};
      (run.daily.log || (run.daily.log = [])).push([type[0], cs.status === 'won' ? 1 : 0, cs.turn || 0,
        (cs.stats && cs.stats.kills) || 0, enc.roster != null ? enc.roster : G.Daily.roster(enc)]);
    }
    if (cs.status !== 'won') {
      run.death = deathInfo(run, cs);
      run.hp = 0;
      run.over = 'lost';
      run.pending = null;
      G.Save.clear(run);
      return { ok: true, gold: 0, cardChoices: [], lost: true };
    }
    // daily-1: the day's boss beaten ends the run (no boss reward, no boss relic, no next act); the daily slot is cleared
    if (run.daily && type === 'boss') {
      run.over = 'won';
      run.cleared = true;
      run.pending = null;
      G.Save.clear(run);
      return { ok: true, victory: true, daily: true, gold: 0, cardChoices: [] };
    }
    const B = G.Balance;
    const res = useRng(run, (rng) => {
      const cr = G.Rewards.cardReward(run, rng, type);
      const out = { ok: true, gold: G.Rewards.gold(rng, type, run.act), cardChoices: cr.cardChoices, upgraded: cr.upgraded };
      let relic = null;
      if (type === 'elite' && B.eliteRelic) relic = G.Rewards.randomRelic(run, rng, null, { tilt: B.relicTilt });
      if (relic) out.relic = relic;
      // Boss: pick 1 of up to 3 unowned boss relics (decisions.md Q8-2), taken with G.Run.takeRelic.
      if (type === 'boss' && B.bossRelic) {
        const picks = G.Rewards.bossRelics(run, rng, B.bossRelicChoices);
        if (picks.length) out.relicChoices = picks;
        // endless-1: every boss relic taken (a long endless run): gold instead of an empty choice
        else if (B.endless && B.endless.relicGold > 0) { out.relicGold = B.endless.relicGold; out.gold += out.relicGold; }
      }
      return out;
    });
    run.gold += res.gold;
    if (type === 'elite') run.firstEliteDone = true;
    if (res.relic) addRelic(run, res.relic);
    // victory: the last act's boss or an endless boss: the act screen asks 继续 · 无尽 / 结束 (nextAct)
    if (type === 'boss') { res.boss = true; res.victory = run.act >= B.acts; }
    if (run.pending.payload.endless) { run.endlessDepth = Math.max(run.endlessDepth || 0, run.pending.payload.endless); res.endless = run.endlessDepth; }
    run.pending = { kind: 'reward', payload: res };
    G.Save.save(run);
    return res;
  }

  // Take one of the offered reward cards (or null to skip). Needs pending reward; id must be one of cardChoices.
  function takeCard(run, id) {
    if (pendingKind(run) !== 'reward') return { ok: false };
    const p = run.pending.payload;
    if (id != null) {
      const i = (p.cardChoices || []).indexOf(id);
      if (i < 0 || !G.Data.cards[id]) return { ok: false };
      run.deck.push({ id, upgraded: !!(p.upgraded && p.upgraded[i]) });
    }
    run.pending = null;
    G.Save.save(run);
    return { ok: true, card: id || null };
  }

  // Boss reward: take one of payload.relicChoices (once). The card choice stays pending; leaving without a pick forfeits it.
  function takeRelic(run, id) {
    if (pendingKind(run) !== 'reward') return { ok: false };
    const p = run.pending.payload;
    if (!Array.isArray(p.relicChoices) || !p.relicChoices.includes(id) || p.relicTaken) return { ok: false };
    if (!addRelic(run, id)) return { ok: false };
    p.relicTaken = id;
    G.Save.save(run);
    return { ok: true, relic: id };
  }

  // Leave a node without further choices: shop, chest, rest (skip) or reward (skip).
  function leaveNode(run) {
    if (!['shop', 'chest', 'rest', 'reward'].includes(pendingKind(run))) return { ok: false };
    run.pending = null;
    G.Save.save(run);
    return { ok: true };
  }

  function rest(run, choice, deckIndex) {
    if (pendingKind(run) !== 'rest') return { ok: false };
    let out;
    if (choice === 'heal') {
      const before = run.hp;
      run.hp = Math.min(run.maxHp, run.hp + Math.floor(run.maxHp * G.Balance.restHealPct));
      out = { ok: true, healed: run.hp - before };
    } else if (choice === 'upgrade') {
      const c = run.deck[deckIndex];
      if (!c || !G.Cards.canUpgrade(c)) return { ok: false };
      c.upgraded = true;
      out = { ok: true, card: c.id };
    } else {
      return { ok: false };
    }
    run.pending = null;
    G.Save.save(run);
    return out;
  }

  // ---- events ----
  // G.Data.events[id] = { id, name, text, acts?:[1,2,3],
  //   options: [{ label, result, resultThen?, resultElse?, need?:{gold}, effects:[op...] }] }
  // Run-level ops (not combat ops), docs/content/events.md:
  //   gold{n}, hp{n} (+heal / -lose, never below eventMinHp), maxHp{n},
  //   addCard{id? | rarity?, school?('main' | school), upgraded?}, removeRandom{n}, removeCard{prefer:[id]},
  //   upgradeRandom{n}, duplicateRandom{}, relic{id? | rarity?} (owned id -> ownedRelicGold gold),
  //   cardChoice{rarity?, school?} (sets pending reward, 3 distinct cards, gold 0), chance{p, then:[ops], else:[ops]}.
  function schoolOf(run, school) { return school === 'main' ? G.Rewards.mainSchool(run) : (school || null); }
  function pickPool(run, rarity, school) {
    const locked = G.Rewards.lockedCards(run);
    const P = (r, s) => G.Rewards.cardPool(r, s, run.act).filter((id) => !locked.has(id));
    let pool = P(rarity || null, school);
    if (!pool.length && school) pool = P(rarity || null, null);
    if (!pool.length) pool = P(null, null);
    return pool;
  }
  function nonStarter(c) { const d = G.Data.cards[c.id]; return d && d.rarity !== 'starter'; }
  function upgradeRandom(run, n, rng) {
    const cand = run.deck.filter((c) => G.Cards.canUpgrade(c));
    const picked = rng.shuffle(cand).slice(0, n || 1);
    for (const c of picked) c.upgraded = true;
    return { upgraded: picked.map((c) => c.id) };
  }

  const eventOps = {
    gold(run, e) { run.gold = Math.max(0, run.gold + e.n); return { gold: e.n }; },
    hp(run, e) {
      const before = run.hp;
      run.hp = Math.max(Math.min(before, G.Balance.eventMinHp), Math.min(run.maxHp, run.hp + e.n));
      return { hp: run.hp - before };
    },
    maxHp(run, e) {
      run.maxHp = Math.max(1, run.maxHp + e.n);
      if (e.n > 0) run.hp += e.n;
      run.hp = Math.min(run.hp, run.maxHp);
      return { maxHp: e.n };
    },
    addCard(run, e, rng) {
      let id = e.id;
      if (!id) {
        const pool = pickPool(run, e.rarity, schoolOf(run, e.school));
        id = pool.length ? rng.pick(pool) : null;
      }
      if (!id || !G.Data.cards[id]) return {};
      const upgraded = !!e.upgraded && !!G.Data.cards[id].upgrade;
      run.deck.push({ id, upgraded });
      return { card: id, upgraded };
    },
    removeRandom(run, e, rng) {
      const removed = [];
      for (let i = 0; i < (e.n || 1) && run.deck.length; i++) {
        const k = rng.int(0, run.deck.length - 1);
        removed.push(run.deck.splice(k, 1)[0].id);
      }
      return { removed };
    },
    // prefer order: first unupgraded match, then upgraded match, then a random non-starter card.
    removeCard(run, e, rng) {
      const prefer = e.prefer || [];
      let k = -1;
      for (const up of [false, true]) {
        for (const id of prefer) {
          k = run.deck.findIndex((c) => c.id === id && !!c.upgraded === up);
          if (k >= 0) break;
        }
        if (k >= 0) break;
      }
      if (k < 0) {
        const cand = run.deck.map((c, i) => i).filter((i) => nonStarter(run.deck[i]));
        if (cand.length) k = rng.pick(cand);
      }
      if (k < 0) return { removed: [] };
      return { removed: [run.deck.splice(k, 1)[0].id] };
    },
    upgradeRandom(run, e, rng) { return upgradeRandom(run, e.n, rng); },
    duplicateRandom(run, e, rng) {
      const cand = run.deck.filter(nonStarter);
      if (!cand.length) return Object.assign({ fallback: 'upgradeRandom' }, upgradeRandom(run, 1, rng));
      const c = rng.pick(cand);
      run.deck.push({ id: c.id, upgraded: !!c.upgraded });
      return { card: c.id, upgraded: !!c.upgraded };
    },
    relic(run, e, rng) {
      if (e.id && run.relics.includes(e.id)) return eventOps.gold(run, { n: G.Balance.ownedRelicGold });
      const id = e.id || G.Rewards.randomRelic(run, rng, e.rarity || null);
      if (!id || !G.Data.relics[id] || !addRelic(run, id)) return {};
      return { relic: id };
    },
    cardChoice(run, e, rng) {
      const pool = rng.shuffle(pickPool(run, e.rarity, schoolOf(run, e.school)).slice());
      const cardChoices = pool.slice(0, G.Balance.cardChoices);
      run.pending = { kind: 'reward', payload: { gold: 0, cardChoices, upgraded: cardChoices.map(() => false) } };
      return { cardChoices };
    },
    chance(run, e, rng) {
      const hit = rng.next() < e.p;
      return { hit, changes: runOps(run, (hit ? e.then : e.else) || [], rng) };
    },
  };

  function runOps(run, list, rng) {
    return list.map((e) => {
      const fn = eventOps[e.op];
      if (!fn) throw new Error('unknown event op: ' + e.op);
      return Object.assign({ op: e.op }, fn(run, e, rng));
    });
  }

  // -> { ok, text, changes:[...] }. Needs pending event with this eventId. ok:false (nothing happens) for a wrong /
  // unknown event or option, or when the option's `need` isn't met. Text: resultThen / resultElse follow the first
  // chance op when given, else result. A cardChoice op leaves a pending reward behind; otherwise pending is cleared.
  function resolveEvent(run, eventId, optionIndex) {
    const fail = (text) => ({ ok: false, text: text || '', changes: [] });
    if (pendingKind(run) !== 'event' || run.pending.payload.eventId !== eventId) return fail();
    const ev = G.Data.events[eventId];
    const opt = ev && ev.options[optionIndex];
    if (!opt) return fail();
    if (opt.need && opt.need.gold && run.gold < opt.need.gold) return fail('金币不足。');
    run.pending = null;
    const changes = useRng(run, (rng) => runOps(run, opt.effects || [], rng));
    let text = opt.result || '';
    const ch = changes.find((c) => c.op === 'chance');
    if (ch && ch.hit && opt.resultThen != null) text = opt.resultThen;
    if (ch && !ch.hit && opt.resultElse != null) text = opt.resultElse;
    G.Save.save(run);
    return { ok: true, text, changes };
  }

  // After the boss (current node is the boss, its reward taken or skipped): next act (heal part of missing hp, new
  // map), or victory after the last act (save cleared). Otherwise {ok:false}.
  // endless-1: after the last act's boss (or an endless boss) opts.endless goes on instead: run.cleared = true (the game
  // counts as cleared from here: the UI settles G.Meta.finishRun at this moment), run.endless = true, part of the missing
  // hp comes back (actHealPct) and endless fight n = run.endlessDepth + 1 is pending right away (a boss combat with
  // payload.endless = n; run.endlessFight = n). The run stays on the boss node of the last act, so after the reward the
  // act screen asks again. Without opts.endless the run ends as a victory (endless or not).
  // Old saves have none of these fields: endless false, endlessDepth 0, cleared false.
  function nextAct(run, opts) {
    const B = G.Balance;
    const cur = currentNode(run);
    const pk = pendingKind(run);
    if (run.daily) return { ok: false }; // daily-1: one act, the boss win already ended the run
    if (run.over || !cur || cur.type !== 'boss' || (pk && pk !== 'reward')) return { ok: false };
    if (run.act >= B.acts && opts && opts.endless) {
      run.cleared = true;
      run.endless = true;
      run.endlessDepth = run.endlessDepth || 0;
      const n = run.endlessDepth + 1;
      run.endlessFight = n;
      // a save from before endless-1 does not know which boss it just beat: the last act's (when it has only one)
      const lastT = G.Data.encounters[B.acts];
      if (!run.lastBoss && lastT && lastT.boss && lastT.boss.length === 1) run.lastBoss = bossKey(lastT.boss[0]);
      run.hp = Math.min(run.maxHp, run.hp + Math.floor((run.maxHp - run.hp) * B.actHealPct));
      const enc = useRng(run, (rng) => pickEndlessBoss(run, n, rng));
      run.lastBoss = bossKey(enc);
      run.pending = { kind: 'combat', payload: { type: 'boss', encounter: enc, endless: n } };
      G.Save.save(run);
      return { ok: true, victory: false, endless: n };
    }
    if (run.act >= B.acts) {
      run.over = 'won';
      run.cleared = true;
      run.pending = null;
      G.Save.clear(run);
      return { ok: true, victory: true };
    }
    run.act++;
    run.hp = Math.min(run.maxHp, run.hp + Math.floor((run.maxHp - run.hp) * B.actHealPct));
    useRng(run, (rng) => { run.map = G.Map.generate(rng, run.act); });
    run.nodeId = null;
    run.floor = 0;
    run.visited = [];
    run.actFights = 0;
    run.pending = null;
    G.Save.save(run);
    return { ok: true, victory: false, act: run.act };
  }

  // endless-1: end a cleared run here (pause 「结束本局」 in endless, mid-fight too): a victory, save cleared.
  function endRun(run) {
    if (!run || run.daily || run.over || !run.cleared) return { ok: false };
    run.over = 'won';
    run.pending = null;
    G.Save.clear(run);
    return { ok: true, victory: true };
  }

  G.Run = {
    newRun, relockDaily, chooseStarter, ensureStarter, availableNodes, enterNode, finishCombat, takeCard, takeRelic, leaveNode, rest, resolveEvent, nextAct,
    openChest, addRelic, useRng, currentNode, pickEvent, pickEncounter, eventOps, runOps,
    endlessScale, endlessPool, endlessBosses, pickEndlessBoss, endlessFight, endRun, bossKey, fightInfo, deathInfo, addOverflow, FIGHTS_KEPT,
    registerEventOp(op, fn) { eventOps[op] = fn; },
  };
})();
