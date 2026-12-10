"use strict";
/* ホロフチン 1708・戦術級 シナリオデータ（地図・編成）
   1708年7月3日（旧暦。スウェーデン暦7月4日、新暦7月14日）、現ベラルーシの
   ホロフチン付近。カール12世のスウェーデン軍 約12,500 が、ヴァビチ川
   （ドゥルト川の湿地性の支流）の東岸に陣地を築いたロシア軍を、雨中の
   夜明けに強襲した会戦。ロシア軍は近傍に28,000〜39,000を擁したが、
   分散した宿営と連携の失敗のため、実際に戦ったのはレプニンの師団を
   中心とする約9,000にとどまった。
   盤面はラインの作法で90度回転して表示する。画面の下端＝史実の西
   （スウェーデン軍の来攻方向）、上端＝史実の東（ロシア軍の後方・
   シュクロフ方面への退路）、左端＝史実の南（ゴルツ）、右端＝史実の北
   （シェレメーテフ／ヴァシリキ）。
   地形: . 平地 / r 街道 / V 村落 / w 林 / f ヴァビチ川（渡河可能） /
         B 橋 / m 湿地 / t 築城線 / o 未完の築城 / c 輜重地帯（野営地）
   設計の正本は docs/holowczyn-1708-tactical-design.md。
   編成の主典拠は Wyre Forest Gamers のシナリオ編成表（Velikanov 協力）。 */

const MAP = [
  "......................wrrrrr..",
  "........w.........w.....rr....",
  "...w...........w........rr....",
  "......ww................rr....",
  "........................rr....",
  "..........w............VVr....",
  "..rrrrrrrrrrrrrrrrrrrrrrrrrr..",
  "....VV..................w.....",
  "..w..........ww..........w....",
  "..........w.mwmw..............",
  "...........mwwmmw.............",
  "...........wmwmwm.............",
  ".tttttttooomwmwmwmwttttttttt..",
  "fffffffffffmmmmmmmmfffffBBffff",
  "fffffffffffmmmmmmmmfffffBBffff",
  "..........m.mmrm.mm...........",
  ".....w.....m..r..m....ww......",
  "......w.......r.....w.........",
  "..............r.........w.....",
  "...ww.........r...............",
  "..............r..........w....",
  ".......w......r...............",
  "..............r...............",
  "..........w...r....w..........",
  "..............r...............",
  "....w.........r...........w...",
  "...........cccrccc............",
  "...........cccrccc............",
  "...........cccrccc............",
  "..w...........r............w..",
];

const TERRAIN = {
  ".": { name: "平地", cost: 2, def: 0, color: "#b7c184" },
  "r": { name: "街道", cost: 2, def: 0, color: "#e6dcbc" },
  "V": { name: "村落", cost: 3, def: 1, color: "#cbb489" },
  "w": { name: "林", cost: 3, def: 1, color: "#5f7d4e" },
  "f": { name: "ヴァビチ川（渡河可能）", cost: 6, def: 0, color: "#7d9dbd" },
  "B": { name: "橋（ヴァシリキ）", cost: 2, def: 0, color: "#9a7c52" },
  "m": { name: "湿地", cost: 4, def: 0, color: "#8a9a6b" },
  "t": { name: "築城線", cost: 4, def: 2, color: "#8d8272" },
  "o": { name: "未完の築城", cost: 4, def: 1, color: "#a5915e" },
  "c": { name: "輜重地帯（スウェーデン軍野営地）", cost: 3, def: 0, color: "#c2a878" },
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
      col + i, row, o.str || 4, o.quality != null ? o.quality : 1, face, o.extra));
  });
  return b;
}
/* スウェーデン歩兵大隊（行軍縦隊で接近するため startLine は付けない） */
const sweBn = (id, full, short, col, row, o) => bn("sweden", "swe", id, full, short, col, row, "MMPP", o || {});
/* ロシア歩兵の到着大隊：col/row は担当位置（シェレメーテフの野営地）、
   enterCol/enterRow は北端の進入位置。担当位置を死守する（guard） */
const rusArriveBn = (id, full, short, col, row, o) => {
  o = o || {};
  return bn("russia", "rus", id, full, short, col, row, "MMM",
    { quality: o.quality, extra: { guard: true } })
    .map(u => Object.assign(u, { enterGroup: o.group, wing: "sher", enterCol: o.enterCol, enterRow: o.enterRow }));
};
/* レプニン師団の歩兵：築城線の担当ヘックスを死守し（guard）、
   夜明けの強襲で不意を突かれる（surprise。乱れは initState で付ける） */
