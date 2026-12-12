// new-skills v2.1 engine, part 1 (docs/design/new-skills.md §9, rulings in docs/design/new-skills-rulings.md).
// Everything here is rules only: state lives on cs, randomness is cs.rng, enemies move through G.Combat.moveEnemy(s).
//   时间: rewind (E1) / halt (E2) / advance (E3) / rerun queue (E4) / replayLast (E5) / fuse (E6) / doom clock (E7) /
//         boss delay (E35) / time guard (E36)
//   others: held (E8), heat (E10), slide (E11), scrapUnit (E13), repel (E14), launch (E15), rotate (E16), sealed (E20),
//           areas frontRow / rowsBetween / hspan / mostStatus (E9, E28), planMoves (E32), canPlay (E13).
// New cs fields: reruns, lastPlayed, playSeq, fuses, clock, turnRewound, heatCap, scrapped, forged, recycle, kept,
//   hpMark, blockedNow, blockedLast, powers.heat. New enemy fields: timeGuard, halt, delays, delayed, sealed.
// Loaded after combat.js; the engine calls in through G.Time (combat.js / hooks.js / effects.js, one line each).
(function () {
  const B = G.Board;
  const LIM = { reruns: 6, fuses: 6, fuseMax: 20, delays: 3, heat: 99, sealed: 20, sealedPerTurn: 4, slideBumps: 2 };
  // E4 v2.1 whitelist: the only ops a 重演 / 回放 runs again. Anything else (and any op added later) is dropped.
  const RERUN_OPS = ['damage', 'chain', 'status', 'detonate', 'convert', 'beam', 'push', 'pull', 'rewind', 'halt', 'advance',
    'slide', 'repel', 'launch', 'rotate', 'fuse'];
  // onRewind(ctx, e, moved, passed, info), onRewindFail(ctx, e, info), onBossDelay(ctx, e), onVent(ctx, heat),
  // onCardRewind(ctx, e, rows, info) (平衡调整第 1 轮: every enemy a card's 倒带 reaches, before it moves),
  // onSlideHit(ctx, mover, blocker, info), modifySlide(ctx, info, dmg), onUnitScrapped(ctx, unit), onKnock(ctx, info),
  // onRepelHit(ctx, mover, blocker), onBlocked(ctx, enemy, blocked)
  G.Hooks.NAMES.push('onRewind', 'onRewindFail', 'onCardRewind', 'onBossDelay', 'onVent', 'onSlideHit', 'modifySlide', 'onUnitScrapped',
    'onKnock', 'onRepelHit', 'onBlocked');

  const emit = (cs, type, data) => G.Combat.emit(cs, type, data);
  const num = (cs, eff, key, ctx, dflt) => G.Effects.num(cs, eff, key, ctx, dflt);
  const reg = (op, fn) => G.Effects.register(op, fn);
  const pos = (e) => ({ col: e.col, row: e.row });
  function exhausted(cs) { return !!(cs._budget && cs._budget.exhausted); }
  function unique(list) { return list.filter((e, i, a) => a.indexOf(e) === i); }
  function enemiesAt(cs, cells) {
    const out = [];
    for (const c of cells) { const e = B.get(cs.board, c.col, c.row); if (e) out.push(e); }
    return out;
  }
  function areaEnemies(cs, eff, ctx, dflt) { return unique(enemiesAt(cs, G.Targeting.cells(cs, eff.area || dflt, ctx.target, ctx))); }
  function hitCtx(ctx) { return { source: ctx.source, card: ctx.card, owner: ctx.owner, unit: ctx.unit }; }
  function immobile(cs, e) { return G.Traits.call(cs, e, 'canPush').some((v) => v === false); }
  function sgn(x) { return x > 0 ? 1 : x < 0 ? -1 : 0; }
  function byUid(cs, uid) { return uid == null ? null : (B.enemies(cs.board).find((e) => e.uid === uid) || null); }
  function nearest(cs, at) {
    let best = null, bestD = Infinity;
    for (const e of B.enemies(cs.board)) { // bottom row first: ties go toward the player, then left
      const d = (e.col - at.col) * (e.col - at.col) + (e.row - at.row) * (e.row - at.row);
      if (d < bestD) { bestD = d; best = e; }
    }
    return best;
  }
  function hasRelic(cs, id) { return cs.relics.indexOf(id) >= 0; }

  // ---------- 时间免疫 (E36) ----------
  // e.timeGuard = the last turn it is immune in (set to turn + 1 by a rewind / halt / delay that landed).
  function guardOn() { return !(G.Balance && G.Balance.timeGuard === false); }
  function immune(cs, e) { return guardOn() && e.timeGuard != null && cs.turn <= e.timeGuard; }
  function guard(cs, e) {
    if (!guardOn()) return;
    e.timeGuard = cs.turn + 1;
    emit(cs, 'timeGuard', { uid: e.uid, on: true, until: e.timeGuard });
  }
  function clearGuards(cs) {
    for (const e of B.enemies(cs.board)) {
      if (e.timeGuard != null && e.timeGuard < cs.turn) { e.timeGuard = undefined; emit(cs, 'timeGuard', { uid: e.uid, on: false }); }
    }
  }

  // ---------- turn glue (called from combat.js) ----------
  // startPlayerTurn, right after cs.turn++ (before the draw and the onTurnStart hooks)
  function turnStart(cs) {
    if (!cs.reruns) cs.reruns = [];
    if (!cs.fuses) cs.fuses = [];
    clearGuards(cs);
    cs.turnRewound = 0;
    cs.lastPlayed = null;
    cs.blockedLast = cs.blockedNow || 0; // 光栅反击: what the block absorbed during the enemy turn that just ended
    cs.blockedNow = 0;
  }
  // runEndTurn, after the well tick: retained cards grow (E8), fuses tick (E6), hp mark for 护目镜
  function turnEnd(cs) {
    let kept = 0;
    for (const c of cs.hand) {
      const d = G.Cards.resolve(c);
      if (!d.retain) continue;
      kept++;
      if (d.heldMax) {
        const h = Math.min(d.heldMax, (c.held || 0) + 1);
        if (h !== (c.held || 0)) { c.held = h; emit(cs, 'held', { uid: c.uid, held: h }); }
      }
    }
    cs.kept = kept;
    tickFuses(cs);
    cs.hpMark = cs.hp;
  }
  // moveEnemy: whatever is tied to an enemy follows it
  function follow(cs, e) {
    if (cs.fuses) for (const f of cs.fuses) if (f.on === e.uid) { f.col = e.col; f.row = e.row; }
    if (cs.reruns) for (const r of cs.reruns) if (r.uid === e.uid) { r.col = e.col; r.row = e.row; }
    const l = cs.lastPlayed;
    if (l && l.uid === e.uid) { l.col = e.col; l.row = e.row; }
  }

  // ---------- 重演 (E4) / 回放 (E5) ----------
  function rerunOps(effects) { return (effects || []).filter((x) => RERUN_OPS.indexOf(x.op) >= 0); } // a new array, same effect objects
  // "费用 ≥3" is the card's base (unupgraded, uncut) cost: 虹光炮+ / 黑洞+ (2 cost) and a daily 减费 copy still never
  // qualify (§3.4: 黑洞、虹光炮、绝对零度都进不来)
  function baseCost(card) {
    const d = card.id != null && G.Data.cards[card.id];
    return (d && typeof d.cost === 'number' ? d.cost : card.cost) || 0;
  }
  function eligible(card) { return !!card && !(card.type === 'power' || card.exhaust || baseCost(card) >= 3 || card.noRerun); }
  function entry(cs, card, tgt) {
    const r = { id: card.id, effects: rerunOps(card.effects), kind: card.target || 'none', col: tgt ? tgt.col : null, row: tgt ? tgt.row : null };
    if (r.kind === 'cell' && tgt) {
      const at = B.get(cs.board, tgt.col, tgt.row);
      const uid = card.tgtUid != null ? card.tgtUid : (at ? at.uid : null);
      if (uid != null) {
        r.uid = uid;
        const e = byUid(cs, uid);
        if (e) { r.col = e.col; r.row = e.row; } // the card may have moved its own target
      }
    }
    return r;
  }
  // from: 'card' | 'relic' | 'power' (events / debugging only). false = refused (not eligible, this play already has its
  // 重演, or the queue is full).
  function queueRerun(cs, card, tgt, from) {
    if (!eligible(card)) return false;
    if (!cs.reruns) cs.reruns = [];
    const seq = card.seq != null ? card.seq : (cs.playSeq || 0);
    if (cs.reruns.some((r) => r.seq === seq)) return false;
    if (cs.reruns.length >= LIM.reruns) { emit(cs, 'rerunFull', { id: card.id }); return false; }
    const r = entry(cs, card, tgt);
    r.seq = seq;
    r.from = from || 'card';
    cs.reruns.push(r);
    emit(cs, 'rerunQueued', { id: card.id, seq, from: r.from, n: cs.reruns.length });
    return true;
  }
  // Where a stored play lands now. cell: its enemy (uid) wherever it stands, else the enemy nearest to the cell it
  // died on; row / lane: the same row / column while an enemy is in it, else the nearest enemy's.
  function retarget(cs, r) {
    if (r.kind === 'none' || r.col == null) return null;
    const at = { col: r.col, row: r.row };
    const es = B.enemies(cs.board);
    if (r.kind === 'cell') {
      const e = byUid(cs, r.uid) || nearest(cs, at);
      return e ? pos(e) : null;
    }
    if (r.kind === 'row' && es.some((e) => e.row === r.row)) return at;
    if (r.kind === 'lane' && es.some((e) => e.col === r.col)) return at;
    const n = nearest(cs, at);
    return n ? pos(n) : null;
  }
  function replayCtx(r, t, owner) { return { target: t, card: { id: r.id, target: r.kind }, source: 'trigger', owner }; }
  // startPlayerTurn, after traitPass(onPlayerTurnStart): every queued 重演 resolves once
  function runReruns(cs) {
    const q = cs.reruns || [];
    if (!q.length) return;
    cs.reruns = [];
    for (const r of q) {
      if (cs.status !== 'playing') return;
      const t = retarget(cs, r);
      if (r.kind !== 'none' && !t) continue;
      emit(cs, 'rerun', { id: r.id, seq: r.seq, kind: r.kind, target: t });
      G.Effects.run(cs, r.effects, replayCtx(r, t, 'rerun'));
      G.Combat.resolveKills(cs);
    }
  }
  // dealDamage: damage a 重演 deals = +100% against a boss (平衡调整第 1 轮: was +50%), +50% with 时之心 (added: x2.5)
  function rerunBonus(cs, e, dmg) {
    const m = 1 + (e.tier === 'boss' ? 1 : 0) + (hasRelic(cs, 'heart_of_time') ? 1 : 0);
    return m === 1 ? dmg : Math.floor(dmg * m + 1e-9);
  }
  reg('replayLast', (cs) => {
    const r = cs.lastPlayed;
    if (!r) return;
    const t = retarget(cs, r);
    if (r.kind !== 'none' && !t) return;
    emit(cs, 'replay', { id: r.id, kind: r.kind, target: t });
    G.Effects.run(cs, r.effects, replayCtx(r, t, 'replay'));
  });

  // playCard glue: before the effects / after the effects (before onCardPlayed) / after the onCardPlayed hooks
  function beforePlay(cs, card, tgt, inst) {
    cs.playSeq = (cs.playSeq || 0) + 1;
    card.seq = cs.playSeq;
    if (tgt && card.target === 'cell') { const e = B.get(cs.board, tgt.col, tgt.row); if (e) card.tgtUid = e.uid; }
    if (inst && inst.held) { card.held = inst.held; inst.held = 0; } // E8: the play reads it, the instance starts over
  }
  function afterEffects(cs, card, tgt) {
    if (card.rerun) queueRerun(cs, card, tgt, 'card');
    if (card.playableIf === 'lastPlayed') return; // 回放 itself neither becomes nor clears "the last card"
    cs.lastPlayed = eligible(card) ? entry(cs, card, tgt) : null; // L1: an ineligible card greys 回放 out
  }
  // 时光胶囊 goes last (after 旧胶片 / 永恒回廊 in the hooks) and only pays a stack for a 重演 that was really queued
  function afterHooks(cs, card, tgt) {
    if (!(cs.powers.time_capsule > 0) || !queueRerun(cs, card, tgt, 'power')) return;
    cs.powers.time_capsule -= 1;
    if (cs.powers.time_capsule <= 0) delete cs.powers.time_capsule;
    emit(cs, 'power', { power: 'time_capsule', stacks: cs.powers.time_capsule || 0 });
  }
  // E13: one answer for playCard, the hand UI and the bot
  function canPlay(cs, card) {
    if (!card || card.unplayable) return false;
    if (card.playableIf === 'units') return cs.units.length > 0;
    if (card.playableIf === 'lastPlayed') return !!cs.lastPlayed;
    return true;
  }

  // ---------- 倒带 (E1) / 延后 (E35) ----------
  // rewind{area, rows=1}: top-most first; each enemy goes to the farthest empty cell within `rows` behind it (never
  // row 0), over the enemies in between. info.card = a card resolution (a play, a 重演, a 回放 - they carry ctx.card);
  // relics and powers (怀表, 钟摆, 风暴之眼's extra pass) run without one: 时间尽头 stays quiet.
  reg('rewind', (cs, eff, ctx) => {
    const rows = num(cs, eff, 'rows', ctx, 1);
    const es = areaEnemies(cs, eff, ctx).sort((a, b) => a.row - b.row);
    const vars = ctx.vars || (ctx.vars = {});
    const info = { source: ctx.source, owner: ctx.owner || null, card: !!ctx.card, vars };
    const fail = (e) => {
      emit(cs, 'rewindFail', { uid: e.uid, col: e.col, row: e.row });
      G.Hooks.fire(cs, 'onRewindFail', e, info);
    };
    for (const e of es) {
      if (!e.alive || exhausted(cs)) continue;
      // 平衡调整第 1 轮: a card resolution (a play, a 重演, a 回放) tells the powers the rows on the card for every enemy it
      // reaches - moved or not, immune or not, bosses too (时间撕裂 deals its damage for those rows)
      if (ctx.card) { G.Hooks.fire(cs, 'onCardRewind', e, rows, info); if (!e.alive) continue; }
      if (e.tier === 'boss') {
        // ruling 1: source first, then the count, then the immunity
        if (ctx.source !== 'card') continue;
        if ((e.delays || 0) >= LIM.delays) { fail(e); continue; }
        if (immune(cs, e)) { emit(cs, 'timeImmune', { uid: e.uid, col: e.col, row: e.row }); continue; }
        e.delays = (e.delays || 0) + 1;
        e.delayed = cs.turn;
        guard(cs, e);
        cs.turnRewound = (cs.turnRewound || 0) + 1; // L5: a delay counts 1 cell for 时差斩 / 末日时钟 only
        emit(cs, 'bossDelay', { uid: e.uid, col: e.col, row: e.row, delays: e.delays });
        G.Hooks.fire(cs, 'onBossDelay', e);
        continue;
      }
      if (immune(cs, e)) { emit(cs, 'timeImmune', { uid: e.uid, col: e.col, row: e.row }); continue; }
      if (immobile(cs, e)) { fail(e); continue; }
      let to = -1;
      for (let r = Math.max(1, e.row - rows); r < e.row; r++) if (!B.get(cs.board, e.col, r)) { to = r; break; }
      if (to < 0) { fail(e); continue; }
      const from = pos(e);
      const passed = [];
      for (let r = from.row - 1; r > to; r--) { const o = B.get(cs.board, e.col, r); if (o) passed.push(o); }
      G.Combat.moveEnemy(cs, e, e.col, to);
      const moved = from.row - to;
      cs.turnRewound = (cs.turnRewound || 0) + moved;
      guard(cs, e);
      emit(cs, 'rewind', { uid: e.uid, from, to: pos(e), moved, passed: passed.map((o) => o.uid) });
      G.Hooks.fire(cs, 'onRewind', e, moved, passed, info);
    }
  });
  // pattern.onAttack (hooks.js): true = the delayed boss sits this move out (pointer unchanged). A phase change in the
  // same enemy phase wins: the announced step lands and the delay is refunded.
  function bossDelayed(cs, e) {
    if (e.delayed !== cs.turn) return false;
    e.delayed = undefined;
    if (e.skipTurn === cs.turn) {
      e.delays = Math.max(0, (e.delays || 0) - 1);
      emit(cs, 'bossDelayRefund', { uid: e.uid, delays: e.delays });
      return false;
    }
    e._actedTurn = cs.turn;
    emit(cs, 'bossDelayed', { uid: e.uid });
    return true;
  }
  // combat.js enemyTurn, after the attacks: a delay that never took effect (the boss was frozen that turn, so it never
  // reached its move) is refunded, like the phase-change case; the move it would have pushed back plays as usual.
  function unusedDelays(cs) {
    for (const e of B.enemies(cs.board)) {
      if (!e.alive || e.delayed !== cs.turn) continue;
      e.delayed = undefined;
      e.delays = Math.max(0, (e.delays || 0) - 1);
      emit(cs, 'bossDelayRefund', { uid: e.uid, delays: e.delays });
    }
  }

  // ---------- 停摆 (E2) / 快进 (E3) ----------
  reg('halt', (cs, eff, ctx) => {
    for (const e of areaEnemies(cs, eff, ctx)) {
      if (!e.alive) continue;
      if (e.tier === 'boss') { emit(cs, 'haltImmune', { uid: e.uid, col: e.col, row: e.row }); continue; }
      if (immune(cs, e)) { emit(cs, 'timeImmune', { uid: e.uid, col: e.col, row: e.row }); continue; }
      e.halt = cs.turn; // the move step of this turn's enemy phase skips it (combat.js enemyTurn)
      guard(cs, e);
      emit(cs, 'halt', { uid: e.uid, col: e.col, row: e.row });
    }
  });
  reg('advance', (cs, eff, ctx) => {
    const rows = num(cs, eff, 'rows', ctx, 1);
    for (const e of areaEnemies(cs, eff, ctx).sort((a, b) => b.row - a.row)) {
      if (!e.alive || immobile(cs, e)) continue;
      const from = pos(e);
      let r = e.row;
      for (let k = 0; k < rows; k++) { if (r + 1 >= G.ROWS || B.get(cs.board, e.col, r + 1)) break; r++; }
      if (r === e.row) continue;
      G.Combat.moveEnemy(cs, e, e.col, r);
      emit(cs, 'advance', { uid: e.uid, from, to: pos(e) });
    }
  });

  // ---------- 引信 (E6, E34) ----------
  // cs.fuses = [{uid, on (enemy uid), col, row, turns, amount}]: blasts the 3x3 around its host when `turns` runs out
  // (ticked at the turn end) or when the host is killed; a host removed silently takes it along (no blast).
  reg('fuse', (cs, eff, ctx) => {
    const amount = Math.floor(num(cs, eff, 'amount', ctx, 0));
    if (!(amount > 0) || exhausted(cs)) return;
    if (!cs.fuses) cs.fuses = [];
    for (const e of areaEnemies(cs, eff, ctx)) {
      if (!e.alive) continue;
      const old = cs.fuses.find((f) => f.on === e.uid);
      if (old) {
        old.amount = Math.min(LIM.fuseMax, old.amount + amount);
        emit(cs, 'fuse', { uid: old.uid, on: e.uid, col: e.col, row: e.row, turns: old.turns, amount: old.amount, refresh: true });
        continue;
      }
      if (cs.fuses.length >= LIM.fuses) { emit(cs, 'fuseFull', { uid: e.uid }); continue; }
      const f = { uid: G.Combat.nextUid(cs), on: e.uid, col: e.col, row: e.row, turns: num(cs, eff, 'turns', ctx, 2), amount: Math.min(LIM.fuseMax, amount) };
      cs.fuses.push(f);
      emit(cs, 'fuse', { uid: f.uid, on: f.on, col: f.col, row: f.row, turns: f.turns, amount: f.amount });
    }
  });
  function blast(cs, f, at) {
    const i = cs.fuses.indexOf(f);
    if (i >= 0) cs.fuses.splice(i, 1);
    const cells = G.Targeting.cells(cs, 'splash', at);
    emit(cs, 'fuseBlast', { uid: f.uid, on: f.on, col: at.col, row: at.row, cells, amount: f.amount });
    for (const e of enemiesAt(cs, cells)) {
      if (exhausted(cs)) break;
      G.Combat.dealDamage(cs, e, f.amount, { source: 'fuse' }); // not 'unit': 定时回路 never chains off a blast
    }
  }
  function tickFuses(cs) {
    if (!cs.fuses || !cs.fuses.length) return;
    for (const f of cs.fuses.slice()) {
      if (cs.status !== 'playing' || exhausted(cs)) return;
      if (cs.fuses.indexOf(f) < 0) continue;
      f.turns -= 1;
      emit(cs, 'fuseTick', { uid: f.uid, on: f.on, turns: f.turns });
      if (f.turns <= 0) { blast(cs, f, { col: f.col, row: f.row }); G.Combat.resolveKills(cs); }
    }
  }
  // resolveKills, after the dead enemy's onDeath / onKill: its fuse goes off on the death cell, its sealed charge is let out
  function onDeath(cs, e) {
    if (cs.fuses && cs.fuses.length) for (const f of cs.fuses.slice()) if (f.on === e.uid) blast(cs, f, pos(e));
    if (e.sealed > 0) releaseSealed(cs, e);
  }
  // removeEnemy (crushed, self-destruct, boss clear): the fuse and the sealed charge leave with it
  function onRemove(cs, e) {
    if (cs.fuses && cs.fuses.length) {
      for (const f of cs.fuses.slice()) if (f.on === e.uid) {
        cs.fuses.splice(cs.fuses.indexOf(f), 1);
        emit(cs, 'fuseDrop', { uid: f.uid, on: e.uid });
      }
    }
    if (e.sealed > 0) { e.sealed = 0; emit(cs, 'sealed', { uid: e.uid, amount: 0, dropped: true }); }
  }

  // ---------- 封雷 (E20) ----------
  // e.sealed = lightning damage stored in a frozen enemy (max 20); let out as a 3-hit chain from its cell when the
  // freeze ends (thaw, card, death). At most 4 releases a turn; the charge is gone either way.
  function sealIn(cs, e, amount) {
    e.sealed = Math.min(LIM.sealed, (e.sealed || 0) + amount);
    emit(cs, 'sealed', { uid: e.uid, amount: e.sealed });
  }
  function releaseSealed(cs, e) {
    const n = e.sealed || 0;
    if (!(n > 0)) return;
    e.sealed = 0;
    emit(cs, 'sealed', { uid: e.uid, amount: 0, released: n });
    const stacks = cs.powers.sealed_thunder || 0;
    if (!stacks || cs.status !== 'playing' || exhausted(cs)) return;
    const ctx = G.Hooks.makeCtx(cs, 'power', 'sealed_thunder', stacks);
    if (!ctx.perTurn(LIM.sealedPerTurn, 'release')) return;
    ctx.run([{ op: 'chain', amount: n, jumps: 2 }], pos(e));
  }
  // enemy turn, after the status decay: whatever thawed (or lost its freeze some other way) lets go
  function thawSweep(cs) {
    for (const e of B.enemies(cs.board)) {
      if (cs.status !== 'playing') return;
      if (e.alive && e.sealed > 0 && !(e.status.freeze > 0)) { releaseSealed(cs, e); G.Combat.resolveKills(cs); }
    }
  }
  // addStatus: a freeze taken off by a card (骤融, 凛冬之握)
  function onUnfreeze(cs, e) { if (e.sealed > 0 && !(e.status.freeze > 0)) releaseSealed(cs, e); }

  // ---------- 末日时钟 (E7) ----------
  // cs.clock = {n, max, amount}. doom{amount, n=8}: starts the countdown / adds a stack's damage.
  reg('doom', (cs, eff, ctx) => {
    const n = num(cs, eff, 'n', ctx, 8);
    if (!cs.clock) cs.clock = { n, max: n, amount: 0 };
    cs.clock.amount += num(cs, eff, 'amount', ctx, 0);
    emit(cs, 'clock', { n: cs.clock.n, amount: cs.clock.amount });
  });
  // called by the power's hooks: take n off; at 0 it rings (once a turn), deals its damage (bosses x3) and starts over
  function clockDown(ctx, n) {
    const cs = ctx.cs, k = cs.clock;
    if (!k || cs.status !== 'playing') return;
    if (n > 0 && k.n > 0) { k.n = Math.max(0, k.n - n); ctx.emit('clock', { n: k.n, amount: k.amount }); }
    if (k.n > 0 || !ctx.perTurn(1, 'ring')) return;
    k.n = k.max;
    ctx.emit('clockRing', { amount: k.amount });
    ctx.run([{ op: 'damage', area: 'all', amount: k.amount, bossMul: 3 }]);
    ctx.emit('clock', { n: k.n, amount: k.amount });
  }

  // ---------- 热量 (E10) ----------
  function addHeat(cs, n) {
    if (!(n > 0)) return;
    cs.powers.heat = Math.min(LIM.heat, (cs.powers.heat || 0) + n);
    emit(cs, 'power', { power: 'heat', stacks: cs.powers.heat, added: n });
  }
  // heat{n}: only a card the player really played heats up (not a 重演 / 回放 / 风暴之眼 / 回响 pass)
  reg('heat', (cs, eff, ctx) => { if (ctx.source === 'card') addHeat(cs, num(cs, eff, 'n', ctx)); });
  reg('ventHeat', (cs) => {
    const n = cs.powers.heat || 0;
    if (!(n > 0)) return;
    delete cs.powers.heat;
    emit(cs, 'power', { power: 'heat', stacks: 0, spent: n });
    G.Hooks.fire(cs, 'onVent', n);
  });
  // heatCap{n}: 炉心's threshold (the lowest one played wins)
  reg('heatCap', (cs, eff, ctx) => { const n = num(cs, eff, 'n', ctx); cs.heatCap = cs.heatCap ? Math.min(cs.heatCap, n) : n; });
  reg('loseBlock', (cs) => {
    const b = cs.block;
    if (!(b > 0)) return;
    cs.block = 0;
    emit(cs, 'block', { amount: 0, total: 0, lost: b });
  });

  // ---------- 滑行 (E11) ----------
  // slide{area, amount}: top-most first, each enemy slides back until another enemy stops it (the top edge is no stop).
  // Stopped by an enemy (also with 0 cells slid): both take amount (modifySlide), info.bump; a blocker is hit at most
  // twice per effect. Enemies that can't be pushed don't slide but still block.
  reg('slide', (cs, eff, ctx) => {
    const amount = num(cs, eff, 'amount', ctx, 0); // read before anything moves (E29: 寒冰撞锤's target max hp)
    const es = areaEnemies(cs, eff, ctx).sort((a, b) => a.row - b.row);
    const bumped = new Map();
    for (const e of es) {
      if (!e.alive || exhausted(cs) || cs.status !== 'playing') continue;
      if (immobile(cs, e)) continue;
      const from = pos(e);
      let r = e.row, blocker = null;
      while (r - 1 >= 0) { const o = B.get(cs.board, e.col, r - 1); if (o) { blocker = o; break; } r--; }
      const n = from.row - r;
      if (n > 0) { G.Combat.moveEnemy(cs, e, e.col, r); emit(cs, 'slide', { uid: e.uid, from, to: pos(e), cells: n }); }
      if (!blocker || (bumped.get(blocker.uid) || 0) >= LIM.slideBumps) continue;
      bumped.set(blocker.uid, (bumped.get(blocker.uid) || 0) + 1);
      const dmg = Math.max(0, Math.floor(G.Hooks.reduce(cs, 'modifySlide', amount, { cells: n, source: ctx.source, cardId: ctx.card && ctx.card.id })));
      emit(cs, 'slideHit', { uid: e.uid, blocker: blocker.uid, damage: dmg, cells: n });
      const hc = Object.assign(hitCtx(ctx), { bump: true });
      if (dmg > 0) { G.Combat.dealDamage(cs, e, dmg, hc); G.Combat.dealDamage(cs, blocker, dmg, hc); }
      if (!exhausted(cs)) G.Hooks.fire(cs, 'onSlideHit', e, blocker, { cells: n });
    }
  });

  // ---------- 殉爆 (E13) ----------
  // scrapUnit{pick:'weakest'|'all', mult?}: destroys the weakest unit (lowest atk, first summoned on ties); 'all' = one
  // after the other. mult: it dives into the densest cluster, the 3x3 takes (atk + temp atk) x mult as unit damage.
  reg('scrapUnit', (cs, eff, ctx) => {
    const mult = eff.mult != null ? num(cs, eff, 'mult', ctx) : 0;
    const n = eff.pick === 'all' ? cs.units.length : 1;
    for (let i = 0; i < n; i++) {
      if (!cs.units.length || cs.status !== 'playing' || exhausted(cs)) return;
      let u = cs.units[0];
      for (const x of cs.units) if (x.atk < u.atk) u = x;
      cs.units.splice(cs.units.indexOf(u), 1);
      cs.scrapped = (cs.scrapped || 0) + 1;
      emit(cs, 'unitScrap', { uid: u.uid, unit: u.id, blast: mult > 0 });
      const t = mult > 0 ? G.Combat.aim('cluster')(cs) : null;
      if (t) {
        const amount = Math.floor((u.atk + (cs.unitTempAtk || 0)) * mult);
        const cells = G.Targeting.cells(cs, 'splash', t);
        emit(cs, 'unitBlast', { uid: u.uid, col: t.col, row: t.row, cells, amount });
        for (const e of enemiesAt(cs, cells)) { if (exhausted(cs)) break; G.Combat.dealDamage(cs, e, eff.bossMul && e.tier === 'boss' ? amount * eff.bossMul : amount, { source: 'unit', unit: u }); } // 第 1b 轮: bossMul
        G.Combat.resolveKills(cs);
      }
      G.Hooks.fire(cs, 'onUnitScrapped', u);
      G.Combat.resolveKills(cs);
    }
  });

  // ---------- 斥力 (E14) / 击飞 (E15) / 旋转 (E16) ----------
  function knockExtra(cs) { return hasRelic(cs, 'angular_momentum') ? 1 : 0; } // 角动量: one more cell
  function cheb(a, b) { return Math.max(Math.abs(a.col - b.col), Math.abs(a.row - b.row)); }
  function d2(a, b) { return (a.col - b.col) * (a.col - b.col) + (a.row - b.row) * (a.row - b.row); }
  // repel{area={within r:1}, steps=1, blockedDamage=0, until?, perCell?, cap?}: push the enemies in the area straight
  // away from the target cell (never toward the player: that part of the direction is dropped). Farthest first. Stopped
  // by an enemy = a collision (G.Gravity.collide, blockedDamage through modifyCollide); the board edge is no collision.
  // until:'blocked' = keep going; perCell: each pushed enemy takes cells x perCell (at most cap).
  reg('repel', (cs, eff, ctx) => {
    const anchor = (ctx.target && B.inBounds(ctx.target.col, ctx.target.row)) ? ctx.target : G.Gravity.densest(cs);
    if (!anchor || exhausted(cs)) return;
    const steps = eff.until === 'blocked' ? G.ROWS + G.COLS : num(cs, eff, 'steps', ctx, 1) + knockExtra(cs);
    const bd = Math.max(0, Math.floor(G.Hooks.reduce(cs, 'modifyCollide', num(cs, eff, 'blockedDamage', ctx, 0),
      { source: ctx.source, cardId: ctx.card && ctx.card.id, collide: true })));
    const perCell = num(cs, eff, 'perCell', ctx, 0), cap = num(cs, eff, 'cap', ctx, 1e9);
    const es = unique(enemiesAt(cs, G.Targeting.cells(cs, eff.area || { type: 'within', r: 1 }, anchor, ctx)))
      .filter((e) => e.alive && !(e.col === anchor.col && e.row === anchor.row));
    if (!es.length) return;
    es.sort((a, b) => cheb(b, anchor) - cheb(a, anchor) || d2(b, anchor) - d2(a, anchor) || a.row - b.row || a.col - b.col);
    emit(cs, 'repelWave', { col: anchor.col, row: anchor.row });
    const hurt = new Set();
    let any = false;
    for (const e of es) {
      if (!e.alive || exhausted(cs) || cs.status !== 'playing') continue;
      if (immobile(cs, e)) continue;
      const dc = sgn(e.col - anchor.col);
      let dr = sgn(e.row - anchor.row);
      if (dr > 0) dr = 0;
      if (!dc && !dr) continue;
      const from = pos(e);
      let blocker = null, n = 0;
      for (let k = 0; k < steps; k++) {
        const c = e.col + dc, r = e.row + dr;
        if (!B.inBounds(c, r)) break;
        const occ = B.get(cs.board, c, r);
        if (occ) { blocker = occ; break; }
        G.Combat.moveEnemy(cs, e, c, r);
        n++;
      }
      if (n > 0) { any = true; emit(cs, 'repel', { uid: e.uid, from, to: pos(e), cells: n, anchor: { col: anchor.col, row: anchor.row } }); }
      if (blocker) {
        any = true;
        G.Gravity.collide(cs, e, blocker, bd, {}, ctx, hurt);
        if (!exhausted(cs)) G.Hooks.fire(cs, 'onRepelHit', e, blocker);
      }
      if (perCell > 0 && n > 0 && e.alive) G.Combat.dealDamage(cs, e, Math.min(cap, n * perCell), hitCtx(ctx));
    }
    if (any && !exhausted(cs)) G.Hooks.fire(cs, 'onKnock', { kind: 'repel' });
  });
  // launch{amount, chain}: the target takes amount and flies back until an enemy stops it; the enemies standing in an
  // unbroken line behind that point each go back 1 cell (the far one first, only into a free cell) and take `chain`.
  reg('launch', (cs, eff, ctx) => {
    const e = ctx.target ? B.get(cs.board, ctx.target.col, ctx.target.row) : null;
    if (!e) return;
    const amount = num(cs, eff, 'amount', ctx, 0), chain = num(cs, eff, 'chain', ctx, 0);
    if (amount > 0) G.Combat.dealDamage(cs, e, amount, hitCtx(ctx));
    if (!e.alive || exhausted(cs) || cs.status !== 'playing' || immobile(cs, e)) return;
    const col = e.col, from = pos(e);
    let r = e.row;
    while (r - 1 >= 0 && !B.get(cs.board, col, r - 1)) r--;
    if (r !== e.row) { G.Combat.moveEnemy(cs, e, col, r); emit(cs, 'launch', { uid: e.uid, from, to: pos(e) }); }
    const line = [];
    for (let y = e.row - 1; y >= 0; y--) { const o = B.get(cs.board, col, y); if (!o) break; line.push(o); }
    if (line.length) {
      emit(cs, 'launchHit', { uid: e.uid, blocker: line[0].uid, damage: chain, line: line.map((o) => o.uid) });
      const back = 1 + knockExtra(cs);
      for (let i = line.length - 1; i >= 0; i--) {
        const o = line[i];
        if (immobile(cs, o)) continue;
        const f = pos(o);
        let y = o.row;
        for (let k = 0; k < back; k++) { if (y - 1 < 0 || B.get(cs.board, col, y - 1)) break; y--; }
        if (y === o.row) continue;
        G.Combat.moveEnemy(cs, o, col, y);
        emit(cs, 'knockback', { uid: o.uid, from: f, to: pos(o) });
      }
      const hc = Object.assign(hitCtx(ctx), { collide: true });
      if (chain > 0) for (const o of line) { if (exhausted(cs)) break; G.Combat.dealDamage(cs, o, chain, hc); }
    }
    if ((line.length || r !== from.row) && !exhausted(cs)) G.Hooks.fire(cs, 'onKnock', { kind: 'launch' });
  });
  // rotate{steps=2, amount}: the 8 cells around the target are a ring (clockwise from the top-left). Enemies that can't
  // be pushed stay; the others move `steps` places along the cells that are left (lifted together, then put down).
  // Every enemy that changed cell takes amount.
  const RING8 = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]];
  function innerCell(c, r) { return c >= 1 && c <= G.COLS - 2 && r >= 1 && r <= G.ROWS - 2; }
  reg('rotate', (cs, eff, ctx) => {
    const t = ctx.target;
    if (!t || !innerCell(t.col, t.row) || exhausted(cs)) return;
    const steps = num(cs, eff, 'steps', ctx, 2) + knockExtra(cs), amount = num(cs, eff, 'amount', ctx, 0);
    const slots = [];
    for (const [dc, dr] of RING8) {
      const c = t.col + dc, r = t.row + dr, e = B.get(cs.board, c, r);
      if (e && immobile(cs, e)) continue;
      slots.push({ col: c, row: r, e });
    }
    const m = slots.length;
    const moves = [];
    for (let i = 0; i < m; i++) {
      const s = slots[i], to = slots[(i + steps) % m];
      if (s.e && (to.col !== s.col || to.row !== s.row)) moves.push({ e: s.e, from: { col: s.col, row: s.row }, to: { col: to.col, row: to.row } });
    }
    if (!moves.length) return;
    G.Combat.moveEnemies(cs, moves);
    emit(cs, 'rotate', { col: t.col, row: t.row, steps, moves: moves.map((x) => ({ uid: x.e.uid, from: x.from, to: x.to })) });
    if (amount > 0) for (const x of moves) { if (exhausted(cs)) break; G.Combat.dealDamage(cs, x.e, amount, hitCtx(ctx)); }
    if (!exhausted(cs)) G.Hooks.fire(cs, 'onKnock', { kind: 'rotate' });
  });
  // card-level target filter (G.Targeting.validTargets): 'inner' = rows 1-5 x cols 1-3 with an enemy on the ring
  function innerTargets(cs) {
    const out = [];
    for (let r = 1; r <= G.ROWS - 2; r++) for (let c = 1; c <= G.COLS - 2; c++) {
      if (RING8.some(([dc, dr]) => B.get(cs.board, c + dc, r + dr))) out.push({ col: c, row: r });
    }
    return out;
  }

  // ---------- areas (E9, E28) and numeric sources ----------
  const T = G.Targeting;
  // can a 1-cell rewind move it right now? (退潮, 怀表)
  function rewindable(cs, e) {
    return e.tier !== 'boss' && !immune(cs, e) && !immobile(cs, e) && e.row >= 2 && !B.get(cs.board, e.col, e.row - 1);
  }
  // 怀表: the enemy nearest to the player that is not a boss and not time immune (ties: middle column, then left)
  function frontFree(cs) {
    let best = null;
    for (const e of B.enemies(cs.board)) {
      if (e.tier === 'boss' || immune(cs, e)) continue;
      if (!best || e.row > best.row || (e.row === best.row && Math.abs(e.col - 2) < Math.abs(best.col - 2))) best = e;
    }
    return best;
  }
  // laneFront{n=1}: the n enemies of the target's column nearest to the player
  T.register('laneFront', (cs, a, t) => {
    const out = [];
    if (!t || !B.inBounds(t.col, t.row)) return out;
    const n = a && a.n != null ? a.n : 1;
    for (let r = G.ROWS - 1; r >= 0 && out.length < n; r--) if (B.get(cs.board, t.col, r)) out.push({ col: t.col, row: r });
    return out;
  });
  // frontRow{pick?}: the bottom row; pick:'atk' = only its highest-attack enemy that a 1-cell rewind can move (not a
  // boss, not time immune, not immobile, the cell behind it free); ties: closest to the middle column, then left
  T.register('frontRow', (cs, a) => {
    const row = G.ROWS - 1;
    if (!a || a.pick !== 'atk') { const out = []; for (let c = 0; c < G.COLS; c++) out.push({ col: c, row }); return out; }
    let best = null;
    for (let c = 0; c < G.COLS; c++) {
      const e = B.get(cs.board, c, row);
      if (!e || !rewindable(cs, e)) continue;
      if (!best || e.atk > best.atk || (e.atk === best.atk && Math.abs(e.col - 2) < Math.abs(best.col - 2))) best = e;
    }
    return best ? [pos(best)] : [];
  });
  T.register('rowsBetween', (cs, a) => {
    const out = [];
    for (let r = Math.max(0, a.from); r <= Math.min(G.ROWS - 1, a.to); r++) for (let c = 0; c < G.COLS; c++) out.push({ col: c, row: r });
    return out;
  });
  T.register('hspan', (cs, a, t) => {
    const out = [];
    if (!t || !B.inBounds(t.col, t.row)) return out;
    const r = a && a.r != null ? a.r : 1;
    for (let c = t.col - r; c <= t.col + r; c++) if (B.inBounds(c, t.row)) out.push({ col: c, row: t.row });
    return out;
  });
  // mostStatus{status}: the enemy with the most stacks (ties: nearest to the player, then left)
  T.register('mostStatus', (cs, a) => {
    let best = null;
    for (const e of B.enemies(cs.board)) if (!best || (e.status[a.status] || 0) > (best.status[a.status] || 0)) best = e;
    return best ? [pos(best)] : [];
  });
  const V = (name, fn) => G.Effects.registerValue(name, fn);
  V('rewound', (cs) => cs.turnRewound || 0);
  V('hand', (cs) => cs.hand.length);
  V('held', (cs, ctx) => (ctx && ctx.card && ctx.card.held) || 0);
  V('heat', (cs) => cs.powers.heat || 0);
  V('block', (cs) => cs.block || 0);
  V('scrapped', (cs) => cs.scrapped || 0);
  V('targetMaxHp', (cs, ctx) => {
    const t = ctx && ctx.target;
    const e = t ? B.get(cs.board, t.col, t.row) : null;
    return e ? e.maxHp : 0;
  });

  // ---------- 位移落点预览 (E32) ----------
  // Plays the card on a copy (the whole playCard: 风暴之眼, 全息投影, 钟摆 ... included) and compares positions by uid.
  // -> [{uid, from, to, kind}]; kind: 'move', or 'fail' / 'immune' / 'delay' (from = to) for the marks the preview
  // draws. cs is not touched; the copy shares cs.run, which nothing may write during a combat.
  function planMoves(cs, handIndex, col, row) {
    const c = G.Combat.clone(cs);
    const before = new Map(B.enemies(cs.board).map((e) => [e.uid, pos(e)]));
    const res = G.Combat.playCard(c, handIndex, col != null && row != null ? { col, row } : null);
    if (!res.ok) return [];
    const out = [];
    for (const e of B.enemies(c.board)) {
      const b = before.get(e.uid);
      if (b && (b.col !== e.col || b.row !== e.row)) out.push({ uid: e.uid, from: b, to: pos(e), kind: 'move' });
    }
    const marks = { rewindFail: 'fail', timeImmune: 'immune', bossDelay: 'delay', haltImmune: 'immune' };
    for (const ev of c.events.peek()) {
      const kind = marks[ev.type];
      const b = kind ? before.get(ev.uid) : null;
      if (b && !out.some((m) => m.uid === ev.uid)) out.push({ uid: ev.uid, from: b, to: { col: b.col, row: b.row }, kind });
    }
    return out;
  }

  G.Time = {
    LIMITS: LIM, RERUN_OPS, rerunOps, eligible, queueRerun, canPlay, planMoves, retarget,
    immune, guard, turnStart, turnEnd, follow, runReruns, rerunBonus, beforePlay, afterEffects, afterHooks, bossDelayed, unusedDelays,
    onDeath, onRemove, thawSweep, onUnfreeze, sealIn, releaseSealed, clockDown, addHeat, innerTargets, knockExtra, frontFree,
  };
  G.Combat.queueRerun = queueRerun;
  G.Combat.canPlay = canPlay;
  G.Combat.planMoves = planMoves;
})();
