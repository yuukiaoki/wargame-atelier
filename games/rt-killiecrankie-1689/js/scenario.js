// キリークランキー 1689 — シナリオデータ（地形・編成）
// 連続座標（メートル）の様式化した戦場。実地形の正確な再現ではない。
// 座標系: x = 0(西)〜1500(東), y = 0(北)〜950(南)。角度は 0=東、時計回り正（南=π/2）。
(function () {
  "use strict";

  var WORLD = { w: 1500, h: 950 };

  // ---------- 地形 ----------
  // ギャリー川の中心線 y（蛇行）
  function riverY(x) {
    return 872 + 26 * Math.sin((x - 200) / 330) + 10 * Math.sin(x / 97);
  }
  // 隘路（キリークランキーの隘路）: 西端の通路帯
  var PASS = { xMax: 300, blendX: 400, cy: 739, half: 67 };
  function inPassCorridor(x, y) {
    if (x >= PASS.blendX) return false;
    var half = PASS.half;
    if (x > PASS.xMax) half = PASS.half + (x - PASS.xMax) * 1.6; // 東へ広がる
    return Math.abs(y - PASS.cy) <= half;
  }
  // 林の楕円パッチ
  var WOODS = [
    { x: 350, y: 470, rx: 120, ry: 60 },
    { x: 1080, y: 520, rx: 140, ry: 70 },
    { x: 880, y: 700, rx: 90, ry: 45 },
    { x: 180, y: 545, rx: 80, ry: 50 }
  ];
  function inWoods(x, y) {
    for (var i = 0; i < WOODS.length; i++) {
      var w = WOODS[i];
      var dx = (x - w.x) / w.rx, dy = (y - w.y) / w.ry;
      if (dx * dx + dy * dy <= 1) return true;
    }
    return false;
  }
  function gauss(x, y, cx, cy, sx, sy) {
    var dx = (x - cx) / sx, dy = (y - cy) / sy;
    return Math.exp(-(dx * dx + dy * dy));
  }
  // 標高（メートル）。北の丘陵が高く、南の川へ下る。
  function elevation(x, y) {
    var t = (600 - y) / 600;
    if (t < 0) t = 0; if (t > 1) t = 1;
    var h = 95 * Math.pow(t, 1.35);
    h += 18 * gauss(x, y, 760, 330, 260, 150); // クレッグ・エレイックの張り出し
    if (y > 600) {
      var s = (760 - y) / 160; if (s < 0) s = 0; if (s > 1) s = 1;
      h += 4 * s; // 平地も川へ向けてわずかに下る
    }
    if (x < PASS.blendX && inPassCorridor(x, y)) {
      // 隘路内は中程度の高さに均す（両側の岩壁より低い通路）
      var k = x < PASS.xMax ? 1 : 1 - (x - PASS.xMax) / (PASS.blendX - PASS.xMax);
      h = h * (1 - k) + 26 * k;
    }
    return h;
  }
  // 地形種別: 'river' | 'crag' | 'pass' | 'wood' | 'hill' | 'plain'
  function terrainAt(x, y) {
    if (x < 0 || x > WORLD.w || y < 0 || y > WORLD.h) return "crag";
    if (y > riverY(x) - 10) return "river";
    if (x < PASS.blendX && !inPassCorridor(x, y)) {
      // 隘路の両側は岩壁（通行不可）。ただし北側は丘陵として登れる部分を残す
      if (y < PASS.cy - PASS.half - 130 && x < 200) return "hill";
      return "crag";
    }
    if (inWoods(x, y)) return "wood";
    if (x < PASS.blendX) return "pass";
    if (elevation(x, y) > 22) return "hill";
    return "plain";
  }
  function passable(x, y) {
    var t = terrainAt(x, y);
    return t !== "river" && t !== "crag";
  }
  // 数値勾配（1m あたりの標高変化）。slopeX, slopeY と大きさを返す。
  function slopeAt(x, y) {
    var e = 4;
    var gx = (elevation(x + e, y) - elevation(x - e, y)) / (2 * e);
    var gy = (elevation(x, y + e) - elevation(x, y - e)) / (2 * e);
    return { gx: gx, gy: gy, mag: Math.sqrt(gx * gx + gy * gy) };
  }

  // ---------- 目標地点 ----------
  var OBJECTIVES = {
    passExit: { x: 150, y: 739, r: 95, name: "隘路出口" },
    hillCrest: { x0: 400, x1: 1200, yMax: 300, name: "丘陵稜線" },
    urrard: { x: 880, y: 700, name: "アラード館" }
  };
  // 退却先（潰走ユニットが向かうマップ端）
  function retreatPoint(side, x) {
    if (side === "gov") return { x: 30, y: PASS.cy };
    return { x: Math.max(60, Math.min(WORLD.w - 60, x)), y: 8 };
  }

  // ---------- 編成 ----------
  // type: 'highlander' | 'regular' | 'irish' | 'horse' | 'commander'
  // facing: ジャコバイトは南(π/2)、政府軍は北(-π/2)
  var S = Math.PI / 2, N = -Math.PI / 2;
  var UNITS = [
    // ジャコバイト軍（北の丘陵に布陣）
    { side: "jac", name: "アソル・グラント連合", type: "highlander", strength: 340, x: 455, y: 362, facing: S },
    { side: "jac", name: "キャメロン氏族", type: "highlander", strength: 450, x: 565, y: 332, facing: S },
    { side: "jac", name: "マクドナルド氏族（ケポック）", type: "highlander", strength: 380, x: 690, y: 316, facing: S },
    { side: "jac", name: "キャノン大佐のアイリッシュ連隊", type: "irish", strength: 240, x: 800, y: 346, facing: S },
    { side: "jac", name: "マクリーン氏族", type: "highlander", strength: 300, x: 905, y: 320, facing: S },
    { side: "jac", name: "マクドナルド氏族（クランラナルド）", type: "highlander", strength: 320, x: 1012, y: 336, facing: S },
    { side: "jac", name: "スチュワート氏族（アピン）", type: "highlander", strength: 260, x: 1112, y: 352, facing: S },
    { side: "jac", name: "騎兵中隊", type: "horse", strength: 130, x: 1215, y: 300, facing: S },
    { side: "jac", name: "ダンディー子爵（指揮官）", type: "commander", strength: 60, x: 830, y: 282, facing: S, commander: true },
    // 政府軍（隘路を抜け平地に展開）
    { side: "gov", name: "バルフォア連隊", type: "regular", strength: 520, x: 330, y: 668, facing: N },
    { side: "gov", name: "マッケイ連隊", type: "regular", strength: 550, x: 470, y: 656, facing: N },
    { side: "gov", name: "ラムゼイ連隊", type: "regular", strength: 500, x: 610, y: 650, facing: N },
    { side: "gov", name: "レーヴェン連隊", type: "regular", strength: 480, x: 745, y: 648, facing: N },
    { side: "gov", name: "ヘイスティングス連隊", type: "regular", strength: 470, x: 880, y: 652, facing: N },
    { side: "gov", name: "ケンミュア連隊", type: "regular", strength: 450, x: 1012, y: 660, facing: N },
    { side: "gov", name: "フュージリア連隊", type: "regular", strength: 430, x: 1132, y: 668, facing: N },
    { side: "gov", name: "アナンデイル騎兵中隊", type: "horse", strength: 160, x: 1245, y: 640, facing: N },
    { side: "gov", name: "マッケイ将軍（指揮官）", type: "commander", strength: 40, x: 700, y: 706, facing: N, commander: true }
  ];

  globalThis.RTScenario = {
    WORLD: WORLD,
    PASS: PASS,
    WOODS: WOODS,
    riverY: riverY,
    elevation: elevation,
    terrainAt: terrainAt,
    passable: passable,
    slopeAt: slopeAt,
    OBJECTIVES: OBJECTIVES,
    retreatPoint: retreatPoint,
    UNITS: UNITS,
    // 戦闘の制限時間（秒）。19:10 開始、25 分で日没。
    TIME_LIMIT: 1500,
    START_CLOCK: 19 * 60 + 10 // 分
  };
})();
