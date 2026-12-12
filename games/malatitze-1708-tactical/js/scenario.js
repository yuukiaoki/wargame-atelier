"use strict";
/* マラティツェ 1708・戦術級 シナリオデータ（地図・編成）
   1708年8月31日（スウェーデン暦）、現ベラルーシのマラティツェ
   （ドブロエ）付近。ピョートル大帝の本軍はドブロエに宿営し、前面を
   ベラヤ・ナトパ川とチェルナヤ・ナトパ川に挟まれた大湿地帯に守られて
   いた。その南縁に宿営するスウェーデン軍の前衛（ロース少将の
   約4,000〜5,000）は本軍から孤立していた。夜間に湿地を渡った
   ゴリツィン公の攻撃隊（歩兵9,000＋騎兵4,000）が、午前7時、朝霧の
   中でスウェーデン軍右翼の2個連隊を襲った。
   盤面は史実の方位どおり北を上にして表示する。画面の上端＝北
   （ドブロエ、ロシア軍の宿営と退路）、下端＝南（スウェーデン軍本営）、
   右端＝東。
   地形: . 平地 / r 街道（土手道） / V 村落 / w 林 / m 湿地 /
         f ナトパ川（渡河可能） / c 野営地
   設計の正本は docs/malatitze-1708-tactical-design.md。
   編成の主典拠は Konstam『Poltava 1709』の戦役章（両軍の兵力と経過）。 */

const MAP = [
  "..............rrr.............",
  "...........cccrrrccc..........",
  "...........cccrrrccc..........",
  "...ww.........rrr.......ww....",
  "......mmmm....rrr...mmmm......",
  "mmmmmmmmfffmmmrrrmmmmffmmmmmmm",
  "mmmmmffmmmmmmmmmmmwwmmmmmmmmmm",
  "mmmmmmmmmmmmffrrrmmmmmmmffmmmm",
  "mmm...mmmmmmmmmmmmmfffmmmmmmmm",
  "mmmmmmmmmfffmmrrrmmmmmmmmmmmmm",
  "mmmm...mmmmmmmrrrmmmmmm...mmmm",
  "......mm......rrr...ww........",
  "..ww..........rrr.......www...",
  "........ww....rrr.............",
  "..............rrr.............",
  "..............rrr.....VV......",
  "..............rrr.....VV......",
  "..............rrr.cccccccc....",
  "..............rrr.cccccccc....",
  "..............rrr..cccccc.....",
  ".....ww.......rrr.......ww....",
  "..............rrr.............",
  "..........ww..rrr.............",
  "..............rrr.............",
  "..............rrr...www.......",
  "..............rrr.............",
  "...ww.........rrr.............",
  "..........ccccrrrcccc.........",
  "..........ccccrrrcccc.........",
  "..........ccccrrrcccc.........",
];

const TERRAIN = {
  ".": { name: "平地", cost: 2, def: 0, color: "#b7c184" },
  "r": { name: "街道（土手道）", cost: 2, def: 0, color: "#e6dcbc" },
  "V": { name: "村落（マラティツェ）", cost: 3, def: 1, color: "#cbb489" },
  "w": { name: "林", cost: 3, def: 1, color: "#5f7d4e" },
  "m": { name: "湿地", cost: 4, def: 0, color: "#8a9a6b" },
  "f": { name: "ナトパ川（渡河可能）", cost: 6, def: 0, color: "#7d9dbd" },
  "c": { name: "野営地", cost: 3, def: 0, color: "#c2a878" },
};

