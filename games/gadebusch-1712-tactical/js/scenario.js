"use strict";
/* ガーデブッシュ 1712・戦術級 シナリオデータ（地図・編成）
   1712年12月20日（新暦）、メクレンブルクのガーデブッシュ南方
   ヴァーケンシュテット付近。リューゲン島に上陸したステンボック軍
   （約14,000）は輸送船団の焼失で補給が乏しく、ロシア軍とザクセン
   騎兵の接近を受ける前に、デンマーク軍（約16,000）とザクセン騎兵
   （約3,500）の連合軍へ決戦を挑んだ。大北方戦争におけるスウェー
   デン軍最後の大規模な野戦勝利である。
   盤面はラインの標準形に回転させて収めた。画面の上端＝西方
   （デンマーク軍の退路・ガーデブッシュ方面）、下端＝東方
   （スウェーデン軍の来攻方向）、左端＝南方（デンマーク右翼＝
   ザクセン騎兵と近衛歩兵）、右端＝北方（デンマーク左翼＝
   ラーデガスト川）。スウェーデン軍は画面下から上へ攻める。
   地形: . 平地 / r 街道 / V ヴァーケンシュテット村 / h 緩丘 /
         w 林 / m ラーデガスト川・湿地
   設計の正本は docs/gadebusch-1712-tactical-design.md。
   編成の主典拠は Wolke『The Swedish Army in the Great Northern War
   1700–21』（ラインの設計メモ docs/gnw-tactical-line-sources.md
   §3.5 経由）。デンマーク軍の連隊名はデンマーク参謀本部史に
   基づく公開編成表（tacitus.nu）で補ったが、連隊単位の厳密な
   位置は資料により異なり、要確認事項は DESIGN-NOTES に残す。 */

const MAP = [
  "...............r..........mmm.",
  "..ww...........r..........mmm.",
  "..ww...........r.ww.......mmm.",
  "..w............r.ww.VV....mmm.",
  "...............r.w..VVV...mmm.",
  "...............rrrrrVV....mmm.",
  "..............r...........mmm.",
  "..............r...........mmm.",
  "..............r...........mmm.",
  "......hhhhhhhhhhhhhhhh....mmm.",
  "..........hhhhhhhh........mmm.",
  "...........................mm.",
  "..............r............mm.",
  "..............r............mm.",
  "..............r............mm.",
  "..............r.........ww.mm.",
  "..............r.........ww.mm.",
  "..............r.........ww.mm.",
  "..............r............mm.",
  "..............r............mm.",
  "..............r...........mmm.",
  "..............r...........mmm.",
  ".ww...........r...........mmm.",
  ".ww...........r...........mmm.",
  ".w............r...........mmm.",
  "..............r...........mmm.",
  "..............r...........mmm.",
  "..............r...........mmm.",
  "..............r...........mmm.",
  "..............r...........mmm.",
];

const TERRAIN = {
  ".": { name: "平地", cost: 2, def: 0, color: "#b9bd9c" },
  "r": { name: "街道", cost: 2, def: 0, color: "#e2d7b4" },
  "V": { name: "ヴァーケンシュテット村", cost: 3, def: 1, color: "#cbb489" },
  "h": { name: "緩丘", cost: 3, def: 1, color: "#bfb183" },
  "w": { name: "林", cost: 3, def: 2, color: "#5f7d4e" },
  "m": { name: "ラーデガスト川・湿地", cost: 4, def: 0, color: "#8a9a6b" },
  "t": { name: "工事", cost: 3, def: 2, color: "#a4906c" },
};

// 歩兵大隊の基本構成: マスケット・パイク・マスケット（MPM）
const PATTERNS = {
  MPM: ["mus", "pike", "mus"],
  MMM: ["mus", "mus", "mus"],
};

function U(o) {
  return Object.assign({
    id: "", side: "sweden", nation: "swe", bn: "", type: "mus", name: "",
    col: 0, row: 0, face: 1, str: 4, maxStr: 4, q: 1,
  }, o, { maxStr: o.str ?? 4 });
}

