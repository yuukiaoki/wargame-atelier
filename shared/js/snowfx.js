// 戦術級シリーズ共通 — 粉雪エフェクト（shared/js/snowfx.js）
// もとはナルヴァ 1700・戦術級の粉雪エフェクト。量・間合い・粒の
// パラメータは SCENARIO.snowfx で作品ごとに調整する（未指定なら
// ナルヴァの値が既定）。
// 画面全体に、時折ふわりと粉雪が舞う演出。桜吹雪のように、静かな間合いの
// あとに一陣の風で雪片が斜めに流れ、やがて収まる。常時表示ではない。
// - 盤面の吹雪（吹雪ターン中のマップ上の雪、game.js の drawSnow）とは別系統。
//   こちらは画面全体にかかる雰囲気づけ専用の軽いオーバーレイ。
// - 有効／無効は開始画面の「粉雪の演出を出す」チェックボックス（#snow-check）
//   に連動する。チェックが無い環境では有効扱い。
// - OS の「視差効果を減らす」（prefers-reduced-motion）設定時は出さない。
// - 静かな間は rAF を止め、タイマーだけ回す。フレークは最大 150 片。
//   0.27 で、史実の当日の吹雪に寄せて頻度と量をはっきり増やした
//   （間合いは短く、ひと吹きは長く、片数と濃さも引き上げ）。
(function () {
  "use strict";

  var canvas = document.getElementById("snowfx");
  if (!canvas || !canvas.getContext) return;
  var ctx = canvas.getContext("2d");

  // 作品ごとの調整値（SCENARIO.snowfx）。ナルヴァの値が既定。
  var CFG = {
    maxFlakes: 150, calmBase: 2500, calmVar: 3500,
    gustBase: 7000, gustVar: 5000,
    rBase: 0.9, rVar: 2.1, vxBase: 34, vxVar: 40, vyBase: 18, vyVar: 28,
    aBase: 0.3, aVar: 0.35, spawnBase: 2, spawnExtraProb: 0.5
  };
  try {
    if (typeof SCENARIO !== "undefined" && SCENARIO && SCENARIO.snowfx) {
      for (var k in SCENARIO.snowfx) CFG[k] = SCENARIO.snowfx[k];
    }
  } catch (e) { /* 設定が読めなければ既定値 */ }
  var MAX_FLAKES = CFG.maxFlakes;
  var DPR = Math.min(1.25, window.devicePixelRatio || 1);

  function resize() {
    canvas.width = Math.floor(window.innerWidth * DPR);
    canvas.height = Math.floor(window.innerHeight * DPR);
  }
  resize();
  window.addEventListener("resize", resize);

  function reducedMotion() {
    try {
      return typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    } catch (e) { return false; }
  }
  function enabled() {
    if (reducedMotion()) return false;
    var chk = document.getElementById("snow-check");
    return !chk || chk.checked;
  }

  // 状態: "calm"（静かな間合い）→ "gust"（一陣の粉雪）→ "calm" …
  var mode = "calm";
  var timer = null;
  var rafId = null;
  var flakes = [];
  var gustUntil = 0;   // 雪片の追加を続ける時刻
  var gustEndAt = 0;   // 残りの雪片が消えきる見込みの時刻
  var lastT = 0;

  function scheduleCalm() {
    mode = "calm";
    flakes = [];
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (timer) clearTimeout(timer);
    // 次のひと吹きまで 2.5〜6 秒の間合い（0.27 で短縮）
    timer = setTimeout(startGust, CFG.calmBase + GameRNG.fx() * CFG.calmVar);
  }

  function spawnFlake(now) {
    // 画面上部か左端から、風に乗って斜め下へ流れる雪片
    var fromTop = GameRNG.fx() < 0.7;
    flakes.push({
      x: fromTop ? GameRNG.fx() * canvas.width : -8,
      y: fromTop ? -8 : GameRNG.fx() * canvas.height * 0.5,
      r: (CFG.rBase + GameRNG.fx() * CFG.rVar) * DPR,
      vx: (CFG.vxBase + GameRNG.fx() * CFG.vxVar) * DPR,   // 横風（左→右）
      vy: (CFG.vyBase + GameRNG.fx() * CFG.vyVar) * DPR,   // 落下はゆっくり
      sway: GameRNG.fx() * Math.PI * 2,     // 揺れの位相
      swaySpeed: 0.6 + GameRNG.fx() * 1.1,
      swayAmp: (10 + GameRNG.fx() * 16) * DPR,
      alpha: CFG.aBase + GameRNG.fx() * CFG.aVar,
      born: now
    });
  }

  function startGust() {
    timer = null;
    if (!enabled()) { scheduleCalm(); return; }
    mode = "gust";
    var now = performance.now();
    gustUntil = now + CFG.gustBase + GameRNG.fx() * CFG.gustVar; // ひと吹きの長さ
    gustEndAt = gustUntil + 3500;                 // 余韻で消える
    lastT = now;
    rafId = requestAnimationFrame(tick);
  }

  function tick(now) {
    rafId = null;
    if (mode !== "gust") return;
    if (!enabled()) { scheduleCalm(); return; }
    var dt = Math.min(64, lastT ? now - lastT : 16) / 1000;
    lastT = now;

    if (now < gustUntil && flakes.length < MAX_FLAKES) {
      // 少しずつ湧かせる（1フレームに2〜3片、0.27 で増量）
      for (var si = 0; si < CFG.spawnBase; si++) spawnFlake(now);
      if (GameRNG.fx() < CFG.spawnExtraProb) spawnFlake(now);
    }

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    // 立ち上がりと収まりをなめらかにする包絡（0→1→0）
    var env = 1;
    if (now > gustUntil) env = Math.max(0, 1 - (now - gustUntil) / 3000);

    var alive = [];
    for (var i = 0; i < flakes.length; i++) {
      var f = flakes[i];
      f.sway += f.swaySpeed * dt;
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      var dx = Math.sin(f.sway) * f.swayAmp * 0.35;
      if (f.x - 12 < canvas.width && f.y - 12 < canvas.height) {
        alive.push(f);
        var fadeIn = Math.min(1, (now - f.born) / 900);
        ctx.beginPath();
        ctx.arc(f.x + dx, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(252,253,255," + (f.alpha * env * fadeIn).toFixed(3) + ")";
        ctx.fill();
      }
    }
    flakes = alive;

    if (now < gustEndAt && (flakes.length || now < gustUntil)) {
      rafId = requestAnimationFrame(tick);
    } else {
      scheduleCalm();
    }
  }

  // チェックを外したら、その場で静かな状態に戻す
  var chk = document.getElementById("snow-check");
  if (chk) {
    chk.addEventListener("change", function () {
      if (!chk.checked && mode === "gust") {
        if (rafId) cancelAnimationFrame(rafId);
        rafId = null;
        scheduleCalm();
      }
    });
  }

  scheduleCalm();
})();
