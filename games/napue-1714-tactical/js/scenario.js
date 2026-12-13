// ナプエ 1714（ストルキュロの戦い）シナリオ定義
// 1714年2月19日、オストロボスニアのナプエ村付近。凍結したキュロン川の北岸に
// アルムフェルトのスウェーデン＝フィンランド軍（約5,100）が陣を敷き、
// ゴリツィンのロシア軍（約9,000〜11,000）が南から進攻する。
// 真冬の雪原、凍結した川、そして西方の森を迂回するロシア軍の大機動。
// フィンランド防衛戦の決着となった戦い。
// 攻勢側（ロシア）をエンジンの "sweden" スロットに、守備側（スウェーデン）を
// foe スロットに置く（プルート1711方式）。表示名は sideLabels で読み替える。
// 設計の正本は docs/napue-1714-tactical-design.md。
"use strict";

const TERRAIN = {
  ".": { name: "雪原", cost: 3, def: 0, color: "#dde3e8" },
  "r": { name: "街道", cost: 2, def: 0, color: "#e6dfc8" },
  "V": { name: "村", cost: 3, def: 1, color: "#c9b18a" },
  "h": { name: "丘", cost: 3, def: 1, color: "#ccd2cc" },
  "w": { name: "森", cost: 4, def: 2, color: "#42563c" },
  "f": { name: "凍結した川", cost: 3, def: 0, color: "#a8c8e0" },
};

const SCENARIO = {
  id: "napue-1714",
  title: "ナプエ 1714",
  subtitle: "ストルキュロの戦い ― フィンランド防衛戦の決着",
  version: "0.11",
  engine: "1.0",
  foeSide: "finland",
  sideLabels: { sweden: "ロシア軍", foe: "スウェーデン軍" },
  topSide: "finland",
  cols: 30,
  rows: 30,
  maxTurns: 20,
  startTime: "1714年2月19日 11:00",
  endTime: "16:00",
  blizzardFrom: 1,
  terrain: TERRAIN,
  map: [
    "..............r...............",
    "..............r...............",
    "..............r...............",
    "wwww..........r...............",
    "wwww..........r...............",
    "wwww..........r...............",
    "wwwww.........r...............",
    "wwwww.........r...............",
    "wwwwww........r...............",
    "wwwww.........r...............",
    "wwwww.......VVhVV.............",
    "wwwww.......VVVhV.............",
    "wwwww.........ffffffffffffffff",
    "ffffffffffffffffffff..........",
    "wwwww.....................wwww",
    "rrrrrrrrrrrrrrr...........wwww",
    "wwwww.....................wwww",
    "wwwww....................wwwww",
    "wwwwww.............ww.....wwww",
    "wwwww.....................wwww",
    "wwwww...ww.................www",
    "wwww.................VVV...www",
    "wwww.................VV....www",
    "wwww.......w..................",
    "..............r...............",
    "..............r...............",
    "..............r...............",
    "..............r...............",
    "..............r...............",
    "..............r...............",
  ],
  // スウェーデン軍（foe）の反撃限界。第一線は行9、川は行12〜13。
  // 反撃は行6（第二線の位置）以北へは引かず、行16以南へは出ない。
  breachRow: 6,
  holdLimitRow: 16,
  // スウェーデン軍の崩壊（プルート1711の包囲崩壊モデル）。
  // 衝撃は中隊壊滅+1・司令部+2・将軍+3、背面攻撃と突撃成功でさらに+1。
  collapse: { threshold: 34, offset: 26, text: "⚠ スウェーデン軍は総崩れとなった。兵は北の街道へ敗走し始める。" },
  // スウェーデン軍の脱出ヘックス（北端の街道周辺。ヤコブスタードへの退路）
  escapeHexes: [[12, 0], [13, 0], [14, 0], [15, 0], [16, 0], [17, 0]],
  shockLabel: "スウェーデン軍",
  // アルムフェルトが退避する先（北端の街道。脱出路の付け根）
  hqRefuge: { col: 14, row: 1 },
  worldW: 1446,
  worldH: 1230,
  lsPrefix: "napueTactical",
  assetVer: "20261213-napue1",
  worksChar: "t",
  worksChars: ["t"],
  artGoal: null,
  smokeAt: null,
  orderSfx: { sweden: { sfx: "order", skipSquare: true } },
  labels: [
    { text: "ヤコブスタード方面（スウェーデン軍の退路）", col: 15, row: 1, size: 11 },
    { text: "ナプエ村", col: 14, row: 10, size: 12 },
    { text: "キュロン川（凍結）", col: 23, row: 13, size: 11 },
    { text: "西の森（ロシア軍迂回部隊）", col: 2, row: 19, size: 11 },
    { text: "ラウロラ村", col: 22, row: 22, size: 11 },
    { text: "イルマヨキ方面（ロシア軍の来路）", col: 15, row: 28, size: 11 },
  ],
  theme: {
    treeFill: "rgba(70,95,66,0.9)", plainStroke: "rgba(120,135,150,0.4)",
    hillFill: "rgba(170,175,168,0.55)", hillShade: "rgba(120,128,122,0.35)",
    worksFill: "rgba(122,95,52,0.75)", worksHi: "rgba(146,118,66,0.8)",
    worksBandA: "rgba(122,95,52,0.50)", worksBandB: "rgba(150,120,68,0.55)",
    roadEdge: "rgba(160,150,115,0.9)", roadFill: "#efe8d0",
  },
  flagFamilies: { rus: [1, 4, 8, 10], swe: [0, 3, 5, 7] },
  compassDirs: { normal: ["北", "東", "南", "西"], flipped: ["南", "西", "北", "東"] },
  texts: {
    columnFormNote: "射撃／白兵の戦闘力は半分",
    intro: "1714年2月19日、オストロボスニアのナプエ村。アルムフェルトのフィンランド軍は凍結したキュロン川の北岸に陣を敷き、ゴリツィンのロシア軍を待つ。深雪の原野を、数で倍するロシア軍が北上してくる――そして西方の森には、大きく迂回する竜騎兵とコサックの影があった。",
    hqDeath: { title: "ゴリツィン戦死", text: "ロシア軍総指揮官ゴリツィン中将が戦死した。遠征軍は指揮を失い、攻勢は止まった。" },
    foeGone: "スウェーデン軍は壊滅した。",
    sweGone: { title: "ロシア軍の壊滅", text: "ゴリツィンの遠征軍は壊滅した。フィンランドの冬がロシア軍を呑んだのだ。" },
  },
};

