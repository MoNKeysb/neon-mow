// Main menu (new game / continue), starter pick (run.pending 'starter'), act transition (after the boss).
(function () {
  const UI = G.UI, Col = G.Colors;
  const run = () => G.Flow && G.Flow.run;
  const SETTINGS_KEY = 'neon-settings-v1';
  function loadSettings() { try { return JSON.parse(G.LocalStore.getItem(SETTINGS_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function saveSettings(s) { try { G.LocalStore.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch (e) { /* ignore */ } }

  // ---------------- main menu ----------------
  const M = { save: null, drift: [], t: 0, zapT: 1.2 };
  const SHAPES = ['diamond', 'triangle', 'hex', 'square', 'star', 'circle', 'cross'];
  const COLORS = ['#ff33aa', '#44eeff', '#ffe14a', '#ff8a2a', '#7dff8a', '#b37bff'];
  UI.screen('menu', {
    enter() {
      // a new version of the home-screen app took over while a run was going: load it now that we are back here
      if (G.PWA && G.PWA.updateReady && typeof location !== 'undefined') { G.PWA.updateReady = false; location.reload(); return; }
      M.save = null;
      try { M.save = G.Save.load(); } catch (e) { M.save = null; }
      M.t = 0; M.zapT = 1.2;
      M.drift = [];
      for (let i = 0; i < 14; i++) M.drift.push(newDrift(true));
      M.settings = loadSettings();
      M.rv = null; M.rvKey = null;
      // daily-ui (docs/design/daily.md §3.4, §6.4, §7.1): settle an official daily run whose save is gone, remember the
      // largest date seen (clock state), then the 每日挑战 button's subtitle for today's state
      M.recovered = null; M.dailySub = '';
      if (G.DailyStore && G.Daily) {
        try {
          const today = G.Daily.dateKey(Date.now());
          M.recovered = G.DailyStore.recover(today, G.Save.loadDaily());
          G.DailyStore.touchMaxKey(today);
          M.dailySub = dailySub(today);
        } catch (e) { M.dailySub = ''; }
      }
    },
    update(dt) {
      M.t += dt;
      const L = UI.L();
      // hotfix-m5a (acceptance-m5a S1-1): unlocks granted outside the end screen (catch-up on load / after the cloud
      // merge / after an import, an abandoned run, veteran migration) play the end screen's reveal here, once
      if (G.Meta && G.EndReveal) {
        if (!M.rv) {
          // (acceptance-m5a-2 suggestion 1: in the artifact, only once the cloud meta has merged in, G.Flow.metaSettled)
          if (M.t > 0.6 && !Backup.isOpen() && !UI.overlay && !(G.Flow && G.Flow.metaSettled === false) && G.Meta.revealKey()) {
            const p = G.Meta.pendingReveal();
            if (p) { M.rv = G.EndReveal.create(p, { title: '新内容已解锁', max: 20 }); M.rvKey = p.key; }
          }
        } else {
          G.EndReveal.update(M.rv, dt, L);
          if (M.rv.closed) { G.Meta.ackReveal(M.rvKey); M.rv = null; M.rvKey = null; }
        }
      }
      for (const d of M.drift) { d.y += d.vy * dt; d.r += d.vr * dt; if (d.y > L.H + 30) Object.assign(d, newDrift(false)); }
      // every so often a bolt zaps one of the drifting shapes (shatters it)
      M.zapT -= dt;
      if (M.zapT <= 0) {
        M.zapT = 1.4 + Math.random() * 1.6;
        const cand = M.drift.filter(d => d.y > 120 && d.y < L.H * 0.55);
        if (cand.length) {
          const d = cand[(Math.random() * cand.length) | 0];
          UI.burst(d.x, d.y, d.color, 16, { kind: 'shard', speed: [80, 260], life: [0.3, 0.7] });
          UI.burst(d.x, d.y, '#ffffff', 8, { speed: [150, 380], life: [0.1, 0.25] });
          M.bolt = { x0: L.W / 2 + (Math.random() - 0.5) * 60, y0: 120, x1: d.x, y1: d.y, t: 0, color: d.color };
          Object.assign(d, newDrift(false));
        }
      }
      if (M.bolt) { M.bolt.t += dt; if (M.bolt.t > 0.22) M.bolt = null; }
    },
    draw(g, L) {
      const t = M.t;
      UI.backdrop(g, L, '#ff33aa', t);
      // drifting enemy shapes
      for (const d of M.drift) {
        g.save(); g.globalAlpha = d.a;
        g.translate(d.x, d.y); g.rotate(d.r);
        const spr = G.BattleRender.enemySprite(d.shape, d.color, d.s, 'base', d.p);
        g.drawImage(spr, -d.s / 2, -d.s / 2, d.s, d.s);
        g.restore();
      }
      if (M.bolt) {
        const b = M.bolt;
        g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = 1 - b.t / 0.22;
        g.strokeStyle = b.color; g.lineWidth = 3; g.shadowColor = b.color; g.shadowBlur = 12;
        g.beginPath(); g.moveTo(b.x0, b.y0);
        for (let i = 1; i < 6; i++) { const k = i / 6; g.lineTo(b.x0 + (b.x1 - b.x0) * k + (Math.random() - 0.5) * 22, b.y0 + (b.y1 - b.y0) * k); }
        g.lineTo(b.x1, b.y1); g.stroke(); g.restore();
      }
      const st = L.safe ? L.safe.top : 0, sb = L.safe ? L.safe.bottom : 0;
      // title
      const ty = st + Math.max(110, L.H * 0.2);
      const k = Math.min(1, t / 0.6), pop = UI.easeOutBack(k);
      g.save(); g.translate(L.W / 2, ty); g.scale(pop, pop);
      const flick = (Math.sin(t * 23) > 0.96) ? 0.6 : 1;
      g.globalAlpha = flick;
      UI.neonText(g, '荣耀的传说', 0, 0, 54, '#ff33aa');
      g.globalAlpha = 1;
      g.restore();
      // daily-ui (§3.6): game text is 简 / 繁 only - the English subtitle is gone, the tagline moves up
      UI.text(g, '成群敌人压下来，用范围牌一口气割掉', L.W / 2, ty + 44, 13, 'rgba(210,220,255,0.75)', 'center', '600');
      // endless-1: the endless record (most endless bosses one run beat)
      const eb = G.Meta && G.Meta.stats ? G.Meta.stats().endlessBest || 0 : 0;
      if (eb > 0) UI.text(g, '无尽纪录：击败 ' + eb + ' 个首领', L.W / 2, ty + 66, 12, '#ffe14a', 'center', '800');
      // daily-ui (§6.4): an official daily run settled on the way in (its save was gone)
      if (M.recovered && M.t < 10) UI.text(g, '上次的正式挑战已按进度结算：' + M.recovered.s + ' 分', L.W / 2, ty + 88, 12, '#ff9a3c', 'center', '800');
      // buttons (§7.1: the 每日挑战 row is 52 + 10, 46 + 10 when L.H < 720; the bottom margin stays 56)
      // daily-ui: on a small frame the button is 46 tall, but never under the 44 CSS px touch minimum when 48 or less
      // reaches it (a 360-wide phone: 48); on frames where even 48 cannot (320 wide) it stays 46 like §7.1 says
      const bw = 250, bx = (L.W - bw) / 2, small = L.H < 720, minTap = 44 / (L.scale || 1);
      const dh = !small ? 52 : minTap <= 48 ? Math.max(46, Math.ceil(minTap - 0.01)) : 46;
      let by = Math.max(ty + 110, L.H - sb - (304 + dh + 10));
      const s = M.save;
      if (s) {
        UI.button(g, 'continue', bx, by, bw, 62, '继续', { primary: true, color: '#44eeff', size: 20, sub: (s.endless ? UI.endlessLabel(s) : '第 ' + s.act + ' 幕 · 第 ' + (s.floor || 0) + ' 层') + ' · 生命 ' + s.hp + '/' + s.maxHp });
        by += 76;
        UI.button(g, 'new', bx, by, bw, 52, '新游戏', { color: '#ff33aa', size: 17 });
      } else {
        UI.button(g, 'new', bx, by, bw, 62, '新游戏', { primary: true, color: '#ff33aa', size: 20, sub: '9 张初始牌 + 1 张流派牌' });
      }
      by += s ? 66 : 76;
      UI.button(g, 'daily', bx, by, bw, dh, '每日挑战', { color: '#ff9a3c', size: small ? 16 : 17, sub: M.dailySub || '' });
      by += dh + 10;
      const rf = G.FX && G.FX.reduceFlash != null ? !!G.FX.reduceFlash : !!(M.settings && M.settings.reduceFlash);  // the pause menu can change it too
      // bottom row (thumb zone): codex (with a red dot for unseen unlocks) + reduce flash
      const cw = 146, fw = bw - cw - 10;
      const meta = G.Meta ? G.Meta.stats() : null;
      UI.button(g, 'codex', bx, by, cw, 48, '图鉴', { color: '#b37bff', size: 16, sub: meta ? meta.collected + ' / ' + meta.total : '' });
      if (G.Meta && G.Meta.hasNew()) {
        const n = G.Meta.newUnlocks().length, dx = bx + cw - 6, dy = by + 6, pr = 1 + 0.12 * Math.sin(t * 6);
        g.save();
        g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.5; g.drawImage(G.Canvas.glow('#ff3b5c'), dx - 18, dy - 18, 36, 36);
        g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
        const rx = n > 9 ? 12 : 9;  // playtest-3 N2: two digits fit (99+ above that)
        g.beginPath(); g.ellipse ? g.ellipse(dx, dy, rx * pr, 9 * pr, 0, 0, Math.PI * 2) : g.arc(dx, dy, rx * pr, 0, Math.PI * 2); g.fillStyle = '#ff2a55'; g.fill();
        g.lineWidth = 1.5; g.strokeStyle = '#ffffff'; g.stroke();
        g.restore();
        UI.text(g, n > 99 ? '99+' : String(n), dx, dy + 0.5, 10, '#ffffff', 'center', '900');
      }
      UI.button(g, 'flash', bx + cw + 10, by, fw, 48, '减少闪光', { color: '#9aa3c8', size: 12, sub: rf ? '开' : '关' });
      // save backup (move progress between the claude.ai artifact and the home-screen app, or to a new phone)
      by += 58;
      const hw = (bw - 10) / 2;
      UI.button(g, 'export', bx, by, hw, 48, '导出存档', { color: '#7dff8a', size: 14 });
      UI.button(g, 'import', bx + hw + 10, by, hw, 48, '导入存档', { color: '#ffe14a', size: 14 });
      UI.text(g, '版本 ' + (G.VERSION || 1), L.W - 10, L.H - sb - 10, 10, 'rgba(150,160,200,0.4)', 'right', '600');
      drawLangToggle(g, L, st);
      if (M.rv && !M.rv.closed) { UI.layer = 2; G.EndReveal.draw(g, L, M.rv); UI.layer = 0; }
    },
    onTap(x, y) {
      if (M.rv && !M.rv.closed) { G.EndReveal.skip(M.rv, UI.L()); return; }
      versionTap(x, y);
    },
    onButton(id, b) {
      if (id.startsWith('rv:')) { if (M.rv) G.EndReveal.button(M.rv, id, b); return; }
      if (id === 'continue') { G.Audio.play('pick'); G.Flow.resume(); }
      else if (id === 'lang') {
        if (G.I18n) { G.I18n.toggle(); M.settings = loadSettings(); }
        G.Audio.play('click');
      } else if (id === 'gfx') {
        if (G.Gfx) { G.Gfx.toggle(); M.settings = loadSettings(); }
        G.Audio.play('click');
      } else if (id === 'm3d') {
        // 立体敌人 开 / 关 (commit 6 part A): only on 画质 高; on 低, or with '#3d' / '#no3d' in the address (commit 6B), the
        // pill is dimmed and a tap does nothing
        if (!G.Gfx || !G.Gfx.high || !G.Model3D || !G.Model3D.wake || model3dForced()) { G.Audio.play('deny'); return; }
        // unavailable: a tap tries a failed WebGL 2 probe again (wake(); the setting is not changed); anything else stays off
        if (model3dUnavailable()) { let st = 'failed'; try { st = G.Model3D.wake(); } catch (e) { /* stays off */ } G.Audio.play(st === 'failed' || st === 'file' ? 'deny' : 'click'); return; }
        M.settings = Object.assign(loadSettings(), { model3d: !model3dOn() });
        saveSettings(M.settings);
        applyModel3d();
        G.Audio.play('click');
      } else if (id === 'new') {
        if (M.save) {
          UI.openConfirm({ title: '开始新游戏？', text: '当前进度（' + (M.save.endless ? UI.endlessLabel(M.save) : '第 ' + M.save.act + ' 幕 第 ' + (M.save.floor || 0) + ' 层') + '）会被覆盖。', ok: '开始', okColor: '#ff33aa', color: '#ff33aa',
            onOk() {
              G.Audio.play('pick');
              // hotfix-m5a: the overwritten run counts as abandoned (G.Meta.abandonRun, like 放弃本局)
              try { if (G.Meta && M.save) G.Meta.abandonRun(M.save); } catch (e) { /* never block a new game */ }
              // endless-1: a cleared run was already settled; its endless record still counts
              try { if (G.Meta && M.save && M.save.endless) G.Meta.recordEndless(M.save); } catch (e) { /* never block a new game */ }
              G.Flow.newGame();
            } });
        } else { G.Audio.play('pick'); G.Flow.newGame(); }
      } else if (id === 'daily') { G.Audio.play('select'); G.Screens.go('daily', {});
      } else if (id === 'codex') { G.Audio.play('select'); G.Screens.go('codex', { from: 'menu' });
      } else if (id === 'flash') {
        M.settings = Object.assign(loadSettings(), { reduceFlash: !(G.FX && G.FX.reduceFlash != null ? G.FX.reduceFlash : M.settings && M.settings.reduceFlash) });
        saveSettings(M.settings); G.FX.reduceFlash = !!M.settings.reduceFlash; G.Audio.play('click');
      } else if (id === 'export') { G.Audio.play('select'); Backup.openExport();
      } else if (id === 'import') { G.Audio.play('select'); Backup.openImport(); }
    },
  });

  // daily-ui (§7.1): the 每日挑战 subtitle of a §6.3 state
  function dailySub(today) {
    const slot = G.Save.loadDaily();
    const st = G.DailyStore.status(today, slot);
    if (st === 'clock') return '今天只能练习';
    if (st === 'running') return '进行中 · 第 ' + ((slot && slot.floor) || 0) + ' 层';
    if (st === 'stale') { const o = G.DailyStore.data.open; return G.DailyUI.md(o ? o.d : slot.daily.date) + '的挑战未完成'; }
    if (st === 'done' || st === 'practice') { const d = G.DailyStore.day(today); return '今日 ' + (d ? d.s : 0) + ' 分'; }
    return G.DailyUI.ruleNames(G.Daily.spec(today).rules);
  }

  // ---------------- save backup dialog (DOM: the code must be selectable / pasteable) ----------------
  // Export: the code (G.Save.Backup) goes to the clipboard; when the clipboard is refused (e.g. inside the claude.ai
  // frame) the text stays on screen, selected, for a long-press copy. Import: paste -> check -> confirm -> overwrite.
  // Looks like the canvas dialogs (dark panel, neon border, gradient buttons); every button is >= 48 CSS px tall.
  const Backup = G.MenuBackup = {
    el: null,
    isOpen() { return !!Backup.el; },
    close() {
      if (!Backup.el) return;
      Backup.el.remove(); Backup.el = null;
      if (G.Input) G.Input.enabled = true;
    },
    // {title, color, text, value, readonly, placeholder, buttons:[{id, label, color, primary, hidden}], onButton(id)}
    open(o) {
      const T = (x) => (G.I18n ? G.I18n.t(x) : x);
      Backup.close();
      if (G.Input) G.Input.enabled = false; // the canvas underneath ignores pointer input while the dialog is up
      const color = o.color || '#44eeff';
      const root = document.createElement('div');
      root.id = 'neon-backup';
      root.style.cssText = 'position:fixed;left:0;top:0;right:0;bottom:0;z-index:20;background:rgba(3,3,12,0.86);display:flex;align-items:center;justify-content:center;' +
        'padding:calc(env(safe-area-inset-top) + 12px) 12px calc(env(safe-area-inset-bottom) + 12px);box-sizing:border-box;font-family:' + G.FONT + ';color:#fff;touch-action:manipulation';
      const panel = document.createElement('div');
      panel.style.cssText = 'width:100%;max-width:366px;max-height:100%;overflow:auto;box-sizing:border-box;padding:18px 14px 14px;border-radius:12px;' +
        'background:rgba(10,10,32,0.96);border:1.5px solid ' + color + ';box-shadow:0 0 28px ' + Col.rgba(color, 0.3) + ', inset 0 0 18px ' + Col.rgba(color, 0.08);
      const title = document.createElement('div');
      title.textContent = T(o.title);
      title.style.cssText = 'text-align:center;font-size:18px;font-weight:900;margin-bottom:10px;text-shadow:0 0 10px ' + color;
      const text = document.createElement('div');
      text.className = 'nb-text';
      text.style.cssText = 'font-size:13px;font-weight:600;line-height:1.5;color:rgba(220,228,255,0.92);margin-bottom:10px;white-space:pre-line';
      text.textContent = T(o.text || '');
      const ta = document.createElement('textarea');
      ta.className = 'nb-code';
      ta.value = o.value || '';
      ta.readOnly = !!o.readonly;
      ta.placeholder = T(o.placeholder || '');
      ta.spellcheck = false; ta.autocomplete = 'off'; ta.setAttribute('autocapitalize', 'off'); ta.setAttribute('autocorrect', 'off');
      // 16px: iOS zooms into smaller inputs on focus. Selectable even though the page body is not.
      ta.style.cssText = 'display:block;width:100%;height:150px;box-sizing:border-box;resize:none;padding:8px;border-radius:8px;border:1px solid ' + Col.rgba(color, 0.6) + ';' +
        'background:rgba(0,0,0,0.45);color:#dfe6ff;font:16px/1.3 ui-monospace,Menlo,Consolas,monospace;word-break:break-all;overflow-wrap:anywhere;' +
        '-webkit-user-select:text;user-select:text;-webkit-touch-callout:default;outline:none';
      const status = document.createElement('div');
      status.className = 'nb-status';
      status.style.cssText = 'min-height:20px;margin:8px 2px 10px;font-size:13px;font-weight:800;line-height:1.45;white-space:pre-line';
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;gap:10px';
      const btns = {};
      for (const b of o.buttons || []) {
        const c = b.color || '#9aa3c8';
        const el = document.createElement('button');
        el.type = 'button';
        el.className = 'nb-btn';
        el.dataset.id = b.id;
        el.textContent = T(b.label);
        el.style.cssText = 'flex:1;min-height:48px;padding:6px 8px;border-radius:12px;border:' + (b.primary ? 2 : 1.4) + 'px solid ' + c + ';' +
          'background:linear-gradient(' + Col.rgba(c, b.primary ? 0.32 : 0.16) + ',rgba(10,8,30,0.92));color:#fff;font:900 16px ' + G.FONT + ';' +
          (b.primary ? 'box-shadow:0 0 16px ' + Col.rgba(c, 0.35) + ';' : '') + 'cursor:pointer;-webkit-tap-highlight-color:transparent' + (b.hidden ? ';display:none' : '');
        el.addEventListener('click', (e) => { e.preventDefault(); try { G.Audio.play('click'); } catch (err) { /* ignore */ } o.onButton(b.id); });
        btns[b.id] = el;
        row.appendChild(el);
      }
      panel.append(title, text, ta, status, row);
      root.appendChild(panel);
      // keep pointer events away from the canvas input (it listens on window)
      for (const ev of ['pointerdown', 'pointerup', 'pointermove']) root.addEventListener(ev, (e) => e.stopPropagation());
      root.addEventListener('keydown', (e) => e.stopPropagation());
      document.body.appendChild(root);
      Backup.el = root;
      return {
        root, ta, btns,
        setText(t) { text.textContent = T(t); },
        setStatus(t, c) { status.textContent = T(t || ''); status.style.color = c || '#7dff8a'; },
        setButtons(list) { // [{id, label?, hidden?}]
          for (const b of list) { const el = btns[b.id]; if (!el) continue; if (b.label != null) el.textContent = T(b.label); el.style.display = b.hidden ? 'none' : ''; }
        },
      };
    },
    // copy: async clipboard first, then the old execCommand path (works inside a tap handler on iOS), else false
    async copy(text, ta) {
      try {
        if (navigator.clipboard && navigator.clipboard.writeText && window.isSecureContext !== false) { await navigator.clipboard.writeText(text); return true; }
      } catch (e) { /* refused (frame policy / no user gesture): fall back */ }
      try {
        if (ta) {
          const ro = ta.readOnly; ta.readOnly = false;
          ta.focus(); ta.select(); ta.setSelectionRange(0, ta.value.length);
          const ok = document.execCommand && document.execCommand('copy');
          ta.readOnly = ro;
          if (ok) return true;
        }
      } catch (e) { /* not supported */ }
      return false;
    },
    selectAll(ta) { try { ta.focus(); ta.select(); ta.setSelectionRange(0, ta.value.length); } catch (e) { /* ignore */ } },
    openExport() {
      let code = '';
      try { code = G.Save.Backup.exportCode(); } catch (e) { code = ''; }
      const d = Backup.open({
        title: '导出存档', color: '#7dff8a', readonly: true, value: code,
        text: '这段文字码包含：当前这一局、图鉴和解锁进度、设置。\n在另一处（例如主画面 App）点「导入存档」粘贴即可。\n存档码含最近 10 局战报。', // runlog: G.Meta log, for the dev team
        buttons: [{ id: 'close', label: '关闭', color: '#9aa3c8' }, { id: 'copy', label: '复制', color: '#7dff8a', primary: true }],
        onButton(id) {
          if (id === 'close') return Backup.close();
          if (id === 'copy') tryCopy();
        },
      });
      const fail = () => { d.setStatus('无法自动复制。请长按上面的文字 →「全选」→「拷贝」。', '#ffe14a'); Backup.selectAll(d.ta); };
      function tryCopy() {
        Backup.copy(code, d.ta).then((ok) => {
          if (!Backup.el || Backup.el !== d.root) return;
          if (ok) d.setStatus('已复制到剪贴板（共 ' + code.length + ' 个字符）。'); else fail();
        });
      }
      if (!code) { d.setStatus('读取存档失败。', '#ff3b5c'); return; }
      tryCopy();
    },
    openImport() {
      let pending = null;
      const d = Backup.open({
        title: '导入存档', color: '#ffe14a', readonly: false, placeholder: '在这里长按 →「粘贴」，贴入以 NEON1. 开头的存档码',
        text: '粘贴在别处「导出存档」得到的文字码，再点「检查」。',
        buttons: [{ id: 'close', label: '取消', color: '#9aa3c8' }, { id: 'paste', label: '粘贴', color: '#44eeff' },
          { id: 'check', label: '检查', color: '#ffe14a', primary: true }, { id: 'ok', label: '确认覆盖', color: '#ff33aa', primary: true, hidden: true }],
        onButton(id) {
          if (id === 'close') return Backup.close();
          if (id === 'paste') return paste();
          if (id === 'check') return check();
          if (id === 'ok') return apply();
        },
      });
      if (!(navigator.clipboard && navigator.clipboard.readText)) d.setButtons([{ id: 'paste', hidden: true }]);
      d.ta.addEventListener('input', () => { if (pending) { pending = null; d.setButtons([{ id: 'ok', hidden: true }, { id: 'check', hidden: false }]); d.setStatus(''); } });
      function paste() {
        navigator.clipboard.readText().then((t) => { d.ta.value = t || ''; check(); })
          .catch(() => d.setStatus('无法读取剪贴板。请长按输入框 →「粘贴」。', '#ffe14a'));
      }
      function check() {
        const res = G.Save.Backup.decode(d.ta.value);
        if (!res.ok) { pending = null; d.setStatus(res.error, '#ff3b5c'); return; }
        pending = res;
        const i = res.info, lines = [];
        lines.push(i.run ? '当前这一局：第 ' + i.run.act + ' 幕 第 ' + i.run.floor + ' 层，生命 ' + i.run.hp + '/' + i.run.maxHp
          : i.runSkipped ? '当前这一局：来自不同版本，不导入（本机的这一局保留）' : '当前这一局：没有（本机进行中的局会被清掉）');
        if (i.meta) lines.push('进度：打完 ' + i.meta.runs + ' 局，通关 ' + i.meta.wins + ' 次，解锁 ' + i.meta.unlocked + ' 项（会和本机进度合并，不会变少）');
        if (res.data.at) { const dt = new Date(res.data.at); lines.push('导出时间：' + dt.getFullYear() + '-' + (dt.getMonth() + 1) + '-' + dt.getDate() + ' ' + dt.getHours() + ':' + String(dt.getMinutes()).padStart(2, '0')); }
        lines.push('确认后会覆盖本机的这一局和设置。');
        d.setStatus(lines.join('\n'), '#dfe6ff');
        d.setButtons([{ id: 'check', hidden: true }, { id: 'paste', hidden: true }, { id: 'ok', hidden: false }]);
      }
      function apply() {
        if (!pending) return;
        let done = false;
        try { done = G.Save.Backup.apply(pending.data); } catch (e) { done = false; }
        pending = null;
        if (!done) { d.setStatus('导入失败。', '#ff3b5c'); return; }
        // settings that are live in memory
        try {
          const st = JSON.parse(G.LocalStore.getItem(SETTINGS_KEY) || 'null');
          if (st && G.FX) G.FX.reduceFlash = !!st.reduceFlash;
          // 简 / 繁 travels with the settings; an older code without it keeps the choice made here
          if (G.I18n) {
            if (st && (st.lang === 'hant' || st.lang === 'hans')) { G.I18n.set(st.lang, { noSave: true }); G.I18n.source = 'saved'; }
            else if (G.I18n.source === 'user' || G.I18n.source === 'saved') G.I18n.set(G.I18n.lang);
          }
          // 与其他音乐同时播放 likewise (src/render/audio.js; missing = off)
          if (G.Audio && G.Audio.setMix) G.Audio.setMix(!!(st && st.mixAudio === true), { noSave: true });
          // 立体敌人 likewise (neon-settings-v1.model3d; src/render/model3d.js reads it on wake())
          applyModel3d();
          // 画质 likewise (src/render/gfx.js)
          if (G.Gfx) {
            if (st && (st.gfx === 'high' || st.gfx === 'low')) { G.Gfx.set(st.gfx, { noSave: true }); G.Gfx.source = 'saved'; }
            else if (G.Gfx.source === 'user' || G.Gfx.source === 'saved') G.Gfx.set(G.Gfx.mode);
          }
        } catch (e) { /* storage blocked */ }
        G.Screens.go('menu', {}); // redraw: continue button, codex count
        d.setText('');
        d.ta.style.display = 'none';
        d.setStatus('导入完成。', '#7dff8a');
        d.setButtons([{ id: 'ok', hidden: true }, { id: 'paste', hidden: true }, { id: 'close', label: '完成' }]);
      }
      setTimeout(() => { if (Backup.el === d.root) d.ta.focus(); }, 50);
    },
  };
  // 简 / 繁 switch: top left, mirroring the pause button (G.Audio.drawButton, top right); out of the thumb zone.
  // Drawn by G.UI.langPill (screens.js), the same pill as in the pause panel.
  const LANG_BTN = { w: 88, h: 48 }, GFX_BTN = { w: 104 }, M3D_BTN = { w: 116 };  // >= 44 CSS px even at 360 px wide (scale 0.92)
  function drawLangToggle(g, L, st) {
    UI.langPill(g, 'lang', 8, st + 4, LANG_BTN.w, LANG_BTN.h);
    UI.gfxPill(g, 'gfx', 8 + LANG_BTN.w + 4, st + 4, GFX_BTN.w, LANG_BTN.h); // 画质 高 / 低 right of it (src/render/gfx.js)
    // 立体敌人 开 / 关 right of that (x 208..324; the pause button starts at 336)
    drawModel3dPill(g, L, 'm3d', 8 + LANG_BTN.w + 4 + GFX_BTN.w + 4, st + 4, M3D_BTN.w, LANG_BTN.h);
  }
  // ---------------- 立体敌人 开 / 关 (3D integration commit 6 part A) ----------------
  // Stored as neon-settings-v1.model3d (true / false; missing = on, the default since commit 6B), next to gfx / reduceFlash,
  // so export / import carry it. Meaningful on 画质 高 only: on 低 the pill is dimmed (data.disabled) and a tap does nothing.
  // Shows the flag in force (G.Model3D.flagged()). '#3d' / '#no3d' in the address win over the setting (tests): the pill
  // then shows the forced state, dimmed and disabled (data.forced 'on' / 'off'), and a tap changes nothing. Where 3D cannot
  // run at all (a file: page, or the load failed: no WebGL 2, the artifact without Three) it shows 关, dimmed and disabled.
  function model3dUnavailable() { const st = G.Model3D ? G.Model3D.state : 'file'; return st === 'file' || st === 'failed'; }
  function model3dOn() { return !model3dUnavailable() && !!(G.Model3D && G.Model3D.flagged ? G.Model3D.flagged() : (loadSettings().model3d !== false)); }
  function model3dForced() { return G.Model3D && G.Model3D.forced3d ? G.Model3D.forced3d() : null; }
  // the saved setting -> G.Model3D: re-read the flag (on: arms the 3D controller); off: everything 3D released at once
  // (only called off the battle screen: the menu, an import)
  function applyModel3d() {
    const M3 = G.Model3D;
    if (!M3 || !M3.wake) return;
    try { M3.wake(); if (!M3.flagged() && M3.purge) M3.purge(); } catch (e) { /* 3D never blocks the menu */ }
  }
  // the same glass pill as 画质: a small 「立体敌人」 label, then 开 / 关 with the active one bright. The tap area is at
  // least 44 CSS px tall on every phone (54 logical at 320 px wide); the pill itself is drawn like its neighbours
  function drawModel3dPill(g, L, id, x, y, w, h) {
    const hit = Math.max(h, Math.ceil(44 / (L.scale || 1)));
    const hi = !G.Gfx || G.Gfx.high, on = model3dOn(), forced = model3dForced(), na = model3dUnavailable();
    UI.button(g, id, x, y, w, hit, '', { hidden: true, data: { model3d: on, disabled: !hi || !!forced || na, forced, unavailable: na } });
    const pt = UI.pops[id] != null ? UI.t - UI.pops[id] : 9, k = pt < 0.25 ? 1 - 0.08 * Math.sin(Math.min(1, pt / 0.25) * Math.PI) : 1;
    const pw = Math.min(108, w - 8) * k, ph = (h - 6) * k, px = x + (w - pw) / 2, py = y + (h - ph) / 2;
    g.save();
    if (!hi || forced || na) g.globalAlpha = 0.4;
    g.save();
    UI.rr(g, px, py, pw, ph, ph / 2);
    g.globalAlpha *= 0.9; g.fillStyle = 'rgba(10,6,30,0.75)'; g.fill();
    g.lineWidth = 1; g.strokeStyle = 'rgba(68,238,255,0.55)'; g.stroke();
    g.restore();
    const cx = x + w / 2 + 22, cy = y + h / 2 + 1, bright = '#ffffff', dim = 'rgba(160,175,220,0.45)', lit = on && hi;
    UI.text(g, '立体敌人', x + w / 2 - 27, cy, 11, 'rgba(68,238,255,0.8)', 'center', '800');
    UI.text(g, '开', cx - 14, cy, lit ? 17 : 14, lit ? bright : dim, 'center', '900');
    UI.text(g, '/', cx, cy, 13, 'rgba(68,238,255,0.6)', 'center', '700');
    UI.text(g, '关', cx + 14, cy, lit ? 14 : 17, lit ? dim : bright, 'center', '900');
    g.restore();
  }
  // ---------------- 3D measurement panel (src/render/measure3d.js) ----------------
  // hidden: 5 quick taps on the version label (bottom right corner), each within 0.8 s of the previous one
  const VT = { n: 0, t: 0 };
  function versionTap(x, y) {
    const L = UI.L(), sb = L.safe ? L.safe.bottom : 0, now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (!(x >= L.W - 120 && y >= L.H - sb - 56 && y <= L.H)) { VT.n = 0; return; }
    VT.n = now - VT.t < 800 ? VT.n + 1 : 1;
    VT.t = now;
    if (VT.n >= 5 && G.Measure3D && G.Measure3D.openPanel) { VT.n = 0; G.Audio.play('select'); G.Measure3D.openPanel(); }
  }
  function newDrift(initial) {
    const L = UI.L();
    return {
      x: 20 + Math.random() * (L.W - 40), y: initial ? Math.random() * L.H : -30 - Math.random() * 80,
      vy: 14 + Math.random() * 26, r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.8,
      s: 24 + Math.random() * 26, a: 0.25 + Math.random() * 0.35,
      shape: SHAPES[(Math.random() * SHAPES.length) | 0], color: COLORS[(Math.random() * COLORS.length) | 0], p: (Math.random() * 6) | 0,
    };
  }

  // ---------------- starter pick ----------------
  const S = { sel: -1, done: 0, enterT: 0 };
  function starterLayout(L, n, hb) {
    const st = L.safe ? L.safe.top : 0, sb = L.safe ? L.safe.bottom : 0;
    hb = hb || S.hb || st + 62;
    const cw = Math.min(112, Math.floor((L.W - 24 - (n - 1) * 10) / Math.max(1, n))), ch = Math.round(cw * 1.4);
    const avail = L.H - sb - 90 - (hb + 78);
    const top = hb + 78 + Math.max(0, Math.floor((avail - ch - 160) * 0.35)), gap = (L.W - n * cw) / (n + 1);
    return { cw, ch, top, gap, sb, cx: (i) => gap + i * (cw + gap) + cw / 2, cy: top + ch / 2 + 10 };
  }
  UI.screen('starter', {
    run,
    enter() { S.sel = -1; S.done = 0; S.enterT = 0; const r = run(); if (G.Meta && r && !r.daily) { try { G.Meta.recordRun(r); } catch (e) { /* codex only */ } } },
    update(dt) {
      S.enterT += dt;
      if (S.done > 0) { S.done -= dt; if (S.done <= 0) G.Flow.route(); }
    },
    draw(g, L) {
      const r = run();
      if (!r || !r.pending || r.pending.kind !== 'starter') { UI.backdrop(g, L, '#44eeff', UI.t); return; }
      UI.backdrop(g, L, '#44eeff', UI.t);
      const hb = S.hb = UI.header(g, L, r);
      UI.title(g, L, '选择流派', '从三张流派牌里选一张加入牌组', '#44eeff', hb + 30);
      const ch = r.pending.payload.choices || [];
      const lay = starterLayout(L, ch.length, hb);
      ch.forEach((id, i) => {
        const def = UI.cardDef({ id, upgraded: false }) || { school: 'neutral' };
        const k = Math.min(1, Math.max(0, (S.enterT - i * 0.08) / 0.35)), e = UI.easeOutBack(k);
        const sel = S.sel === i;
        const x = lay.cx(i), y = lay.cy - (sel ? 14 : 0) + (1 - e) * 80;
        const color = Col.school[def.school] || '#44eeff';
        UI.drawCard(g, { id, upgraded: false }, x, y, lay.cw, lay.ch, { alpha: k, scale: (sel ? 1.08 : 1), glow: sel ? 0.55 + 0.2 * Math.sin(UI.t * 5) : 0 });
        UI.text(g, UI.SCHOOL_NAME[def.school] || '', x, lay.cy + lay.ch / 2 + 24, 14, color, 'center', '900');
        UI.button(g, 'card:' + i, x - lay.cw / 2, y - lay.ch / 2, lay.cw, lay.ch, id, { hidden: true, data: { card: { id, upgraded: false }, i } });
      });
      // description of the selected card
      const dy = lay.cy + lay.ch / 2 + 46;
      if (S.sel >= 0) {
        const def = UI.cardDef({ id: ch[S.sel], upgraded: false }) || {};
        const color = Col.school[def.school] || '#44eeff';
        g.font = G.font(13, '600');
        const lines = UI.wrap(g, def.text || '', L.W - 64, 4);
        UI.panel(g, 20, dy, L.W - 40, 40 + lines.length * 19, color);
        UI.text(g, def.name || ch[S.sel], 34, dy + 18, 15, '#ffffff', 'left', '900');
        lines.forEach((ln, i) => UI.text(g, ln, 34, dy + 40 + i * 19, 13, 'rgba(220,228,255,0.92)', 'left', '600'));
      } else {
        UI.text(g, '点击卡牌查看，长按看详情', L.W / 2, dy + 14, 13, 'rgba(200,210,255,0.6)');
      }
      const sb = lay.sb;
      UI.button(g, 'take', (L.W - 240) / 2, L.H - sb - 78, 240, 56, S.sel >= 0 ? '选择 ' + ((UI.cardDef({ id: ch[S.sel] }) || {}).name || '') : '选择一张', { primary: S.sel >= 0, enabled: S.sel >= 0 && S.done <= 0, color: '#44eeff', size: 18 });
    },
    onButton(id, b) {
      const r = run();
      if (id.startsWith('card:')) {
        const i = b.data.i;
        if (S.sel === i) return take(r);
        S.sel = i; G.Audio.play('select');
      } else if (id === 'take') take(r);
    },
    onTap() { if (S.sel >= 0) { S.sel = -1; G.Audio.play('click'); } },
  });
  function take(r) {
    if (S.done > 0 || S.sel < 0 || !r || !r.pending || r.pending.kind !== 'starter') return;
    const id = r.pending.payload.choices[S.sel];
    const L = UI.L(), lay = starterLayout(L, r.pending.payload.choices.length);
    const res = G.Run.chooseStarter(r, id);
    if (!res.ok) return;
    G.Audio.play('pick');
    const x = lay.cx(S.sel), y = lay.cy - 14;
    UI.flyCard({ id, upgraded: false }, x, y, lay.cw, lay.ch);
    UI.burst(x, y, Col.school[(UI.cardDef({ id }) || {}).school] || '#44eeff', 24, { speed: [100, 340] });
    S.sel = -1; S.done = 0.7;
  }

  // ---------------- act transition (boss beaten, reward handled) ----------------
  // endless-1: after the last act's boss (and after every endless boss) the screen asks 「继续 · 无尽」 (primary: the
  // game is settled as cleared right then, G.Meta.finishRun, and the next endless boss fight starts) or 「结束」
  // (再点一次确认: the normal victory). Nothing changes before a choice, so a reload comes back here (G.Flow.route).
  // Taps in the first GUARD seconds are ignored (a double tap on the reward screen must not carry over).
  const A = { t: 0, busy: false, confirmEnd: false };
  const GUARD = 0.6;
  // the prompt's layout (also read by tests/e2e/endless.e2e.js through G.Screens.get('act').def.layout)
  function actLayout(L, prompt) {
    const sb = L.safe ? L.safe.bottom : 0;
    const cy = L.H * 0.36;
    if (!prompt) return { cy, next: { x: (L.W - 260) / 2, y: L.H - sb - 96, w: 260, h: 60 } };
    const end = { x: (L.W - 220) / 2, y: L.H - sb - 84, w: 220, h: 56 };  // 56: still >= 44 CSS px at 320 wide
    const go = { x: (L.W - 280) / 2, y: end.y - 18 - 64, w: 280, h: 64 };
    return { cy, go, end };
  }
  UI.screen('act', {
    run,
    layout: actLayout,
    enter() { A.t = 0; A.busy = false; A.confirmEnd = false; const L = UI.L(); UI.confetti(L, ['#ffe14a', '#44eeff', '#ff33aa', '#7dff8a'], 4); G.Audio.play('victory'); },
    update(dt) { A.t += dt; },
    draw(g, L) {
      const r = run();
      UI.backdrop(g, L, '#ffe14a', UI.t);
      if (!r) return;
      UI.header(g, L, r);
      const last = r.act >= ((G.Balance && G.Balance.acts) || 3);
      const lay = actLayout(L, last);
      const cy = lay.cy, k = UI.easeOutBack(Math.min(1, A.t / 0.5));
      const fight = G.Run.endlessFight ? G.Run.endlessFight(r) : 0;
      g.save(); g.translate(L.W / 2, cy); g.scale(k, k);
      UI.neonText(g, fight ? '无尽 · 第 ' + fight + ' 战 击破' : last ? '最终首领 击破' : '第 ' + r.act + ' 幕 通关', 0, 0, fight ? 28 : 32, '#ffe14a');
      g.restore();
      const heal = Math.floor((r.maxHp - r.hp) * ((G.Balance && G.Balance.actHealPct) || 0.5));
      let lines;
      if (!last) lines = ['前方是更深的霓虹区，敌人更多更强。', heal > 0 ? '进入下一幕前恢复 ' + heal + ' 点生命。' : '你状态完好。'];
      else {
        const best = G.Meta && G.Meta.stats ? G.Meta.stats().endlessBest || 0 : 0;
        lines = [fight ? '无尽首领一个比一个强。' : '霓虹都市的最后一道防线已经崩塌。',
          fight ? '已击败 ' + fight + ' 个无尽首领' + (best > fight ? '，纪录 ' + best + ' 个。' : '。') : '本局已记为通关。',
          '继续：挑战下一个更强的首领' + (heal > 0 ? '，先恢复 ' + heal + ' 点生命' : '') + '。',
          '随时可在暂停里结束，结果仍算胜利。'];
      }
      lines.forEach((ln, i) => UI.text(g, ln, L.W / 2, cy + 46 + i * 22, i >= 2 ? 13 : 14, i >= 2 ? 'rgba(200,210,255,0.75)' : 'rgba(220,228,255,0.85)', 'center', '600'));
      if (!last) {
        const b = lay.next;
        UI.button(g, 'next', b.x, b.y, b.w, b.h, '进入第 ' + (r.act + 1) + ' 幕', { primary: true, color: '#ffe14a', size: 19, enabled: !A.busy });
        return;
      }
      // the two choices fade in over the input guard
      g.save(); g.globalAlpha = Math.min(1, 0.25 + 0.75 * A.t / GUARD);
      UI.button(g, 'endless', lay.go.x, lay.go.y, lay.go.w, lay.go.h, '继续 · 无尽', { primary: true, color: '#ff33aa', size: 20, sub: '下一战：无尽 · 第 ' + (fight + 1) + ' 战', enabled: !A.busy });
      UI.button(g, 'end', lay.end.x, lay.end.y, lay.end.w, lay.end.h, A.confirmEnd ? '再点一次：确认结束' : '结束', { color: A.confirmEnd ? '#ffe14a' : '#9aa3c8', size: A.confirmEnd ? 15 : 17, primary: A.confirmEnd, enabled: !A.busy });
      g.restore();
    },
    onTap() { if (A.confirmEnd) A.confirmEnd = false; },
    onButton(id) {
      if (A.busy) return;
      const r = run();
      if (id === 'next') {
        const res = G.Run.nextAct(r);
        if (!res.ok) { G.Flow.route(); return; }
        A.busy = true;
        if (res.victory) G.Audio.play('victory');  // the map plays 'wave' itself on actIntro (was played twice)
        if (res.victory) G.Flow.route({ result: 'won' });
        else G.Screens.go('map', { actIntro: true });
        return;
      }
      if (A.t < GUARD) return;  // input guard: a tap carried over from the reward screen
      if (id === 'end') {
        if (!A.confirmEnd) { A.confirmEnd = true; G.Audio.play('deny'); return; }
        const res = G.Run.nextAct(r);
        if (!res.ok) { G.Flow.route(); return; }
        A.busy = true;
        G.Audio.play('victory');
        G.Flow.route({ result: 'won' });
      } else if (id === 'endless') {
        A.confirmEnd = false;
        // the game counts as cleared now: unlocks / win / first clear are settled once here (the end screen re-shows them)
        if (G.Meta && !r.cleared) { try { G.Meta.finishRun(r, 'won'); } catch (e) { /* never block the run */ } }
        const res = G.Run.nextAct(r, { endless: true });
        if (!res.ok) { G.Flow.route(); return; }
        A.busy = true;
        G.Audio.play('pick');
        G.Flow.route({ endless: res.endless });
      }
    },
  });
})();
