// ポルタヴァ 1709 シナリオデータ
// 地形文字: . 平地 / w 林 / m 湿地 / R 川（通行不可） / B 堡塁 / E 野戦築城 / T 町
// 座標は (col, row)、row 0 が北。様式化したマップであり、実地形の正確な再現ではない。
// 北（上）からスウェーデン軍が接近し、南東のロシア軍陣地・ポルタヴァの町へ迫る。
// ヴォルスクラ川は東端を南流する。
const SCENARIO = {
  id: "poltava-1709",
  title: "ポルタヴァ 1709",
  maxTurns: 10,
  cols: 16,
  rows: 12,
  map: [
    "ww.............R",
    "www...........mR",
    ".ww............R",
    "...............R",
    "..B.B.B.B.B.B..R",
    "........B.B....R",
    "........B......R",
    "..w.....B......R",
    ".ww......EEEE.mR",
    "ww.......EEEE.TR",
    ".w.........EETTR",
    "...............R"
  ],
  // 地名ラベル {col,row,text}
  labels: [
    { col: 8, row: 0, text: "プシカリフカ" },
    { col: 1, row: 1, text: "ブディシチの森" },
    { col: 14, row: 2, text: "ヴォルスクラ川" },
    { col: 7, row: 4, text: "堡塁線" },
    { col: 10, row: 10, text: "ロシア軍陣地" },
    { col: 13, row: 10, text: "ポルタヴァ" },
    { col: 1, row: 10, text: "ヤコフツィの森" }
  ],
  // side: "sweden" | "russia"
  // kind: "inf" 歩兵 | "cav" 騎兵 | "art" 砲兵 | "hq" 本隊
  // hq: 本隊ユニット（壊滅で即時決着）。guard: AI は移動しない（攻撃・砲撃のみ）
  units: [
    // ===== スウェーデン軍（北から接近） =====
    { id: "karl", side: "sweden", kind: "hq", name: "カール12世 本隊", short: "カール", str: 6, mp: 4, col: 7, row: 1, hq: true },
    { id: "livgardet", side: "sweden", kind: "inf", name: "近衛歩兵連隊", short: "近衛歩", str: 6, mp: 6, col: 6, row: 2 },
    { id: "dalreg", side: "sweden", kind: "inf", name: "ダールカール連隊", short: "ダール", str: 5, mp: 6, col: 7, row: 2 },
    { id: "lewenhaupt", side: "sweden", kind: "inf", name: "レーヴェンハウプト歩兵隊", short: "レーヴェン", str: 5, mp: 6, col: 8, row: 2 },
    { id: "sparre", side: "sweden", kind: "inf", name: "スパッレ歩兵隊", short: "スパッレ", str: 4, mp: 6, col: 9, row: 2 },
    { id: "stackelberg", side: "sweden", kind: "inf", name: "スタッケルベリ歩兵隊", short: "スタッケル", str: 4, mp: 6, col: 5, row: 2 },
    { id: "upplands", side: "sweden", kind: "inf", name: "ウップランド連隊", short: "ウップ", str: 4, mp: 6, col: 6, row: 3 },
    { id: "skaraborg", side: "sweden", kind: "inf", name: "スカラボリ連隊", short: "スカラボリ", str: 4, mp: 6, col: 8, row: 3 },
    // ロース隊：堡塁線を抜けた先行歩兵。主力から分離し、露軍騎兵に狙われる位置にいる
    { id: "roos", side: "sweden", kind: "inf", name: "ロース歩兵隊", short: "ロース", str: 5, mp: 6, col: 11, row: 6 },
    { id: "creutz", side: "sweden", kind: "cav", name: "クロイツ騎兵隊", short: "クロイツ", str: 5, mp: 10, col: 4, row: 1 },
    { id: "livreg", side: "sweden", kind: "cav", name: "近衛騎兵連隊", short: "近衛騎", str: 5, mp: 10, col: 10, row: 1 },
    { id: "sodra", side: "sweden", kind: "cav", name: "南スコーネ騎兵連隊", short: "南スコーネ", str: 4, mp: 10, col: 3, row: 2 },
    { id: "dragoner", side: "sweden", kind: "cav", name: "竜騎兵隊", short: "竜騎兵", str: 4, mp: 10, col: 11, row: 2 },
    // 前線に持ち出せた砲は4門のみ
    { id: "swe-art", side: "sweden", kind: "art", name: "野砲隊（4門）", short: "野砲", str: 2, mp: 4, col: 7, row: 0 },
    // ===== ロシア軍（堡塁線と築城陣地に拠る） =====
    { id: "peter", side: "russia", kind: "hq", name: "ピョートル1世 本隊", short: "ピョートル", str: 6, mp: 6, col: 11, row: 9, hq: true },
    { id: "preobrazh", side: "russia", kind: "inf", name: "プレオブラジェンスク近衛連隊", short: "プレオブラ", str: 6, mp: 6, col: 10, row: 8 },
    { id: "semenov", side: "russia", kind: "inf", name: "セミョーノフスキー近衛連隊", short: "セミョーノフ", str: 5, mp: 6, col: 12, row: 8 },
    { id: "repnin", side: "russia", kind: "inf", name: "レプニン歩兵隊", short: "レプニン", str: 5, mp: 6, col: 11, row: 8 },
    { id: "sheremetev", side: "russia", kind: "inf", name: "シェレメーテフ歩兵隊", short: "シェレメ", str: 5, mp: 6, col: 9, row: 9 },
    { id: "rus-inf-1", side: "russia", kind: "inf", name: "歩兵隊（左翼）", short: "歩兵・左", str: 4, mp: 6, col: 9, row: 8 },
    { id: "rus-inf-2", side: "russia", kind: "inf", name: "歩兵隊（右翼）", short: "歩兵・右", str: 4, mp: 6, col: 12, row: 9 },
    { id: "rus-inf-3", side: "russia", kind: "inf", name: "歩兵隊（予備）", short: "歩兵・予", str: 4, mp: 6, col: 11, row: 10 },
    { id: "camp-art", side: "russia", kind: "art", name: "陣地砲群", short: "陣地砲", str: 3, mp: 4, col: 10, row: 9 },
    // 堡塁線の守備隊
    { id: "red-guard-1", side: "russia", kind: "inf", name: "堡塁守備隊（西）", short: "堡塁", str: 3, mp: 6, col: 6, row: 4, guard: true },
    { id: "red-art", side: "russia", kind: "art", name: "堡塁砲隊", short: "堡塁砲", str: 3, mp: 4, col: 8, row: 5, guard: true },
    { id: "red-guard-2", side: "russia", kind: "inf", name: "堡塁守備隊（南）", short: "堡塁", str: 3, mp: 6, col: 8, row: 7, guard: true },
    // 騎兵（メンシコフらは堡塁線の後方〜東翼でスウェーデン軍の分離部隊を狙う）
    { id: "menshikov", side: "russia", kind: "cav", name: "メンシコフ騎兵隊", short: "メンシコフ", str: 5, mp: 10, col: 13, row: 6 },
    { id: "baur", side: "russia", kind: "cav", name: "バウル竜騎兵隊", short: "バウル", str: 4, mp: 10, col: 13, row: 5 },
    { id: "ronne", side: "russia", kind: "cav", name: "レンネ騎兵隊", short: "レンネ", str: 4, mp: 10, col: 5, row: 6 },
    { id: "rus-drag", side: "russia", kind: "cav", name: "竜騎兵隊", short: "竜騎兵", str: 4, mp: 10, col: 12, row: 6 },
    { id: "cossack", side: "russia", kind: "cav", name: "コサック騎馬隊", short: "コサック", str: 3, mp: 12, col: 14, row: 7 },
    // ポルタヴァ守備隊（包囲されていた町の守備兵）
    { id: "garrison", side: "russia", kind: "inf", name: "ポルタヴァ守備隊", short: "守備隊", str: 3, mp: 6, col: 13, row: 10, guard: true }
  ]
};

// 地形定義: cost は移動コスト（MP制、平地=2を基準に2倍スケール）, def は防御側の戦力ボーナス
// 川（R）は cost 99 で事実上通行不可（どのユニットの移動力でも届かない）
const TERRAIN = {
  ".": { name: "平地", cost: 2, def: 0, color: "#d6c68e" },
  "w": { name: "林", cost: 3, def: 1, color: "#6a8f5a" },
  "m": { name: "湿地", cost: 4, def: 0, color: "#93a97e" },
  "R": { name: "ヴォルスクラ川", cost: 99, def: 0, color: "#7ea6c9" },
  "B": { name: "堡塁", cost: 3, def: 2, color: "#a5713f" },
  "E": { name: "野戦築城", cost: 2, def: 2, color: "#c2a878" },
  "T": { name: "町", cost: 2, def: 1, color: "#cbb98d" }
};