function U(side, nation, type, name, bn, bnName, col, row, str, quality, face, extra) {
  return Object.assign({ side, nation, type, name, bn, bnName, col, row, str, quality, face: face == null ? (side === "sweden" ? 1 : 4) : face }, extra || {});
}
// 大隊（司令部＋中隊 str-1）。横隊の向きに並べる
function bnH(side, nation, name, bn, col, row, str, quality, face, extra) {
  const us = [U(side, nation, "cmd", name, bn, name, col, row, 2, quality, face, extra)];
  for (let i = 1; i < str; i++) us.push(U(side, nation, "mus", `第${i}中隊`, bn, name, col + i, row, 2, quality, face, extra));
  return us;
}
// 大隊（縦隊で下向きに並べる。森の中の迂回部隊用）
function bnV(side, nation, name, bn, col, row, str, quality, face, extra) {
  const us = [U(side, nation, "cmd", name, bn, name, col, row, 2, quality, face, extra)];
  for (let i = 1; i < str; i++) us.push(U(side, nation, "mus", `第${i}中隊`, bn, name, col, row + i, 2, quality, face, extra));
  return us;
}

SCENARIO.units = [
  // ===== スウェーデン＝フィンランド軍（foe / "finland"、画面の上がわ） =====
  // 第一線（行9）。川の北岸の主陣地。西から東へ
  ...bnH("finland", "swe", "オーボ連隊", "abo", 5, 9, 4, 1, 4, { guard: true }),
  ...bnH("finland", "swe", "エストロボスニア連隊", "osterbotten", 10, 9, 4, 1, 4, { guard: true }),
  ...bnH("finland", "swe", "サヴォラクス連隊", "savolax", 15, 9, 4, 1, 4, { guard: true }),
  ...bnH("finland", "swe", "ビョルネボリ連隊", "bjorneborg", 20, 9, 4, 1, 4, { guard: true }),
  ...bnH("finland", "swe", "ニューランド連隊", "nyland", 25, 9, 3, 1, 4, { guard: true }),
  // 第二線（行6）。予備
  ...bnH("finland", "swe", "タヴァステフス連隊", "tavastehus", 6, 6, 3, 1, 4),
  ...bnH("finland", "swe", "ヴァットラング大隊", "wattrang", 11, 6, 3, 1, 4),
  ...bnH("finland", "swe", "ヴィボリ連隊", "viborg", 16, 6, 2, 1, 4),
  ...bnH("finland", "swe", "農民兵第1大隊", "militia1", 20, 6, 3, 0, 4),
  ...bnH("finland", "swe", "農民兵第2大隊", "militia2", 24, 6, 3, 0, 4),
  // 東翼の騎兵（北岸の右翼）
  U("finland", "swe", "cav", "カレリア騎兵戦隊", "karelian", "カレリア騎兵", 27, 10, 3, 1, 4),
  U("finland", "swe", "cav", "ブラーケル竜騎兵戦隊", "brakel", "ブラーケル竜騎兵", 28, 11, 3, 1, 4),
  U("finland", "swe", "cav", "インゲルマンランド竜騎兵戦隊", "ingermanland", "インゲルマンランド竜騎兵", 25, 11, 3, 1, 4),
  // 砲兵（ナプエの丘と左翼）
  U("finland", "swe", "art", "砲兵第1隊", "art", "砲兵隊", 14, 10, 3, 1, 4),
  U("finland", "swe", "art", "砲兵第2隊", "art", "砲兵隊", 6, 8, 2, 1, 4),
  // ド・ラ・バールの前進騎兵集団（川の南、南西。チェキンの進路を遮る）
  U("finland", "swe", "cav", "ド・ラ・バール", "delabarre", "ド・ラ・バール騎兵集団", 6, 15, 3, 1, 4, { general: true }),
  U("finland", "swe", "cav", "オーボ＆ビョルネボリ騎兵第1戦隊", "abobjorneborg", "オーボ＆ビョルネボリ騎兵", 5, 16, 3, 1, 4),
  U("finland", "swe", "cav", "オーボ＆ビョルネボリ騎兵第2戦隊", "abobjorneborg", "オーボ＆ビョルネボリ騎兵", 7, 16, 3, 1, 4),
  U("finland", "swe", "cav", "オーボ＆ビョルネボリ騎兵第3戦隊", "abobjorneborg", "オーボ＆ビョルネボリ騎兵", 6, 17, 3, 1, 4),
  U("finland", "swe", "cav", "ニューランド＆タヴァステフス騎兵第1戦隊", "nylandtavastehus", "ニューランド＆タヴァステフス騎兵", 9, 16, 3, 1, 4),
  U("finland", "swe", "cav", "ニューランド＆タヴァステフス騎兵第2戦隊", "nylandtavastehus", "ニューランド＆タヴァステフス騎兵", 8, 17, 3, 1, 4),
  U("finland", "swe", "cav", "ツィージング戦隊", "ziesing", "ツィージング戦隊", 10, 17, 3, 1, 4),
  // 総指揮官
  U("finland", "swe", "gen", "アルムフェルト", "hq", "アルムフェルト", 14, 4, 3, 2, 4, { hq: true }),

  // ===== ロシア軍（"sweden" スロット、画面の下がわ） =====
  // 主戦力第一線（行25）
  ...bnH("sweden", "rus", "擲弾兵連隊", "grenadiers", 8, 25, 5, 2, 1),
  ...bnH("sweden", "rus", "歩兵第1大隊", "inf1", 14, 25, 4, 1, 1),
  ...bnH("sweden", "rus", "歩兵第2大隊", "inf2", 19, 25, 4, 1, 1),
  ...bnH("sweden", "rus", "歩兵第3大隊", "inf3", 24, 25, 4, 1, 1),
  // 主戦力第二線（行27）
  ...bnH("sweden", "rus", "ヴェリコルーキ連隊", "velikolutsky", 8, 27, 4, 1, 1),
  ...bnH("sweden", "rus", "歩兵第4大隊", "inf4", 13, 27, 4, 1, 1),
  ...bnH("sweden", "rus", "歩兵第5大隊", "inf5", 18, 27, 4, 1, 1),
  ...bnH("sweden", "rus", "歩兵第6大隊", "inf6", 23, 27, 4, 1, 1),
  // チェキン旅団の竜騎兵（南西。川の南岸沿いの接近路）
  U("sweden", "rus", "cav", "チェキン", "chekin", "チェキン旅団", 3, 25, 3, 1, 1, { general: true }),
  U("sweden", "rus", "cav", "チェキン旅団竜騎兵第1戦隊", "chekin-drag", "チェキン旅団竜騎兵", 2, 25, 3, 1, 1),
  U("sweden", "rus", "cav", "チェキン旅団竜騎兵第2戦隊", "chekin-drag", "チェキン旅団竜騎兵", 4, 25, 3, 1, 1),
  U("sweden", "rus", "cav", "チェキン旅団竜騎兵第3戦隊", "chekin-drag", "チェキン旅団竜騎兵", 3, 26, 3, 1, 1),
  U("sweden", "rus", "cav", "チェキン旅団竜騎兵第4戦隊", "chekin-drag", "チェキン旅団竜騎兵", 5, 26, 3, 1, 1),
  U("sweden", "rus", "cav", "チェキン旅団竜騎兵第5戦隊", "chekin-drag", "チェキン旅団竜騎兵", 2, 27, 3, 1, 1),
  U("sweden", "rus", "cav", "チェキン旅団竜騎兵第6戦隊", "chekin-drag", "チェキン旅団竜騎兵", 4, 27, 3, 1, 1),
  // チェルネツォフ旅団の竜騎兵とコサック（東南）
  U("sweden", "rus", "cav", "チェルネツォフ旅団竜騎兵第1戦隊", "chernetsov-drag", "チェルネツォフ旅団竜騎兵", 25, 22, 3, 1, 1),
  U("sweden", "rus", "cav", "チェルネツォフ旅団竜騎兵第2戦隊", "chernetsov-drag", "チェルネツォフ旅団竜騎兵", 26, 23, 3, 1, 1),
  U("sweden", "rus", "cav", "チェルネツォフ旅団竜騎兵第3戦隊", "chernetsov-drag", "チェルネツォフ旅団竜騎兵", 28, 23, 3, 1, 1),
  U("sweden", "rus", "cav", "チェルネツォフ旅団竜騎兵第4戦隊", "chernetsov-drag", "チェルネツォフ旅団竜騎兵", 25, 24, 3, 1, 1),
  U("sweden", "rus", "cav", "チェルネツォフ旅団竜騎兵第5戦隊", "chernetsov-drag", "チェルネツォフ旅団竜騎兵", 27, 24, 3, 1, 1),
  U("sweden", "rus", "cav", "チェルネツォフ旅団竜騎兵第6戦隊", "chernetsov-drag", "チェルネツォフ旅団竜騎兵", 24, 26, 3, 1, 1),
  U("sweden", "rus", "cav", "ドン・コサック第1戦隊", "cossacks", "ドン・コサック", 28, 25, 3, 0, 1),
  U("sweden", "rus", "cav", "ドン・コサック第2戦隊", "cossacks", "ドン・コサック", 27, 26, 3, 0, 1),
  // 迂回部隊（西の森。フィンランド軍の背後を衝く）
  ...bnV("sweden", "rus", "歩兵第7大隊", "inf7", 0, 17, 4, 1, 1),
  ...bnV("sweden", "rus", "歩兵第8大隊", "inf8", 0, 21, 4, 1, 1),
  U("sweden", "rus", "cav", "迂回竜騎兵第1戦隊", "env-drag", "迂回竜騎兵", 1, 15, 3, 1, 1),
  U("sweden", "rus", "cav", "迂回竜騎兵第2戦隊", "env-drag", "迂回竜騎兵", 3, 14, 3, 1, 1),
  U("sweden", "rus", "cav", "迂回竜騎兵第3戦隊", "env-drag", "迂回竜騎兵", 2, 16, 3, 1, 1),
  U("sweden", "rus", "cav", "迂回コサック第1戦隊", "env-cossacks", "迂回コサック", 1, 12, 3, 0, 1),
  U("sweden", "rus", "cav", "迂回コサック第2戦隊", "env-cossacks", "迂回コサック", 2, 11, 3, 0, 1),
  U("sweden", "rus", "cav", "迂回コサック第3戦隊", "env-cossacks", "迂回コサック", 0, 14, 3, 0, 1),
  // 砲兵
  U("sweden", "rus", "art", "砲兵第1隊", "art", "砲兵隊", 16, 26, 3, 1, 1),
  U("sweden", "rus", "art", "砲兵第2隊", "art", "砲兵隊", 6, 24, 3, 1, 1),
  // 指揮官（ゴリツィンは hq ではない。彼の戦死で即時敗北にはしない）
  U("sweden", "rus", "gen", "ゴリツィン", "golitsyn", "ゴリツィン", 15, 28, 3, 2, 1),
  U("sweden", "rus", "gen", "ブトゥルリン", "buturlin", "ブトゥルリン", 12, 26, 3, 1, 1),
];
