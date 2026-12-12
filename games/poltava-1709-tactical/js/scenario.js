// ポルタヴァ 1709・戦術級 シナリオ
// 1ヘックス = 1中隊、1ヘックス = 50m。盤面 24×34（約1.2km × 1.7km）。
// 地図は180度回転して表示する: 画面の上方向 = 史実の南（ポルタヴァ方面）。
// ロシア軍の本陣は上端（南）にあり、堡塁線はその手前（北）に T 字形に
// 張り出す。スウェーデン軍は下端（北端=プシカリフカ方面）に展開し、
// 上方向へ前進する。
// 向き face: ヘックスの頂点方向を指す軸で、0=右上 1=上 2=左上 3=左下 4=下
// 5=右下（画面基準）。正面は軸の両側にある2ヘックス（正面ペア）。
// スウェーデン軍は face 1（上）、ロシア軍は face 4（下）を初期向きとする。
//
// 編成の典拠（要約。詳細は README.md）:
// - スウェーデン大隊: ナルヴァ戦術級と同じく6中隊 = 銃・銃・パイク・
//   パイク・銃・銃（パイク約1/3、大隊中央）。歩兵は近衛・諸連隊あわせて
//   約8,000。ロース隊は堡塁線を抜けた先行歩兵約2,600の分離部隊として
//   2個大隊で表現し、線の向こう側（本陣側）に孤立配置する。
// - ロシア軍: 1709年の改革後の軍制。歩兵は銃剣主体でパイクはほぼ消え、
//   本作の大隊は銃兵主体（近衛と一部大隊にパイク中隊1〜2）。練度は
//   スウェーデン軍に近い水準（新兵扱いの大隊はない。コサックのみ新兵）。
// - 砲兵: ロシア軍は本陣に集中（100門超のうち本陣砲兵として4隊＋堡塁
//   砲2隊に集約）。スウェーデン軍は前線に持ち出せた4門のみ（1隊）。
"use strict";

