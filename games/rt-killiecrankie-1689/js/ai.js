// キリークランキー 1689 — AI 指揮官
// プレイヤーが選ばなかった軍を、シミュレーションと同じ時間軸で指揮する。
// ブラウザ（game.js）と Node（自動対戦検証）の双方から使う。
(function () {
  "use strict";

  function myUnits(state, side) {
    return state.units.filter(function (u) { return u.side === side && u.mode !== "gone"; });
  }
  function readyUnits(state, side) {
    return state.units.filter(function (u) { return u.side === side && u.mode === "ready"; });
  }
  function nearestEnemyOf(state, u) {
    var best = null, bd = 1e9;
    state.units.forEach(function (v) {
      if (v.side === u.side || v.mode === "gone") return;
      var dx = v.x - u.x, dy = v.y - u.y, d = Math.sqrt(dx * dx + dy * dy);
      if (d < bd) { bd = d; best = v; }
    });
    return { unit: best, dist: bd };
  }
  function centroid(units) {
    var x = 0, y = 0;
    units.forEach(function (u) { x += u.x; y += u.y; });
    return { x: x / units.length, y: y / units.length };
  }

  // ---------- ジャコバイト AI ----------
  // 史実の流れ：丘で待ち → 前進 → 近距離で一斉射撃 → 全軍突撃。
  function createJacobiteAI() {
    var phase = "wait";       // wait | advance | volley | charge | broken
    var phaseT = 0, think = 0, announced = {};
    function note(state, key, text) {
      if (announced[key]) return;
      announced[key] = true;
      state.events.push({ t: state.t, type: "note", side: "jac", text: text });
    }
    return {
      side: "jac",
      update: function (state, dt) {
        think -= dt;
        phaseT += dt;
        if (think > 0) return;
        think = 1.5;
        var mine = readyUnits(state, "jac");
        if (mine.length === 0) return;
        var c = centroid(mine);
        var govC = centroid(readyUnits(state, "gov"));
        var gap = Math.abs(govC.y - c.y);

        if (phase === "wait") {
          note(state, "wait", "ジャコバイト軍は丘の上で日差しが傾くのを待っている。");
          // 政府軍が近づくか、一定時間が過ぎたら前進
          var nearest = 1e9;
          mine.forEach(function (u) { var n = nearestEnemyOf(state, u); if (n.dist < nearest) nearest = n.dist; });
          if (state.t > 40 || nearest < 300) {
            phase = "advance"; phaseT = 0;
            note(state, "adv", "ダンディーの合図でハイランダーたちが丘を下り始めた。");
            mine.forEach(function (u) {
              if (u.commander) return;
              RTSim.orderMove(state, [u.id], u.x, 528, Math.PI / 2, false);
              RTSim.setHoldFire(state, [u.id], true); // 撃たずに近づく
            });
            var dundee = mine.filter(function (u) { return u.commander; })[0];
            if (dundee) RTSim.orderMove(state, [dundee.id], c.x, 430, Math.PI / 2, false);
          }
        } else if (phase === "advance") {
          var ready2 = 0;
          mine.forEach(function (u) {
            var n = nearestEnemyOf(state, u);
            if (n.dist <= 150) ready2++;
          });
          if (ready2 >= Math.ceil(mine.length * 0.55) || phaseT > 150) {
            phase = "volley"; phaseT = 0;
            note(state, "vol", "ハイランダーたちが足を止め、一斉射撃の構えに入った。");
            mine.forEach(function (u) {
              if (u.commander) return;
              RTSim.orderHold(state, [u.id]);
              RTSim.setHoldFire(state, [u.id], false);
            });
          }
        } else if (phase === "volley") {
          // 大半が1〜2斉射したら、または近づかれ過ぎたら突撃
          var fired = 0, total = 0;
          mine.forEach(function (u) {
            if (u.type === "highlander" || u.type === "irish") { total++; if (u.volleys >= 1) fired++; }
          });
          var nearest2 = 1e9;
          mine.forEach(function (u) { var n = nearestEnemyOf(state, u); if (n.dist < nearest2) nearest2 = n.dist; });
          if ((total > 0 && fired >= total * 0.6) || phaseT > 35 || nearest2 < 45) {
            phase = "charge"; phaseT = 0;
            note(state, "chg", "銃を投げ捨て、剣を抜いて全軍突撃！");
            mine.forEach(function (u) {
              if (u.commander) {
                RTSim.orderMove(state, [u.id], c.x, c.y + 90, Math.PI / 2, true);
                return;
              }
              if (u.type === "irish") {
                // アイリッシュ連隊は射撃を続け、崩れた敵にだけ突く
                RTSim.setHoldFire(state, [u.id], false);
                return;
              }
              var n = nearestEnemyOf(state, u);
              if (n.unit) RTSim.orderCharge(state, [u.id], n.unit.id);
            });
          }
        } else if (phase === "charge") {
          // 突撃のフォロー：命令なしで止まっている部隊は最寄りの敵へ
          mine.forEach(function (u) {
            if (u.commander || u.engaged || u.order) return;
            var n = nearestEnemyOf(state, u);
            if (!n.unit) return;
            if (u.type === "irish") {
              if (n.dist > 120) RTSim.orderMove(state, [u.id], n.unit.x, n.unit.y - 100, Math.PI / 2, false);
              else if (n.unit.mode === "routing") RTSim.orderCharge(state, [u.id], n.unit.id);
            } else if (n.dist > 30) {
              RTSim.orderCharge(state, [u.id], n.unit.id);
            }
          });
          if (RTSim.lostFraction(state, "jac") > 0.45) {
            phase = "broken";
            note(state, "brk", "ジャコバイト軍は丘へ退き始めた。");
            mine.forEach(function (u) {
              var rp = state.scenario.retreatPoint("jac", u.x);
              RTSim.orderMove(state, [u.id], rp.x, rp.y + 60, -Math.PI / 2, true);
            });
          }
        }
      }
    };
  }

  // ---------- 政府軍 AI ----------
  // 平地に戦列を保ち、射撃で迎え撃つ。戦列が崩れたら隘路へ退く。
  function createGovernmentAI() {
    var think = 0, announced = {};
    function note(state, key, text) {
      if (announced[key]) return;
      announced[key] = true;
      state.events.push({ t: state.t, type: "note", side: "gov", text: text });
    }
    return {
      side: "gov",
      update: function (state, dt) {
        think -= dt;
        if (think > 0) return;
        think = 1.5;
        var mine = readyUnits(state, "gov");
        if (mine.length === 0) return;

        // マッケイは戦列の背後に回り、交戦中（または敵が迫った）大隊の区画に
        // 鼓舞範囲がかかるよう横に移動する。静止したままだと両翼が範囲外になるため。
        var mackay = mine.filter(function (u) { return u.commander; })[0];
        if (mackay && !mackay.engaged) {
          var hot = mine.filter(function (u) {
            return !u.commander && u.type === "regular" &&
              (u.engaged || nearestEnemyOf(state, u).dist < 220);
          });
          var anchor = hot.length > 0 ? hot : mine.filter(function (u) { return u.type === "regular"; });
          if (anchor.length > 0) {
            var ac = centroid(anchor);
            var tx = ac.x, ty = ac.y + 55;
            var cur = mackay.order && mackay.order.kind === "move" ? mackay.order : null;
            var need = !cur || Math.abs(cur.x - tx) > 45 || Math.abs(cur.y - ty) > 45;
            var far = Math.sqrt((mackay.x - tx) * (mackay.x - tx) + (mackay.y - ty) * (mackay.y - ty)) > 45;
            if (need && far) RTSim.orderMove(state, [mackay.id], tx, ty, -Math.PI / 2, false);
          }
        }

        mine.forEach(function (u) {
          if (u.commander) return;
          var n = nearestEnemyOf(state, u);
          // 士気が崩れかけた大隊は、交戦していなければ少し下がって立て直す
          if (u.type === "regular" && u.morale < 0.35 && !u.engaged && !u.order) {
            RTSim.orderFallback(state, [u.id]);
            return;
          }
          if (u.type === "horse") {
            // 騎兵：孤立した敵や潰走中の敵を突く。それ以外は翼を守る
            if (n.unit && (n.unit.mode === "routing" || n.dist < 130)) {
              if (!u.order) RTSim.orderCharge(state, [u.id], n.unit.id);
            } else if (!u.order && (u.x !== 1245)) {
              // 初期位置付近で待機
            }
            return;
          }
          // 歩兵：戦列を保って撃つ（史実のマッケイの部署どおり、位置を崩さない）。
          // 近づく敵には向きだけを合わせる。
          RTSim.setHoldFire(state, [u.id], n.dist > 150); // 初斉射は近づけてから
          if (!u.order && !u.engaged && n.unit && n.dist <= 220) {
            var want = Math.atan2(n.unit.y - u.y, n.unit.x - u.x);
            var diff = want - u.facing;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            if (Math.abs(diff) > 0.3) {
              RTSim.orderMove(state, [u.id], u.x, u.y, want, false);
            }
          }
        });
        note(state, "hold", "政府軍は平地に戦列を敷き、ハイランダーの接近を待っている。");
      }
    };
  }

  globalThis.RTAI = {
    create: function (side) {
      return side === "jac" ? createJacobiteAI() : createGovernmentAI();
    }
  };
})();
