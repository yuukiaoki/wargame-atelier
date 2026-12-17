"use strict";
/* プルート 1711・戦術級 シナリオデータ（地図・編成）
   1711年7月19日〜22日、モルダヴィアのスタニレシュティ付近。
   プルート川右岸の野営陣地に籠もるピョートル1世のロシア軍
   （約38,000）と、渡河して包囲を完成させたバルダジ・メフメト・
   パシャの大オスマン軍（約120,000＋タタール）の攻防。
   本作はライン唯一のスウェーデン軍不在の特例作で、エンジンの
   陣営スロットは「sweden」側に攻めるオスマン軍、相手陣営
   （foeSide "russia"）に守るロシア軍を割り当てる（表示名は
   SCENARIO.sideLabels）。盤面は史実の方位どおり北を上にして
   表示する。画面の上端＝北、右端（東）＝プルート川、下端＝南
   （オスマン軍主力の来路）、左端＝西（ヤシ方面）。
   地形: . 平地（草原） / r 街道 / V 村落・野営地 / h 丘・稜線 /
         m 湿地・河岸の葦原 / t 野営陣地（ワゴンブルク） /
         ~ プルート川（進入不可）
   設計の正本は docs/pruth-1711-tactical-design.md。編成数値の
   典拠と抽象化の記録は DESIGN-NOTES.md。 */

const MAP = [
  "......r....................m~~",
  "......r....................m~~",
  "......r....................m~~",
  "......r................mm..m~~",
  "......r.................mm.m~~",
  "......r....................m~~",
  "......r.............VV.....m~~",
  "......r...hhh........VV....m~~",
  "......r...hh...............m~~",
  "......r............ttttttttm~~",
  "......r............t......tm~~",
  "......r..hhh.......t......tm~~",
  "......r..hh........t......tm~~",
  "......r...hh.......t..V...tm~~",
  "......r............t...V..tm~~",
  "......r..hhh.......t......tm~~",
  "......r..hh........t......tm~~",
  "......r...hh.......t......tm~~",
  "......r............ttttttttm~~",
  "......r...hhh.............mm~~",
  "......r...hh.............m.m~~",
  "......r....hh....m........mm~~",
  "......r........mhh.........m~~",
  "......r.....hh..hh..hh.....m~~",
  "......rrrrrr..m............m~~",
  "......r....................m~~",
  "......r....................m~~",
  "......r....................m~~",
  "......r....................m~~",
  "......r....................m~~",
];

const TERRAIN = {
  ".": { name: "平地（草原）", cost: 2, def: 0, color: "#d3c58f" },
  "r": { name: "街道", cost: 2, def: 0, color: "#e9e1c6" },
  "V": { name: "村落・野営地", cost: 3, def: 1, color: "#cbb489" },
  "h": { name: "丘・稜線", cost: 3, def: 1, color: "#b3a888" },
  "m": { name: "湿地・河岸の葦原", cost: 4, def: 0, color: "#8a9a6b" },
  "t": { name: "野営陣地（ワゴンブルク）", cost: 4, def: 3, color: "#a8905f" },
  "~": { name: "プルート川", cost: Infinity, def: 0, color: "#7d9dbd" },
};

