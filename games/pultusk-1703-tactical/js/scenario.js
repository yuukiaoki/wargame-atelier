"use strict";
/* プウトゥスク 1703・戦術級 シナリオデータ（地図・編成）
   1703年5月1日、ポーランドのプウトゥスク。カール12世のスウェーデン軍は
   歩兵・砲兵を置いて騎兵のみ約3,000騎で夜間の湿地を抜け、町の西方の稜線に
   2線で布陣するシュタイナウのザクセン軍を奇襲した（ライン初の純騎兵戦）。
   盤面は画面の上が史実の北方（ナレフ川の対岸）。スウェーデン軍は下端
   （南方の湿地帯）から現れ、上方の町と東の橋を目指す。連合軍の退路は
   橋を渡った対岸の出口のみ。
   地形: . 平地 / r 街道 / V 村落（町） / w 林 / h 稜線（丘陵） / m 湿地 /
         ~ ナレフ川（進入不可） / B 橋
   設計の正本は docs/pultusk-1703-tactical-design.md。 */

const MAP = [
  "....w..........w....rr....w...",
  "..w.....w...........rr......w.",
  "......w.....w.......rr..w.....",
  "..w..........w......rr.....w..",
  "~~~~~~~~~~~~~~~~~~~~BB~~~~~~~~",
  "~~~~~~~~~~~~~~~~~~~~BB~~~~~~~~",
  "...........VVVVVV..Vrr........",
  "..........VVVVrVVV..rr........",
  "..........VVVVrrrrrrrr........",
  "..........VVVVrVVV............",
  "...........VVVrVV.............",
  "..hhhh........r...............",
  ".hhhhhhhhhhh..r...............",
  "..hhhhhhhhhh..r...............",
  ".hhhhhhhhhh...r...............",
  ".hhhhhhhhhhh..r...............",
  "..hhhhhhhhh...r...............",
  "..w...........r......w........",
  "......w.......r..........w....",
  "..w...........r....w..........",
  "...........w..r.........mm....",
  "......w.......r...............",
  "..mm..........r......mm.......",
  "..mmmm....w...r....mmmm.......",
  "mmmmmmmm.........mmmmmm..mmm..",
  "mmmmmm............mmmm...mmm..",
  "mmmmm......w.......mmm........",
  "..mmmm.....w....mmmm......w...",
  "....mmmm........mmmm....w.....",
  ".....mmmmmm..mmmmmm...........",
];

const TERRAIN = {
  ".": { name: "平地", cost: 2, def: 0, color: "#b7c184" },
  "r": { name: "街道", cost: 2, def: 0, color: "#e6dcbc" },
  "V": { name: "村落（町）", cost: 3, def: 1, color: "#cbb489" },
  "w": { name: "林", cost: 4, def: 1, color: "#5f7d4e" },
  "h": { name: "稜線", cost: 3, def: 1, color: "#bfb183" },
  "m": { name: "湿地", cost: 4, def: 0, color: "#8a9a6b" },
  "~": { name: "ナレフ川", cost: Infinity, def: 0, color: "#7d9dbd" },
  "B": { name: "橋", cost: 2, def: 0, color: "#9a7c52" },
};

/* ユニット定義ヘルパ（クリッソウ戦術級と同形式） */
function U(side, nation, type, name, bn, bnName, col, row, str, quality, face, extra) {
  return Object.assign({ side, nation, type, name, bn, bnName, col, row, str, quality, face }, extra || {});
}

