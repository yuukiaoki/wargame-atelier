// キリークランキー 1689 — UI（描画・入力・時間制御）
// シミュレーション本体は sim.js、AI は ai.js、シナリオは scenario.js。
(function () {
  "use strict";

  var SC = RTScenario, SIM = RTSim;
  var canvas = document.getElementById("map");
  var ctx = canvas.getContext("2d");
  var SCALE = canvas.width / SC.WORLD.w; // 1200/1500 = 0.8

  var state = null;
  var playerSide = "jac";
  var ai = null;
  var speed = 1;            // 0=ポーズ, 0.5, 1, 2, 4
  var prevSpeed = 1;
  var selected = [];        // 選択中ユニット id
  var effects = [];         // {kind:'volley'|'smoke'|'marker', ... , born: performance.now()}
  var terrainImg = null;
  var running = false;
  var lastTs = 0, accum = 0;
  var lastVolleySnd = 0, lastMeleeSnd = 0, lastChargeSnd = 0;
  var endShown = false;
  var faceMode = false;
  var lastPanel = 0;

  // ---------- 地形の事前描画 ----------
  function buildTerrain() {
    var c = document.createElement("canvas");
    c.width = canvas.width; c.height = canvas.height;
    var g = c.getContext("2d");
    var step = 3;
    for (var py = 0; py < c.height; py += step) {
      for (var px = 0; px < c.width; px += step) {
        var wx = px / SCALE, wy = py / SCALE;
        var t = SC.terrainAt(wx, wy);
        var col;
        if (t === "river") col = "#7fa8c9";
        else if (t === "crag") col = "#8d8577";
        else if (t === "pass") col = "#cdbb8f";
        else if (t === "wood") col = "#7ba05f";
        else {
          var e = SC.elevation(wx, wy);
          var f = Math.min(1, e / 95);
          // 平地 #dbc98f → 丘陵 #b08954 を標高で補間し、勾配で陰影
          var r = Math.round(219 + (176 - 219) * f);
          var gg = Math.round(201 + (137 - 201) * f);
          var b = Math.round(143 + (84 - 143) * f);
          var sl = SC.slopeAt(wx, wy);
          var shade = 1 - Math.min(0.22, sl.mag * 0.55) + Math.min(0.10, e / 950);
          col = "rgb(" + Math.round(r * shade) + "," + Math.round(gg * shade) + "," + Math.round(b * shade) + ")";
        }
        g.fillStyle = col;
        g.fillRect(px, py, step, step);
      }
    }
    // 川の輪郭
    g.strokeStyle = "rgba(70,110,150,0.8)";
    g.lineWidth = 2;
    g.beginPath();
    for (var x = 0; x <= SC.WORLD.w; x += 25) {
      var y = (SC.riverY(x) - 10) * SCALE;
      if (x === 0) g.moveTo(x * SCALE, y); else g.lineTo(x * SCALE, y);
    }
    g.stroke();
    // 林の質感
    SC.WOODS.forEach(function (w) {
      for (var i = 0; i < 46; i++) {
        var a = Math.random() * Math.PI * 2, rr = Math.sqrt(Math.random());
        var cx = (w.x + Math.cos(a) * rr * w.rx * 0.92) * SCALE;
        var cy = (w.y + Math.sin(a) * rr * w.ry * 0.92) * SCALE;
        g.fillStyle = "rgba(52,94,44,0.55)";
        g.beginPath(); g.arc(cx, cy, 5 + Math.random() * 5, 0, Math.PI * 2); g.fill();
      }
    });
    // 隘路の道
    g.strokeStyle = "rgba(240,225,180,0.85)";
    g.lineWidth = 9;
    g.beginPath();
    g.moveTo(0, SC.PASS.cy * SCALE);
    g.quadraticCurveTo(200 * SCALE, (SC.PASS.cy - 6) * SCALE, 420 * SCALE, 668 * SCALE);
    g.lineTo(760 * SCALE, 640 * SCALE);
    g.stroke();
    // 地名
    g.fillStyle = "rgba(58,44,20,0.85)";
    g.font = "bold 15px 'Hiragino Mincho ProN','Yu Mincho',serif";
    g.fillText("クレッグ・エレイックの丘", 560 * SCALE, 210 * SCALE);
    g.fillText("キリークランキーの隘路", 26 * SCALE, (SC.PASS.cy - 95) * SCALE);
    g.fillStyle = "rgba(30,60,100,0.9)";
    g.fillText("ギャリー川", 1150 * SCALE, (SC.riverY(1150) + 34) * SCALE);
    g.fillStyle = "rgba(58,44,20,0.85)";
    g.fillText("アラード館", (SC.OBJECTIVES.urrard.x + 14) * SCALE, (SC.OBJECTIVES.urrard.y + 26) * SCALE);
    g.fillRect(SC.OBJECTIVES.urrard.x * SCALE - 4, SC.OBJECTIVES.urrard.y * SCALE - 4, 8, 8);
    // 目標：隘路出口
    var pe = SC.OBJECTIVES.passExit;
    g.strokeStyle = "rgba(160,40,30,0.65)";
    g.setLineDash([6, 5]);
    g.lineWidth = 2;
    g.beginPath(); g.arc(pe.x * SCALE, pe.y * SCALE, pe.r * SCALE, 0, Math.PI * 2); g.stroke();
    g.setLineDash([]);
    return c;
  }

  // ---------- 描画 ----------
  function drawUnit(u) {
    var w = SIM.widthOf(u), d = 15;
    ctx.save();
    ctx.translate(u.x * SCALE, u.y * SCALE);
    ctx.rotate(u.facing);
    var gone = u.mode === "gone";
    var routing = u.mode === "routing";
    var body = u.side === "jac" ? "#8a5a2a" : "#b03a2e";
    if (routing) body = "#777";
    ctx.fillStyle = body;
    ctx.strokeStyle = u.commander ? "#e8c33a" : (u.side === "jac" ? "#f3e9d2" : "#2e3a67");
    ctx.lineWidth = u.commander ? 2.5 : 1.5;
    var ww = w * SCALE, dd = d * SCALE;
    ctx.beginPath();
    ctx.rect(-dd / 2, -ww / 2, dd, ww);
    ctx.fill(); ctx.stroke();
    // 正面の刻み
    ctx.strokeStyle = "rgba(255,248,234,0.9)";
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(dd / 2, -ww / 4); ctx.lineTo(dd / 2 + 5, 0); ctx.lineTo(dd / 2, ww / 4); ctx.stroke();
    if (u.commander) {
      ctx.fillStyle = "#e8c33a";
      ctx.font = "bold 11px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("★", 0, 4);
    }
    ctx.restore();
    // 残存バー・士気バー
    var bx = u.x * SCALE - ww2(w) / 2, by = u.y * SCALE - w * SCALE / 2 - 13;
    var bw = ww2(w);
    var frac = Math.max(0, u.strength / u.initialStrength);
    ctx.fillStyle = "rgba(0,0,0,0.45)"; ctx.fillRect(bx, by, bw, 4);
    ctx.fillStyle = frac > 0.5 ? "#7ec850" : (frac > 0.25 ? "#e8c33a" : "#d84a35");
    ctx.fillRect(bx, by, bw * frac, 4);
    ctx.fillStyle = "rgba(0,0,0,0.45)"; ctx.fillRect(bx, by + 5, bw, 3);
    ctx.fillStyle = "#5a86c9"; ctx.fillRect(bx, by + 5, bw * Math.max(0, u.morale), 3);
    // 名前
    ctx.font = "10px 'Hiragino Kaku Gothic ProN',sans-serif";
    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(46,37,23,0.92)";
    var label = u.name.replace("（指揮官）", "");
    if (routing) label += "（潰走）";
    ctx.fillText(label, u.x * SCALE, u.y * SCALE + w * SCALE / 2 + 22);
    // 選択リング
    if (selected.indexOf(u.id) >= 0) {
      ctx.strokeStyle = "#ffe066";
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(u.x * SCALE, u.y * SCALE, (w * SCALE) / 2 + 6, 0, Math.PI * 2); ctx.stroke();
    }
    if (gone) return;
  }
  function ww2(w) { return w * SCALE; }

  function render(now) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (terrainImg) ctx.drawImage(terrainImg, 0, 0);
    if (!state) return;
    // エフェクト（斉射の閃光・煙）
    effects = effects.filter(function (e) { return now - e.born < e.life; });
    effects.forEach(function (e) {
      var k = 1 - (now - e.born) / e.life;
      if (e.kind === "volley") {
        ctx.strokeStyle = "rgba(255,240,200," + (0.75 * k) + ")";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(e.x1 * SCALE, e.y1 * SCALE);
        ctx.lineTo(e.x2 * SCALE, e.y2 * SCALE);
        ctx.stroke();
        ctx.fillStyle = "rgba(240,240,235," + (0.5 * k) + ")";
        ctx.beginPath(); ctx.arc(e.x1 * SCALE, e.y1 * SCALE, 7 + (1 - k) * 9, 0, Math.PI * 2); ctx.fill();
      } else if (e.kind === "marker") {
        ctx.strokeStyle = "rgba(255,224,102," + k + ")";
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(e.x * SCALE, e.y * SCALE, 6 + (1 - k) * 8, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(e.x * SCALE, e.y * SCALE - 14);
        ctx.lineTo(e.x * SCALE, e.y * SCALE);
        ctx.stroke();
      }
    });
    state.units.forEach(function (u) { if (u.mode !== "gone") drawUnit(u); });
    // ドラッグ選択枠
    if (dragBox) {
      ctx.strokeStyle = "rgba(255,224,102,0.9)";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(dragBox.x1 * SCALE, dragBox.y1 * SCALE, (dragBox.x2 - dragBox.x1) * SCALE, (dragBox.y2 - dragBox.y1) * SCALE);
    }
  }

  // ---------- ログ・情報 ----------
  var logEl = document.getElementById("log");
  function log(text, cls) {
    var p = document.createElement("p");
    if (cls) p.className = cls;
    p.textContent = text;
    logEl.insertBefore(p, logEl.firstChild);
    while (logEl.children.length > 60) logEl.removeChild(logEl.lastChild);
  }
  function clockText() {
    var mm = SC.START_CLOCK + Math.floor(state.t / 60);
    var hh = Math.floor(mm / 60), mi = mm % 60;
    return (hh < 10 ? "0" : "") + hh + ":" + (mi < 10 ? "0" : "") + mi;
  }
  function updatePanel() {
    document.getElementById("clock-info").textContent = "時刻 " + clockText() + "（日没まで " + Math.max(0, Math.ceil((SC.TIME_LIMIT - state.t) / 60)) + " 分）";
    var fj = Math.round(SIM.effectiveStrength(state, "jac") / state.initStr.jac * 100);
    var fg = Math.round(SIM.effectiveStrength(state, "gov") / state.initStr.gov * 100);
    document.getElementById("jac-info").textContent = "ジャコバイト軍 戦力 " + fj + "%";
    document.getElementById("gov-info").textContent = "政府軍 戦力 " + fg + "%";
    document.getElementById("speed-info").textContent = speed === 0 ? "⏸ ポーズ中" : "速度 ×" + speed;
    var detail = document.getElementById("unit-detail");
    if (selected.length === 0) {
      detail.innerHTML = "自軍ユニットをクリックで選択（ドラッグで範囲選択）。地面をクリック＝移動、敵をクリック＝攻撃。右ドラッグで到着時の向きを指定できます。スペースキーでポーズ。";
    } else if (selected.length === 1) {
      var u = state.units[selected[0]];
      var modeJa = u.mode === "routing" ? "潰走中" : (u.engaged ? "白兵戦中" : (u.speedNow > 0.2 ? "移動中" : "停止"));
      detail.innerHTML = "<strong>" + u.name + "</strong><br>兵力 " + Math.max(0, Math.round(u.strength)) + " / " + u.initialStrength +
        "　士気 " + Math.round(u.morale * 100) + "%<br>状態：" + modeJa +
        (RTSim.TYPE[u.type].range > 0 ? "　残弾（斉射）" + u.ammo + " 回" : "") +
        (u.holdFire ? "<br>射撃待機中" : "");
    } else {
      detail.innerHTML = selected.length + " 個のユニットを選択中。";
    }
  }

  // ---------- イベント処理 ----------
  function drainEvents() {
    var now = performance.now();
    state.events.forEach(function (ev) {
      var u = ev.unit != null ? state.units[ev.unit] : null;
      switch (ev.type) {
        case "volley": {
          var from = state.units[ev.from], to = state.units[ev.to];
          effects.push({ kind: "volley", x1: from.x, y1: from.y, x2: to.x, y2: to.y, born: now, life: 380 });
          if (now - lastVolleySnd > 200) { lastVolleySnd = now; try { Snd.volley(ev.cas > 16); } catch (e) {} }
          break;
        }
        case "charge":
          if (now - lastChargeSnd > 600) { lastChargeSnd = now; try { Snd.charge(); } catch (e) {} }
          break;
        case "rout":
          log("⚠ " + ev.name + " が潰走した！", "bad");
          try { Snd.rout(); } catch (e) {}
          break;
        case "destroyed":
          log("✝ " + ev.name + " は壊滅した。", "bad");
          break;
        case "commanderDown":
          log("★★ " + ev.name + " が倒れた！軍全体が動揺している。", "bad");
          try { Snd.alarm(); } catch (e) {}
          break;
        case "rally":
          log(ev.name + " が再集結した。");
          break;
        case "escaped":
          log(ev.name + " は戦場を離脱した。");
          break;
        case "note":
          log(ev.text);
          break;
      }
    });
    state.events.length = 0;
  }

  // ---------- 入力 ----------
  var dragBox = null, dragStart = null, rightDrag = null;
  function toWorld(ev) {
    var r = canvas.getBoundingClientRect();
    return { x: (ev.clientX - r.left) * (SC.WORLD.w / r.width), y: (ev.clientY - r.top) * (SC.WORLD.h / r.height) };
  }
  function unitAt(p, sideFilter) {
    var best = null, bd = 1e9;
    state.units.forEach(function (u) {
      if (u.mode === "gone") return;
      if (sideFilter && u.side !== sideFilter) return;
      var dx = u.x - p.x, dy = u.y - p.y, d = Math.sqrt(dx * dx + dy * dy);
      if (d < Math.max(30, SIM.widthOf(u) * 0.55) && d < bd) { bd = d; best = u; }
    });
    return best;
  }
  function mySelectedReady() {
    return selected.filter(function (id) {
      var u = state.units[id];
      return u.side === playerSide && u.mode === "ready";
    });
  }
  function issueMarker(p) { effects.push({ kind: "marker", x: p.x, y: p.y, born: performance.now(), life: 900 }); }

  canvas.addEventListener("contextmenu", function (ev) { ev.preventDefault(); });
  canvas.addEventListener("pointerdown", function (ev) {
    if (!state || state.result) return;
    var p = toWorld(ev);
    if (ev.button === 2) {
      rightDrag = { x: p.x, y: p.y };
      return;
    }
    if (ev.button !== 0) return;
    dragStart = p;
    dragBox = null;
  });
  canvas.addEventListener("pointermove", function (ev) {
    if (!state) return;
    var p = toWorld(ev);
    if (dragStart) {
      var dx = Math.abs(p.x - dragStart.x), dy = Math.abs(p.y - dragStart.y);
      if (dx > 8 || dy > 8) dragBox = { x1: dragStart.x, y1: dragStart.y, x2: p.x, y2: p.y };
    }
  });
  canvas.addEventListener("pointerup", function (ev) {
    if (!state || state.result) return;
    var p = toWorld(ev);
    // 右ボタン：移動／攻撃命令（ドラッグで向き指定）
    if (ev.button === 2 && rightDrag) {
      var ids = mySelectedReady();
      var enemy = unitAt(p, playerSide === "jac" ? "gov" : "jac");
      if (ids.length > 0) {
        if (enemy) {
          SIM.orderAttack(state, ids, enemy.id);
          log("攻撃命令：" + enemy.name + " へ。");
        } else {
          var ddx = p.x - rightDrag.x, ddy = p.y - rightDrag.y;
          var dl = Math.sqrt(ddx * ddx + ddy * ddy);
          var facing = dl > 28 ? Math.atan2(ddy, ddx) : null;
          SIM.orderMove(state, ids, p.x, p.y, facing, ev.shiftKey);
          issueMarker(p);
        }
        try { Snd.move(); } catch (e) {}
      }
      rightDrag = null;
      return;
    }
    if (ev.button !== 0) return;
    // ドラッグ範囲選択
    if (dragBox) {
      var x1 = Math.min(dragBox.x1, dragBox.x2), x2 = Math.max(dragBox.x1, dragBox.x2);
      var y1 = Math.min(dragBox.y1, dragBox.y2), y2 = Math.max(dragBox.y1, dragBox.y2);
      selected = state.units.filter(function (u) {
        return u.side === playerSide && u.mode !== "gone" && u.x >= x1 && u.x <= x2 && u.y >= y1 && u.y <= y2;
      }).map(function (u) { return u.id; });
      dragBox = null; dragStart = null;
      try { Snd.tap(); } catch (e) {}
      return;
    }
    dragStart = null;
    // 向き指定モード
    if (faceMode) {
      var ids2 = mySelectedReady();
      ids2.forEach(function (id) {
        var u = state.units[id];
        SIM.orderMove(state, [id], u.x, u.y, Math.atan2(p.y - u.y, p.x - u.x), false);
      });
      faceMode = false;
      document.getElementById("btn-face").classList.remove("armed");
      return;
    }
    // クリック
    var own = unitAt(p, playerSide);
    if (own) {
      if (ev.shiftKey) {
        var ix = selected.indexOf(own.id);
        if (ix >= 0) selected.splice(ix, 1); else selected.push(own.id);
      } else {
        selected = [own.id];
      }
      try { Snd.tap(); } catch (e) {}
      return;
    }
    var enemy2 = unitAt(p, playerSide === "jac" ? "gov" : "jac");
    var ids3 = mySelectedReady();
    if (enemy2 && ids3.length > 0) {
      SIM.orderAttack(state, ids3, enemy2.id);
      log("攻撃命令：" + enemy2.name + " へ。");
      try { Snd.move(); } catch (e) {}
      return;
    }
    if (ids3.length > 0) {
      // 地面クリック＝移動（タッチ操作でも遊べるように）
      SIM.orderMove(state, ids3, p.x, p.y, null, ev.shiftKey);
      issueMarker(p);
      try { Snd.move(); } catch (e) {}
    }
  });

  // ---------- ボタン・キー ----------
  function setSpeed(s) {
    speed = s;
    document.querySelectorAll(".spd").forEach(function (b) {
      b.classList.toggle("active", parseFloat(b.dataset.speed) === s);
    });
  }
  document.querySelectorAll(".spd").forEach(function (b) {
    b.addEventListener("click", function () { setSpeed(parseFloat(b.dataset.speed)); try { Snd.tap(); } catch (e) {} });
  });
  function togglePause() {
    if (speed === 0) setSpeed(prevSpeed || 1);
    else { prevSpeed = speed; setSpeed(0); }
  }
  document.getElementById("btn-charge").addEventListener("click", function () {
    var ids = mySelectedReady();
    if (ids.length) { SIM.orderCharge(state, ids, null); log("突撃命令！"); }
  });
  document.getElementById("btn-hold").addEventListener("click", function () {
    SIM.orderHold(state, mySelectedReady());
  });
  document.getElementById("btn-fallback").addEventListener("click", function () {
    SIM.orderFallback(state, mySelectedReady());
    log("後退命令。");
  });
  document.getElementById("btn-fire").addEventListener("click", function () {
    var ids = mySelectedReady();
    if (!ids.length) return;
    var cur = state.units[ids[0]].holdFire;
    SIM.setHoldFire(state, ids, !cur);
    log(!cur ? "射撃待て。" : "射撃開始。");
  });
  document.getElementById("btn-face").addEventListener("click", function () {
    faceMode = !faceMode;
    this.classList.toggle("armed", faceMode);
  });
  document.getElementById("btn-clear").addEventListener("click", function () { selected = []; });
  document.addEventListener("keydown", function (ev) {
    if (!running) return;
    if (ev.code === "Space") { ev.preventDefault(); togglePause(); }
    else if (ev.key === "1") setSpeed(0.5);
    else if (ev.key === "2") setSpeed(1);
    else if (ev.key === "3") setSpeed(2);
    else if (ev.key === "4") setSpeed(4);
    else if (ev.key === "Escape") selected = [];
    else if (ev.key === "c" || ev.key === "C") document.getElementById("btn-charge").click();
    else if (ev.key === "h" || ev.key === "H") document.getElementById("btn-hold").click();
  });

  // ---------- メインループ ----------
  function frame(ts) {
    if (!running) return;
    requestAnimationFrame(frame);
    if (!lastTs) lastTs = ts;
    var elapsed = Math.min(0.1, (ts - lastTs) / 1000);
    lastTs = ts;
    if (state && !state.result && speed > 0) {
      accum += elapsed * speed;
      var steps = Math.floor(accum / SIM.DT);
      accum -= steps * SIM.DT;
      var advanced = 0;
      for (var i = 0; i < steps; i++) {
        SIM.step(state);
        advanced += SIM.DT;
        if (state.result) break;
      }
      if (advanced > 0 && ai) ai.update(state, advanced);
      drainEvents();
      // 白兵戦の音（継続的に）
      var anyMelee = state.units.some(function (u) { return u.engaged; });
      if (anyMelee && ts - lastMeleeSnd > 900) { lastMeleeSnd = ts; try { Snd.melee(); } catch (e) {} }
    }
    render(ts);
    if (ts - lastPanel > 250) { lastPanel = ts; updatePanel(); }
    if (state && state.result && !endShown) {
      endShown = true;
      showEnd();
    }
  }

  function showEnd() {
    var r = state.result;
    var mine = r.winner === playerSide;
    document.getElementById("end-title").textContent = r.title;
    var extra = "";
    if (playerSide === "jac" && r.winner === "jac" && !state.commanderAlive.jac) {
      extra = "ただしダンディーは戦死した。この勝利の代償は、ジャコバイトの戦いそのものの命運を断つほど大きかった。";
    }
    document.getElementById("end-text").textContent =
      r.reason + "（経過 " + Math.floor(state.t / 60) + " 分）。" + extra +
      (r.winner === "draw" ? "" : (mine ? " あなたの勝利です。" : " あなたの敗北です。"));
    document.getElementById("end-overlay").classList.remove("hidden");
    try { if (r.winner === "draw") Snd.phase(); else if (mine) Snd.win(); else Snd.lose(); } catch (e) {}
  }

  // ---------- 開始 ----------
  document.getElementById("start-game").addEventListener("click", function () {
    var sideEl = document.querySelector("input[name='side']:checked");
    playerSide = sideEl ? sideEl.value : "jac";
    var chk = document.getElementById("sound-check");
    state = SIM.createGame(SC, (Math.random() * 1e9) | 0);
    ai = RTAI.create(playerSide === "jac" ? "gov" : "jac");
    selected = []; effects = []; endShown = false; accum = 0; lastTs = 0;
    logEl.innerHTML = "";
    document.getElementById("start-overlay").style.display = "none";
    try {
      if (chk) Snd.setOn(chk.checked);
      Snd.unlock(); Snd.phase();
    } catch (e) {}
    log(playerSide === "jac"
      ? "1689年7月27日夕刻。ダンディー率いるハイランダー軍が丘の上に布陣し、隘路を抜けてきた政府軍を見下ろしている。"
      : "1689年7月27日夕刻。マッケイの政府軍は隘路を抜け、ギャリー川沿いの平地に戦列を敷いた。丘の上にはハイランダーたちがいる。");
    running = true;
    requestAnimationFrame(frame);
  });
  document.getElementById("again").addEventListener("click", function () {
    document.getElementById("end-overlay").classList.add("hidden");
    document.getElementById("start-overlay").style.display = "flex";
    running = false;
  });
  document.getElementById("restart").addEventListener("click", function () {
    document.getElementById("end-overlay").classList.add("hidden");
    document.getElementById("start-overlay").style.display = "flex";
    running = false;
  });
  var sndBtn = document.getElementById("sound-toggle");
  function refreshSndBtn() {
    var on = true;
    try { on = Snd.isOn(); } catch (e) {}
    sndBtn.textContent = on ? "🔊 音オン" : "🔇 音オフ";
  }
  sndBtn.addEventListener("click", function () {
    try { Snd.unlock(); Snd.toggle(); } catch (e) {}
    refreshSndBtn();
  });
  refreshSndBtn();

  terrainImg = buildTerrain();
  render(0);
})();
