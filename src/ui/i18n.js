// 简 / 繁 language switch (UI layer). All source text stays Simplified; Traditional (Taiwan wording, OpenCC s2twp)
// is produced at display time from the pre-generated table G.ZhHantTable (src/ui/zh-hant-table.js, regenerate with
// tools/gen-zh-hant.js whenever game text changes; tests/core/zh-hant.test.js fails when a character is missing).
//   G.I18n.lang            'hans' | 'hant'
//   G.I18n.set(lang)       switch now (saved in localStorage 'neon-settings-v1'.lang, so export / import carry it)
//   G.I18n.toggle()
//   G.I18n.t(str)          the string in the current language (cached)
//   G.I18n.convert(tab, s) pure s -> t with a table (also used by the generator and the test)
// Canvas text is converted centrally: CanvasRenderingContext2D fillText / strokeText / measureText are wrapped once
// here, so every screen (and every width measurement used for wrapping / fitting) sees the converted string.
// DOM text (the save backup dialog in menu.js) calls G.I18n.t itself. Choice order on launch: URL param lang=hant|hans
// (tests; not saved) > saved choice > system language (zh-TW / zh-HK / zh-MO / zh-Hant -> 繁體, else 简体).
(function () {
  const SETTINGS_KEY = 'neon-settings-v1';
  const FONT_HANS = '"Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans SC",sans-serif';
  const FONT_HANT = '"Segoe UI","PingFang TC","Hiragino Sans CNS","Microsoft JhengHei","Noto Sans TC","PingFang SC","Microsoft YaHei",sans-serif';

  // ---------- pure conversion ----------
  // table: { S: simplified chars, T: traditional chars (same length, aligned), P: {phrase: traditional},
  //          W: {Han run: traditional} (only right after a number: '前 3 只' -> 隻, while '只会' keeps 只),
  //          Q: {open, close} (quote marks for 繁體: “” and paired " become 「」) }
  // Order at each Han char: a letter-spaced title ('设 置', '清  屏': single chars separated by spaces) converts as
  // one word and keeps its spacing; a W run after a number; the longest phrase (phrases are what OpenCC converts
  // differently from char by char); then the single char.
  const hc = String.fromCharCode;  // (no Han chars in this file's literals: tools/zh-extract.js would pick them up)
  const HAN_ANY = new RegExp('[' + hc(0x3400) + '-' + hc(0x9fff) + hc(0xf900) + '-' + hc(0xfaff) + ']');
  const isHan = (c) => (c >= 0x4e00 && c <= 0x9fff) || (c >= 0x3400 && c <= 0x4dbf) || (c >= 0xf900 && c <= 0xfaff);
  const LQ = 0x201c, RQ = 0x201d;  // “ ”
  function prepare(tab) {
    if (tab._ready) return tab;
    const ch = Object.create(null), P = Object.create(null);
    let maxLen = 1;
    const S = Array.from(tab.S || ''), T = Array.from(tab.T || '');
    for (let i = 0; i < S.length; i++) ch[S[i]] = T[i];
    for (const k in (tab.P || {})) { P[k] = tab.P[k]; if (k.length > maxLen) maxLen = k.length; }
    const W = Object.create(null);
    let hasW = false;
    for (const k in (tab.W || {})) { W[k] = tab.W[k]; hasW = true; }
    tab._ready = { ch, P, maxLen, W, hasW, Q: tab.Q || null };
    return tab;
  }
  // letter-spaced title starting at i: [word, separators, end] or null (same scan as spacedRuns in tools/zh-extract.js)
  function spacedAt(s, i) {
    if ((i > 0 && isHan(s.charCodeAt(i - 1))) || s[i + 1] !== ' ') return null;
    let word = s[i], j = i;
    const seps = [];
    for (;;) {
      let k = j + 1;
      while (s[k] === ' ') k++;
      if (k > j + 1 && k < s.length && isHan(s.charCodeAt(k)) && !(k + 1 < s.length && isHan(s.charCodeAt(k + 1)))) { seps.push(s.slice(j + 1, k)); word += s[k]; j = k; } else break;
    }
    return word.length >= 2 ? [word, seps, j + 1] : null;
  }
  function afterNumber(s, i) {
    let k = i - 1;
    while (k >= 0 && s[k] === ' ') k--;
    const c = k >= 0 ? s.charCodeAt(k) : 0;
    return c >= 48 && c <= 57;
  }
  function convert(tab, s) {
    s = String(s);
    const R = prepare(tab)._ready, n = s.length;
    let out = '', i = 0, plain = 0, q = 0;
    while (i < n) {
      const code = s.charCodeAt(i);
      if (code < 0x3400) {
        if (R.Q && (code === LQ || code === RQ || code === 34)) {
          if (i > plain) out += s.slice(plain, i);
          const open = code === LQ || (code === 34 && q % 2 === 0);
          if (code === 34) q++;
          out += open ? R.Q.open : R.Q.close;
          i++; plain = i;
          continue;
        }
        i++; continue;
      }
      if (i > plain) out += s.slice(plain, i);
      if (isHan(code)) {
        const sp = spacedAt(s, i);
        if (sp) {
          const w = convert(tab, sp[0]);
          if (w.length === sp[0].length) {
            for (let k = 0; k < w.length; k++) out += (k ? sp[1][k - 1] : '') + w[k];
            i = sp[2]; plain = i;
            continue;
          }
        }
        if (R.hasW && (i === 0 || !isHan(s.charCodeAt(i - 1))) && afterNumber(s, i)) {
          let j = i + 1;
          while (j < n && isHan(s.charCodeAt(j))) j++;
          const w = R.W[s.slice(i, j)];
          if (w !== undefined) { out += w; i = j; plain = i; continue; }
        }
      }
      let hit = false;
      for (let L = Math.min(R.maxLen, n - i); L >= 2; L--) {
        const v = R.P[s.substr(i, L)];
        if (v !== undefined) { out += v; i += L; hit = true; break; }
      }
      if (!hit) { const c = s[i]; const v = R.ch[c]; out += v !== undefined ? v : c; i++; }
      plain = i;
    }
    if (plain === 0) return s;
    return out + s.slice(plain);
  }

  // ---------- state ----------
  const I = {
    lang: 'hans',
    source: 'default',  // 'param' | 'saved' | 'system' | 'default' | 'user'
    convert,
    cache: new Map(),
    listeners: [],
    t(str) {
      if (I.lang !== 'hant' || str == null) return str;
      if (typeof str !== 'string') str = String(str);
      if (!HAN_ANY.test(str)) return str;  // numbers / Latin: nothing to do, keep them out of the cache
      let v = I.cache.get(str);
      if (v === undefined) {
        const tab = G.ZhHantTable;
        v = tab ? convert(tab, str) : str;
        if (I.cache.size > 20000) I.cache.clear();  // dynamic strings (numbers in text) keep it from growing forever
        I.cache.set(str, v);
      }
      return v;
    },
    // text that is already 繁體 (lines cut from a converted text by the wrap helpers): fillText must not convert it
    // again (a line can start or end at a char whose conversion depends on what was next to it)
    mark(str) {
      if (I.lang !== 'hant' || typeof str !== 'string' || !HAN_ANY.test(str)) return str;
      if (I.cache.size > 20000) I.cache.clear();
      I.cache.set(str, str);
      return str;
    },
    systemLang(langs) {
      langs = langs || (typeof navigator !== 'undefined' ? (navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language]) : []);
      for (const l of langs || []) {
        const s = String(l || '').toLowerCase().replace(/_/g, '-');  // zh_TW (some Android web views)
        if (/^(zh|yue)-(tw|hk|mo)\b/.test(s) || /^(zh|yue)-hant\b/.test(s)) return 'hant';
        if (/^yue\b/.test(s)) return 'hant';  // Cantonese is written in Traditional
        if (/^zh\b/.test(s)) return 'hans';  // the first Chinese entry decides (zh-CN / zh-SG / zh-Hans / zh)
      }
      return 'hans';
    },
    saved() {
      try { const st = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null'); return st && (st.lang === 'hant' || st.lang === 'hans') ? st.lang : null; } catch (e) { return null; }
    },
    // decide on launch (and again after a save import, which may bring settings)
    load() {
      const p = paramLang();
      if (p) { apply(p); I.source = 'param'; return I.lang; }
      const s = I.saved();
      if (s) { apply(s); I.source = 'saved'; return I.lang; }
      apply(I.systemLang()); I.source = 'system';
      return I.lang;
    },
    set(lang, opts) {
      lang = lang === 'hant' ? 'hant' : 'hans';
      if (!(opts && opts.noSave)) {
        try {
          let st = {};
          try { st = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') || {}; } catch (e) { st = {}; }
          st.lang = lang;
          localStorage.setItem(SETTINGS_KEY, JSON.stringify(st));
        } catch (e) { /* storage blocked: still switch for this session */ }
        I.source = 'user';
      }
      apply(lang);
      return lang;
    },
    toggle() { return I.set(I.lang === 'hant' ? 'hans' : 'hant'); },
    onChange(fn) { I.listeners.push(fn); },
  };

  function paramLang() {
    try {
      const str = String(location.search || '') + '&' + String(location.hash || '');
      const m = /[?#&;]lang=(hant|hans)\b/.exec('&' + str);
      return m ? m[1] : null;
    } catch (e) { return null; }
  }

  function apply(lang) {
    const changed = lang !== I.lang;
    I.lang = lang;
    if (typeof G !== 'undefined') {
      G.FONT = lang === 'hant' ? FONT_HANT : FONT_HANS;
      G.LANG = lang;
    }
    if (typeof document !== 'undefined' && document.documentElement) {
      try {
        document.documentElement.lang = lang === 'hant' ? 'zh-Hant-TW' : 'zh-CN';
        document.title = I.t('荣耀的传说');
      } catch (e) { /* ignore */ }
    }
    if (changed) {
      // cached text bitmaps (card faces, icons, sprites) were drawn in the old language: G.Canvas.resize() clears
      // every cache registered with G.Canvas.onResize
      try { if (G.Canvas && G.Canvas.el) G.Canvas.resize(); } catch (e) { /* ignore */ }
      for (const fn of I.listeners) { try { fn(lang); } catch (e) { /* ignore */ } }
    }
  }

  // ---------- canvas hook (once) ----------
  if (typeof CanvasRenderingContext2D !== 'undefined' && !CanvasRenderingContext2D.prototype.__i18n) {
    const P = CanvasRenderingContext2D.prototype;
    const fill = P.fillText, stroke = P.strokeText, measure = P.measureText;
    P.fillText = function (text, x, y, maxW) {
      if (I.lang === 'hant') text = I.t(text);
      return maxW === undefined ? fill.call(this, text, x, y) : fill.call(this, text, x, y, maxW);
    };
    P.strokeText = function (text, x, y, maxW) {
      if (I.lang === 'hant') text = I.t(text);
      return maxW === undefined ? stroke.call(this, text, x, y) : stroke.call(this, text, x, y, maxW);
    };
    P.measureText = function (text) { return measure.call(this, I.lang === 'hant' ? I.t(text) : text); };
    P.__i18n = { fill, stroke, measure };
  }

  if (typeof G !== 'undefined') G.I18n = I;
  if (typeof G !== 'undefined' && typeof window !== 'undefined' && typeof document !== 'undefined') I.load();
})();
