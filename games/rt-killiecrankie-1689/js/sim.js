// キリークランキー 1689 — リアルタイム戦術シミュレーション本体
// DOM に依存しない純粋ロジック。ブラウザ（game.js）と Node（自動対戦検証）の双方から使う。
// 固定タイムステップ DT=0.05 秒で進める。乱数はシード付き（再現可能）。
(function () {
  "use strict";

  var DT = 0.05;
  var AURA_R = 185;          // 指揮官の鼓舞範囲（m）
  var ROUT_THRESHOLD = 0.21; // 潰走する士気
  var BREAK_FRACTION = 0.62; // 軍の崩壊とみなす損失割合（潰走＋壊滅の兵力比）

  var TYPE = {
    highlander: { fire: 0.72, reload: 26, range: 115, melee: 1.42, march: 1.6, run: 3.6, moraleMax: 0.82, ammo: 5,  turn: 1.5 },
    regular:    { fire: 1.00, reload: 19, range: 135, melee: 1.00, march: 1.4, run: 2.9, moraleMax: 0.73, ammo: 12, turn: 1.1 },
    irish:      { fire: 0.95, reload: 21, range: 130, melee: 1.05, march: 1.45, run: 3.0, moraleMax: 0.72, ammo: 10, turn: 1.2 },
    horse:      { fire: 0,    reload: 0,  range: 0,   melee: 1.15, march: 3.2, run: 6.4, moraleMax: 0.70, ammo: 0,  turn: 1.8 },
    commander:  { fire: 0,    reload: 0,  range: 0,   melee: 0.90, march: 3.0, run: 6.0, moraleMax: 0.90, ammo: 0,  turn: 2.0 }
  };

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function angNorm(a) {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  }
  function angDiff(a, b) { return Math.abs(angNorm(a - b)); }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  function createGame(scenario, seed) {
    var rng = mulberry32(seed || 1);
    var units = scenario.UNITS.map(function (def, i) {
      var tp = TYPE[def.type];
      var moraleMax = tp.moraleMax;
      if (def.name.indexOf("ケンミュア") >= 0) moraleMax = 0.63;   // 新兵中心
      if (def.name.indexOf("フュージリア") >= 0) moraleMax = 0.70;
      if (def.name.indexOf("キャメロン") >= 0) moraleMax = 0.86;
      return {
        id: i, side: def.side, name: def.name, type: def.type,
        commander: !!def.commander,
        x: def.x, y: def.y, facing: def.facing,
        strength: def.strength, initialStrength: def.strength,
        morale: moraleMax, moraleMax: moraleMax,
        mode: "ready",            // ready | routing | gone
        destroyed: false, escaped: false,
        order: null,              // {kind:'move'|'attack'|'charge', x,y, targetId, facing, run}
        holdFire: false,
        reloadT: 1 + rng() * 3,   // 初弾はすぐ撃てるよう短め
        ammo: tp.ammo, volleys: 0, firstVolley: true,
        hasCharged: false, momentum: 0, momentumT: 0,
        engaged: false, meleeT: 0, bayonetSet: false,
        speedNow: 0, targetId: null
      };
    });
    var initStr = { jac: 0, gov: 0 };
    units.forEach(function (u) { initStr[u.side] += u.initialStrength; });
    return {
      scenario: scenario, rng: rng, t: 0, dt: DT,
      units: units, events: [],
      result: null, initStr: initStr,
      commanderAlive: { jac: true, gov: true },
      stats: { volleys: 0, routs: 0, rallies: 0 }
    };
  }

  function unitById(state, id) { return state.units[id]; }
  function widthOf(u) { return clamp(24 + u.strength * 0.085, 26, 66); }
  function radiusOf(u) { return widthOf(u) * 0.34; }
  function dist(a, b) { var dx = a.x - b.x, dy = a.y - b.y; return Math.sqrt(dx * dx + dy * dy); }

  function commanderOf(state, side) {
    for (var i = 0; i < state.units.length; i++) {
      var u = state.units[i];
      if (u.side === side && u.commander && u.mode !== "gone") return u;
    }
    return null;
  }
  function inAura(state, u) {
    var c = commanderOf(state, u.side);
    return !!(c && c !== u && dist(c, u) <= AURA_R);
  }
  function effectiveStrength(state, side) {
    var s = 0;
    state.units.forEach(function (u) {
      if (u.side === side && u.mode === "ready") s += u.strength;
    });
    return s;
  }
  function lostFraction(state, side) {
    return 1 - effectiveStrength(state, side) / state.initStr[side];
  }

  // ---------- 命令 ----------
  function setOrder(state, u, order) {
    if (u.mode !== "ready") return;
    u.order = order;
    if (order.kind === "charge") {
      state.events.push({ t: state.t, type: "charge", unit: u.id, side: u.side });
    }
  }
  function orderMove(state, ids, x, y, facing, run) {
    ids.forEach(function (id) {
      setOrder(state, unitById(state, id), { kind: "move", x: x, y: y, facing: (facing == null ? null : facing), run: !!run });
    });
  }
  function orderAttack(state, ids, targetId) {
    ids.forEach(function (id) {
      setOrder(state, unitById(state, id), { kind: "attack", targetId: targetId });
    });
  }
  function orderCharge(state, ids, targetId) {
    ids.forEach(function (id) {
      var u = unitById(state, id);
      if (targetId == null) {
        var e = nearestEnemy(state, u, 9999);
        if (!e) return;
        targetId = e.id;
      }
      setOrder(state, u, { kind: "charge", targetId: targetId });
    });
  }
  function orderHold(state, ids) {
    ids.forEach(function (id) { var u = unitById(state, id); if (u.mode === "ready") u.order = null; });
  }
  function setHoldFire(state, ids, v) {
    ids.forEach(function (id) { unitById(state, id).holdFire = !!v; });
  }
  // 後退：自軍退却方向へ 110m 下がり、敵を向く
  function orderFallback(state, ids) {
    ids.forEach(function (id) {
      var u = unitById(state, id);
      if (u.mode !== "ready") return;
      var rp = state.scenario.retreatPoint(u.side, u.x);
      var dx = rp.x - u.x, dy = rp.y - u.y;
      var d = Math.sqrt(dx * dx + dy * dy) || 1;
      var tx = u.x + dx / d * 110, ty = u.y + dy / d * 110;
      var e = nearestEnemy(state, u, 9999);
      var facing = e ? Math.atan2(e.y - u.y, e.x - u.x) : u.facing;
      setOrder(state, u, { kind: "move", x: tx, y: ty, facing: facing, run: false });
    });
  }

  function nearestEnemy(state, u, maxD) {
    var best = null, bd = maxD;
    state.units.forEach(function (v) {
      if (v.side === u.side || v.mode === "gone") return;
      var d = dist(u, v);
      if (d < bd) { bd = d; best = v; }
    });
    return best;
  }
  // 射撃目標：潰走中でない敵を優先。白兵戦中の敵は撃たない（味方を巻き込むため）
  function fireTarget(state, u, range) {
    var best = null, bd = range;
    state.units.forEach(function (v) {
      if (v.side === u.side || v.mode === "gone") return;
      if (v.engaged) return;
      var d = dist(u, v);
      var lim = v.mode === "routing" ? range * 0.8 : range;
      if (d > lim) return;
      var dir = Math.atan2(v.y - u.y, v.x - u.x);
      if (angDiff(dir, u.facing) > 1.15) return;
      var score = d + (v.mode === "routing" ? 400 : 0);
      if (score < bd + (best && best.mode === "routing" ? 400 : 0)) { bd = d; best = v; }
    });
    return best;
  }

  // ---------- ダメージと士気 ----------
  function applyDamage(state, u, amount, cause, source) {
    if (u.mode === "gone" || amount <= 0) return;
    var before = Math.max(20, u.strength);
    u.strength -= amount;
    var frac = amount / before;
    var k = cause === "fire" ? 1.02 : 0.78;
    if (u.type === "highlander" && cause === "melee") k *= 0.8; // ハイランダーは乱戦で崩れにくい
    var shock = frac * k;
    if (inAura(state, u)) shock *= 0.85;
    u.morale -= shock;
    if (u.strength <= 0) {
      u.strength = 0;
      u.mode = "gone"; u.destroyed = true; u.order = null;
      state.events.push({ t: state.t, type: "destroyed", unit: u.id, side: u.side, name: u.name });
      if (u.commander) {
        state.commanderAlive[u.side] = false;
        state.events.push({ t: state.t, type: "commanderDown", side: u.side, name: u.name });
        state.units.forEach(function (v) {
          if (v.side === u.side && v.mode === "ready") v.morale -= 0.13;
        });
      }
    }
  }

  function startRout(state, u) {
    u.mode = "routing"; u.order = null; u.momentum = 0;
    state.stats.routs++;
    state.events.push({ t: state.t, type: "rout", unit: u.id, side: u.side, name: u.name });
  }

  // ---------- 移動 ----------
  function moveUnit(state, u, dt) {
    var sc = state.scenario;
    var tp = TYPE[u.type];
    var tx = null, ty = null, run = false, wantFacing = null, isCharge = false;
    if (u.mode === "routing") {
      var rp = sc.retreatPoint(u.side, u.x);
      tx = rp.x; ty = rp.y; run = true;
      if (Math.sqrt((u.x - tx) * (u.x - tx) + (u.y - ty) * (u.y - ty)) < 30) {
        u.mode = "gone"; u.escaped = true;
        state.events.push({ t: state.t, type: "escaped", unit: u.id, side: u.side, name: u.name });
        return;
      }
    } else if (u.order) {
      var o = u.order;
      if (o.kind === "move") { tx = o.x; ty = o.y; run = o.run; wantFacing = o.facing; }
      else if (o.kind === "attack" || o.kind === "charge") {
        var tgt = unitById(state, o.targetId);
        if (!tgt || tgt.mode === "gone") { u.order = null; }
        else {
          tx = tgt.x; ty = tgt.y; isCharge = o.kind === "charge";
          run = isCharge;
          var d = dist(u, tgt);
          if (o.kind === "attack" && !isCharge) {
            // 射程の 92% まで近づいたら止まって撃つ（突撃命令でない限り）
            if (tp.range > 0 && d <= tp.range * 0.92) { tx = null; }
          }
        }
      }
    }
    u.speedNow = 0;
    if (tx === null) {
      // 静止中：命令の向きがあればそちらを向く
      if (u.order && u.order.kind === "move" && u.order.facing != null) {
        turnToward(u, u.order.facing, dt);
        if (angDiff(u.facing, u.order.facing) < 0.03) u.order = null;
      }
      return;
    }
    var dx = tx - u.x, dy = ty - u.y;
    var d = Math.sqrt(dx * dx + dy * dy);
    if (d < 5 && u.mode !== "routing") {
      if (wantFacing != null) { turnToward(u, wantFacing, dt); if (angDiff(u.facing, wantFacing) < 0.03) u.order = null; }
      else u.order = null;
      return;
    }
    var moveAng = Math.atan2(dy, dx);
    turnToward(u, moveAng, dt);
    var facingGap = angDiff(u.facing, moveAng);
    var speed = (run ? tp.run : tp.march);
    if (facingGap > 1.2) speed *= 0.35; else if (facingGap > 0.5) speed *= 0.7;
    // 地形・勾配
    var terr = sc.terrainAt(u.x, u.y);
    if (terr === "wood") speed *= 0.65;
    var sl = sc.slopeAt(u.x, u.y);
    var ux = Math.cos(u.facing), uy = Math.sin(u.facing);
    var dhPerM = sl.gx * ux + sl.gy * uy; // 進行方向の標高変化率（正=登り）
    speed *= clamp(1 - dhPerM * 2.2, 0.5, 1.3);
    var stepLen = speed * dt;
    if (stepLen > d) stepLen = d;
    var nx = u.x + ux * stepLen, ny = u.y + uy * stepLen;
    if (!sc.passable(nx, ny)) {
      if (sc.passable(nx, u.y)) ny = u.y;
      else if (sc.passable(u.x, ny)) nx = u.x;
      else { u.speedNow = 0; return; }
    }
    u.x = nx; u.y = ny;
    u.speedNow = speed;
    if (isCharge) u.chargingNow = true; else u.chargingNow = false;
  }
  function turnToward(u, targetAng, dt) {
    var tp = TYPE[u.type];
    var diff = angNorm(targetAng - u.facing);
    var maxTurn = tp.turn * dt;
    if (Math.abs(diff) <= maxTurn) u.facing = targetAng;
    else u.facing += Math.sign(diff) * maxTurn;
  }

  // ---------- 射撃 ----------
  function doFire(state, u, dt) {
    var tp = TYPE[u.type];
    if (tp.fire <= 0 || u.mode !== "ready" || u.engaged) return;
    if (u.holdFire || u.ammo <= 0) return;
    if (u.speedNow > 0.3) return;
    u.reloadT -= dt;
    if (u.reloadT > 0) return;
    var tgt = fireTarget(state, u, tp.range);
    if (!tgt) { u.reloadT = 0.25; return; }
    var d = dist(u, tgt);
    var hit = 0.055 + (0.016 - 0.055) * clamp((d - 40) / Math.max(1, tp.range - 40), 0, 1);
    var factor = tp.fire;
    if (u.hasCharged) factor *= 0.3; // 突撃時に銃を投げ捨てた
    var sc = state.scenario;
    if (sc.terrainAt(tgt.x, tgt.y) === "wood") factor *= 0.6;
    if (sc.terrainAt(u.x, u.y) === "wood") factor *= 0.8;
    if (tgt.speedNow > 2) factor *= 0.95; // 駆け寄る密集隊形はむしろ当たりやすい
    var cas = u.strength * hit * factor;
    state.stats.volleys++;
    u.volleys++;
    u.ammo--;
    u.reloadT = tp.reload * (0.9 + state.rng() * 0.2);
    state.events.push({ t: state.t, type: "volley", from: u.id, to: tgt.id, cas: cas, first: u.firstVolley });
    if (u.firstVolley) {
      // 初弾斉射は衝撃が大きい
      tgt.morale -= 0.03;
      u.firstVolley = false;
    }
    applyDamage(state, tgt, cas, "fire", u);
  }

  // ---------- 白兵戦 ----------
  function meleePair(state, a, b, dt) {
    var sc = state.scenario;
    // 勢い（突撃の初接触）
    [ [a, b], [b, a] ].forEach(function (pair) {
      var att = pair[0], def = pair[1];
      if (att.chargingNow || att.momentumT > 0) {
        if (!att.contactMade) {
          var dh = sc.elevation(att.x, att.y) - sc.elevation(def.x, def.y);
          var mom = clamp(0.5 + att.speedNow / 7 + Math.max(0, dh) / 55, 0.4, 1.7);
          att.momentum = mom; att.momentumT = 6; att.contactMade = true;
          if (att.type === "highlander" && !att.hasCharged) att.hasCharged = true;
          def.morale -= 0.09 * mom + clamp(dh / 70, 0, 0.11);
          state.events.push({ t: state.t, type: "shock", from: att.id, to: def.id, momentum: mom });
        }
      }
    });
    [ [a, b], [b, a] ].forEach(function (pair) {
      var att = pair[0], def = pair[1];
      var tpA = TYPE[att.type];
      var f = tpA.melee;
      // 背後・側面
      var dirToAtt = Math.atan2(att.y - def.y, att.x - def.x);
      var back = angDiff(dirToAtt, def.facing);
      if (back > 2.4) { f *= 1.0; def.morale -= 0.05 * dt; }
      else if (back > 1.7) { f *= 1.0; def.morale -= 0.02 * dt; }
      var defFactor = back > 2.4 ? 0.45 : (back > 1.7 ? 0.62 : 1.0);
      // 政府軍歩兵の銃剣問題：初回の白兵戦の序盤は装着が間に合わない
      var attFactor = 1;
      if (att.type === "regular" && !att.bayonetSet) attFactor = 0.75;
      var momFactor = att.momentumT > 0 ? 1.55 : 1.0;
      var cas = att.strength * 0.0058 * f * attFactor * momFactor * dt / defFactor;
      applyDamage(state, def, cas, "melee", att);
    });
    a.meleeT += dt; b.meleeT += dt;
    if (a.type === "regular" && a.meleeT > 5) a.bayonetSet = true;
    if (b.type === "regular" && b.meleeT > 5) b.bayonetSet = true;
  }

  // ---------- 1ステップ ----------
  function step(state) {
    if (state.result) return;
    var dt = state.dt;
    state.t += dt;
    var units = state.units;
    var i, j, u, v;

    // 移動
    for (i = 0; i < units.length; i++) {
      u = units[i];
      if (u.mode === "gone") continue;
      if (u.engaged && u.mode === "ready" && !(u.order && u.order.kind === "charge")) {
        u.speedNow = 0; // 白兵戦中は前進しない
      } else {
        moveUnit(state, u, dt);
      }
      if (u.momentumT > 0) { u.momentumT -= dt; if (u.momentumT <= 0) u.momentum = 0; }
      if (!u.chargingNow) u.contactMade = false;
    }
    // 分離（味方同士の重なり解消）と接触判定
    for (i = 0; i < units.length; i++) {
      u = units[i];
      if (u.mode === "gone") continue;
      u.engaged = false;
    }
    for (i = 0; i < units.length; i++) {
      u = units[i];
      if (u.mode === "gone") continue;
      for (j = i + 1; j < units.length; j++) {
        v = units[j];
        if (v.mode === "gone") continue;
        var dx = v.x - u.x, dy = v.y - u.y;
        var d = Math.sqrt(dx * dx + dy * dy) || 0.01;
        var minD = (radiusOf(u) + radiusOf(v)) * 0.92;
        if (u.side === v.side) {
          if (d < minD && u.mode !== "routing" && v.mode !== "routing") {
            var push = (minD - d) / 2;
            var px = dx / d * push, py = dy / d * push;
            if (state.scenario.passable(u.x - px, u.y - py)) { u.x -= px; u.y -= py; }
            if (state.scenario.passable(v.x + px, v.y + py)) { v.x += px; v.y += py; }
          }
        } else {
          var contactD = radiusOf(u) + radiusOf(v) + 5;
          if (d < contactD) {
            if (u.mode === "ready" && v.mode === "ready") {
              u.engaged = true; v.engaged = true;
              meleePair(state, u, v, dt);
            }
            // 重なり過ぎは押し戻す
            if (d < minD) {
              var push2 = (minD - d) / 2;
              var qx = dx / d * push2, qy = dy / d * push2;
              if (state.scenario.passable(u.x - qx, u.y - qy)) { u.x -= qx; u.y -= qy; }
              if (state.scenario.passable(v.x + qx, v.y + qy)) { v.x += qx; v.y += qy; }
            }
          }
        }
      }
    }
    // 射撃
    for (i = 0; i < units.length; i++) {
      u = units[i];
      if (u.mode !== "gone") doFire(state, u, dt);
    }
    // 士気の回復・崩壊・再集結
    for (i = 0; i < units.length; i++) {
      u = units[i];
      if (u.mode === "gone") continue;
      var enemy = nearestEnemy(state, u, 160);
      if (u.mode === "ready") {
        if (!enemy && !u.engaged) {
          var rec = 0.006 + (inAura(state, u) ? 0.010 : 0);
          u.morale = Math.min(u.moraleMax, u.morale + rec * dt);
        }
        // 近くで味方が潰走すると動揺
        var routNear = 0;
        units.forEach(function (w) {
          if (w.side === u.side && w.mode === "routing" && dist(u, w) < 140) routNear++;
        });
        if (routNear > 0) u.morale -= Math.min(3, routNear) * 0.010 * dt;
        var th = inAura(state, u) ? ROUT_THRESHOLD - 0.05 : ROUT_THRESHOLD;
        if (u.morale <= th) startRout(state, u);
        else if (u.morale < 0.32 && state.rng() < (0.32 - u.morale) * 0.35 * dt) startRout(state, u);
      } else if (u.mode === "routing") {
        var e2 = nearestEnemy(state, u, 140);
        if (!e2) {
          var p = (0.022 + (inAura(state, u) && state.commanderAlive[u.side] ? 0.035 : 0)) * dt;
          if (state.rng() < p) {
            u.mode = "ready"; u.morale = 0.42; u.order = null;
            state.stats.rallies++;
            state.events.push({ t: state.t, type: "rally", unit: u.id, side: u.side, name: u.name });
          }
        }
      }
    }
    // 勝敗判定
    judge(state);
  }

  function judge(state) {
    if (state.result) return;
    var lj = lostFraction(state, "jac"), lg = lostFraction(state, "gov");
    if (lj >= BREAK_FRACTION && lg >= BREAK_FRACTION) {
      state.result = { winner: "draw", title: "両軍崩壊", reason: "両軍とも戦闘継続能力を失った" };
    } else if (lg >= BREAK_FRACTION) {
      state.result = { winner: "jac", title: "ジャコバイト軍の勝利", reason: "政府軍が崩壊した" };
    } else if (lj >= BREAK_FRACTION) {
      state.result = { winner: "gov", title: "政府軍の勝利", reason: "ジャコバイト軍が崩壊した" };
    } else if (state.t >= state.scenario.TIME_LIMIT) {
      var sc = state.scenario;
      var pe = sc.OBJECTIVES.passExit;
      var govAtPass = false, jacNearPass = false;
      state.units.forEach(function (u) {
        if (u.mode !== "ready") return;
        var d = Math.sqrt((u.x - pe.x) * (u.x - pe.x) + (u.y - pe.y) * (u.y - pe.y));
        if (u.side === "gov" && d <= pe.r) govAtPass = true;
        if (u.side === "jac" && d <= pe.r + 60) jacNearPass = true;
      });
      var govHold = govAtPass || !jacNearPass;
      var fj = effectiveStrength(state, "jac") / state.initStr.jac;
      var fg = effectiveStrength(state, "gov") / state.initStr.gov;
      if (govHold && fg >= fj - 0.05) {
        state.result = { winner: "gov", title: "政府軍の勝利", reason: "日没まで隘路と平地を保持した" };
      } else if (fj > fg + 0.08) {
        state.result = { winner: "jac", title: "ジャコバイト軍の小勝利", reason: "日没時点で戦力を優位に保った（ただし隘路は奪えなかった）" };
      } else {
        state.result = { winner: "draw", title: "引き分け", reason: "日没までに決着がつかなかった" };
      }
      state.events.push({ t: state.t, type: "timeup" });
    }
    if (state.result) {
      state.events.push({ t: state.t, type: "victory", winner: state.result.winner, title: state.result.title, reason: state.result.reason });
    }
  }

  globalThis.RTSim = {
    DT: DT,
    TYPE: TYPE,
    createGame: createGame,
    step: step,
    orderMove: orderMove,
    orderAttack: orderAttack,
    orderCharge: orderCharge,
    orderHold: orderHold,
    orderFallback: orderFallback,
    setHoldFire: setHoldFire,
    unitById: unitById,
    widthOf: widthOf,
    radiusOf: radiusOf,
    effectiveStrength: effectiveStrength,
    lostFraction: lostFraction,
    commanderAlive: function (state, side) { return state.commanderAlive[side]; },
    nearestEnemy: nearestEnemy
  };
})();