/* ユニット定義ヘルパ（シリーズ共通形式） */
function U(side, nation, type, name, bn, bnName, col, row, str, quality, face, extra) {
  return Object.assign({ side, nation, type, name, bn, bnName, col, row, str, quality, face }, extra || {});
}
/* 歩兵大隊（横配置）：大隊長（戦力2）＋中隊3。pattern は中隊の兵種列（M=銃兵, P=パイク） */
function bnH(side, nation, id, full, short, col, row, pattern, face, o) {
  o = o || {};
  const b = [U(side, nation, "cmd", `${full}大隊長`, id, full, col, row, 2, o.cmdQuality != null ? o.cmdQuality : 1, face, o.extra)];
  pattern.split("").forEach((p, i) => {
    b.push(U(side, nation, p === "P" ? "pike" : "mus", `${short}第${i + 1}中隊`, id, full,
      col + i + 1, row, o.str || 4, o.quality != null ? o.quality : 1, face, o.extra));
  });
  return b;
}
/* 歩兵大隊（縦配置）：環の側面に沿って置く場合 */
function bnV(side, nation, id, full, short, col, row, pattern, face, o) {
  o = o || {};
  const b = [U(side, nation, "cmd", `${full}大隊長`, id, full, col, row, 2, o.cmdQuality != null ? o.cmdQuality : 1, face, o.extra)];
  pattern.split("").forEach((p, i) => {
    b.push(U(side, nation, p === "P" ? "pike" : "mus", `${short}第${i + 1}中隊`, id, full,
      col, row + i + 1, o.str || 4, o.quality != null ? o.quality : 1, face, o.extra));
  });
  return b;
}
/* ロシア歩兵大隊（銃兵のみ。1711年のロシア歩兵のパイクはほぼ退役） */
const rusBnH = (id, full, short, col, row, face, o) => bnH("russia", "rus", id, full, short, col, row, "MMM", face, o || {});
const rusBnV = (id, full, short, col, row, face, o) => bnV("russia", "rus", id, full, short, col, row, "MMM", face, o || {});
/* オスマン歩兵大隊（銃兵のみ） */
const ottBnH = (id, full, short, col, row, face, o) => bnH("sweden", "ott", id, full, short, col, row, "MMM", face, Object.assign({ str: 5 }, o || {}));

const GUARD = { extra: { guard: true } };
const GUARD_ELITE = { quality: 2, cmdQuality: 2, str: 5, extra: { guard: true } };

