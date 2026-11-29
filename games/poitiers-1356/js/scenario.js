// ポワティエ 1356 シナリオデータ
// 地形文字: . 平地 / r 道路 / h 丘 / w 林 / y ブドウ畑 / g 生垣 / m 湿地
// 座標は (col, row)、row 0 が北（ポワティエ方面）。様式化したマップであり、実地形の正確な再現ではない。
// 英軍は南の丘の上に生垣を前にして布陣し、仏軍は北から波状に攻撃する。
const SCENARIO = {
  id: "poitiers-1356",
  title: "ポワティエ 1356",
  maxTurns: 9,
  cols: 14,
  rows: 11,
  map: [
    "..y...r.....ym",
    ".y....r..y...m",
    "....y.r.....mm",
    ".y....r..y..mm",
    "ggggggrgggggmm",
    ".hhhhhhhhhh.mm",
    ".hhhhhhhhhh.mm",
    "..y.......y.mm",
    ".ww...r.ww....",
    "..ww..r..w....",
    ".w....r...y..."
  ],
  // 地名ラベル {col,row,text}
  labels: [
    { col: 6, row: 6, text: "モーペルテュイ" },
    { col: 2, row: 10, text: "ヌアイエ修道院" },
    { col: 12, row: 5, text: "ピルー川" },
    { col: 1, row: 7, text: "マイユ渓谷" }
  ],
  // side: "eng"（英軍＝アングロ＝ガスコン軍） | "fra"（仏軍）
  // hq: 本陣ユニット（壊滅で即時決着。国王隊の壊滅は「捕獲」を意味する）
  // bow: 長弓の射撃力（射程2の射撃が可能）
  // mounted: 騎乗ユニット（射撃を受けると射撃側に+1）
  // ambush: 奇襲（最初の白兵攻撃に+2）
  // enterTurn: そのターンのはじめに戦場へ到着する（仏軍の波状攻撃）。未指定は第1ターンから配置。
  // wave: 戦列の名称（到着ログとルールブック用）
  units: [
    // 英軍（丘の上、生垣の背後に布陣）
    { id: "prince", side: "eng", name: "黒太子 本隊", short: "黒太子", str: 6, mp: 6, col: 6, row: 5, hq: true },
    { id: "warwick", side: "eng", name: "ウォリック伯隊", short: "ウォリック", str: 5, mp: 6, col: 4, row: 5 },
    { id: "salisbury", side: "eng", name: "ソールズベリー伯隊", short: "ソールズベリー", str: 5, mp: 6, col: 8, row: 5 },
    { id: "chandos", side: "eng", name: "シャンドス隊", short: "シャンドス", str: 4, mp: 6, col: 5, row: 6 },
    { id: "archers-west", side: "eng", name: "長弓兵隊（西翼）", short: "長弓（西）", str: 3, mp: 6, bow: 5, col: 3, row: 4 },
    { id: "archers-east", side: "eng", name: "長弓兵隊（東翼）", short: "長弓（東）", str: 3, mp: 6, bow: 5, col: 9, row: 4 },
    { id: "captal", side: "eng", name: "キャプタル・ド・ビュシュ隊", short: "キャプタル", str: 4, mp: 12, col: 3, row: 9, mounted: true, ambush: true },
    // 仏軍（北から波状に接近）
    { id: "clermont", side: "fra", name: "クレルモン元帥隊", short: "クレルモン", str: 4, mp: 12, col: 5, row: 1, mounted: true, enterTurn: 1, wave: "騎乗突撃隊（元帥隊）" },
    { id: "audrehem", side: "fra", name: "オードルエム元帥隊", short: "オードルエム", str: 4, mp: 12, col: 7, row: 1, mounted: true, enterTurn: 1, wave: "騎乗突撃隊（元帥隊）" },
    { id: "dauphin", side: "fra", name: "ドーファン隊", short: "ドーファン", str: 6, mp: 6, col: 6, row: 2, enterTurn: 2, wave: "第1戦列（ドーファン）" },
    { id: "champagne", side: "fra", name: "シャンパーニュ隊", short: "シャンパーニュ", str: 5, mp: 6, col: 8, row: 2, enterTurn: 2, wave: "第1戦列（ドーファン）" },
    { id: "orleans", side: "fra", name: "オルレアン公隊", short: "オルレアン", str: 5, mp: 6, col: 4, row: 1, enterTurn: 4, wave: "第2戦列（オルレアン公）" },
    { id: "brienne", side: "fra", name: "ブリエンヌ隊", short: "ブリエンヌ", str: 5, mp: 6, col: 8, row: 1, enterTurn: 4, wave: "第2戦列（オルレアン公）" },
    { id: "king", side: "fra", name: "国王ジャン2世 本隊", short: "ジャン2世", str: 7, mp: 6, col: 6, row: 0, hq: true, enterTurn: 6, wave: "第3戦列（国王）" },
    { id: "philip", side: "fra", name: "フィリップ王子隊", short: "フィリップ", str: 4, mp: 6, col: 7, row: 0, enterTurn: 6, wave: "第3戦列（国王）" }
  ]
};

// 地形定義: cost は移動コスト（MP制、平地=2を基準に2倍スケール）, def は防御側の戦力ボーナス
const TERRAIN = {
  ".": { name: "平地", cost: 2, def: 0, color: "#dcc98f" },
  "r": { name: "道路", cost: 1, def: 0, color: "#e8d9a8" },
  "h": { name: "丘", cost: 3, def: 1, color: "#b08954" },
  "w": { name: "林", cost: 3, def: 1, color: "#6a8f5a" },
  "y": { name: "ブドウ畑", cost: 3, def: 1, color: "#9aa05c" },
  "g": { name: "生垣", cost: 4, def: 2, color: "#55703c" },
  "m": { name: "湿地", cost: 4, def: 0, color: "#7d9b8a" }
};
