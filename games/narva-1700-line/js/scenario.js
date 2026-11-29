// ナルヴァ 1700・戦列版 シナリオデータ
// 地形文字: . 平地（雪原） / r 街道 / h 丘陵 / w 林 / t 築城線 / C ナルヴァ要塞（進入不可）
//           ~ ナロヴァ川（進入不可） / B カンペルホルム橋 / I イヴァンゴロド（進入不可）
// 座標は (col, row)、row 0 が北。様式化したマップであり、実地形の正確な再現ではない。
// 西（左）がスウェーデン軍の来攻方向、東（右）がナロヴァ川とナルヴァ要塞。
const SCENARIO = {
  id: "narva-1700-line",
  title: "ナルヴァ 1700・戦列版",
  maxTurns: 8,
  cols: 17,
  rows: 12,
  map: [
    ".....w....t....~.",
    "....w.....t....~.",
    "...w......t....B.",
    "......hh..t....~.",
    ".....hhh..t....~.",
    "..rrrr....trrr.~.",
    "......hh..t...C~I",
    ".....w....t....~.",
    "....w.....t....~.",
    "...w......t....~.",
    "......w...t....~.",
    "..........tt...~."
  ],
  // 地名ラベル {col,row,text}
  labels: [
    { col: 2, row: 0, text: "レーヴァル街道方面" },
    { col: 6, row: 4, text: "ヘルマンスベルク" },
    { col: 10, row: 1, text: "露軍環状築城線" },
    { col: 12, row: 8, text: "露軍野営地" },
    { col: 15, row: 2, text: "カンペルホルム橋" },
    { col: 14, row: 6, text: "ナルヴァ要塞" },
    { col: 16, row: 6, text: "イヴァンゴロド" },
    { col: 15, row: 10, text: "ナロヴァ川" }
  ],
  // side: "sweden" | "russia"
  // type: "inf" 歩兵 | "cav" 騎兵 | "art" 砲兵（射程3の砲撃のみ）
  // guard: 包囲線守備（AIは移動しない）。hq: 本陣ユニット。
  units: [
    // ---- スウェーデン救援軍（西から来攻） ----
    { id: "karl", side: "sweden", type: "inf", name: "カール12世 本隊", short: "カール王", str: 6, mp: 8, col: 3, row: 5, hq: true },
    { id: "vellingk", side: "sweden", type: "inf", name: "ヴェリングク隊", short: "ヴェリングク", str: 5, mp: 8, col: 3, row: 3 },
    { id: "stenbock", side: "sweden", type: "inf", name: "ステンボック隊", short: "ステンボック", str: 5, mp: 8, col: 3, row: 6 },
    { id: "maydell", side: "sweden", type: "inf", name: "マイデル隊", short: "マイデル", str: 4, mp: 8, col: 4, row: 4 },
    { id: "guard-inf", side: "sweden", type: "inf", name: "近衛歩兵大隊", short: "近衛歩兵", str: 4, mp: 8, col: 4, row: 7 },
    { id: "inf-b", side: "sweden", type: "inf", name: "歩兵大隊（南翼）", short: "歩兵大隊", str: 4, mp: 8, col: 3, row: 8 },
    { id: "rehnskold", side: "sweden", type: "cav", name: "レーンスケルド騎兵隊", short: "レーンスケルド", str: 5, mp: 12, col: 2, row: 7 },
    { id: "cav-n", side: "sweden", type: "cav", name: "騎兵隊（北翼）", short: "騎兵（北）", str: 4, mp: 12, col: 2, row: 2 },
    { id: "cav-s", side: "sweden", type: "cav", name: "騎兵隊（南翼）", short: "騎兵（南）", str: 4, mp: 12, col: 2, row: 9 },
    { id: "swe-art", side: "sweden", type: "art", name: "砲兵隊（シェーブラード）", short: "砲兵", str: 3, mp: 4, col: 5, row: 5 },
    // ---- ロシア包囲軍（築城線と野営地） ----
    { id: "croy", side: "russia", type: "inf", name: "ド・クロワ 本陣", short: "ド・クロワ", str: 5, mp: 6, col: 12, row: 5, hq: true, guard: true },
    { id: "line-n", side: "russia", type: "inf", name: "第1線歩兵隊（北翼）", short: "第1線（北）", str: 4, mp: 8, col: 10, row: 2, guard: true },
    { id: "line-n2", side: "russia", type: "inf", name: "第1線歩兵隊（北中）", short: "第1線（北中）", str: 5, mp: 8, col: 10, row: 4, guard: true },
    { id: "line-c", side: "russia", type: "inf", name: "第1線歩兵隊（中央）", short: "第1線（中央）", str: 5, mp: 8, col: 10, row: 6, guard: true },
    { id: "line-s", side: "russia", type: "inf", name: "第1線歩兵隊（南中）", short: "第1線（南中）", str: 5, mp: 8, col: 10, row: 7, guard: true },
    { id: "line-s2", side: "russia", type: "inf", name: "第1線歩兵隊（南翼）", short: "第1線（南翼）", str: 4, mp: 8, col: 10, row: 9, guard: true },
    { id: "golovin", side: "russia", type: "inf", name: "ゴロヴィン隊", short: "ゴロヴィン", str: 5, mp: 8, col: 11, row: 5 },
    { id: "trubetskoy", side: "russia", type: "inf", name: "トルベツコイ隊", short: "トルベツコイ", str: 4, mp: 8, col: 11, row: 3 },
    { id: "weide", side: "russia", type: "inf", name: "ヴァイデ隊", short: "ヴァイデ", str: 4, mp: 8, col: 12, row: 8 },
    { id: "preobrazhensky", side: "russia", type: "inf", name: "プレオブラジェンスキー近衛隊", short: "近衛隊", str: 5, mp: 8, col: 12, row: 6 },
    { id: "sheremetev", side: "russia", type: "cav", name: "シェレメーチェフ騎兵隊", short: "シェレメーチェフ", str: 5, mp: 12, col: 12, row: 1 },
    { id: "dragoon", side: "russia", type: "cav", name: "竜騎兵隊", short: "竜騎兵", str: 4, mp: 12, col: 12, row: 10 },
    { id: "rus-art-field", side: "russia", type: "art", name: "野戦砲兵隊", short: "野戦砲兵", str: 4, mp: 2, col: 11, row: 6, guard: true },
    { id: "rus-art-siege", side: "russia", type: "art", name: "攻城砲兵隊", short: "攻城砲兵", str: 4, mp: 2, col: 13, row: 6, guard: true }
  ]
};

// 地形定義: cost は移動コスト（MP制、平地=2を基準に2倍スケール）, def は防御側の戦力ボーナス
// Infinity の地形には入れない（退却先にもならない）。
const TERRAIN = {
  ".": { name: "平地（雪原）", cost: 2, def: 0, color: "#dde0d2" },
  "r": { name: "街道", cost: 1, def: 0, color: "#e9e1c6" },
  "h": { name: "丘陵", cost: 3, def: 1, color: "#b3a888" },
  "w": { name: "林", cost: 3, def: 1, color: "#66805f" },
  "t": { name: "築城線", cost: 4, def: 2, color: "#a8905f" },
  "C": { name: "ナルヴァ要塞", cost: Infinity, def: 0, color: "#c9b995" },
  "I": { name: "イヴァンゴロド", cost: Infinity, def: 0, color: "#c9b995" },
  "~": { name: "ナロヴァ川", cost: Infinity, def: 0, color: "#7598b5" },
  "B": { name: "カンペルホルム橋", cost: 2, def: 0, color: "#9a7c52" }
};