const UNITS = [
  /* ===== ロシア軍 野営陣地の環・第1線（担当死守） =====
     北面（ワイデ師団） */
  ...rusBnH("weide-1", "ワイデ師団第1大隊", "ワイデ第1", 19, 9, 1, GUARD_ELITE),
  ...rusBnH("weide-2", "ワイデ師団第2大隊", "ワイデ第2", 23, 9, 1, GUARD_ELITE),
  /* 南面（アラルト師団。史実の第一波強襲はこの区画へ向かった） */
  ...rusBnH("allart-1", "アラルト師団第1大隊", "アラルト第1", 19, 18, 4, GUARD_ELITE),
  ...rusBnH("allart-2", "アラルト師団第2大隊", "アラルト第2", 23, 18, 4, GUARD_ELITE),
  /* 西面（エンツベルク／ワイデ師団） */
  ...rusBnV("enzberg-1", "エンツベルク師団第1大隊", "エンツベルク第1", 19, 10, 2, GUARD_ELITE),
  ...rusBnV("weide-3", "ワイデ師団第3大隊", "ワイデ第3", 19, 14, 2, GUARD_ELITE),
  /* 東面（レプニン／アラルト師団。背後はプルート川） */
  ...rusBnV("repnin-1", "レプニン師団第1大隊", "レプニン第1", 26, 10, 5, GUARD_ELITE),
  ...rusBnV("allart-3", "アラルト師団第3大隊", "アラルト第3", 26, 14, 5, GUARD_ELITE),

  /* ===== ロシア軍 第2線（環の内側、担当死守） ===== */
  ...rusBnH("repnin-2", "レプニン師団第2大隊", "レプニン第2", 20, 10, 1, GUARD_ELITE),
  ...rusBnH("enzberg-2", "エンツベルク師団第2大隊", "エンツベルク第2", 20, 17, 4, GUARD_ELITE),
  ...rusBnV("repnin-3", "レプニン師団第3大隊", "レプニン第3", 25, 11, 5, GUARD_ELITE),
  ...rusBnV("enzberg-3", "エンツベルク師団第3大隊", "エンツベルク第3", 20, 13, 2, GUARD_ELITE),

  /* ===== ロシア軍 予備（近衛旅団。欠け埋めに回る） ===== */
  ...rusBnH("guards-1", "プレオブラジェンスキー近衛連隊", "近衛プレオブラジェンスキー", 21, 12, 4, { quality: 2, cmdQuality: 2, str: 5 }),
  ...rusBnH("guards-2", "セミョーノフスキー近衛連隊", "近衛セミョーノフスキー", 21, 15, 4, { quality: 2, cmdQuality: 2, str: 5 }),

  /* ===== ロシア軍 竜騎兵（エーベルシュテット。野営地内） ===== */
  U("russia", "rus", "cav", "竜騎兵第1戦隊", "rus-drag", "竜騎兵", 24, 10, 4, 1, 4),
  U("russia", "rus", "cav", "竜騎兵第2戦隊", "rus-drag", "竜騎兵", 21, 11, 4, 1, 4),
  U("russia", "rus", "cav", "竜騎兵第3戦隊", "rus-drag", "竜騎兵", 22, 11, 4, 1, 4),
  U("russia", "rus", "cav", "竜騎兵第4戦隊", "rus-drag", "竜騎兵", 23, 11, 4, 1, 4),
  U("russia", "rus", "cav", "竜騎兵第5戦隊", "rus-drag", "竜騎兵", 24, 13, 4, 1, 4),
  U("russia", "rus", "cav", "竜騎兵第6戦隊", "rus-drag", "竜騎兵", 21, 14, 4, 1, 4),
  U("russia", "rus", "cav", "竜騎兵第7戦隊", "rus-drag", "竜騎兵", 25, 16, 4, 1, 4),
  U("russia", "rus", "cav", "竜騎兵第8戦隊", "rus-drag", "竜騎兵", 24, 17, 4, 1, 4),

  /* ===== モルダヴィア軽騎兵（カンテミール。質0） ===== */
  U("russia", "rus", "cav", "モルダヴィア騎兵第1戦隊", "mol-cav", "モルダヴィア騎兵", 25, 10, 3, 0, 1),
  U("russia", "rus", "cav", "モルダヴィア騎兵第2戦隊", "mol-cav", "モルダヴィア騎兵", 20, 11, 3, 0, 1),
  U("russia", "rus", "cav", "モルダヴィア騎兵第3戦隊", "mol-cav", "モルダヴィア騎兵", 24, 11, 3, 0, 1),
  U("russia", "rus", "cav", "モルダヴィア騎兵第4戦隊", "mol-cav", "モルダヴィア騎兵", 25, 15, 3, 0, 5),

  /* ===== ロシア軍 砲兵（約122門を4隊に抽象化。野営地内） ===== */
  U("russia", "rus", "art", "砲兵第1隊", null, null, 20, 12, 3, 1, 2),
  U("russia", "rus", "art", "砲兵第2隊", null, null, 21, 13, 3, 1, 4),
  U("russia", "rus", "art", "砲兵第3隊", null, null, 24, 14, 3, 1, 5),
  U("russia", "rus", "art", "砲兵第4隊", null, null, 24, 16, 3, 1, 5),

  /* ===== ロシア軍 指揮官 ===== */
  U("russia", "rus", "gen", "ピョートル1世", null, null, 22, 14, 3, 2, 4, { hq: true }),
  U("russia", "rus", "gen", "ボリス・シェレメーテフ", null, null, 23, 16, 3, 1, 4),

  /* ===== オスマン軍 イェニチェリ（南の主力） =====
     第1線4個大隊はオルタの精鋭（質2）。史実の第一波強襲は
     陣地の南面へ向かった */
  ...ottBnH("jan-1", "イェニチェリ第1大隊", "イェニチェリ第1", 5, 24, 1, { quality: 2 }),
  ...ottBnH("jan-2", "イェニチェリ第2大隊", "イェニチェリ第2", 10, 24, 1, { quality: 2 }),
  ...ottBnH("jan-3", "イェニチェリ第3大隊", "イェニチェリ第3", 15, 24, 1, { quality: 2 }),
  ...ottBnH("jan-4", "イェニチェリ第4大隊", "イェニチェリ第4", 20, 24, 1, { quality: 2 }),
  /* 第2線（質1） */
  ...ottBnH("jan-5", "イェニチェリ第5大隊", "イェニチェリ第5", 7, 28, 1, {}),
  ...ottBnH("jan-6", "イェニチェリ第6大隊", "イェニチェリ第6", 13, 28, 1, {}),
  /* 西の分遣（質1） */
  ...ottBnH("jan-8", "イェニチェリ第8大隊", "イェニチェリ第8", 3, 11, 0, {}),
  ...ottBnH("jan-9", "イェニチェリ第9大隊", "イェニチェリ第9", 2, 20, 0, {}),
  /* 北の分遣（質1） */
  ...ottBnH("jan-10", "イェニチェリ第10大隊", "イェニチェリ第10", 19, 5, 4, {}),

  /* ===== オスマン軍 地方兵（質0） ===== */
  ...ottBnH("prov-1", "地方兵第1大隊", "地方兵第1", 4, 29, 1, { quality: 0 }),
  ...ottBnH("prov-4", "地方兵第4大隊", "地方兵第4", 2, 14, 0, { quality: 0 }),
  ...ottBnH("prov-5", "地方兵第5大隊", "地方兵第5", 1, 23, 0, { quality: 0 }),
  ...ottBnH("prov-6", "地方兵第6大隊", "地方兵第6", 2, 5, 0, { quality: 0 }),

  /* ===== オスマン軍 スィパーヒー（質1） ===== */
  U("sweden", "ott", "cav", "スィパーヒー第1戦隊", "sipahi", "スィパーヒー", 2, 24, 4, 1, 1),
  U("sweden", "ott", "cav", "スィパーヒー第2戦隊", "sipahi", "スィパーヒー", 3, 26, 4, 1, 1),
  U("sweden", "ott", "cav", "スィパーヒー第3戦隊", "sipahi", "スィパーヒー", 4, 28, 4, 1, 1),
  U("sweden", "ott", "cav", "スィパーヒー第4戦隊", "sipahi", "スィパーヒー", 1, 21, 4, 1, 0),
  U("sweden", "ott", "cav", "スィパーヒー第5戦隊", "sipahi", "スィパーヒー", 25, 23, 4, 1, 1),
  U("sweden", "ott", "cav", "スィパーヒー第6戦隊", "sipahi", "スィパーヒー", 26, 24, 4, 1, 1),
  U("sweden", "ott", "cav", "スィパーヒー第7戦隊", "sipahi", "スィパーヒー", 24, 25, 4, 1, 1),
  U("sweden", "ott", "cav", "スィパーヒー第8戦隊", "sipahi", "スィパーヒー", 24, 27, 4, 1, 1),
  U("sweden", "ott", "cav", "スィパーヒー第9戦隊", "sipahi", "スィパーヒー", 1, 9, 4, 1, 0),
  U("sweden", "ott", "cav", "スィパーヒー第10戦隊", "sipahi", "スィパーヒー", 2, 17, 4, 1, 0),
  U("sweden", "ott", "cav", "スィパーヒー第11戦隊", "sipahi", "スィパーヒー", 3, 16, 4, 1, 0),
  U("sweden", "ott", "cav", "スィパーヒー第12戦隊", "sipahi", "スィパーヒー", 1, 25, 4, 1, 1),
  U("sweden", "ott", "cav", "スィパーヒー第13戦隊", "sipahi", "スィパーヒー", 13, 2, 4, 1, 4),
  U("sweden", "ott", "cav", "スィパーヒー第14戦隊", "sipahi", "スィパーヒー", 20, 3, 4, 1, 4),

  /* ===== タタール騎兵（質0。北と河岸に展開し、包囲環の外側を固める） ===== */
  U("sweden", "tat", "cav", "タタール騎兵第1戦隊", "tatar", "タタール騎兵", 5, 1, 3, 0, 4),
  U("sweden", "tat", "cav", "タタール騎兵第2戦隊", "tatar", "タタール騎兵", 9, 2, 3, 0, 4),
  U("sweden", "tat", "cav", "タタール騎兵第3戦隊", "tatar", "タタール騎兵", 13, 3, 3, 0, 4),
  U("sweden", "tat", "cav", "タタール騎兵第4戦隊", "tatar", "タタール騎兵", 17, 1, 3, 0, 4),
  U("sweden", "tat", "cav", "タタール騎兵第5戦隊", "tatar", "タタール騎兵", 22, 2, 3, 0, 4),
  U("sweden", "tat", "cav", "タタール騎兵第6戦隊", "tatar", "タタール騎兵", 25, 3, 3, 0, 4),
  U("sweden", "tat", "cav", "タタール騎兵第7戦隊", "tatar", "タタール騎兵", 27, 6, 3, 0, 3),
  U("sweden", "tat", "cav", "タタール騎兵第8戦隊", "tatar", "タタール騎兵", 27, 9, 3, 0, 3),
  U("sweden", "tat", "cav", "タタール騎兵第9戦隊", "tatar", "タタール騎兵", 27, 13, 3, 0, 3),
  U("sweden", "tat", "cav", "タタール騎兵第10戦隊", "tatar", "タタール騎兵", 27, 16, 3, 0, 3),
  U("sweden", "tat", "cav", "タタール騎兵第11戦隊", "tatar", "タタール騎兵", 27, 21, 3, 0, 3),
  U("sweden", "tat", "cav", "タタール騎兵第12戦隊", "tatar", "タタール騎兵", 27, 25, 3, 0, 3),
  U("sweden", "tat", "cav", "タタール騎兵第13戦隊", "tatar", "タタール騎兵", 1, 5, 3, 0, 0),
  U("sweden", "tat", "cav", "タタール騎兵第14戦隊", "tatar", "タタール騎兵", 8, 29, 3, 0, 1),

  /* ===== オスマン軍 砲兵（約300門の三日月形配置を6隊に抽象化） ===== */
  U("sweden", "ott", "art", "砲兵第1隊", null, null, 12, 23, 3, 1, 1),
  U("sweden", "ott", "art", "砲兵第2隊", null, null, 16, 22, 3, 1, 1),
  U("sweden", "ott", "art", "砲兵第3隊", null, null, 17, 23, 3, 1, 1),
  U("sweden", "ott", "art", "砲兵第4隊", null, null, 20, 23, 3, 1, 1),
  U("sweden", "ott", "art", "砲兵第5隊", null, null, 10, 7, 3, 1, 0),
  U("sweden", "ott", "art", "砲兵第6隊", null, null, 9, 12, 3, 1, 0),

  /* ===== オスマン軍 指揮官 ===== */
  U("sweden", "ott", "cav", "バルダジ・メフメト・パシャ", null, null, 14, 27, 4, 2, 1, { general: true }),
  U("sweden", "tat", "cav", "デヴレト・ギレイ2世", null, null, 15, 2, 3, 1, 4, { general: true }),
  U("sweden", "ott", "gen", "イェニチェリ・アーガ", null, null, 14, 25, 3, 1, 1),
];

