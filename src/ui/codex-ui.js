// Codex (图鉴): every card grouped by school in a scrollable grid, with the cross-run progress from G.Meta.
//  - unlocked + seen: normal card      - unlocked, never seen in a run: dimmed + "新" tag
//  - locked: silhouette + "?" (no content shown)
//  - just unlocked (G.Meta.newUnlocks at enter): pulsing glow; the screen scrolls to the first one; opening the codex
//    clears the menu's red dot (G.Meta.markViewed)
// Tap an unlocked card -> card detail with the upgrade comparison (UI.openCard {compare:true}).
(function () {
  const UI = G.UI, Col = G.Colors;
  const SCHOOLS = ['lightning', 'fire', 'frost', 'mech', 'gravity', 'laser', 'time', 'neutral']; // time1: + time (E27)
  const RANK = { starter: 0, common: 1, uncommon: 2, rare: 3, boss: 4, special: 5 };
  const COLS = 4, CW = 78, CH = Math.round(CW * 1.4), GY = 12, SEC_H = 40, RH = 96;
  const now = () => performance.now() / 1000;
  const S = { t: 0, scroll: 0, target: null, vel: 0, drag: null, maxScroll: 0, fresh: {}, from: 'menu', sections: [], lockT: {} };

  function groups() {
    const cards = (G.Data && G.Data.cards) || {};
    const by = {};
    Object.keys(cards).forEach((id, i) => {
      const d = cards[id];
      const s = SCHOOLS.indexOf(d.school) >= 0 ? d.school : 'neutral';
      (by[s] = by[s] || []).push({ id, d, i });
    });
    return SCHOOLS.filter((s) => by[s] && by[s].length).map((s) => ({
      school: s,
      cards: by[s].sort((a, b) => ((RANK[a.d.rarity] || 0) - (RANK[b.d.rarity] || 0)) || ((a.d.cost || 0) - (b.d.cost || 0)) || (a.i - b.i)).map((x) => x.id),
    }));
  }
  function area(L) {
    const st = L.safe ? L.safe.top : 0, sb = L.safe ? L.safe.bottom : 0;
    return { st, sb, y0: st + 132, bot: L.H - sb - 72 };
  }
  // content layout (y relative to the top of the scroll content)
  function layout() {
    const gx = (390 - COLS * CW) / (COLS + 1);
    let y = 6;
    const secs = [];
    for (const gr of groups()) {
      const sec = { school: gr.school, y, cells: [] };
      y += SEC_H;
      gr.cards.forEach((id, i) => {
        const col = i % COLS, row = Math.floor(i / COLS);
        sec.cells.push({ id, x: gx + col * (CW + gx), y: y + row * (CH + GY) });
      });
      y += Math.ceil(gr.cards.length / COLS) * (CH + GY) + 10;
      secs.push(sec);
    }
    // boss relics (some unlock with the batches too)
    const rel = (G.Data && G.Data.relics) || {};
    const bossIds = Object.keys(rel).filter((id) => rel[id].rarity === 'boss');
    if (bossIds.length) {
      const sec = { school: 'relic', y, cells: [] };
      y += SEC_H;
      bossIds.forEach((id, i) => { const col = i % COLS, row = Math.floor(i / COLS); sec.cells.push({ id, relic: true, x: gx + col * (CW + gx), y: y + row * (RH + GY) }); });
      y += Math.ceil(bossIds.length / COLS) * (RH + GY) + 10;
      secs.push(sec);
    }
    return { secs, h: y + 10, gx };
  }
  function state(id, relic) {
    const M = G.Meta;
    if (!M) return 'seen';
    if (relic) return M.isRelicUnlocked(id) ? 'seen' : 'locked';
    if (!M.isUnlocked(id)) return 'locked';
    return M.isSeen(id) ? 'seen' : 'unseen';
  }

  function hintOf(id) { const r = G.Meta && (G.Meta.hintRule ? G.Meta.hintRule(id) : G.Meta.ruleOf(id)); return r ? r.short || [r.hint] : ['未解锁']; }
  function drawLocked(g, x, y, w, h, school, t, shake, id) {
    const c = Col.school[school] || '#8890b0';
    g.save();
    if (shake > 0) g.translate(Math.sin(t * 60) * 4 * shake, 0);
    UI.rr(g, x, y, w, h, 7);
    const gr = g.createLinearGradient(0, y, 0, y + h);
    gr.addColorStop(0, 'rgba(22,20,44,0.96)'); gr.addColorStop(1, 'rgba(6,6,16,0.98)');
    g.fillStyle = gr; g.fill();
    g.strokeStyle = Col.rgba(c, 0.32); g.lineWidth = 1.4; g.setLineDash([5, 4]); g.stroke(); g.setLineDash([]);
    // faint diagonal hatching = "sealed"
    g.save(); UI.rr(g, x, y, w, h, 7); g.clip();
    g.strokeStyle = Col.rgba(c, 0.07); g.lineWidth = 6;
    for (let k = -h; k < w; k += 16) { g.beginPath(); g.moveTo(x + k, y + h); g.lineTo(x + k + h, y); g.stroke(); }
    g.restore();
    const pulse = 0.55 + 0.15 * Math.sin(t * 2 + x * 0.05 + y * 0.03);
    g.globalAlpha = pulse;
    const hint = hintOf(id);
    UI.neonText(g, '?', x + w / 2, y + h / 2 - 6 - (hint.length > 1 ? 10 : 0), h > 100 ? 38 : 30, c);
    g.globalAlpha = 0.9;
    hint.forEach((ln, i) => UI.text(g, ln, x + w / 2, y + h - 14 - (hint.length - 1 - i) * 13, 10, i === 0 ? '#e8d8ff' : 'rgba(200,196,235,0.85)', 'center', '800'));
    g.restore();
  }
  function drawRelic(g, id, x, y, w, h, glow) {
    const d = (G.Data.relics && G.Data.relics[id]) || { name: id }, c = '#ff3b8a';
    if (glow) { g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = glow; g.drawImage(G.Canvas.glow(c), x - w * 0.5, y - h * 0.4, w * 2, h * 1.8); g.restore(); }
    UI.rr(g, x, y, w, h, 8);
    const gr = g.createLinearGradient(0, y, 0, y + h); gr.addColorStop(0, '#2e0c28'); gr.addColorStop(1, '#0c0618');
    g.fillStyle = gr; g.fill(); g.strokeStyle = Col.rgba(c, 0.8); g.lineWidth = 1.5; g.stroke();
    UI.relicIcon(g, id, x + w / 2, y + 38, 44);
    g.font = G.font(11, '900');
    let name = d.name || id; while (g.measureText(name).width > w - 8 && name.length > 2) name = name.slice(0, -1);
    UI.text(g, name, x + w / 2, y + h - 16, 11, '#ffffff', 'center', '900');
  }
  function newTag(g, x, y, big) {
    const w = big ? 30 : 24, h = big ? 18 : 15;
    g.save();
    g.translate(x, y); g.rotate(0.12);
    UI.rr(g, -w / 2, -h / 2, w, h, 5);
    g.fillStyle = '#ff2a7a'; g.shadowColor = '#ff2a7a'; g.shadowBlur = big ? 10 : 4; g.fill(); g.shadowBlur = 0;
    g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 1; g.stroke();
    UI.text(g, '新', 0, 0.5, big ? 12 : 10, '#ffffff', 'center', '900');
    g.restore();
  }

  UI.screen('codex', {
    noSwipeTap: true,
    enter(ctx) {
      S.t = 0; S.vel = 0; S.drag = null; S.lockT = {}; S.from = (ctx && ctx.from) || 'menu';
      S.fresh = {};
      const M = G.Meta;
      const fresh = M ? M.newUnlocks() : [];
      for (const id of fresh) S.fresh[id] = true;
      if (M) M.markViewed();   // the menu's red dot is cleared once the codex was opened
      const lay = layout(), L = UI.L(), A = area(L);
      S.maxScroll = Math.max(0, lay.h - (A.bot - A.y0));
      S.scroll = ctx && ctx.scroll != null ? Math.max(0, Math.min(S.maxScroll, ctx.scroll)) : 0;
      S.target = null;
      // scroll to the first fresh unlock (centered)
      if (fresh.length && !(ctx && ctx.scroll != null)) {
        let first = null;
        for (const sec of lay.secs) for (const c of sec.cells) if (S.fresh[c.id] && (!first || c.y < first.y)) first = c;
        if (first) S.target = Math.max(0, Math.min(S.maxScroll, first.y + CH / 2 - (A.bot - A.y0) / 2));
        G.Audio.play('relic');
      }
    },
    update(dt) {
      S.t += dt;
      if (S.target != null && !S.drag) {
        const d = S.target - S.scroll;
        S.scroll += d * Math.min(1, dt * 6);
        if (Math.abs(d) < 0.5) { S.scroll = S.target; S.target = null; }
      } else if (!S.drag && Math.abs(S.vel) > 1) {
        S.scroll += S.vel * dt; S.vel *= Math.pow(0.04, dt);
        if (S.scroll < 0 || S.scroll > S.maxScroll) { S.scroll = Math.max(0, Math.min(S.maxScroll, S.scroll)); S.vel = 0; }
      }
      for (const k in S.lockT) { S.lockT[k] -= dt; if (S.lockT[k] <= 0) delete S.lockT[k]; }
      // sparkles on fresh unlocks that are on screen
      if (S.t > 0.4 && Math.random() < dt * 6) {
        const ids = Object.keys(S.fresh);
        const c = ids.length && S.cellPos && S.cellPos[ids[(Math.random() * ids.length) | 0]];
        if (c) UI.burst(c.x + Math.random() * CW, c.y + Math.random() * CH, Col.school[(UI.cardDef({ id: c.id }) || {}).school] || '#ffe14a', 3, { speed: [20, 90], life: [0.3, 0.7] });
      }
    },
    draw(g, L) {
      const t = S.t;
      UI.backdrop(g, L, '#b37bff', UI.t);
      const A = area(L), M = G.Meta;
      const lay = layout();
      S.maxScroll = Math.max(0, lay.h - (A.bot - A.y0));
      // ---- grid (clipped) ----
      const ek = UI.easeOutBack(Math.min(1, t / 0.4));
      g.save();
      g.beginPath(); g.rect(0, A.y0, L.W, A.bot - A.y0); g.clip();
      g.translate(0, (1 - ek) * 40);
      const top = A.y0 - S.scroll;
      S.cellPos = {};
      for (const sec of lay.secs) {
        const color = sec.school === 'relic' ? '#ff3b8a' : Col.school[sec.school] || '#d8deff';
        const sy = top + sec.y;
        if (sy + SEC_H > A.y0 - 4 && sy < A.bot) {
          let n = 0, un = 0;
          for (const c of sec.cells) { const s = state(c.id, c.relic); if (s === 'seen') n++; if (s !== 'locked') un++; }
          UI.text(g, sec.school === 'relic' ? '首领遗物' : UI.SCHOOL_NAME[sec.school] || sec.school, 18, sy + 18, 17, color, 'left', '900');
          UI.text(g, sec.school === 'relic' ? '已解锁 ' + un + ' / ' + sec.cells.length : '收集 ' + n + ' / ' + sec.cells.length + (un < sec.cells.length ? ' · 未解锁 ' + (sec.cells.length - un) : ''), L.W - 18, sy + 19, 12, 'rgba(210,218,255,0.8)', 'right', '700');
          const gr = g.createLinearGradient(18, 0, L.W - 18, 0);
          gr.addColorStop(0, Col.rgba(color, 0.7)); gr.addColorStop(1, Col.rgba(color, 0));
          g.fillStyle = gr; g.fillRect(18, sy + 32, L.W - 36, 1.5);
        }
        for (const c of sec.cells) {
          const x = c.x, y = top + c.y;
          if (y + CH < A.y0 - 6 || y > A.bot + 6) continue;
          const st = state(c.id, c.relic), fresh = !!S.fresh[c.id], ch = c.relic ? RH : CH;
          if (y + ch < A.y0 - 6) continue;
          if (!c.relic) S.cellPos[c.id] = { id: c.id, x, y };
          if (st === 'locked') drawLocked(g, x, y, CW, ch, c.relic ? 'relic' : sec.school, t, S.lockT[c.id] ? S.lockT[c.id] / 0.35 : 0, c.id);
          else if (c.relic) {
            drawRelic(g, c.id, x, y, CW, ch, fresh ? 0.45 + 0.25 * Math.sin(t * 5 + x * 0.04) : 0);
            if (fresh) newTag(g, x + CW - 6, y - 3, true);
          } else {
            const glow = fresh ? 0.45 + 0.25 * Math.sin(t * 5 + x * 0.04) : 0;
            UI.drawCard(g, { id: c.id, upgraded: false }, x + CW / 2, y + CH / 2, CW, CH, st === 'unseen' && !fresh ? { dim: true, alpha: 0.72 } : { glow });
            if (fresh) newTag(g, x + CW - 6, y - 3, true);  // playtest-3 N1: only fresh unlocks get the tag; unseen cards are just dimmed
          }
          // hit target, clamped to the visible scroll area
          const hy0 = Math.max(A.y0, y), hy1 = Math.min(A.bot, y + ch);
          if (hy1 - hy0 > 12) UI.button(g, 'cx:' + c.id, x, hy0, CW, hy1 - hy0, c.id, { hidden: true, data: st === 'locked' ? { locked: c.id } : c.relic ? { codexRelic: c.id } : { codexCard: c.id } });
        }
      }
      g.restore();
      // edge fades so cards slide under the header / footer
      const fadeTop = g.createLinearGradient(0, A.y0, 0, A.y0 + 14);
      fadeTop.addColorStop(0, 'rgba(5,5,15,0.9)'); fadeTop.addColorStop(1, 'rgba(5,5,15,0)');
      g.fillStyle = fadeTop; g.fillRect(0, A.y0, L.W, 14);
      const fadeBot = g.createLinearGradient(0, A.bot - 18, 0, A.bot);
      fadeBot.addColorStop(0, 'rgba(5,5,15,0)'); fadeBot.addColorStop(1, 'rgba(5,5,15,0.9)');
      g.fillStyle = fadeBot; g.fillRect(0, A.bot - 18, L.W, 18);
      // scrollbar
      if (S.maxScroll > 0) {
        const vh = A.bot - A.y0, th = Math.max(30, vh * vh / lay.h), k = S.scroll / S.maxScroll;
        g.fillStyle = 'rgba(179,123,255,0.45)'; g.fillRect(L.W - 5, A.y0 + k * (vh - th), 3, th);
      }
      // ---- header: title + progress ----
      const hy = A.st;
      const hg = g.createLinearGradient(0, 0, 0, A.y0);
      hg.addColorStop(0, 'rgba(8,5,26,0.98)'); hg.addColorStop(1, 'rgba(8,5,26,0.86)');
      g.fillStyle = hg; g.fillRect(0, 0, L.W, A.y0);
      UI.neonText(g, '图 鉴', L.W / 2, hy + 30, 26, '#b37bff');
      const s = M ? M.stats() : { collected: 0, total: 0, runs: 0, wins: 0, bestAct: 0 };
      const px = 18, pw = L.W - 36, py = hy + 56;
      UI.panel(g, px, py, pw, 66, 'rgba(179,123,255,0.6)', 0.85);
      UI.text(g, '收集', px + 14, py + 20, 13, 'rgba(210,218,255,0.8)', 'left', '800');
      g.font = G.font(22, '900'); const cwid = g.measureText(String(s.collected)).width;
      UI.text(g, String(s.collected), px + 52, py + 20, 22, '#ffffff', 'left', '900');
      UI.text(g, '/ ' + s.total, px + 56 + cwid, py + 21, 14, 'rgba(210,218,255,0.8)', 'left', '800');
      const pct = s.total ? s.collected / s.total : 0;
      UI.text(g, Math.round(pct * 100) + '%', px + pw - 14, py + 20, 14, '#ffe14a', 'right', '900');
      const bx = px + 14, bw = pw - 28, by = py + 36;
      UI.rr(g, bx, by, bw, 7, 3.5); g.fillStyle = 'rgba(40,30,70,0.9)'; g.fill();
      if (pct > 0) {
        UI.rr(g, bx, by, Math.max(7, bw * pct * Math.min(1, t / 0.6)), 7, 3.5);
        const bg = g.createLinearGradient(bx, 0, bx + bw, 0); bg.addColorStop(0, '#b37bff'); bg.addColorStop(1, '#ff33aa');
        g.fillStyle = bg; g.fill();
      }
      const sep = s.endlessBest ? ' · ' : '   ·   ';  // endless-1: + the endless record
      UI.text(g, '局数 ' + s.runs + sep + '胜场 ' + s.wins + sep + '最远 ' + (s.bestAct ? '第 ' + s.bestAct + ' 幕' : '—') + (s.endlessBest ? sep + '无尽 ' + s.endlessBest + ' 战' : ''), L.W / 2, py + 55, 12, 'rgba(210,218,255,0.85)', 'center', '700');
      // ---- footer ----
      UI.button(g, 'back', (L.W - 200) / 2, L.H - A.sb - 62, 200, 50, '返回', { color: '#b37bff', size: 17 });
    },
    onButton(id, b) {
      if (id === 'back') { G.Audio.play('click'); G.Screens.go('menu', {}); return; }
      if (id.startsWith('cx:')) {
        if (b.data && b.data.locked) {
          S.lockT[b.data.locked] = 0.35;
          G.Audio.play('deny');
          const r = G.Meta && (G.Meta.hintRule ? G.Meta.hintRule(b.data.locked) : G.Meta.ruleOf(b.data.locked));
          UI.float(Math.max(110, Math.min(UI.L().W - 110, b.x + b.w / 2)), b.y + 10, r ? r.hint : '打完一局解锁新卡', '#e8d8ff', 13, { life: 1.8 });
          return;
        }
        if (b.data && b.data.codexRelic) { G.Audio.play('select'); UI.openRelics([b.data.codexRelic], { title: '首领遗物' }); return; }
        G.Audio.play('select');
        UI.openCard({ id: b.data.codexCard, upgraded: false }, { compare: true });
      }
    },
    // fixes2 #2: true = the card info opened (no tap on release)
    onLongPress(x, y) { const b = UI.hit(x, y); if (b && b.data && b.data.codexCard) { UI.openCard({ id: b.data.codexCard, upgraded: false }, { compare: true }); return true; } return false; },
    // drag to scroll, with a fling (velocity from real time between pointer moves)
    onDown(x, y) { S.drag = { y0: y, s0: S.scroll, ly: y, lt: now() }; S.vel = 0; S.target = null; },
    onMove(x, y) {
      if (!S.drag) return;
      const tn = now(), dt = tn - S.drag.lt;
      if (dt > 0.004) { S.vel = -(y - S.drag.ly) / dt * 0.7 + S.vel * 0.3; S.drag.ly = y; S.drag.lt = tn; }
      S.scroll = Math.max(0, Math.min(S.maxScroll, S.drag.s0 - (y - S.drag.y0)));
    },
    onUp() { if (S.drag && now() - S.drag.lt > 0.08) S.vel = 0; S.vel = Math.max(-4000, Math.min(4000, S.vel)); S.drag = null; },
    onWheel(dy) { S.target = null; S.vel = 0; S.scroll = Math.max(0, Math.min(S.maxScroll, S.scroll + dy)); return true; },
    onKey(k) { if (k === 'Escape') G.Screens.go('menu', {}); },
  });
  G.CodexUI = { state: S, layout };
})();
