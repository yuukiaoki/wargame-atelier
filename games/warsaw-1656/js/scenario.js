// ワルシャワ 1656 シナリオデータ
// 北方戦争（第二次北方戦争）・ワルシャワの戦い、1656年7月28〜30日（グレゴリオ暦。
// 当時のスウェーデン・ブランデンブルク側のユリウス暦では7月18〜20日）。
// 座標は (col, row)、row 0 が北。ヴィスワ川東岸・プラガ周辺を様式化したマップであり、
// 実地形の正確な再現ではない。
// 地形文字: ~ ヴィスワ川（進入不可） / C ワルシャワ（ポーランド軍の脱出先） /
//           b 橋 / P プラガの町 / . 平地 / w 森 / h 丘陵 / m 湿地 / s 砂地 / v 村
const SCENARIO = {
  id: "warsaw-1656",
  title: "ワルシャワ 1656",
  maxTurns: 6,
  cols: 16,
  rows: 12,
  // ターン表示（1ターン＝半日）
  turnLabels: [
    "第1日・前半（7月28日）", "第1日・後半（7月28日）",
    "第2日・前半（7月29日）", "第2日・後半（7月29日）",
    "第3日・前半（7月30日）", "第3日・後半（7月30日）"
  ],
  map: [
    "~.......wwwww...",
    "~......wwwwww...",
    "~.m....wwww.hh..",
    "~.m.....ww..hh..",
    "~.P.........hh..",
    "CbP....v........",
    "~.P.....ss......",
    "~.......ss..ww..",
    "~.m........ww...",
    "~.m.............",
    "~...............",
    "~..............."
  ],
  // 地名ラベル {col,row,text}
  labels: [
    { col: 0, row: 8, text: "ヴィスワ川" },
    { col: 0, row: 5, text: "ワルシャワ" },
    { col: 2, row: 5, text: "プラガ" },
    { col: 7, row: 1, text: "ビャウォウェンカの森" },
    { col: 12, row: 3, text: "丘" },
    { col: 7, row: 5, text: "ブルドナ村" }
  ],
  // 目標ヘックス（終了時VP）
  objectives: {
    bridge: { col: 1, row: 5, vp: 2, name: "橋" },
    praga: { col: 2, row: 5, vp: 2, name: "プラガ" },
    hill: { col: 12, row: 3, vp: 1, name: "丘" }
  },
  // side: "allies"（スウェーデン＝ブランデンブルク連合軍） | "poland"（ポーランド・リトアニア軍）
  // faction: カウンター色分け "sweden" | "brandenburg" | "poland" | "tatar"
  // type: "inf" 歩兵 | "cav" 騎兵 | "hussar" フサリア | "tatar" タタール騎兵 | "art" 砲兵
  // hq: 本陣ユニット（壊滅で即時決着）。guard: AI は移動しない。levy: 貴族徴集騎兵（攻撃-1）。
  // range: 射撃の届く距離（砲兵のみ 2）
  units: [
    // ---- 連合軍（北から進出） ----
    { id: "karl", side: "allies", faction: "sweden", type: "cav", name: "カール10世グスタフ 本隊", short: "カール王", str: 6, mp: 10, col: 6, row: 0, hq: true },
    { id: "adolf", side: "allies", faction: "sweden", type: "cav", name: "アドルフ・ヨハン公隊", short: "アドルフ公", str: 4, mp: 10, col: 7, row: 0 },
    { id: "douglas", side: "allies", faction: "sweden", type: "cav", name: "ダグラス隊", short: "ダグラス", str: 4, mp: 10, col: 5, row: 1 },
    { id: "wrangel", side: "allies", faction: "sweden", type: "cav", name: "ヴランゲル隊", short: "ヴランゲル", str: 5, mp: 10, col: 5, row: 0 },
    { id: "swe-inf-a", side: "allies", faction: "sweden", type: "inf", name: "スウェーデン歩兵旅団（王直属）", short: "王歩兵", str: 5, mp: 6, col: 6, row: 1 },
    { id: "swe-inf-b", side: "allies", faction: "sweden", type: "inf", name: "スウェーデン歩兵旅団", short: "瑞歩兵", str: 5, mp: 6, col: 5, row: 2 },
    { id: "elector", side: "allies", faction: "brandenburg", type: "cav", name: "選帝侯フリードリヒ・ヴィルヘルム隊", short: "選帝侯", str: 5, mp: 10, col: 4, row: 1 },
    { id: "bra-inf-a", side: "allies", faction: "brandenburg", type: "inf", name: "ブランデンブルク歩兵旅団A", short: "勃歩兵A", str: 5, mp: 6, col: 6, row: 2 },
    { id: "bra-inf-b", side: "allies", faction: "brandenburg", type: "inf", name: "ブランデンブルク歩兵旅団B", short: "勃歩兵B", str: 5, mp: 6, col: 6, row: 3 },
    { id: "bra-inf-c", side: "allies", faction: "brandenburg", type: "inf", name: "ブランデンブルク歩兵旅団C", short: "勃歩兵C", str: 4, mp: 6, col: 7, row: 3 },
    { id: "sparr", side: "allies", faction: "brandenburg", type: "art", name: "シュパル砲兵隊", short: "シュパル砲", str: 4, mp: 4, range: 2, col: 6, row: 4 },
    // ---- ポーランド・リトアニア軍（プラガと東の開地に布陣） ----
    { id: "jan", side: "poland", faction: "poland", type: "cav", name: "ヤン2世カジミェシュ 本陣", short: "ヤン王", str: 5, mp: 8, col: 4, row: 5, hq: true },
    { id: "praga-guard", side: "poland", faction: "poland", type: "inf", name: "プラガ守備隊", short: "プラガ守備", str: 4, mp: 6, col: 2, row: 5, guard: true },
    { id: "pol-inf-a", side: "poland", faction: "poland", type: "inf", name: "王国軍歩兵隊（北）", short: "王国歩兵", str: 5, mp: 6, col: 4, row: 4 },
    { id: "pol-inf-b", side: "poland", faction: "poland", type: "inf", name: "王国軍歩兵隊（南）", short: "王国歩兵", str: 5, mp: 6, col: 4, row: 6 },
    { id: "pol-art", side: "poland", faction: "poland", type: "art", name: "ポーランド砲兵隊", short: "波砲兵", str: 3, mp: 4, range: 2, col: 12, row: 3 },
    { id: "hussar-a", side: "poland", faction: "poland", type: "hussar", name: "フサリア（王旗隊）", short: "フサリア", str: 6, mp: 10, col: 8, row: 5 },
    { id: "hussar-b", side: "poland", faction: "poland", type: "hussar", name: "フサリア（北隊）", short: "フサリア", str: 6, mp: 10, col: 9, row: 4 },
    { id: "hussar-c", side: "poland", faction: "poland", type: "hussar", name: "フサリア（南隊）", short: "フサリア", str: 5, mp: 10, col: 9, row: 6 },
    { id: "pancerni", side: "poland", faction: "poland", type: "cav", name: "装甲騎兵隊", short: "装甲騎兵", str: 4, mp: 10, col: 5, row: 5 },
    { id: "lithuanian", side: "poland", faction: "poland", type: "cav", name: "リトアニア騎兵隊", short: "リトアニア騎兵", str: 4, mp: 10, col: 11, row: 5 },
    { id: "levy-a", side: "poland", faction: "poland", type: "cav", name: "貴族徴集騎兵（北）", short: "徴集騎兵", str: 3, mp: 9, col: 14, row: 3, levy: true },
    { id: "levy-b", side: "poland", faction: "poland", type: "cav", name: "貴族徴集騎兵（東）", short: "徴集騎兵", str: 3, mp: 9, col: 13, row: 6, levy: true },
    { id: "levy-c", side: "poland", faction: "poland", type: "cav", name: "貴族徴集騎兵（南）", short: "徴集騎兵", str: 3, mp: 9, col: 14, row: 8, levy: true },
    { id: "tatar-a", side: "poland", faction: "tatar", type: "tatar", name: "タタール騎兵（北）", short: "タタール", str: 3, mp: 12, col: 14, row: 2 },
    { id: "tatar-b", side: "poland", faction: "tatar", type: "tatar", name: "タタール騎兵（中）", short: "タタール", str: 3, mp: 12, col: 14, row: 7 },
    { id: "tatar-c", side: "poland", faction: "tatar", type: "tatar", name: "タタール騎兵（南）", short: "タタール", str: 3, mp: 12, col: 13, row: 10 }
  ]
};

