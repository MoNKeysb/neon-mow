// Daily challenge rules (docs/design/daily.md §4.1): 6 boons + 6 banes. A day draws one boon (from its half, G.Daily.HALVES)
// and one bane, never an exclusive pair (excl). The engine wires the effects (daily-rules, docs/design/daily.md §3.2).
// G.Data.dailyRules[id] = { kind: 'boon' | 'bane', half?: 0 | 1 (boons), name, text, mod: {...}, hooks?: {...}, excl: [id],
//   killMulPct? }
//   mod keys (read by G.Daily.mods; every value is part of G.Daily.rulesHash):
//     costCut       cards costing >= costMin cost this much less (b_discount): combat.js makeCard -> G.Cards.resolve
//     draw          cards drawn per turn + this (b_draw +1, c_poorhand -1)
//     rewardUpgrade combat card rewards are upgraded with this chance (b_upgrade)
//     energy        energy per turn + this (b_energy); energyTurns: only on the first this many turns of a fight
//     startRelic    1: a relic of the day's school at the start (b_relic, table relicBySchool)
//     killHeal / killHealCap   heal per kill, at most cap per cs.turn (b_vamp)
//     maxHpMul      max hp x this, rounded up (c_halfhp)
//     enemyHp       enemy hp x this (c_tough)       enemyAtk  enemy atk and boss pattern damage x this (c_fierce)
//     hordeMotes    this many hordeId enemies appended to the first wave of every combat (c_horde)
//     combatLoss    hp lost at the start of every combat, never below 1 (c_bleed)
//   hooks: combat hooks like a relic's (G.Hooks, kind 'daily'): fired after relics and powers for every rule id in cs.daily;
//     ctx.mod = the rule's mod, ctx.run(...) emits dailyTrigger {rule} (never relicTrigger). Their source is part of
//     G.Daily.rulesHash too.
//   killMulPct: kill score percentage (G.Daily.score), only c_horde (85).
// Game text: 简体 here; 繁體 comes from src/ui/zh-hant-table.js. b_relic's text has a {relic} slot for the relic name.
(function () {
  G.Data.dailyRules = {
    b_discount: { kind: 'boon', half: 0, name: '减费', text: '费用 2 以上的牌，费用 −1。', mod: { costCut: 1, costMin: 2 }, excl: [] },
    b_draw: { kind: 'boon', half: 0, name: '灵感', text: '每回合多抽 1 张（5→6）。', mod: { draw: 1 }, excl: ['c_poorhand'] },
    b_upgrade: { kind: 'boon', half: 0, name: '淬炼', text: '战斗奖励的牌全部是升级版。', mod: { rewardUpgrade: 1 }, excl: [] },
    // daily-sim (实作调整 2026-12-11, docs/reviews/daily-1.md): +1 energy on turns 1-3 only (was every turn)
    b_energy: { kind: 'boon', half: 1, name: '超频', text: '每场战斗前 3 回合能量 +1（3→4）。', mod: { energy: 1, energyTurns: 3 }, excl: [] },
    b_relic: { kind: 'boon', half: 1, name: '馈赠', text: '开局获得 1 件本流派遗物：{relic}。', mod: { startRelic: 1 }, excl: [],
      relicBySchool: { lightning: 'cloud_seeder', fire: 'phoenix_plume', frost: 'frost_crystal', mech: 'adaptive_fcs', gravity: 'dark_matter', laser: 'afterimage' } },
    // daily-sim (实作调整 2026-12-11): at most 2 hp a turn (was 3)
    b_vamp: { kind: 'boon', half: 1, name: '汲取', text: '每击杀 1 个敌人回复 1 生命，每回合最多 2 点。', mod: { killHeal: 1, killHealCap: 2 }, excl: ['c_horde', 'c_bleed'],
      hooks: {
        // killHeal per kill, at most killHealCap per cs.turn (player turn + the enemy turn after it); a kill at full hp
        // heals nothing and uses none of the cap
        onKill(ctx) {
          const cs = ctx.cs, m = ctx.mod;
          if (!(cs.hp > 0 && cs.hp < cs.maxHp)) return;
          if (!ctx.perTurn(Math.floor(m.killHealCap / m.killHeal))) return;
          ctx.run([{ op: 'heal', amount: m.killHeal }]);
        },
      } },
    c_halfhp: { kind: 'bane', name: '玻璃大炮', text: '最大生命减半（75→38）。', mod: { maxHpMul: 0.5 }, excl: [] },
    c_tough: { kind: 'bane', name: '硬皮', text: '敌人生命 +30%。', mod: { enemyHp: 1.3 }, excl: [] },
    c_fierce: { kind: 'bane', name: '凶暴', text: '敌人攻击 +40%，首领招式伤害也算（护盾不变）。', mod: { enemyAtk: 1.4 }, excl: [] },
    c_horde: { kind: 'bane', name: '蜂拥', text: '每场战斗多 3 只光点。', mod: { hordeMotes: 3, hordeId: 'mote' }, excl: ['b_vamp'], killMulPct: 85 },
    c_bleed: { kind: 'bane', name: '失血', text: '每场战斗开始时失去 4 生命（最少留 1）。', mod: { combatLoss: 4 }, excl: ['b_vamp'],
      hooks: {
        // combatLoss at every combat start, never below 1 (hp 1: nothing happens, no trigger)
        onCombatStart(ctx) {
          if (!(ctx.cs.hp > 1)) return;
          ctx.run([{ op: 'selfDamage', amount: ctx.mod.combatLoss, nonLethal: true }]);
        },
      } },
    c_poorhand: { kind: 'bane', name: '手紧', text: '每回合少抽 1 张（5→4）。', mod: { draw: -1 }, excl: ['b_draw'] },
  };
})();
