"use strict";
/* クリッソウ 1702・戦術級 シナリオデータ（地図・編成・到着）
   1702年7月19日、ポーランド南部クリッソウ近郊。カール12世のスウェーデン軍が、
   クルキ高地に陣取るザクセン軍と、会戦中に到着するポーランド王冠軍の連合軍に挑む。
   盤面は画面の上が史実の南方（ハイダシェクの森・ピンチュフ方面）。
   スウェーデン軍は下端（北方の大森林、ボルチン）から現れ、上方の高地を目指す。
   王冠軍は左端（東方、キイェ方面）から到着する。
   地形: . 平地 / r 街道・土手道 / V 村落 / w 林 / h 高地 / m 湿地 /
         o 壕と拒馬（高地の斜面の連合軍陣地） / ~ 小川（進入不可） / B 束柴橋
   設計の正本は docs/kliszow-1702-tactical-design.md。 */

const MAP = [
  "wwwww.ww.....rrr..ww.www......",
  "w.w..w..w....rrr...w..w..w..w.",
  "..w....w.....rrr..............",
  ".............rrr..............",
  ".............rrr..VV..........",
  "..............rr..............",
  "..............rr..............",
  "..............rr..............",
  ".....hhhhhhhhhhhhhhhhhhhh.....",
  ".....hhhhhhhhhhhhhhhhhhhh.....",
  ".....hhhhhhhhhhhhhhhhhhhh.....",
  "..V..hhhhhhhhhhhhhhhhhhhh.....",
  ".....hhoooooooooooooooohh.....",
  "............................Vm",
  "mmmmrrmmmmmmmmrrmmmmmmmmmBBmmm",
  "~~~~rr~~~~~~~~rr~~~~~~~~~BB~~~",
  "mmmmrrmmmmmmmmrrmmmmmmmmmBBmmm",
  "...........................mmm",
  ".....................www..mmmm",
  "......................www.....",
  "..............................",
  "..............................",
  "..............................",
  "..............................",
  "..............................",
  "..............................",
  "..............................",
  "ww.ww.w..Vw.w.rr..w..w..w..w..",
  "w.ww..w...w...rr..w..ww...w.w.",
  "ww..w...ww....rr..w...w..w..ww",
];

const TERRAIN = {
  ".": { name: "平地", cost: 2, def: 0, color: "#b7c184" },
  "r": { name: "街道・土手道", cost: 2, def: 0, color: "#e6dcbc" },
  "V": { name: "村落", cost: 3, def: 1, color: "#cbb489" },
  "w": { name: "林", cost: 4, def: 1, color: "#5f7d4e" },
  "h": { name: "高地", cost: 3, def: 1, color: "#bfb183" },
  "m": { name: "湿地", cost: 4, def: 0, color: "#8a9a6b" },
  "o": { name: "壕と拒馬", cost: 3, def: 2, color: "#a8905f" },
  "~": { name: "小川", cost: Infinity, def: 0, color: "#7d9dbd" },
  "B": { name: "束柴橋", cost: 2, def: 0, color: "#9a7c52" },
};

/* ユニット定義ヘルパ（デュナ戦術級と同形式） */
function U(side, nation, type, name, bn, bnName, col, row, str, quality, face, extra) {
  return Object.assign({ side, nation, type, name, bn, bnName, col, row, str, quality, face }, extra || {});
}
/* 歩兵大隊：大隊長（戦力2）＋中隊4。pattern は中隊の兵種列（M=銃兵, P=パイク） */
function bn(side, nation, id, full, short, col, row, pattern, o) {
  o = o || {};
  const face = side === "sweden" ? 1 : 4;
  const b = [U(side, nation, "cmd", `${full}大隊長`, id, full, col, row, 2, 1, face, o.extra)];
  pattern.split("").forEach((p, i) => {
    b.push(U(side, nation, p === "P" ? "pike" : "mus", `${short}第${i + 1}中隊`, id, full,
      col + i, row, o.str || 4, o.quality != null ? o.quality : 1, face, o.extra));
  });
  return b;
}
const sweBn = (id, full, short, col, row, o) => bn("sweden", "swe", id, full, short, col, row, "MPPM", o);
const saxBn = (id, full, short, col, row, o) => bn("allied", "sax", id, full, short, col, row, "MMMM",
  Object.assign({ extra: { guard: true } }, o || {}));

