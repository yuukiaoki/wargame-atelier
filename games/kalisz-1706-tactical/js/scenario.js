"use strict";
/* カリシュ 1706・戦術級 シナリオデータ（地図・編成）
   1706年10月29日（グレゴリオ暦）、大ポーランドのカリシュ近郊。
   マルデフェルトのスウェーデン軍団（中核 約4,360＋ポーランド同盟軍
   約9,000〜12,000）が、プロスナ川と湿地に守られた陣地で、アウグスト2世と
   メンシコフの連合軍 約32,000〜36,000 を迎えた、大北方戦争における
   スウェーデン唯一の大敗北。盤面は画面の上が史実の北方。連合軍は
   北（上端）から現れ、スウェーデン軍は南半分の陣地に布陣する
   （史実の接近方向は東方だが、北方に寄せた抽象化）。
   地形: . 平地 / r 街道 / V 村落（カリシュ） / w 林 /
         f プロスナ川（渡河可能） / B 橋 / m 湿地 / c 輜重地帯
   設計の正本は docs/kalisz-1706-tactical-design.md。 */

const MAP = [
  "..............r...............",
  "..............r...............",
  "..............r...............",
  "..............r...............",
  "..............r...............",
  "..............r...............",
  "..............r...ww..........",
  "..............r...www.........",
  ".....ww.......r....w..........",
  ".....w........r...............",
  "..............r...............",
  ".mm...........r............mm.",
  "mmm...........r.......w...mmm.",
  "mm.m..........r...........m.mm",
  ".mm...........r............mm.",
  "m.m...........r............m..",
  "ffffffffffffffBfffffffffffffff",
  ".mm...........r............mm.",
  "mm............r.............mm",
  "..m...........r............m..",
  "..............r...............",
  "m.............r..............m",
  "..............r...............",
  "..............r...............",
  "........ww....r...............",
  "........w.....r...............",
  ".VVV..........r...............",
  ".VVVV.......ccrcc.............",
  "..VV........ccrcc.............",
  "..............r...............",
];

const TERRAIN = {
  ".": { name: "平地", cost: 2, def: 0, color: "#b7c184" },
  "r": { name: "街道", cost: 2, def: 0, color: "#e6dcbc" },
  "V": { name: "村落（カリシュ）", cost: 3, def: 1, color: "#cbb489" },
  "w": { name: "林", cost: 4, def: 1, color: "#5f7d4e" },
  "f": { name: "プロスナ川（渡河可能）", cost: 6, def: 0, color: "#7d9dbd" },
  "B": { name: "橋", cost: 2, def: 0, color: "#9a7c52" },
  "m": { name: "湿地", cost: 4, def: 0, color: "#8a9a6b" },
  "c": { name: "輜重地帯（野営地）", cost: 3, def: 0, color: "#c2a878" },
};

/* ユニット定義ヘルパ（クリッソウ戦術級と同形式） */
function U(side, nation, type, name, bn, bnName, col, row, str, quality, face, extra) {
  return Object.assign({ side, nation, type, name, bn, bnName, col, row, str, quality, face }, extra || {});
}
/* 歩兵大隊：大隊長（戦力2）＋中隊。pattern は中隊の兵種列（M=銃兵, P=パイク） */
function bn(side, nation, id, full, short, col, row, pattern, o) {
  o = o || {};
  const face = side === "sweden" ? 1 : 4;
  const b = [U(side, nation, "cmd", `${full}大隊長`, id, full, col, row, 2, 1, face, o.extra)];
  pattern.split("").forEach((p, i) => {
    b.push(U(side, nation, p === "P" ? "pike" : "mus", `${short}第${i + 1}中隊`, id, full,
      col + i, row, o.str || 4, o.quality != null ? o.quality : 1, face, o.extra));
  });
  return b;
}
/* スウェーデン歩兵は布陣済み（startLine）で横隊から始める。
   捕虜出身（exPow）の大隊は中隊だけに降伏判定の旗を付ける */
