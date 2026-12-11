// Shop: buy cards / relics (tap -> confirm), remove one card per visit, leave (G.Run.leaveNode).
(function () {
  const UI = G.UI, Col = G.Colors;
  const run = () => G.Flow && G.Flow.run;
  const S = { t: 0, flash: {}, sold: {} };
  function shop() { const r = run(); return r && r.pending && r.pending.kind === 'shop' ? r.pending.payload : null; }

  function layout(L, r) {
    const st = L.safe ? L.safe.top : 0, sb = L.safe ? L.safe.bottom : 0;
    const hb = st + 56 + (r.relics && r.relics.length ? 36 : 6);
    const relicH = 104, leaveH = 72, titleH = 30, tag = 24, signMin = 44;
    const avail = L.H - sb - hb - titleH - signMin - relicH - leaveH - tag * 2 - 18;
    const cw = Math.max(70, Math.min(104, Math.floor(avail / 2 / 1.4), Math.floor((L.W - 4 * 14) / 3)));
    const ch = Math.round(cw * 1.4);
    const gap = (L.W - 3 * cw) / 4;
    const leaveY = L.H - sb - 66;
    // the goods are anchored to the bottom (thumb zone); the neon sign takes whatever space is left on top
    const gridH = 2 * (ch + tag + 8) + 4 + relicH - 8;
    const y0 = Math.max(hb + titleH + signMin, leaveY - 12 - gridH);
    const slot = (i) => ({ x: gap + (i % 3) * (cw + gap), y: y0 + Math.floor(i / 3) * (ch + tag + 8), w: cw, h: ch });
    const ry = y0 + 2 * (ch + tag + 8) + 4;
    const rw = (L.W - 4 * 12) / 3;
    const rslot = (i) => ({ x: 12 + i * (rw + 12), y: ry, w: rw, h: relicH - 8 });
    return { hb, cw, ch, slot, rslot, sb, signY: (hb + y0 - 18) / 2, titleY: y0 - 16, leaveY };
  }
  function priceTag(g, x, y, price, ok, discount) {
    const s = String(price);
    g.font = G.font(13, '900');
    const w = g.measureText(s).width + 26;
    UI.rr(g, x - w / 2, y - 10, w, 20, 10);
    g.fillStyle = 'rgba(10,8,24,0.92)'; g.fill();
    g.strokeStyle = ok ? 'rgba(255,225,74,0.8)' : 'rgba(255,90,120,0.7)'; g.lineWidth = 1; g.stroke();
    G.BattleRender.glyph(g, 'gold', x - w / 2 + 10, y, 10, ok ? '#ffe14a' : '#ff7a9a');
    UI.text(g, s, x + 6, y + 0.5, 13, ok ? '#ffe14a' : '#ff7a9a', 'center', '900');
    if (discount) {
      g.save(); g.translate(x + w / 2 + 2, y - 10); g.rotate(0.2);
      UI.rr(g, -14, -8, 30, 16, 5); g.fillStyle = '#ff33aa'; g.fill();
      UI.text(g, '特价', 1, 0.5, 10, '#ffffff', 'center', '900');
      g.restore();
    }
  }

  UI.screen('shop', {
    run,
    enter() { S.t = 0; S.flash = {}; const r = run(); if (G.Meta && r && !r.daily) { try { G.Meta.recordRun(r); } catch (e) { /* codex only */ } } },
    update(dt) { S.t += dt; },
    draw(g, L) {
      const r = run(), sh = shop();
      UI.backdrop(g, L, '#ffe14a', UI.t);
      if (!r) return;
      UI.header(g, L, r, { relicFlash: S.flash });
      const lay = layout(L, r);
      // neon sign (flickers now and then)
      {
        const fl = Math.sin(S.t * 23) > 0.96 || (S.t % 4.3) < 0.08 ? 0.35 : 1;
        const sy = lay.signY, big = sy - lay.hb > 40 ? 34 : 24;
        g.save(); g.globalAlpha = fl;
        g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.35 * fl; g.drawImage(G.Canvas.glow('#ff5ad8'), L.W / 2 - 120, sy - 50, 240, 100); g.globalCompositeOperation = 'source-over';
        g.globalAlpha = fl;
        UI.rr(g, L.W / 2 - 86, sy - big * 0.85, 172, big * 1.7, 10); g.strokeStyle = '#ff5ad8'; g.lineWidth = 2; g.shadowColor = '#ff5ad8'; g.shadowBlur = 12; g.stroke(); g.shadowBlur = 0;
        UI.neonText(g, '黑 市', L.W / 2, sy, big, '#ffe14a');
        g.restore();
      }
      UI.text(g, '“看中什么就拿，金币说话。”', L.W / 2, lay.titleY, 11, 'rgba(220,210,160,0.7)', 'center', '600');
      if (!sh) { UI.button(g, 'leave', (L.W - 240) / 2, lay.leaveY, 240, 54, '离开', { primary: true, color: '#ffe14a' }); return; }
      const cards = [], relics = [];
      sh.items.forEach((it, i) => (it.kind === 'card' ? cards : relics).push(i));
      // card slots (first 5) + remove service in the 6th slot
      cards.slice(0, 5).forEach((idx, k) => {
        const it = sh.items[idx], p = lay.slot(k);
        const e = UI.easeOutBack(Math.min(1, Math.max(0, (S.t - k * 0.05) / 0.3)));
        const cx = p.x + p.w / 2, cy = p.y + p.h / 2 + (1 - e) * 40;
        if (it.sold) {
          UI.rr(g, p.x + 4, p.y + 4, p.w - 8, p.h - 8, 8); g.strokeStyle = 'rgba(150,160,200,0.25)'; g.setLineDash([4, 5]); g.lineWidth = 1.2; g.stroke(); g.setLineDash([]);
          UI.text(g, '已售出', cx, cy, 13, 'rgba(180,190,220,0.5)', 'center', '800');
          return;
        }
        const ok = r.gold >= it.price;
        UI.drawCard(g, { id: it.id, upgraded: false }, cx, cy, p.w, p.h, { dim: !ok, alpha: Math.min(1, e) });
        priceTag(g, cx, p.y + p.h + 12, it.price, ok, it.discount);
        UI.button(g, 'item:' + idx, p.x, p.y, p.w, p.h + 22, it.id, { hidden: true, data: { card: { id: it.id, upgraded: false }, idx } });
      });
      {
        const p = lay.slot(5), cost = sh.removeCost != null ? sh.removeCost : G.Shop.removeCost(r);
        const can = !sh.removeUsed && r.gold >= cost && r.deck.length > 0;
        const cx = p.x + p.w / 2, cy = p.y + p.h / 2;
        UI.rr(g, p.x + 2, p.y + 2, p.w - 4, p.h - 4, 9);
        g.fillStyle = 'rgba(30,8,24,0.85)'; g.fill();
        g.strokeStyle = sh.removeUsed ? 'rgba(150,160,200,0.3)' : Col.rgba('#ff3b5c', can ? 0.9 : 0.45); g.lineWidth = 1.5; g.setLineDash([6, 4]); g.lineDashOffset = -S.t * 10; g.stroke(); g.setLineDash([]);
        // scissors-ish icon: card with a slash
        g.save(); g.translate(cx, cy - 18); g.globalAlpha = can ? 1 : 0.5;
        g.strokeStyle = '#ff5a78'; g.lineWidth = 2; UI.rr(g, -13, -17, 26, 34, 4); g.stroke();
        g.beginPath(); g.moveTo(-20, 16); g.lineTo(20, -16); g.stroke();
        g.restore();
        UI.text(g, sh.removeUsed ? '已使用' : '删除一张牌', cx, cy + 22, 12, sh.removeUsed ? 'rgba(180,190,220,0.5)' : '#ffd0dc', 'center', '900');
        if (!sh.removeUsed) priceTag(g, cx, p.y + p.h + 12, cost, r.gold >= cost);
        UI.button(g, 'remove', p.x, p.y, p.w, p.h + 22, '删除一张牌', { hidden: true, enabled: can });
      }
      // relic shelf
      relics.slice(0, 3).forEach((idx, k) => {
        const it = sh.items[idx], p = lay.rslot(k), d = (G.Data.relics && G.Data.relics[it.id]) || { name: it.id };
        const cx = p.x + p.w / 2;
        UI.panel(g, p.x, p.y, p.w, p.h, it.sold ? 'rgba(150,160,200,0.25)' : Col.rgba(UI.RARITY_COLOR[d.rarity] || '#c8d0f0', 0.7), 0.85);
        if (it.sold) { UI.text(g, '已售出', cx, p.y + p.h / 2, 12, 'rgba(180,190,220,0.5)', 'center', '800'); return; }
        const ok = r.gold >= it.price && !r.relics.includes(it.id);
        // effect text: shrink before cutting (playtest-2 N-f) - 2 lines down to 9px, then 3 lines (icon + name move
        // up a little to make room); an ellipsis only if even that can't hold it (full text in the confirm dialog)
        // bugsweep-1: UI.wrap lets closing punctuation hang past the width ("…最多 3）。"), which pushed lines over the
        // panel border: a size only counts as fitting when every (trimmed) line really is inside
        const lines = (n, w) => UI.wrap(g, d.text || '', w, n).map((ln) => ln.trim());
        const inside = (ls) => ls.every((ln) => g.measureText(ln).width <= p.w - 8);
        let fs = 10, ef = null, three = false;
        for (; fs >= 9; fs -= 0.5) { g.font = G.font(fs, '600'); const all = lines(99, p.w - 8); if (all.length <= 2 && inside(all)) { ef = all; break; } }
        if (!ef) {
          fs = 9; g.font = G.font(fs, '600'); three = true;
          for (let w = p.w - 8; w > p.w - 30 && !(ef && inside(ef)); w -= 2) ef = lines(3, w);
        }
        const iy = three ? 15 : 20, ny = three ? 32 : 42, ey = three ? 45 : 56, lh = three ? 10 : 12;
        UI.relicIcon(g, it.id, cx, p.y + iy, three ? 22 : 28,{ alpha: ok ? 1 : 0.55 });
        g.font = G.font(11, '800');
        const nm = UI.wrap(g, d.name || it.id, p.w - 8, 1)[0];
        UI.text(g, nm, cx, p.y + ny, 11, '#ffffff', 'center', '800');
        ef.forEach((ln, j) => UI.text(g, ln, cx, p.y + ey + j * lh, fs, 'rgba(210,218,250,0.85)', 'center', '600'));
        priceTag(g, cx, p.y + p.h - 12, it.price, ok);
        UI.button(g, 'item:' + idx, p.x, p.y, p.w, p.h, it.id, { hidden: true, data: { relic: it.id, idx } });
      });
      UI.button(g, 'leave', (L.W - 220) / 2, lay.leaveY, 220, 54, '离开商店', { color: '#9aa3c8', size: 16 });
    },
    onButton(id, b) {
      const r = run(), sh = shop();
      if (id === 'leave') { if (sh) G.Run.leaveNode(r); G.Audio.play('click'); G.Flow.route(); return; }
      if (!sh) return;
      if (id.startsWith('item:')) {
        const idx = b.data.idx, it = sh.items[idx];
        if (!it || it.sold) return;
        const can = r.gold >= it.price && !(it.kind === 'relic' && r.relics.includes(it.id));
        const conf = {
          title: (it.kind === 'card' ? '购买卡牌' : '购买遗物'),
          text: '价格 ' + it.price + ' 金币' + (can ? '' : r.gold < it.price ? '（金币不足）' : '（已拥有）'),
          ok: '购买', okEnabled: can, okColor: '#ffe14a', color: '#ffe14a',
          onOk() { buy(r, sh, idx, b); },
        };
        if (it.kind === 'card') conf.before = { id: it.id, upgraded: false }; else conf.relic = it.id;
        UI.openConfirm(conf);
      } else if (id === 'remove') {
        const cost = sh.removeCost;
        UI.openDeck(r.deck.slice(), {
          title: '删除一张牌', sub: '花费 ' + cost + ' 金币 · 每次光顾限一次', titleColor: '#ff7a9a', closeLabel: '取消',
          pick(i, card) {
            UI.openConfirm({
              title: '删除这张牌？', before: card, text: '花费 ' + cost + ' 金币，永久移出牌组。', ok: '删除', okColor: '#ff3b5c', color: '#ff3b5c',
              onOk() {
                if (G.Shop.remove(r, i)) {
                  const L = UI.L();
                  G.Audio.play('explode'); G.Audio.play('coin');
                  UI.pops.gold = UI.t;
                  UI.float(70, (L.safe ? L.safe.top : 0) + 70, '-' + cost, '#ff7a9a', 16);
                  const p = layout(L, r).slot(5);
                  UI.burst(p.x + p.w / 2, p.y + p.h / 2, '#ff3b5c', 28, { kind: 'shard', speed: [100, 340] });
                } else G.Audio.play('deny');
              },
            });
          },
        });
      }
    },
    onDisabled(b) {
      const r = run(), sh = shop();
      if (b.id === 'remove' && sh) UI.float(UI.L().W / 2, UI.L().H * 0.5, sh.removeUsed ? '本次已删除过' : '金币不足', '#ff7a9a', 15);
    },
  });
  function buy(r, sh, idx, b) {
    const it = sh.items[idx];
    if (!G.Shop.buy(r, sh, idx)) { G.Audio.play('deny'); return; }
    const L = UI.L();
    G.Audio.play('coin');
    UI.pops.gold = UI.t;
    UI.float(70, (L.safe ? L.safe.top : 0) + 70, '-' + it.price, '#ffe14a', 16);
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    if (it.kind === 'card') {
      UI.flyCard({ id: it.id, upgraded: false }, cx, cy - 11, b.w, b.h - 22);
      UI.burst(cx, cy, '#ffe14a', 22, { speed: [100, 320] });
      G.Audio.play('pick');
    } else {
      S.flash[it.id] = UI.t + 0.3;
      UI.burst(cx, cy, '#ffe14a', 26, { kind: 'shard', speed: [100, 300] });
      setTimeout(() => G.Audio.play('relic'), 100);
    }
  }
})();
