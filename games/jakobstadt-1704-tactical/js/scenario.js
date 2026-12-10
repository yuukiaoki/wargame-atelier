"use strict";
/* ヤーコプシュタット 1704・戦術級 シナリオデータ（地図・編成）
   1704年7月26日（スウェーデン暦）、クールラントのヤーコプシュタット。
   レーヴェンハウプトのスウェーデン軍3,080とサピエハのリトアニア軍が、
   ダウガヴァ川南岸の町と野営地に布陣したヴィシニョヴィエツキと
   コルサクのロシア＝リトアニア連合軍（約11,000〜15,000）を攻撃した。
   盤面は画面の上が史実の北方（ダウガヴァ川の対岸）。スウェーデン軍は
   下端（南方）から現れ、上方の町と野営地を目指す。連合軍の退路は
   橋を渡った対岸のみ。史実の接近方向（スウェーデン軍は西方から）は
   盤面の都合で南方に置き換えた抽象化である。
   地形: . 平地 / r 街道 / V 村落（町） / w 林 / o 車陣（野営地） /
         m 湿地 / ~ ダウガヴァ川（進入不可） / B 橋
   設計の正本は docs/jakobstadt-1704-tactical-design.md。 */

const MAP = [
  "...................VVVV.......",
  "~~~~~~~~~~~~~~~~~~~~BB~~~~~~~~",
  "~~~~~~~~~~~~~~~~~~~~BB~~~~~~~~",
  "...................VVVVV......",
  "...............r..VVVVVVV.....",
  "...............r...VVVVV......",
  "..............rooooooooooo....",
  "..............rooooooooooo....",
  "..............ro.........o....",
  "..............r...............",
  "..............r...............",
  "..............r...............",
  "..............r...............",
  "..............r...............",
  "...ww.........r...............",
  "..wwww........r...............",
  "..wwww........r...........mm..",
  "...www........r.........mmm...",
  "..............r...........mmm.",
  "..............r.........w.....",
  "..............r...............",
  "......ww......r...............",
  "..............r...............",
  "..............r...............",
  "..............r...............",
  "..............r...............",
  "..............r...............",
  "..............r...............",
  ".www..........r..........www..",
  ".www..........r..........www..",
];

const TERRAIN = {
  ".": { name: "平地", cost: 2, def: 0, color: "#b7c184" },
  "r": { name: "街道", cost: 2, def: 0, color: "#e6dcbc" },
  "V": { name: "村落（町）", cost: 3, def: 1, color: "#cbb489" },
  "w": { name: "林", cost: 4, def: 1, color: "#5f7d4e" },
  "o": { name: "車陣（野営地）", cost: 3, def: 2, color: "#a8905f" },
  "m": { name: "湿地", cost: 4, def: 0, color: "#8a9a6b" },
  "~": { name: "ダウガヴァ川", cost: Infinity, def: 0, color: "#7d9dbd" },
  "B": { name: "橋", cost: 2, def: 0, color: "#9a7c52" },
};

/* ユニット定義ヘルパ（クリッソウ戦術級と同形式） */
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
const rusBn = (id, full, short, col, row, o) => bn("allied", "rus", id, full, short, col, row, "MMMM",
  Object.assign({ extra: { guard: true } }, o || {}));
const litBn = (id, full, short, col, row, o) => bn("allied", "lit", id, full, short, col, row, "MMMM",
  Object.assign({ str: 4, quality: 0, extra: { guard: true } }, o || {}));