const REP = { guard: true, surprise: true, startLine: true };
function repCmd(id, full, col, row) {
  return U("russia", "rus", "cmd", `${full}大隊長`, id, full, col, row, 2, 1, 4, REP);
}
function repComp(id, full, short, n, col, row, quality) {
  return U("russia", "rus", "mus", `${short}第${n}中隊`, id, full, col, row, 4, quality != null ? quality : 1, 4, REP);
}

const UNITS = [
  /* ===== スウェーデン軍 盤上開始：カール12世と第1歩兵旅団＋軽騎兵＋砲兵 =====
     真夜中に進出し、ヴァビチ川の西岸に展開した主攻の先鋒 */
  ...sweBn("liv-1", "近衛歩兵連隊第1大隊", "近衛第1", 10, 21, { str: 5, quality: 2 }),
  ...sweBn("dal-2", "ダーラナ連隊第2大隊", "ダーラナ第2", 16, 21, {}),
  ...sweBn("liv-2", "近衛歩兵連隊第2大隊", "近衛第2", 10, 23, { str: 5, quality: 2 }),
  U("sweden", "swe", "cav", "ヴァラック連隊第1戦隊", "cav-val", "軽騎兵旅団", 18, 23, 3, 1, 1),
  U("sweden", "swe", "cav", "ヴァラック連隊第2戦隊", "cav-val", "軽騎兵旅団", 19, 23, 3, 1, 1),
  U("sweden", "swe", "art", "王立砲兵隊第1砲台", null, null, 12, 25, 3, 1, 1),
  U("sweden", "swe", "art", "王立砲兵隊第2砲台", null, null, 15, 25, 3, 1, 1),
  U("sweden", "swe", "cav", "ドラバント近衛騎兵中隊", null, null, 13, 26, 5, 2, 1),
  U("sweden", "swe", "gen", "カール12世", null, null, 14, 27, 3, 2, 1, { hq: true }),

  /* ===== スウェーデン軍 増援（南端の街道から、旅団単位で順次到着） =====
     col/row は盤外待機中の仮位置（予備大隊の自動選定に影響しないよう
     前方に置く）。enterCol/enterRow が実際の進入位置 */
  ...sweBn("dal-1", "ダーラナ連隊第1大隊", "ダーラナ第1", 8, 19, {})
    .map(u => Object.assign(u, { enterTurn: 2, enterCol: 13, enterRow: 29 })),
  ...sweBn("upp-1", "ウップランド連隊大隊", "ウップランド", 14, 19, {})
    .map(u => Object.assign(u, { enterTurn: 2, enterCol: 15, enterRow: 29 })),
  ...sweBn("ost-1", "エステルイェータランド歩兵連隊大隊", "エステルイェータランド歩兵", 8, 18, {})
    .map(u => Object.assign(u, { enterTurn: 3, enterCol: 12, enterRow: 29 })),
  ...sweBn("vas-1", "ヴェストマンランド連隊大隊", "ヴェストマンランド", 14, 18, {})
    .map(u => Object.assign(u, { enterTurn: 3, enterCol: 16, enterRow: 29 })),
  U("sweden", "swe", "cav", "レーンスケルド伯", null, null, 17, 19, 4, 2, 1, { general: true, enterTurn: 4, enterCol: 14, enterRow: 29 }),
  U("sweden", "swe", "cav", "王室竜騎兵連隊第1戦隊", "cav-dra", "レーンスケルドの騎兵", 18, 19, 4, 2, 1, { enterTurn: 4, enterCol: 13, enterRow: 29 }),
  U("sweden", "swe", "cav", "王室竜騎兵連隊第2戦隊", "cav-dra", "レーンスケルドの騎兵", 19, 19, 4, 2, 1, { enterTurn: 4, enterCol: 14, enterRow: 29 }),
  U("sweden", "swe", "cav", "王室竜騎兵連隊第3戦隊", "cav-dra", "レーンスケルドの騎兵", 20, 19, 4, 2, 1, { enterTurn: 4, enterCol: 15, enterRow: 29 }),
  U("sweden", "swe", "cav", "王室竜騎兵連隊第4戦隊", "cav-dra", "レーンスケルドの騎兵", 21, 19, 4, 2, 1, { enterTurn: 4, enterCol: 16, enterRow: 29 }),
  U("sweden", "swe", "cav", "近衛騎兵連隊第1戦隊", "cav-hast", "レーンスケルドの騎兵", 18, 18, 4, 2, 1, { enterTurn: 5, enterCol: 13, enterRow: 29 }),
  U("sweden", "swe", "cav", "近衛騎兵連隊第2戦隊", "cav-hast", "レーンスケルドの騎兵", 19, 18, 4, 2, 1, { enterTurn: 5, enterCol: 14, enterRow: 29 }),
  U("sweden", "swe", "cav", "近衛騎兵連隊第3戦隊", "cav-hast", "レーンスケルドの騎兵", 20, 18, 4, 2, 1, { enterTurn: 5, enterCol: 15, enterRow: 29 }),
  U("sweden", "swe", "cav", "近衛騎兵連隊第4戦隊", "cav-hast", "レーンスケルドの騎兵", 21, 18, 4, 2, 1, { enterTurn: 5, enterCol: 16, enterRow: 29 }),
  U("sweden", "swe", "cav", "スモーランド騎兵連隊第1戦隊", "cav-sma", "レーンスケルドの騎兵", 18, 17, 4, 1, 1, { enterTurn: 6, enterCol: 13, enterRow: 29 }),
  U("sweden", "swe", "cav", "スモーランド騎兵連隊第2戦隊", "cav-sma", "レーンスケルドの騎兵", 19, 17, 4, 1, 1, { enterTurn: 6, enterCol: 14, enterRow: 29 }),
  U("sweden", "swe", "cav", "スモーランド騎兵連隊第3戦隊", "cav-sma", "レーンスケルドの騎兵", 20, 17, 4, 1, 1, { enterTurn: 6, enterCol: 15, enterRow: 29 }),
  U("sweden", "swe", "cav", "ニューランド騎兵連隊第1戦隊", "cav-nyl", "レーンスケルドの騎兵", 18, 16, 4, 1, 1, { enterTurn: 7, enterCol: 13, enterRow: 29 }),
  U("sweden", "swe", "cav", "ニューランド騎兵連隊第2戦隊", "cav-nyl", "レーンスケルドの騎兵", 19, 16, 4, 1, 1, { enterTurn: 7, enterCol: 14, enterRow: 29 }),
  U("sweden", "swe", "cav", "ニューランド騎兵連隊第3戦隊", "cav-nyl", "レーンスケルドの騎兵", 20, 16, 4, 1, 1, { enterTurn: 7, enterCol: 15, enterRow: 29 }),
  U("sweden", "swe", "cav", "エステルイェータランド騎兵連隊第1戦隊", "cav-ost", "レーンスケルドの騎兵", 18, 15, 4, 1, 1, { enterTurn: 8, enterCol: 13, enterRow: 29 }),
  U("sweden", "swe", "cav", "エステルイェータランド騎兵連隊第2戦隊", "cav-ost", "レーンスケルドの騎兵", 19, 15, 4, 1, 1, { enterTurn: 8, enterCol: 14, enterRow: 29 }),
  U("sweden", "swe", "cav", "エステルイェータランド騎兵連隊第3戦隊", "cav-ost", "レーンスケルドの騎兵", 20, 15, 4, 1, 1, { enterTurn: 8, enterCol: 15, enterRow: 29 }),

  /* ===== ロシア軍 レプニン師団（盤上開始。築城線を死守） =====
     線上の配置（南＝画面左から北＝画面右へ）: トボリスク、ナルヴァ第1、
     コーガン砲台、ヴャトカ、ロストフ、ルフォール、リャザン、擲弾兵。
     残りの中隊は線の背後に、予備のナルヴァ第2・コポリエはさらに後方に置く */
  repCmd("rep-tob", "トボリスク連隊", 1, 10),
  repComp("rep-tob", "トボリスク連隊", "トボリスク", 1, 1, 12),
  repComp("rep-tob", "トボリスク連隊", "トボリスク", 2, 2, 12),
  repComp("rep-tob", "トボリスク連隊", "トボリスク", 3, 2, 11),
  repCmd("rep-nar1", "ナルヴァ連隊第1大隊", 3, 10),
  repComp("rep-nar1", "ナルヴァ連隊第1大隊", "ナルヴァ第1", 1, 3, 12),
  repComp("rep-nar1", "ナルヴァ連隊第1大隊", "ナルヴァ第1", 2, 4, 12),
  repComp("rep-nar1", "ナルヴァ連隊第1大隊", "ナルヴァ第1", 3, 4, 11),
  U("russia", "rus", "art", "コーガン砲台", null, null, 5, 12, 5, 1, 4, { surprise: true, startLine: true }),
  repCmd("rep-vya", "ヴャトカ連隊", 5, 10),
  repComp("rep-vya", "ヴャトカ連隊", "ヴャトカ", 1, 6, 12),
  repComp("rep-vya", "ヴャトカ連隊", "ヴャトカ", 2, 5, 11),
  repComp("rep-vya", "ヴャトカ連隊", "ヴャトカ", 3, 6, 11),
  repCmd("rep-ros", "ロストフ連隊", 7, 10),
  repComp("rep-ros", "ロストフ連隊", "ロストフ", 1, 7, 12),
  repComp("rep-ros", "ロストフ連隊", "ロストフ", 2, 7, 11),
  repComp("rep-ros", "ロストフ連隊", "ロストフ", 3, 8, 10),
  U("russia", "rus", "art", "レプニン砲台", null, null, 6, 10, 3, 1, 4, { surprise: true, startLine: true }),
  repCmd("rep-lef", "ルフォール連隊", 8, 9),
  repComp("rep-lef", "ルフォール連隊", "ルフォール", 1, 8, 12),
  repComp("rep-lef", "ルフォール連隊", "ルフォール", 2, 8, 11),
  repComp("rep-lef", "ルフォール連隊", "ルフォール", 3, 9, 10),
  repCmd("rep-rya", "リャザン連隊", 9, 9),
  repComp("rep-rya", "リャザン連隊", "リャザン", 1, 9, 12),
  repComp("rep-rya", "リャザン連隊", "リャザン", 2, 9, 11),
  repComp("rep-rya", "リャザン連隊", "リャザン", 3, 10, 9),
  repCmd("rep-gre", "レプニン擲弾兵連隊", 11, 10),
  repComp("rep-gre", "レプニン擲弾兵連隊", "擲弾兵", 1, 10, 12, 2),
  repComp("rep-gre", "レプニン擲弾兵連隊", "擲弾兵", 2, 10, 11, 2),
  repComp("rep-gre", "レプニン擲弾兵連隊", "擲弾兵", 3, 10, 10, 2),
  /* レプニンの予備（線の背後。guard は付けず、担当位置を守りつつ
     築城線の欠けを埋める） */
  U("russia", "rus", "cmd", "ナルヴァ連隊第2大隊大隊長", "rep-nar2", "ナルヴァ連隊第2大隊", 3, 9, 2, 1, 4, { surprise: true, startLine: true }),
  U("russia", "rus", "mus", "ナルヴァ第2第1中隊", "rep-nar2", "ナルヴァ連隊第2大隊", 3, 11, 4, 1, 4, { surprise: true, startLine: true }),
  U("russia", "rus", "mus", "ナルヴァ第2第2中隊", "rep-nar2", "ナルヴァ連隊第2大隊", 4, 10, 4, 1, 4, { surprise: true, startLine: true }),
  U("russia", "rus", "mus", "ナルヴァ第2第3中隊", "rep-nar2", "ナルヴァ連隊第2大隊", 4, 9, 4, 1, 4, { surprise: true, startLine: true }),
  U("russia", "rus", "cmd", "コポリエ連隊大隊長", "rep-kop", "コポリエ連隊", 1, 9, 2, 1, 4, { surprise: true, startLine: true }),
  U("russia", "rus", "mus", "コポリエ第1中隊", "rep-kop", "コポリエ連隊", 1, 11, 4, 1, 4, { surprise: true, startLine: true }),
  U("russia", "rus", "mus", "コポリエ第2中隊", "rep-kop", "コポリエ連隊", 2, 10, 4, 1, 4, { surprise: true, startLine: true }),
  U("russia", "rus", "mus", "コポリエ第3中隊", "rep-kop", "コポリエ連隊", 2, 9, 4, 1, 4, { surprise: true, startLine: true }),
  /* レプニン（盤上のロシア軍総指揮官として hq 扱い） */
  U("russia", "rus", "gen", "レプニン公", null, null, 5, 9, 3, 2, 4, { hq: true, surprise: true }),

  /* ===== ロシア軍 シェレメーテフ翼：盤上はシェーレ砲台のみ ===== */
  U("russia", "rus", "art", "シェーレ砲台", null, null, 24, 12, 4, 1, 4, { startLine: true }),

  /* ===== ロシア軍 ゴルツ翼 先行隊：イフラントの竜騎兵（下馬して待機。
     ゴルツ翼が活性化するまで動かない） ===== */
  U("russia", "rus", "cav", "プスコフ竜騎兵連隊戦隊", "gol-0", "ゴルツ翼先行隊（イフラント）", 0, 10, 4, 1, 4, { holdWing: "goltz" }),
  U("russia", "rus", "cav", "トヴェリ竜騎兵連隊戦隊", "gol-0", "ゴルツ翼先行隊（イフラント）", 0, 11, 4, 1, 4, { holdWing: "goltz" }),
  U("russia", "rus", "cav", "ベロゼルスク竜騎兵連隊戦隊", "gol-0", "ゴルツ翼先行隊（イフラント）", 0, 12, 3, 0, 4, { holdWing: "goltz" }),

  /* ===== ロシア軍 シェレメーテフ翼 増援（活性化制。グループ順に到着） ===== */
  /* 第1グループ：メンシコフの竜騎兵 */
  U("russia", "rus", "cav", "メンシコフ公", null, null, 24, 3, 4, 2, 4, { general: true, enterGroup: 1, wing: "sher", enterCol: 25, enterRow: 0 }),
  U("russia", "rus", "cav", "ウラジーミル竜騎兵連隊第1戦隊", "she-dra", "シェレメーテフ翼", 23, 3, 4, 1, 4, { enterGroup: 1, wing: "sher", enterCol: 25, enterRow: 0 }),
  U("russia", "rus", "cav", "ウラジーミル竜騎兵連隊第2戦隊", "she-dra", "シェレメーテフ翼", 24, 4, 4, 1, 4, { enterGroup: 1, wing: "sher", enterCol: 25, enterRow: 0 }),
  U("russia", "rus", "cav", "ウラジーミル竜騎兵連隊第3戦隊", "she-dra", "シェレメーテフ翼", 25, 3, 4, 1, 4, { enterGroup: 1, wing: "sher", enterCol: 25, enterRow: 0 }),
  /* 第2グループ：インゲルマンランド連隊（騎乗歩兵） */
  ...rusArriveBn("she-ing", "インゲルマンランド連隊", "インゲルマンランド", 21, 9, { group: 2, enterCol: 22, enterRow: 1 }),
  /* 第3グループ：シェレメーテフ本人とダルビオンの第1群 */
  U("russia", "rus", "cav", "シェレメーテフ元帥", null, null, 23, 5, 4, 2, 4, { general: true, enterGroup: 3, wing: "sher", enterCol: 25, enterRow: 1 }),
  ...rusArriveBn("she-psk", "プスコフ連隊", "プスコフ", 19, 10, { group: 3, enterCol: 24, enterRow: 1 }),
  ...rusArriveBn("she-ast", "アストラハン連隊", "アストラハン", 22, 10, { group: 3, enterCol: 25, enterRow: 1 }),
  ...rusArriveBn("she-gre", "シェレメーテフ擲弾兵大隊", "元帥擲弾兵", 25, 10, { group: 3, enterCol: 26, enterRow: 1, quality: 2 }),
  /* 第4グループ：ダルビオンの第2群 */
  ...rusArriveBn("she-kie", "キエフ連隊", "キエフ", 19, 8, { group: 4, enterCol: 23, enterRow: 0 }),
  ...rusArriveBn("she-ren", "レンツェル連隊", "レンツェル", 22, 8, { group: 4, enterCol: 24, enterRow: 0 }),
  ...rusArriveBn("she-bel", "ベルゴロド連隊", "ベルゴロド", 25, 8, { group: 4, enterCol: 26, enterRow: 0 }),
  /* 第5グループ：ドゥートの群（質の低い連隊） */
  ...rusArriveBn("she-niz", "ニジニ・ノヴゴロド連隊", "ニジニ・ノヴゴロド", 20, 6, { group: 5, enterCol: 23, enterRow: 0, quality: 0 }),
  ...rusArriveBn("she-luz", "ルツク連隊", "ルツク", 23, 6, { group: 5, enterCol: 25, enterRow: 0, quality: 0 }),
  ...rusArriveBn("she-shl", "シュリュッセリブルク連隊", "シュリュッセリブルク", 26, 6, { group: 5, enterCol: 26, enterRow: 0, quality: 0 }),

  /* ===== ロシア軍 ゴルツ翼 増援（活性化制。南端＝画面左端から到着） ===== */
  /* 第1グループ：ゴルツ本人とハインスケの竜騎兵 */
  U("russia", "rus", "cav", "ゴルツ少将", null, null, 2, 14, 4, 1, 4, { general: true, enterGroup: 1, wing: "goltz", enterCol: 0, enterRow: 11 }),
  U("russia", "rus", "cav", "サンクトペテルブルク竜騎兵連隊戦隊", "gol-1", "ゴルツ翼", 2, 15, 4, 1, 4, { enterGroup: 1, wing: "goltz", enterCol: 0, enterRow: 11 }),
  U("russia", "rus", "cav", "アゾフ竜騎兵連隊戦隊", "gol-1", "ゴルツ翼", 3, 14, 4, 1, 4, { enterGroup: 1, wing: "goltz", enterCol: 0, enterRow: 12 }),
  U("russia", "rus", "cav", "リャザン竜騎兵連隊戦隊", "gol-1", "ゴルツ翼", 3, 15, 3, 0, 4, { enterGroup: 1, wing: "goltz", enterCol: 0, enterRow: 10 }),
  /* 第2グループ：ヘッセン＝ダルムシュタットの竜騎兵 */
  U("russia", "rus", "cav", "ヘッセン＝ダルムシュタット公子", null, null, 2, 17, 4, 1, 4, { general: true, enterGroup: 2, wing: "goltz", enterCol: 0, enterRow: 13 }),
  U("russia", "rus", "cav", "アストラハン竜騎兵連隊戦隊", "gol-2", "ゴルツ翼", 2, 18, 4, 1, 4, { enterGroup: 2, wing: "goltz", enterCol: 0, enterRow: 13 }),
  U("russia", "rus", "cav", "トロイツク竜騎兵連隊戦隊", "gol-2", "ゴルツ翼", 3, 17, 4, 1, 4, { enterGroup: 2, wing: "goltz", enterCol: 0, enterRow: 14 }),
  U("russia", "rus", "cav", "ノヴゴロド竜騎兵連隊戦隊", "gol-2", "ゴルツ翼", 3, 18, 3, 0, 4, { enterGroup: 2, wing: "goltz", enterCol: 0, enterRow: 13 }),
  U("russia", "rus", "cav", "ニジニ・ノヴゴロド竜騎兵連隊戦隊", "gol-2", "ゴルツ翼", 4, 17, 3, 0, 4, { enterGroup: 2, wing: "goltz", enterCol: 0, enterRow: 14 }),
  /* 第3グループ：軽騎兵（カルムイクとコサック） */
  U("russia", "cos", "cav", "カルムイク騎兵第1隊", "gol-3", "ゴルツ翼軽騎兵", 2, 20, 3, 0, 4, { enterGroup: 3, wing: "goltz", enterCol: 0, enterRow: 15 }),
  U("russia", "cos", "cav", "カルムイク騎兵第2隊", "gol-3", "ゴルツ翼軽騎兵", 3, 20, 3, 0, 4, { enterGroup: 3, wing: "goltz", enterCol: 0, enterRow: 16 }),
  U("russia", "cos", "cav", "コサック騎兵第1隊", "gol-3", "ゴルツ翼軽騎兵", 2, 21, 3, 0, 4, { enterGroup: 3, wing: "goltz", enterCol: 0, enterRow: 15 }),
  U("russia", "cos", "cav", "コサック騎兵第2隊", "gol-3", "ゴルツ翼軽騎兵", 3, 21, 3, 0, 4, { enterGroup: 3, wing: "goltz", enterCol: 0, enterRow: 16 }),
  U("russia", "cos", "cav", "コサック騎兵第3隊", "gol-3", "ゴルツ翼軽騎兵", 4, 20, 3, 0, 4, { enterGroup: 3, wing: "goltz", enterCol: 0, enterRow: 15 }),
];