const sweBn = (id, full, short, col, row, o) => {
  o = o || {};
  const units = bn("sweden", o.nation || "swe", id, full, short, col, row, o.pattern || "MPPM",
    { str: o.str, quality: o.quality, extra: { startLine: true } });
  if (o.exPow) for (const u of units) if (u.type === "mus" || u.type === "pike") u.exPow = true;
  return units;
};

const UNITS = [
  /* ===== スウェーデン側 左翼（西）：ポーランド軍（ポトツキ）約12旗隊、3線 =====
     史実ではロシア竜騎兵の第一撃で直ちに崩れた */
  U("sweden", "pol", "cav", "ポーランド騎兵第1旗隊", "cav-pol-w", "左翼（ポトツキ）", 5, 14, 3, 0, 1),
  U("sweden", "pol", "cav", "ポーランド騎兵第2旗隊", "cav-pol-w", "左翼（ポトツキ）", 6, 14, 3, 0, 1),
  U("sweden", "pol", "cav", "ポーランド騎兵第3旗隊", "cav-pol-w", "左翼（ポトツキ）", 7, 14, 3, 0, 1),
  U("sweden", "pol", "cav", "ポーランド騎兵第4旗隊", "cav-pol-w", "左翼（ポトツキ）", 8, 14, 3, 0, 1),
  U("sweden", "pol", "cav", "ポーランド騎兵第5旗隊", "cav-pol-w", "左翼（ポトツキ）", 5, 15, 3, 0, 1),
  U("sweden", "pol", "cav", "ポーランド騎兵第6旗隊", "cav-pol-w", "左翼（ポトツキ）", 6, 15, 3, 0, 1),
  U("sweden", "pol", "cav", "ポーランド騎兵第7旗隊", "cav-pol-w", "左翼（ポトツキ）", 7, 15, 3, 0, 1),
  U("sweden", "pol", "cav", "ポーランド騎兵第8旗隊", "cav-pol-w", "左翼（ポトツキ）", 8, 15, 3, 0, 1),
  U("sweden", "pol", "cav", "ポーランド騎兵第9旗隊", "cav-pol-w", "左翼（ポトツキ）", 5, 17, 3, 0, 1),
  U("sweden", "pol", "cav", "ポーランド騎兵第10旗隊", "cav-pol-w", "左翼（ポトツキ）", 6, 17, 3, 0, 1),
  U("sweden", "pol", "cav", "ポーランド騎兵第11旗隊", "cav-pol-w", "左翼（ポトツキ）", 7, 17, 3, 0, 1),
  U("sweden", "pol", "cav", "ポーランド騎兵第12旗隊", "cav-pol-w", "左翼（ポトツキ）", 8, 17, 3, 0, 1),
  U("sweden", "pol", "cav", "ユゼフ・ポトツキ", null, null, 6, 18, 3, 1, 1, { general: true }),
  /* ===== スウェーデン側 右翼（東）：リトアニア軍（サピエハ）約10旗隊、3線 ===== */
  U("sweden", "lit", "cav", "リトアニア騎兵第1旗隊", "cav-lit-e", "右翼（サピエハ）", 21, 14, 3, 0, 1),
  U("sweden", "lit", "cav", "リトアニア騎兵第2旗隊", "cav-lit-e", "右翼（サピエハ）", 22, 14, 3, 0, 1),
  U("sweden", "lit", "cav", "リトアニア騎兵第3旗隊", "cav-lit-e", "右翼（サピエハ）", 23, 14, 3, 0, 1),
  U("sweden", "lit", "cav", "リトアニア騎兵第4旗隊", "cav-lit-e", "右翼（サピエハ）", 24, 14, 3, 0, 1),
  U("sweden", "lit", "cav", "リトアニア騎兵第5旗隊", "cav-lit-e", "右翼（サピエハ）", 21, 15, 3, 0, 1),
  U("sweden", "lit", "cav", "リトアニア騎兵第6旗隊", "cav-lit-e", "右翼（サピエハ）", 22, 15, 3, 0, 1),
  U("sweden", "lit", "cav", "リトアニア騎兵第7旗隊", "cav-lit-e", "右翼（サピエハ）", 23, 15, 3, 0, 1),
  U("sweden", "lit", "cav", "リトアニア騎兵第8旗隊", "cav-lit-e", "右翼（サピエハ）", 24, 15, 3, 0, 1),
  U("sweden", "lit", "cav", "リトアニア騎兵第9旗隊", "cav-lit-e", "右翼（サピエハ）", 21, 17, 3, 0, 1),
  U("sweden", "lit", "cav", "リトアニア騎兵第10旗隊", "cav-lit-e", "右翼（サピエハ）", 22, 17, 3, 0, 1),
  U("sweden", "lit", "cav", "カジミェシュ・サピエハ", null, null, 23, 18, 3, 1, 1, { general: true }),
  /* ===== スウェーデン軍 砲兵（歩兵戦列の前面、両翼の間） ===== */
  U("sweden", "swe", "art", "王立砲兵隊第1砲台", null, null, 12, 19, 2, 1, 1),
  U("sweden", "swe", "art", "王立砲兵隊第2砲台", null, null, 17, 19, 2, 1, 1),
  /* ===== スウェーデン軍 歩兵 第1線 =====
     ポメラニア連隊は正規の地方連隊で最も長く抵抗した。ゲルツ連隊は
     バイエルン人（捕虜出身）で、最初に降伏した */
  ...sweBn("pom-1", "ポメラニア歩兵連隊第1大隊", "ポメラニア第1", 5, 20, { quality: 2 }),
  ...sweBn("gor-1", "ゲルツ歩兵連隊第1大隊", "ゲルツ第1", 10, 20, { nation: "bav", quality: 0, exPow: true }),
  ...sweBn("pom-2", "ポメラニア歩兵連隊第2大隊", "ポメラニア第2", 15, 20, { quality: 2 }),
  ...sweBn("gor-2", "ゲルツ歩兵連隊第2大隊", "ゲルツ第2", 20, 20, { nation: "bav", quality: 0, exPow: true }),
  /* ===== スウェーデン軍 歩兵 第2線（捕虜出身の外国人部隊） ===== */
  ...sweBn("fra-1", "フランス擲弾兵大隊", "フランス擲弾兵", 8, 23, { nation: "fra", quality: 1, str: 3, pattern: "MMM", exPow: true }),
  ...sweBn("swi-1", "スイス歩兵大隊", "スイス", 17, 23, { nation: "swi", quality: 0, str: 3, pattern: "MMM", exPow: true }),
  /* ===== スウェーデン軍 左翼騎兵（西） ===== */
  U("sweden", "swe", "cav", "クラッソウ竜騎兵連隊第1戦隊", "cav-swe-w", "左翼騎兵", 3, 21, 4, 1, 1),
  U("sweden", "swe", "cav", "クラッソウ竜騎兵連隊第2戦隊", "cav-swe-w", "左翼騎兵", 4, 21, 4, 1, 1),
  U("sweden", "swe", "cav", "クラッソウ竜騎兵連隊第3戦隊", "cav-swe-w", "左翼騎兵", 5, 21, 4, 1, 1),
  U("sweden", "swe", "cav", "マルスカルク竜騎兵連隊第1戦隊", "cav-swe-w", "左翼騎兵", 3, 22, 4, 1, 1),
  U("sweden", "swe", "cav", "マルスカルク竜騎兵連隊第2戦隊", "cav-swe-w", "左翼騎兵", 4, 22, 4, 1, 1),
  U("sweden", "swe", "cav", "マルスカルク竜騎兵連隊第3戦隊", "cav-swe-w", "左翼騎兵", 5, 22, 4, 1, 1),
  /* ===== スウェーデン軍 右翼騎兵（東） ===== */
  U("sweden", "swe", "cav", "ミュラー竜騎兵連隊第1戦隊", "cav-swe-e", "右翼騎兵", 25, 21, 4, 1, 1),
  U("sweden", "swe", "cav", "ミュラー竜騎兵連隊第2戦隊", "cav-swe-e", "右翼騎兵", 26, 21, 4, 1, 1),
  U("sweden", "swe", "cav", "ミュラー竜騎兵連隊第3戦隊", "cav-swe-e", "右翼騎兵", 27, 21, 4, 1, 1),
  U("sweden", "swe", "cav", "北スコーネ騎兵連隊第1戦隊", "cav-swe-e", "右翼騎兵", 25, 22, 4, 2, 1),
  U("sweden", "swe", "cav", "北スコーネ騎兵連隊第2戦隊", "cav-swe-e", "右翼騎兵", 26, 22, 4, 2, 1),
  U("sweden", "swe", "cav", "北スコーネ騎兵連隊第3戦隊", "cav-swe-e", "右翼騎兵", 27, 22, 4, 2, 1),
  /* ===== スウェーデン軍 中央予備と本営 ===== */
  U("sweden", "swe", "cav", "北スコーネ騎兵連隊第4戦隊", "cav-swe-c", "中央予備", 12, 25, 4, 2, 1),
  U("sweden", "swe", "cav", "北スコーネ騎兵連隊第5戦隊", "cav-swe-c", "中央予備", 13, 25, 4, 2, 1),
  U("sweden", "swe", "cav", "北スコーネ騎兵連隊第6戦隊", "cav-swe-c", "中央予備", 14, 25, 4, 2, 1),
  U("sweden", "swe", "cav", "クラッソウ少将", null, null, 16, 25, 4, 2, 1, { general: true }),
  U("sweden", "swe", "gen", "マルデフェルト少将", null, null, 11, 26, 3, 2, 1, { hq: true }),

  /* ===== 連合軍 右翼（西）：ロシア竜騎兵 第1線（メンシコフ） ===== */
  U("allied", "rus", "cav", "ロシア竜騎兵第1戦隊", "cav-rus-1", "ロシア第1線", 3, 6, 4, 1, 4),
  U("allied", "rus", "cav", "ロシア竜騎兵第2戦隊", "cav-rus-1", "ロシア第1線", 4, 6, 4, 1, 4),
  U("allied", "rus", "cav", "ロシア竜騎兵第3戦隊", "cav-rus-1", "ロシア第1線", 5, 6, 4, 1, 4),
  U("allied", "rus", "cav", "ロシア竜騎兵第4戦隊", "cav-rus-1", "ロシア第1線", 6, 6, 4, 1, 4),
  U("allied", "rus", "cav", "ロシア竜騎兵第5戦隊", "cav-rus-1", "ロシア第1線", 7, 6, 4, 1, 4),
  U("allied", "rus", "cav", "ロシア竜騎兵第6戦隊", "cav-rus-1", "ロシア第1線", 8, 6, 4, 1, 4),
  /* ===== 連合軍 右翼（西）：ロシア竜騎兵 第2線 ===== */
  U("allied", "rus", "cav", "ロシア竜騎兵第7戦隊", "cav-rus-2", "ロシア第2線", 3, 4, 4, 1, 4),
  U("allied", "rus", "cav", "ロシア竜騎兵第8戦隊", "cav-rus-2", "ロシア第2線", 4, 4, 4, 1, 4),
  U("allied", "rus", "cav", "ロシア竜騎兵第9戦隊", "cav-rus-2", "ロシア第2線", 5, 4, 4, 1, 4),
  U("allied", "rus", "cav", "ロシア竜騎兵第10戦隊", "cav-rus-2", "ロシア第2線", 6, 4, 4, 1, 4),
  U("allied", "rus", "cav", "ロシア竜騎兵第11戦隊", "cav-rus-2", "ロシア第2線", 7, 4, 4, 1, 4),
  U("allied", "rus", "cav", "ロシア竜騎兵第12戦隊", "cav-rus-2", "ロシア第2線", 8, 4, 4, 1, 4),
  /* ===== 連合軍 右翼（西）：ロシア予備（メンシコフ直率。解放まで待機） ===== */
  U("allied", "rus", "cav", "ロシア予備竜騎兵第1戦隊", "cav-rus-r", "ロシア予備（メンシコフ）", 4, 2, 4, 2, 4, { reserve: true }),
  U("allied", "rus", "cav", "ロシア予備竜騎兵第2戦隊", "cav-rus-r", "ロシア予備（メンシコフ）", 5, 2, 4, 2, 4, { reserve: true }),
  U("allied", "rus", "cav", "ロシア予備竜騎兵第3戦隊", "cav-rus-r", "ロシア予備（メンシコフ）", 6, 2, 4, 2, 4, { reserve: true }),
  U("allied", "rus", "cav", "ロシア予備竜騎兵第4戦隊", "cav-rus-r", "ロシア予備（メンシコフ）", 7, 2, 4, 2, 4, { reserve: true }),
  U("allied", "rus", "cav", "メンシコフ公", null, null, 5, 1, 4, 2, 4, { general: true }),
  /* ===== 連合軍 最右翼（西端）：コサック非正規騎兵 ===== */
  U("allied", "rus", "cav", "コサック騎兵第1隊", "cav-rus-c", "コサック", 0, 4, 3, 0, 4),
  U("allied", "rus", "cav", "コサック騎兵第2隊", "cav-rus-c", "コサック", 1, 4, 3, 0, 4),
  U("allied", "rus", "cav", "コサック騎兵第3隊", "cav-rus-c", "コサック", 0, 5, 3, 0, 4),
  U("allied", "rus", "cav", "コサック騎兵第4隊", "cav-rus-c", "コサック", 1, 5, 3, 0, 4),
  /* ===== 連合軍 中央：ザクセン騎兵（ブラント） ===== */
  U("allied", "sax", "cav", "ザクセン騎兵第1戦隊", "cav-sax-c", "ザクセン中央（ブラント）", 13, 6, 4, 1, 4),
  U("allied", "sax", "cav", "ザクセン騎兵第2戦隊", "cav-sax-c", "ザクセン中央（ブラント）", 15, 6, 4, 1, 4),
  U("allied", "sax", "cav", "ザクセン騎兵第3戦隊", "cav-sax-c", "ザクセン中央（ブラント）", 17, 6, 4, 1, 4),
  U("allied", "sax", "cav", "ザクセン騎兵第4戦隊", "cav-sax-c", "ザクセン中央（ブラント）", 13, 4, 4, 1, 4),
  U("allied", "sax", "cav", "ザクセン騎兵第5戦隊", "cav-sax-c", "ザクセン中央（ブラント）", 15, 4, 4, 1, 4),
  U("allied", "sax", "cav", "ザクセン騎兵第6戦隊", "cav-sax-c", "ザクセン中央（ブラント）", 17, 4, 4, 1, 4),
  U("allied", "sax", "cav", "ブラント将軍", null, null, 15, 3, 3, 1, 4, { general: true }),
  /* ===== 連合軍 砲兵（中央の両線の間） ===== */
  U("allied", "rus", "art", "連合軍砲台第1", null, null, 11, 5, 2, 1, 4),
  U("allied", "rus", "art", "連合軍砲台第2", null, null, 15, 5, 3, 1, 4),
  U("allied", "rus", "art", "連合軍砲台第3", null, null, 19, 5, 2, 1, 4),
  /* ===== 連合軍 左翼（東）：ザクセン騎兵（アウグスト） ===== */
  U("allied", "sax", "cav", "ザクセン騎兵第7戦隊", "cav-sax-a", "ザクセン左翼（アウグスト）", 21, 6, 4, 1, 4),
  U("allied", "sax", "cav", "ザクセン騎兵第8戦隊", "cav-sax-a", "ザクセン左翼（アウグスト）", 23, 6, 4, 1, 4),
  U("allied", "sax", "cav", "ザクセン騎兵第9戦隊", "cav-sax-a", "ザクセン左翼（アウグスト）", 25, 6, 4, 1, 4),
  U("allied", "sax", "cav", "ザクセン騎兵第10戦隊", "cav-sax-a", "ザクセン左翼（アウグスト）", 21, 4, 4, 1, 4),
  U("allied", "sax", "cav", "ザクセン騎兵第11戦隊", "cav-sax-a", "ザクセン左翼（アウグスト）", 23, 4, 4, 1, 4),
  U("allied", "sax", "cav", "ザクセン騎兵第12戦隊", "cav-sax-a", "ザクセン左翼（アウグスト）", 25, 4, 4, 1, 4),
  U("allied", "sax", "gen", "アウグスト2世", null, null, 23, 2, 3, 1, 4, { hq: true }),
  /* ===== 連合軍 両翼背後の予備：サンドミエシュ連合のポーランド軍 ===== */
  U("allied", "pol", "cav", "サンドミエシュ騎兵第1旗隊", "cav-pol-s", "ポーランド予備（シェニャフスキ）", 10, 1, 3, 0, 4),
  U("allied", "pol", "cav", "サンドミエシュ騎兵第2旗隊", "cav-pol-s", "ポーランド予備（シェニャフスキ）", 11, 1, 3, 0, 4),
  U("allied", "pol", "cav", "サンドミエシュ騎兵第3旗隊", "cav-pol-s", "ポーランド予備（シェニャフスキ）", 10, 2, 3, 0, 4),
  U("allied", "pol", "cav", "サンドミエシュ騎兵第4旗隊", "cav-pol-s", "ポーランド予備（シェニャフスキ）", 11, 2, 3, 0, 4),
  U("allied", "pol", "cav", "サンドミエシュ騎兵第5旗隊", "cav-pol-s", "ポーランド予備（シェニャフスキ）", 12, 2, 3, 0, 4),
  U("allied", "pol", "cav", "シェニャフスキ大ヘトマン", null, null, 12, 1, 3, 1, 4, { general: true }),
  U("allied", "pol", "cav", "サンドミエシュ騎兵第6旗隊", "cav-pol-r", "ポーランド予備（ジェヴスキ）", 18, 1, 3, 0, 4),
  U("allied", "pol", "cav", "サンドミエシュ騎兵第7旗隊", "cav-pol-r", "ポーランド予備（ジェヴスキ）", 19, 1, 3, 0, 4),
  U("allied", "pol", "cav", "サンドミエシュ騎兵第8旗隊", "cav-pol-r", "ポーランド予備（ジェヴスキ）", 17, 2, 3, 0, 4),
  U("allied", "pol", "cav", "サンドミエシュ騎兵第9旗隊", "cav-pol-r", "ポーランド予備（ジェヴスキ）", 18, 2, 3, 0, 4),
  U("allied", "pol", "cav", "サンドミエシュ騎兵第10旗隊", "cav-pol-r", "ポーランド予備（ジェヴスキ）", 19, 2, 3, 0, 4),
  U("allied", "pol", "cav", "ジェヴスキ野戦ヘトマン", null, null, 17, 1, 3, 1, 4, { general: true }),
  /* ===== 連合軍 最左翼（東端）：カルムイク非正規騎兵 ===== */
  U("allied", "rus", "cav", "カルムイク騎兵第1隊", "cav-rus-k", "カルムイク", 28, 4, 3, 0, 4),
  U("allied", "rus", "cav", "カルムイク騎兵第2隊", "cav-rus-k", "カルムイク", 29, 4, 3, 0, 4),
  U("allied", "rus", "cav", "カルムイク騎兵第3隊", "cav-rus-k", "カルムイク", 28, 5, 3, 0, 4),
  U("allied", "rus", "cav", "カルムイク騎兵第4隊", "cav-rus-k", "カルムイク", 29, 5, 3, 0, 4),
];

