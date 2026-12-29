// 戦術級シリーズ共通 — 効果音エンジン（shared/js/sound.js）
// もとはナルヴァ 1700 の効果音エンジン。ゲームごとの差（保存キー・
// 相手陣営のID・音声ファイルの版数・第2号令の音源）は SCENARIO の
// 設定（lsPrefix / foeSide / assetVer / order2Src）から読む。
// 効果音は Web Audio API で手続き的に合成する（音声ファイルは使わない）。
// 例外は声と軍楽：号令とゴーポー宣言の叫びは、スウェーデン語・男性の声で
// 事前生成した小さな音声ファイル（audio/order-*.mp3）を再生し、対戦の
// 開始・終了には両軍の行進曲（audio/music-*.mp3、ファイフ＋ドラムの
// 合成で書き出した様式作）を流す。プレイ中の BGM ループにはしない。
// 端末の音声合成に依存しないため、どの端末でも同じ男性の声で鳴る。
// 方針:
// - AudioContext は最初のユーザー操作（pointerdown／開始ボタン）で生成・resume する。
// - 音が出なくてもゲームが止まらないよう、全処理を try/catch で防御する。
//   AudioContext が無い環境では全関数が無音で何もしない。
// - ミュート状態は localStorage に保存する（キー: <作品の lsPrefix>.sound、"1"=オン）。
(function () {
  "use strict";

  // ゲームごとの設定（SCENARIO）。読めない環境では既定値で動く。
  var CFG_PREFIX = "wargame", CFG_FOE = "russia", CFG_VER = "20261201-tac19", CFG_ORDER2 = null;
  try {
    if (typeof SCENARIO !== "undefined" && SCENARIO) {
      if (SCENARIO.lsPrefix) CFG_PREFIX = SCENARIO.lsPrefix;
      if (SCENARIO.foeSide) CFG_FOE = SCENARIO.foeSide;
      if (SCENARIO.assetVer) CFG_VER = SCENARIO.assetVer;
      if (SCENARIO.order2Src) CFG_ORDER2 = SCENARIO.order2Src;
    }
  } catch (e) { /* 設定が読めなくても音響は既定値で続行 */ }
  var LS_KEY = CFG_PREFIX + ".sound";
  var on = true;
  try {
    var saved = localStorage.getItem(LS_KEY);
    if (saved === "0") on = false;
  } catch (e) { /* 保存が読めなくても既定（オン）で続行 */ }

  var ctx = null;      // AudioContext
  var master = null;   // マスターゲイン（ミュートはここを 0 にする）
  var noiseBuf = null; // ノイズバッファ（使い回し）
  var stormGain = null; // 雨音ループのゲイン（ノードは一度だけ作る）
  var stormWanted = false;

  var MASTER_VOL = 0.85; // スマホのスピーカーでも聞き取れる水準に（2026-11-24 引き上げ）

  // ---------- 音量（3段階） ----------
  // プレイヤーが変えられるマスター音量。合成音（マスターゲイン）と
  // 声の音声ファイル（Audio 要素の volume）の両方に、同じ倍率を反映する。
  // 初期値は「中」（倍率0.6。号令が大きすぎるとの指摘を受けた調整値）。
  // 設定は localStorage に保存し、保存できない環境ではその回限りで効く。
  var VOL_KEY = CFG_PREFIX + ".volume";
  var VOL_STEPS = [0.3, 0.6, 1.0];
  var VOL_NAMES = ["小", "中", "大"];
  var volIdx = 1; // 既定は「中」
  try {
    var vsaved = localStorage.getItem(VOL_KEY);
    if (vsaved !== null) {
      var vi = parseInt(vsaved, 10);
      if (vi >= 0 && vi < VOL_STEPS.length) volIdx = vi;
    }
  } catch (e) { /* 保存が読めなくても既定（中）で続行 */ }
  function volMul() { return VOL_STEPS[volIdx]; }
  function masterLevel() { return on ? MASTER_VOL * volMul() : 0; }

  // ---------- 基盤 ----------
  function ensureCtx() {
    if (ctx) return ctx;
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = masterLevel();
      master.connect(ctx.destination);
    } catch (e) {
      ctx = null;
      master = null;
    }
    return ctx;
  }
  // ユーザー操作のタイミングで呼ぶ。生成と resume、風音ノードの用意まで行う。
  function unlock() {
    try {
      // iOS 17+: オーディオセッションを「再生（playback）」にすると、
      // マナーモード（消音スイッチ）でも Web Audio が鳴るようになる。
      try {
        if (typeof navigator !== "undefined" && navigator.audioSession) {
          navigator.audioSession.type = "playback";
        }
      } catch (e) { /* 非対応環境では何もしない */ }
      var c = ensureCtx();
      if (!c) return;
      if (c.state === "suspended") {
        var p = c.resume();
        if (p && typeof p.catch === "function") p.catch(function () {});
      }
      // 古い iOS 向けの確実な解放策：ジェスチャの中で無音バッファを一度再生する。
      try {
        var silent = c.createBuffer(1, 1, c.sampleRate);
        var ss = c.createBufferSource();
        ss.buffer = silent;
        ss.connect(c.destination);
        ss.start(0);
      } catch (e) { /* 失敗しても続行 */ }
      ensureStorm();
      applyStorm();
      // 号令の音声ファイルを先読みし、初回の隊形変更でも遅れなく鳴らす
      orderEl("column");
      orderEl("line");
      gapaEl();
      // 軍楽も先読みし、開始ボタンを押した直後から遅れなく流す
      musicEl("sweden");
      musicEl(CFG_FOE);
      // 第2号令（他陣営の号令）がある作品ではそちらも先読みする
      if (CFG_ORDER2) { orderPlEl("column"); orderPlEl("line"); orderPlEl("square"); }
    } catch (e) { /* 音響の失敗は無視する */ }
  }
  // 音を鳴らせる状態か（オン、かつ AudioContext が作れるか）
  function ready() {
    if (!on) return false;
    try {
      if (!ensureCtx()) return false;
      if (ctx.state === "suspended") unlock();
      return true;
    } catch (e) {
      return false;
    }
  }
  function getNoise() {
    if (noiseBuf) return noiseBuf;
    var len = Math.floor(ctx.sampleRate * 1.2);
    noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    var d = noiseBuf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = GameRNG.fx() * 2 - 1;
    return noiseBuf;
  }

  // ---------- 合成の部品 ----------
  // フィルタを通したノイズの短い打撃（木片・ダイス・刀の金属音などの素）
  function noiseHit(t, dur, type, freq, q, vol) {
    var src = ctx.createBufferSource();
    src.buffer = getNoise();
    src.playbackRate.value = 0.9 + GameRNG.fx() * 0.2;
    var f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    var g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(master);
    src.start(t);
    src.stop(t + dur + 0.05);
  }
  // 減衰する単音（太鼓の胴鳴り、撥弦の胴など）
  function tone(t, type, f0, f1, dur, vol) {
    var o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    var g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }
  // 太鼓の一打（胴鳴りのピッチダウン＋皮のノイズ）
  function drum(t, vol, base) {
    tone(t, "sine", base || 150, 52, 0.28, vol);
    noiseHit(t, 0.09, "lowpass", 500, 0.7, vol * 0.5);
  }
  // 小鼓（触れ太鼓用。軽く短く）
  function miniDrum(t, vol) {
    tone(t, "sine", 235, 95, 0.13, vol);
    noiseHit(t, 0.05, "lowpass", 900, 0.7, vol * 0.6);
  }
  // 筝ふうの撥弦（三角波＋倍音、短い減衰）
  function pluck(t, freq, vol) {
    tone(t, "triangle", freq, freq, 0.5, vol);
    tone(t, "sine", freq * 2, freq * 2, 0.22, vol * 0.35);
  }

  // ---------- 個別の音 ----------
  // UI操作：木片のような短いタップ
  function tap() {
    try {
      if (!ready()) return;
      var t = ctx.currentTime;
      noiseHit(t, 0.06, "bandpass", 1700, 6, 0.20);
      tone(t, "square", 840, 620, 0.045, 0.05);
    } catch (e) {}
  }
  // 通常ボタンの控えめなクリック：短い正弦波のブリップ（叫び声は使わない）
  function click() {
    try {
      if (!ready()) return;
      var t = ctx.currentTime;
      tone(t, "sine", 1150, 820, 0.05, 0.055);
    } catch (e) {}
  }
  // 移動（プレイヤー）：行軍の足音3歩＋衣擦れ
  function move() {
    try {
      if (!ready()) return;
      var t = ctx.currentTime;
      for (var i = 0; i < 3; i++) {
        var tt = t + i * 0.13;
        noiseHit(tt, 0.09, "lowpass", 380, 0.6, 0.16);
        tone(tt, "sine", 95, 60, 0.09, 0.10);
      }
      noiseHit(t + 0.05, 0.3, "bandpass", 900, 1.2, 0.05);
    } catch (e) {}
  }
  // 移動（AI）：ごく弱い足音ひとつ
  function step() {
    try {
      if (!ready()) return;
      var t = ctx.currentTime;
      noiseHit(t, 0.08, "lowpass", 340, 0.6, 0.07);
      tone(t, "sine", 90, 58, 0.08, 0.05);
    } catch (e) {}
  }
  // 戦闘：ダイスを振る音 → 一斉射撃の銃声（ばらついた斉射）＋大砲ふうの胴鳴り
  // （戦列版では砲撃専用に使う。歩兵・騎兵の白兵戦は下の meleeInf / meleeCav）
  function combat() {
    try {
      if (!ready()) return;
      var t = ctx.currentTime;
      for (var i = 0; i < 5; i++) {
        noiseHit(t + i * 0.055 + GameRNG.fx() * 0.02, 0.04, "bandpass",
          2400 + GameRNG.fx() * 800, 5, 0.13);
      }
      var tc = t + 0.34;
      // 小銃の斉射：鋭い破裂音が少しずつずれて重なる
      for (var j = 0; j < 7; j++) {
        noiseHit(tc + j * 0.045 + GameRNG.fx() * 0.03, 0.07, "highpass", 2600, 0.7, 0.16);
      }
      drum(tc + 0.03, 0.55, 120); // 大砲の胴鳴り
      noiseHit(tc + 0.22, 0.06, "highpass", 3000, 0.7, 0.10); // 遅れた一発
    } catch (e) {}
  }
  // 大砲：ローパスをかけたノイズの轟き＋サブサインのピッチ落下＋長い減衰テール
  function cannon() {
    try {
      if (!ready()) return;
      var t = ctx.currentTime;
      // 轟きの本体：ノイズをローパスで絞りながら長く減衰させる
      var src = ctx.createBufferSource();
      src.buffer = getNoise();
      src.playbackRate.value = 0.7;
      var f = ctx.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.setValueAtTime(850, t);
      f.frequency.exponentialRampToValueAtTime(65, t + 0.85);
      f.Q.value = 0.6;
      var g = ctx.createGain();
      g.gain.setValueAtTime(0.9, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.35);
      src.connect(f);
      f.connect(g);
      g.connect(master);
      src.start(t);
      src.stop(t + 1.45);
      tone(t, "sine", 96, 31, 1.05, 0.62);       // サブサインの腹鳴り（ピッチ落下）
      tone(t + 0.02, "sine", 58, 26, 1.2, 0.30); // さらに低い残響
      noiseHit(t, 0.07, "highpass", 1700, 0.7, 0.16); // 発射の破裂
      noiseHit(t + 0.3, 0.55, "lowpass", 170, 0.5, 0.13); // 遠鳴りの尾
    } catch (e) {}
  }
  // マスケット斉射：大隊規模の一斉射撃。第一波の破裂がほぼ同時に重なって
  // 斉射の本体を作り、少し遅れてばらつく追い射ちが尾を引く。その下に
  // 低音の胴鳴りと、煙のように長く残る残響を敷く（2026-12-29 増強）。
  function volley() {
    try {
      if (!ready()) return;
      var t = ctx.currentTime;
      var i, tt;
      // 第一波：ほぼ同時の破裂（斉射の本体）
      for (i = 0; i < 14; i++) {
        tt = t + GameRNG.fx() * 0.09 + i * 0.012;
        noiseHit(tt, 0.08, "highpass", 2300 + GameRNG.fx() * 500, 0.7, 0.13 + GameRNG.fx() * 0.04); // 破裂
        noiseHit(tt, 0.15, "bandpass", 850 + GameRNG.fx() * 250, 0.8, 0.09); // 銃身の響き
      }
      // 第二波：遅れてばらつく追い射ち（斉射の乱れ）
      for (i = 0; i < 8; i++) {
        tt = t + 0.13 + GameRNG.fx() * 0.3 + i * 0.03;
        noiseHit(tt, 0.07, "highpass", 2500, 0.7, 0.07 + GameRNG.fx() * 0.03);
        noiseHit(tt, 0.13, "bandpass", 950, 0.8, 0.05);
      }
      drum(t + 0.04, 0.5, 92); // 低音の胴鳴り
      noiseHit(t + 0.08, 0.8, "lowpass", 300, 0.5, 0.13); // 煙のような残響
      noiseHit(t + 0.5, 0.06, "highpass", 2800, 0.7, 0.05); // 最後に遅れた一発
    } catch (e) {}
  }
  // 馬のいななき：下降するピッチ＋ビブラート＋トレモロ（様式化した近似）
  function neigh() {
    try {
      if (!ready()) return;
      var t = ctx.currentTime;
      var dur = 0.85;
      var o = ctx.createOscillator();
      o.type = "sawtooth";
      o.frequency.setValueAtTime(1150, t);
      o.frequency.exponentialRampToValueAtTime(720, t + 0.28);
      o.frequency.setValueAtTime(980, t + 0.34);
      o.frequency.exponentialRampToValueAtTime(430, t + dur);
      var vib = ctx.createOscillator();
      vib.frequency.value = 13;
      var vibG = ctx.createGain();
      vibG.gain.value = 55;
      vib.connect(vibG);
      vibG.connect(o.frequency);
      var f = ctx.createBiquadFilter();
      f.type = "bandpass";
      f.frequency.value = 950;
      f.Q.value = 1.1;
      var g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.11, t + 0.08);
      g.gain.setValueAtTime(0.11, t + dur - 0.25);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      var trem = ctx.createOscillator();
      trem.frequency.value = 11;
      var tremG = ctx.createGain();
      tremG.gain.value = 0.05;
      trem.connect(tremG);
      tremG.connect(g.gain);
      o.connect(f);
      f.connect(g);
      g.connect(master);
      o.start(t);
      vib.start(t);
      trem.start(t);
      o.stop(t + dur + 0.05);
      vib.stop(t + dur + 0.05);
      trem.stop(t + dur + 0.05);
      noiseHit(t + 0.05, 0.3, "bandpass", 700, 0.8, 0.03); // 鼻息
    } catch (e) {}
  }
  // 歓声・鬨の声：音声帯域ノイズのうねり＋低い地声で群衆の叫びを近似する
  function cheer(delay) {
    try {
      if (!ready()) return;
      var t = ctx.currentTime + (delay || 0);
      var parts = [[520, 0.13], [760, 0.11], [1040, 0.09]];
      for (var i = 0; i < parts.length; i++) {
        var src = ctx.createBufferSource();
        src.buffer = getNoise();
        src.loop = true;
        src.playbackRate.value = 0.85 + i * 0.12;
        var f = ctx.createBiquadFilter();
        f.type = "bandpass";
        f.frequency.value = parts[i][0];
        f.Q.value = 0.9;
        var g = ctx.createGain();
        var t0 = t + i * 0.07;
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(parts[i][1], t0 + 0.16);
        var lfo = ctx.createOscillator();
        lfo.frequency.value = 5 + i * 1.7;
        var lg = ctx.createGain();
        lg.gain.value = parts[i][1] * 0.45;
        lfo.connect(lg);
        lg.connect(g.gain);
        g.gain.setValueAtTime(parts[i][1], t0 + 0.42);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.85);
        src.connect(f);
        f.connect(g);
        g.connect(master);
        src.start(t0);
        src.stop(t0 + 0.95);
        lfo.start(t0);
        lfo.stop(t0 + 0.95);
      }
      tone(t + 0.05, "sawtooth", 128, 118, 0.55, 0.028); // 地声のうなり
      tone(t + 0.12, "sawtooth", 146, 131, 0.5, 0.022);
    } catch (e) {}
  }
  // 突撃の叫び「わーっ」：フォルマントを通した複数の声をわずかに detune して
  // 重ね、ピッチがうねりながら上がる群衆の雄叫びに近づける。人声の完全な
  // 再現は合成では不可能であり、これは近似である。
  function warCry(delay) {
    try {
      if (!ready()) return;
      var t = ctx.currentTime + (delay || 0);
      var dur = 1.15;
      // 声の層：鋸波の「声」を数本、フォルマント帯のバンドパスへ通す
      var bases = [96, 108, 121, 136, 152];
      for (var i = 0; i < bases.length; i++) {
        var base = bases[i] * (0.96 + GameRNG.fx() * 0.08);
        var o = ctx.createOscillator();
        o.type = "sawtooth";
        o.frequency.setValueAtTime(base * 0.82, t);
        o.frequency.exponentialRampToValueAtTime(base * 1.38, t + 0.5);
        o.frequency.exponentialRampToValueAtTime(base * 1.12, t + dur);
        var vib = ctx.createOscillator();
        vib.frequency.value = 6.5 + i * 0.9;
        var vibG = ctx.createGain();
        vibG.gain.value = base * 0.05;
        vib.connect(vibG);
        vibG.connect(o.frequency);
        var f = ctx.createBiquadFilter();
        f.type = "bandpass";
        f.frequency.value = 640 + i * 130; // 「あ」のフォルマント帯をずらして重ねる
        f.Q.value = 1.15;
        var g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.052, t + 0.14 + i * 0.03);
        g.gain.setValueAtTime(0.052, t + 0.62);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(f);
        f.connect(g);
        g.connect(master);
        o.start(t);
        vib.start(t);
        o.stop(t + dur + 0.05);
        vib.stop(t + dur + 0.05);
      }
      // 群衆のざわめき：フォルマント帯ノイズのうねりを下に敷く
      var nsrc = ctx.createBufferSource();
      nsrc.buffer = getNoise();
      nsrc.loop = true;
      var nf = ctx.createBiquadFilter();
      nf.type = "bandpass";
      nf.frequency.value = 880;
      nf.Q.value = 0.7;
      var ng = ctx.createGain();
      ng.gain.setValueAtTime(0.0001, t);
      ng.gain.exponentialRampToValueAtTime(0.085, t + 0.18);
      ng.gain.setValueAtTime(0.085, t + 0.6);
      ng.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      var lfo = ctx.createOscillator();
      lfo.frequency.value = 7.5;
      var lg = ctx.createGain();
      lg.gain.value = 0.035;
      lfo.connect(lg);
      lg.connect(ng.gain);
      nsrc.connect(nf);
      nf.connect(ng);
      ng.connect(master);
      nsrc.start(t);
      nsrc.stop(t + dur + 0.05);
      lfo.start(t);
      lfo.stop(t + dur + 0.05);
    } catch (e) {}
  }
  // 歩兵の白兵攻撃：一斉射撃ののち突撃の歓声（ゴー・ポーの再現）
  function meleeInf() {
    volley();
    cheer(0.5);
  }
  // 騎兵の突撃：いななきと雄叫び
  function meleeCav() {
    neigh();
    warCry(0.35);
  }
  // フェイズ／ターン開始の合図：太鼓 二打
  function phase() {
    try {
      if (!ready()) return;
      var t = ctx.currentTime;
      drum(t, 0.45, 150);
      drum(t + 0.22, 0.3, 130);
    } catch (e) {}
  }
  // 警戒変化：触れ太鼓（加速する小鼓の連打）
  function alarm() {
    try {
      if (!ready()) return;
      var tt = ctx.currentTime;
      var gap = 0.11;
      for (var i = 0; i < 9; i++) {
        miniDrum(tt, 0.20 + i * 0.02);
        tt += gap;
        gap *= 0.88;
      }
    } catch (e) {}
  }
  // 勝敗ジングル：五音音階（A C D E G）の撥弦シンセ＋太鼓
  var PENTA = {
    A3: 220.00, C4: 261.63, D4: 293.66, E4: 329.63, G4: 392.00,
    A4: 440.00, C5: 523.25, D5: 587.33, E5: 659.25, G5: 783.99, A5: 880.00
  };
  function win() {
    try {
      if (!ready()) return;
      var t = ctx.currentTime;
      drum(t, 0.5, 160);
      var seq = [PENTA.A4, PENTA.C5, PENTA.D5, PENTA.E5, PENTA.G5, PENTA.A5];
      for (var i = 0; i < seq.length; i++) pluck(t + 0.15 + i * 0.13, seq[i], 0.22);
      drum(t + 0.15 + seq.length * 0.13, 0.4, 150);
    } catch (e) {}
  }
  function lose() {
    try {
      if (!ready()) return;
      var t = ctx.currentTime;
      drum(t, 0.4, 120);
      var seq = [PENTA.E4, PENTA.D4, PENTA.C4, PENTA.A3];
      for (var i = 0; i < seq.length; i++) pluck(t + 0.2 + i * 0.24, seq[i], 0.18);
      tone(t + 1.2, "sine", 110, 55, 0.7, 0.12);
    } catch (e) {}
  }
  // 弔鐘：低い基音に非整数倍音を重ねた鐘の音。delay 秒後に一打、
  // 間を置いて弱くもう一打。敗北・総司令官戦死など重い結末用。
  function bell(delay) {
    try {
      if (!ready()) return;
      var t0 = ctx.currentTime + (delay || 0);
      var strike = function (t, vol) {
        tone(t, "sine", 196, 195, 3.4, vol);
        tone(t, "sine", 98, 97, 3.8, vol * 0.55);
        tone(t, "sine", 392, 388, 2.2, vol * 0.38);
        tone(t, "sine", 539, 532, 1.5, vol * 0.16);
        tone(t, "sine", 742, 730, 0.9, vol * 0.08);
      };
      strike(t0, 0.34);
      strike(t0 + 1.9, 0.20);
    } catch (e) {}
  }
  // 遠の太鼓：間を置いた弱い三打。決着のつかない結末用。
  function distantDrums() {
    try {
      if (!ready()) return;
      var t = ctx.currentTime;
      drum(t, 0.10, 130);
      drum(t + 0.55, 0.07, 122);
      drum(t + 1.25, 0.05, 115);
    } catch (e) {}
  }

  // ---------- 風音（吹雪の環境音ループ） ----------
  // ノイズ → ローパス（＋ハイパスで低音を落とす）→ ゲイン。
  // ノードは一度だけ作って回し、ゲインのランプで出し入れする。
  function ensureStorm() {
    if (stormGain || !ctx) return;
    try {
      var src = ctx.createBufferSource();
      src.buffer = getNoise();
      src.loop = true;
      var lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 420;
      lp.Q.value = 0.4;
      var hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 220;
      stormGain = ctx.createGain();
      stormGain.gain.value = 0;
      src.connect(lp);
      lp.connect(hp);
      hp.connect(stormGain);
      stormGain.connect(master);
      src.start();
      // フィルタ周波数にゆっくりした揺らぎを付け、風の強弱らしくする
      var lfo = ctx.createOscillator();
      lfo.frequency.value = 0.13;
      var lg = ctx.createGain();
      lg.gain.value = 90;
      lfo.connect(lg);
      lg.connect(lp.frequency);
      lfo.start();
    } catch (e) {
      stormGain = null;
    }
  }
  function applyStorm() {
    if (!stormGain || !ctx) return;
    try {
      stormGain.gain.setTargetAtTime(stormWanted ? 0.075 : 0, ctx.currentTime, 0.6);
    } catch (e) {}
  }
  // 風音を鳴らすべき状態かどうかを毎フレーム受け取る（冪等。変化時だけランプする）
  function syncSnow(want) {
    want = !!want;
    if (want === stormWanted && stormGain) return;
    stormWanted = want;
    try {
      if (ctx) {
        ensureStorm();
        applyStorm();
      }
    } catch (e) {}
  }

  // ---------- 号令（音声ファイル再生） ----------
  // 隊形変更時のスウェーデン語号令は、スウェーデン語・男性の声で事前
  // 生成した音声ファイル（TTS 生成）を再生する。以前は端末の音声合成
  // （speechSynthesis）で読み上げていたが、iPhone のスウェーデン語音声が
  // 女性の声しかなく「号令らしくない」との指摘を受け、男性の声の録音
  // ファイル方式に変えた。端末環境に依存せず、常に同じ男性の声で鳴る。
  // 文言は史実の号令そのものではなく、現代スウェーデン語による
  // 分かりやすい表現である。再生に失敗した場合は無音でフォールバック
  // し、ゲーム動作には影響しない。
  // 第7版：金切り声寄りの4サンプル（A〜D）からユーザーが選定した C
  // （ピッチシフトなし・最も高いネイティブテイク＋プレゼンス EQ 強調、
  // 基本周波数中央値 縦隊216Hz／横隊267Hz）を組み込み済み。
  // 第8版：ゴーポー宣言の叫び「GÅ PÅ!」の実声クリップを追加（号令と
  // 同じ方針で生成：男性声・全大文字・最も高いネイティブテイク・
  // ピッチシフトなし・プレゼンス EQ 強調）。宣言時の合成 warCry は
  // この実声に置き換え、warCry は騎兵突撃用に残す。
  var ORDER_SRC = { column: "audio/order-column.mp3?v=" + CFG_VER, line: "audio/order-line.mp3?v=" + CFG_VER };
  var GAPA_SRC = "audio/order-gapa.mp3?v=" + CFG_VER;
  var orderAudio = {}; // form -> HTMLAudioElement（遅延生成して使い回す）
  var gapaAudio = null; // ゴーポーの叫び用 HTMLAudioElement
  var gapaTried = false;
  function orderEl(form) {
    if (Object.prototype.hasOwnProperty.call(orderAudio, form)) return orderAudio[form];
    var a = null;
    try {
      if (typeof Audio !== "undefined" && ORDER_SRC[form]) {
        a = new Audio(ORDER_SRC[form]);
        a.preload = "auto";
        a.volume = volMul(); // マスター音量を反映
      }
    } catch (e) { a = null; }
    orderAudio[form] = a;
    return a;
  }
  function gapaEl() {
    if (gapaTried) return gapaAudio;
    gapaTried = true;
    try {
      if (typeof Audio !== "undefined") {
        gapaAudio = new Audio(GAPA_SRC);
        gapaAudio.preload = "auto";
        gapaAudio.volume = volMul(); // マスター音量を反映
      }
    } catch (e) { gapaAudio = null; }
    return gapaAudio;
  }
  // 第2号令（相手陣営の号令。例：フラウシュタットの連合軍ポーランド語
  // 号令）。音源は SCENARIO.order2Src がある作品だけに存在し、無い作品
  // では orderPl() は何もしない。ファイル名は作品側の音源指定に従う。
  var ORDER_PL_SRC = CFG_ORDER2;
  var orderPlAudio = {}; // form -> HTMLAudioElement（遅延生成して使い回す）
  function orderPlEl(form) {
    if (Object.prototype.hasOwnProperty.call(orderPlAudio, form)) return orderPlAudio[form];
    var a = null;
    try {
      if (typeof Audio !== "undefined" && ORDER_PL_SRC && ORDER_PL_SRC[form]) {
        a = new Audio(ORDER_PL_SRC[form]);
        a.preload = "auto";
        a.volume = volMul(); // マスター音量を反映
      }
    } catch (e) { a = null; }
    orderPlAudio[form] = a;
    return a;
  }
  function stopOne(a) {
    try { if (a) { a.pause(); a.currentTime = 0; } } catch (e) { /* 停止の失敗は無視する */ }
  }
  function stopOrder() {
    for (var k in orderAudio) stopOne(orderAudio[k]);
    for (var k2 in orderPlAudio) stopOne(orderPlAudio[k2]);
    stopOne(gapaAudio);
  }
  function playClip(a) {
    if (!a) return; // Audio が使えない環境では無音で失敗する
    try { a.currentTime = 0; } catch (e) {}
    var p = a.play();
    if (p && typeof p.catch === "function") p.catch(function () {});
  }
  function order(form) {
    try {
      if (!on) return; // サウンド OFF なら鳴らさない
      if (!ORDER_SRC[form]) return;
      stopOrder(); // 連打時は前の号令を止めて最新だけ鳴らす
      playClip(orderEl(form));
    } catch (e) { /* 再生の失敗は無視する（ゲーム動作に影響させない） */ }
  }
  // 第2号令を鳴らす。呼ぶ側（エンジン）が陣営を判定し、第1号令の
  // 陣営の変更では呼ばない。
  function orderPl(form) {
    try {
      if (!on) return; // サウンド OFF なら鳴らさない
      if (!ORDER_PL_SRC || !ORDER_PL_SRC[form]) return;
      stopOrder(); // 連打時は前の号令を止めて最新だけ鳴らす
      playClip(orderPlEl(form));
    } catch (e) { /* 再生の失敗は無視する（ゲーム動作に影響させない） */ }
  }
  // ゴーポー宣言の叫び（実声）。呼ぶ側（game.js）が「プレイヤーの
  // スウェーデン軍の宣言」かどうかを判定し、AI の宣言では呼ばない。
  function gapa() {
    try {
      if (!on) return; // サウンド OFF なら鳴らさない
      stopOrder(); // 号令と重ならないよう、鳴っている声を止める
      playClip(gapaEl());
    } catch (e) { /* 再生の失敗は無視する（ゲーム動作に影響させない） */ }
  }
  // ---------- 軍楽（開始・終了の行進曲） ----------
  // 対戦の最初と最後に1回だけ流す行進曲。プレイ中の BGM ループには
  // しない。開始時はプレイヤーの軍の曲（呼び出し側＝game.js が軍を
  // 決める。スウェーデンが先手なので、迷う場合はスウェーデン側）、
  // 終了時は勝者の軍の曲で、引き分けでは呼ばない。
  // 両曲ともファイフ＋ドラムの合成で書き出した様式作（実在の行進曲の
  // 旋律そのものではない。経緯と出典確認の結果は README に記録）。
  var MUSIC_SRC = { sweden: "audio/music-sweden.mp3?v=" + CFG_VER };
  MUSIC_SRC[CFG_FOE] = "audio/music-" + CFG_FOE + ".mp3?v=" + CFG_VER;
  var musicAudio = {}; // side -> HTMLAudioElement（遅延生成して使い回す）
  var musicTried = {}; // side -> 生成を試みたか
  function musicEl(side) {
    if (musicTried[side]) return musicAudio[side] || null;
    musicTried[side] = true;
    var a = null;
    try {
      if (typeof Audio !== "undefined" && MUSIC_SRC[side]) {
        a = new Audio(MUSIC_SRC[side]);
        a.preload = "auto";
        a.volume = volMul(); // マスター音量を反映
      }
    } catch (e) { a = null; }
    musicAudio[side] = a;
    return a;
  }
  function stopMusic() {
    for (var k in musicAudio) stopOne(musicAudio[k]);
  }
  function music(side) {
    try {
      if (!on) return; // サウンド OFF なら流さない
      if (!MUSIC_SRC[side]) return;
      stopMusic(); // 両軍の曲が重ならないよう、流れている曲を止める
      stopOrder(); // 声のクリップとも重ねない
      playClip(musicEl(side));
    } catch (e) { /* 再生の失敗は無視する（ゲーム動作に影響させない） */ }
  }
  // 行進曲の短縮版：sec 秒かけてフェードアウトして止める。辛勝や
  // 敗北の結末で、勝者の軍楽を長く聞かせないために使う。
  function musicShort(side, sec) {
    try {
      if (!on) return;
      if (!MUSIC_SRC[side]) return;
      stopMusic();
      stopOrder();
      var a = musicEl(side);
      if (!a) return;
      playClip(a);
      var full = volMul();
      var steps = 6, i = 0;
      var iv = setInterval(function () {
        i++;
        try { a.volume = full * Math.max(0, 1 - i / steps); } catch (e) {}
        if (i >= steps) {
          clearInterval(iv);
          stopOne(a);
          try { a.volume = full; } catch (e) {}
        }
      }, Math.max(60, ((sec || 4) * 1000) / steps));
    } catch (e) { /* 再生の失敗は無視する（ゲーム動作に影響させない） */ }
  }
  // マスター音量を両系統（合成のマスターゲイン／声ファイルの volume）へ反映
  function applyVolume() {
    try {
      if (master && ctx) master.gain.setTargetAtTime(masterLevel(), ctx.currentTime, 0.03);
    } catch (e) {}
    for (var k in orderAudio) {
      try { if (orderAudio[k]) orderAudio[k].volume = volMul(); } catch (e) {}
    }
    for (var q in orderPlAudio) {
      try { if (orderPlAudio[q]) orderPlAudio[q].volume = volMul(); } catch (e) {}
    }
    try { if (gapaAudio) gapaAudio.volume = volMul(); } catch (e) {}
    for (var m in musicAudio) {
      try { if (musicAudio[m]) musicAudio[m].volume = volMul(); } catch (e) {}
    }
  }

  // ---------- オン／オフ ----------
  function setOn(v) {
    on = !!v;
    try { localStorage.setItem(LS_KEY, on ? "1" : "0"); } catch (e) {}
    try {
      if (master && ctx) master.gain.setTargetAtTime(masterLevel(), ctx.currentTime, 0.03);
    } catch (e) {}
    if (!on) {
      // OFF にしたら再生中の号令・軍楽も止める
      stopOrder();
      stopMusic();
    }
  }
  // 音量段階の設定（0=小／1=中／2=大）。保存し、両系統へ即反映する。
  function setVolume(i) {
    try {
      i = parseInt(i, 10);
      if (!(i >= 0 && i < VOL_STEPS.length)) return volIdx;
      volIdx = i;
      try { localStorage.setItem(VOL_KEY, String(volIdx)); } catch (e) { /* 保存できなくてもこの回は効く */ }
      applyVolume();
    } catch (e) { /* 音量変更の失敗は無視する */ }
    return volIdx;
  }
  function cycleVolume() { return setVolume((volIdx + 1) % VOL_STEPS.length); }
  function volume() { return volMul(); }
  function volumeIndex() { return volIdx; }
  function volumeName() { return VOL_NAMES[volIdx]; }
  function toggle() {
    setOn(!on);
    return on;
  }
  function isOn() { return on; }

  // 最初のユーザー操作で AudioContext を起こす（スマホの自動再生制限対策）
  try {
    document.addEventListener("pointerdown", function () { unlock(); }, { capture: true, passive: true });
  } catch (e) {}

  globalThis.Snd = {
    unlock: unlock,
    isOn: isOn,
    setOn: setOn,
    toggle: toggle,
    setVolume: setVolume,
    cycleVolume: cycleVolume,
    volume: volume,
    volumeIndex: volumeIndex,
    volumeName: volumeName,
    tap: tap,
    click: click,
    move: move,
    step: step,
    combat: combat,
    cannon: cannon,
    volley: volley,
    neigh: neigh,
    cheer: cheer,
    warCry: warCry,
    meleeInf: meleeInf,
    meleeCav: meleeCav,
    order: order,
    orderPl: orderPl,
    gapa: gapa,
    music: music,
    musicShort: musicShort,
    bell: bell,
    distantDrums: distantDrums,
    phase: phase,
    alarm: alarm,
    win: win,
    lose: lose,
    syncSnow: syncSnow
  };
})();
