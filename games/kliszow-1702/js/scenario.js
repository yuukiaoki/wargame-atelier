// クリッソウシナリオデータ
// 地形文字: . 平地 / r 街道 / h 高地 / w 森 / m 湿地 / V 村落
// 座標は (col, row)、row 0 が北（スウェーデン軍の後方）。様式化したマップであり、実地形の正確な再現ではない。
// 戦場の骨格: 北から進むスウェーデン軍は、ニダ川支流の湿地の谷（row 4〜5）を越えて、
// 南の高地（row 6〜8）に布陣するザクセン＝ポーランド連合軍を仰攻する。
// 街道（col 7）が土手道として湿地を貫き、西端（row 4）と東端（row 5）にも徒歩の渡渉点がある。
const SCENARIO = {
  id: "kliszow-1702",
  title: "クリッソウ 1702",
  maxTurns: 8,
  cols: 14,
  rows: 11,
  map: [
    "..............",
    ".ww....r...w..",
    ".w.....r......",
    ".......r...w..",
    "..mmmmmrmmmmm.",
    ".mmmmmmrmmmm..",
    "ww.hhhhrhhhhww",
    ".hhhhhhrhhhhh.",
    "..hhhh.rhhhh..",
    "......Vr......",
    ".......r......"
  ],
  // 地名ラベル {col,row,text}
  labels: [
    { col: 3, row: 4, text: "湿地の谷" },
    { col: 10, row: 7, text: "高地" },
    { col: 6, row: 9, text: "クリッソウ村" },
    { col: 7, row: 0, text: "街道（土手道）" }
  ],
  // side: "sweden" | "allied"
  // type: "inf" 歩兵 | "cav" 騎兵 | "arty" 砲兵
  // hq: 本陣ユニット（壊滅で即時決着）
  // guard: 連合軍の守備ユニット（AI指揮時は移動しない。プレイヤー指揮時は自由に動ける）
  // polish: ポーランド騎兵（信頼性判定の対象）
  // enter: 参戦ターン（このターンの連合軍フェイズ開始時に西端から登場）。未指定は初期配置
  // range: 砲兵の射程（ヘックス数）
  units: [
    // ---- スウェーデン軍（北から進入。歩兵約8千・騎兵約4千・砲4門の抽象化） ----
    { id: "karl", side: "sweden", type: "cav", name: "カール12世 本隊", short: "カール12世", str: 6, mp: 10, col: 7, row: 1, hq: true },
    { id: "livgardet", side: "sweden", type: "inf", name: "近衛歩兵連隊", short: "近衛歩兵", str: 5, mp: 6, col: 6, row: 2 },
    { id: "uppland", side: "sweden", type: "inf", name: "ウップランド連隊", short: "ウップランド", str: 5, mp: 6, col: 5, row: 2 },
    { id: "narke", side: "sweden", type: "inf", name: "ネルケ＝ヴェルムランド連隊", short: "ネルケ", str: 4, mp: 6, col: 4, row: 2 },
    { id: "skaraborg", side: "sweden", type: "inf", name: "スカラボリ連隊", short: "スカラボリ", str: 5, mp: 6, col: 9, row: 2 },
    { id: "dalarna", side: "sweden", type: "inf", name: "ダーラ連隊", short: "ダーラ", str: 4, mp: 6, col: 10, row: 2 },
    { id: "livreg", side: "sweden", type: "cav", name: "近衛騎兵連隊", short: "近衛騎兵", str: 5, mp: 10, col: 3, row: 1 },
    { id: "smaland-cav", side: "sweden", type: "cav", name: "スモーランド騎兵連隊", short: "スモーランド", str: 4, mp: 10, col: 2, row: 2 },
    { id: "dragoon", side: "sweden", type: "cav", name: "竜騎兵連隊", short: "竜騎兵", str: 4, mp: 10, col: 10, row: 1 },
    { id: "ostgota-cav", side: "sweden", type: "cav", name: "エステルイェータ騎兵連隊", short: "エステルイェータ", str: 4, mp: 10, col: 12, row: 2 },
    { id: "swed-arty", side: "sweden", type: "arty", name: "スウェーデン砲兵隊（4門）", short: "砲兵（4門）", str: 2, mp: 4, col: 7, row: 2, range: 2 },
    // ---- ザクセン軍（高地に布陣。砲約50門の抽象化として砲兵3隊・射程3） ----
    { id: "augustus", side: "allied", type: "inf", name: "アウグスト2世 本陣", short: "アウグスト2世", str: 5, mp: 6, col: 6, row: 8, hq: true, guard: true },
    { id: "sax-arty-w", side: "allied", type: "arty", name: "ザクセン砲兵隊（西）", short: "砲兵（西）", str: 3, mp: 2, col: 4, row: 6, range: 3, guard: true },
    { id: "sax-guard", side: "allied", type: "inf", name: "ザクセン近衛歩兵連隊", short: "近衛歩兵", str: 5, mp: 6, col: 5, row: 6, guard: true },
    { id: "sax-inf-road", side: "allied", type: "inf", name: "ザクセン歩兵連隊（街道）", short: "歩兵（街道）", str: 4, mp: 6, col: 6, row: 6, guard: true },
    { id: "sax-arty-c", side: "allied", type: "arty", name: "ザクセン砲兵隊（中央）", short: "砲兵（中央）", str: 3, mp: 2, col: 8, row: 6, range: 3, guard: true },
    { id: "sax-inf-e", side: "allied", type: "inf", name: "ザクセン歩兵連隊（東）", short: "歩兵（東）", str: 4, mp: 6, col: 9, row: 6, guard: true },
    { id: "sax-arty-e", side: "allied", type: "arty", name: "ザクセン砲兵隊（東）", short: "砲兵（東）", str: 3, mp: 2, col: 10, row: 6, range: 3, guard: true },
    { id: "sax-inf-w2", side: "allied", type: "inf", name: "ザクセン歩兵連隊（西）", short: "歩兵（西）", str: 4, mp: 6, col: 3, row: 7, guard: true },
    { id: "sax-inf-c2", side: "allied", type: "inf", name: "ザクセン歩兵連隊（中央）", short: "歩兵（中央）", str: 5, mp: 6, col: 5, row: 7, guard: true },
    { id: "sax-inf-e2", side: "allied", type: "inf", name: "ザクセン歩兵連隊（東2）", short: "歩兵（東2）", str: 4, mp: 6, col: 10, row: 7, guard: true },
    { id: "sax-cav-w", side: "allied", type: "cav", name: "ザクセン騎兵連隊（西翼）", short: "騎兵（西翼）", str: 4, mp: 10, col: 2, row: 7 },
    { id: "sax-cav-e", side: "allied", type: "cav", name: "ザクセン騎兵連隊（東翼）", short: "騎兵（東翼）", str: 4, mp: 10, col: 12, row: 7 },
    { id: "sax-cav-res", side: "allied", type: "cav", name: "ザクセン騎兵連隊（予備）", short: "騎兵（予備）", str: 4, mp: 10, col: 8, row: 8 },
    // ---- ポーランド騎兵（ルボミルスキ。第3ターンの連合軍フェイズに西端から遅参する） ----
    { id: "pol-1", side: "allied", type: "cav", name: "ポーランド騎兵（ルボミルスキ）", short: "ポーランド騎兵", str: 4, mp: 10, col: 0, row: 7, polish: true, enter: 3 },
    { id: "pol-2", side: "allied", type: "cav", name: "ポーランド騎兵（第2隊）", short: "ポーランド騎兵", str: 4, mp: 10, col: 0, row: 5, polish: true, enter: 3 },
    { id: "pol-3", side: "allied", type: "cav", name: "ポーランド騎兵（第3隊）", short: "ポーランド騎兵", str: 3, mp: 10, col: 0, row: 4, polish: true, enter: 3 }
  ],
  // ポーランド騎兵の登場候補ヘックス（西端。空いている順に使う）
  polishEntry: [[0, 7], [0, 5], [0, 4], [1, 7], [0, 6], [1, 6]]
};

// 地形定義: cost は移動コスト（MP制、平地=2を基準に2倍スケール）, def は防御側の戦力ボーナス
// 湿地は騎兵の移動コストが 6 になる（game.js の terrainCost で処理）
const TERRAIN = {
  ".": { name: "平地", cost: 2, def: 0, color: "#dcc98f" },
  "r": { name: "街道", cost: 1, def: 0, color: "#e8d9a8" },
  "h": { name: "高地", cost: 3, def: 1, color: "#b08954" },
  "w": { name: "森", cost: 3, def: 1, color: "#6a8f5a" },
  "m": { name: "湿地", cost: 4, def: 0, color: "#7e9c86" },
  "V": { name: "村落", cost: 2, def: 1, color: "#cbb98d" }
};