const LABELS = [
  { text: "プロスナ川", col: 6, row: 15, size: 12 },
  { text: "橋", col: 15, row: 17, size: 11 },
  { text: "湿地", col: 1, row: 10, size: 11 },
  { text: "湿地", col: 28, row: 10, size: 11 },
  { text: "カリシュ", col: 2, row: 25, size: 13 },
  { text: "輜重地帯", col: 13, row: 29, size: 11 },
  { text: "ポズナン方面（スウェーデン軍の後方）", col: 8, row: 29, size: 11 },
  { text: "連合軍の退路", col: 17, row: 0, size: 11 },
];

const SCENARIO = {
  id: "kalisz-1706-tactical",
  title: "カリシュ 1706・戦術級",
  subtitle: "1706年10月29日 — プロスナ川の陣地と、夕闇の中の降伏",
  version: "0.11",
  foeSide: "allied",
  topSide: "allied",
  rows: 30, cols: 30,
  maxTurns: 16,
  worldW: 1446, worldH: 1230,
  lsPrefix: "kaliszTactical",
  sideLabels: { sweden: "スウェーデン軍", foe: "露・ザクセン・ポーランド連合軍" },
  // 画面の上＝史実の北、右＝東、下＝南（カリシュ／ポズナン方面）、左＝西
  compassDirs: { normal: ["北", "東", "南", "西"], flipped: ["南", "西", "北", "東"] },
  map: MAP,
  terrain: TERRAIN,
  units: UNITS,
  labels: LABELS,
  worksChar: "o",
  worksChars: ["o"],
  breachRow: 12, // スウェーデン歩兵がこの行以北（row<=12）に達したら川を渡って深く進出したものとする
  holdLimitRow: 20, // 本作では連合軍に歩兵がいないため実質未使用
  shockLabel: "連合軍",
  collapse: { threshold: 30, offset: 22, text: "⚠ 連合軍は総崩れとなった。兵は北の街道へ退き始める。" },
  hqRefuge: { col: 14, row: 0 }, // アウグストが退く先（北端の街道）
  artGoal: null,
  smokeAt: null,
  flagFamilies: { swe: [0, 3, 5, 7], rus: [1, 4, 8, 10], sax: [8, 1, 4, 10], pol: [2, 9, 11, 6], lit: [1, 6, 9, 3], bav: [3, 7, 0, 5], fra: [6, 2, 9, 11], swi: [10, 1, 4, 8] },
  orderSfx: { sweden: { sfx: "order" }, allied: { sfx: "orderPl" } },
  order2Src: {
    column: "audio/order-column-allied.mp3?v=20261210-kalisz1",
    line: "audio/order-line-allied.mp3?v=20261210-kalisz1",
    square: "audio/order-square-allied.mp3?v=20261210-kalisz1",
  },
  assetVer: "20261210-kalisz1",
  theme: {
    treeFill: "rgba(96,125,78,0.9)", plainStroke: "rgba(148,138,88,0.4)",
    hillFill: "rgba(150,132,84,0.55)", hillShade: "rgba(110,96,58,0.35)",
    worksFill: "rgba(90,110,52,0.75)", worksHi: "rgba(110,130,62,0.8)",
    worksBandA: "rgba(90,110,52,0.50)", worksBandB: "rgba(115,135,66,0.55)",
    roadEdge: "rgba(160,145,105,0.9)", roadFill: "#f0e8d2",
  },
  texts: {
    columnFormNote: "射撃／白兵の戦闘力は半分",
    hqDeath: { title: "連合軍の勝利", text: "マルデフェルトが戦死した。指揮官を失ったスウェーデン軍団は崩壊し、大ポーランドは連合軍の手に落ちた。" },
    foeGone: "戦場に連合軍の中隊は残っていない。",
    sweGone: { title: "連合軍の勝利", text: "スウェーデン軍団は戦場から消えた。捕虜の大半はアウグストの寛大な処遇を受け、やがてカール12世のもとへ解放された。" },
  },
  /* 本作固有の設定 */
  escapeHexes: [[13, 0], [14, 0], [15, 0]], // 北端の街道出口（連合軍の退路）
  darkTurn: 11, // このターンから夕闇（両軍の歩兵の射撃-1）
  riverRow: 16, // プロスナ川の行
};
