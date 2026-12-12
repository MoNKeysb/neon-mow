// Combat engine. Mutates cs and pushes events (docs/architecture.md section 6 / 7). No DOM, no Math.random.
(function () {
  // Per-action safety caps (one card play, one end-turn, one enemy phase, one player-turn start). Events are the main cap.
  const LIMITS = { kills: 2000, hits: 4000, events: 5000, units: 6, cardsPerTurn: 80 }; // units: 8 -> 6 (balance-2) // cardsPerTurn: decisions.md Q7
  // Clear-ratio stat (design.md 4.2.1, decisions.md): only rounds that start with B >= clearMinB enemies count.
  const STATS = { clearMinB: 10 };
  const STATUS_KEYS = ['burn', 'freeze', 'shock', 'weak'];

  // ---------- small helpers ----------
  // Events are never dropped (the renderer's model must stay in sync). Reaching the per-action cap marks the budget
  // exhausted instead, which stops further damage / statuses / hooks / spawns for the rest of the action.
  function emit(cs, type, data) {
    const b = cs._budget;
    if (b && ++b.events >= LIMITS.events) b.exhausted = true;
    cs.events.push(type, data);
  }
  function resetBudget(cs) { cs._budget = { events: 0, hits: 0, kills: 0, exhausted: false }; }
  function exhausted(cs) { return cs._budget.exhausted; }
  function nextUid(cs) { cs._uid += 1; return cs._uid; }
  function makeCard(cs, id, upgraded) {
    const c = { uid: nextUid(cs), id, upgraded: !!upgraded };
    const d = G.Data.cards[id];
    if (d && d.evolve) c.evo = (cs.evo && cs.evo[id]) || 1; // ns1a 演化弹头: the battle's shared level for this id
    if (cs.costCut) c.costCut = cs.costCut; // daily-rules 减费: G.Cards.resolve takes it off cards costing >= 2
    return c;
  }
  function enemies(cs) { return G.Board.enemies(cs.board); }
  function fireHook(cs, name, ...args) {
    G.Hooks.fire(cs, name, ...args);
    resolveKills(cs);
  }
  // Run a trait timing on every enemy, bottom row first then left to right; skips enemies that died meanwhile.
  function traitPass(cs, timing) {
    for (const e of enemies(cs)) {
      if (!e.alive) continue;
      G.Traits.call(cs, e, timing);
      resolveKills(cs);
      if (cs.status !== 'playing') return;
    }
  }
  function info(ctx) {
    ctx = ctx || {};
    const out = { source: ctx.source || 'card' };
    if (ctx.card && ctx.card.id) out.cardId = ctx.card.id;
    if (ctx.unit) out.unitUid = ctx.unit.uid;
    if (ctx.owner) out.owner = ctx.owner;
    if (ctx.chain) out.chain = true;     // balance-2: the hit comes from a chain op ("闪电")
    if (ctx.shatter) out.shatter = true; // balance-2: the hit comes from the base shatter rule
    if (ctx.collide) out.collide = true; // m5a: the hit comes from a gravity collision (pull)
    if (ctx.beam) out.beam = true;       // m5b: the hit comes from a laser beam
    if (ctx.single) out.single = true;   // ns1a: single-target damage of a point-cell card the player played (溢流)
    if (ctx.bump) out.bump = true;       // time1: the hit comes from a blocked push / a slide (铁砧)
    if (ctx.overflow) out.overflow = ctx.overflow; // ns1a: the hit is an overflow carry (n = carries so far in this line)
    return out;
  }

  // ---------- enemies ----------
  function spawn(cs, defId, col, row) {
    if (!G.Board.inBounds(col, row) || G.Board.get(cs.board, col, row)) return null;
    if (cs._budget && cs._budget.exhausted) return null;
    if (cs._fieldCleared) return null; // boss died: nothing may enter the board any more (e.g. splits still queued)
    const def = G.Data.enemies[defId];
    if (!def) throw new Error('unknown enemy: ' + defId);
    const sc = cs.scale || { hp: 1, atk: 1 };
    // bosses-1: the encounter's boss gets its per-act tuning (base hp before the act scale + parameter overrides)
    const tune = cs.bossTune && cs.bossTune.id === defId ? cs.bossTune : null;
    const hp = Math.max(1, Math.round((tune && tune.hp != null ? tune.hp : def.hp) * (sc.hp || 1)));
    const e = {
      uid: nextUid(cs), def: def.id, name: def.name, tier: def.tier || 'normal',
      hp, maxHp: hp, atk: Math.round((def.atk || 0) * (sc.atk || 1)),
      col, row,
      status: { burn: 0, freeze: 0, shock: 0, weak: 0 },
      shield: scaled(cs, def.shield || 0, 'hp'), ranged: !!def.ranged, speed: def.speed != null ? def.speed : 1,
      traits: (def.traits || []).slice(), alive: true,
    };
    if (def.shockCap != null) e.shockCap = def.shockCap; // qa 平衡请求 1: shock never goes above this (bosses)
    if (tune) e.tune = tune;
    // bosses-1: a per-act tuning may drop traits (攻城巨像 has no armour in acts 1-2)
    if (tune && tune.dropTraits) e.traits = e.traits.filter((t) => tune.dropTraits.indexOf(t) < 0);
    if (def.tier === 'boss' && !cs.stats.boss) cs.stats.boss = G.Bosses.newLog(def.id, cs.turn);
    G.Board.set(cs.board, col, row, e);
    if (cs.phase === 'player' && cs._round) cs._round.added++;
    emit(cs, 'spawn', {
      uid: e.uid, def: def.id, col, row, hp: e.hp, maxHp: e.maxHp, atk: e.atk, shield: e.shield,
      name: def.name, tier: e.tier, shape: def.shape, color: def.color, size: def.size || 1, ranged: e.ranged,
      traits: e.traits.slice(),
    });
    G.Traits.call(cs, e, 'onSpawn');
    if (cs._entering) giveEntryShield(cs, e);
    return e;
  }

  // Entry shield (qa 平衡请求 2): enemies that join the board mid-combat from a wave deploy or the queue refill (not the
  // opening board, not trait spawns) get round(maxHp x G.Balance.entryShield.act[act]) extra shield for one round:
  // it expires at the end of the enemy turn that closes the round they entered in (entered in the player phase of turn
  // T -> end of enemy turn T; entered in the enemy phase of turn T -> end of enemy turn T+1). Damage eats it first.
  function entryShieldShare(cs) {
    const t = G.Balance && G.Balance.entryShield;
    const act = (cs.run && cs.run.act) || 1;
    const v = t && t.act ? t.act[act] : 0;
    return v > 0 ? v : 0;
  }
  function giveEntryShield(cs, e) {
    const n = Math.round(e.maxHp * entryShieldShare(cs));
    if (!(n > 0) || !e.alive) return;
    e.shield = (e.shield || 0) + n;
    e.entryShield = n;
    e.entryUntil = cs.phase === 'player' ? cs.turn : cs.turn + 1;
    emit(cs, 'enemyShield', { uid: e.uid, shield: e.shield, added: n, entry: true });
  }
  function expireEntryShields(cs) {
    for (const e of enemies(cs)) {
      if (!(e.entryUntil <= cs.turn)) continue;
      const left = Math.min(e.entryShield || 0, e.shield || 0);
      e.entryShield = 0;
      e.entryUntil = undefined;
      if (left > 0) {
        e.shield -= left;
        emit(cs, 'enemyShield', { uid: e.uid, shield: e.shield, removed: left, expired: true });
      }
    }
  }
  // Run fn with spawns counted as "entering mid-combat" (only once the first player turn has begun).
  function entering(cs, fn) {
    const was = cs._entering;
    cs._entering = cs.turn >= 1;
    try { return fn(); } finally { cs._entering = was; }
  }

  // Encounter scaling for enemy parameters: kind 'hp' (hp, shield, explodeDamage, heal, auraShield...) or 'atk'
  // (atk, selfDestruct...). Math.round, like hp/atk.
  function scaled(cs, v, kind) {
    const sc = cs.scale || {};
    return Math.round(v * (sc[kind] || 1));
  }

  // Cell for an enemy with def.spawnAt (stationary bosses): that cell, else the nearest free cell in the same row,
  // else any free cell of row 0. null when nothing is free.
  function spawnAtCell(cs, def) {
    const at = def.spawnAt;
    if (!G.Board.get(cs.board, at.col, at.row)) return { col: at.col, row: at.row };
    const cols = [];
    for (let c = 0; c < G.COLS; c++) cols.push(c);
    cols.sort((a, b) => Math.abs(a - at.col) - Math.abs(b - at.col) || a - b);
    for (const c of cols) if (!G.Board.get(cs.board, c, at.row)) return { col: c, row: at.row };
    const free = G.Board.emptyCols(cs.board, 0);
    return free.length ? { col: free[0], row: 0 } : null;
  }

  function moveEnemy(cs, e, col, row) {
    G.Board.set(cs.board, e.col, e.row, null);
    e.col = col; e.row = row;
    G.Board.set(cs.board, col, row, e);
    if (cs.prisms && cs.prisms.length) G.Laser.followPrisms(cs, e); // m5b: a carried prism moves with its enemy
    G.Time.follow(cs, e); // time1: fuses and queued 重演 targets follow too
  }
  // time1: several enemies change cells at once (轨道旋转): all lifted, then all put down. moves = [{e, to:{col,row}}]
  function moveEnemies(cs, moves) {
    for (const m of moves) G.Board.set(cs.board, m.e.col, m.e.row, null);
    for (const m of moves) {
      m.e.col = m.to.col; m.e.row = m.to.row;
      G.Board.set(cs.board, m.to.col, m.to.row, m.e);
      if (cs.prisms && cs.prisms.length) G.Laser.followPrisms(cs, m.e);
      G.Time.follow(cs, m.e);
    }
  }

  // dealDamage (decisions.md G11): base -> + shock -> modifyDamage hooks (floor, >= 0) -> trait modifyIncoming (armor)
  //  -> shield -> hp -> (dead) kill + queued onDeath/onKill, or (alive) trait onHit + onDamage hooks. Returns damage dealt.
  function dealDamage(cs, e, amount, ctx) {
    if (!e || !e.alive || !(amount > 0)) return 0;
    const b = cs._budget;
    if (b.exhausted || b.hits >= LIMITS.hits) { b.exhausted = true; return 0; }
    b.hits++;
    const inf = info(ctx);
    let dmg = Math.floor(amount);
    let crit = !!(ctx && ctx.crit);
    // ns1a 溢流: an overflow carry is the remainder of another hit - it never grows (no shock bonus, no modifyDamage)
    if (!inf.overflow) {
      if (dmg > 0 && e.status.shock > 0) { dmg += e.status.shock; crit = true; }
      dmg = Math.max(0, Math.floor(G.Hooks.reduce(cs, 'modifyDamage', dmg, e, inf)));
      if (inf.owner === 'rerun') dmg = G.Time.rerunBonus(cs, e, dmg); // time1: 重演 vs a boss / 时之心
    }
    if (ctx && ctx.cap != null) dmg = Math.min(dmg, Math.max(0, Math.floor(ctx.cap))); // ns1a: chain{cap} (等离子点火)
    dmg = Math.max(0, Math.floor(G.Traits.reduce(cs, e, 'modifyIncoming', dmg, inf)));
    let absorbed = 0;
    if (e.shield > 0) {
      absorbed = Math.min(e.shield, dmg);
      e.shield -= absorbed;
      if (e.entryShield > 0) e.entryShield = Math.max(0, e.entryShield - absorbed); // entry shield goes first
    }
    // bosses-1 phases: a hit stops at the next phase threshold (the rest is lost); the phase switches below, once
    // this hit has fully resolved
    const loss = G.Bosses.capLoss(e, dmg - absorbed);
    dmg = absorbed + loss;
    e.hp -= loss;
    cs.stats.damage += loss;
    emit(cs, 'hit', {
      uid: e.uid, col: e.col, row: e.row, amount: dmg, hpAfter: Math.max(0, e.hp), crit,
      source: inf.source, shielded: absorbed, shield: e.shield,
    });
    if (e.hp <= 0) { inf.overkill = -e.hp; killEnemy(cs, e, inf); return dmg; } // ns1a: overkill = damage past 0 hp
    if (dmg > 0) {
      G.Traits.call(cs, e, 'onHit', dmg, inf);
      if (e.alive) G.Hooks.fire(cs, 'onDamage', e, dmg, inf);
    }
    if (e._phaseDue) G.Bosses.advancePhase(cs, e);
    return dmg;
  }

  // Removes the enemy right away (kill event now); traits' onDeath and onKill hooks run from the work queue.
  // enemy.status keeps its values at the moment of death. cs.combo counts up in the queue (decisions.md S1).
  function killEnemy(cs, e, inf) {
    if (!e.alive) return;
    e.alive = false;
    e.hp = 0;
    G.Board.set(cs.board, e.col, e.row, null);
    if (cs.lock && cs.lock.uid === e.uid) cs.lock = null;
    cs.stats.kills++;
    cs.stats.killsAll++;
    if (cs._round && cs._round.uids.has(e.uid)) { cs._round.kills++; updateClear(cs); }
    emit(cs, 'kill', { uid: e.uid, col: e.col, row: e.row, def: e.def, source: inf.source });
    if (cs.prisms && cs.prisms.length) G.Laser.dropPrisms(cs, e); // m5b: its prism stays on the cell
    e._killInfo = inf;
    cs._killQueue.push(e);
  }

  // Silent removal (self-destruct, crushed, boss clear): kill{silent:true}; no stats, no onKill, no death traits.
  function removeEnemy(cs, e) {
    if (!e || !e.alive) return;
    e.alive = false;
    G.Board.set(cs.board, e.col, e.row, null);
    if (cs.lock && cs.lock.uid === e.uid) cs.lock = null;
    emit(cs, 'kill', { uid: e.uid, col: e.col, row: e.row, def: e.def, source: 'silent', silent: true });
    if (cs.prisms && cs.prisms.length) G.Laser.dropPrisms(cs, e);
    G.Time.onRemove(cs, e); // time1 (E34): its fuse and sealed charge leave with it, no blast
  }

  // Kill work queue (no recursion). Hooks that kill more enemies just append to the queue.
  // The hook nesting depth is reset while the queue runs, so where the first kill happened doesn't matter.
  function resolveKills(cs) {
    if (cs._resolving) return;
    cs._resolving = true;
    const savedDepth = cs._hookDepth;
    cs._hookDepth = 0;
    try {
      while (cs._killQueue.length) {
        const e = cs._killQueue.shift();
        const b = cs._budget;
        if (b.exhausted || b.kills >= LIMITS.kills) { b.exhausted = true; cs._killQueue.length = 0; break; }
        b.kills++;
        const inf = e._killInfo || { source: 'card' };
        // combo goes up one kill at a time, right before that kill's onDeath / onKill: the k-th onKill reads combo = k.
        cs.combo++;
        emit(cs, 'combo', { count: cs.combo });
        // balance-2 base rule "碎裂": an enemy that dies frozen shatters. The event goes out first, then the death
        // traits / onKill hooks (which may freeze the neighbours), then the shatter damage itself.
        const shat = e.status.freeze > 0 ? shatterStart(cs, e) : null;
        G.Traits.call(cs, e, 'onDeath', inf);
        G.Hooks.fire(cs, 'onKill', e, inf);
        if (shat && cs.status === 'playing') shatterHit(cs, e, shat);
        if (cs.status === 'playing') G.Time.onDeath(cs, e); // time1: its fuse goes off on the death cell, 封雷 lets go
        // N19: "after any enemy died" trait timing, for every enemy still on the board (bottom row first)
        if (cs.status === 'playing') {
          for (const o of enemies(cs)) {
            if (!o.alive) continue;
            G.Traits.call(cs, o, 'onAnyDeath', e, inf);
            if (o._phaseDue) G.Bosses.advancePhase(cs, o); // bosses-1: after its traits ran (link), never during
          }
        }
        if (cs.status !== 'playing') { cs._killQueue.length = 0; break; }
      }
    } finally {
      cs._resolving = false;
      cs._hookDepth = savedDepth;
    }
  }

  // Shatter (balance-2, decisions M2): amount = max(min, round(maxHp x G.Balance.shatter.pct)), then the modifyShatter
  // hooks (relics / powers). Hits the 8 cells around the death cell as source 'explode' with info.shatter = true (goes
  // through shock / modifyDamage / armor / shield like any damage). Frozen neighbours that die shatter in turn.
  function shatterStart(cs, e) {
    const t = (G.Balance && G.Balance.shatter) || { pct: 0.5, min: 2 };
    if (!(t.pct > 0) || exhausted(cs)) return null;
    let amount = Math.max(t.min || 0, Math.round(e.maxHp * t.pct));
    amount = Math.max(0, Math.floor(G.Hooks.reduce(cs, 'modifyShatter', amount, e)));
    const cells = G.Targeting.cells(cs, 'splash', { col: e.col, row: e.row }).filter((c) => c.col !== e.col || c.row !== e.row);
    emit(cs, 'shatter', { uid: e.uid, col: e.col, row: e.row, cells, amount });
    return { amount, cells };
  }
  function shatterHit(cs, e, shat) {
    if (!(shat.amount > 0)) return;
    const hit = [];
    for (const c of shat.cells) { const o = G.Board.get(cs.board, c.col, c.row); if (o) hit.push(o); }
    for (const o of hit) {
      if (exhausted(cs)) break;
      dealDamage(cs, o, shat.amount, { source: 'explode', shatter: true });
    }
  }

  // Apply a status from an effect: budget -> trait modifyStatus (<= 0 cancels silently) -> addStatus -> onStatusApplied.
  function applyStatus(cs, e, status, stacks, ctx) {
    if (!e || !e.alive || !(stacks > 0)) return;
    const b = cs._budget;
    if (b.exhausted || b.hits >= LIMITS.hits) { b.exhausted = true; return; }
    b.hits++;
    // balance-3 "解冻免疫": an enemy whose freeze just ran out can't be frozen again until its next enemy turn is over
    if (status === 'freeze' && thawGuarded(e)) {
      const ch = chillOn();
      emit(cs, 'freezeImmune', ch ? { uid: e.uid, col: e.col, row: e.row, chill: true } : { uid: e.uid, col: e.col, row: e.row });
      if (ch && !G.Balance._noGuardChill) chill(cs, e, 'guard');
      return;
    }
    stacks = G.Traits.reduce(cs, e, 'modifyStatus', stacks, status);
    if (!(stacks > 0)) {
      if (status === 'freeze' && chillOn() && !G.Balance._noResistChill) chill(cs, e, 'resist'); // balance-4: freeze resist ate the whole freeze
      return;
    }
    addStatus(cs, e, status, stacks);
  }

  // balance-4 rule "冻不住就冻僵" (G.Balance.frostChill): a freeze that can't land (thaw guard, or modifyStatus such as
  // freezeResist takes it to <= 0) gives 1 weak instead, but only up to G.Balance.frostChillCap weak (weak from other
  // sources is left alone). The weak is added silently: no onStatusApplied (a chill is not a freeze, so glacial_mail /
  // superconductor / steam_burst stay quiet, and no future "on weak" hook fires on every failed freeze).
  // Events: chill{uid, col, row, reason:'guard'|'resist', added, stacks} (always), then status{weak} when added > 0.
  function chillOn() { return !!(G.Balance && G.Balance.frostChill); }
  function chill(cs, e, reason) {
    const cap = G.Balance.frostChillCap != null ? G.Balance.frostChillCap : 1;
    const rest = G.Balance.frostChillRest || 0;
    const resting = e.chillRest != null && cs.turn <= e.chillRest;
    const added = resting ? 0 : Math.min(1, Math.max(0, cap - (e.status.weak || 0)));
    emit(cs, 'chill', Object.assign({ uid: e.uid, col: e.col, row: e.row, reason, added, stacks: (e.status.weak || 0) + added }, resting ? { rest: true } : {}));
    if (added > 0) {
      addStatus(cs, e, 'weak', added, { silent: true });
      if (rest > 0) e.chillRest = cs.turn + rest;
    }
  }

  // balance-3 rule "解冻免疫" (balance-2 section 7 item 1, option a): when an enemy's freeze runs out on its own (the
  // enemy-turn decay takes it from 1 to 0), it is immune to freeze until the end of the NEXT enemy turn, so it acts at
  // least once before it can be frozen again. Topping up a freeze that is still running is not affected; neither is a
  // card that removes the freeze (winter_grip / thaw_burst). e.thawGuard = the turn whose enemy turn ends the immunity.
  // Events: thawGuard{uid, on:true, until} when it starts, thawGuard{uid, on:false} when it ends (removed from the board
  // = gone too), freezeImmune{uid, col, row} for every freeze that it blocks.
  function thawGuarded(e) { return e.thawGuard != null && !!(G.Balance && G.Balance.thawGuard); }
  function updateThawGuards(cs) {
    for (const e of enemies(cs)) {
      if (e.thawGuard != null && e.thawGuard <= cs.turn) {
        e.thawGuard = undefined;
        emit(cs, 'thawGuard', { uid: e.uid, on: false });
      }
    }
  }

  // Low-level status change (n may be negative). Always emits `status`; {silent:true} skips onStatusApplied.
  function addStatus(cs, e, status, n, opts) {
    if (!e || !e.alive || !n) return;
    if (n > 0 && status === 'shock' && e.shockCap != null) {
      n = Math.min(n, e.shockCap - (e.status.shock || 0)); // shockCap: only the stacks that fit land (and count)
      if (n <= 0) return;
    }
    e.status[status] = Math.max(0, (e.status[status] || 0) + n);
    emit(cs, 'status', { uid: e.uid, status, stacks: e.status[status], added: n });
    if (n < 0 && status === 'freeze') G.Time.onUnfreeze(cs, e); // time1 封雷: thawed by a card
    if (!(opts && opts.silent) && n > 0) G.Hooks.fire(cs, 'onStatusApplied', e, status, n);
  }

  // Enemy-side helpers for traits (heal / shield / boss intent); each emits its §7 event.
  function healEnemy(cs, e, n) {
    if (!e || !e.alive || !(n > 0)) return 0;
    const before = e.hp;
    e.hp = Math.min(e.maxHp, e.hp + Math.floor(n));
    if (e.hp === before) return 0; // nothing healed: no event
    emit(cs, 'enemyHeal', { uid: e.uid, amount: e.hp - before, hpAfter: e.hp });
    return e.hp - before;
  }
  function shieldEnemy(cs, e, n) {
    if (!e || !e.alive || !(n > 0)) return 0;
    e.shield = (e.shield || 0) + Math.floor(n);
    emit(cs, 'enemyShield', { uid: e.uid, shield: e.shield, added: Math.floor(n) });
    return Math.floor(n);
  }
  function intent(cs, e, step, action, extra) {
    emit(cs, 'intent', Object.assign({ uid: e.uid, step, action }, extra || {}));
  }

  function setStatus(cs, e, status, value) {
    const added = value - (e.status[status] || 0);
    e.status[status] = value;
    emit(cs, 'status', { uid: e.uid, status, stacks: value, added });
  }

  // ---------- player ----------
  // how (runlog, optional): what the hit was, for the death record: {kind:'attack'|'pattern'|'selfDestruct', step?, name?}
  function damagePlayer(cs, amount, src, how) {
    const hp0 = cs.hp, block0 = cs.block;
    const blocked = Math.min(cs.block, amount);
    cs.block -= blocked;
    const dmg = amount - blocked;
    cs.hp -= dmg;
    emit(cs, 'playerHit', { amount: dmg, blocked, hpAfter: Math.max(0, cs.hp), uid: src ? src.uid : null });
    if (blocked > 0) { cs.blockedNow = (cs.blockedNow || 0) + blocked; if (src && cs.hp > 0) fireHook(cs, 'onBlocked', src, blocked); } // time1 反射
    if (cs.hp <= 0) noteDeath(cs, Object.assign({ source: src ? ((how && how.kind) || 'attack') : 'unknown', amount, dmg, hp: hp0, block: block0 }, src ? { enemy: src } : null, how && how.step != null ? { step: how.step } : null, how && how.name ? { move: how.name } : null));
    checkLost(cs);
  }

  // runlog: the hit that took the player to 0 hp, kept on cs.death (a plain record for the run's battle report; never
  // read by the rules). Only the first lethal hit of a combat counts. Recording only: no rng, no events.
  function noteDeath(cs, d) {
    if (cs.death || cs.status !== 'playing' || !(cs.hp <= 0)) return;
    const out = { source: d.source || 'unknown', dmg: Math.max(0, Math.round(d.dmg || 0)), amount: Math.max(0, Math.round(d.amount != null ? d.amount : d.dmg || 0)),
      hp: Math.max(0, Math.round(d.hp || 0)), block: Math.max(0, Math.round(d.block || 0)), turn: cs.turn, phase: cs.phase };
    const e = d.enemy;
    if (e) {
      out.def = e.def; out.name = e.name; out.tier = e.tier || 'normal'; out.row = e.row; out.col = e.col;
      if (e.tier === 'boss') out.boss = true;
    }
    if (d.step != null) out.step = d.step;
    if (d.move) out.move = d.move;
    if (d.card) out.card = d.card;
    if (d.relic) out.relic = d.relic;
    cs.death = out;
  }

  // An enemy attacks the player for `amount` (enemyAttack + playerHit). Used by the normal attack step and by traits.
  function attackPlayer(cs, e, amount, how) {
    if (!cs.lastAttackers) cs.lastAttackers = [];
    if (cs.lastAttackers.indexOf(e.uid) < 0) cs.lastAttackers.push(e.uid); // balance-4: rime_armor reads it next turn
    emit(cs, 'enemyAttack', { uid: e.uid, amount });
    damagePlayer(cs, amount, e, how);
  }

  function endRound(cs) {
    const r = cs._round;
    if (!r) return;
    cs.stats.rounds.push({ turn: r.turn, B: r.startCount, K: r.kills });
    cs._round = null;
  }

  function checkLost(cs) {
    if (cs.hp <= 0 && cs.status === 'playing') {
      noteDeath(cs, { source: 'unknown', hp: 0 }); // runlog: a loss with no recorded hit (should not happen)
      cs.status = 'lost';
      cs._killQueue.length = 0;
      endRound(cs);
      emit(cs, 'lost', {});
    }
  }

  function drawCards(cs, n) {
    let drawn = 0;
    const uids = [];
    let burnLeft = cs.draw.length + cs.discard.length; // a full hand burns each card at most once per draw call
    for (let i = 0; i < n; i++) {
      if (cs.hand.length >= G.HAND_LIMIT && burnLeft-- <= 0) break;
      if (!cs.draw.length) {
        if (!cs.discard.length) break;
        cs.draw = cs.rng.shuffle(cs.discard);
        cs.discard = [];
        emit(cs, 'shuffle', { n: cs.draw.length });
      }
      const c = cs.draw.shift();
      if (cs.hand.length >= G.HAND_LIMIT) {
        // playtest-1 P1: a full hand sends the drawn card to the discard pile (handFull{card} for the renderer)
        cs.discard.push(c);
        emit(cs, 'handFull', { card: c.id, uid: c.uid });
        continue;
      }
      cs.hand.push(c);
      uids.push(c.uid);
      drawn++;
    }
    emit(cs, 'draw', { n: drawn, uids });
    return drawn;
  }

  // ---------- waves ----------
  // Place `list` into the empty cells of the top `rows` rows, row 0 first, left to right, in list order.
  // Enemies with def.spawnAt go to their own cell first and don't use a slot. Returns the ids that didn't fit.
  function deploy(cs, list, rows, from) {
    from = Math.max(0, Math.min(G.ROWS - 1, from || 0));
    const rest = [];
    const seq = [];
    for (const id of list) {
      const def = G.Data.enemies[id];
      if (!def) throw new Error('unknown enemy: ' + id);
      if (def.spawnAt) {
        const cell = spawnAtCell(cs, def);
        if (!(cell && spawn(cs, id, cell.col, cell.row))) rest.push(id);
      } else seq.push(id);
    }
    let i = 0;
    for (let r = from; r < Math.min(from + rows, G.ROWS) && i < seq.length; r++) {
      for (let c = 0; c < G.COLS && i < seq.length; c++) {
        if (G.Board.get(cs.board, c, r)) continue;
        if (!spawn(cs, seq[i], c, r)) break;
        i++;
      }
    }
    return rest.concat(seq.slice(i));
  }

  // Start wave n: waveStart event, deploy (wave.deploy; the first wave defaults to 1 row), the rest joins the queue.
  // onWaveStart fires once the wave is on the board: right away if it deployed, else after the next refill.
  function startWave(cs, n) {
    const w = cs.waves[n - 1] || { enemies: [] };
    const list = (w.enemies || []).slice();
    cs.wave = n;
    cs.waveTimer = w.timer || 0;
    if (cs.phase === 'enemy') cs._waveStartedThisTurn = true;
    emit(cs, 'waveStart', { wave: n, total: cs.waves.length, count: list.length, queue: cs.queue.length + list.length });
    const rows = w.deploy != null ? w.deploy : (n === 1 ? 1 : 0);
    const rest = rows > 0 ? entering(cs, () => deploy(cs, list, rows, w.startRow)) : list;
    for (const id of rest) cs.queue.push(id);
    if (rows > 0 || !list.length) fireHook(cs, 'onWaveStart', n);
    else cs._pendingWaveStart = n;
  }

  // Fill empty top-row cells from the queue (random columns from cs.rng). An id is only taken off the queue once spawned.
  function refill(cs) {
    if (!exhausted(cs)) entering(cs, () => refillQueue(cs));
    if (cs._pendingWaveStart) {
      const n = cs._pendingWaveStart;
      cs._pendingWaveStart = 0;
      fireHook(cs, 'onWaveStart', n);
    }
  }
  function refillQueue(cs) {
    const cols = cs.rng.shuffle(G.Board.emptyCols(cs.board, 0));
    for (const c of cols) {
      if (!cs.queue.length) break;
      const def = G.Data.enemies[cs.queue[0]];
      const cell = def && def.spawnAt ? spawnAtCell(cs, def) : { col: c, row: 0 };
      if (!cell || !spawn(cs, cs.queue[0], cell.col, cell.row)) break;
      cs.queue.shift();
    }
  }

  // Board and queue empty: release the next wave (it may deploy right away), or win when no waves remain.
  // A player at 0 hp always loses, even if the same action cleared the board.
  function checkWaveOrWin(cs) {
    if (cs.status !== 'playing') return;
    if (cs.hp <= 0) { checkLost(cs); return; }
    let guard = 0;
    while (G.Board.count(cs.board) === 0 && cs.queue.length === 0 && guard++ < 100) {
      if (cs.wave < cs.waves.length) { startWave(cs, cs.wave + 1); if (cs.status !== 'playing') return; continue; }
      cs.status = 'won';
      endRound(cs);
      emit(cs, 'won', {});
      return;
    }
  }

  // Removes every enemy silently, empties the queue and skips the remaining waves (boss death, debug win).
  function clearField(cs) {
    for (const e of enemies(cs)) removeEnemy(cs, e);
    cs._fieldCleared = true;
    cs.queue.length = 0;
    cs.wave = cs.waves.length;
    cs._pendingWaveStart = 0;
  }

  function updateClear(cs) {
    const r = cs._round;
    if (r && r.startCount >= STATS.clearMinB) {
      const ratio = Math.min(1, r.kills / r.startCount);
      if (ratio > cs.stats.maxClearRatio) cs.stats.maxClearRatio = ratio;
    }
  }

  // ---------- units ----------
  // Aim table: fn(cs, unit, unitDef) -> {col,row} | null. Deterministic except 'random'.
  const aims = {
    // largest row; ties: closest to the middle column, then smaller col
    front(cs) {
      let best = null;
      for (const e of enemies(cs)) {
        if (!best || e.row > best.row || (e.row === best.row && (Math.abs(e.col - 2) < Math.abs(best.col - 2)
          || (Math.abs(e.col - 2) === Math.abs(best.col - 2) && e.col < best.col)))) best = e;
      }
      return best && { col: best.col, row: best.row };
    },
    // N17: 'front' among enemies that aren't frozen; all frozen -> plain 'front'
    frontUnfrozen(cs) {
      let best = null;
      for (const e of enemies(cs)) {
        if (e.status.freeze > 0 || thawGuarded(e)) continue; // balance-3: skip the ones that can't be frozen right now
        if (!best || e.row > best.row || (e.row === best.row && (Math.abs(e.col - 2) < Math.abs(best.col - 2)
          || (Math.abs(e.col - 2) === Math.abs(best.col - 2) && e.col < best.col)))) best = e;
      }
      return best ? { col: best.col, row: best.row } : aims.front(cs);
    },
    random(cs) {
      const e = cs.rng.pick(enemies(cs));
      return e ? { col: e.col, row: e.row } : null;
    },
    // column with the most enemies, aimed at its bottom-most enemy; ties: lower bottom-most enemy, then smaller col
    denseLane(cs) {
      let best = null;
      for (let c = 0; c < G.COLS; c++) {
        let n = 0, low = -1;
        for (let r = 0; r < G.ROWS; r++) if (G.Board.get(cs.board, c, r)) { n++; low = r; }
        if (!n) continue;
        if (!best || n > best.n || (n === best.n && low > best.row)) best = { n, col: c, row: low };
      }
      return best && { col: best.col, row: best.row };
    },
    // enemy whose 3x3 neighbourhood holds the most enemies; ties: larger row, then smaller col
    cluster(cs) {
      let best = null;
      for (const e of enemies(cs)) {
        let n = 0;
        for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) if (G.Board.get(cs.board, e.col + dc, e.row + dr)) n++;
        if (!best || n > best.n || (n === best.n && (e.row > best.row || (e.row === best.row && e.col < best.col)))) {
          best = { n, col: e.col, row: e.row };
        }
      }
      return best && { col: best.col, row: best.row };
    },
  };

  // One unit fires once: aim (def.aim, default 'front'), announce unitFire{cells}, run def.fire with source 'unit'.
  // 'atk' in fire params = this unit's current atk. The announced cells are exactly the first effect's cells
  // (random areas are pre-rolled and the rng rewound, so the shot hits what was announced).
  function fireUnit(cs, u) {
    const def = G.Data.units[u.id];
    if (!def || !def.fire || cs.status !== 'playing' || exhausted(cs)) return false;
    if (!G.Board.count(cs.board)) return false;
    const aim = aims[def.aim || 'front'];
    if (!aim) throw new Error('unknown aim: ' + def.aim);
    // N17 lock: every unit except 'cluster' aimers shoots the locked enemy, with def.lockFire when it has one
    const locked = cs.lock && def.aim !== 'cluster' ? enemies(cs).find((e) => e.uid === cs.lock.uid) : null;
    const target = locked ? { col: locked.col, row: locked.row } : aim(cs, u, def);
    if (!target) return false;
    const fire = locked && def.lockFire ? def.lockFire : def.fire;
    const effs = Array.isArray(fire) ? fire : [fire];
    const ctx = { target, card: null, source: 'unit', unit: u, quietArea: true };
    const first = effs[0];
    let cells = [target];
    if (first.area && first.op !== 'chain') {
      const st = cs.rng.getState();
      cells = G.Targeting.cells(cs, first.area, target, ctx);
      cs.rng = G.RNG.fromState(st);
    }
    emit(cs, 'unitFire', { uid: u.uid, unit: u.id, target, cells, locked: !!locked });
    G.Effects.run(cs, effs, ctx);
    return true;
  }

  // +atk to every unit for this combat; temp (N17) = cs.unitTempAtk, added when units fire, reset at player turn start.
  function buffUnits(cs, atk, temp) {
    if (!cs.units.length || !atk) return;
    if (temp) cs.unitTempAtk = (cs.unitTempAtk || 0) + atk;
    else for (const u of cs.units) u.atk += atk;
    emit(cs, 'unitBuff', temp ? { uids: cs.units.map((u) => u.uid), atk, temp: true } : { uids: cs.units.map((u) => u.uid), atk });
  }

  // ---------- turn flow ----------
  function startPlayerTurn(cs) {
    if (cs.status !== 'playing') return;
    endRound(cs);
    cs.phase = 'player';
    resetBudget(cs);
    cs.turn++;
    G.Time.turnStart(cs); // time1 (E36 order): expired time immunity ends before the draw and the relics
    if (cs.turn > 1) cs.block = 0; // block from onCombatStart survives into turn 1
    if (cs.energyTurns && cs.turn > cs.energyTurns) { cs.energyPerTurn = G.ENERGY_PER_TURN; cs.energyTurns = 0; } // daily-sim: 超频 ends after turn 3
    cs.energy = cs.energyPerTurn != null ? cs.energyPerTurn : G.ENERGY_PER_TURN; // daily-rules: 超频 4
    cs.combo = 0;
    cs.turnCardsPlayed = 0; // N16 per:'cardsPlayed'
    cs.lock = null;         // N17: lock and temporary unit atk last until the next player turn
    cs.unitTempAtk = 0;
    emit(cs, 'turnStart', { turn: cs.turn, block: cs.block });
    emit(cs, 'energy', { value: cs.energy });
    const per = cs.drawPerTurn != null ? cs.drawPerTurn : G.DRAW_PER_TURN; // daily-rules: 灵感 6 / 手紧 4
    drawCards(cs, cs.turn === 1 ? Math.max(per, cs._top || cs._innate || 0) : per);
    // balance-4 "顺延": energy / draw earned outside the player phase (effects.js ops.energy / ops.draw) land now
    const co = cs.carry;
    if (co && (co.energy > 0 || co.draw > 0)) {
      cs.carry = { energy: 0, draw: 0 };
      emit(cs, 'carryOver', { energy: co.energy, draw: co.draw });
      if (co.energy > 0) { cs.energy += co.energy; emit(cs, 'energy', { value: cs.energy }); }
      if (co.draw > 0) drawCards(cs, co.draw);
    }
    const uids = new Set(enemies(cs).map((e) => e.uid));
    cs._round = { turn: cs.turn, uids, startCount: uids.size, kills: 0, added: 0 };
    fireHook(cs, 'onTurnStart');
    if (cs.status !== 'playing') return;
    traitPass(cs, 'onPlayerTurnStart');
    if (cs.status === 'playing') G.Time.runReruns(cs); // time1: the 重演 queue
    checkWaveOrWin(cs);
  }

  function enemyTurn(cs) {
    cs.phase = 'enemy';
    cs._waveStartedThisTurn = false;
    resetBudget(cs);
    emit(cs, 'enemyTurn', {});
    cs.lastAttackers = []; // balance-4: the enemies that attack the player during this enemy turn
    const B = G.Board;

    // 1. burn
    for (const e of enemies(cs)) {
      if (!e.alive || !(e.status.burn > 0)) continue;
      const amt = e.status.burn;
      emit(cs, 'burnTick', { uid: e.uid, amount: amt });
      dealDamage(cs, e, amt, { source: 'burn' });
      if (e.alive && e.status.burn > 0) setStatus(cs, e, 'burn', e.status.burn - 1); // bosses-1: a phase switch may clear it
    }
    resolveKills(cs);
    checkWaveOrWin(cs);
    if (cs.status !== 'playing') return;

    // 2. trait timing before attacks
    traitPass(cs, 'onEnemyTurnStart');
    if (cs.status !== 'playing') return;

    // 3. attacks: traits may replace them (onAttack -> true); else bottom row + ranged. Frozen enemies skip.
    for (const e of enemies(cs)) {
      if (!e.alive || e.status.freeze > 0) continue;
      if (e.halt === cs.turn && G.Balance.haltNoAttack && e.tier !== 'boss') continue; // 平衡调整第 1 轮: 停摆 = no attack either
      const handled = G.Traits.call(cs, e, 'onAttack').some(Boolean);
      resolveKills(cs);
      if (cs.status !== 'playing') return;
      if (handled || !e.alive) continue;
      if (e.row !== G.ROWS - 1 && !e.ranged) continue;
      const amount = e.status.weak > 0 ? Math.floor(e.atk * 0.75) : e.atk;
      if (amount <= 0) continue;
      attackPlayer(cs, e, amount, { kind: 'attack' });
      if (cs.status !== 'playing') return;
    }
    G.Time.unusedDelays(cs); // time1 延后 (E35): a frozen boss never reached its move: the delay is refunded

    // 4. move, bottom rows first. Traits: move() -> true takes over; modifyMove(steps) -> steps.
    for (let r = G.ROWS - 2; r >= 0; r--) {
      for (let c = 0; c < G.COLS; c++) {
        const e = B.get(cs.board, c, r);
        if (!e || e.status.freeze > 0 || e.halt === cs.turn) continue; // time1: 停摆
        if (G.Traits.call(cs, e, 'move').some(Boolean)) continue;
        const steps = G.Traits.reduce(cs, e, 'modifyMove', e.speed);
        let nr = r;
        for (let s = 0; s < steps; s++) {
          if (nr + 1 >= G.ROWS || B.get(cs.board, c, nr + 1)) break;
          nr++;
        }
        if (nr === r) continue;
        moveEnemy(cs, e, c, nr);
        emit(cs, 'move', { uid: e.uid, from: { col: c, row: r }, to: { col: c, row: nr } });
      }
    }

    // 5. status decay (balance-3: immunities from the last thaw end first; a freeze that runs out now starts one)
    updateThawGuards(cs);
    for (const e of enemies(cs)) {
      if (e.status.freeze > 0) {
        setStatus(cs, e, 'freeze', e.status.freeze - 1);
        if (e.status.freeze === 0 && G.Balance && G.Balance.thawGuard) {
          e.thawGuard = cs.turn + 1;
          emit(cs, 'thawGuard', { uid: e.uid, col: e.col, row: e.row, on: true, until: e.thawGuard });
        }
      }
      if (e.status.weak > 0) setStatus(cs, e, 'weak', e.status.weak - 1);
    }
    G.Time.thawSweep(cs); // time1 封雷: what thawed lets its stored lightning out

    // 6. refill top row (an empty board + empty queue releases the next wave first)
    checkWaveOrWin(cs);
    if (cs.status !== 'playing') return;
    refill(cs);

    // 7. wave timer
    if (!cs._waveStartedThisTurn && cs.wave < cs.waves.length && cs.waveTimer > 0) {
      cs.waveTimer--;
      if (cs.waveTimer <= 0) startWave(cs, cs.wave + 1);
    }
    cs._waveStartedThisTurn = false;

    // 7b. entry shields of the round that ends now expire (before auras / swarm shields are set again)
    expireEntryShields(cs);

    // 8. trait timing at the end of the enemy turn, then the very last step (swarmShield)
    traitPass(cs, 'onEnemyTurnEnd');
    if (cs.status !== 'playing') return;
    traitPass(cs, 'onEnemyTurnFinal');
    checkWaveOrWin(cs);
  }

  // ---------- public API ----------
  function start(run, encounter, opts_noRetry) {
    encounter = encounter || { id: 'empty', waves: [] };
    const seed = ((run.rngState != null ? run.rngState : run.seed || 1) ^ 0x2545f491) >>> 0;
    const cs = {
      run,
      rng: G.RNG.create(seed),
      events: G.Events.create(),
      board: G.Board.create(),
      encounter: encounter.id,
      queue: [],
      wave: 0,
      waves: (encounter.waves || []).map((w) => Object.assign({}, w, { enemies: (w.enemies || []).slice(), timer: w.timer || 0 })),
      waveTimer: 0,
      hand: [], draw: [], discard: [], exhaust: [],
      energy: 0, block: 0, hp: run.hp, maxHp: run.maxHp,
      powers: {}, units: [],
      relics: (run.relics || []).slice(),
      relicState: JSON.parse(JSON.stringify(run.relicState || {})),
      evo: {}, // ns1a 演化弹头: card id -> shared level this battle (rebuilt by the journal replay, never saved)
      turn: 0, combo: 0, turnCardsPlayed: 0, lock: null, unitTempAtk: 0, lastAttackers: [], carry: { energy: 0, draw: 0 }, wells: [], prisms: [],
      phase: 'player',
      status: 'playing',
      scale: encounter.scale || { hp: 1, atk: 1 },
      bossTune: encounter.boss && encounter.bossTune ? Object.assign({ id: encounter.boss }, encounter.bossTune) : null, // bosses-1
      stats: {
        kills: 0, killsAll: 0, cardsPlayed: 0, attackCardsPlayed: 0, attackCards: 0, energySpent: 0, killsByCard: [],
        maxClearRatio: 0, rounds: [], damage: 0, cardLog: [],
      },
      _uid: 0, _killQueue: [], _resolving: false, _hookDepth: 0, _round: null, _pendingWaveStart: 0,
    };
    // daily-rules (docs/design/daily.md §3.2): energy / draw per turn, the rule hooks (hooks.js), 减费 on every card
    // instance (makeCard). A normal run: the G constants, no daily hooks, no costCut.
    const dm = run.daily && G.Daily ? G.Daily.mods(run) : null;
    cs.energyPerTurn = G.ENERGY_PER_TURN + ((dm && dm.energy) || 0);
    // daily-sim (docs/design/daily.md §4.1 实作调整): 超频's +energy lasts the first energyTurns turns of the fight only
    if (dm && dm.energy && dm.energyTurns) cs.energyTurns = dm.energyTurns;
    cs.drawPerTurn = G.DRAW_PER_TURN + ((dm && dm.draw) || 0);
    if (dm) {
      cs.daily = dm.hooks.slice();
      if (dm.costCut) cs.costCut = dm.costCut;
    }
    resetBudget(cs);
    begin(cs, run);
    // playtest-1 S3: the run's own pending combat is journaled (see journal below); a saved journal is replayed now.
    const p = run.pending;
    if (p && p.kind === 'combat' && p.payload && p.payload.encounter === encounter && encounter.waves) {
      // acceptance-m4 M1: a journal written under other combat rules (an older build) would replay into a different
      // fight - drop it and restart this fight from node entry instead.
      if (p.payload.rv !== RULES_VERSION) { p.payload.log = []; p.payload.check = null; p.payload.rv = RULES_VERSION; }
      // fixes2 #3: the run's first fight deals the starter school card into the opening hand (starterOnTop). A journal of
      // this build carries payload.f1; a first-fight journal without it was dealt without the rule (an older build of the
      // same RULES_VERSION): restart that fight from node entry. Every other fight's journal replays as before.
      if (!p.payload.f1) {
        if (starterOnTop(run) && p.payload.log && p.payload.log.length) { p.payload.log = []; p.payload.check = null; }
        p.payload.f1 = 1;
      }
      const log = p.payload.log || (p.payload.log = []);
      if (log.length) {
        replay(cs, log, p.payload.check);
        // a replay that went off track never ends the run: restart the fight from node entry (no log)
        if (cs.resumed.mismatch && !opts_noRetry) {
          p.payload.log = []; p.payload.check = null;
          const fresh = start(run, encounter, true);
          fresh.resumed = { actions: 0, mismatch: true, restarted: true, intents: [] };
          return fresh;
        }
      }
      cs._journal = { run, payload: p.payload, log: p.payload.log };
      if (cs.status === 'lost') persist(cs);
    }
    return cs;
  }

  // Everything start() does before the first player action.
  function begin(cs, run) {
    for (const id of cs.relics) {
      const def = G.Data.relics[id];
      if (def && def.counter != null && cs.relicState[id] === undefined) cs.relicState[id] = def.counter;
    }
    const cards = (run.deck || []).map((c) => makeCard(cs, c.id, c.upgraded));
    // innate cards go on top (in shuffled order); turn 1 draws at least that many (decisions.md S3)
    const shuffled = cs.rng.shuffle(cards);
    const innate = shuffled.filter((c) => G.Cards.resolve(c).innate);
    // fixes2 #3: in the run's first fight the starter school card goes right under the innate cards (the first copy in
    // shuffled order), so it is always in the opening hand: turn 1 draws at least innate + 1. Same shuffle, same rng.
    const sid = starterOnTop(run);
    const first = sid ? shuffled.find((c) => c.id === sid && !innate.includes(c)) : null;
    const top = first ? innate.concat([first]) : innate;
    cs.draw = top.concat(shuffled.filter((c) => !top.includes(c)));
    cs._innate = innate.length;
    cs._top = top.length;
    emit(cs, 'combatStart', { encounter: cs.encounter, waves: cs.waves.length });
    fireHook(cs, 'onCombatStart');
    if (cs.status !== 'playing') return;
    if (cs.waves.length) startWave(cs, 1);
    if (cs.status !== 'playing') return;
    refill(cs);
    fireHook(cs, 'onCombatReady');
    if (cs.status !== 'playing') return;
    traitPass(cs, 'onCombatReady');
    checkWaveOrWin(cs);
    startPlayerTurn(cs);
  }

  // fixes2 #3 (首战必有流派牌): the run's first fight, normal or daily: act 1 and no fight finished yet (run.fights /
  // run.turns are written only by finishCombat; endless runs never). Returns the starter card id of run.starterSchool
  // (G.Balance.starterPool) when the deck holds it, else null. Reads the run as it is at node entry, which does not
  // change until finishCombat, so a journal replay deals the same. G.Balance.firstFightStarter = false switches it off.
  function starterOnTop(run) {
    if (!run || !G.Balance.firstFightStarter || !run.starterSchool || (run.act || 1) !== 1 || run.endless) return null;
    if ((Array.isArray(run.fights) && run.fights.length) || (run.turns || 0) > 0) return null;
    const pool = G.Balance.starterPool || [];
    for (const c of run.deck || []) {
      const d = G.Data.cards[c.id];
      if (d && pool.indexOf(c.id) >= 0 && d.school === run.starterSchool) return c.id;
    }
    return null;
  }

  // ---------- journal: mid-combat reload (playtest-1 S3) ----------
  // Bump RULES_VERSION whenever a change can make the same (run, encounter, log) play out differently (cards, enemies,
  // relics, combat rules): saved journals from other versions are dropped and the fight restarts (acceptance-m4 M1).
  const RULES_VERSION = 'ns1'; // ns1: new-skills (time1 + balance rounds 1/1b) merged with the daily challenge (daily1); journals from daily1 / time1 restart their fight (daily ones too); time1: new-skills v2.1 part 1 (docs/design/new-skills.md: 时间 school, 重演, 引信, 热量, 滑行, 殉爆, 斥力, 反射, 8 reactions); daily1: daily challenge rule effects (docs/design/daily.md §3.2: cs.energyPerTurn / drawPerTurn, costCut, daily rule hooks, boss patternAtk); normal fights play as in bal2b; bal2b: balance-2 round 2 (docs/advisor/2026-12-07-balance2-round2.md) - gravity defence (引力屏障 4/6, 撞击装甲 cap 3), 溢流 carry + victim max hp (G.Balance.overflow.killShare 1); bal2: school balance round 2 (docs/design/balance-2.md) - laser L-b (蓄能 7 格挡, 镜面护盾 10/13, 虹光炮 28), endless 攻城巨像 stagger 10%, 溢流 1 cost (upgraded 0) + innate; ovf1-g: 溢流 stacks (ovf1, docs/design/overflow-stack.md) merged with boss1-g; ovf1: 溢流 stacks multiply every carry, on top of boss1-r; boss1-g: endless 攻城巨像 without armour (bossTune.endless.dropTraits) and its endless constant (docs/decisions.md 2026-12-07 引力无尽回落); boss1-r: endless growth back to the live hp 1.15 / atk 1.08 with recalibrated per-boss constants (docs/decisions.md 2026-12-07); boss1-n: bosses (boss1-e) merged with ns1a (ns1a-e1: 5 novel cards); boss1-e: bosses-1 merged with endless-1 (endless pool from G.Bosses), advisor package F; boss1: boss pool for acts 1-2 with per-act tuning, 霓虹君王 (act 3), 攻城巨像; end1: endless boss chain; m5c: harvest stacks, lightning
  // A combat started from the run's own pending combat (G.Combat.start(run, run.pending.payload.encounter)) appends every
  // accepted action to run.pending.payload.log and saves the run right away:
  //   ['p', handIndex] / ['p', handIndex, col, row]   playCard        ['e'] endTurn        ['w'] debugWin
  // The combat is a pure function of (run at node entry, encounter, log): run.hp / deck / relics / rngState don't change
  // until finishCombat, and all combat randomness comes from cs.rng seeded by run.rngState. So starting the same pending
  // combat again (after a reload) replays the log and lands on exactly the state before the reload - same hp, same hand,
  // same draw order, same rng. Nothing can be gained by reloading. A lost combat clears the save at once (like
  // finishCombat does on a loss), so there is no save to go back to. Clones never journal.
  // payload.check = [turn, hp, energy, hand, enemies, rng] after the last action; a replay that disagrees sets
  // cs.resumed.mismatch (should never happen; kept as a tripwire).
  function checkOf(cs) {
    return [cs.turn, cs.hp, cs.energy, cs.hand.length, G.Board.count(cs.board), cs.rng.getState()];
  }
  function journal(cs, entry) {
    const j = cs._journal;
    if (!j) return;
    j.log.push(entry);
    persist(cs);
  }
  function persist(cs) {
    const j = cs._journal;
    if (!j || !j.run.pending || j.run.pending.payload !== j.payload) return; // combat already finished
    j.payload.check = checkOf(cs);
    if (cs.status === 'lost' && j.run.daily) {
      // daily-1: only the daily slot; a daily run never reaches meta. Settled by G.DailyStore (when it is there).
      G.Save.clear(j.run);
      if (G.DailyStore && G.DailyStore.settle) { try { G.DailyStore.settle(j.run, 'lost', cs); } catch (e) { /* the record must never break combat */ } }
    } else if (cs.status === 'lost') {
      G.Save.clear(j.run);
      // acceptance-m4 S6: settle the run's meta progress now, not only when the results screen shows up 2 s later
      // (the app may be closed during the defeat animation). finishRun dedupes, so the results screen call is safe.
      // runlog: cs goes along so the battle report has the killing hit and this last fight (finishCombat has not run yet)
      if (G.Meta && G.Meta.finishRun) { try { G.Meta.finishRun(j.run, 'lost', cs); } catch (e) { /* meta must never break combat */ } }
    } else G.Save.save(j.run);
  }
  function replay(cs, log, check) {
    let bad = false;
    for (const a of log) {
      if (cs.status !== 'playing') { bad = true; break; }
      if (a[0] === 'p') {
        const res = playCard(cs, a[1], a.length > 2 ? { col: a[2], row: a[3] } : null);
        if (!res.ok) bad = true;
      } else if (a[0] === 'e') endTurn(cs);
      else if (a[0] === 'w') debugWin(cs);
      else bad = true;
    }
    // the replay's events are dropped: the renderer builds its model from cs (G.FX.reset withEnemies). The latest boss
    // intents are kept in cs.resumed.intents so the screen can show them again.
    const evs = cs.events.drain();
    const last = {};
    for (const ev of evs) if (ev.type === 'intent') last[ev.uid] = ev;
    const alive = new Set(enemies(cs).map((e) => e.uid));
    cs.events = G.Events.create();
    if (check && JSON.stringify(check) !== JSON.stringify(checkOf(cs))) bad = true;
    cs.resumed = { actions: log.length, mismatch: bad, intents: Object.keys(last).map((k) => last[k]).filter((ev) => alive.has(ev.uid)) };
  }

  function validTargets(cs, handIndex) {
    const inst = cs.hand[handIndex];
    if (!inst) return [];
    return G.Targeting.validTargets(cs, G.Cards.resolve(inst));
  }

  function playCard(cs, handIndex, target) {
    if (cs.status !== 'playing' || cs.phase !== 'player') return { ok: false, reason: 'status' };
    const inst = cs.hand[handIndex];
    if (!inst) return { ok: false, reason: 'target' };
    const card = G.Cards.resolve(inst);
    if (!G.Time.canPlay(cs, card)) return { ok: false, reason: 'status' }; // unplayable, or playableIf not met (E13)
    if (cs.energy < (card.cost || 0)) return { ok: false, reason: 'energy' };
    if ((cs.turnCardsPlayed || 0) >= LIMITS.cardsPerTurn) return { ok: false, reason: 'limit' }; // Q7: infinite-loop guard
    let tgt = null;
    if (card.target && card.target !== 'none') {
      if (!target) return { ok: false, reason: 'target' };
      const ok = G.Targeting.validTargets(cs, card).some((c) => c.col === target.col && c.row === target.row);
      if (!ok) return { ok: false, reason: 'target' };
      tgt = { col: target.col, row: target.row };
    }
    resetBudget(cs);
    const toExhaust = !!(card.exhaust || card.type === 'power');
    cs.energy -= card.cost || 0;
    cs.stats.energySpent += card.cost || 0;
    cs.hand.splice(handIndex, 1);
    const killsBefore = cs.stats.kills;
    emit(cs, 'cardPlayed', { card: { id: inst.id, upgraded: inst.upgraded }, uid: inst.uid, target: tgt, cost: card.cost || 0, exhaust: toExhaust });
    emit(cs, 'energy', { value: cs.energy });
    cs.stats.cardsPlayed++;
    if (card.type === 'attack') { cs.stats.attackCardsPlayed++; cs.stats.attackCards++; }
    card.uid = inst.uid;
    G.Time.beforePlay(cs, card, tgt, inst);
    G.Effects.run(cs, card.effects, { target: tgt, card, source: 'card' });
    if (cs.status !== 'lost') G.Time.afterEffects(cs, card, tgt);
    if (card.evolve) evolveCards(cs, inst, card);
    if (toExhaust) cs.exhaust.push(inst);
    else cs.discard.push(inst);
    if (cs.status !== 'lost') fireHook(cs, 'onCardPlayed', card, tgt);
    if (cs.status !== 'lost') G.Time.afterHooks(cs, card, tgt);
    cs.turnCardsPlayed = (cs.turnCardsPlayed || 0) + 1;
    const kills = cs.stats.kills - killsBefore;
    if (card.type === 'attack') cs.stats.killsByCard.push(kills);
    cs.stats.cardLog.push({ id: inst.id, upgraded: inst.upgraded, type: card.type, school: card.school, kills, turn: cs.turn });
    checkWaveOrWin(cs);
    journal(cs, tgt ? ['p', handIndex, tgt.col, tgt.row] : ['p', handIndex]);
    return { ok: true };
  }

  // ns1a 演化弹头: playing an evolve card raises the battle's shared level of that id (max = its level count); every
  // instance of the id (hand, draw, discard, exhaust, the played one) takes the new level. Replays never get here.
  function evolveCards(cs, inst, card) {
    const id = inst.id;
    const lvl = Math.min(card.maxLevel || card.evolve.length, (cs.evo[id] || inst.evo || 1) + 1);
    cs.evo[id] = lvl;
    const uids = [];
    for (const pile of [cs.hand, cs.draw, cs.discard, cs.exhaust, [inst]]) {
      for (const c of pile) if (c.id === id && c.evo !== lvl) { c.evo = lvl; uids.push(c.uid); }
    }
    emit(cs, 'evolve', { id, level: lvl, uids });
  }

  function endTurn(cs) {
    if (cs.status !== 'playing' || cs.phase !== 'player') return;
    runEndTurn(cs);
    journal(cs, ['e']);
  }
  function runEndTurn(cs) {
    resetBudget(cs);
    cs.phase = 'enemy';
    fireHook(cs, 'onTurnEnd');
    if (cs.status !== 'playing') return;
    // m5a gravity: wells pull, then collapse when their turns run out (before units fire into the cluster)
    G.Gravity.tickWells(cs);
    resolveKills(cs);
    if (cs.status !== 'playing') return;
    G.Time.turnEnd(cs); // time1: retained cards grow, fuses tick
    resolveKills(cs);
    if (cs.status !== 'playing') return;
    for (const u of cs.units.slice()) {
      fireUnit(cs, u);
      if (cs.status !== 'playing') return;
    }
    checkWaveOrWin(cs);
    if (cs.status !== 'playing') return;
    G.Laser.tickPrisms(cs); // m5b: prisms last through this turn's end (turn-end beams, laser turrets), then tick
    const keep = [];
    let n = 0;
    for (const c of cs.hand) {
      if (G.Cards.resolve(c).retain) keep.push(c);
      else { cs.discard.push(c); n++; }
    }
    cs.hand = keep;
    emit(cs, 'discard', { n });
    enemyTurn(cs);
    if (cs.status !== 'playing') return;
    startPlayerTurn(cs);
  }

  // Debug helper (for window.__debug.winCombat): silently clears the field, then wins.
  function debugWin(cs) {
    if (cs.status !== 'playing') return;
    clearField(cs);
    checkWaveOrWin(cs);
    journal(cs, ['w']);
  }

  // Independent copy of a combat for look-ahead (simulator / AI). Contract (decisions 12-05, simulator request):
  //  - cs.run is shared (the engine only reads it during a combat); everything else is deep-copied,
  //  - the rng continues from the same state; the event bus is a new, empty one,
  //  - objects referenced from several places (an enemy in board.grid and in the kill queue...) stay shared in the copy,
  //  - Sets / Maps are copied; functions are shared.
  function clone(cs) {
    const seen = new Map();
    const tag = (x) => Object.prototype.toString.call(x);
    function copy(x) {
      if (x === null || typeof x !== 'object') return x;
      if (seen.has(x)) return seen.get(x);
      let out;
      const t = tag(x);
      if (t === '[object Array]') {
        out = new Array(x.length); seen.set(x, out);
        for (let i = 0; i < x.length; i++) out[i] = copy(x[i]);
      } else if (t === '[object Set]') {
        out = new Set(); seen.set(x, out);
        for (const v of x) out.add(copy(v));
      } else if (t === '[object Map]') {
        out = new Map(); seen.set(x, out);
        for (const [k, v] of x) out.set(copy(k), copy(v));
      } else {
        out = {}; seen.set(x, out);
        for (const k of Object.keys(x)) out[k] = copy(x[k]);
      }
      return out;
    }
    const out = {};
    for (const k of Object.keys(cs)) {
      if (k === 'run') out.run = cs.run;
      else if (k === 'rng') out.rng = G.RNG.fromState(cs.rng.getState());
      else if (k === 'events') out.events = G.Events.create();
      else if (k === '_journal') out._journal = null; // look-ahead copies never write the save
      else out[k] = copy(cs[k]);
    }
    return out;
  }

  G.Combat = {
    LIMITS, STATS, STATUS_KEYS, RULES_VERSION, clone,
    start, playCard, endTurn, validTargets, enemies, dealDamage,
    // helpers used by effects / hooks / traits / tests
    emit, info, spawn, scaled, moveEnemy, moveEnemies, applyStatus, thawGuarded, addStatus, removeEnemy, healEnemy, shieldEnemy, intent, clearField, resolveKills, drawCards, damagePlayer, noteDeath,
    attackPlayer, checkLost, checkWaveOrWin, makeCard, nextUid, debugWin, fireUnit, buffUnits, killEnemy, deploy, startWave,
    registerAim(name, fn) { aims[name] = fn; },
    hasAim(name) { return !!aims[name]; },
    aim(name) { return aims[name] || null; },
  };
})();
