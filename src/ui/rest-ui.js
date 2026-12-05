// Rest site: heal (30% max hp) or upgrade one card (deck picker -> before/after comparison -> confirm).
(function () {
  const UI = G.UI, Col = G.Colors;
  const run = () => G.Flow && G.Flow.run;
  const S = { t: 0, result: null, hpShow: 0 };
  function pend() { const r = run(); return r && r.pending && r.pending.kind === 'rest' ? r.pending.payload : null; }

  UI.screen('rest', {
    run,
    enter() { S.t = 0; S.result = null; S.flare = 0; const r = run(); S.hpShow = r ? r.hp : 0; },
    update(dt) {
      S.t += dt;
      const r = run();
      if (r && S.hpShow !== r.hp) {
        const d = r.hp - S.hpShow;
        S.hpShow += Math.sign(d) * Math.min(Math.abs(d), Math.max(1, Math.abs(d)) * dt * 3 + dt * 20);
        if (Math.abs(r.hp - S.hpShow) < 0.5) S.hpShow = r.hp;
      }
      if (S.result) S.result.t += dt;
      if (S.flare > 0) S.flare = Math.max(0, S.flare - dt);
      // campfire embers (time-based)
      S.ember = (S.ember || 0) + dt * (18 + S.flare * 60);
      const L = UI.L();
      while (S.ember >= 1) { S.ember--; UI.burst(L.W / 2 + (Math.random() - 0.5) * (20 + S.flare * 40), S.fy || ((S.hb || 92) + 150), '#ffb04a', 1, { kind: 'ember', speed: [10, 40 + S.flare * 120], grav: -120, life: [0.5, 1], size: [3, 5] }); }
    },
    draw(g, L) {
      const r = run(), p = pend();
      UI.backdrop(g, L, '#6dff9a', UI.t);
      if (!r) return;
      const hb = S.hb = UI.header(g, L, r, { hp: S.hpShow });
      const sb = L.safe ? L.safe.bottom : 0;
      UI.title(g, L, '休息点', S.result ? '' : '篝火旁，选择一项', '#6dff9a', hb + 34);
      // options live in the thumb zone (lower half); the campfire sits centred in the space above them
      const optTop = L.H - sb - 64 - 16 - 2 * 84 - 10;
      const fx = L.W / 2, fy = S.fy = Math.round(Math.max(hb + 120, Math.min(optTop - 80, (hb + 60 + optTop) / 2)));
      const fl = 1 + S.flare * 0.9;
      g.save(); g.globalCompositeOperation = 'lighter';
      if (S.flare > 0) { g.globalAlpha = 0.5 * S.flare; g.drawImage(G.Canvas.glow('#ffcf4a'), fx - 160, fy - 150, 320, 300); }
      for (let i = 0; i < 3; i++) {
        const s = fl * (1 + 0.12 * Math.sin(UI.t * (7 + i * 3) + i));
        g.globalAlpha = 0.55 - i * 0.12;
        g.fillStyle = ['#ffcf4a', '#ff8a2a', '#ff3b5c'][i];
        g.beginPath(); g.save(); g.translate(fx, fy); g.scale(s * (1 + i * 0.35), s * (1 + i * 0.35)); UI.GLYPHS.flame(g, 22); g.restore();
      }
      g.globalAlpha = 0.45; g.drawImage(G.Canvas.glow('#ff8a2a'), fx - 90, fy - 70, 180, 160);
      g.restore();
      g.strokeStyle = '#a0603a'; g.lineWidth = 5; g.lineCap = 'round';
      g.beginPath(); g.moveTo(fx - 30, fy + 26); g.lineTo(fx + 30, fy + 14); g.moveTo(fx + 30, fy + 26); g.lineTo(fx - 30, fy + 14); g.stroke();

      const by = fy + 56;
      if (!S.result && p) {
        const heal = Math.min(p.heal || 0, r.maxHp - r.hp);
        const bw = L.W - 48, full = r.hp >= r.maxHp;
        const up = r.deck.filter(c => G.Cards.canUpgrade(c)).length;
        // full hp: heal is greyed out and forging becomes the highlighted choice
        UI.button(g, 'heal', 24, optTop, bw, 74, '休息', { primary: !full, color: '#6dff9a', size: 20, enabled: !full, sub: !full ? '回复 ' + heal + ' 点生命（' + r.hp + ' → ' + (r.hp + heal) + '）' : '生命已满，无需休息' });
        UI.button(g, 'upgrade', 24, optTop + 84, bw, 74, '锻造', { primary: full && up > 0, color: '#ffe14a', size: 20, enabled: up > 0, sub: up > 0 ? '永久升级一张牌（可升级 ' + up + ' 张）' : '没有可升级的牌' });
        UI.button(g, 'leave', (L.W - 160) / 2, L.H - sb - 60, 160, 48, '直接离开', { color: '#9aa3c8', size: 14 });
      } else if (S.result) {
        const k = UI.easeOutBack(Math.min(1, S.result.t / 0.4));
        if (S.result.kind === 'heal') {
          g.save(); g.translate(L.W / 2, by + 40); g.scale(k, k);
          UI.neonText(g, '+' + S.result.amount + ' 生命', 0, 0, 30, '#6dff9a');
          g.restore();
        } else {
          const cw = 132, ch = Math.round(cw * 1.4);
          const cy = by + ch / 2 + 6;
          g.save(); g.translate(L.W / 2, cy); g.scale(k, k);
          UI.drawCard(g, S.result.card, 0, 0, cw, ch, { glow: 0.6 + 0.2 * Math.sin(UI.t * 5) });
          g.restore();
          UI.text(g, '升级完成', L.W / 2, cy + ch / 2 + 20, 15, '#ffe14a', 'center', '900');
        }
        UI.button(g, 'continue', (L.W - 240) / 2, L.H - sb - 78, 240, 56, '继续', { primary: true, color: '#6dff9a', size: 17 });
      } else {
        UI.button(g, 'continue', (L.W - 240) / 2, L.H - sb - 78, 240, 56, '继续', { primary: true, color: '#6dff9a', size: 17 });
      }
    },
    onDisabled(b) {
      const L = UI.L();
      if (b.id === 'heal') UI.float(L.W / 2, b.y - 6, '生命已满', '#6dff9a', 16);
      else if (b.id === 'upgrade') UI.float(L.W / 2, b.y - 6, '没有可升级的牌', '#ffe14a', 16);
    },
    onButton(id) {
      const r = run();
      if (id === 'heal') {
        const res = G.Run.rest(r, 'heal');
        if (!res.ok) return;
        S.result = { kind: 'heal', amount: res.healed, t: 0 };
        S.flare = 1;
        G.Audio.play('heal');
        const L = UI.L();
        for (let i = 0; i < 4; i++) UI.burst(L.W * (0.25 + i * 0.17), L.H * 0.5, '#6dff9a', 10, { kind: 'ember', speed: [20, 80], grav: -160, life: [0.6, 1.2], size: [4, 8] });
      } else if (id === 'upgrade') {
        UI.openDeck(r.deck.slice(), {
          title: '选择要升级的牌', sub: '点一张牌查看升级效果', titleColor: '#ffe14a', closeLabel: '取消',
          filter: (c) => G.Cards.canUpgrade(c),
          pick(i, card) {
            UI.openConfirm({
              title: '升级 ' + ((UI.cardDef(card) || {}).name || ''), before: { id: card.id, upgraded: false }, after: { id: card.id, upgraded: true },
              ok: '升级', okColor: '#ffe14a', color: '#ffe14a',
              onOk() {
                const res = G.Run.rest(r, 'upgrade', i);
                if (!res.ok) { G.Audio.play('deny'); return; }
                S.result = { kind: 'upgrade', card: { id: card.id, upgraded: true }, t: 0 };
                G.Audio.play('upgrade');
                const L = UI.L();
                UI.burst(L.W / 2, L.H * 0.5, '#ffe14a', 40, { kind: 'shard', speed: [120, 420], life: [0.4, 0.9] });
                UI.burst(L.W / 2, L.H * 0.5, '#ffffff', 16, { speed: [200, 500], life: [0.1, 0.3] });
              },
            });
          },
        });
      } else if (id === 'leave') {
        if (pend()) G.Run.leaveNode(r);
        G.Audio.play('click'); G.Flow.route();
      } else if (id === 'continue') { G.Audio.play('click'); G.Flow.route(); }
    },
  });
})();