const SCENARIO = {
  id: "poltava-1709-tactical",
  title: "ポルタヴァ 1709・戦術級",
  subtitle: "1709年7月8日（グレゴリオ暦） — 堡塁線と本陣",
  cols: 24,
  rows: 34,
  maxTurns: 18,
  // --- 共通エンジン（shared/）向けの設定（共通化で追加） ---
  version: "0.35",
  foeSide: "russia",
  topSide: "russia",
  worldW: 1176, worldH: 1386,
  lsPrefix: "poltava1709tactical",
  sideLabels: { sweden: "スウェーデン軍", foe: "ロシア軍" },
  compassDirs: { normal: ["南", "西", "北", "東"], flipped: ["北", "東", "南", "西"] },
  worksChar: "t",
  worksChars: ["t", "B"],
  theme: { treeFill: "rgba(126,166,96,0.9)", plainStroke: "rgba(148,138,88,0.4)" },
  orderSfx: { sweden: { sfx: "order", skipSquare: true } },
  assetVer: "20261201-tac19",
  shockEnabled: false,
  shockLabel: "ロシア軍",
  collapse: { threshold: 22, offset: 21, text: "⚠ ロシア軍は総崩れとなった。" },
  unitArt: {
    inf: { sweden: "images/carolean-march.webp", russia: "images/russian-line.webp" },
    art: { sweden: "images/artillery-battery.webp", russia: "images/russian-artillery.webp" },
    cav: { sweden: "images/cavalry-charge.webp", russia: "images/russian-cavalry.webp" },
  },
  unitArtAlt: {
    "images/carolean-march.webp": "行進するカロリン兵",
    "images/russian-line.webp": "堡塁線の前で戦列を組むロシア銃兵",
    "images/artillery-battery.webp": "砲撃するスウェーデン砲兵",
    "images/russian-artillery.webp": "砲撃するロシア砲兵",
    "images/cavalry-charge.webp": "突撃するスウェーデン騎兵",
    "images/russian-cavalry.webp": "ロシア竜騎兵",
  },
  texts: {
    columnFormNote: "射撃／白兵の戦闘力は半分",
    hqDeath: { title: "ロシア軍の勝利", text: "カール12世が戦死した。王の冒険はポルタヴァの草原で終わり、スウェーデン軍は退いていった。" },
    foeGone: "戦場にロシア軍の中隊は残っていない。",
  },
  blizzardFrom: 99, // 吹雪はない（6月の戦い）。エンジンの吹雪判定を無効化する番兵値
  // 地図（行0=上端=史実の南・ロシア軍本陣側）。.:平地（草原） r:街道
  // h:丘陵 w:林 t:野戦築城（本陣） B:堡塁 b:堡塁（未完成）
  map: [
    "........................",
    "........................",
    "....tttttttttttttttt....",
    "....t..............t....",
    "....t..............t....",
    "....t..............t....",
    "....t..............t....",
    "....ttttt.tttt.ttttt....",
    "............r...........",
    "............r...........",
    "............r...........",
    "............r...........",
    "............r......w....",
    "............r......w....",
    "............r...........",
    "............r...........",
    "....B..B..B.rB..B..B....",
    "..w.........r...........",
    ".w.........Br......w....",
    "............r......w....",
    "...........Br......w....",
    "............r......w....",
    "...........br...........",
    "............r......w....",
    ".w.........br...........",
    "......h.....r...........",
    ".......h....r...........",
    "............r...........",
    "............r...........",
    "............r...........",
    "............r...........",
    "............r...........",
    "............r...........",
    "............r...........",
  ],
  smokeAt: { col: 11, row: 5 },      // 本陣砲兵の煙
  breachRow: 7,                      // この行以下（row<=7）に達したスウェーデン中隊は本陣の築城線に到達したものとする
  withdrawRow: 33,                   // この行（画面下端）に達したスウェーデン軍ユニットは戦場から離脱できる
  holdLimitRow: 15,                  // 本陣歩兵の反撃はこの行より先（row>15）へは出ない（堡塁線を背にする）
  reserveReleaseRow: 18,             // 分離部隊以外の中隊がこの行以下に達したら予備温存を解く
  artGoal: { col: 11, row: 24 },     // スウェーデン砲兵（4門）の目指す砲撃位置
  hqRefuge: { col: 11, row: 1 },     // ピョートル本隊が退く先（本陣の奥）
  // size は地名の文字の大きさ（0.33 で書き文字化に合わせて付与）
  labels: [
    { col: 11, row: 1, text: "ロシア軍本陣", size: 20 },
    { col: 6, row: 15, text: "堡塁線", size: 19 },
    { col: 21, row: 19, text: "ブディシチの森", size: 18 },
    { col: 1, row: 20, text: "ヤコフツィの森", size: 18 },
    { col: 13, row: 32, text: "プシカリフカ方面", size: 18 },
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
        litter: !!o.litter,
        detached: !!o.detached,
        grp: o.grp || null,
        startLine: !!o.startLine,
      });
    }
    // 大隊: hexes に pattern（M=銃兵, P=パイク）の中隊を並べ、大隊長を置く
    function battalion(side, id, full, short, hexes, pattern, o) {
      o = o || {};
      hexes.forEach(([c, r], i) => {
        add(side, pattern[i] === "P" ? "pike" : "mus",
          `${short}第${i + 1}中隊`, c, r,
          { bn: id, bnName: full, str: o.str, quality: o.quality, guard: o.guard,
            detached: o.detached, grp: o.grp, startLine: o.startLine });
      });
      if (o.cmd) add(side, "cmd", `${full}大隊長`, o.cmd[0], o.cmd[1],
        { bn: id, bnName: full, detached: o.detached, grp: o.grp });
    }
    const rowOf = (row, c0, n) => Array.from({ length: n }, (_, i) => [c0 + i, row]);

    // ===== スウェーデン軍（下端に展開、face 1=上）=====
    // 本隊（夜明けの攻撃隊）。歩兵は行軍縦隊で接近する（エンジン側の初期隊形）。
    battalion("sweden", "guard", "リヴガルド近衛", "近衛", rowOf(29, 9, 6), "MMPPMM",
      { str: 6, quality: 2, cmd: [11, 30] });
    battalion("sweden", "dal", "ダーラナ連隊", "ダーラナ", rowOf(29, 3, 6), "MMPPMM",
      { str: 5, cmd: [5, 30] });
    battalion("sweden", "uppland", "ウップランド連隊", "ウップランド", rowOf(29, 15, 6), "MMPPMM",
      { str: 5, cmd: [17, 30] });
    battalion("sweden", "narke", "ネルケ＝ヴェルムランド連隊", "ネルケ", rowOf(31, 5, 6), "MMPPMM",
      { str: 5, cmd: [7, 32] });
    battalion("sweden", "skaraborg", "スカラボリ連隊", "スカラボリ", rowOf(31, 12, 6), "MMPPMM",
      { str: 5, cmd: [14, 32] });
    battalion("sweden", "vasterbotten", "ヴェステルボッテン連隊", "ヴェステルボッテン", rowOf(27, 9, 6), "MMPPMM",
      { str: 5, cmd: [11, 28] });
    // ロース隊: 堡塁線を抜けて分離した先行歩兵2個大隊。線の向こう側に
    // 展開済み（横隊）で孤立している（detached: 味方主力と合流するまで防御-1）。
    battalion("sweden", "roos-1", "ロース隊第1大隊", "ロース1", rowOf(13, 3, 6), "MMPPMM",
      { str: 5, cmd: [4, 14], detached: true, grp: "roos", startLine: true });
    battalion("sweden", "roos-2", "ロース隊第2大隊", "ロース2", rowOf(12, 5, 6), "MMPPMM",
      { str: 5, cmd: [10, 13], detached: true, grp: "roos", startLine: true });
    // カール12世は6月17日に足を負傷し、輿に乗って指揮する（litter:
    // 移動が遅く、指揮範囲は将軍並みに低下する）。実質の総指揮は
    // レーンスケルド、歩兵の指揮はレーヴェンハウプト。
    add("sweden", "gen", "カール12世", 11, 31, { hq: true, litter: true });
    add("sweden", "gen", "レーンスケルド元帥", 13, 30, {});
    add("sweden", "gen", "レーヴェンハウプト将軍", 8, 30, {});
    // 騎兵: 両翼と中央後方の竜騎兵
    [[2, 27], [4, 27], [6, 27], [3, 28], [5, 28], [7, 28]].forEach(([c, r], i) =>
      add("sweden", "cav", `東翼騎兵第${i + 1}戦隊`, c, r, { bn: "cav-e" }));
    add("sweden", "gen", "クロイツ将軍", 2, 29, { bn: "cav-e" });
    [[16, 27], [18, 27], [20, 27], [17, 28], [19, 28], [21, 28]].forEach(([c, r], i) =>
      add("sweden", "cav", `西翼騎兵第${i + 1}戦隊`, c, r, { bn: "cav-w" }));
    add("sweden", "cmd", "西翼騎兵指揮官", 21, 29, { bn: "cav-w" });
    [[9, 26], [13, 26]].forEach(([c, r], i) =>
      add("sweden", "cav", `竜騎兵第${i + 1}戦隊`, c, r, { bn: "cav-c" }));
    // 砲兵: 前線に持ち出せたのは4門のみ
    add("sweden", "art", "野砲隊（4門）", 11, 25, { str: 2 });

    // ===== ロシア軍（本陣と堡塁線に拠る、face 4=下）=====
    // 堡塁守備隊: 横列の堡塁6基（すべて完成）と、縦列の堡塁4基
    // （本陣に近い2基が完成、遠い2基は未完成）。Wolke／Konstam の
    // 一致する記述（6＋4＝10基）に合わせた（0.35。DESIGN-NOTES §11）。
    // 縦列の間隔は、盤面の圧縮に合わせて2ヘックスに詰めてある。
    // 各堡塁に銃兵1中隊、中央の2基には後方にもう1中隊ずつ置く。
    [[4, 16], [7, 16], [10, 16], [13, 16], [16, 16], [19, 16], [11, 18], [11, 20], [11, 22], [11, 24], [7, 15], [13, 15]]
      .forEach(([c, r], i) =>
        add("russia", "mus", `堡塁守備第${i + 1}中隊`, c, r,
          { bn: "redoubt", bnName: "堡塁守備隊", guard: true }));
    add("russia", "cmd", "堡塁守備隊指揮官", 12, 15, { bn: "redoubt", bnName: "堡塁守備隊" });
    add("russia", "art", "堡塁砲兵隊", 9, 15, { str: 3 });
    add("russia", "art", "堡塁砲兵隊", 14, 15, { str: 3 });
    // 本陣の南壁（攻め手側の壁）を守る2個大隊
    battalion("russia", "wall-1", "本陣守備第1大隊", "本陣守備1", [[5, 7], [6, 7], [7, 7], [8, 7], [10, 7], [11, 7]], "MMMMMM",
      { guard: true, cmd: [6, 5] });
    battalion("russia", "wall-2", "本陣守備第2大隊", "本陣守備2", [[12, 7], [13, 7], [15, 7], [16, 7], [17, 7], [18, 7]], "MMMMMM",
      { guard: true, cmd: [17, 5] });
    // 近衛2個連隊（精鋭の予備）
    battalion("russia", "preob", "プレオブラジェンスキー近衛連隊", "プレオブラジェン", rowOf(5, 8, 4), "MMPM",
      { str: 5, quality: 2, cmd: [7, 5] });
    battalion("russia", "semyon", "セミョーノフスキー近衛連隊", "セミョーノフ", rowOf(5, 13, 4), "MMPM",
      { str: 5, quality: 2, cmd: [12, 5] });
    // 本陣の予備歩兵3個大隊
    battalion("russia", "res-1", "インゲルマンランド連隊", "インゲルマン", rowOf(4, 5, 6), "MMMMMM",
      { cmd: [7, 3] });
    battalion("russia", "res-2", "アストラハン連隊", "アストラハン", rowOf(4, 12, 6), "MMMPMM",
      { cmd: [14, 3] });
    battalion("russia", "res-3", "ノヴゴロド連隊", "ノヴゴロド", rowOf(6, 6, 6), "MMMMMM",
      { cmd: [5, 5] });
    // 本陣砲兵: 南壁の内側に集中配置（戦場で最も強力な砲列）
    [[12, 6], [14, 6], [16, 6], [18, 6]].forEach(([c, r]) =>
      add("russia", "art", "本陣砲兵隊", c, r, { str: 4 }));
    add("russia", "gen", "ピョートル1世", 11, 3, { hq: true });
    add("russia", "gen", "レプニン将軍", 11, 4, {});
    // 騎兵: メンシコフ翼（東=画面左。孤立したロース隊を狙う）と
    // バウル翼（西=画面右）、本陣脇のコサック
    [[2, 9], [4, 9], [1, 10], [3, 10], [5, 10]].forEach(([c, r], i) =>
      add("russia", "cav", `メンシコフ翼竜騎兵第${i + 1}戦隊`, c, r, { bn: "drag-e" }));
    add("russia", "gen", "メンシコフ公", 3, 9, { bn: "drag-e" });
    [[17, 10], [19, 10], [21, 10], [18, 11], [20, 11]].forEach(([c, r], i) =>
      add("russia", "cav", `バウル翼竜騎兵第${i + 1}戦隊`, c, r, { bn: "drag-w" }));
    add("russia", "cmd", "バウル翼騎兵指揮官", 19, 11, { bn: "drag-w" });
    [[1, 6], [2, 7]].forEach(([c, r], i) =>
      add("russia", "cav", `コサック第${i + 1}戦隊`, c, r, { bn: "cossack", str: 3, quality: 0 }));
    return U;
  })(),
};

// 地形定義: cost は移動コスト（MP制、平地=2を基準に2倍スケール）, def は防御側の戦力ボーナス
const TERRAIN = {
  ".": { name: "平地（草原）", cost: 2, def: 0, color: "#d9cf9d" },
  "r": { name: "街道", cost: 2, def: 0, color: "#e9e1c6" },
  "h": { name: "丘陵", cost: 3, def: 1, color: "#b3a888" },
  "w": { name: "林", cost: 3, def: 1, color: "#66805f" },
  "t": { name: "野戦築城（本陣）", cost: 4, def: 2, color: "#a8905f" },
  "B": { name: "堡塁", cost: 4, def: 3, color: "#9a7440" },
  "b": { name: "堡塁（未完成）", cost: 3, def: 1, color: "#b08d55" }
};
