// Reward rolls: gold, card choices, relics, main school. Randomness comes from the rng passed in (from run.rngState).
// Rules: docs/content/balance.md §2.2, §2.5, §2.6. Numbers live in G.Balance (run.js).
(function () {
  const RARITIES = ['common', 'uncommon', 'rare'];
  const SCHOOLS = ['lightning', 'fire', 'frost', 'mech', 'gravity', 'laser', 'time']; // time1: + time (E27)
  const TEST_ID = /^t[0-9]*_/; // engine-test fixtures (t_ / t2_ / t6_ ...) never show up in rewards or shops

  // Cards that can show up as rewards / in shops: not starter, not flagged noReward, and (when `act` is given) not
  // before the card's minAct. Optional rarity / school filters.
  // time1: content of a set that is switched off (G.Balance.newSkills = false: the new-skills cards / relics) stays out
  // of every pool; the sim uses it to compare against the old pools
  function setOff(d) { return !!(d && d.set === 'time1' && G.Balance && G.Balance.newSkills === false); }
  function cardPool(rarity, school, act) {
    const out = [];
    for (const id of Object.keys(G.Data.cards)) {
      const c = G.Data.cards[id];
      if (c.rarity === 'starter' || c.noReward || TEST_ID.test(id) || setOff(c)) continue;
      if (rarity && c.rarity !== rarity) continue;
      if (school && c.school !== school) continue;
      if (act != null && c.minAct && act < c.minAct) continue;
      out.push(id);
    }
    return out;
  }

  // Meta unlocks (G.Meta, written at run start): ids that must not be offered this run. A fresh Set each call.
  function lockedCards(run) { return new Set((run && run.locked) || []); }

  // School card counts of the deck (neutral excluded).
  function schoolCounts(run) {
    const count = {};
    for (const c of run.deck) {
      const d = G.Data.cards[c.id];
      if (d && d.school && d.school !== 'neutral') count[d.school] = (count[d.school] || 0) + 1;
    }
    return count;
  }
  // The school picked at the start of the run: run.starterSchool (set by G.Run.chooseStarter); older saves fall back to
  // the school of the first starter-rarity school card still in the deck. null when unknown.
  function starterSchool(run) {
    if (run.starterSchool) return run.starterSchool;
    for (const c of run.deck) {
      const d = G.Data.cards[c.id];
      if (d && d.rarity === 'starter' && d.school && d.school !== 'neutral') return d.school;
    }
    return null;
  }
  // Main school (decisions.md balance-2 M1): the starter school counts G.Balance.starterSchoolBonus (3) extra cards, so
  // another school only takes over once it has strictly more cards than "starter school cards + 3". Ties go to the
  // starter school, then to the school of the most recently added card. null when the deck has no school card and no
  // starter school is known.
  function mainSchool(run) {
    const count = schoolCounts(run);
    const start = starterSchool(run);
    const bonus = G.Balance.starterSchoolBonus || 0;
    const score = (s) => (count[s] || 0) + (s === start ? bonus : 0);
    const schools = Object.keys(count);
    if (start && !schools.includes(start)) schools.push(start);
    if (!schools.length) return null;
    const max = Math.max(...schools.map(score));
    if (start && score(start) === max) return start;
    for (let i = run.deck.length - 1; i >= 0; i--) {
      const d = G.Data.cards[run.deck[i].id];
      if (d && d.school !== 'neutral' && score(d.school) === max) return d.school;
    }
    return schools.find((s) => score(s) === max) || null;
  }
  // Second school (mixing, decisions.md balance-2 M1): the non-main school with the most cards, at least
  // G.Balance.secondSchoolMin (2) of them; ties -> most recently added. null when there is none.
  function secondSchool(run) {
    const main = mainSchool(run);
    const count = schoolCounts(run);
    let max = 0;
    for (const s of Object.keys(count)) if (s !== main && count[s] > max) max = count[s];
    if (max < (G.Balance.secondSchoolMin || 2)) return null;
    for (let i = run.deck.length - 1; i >= 0; i--) {
      const d = G.Data.cards[run.deck[i].id];
      if (d && d.school !== 'neutral' && d.school !== main && count[d.school] === max) return d.school;
    }
    return null;
  }

  // One card: roll rarity with `weights`, pick from the pool filtered by school; fall back to any rarity of that
  // school, then to the unfiltered pool. `skip` = ids not allowed. null when nothing is left.
  // Freshness (decisions.md balance-2 M8): a card already offered this run (run.seenCards[id] = times offered) gets
  // weight mult^times (never below min), so every run shows more different cards. No seen card in the pool = plain pick.
  function freshWeight(seen, id) {
    const F = G.Balance.freshness;
    const n = (seen && seen[id]) || 0;
    if (!F || !n) return 1;
    return Math.max(F.min, Math.pow(F.mult, n));
  }
  // bias (m5b, schoolBias): {school: weight < 1} for the unrelated schools of an unfiltered pick. No seen card and no
  // biased card in the pool = a plain rng.pick (the same rng stream as before either existed).
  function pickFresh(rng, pool, seen, bias) {
    const fresh = seen && pool.some((id) => seen[id] > 0);
    const tilted = bias && pool.some((id) => bias[G.Data.cards[id].school] != null);
    if (!fresh && !tilted) return rng.pick(pool);
    const w = {};
    for (const id of pool) {
      const b = bias && bias[G.Data.cards[id].school];
      w[id] = (fresh ? freshWeight(seen, id) : 1) * (b != null ? b : 1);
    }
    return G.Map.weightedPick(rng, w);
  }

  // m5b reward-pool focus (laser-1.md §4, gravity-1.md risk 1): every new school makes the unfiltered reward slots
  // thinner for the schools a run actually plays. Cards of UNRELATED schools (open, but neither the main school nor the
  // second school) share the weight of `poolSchools - related` schools between them: with the 4 base schools open
  // nothing changes (weight 1, the old rng stream), with 6 open and only a main school each of the 5 others weighs 3/5.
  // Neutral cards, the main school and the second school (mixing, >= secondSchoolMin cards) always weigh 1, so a run
  // still picks up off-school cards and a second school still grows into the mix. -> {school: w} | null
  function openSchools(run) {
    const skip = lockedCards(run);
    return SCHOOLS.filter((s) => cardPool(null, s, null).some((id) => !skip.has(id)));
  }
  function schoolBias(run, open) {
    const B = G.Balance, base = B.poolSchools || 4;
    open = open || openSchools(run);
    if (open.length <= base) return null;
    const main = mainSchool(run), second = secondSchool(run);
    const related = open.filter((s) => s === main || s === second);
    const off = open.filter((s) => related.indexOf(s) < 0);
    if (!off.length) return null;
    const w = Math.max(B.offSchoolMin || 0, Math.min(1, (base - related.length) / off.length));
    if (w >= 1) return null;
    const out = {};
    for (const s of off) out[s] = w;
    return out;
  }
  function markSeen(run, ids) {
    if (!run.seenCards) run.seenCards = {};
    for (const id of ids) run.seenCards[id] = (run.seenCards[id] || 0) + 1;
  }

  function pickCard(rng, weights, school, skip, act, seen, bias) {
    const ok = (id) => !skip.has(id);
    const rarity = G.Map.weightedPick(rng, weights);
    let pool = cardPool(rarity, school, act).filter(ok);
    if (!pool.length && school) pool = cardPool(null, school, act).filter(ok);
    if (!pool.length) pool = cardPool(rarity, null, act).filter(ok);
    if (!pool.length) pool = cardPool(null, null, act).filter(ok);
    if (!pool.length) return null;
    // a school-filtered pool is never biased (it is one school); the unfiltered fallbacks are
    return pickFresh(rng, pool, seen, pool.every((id) => G.Data.cards[id].school === school) ? null : bias);
  }

  // n distinct card ids, no school filter.
  function pickCards(rng, n, weights, exclude, act) {
    const skip = new Set(exclude || []);
    const out = [];
    for (let i = 0; i < n; i++) {
      const id = pickCard(rng, weights, null, skip, act);
      if (!id) break;
      out.push(id); skip.add(id);
    }
    return out;
  }

  // Rarity weights for a combat reward: base table, plus rarePerAct for every act after the first (fight / elite only,
  // taken from common). A table keyed by act ({1: {...}, 2: {...}}, e.g. cardRarity.boss) is read for run.act (falls back
  // to the nearest lower act).
  function rarityWeights(type, act) {
    const B = G.Balance;
    let t = B.cardRarity[type] || B.cardRarity.fight;
    if (t[1] && typeof t[1] === 'object') { let a = act || 1; while (a > 1 && !t[a]) a--; t = t[a] || t[1]; }
    const w = Object.assign({}, t);
    if (type !== 'boss') {
      const bonus = Math.min(w.common || 0, B.rarePerAct * Math.max(0, (act || 1) - 1));
      w.common = (w.common || 0) - bonus;
      w.rare = (w.rare || 0) + bonus;
    }
    return w;
  }

  // Combat card reward: {cardChoices:[id,id,id], upgraded:[bool,bool,bool]}. Slot 1 comes from the main school with
  // G.Balance.mainSchoolSlot chance. Each card may come upgraded (G.Balance.rewardUpgrade[act], not for boss rewards).
  // First elite of the run (balance.md §2.5, review suggestion 6): slot 1 is a main-school uncommon power the deck
  // doesn't have yet, innate engines first; else another main-school uncommon card not in the deck. null = roll normally.
  function eliteGuarantee(run, rng) {
    const main = mainSchool(run);
    if (!main) return null;
    const owned = new Set(run.deck.map((c) => c.id));
    const locked = lockedCards(run);
    const uncommon = cardPool('uncommon', main, run.act).filter((id) => !owned.has(id) && !locked.has(id));
    const powers = uncommon.filter((id) => G.Data.cards[id].type === 'power');
    const innate = powers.filter((id) => G.Data.cards[id].innate);
    const pool = innate.length ? innate : powers.length ? powers : uncommon;
    return pool.length ? rng.pick(pool) : null;
  }

  // 平衡调整第 1 轮 (docs/design/new-skills.md): the new-skills cards made the old schools' pools 20-33% bigger, so each
  // of a school's own cards came up that much less often in the main-school slot (sim: locking a school's new cards
  // gave it +7 to +14 points). The slot's chance grows with the pool: mainSchoolSlot x (cards of the main school on
  // offer now / those of them that are not new-skills cards), at most 1. A school with no new card on offer (the
  // content switched off or locked) and a school that is all new (时间) keep mainSchoolSlot: the rng stream of a run
  // with that content locked is the old one (one rng.chance either way).
  function mainSlotChance(run, main) {
    const B = G.Balance;
    if (!B.poolGrowth || !main) return B.mainSchoolSlot;
    const skip = lockedCards(run);
    const pool = cardPool(null, main, null).filter((id) => !skip.has(id));
    const old = pool.filter((id) => G.Data.cards[id].set !== 'time1').length;
    if (!old || old === pool.length) return B.mainSchoolSlot;
    return Math.min(1, B.mainSchoolSlot * pool.length / old);
  }

  function cardReward(run, rng, type) {
    const B = G.Balance;
    const w = rarityWeights(type, run.act);
    const main = mainSchool(run);
    const second = secondSchool(run);
    const skip = lockedCards(run); // meta unlocks: run.locked never shows up (architecture.md, G.Run run.locked)
    const bias = schoolBias(run); // m5b: unrelated schools weigh less in the unfiltered slots
    const cardChoices = [];
    const first = type === 'elite' && B.firstEliteGuarantee && !run.firstEliteDone ? eliteGuarantee(run, rng) : null;
    if (first) { cardChoices.push(first); skip.add(first); }
    for (let i = cardChoices.length; i < B.cardChoices; i++) {
      let school = null;
      if (i === 0 && main && rng.chance(mainSlotChance(run, main))) school = main;
      else if (i === 1 && second && rng.chance(B.secondSchoolSlot || 0)) school = second; // slot 2 leans to the mix-in school
      const id = pickCard(rng, w, school, skip, run.act, run.seenCards, bias);
      if (!id) break;
      cardChoices.push(id); skip.add(id);
    }
    markSeen(run, cardChoices);
    // daily-rules 淬炼: a daily run's mods.rewardUpgrade replaces the act's chance
    const dm = run.daily && G.Daily ? G.Daily.mods(run) : null;
    const p = type === 'boss' ? 0 : dm && dm.rewardUpgrade != null ? dm.rewardUpgrade : (B.rewardUpgrade[run.act] || 0);
    const upgraded = cardChoices.map((id) => p > 0 && !!G.Data.cards[id].upgrade && rng.chance(p));
    return { cardChoices, upgraded };
  }
  function cardChoices(run, rng, type) { return cardReward(run, rng, type).cardChoices; }

  // 平衡调整第 1 轮 (docs/design/new-skills.md): a style relic (def.needs, src/data/relics.js) is only offered once the deck
  // holds G.Balance.relicFeedMin cards that feed it; without it ~2.5 of a run's ~8 relics were dead slots. needs entries:
  // an effect op, '#id' = that card, '@school' = a card of that school, 'retain' = a card with 保留. No rng is used, and
  // only new-skills relics carry needs, so runs with that content locked roll exactly as before.
  function relicFed(run, id) {
    const def = G.Data.relics[id];
    const need = def && def.needs;
    const min = G.Balance.relicFeedMin || 0;
    if (!need || !need.length || min <= 0) return true;
    let n = 0;
    for (const c of (run && run.deck) || []) {
      const d = G.Data.cards[c.id];
      if (!d) continue;
      const ok = need.some((x) => (x[0] === '#' ? c.id === x.slice(1) : x[0] === '@' ? d.school === x.slice(1)
        : x === 'retain' ? !!(d.retain || (c.upgraded && d.upgrade && d.upgrade.retain)) : (d.effects || []).some((e) => e.op === x)));
      if (ok && ++n >= min) return true;
    }
    return false;
  }

  // Unowned relic. rarity: fixed ('boss', ...) or null to roll G.Balance.relicRarity. opts.tilt: chance to restrict the
  // pool to the main school + neutral. Falls back to any unowned non-boss relic (any relic when asking for 'boss').
  function randomRelic(run, rng, rarity, opts) {
    const owned = new Set(run.relics);
    const lockedR = new Set(run.lockedRelics || []);
    const all = Object.keys(G.Data.relics).filter((id) => !owned.has(id) && !lockedR.has(id) && !TEST_ID.test(id) && !setOff(G.Data.relics[id]) && relicFed(run, id));
    const r = rarity || G.Map.weightedPick(rng, G.Balance.relicRarity);
    const main = opts && opts.tilt ? mainSchool(run) : null;
    const tilt = main && rng.chance(opts.tilt);
    let pool = all.filter((id) => G.Data.relics[id].rarity === r);
    if (tilt) {
      const t = pool.filter((id) => [main, 'neutral'].includes(G.Data.relics[id].school));
      if (t.length) pool = t;
    }
    if (!pool.length) pool = all.filter((id) => G.Data.relics[id].rarity !== 'boss');
    if (!pool.length && rarity === 'boss') pool = all;
    if (!pool.length) return null;
    // m5b: the same school focus as the card rewards (schoolBias; null with <= 4 schools open = the old rng stream)
    const bias = rarity === 'boss' ? null : schoolBias(run);
    if (bias && pool.some((id) => bias[G.Data.relics[id].school] != null)) {
      const w = {};
      for (const id of pool) { const b = bias[G.Data.relics[id].school]; w[id] = b != null ? b : 1; }
      return G.Map.weightedPick(rng, w);
    }
    return rng.pick(pool);
  }

  // Boss relic choices (decisions.md balance-2 M7): up to n unowned boss relics. School boss relics are only offered
  // for schools the deck has cards of (or the starter school); when that leaves fewer than n, the rest fills up.
  function bossRelics(run, rng, n) {
    const count = schoolCounts(run);
    const start = starterSchool(run);
    const lockedR = new Set(run.lockedRelics || []);
    const all = Object.keys(G.Data.relics).filter((id) => G.Data.relics[id].rarity === 'boss' && !run.relics.includes(id) && !lockedR.has(id) && !TEST_ID.test(id) && !setOff(G.Data.relics[id]));
    const fits = (id) => { const s = G.Data.relics[id].school; return (!s || s === 'neutral' || s === start || count[s] > 0) && relicFed(run, id); };
    const pool = all.filter(fits);
    const rest = all.filter((id) => !fits(id));
    const picks = [];
    while (picks.length < n && pool.length) picks.push(pool.splice(rng.int(0, pool.length - 1), 1)[0]);
    while (picks.length < n && rest.length) picks.push(rest.splice(rng.int(0, rest.length - 1), 1)[0]);
    return picks;
  }

  // Gold range per combat type and act: G.Balance.goldReward[type][act] = [lo, hi].
  function gold(rng, type, act) {
    const t = G.Balance.goldReward[type] || G.Balance.goldReward.fight;
    const range = t[act] || t[1];
    return rng.int(range[0], range[1]);
  }

  G.Rewards = { RARITIES, SCHOOLS, cardPool, openSchools, schoolBias, lockedCards, mainSchool, secondSchool, starterSchool, schoolCounts, bossRelics, pickCard, pickCards, freshWeight, markSeen, rarityWeights, cardReward, cardChoices, mainSlotChance, randomRelic, relicFed, gold };
})();
