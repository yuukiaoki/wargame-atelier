// デュナ渡河戦 1701・戦術級 シナリオ
// 1ヘックス = 1中隊、1ヘックス = 50m。盤面 30×30（約1.5km × 1.5km）。
// 地図は回転して表示する: 画面の上方向 = 史実の南西（コブロン方面）。
// 画面の左 = 南東（上流・コーケンフーゼン方向）、右 = 北西（下流・
// デュナミュンデ方向）。スウェーデン軍は下端のデュナ川から上陸し、
// 上方向（コブロン方面）へ前進する。ザクセン軍はシュピルヴェ平原に
// 2線で布陣し、退却はシュピルヴェ支流の橋を渡って上端のコブロンへ向かう。
// 向き face: ヘックスの頂点方向を指す軸で、0=右上 1=上 2=左上 3=左下 4=下
// 5=右下（画面基準）。正面は軸の両側にある2ヘックス（正面ペア）。
// スウェーデン軍は face 1（上）、連合軍は face 4（下）を初期向きとする。
// 増援進入: enterTurn / enterCol / enterRow を持つユニットは盤外で待機し、
// そのターンの自軍フェイズ開始時に指定ヘックス（埋まっていれば近傍）へ
// 進入する。スウェーデン軍の波状上陸と、シュタイナウ増援の帰着に使う。
// 受動ユニット: passive を持つユニット（レプニン隊と島の守備隊）は AI・
// プレイヤーとも一切行動しない（史実の傍観・立て籠もりの表現）。
"use strict";