const UNITS = [
  /* ===== スウェーデン軍 歩兵 第1線 ===== */
  ...sweBn("mej-1", "マイエルフェルト連隊第1大隊", "マイエルフェルト第1", 8, 23, { str: 5, quality: 2 }),
  ...sweBn("hal-1", "ヘルシンゲ連隊大隊", "ヘルシンゲ", 12, 23),
  ...sweBn("lew-1", "レーヴェンハウプト連隊大隊", "レーヴェンハウプト", 16, 23),
  ...sweBn("bjo-1", "ビョルネボリ連隊第1大隊", "ビョルネボリ第1", 20, 23),
  /* ===== スウェーデン軍 歩兵 第2線 ===== */
  ...sweBn("mej-2", "マイエルフェルト連隊第2大隊", "マイエルフェルト第2", 8, 25),
  ...sweBn("has-1", "ハストフェール連隊大隊", "ハストフェール", 12, 25),
  ...sweBn("pos-1", "ポッセ連隊大隊", "ポッセ", 16, 25),
  ...sweBn("bjo-2", "ビョルネボリ連隊第2大隊", "ビョルネボリ第2", 20, 25),
  /* ===== スウェーデン軍 右翼騎兵（西方） ===== */
  U("sweden", "swe", "cav", "オーボ胸甲騎兵連隊第1戦隊", "cav-swe-r", "右翼騎兵", 2, 22, 4, 1, 1),
  U("sweden", "swe", "cav", "オーボ胸甲騎兵連隊第2戦隊", "cav-swe-r", "右翼騎兵", 3, 22, 4, 1, 1),
  U("sweden", "swe", "cav", "オーボ胸甲騎兵連隊第3戦隊", "cav-swe-r", "右翼騎兵", 4, 22, 4, 1, 1),
  U("sweden", "swe", "cav", "オーボ胸甲騎兵連隊第4戦隊", "cav-swe-r", "右翼騎兵", 5, 22, 4, 1, 1),
  U("sweden", "swe", "cav", "スウェーデン貴族旗隊", "cav-swe-r", "右翼騎兵", 2, 24, 3, 2, 1),
  U("sweden", "swe", "cav", "エストニア貴族旗隊", "cav-swe-r", "右翼騎兵", 3, 24, 3, 1, 1),
  /* ===== スウェーデン軍 左翼騎兵（東方） ===== */
  U("sweden", "swe", "cav", "ニーラント胸甲騎兵連隊第1戦隊", "cav-swe-l", "左翼騎兵", 24, 22, 4, 1, 1),
  U("sweden", "swe", "cav", "ニーラント胸甲騎兵連隊第2戦隊", "cav-swe-l", "左翼騎兵", 25, 22, 4, 1, 1),
  U("sweden", "swe", "cav", "ヴェンネルステット竜騎兵連隊第1戦隊", "cav-swe-l", "左翼騎兵", 26, 22, 4, 1, 1),
  U("sweden", "swe", "cav", "ヴェンネルステット竜騎兵連隊第2戦隊", "cav-swe-l", "左翼騎兵", 27, 22, 4, 1, 1),
  U("sweden", "swe", "cav", "シュライターフェルト竜騎兵連隊戦隊", "cav-swe-l", "左翼騎兵", 26, 23, 4, 1, 1),
  U("sweden", "swe", "cav", "ローレント竜騎兵連隊戦隊", "cav-swe-l", "左翼騎兵", 27, 23, 4, 1, 1),
  /* ===== スウェーデン軍 砲兵・将軍・本営 ===== */
  U("sweden", "swe", "art", "王立砲兵隊第1砲台（8門）", null, null, 12, 24, 2, 1, 1),
  U("sweden", "swe", "art", "王立砲兵隊第2砲台（8門）", null, null, 17, 24, 2, 1, 1),
  U("sweden", "swe", "gen", "シュタッケルベリ大佐", null, null, 21, 24, 3, 1, 1),
  U("sweden", "swe", "gen", "レーヴェンハウプト少将", null, null, 14, 27, 3, 1, 1, { hq: true }),

  /* ===== サピエハのリトアニア軍（スウェーデン側、東方の別働隊） ===== */
  U("sweden", "sap", "cav", "サピエハ騎兵第1旗隊", "cav-sap", "サピエハ軍", 25, 25, 3, 0, 1),
  U("sweden", "sap", "cav", "サピエハ騎兵第2旗隊", "cav-sap", "サピエハ軍", 26, 25, 3, 0, 1),
  U("sweden", "sap", "cav", "サピエハ騎兵第3旗隊", "cav-sap", "サピエハ軍", 27, 25, 3, 0, 1),
  U("sweden", "sap", "cav", "サピエハ騎兵第4旗隊", "cav-sap", "サピエハ軍", 28, 25, 3, 0, 1),
  U("sweden", "sap", "cav", "サピエハ騎兵第5旗隊", "cav-sap", "サピエハ軍", 25, 26, 3, 0, 1),
  U("sweden", "sap", "cav", "サピエハ騎兵第6旗隊", "cav-sap", "サピエハ軍", 26, 26, 3, 0, 1),
  U("sweden", "sap", "cav", "サピエハ騎兵第7旗隊", "cav-sap", "サピエハ軍", 27, 26, 3, 0, 1),
  U("sweden", "sap", "cav", "サピエハ騎兵第8旗隊", "cav-sap", "サピエハ軍", 28, 26, 3, 0, 1),
  ...bn("sweden", "sap", "sap-inf", "ハンガリー歩兵大隊", "ハンガリー歩兵", 24, 27, "MMMM", { str: 3, quality: 0 }),
  U("sweden", "sap", "gen", "サピエハ", null, null, 29, 27, 3, 1, 1),

  /* ===== 連合軍 歩兵（第1線） ===== */
  ...litBn("lit-1", "リトアニア歩兵連隊第1大隊", "リトアニア歩兵第1", 4, 11),
  ...litBn("lit-2", "リトアニア歩兵連隊第2大隊", "リトアニア歩兵第2", 8, 11),
  ...rusBn("rus-nec", "ネチャーエフ・ストレリツィ連隊", "ネチャーエフ", 12, 11, { quality: 0, str: 5 }),
  ...rusBn("rus-pro", "プロトポポフ・ストレリツィ連隊", "プロトポポフ", 16, 11, { quality: 0, str: 5 }),
  ...litBn("lit-3", "リトアニア歩兵連隊第3大隊", "リトアニア歩兵第3", 20, 11),
  /* 野営地の守備隊（車陣の前面。ラーゲルの死守を担う） */
  ...litBn("lit-4", "リトアニア歩兵連隊第4大隊", "リトアニア歩兵第4", 20, 9),
  /* ===== 連合軍 砲兵（野営地の前面） ===== */
  U("allied", "lit", "art", "リトアニア砲兵隊", null, null, 7, 9, 2, 1, 4),
  U("allied", "rus", "art", "ロシア砲兵隊第1砲台", null, null, 13, 9, 3, 1, 4),
  U("allied", "rus", "art", "ロシア砲兵隊第2砲台", null, null, 18, 9, 3, 1, 4),
  /* ===== リトアニア軍騎兵（ヴィシニョヴィエツキ） ===== */
  U("allied", "lit", "cav", "装甲騎兵第1旗隊", "cav-lit-w", "西方騎兵（オギニスキ）", 1, 10, 4, 1, 4),
  U("allied", "lit", "cav", "装甲騎兵第2旗隊", "cav-lit-w", "西方騎兵（オギニスキ）", 2, 10, 4, 1, 4),
  U("allied", "lit", "cav", "装甲騎兵第3旗隊", "cav-lit-w", "西方騎兵（オギニスキ）", 3, 10, 4, 1, 4),
  U("allied", "lit", "cav", "コサック式軽騎兵第1旗隊", "cav-lit-w", "西方騎兵（オギニスキ）", 1, 11, 3, 0, 4),
  U("allied", "lit", "cav", "コサック式軽騎兵第2旗隊", "cav-lit-w", "西方騎兵（オギニスキ）", 2, 11, 3, 0, 4),
  U("allied", "lit", "cav", "コサック式軽騎兵第3旗隊", "cav-lit-w", "西方騎兵（オギニスキ）", 3, 11, 3, 0, 4),
  U("allied", "lit", "cav", "フサリア第1旗隊", "cav-lit-c", "中央予備騎兵", 5, 13, 5, 2, 4),
  U("allied", "lit", "cav", "フサリア第2旗隊", "cav-lit-c", "中央予備騎兵", 6, 13, 5, 2, 4),
  U("allied", "lit", "cav", "フサリア第3旗隊", "cav-lit-c", "中央予備騎兵", 7, 13, 5, 2, 4),
  U("allied", "lit", "cav", "リトアニア竜騎兵第1旗隊", "cav-lit-c", "中央予備騎兵", 9, 13, 4, 1, 4),
  U("allied", "lit", "cav", "リトアニア竜騎兵第2旗隊", "cav-lit-c", "中央予備騎兵", 10, 13, 4, 1, 4),
  U("allied", "lit", "cav", "リトアニア竜騎兵第3旗隊", "cav-lit-c", "中央予備騎兵", 11, 13, 4, 1, 4),
  U("allied", "lit", "cav", "装甲騎兵第4旗隊", "cav-lit-c", "中央予備騎兵", 13, 13, 4, 1, 4),
  U("allied", "lit", "cav", "装甲騎兵第5旗隊", "cav-lit-c", "中央予備騎兵", 14, 13, 4, 1, 4),
  U("allied", "lit", "cav", "装甲騎兵第6旗隊", "cav-lit-c", "中央予備騎兵", 15, 13, 4, 1, 4),
  U("allied", "lit", "cav", "コサック式軽騎兵第4旗隊", "cav-lit-c", "中央予備騎兵", 17, 13, 3, 0, 4),
  U("allied", "lit", "cav", "コサック式軽騎兵第5旗隊", "cav-lit-c", "中央予備騎兵", 18, 13, 3, 0, 4),
  U("allied", "lit", "cav", "コサック式軽騎兵第6旗隊", "cav-lit-c", "中央予備騎兵", 19, 13, 3, 0, 4),
  /* ===== ロシア軍騎兵（コルサク、東方） ===== */
  U("allied", "rus", "cav", "スモレンスク貴族騎兵連隊第1戦隊", "cav-rus", "ロシア騎兵（コルサク）", 25, 10, 4, 1, 4),
  U("allied", "rus", "cav", "スモレンスク貴族騎兵連隊第2戦隊", "cav-rus", "ロシア騎兵（コルサク）", 26, 10, 4, 1, 4),
  U("allied", "rus", "cav", "スモレンスク・レイタル連隊第1戦隊", "cav-rus", "ロシア騎兵（コルサク）", 27, 10, 4, 0, 4),
  U("allied", "rus", "cav", "スモレンスク・レイタル連隊第2戦隊", "cav-rus", "ロシア騎兵（コルサク）", 28, 10, 4, 0, 4),
  U("allied", "rus", "cav", "スモレンスク竜騎兵連隊第1戦隊", "cav-rus", "ロシア騎兵（コルサク）", 25, 12, 4, 0, 4),
  U("allied", "rus", "cav", "スモレンスク竜騎兵連隊第2戦隊", "cav-rus", "ロシア騎兵（コルサク）", 26, 12, 4, 0, 4),
  U("allied", "rus", "cav", "スホーチン竜騎兵連隊第1戦隊", "cav-rus", "ロシア騎兵（コルサク）", 27, 12, 4, 1, 4),
  U("allied", "rus", "cav", "スホーチン竜騎兵連隊第2戦隊", "cav-rus", "ロシア騎兵（コルサク）", 28, 12, 4, 1, 4),
  /* ===== 連合軍 将軍・本営 ===== */
  U("allied", "lit", "gen", "オギニスキ", null, null, 4, 12, 3, 1, 4),
  U("allied", "rus", "gen", "コルサク少将", null, null, 24, 9, 3, 1, 4),
  U("allied", "lit", "gen", "ヴィシニョヴィエツキ大ヘトマン", null, null, 19, 7, 3, 1, 4, { hq: true }),
];