function bn(side, nation, id, name, col, row, o = {}) {
  const face = side === "sweden" ? 1 : 4;
  const cmd = U({ id: id + "-cmd", side, nation, bn: id, type: "cmd", name, col, row, face, str: 3, q: o.q ?? 1, guard: o.guard });
  Object.assign(cmd, o.extra || {});
  const units = [cmd];
  PATTERNS[o.pattern || "MPM"].forEach((t, i) => {
    const cu = U({ id: `${id}-${i + 1}`, side, nation, bn: id, type: t, name, col: col + 1 + i, row, face, str: o.str ?? 4, q: o.q ?? 1, guard: o.guard });
    Object.assign(cu, o.extra || {});
    units.push(cu);
  });
  return units;
}
const sweBn = (id, name, col, row, o) => bn("sweden", "swe", id, name, col, row, o);
const denBn = (id, name, col, row, o) => bn("denmark", "den", id, name, col, row, Object.assign({}, o, { extra: Object.assign({ startLine: true }, (o && o.extra) || {}) }));

function cav(side, nation, id, name, col, row, o = {}) {
  return U(Object.assign({ id, side, nation, bn: id.replace(/-\d+$/, ""), type: "cav", name, col, row, face: side === "sweden" ? 1 : 4, str: 4, q: 1 }, o));
}
const sweCav = (id, name, col, row, o) => cav("sweden", "swe", id, name, col, row, Object.assign({ str: 3 }, o));
const denCav = (id, name, col, row, o) => cav("denmark", "den", id, name, col, row, o);
const saxCav = (id, name, col, row, o) => cav("denmark", "sax", id, name, col, row, o);

