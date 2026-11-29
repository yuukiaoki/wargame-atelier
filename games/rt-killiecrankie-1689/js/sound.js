// キリークランキー 1689 — 効果音エンジン
// Web Audio API で全ての音を手続き的に合成する（外部素材なし）。桶狭間 1560 の sound.js と同じ流儀。
// - AudioContext は最初のユーザー操作で生成・resume する。
// - 音が出なくてもゲームが止まらないよう全処理を try/catch で防御する。
// - ミュート状態は localStorage に保存（キー: killiecrankie1689.sound、"1"=オン）。
(function () {
  "use strict";

  var LS_KEY = "killiecrankie1689.sound";
  var on = true;
  try {
    var saved = localStorage.getItem(LS_KEY);
    if (saved === "0") on = false;
  } catch (e) { /* 既定（オン）で続行 */ }

  var ctx = null, master = null, noiseBuf = null;
  var MASTER_VOL = 0.85;

  function ensureCtx() {
    if (ctx) return ctx;
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = on ? MASTER_VOL : 0;
      master.connect(ctx.destination);
    } catch (e) { ctx = null; master = null; }
    return ctx;
  }
  function unlock() {
    try {
      try {
        if (typeof navigator !== "undefined" && navigator.audioSession) {
          navigator.audioSession.type = "playback";
        }
      } catch (e) {}
      var c = ensureCtx();
      if (!c) return;
      if (c.state === "suspended") {
        var p = c.resume();
        if (p && typeof p.catch === "function") p.catch(function () {});
      }
      try {
        var silent = c.createBuffer(1, 1, c.sampleRate);
        var ss = c.createBufferSource();
        ss.buffer = silent; ss.connect(c.destination); ss.start(0);
      } catch (e) {}
    } catch (e) {}
  }
  function ready() {
    if (!on) return false;
    try {
      if (!ensureCtx()) return false;
      if (ctx.state === "suspended") unlock();
      return true;
    } catch (e) { return false; }
  }
  function getNoise() {
    if (noiseBuf) return noiseBuf;
    var len = Math.floor(ctx.sampleRate * 1.2);
    noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    var d = noiseBuf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return noiseBuf;
  }
  function noiseHit(t, dur, type, freq, q, vol) {
    var src = ctx.createBufferSource();
    src.buffer = getNoise();
    src.playbackRate.value = 0.9 + Math.random() * 0.2;
    var f = ctx.createBiquadFilter();
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    var g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(master);
    src.start(t); src.stop(t + dur + 0.05);
  }
  function tone(t, type, f0, f1, dur, vol) {
    var o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    var g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(master);
    o.start(t); o.stop(t + dur + 0.05);
  }
  function drum(t, vol, base) {
    tone(t, "sine", base || 150, 52, 0.28, vol);
    noiseHit(t, 0.09, "lowpass", 500, 0.7, vol * 0.5);
  }
  function pluck(t, freq, vol) {
    tone(t, "triangle", freq, freq, 0.5, vol);
    tone(t, "sine", freq * 2, freq * 2, 0.22, vol * 0.35);
  }

  function tap() {
    try {
      if (!ready()) return;
      var t = ctx.currentTime;
      noiseHit(t, 0.06, "bandpass", 1700, 6, 0.18);
      tone(t, "square", 840, 620, 0.045, 0.05);
    } catch (e) {}
  }
  function move() {
    try {
      if (!ready()) return;
      var t = ctx.currentTime;
      for (var i = 0; i < 3; i++) {
        var tt = t + i * 0.12;
        noiseHit(tt, 0.08, "lowpass", 380, 0.6, 0.13);
        tone(tt, "sine", 95, 60, 0.08, 0.08);
      }
    } catch (e) {}
  }
  function step() {
    try {
      if (!ready()) return;
      var t = ctx.currentTime;
      noiseHit(t, 0.07, "lowpass", 340, 0.6, 0.06);
    } catch (e) {}
  }
  // マスケット斉射：破裂音の塊＋低い轟き
  function volley(big) {
    try {
      if (!ready()) return;
      var t = ctx.currentTime;
      var n = big ? 7 : 4;
      for (var i = 0; i < n; i++) {
        var tt = t + Math.random() * 0.14;
        noiseHit(tt, 0.16, "lowpass", 900 + Math.random() * 500, 0.5, 0.16);
        noiseHit(tt, 0.05, "highpass", 2600, 0.7, 0.10);
      }
      tone(t, "sine", 120, 45, 0.35, 0.16);
    } catch (e) {}
  }
  // 白兵戦：剣の打ち合い
  function melee() {
    try {
      if (!ready()) return;
      var t = ctx.currentTime;
      for (var i = 0; i < 3; i++) {
        var tt = t + i * 0.09 + Math.random() * 0.03;
        noiseHit(tt, 0.08, "highpass", 3600 + Math.random() * 900, 0.7, 0.15);
        tone(tt, "sine", 2900 + Math.random() * 1400, 2400, 0.1, 0.05);
      }
      drum(t + 0.05, 0.25, 140);
    } catch (e) {}
  }
  // 突撃：太鼓の連打＋高まるノイズ（鬨の声の代わり）
  function charge() {
    try {
      if (!ready()) return;
      var t = ctx.currentTime;
      for (var i = 0; i < 5; i++) drum(t + i * 0.11, 0.28 + i * 0.04, 165);
      var src = ctx.createBufferSource();
      src.buffer = getNoise();
      var f = ctx.createBiquadFilter();
      f.type = "bandpass"; f.Q.value = 1.4;
      f.frequency.setValueAtTime(500, t);
      f.frequency.exponentialRampToValueAtTime(1150, t + 0.55);
      var g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.10, t + 0.3);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
      src.connect(f); f.connect(g); g.connect(master);
      src.start(t); src.stop(t + 0.65);
    } catch (e) {}
  }
  // 潰走：下降する短いフレーズ
  function rout() {
    try {
      if (!ready()) return;
      var t = ctx.currentTime;
      pluck(t, 392.00, 0.14);
      pluck(t + 0.13, 329.63, 0.14);
      pluck(t + 0.26, 261.63, 0.14);
    } catch (e) {}
  }
  function phase() {
    try {
      if (!ready()) return;
      var t = ctx.currentTime;
      drum(t, 0.4, 150);
      drum(t + 0.22, 0.28, 130);
    } catch (e) {}
  }
  function alarm() {
    try {
      if (!ready()) return;
      var t = ctx.currentTime;
      for (var i = 0; i < 6; i++) drum(t + i * 0.1, 0.18 + i * 0.02, 190);
    } catch (e) {}
  }
  function win() {
    try {
      if (!ready()) return;
      var t = ctx.currentTime;
      drum(t, 0.5, 160);
      var seq = [440.00, 523.25, 587.33, 659.25, 783.99, 880.00];
      for (var i = 0; i < seq.length; i++) pluck(t + 0.15 + i * 0.13, seq[i], 0.2);
      drum(t + 0.15 + seq.length * 0.13, 0.4, 150);
    } catch (e) {}
  }
  function lose() {
    try {
      if (!ready()) return;
      var t = ctx.currentTime;
      drum(t, 0.4, 120);
      var seq = [329.63, 293.66, 261.63, 220.00];
      for (var i = 0; i < seq.length; i++) pluck(t + 0.2 + i * 0.24, seq[i], 0.16);
      tone(t + 1.2, "sine", 110, 55, 0.7, 0.10);
    } catch (e) {}
  }

  function setOn(v) {
    on = !!v;
    try { localStorage.setItem(LS_KEY, on ? "1" : "0"); } catch (e) {}
    try {
      if (master && ctx) master.gain.setTargetAtTime(on ? MASTER_VOL : 0, ctx.currentTime, 0.03);
    } catch (e) {}
  }
  function toggle() { setOn(!on); return on; }
  function isOn() { return on; }

  try {
    document.addEventListener("pointerdown", function () { unlock(); }, { capture: true, passive: true });
  } catch (e) {}

  globalThis.Snd = {
    unlock: unlock, isOn: isOn, setOn: setOn, toggle: toggle,
    tap: tap, move: move, step: step,
    volley: volley, melee: melee, charge: charge, rout: rout,
    phase: phase, alarm: alarm, win: win, lose: lose
  };
})();
