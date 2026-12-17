"use strict";
/* ヘルシンボリ 1710・戦術級 シナリオデータ（地図・編成）
   1710年2月28日（スウェーデン暦）、スコーネのヘルシンボリ北方。
   1709年11月にローへ上陸してスコーネの大半を占領したデンマーク軍
   （ランカウ指揮、歩兵10,000・騎兵4,000）はヘルシンボリ北方に集中し、
   砲兵をリングストルプの丘に置いた。マグヌス・ステンボックが急ぎ
   編成したスウェーデン再建軍（歩兵10個連隊・騎兵9個連隊・砲34門）は
   西へ迂回し、アッレルム経由でデンマーク軍の海側の側面を突こうとした。
   28日朝の濃霧が晴れると、双方は相手の実際の位置に驚いた。
   盤面は史実の方位どおり北を上にして表示する。画面の上端＝北、
   左端（西）＝エーレスンド海峡とヘルシンボリ市街（デンマーク軍の
   退路）、下端＝南（スウェーデン軍の来路）、右端＝東。
   地形: . 平地 / r 街道 / V ヘルシンボリ市街 / h リングストルプの丘 /
         m 湿地・溝 / k 石垣 / ~ エーレスンド（海・進入不可）
   設計の正本は docs/helsingborg-1710-tactical-design.md。
   編成の主典拠は Wolke『The Swedish Army in the Great Northern War
   1700–21』（ラインの設計メモ docs/gnw-tactical-line-sources.md
   §3.3 経由）。両書とも個別連隊の完全な戦闘序列までは踏み込まない
   ため、連隊構成・配置は両書の数値に整合させた抽象化であり、
   要確認事項は DESIGN-NOTES に残す。 */

const MAP = [
  "~VVVVV........................",
  "~VVVVV........................",
  "~VVVVV....hhhhh...............",
  "~VVVV....hhhhhhh..............",
  "~VVVV....hhhhhhh..............",
  "~~r.......hhhhh...............",
  "~~r...........................",
  "~~r...........................",
  "~~r...rrrrrrrrrrr.............",
  "~~r.............r.............",
  "~~r..mmmm.......r..kkkk.......",
  "~~r.........mmmmr.......kkk...",
  "~~r...kkkk......r...mmmm......",
  "~~r......mmmm.kkr.............",
  "~~r........kkk..r.......mmmm..",
  "~~r.kkk.........rmmmm.........",
  "~~r.............r.............",
  "~~r.............r.............",
  "~~r.............r.............",
  "~~r.............r.............",
  "~~r.............r.............",
  "~~r.............r.............",
  "~~r.............r.............",
  "~~r.............r.............",
  "~~r.............r.............",
  "~~r.............r.............",
  "~~r.............r.............",
  "~~r.............r.............",
  "~~r.............r.............",
  "~~r.............r.............",
];

