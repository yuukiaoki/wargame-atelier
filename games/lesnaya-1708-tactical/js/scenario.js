"use strict";
/* レスナヤ 1708・戦術級 シナリオデータ（地図・編成）
   1708年9月28日（スウェーデン暦）、現ベラルーシのレスナヤ村付近。
   カール12世本軍への合流を目指すレーヴェンハウプトの軍団
   （約12,500）が約1,000両の補給車列を護衛して南下していたところへ、
   ピョートル大帝自ら率いる飛行軍団（コルヴォラン）が追いついた。
   主戦闘は13時頃に村北の森の中で始まり、20時に夕暮れと季節外れの
   雪で終わった。その夜、軍団は車列と砲を捨ててソジ川を渡ったが、
   夜間行軍は崩壊し、軍団は半減して本軍にたどり着いた。
   盤面は史実の方位どおり北を上にして表示する。画面の上端＝北
   （ロシア軍の来援方向と後方）、下端＝南（プロポイスクとソジ川
   渡河点、スウェーデン軍の退路）、右端＝東。
   地形: . 平地 / r 街道（土手道） / V 村落 / w 林 / t 土塁 /
         g 輜重車列 / m 湿地 / f レスニャンカ川
   設計の正本は docs/lesnaya-1708-tactical-design.md。
   編成の主典拠は Konstam『Poltava 1709』の戦闘序列表（両軍の
   連隊構成・経過）。日付は Konstam の表（9月28日）と Wolke 本文
   （9月29日）で食い違う。ラインの表記方針どおりスウェーデン暦
   9月28日とし、相違は DESIGN-NOTES に留保として残す。 */

const MAP = [
  "....w.........rrr.........w...",
  "..ww..........rrr..........ww.",
  ".wwww.........rrr.........wwww",
  "wwwwww..ww....rrr....ww..wwwww",
  "wwwwwwww..wwwwrrrwww..wwwwwwww",
  "wwwwwww...wwwwrrrwwww...wwwwww",
  "wwwwwwwww..wwwrrrww....wwwwwww",
  "wwwwww........rrr........wwwww",
  "wwww..........rrr..........www",
  "ww............rrr............w",
  "..............rrr.............",
  "..............rrr.............",
  "...........t..rrr...t.........",
  "...........tVVVVVVVVt.........",
  "...........tVVVVVVVVt.........",
  "...........tVVVVVVVVt.........",
  "...........tttttttttt.........",
  "..............rrr.............",
  "...........gggggggg...........",
  "............gggggg............",
  "...........gggggggg...........",
  "mmmmmm........rrr.............",
  "mmmmmmmmmmffffrrrffffmmmmmmmmm",
  "mmmmmmmmffffffrrrffffffmmmmmmm",
  "mmmmmmmmmm....rrr....mmmmmmmmm",
  "mmmmm.........rrr.........mmmm",
  "..............rrr.............",
  "www...........rrr..........www",
  "..............rrr.............",
  "..............rrr.............",
];