/* ユニット定義ヘルパ（シリーズ共通形式） */
function U(side, nation, type, name, bn, bnName, col, row, str, quality, face, extra) {
  return Object.assign({ side, nation, type, name, bn, bnName, col, row, str, quality, face }, extra || {});
}
/* 歩兵大隊：大隊長（戦力2）＋中隊。pattern は中隊の兵種列（M=銃兵, P=パイク） */
function bn(side, nation, id, full, short, col, row, pattern, o) {
  o = o || {};
  const face = side === "sweden" ? 1 : 4;
  const b = [U(side, nation, "cmd", `${full}大隊長`, id, full, col, row, 2, 1, face, o.extra)];
  pattern.split("").forEach((p, i) => {
    b.push(U(side, nation, p === "P" ? "pike" : "mus", `${short}第${i + 1}中隊`, id, full,
      col + i + 1, row, o.str || 4, o.quality != null ? o.quality : 1, face, o.extra));
  });
  return b;
}
/* スウェーデン歩兵大隊（パイク比率1/3＝MMPP） */
const sweBn = (id, full, short, col, row, o) => bn("sweden", "swe", id, full, short, col, row, "MMPP", o || {});
/* ロシア歩兵大隊（銃兵のみ。パイクは最大で1/5のため中隊単位では置かない） */
const rusBn = (id, full, short, col, row, o) => bn("russia", "rus", id, full, short, col, row, "MMM", o || {});

