// visual-2 C 电脑宽屏两侧面板 (docs/design/visual-2.md §C): on a wide desktop window (no touch input, >= 1100 CSS px,
// >= 260 px of room beside the portrait frame) the battle shows two always-on panels in the side area that is otherwise
// only the decorative grid of G.Canvas buildBackground:
//   left   relics (icon + counter, hover / click -> description), this fight's powers (stacks, kill progress 收割 2/3),
//          the draw / discard / exhaust pile counts
//   right  the selected enemy (mouse hover > clicked / pinned > the boss): what its long-press panel says, a boss's
//          whole move cycle; below it the last 6 combat log entries
// Every description comes from the functions the long-press panels use (G.UI.relicItems / powerItems / powerProgress /
// listTitle, G.BattleUI.enemyDetail / PILE_LABEL / STATUS_NAME, G.Intel.bossCycle / stepLabel / stepParts / bossNote /
// LBL): no second copy of any text. The only new words are the log lines and the empty hint below.
// Phones / tablets (any touch device) never see any of this: layout() is null there and every hook is a no-op.
// Input: src/ui/input.js asks hit() first; a press on a panel never reaches the battle screen. Drawing: main.js calls
// draw() after the background and before the (frame-clipped) screen; each panel is an offscreen canvas rebuilt only
// when its content signature changes (SP.builds counts the rebuilds), so a frame costs two drawImage calls.
// Render / UI only: nothing here is read by src/core, src/engine or src/data; no Math.random, no timers.
(function () {
  // constants (CSS px unless noted; content is laid out in units of a K.baseW-wide panel, scaled by k = w / K.baseW)
  const K = {
    minWindow: 1100, minW: 260, maxW: 360, gap: 16, baseW: 300,
    pad: 12, relicSize: 30, relicCell: 46, relicRowH: 46, maxRelicRows: 5, powerRowH: 26, pileH: 42,
    logN: 6, logKeep: 24, logLine: 17,
  };
  const SP = G.SidePanels = {
    K, disabled: false, on: false, lay: null, builds: 0,
    hoverUid: null, pinUid: null, shownUid: null, drawnUid: null,
    tip: null, tipPin: null, hits: [], log: [], logVer: 0,
    lsig: '', rsig: '', lc: null, rc: null,
  };

  // ---------- geometry ----------
  // both panel rects (CSS px) or null when the panels are off. Each panel keeps K.gap from the window edge and from the
  // frame; w = min(maxW, room - 2 gap) on the narrower side, both off below minW.
  function layout() {
    const C = G.Canvas, L = C && C.L;
    if (!L || SP.disabled || C.isTouch || C.cssW < K.minWindow) return null;
    const fx = L.frame.x, fr = L.frame.x + L.frame.w;
    const room = Math.min(fx, C.cssW - fr);
    const w = Math.floor(Math.min(K.maxW, room - 2 * K.gap));
    if (w < K.minW) return null;
    const y = Math.round(L.frame.y + K.gap), h = Math.floor(L.frame.h - 2 * K.gap);
    if (h < 200) return null;
    return { w, h, y, k: w / K.baseW, left: { x: Math.floor(fx - K.gap - w), y, w, h }, right: { x: Math.ceil(fr) + K.gap, y, w, h } };
  }
  function battle() {
    const S = G.BattleUI && G.BattleUI.state;
    return G.Screens && G.Screens.currentName === 'battle' && S && S.cs && S.src && G.FX && G.FX.model ? S : null;
  }
  function active() { return battle() ? layout() : null; }
  const inR = (r, x, y) => r && x >= r.x && y >= r.y && x <= r.x + r.w && y <= r.y + r.h;

  // ---------- input (from src/ui/input.js; sx / sy = CSS px on the canvas) ----------
  SP.hit = function (sx, sy) {
    const lay = SP.on && SP.lay;
    if (!lay) return null;
    return inR(lay.left, sx, sy) ? 'left' : inR(lay.right, sx, sy) ? 'right' : null;
  };
  function hitItem(sx, sy) {
    const lay = SP.lay;
    if (!lay || !inR(lay.left, sx, sy)) return null;
    const ux = (sx - lay.left.x) / lay.k, uy = (sy - lay.left.y) / lay.k;
    for (const h of SP.hits) if (inR(h, ux, uy)) return h.key;
    return null;
  }
  // mouse move: true when the pointer is on a panel (the caller then tells the screen the mouse left the board)
  SP.mouse = function (sx, sy) {
    const on = SP.hit(sx, sy);
    SP.tip = on === 'left' ? hitItem(sx, sy) : null;
    return !!on;
  };
  // a press on a panel: a relic / power icon pins its description (again / elsewhere: unpins). Nothing else happens.
  SP.press = function (sx, sy) {
    const key = hitItem(sx, sy);
    SP.tipPin = key && key !== SP.tipPin ? key : null;
    if (G.Audio && G.Audio.play) G.Audio.play('click');
  };
  SP.leave = function () { SP.tip = null; SP.hoverUid = null; };
  function enemyAt(x, y) {
    const S = battle(), L = G.Canvas.L;
    if (!S || !L) return null;
    const cell = G.BattleRender && G.BattleRender.pickAt ? G.BattleRender.pickAt(L, x, y) : G.Layout.cellAt(L, x, y);
    if (!cell) return null;
    for (const e of G.FX.model.enemies.values()) if (e.col === cell.col && e.row === cell.row && !(e.dying > 0)) return e.uid;
    return null;
  }
  // from the battle screen (logical units): the enemy under the mouse / a click on an enemy (pins it)
  SP.hoverBoard = function (x, y) { SP.hoverUid = SP.on ? enemyAt(x, y) : null; };
  SP.tapBoard = function (x, y) { if (!SP.on) return; const u = enemyAt(x, y); if (u != null) SP.pinUid = u; };
  SP.reset = function () { SP.log = []; SP.logVer++; SP.pinUid = null; SP.hoverUid = null; SP.tipPin = null; SP.tip = null; };

  // ---------- combat log (from the engine events battle-ui drains; read-only) ----------
  function nameOf(uid, def) {
    const e = uid != null && G.FX && G.FX.model && G.FX.model.enemies.get(uid);
    if (e && e.defObj && e.defObj.name) return e.defObj.name;
    const S = battle(), cs = S && S.cs;
    if (cs && cs.board && G.Board && uid != null) { const be = G.Board.enemies(cs.board).find((x) => x.uid === uid); if (be) def = be.def; }
    const d = def && G.Data.enemies && G.Data.enemies[def];
    return (d && d.name) || def || '?';
  }
  function cardLabel(card) {
    const S = battle();
    let d = null;
    try { d = S && S.src && S.src.cardDef ? S.src.cardDef(card) : null; } catch (e) { d = null; }
    d = d || (G.Data.cards && G.Data.cards[card.id]) || { id: card.id };
    return G.BattleUI && G.BattleUI.cardName ? G.BattleUI.cardName(Object.assign({}, d, { upgraded: d.upgraded || card.upgraded })) : d.name || card.id;
  }
  // the log lines (the only new text besides HINT / LOG_TITLE): whole templates, {a} / {b} filled in by fmt()
  const LOG = {
    turn: '— 第 {a} 回合 —', card: '打出【{a}】', kill: '击杀 {a}', self: '自伤 {a}', hit: '{a} 打你 {b}', hitBlocked: '{a} 打你 {b}，挡下 {c}',
    heal: '回复 {a} 点生命', relic: '遗物【{a}】发动', phase: '{a} 进入第 {b} 阶段', wave: '第 {a} 波来袭', won: '战斗胜利！', lost: '战斗失败…',
  };
  const fmt = (t, a, b, c) => t.replace('{a}', a).replace('{b}', b).replace('{c}', c);
  SP.LOG = LOG;
  SP.note = function (evs) {
    if (!evs || !evs.length) return;
    const out = [];
    const add = (t, c) => { const last = out[out.length - 1]; if (last && last.t === t) last.n++; else out.push({ t, c, n: 1 }); };
    for (const ev of evs) {
      if (!ev) continue;
      switch (ev.type) {
        case 'turnStart': add(fmt(LOG.turn, ev.turn), '#c8d0f0'); break;
        case 'cardPlayed': if (ev.card) add(fmt(LOG.card, cardLabel(ev.card)), '#9ff4ff'); break;
        case 'kill': if (!ev.silent) add(fmt(LOG.kill, nameOf(ev.uid, ev.def)), '#ffd23f'); break;
        case 'playerHit':
          if (ev.self) { if (ev.amount > 0) add(fmt(LOG.self, ev.amount), '#ff8a9e'); }
          else add(fmt(ev.blocked > 0 ? LOG.hitBlocked : LOG.hit, nameOf(ev.uid), ev.amount | 0, ev.blocked), '#ff8a9e');
          break;
        case 'heal': if (ev.amount > 0) add(fmt(LOG.heal, ev.amount), '#6dff9a'); break;
        case 'relicTrigger': { const d = G.Data.relics && G.Data.relics[ev.relic]; add(fmt(LOG.relic, (d && d.name) || ev.relic), '#ffe14a'); break; }
        case 'phase': if (!ev.initial) add(fmt(LOG.phase, nameOf(ev.uid), ev.phase), '#ff8af0'); break;
        case 'waveStart': if (ev.wave > 1) add(fmt(LOG.wave, ev.wave), '#ff7ad0'); break;
        case 'won': add(LOG.won, '#6dff9a'); break;
        case 'lost': add(LOG.lost, '#ff5a78'); break;
        default: break;
      }
    }
    if (!out.length) return;
    for (const o of out) SP.log.push({ t: o.n > 1 ? o.t + ' ×' + o.n : o.t, c: o.c });
    if (SP.log.length > K.logKeep) SP.log.splice(0, SP.log.length - K.logKeep);
    SP.logVer++;
  };

  // ---------- which enemy the right panel shows ----------
  function pick(m) {
    const alive = (u) => { const e = u != null && m.enemies.get(u); return e && !(e.dying > 0) ? u : null; };
    if (SP.pinUid != null && alive(SP.pinUid) == null) SP.pinUid = null;
    let u = alive(SP.hoverUid);
    if (u == null) u = SP.pinUid;
    if (u == null) for (const e of m.enemies.values()) if (!(e.dying > 0) && e.defObj && e.defObj.tier === 'boss') { u = e.uid; break; }
    return u;
  }

  // ---------- drawing helpers ----------
  function canvasFor(key, lay) {
    const dpr = G.Canvas.dpr, W = Math.max(1, Math.round(lay.w * dpr)), H = Math.max(1, Math.round(lay.h * dpr));
    let c = SP[key];
    if (!c || c.width !== W || c.height !== H) { c = SP[key] = G.Canvas.makeCanvas(W, H); }
    const g = c.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H);
    const s = lay.k * dpr; g.setTransform(s, 0, 0, s, 0, 0);
    g.textBaseline = 'middle'; g.textAlign = 'left'; g.globalAlpha = 1;
    return { c, g, W: K.baseW, H: lay.h / lay.k };
  }
  function rr(g, x, y, w, h, r) { g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, h, r); else g.rect(x, y, w, h); }
  function shell(g, W, H, th) {
    rr(g, 1, 1, W - 2, H - 2, 12);
    g.fillStyle = G.Theme ? G.Theme.mix(th.base, '#000000', 0.35) : '#08061a'; g.fill();
    g.strokeStyle = G.Colors.rgba(th.frame, 0.6); g.lineWidth = 1.5; g.stroke();
  }
  function head(g, text, y, th) { g.font = G.font(13, '900'); g.fillStyle = th.glow; g.textAlign = 'left'; g.fillText(text, K.pad, y); }
  function rule(g, y, W, th) { g.fillStyle = G.Colors.rgba(th.frame, 0.25); g.fillRect(K.pad, y, W - 2 * K.pad, 1); }
  function outlined(g, s, x, y, size, color, align) {
    g.font = G.font(size, '900'); g.textAlign = align || 'center'; g.lineJoin = 'round';
    g.lineWidth = 3; g.strokeStyle = 'rgba(8,2,18,0.95)'; g.strokeText(String(s), x, y);
    g.fillStyle = color; g.fillText(String(s), x, y);
  }
  const wrap = (g, t, w, n) => (G.BattleUI && G.BattleUI.wrapText ? G.BattleUI.wrapText(g, t, w, n) : [t]);
  const glyph = (g, k, x, y, s, c) => { if (G.BattleRender && G.BattleRender.glyph) G.BattleRender.glyph(g, k, x, y, s, c); };

  // ---------- left: relics, powers, piles ----------
  function buildLeft(lay, th, S, m) {
    const { c, g, W, H } = canvasFor('lc', lay);
    const UI = G.UI, pad = K.pad;
    shell(g, W, H, th);
    const hits = [];
    let y = pad + 10;
    // relics
    const relics = UI.relicItems(m.relics || [], { counters: m.relicCounters });
    head(g, UI.listTitle.relics(relics.length), y, th);
    y += 16;
    const cols = Math.floor((W - 2 * pad) / K.relicCell), cap = cols * K.maxRelicRows;
    const shown = relics.length > cap ? cap - 1 : relics.length;
    for (let i = 0; i < shown; i++) {
      const it = relics[i], cx = pad + (i % cols) * K.relicCell + K.relicCell / 2, cy = y + Math.floor(i / cols) * K.relicRowH + K.relicRowH / 2;
      UI.relicIcon(g, it.id, cx, cy, K.relicSize);
      if (it.count != null) outlined(g, it.count, cx + 13, cy + 13, 10, '#ffe14a');
      hits.push({ key: 'relic:' + i, item: it, x: cx - K.relicCell / 2, y: cy - K.relicRowH / 2, w: K.relicCell, h: K.relicRowH });
    }
    if (relics.length > shown) {
      const i = shown, cx = pad + (i % cols) * K.relicCell + K.relicCell / 2, cy = y + Math.floor(i / cols) * K.relicRowH + K.relicRowH / 2;
      outlined(g, '+' + (relics.length - shown), cx, cy, 13, '#ffe14a');
    }
    y += Math.max(1, Math.ceil(Math.max(shown, relics.length > shown ? shown + 1 : 0) / cols)) * K.relicRowH + 8;
    rule(g, y, W, th); y += 16;
    // powers
    const pileTop = H - pad - K.pileH;
    const powers = UI.powerItems(m.powers || {});
    head(g, UI.listTitle.powers(powers.length), y, th);
    y += 18;
    const room = Math.max(0, Math.floor((pileTop - 10 - y) / K.powerRowH));
    const pn = powers.length > room ? Math.max(0, room - 1) : powers.length;
    for (let i = 0; i < pn; i++) {
      const it = powers[i], cy = y + K.powerRowH / 2;
      UI.powerIcon(g, it.id, pad + 11, cy, 20);
      g.font = G.font(12, '800'); g.fillStyle = '#ffe0f8'; g.textAlign = 'left';
      g.fillText(it.name + ' ×' + it.stacks, pad + 28, cy + 0.5);
      const pr = UI.powerProgress(it.id, m.combo);
      if (pr) { g.font = G.font(12, '900'); g.fillStyle = '#ffe14a'; g.textAlign = 'right'; g.fillText(pr.n + '/' + pr.of, W - pad, cy + 0.5); }
      hits.push({ key: 'power:' + it.id, item: it, x: pad, y: y, w: W - 2 * pad, h: K.powerRowH });
      y += K.powerRowH;
    }
    if (powers.length > pn) { g.font = G.font(11, '900'); g.fillStyle = '#ff8af0'; g.textAlign = 'left'; g.fillText('+' + (powers.length - pn), pad + 4, y + K.powerRowH / 2); }
    // piles (bottom)
    const PL = G.BattleUI.PILE_LABEL, cs = S.cs;
    const piles = [[PL.draw, Math.max(0, m.drawCount | 0), '#44eeff'], [PL.discard, Math.max(0, m.discardCount | 0), '#ff33aa'], [PL.exhaust, (cs.exhaust || []).length, '#b37bff']];
    const bw = (W - 2 * pad - 16) / 3;
    rule(g, pileTop - 8, W, th);
    piles.forEach(([label, n, col], i) => {
      const bx = pad + i * (bw + 8);
      rr(g, bx, pileTop, bw, K.pileH, 8); g.fillStyle = 'rgba(10,12,35,0.9)'; g.fill();
      g.strokeStyle = G.Colors.rgba(col, 0.7); g.lineWidth = 1.2; g.stroke();
      g.textAlign = 'center';
      g.font = G.font(11, '700'); g.fillStyle = col; g.fillText(label, bx + bw / 2, pileTop + 12);
      g.font = G.font(16, '900'); g.fillStyle = '#ffffff'; g.fillText(String(n), bx + bw / 2, pileTop + 29);
    });
    // description of the hovered / pinned relic or power: the long-press list's name / tag / text
    const key = SP.tipPin || SP.tip, h = key && hits.find((x) => x.key === key);
    if (h) drawTip(g, W, H, h, th);
    SP.hits = hits;
    return c;
  }
  function drawTip(g, W, H, h, th) {
    const it = h.item, pad = K.pad, tw = W - 2 * pad;
    g.font = G.font(12, '600');
    const lines = wrap(g, it.text || '', tw - 20, 8);
    const th2 = 30 + lines.length * 16 + 10;
    let ty = h.y + h.h + 2;
    if (ty + th2 > H - pad) ty = Math.max(pad, h.y - th2 - 2);
    rr(g, pad, ty, tw, th2, 8); g.fillStyle = '#0a0820'; g.fill();
    g.strokeStyle = it.color || th.frame; g.lineWidth = 1.5; g.stroke();
    g.textAlign = 'left'; g.font = G.font(13, '900'); g.fillStyle = '#ffffff'; g.fillText(it.name, pad + 10, ty + 15);
    if (it.tag) { g.textAlign = 'right'; g.font = G.font(11, '700'); g.fillStyle = it.color || '#c8d0f0'; g.fillText(it.tag, pad + tw - 10, ty + 15); }
    g.textAlign = 'left'; g.font = G.font(12, '600'); g.fillStyle = 'rgba(220,228,255,0.92)';
    lines.forEach((ln, i) => g.fillText(ln, pad + 10, ty + 34 + i * 16));
    if (it.extra) { g.textAlign = 'right'; g.font = G.font(11, '800'); g.fillStyle = '#ffe14a'; g.fillText(it.extra, pad + tw - 10, ty + 15 + 16); }
  }

  // ---------- right: the selected enemy, a boss's cycle, the combat log ----------
  const HINT = '悬停或点击敌人查看详情', LOG_TITLE = '战斗记录';
  function buildRight(lay, th, S, m, uid) {
    const { c, g, W, H } = canvasFor('rc', lay);
    const pad = K.pad, R = G.BattleRender;
    shell(g, W, H, th);
    const logTop = H - pad - 20 - K.logN * K.logLine;
    // enemy (clipped to the part above the log)
    g.save(); rr(g, 2, 2, W - 4, logTop - 10, 10); g.clip();
    const e = uid != null ? m.enemies.get(uid) : null;
    if (!e) {
      g.font = G.font(12, '700'); g.fillStyle = 'rgba(200,210,240,0.8)'; g.textAlign = 'center';
      g.fillText(HINT, W / 2, (logTop - 10) / 2);
    } else drawEnemy(g, W, logTop - 10, e, S, th);
    g.restore();
    // log
    rule(g, logTop - 4, W, th);
    head(g, LOG_TITLE, logTop + 10, th);
    const list = SP.log.slice(-K.logN);
    g.font = G.font(11, '700'); g.textAlign = 'left';
    list.forEach((en, i) => {
      g.fillStyle = en.c;
      g.fillText(wrap(g, en.t, W - 2 * pad, 1)[0] || '', pad, logTop + 20 + K.logLine * (i + 0.5) + 0.5);
    });
    return c;
  }
  function drawEnemy(g, W, Hmax, e, S, th) {
    const pad = K.pad, R = G.BattleRender, info = G.BattleUI.enemyDetail(e, G.Canvas.L), d = info.d;
    let y = pad;
    if (R && R.enemySprite) g.drawImage(R.enemySprite(d.shape || 'diamond', d.color || '#ff33aa', 56, 'base', R.patternOf ? R.patternOf(d) : 0), pad, y, 56, 56);
    const x = pad + 64;
    g.textAlign = 'left';
    g.font = G.font(16, '900'); g.fillStyle = '#ffffff';
    const nm = wrap(g, info.name, W - x - pad - 34, 1)[0] || '';
    g.fillText(nm, x, y + 12);
    const nw = g.measureText(nm).width;
    g.font = G.font(11, '700'); g.fillStyle = info.tierColor; g.fillText(info.tier, x + nw + 6, y + 13);
    g.font = G.font(13, '800'); g.fillStyle = '#ff7a9a'; g.fillText(info.hp, x, y + 32);
    g.fillStyle = '#ffb0b0'; g.fillText(info.attack, x, y + 50);
    y += 66;
    g.font = G.font(13, '900'); g.fillStyle = info.frozen ? '#9fe6ff' : '#ff5a78';
    for (const ln of wrap(g, info.intent, W - 2 * pad, 3)) { g.fillText(ln, pad, y + 8); y += 18; }
    // statuses
    if (info.statuses.length) {
      let sx = pad;
      g.font = G.font(12, '700');
      y += 4;
      for (const s of info.statuses) {
        const t = (s.name + ' ' + s.n).trim(), w = g.measureText(t).width + 26;
        if (sx + w > W - pad && sx > pad) { sx = pad; y += 18; }
        if (s.glyph && R) glyph(g, s.k, sx + 6, y + 8, 12, R.STATUS_COLOR[s.k]);
        else { g.fillStyle = '#c8d0f0'; g.beginPath(); g.arc(sx + 6, y + 8, 4, 0, Math.PI * 2); g.fill(); }
        g.fillStyle = '#ffffff'; g.fillText(t, sx + 15, y + 8.5);
        sx += w;
      }
      y += 20;
    }
    // a boss: its whole current-phase cycle
    const cyc = G.Intel && G.Intel.bossCycle ? G.Intel.bossCycle(S.cs, e.uid) : null;
    if (cyc && cyc.steps.length) y = drawCycle(g, W, y + 4, cyc, th);
    // traits, notes, description
    g.textAlign = 'left'; g.font = G.font(12, '800'); g.fillStyle = '#ffe14a';
    for (const t of info.traitLines) for (const ln of wrap(g, t, W - 2 * pad, 2)) { g.fillText(ln, pad, y + 8); y += 16; }
    g.fillStyle = '#9ff4ff';
    for (const t of info.extra) for (const ln of wrap(g, '▣ ' + t, W - 2 * pad, 2)) { g.fillText(ln, pad, y + 8); y += 16; }
    if (info.desc && y < Hmax - 20) {
      y += 4;
      g.font = G.font(12, '600'); g.fillStyle = 'rgba(220,228,255,0.9)';
      for (const ln of wrap(g, info.desc, W - 2 * pad, 4)) { g.fillText(ln, pad, y + 8); y += 16; }
    }
  }
  function drawCycle(g, W, y, cyc, th) {
    const I = G.Intel, pad = K.pad, rowH = 22;
    g.font = G.font(12, '900'); g.fillStyle = I.K.pink; g.textAlign = 'left'; g.fillText(I.LBL.moves, pad, y + 8);
    y += 16;
    const note = I.bossNote(cyc);
    if (note) {
      g.font = G.font(10, '700'); g.fillStyle = 'rgba(200,210,240,0.85)';
      for (const ln of wrap(g, note, W - 2 * pad, 2)) { g.fillText(ln, pad, y + 6); y += 14; }
    }
    y += 2;
    cyc.steps.forEach((st, i) => {
      rr(g, pad, y, W - 2 * pad, rowH - 3, 5);
      g.fillStyle = i === 0 ? 'rgba(60,14,52,0.95)' : 'rgba(26,10,36,0.95)'; g.fill();
      g.strokeStyle = st.isMax ? I.K.redHot : i === 0 ? 'rgba(255,138,240,0.85)' : 'rgba(255,138,240,0.35)';
      g.lineWidth = st.isMax ? 1.6 : 1; g.stroke();
      const cy = y + (rowH - 3) / 2 + 0.5;
      g.textAlign = 'left'; g.font = G.font(10, i === 0 ? '900' : '700');
      g.fillStyle = st.offset === 1 ? '#ffffff' : 'rgba(190,200,230,0.85)';
      g.fillText(I.stepLabel(st.offset), pad + 6, cy);
      g.font = G.font(11, '800'); g.fillStyle = '#ffe0f0';
      g.fillText(wrap(g, st.name || '—', 96, 1)[0] || '', pad + 66, cy);
      // ⚔ / 召 / 盾 / 全盾 at the right end, else 蓄力
      const parts = I.stepParts(st);
      g.font = G.font(10, '900'); g.textAlign = 'right';
      let vx = W - pad - 6;
      if (!parts.length) { g.fillStyle = 'rgba(200,210,240,0.7)'; g.fillText(I.LBL.charge, vx, cy); }
      for (let j = parts.length - 1; j >= 0; j--) {
        const p = parts[j];
        g.fillStyle = p.k === 'sword' ? '#ffffff' : p.k === 'shield' ? '#d8ecff' : p.c;
        g.fillText(p.t, vx, cy);
        const w = g.measureText(p.t).width;
        if (p.k === 'sword' || p.k === 'shield') { glyph(g, p.k, vx - w - 6, cy, 8, p.c); vx -= w + 14; } else vx -= w + 6;
      }
      y += rowH;
    });
    g.textAlign = 'left';
    return y + 6;
  }

  // ---------- per frame ----------
  function leftSig(S, m) {
    const rel = m.relics || [], rc = m.relicCounters || {};
    let s = rel.join(',') + '|';
    for (const id of rel) { const v = rc[id]; if (v != null && typeof v !== 'object') s += v + ','; }
    const pw = m.powers || {};
    let prog = false;
    for (const id in pw) { s += id + pw[id] + ','; if (pw[id] && G.UI.powerProgress(id, 0)) prog = true; }
    return s + '|' + (prog ? m.combo | 0 : '') + '|' + (m.drawCount | 0) + ',' + (m.discardCount | 0) + ',' + ((S.cs.exhaust || []).length) + '|' + (SP.tipPin || SP.tip || '');
  }
  function rightSig(S, m, uid) {
    let s = uid + '|' + SP.logVer;
    const e = uid != null ? m.enemies.get(uid) : null;
    if (e) {
      const it = m.intents && m.intents[uid];
      s += '|' + e.hp + ',' + e.maxHp + ',' + (e.shield | 0) + ',' + e.col + ',' + e.row + ',' + (e.atk != null ? e.atk : '') + ',' + (e.thawGuard ? 1 : 0) + (e.chillRest ? 1 : 0) + ',' + (e.spawned | 0);
      for (const k in e.status) s += k + e.status[k];
      if (it) s += '|' + (it.name || '') + it.step + JSON.stringify(it.action || {});
      if (e.defObj && e.defObj.tier === 'boss') s += '|v' + S.ver; // phase / stagger / cycle read the combat state
    }
    return s;
  }
  SP.draw = function (g) {
    const lay = active();
    SP.on = !!lay; SP.lay = lay;
    if (!lay) { SP.shownUid = null; SP.drawnUid = null; SP.hoverUid = null; return; }
    const S = battle(), m = G.FX.model;
    const th = G.Theme ? G.Theme.active() : { id: 1, frame: '#44eeff', base: '#0a1430', glow: '#9fb4ff' };
    const uid = pick(m);
    SP.shownUid = uid;
    const base = lay.w + ',' + lay.h + ',' + G.Canvas.dpr + ',' + th.id + ',' + (G.I18n ? G.I18n.lang : '') + '|';
    const ls = base + leftSig(S, m), rs = base + rightSig(S, m, uid);
    if (ls !== SP.lsig || !SP.lc) { buildLeft(lay, th, S, m); SP.lsig = ls; SP.builds++; }
    if (rs !== SP.rsig || !SP.rc) { buildRight(lay, th, S, m, uid); SP.rsig = rs; SP.builds++; }
    SP.drawnUid = uid;
    G.Canvas.setScreen(g);
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    g.drawImage(SP.lc, lay.left.x, lay.left.y, lay.w, lay.h);
    g.drawImage(SP.rc, lay.right.x, lay.right.y, lay.w, lay.h);
  };
  SP.layout = layout;
})();