const UNITS = [
  /* ===== スウェーデン軍 中央（リーヴェン指揮） ===== */
  // 第1線（シュテンボック）
  ...sweBn("liv-1", "近衛歩兵連隊第1大隊", "近衛第1", 6, 22, { str: 5, quality: 2 }),
  ...sweBn("dal-1", "ダーラナ連隊第1大隊", "ダーラナ第1", 10, 22),
  ...sweBn("kal-1", "カルマル連隊第1大隊", "カルマル第1", 14, 22),
  ...sweBn("nv-1", "ネルケ＝ヴェルムランド連隊第1大隊", "ネルケ第1", 18, 22),
  ...sweBn("upp-1", "ウップランド連隊第1大隊", "ウップランド第1", 22, 22),
  // 第2線（ポッセ）
  ...sweBn("liv-2", "近衛歩兵連隊第2大隊", "近衛第2", 6, 24, { str: 5 }),
  ...sweBn("dal-2", "ダーラナ連隊第2大隊", "ダーラナ第2", 10, 24),
  ...sweBn("vb-1", "ヴェステルボッテン連隊第1大隊", "ヴェステルボッテン第1", 14, 24),
  ...sweBn("vm-1", "ヴェストマンランド連隊第1大隊", "ヴェストマン第1", 18, 24),
  ...sweBn("upp-2", "ウップランド連隊第2大隊", "ウップランド第2", 22, 24),
  // 予備
  ...sweBn("liv-3", "近衛歩兵連隊第3大隊", "近衛第3", 5, 26),
  ...sweBn("kal-2", "カルマル連隊第2大隊", "カルマル第2", 9, 26),
  ...sweBn("nv-2", "ネルケ＝ヴェルムランド連隊第2大隊", "ネルケ第2", 13, 26),
  ...sweBn("vb-2", "ヴェステルボッテン連隊第2大隊", "ヴェステルボッテン第2", 17, 26),
  ...sweBn("og-1", "エステルイェートランド連隊予備大隊", "エステルイェートランド", 21, 26),
  /* ===== スウェーデン軍 右翼騎兵（レーンスケルド） ===== */
  U("sweden", "swe", "cav", "近衛竜騎兵隊（ドラバント）", "cav-swe-r", "右翼騎兵（レーンスケルド）", 28, 21, 5, 2, 1),
  U("sweden", "swe", "cav", "近衛騎兵連隊第1戦隊", "cav-swe-r", "右翼騎兵（レーンスケルド）", 25, 21, 4, 1, 1),
  U("sweden", "swe", "cav", "近衛騎兵連隊第2戦隊", "cav-swe-r", "右翼騎兵（レーンスケルド）", 26, 21, 4, 1, 1),
  U("sweden", "swe", "cav", "近衛騎兵連隊第3戦隊", "cav-swe-r", "右翼騎兵（レーンスケルド）", 27, 21, 4, 1, 1),
  U("sweden", "swe", "cav", "エステルイェートランド騎兵連隊第1戦隊", "cav-swe-r", "右翼騎兵（レーンスケルド）", 25, 23, 4, 1, 1),
  U("sweden", "swe", "cav", "エステルイェートランド騎兵連隊第2戦隊", "cav-swe-r", "右翼騎兵（レーンスケルド）", 26, 23, 4, 1, 1),
  U("sweden", "swe", "cav", "エステルイェートランド騎兵連隊第3戦隊", "cav-swe-r", "右翼騎兵（レーンスケルド）", 27, 23, 4, 1, 1),
  U("sweden", "swe", "gen", "レーンスケルド中将", null, null, 27, 24, 3, 1, 1),
  /* ===== スウェーデン軍 左翼騎兵（フレデリク4世／ヴェリング） ===== */
  U("sweden", "swe", "cav", "南スコーネ騎兵連隊第1戦隊", "cav-swe-l", "左翼騎兵（フレデリク4世）", 1, 21, 4, 1, 1),
  U("sweden", "swe", "cav", "南スコーネ騎兵連隊第2戦隊", "cav-swe-l", "左翼騎兵（フレデリク4世）", 2, 21, 4, 1, 1),
  U("sweden", "swe", "cav", "南スコーネ騎兵連隊第3戦隊", "cav-swe-l", "左翼騎兵（フレデリク4世）", 3, 21, 4, 1, 1),
  U("sweden", "swe", "cav", "スモーランド騎兵連隊第1戦隊", "cav-swe-l", "左翼騎兵（フレデリク4世）", 4, 21, 4, 1, 1),
  U("sweden", "swe", "cav", "スモーランド騎兵連隊第2戦隊", "cav-swe-l", "左翼騎兵（フレデリク4世）", 1, 23, 4, 1, 1),
  U("sweden", "swe", "cav", "近衛竜騎兵連隊戦隊", "cav-swe-l", "左翼騎兵（フレデリク4世）", 2, 23, 4, 1, 1),
  U("sweden", "swe", "gen", "ホルシュタイン＝ゴットルプ公フレデリク4世", null, null, 2, 24, 3, 1, 1),
  U("sweden", "swe", "gen", "ヴェリング少将", null, null, 4, 24, 3, 1, 1),
  /* ===== スウェーデン軍 砲兵・本営 ===== */
  U("sweden", "swe", "art", "王立砲兵隊（4門）", null, null, 17, 25, 2, 1, 1),
  U("sweden", "swe", "gen", "リーヴェン中将", null, null, 15, 25, 3, 1, 1),
  U("sweden", "swe", "gen", "カール12世", null, null, 15, 27, 3, 1, 1, { hq: true }),

  /* ===== ザクセン軍 中央（シューレンブルク指揮） ===== */
  // 第1線（高地の斜面、壕と拒馬の後方）
  ...saxBn("sax-garde-1", "ザクセン近衛連隊第1大隊", "近衛第1", 8, 11, { str: 5 }),
  ...saxBn("sax-kur-1", "選帝侯連隊第1大隊", "選帝侯第1", 12, 11),
  ...saxBn("sax-bei-1", "バイヒリンゲン連隊第1大隊", "バイヒリンゲン第1", 16, 11),
  ...saxBn("sax-kon-1", "王妃連隊第1大隊", "王妃第1", 20, 11),
  // 第2線
  ...saxBn("sax-garde-2", "ザクセン近衛連隊第2大隊", "近衛第2", 8, 9, { str: 5 }),
  ...saxBn("sax-steinau", "シュタイナウ連隊", "シュタイナウ", 12, 9),
  ...saxBn("sax-gortz", "ゲルツ連隊", "ゲルツ", 16, 9),
  ...saxBn("sax-pistoris", "ピストリス連隊", "ピストリス", 20, 9, { quality: 0 }),
  // 予備（野営地の手前）
  ...saxBn("sax-garde-3", "ザクセン近衛連隊第3大隊", "近衛第3", 9, 7, { str: 5 }),
  ...saxBn("sax-kur-2", "選帝侯連隊第2大隊", "選帝侯第2", 13, 7),
  ...saxBn("sax-bei-2", "バイヒリンゲン連隊第2大隊", "バイヒリンゲン第2", 17, 7),
  ...saxBn("sax-kon-2", "王妃連隊第2大隊", "王妃第2", 21, 7),
  /* ===== ザクセン軍 砲兵（クルキ高地） ===== */
  U("allied", "sax", "art", "重砲第1砲台（12ポンド砲）", null, null, 11, 8, 4, 1, 4),
  U("allied", "sax", "art", "重砲第2砲台（12ポンド砲）", null, null, 18, 8, 4, 1, 4),
  U("allied", "sax", "art", "連隊砲第1砲台", null, null, 8, 10, 3, 1, 4),
  U("allied", "sax", "art", "連隊砲第2砲台", null, null, 15, 10, 3, 1, 4),
  U("allied", "sax", "art", "連隊砲第3砲台", null, null, 21, 10, 3, 1, 4),
  U("allied", "sax", "gen", "シューレンブルク中将", null, null, 15, 8, 3, 1, 4),
  /* ===== ザクセン軍 右翼騎兵（フレミング、ココト前面） ===== */
  U("allied", "sax", "cav", "右翼騎兵第1戦隊", "cav-sax-r", "右翼騎兵（フレミング）", 1, 12, 4, 1, 4),
  U("allied", "sax", "cav", "右翼騎兵第2戦隊", "cav-sax-r", "右翼騎兵（フレミング）", 2, 12, 4, 1, 4),
  U("allied", "sax", "cav", "右翼騎兵第3戦隊", "cav-sax-r", "右翼騎兵（フレミング）", 3, 12, 4, 1, 4),
  U("allied", "sax", "cav", "右翼騎兵第4戦隊", "cav-sax-r", "右翼騎兵（フレミング）", 4, 12, 4, 1, 4),
  U("allied", "sax", "cav", "右翼騎兵第5戦隊", "cav-sax-r", "右翼騎兵（フレミング）", 1, 13, 4, 1, 4),
  U("allied", "sax", "cav", "右翼騎兵第6戦隊", "cav-sax-r", "右翼騎兵（フレミング）", 2, 13, 4, 1, 4),
  U("allied", "sax", "cav", "右翼騎兵第7戦隊", "cav-sax-r", "右翼騎兵（フレミング）", 3, 13, 4, 1, 4),
  U("allied", "sax", "gen", "フレミング中将", null, null, 5, 13, 3, 1, 4),
  /* ===== ザクセン軍 左翼騎兵（シュタイナウ、レブフ方面） ===== */
  U("allied", "sax", "cav", "左翼騎兵第1戦隊", "cav-sax-l", "左翼騎兵（シュタイナウ）", 25, 11, 4, 1, 4),
  U("allied", "sax", "cav", "左翼騎兵第2戦隊", "cav-sax-l", "左翼騎兵（シュタイナウ）", 26, 11, 4, 1, 4),
  U("allied", "sax", "cav", "左翼騎兵第3戦隊", "cav-sax-l", "左翼騎兵（シュタイナウ）", 27, 11, 4, 1, 4),
  U("allied", "sax", "cav", "左翼騎兵第4戦隊", "cav-sax-l", "左翼騎兵（シュタイナウ）", 28, 11, 4, 1, 4),
  U("allied", "sax", "cav", "左翼騎兵第5戦隊", "cav-sax-l", "左翼騎兵（シュタイナウ）", 25, 12, 4, 1, 4),
  U("allied", "sax", "cav", "左翼騎兵第6戦隊", "cav-sax-l", "左翼騎兵（シュタイナウ）", 26, 12, 4, 1, 4),
  U("allied", "sax", "cav", "左翼騎兵第7戦隊", "cav-sax-l", "左翼騎兵（シュタイナウ）", 27, 12, 4, 1, 4),
  U("allied", "sax", "gen", "シュタイナウ元帥", null, null, 26, 13, 3, 1, 4),
  /* ===== ザクセン軍 本営 ===== */
  U("allied", "sax", "gen", "アウグスト2世", null, null, 14, 4, 3, 1, 4, { hq: true }),

  /* ===== ポーランド王冠軍（ルボミルスキ指揮、会戦中にキイェ方面から到着） =====
     到着ターンは対局ごとに変わる（GAME_HOOKS.initState がシード付き乱数で決める）。
     ここでは進入目標ヘックス（enterCol/enterRow）だけを持ち、enterTurn は
     初期化時に決まる。歩兵大隊は col/row にも進入位置を持ち、守備位置とする。 */
  U("allied", "pol", "cav", "王冠軍フサリア第1旗隊", "cav-pol", "王冠軍（ルボミルスキ）", 1, 10, 5, 2, 4, { enterCol: 1, enterRow: 10 }),
  U("allied", "pol", "cav", "王冠軍フサリア第2旗隊", "cav-pol", "王冠軍（ルボミルスキ）", 1, 11, 5, 2, 4, { enterCol: 1, enterRow: 11 }),
  U("allied", "pol", "cav", "王冠軍フサリア第3旗隊", "cav-pol", "王冠軍（ルボミルスキ）", 1, 12, 5, 2, 4, { enterCol: 1, enterRow: 12 }),
  U("allied", "pol", "cav", "王冠軍騎兵第1旗隊", "cav-pol", "王冠軍（ルボミルスキ）", 0, 11, 4, 1, 4, { enterCol: 0, enterRow: 11 }),
  U("allied", "pol", "cav", "王冠軍騎兵第2旗隊", "cav-pol", "王冠軍（ルボミルスキ）", 1, 13, 4, 1, 4, { enterCol: 1, enterRow: 13 }),
  U("allied", "pol", "cav", "王冠軍騎兵第3旗隊", "cav-pol", "王冠軍（ルボミルスキ）", 0, 13, 4, 1, 4, { enterCol: 0, enterRow: 13 }),
  U("allied", "pol", "cav", "王冠軍騎兵第4旗隊", "cav-pol", "王冠軍（ルボミルスキ）", 1, 14, 4, 1, 4, { enterCol: 1, enterRow: 14 }),
  U("allied", "pol", "cav", "王冠軍騎兵第5旗隊", "cav-pol", "王冠軍（ルボミルスキ）", 0, 15, 4, 1, 4, { enterCol: 0, enterRow: 15 }),
  U("allied", "pol", "cav", "王冠軍騎兵第6旗隊", "cav-pol", "王冠軍（ルボミルスキ）", 1, 15, 4, 1, 4, { enterCol: 1, enterRow: 15 }),
  U("allied", "pol", "cav", "ワラキア軽騎兵旗隊", "cav-pol", "王冠軍（ルボミルスキ）", 0, 16, 3, 0, 4, { enterCol: 0, enterRow: 16 }),
  ...bn("allied", "pol", "pol-inf", "王冠軍歩兵大隊", "王冠軍歩兵", 3, 11, "MMMM",
    { str: 3, extra: { guard: true } }).map(u => Object.assign(u, { enterCol: u.col, enterRow: u.row })),
  U("allied", "pol", "art", "王冠軍砲兵隊（4門）", null, null, 1, 16, 2, 1, 4, { enterCol: 1, enterRow: 16 }),
  U("allied", "pol", "gen", "ルボミルスキ", null, null, 1, 13, 3, 1, 4, { enterCol: 1, enterRow: 13 }),
];