const UNITS = [
  /* ===== スウェーデン軍 ロース隊（盤上開始。野営地に展開） =====
     第1・第2大隊は襲撃を受けた右翼の2個連隊。夜明けの奇襲で
     隊形の乱れ2を抱える（surprise）。他の歩兵大隊は乱れ1（alarm） */
  ...sweBn("roos-1", "ロース隊第1大隊", "ロース隊第1", 19, 14, { extra: { surprise: true, startLine: true, vanguard: true } }),
  ...sweBn("roos-2", "ロース隊第2大隊", "ロース隊第2", 24, 15, { extra: { surprise: true, startLine: true, vanguard: true } }),
  ...sweBn("roos-3", "ロース隊第3大隊", "ロース隊第3", 18, 17, { extra: { alarm: true, startLine: true, vanguard: true } }),
  ...sweBn("roos-4", "ロース隊第4大隊", "ロース隊第4", 19, 19, { extra: { alarm: true, startLine: true, vanguard: true } }),
  ...sweBn("roos-5", "ロース隊第5大隊", "ロース隊第5", 9, 16, { extra: { alarm: true, startLine: true, vanguard: true } }),
  U("sweden", "swe", "gen", "カール・グスタフ・ロース少将", null, null, 21, 18, 3, 2, 1),
  U("sweden", "swe", "cav", "ロース隊騎兵第1戦隊", "roos-cav", "ロース隊騎兵", 18, 13, 3, 1, 1, { vanguard: true }),
  U("sweden", "swe", "cav", "ロース隊騎兵第2戦隊", "roos-cav", "ロース隊騎兵", 17, 15, 3, 1, 1, { vanguard: true }),
  U("sweden", "swe", "cav", "ロース隊騎兵第3戦隊", "roos-cav", "ロース隊騎兵", 12, 14, 3, 1, 1, { vanguard: true }),

  /* ===== スウェーデン軍 本営（盤上開始） ===== */
  U("sweden", "swe", "gen", "カール12世", null, null, 13, 28, 3, 2, 1, { hq: true }),
  U("sweden", "swe", "cav", "ドラバント近衛騎兵中隊", null, null, 12, 27, 5, 2, 1),
  U("sweden", "swe", "art", "王立砲兵隊", null, null, 18, 27, 3, 1, 1),

  /* ===== スウェーデン軍 増援（南端の本営側から順次到着） =====
     col/row は盤外待機中の仮位置（予備大隊の自動選定に影響しないよう
     前方に置く）。enterCol/enterRow が実際の進入位置 */
  ...sweBn("main-1", "本隊増援第1大隊", "増援第1", 6, 17, {})
    .map(u => Object.assign(u, { enterTurn: 2, enterCol: 12, enterRow: 29 })),
  ...sweBn("main-2", "本隊増援第2大隊", "増援第2", 6, 15, {})
    .map(u => Object.assign(u, { enterTurn: 3, enterCol: 15, enterRow: 29 })),
  U("sweden", "swe", "cav", "増援騎兵第1戦隊", "main-cav", "本隊増援騎兵", 11, 15, 4, 1, 1, { enterTurn: 3, enterCol: 17, enterRow: 29 }),
  U("sweden", "swe", "cav", "増援騎兵第2戦隊", "main-cav", "本隊増援騎兵", 12, 15, 4, 1, 1, { enterTurn: 3, enterCol: 18, enterRow: 29 }),
  ...sweBn("guard-1", "近衛歩兵連隊大隊", "近衛", 2, 18, { str: 5, quality: 2 })
    .map(u => Object.assign(u, { enterTurn: 4, enterCol: 13, enterRow: 29 })),
  U("sweden", "swe", "cav", "増援騎兵第3戦隊", "main-cav", "本隊増援騎兵", 11, 18, 4, 1, 1, { enterTurn: 5, enterCol: 16, enterRow: 29 }),
  U("sweden", "swe", "cav", "増援騎兵第4戦隊", "main-cav", "本隊増援騎兵", 12, 18, 4, 1, 1, { enterTurn: 5, enterCol: 17, enterRow: 29 }),
  ...sweBn("main-3", "本隊増援第3大隊", "増援第3", 2, 16, {})
    .map(u => Object.assign(u, { enterTurn: 6, enterCol: 14, enterRow: 29 })),

  /* ===== ロシア軍 第1波（盤上開始。湿地を渡り終え、ロース隊の
     野営地の縁に攻撃位置を占める。guard＝その位置で戦う） ===== */
  ...rusBn("gol-1", "ゴリツィン師団第1大隊", "ゴリツィン第1", 19, 13, { extra: { guard: true } }),
  ...rusBn("gol-2", "ゴリツィン師団第2大隊", "ゴリツィン第2", 24, 14, { extra: { guard: true } }),
  ...rusBn("gol-3", "ゴリツィン師団第3大隊", "ゴリツィン第3", 11, 13, { extra: { guard: true } }),
  ...rusBn("gol-4", "ゴリツィン師団第4大隊", "ゴリツィン第4", 17, 11, { extra: { guard: true } }),
  U("russia", "rus", "cav", "竜騎兵第1戦隊", "dra-1", "プフルークの竜騎兵", 12, 12, 4, 1, 4),
  U("russia", "rus", "cav", "竜騎兵第2戦隊", "dra-1", "プフルークの竜騎兵", 17, 12, 4, 1, 4),
  U("russia", "rus", "cav", "竜騎兵第3戦隊", "dra-1", "プフルークの竜騎兵", 28, 12, 4, 1, 4),

  /* ===== ロシア軍 第2波（盤上開始。湿地の中と北岸。第1波の欠けを
     埋める予備として進出する） ===== */
  ...rusBn("gol-5", "ゴリツィン師団第5大隊", "ゴリツィン第5", 13, 8, {}),
  ...rusBn("gol-6", "ゴリツィン師団第6大隊", "ゴリツィン第6", 20, 7, {}),
  ...rusBn("gol-7", "ゴリツィン師団第7大隊", "ゴリツィン第7", 9, 6, {}),
  /* ドブロエの予備と総指揮官 */
  ...rusBn("gol-8", "ゴリツィン師団第8大隊", "ゴリツィン第8", 12, 3, {}),
  U("russia", "rus", "gen", "ゴリツィン公", null, null, 13, 2, 3, 2, 4, { hq: true }),

  /* ===== ロシア軍 騎兵（プフルーク） =====
     4戦隊は湿地の中で遅れている（盤上に置くが、湿地の移動コストで
     戦場への到着が遅れる。史実で騎兵が退路を断てなかった一因） */
  U("russia", "rus", "cav", "ゲプハルト・フォン・プフルーク", null, null, 15, 4, 4, 2, 4, { general: true }),
  U("russia", "rus", "cav", "竜騎兵第4戦隊", "dra-2", "プフルークの竜騎兵", 14, 6, 4, 1, 4),
  U("russia", "rus", "cav", "竜騎兵第5戦隊", "dra-2", "プフルークの竜騎兵", 15, 7, 4, 1, 4),
  U("russia", "rus", "cav", "竜騎兵第6戦隊", "dra-2", "プフルークの竜騎兵", 21, 6, 4, 1, 4),
  U("russia", "rus", "cav", "竜騎兵第7戦隊", "dra-2", "プフルークの竜騎兵", 10, 7, 4, 1, 4),
  /* コサックとカルムイクの軽騎兵（湿地の両翼） */
  U("russia", "cos", "cav", "コサック騎兵第1隊", "cos-1", "軽騎兵", 4, 9, 3, 0, 4),
  U("russia", "cos", "cav", "カルムイク騎兵隊", "cos-1", "軽騎兵", 26, 8, 3, 0, 4),
  U("russia", "cos", "cav", "コサック騎兵第2隊", "cos-1", "軽騎兵", 24, 5, 3, 0, 4),
];

