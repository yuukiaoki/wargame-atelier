// フラウシュタット 1706・戦術級 シナリオ
// 1ヘックス = 1中隊、1ヘックス = 50m。盤面 30×30（約1.5km × 1.5km）。
// 地図は90度回転して表示する: 画面の上方向 = 史実の東（フラウシュタット方面）。
// スウェーデン軍は下端（西）に展開し、上方向へ前進する。連合軍の陣地線は
// 盤面を横断し、北端（画面左）がゲイエルスドルフ、南端（画面右）が
// レールスドルフの村落に接する。ロシア軍歩兵は連合軍の左翼（南＝画面右）を
// 占める（史実の布陣。詳細と典拠は README.md）。
// 向き face: ヘックスの頂点方向を指す軸で、0=右上 1=上 2=左上 3=左下 4=下
// 5=右下（画面基準）。正面は軸の両側にある2ヘックス（正面ペア）。
// スウェーデン軍は face 1（上）、連合軍は face 4（下）を初期向きとする。
"use strict";

const SCENARIO = {
  id: "fraustadt-1706-tactical",
  title: "フラウシュタット 1706・戦術級",
  subtitle: "1706年2月13日 — レーンスケルドの両翼包囲",
  cols: 30,
  rows: 30,
  maxTurns: 24,
  // --- 共通エンジン（shared/）向けの設定（共通化で追加） ---
  version: "0.310",
  foeSide: "allied",
  topSide: "allied",
  worldW: 1446, worldH: 1230,
  lsPrefix: "fraustadt1706tactical",
  sideLabels: { sweden: "スウェーデン軍", foe: "ザクセン＝ロシア連合軍" },
  compassDirs: { normal: ["東", "南", "西", "北"], flipped: ["西", "北", "東", "南"] },
  worksChar: "o",
  worksChars: ["o"],
  // 0.38：手続き描画（絵図のフォールバック）の装飾色を冬の寒色に
  // 統一した（逆茂木の線と街道は冷えた灰色寄り）。未指定時の
  // エンジン既定色は従来の暖色のまま（夏の作品向け）
  theme: { treeFill: "rgba(245,248,250,0.85)", plainStroke: "rgba(140,150,160,0.35)",
    worksFill: "rgba(106,98,84,0.75)", worksHi: "rgba(130,120,102,0.8)",
    worksBandA: "rgba(106,98,84,0.50)", worksBandB: "rgba(130,120,102,0.55)",
    roadEdge: "rgba(118,128,140,0.9)", roadFill: "#edf0ee" },
  orderSfx: { sweden: { sfx: "order", skipSquare: true }, allied: { sfx: "orderPl" } },
  order2Src: {
    column: "audio/order-column-allied.mp3?v=20261201-frau1",
    line: "audio/order-line-allied.mp3?v=20261201-frau1",
    square: "audio/order-square-allied.mp3?v=20261201-frau1",
  },
  assetVer: "20261201-frau1",
  shockLabel: "連合軍",
  collapse: { threshold: 20, offset: 19, text: "⚠ 連合軍は総崩れとなった。将校団は統制を失い、兵はフラウシュタットへの街道に殺到し始める。" },
  hqRefuge: { col: 14, row: 1 },
  holdLimitRow: 13,
  flagFamilies: { swe: [0, 3, 5, 7], sax: [1, 4, 8, 10], rus: [2, 9, 11, 6] },
  snowfx: {
    maxFlakes: 64, calmBase: 6000, calmVar: 8000, gustBase: 4500, gustVar: 3500,
    rBase: 0.8, rVar: 1.7, vxBase: 26, vxVar: 30, vyBase: 14, vyVar: 22,
    aBase: 0.22, aVar: 0.33, spawnBase: 1, spawnExtraProb: 0.6,
  },
  texts: {
    columnFormNote: "射撃／白兵とも戦力半分で可",
    hqDeath: { title: "連合軍の勝利", text: "レーンスケルドが戦死した。司令官を失ったスウェーデン軍は退いていった。" },
    foeGone: "戦場に連合軍の中隊は残っていない。",
    sweGone: { title: "連合軍の勝利", text: "スウェーデン軍の中隊は壊滅した。シューレンブルクの陣地は守られた。" },
  },
  // 地図（行0=上端=史実の東・フラウシュタット方面）。
  // .:平地 r:街道 V:村落 w:林・茂み m:凍った湿地 o:障害物（逆茂木）
  map: [
    "..............r...............",
    "..............r...............",
    "..............r...............",
    "..............r...............",
    "..............r...............",
    "..............r...............",
    "..............r...............",
    "..............r...............",
    "..............r...............",
    "..............r...............",
    "..............r...............",
    ".VV...........r.............VV",
    ".VV...........r.............VV",
    "...oooooooooooooooooooooooo...",
    "..............r.........ww....",
    "..............r..........ww...",
    "..mm..........r.......w.......",
    "....m.........rm........m.....",
    "..m.m.........r.........m.....",
    "..............r...............",
    "...m..........r...............",
    "..............r...............",
    "..............r...............",
    "..............r...............",
    "..............r...............",
    "..............r...............",
    "..............r...............",
    "..............r...............",
    "..............r...............",
    "..............r...............",
  ],
  // 連合軍の退路（フラウシュタットへの街道の出口、上端）
  escapeHexes: [[13, 0], [14, 0], [15, 0]],
  breachRow: 10, // この行以下（row<=10）に達したスウェーデン中隊は連合軍の戦線を突破したものとする
  roadRow: 3,    // この行以下（row<=3）に達したスウェーデン中隊は退路の街道に到達したものとする
  // size は地名の文字の大きさ（0.38 で書き文字化に合わせて付与）
  labels: [
    { col: 2, row: 10, text: "ゲイエルスドルフ", size: 20 },
    { col: 27, row: 10, text: "レールスドルフ", size: 20 },
    { col: 14, row: 2, text: "フラウシュタット（退路）", size: 19 },
    { col: 8, row: 13, text: "逆茂木の線", size: 18 },
    { col: 3, row: 19, text: "凍った湿地", size: 17 },
    { col: 13, row: 29, text: "スウェーデン軍展開地", size: 18 },
  ],
  units: (() => {
    const U = [];
    const baseStr = { mus: 4, pike: 4, cav: 4, art: 3, cmd: 2, gen: 3 };
    function add(side, type, name, col, row, o) {
      o = o || {};
      U.push({
        side, type, name, col, row,
        str: o.str != null ? o.str : baseStr[type],
        face: o.face != null ? o.face : (side === "sweden" ? 1 : 4),
        bn: o.bn || null,
        bnName: o.bnName || null,
        form: "line",
        quality: o.quality != null ? o.quality : 1,
        guard: !!o.guard,
        hq: !!o.hq,
        nation: o.nation || (side === "sweden" ? "swe" : "sax"),
        rus: !!o.rus,
      });
    }
    // 大隊: hexes に pattern（M=銃兵, P=パイク）の中隊を並べ、大隊長を置く
    function battalion(side, id, full, short, hexes, pattern, o) {
      o = o || {};
      hexes.forEach(([c, r], i) => {
        add(side, pattern[i] === "P" ? "pike" : "mus",
          `${short}第${i + 1}中隊`, c, r,
          { bn: id, bnName: full, str: o.str, quality: o.quality, guard: o.guard,
            nation: o.nation, rus: o.rus });
      });
      if (o.cmd) add(side, "cmd", `${full}大隊長`, o.cmd[0], o.cmd[1],
        { bn: id, bnName: full, nation: o.nation, rus: o.rus });
    }
    const rowOf = (row, c0, n) => Array.from({ length: n }, (_, i) => [c0 + i, row]);

    // ===== スウェーデン軍（下端に展開、face 1=上）=====
    // 歩兵（中央。史実では3縦隊で前進した）
    battalion("sweden", "uppland", "ウップランド連隊", "ウップランド", rowOf(26, 3, 6), "MMPPMM",
      { cmd: [5, 27] });
    battalion("sweden", "vastman", "ヴェストマンランド連隊", "ヴェストマン", rowOf(25, 10, 6), "MMPPMM",
      { cmd: [12, 26] });
    battalion("sweden", "vasterbotten", "ヴェステルボッテン連隊", "ヴェステルボッテン", rowOf(25, 16, 6), "MMPPMM",
      { cmd: [18, 26] });
    battalion("sweden", "soderman", "セーデルマンランド連隊", "セーデルマン", rowOf(27, 10, 6), "MMPPMM",
      { cmd: [12, 28] });
    battalion("sweden", "kronoberg", "クローノベリ連隊", "クローノベリ", rowOf(27, 16, 6), "MMPPMM",
      { cmd: [18, 28] });
    battalion("sweden", "ostgota", "エステルイェータランド連隊", "エステルイェータ", rowOf(26, 22, 6), "MMPPMM",
      { cmd: [24, 27] });
    // 左翼騎兵（北翼。フンメルヒエルム）
    add("sweden", "cav", "ニーランド騎兵戦隊", 0, 24, { bn: "cav-n", bnName: "左翼騎兵（フンメルヒエルム）" });
    add("sweden", "cav", "アーデルスファーナン戦隊", 1, 23, { bn: "cav-n", bnName: "左翼騎兵（フンメルヒエルム）" });
    add("sweden", "cav", "リヴレゲメント騎兵戦隊", 2, 25, { bn: "cav-n", bnName: "左翼騎兵（フンメルヒエルム）" });
    add("sweden", "cav", "スモーランド騎兵戦隊", 0, 27, { bn: "cav-n", bnName: "左翼騎兵（フンメルヒエルム）" });
    add("sweden", "cav", "エステルイェータ騎兵戦隊", 1, 25, { bn: "cav-n", bnName: "左翼騎兵（フンメルヒエルム）" });
    add("sweden", "cav", "カレリア竜騎兵戦隊", 2, 23, { bn: "cav-n", bnName: "左翼騎兵（フンメルヒエルム）" });
    add("sweden", "gen", "フンメルヒエルム将軍", 1, 24, { bn: "cav-n", bnName: "左翼騎兵（フンメルヒエルム）" });
    // 右翼騎兵（南翼。クラッソウの竜騎兵）
    add("sweden", "cav", "リヴ竜騎兵戦隊", 29, 24, { bn: "cav-s", bnName: "右翼騎兵（クラッソウ）", quality: 2 });
    add("sweden", "cav", "北スコーネ騎兵戦隊", 28, 23, { bn: "cav-s", bnName: "右翼騎兵（クラッソウ）" });
    add("sweden", "cav", "竜騎兵第3戦隊", 27, 25, { bn: "cav-s", bnName: "右翼騎兵（クラッソウ）" });
    add("sweden", "cav", "竜騎兵第4戦隊", 29, 27, { bn: "cav-s", bnName: "右翼騎兵（クラッソウ）" });
    add("sweden", "cav", "竜騎兵第5戦隊", 28, 25, { bn: "cav-s", bnName: "右翼騎兵（クラッソウ）" });
    add("sweden", "cav", "ヴァラッハ騎兵戦隊", 27, 23, { bn: "cav-s", bnName: "右翼騎兵（クラッソウ）", quality: 0 });
    add("sweden", "gen", "クラッソウ将軍", 28, 24, { bn: "cav-s", bnName: "右翼騎兵（クラッソウ）" });
    // 総司令官と歩兵指揮官（スウェーデン軍に砲兵はない）
    add("sweden", "gen", "レーンスケルド将軍", 13, 28, { hq: true });
    add("sweden", "gen", "スパッレ将軍", 17, 28, {});

    // ===== ザクセン＝ロシア連合軍（陣地線に布陣、face 4=下）=====
    // 第1線（row 12）。北（画面左）からザクセン歩兵、左翼（南＝画面右）にロシア歩兵
    battalion("allied", "sax-garde1", "ポーランド近衛連隊", "ポーランド近衛", rowOf(12, 3, 4), "MMMM",
      { str: 5, quality: 2, guard: true, cmd: [4, 11] });
    battalion("allied", "sax-garde2", "ザクセン近衛連隊", "ザクセン近衛", rowOf(12, 7, 4), "MMMM",
      { str: 5, quality: 2, guard: true, cmd: [8, 11] });
    battalion("allied", "sax-kurprinz", "クーアプリンツ連隊", "クーアプリンツ", rowOf(12, 11, 4), "MMMM",
      { str: 4, quality: 1, guard: true, cmd: [12, 11] });
    battalion("allied", "sax-konigin", "ケーニギン連隊", "ケーニギン", rowOf(12, 15, 4), "MMMM",
      { str: 4, quality: 1, guard: true, cmd: [17, 11] });
    battalion("allied", "rus-patkul", "パトクル連隊（ロシア）", "パトクル", rowOf(12, 19, 4), "MPMM",
      { str: 5, quality: 1, guard: true, nation: "rus", rus: true, cmd: [20, 11] });
    battalion("allied", "rus-holstein", "ホルシュタイン連隊（ロシア）", "ホルシュタイン", rowOf(12, 23, 4), "MPMM",
      { str: 5, quality: 1, guard: true, nation: "rus", rus: true, cmd: [24, 11] });
    // 第2線（row 10）
    battalion("allied", "sax-furstenberg", "フュルステンベルク連隊", "フュルステンベルク", rowOf(10, 5, 4), "MMMM",
      { str: 4, quality: 1, cmd: [6, 9] });
    battalion("allied", "sax-reuss", "ロイス連隊", "ロイス", rowOf(10, 10, 4), "MMMM",
      { str: 4, quality: 1, cmd: [11, 9] });
    battalion("allied", "sax-venediger", "フェーネディガー連隊（傭兵）", "フェーネディガー", rowOf(10, 15, 4), "MMMM",
      { str: 4, quality: 0, cmd: [16, 9] });
    battalion("allied", "rus-arnstedt", "アーンシュテット連隊（ロシア）", "アーンシュテット", rowOf(10, 20, 4), "MPMM",
      { str: 5, quality: 1, nation: "rus", rus: true, cmd: [21, 9] });
    battalion("allied", "rus-streltsy", "ストレルツィ連隊（ロシア）", "ストレルツィ", rowOf(10, 24, 4), "MMMM",
      { str: 4, quality: 0, nation: "rus", rus: true, cmd: [25, 9] });
    // 砲兵（第1線の間隙と後方に配置された32門を5個砲兵隊に集約）
    add("allied", "art", "ザクセン砲兵第1隊", 5, 11, {});
    add("allied", "art", "ザクセン砲兵第2隊", 11, 11, {});
    add("allied", "art", "ザクセン砲兵第3隊", 16, 11, {});
    add("allied", "art", "ザクセン砲兵第4隊", 21, 11, {});
    add("allied", "art", "ザクセン砲兵第5隊", 25, 11, {});
    // 北翼騎兵（ザクセン右翼。プレッツ）
    add("allied", "cav", "近衛騎兵（ガルド・デュ・コール）", 0, 9, { bn: "cav-an", bnName: "北翼騎兵（プレッツ）", quality: 1 });
    add("allied", "cav", "ボイスト騎兵戦隊", 0, 12, { bn: "cav-an", bnName: "北翼騎兵（プレッツ）", quality: 0 });
    add("allied", "cav", "アイヒシュテット竜騎兵戦隊", 0, 14, { bn: "cav-an", bnName: "北翼騎兵（プレッツ）", quality: 0 });
    add("allied", "cav", "ヴランゲル竜騎兵戦隊", 2, 14, { bn: "cav-an", bnName: "北翼騎兵（プレッツ）", quality: 0 });
    add("allied", "cav", "フュルステンベルク竜騎兵戦隊", 1, 16, { bn: "cav-an", bnName: "北翼騎兵（プレッツ）", quality: 0 });
    add("allied", "gen", "プレッツ将軍", 1, 10, { bn: "cav-an", bnName: "北翼騎兵（プレッツ）" });
    // 南翼騎兵（ザクセン左翼。デューネヴァルト）
    add("allied", "cav", "シュヴァリエ近衛騎兵戦隊", 29, 9, { bn: "cav-as", bnName: "南翼騎兵（デューネヴァルト）", quality: 1 });
    add("allied", "cav", "ヨルダン竜騎兵戦隊", 29, 12, { bn: "cav-as", bnName: "南翼騎兵（デューネヴァルト）", quality: 0 });
    add("allied", "cav", "フレミング竜騎兵戦隊", 29, 14, { bn: "cav-as", bnName: "南翼騎兵（デューネヴァルト）", quality: 0 });
    add("allied", "cav", "竜騎兵第4戦隊（ザクセン）", 27, 14, { bn: "cav-as", bnName: "南翼騎兵（デューネヴァルト）", quality: 0 });
    add("allied", "cav", "竜騎兵第5戦隊（ザクセン）", 28, 16, { bn: "cav-as", bnName: "南翼騎兵（デューネヴァルト）", quality: 0 });
    add("allied", "gen", "デューネヴァルト将軍", 28, 10, { bn: "cav-as", bnName: "南翼騎兵（デューネヴァルト）" });
    // 連合軍の将軍
    add("allied", "gen", "シューレンブルク将軍", 14, 8, { hq: true });
    add("allied", "gen", "ドロステ将軍", 9, 8, {});
    add("allied", "gen", "フォン・デア・ゴルツ将軍", 22, 8, { nation: "rus" });
    return U;
  })(),
};

// 地形定義: cost は移動コスト（MP制、平地=2を基準に2倍スケール）, def は防御側の戦力ボーナス
// color は手続き描画（絵図のフォールバック）用。0.38 で雪原が
// 「砂漠」に見えないよう寒色へ寄せた。cost／def は無変更
const TERRAIN = {
  ".": { name: "平地（雪原）", cost: 2, def: 0, color: "#e9eef3" },
  "r": { name: "街道", cost: 2, def: 0, color: "#dde3e6" },
  "V": { name: "村落", cost: 2, def: 1, color: "#b3a996" },
  "w": { name: "林・茂み", cost: 3, def: 1, color: "#66805f" },
  "m": { name: "凍った湿地", cost: 3, def: 0, color: "#b9c8c4" },
  "o": { name: "障害物（逆茂木）", cost: 4, def: 1, color: "#8d8272" }
};
