// 每日挑战 screens (docs/design/daily.md §3.4, §6.3, §7.2, §7.4): the intro screen 'daily' (the day's problem, record and
// the §6.3 buttons) and the daily end screen (end-ui.js hands a daily run's results screen to G.DailyUI.end).
// Game text is 简体 here; 繁體 comes from src/ui/zh-hant-table.js. Nothing here flashes (减少闪光 needs no switch).
(function () {
  const UI = G.UI, Col = G.Colors;
  const ORANGE = '#ff9a3c', BOON = '#7dff8a', BANE = '#ff3b5c';
  const md = (key) => (+String(key).slice(4, 6)) + '月' + (+String(key).slice(6, 8)) + '日';
  const ruleDef = (id) => (G.Data.dailyRules && G.Data.dailyRules[id]) || { name: id, text: '' };
  const ruleNames = (rules) => (rules || []).map((id) => ruleDef(id).name).join(' ＋ ');
  // a rule's §4.1 text; 馈赠's {relic} is the day's school relic
  function ruleText(id, school) {
    const r = ruleDef(id);
    let t = r.text || '';
    if (t.indexOf('{relic}') >= 0) {
      const rid = r.relicBySchool && r.relicBySchool[school];
      t = t.replace('{relic}', (rid && G.Data.relics[rid] && G.Data.relics[rid].name) || rid || '');
    }
    return t;
  }
  const dhText = (dh) => '难度系数 ×' + ((dh || 100) / 100).toFixed(2);
  const today = () => G.Daily.dateKey(Date.now());

  // ---------------- intro screen ----------------
  const S = { t: 0, key: null, st: 'new', prob: null, slot: null, open: null, day: null, best: null, streak: 0 };
  // the problem the screen shows: today's result (done / practice: practice replays it), the running run's, else today's
  function problem(st, key, slot, day) {
    if ((st === 'done' || st === 'practice') && day && day.sc) return { school: day.sc, rules: day.r || [], boss: day.bo, Dh: day.dh };
    if (st === 'running' && slot && slot.daily) return { school: slot.daily.school, rules: slot.daily.rules, boss: slot.daily.boss, Dh: slot.daily.Dh };
    const sp = G.Daily.spec(key);
    return { school: sp.school, rules: sp.rules, boss: sp.boss, Dh: sp.Dh };
  }
  // the §6.3 buttons of a state: [id, label, primary]
  function buttonsOf() {
    switch (S.st) {
      case 'stale': return [['resume', '继续 ' + md(S.open ? S.open.d : S.slot.daily.date) + '的挑战', true], ['start', '开始挑战', false]];
      case 'running': return [['resume', '继续挑战', true]];
      case 'practice': return [['resume', '继续练习', true], ['restart', '重新练习', false]];
      case 'done': case 'clock': return [['practice', '练习一次', true]];
      default: return [['start', '开始挑战', true]];
    }
  }
  // a boon / bane card: tag chip + name, the rule text wrapped below. Returns the y under it.
  function ruleCard(g, L, y, kind, id, school) {
    const color = kind === 'boon' ? BOON : BANE, x = 24, w = L.W - 48;
    g.font = G.font(13, '600');
    const lines = UI.wrap(g, ruleText(id, school), w - 28, 2);
    const h = 40 + lines.length * 18;
    UI.panel(g, x, y, w, h, Col.rgba(color, 0.75), 0.9);
    g.fillStyle = Col.rgba(color, 0.08); UI.rr(g, x, y, w, h, 12); g.fill();
    const tag = kind === 'boon' ? '好处' : '代价';
    UI.rr(g, x + 12, y + 9, 42, 20, 10); g.fillStyle = Col.rgba(color, 0.22); g.fill(); g.strokeStyle = color; g.lineWidth = 1; g.stroke();
    UI.text(g, tag, x + 33, y + 19.5, 12, color, 'center', '900');
    UI.text(g, ruleDef(id).name, x + 64, y + 19.5, 17, '#ffffff', 'left', '900');
    lines.forEach((ln, i) => UI.text(g, ln, x + 14, y + 44 + i * 18, 13, 'rgba(225,230,255,0.92)', 'left', '600'));
    return y + h;
  }
  UI.screen('daily', {
    enter() {
      S.t = 0;
      S.key = today();
      S.slot = G.Save.loadDaily();
      S.st = G.DailyStore.status(S.key, S.slot);
      const data = G.DailyStore.data;
      S.open = data.open;
      S.day = G.DailyStore.day(S.key);
      S.best = data.best;
      S.streak = G.DailyStore.streak(S.key);
      S.prob = problem(S.st, S.key, S.slot, S.day);
    },
    update(dt) { S.t += dt; },
    draw(g, L) {
      UI.backdrop(g, L, ORANGE, S.t);
      const st = L.safe ? L.safe.top : 0, sb = L.safe ? L.safe.bottom : 0, P = S.prob;
      const a = Math.min(1, S.t / 0.25);
      g.save(); g.globalAlpha = a;
      let y = st + 50;
      UI.neonText(g, '每日挑战 · ' + md(S.key), L.W / 2, y, 24, ORANGE);
      y += 36;
      UI.text(g, '今日流派：' + (UI.SCHOOL_NAME[P.school] || P.school), L.W / 2, y, 15, (Col.school && Col.school[P.school]) || '#ffffff', 'center', '800');
      y += 24;
      UI.text(g, '今日首领：' + ((G.Data.enemies[P.boss] || {}).name || P.boss), L.W / 2, y, 15, '#ffd0dc', 'center', '800');
      y += 20;
      y = ruleCard(g, L, y, 'boon', P.rules[0], P.school) + 10;
      y = ruleCard(g, L, y, 'bane', P.rules[1], P.school) + 22;
      UI.text(g, dhText(P.Dh), L.W / 2, y, 15, '#ffe14a', 'center', '900');
      y += 26;
      if (S.st === 'done' && S.day) { UI.text(g, '今日已完成 · ' + S.day.s + ' 分', L.W / 2, y, 14, BOON, 'center', '900'); y += 22; }
      UI.text(g, S.best ? '历史最高 ' + S.best.s + ' 分' : '还没有纪录', L.W / 2, y, 13, 'rgba(220,228,255,0.9)', 'center', '700');
      y += 20;
      if (S.streak > 0) { UI.text(g, '连续 ' + S.streak + ' 天', L.W / 2, y, 13, 'rgba(220,228,255,0.9)', 'center', '700'); y += 20; }
      if (S.st === 'clock') { UI.text(g, '手机日期早于上次游玩的日期，今天只能练习。', L.W / 2, y, 12, ORANGE, 'center', '800'); y += 20; }
      UI.text(g, '每天只有第一局计分，之后是练习。', L.W / 2, y + 2, 12, 'rgba(180,190,230,0.7)', 'center', '600');
      g.restore();
      // buttons, bottom up: 返回 last
      const bs = buttonsOf(), bw = L.W - 64, bx = 32;
      let by = L.H - sb - 24 - 48;
      UI.button(g, 'back', bx, by, bw, 48, '返回', { color: '#9aa3c8', size: 15 });
      for (let i = bs.length - 1; i >= 0; i--) {
        const [id, label, primary] = bs[i], h = primary ? 56 : 48;
        by -= h + 12;
        UI.button(g, id, bx, by, bw, h, label, { primary, color: primary ? ORANGE : '#ffcf9a', size: primary ? 19 : 16 });
      }
    },
    onButton(id) {
      if (id === 'back') { G.Audio.play('click'); G.Screens.go('menu', {}); return; }
      if (id === 'resume') { G.Audio.play('pick'); G.Flow.resumeDaily(); return; }
      if (id === 'start' && S.st === 'stale') {
        const d = md(S.open ? S.open.d : S.slot.daily.date);
        UI.openConfirm({ title: d + '的挑战还没打完', text: '开始今天的挑战，会按目前进度结算 ' + d + '的成绩。', ok: '结算并开始', okColor: ORANGE, color: ORANGE,
          onOk() { G.Audio.play('pick'); G.Flow.newDaily(); } });
        return;
      }
      if (id === 'start' || id === 'restart' || id === 'practice') { G.Audio.play('pick'); G.Flow.newDaily(); }
    },
  });

  // ---------------- end screen (a daily run) ----------------
  const E = { t: 0, won: false, quit: false, last: null, best: null, k: 0, practiceBtn: false, confetti: false };
  // capped kills of a log (§5.1: normal / elite = roster, boss = KILL_CAP_BOSS)
  function killsOf(log) {
    let k = 0;
    for (const e of log || []) if (Array.isArray(e)) k += Math.min(e[3] | 0, e[0] === 'b' ? G.Daily.KILL_CAP_BOSS : e[4] | 0);
    return k;
  }
  const End = {
    enter(r, ctx) {
      E.t = 0; E.confetti = false;
      E.won = (ctx && ctx.result === 'won') || r.over === 'won';
      E.quit = !E.won && !!((ctx && ctx.dailyQuit) || r.dailyQuit);
      let last = null;
      try { last = G.DailyStore.settle(r, E.won ? 'won' : E.quit ? 'quit' : 'lost'); } catch (e) { last = null; }
      if (!last) {
        // settled before under another `last` (should not happen): show the score of the run itself
        const d = r.daily, sc = G.Daily.score(d.log || [], { hp: r.hp, maxHp: r.maxHp, Dh: d.Dh, rules: d.rules });
        last = { id: d.id, d: d.date, practice: true, quit: E.quit, s: sc.s, raw: sc.raw, parts: sc.parts, dh: d.Dh, prevBest: null, newBest: false, streak: 0 };
      }
      E.last = last;
      E.best = G.DailyStore.best;
      E.k = killsOf(r.daily.log);
      E.practiceBtn = !last.practice && r.daily.date === today();
      G.Audio.play(E.won ? 'victory' : 'defeat');
    },
    update(dt) {
      E.t += dt;
      if (!E.confetti && E.t > 0.5) {
        E.confetti = true;
        if (E.last && E.last.newBest && !E.last.practice) UI.confetti(UI.L(), ['#ffe14a', ORANGE, '#44eeff'], 4);
      }
    },
    draw(g, L, r) {
      const last = E.last, st = L.safe ? L.safe.top : 0, sb = L.safe ? L.safe.bottom : 0;
      const color = last.practice ? '#9aa3c8' : E.won ? '#ffe14a' : E.quit ? ORANGE : '#ff3b5c';
      UI.backdrop(g, L, color, UI.t);
      const fade = (t0) => Math.min(1, Math.max(0, (E.t - t0) / 0.3));
      let y = st + Math.max(60, L.H * 0.08);
      UI.neonText(g, '每日挑战 · ' + md(last.d), L.W / 2, y, 24, ORANGE);
      y += 34;
      const head = last.practice ? '练习 · 不计分' : E.quit ? '已按进度结算' : E.won ? '通关' : '阵亡';
      UI.text(g, head, L.W / 2, y, 16, last.practice ? '#c8d0f0' : color, 'center', '900');
      y += 24;
      // score breakdown (§7.4)
      const p = last.parts || [0, 0, 0, 0];
      const rows = [['击杀 ' + E.k + ' × 5', String(p[0])], ['速度', String(p[1])]];
      if (p[2] > 0) { rows.push(['击败首领', String(p[2])]); rows.push(['剩余生命 ' + r.hp + '/' + r.maxHp, String(p[3])]); }
      rows.push([dhText(last.dh), '']);
      const ph = 16 + rows.length * 28;
      UI.panel(g, 24, y, L.W - 48, ph, Col.rgba(color, 0.7), 0.88);
      rows.forEach((row, i) => {
        g.save(); g.globalAlpha = fade(0.2 + i * 0.12);
        const ry = y + 22 + i * 28;
        UI.text(g, row[0], 42, ry, 14, 'rgba(200,210,255,0.85)', 'left', '700');
        if (row[1]) UI.text(g, row[1], L.W - 42, ry, 15, '#ffffff', 'right', '900');
        g.restore();
      });
      y += ph + 30;
      // the score
      g.save(); g.globalAlpha = fade(0.3 + rows.length * 0.12);
      if (!last.practice) { UI.text(g, '今日分数', L.W / 2, y, 13, 'rgba(220,228,255,0.85)', 'center', '800'); y += 34; }
      else y += 18;
      UI.neonText(g, String(last.s), L.W / 2, y, 44, last.practice ? '#c8d0f0' : '#ffe14a');
      y += 40;
      if (!last.practice) {
        const rec = last.newBest ? (last.prevBest == null ? '首个纪录' : '新纪录！') : last.prevBest != null ? '差 ' + (last.prevBest - last.s + 1) + ' 分破纪录' : '';
        if (rec) { UI.text(g, rec, L.W / 2, y, 16, last.newBest ? '#ffe14a' : '#ffcf9a', 'center', '900'); y += 26; }
      }
      if (E.best) { UI.text(g, '历史最高 ' + E.best.s, L.W / 2, y, 13, 'rgba(220,228,255,0.9)', 'center', '700'); y += 20; }
      if (!last.practice) { UI.text(g, '连续 ' + last.streak + ' 天', L.W / 2, y, 13, 'rgba(220,228,255,0.9)', 'center', '700'); y += 20; }
      if (!last.practice && last.newBest) UI.text(g, '记得到主菜单「导出存档」备份纪录。', L.W / 2, y + 4, 12, BOON, 'center', '800');
      g.restore();
      // buttons: 查看牌组 / 主菜单 (+ 练习一次 after an official run of today); never 再来一局
      const by = L.H - sb - 80;
      UI.button(g, 'deck', 16, by - 62, L.W - 32, 48, '查看牌组', { color: '#b37bff', size: 14 });
      if (E.practiceBtn) {
        const bw = (L.W - 48) / 2;
        UI.button(g, 'menu', 16, by, bw, 58, '主菜单', { color: '#9aa3c8', size: 16 });
        UI.button(g, 'dpractice', 32 + bw, by, bw, 58, '练习一次', { primary: true, color: ORANGE, size: 17 });
      } else UI.button(g, 'menu', 16, by, L.W - 32, 58, '主菜单', { color: '#9aa3c8', size: 16 });
    },
    onButton(id, r) {
      if (id === 'menu') { G.Audio.play('click'); G.Flow.run = null; G.Screens.go('menu', {}); }
      else if (id === 'deck' && r) UI.openDeck(r.deck.slice());
      else if (id === 'dpractice') { G.Audio.play('pick'); G.Flow.newDaily(); }
    },
  };

  G.DailyUI = { md, ruleNames, ruleText, end: End };
})();