const LABELS = [
  { text: "ドブロエ（ロシア軍野営地）", col: 10, row: 1, size: 11 },
  { text: "ベラヤ・ナトパ川", col: 5, row: 5, size: 11 },
  { text: "湿地帯", col: 23, row: 7, size: 12 },
  { text: "チェルナヤ・ナトパ川", col: 6, row: 10, size: 11 },
  { text: "スモレンスク街道", col: 17, row: 3, size: 11 },
  { text: "マラティツェ村", col: 20, row: 14, size: 11 },
  { text: "ロース隊の野営地", col: 19, row: 20, size: 11 },
  { text: "スウェーデン軍本営", col: 10, row: 29, size: 11 },
];

const SCENARIO = {
  id: "malatitze-1708-tactical",
  title: "マラティツェ 1708・戦術級",
  subtitle: "1708年8月31日 — 朝霧の奇襲、湿地を渡ったゴリツィンの攻撃",
  version: "0.11",
  foeSide: "russia",
  topSide: "russia",
  rows: 30, cols: 30,
  maxTurns: 16,
  worldW: 1446, worldH: 1230,
  lsPrefix: "malatitzeTactical",
  sideLabels: { sweden: "スウェーデン軍", foe: "ロシア軍" },
  // 画面の上＝史実の北（ドブロエ、ロシア軍の宿営と退路）、下＝南
  // （スウェーデン軍本営）、右＝東。本作は対峙軸が南北のため、
  // ライン他作のような90度回転は行わない。
  compassDirs: { normal: ["北", "東", "南", "西"], flipped: ["南", "西", "北", "東"] },
  map: MAP,
  terrain: TERRAIN,
  units: UNITS,
  labels: LABELS,
  worksChar: "t",
  worksChars: ["t"],
  breachRow: 10, // スウェーデン歩兵がこの行以北（row<=10）に達したら湿地帯へ進出したものとする
  holdLimitRow: 19, // ロシア歩兵AIの反撃はこの行より南（本営寄り）へは出ない
  shockLabel: "ロシア軍",
  collapse: { threshold: 34, offset: 28, text: "⚠ ロシア軍は総崩れとなった。兵はドブロエへ向けて敗走し始める。" },
  hqRefuge: { col: 15, row: 0 }, // ゴリツィンが退く先（ドブロエの街道出口）
  artGoal: null,
  smokeAt: null,
  flagFamilies: { swe: [0, 3, 5, 7], rus: [1, 4, 8, 10], cos: [2, 9, 11, 6] },
  orderSfx: { sweden: { sfx: "order", skipSquare: true } },
  assetVer: "20261212-malatitze1",
  theme: {
    treeFill: "rgba(96,125,78,0.9)", plainStroke: "rgba(148,138,88,0.4)",
    hillFill: "rgba(150,132,84,0.55)", hillShade: "rgba(110,96,58,0.35)",
    worksFill: "rgba(122,95,52,0.75)", worksHi: "rgba(146,118,66,0.8)",
    worksBandA: "rgba(122,95,52,0.50)", worksBandB: "rgba(150,120,68,0.55)",
    roadEdge: "rgba(160,145,105,0.9)", roadFill: "#f0e8d2",
  },
  texts: {
    columnFormNote: "射撃／白兵の戦闘力は半分",
    hqDeath: { title: "ロシア軍の勝利", text: "カール12世が戦死した。王を失ったスウェーデン軍は本営へ退き、ロシア遠征はここで挫折した。" },
    foeGone: "戦場にロシア軍の中隊は残っていない。",
    sweGone: { title: "ロシア軍の勝利", text: "ロース隊は壊滅し、スウェーデン軍は本営の線まで押し戻された。ピョートルの奇襲は成功した。" },
  },
  /* 本作固有の設定 */
  escapeHexes: [[13, 0], [14, 0], [15, 0], [16, 0], [17, 0]], // 上端のドブロエへの街道出口（ロシア軍の退路）
};
