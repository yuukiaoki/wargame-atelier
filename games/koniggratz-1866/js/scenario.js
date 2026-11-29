// ケーニヒグレーツ 1866 シナリオデータ
// 1866年7月3日、普墺戦争の決戦。座標は (col, row)、row 0 が北。
// 西（左）からプロイセン第1軍とエルベ軍がビストリッツ川を渡って墺軍北軍の
// 陣地に迫り、北東（右上）から皇太子フリードリヒの第2軍が到着する。
// 墺軍の退路は東のエルベ川の橋とケーニヒグレーツ要塞（右下）。
// 様式化したマップであり、実地形の正確な再現ではない。
//
// 地形文字: . 平地 / r 街道 / h 高地 / w 森 / f 村落 /
//           s 川（ビストリッツ川・トロティーナ川） /
//           E エルベ川（進入不可） / B 橋（墺軍の離脱ヘックス） /
//           F ケーニヒグレーツ要塞（墺軍の離脱ヘックス）
const SCENARIO = {
  id: "koniggratz-1866",
  title: "ケーニヒグレーツ 1866",
  maxTurns: 12, // 1ターン＝約1時間（第1ターンが7時台、最終ターンが18時台）
  cols: 22,
  rows: 15,
  map: [
    "......s.......r.......",
    "......s.f....frhs.....",
    ".......s.ww.f...s.....",
    ".....fs.www....f.s....",
    "....wws..ww.h.....s..E",
    "rrrrrrrrrrrrrr......sE",
    "......s..fhhh........E",
    "......sf....r........E",
    "...rrrrr....f........B",
    "......s...f..........E",
    "rrrrfrrr...w.........E",
    ".....s..f............E",
    ".....s..f..........F.E",
    ".....s..rrrrrrrrrrr..E",
    ".................BEEEE"
  ],
  // 地名ラベル {col,row,text}
  labels: [
    { col: 8, row: 1, text: "ベナーテク" },
    { col: 13, row: 1, text: "ホジェノヴェス" },
    { col: 12, row: 2, text: "マスロヴェト" },
    { col: 5, row: 3, text: "サドワ" },
    { col: 9, row: 3, text: "スヴィエプの森" },
    { col: 9, row: 6, text: "リパ" },
    { col: 12, row: 6, text: "フルム" },
    { col: 7, row: 7, text: "ドハリッツ" },
    { col: 12, row: 8, text: "ロスベリッツ" },
    { col: 4, row: 10, text: "ネハニッツ" },
    { col: 8, row: 11, text: "プロブルス" },
    { col: 8, row: 12, text: "プリム" },
    { col: 19, row: 12, text: "ケーニヒグレーツ要塞" },
    { col: 21, row: 6, text: "エルベ川" },
    { col: 5, row: 13, text: "ビストリッツ川" }
  ],
  // 目標ヘックス（終了時判定の得点）
  objectives: [
    { col: 12, row: 6, name: "フルム高地", vp: 4 },
    { col: 10, row: 6, name: "リパ高地", vp: 2 },
    { col: 9, row: 3, name: "スヴィエプの森", vp: 1 }
  ],
  // 墺軍の離脱ヘックス（橋・要塞）。墺軍ユニットがここへ移動すると戦場を離脱する。
  exits: [
    { col: 21, row: 8 },
    { col: 19, row: 12 },
    { col: 17, row: 14 }
  ],
  // side: "prussia" | "austria"
  // type: "inf" 歩兵師団 / "cav" 騎兵 / "art" 砲兵（射程2の砲撃のみ）
  // group: AI の作戦グループ
  // arrive: 第2軍の到着ターン（0 は初期配置）。entry は登場候補ヘックス。
  units: [
    // ===== プロイセン軍 =====
    // 第1軍（フリードリヒ・カール王子）— 中央・北部で墺軍正面を拘束
    { id: "p-div7", side: "prussia", type: "inf", group: "first-n", name: "第7師団（フランゼッキー）", short: "第7師団", str: 6, mp: 6, col: 3, row: 1, arrive: 0 },
    { id: "p-div3", side: "prussia", type: "inf", group: "first-n", name: "第3師団", short: "第3師団", str: 5, mp: 6, col: 2, row: 2, arrive: 0 },
    { id: "p-div8", side: "prussia", type: "inf", group: "first-n", name: "第8師団", short: "第8師団", str: 6, mp: 6, col: 4, row: 3, arrive: 0 },
    { id: "p-div4", side: "prussia", type: "inf", group: "first-c", name: "第4師団", short: "第4師団", str: 5, mp: 6, col: 2, row: 4, arrive: 0 },
    { id: "p-div5", side: "prussia", type: "inf", group: "first-c", name: "第5師団", short: "第5師団", str: 6, mp: 6, col: 2, row: 5, arrive: 0 },
    { id: "p-div6", side: "prussia", type: "inf", group: "first-c", name: "第6師団", short: "第6師団", str: 6, mp: 6, col: 2, row: 6, arrive: 0 },
    { id: "p-art1", side: "prussia", type: "art", group: "first-c", name: "第1軍砲兵", short: "第1軍砲兵", str: 5, mp: 4, col: 1, row: 4, arrive: 0 },
    { id: "p-cav1", side: "prussia", type: "cav", group: "first-c", name: "騎兵軍団", short: "騎兵軍団", str: 5, mp: 10, col: 1, row: 6, arrive: 0 },
    // エルベ軍（ヘルヴァルト）— 南西部でザクセン軍と対峙し、墺軍の退路を狙う
    { id: "p-div14", side: "prussia", type: "inf", group: "elbe", name: "第14師団", short: "第14師団", str: 5, mp: 6, col: 3, row: 9, arrive: 0 },
    { id: "p-div15", side: "prussia", type: "inf", group: "elbe", name: "第15師団", short: "第15師団", str: 5, mp: 6, col: 2, row: 10, arrive: 0 },
    { id: "p-div16", side: "prussia", type: "inf", group: "elbe", name: "第16師団", short: "第16師団", str: 5, mp: 6, col: 3, row: 11, arrive: 0 },
    { id: "p-arte", side: "prussia", type: "art", group: "elbe", name: "エルベ軍砲兵", short: "エルベ軍砲兵", str: 4, mp: 4, col: 1, row: 10, arrive: 0 },
    // 第2軍（皇太子フリードリヒ）— 北東から到着し、墺軍右翼・フルムへ
    { id: "p-div11", side: "prussia", type: "inf", group: "second", name: "第11師団（第6軍団）", short: "第11師団", str: 6, mp: 6, col: -1, row: -1, arrive: 6, entry: [[15, 0], [14, 0], [16, 0]] },
    { id: "p-guard1", side: "prussia", type: "inf", group: "second", name: "近衛第1師団", short: "近衛第1", str: 7, mp: 6, col: -1, row: -1, arrive: 6, entry: [[16, 0], [17, 0], [15, 0]], elite: true },
    { id: "p-guard2", side: "prussia", type: "inf", group: "second", name: "近衛第2師団", short: "近衛第2", str: 6, mp: 6, col: -1, row: -1, arrive: 6, entry: [[17, 0], [18, 0], [16, 0]], elite: true },
    { id: "p-div12", side: "prussia", type: "inf", group: "second", name: "第12師団（第6軍団）", short: "第12師団", str: 5, mp: 6, col: -1, row: -1, arrive: 6, entry: [[18, 0], [19, 0], [17, 0]] },
    { id: "p-div1", side: "prussia", type: "inf", group: "second-s", name: "第1師団（第1軍団）", short: "第1師団", str: 6, mp: 6, col: -1, row: -1, arrive: 7, entry: [[14, 0], [15, 0], [13, 0]] },
    { id: "p-div2", side: "prussia", type: "inf", group: "second-s", name: "第2師団（第1軍団）", short: "第2師団", str: 5, mp: 6, col: -1, row: -1, arrive: 7, entry: [[19, 0], [18, 0], [20, 0]] },
    { id: "p-art2", side: "prussia", type: "art", group: "second", name: "第2軍砲兵", short: "第2軍砲兵", str: 5, mp: 4, col: -1, row: -1, arrive: 7, entry: [[17, 0], [16, 0], [18, 0]] },
    { id: "p-div9", side: "prussia", type: "inf", group: "second-s", name: "第9師団（第5軍団）", short: "第9師団", str: 5, mp: 6, col: -1, row: -1, arrive: 8, entry: [[20, 0], [19, 0], [21, 0]] },
    { id: "p-div10", side: "prussia", type: "inf", group: "second-s", name: "第10師団（第5軍団）", short: "第10師団", str: 5, mp: 6, col: -1, row: -1, arrive: 8, entry: [[21, 0], [20, 0], [19, 0]] },

    // ===== オーストリア軍（北軍、ベネデク）=====
    // 右翼（北）— 第2軍の来攻に備える
    { id: "a-c2a", side: "austria", type: "inf", group: "north", name: "第2軍団・第1師団群", short: "2軍団①", str: 5, mp: 6, col: 15, row: 2, arrive: 0 },
    { id: "a-c4b", side: "austria", type: "inf", group: "north", name: "第4軍団・第2師団群", short: "4軍団②", str: 5, mp: 6, col: 14, row: 2, arrive: 0 },
    { id: "a-c4a", side: "austria", type: "inf", group: "north", name: "第4軍団・第1師団群", short: "4軍団①", str: 6, mp: 6, col: 13, row: 3, arrive: 0 },
    { id: "a-c2b", side: "austria", type: "inf", group: "north", name: "第2軍団・第2師団群", short: "2軍団②", str: 5, mp: 6, col: 16, row: 4, arrive: 0 },
    // 中央 — スヴィエプの森とリパ・フルムの高地
    { id: "a-c10a", side: "austria", type: "inf", group: "center", name: "第10軍団・第1師団群（ガブレンツ）", short: "10軍団①", str: 6, mp: 6, col: 9, row: 3, arrive: 0 },
    { id: "a-c10b", side: "austria", type: "inf", group: "center", name: "第10軍団・第2師団群", short: "10軍団②", str: 5, mp: 6, col: 10, row: 4, arrive: 0 },
    { id: "a-c8", side: "austria", type: "inf", group: "center", name: "第8軍団・師団群", short: "8軍団", str: 7, mp: 6, col: 11, row: 5, arrive: 0 },
    { id: "a-c1art", side: "austria", type: "art", group: "center", name: "第1軍団砲兵（リパ）", short: "1軍団砲兵", str: 5, mp: 4, col: 10, row: 6, arrive: 0 },
    { id: "a-artres", side: "austria", type: "art", group: "center", name: "軍砲兵予備（リパ）", short: "軍砲兵予備", str: 6, mp: 4, col: 11, row: 6, arrive: 0 },
    { id: "a-c3a", side: "austria", type: "inf", group: "center", name: "第3軍団・第1師団群（フルム）", short: "3軍団①", str: 6, mp: 6, col: 12, row: 6, arrive: 0 },
    { id: "a-c3art", side: "austria", type: "art", group: "center", name: "第3軍団砲兵（フルム）", short: "3軍団砲兵", str: 5, mp: 4, col: 13, row: 5, arrive: 0 },
    { id: "a-c1a", side: "austria", type: "inf", group: "center", name: "第1軍団・第1師団群（クラム＝ガラス）", short: "1軍団①", str: 6, mp: 6, col: 9, row: 7, arrive: 0 },
    { id: "a-c3b", side: "austria", type: "inf", group: "center", name: "第3軍団・第2師団群", short: "3軍団②", str: 5, mp: 6, col: 12, row: 7, arrive: 0 },
    { id: "a-c1b", side: "austria", type: "inf", group: "center", name: "第1軍団・第2師団群", short: "1軍団②", str: 5, mp: 6, col: 9, row: 8, arrive: 0 },
    // 予備（フルム後方）— 反撃と退却掩護
    { id: "a-c6a", side: "austria", type: "inf", group: "reserve", name: "第6軍団・第1師団群（ラミング）", short: "6軍団①", str: 6, mp: 6, col: 15, row: 7, arrive: 0 },
    { id: "a-c6b", side: "austria", type: "inf", group: "reserve", name: "第6軍団・第2師団群", short: "6軍団②", str: 5, mp: 6, col: 15, row: 9, arrive: 0 },
    { id: "a-cavr", side: "austria", type: "cav", group: "reserve", name: "予備騎兵師団", short: "予備騎兵", str: 5, mp: 10, col: 14, row: 10, arrive: 0 },
    // 左翼（南）— ザクセン軍団がプロブルス・プリムを守る
    { id: "a-sax1", side: "austria", type: "inf", group: "saxon", name: "ザクセン軍団・第1師団", short: "ザクセン①", str: 6, mp: 6, col: 9, row: 11, arrive: 0 },
    { id: "a-saxart", side: "austria", type: "art", group: "saxon", name: "ザクセン軍団砲兵", short: "ザクセン砲兵", str: 4, mp: 4, col: 11, row: 11, arrive: 0 },
    { id: "a-sax2", side: "austria", type: "inf", group: "saxon", name: "ザクセン軍団・第2師団", short: "ザクセン②", str: 5, mp: 6, col: 10, row: 12, arrive: 0 }
  ]
};

// 地形定義: cost は移動コスト（MP制、平地=2を基準に2倍スケール）, def は防御側の戦力ボーナス
const TERRAIN = {
  ".": { name: "平地", cost: 2, def: 0, color: "#dcc98f" },
  "r": { name: "街道", cost: 1, def: 0, color: "#e8d9a8" },
  "h": { name: "高地", cost: 3, def: 1, color: "#b08954" },
  "w": { name: "森", cost: 3, def: 1, color: "#6a8f5a" },
  "f": { name: "村落", cost: 2, def: 1, color: "#cbb98d" },
  "s": { name: "川", cost: 4, def: 0, color: "#9db8c4" },
  "B": { name: "橋（エルベ川）", cost: 2, def: 0, color: "#b59a6a" },
  "F": { name: "要塞", cost: 2, def: 2, color: "#cbb98d" },
  "E": { name: "エルベ川", cost: Infinity, def: 0, color: "#6f97b8" }
};
