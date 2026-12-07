// ナルヴァ 1700・戦術級 — 粉雪エフェクト（v0.15）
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

  var MAX_FLAKES = 150;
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
    timer = setTimeout(startGust, 2500 + Math.random() * 3500);
  }

  function spawnFlake(now) {
    // 画面上部か左端から、風に乗って斜め下へ流れる雪片
    var fromTop = Math.random() < 0.7;
    flakes.push({
      x: fromTop ? Math.random() * canvas.width : -8,
      y: fromTop ? -8 : Math.random() * canvas.height * 0.5,
      r: (0.9 + Math.random() * 2.1) * DPR,
      vx: (34 + Math.random() * 40) * DPR,   // 横風（左→右）
      vy: (18 + Math.random() * 28) * DPR,   // 落下はゆっくり
      sway: Math.random() * Math.PI * 2,     // 揺れの位相
      swaySpeed: 0.6 + Math.random() * 1.1,
      swayAmp: (10 + Math.random() * 16) * DPR,
      alpha: 0.3 + Math.random() * 0.35,
      born: now
    });
  }

  function startGust() {
    timer = null;
    if (!enabled()) { scheduleCalm(); return; }
    mode = "gust";
    var now = performance.now();
    gustUntil = now + 7000 + Math.random() * 5000; // 7〜12 秒舞う（0.27 で延長）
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
      spawnFlake(now);
      spawnFlake(now);
      if (Math.random() < 0.5) spawnFlake(now);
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