const TERRAIN = {
  ".": { name: "平地", cost: 2, def: 0, color: "#b7c184" },
  "r": { name: "街道（土手道）", cost: 2, def: 0, color: "#e6dcbc" },
  "V": { name: "村落（レスナヤ）", cost: 3, def: 1, color: "#cbb489" },
  "w": { name: "林", cost: 3, def: 2, color: "#5f7d4e" },
  "t": { name: "土塁（野戦築城）", cost: 4, def: 2, color: "#a8905f" },
  "g": { name: "輜重車列", cost: 3, def: 0, color: "#c2a878" },
  "m": { name: "湿地", cost: 4, def: 0, color: "#8a9a6b" },
  "f": { name: "レスニャンカ川（渡河可能）", cost: 6, def: 0, color: "#7d9dbd" },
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
/* ロシア近衛大隊（大編制のため中隊4。ポルタヴァの近衛と同じ作法） */
const rusGuardBn = (id, full, short, col, row, o) => bn("russia", "rus", id, full, short, col, row, "MMMM", o || {});

const UNITS = [
  /* ===== スウェーデン軍 第1線（森の南縁、行10） =====
     マイアーフェルト旅団（西）とシュタッケルベルク旅団（東） */
  ...sweBn("abo", "オーボ連隊", "オーボ", 1, 10, {}),
  ...sweBn("osterbotten", "オステルボッテン連隊", "オステルボッテン", 7, 10, {}),
  ...sweBn("halsinge", "ヘルシンゲ連隊", "ヘルシンゲ", 13, 10, {}),
  ...sweBn("bjorneborg-1", "ビョルネボリ連隊第1大隊", "ビョルネボリ第1", 19, 10, {}),
  ...sweBn("nyland", "ニューランド連隊", "ニューランド", 25, 10, {}),

  /* ===== スウェーデン軍 第2線（村の南、行17。車列の守りも兼ねる） ===== */
  ...sweBn("oselholm", "エーセルホルム大隊", "エーセルホルム", 2, 17, {}),
  ...sweBn("smaland-trem", "スモーランド三倍編成連隊", "スモーランド三倍", 9, 17, { quality: 0 }),
  ...sweBn("bjorneborg-2", "ビョルネボリ連隊第2大隊", "ビョルネボリ第2", 16, 17, {}),
  ...sweBn("abo-bjorn-trem", "オーボ＝ビョルネボリ三倍編成連隊", "オーボ＝ビョルネボリ三倍", 23, 17, { quality: 0 }),
  /* 村東の1個大隊（行12） */
  ...sweBn("uppland-trem", "ウップランド三倍編成連隊", "ウップランド三倍", 21, 12, { quality: 0 }),

  /* ===== スウェーデン軍 砲兵（村の中、行13） =====
     4ポンド連隊砲11門＋6ポンド砲6門の単一砲兵隊を2隊に抽象化 */
  U("sweden", "swe", "art", "連隊砲隊（4ポンド砲）", null, null, 13, 13, 3, 1, 1),
  U("sweden", "swe", "art", "野砲隊（6ポンド砲）", null, null, 17, 13, 3, 1, 1),

  /* ===== スウェーデン軍 騎兵（アルムフェルト旅団） ===== */
  U("sweden", "swe", "cav", "オーボ＝ビョルネボリ騎兵第1戦隊", "swe-cav-w", "オーボ＝ビョルネボリ騎兵連隊", 2, 9, 3, 1, 1),
  U("sweden", "swe", "cav", "オーボ＝ビョルネボリ騎兵第2戦隊", "swe-cav-w", "オーボ＝ビョルネボリ騎兵連隊", 3, 8, 3, 1, 1),
  U("sweden", "swe", "cav", "カレリア騎兵第1戦隊", "swe-cav-e", "カレリア騎兵連隊", 26, 9, 3, 1, 1),
  U("sweden", "swe", "cav", "カレリア騎兵第2戦隊", "swe-cav-e", "カレリア騎兵連隊", 27, 8, 3, 1, 1),
  U("sweden", "swe", "cav", "アーデルスファーナ", "adelsfana", "アーデルスファーナ（貴族旗騎兵）", 21, 11, 3, 2, 1),

  /* ===== スウェーデン軍 総司令官（村の中） ===== */
  U("sweden", "swe", "gen", "アーダム・ルートヴィヒ・レーヴェンハウプト", null, null, 15, 15, 3, 2, 1, { hq: true }),

  /* ===== スウェーデン軍 増援（プロポイスク派遣隊の帰還。南端から）
     col/row は盤外待機中の仮位置。enterCol/enterRow が実際の進入位置 */
  U("sweden", "swe", "cav", "カレリア竜騎兵連隊", "schlitterfeldt", "シュリッターフェルト旅団", 0, 26, 3, 1, 1, { enterTurn: 10, enterCol: 13, enterRow: 29 }),
  U("sweden", "swe", "cav", "リヴォニア竜騎兵連隊", "schlitterfeldt", "シュリッターフェルト旅団", 1, 26, 3, 1, 1, { enterTurn: 10, enterCol: 15, enterRow: 29 }),
  U("sweden", "swe", "cav", "スコーゲのリヴォニア竜騎兵大隊", "schlitterfeldt", "シュリッターフェルト旅団", 2, 26, 3, 1, 1, { enterTurn: 10, enterCol: 17, enterRow: 29 }),
  U("sweden", "swe", "cav", "ウップランド州竜騎兵", "wennerstedt", "ヴェンネルステット旅団", 27, 26, 3, 1, 1, { enterTurn: 16, enterCol: 14, enterRow: 29 }),
  U("sweden", "swe", "cav", "シュリッペンバッハのリヴォニア竜騎兵", "wennerstedt", "ヴェンネルステット旅団", 28, 26, 3, 1, 1, { enterTurn: 16, enterCol: 16, enterRow: 29 }),
  U("sweden", "swe", "cav", "エーセル竜騎兵大隊", "wennerstedt", "ヴェンネルステット旅団", 29, 26, 3, 1, 1, { enterTurn: 16, enterCol: 18, enterRow: 29 }),

  /* ===== ロシア軍 東翼（ピョートル直率。近衛2連隊＋歩兵1個大隊）
     森の中に戦列を張る（guard＝その位置で戦う） ===== */
  ...rusGuardBn("preob-1", "プレオブラジェンスク近衛連隊第1大隊", "プレオブラジェンスク第1", 20, 4, { quality: 2, extra: { guard: true } }),
  ...rusGuardBn("sem-1", "セミョーノフスキー近衛連隊第1大隊", "セミョーノフスキー第1", 25, 4, { quality: 2, extra: { guard: true } }),
  ...rusGuardBn("preob-2", "プレオブラジェンスク近衛連隊第2大隊", "プレオブラジェンスク第2", 20, 6, { quality: 2, extra: { guard: true } }),
  ...rusGuardBn("sem-2", "セミョーノフスキー近衛連隊第2大隊", "セミョーノフスキー第2", 25, 6, { quality: 2, extra: { guard: true } }),
  ...rusGuardBn("preob-3", "プレオブラジェンスク近衛連隊第3大隊", "プレオブラジェンスク第3", 20, 8, { quality: 2, extra: { guard: true } }),
  ...rusBn("korv-4", "飛行軍団歩兵第4大隊", "飛行軍団第4", 14, 5, { extra: { guard: true } }),

  /* ===== ロシア軍 西翼（メンシコフ。歩兵3個大隊） ===== */
  ...rusBn("korv-1", "飛行軍団歩兵第1大隊", "飛行軍団第1", 5, 4, { extra: { guard: true } }),
  ...rusBn("korv-2", "飛行軍団歩兵第2大隊", "飛行軍団第2", 10, 4, { extra: { guard: true } }),
  ...rusBn("korv-3", "飛行軍団歩兵第3大隊", "飛行軍団第3", 5, 6, { extra: { guard: true } }),

  /* ===== ロシア軍 指揮官 ===== */
  U("russia", "rus", "gen", "ピョートル大帝", null, null, 22, 2, 3, 2, 4, { hq: true }),
  U("russia", "rus", "cav", "アレクサンドル・メンシコフ公", null, null, 8, 2, 4, 2, 4, { general: true }),

  /* ===== ロシア軍 竜騎兵（メンシコフの7個連隊＋予備3個連隊） ===== */
  U("russia", "rus", "cav", "竜騎兵第1戦隊", "dra-1", "メンシコフの竜騎兵", 2, 3, 4, 1, 4),
  U("russia", "rus", "cav", "竜騎兵第2戦隊", "dra-1", "メンシコフの竜騎兵", 8, 3, 4, 1, 4),
  U("russia", "rus", "cav", "竜騎兵第3戦隊", "dra-1", "メンシコフの竜騎兵", 13, 3, 4, 1, 4),
  U("russia", "rus", "cav", "竜騎兵第4戦隊", "dra-1", "メンシコフの竜騎兵", 18, 3, 4, 1, 4),
  U("russia", "rus", "cav", "竜騎兵第5戦隊", "dra-1", "メンシコフの竜騎兵", 23, 3, 4, 1, 4),
  U("russia", "rus", "cav", "竜騎兵第6戦隊", "dra-1", "メンシコフの竜騎兵", 27, 3, 4, 1, 4),
  U("russia", "rus", "cav", "竜騎兵第7戦隊", "dra-1", "メンシコフの竜騎兵", 11, 2, 4, 1, 4),
  U("russia", "rus", "cav", "予備竜騎兵第1戦隊", "dra-2", "飛行軍団予備竜騎兵", 12, 1, 4, 1, 4),
  U("russia", "rus", "cav", "予備竜騎兵第2戦隊", "dra-2", "飛行軍団予備竜騎兵", 18, 1, 4, 1, 4),
  U("russia", "rus", "cav", "予備竜騎兵第3戦隊", "dra-2", "飛行軍団予備竜騎兵", 21, 1, 4, 1, 4),

  /* ===== ロシア軍 馬砲兵（2ポンド砲8門。飛行軍団に随伴） ===== */
  U("russia", "rus", "art", "馬砲兵隊（2ポンド砲）", null, null, 17, 3, 2, 1, 4),

  /* ===== ロシア軍 増援（バウアー師団。ターン13＝16時に北東端から）
     col/row は盤外待機中の仮位置。enterCol/enterRow が実際の進入位置 */
  U("russia", "rus", "cav", "バウアー師団竜騎兵第1戦隊", "bauer", "バウアー師団", 0, 0, 4, 1, 4, { enterTurn: 13, enterCol: 20, enterRow: 0 }),
  U("russia", "rus", "cav", "バウアー師団竜騎兵第2戦隊", "bauer", "バウアー師団", 1, 0, 4, 1, 4, { enterTurn: 13, enterCol: 21, enterRow: 0 }),
  U("russia", "rus", "cav", "バウアー師団竜騎兵第3戦隊", "bauer", "バウアー師団", 2, 0, 4, 1, 4, { enterTurn: 13, enterCol: 22, enterRow: 0 }),
  U("russia", "rus", "cav", "バウアー師団竜騎兵第4戦隊", "bauer", "バウアー師団", 3, 0, 4, 1, 4, { enterTurn: 13, enterCol: 23, enterRow: 0 }),
  U("russia", "rus", "cav", "バウアー師団竜騎兵第5戦隊", "bauer", "バウアー師団", 4, 0, 4, 1, 4, { enterTurn: 13, enterCol: 24, enterRow: 0 }),
  U("russia", "rus", "cav", "バウアー師団竜騎兵第6戦隊", "bauer", "バウアー師団", 5, 0, 4, 1, 4, { enterTurn: 13, enterCol: 25, enterRow: 0 }),
  U("russia", "rus", "cav", "バウアー師団竜騎兵第7戦隊", "bauer", "バウアー師団", 6, 0, 4, 1, 4, { enterTurn: 13, enterCol: 27, enterRow: 0 }),
  U("russia", "rus", "cav", "バウアー師団竜騎兵第8戦隊", "bauer", "バウアー師団", 7, 0, 4, 1, 4, { enterTurn: 13, enterCol: 28, enterRow: 0 }),
];

const LABELS = [
  { text: "村北の森", col: 4, row: 7, size: 12 },
  { text: "レスナヤ村（土塁）", col: 22, row: 14, size: 11 },
  { text: "輜重車列", col: 13, row: 19, size: 12 },
  { text: "レスニャンカ川", col: 4, row: 23, size: 11 },
  { text: "湿地", col: 24, row: 24, size: 11 },
  { text: "プロポイスク（ソジ川渡河点）方面", col: 8, row: 29, size: 11 },
];

const SCENARIO = {
  id: "lesnaya-1708-tactical",
  title: "レスナヤ 1708・戦術級",
  subtitle: "1708年9月28日 — 補給車列をめぐる森の中の戦い",
  version: "0.12",
  foeSide: "russia",
  topSide: "russia",
  rows: 30, cols: 30,
  maxTurns: 28,
  worldW: 1446, worldH: 1230,
  lsPrefix: "lesnayaTactical",
  sideLabels: { sweden: "スウェーデン軍", foe: "ロシア軍" },
  // 画面の上＝史実の北（ロシア軍の後方と来援方向）、下＝南
  // （プロポイスクとソジ川渡河点）、右＝東。本作は対峙軸が南北の
  // ため、ライン他作のような90度回転は行わない。
  compassDirs: { normal: ["北", "東", "南", "西"], flipped: ["南", "西", "北", "東"] },
  map: MAP,
  terrain: TERRAIN,
  units: UNITS,
  labels: LABELS,
  worksChar: "t",
  worksChars: ["t"],
  breachRow: 5, // スウェーデン歩兵がこの行以北（row<=5）に達したら森を抜けてロシア軍の後方へ迫ったものとする
  holdLimitRow: 22, // ロシア歩兵AIの前進はこの行より南（車列の向こう）へは出ない
  shockLabel: "ロシア軍",
  collapse: { threshold: 90, offset: 82, text: "⚠ ロシア軍は総崩れとなった。兵は北方へ敗走し始める。" },
  hqRefuge: { col: 15, row: 0 }, // ピョートルが退く先（北方の後方）
  artGoal: null,
  smokeAt: null,
  flagFamilies: { swe: [0, 3, 5, 7], rus: [1, 4, 8, 10] },
  orderSfx: { sweden: { sfx: "order", skipSquare: true } },
  assetVer: "20261213-lesnaya1",
  theme: {
    treeFill: "rgba(96,125,78,0.9)", plainStroke: "rgba(148,138,88,0.4)",
    hillFill: "rgba(150,132,84,0.55)", hillShade: "rgba(110,96,58,0.35)",
    worksFill: "rgba(122,95,52,0.75)", worksHi: "rgba(146,118,66,0.8)",
    worksBandA: "rgba(122,95,52,0.50)", worksBandB: "rgba(150,120,68,0.55)",
    roadEdge: "rgba(160,145,105,0.9)", roadFill: "#f0e8d2",
  },
  texts: {
    columnFormNote: "射撃／白兵の戦闘力は半分",
    hqDeath: { title: "ロシア軍の勝利", text: "レーヴェンハウプトが戦死した。指揮官を失った軍団は四散し、補給車列はロシア軍の手に落ちた。カール12世の遠征はここで潰えた。" },
    foeGone: "戦場にロシア軍の中隊は残っていない。",
    sweGone: { title: "ロシア軍の勝利", text: "レーヴェンハウプトの軍団は壊滅した。本軍への補給は絶たれ、カール12世の遠征はここで潰えた。" },
  },
  /* 本作固有の設定 */
  escapeHexes: [[13, 29], [14, 29], [15, 29], [16, 29], [17, 29]], // 下端のプロポイスクへの街道出口（スウェーデン軍の退路）
};