const UNITS = [
  /* ===== スウェーデン軍 先鋒（ブフヴァルトの竜騎兵） ===== */
  U("sweden", "swe", "cav", "ブフヴァルト竜騎兵連隊第1戦隊", "cav-swe-v", "先鋒（ブフヴァルト）", 13, 21, 4, 1, 1, { flank: true }),
  U("sweden", "swe", "cav", "ブフヴァルト竜騎兵連隊第2戦隊", "cav-swe-v", "先鋒（ブフヴァルト）", 14, 21, 4, 1, 1, { flank: true }),
  U("sweden", "swe", "cav", "ブフヴァルト竜騎兵連隊第3戦隊", "cav-swe-v", "先鋒（ブフヴァルト）", 15, 21, 4, 1, 1, { flank: true }),
  U("sweden", "swe", "cav", "ブフヴァルト大佐", null, null, 14, 22, 3, 1, 1, { general: true }),
  /* ===== スウェーデン軍 本隊 第1線（近衛・王立連隊） ===== */
  U("sweden", "swe", "cav", "王立竜騎兵連隊第1戦隊", "cav-swe-c", "本隊（カール12世）", 10, 24, 4, 1, 1),
  U("sweden", "swe", "cav", "近衛騎兵連隊第1戦隊", "cav-swe-c", "本隊（カール12世）", 11, 24, 4, 1, 1),
  U("sweden", "swe", "cav", "近衛騎兵連隊第2戦隊", "cav-swe-c", "本隊（カール12世）", 12, 24, 4, 1, 1),
  U("sweden", "swe", "cav", "近衛騎兵隊（ドラバント）", "cav-swe-c", "本隊（カール12世）", 13, 24, 5, 2, 1),
  U("sweden", "swe", "cav", "近衛騎兵連隊第3戦隊", "cav-swe-c", "本隊（カール12世）", 14, 24, 4, 1, 1),
  U("sweden", "swe", "cav", "王立竜騎兵連隊第2戦隊", "cav-swe-c", "本隊（カール12世）", 15, 24, 4, 1, 1),
  /* ===== スウェーデン軍 本隊 第2線・予備（リッデルヒエルム） ===== */
  U("sweden", "swe", "cav", "竜騎兵連隊第1戦隊", "cav-swe-r", "予備（リッデルヒエルム）", 11, 25, 4, 1, 1),
  U("sweden", "swe", "cav", "竜騎兵連隊第2戦隊", "cav-swe-r", "予備（リッデルヒエルム）", 12, 25, 4, 1, 1),
  U("sweden", "swe", "cav", "騎兵連隊第1戦隊", "cav-swe-r", "予備（リッデルヒエルム）", 14, 25, 4, 1, 1),
  U("sweden", "swe", "cav", "騎兵連隊第2戦隊", "cav-swe-r", "予備（リッデルヒエルム）", 15, 25, 4, 1, 1),
  U("sweden", "swe", "cav", "リッデルヒエルム少将", null, null, 12, 26, 3, 1, 1, { general: true }),
  U("sweden", "swe", "gen", "カール12世", null, null, 13, 26, 3, 1, 1, { hq: true }),

  /* ===== ザクセン軍 第1線（ボイスト、稜線の前面） ===== */
  U("allied", "sax", "cav", "近衛騎兵連隊第1戦隊", "cav-sax-1", "第1線（ボイスト）", 3, 15, 5, 1, 4),
  U("allied", "sax", "cav", "近衛騎兵連隊第2戦隊", "cav-sax-1", "第1線（ボイスト）", 4, 15, 5, 1, 4),
  U("allied", "sax", "cav", "胸甲騎兵連隊第1戦隊", "cav-sax-1", "第1線（ボイスト）", 5, 15, 4, 1, 4),
  U("allied", "sax", "cav", "胸甲騎兵連隊第2戦隊", "cav-sax-1", "第1線（ボイスト）", 6, 15, 4, 1, 4),
  U("allied", "sax", "cav", "胸甲騎兵連隊第3戦隊", "cav-sax-1", "第1線（ボイスト）", 7, 15, 4, 1, 4),
  U("allied", "sax", "cav", "胸甲騎兵連隊第4戦隊", "cav-sax-1", "第1線（ボイスト）", 8, 15, 4, 1, 4),
  U("allied", "sax", "cav", "竜騎兵連隊第1戦隊", "cav-sax-1", "第1線（ボイスト）", 9, 15, 4, 1, 4),
  U("allied", "sax", "cav", "竜騎兵連隊第2戦隊", "cav-sax-1", "第1線（ボイスト）", 10, 15, 4, 1, 4),
  U("allied", "sax", "cav", "ボイスト中将", null, null, 8, 14, 3, 1, 4, { general: true }),
  /* ===== ザクセン軍 第2線（シューレンブルク、稜線） ===== */
  U("allied", "sax", "cav", "騎兵連隊第1戦隊", "cav-sax-2", "第2線（シューレンブルク）", 4, 13, 4, 1, 4),
  U("allied", "sax", "cav", "騎兵連隊第2戦隊", "cav-sax-2", "第2線（シューレンブルク）", 5, 13, 4, 1, 4),
  U("allied", "sax", "cav", "騎兵連隊第3戦隊", "cav-sax-2", "第2線（シューレンブルク）", 6, 13, 4, 1, 4),
  U("allied", "sax", "cav", "騎兵連隊第4戦隊", "cav-sax-2", "第2線（シューレンブルク）", 7, 13, 4, 1, 4),
  U("allied", "sax", "cav", "予備騎兵連隊第1戦隊", "cav-sax-2", "第2線（シューレンブルク）", 8, 13, 4, 0, 4),
  U("allied", "sax", "cav", "予備騎兵連隊第2戦隊", "cav-sax-2", "第2線（シューレンブルク）", 9, 13, 4, 0, 4),
  U("allied", "sax", "cav", "シューレンブルク少将", null, null, 5, 12, 3, 1, 4, { general: true }),
  U("allied", "sax", "gen", "シュタイナウ元帥", null, null, 8, 11, 3, 1, 4, { hq: true }),
  /* ===== ポーランド＝リトアニア補助騎兵（東側面） ===== */
  U("allied", "pol", "cav", "補助騎兵第1旗隊", "cav-pol", "補助騎兵", 18, 14, 3, 0, 4),
  U("allied", "pol", "cav", "補助騎兵第2旗隊", "cav-pol", "補助騎兵", 19, 14, 3, 0, 4),
  U("allied", "pol", "cav", "補助騎兵第3旗隊", "cav-pol", "補助騎兵", 20, 14, 3, 0, 4),
  U("allied", "pol", "cav", "補助騎兵第4旗隊", "cav-pol", "補助騎兵", 18, 16, 3, 0, 4),
  U("allied", "pol", "cav", "補助騎兵第5旗隊", "cav-pol", "補助騎兵", 19, 16, 3, 0, 4),
  U("allied", "pol", "cav", "補助騎兵第6旗隊", "cav-pol", "補助騎兵", 20, 16, 3, 0, 4),
];

