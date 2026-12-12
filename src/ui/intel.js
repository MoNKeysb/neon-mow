// 战况 (visual-2 A, docs/design/visual-2.md §A): the incoming-damage preview and the boss move timeline behind the
// top-bar button, collapsed by default.
//
// Computation (pure, read-only on the combat state cs; no DOM, no rng, no timers - loadable in Node, tests/ui/):
//   G.Intel.incomingDamage(cs) -> { total, afterBlock, absorbed, block (incl. burnBlock), burnBlock, hp, lethal,
//                                    sources: [{uid, def, name, amount, kind, move?}] }
//     the damage the next enemy turn deals if nothing moves meanwhile. It replays the engine's enemy turn
//     (combat.js enemyTurn, steps 1 and 3) on the current state without changing it:
//       - an enemy the burn tick will kill is left out (not a phase boss, whose hit stops at its threshold). The burn hit
//         follows dealDamage: burn + shock -> modifyDamage hooks (催化剂, 冰脆; run through a read-only sandbox ctx)
//         -> trait modifyIncoming; it kills when >= shield + hp
//       - the block those burn kills grant before the attacks (余温护符 +1 each, capped at 8 a turn minus what this
//         turn already used, read from cs._perTurn) is added to the block (res.burnBlock)
//       - frozen (freeze > 0) enemies don't act
//       - trait 'pattern' (bosses): the current step, resolved by G.Bosses.currentStep (act tuning, phase, endless
//         cs.scale.pattern, F1 told step); weak -> floor(x 0.75), like the pattern trait
//       - trait 'selfDestruct' in the bottom row: G.Combat.scaled(def.selfDestruct, 'atk'), weak does not apply
//       - else bottom row or ranged: e.atk (weak -> floor(x 0.75))
//     Not counted (「预估」; may change before the enemy turn): pushes / pulls / gravity wells, unit fire and turn-end
//     hooks (relics, powers), kills by them, burn deaths set off by other burns, a phase switch in the enemy phase
//     (F1 keeps the shown step anyway), shields and summons (shown as text only).
//   G.Intel.bossTimeline(cs, n = 4) -> [{ uid, def, name, phase, phaseTotal, toNext, frozen, cycleMax, steps:[...] }]
//     the next n pattern steps of every pattern boss on the board, current phase only (a phase switch restarts the
//     list; toNext = hp left before the next switch). step = { index, name, attack (what hits you, weak applied),
//     raw (resolved attack), summon, mode, shieldSelf, shieldAll, finale, offset (enemy turns from now: 1 = 下回合;
//     a frozen boss starts at freeze + 1), isMax (raw = the highest attack of the current pattern) }.
//     Steps after the first use today's board (a marching boss's row-based values may change: 「预估」).
//   G.Intel.summary(cs) -> { dmg, bosses, lethal, bigHit }   bigHit = a boss plays its cycle's highest attack next turn
// G.BattleUI.incomingDamage / bossTimeline are the same functions.
//
// Drawing / input (browser only, called by src/ui/battle-ui.js): drawButton, drawPanel, hpLoss, threats - see there.
(function () {
  const ROW_LAST = () => G.ROWS - 1;
  const P = (e, k) => (G.Traits && G.Traits.P ? G.Traits.P(e, k) : (G.Data.enemies[e.def] || {})[k]);
  const edef = (e) => G.Data.enemies[e.def] || {};
  const weakOf = (n, weak) => (weak > 0 ? Math.floor(n * 0.75) : n);

  // ---------- computation ----------
  function onBoard(cs) {
    if (!cs || !cs.board || !G.Board) return [];
    return G.Board.enemies(cs.board).filter((e) => e && e.alive);
  }
  // ---- the burn step (combat.js enemyTurn step 1), replayed read-only ----
  // Hooks run here only through a sandbox ctx: run / emit / flash do nothing, perTurn / perTurnUid only READ the
  // counters G.Hooks keeps in cs._perTurn (never the stateful ctx.perTurn), relicState is a frozen copy, no rng.
  function roCtx(cs, kind, id, stacks) {
    const owner = kind + ':' + id;
    const used = (key) => { const r = cs._perTurn && cs._perTurn[owner + '|' + key]; return r && r.turn === cs.turn ? r.count : 0; };
    const nop = () => {};
    return {
      cs, rng: null, id, kind, stacks, relicState: Object.freeze(Object.assign({}, cs.relicState || {})),
      emit: nop, run: nop, flash: nop,
      perTurn(max, key) { return used(key || 'default') < max; },
      perTurnUid(uid, max) { return used('uid:' + uid) < (max || 1); },
    };
  }
  // G.Hooks.reduce(cs, 'modifyDamage', ...) without its side effects: relics (cs.relics order), then powers
  function modifyDamageRO(cs, e, value, inf) {
    const list = [];
    for (const id of cs.relics || []) { const d = G.Data.relics && G.Data.relics[id]; if (d && d.hooks && d.hooks.modifyDamage) list.push([d.hooks.modifyDamage, 'relic', id, 1]); }
    for (const id of Object.keys(cs.powers || {})) {
      const n = cs.powers[id], d = G.Data.powers && G.Data.powers[id];
      if (n && d && d.hooks && d.hooks.modifyDamage) list.push([d.hooks.modifyDamage, 'power', id, n]);
    }
    for (const [h, kind, id, n] of list) {
      try { const v = h(roCtx(cs, kind, id, n), e, value, inf); if (typeof v === 'number' && Number.isFinite(v)) value = v; } catch (err) { /* keep the value */ }
    }
    return value;
  }
  // the burn tick's damage, in dealDamage's order (decisions.md G11): burn + shock -> modifyDamage hooks (e.g. 催化剂,
  // 冰脆) -> trait modifyIncoming (armored ignores burn)
  function burnHit(cs, e) {
    const burn = e.status && e.status.burn;
    if (!(burn > 0)) return 0;
    const inf = G.Combat && G.Combat.info ? G.Combat.info({ source: 'burn' }) : { source: 'burn' };
    let dmg = Math.floor(burn);
    if (dmg > 0 && e.status.shock > 0) dmg += e.status.shock;
    dmg = Math.max(0, Math.floor(modifyDamageRO(cs, e, dmg, inf)));
    if (G.Traits && G.Traits.reduce) dmg = Math.max(0, Math.floor(G.Traits.reduce(cs, e, 'modifyIncoming', dmg, inf)));
    return dmg;
  }
  // the burn tick at the start of the enemy turn kills it (it never attacks): its burn hit >= shield + hp
  function burnKills(cs, e) {
    if (!(e.status && e.status.burn > 0)) return false;
    if (G.Bosses && G.Bosses.phaseFloor && G.Bosses.phaseFloor(e) > 0) return false; // the hit stops at the threshold
    return burnHit(cs, e) >= (e.shield || 0) + e.hp;
  }
  // block the burn step grants before the attacks: the onKill hooks of the burn kills. Engine hooks can't be run
  // read-only (some write relicState or cs), so the grants are listed here. Today only 余温护符: +1 per burning enemy
  // killed, ctx.perTurn(8) (relics.js). The cap left = 8 - what this turn already used (cs._perTurn, read only).
  const BURN_KILL_BLOCK = [{ kind: 'relic', id: 'warm_charm', per: 1, cap: 8 }];
  function burnBlock(cs, kills) {
    let total = 0;
    if (!(kills > 0)) return 0;
    for (const b of BURN_KILL_BLOCK) {
      const copies = b.kind === 'relic' ? (cs.relics || []).filter((id) => id === b.id).length : (cs.powers && cs.powers[b.id] > 0 ? 1 : 0);
      if (!copies) continue;
      const r = cs._perTurn && cs._perTurn[b.kind + ':' + b.id + '|default'];
      const left = Math.max(0, b.cap - (r && r.turn === cs.turn ? r.count : 0));
      total += Math.min(kills * copies, left) * b.per;
    }
    return total;
  }
  function hasPattern(e) { return e.traits.includes('pattern') && !!(G.Traits && G.Traits.patternStep && G.Traits.patternStep(e)); }
  // what this enemy does to the player in the next enemy turn: [{amount, kind, move?, step?}] (empty = nothing);
  // the caller has already left out the enemies the burn tick kills
  function hitsOf(cs, e) {
    if (e.status.freeze > 0) return [];
    // 平衡调整第 1 轮: a 停摆 enemy (not a boss) does not attack in the coming enemy turn (combat.js enemyTurn step 3)
    if (e.halt != null && e.halt === cs.turn && G.Balance && G.Balance.haltNoAttack && e.tier !== 'boss') return [];
    const out = [];
    let handled = false;
    if (hasPattern(e)) {
      handled = true;
      const cur = G.Bosses.currentStep(cs, e);
      const a = cur && cur.action && cur.action.attack;
      const amount = a > 0 ? weakOf(a, e.status.weak) : 0;
      if (amount > 0) out.push({ amount, kind: 'pattern', move: cur.action.name || '', step: cur.index });
    }
    if (e.traits.includes('selfDestruct') && e.row === ROW_LAST()) {
      handled = true;
      const amount = G.Combat.scaled(cs, edef(e).selfDestruct || 0, 'atk');
      if (amount > 0) out.push({ amount, kind: 'selfDestruct' });
    }
    if (handled) return out;
    if (e.row !== ROW_LAST() && !e.ranged) return out;
    const amount = weakOf(e.atk || 0, e.status.weak);
    if (amount > 0) out.push({ amount, kind: e.row === ROW_LAST() ? 'attack' : 'ranged' });
    return out;
  }
  function incomingDamage(cs) {
    const res = { total: 0, afterBlock: 0, absorbed: 0, block: 0, hp: 0, lethal: false, sources: [] };
    if (!cs || cs.status !== 'playing') return res;
    res.block = Math.max(0, cs.block || 0);
    res.hp = Math.max(0, cs.hp || 0);
    let kills = 0;
    for (const e of onBoard(cs)) {
      if (burnKills(cs, e)) { kills++; continue; }
      for (const h of hitsOf(cs, e)) {
        const s = { uid: e.uid, def: e.def, name: e.name || edef(e).name || e.def, amount: h.amount, kind: h.kind };
        if (h.move != null) { s.move = h.move; s.step = h.step; }
        res.sources.push(s);
        res.total += h.amount;
      }
    }
    res.burnBlock = burnBlock(cs, kills); // block the burn kills grant before the attacks (余温护符)
    res.block += res.burnBlock;
    res.absorbed = Math.min(res.block, res.total);
    res.afterBlock = res.total - res.absorbed;
    res.lethal = res.afterBlock > 0 && res.afterBlock >= res.hp;
    return res;
  }
  function stepOut(e, index, action, offset, cycleMax) {
    const a = action || {};
    const raw = a.attack > 0 ? a.attack : 0;
    // weak runs out one enemy turn at a time (after the attacks), frozen turns included
    const attack = raw > 0 ? weakOf(raw, (e.status.weak || 0) >= offset ? 1 : 0) : 0;
    const out = { index, name: a.name || '', attack, raw, offset, isMax: raw > 0 && raw >= cycleMax };
    if (a.summon && a.summon.length) { out.summon = a.summon.length; out.mode = a.mode || 'queue'; }
    if (a.shieldSelf) out.shieldSelf = a.shieldSelf;
    if (a.shieldAll) out.shieldAll = a.shieldAll;
    if (a.finale) out.finale = true;
    return out;
  }
  function bossTimeline(cs, n) {
    n = n || 4;
    const out = [];
    if (!cs || cs.status !== 'playing' || !G.Bosses) return out;
    for (const e of onBoard(cs)) {
      if (!hasPattern(e)) continue;
      const pat = P(e, 'pattern') || [];
      const cur = G.Bosses.currentStep(cs, e);
      if (!cur) continue;
      let cycleMax = 0;
      for (const st of pat) { const v = G.Bosses.resolveStep(cs, e, st).attack || 0; if (v > cycleMax) cycleMax = v; }
      if (cur.action && cur.action.attack > cycleMax) cycleMax = cur.action.attack; // a told step from the old phase
      const freeze = e.status.freeze > 0 ? e.status.freeze : 0;
      const steps = [];
      for (let k = 0; k < n; k++) {
        const idx = k === 0 ? cur.index : (cur.index + k) % pat.length;
        const action = k === 0 ? cur.action : G.Bosses.resolveStep(cs, e, pat[idx]);
        steps.push(stepOut(e, idx, action, freeze + 1 + k, cycleMax));
      }
      const d = edef(e);
      const floor = G.Bosses.phaseFloor ? G.Bosses.phaseFloor(e) : 0;
      out.push({
        uid: e.uid, def: e.def, name: e.name || d.name || e.def,
        phase: d.phases ? e.phase || 1 : 0, phaseTotal: d.phases ? d.phases.length + 1 : 0,
        toNext: floor > 0 ? Math.max(0, e.hp - floor) : 0,
        frozen: freeze, burnDies: burnKills(cs, e), cycleMax, steps,
      });
    }
    return out;
  }
  // visual-2 C: one boss's whole current-phase cycle (bossTimeline with n = the pattern's length), or null
  function bossCycle(cs, uid) {
    if (!cs || !G.Bosses) return null;
    const e = onBoard(cs).find((x) => x.uid === uid);
    if (!e || !hasPattern(e)) return null;
    const n = Math.max(1, (P(e, 'pattern') || []).length);
    return bossTimeline(cs, n).find((b) => b.uid === uid) || null;
  }
  function summary(cs) {
    const dmg = incomingDamage(cs), bosses = bossTimeline(cs, 4);
    const bigHit = bosses.some((b) => !b.burnDies && b.steps[0] && b.steps[0].offset === 1 && b.steps[0].isMax);
    return { dmg, bosses, lethal: dmg.lethal, bigHit };
  }

  // ---------- display (browser only) ----------
  // constants (logical px); the button rect itself is G.Canvas.L.intelBtn (src/render/canvas.js INTEL)
  const K = {
    blinkHz: 2.2,                       // lethal / big-hit blink (sin), off with 减少闪光
    grey: '#8890b0', red: '#ff5a78', redHot: '#ff3b5c', cyan: '#44eeff', pink: '#ff8af0',
    fill: '#0c0820', panelFill: '#08061a',
    pad: 10, rowA: 22, line: 15, chipH: 30, chipGap: 14, label: 14,
  };
  const blink = (t) => 0.5 + 0.5 * Math.sin(t * Math.PI * 2 * K.blinkHz);

  function rr(g, x, y, w, h, r) { g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, h, r); else g.rect(x, y, w, h); }
  function glyph(g, kind, x, y, s, c) { if (G.BattleRender && G.BattleRender.glyph) G.BattleRender.glyph(g, kind, x, y, s, c); }
  function rec(g, id, group, x, y, w, h) { const H = G.HudProbe; if (H && H.on) H.rec(g, id, group, null, x, y, w, h); }

  // the collapsed button: a sword and the damage after block; open -> cyan rim, chevron up
  function drawButton(g, L, sm, open, time, rf) {
    const r = L.intelBtn;
    if (!r || !sm) return;
    const v = sm.dmg.afterBlock;
    const x = r.x + 3, y = r.y + 3, w = r.w - 6, h = r.h - 6;
    g.save();
    g.textBaseline = 'middle';
    let fill = K.fill, rim = open ? K.cyan : v > 0 ? 'rgba(255,90,120,0.75)' : 'rgba(150,160,200,0.45)', rimW = 1;
    if (sm.lethal) {
      if (rf) { fill = '#6e081c'; rim = K.redHot; rimW = 2; } // 减少闪光: steady red outline instead of blinking
      else { const k = blink(time); fill = 'rgb(' + Math.round(70 + 150 * k) + ',8,32)'; rim = K.redHot; rimW = 1.5; }
    }
    rr(g, x, y, w, h, h / 2); g.fillStyle = fill; g.fill();
    g.strokeStyle = rim; g.lineWidth = rimW; g.stroke();
    // the boss plays its cycle's biggest hit next turn: a red ring around the button (blinks; steady with 减少闪光)
    if (sm.bigHit) {
      g.globalAlpha = rf ? 1 : 0.35 + 0.65 * blink(time + 0.25);
      rr(g, r.x + 0.75, r.y + 0.75, r.w - 1.5, r.h - 1.5, (r.h - 1.5) / 2);
      g.strokeStyle = K.redHot; g.lineWidth = 1.5; g.stroke();
      g.globalAlpha = 1;
    }
    const col = v > 0 ? (sm.lethal ? '#ffffff' : K.red) : K.grey;
    glyph(g, 'sword', x + 11, y + h / 2, 10, v > 0 ? (sm.lethal ? '#ffd0d8' : K.redHot) : K.grey);
    g.font = G.font(v >= 100 ? 12 : 14, '900'); g.textAlign = 'center'; g.fillStyle = col;
    g.fillText(String(v), x + 11 + (w - 11 - 10) / 2 + 2, y + h / 2 + 0.5);
    // chevron: what a tap does (open down / close up)
    const cx = x + w - 8, cy = y + h / 2;
    g.strokeStyle = open ? K.cyan : 'rgba(200,210,240,0.7)'; g.lineWidth = 1.5; g.lineCap = 'round';
    g.beginPath();
    if (open) { g.moveTo(cx - 3, cy + 1.5); g.lineTo(cx, cy - 1.5); g.lineTo(cx + 3, cy + 1.5); }
    else { g.moveTo(cx - 3, cy - 1.5); g.lineTo(cx, cy + 1.5); g.lineTo(cx + 3, cy - 1.5); }
    g.stroke();
    g.restore();
    rec(g, 'top:intel', 'top', r.x, r.y, r.w, r.h);
  }

  // sources grouped by enemy kind: "光点×3 = 15", the boss with its move: "霓虹君王【王权】24"
  function sourceText(dmg) {
    const groups = [];
    for (const s of dmg.sources) {
      const key = s.kind === 'pattern' ? 'p' + s.uid : s.def + '|' + s.kind;
      let gr = groups.find((x) => x.key === key);
      if (!gr) groups.push((gr = { key, s, n: 0, sum: 0 }));
      gr.n++; gr.sum += s.amount;
    }
    groups.sort((a, b) => b.sum - a.sum);
    return groups.map((gr) => {
      const s = gr.s;
      if (s.kind === 'pattern') return s.name + (s.move ? '【' + s.move + '】' : '') + ' ' + gr.sum;
      const nm = s.name + (s.kind === 'selfDestruct' ? '自爆' : s.kind === 'ranged' ? '（远程）' : '');
      return gr.n > 1 ? nm + '×' + gr.n + ' = ' + gr.sum : nm + ' ' + gr.sum;
    }).join('，');
  }
  function stepLabel(off) { return off === 1 ? '下回合' : off + ' 回合后'; }
  // visual-2 C: shared by this panel and the desktop side panel (src/ui/side-panels.js) - one copy of the words
  const LBL = { moves: '首领招式', charge: '蓄力' };
  // a timeline step's value line: ⚔24 · 召6 · 盾20 · 全盾8 (k = glyph kind, t = text, c = colour); [] = 蓄力
  function stepParts(st) {
    const parts = [];
    if (st.attack > 0) parts.push({ k: 'sword', t: String(st.attack), c: K.redHot });
    if (st.summon) parts.push({ k: 'dot', t: '召' + st.summon, c: K.pink });
    if (st.shieldSelf) parts.push({ k: 'shield', t: '盾' + st.shieldSelf, c: '#9fd4ff' });
    if (st.shieldAll) parts.push({ k: 'shield', t: '全盾' + st.shieldAll, c: '#9fd4ff' });
    return parts;
  }
  // 「第 n/N 阶段 · 再失去 X 生命换阶段，招式重排 · 冻结中」 ('' when none applies)
  function bossNote(boss) {
    let note = '';
    if (boss.phaseTotal) note = '第 ' + boss.phase + '/' + boss.phaseTotal + ' 阶段' + (boss.toNext > 0 ? ' · 再失去 ' + boss.toNext + ' 生命换阶段，招式重排' : '');
    if (boss.frozen) note = (note ? note + ' · ' : '') + '冻结中';
    return note;
  }

  // the expanded panel (below the top bar, over the queue strip and the top board rows): its rect and wrapped source
  // lines, known before anything is drawn (the board's ⚔ plates under it are skipped)
  // cached per summary (a new sm = a state change), panel rect and language: not re-measured every frame
  let layCache = null;
  function panelLayout(g, L, sm) {
    const P0 = L.intelPanel;
    if (!P0 || !sm) return null;
    const lang = G.I18n ? G.I18n.lang : '';
    const c = layCache;
    if (c && c.sm === sm && c.x === P0.x && c.y === P0.y && c.w === P0.w && c.lang === lang) return c.lay;
    const wrap = G.BattleUI && G.BattleUI.wrapText, dmg = sm.dmg, boss = sm.bosses[0] || null;
    g.save();
    g.font = G.font(11, '700');
    const src = '来源：' + (dmg.sources.length ? sourceText(dmg) : '无（没有会打到你的敌人）');
    const srcLines = wrap ? wrap(g, src, P0.w - K.pad * 2 - 34, 2) : [src];
    g.restore();
    const bossH = boss ? 6 + K.line + K.chipH + K.label : 0;
    const lay = { x: P0.x, y: P0.y, w: P0.w, h: 8 + K.rowA + 4 + srcLines.length * K.line + bossH + 8, srcLines, boss };
    layCache = { sm, x: P0.x, y: P0.y, w: P0.w, lang, lay };
    return lay;
  }
  function drawPanel(g, L, sm, time, rf) {
    const lay = panelLayout(g, L, sm);
    if (!lay) return null;
    const px = lay.x, pw = lay.w, py = lay.y, ph = lay.h, pad = K.pad, dmg = sm.dmg, boss = lay.boss, srcLines = lay.srcLines;
    g.save();
    // panel
    rr(g, px, py, pw, ph, 10); g.fillStyle = K.panelFill; g.fill();
    g.strokeStyle = sm.lethal ? K.redHot : 'rgba(68,238,255,0.75)'; g.lineWidth = sm.lethal ? 2 : 1.5; g.stroke();
    let y = py + 8 + K.rowA / 2;
    g.textBaseline = 'middle'; g.textAlign = 'left';
    // row A: 下回合预计 -18（格挡 5 后）  ...  31 → 13
    let x = px + pad;
    glyph(g, 'sword', x + 6, y, 12, dmg.afterBlock > 0 ? K.redHot : K.grey);
    x += 16;
    g.font = G.font(12, '800'); g.fillStyle = '#e8ecff';
    const lead = dmg.afterBlock > 0 || dmg.total > 0 ? '下回合预计 ' : '下回合预计不受伤';
    g.fillText(lead, x, y); x += g.measureText(lead).width;
    if (dmg.total > 0) {
      g.font = G.font(16, '900'); g.fillStyle = dmg.afterBlock > 0 ? K.red : K.grey;
      const n = '-' + dmg.afterBlock; g.fillText(n, x, y + 0.5); x += g.measureText(n).width + 4;
      if (dmg.absorbed > 0) {
        g.font = G.font(11, '700'); g.fillStyle = '#9fd4ff';
        g.fillText('（格挡 ' + dmg.absorbed + ' 后）', x, y + 0.5);
      }
    }
    // right: hp now -> after
    g.textAlign = 'right';
    const after = Math.max(0, dmg.hp - dmg.afterBlock);
    let rx = px + pw - pad;
    if (dmg.lethal) {
      g.font = G.font(11, '900'); g.fillStyle = rf ? K.redHot : (blink(time) > 0.35 ? K.redHot : '#ffd0d8');
      g.fillText('致命', rx, y + 0.5); rx -= g.measureText('致命').width + 6;
    }
    g.font = G.font(13, '900'); g.fillStyle = after < dmg.hp ? K.red : '#d8ffe4';
    g.fillText(String(after), rx, y + 0.5); rx -= g.measureText(String(after)).width + 4;
    g.font = G.font(11, '700'); g.fillStyle = 'rgba(200,210,240,0.7)'; g.fillText('→', rx, y + 0.5); rx -= g.measureText('→').width + 4;
    g.font = G.font(13, '900'); g.fillStyle = '#ffffff'; g.fillText(String(dmg.hp), rx, y + 0.5);
    // row B: sources (≤ 2 lines) + 「预估」 at the right end of its first line
    y = py + 8 + K.rowA + 4 + K.line / 2;
    g.textAlign = 'right'; g.font = G.font(10, '800'); g.fillStyle = 'rgba(170,180,215,0.85)';
    g.fillText('预估', px + pw - pad, y);
    g.textAlign = 'left'; g.font = G.font(11, '700'); g.fillStyle = '#ffc6d2';
    for (const ln of srcLines) { g.fillText(ln, px + pad, y); y += K.line; }
    y -= K.line / 2;
    // boss move timeline (current phase only)
    if (boss) {
      y += 6;
      g.strokeStyle = 'rgba(255,138,240,0.25)'; g.lineWidth = 1; g.beginPath(); g.moveTo(px + pad, y - 3); g.lineTo(px + pw - pad, y - 3); g.stroke();
      const hy = y + K.line / 2;
      g.font = G.font(11, '900'); g.fillStyle = K.pink; g.textAlign = 'left';
      g.fillText(LBL.moves, px + pad, hy);
      const note = bossNote(boss);
      if (note) { g.font = G.font(10, '700'); g.fillStyle = 'rgba(200,210,240,0.8)'; g.textAlign = 'right'; g.fillText(note, px + pw - pad, hy); }
      y += K.line;
      const n = boss.steps.length, cw = (pw - pad * 2 - K.chipGap * (n - 1)) / n;
      boss.steps.forEach((st, i) => {
        const cx = px + pad + i * (cw + K.chipGap), cy = y;
        rr(g, cx, cy, cw, K.chipH, 6);
        g.fillStyle = i === 0 ? 'rgba(60,14,52,0.95)' : 'rgba(26,10,36,0.95)'; g.fill();
        g.strokeStyle = st.isMax ? K.redHot : i === 0 ? 'rgba(255,138,240,0.85)' : 'rgba(255,138,240,0.35)';
        g.lineWidth = st.isMax ? 1.6 : 1; g.stroke();
        g.textAlign = 'center';
        g.font = G.font(10, '800'); g.fillStyle = '#ffe0f0';
        g.fillText(st.name || '—', cx + cw / 2, cy + 9);
        // value line: ⚔24 · 召6 · 盾20
        const parts = stepParts(st);
        g.font = G.font(10, '900');
        const widths = parts.map((p) => g.measureText(p.t).width + (p.k === 'sword' || p.k === 'shield' ? 11 : 0));
        let vx = cx + cw / 2 - (widths.reduce((a, b) => a + b, 0) + Math.max(0, parts.length - 1) * 5) / 2;
        const vy = cy + 21.5;
        g.textAlign = 'left';
        parts.forEach((p, j) => {
          if (p.k === 'sword' || p.k === 'shield') { glyph(g, p.k, vx + 4, vy, 8, p.c); g.fillStyle = p.k === 'sword' ? '#ffffff' : '#d8ecff'; g.fillText(p.t, vx + 10, vy); }
          else { g.fillStyle = p.c; g.fillText(p.t, vx, vy); }
          vx += widths[j] + 5;
        });
        if (!parts.length) { g.textAlign = 'center'; g.fillStyle = 'rgba(200,210,240,0.6)'; g.fillText(LBL.charge, cx + cw / 2, vy); }
        // when
        g.textAlign = 'center'; g.font = G.font(10, i === 0 ? '900' : '700');
        g.fillStyle = st.offset === 1 ? '#ffffff' : 'rgba(190,200,230,0.75)';
        g.fillText(stepLabel(st.offset), cx + cw / 2, cy + K.chipH + 7);
        if (i < n - 1) { g.fillStyle = 'rgba(255,138,240,0.6)'; g.font = G.font(11, '900'); g.fillText('›', cx + cw + K.chipGap / 2, cy + K.chipH / 2); }
      });
    }
    g.restore();
    const rect = { x: px, y: py, w: pw, h: ph };
    rec(g, 'intel:panel', 'panel', rect.x, rect.y, rect.w, rect.h);
    return rect;
  }

  // uid -> amount of every non-boss enemy that hits you next turn (the board's ⚔ plates; a boss shows it on its intent plate)
  const threatCache = new WeakMap(); // per summary
  function threats(sm) {
    let m = threatCache.get(sm);
    if (m) return m;
    m = new Map();
    for (const s of sm.dmg.sources) if (s.kind !== 'pattern') m.set(s.uid, (m.get(s.uid) || 0) + s.amount);
    threatCache.set(sm, m);
    return m;
  }

  G.Intel = { K, LBL, incomingDamage, bossTimeline, bossCycle, summary, sourceText, stepLabel, stepParts, bossNote, drawButton, panelLayout, drawPanel, threats };
  if (G.BattleUI) { G.BattleUI.incomingDamage = incomingDamage; G.BattleUI.bossTimeline = bossTimeline; }
})();