const TERRAIN = {
  ".": { name: "平地", cost: 2, def: 0, color: "#b7c184" },
  "r": { name: "街道", cost: 2, def: 0, color: "#e6dcbc" },
  "V": { name: "ヘルシンボリ市街", cost: 3, def: 1, color: "#cbb489" },
  "h": { name: "リングストルプの丘", cost: 3, def: 1, color: "#bfb183" },
  "m": { name: "湿地・溝", cost: 4, def: 0, color: "#8a9a6b" },
  "k": { name: "石垣", cost: 3, def: 1, color: "#9a958a" },
  "~": { name: "エーレスンド（海）", cost: Infinity, def: 0, color: "#7d9dbd" },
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
/* スウェーデン歩兵大隊（パイク比率1/3＝MPM。パイクを中央に置く当時の隊形） */
const sweBn = (id, full, short, col, row, o) => bn("sweden", "swe", id, full, short, col, row, "MPM", o || {});
/* デンマーク歩兵大隊（銃兵のみ。デンマーク歩兵のパイクはこの時期ほぼ退役） */
const denBn = (id, full, short, col, row, o) => bn("denmark", "den", id, full, short, col, row, "MMM", o || {});

const UNITS = [
  /* ===== スウェーデン軍 第1線（行17） =====
     中央にウップランド連隊とザクセン3個連隊（フラウシュタットの
     捕虜から編成。Wolke の記述どおり中央で隣り合う） */
  ...sweBn("nyinf-1", "新編歩兵第1連隊", "新編第1", 3, 17, { quality: 0 }),
  ...sweBn("allot-1", "割当歩兵第1連隊", "割当第1", 7, 17, {}),
  ...sweBn("saxon-1", "ザクセン第1連隊", "ザクセン第1", 11, 17, { quality: 0 }),
  ...sweBn("uppland-1", "ウップランド連隊第1大隊", "ウップランド第1", 15, 17, {}),
  ...sweBn("saxon-2", "ザクセン第2連隊", "ザクセン第2", 19, 17, { quality: 0 }),
  ...sweBn("uppland-2", "ウップランド連隊第2大隊", "ウップランド第2", 23, 17, {}),

  /* ===== スウェーデン軍 第1線の後方（行16。中央の厚み） ===== */
  ...sweBn("smaland", "スモーランド三・四倍編成連隊", "スモーランド", 13, 16, { quality: 0 }),
  ...sweBn("saxon-3", "ザクセン第3連隊", "ザクセン第3", 19, 16, { quality: 0 }),

  /* ===== スウェーデン軍 第2線（行20〜21） ===== */
  ...sweBn("nyinf-2", "新編歩兵第2連隊", "新編第2", 5, 20, { quality: 0 }),
  ...sweBn("allot-2", "割当歩兵第2連隊", "割当第2", 9, 20, {}),
  ...sweBn("allot-3", "割当歩兵第3連隊", "割当第3", 15, 20, {}),
  ...sweBn("allot-4", "割当歩兵第4連隊", "割当第4", 19, 20, {}),
  ...sweBn("nyinf-3", "新編歩兵第3連隊", "新編第3", 23, 20, { quality: 0 }),
  ...sweBn("nyinf-4", "新編歩兵第4連隊", "新編第4", 11, 21, { quality: 0 }),

  /* ===== スウェーデン軍 砲兵（34門を4隊に抽象化。第1線の後方、行19） ===== */
  U("sweden", "swe", "art", "野砲第1隊", null, null, 11, 19, 3, 1, 1),
  U("sweden", "swe", "art", "野砲第2隊", null, null, 14, 19, 3, 1, 1),
  U("sweden", "swe", "art", "野砲第3隊", null, null, 17, 19, 3, 1, 1),
  U("sweden", "swe", "art", "野砲第4隊", null, null, 20, 19, 3, 1, 1),

  /* ===== スウェーデン軍 騎兵 =====
     主力は西翼（海側）。デンマーク左翼を叩いてゼーラントへの
     退路を断つステンボックの計画の表現 */
  U("sweden", "swe", "cav", "西翼騎兵第1戦隊", "swe-cav-w", "西翼騎兵", 3, 14, 3, 1, 1),
  U("sweden", "swe", "cav", "西翼騎兵第2戦隊", "swe-cav-w", "西翼騎兵", 2, 15, 3, 1, 1),
  U("sweden", "swe", "cav", "西翼騎兵第3戦隊", "swe-cav-w", "西翼騎兵", 4, 15, 3, 1, 1),
  U("sweden", "swe", "cav", "西翼騎兵第4戦隊", "swe-cav-w", "西翼騎兵", 6, 16, 3, 1, 1),
  U("sweden", "swe", "cav", "西翼騎兵第5戦隊", "swe-cav-w", "西翼騎兵", 2, 17, 3, 1, 1),
  U("sweden", "swe", "cav", "西翼騎兵第6戦隊", "swe-cav-w", "西翼騎兵", 3, 18, 3, 1, 1),
  U("sweden", "swe", "cav", "西翼騎兵第7戦隊", "swe-cav-w", "西翼騎兵", 5, 18, 3, 1, 1),
  U("sweden", "swe", "cav", "西翼騎兵第8戦隊", "swe-cav-w", "西翼騎兵", 2, 19, 3, 1, 1),
  U("sweden", "swe", "cav", "西翼騎兵第9戦隊", "swe-cav-w", "西翼騎兵", 6, 19, 3, 1, 1),
  U("sweden", "swe", "cav", "西翼騎兵第10戦隊", "swe-cav-w", "西翼騎兵", 4, 20, 3, 1, 1),
  U("sweden", "swe", "cav", "東翼騎兵第1戦隊", "swe-cav-e", "東翼騎兵", 26, 16, 3, 1, 1),
  U("sweden", "swe", "cav", "東翼騎兵第2戦隊", "swe-cav-e", "東翼騎兵", 28, 16, 3, 1, 1),
  U("sweden", "swe", "cav", "東翼騎兵第3戦隊", "swe-cav-e", "東翼騎兵", 28, 17, 3, 1, 1),
  U("sweden", "swe", "cav", "東翼騎兵第4戦隊", "swe-cav-e", "東翼騎兵", 25, 18, 3, 1, 1),
  U("sweden", "swe", "cav", "東翼騎兵第5戦隊", "swe-cav-e", "東翼騎兵", 29, 18, 3, 1, 1),
  U("sweden", "swe", "cav", "東翼騎兵第6戦隊", "swe-cav-e", "東翼騎兵", 27, 19, 3, 1, 1),
  U("sweden", "swe", "cav", "中央騎兵第1戦隊", "swe-cav-c", "中央騎兵", 15, 21, 3, 1, 1),
  U("sweden", "swe", "cav", "中央騎兵第2戦隊", "swe-cav-c", "中央騎兵", 18, 21, 3, 1, 1),

  /* ===== スウェーデン軍 総司令官（第1線の後方中央） ===== */
  U("sweden", "swe", "gen", "マグヌス・ステンボック", null, null, 16, 18, 3, 2, 1, { hq: true }),

  /* ===== デンマーク軍 第1線（行8。その位置で戦う） =====
     霧が晴れて判明した実際の位置は、スウェーデン軍の迂回を
     読めていない形＝やや東へ寄せてある */
  ...denBn("den-1", "歩兵第1連隊", "歩兵第1", 5, 8, { extra: { guard: true } }),
  ...denBn("den-2", "歩兵第2連隊", "歩兵第2", 9, 8, { extra: { guard: true } }),
  ...denBn("den-3", "歩兵第3連隊", "歩兵第3", 13, 8, { extra: { guard: true } }),
  ...denBn("den-4", "歩兵第4連隊", "歩兵第4", 17, 8, { extra: { guard: true } }),
  ...denBn("den-5", "歩兵第5連隊", "歩兵第5", 21, 8, { extra: { guard: true } }),
  ...denBn("den-6", "歩兵第6連隊", "歩兵第6", 25, 8, { extra: { guard: true } }),

  /* ===== デンマーク軍 第2線（行6） =====
     西の2個大隊は近衛歩兵連隊と擲弾兵団。史実で殿を務めて
     主力をヘルシンボリへ退かせた精鋭（質2） */
  ...denBn("den-guard", "近衛歩兵連隊", "近衛歩兵", 5, 6, { quality: 2 }),
  ...denBn("den-gren", "擲弾兵団", "擲弾兵", 9, 6, { quality: 2 }),
  ...denBn("den-7", "歩兵第7連隊", "歩兵第7", 13, 6, {}),
  ...denBn("den-8", "歩兵第8連隊", "歩兵第8", 17, 6, {}),
  ...denBn("den-9", "歩兵第9連隊", "歩兵第9", 21, 6, {}),
  ...denBn("den-10", "歩兵第10連隊", "歩兵第10", 25, 6, {}),

  /* ===== デンマーク軍 予備（行5、丘の南） ===== */
  ...denBn("den-11", "歩兵第11連隊", "歩兵第11", 18, 5, {}),
  ...denBn("den-12", "歩兵第12連隊", "歩兵第12", 22, 5, {}),

  /* ===== デンマーク軍 砲兵（リングストルプの丘の陣地） ===== */
  U("denmark", "den", "art", "リングストルプ砲兵第1隊", null, null, 10, 3, 3, 1, 4),
  U("denmark", "den", "art", "リングストルプ砲兵第2隊", null, null, 12, 3, 3, 1, 4),
  U("denmark", "den", "art", "リングストルプ砲兵第3隊", null, null, 14, 4, 3, 1, 4),

  /* ===== デンマーク軍 騎兵 =====
     右翼（東）に厚い。史実では右翼騎兵の突撃が当初成功した */
  U("denmark", "den", "cav", "右翼騎兵第1戦隊", "den-cav-r", "右翼騎兵", 29, 5, 4, 1, 4),
  U("denmark", "den", "cav", "右翼騎兵第2戦隊", "den-cav-r", "右翼騎兵", 29, 6, 4, 1, 4),
  U("denmark", "den", "cav", "右翼騎兵第3戦隊", "den-cav-r", "右翼騎兵", 29, 7, 4, 1, 4),
  U("denmark", "den", "cav", "右翼騎兵第4戦隊", "den-cav-r", "右翼騎兵", 29, 8, 4, 1, 4),
  U("denmark", "den", "cav", "右翼騎兵第5戦隊", "den-cav-r", "右翼騎兵", 27, 9, 4, 1, 4),
  U("denmark", "den", "cav", "右翼騎兵第6戦隊", "den-cav-r", "右翼騎兵", 29, 9, 4, 1, 4),
  U("denmark", "den", "cav", "右翼騎兵第7戦隊", "den-cav-r", "右翼騎兵", 28, 10, 4, 1, 4),
  U("denmark", "den", "cav", "左翼騎兵第1戦隊", "den-cav-l", "左翼騎兵", 3, 6, 4, 1, 4),
  U("denmark", "den", "cav", "左翼騎兵第2戦隊", "den-cav-l", "左翼騎兵", 4, 7, 4, 1, 4),
  U("denmark", "den", "cav", "左翼騎兵第3戦隊", "den-cav-l", "左翼騎兵", 2, 8, 4, 1, 4),
  U("denmark", "den", "cav", "左翼騎兵第4戦隊", "den-cav-l", "左翼騎兵", 3, 9, 4, 1, 4),
  U("denmark", "den", "cav", "左翼騎兵第5戦隊", "den-cav-l", "左翼騎兵", 4, 10, 4, 1, 4),

  /* ===== デンマーク軍 総司令官（右翼の騎兵とともにある。
     騎兵ユニットとして表現した将軍。レスナヤのメンシコフと同じ作法） ===== */
  U("denmark", "den", "cav", "ヨルゲン・ランカウ", null, null, 28, 5, 4, 2, 4, { general: true }),
];

const LABELS = [
  { text: "ヘルシンボリ", col: 7, row: 1, size: 12 },
  { text: "リングストルプの丘", col: 17, row: 3, size: 11 },
  { text: "エーレスンド", col: 0, row: 14, size: 11 },
  { text: "湿地・溝・石垣の帯", col: 20, row: 13, size: 11 },
  { text: "アッレルム方面（スウェーデン軍の来路）", col: 7, row: 28, size: 11 },
];

const SCENARIO = {
  id: "helsingborg-1710-tactical",
  title: "ヘルシンボリ 1710・戦術級",
  subtitle: "1710年2月28日 — 濃霧の晴れ間、スコーネをめぐる決戦",
  version: "0.12",
  foeSide: "denmark",
  topSide: "denmark",
  rows: 30, cols: 30,
  maxTurns: 24,
  worldW: 1446, worldH: 1230,
  lsPrefix: "helsingborgTactical",
  sideLabels: { sweden: "スウェーデン軍", foe: "デンマーク軍" },
  // 画面の上＝史実の北（ヘルシンボリとゼーラントへの渡船場）、
  // 下＝南（スウェーデン軍の来路）、左＝西（エーレスンド）、右＝東。
  // 本作は対峙軸が南北のため、ライン他作のような90度回転は行わない。
  compassDirs: { normal: ["北", "東", "南", "西"], flipped: ["南", "西", "北", "東"] },
  map: MAP,
  terrain: TERRAIN,
  units: UNITS,
  labels: LABELS,
  worksChar: "t",
  worksChars: ["t"],
  breachRow: 5, // スウェーデン歩兵がこの行以北（row<=5）に達したらデンマーク戦列の背後（丘・市街の線）に迫ったものとする
  holdLimitRow: 13, // デンマーク歩兵AIの前進はこの行より南（分断地形帯の南縁）へは出ない
  shockLabel: "デンマーク軍",
  collapse: { threshold: 46, offset: 38, text: "⚠ デンマーク軍は総崩れとなった。兵はヘルシンボリへ敗走し始める。" },
  hqRefuge: { col: 3, row: 2 }, // ランカウが退く先（ヘルシンボリ市街）
  artGoal: null,
  smokeAt: null,
  flagFamilies: { swe: [0, 3, 5, 7], den: [1, 4, 8, 10] },
  orderSfx: { sweden: { sfx: "order", skipSquare: true } },
  assetVer: "20261213-helsingborg1",
  theme: {
    treeFill: "rgba(96,125,78,0.9)", plainStroke: "rgba(148,138,88,0.4)",
    hillFill: "rgba(150,132,84,0.55)", hillShade: "rgba(110,96,58,0.35)",
    worksFill: "rgba(122,95,52,0.75)", worksHi: "rgba(146,118,66,0.8)",
    worksBandA: "rgba(122,95,52,0.50)", worksBandB: "rgba(150,120,68,0.55)",
    roadEdge: "rgba(160,145,105,0.9)", roadFill: "#f0e8d2",
  },
  texts: {
    columnFormNote: "射撃／白兵の戦闘力は半分",
    hqDeath: { title: "デンマーク軍の勝利", text: "ステンボックが戦死した。王の信頼厚い老将を失った再建軍は崩れ、デンマーク軍のスコーネ保持は確実となった。" },
    foeGone: "戦場にデンマーク軍の中隊は残っていない。",
    sweGone: { title: "デンマーク軍の勝利", text: "ステンボックの再建軍は壊滅した。デンマーク軍はスコーネを守り抜いた。" },
  },
  /* 本作固有の設定 */
  escapeHexes: [[1, 0], [1, 1], [1, 2], [1, 3], [1, 4]], // ヘルシンボリ市街の西端（ゼーラントへの渡船場。デンマーク軍の退路）
};
