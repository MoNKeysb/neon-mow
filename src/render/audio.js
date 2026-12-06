// WebAudio synthesized SFX.
// Unlock: G.Audio.unlock() is called from every user-activation event (pointerdown/up, touchstart/end, click, keydown).
//   - AudioContext.resume() inside the gesture (iOS needs touchend/click; Chrome counts pointerup for touch)
//   - iOS ringer-silent switch mutes WebAudio unless the audio session is "playback": we set navigator.audioSession
//     (Safari 17+) and play a silent <audio> element once, which flips the session on older iOS.
//   - all promise rejections are caught (sandboxed iframes, autoplay policies).
// Sounds requested during the unlocking gesture are still scheduled (the context clock starts once resumed).
// Mute: G.Audio.toggleMute(); persisted in localStorage ('neon-muted'), guarded by try/catch.
// Mix with other apps' audio (settings 「与其他音乐同时播放」): G.Audio.setMix(bool) / G.Audio.mix, saved as
// localStorage 'neon-settings-v1'.mixAudio (missing = false). Off (default): the 'playback' session above, so game
// sound plays with the ringer switch on silent, but iOS pauses the player's music. On: navigator.audioSession.type =
// 'ambient' (mixes with Spotify / Apple Music, follows the silent switch) and the silent <audio> unlock element is never
// played (an <audio> element would take a non-mixable session). No path (gesture unlock, visibility resume, stale
// rebuild) sets 'playback' or plays that element while mix is on. Browsers without navigator.audioSession: no-op.
(function () {
  let ac = null, master = null, noiseBuf = null, htmlUnlocked = false, gestureAt = -1e9, stale = false, silentEl = null;
  const last = {};               // per-sound throttle timestamps
  const MIN_GAP = { tier: 0.15, clear: 0.5, hit: 0.03, crit: 0.05, kill: 0.035, explode: 0.06, zap: 0.06, burn: 0.08, freeze: 0.1, shatter: 0.06, iceBurst: 0.25, flame: 0.1, thaw: 0.2, click: 0.03, enemyAtk: 0.06, playerHit: 0.08 };
  const KEY = 'neon-muted', VKEY = 'neon-volume';
  function loadVolume() { try { const v = parseFloat(localStorage.getItem(VKEY)); return v >= 0 && v <= 1 ? v : 0.9; } catch (e) { return 0.9; } }
  function loadMuted() { try { return typeof localStorage !== 'undefined' && localStorage.getItem(KEY) === '1'; } catch (e) { return false; } }
  const SETTINGS_KEY = 'neon-settings-v1';
  function loadMix() { try { const st = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null'); return !!(st && st.mixAudio === true); } catch (e) { return false; } }
  function saveMix(v) {
    try {
      let st = {}; try { st = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') || {}; } catch (e) { st = {}; }
      st.mixAudio = !!v; localStorage.setItem(SETTINGS_KEY, JSON.stringify(st));
    } catch (e) { /* storage blocked: the switch still holds for this session */ }
  }
  // navigator.audioSession (Safari 17+); every access guarded: absent / throwing -> nothing happens
  function setSession(type) {
    try { const s = typeof navigator !== 'undefined' ? navigator.audioSession : null; if (s && s.type !== type) s.type = type; } catch (e) { /* ignore */ }
  }
  function saveMuted(v) { try { if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, v ? '1' : '0'); } catch (e) { /* storage blocked */ } }
  function silentWav() {
    // 0.05s of 8-bit mono silence as a data: URI (no network, no blob: needed)
    const n = 400, len = 44 + n;
    let s = 'RIFF';
    const u32 = v => String.fromCharCode(v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >> 24) & 255);
    const u16 = v => String.fromCharCode(v & 255, (v >> 8) & 255);
    s += u32(len - 8) + 'WAVEfmt ' + u32(16) + u16(1) + u16(1) + u32(8000) + u32(8000) + u16(1) + u16(8) + 'data' + u32(n);
    for (let i = 0; i < n; i++) s += String.fromCharCode(128);
    return 'data:audio/wav;base64,' + btoa(s);
  }
  const A = {
    enabled: true, unlocked: false, volume: loadVolume(), muted: loadMuted(), mix: loadMix(),
    get mixSupported() { try { return typeof navigator !== 'undefined' && !!navigator.audioSession; } catch (e) { return false; } },
    get state() { return ac ? ac.state : 'none'; },
    unlock() {
      gestureAt = performance.now();
      // back from the background: iOS can report 'running' while staying silent until the context is
      // suspended/resumed again (the "switch away twice" symptom). Rebuild the context inside this gesture.
      if (stale && ac) {
        stale = false;
        try { if (ac.close) ac.close(); } catch (e) { /* ignore */ }
        ac = null; master = null; htmlUnlocked = false;
      }
      // mix on: the silent element is never played, so a running context is all there is to unlock
      if (ac && ac.state === 'running' && (htmlUnlocked || A.mix)) { A.unlocked = true; return; }
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        setSession(A.mix ? 'ambient' : 'playback');
        if (!htmlUnlocked && !A.mix) {
          htmlUnlocked = true;
          try {
            const el = silentEl = new Audio(); el.src = silentWav(); el.setAttribute('playsinline', ''); el.volume = 0.01;
            const pr = el.play(); if (pr && pr.catch) pr.catch(() => { htmlUnlocked = false; });
          } catch (e) { htmlUnlocked = false; }
        }
        if (!ac) {
          ac = new AC();
          const comp = ac.createDynamicsCompressor();
          comp.threshold.value = -10; comp.ratio.value = 5; comp.knee.value = 8;
          master = ac.createGain(); master.gain.value = A.muted ? 0 : A.volume;
          master.connect(comp); comp.connect(ac.destination);
          noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
          const d = noiseBuf.getChannelData(0);
          for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
          ac.onstatechange = () => { A.unlocked = ac.state === 'running'; };
        }
        if (ac.state !== 'running' && ac.resume) {
          const pr = ac.resume();
          if (pr && pr.then) pr.then(() => { A.unlocked = ac.state === 'running'; }, () => { /* rejected: wait for next gesture */ });
        }
        // tiny silent blip inside the gesture (older iOS unlock)
        const o = ac.createOscillator(), gg = ac.createGain(); gg.gain.value = 0; o.connect(gg); gg.connect(master); o.start(); o.stop(ac.currentTime + 0.01);
        A.unlocked = ac.state === 'running';
      } catch (e) { /* audio is optional */ }
    },
    // 与其他音乐同时播放. Takes effect at once: the session type changes now, and an existing context is rebuilt and
    // resumed (inside the gesture when called from a tap; otherwise on the next one) so iOS picks up the new category.
    // opts.noSave: do not write the setting (save import / boot).
    setMix(v, opts) {
      v = !!v;
      const was = A.mix;
      A.mix = v;
      if (!(opts && opts.noSave)) saveMix(v);
      setSession(v ? 'ambient' : 'playback');
      if (v && silentEl) { try { silentEl.pause(); } catch (e) { /* ignore */ } }
      if (v) silentEl = null;
      // off again: the next unlock plays the silent element once more
      htmlUnlocked = false;
      if (was !== v && ac) { stale = true; if (!(opts && opts.noUnlock)) A.unlock(); }
      return A.mix;
    },
    toggleMix() { return A.setMix(!A.mix); },
    setMuted(v) {
      A.muted = !!v; saveMuted(A.muted);
      if (master && ac) { try { master.gain.setTargetAtTime(A.muted ? 0 : A.volume, ac.currentTime, 0.02); } catch (e) { master.gain.value = A.muted ? 0 : A.volume; } }
    },
    setVolume(v) {
      A.volume = Math.max(0, Math.min(1, Math.round(v * 10) / 10));
      try { if (typeof localStorage !== 'undefined') localStorage.setItem(VKEY, String(A.volume)); } catch (e) { /* ignore */ }
      if (A.volume > 0 && A.muted) A.muted = false, saveMuted(false);
      if (master && ac) { try { master.gain.setTargetAtTime(A.muted ? 0 : A.volume, ac.currentTime, 0.02); } catch (e) { master.gain.value = A.muted ? 0 : A.volume; } }
    },
    toggleMute() { A.unlock(); A.setMuted(!A.muted); A.hintAt = performance.now(); if (!A.muted) A.play('click'); return A.muted; },
    hintAt: -1e9,
    play(name, opt) {
      if (!A.enabled || A.muted || !ac) return;
      // running, or resuming right now from a gesture (scheduled sounds start when the clock starts)
      if (ac.state !== 'running' && !(ac.state === 'suspended' && performance.now() - gestureAt < 800)) return;
      const now = ac.currentTime;
      const gap = MIN_GAP[name] || 0.02;
      if (last[name] && now - last[name] < gap && now >= last[name]) return;
      last[name] = now;
      const fn = SFX[name];
      if (fn) { try { fn(now + 0.005, opt || {}); } catch (e) { /* ignore */ } }
    },
    // settings / pause button (polish-1): replaces the old corner speaker. Inset from the screen corner so a stray
    // tap on the very corner does nothing; 48 logical touch area (>= 44 CSS px on a 360-wide phone). Opens G.Pause.
    btn: null,
    hitButton(x, y) { const b = A.btn; return !!b && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h; },
    drawButton(g, L) {
      const w = 46, h = 46;
      const b = A.btn = { x: L.W - w - 8, y: (L.safe ? L.safe.top : 0) + 5, w, h };
      const cx = b.x + w / 2, cy = b.y + h / 2;
      g.save();
      g.globalAlpha = 0.9;
      g.fillStyle = 'rgba(10,6,30,0.75)'; g.strokeStyle = A.muted ? 'rgba(255,90,120,0.75)' : 'rgba(68,238,255,0.55)'; g.lineWidth = 1;
      g.beginPath(); g.arc(cx, cy, 14, 0, Math.PI * 2); g.fill(); g.stroke();
      const c = A.muted ? '#ff7a9a' : '#9ff4ff';
      g.fillStyle = c; g.strokeStyle = c; g.lineCap = 'round'; g.lineWidth = 2;
      // pause bars + a small mute slash when sound is off
      g.fillRect(cx - 5, cy - 6, 3.2, 12); g.fillRect(cx + 1.8, cy - 6, 3.2, 12);
      if (A.muted) { g.beginPath(); g.moveTo(cx - 9, cy + 9); g.lineTo(cx + 9, cy - 9); g.stroke(); }
      g.restore();
    },
  };

  function env(g, t, a, peak, d) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  }
  function osc(type, f0, f1, t, dur, peak, dest) {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    env(g, t, 0.004, peak, dur);
    o.connect(g); g.connect(dest || master);
    o.start(t); o.stop(t + dur + 0.05);
    return o;
  }
  function noise(t, dur, peak, ftype, f0, f1, q) {
    const s = ac.createBufferSource(); s.buffer = noiseBuf;
    s.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ac.createBiquadFilter(); f.type = ftype || 'lowpass'; f.Q.value = q || 1;
    f.frequency.setValueAtTime(f0, t);
    if (f1 && f1 !== f0) f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ac.createGain(); env(g, t, 0.003, peak, dur);
    s.connect(f); f.connect(g); g.connect(master);
    s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05);
  }
  const semi = n => Math.pow(2, n / 12);
  const SFX = {
    // impact: noise crack + short pitched thud
    hit(t) { noise(t, 0.07, 0.5, 'bandpass', 2200, 700, 1.1); osc('square', 360 + Math.random() * 120, 110, t, 0.07, 0.14); osc('sine', 160, 60, t, 0.08, 0.3); },
    crit(t) { noise(t, 0.12, 0.6, 'bandpass', 3200, 800, 1); osc('sawtooth', 1000, 200, t, 0.14, 0.18); osc('sine', 120, 40, t, 0.15, 0.5); },
    // kill: pitch climbs a semitone per combo step (up to two octaves) so streaks audibly "rise"
    kill(t, o) {
      const c = Math.min(24, Math.max(0, (o.combo || 1) - 1));
      const f = 440 * semi(c);
      osc('square', f, f * 1.5, t, 0.09, 0.12); osc('triangle', f * 2, f * 2, t + 0.02, 0.1, 0.07);
      noise(t, 0.09, 0.3, 'highpass', 2500, 2500);
    },
    tier(t, o) { const k = o.tier || 0; osc('sine', 90 - k * 8, 32, t, 0.4 + k * 0.06, 0.8); noise(t, 0.35 + k * 0.08, 0.5 + k * 0.08, 'lowpass', 1200, 80, 0.7); osc('square', 220 * semi(k * 4), 440 * semi(k * 4), t, 0.14, 0.1); },
    clear(t) { osc('sawtooth', 1600, 60, t, 0.7, 0.2); noise(t, 0.6, 0.7, 'lowpass', 5000, 200, 0.6); osc('sine', 60, 30, t, 0.6, 0.8); [523, 784, 1046, 1568].forEach((f, i) => osc('triangle', f, f, t + 0.15 + i * 0.07, 0.4, 0.14)); },
    explode(t) { noise(t, 0.5, 0.95, 'lowpass', 1800, 80, 0.8); osc('sine', 120, 35, t, 0.4, 0.8); },
    zap(t) {
      const o = ac.createOscillator(), g = ac.createGain(), f = ac.createBiquadFilter();
      o.type = 'sawtooth'; f.type = 'highpass'; f.frequency.value = 900;
      for (let i = 0; i < 8; i++) o.frequency.setValueAtTime(400 + Math.random() * 2200, t + i * 0.02);
      env(g, t, 0.003, 0.22, 0.18);
      o.connect(f); f.connect(g); g.connect(master); o.start(t); o.stop(t + 0.25);
      noise(t, 0.16, 0.3, 'highpass', 4000, 4000);
    },
    beam(t) { osc('sawtooth', 160, 1200, t, 0.28, 0.18); osc('sine', 320, 1800, t, 0.3, 0.16); noise(t, 0.3, 0.35, 'bandpass', 600, 4000, 2); osc('sine', 90, 40, t, 0.25, 0.4); },
    nova(t) { osc('sawtooth', 60, 900, t, 0.5, 0.24); noise(t, 0.7, 0.8, 'lowpass', 6000, 120, 0.6); osc('sine', 80, 30, t + 0.05, 0.6, 0.8); },
    card(t) { noise(t, 0.12, 0.45, 'bandpass', 600, 3800, 3); osc('triangle', 660, 1320, t, 0.09, 0.12); },
    click(t) { osc('square', 1200, 900, t, 0.03, 0.08); },
    burn(t) { noise(t, 0.25, 0.35, 'lowpass', 900, 300, 0.7); },
    freeze(t) { for (let i = 0; i < 3; i++) osc('sine', 1800 + i * 640, 2400 + i * 500, t + i * 0.03, 0.25, 0.08); },
    shield(t) { osc('triangle', 300, 600, t, 0.15, 0.18); osc('sine', 900, 1200, t, 0.18, 0.07); },
    // enemy contact attack: whoosh + growl
    enemyAtk(t) { noise(t, 0.16, 0.45, 'bandpass', 400, 1600, 1.5); osc('sawtooth', 110, 70, t, 0.16, 0.14); },
    playerHit(t) { osc('square', 150, 45, t, 0.25, 0.35); noise(t, 0.22, 0.7, 'lowpass', 1200, 150, 1); osc('sine', 70, 30, t, 0.3, 0.7); },
    wave(t) { osc('sawtooth', 110, 220, t, 0.5, 0.16); osc('sawtooth', 165, 330, t + 0.05, 0.5, 0.11); },
    turn(t) { osc('triangle', 520, 520, t, 0.08, 0.12); osc('triangle', 780, 780, t + 0.08, 0.1, 0.12); },
    endTurn(t) { osc('triangle', 660, 330, t, 0.14, 0.14); noise(t, 0.12, 0.25, 'bandpass', 1200, 400, 2); },
    victory(t) { [523, 659, 784, 1046, 1318].forEach((f, i) => osc('triangle', f, f, t + i * 0.09, 0.35, 0.2)); },
    defeat(t) { [392, 311, 262, 196].forEach((f, i) => osc('sawtooth', f, f * 0.98, t + i * 0.16, 0.4, 0.13)); },
    deny(t) { osc('square', 220, 160, t, 0.12, 0.1); },
    // menu / run screens
    select(t) { osc('triangle', 880, 1320, t, 0.06, 0.1); noise(t, 0.05, 0.15, 'highpass', 5000, 5000); },
    pick(t) { noise(t, 0.16, 0.4, 'bandpass', 500, 4200, 3); [660, 990, 1320].forEach((f, i) => osc('triangle', f, f, t + i * 0.045, 0.14, 0.13)); },
    coin(t) { osc('square', 1560, 1560, t, 0.05, 0.07); osc('square', 2090, 2090, t + 0.06, 0.16, 0.07); osc('sine', 3120, 3120, t + 0.06, 0.18, 0.05); },
    upgrade(t) { [392, 523, 659, 784, 1046].forEach((f, i) => osc('triangle', f, f * 1.01, t + i * 0.05, 0.22, 0.13)); noise(t + 0.2, 0.3, 0.3, 'highpass', 3000, 8000); osc('sine', 80, 40, t, 0.3, 0.4); },
    heal(t) { [330, 415, 494, 659].forEach((f, i) => osc('sine', f, f * 1.5, t + i * 0.07, 0.35, 0.14)); },
    step(t) { osc('sine', 220, 440, t, 0.12, 0.2); noise(t, 0.1, 0.25, 'bandpass', 800, 2400, 2); },
    open(t) { noise(t, 0.3, 0.5, 'bandpass', 300, 3000, 1.5); osc('sawtooth', 110, 440, t, 0.25, 0.12); [784, 1046, 1318].forEach((f, i) => osc('triangle', f, f, t + 0.18 + i * 0.06, 0.25, 0.12)); },
    relic(t) { [523, 784, 1046, 1568].forEach((f, i) => osc('sine', f, f, t + i * 0.06, 0.5, 0.12)); osc('sawtooth', 60, 120, t, 0.4, 0.1); },
    relicPing(t) { osc('sine', 1760, 1760, t, 0.12, 0.06); },
    // screen transitions + run-screen ceremony (polish-1)
    whoosh(t) { noise(t, 0.22, 0.22, 'bandpass', 500, 3200, 1.6); },
    swoosh(t) { noise(t, 0.38, 0.4, 'bandpass', 2600, 300, 1.4); osc('sawtooth', 240, 60, t, 0.35, 0.1); osc('sine', 70, 35, t + 0.08, 0.4, 0.45); },
    tick(t, o) { const f = 900 * semi(Math.min(24, o.step || 0)); osc('square', f, f, t, 0.03, 0.05); },
    stamp(t) { osc('sine', 110, 30, t, 0.5, 0.9); noise(t, 0.4, 0.8, 'lowpass', 2400, 90, 0.7); osc('square', 220, 110, t, 0.12, 0.12); },
    bossDown(t) { osc('sine', 55, 25, t, 1.2, 0.9); noise(t, 1.0, 0.9, 'lowpass', 3000, 60, 0.6); osc('sawtooth', 880, 55, t, 0.9, 0.16); [392, 523, 659, 784, 1046].forEach((f, i) => osc('triangle', f, f, t + 0.45 + i * 0.08, 0.5, 0.14)); },
    full(t) { osc('square', 330, 250, t, 0.08, 0.08); osc('square', 250, 190, t + 0.09, 0.1, 0.08); },
    // polish-2: frozen enemy shatters (glass crack + high tinkle + low thump)
    // fx-3: o.gen = shatter chain generation: the tinkle climbs a whole tone per generation (an octave at most)
    shatter(t, o) { const k = semi(Math.min(12, ((o && o.gen) || 1) - 1) * 2); noise(t, 0.18, 0.7, 'highpass', 3500, 1800, 1.2); [2637, 3520, 4186].forEach((f, i) => osc('triangle', f * k, f * k * 0.97, t + 0.015 + i * 0.025, 0.16, 0.07)); osc('sine', 140, 50, t, 0.18, 0.4); },
    // fx-3: the first shatter of a play: heavy glass burst (long crack + falling shards + sub thump)
    iceBurst(t) { noise(t, 0.45, 0.9, 'highpass', 5000, 900, 0.9); osc('sine', 110, 32, t, 0.45, 0.85); [4186, 3136, 3729, 2637, 3322].forEach((f, i) => osc('triangle', f, f * 0.96, t + 0.03 + i * 0.035, 0.14, 0.06)); osc('square', 880, 220, t, 0.12, 0.08); },
    // fx-3: flame turret jet (low roar + crackle)
    flame(t) { noise(t, 0.4, 0.55, 'bandpass', 300, 1400, 0.9); noise(t + 0.05, 0.3, 0.25, 'highpass', 2500, 4000, 1); osc('sine', 85, 50, t, 0.3, 0.35); },
    // fx-3: thaw_burst (steam hiss into a fire whoomp)
    thaw(t) { noise(t, 0.35, 0.45, 'highpass', 6000, 2500, 0.8); noise(t + 0.08, 0.5, 0.8, 'lowpass', 600, 2400, 0.7); osc('sine', 70, 140, t + 0.08, 0.4, 0.6); },
  };
  if (typeof document !== 'undefined') {
    // tab hidden -> pause the clock; the next gesture resumes it
    document.addEventListener('visibilitychange', () => {
      try {
        if (!ac) return;
        if (document.hidden) { stale = true; htmlUnlocked = false; ac.suspend(); } else {
          if (A.mix) setSession('ambient');
          if (ac.state !== 'running') ac.resume().catch(() => { });
        }
      } catch (e) { /* ignore */ }
    });
    // iOS app switch / bfcache can skip visibilitychange: treat these as "came back" too
    window.addEventListener('pagehide', () => { stale = true; htmlUnlocked = false; });
    window.addEventListener('blur', () => { if (ac) stale = true; });
  }
  // mix saved on: ask for the mixable session from the start (no gesture needed to set the type)
  if (A.mix) setSession('ambient');
  G.Audio = A;
})();
