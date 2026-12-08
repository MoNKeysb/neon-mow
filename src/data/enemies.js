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

  // ---- bosses (§2.3; bosses-1). hp here is divided by the act scale; pattern values are final (never scaled). ----
  // shockCap: shock on the boss never goes above this many stacks (qa 平衡请求 1; enemies.md §2.3).
  // bosses-1 (docs/design/bosses-1.md, src/engine/bosses.js): bossActs = the acts whose boss slot may draw it;
  // bossTune[act] = per-act tuning {hp (base, before the act scale), atkMul, shieldMul, any parameter override};
  // endless:false keeps it out of the endless pool. The def values themselves are the act-3 / endless equivalent for the
  // pool bosses that never were act-3 bosses (siege); the three old bosses keep their original act values.
  // lowPattern: the low-quality sprite pattern (advisor must-fix 5: the old bosses keep pattern 0, i.e. look unchanged).
  const BOSS = ['boss', 'stationary', 'freezeResist', 'pattern'];
  const LINK = '每死 1 只其他敌人，它也失去生命（共鸣）。';
  add({ id: 'neon_eye', name: '霓虹巨眼', tier: 'boss', hp: 120, atk: 6, traits: BOSS.concat(['link']),
    spawnAt: { col: 2, row: 1 }, freezeResist: 2, shockCap: 4, link: 1, shape: 'circle', color: '#ff2bd6', size: 2.0, lowPattern: 0,
    bossActs: [1, 2],
    bossTune: { 1: {}, 2: { hp: 175, atkMul: 1.25, shieldMul: 1.0, link: 2 }, endless: { hp: 270, atkMul: 2.0, link: 3 } },
    pattern: [
      { name: '凝视', attack: 6 },
      { name: '呼唤', summon: ['mote', 'mote', 'mote', 'dart'], mode: 'queue', attack: 3 },
      { name: '蓄能', shieldSelf: 12 },
      { name: '激光', attack: 14 },
    ],
    text: '固定在第 2 行中央，会挡住身后整列。' + LINK });
  add({ id: 'fission_core', name: '裂变核心', tier: 'boss', hp: 205, atk: 8, traits: BOSS.concat(['fission', 'link']),
    spawnAt: { col: 2, row: 1 }, freezeResist: 2, shockCap: 4, link: 2, shape: 'hex', color: '#a64dff', size: 2.0, lowPattern: 0,
    bossActs: [1, 2],
    bossTune: { 1: { hp: 120, atkMul: 0.6, shieldMul: 0.5, link: 1 }, 2: {}, endless: { hp: 270, atkMul: 1.5, link: 3 } },
    pattern: [
      { name: '脉冲', attack: 8 },
      { name: '增殖', summon: ['grunt', 'grunt', 'mote', 'mote', 'mote'], mode: 'queue', attack: 4 },
      { name: '护盾脉冲', shieldAll: 6, attack: 4 },
      { name: '裂变炮', attack: 16 },
    ],
    text: '血量降到 75% / 50% / 25% 时铺下裂变体和爆裂虫。' + LINK });
  add({ id: 'void_carrier', name: '虚空母舰', tier: 'boss', hp: 290, atk: 10, traits: BOSS.concat(['swarmShield', 'passiveSummon', 'link']),
    spawnAt: { col: 2, row: 1 }, freezeResist: 2, shockCap: 4, swarmShield: 3, link: 3, shape: 'star', color: '#7a5cff', size: 2.2, lowPattern: 0,
    bossActs: [1, 2],
    bossTune: {
      1: { hp: 110, atkMul: 0.35, shieldMul: 0.5, swarmShield: 1, swarmShieldMax: 6, passiveSummonIds: ['mote'], link: 1,
        pattern: [
          { name: '炮击', attack: 10 },
          { name: '弹舱展开', summon: ['dart', 'mote', 'mote', 'mote', 'mote'], mode: 'deploy', rows: 2, attack: 5 },
          { name: '力场', shieldAll: 8, attack: 10 },
          { name: '歼灭炮', attack: 26 },
        ] },
      2: { hp: 170, atkMul: 0.55, shieldMul: 1, swarmShield: 2, swarmShieldMax: 12, passiveSummonIds: ['mote', 'mote'], link: 2 },
      endless: {},
    },
    pattern: [
      { name: '炮击', attack: 10 },
      { name: '弹舱展开', summon: ['dart', 'dart', 'dart', 'mote', 'mote', 'mote', 'mote', 'mote'], mode: 'deploy', rows: 2, attack: 5 },
      { name: '力场', shieldAll: 8, attack: 10 },
      { name: '歼灭炮', attack: 26 },
    ],
    text: '护盾 = 倍数 × 身边没冻结的敌人数。每回合往队列加光点。' + LINK });

  // 攻城巨像 (bosses-1 §2.1): marches one row down every enemy turn (rows 1-5); losing 12% of max hp within one round
  // (enemy turn end -> its next move step) pushes it back up a row instead. Attacks grow with its row.
  // These are the base numbers; bossTune retunes the march per act (acts 1 / 2: every 2 turns, 10% / 8%).
  add({ id: 'siege_colossus', name: '攻城巨像', tier: 'boss', hp: 250, atk: 9,
    traits: ['boss', 'freezeResist', 'pattern', 'link', 'march', 'armored', 'pushImmune'],
    spawnAt: { col: 2, row: 1 }, freezeResist: 2, shockCap: 4, link: 3, armor: 1, shape: 'square', color: '#ffb43a', size: 2.0,
    march: { every: 1, stagger: 0.12, minRow: 1, maxRow: 5 },
    bossActs: [1, 2],
    bossTune: {
      1: { hp: 100, atkMul: 0.4, shieldMul: 0.5, link: 1, march: { every: 2, stagger: 0.10, minRow: 1, maxRow: 4 } },
      // act 2 (advisor F3 + F4): freeze resist 1 (frost can stop the march) together with a flatter pattern (hurts at
      // row 1 too, about the same at row 5) and 180 hp; the two only go together
      2: {
        hp: 180, atkMul: 0.7, link: 2, freezeResist: 1, dropTraits: ['armored'], march: { every: 2, stagger: 0.08, minRow: 1, maxRow: 5 },
        pattern: [
          { name: '踏步', attack: { base: 9, per: 'row', k: 2.25 } },
          { name: '召集', summon: ['grunt', 'grunt', 'mote', 'mote', 'mote', 'mote'], mode: 'queue', attack: { base: 4.5, per: 'row', k: 1.5 } },
          { name: '架盾', shieldSelf: 24 },
          { name: '攻城锤', attack: { base: 17, per: 'row', k: 3 } },
        ],
      },
      // endless (docs/decisions.md 2026-12-07 引力无尽回落, advisor B): no armour, like act 2; hp / pattern in G.Balance.endless.
      // balance-2 (docs/design/balance-2.md step 3): pushed back at 10% (was the def's 12%) - frost / mech could not burst
      // 12% in one round and were walked down to rows 4-5; still one row every enemy turn, rows 1-5
      endless: { dropTraits: ['armored'], march: { every: 1, stagger: 0.10, minRow: 1, maxRow: 5 } },
    },
    pattern: [
      { name: '踏步', attack: { base: 6, per: 'row', k: 3 } },
      { name: '召集', summon: ['grunt', 'grunt', 'mote', 'mote', 'mote', 'mote'], mode: 'queue', attack: { base: 3, per: 'row', k: 2 } },
      { name: '架盾', shieldSelf: 24 },
      { name: '攻城锤', attack: { base: 12, per: 'row', k: 4 } },
    ],
    // hotfix-bosses1: {stagger} = the live march stagger share (per-act tuning), filled in by the UI (G.UI.marchText)
    text: '一步一步压向基地，越靠近打得越痛。一轮内受到 {stagger}% 最大生命的伤害会被击退一行。推不动；会碾碎挡路的小怪。' + LINK });

  // 霓虹君王 (bosses-1 §3): the act-3 boss (never in the act 1-2 / endless pools). Three phases (trait `phases`, bosses.js):
  // 王座 (stationary, guard shield, passive motes) -> at 60% 御驾亲征 (marches like the colossus, stagger 10%) -> at 30%
  // 荣耀燃尽 (stationary again, link 5, 5 motes deployed every enemy turn, a countdown to 终焉 45).
  // drawCap 1.8 (grows downward, see battle.js): drawn bigger than the 1.6 cap, in the stationary phases 1 and 3 only (advisor must-fix 3).
  add({ id: 'neon_sovereign', name: '霓虹君王', tier: 'boss', hp: 460, atk: 12,
    traits: ['boss', 'stationary', 'freezeResist', 'pattern', 'link', 'swarmShield', 'passiveSummon', 'phases'],
    spawnAt: { col: 2, row: 1 }, freezeResist: 2, shockCap: 4, link: 4, swarmShield: 3, swarmShieldMax: 18,
    passiveSummonIds: ['mote', 'mote'], shape: 'diamond', color: '#ffd23f', size: 2.2, drawCap: 1.8,
    bossActs: [3], endless: false,
    pattern: [
      { name: '王令', summon: ['grunt', 'grunt', 'bulwark', 'mote', 'mote', 'mote'], mode: 'deploy', rows: 2, attack: 6 },
      { name: '审判', attack: 14 },
      { name: '御林盾', shieldAll: 8, attack: 6 },
      { name: '王权', attack: 24 },
    ],
    phases: [
      { at: 0.6, name: '御驾亲征', clearShield: true, clearStatus: ['burn'], remove: ['stationary', 'swarmShield', 'passiveSummon'], add: ['march', 'pushImmune'],
        set: { march: { every: 1, stagger: 0.10, minRow: 1, maxRow: 5 }, rowSlope: 1.25 },
        pattern: [
          { name: '践踏', attack: { base: 6, per: 'row', k: 3 } },
          { name: '召集', summon: ['grunt', 'grunt', 'mote', 'mote', 'mote'], mode: 'queue', attack: { base: 4, per: 'row', k: 2 } },
          { name: '冠盾', shieldSelf: 20 },
          { name: '君临', attack: { base: 14, per: 'row', k: 4 } },
        ] },
      { at: 0.3, name: '荣耀燃尽', clearShield: true, clearStatus: ['burn'], remove: ['march'], add: ['stationary', 'passiveSummon'],
        set: { link: 5, freezeResist: 1, passiveSummonIds: ['mote', 'mote', 'mote', 'mote', 'mote'], passiveSummonMode: 'deploy', passiveSummonRows: 2 },
        pattern: [
          { name: '终焉·三', attack: 8 },
          { name: '终焉·二', attack: 8 },
          { name: '终焉·一', shieldSelf: 15 },
          { name: '终焉', attack: 45, finale: true },
        ] },
    ],
    text: '三个阶段（换阶段时清掉护盾和燃烧）：先坐在王座上，由护卫供给护盾；血量到 60% 走下王座，一路压向你，一轮受到 10% 最大生命的伤害会被击退；到 30% 时荣耀燃尽，原地倒数放出「终焉」，这时冻结抗性降为 1。' + LINK });
})();
