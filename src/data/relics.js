// Relics (docs/content/relics.md) and powers (docs/content/cards.md §7). Units live in cards.js.
// Hooks: fn(ctx, ...args); ctx = { cs, rng, stacks, id, kind, relicState, emit, run(effects, target?), flash, perTurn, perTurnUid }.
(function () {
  const R = G.Data.relics, P = G.Data.powers;
  const POS = (e) => ({ col: e.col, row: e.row });
  // balance-4: the kill rewards (killing_rhythm, harvest, combo_counter, reaper_scythe, cracked_ice) no longer check the
  // phase: energy / draw outside the player phase go to cs.carry and land at the next player turn start (effects.js).
  // explosion centred on a dead enemy's cell: explode event (8 surrounding cells) first, then the effects
  function explode(ctx, e, effects) {
    const at = POS(e);
    const cells = G.Targeting.cells(ctx.cs, 'splash', at).filter((c) => c.col !== at.col || c.row !== at.row);
    ctx.emit('explode', { col: at.col, row: at.row, cells });
    ctx.run(effects, at);
  }
  function relic(r) { R[r.id] = r; }
  function power(p) { P[p.id] = p; }

  // ================= powers: neutral (cards.md §6 / §7) =================
  power({
    id: 'killing_rhythm', name: '杀戮节奏', text: '每 4 杀得 1 能量（每回合最多 3），回合外顺延。',
    hooks: {
      onKill(ctx) {
        if (ctx.cs.combo % 4 !== 0) return; // balance-4: kills outside the player turn count too (energy carries over)
        let n = 0;
        while (n < ctx.stacks && ctx.perTurn(3)) n++; // min(stacks, what is left of the 3 per turn)
        if (n) ctx.run([{ op: 'energy', n }]);
      },
    },
  });
  power({
    id: 'harvest', name: '收割', text: '每 3 杀抽 1 张，每回合限 4，可叠加，回合外顺延。',
    // m5c (player-approved): stacks now count - every 3rd kill draws `stacks` cards, at most 4 + 2 x (stacks - 1) a turn
    hooks: {
      onKill(ctx) {
        if (ctx.cs.combo % 3 !== 0) return;
        const cap = 4 + 2 * (ctx.stacks - 1);
        let n = 0;
        while (n < ctx.stacks && ctx.perTurn(cap)) n++; // min(stacks, what is left of this turn's cap)
        if (n) ctx.run([{ op: 'draw', n }]);
      },
    },
  });
  power({
    id: 'echo', name: '回响', text: '下一张攻击牌额外结算一次。',
    hooks: {
      // replays through ctx.run: not a card play (no onCardPlayed, no cardsPlayed count)
      onCardPlayed(ctx, card, target) {
        if (card.type !== 'attack') return;
        ctx.run(card.effects, target);
        const cs = ctx.cs;
        cs.powers.echo = (cs.powers.echo || 0) - 1;
        if (cs.powers.echo <= 0) delete cs.powers.echo;
        ctx.emit('power', { power: 'echo', stacks: cs.powers.echo || 0 });
      },
    },
  });
  power({
    id: 'chain_explosion', name: '连锁爆破', text: '任何敌人死亡时爆炸，周围 8 格受 4 伤害。',
    hooks: { onKill(ctx, e) { explode(ctx, e, [{ op: 'damage', area: 'splash', amount: 4 * ctx.stacks, fx: 'none' }]); } },
  });
  power({
    id: 'overload_core', name: '过载核心', text: '每回合开始获得 1 点能量。',
    hooks: { onTurnStart(ctx) { ctx.run([{ op: 'energy', n: ctx.stacks }]); } },
  });

  // ================= relics: neutral (relics.md §1) =================
  relic({
    id: 'combo_counter', name: '连杀计数器', rarity: 'common', school: 'neutral', text: '每回合第 5 次击杀时获得 1 能量，回合外顺延。',
    hooks: { onKill(ctx) { if (ctx.cs.combo >= 5 && ctx.perTurn(1)) ctx.run([{ op: 'energy', n: 1 }]); } },
  });
  relic({
    id: 'tactics_manual', name: '战术手册', rarity: 'common', school: 'neutral', text: '每场战斗第 1 回合多抽 2 张。',
    hooks: { onTurnStart(ctx) { if (ctx.cs.turn === 1) ctx.run([{ op: 'draw', n: 2 }]); } },
  });
  relic({
    id: 'force_field', name: '力场发生器', rarity: 'common', school: 'neutral', text: '回合开始时若有敌人贴脸，获得 4 格挡。',
    hooks: {
      onTurnStart(ctx) {
        if (G.Combat.enemies(ctx.cs).some((e) => e.row === G.ROWS - 1)) ctx.run([{ op: 'block', amount: 4 }]);
      },
    },
  });
  relic({
    id: 'neon_heart', name: '霓虹心脏', rarity: 'common', school: 'neutral', text: '每击杀 12 个敌人，回复 2 生命。', counter: 0,
    hooks: {
      onKill(ctx) {
        ctx.relicState.neon_heart = (ctx.relicState.neon_heart || 0) + 1;
        if (ctx.relicState.neon_heart % 12 === 0 && ctx.perTurn(3)) ctx.run([{ op: 'heal', amount: 2 }]);
      },
    },
  });
  relic({
    id: 'spare_battery', name: '备用电池', rarity: 'uncommon', school: 'neutral', text: '每场战斗第 1 回合多 2 能量。',
    hooks: { onTurnStart(ctx) { if (ctx.cs.turn === 1) ctx.run([{ op: 'energy', n: 2 }]); } },
  });
  relic({
    id: 'reaper_scythe', name: '死神镰刀', rarity: 'uncommon', school: 'neutral', text: '每 6 杀抽 1 张（每回合最多 3），回合外顺延。',
    hooks: {
      onKill(ctx) { if (ctx.cs.combo % 6 === 0 && ctx.perTurn(3)) ctx.run([{ op: 'draw', n: 1 }]); },
    },
  });
  relic({
    id: 'chain_detonator', name: '连锁雷管', rarity: 'rare', school: 'neutral', text: '每回合第一个死亡的敌人爆炸，周围受 8 伤害。',
    hooks: { onKill(ctx, e) { if (ctx.perTurn(1)) explode(ctx, e, [{ op: 'damage', area: 'splash', amount: 8, fx: 'none' }]); } },
  });

  // ================= relics: boss (relics.md §2) =================
  relic({
    id: 'obsidian_core', name: '黑曜核心', rarity: 'boss', school: 'neutral', text: '每回合多 1 能量。开战失去 2 生命并多抽 2 张。',
    hooks: {
      // balance-2 rework: +1 energy every turn, +2 cards on turn 1; the price is 2 hp per combat (never below 1 hp)
      onTurnStart(ctx) { ctx.run(ctx.cs.turn === 1 ? [{ op: 'energy', n: 1 }, { op: 'draw', n: 2 }] : [{ op: 'energy', n: 1 }]); },
      onCombatStart(ctx) { if (ctx.cs.hp > 1) ctx.run([{ op: 'selfDamage', amount: 2, nonLethal: true }]); },
    },
  });
  relic({
    id: 'twin_codex', name: '双生法典', rarity: 'boss', school: 'neutral', text: '每回合多抽 1 张。',
    hooks: { onTurnStart(ctx) { ctx.run([{ op: 'draw', n: 1 }]); } },
  });
  relic({
    id: 'eye_of_storm', name: '风暴之眼', rarity: 'boss', school: 'neutral', text: '每回合第一张攻击牌额外结算一次。',
    hooks: {
      // the replay is not a card play (no onCardPlayed)
      onCardPlayed(ctx, card, target) { if (card.type === 'attack' && ctx.perTurn(1)) ctx.run(card.effects, target); },
    },
  });

  // ---- balance-2 boss relics (relics.md §2): 2 neutral + 1 per school ----
  relic({
    id: 'twin_reactor', name: '双子反应堆', rarity: 'boss', school: 'neutral', text: '每回合第一张能力牌额外结算一次。',
    hooks: { onCardPlayed(ctx, card, target) { if (card.type === 'power' && ctx.perTurn(1)) ctx.run(card.effects, target); } },
  });
  relic({
    id: 'elemental_prism', name: '元素棱镜', rarity: 'boss', school: 'neutral', text: '回合开始：随机 3 个敌人感电、燃烧、冻结各 1 层。',
    hooks: {
      onTurnStart(ctx) {
        ctx.run(['shock', 'burn', 'freeze'].map((status) => ({ op: 'status', area: { type: 'random', n: 3, unique: true }, status, stacks: 1 })));
      },
    },
  });
  relic({
    id: 'storm_capacitor', name: '雷霆电容', rarity: 'boss', school: 'lightning', text: '闪电多命中 1 个敌人；首领的感电上限 +4。',
    hooks: {
      modifyChain(ctx, info, jumps) { return jumps + 1; }, // balance-3: +2 -> +1
      // m5c: lightning's own answer to the boss shock cap (4): +4 on every enemy that has a cap, from the start of the combat
      onCombatReady(ctx) { for (const e of G.Combat.enemies(ctx.cs)) if (e.shockCap != null) e.shockCap += 4; },
    },
  });
  relic({
    id: 'cinder_crown', name: '余烬王冠', rarity: 'boss', school: 'fire', text: '回合结束时，燃烧的敌人受层数一半的伤害。',
    hooks: { onTurnEnd(ctx) { ctx.run([{ op: 'detonate', area: { type: 'marked', status: 'burn' }, status: 'burn', mult: 0.5 }]); } },
  });
  relic({
    id: 'glacier_heart', name: '冰川之心', rarity: 'boss', school: 'frost', text: '碎裂伤害 +25%，并冻结周围 1 层。',
    hooks: {
      modifyShatter(ctx, e, amount) { return Math.floor(amount * 1.25); },
      onKill(ctx, e) { if (e.status.freeze > 0) ctx.run([{ op: 'status', area: 'splash', status: 'freeze', stacks: 1, fx: 'none' }], POS(e)); },
    },
  });
  relic({
    id: 'forge_heart', name: '熔炉之心', rarity: 'boss', school: 'mech', text: '单位击杀敌人时，周围 8 格获得 2 层燃烧。',
    hooks: { onKill(ctx, e, info) { if (info && info.source === 'unit') ctx.run([{ op: 'status', area: 'splash', status: 'burn', stacks: 2, fx: 'none' }], POS(e)); } },
  });

  // ---- balance-2 cross-school powers (cards.md §7) ----
  power({
    id: 'cold_fracture', name: '超导击穿', text: '闪电命中冻结的敌人时，伤害翻倍。',
    // "闪电" = any chain op (cards, tesla tower, storm core, tesla coil): info.chain
    hooks: { modifyDamage(ctx, e, amount, info) { return info && info.chain && e.status.freeze > 0 ? amount * (1 + ctx.stacks) : amount; } },
  });
  power({
    id: 'ember_recycle', name: '余烬回收', text: '燃烧的敌人死亡时单位攻击 +1（每回合最多 1）。',
    hooks: { onKill(ctx, e) { if (e.status.burn > 0 && ctx.cs.units.length && ctx.perTurn(ctx.stacks)) ctx.run([{ op: 'unitBuff', atk: 1 }]); } },
  });
  power({
    id: 'catalyst', name: '催化剂', text: '身上有 2 种以上状态的敌人受伤 +50%。',
    hooks: {
      modifyDamage(ctx, e, amount) {
        const kinds = ['burn', 'freeze', 'shock', 'weak'].filter((k) => e.status[k] > 0).length;
        return kinds >= 2 ? Math.floor(amount * (1 + 0.5 * ctx.stacks)) : amount;
      },
    },
  });

  // ================= lightning: powers (cards.md §7) and relics (relics.md §3) =================
  power({
    id: 'high_voltage', name: '高压电网', text: '每回合第 1 张雷电牌：全场各 +1 感电。',
    hooks: {
      // the card itself counts; echo / eye_of_storm replays are not plays (no onCardPlayed)
      onCardPlayed(ctx, card) {
        if (card.school === 'lightning' && ctx.perTurn(1)) ctx.run([{ op: 'status', area: 'all', status: 'shock', stacks: ctx.stacks }]);
      },
    },
  });
  power({
    id: 'storm_cloud', name: '雷云', text: '每回合结束，随机落下 2 道雷，每道 3 伤害。',
    hooks: { onTurnEnd(ctx) { ctx.run([{ op: 'damage', area: { type: 'random', n: ctx.stacks }, amount: 3 }]); } },
  });
  power({
    id: 'storm_core', name: '雷暴核心', text: '敌人死亡时放闪电：4 伤害，命中 2 个敌人。',
    // starts from the (now empty) death cell -> nearest enemy; both phases
    hooks: { onKill(ctx, e) { ctx.run([{ op: 'chain', jumps: ctx.stacks, amount: 4 }], POS(e)); } },
  });

  relic({
    id: 'conductive_gloves', name: '导电手套', rarity: 'common', school: 'lightning', text: '你施加感电时，额外 +1 层。',
    hooks: {
      // direct +1 (no ctx.run, so no further onStatusApplied)
      onStatusApplied(ctx, e, status, stacks) {
        if (status !== 'shock' || !(stacks > 0) || !e.alive) return;
        if (e.shockCap != null && e.status.shock >= e.shockCap) return; // boss shockCap (qa 平衡请求 1)
        e.status.shock += 1;
        ctx.flash();
        ctx.emit('status', { uid: e.uid, status: 'shock', stacks: e.status.shock, added: 1 });
      },
    },
  });
  relic({
    id: 'tesla_coil', name: '特斯拉线圈', rarity: 'common', school: 'lightning', text: '每回合第一张雷电牌后，闪电 3 伤害命中 4 个敌人。',
    hooks: {
      onCardPlayed(ctx, card) {
        if (card.school === 'lightning' && ctx.perTurn(1)) ctx.run([{ op: 'chain', jumps: 3, amount: 3 }], null);
      },
    },
  });
  relic({
    id: 'cloud_seeder', name: '雷云播种器', rarity: 'uncommon', school: 'lightning', text: '每回合结束，随机落下 4 道雷，每道 2 伤害。',
    hooks: { onTurnEnd(ctx) { ctx.run([{ op: 'damage', area: { type: 'random', n: 4 }, amount: 2 }]); } },
  });
  relic({
    id: 'superconductor', name: '超导体', rarity: 'rare', school: 'lightning', text: '敌人被冻结时，同时获得 2 层感电。',
    hooks: {
      onStatusApplied(ctx, e, status, stacks) {
        if (status === 'freeze' && stacks > 0 && e.alive) ctx.run([{ op: 'status', area: 'single', status: 'shock', stacks: 2 }], POS(e));
      },
    },
  });

  // ================= fire: powers (cards.md §7) and relics (relics.md §4) =================
  power({
    id: 'accelerant', name: '助燃剂', text: '敌人每次被施加燃烧，额外 +1 层。',
    hooks: {
      // direct add (no ctx.run, so no further onStatusApplied)
      onStatusApplied(ctx, e, status, stacks) {
        if (status !== 'burn' || !(stacks > 0) || !e.alive) return;
        e.status.burn += ctx.stacks;
        ctx.emit('status', { uid: e.uid, status: 'burn', stacks: e.status.burn, added: ctx.stacks });
      },
    },
  });
  power({
    id: 'inferno', name: '炼狱', text: '燃烧的敌人死亡时爆炸，把伤害和燃烧传给周围。',
    hooks: {
      onKill(ctx, e) {
        const b = e.status.burn; // value at the moment of death
        if (!(b > 0)) return;
        explode(ctx, e, [
          { op: 'damage', area: 'splash', amount: b + 3 * ctx.stacks, fx: 'none' },
          { op: 'status', area: 'splash', status: 'burn', stacks: 1 + ctx.stacks, fx: 'none' },
        ]);
      },
    },
  });

  relic({
    id: 'tinder_jar', name: '火种罐', rarity: 'common', school: 'fire', text: '每回合开始，随机 3 个敌人各 2 层燃烧。',
    hooks: { onTurnStart(ctx) { ctx.run([{ op: 'status', area: { type: 'random', n: 3, unique: true }, status: 'burn', stacks: 2 }]); } },
  });
  relic({
    id: 'warm_charm', name: '余温护符', rarity: 'common', school: 'fire', text: '燃烧的敌人死亡时获得 1 格挡（每回合最多 8）。',
    hooks: { onKill(ctx, e) { if (e.status.burn > 0 && ctx.perTurn(8)) ctx.run([{ op: 'block', amount: 1 }]); } },
  });
  relic({
    id: 'everburn_core', name: '永燃之芯', rarity: 'uncommon', school: 'fire', text: '每回合开始，所有燃烧的敌人燃烧 +1。',
    hooks: { onTurnStart(ctx) { ctx.run([{ op: 'status', area: { type: 'marked', status: 'burn' }, status: 'burn', stacks: 1 }]); } },
  });
  relic({
    id: 'phoenix_plume', name: '凤凰尾羽', rarity: 'rare', school: 'fire', text: '燃烧的敌人死亡时，周围 8 格获得 2 层燃烧。',
    hooks: { onKill(ctx, e) { if (e.status.burn > 0) ctx.run([{ op: 'status', area: 'splash', status: 'burn', stacks: 2 }], POS(e)); } },
  });

  // ================= frost: powers (cards.md §7) and relics (relics.md §5) =================
  power({
    id: 'brittle', name: '冰脆', text: '对冻结敌人的伤害 +50%。',
    // every damage source (cards, units, triggers, burn, explosions, push collisions); after the shock bonus (G11)
    hooks: { modifyDamage(ctx, e, amount) { return e.status.freeze > 0 ? Math.floor(amount * (1 + 0.5 * ctx.stacks)) : amount; } },
  });
  power({
    id: 'eternal_winter', name: '永冬', text: '每回合开始，随机 2 个敌人冻结 1 层。',
    hooks: { onTurnStart(ctx) { ctx.run([{ op: 'status', area: { type: 'random', n: ctx.stacks, unique: true }, status: 'freeze', stacks: 1 }]); } },
  });
  power({
    id: 'shatter', name: '碎冰', text: '碎裂会冻结周围 1 层，伤害 +3。',
    // base rule (G.Combat shatter): a frozen enemy that dies hits the 8 cells around it. This power freezes them first
    // (onKill runs before the shatter damage, so brittle applies and the chain goes on) and adds its stacks as damage.
    hooks: {
      onKill(ctx, e) { if (e.status.freeze > 0) ctx.run([{ op: 'status', area: 'splash', status: 'freeze', stacks: 1, fx: 'none' }], POS(e)); },
      modifyShatter(ctx, e, amount) { return amount + ctx.stacks; },
    },
  });

  power({
    id: 'rime_armor', name: '霜甲', text: '回合开始冻结攻击者；冻住敌人各给 1 格挡（至多 4）。',
    // balance-4: cs.lastAttackers = the enemies that attacked the player in the last enemy turn (blocked or not). Applied at
    // the player turn start, not at the hit: the enemy-turn decay would take a fresh 1-stack freeze straight back to 0.
    // A boss (freeze resist 2) or a thaw-guarded attacker is chilled instead (G.Balance.frostChill).
    // m5b (player feedback: frost is rarely hit, so the old power rarely did anything): afterwards +1 block per frozen
    // enemy on the board (the attackers it just froze count), at most 4 per stack.
    hooks: {
      onTurnStart(ctx) {
        const uids = (ctx.cs.lastAttackers || []).slice();
        for (const e of G.Combat.enemies(ctx.cs)) {
          if (e.alive && uids.indexOf(e.uid) >= 0) ctx.run([{ op: 'status', area: 'single', status: 'freeze', stacks: ctx.stacks }], POS(e));
        }
        const n = Math.min(4, G.Combat.enemies(ctx.cs).filter((e) => e.status.freeze > 0).length) * ctx.stacks;
        if (n > 0) ctx.run([{ op: 'block', amount: n }]);
      },
    },
  });

  // 'front' = largest row; ties: closest to column 2, then smaller col (cards.md §5.1)
  function frontEnemy(cs) {
    let best = null;
    for (const e of G.Combat.enemies(cs)) {
      if (!best || e.row > best.row || (e.row === best.row && (Math.abs(e.col - 2) < Math.abs(best.col - 2)
        || (Math.abs(e.col - 2) === Math.abs(best.col - 2) && e.col < best.col)))) best = e;
    }
    return best;
  }
  relic({
    id: 'frost_crystal', name: '霜晶', rarity: 'common', school: 'frost', text: '每回合开始，冻结离你最近的敌人 2 层。',
    hooks: {
      onTurnStart(ctx) {
        const e = frontEnemy(ctx.cs);
        if (e) ctx.run([{ op: 'status', area: 'single', status: 'freeze', stacks: 2 }], POS(e));
      },
    },
  });
  relic({
    id: 'glacial_mail', name: '冰川铠甲', rarity: 'common', school: 'frost', text: '每冻结一个敌人获得 1 格挡（每回合最多 3）。',
    hooks: { onStatusApplied(ctx, e, status, stacks) { if (status === 'freeze' && stacks > 0 && ctx.perTurn(3)) ctx.run([{ op: 'block', amount: 1 }]); } },
  });
  relic({
    id: 'cracked_ice', name: '裂冰', rarity: 'uncommon', school: 'frost', text: '冻结敌人死亡时抽 1 张（每回合最多 2），回合外顺延。',
    hooks: { onKill(ctx, e) { if (e.status.freeze > 0 && ctx.perTurn(2)) ctx.run([{ op: 'draw', n: 1 }]); } },
  });
  relic({
    id: 'steam_burst', name: '蒸汽爆炸', rarity: 'rare', school: 'frost', text: '冻结燃烧的敌人或点燃冻结的敌人时，造成 8 伤害。',
    hooks: {
      onStatusApplied(ctx, e, status, stacks) {
        if (!(stacks > 0) || !e.alive) return;
        const hit = (status === 'freeze' && e.status.burn > 0) || (status === 'burn' && e.status.freeze > 0);
        if (hit && ctx.perTurnUid(e.uid)) ctx.run([{ op: 'damage', area: 'single', amount: 8 }], POS(e));
      },
    },
  });

  // ================= mech: powers (cards.md §7) and relics (relics.md §6) =================
  power({
    id: 'assembly_line', name: '装配线', text: '每回合开始，召唤 1 架火花无人机。',
    // balance-2 round 4: no drone when the card is played any more (first drone = next turn start)
    hooks: { onTurnStart(ctx) { ctx.run([{ op: 'summon', unit: 'spark_drone', n: ctx.stacks }]); } },
  });
  power({
    id: 'incendiary_rounds', name: '燃烧弹药', text: '单位命中的敌人获得 1 层燃烧。',
    hooks: {
      onDamage(ctx, e, amount, info) {
        if (info && info.source === 'unit' && e.alive) ctx.run([{ op: 'status', area: 'single', status: 'burn', stacks: ctx.stacks }], POS(e));
      },
    },
  });
  power({
    id: 'overclock', name: '超频协议', text: '每回合结束，所有单位多开火 1 轮。',
    // the engine's normal turn-end volley follows
    hooks: { onTurnEnd(ctx) { ctx.run([{ op: 'unitsFire', times: ctx.stacks }]); } },
  });

  relic({
    id: 'spare_parts', name: '备用零件', rarity: 'common', school: 'mech', text: '每场战斗开始时召唤 1 架火花无人机。',
    hooks: { onCombatStart(ctx) { ctx.run([{ op: 'summon', unit: 'spark_drone', n: 1 }]); } },
  });
  relic({
    id: 'scrap_magnet', name: '废铁磁铁', rarity: 'common', school: 'mech', text: '单位击杀敌人时获得 1 格挡（每回合最多 6）。',
    hooks: { onKill(ctx, e, info) { if (info && info.source === 'unit' && ctx.perTurn(6)) ctx.run([{ op: 'block', amount: 1 }]); } },
  });
  relic({
    id: 'emergency_battery', name: '应急电源', rarity: 'uncommon', school: 'mech', text: '回合开始时若至少有 4 个单位，获得 1 能量。',
    hooks: { onTurnStart(ctx) { if (ctx.cs.units.length >= 4) ctx.run([{ op: 'energy', n: 1 }]); } },
  });
  relic({
    id: 'adaptive_fcs', name: '自适应火控', rarity: 'rare', school: 'mech', text: '每打出一张机械牌，单位攻击 +1（每回合最多 3）。',
    hooks: { onCardPlayed(ctx, card) { if (card.school === 'mech' && ctx.perTurn(3)) ctx.run([{ op: 'unitBuff', atk: 1 }]); } },
  });

  // ================= gravity (m5a): powers (cards.md §7) and relics (relics.md §8) =================
  power({
    id: 'high_gravity', name: '高重力', text: '所有互撞伤害 +1。',
    hooks: { modifyCollide(ctx, info, dmg) { return dmg + ctx.stacks; } },
  });
  power({
    id: 'event_horizon', name: '事件视界', text: '每回合结束，最密集处放奇点并塌缩 5 起（至多 20）。',
    // onTurnEnd runs before the well tick, so this 1-turn well pulls twice and collapses in the same turn end
    hooks: { onTurnEnd(ctx) { ctx.run([{ op: 'well', turns: 1, r: 1, blockedDamage: 1, amount: 5 * ctx.stacks, mass: 1, cap: 20 * ctx.stacks }]); } },
  });

  relic({
    id: 'lodestone', name: '磁石', rarity: 'common', school: 'gravity', text: '回合开始：最密集处周围的敌人撞向中心，互撞 1。',
    hooks: { onTurnStart(ctx) { ctx.run([{ op: 'pull', area: 'splash', blockedDamage: 1 }]); } },
  });
  relic({
    id: 'impact_plating', name: '撞击装甲', rarity: 'common', school: 'gravity', text: '每次互撞获得 1 格挡（每回合最多 3）。', // balance-2 round 2: cap 5 -> 3 (like 冰川铠甲)
    hooks: { onCollide(ctx) { if (ctx.perTurn(3)) ctx.run([{ op: 'block', amount: 1 }]); } },
  });
  relic({
    id: 'accretion_disk', name: '吸积盘', rarity: 'uncommon', school: 'gravity', text: '奇点与黑洞的塌缩伤害 +50%。',
    hooks: { modifyCollapse(ctx, well, amount) { return Math.floor(amount * 1.5); } },
  });
  relic({
    id: 'dark_matter', name: '暗物质', rarity: 'rare', school: 'gravity', text: '敌人死亡时周围敌人吸向该格，互撞 1（每回合 6 次）。',
    hooks: {
      onKill(ctx, e) { if (ctx.perTurn(6)) ctx.run([{ op: 'pull', area: 'splash', blockedDamage: 1 }], POS(e)); },
    },
  });
  relic({
    id: 'graviton_heart', name: '引力之心', rarity: 'boss', school: 'gravity', text: '所有互撞伤害翻倍。',
    hooks: { modifyCollide(ctx, info, dmg) { return dmg * 2; } },
  });

  // ================= laser (m5b): powers (cards.md §7, §11) and relics (relics.md §9) =================
  // charge is shown like a power (cs.powers.charge); it has no hooks: the next card beam spends it (effects.js ops.beam)
  power({ id: 'charge', name: '充能', text: '下一张光束牌：每个命中 +层数伤害，然后清零。', hooks: {} });
  power({
    id: 'photon_reactor', name: '光子反应堆', text: '每回合开始获得 5 充能。',
    hooks: { onTurnStart(ctx) { ctx.run([{ op: 'charge', n: 5 * ctx.stacks }]); } },
  });
  power({
    id: 'laser_matrix', name: '激光矩阵', text: '每回合结束，向敌人最多的列发射 12 伤害光束。',
    // no target: the beam goes up the column with the most enemies (G.Laser.denseLane); it refracts at prisms
    hooks: { onTurnEnd(ctx) { ctx.run([{ op: 'beam', dirs: ['col'], amount: 12 * ctx.stacks }]); } },
  });

  // ================= ns1a 新奇牌 powers (docs/design/ns1a.md) =================
  power({
    id: 'holo_mirror', name: '全息投影', text: '下张单格/单列牌在镜像处再结算一次（中间列不算）。',
    hooks: {
      // one stack per eligible card (like echo); the middle column and ineligible cards keep the stack. The mirrored pass
      // is not a card play (no onCardPlayed / cardsPlayed); ctx.mirror stops it from moving an existing lock.
      onCardPlayed(ctx, card, target) {
        if (card.type === 'power' || !target || (card.target !== 'cell' && card.target !== 'lane')) return;
        const mc = G.COLS - 1 - target.col;
        if (mc === target.col) return;
        const cs = ctx.cs, to = { col: mc, row: target.row };
        cs.powers.holo_mirror = (cs.powers.holo_mirror || 0) - 1;
        if (cs.powers.holo_mirror <= 0) delete cs.powers.holo_mirror;
        ctx.emit('power', { power: 'holo_mirror', stacks: cs.powers.holo_mirror || 0 });
        ctx.emit('mirror', { from: { col: target.col, row: target.row }, to, card: { id: card.id, upgraded: !!card.upgraded }, kind: card.target });
        G.Effects.run(cs, card.effects, { target: to, card: null, source: 'trigger', owner: 'holo_mirror', ownerKind: 'power', mirror: true });
      },
    },
  });
  power({
    id: 'overflow', name: '溢流', text: '单体牌击杀：溢出+满血同列后传，每多 1 层 +50%。',
    // only kills by a played point-cell card's single-target damage (info.single) or by a carry (info.overflow = depth);
    // ovf1: stacks multiply every hop (G.Effects.overflowMul: x1 / x1.5 / x2 / x2.5 cap, G.Balance.overflow)
    hooks: {
      // balance-2 round 2 (rule 2'): the carry = overkill + the victim's max hp x G.Balance.overflow.killShare, also for a
      // kill with no overkill; carry kills pass on the same way (their own overkill + their own max hp)
      onKill(ctx, e, info) {
        if (!info || !(info.single || info.overflow)) return;
        const B = (G.Balance && G.Balance.overflow) || {};
        const share = typeof B.killShare === 'number' ? B.killShare : 0;
        const amount = Math.max(0, info.overkill || 0) + Math.floor((e.maxHp || 0) * share + 1e-9);
        if (!(amount > 0)) return;
        ctx.run([{ op: 'overflow', amount, depth: info.overflow || 0, stacks: ctx.stacks }], POS(e));
      },
    },
  });
  power({
    id: 'plasma_ignition', name: '等离子点火', text: '燃烧又感电的敌人死亡：闪电命中 3 个，伤害=燃烧层数。',
    // hits = 2 + stacks; damage = burn at the moment of death, each hit capped (G.Balance.plasmaCap); 8 triggers a turn
    hooks: {
      onKill(ctx, e) {
        const b = e.status.burn;
        if (!(b > 0) || !(e.status.shock > 0) || !ctx.perTurn(8)) return;
        const cap = (G.Balance && G.Balance.plasmaCap) || 20;
        ctx.run([{ op: 'chain', jumps: 1 + ctx.stacks, amount: b, cap, fx: 'plasma' }], POS(e));
      },
    },
  });

  relic({
    id: 'focusing_lens', name: '聚光透镜', rarity: 'common', school: 'laser', text: '被多道光束同时穿过的敌人，每多 1 道 +3 伤害。',
    hooks: { modifyBeam(ctx, info, amount) { return amount + 3 * Math.max(0, (info.crossings || 1) - 1); } },
  });
  relic({
    id: 'charge_crystal', name: '储能晶体', rarity: 'common', school: 'laser', text: '回合开始获得 1 充能。',
    hooks: { onTurnStart(ctx) { ctx.run([{ op: 'charge', n: 1 }]); } },
  });
  relic({
    id: 'mirror_shard', name: '碎镜', rarity: 'uncommon', school: 'laser', text: '回合开始：最前面的敌人成为棱镜（1 回合）。',
    hooks: {
      onTurnStart(ctx) {
        // front: the lowest row, then closest to the middle column, then left (cards.md §5.1 'front')
        let best = null;
        for (const e of G.Board.enemies(ctx.cs.board)) {
          if (!best || e.row > best.row || (e.row === best.row && Math.abs(e.col - 2) < Math.abs(best.col - 2))) best = e;
        }
        if (best) ctx.run([{ op: 'prism', turns: 1 }], POS(best));
      },
    },
  });
  relic({
    id: 'afterimage', name: '残影', rarity: 'rare', school: 'laser', text: '光束击杀处留下棱镜（1 回合，每回合 4 次）。',
    hooks: { onKill(ctx, e, info) { if (info && info.beam && ctx.perTurn(4)) ctx.run([{ op: 'prism', turns: 1, fixed: true }], POS(e)); } },
  });
  relic({
    id: 'prism_heart', name: '棱镜之心', rarity: 'boss', school: 'laser', text: '折射出的光束伤害翻倍。',
    hooks: { modifyBeam(ctx, info, amount) { return info.gen > 0 ? amount * 2 : amount; } },
  });

  // ================= time1: new-skills v2.1 (docs/design/new-skills.md §3-§5); engine in src/engine/time.js =================
  const T = G.Time;
  // ---- powers: 时间 ----
  power({
    id: 'time_tear', name: '时间撕裂', text: '牌的倒带每 1 格造成层数点伤害，推不动也算。',
    hooks: {
      // 平衡调整第 1 轮: a card's 倒带 counts the rows on the card for every enemy it reaches (blocked, immune and bosses
      // too); 怀表 / 钟摆 (no card) still count the cells really moved
      onRewind(ctx, e, moved, passed, info) { if (!(info && info.card) && e.alive && moved > 0) ctx.run([{ op: 'damage', area: 'single', amount: moved * ctx.stacks, fx: 'none' }], POS(e)); },
      onCardRewind(ctx, e, rows) { if (e.alive && rows > 0) ctx.run([{ op: 'damage', area: 'single', amount: rows * ctx.stacks, fx: 'none' }], POS(e)); },
    },
  });
  // the stack is paid by the engine (G.Time.afterHooks), after every other 重演 source had its turn
  power({ id: 'time_capsule', name: '时光胶囊', text: '下一张能重演的牌获得重演。', hooks: {} });
  power({
    id: 'eternal_corridor', name: '永恒回廊', text: '每回合第 1 张能重演的攻击牌获得重演。',
    // the slot goes to the first attack that CAN have a 重演 (a 3-cost / exhaust attack does not use it)
    hooks: { onCardPlayed(ctx, card, target) { if (card.type === 'attack' && T.eligible(card) && ctx.perTurn(ctx.stacks)) T.queueRerun(ctx.cs, card, target, 'power'); } },
  });
  power({
    id: 'doomsday_clock', name: '末日时钟', text: '倒数：每回合、每格倒带 -1；归零全场受伤。',
    hooks: {
      onTurnEnd(ctx) { T.clockDown(ctx, 1); },
      onRewind(ctx, e, moved) { let n = 0; while (n < moved && ctx.perTurn(3, 'rewind')) n++; if (n) T.clockDown(ctx, n); },
      onBossDelay(ctx) { if (ctx.perTurn(3, 'rewind')) T.clockDown(ctx, 1); },
    },
  });
  power({
    id: 'backburn', name: '逆燃', text: '被倒带的敌人，燃烧立刻再结算一次。',
    hooks: {
      onRewind(ctx, e, moved) {
        if (!(moved > 0) || !e.alive || !(e.status.burn > 0) || !ctx.perTurn(10)) return;
        ctx.emit('burnTick', { uid: e.uid, amount: e.status.burn });
        G.Combat.dealDamage(ctx.cs, e, e.status.burn, { source: 'burn' });
      },
    },
  });
  // ---- powers: 蓄电 / 封雷 ----
  power({
    id: 'accumulator', name: '蓄电池', text: '回合结束，手里每张保留牌放一道闪电。',
    hooks: {
      onTurnEnd(ctx) { // before the discard: the retain cards still in hand, at most 4 bolts
        const n = Math.min(4, ctx.cs.hand.filter((c) => G.Cards.resolve(c).retain).length);
        for (let i = 0; i < n && ctx.cs.status === 'playing'; i++) ctx.run([{ op: 'chain', jumps: ctx.stacks, amount: 4 }]); // 平衡调整第 1 轮: 3 -> 4
      },
    },
  });
  power({
    id: 'sealed_thunder', name: '封雷', text: '闪电打中冻结敌人时也存入冰里；冰碎或融化时放出。',
    // the released bolt (owner sealed_thunder) is not stored again
    hooks: { onDamage(ctx, e, dmg, info) { if (info.chain && info.owner !== 'sealed_thunder' && e.status.freeze > 0) T.sealIn(ctx.cs, e, dmg); } },
  });
  // ---- powers: 过热 ----
  power({ id: 'heat', name: '热量', text: '出牌累积；释放时清零。', hooks: {} });
  power({
    id: 'furnace_core', name: '炉心', text: '出牌热量 +1；满额时全场受伤、自损，热量清零。',
    hooks: {
      onCardPlayed(ctx) {
        const cs = ctx.cs;
        T.addHeat(cs, 1);
        if ((cs.powers.heat || 0) < (cs.heatCap || 8) || !ctx.perTurn(2)) return;
        ctx.emit('overheat', { heat: cs.powers.heat });
        ctx.run([{ op: 'damage', area: 'all', amount: 6 * ctx.stacks, bossMul: 3 }, { op: 'selfDamage', amount: 2, nonLethal: true }, { op: 'ventHeat' }]);
      },
    },
  });
  // ---- powers: 冰壶 / 反射 ----
  power({
    id: 'anvil', name: '铁砧', text: '冻结的敌人撞人或被撞时，额外受层数点伤。',
    hooks: { modifyDamage(ctx, e, dmg, info) { return (info.collide || info.bump) && e.status.freeze > 0 ? dmg + ctx.stacks : dmg; } },
  });
  power({
    id: 'reflection', name: '镜面反射', text: '挡住的攻击沿攻击者那列反射成双倍光束。',
    hooks: {
      onBlocked(ctx, e, blocked) {
        if (!e || !e.alive || !(blocked > 0) || !ctx.perTurn(4)) return;
        const dirs = ctx.cs.relics.indexOf('two_way_mirror') >= 0 ? ['col', 'row'] : ['col'];
        ctx.run([{ op: 'beam', dirs, amount: Math.min(30, blocked * 2), reflect: true }], POS(e)); // 平衡调整第 1 轮: x2 (the cap stays 30)
      },
    },
  });
  power({
    id: 'grating_counter', name: '光栅反击', text: '回合开始：上回合挡下的伤害化作等量充能。',
    hooks: { onTurnStart(ctx) { const n = Math.min(30, ctx.cs.blockedLast || 0); if (n > 0) ctx.run([{ op: 'charge', n }]); } },
  });

  // set:'time1': see cards.js (G.Balance.newSkills)
  // needs (平衡调整第 1 轮): style relics are only offered (elite / chest / event / shop / boss rolls, G.Rewards.relicFed) once
  // the deck holds G.Balance.relicFeedMin cards that feed them. Entries: an effect op, '#id' = that card, '@school' =
  // a card of that school, 'retain' = a card with 保留. Relics without needs are offered as always.
  const NEEDS = {
    hourglass: ['rewind'], old_film: ['@time'], end_of_time: ['rewind'], heart_of_time: ['@time'],
    battery_pack: ['retain'], faraday_cage: ['chain'],
    matchbox: ['heat', 'ventHeat'], insulation: ['heat', 'ventHeat'], bellows: ['ventHeat', 'heat'], ember_vortex: ['pull', 'well', 'repel', 'launch'],
    ice_broom: ['slide'], frost_bracer: ['slide'], ice_chain: ['slide'],
    black_box: ['scrapUnit'], scrap_forge: ['scrapUnit'], recycler: ['scrapUnit'], scope_lens: ['lockOn'], timed_circuit: ['summon'],
    recoil_boots: ['repel', 'launch'], inertia_damper: ['repel'], angular_momentum: ['repel', 'launch', 'rotate'], spacetime_drag: ['rewind'],
    short_circuit: ['pull', 'well'], polished_mirror: ['#reflection'], two_way_mirror: ['#reflection'],
  };
  function relicNew(r) { r.set = 'time1'; if (NEEDS[r.id]) r.needs = NEEDS[r.id]; relic(r); }
  // ---- relics: 时间 ----
  relicNew({
    id: 'pocket_watch', name: '怀表', rarity: 'common', school: 'time', text: '每回合开始，最近的敌人倒带 1 格。',
    hooks: { onTurnStart(ctx) { const e = T.frontFree(ctx.cs); if (e) ctx.run([{ op: 'rewind', area: 'single', rows: 1 }], POS(e)); } },
  });
  relicNew({
    id: 'hourglass', name: '沙漏', rarity: 'common', school: 'time', text: '每倒带 1 个敌人，获得 2 点格挡（每回合 4 次）。',
    hooks: { onRewind(ctx, e, moved) { if (moved > 0 && ctx.perTurn(4)) ctx.run([{ op: 'block', amount: 2 }]); } },
  });
  relicNew({
    id: 'old_film', name: '旧胶片', rarity: 'uncommon', school: 'time', text: '每回合第 1 张能重演的时间攻击牌获得重演。',
    hooks: { onCardPlayed(ctx, card, target) { if (card.school === 'time' && card.type === 'attack' && T.eligible(card) && ctx.perTurn(1)) { ctx.flash(); T.queueRerun(ctx.cs, card, target, 'relic'); } } },
  });
  relicNew({
    id: 'pendulum', name: '钟摆', rarity: 'uncommon', school: 'time', text: '每回合第 3 张牌打出时，随机 2 个敌人倒带 1 格。',
    hooks: {
      onCardPlayed(ctx) { // cs.turnCardsPlayed counts the cards before this one
        if ((ctx.cs.turnCardsPlayed || 0) !== 2) return;
        const pool = G.Combat.enemies(ctx.cs).filter((e) => e.tier !== 'boss');
        for (let i = 0; i < 2 && pool.length; i++) {
          const e = ctx.rng.pick(pool);
          pool.splice(pool.indexOf(e), 1);
          if (e.alive) ctx.run([{ op: 'rewind', area: 'single', rows: 1 }], POS(e));
        }
      },
    },
  });
  relicNew({
    id: 'end_of_time', name: '时间尽头', rarity: 'rare', school: 'time', text: '卡牌倒带时无处可退的敌人受 8 伤（每张至多 2 只）。',
    hooks: {
      onRewindFail(ctx, e, info) { // cards only (plays, 重演, 回放); 2 per resolution, 6 per turn
        if (!info.card || !e.alive || (info.vars.endHits || 0) >= 2 || !ctx.perTurn(6)) return;
        info.vars.endHits = (info.vars.endHits || 0) + 1;
        ctx.run([{ op: 'damage', area: 'single', amount: 8, fx: 'none' }], POS(e));
      },
    },
  });
  // read by the engine (G.Time.rerunBonus)
  relicNew({ id: 'heart_of_time', name: '时之心', rarity: 'boss', school: 'time', text: '重演造成的伤害 +100%。', hooks: {} });
  // ---- relics: 雷电 ----
  relicNew({
    id: 'lightning_rod', name: '避雷针', rarity: 'common', school: 'lightning', text: '回合开始：上回合攻击过你的敌人各 3 层感电。',
    hooks: {
      onTurnStart(ctx) {
        const uids = (ctx.cs.lastAttackers || []).slice();
        const es = G.Combat.enemies(ctx.cs).filter((e) => uids.indexOf(e.uid) >= 0);
        if (es.length) ctx.flash();
        for (const e of es) G.Combat.applyStatus(ctx.cs, e, 'shock', 3, { source: 'trigger', owner: ctx.id });
      },
    },
  });
  relicNew({
    id: 'battery_pack', name: '电池组', rarity: 'common', school: 'lightning', text: '回合开始，手里每张保留的牌给你 3 点格挡（至多 9）。',
    hooks: { onTurnStart(ctx) { const n = Math.min(9, 3 * (ctx.cs.kept || 0)); if (n > 0) ctx.run([{ op: 'block', amount: n }]); } },
  });
  relicNew({
    id: 'faraday_cage', name: '法拉第笼', rarity: 'uncommon', school: 'lightning', text: '手牌不少于 4 张时，闪电多命中 2 个。',
    hooks: { modifyChain(ctx, info, jumps) { return ctx.cs.hand.length >= 4 ? jumps + 2 : jumps; } }, // 平衡调整第 1 轮: 6 -> 4
  });
  // ---- relics: 火焰 ----
  relicNew({
    id: 'matchbox', name: '火柴盒', rarity: 'common', school: 'fire', text: '每场战斗开始热量 +4。',
    hooks: { onCombatStart(ctx) { ctx.flash(); T.addHeat(ctx.cs, 4); } },
  });
  relicNew({
    id: 'insulation', name: '隔热层', rarity: 'common', school: 'fire', text: '释放热量时获得 8 点格挡。',
    hooks: { onVent(ctx) { ctx.run([{ op: 'block', amount: 8 }]); } },
  });
  relicNew({
    id: 'bellows', name: '风箱', rarity: 'uncommon', school: 'fire', text: '释放热量时，所有燃烧的敌人燃烧 +2。',
    hooks: { onVent(ctx) { ctx.run([{ op: 'status', area: { type: 'marked', status: 'burn' }, status: 'burn', stacks: 2 }]); } },
  });
  relicNew({
    id: 'ember_vortex', name: '余烬漩涡', rarity: 'uncommon', school: 'fire', text: '敌人互撞时，燃烧较多的一方分一半给另一方。',
    hooks: {
      onCollide(ctx, mover, blocker) {
        const a = mover.status.burn || 0, b = blocker.status.burn || 0;
        if (a === b) return;
        const to = a > b ? blocker : mover;
        if (!to.alive || !ctx.perTurn(8)) return;
        ctx.run([{ op: 'status', area: 'single', status: 'burn', stacks: Math.ceil(Math.max(a, b) / 2) }], POS(to));
      },
    },
  });
  // ---- relics: 冰霜 ----
  relicNew({
    id: 'ice_broom', name: '冰刷', rarity: 'common', school: 'frost', text: '滑行每多滑 1 格，撞停伤害 +2。',
    hooks: { modifySlide(ctx, info, dmg) { return dmg + 2 * (info.cells || 0); } },
  });
  relicNew({
    id: 'frost_bracer', name: '寒铁护腕', rarity: 'common', school: 'frost', text: '滑行撞停时获得 2 点格挡（每回合最多 6）。',
    hooks: { onSlideHit(ctx) { if (ctx.perTurn(3)) ctx.run([{ op: 'block', amount: 2 }]); } },
  });
  relicNew({
    id: 'ice_chain', name: '冰链', rarity: 'uncommon', school: 'frost', text: '滑行撞上的敌人若没冻结，冻结 1 层。',
    hooks: { onSlideHit(ctx, mover, blocker) { if (blocker.alive && !(blocker.status.freeze > 0)) ctx.run([{ op: 'status', area: 'single', status: 'freeze', stacks: 1 }], POS(blocker)); } },
  });
  // ---- relics: 机械 ----
  relicNew({
    id: 'black_box', name: '黑匣子', rarity: 'common', school: 'mech', text: '单位被摧毁时获得 5 点格挡（每回合 3 次）。',
    hooks: { onUnitScrapped(ctx) { if (ctx.perTurn(3)) ctx.run([{ op: 'block', amount: 5 }]); } },
  });
  relicNew({
    id: 'scrap_forge', name: '废铁熔炉', rarity: 'common', school: 'mech', text: '每摧毁 2 个单位，单位攻击 +1（本场至多 +3）。',
    hooks: {
      onUnitScrapped(ctx) { // cs.forged = the +1s already given this fight
        const cs = ctx.cs, due = Math.min(3, Math.floor((cs.scrapped || 0) / 2));
        while ((cs.forged || 0) < due && cs.units.length) { cs.forged = (cs.forged || 0) + 1; ctx.flash(); G.Combat.buffUnits(cs, 1); }
      },
    },
  });
  relicNew({
    id: 'recycler', name: '回收站', rarity: 'uncommon', school: 'mech', text: '每回合首个被摧毁的单位，回合结束重建为无人机。',
    hooks: {
      onUnitScrapped(ctx) { if (ctx.perTurn(1)) ctx.cs.recycle = (ctx.cs.recycle || 0) + 1; },
      onTurnEnd(ctx) {
        const n = ctx.cs.recycle || 0;
        if (!n) return;
        ctx.cs.recycle = 0;
        ctx.run([{ op: 'summon', unit: 'spark_drone', n }]);
      },
    },
  });
  // read by the engine (effects.js prismMap)
  relicNew({ id: 'scope_lens', name: '瞄准镜片', rarity: 'uncommon', school: 'mech', text: '被锁定的敌人视为棱镜：光束经过时分岔。', hooks: {} });
  relicNew({
    id: 'timed_circuit', name: '定时回路', rarity: 'uncommon', school: 'mech', text: '单位每回合第 1 次命中，给目标挂引信 4。',
    hooks: { onDamage(ctx, e, dmg, info) { if (info.source === 'unit' && e.alive && ctx.perTurn(1)) ctx.run([{ op: 'fuse', amount: 4 }], POS(e)); } },
  });
  // ---- relics: 引力 ----
  relicNew({
    id: 'recoil_boots', name: '反冲靴', rarity: 'common', school: 'gravity', text: '每回合第 1 次推开或击飞敌人后，抽 1 张。',
    hooks: { onKnock(ctx, info) { if (info.kind !== 'rotate' && ctx.perTurn(1)) ctx.run([{ op: 'draw', n: 1 }]); } },
  });
  relicNew({
    id: 'inertia_damper', name: '惯性阻尼', rarity: 'common', school: 'gravity', text: '被推开撞停的敌人获得 1 层虚弱。',
    hooks: { onRepelHit(ctx, mover) { if (mover.alive) ctx.run([{ op: 'status', area: 'single', status: 'weak', stacks: 1 }], POS(mover)); } },
  });
  // read by the engine (G.Time.knockExtra)
  relicNew({ id: 'angular_momentum', name: '角动量', rarity: 'uncommon', school: 'gravity', text: '击飞、旋转、推开都多走 1 格。', hooks: {} });
  relicNew({
    id: 'spacetime_drag', name: '时空拖拽', rarity: 'uncommon', school: 'gravity', text: '倒带越过敌人时，两者互撞（互撞伤害照算）。',
    hooks: {
      onRewind(ctx, e, moved, passed, info) { // one `hurt` set per rewind effect: an enemy is hurt once
        const cs = ctx.cs;
        const hurt = info.vars.dragHurt || (info.vars.dragHurt = new Set());
        for (const o of passed || []) {
          if (!e.alive || !o.alive || !ctx.perTurn(8)) continue;
          const cinfo = { source: 'trigger', collide: true };
          const dmg = Math.max(0, Math.floor(G.Hooks.reduce(cs, 'modifyCollide', 1, cinfo)));
          ctx.flash();
          G.Gravity.collide(cs, e, o, dmg, {}, { source: 'trigger', owner: ctx.id }, hurt);
        }
      },
    },
  });
  relicNew({
    id: 'short_circuit', name: '短路', rarity: 'common', school: 'gravity', text: '两只感电的敌人互撞时放电：4 伤命中 3 个。',
    hooks: { onCollide(ctx, mover, blocker) { if (mover.status.shock > 0 && blocker.status.shock > 0 && ctx.perTurn(5)) ctx.run([{ op: 'chain', jumps: 2, amount: 4 }], POS(blocker)); } },
  });
  // ---- relics: 雷射 ----
  relicNew({
    id: 'polished_mirror', name: '抛光镜面', rarity: 'common', school: 'laser', text: '反射出的光束伤害 +3。',
    hooks: { modifyBeam(ctx, info, amount) { return info.reflect ? amount + 3 : amount; } },
  });
  relicNew({
    id: 'safety_goggles', name: '护目镜', rarity: 'common', school: 'laser', text: '敌方回合没有失去生命时，下回合多抽 1 张。',
    hooks: { onTurnStart(ctx) { const cs = ctx.cs; if (cs.turn > 1 && cs.hpMark != null && cs.hp >= cs.hpMark) ctx.run([{ op: 'draw', n: 1 }]); } },
  });
  // read by the reflection power
  relicNew({ id: 'two_way_mirror', name: '双面镜', rarity: 'uncommon', school: 'laser', text: '反射光束同时沿攻击者那一行发射。', hooks: {} });
})();
