// Bosses (bosses-1, docs/design/bosses-1.md): the boss pool, per-act tuning, dynamic pattern values, and the boss
// traits `march` (攻城巨像, 霓虹君王 phase 2) and `phases` (霓虹君王). Deterministic: no rng outside pick().
//
// Data (src/data/enemies.js), on a boss def:
//   bossActs: [1, 2]        acts whose boss slot may draw it (霓虹君王: [3])
//   endless: false          keeps it out of the endless pool (default: in)
//   bossTune: { 1: {...}, 2: {...}, endless: {...} }   per-act tuning, see tuneFor()
//     hp        base hp before the act scale (default def.hp)
//     atkMul    x every pattern attack (after the dynamic value), Math.round
//     shieldMul x every pattern shieldSelf / shieldAll
//     any other key overrides that def parameter through G.Traits.P (link, swarmShield, swarmShieldMax,
//     passiveSummonIds, fissionSpawn, pattern, march ...)
//   pattern step values: a number, or { base, per: 'row', k, max? } = base + k x (the boss's row), capped by max
//
// Endless (endless-1, wired in G.Run.endlessPool / pickEndlessBoss):
//   G.Bosses.pool('endless')            ids in the endless pool (data order; 霓虹君王 is endless:false)
//   G.Bosses.encounter(id, act)         a full boss encounter (escort waves + scale + bossTune) for any act >= 1;
//                                       act > 3 = endless fight act - 3: act-3 escort, bossTune.endless, endlessScale
//   G.Bosses.pick(run, act, rng)        a pool id for this run (never one in run.bossesSeen while others are left)
(function () {
  const P = (e, key) => G.Traits.P(e, key);
  const edef = (e) => G.Data.enemies[e.def] || {};
  const clone = (o) => JSON.parse(JSON.stringify(o));

  // ---------- pool ----------
  function bossDefs() {
    return Object.keys(G.Data.enemies).map((id) => G.Data.enemies[id]).filter((d) => d.tier === 'boss');
  }
  // ids of the bosses for act 1..3, or 'endless' (any act > 3 means endless too)
  function pool(act) {
    const endless = act === 'endless' || act > 3;
    return bossDefs().filter((d) => (endless ? d.endless !== false : (d.bossActs || []).includes(act))).map((d) => d.id);
  }
  function pick(run, act, rng) {
    const all = pool(act);
    const seen = (run && run.bossesSeen) || [];
    const fresh = all.filter((id) => !seen.includes(id));
    return rng.pick(fresh.length ? fresh : all);
  }

  // ---------- tuning ----------
  // The bossTune of `id` in `act`: act 1..3 -> def.bossTune[act] (or {}). act > 3 = endless fight n = act - 3: the endless
  // tuning def.bossTune.endless (or {} = the def itself, its act-3 equivalent). The growth from fight to fight is not
  // here but in G.Run.endlessScale(n, id) (hp x G.Balance.endless.hp^(n-1), atk and pattern values x .atk^(n-1), x the boss's
  // own G.Balance.endless.boss[id]); only the resonance (link) follows the hp curve, so it keeps its share of the hp.
  function tuneFor(id, act) {
    const def = G.Data.enemies[id];
    if (!def) throw new Error('unknown boss: ' + id);
    const t = def.bossTune || {};
    if (!(act > 3)) return clone(t[act] || {});
    const n = act - 3;
    const out = clone(t.endless || {});
    const E = G.Balance.endless || {};
    const link = out.link != null ? out.link : def.link || 0;
    if (link > 0) out.link = Math.round(link * Math.pow(E.hp || 1, n - 1));
    return out;
  }

  // A boss encounter for `id` in `act`: the act's escort (G.Data.bossEscorts[min(act,3)]) around the boss, act scale,
  // boss tuning. Acts 1-3 use the tables built in encounters.js (same objects as G.Data.encounters[act].boss).
  // act > 3 = endless fight n = act - 3 (the endless pool, G.Run.endlessPool / pickEndlessBoss): act-3 escort, id
  // ex_<id>, scale G.Run.endlessScale(n, id), tune tuneFor(id, act).
  function encounter(id, act) {
    const a = Math.min(3, Math.max(1, act | 0));
    const esc = G.Data.bossEscorts && G.Data.bossEscorts[a];
    if (!esc) throw new Error('no boss escort for act ' + a);
    const enc = esc(id, act > 3 ? 'ex_' + id : undefined);
    enc.scale = act > 3 ? G.Run.endlessScale(act - 3, id) : clone(G.Balance.actScale[a] || { hp: 1, atk: 1 });
    enc.bossTune = tuneFor(id, act);
    return enc;
  }

  // ---------- dynamic pattern values ----------
  function perValue(cs, e, per) {
    if (per === 'row') return e.row;
    return 0;
  }
  // value of a step field: number or {base, per, k, max}; kind 'atk' -> x atkMul, 'shield' -> x shieldMul; >= 0 integer
  function value(cs, e, v, kind) {
    if (v == null) return 0;
    let n;
    if (typeof v === 'number') n = v;
    else {
      const slope = v.per === 'row' && P(e, 'rowSlope') != null ? P(e, 'rowSlope') : 1;
      n = (v.base || 0) + (v.k || 0) * slope * perValue(cs, e, v.per);
      if (v.max != null) n = Math.min(v.max, n);
    }
    // x the act tuning's atkMul / shieldMul, x the endless fight's pattern multiplier (cs.scale.pattern, endless-1)
    let mul = P(e, kind === 'atk' ? 'atkMul' : 'shieldMul');
    if (mul == null) mul = 1;
    mul *= (cs && cs.scale && cs.scale.pattern) || 1;
    // daily-rules 凶暴: attack (never shield) x the daily scale.patternAtk; a normal fight has none (x 1)
    const pa = (kind === 'atk' && cs && cs.scale && cs.scale.patternAtk) || 1;
    if ((mul !== 1 || pa !== 1) && n > 0) n = Math.max(1, n * mul * pa);
    n = Math.round(n);
    return n > 0 ? n : 0;
  }
  // Pure: the step with every value resolved for this boss right now. Used by the pattern trait, the intent event, and
  // the renderer (live intent numbers from cs; advisor must-fix 6).
  function resolveStep(cs, e, step) {
    const out = { name: step.name };
    if (step.summon) { out.summon = step.summon.slice(); out.mode = step.mode || 'queue'; if (step.rows) out.rows = step.rows; }
    if (step.attack != null) out.attack = value(cs, e, step.attack, 'atk');
    if (step.shieldSelf != null) out.shieldSelf = value(cs, e, step.shieldSelf, 'shield');
    if (step.shieldAll != null) out.shieldAll = value(cs, e, step.shieldAll, 'shield');
    if (step.finale) out.finale = true;
    return out;
  }
  // The boss's current step resolved (renderer helper), or null.
  function currentStep(cs, e) {
    // F1: between a switch in the enemy phase and the announced step landing, that step is still the current one
    if (e._told && e._told.turn === cs.turn && e._actedTurn !== cs.turn) return { index: e._told.index, action: e._told.step, told: true };
    const cur = G.Traits.patternStep(e);
    return cur ? { index: cur.index, action: resolveStep(cs, e, cur.step) } : null;
  }

  // ---------- combat log (sim / tests) ----------
  // cs.stats.boss = { id, phases: [turn each phase began], staggers, advances, finales, phaseInEnemy }
  function newLog(id, turn) { return { id, phases: [Math.max(1, turn)], staggers: 0, advances: 0, finales: 0, phaseInEnemy: 0 }; }

  // ---------- march (攻城巨像; 霓虹君王 phase 2) ----------
  // P(e,'march') = {every, stagger, minRow, maxRow}. Window: e.hpMark is set at onCombatReady / spawn / phase change
  // and again at the end of every enemy turn (onEnemyTurnFinal). At the move step: lost = hpMark - hp (shield-absorbed
  // damage doesn't count); lost >= need = round(maxHp x stagger) -> pushed back one row (not above minRow; swaps with an
  // occupant), no advance, 'stagger'. Else every `every` enemy turns one row down (not below maxRow): a normal enemy in
  // front is removed silently (like crusher), an elite / boss blocks. Frozen -> no move step at all (engine rule).
  function marchOf(e) { return P(e, 'march') || {}; }
  function staggerNeed(e) { return Math.max(1, Math.round(e.maxHp * (marchOf(e).stagger || 0.12))); }
  function mark(cs, e) {
    e.hpMark = e.hp;
    G.Combat.emit(cs, 'staggerMark', { uid: e.uid, mark: e.hpMark, need: staggerNeed(e) });
  }
  G.Traits.register('march', {
    onSpawn: mark,
    onCombatReady: mark,
    onEnemyTurnFinal: mark,
    move(cs, e) {
      if (e._movedTurn === cs.turn) return true; // moved up a row this turn: the bottom-first loop meets it again
      e._movedTurn = cs.turn;
      if (e.skipTurn === cs.turn) return true;
      const m = marchOf(e);
      const need = staggerNeed(e);
      const lost = Math.max(0, (e.hpMark != null ? e.hpMark : e.hp) - e.hp);
      const from = { col: e.col, row: e.row };
      const log = cs.stats.boss;
      if (lost >= need) {
        const to = Math.max(m.minRow != null ? m.minRow : 1, e.row - 1);
        if (to < e.row) {
          const o = G.Board.get(cs.board, e.col, to);
          G.Combat.moveEnemy(cs, e, e.col, to);
          if (o) {
            o.row = from.row;
            G.Board.set(cs.board, o.col, o.row, o);
            if (cs.prisms && cs.prisms.length) G.Laser.followPrisms(cs, o);
            G.Combat.emit(cs, 'move', { uid: o.uid, from: { col: o.col, row: to }, to: { col: o.col, row: o.row } });
          }
          G.Combat.emit(cs, 'move', { uid: e.uid, from, to: { col: e.col, row: e.row } });
        }
        if (log) log.staggers++;
        G.Combat.emit(cs, 'stagger', { uid: e.uid, from, to: { col: e.col, row: e.row }, lost, need });
        return true;
      }
      e.marchN = (e.marchN || 0) + 1;
      if (e.marchN % (m.every || 1)) return true;
      if (e.row >= (m.maxRow != null ? m.maxRow : 5) || e.row + 1 >= G.ROWS) return true;
      const t = G.Board.get(cs.board, e.col, e.row + 1);
      if (t && t.tier !== 'normal') return true;
      if (t) G.Combat.removeEnemy(cs, t);
      G.Combat.moveEnemy(cs, e, e.col, e.row + 1);
      if (log) log.advances++;
      G.Combat.emit(cs, 'move', { uid: e.uid, from, to: { col: e.col, row: e.row } });
      return true;
    },
  });
  // Renderer / long-press helper: {lost, need, mark} of a marching boss, or null.
  function staggerState(e) {
    if (!e || !e.traits || !e.traits.includes('march')) return null;
    return { lost: Math.max(0, (e.hpMark != null ? e.hpMark : e.hp) - e.hp), need: staggerNeed(e), mark: e.hpMark };
  }

  // ---------- phases (霓虹君王) ----------
  // def.phases = [{at, name, add:[traits], remove:[traits], set:{param overrides}, pattern:[steps], clearShield, clearStatus:[statuses]}], at
  // descending. e.phase starts at 1; entry i of the list leads from phase i+1 to i+2 once hp <= round(maxHp x at).
  // Advisor must-fix 1: a hit (or a link loss) that would go below the threshold stops AT it (capLoss; the rest is
  // lost), then the phase switches once that hit has fully resolved (dealDamage end / after the link call), never while
  // the boss's traits are being iterated. Must-fix 2 as revised by F1: a switch during the enemy phase -> that enemy turn
  // it only plays the step its intent showed (e._told); no march, no passive summon (they read e.skipTurn).
  function phaseFloor(e) {
    const list = edef(e).phases;
    if (!list || !e.traits.includes('phases')) return 0;
    const next = list[(e.phase || 1) - 1];
    return next ? Math.max(1, Math.round(e.maxHp * next.at)) : 0;
  }
  // How much of `loss` (hp, after shield) this enemy may take right now; marks the phase change as due.
  function capLoss(e, loss) {
    if (!(loss > 0)) return 0;
    const f = phaseFloor(e);
    if (!f) return loss;
    if (e._phaseDue) return 0;
    if (e.hp - loss > f) return loss;
    e._phaseDue = true;
    return Math.max(0, e.hp - f);
  }
  function advancePhase(cs, e) {
    const due = e._phaseDue;
    e._phaseDue = false;
    if (!due || !e.alive) return;
    const list = edef(e).phases || [];
    const ph = list[(e.phase || 1) - 1];
    if (!ph) return;
    // F1 (advisor balance memo §2.1): during the enemy phase the step the intent showed still happens this turn, with
    // the old phase's values. Recorded once per enemy turn (a second switch keeps the first record); a record from an
    // earlier turn is stale and dropped first; nothing is recorded once the boss has acted or while it is frozen.
    const inEnemy = cs.phase === 'enemy';
    if (e._told && e._told.turn !== cs.turn) e._told = null;
    if (inEnemy && !e._told && e._actedTurn !== cs.turn && e.skipTurn !== cs.turn && !(e.status.freeze > 0)) {
      const told = G.Traits.patternStep(e);
      if (told) e._told = { turn: cs.turn, index: told.index, step: resolveStep(cs, e, told.step) };
    }
    e.phase = (e.phase || 1) + 1;
    const remove = ph.remove || [];
    const traits = e.traits.filter((t) => !remove.includes(t)); // a new array: no in-place change
    for (const t of ph.add || []) if (!traits.includes(t)) traits.push(t);
    e.traits = traits;
    e.over = Object.assign({}, e.over || {}, ph.set || {});
    if (ph.pattern) e.over.pattern = ph.pattern;
    if (ph.clearShield && e.shield > 0) {
      const removed = e.shield;
      e.shield = 0;
      e.entryShield = 0;
      G.Combat.emit(cs, 'enemyShield', { uid: e.uid, shield: 0, removed });
    }
    // clearStatus: the switch purges these statuses (霓虹君王 burns off its burn: fire gets no free carry-over)
    for (const st of ph.clearStatus || []) {
      const n = e.status[st] || 0;
      if (n > 0) { e.status[st] = 0; G.Combat.emit(cs, 'status', { uid: e.uid, status: st, stacks: 0, added: -n }); }
    }
    e.patternStep = 0;
    e.hpMark = e.hp;
    e.marchN = 0;
    if (inEnemy) e.skipTurn = cs.turn;
    const log = cs.stats.boss;
    if (log) { log.phases.push(cs.turn); if (inEnemy) log.phaseInEnemy++; }
    G.Combat.emit(cs, 'phase', { uid: e.uid, phase: e.phase, name: ph.name, total: list.length + 1, traits: e.traits.slice() });
    if (e.traits.includes('march')) mark(cs, e);
    if (!inEnemy) {
      const cur = currentStep(cs, e);
      if (cur) G.Combat.intent(cs, e, cur.index, cur.action, { name: cur.action.name });
    }
  }
  G.Traits.register('phases', {
    onSpawn(cs, e) {
      e.phase = 1;
      G.Combat.emit(cs, 'phase', { uid: e.uid, phase: 1, name: '', total: (edef(e).phases || []).length + 1, traits: e.traits.slice(), initial: true });
    },
  });

  G.Bosses = {
    pool, pick, tuneFor, encounter, resolveStep, currentStep, value, newLog, staggerState, staggerNeed,
    phaseFloor, capLoss, advancePhase,
  };
})();
