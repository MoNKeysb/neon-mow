// Map: vertical climb (row 0 at the bottom, boss on top). Drag / wheel to scroll; tap a glowing node to enter it.
(function () {
  const UI = G.UI, Col = G.Colors;
  const run = () => G.Flow && G.Flow.run;
  // every type: own colour AND own frame shape (polish-1 / review M1): shop is magenta now (was gold like the chest)
  const TYPE = {
    fight: { name: '战斗', color: '#44eeff', glyph: 'sword', frame: 'circle' },
    elite: { name: '精英', color: '#ff8a2a', glyph: 'crown', frame: 'hex' },
    event: { name: '事件', color: '#b37bff', glyph: 'q', frame: 'diamond' },
    rest: { name: '休息', color: '#6dff9a', glyph: 'flame', frame: 'circle' },
    shop: { name: '商店', color: '#ff5ad8', glyph: 'coin', frame: 'square' },
    chest: { name: '宝箱', color: '#ffcc33', glyph: 'chest', frame: 'round' },
    boss: { name: '首领', color: '#ff33aa', glyph: 'boss', frame: 'circle' },
  };
  const LEGEND = ['fight', 'elite', 'event', 'rest', 'shop', 'chest'];
  // long-press texts (the type name is prepended once in showTip)
  const TIP = {
    fight: '赢了拿金币和卡牌奖励', elite: '更难，必掉遗物', event: '选择决定结果',
    rest: '回复生命，或升级一张牌', shop: '买卡、买遗物、删牌', chest: '金币和遗物', boss: '击败它进入下一幕',
  };
  const S = { scroll: 0, target: null, drag: null, t: 0, entering: null, intro: 0, tip: null };
  const PAD_TOP = 132, PAD_BOT = 96, BOSS_GAP = 30, MIN_DX = 54;
  // a daily run pins a 50 px title band (「每日挑战 · 第 n 层」 + rules) over the top of the map: give the content that
  // much more room above the boss so the band never covers the boss node or its 「首领」 sign (release review N1)
  const DAILY_BAND = 50;
  function padTop(r) { return PAD_TOP + (r && r.daily ? DAILY_BAND : 0); }

  function region(L) {
    const r = run();
    const st = L.safe ? L.safe.top : 0, sb = L.safe ? L.safe.bottom : 0;
    const top = st + 56 + (r && r.relics && r.relics.length ? 36 : 6);
    return { top, bot: L.H - sb, h: L.H - sb - top };
  }
  function maxRow(r) { let m = 1; for (const n of r.map.nodes) if (n.row > m) m = n.row; return m; }
  // row spacing: fit the whole act on tall screens, never below 60: the type label under a reachable node
  // (node centre + 22..34) must clear the dashed ring of the node one row below (ring top = rowH - 22) - playtest-2 N-a
  const ROW_MIN = 60;
  function rowH(L, r) { return Math.max(ROW_MIN, Math.min(70, Math.floor((region(L).h - padTop(r) - PAD_BOT) / maxRow(r)))); }
  function contentH(r) { const L = UI.L(); return padTop(r) + maxRow(r) * rowH(L, r) + PAD_BOT + BOSS_GAP; }
  // x per node: slot position + small jitter, then pushed apart inside its row so two node centres are >= MIN_DX
  // apart (48px hit boxes never overlap; order inside the row is kept, so edges don't start crossing)
  let xCache = null, xKey = '';
  function rowXs(L, r) {
    const key = r.seed + ':' + r.map.act + ':' + r.map.nodes.length + ':' + L.W;
    if (xCache && xKey === key) return xCache;
    const slots = (G.Balance && G.Balance.map && G.Balance.map.slots) || 7;
    const rows = {};
    for (const n of r.map.nodes) {
      if (n.type === 'boss') continue;
      const h = UI.hashStr(n.id + ':' + r.map.act);
      const x = 34 + (n.col + 0.5) * ((L.W - 68) / slots) + ((h % 1000) / 1000 - 0.5) * 10;
      (rows[n.row] = rows[n.row] || []).push({ id: n.id, x });
    }
    const out = {};
    for (const k in rows) {
      const list = rows[k].sort((a, b) => a.x - b.x);
      for (let i = 1; i < list.length; i++) list[i].x = Math.max(list[i].x, list[i - 1].x + MIN_DX);
      const lo = 28, hi = L.W - 28;
      if (list[list.length - 1].x > hi) { const d = list[list.length - 1].x - hi; for (const it of list) it.x -= d; }
      if (list[0].x < lo) { const d = lo - list[0].x; for (const it of list) it.x += d; }
      for (const it of list) out[it.id] = it.x;
    }
    xCache = out; xKey = key;
    return out;
  }
  function nodePos(L, r, n, scroll) {
    const rg = region(L), ch = contentH(r);
    const h = UI.hashStr(n.id + ':' + r.map.act);
    const boss = n.type === 'boss';
    const jy = boss ? 0 : (((h >>> 10) % 1000) / 1000 - 0.5) * 6;
    const xs = boss ? null : rowXs(L, r);
    const x = boss ? L.W / 2 : (xs[n.id] != null ? xs[n.id] : L.W / 2);
    // content y: row 0 at the bottom of the content; the boss gets its own band above the last row
    const cy = ch - PAD_BOT - n.row * rowH(L, r) + jy - (boss ? BOSS_GAP : 0);
    return { x, y: rg.top + cy - (ch - rg.h) + scroll };
  }
  function maxScroll(L, r) { return Math.max(0, contentH(r) - region(L).h); }
  // scroll so that row `row` sits ~35% above the bottom of the view
  function scrollFor(L, r, row) {
    const rg = region(L), ch = contentH(r);
    const cy = ch - PAD_BOT - row * rowH(L, r);
    const want = rg.h * 0.65;
    const s = want - (cy - (ch - rg.h));
    return Math.max(0, Math.min(maxScroll(L, r), s));
  }

  function framePath(g, kind, r) {
    g.beginPath();
    if (kind === 'hex') { for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + i * Math.PI / 3; g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r * 1.08, Math.sin(a) * r * 1.08); } g.closePath(); }
    else if (kind === 'diamond') { g.moveTo(0, -r * 1.22); g.lineTo(r * 1.22, 0); g.lineTo(0, r * 1.22); g.lineTo(-r * 1.22, 0); g.closePath(); }
    else if (kind === 'square') g.rect(-r * 0.92, -r * 0.92, r * 1.84, r * 1.84);
    else if (kind === 'round') UI.rr(g, -r, -r * 0.88, r * 2, r * 1.76, r * 0.4);
    else g.arc(0, 0, r, 0, Math.PI * 2);
  }
  function drawNodeGlyph(g, kind, x, y, s, color) {
    g.save(); g.translate(x, y);
    g.strokeStyle = color; g.fillStyle = color; g.lineWidth = Math.max(1.5, s * 0.14); g.lineJoin = 'round'; g.lineCap = 'round';
    g.beginPath();
    switch (kind) {
      case 'sword': g.moveTo(-s * 0.55, s * 0.55); g.lineTo(s * 0.55, -s * 0.55); g.moveTo(-s * 0.55, -s * 0.05); g.lineTo(-s * 0.05, s * 0.55); g.moveTo(s * 0.55, s * 0.55); g.lineTo(-s * 0.1, -s * 0.1); g.stroke(); break;
      case 'crown': G.BattleRender.crown(g, 0, 0, s * 1.2, color); break;
      case 'q': g.font = G.font(Math.round(s * 1.5), '900'); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('?', 0, 1); break;
      case 'flame': UI.GLYPHS.flame(g, s * 0.7); break;
      case 'coin': g.arc(0, 0, s * 0.6, 0, Math.PI * 2); g.stroke(); g.beginPath(); g.moveTo(0, -s * 0.32); g.lineTo(s * 0.26, 0); g.lineTo(0, s * 0.32); g.lineTo(-s * 0.26, 0); g.closePath(); g.fill(); break;
      case 'chest': g.rect(-s * 0.6, -s * 0.2, s * 1.2, s * 0.7); g.moveTo(-s * 0.6, -s * 0.2); g.quadraticCurveTo(0, -s * 0.8, s * 0.6, -s * 0.2); g.stroke(); g.fillRect(-s * 0.1, -s * 0.05, s * 0.2, s * 0.25); break;
      case 'boss': {
        const spr = G.BattleRender.enemySprite('star', color, Math.round(s * 2.6), 'base', 5);
        g.drawImage(spr, -s * 1.3, -s * 1.3, s * 2.6, s * 2.6); break;
      }
    }
    g.restore();
  }

  UI.screen('map', {
    run, noSwipeTap: true,
    enter(ctx) {
      const r = run();
      S.t = 0; S.entering = null; S.drag = null; S.tip = null;
      S.intro = ctx && (ctx.actIntro || (r && !r.nodeId && r.act === 1 && !r.visited.length)) ? 1.6 : 0;
      if (r) {
        const L = UI.L(), cur = G.Run.currentNode(r);
        const row = cur ? cur.row + 1 : 0;
        S.target = scrollFor(L, r, row);
        // start a bit lower and glide up to the current row
        S.scroll = ctx && ctx.actIntro ? 0 : Math.max(0, S.target - 120);
        if (ctx && ctx.actIntro) { G.Audio.play('wave'); }
      }
    },
    update(dt) {
      S.t += dt;
      if (S.intro > 0) S.intro -= dt;
      if (S.target != null && !S.drag) {
        S.scroll += (S.target - S.scroll) * Math.min(1, dt * 5);
        if (Math.abs(S.target - S.scroll) < 0.5) { S.scroll = S.target; S.target = null; }
      }
      if (S.entering) {
        S.entering.t += dt;
        if (S.entering.t > 0.32) { const id = S.entering.id; S.entering = null; try { G.Flow.enter(id); } catch (e) { console.error(e); G.Flow.route(); } }
      }
      if (S.tip) { S.tip.t += dt; if (S.tip.t > 2.2) S.tip = null; }
    },
    draw(g, L) {
      const r = run();
      // visual-2 B: the act theme's frame neon (src/render/theme.js; act 1 #3df0ff ~ HEAD's #44eeff) tints the drifting
      // grid / glow and the walked route; node types keep their own colours (legend)
      const th = G.Theme ? G.Theme.active() : null, tf = th ? th.frame : '#44eeff';
      UI.backdrop(g, L, tf, S.t * 0.5);
      if (!r) return;
      const rg = region(L);
      const avail = new Set(G.Run.availableNodes(r));
      const visited = new Set(r.visited || []);
      const byId = {}; for (const n of r.map.nodes) byId[n.id] = n;
      g.save();
      g.beginPath(); g.rect(0, rg.top, L.W, rg.h); g.clip();
      // the climb: background turns red / darker toward the boss
      const topP = nodePos(L, r, { id: 'x', type: 'boss', row: maxRow(r), col: 3 }, S.scroll);
      const botP = nodePos(L, r, { id: 'y', type: 'fight', row: 0, col: 3 }, S.scroll);
      const dg = g.createLinearGradient(0, topP.y - 80, 0, botP.y);
      dg.addColorStop(0, 'rgba(120,0,30,0.38)'); dg.addColorStop(0.45, 'rgba(60,0,40,0.14)'); dg.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = dg; g.fillRect(0, rg.top, L.W, rg.h);
      // act watermark at the top of the content
      // (a daily run has no watermark: its pinned title band already says 每日挑战, and the two overlapped - N1)
      if (!r.daily) UI.neonText(g, '第 ' + r.act + ' 幕 · ' + ['霓虹外环', '数据深层', '核心塔'][(r.act - 1) % 3], L.W / 2, topP.y - 94, 15, '#ff5ad8');
      // edges
      const pos = {};
      for (const n of r.map.nodes) pos[n.id] = nodePos(L, r, n, S.scroll);
      // nodes reachable within two steps from here (their edges are drawn solid and brighter: route planning)
      const near = new Set(avail);
      for (const id of avail) { const n = byId[id]; if (n) for (const nx of n.next) near.add(nx); }
      g.lineCap = 'round';
      for (const n of r.map.nodes) {
        const a = pos[n.id];
        for (const id of n.next) {
          const b = pos[id]; if (!b) continue;
          const walked = visited.has(n.id) && visited.has(id) && r.visited.indexOf(id) === r.visited.indexOf(n.id) + 1;
          const live = n.id === r.nodeId && avail.has(id);
          const soon = avail.has(n.id) && near.has(id);
          if (walked) { g.strokeStyle = Col.rgba(tf, 0.95); g.lineWidth = 3.5; g.setLineDash([]); }
          else if (live) { g.strokeStyle = Col.rgba(TYPE[byId[id].type].color, 0.9); g.lineWidth = 2.5; g.setLineDash([6, 6]); g.lineDashOffset = -S.t * 24; }
          else if (soon) { g.strokeStyle = 'rgba(190,200,255,0.55)'; g.lineWidth = 2; g.setLineDash([]); }
          else { g.strokeStyle = 'rgba(150,160,210,0.3)'; g.lineWidth = 1.5; g.setLineDash([3, 5]); }
          // shorten so the line meets the node rims
          const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, ra = 18, rb = byId[id].type === 'boss' ? 40 : 18;
          g.beginPath(); g.moveTo(a.x + dx / d * ra, a.y + dy / d * ra); g.lineTo(b.x - dx / d * rb, b.y - dy / d * rb); g.stroke();
        }
      }
      // row-0 edges from the start (nodes available before entering any)
      g.setLineDash([]);
      // nodes
      for (const n of r.map.nodes) {
        const p = pos[n.id];
        if (p.y < rg.top - 50 || p.y > rg.bot + 50) continue;
        const ty = TYPE[n.type] || TYPE.fight;
        const isAvail = avail.has(n.id), isVisited = visited.has(n.id), isCur = n.id === r.nodeId;
        const boss = n.type === 'boss';
        const rad = boss ? 36 : 16;
        const ent = S.entering && S.entering.id === n.id ? S.entering.t : -1;
        let sc = 1;
        if (isAvail) sc = 1 + 0.08 * Math.sin(S.t * 5 + n.col);
        if (ent >= 0) sc = 1 + 0.4 * Math.sin(Math.min(1, ent / 0.32) * Math.PI);
        g.save(); g.translate(p.x, p.y); g.scale(sc, sc);
        if (isAvail || isCur || boss) {
          g.globalCompositeOperation = 'lighter'; g.globalAlpha = isAvail ? 0.5 + 0.25 * Math.sin(S.t * 5) : 0.35;
          g.drawImage(G.Canvas.glow(ty.color), -rad * 2.2, -rad * 2.2, rad * 4.4, rad * 4.4);
          g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
        }
        if (boss) {
          // rotating red warning ring around the boss
          g.save(); g.rotate(S.t * 0.6); g.strokeStyle = 'rgba(255,59,92,0.85)'; g.lineWidth = 2.5; g.setLineDash([10, 7]);
          g.beginPath(); g.arc(0, 0, rad + 10, 0, Math.PI * 2); g.stroke(); g.rotate(-S.t * 1.4); g.setLineDash([3, 9]); g.globalAlpha = 0.7;
          g.beginPath(); g.arc(0, 0, rad + 17, 0, Math.PI * 2); g.stroke(); g.restore();
        }
        const fr = ty.frame || 'circle';
        framePath(g, fr, rad);
        g.fillStyle = isVisited ? Col.rgba(ty.color, 0.22) : isAvail ? 'rgba(14,10,36,0.96)' : 'rgba(10,8,26,0.92)'; g.fill();
        // unreachable nodes: only the rim / fill dim, the icon stays fully lit so the type reads from afar
        g.strokeStyle = isAvail || isCur || boss ? ty.color : isVisited ? Col.rgba(ty.color, 0.65) : Col.rgba(ty.color, 0.45);
        g.lineWidth = isAvail ? 2.6 : 1.6; g.stroke();
        if (n.type === 'elite') { framePath(g, 'hex', rad * 0.78); g.lineWidth = 1.2; g.stroke(); }
        drawNodeGlyph(g, ty.glyph, 0, 0, boss ? 19 : 12, ty.color);
        if (isCur) {
          g.rotate(S.t * 1.5); g.strokeStyle = '#ffffff'; g.lineWidth = 2; g.setLineDash([5, 5]);
          g.beginPath(); g.arc(0, 0, rad + 6, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
        }
        g.restore();
        if (isAvail && !boss) {
          // label on a dark chip so the route lines crossing under it don't make it unreadable
          g.font = G.font(11, '900');
          const lw = g.measureText(ty.name).width + 10, ly = p.y + rad + 12;
          UI.rr(g, p.x - lw / 2, ly - 7, lw, 14, 7); g.fillStyle = 'rgba(8,6,24,0.82)'; g.fill();
          UI.text(g, ty.name, p.x, ly + 0.5, 11, ty.color, 'center', '900');
        }
        if (boss) {
          g.font = G.font(13, '900'); const tw = g.measureText('首 领').width + 24, ny = p.y - rad - 30;
          UI.rr(g, p.x - tw / 2, ny - 11, tw, 22, 11); g.fillStyle = 'rgba(30,4,16,0.92)'; g.fill(); g.strokeStyle = '#ff3b5c'; g.lineWidth = 1.2; g.stroke();
          UI.text(g, '首 领', p.x, ny + 0.5, 13, '#ffd0dc', 'center', '900');
        }
        // hit target (>= 48 px) for reachable nodes; others can be long-pressed for a tip
        const hr = boss ? 42 : 24;
        if (p.y > rg.top + 4 && p.y < rg.bot - 40) UI.button(g, (isAvail ? 'node:' : 'info:') + n.id, p.x - hr, p.y - hr, hr * 2, hr * 2, ty.name, { hidden: true, enabled: true, data: { node: n.id } });
      }
      g.restore();
      // fade at the edges of the scroll region
      const fg = g.createLinearGradient(0, rg.top, 0, rg.top + 24);
      fg.addColorStop(0, 'rgba(8,6,24,0.9)'); fg.addColorStop(1, 'rgba(8,6,24,0)');
      g.fillStyle = fg; g.fillRect(0, rg.top, L.W, 24);
      UI.header(g, L, r);
      // daily-ui (§7.3): 「每日挑战 · 第 n 层」 (n = run.floor, as the header / the menu count floors) + the day's rules;
      // a practice run carries a 练习 tag
      if (r.daily) {
        const y0 = rg.top, tg = g.createLinearGradient(0, y0, 0, y0 + 50);
        tg.addColorStop(0, 'rgba(8,6,24,0.92)'); tg.addColorStop(0.75, 'rgba(8,6,24,0.75)'); tg.addColorStop(1, 'rgba(8,6,24,0)');
        g.fillStyle = tg; g.fillRect(0, y0, L.W, 50);
        const title = '每日挑战 · 第 ' + (r.floor || 0) + ' 层';
        UI.text(g, title, L.W / 2, y0 + 14, 14, '#ff9a3c', 'center', '900');
        UI.text(g, G.DailyUI.ruleNames(r.daily.rules), L.W / 2, y0 + 32, 12, 'rgba(225,230,255,0.85)', 'center', '700');
        if (r.daily.practice) {
          g.font = G.font(14, '900');
          const tx = L.W / 2 + g.measureText(title).width / 2 + 10;
          UI.rr(g, tx, y0 + 5, 40, 18, 9); g.fillStyle = 'rgba(154,163,200,0.25)'; g.fill(); g.strokeStyle = '#9aa3c8'; g.lineWidth = 1; g.stroke();
          UI.text(g, '练习', tx + 20, y0 + 14.5, 11, '#e0e4ff', 'center', '900');
        }
      }
      // legend (bottom strip): icon + name for every node type
      {
        const ly = rg.bot - 24, n = LEGEND.length, w = (L.W - 16) / n;
        const lg = g.createLinearGradient(0, ly - 26, 0, rg.bot);
        lg.addColorStop(0, 'rgba(8,6,24,0)'); lg.addColorStop(0.35, 'rgba(8,6,24,0.88)'); lg.addColorStop(1, 'rgba(8,6,24,0.95)');
        g.fillStyle = lg; g.fillRect(0, ly - 26, L.W, rg.bot - ly + 26);
        LEGEND.forEach((k, i) => {
          const ty = TYPE[k], x = 8 + w * i + 15;
          g.save(); g.translate(x, ly); framePath(g, ty.frame, 9); g.fillStyle = 'rgba(10,8,28,0.95)'; g.fill(); g.strokeStyle = ty.color; g.lineWidth = 1.2; g.stroke(); g.restore();
          drawNodeGlyph(g, ty.glyph, x, ly, 7, ty.color);
          UI.text(g, ty.name, x + 13, ly + 0.5, 11, Col.rgba(ty.color, 0.95), 'left', '800');
        });
      }
      // hint
      if (!r.nodeId && avail.size) UI.text(g, '点击发光的节点出发 · 长按看说明', L.W / 2, rg.bot - 50, 12, 'rgba(200,210,255,0.7)');
      // tip (long press)
      if (S.tip) {
        const a = Math.min(1, (2.2 - S.tip.t) * 3);
        g.globalAlpha = a;
        g.font = G.font(12, '700');
        const w = g.measureText(S.tip.text).width + 24;
        const x = Math.max(6, Math.min(L.W - w - 6, S.tip.x - w / 2)), y = Math.max(rg.top + 4, S.tip.y - 56);
        UI.panel(g, x, y, w, 30, S.tip.color, 0.95);
        UI.text(g, S.tip.text, x + w / 2, y + 15, 12, '#ffffff', 'center', '700');
        g.globalAlpha = 1;
      }
      // act intro banner
      if (S.intro > 0) {
        const k = S.intro > 1.3 ? (1.6 - S.intro) / 0.3 : Math.min(1, S.intro / 0.4);
        g.save(); g.globalAlpha = Math.max(0, k);
        g.fillStyle = 'rgba(8,4,20,0.75)'; g.fillRect(0, L.H * 0.4 - 40, L.W, 80);
        UI.neonText(g, r.daily ? '每日挑战' : '第 ' + r.act + ' 幕', L.W / 2, L.H * 0.4 - 6, 30, r.daily ? '#ff9a3c' : '#ff33aa');
        UI.text(g, r.daily ? G.DailyUI.ruleNames(r.daily.rules) : ['霓虹外环', '数据深层', '核心塔'][(r.act - 1) % 3], L.W / 2, L.H * 0.4 + 24, 13, 'rgba(220,228,255,0.85)');
        g.restore();
      }
    },
    onButton(id, b) {
      if (S.entering) return;
      const r = run();
      if (id.startsWith('node:')) {
        const nid = id.slice(5), n = r.map.nodes.find(x => x.id === nid);
        G.Audio.play('step');
        const p = nodePos(UI.L(), r, n, S.scroll);
        UI.burst(p.x, p.y, (TYPE[n.type] || TYPE.fight).color, 18, { speed: [80, 260] });
        S.entering = { id: nid, t: 0 };
      } else if (id.startsWith('info:')) {
        showTip(r, id.slice(5));
      }
    },
    // fixes2 #2: true = the node tip is showing (no tap on release: the node is not entered)
    onLongPress(x, y) {
      const b = UI.hit(x, y);
      return !!(b && b.data && b.data.node && showTip(run(), b.data.node));
    },
    onDown(x, y) { S.drag = { y0: y, s0: S.scroll, moved: false }; S.target = null; },
    onMove(x, y) {
      const d = S.drag; if (!d) return;
      const r = run(); if (!r) return;
      if (Math.abs(y - d.y0) > 6) d.moved = true;
      S.scroll = Math.max(0, Math.min(maxScroll(UI.L(), r), d.s0 + (y - d.y0)));
    },
    onUp() { S.drag = null; },
    onWheel(dy) { const r = run(); if (!r) return false; S.target = null; S.scroll = Math.max(0, Math.min(maxScroll(UI.L(), r), S.scroll - dy)); return true; },
  });
  function showTip(r, nid) {
    const n = r && r.map.nodes.find(x => x.id === nid);
    if (!n) return false;
    const p = nodePos(UI.L(), r, n, S.scroll), ty = TYPE[n.type] || TYPE.fight;
    S.tip = { text: ty.name + '：' + (TIP[n.type] || ''), x: p.x, y: p.y, color: ty.color, t: 0 };  // (playtest G4: no double prefix)
    G.Audio.play('click');
    return true;
  }
  G.MapUI = { nodePos: (n) => nodePos(UI.L(), run(), n, S.scroll), state: S };
})();