const LABELS = [
  { text: "プルート川", col: 27, row: 1, size: 12 },
  { text: "スタニレシュティ", col: 18, row: 5, size: 11 },
  { text: "ロシア軍野営陣地", col: 19, row: 20, size: 12 },
  { text: "稜線（オスマン砲兵）", col: 7, row: 22, size: 11 },
  { text: "ヤシ方面", col: 3, row: 28, size: 11 },
];

const SCENARIO = {
  id: "pruth-1711-tactical",
  title: "プルート 1711・戦術級",
  subtitle: "1711年7月19日〜22日 — スタニレシュティの包囲",
  version: "0.13",
  foeSide: "russia",
  topSide: "russia",
  rows: 30, cols: 30,
  maxTurns: 24,
  worldW: 1446, worldH: 1230,
  lsPrefix: "pruth1711tactical",
  sideLabels: { sweden: "オスマン軍", foe: "ロシア軍" },
  // 画面の上＝史実の北、下＝南（オスマン軍主力の来路）、
  // 左＝西（ヤシ方面）、右＝東（プルート川）。
  compassDirs: { normal: ["北", "東", "南", "西"], flipped: ["南", "西", "北", "東"] },
  map: MAP,
  terrain: TERRAIN,
  units: UNITS,
  labels: LABELS,
  worksChar: "t",
  worksChars: ["t"],
  breachRow: 4, // オスマン歩兵がこの行以北（row<=4）に達したらロシア軍の背後深く入ったものとする
  holdLimitRow: 21, // ロシア歩兵AIの反撃はこの行より南へは出ない（野営陣地の保持が目的）
  shockLabel: "ロシア軍",
  collapse: { threshold: 68, offset: 68, text: "⚠ ロシア軍は総崩れとなった。兵はプルート川へ敗走し始める。" },
  hqRefuge: { col: 24, row: 14 }, // ピョートルが退く先（野営陣地の奥、河寄り）
  artGoal: null,
  smokeAt: null,
  flagFamilies: { ott: [2, 4, 8, 9, 11], tat: [2, 9, 11, 4] },
  orderSfx: { sweden: { sfx: "order", skipSquare: true } },
  assetVer: "20261213-pruth1",
  theme: {
    treeFill: "rgba(96,125,78,0.9)", plainStroke: "rgba(148,138,88,0.4)",
    hillFill: "rgba(150,132,84,0.55)", hillShade: "rgba(110,96,58,0.35)",
    worksFill: "rgba(122,95,52,0.75)", worksHi: "rgba(146,118,66,0.8)",
    worksBandA: "rgba(122,95,52,0.50)", worksBandB: "rgba(150,120,68,0.55)",
    roadEdge: "rgba(160,145,105,0.9)", roadFill: "#f0e8d2",
  },
  unitArt: {
    inf: { sweden: "images/saxon-infantry.webp", russia: "images/russian-line.webp" },
    art: { sweden: "images/saxon-artillery.webp", russia: "images/russian-artillery.webp" },
    cav: { sweden: "images/saxon-cavalry.webp", russia: "images/russian-cavalry.webp" },
  },
  unitArtAlt: {
    "images/saxon-infantry.webp": "行進する歩兵（同時代の汎用画材）",
    "images/russian-line.webp": "戦列を組むロシア銃兵",
    "images/saxon-artillery.webp": "砲撃する砲兵（同時代の汎用画材）",
    "images/russian-artillery.webp": "砲撃するロシア砲兵",
    "images/saxon-cavalry.webp": "騎兵（同時代の汎用画材）",
    "images/russian-cavalry.webp": "ロシア竜騎兵",
  },
  texts: {
    columnFormNote: "射撃／白兵の戦闘力は半分",
    hqDeath: { title: "ロシア軍の勝利", text: "バルダジ・メフメト・パシャが倒れた。大宰相を失ったオスマン軍は包囲を解き、ロシア軍は危機を脱した。" },
    foeGone: "戦場にロシア軍の中隊は残っていない。",
    sweGone: { title: "ロシア軍の勝利", text: "オスマン軍の攻勢は潰えた。包囲は解かれ、ロシア軍は陣地を守り抜いた。" },
  },
  /* 本作固有の設定 */
  waterHexes: [[27, 12], [27, 15], [27, 18]], // プルート河岸の取水点（ロシア軍の水）
  campBox: { c0: 19, c1: 26, r0: 9, r1: 18 }, // 野営陣地の環（この内側にオスマン中隊がいる間は講和が成立しない）
};
