// Encounter tables, entered from docs/content/encounters.md (planner v2):
// G.Data.encounters[act] = { easy?, normal, elite, boss }, enc = { id, name, waves: [{ enemies, deploy, timer }] }.
// Formations are written like the md ('m m g m m / m g m m m', row 0 first) and flattened row by row = deploy order.
// '_' marks the boss cell and is dropped (the boss id goes first; it is placed at its spawnAt). Extra ids queue up.
// easy: the first G.Balance.easyFights normal fights of the act (act 1 only).
(function () {
  const AB = { m: 'mote', d: 'dart', g: 'grunt', b: 'bulwark', s: 'splitter', v: 'volatile', n: 'sniper', h: 'mender',
    B: 'brood', c: 'carapace', Q: 'hive_queen', J: 'juggernaut', P: 'prism_mage' };
  // 'm m g / m×3 _' -> ['mote','mote','grunt','mote','mote','mote']
  function F(src) {
    const out = [];
    for (const tok of src.replace(/\//g, ' ').split(/\s+/).filter(Boolean)) {
      if (tok === '_') continue;
      const m = tok.match(/^(\w)(?:×(\d+))?$/);
      if (!m || !AB[m[1]]) throw new Error('bad formation token: ' + tok);
      for (let i = 0; i < (m[2] ? +m[2] : 1); i++) out.push(AB[m[1]]);
    }
    return out;
  }
  // wave: (formation, deploy, timer?, extra queue?, startRow?)
  // startRow (balance-2): the wave deploys into rows startRow .. startRow + deploy - 1 (default 0 = top rows).
  function W(form, deploy, timer, extra, startRow) {
    const w = { enemies: (Array.isArray(form) ? form : F(form)).concat(extra ? F(extra) : []), deploy };
    if (timer) w.timer = timer;
    if (startRow) w.startRow = startRow;
    return w;
  }
  // opts: extra fields of the encounter, e.g. { endless: false } (a boss kept out of the endless pool, see the end)
  function enc(id, name, waves, opts) { return Object.assign({ id, name, waves }, opts || {}); }

  // ---------------- boss escorts (bosses-1) ----------------
  // Every act's boss slot draws from the boss pool (G.Bosses.pool(act): defs with bossActs including the act). The
  // escort belongs to the act, not to the boss: G.Data.bossEscorts[act](bossId, encId) builds the encounter with that
  // boss in the '_' cell. Ids: the act's original boss keeps its old id (a1_boss 霓虹巨眼, a2_boss 裂变核心), the others
  // are a<act>_boss_<id>; the act-3 boss is a3_final (霓虹君王). Endless builds act-3 escorts via G.Bosses.encounter.
  const ESCORT = {
    1: (b) => [
      W([b].concat(F('m m m m m / m m _ m m')), 2, 1),
      W('m m d', 0, 1), W('m d m', 0, 1), W('g m m', 0, 2), W('m d m', 0, 1), W('g m g', 0, 2), W('m d m', 0, 1), W('g m m', 0),
    ],
    2: (b) => [
      W([b].concat(F('g m m m g / m m _ m m / m g m g m')), 3, 2),
      W('s m m m s', 0, 1), W('m g m g m', 0, 2), W('v m v m v', 0, 1), W('g m g m g', 0, 2), W('m d m d m', 0, 1),
      W('g m g m g', 0, 2), W('m m m m m', 0),
    ],
    3: (b) => [
      W([b].concat(F('m m m m m / m m _ m m / m m m m m / m g m g m')), 4, 2),
      W('g m g m g / m m m m m / m m m m m', 3, 3),
      W('s d s d s / m m m m m / m m m m m', 3, 3),
      W('m m m m m / m m m m m / m m m m m', 3),
    ],
  };
  const KEEP_ID = { 1: { neon_eye: 'a1_boss' }, 2: { fission_core: 'a2_boss' }, 3: { neon_sovereign: 'a3_final' } };
  G.Data.bossEscorts = {};
  for (const act of [1, 2, 3]) {
    G.Data.bossEscorts[act] = (bossId, encId) => {
      const def = G.Data.enemies[bossId];
      if (!def) throw new Error('unknown boss: ' + bossId);
      const e = enc(encId || KEEP_ID[act][bossId] || 'a' + act + '_boss_' + bossId, def.name, ESCORT[act](bossId));
      e.boss = bossId;
      return e;
    };
  }
  // The act's boss table: one encounter per pool boss, with its act tuning (G.Run.pickEncounter adds the act scale).
  function bossTable(act) {
    return G.Bosses.pool(act).map((id) => {
      const e = G.Data.bossEscorts[act](id);
      e.bossTune = G.Bosses.tuneFor(id, act);
      return e;
    });
  }

  // ---------------- act 1 (hp x1.0, atk x1.0) ----------------
  // balance-2 (playtest-2 S-N1): fewer enemies, but they start in the lower half of the board (rows 4-5), so the front row
  // is in the player's face after 1 enemy turn; a small second wave comes in from the top. Target: 5-7 turns a fight.
  const A1 = (first, second, startRow) => [W(first, 2, 2, null, startRow == null ? 4 : startRow), W(second, 0)];
  G.Data.encounters[1] = {
    easy: [
      enc('a1_e1', '光点群', A1('m×5 / m×5', 'm m')),
      enc('a1_e2', '迅影', A1('m m m m m / m d m d m', 'm m')),
      enc('a1_e3', '盾阵', A1('m b m b m / m m m m m', 'm m')),
    ],
    normal: [
      enc('a1_n1', '棱兵小队', A1('m g m g m / m m g m m', 'd g d m')),
      enc('a1_n2', '裂变', A1('m s m s m / m m s m m', 'g m g m')),
      enc('a1_n3', '爆裂虫', A1('v m g m v / m m g m m', 'd g d m')),
      enc('a1_n4', '狙击线', A1('m n m n m / m g m g m', 'g d g m', 2)),
      enc('a1_n5', '修复者', A1('m g h g m / m d m d m', 'g m g m')),
    ],
    elite: [
      enc('a1_el1', '母巢女王', [W('m m Q m m / m m m m m', 2, 3, null, 2), W('d m d', 1)]),
      enc('a1_el2', '推土机', [W('m m J m m / m m m m m', 2, 3, null, 2), W('m g m', 1)]),
      enc('a1_el3', '棱镜术士', [W('m m P m m / b m m m b', 2, 3, null, 2), W('m m m', 1)]),
    ],
    boss: bossTable(1),
  };

  // ---------------- act 2 (hp x2.0, atk x2.0) ----------------
  // (G.Balance.actScale; enemies that join mid-combat also get round(maxHp x 0.5) shield for one round: G.Balance.entryShield)
  // Act 2 is a conveyor: 20 on the board (4 rows), then 5 more join the queue every enemy turn (deploy 0 = straight
  // into the queue, random columns), so the board stays crowded with a mix of fresh and worn enemies.
  const C = (first, rest) => [W(first, 4, 1)].concat(rest.map((r, i) => W(r, 0, i < rest.length - 1 ? 1 : 0)));
  // balance-2: the first 2 normal fights of act 2 are lighter (15 on the board, 2 conveyor waves) - no cliff after boss 1.
  const C2 = (first, rest) => [W(first, 3, 1)].concat(rest.map((r, i) => W(r, 0, i < rest.length - 1 ? 1 : 0)));
  G.Data.encounters[2] = {
    easy: [
      enc('a2_e1', '前哨', C2('m g m g m / m m g m m / m d m d m', ['d m g m d', 'm g m g m'])),
      enc('a2_e2', '裂变前哨', C2('m s m s m / m m g m m / m m d m m', ['g m m m g', 'm g s g m'])),
      enc('a2_e3', '盾卫前哨', C2('m g m g m / m m g m m / b m m m b', ['d m g m d', 'm g b g m'])),
    ],
    normal: [
      enc('a2_n1', '洪流', C('m g m g m / g m g m g / m m g m m / m d m d m', ['d m g m d', 'g m b m g', 'm g m g m'])),
      enc('a2_n2', '分裂潮', C('m s m s m / g m g m g / m m s m m / m m d m m', ['s m m m s', 'd g m g d', 'm g s g m'])),
      enc('a2_n3', '母巢', C('m B m B m / g m g m g / m m g m m / m v m v m', ['m g m g m', 'd m g m d', 'g m B m g'])),
      enc('a2_n4', '盾墙', C('m n h n m / m g m g m / m m g m m / b m b m b', ['g m m m g', 'b m g m b', 'm g h g m'])),
      enc('a2_n5', '甲壳', C('m g m g m / m m c m m / m c m c m / m v m v m', ['d m g m d', 'g m c m g', 'd g m g d'])),
    ],
    elite: [
      enc('a2_el1', '女王巢穴', C('m m Q m m / m h m h m / g m g m g / m m m m m', ['s m m m s', 'd g m g d'])),
      enc('a2_el2', '推土方阵', C('m g m g m / m m J m m / b m g m b / m m m m m', ['g m m m g', 'm d g d m'])),
      enc('a2_el3', '棱镜阵列', C('n m P m n / m g m g m / g m m m g / m m m m m', ['b m g m b', 'g d m d g'])),
    ],
    boss: bossTable(2),
  };

  // ---------------- act 3 (hp x1.8, atk x2.6, G.Balance.actScale) ----------------
  G.Data.encounters[3] = {
    normal: [
      enc('a3_n1', '洪流', [W('m m m m m / m g m g m / m m m m m / m m g m m', 4, 2), W('m d m d m / m m m m m / d m m m d', 3, 2),
        W('g m g m g / m m m m m / m g m g m', 3)]),
      enc('a3_n2', '裂变风暴', [W('m m s m m / s m m m s / m m m m m / m m s m m', 4, 2), W('v m s m v / m s m s m / m m v m m', 3, 2),
        W('m m m m m / m m m m m', 2)]),
      enc('a3_n3', '母巢林', [W('B m B m B / m m m m m / m m m m m / m m m m m', 4, 2), W('m h m h m / g m g m g / m m m m m', 3, 2),
        W('d m d m d / m d m d m / m m m m m', 3)]),
      enc('a3_n4', '铁壁', [W('m m m m m / m m c m m / m m m m m / b m b m b', 4, 2), W('n m n m n / m m m m m / m m m m m', 3, 2),
        W('v g v g v / g m g m g / m m m m m', 3)]),
      enc('a3_n5', '大潮', [W('m m m m m / d m d m d / m m m m m / m m m m m', 4, 2), W('s m h m s / m s m h m / m m m m m', 3, 2),
        W('c m m m c / g m g m g / m m m m m', 3)]),
    ],
    elite: [
      enc('a3_el1', '虫群之母', [W('m B Q B m / m m m m m / m m m m m / m m m m m', 4, 2), W('s m s m s / m m m m m / m m m m m', 3)]),
      enc('a3_el2', '钢铁洪流', [W('m m J m m / m m m m m / b m c m b / m m m m m', 4, 2), W('g m g m g / m m m m m / m m m m m', 3)]),
      enc('a3_el3', '棱镜要塞', [W('n h P h n / m m m m m / m m m m m / m m m m m', 4, 2), W('b g b g b / m m m m m / m m m m m', 3)]),
    ],
    boss: bossTable(3),
  };

  // ---------------- 无尽模式 (endless-1) ----------------
  // The endless boss pool (G.Run.endlessPool): every act's boss encounter above, unless it is marked endless: false
  // (e.g. a dedicated final boss: enc(id, name, waves, { endless: false })), plus the endless-only boss encounters
  // listed here (same shape as the act tables; endless: false keeps one out too). New bosses are added in data only:
  // an endless fight picks one of the pool at random (the run's seeded rng), never the boss fought just before.
  // Rewards come from the last act's tables; hp / atk come from G.Run.endlessScale(n, id) (G.Balance.endless).
  G.Data.endlessBosses = [];
})();
