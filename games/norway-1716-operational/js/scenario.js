// ノルウェー攻略戦 1716・作戦級 — シナリオ定義
// 1716年、カール12世のノルウェー侵攻。クリスチャニア（現オスロ）を落とし
// ながら城塞アーケシュフースを落とせず、デュネキーレンで輸送船団を失った
// スウェーデンは撤退を余儀なくされた。本作は「会戦のゲーム」ではなく
// 「補給と攻城と時間のゲーム」としてこの戦役を描く作戦級の第1作。
// 設計の正本は docs/norway-1716-operational-design.md と、ワークスペースの
// 詳細設計ドラフト（norway-operational-design.md）。史実数値が未確定の
// ものは叩き台の値を採用し、DESIGN-NOTES.md に「要確認」として明記する。
"use strict";

// 地形：cost は陸上ユニットの移動コスト（道路=1が基準）。
// defMul は防御側の戦力倍率。sea は海上ユニット専用。
// port: 港として船団が入港・荷揚げできる陸ヘックス。
// anchorage: 停泊地（海ヘックスのまま荷揚げできる）。
const TERRAIN = {
  ".": { name: "平地", cost: 2, defMul: 1.0, color: "#cfd2b4" },
  "r": { name: "街道", cost: 1, defMul: 1.0, color: "#e3d9b8" },
  "w": { name: "森林", cost: 3, defMul: 1.3, color: "#7d8f69" },
  "M": { name: "山岳", cost: 5, defMul: 1.4, color: "#a49a86" },
  "s": { name: "海", cost: 1, defMul: 1.0, color: "#7fa3bd", sea: true },
  "D": { name: "停泊地（デュネキーレン）", cost: 1, defMul: 1.0, color: "#6f97b3", sea: true, anchorage: true },
  "C": { name: "都市（クリスチャニア）", cost: 1, defMul: 1.3, color: "#d8b98a" },
  "F": { name: "要塞（アーケシュフース）", cost: 1, defMul: 1.0, color: "#b09a7a" },
  "P": { name: "港町", cost: 1, defMul: 1.2, color: "#d3c096", port: true },
  "T": { name: "町", cost: 1, defMul: 1.2, color: "#ddd0a4" },
  "B": { name: "国境（スウェーデン側出入口）", cost: 1, defMul: 1.0, color: "#e3d9b8" },
};

