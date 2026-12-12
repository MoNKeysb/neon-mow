// Effect primitives (op registry), numeric values (G.Effects.value) and card resolution (G.Cards.resolve).
// An op handler is fn(cs, effect, ctx) with ctx = {target:{col,row}|null, card, source:'card'|'trigger'|'unit', unit?, ...}.
(function () {
  const ops = {};

  // ---------- numeric values ----------
  // A numeric parameter is a number, 'atk' (the firing unit's attack), or {base, per, k=1, max=Infinity}
  // = base + min(max, k * count(per)). `per` is a registered source; 'name:arg' passes arg (e.g. 'marked:burn').
  const sources = {
    combo: (cs) => cs.combo,
    units: (cs) => cs.units.length,
    frozen: (cs) => G.Board.enemies(cs.board).filter((e) => e.status.freeze > 0).length,
    burning: (cs) => G.Board.enemies(cs.board).filter((e) => e.status.burn > 0).length,
    shocked: (cs) => G.Board.enemies(cs.board).filter((e) => e.status.shock > 0).length,
    marked: (cs, ctx, arg) => G.Board.enemies(cs.board).filter((e) => e.status[arg] > 0).length,
    enemies: (cs) => G.Board.count(cs.board),
    // balance-4: enemies that are frozen or weak (both counts once) - ice_wall
    frozenOrWeak: (cs) => G.Board.enemies(cs.board).filter((e) => e.status.freeze > 0 || e.status.weak > 0).length,
    // balance-2: 1 when the enemy on the effect's target cell has that status ('targetHas:freeze'), else 0
    targetHas: (cs, ctx, arg) => {
      const t = ctx && ctx.target;
      const e = t ? G.Board.get(cs.board, t.col, t.row) : null;
      return e && e.status[arg] > 0 ? 1 : 0;
    },
    // balance-2: how many different statuses (burn / freeze / shock / weak) are on the board right now (0-4)
    statusKinds: (cs) => {
      const es = G.Board.enemies(cs.board);
      return ['burn', 'freeze', 'shock', 'weak'].filter((k) => es.some((e) => e.status[k] > 0)).length;
    },
    // balance-2: total stacks of that status over all enemies ('statusTotal:burn')
    statusTotal: (cs, ctx, arg) => G.Board.enemies(cs.board).reduce((n, e) => n + (e.status[arg] || 0), 0),
    // N16: cards played earlier this player turn (replays are not plays)
    cardsPlayed: (cs) => cs.turnCardsPlayed || 0,
    // N16: burning enemies in the 3x3 around the effect's target cell, the target itself excluded
    burningNear: (cs, ctx) => {
      const t = ctx && ctx.target;
      if (!t) return 0;
      let n = 0;
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue;
        const e = G.Board.get(cs.board, t.col + dc, t.row + dr);
        if (e && e.status.burn > 0) n++;
      }
      return n;
    },
  };
  function bad(name, v, why) {
    return new Error('bad numeric value for ' + (name || 'param') + ': ' + JSON.stringify(v) + (why ? ' (' + why + ')' : ''));
  }
  function value(cs, v, ctx, name) {
    let out;
    if (typeof v === 'number') out = v;
    else if (v === 'atk') {
      if (!ctx || !ctx.unit) throw bad(name, v, "'atk' only works inside a unit's fire");
      out = ctx.unit.atk + (cs.unitTempAtk || 0); // N17: temporary atk until the next player turn
    } else if (v && typeof v === 'object' && typeof v.base === 'number' && typeof v.per === 'string') {
      const [src, arg] = v.per.split(':');
      const fn = sources[src];
      if (!fn) throw bad(name, v, 'unknown per: ' + v.per);
      const k = v.k != null ? v.k : 1;
      const max = v.max != null ? v.max : Infinity;
      out = v.base + Math.min(max, k * fn(cs, ctx, arg));
    } else {
      throw bad(name, v);
    }
    if (!Number.isFinite(out)) throw bad(name, v, 'not finite');
    return out;
  }
  // eff[key] through value(), with a default when missing
  function num(cs, eff, key, ctx, dflt) {
    if (eff[key] === undefined || eff[key] === null) {
      if (dflt === undefined) throw bad(eff.op + '.' + key, eff[key], 'missing');
      return dflt;
    }
    return value(cs, eff[key], ctx, eff.op + '.' + key);
  }

  function exhausted(cs) { return !!(cs._budget && cs._budget.exhausted); }

  function run(cs, effects, ctx) {
    ctx = ctx || {};
    if (!ctx.source) ctx.source = 'card';
    if (ctx.target === undefined) ctx.target = null;
    for (const eff of effects || []) {
      if (cs.status === 'lost') return;
      const fn = ops[eff.op];
      if (!fn) throw new Error('unknown effect op: ' + eff.op);
      fn(cs, eff, ctx);
      G.Combat.resolveKills(cs); // no-op when already inside the kill work queue
    }
  }

  // Enemies under a list of cells, captured before damage so deaths/spawns mid-effect don't shift targets.
  // Duplicate cells (random area) give duplicate entries on purpose.
  function enemiesAt(cs, cells) {
    const out = [];
    for (const c of cells) { const e = G.Board.get(cs.board, c.col, c.row); if (e) out.push(e); }
    return out;
  }
  function unique(list) { return list.filter((e, i, a) => a.indexOf(e) === i); }

  function emitArea(cs, eff, ctx, cells) {
    const type = G.Targeting.areaType(eff.area);
    if (type === 'single' || eff.fx === 'none' || ctx.quietArea || !cells.length || exhausted(cs)) return;
    const data = { cells, kind: eff.fx || type };
    if (type === 'shockLines') data.lines = G.Targeting.shockLines(cs).lines; // ns1a: drawn before any damage lands
    G.Combat.emit(cs, 'area', data);
  }

  function hitCtx(ctx) { return { source: ctx.source, card: ctx.card, owner: ctx.owner, unit: ctx.unit }; }

  ops.damage = function (cs, eff, ctx) {
    const amount = num(cs, eff, 'amount', ctx);
    const times = num(cs, eff, 'times', ctx, 1);
    // ns1a 溢流: a single-target damage effect of a point-cell card the player played (not a replay) marks its hits
    const single = G.Targeting.areaType(eff.area) === 'single' && ctx.source === 'card' && !!ctx.card && ctx.card.target === 'cell';
    for (let i = 0; i < times && !exhausted(cs); i++) {
      const cells = G.Targeting.cells(cs, eff.area, ctx.target, ctx);
      emitArea(cs, eff, ctx, cells);
      for (const e of enemiesAt(cs, cells)) {
        if (exhausted(cs)) break;
        const hc = hitCtx(ctx);
        if (single) hc.single = true;
        G.Combat.dealDamage(cs, e, eff.bossMul && e.tier === 'boss' ? amount * eff.bossMul : amount, hc); // time1: bossMul (末日时钟)
      }
    }
  };

  // Nearest enemy to a cell by squared distance. `es` is bottom-first, so ties go toward the player, then left.
  function nearest(es, at, skip) {
    let best = null, bestD = Infinity;
    for (const e of es) {
      if (skip && skip.has(e.uid)) continue;
      const d = (e.col - at.col) * (e.col - at.col) + (e.row - at.row) * (e.row - at.row);
      if (d < bestD) { bestD = d; best = e; }
    }
    return best;
  }

  // chain: hit the target, then jump to the nearest enemy not hit yet (1 + jumps hits, +grow per jump).
  ops.chain = function (cs, eff, ctx) {
    const amount = num(cs, eff, 'amount', ctx);
    let jumps = num(cs, eff, 'jumps', ctx, 0);
    const grow = num(cs, eff, 'grow', ctx, 0);
    const stacks = eff.status ? num(cs, eff, 'stacks', ctx, 1) : 0;
    if (exhausted(cs)) return;
    // balance-2: modifyChain(ctx, info, jumps) -> jumps (relics / powers that lengthen every chain)
    jumps = Math.max(0, Math.floor(G.Hooks.reduce(cs, 'modifyChain', jumps, { source: ctx.source, cardId: ctx.card && ctx.card.id })));
    const B = G.Board;
    // Start: enemy on the target cell; else the enemy nearest to the target cell; else (no target) a random enemy.
    let cur = ctx.target ? B.get(cs.board, ctx.target.col, ctx.target.row) : null;
    if (!cur) {
      const es = B.enemies(cs.board);
      if (!es.length) return;
      cur = ctx.target ? nearest(es, ctx.target, null) : cs.rng.pick(es);
    }
    const seq = [cur];
    const seen = new Set([cur.uid]);
    for (let j = 0; j < jumps; j++) {
      const best = nearest(B.enemies(cs.board), cur, seen);
      if (!best) break;
      seq.push(best); seen.add(best.uid); cur = best;
    }
    const chainEv = { path: seq.map((e) => ({ col: e.col, row: e.row })) };
    if (eff.fx) { chainEv.kind = eff.fx; if (ctx.target) chainEv.from = { col: ctx.target.col, row: ctx.target.row }; } // ns1a: 'plasma' (等离子点火) - palette + origin
    G.Combat.emit(cs, 'chain', chainEv);
    // balance-2: chain{status, stacks} applies that status to each enemy right before its hit; hits carry info.chain
    const hc = Object.assign(hitCtx(ctx), { chain: true });
    // ns1a: chain{cap}: each hit deals at most `cap` (after shock and modifyDamage, before armor / shield)
    if (eff.cap != null) hc.cap = num(cs, eff, 'cap', ctx);
    for (let i = 0; i < seq.length && !exhausted(cs); i++) {
      if (eff.status && seq[i].alive) G.Combat.applyStatus(cs, seq[i], eff.status, stacks, hc);
      G.Combat.dealDamage(cs, seq[i], amount + i * grow, hc);
    }
  };

  // ns1a 溢流: overflow{amount} at a death cell - the nearest live enemy above it in the same column (smaller row) takes
  // `amount` as a raw carry (no shock bonus, no modifyDamage; armor and shield still apply). eff.depth = how many
  // carries already happened in this line (the power passes info.overflow), capped by G.Balance.overflow.maxCarries.
  // ovf1 (docs/design/overflow-stack.md): eff.stacks = the power's stacks; every hop carries
  // floor(amount x overflowMul(stacks)), at most G.Balance.overflow.hopCap. The next hop starts from that hop's own
  // overkill (after armor / shield), so the multiplier applies again on every hop.
  ops.overflow = function (cs, eff, ctx) {
    const B = (G.Balance && G.Balance.overflow) || {};
    const mul = overflowMul(num(cs, eff, 'stacks', ctx, 1));
    let amount = Math.floor(num(cs, eff, 'amount', ctx) * mul + 1e-9);
    if (typeof B.hopCap === 'number') amount = Math.min(amount, B.hopCap);
    const at = ctx.target;
    if (!at || !(amount > 0) || exhausted(cs)) return;
    const n = (eff.depth || 0) + 1;
    const mc = B.maxCarries;
    const max = typeof mc === 'number' ? mc : Infinity; // acceptance-ns1a S3: 0 means no carries (not unlimited)
    if (n > max) return;
    let t = null;
    for (let r = at.row - 1; r >= 0 && !t; r--) t = G.Board.get(cs.board, at.col, r);
    G.Combat.emit(cs, 'overflow', { from: { col: at.col, row: at.row }, to: t ? { col: t.col, row: t.row } : null, uid: t ? t.uid : null, amount });
    if (!t) return;
    // polish-1 runlog (战报 溢流): a record only, nothing reads it in the rules. n = carries that did damage, dmg = shield +
    // hp the target really lost (the overkill passes on and is counted on the next hop, not twice).
    const before = Math.max(0, t.shield || 0) + Math.max(0, t.hp);
    const done = Math.min(G.Combat.dealDamage(cs, t, amount, Object.assign(hitCtx(ctx), { overflow: n })), before);
    if (done > 0 && cs.stats) { const o = cs.stats.ovf || (cs.stats.ovf = { n: 0, dmg: 0 }); o.n++; o.dmg += done; }
  };
  // ovf1: carry multiplier for n stacks of 溢流 = 1 + stackBonus x (n - 1), at most maxMul (1 / 1.5 / 2 / 2.5 / 2.5 ...)
  function overflowMul(stacks) {
    const B = (G.Balance && G.Balance.overflow) || {};
    const n = Math.max(1, Math.floor(stacks) || 1);
    const bonus = typeof B.stackBonus === 'number' ? B.stackBonus : 0;
    const m = 1 + bonus * (n - 1);
    return typeof B.maxMul === 'number' ? Math.min(B.maxMul, m) : m;
  }

  ops.status = function (cs, eff, ctx) {
    const stacks = num(cs, eff, 'stacks', ctx, 1);
    const cells = G.Targeting.cells(cs, eff.area, ctx.target, ctx);
    emitArea(cs, eff, ctx, cells);
    for (const e of enemiesAt(cs, cells)) {
      if (exhausted(cs)) break;
      G.Combat.applyStatus(cs, e, eff.status, stacks, hitCtx(ctx));
    }
  };

  // detonate{area, status, mult=1, consume=false} (balance.md [N3], G1): every enemy in the area with that status takes
  // stacks * mult damage (stacks all read first). consume: AFTER all the damage, the ones still alive lose that status
  // (status event with negative `added`); the dead keep it, so their onKill hooks still see it.
  ops.detonate = function (cs, eff, ctx) {
    if (!eff.status) throw new Error('detonate needs a status');
    const mult = num(cs, eff, 'mult', ctx, 1);
    const cells = G.Targeting.cells(cs, eff.area, ctx.target, ctx);
    const list = unique(enemiesAt(cs, cells)).filter((e) => e.status[eff.status] > 0).map((e) => [e, e.status[eff.status]]);
    if (!list.length) return;
    emitArea(cs, eff, ctx, list.map(([e]) => ({ col: e.col, row: e.row })));
    for (const [e, s] of list) {
      if (exhausted(cs)) break;
      G.Combat.dealDamage(cs, e, Math.floor(s * mult), hitCtx(ctx)); // fractional mult (cinder_crown 0.5): 0 = no hit
    }
    if (eff.consume) {
      G.Combat.resolveKills(cs);
      for (const [e] of list) if (e.alive && e.status[eff.status] > 0) G.Combat.addStatus(cs, e, eff.status, -e.status[eff.status], { silent: true });
    }
  };

  // balance-2: {op:'convert', area, from, to, k=1} - every enemy in the area with `from` loses all of it and gets
  // stacks x k of `to` (thaw_burst: freeze -> burn). Stacks are all read first. Emits the usual status events.
  ops.convert = function (cs, eff, ctx) {
    if (!eff.from || !eff.to) throw new Error('convert needs from and to');
    const k = num(cs, eff, 'k', ctx, 1);
    const cells = G.Targeting.cells(cs, eff.area || 'all', ctx.target, ctx);
    const list = unique(enemiesAt(cs, cells)).filter((e) => e.status[eff.from] > 0).map((e) => [e, e.status[eff.from]]);
    if (!list.length) return;
    emitArea(cs, eff, ctx, list.map(([e]) => ({ col: e.col, row: e.row })));
    for (const [e, s] of list) {
      if (!e.alive) continue;
      G.Combat.addStatus(cs, e, eff.from, -s, hitCtx(ctx));
      G.Combat.addStatus(cs, e, eff.to, Math.floor(s * k), hitCtx(ctx));
    }
  };

  ops.block = function (cs, eff, ctx) {
    const amount = num(cs, eff, 'amount', ctx);
    cs.block += amount;
    G.Combat.emit(cs, 'block', { amount, total: cs.block });
  };

  // balance-4 "顺延": energy / draw outside the player phase (turn-end unit fire, enemy-turn burn, onTurnEnd hooks ...)
  // would be wiped by the energy reset / discarded with the hand, so they go to cs.carry and are paid out at the next
  // startPlayerTurn, after the normal reset and draw (G.Combat.startPlayerTurn, event carryOver).
  function carry(cs) { return cs.carry || (cs.carry = { energy: 0, draw: 0 }); }
  ops.draw = function (cs, eff, ctx) {
    const n = num(cs, eff, 'n', ctx);
    if (cs.phase !== 'player') { if (n > 0) carry(cs).draw += n; return; }
    G.Combat.drawCards(cs, n);
  };

  ops.energy = function (cs, eff, ctx) {
    const n = num(cs, eff, 'n', ctx);
    if (cs.phase !== 'player') { if (n > 0) carry(cs).energy += n; return; }
    cs.energy += n;
    G.Combat.emit(cs, 'energy', { value: cs.energy });
  };

  // summon: add units (max LIMITS.units). If any of them doesn't fit, the weakest unit (lowest atk, first summoned on
  // ties) gets +G.Balance.unitOverflowAtk (2) instead - once per summon effect (balance-2: used to be +1 to every unit,
  // which made a full board grow by 8 atk a turn under assembly_line).
  ops.summon = function (cs, eff, ctx) {
    const def = G.Data.units[eff.unit];
    if (!def) throw new Error('unknown unit: ' + eff.unit);
    const n = num(cs, eff, 'n', ctx, 1);
    let overflow = false;
    for (let i = 0; i < n; i++) {
      if (cs.units.length >= G.Combat.LIMITS.units) { overflow = true; continue; }
      const u = { uid: G.Combat.nextUid(cs), id: def.id, atk: def.atk };
      cs.units.push(u);
      G.Combat.emit(cs, 'summon', { uid: u.uid, unit: def.id, atk: u.atk });
    }
    if (overflow && cs.units.length) {
      const atk = (G.Balance && G.Balance.unitOverflowAtk) || 2;
      let low = cs.units[0];
      for (const u of cs.units) if (u.atk < low.atk) low = u;
      low.atk += atk;
      G.Combat.emit(cs, 'unitBuff', { uids: [low.uid], atk, overflow: true });
    }
  };

  // unitBuff{atk, temp?}: every unit gets +atk for this combat; temp:true (N17) = until the next player turn starts.
  ops.unitBuff = function (cs, eff, ctx) { G.Combat.buffUnits(cs, num(cs, eff, 'atk', ctx), !!eff.temp); };

  // lockOn{} (N17): units (except 'cluster' aimers) shoot the enemy on the target cell until the next player turn.
  ops.lockOn = function (cs, eff, ctx) {
    const e = ctx.target && G.Board.get(cs.board, ctx.target.col, ctx.target.row);
    if (!e) return;
    if (ctx.mirror && cs.lock) return; // ns1a 全息投影: a mirrored lock-on never moves an existing lock
    cs.lock = { uid: e.uid };
    G.Combat.emit(cs, 'lockOn', { uid: e.uid, col: e.col, row: e.row });
  };

  // unitsFire{times=1}: every unit fires `times` rounds now (summon order, re-aiming each shot).
  ops.unitsFire = function (cs, eff, ctx) {
    const times = num(cs, eff, 'times', ctx, 1);
    for (let t = 0; t < times; t++) {
      for (const u of cs.units.slice()) {
        if (exhausted(cs) || cs.status !== 'playing') return;
        G.Combat.fireUnit(cs, u);
      }
    }
  };

  // push{rows=1, blockedDamage=0}: move enemies up `rows` cells; stops at the first occupied cell or the top edge.
  // Top-most enemies move first. Traits can refuse (canPush -> false). When another enemy stops the push before
  // `rows` cells (decisions.md G7), the pushed enemy and the blocker each take blockedDamage (after any partial move).
  ops.push = function (cs, eff, ctx) {
    const rows = num(cs, eff, 'rows', ctx, 1);
    const bd = num(cs, eff, 'blockedDamage', ctx, 0);
    const cells = G.Targeting.cells(cs, eff.area, ctx.target, ctx);
    const es = unique(enemiesAt(cs, cells)).sort((a, b) => a.row - b.row);
    for (const e of es) {
      if (!e.alive) continue;
      if (G.Traits.call(cs, e, 'canPush').some((v) => v === false)) continue;
      const from = { col: e.col, row: e.row };
      let r = e.row;
      let blocker = null;
      for (let k = 0; k < rows; k++) {
        if (r - 1 < 0) break;
        const o = G.Board.get(cs.board, e.col, r - 1);
        if (o) { blocker = o; break; }
        r--;
      }
      if (r !== e.row) {
        G.Combat.moveEnemy(cs, e, e.col, r);
        G.Combat.emit(cs, 'push', { uid: e.uid, from, to: { col: e.col, row: r } });
      }
      if (blocker && bd > 0) {
        G.Combat.emit(cs, 'pushBlocked', { uid: e.uid, blocker: blocker.uid, damage: bd });
        const bc = Object.assign({}, ctx, { bump: true }); // time1 (E12): flag for 铁砧, the caller's ctx stays as it is
        G.Combat.dealDamage(cs, e, bd, bc);
        G.Combat.dealDamage(cs, blocker, bd, bc);
      }
    }
  };

  // ---------- gravity (m5a, docs/reviews/gravity-1.md) ----------
  function sgn(x) { return x > 0 ? 1 : x < 0 ? -1 : 0; }
  function cheb(a, b) { return Math.max(Math.abs(a.col - b.col), Math.abs(a.row - b.row)); }
  function d2(a, b) { return (a.col - b.col) * (a.col - b.col) + (a.row - b.row) * (a.row - b.row); }
  function immobile(cs, e) { return G.Traits.call(cs, e, 'canPush').some((v) => v === false); }
  // Enemies in the 8 cells around a cell (the cell itself excluded).
  function crowdAt(cs, at) {
    let n = 0;
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      if ((dr || dc) && G.Board.get(cs.board, at.col + dc, at.row + dr)) n++;
    }
    return n;
  }
  // The occupied cell with the most enemies in its 3x3 (itself included); ties: bottom row first, then left. null = none.
  function densest(cs) {
    let best = null, bestN = -1;
    for (const e of G.Board.enemies(cs.board)) {
      const n = crowdAt(cs, e);
      if (n > bestN) { bestN = n; best = { col: e.col, row: e.row }; }
    }
    return best;
  }
  sources.crowd = (cs, ctx) => (ctx && ctx.target ? crowdAt(cs, ctx.target) : 0);

  // Collision: the mover and the blocker each take `dmg` (info.collide), optional status on both first, then onCollide.
  // `hurt` = uids already hurt by this pull: an enemy takes the collision damage (and status) at most once per pull,
  // as mover or as blocker (a crowded anchor is bumped many times but only hurt once).
  function collide(cs, mover, blocker, dmg, o, ctx, hurt) {
    const inf = Object.assign(hitCtx(ctx), { collide: true });
    G.Combat.emit(cs, 'collide', { uid: mover.uid, blocker: blocker.uid, damage: dmg,
      from: { col: mover.col, row: mover.row }, to: { col: blocker.col, row: blocker.row } });
    const fresh = [mover, blocker].filter((e) => !hurt.has(e.uid));
    for (const e of fresh) hurt.add(e.uid);
    if (o.status) {
      for (const e of fresh) if (e.alive && !exhausted(cs)) G.Combat.applyStatus(cs, e, o.status, o.stacks, inf);
    }
    if (dmg > 0) for (const e of fresh) G.Combat.dealDamage(cs, e, dmg, inf);
    if (!exhausted(cs)) G.Hooks.fire(cs, 'onCollide', mover, blocker, G.Combat.info(inf));
  }

  // Pull a list of enemies toward `anchor`. Closest to the anchor move first (Chebyshev, then straight-line distance,
  // then bottom row first, then left). Each step goes one cell straight at the anchor (diagonals allowed; axis 'col' =
  // sideways only). An occupied cell stops the enemy: that is a collision (once per enemy per pull). The enemy on the
  // anchor cell never moves; enemies that refuse pushes (canPush -> false) don't move either but still block.
  // Returns the uids that moved or collided.
  function pullAt(cs, anchor, list, o, ctx) {
    const touched = new Set();
    const hurt = new Set();
    const es = unique(list).filter((e) => e.alive && !(e.col === anchor.col && e.row === anchor.row));
    es.sort((a, b) => cheb(a, anchor) - cheb(b, anchor) || d2(a, anchor) - d2(b, anchor) || b.row - a.row || a.col - b.col);
    const cinfo = { source: ctx.source, cardId: ctx.card && ctx.card.id, collide: true };
    const dmg = Math.max(0, Math.floor(G.Hooks.reduce(cs, 'modifyCollide', o.bd || 0, cinfo)));
    for (const e of es) {
      if (!e.alive || exhausted(cs) || cs.status !== 'playing') continue;
      if (immobile(cs, e)) continue;
      const from = { col: e.col, row: e.row };
      let blocker = null;
      for (let k = 0; k < o.steps; k++) {
        const dc = sgn(anchor.col - e.col);
        let dr = o.axis === 'col' ? 0 : sgn(anchor.row - e.row);
        if (dr < 0 && !o.lift) dr = 0; // gravity never lifts: enemies below the anchor only slide sideways
        if (!dc && !dr) break;
        const occ = G.Board.get(cs.board, e.col + dc, e.row + dr);
        if (occ) { blocker = occ; break; }
        G.Combat.moveEnemy(cs, e, e.col + dc, e.row + dr);
      }
      if (e.col !== from.col || e.row !== from.row) {
        G.Combat.emit(cs, 'pull', { uid: e.uid, from, to: { col: e.col, row: e.row }, anchor: { col: anchor.col, row: anchor.row } });
        touched.add(e.uid);
      }
      if (blocker) {
        touched.add(e.uid); touched.add(blocker.uid);
        collide(cs, e, blocker, dmg, o, ctx, hurt);
      }
    }
    return touched;
  }
  function pullOpts(cs, eff, ctx) {
    return { steps: num(cs, eff, 'steps', ctx, 1), bd: num(cs, eff, 'blockedDamage', ctx, 0), axis: eff.axis || null,
      status: eff.status || null, stacks: eff.status ? num(cs, eff, 'stacks', ctx, 1) : 0 };
  }

  // pull{area={within r:1}, steps=1, blockedDamage=0, axis?, status?, stacks?}: pull the enemies in the area toward the
  // target cell (no target: the densest cluster). Emits gravity{col,row,cells} first (the vortex), then pull / collide.
  ops.pull = function (cs, eff, ctx) {
    const anchor = (ctx.target && G.Board.inBounds(ctx.target.col, ctx.target.row)) ? ctx.target : densest(cs);
    if (!anchor || exhausted(cs)) return;
    const cells = G.Targeting.cells(cs, eff.area || { type: 'within', r: 1 }, anchor, ctx);
    const list = enemiesAt(cs, cells);
    if (!list.length) return;
    G.Combat.emit(cs, 'gravity', { col: anchor.col, row: anchor.row, axis: eff.axis || null });
    pullAt(cs, anchor, list, pullOpts(cs, eff, ctx), ctx);
  };

  // Wells (black holes) - cs.wells = [{uid, col, row, turns, r, bd, amount, mass, cap, absorbed, src}].
  // well{turns=1, r=1, blockedDamage=0, amount, mass=0, cap=Infinity}: a well on the target cell (no target: densest
  // cluster) pulls once now, then once at every turn end (after onTurnEnd, before units fire); each pull adds the
  // enemies it moved or bumped to `absorbed`. When its turns run out it collapses: every enemy in its 3x3 takes
  // min(cap, amount + mass * absorbed), through modifyCollapse. At most WELL_MAX wells: a new one collapses the oldest.
  const WELL_MAX = 4;
  function wellCtx(w) { return { source: w.src.source, card: w.src.cardId ? { id: w.src.cardId } : null, owner: w.src.owner }; }
  function wellPull(cs, w) {
    const cells = G.Targeting.cells(cs, { type: 'within', r: w.r }, w, null);
    const list = enemiesAt(cs, cells);
    if (!list.length) return 0;
    const n = pullAt(cs, { col: w.col, row: w.row }, list, { steps: 1, bd: w.bd }, wellCtx(w)).size;
    w.absorbed += n;
    return n;
  }
  function collapse(cs, w) {
    const i = cs.wells.indexOf(w);
    if (i >= 0) cs.wells.splice(i, 1);
    let amount = Math.min(w.cap, w.amount + w.mass * w.absorbed);
    amount = Math.max(0, Math.floor(G.Hooks.reduce(cs, 'modifyCollapse', amount, { col: w.col, row: w.row, absorbed: w.absorbed, uid: w.uid })));
    const cells = G.Targeting.cells(cs, 'splash', w, null);
    G.Combat.emit(cs, 'wellCollapse', { uid: w.uid, col: w.col, row: w.row, cells, amount, absorbed: w.absorbed });
    const c = wellCtx(w);
    for (const e of enemiesAt(cs, cells)) {
      if (exhausted(cs)) break;
      G.Combat.dealDamage(cs, e, amount, c);
    }
  }
  ops.well = function (cs, eff, ctx) {
    const at = (ctx.target && G.Board.inBounds(ctx.target.col, ctx.target.row)) ? ctx.target : densest(cs);
    if (!at || exhausted(cs)) return;
    if (!cs.wells) cs.wells = [];
    while (cs.wells.length >= WELL_MAX) { collapse(cs, cs.wells[0]); G.Combat.resolveKills(cs); }
    const w = {
      uid: G.Combat.nextUid(cs), col: at.col, row: at.row,
      turns: num(cs, eff, 'turns', ctx, 1), r: num(cs, eff, 'r', ctx, 1), bd: num(cs, eff, 'blockedDamage', ctx, 0),
      amount: num(cs, eff, 'amount', ctx, 0), mass: num(cs, eff, 'mass', ctx, 0), cap: num(cs, eff, 'cap', ctx, Infinity),
      absorbed: 0, src: { source: ctx.source, cardId: ctx.card ? ctx.card.id : null, owner: ctx.owner || null },
    };
    cs.wells.push(w);
    G.Combat.emit(cs, 'wellSpawn', { uid: w.uid, col: w.col, row: w.row, turns: w.turns, r: w.r });
    wellPull(cs, w);
  };
  // Turn-end tick (G.Combat.runEndTurn): every well pulls once, loses a turn, and collapses at 0.
  function tickWells(cs) {
    if (!cs.wells || !cs.wells.length) return;
    for (const w of cs.wells.slice()) {
      if (cs.status !== 'playing' || exhausted(cs)) return;
      if (cs.wells.indexOf(w) < 0) continue;
      wellPull(cs, w);
      G.Combat.resolveKills(cs);
      w.turns -= 1;
      G.Combat.emit(cs, 'wellTick', { uid: w.uid, turns: w.turns, absorbed: w.absorbed });
      if (w.turns <= 0) collapse(cs, w);
      G.Combat.resolveKills(cs);
    }
  }
  G.Gravity = { pullAt, densest, crowdAt, tickWells, collapse, collide, WELL_MAX };

  // ---------- laser (m5b, docs/reviews/laser-1.md, cards.md §11) ----------
  // A beam is a straight ray of cells. It hits every enemy on its path; a PRISM on a cell splits the beam there into the
  // two directions 45 degrees to either side (the beam itself goes on straight). Every prism refracts at most once per
  // beam effect, and every enemy is hit at most ONCE per beam effect however many rays cross it (the rays that cross it
  // are counted: info.crossings, used by the focusing lens). Paths are traced on the board as it is BEFORE the damage, so
  // a kill never bends the beam it died to.
  // Directions in ring order: each neighbour is 45 degrees away.
  const RING = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]];
  const DIR = { up: 0, ur: 1, right: 2, dr: 3, down: 4, dl: 5, left: 6, ul: 7 };
  const LASER = { SEG_MAX: 40, REFRACT_MAX: 12, PRISM_MAX: 8 };
  const inB = (c, r) => G.Board.inBounds(c, r);
  // A line through the target cell, as a ray from the board edge on the player's side:
  //   col  = the target's column, from the bottom row up;   row  = the target's row, from the left edge to the right;
  //   diag = the "/" diagonal (bottom-left -> top-right);    anti = the "\" diagonal (bottom-right -> top-left).
  function lineRay(t, kind) {
    let c = t.col, r = t.row;
    switch (kind) {
      case 'col': return { col: t.col, row: G.ROWS - 1, d: DIR.up };
      case 'row': return { col: 0, row: t.row, d: DIR.right };
      case 'diag': while (inB(c - 1, r + 1)) { c--; r++; } return { col: c, row: r, d: DIR.ur };
      case 'anti': while (inB(c + 1, r + 1)) { c++; r++; } return { col: c, row: r, d: DIR.ul };
      default: throw new Error('unknown beam line: ' + kind);
    }
  }
  // The column with the most enemies, aimed at its bottom enemy (ties: lower bottom enemy, then left) - like the
  // 'denseLane' unit aim. Used by beams without a target (powers). null = empty board.
  function denseLane(cs) {
    let best = null;
    for (let c = 0; c < G.COLS; c++) {
      let n = 0, low = -1;
      for (let r = 0; r < G.ROWS; r++) if (G.Board.get(cs.board, c, r)) { n++; low = r; }
      if (n && (!best || n > best.n || (n === best.n && low > best.row))) best = { n, col: c, row: low };
    }
    return best && { col: best.col, row: best.row };
  }
  // Prisms: cs.prisms = [{uid, col, row, on, turns}]. `on` = uid of the enemy carrying it (it moves with that enemy,
  // G.Combat.moveEnemy); when that enemy dies or leaves, the prism stays on the cell (on = null). `turns` = player
  // turns it lasts, counting the current one (ticked after units fire at the end of the turn).
  function prismMap(cs, frozen) {
    const m = new Map();
    for (const p of cs.prisms || []) { const k = p.col + ',' + p.row; if (!m.has(k)) m.set(k, { col: p.col, row: p.row, uid: p.uid }); }
    // time1 瞄准镜片 (E21): the locked enemy refracts like a prism
    if (cs.lock && cs.relics.indexOf('scope_lens') >= 0) {
      const e = G.Board.enemies(cs.board).find((x) => x.uid === cs.lock.uid);
      if (e && !m.has(e.col + ',' + e.row)) m.set(e.col + ',' + e.row, { col: e.col, row: e.row, uid: null, lock: true });
    }
    // ice_prism (frost combo): frozen enemies refract this beam too
    if (frozen) for (const e of G.Board.enemies(cs.board)) {
      const k = e.col + ',' + e.row;
      if (e.status.freeze > 0 && !m.has(k)) m.set(k, { col: e.col, row: e.row, uid: null, frozen: true });
    }
    return m;
  }
  // trace(cs, rays, {frozen, used}) -> {segs, refracts}. rays = [{col, row, d, gen?, from?}] (the first cell is part of
  // the ray). Breadth first: segs in the order the light reaches them; at = cells travelled from the beam's origin.
  function trace(cs, rays, o) {
    o = o || {};
    const pm = prismMap(cs, !!o.frozen);
    const used = new Set(o.used || []);
    const segs = [], refracts = [];
    const q = rays.map((r) => ({ col: r.col, row: r.row, d: r.d, gen: r.gen || 0, from: r.from || null, at: r.at || 0 }));
    while (q.length && segs.length < LASER.SEG_MAX) {
      const ray = q.shift();
      const [dc, dr] = RING[ray.d];
      const cells = [];
      let c = ray.col, r = ray.row, at = ray.at;
      while (inB(c, r)) {
        cells.push({ col: c, row: r, at });
        const k = c + ',' + r, p = pm.get(k);
        if (p && !used.has(k) && refracts.length < LASER.REFRACT_MAX) {
          used.add(k);
          refracts.push({ col: c, row: r, gen: ray.gen + 1, uid: p.uid, frozen: !!p.frozen, d: ray.d, at });
          for (const nd of [(ray.d + 1) % 8, (ray.d + 7) % 8]) {
            q.push({ col: c + RING[nd][0], row: r + RING[nd][1], d: nd, gen: ray.gen + 1, from: { col: c, row: r }, at: at + 1 });
          }
        }
        c += dc; r += dr; at++;
      }
      segs.push({ cells, d: ray.d, gen: ray.gen, from: ray.from, start: { col: ray.col, row: ray.row }, at: ray.at });
    }
    return { segs, refracts };
  }
  // Enemies on the traced segments, each once: {e, n (segments crossing it), gen (lowest), at (first arrival)}.
  function beamHits(cs, segs) {
    const map = new Map();
    for (const s of segs) for (const c of s.cells) {
      const e = G.Board.get(cs.board, c.col, c.row);
      if (!e) continue;
      let h = map.get(e.uid);
      if (!h) map.set(e.uid, (h = { e, n: 0, gen: s.gen, at: c.at }));
      h.n++;
      if (s.gen < h.gen) h.gen = s.gen;
      if (c.at < h.at) h.at = c.at;
    }
    return [...map.values()].sort((a, b) => a.at - b.at || b.e.row - a.e.row || a.e.col - b.e.col);
  }
  // The rays a beam effect starts with. from:'prisms' = every prism fires `dirs` (absolute: up, ur, right, ...) from the
  // cell next to it (its own cell is not hit and does not refract these rays). Otherwise `dirs` are lines through the
  // target (col / row / diag / anti); no target = the column with the most enemies.
  function beamRays(cs, eff, ctx) {
    const used = [];
    if (eff.from === 'prisms') {
      const rays = [];
      for (const p of cs.prisms || []) {
        used.push(p.col + ',' + p.row);
        for (const name of eff.dirs || ['up', 'down', 'left', 'right']) {
          const d = DIR[name];
          if (d == null) throw new Error('unknown beam direction: ' + name);
          rays.push({ col: p.col + RING[d][0], row: p.row + RING[d][1], d, from: { col: p.col, row: p.row }, at: 1 });
        }
      }
      return { rays, used };
    }
    if (eff.from === 'denseLanes') { // time1 (E18): the n columns with the most enemies, one column ray each
      const lanes = [];
      for (let c = 0; c < G.COLS; c++) {
        let n = 0;
        for (let r = 0; r < G.ROWS; r++) if (G.Board.get(cs.board, c, r)) n++;
        if (n) lanes.push({ col: c, n });
      }
      lanes.sort((a, b) => b.n - a.n || a.col - b.col);
      return { rays: lanes.slice(0, eff.n || 2).map((l) => lineRay({ col: l.col, row: G.ROWS - 1 }, 'col')), used };
    }
    const t = (ctx.target && inB(ctx.target.col, ctx.target.row)) ? ctx.target : denseLane(cs);
    if (!t) return { rays: [], used };
    return { rays: (eff.dirs || ['col']).map((k) => lineRay(t, k)), used };
  }
  // Everything a beam effect would do, without doing it (also the aiming preview of the battle UI).
  function planBeam(cs, eff, ctx) {
    const { rays, used } = beamRays(cs, eff, ctx || {});
    if (!rays.length) return null;
    const frozen = !!eff.refractFrozen;
    const tr = trace(cs, rays, { frozen, used });
    return { segs: tr.segs, refracts: tr.refracts, hits: beamHits(cs, tr.segs) };
  }
  // geometry for the renderer: segment ends in cell units (centre = integer), from the board edge / the prism centre
  // to the board edge
  function segGeom(s) {
    const [dc, dr] = RING[s.d];
    const a = s.from ? { c: s.from.col, r: s.from.row } : { c: s.start.col - dc * 0.5, r: s.start.row - dr * 0.5 };
    const last = s.cells.length ? s.cells[s.cells.length - 1] : null;
    const b = last ? { c: last.col + dc * 0.5, r: last.row + dr * 0.5 } : { c: a.c + dc * 0.5, r: a.r + dr * 0.5 };
    return { c0: a.c, r0: a.r, c1: b.c, r1: b.r, gen: s.gen, at: s.from ? s.at - 1 : s.at, len: s.cells.length, d: s.d };
  }

  // beam{dirs=['col'], amount, from?, refractFrozen?, status?, stacks?}: see above. Card beams (source 'card') spend all
  // the player's charge (cs.powers.charge): +charge damage on every enemy hit. Per hit: modifyBeam(ctx, info, amount)
  // with info = {gen, crossings, source, cardId}; the hit carries info.beam. onRefract(ctx, refract, info) per refraction.
  ops.beam = function (cs, eff, ctx) {
    if (exhausted(cs)) return;
    const amount = num(cs, eff, 'amount', ctx);
    const stacks = eff.status ? num(cs, eff, 'stacks', ctx, 1) : 0;
    const plan = planBeam(cs, eff, ctx);
    if (!plan) return;
    let bonus = 0;
    if (ctx.source === 'card' && cs.powers.charge > 0) {
      bonus = cs.powers.charge;
      delete cs.powers.charge;
      G.Combat.emit(cs, 'power', { power: 'charge', stacks: 0, spent: bonus });
    }
    const base = amount + bonus;
    G.Combat.emit(cs, 'beam', {
      segs: plan.segs.map(segGeom), amount: base, charge: bonus,
      refracts: plan.refracts.map((r) => ({ col: r.col, row: r.row, gen: r.gen, at: r.at, frozen: r.frozen })),
      hits: plan.hits.map((h) => ({ uid: h.e.uid, col: h.e.col, row: h.e.row, n: h.n, gen: h.gen, at: h.at })),
      source: ctx.source, unit: ctx.unit ? ctx.unit.uid : undefined,
    });
    const info0 = { source: ctx.source, cardId: ctx.card && ctx.card.id };
    for (const r of plan.refracts) {
      if (exhausted(cs)) break;
      G.Hooks.fire(cs, 'onRefract', { col: r.col, row: r.row, gen: r.gen, frozen: r.frozen }, info0);
    }
    const hc = Object.assign(hitCtx(ctx), { beam: true });
    // time1 热透镜 (E19) beam{heat, heatMax}: every burning enemy the light went through adds `heat` for the hits after it
    const heatK = eff.heat ? num(cs, eff, 'heat', ctx) : 0, heatMax = eff.heat ? num(cs, eff, 'heatMax', ctx, Infinity) : 0;
    let hot = 0;
    for (const h of plan.hits) {
      if (exhausted(cs)) break;
      if (!h.e.alive) continue;
      if (eff.status) G.Combat.applyStatus(cs, h.e, eff.status, stacks, hc);
      if (!h.e.alive) continue;
      const binfo = { gen: h.gen, crossings: h.n, source: ctx.source, cardId: ctx.card && ctx.card.id };
      if (eff.reflect) binfo.reflect = true; // time1 反射 (E17): 抛光镜面
      const burning = heatK > 0 && h.e.status.burn > 0;
      const d = Math.max(0, Math.floor(G.Hooks.reduce(cs, 'modifyBeam', base + hot, binfo)));
      G.Combat.dealDamage(cs, h.e, d, hc);
      if (burning) hot = Math.min(heatMax, hot + heatK);
    }
  };

  function addPrism(cs, at, turns) {
    if (!cs.prisms) cs.prisms = [];
    let p = cs.prisms.find((x) => (at.on != null ? x.on === at.on : (x.on == null && x.col === at.col && x.row === at.row)));
    if (p) {
      p.turns = Math.max(p.turns, turns);
      G.Combat.emit(cs, 'prism', { uid: p.uid, col: p.col, row: p.row, on: p.on, turns: p.turns, refresh: true });
      return p;
    }
    while (cs.prisms.length >= LASER.PRISM_MAX) { const old = cs.prisms.shift(); G.Combat.emit(cs, 'prismFade', { uid: old.uid }); }
    p = { uid: G.Combat.nextUid(cs), col: at.col, row: at.row, on: at.on != null ? at.on : null, turns };
    cs.prisms.push(p);
    G.Combat.emit(cs, 'prism', { uid: p.uid, col: p.col, row: p.row, on: p.on, turns: p.turns });
    return p;
  }
  // prism{area='single', turns=2, fixed?}: every enemy in the area carries a prism (refreshes one it already has);
  // fixed:true also puts prisms on the empty cells of the area. At most PRISM_MAX: the oldest goes first.
  ops.prism = function (cs, eff, ctx) {
    const turns = num(cs, eff, 'turns', ctx, 2);
    if (turns <= 0 || exhausted(cs)) return;
    const cells = G.Targeting.cells(cs, eff.area || 'single', ctx.target, ctx);
    const seen = new Set();
    for (const c of cells) {
      const k = c.col + ',' + c.row;
      if (seen.has(k)) continue;
      seen.add(k);
      const e = G.Board.get(cs.board, c.col, c.row);
      if (e) addPrism(cs, { on: e.uid, col: e.col, row: e.row }, turns);
      else if (eff.fixed) addPrism(cs, { on: null, col: c.col, row: c.row }, turns);
    }
  };
  // charge{n}: +n charge (cs.powers.charge, shown like a power); the next card beam spends it all (+charge per hit)
  ops.charge = function (cs, eff, ctx) {
    const n = num(cs, eff, 'n', ctx);
    if (!(n > 0)) return;
    cs.powers.charge = Math.min(99, (cs.powers.charge || 0) + n);
    G.Combat.emit(cs, 'power', { power: 'charge', stacks: cs.powers.charge, added: n });
  };
  sources.prisms = (cs) => (cs.prisms || []).length;
  sources.charge = (cs) => cs.powers.charge || 0;

  // engine glue (combat.js): a carried prism follows its enemy / stays behind on its cell; turn-end tick
  function followPrisms(cs, e) {
    if (!cs.prisms) return;
    for (const p of cs.prisms) if (p.on === e.uid) { p.col = e.col; p.row = e.row; }
  }
  function dropPrisms(cs, e) {
    if (!cs.prisms) return;
    for (const p of cs.prisms) if (p.on === e.uid) {
      p.on = null; p.col = e.col; p.row = e.row; // no event: the renderer drops it on the kill / silent kill
    }
  }
  function tickPrisms(cs) {
    if (!cs.prisms || !cs.prisms.length) return;
    for (const p of cs.prisms.slice()) {
      p.turns -= 1;
      if (p.turns <= 0) { cs.prisms.splice(cs.prisms.indexOf(p), 1); G.Combat.emit(cs, 'prismFade', { uid: p.uid }); }
    }
  }
  // Aiming preview (battle UI): the beams a card's effects would fire at `target`, with the card's own single / row / lane
  // prisms placed first (temporary, cs is left as it was). Random areas and pulls are not previewed. -> [{segs, hits}]
  function preview(cs, effects, target) {
    const keep = cs.prisms;
    cs.prisms = (keep || []).slice();
    const out = [];
    try {
      for (const ef of effects || []) {
        if (ef.op === 'prism') {
          const t = typeof ef.area === 'object' ? ef.area.type : (ef.area || 'single');
          if (t === 'random' || t === 'marked') continue;
          for (const c of G.Targeting.cells(cs, ef.area || 'single', target, {})) {
            const e = G.Board.get(cs.board, c.col, c.row);
            if (!e && !ef.fixed) continue;
            if (!cs.prisms.some((p) => p.col === c.col && p.row === c.row)) cs.prisms.push({ uid: -1, col: c.col, row: c.row, on: e ? e.uid : null, turns: 1 });
          }
        } else if (ef.op === 'beam') {
          const plan = planBeam(cs, ef, { target });
          if (plan) out.push({ segs: plan.segs.map(segGeom), refracts: plan.refracts.map((r) => ({ col: r.col, row: r.row })), hits: plan.hits.map((h) => ({ col: h.e.col, row: h.e.row })) });
        }
      }
    } finally { cs.prisms = keep; }
    return out;
  }
  G.Laser = { RING, DIR, LIMITS: LASER, lineRay, trace, beamHits, planBeam, segGeom, denseLane, addPrism, followPrisms, dropPrisms, tickPrisms, preview };

  ops.addPower = function (cs, eff, ctx) {
    if (!G.Data.powers[eff.power]) throw new Error('unknown power: ' + eff.power);
    const stacks = num(cs, eff, 'stacks', ctx, 1);
    cs.powers[eff.power] = (cs.powers[eff.power] || 0) + stacks;
    G.Combat.emit(cs, 'power', { power: eff.power, stacks: cs.powers[eff.power] });
  };

  ops.heal = function (cs, eff, ctx) {
    const amount = num(cs, eff, 'amount', ctx);
    const before = cs.hp;
    cs.hp = Math.min(cs.maxHp, cs.hp + amount);
    G.Combat.emit(cs, 'heal', { amount: cs.hp - before, hpAfter: cs.hp });
  };

  // selfDamage{amount, nonLethal?}: nonLethal never takes the player below 1 hp (0 left to lose -> nothing happens).
  ops.selfDamage = function (cs, eff, ctx) {
    let amount = num(cs, eff, 'amount', ctx);
    if (eff.nonLethal) amount = Math.min(amount, Math.max(0, cs.hp - 1));
    if (!(amount > 0)) return;
    const hp0 = cs.hp;
    cs.hp -= amount;
    G.Combat.emit(cs, 'playerHit', { amount, blocked: 0, hpAfter: Math.max(0, cs.hp), self: true });
    // runlog: a self-inflicted cost (献祭之火, 超载): the card (or relic) that took the last hp, for the battle report
    if (cs.hp <= 0 && G.Combat.noteDeath) {
      G.Combat.noteDeath(cs, { source: 'self', amount, dmg: amount, hp: hp0, block: cs.block,
        card: ctx && ctx.card && ctx.card.id, relic: ctx && ctx.ownerKind === 'relic' ? ctx.owner : null });
    }
    G.Combat.checkLost(cs);
  };

  G.Effects = {
    register(op, fn) { ops[op] = fn; },
    has(op) { return !!ops[op]; },
    list() { return Object.keys(ops); },
    run,
    value,
    num,
    overflowMul,
    registerValue(name, fn) { sources[name] = fn; },
    hasValue(name) { return !!sources[name.split(':')[0]]; },
    // Numeric parameter names per op (used by data validation).
    NUMERIC: ['amount', 'times', 'jumps', 'grow', 'stacks', 'n', 'mult', 'rows', 'atk', 'blockedDamage', 'steps', 'turns', 'r', 'mass', 'cap', 'chain', 'perCell', 'heat', 'heatMax', 'bossMul'],
  };

  // ---------- Cards ----------
  function deepClone(x) {
    if (Array.isArray(x)) return x.map(deepClone);
    if (x && typeof x === 'object') { const o = {}; for (const k in x) o[k] = deepClone(x[k]); return o; }
    return x;
  }
  // patch path: '0.amount', '1.amount.base' or the table style '[0].amount'
  function applyPatch(effects, path, v) {
    const parts = path.replace(/^\[(\d+)\]\.?/, '$1.').split('.').filter((p) => p !== '');
    let obj = effects;
    for (let i = 0; i < parts.length - 1; i++) {
      const key = /^\d+$/.test(parts[i]) ? Number(parts[i]) : parts[i];
      if (obj[key] == null || typeof obj[key] !== 'object') {
        if (i === 0) throw new Error('upgrade patch: no effect at ' + path);
        obj[key] = {};
      }
      obj = obj[key];
    }
    obj[parts[parts.length - 1]] = deepClone(v);
  }

  // resolve({id, upgraded, costCut?}) -> card data merged with its `upgrade` block. Never mutates G.Data.
  // daily-rules 减费: an instance with costCut costs that much less when its (upgraded) cost is >= the rule's costMin
  // (G.Data.dailyRules.b_discount.mod, 2): 2 -> 1, 3 -> 2; 0 / 1 cost unchanged.
  // upgrade = { cost?, text?, name?, exhaust?, ..., effects? (full replacement), patch?: {'0.amount': 9, '1.jumps': 3} }
  const ROMAN = ['Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ', 'Ⅴ', 'Ⅵ', 'Ⅶ', 'Ⅷ'];
  function costCutMin() {
    const r = G.Data.dailyRules && G.Data.dailyRules.b_discount;
    return (r && r.mod && r.mod.costMin) || 2;
  }
  G.Cards = {
    ROMAN,
    resolve(card) {
      const base = G.Data.cards[card.id];
      if (!base) throw new Error('unknown card: ' + card.id);
      const out = Object.assign({}, base);
      delete out.upgrade;
      if (card.upgraded && base.upgrade) {
        const up = base.upgrade;
        for (const k of Object.keys(up)) if (k !== 'patch') out[k] = up[k];
        if (up.patch) {
          out.effects = deepClone(up.effects || base.effects);
          for (const path of Object.keys(up.patch)) applyPatch(out.effects, path, up.patch[path]);
        }
      }
      // Name: the engine owns the "+" - an upgraded card is "<base name>+" with exactly one "+" (an upgrade.name is used as
      // its base); unupgraded cards keep their data name. The renderer shows `name` as is (playtest-1 G1 "打击++").
      if (card.upgraded && base.upgrade) out.name = String(base.upgrade.name || base.name).replace(/\+*$/, '') + '+';
      // ns1a 演化弹头: `evolve` = [{effects, text, target?}] per level; an in-combat instance carries `evo` (the level).
      // Out of combat ({id, upgraded} only) it is level 1 with no suffix (top-level text / effects are level 1).
      if (out.evolve) {
        out.maxLevel = out.evolve.length;
        out.level = 1;
        if (card.evo != null) {
          const lvl = Math.max(1, Math.min(out.evolve.length, Math.floor(card.evo) || 1));
          const L = out.evolve[lvl - 1];
          out.level = lvl;
          out.effects = L.effects;
          out.text = L.text;
          if (L.target) out.target = L.target;
          out.name = out.name + ROMAN[lvl - 1];
        }
      }
      if (card.held) out.held = card.held; // time1 (E8): turns this instance was kept in hand (蓄雷)
      if (card.costCut && typeof out.cost === 'number' && out.cost >= costCutMin()) out.cost -= card.costCut;
      out.upgraded = !!card.upgraded;
      return out;
    },
    canUpgrade(card) {
      const base = G.Data.cards[card.id];
      return !!(base && base.upgrade && !card.upgraded);
    },
    deepClone,
  };
})();
