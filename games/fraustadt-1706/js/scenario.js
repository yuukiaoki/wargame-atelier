// フラウシュタット 1706 シナリオデータ
// 地形文字: . 平地（雪原） / r 街道 / V 村落 / w 林 / o 障害物（逆茂木・シュバリエ＝ド＝フリーズ）
// 座標は (col, row)、row 0 が北。様式化したマップであり、実地形の正確な再現ではない。
// 連合軍の陣地線は col 11、その前面（西）の col 10 に障害物線を置く。
// 東端の街道ヘックス (15,5) と (15,6) がフラウシュタットへの退路ヘックス。
const SCENARIO = {
  id: "fraustadt-1706",
  title: "フラウシュタット 1706",
  maxTurns: 8,
  cols: 16,
  rows: 12,
  map: [
    "................",
    "........w...VV..",
    "..........oV....",
    "..........o.....",
    ".....w....o.....",
    "rrr.......o..rrr",
    "..r.......o...rr",
    "..........o.....",
    "..........o..w..",
    "..........oV....",
    "............VV..",
    "................"
  ],
  // 退路ヘックス（フラウシュタットへの街道の出口）
  retreatHexes: [[15, 5], [15, 6]],
  // 地名ラベル {col,row,text}
  labels: [
    { col: 12, row: 1, text: "ゲイエルスドルフ" },
    { col: 12, row: 10, text: "レールスドルフ" },
    { col: 15, row: 5, text: "フラウシュタット" }
  ],
  // side: "swe"（スウェーデン軍） | "all"（ザクセン＝ロシア連合軍）
  // hq: 本隊ユニット（壊滅で即時決着）
  // cav: 騎兵（障害物ヘックスに入れない）
  // shock: スウェーデン歩兵の突撃（攻撃時 戦力+1）
  // stubborn: ロシア歩兵（退却せず、退却結果は追加損害に置換。隣接するロシア歩兵と密集体形で防御+1）
  // fragile: ザクセン騎兵（損害を受けるたび追加で+1の損害）
  // rus: ロシア歩兵（密集体形判定用）
  // range: 射程（砲兵は2。距離2の射撃では攻撃側は損害を受けない）
  units: [
    // スウェーデン軍（西から進攻。両翼騎兵・中央歩兵）
    { id: "cav-n1", side: "swe", name: "右翼騎兵 第1隊", short: "右騎1", str: 5, mp: 12, col: 3, row: 1, cav: true },
    { id: "cav-n2", side: "swe", name: "右翼騎兵 第2隊", short: "右騎2", str: 4, mp: 12, col: 3, row: 2, cav: true },
    { id: "drag-n", side: "swe", name: "右翼竜騎兵隊", short: "右竜", str: 4, mp: 11, col: 2, row: 3, cav: true },
    { id: "cav-s1", side: "swe", name: "左翼騎兵 第1隊", short: "左騎1", str: 5, mp: 12, col: 3, row: 10, cav: true },
    { id: "cav-s2", side: "swe", name: "左翼騎兵 第2隊", short: "左騎2", str: 4, mp: 12, col: 3, row: 9, cav: true },
    { id: "drag-s", side: "swe", name: "左翼竜騎兵隊", short: "左竜", str: 4, mp: 11, col: 2, row: 8, cav: true },
    { id: "inf-1", side: "swe", name: "中央歩兵 第1大隊", short: "歩兵1", str: 5, mp: 6, col: 4, row: 4, shock: true },
    { id: "inf-2", side: "swe", name: "中央歩兵 第2大隊", short: "歩兵2", str: 5, mp: 6, col: 4, row: 5, shock: true },
    { id: "inf-3", side: "swe", name: "中央歩兵 第3大隊", short: "歩兵3", str: 4, mp: 6, col: 4, row: 6, shock: true },
    { id: "inf-4", side: "swe", name: "中央歩兵 第4大隊", short: "歩兵4", str: 4, mp: 6, col: 4, row: 7, shock: true },
    { id: "cav-r", side: "swe", name: "予備騎兵隊", short: "予備騎", str: 4, mp: 12, col: 2, row: 6, cav: true },
    { id: "rehnskold", side: "swe", name: "レーンスケルド 本隊", short: "レンスケ", str: 5, mp: 12, col: 2, row: 5, cav: true, hq: true },
    // ザクセン＝ロシア連合軍（陣地線に布陣。北半はロシア歩兵、南半はザクセン歩兵）
    { id: "cav-an1", side: "all", name: "ザクセン騎兵 北翼第1隊", short: "北騎1", str: 4, mp: 12, col: 13, row: 0, cav: true, fragile: true },
    { id: "cav-an2", side: "all", name: "ザクセン騎兵 北翼第2隊", short: "北騎2", str: 4, mp: 12, col: 14, row: 0, cav: true, fragile: true },
    { id: "cav-as1", side: "all", name: "ザクセン騎兵 南翼第1隊", short: "南騎1", str: 4, mp: 12, col: 13, row: 11, cav: true, fragile: true },
    { id: "cav-as2", side: "all", name: "ザクセン騎兵 南翼第2隊", short: "南騎2", str: 4, mp: 12, col: 14, row: 11, cav: true, fragile: true },
    { id: "art", side: "all", name: "連合軍砲兵隊", short: "砲兵", str: 3, mp: 4, col: 12, row: 5, range: 2 },
    { id: "rus-1", side: "all", name: "ロシア歩兵 第1大隊", short: "露兵1", str: 6, mp: 5, col: 11, row: 2, stubborn: true, rus: true },
    { id: "rus-2", side: "all", name: "ロシア歩兵 第2大隊", short: "露兵2", str: 6, mp: 5, col: 11, row: 3, stubborn: true, rus: true },
    { id: "rus-3", side: "all", name: "ロシア歩兵 第3大隊", short: "露兵3", str: 5, mp: 5, col: 11, row: 4, stubborn: true, rus: true },
    { id: "sax-1", side: "all", name: "ザクセン歩兵 第1大隊", short: "ザ兵1", str: 5, mp: 6, col: 11, row: 5 },
    { id: "sax-2", side: "all", name: "ザクセン歩兵 第2大隊", short: "ザ兵2", str: 5, mp: 6, col: 11, row: 6 },
    { id: "sax-3", side: "all", name: "ザクセン歩兵 第3大隊", short: "ザ兵3", str: 4, mp: 6, col: 11, row: 7 },
    { id: "sax-4", side: "all", name: "ザクセン歩兵 第4大隊", short: "ザ兵4", str: 4, mp: 6, col: 11, row: 8 },
    { id: "sax-5", side: "all", name: "ザクセン歩兵 第5大隊", short: "ザ兵5", str: 4, mp: 6, col: 11, row: 9 },
    { id: "sax-r", side: "all", name: "ザクセン予備歩兵隊", short: "ザ予備", str: 4, mp: 6, col: 12, row: 7 },
    { id: "schulenburg", side: "all", name: "シューレンブルク 本隊", short: "シュレン", str: 5, mp: 6, col: 13, row: 6, hq: true }
  ]
};

// 地形定義: cost は移動コスト（MP制、平地=2を基準に2倍スケール）, def は防御側の戦力ボーナス
// noCav: 騎兵ユニットは進入不可
const TERRAIN = {
  ".": { name: "平地（雪原）", cost: 2, def: 0, color: "#ddd9c6" },
  "r": { name: "街道", cost: 1, def: 0, color: "#e9dcb2" },
  "V": { name: "村落", cost: 2, def: 1, color: "#c9b489" },
  "w": { name: "林", cost: 3, def: 1, color: "#5f7f52" },
  "o": { name: "障害物", cost: 4, def: 1, color: "#b3a284", noCav: true }
};
