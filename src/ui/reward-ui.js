// Reward (pick 1 of N cards or skip; gold / relic already granted) and chest (gold + relic, granted on entry).
(function () {
  const UI = G.UI, Col = G.Colors;
  const run = () => G.Flow && G.Flow.run;

  // ---------------- reward ----------------
  // polish-1: the payload is cached on enter so the screen does not collapse the moment takeCard clears run.pending
  // (the other cards sink + dim, the taken card flies into the deck, then we route). Boss rewards run in two phases:
  // pick 1 of 3 boss relics (or 跳过) first, then the card pick.
  const S = { sel: -1, t: 0, done: 0, gold0: 0, goldT: 0, fresh: false, p: null, rsel: -1, relicSkipped: false, phaseT: 0 };
  function livePayload() { const r = run(); return r && r.pending && r.pending.kind === 'reward' ? r.pending.payload : null; }
  function payload() { return livePayload() || (S.done > 0 ? S.p : null); }
  function relicPhase(r, p) {
    const rc = Array.isArray(p.relicChoices) && p.relicChoices.length ? p.relicChoices : null;
    if (!rc || S.relicSkipped) return null;
    if (p.relicTaken || rc.some(id => r.relics.includes(id))) return null;
    return rc;
  }
  function layout(L, n, extraTop, hb) {
    const st = L.safe ? L.safe.top : 0, sb = L.safe ? L.safe.bottom : 0;
    const top0 = (hb || st + 62) + 70 + extraTop, bot = L.H - sb - 86;
    const avail = bot - top0;
    const DESC = 96;  // room for the full card text under each card
    const cw = Math.max(84, Math.min(118, Math.floor((L.W - 20 - (n - 1) * 8) / Math.max(1, n)), Math.floor((avail - DESC - 20) / 1.4)));
    const ch = Math.round(cw * 1.4), gap = (L.W - n * cw) / (n + 1);
    const top = top0 + 20 + Math.max(0, Math.floor((avail - ch - DESC - 20) * 0.55));
    return { cw, ch, gap, cx: (i) => gap + i * (cw + gap) + cw / 2, cy: top + ch / 2, sb, bottom: top + ch };
  }
  const screenDef = () => G.Screens.get('reward').def;
  UI.screen('reward', {
    run,
    enter(ctx) {
      const r = run(), p = livePayload();
      S.sel = -1; S.t = 0; S.done = 0; S.fresh = !!(ctx && ctx.fresh); S.relicSkipOk = false;
      S.p = p; S.rsel = -1; S.relicSkipped = false; S.phaseT = 0; S.taken = -1;
      S.gold0 = r && p && S.fresh ? r.gold - (p.gold || 0) : (r ? r.gold : 0);
      S.goldT = 0; S.goldStep = 0;
      if (G.Meta && r && !r.daily) { try { G.Meta.recordRun(r); } catch (e) { /* codex only */ } }  // the offered cards count as seen
      if (p && p.relic && S.fresh) setTimeout(() => G.Audio.play('relic'), 350);
    },
    update(dt) {
      S.t += dt; S.phaseT += dt;
      const r = run(), p = payload();
      // gold counts up in 50 ms steps with a rising tick
      if (r && p && p.gold && S.gold0 < r.gold && S.t > 0.3) {
        S.goldT += dt;
        while (S.goldT > 0.05 && S.gold0 < r.gold) {
          S.goldT -= 0.05;
          const step = Math.max(1, Math.ceil(p.gold / 14));
          S.gold0 = Math.min(r.gold, S.gold0 + step);
          UI.pops.gold = UI.t;
          G.Audio.play('tick', { step: S.goldStep++ });
          if (S.gold0 >= r.gold) G.Audio.play('coin');
        }
      }
      if (S.done > 0) { S.done -= dt; if (S.done <= 0) G.Flow.route(); }
    },
    draw(g, L) {
      const r = run(), p = payload();
      UI.backdrop(g, L, '#ffe14a', UI.t);
      if (!r) return;
      const taking = S.done > 0;
      const hb = UI.header(g, L, r, { gold: Math.min(S.gold0, r.gold), deckCount: taking && S.done > 0.15 && S.taken >= 0 ? r.deck.length - 1 : undefined });
      if (!p) { UI.button(g, 'back', (L.W - 220) / 2, L.H * 0.5, 220, 54, '继续', { primary: true }); return; }
      const fromCombat = p.gold > 0 || p.relic || p.boss;
      const title = p.boss ? '首领击破！' : fromCombat ? '战斗胜利' : '选择一张卡牌';
      const k = UI.easeOutBack(Math.min(1, S.t / 0.4));
      g.save(); g.translate(L.W / 2, hb + 28); g.scale(k, k);
      UI.neonText(g, title, 0, 0, 26, p.boss ? '#ff33aa' : '#ffe14a');
      g.restore();
      let ly = hb + 58, extra = 0;
      if (p.gold) {
        const shown = Math.max(0, Math.min(p.gold, p.gold - (r.gold - Math.min(S.gold0, r.gold))));
        UI.text(g, '+' + (taking ? p.gold : shown) + ' 金币', L.W / 2, ly, 16, '#ffe14a', 'center', '900');
        ly += 24;
        // endless-1: no boss relic left -> gold instead
        if (p.relicGold) { UI.text(g, '首领遗物已全部拿到，改为 ' + p.relicGold + ' 金币', L.W / 2, ly - 4, 12, 'rgba(255,225,74,0.8)', 'center', '700'); ly += 18; }
      }
      const sb = L.safe ? L.safe.bottom : 0, by = L.H - sb - 74, bw = (L.W - 48) / 2;
      const rc = relicPhase(r, p);
      if (rc) { drawRelicPhase(g, L, r, p, rc, ly, by, bw); return; }
      const taken = p.relicTaken || (Array.isArray(p.relicChoices) && p.relicChoices.find(id => r.relics.includes(id)));
      if (taken) {
        const d = (G.Data.relics && G.Data.relics[taken]) || { name: taken };
        UI.relicIcon(g, taken, L.W / 2 - 70, ly + 4, 22, {});
        UI.text(g, '首领遗物：' + (d.name || taken), L.W / 2 - 54, ly + 4, 13, '#ffe14a', 'left', '900');
        ly += 26; extra = 4;
      } else if (p.relic) {
        const d = (G.Data.relics && G.Data.relics[p.relic]) || { name: p.relic, text: '' };
        const rk = Math.min(1, Math.max(0, (S.t - 0.3) / 0.35));
        g.save(); g.globalAlpha = rk;
        g.font = G.font(12, '600');
        const lines = UI.wrap(g, d.text || '', L.W - 120, 2);
        const ph = 26 + lines.length * 16 + 12;
        UI.panel(g, 20, ly - 4, L.W - 40, Math.max(56, ph), Col.rgba(UI.RARITY_COLOR[d.rarity] || '#ffcc33', 0.85));
        UI.relicIcon(g, p.relic, 52, ly + 24, 40, { flash: Math.max(0, 1 - (S.t - 0.3) / 0.8), scale: UI.easeOutBack(rk) });
        UI.text(g, '获得遗物：' + (d.name || p.relic), 82, ly + 12, 14, '#ffffff', 'left', '900');
        lines.forEach((ln, i) => UI.text(g, ln, 82, ly + 32 + i * 16, 12, 'rgba(220,228,255,0.9)', 'left', '600'));
        g.restore();
        UI.button(g, 'relicinfo', 20, ly - 4, L.W - 40, Math.max(56, ph), '', { hidden: true, data: { relic: p.relic } });
        extra = Math.max(56, ph) + 8;
      }
      const choices = p.cardChoices || [];
      const lay = layout(L, Math.max(1, choices.length), (p.gold ? 6 : -24) + extra, hb);
      S.lay = lay;
      const pt = p.relicChoices ? S.phaseT : S.t;  // cards deal in again after the relic phase
      if (choices.length && !taking) UI.text(g, '选一张加入牌组 · 再点一次直接拿取', L.W / 2, lay.cy - lay.ch / 2 - 22, 12, 'rgba(200,210,255,0.75)');
      const sinkK = taking ? Math.min(1, (0.65 - S.done) / 0.45) : 0;
      choices.forEach((id, i) => {
        const card = { id, upgraded: !!(p.upgraded && p.upgraded[i]) };
        const def = UI.cardDef(card) || {};
        const kk = Math.min(1, Math.max(0, (pt - 0.15 - i * 0.09) / 0.32)), e = UI.easeOutBack(kk);
        const sel = S.sel === i;
        if (taking && S.taken === i) return;  // it is flying into the deck
        const x = lay.cx(i), y = lay.cy - (sel ? 10 : 0) + (1 - e) * 90 + sinkK * sinkK * 70;
        const a = kk * (1 - sinkK * 0.85);
        // upgraded reward card (act 2+): the changed numbers are gold on the card and spelled out under it
        const hl = card.upgraded && UI.upgradeHl ? UI.upgradeHl(card) : null;
        UI.drawCard(g, card, x, y, lay.cw, lay.ch, { alpha: a, scale: sel ? 1.06 : 1, glow: sel ? 0.55 + 0.2 * Math.sin(UI.t * 5) : 0, dim: taking, hl, pulse: !!hl });
        // full text under the card (rarity first), no truncation
        const rcol = UI.RARITY_COLOR[def.rarity];
        const tw = lay.cw - 2;
        g.save(); g.globalAlpha = a;
        let ty = lay.cy + lay.ch / 2 + 14 + sinkK * sinkK * 70;
        if (rcol && def.rarity !== 'common') { UI.text(g, UI.RARITY_NAME[def.rarity], x, ty, 11, rcol, 'center', '900'); ty += 15; }
        let room = 86;
        const upd = card.upgraded ? UI.upgradeDiff(card) : [];
        if (upd.length) {
          g.font = G.font(10.5, '800');
          let ul = [];
          for (const d of upd) ul = ul.concat(UI.wrap(g, '▲ ' + d, tw, 2));
          ul = ul.slice(0, 3);
          ul.forEach((ln, j) => UI.text(g, ln, x, ty + j * 13, 10.5, '#ffe14a', 'center', '800'));
          ty += ul.length * 13 + 3; room -= ul.length * 13 + 3;
        }
        let fs = 11, lines;
        for (; fs >= 9.5; fs -= 0.5) { g.font = G.font(fs, '600'); lines = UI.wrap(g, def.text || '', tw, 99); if (lines.length * (fs + 3) <= room - 2) break; }
        lines = lines.slice(0, Math.max(1, Math.floor(room / (fs + 3))));
        lines.forEach((ln, j) => UI.text(g, ln, x, ty + j * (fs + 3), fs, sel ? '#ffffff' : 'rgba(215,222,250,0.88)', 'center', '600'));
        g.restore();
        if (!taking) UI.button(g, 'card:' + i, x - lay.cw / 2, y - lay.ch / 2, lay.cw, lay.ch, id, { hidden: true, data: { card, i } });
      });
      if (taking) return;
      if (choices.length) {
        UI.button(g, 'skip', 16, by, bw, 56, '跳过', { color: '#9aa3c8', size: 16 });
        UI.button(g, 'take', 32 + bw, by, bw, 56, S.sel >= 0 ? '拿取' : '选一张', { primary: S.sel >= 0, color: '#ffe14a', size: 17, enabled: S.sel >= 0 });
      } else {
        UI.button(g, 'skip', (L.W - 240) / 2, by, 240, 56, '继续', { primary: true, color: '#ffe14a', size: 17 });
      }
    },
    onButton(id, b) {
      const r = run(), p = livePayload();
      if (S.done > 0) return;
      if (!p) { G.Flow.route(); return; }
      if (id.startsWith('relicrow:')) { S.rsel = b.data.i; G.Audio.play('select'); return; }
      if (id === 'relictake') {
        const rc = relicPhase(r, p); if (!rc || S.rsel < 0) return;
        const rid = rc[S.rsel];
        const res = G.Run.takeRelic ? G.Run.takeRelic(r, rid) : { ok: false };
        if (res && res.ok !== false) {
          G.Audio.play('relic');
          const rb = S.relicRows && S.relicRows[S.rsel];
          if (rb) {
            UI.burst(rb.x + 34, rb.y + rb.h / 2, '#ffe14a', 34, { kind: 'shard', speed: [120, 380] });
            UI.burst(rb.x + 34, rb.y + rb.h / 2, '#ffffff', 12, { speed: [200, 480], life: [0.1, 0.3] });
          }
          UI.pops.relic = UI.t;
          S.phaseT = 0; S.sel = -1;
        } else G.Audio.play('deny');
        return;
      }
      if (id === 'relicskip') {
        UI.openConfirm({ title: '跳过首领遗物？', text: '三件遗物都会被放弃，直接进入选牌。', ok: '跳过', okColor: '#ff3b5c', color: '#ff3b5c',
          onOk() { S.relicSkipped = true; S.relicSkipOk = true; S.phaseT = 0; G.Audio.play('click'); } });
        return;
      }
      if (id === 'relicinfo') { UI.openRelics([b.data.relic]); return; }
      if (id.startsWith('card:')) {
        if (S.sel === b.data.i) return take(r, p);
        S.sel = b.data.i; G.Audio.play('select');
      } else if (id === 'take') take(r, p);
      else if (id === 'skip') {
        G.Run.takeCard(r, null);
        G.Audio.play('click');
        G.Flow.route();
      } else if (id === 'back') G.Flow.route();
    },
    onTap() { if (S.sel >= 0) { S.sel = -1; G.Audio.play('click'); } },
  });
  // boss relic phase: one row per relic (icon, name, full effect), pick + 拿取, or an explicit 跳过
  function drawRelicPhase(g, L, r, p, rc, ly, by, bw) {
    UI.text(g, '选择一件首领遗物', L.W / 2, ly + 4, 15, '#ffd0ec', 'center', '900');
    const rowH = 96, gapY = 10, n = rc.length;
    const total = n * rowH + (n - 1) * gapY;
    const top = Math.max(ly + 22, Math.min(by - 16 - total, ly + 22 + (by - 16 - total - ly - 22) * 0.5));
    S.relicRows = [];
    rc.forEach((id, i) => {
      const d = (G.Data.relics && G.Data.relics[id]) || { name: id, text: '' };
      const y = top + i * (rowH + gapY), x = 16, w = L.W - 32;
      const k = UI.easeOutBack(Math.min(1, Math.max(0, (S.t - 0.25 - i * 0.08) / 0.3)));
      const on = S.rsel === i;
      g.save(); g.globalAlpha = Math.min(1, Math.max(0, k));
      g.translate((1 - k) * 60, 0);
      UI.panel(g, x, y, w, rowH, on ? '#ffe14a' : Col.rgba(UI.RARITY_COLOR[d.rarity] || '#ff33aa', 0.8), on ? 1 : 0.85);
      if (on) { g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.25 + 0.12 * Math.sin(UI.t * 5); g.drawImage(G.Canvas.glow('#ffe14a'), x - 10, y + rowH / 2 - 50, 100, 100); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; }
      UI.relicIcon(g, id, x + 38, y + rowH / 2, 44, { flash: on ? 0.35 + 0.25 * Math.sin(UI.t * 5) : 0 });
      UI.text(g, d.name || id, x + 72, y + 20, 16, on ? '#ffe14a' : '#ffffff', 'left', '900');
      let fs = 13, lines;
      for (; fs >= 11; fs -= 0.5) { g.font = G.font(fs, '600'); lines = UI.wrap(g, d.text || '', w - 84, 9); if (lines.length <= 3) break; }
      lines.slice(0, 3).forEach((ln, j) => UI.text(g, ln, x + 72, y + 42 + j * (fs + 4), fs, 'rgba(225,230,255,0.92)', 'left', '600'));
      g.restore();
      S.relicRows.push({ x, y, w, h: rowH });
      UI.button(g, 'relicrow:' + i, x, y, w, rowH, d.name || id, { hidden: true, data: { relic: id, i } });
    });
    UI.button(g, 'relicskip', 16, by, bw, 56, '跳过', { color: '#9aa3c8', size: 16 });
    UI.button(g, 'relictake', 32 + bw, by, bw, 56, S.rsel >= 0 ? '拿取遗物' : '选一件', { primary: S.rsel >= 0, color: '#ffe14a', size: 17, enabled: S.rsel >= 0 });
  }
  function take(r, p) {
    if (S.sel < 0) return;
    const i = S.sel, id = p.cardChoices[i];
    const card = { id, upgraded: !!(p.upgraded && p.upgraded[i]) };
    const L = UI.L();
    const lay = S.lay || layout(L, p.cardChoices.length, 0);
    S.p = p;  // keep drawing it after takeCard clears run.pending
    const res = G.Run.takeCard(r, id);
    if (!res.ok) return;
    if (G.Meta && !r.daily) G.Meta.recordSeen([id]);  // daily-ui: a daily run never touches the codex
    G.Audio.play('pick');
    const x = lay.cx(i), y = lay.cy - 10;
    UI.flyCard(card, x, y, lay.cw, lay.ch);
    UI.burst(x, y, Col.school[(UI.cardDef(card) || {}).school] || '#ffe14a', 26, { speed: [100, 360] });
    S.taken = i; S.done = 0.65;
  }

  // ---------------- chest ----------------
  const C = { t: 0, opened: false, data: null };
  function chestPayload() { const r = run(); return r && r.pending && r.pending.kind === 'chest' ? r.pending.payload : null; }
  UI.screen('chest', {
    run,
    enter() { C.t = 0; C.opened = false; C.data = chestPayload(); C.gold0 = null; },
    update(dt) {
      C.t += dt;
      const r = run();
      if (!C.opened && C.t > 0.55) {
        C.opened = true;
        const L = UI.L(), cy = L.H * 0.42;
        G.Audio.play('open');
        UI.burst(L.W / 2, cy, '#ffcc33', 30, { speed: [120, 420], kind: 'shard', life: [0.4, 0.9], grav: 200 });
        UI.burst(L.W / 2, cy, '#ffffff', 14, { speed: [200, 500], life: [0.1, 0.3] });
        if (C.data && C.data.gold) { UI.pops.gold = UI.t; setTimeout(() => G.Audio.play('coin'), 120); }  // the +gold line below is the only gold text (was shown twice)
        if (C.data && C.data.relic) setTimeout(() => G.Audio.play('relic'), 300);
      }
    },
    draw(g, L) {
      const r = run(), d = C.data || chestPayload();
      UI.backdrop(g, L, '#ffcc33', UI.t);
      if (!r) return;
      const hb = UI.header(g, L, r, C.opened || !d ? {} : { gold: r.gold - (d.gold || 0), hideRelic: d.relic });  // loot appears in the header only once the chest opens
      const sb = L.safe ? L.safe.bottom : 0;
      UI.title(g, L, '宝箱', '', '#ffcc33', hb + 30);
      const cx = L.W / 2, cy = L.H * 0.42;
      // light rays when open
      const ok = C.opened ? Math.min(1, (C.t - 0.55) / 0.4) : 0;
      if (ok > 0) {
        g.save(); g.translate(cx, cy); g.globalCompositeOperation = 'lighter';
        for (let i = 0; i < 10; i++) {
          g.rotate(Math.PI / 5 + UI.t * 0.05);
          g.globalAlpha = 0.12 * ok;
          g.fillStyle = '#ffcc33';
          g.beginPath(); g.moveTo(0, 0); g.lineTo(-14, -180 * ok); g.lineTo(14, -180 * ok); g.closePath(); g.fill();
        }
        g.globalAlpha = 0.5 * ok; g.drawImage(G.Canvas.glow('#ffcc33'), -90, -90, 180, 180);
        g.restore();
      }
      // chest body (shakes before opening)
      const shake = !C.opened ? Math.sin(C.t * 60) * 3 * (C.t / 0.55) : 0;
      g.save(); g.translate(cx + shake, cy);
      g.strokeStyle = '#ffcc33'; g.lineWidth = 3; g.shadowColor = '#ffcc33'; g.shadowBlur = 14;
      g.fillStyle = 'rgba(40,24,6,0.95)';
      g.beginPath(); g.rect(-52, -6, 104, 56); g.fill(); g.stroke();
      g.save(); g.translate(-52, -6); g.rotate(-ok * 0.9);
      g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(52, -44, 104, 0); g.closePath(); g.fill(); g.stroke();
      g.restore();
      g.shadowBlur = 0; g.fillStyle = '#ffcc33'; g.fillRect(-7, 4, 14, 16);
      g.restore();
      // contents
      if (C.opened && d) {
        let y = cy + 90;
        if (d.gold) { UI.text(g, '+' + d.gold + ' 金币', cx, y, 18, '#ffe14a', 'center', '900'); y += 34; }
        if (d.relic) {
          const rd = (G.Data.relics && G.Data.relics[d.relic]) || { name: d.relic, text: '' };
          const k = UI.easeOutBack(Math.min(1, Math.max(0, (C.t - 0.8) / 0.4)));
          g.font = G.font(12, '600');
          const lines = UI.wrap(g, rd.text || '', L.W - 120, 3);
          const ph = Math.max(60, 30 + lines.length * 16 + 10);
          g.save(); g.globalAlpha = Math.min(1, k);
          UI.panel(g, 20, y - 8, L.W - 40, ph, Col.rgba(UI.RARITY_COLOR[rd.rarity] || '#ffcc33', 0.85));
          UI.relicIcon(g, d.relic, 52, y + ph / 2 - 8, 40, { scale: k, flash: Math.max(0, 1 - (C.t - 0.8) / 0.8) });
          UI.text(g, rd.name || d.relic, 82, y + 8, 15, '#ffffff', 'left', '900');
          lines.forEach((ln, i) => UI.text(g, ln, 82, y + 28 + i * 16, 12, 'rgba(220,228,255,0.9)', 'left', '600'));
          g.restore();
          UI.button(g, 'relicinfo', 20, y - 8, L.W - 40, ph, '', { hidden: true, data: { relic: d.relic } });
        } else if (C.opened) UI.text(g, '（没有剩余的遗物）', cx, y, 12, 'rgba(200,210,255,0.6)');
      }
      UI.button(g, 'leave', (L.W - 240) / 2, L.H - sb - 78, 240, 56, '继续', { primary: C.opened, color: '#ffcc33', size: 17, enabled: C.opened });
    },
    onButton(id) {
      const r = run();
      if (id === 'leave') { if (r && r.pending && r.pending.kind === 'chest') G.Run.leaveNode(r); G.Audio.play('click'); G.Flow.route(); }
      else if (id === 'relicinfo' && C.data && C.data.relic) UI.openRelics([C.data.relic]);
    },
    onTap() { if (!C.opened) C.t = Math.max(C.t, 0.55); },
  });
})();
