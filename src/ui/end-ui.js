// Run summary: victory (all acts cleared) or defeat. Stats come from G.Flow.stats (kills, best turn, fights...).
(function () {
  const UI = G.UI, Col = G.Colors;
  const run = () => G.Flow && G.Flow.run;
  // polish-1 (review "end screen is static"): the title slams down like a stamp, stats roll up one after another
  // with rising ticks, then a rating badge; a defeat shows how far the run got (progress bar + floors left).
  const S = { t: 0, won: false, confT: 0, stamped: false, ticks: 0, rated: false };
  const STAMP = 0.42, ROW0 = 0.75, ROW_DT = 0.28;
  function progress(r) {
    const acts = (G.Balance && G.Balance.acts) || 3;
    const perAct = r && r.map && r.map.nodes && r.map.nodes.length ? Math.max(...r.map.nodes.map(n => n.row)) + 1 : 13;
    // endless-1: never past the last act (an endless run stays on it; the bar can't go over 100 %)
    const done = r ? Math.min(acts * perAct, (Math.min(r.act, acts) - 1) * perAct + Math.min(perAct, r.floor || 0)) : 0;
    return { acts, perAct, done, total: acts * perAct, left: Math.max(0, acts * perAct - done) };
  }
  // polish-2 (playtest-2 minor 12): the defeat line depends on where and how the run ended. The engine has no
  // death-cause field, so it is inferred: the node the run died on (boss / elite / fight), the act and floor, and
  // the last blow the battle screen saw (G.BattleUI.state.lastHit: attacker name, or self-inflicted).
  const ACT_NAME = ['霓虹外环', '数据深层', '核心塔'];
  function deathInfo(r) {
    const cur = r && G.Run && G.Run.currentNode ? G.Run.currentNode(r) : null;
    const bs = G.BattleUI && G.BattleUI.state;
    const hit = bs && bs.cs && bs.cs.status === 'lost' ? bs.lastHit : null;
    let boss = '';
    try {
      if (bs && bs.cs && bs.cs.board && G.Board) {
        const b = G.Board.enemies(bs.cs.board).map(e => G.Data.enemies && G.Data.enemies[e.def]).find(d => d && d.tier === 'boss');
        if (b) boss = b.name || '';
      }
    } catch (e) { boss = ''; }
    if (!boss && hit && hit.tier === 'boss') boss = hit.name;
    return { type: cur ? cur.type : null, act: (r && r.act) || 1, floor: (r && r.floor) || 0, self: !!(hit && hit.self), killer: hit && !hit.self ? hit.name : '', boss };
  }
  // [main line, sub line]; picks among variants by the run seed so the words don't change while the screen is up
  function deathText(r, pr) {
    const d = deathInfo(r), act = d.act, seed = (r && r.seed) || 0;
    const pick = (list) => list[Math.abs(seed) % list.length];
    const toBoss = Math.max(0, pr.perAct - (r.floor || 0));
    if (d.self) return [pick(['被自己的力量反噬', '最后一击来自你自己']), '自伤牌和遗物的代价也算数'];
    if (d.type === 'boss') {
      const who = d.boss || '首领';
      if (act === 1) return [pick(['倒在了' + who + '面前', who + '守住了第一幕']), '第一幕的守门人还在等你'];
      if (act === 2) return [pick([who + '吞没了你', '倒在了' + who + '面前']), '数据深层的核心仍在跳动'];
      return [pick(['止步于' + who + '面前', who + '挡下了最后一步']), '离通关只差这最后一战'];
    }
    if (d.type === 'elite') {
      const main = d.killer ? '精英' + d.killer + '拦下了你' : '倒在了精英战中';
      return [main.length > 14 ? '倒在了精英战中' : main, act === 1 ? '精英掉遗物，但先要活下来' : '精英越往后越硬，带够格挡'];
    }
    if (act === 1 && d.floor <= 3) return [pick(['刚出发就被敌潮吞没', '还没热身就倒下了']), '前几场多留点格挡，先活下来'];
    const where = ACT_NAME[(act - 1) % 3];
    const main = d.killer && d.killer.length <= 5 ? pick(['被' + d.killer + '的潮水淹没', '倒在了' + where + '的' + d.killer + '手下']) : '倒在了' + where;
    const sub = act === 1 ? '离第一位首领还差 ' + toBoss + ' 层' : act === 2 ? '敌人越来越多：删掉打击，攒好割草' : '离塔顶只剩 ' + toBoss + ' 层';
    return [main.length > 15 ? '倒在了' + where : main, sub];
  }
  function rating(r, won, pr) {
    if (won) return r && r.hp >= r.maxHp * 0.5 ? ['S', '#ffe14a'] : ['A', '#44eeff'];
    const f = pr.total ? pr.done / pr.total : 0;
    return f >= 0.66 ? ['B', '#b37bff'] : f >= 0.33 ? ['C', '#ff8a2a'] : ['D', '#ff3b5c'];
  }
  // ---------------- unlock reveal (meta-1) ----------------
  // After the stats: a dark layer, "解锁新卡" slams in with the reasons ("击败第 1 幕首领 → 解锁 10 张稀有牌"),
  // face-down cards (and boss relics) fly into slots, then flip one by one with a white flash, a school-coloured
  // particle burst and a sound (rares / relics hit harder). Tap = skip ahead; "收下" closes it.
  const REVEAL_AT = ROW0 + 6 * ROW_DT + 0.7;
  const FLY0 = 0.35, FLIP0 = 1.0, FLIP_LEN = 0.3;
  const L0 = () => UI.L();
  function relicDef(id) { return (G.Data.relics && G.Data.relics[id]) || { name: id }; }
  // integrate-m5b: the laser school relics (m5b) are the first non-boss relics an unlock reveals
  function relicKind(id) { return relicDef(id).rarity === 'boss' || !relicDef(id).rarity ? '首领遗物' : '遗物'; }
  function cardName(id) { const d = UI.cardDef({ id }); return (d && d.name) || id; }
  // one line per unlock group: "<reason> → 解锁 <what>"
  function reasonLine(gr) {
    const parts = [];
    // m5a: a school unlock ("完成 1 局 → 新流派：引力（开局可选）+ 12 张引力牌")
    // (acceptance-m5b suggestion 3: + the school's relics, "… + 13 张雷射牌、5 件遗物"; the school tile already says 开局可选)
    if (gr.school) {
      const what = [];
      if (gr.cards.length > 1) what.push(gr.cards.length + ' 张' + (UI.SCHOOL_NAME[gr.school] || '') + '牌');
      if ((gr.relics || []).length) what.push(gr.relics.length + ' 件遗物');
      return gr.reason + ' → ' + (gr.name || '新流派') + (what.length ? ' + ' + what.join('、') : '（开局可选）');
    }
    if (gr.cards.length > 3) parts.push(gr.cards.length + ' 张' + (gr.name || '新卡'));
    else if (gr.cards.length) parts.push(gr.cards.map(cardName).join('、'));
    if (gr.relics.length) parts.push('遗物 ' + gr.relics.map((id) => relicDef(id).name || id).join('、'));
    if (gr.news) return gr.reason + ' → ' + parts.join('、') + '（已开放）'; // ns1a: 本版新牌 (show only, G.Meta NEWS)
    return gr.reason + ' → ' + (gr.reason === '每局保底' ? '提前解锁 ' : '解锁 ') + parts.join('、');
  }
  const MAX_LINES = 10; // reason rows at most (the 10th says "…另有 N 项" when there are more groups)
  const Reveal = {
    MAX_LINES,
    // o (hotfix-m5a, the menu reveal): {title: heading instead of 解锁新流派 / 新卡 ..., max: at most this many tiles
    // (the reason lines still name everything)}
    create(res, o) {
      o = o || {};
      // m5a: a new school comes first, as its own tile
      const schools = (res.schools || []).map((id) => ({ kind: 'school', id }));
      let items = schools.concat(res.cards.map((id) => ({ kind: 'card', id })), res.relics.map((id) => ({ kind: 'relic', id })));
      if (o.max && items.length > o.max) {
        // integrate-m5b: a catch-up of two schools + epics is more than `max` tiles. The school tile already stands for
        // its cards ("+ 13 张雷射牌"), so the cut keeps the school tiles, then the cards of other batches (epics), then
        // relics, and fills up with the school cards, taking turns between the schools. Shown in the usual order.
        // time1: a school's relics belong to its tile too (three schools + their relics are past the cap): a school's
        // cards and relics take turns (card, relic, card, ...), and the schools take turns at each step
        const inSchool = {};
        for (const gr of res.groups || []) if (gr.school) {
          (gr.cards || []).forEach((id, k) => { inSchool['card:' + id] = 2 * k + 1; });
          (gr.relics || []).forEach((id, k) => { inSchool['relic:' + id] = 2 * k + 2; });
        }
        const sk = (it) => inSchool[it.kind + ':' + it.id] || 0;
        const rank = (it) => (it.kind === 'school' ? 0 : sk(it) ? 3 : it.kind === 'card' ? 1 : 2);
        const turn = (it) => sk(it);
        items = items.map((it, i) => [it, i]).sort((x, y) => rank(x[0]) - rank(y[0]) || turn(x[0]) - turn(y[0]) || x[1] - y[1]).slice(0, o.max)
          .sort((x, y) => x[1] - y[1]).map((x) => x[0]);
      }
      const n = items.length;
      // bugsweep-2: every group gets a line (it used to cut at 8 without a word). 9–10 lines are set tighter (lineH);
      // past MAX_LINES the last row says how many more there are, so the card grid keeps its room at 375×667
      let lines = (res.groups || []).map(reasonLine);
      if (lines.length > MAX_LINES) lines = lines.slice(0, MAX_LINES - 1).concat('…另有 ' + (lines.length - MAX_LINES + 1) + ' 项解锁，见图鉴');
      return { title: o.title || null, items, lines, fdt: n <= 5 ? 0.45 : Math.max(0.17, 2.4 / n), flyDt: n <= 7 ? 0.07 : 0.035,
        t: 0, flipped: 0, stamped: false, flew: false, done: false, closed: false, flash: 0, shake: 0, doneT: 0 };
    },
    titleY(L) { return (L.safe ? L.safe.top : 0) + Math.max(80, L.H * 0.12); },
    // reason lines: up to 4 at 13 px / 19 px apart; more (a veteran catch-up has 6 groups) are all shown, tighter
    // (acceptance-m5b suggestion 3)
    lineH(rv) { return rv.lines.length > 8 ? 14 : rv.lines.length > 4 ? 16 : 19; },
    lineFont(rv) { return rv.lines.length > 8 ? 11 : rv.lines.length > 4 ? 12 : 13; },
    slots(L, rv) {
      const n = rv.items.length, sb = L.safe ? L.safe.bottom : 0;
      const cols = n <= 3 ? n : n === 4 ? 2 : n <= 6 ? 3 : n <= 12 ? 4 : 5;
      const rows = Math.ceil(n / cols), lab = n <= 8 ? 30 : 20;
      const top = Reveal.titleY(L) + 36 + rv.lines.length * Reveal.lineH(rv) + 8, bottom = L.H - sb - 110;
      let w = n <= 3 ? 104 : n <= 6 ? 96 : n <= 12 ? 80 : 66;
      w = Math.min(w, Math.floor(((bottom - top) / rows - lab - 6) / 1.4));
      const h = Math.round(w * 1.4), gx = Math.min(16, (L.W - cols * w) / (cols + 1)), rowH = h + lab + 6;
      const y0 = top + Math.max(0, ((bottom - top) - rows * rowH) / 2) + h / 2;
      const out = [];
      for (let i = 0; i < n; i++) {
        const row = Math.floor(i / cols), inRow = Math.min(cols, n - row * cols), col = i % cols;
        const rw = inRow * w + (inRow - 1) * gx;
        out.push({ x: (L.W - rw) / 2 + col * (w + gx) + w / 2, y: y0 + row * rowH, w, h, lab });
      }
      return out;
    },
    flipAt(rv, i) { return FLIP0 + i * rv.fdt; },
    update(rv, dt, L) {
      rv.t += dt;
      rv.flash = Math.max(0, rv.flash - dt * 3.2); rv.shake = Math.max(0, rv.shake - dt * 2.5);
      if (!rv.stamped && rv.t >= 0.16) {
        rv.stamped = true; G.Audio.play('stamp'); rv.flash = Math.max(rv.flash, 0.5); rv.shake = 0.5;
        UI.burst(L.W / 2, Reveal.titleY(L), '#b37bff', 30, { kind: 'shard', speed: [120, 420] });
      }
      if (!rv.flew && rv.t >= FLY0) { rv.flew = true; G.Audio.play('whoosh'); }
      const n = rv.items.length, sl = Reveal.slots(L, rv);
      while (rv.flipped < n && rv.t >= Reveal.flipAt(rv, rv.flipped) + FLIP_LEN / 2) { const i = rv.flipped++; Reveal.pop(rv, i, sl[i]); }
      if (!rv.done && rv.flipped >= n && rv.t >= Reveal.flipAt(rv, n - 1) + FLIP_LEN + 0.25) { rv.done = true; G.Audio.play('relic'); }
      if (rv.done) rv.doneT += dt;
    },
    info(it) {
      if (it.kind === 'relic') return { color: '#ff3b8a', big: true, label: '★ ' + relicKind(it.id) };
      if (it.kind === 'school') return { color: Col.school[it.id] || '#b37bff', big: true, label: '★ 新流派 · 开局可选' };
      const d = UI.cardDef({ id: it.id }) || {};
      return { color: Col.school[d.school] || '#44eeff', big: d.rarity === 'rare', d,
        label: (d.rarity === 'rare' ? '★ ' : '') + (UI.SCHOOL_NAME[d.school] || '') + ' · ' + (UI.RARITY_NAME[d.rarity] || '') };
    },
    // the moment a card turns face-up: flash, burst, sound
    pop(rv, i, s) {
      const inf = Reveal.info(rv.items[i]), big = inf.big;
      G.Audio.play('upgrade');
      if (big) G.Audio.play('relic');
      rv.flash = Math.max(rv.flash, big ? 0.7 : 0.45);  // playtest-3 N4: was 0.9 / 0.6 rv.shake = Math.max(rv.shake, big ? 1 : 0.55);
      const k = rv.items.length > 8 ? 0.6 : 1;
      UI.burst(s.x, s.y, inf.color, Math.round((big ? 44 : 28) * k), { kind: 'shard', speed: [120, big ? 520 : 400], life: [0.4, 0.9] });
      UI.burst(s.x, s.y, '#ffffff', Math.round((big ? 22 : 14) * k), { speed: [200, 560], life: [0.1, 0.3] });
      if (big) UI.burst(s.x, s.y, '#ffe14a', Math.round(26 * k), { kind: 'shard', speed: [60, 300], grav: 200, life: [0.8, 1.4] });
    },
    skip(rv, L) {
      if (rv.done) return;
      const n = rv.items.length, sl = Reveal.slots(L, rv);
      rv.stamped = true; rv.flew = true;
      const t = Reveal.flipAt(rv, n - 1) + FLIP_LEN;
      if (rv.t < t) rv.t = t;
      while (rv.flipped < n) { const i = rv.flipped++; Reveal.pop(rv, i, sl[i]); }
    },
    button(rv, id, b) {
      if (!rv) return;
      if (id === 'rv:skip') { Reveal.skip(rv, L0()); return; }
      if (id === 'rv:ok') { G.Audio.play('pick'); rv.closed = true; return; }
      if (id.startsWith('rv:card:')) {
        G.Audio.play('select');
        if (b.data.kind === 'relic') UI.openRelics([b.data.id], { title: relicKind(b.data.id) });
        else if (b.data.kind === 'school') { const r = G.Meta && G.Meta.schoolRule(b.data.id), st = r && r.cards.find((id) => (UI.cardDef({ id }) || {}).rarity === 'starter'); if (st) UI.openCard({ id: st, upgraded: false }, { compare: true }); }
        else UI.openCard({ id: b.data.id, upgraded: false }, { compare: true });
      }
    },
    cardBack(g, cx, cy, w, h, t) {
      UI.rr(g, cx - w / 2, cy - h / 2, w, h, 8);
      const gr = g.createLinearGradient(cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2);
      gr.addColorStop(0, '#2a1250'); gr.addColorStop(0.5, '#140a30'); gr.addColorStop(1, '#3a0e3a');
      g.fillStyle = gr; g.fill();
      g.strokeStyle = '#b37bff'; g.lineWidth = 2; g.shadowColor = '#b37bff'; g.shadowBlur = 10; g.stroke(); g.shadowBlur = 0;
      g.save(); UI.rr(g, cx - w / 2 + 6, cy - h / 2 + 6, w - 12, h - 12, 5); g.strokeStyle = 'rgba(255,51,170,0.45)'; g.lineWidth = 1; g.stroke(); g.restore();
      g.save(); g.translate(cx, cy); g.rotate(Math.PI / 4);
      const r = w * 0.2 * (1 + 0.06 * Math.sin(t * 6));
      g.strokeStyle = '#ff33aa'; g.lineWidth = 2; g.strokeRect(-r, -r, r * 2, r * 2);
      g.restore();
      UI.neonText(g, '?', cx, cy + 1, w * 0.32, '#ffffff');
    },
    // m5a: a new school, face-up, in a card-sized frame: "新流派", an orbit mark in the school colour, the school name
    schoolFace(g, school, w, h, glow, t) {
      const c = Col.school[school] || '#b37bff';
      if (glow) { g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = glow; g.drawImage(G.Canvas.glow(c), -w, -h * 0.85, w * 2, h * 1.7); g.restore(); }
      UI.rr(g, -w / 2, -h / 2, w, h, 8);
      const gr = g.createLinearGradient(0, -h / 2, 0, h / 2); gr.addColorStop(0, Col.rgba(c, 0.35)); gr.addColorStop(1, '#0c0618');
      g.fillStyle = gr; g.fill(); g.strokeStyle = c; g.lineWidth = 2.5; g.stroke();
      UI.rr(g, -w / 2 + 5, -h / 2 + 5, w - 10, h - 10, 5); g.strokeStyle = Col.rgba(c, 0.45); g.lineWidth = 1; g.stroke();
      UI.text(g, '新流派', 0, -h * 0.36, Math.max(9, Math.round(w * 0.13)), '#ffe14a', 'center', '900');
      g.save(); g.translate(0, -h * 0.07); g.rotate(-0.4);
      const r = w * 0.3, a0 = (t || 0) * 1.6;
      g.globalCompositeOperation = 'lighter';
      g.strokeStyle = c; g.lineWidth = 2;
      for (let k = 0; k < 2; k++) { g.beginPath(); g.ellipse(0, 0, r * (1 - k * 0.25), r * (0.38 - k * 0.08), 0, a0 + k * 2, a0 + k * 2 + 4.6); g.stroke(); }
      g.globalCompositeOperation = 'source-over';
      g.fillStyle = '#05020c'; g.beginPath(); g.arc(0, 0, r * 0.3, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#f2e0ff'; g.lineWidth = 1.2; g.stroke();
      g.restore();
      UI.neonText(g, UI.SCHOOL_NAME[school] || school, 0, h * 0.24, Math.max(12, Math.round(w * 0.24)), c);
    },
    // a boss relic, face-up, in a card-sized frame
    relicFace(g, id, w, h, glow) {
      const d = relicDef(id), c = '#ff3b8a';
      if (glow) { g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = glow; g.drawImage(G.Canvas.glow(c), -w, -h * 0.85, w * 2, h * 1.7); g.restore(); }
      UI.rr(g, -w / 2, -h / 2, w, h, 8);
      const gr = g.createLinearGradient(0, -h / 2, 0, h / 2); gr.addColorStop(0, '#3a0c2c'); gr.addColorStop(1, '#0c0618');
      g.fillStyle = gr; g.fill(); g.strokeStyle = c; g.lineWidth = 2; g.stroke();
      UI.relicIcon(g, id, 0, -h * 0.12, w * 0.6);
      g.font = G.font(Math.max(9, Math.round(w * 0.15)), '900');
      let name = d.name || id; while (g.measureText(name).width > w - 8 && name.length > 2) name = name.slice(0, -1);
      UI.text(g, name, 0, h * 0.3, Math.max(9, Math.round(w * 0.15)), '#ffffff', 'center', '900');
    },
    draw(g, L, rv) {
      UI.revealOn = true;  // main.js: no pause button while a reveal is up
      const t = rv.t, n = rv.items.length, sb = L.safe ? L.safe.bottom : 0;
      g.save();
      const bk = Math.min(1, t / 0.25);
      g.fillStyle = 'rgba(5,4,16,' + bk + ')'; g.fillRect(0, 0, L.W, L.H);
      g.globalAlpha = bk; UI.backdrop(g, L, '#b37bff', UI.t); g.globalAlpha = 1;
      g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.22 + 0.08 * Math.sin(t * 2);
      g.drawImage(G.Canvas.glow('#b37bff'), -L.W * 0.3, L.H * 0.15, L.W * 1.6, L.H * 0.8);
      g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
      if (rv.shake > 0 && !(G.FX && G.FX.reduceFlash)) g.translate((Math.random() - 0.5) * 10 * rv.shake, (Math.random() - 0.5) * 10 * rv.shake);
      // title + reasons
      const ty = Reveal.titleY(L);
      const sk = Math.min(1, t / 0.16), sc = t < 0.16 ? 2.4 - 1.4 * sk * sk : 1 + 0.1 * Math.max(0, 1 - (t - 0.16) / 0.2);
      g.save(); g.translate(L.W / 2, ty); g.scale(sc, sc); g.globalAlpha = Math.min(1, 0.2 + sk);
      UI.neonText(g, rv.title ? rv.title : rv.items.some((x) => x.kind === 'school') ? '解锁新流派' : rv.items.some((x) => x.kind === 'relic') ? '解锁新内容' : '解锁新卡', 0, 0, 34, '#ff33aa');
      g.restore();
      rv.lines.forEach((ln, i) => {
        const a = Math.min(1, Math.max(0, (t - 0.25 - i * 0.12) / 0.3));
        g.save(); g.globalAlpha = a; g.translate((1 - a) * 24, 0);
        const fs = Reveal.lineFont(rv);
        g.font = G.font(fs, '800');
        let s = ln; while (g.measureText(s).width > L.W - 28 && s.length > 6) s = s.slice(0, -2);
        if (s !== ln) s += '…';
        UI.text(g, s, L.W / 2, ty + 36 + i * Reveal.lineH(rv), fs, i === 0 ? '#ffe14a' : ln.indexOf('…另有') === 0 ? 'rgba(210,200,255,0.85)' : '#ffd27a', 'center', '800');
        g.restore();
      });
      // cards / relics
      const sl = Reveal.slots(L, rv);
      for (let i = 0; i < n; i++) {
        const s = sl[i], it = rv.items[i], inf = Reveal.info(it);
        const ft = t - FLY0 - i * rv.flyDt;
        if (ft <= 0) continue;
        const fk = Math.min(1, ft / 0.35), fe = UI.easeOutBack(fk);
        const x = L.W / 2 + (s.x - L.W / 2) * fe, y = L.H + s.h + (s.y - L.H - s.h) * fe;
        const rot = (1 - fk) * (i % 2 ? 0.5 : -0.5);
        const ftT = t - Reveal.flipAt(rv, i), k = Math.max(0, Math.min(1, ftT / FLIP_LEN));
        const faceUp = i < rv.flipped || k >= 0.5;
        const sx = Math.max(0.02, Math.abs(Math.cos(k * Math.PI)));
        const lift = Math.sin(k * Math.PI) * 0.18;
        g.save(); g.translate(x, y); g.rotate(rot); g.scale(sx * (1 + lift), 1 + lift);
        if (faceUp) {
          const after = Math.max(0, t - Reveal.flipAt(rv, i) - FLIP_LEN / 2);
          const glow = 0.35 + 0.5 * Math.max(0, 1 - after / 0.8) + 0.12 * Math.sin(t * 4 + i);
          if (it.kind === 'relic') Reveal.relicFace(g, it.id, s.w, s.h, glow);
          else if (it.kind === 'school') Reveal.schoolFace(g, it.id, s.w, s.h, glow, t);
          else UI.drawCard(g, { id: it.id, upgraded: false }, 0, 0, s.w, s.h, { glow });
          if (after < 0.3) { g.globalCompositeOperation = 'lighter'; g.globalAlpha = 1 - after / 0.3; UI.rr(g, -s.w / 2, -s.h / 2, s.w, s.h, 8); g.fillStyle = '#ffffff'; g.fill(); }
        } else Reveal.cardBack(g, 0, 0, s.w, s.h, t + i);
        g.restore();
        if (faceUp) {
          const after = Math.max(0, t - Reveal.flipAt(rv, i) - FLIP_LEN / 2), la = Math.min(1, after / 0.25);
          g.save(); g.globalAlpha = la;
          const lc = it.kind === 'relic' ? '#ff7ab8' : inf.big ? '#ffe14a' : inf.color;
          UI.text(g, s.lab < 30 ? inf.label.replace(/^★ /, '').split(' · ')[it.kind === 'relic' ? 0 : 1] || inf.label : inf.label, s.x, s.y + s.h / 2 + (s.lab < 30 ? 10 : 14), s.lab < 30 ? 10 : 11, lc, 'center', '900');
          g.restore();
          if (rv.done) UI.button(g, 'rv:card:' + i, s.x - s.w / 2, s.y - s.h / 2, s.w, s.h, it.id, { hidden: true, data: { id: it.id, kind: it.kind } });
        }
      }
      // until it is done, the whole screen is one skip button (blocks the end screen's buttons underneath)
      if (!rv.done) UI.button(g, 'rv:skip', 0, 0, L.W, L.H, '', { hidden: true });
      // footer
      if (rv.done) {
        const a = Math.min(1, rv.doneT / 0.3);
        g.save(); g.globalAlpha = a;
        UI.text(g, '已加入图鉴 · 点卡牌看详情', L.W / 2, L.H - sb - 98, 12, 'rgba(210,200,255,0.85)', 'center', '700');
        g.restore();
        UI.button(g, 'rv:ok', (L.W - 220) / 2, L.H - sb - 80, 220, 58, '收下', { primary: true, color: '#ff33aa', size: 19 });
      } else if (t > 0.6) {
        UI.text(g, '点击屏幕跳过', L.W / 2, L.H - sb - 40, 11, 'rgba(190,190,230,0.55)', 'center', '700');
      }
      g.restore();
      // white flash
      if (rv.flash > 0) {
        g.save(); g.globalCompositeOperation = 'lighter';
        g.globalAlpha = rv.flash * (G.FX && G.FX.reduceFlash ? 0.12 : 0.3);
        g.fillStyle = '#ffffff'; g.fillRect(0, 0, L.W, L.H);
        g.restore();
      }
    },
  };
  G.EndReveal = Reveal;
  G.EndScreen = { progress };  // endless-1 e2e: the defeat bar's numbers

  UI.screen('end', {
    run,
    enter(ctx) {
      const r = run();
      // daily-ui (docs/design/daily.md §3.4, §7.4): a daily run never reaches meta (no finishRun, no unlock reveal, no
      // 下一批解锁); its own results screen settles it in G.DailyStore (src/ui/daily-ui.js)
      S.daily = !!(r && r.daily && G.DailyUI);
      if (S.daily) return G.DailyUI.end.enter(r, ctx || {});
      S.t = 0; S.confT = 0; S.stamped = false; S.ticks = 0; S.rated = false;
      // endless-1: a cleared run is a victory however it ended (dying in endless, 结束, 结束本局)
      S.won = (ctx && ctx.result === 'won') || (r && r.over === 'won') || !!(r && r.cleared);
      S.words = null;
      S.endless = null;
      if (r && r.endless) {
        const fight = G.Run.endlessFight ? G.Run.endlessFight(r) : 0;
        S.endless = { fight, beaten: r.endlessDepth || 0, rec: null };
        if (G.Meta && G.Meta.recordEndless) { try { S.endless.rec = G.Meta.recordEndless(r); } catch (e) { S.endless.rec = null; } }
      }
      G.Audio.play(S.won ? 'victory' : 'defeat');
      // meta-1: settle the run once (G.Meta dedupes by run.seed) -> the unlock reveal plays after the stats
      S.unlocks = { cards: [], relics: [], groups: [] }; S.nUnlocks = 0; S.complete = false; S.rv = null; S.completeStamped = false; S.goal = null;
      if (G.Meta && r && r.over) {
        try {
          S.unlocks = G.Meta.finishRun(r, S.won ? 'won' : 'lost');
          S.nUnlocks = S.unlocks.cards.length + S.unlocks.relics.length;
          S.complete = !S.nUnlocks && !G.Meta.lockedCards().length && !G.Meta.lockedRelics().length;
          // playtest-3 S2: say what unlocks next
          if (G.Meta.nextGoals) S.goal = G.Meta.nextGoals(1, r.starterSchool)[0] || null;
        } catch (e) { S.unlocks = { cards: [], relics: [], groups: [] }; S.nUnlocks = 0; }
      }
      if (S.nUnlocks) S.rv = Reveal.create(S.unlocks);
    },
    update(dt) {
      if (S.daily) return G.DailyUI.end.update(dt);
      S.t += dt;
      const L = UI.L(), st = L.safe ? L.safe.top : 0, ty = st + Math.max(90, L.H * 0.14);
      if (!S.stamped && S.t >= STAMP) {
        S.stamped = true;
        G.Audio.play('stamp');
        if (S.won) { UI.confetti(L, ['#ffe14a', '#44eeff', '#ff33aa', '#7dff8a', '#ffffff'], 6); UI.burst(L.W / 2, ty, '#ffe14a', 40, { kind: 'shard', speed: [120, 420] }); }
        else UI.burst(L.W / 2, ty, '#ff3b5c', 46, { kind: 'shard', speed: [60, 320], grav: 220, life: [0.8, 1.6] });
        UI.burst(L.W / 2, ty, '#ffffff', 16, { speed: [200, 520], life: [0.1, 0.3] });
      }
      // one rising tick per stat row as it lands
      const n = 6;
      while (S.ticks < n && S.t >= ROW0 + S.ticks * ROW_DT) { G.Audio.play('tick', { step: S.ticks * 2 }); S.ticks++; }
      if (!S.rated && S.t >= ROW0 + n * ROW_DT + 0.15) { S.rated = true; G.Audio.play('stamp'); }
      if (S.won) { S.confT += dt; if (S.confT > 1.4 && S.t < 8 && !(S.rv && !S.rv.closed)) { S.confT = 0; UI.confetti(L, ['#ffe14a', '#44eeff', '#ff33aa'], 2); } }
      if (S.rv && !S.rv.closed && S.t >= REVEAL_AT) Reveal.update(S.rv, dt, L);
      if (S.complete && !S.completeStamped && S.t >= REVEAL_AT - 0.4) { S.completeStamped = true; G.Audio.play('stamp'); }
    },
    draw(g, L) {
      if (S.daily) { const dr = run(); if (dr && dr.daily) G.DailyUI.end.draw(g, L, dr); return; }
      const r = run(), st0 = G.Flow && G.Flow.stats || {};
      UI.backdrop(g, L, S.won ? '#ffe14a' : '#ff3b5c', UI.t);
      const st = L.safe ? L.safe.top : 0, sb = L.safe ? L.safe.bottom : 0;
      const ty = st + Math.max(90, L.H * 0.14);
      // stamp: big + transparent -> slams to 1 with a small overshoot
      const sk = Math.min(1, S.t / STAMP);
      const sc = S.t < STAMP ? 2.6 - 1.6 * sk * sk : 1 + 0.08 * Math.max(0, 1 - (S.t - STAMP) / 0.18);
      g.save(); g.translate(L.W / 2, ty); g.scale(sc, sc); g.rotate(S.won ? 0 : -0.06 * Math.min(1, sk * 1.2));
      g.globalAlpha = Math.min(1, 0.2 + sk);
      if (!S.won) {
        const j = S.t < 1.4 && S.t > STAMP ? (Math.random() - 0.5) * 6 * (1.4 - S.t) : 0;
        g.globalAlpha *= 0.6; UI.neonText(g, '阵 亡', j - 3, 0, 52, '#44eeff');
        g.globalAlpha = Math.min(1, 0.2 + sk); UI.neonText(g, '阵 亡', j, 0, 52, '#ff3b5c');
      } else UI.neonText(g, '通 关', 0, 0, 52, '#ffe14a');
      g.restore();
      const sa = Math.min(1, Math.max(0, (S.t - STAMP) / 0.3));
      const pr = progress(r);
      if (!S.won && r && !S.words) { try { S.words = deathText(r, pr); } catch (e) { S.words = ['敌潮淹没了你的防线', '']; } }
      let words = S.won ? ['霓虹都市被你割得一干二净', ''] : S.words || ['敌潮淹没了你的防线', ''];
      if (S.endless) {
        const e = S.endless, rec = e.rec;
        words = ['胜利 · 无尽第 ' + e.fight + ' 战', (e.beaten ? '击败 ' + e.beaten + ' 个无尽首领' : '倒在第一个无尽首领前') + (rec && rec.newBest ? ' · 新纪录！' : rec && rec.best ? ' · 纪录 ' + rec.best + ' 个' : '')];
      }
      g.save(); g.globalAlpha = sa;
      UI.text(g, words[0], L.W / 2, ty + 44, 14, S.won ? 'rgba(220,228,255,0.85)' : '#ffd0dc', 'center', S.won ? '600' : '800');
      if (words[1]) { g.globalAlpha = sa * 0.85; UI.text(g, words[1], L.W / 2, ty + 63, 12, 'rgba(200,210,255,0.8)', 'center', '600'); }
      g.restore();
      if (!r) return;
      // stats panel: each number rolls up when its row lands
      const roll = (i, v) => { const k = Math.min(1, Math.max(0, (S.t - ROW0 - i * ROW_DT) / 0.4)); return Math.round(v * (1 - Math.pow(1 - k, 3))); };
      const rows = [
        ['到达', () => (S.endless ? '无尽 · 第 ' + S.endless.fight + ' 战' : '第 ' + r.act + ' 幕 · 第 ' + (r.floor || 0) + ' 层')],
        ['击杀', (i) => String(roll(i, st0.kills || 0))],
        ['单回合最多击杀', (i) => String(roll(i, st0.best || 0))],
        ['战斗胜利', (i) => roll(i, st0.fights || 0) + ' 场（精英 ' + (st0.elites || 0) + ' · 首领 ' + (st0.bosses || 0) + '）'],
        ['牌组', (i) => roll(i, r.deck.length) + ' 张'],
        ['金币', (i) => String(roll(i, r.gold))],
      ];
      const barH = S.won ? 0 : 46;
      const py = ty + 84, ph = 22 + rows.length * 28 + (r.relics.length ? 44 : 0) + barH;
      UI.panel(g, 24, py, L.W - 48, ph, S.won ? 'rgba(255,225,74,0.7)' : 'rgba(255,59,92,0.7)', 0.88);
      rows.forEach((row, i) => {
        const kk = Math.min(1, Math.max(0, (S.t - ROW0 - i * ROW_DT) / 0.2));
        g.save(); g.globalAlpha = kk; g.translate((1 - kk) * 30, 0);
        UI.text(g, row[0], 42, py + 24 + i * 28, 14, 'rgba(200,210,255,0.8)', 'left', '700');
        UI.text(g, row[1](i), L.W - 42, py + 24 + i * 28, 15, '#ffffff', 'right', '900');
        g.restore();
      });
      let y = py + 22 + rows.length * 28;
      if (!S.won) {
        // how far the run got
        const k = Math.min(1, Math.max(0, (S.t - ROW0) / 1.2)), f = pr.total ? pr.done / pr.total * k : 0;
        const bx = 42, bw = L.W - 84;
        UI.rr(g, bx, y + 2, bw, 10, 5); g.fillStyle = 'rgba(30,20,50,0.9)'; g.fill(); g.strokeStyle = 'rgba(255,90,120,0.5)'; g.lineWidth = 1; g.stroke();
        if (f > 0) { UI.rr(g, bx, y + 2, Math.max(10, bw * f), 10, 5); g.fillStyle = '#ff3b5c'; g.fill(); }
        for (let a = 1; a < pr.acts; a++) { g.fillStyle = 'rgba(255,255,255,0.5)'; g.fillRect(bx + bw * a / pr.acts - 1, y, 2, 14); }
        UI.text(g, '离通关还差 ' + pr.left + ' 层', L.W / 2, y + 28, 13, '#ffd0dc', 'center', '800');
        y += barH;
      }
      if (r.relics.length) {
        y += 8;
        const n = Math.min(r.relics.length, 9);
        for (let i = 0; i < n; i++) UI.relicIcon(g, r.relics[i], 46 + i * 34, y + 6, 26);
        if (r.relics.length > n) UI.text(g, '+' + (r.relics.length - n), 46 + n * 34, y + 6, 12, '#ffe14a', 'left', '900');
        UI.button(g, 'relics', 30, y - 18, L.W - 60, 48, '遗物', { hidden: true });
      }
      // rating badge (stamped in after the stats)
      const rt = S.t - (ROW0 + rows.length * ROW_DT + 0.15);
      if (rt > 0) {
        const [grade, gc] = rating(r, S.won, pr);
        const rk = Math.min(1, rt / 0.25), rsc = 1.4 - 0.4 * rk * rk;
        g.save(); g.translate(L.W - 62, py - 22); g.rotate(0.18); g.scale(rsc, rsc); g.globalAlpha = Math.min(1, 0.3 + rk);
        g.beginPath(); g.arc(0, 0, 26, 0, Math.PI * 2); g.fillStyle = 'rgba(10,6,24,0.92)'; g.fill();
        g.strokeStyle = gc; g.lineWidth = 3; g.shadowColor = gc; g.shadowBlur = 14; g.stroke(); g.shadowBlur = 0;
        UI.neonText(g, grade, 0, 1, 30, gc);
        g.restore();
      }
      const bw = (L.W - 48) / 2, by = L.H - sb - 80;
      UI.button(g, 'deck', 16, by - 62, L.W - 32, 48, '查看牌组', { color: '#b37bff', size: 14 });
      UI.button(g, 'menu', 16, by, bw, 58, '主菜单', { color: '#9aa3c8', size: 16 });
      UI.button(g, 'again', 32 + bw, by, bw, 58, '再来一局', { primary: true, color: S.won ? '#ffe14a' : '#ff33aa', size: 17 });
      // meta-1: "图鉴已集齐" stamp (nothing left to unlock), or a reminder of what this run unlocked
      const ly = by - 62 - 22;
      if (S.complete && S.t >= REVEAL_AT - 0.4) {
        const k = Math.min(1, (S.t - REVEAL_AT + 0.4) / 0.25), sc = 1.5 - 0.5 * k * k;
        g.save(); g.translate(L.W / 2, ly); g.rotate(-0.04); g.scale(sc, sc); g.globalAlpha = Math.min(1, 0.2 + k);
        UI.neonText(g, '✦ 图鉴已集齐 ✦', 0, 0, 18, '#ffe14a');
        g.restore();
      } else if (S.rv && S.rv.closed) {
        UI.text(g, '本局解锁 ' + ((S.unlocks.schools || []).length ? '新流派 ' + S.unlocks.schools.map((x) => UI.SCHOOL_NAME[x] || x).join('、') + '、' : '') + (S.unlocks.cards.length ? S.unlocks.cards.length + ' 张新卡' : '') + (S.unlocks.cards.length && S.unlocks.relics.length ? '、' : '') + (S.unlocks.relics.length ? S.unlocks.relics.length + ' 件' + (S.unlocks.relics.every((id) => relicKind(id) === '首领遗物') ? '首领遗物' : '遗物') : '') + ' · 去主菜单的图鉴看看', L.W / 2, ly - (S.goal ? 18 : 0), 12, '#d8c0ff', 'center', '800');
      }
      if (S.goal && !S.complete && S.t >= REVEAL_AT && (!S.rv || S.rv.closed)) {
        const k = Math.min(1, (S.t - REVEAL_AT) / 0.4);
        g.save(); g.globalAlpha = k;
        UI.text(g, '下一批解锁：' + (S.goal.school ? '新流派 ' + (UI.SCHOOL_NAME[S.goal.school] || S.goal.school) + '（开局可选）' : S.goal.name + '（' + S.goal.n + '）') + ' · ' + S.goal.hint.replace(/解锁$/, ''), L.W / 2, ly, 12, '#9ff3ff', 'center', '800');
        g.restore();
      }
      if (S.rv && !S.rv.closed && S.t >= REVEAL_AT) { UI.layer = 2; Reveal.draw(g, L, S.rv); UI.layer = 0; }
    },
    onTap(x, y) { if (S.daily) return; if (S.rv && !S.rv.closed && S.t >= REVEAL_AT) Reveal.skip(S.rv, L0()); },
    onButton(id, b) {
      const r = run();
      if (S.daily) return G.DailyUI.end.onButton(id, r);
      if (id.startsWith('rv:')) return Reveal.button(S.rv, id, b);
      if (id === 'again') { G.Audio.play('pick'); G.Flow.newGame(); }
      else if (id === 'menu') { G.Audio.play('click'); G.Flow.run = null; G.Screens.go('menu'); }
      else if (id === 'deck' && r) UI.openDeck(r.deck.slice());
      else if (id === 'relics' && r) UI.openRelics(r.relics);
    },
  });
})();
