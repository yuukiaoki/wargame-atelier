// グルンワルト 1410 シナリオデータ
// 地形文字: . 平地 / r 街道 / h 丘陵 / w 森 / v 村 / L 湖（通行不可）
// 座標は (col, row)、row 0 が北。様式化したマップであり、実地形の正確な再現ではない。
// 北（上）にドイツ騎士団軍、南（下）にポーランド・リトアニア連合軍。
// 東（右）がリトアニア軍の翼で、その後方にルベン湖がある。
const SCENARIO = {
  id: "grunwald-1410",
  title: "グルンワルト 1410",
  maxTurns: 10,
  cols: 16,
  rows: 12,
  map: [
    "................",
    "..w....r...w.v..",
    ".....h.r..h.....",
    "..w....r....w...",
    ".......r........",
    ".w...hhr...w....",
    "....w..r........",
    ".......r..w.....",
    "..w....r.....LLL",
    ".......r.....LLL",
    "..v....r.....LLL",
    ".............LLL"
  ],
  // 地名ラベル {col,row,text}
  labels: [
    { col: 13, row: 1, text: "タンネンベルク" },
    { col: 2, row: 10, text: "グルンワルト" },
    { col: 14, row: 9, text: "ルベン湖" },
    { col: 5, row: 5, text: "中央の高地" }
  ],
  // 勝利点対象の村 {col,row,side: その村を占領すると得点する側}
  villages: [
    { col: 13, row: 1, name: "タンネンベルク", forSide: "allied" },
    { col: 2, row: 10, name: "グルンワルト", forSide: "teuton" }
  ],
  // side: "teuton"（ドイツ騎士団） | "allied"（ポーランド・リトアニア連合軍）
  // hq: 総司令官ユニット（壊滅で即時決着）
  // reserve: 総長予備隊（投入されるまで行動できない）
  // artillery: 砲兵（射程2の射撃のみ。隣接攻撃はできない）
  // lithuanian: リトアニア軍ユニット（退却・再集結ルールの対象）
  // steadfast: 退却に動じない旗隊（スモレンスク旗隊）
  // wing: 翼指揮官（戦死はログに特別記録される）
  units: [
    // ===== ドイツ騎士団軍（北） =====
    // 総長予備隊（後方・未投入）
    { id: "jungingen", side: "teuton", name: "総長ユンギンゲン予備隊", short: "総長", str: 6, mp: 8, col: 8, row: 1, hq: true, reserve: true },
    { id: "garde", side: "teuton", name: "総長近衛旗隊", short: "近衛", str: 6, mp: 8, col: 7, row: 1, reserve: true },
    { id: "marienburg", side: "teuton", name: "マリエンブルク旗隊", short: "マリ城", str: 5, mp: 8, col: 9, row: 1, reserve: true },
    // 前線
    { id: "wallenrode", side: "teuton", name: "大元帥ヴァレンローデ隊", short: "元帥", str: 6, mp: 8, col: 3, row: 2, wing: true },
    { id: "elbing", side: "teuton", name: "エルビング旗隊", short: "エルビ", str: 5, mp: 8, col: 5, row: 2 },
    { id: "artillery", side: "teuton", name: "騎士団砲兵隊（東）", short: "砲兵", str: 2, mp: 4, col: 7, row: 2, artillery: true },
    { id: "artillery-2", side: "teuton", name: "騎士団砲兵隊（西）", short: "砲兵", str: 2, mp: 4, col: 6, row: 2, artillery: true },
    { id: "lichtenstein", side: "teuton", name: "大管区長リヒテンシュタイン隊", short: "管区長", str: 5, mp: 8, col: 10, row: 2, wing: true },
    { id: "inf-west", side: "teuton", name: "騎士団歩兵隊（西）", short: "歩兵", str: 3, mp: 6, col: 4, row: 1 },
    { id: "inf-east", side: "teuton", name: "騎士団歩兵隊（東）", short: "歩兵", str: 3, mp: 6, col: 12, row: 1 },
    { id: "brandenburg", side: "teuton", name: "ブランデンブルク旗隊", short: "ブラ旗", str: 4, mp: 8, col: 1, row: 3 },
    { id: "stgeorge", side: "teuton", name: "聖ゲオルギウス旗隊（客将）", short: "聖ゲオ", str: 5, mp: 8, col: 4, row: 3 },
    { id: "kulm", side: "teuton", name: "クルム旗隊", short: "クルム", str: 5, mp: 8, col: 6, row: 3 },
    { id: "osterode", side: "teuton", name: "オステローデ旗隊", short: "オステ", str: 4, mp: 8, col: 8, row: 3 },
    { id: "danzig", side: "teuton", name: "ダンツィヒ旗隊", short: "ダンツ", str: 5, mp: 8, col: 10, row: 3 },
    { id: "pommern", side: "teuton", name: "ポメレリア旗隊", short: "ポメリ", str: 4, mp: 8, col: 11, row: 3 },
    { id: "sachsen", side: "teuton", name: "ザクセン傭兵旗隊", short: "ザクセ", str: 4, mp: 8, col: 13, row: 3 },
    // ===== ポーランド・リトアニア連合軍（南） =====
    // ポーランド軍（西〜中央）
    { id: "jagiello", side: "allied", name: "ヤギェウォ王本隊", short: "国王", str: 6, mp: 8, col: 5, row: 10, hq: true },
    { id: "krakow", side: "allied", name: "クラクフ大旗隊", short: "クラク", str: 6, mp: 8, col: 5, row: 9 },
    { id: "royal-guard", side: "allied", name: "王室近衛旗隊", short: "近衛", str: 5, mp: 8, col: 4, row: 9 },
    { id: "sandomierz", side: "allied", name: "サンドミェシュ旗隊", short: "サンド", str: 5, mp: 8, col: 3, row: 9 },
    { id: "leczyca", side: "allied", name: "レンチツァ旗隊", short: "レンチ", str: 5, mp: 8, col: 6, row: 9 },
    { id: "wielkopolska", side: "allied", name: "ヴィエルコポルスカ旗隊", short: "ヴィエ", str: 4, mp: 8, col: 2, row: 9 },
    { id: "halicz", side: "allied", name: "ハールィチ旗隊", short: "ハーリ", str: 5, mp: 8, col: 7, row: 9 },
    { id: "bohemia", side: "allied", name: "ボヘミア傭兵旗隊", short: "ボヘミ", str: 4, mp: 8, col: 3, row: 10 },
    { id: "pol-inf", side: "allied", name: "ポーランド歩兵隊", short: "歩兵", str: 3, mp: 6, col: 6, row: 10 },
    // リトアニア軍（東翼）
    { id: "vytautas", side: "allied", name: "ヴィータウタス大公隊", short: "大公", str: 5, mp: 10, col: 11, row: 8, lithuanian: true, wing: true },
    { id: "vilnius", side: "allied", name: "ヴィリニュス旗隊", short: "ヴィリ", str: 5, mp: 10, col: 10, row: 8, lithuanian: true },
    { id: "troki", side: "allied", name: "トロキ旗隊", short: "トロキ", str: 5, mp: 10, col: 12, row: 8, lithuanian: true },
    { id: "samogitia", side: "allied", name: "サモギティア旗隊", short: "サモギ", str: 3, mp: 10, col: 13, row: 7, lithuanian: true },
    { id: "smolensk", side: "allied", name: "スモレンスク旗隊", short: "スモレ", str: 4, mp: 8, col: 11, row: 9, lithuanian: true, steadfast: true },
    { id: "lith-reserve", side: "allied", name: "リトアニア予備旗隊", short: "予備", str: 4, mp: 10, col: 10, row: 9, lithuanian: true },
    { id: "tatar", side: "allied", name: "タタール隊", short: "タタル", str: 2, mp: 12, col: 12, row: 9, lithuanian: true },
    { id: "moldavia", side: "allied", name: "モルダヴィア隊", short: "モルダ", str: 3, mp: 8, col: 8, row: 9 }
  ]
};

// 地形定義: cost は移動コスト（MP制、平地=2を基準に2倍スケール）, def は防御側の戦力ボーナス
// 湖は cost 999 で事実上通行不可（退却先にも選ばれない）。
const TERRAIN = {
  ".": { name: "平地", cost: 2, def: 0, color: "#dcc98f" },
  "r": { name: "街道", cost: 1, def: 0, color: "#e8d9a8" },
  "h": { name: "丘陵", cost: 3, def: 1, color: "#b08954" },
  "w": { name: "森", cost: 3, def: 1, color: "#6a8f5a" },
  "v": { name: "村", cost: 2, def: 1, color: "#cbb98d" },
  "L": { name: "湖", cost: 999, def: 0, color: "#7fa8c9" }
};