const LABELS = [
  { text: "プウトゥスク", col: 13, row: 8, size: 19 },
  { text: "ナレフ川", col: 6, row: 4, size: 14 },
  { text: "東の橋", col: 22, row: 3, size: 12 },
  { text: "水車小屋", col: 18, row: 6, size: 11 },
  { text: "対岸（連合軍の退路）", col: 24, row: 1, size: 11 },
  { text: "ザクセン軍の稜線", col: 5, row: 17, size: 13 },
  { text: "湿地帯（夜間の通過路）", col: 7, row: 28, size: 12 },
  { text: "ワルシャワ方面", col: 24, row: 28, size: 11 },
];

const SCENARIO = {
  id: "pultusk-1703-tactical",
  title: "プウトゥスク 1703・戦術級",
  subtitle: "1703年5月1日 — ナレフ川の橋をめぐる騎兵戦",
  version: "0.12",
  foeSide: "allied",
  topSide: "allied",
  rows: 30, cols: 30,
  maxTurns: 16,
  worldW: 1446, worldH: 1230,
  lsPrefix: "pultuskTactical",
  sideLabels: { sweden: "スウェーデン軍", foe: "ザクセン＝リトアニア連合軍" },
  // 画面の上＝史実の北（ナレフ川の対岸）、右＝東、下＝南（ワルシャワ方面）、
  // 左＝西。方位表示はこの対応で正確に対応する。
  compassDirs: { normal: ["北", "東", "南", "西"], flipped: ["南", "西", "北", "東"] },
  map: MAP,
  terrain: TERRAIN,
  units: UNITS,
  labels: LABELS,
  worksChar: "o",
  worksChars: ["o"],
  breachRow: 10, // 本作では歩兵がいないため突破の判定には使われない（町への突入は game.js 側で判定）
  holdLimitRow: 16, // 本作では歩兵がいないため未使用
  shockLabel: "連合軍",
  collapse: { threshold: 14, offset: 9, text: "⚠ 連合軍は総崩れとなった。兵はナレフ川の橋へ殺到し始める。" },
  hqRefuge: { col: 20, row: 1 }, // シュタイナウが退く先（橋を渡った対岸）
  artGoal: null,
  smokeAt: null, // 砲兵がいないため砲煙は出ない
  flagFamilies: { swe: [0, 3, 5, 7], sax: [1, 4, 8, 10], pol: [2, 9, 11, 6] },
  orderSfx: { sweden: { sfx: "order", skipSquare: true }, allied: { sfx: "orderPl" } },
  order2Src: {
    column: "audio/order-column-allied.mp3?v=20261209-pultusk1",
    line: "audio/order-line-allied.mp3?v=20261209-pultusk1",
    square: "audio/order-square-allied.mp3?v=20261209-pultusk1",
  },
  assetVer: "20261209-pultusk1",
  theme: {
    treeFill: "rgba(96,125,78,0.9)", plainStroke: "rgba(148,138,88,0.4)",
    hillFill: "rgba(150,132,84,0.55)", hillShade: "rgba(110,96,58,0.35)",
    worksFill: "rgba(122,95,52,0.75)", worksHi: "rgba(146,118,66,0.8)",
    worksBandA: "rgba(122,95,52,0.50)", worksBandB: "rgba(150,120,68,0.55)",
    roadEdge: "rgba(160,145,105,0.9)", roadFill: "#f0e8d2",
  },
  texts: {
    columnFormNote: "射撃／白兵の戦闘力は半分",
    hqDeath: { title: "連合軍の勝利", text: "カール12世が戦死した。若き王の遠征はプウトゥスクの橋のたもとで終わり、スウェーデン軍はワルシャワへ退いていった。" },
    foeGone: "戦場に連合軍の中隊は残っていない。",
    sweGone: { title: "連合軍の勝利", text: "スウェーデン軍の攻撃は稜線の前で潰えた。連合軍は陣地を守り切った。" },
  },
  /* 本作固有の設定 */
  escapeHexes: [[20, 0], [21, 0]], // ナレフ川対岸の出口（上端）
  bridgeHexes: [[20, 4], [21, 4], [20, 5], [21, 5]], // ナレフ川南腕の橋
};
