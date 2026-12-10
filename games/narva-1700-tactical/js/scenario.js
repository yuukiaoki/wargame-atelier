// ナルヴァ 1700・戦術級 シナリオ
// 1ヘックス = 1中隊、1ヘックス = 50m。盤面 24×34（約1.2km × 1.7km）。
// 地図は90度回転して表示する: 画面の上方向 = 史実の東（ナロヴァ川方向）。
// スウェーデン軍は下端（南端=史実の西）に展開し、上方向へ前進する。
// 向き face: ヘックスの頂点方向を指す軸で、0=右上 1=上 2=左上 3=左下 4=下
// 5=右下（画面基準）。正面は軸の両側にある2ヘックス（正面ペア）。
// スウェーデン軍は face 1（上）、ロシア軍は face 4（下）を初期向きとする。
//
// 編成の典拠（要約。詳細は README.md）:
// - スウェーデン大隊: 中隊は銃兵84・パイク兵48・擲弾兵12（約150名）でパイクは
//   約1/3、大隊中央に配置（Shamenkov『Charles XII's Karoliners』、Wikipedia
//   "Caroleans"）。本作では6中隊 = 銃・銃・パイク・パイク・銃・銃 で表現。
// - ロシア軍: 1700年時点の中隊定数は火縄銃兵84・パイク兵18（約18%）との
//   説（Konstam, Osprey『Peter the Great's Army 1: Infantry』）がある一方、
//   1699〜1700年の新編連隊はパイク兵を持たず火縄銃兵のみだったとする整理
//   （Rabinovich の研究に基づく要約）もある。本作では後者を主に採り、守備・
//   予備大隊は銃兵主体でパイク中隊は一部大隊に1個のみ、近衛は各1個とした。
"use strict";