// 暦：ターン1はスウェーデン暦（ユリウス暦）1716年3月8日を含む週。
// グレゴリオ暦は +11 日。併記で表示する（換算の再確認は要確認事項）。
const SCENARIO = {
  id: "norway-1716-operational",
  title: "ノルウェー攻略戦 1716",
  subtitle: "カール12世のノルウェー侵攻 ― 作戦級",
  version: "0.12",
  cols: 16,
  rows: 24,
  maxTurns: 20,
  startDateGregorian: "1716-03-19", // スウェーデン暦 1716年3月8日（越境の日とされる）
  julianLagDays: 11,
  terrain: TERRAIN,
  // 地図：北（上）がクリスチャニア方面、西（左）がオスロ・フィヨルドと海、
  // 東（右）がスウェーデン国境。1ヘックス約12.5kmの概念図。
  map: [
    "..ww....ww....w.",
    ".w....w....w....",
    ".....sCr.....M.w",
    ".....sFr.......w",
    ".....s.r..rr....",
    "..w..s.r....rr..",
    ".....s.r......rB",
    ".....s.r........",
    "....ss.r.....M..",
    "....ssTr....w...",
    "....ss.r........",
    "....ss.r...w....",
    "...sss.r........",
    "...sssPr........",
    "..ssss.r........",
    "..ssss.r....w...",
    ".sssss.rrrr.r..B",
    "ssssss..r..rT.w.",
    "sssssss.Prrr..M.",
    "ssssssss....r...",
    "sssssssssss.rww.",
    "sssssssssssDrrrB",
    "ssssssssssss..w.",
    "ssssssssssss....",
  ],
  // 海域ゾーン：行11以北＝オスロ・フィヨルド、以南＝沿岸航路。
  seaZoneBoundaryRow: 11,
  seaZones: { oslo: "オスロ・フィヨルド", coast: "沿岸航路" },
  // 補給トレース：経路コスト予算（街道1・平地2・森林3・山岳4）
  supply: { suppliedMax: 12, lowMax: 18 },
  // 攻城（アーケシュフース）：突破口までの前進度と守備隊の食糧
  siege: { breachAt: 7, foodStart: 8, preBreachDefMul: 2.2, breachDefMul: 1.45 },
  stacking: { maxPoints: 10 }, // 1ヘックスの陸上ユニットの戦力ポイント合計上限（叩き台）
  // 天候カレンダー（月ごとの傾向。週頭に論理乱数で決まる）
  weatherCalendar: [
    { turns: [1, 4], label: "3月", mud: 0.40, storm: 0.00 },
    { turns: [5, 8], label: "4月", mud: 0.15, storm: 0.05 },
    { turns: [9, 12], label: "5月", mud: 0.05, storm: 0.10 },
    { turns: [13, 16], label: "6月", mud: 0.00, storm: 0.15 },
    { turns: [17, 20], label: "7月", mud: 0.00, storm: 0.20 },
  ],
  labels: [
    { text: "クリスチャニア", col: 6, row: 1, size: 12 },
    { text: "アーケシュフース要塞", col: 7, row: 3, size: 10 },
    { text: "オスロ・フィヨルド", col: 3, row: 7, size: 11 },
    { text: "ドローバック", col: 5, row: 10, size: 10 },
    { text: "モス", col: 5, row: 14, size: 10 },
    { text: "フレドリクスタ", col: 8, row: 19, size: 10 },
    { text: "ハルデン", col: 12, row: 16, size: 10 },
    { text: "デュネキーレン停泊地", col: 10, row: 22, size: 10 },
    { text: "スウェーデン国境", col: 13, row: 5, size: 10 },
    { text: "スヴィネスン方面", col: 13, row: 15, size: 10 },
  ],
  // 町の民心（占領・徴発で下がる）。都市・港町・町が対象。
  heartsStart: 2,
  // 初期配置。type: inf/cav/art/siege/hq/garrison/fleet/convoy
  // str は戦力ポイント（大隊換算の概数、叩き台）。mp は週の移動力。
  units: [
    // ---- スウェーデン軍（侵攻軍） ----
    { id: "swe-hq", side: "sweden", type: "hq", name: "カール12世（司令部）", short: "司", col: 15, row: 16, str: 1, mp: 10, cmd: 5 },
    { id: "swe-guard-inf", side: "sweden", type: "inf", name: "近衛歩兵連隊", short: "歩", col: 14, row: 16, str: 5, mp: 7 },
    { id: "swe-upland", side: "sweden", type: "inf", name: "ウップランド歩兵連隊", short: "歩", col: 13, row: 16, str: 4, mp: 7 },
    { id: "swe-vg-inf", side: "sweden", type: "inf", name: "ヴェステルイェートランド歩兵連隊", short: "歩", col: 12, row: 16, str: 4, mp: 7 },
    { id: "swe-sod", side: "sweden", type: "inf", name: "セーデルマンランド歩兵連隊", short: "歩", col: 14, row: 15, str: 4, mp: 7 },
    { id: "swe-guard-cav", side: "sweden", type: "cav", name: "近衛騎兵連隊", short: "騎", col: 13, row: 15, str: 4, mp: 10 },
    { id: "swe-vg-cav", side: "sweden", type: "cav", name: "ヴェステルイェートランド騎兵連隊", short: "騎", col: 12, row: 15, str: 3, mp: 10 },
    { id: "swe-art", side: "sweden", type: "art", name: "野戦砲兵隊", short: "砲", col: 13, row: 17, str: 2, mp: 5 },
    { id: "swe-helsing", side: "sweden", type: "inf", name: "ヘルシング歩兵連隊", short: "歩", col: 14, row: 6, str: 3, mp: 7 },
    { id: "swe-jamt-cav", side: "sweden", type: "cav", name: "イェムトランド騎兵連隊", short: "騎", col: 15, row: 6, str: 3, mp: 10 },
    { id: "swe-bohus", side: "sweden", type: "inf", name: "ボーフスレーン歩兵連隊", short: "歩", col: 14, row: 21, str: 3, mp: 7 },
    { id: "swe-siege", side: "sweden", type: "siege", name: "攻城砲兵隊（攻城トレイン）", short: "攻", col: 15, row: 21, str: 2, mp: 3 },
    { id: "swe-escort", side: "sweden", type: "fleet", name: "護衛戦隊", short: "艦", col: 5, row: 20, str: 3, mp: 7 },
    { id: "swe-convoy-a", side: "sweden", type: "convoy", name: "輸送船団甲", short: "船", col: 3, row: 21, str: 2, mp: 5 },
    { id: "swe-convoy-b", side: "sweden", type: "convoy", name: "輸送船団乙", short: "船", col: 4, row: 21, str: 2, mp: 5 },
    // ---- デンマーク＝ノルウェー軍 ----
    { id: "dn-hq", side: "denmark", type: "hq", name: "ノルウェー軍司令部", short: "司", col: 7, row: 4, str: 1, mp: 10, cmd: 5 },
    { id: "dn-inf-a", side: "denmark", type: "inf", name: "ノルウェー歩兵連隊甲", short: "歩", col: 7, row: 5, str: 4, mp: 7 },
    { id: "dn-inf-b", side: "denmark", type: "inf", name: "ノルウェー歩兵連隊乙", short: "歩", col: 6, row: 5, str: 4, mp: 7 },
    { id: "dn-cav", side: "denmark", type: "cav", name: "ノルウェー竜騎兵連隊", short: "騎", col: 8, row: 5, str: 3, mp: 10 },
    { id: "dn-art", side: "denmark", type: "art", name: "野戦砲兵隊", short: "砲", col: 7, row: 6, str: 2, mp: 5 },
    { id: "dn-gar-akershus", side: "denmark", type: "garrison", name: "アーケシュフース守備隊", short: "塞", col: 6, row: 3, str: 4, mp: 0 },
    { id: "dn-gar-fredrikstad", side: "denmark", type: "garrison", name: "フレドリクスタ守備隊", short: "塞", col: 8, row: 18, str: 2, mp: 0 },
    { id: "dn-gar-halden", side: "denmark", type: "garrison", name: "ハルデン守備隊", short: "塞", col: 12, row: 17, str: 2, mp: 0 },
    { id: "dn-gar-drobak", side: "denmark", type: "garrison", name: "ドローバック守備隊", short: "塞", col: 6, row: 9, str: 1, mp: 0 },
    { id: "dn-fleet-a", side: "denmark", type: "fleet", name: "トーデンショル戦隊", short: "艦", col: 4, row: 14, str: 4, mp: 7 },
    { id: "dn-fleet-b", side: "denmark", type: "fleet", name: "ノルウェー・フィヨルド戦隊", short: "艦", col: 5, row: 6, str: 3, mp: 7 },
  ],
  // 勝利点（設計ドラフト第3.6節の叩き台を実装し、自走対戦で調整した値）
  vp: {
    akershusFall: 40,       // アーケシュフース陥落（スウェーデン、即時終了）
    cityPerWeek: 2,         // クリスチャニア占領維持（スウェーデン、週ごと）
    placePerWeek: 1,        // その他の港・都市・町の占領維持（スウェーデン、週ごと）
    convoyLost: 15,         // 船団の全損（スウェーデン −15／デンマーク +15）
    lossStepVP: 5,          // 自軍戦力の25%損失ごと（両軍）
    akershusHoldPerWeek: 2, // アーケシュフース保持（デンマーク、週ごと）
    supplyCutPerWeek: 1,    // スウェーデン補給線の切断状態（デンマーク、週ごと）
    akershusHoldEnd: 20,    // 戦役終了時にアーケシュフース保持（デンマーク）
  },
  // 判定帯（VP差＝スウェーデン−デンマーク）。level はスウェーデン視点。
  bands: [
    { min: 18, level: 3 },
    { min: 8, level: 2 },
    { min: 3, level: 1 },
    { min: -2, level: 0 },
    { min: -9, level: -1 },
    { min: -34, level: -2 },
    { min: -Infinity, level: -3 },
  ],
  // 終了画面の演出（判定帯ごとの結果文と後日譚）。
  // 敗北側の後日譚を厚くする方針（作戦級の結末演出方針）。
  presentation: {
    "3": {
      title: "スウェーデン軍の決定的勝利",
      text: "アーケシュフースは陥ち、クリスチャニアはスウェーデンの手に落ちた。1716年のノルウェーは、カール12世の意のままになった。",
      epilogue: "史実では届かなかった勝利である。要塞の陥落はノルウェー南部への扉を開いたが、この先に待つのは冬と山岳と、尽きることのない占領の負担であったはずだ。勝っても消耗するのが、この戦役の姿である。",
    },
    "2": {
      title: "スウェーデン軍の勝利",
      text: "城塞はなお残ったが、ノルウェー南部の要地はスウェーデンが押さえ、デンマーク＝ノルウェー側は交渉の席に着かざるを得なくなった。",
      epilogue: "占領は維持できた。しかし兵は減り、船団と街道に支えられた細い補給線は、週ごとに軋んだ。この勝利が1718年の再侵攻へつながるのか、それとも消耗の始まりにすぎないのかは、まだ分からない。",
    },
    "1": {
      title: "スウェーデン軍の辛勝",
      text: "クリスチャニアを押さえたものの、アーケシュフースの城壁は最後までスウェーデン軍を見下ろしていた。",
      epilogue: "都市を取ることと、要塞を落とすことは違う。1716年のカール12世が学んだその差が、この戦役でも変わらなかった。得たものに比べ、払った代償は小さくない。",
    },
    "0": {
      title: "引き分け",
      text: "両軍ともに決め手を欠き、戦役は膠着のまま季節に押し流された。",
      epilogue: "スウェーデンはノルウェーの扉を叩き、デンマーク＝ノルウェーはそれを守り切った。どちらも勝てなかったこの春と夏は、2年後の再侵攻への序章として記憶されることになる。",
    },
    "-1": {
      title: "デンマーク＝ノルウェー軍の辛勝",
      text: "アーケシュフースは持ちこたえた。スウェーデン軍はクリスチャニアを一時押さえたが、戦役の目的を果たせず国境へ退いた。",
      epilogue: "史実に近い結末である。城塞の沈黙が侵攻軍の背中を押した。カール12世はこの失敗を忘れず、1718年、より大きな軍と攻城砲をもって再びノルウェーへ向かう。そしてフレドリクステンの塹壕で、彼の戦争は終わる。",
    },
    "-2": {
      title: "デンマーク＝ノルウェー軍の勝利",
      text: "補給を断たれたスウェーデン軍は占領地を保てず、早々に撤退した。アーケシュフースの旗は揺るがなかった。",
      epilogue: "侵攻は補給の破綻で崩れた。街道は長く、海は敵のものだった。撤退する連隊の列は、2年後に同じ道を逆向きにたどることになる。その帰り道が「死の行軍」と呼ばれることは、まだ誰も知らない。",
    },
    "-3": {
      title: "デンマーク＝ノルウェー軍の決定的勝利",
      text: "スウェーデン軍は船団を失い、補給線を断たれ、大きな損害を受けてノルウェーを追われた。",
      epilogue: "デュネキーレンの海に沈んだのは船だけではない。攻城砲も、食糧も、この戦役の未来も沈んだ。カール12世のノルウェー侵攻は惨敗に終わり、スウェーデンの大国としての黄昏は早まった。残された兵たちの多くは、1718年の雪の中で再びこの国境を越えることになる。",
    },
  },
};