// 地形定義: cost は移動コスト（MP制、平地=2を基準に2倍スケール）, def は防御側の戦力ボーナス
const TERRAIN = {
  "~": { name: "ヴィスワ川", cost: Infinity, def: 0, color: "#7fa8c9" },
  "C": { name: "ワルシャワ", cost: 1, def: 0, color: "#cbb98d" },
  "b": { name: "橋", cost: 1, def: 1, color: "#b08954" },
  "P": { name: "プラガ（町）", cost: 2, def: 1, color: "#cbb98d" },
  ".": { name: "平地", cost: 2, def: 0, color: "#dcc98f" },
  "w": { name: "森", cost: 3, def: 1, color: "#6a8f5a" },
  "h": { name: "丘陵", cost: 3, def: 1, color: "#b08954" },
  "m": { name: "湿地", cost: 4, def: 1, color: "#8a9a6a" },
  "s": { name: "砂地", cost: 3, def: 0, color: "#e3d194" },
  "v": { name: "村", cost: 2, def: 1, color: "#cbb98d" }
};

// 陣営カラー（カウンター描画用）
const FACTIONS = {
  sweden: { name: "スウェーデン軍", top: "#2a63a8", bottom: "#1d4e89", text: "#ffffff" },
  brandenburg: { name: "ブランデンブルク軍", top: "#4a4642", bottom: "#2e2a26", text: "#ffffff" },
  poland: { name: "ポーランド軍", top: "#c0452f", bottom: "#93301f", text: "#ffffff" },
  tatar: { name: "タタール軍", top: "#7a6a35", bottom: "#5d5227", text: "#ffffff" }
};

// 兵科マーク（カウンター表示用）
const TYPE_MARKS = {
  inf: "歩", cav: "騎", hussar: "フ", tatar: "タ", art: "砲"
};
