// Battle screen: hand fan, card selection & targeting, end-turn button, detail overlays, autoplay (demo).
// Pipeline: source.playCard/endTurn -> cs.events -> G.FX.consume -> display model -> animation; when FX is idle,
// G.FX.sync(cs) + hand resync. The "source" adapter hides whether the state comes from G.Combat or G.Demo.
(function () {
  const Col = G.Colors;
  const R = () => G.BattleRender;
  const FX = () => G.FX;
  // 3D 阶段 1: the cell under a board point - a standing enemy's sprite first (perspective camera), then the ground
  // (G.Layout.pickAt); taps, drags, aiming, hover and long presses all go through it
  const pickCell = (Lr, x, y) => (R() && R().pickAt ? R().pickAt(Lr, x, y) : G.Layout.cellAt(Lr, x, y));
  const faceCache = {};
  G.Canvas.onResize(() => { for (const k in faceCache) delete faceCache[k]; });

  const TYPE_NAME = { attack: '攻击', skill: '技能', power: '能力' };
  const SCHOOL_NAME = { lightning: '雷电', fire: '火焰', frost: '冰霜', mech: '机械', gravity: '引力', laser: '雷射', time: '时间', neutral: '通用' };
  const RARITY_COLOR = { starter: '#8890b0', common: '#c8d0f0', uncommon: '#44eeff', rare: '#ffcc33' };
  const REASON = { energy: '能量不足', target: '目标无效', status: '战斗已结束' };

  // ---------- sources ----------
  function realSource(cs, opts) {
    opts = opts || {};
    return {
      mode: 'real', cs, autoplay: false, onEnd: opts.onEnd, restartFn: opts.restart,
      playCard: (i, t) => G.Combat.playCard(cs, i, t),
      endTurn: () => G.Combat.endTurn(cs),
      validTargets: (i) => G.Combat.validTargets(cs, i) || [],
      cardDef: (card) => withStacks(cs, G.Cards && G.Cards.resolve ? G.Cards.resolve(card) : G.Data.cards[card.id]),
      enemyDef: (def) => R().resolveEnemy(def),
      cells: (area, t) => (G.Targeting && G.Targeting.cells ? G.Targeting.cells(cs, area, t) : (t ? [t] : [])),
    };
  }

  // ovf1: a power card whose short text depends on the stacks (POWER_STACKED) gets def.powerStacks = the stacks the
  // player would have after playing it (this battle's stacks + the card's), so a second 溢流 in hand reads "×1.5"
  function withStacks(cs, def) {
    if (!def || def.type !== 'power' || !cs || !cs.powers) return def;
    const pe = effectsOf(def).find(e => e.op === 'addPower' && POWER_STACKED[e.power]);
    const have = pe ? cs.powers[pe.power] || 0 : 0;
    if (!(have > 0)) return def;
    return Object.assign({}, def, { powerStacks: have + (typeof pe.stacks === 'number' ? pe.stacks : 1) });
  }

  // ---------- card face rendering (cached per id/upgrade/size) ----------
  function wrapText(g, text, maxW, maxLines) {
    if (G.I18n) text = G.I18n.t(text);  // 简 / 繁: convert the whole text first so a phrase split by a line break keeps its wording
    // hotfix-bosses1: the line breaks come from G.UI.lineBreaks (number tokens whole, bracket words whole, no closing
    // punctuation first or past the box, S3-7 back-off to a nearby punctuation mark), the same chooser as G.UI.wrap
    const lines = G.UI.lineBreaks(g, String(text || ''), maxW).slice(0, maxLines);
    if (lines.length === maxLines && text && lines.join('').length < String(text).replace(/\n/g, '').length) lines[maxLines - 1] = lines[maxLines - 1].slice(0, -1) + '…';
    if (G.I18n) for (const l of lines) G.I18n.mark(l);  // already converted: fillText must not convert a cut line again
    return lines;
  }
  // effect lists come from the planner's data (new ops / areas may appear at any time): read them defensively
  function effectsOf(def) { return Array.isArray(def && def.effects) ? def.effects.filter(ef => ef && typeof ef === 'object') : []; }
  function areaType(ef) { return ef.area == null ? null : typeof ef.area === 'object' ? (ef.area.type || 'single') : String(ef.area); }
  function areaOf(def) {
    for (const ef of effectsOf(def)) {
      if (ef.op === 'chain') return { type: 'chain' };
      if (ef.area) return typeof ef.area === 'object' ? ef.area : { type: ef.area };
    }
    for (const ef of effectsOf(def)) if (ef.op === 'block' || ef.op === 'energy' || ef.op === 'draw' || ef.op === 'summon' || ef.op === 'addPower' || ef.op === 'heal') return { type: ef.op };
    return { type: 'none' };
  }
  // every range type the card touches (union of all its effects), for the pictogram
  function areaTypes(def) {
    const set = new Set();
    for (const ef of effectsOf(def)) {
      if (ef.op === 'chain') set.add('chain');
      else if (ef.area) set.add(areaType(ef));
      else if (ef.op === 'well') set.add('within'); // m5a gravity: a well pulls / collapses around the target
      else if (ef.op === 'beam') for (const d of (ef.from === 'prisms' ? ['star'] : ef.dirs || ['col'])) set.add('beam_' + d); // m5b laser
      else if (ef.op === 'prism') set.add('single');
      else if (ef.op === 'unitsFire' || ef.op === 'lockOn') set.add(ef.op === 'lockOn' ? 'single' : 'units');
      else if (ef.op === 'rotate') set.add('ring'); // time1 E16: the 8 cells around the target turn
      else if (ef.op === 'launch') set.add('launch'); // time1 E15: the target flies up its column
      else if (ef.op === 'scrapUnit') set.add('units');
    }
    return set;
  }
  const LIT = {
    all: () => true,
    lane: (c) => c === 2,
    pierce: (c, r) => c === 2 && r >= 1,
    row: (c, r) => r === 1,
    cross: (c, r) => (c === 2 && r >= 0 && r <= 2) || (r === 1 && c >= 1 && c <= 3),
    splash: (c, r) => c >= 1 && c <= 3 && r <= 2,
    single: (c, r) => c === 2 && r === 1,
    random: (c, r) => (c * 7 + r * 3) % 5 === 0,
    marked: (c, r) => (c * 3 + r * 5) % 4 === 1,
    units: (c, r) => r === 3 && c % 2 === 0,
    within: (c, r) => Math.abs(c - 2) + Math.abs(r - 1.5) <= 2.5,          // m5a gravity
    packed: (c, r) => (c >= 1 && c <= 2 && r >= 1 && r <= 2) || (c === 4 && r >= 2),
    // m5b laser: lines through the target cell (2, 1) of the mini grid; 'star' = rays out of a prism
    beam_col: (c) => c === 2,
    beam_row: (c, r) => r === 1,
    beam_diag: (c, r) => c - 2 === 1 - r,
    beam_anti: (c, r) => c - 2 === r - 1,
    beam_star: (c, r) => (c === 2 || r === 1) && !(c === 2 && r === 1),
    shockLines: (c, r) => r === 1 || c === 1 || c === 3,                     // ns1a 电网连线: a 井 of lines
    rowLane: (c, r) => c === 2 || r === 1,                                    // ns1a 演化弹头 IV: row + column
    // time1 (new-skills v2.1): the new areas / ops
    laneFront: (c, r) => c === 2 && r >= 2,                                  // the column's front enemies
    frontRow: (c, r) => r === 3,                                              // the row next to you
    rowsBetween: (c, r) => r === 1 || r === 2,                                // the middle rows
    hspan: (c, r) => r === 1 && c >= 1 && c <= 3,                             // the target and its left / right
    mostStatus: (c, r) => c === 3 && r === 1,
    ring: (c, r) => Math.abs(c - 2) <= 1 && Math.abs(r - 1.5) <= 1 && !(c === 2 && (r === 1 || r === 2)),
    launch: (c, r) => c === 2 && r <= 2,
  };
  const KNOWN_STATUS = { burn: 1, freeze: 1, shock: 1, weak: 1 };
  function statusGlyph(def) { const ef = effectsOf(def).find(e => e.op === 'status' && KNOWN_STATUS[e.status]); return ef ? ef.status : null; }
  // little pictogram of the card's range on a 5x4 mini grid: all effects merged (playtest G8)
  function drawAreaIcon(g, def, cx, cy, s, color) {
    const types = areaTypes(def);
    const a = areaOf(def);
    const cols = 5, rows = 4, cw = s / cols, x0 = cx - s / 2, y0 = cy - (rows * cw) / 2;
    // any area at all draws the grid; an area shape this table doesn't know yet (new planner content) lights the
    // target cell instead of falling through to an unrelated glyph
    const grid = types.size > 0;
    if (!grid) {
      if (def.type === 'power' && G.UI && G.UI.powerIcon) {
        const pe = effectsOf(def).find(e => e.op === 'addPower');
        // unknown power ids still get an icon: powerIcon builds it from a hash of the id
        G.UI.powerIcon(g, pe && pe.power ? pe.power : def.id, cx, cy, s * 0.62); return;
      }
      const kind = a.type === 'block' ? 'shield' : a.type === 'energy' ? 'energy' : a.type === 'heal' ? 'heart' : a.type === 'summon' ? 'sword'
        : a.type === 'draw' ? 'draw' : def.type === 'attack' ? 'sword' : statusGlyph(def) || 'energy';
      g.save(); g.shadowColor = color; g.shadowBlur = 10;
      if (a.type === 'draw') {
        g.strokeStyle = color; g.lineWidth = 2;
        const k = s / 32;
        for (let i = 0; i < 3; i++) { g.strokeRect(cx + (-9 + i * 5) * k, cy + (-12 + i * 3) * k, 14 * k, 19 * k); }
      } else R().glyph(g, kind, cx, cy, s * 0.42, color);
      g.restore();
      return;
    }
    const fns = [...types].map(t => LIT[t] || (t === 'chain' ? null : LIT.single)).filter(Boolean);
    g.lineWidth = 1;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const on = fns.some(fn => fn(c, r));
      g.fillStyle = on ? Col.rgba(color, 0.85) : 'rgba(120,140,200,0.12)';
      g.fillRect(x0 + c * cw + 1, y0 + r * cw + 1, cw - 2, cw - 2);
    }
    // m5a gravity: pull / well cards get converging arrows (and a ring for wells) over the grid
    const grav = effectsOf(def).find(e => e.op === 'pull' || e.op === 'well');
    if (grav) {
      const gx = x0 + 2.5 * cw, gy = y0 + 1.5 * cw;
      g.save(); g.shadowColor = color; g.shadowBlur = 8; g.strokeStyle = '#ffffff'; g.lineWidth = 1.5; g.lineCap = 'round';
      const dirs = grav.axis === 'col' ? [[-1, 0], [1, 0]] : [[-1, -1], [1, -1], [-1, 0], [1, 0], [0, -1]];
      for (const [dx, dy] of dirs) {
        const len = Math.hypot(dx, dy), ux = dx / len, uy = dy / len;
        const ax = gx + ux * cw * 2.1, ay = gy + uy * cw * 1.6, bx = gx + ux * cw * 0.7, by = gy + uy * cw * 0.55;
        g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by);
        g.moveTo(bx, by); g.lineTo(bx + (ux * 0.9 - uy * 0.55) * cw * 0.45, by + (uy * 0.9 + ux * 0.55) * cw * 0.45);
        g.moveTo(bx, by); g.lineTo(bx + (ux * 0.9 + uy * 0.55) * cw * 0.45, by + (uy * 0.9 - ux * 0.55) * cw * 0.45);
        g.stroke();
      }
      if (grav.op === 'well') {
        g.beginPath(); g.arc(gx, gy, cw * 0.5, 0, Math.PI * 2); g.fillStyle = '#0a0418'; g.fill();
        g.strokeStyle = color; g.lineWidth = 1.8; g.stroke();
      }
      g.restore();
    }
    if (types.has('chain')) {
      g.save(); g.shadowColor = color; g.shadowBlur = 8;
      g.strokeStyle = '#ffffff'; g.lineWidth = 1.6; g.lineJoin = 'round';
      const pts = [[0, 3], [1, 1], [2, 2], [3, 0], [4, 2]];
      g.beginPath();
      pts.forEach(([c, r], i) => g[i ? 'lineTo' : 'moveTo'](x0 + (c + 0.5) * cw, y0 + (r + 0.5) * cw));
      g.stroke();
      g.fillStyle = color;
      pts.forEach(([c, r]) => g.fillRect(x0 + c * cw + 1, y0 + r * cw + 1, cw - 2, cw - 2));
      g.restore();
    }
  }
  // one-line key summary from the effect list, e.g. "4 命中3个", "11 整列", "格挡8".
  // Wording follows the card text in cards.js (polish-2 / playtest-2 G-N4): chain = "命中 N 个" (N = jumps + 1),
  // "全场" (not 全体), "后推" (not 击退); a value that grows during the turn reads "3起" (never "3+", which looks
  // like an upgrade).
  const AREA_WORD = { single: '', row: '整行', lane: '整列', all: '全场', cross: '十字', splash: '溅射', pierce: '穿透', random: '随机', marked: '', within: '周围', packed: '成团', shockLines: '电网', rowLane: '行列',
    laneFront: '列前', frontRow: '', rowsBetween: '中段', hspan: '', mostStatus: '' }; // time1
  const STATUS_WORD = { burn: '燃烧', freeze: '冻结', shock: '感电', weak: '虚弱' };
  // power cards: short trigger summaries. {0},{1}.. are filled with the numbers found in the card text, in order,
  // so balance changes to the numbers stay correct without touching this table.
  const POWER_SHORT = {
    killing_rhythm: '每{0}杀 能量+{1}', harvest: '每{0}杀 抽{1}', chain_explosion: '敌死→爆炸{1}', overload_core: '回合始 能量+{0}',
    high_voltage: '雷电牌→全场感电', storm_cloud: '回合末 落雷{0}×{1}', storm_core: '敌死→闪电{0}', accelerant: '燃烧额外+{0}层',
    inferno: '燃死→爆炸传火', brittle: '冻结敌 伤害+{0}%', eternal_winter: '回合始 冻结{0}敌', shatter: '碎裂冻周围 伤害+{1}',
    assembly_line: '每回合 +1无人机', incendiary_rounds: '单位命中→燃烧', overclock: '单位多开火{0}轮',
    catalyst: '多状态敌 受伤+{1}%', ember_recycle: '燃死→单位攻+{0}', echo: '下张攻击 再结算', cold_fracture: '闪电打冻结 伤害×2',
    high_gravity: '互撞伤害+{0}', event_horizon: '回合末 塌缩{0}起',  // hotfix-m5a: like 奇点 / 黑洞 "塌缩5起"
    photon_reactor: '回合始 充能+{0}', laser_matrix: '回合末 光束{0}', charge: '下张光束 每击+{0}', // m5b laser
    holo_mirror: '下一张 镜像', overflow: '击杀溢出→后方', plasma_ignition: '燃电敌死→闪电', // ns1a
    // time1 (new-skills v2.1): numbers in card-text order
    time_tear: '倒带每格 伤{1}', time_capsule: '下张牌 重演', eternal_corridor: '首张攻击 重演', doomsday_clock: '倒数{0} 全场{2}',
    backburn: '倒带→燃烧结算', accumulator: '回合末 保留牌放电', sealed_thunder: '闪电存入冰中', furnace_core: '满{1}热 全场{2}',
    anvil: '冻结撞击+{0}', reflection: '挡下→反射光束', grating_counter: '挡下→充能',
  };
  // ovf1: what the short text adds for the stacks the player will have (def.powerStacks, see withStacks): 溢流 at 2+
  // stacks shows its carry multiplier, e.g. "击杀溢出→后方 ×1.5"
  const mulText = (m) => String(Math.round(m * 100) / 100);
  const POWER_STACKED = {
    overflow: (s) => (s >= 2 && G.Effects && G.Effects.overflowMul ? '×' + mulText(G.Effects.overflowMul(s)) : ''),
  };
  // m5c (bugsweep-1 §4.2): narrower wording for hand cards whose key line would otherwise be cut with "…" (64 px cards on
  // a 375-wide phone). Used only when the normal key line does not fit. Takes the normal key parts and returns
  // [[text, [indexes of the normal parts it shows]], ...], so the upgrade highlight and the numbers stay right.
  const KEY_COMPACT = {
    immolate: (p) => [[p[0], [0]], [p[2].replace('燃烧', '燃') + ' ' + p[1], [2, 1]]],  // 3 全场 / 燃1 自伤3
    overcharge: (p) => [[p[0].replace('本轮单位', '本轮'), [0]], [p[1], [1]]],          // 本轮攻+2 / 单位齐射
    drone_swarm: (p) => [[p[0].replace(/^召唤/, ''), [0]], [p[1], [1]]],               // 3架无人机 / 单位齐射
    converge: (p) => [[p[0], [0]], [p[1].replace('互撞', '撞'), [1]]],                  // 4 溅射 / 横拉2 撞1
    rainbow_cannon: (p) => [[p[0].replace(' ', ''), [0]], [p[1], [1]]],                 // 24光束整列 / 棱镜1回合

    // time1 (new-skills v2.1) on 64 px cards
    rewind_shot: (p) => (p.length > 2 ? [[p[0].replace(' 伤害', '') + ' ' + p[2], [0, 2]], [p[1], [1]]] : [[p[0], [0]], [p[1], [1]]]), // 8 倒带2 / 引信5
    spark_plug: (p) => [[p[0].replace(' 伤害', '') + ' ' + p[1].replace('燃烧', '燃'), [0, 1]], [p[2], [2]]],               // 3 燃2 / 热量+2
    disassemble: (p) => [[p[0], [0]], [p[1].replace('能量', '能') + ' ' + p[2], [1, 2]]],                                   // 拆单位 / 能+1 抽2
    total_reflection: (p) => [[p[0].replace(' 光束整列', '光束'), [0]], [p[1], [1]]],                                      // 等量光束 / 弃格挡
  };
  // first clause of the card text (fallback for content this table doesn't know yet)
  function textClause(def, max) {
    return String(def.text || '').replace(/【[^】]*】/g, '').replace(/（[^）]*）/g, '').replace(/\s+/g, '').split(/[，。；：]/)[0].slice(0, max || 8);
  }
  function powerShort(def) {
    const pe = effectsOf(def).find(e => e.op === 'addPower');
    const key = (pe && POWER_SHORT[pe.power]) ? pe.power : POWER_SHORT[def.id] ? def.id : null;
    const nums = String(def.text || '').match(/\d+/g) || [];
    if (key) {
      const base = POWER_SHORT[key].replace(/\{(\d)\}/g, (m, i) => nums[+i] != null ? nums[+i] : '').replace(/[×+]$/, '');
      const extra = def.powerStacks && POWER_STACKED[key] ? POWER_STACKED[key](def.powerStacks) : '';
      return extra ? base + ' ' + extra : base;
    }
    // unknown power: first clause of its text, without parentheses
    return textClause(def, 10);
  }
  // numbers in effects may be scaling objects ({base, per, k, max}) or names ('atk'): "6起" / "" instead of [object]
  function nv(v) {
    if (v == null) return '';
    if (typeof v === 'number') return v;
    if (typeof v === 'object') return v.base != null ? v.base + '起' : v.n != null ? v.n + '起' : '';
    return /^\d+$/.test(String(v)) ? v : '';
  }
  const num = (v) => (typeof v === 'number' ? v : v && typeof v === 'object' && typeof v.base === 'number' ? v.base : NaN);
  // "命中 N 个": a chain with `jumps` hops hits jumps + 1 enemies (cards.js text); growing jumps -> "命中3个起"
  function hitsWord(jumps) {
    if (jumps && typeof jumps === 'object' && jumps.per === 'hand') return '命中随手牌'; // time1 静电积累 / 雷霆齐射
    const n = num(jumps);
    if (!(n >= 0)) return '';
    return '命中' + (n + 1) + '个' + (typeof jumps === 'object' ? '起' : '');
  }
  // key parts: damage first ("7 溅射 燃烧3", not "燃烧3 7 溅射")
  function keyParts(def) {
    if (def.type === 'power') return [powerShort(def) || String(def.name || '')];
    const parts = [];
    const dmgFirst = (e) => (e.op === 'damage' || e.op === 'chain' || e.op === 'beam' ? 0 : 1);
    const effs = effectsOf(def).slice().sort((a, b) => dmgFirst(a) - dmgFirst(b));
    for (const ef of effs) {
      const area = areaType(ef);
      const aw = area ? (AREA_WORD[area] != null ? AREA_WORD[area] : '') : '';
      let p = '';
      try {
        switch (ef.op) {
          case 'damage': {
            const rn = area === 'random' && ef.area && typeof ef.area === 'object' ? num(ef.area.n) : NaN;
            const times = num(ef.times) > 1 ? num(ef.times) : rn > 1 ? rn : 0;
            p = nv(ef.amount) + (times ? '×' + times : '') + ' ' + (aw || '伤害');
            break;
          }
          case 'chain':
            p = (ef.amount != null ? nv(ef.amount) + (ef.grow ? '起' : '') + ' ' : '') + hitsWord(ef.jumps);
            if (ef.status) { parts.push(p); p = (STATUS_WORD[ef.status] || '状态') + (nv(ef.stacks) || ''); }
            break;
          case 'status': p = (STATUS_WORD[ef.status] || '状态') + (nv(ef.stacks) || ''); break;
          case 'block': p = '格挡' + nv(ef.amount); break;
          case 'draw': p = '抽' + (nv(ef.n) || nv(ef.amount) || 1); break;
          case 'energy': p = '能量+' + (nv(ef.amount) || nv(ef.n) || 1); break;
          case 'heal': p = '回复' + nv(ef.amount); break;
          case 'summon': { const u = G.Data.units && G.Data.units[ef.unit]; p = '召唤' + (num(ef.n) > 1 ? num(ef.n) + '架' : '') + (u && u.name ? u.name.replace(/^(拼装|火花)/, '') : ''); break; }
          case 'addPower': {
            if (POWER_SHORT[ef.power]) { p = powerShort(def); break; }
            const pw = G.Data.powers && G.Data.powers[ef.power]; p = pw && pw.name ? pw.name : '能力'; break;
          }
          case 'detonate': p = '引爆' + (STATUS_WORD[ef.status] || '') + (ef.mult ? '×' + nv(ef.mult) : ''); break;
          case 'push': p = '后推' + (nv(ef.rows) || ''); break;
          // m5a gravity: "拉近 互撞2" / "横拉 互撞1" / "奇点 塌缩5起" / "黑洞 塌缩8起"
          case 'pull': p = (ef.axis === 'col' ? '横拉' : '拉近') + (num(ef.steps) > 1 ? num(ef.steps) : '') + (num(ef.blockedDamage) > 0 ? ' 互撞' + num(ef.blockedDamage) : ''); break;
          case 'well': p = (num(ef.turns) > 1 ? '黑洞' : '奇点') + ' 塌缩' + nv(ef.amount) + (num(ef.mass) > 0 ? '起' : ''); break;
          // m5b laser: "4 光束整行" / "9 光束整列" / "11 棱镜十字" / "棱镜2回合" / "充能3"
          case 'beam': {
            const BW = { col: '整列', row: '整行', diag: '斜线', anti: '斜线' };
            const dirs = ef.dirs || ['col'];
            // (acceptance-m5b suggestion 5: from the prisms "11 棱镜十字" - "11 光束棱镜×4向" was cut off on hand cards)
            if (ef.from === 'prisms') { p = nv(ef.amount) + ' 棱镜' + (dirs.length === 4 ? '十字' : '×' + dirs.length + '向'); break; }
            const w = dirs.length > 1 && dirs.every(d => d === 'diag' || d === 'anti') ? '双斜线' : dirs.length > 1 ? '十字' : (BW[dirs[0]] || '');
            // time1 全反射: as much as the block it throws away
            const amt = ef.amount && typeof ef.amount === 'object' && !ef.amount.base && ef.amount.per === 'block' ? '等量' : nv(ef.amount);
            p = amt + ' 光束' + w;
            if (ef.status) { parts.push(p); p = (STATUS_WORD[ef.status] || '状态') + (nv(ef.stacks) || ''); }
            break;
          }
          case 'prism': p = '棱镜' + (num(ef.turns) > 0 ? num(ef.turns) + '回合' : ''); break;
          case 'charge': p = '充能' + nv(ef.n); break;
          case 'unitsFire': p = '单位齐射' + (num(ef.times) > 1 ? '×' + num(ef.times) : ''); break;
          case 'unitBuff': p = (ef.temp ? '本轮' : '') + '单位攻+' + nv(ef.atk); break;
          case 'lockOn': p = '锁定'; break;
          case 'selfDamage': p = '自伤' + nv(ef.amount); break;
          // time1 E31 (new-skills v2.1): "倒带N" / "停摆" / "快进N" / "回放" / "引信N" / "热量+N" / "散热" / "滑行 撞N" /
          // "拆单位" / "自爆×N" / "推开" / "击飞" / "旋转" / "弃格挡"
          case 'rewind': p = '倒带' + (nv(ef.rows) || 1); break;
          case 'halt': p = '停摆'; break;
          case 'advance': p = '快进' + (nv(ef.rows) || 1); break;
          case 'replayLast': p = '回放'; break;
          case 'fuse': p = num(ef.amount) > 0 ? '引信' + nv(ef.amount) : ''; break;
          case 'heat': p = '热量+' + nv(ef.n); break;
          case 'ventHeat': p = '散热'; break;
          case 'slide': p = '滑行' + (ef.amount && ef.amount.per === 'targetMaxHp' ? ' 撞半血' : ef.amount != null && nv(ef.amount) !== '' ? ' 撞' + nv(ef.amount) : ''); break;
          case 'scrapUnit': p = num(ef.mult) > 0 ? '自爆×' + nv(ef.mult) : '拆单位'; break;
          case 'repel': p = '推开'; break;
          case 'launch': p = (ef.amount != null ? nv(ef.amount) + ' ' : '') + '击飞'; break;
          case 'rotate': p = (ef.amount != null ? nv(ef.amount) + ' ' : '') + '旋转'; break;
          case 'loseBlock': p = '弃格挡'; break;
          default: break; // new op: covered by the text fallback below / the long-press text
        }
      } catch (e) { p = ''; }
      if (p && p.trim()) parts.push(p.trim());
      if (parts.length >= 3) break;
    }
    if (!parts.length) parts.push(textClause(def) || String(def.name || ''));
    // time1 E31: a card with the 重演 flag ends on "重演" (still at most 3 parts)
    if (def.rerun) { if (parts.length >= 3) parts.length = 2; parts.push('重演'); }
    return parts;
  }
  function keyLine(def) { return keyParts(def).slice(0, 2).join(' '); }
  // where a one-part summary may break in two: never inside a number, never between a sign and its number, never
  // before a measure word (个/架/层...); prefer a space, an arrow or the end of "召唤"
  function splitWord(str) {
    const ch = Array.from(str), n = ch.length;
    let best = Math.ceil(n / 2), bestScore = 1e9;
    for (let i = 1; i < n; i++) {
      const a = ch[i - 1], b = ch[i];
      if (/[\d+×\-]/.test(a) && /[\d%]/.test(b)) continue;
      if (/\d/.test(a) && /[个架层杀道轮起%敌]/.test(b)) continue;
      if (/[+×\-]/.test(a)) continue;
      let score = Math.abs(i - n / 2);
      if (a === ' ' || a === '→' || (a === '唤' && ch[i - 2] === '召')) score -= 2;
      if (b === ' ') score -= 1.5;
      if (score < bestScore) { bestScore = score; best = i; }
    }
    return [ch.slice(0, best).join('').trim(), ch.slice(best).join('').trim()];
  }
  // fit the key summary: one line, shrinking down to minOne; otherwise two lines (>= minTwo); never silently cut.
  // Returns lines as segments [{t, i}] (i = index of the key part, for the upgrade highlight).
  function fitKey(g, parts, maxW, size, minOne, minTwo) {
    const seg = (list, from) => list.map((t, k) => ({ t, i: from + k }));
    const width = (segs) => g.measureText(segs.map(s => s.t).join(' ')).width;
    const one = seg(parts, 0);
    for (let fs = size; fs >= minOne; fs -= 0.5) { g.font = G.font(fs, '900'); if (width(one) <= maxW) return { lines: [one], fs }; }
    // two lines: split the parts (or the single part, at a word boundary) in the middle
    let a, b;
    if (parts.length > 1) { const m = Math.ceil(parts.length / 2); a = seg(parts.slice(0, m), 0); b = seg(parts.slice(m), m); }
    else { const [x, y] = splitWord(parts[0]); a = [{ t: x, i: 0 }]; b = [{ t: y, i: 0 }]; }
    let fs = Math.min(size, minOne);
    for (; fs > minTwo; fs -= 0.5) { g.font = G.font(fs, '900'); if (Math.max(width(a), width(b)) <= maxW) break; }
    g.font = G.font(fs, '900');
    const clip = (segs) => {
      if (width(segs) <= maxW) return segs;
      let x = segs.map(s => s.t).join(' ');
      while (x.length > 1 && g.measureText(x + '…').width > maxW) x = x.slice(0, -1);
      return [{ t: x + '…', i: -1 }];
    };
    return { lines: [clip(a), clip(b)].filter(l => l.length && l[0].t), fs };
  }
  // which key parts / cost changed from `a` to `b` (upgrade confirm: the changed numbers are highlighted)
  function keyDiff(a, b) {
    if (!a || !b) return null;
    const pa = keyParts(a), pb = keyParts(b);
    const parts = pb.map((p, i) => p !== pa[i]);
    const cost = (a.cost || 0) !== (b.cost || 0);
    return parts.some(Boolean) || cost ? { parts, cost } : null;
  }
  function cardName(def) {
    const n = String(def.name || def.id || '');
    // engine resolve() already appends '+' for upgraded cards; add one only when it is missing (never "++")
    return def.upgraded && !/\+[ⅠⅡⅢⅣⅤⅥⅦⅧ]?$/.test(n) ? n + '+' : n; // ns1a: "演化弹头+Ⅲ" already has it
  }
  // hl (optional): {parts:[bool], cost:bool} from keyDiff() - changed key parts / cost drawn in gold
  function cardFace(def, w, h, hl) {
    const px = G.Canvas.px();
    const hk = hl ? '|h' + (hl.cost ? 'c' : '') + (hl.parts || []).map(b => (b ? 1 : 0)).join('') : '';
    // ns1a: an evolving card's face changes with its level (name suffix, text, range icon)
    const key = def.id + '|' + (def.upgraded ? 1 : 0) + '|' + w + '|' + px.toFixed(3) + hk + (def.level ? '|L' + def.level : '') + (def.powerStacks ? '|S' + def.powerStacks : '') + '|c' + def.cost; // ovf1: stack-dependent key line; daily-ui: the cost (减费 cuts it, A29)
    if (faceCache[key]) return faceCache[key];
    const pad = 8;
    const cv = G.Canvas.makeCanvas((w + pad * 2) * px, (h + pad * 2) * px);
    const g = cv.getContext('2d');
    g.scale(px, px); g.translate(pad, pad);
    const k = w / 74; // size factor
    const color = Col.school[def.school] || '#d8deff';
    const rr = 7 * k;
    const path = () => { g.beginPath(); g.roundRect ? g.roundRect(0, 0, w, h, rr) : g.rect(0, 0, w, h); };
    // body
    path();
    const bg = g.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, def.type === 'power' ? '#1d1240' : '#111a3c'); bg.addColorStop(1, '#070a1a');
    g.fillStyle = bg; g.fill();
    g.save(); g.shadowColor = color; g.shadowBlur = 8 * k;
    g.strokeStyle = color; g.lineWidth = 1.6 * k; path(); g.stroke();
    g.restore();
    // rarity frame (frame colour = school, frame style = rarity): uncommon double line, rare double + gold corners
    if (def.rarity === 'uncommon' || def.rarity === 'rare') {
      const ins = 3.2 * k;
      g.save(); g.strokeStyle = Col.rgba(def.rarity === 'rare' ? '#ffcc33' : color, 0.7); g.lineWidth = 1 * k;
      g.beginPath(); g.roundRect ? g.roundRect(ins, ins, w - ins * 2, h - ins * 2, rr * 0.7) : g.rect(ins, ins, w - ins * 2, h - ins * 2); g.stroke();
      g.restore();
    }
    if (def.rarity === 'rare') {
      g.save(); g.fillStyle = '#ffcc33'; g.shadowColor = '#ffcc33'; g.shadowBlur = 5 * k;
      const c = 9 * k;
      for (const [x, y, sx, sy] of [[0, 0, 1, 1], [w, 0, -1, 1], [0, h, 1, -1], [w, h, -1, -1]]) {
        g.beginPath(); g.moveTo(x, y); g.lineTo(x + sx * c, y); g.lineTo(x + sx * c * 0.35, y + sy * c * 0.35); g.lineTo(x, y + sy * c); g.closePath(); g.fill();
      }
      g.restore();
    }
    g.save(); path(); g.clip();
    // header band + school strip on the left edge
    const hb = g.createLinearGradient(0, 0, 0, 28 * k);
    hb.addColorStop(0, Col.rgba(color, 0.4)); hb.addColorStop(1, Col.rgba(color, 0));
    g.fillStyle = hb; g.fillRect(0, 0, w, 28 * k);
    g.fillStyle = color; g.fillRect(0, 0, 3 * k, h);
    g.restore();
    // cost orb (top-left), name left-aligned after it (stays visible when only the card top shows)
    g.fillStyle = '#1b1606'; g.beginPath(); g.arc(12 * k, 12.5 * k, 9.5 * k, 0, Math.PI * 2); g.fill();
    g.save(); g.shadowColor = '#ffd84a'; g.shadowBlur = 6 * k;
    g.strokeStyle = '#ffe14a'; g.lineWidth = 1.5 * k; g.stroke(); g.restore();
    g.textAlign = 'center'; g.textBaseline = 'middle';
    if (hl && hl.cost) { g.save(); g.shadowColor = '#ffe14a'; g.shadowBlur = 10 * k; g.strokeStyle = '#fff3a0'; g.lineWidth = 1.2 * k; g.beginPath(); g.arc(12 * k, 12.5 * k, 11.5 * k, 0, Math.PI * 2); g.stroke(); g.restore(); }
    g.font = G.font(13 * k, '900'); g.fillStyle = hl && hl.cost ? '#ffe14a' : '#fff7c8'; g.fillText(def.cost, 12 * k, 13 * k);
    let name = cardName(def);
    let fs = 12.5 * k;
    g.font = G.font(fs, '900');
    const nameW = w - 25 * k - 3;
    while (g.measureText(name).width > nameW && fs > 9) { fs -= 0.5; g.font = G.font(fs, '900'); }
    g.textAlign = 'left';
    g.fillStyle = def.upgraded ? '#8dffb0' : '#ffffff';
    // ns1a 演化弹头: the level numeral at the end of the name is the level - a cut name keeps it ("演化…Ⅲ")
    const lv = def.level && G.Cards.ROMAN ? G.Cards.ROMAN[def.level - 1] : '';
    const suf = lv && name.endsWith(lv) ? lv : '';
    if (g.measureText(name).width > nameW) {
      let base = suf ? name.slice(0, -suf.length) : name;
      while (base.length > 1 && g.measureText(base + '…' + suf).width > nameW) base = base.slice(0, -1);
      name = base + '…' + suf;
    }
    g.fillText(name, 24 * k, 13.5 * k);
    // area pictogram
    drawAreaIcon(g, def, w / 2, 41 * k, 32 * k, color);
    // type line (bugsweep-2: not on tiny tiles, < 60 wide (unlock reveal of 15+ cards): at its 8 px minimum it ran into
    // the key line; the reveal writes the rarity under the tile and the long press shows the rest)
    g.textAlign = 'center';
    g.font = G.font(Math.max(8, 8.5 * k), '700'); g.fillStyle = RARITY_COLOR[def.rarity] || '#c8d0f0';
    if (w >= 60) g.fillText((TYPE_NAME[def.type] || '') + ' · ' + (SCHOOL_NAME[def.school] || ''), w / 2, 60 * k);
    // key line (the one thing to read at a glance): shrinks, then wraps to two lines; full text in the long-press overlay.
    // Hand-sized cards keep the right ~9px free: in a 6-card fan the next card covers it (playtest-2 G-N4).
    const reserve = w <= 80 ? Math.round(9 * k) : 0, kcx = (w - reserve) / 2 + 1;
    const side = w > 80 ? Math.round(9 * k) : 8; // big cards (forge/reward): keep the stroke off the frame
    const kp = keyParts(def), kw = w - side - reserve, kargs = [Math.max(11, 13 * k), Math.max(10, 10.5 * k), 9];
    let fit = fitKey(g, kp, kw, ...kargs);
    const cut = fit.lines.some((l) => l.some((sg) => sg.i < 0));
    if (cut && KEY_COMPACT[def.id]) {
      try {
        const cp = KEY_COMPACT[def.id](kp);
        if (cp.some((c) => typeof c[0] !== 'string' || !c[1].every((i) => i < kp.length))) throw new Error('parts');
        fit = fitKey(g, cp.map((c) => c[0]), kw, ...kargs);
        if (hl && hl.parts) hl = Object.assign({}, hl, { parts: cp.map((c) => c[1].some((i) => hl.parts[i])) });
      } catch (e) { /* keep the normal key line */ }
    }
    g.lineJoin = 'round'; g.lineWidth = 3; g.strokeStyle = 'rgba(5,5,20,0.9)';
    g.font = G.font(fit.fs, '900');
    const ky = fit.lines.length > 1 ? [72 * k, 72 * k + fit.fs + 1] : [77 * k];
    const sp = g.measureText(' ').width;
    fit.lines.forEach((segs, li) => {
      const tw = segs.reduce((s, sg, j) => s + g.measureText(sg.t).width + (j ? sp : 0), 0);
      let x = kcx - tw / 2;
      g.textAlign = 'left';
      segs.forEach((sg) => {
        const on = hl && hl.parts && sg.i >= 0 && hl.parts[sg.i];
        g.strokeText(sg.t, x, ky[li]);
        if (on) { g.save(); g.shadowColor = '#ffe14a'; g.shadowBlur = 6; g.fillStyle = '#ffe14a'; g.fillText(sg.t, x, ky[li]); g.restore(); }
        else { g.fillStyle = '#ffffff'; g.fillText(sg.t, x, ky[li]); }
        x += g.measureText(sg.t).width + sp;
      });
    });
    g.textAlign = 'center';
    // tags
    const tags = [];
    // (power: the type line already says 能力)
    if (def.exhaust) tags.push('消耗');
    if (def.retain) tags.push('保留');
    if (def.innate) tags.push('固有');
    if (tags.length && w >= 60) { // (tiny tiles: no room under the key line, see the type line above)
      const ty = Math.max(h - 9 * k, ky[ky.length - 1] + fit.fs * 0.5 + 6);
      g.font = G.font(Math.max(9, 9 * k), '800'); g.fillStyle = def.type === 'power' ? '#ff8af0' : Col.rgba(color, 0.95); g.fillText(tags.join(' · '), w / 2, Math.min(h - 6, ty));
    }
    const out = { cv, pad, keyY: ky[0] - h / 2, keyH: (ky[ky.length - 1] - ky[0]) + fit.fs };
    faceCache[key] = out;
    return out;
  }
  function drawCard(g, def, x, y, w, h, rot, scale, alpha, dim, hl) {
    const f = cardFace(def, w, h, hl);
    g.save();
    g.translate(x, y); if (rot) g.rotate(rot); if (scale !== 1) g.scale(scale, scale);
    g.globalAlpha = alpha;
    g.drawImage(f.cv, -w / 2 - f.pad, -h / 2 - f.pad, w + f.pad * 2, h + f.pad * 2);
    if (dim) { g.fillStyle = 'rgba(5,5,15,0.55)'; g.beginPath(); g.roundRect ? g.roundRect(-w / 2, -h / 2, w, h, 7) : g.rect(-w / 2, -h / 2, w, h); g.fill(); }
    g.restore();
  }

  // ns1a 演化弹头: a gold frame + sheen over a card whose level just went up (0.6 s)
  // time1 E8 / E30 syncHeld: a retained card that grows while held (蓄雷) shows a battery strip on its lower edge - one
  // cell per turn it was kept (lit) out of heldMax. Read from the hand instance in cs, so a reload shows the same.
  function drawHeld(g, v, w, h) {
    const d = v.def, max = d && d.heldMax;
    if (!max || !S.cs) return;
    const inst = S.cs.hand.find(c => c.uid === v.uid), n = Math.min(max, (inst && inst.held) || 0);
    g.save(); g.translate(v.x, v.y); g.rotate(v.rot || 0); g.scale(v.scale || 1, v.scale || 1); g.globalAlpha = v.alpha == null ? 1 : v.alpha;
    const cwid = 8, gap = 3, tw = max * cwid + (max - 1) * gap, x0 = -tw / 2, y0 = h / 2 - 9;
    for (let i = 0; i < max; i++) {
      g.fillStyle = i < n ? (Col.school.lightning || '#ffe14a') : 'rgba(255,225,74,0.18)';
      g.fillRect(x0 + i * (cwid + gap), y0, cwid, 4);
    }
    g.restore();
  }
  function drawEvoFlash(g, v, w, h) {
    const k = Math.max(0, Math.min(1, v.evoT / 0.6));
    g.save(); g.translate(v.x, v.y); if (v.rot) g.rotate(v.rot); if (v.scale !== 1) g.scale(v.scale, v.scale);
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha = k * (G.FX && G.FX.reduceFlash ? 0.4 : 0.8);
    g.strokeStyle = '#ffd84a'; g.lineWidth = 3;
    g.beginPath(); g.roundRect ? g.roundRect(-w / 2, -h / 2, w, h, 8) : g.rect(-w / 2, -h / 2, w, h); g.stroke();
    g.globalAlpha = k * 0.25; g.fillStyle = '#fff1a8'; g.fillRect(-w / 2 + 3, -h / 2 + 3, w - 6, h - 6);
    g.restore();
  }
  // ns1a HUD probe: a hand card's rotated / scaled box (owner = card uid)
  function probeCard(g, P, v, w, h) {
    g.save(); g.translate(v.x, v.y); if (v.rot) g.rotate(v.rot); if (v.scale !== 1) g.scale(v.scale, v.scale);
    P.rec(g, 'card:' + v.uid, 'chrome', v.uid, -w / 2, -h / 2, w, h, { poly: true });
    g.restore();
  }

  // ---------- screen state ----------
  const S = {
    src: null, cs: null, ctx: null,
    hand: [],          // views: {uid, card, def, x, y, rot, scale, alpha}
    leaving: [], flying: [], toasts: [],
    selected: null,    // uid
    targets: [], targetSet: new Set(),
    drag: null, lastDrag: null, hover: null,
    overlay: null,     // {kind:'card'|'enemy', ...}
    dirty: true, endT: 0, ai: { phase: 'idle', t: 0, pick: null }, pressBtn: false,
    time: 0, ver: 0,
    // visual-2 A 战况 (src/ui/intel.js): open = panel expanded; sm = G.Intel.summary of the state the screen shows
    // (recomputed once per state change - S.dirty / events -> stale - when no animation is pending); rect = the panel as
    // last laid out; press = a press began on it
    intel: { open: false, sm: null, stale: true, rect: null, press: false },
  };
  G.BattleUI = { realSource, cardFace, drawCard, wrapText, keyLine, keyParts, keyDiff, cardName, state: S, invalidateForecast };
  // test hooks (tests/e2e/hand-layout.e2e.js)
  G.BattleUI.debug = {
    cardAt: (x, y) => cardAt(x, y), layoutHand: () => layoutHand(),
    // selected card box + its hint pill (hand-layout e2e: neither may cover the end-turn button)
    selectedRects() {
      const v = S.hand.find(h => h.uid === S.selected);
      if (!v) return null;
      const Lr = L(), hw = Lr.hand.cardW * v.scale / 2, hh = Lr.hand.cardH * v.scale / 2;
      // (the hint shows for no-target cards only; its geometry is reported for any card so the test covers it)
      const hint = hintRect(G.Canvas.ctx || document.createElement('canvas').getContext('2d'), v);
      return { card: { x: v.x - hw, y: v.y - hh, w: hw * 2, h: hh * 2 }, hint, endBtn: Lr.endBtn, target: v.def.target };
    },
    // energy pips (energy-pips e2e): reserved strip, every pip box + state, the selected card's cost / shortfall.
    // live = computed now from the state; drawn = what the last frame drew (null before the first battle frame)
    energyPips: () => pipModel(L()),
    energyPipsDrawn: () => S.pipDrawn || null,
    energyPipRect: () => (L().pips ? Object.assign({}, L().pips) : null),
    // toast boxes as drawn (energy-pips e2e: toasts stay above the pips)
    toastRects() {
      const g = G.Canvas.ctx || document.createElement('canvas').getContext('2d');
      g.save(); const out = S.toasts.map((ts, i) => toastRect(g, L(), ts, i)); g.restore();
      return out;
    },
    toast: (text, color) => toast(text, color),
    // what a tap at logical (x, y) would hit first: { endTurn, card uid } (energy-pips e2e, acceptance S3-2)
    tapTarget(x, y) { const t = tapTarget(x, y); return { endTurn: t.endTurn, uid: t.card ? t.card.uid : null }; },
    // visual-2 A 战况: { shown, open, sm, button rect, tap rect, panel rect } (tests/e2e/intel.e2e.js)
    intel() { const Lr = L(); return { shown: intelShown(), open: S.intel.open, sm: S.intel.sm, btn: Lr.intelBtn, hit: Lr.intelHit, panel: S.intel.open ? S.intel.rect : null }; },
    setIntel(open) { S.intel.open = !!open && intelShown(); },
    // time1 E32 (tests/e2e/move-preview.e2e.js): the move preview as the last frame used it (null = none)
    movePreview: () => (S.movePv ? S.movePv.v : null),
    movePreviewKey: () => (S.movePv ? S.movePv.k : null),
    setHover(cell) { S.hover = cell || null; },
  };

  function L() { return G.Canvas.L; }
  function handIndex(uid) { return S.cs.hand.findIndex(c => c.uid === uid); }
  function viewOf(uid) { return S.hand.find(v => v.uid === uid); }
  function defOf(card) { try { return S.src.cardDef(card) || fallbackDef(card); } catch (e) { return fallbackDef(card); } }
  function fallbackDef(card) { return { id: card.id, name: card.id, cost: 1, type: 'attack', school: 'neutral', rarity: 'common', target: 'none', text: '', effects: [] }; }
  // delay (fx-3): the toast fades in later, e.g. after the overflow '+N' pop over a unit has been read
  function toast(text, color, delay) { S.toasts.push({ text, color: color || '#ffffff', t: -(delay || 0), life: 1.3 }); if (S.toasts.length > 3) S.toasts.shift(); }
  function key(c) { return c.col + ',' + c.row; }

  function select(uid) {
    S.selected = uid;
    S.targets = []; S.targetSet = new Set();
    if (uid == null) return;
    const i = handIndex(uid);
    if (i < 0) { S.selected = null; return; }
    try { S.targets = S.src.validTargets(i) || []; } catch (e) { S.targets = []; }
    S.targetSet = new Set(S.targets.map(key));
  }
  function canAfford(v) { const e = S.cs && S.cs.energy != null ? S.cs.energy : FX().model.energy; return (v.def.cost || 0) <= e; }
  // time1 E13: the engine's own answer (G.Combat.canPlay: no units for 自爆指令 / 拆解 / 殉爆协议, nothing to replay for
  // 回放); demo states without it are always playable
  function cardPlayable(cs, def) { return !(cs && cs.hand && G.Combat && G.Combat.canPlay) || G.Combat.canPlay(cs, def); }
  function playable(v) { return cardPlayable(S.cs, v.def); }
  function usable(v) { return canAfford(v) && playable(v); }
  function unplayableText(def) { return def && def.playableIf === 'units' ? '没有单位' : def && def.playableIf === 'lastPlayed' ? '本回合没有可回放的牌' : '现在不能打出'; }

  function syncHand(initial) {
    const cs = S.cs, Lr = L();
    const ids = new Set(cs.hand.map(c => c.uid));
    for (let i = S.hand.length - 1; i >= 0; i--) {
      const v = S.hand[i];
      if (!ids.has(v.uid)) { S.hand.splice(i, 1); v.t = 0; S.leaving.push(v); }
    }
    const next = [];
    cs.hand.forEach((card, i) => {
      let v = viewOf(card.uid);
      if (!v) {
        const d = Lr.drawPile;
        v = { uid: card.uid, card, def: defOf(card), x: d.x + d.w / 2, y: d.y + d.h / 2, rot: -0.6, scale: 0.3, alpha: 0, delay: initial ? i * 0.07 : i * 0.04 };
      } else {
        const lv = v.def && v.def.level;
        v.card = card; v.def = defOf(card);
        if (lv && v.def.level > lv) v.evoT = 0.6; // ns1a 演化弹头: the face just levelled up - flash it
      }
      next.push(v);
    });
    S.hand = next;
    if (S.selected != null && !ids.has(S.selected)) select(null);
    else if (S.selected != null) select(S.selected);
  }

  // hand layout -> target transform per view.
  //   n <= 7: one gently curved fan row (playtest-3: 7 cards - obsidian core's first turn - in two rows hid the back
  //           row's key line and taps on it hit the front row; one row keeps every card's left part visible).
  //   n >= 8: two rows (back row = first ceil(n/2) cards, its top 44px - cost + name - stays visible above the
  //           front row). With 10 cards every card keeps its full width (>= 59 CSS px on a 360px phone).
  const TWO_ROW_MIN = 8, ROW_OFFSET = 44;
  function rowXs(m, cw, W) {
    if (m <= 0) return [];
    const step = m > 1 ? Math.min(cw + 4, (W - 16 - cw) / (m - 1)) : 0;
    const x0 = W / 2 - (cw + step * (m - 1)) / 2 + cw / 2;
    const xs = []; for (let i = 0; i < m; i++) xs.push(x0 + i * step);
    return xs;
  }
  function layoutHand() {
    const Lr = L(), n = S.hand.length, cw = Lr.hand.cardW, ch = Lr.hand.cardH;
    if (!n) return [];
    const bottom = Lr.hand.y + Lr.hand.h;
    const selI = S.hand.findIndex(v => v.uid === S.selected);
    let out;
    if (n >= TWO_ROW_MIN) {
      const nb = Math.ceil(n / 2), nf = n - nb;
      const yf = bottom - 4 - ch / 2, yb = yf - ROW_OFFSET;
      const xb = rowXs(nb, cw, Lr.W), xf = rowXs(nf, cw, Lr.W);
      out = S.hand.map((v, i) => i < nb ? { x: xb[i], y: yb, rot: 0, scale: 1, row: 0 } : { x: xf[i - nb], y: yf, rot: 0, scale: 1, row: 1 });
      if (selI >= 0) { const o = out[selI]; o.y = yb - 34; o.scale = 1.12; o.x = Math.max(cw * 0.6, Math.min(Lr.W - cw * 0.6, o.x)); clearEndBtn(o, cw, ch); }
      return out;
    }
    const maxW = Lr.W - 16;
    const step = n > 1 ? Math.min(cw * 0.96, (maxW - cw) / (n - 1)) : 0;
    const total = cw + step * (n - 1);
    const x0 = Lr.W / 2 - total / 2 + cw / 2;
    const mid = (n - 1) / 2;
    const arcK = Math.min(2.5, 14 / Math.max(1, n));
    const angStep = Math.min(0.05, 0.3 / Math.max(1, n));
    const baseY = bottom - ch / 2 - 8 - arcK * mid * mid;
    const spread = selI >= 0 ? Math.max(0, cw * 0.62 - step) : 0;
    out = S.hand.map((v, i) => {
      let x = x0 + i * step;
      if (selI >= 0 && i !== selI) x += (i < selI ? -1 : 1) * spread * (1 - Math.min(1, Math.abs(i - selI) - 1) * 0.3);
      const d = i - mid;
      return { x, y: baseY + d * d * arcK, rot: d * angStep, scale: 1, row: 0 };
    });
    if (selI >= 0) { const o = out[selI]; o.y = baseY - 30; o.rot = 0; o.scale = 1.14; o.x = Math.max(cw * 0.6, Math.min(Lr.W - cw * 0.6, o.x)); clearEndBtn(o, cw, ch); }
    return out;
  }
  // playtest G3 / G-N1: a raised card under the end-turn button (rightmost card of a full hand) only rises as far
  // as the button's bottom edge, so "结束回合" stays visible and tappable while a card is selected
  const END_PAD = 4;
  function clearEndBtn(o, cw, ch) {
    const b = L().endBtn, hw = cw * o.scale / 2, hh = ch * o.scale / 2;
    if (o.x + hw > b.x - END_PAD && o.x - hw < b.x + b.w + END_PAD && o.y - hh < b.y + b.h + END_PAD) o.y = b.y + b.h + END_PAD + hh;
  }
  const rectsHit = (a, b, pad) => a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad;
  // "再点一次 / 上滑 打出" hint for a selected no-target card: above the card; if that would cover the end-turn
  // button or a pile, it sits on the card itself (over the range pictogram) as a shorter "再点打出"
  // ns1a: the plate above the selected card also carries the aiming notes (no lines to link; mirror on the middle column)
  function hintText(v) {
    if (v.def.target === 'none') {
      const gp = gridPreview();
      return gp && !gp.lines.length ? ['没有连线 · 再点 / 上滑 打出', '没有连线 · 再点打出', true] : ['再点一次 / 上滑 打出', '再点打出', false];
    }
    const mp = mirrorPreview();
    if (mp && mp.middle) return ['中间列不投影', '中间列不投影', true];
    if (mp) return ['镜像 → 第 ' + (mp.to.col + 1) + ' 列', '镜像', false];
    return null;
  }
  function hintRect(g, v) {
    const Lr = L(), cw = Lr.hand.cardW, ch = Lr.hand.cardH;
    g.font = G.font(11, '800');
    const ht = hintText(v) || ['再点一次 / 上滑 打出', '再点打出', false];
    let txt = ht[0], hw = g.measureText(txt).width + 18;
    const top = v.y - ch * v.scale / 2;
    let r = { x: Math.max(4, Math.min(Lr.W - hw - 4, v.x - hw / 2)), y: top - 24, w: hw, h: 20, txt, inCard: false };
    // ns1a (hud-overlap R5): the fortress counts too (a plate above the middle card used to sit on it)
    const pl = Lr.player, base = { x: pl.x - pl.r - 4, y: pl.y - pl.r - 4, w: pl.r * 2 + 8, h: pl.r * 2 + 8 };
    // acceptance-ns1a S2-1: and the occupied unit slots (bottom-row units sit right above the middle-left cards). Their
    // box covers the worst drawn frame: art 1.2x, the attack pop 1.45x, the ±1.5 px bob, the 3 px hit recoil, 2 px spare
    const us = FX() && FX().model && FX().model.units || [], uh = 25 * 1.2 * 1.45 / 2 + 1.5 + 3 + 2;
    const slots = us.map(u => { const p = G.BattleRender.unitSlot(Lr, u.slot || 0); return { x: p.x - uh, y: p.y - uh, w: uh * 2, h: uh * 2 }; });
    if ([Lr.endBtn, Lr.drawPile, Lr.discardPile, Lr.pips, base].concat(slots).some(b => b && rectsHit(r, b, 2))) {
      txt = ht[1]; hw = g.measureText(txt).width + 18;
      r = { x: Math.max(4, Math.min(Lr.W - hw - 4, v.x - hw / 2)), y: top + 41 * (cw / 74) * v.scale - 10, w: hw, h: 20, txt, inCard: true };
    }
    r.warn = ht[2];
    return r;
  }

  // which card is drawn at (x,y), with a margin (mx, my)? selected first, then topmost drawn (front row / rightmost)
  function cardHit(x, y, mx, my) {
    const Lr = L(), cw = Lr.hand.cardW, ch = Lr.hand.cardH;
    const order = S.hand.map((v, i) => i);
    const selI = S.hand.findIndex(v => v.uid === S.selected);
    if (selI >= 0) { order.splice(selI, 1); order.push(selI); }
    for (let k = order.length - 1; k >= 0; k--) {
      const v = S.hand[order[k]];
      if (v.delay > 0) continue;
      const dx = x - v.x, dy = y - v.y, c = Math.cos(-v.rot), s = Math.sin(-v.rot);
      const lx = (dx * c - dy * s) / v.scale, ly = (dx * s + dy * c) / v.scale;
      if (Math.abs(lx) <= cw / 2 + mx && Math.abs(ly) <= ch / 2 + my) return v;
    }
    return null;
  }
  // what a tap at (x,y) hits first among the hand and the end-turn button: {card} or {endTurn} (or neither)
  function tapTarget(x, y) {
    const drawnCard = cardHit(x, y, 0, 0);
    if (!drawnCard && G.Layout.inRect(L().endBtn, x, y, 4)) return { endTurn: true, card: null };
    return { endTurn: false, card: drawnCard || cardAt(x, y) };
  }
  // which card is under (x,y)? the card hit with a small margin, else the nearest card inside the hand strip
  function cardAt(x, y) {
    const Lr = L(), cw = Lr.hand.cardW, ch = Lr.hand.cardH;
    const hit = cardHit(x, y, 2, 4);
    if (hit) return hit;
    // generous fallback inside the hand strip: nearest card (by its visible part)
    if (y > Lr.hand.y - 6 && S.hand.length) {
      let best = null, bd = 1e9;
      for (const v of S.hand) {
        const vy = Math.min(Math.max(y, v.y - ch / 2), v.y + ch / 2);
        const d = Math.abs(v.x - x) + Math.abs(vy - y) * 0.5;
        if (d < bd) { bd = d; best = v; }
      }
      if (bd < cw * 0.7) return best;
    }
    return null;
  }

  // Plays are never blocked by animations: the engine resolves immediately and FX queues the new events after
  // the current ones (and hurries the backlog), so fast players can chain cards.
  function play(uid, target) {
    if (S.enemyPhase || S.pendingEnd) { toast('敌方回合中', '#9aa3c8'); return false; }
    const i = handIndex(uid);
    if (i < 0) return false;
    const v = viewOf(uid);
    const res = S.src.playCard(i, target || null) || { ok: false };
    if (!res.ok) {
      toast(v && !playable(v) ? unplayableText(v.def) : REASON[res.reason] || '无法打出', '#ff7a9a');
      G.Audio.play('deny');
      if (v) v.shakeT = 0.3;
      return false;
    }
    // fly the card toward its target
    const Lr = L();
    const tp = target ? G.Layout.cellCenter(Lr, target.col, target.row) : { x: Lr.W / 2, y: Lr.board.y + Lr.board.h * 0.6 };
    if (v) {
      S.hand.splice(S.hand.indexOf(v), 1);
      S.flying.push({ def: v.def, x0: v.x, y0: v.y, x1: tp.x, y1: tp.y, rot: v.rot, scale: v.scale, t: 0, dur: 0.2 });
    }
    G.Audio.play('card');
    select(null);
    S.dirty = true;
    return true;
  }
  // End turn: if card animations are still playing, the request is buffered and runs when they finish.
  function endTurn() {
    if (S.cs.status !== 'playing' || S.enemyPhase || S.pendingEnd) return;
    select(null);
    G.Audio.play('endTurn');
    if (FX().busy) { S.pendingEnd = true; return; }
    doEndTurn();
  }
  function doEndTurn() {
    S.pendingEnd = false;
    if (S.cs.status !== 'playing') return;
    for (const v of S.hand) { v.t = 0; S.leaving.push(v); }
    S.hand = [];
    S.enemyPhase = true;
    S.src.endTurn();
    S.dirty = true;
  }

  function tryPlayAt(cell) {
    const sv = viewOf(S.selected);
    if (sv && !canAfford(sv)) { sv.shakeT = 0.3; toast('能量不足', '#ff7a9a'); G.Audio.play('deny'); return; }
    if (sv && !playable(sv)) { sv.shakeT = 0.3; toast(unplayableText(sv.def), '#ff7a9a'); G.Audio.play('deny'); return; }
    play(S.selected, cell);
  }
  // playtest G6: while a previous card is still resolving, the board on screen can lag behind the engine (an enemy
  // you see may already be dead). Such taps are rejected explicitly (shake + reason), never half-accepted.
  function reject(v, text) {
    if (v) v.shakeT = 0.35;
    toast(text, '#ff7a9a');
    G.Audio.play('deny');
  }
  function shownEnemyAt(cell) {
    for (const e of FX().model.enemies.values()) if (e.col === cell.col && e.row === cell.row && !(e.dying > 0)) return e; // a death ghost is not a target
    return null;
  }
  function userActed() { S.lastUser = S.time; S.ai.phase = 'idle'; S.ai.t = 0; }
  // ---------- 战况 (visual-2 A, src/ui/intel.js) ----------
  // Shown in real fights while the combat is on. The panel is not modal: cards, the end-turn button and the board
  // keep working under the rest of the screen; a tap on the button or the panel, or on blank space, closes it.
  function intelShown() { return !!(G.Intel && S.src && S.src.mode === 'real' && S.cs && S.cs.board && S.cs.status === 'playing'); }
  function intelHit(x, y) {
    if (!intelShown()) return null;
    const Lr = L();
    if (Lr.intelHit && G.Layout.inRect(Lr.intelHit, x, y)) return 'btn';
    if (S.intel.open && S.intel.rect && G.Layout.inRect(S.intel.rect, x, y)) return 'panel';
    return null;
  }
  // last blow that cost hp (who / self-inflicted): the defeat screen words the cause of death from it (end-ui)
  function noteHits(evs) {
    for (const ev of evs) {
      if (!ev || ev.type !== 'playerHit' || !(ev.amount > 0)) continue;
      const hit = { self: !!ev.self, amount: ev.amount, hpAfter: ev.hpAfter, turn: S.cs && S.cs.turn, name: '', tier: '' };
      if (!ev.self && ev.uid != null) {
        const e = FX().model.enemies.get(ev.uid);
        let d = e && e.defObj;
        if (!d && S.cs && S.cs.board && G.Board) { const be = G.Board.enemies(S.cs.board).find(x => x.uid === ev.uid); d = be && (G.Data.enemies && G.Data.enemies[be.def]); }
        if (d) { hit.name = d.name || ''; hit.tier = d.tier || 'normal'; }
      }
      S.lastHit = hit;
    }
  }

  // ---------- autoplay (demo) ----------
  function autoplay(dt) {
    const src = S.src;
    if (!src.autoplay || !src.ai) return;
    if (S.overlay || S.drag || S.cs.status !== 'playing') return;
    if (S.lastUser != null && S.time - S.lastUser < 8) return;
    if (FX().busy || S.dirty) { S.ai.t = 0; return; }
    const ai = S.ai;
    ai.t += dt;
    if (ai.phase === 'idle') {
      if (ai.t < 0.35) return;
      const pick = src.ai();
      ai.t = 0;
      if (!pick) { ai.phase = 'end'; return; }
      const card = S.cs.hand[pick.index];
      ai.pick = { uid: card.uid, target: pick.target };
      select(card.uid);
      if (pick.target) S.hover = pick.target;
      ai.phase = 'aim';
    } else if (ai.phase === 'aim') {
      if (ai.t < 0.45) return;
      S.hover = null;
      play(ai.pick.uid, ai.pick.target);
      ai.phase = 'idle'; ai.t = 0;
    } else if (ai.phase === 'end') {
      if (ai.t < 0.4) return;
      ai.phase = 'idle'; ai.t = 0;
      endTurn();
    }
  }

  // ---------- preview of the area under the finger ----------
  function previewCells() {
    if (S.selected == null || !S.hover) return null;
    if (!S.targetSet.has(key(S.hover))) return null;
    const v = viewOf(S.selected);
    if (!v) return null;
    const bp = beamPreview();
    if (bp) return bp.hits.length ? bp.hits : [S.hover];
    const a = areaOf(v.def);
    if (a.type === 'chain' || a.type === 'single') return [S.hover];
    try {
      const seen = new Set(), out = [];
      for (const ef of v.def.effects || []) {
        if (!ef.area || !S.src.cells) continue;
        const t = typeof ef.area === 'object' ? ef.area.type : ef.area;
        if (t === 'random' || t === 'marked') continue; // not a fixed shape
        for (const c of S.src.cells(ef.area, S.hover) || []) { const k = key(c); if (!seen.has(k)) { seen.add(k); out.push(c); } }
      }
      if (out.length) return out;
    } catch (e) { /* ignore */ }
    return [S.hover];
  }

  // ---------- ns1a aiming previews (docs/design/ns1a.md §2.4 / §3.4 / §4.5): static geometry only, no numbers ----------
  // 电网连线: the lines as soon as the card is selected (no target to aim). -> {lines, cells} | null
  function gridPreview() {
    if (S.selected == null || S.src.mode !== 'real' || !G.Targeting || !G.Targeting.shockLines) return null;
    const v = viewOf(S.selected);
    if (!v || !(v.def.effects || []).some(ef => ef.op === 'damage' && areaType(ef) === 'shockLines')) return null;
    try { return G.Targeting.shockLines(S.cs); } catch (e) { return null; }
  }
  // 全息投影 on and an eligible card aimed: the mirror cell (4 - col, same row) and the cells the copy would touch
  // -> {middle: true} on the middle column | {to, cells} | null
  function mirrorPreview() {
    const cs = S.cs;
    if (S.selected == null || !S.hover || S.src.mode !== 'real' || !cs || !(cs.powers && cs.powers.holo_mirror > 0)) return null;
    if (!S.targetSet.has(key(S.hover))) return null;
    const v = viewOf(S.selected);
    if (!v || v.def.type === 'power' || (v.def.target !== 'cell' && v.def.target !== 'lane')) return null;
    const mc = G.COLS - 1 - S.hover.col;
    if (mc === S.hover.col) return { middle: true };
    const to = { col: mc, row: S.hover.row }, seen = new Set(), cells = [];
    const add = (c) => { const k = key(c); if (!seen.has(k)) { seen.add(k); cells.push(c); } };
    try {
      for (const ef of v.def.effects || []) {
        if (ef.op === 'beam' && G.Laser && G.Laser.preview) { for (const pl of G.Laser.preview(cs, [ef], to)) for (const h of pl.hits) add(h); continue; }
        const t = areaType(ef);
        if (t === 'random' || t === 'marked') continue;
        if (ef.area && S.src.cells) for (const c of S.src.cells(ef.area, to) || []) add(c);
      }
    } catch (e) { /* preview only */ }
    add(to);
    return { to, cells };
  }
  // 溢流 on and a point-cell card with single-target damage aimed: the column behind the target (rows above it)
  function overflowPreview() {
    const cs = S.cs;
    if (S.selected == null || !S.hover || S.src.mode !== 'real' || !cs || !(cs.powers && cs.powers.overflow > 0)) return null;
    if (!S.targetSet.has(key(S.hover)) || S.hover.row <= 0) return null;
    const v = viewOf(S.selected);
    if (!v || v.def.target !== 'cell' || !(v.def.effects || []).some(ef => ef.op === 'damage' && (areaType(ef) || 'single') === 'single')) return null;
    const out = [];
    for (let r = S.hover.row - 1; r >= 0; r--) out.push({ col: S.hover.col, row: r });
    return out;
  }
  function drawGridPreview(g, Lr, gp, t) {
    const col = Col.school.lightning || '#c58bff';
    const px = (c, r) => { const p = G.Layout.pt(Lr, c + 0.5, r + 0.5, 0); return [p.x, p.y]; };
    g.save();
    g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
    for (const l of gp.lines) {
      const [x0, y0] = px(l.c0, l.r0), [x1, y1] = px(l.c1, l.r1);
      g.globalAlpha = 0.55; g.strokeStyle = col; g.lineWidth = 5;
      g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
      g.globalAlpha = 0.9; g.strokeStyle = '#ffffff'; g.lineWidth = 1.3; g.setLineDash([4, 6]); g.lineDashOffset = -t * 30;
      g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); g.setLineDash([]);
    }
    g.restore();
  }
  function drawOverflowPreview(g, Lr, cells, t) {
    const cell = Lr.board.cell;
    g.save();
    g.globalCompositeOperation = 'lighter'; g.lineCap = 'round'; g.lineJoin = 'round';
    cells.forEach((c, i) => {
      const p = G.Layout.pt(Lr, c.col + 0.5, c.row + 1, 0), x = p.x, y = p.y; // on the edge between the cell and the one below
      const k = cell * 0.12 * p.s;
      const steady = G.FX && G.FX.reduceFlash;
      g.globalAlpha = steady ? 0.8 : 0.45 + 0.4 * Math.max(0, Math.sin(t * 6 - i * 0.8));
      g.strokeStyle = '#ffb066'; g.lineWidth = 2.5;
      g.beginPath(); g.moveTo(x - k, y + k * 0.6); g.lineTo(x, y - k * 0.4); g.lineTo(x + k, y + k * 0.6); g.stroke();
    });
    g.restore();
  }

  // time1 E32 位移落点预览 (new-skills v2.1): where the selected card moves each enemy, from the engine's own look-ahead
  // (G.Combat.planMoves: the full playCard on a clone, so hooks / relics count; the save is never written). Real battles
  // only, never while FX plays (the board on screen lags the engine). Cached on (plays made, hand slot, card, target
  // cell): the finger moving inside one cell does not recompute. A move that changes when the rng does (钟摆, random
  // areas) is a "will move" mark only, so the preview never leaks a random result. -> [{uid, from, to, kind, random}]
  const MOVE_OPS = new Set(['rewind', 'advance', 'slide', 'launch', 'repel', 'rotate', 'halt']);
  // 回放 (replayLast) moves enemies when the card it replays does (cs.lastPlayed.effects, the whitelisted ops)
  function movesCard(def, cs) {
    return effectsOf(def).some(ef => MOVE_OPS.has(ef.op) ||
      (ef.op === 'replayLast' && !!(cs && cs.lastPlayed) && effectsOf(cs.lastPlayed).some(x => MOVE_OPS.has(x.op))));
  }
  function movePreview() {
    const cs = S.cs;
    if (S.selected == null || S.src.mode !== 'real' || !cs || !G.Combat || !G.Combat.planMoves || FX().busy) return null;
    const v = viewOf(S.selected), i = handIndex(S.selected);
    if (!v || i < 0 || !movesCard(v.def, cs) || !usable(v)) return null;
    let cell = null;
    if (v.def.target !== 'none') {
      if (!S.hover || !S.targetSet.has(key(S.hover))) return null;
      cell = S.hover;
    }
    const plays = (cs._journal && cs._journal.log ? cs._journal.log.length : 0) + ':' + (cs.playSeq || 0) + ':' + cs.turn + ':' + cs.energy;
    const k = plays + '|' + i + '|' + S.selected + '|' + (cell ? key(cell) : '-');
    if (S.movePv && S.movePv.k === k) return S.movePv.v;
    let out = null;
    try {
      const a = G.Combat.planMoves(cs, i, cell ? cell.col : null, cell ? cell.row : null);
      // the same play with another rng state: whatever lands elsewhere depends on chance
      const alt = Object.assign({}, cs, { rng: G.RNG.fromState((cs.rng.getState() ^ 0x5bd1e995) >>> 0) });
      const b = G.Combat.planMoves(alt, i, cell ? cell.col : null, cell ? cell.row : null);
      const same = (x, y) => x && y && x.kind === y.kind && x.to.col === y.to.col && x.to.row === y.to.row;
      out = a.map((m) => Object.assign({}, m, { random: !same(m, b.find((o) => o.uid === m.uid)) }));
      for (const m of b) if (!a.some((o) => o.uid === m.uid) && m.kind === 'move') out.push(Object.assign({}, m, { to: m.from, random: true }));
    } catch (e) { out = null; }
    S.movePv = { k, v: out };
    return out;
  }
  function drawMovePreview(g, Lr, mp, t) {
    const LO = G.Layout, TIME = Col.school.time || '#f6e3b4', last = Lr.board.rows - 1, cell = Lr.board.cell;
    const HPr = G.HudProbe && G.HudProbe.on ? G.HudProbe : null;
    const steady = G.FX && G.FX.reduceFlash, pulse = steady ? 1 : 0.75 + 0.25 * Math.sin(t * 5);
    const ctr = (c) => LO.cellCenter(Lr, c.col, c.row);
    g.save();
    g.lineCap = 'round'; g.lineJoin = 'round';
    for (const m of mp) {
      const a = ctr(m.from), sc = LO.rowScale(Lr, m.from.row + 0.5), z = cell * 0.16 * sc;
      // × / the clock go on the enemy's body (its art), not on the ground under it where its hp line sits
      const fv = FX().model.enemies.get(m.uid), body = fv && R().bodyPos ? R().bodyPos(Lr, fv) : a;
      if (m.kind === 'move' && m.random) {
        // will move (where depends on chance): dashed frame on its own cell + a double chevron
        const q = LO.cellQuad(Lr, m.from.col, m.from.row, 5);
        g.strokeStyle = Col.rgba(TIME, 0.85 * pulse); g.lineWidth = 1.6; g.setLineDash([4, 4]);
        g.beginPath(); LO.quadPath(g, q); g.stroke(); g.setLineDash([]);
        R().glyph(g, 'rewind', a.x, a.y - cell * 0.3 * sc, 9, Col.rgba(TIME, 0.9));
        if (HPr) HPr.rec(g, 'preview:maybe:' + m.uid, 'preview', m.uid, q.x, q.y, q.w, q.h);
        continue;
      }
      if (m.kind === 'move') {
        const b = ctr(m.to), red = m.to.row === last;
        const col = red ? '#ff3b5c' : TIME;
        // the afterimage left on the cell it leaves
        g.fillStyle = Col.rgba(TIME, 0.16); g.beginPath(); LO.quadPath(g, LO.cellQuad(Lr, m.from.col, m.from.row, 4)); g.fill();
        // the landing cell: dashed frame (red = it will attack from there)
        const q = LO.cellQuad(Lr, m.to.col, m.to.row, 4);
        g.strokeStyle = Col.rgba(col, 0.95 * pulse); g.lineWidth = red ? 2.4 : 2; g.setLineDash([6, 4]); g.lineDashOffset = steady ? 0 : -t * 20;
        g.beginPath(); LO.quadPath(g, q); g.stroke(); g.setLineDash([]);
        // the arrow
        const ang = Math.atan2(b.y - a.y, b.x - a.x), len = Math.hypot(b.x - a.x, b.y - a.y), cut = Math.min(len * 0.3, cell * 0.28);
        const x1 = b.x - Math.cos(ang) * cut, y1 = b.y - Math.sin(ang) * cut;
        g.strokeStyle = Col.rgba('#0a0614', 0.8); g.lineWidth = 5;
        g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(x1, y1); g.stroke();
        g.strokeStyle = col; g.lineWidth = 2.2;
        g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(x1, y1);
        g.moveTo(x1 + Math.cos(ang + 2.5) * z, y1 + Math.sin(ang + 2.5) * z); g.lineTo(x1, y1); g.lineTo(x1 + Math.cos(ang - 2.5) * z, y1 + Math.sin(ang - 2.5) * z);
        g.stroke();
        if (HPr) HPr.rec(g, 'preview:' + (red ? 'land-red' : 'land') + ':' + m.uid, 'preview', m.uid, q.x, q.y, q.w, q.h);
      } else if (m.kind === 'fail') {
        // no way back: ×
        const r = cell * 0.16 * sc;
        g.strokeStyle = 'rgba(10,6,20,0.85)'; g.lineWidth = 5;
        g.beginPath(); g.moveTo(body.x - r, body.y - r); g.lineTo(body.x + r, body.y + r); g.moveTo(body.x + r, body.y - r); g.lineTo(body.x - r, body.y + r); g.stroke();
        g.strokeStyle = '#d8dcf0'; g.lineWidth = 2.4; g.stroke();
        if (HPr) HPr.rec(g, 'preview:fail:' + m.uid, 'preview', m.uid, body.x - r, body.y - r, r * 2, r * 2);
      } else if (m.kind === 'immune') {
        // still immune: the faded clock
        g.globalAlpha = 0.6; R().glyph(g, 'tguard', body.x, body.y, cell * 0.3 * sc, TIME); g.globalAlpha = 1;
        if (HPr) { const r = cell * 0.15 * sc; HPr.rec(g, 'preview:immune:' + m.uid, 'preview', m.uid, body.x - r, body.y - r, r * 2, r * 2); }
      }
      // kind 'delay': the ◀ 延后 part on the boss's intent plate (BattleRender.previewDelay, set before the enemies draw)
    }
    g.restore();
  }

  // m5b laser aiming: the exact light paths (refractions included) of the selected card at the hovered cell, from the
  // engine's own planner on the live state (G.Laser.preview; read only). Real battles only. -> {segs, refracts, hits}
  function beamPreview() {
    if (S.selected == null || !S.hover || S.src.mode !== 'real' || !G.Laser || !G.Laser.preview) return null;
    if (!S.targetSet.has(key(S.hover))) return null;
    const v = viewOf(S.selected);
    if (!v || !(v.def.effects || []).some(ef => ef.op === 'beam')) return null;
    const k = S.selected + '|' + key(S.hover) + '|' + (S.cs.prisms || []).map(p => p.col + ',' + p.row).join(';') + '|' +
      G.Board.enemies(S.cs.board).map(e => e.uid + ':' + e.col + ',' + e.row + (e.status.freeze > 0 ? '*' : '')).join(';');
    if (S.beamPv && S.beamPv.k === k) return S.beamPv.v;
    let out = null;
    try {
      const plans = G.Laser.preview(S.cs, v.def.effects, S.hover);
      if (plans.length) {
        out = { segs: [], refracts: [], hits: [] };
        const seen = new Set();
        for (const p of plans) {
          out.segs.push(...p.segs); out.refracts.push(...p.refracts);
          for (const h of p.hits) if (!seen.has(key(h))) { seen.add(key(h)); out.hits.push(h); }
        }
      }
    } catch (e) { out = null; }
    S.beamPv = { k, v: out };
    return out;
  }
  function drawBeamPreview(g, Lr, bp, t) {
    const cell = Lr.board.cell, pink = Col.school.laser || '#ff3d9a';
    const px = (c, r) => { const p = G.Layout.pt(Lr, c + 0.5, r + 0.5, 0); return [p.x, p.y]; };
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.lineCap = 'round';
    for (const s of bp.segs) {
      const [x0, y0] = px(s.c0, s.r0), [x1, y1] = px(s.c1, s.r1);
      g.globalAlpha = s.gen ? 0.45 : 0.7; g.strokeStyle = pink; g.lineWidth = s.gen ? 3 : 5;
      g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
      // marching dashes: the direction the light travels
      g.globalAlpha = 0.85; g.strokeStyle = '#ffffff'; g.lineWidth = 1.2; g.setLineDash([5, 7]); g.lineDashOffset = -t * 40;
      g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); g.setLineDash([]);
    }
    for (const r of bp.refracts) {
      const [x, y] = px(r.col, r.row), z = cell * (0.32 + 0.06 * Math.sin(t * 8));
      g.globalAlpha = 0.8; g.drawImage(G.Canvas.glow(pink), x - z, y - z, z * 2, z * 2);
    }
    g.restore();
  }

  // ---------- draw helpers ----------
  function drawPiles(g, Lr) {
    const m = FX().model;
    // visual-2 §B.10-1: the label colour is listed in G.Theme.TEXT (contrast >= 4.5:1 on every act theme); 弃牌 is opaque
    // (#ff33aa at 0.85 was 3.83:1 on act 3's edge)
    [[Lr.drawPile, Math.max(0, m.drawCount | 0), PILE_LABEL.draw, '#44eeff', 'rgba(68,238,255,0.85)'], [Lr.discardPile, Math.max(0, m.discardCount | 0), PILE_LABEL.discard, '#ff33aa', '#ff33aa']].forEach(([r, n, label, color, labelColor]) => {
      g.save();
      g.strokeStyle = Col.rgba(color, 0.7); g.lineWidth = 1.2;
      g.fillStyle = 'rgba(10,12,35,0.9)';
      for (let i = 2; i >= 0; i--) {
        g.beginPath(); g.roundRect ? g.roundRect(r.x + 8 + i * 2, r.y + 2 - i * 2, 22, 30, 3) : g.rect(r.x + 8 + i * 2, r.y + 2 - i * 2, 22, 30);
        g.fill(); g.stroke();
      }
      g.font = G.font(12, '800'); g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillStyle = '#ffffff'; g.fillText(n, r.x + 21, r.y + 17);
      g.font = G.font(10, '700'); g.fillStyle = labelColor; g.fillText(label, r.x + 21, r.y + 42);
      if (G.HudProbe && G.HudProbe.on) G.HudProbe.rec(g, label === PILE_LABEL.draw ? 'pile:draw' : 'pile:discard', 'chrome', null, r.x + 8, r.y - 2, 28, 50);
      g.restore();
    });
  }
  function drawEndBtn(g, Lr, t) {
    const b = Lr.endBtn;
    const cs = S.cs, m = FX().model;
    const enabled = cs.status === 'playing' && !S.enemyPhase && !S.pendingEnd;
    const noMoves = enabled && !S.hand.some(v => usable(v));
    const color = noMoves ? '#ffe14a' : '#44eeff';
    g.save();
    if (S.pressBtn) { g.translate(b.x + b.w / 2, b.y + b.h / 2); g.scale(0.95, 0.95); g.translate(-(b.x + b.w / 2), -(b.y + b.h / 2)); }
    g.globalAlpha = enabled ? 1 : 0.4;
    if (enabled) {
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = noMoves ? 0.55 + 0.35 * Math.sin(t * 5) : 0.35;
      g.drawImage(G.Canvas.glow(color), b.x - 14, b.y - 14, b.w + 28, b.h + 28);
      g.globalCompositeOperation = 'source-over';
      g.globalAlpha = 1;
    }
    g.fillStyle = 'rgba(8,14,40,0.92)';
    g.beginPath(); g.roundRect ? g.roundRect(b.x, b.y, b.w, b.h, 12) : g.rect(b.x, b.y, b.w, b.h); g.fill();
    g.strokeStyle = color; g.lineWidth = 2; g.stroke();
    g.font = G.font(14, '900'); g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#ffffff'; g.fillText(S.pendingEnd ? '结束中…' : '结束回合', b.x + b.w / 2, b.y + b.h / 2 + 0.5);
    g.restore();
    if (G.HudProbe && G.HudProbe.on) G.HudProbe.rec(g, 'endBtn', 'chrome', null, b.x, b.y, b.w, b.h);
  }
  // toast box, above the energy pips and the player row (playtest-2 N-e: toasts used to cover the piles / energy /
  // end-turn button). Sets the toast font on g.
  function toastRect(g, Lr, ts, i) {
    g.font = G.font(13, '800'); g.textAlign = 'center'; g.textBaseline = 'middle';
    const top = Lr.pips ? Math.min(Lr.pips.y, Lr.endBtn.y) : Lr.endBtn.y;
    const y = top - 16 - i * 22 - ts.t * 8;
    const w = g.measureText(ts.text).width + 24;
    return { x: Lr.W / 2 - w / 2, y: y - 11, w, h: 22 };
  }

  // ---------- energy pips (手牌旁能量格, decisions 12-06) ----------
  // One pip per point of energy, in the strip canvas.js reserves for them (L.pips: top of the player row, over the
  // end-turn button, PIP_CLEAR below the board; no other display is drawn there, tests/e2e/energy-pips.e2e.js). The
  // top-bar orb stays as it is.
  //   base pips  = cs.energyPerTurn (G.ENERGY_PER_TURN; a daily 超频 day 4): energy refills to it each turn
  //   lit        = the shown energy (the orb's number, FX model); spent pips stay as dim outlines
  //   extra      = energy above the per-turn amount (energy cards / relics): additional, brighter pips (warm rim)
  //   selected / dragged card: the pips it would spend pulse with a white ring; 减少闪光: no pulse, they are dimmed
  //   instead and keep the white ring (acceptance S3-3: a ring alone looked like an extra pip). A cost above the
  //   energy shows the missing pips as red outlines. 0-cost cards highlight nothing. (No X-cost cards exist in
  //   src/data; a non-numeric cost would highlight every lit pip.)
  // Pips sit on a dark tray hugging them. Many pips shrink, then wrap to more rows - always inside L.pips (everything
  // is drawn clipped to it). Board layers never draw into the tray (clipOutPips): elite orbiters / ice that hang past
  // the clearance band go behind it.
  const PIP_MAX = 12.5, PIP_GAP = 0.35, PIP_ROW_GAP = 1.5, TRAY_PAD = 0.75;
  function pipGeom(n, r) {
    let best = { d: 0, rows: 1, per: Math.max(1, n) };
    for (let rows = 1; rows <= Math.max(1, n); rows++) {
      const per = Math.ceil(n / rows);
      const d = Math.min(PIP_MAX, (r.h - PIP_ROW_GAP * (rows - 1)) / rows, r.w / (per * (1 + PIP_GAP) - PIP_GAP));
      if (d > best.d + 1e-9) best = { d, rows, per };
    }
    return best;
  }
  function pipModel(Lr) {
    const r0 = Lr.pips;
    if (!r0 || !S.cs) return null;
    const r = { x: r0.x + TRAY_PAD, y: r0.y + TRAY_PAD, w: r0.w - TRAY_PAD * 2, h: r0.h - TRAY_PAD * 2 }; // room for the tray rim
    const base = Math.max(0, (S.cs.energyPerTurn != null ? S.cs.energyPerTurn : G.ENERGY_PER_TURN) | 0); // daily-ui: 超频 4 (A30)
    const m = FX().model;
    const e = Math.max(0, Math.floor(m.energy || 0)); // same number as the top-bar orb
    const sv = S.selected != null ? viewOf(S.selected) : null;
    const rawCost = sv ? sv.def.cost : null;
    const cn = typeof rawCost === 'number' ? rawCost : /^\d+$/.test(String(rawCost)) ? +rawCost : NaN;
    const xCost = !!sv && rawCost != null && !(cn >= 0);
    const cost = sv && !xCost ? cn || 0 : 0;
    const afford = sv ? canAfford(sv) : true;
    const short = sv && !xCost && cost > e ? cost - e : 0;
    const spend = xCost ? e : Math.min(cost, e);       // lit pips the card would use
    const n = Math.max(base, e + short);
    const geo = pipGeom(n, r);
    const d = geo.d, gap = d * PIP_GAP;
    const rowH = geo.rows * d + (geo.rows - 1) * PIP_ROW_GAP;
    const y0 = r.y + (r.h - rowH) / 2;
    const b = Lr.endBtn, pref = b.x + b.w / 2; // centred over the end-turn button when they fit, else spread left
    const pips = [];
    let tx0 = Infinity, tx1 = -Infinity;
    for (let i = 0; i < n; i++) {
      const row = Math.floor(i / geo.per), k = i - row * geo.per;
      const inRow = Math.min(geo.per, n - row * geo.per);
      const rw = inRow * d + (inRow - 1) * gap;
      const x0 = Math.max(r.x, Math.min(r.x + r.w - rw, pref - rw / 2));
      const state = i < e ? (i >= base ? 'extra' : 'lit') : i < e + short ? 'short' : 'spent';
      const px = x0 + k * (d + gap);
      tx0 = Math.min(tx0, px); tx1 = Math.max(tx1, px + d);
      pips.push({ x: px, y: y0 + row * (d + PIP_ROW_GAP), w: d, h: d, state, blink: spend > 0 && i < e && i >= e - spend });
    }
    // the tray: the pips plus a rim, inside the strip
    const tray = n ? { x: Math.max(r0.x, tx0 - TRAY_PAD - 1.5), y: r0.y, w: 0, h: r0.h } : null;
    if (tray) tray.w = Math.min(r0.x + r0.w, tx1 + TRAY_PAD + 1.5) - tray.x;
    return { rect: { x: r0.x, y: r0.y, w: r0.w, h: r0.h }, tray, base, energy: e, cost: sv ? (xCost ? 'X' : cost) : null, afford, short, spend,
      steady: !!(G.FX && G.FX.reduceFlash), size: d, rows: geo.rows, pips };
  }
  // board / world layers are drawn with the pip tray cut out of the clip (in screen-fixed logical units, so camera
  // shake / zoom never moves the hole): nothing of the board can cover a pip
  function clipOutPips(g, base, pm) {
    if (!pm || !pm.tray) return;
    const t = pm.tray, cur = g.getTransform();
    g.setTransform(base);
    g.beginPath(); g.rect(-1e4, -1e4, 2e4, 2e4); g.rect(t.x, t.y, t.w, t.h); g.clip('evenodd');
    g.setTransform(cur);
  }
  function drawPips(g, Lr, t, pm) {
    if (!pm || !pm.pips.length) return;
    const hi = !!(G.Gfx && G.Gfx.high), steady = pm.steady;
    const pulse = steady ? 1 : 0.5 + 0.5 * Math.sin(t * 9);
    const r = pm.rect, tr = pm.tray;
    g.save();
    g.beginPath(); g.rect(r.x, r.y, r.w, r.h); g.clip(); // never leaves the reserved strip (glows included)
    // tray
    g.fillStyle = 'rgba(6,6,20,0.78)'; g.strokeStyle = 'rgba(255,225,74,0.2)'; g.lineWidth = 1;
    g.beginPath(); g.roundRect ? g.roundRect(tr.x + 0.5, tr.y + 0.5, tr.w - 1, tr.h - 1, (tr.h - 1) / 2) : g.rect(tr.x + 0.5, tr.y + 0.5, tr.w - 1, tr.h - 1);
    g.fill(); g.stroke();
    if (G.HudProbe && G.HudProbe.on) G.HudProbe.rec(g, 'pips', 'chrome', null, tr.x, tr.y, tr.w, tr.h); // the tray (it clips the board layers out)
    for (const p of pm.pips) {
      const cx = p.x + p.w / 2, cy = p.y + p.h / 2, rad = p.w / 2;
      const lit = p.state === 'lit' || p.state === 'extra', ex = p.state === 'extra';
      if (lit) {
        // spend pips: pulse; 减少闪光: steadily dimmed
        const a = p.blink ? (steady ? 0.4 : 0.45 + 0.55 * pulse) : 1;
        if (hi) { // 高: a soft halo and a lit-from-above gem
          g.globalCompositeOperation = 'lighter'; g.globalAlpha = a * (ex ? 0.75 : 0.45);
          const gs = p.w * 1.9;
          g.drawImage(G.Canvas.glow(ex ? '#fff0a0' : '#ffd84a'), cx - gs / 2, cy - gs / 2, gs, gs);
          g.globalCompositeOperation = 'source-over';
          const gr = g.createRadialGradient(cx - rad * 0.3, cy - rad * 0.35, 0, cx, cy, rad);
          if (ex) { gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.55, '#fff3b0'); gr.addColorStop(1, '#ffd84a'); }
          else { gr.addColorStop(0, '#fff7c8'); gr.addColorStop(0.5, '#ffe14a'); gr.addColorStop(1, '#c99a12'); }
          g.fillStyle = gr;
        } else g.fillStyle = ex ? '#fff3b0' : '#ffe14a';
        g.globalAlpha = a;
        g.beginPath(); g.arc(cx, cy, rad, 0, Math.PI * 2); g.fill();
        g.strokeStyle = ex ? '#ffe9a0' : '#fff3a0'; g.lineWidth = ex ? 1.4 : 0.8; g.stroke();
        g.globalAlpha = 1;
      } else if (p.state === 'short') {
        g.globalAlpha = steady ? 1 : 0.55 + 0.45 * pulse;
        g.fillStyle = 'rgba(255,59,92,0.22)'; g.strokeStyle = '#ff3b5c'; g.lineWidth = 1.4;
        g.beginPath(); g.arc(cx, cy, rad - 0.7, 0, Math.PI * 2); g.fill(); g.stroke();
        g.globalAlpha = 1;
      } else { // spent: dark with a dim outline
        g.fillStyle = 'rgba(26,20,5,0.9)'; g.strokeStyle = 'rgba(255,225,74,0.34)'; g.lineWidth = 1;
        g.beginPath(); g.arc(cx, cy, rad - 0.5, 0, Math.PI * 2); g.fill(); g.stroke();
      }
      if (p.blink) { // the pips this card would spend: pure white ring (pulsing, or steady with 减少闪光)
        g.globalAlpha = steady ? 1 : 0.35 + 0.65 * pulse;
        g.strokeStyle = '#ffffff'; g.lineWidth = 1.5;
        g.beginPath(); g.arc(cx, cy, Math.max(1, rad - 0.75), 0, Math.PI * 2); g.stroke();
        g.globalAlpha = 1;
      }
    }
    g.restore();
  }
  const KEYWORDS = [
    ['感电', '受到伤害时额外 +层数 点伤害（暴击）。'],
    ['燃烧', '敌方回合受到等于层数的伤害。'],
    ['冻结', '不移动不攻击，每敌方回合 -1 层；化冻后一回合内冻不住，冻不住的改为虚弱 1 层。'],
    ['虚弱', '攻击伤害 ×0.75，每个敌方回合 -1 层。'],
    ['格挡', '抵挡受到的伤害，回合开始时清零。'],
    ['连锁', '闪电在相邻敌人之间跳跃。'],
    ['穿透', '命中目标及其身后同一列的敌人。'],
    ['溅射', '目标周围一圈也受到伤害。'],
    ['十字', '目标及上下左右四格。'],
    ['消耗', '打出后本场战斗移除。'],
    ['保留', '回合结束时不弃掉。'],
    ['顺延', '回合结束后的击杀也算：能量和抽牌留到你下回合开始时补上。'],
    ['引子', '流派起手牌，给敌人挂上本流派状态。'],
    ['拉近', '引力：把敌人朝目标拉 1 格（只会横拉或往下拉，不会往上提），离目标近的先动。'],
    ['横拉', '引力：只横着把敌人拉向目标那一列。'],
    ['互撞', '被推或被拉的敌人被挡住时，它和挡路的敌人都受伤；引力每拉一次，每个敌人最多受伤一次。'],
    ['撞向', '周围的敌人朝目标拉 1 格，被挡住就互撞，两个都受伤。'],
    ['奇点', '引力井：吸附周围并互撞，回合末塌缩，九宫格受伤；吸得越多越痛，有上限。'],
    ['黑洞', '持续 2 回合的引力井：每回合末吸附，最后塌缩；吸得越多越痛，至多 60。'],
    // ns1a
    ['连线', '同一行或同一列有 2 个以上感电敌人时，首尾之间连一条线，线上每个敌人受一次伤害。'],
    ['镜像', '第 1 和第 5 列、第 2 和第 4 列互为镜像，同一行；中间列没有镜像。'],
    ['溢出', '击杀后多出的伤害；传过去时不再加感电和增伤，护甲、护盾照扣，可以一路往后传。'],
    ['演化', '本场每打出一张演化弹头，所有演化弹头范围升 1 级：单体→十字→九宫格→行与列→全场。'],
    // time1 (new-skills v2.1 §3.1 / §4): [word, text, ops that also bring it up when the card text doesn't say it]
    ['倒带', '敌人往后退到卡上格数内最远的空格，可越过敌人，不进第 1 行；没有空格就不动（无处可退）。'],
    ['延后', '首领推不动：亲手打出的倒带改为它下一招晚 1 回合，每场至多 3 次。', ['rewind']],
    ['时间免疫', '被倒带或停摆过的敌人，到下个玩家回合结束前不能再被倒带或停摆，伤害照吃。', ['rewind', 'halt']],
    ['停摆', '下个敌方回合不前进、不攻击；首领不受影响。'],
    ['重演', '下回合开始时，这张牌的伤害、状态与位移再结算一次；打首领伤害翻倍。'],
    ['快进', '敌人往前（朝你）移动卡上的格数，被挡住就停；这回合不会因此多攻击。'],
    ['引信', '挂在敌人身上，2 回合后以它为中心的九宫格受伤；宿主先死就当场引爆。'],
    ['热量', '出牌累积，跨回合保留；释放（散热、熔芯爆破、炉心满额）时清零。'],
    ['滑行', '敌人往后一直滑到被别的敌人挡住，撞停时双方受伤；滑到顶不算撞停。'],
    ['斥力', '把敌人往外推开，不会推向你；撞上别的敌人才算撞停，撞到棋盘边缘不算。', ['repel', 'launch']],
  ];
  // the keyword lines a card's long-press view shows: words in its text / note, 消耗 / 保留 flags, and (time1) words
  // tied to an op the card runs (斥力 for 推开 / 击飞, 延后 / 时间免疫 for 倒带). At most 4, in table order.
  function cardKeywords(d) {
    const kwText = (d.text || '') + (d.note || ''), ops = new Set(effectsOf(d).map(e => e.op));
    return KEYWORDS.filter(k => kwText.indexOf(k[0]) >= 0 || (k[0] === '消耗' && d.exhaust) || (k[0] === '保留' && d.retain) || (k[2] && k[2].some(op => ops.has(op)))).slice(0, 4);
  }
  const TRAIT_TEXT = {
    explodeOnDeath: '死亡时爆炸，伤害周围 8 格的敌人', split: '死亡时分裂成小怪', shield: '进场带护盾，先扣护盾',
    armor: '护甲：减少受到的伤害', armored: '护甲：减少受到的伤害', heal: '治疗附近的敌人', healer: '治疗附近的敌人', regen: '每回合回复生命',
    summon: '召唤小怪', summoner: '召唤小怪', slow: '移动较慢：每 2 回合前进 1 格',
    selfDestruct: '走到贴脸行时自爆，直接伤害你', holdRow: '停在固定行远程攻击，挡住身后', spawner: '每回合在身边生成小怪',
    freezeResist: '冻结抗性：冻结层数减少', pushImmune: '推不动', stationary: '固定不动，不能被推', crusher: '碾碎前方挡路的普通怪',
    shieldAura: '每回合给附近几行的敌人补护盾', boss: '首领', pattern: '按固定顺序行动（看头顶意图）',
    fission: '血量降到 75% / 50% / 25% 时裂变出小怪', swarmShield: '护盾 = 身边未冻结护卫数 × 倍数',
    passiveSummon: '每个敌方回合往队列里加小怪', link: '共鸣：场上其他敌人每死一只，它也掉血',
    // march: {every} filled in by G.UI.marchText from the live march (每回合 / 每 2 回合)
    march: '{every}向下推进 1 行，一轮受伤够多会被击退', phases: '分阶段：血量降到门槛时进入下一阶段',
  };
  // visual-2 C: one copy of these names, shared by the long-press panels and the desktop side panel (side-panels.js)
  const STATUS_NAME = { burn: '燃烧', freeze: '冻结', shock: '感电', weak: '虚弱', fuse: '引信', halt: '停摆', tguard: '时间免疫', sealed: '封雷' };
  const NONUM = { halt: 1, tguard: 1 }; // time1: states without a count
  const TIER_NAME = { normal: '普通', elite: '精英', boss: '首领' };
  const PILE_LABEL = { draw: '抽牌', discard: '弃牌', exhaust: '消耗' };
  const tierColor = (t) => (t === 'boss' ? '#ff3b5c' : t === 'elite' ? '#ffcc33' : '#9aa3c8');
  // board cells an enemy affects, for the long-press overlay (qa Q7)
  function enemyRanges(e, d, traits, Lr) {
    const out = [], rows = Lr.board.rows, cols = Lr.board.cols;
    const nb = [];
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      if (!dr && !dc) continue;
      const c = e.col + dc, r = e.row + dr;
      if (c >= 0 && r >= 0 && c < cols && r < rows) nb.push({ col: c, row: r });
    }
    if (traits.includes('healer')) out.push({ cells: nb, color: '#6dff9a', label: '绿框：治疗范围（周围 8 格）' });
    if (traits.includes('explodeOnDeath')) out.push({ cells: nb, color: '#ff8a2a', label: '橙框：死亡爆炸范围' + (d.explodeDamage ? '（' + d.explodeDamage + ' 伤害）' : '') });
    if (traits.includes('spawner')) out.push({ cells: nb, color: '#b6ff6a', label: '黄绿框：在这些空格生成小怪' });
    if (traits.includes('shieldAura')) {
      const cells = [];
      for (let r = Math.max(0, e.row - 1); r <= Math.min(rows - 1, e.row + 1); r++) for (let c = 0; c < cols; c++) if (c !== e.col || r !== e.row) cells.push({ col: c, row: r });
      out.push({ cells, color: '#5ab8ff', label: '蓝框：护盾范围（上下各 1 行）' + (d.auraShield ? '，补到 ' + d.auraShield : '') });
    }
    // next move preview
    const frozen = e.status.freeze > 0;
    if (traits.includes('march')) {
      // hotfix-bosses1 round 3: a marching boss's move comes from the next-turn forecast (G.Forecast: the engine's own
      // enemy turn on a clone), never from rules written here. Row = where it stands when your next turn starts; the
      // reason = the clone's events (kind), or for a boss that stays, a static fact (frozen / its march limit / cadence).
      // No forecast (not your turn, FX busy, the fight ends, no fight entity) -> no move line, no frame.
      const ce = S.cs && S.cs.board && G.Board ? G.Board.enemies(S.cs.board).find(x => x.uid === e.uid) : null;
      const fc = ce ? forecast() : null, f = fc && fc.bosses[ce.uid];
      if (f) {
        const m = (G.Traits && G.Traits.P(ce, 'march')) || {}, maxRow = m.maxRow != null ? m.maxRow : 5;
        const cells = f.dir ? [{ col: f.col, row: f.row }] : [];
        if (f.kind === 'stagger') {
          const st = G.Bosses && G.Bosses.staggerState(ce);
          out.push({ cells, color: '#ffffff', label: '白框：若现在结束回合，被击退到第 ' + (f.row + 1) + ' 行' + (st && st.lost < st.need ? '（回合结束时的燃烧等伤害会补够）' : '') });
        } else if (f.kind === 'staggerHeld') out.push({ cells, color: '#ffffff', label: '已打够，但已在最上一行：不后退也不推进' });
        else if (f.kind === 'phase') out.push({ cells, color: '#ffffff', label: '下回合进入下一阶段，不推进' });
        else if (f.kind === 'advance') out.push({ cells, color: '#ffffff', label: '白框：下回合最远走到第 ' + (f.row + 1) + ' 行' });
        else {
          const why = ce.status.freeze > 0 ? '冻结中' : ce.row >= maxRow ? '已推进到底' : m.every > 1 ? '每 ' + m.every + ' 回合推进 1 行' : '';
          out.push({ cells, color: '#ffffff', label: '若现在结束回合：下回合不移动' + (why ? '（' + why + '）' : '') });
        }
      }
    } else if (!frozen && !traits.includes('stationary') && e.row < rows - 1) {
      let steps = e.speed != null ? e.speed : d.speed != null ? d.speed : 1;
      if (traits.includes('slow') && S.cs && S.cs.turn % 2 !== 0) steps = 0;
      let dest = Math.min(rows - 1, e.row + steps);
      if (traits.includes('holdRow') && d.holdRow != null) dest = Math.min(dest, Math.max(e.row, d.holdRow));
      if (dest > e.row) out.push({ cells: [{ col: e.col, row: dest }], color: '#ffffff', label: '白框：下回合最远走到第 ' + (dest + 1) + ' 行' });
      else if (traits.includes('slow')) out.push({ cells: [], color: '#ffffff', label: '这回合不移动（每 2 回合走 1 格）' });
    }
    return out;
  }
  function panel(g, x, y, w, h, color) {
    g.fillStyle = 'rgba(10,10,32,0.96)';
    g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, 12) : g.rect(x, y, w, h); g.fill();
    g.strokeStyle = color; g.lineWidth = 1.5; g.stroke();
  }
  // hotfix-bosses1 round 3: the next-turn forecast (G.Forecast.nextTurn: the engine's enemy turn on a clone), shared by
  // the march move line, bossLines, the boss chevron and its 击退! read-out. Only on your turn with the FX idle, else null.
  // Cached in S.fc; recomputed when events were drained (update), the combat (S.cs) or the FX model (FX.reset) changed,
  // the long-press panel opened, or 250 ms passed (a safety net for direct cs edits; a slow one, > 5 ms, waits 50 x its
  // own time). No state fingerprint as the key: a fingerprint that misses a field would be a second copy of the rules.
  function forecast() {
    const cs = S.cs;
    if (!cs || !G.Forecast || FX().busy || cs.status !== 'playing' || cs.phase !== 'player') return null;
    const f = S.fc, ov = S.overlay && S.overlay.kind === 'enemy' ? S.overlay : null;
    if (f && f.cs === cs && f.model === FX().model && f.overlay === ov && S.time - f.at < Math.max(0.25, f.ms * 0.05)) return f.res;
    const t0 = performance.now();
    const res = G.Forecast.nextTurn(cs);
    const ms = performance.now() - t0;
    S.fc = { res, cs, model: FX().model, overlay: ov, at: S.time, ms };
    S.fcMs = { last: ms, max: Math.max(ms, (S.fcMs && S.fcMs.max) || 0), n: ((S.fcMs && S.fcMs.n) || 0) + 1 }; // debug read-out
    return res;
  }
  function invalidateForecast() { S.fc = null; }
  function enemyTraits(e, d) {
    return (e.traits && e.traits.length ? e.traits : d.traits || []).map(t => typeof t === 'string' ? t : (t.id || t.type || t.name)).filter(t => t !== 'boss');
  }
  // bosses-1 long press on a boss: its live state from the combat (current numbers after the act tuning / phase)
  function bossLines(e, traits) {
    const out = [];
    const cs = S.cs, ce = cs && cs.board && G.Board && G.Board.get(cs.board, e.col, e.row);
    if (!ce || ce.uid !== e.uid || !G.Traits || !G.Bosses) return out;
    const def = G.Data.enemies[ce.def] || {};
    if (def.phases) out.push('第 ' + (ce.phase || 1) + ' 阶段 / 共 ' + (def.phases.length + 1) + ' 阶段' + (G.Bosses.phaseFloor(ce) ? '：再失去 ' + Math.max(0, ce.hp - G.Bosses.phaseFloor(ce)) + ' 生命进入下一阶段' : ''));
    // hotfix-bosses1 round 3 (S3-5): enough damage is only claimed from the forecast - pushed back: the move line says
    // so; frozen: it will not be; on its top row: the move line says so; still short: how much more it takes
    const st = G.Bosses.staggerState(ce);
    if (st && st.lost < st.need) out.push('本轮再受 ' + (st.need - st.lost) + ' 点即被击退（' + st.lost + '/' + st.need + '）');
    else if (st && ce.status.freeze > 0) {
      const fc = forecast(), f = fc && fc.bosses[ce.uid];
      if (f && f.kind === 'stay') out.push('已打够，但冻结中不会被击退');
    }
    const link = G.Traits.P(ce, 'link');
    if (traits.includes('link') && link > 0) out.push('共鸣：每死 1 只其他敌人，它失去 ' + link + ' 生命');
    return out;
  }
  // next move of an enemy, shared by the enemy info overlay and the held-aim peek
  function enemyIntent(e, d, traits, Lr) {
    const frozen = e.status.freeze > 0;
    const atk = e.atk != null ? e.atk : d.atk;
    const it = FX().model.intents && FX().model.intents[e.uid];
    let intent = frozen ? '冻结中：下回合不行动' : (e.row === Lr.board.rows - 1 || d.ranged || e.ranged) ? '下回合：攻击你 ' + atk + ' 点' : traits.includes('stationary') ? '下回合：原地不动' : '下回合：向下推进 1 格';
    if (it && !frozen) {
      const a = it.action || {}, parts = [];
      if (a.attack) parts.push('攻击 ' + a.attack);
      if (a.summon && a.summon.length) parts.push((a.mode === 'deploy' ? '直接投放 ' : '召唤 ') + a.summon.length + ' 只');
      if (a.shieldSelf) parts.push('自身护盾 ' + a.shieldSelf);
      if (a.shieldAll) parts.push('全体护盾 ' + a.shieldAll);
      intent = '下回合：' + (it.name ? '【' + it.name + '】' : '') + (parts.join('，') || '蓄力');
    }
    return { frozen, atk, intent };
  }
  // visual-2 C: everything the long-press enemy panel says about an enemy (model enemy e), as data. drawOverlay draws it;
  // the desktop side panel (src/ui/side-panels.js) draws the same data - no second copy of the text.
  //   ranges: the board highlights with their labels (the overlay draws the frames; rangeLabels are about them)
  //   extra:  the other notes (thaw guard, chill rest, spawner left, boss phase / stagger / link)
  //   ranges / extra of a marching boss come from the next-turn forecast (G.Forecast, see forecast()); traitLines and
  //   desc carry this fight's live march numbers (G.UI.marchText)
  function enemyDetail(e, Lr) {
    Lr = Lr || L();
    const d = e.defObj || {};
    const traits = enemyTraits(e, d);
    // hotfix-bosses1: march numbers in the texts from this fight's live tuning (act 1 / 2 / endless differ)
    const ce = S.cs && S.cs.board && G.Board ? G.Board.enemies(S.cs.board).find(x => x.uid === e.uid) : null;
    const march = ce && G.Traits ? G.Traits.P(ce, 'march') : null, mt = (s) => G.UI.marchText(s, march);
    const ranges = enemyRanges(e, d, traits, Lr);
    const extra = [];
    if (e.thawGuard && !(e.status.freeze > 0)) extra.push('刚解冻：下个敌方回合结束前冻不住（冻它改为虚弱）');
    if (e.chillRest) extra.push('刚冻僵：之后两个敌方回合结束前不会再冻僵');
    // time1 (new-skills v2.1 §6): the time states FX keeps on the display enemy (fx.js enemyTime)
    const ts = e.status || {};
    if (ts.halt > 0) extra.push('停摆：下个敌方回合不前进、不攻击');
    if (ts.tguard > 0) extra.push('时间免疫：下个玩家回合结束前不能再被倒带或停摆');
    if (ts.fuse > 0) extra.push('引信：' + ts.fuse + ' 回合后九宫格受 ' + (e.fuseAmt || 0) + ' 伤害；它先死就当场引爆');
    if (ts.sealed > 0) extra.push('封雷：冰碎或融化时放出 ' + ts.sealed + ' 点闪电');
    if (e.delayed) extra.push('延后：下一招晚 1 回合');
    if (traits.includes('spawner') && d.spawnMax != null) extra.push('还能生成 ' + Math.max(0, d.spawnMax - (e.spawned || 0)) + ' 个');
    bossLines(e, traits).forEach((x) => extra.push(x));
    const { frozen, atk, intent } = enemyIntent(e, d, traits, Lr);
    const statuses = [];
    for (const k in e.status) if (e.status[k] > 0) statuses.push({ k, name: STATUS_NAME[k] || (G.Data.statusNames && G.Data.statusNames[k]) || k, n: NONUM[k] ? '' : e.status[k], glyph: !!STATUS_NAME[k] });
    return {
      e, d, traits, ranges, rangeLabels: ranges.map((r) => r.label), extra, frozen, atk, intent, statuses,
      name: d.name || d.id, tier: TIER_NAME[d.tier] || TIER_NAME.normal, tierColor: tierColor(d.tier),
      hp: '生命 ' + Math.max(0, Math.ceil(e.hp)) + ' / ' + e.maxHp + (e.shield > 0 ? '  护盾 ' + e.shield : ''),
      attack: '攻击 ' + atk + (d.ranged || e.ranged ? '（远程）' : ''),
      traitLines: traits.map((t) => '◆ ' + mt(TRAIT_TEXT[t] || t)), desc: mt(d.text),
    };
  }
  // bugsweep-2: a long press while aiming is an inspection, never a play. While the finger stays down the aim preview
  // keeps following it, and this compact, non-modal panel (drawn over the hand, so the board and the beam paths stay
  // visible) shows the enemy under the finger; releasing just ends the inspection and the card stays selected.
  const PEEK_HINT = '松手结束查看 · 不会出牌';
  function peekEnemy() {
    if (!S.aim || !S.aim.held || !S.hover) return null;
    for (const e of FX().model.enemies.values()) if (e.col === S.hover.col && e.row === S.hover.row && e.dying <= 0) return e;
    return null;
  }
  function drawAimPeek(g, Lr) {
    if (!S.aim || !S.aim.held) { S.peekRect = null; S.peekUid = null; return; }
    const e = peekEnemy(), bottom = Lr.H - (Lr.safe ? Lr.safe.bottom : 0) - 8;
    const px = 14, pw = Lr.W - 28;
    g.save();
    g.textBaseline = 'middle';
    S.peekUid = e ? e.uid : null;
    if (!e) {
      g.font = G.font(12, '800');
      const w = g.measureText(PEEK_HINT).width + 28, y = Lr.hand.y + 14;
      g.fillStyle = 'rgba(8,8,26,0.94)'; g.strokeStyle = 'rgba(180,190,230,0.7)'; g.lineWidth = 1;
      g.beginPath(); g.roundRect ? g.roundRect(Lr.W / 2 - w / 2, y - 13, w, 26, 13) : g.rect(Lr.W / 2 - w / 2, y - 13, w, 26); g.fill(); g.stroke();
      g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.fillText(PEEK_HINT, Lr.W / 2, y + 0.5);
      g.restore();
      S.peekRect = { x: Lr.W / 2 - w / 2, y: y - 13, w, h: 26 };
      return;
    }
    const d = e.defObj || {}, traits = enemyTraits(e, d), { frozen, atk, intent } = enemyIntent(e, d, traits, Lr);
    g.font = G.font(13, '900');
    const il = wrapText(g, intent, pw - 24, 2);
    const st = STATUS_NAME;
    const stat = Object.keys(e.status || {}).filter(k => e.status[k] > 0);
    const ph = 90 + il.length * 18 + (stat.length ? 20 : 0) + 2;
    const py = bottom - ph;
    panel(g, px, py, pw, ph, d.color || '#ff33aa');
    g.fillStyle = '#0a0a20'; // fully opaque: the bright hand cards underneath must not show through
    g.beginPath(); g.roundRect ? g.roundRect(px + 1, py + 1, pw - 2, ph - 2, 11) : g.rect(px + 1, py + 1, pw - 2, ph - 2); g.fill();
    g.textAlign = 'left';
    g.font = G.font(11, '700'); g.fillStyle = 'rgba(200,210,240,0.85)'; g.fillText(PEEK_HINT, px + 12, py + 13);
    const spr = R().enemySprite(d.shape || 'diamond', d.color || '#ff33aa', 56, 'base', R().patternOf(d));
    g.drawImage(spr, px + 8, py + 24, 56, 56);
    let x = px + 72, y = py + 38;
    g.font = G.font(16, '900'); g.fillStyle = '#ffffff'; g.fillText(d.name || d.id, x, y);
    const nw = g.measureText(d.name || d.id || '').width;
    g.font = G.font(11, '700'); g.fillStyle = tierColor(d.tier);
    g.fillText(TIER_NAME[d.tier] || TIER_NAME.normal, x + nw + 8, y + 1);
    y += 25;
    g.font = G.font(13, '800'); g.fillStyle = '#ff7a9a';
    const hpT = '生命 ' + Math.max(0, Math.ceil(e.hp)) + ' / ' + e.maxHp + (e.shield > 0 ? '  护盾 ' + e.shield : '');
    g.fillText(hpT, x, y);
    g.fillStyle = '#ffb0b0'; g.fillText('攻击 ' + atk + (d.ranged || e.ranged ? '（远程）' : ''), x + g.measureText(hpT).width + 14, y);
    y = py + 96;
    g.font = G.font(13, '900'); g.fillStyle = frozen ? '#9fe6ff' : '#ff5a78';
    for (const ln of il) { g.fillText(ln, px + 12, y); y += 18; }
    if (stat.length) {
      let sx = px + 12;
      g.font = G.font(12, '700');
      for (const k of stat) {
        if (sx > px + pw - 70) break;
        if (st[k]) R().glyph(g, k, sx + 6, y, 12, R().STATUS_COLOR[k]);
        else { g.fillStyle = '#c8d0f0'; g.beginPath(); g.arc(sx + 6, y, 4, 0, Math.PI * 2); g.fill(); }
        g.fillStyle = '#ffffff'; g.fillText(((st[k] || (G.Data.statusNames && G.Data.statusNames[k]) || k) + ' ' + (NONUM[k] ? '' : e.status[k])).trim(), sx + 15, y);
        sx += 74;
      }
    }
    g.restore();
    S.peekRect = { x: px, y: py, w: pw, h: ph };
  }
  function drawOverlay(g, Lr) {
    const o = S.overlay;
    if (!o) return;
    g.save();
    g.fillStyle = 'rgba(3,3,12,0.8)'; g.fillRect(0, 0, Lr.W, Lr.H);
    const top = (Lr.safe ? Lr.safe.top : 0) + 12;
    g.font = G.font(12, '700'); g.fillStyle = 'rgba(180,190,230,0.8)'; g.textAlign = 'center'; g.textBaseline = 'top';
    g.fillText('点击任意处关闭', Lr.W / 2, top);
    if (o.kind === 'card') {
      const d = o.def, color = Col.school[d.school] || '#44eeff';
      const w = 150, h = Math.round(w * 1.4), cy = top + 30 + h / 2;
      drawCard(g, d, Lr.W / 2, cy, w, h, 0, 1, 1, false);
      // full rules text + keyword explanations
      const px = 20, pw = Lr.W - 40;
      g.font = G.font(14, '700');
      let upd = [];
      try { upd = d.upgraded && G.UI && G.UI.upgradeDiff ? G.UI.upgradeDiff({ id: d.id, upgraded: true }) : []; } catch (e) { upd = []; }
      // ns1a: `note` = rules that do not fit the 28-character face (caps, edge cases), shown only here
      // acceptance-ns1a S3: only an item's first line gets the 「· 」 bullet; its wrapped lines are indented under the text
      const noteLines = [], noteCont = new Set(), bulletW = g.measureText('· ').width;
      for (const item of d.note ? String(d.note).split('\n') : []) {
        if (noteLines.length >= 4) break;
        wrapText(g, item, pw - 24 - bulletW, 4 - noteLines.length).forEach((x, i) => { if (i) noteCont.add(noteLines.length); noteLines.push(i ? x : '· ' + x); });
      }
      const textLines = wrapText(g, d.text || '', pw - 24, 5), noteAt = textLines.length;
      const lines = textLines.concat(noteLines, upd.map(x => '▲ 已升级：' + x));
      const kws = cardKeywords(d);
      const tgt = { cell: '目标：选择一个敌人', lane: '目标：选择一整列', row: '目标：选择一整行', none: '无需目标：再点一次或上滑打出' }[d.target] || '';
      const ph = 20 + lines.length * 21 + (tgt ? 24 : 0) + kws.length * 34 + 10;
      let y = cy + h / 2 + 14;
      panel(g, px, y, pw, ph, color);
      y += 14;
      g.textAlign = 'left'; g.textBaseline = 'top';
      g.fillStyle = '#ffffff';
      lines.forEach((ln, i) => {
        const cont = noteCont.has(i - noteAt);
        g.fillStyle = ln.indexOf('▲') === 0 ? '#ffe14a' : cont || ln.indexOf('· ') === 0 ? 'rgba(200,214,255,0.92)' : '#ffffff';
        g.fillText(ln, px + 12 + (cont ? bulletW : 0), y); y += 21;
      });
      if (tgt) { g.font = G.font(12, '700'); g.fillStyle = Col.rgba(color, 0.95); g.fillText(tgt, px + 12, y + 2); y += 24; }
      for (const [kw, tx] of kws) {
        g.font = G.font(12, '900'); g.fillStyle = '#ffe14a'; g.fillText(kw, px + 12, y + 4);
        // time1: a 4-character word (时间免疫) pushes its text right instead of running into it
        const tx0 = Math.max(52, 12 + g.measureText(G.I18n ? G.I18n.t(kw) : kw).width + 6);
        g.font = G.font(12, '600'); g.fillStyle = 'rgba(220,228,255,0.9)';
        const l2 = wrapText(g, tx, pw - tx0 - 18, 2);
        l2.forEach((ln, i) => g.fillText(ln, px + tx0, y + 4 + i * 15));
        y += 34;
      }
    } else if (o.kind === 'enemy') {
      const e = o.e, d = e.defObj;
      const pw = Lr.W - 40, px = 20;
      const info = enemyDetail(e, Lr), traits = info.traits;
      // ranges on the board (above the dim backdrop): heal / blast / spawn / shield aura / next move
      const rg = info.ranges;
      for (const r of rg) R().drawCellHighlights(g, Lr, r.cells, r.color, 1.5 + 0.4 * Math.sin(S.time * 5), S.time);
      R().drawCellHighlights(g, Lr, [{ col: e.col, row: e.row }], '#ffffff', 2, S.time);
      const extra = info.rangeLabels.concat(info.extra);
      const { frozen, intent } = info;
      g.font = G.font(12, '600');
      const descLines = wrapText(g, info.desc, pw - 36, 3);
      const hasStatus = Object.keys(e.status || {}).some(k => e.status[k] > 0);
      g.font = G.font(14, '900');
      const intentLines = wrapText(g, intent, pw - 32, 2).length;
      g.font = G.font(12, '600');
      const ph = 118 + 6 + intentLines * 20 + (hasStatus ? 24 : 0) + traits.length * 20 + extra.length * 20 + descLines.length * 18 + 18;
      // panel at the bottom so the board (and the highlighted ranges) stays visible
      const py = Math.max(top + 24, Lr.H - (Lr.safe ? Lr.safe.bottom : 0) - ph - 10);
      panel(g, px, py, pw, ph, d.color || '#ff33aa');
      const spr = R().enemySprite(d.shape || 'diamond', d.color || '#ff33aa', 96, 'base', R().patternOf(d));
      g.drawImage(spr, px + 10, py + 10, 96, 96);
      g.textAlign = 'left'; g.textBaseline = 'top';
      g.font = G.font(19, '900'); g.fillStyle = '#ffffff'; g.fillText(info.name, px + 116, py + 18);
      g.font = G.font(12, '700'); g.fillStyle = info.tierColor;
      g.fillText(info.tier, px + 116, py + 44);
      g.font = G.font(14, '800'); g.fillStyle = '#ff7a9a';
      g.fillText(info.hp, px + 116, py + 66);
      g.fillStyle = '#ffb0b0'; g.fillText(info.attack, px + 116, py + 88);
      let y = py + 118;
      g.font = G.font(14, '900'); g.fillStyle = frozen ? '#9fe6ff' : '#ff5a78';
      for (const ln of wrapText(g, intent, pw - 32, 2)) { g.fillText(ln, px + 16, y); y += 20; }
      y += 6;
      let sx = px + 16;
      g.font = G.font(12, '700');
      for (const s of info.statuses) {
        if (sx > px + pw - 70) continue;
        if (s.glyph) R().glyph(g, s.k, sx + 6, y + 7, 12, R().STATUS_COLOR[s.k]);
        else { g.fillStyle = '#c8d0f0'; g.beginPath(); g.arc(sx + 6, y + 7, 4, 0, Math.PI * 2); g.fill(); }
        g.fillStyle = '#ffffff'; g.fillText((s.name + ' ' + s.n).trim(), sx + 15, y);
        sx += 74;
      }
      if (sx > px + 16) y += 24;
      for (const t of info.traitLines) {
        g.font = G.font(12, '800'); g.fillStyle = '#ffe14a'; g.fillText(t, px + 16, y); y += 20;
      }
      for (const ln of extra) { g.font = G.font(12, '800'); g.fillStyle = '#9ff4ff'; g.fillText('▣ ' + ln, px + 16, y); y += 20; }
      g.font = G.font(12, '600'); g.fillStyle = 'rgba(220,228,255,0.9)';
      descLines.forEach((ln) => { g.fillText(ln, px + 16, y + 4); y += 18; });
    }
    g.restore();
  }

  // ---------- screen ----------
  const screen = {
    enter(ctx) {
      S.ctx = ctx || {};
      S.src = S.ctx.source || G.Demo.createSource({ autoplay: true });
      S.cs = S.src.cs;
      FX().cardDef = (c) => S.src.cardDef(c);
      FX().onToast = (text, color, delay) => toast(text, color, delay);
      FX().enemyDef = (d) => (S.src.enemyDef && S.src.enemyDef(d)) || R().resolveEnemy(d);
      const pendingEvents = S.cs.events && S.cs.events.count > 0;
      FX().reset(S.cs, { withEnemies: !pendingEvents });
      if (R().boxFirst) R().boxFirst(S.cs); // 3D: measure this fight's enemy arts first (render/battle.js artBox)
      S.hand = []; S.leaving = []; S.flying = []; S.toasts = [];
      S.overlay = null; S.drag = null; S.hover = null; S.endT = 0; S.lastUser = null;
      S.pendingEnd = false; S.enemyPhase = false; S.aim = null; S.mouseHover = null; S.endReady = false; S.fastEnd = false; S.lastHit = null;
      S.ai = { phase: 'idle', t: 0, pick: null };
      S.intel = { open: false, sm: null, stale: true, rect: null, press: false }; // 战况 starts collapsed in every fight
      S.ver = (S.ver || 0) + 1;
      if (G.SidePanels) G.SidePanels.reset(); // visual-2 C: a new fight: empty log, nothing pinned
      if (G.UI) G.UI.overlay = null;
      select(null);
      S.dirty = true;
      S.firstSync = true;
    },
    exit() { select(null); },
    update(dt) {
      S.time += dt;
      const cs = S.cs;
      if (cs.events && cs.events.count) {
        const evs = cs.events.drain(); noteHits(evs);
        if (G.SidePanels) G.SidePanels.note(evs, cs); // visual-2 C: the side panel's combat log (read-only)
        FX().consume(evs); S.dirty = true; S.ver++; // S.ver: state version (side panel: rebuild per change, not per frame)
        S.fc = null; // hotfix-bosses1: the next-turn forecast is stale
      }
      FX().update(dt);
      const idle = !FX().busy;
      if (S.dirty) S.intel.stale = true; // 战况: the state changed -> recompute once the screen has caught up
      if (S.dirty && (idle || (FX().pending === 0 && !S.enemyPhase))) {
        // hand can follow as soon as the event queue is drained; the board model reconciles only when fully idle
        syncHand(S.firstSync);
        S.firstSync = false;
        if (idle) { S.dirty = false; FX().sync(cs); S.ver++; }
      }
      if (idle) S.enemyPhase = false;
      // 战况: the numbers of the state on screen (kept while an animation is pending: the engine is ahead of it then)
      if (!intelShown()) { S.intel.sm = null; S.intel.open = false; }
      else if (!S.intel.sm || (idle && S.intel.stale)) { S.intel.sm = G.Intel.summary(cs); S.intel.stale = false; } // per change, not per frame
      if (S.pendingEnd && idle) doEndTurn();
      // hand animation
      const tg = layoutHand();
      const Lr0 = L();
      const k = Math.min(1, dt * 14);
      S.hand.forEach((v, i) => {
        if (v.delay > 0) { v.delay -= dt; return; }
        const t = tg[i];
        if (S.drag && S.drag.active && S.drag.uid === v.uid) {
          const over = S.drag.y < Lr0.hand.y - 10;
          t.x = S.drag.x; t.y = S.drag.y - (over ? Lr0.hand.cardH * 0.62 : 20); t.rot = 0; t.scale = over ? 0.58 : 1.05;
        }
        v.x += (t.x - v.x) * k; v.y += (t.y - v.y) * k; v.rot += (t.rot - v.rot) * k; v.scale += (t.scale - v.scale) * k;
        v.alpha = Math.min(1, v.alpha + dt * 5);
        if (v.shakeT > 0) v.shakeT -= dt;
        if (v.evoT > 0) v.evoT -= dt;
      });
      const Lr = L(), dp = Lr.discardPile;
      for (let i = S.leaving.length - 1; i >= 0; i--) {
        const v = S.leaving[i];
        v.t += dt;
        v.x += (dp.x + dp.w / 2 - v.x) * k; v.y += (dp.y + dp.h / 2 - v.y) * k; v.scale *= (1 - dt * 4); v.alpha -= dt * 3;
        if (v.alpha <= 0) S.leaving.splice(i, 1);
      }
      for (let i = S.flying.length - 1; i >= 0; i--) { const f = S.flying[i]; f.t += dt; if (f.t > f.dur + 0.12) S.flying.splice(i, 1); }
      for (let i = S.toasts.length - 1; i >= 0; i--) { const t = S.toasts[i]; t.t += dt; if (t.t > t.life) S.toasts.splice(i, 1); }
      autoplay(dt);
      // end of combat
      if (cs.status !== 'playing' && !FX().busy) {
        S.endT += dt;
        if (S.endT > (S.fastEnd ? 1.3 : FX().model.bossDown ? 2.6 : 2.0)) {
          S.endT = -1e9;
          if (S.src.mode === 'demo' && S.src.restart) screen.enter(Object.assign({}, S.ctx, { source: S.src.restart() }));
          else if (S.src.onEnd) { S.src.onEnd(cs); }
          else S.endReady = true; // standalone battle: wait for a tap to restart
        }
      }
    },
    draw(g) {
      const Lr = L(), m = FX().model, t = FX().time;
      if (G.UI) { G.UI.btns.length = 0; G.UI.layer = 0; }
      const HPr = G.HudProbe && G.HudProbe.on ? G.HudProbe : null; // ns1a HUD rect probe (tests only)
      if (HPr) HPr.begin();
      const sh = FX().shakeOffset();
      // energy pips of this frame: their tray is cut out of every board / world layer below
      const pm = pipModel(Lr);
      S.pipDrawn = pm;
      g.save();
      clipOutPips(g, g.getTransform(), pm);
      g.translate(sh.x, sh.y);
      const z = FX().zoom;
      if (z !== 1) { const cx = Lr.board.x + Lr.board.w / 2, cy = Lr.board.y + Lr.board.h / 2; g.translate(cx, cy); g.scale(z, z); g.translate(-cx, -cy); }
      R().drawBoard(g, Lr);
      if (HPr) HPr.rec(g, 'board', 'chrome', null, Lr.board.x, Lr.board.y, Lr.board.w, Lr.board.h);
      FX().drawDecals(g);
      R().drawWells(g, Lr, m, t); // m5a gravity wells sit on the board, under the enemies
      // targeting highlights
      if (!S.hover && S.mouseHover && !S.drag) S.hover = S.mouseHover, S.hoverIsMouse = true;
      let pv = null, bp = null, gp = null, mp = null, op = null;
      if (S.selected != null) { gp = gridPreview(); mp = mirrorPreview(); op = overflowPreview(); }
      if (gp && gp.cells.length) R().drawCellHighlights(g, Lr, gp.cells, Col.school.lightning || '#c58bff', 0.75 + 0.25 * Math.sin(t * 6), t);
      if (S.selected != null && S.targets.length) {
        const v = viewOf(S.selected);
        const color = v ? (Col.school[v.def.school] || '#44eeff') : '#44eeff';
        R().drawCellHighlights(g, Lr, S.targets, color, 0.75 + 0.25 * Math.sin(t * 6), t);
        pv = previewCells();
        if (pv) R().drawCellHighlights(g, Lr, pv, '#ffffff', 1.6, t);
        bp = beamPreview();
      }
      if (S.hoverIsMouse) { S.hover = null; S.hoverIsMouse = false; }
      // 战况 open: the ⚔ plates of the enemies that hit you next turn (none under the panel) and the hp bar's hatched loss
      const ism = S.intel.open && intelShown() ? S.intel.sm : null;
      S.intel.rect = ism ? G.Intel.panelLayout(g, Lr, ism) : null;
      R().threats = ism ? G.Intel.threats(ism) : null;
      R().threatAvoid = S.intel.rect;
      R().hpLoss = ism ? ism.dmg.afterBlock : 0;
      // time1 E32: the move preview (a delayed boss shows ◀ 延后 on its intent plate, drawn with the enemies)
      const mvp = movePreview();
      R().previewDelay = mvp && mvp.some(x => x.kind === 'delay') ? new Set(mvp.filter(x => x.kind === 'delay').map(x => x.uid)) : null;
      const fcNow = forecast(); // hotfix-bosses1: boss chevron / 击退! read-out from the next-turn forecast
      R().drawEnemies(g, Lr, m, t, { forecast: fcNow ? fcNow.bosses : null });
      if (R().drawPrisms) R().drawPrisms(g, Lr, m, t); // m5b laser prisms float over their enemies
      // visual-1 acceptance S2-2: the aim preview goes over the (opaque) enemy art - white frames of the cells the card
      // will hit (the tinted fill stays under the enemies) and the laser light path
      if (pv && R().drawCellFrames) R().drawCellFrames(g, Lr, pv, '#ffffff', 1.1);
      if (bp) drawBeamPreview(g, Lr, bp, t);
      if (mvp && mvp.length) drawMovePreview(g, Lr, mvp, t);
      // ns1a: 电网 lines, 全息 mirror copy (cyan frames), 溢流 direction (chevrons up the column)
      if (gp) drawGridPreview(g, Lr, gp, t);
      if (mp && mp.cells && R().drawCellFrames) R().drawCellFrames(g, Lr, mp.cells, '#5ff8ff', 0.7 + 0.3 * Math.sin(t * 5));
      if (op) drawOverflowPreview(g, Lr, op, t);
      R().drawPlayer(g, Lr, m, t);
      FX().drawWorld(g);
      g.restore();
      R().drawTopBar(g, Lr, m, t);
      if (intelShown() && S.intel.sm) G.Intel.drawButton(g, Lr, S.intel.sm, S.intel.open, S.time, !!FX().reduceFlash);
      R().drawQueue(g, Lr, m, t);
      if (S.src.mode === 'demo') {
        g.font = G.font(9, '700'); g.textAlign = 'left'; g.textBaseline = 'middle';
        const auto = S.src.autoplay && !(S.lastUser != null && S.time - S.lastUser < 8);
        g.fillStyle = auto ? 'rgba(255,225,74,0.85)' : 'rgba(150,160,200,0.6)';
        g.fillText(auto ? '演示 · 自动' : '演示 · 手动', 8, Lr.queue.y + Lr.queue.h / 2);
      }
      drawPiles(g, Lr);
      drawEndBtn(g, Lr, t);
      drawPips(g, Lr, S.time, pm);
      FX().drawOverlay(g);
      // hand: non-selected first, selected/dragged last
      const cw = Lr.hand.cardW, ch = Lr.hand.cardH;
      for (const v of S.leaving) drawCard(g, v.def, v.x, v.y, cw, ch, v.rot, Math.max(0.05, v.scale), Math.max(0, v.alpha), false);
      let top = null;
      for (const v of S.hand) {
        if (v.uid === S.selected) { top = v; continue; }
        if (v.delay > 0) continue;
        const sx = v.shakeT > 0 ? Math.sin(v.shakeT * 60) * 4 : 0;
        drawCard(g, v.def, v.x + sx, v.y, cw, ch, v.rot, v.scale, v.alpha, !usable(v));
        drawHeld(g, v, cw, ch);
        if (v.evoT > 0) drawEvoFlash(g, v, cw, ch);
        if (HPr) probeCard(g, HPr, v, cw, ch);
      }
      if (top) {
        const color = Col.school[top.def.school] || '#44eeff';
        g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.55 + 0.25 * Math.sin(t * 6);
        g.drawImage(G.Canvas.glow(color), top.x - cw * 0.95, top.y - ch * 0.8, cw * 1.9, ch * 1.6);
        g.restore();
        const sx = top.shakeT > 0 ? Math.sin(top.shakeT * 60) * 4 : 0;
        drawCard(g, top.def, top.x + sx, top.y, cw, ch, top.rot, top.scale, top.alpha, !usable(top));
        drawHeld(g, top, cw, ch);
        if (HPr) probeCard(g, HPr, top, cw, ch);
        if ((top.def.target === 'none' || hintText(top)) && !(S.drag && S.drag.active)) {
          const hr = hintRect(g, top);
          const hc = hr.warn ? '#ffe14a' : color; // ns1a: "没有连线" / "中间列不投影" stand out
          g.font = G.font(11, '800'); g.textAlign = 'center'; g.textBaseline = 'middle';
          g.fillStyle = hr.inCard ? 'rgba(8,8,26,0.94)' : 'rgba(8,8,26,0.9)'; g.strokeStyle = Col.rgba(hc, hr.inCard || hr.warn ? 1 : 0.8); g.lineWidth = hr.inCard || hr.warn ? 1.5 : 1;
          g.beginPath(); g.roundRect ? g.roundRect(hr.x, hr.y, hr.w, hr.h, 10) : g.rect(hr.x, hr.y, hr.w, hr.h); g.fill(); g.stroke();
          g.fillStyle = hr.warn ? '#ffe98a' : 'rgba(255,255,255,' + (0.75 + 0.25 * Math.sin(t * 5)) + ')';
          g.fillText(hr.txt, hr.x + hr.w / 2, hr.y + hr.h / 2 + 0.5);
          if (HPr) HPr.rec(g, 'hint', 'chrome', top.uid, hr.x, hr.y, hr.w, hr.h);
        }
      }
      // flying (played) cards
      for (const f of S.flying) {
        const k = Math.min(1, f.t / f.dur), e = 1 - Math.pow(1 - k, 2);
        const x = f.x0 + (f.x1 - f.x0) * e, y = f.y0 + (f.y1 - f.y0) * e;
        const color = Col.school[f.def.school] || '#44eeff';
        g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = 1 - k * 0.5;
        g.drawImage(G.Canvas.glow(color), x - 40, y - 40, 80, 80); g.restore();
        if (k < 1) drawCard(g, f.def, x, y, cw, ch, f.rot * (1 - e), f.scale * (1 - e * 0.65), 1 - e * 0.7, false);
      }
      // toasts
      S.toasts.forEach((ts, i) => {
        const a = ts.t < 0.15 ? ts.t / 0.15 : ts.t > ts.life - 0.3 ? (ts.life - ts.t) / 0.3 : 1;
        g.globalAlpha = Math.max(0, a);
        const r = toastRect(g, Lr, ts, i);
        g.fillStyle = 'rgba(8,8,24,0.85)'; g.fillRect(r.x, r.y, r.w, r.h);
        g.fillStyle = ts.color; g.fillText(ts.text, Lr.W / 2, r.y + 11);
        g.globalAlpha = 1;
      });
      if (S.endReady && !S.overlay) {
        const y = Lr.board.y + Lr.board.h * 0.42;
        g.font = G.font(16, '900'); g.textAlign = 'center'; g.textBaseline = 'middle';
        g.globalAlpha = 0.7 + 0.3 * Math.sin(S.time * 4);
        g.fillStyle = 'rgba(8,8,26,0.9)'; g.fillRect(Lr.W / 2 - 90, y - 18, 180, 36);
        g.fillStyle = '#ffffff'; g.fillText('点击重新开始', Lr.W / 2, y);
        g.globalAlpha = 1;
      }
      if (S.cs.status !== 'playing' && !FX().busy && S.endT > 0.6 && S.src.onEnd && !S.overlay) {
        g.globalAlpha = 0.55 + 0.35 * Math.sin(S.time * 4);
        G.UI && G.UI.text(g, '点击继续', Lr.W / 2, Lr.board.y + Lr.board.h * 0.62, 14, '#ffffff', 'center', '800');
        g.globalAlpha = 1;
      }
      if (ism) S.intel.rect = G.Intel.drawPanel(g, Lr, ism, S.time, !!FX().reduceFlash);
      drawAimPeek(g, Lr);
      drawOverlay(g, Lr);
      if (G.UI && G.UI.overlay) G.UI.drawOverlay(g, Lr);
      if (HPr) HPr.end();
    },
    onDown(x, y) {
      if (G.UI && G.UI.overlay) return G.UI.overlayDown(x, y);
      if (S.overlay) return;
      // 战况 button / open panel: the press belongs to them (no card drag, no aim on the board under the panel)
      if (intelHit(x, y)) { S.intel.press = true; return; }
      // same order as onTap: a drawn card, the end-turn button (with its margin), the hand strip fallback
      const td = tapTarget(x, y);
      if (td.endTurn) { S.pressBtn = true; return; }
      const v = td.card;
      if (v) { S.drag = { uid: v.uid, x0: x, y0: y, x, y, active: false }; return; }
      // aiming: with a card selected, pressing on the board previews the area; release plays, sliding off cancels
      const cell = pickCell(L(), x, y);
      if (S.selected != null && cell) { S.aim = { uid: S.selected }; S.hover = cell; }
    },
    onMove(x, y) {
      if (G.UI && G.UI.overlay) return G.UI.overlayMove(x, y);
      if (S.aim) { S.hover = intelHit(x, y) === 'panel' ? null : pickCell(L(), x, y); return; }
      const d = S.drag;
      if (!d) return;
      d.x = x; d.y = y;
      if (!d.active && Math.hypot(x - d.x0, y - d.y0) > 12) {
        const v = viewOf(d.uid);
        if (!v) { S.drag = null; return; }
        d.active = true; userActed();
        if (S.selected !== d.uid) select(d.uid);
      }
      if (d.active) S.hover = intelHit(x, y) === 'panel' ? null : pickCell(L(), x, y); // no preview under 战况
    },
    onUp(x, y) {
      if (G.UI && G.UI.overlay) G.UI.overlayUp();
      // bugsweep-2: a held aim (long press while a card is selected) was an inspection: releasing it never plays (players
      // long-press enemies to read them). onLongPress returns true for it, so input.js sends no tap after it; the card stays selected.
      S.pressBtn = false; S.lastDrag = S.drag; S.drag = null; S.lastAim = S.aim && !S.aim.held ? S.aim : null; S.aim = null; S.hover = null;
      S.peekRect = null; S.peekUid = null;
      S.intel.press = false;
    },
    onWheel(dy) {
      const o = G.UI && G.UI.overlay;
      if (o && o.maxScroll != null) { o.scroll = Math.max(0, Math.min(o.maxScroll, (o.scroll || 0) + dy)); return true; }
      return false;
    },
    onHover(x, y) {
      S.mouseHover = S.selected != null ? pickCell(L(), x, y) : null;
      if (G.SidePanels) G.SidePanels.hoverBoard(x, y); // visual-2 C: the enemy under the mouse -> right panel (nothing else)
    },
    onSwipe(dx, dy, x0, y0, x1, y1) {
      if (G.UI && G.UI.overlay) return;
      if (S.overlay) { S.overlay = null; return; }
      if (S.endReady) return screen.onTap(x1, y1);
      const aim = S.lastAim; S.lastAim = null;
      const d = S.lastDrag; S.lastDrag = null;
      userActed();
      // visual-2 A (acceptance S3-5): released over the open 战况 panel -> nothing is played on the cells hidden under
      // it. An aim ends with the card still selected; a dragged card goes back to the hand (still selected).
      // A no-target card (dragged up and released anywhere) still plays: it has no cell to hide.
      const onPanel = intelHit(x1, y1) === 'panel';
      if (aim) {
        if (onPanel) return;
        // released after sliding: play only if the finger is still on a valid target
        const cell = pickCell(L(), x1, y1);
        if (cell && S.selected === aim.uid && S.targetSet.has(key(cell))) tryPlayAt(cell);
        return;
      }
      if (!d || !d.active) return;
      const v = viewOf(d.uid);
      if (!v) return;
      if (handIndex(v.uid) < 0) { reject(v, '这张牌已不在手中'); S.dirty = true; return; }
      if (!canAfford(v)) { toast('能量不足', '#ff7a9a'); G.Audio.play('deny'); return; }
      if (!playable(v)) { v.shakeT = 0.3; toast(unplayableText(v.def), '#ff7a9a'); G.Audio.play('deny'); return; }
      if (v.def.target === 'none') {
        if (dy < -50 || y1 < L().hand.y - 10) play(v.uid, null);
        return;
      }
      if (onPanel) return;
      const cell = pickCell(L(), x1, y1);
      if (cell && S.targetSet.has(key(cell))) play(v.uid, cell);
      else if (cell && shownEnemyAt(cell)) reject(v, FX().busy ? '目标已被消灭' : '目标无效');
    },
    onTap(x, y) {
      S.lastDrag = null; S.lastAim = null;
      if (G.UI && G.UI.overlay) { G.UI.overlayTap(x, y); return; }
      if (S.overlay) { S.overlay = null; return; }
      userActed();
      if (G.SidePanels) G.SidePanels.tapBoard(x, y); // visual-2 C: a click on an enemy also pins it in the right panel
      const Lr = L();
      // combat over: a tap skips the rest of the victory / defeat pause
      if (S.cs.status !== 'playing' && S.src.onEnd && !FX().busy && S.endT > 0.6) { S.endT = 99; return; }
      // 战况: the button toggles the panel; a tap on the open panel closes it (it covers the queue / top rows)
      const ih = intelHit(x, y);
      if (ih === 'btn') { S.intel.open = !S.intel.open; G.Audio.play('click'); return; }
      if (ih === 'panel') { S.intel.open = false; return; }
      // relic bar / power icons -> description lists
      const Rr = R();
      if (G.UI && Rr.relicRect && G.Layout.inRect(Rr.relicRect, x, y)) {
        G.UI.openRelics(FX().model.relics || [], { counters: S.cs.relicState }); G.UI.overlay.open = 1; return;
      }
      if (G.UI && Rr.powerRect && G.Layout.inRect(Rr.powerRect, x, y)) {
        G.UI.openPowers(S.cs.powers || FX().model.powers); G.UI.overlay.open = 1; return;
      }
      if (S.endReady) {
        S.endReady = false;
        const fn = S.src.restartFn || (S.ctx && S.ctx.restart);
        if (fn) fn(); else if (S.src.restart) screen.enter(Object.assign({}, S.ctx, { source: S.src.restart() }));
        return;
      }
      if (S.cs.status !== 'playing') return;
      // a card drawn under the finger wins over the end-turn button's 4 px tap margin (energy-pip acceptance S3-2: the
      // margin reached the top of a two-row hand's back row - ending the turn can't be undone); then the button; then
      // the hand strip's nearest-card fallback. A card under the finger always wins over the piles (a raised card can
      // overlap the pile row).
      const td = tapTarget(x, y);
      if (td.endTurn) { endTurn(); return; }
      const v = td.card;
      if (v) {
        if (handIndex(v.uid) < 0) { reject(v, '这张牌已不在手中'); S.dirty = true; if (S.selected === v.uid) select(null); return; }
        if (S.selected === v.uid) {
          if (v.def.target === 'none') play(v.uid, null);
          else select(null);
          return;
        }
        G.Audio.play('click');
        if (!canAfford(v)) { v.shakeT = 0.3; toast('能量不足', '#ff7a9a'); }
        else if (!playable(v)) { v.shakeT = 0.3; toast(unplayableText(v.def), '#ff7a9a'); }
        select(v.uid);
        return;
      }
      // draw / discard pile -> card list (draw pile sorted so the order stays secret)
      if (G.UI && S.selected == null && (G.Layout.inRect(Lr.drawPile, x, y) || G.Layout.inRect(Lr.discardPile, x, y))) {
        const isDraw = G.Layout.inRect(Lr.drawPile, x, y);
        const list = (isDraw ? S.cs.draw : S.cs.discard).map(c => ({ id: c.id, upgraded: !!c.upgraded }));
        if (isDraw) list.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
        G.UI.openDeck(list, { title: isDraw ? '抽牌堆' : '弃牌堆', sub: isDraw ? '共 ' + list.length + ' 张 · 顺序不显示' : '共 ' + list.length + ' 张', titleColor: isDraw ? '#44eeff' : '#ff33aa' });
        G.UI.overlay.open = 1; return;
      }
      const cell = pickCell(Lr, x, y);
      if (cell && S.selected != null && S.targetSet.has(key(cell))) { tryPlayAt(cell); return; }
      // selected card + tap on an enemy that is not a valid target: say why, keep the selection
      if (cell && S.selected != null && S.targets.length && shownEnemyAt(cell)) { reject(viewOf(S.selected), FX().busy ? '目标已被消灭' : '目标无效'); return; }
      S.intel.open = false; // a tap on blank space also closes 战况
      select(null); // tap on empty space cancels
    },
    // fixes2 #2: returns true only when the press opened an info view (card / enemy info, the held-aim inspection);
    // anything else (the end-turn button, the 战况 button, empty space) still gets its tap on release
    onLongPress(x, y) {
      if (G.UI && G.UI.overlay) return !!G.UI.overlayLong(x, y);
      // a hold on the open 战况 panel is reading it: no tap (it would close the panel); the 战况 button is a plain button
      const ih = intelHit(x, y);
      if (ih === 'panel') return true;
      if (S.intel.press || ih) return false; // inspects nothing under it
      const d = S.drag;
      if (d && !d.active) {
        const v = viewOf(d.uid);
        S.drag = null;
        if (v) { S.overlay = { kind: 'card', def: v.def }; userActed(); return true; }
        return false;
      }
      // aiming (a card selected, finger held still on the board): the press becomes an inspection. The aim preview
      // (target area, beam paths) stays up and follows the finger, the enemy under it is shown in a peek panel
      // (drawAimPeek); the release plays nothing. Enemy info as a modal stays a long press with no card selected.
      if (S.aim) { S.aim.held = true; userActed(); return true; }
      const cell = pickCell(L(), x, y);
      if (cell) {
        for (const e of FX().model.enemies.values()) {
          if (e.col === cell.col && e.row === cell.row && e.dying <= 0) { S.overlay = { kind: 'enemy', e }; userActed(); return true; }
        }
      }
      return false;
    },
    onKey(k) {
      if (k === 'Escape' && G.UI && G.UI.overlay) { G.UI.closeOverlay(); return; }
      if (k === 'Escape') { S.overlay = null; select(null); }
      else if (k === 'e' || k === 'E') endTurn();
    },
  };
  // visual-2 C: the long-press content as data, for the desktop side panel (src/ui/side-panels.js)
  Object.assign(G.BattleUI, { enemyDetail, STATUS_NAME, TIER_NAME, PILE_LABEL, KEYWORDS, cardKeywords });
  G.Screens.register('battle', screen);
})();