const UNITS = [
  // ===== スウェーデン軍 砲兵（クローンステットの機動砲兵。歩兵の前方に展開） =====
  U({ id: "swe-art-1", side: "sweden", nation: "swe", bn: "swe-art", type: "art", name: "野戦砲兵第1中隊", col: 9, row: 22, face: 1, str: 4, q: 1 }),
  U({ id: "swe-art-2", side: "sweden", nation: "swe", bn: "swe-art", type: "art", name: "野戦砲兵第2中隊", col: 13, row: 22, face: 1, str: 4, q: 1 }),
  U({ id: "swe-art-3", side: "sweden", nation: "swe", bn: "swe-art", type: "art", name: "野戦砲兵第3中隊", col: 17, row: 22, face: 1, str: 4, q: 1 }),
  U({ id: "swe-art-4", side: "sweden", nation: "swe", bn: "swe-art", type: "art", name: "野戦砲兵第4中隊", col: 20, row: 22, face: 1, str: 4, q: 1 }),
  U({ id: "swe-cronstedt", side: "sweden", nation: "swe", bn: "swe-art", type: "gen", name: "クローンステット", col: 15, row: 23, face: 1, str: 3, q: 2 }),

  // ===== スウェーデン軍 歩兵第1線（左翼にヘルシング・ダーラナの両連隊） =====
  ...sweBn("swe-1", "ヘルシング連隊", 3, 24, { q: 1 }),
  ...sweBn("swe-2", "ダーラナ連隊", 8, 24, { q: 1 }),
  ...sweBn("swe-3", "歩兵第1連隊", 13, 24, { q: 1 }),
  ...sweBn("swe-4", "歩兵第2連隊", 17, 24, { q: 1 }),
  ...sweBn("swe-5", "歩兵第3連隊", 21, 24, { q: 1 }),
  // ===== スウェーデン軍 歩兵第2線 =====
  ...sweBn("swe-6", "歩兵第4連隊", 5, 26, { q: 1 }),
  ...sweBn("swe-7", "歩兵第5連隊", 10, 26, { q: 1 }),
  ...sweBn("swe-8", "歩兵第6連隊", 15, 26, { q: 1 }),
  ...sweBn("swe-9", "歩兵第7連隊", 20, 26, { q: 1 }),
  // ===== スウェーデン軍 歩兵予備（縦隊のまま後方に控える） =====
  ...sweBn("swe-10", "歩兵第8連隊", 7, 28, { q: 1 }),
  ...sweBn("swe-11", "歩兵第9連隊", 12, 28, { q: 1 }),
  ...sweBn("swe-12", "歩兵第10連隊", 17, 28, { q: 1 }),

  // ===== スウェーデン軍 左翼騎兵（倍する敵騎兵を持ちこたえる側） =====
  sweCav("swe-cav-l1-1", "左翼騎兵第1連隊", 2, 21), sweCav("swe-cav-l1-2", "左翼騎兵第1連隊", 4, 21),
  sweCav("swe-cav-l1-3", "左翼騎兵第1連隊", 6, 21), sweCav("swe-cav-l1-4", "左翼騎兵第1連隊", 8, 21),
  sweCav("swe-cav-l1-5", "左翼騎兵第1連隊", 3, 23),
  sweCav("swe-cav-l2-1", "左翼騎兵第2連隊", 5, 23), sweCav("swe-cav-l2-2", "左翼騎兵第2連隊", 7, 23),
  sweCav("swe-cav-l2-3", "左翼騎兵第2連隊", 4, 25), sweCav("swe-cav-l2-4", "左翼騎兵第2連隊", 6, 25),
  // ===== スウェーデン軍 右翼騎兵（ラーデガスト川を渡って巻き上げる主力） =====
  sweCav("swe-cav-r1-1", "右翼騎兵第1連隊", 21, 19), sweCav("swe-cav-r1-2", "右翼騎兵第1連隊", 23, 19),
  sweCav("swe-cav-r1-3", "右翼騎兵第1連隊", 25, 19), sweCav("swe-cav-r1-4", "右翼騎兵第1連隊", 22, 21),
  sweCav("swe-cav-r1-5", "右翼騎兵第1連隊", 24, 21), sweCav("swe-cav-r1-6", "右翼騎兵第1連隊", 25, 21),
  sweCav("swe-cav-r2-1", "右翼騎兵第2連隊", 19, 23), sweCav("swe-cav-r2-2", "右翼騎兵第2連隊", 23, 23),
  sweCav("swe-cav-r2-3", "右翼騎兵第2連隊", 25, 23), sweCav("swe-cav-r2-4", "右翼騎兵第2連隊", 20, 25),
  sweCav("swe-cav-r2-5", "右翼騎兵第2連隊", 24, 25),

  U({ id: "swe-stenbock", side: "sweden", nation: "swe", bn: "swe-hq", type: "gen", name: "ステンボック", col: 14, row: 27, face: 1, str: 3, q: 2, hq: true }),

  // ===== デンマーク軍 前進大隊群（主戦列の前方で砲兵とともに戦う） =====
  ...denBn("den-fwd-1", "近衛歩兵連隊", 4, 11, { q: 2, guard: true }),
  ...denBn("den-fwd-2", "海兵連隊", 9, 11, { q: 1, guard: true }),
  ...denBn("den-fwd-3", "アーノルト連隊", 13, 11, { q: 1, guard: true }),
  ...denBn("den-fwd-4", "女王連隊", 18, 11, { q: 1, guard: true }),
  ...denBn("den-fwd-5", "フリース連隊", 22, 11, { q: 1, guard: true }),
  // ===== デンマーク軍 主戦列（緩丘の上。配置転換の混乱の最中にある） =====
  ...denBn("den-main-1", "擲弾兵団", 4, 9, { q: 2, guard: true }),
  ...denBn("den-main-2", "プリンス・クリスチャン連隊", 9, 9, { q: 1, guard: true }),
  ...denBn("den-main-3", "歩兵第1連隊", 13, 9, { q: 1, guard: true }),
  ...denBn("den-main-4", "歩兵第2連隊", 18, 9, { q: 1, guard: true }),
  ...denBn("den-main-5", "歩兵第3連隊", 22, 9, { q: 1, guard: true }),
  // ===== デンマーク軍 第2線 =====
  ...denBn("den-res-1", "ツェペリン連隊", 6, 6, { q: 1 }),
  ...denBn("den-res-2", "クラーグ連隊", 12, 6, { q: 1 }),
  ...denBn("den-res-3", "ヴィボー民兵大隊", 17, 6, { q: 0 }),
  ...denBn("den-res-4", "オーフス民兵大隊", 21, 6, { q: 0 }),

  // ===== デンマーク軍 砲兵（前進大隊群の間に配置。13門） =====
  U({ id: "den-art-1", side: "denmark", nation: "den", bn: "den-art", type: "art", name: "野戦砲兵第1中隊", col: 8, row: 11, face: 4, str: 3, q: 1 }),
  U({ id: "den-art-2", side: "denmark", nation: "den", bn: "den-art", type: "art", name: "野戦砲兵第2中隊", col: 17, row: 11, face: 4, str: 3, q: 1 }),

  U({ id: "den-scholten", side: "denmark", nation: "den", bn: "den-hq", type: "gen", name: "ショルテン", col: 14, row: 3, face: 4, str: 3, q: 1 }),

  // ===== デンマーク軍 左翼騎兵（ラーデガスト川寄り） =====
  denCav("den-cav-l1-1", "ビューロー竜騎兵連隊", 19, 8), denCav("den-cav-l1-2", "ビューロー竜騎兵連隊", 21, 8),
  denCav("den-cav-l1-3", "ビューロー竜騎兵連隊", 23, 8),
  denCav("den-cav-l2-1", "ユトランド騎兵連隊", 25, 8), denCav("den-cav-l2-2", "ユトランド騎兵連隊", 25, 6),
  denCav("den-cav-l2-3", "ユトランド騎兵連隊", 19, 7),
  denCav("den-cav-l3-1", "フュン騎兵連隊", 23, 7), denCav("den-cav-l3-2", "フュン騎兵連隊", 20, 10),
  // ===== デンマーク軍 右翼騎兵 =====
  denCav("den-cav-r1-1", "近衛騎兵連隊", 2, 7), denCav("den-cav-r1-2", "近衛騎兵連隊", 4, 7),
  denCav("den-cav-r2-1", "デーヴィッツ胸甲騎兵連隊", 6, 8), denCav("den-cav-r2-2", "デーヴィッツ胸甲騎兵連隊", 3, 9),
  denCav("den-cav-r3-1", "竜騎兵連隊", 5, 9), denCav("den-cav-r3-2", "竜騎兵連隊", 7, 10),

  // ===== ザクセン騎兵（デンマーク右翼の後方、第3線。到着直後） =====
  saxCav("sax-cav-1-1", "ヴァイセンフェルス竜騎兵連隊", 1, 3), saxCav("sax-cav-1-2", "ヴァイセンフェルス竜騎兵連隊", 3, 3),
  saxCav("sax-cav-1-3", "ヴァイセンフェルス竜騎兵連隊", 5, 3), saxCav("sax-cav-1-4", "ヴァイセンフェルス竜騎兵連隊", 7, 3),
  saxCav("sax-cav-2-1", "ブラウゼ竜騎兵連隊", 9, 3), saxCav("sax-cav-2-2", "ブラウゼ竜騎兵連隊", 2, 4),
  saxCav("sax-cav-2-3", "ブラウゼ竜騎兵連隊", 4, 4), saxCav("sax-cav-2-4", "ブラウゼ竜騎兵連隊", 6, 4),
  saxCav("sax-cav-3-1", "女王胸甲騎兵連隊", 8, 4), saxCav("sax-cav-3-2", "女王胸甲騎兵連隊", 1, 5),
  saxCav("sax-cav-3-3", "女王胸甲騎兵連隊", 3, 5), saxCav("sax-cav-3-4", "女王胸甲騎兵連隊", 7, 5),
  U({ id: "sax-flemming", side: "denmark", nation: "sax", bn: "sax-hq", type: "cav", name: "フレミング", col: 5, row: 4, face: 4, str: 4, q: 2, general: true }),
];

