// Enemy data, entered from docs/content/enemies.md (planner v2). Base values = act 1; G.Combat.spawn multiplies hp / atk
// (and shield) by the encounter's scale; traits scale their own parameters (enemies.md §1). Traits: src/engine/hooks.js.
// hint = what the renderer shows on the cell / in the long-press detail (enemies.md "提示" column).
(function () {
  const E = G.Data.enemies;
  function add(e) { E[e.id] = Object.assign({ tier: 'normal', ranged: false, speed: 1, size: 1, traits: [] }, e); }

  // ---- normal (§2.1) ----
  add({ id: 'mote', name: '光点', hp: 8, atk: 2, shape: 'circle', color: '#a8b8ff', size: 0.8,
    text: '最弱的杂兵，成群出现。' });
  add({ id: 'dart', name: '迅影', hp: 5, atk: 2, speed: 2, shape: 'triangle', color: '#ffe14d', size: 0.8,
    hint: '长按：下回合走到第几行', text: '每回合前进 2 格。' });
  add({ id: 'grunt', name: '棱兵', hp: 14, atk: 3, shape: 'diamond', color: '#ff3fa4',
    text: '标准步兵。' });
  add({ id: 'bulwark', name: '盾卫', hp: 9, atk: 3, shield: 6, shape: 'square', color: '#4d7cff',
    hint: '护盾数值', text: '进场自带 6 点护盾。' });
  add({ id: 'splitter', name: '裂变体', hp: 12, atk: 3, traits: ['split'], splitInto: 'shard', splitCount: 2,
    shape: 'hex', color: '#b04dff', text: '死亡时分裂成 2 个碎片。' });
  add({ id: 'volatile', name: '爆裂虫', hp: 6, atk: 0, traits: ['explodeOnDeath', 'selfDestruct'], explodeDamage: 4, selfDestruct: 8,
    shape: 'star', color: '#ff7a1a', size: 0.9, hint: '在第 5 行时闪烁"下回合自爆"；长按显示爆炸范围',
    text: '被打死时炸伤周围 8 格的敌人 4 点；走到贴脸行时自爆，对你造成 8 点伤害。' });
  add({ id: 'sniper', name: '激光哨', hp: 6, atk: 2, ranged: true, traits: ['holdRow'], holdRow: 2,
    shape: 'triangle', color: '#ff4d4d', size: 0.9, hint: '准星标记',
    text: '远程：每回合攻击你；停在第 2 行，会挡住身后整列。' });
  add({ id: 'mender', name: '修复者', hp: 9, atk: 1, traits: ['healer'], heal: 3,
    shape: 'cross', color: '#4dff88', hint: '长按高亮治疗范围（周围 8 格）', text: '每回合结束时，为周围 8 格的敌人各回复 3 生命。' });
  add({ id: 'brood', name: '母巢', hp: 18, atk: 2, traits: ['slow', 'spawner'], spawnId: 'mote', spawnCount: 1, spawnMax: 3,
    shape: 'hex', color: '#c8ff4d', size: 1.2, hint: '下个敌方回合会生成时显示"+1"；长按显示剩余次数',
    text: '每 2 回合前进 1 格；每回合结束时在身边生成 1 个光点（最多 3 个）。' });
  add({ id: 'carapace', name: '甲壳兽', hp: 24, atk: 5, traits: ['armored'], armor: 1,
    shape: 'square', color: '#ff9f40', size: 1.2, hint: '护甲图标', text: '每次受到的伤害 -1（燃烧无视）。' });
  add({ id: 'shard', name: '碎片', hp: 3, atk: 1, noReward: true, // derived only: never in encounter tables
    shape: 'triangle', color: '#d79bff', size: 0.6, text: '裂变体或母巢女王分裂出的碎片。' });

  // ---- elite (§2.2) ----
  add({ id: 'hive_queen', name: '母巢女王', tier: 'elite', hp: 55, atk: 4, traits: ['slow', 'spawner', 'split'],
    spawnId: 'mote', spawnCount: 2, spawnMax: 10, splitInto: 'shard', splitCount: 4,
    shape: 'hex', color: '#b6ff00', size: 1.5, hint: '下个敌方回合会生成时显示"+2"；长按显示剩余次数',
    text: '每 2 回合前进 1 格；每回合结束时在身边生成 2 个光点（最多 10 个）；死亡时裂成 4 个碎片。' });
  add({ id: 'juggernaut', name: '推土机', tier: 'elite', hp: 60, atk: 9, traits: ['armored', 'freezeResist', 'pushImmune', 'crusher'],
    armor: 1, freezeResist: 1, shape: 'square', color: '#ff6a00', size: 1.5, hint: '长按：会碾碎前方普通怪',
    text: '护甲 1，冻结抗性 1，推不动；前方有普通怪挡路时直接碾碎它往前走。' });
  add({ id: 'prism_mage', name: '棱镜术士', tier: 'elite', hp: 42, atk: 4, ranged: true, traits: ['holdRow', 'shieldAura', 'freezeResist'],
    holdRow: 2, auraShield: 4, freezeResist: 1, shape: 'star', color: '#00ffd5', size: 1.4, hint: '长按高亮护盾范围（第 1–3 行）',
    text: '远程，停在第 2 行，会挡住身后整列；每回合结束时给第 1–3 行的其他敌人补护盾到 4 点。' });

  // ---- bosses (§2.3). hp here is divided by the act scale; pattern values are final (never scaled). ----
  // shockCap: shock on the boss never goes above this many stacks (qa 平衡请求 1; enemies.md §2.3).
  const BOSS = ['boss', 'stationary', 'freezeResist', 'pattern'];
  add({ id: 'neon_eye', name: '霓虹巨眼', tier: 'boss', hp: 120, atk: 6, traits: BOSS.concat(['link']),
    spawnAt: { col: 2, row: 1 }, freezeResist: 2, shockCap: 4, link: 1, shape: 'circle', color: '#ff2bd6', size: 2.0,
    pattern: [
      { name: '凝视', attack: 6 },
      { name: '呼唤', summon: ['mote', 'mote', 'mote', 'dart'], mode: 'queue', attack: 3 },
      { name: '蓄能', shieldSelf: 12 },
      { name: '激光', attack: 14 },
    ],
    text: '固定在第 2 行中央，会挡住身后整列。每死 1 只其他敌人，它失去 1 生命。' });
  add({ id: 'fission_core', name: '裂变核心', tier: 'boss', hp: 205, atk: 8, traits: BOSS.concat(['fission', 'link']),
    spawnAt: { col: 2, row: 1 }, freezeResist: 2, shockCap: 4, link: 2, shape: 'hex', color: '#a64dff', size: 2.0,
    pattern: [
      { name: '脉冲', attack: 8 },
      { name: '增殖', summon: ['grunt', 'grunt', 'mote', 'mote', 'mote'], mode: 'queue', attack: 4 },
      { name: '护盾脉冲', shieldAll: 6, attack: 4 },
      { name: '裂变炮', attack: 16 },
    ],
    text: '血量降到 75% / 50% / 25% 时铺下裂变体和爆裂虫。每死 1 只其他敌人，它失去 2 生命。' });
  add({ id: 'void_carrier', name: '虚空母舰', tier: 'boss', hp: 290, atk: 10, traits: BOSS.concat(['swarmShield', 'passiveSummon', 'link']),
    spawnAt: { col: 2, row: 1 }, freezeResist: 2, shockCap: 4, swarmShield: 3, link: 3, shape: 'star', color: '#7a5cff', size: 2.2,
    pattern: [
      { name: '炮击', attack: 10 },
      { name: '弹舱展开', summon: ['dart', 'dart', 'dart', 'mote', 'mote', 'mote', 'mote', 'mote'], mode: 'deploy', rows: 2, attack: 5 },
      { name: '力场', shieldAll: 8, attack: 10 },
      { name: '歼灭炮', attack: 26 },
    ],
    text: '护盾 = 3 × 身边没冻结的敌人数。每回合往队列加 3 个光点。每死 1 只其他敌人，它失去 3 生命。' });
})();