const SCENARIO = {
  id: "duna-1701-tactical",
  title: "デュナ渡河戦 1701・戦術級",
  subtitle: "1701年7月19日 — カール12世の強襲渡河",
  cols: 30,
  rows: 30,
  maxTurns: 24,
  // --- 共通エンジン（shared/）向けの設定 ---
  version: "0.41",
  foeSide: "allied",
  topSide: "allied",
  worldW: 1446, worldH: 1230,
  lsPrefix: "duna1701tactical",
  sideLabels: { sweden: "スウェーデン軍", foe: "ザクセン＝ロシア連合軍" },
  // 画面の上＝史実の南西（コブロン方面）、右＝北西、下＝北東（リガ方面）、
  // 左＝南東（上流）。北は画面の右下寄り（約45度ずれる）ため、方位表示は
  // 最も近い画面方向（右）を北として近似する（DESIGN-NOTES 参照）。
  compassDirs: { normal: ["南西", "北", "北東", "南東"], flipped: ["北東", "南東", "南西", "北"] },
  worksChar: "t", // 堡塁・土塁（束柴による強襲ボーナスと騎兵の不利の対象）
  worksChars: ["t", "o"], // ゴーポー士気判定で守備側が踏みとどまる地形（堡塁と拒馬）
  theme: { treeFill: "rgba(126,166,96,0.9)", plainStroke: "rgba(148,138,88,0.4)" },
  orderSfx: { sweden: { sfx: "order", skipSquare: true } }, // 連合軍の号令音声はない（ナルヴァのロシア軍と同じ扱い）
  assetVer: "20261208-duna1",
  shockLabel: "連合軍",
  // 総崩れの閾値はフラウシュタット（20）より高い26。ザクセン軍は秩序を
  // 保って退却した史実と、捕虜VPの調整（DESIGN-NOTES §5）による。
  collapse: { threshold: 26, offset: 25, text: "⚠ 連合軍は総崩れとなった。兵はシュピルヴェ支流の橋へ殺到し始める。" },
  holdLimitRow: 22, // 連合軍歩兵AIの反撃はこの行より下（上陸地帯側）へは出ない
  artGoal: { col: 14, row: 23 }, // スウェーデン連隊砲の目指す砲撃位置（橋頭堡の直後）
  hqRefuge: { col: 14, row: 1 }, // パイクルが退く先（コブロンへの街道）
  flagFamilies: { swe: [0, 3, 5, 7], sax: [1, 4, 8, 10], rus: [2, 9, 11, 6] },
  texts: {
    columnFormNote: "射撃／白兵の戦闘力は半分",
    hqDeath: { title: "連合軍の勝利", text: "カール12世が戦死した。王の冒険はデュナ川の岸辺で終わり、スウェーデン軍は川向こうへ退いていった。" },
    foeGone: "戦場に連合軍の中隊は残っていない。",
    sweGone: { title: "連合軍の勝利", text: "スウェーデン軍の上陸部隊は壊滅した。リガの包囲は続く。" },
  },
  blizzardFrom: 99, // 吹雪はない（7月の戦い）。エンジンの吹雪判定を無効化する番兵値
  smokeAt: { col: 18, row: 22 }, // クレーマースホフ砲台の砲煙
  smokeTurns: 3, // このターンまで、煙幕で連合軍の射撃・砲撃が上陸地帯に不利
  bridgeTurn: 20, // このターンに浮橋が完成し、残りのスウェーデン騎兵が渡る
  holdRow: 22, // 連合軍歩兵AIはこの行より下（上陸地帯側）へは進出しない
  counterRow: 17, // 連合軍歩兵AIが反撃に出る侵入の深さ（この行以北に入った敵に反撃）
  // 地図（行0=上端=コブロン方面、行29=下端=デュナ川の対岸側）。
  // .:平地 r:街道 V:村落・荘 w:林 t:堡塁・土塁 o:拒馬・束柴（橋頭堡）
  // ~:川（デュナ川・シュピルヴェ支流） B:橋
  map: [
    "..............r...............",
    "..............r...............",
    "..............r...............",
    "..............r...............",
    "..............r...............",
    "..............r...............",
    "~~~~~~B~~~~~~~B~~~~~~~B~~~~~~~",
    "..............r...............",
    "..............r.........w.....",
    ".........t....r...............",
    "..............r..........ww...",
    "..............r..........ww...",
    ".w............r...............",
    ".w.....V......r...............",
    "..............r...............",
    "..............r...............",
    "..............r...............",
    "..............r...............",
    "..............r...............",
    "..............r...............",
    "..............r...............",
    "..............r...............",
    "............t.r...t...........",
    "..............r..V............",
    "..............r...............",
    "........oooooooooooooo........",
    "~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~",
    "~~~~~~~~~~~~~~~~~~~~~~~~~ooo~~",
    "~~~~~~~~~~~~~~~~~~~~~~~~~...~~",
    "~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~",
  ],
  // 連合軍の退路（コブロンへの街道の出口、上端）
  escapeHexes: [[13, 0], [14, 0], [15, 0]],
  breachRow: 8, // この行以下（row<=8）に達したスウェーデン中隊は支流の線を越えたものとする
  roadRow: 2,   // この行以下（row<=2）に達したスウェーデン中隊は退路に到達したものとする
  labels: [
    { col: 14, row: 1, text: "コブロン（退路）", size: 19 },
    { col: 21, row: 5, text: "シュピルヴェ支流", size: 18 },
    { col: 9, row: 8, text: "星形堡塁", size: 18 },
    { col: 21, row: 12, text: "シュピルヴェ平原", size: 19 },
    { col: 12, row: 21, text: "ガラス堡塁", size: 18 },
    { col: 14, row: 24, text: "上陸地点クレーマースホフ", size: 18 },
    { col: 26, row: 29, text: "リュッツェンホルム島", size: 18 },
    { col: 4, row: 28, text: "デュナ川", size: 20 },
  ],
  units: (() => {
    const U = [];
    const baseStr = { mus: 4, pike: 4, cav: 4, art: 3, cmd: 2, gen: 3 };
    function add(side, type, name, col, row, o) {
      o = o || {};
      const u = {
        side, type, name, col, row,
        str: o.str != null ? o.str : baseStr[type],
        face: o.face != null ? o.face : (side === "sweden" ? 1 : 4),
        bn: o.bn || null,
        bnName: o.bnName || null,
        form: "line",
        quality: o.quality != null ? o.quality : 1,
        guard: !!o.guard,
        hq: !!o.hq,
        nation: o.nation || (side === "sweden" ? "swe" : "sax"),
        rus: !!o.rus,
        passive: !!o.passive,
      };
      if (o.enterTurn != null) {
        u.enterTurn = o.enterTurn;
        u.enterCol = o.enterCol != null ? o.enterCol : col;
        u.enterRow = o.enterRow != null ? o.enterRow : row;
      }
      U.push(u);
    }
    // 大隊: hexes に pattern（M=銃兵, P=パイク）の中隊を並べ、大隊長を置く
    // o.enterTurn を与えると大隊全員がそのターンに enterCol 列から進入する
    function battalion(side, id, full, short, hexes, pattern, o) {
      o = o || {};
      hexes.forEach(([c, r], i) => {
        const oo = { bn: id, bnName: full, str: o.str, quality: o.quality, guard: o.guard,
          nation: o.nation, rus: o.rus, passive: o.passive };
        if (o.enterTurn != null) {
          oo.enterTurn = o.enterTurn;
          oo.enterCol = (o.enterCol != null ? o.enterCol : hexes[0][0]) + i;
          oo.enterRow = o.enterRow != null ? o.enterRow : 25;
        }
        add(side, pattern[i] === "P" ? "pike" : "mus",
          `${short}第${i + 1}中隊`, c, r, oo);
      });
      if (o.cmd) {
        const oo = { bn: id, bnName: full, nation: o.nation, rus: o.rus, passive: o.passive };
        if (o.enterTurn != null) {
          oo.enterTurn = o.enterTurn;
          oo.enterCol = (o.enterCol != null ? o.enterCol : hexes[0][0]) + 1;
          oo.enterRow = (o.enterRow != null ? o.enterRow : 25) - 1;
        }
        add(side, "cmd", `${full}大隊長`, o.cmd[0], o.cmd[1], oo);
      }
    }
    const rowOf = (row, c0, n) => Array.from({ length: n }, (_, i) => [c0 + i, row]);

    // ===== スウェーデン軍（波状上陸。全軍が盤外から進入する）=====
    // 第1波（ターン1）: 近衛擲弾兵・近衛・ヴェストマンランド（約3,000名の橋頭堡）
    battalion("sweden", "liv-1", "近衛歩兵連隊第1大隊（擲弾兵）", "近衛擲弾", rowOf(25, 11, 4), "MMMM",
      { str: 5, quality: 2, enterTurn: 1, enterCol: 11, cmd: [12, 24] });
    battalion("sweden", "liv-2", "近衛歩兵連隊第2大隊", "近衛第2", rowOf(25, 15, 4), "MPPM",
      { str: 5, quality: 2, enterTurn: 1, enterCol: 15, cmd: [16, 24] });
    battalion("sweden", "vastman-1", "ヴェストマンランド連隊第1大隊", "ヴェストマン第1", rowOf(25, 7, 4), "MPPM",
      { enterTurn: 1, enterCol: 7, cmd: [8, 24] });
    add("sweden", "gen", "カール12世", 13, 24, { hq: true, enterTurn: 1, enterCol: 13, enterRow: 24 });
    // 第2波（ターン2）: 近衛第3大隊・ヘルシンゲ・連隊砲、リーヴェン
    battalion("sweden", "liv-3", "近衛歩兵連隊第3大隊", "近衛第3", rowOf(25, 13, 4), "MPPM",
      { str: 5, quality: 2, enterTurn: 2, enterCol: 13, cmd: [14, 24] });
    battalion("sweden", "halsinge", "ヘルシンゲ連隊大隊", "ヘルシンゲ", rowOf(25, 18, 4), "MPPM",
      { enterTurn: 2, enterCol: 18, cmd: [19, 24] });
    add("sweden", "art", "連隊砲第1隊", 12, 24, { enterTurn: 2, enterCol: 12, enterRow: 24 });
    add("sweden", "art", "連隊砲第2隊", 17, 24, { enterTurn: 2, enterCol: 17, enterRow: 24 });
    add("sweden", "gen", "リーヴェン中将", 15, 24, { enterTurn: 2, enterCol: 15, enterRow: 24 });
    // 第3波（ターン3）: 近衛第4大隊・ヴェストマンランド第2大隊・ウップランド第1大隊
    battalion("sweden", "liv-4", "近衛歩兵連隊第4大隊", "近衛第4", rowOf(25, 10, 4), "MPPM",
      { str: 5, quality: 2, enterTurn: 3, enterCol: 10, cmd: [11, 24] });
    battalion("sweden", "vastman-2", "ヴェストマンランド連隊第2大隊", "ヴェストマン第2", rowOf(25, 16, 4), "MPPM",
      { enterTurn: 3, enterCol: 16, cmd: [17, 24] });
    battalion("sweden", "uppland-1", "ウップランド連隊第1大隊", "ウップランド第1", rowOf(25, 6, 4), "MPPM",
      { enterTurn: 3, enterCol: 6, cmd: [7, 24] });
    add("sweden", "gen", "ステンボック少将", 12, 24, { enterTurn: 3, enterCol: 12, enterRow: 24 });
    // 第4波（ターン4）: ウップランド第2大隊・ダール第1大隊・騎兵第1陣
    battalion("sweden", "uppland-2", "ウップランド連隊第2大隊", "ウップランド第2", rowOf(25, 14, 4), "MPPM",
      { enterTurn: 4, enterCol: 14, cmd: [15, 24] });
    battalion("sweden", "dal-1", "ダール連隊第1大隊", "ダール第1", rowOf(25, 19, 4), "MPPM",
      { enterTurn: 4, enterCol: 19, cmd: [20, 24] });
    add("sweden", "cav", "近衛竜騎兵隊（ドラバント）", 4, 25,
      { bn: "cav-w", bnName: "騎兵（ヴェリングク）", quality: 2, enterTurn: 4, enterCol: 4, enterRow: 25 });
    add("sweden", "cav", "近衛騎兵連隊戦隊", 22, 25,
      { bn: "cav-e", bnName: "騎兵（レーンシェルド）", quality: 2, enterTurn: 4, enterCol: 22, enterRow: 25 });
    // 第5波（ターン5）: ダール第2大隊・ネルケ＝ヴェルムランド第1大隊・近衛竜騎兵
    battalion("sweden", "dal-2", "ダール連隊第2大隊", "ダール第2", rowOf(25, 9, 4), "MPPM",
      { enterTurn: 5, enterCol: 9, cmd: [10, 24] });
    battalion("sweden", "narke-1", "ネルケ＝ヴェルムランド連隊第1大隊", "ネルケ第1", rowOf(25, 17, 4), "MPPM",
      { enterTurn: 5, enterCol: 17, cmd: [18, 24] });
    add("sweden", "cav", "近衛竜騎兵連隊戦隊", 23, 25,
      { bn: "cav-e", bnName: "騎兵（レーンシェルド）", quality: 2, enterTurn: 5, enterCol: 23, enterRow: 25 });
    add("sweden", "gen", "レーンシェルド中将", 21, 24, { enterTurn: 5, enterCol: 21, enterRow: 24 });
    // 第6波（ターン6）: ネルケ＝ヴェルムランド第2大隊・ヴェステルボッテン第1大隊
    battalion("sweden", "narke-2", "ネルケ＝ヴェルムランド連隊第2大隊", "ネルケ第2", rowOf(25, 12, 4), "MPPM",
      { enterTurn: 6, enterCol: 12, cmd: [13, 24] });
    battalion("sweden", "vasterbotten-1", "ヴェステルボッテン連隊第1大隊", "ヴェステルボッテン第1", rowOf(25, 20, 4), "MPPM",
      { enterTurn: 6, enterCol: 20, cmd: [21, 24] });
    // 浮橋完成後（ターン20）: エステルイェータ騎兵とヴェステルボッテン第2大隊
    add("sweden", "cav", "エステルイェータ騎兵戦隊", 10, 25,
      { bn: "cav-w", bnName: "騎兵（ヴェリングク）", enterTurn: 20, enterCol: 10, enterRow: 25 });
    add("sweden", "cav", "エステルイェータ騎兵第2戦隊", 18, 25,
      { bn: "cav-e", bnName: "騎兵（レーンシェルド）", enterTurn: 20, enterCol: 18, enterRow: 25 });
    battalion("sweden", "vasterbotten-2", "ヴェステルボッテン連隊第2大隊", "ヴェステルボッテン第2", rowOf(25, 13, 4), "MPPM",
      { enterTurn: 20, enterCol: 13, cmd: [14, 24] });

    // ===== ザクセン軍（シュピルヴェ平原に2線で布陣、face 4=下）=====
    // 第1線（row 18）
    battalion("allied", "sax-polgarde", "ポーランド近衛連隊", "ポーランド近衛", rowOf(18, 4, 4), "MMMM",
      { str: 5, quality: 2, guard: true, cmd: [5, 17] });
    battalion("allied", "sax-kurfurst", "選帝侯連隊", "選帝侯", rowOf(18, 9, 4), "MMMM",
      { str: 4, quality: 1, guard: true, cmd: [10, 17] });
    battalion("allied", "sax-konigin", "王妃連隊", "王妃", rowOf(18, 14, 4), "MMMM",
      { str: 4, quality: 1, guard: true, cmd: [15, 17] });
    battalion("allied", "sax-tiesen", "ティーゼンハウゼン連隊", "ティーゼンハウゼン", rowOf(18, 19, 4), "MMMM",
      { str: 4, quality: 0, guard: true, cmd: [20, 17] });
    battalion("allied", "sax-tijlauw", "ティラウ大隊", "ティラウ", rowOf(18, 24, 4), "MMMM",
      { str: 4, quality: 0, guard: true, cmd: [25, 17] });
    // 第2線（row 15）
    battalion("allied", "sax-garde", "ザクセン近衛連隊", "ザクセン近衛", rowOf(15, 5, 4), "MMMM",
      { str: 5, quality: 2, cmd: [6, 14] });
    battalion("allied", "sax-deutsche", "ドイツ近衛連隊", "ドイツ近衛", rowOf(15, 10, 4), "MMMM",
      { str: 4, quality: 1, cmd: [11, 14] });
    battalion("allied", "sax-kurprinz", "皇太子連隊", "皇太子", rowOf(15, 15, 4), "MMMM",
      { str: 4, quality: 1, cmd: [16, 14] });
    battalion("allied", "sax-flemming", "フレミング連隊", "フレミング", rowOf(15, 20, 4), "MMMM",
      { str: 4, quality: 0, cmd: [21, 14] });
    // 砲兵（堡塁と砲台に配置）
    add("allied", "art", "ガラス堡塁砲兵隊", 12, 22, {});
    add("allied", "art", "クレーマースホフ砲台", 18, 22, {});
    add("allied", "art", "星形堡塁砲兵隊", 9, 9, {});
    add("allied", "art", "予備砲兵隊", 14, 16, {});
    // 騎兵第1線（row 19〜17、上陸地帯へ逆襲する）
    add("allied", "cav", "近衛騎兵戦隊", 2, 19, { bn: "cav-ax-w", bnName: "左翼騎兵（ケトラー）", quality: 1 });
    add("allied", "cav", "選帝侯騎兵戦隊", 8, 19, { bn: "cav-ax-w", bnName: "左翼騎兵（ケトラー）", quality: 0 });
    add("allied", "cav", "王妃騎兵戦隊", 13, 19, { bn: "cav-ax-c", bnName: "中央騎兵（パイクル）", quality: 0 });
    add("allied", "cav", "皇太子騎兵戦隊", 23, 19, { bn: "cav-ax-e", bnName: "右翼騎兵", quality: 0 });
    add("allied", "cav", "近衛竜騎兵戦隊", 3, 17, { bn: "cav-ax-w", bnName: "左翼騎兵（ケトラー）", quality: 1 });
    add("allied", "cav", "シュタイナウ騎兵戦隊", 21, 17, { bn: "cav-ax-e", bnName: "右翼騎兵", quality: 0 });
    add("allied", "cav", "竜騎兵戦隊", 28, 17, { bn: "cav-ax-e", bnName: "右翼騎兵", quality: 0 });
    // 騎兵第2線（row 13）
    add("allied", "cav", "騎兵戦隊（第2線左）", 2, 13, { bn: "cav-ax-w", bnName: "左翼騎兵（ケトラー）", quality: 0 });
    add("allied", "cav", "騎兵戦隊（第2線中央）", 9, 13, { bn: "cav-ax-c", bnName: "中央騎兵（パイクル）", quality: 0 });
    add("allied", "cav", "騎兵戦隊（第2線右）", 19, 13, { bn: "cav-ax-e", bnName: "右翼騎兵", quality: 0 });
    add("allied", "cav", "騎兵戦隊（第2線右翼端）", 24, 13, { bn: "cav-ax-e", bnName: "右翼騎兵", quality: 0 });
    add("allied", "cav", "騎兵戦隊（第2線最右翼）", 28, 13, { bn: "cav-ax-e", bnName: "右翼騎兵", quality: 0 });
    // 将軍
    add("allied", "gen", "パイクル中将", 14, 13, { hq: true });
    add("allied", "gen", "ケトラー公子", 24, 12, {});
    // シュタイナウの増援（ターン7、上流方面＝画面左上から帰着）
    battalion("allied", "sax-garde-res1", "近衛連隊増援第1大隊", "近衛増援第1", rowOf(1, 1, 4), "MMMM",
      { str: 5, quality: 2, enterTurn: 7, enterCol: 1, enterRow: 1, cmd: [2, 0] });
    battalion("allied", "sax-garde-res2", "近衛連隊増援第2大隊", "近衛増援第2", rowOf(1, 6, 4), "MMMM",
      { str: 5, quality: 2, enterTurn: 7, enterCol: 6, enterRow: 1, cmd: [7, 0] });
    add("allied", "cav", "近衛騎兵戦隊（増援）", 3, 2, { bn: "cav-ax-w", bnName: "左翼騎兵（ケトラー）", quality: 1, enterTurn: 7, enterCol: 3, enterRow: 2 });
    add("allied", "cav", "竜騎兵戦隊（増援）", 8, 2, { bn: "cav-ax-w", bnName: "左翼騎兵（ケトラー）", quality: 0, enterTurn: 7, enterCol: 8, enterRow: 2 });
    add("allied", "cav", "騎兵戦隊（増援）", 11, 2, { bn: "cav-ax-c", bnName: "中央騎兵（パイクル）", quality: 0, enterTurn: 7, enterCol: 11, enterRow: 2 });
    add("allied", "gen", "シュタイナウ元帥", 5, 1, { enterTurn: 7, enterCol: 5, enterRow: 1 });

    // ===== ロシア軍レプニン隊（支流の後方に受動的な予備。前進しない）=====
    // guard は「自らの担当ヘックスを守る」指定。受動ユニットがザクセン戦列の
    // 欠け埋めに名乗りを上げてしまう（移動力0のため到着できず欠けが塞がら
    // なくなる）事態を防ぐための指定で、戦列の意味ではない（DESIGN-NOTES §4）。
    battalion("allied", "rus-rep1", "ロシア歩兵連隊（レプニン隊）第1大隊", "ロシア第1", rowOf(4, 18, 4), "MPMM",
      { str: 5, quality: 1, nation: "rus", rus: true, passive: true, guard: true, cmd: [19, 3] });
    battalion("allied", "rus-rep2", "ロシア歩兵連隊（レプニン隊）第2大隊", "ロシア第2", rowOf(4, 23, 4), "MPMM",
      { str: 5, quality: 1, nation: "rus", rus: true, passive: true, guard: true, cmd: [24, 3] });
    battalion("allied", "rus-rep3", "ロシア歩兵連隊（レプニン隊）第3大隊", "ロシア第3", rowOf(5, 20, 4), "MPMM",
      { str: 5, quality: 1, nation: "rus", rus: true, passive: true, guard: true, cmd: [22, 4] });
    add("allied", "gen", "レプニン将軍", 27, 3, { nation: "rus", rus: true, passive: true });
    // リュッツェンホルム島の守備隊（立て籠もるロシア兵）
    add("allied", "mus", "島の守備隊第1中隊", 25, 27, { bn: "rus-island", bnName: "リュッツェンホルム守備隊", nation: "rus", rus: true, passive: true });
    add("allied", "mus", "島の守備隊第2中隊", 27, 27, { bn: "rus-island", bnName: "リュッツェンホルム守備隊", nation: "rus", rus: true, passive: true });
    return U;
  })(),
};

// 地形定義: cost は移動コスト（MP制、平地=2を基準に2倍スケール）, def は防御側の戦力ボーナス
const TERRAIN = {
  ".": { name: "平地（草原）", cost: 2, def: 0, color: "#d8dcbd" },
  "r": { name: "街道", cost: 2, def: 0, color: "#e9e1c6" },
  "V": { name: "村落・荘", cost: 2, def: 1, color: "#c9b489" },
  "w": { name: "林・茂み", cost: 3, def: 1, color: "#66805f" },
  "o": { name: "拒馬・束柴（橋頭堡）", cost: 4, def: 1, color: "#a8905f" },
  "t": { name: "堡塁・土塁", cost: 4, def: 2, color: "#9a7d4f" },
  "B": { name: "橋", cost: 2, def: 0, color: "#9a7c52" },
  "~": { name: "川", cost: Infinity, def: 0, color: "#7598b5" }
};
