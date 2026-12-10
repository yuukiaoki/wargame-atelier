"use strict";
/* ゲモイアーホフ 1705・戦術級 シナリオデータ（地図・編成）
   1705年7月16日（スウェーデン暦）、クールラントのゲモイアーホフ
   （現ラトビア・ムールムイジャ）。レーヴェンハウプトのスウェーデン軍
   約7,300〜8,900が、シュヴェーテ川とクライン・ヴィルツェンの湿地に
   挟まれた陣地で、シェレメーテフのロシア軍（約9,500〜14,100）を
   迎え撃った。盤面は画面の上が史実の北方。ロシア軍は上端（北方）から
   現れ、スウェーデン軍は下半分の陣地に布陣する。史実のロシア軍の
   接近方向は北東だが、盤面では北方に寄せた抽象化である。
   地形: . 平地 / r 街道 / V 村落（ゲモイアーホフ） / w 林 /
         f シュヴェーテ川（渡河可能） / B 橋 / m 湿地 / c 輜重地帯
   設計の正本は docs/gemauerthof-1705-tactical-design.md。 */

const MAP = [
  "...fr.........................",
  "...fr.........................",
  "...fr.........................",
  "...fr.....................mmm.",
  "...fr.......................m.",
  "...fr...ww.w..www.w.www...mmm.",
  "...frw..w.w..w.www.w.ww...mmm.",
  "...frw..w....wwww.ww..wwwwm.m.",
  "...frw.w.ww..wwww.w.w..wwwmm..",
  "...fr......................m..",
  "...fr.....................mmm.",
  "...fr.........................",
  "...fr....................mmm..",
  "...fr....................mmmm.",
  "...fr....................m..m.",
  "...fr....................m..m.",
  "...fr.....................mmm.",
  "...fr......................m..",
  "...fr....................mmm..",
  "...fr.....................m...",
  "...fr....................m.m..",
  "...fr.....................m.m.",
  "...fr.....................mm..",
  "VVVfr.cccc................m...",
  "VVVBr.cccc....wwww.........m..",
  "VV.fr........www.ww..w....mm..",
  "...fr.........ww..........mmm.",
  "...fr.........ww.ww..w........",
  "...fr.....................mmm.",
  "...fr.....................mm..",
];

