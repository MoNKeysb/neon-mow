// Hooks for relics and powers, plus enemy traits.
// Relic/power: { hooks: { onKill(ctx, enemy, info) { ... } } }.
// ctx = { cs, rng, emit(type,data), run(effects, target?), stacks, id, kind:'relic'|'power'|'daily', relicState,
//         flash(), perTurn(max, key?), perTurnUid(uid, max?) }
// daily-rules: a daily run's rules (cs.daily = rule ids, G.Data.dailyRules[id].hooks) fire after relics and powers, with
// kind 'daily' and ctx.mod = the rule's mod; their run() / flash() emit dailyTrigger {rule} instead of relicTrigger.
(function () {
  const MAX_DEPTH = 8; // hooks fired from inside hooks (e.g. onDamage -> damage -> onDamage) stop at this depth
  const NAMES = ['onCombatStart', 'onCombatReady', 'onTurnStart', 'onTurnEnd', 'onCardPlayed', 'onDamage', 'onKill',
    'onStatusApplied', 'onWaveStart', 'modifyDamage', 'modifyShatter', 'modifyChain',
    'onCollide', 'modifyCollide', 'modifyCollapse', // m5a gravity: onCollide(ctx, mover, blocker, info), modifyCollide(ctx, info, dmg), modifyCollapse(ctx, well, amount)
    'onRefract', 'modifyBeam']; // m5b laser: onRefract(ctx, refract, info), modifyBeam(ctx, info, amount) per enemy hit

  // Per-turn counters live on cs (reset each combat); keyed by owner + key, reset when cs.turn changes.
  function perTurn(cs, owner, key, max) {
    cs._perTurn = cs._perTurn || {};
    const k = owner + '|' + key;
    let rec = cs._perTurn[k];
    if (!rec || rec.turn !== cs.turn) rec = cs._perTurn[k] = { turn: cs.turn, count: 0 };
    if (rec.count >= max) return false;
    rec.count++;
    return true;
  }

  function makeCtx(cs, kind, id, stacks) {
    const owner = kind + ':' + id;
    const flash = () => {
      if (kind === 'relic') G.Combat.emit(cs, 'relicTrigger', { relic: id });
      else if (kind === 'daily') G.Combat.emit(cs, 'dailyTrigger', { rule: id });
    };
    return {
      cs,
      rng: cs.rng,
      id,
      kind,
      stacks,
      relicState: cs.relicState, // the only place hooks may keep state across combats (written back to run)
      emit(type, data) { G.Combat.emit(cs, type, data); },
      // Run effect primitives. A relic doing something flashes (relicTrigger event).
      run(effects, target) {
        flash();
        G.Effects.run(cs, effects, { target: target || null, card: null, source: 'trigger', owner: id, ownerKind: kind });
      },
      flash,
      // true at most `max` times per player turn (per key)
      perTurn(max, key) { return perTurn(cs, owner, key || 'default', max); },
      // true at most `max` (default 1) times per turn for this enemy uid
      perTurnUid(uid, max) { return perTurn(cs, owner, 'uid:' + uid, max || 1); },
    };
  }

  function each(cs, name, fn) {
    for (const id of cs.relics) {
      const def = G.Data.relics[id];
      const h = def && def.hooks && def.hooks[name];
      if (h) fn(h, makeCtx(cs, 'relic', id, 1));
      if (cs.status === 'lost') return;
    }
    for (const id of Object.keys(cs.powers)) {
      const stacks = cs.powers[id];
      if (!stacks) continue;
      const def = G.Data.powers[id];
      const h = def && def.hooks && def.hooks[name];
      if (h) fn(h, makeCtx(cs, 'power', id, stacks));
      if (cs.status === 'lost') return;
    }
    if (!cs.daily || !cs.daily.length) return;
    const R = G.Data.dailyRules || {};
    for (const id of cs.daily) {
      const def = R[id];
      const h = def && def.hooks && def.hooks[name];
      if (h) {
        const ctx = makeCtx(cs, 'daily', id, 1);
        ctx.mod = def.mod || {};
        fn(h, ctx);
      }
      if (cs.status === 'lost') return;
    }
  }

  // fire(cs, name, ...args): relics (in cs.relics order), then powers (in acquisition order), then daily rules (cs.daily).
  function fire(cs, name, ...args) {
    if ((cs._hookDepth || 0) >= MAX_DEPTH) return;
    if (cs._budget && cs._budget.exhausted) return;
    cs._hookDepth = (cs._hookDepth || 0) + 1;
    try {
      each(cs, name, (h, ctx) => h(ctx, ...args));
    } finally {
      cs._hookDepth--;
    }
  }

  // reduce(cs, name, value, ...args): chain `value` through every hook (each returns the new value). Used by modifyDamage.
  function reduce(cs, name, value, ...args) {
    if ((cs._hookDepth || 0) >= MAX_DEPTH) return value;
    cs._hookDepth = (cs._hookDepth || 0) + 1;
    try {
      each(cs, name, (h, ctx) => {
        const v = h(ctx, ...args.slice(0, 1), value, ...args.slice(1));
        if (typeof v === 'number' && Number.isFinite(v)) value = v;
        else throw new Error(name + ' hook of ' + ctx.id + ' must return a finite number');
      });
    } finally {
      cs._hookDepth--;
    }
    return value;
  }

  G.Hooks = { NAMES, MAX_DEPTH, fire, reduce, makeCtx };

  // ---- Enemy traits ----
  // G.Traits.register(name, def). Every timing is optional; params come from the enemy def (G.Data.enemies[e.def]).
  //  onSpawn(cs, e)                         after it enters the board
  //  onDeath(cs, e, info)                   from the kill work queue (e already off the board; e.col/row = death cell)
  //  onHit(cs, e, amount, info)             after taking damage and surviving (before onDamage hooks)
  //  modifyIncoming(cs, e, amount, info)    -> amount; after the shock bonus, before shield (e.g. armor)
  //  modifyStatus(cs, e, stacks, status)    -> stacks; before a status is applied (<= 0 cancels it silently)
  //  canPush(cs, e)                         -> false = push has no effect
  //  modifyMove(cs, e, steps)               -> steps this enemy turn (0 = stays)
  //  move(cs, e)                            -> true = movement fully handled by the trait (default move skipped)
  //  onAttack(cs, e)                        -> true = replaces the normal attack this turn (called for every
  //                                            non-frozen enemy, any row)
  //  onEnemyTurnStart(cs, e)                enemy turn, after burn, before attacks
  //  onEnemyTurnEnd(cs, e)                  enemy turn, after status decay, refill and wave timer
  //  onPlayerTurnStart(cs, e)               after the player's draw (e.g. emit 'intent')
  //  onCombatReady(cs, e)                   once, after the first wave is on the board (after the onCombatReady hooks)
  //  onEnemyTurnFinal(cs, e)                enemy turn, the very last step (after every onEnemyTurnEnd)
  //  onAnyDeath(cs, e, dead, info)          N19: after another enemy's death, once its onDeath / onKill have run
  //                                         (kill queue; silent removals excluded). Called for every enemy on the board.
  // Enemy-turn timings run bottom row first, then left to right, and skip enemies that died meanwhile.
  const traits = {};
  G.Traits = {
    TIMINGS: ['onSpawn', 'onDeath', 'onHit', 'modifyIncoming', 'modifyStatus', 'canPush', 'modifyMove', 'move', 'onAttack',
      'onEnemyTurnStart', 'onEnemyTurnEnd', 'onPlayerTurnStart', 'onCombatReady', 'onEnemyTurnFinal', 'onAnyDeath'],
    register(name, def) { traits[name] = def; },
    get(name) { return traits[name] || null; },
    has(name) { return !!traits[name]; },
    names() { return Object.keys(traits); },
    // call `timing` on every trait of the enemy that defines it (trait order); returns the results
    call(cs, e, timing, ...args) {
      const out = [];
      for (const t of e.traits) {
        const tr = traits[t];
        if (tr && tr[timing]) out.push(tr[timing](cs, e, ...args));
      }
      return out;
    },
    // chain a value through every trait's modifier: fn(cs, e, value, ...rest) -> new value
    reduce(cs, e, timing, value, ...rest) {
      for (const t of e.traits) {
        const tr = traits[t];
        if (tr && tr[timing]) value = tr[timing](cs, e, value, ...rest);
      }
      return value;
    },
  };

  // explodeOnDeath: on death, deals def.explodeDamage (default 3, scaled like hp) to enemies in the 8 surrounding cells.
  G.Traits.register('explodeOnDeath', {
    onDeath(cs, e) {
      const def = G.Data.enemies[e.def] || {};
      const amount = G.Combat.scaled(cs, def.explodeDamage != null ? def.explodeDamage : 3, 'hp');
      const at = { col: e.col, row: e.row };
      const cells = G.Targeting.cells(cs, 'splash', at).filter((c) => c.col !== at.col || c.row !== at.row);
      G.Combat.emit(cs, 'explode', { col: at.col, row: at.row, cells, uid: e.uid });
      const targets = [];
      for (const c of cells) { const t = G.Board.get(cs.board, c.col, c.row); if (t) targets.push(t); }
      for (const t of targets) G.Combat.dealDamage(cs, t, amount, { source: 'explode' });
    },
  });

  // split: on death, spawns def.splitCount (default 2) of def.splitInto (default same id) in empty cells around it
  // (its own cell first, then the 8 neighbours, nearest to the player first).
  G.Traits.register('split', {
    onDeath(cs, e) {
      const def = G.Data.enemies[e.def] || {};
      const into = def.splitInto || e.def;
      let n = def.splitCount != null ? def.splitCount : 2;
      const cand = [{ col: e.col, row: e.row }];
      for (const dr of [1, 0, -1]) for (const dc of [0, -1, 1]) {
        if (dr === 0 && dc === 0) continue;
        if (G.Board.inBounds(e.col + dc, e.row + dr)) cand.push({ col: e.col + dc, row: e.row + dr });
      }
      for (const c of cand) {
        if (n <= 0) break;
        if (G.Board.get(cs.board, c.col, c.row)) continue;
        G.Combat.spawn(cs, into, c.col, c.row);
        n--;
      }
    },
  });

  // ---------- Task 6 traits (docs/content/enemies.md §3) ----------
  const ROWS_LAST = () => G.ROWS - 1;
  function edef(e) { return G.Data.enemies[e.def] || {}; }
  // bosses-1: a boss parameter = its phase override (e.over) -> its per-act tuning (e.tune, set at spawn) -> the def.
  function P(e, key) {
    if (e.over && e.over[key] !== undefined) return e.over[key];
    if (e.tune && e.tune[key] !== undefined) return e.tune[key];
    return edef(e)[key];
  }
  G.Traits.P = P;
  function neighbours(e) {
    const out = [];
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      if (!dr && !dc) continue;
      if (G.Board.inBounds(e.col + dc, e.row + dr)) out.push({ col: e.col + dc, row: e.row + dr });
    }
    return out;
  }
  // shield = max(shield, v) (boss / aura shields never stack); emits enemyShield when it changes
  function shieldAtLeast(cs, t, v) {
    if (!t || !t.alive || !(v > (t.shield || 0))) return;
    const added = v - (t.shield || 0);
    t.shield = v;
    G.Combat.emit(cs, 'enemyShield', { uid: t.uid, shield: t.shield, added });
  }

  // selfDestruct: at the bottom row (and not frozen: frozen enemies don't attack) it hits the player for
  // def.selfDestruct (atk-scaled) and is removed silently: explode{cells:[]} + kill{silent}; no onKill / link / explode.
  G.Traits.register('selfDestruct', {
    onAttack(cs, e) {
      if (e.row !== ROWS_LAST()) return false;
      const amount = G.Combat.scaled(cs, edef(e).selfDestruct || 0, 'atk');
      if (amount > 0) G.Combat.attackPlayer(cs, e, amount, { kind: 'selfDestruct' });
      G.Combat.emit(cs, 'explode', { col: e.col, row: e.row, cells: [], uid: e.uid, selfDestruct: true });
      G.Combat.removeEnemy(cs, e);
      return true;
    },
  });

  // holdRow: never moves to a row > def.holdRow.
  G.Traits.register('holdRow', {
    modifyMove(cs, e, steps) { return Math.max(0, Math.min(steps, (edef(e).holdRow != null ? edef(e).holdRow : 2) - e.row)); },
  });

  // slow: moves only on enemy turns where cs.turn is even.
  G.Traits.register('slow', { modifyMove(cs, e, steps) { return cs.turn % 2 === 0 ? steps : 0; } });

  // spawner: enemy turn end, not frozen, spawned so far < spawnMax: up to spawnCount spawnId in random empty neighbours.
  G.Traits.register('spawner', {
    onEnemyTurnEnd(cs, e) {
      const d = edef(e);
      if (e.status.freeze > 0) return;
      const max = d.spawnMax != null ? d.spawnMax : Infinity;
      e.spawned = e.spawned || 0;
      let n = Math.min(d.spawnCount != null ? d.spawnCount : 1, max - e.spawned);
      if (n <= 0) return;
      const free = cs.rng.shuffle(neighbours(e).filter((c) => !G.Board.get(cs.board, c.col, c.row)));
      for (const c of free) {
        if (n <= 0) break;
        if (G.Combat.spawn(cs, d.spawnId || 'mote', c.col, c.row)) { e.spawned++; n--; }
      }
    },
  });

  // healer: enemy turn end, not frozen: every other enemy in the 8 neighbours heals min(heal, missing hp).
  G.Traits.register('healer', {
    onEnemyTurnEnd(cs, e) {
      if (e.status.freeze > 0) return;
      const amount = G.Combat.scaled(cs, edef(e).heal || 0, 'hp');
      for (const c of neighbours(e)) {
        const t = G.Board.get(cs.board, c.col, c.row);
        if (t && t !== e) G.Combat.healEnemy(cs, t, amount);
      }
    },
  });

  // armored: incoming damage - armor (min 1); burn ignores armor. Not scaled.
  G.Traits.register('armored', {
    modifyIncoming(cs, e, amount, info) {
      if (!(amount > 0) || (info && info.source === 'burn')) return amount;
      return Math.max(1, amount - (P(e, 'armor') || 0)); // bosses-1: P = phase / per-act override, else the def
    },
  });

  // freezeResist: freeze stacks - freezeResist; <= 0 cancels silently (applyStatus checks it).
  G.Traits.register('freezeResist', {
    modifyStatus(cs, e, stacks, status) { return status === 'freeze' ? stacks - (P(e, 'freezeResist') || 0) : stacks; }, // bosses-1: via P
  });

  G.Traits.register('pushImmune', { canPush() { return false; } });

  // stationary: placed at def.spawnAt by the engine (deploy / refill), never moves, can't be pushed.
  G.Traits.register('stationary', { canPush() { return false; }, move() { return true; } });

  // crusher: moving forward onto a tier-normal enemy removes it silently, then moves on; elites / bosses block.
  G.Traits.register('crusher', {
    move(cs, e) {
      const steps = G.Traits.reduce(cs, e, 'modifyMove', e.speed);
      const from = { col: e.col, row: e.row };
      for (let s = 0; s < steps; s++) {
        if (e.row + 1 >= G.ROWS) break;
        const t = G.Board.get(cs.board, e.col, e.row + 1);
        if (t && t.tier !== 'normal') break;
        if (t) G.Combat.removeEnemy(cs, t);
        G.Combat.moveEnemy(cs, e, e.col, e.row + 1);
      }
      if (e.row !== from.row) G.Combat.emit(cs, 'move', { uid: e.uid, from, to: { col: e.col, row: e.row } });
      return true;
    },
  });

  // shieldAura: enemy turn end, not frozen: other enemies in rows row-1..row+1 get shield = max(shield, auraShield).
  G.Traits.register('shieldAura', {
    onEnemyTurnEnd(cs, e) {
      if (e.status.freeze > 0) return;
      const v = G.Combat.scaled(cs, edef(e).auraShield || 0, 'hp');
      for (const t of G.Combat.enemies(cs)) {
        if (t !== e && Math.abs(t.row - e.row) <= 1) shieldAtLeast(cs, t, v);
      }
    },
  });

  // boss: on death everything else is removed silently, queue and remaining waves are dropped -> the combat is won.
  G.Traits.register('boss', { onDeath(cs) { G.Combat.clearField(cs); } });

  // pattern: replaces the attack with the current step of the pattern (P(e,'pattern'): phase / act tuning / def), then
  // the pointer advances (loops). Frozen enemies don't attack, so a frozen boss neither acts nor advances. Step values
  // go through G.Bosses.resolveStep (numbers or {base, per, k, max}, x the act tuning's atkMul / shieldMul, x the endless
  // fight's cs.scale.pattern, endless-1); the intent event carries the resolved numbers.
  // bosses-1 F1: a boss whose phase changed during this enemy phase still plays the step its intent showed (e._told,
  // resolved with the old phase's values by G.Bosses.advancePhase), without moving the pointer; nothing else that turn.
  // step = { name, attack?, summon?:[ids], mode?:'queue'|'deploy', rows?, shieldSelf?, shieldAll?, finale? }
  function patternStep(e) {
    const p = P(e, 'pattern') || [];
    return p.length ? { index: (e.patternStep || 0) % p.length, step: p[(e.patternStep || 0) % p.length] } : null;
  }
  G.Traits.patternStep = patternStep;
  G.Traits.register('pattern', {
    onAttack(cs, e) {
      let st, stepIdx;
      if (G.Time.bossDelayed(cs, e)) return true; // time1 延后 (E35): no move this turn, the pointer stays
      if (e.skipTurn === cs.turn) {
        // F1: the step announced before the switch (once; a stale one from an earlier turn is dropped)
        const told = e._told;
        e._told = null;
        if (!told || told.turn !== cs.turn || e._actedTurn === cs.turn) return true;
        st = told.step;
        stepIdx = told.index;
      } else {
        const cur = patternStep(e);
        if (!cur) return false;
        st = G.Bosses.resolveStep(cs, e, cur.step);
        stepIdx = cur.index;
        e.patternStep = cur.index + 1;
      }
      e._actedTurn = cs.turn;
      if (st.summon && st.summon.length) {
        const list = st.summon.slice();
        const rest = st.mode === 'deploy' ? G.Combat.deploy(cs, list, st.rows || 1) : list;
        cs.queue.unshift(...rest);
      }
      if (st.shieldSelf) shieldAtLeast(cs, e, st.shieldSelf);
      if (st.shieldAll) for (const t of G.Combat.enemies(cs)) if (t !== e) shieldAtLeast(cs, t, st.shieldAll);
      if (st.attack) {
        const amount = e.status.weak > 0 ? Math.floor(st.attack * 0.75) : st.attack;
        if (st.finale && cs.stats.boss) cs.stats.boss.finales++;
        if (amount > 0) G.Combat.attackPlayer(cs, e, amount, { kind: 'pattern', step: stepIdx, name: st.name }); // runlog: the move (F1: the told step)
      }
      return true;
    },
    onPlayerTurnStart(cs, e) {
      const cur = patternStep(e);
      // the intent shows the values the step will really use (act tuning, endless scale), not the def's
      if (cur) G.Combat.intent(cs, e, cur.index, G.Bosses.resolveStep(cs, e, cur.step), { name: cur.step.name });
    },
  });

  // fission: the first time hp drops below 75 / 50 / 25 % (each threshold once), place splitter, splitter, volatile in
  // the nearest empty cells of rows 0-3 (Manhattan distance; ties: upper row, then left); the rest go to the queue front.
  const FISSION = [0.75, 0.5, 0.25];
  function fissionCheck(cs, e) {
    if (!e.alive || !e.traits.includes('fission')) return;
    e.fission = e.fission || 0;
    while (e.alive && e.fission < FISSION.length && e.hp < e.maxHp * FISSION[e.fission]) {
      e.fission++;
      const list = (P(e, 'fissionSpawn') || ['splitter', 'splitter', 'volatile']).slice();
      const cells = [];
      for (let r = 0; r <= Math.min(3, G.ROWS - 1); r++) for (let c = 0; c < G.COLS; c++) cells.push({ col: c, row: r });
      cells.sort((a, b) => (Math.abs(a.col - e.col) + Math.abs(a.row - e.row)) - (Math.abs(b.col - e.col) + Math.abs(b.row - e.row))
        || a.row - b.row || a.col - b.col);
      const rest = [];
      for (const id of list) {
        const cell = cells.find((c) => !G.Board.get(cs.board, c.col, c.row));
        if (!cell || !G.Combat.spawn(cs, id, cell.col, cell.row)) rest.push(id);
      }
      cs.queue.unshift(...rest);
      G.Combat.emit(cs, 'fission', { uid: e.uid, stage: e.fission });
    }
  }
  G.Traits.register('fission', { onHit(cs, e) { fissionCheck(cs, e); } });

  // swarmShield: shield is SET to swarmShield x (non-frozen enemies in the 8 neighbours), max 24 -
  // at onCombatReady and as the last step of every enemy turn.
  function swarm(cs, e) {
    let n = 0;
    for (const c of neighbours(e)) { const t = G.Board.get(cs.board, c.col, c.row); if (t && !(t.status.freeze > 0)) n++; }
    const max = P(e, 'swarmShieldMax');
    const v = Math.min(max != null ? max : 24, (P(e, 'swarmShield') || 0) * n);
    if (v === (e.shield || 0)) return;
    const added = v - (e.shield || 0);
    e.shield = v;
    G.Combat.emit(cs, 'enemyShield', { uid: e.uid, shield: v, added });
  }
  G.Traits.register('swarmShield', { onCombatReady: swarm, onEnemyTurnFinal: swarm });

  // passiveSummon: every enemy turn (frozen or not) push P(e,'passiveSummonIds') (default 3 mote) to the queue end.
  // bosses-1: passiveSummonMode 'deploy' places them into the empty cells of rows 0..passiveSummonRows-1 (default 2)
  // instead; what doesn't fit joins the queue end. Skipped in the enemy phase its phase changed in.
  G.Traits.register('passiveSummon', {
    onEnemyTurnEnd(cs, e) {
      if (e.skipTurn === cs.turn) return;
      const list = (P(e, 'passiveSummonIds') || ['mote', 'mote', 'mote']).slice();
      const rest = P(e, 'passiveSummonMode') === 'deploy' ? G.Combat.deploy(cs, list, P(e, 'passiveSummonRows') || 2) : list;
      for (const id of rest) cs.queue.push(id);
    },
  });

  // link (N19): after any other enemy's death (after its onKill; silent removals never get here) hp -= P(e,'link'),
  // bypassing shock / modifyDamage / armor / shield. Dying from it is a kill with source 'trigger'.
  // bosses-1: a phase boss can't lose more than down to its next phase threshold (G.Bosses.capLoss); the phase switch
  // itself happens in resolveKills once this onAnyDeath call is over (never while its traits are being iterated).
  G.Traits.register('link', {
    onAnyDeath(cs, e, dead) {
      let n = P(e, 'link') || 0;
      if (dead === e || !(n > 0) || !e.alive) return;
      n = G.Bosses.capLoss(e, n);
      if (!(n > 0)) return;
      e.hp -= n;
      cs.stats.damage += n;
      G.Combat.emit(cs, 'hit', {
        uid: e.uid, col: e.col, row: e.row, amount: n, hpAfter: Math.max(0, e.hp), crit: false,
        source: 'trigger', shielded: 0, shield: e.shield, link: true,
      });
      if (e.hp <= 0) G.Combat.killEnemy(cs, e, { source: 'trigger' });
      else fissionCheck(cs, e);
    },
  });
  G.Traits.fissionCheck = fissionCheck;
})();