const SCENARIO = {
  id: "narva-1700-tactical",
  title: "ナルヴァ 1700・戦術級",
  subtitle: "1700年11月30日 — 中隊級で描くカール12世の突撃",
  cols: 24,
  rows: 34,
  maxTurns: 30,
  // --- 共通エンジン（shared/）向けの設定（共通化で追加） ---
  version: "0.210",
  foeSide: "russia",
  topSide: "russia",
  worldW: 1176, worldH: 1386,
  lsPrefix: "narva1700tactical",
  sideLabels: { sweden: "スウェーデン軍", foe: "ロシア軍" },
  compassDirs: { normal: ["東", "南", "西", "北"], flipped: ["西", "北", "東", "南"] },
  worksChar: "t",
  worksChars: ["t"],
  // 0.29：手続き描画（絵図のフォールバック）の装飾色を冬の寒色に
  // 統一した（丘は雪をかぶった青灰色、土塁と街道は冷えた灰色寄り）。
  // 未指定時のエンジン既定色は従来の暖色のまま（夏の作品向け）
  theme: { treeFill: "rgba(245,248,250,0.85)", plainStroke: "rgba(140,150,160,0.35)",
    hillFill: "rgba(148,164,182,0.55)", hillShade: "rgba(94,110,130,0.38)",
    worksFill: "rgba(106,98,84,0.75)", worksHi: "rgba(130,120,102,0.8)",
    worksBandA: "rgba(106,98,84,0.50)", worksBandB: "rgba(130,120,102,0.55)",
    roadEdge: "rgba(118,128,140,0.9)", roadFill: "#edf0ee" },
  orderSfx: { sweden: { sfx: "order", skipSquare: true } },
  assetVer: "20261201-tac19",
  shockLabel: "ロシア軍",
  collapse: { threshold: 22, offset: 21, text: "⚠ ロシア軍は総崩れとなった。将校団は統制を失い、兵はカンペルホルム橋へ殺到し始める。" },
  artGoal: { col: 11, row: 22, hillBonus: 25 },
  hqRefuge: { col: 5, row: 3 },
  holdLimitRow: 13,
  unitArt: {
    inf: { sweden: "images/carolean-march.webp", russia: "images/russian-line.webp" },
    art: { sweden: "images/artillery-battery.webp", russia: "images/russian-artillery.webp" },
    cav: { sweden: "images/cavalry-charge.webp", russia: "images/russian-cavalry.webp" },
  },
  unitArtAlt: {
    "images/carolean-march.webp": "吹雪の中を行進するカロリン兵",
    "images/russian-line.webp": "環状築城線の前で戦列を組むロシア銃兵",
    "images/artillery-battery.webp": "砲撃するスウェーデン砲兵",
    "images/russian-artillery.webp": "砲撃するロシア砲兵",
    "images/cavalry-charge.webp": "突撃するスウェーデン騎兵",
    "images/russian-cavalry.webp": "ロシア竜騎兵",
  },
  texts: {
    columnFormNote: "射撃／白兵の戦闘力は半分",
    hqDeath: { title: "ロシア軍の勝利", text: "カール12世が戦死した。18歳の王の冒険はナルヴァの雪原で終わり、スウェーデン軍は退いていった。" },
    foeGone: "戦場にロシア軍の中隊は残っていない。",
    sweGone: { title: "ロシア軍の勝利", text: "スウェーデン救援軍の中隊は壊滅した。ナルヴァの包囲は続く。" },
  },
  blizzardFrom: 3, // このターン以降、両軍とも吹雪（射撃-1・視界制限）
  // 地図（行0=上端=史実の東岸側）。.:平地 r:街道 h:丘 w:森 t:築城/攻城土塁
  // C:要塞 ~:ナロヴァ川 B:カンペルホルム橋 I:イヴァンゴロド
  map: [
    "~~~~.~~~~~~II~~~~~~~~~~~",
    "~~~~B~~~~~CCCC~~~~~~~~~~",
    "....r.....CCCC..........",
    ".....r.....r............",
    "......r...trt...........",
    ".......r...r............",
    "........r..rr...........",
    "...........rr......w....",
    "...........rr.....w.....",
    "...........rr...........",
    "...........rr...........",
    "...........rr........ttt",
    "..tttttt.ttttttt.tttt...",
    "tt.........r............",
    "...........r............",
    "...........r............",
    "...........r............",
    "...........r............",
    "...........r............",
    "...........r............",
    "...h.......r............",
    "...h......hrhh..........",
    ".........hhrhhh.........",
    ".........hhrh...........",
    "...........r............",
    "...........r............",
    "...........r............",
    "......w....r........w...",
    ".......w...r.........w..",
    ".ww........r.....w......",
    "..w........r....w.......",
    "...........r............",
    "...........r............",
    "...........r............",
  ],
  smokeAt: { col: 11, row: 2 },      // 要塞方面の煙（攻城砲の目標）
  bridge: { col: 4, row: 1 },        // カンペルホルム橋
  eastBank: { col: 4, row: 0 },      // 橋の対岸
  bridgeApproach: { col: 4, row: 2 },// 橋の手前（こちら側）
  breachRow: 10,                     // この行以下（row<=10）に達したスウェーデン中隊は築城線突破
  // size は地名の文字の大きさ（0.29 で書き文字化に合わせて付与）
  labels: [
    { col: 12, row: 33, text: "レーヴァル街道", size: 17 },
    { col: 14, row: 24, text: "ヘルマンスベルク", size: 19 },
    { col: 19, row: 13, text: "露軍環状築城線", size: 20 },
    { col: 20, row: 9, text: "露軍野営地", size: 18 },
    { col: 6, row: 2, text: "カンペルホルム橋", size: 21 },
    { col: 11, row: 3, text: "ナルヴァ要塞", size: 22 },
    { col: 17, row: 0, text: "イヴァンゴロド", size: 20 },
    { col: 20, row: 1, text: "ナロヴァ川", size: 22 },
    { col: 2, row: 29, text: "スウェーデン軍展開地", size: 18 },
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
      });
    }
    // 大隊: hexes に pattern（M=銃兵, P=パイク）の中隊を並べ、大隊長を置く
    function battalion(side, id, full, short, hexes, pattern, o) {
      o = o || {};
      hexes.forEach(([c, r], i) => {
        add(side, pattern[i] === "P" ? "pike" : "mus",
          `${short}第${i + 1}中隊`, c, r,
          { bn: id, bnName: full, str: o.str, quality: o.quality, guard: o.guard });
      });
      if (o.cmd) add(side, "cmd", `${full}大隊長`, o.cmd[0], o.cmd[1], { bn: id, bnName: full });
    }
    const rowOf = (row, c0, n) => Array.from({ length: n }, (_, i) => [c0 + i, row]);

    // ===== スウェーデン軍（下端に展開、face 1=上）=====
    battalion("sweden", "guard", "リヴガルド近衛", "近衛", rowOf(19, 10, 6), "MMPPMM",
      { str: 5, quality: 2, cmd: [12, 20] });
    battalion("sweden", "uppland", "ウップランド連隊", "ウップランド", rowOf(19, 2, 6), "MMPPMM",
      { cmd: [4, 20] });
    battalion("sweden", "soderman", "セーデルマンランド連隊", "セーデルマン", rowOf(19, 16, 6), "MMPPMM",
      { cmd: [20, 20] });
    battalion("sweden", "halsinge", "ヘルシンゲ連隊", "ヘルシンゲ", rowOf(21, 1, 6), "MMPPMM",
      { cmd: [3, 22] });
    battalion("sweden", "vasterbotten", "ヴェステルボッテン連隊", "ヴェステルボッテン", rowOf(21, 8, 6), "MMPPMM",
      { cmd: [10, 22] });
    battalion("sweden", "narke", "ネルケ＝ヴェルムランド連隊", "ネルケ", rowOf(21, 18, 6), "MMPPMM",
      { cmd: [20, 22] });
    battalion("sweden", "dal", "ダーラナ連隊", "ダーラナ", rowOf(20, 14, 6), "MMPPMM",
      { cmd: [16, 21] });
    battalion("sweden", "vastman", "ヴェストマンランド連隊", "ヴェストマン", rowOf(17, 11, 6), "MMPPMM",
      { cmd: [13, 18] });
    add("sweden", "gen", "カール12世", 11, 20, { hq: true });
    add("sweden", "gen", "ヴェリングク将軍", 5, 22, {});
    add("sweden", "gen", "ステンボック将軍", 17, 22, {});
    // 騎兵: 左翼（史実の北翼。橋の確保に向かう）と右翼
    [[2, 23], [4, 23], [6, 23], [7, 22]].forEach(([c, r], i) =>
      add("sweden", "cav", `左翼騎兵第${i + 1}戦隊`, c, r, { bn: "cav-n" }));
    add("sweden", "cmd", "左翼騎兵指揮官", 4, 24, { bn: "cav-n" });
    [[19, 22], [17, 23], [22, 22], [21, 23], [15, 22]].forEach(([c, r], i) =>
      add("sweden", "cav", `右翼騎兵第${i + 1}戦隊`, c, r, { bn: "cav-s" }));
    add("sweden", "cmd", "レーンスキョルド将軍", 19, 23, { bn: "cav-s" });
    // 砲兵（ヘルマンスベルク上とその後方）
    add("sweden", "art", "砲兵隊（丘上）", 10, 23, {});
    add("sweden", "art", "砲兵隊（丘上）", 12, 22, {});
    add("sweden", "art", "砲兵隊", 11, 25, {});
    add("sweden", "art", "砲兵隊", 12, 25, {});

    // ===== ロシア軍（築城線は12行目付近を横断、face 4=左下）=====
    battalion("russia", "line-n", "第1守備大隊（北）", "守備1", [[1, 13], [2, 12], [3, 12], [4, 12], [5, 12], [6, 12]], "MMPMMM",
      { str: 5, quality: 0, guard: true, cmd: [3, 11] });
    battalion("russia", "line-nc", "第2守備大隊（北中）", "守備2", rowOf(12, 7, 6), "MMMMMM",
      { str: 5, quality: 0, guard: true, cmd: [9, 11] });
    battalion("russia", "line-sc", "第3守備大隊（南中）", "守備3", rowOf(12, 13, 6), "MMMPMM",
      { str: 5, quality: 0, guard: true, cmd: [15, 11] });
    battalion("russia", "line-s", "第4守備大隊（南）", "守備4", [[19, 12], [20, 12], [20, 11], [21, 11], [22, 11], [23, 11]], "MMMMMM",
      { str: 5, quality: 0, guard: true, cmd: [21, 10] });
    // 予備（野営地）
    battalion("russia", "golovin", "ゴロヴィン連隊", "ゴロヴィン", rowOf(9, 5, 6), "MMMMMM",
      { cmd: [7, 8] });
    battalion("russia", "preob", "プレオブラジェンスキー近衛連隊", "プレオブラジェン", rowOf(8, 9, 4), "MPMM",
      { str: 5, quality: 2, cmd: [10, 7] });
    battalion("russia", "semyon", "セミョーノフスキー近衛連隊", "セミョーノフ", rowOf(8, 13, 4), "MMPM",
      { str: 5, quality: 2, cmd: [14, 7] });
    battalion("russia", "trubetskoy", "トルベツコイ連隊（射撃兵混成）", "トルベツコイ", rowOf(9, 13, 6), "MMMMMM",
      { quality: 0, cmd: [17, 8] });
    battalion("russia", "weide", "ヴァイデ連隊", "ヴァイデ", rowOf(7, 16, 6), "MMMMPM",
      { cmd: [18, 6] });
    battalion("russia", "repnin", "レプニン連隊", "レプニン", rowOf(10, 14, 6), "MMMMMM",
      { cmd: [16, 11] });
    // 竜騎兵（橋側=左と、右翼）
    [[2, 6], [3, 5], [4, 6], [5, 5]].forEach(([c, r], i) =>
      add("russia", "cav", `竜騎兵第${i + 1}戦隊`, c, r, { bn: "drag-n" }));
    add("russia", "gen", "シェレメーテフ将軍", 3, 6, { bn: "drag-n" });
    [[18, 5], [19, 4], [20, 5], [21, 4]].forEach(([c, r], i) =>
      add("russia", "cav", `右翼竜騎兵第${i + 1}戦隊`, c, r, { bn: "drag-s" }));
    add("russia", "cmd", "右翼竜騎兵指揮官", 20, 4, { bn: "drag-s" });
    // 砲兵: 野戦砲は下向き、攻城砲2隊は要塞向き（face 1=上）で始まる
    add("russia", "art", "野戦砲兵隊", 7, 10, {});
    add("russia", "art", "野戦砲兵隊", 12, 10, {});
    add("russia", "art", "野戦砲兵隊", 20, 10, {});
    add("russia", "art", "攻城砲兵隊", 10, 5, { str: 4, face: 1 });
    add("russia", "art", "攻城砲兵隊", 13, 5, { str: 4, face: 1 });
    add("russia", "art", "野営砲兵隊", 11, 7, {});
    add("russia", "gen", "ド・クロワ公（総司令官）", 11, 6, { hq: true });
    add("russia", "gen", "ゴロヴィン将軍", 6, 7, {});
    add("russia", "gen", "トルベツコイ公", 19, 8, {});
    add("russia", "gen", "ヴァイデ将軍", 16, 6, {});
    return U;
  })(),
};

// 地形定義: cost は移動コスト（MP制、平地=2を基準に2倍スケール）, def は防御側の戦力ボーナス
// color は手続き描画（絵図のフォールバック）用。0.29 で雪原が
// 「砂漠」に見えないよう寒色へ寄せた（地色は白＋青灰色、丘は雪の
// 青灰色、要塞は冷えた石色）。cost／def は無変更
const TERRAIN = {
  ".": { name: "平地（雪原）", cost: 2, def: 0, color: "#e9eef3" },
  "r": { name: "街道", cost: 2, def: 0, color: "#dde3e6" },
  "h": { name: "丘陵", cost: 3, def: 1, color: "#a9b6c2" },
  "w": { name: "林", cost: 3, def: 1, color: "#66805f" },
  "t": { name: "築城線・土塁", cost: 4, def: 2, color: "#8d8272" },
  "C": { name: "ナルヴァ要塞", cost: Infinity, def: 0, color: "#aca698" },
  "I": { name: "イヴァンゴロド", cost: Infinity, def: 0, color: "#aca698" },
  "~": { name: "ナロヴァ川", cost: Infinity, def: 0, color: "#7598b5" },
  "B": { name: "カンペルホルム橋", cost: 2, def: 0, color: "#9a7c52" }
};