const TERRAIN = {
  ".": { name: "平地", cost: 2, def: 0, color: "#b7c184" },
  "r": { name: "街道", cost: 2, def: 0, color: "#e6dcbc" },
  "V": { name: "村落（ゲモイアーホフ）", cost: 3, def: 1, color: "#cbb489" },
  "w": { name: "林", cost: 4, def: 1, color: "#5f7d4e" },
  "f": { name: "シュヴェーテ川（渡河可能）", cost: 6, def: 0, color: "#7d9dbd" },
  "B": { name: "橋", cost: 2, def: 0, color: "#9a7c52" },
  "m": { name: "湿地（クライン・ヴィルツェン）", cost: 4, def: 0, color: "#8a9a6b" },
  "c": { name: "輜重地帯（野営地）", cost: 3, def: 0, color: "#c2a878" },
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
/* スウェーデン歩兵は布陣済み（startLine）で横隊から始める */
const sweBn = (id, full, short, col, row, o) => bn("sweden", "swe", id, full, short, col, row, "MPPM",
  Object.assign({ extra: { startLine: true } }, o || {}));
/* ロシア歩兵は担当位置を死守する（guard）。到着する大隊は col/row が
   担当位置（歩兵戦列）で、enterCol/enterRow が北端の進入位置 */
const rusBn = (id, full, short, col, row, o) => bn("allied", "rus", id, full, short, col, row, "MMMM",
  Object.assign({ extra: { guard: true } }, o || {}));

const UNITS = [
  /* ===== スウェーデン軍 前哨（シュタッケルベルク、森の南縁） ===== */
  U("sweden", "swe", "cav", "ヴァラキア軽騎兵戦隊", "van", "前哨（シュタッケルベルク）", 10, 10, 3, 0, 1, { vanguard: true }),
  U("sweden", "swe", "cav", "エーゼル竜騎兵戦隊", "van", "前哨（シュタッケルベルク）", 12, 10, 3, 1, 1, { vanguard: true }),
  U("sweden", "swe", "cav", "カレリア竜騎兵連隊第1戦隊", "van", "前哨（シュタッケルベルク）", 14, 10, 4, 1, 1, { vanguard: true }),
  U("sweden", "swe", "gen", "シュタッケルベルク大佐", null, null, 12, 11, 3, 1, 1),
  /* ===== スウェーデン軍 左翼騎兵（ヴェンネルステット） ===== */
  U("sweden", "swe", "cav", "オーボ＝ビョルネボリ連隊第1戦隊", "cav-swe-l", "左翼騎兵", 5, 17, 4, 1, 1),
  U("sweden", "swe", "cav", "オーボ＝ビョルネボリ連隊第2戦隊", "cav-swe-l", "左翼騎兵", 6, 17, 4, 1, 1),
  U("sweden", "swe", "cav", "ニーラント＝タヴァストフース連隊戦隊", "cav-swe-l", "左翼騎兵", 7, 17, 3, 1, 1),
  U("sweden", "swe", "cav", "リヴォニア貴族旗隊", "cav-swe-l", "左翼騎兵", 8, 17, 3, 1, 1),
  U("sweden", "swe", "gen", "ヴェンネルステット大佐", null, null, 7, 18, 3, 1, 1),
  /* ===== スウェーデン軍 歩兵 第1線 ===== */
  ...sweBn("hal-1", "ヘルシンゲ連隊第1大隊", "ヘルシンゲ第1", 9, 17, { quality: 2 }),
  ...sweBn("upp-1", "ウップランド第三期連隊大隊", "ウップランド", 14, 17, { str: 5 }),
  ...sweBn("sma-1", "スモーランド第三期連隊大隊", "スモーランド", 19, 17, {}),
  /* ===== スウェーデン軍 右翼騎兵（シュライターフェルト、ホルン） ===== */
  U("sweden", "swe", "cav", "シュライターフェルト竜騎兵連隊第1戦隊", "cav-swe-r", "右翼騎兵", 24, 17, 4, 2, 1),
  U("sweden", "swe", "cav", "シュライターフェルト竜騎兵連隊第2戦隊", "cav-swe-r", "右翼騎兵", 25, 17, 4, 2, 1),
  U("sweden", "swe", "cav", "ヴィボルグ連隊第1戦隊", "cav-swe-r", "右翼騎兵", 24, 16, 4, 1, 1),
  U("sweden", "swe", "cav", "ヴィボルグ連隊第2戦隊", "cav-swe-r", "右翼騎兵", 25, 16, 4, 1, 1),
  U("sweden", "swe", "gen", "ホルン大佐", null, null, 24, 18, 3, 1, 1),
  /* ===== スウェーデン軍 砲兵（両線の間） ===== */
  U("sweden", "swe", "art", "王立砲兵隊第1砲台", null, null, 11, 19, 2, 1, 1),
  U("sweden", "swe", "art", "王立砲兵隊第2砲台", null, null, 21, 19, 2, 1, 1),
  /* ===== スウェーデン軍 歩兵 第2線 ===== */
  ...sweBn("hal-2", "ヘルシンゲ連隊第2大隊", "ヘルシンゲ第2", 9, 20, { quality: 2 }),
  ...sweBn("rig-1", "リガ分遣隊第1大隊", "リガ第1", 14, 20, { quality: 0 }),
  ...sweBn("rig-2", "リガ分遣隊第2大隊", "リガ第2", 19, 20, { quality: 0 }),
  /* 両線の間の大隊（史実の「両線の間の数個大隊」の1つ） */
  ...sweBn("nar-1", "ネルケ＝ヴェルムランド第三期連隊大隊", "ネルケ＝ヴェルムランド", 13, 21, { str: 2, quality: 0 }),
  /* ===== スウェーデン軍 第2線騎兵予備 ===== */
  U("sweden", "swe", "cav", "ウップランド常備竜騎兵連隊第1戦隊", "cav-swe-res", "第2線騎兵予備", 10, 22, 4, 1, 1, { reserve: true }),
  U("sweden", "swe", "cav", "ウップランド常備竜騎兵連隊第2戦隊", "cav-swe-res", "第2線騎兵予備", 12, 22, 4, 1, 1, { reserve: true }),
  U("sweden", "swe", "cav", "カレリア竜騎兵連隊第2戦隊", "cav-swe-res", "第2線騎兵予備", 19, 22, 4, 1, 1, { reserve: true }),
  U("sweden", "swe", "cav", "エストニア貴族旗隊", "cav-swe-res", "第2線騎兵予備", 21, 22, 3, 1, 1, { reserve: true }),
  U("sweden", "swe", "cav", "北スコーネ連隊・スウェーデン貴族旗隊", "cav-swe-res", "第2線騎兵予備", 16, 22, 2, 0, 1, { reserve: true }),
  /* ===== スウェーデン軍 本営 ===== */
  U("sweden", "swe", "gen", "レーヴェンハウプト少将", null, null, 16, 24, 3, 1, 1, { hq: true }),

  /* ===== ロシア軍 前衛（森の中。開戦の接触点） ===== */
  U("allied", "rus", "cav", "イグナーチエフ竜騎兵連隊前衛戦隊", "cav-rus-f", "前衛", 11, 7, 4, 1, 4, { forward: true }),
  U("allied", "rus", "cav", "スホーチン竜騎兵連隊前衛戦隊", "cav-rus-f", "前衛", 16, 7, 4, 1, 4, { forward: true }),
  /* ===== ロシア軍 右翼騎兵（イグナーチエフ旅団、西方） ===== */
  U("allied", "rus", "cav", "イグナーチエフ竜騎兵連隊第1戦隊", "cav-rus-w", "右翼騎兵（イグナーチエフ）", 6, 3, 4, 1, 4),
  U("allied", "rus", "cav", "イグナーチエフ竜騎兵連隊第2戦隊", "cav-rus-w", "右翼騎兵（イグナーチエフ）", 7, 3, 4, 1, 4),
  U("allied", "rus", "cav", "スホーチン竜騎兵連隊第1戦隊", "cav-rus-w", "右翼騎兵（イグナーチエフ）", 8, 3, 4, 1, 4),
  U("allied", "rus", "cav", "ガガーリン竜騎兵連隊第1戦隊", "cav-rus-w", "右翼騎兵（イグナーチエフ）", 9, 3, 4, 1, 4),
  U("allied", "rus", "cav", "ガガーリン竜騎兵連隊第2戦隊", "cav-rus-w", "右翼騎兵（イグナーチエフ）", 10, 3, 3, 1, 4),
  U("allied", "rus", "gen", "イグナーチエフ大佐", null, null, 8, 4, 3, 1, 4),
  /* ===== ロシア軍 左翼騎兵（クロポトフ旅団、東方） ===== */
  U("allied", "rus", "cav", "クロポトフ竜騎兵連隊第1戦隊", "cav-rus-e", "左翼騎兵（クロポトフ）", 20, 3, 4, 1, 4),
  U("allied", "rus", "cav", "クロポトフ竜騎兵連隊第2戦隊", "cav-rus-e", "左翼騎兵（クロポトフ）", 21, 3, 4, 1, 4),
  U("allied", "rus", "cav", "イフラント竜騎兵連隊戦隊", "cav-rus-e", "左翼騎兵（クロポトフ）", 22, 3, 4, 1, 4),
  U("allied", "rus", "cav", "グリゴロフ竜騎兵連隊第1戦隊", "cav-rus-e", "左翼騎兵（クロポトフ）", 23, 3, 4, 1, 4),
  U("allied", "rus", "cav", "グリゴロフ竜騎兵連隊第2戦隊", "cav-rus-e", "左翼騎兵（クロポトフ）", 24, 3, 3, 1, 4),
  U("allied", "rus", "cav", "バシキール・タタール非正規騎兵", "cav-rus-e", "左翼騎兵（クロポトフ）", 26, 4, 3, 0, 4),
  U("allied", "rus", "gen", "クロポトフ大佐", null, null, 22, 4, 3, 1, 4),
  /* ===== ロシア軍 中央・本営 ===== */
  U("allied", "rus", "cav", "元帥選抜戦隊", "cav-rus-c", "中央予備", 14, 3, 4, 2, 4),
  U("allied", "rus", "art", "軽砲砲台（6門）", null, null, 16, 2, 2, 1, 4),
  U("allied", "rus", "gen", "シェレメーテフ元帥", null, null, 15, 4, 3, 1, 4, { hq: true }),
  /* ===== ロシア軍 バウアー旅団（シュヴェーテ川西岸） ===== */
  U("allied", "rus", "cav", "バウアー竜騎兵連隊第1戦隊", "cav-rus-b", "対岸旅団（バウアー）", 1, 4, 4, 1, 4, { across: true }),
  U("allied", "rus", "cav", "バウアー竜騎兵連隊第2戦隊", "cav-rus-b", "対岸旅団（バウアー）", 0, 5, 4, 1, 4, { across: true }),
  U("allied", "rus", "cav", "メシチェルスキー竜騎兵連隊第1戦隊", "cav-rus-b", "対岸旅団（バウアー）", 2, 6, 4, 1, 4, { across: true }),
  U("allied", "rus", "cav", "メシチェルスキー竜騎兵連隊第2戦隊", "cav-rus-b", "対岸旅団（バウアー）", 0, 7, 3, 1, 4, { across: true }),
  U("allied", "rus", "cav", "ヴォルコンスキー竜騎兵連隊戦隊", "cav-rus-b", "対岸旅団（バウアー）", 2, 7, 4, 1, 4, { across: true }),
  U("allied", "rus", "gen", "バウアー少将", null, null, 1, 3, 3, 1, 4, { across: true }),
  /* ===== ロシア軍 歩兵（遅着。第2〜4ターンに北端から到着） =====
     col/row は担当位置（森の中の歩兵戦列）。enterCol/enterRow は進入位置。 */
  ...rusBn("rus-sch1", "シェーンベック連隊第1大隊", "シェーンベック第1", 10, 8, {})
    .map(u => Object.assign(u, { enterTurn: 2, enterCol: 12, enterRow: 0 })),
  ...rusBn("rus-lan1", "ラング連隊第1大隊", "ラング第1", 15, 8, {})
    .map(u => Object.assign(u, { enterTurn: 2, enterCol: 17, enterRow: 0 })),
  ...rusBn("rus-pov1", "ポヴィシェフ連隊第1大隊", "ポヴィシェフ第1", 20, 8, {})
    .map(u => Object.assign(u, { enterTurn: 3, enterCol: 22, enterRow: 0 })),
  ...rusBn("rus-sch2", "シェーンベック連隊第2大隊", "シェーンベック第2", 10, 6, {})
    .map(u => Object.assign(u, { enterTurn: 3, enterCol: 12, enterRow: 0 })),
  ...rusBn("rus-lan2", "ラング連隊第2大隊", "ラング第2", 15, 6, {})
    .map(u => Object.assign(u, { enterTurn: 4, enterCol: 17, enterRow: 0 })),
  ...rusBn("rus-pov2", "ポヴィシェフ連隊第2大隊", "ポヴィシェフ第2", 20, 6, {})
    .map(u => Object.assign(u, { enterTurn: 4, enterCol: 22, enterRow: 0 })),
  /* 榴弾砲の砲台も遅れて到着する（配置位置は森の北縁） */
  U("allied", "rus", "art", "榴弾砲砲台（10門）", null, null, 17, 5, 3, 1, 4, { enterTurn: 3, enterCol: 17, enterRow: 5 }),
];

const LABELS = [
  { text: "シュヴェーテ川", col: 2, row: 14, size: 12 },
  { text: "森", col: 15, row: 6, size: 14 },
  { text: "クライン・ヴィルツェンの湿地", col: 26, row: 17, size: 11 },
  { text: "ゲモイアーホフ", col: 1, row: 22, size: 12 },
  { text: "橋", col: 4, row: 25, size: 11 },
  { text: "輜重地帯", col: 7, row: 25, size: 11 },
  { text: "リガへの街道", col: 5, row: 1, size: 11 },
  { text: "ロシア軍の退路", col: 14, row: 0, size: 11 },
  { text: "ミタウ方面", col: 10, row: 29, size: 11 },
];

const SCENARIO = {
  id: "gemauerthof-1705-tactical",
  title: "ゲモイアーホフ 1705・戦術級",
  subtitle: "1705年7月16日 — 夕方の陣地戦と輜重をめぐる戦い",
  version: "0.11",
  foeSide: "allied",
  topSide: "allied",
  rows: 30, cols: 30,
  maxTurns: 20,
  worldW: 1446, worldH: 1230,
  lsPrefix: "gemauerthofTactical",
  sideLabels: { sweden: "スウェーデン軍", foe: "ロシア軍" },
  // 画面の上＝史実の北、右＝東（クライン・ヴィルツェン）、下＝南
  // （ミタウ方面）、左＝西（シュヴェーテ川の対岸）。
  compassDirs: { normal: ["北", "東", "南", "西"], flipped: ["南", "西", "北", "東"] },
  map: MAP,
  terrain: TERRAIN,
  units: UNITS,
  labels: LABELS,
  worksChar: "o",
  worksChars: ["o"],
  breachRow: 9, // この行以下（row<=9）に達したスウェーデン歩兵はロシア軍の陣地（森の線）を破ったものとする
  holdLimitRow: 13, // ロシア歩兵AIの反撃はこの行より下（南）へは出ない
  shockLabel: "ロシア軍",
  collapse: { threshold: 27, offset: 21, text: "⚠ ロシア軍は総崩れとなった。兵は夜陰に紛れて北へ退き始める。" },
  hqRefuge: { col: 15, row: 0 }, // シェレメーテフが退く先（北端）
  artGoal: null,
  smokeAt: null,
  flagFamilies: { swe: [0, 3, 5, 7], rus: [1, 4, 8, 10] },
  orderSfx: { sweden: { sfx: "order", skipSquare: true } },
  assetVer: "20261210-gemauerthof1",
  theme: {
    treeFill: "rgba(96,125,78,0.9)", plainStroke: "rgba(148,138,88,0.4)",
    hillFill: "rgba(150,132,84,0.55)", hillShade: "rgba(110,96,58,0.35)",
    worksFill: "rgba(122,95,52,0.75)", worksHi: "rgba(146,118,66,0.8)",
    worksBandA: "rgba(122,95,52,0.50)", worksBandB: "rgba(150,120,68,0.55)",
    roadEdge: "rgba(160,145,105,0.9)", roadFill: "#f0e8d2",
  },
  texts: {
    columnFormNote: "射撃／白兵の戦闘力は半分",
    hqDeath: { title: "ロシア軍の勝利", text: "レーヴェンハウプトが戦死した。クールラントのスウェーデン軍は指揮官を失い、リガへ退いていった。" },
    foeGone: "戦場にロシア軍の中隊は残っていない。",
    sweGone: { title: "ロシア軍の勝利", text: "スウェーデン軍は陣地を支えきれず、ゲモイアーホフへ退いた。シェレメーテフはレーヴェンハウプトをリガから切り離した。" },
  },
  /* 本作固有の設定 */
  escapeHexes: [[13, 0], [14, 0], [15, 0], [16, 0]], // 北端の退路（ロシア軍の到来方向）
  darkTurn: 19, // このターンから夕闇（両軍の歩兵の射撃-1）
};