const LABELS = [
  { text: "ヤーコプシュタット", col: 21, row: 4, size: 17 },
  { text: "ダウガヴァ川", col: 7, row: 1, size: 14 },
  { text: "クルストピルス", col: 20, row: 0, size: 11 },
  { text: "橋", col: 22, row: 2, size: 11 },
  { text: "連合軍の野営地（車陣）", col: 20, row: 8, size: 12 },
  { text: "対岸（連合軍の退路）", col: 10, row: 0, size: 11 },
  { text: "西の森", col: 3, row: 17, size: 12 },
  { text: "湿地", col: 27, row: 19, size: 11 },
  { text: "ミータウ方面", col: 8, row: 28, size: 11 },
];

const SCENARIO = {
  id: "jakobstadt-1704-tactical",
  title: "ヤーコプシュタット 1704・戦術級",
  subtitle: "1704年7月26日 — ダウガヴァ川の野営地をめぐる戦い",
  version: "0.11",
  foeSide: "allied",
  topSide: "allied",
  rows: 30, cols: 30,
  maxTurns: 20,
  worldW: 1446, worldH: 1230,
  lsPrefix: "jakobstadtTactical",
  sideLabels: { sweden: "スウェーデン軍", foe: "ロシア＝リトアニア連合軍" },
  // 画面の上＝史実の北（ダウガヴァ川の対岸）、右＝東、下＝南（ミータウ方面）、
  // 左＝西。方位表示はこの対応で正確に対応する。
  compassDirs: { normal: ["北", "東", "南", "西"], flipped: ["南", "西", "北", "東"] },
  map: MAP,
  terrain: TERRAIN,
  units: UNITS,
  labels: LABELS,
  worksChar: "o",
  worksChars: ["o"],
  breachRow: 10, // この行以下（row<=10）に達したスウェーデン歩兵は連合軍の戦列を突破したものとする
  holdLimitRow: 16, // 連合軍歩兵AIの反撃はこの行より下（南）へは出ない
  shockLabel: "連合軍",
  collapse: { threshold: 17, offset: 11, text: "⚠ 連合軍は総崩れとなった。兵は橋と野営地へ殺到し始める。" },
  hqRefuge: { col: 20, row: 0 }, // ヴィシニョヴィエツキが退く先（橋を渡った対岸）
  artGoal: null,
  smokeAt: null,
  flagFamilies: { swe: [0, 3, 5, 7], sap: [6, 2, 11, 9], rus: [1, 4, 8, 10], lit: [2, 9, 11, 6] },
  orderSfx: { sweden: { sfx: "order", skipSquare: true }, allied: { sfx: "orderPl" } },
  order2Src: {
    column: "audio/order-column-allied.mp3?v=20261210-jakobstadt1",
    line: "audio/order-line-allied.mp3?v=20261210-jakobstadt1",
    square: "audio/order-square-allied.mp3?v=20261210-jakobstadt1",
  },
  assetVer: "20261210-jakobstadt1",
  theme: {
    treeFill: "rgba(96,125,78,0.9)", plainStroke: "rgba(148,138,88,0.4)",
    hillFill: "rgba(150,132,84,0.55)", hillShade: "rgba(110,96,58,0.35)",
    worksFill: "rgba(122,95,52,0.75)", worksHi: "rgba(146,118,66,0.8)",
    worksBandA: "rgba(122,95,52,0.50)", worksBandB: "rgba(150,120,68,0.55)",
    roadEdge: "rgba(160,145,105,0.9)", roadFill: "#f0e8d2",
  },
  texts: {
    columnFormNote: "射撃／白兵の戦闘力は半分",
    hqDeath: { title: "連合軍の勝利", text: "レーヴェンハウプトが戦死した。クールラントのスウェーデン軍は指揮官を失い、ミータウへ退いていった。" },
    foeGone: "戦場に連合軍の中隊は残っていない。",
    sweGone: { title: "連合軍の勝利", text: "スウェーデン軍の攻撃は野営地の前で潰えた。連合軍は陣地を守り切った。" },
  },
  /* 本作固有の設定 */
  escapeHexes: [[20, 0], [21, 0]], // ダウガヴァ川対岸の出口（上端）
  bridgeHexes: [[20, 1], [21, 1], [20, 2], [21, 2]], // ヤーコプシュタットの橋
  sunsetTurn: 17, // このターンから西日が連合軍の目を射す（連合軍歩兵の射撃-1）
};