const LABELS = [
  { text: "ヴァビチ川", col: 4, row: 14, size: 12 },
  { text: "湿地の間隙", col: 13, row: 15, size: 12 },
  { text: "ホロフチン", col: 3, row: 6, size: 12 },
  { text: "ヴァシリキ", col: 22, row: 4, size: 11 },
  { text: "レプニンの築城線", col: 3, row: 11, size: 11 },
  { text: "シェレメーテフの築城線", col: 21, row: 11, size: 11 },
  { text: "橋", col: 25, row: 15, size: 11 },
  { text: "スウェーデン軍野営地", col: 12, row: 29, size: 11 },
  { text: "シュクロフ方面（ロシア軍の退路）", col: 20, row: 0, size: 11 },
  { text: "ゴルツの竜騎兵", col: 1, row: 16, size: 11 },
];

const SCENARIO = {
  id: "holowczyn-1708-tactical",
  title: "ホロフチン 1708・戦術級",
  subtitle: "1708年7月3日 — 雨中の夜明け、ヴァビチ川の強襲渡河",
  version: "0.11",
  foeSide: "russia",
  topSide: "russia",
  rows: 30, cols: 30,
  maxTurns: 18,
  worldW: 1446, worldH: 1230,
  lsPrefix: "holowczynTactical",
  sideLabels: { sweden: "スウェーデン軍", foe: "ロシア軍" },
  // 画面の上＝史実の東（ドニエプル／シュクロフ方面）、右＝北
  // （シェレメーテフ）、下＝西（スウェーデン軍の来攻方向）、左＝南
  // （ゴルツ）。盤面は史実の方位から90度回転して表示する。
  compassDirs: { normal: ["東", "北", "西", "南"], flipped: ["西", "南", "東", "北"] },
  map: MAP,
  terrain: TERRAIN,
  units: UNITS,
  labels: LABELS,
  worksChar: "t",
  worksChars: ["t", "o"],
  breachRow: 12, // スウェーデン歩兵がこの行以北（row<=12）に達したら対岸に渡ったものとする
  holdLimitRow: 14, // ロシア歩兵AIの反撃はこの行より下（川の南岸）へは出ない
  shockLabel: "ロシア軍",
  collapse: { threshold: 24, offset: 22, text: "⚠ ロシア軍は総崩れとなった。兵はシュクロフ方面へ退き始める。" },
  hqRefuge: { col: 25, row: 2 }, // レプニンが退く先（シェレメーテフの陣地からシュクロフ方面へ）
  artGoal: null,
  smokeAt: null,
  flagFamilies: { swe: [0, 3, 5, 7], rus: [1, 4, 8, 10], cos: [2, 9, 11, 6] },
  orderSfx: { sweden: { sfx: "order", skipSquare: true } },
  assetVer: "20261211-holowczyn1",
  theme: {
    treeFill: "rgba(96,125,78,0.9)", plainStroke: "rgba(148,138,88,0.4)",
    hillFill: "rgba(150,132,84,0.55)", hillShade: "rgba(110,96,58,0.35)",
    worksFill: "rgba(122,95,52,0.75)", worksHi: "rgba(146,118,66,0.8)",
    worksBandA: "rgba(122,95,52,0.50)", worksBandB: "rgba(150,120,68,0.55)",
    roadEdge: "rgba(160,145,105,0.9)", roadFill: "#f0e8d2",
  },
  texts: {
    columnFormNote: "射撃／白兵の戦闘力は半分",
    hqDeath: { title: "ロシア軍の勝利", text: "カール12世が戦死した。王を失ったスウェーデン軍はヴァビチ川の西岸へ退き、ロシア遠征はここで挫折した。" },
    foeGone: "戦場にロシア軍の中隊は残っていない。",
    sweGone: { title: "ロシア軍の勝利", text: "スウェーデン軍の強襲は砕けた。カール12世はモギリョフ方面へ退き、ドニエプル川の線で態勢を立て直すほかなかった。" },
  },
  /* 本作固有の設定 */
  escapeHexes: [[23, 0], [24, 0], [25, 0], [26, 0], [27, 0]], // 上端のシュクロフ街道出口（ロシア軍の退路）
};
