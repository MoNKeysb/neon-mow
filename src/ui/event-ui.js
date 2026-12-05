// Event: story text + options (need.gold greys an option out) -> result text + a summary of what changed.
(function () {
  // "升级 打击（造成 6→9 点伤害）": say what the upgrade changed
  const upTail = (id) => { try { const d = G.UI.upgradeDiff({ id, upgraded: true }); return d.length ? '（' + d.join('，') + '）' : ''; } catch (e) { return ''; } };
  const UI = G.UI, Col = G.Colors;
  const run = () => G.Flow && G.Flow.run;
  const S = { t: 0, evId: null, result: null, scroll: 0 };
  function pend() { const r = run(); return r && r.pending && r.pending.kind === 'event' ? r.pending.payload : null; }
  function cardName(id) { const d = UI.cardDef({ id }) || G.Data.cards[id]; return d ? d.name : id; }
  function relicName(id) { const d = G.Data.relics && G.Data.relics[id]; return d ? d.name : id; }
  // flatten engine change records into display lines + cards / relics to show
  function summarize(changes) {
    const lines = [], cards = [], relics = [];
    let choice = false;
    const walk = (list) => {
      for (const c of list || []) {
        switch (c.op) {
          case 'gold': if (c.gold) lines.push({ s: (c.gold > 0 ? '+' : '') + c.gold + ' 金币', color: '#ffe14a' }); break;
          case 'hp': if (c.hp) lines.push({ s: (c.hp > 0 ? '+' : '') + c.hp + ' 生命', color: c.hp > 0 ? '#6dff9a' : '#ff5a78' }); break;
          case 'maxHp': if (c.maxHp) lines.push({ s: '最大生命 ' + (c.maxHp > 0 ? '+' : '') + c.maxHp, color: c.maxHp > 0 ? '#6dff9a' : '#ff5a78' }); break;
          case 'addCard': case 'duplicateRandom':
            if (c.card) { cards.push({ id: c.card, upgraded: !!c.upgraded }); lines.push({ s: '获得 ' + cardName(c.card) + (c.upgraded ? '+' : ''), color: '#44eeff' }); }
            if (c.upgraded && Array.isArray(c.upgraded)) for (const id of c.upgraded) lines.push({ s: '升级 ' + cardName(id) + upTail(id), color: '#ffe14a' });
            break;
          case 'removeRandom': case 'removeCard': for (const id of c.removed || []) lines.push({ s: '移除 ' + cardName(id), color: '#ff7a9a' }); break;
          case 'upgradeRandom': for (const id of c.upgraded || []) lines.push({ s: '升级 ' + cardName(id) + upTail(id), color: '#ffe14a' }); break;
          case 'relic':
            if (c.relic) { relics.push(c.relic); lines.push({ s: '获得遗物 ' + relicName(c.relic), color: '#ffcc33' }); }
            else if (c.gold) lines.push({ s: '+' + c.gold + ' 金币（已有该遗物）', color: '#ffe14a' });
            break;
          case 'cardChoice': choice = true; lines.push({ s: '从 3 张牌中选一张', color: '#44eeff' }); break;
          case 'chance': walk(c.changes); break;
        }
      }
    };
    walk(changes);
    return { lines, cards, relics, choice };
  }
  // per-event emblem: hand-picked glyph + colour (fallback: hashed)
  const EV_LOOK = {
    ev_vending: ['coin', '#ff5ad8'], ev_clinic: ['heart', '#6dff9a'], ev_abyss: ['eye', '#b37bff'], ev_gambler: ['star', '#ffe14a'],
    ev_shrine: ['prism', '#ff33aa'], ev_engineer: ['wrench', '#44eeff'], ev_frozen_cache: ['snow', '#9ae8ff'], ev_storm_tower: ['bolt', '#7fd4ff'],
    ev_fire_altar: ['flame', '#ff8a2a'], ev_scrapyard: ['gear', '#c8b38a'], ev_mirror: ['crystal', '#d9b8ff'], ev_cold_spring: ['drop', '#5ad8ff'],
  };
  function look(id) {
    const l = EV_LOOK[id];
    if (l && UI.GLYPHS[l[0]]) return { glyph: l[0], color: l[1] };
    const h = UI.hashStr(id || ''), names = Object.keys(UI.GLYPHS);
    return { color: ['#b37bff', '#44eeff', '#ff33aa', '#ffe14a', '#6dff9a', '#ff8a2a'][h % 6], glyph: names[(h >>> 4) % names.length] };
  }
  function emblem(g, x, y, id, t, sc) {
    const { color, glyph } = look(id);
    g.save(); g.translate(x, y); g.scale(sc || 1, sc || 1);
    g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.45 + 0.15 * Math.sin(t * 2);
    g.drawImage(G.Canvas.glow(color), -70, -70, 140, 140);
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    g.strokeStyle = color; g.lineWidth = 2; g.setLineDash([8, 6]); g.rotate(t * 0.4);
    g.beginPath(); g.arc(0, 0, 40, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
    g.rotate(-t * 0.4);
    g.fillStyle = '#ffffff'; g.strokeStyle = '#ffffff'; g.lineWidth = 3; g.lineCap = 'round'; g.lineJoin = 'round';
    g.shadowColor = color; g.shadowBlur = 14;
    g.beginPath(); UI.GLYPHS[glyph](g, 20);
    g.restore();
  }
  // consequence chips for an option, read from its effects: { s, kind: 'cost' | 'gain' | 'odds' }
  function rarName(r) { return (UI.RARITY_NAME && UI.RARITY_NAME[r]) || ''; }
  function chips(effects, out, prefix) {
    out = out || [];
    for (const e of effects || []) {
      const P = prefix || '';
      switch (e.op) {
        case 'gold': if (e.n) out.push({ s: P + (e.n > 0 ? '+' : '') + e.n + ' 金币', kind: e.n > 0 ? 'gain' : 'cost' }); break;
        case 'hp': if (e.n) out.push({ s: P + (e.n > 0 ? '+' : '') + e.n + ' 生命', kind: e.n > 0 ? 'gain' : 'cost' }); break;
        case 'maxHp': if (e.n) out.push({ s: P + '最大生命 ' + (e.n > 0 ? '+' : '') + e.n, kind: e.n > 0 ? 'gain' : 'cost' }); break;
        case 'addCard': out.push({ s: P + '得' + (e.n > 1 ? ' ' + e.n + ' 张' : '一张') + rarName(e.rarity) + '牌', kind: 'gain' }); break;
        case 'cardChoice': out.push({ s: P + rarName(e.rarity) + '牌 3 选 1', kind: 'gain' }); break;
        case 'removeCard': out.push({ s: P + '移除一张牌', kind: 'gain' }); break;
        case 'removeRandom': out.push({ s: P + '随机失去 ' + (e.n || 1) + ' 张牌', kind: 'cost' }); break;
        case 'upgradeRandom': out.push({ s: P + '随机升级 ' + (e.n || 1) + ' 张', kind: 'gain' }); break;
        case 'duplicateRandom': out.push({ s: P + '复制 ' + (e.n || 1) + ' 张牌', kind: 'gain' }); break;
        case 'relic': out.push({ s: P + '得' + rarName(e.rarity) + '遗物', kind: 'gain' }); break;
        case 'chance': {
          const pc = Math.round((e.p != null ? e.p : 0.5) * 100);
          const t0 = out.length; chips(e.then, out, pc + '%：');
          if (out.length === t0) out.push({ s: pc + '%：无事发生', kind: 'odds' });
          const t1 = out.length; chips(e.else, out, (100 - pc) + '%：');
          if (out.length === t1 && (e.else || []).length === 0) out.push({ s: (100 - pc) + '%：无事发生', kind: 'odds' });
          break;
        }
      }
    }
    return out;
  }
  const CHIP = { cost: ['#ff5a78', 'rgba(70,8,24,0.9)'], gain: ['#6dff9a', 'rgba(6,46,24,0.9)'], odds: ['#b8c0e8', 'rgba(30,30,56,0.9)'] };
  function chipRows(g, list, w) {
    g.font = G.font(11, '800');
    const rows = [[]]; let x = 0;
    for (const c of list) {
      const cw = g.measureText(c.s).width + 14;
      if (x + cw > w && rows[rows.length - 1].length) { rows.push([]); x = 0; }
      rows[rows.length - 1].push({ c, x, w: cw }); x += cw + 6;
    }
    return rows;
  }
  function optionLayout(g, L, r, ev) {
    const w = L.W - 44;
    return ev.options.map((o) => {
      const leave = !(o.effects && o.effects.length);
      const list = leave ? [] : chips(o.effects);
      const rows = list.length ? chipRows(g, list, w - 24) : [];
      const h = leave ? 48 : Math.max(58, 34 + rows.length * 22);
      return { o, leave, rows, h };
    });
  }

  UI.screen('event', {
    run,
    enter() { S.t = 0; S.result = null; S.em = null; const p = pend(); S.evId = p ? p.eventId : null; },
    update(dt) { S.t += dt; if (S.result) S.result.t += dt; },
    draw(g, L) {
      const r = run();
      UI.backdrop(g, L, look(S.evId).color, UI.t);
      if (!r) return;
      const hb = UI.header(g, L, r);
      const ev = S.evId && G.Data.events[S.evId];
      const sb = L.safe ? L.safe.bottom : 0;
      if (!ev) { UI.button(g, 'continue', (L.W - 240) / 2, L.H - sb - 78, 240, 56, '继续', { primary: true, color: '#b37bff' }); return; }
      const lk = look(ev.id);
      // options first: anchored to the bottom (thumb zone), the story fills the space above
      const opts = !S.result ? optionLayout(g, L, r, ev) : null;
      const optH = opts ? opts.reduce((a, x) => a + x.h + 10, 0) - 10 : 0;
      const optTop = opts ? L.H - sb - 16 - optH : L.H - sb - 90;
      const text = S.result ? S.result.text : ev.text;
      g.font = G.font(14, '600');
      const lines = UI.wrap(g, text || '', L.W - 60, 7);
      const ph = 24 + lines.length * 21;
      // emblem shrinks / goes away when space is short
      const freeH = optTop - hb - 14 - ph - 14;
      const em = S.result && S.em != null ? S.em : (S.em = freeH >= 150 ? 1 : freeH >= 110 ? 0.7 : 0);
      let y = hb + 10;
      if (em) { emblem(g, L.W / 2, y + 46 * em, ev.id, UI.t, em); y += 92 * em + 4; }
      UI.neonText(g, ev.name || '', L.W / 2, y + 12, 22, lk.color);
      y += 32;
      const fade = S.result ? Math.min(1, S.result.t / 0.3) : Math.min(1, S.t / 0.4);
      g.save(); g.globalAlpha = fade;
      UI.panel(g, 18, y, L.W - 36, ph, Col.rgba(lk.color, 0.7), 0.9);
      lines.forEach((ln, i) => UI.text(g, ln, 30, y + 22 + i * 21, 14, 'rgba(235,238,255,0.95)', 'left', '600'));
      g.restore();
      y += ph + 14;
      if (!S.result) {
        let oy = Math.max(y, optTop);
        opts.forEach((it, i) => {
          const o = it.o, need = o.need && o.need.gold;
          const ok = !need || r.gold >= need;
          const k = UI.easeOutBack(Math.min(1, Math.max(0, (S.t - 0.2 - i * 0.07) / 0.3)));
          const color = it.leave ? '#9aa3c8' : ['#44eeff', '#ff33aa', '#ffe14a', '#6dff9a'][i % 4];
          g.save(); g.globalAlpha = Math.min(1, Math.max(0, k)) * (it.leave ? 0.9 : 1); g.translate((1 - k) * 40, 0);
          UI.button(g, 'opt:' + i, 22, oy, L.W - 44, it.h, '', { color, enabled: ok, data: { i } });
          // label without the "(cost)" note: the chips below spell the consequences out
          let lbl = o.label || '';
          if (it.rows.length) lbl = lbl.replace(/[（(][^）)]*[）)]\s*$/, '') || lbl;
          g.font = G.font(it.leave ? 14 : 15, '900');
          lbl = UI.wrap(g, lbl, L.W - 72, 1)[0];
          const ly = it.leave ? oy + it.h / 2 : oy + 18;
          UI.text(g, lbl, it.rows.length ? 34 : L.W / 2, ly, it.leave ? 14 : 15, ok ? '#ffffff' : 'rgba(170,170,190,0.7)', it.rows.length ? 'left' : 'center', '900');
          if (!ok) UI.text(g, '需要 ' + need + ' 金币', L.W - 34, ly, 11, '#ff7a9a', 'right', '800');
          it.rows.forEach((row, j) => row.forEach(({ c, x, w }) => {
            const cx = 34 + x, cy = oy + 34 + j * 22, cc = CHIP[c.kind];
            g.save(); if (!ok) g.globalAlpha *= 0.5;
            UI.rr(g, cx, cy, w, 18, 9); g.fillStyle = cc[1]; g.fill(); g.strokeStyle = Col.rgba(cc[0], 0.8); g.lineWidth = 1; g.stroke();
            UI.text(g, c.s, cx + w / 2, cy + 9.5, 11, cc[0], 'center', '800');
            g.restore();
          }));
          g.restore();
          oy += it.h + 10;
        });
      } else {
        const sm = S.result.sum;
        let ly = y;
        sm.lines.forEach((ln, i) => {
          const k = Math.min(1, Math.max(0, (S.result.t - 0.15 - i * 0.12) / 0.25));
          g.save(); g.globalAlpha = k;
          UI.text(g, ln.s, L.W / 2, ly + 8, 16, ln.color, 'center', '900');
          g.restore();
          ly += 26;
        });
        // cards / relics gained
        const room = L.H - sb - 96 - ly;
        if (sm.cards.length && room > 90) {
          const cw = Math.min(88, Math.floor((room - 10) / 1.4)), chh = Math.round(cw * 1.4);
          const n = Math.min(3, sm.cards.length), gap = 12, x0 = L.W / 2 - (n * cw + (n - 1) * gap) / 2 + cw / 2;
          sm.cards.slice(0, n).forEach((c, i) => {
            const k = UI.easeOutBack(Math.min(1, Math.max(0, (S.result.t - 0.3) / 0.35)));
            UI.drawCard(g, c, x0 + i * (cw + gap), ly + 6 + chh / 2, cw, chh, { scale: k, glow: 0.4 });
            UI.button(g, 'gcard:' + i, x0 + i * (cw + gap) - cw / 2, ly + 6, cw, chh, c.id, { hidden: true, data: { card: c } });
          });
          ly += chh + 12;
        }
        if (sm.relics.length) {
          sm.relics.slice(0, 4).forEach((id, i) => {
            const x = L.W / 2 + (i - (Math.min(4, sm.relics.length) - 1) / 2) * 52;
            UI.relicIcon(g, id, x, ly + 24, 40, { flash: Math.max(0, 1 - S.result.t / 0.9) });
            UI.button(g, 'grelic:' + i, x - 24, ly, 48, 48, id, { hidden: true, data: { relic: id } });
          });
        }
        UI.button(g, 'continue', (L.W - 240) / 2, L.H - sb - 78, 240, 56, sm.choice ? '去选牌' : '继续', { primary: true, color: '#b37bff', size: 17 });
      }
    },
    onButton(id, b) {
      const r = run();
      if (id.startsWith('opt:')) {
        if (S.result) return;
        const res = G.Run.resolveEvent(r, S.evId, b.data.i);
        if (!res.ok) { G.Audio.play('deny'); if (res.text) UI.float(UI.L().W / 2, b.y - 6, res.text, '#ff7a9a', 14); return; }
        const sum = summarize(res.changes);
        S.result = { text: res.text || '……', sum, t: 0 };
        // juice per change type
        const L = UI.L();
        let snd = 'pick';
        for (const ln of sum.lines) {
          if (ln.color === '#ff5a78') snd = 'playerHit';
        }
        if (sum.relics.length) snd = 'relic';
        else if (sum.lines.some(l => /金币/.test(l.s) && l.s[0] === '+')) snd = 'coin';
        else if (sum.lines.some(l => /^升级/.test(l.s))) snd = 'upgrade';
        else if (sum.lines.some(l => /生命/.test(l.s) && l.s[0] === '+')) snd = 'heal';
        G.Audio.play(snd);
        if (sum.lines.some(l => /金币/.test(l.s))) UI.pops.gold = UI.t;
        UI.burst(L.W / 2, b.y + b.h / 2, '#b37bff', 22, { speed: [100, 320] });
      } else if (id === 'continue') { G.Audio.play('click'); G.Flow.route(); }
    },
  });
  G.EventUI = { summarize, chips };
})();