const LABELS = [
  { text: "クルキ高地", col: 15, row: 10, size: 20 },
  { text: "湿地の谷", col: 11, row: 15, size: 14 },
  { text: "ニダ川の湿原", col: 27, row: 18, size: 12 },
  { text: "クリッソウ", col: 20, row: 4, size: 15 },
  { text: "ココト", col: 2, row: 10, size: 12 },
  { text: "レブフ", col: 27, row: 12, size: 12 },
  { text: "キイェ（王冠軍の到来方向）", col: 4, row: 6, size: 11 },
  { text: "ボルチン", col: 9, row: 28, size: 13 },
  { text: "大森林", col: 23, row: 28, size: 14 },
  { text: "ハイダシェクの森", col: 5, row: 1, size: 13 },
  { text: "ピンチュフへの街道（連合軍の退路）", col: 14, row: 2, size: 11 },
  { text: "ヴィエルジビツァ", col: 22, row: 19, size: 11 },
];

const SCENARIO = {
  id: "kliszow-1702-tactical",
  title: "クリッソウ 1702・戦術級",
  subtitle: "1702年7月19日 — クルキ高地の攻防",
  version: "0.12",
  foeSide: "allied",
  topSide: "allied",
  rows: 30, cols: 30,
  maxTurns: 24,
  worldW: 1446, worldH: 1230,
  lsPrefix: "kliszowTactical",
  sideLabels: { sweden: "スウェーデン軍", foe: "ザクセン＝ポーランド連合軍" },
  // 画面の上＝史実の南（ハイダシェク方面）、右＝西（ニダ川）、下＝北（ボルチン）、
  // 左＝東（キイェ方面）。方位表示はこの対応で近似する。
  compassDirs: { normal: ["南", "西", "北", "東"], flipped: ["北", "東", "南", "西"] },
  map: MAP,
  terrain: TERRAIN,
  units: UNITS,
  labels: LABELS,
  worksChar: "o",
  worksChars: ["o"],
  breachRow: 12, // この行以下（row<=12）に達したスウェーデン歩兵は拒馬の線を突破したものとする
  holdLimitRow: 16, // 連合軍歩兵AIの反撃はこの行より下（湿地の谷側）へは出ない
  shockLabel: "連合軍",
  collapse: { threshold: 24, offset: 20, text: "⚠ 連合軍は総崩れとなった。兵はピンチュフへの街道に殺到し始める。" },
  hqRefuge: null,
  artGoal: null,
  smokeAt: { col: 11, row: 8 }, // クルキ高地の重砲台の砲煙
  flagFamilies: { swe: [0, 3, 5, 7], sax: [1, 4, 8, 10], pol: [2, 9, 11, 6] },
  orderSfx: { sweden: { sfx: "order", skipSquare: true }, allied: { sfx: "orderPl" } },
  order2Src: {
    column: "audio/order-column-allied.mp3?v=20261208-kliszow1",
    line: "audio/order-line-allied.mp3?v=20261208-kliszow1",
    square: "audio/order-square-allied.mp3?v=20261208-kliszow1",
  },
  assetVer: "20261208-kliszow1",
  theme: {
    treeFill: "rgba(96,125,78,0.9)", plainStroke: "rgba(148,138,88,0.4)",
    hillFill: "rgba(150,132,84,0.55)", hillShade: "rgba(110,96,58,0.35)",
    worksFill: "rgba(122,95,52,0.75)", worksHi: "rgba(146,118,66,0.8)",
    worksBandA: "rgba(122,95,52,0.50)", worksBandB: "rgba(150,120,68,0.55)",
    roadEdge: "rgba(160,145,105,0.9)", roadFill: "#f0e8d2",
  },
  texts: {
    columnFormNote: "射撃／白兵の戦闘力は半分",
    hqDeath: { title: "連合軍の勝利", text: "カール12世が戦死した。若き王の遠征はクリッソウの戦場で終わり、スウェーデン軍は北方へ退いていった。" },
    foeGone: "戦場に連合軍の中隊は残っていない。",
    sweGone: { title: "連合軍の勝利", text: "スウェーデン軍の攻撃はクルキ高地の前で潰えた。連合軍は陣地を守り切った。" },
  },
  /* 本作固有の設定 */
  escapeHexes: [[13, 0], [14, 0], [15, 0]], // ピンチュフへの街道の出口（上端）
  roadRow: 3, // この行以下（row<=3）に達したスウェーデン中隊は退路に到達したものとする
};