const LABELS = [
  { text: "ガーデブッシュ", col: 7, row: 0, size: 17 },
  { text: "ヴァーケンシュテット", col: 21, row: 1, size: 17 },
  { text: "ラーデガスト川", col: 27, row: 15, size: 15 },
  { text: "グロース・ブリュッツ方面", col: 21, row: 29, size: 15 },
];

const SCENARIO = {
  id: "gadebusch-1712-tactical",
  version: "0.11",
  title: "ガーデブッシュ 1712",
  subtitle: "GADEBUSCH 1712 — GREAT NORTHERN WAR TACTICAL SERIES No.16",
  lsPrefix: "gadebuschTactical",
  assetVer: "20261213-gadebusch1",
  foeSide: "denmark",
  sideLabels: { sweden: "スウェーデン軍", foe: "デンマーク軍" },
  rows: 30,
  cols: 30,
  map: MAP,
  terrain: TERRAIN,
  units: UNITS,
  labels: LABELS,
  worldW: 1446,
  worldH: 1230,
  hexW: 47,
  hexH: 40,
  oddOffsetCols: false,
  maxTurns: 20,
  topSide: "denmark",
  breachRow: 8, // スウェーデン歩兵がこの行以北（row<=8）に達したら主戦列の背後（突破）
  holdLimitRow: 13, // デンマーク歩兵の反撃が南下できる限界（前進線の少し南まで）
  collapse: { threshold: 54, offset: 46, text: "⚠ デンマーク軍は総崩れとなった。兵は西方へ敗走し始める。" },
  shockLabel: "デンマーク軍",
  hqLabel: "ステンボック",
  artGoal: { col: 14, row: 13 }, // クローンステットの砲が目指す位置（前進大隊群の直前）
  escapeHexes: Array.from({ length: 18 }, (_, i) => [6 + i, 0]), // 西端（row 0）＝ガーデブッシュ方面への退路
  escapeMaxPerTurn: 4,
  blizzardFrom: 1, // 12月20日の雪（演出のみ。ルール上の効果は「湿った火薬」だけ）
  worksChar: "t",
  worksChars: ["t"],
  compassDirs: { normal: ["西", "北", "東", "南"], flipped: ["東", "南", "西", "北"] },
  flagFamilies: { swe: [0, 3, 5, 7], den: [1, 4, 8, 10], sax: [2, 9, 11, 6] },
  orderSfx: { sweden: { sfx: "order", skipSquare: true } },
  theme: {
    treeFill: "rgba(88,110,74,0.9)", plainStroke: "rgba(148,142,104,0.4)",
    hillFill: "rgba(150,132,84,0.55)", hillShade: "rgba(110,96,58,0.35)",
    worksFill: "rgba(122,95,52,0.75)", worksHi: "rgba(146,118,66,0.8)",
    worksBandA: "rgba(122,95,52,0.50)", worksBandB: "rgba(150,120,68,0.55)",
    roadEdge: "rgba(160,145,105,0.9)", roadFill: "#efe7cf",
  },
  texts: {
    foeGone: {
      title: "デンマーク軍は戦場から消えた",
      text: "デンマーク・ザクセン連合軍は戦場に部隊を残していない。ステンボックの勝利は完璧である。",
    },
    sweGone: {
      title: "スウェーデン軍の壊滅",
      text: "スウェーデン軍の中隊は戦場から姿を消した。ステンボックの軍は再起不能の打撃を受けた。",
    },
    hqDeath: {
      title: "ステンボックの戦死",
      text: "マグヌス・ステンボックが戦死した。スウェーデン軍は指揮を失い、戦場を放棄する。",
    },
  },
  introTitle: "ガーデブッシュの戦い — 1712年12月20日",
  introBody: "リューゲン島に上陸したステンボック軍は輸送船団を焼かれて補給が乏しく、ロシア軍とザクセン騎兵が迫るなか、デンマーク軍単独と戦える機会はこの1日しかなかった。デンマーク軍は未明から雪と霙のなかで待ち構え、指揮の対立から配置転換の混乱の最中にあった。11時、クローンステットの砲兵を先頭にスウェーデン軍が前進する。大北方戦争におけるスウェーデン軍最後の大規模な野戦勝利の始まりである。",
  sweBriefTitle: "スウェーデン軍の状況",
  sweBrief: [
    "兵力は歩兵12個大隊・騎兵20個戦隊・砲30門（4個中隊）。砲兵はクローンステットの行軍棒で歩兵の前方を機動し、散弾の速射で敵戦列を崩す（移動力8・砲戦力4）。",
    "右翼騎兵はラーデガスト川の湿地を渡ってデンマーク左翼の側背に出る。左翼は倍する敵騎兵を持ちこたえ、左翼歩兵は火薬が湿って射撃が弱い（白兵で戦え）。",
    "デンマーク主戦列は配置転換の混乱で乱れている。歩兵は12〜15歩まで射撃を控えるのが常道——ゴーポーで一気に叩け。ステンボックの戦死は即時敗北である。",
  ],
  denBriefTitle: "デンマーク軍の状況",
  denBrief: [
    "兵力は歩兵14個大隊・デンマーク騎兵14個戦隊・ザクセン騎兵12個戦隊・砲13門（2個中隊）。名目上の総司令官はフレゼリク4世、実質の指揮はショルテン。ザクセン騎兵はフレミングが率いる。",
    "前進大隊群（近衛歩兵・海兵・アーノルト・女王・フリース）と砲兵が主戦列の前方で迎え撃つ。ただし主戦列は配置転換の混乱で乱れており、ザクセン騎兵も到着直後で整っていない。",
    "左翼（画面右）はラーデガスト川に拠るが、スウェーデン右翼騎兵の渡河に注意。形勢が悪くなれば主力を西端（画面上）からガーデブッシュ方面へ退かせよ。砲は退却時に置き去りになる。",
  ],
  sweFirstNote: "スウェーデン軍の先手で第1ターンが始まります。クローンステットの砲兵が前進を開始します。",
  helpNote: "ガーデブッシュ固有の仕組み：スウェーデン砲兵は行軍棒により移動力8で機動し、砲戦力4の散弾速射を行う。デンマーク主戦列は配置転換の混乱で開始時に乱れ2、ザクセン騎兵は乱れ1。スウェーデン左翼歩兵（列10以西）は火薬が湿って射撃-1。ラーデガスト川・湿地は移動コスト4で、中の部隊は防御-1。デンマーク軍は総崩れ後、西端（行0）から脱出できる（1ターン4ユニットまで、砲兵は不可）。",
};
