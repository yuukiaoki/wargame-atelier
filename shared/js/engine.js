// 戦術級シリーズ共通エンジン（shared/js/engine.js）
// もとはナルヴァ 1700・戦術級の中隊級ヘックスウォーゲームエンジン。
// 作品ごとの差は SCENARIO（シナリオデータ＋設定）と GAME_HOOKS
// （作品固有の関数群。各作品の js/game.js が定義する）で表現し、
// このファイルに作品名の条件分岐は置かない。乱数はすべて GameRNG
// （shared/js/rng.js）を通し、操作は OpLog に記録する（点数検証の土台）。
// ルール概要:
// - 1ヘックス = 1中隊、1ヘックス = 50m。
// - 地図の向き・展開方向は作品ごとに異なる（SCENARIO と各作品の
// DESIGN-NOTES を参照）。
// - 全ユニットに向き（facing）がある。facing はヘックスの頂点方向（隣接方向
// から30度ずらした軸）を向き、正面は軸の両側 ±30° にある2ヘックス（正面
// ペア）。側面は ±90° の2ヘックス、背面は ±150° の2ヘックス。旋回は移動力
// を消費し、コストは兵種と隊形で変わる（騎兵1・縦隊歩兵1・横隊銃兵2・
// 横隊パイク3・砲兵4・指揮官0）。
// - 歩兵中隊は横隊／縦隊／方陣を切替可能。隊形変更は移動力が最大（未使用）
// のときだけ可能で、変更すると移動力を全て使い切る（少しでも移動した後は
// 変更不可。射撃・白兵など移動以外の行動は従来どおり）。横隊は射撃最大・
// 側面に弱い。縦隊は移動・旋回が速い隊形で、戦闘も可能だが戦闘力は横隊の
// 半分になる（射撃・白兵の攻撃・白兵を受ける際の防御。0.18で第11版の
// 「移動専用」を改めた）。ゴーポーは横隊からのみ宣言できる。方陣は全方向
// が正面扱いで対騎兵に強いが、移動できず、射撃は一面分のみで、密集隊形の
// ため砲撃に弱い。
// - 銃兵中隊の射撃は射程2・正面の扇形内のみ。砲兵は射程10・正面の扇形内のみ。
// - 大隊長が健在で近くにいる（または将軍が近くにいる）中隊は「指揮下」にあり、
// 隊形の乱れが回復し、ゴーポーへの士気も堅くなる。
// - ゴーポーは戦列版の設計を踏襲（迎撃射撃・士気判定・結束ボーナス・反動の乱れ）。
// - ロシア軍の動揺が蓄積すると総崩れ。退路は上部左のカンペルホルム橋のみ。
"use strict";

const HEX_SIZE = 26;
const MARGIN = 36;
const SQRT3 = Math.sqrt(3);
const ART_RANGE = 10; // 砲兵の射程
const MUSKET_RANGE = 2; // 銃兵中隊の射程
// 作品ごとの設定値（SCENARIO から読む共通参照）
const FOE_SIDE = SCENARIO.foeSide; // スウェーデン軍の相手陣営のID
const HOOKS = window.GAME_HOOKS || {}; // 作品固有の関数群（js/game.js）
// 敵陣営のID（side から）。enemyOf はユニットを受ける従来形。
function enemySideOf(side) { return side === "sweden" ? FOE_SIDE : "sweden"; }
// 隊形変更は固定コストを持たない。「移動力が最大（未使用）のときだけ変更でき、
// 変更すると移動力を全て使い切る」方式（setForm / canChangeForm を参照）。

// ---------- 兵種・向き ----------
// 方向番号は neighbors() の並び（隣接ヘックス方向）と一致: 0=右 1=右上 2=左上
// 3=左 4=左下 5=右下。facing はこの隣接方向から30度ずれた頂点方向の軸で、
// face f の軸は隣接方向 f と f+1 の中間を向く（DIR_NAMES は軸の向き）。
const DIR_NAMES = ["右上", "上", "左上", "左下", "下", "右下"];
const TYPE_NAMES = {
mus: "銃兵中隊", pike: "パイク中隊", cav: "騎兵戦隊",
art: "砲兵隊", cmd: "大隊長", gen: "将軍"
};
const QUALITY_NAMES = ["新兵", "正規", "精鋭"];
function baseMp(u) {
if (HOOKS.baseMp) { const v = HOOKS.baseMp(u); if (v != null) return v; }
switch (u.type) {
case "mus": case "pike": return 8;
case "cav": return 10;
case "art": return u.side === "sweden"? 3: 2;
case "cmd": return 8;
case "gen": return 10;
}
return 8;
}
// 縦隊の移動力ボーナス（歩兵のみ）。横隊歩兵は平地を4ヘックス、縦隊歩兵は
// ボーナス込みで平地を5ヘックス進めるのが全体の速度の目安（第10版で+4→+3に
// 引き下げ。縦隊の移動力が高すぎたためのバランス調整）。
const COLUMN_MP_BONUS = 3;
function maxMpOf(u) {
if (isInfantry(u) && u.form === "square") return 0; // 方陣は移動できない
return u.mp + (isInfantry(u) && u.form === "column"? COLUMN_MP_BONUS: 0);
}
// 旋回（60°）1回のコスト。隊形と兵種で変わる。
function turnCostOf(unit) {
if (unit.type === "cmd" || unit.type === "gen") return 0;
if (unit.type === "cav") return 1;
if (unit.type === "art") return 4;
if (unit.form === "square") return 0; // 方陣は全方向が正面のため向きの意味がない
if (unit.form === "column") return 1; // 縦隊の歩兵は身軽に回れる
return unit.type === "pike"? 3: 2; // 横隊: パイクの森は重く、銃兵は中間
}
function dirBetween(fc, fr, tc, tr) {
const ns = neighbors(fc, fr);
for (let d = 0; d < ns.length; d++) {
if (ns[d][0] === tc && ns[d][1] === tr) return d;
}
return -1;
}
const CUBE_DIRS = [[1, -1, 0], [1, 0, -1], [0, 1, -1], [-1, 1, 0], [-1, 0, 1], [0, -1, 1]];
function sectorDir(fc, fr, tc, tr) {
const [ax, ay, az] = toCube(fc, fr);
const [bx, by, bz] = toCube(tc, tr);
const dx = bx - ax, dy = by - ay, dz = bz - az;
let best = 0, bestDot = -Infinity;
for (let d = 0; d < 6; d++) {
const dot = dx * CUBE_DIRS[d][0] + dy * CUBE_DIRS[d][1] + dz * CUBE_DIRS[d][2];
if (dot > bestDot) { bestDot = dot; best = d;}
}
return best;
}
function circDist(a, b) {
const d = Math.abs(a - b) % 6;
return Math.min(d, 6 - d);
}
// ---------- 向きモデル（正面＝2ヘックス） ----------
// facing の軸は隣接方向 f と f+1 の中間（頂点方向）を向く。隣接方向 dir の、
// facing から見た位置はオフセット o = (dir - face) mod 6 で決まる:
// o=0,1 → 正面ペア（軸の ±30°） / o=2,5 → 側面ペア（±90°） / o=3,4 → 背面ペア（±150°）
function relOffset(face, dir) { return (dir - face + 6) % 6;}
function aspectOfOffset(o) {
return (o === 0 || o === 1)? "front": (o === 2 || o === 5)? "flank": "rear";
}
// 方向 dir への移動に上乗せする旋回ステップ数。正面ペアは0、側面は2、背面は3
// （旧モデル（正面1ヘックス）と同じコスト枠組みを、基準だけ30度ずらして維持）。
function turnSteps(face, dir) {
const o = relOffset(face, dir);
if (o === 0 || o === 1) return 0;
if (o === 2 || o === 5) return 2;
return 3;
}
function turnSurcharge(unit, fromFace, moveDir) {
return turnSteps(fromFace, moveDir) * turnCostOf(unit);
}
// 方向 dir へ移動した後の向き: dir を正面ペアに含む2つの facing（dir と dir-1）
// のうち、現在の facing から最も少ない旋回でなれる方を選ぶ。
function faceAfterMove(prevFace, moveDir) {
const a = moveDir, b = (moveDir + 5) % 6;
return circDist(prevFace, a) <= circDist(prevFace, b)? a: b;
}
// 目標ヘックスの方位に最も近い facing 軸（AI用）。2つの脅威の間を向くこともできる。
function desiredFace(fc, fr, tc, tr) {
const [ax, ay, az] = toCube(fc, fr);
const [bx, by, bz] = toCube(tc, tr);
const dx = bx - ax, dy = by - ay, dz = bz - az;
let best = 0, bestDot = -Infinity;
for (let f = 0; f < 6; f++) {
const A = CUBE_DIRS[f], B = CUBE_DIRS[(f + 1) % 6];
const dot = dx * (A[0] + B[0]) + dy * (A[1] + B[1]) + dz * (A[2] + B[2]);
if (dot > bestDot) { bestDot = dot; best = f;}
}
return best;
}
// 目標が正面の扇形（軸 ±60°）内にあるか。隣接ヘックスでは正面ペアと等価になる。
function inFrontFan(u, tc, tr) {
const d = distance(u.col, u.row, tc, tr);
if (d === 0) return false;
if (d === 1) {
const dir = dirBetween(u.col, u.row, tc, tr);
return dir >= 0 && relOffset(u.face, dir) <= 1;
}
const a = center(u.col, u.row), b = center(tc, tr);
const bearing = Math.atan2(b.y - a.y, b.x - a.x);
const axis = -Math.PI / 3 * u.face - Math.PI / 6;
let diff = Math.abs(bearing - axis) % (Math.PI * 2);
if (diff > Math.PI) diff = Math.PI * 2 - diff;
return diff <= Math.PI / 3 + 1e-6;
}
function attackAspect(attacker, defender) {
if (defender.form === "square") return "front"; // 方陣に側面・背面はない（全方向が正面）
const d = dirBetween(defender.col, defender.row, attacker.col, attacker.row);
if (d < 0) return "front";
return aspectOfOffset(relOffset(defender.face, d));
}
function isInfantry(u) { return u.type === "mus" || u.type === "pike";}
// ---------- 指揮範囲 ----------
// 開始画面で選択する設定（既定は「標準」）。指揮の効果は範囲内へのボーナス
// のみで、範囲外だからといって戦意が落ちる等のペナルティは一切ない（各中隊
// には中隊長がおり、単体でも通常に戦える、という設計）。
const CMD_RANGES = {
narrow: { bn: 2, gen: 4, hq: 6, label: "狭め" },
standard: { bn: 3, gen: 6, hq: 8, label: "標準" },
wide: { bn: 4, gen: 8, hq: 12, label: "広め" }
};
let cmdRange = CMD_RANGES.standard;
// その指揮官ユニットがボーナスを与えられる半径（指揮官でなければ0）
function cmdRadiusOf(u) {
if (HOOKS.cmdRadius) { const v = HOOKS.cmdRadius(u); if (v != null) return v; }
if (u.type === "cmd") return cmdRange.bn;
if (u.type === "gen") return u.hq? cmdRange.hq: cmdRange.gen;
return 0;
}
// 指揮下: 自大隊の大隊長が範囲内に健在、または味方将軍が範囲内
function inCommand(u) {
for (const v of state.units) {
if (!onMap(v) || v.side!== u.side || v === u) continue;
if (v.type === "cmd" && v.bn && v.bn === u.bn &&
distance(u.col, u.row, v.col, v.row) <= cmdRange.bn) return true;
if (v.type === "gen" && distance(u.col, u.row, v.col, v.row) <= cmdRadiusOf(v)) return true;
}
return false;
}
// 向き・隊形を加味した実効戦力
function facingAdjusted(attacker, defender) {
let aStr = attackStrength(attacker, defender);
// 縦隊の半分化を「後段」で行う作品（フラウシュタット方式）: 攻撃側は
// attackStrength の結果を、白兵を受ける側は defenseStrength の結果を
// それぞれ半分にする（defenseStrength 内では半分化しない）。
if (HOOKS.columnHalving === "late" && isInfantry(attacker) && attacker.form === "column") aStr = Math.floor(aStr / 2);
let dStr = defenseStrength(defender, true); // 白兵の防御（縦隊の半分化はここを通る）
if (HOOKS.columnHalving === "late" && isInfantry(defender) && defender.form === "column") dStr = Math.floor(dStr / 2);
const aspect = attackAspect(attacker, defender);
if (aspect === "flank") { aStr += 1; dStr -= 1; if (attacker.type === "cav") aStr += 1;}
else if (aspect === "rear") { aStr += 2; dStr -= 2; if (attacker.type === "cav") aStr += 1;}
// 方陣は騎兵の突撃を受け止める隊形で、騎兵が方陣に白兵を挑むと攻-2
if (defender.form === "square" && attacker.type === "cav") aStr -= 2;
// 横隊の歩兵は側背面に弱い（戦列が崩れる）
if (aspect!== "front" && isInfantry(defender) && defender.form === "line") dStr -= 1;
const ownDir = dirBetween(attacker.col, attacker.row, defender.col, defender.row);
if (ownDir >= 0) {
const ownAspect = attacker.form === "square"? "front": aspectOfOffset(relOffset(attacker.face, ownDir));
if (ownAspect === "flank") aStr -= 1;
else if (ownAspect === "rear") aStr -= 2;
}
return { aStr: Math.max(1, aStr), dStr: Math.max(1, dStr), aspect};
}

const state = {
player: "sweden",
turn: 1,
phase: "sweden",
units: [],
selected: null,
gapaArmed: false,
chargeArmed: false,
reachable: new Map(),
busy: false,
log: [],
shock: 0,
breachNoted: false,
collapse: false,
bridgeDown: false,
roadCut: false,
crossings: 0,
winner: null,
aiReserveBn: null,
gapClaims: {}
};

// ---------- 座標ユーティリティ（odd-r オフセット座標） ----------
function key(col, row) { return col + "," + row;}
function inBounds(col, row) { return col >= 0 && col < SCENARIO.cols && row >= 0 && row < SCENARIO.rows;}
function terrainAt(col, row) { return TERRAIN[SCENARIO.map[row][col]];}
function passable(col, row) { return terrainAt(col, row).cost!== Infinity;}
function neighbors(col, row) {
const even = (row % 2 === 0);
const offs = even
? [[1, 0], [0, -1], [-1, -1], [-1, 0], [-1, 1], [0, 1]]
: [[1, 0], [1, -1], [0, -1], [-1, 0], [0, 1], [1, 1]];
const out = [];
for (const [dc, dr] of offs) {
const c = col + dc, r = row + dr;
if (inBounds(c, r)) out.push([c, r]);
}
return out;
}
function toCube(col, row) {
const x = col - (row - (row & 1)) / 2;
const z = row;
return [x, -x - z, z];
}
function fromCube(x, y, z) {
const row = z;
const col = x + (row - (row & 1)) / 2;
return [col, row];
}
function cubeRound(x, y, z) {
let rx = Math.round(x), ry = Math.round(y), rz = Math.round(z);
const dx = Math.abs(rx - x), dy = Math.abs(ry - y), dz = Math.abs(rz - z);
if (dx > dy && dx > dz) rx = -ry - rz;
else if (dy > dz) ry = -rx - rz;
else rz = -rx - ry;
return [rx, ry, rz];
}
function distance(aCol, aRow, bCol, bRow) {
const [ax, ay, az] = toCube(aCol, aRow);
const [bx, by, bz] = toCube(bCol, bRow);
return Math.max(Math.abs(ax - bx), Math.abs(ay - by), Math.abs(az - bz));
}
// 2ヘックスの中間ヘックス（射程2の射線判定用）
function hexMidpoint(aCol, aRow, bCol, bRow) {
const [ax, ay, az] = toCube(aCol, aRow);
const [bx, by, bz] = toCube(bCol, bRow);
const [mx, my, mz] = cubeRound((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
return fromCube(mx, my, mz);
}
function center(col, row) {
return {
x: MARGIN + HEX_SIZE * SQRT3 * (col + 0.5 * (row & 1)),
y: MARGIN + HEX_SIZE * 1.5 * row + HEX_SIZE
};
}
// 占有マップのキャッシュ（ユニットが動く・倒れる・脱出するたびに無効化）
let occCache = null, occVer = 0, occBuiltVer = -1;
function bumpOcc() { occVer++;}
function unitAt(col, row) {
if (occBuiltVer!== occVer) {
occCache = new Map();
for (const u of state.units) if (onMap(u)) occCache.set(key(u.col, u.row), u);
occBuiltVer = occVer;
}
return occCache.get(key(col, row)) || null;
}
function onMap(u) { return u.alive &&!u.escaped;}
function enemyOf(unit) { return enemySideOf(unit.side); }
function sideLabel(side) { return side === "sweden" ? SCENARIO.sideLabels.sweden : SCENARIO.sideLabels.foe; }
function inEnemyZoc(col, row, side) {
const foe = enemyOf({ side});
return state.units.some(u => onMap(u) && u.side === foe && u.type!== "art" &&
distance(u.col, u.row, col, row) === 1);
}
function isBlizzard() { return SCENARIO.blizzardFrom != null && state.turn >= SCENARIO.blizzardFrom; }

// ---------- 初期化 ----------
function initGame() {
GameRNG.resetLogic(); // 同じシード＋同じ操作列なら同じ対局になる（再現の土台）
OpLog.start({
game: SCENARIO.id, version: SCENARIO.version || null, engine: ENGINE_VERSION, seed: GameRNG.seed(),
player: state.player, ai: Object.assign({}, AI_LEVEL), cmdRange: cmdRange.label,
});
flipped = state.player === TOP_SIDE; // 指揮する軍に応じた視点（0.115）
renderPos.clear();
combatFx.length = 0;
updateCompass();
placeCompass();
state.units = SCENARIO.units.map((u, i) => ({
...u, id: "u" + i, mp: baseMp(u), maxStr: u.str, alive: true, escaped: false,
moved: false, attacked: false, mpLeft: baseMp(u), disorderTurns: 0, chargeDist: 0,
// スウェーデン歩兵は行軍縦隊で接近する（ロシア軍は横隊で配置についている）
form: (u.side === "sweden" && isInfantry(u) && !u.startLine)? "column": (u.form || "line")
}));
for (const u of state.units) u.mpLeft = maxMpOf(u); // 縦隊の移動力ボーナスを初期値にも反映
if (HOOKS.initState) HOOKS.initState();
// ロシア軍の担当ヘックス（初期配置）と、戦列（第1線）ヘックスの担当者表。
// ロシア歩兵AI（保塁死守）の「担当へ戻る」「欠け埋め」で使う。
for (const u of state.units) { u.postCol = u.col; u.postRow = u.row; }
LINE_POST_OWNER = new Map(state.units.filter(u => u.side === FOE_SIDE && u.guard && isCompany(u))
.map(u => [key(u.col, u.row), u.id]));
state.gapClaims = {};
// 難易度A用: スウェーデン歩兵大隊のうち初期配置が最も後方（平均の行が
// 最大）の大隊を「予備」に指定する。同点の場合は編成順の先のものを採る。
state.aiReserveBn = (() => {
const rows = new Map();
for (const u of state.units) {
if (u.side!== "sweden" ||!isInfantry(u) ||!u.bn) continue;
const e = rows.get(u.bn) || { sum: 0, n: 0 };
e.sum += u.row; e.n++;
rows.set(u.bn, e);
}
let best = null, bestAvg = -1;
for (const [bn, e] of rows) {
const avg = e.sum / e.n;
if (avg > bestAvg) { bestAvg = avg; best = bn;}
}
return best;
})();
bumpOcc();
state.turn = 1;
state.phase = "sweden";
state.selected = null;
state.gapaArmed = false;
state.chargeArmed = false;
state.reachable = new Map();
state.busy = false;
state.log = [];
state.shock = 0;
state.breachNoted = false;
state.collapse = false;
state.bridgeDown = false;
state.roadCut = false;
state.crossings = 0;
state.winner = null;
document.getElementById("log").innerHTML = "";
if (HOOKS.introLogs) HOOKS.introLogs();
updateStatus();
draw();
}

// ---------- ログ・表示 ----------
function log(msg) {
state.log.push(msg);
const el = document.getElementById("log");
const p = document.createElement("p");
p.textContent = msg;
el.appendChild(p);
el.scrollTop = el.scrollHeight;
}
function updateStatus() {
document.getElementById("turn-info").textContent = `ターン ${Math.min(state.turn, SCENARIO.maxTurns)} / ${SCENARIO.maxTurns}`;
document.getElementById("phase-info").textContent =
state.phase === "over"? "終了":
`${sideLabel(state.phase)}フェイズ（${state.phase === state.player? "あなた": "AI"}）`;
const statusInfo = HOOKS.statusInfo ? HOOKS.statusInfo() : { weather: "", morale: "", escape: "" };
document.getElementById("weather-info").textContent = statusInfo.weather;
document.getElementById("morale-info").textContent = statusInfo.morale;
document.getElementById("bridge-info").textContent = statusInfo.escape;
document.getElementById("end-phase").disabled = state.busy || state.phase!== state.player;
const gapaBtn = document.getElementById("gapa-toggle");
if (gapaBtn) gapaBtn.style.display = state.player === "sweden" ? "" : "none"; // Gå på はスウェーデン軍専用（0.115）
const chargeBtn = document.getElementById("charge-toggle");
if (chargeBtn) chargeBtn.style.display = state.player === FOE_SIDE ? "" : "none"; // 弱い突撃は相手陣営の歩兵専用
refreshFormButtons();
}

// ---------- 戦力計算 ----------
function attackStrength(unit, defender) {
let s = unit.str;
// 縦隊は戦闘力半分（0.18）。半分化の位置が「後段」の作品ではここでは
// 行わず、facingAdjusted 側で結果を半分にする（HOOKS.columnHalving）。
if (HOOKS.columnHalving !== "late" && isInfantry(unit) && unit.form === "column") s = Math.floor(s / 2);
if ((unit.disorderTurns || 0) > 0) s -= 1; // 乱れた隊形の攻撃は鈍る
if (unit.side === "sweden" && isInfantry(unit)) {
s += 1; // ゴー・ポー（突撃戦術）の教義
if (defender && SCENARIO.map[defender.row][defender.col] === SCENARIO.worksChar) s += 1; // 障害物を乗り越えての強襲
}
if (unit.type === "pike") {
s += 1; // パイクの森の白兵
if (defender && defender.type === "cav") s += 1; // 対騎兵
}
if (attackerHitsPikeWall(unit, defender)) s -= 1; // 横隊パイクの正面は騎兵に手強い
if (unit.side === "sweden" && unit.type === "cav") {
const cd = unit.chargeDist || 0;
if (cd >= 3) s += 2;
else if (cd >= 2) s += 1;
if (defender && SCENARIO.map[defender.row][defender.col] === SCENARIO.worksChar) s -= 1; // 騎兵は障害物に弱い
}
return Math.max(1, s);
}
function attackerHitsPikeWall(attacker, defender) {
if (!attacker ||!defender) return false;
if (attacker.type!== "cav" || defender.type!== "pike" || defender.form!== "line") return false;
return attackAspect(attacker, defender) === "front";
}
function defenseStrength(unit, forMelee) {
let base = unit.str;
// 縦隊の歩兵は、白兵を受ける際の防御も戦力半分（0.18）。戦力を半分
// （切り捨て）にしてから地形・修正を加える。射撃・砲撃を受ける際の防御
// は従来どおりで、forMelee でない呼び出し（射撃・砲撃・AIの射撃評価）
// では半分にしない。
if (HOOKS.columnHalving !== "late" && forMelee && isInfantry(unit) && unit.form === "column") base = Math.floor(base / 2);
let s = base + terrainAt(unit.col, unit.row).def;
if (HOOKS.defenseAdjust) s = HOOKS.defenseAdjust(unit, s, forMelee); // 作品固有の防御修正（天候・総崩れ・孤立など）
if ((unit.disorderTurns || 0) > 0) s -= 1; // 隊形の乱れ
return Math.max(1, s);
}
// 銃兵中隊の射撃力
function fireStrength(attacker, defender) {
let s = attacker.str;
if (attacker.form === "column") s = Math.floor(s / 2); // 縦隊も撃てるが戦闘力は半分（0.18。旧第11版は1/4）。方陣と同じ「半分・切り捨て」
else if (attacker.form === "square") s = Math.floor(s / 2); // 方陣は一面分しか撃てない（半分以下）
if (distance(attacker.col, attacker.row, defender.col, defender.row) >= 2) s -= 1; // 遠距離
if (attacker.quality === 0) s -= 1; // 新兵の斉射は乱れる
if ((attacker.disorderTurns || 0) > 0) s -= 1;
if (HOOKS.fireAdjust) s = HOOKS.fireAdjust(attacker, s); // 作品固有の射撃修正
return Math.max(1, s);
}

// ---------- 移動 ----------
// （ヘックス, 向き）状態のダイクストラ（コストが小さい整数なのでバケットキュー）。
// 到達可能ヘックスごとに { cost, face, turned, steps} を返す。
function computeReachable(unit, flee) {
const result = new Map();
const maxCost = unit.mpLeft;
if (maxCost <= 0) return result;
// 敵ZOCヘックスの集合を先に作る（探索中の再計算を避ける）
const foe = enemyOf(unit);
const zoc = new Set();
for (const v of state.units) {
if (!onMap(v) || v.side!== foe || v.type === "art") continue;
for (const [c, r] of neighbors(v.col, v.row)) zoc.add(key(c, r));
}
const dist = new Map();
const sKey = (c, r, f) => c + "," + r + "," + f;
dist.set(sKey(unit.col, unit.row, unit.face), 0);
const buckets = Array.from({ length: maxCost + 1}, () => []);
buckets[0].push([unit.col, unit.row, unit.face, 0, 0]);
for (let cost = 0; cost <= maxCost; cost++) {
const bucket = buckets[cost];
for (let bi = 0; bi < bucket.length; bi++) {
const [c, r, f, sur, steps] = bucket[bi];
if (cost > (dist.get(sKey(c, r, f))?? Infinity)) continue;
const stopped = !flee && !(c === unit.col && r === unit.row) && zoc.has(key(c, r));
if (stopped) continue;
const ns = neighbors(c, r);
for (let d = 0; d < ns.length; d++) {
const nc = ns[d][0], nr = ns[d][1];
if (!passable(nc, nr)) continue;
if (HOOKS.escape && HOOKS.escape.blocksMovement && HOOKS.escape.blocksMovement(nc, nr)) continue;
const occ = unitAt(nc, nr);
if (occ && occ.side!== unit.side) continue;
let step = terrainAt(nc, nr).cost;
if (isInfantry(unit) && unit.form === "column" && step >= 3) step -= 1; // 縦隊は難地形（林・丘・築城）で速い。平地・街道は据え置き
step += turnSurcharge(unit, f, d);
if (!flee && zoc.has(key(nc, nr))) step += 2;
const nCost = cost + step;
if (nCost > maxCost) continue;
const nk = sKey(nc, nr, faceAfterMove(f, d));
if (nCost < (dist.get(nk)?? Infinity)) {
dist.set(nk, nCost);
const nSur = sur + turnSurcharge(unit, f, d);
const nf = faceAfterMove(f, d);
if (!occ) {
const hk = key(nc, nr);
const prev = result.get(hk);
if (!prev || nCost < prev.cost) result.set(hk, { cost: nCost, face: nf, turned: nSur > 0, steps: steps + 1});
}
buckets[nCost].push([nc, nr, nf, nSur, steps + 1]);
}
}
}
}
return result;
}
// その場旋回（60°）。移動力をまだ全く使っていないユニットは、コストが残量を
// 超えても移動力全消費で1回だけ旋回できる（低移動力の砲兵・横隊パイクのための規定）。
function rotateUnit(unit, dir) {
OpLog.record("rotate", { u: unit.id, dir });
if (unit.attacked) return false;
const cost = turnCostOf(unit);
if (cost === 0) { unit.face = (unit.face + dir + 6) % 6; return true;}
if (unit.mpLeft >= cost) unit.mpLeft -= cost;
else if (unit.mpLeft >= maxMpOf(unit)) unit.mpLeft = 0;
else return false;
unit.face = (unit.face + dir + 6) % 6;
unit.moved = unit.mpLeft < maxMpOf(unit);
return true;
}
// ---------- 隊形変更（横隊／縦隊／方陣） ----------
// 第10版の最終仕様: 隊形変更は、そのユニットの移動力が最大（未使用）の
// ときだけ可能で、変更すると移動力を全て使い切る。少しでも移動した後の
// 隊形変更はできない。当時の軍では隊形変更だけでも動きが難しかったことへの
// 対応で、Black Powder の「隊形変更は1回の移動を丸ごと使う」に倣う。
// 射撃・白兵戦など移動以外の行動の可否は従来どおり（攻撃後は変更不可）。
const FORM_NAMES = { line: "横隊", column: "縦隊", square: "方陣" };
const FORM_ORDER = ["line", "column", "square"];
function canChangeForm(unit) {
return isInfantry(unit) && !unit.attacked && unit.mpLeft >= maxMpOf(unit);
}
function setForm(unit, form) {
if (!canChangeForm(unit) || unit.form === form) return false;
OpLog.record("form", { u: unit.id, form });
unit.form = form;
unit.mpLeft = 0; // 変更で移動力を使い切る（方陣の最大移動力はもともと0）
unit.moved = true;
return true;
}
// Fキー用の循環変更: 次の隊形へ（横隊→縦隊→方陣→横隊）
function toggleForm(unit) {
return setForm(unit, FORM_ORDER[(FORM_ORDER.indexOf(unit.form) + 1) % FORM_ORDER.length]);
}
function setGapaArmed(v) {
state.gapaArmed =!!v;
const btn = document.getElementById("gapa-toggle");
if (btn) {
btn.classList.toggle("armed", state.gapaArmed);
btn.textContent = state.gapaArmed? "Gå på 突撃：目標を選べ": "Gå på 突撃（G）";
}
}
function toggleGapa() {
if (state.phase!== state.player || state.busy) return;
const u = state.selected;
if (!u || u.side!== state.player || u.side!== "sweden" ||!isInfantry(u) ||
u.attacked || (u.disorderTurns || 0) > 0) {
setGapaArmed(false);
return;
}
if (u.form!== "line") { // ゴーポーは横隊からのみ（第11版）
log("　Gå på は横隊からのみ宣言できます（縦隊・方陣からは宣言できません）。");
setGapaArmed(false);
draw();
return;
}
sfx("tap");
setGapaArmed(!state.gapaArmed);
draw();
}
function setChargeArmed(v) {
state.chargeArmed =!!v;
const btn = document.getElementById("charge-toggle");
if (btn) {
btn.classList.toggle("armed", state.chargeArmed);
btn.textContent = state.chargeArmed? "突撃：目標を選べ": "突撃（G）";
}
}
function toggleCharge() {
if (state.phase!== state.player || state.busy) return;
const u = state.selected;
if (!u || u.side!== state.player || u.side!== FOE_SIDE ||!isInfantry(u) ||
u.attacked || (u.disorderTurns || 0) > 0) {
setChargeArmed(false);
return;
}
if (u.form!== "line") { // 弱い突撃も横隊からのみ（0.119）
log("　突撃は横隊からのみ宣言できます（縦隊・方陣からは宣言できません）。");
setChargeArmed(false);
draw();
return;
}
sfx("tap");
setChargeArmed(!state.chargeArmed);
draw();
}
function rotateSelected(dir) {
const u = state.selected;
if (!u || state.phase!== state.player || state.busy || u.side!== state.player) return;
if (!onMap(u)) return;
if (rotateUnit(u, dir)) {
sfx("tap");
state.reachable = (u.mpLeft > 0 &&!u.attacked)? computeReachable(u): new Map();
showUnitInfo(u);
draw();
}
}
// 隊形変更の号令。SCENARIO.orderSfx に陣営別の設定 { sfx, skipSquare }
// がある場合だけ鳴らす（設定の無い陣営では鳴らさない）。
function playOrderSfx(u, form) {
const cfg = SCENARIO.orderSfx && SCENARIO.orderSfx[u.side];
if (!cfg) return;
if (cfg.skipSquare && form === "square") return;
sfx(cfg.sfx, form);
}
function formSelectedTo(form) {
const u = state.selected;
if (!u || state.phase!== state.player || state.busy || u.side!== state.player) return;
if (!onMap(u)) return;
if (setForm(u, form)) {
sfx("tap");
// 隊形変更では陣営別の号令（実声の音声ファイル）を鳴らす。鳴らす
// 陣営・音・方陣で鳴らすかは SCENARIO.orderSfx の設定に従う。
// この関数はプレイヤー操作専用で、AI の隊形変更（aiSetForm）は通らない。
playOrderSfx(u, form);
log(`　${u.name} は隊形を${FORM_NAMES[form]}に変えた。`);
state.reachable = new Map(); // 変更で移動力を使い切るため、到達可能範囲は空になる
showUnitInfo(u);
draw();
}
}
// Fキー: 次の隊形へ循環（横隊→縦隊→方陣→横隊）
function formSelected() {
const u = state.selected;
if (!u) return;
formSelectedTo(FORM_ORDER[(FORM_ORDER.indexOf(u.form) + 1) % FORM_ORDER.length]);
}
// 隊形ボタンの表示／有効・無効を選択中ユニットの状態に合わせる。現在の
// 陣形のボタンは非表示にし（0.112の圧縮）、移動済み（移動力が最大でない）
// ユニットでは残りのボタンが使えないことが分かるよう無効化する。
function refreshFormButtons() {
const u = state.selected;
const can = !!(u && state.phase === state.player && !state.busy &&
u.side === state.player && onMap(u) && canChangeForm(u));
for (const f of FORM_ORDER) {
const btn = document.getElementById("form-" + f);
if (!btn) continue;
// 0.112：選択中ユニットの現在の陣形のボタンは非表示にして操作バーを
// 圧縮する（歩兵を選択中のときだけ。変更不可のときは、残りのボタンが
// 従来どおり無効化されて分かるようにする）
const isCurrent = !!(u && isInfantry(u) && u.form === f);
btn.style.display = isCurrent? "none": "";
btn.disabled = !can;
}
refreshBnFormButtons();
}

// ---------- 大隊一括隊形変更 ----------
// 大隊長（歩兵大隊の指揮官ユニット）を選択中だけ、操作部に「大隊を
// 横隊に／縦隊に／方陣に」ボタンを表示し、その大隊の全中隊へ隊形変更を
// 一括で適用する。適用規則は既存の個別変更と完全に同じ（setForm／
// canChangeForm をそのまま使う：移動力が最大で未攻撃の中隊だけが変更
// でき、変更した中隊は移動力を使い切る）。移動済み・攻撃済み・既に
// その隊形の中隊は対象外としてスキップし、結果はログに1行で出す。
// 号令は大隊で1回だけ鳴らす（会社ごとには鳴らさない）。
// 騎兵は対象外：騎兵戦隊もデータ上は翼（bn）でまとまっているが、隊形
// 変更そのものが歩兵専用の仕組み（canChangeForm は歩兵のみ）で、騎兵の
// 隊形には機械的な効果が一切ないため、一括変更も歩兵大隊のみとした
// （騎兵の指揮官ではボタンを出さない。方陣はもともと歩兵専用）。
function bnCompaniesOf(u) {
if (!u || !u.bn) return [];
return state.units.filter(v => v.side === u.side && v.bn === u.bn && isInfantry(v) && onMap(v));
}
function bnCommanderOf(u) {
if (!u || (u.type!== "cmd" && u.type!== "gen") || !u.bn) return null;
return bnCompaniesOf(u).length? u: null;
}
function refreshBnFormButtons() {
const u = state.selected;
const cmd = bnCommanderOf(u);
const canBase = !!(cmd && state.phase === state.player && !state.busy &&
u.side === state.player && onMap(u));
const group = cmd? bnCompaniesOf(u): [];
// 大隊の全中隊が同じ陣形でそろっているときは、それを「大隊の現在の
// 陣形」としてそのボタンも非表示にする（0.112、個別ボタンと同じ圧縮方針。
// 陣形が混在しているときは現在の陣形が定まらないため全て出す）
const uniformForm = (group.length && group.every(v => v.form === group[0].form))? group[0].form: null;
for (const f of FORM_ORDER) {
const btn = document.getElementById("bn-form-" + f);
if (!btn) continue;
btn.style.display = (cmd && f!== uniformForm)? "": "none";
btn.disabled = !canBase || !group.some(v => canChangeForm(v) && v.form!== f);
}
}
function formBattalionTo(form) {
const u = state.selected;
if (!u || state.phase!== state.player || state.busy || u.side!== state.player) return;
if (!onMap(u)) return;
if (!bnCommanderOf(u)) return;
const group = bnCompaniesOf(u);
let changed = 0;
for (const v of group) if (setForm(v, form)) changed++;
if (!changed) return;
sfx("tap");
// 号令は個別変更と同じ条件で、大隊で1回だけ鳴らす。
playOrderSfx(u, form);
log(`　${u.bnName || u.name}：${changed}中隊を${FORM_NAMES[form]}に変更した（${group.length - changed}中隊は対象外）。`);
showUnitInfo(u);
draw();
}

// ---------- 戦闘 ----------
const CRT = [
[[3, 0, 0], [2, 0, 0], [2, 0, 1], [1, 1, 0], [1, 0, 1], [0, 1, 1]],
[[2, 0, 0], [2, 0, 0], [1, 0, 0], [1, 0, 1], [0, 1, 1], [0, 2, 1]],
[[2, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 1], [0, 2, 1], [0, 2, 2]],
[[1, 0, 0], [1, 1, 0], [0, 1, 1], [0, 2, 1], [0, 2, 2], [0, 99, 0]],
[[1, 1, 0], [0, 1, 1], [0, 2, 1], [0, 2, 2], [0, 3, 2], [0, 99, 0]],
[[0, 1, 1], [0, 2, 1], [0, 2, 2], [0, 3, 2], [0, 99, 0], [0, 99, 0]]
];
function crtColumn(ratio) {
if (ratio < 0.5) return 0;
if (ratio < 1.0) return 1;
if (ratio < 1.5) return 2;
if (ratio < 2.5) return 3;
if (ratio < 3.5) return 4;
return 5;
}
function addDisorder(unit, n) {
unit.disorderTurns = Math.min(3, (unit.disorderTurns || 0) + n);
}
function applyLoss(unit, loss) {
if (loss >= 99) { unit.str = 0;}
else { unit.str -= loss;}
if (unit.str <= 0 && unit.alive) {
unit.alive = false;
bumpOcc();
log(`　${sideLabel(unit.side)}の${unit.name} は壊滅した。`);
if (unit.side === FOE_SIDE) {
if (unit.type === "gen") addShock(3, `${unit.name}の壊滅`);
else if (unit.type === "cmd") addShock(2, `${unit.name}の壊滅`);
else addShock(1, `${unit.name}の壊滅`);
}
}
}
function retreat(unit, hexes, attacker) {
for (let i = 0; i < hexes && unit.alive; i++) {
const options = neighbors(unit.col, unit.row)
.filter(([c, r]) => passable(c, r) &&!unitAt(c, r) &&
!(HOOKS.escape && HOOKS.escape.blocksMovement && HOOKS.escape.blocksMovement(c, r)))
.sort((a, b) => retreatScore(unit, b, attacker) - retreatScore(unit, a, attacker));
const safe = options.filter(([c, r]) =>!inEnemyZoc(c, r, unit.side));
const pick = (safe.length? safe: options)[0];
if (!pick) { applyLoss(unit, 1); if (unit.alive) log(`　${sideLabel(unit.side)}の${unit.name} は退却できず追加損害。`); continue;}
unit.col = pick[0]; unit.row = pick[1];
bumpOcc();
}
}
function retreatScore(unit, hex, attacker) {
const d = dirBetween(unit.col, unit.row, hex[0], hex[1]);
// 自軍の後方（背面ペア方向）への退却を優先する
let rearAlign = 0;
if (d >= 0) {
const asp = aspectOfOffset(relOffset(unit.face, d));
rearAlign = asp === "rear"? 3: asp === "flank"? 1: 0;
}
return distance(hex[0], hex[1], attacker.col, attacker.row) * 4 + rearAlign;
}
// 白兵戦を開始できるか（隣接していることが前提）。0.18で縦隊の歩兵も
// 白兵を開始できるようになった（戦闘力は半分。attackStrength／
// defenseStrength 側で処理する）。守備側の隊形は問わない（方陣への
// 攻撃も可）。
function canMelee(attacker, defender) {
if (!attacker ||!defender) return false;
if (distance(attacker.col, attacker.row, defender.col, defender.row)!== 1) return false;
return true;
}
function resolveCombat(attacker, defender) {
OpLog.record("melee", { a: attacker.id, d: defender.id });
const { aStr, dStr, aspect} = facingAdjusted(attacker, defender);
const ratio = aStr / dStr;
const die = GameRNG.die();
let [aLoss, dLoss, dRet] = CRT[crtColumn(ratio)][die - 1];
if (aspect!== "front" && aLoss < 99) aLoss = Math.max(0, aLoss - 1);
if (aspect === "rear") dRet += 1;
const aspectNote = aspect === "flank"? "": aspect === "rear"? "": "";
log(`⚔ ${aspectNote}${sideLabel(attacker.side)}・${attacker.name}（戦力${aStr}）→ ${sideLabel(defender.side)}・${defender.name}（防御${dStr}）比${ratio.toFixed(1)}:1、ダイス${die}：攻-${aLoss === 99? "壊滅": aLoss} 守-${dLoss === 99? "壊滅": dLoss}${dRet? ` 守退却${dRet}`: ""}`);
fxCombat(defender, die, attacker);
applyLoss(defender, dLoss);
fxDamage(defender, dLoss);
if (defender.alive && dLoss >= 2) addDisorder(defender, 1); // 大損害で隊形が乱れる
if (defender.alive && aspect === "rear" && dLoss >= 1) addDisorder(defender, 1);
if (defender.alive && (dLoss >= 2 || (aspect === "rear" && dLoss >= 1))) fxWobble(defender);
if (HOOKS.convertRetreat) dRet = HOOKS.convertRetreat(defender, dRet, attacker);
if (defender.alive && dRet) retreat(defender, dRet, attacker);
applyLoss(attacker, aLoss);
fxDamage(attacker, aLoss);
if (aspect === "rear" && dLoss >= 1 && defender.side === FOE_SIDE && defender.alive) {
addShock(1, `${defender.name}が背面攻撃を受けた`);
}
attacker.attacked = true;
noteBreach();
checkVictory();
}
// ---------- 銃兵中隊の射撃（射程2・正面の扇形内のみ） ----------
function canFire(attacker, defender) {
if (attacker.type!== "mus" || attacker.attacked) return false;
const d = distance(attacker.col, attacker.row, defender.col, defender.row);
if (d < 1 || d > MUSKET_RANGE) return false;
if (attacker.form!== "square" &&!inFrontFan(attacker, defender.col, defender.row)) return false; // 方陣は全方向へ撃てる
if (d === 2) {
const [mc, mr] = hexMidpoint(attacker.col, attacker.row, defender.col, defender.row);
if (unitAt(mc, mr)) return false; // 間に部隊がいると撃てない
const ch = SCENARIO.map[mr][mc];
if (ch === "w") return false; // 林が遮る
if (ch === "h" && SCENARIO.map[attacker.row][attacker.col]!== "h") return false; // 丘が遮る（丘上からは撃てる）
}
return true;
}
function resolveFire(attacker, defender) {
OpLog.record("fire", { a: attacker.id, d: defender.id });
const fStr = fireStrength(attacker, defender);
const shotDir = sectorDir(defender.col, defender.row, attacker.col, attacker.row);
const shotAspect = aspectOfOffset(relOffset(defender.face, shotDir));
let dStr = defenseStrength(defender);
if (shotAspect === "flank") dStr = Math.max(1, dStr - 1);
else if (shotAspect === "rear") dStr = Math.max(1, dStr - 2);
const ratio = fStr / dStr;
const die = GameRNG.die();
const raw = CRT[crtColumn(ratio)][die - 1][1];
// 第10版: 銃撃の損害は「ほとんどない」水準に引き下げた。CRTで大損害（守備側
// 損害2以上）が出たうえで、効果判定ダイスでも6が出た場合に限り1損害と隊形の
// 乱れを与える（期待損害は従来の1割以下）。この損害の条件は 0.111 でも
// 一切変更していない。
// 0.111（混乱中心の再調整）: 損害とは別に、素の損害が1以上で効果ダイスが
// 5のときは、損害なしで隊形の乱れだけを与える。遠距離の銃撃の主効果は
// 殺傷よりも隊列の動揺であるという理解に基づき、射撃に「撃って崩して
// から突撃する」役割を持たせるための変更。素の損害0では何も起きない。
const effectDie = GameRNG.die();
const dLoss = (raw >= 2 && effectDie === 6)? 1: 0;
const disorderOnly = dLoss === 0 && raw >= 1 && effectDie === 5;
log(`🔫 ${sideLabel(attacker.side)}・${attacker.name} が斉射（射撃力${fStr}）→ ${sideLabel(defender.side)}・${defender.name}（防御${dStr}）比${ratio.toFixed(1)}:1、ダイス${die}・効果${effectDie}：守-${dLoss}${dLoss? "＋隊形の乱れ": disorderOnly? "＋隊形の乱れのみ": ""}`);
fxFire(attacker, defender, die);
applyLoss(defender, dLoss);
fxDamage(defender, dLoss);
if (defender.alive && disorderOnly) fxFloat(defender, "乱れ", "#bcd8ff");
if (defender.alive && (dLoss || disorderOnly)) { addDisorder(defender, 1); fxWobble(defender); }
attacker.attacked = true;
noteBreach();
checkVictory();
}
// ---------- 砲撃（射程10・正面の扇形内のみ、射線は地形のみ遮る） ----------
function artilleryLosClear(attacker, defender) {
const steps = distance(attacker.col, attacker.row, defender.col, defender.row);
const [ax, ay, az] = toCube(attacker.col, attacker.row);
const [bx, by, bz] = toCube(defender.col, defender.row);
const onHill = SCENARIO.map[attacker.row][attacker.col] === "h";
for (let i = 1; i < steps; i++) {
const t = i / steps;
const [cx, cy, cz] = cubeRound(ax + (bx - ax) * t, ay + (by - ay) * t, az + (bz - az) * t);
const [c, r] = fromCube(cx, cy, cz);
if (!inBounds(c, r)) continue;
const ch = SCENARIO.map[r][c];
if (ch === "w" || ch === "C" || ch === "I") return false;
if (ch === "h" &&!onHill) return false;
}
return true;
}
function canBombard(attacker, defender) {
if (attacker.type!== "art" || attacker.attacked) return false;
const d = distance(attacker.col, attacker.row, defender.col, defender.row);
if (d < 2 || d > ART_RANGE) return false;
// 指揮官は小目標であり、砲撃は隊列を狙うものなので、遠距離では目標にならない
if ((defender.type === "cmd" || defender.type === "gen") && d > 4) return false;
if (!inFrontFan(attacker, defender.col, defender.row)) return false;
return artilleryLosClear(attacker, defender);
}
function resolveBombard(attacker, defender) {
OpLog.record("bombard", { a: attacker.id, d: defender.id });
const aStr = attacker.str;
const shotDir = sectorDir(defender.col, defender.row, attacker.col, attacker.row);
const shotAspect = aspectOfOffset(relOffset(defender.face, shotDir));
let dStr = defenseStrength(defender);
if (shotAspect === "flank") dStr = Math.max(1, dStr - 1);
else if (shotAspect === "rear") dStr = Math.max(1, dStr - 2);
if (defender.type === "cmd" || defender.type === "gen") dStr += 2; // 指揮官は砲火を避ける
if (defender.form === "square") dStr = Math.max(1, dStr - 1); // 方陣は密集隊形のため砲火に弱い
const ratio = aStr / dStr;
const die = GameRNG.die();
const raw = CRT[crtColumn(ratio)][die - 1][1];
const dLoss = Math.min(1, raw);
log(`💥 ${sideLabel(attacker.side)}・${attacker.name} が砲撃（戦力${aStr}）→ ${sideLabel(defender.side)}・${defender.name}（防御${dStr}）比${ratio.toFixed(1)}:1、ダイス${die}：守-${dLoss}${raw >= 2? "＋隊形の乱れ": ""}`);
fxCombat(defender, die, attacker);
applyLoss(defender, dLoss);
fxDamage(defender, dLoss);
if (defender.alive && raw >= 2) { addDisorder(defender, 1); fxWobble(defender); }
attacker.attacked = true;
noteBreach();
checkVictory();
}

// ---------- ゴーポー（gå-på）突撃 ----------
// スウェーデン歩兵中隊の特殊アクション。斉射を至近まで控えて接近し、迎撃射撃を
// 受けながら斉射と白兵を一体化して叩く。パイク中隊の衝撃が中核で、同一大隊の
// 隣接中隊が揃うと結束ボーナス。ロシア軍は火力戦中心の教義のため使えない。
function canGapa(attacker, defender) {
if (!attacker ||!defender) return false;
if (attacker.side!== "sweden" ||!isInfantry(attacker)) return false;
if (attacker.attacked || (attacker.disorderTurns || 0) > 0) return false;
if (distance(attacker.col, attacker.row, defender.col, defender.row)!== 1) return false;
const dir = dirBetween(attacker.col, attacker.row, defender.col, defender.row);
// ゴーポーは横隊からのみ宣言できる（第11版の前提を 0.18 でも維持）。
// 0.18で縦隊の通常の射撃・白兵は可能になったが、ゴーポーは「展開した
// 戦列から斉射を控えて突撃する」教義そのものであり、行軍隊形の縦隊から
// 直接宣言できると隊形変更（移動力全消費）の意味が崩れるため、従来どおり
// 横隊に限る。方陣からも不可（方陣の通常白兵は従来どおり可能）。
return dir >= 0 && attacker.form === "line" && relOffset(attacker.face, dir) <= 1;
}
// 結束: 攻撃中隊と同じ大隊の別の中隊が、目標に隣接していれば +1
function gapaCohesion(attacker, defender) {
if (!attacker.bn) return 0;
const has = state.units.some(v => onMap(v) && v!== attacker && v.side === attacker.side &&
isInfantry(v) && v.bn === attacker.bn &&
distance(v.col, v.row, defender.col, defender.row) === 1);
return has? 1: 0;
}
function resolveGapa(attacker, defender) {
OpLog.record("gapa", { a: attacker.id, d: defender.id });
const aspect = attackAspect(attacker, defender);
log(`🐎 ${sideLabel(attacker.side)}・${attacker.name} が Gå på 突撃を宣言（→ ${defender.name}）。斉射を控えて一気に接近する。`);
// 宣言の叫び：プレイヤー（人間）のスウェーデン軍が宣言したときだけ、
// 実声の「GÅ PÅ!」クリップを鳴らす。AI の宣言では鳴らさない。
// 合成の warCry は騎兵突撃用に残してある（宣言からは外した）。
if (attacker.side === state.player) sfx("gapa");
attacker.attacked = true;
attacker.disorderTurns = 2; // 反動: 隊形の乱れ
fxWobble(attacker);
// 1) 守備側の迎撃射撃（銃兵中隊のみ。背面からは撃てない、側面からは弱まる）
if (aspect!== "rear" && defender.type === "mus") {
const die = GameRNG.die();
let loss = die <= 2? 0: die <= 5? 1: 2;
if (HOOKS.interceptAdjust) loss = HOOKS.interceptAdjust(defender, loss);
if (aspect === "flank") loss -= 1;
if ((defender.disorderTurns || 0) > 0) loss -= 1;
if (defender.quality === 2) loss += 1; // 精鋭の迎撃は的確
loss = Math.max(0, loss);
sfx("volley");
log(`　迎撃射撃（ダイス${die}）：${attacker.name} は損害 ${loss} を受けながら接近を続ける。`);
if (loss > 0) { applyLoss(attacker, loss); fxDamage(attacker, loss); }
if (!attacker.alive) { checkVictory(); return;}
} else if (aspect === "rear") {
log(`　背面からの突撃のため、${defender.name} は迎撃射撃ができない。`);
} else {
log(`　${defender.name} は銃を持たないため、迎撃射撃はない。`);
}
// 2) 守備側の士気判定
const mdie = GameRNG.die();
let mmod = 0;
if (defender.quality === 0) mmod += 1; // 新兵は崩れやすい
if (defender.quality === 2) mmod -= 1; // 精鋭は踏みとどまる
if (defender.str <= 2) mmod += 1;
if ((defender.disorderTurns || 0) > 0) mmod += 1;
if (aspect === "flank") mmod += 1;
else if (aspect === "rear") mmod += 2;
if (defender.hq) mmod -= 1;
if (SCENARIO.worksChars.includes(SCENARIO.map[defender.row][defender.col])) mmod -= 1; // 障害物の内側は踏みとどまりやすい
if (inCommand(defender)) mmod -= 1; // 指揮官が近くにいると堅い
if (mdie + mmod >= 6) {
log(`　${defender.name} は白兵の前に崩れた（士気判定ダイス${mdie}、修正${mmod >= 0? "+": ""}${mmod}）。`);
if (defender.side === FOE_SIDE) addShock(1, `${defender.name}が Gå på 突撃に崩れた`);
// 作品固有の特殊処理（例：崩れても退却しない兵科）がある場合はそちらで完結する
if (HOOKS.gapaBreakSpecial && HOOKS.gapaBreakSpecial(attacker, defender)) {
noteBreach();
checkVictory();
return;
}
retreat(defender, 2, attacker);
if (defender.alive && distance(attacker.col, attacker.row, defender.col, defender.row) === 1) {
resolveGapaMelee(attacker, defender, true);
}
noteBreach();
checkVictory();
return;
}
log(`　${defender.name} は踏みとどまった（士気判定ダイス${mdie}、修正${mmod >= 0? "+": ""}${mmod}）。白兵戦に突入する。`);
// 3) 斉射と白兵を一体化した攻撃
resolveGapaMelee(attacker, defender, false);
noteBreach();
checkVictory();
}
function resolveGapaMelee(attacker, defender, broken) {
const adj = facingAdjusted(attacker, defender);
const cohesion = gapaCohesion(attacker, defender);
const aStr = adj.aStr + (attacker.type === "pike"? 2: 1) + cohesion;
const dStr = Math.max(1, adj.dStr - 1 - (broken? 1: 0));
const ratio = aStr / dStr;
const die = GameRNG.die();
let [aLoss, dLoss, dRet] = CRT[crtColumn(ratio)][die - 1];
if (adj.aspect!== "front" && aLoss < 99) aLoss = Math.max(0, aLoss - 1);
if (adj.aspect === "rear") dRet += 1;
log(`⚔ ${sideLabel(attacker.side)}・${attacker.name}（戦力${aStr}${cohesion? "・結束+1": ""}）→ ${sideLabel(defender.side)}・${defender.name}（防御${dStr}）比${ratio.toFixed(1)}:1、ダイス${die}：攻-${aLoss === 99? "壊滅": aLoss} 守-${dLoss === 99? "壊滅": dLoss}${dRet? ` 守退却${dRet}`: ""}`);
fxCombat(defender, die, attacker, true);
applyLoss(defender, dLoss);
fxDamage(defender, dLoss);
if (defender.alive && dLoss >= 2) { addDisorder(defender, 1); fxWobble(defender); }
if (HOOKS.convertRetreat) dRet = HOOKS.convertRetreat(defender, dRet, attacker);
if (defender.alive && dRet) retreat(defender, dRet, attacker);
applyLoss(attacker, aLoss);
fxDamage(attacker, aLoss);
if (adj.aspect === "rear" && dLoss >= 1 && defender.side === FOE_SIDE && defender.alive) {
addShock(1, `${defender.name}が背面攻撃を受けた`);
}
}

// ---------- ロシア軍の弱い突撃（0.119） ----------
// ロシア歩兵にも横隊からの突撃を許可するが、Gå på とは違って弱い。
// 迎撃射撃・守備側の士気判定（白兵前の崩壊）はなく、動揺（ショック）も
// 一切蓄積しない。攻撃修正も +1 のみで、反動の乱れもない。その代わり、
// 突撃が実らなかった（守備側に損害も退却も与えられなかった）場合に
// 限り、攻撃側が隊形の乱れの判定を受ける。Gå på は従来どおり
// スウェーデン歩兵のみのまま変えない。
const CHARGE_BONUS = 1; // 突撃の攻撃修正（小さい修正。DESIGN-NOTES §25）
function isChargeUnit(u) { return u.side === FOE_SIDE && isInfantry(u); }
function canCharge(attacker, defender) {
if (!attacker ||!defender) return false;
if (!isChargeUnit(attacker)) return false;
if (attacker.attacked || (attacker.disorderTurns || 0) > 0) return false;
if (distance(attacker.col, attacker.row, defender.col, defender.row)!== 1) return false;
const dir = dirBetween(attacker.col, attacker.row, defender.col, defender.row);
// 突撃は横隊からのみ宣言できる（縦隊・方陣からは不可。Gå på と同じ前提）
return dir >= 0 && attacker.form === "line" && relOffset(attacker.face, dir) <= 1;
}
function resolveCharge(attacker, defender) {
OpLog.record("charge", { a: attacker.id, d: defender.id });
log(`🐎 ${sideLabel(attacker.side)}・${attacker.name} が突撃を宣言（→ ${defender.name}）。隊列を組んだまま銃剣で押し込む。`);
attacker.attacked = true;
const adj = facingAdjusted(attacker, defender);
const aStr = adj.aStr + CHARGE_BONUS;
const dStr = adj.dStr;
const ratio = aStr / dStr;
const die = GameRNG.die();
let [aLoss, dLoss, dRet] = CRT[crtColumn(ratio)][die - 1];
if (adj.aspect!== "front" && aLoss < 99) aLoss = Math.max(0, aLoss - 1);
if (adj.aspect === "rear") dRet += 1;
log(`⚔ ${sideLabel(attacker.side)}・${attacker.name}（戦力${aStr}・突撃+${CHARGE_BONUS}）→ ${sideLabel(defender.side)}・${defender.name}（防御${dStr}）比${ratio.toFixed(1)}:1、ダイス${die}：攻-${aLoss === 99? "壊滅": aLoss} 守-${dLoss === 99? "壊滅": dLoss}${dRet? ` 守退却${dRet}`: ""}`);
fxCombat(defender, die, attacker); // 0.117 の踏み込み・閃光がそのまま効く
applyLoss(defender, dLoss);
fxDamage(defender, dLoss);
if (defender.alive && dLoss >= 2) addDisorder(defender, 1); // 大損害で隊形が乱れる（通常白兵と同じ）
if (defender.alive && adj.aspect === "rear" && dLoss >= 1) addDisorder(defender, 1);
if (defender.alive && (dLoss >= 2 || (adj.aspect === "rear" && dLoss >= 1))) fxWobble(defender);
if (defender.alive && dRet) retreat(defender, dRet, attacker);
applyLoss(attacker, aLoss);
fxDamage(attacker, aLoss);
// 突撃の失敗判定：守備側に損害も退却も与えられなかった場合に限り、
// 攻撃側が隊形の乱れの判定を受ける（ダイス4以上で乱れ1）。損害を
// 与えた場合・退却させた場合は判定自体を行わない。
if (attacker.alive && dLoss === 0 && dRet === 0) {
const cDie = GameRNG.die();
if (cDie >= 4) {
addDisorder(attacker, 1);
fxWobble(attacker);
fxFloat(attacker, "乱れ", "#bcd8ff");
log(`　突撃は実らず、${attacker.name} の隊形が乱れた（失敗判定ダイス${cDie}）。`);
} else {
log(`　突撃は実らなかったが、${attacker.name} は隊形を保った（失敗判定ダイス${cDie}）。`);
}
}
noteBreach();
checkVictory();
}
function addShock(n, reason) {
if (SCENARIO.shockEnabled === false) return; // 動揺の仕組みを持たない作品では無効
state.shock += n;
log(`　${SCENARIO.shockLabel}の動揺が深まる（${reason}、動揺 ${state.shock}）。`);
}
function noteBreach() {
if (!state.breachNoted) {
const crossed = state.units.some(u => onMap(u) && u.side === "sweden" &&
isInfantry(u) && u.row <= SCENARIO.breachRow);
if (crossed) {
state.breachNoted = true;
if (HOOKS.onBreach) HOOKS.onBreach(); // 突破への反応は作品固有
}
}
if (HOOKS.noteBreachExtra) HOOKS.noteBreachExtra(); // 突破と独立の到達記録（退路遮断など）
}
function checkCollapse() {
const col = SCENARIO.collapse;
if (!col || state.collapse || state.shock < col.threshold) return;
const die = GameRNG.die();
if (die <= state.shock - col.offset) {
state.collapse = true;
log(col.text);
sfx("alarm");
updateStatus();
}
}
// 脱出の仕組み（退路・枠・条件）は作品ごとに異なるため GAME_HOOKS.escape
// が実装する。エンジン側は呼び出し口だけを持つ。
function tryEscape(unit) {
return HOOKS.escape ? HOOKS.escape.tryEscape(unit) : false;
}

// ---------- 勝敗 ----------
function countSide(side, pred) {
return state.units.filter(u => u.side === side && pred(u)).length;
}
const isCompany = u => isInfantry(u) || u.type === "cav";
// 勝利点の計算と点数判定は作品固有（GAME_HOOKS が実装する）
function victoryPoints() { return HOOKS.victoryPoints(); }
function judgeByPoints(prefix) { return HOOKS.judgeByPoints(prefix); }
function checkVictory() {
if (state.phase === "over") return true;
const karl = state.units.find(u => u.hq && u.side === "sweden");
if (karl &&!karl.alive) {
endGame(FOE_SIDE, SCENARIO.texts.hqDeath.title, SCENARIO.texts.hqDeath.text);
return true;
}
const foeComp = countSide(FOE_SIDE, u => onMap(u) && isCompany(u));
if (foeComp === 0) { judgeByPoints(SCENARIO.texts.foeGone); return true;}
const sweComp = countSide("sweden", u => onMap(u) && isCompany(u));
if (sweComp === 0) {
// 作品によっては直接の敗北ではなく点数判定に進む（フックがある場合）
if (HOOKS.onSweCompaniesGone) { HOOKS.onSweCompaniesGone(); return true; }
endGame(FOE_SIDE, SCENARIO.texts.sweGone.title, SCENARIO.texts.sweGone.text);
return true;
}
return false;
}

function judgeAtEnd() {
judgeByPoints(`${SCENARIO.maxTurns}ターン終了。`);
}
function endGame(winner, baseTitle, text, pres) {
OpLog.record("end", { winner, title: baseTitle });
state.phase = "over";
state.winner = winner;
const title = winner === "draw"? baseTitle:
`${winner === state.player? "勝利": "敗北"} ― ${baseTitle}`;
document.getElementById("end-title").textContent = title;
document.getElementById("end-text").textContent = text;
document.getElementById("end-overlay").classList.remove("hidden");
// 演出拡張（任意・表示専用）： SCENARIO.presentation を持ち、呼び出し側が
// pres（{ band, level, special }）を渡した作品だけが対象。band は作品側の
// 判定帯キー、level はプレイヤー視点の判定帯（-3..3）。演出の選択は
// 勝者・帯・最終状態から決定的に導かれ、判定には一切使わない。
// pres の無い作品・呼び出しは従来表示のまま（フォールバック）。
const presOn = !!(SCENARIO.presentation && pres);
clearEndPresentation();
endStormHold = presOn && (!!pres.special || (typeof pres.level === "number" && pres.level <= 0));
if (presOn) renderEndPresentation(winner, pres);
if (presOn) endPresentationSound(winner, pres);
// 終了の軍楽：勝者の軍の行進曲を1回流す（勝敗ジングルの代わり）。
// 引き分けでは軍楽は流さず、従来どおりの敗北ジングルのみ。
else if (winner === "draw") sfx("lose");
else sfx("music", winner);
log(`■ ${baseTitle}：${text}`);
updateStatus();
draw();
}

// ---------- 終了画面の演出拡張（表示専用） ----------
// 終了時の吹雪を残すかどうか（敗北・引き分けの結末で風雪を長く残す）。
// state には入れない（盤面ハッシュに影響させないためのモジュール変数）。
let endStormHold = false;
function endCardEl() {
try { return document.querySelector("#end-overlay .card"); } catch (e) { return null; }
}
function clearEndPresentation() {
try {
const old = document.getElementById("end-presentation");
if (old && old.remove) old.remove();
const card = endCardEl();
if (card) { card.classList.remove("pres-dark"); card.classList.remove("pres-bright"); }
} catch (e) { /* 演出の後始末の失敗は無視する */ }
}
// 終了時点のユニット最終状態からの表示専用の集計（判定には使わない）。
// 壊滅した大隊・戦隊（砲兵と将軍単独の大隊は除く）、戦死した将軍、
// 失った砲兵隊、脱出に成功したユニット数を陣営ごとに数える。
function endSideAggregate(side) {
const groups = new Map();
for (const u of state.units) {
if (u.side !== side || !u.bn || u.type === "gen" || u.type === "art") continue;
if (!groups.has(u.bn)) groups.set(u.bn, []);
groups.get(u.bn).push(u);
}
const destroyed = [], destroyedReps = [];
for (const us of groups.values()) {
if (us.length && us.every(u => !u.alive && !u.escaped)) {
const rep = us.find(u => u.type === "cmd") || us[0];
destroyed.push(rep.bnName || rep.name);
destroyedReps.push(rep);
}
}
const deadGenerals = state.units.filter(u => u.side === side &&
(u.type === "gen" || u.general || u.hq) && !u.alive && !u.escaped).map(u => u.name);
const artLost = state.units.filter(u => u.side === side && u.type === "art" && !u.alive && !u.escaped).length;
const escaped = state.units.filter(u => u.side === side && u.escaped).length;
return { destroyed, destroyedReps, deadGenerals, artLost, escaped };
}
function endSideReportEl(side, agg) {
const div = document.createElement("div");
div.className = "end-pres-side";
const h = document.createElement("h4");
h.textContent = sideLabel(side);
div.appendChild(h);
const ul = document.createElement("ul");
const items = [];
if (agg.destroyed.length) items.push(`壊滅した大隊・戦隊： ${agg.destroyed.join("、")}`);
if (agg.deadGenerals.length) items.push(`戦死した将軍： ${agg.deadGenerals.join("、")}`);
if (agg.artLost) items.push(`失った砲兵隊： ${agg.artLost}隊`);
if (agg.escaped) items.push(`脱出に成功： ${agg.escaped}ユニット`);
if (!items.length) items.push("壊滅した大隊はない");
for (const t of items) {
const li = document.createElement("li");
li.textContent = t;
ul.appendChild(li);
}
div.appendChild(ul);
return div;
}
// 失われた連隊旗：壊滅した大隊の旗を、既存の決定的な旗生成で小さく並べる
function endFlagsEl(aggs) {
const rows = [];
for (const side of ["sweden", FOE_SIDE]) {
const agg = aggs[side];
if (!agg || !agg.destroyedReps.length) continue;
const row = document.createElement("div");
row.className = "end-pres-flags";
const lab = document.createElement("span");
lab.textContent = `${sideLabel(side)}の失った連隊旗 ${agg.destroyedReps.length}旒： `;
row.appendChild(lab);
for (const rep of agg.destroyedReps) {
const cv = document.createElement("canvas");
cv.width = 30;
cv.height = 19;
cv.className = "end-pres-flag";
if (cv.setAttribute) cv.setAttribute("title", rep.bnName || rep.name);
row.appendChild(cv);
try {
const c2 = cv.getContext("2d");
if (c2) drawFlagCloth(c2, 0, 0, 30, 19, flagSpec(rep), flagKeyOf(rep));
} catch (e) { /* 旗の描画失敗は無視する */ }
}
rows.push(row);
}
if (!rows.length) return null;
const wrap = document.createElement("div");
for (const r of rows) wrap.appendChild(r);
return wrap;
}
// 戦報：終了時の実データから自動生成する表示専用の集計表。
// 作品固有の特記（捕虜・鹵獲砲など）は GAME_HOOKS.endReport が行を返す。
function buildEndReportEl(P) {
const wrap = document.createElement("div");
wrap.className = "end-pres-report";
const h = document.createElement("h3");
h.textContent = P.reportTitle || "戦報";
wrap.appendChild(h);
const aggs = {};
for (const side of ["sweden", FOE_SIDE]) aggs[side] = endSideAggregate(side);
const cols = document.createElement("div");
cols.className = "end-pres-cols";
for (const side of ["sweden", FOE_SIDE]) cols.appendChild(endSideReportEl(side, aggs[side]));
wrap.appendChild(cols);
const flags = endFlagsEl(aggs);
if (flags) wrap.appendChild(flags);
if (HOOKS.endReport) {
const lines = HOOKS.endReport() || [];
for (const line of lines) {
const p = document.createElement("p");
p.className = "end-pres-note";
p.textContent = line;
wrap.appendChild(p);
}
}
return wrap;
}
function renderEndPresentation(winner, pres) {
try {
const P = SCENARIO.presentation;
const band = (pres.special ? P.special : null) || (P.bands && P.bands[pres.band]) || null;
const card = endCardEl();
const host = card || document.getElementById("end-overlay");
if (!host) return;
const lv = typeof pres.level === "number" ? pres.level : 0;
// 画面の基調：決定的勝利は明るく、大敗・特殊終了は暗く
if (card) {
if (pres.special || lv <= -2) card.classList.add("pres-dark");
else if (lv >= 3) card.classList.add("pres-bright");
}
const box = document.createElement("div");
box.id = "end-presentation";
box.className = "end-pres";
if (band && band.image) {
const img = document.createElement("img");
img.className = "end-pres-img" + ((lv >= 3 || lv <= -3 || pres.special) ? " big" : "");
img.src = band.image;
img.alt = band.imageAlt || "";
box.appendChild(img);
}
if (band && band.voice) {
const vk = state.player === "sweden" ? "sweden" : state.player === FOE_SIDE ? "foe" :
(winner === FOE_SIDE ? "foe" : "sweden");
const vtext = typeof band.voice === "string" ? band.voice : band.voice[vk];
if (vtext) {
const vp = document.createElement("p");
vp.className = "end-pres-voice";
vp.textContent = vtext;
box.appendChild(vp);
}
}
box.appendChild(buildEndReportEl(P));
if (band && band.history) {
const hp = document.createElement("p");
hp.className = "end-pres-history";
hp.textContent = "史実では ― " + band.history;
box.appendChild(hp);
}
if (band && band.epilogue) {
const ed = document.createElement("div");
ed.className = "end-pres-epilogue";
const eh = document.createElement("h3");
eh.textContent = "その後";
const ep = document.createElement("p");
ep.textContent = band.epilogue;
ed.appendChild(eh);
ed.appendChild(ep);
box.appendChild(ed);
}
const again = document.getElementById("again");
if (card && again && card.insertBefore) card.insertBefore(box, again);
else host.appendChild(box);
} catch (e) { /* 演出の描画失敗で対局終了を妨げない */ }
}
// 終了演出の音：判定帯（プレイヤー視点）で出し分ける
function endPresentationSound(winner, pres) {
const lv = typeof pres.level === "number" ? pres.level : 0;
if (pres.special || lv <= -3) { sfx("bell"); return; }
if (lv === -2) { presMusicShort(winner, 3.2); sfx("bell", 3.4); return; }
if (lv === -1) { presMusicShort(winner, 5); return; }
if (lv === 0) { sfx("distantDrums"); return; }
if (lv === 1) { presMusicShort(winner, 6.5); return; }
sfx("music", winner);
if (lv >= 3) sfx("cheer", 0.7);
}
function presMusicShort(side, sec) {
try {
if (typeof Snd !== "undefined" && Snd && typeof Snd.musicShort === "function") {
Snd.musicShort(side, sec);
return;
}
} catch (e) { /* 短縮版が使えなければ通常の軍楽に落とす */ }
sfx("music", side);
}

// ---------- AI難易度（0.16） ----------
// 難易度は「判断の質」だけで差を付ける。戦力・ダイス・ルール数値には
// 一切手を入れない。
// - C（やさしい）: 現行AIそのまま。新しい判断は一切通らない（回帰基準）。
// - B（ふつう）: 展開タイミングを戦闘敵との距離・脅威で判断し、縦隊の
//   まま接敵圏に止まらず、大隊の攻撃を一点に結束させる。
// - A（つよい）: B の全てに加え、火力集中・損害部隊の温存・砲兵の縦隊
//   狙い・予備の温存を行う。
// AI_LEVEL は陣営別の実効難易度。開始画面の選択は AI が担当する側に
// 適用される（両陣営に同じ値を入れる。プレイヤー側は AI が動かさない）。
// ヘッドレス検証では陣営ごとに直接設定できる（UIには出さない）。
const AI_LEVEL = { sweden: "B" };
AI_LEVEL[FOE_SIDE] = "B";
const AI_LEVEL_NAMES = { A: "A（つよい）", B: "B（ふつう）", C: "C（やさしい）" };
const DIFFICULTY_LS_KEY = SCENARIO.lsPrefix + ".difficulty";
function aiLevel(side) { return AI_LEVEL[side] || "B";}
function aiSmart(side) { return aiLevel(side)!== "C";} // B以上
function aiExpert(side) { return aiLevel(side) === "A";} // Aのみ
// 戦闘に参加できる敵（歩兵・騎兵中隊）の中での最近接。指揮官や後方の
// 砲兵だけを見て展開・接近の判断を誤らないために使う（B以上の判断用）。
function nearestCombatFoe(u) {
return nearestFoe(u, v => isCompany(v));
}
function combatFoeDist(u) {
const cf = nearestCombatFoe(u);
return cf? distance(u.col, u.row, cf.col, cf.row): 99;
}
// 難易度Aの予備（スウェーデン軍。指定は initGame で state.aiReserveBn に
// 入る）の解放条件: 突破口が開く（自軍中隊が築城線を越える）か、終盤
// （16ターン目以降）か、ロシア軍の総崩れが始まったら温存を解く。
// 解放前でも、味方中隊が築城線そのもの（breachRow+2 以北）に達していれ
// ば予備は第二波として投入される。
function aiReserveReleased() {
if (HOOKS.reserveReleased) return HOOKS.reserveReleased(); // 解放条件は作品固有の場合
if (state.collapse) return true;
if (state.turn >= 16) return true;
return state.units.some(v => onMap(v) && v.side === "sweden" &&
isCompany(v) && v.row <= SCENARIO.breachRow + 2);
}
function isAiReserve(u) {
return u.side === "sweden" &&!!state.aiReserveBn &&
u.bn === state.aiReserveBn && isInfantry(u);
}

// ---------- AI（両軍共用ドライバ） ----------
// ロシア戦列ヘックス（第1線の担当ヘックス）→ 担当中隊ID の表（initGameで構築）
let LINE_POST_OWNER = new Map();
// リプレイ用：AI 活性化の前後で対象ユニットの状態を記録列に同期する
// ためのタプル。作品固有フック（aiCavSpecial 等）が操作として記録され
// ない形でユニットを書き換える（後退時の向き固定、盤外への離脱など）
// ため、活性化の終わりに結果をそのまま記録し、再生側はそれに合わせる。
function unitSyncTuple(u) {
return [u.col, u.row, u.face, u.str, u.alive ? 1 : 0, u.escaped ? 1 : 0,
u.form, u.disorderTurns || 0, u.mpLeft, u.moved ? 1 : 0, u.attacked ? 1 : 0,
u.chargeDist || 0, u.withdrew ? 1 : 0, u.fled ? 1 : 0];
}
function aiTakeTurn(side, done) {
const actors = state.units.filter(u => onMap(u) && u.side === side);
let i = 0;
const step = () => {
if (state.phase === "over") { done(); return;}
if (i >= actors.length) { done(); return;}
const u = actors[i++];
if (onMap(u)) {
const pc = u.col, pr = u.row;
aiActivate(u);
OpLog.record("sync", { u: u.id, s: unitSyncTuple(u) });
if (onMap(u) && (u.col!== pc || u.row!== pr)) sfx("step");
}
draw();
if (checkVictory()) { done(); return;}
setTimeout(step, 25);
};
step();
}
function bestAttackTarget(u) {
const foeSide = enemyOf(u);
const foes = state.units.filter(v => onMap(v) && v.side === foeSide &&
u.type!== "art" && canMelee(u, v)); // 縦隊の歩兵も白兵可（0.18。戦闘力半分は facingAdjusted に反映済み）
if (!foes.length) return null;
let best = null, bestScore = -Infinity;
const expert = aiExpert(u.side);
for (const v of foes) {
const { aStr, dStr} = facingAdjusted(u, v);
let score = aStr / dStr;
if (expert) {
// 難易度A・火力集中: 既に損害を受けている敵、隊形の乱れた敵、
// とどめを刺せる敵を優先し、火力を分散させない。
score += 0.10 * (v.maxStr - v.str) + ((v.disorderTurns || 0) > 0? 0.30: 0) +
(v.str <= 2? 0.25: 0);
}
if (score > bestScore) { bestScore = score; best = v;}
}
return best;
}
function bestFireTarget(u) {
const foeSide = enemyOf(u);
const foes = state.units.filter(v => onMap(v) && v.side === foeSide && canFire(u, v));
if (!foes.length) return null;
let best = null, bestScore = -Infinity;
const expert = aiExpert(u.side);
for (const v of foes) {
let score = fireStrength(u, v) / defenseStrength(v) + (v.str <= 2? 0.2: 0);
if (expert) {
// 難易度A・火力集中（射撃版）: 損害・混乱している敵に斉射を集める。
score += 0.08 * (v.maxStr - v.str) + ((v.disorderTurns || 0) > 0? 0.25: 0);
}
if (score > bestScore) { bestScore = score; best = v;}
}
return best;
}
function fireRatioOf(u, v) { return fireStrength(u, v) / defenseStrength(v);}
function bestGapaTarget(u) {
if (u.side!== "sweden" ||!isInfantry(u) || (u.disorderTurns || 0) > 0 || u.str <= 2) return null;
const foes = state.units.filter(v => onMap(v) && v.side === FOE_SIDE && canGapa(u, v));
if (!foes.length) return null;
let best = null, bestScore = -Infinity;
for (const v of foes) {
const adj = facingAdjusted(u, v);
const gapaRatio = (adj.aStr + (u.type === "pike"? 2: 1) + gapaCohesion(u, v)) / Math.max(1, adj.dStr - 1);
const tempting = v.guard || v.hq || v.str <= 3 || adj.aspect!== "front" || v.quality === 0 ||
// 難易度A: 損害・混乱した敵への突撃も「妙味あり」とみなす（火力集中）
(aiExpert(u.side) && (v.str < v.maxStr || (v.disorderTurns || 0) > 0));
const need = tempting? 0.85: 1.2;
const score = gapaRatio - need;
if (gapaRatio >= need && score > bestScore) { bestScore = score; best = v;}
}
return best;
}
// ロシア軍AIの弱い突撃の目標選定（0.119）。歩兵は保塁・戦線を死守する
// 方針と矛盾しないよう、使う条件は控えめにする：有利な間合いでなければ
// 突撃せず、側背面・弱った敵・乱れた敵は「妙味あり」として敷居を下げる。
// 難易度Aはやや積極的、Cはさらに慎重（判断の質のみの差）。
function bestChargeTarget(u) {
if (!isChargeUnit(u) || (u.disorderTurns || 0) > 0 || u.str <= 2) return null;
const foes = state.units.filter(v => onMap(v) && v.side === "sweden" && canCharge(u, v));
if (!foes.length) return null;
let best = null, bestScore = -Infinity;
for (const v of foes) {
const adj = facingAdjusted(u, v);
const ratio = (adj.aStr + CHARGE_BONUS) / adj.dStr;
const tempting = adj.aspect!== "front" || v.str <= 2 || (v.disorderTurns || 0) > 0;
let need = tempting? 1.2: 1.6;
if (aiExpert(u.side)) need -= 0.2;
if (!aiSmart(u.side)) need += 0.4;
const score = ratio - need;
if (ratio >= need && score > bestScore) { bestScore = score; best = v;}
}
return best;
}
function effectiveRatio(u, v) {
const { aStr, dStr} = facingAdjusted(u, v);
return aStr / dStr;
}
function bestBombardTarget(u) {
const foeSide = enemyOf(u);
const foes = state.units.filter(v => onMap(v) && v.side === foeSide && canBombard(u, v));
if (!foes.length) return null;
const adjDef = (v) => {
const asp = aspectOfOffset(relOffset(v.face, sectorDir(v.col, v.row, u.col, u.row)));
return defenseStrength(v) - (asp === "flank"? 1: asp === "rear"? 2: 0);
};
const expert = aiExpert(u.side);
foes.sort((a, b) => {
if (expert) {
// 難易度A: 展開前の敵縦隊（歩兵）を最優先で狙う。同区分内では従来
// どおり守備の薄い順。
const ca = (isInfantry(a) && a.form === "column")? 0: 1;
const cb = (isInfantry(b) && b.form === "column")? 0: 1;
if (ca!== cb) return ca - cb;
}
return adjDef(a) - adjDef(b);
});
return foes[0];
}
function nearestFoe(u, pred) {
const foeSide = enemyOf(u);
const foes = state.units.filter(v => onMap(v) && v.side === foeSide && (!pred || pred(v)));
if (!foes.length) return null;
foes.sort((a, b) => distance(u.col, u.row, a.col, a.row) - distance(u.col, u.row, b.col, b.row));
return foes[0];
}
// AIの方陣判断（両軍共通）: 敵騎兵が近接圏内（3ヘックス以内）にいれば方陣を
// 取り、脅威が去れば（4ヘックス以内に敵騎兵がいない）元の隊形に戻る。隊形
// 変更は移動力が最大のときだけ可能なため、判断は活性化の冒頭に限られる。
// 戻り値が true のとき、その活性化は隊形変更で移動力を使い切ったものとして、
// 移動以外の行動（その場での攻撃）だけを行う。
function aiSquareDecision(u) {
const cav = nearestFoe(u, v => v.type === "cav");
const cavDist = cav? distance(u.col, u.row, cav.col, cav.row): 99;
if (u.form === "square") {
if (cavDist > 4 && !u.attacked) { setForm(u, u.type === "pike"? "column": "line"); return true;}
return false; // 方陣を維持する（移動力0のため移動は空転し、その場の攻撃は可能）
}
if (cavDist <= 3 && canChangeForm(u)) { setForm(u, "square"); return u.form === "square";}
return false;
}
function aiActivate(u) {
if (u.side === FOE_SIDE && state.collapse && !(HOOKS.escape && HOOKS.escape.routBlocked && HOOKS.escape.routBlocked())) { aiRout(u); return;}
if (isInfantry(u) && aiSquareDecision(u)) {
tryAttackInPlace(u, true);
return;
}
if (u.type === "art") aiActivateArt(u);
else if (u.type === "cmd" || u.type === "gen") aiActivateLeader(u);
else if (u.type === "cav") aiActivateCav(u);
else if (u.side === FOE_SIDE) aiActivateRusHoldInf(u);
else aiActivateSweInf(u);
// 向きの規律: ロシア軍（騎兵を除く）は距離を問わず最も近い脅威を向き続ける
if (onMap(u)) aiFaceNearest(u, (u.side === FOE_SIDE && u.type!== "cav")? 99: 4);
}
// 近くの敵に正面（正面ペア）を向ける。軸は敵の方位に最も近い頂点方向を選ぶため、
// 2方向の敵の間を向くこともできる。
function aiFaceNearest(u, maxDist) {
if (u.attacked) return;
const foe = nearestFoe(u);
if (!foe ||!onMap(foe)) return;
if (distance(u.col, u.row, foe.col, foe.row) > maxDist) return;
const want = desiredFace(u.col, u.row, foe.col, foe.row);
let guard = 0;
while (u.face!== want && guard++ < 3) {
const diff = (want - u.face + 6) % 6;
const dir = diff <= 3? 1: -1;
if (!rotateUnit(u, dir)) break;
}
}
function moveToward(u, goalFn, opts) {
const reach = computeReachable(u, opts && opts.flee);
let best = null, bestScore = Infinity, bestEntry = null;
const curScore = goalFn(u.col, u.row);
for (const [k, entry] of reach.entries()) {
const [c, r] = k.split(",").map(Number);
let s = goalFn(c, r);
if (opts && opts.aspect && u.type!== "art") {
for (const v of state.units) {
if (!onMap(v) || v.side === u.side) continue;
if (distance(c, r, v.col, v.row)!== 1) continue;
const asp = aspectOfOffset(relOffset(v.face, dirBetween(v.col, v.row, c, r)));
if (asp === "rear") s -= 30;
else if (asp === "flank") s -= 15;
}
}
if (s < bestScore) { bestScore = s; best = [c, r]; bestEntry = entry;}
}
if (best && bestScore < curScore) {
OpLog.record("move", { u: u.id, to: [best[0], best[1]] });
u.col = best[0]; u.row = best[1];
u.face = bestEntry.face;
u.mpLeft -= bestEntry.cost;
u.moved = u.mpLeft < maxMpOf(u);
u.chargeDist = (u.chargeDist || 0) + (bestEntry.steps || 0);
bumpOcc();
}
}
// AIの隊形変更（隊形変更ルール＝移動力が最大のときだけ可・変更で全消費）
function aiSetForm(u, form) {
setForm(u, form);
}
// その場での攻撃行動（特殊突撃→白兵→射撃）。実行したら true。
// 特殊突撃は軍で異なり、スウェーデン歩兵は Gå på、ロシア歩兵は弱い突撃
// （0.119）。どちらも対象外の軍では目標選定が null を返す。
function tryAttackInPlace(u, allowGapa) {
if (u.attacked ||!onMap(u)) return false;
if (allowGapa) {
const g = bestGapaTarget(u);
if (g) { resolveGapa(u, g); return true;}
const c = bestChargeTarget(u);
if (c) { resolveCharge(u, c); return true;}
}
const foe = bestAttackTarget(u);
if (foe && effectiveRatio(u, foe) >= 0.9) { resolveCombat(u, foe); return true;}
if (u.type === "mus") {
const ft = bestFireTarget(u);
if (ft && fireRatioOf(u, ft) >= 0.55) { resolveFire(u, ft); return true;}
}
return false;
}

// ---------- 砲兵AI ----------
function aiActivateArt(u) {
const foe = bestBombardTarget(u);
if (foe) { resolveBombard(u, foe); return;}
if (u.side === "sweden" && SCENARIO.artGoal) {
// 砲兵は作品ごとの砲撃位置（SCENARIO.artGoal）を目指し、射程に線を捉える
moveToward(u, (c, r) => {
let s = distance(c, r, SCENARIO.artGoal.col, SCENARIO.artGoal.row) * 10;
if (SCENARIO.artGoal.hillBonus && SCENARIO.map[r][c] === "h") s -= SCENARIO.artGoal.hillBonus;
return s;
});
const foe2 = bestBombardTarget(u);
if (foe2) { resolveBombard(u, foe2); return;}
} else {
// ロシア砲兵は動かず、最も近い脅威へ旋回して砲撃を試みる（攻城砲は要塞向きから転換）
aiFaceNearest(u, 12);
const foe3 = bestBombardTarget(u);
if (foe3) resolveBombard(u, foe3);
}
}

// ---------- 指揮官AI（大隊長・将軍） ----------
function centroidOf(units) {
if (!units.length) return null;
const c = units.reduce((a, u) => a + u.col, 0) / units.length;
const r = units.reduce((a, u) => a + u.row, 0) / units.length;
return { col: Math.round(c), row: Math.round(r)};
}
function aiActivateLeader(u) {
// ド・クロワ: 敵が迫れば橋方面（上部左）へ下がる
if (u.hq && u.side === FOE_SIDE) {
const threat = state.units.some(v => onMap(v) && v.side === "sweden" &&
distance(u.col, u.row, v.col, v.row) <= 3);
if (threat) {
moveToward(u, (c, r) => distance(c, r, SCENARIO.hqRefuge.col, SCENARIO.hqRefuge.row) * 100 + terrainAt(c, r).cost -
state.units.filter(v => onMap(v) && v.side === "sweden" && distance(c, r, v.col, v.row) === 1).length * 60);
}
const foeH = bestAttackTarget(u);
if (foeH && effectiveRatio(u, foeH) >= 1.2) resolveCombat(u, foeH);
return;
}
// カール12世: 歩兵の重心に付き従うが、敵に隣接する位置は避ける
if (u.hq && u.side === "sweden") {
const inf = state.units.filter(v => onMap(v) && v.side === "sweden" && isInfantry(v));
const ctr = centroidOf(inf);
if (ctr) {
const gp = { col: ctr.col, row: Math.min(SCENARIO.rows - 1, ctr.row + 2) }; // 重心の少し後方に付く
if (distance(u.col, u.row, gp.col, gp.row) > 2) {
moveToward(u, (c, r) => {
let s = distance(c, r, gp.col, gp.row) * 100 + terrainAt(c, r).cost;
s += state.units.filter(v => onMap(v) && v.side === FOE_SIDE && distance(c, r, v.col, v.row) === 1).length * 10000; // 敵隣接は絶対に避ける
s += state.units.filter(v => onMap(v) && v.side === FOE_SIDE && distance(c, r, v.col, v.row) <= 2).length * 40;
return s;
});
}
}
const foeK = bestAttackTarget(u);
if (foeK && effectiveRatio(u, foeK) >= 1.3) resolveCombat(u, foeK);
return;
}
// 大隊長: 自大隊の中隊の重心に付く
if (u.type === "cmd" && u.bn) {
const companies = state.units.filter(v => onMap(v) && v.bn === u.bn && isInfantry(v));
const ctr = centroidOf(companies);
if (ctr && distance(u.col, u.row, ctr.col, ctr.row) > 2) {
moveToward(u, (c, r) => {
let s = distance(c, r, ctr.col, ctr.row) * 100 + terrainAt(c, r).cost;
s += state.units.filter(v => onMap(v) && v.side!== u.side && distance(c, r, v.col, v.row) === 1).length * 50;
return s;
});
}
return;
}
// 将軍: 担当翼の歩兵の重心に付く（自位置に近い中隊群）
const near = state.units.filter(v => onMap(v) && v.side === u.side && isInfantry(v))
.sort((a, b) => distance(u.col, u.row, a.col, a.row) - distance(u.col, u.row, b.col, b.row))
.slice(0, 8);
const ctr2 = centroidOf(near);
if (ctr2 && distance(u.col, u.row, ctr2.col, ctr2.row) > 3) {
moveToward(u, (c, r) => {
let s = distance(c, r, ctr2.col, ctr2.row) * 100 + terrainAt(c, r).cost;
s += state.units.filter(v => onMap(v) && v.side!== u.side && distance(c, r, v.col, v.row) === 1).length * 50;
return s;
});
}
}

// ---------- 騎兵AI ----------
function aiActivateCav(u) {
// 難易度A: 半数以上の損害を受けた騎兵は突撃させず温存する。その場で
// 有利に戦える相手にだけ当たる。
if (aiExpert(u.side) && u.str * 2 <= u.maxStr) {
const foeW = bestAttackTarget(u);
if (foeW && effectiveRatio(u, foeW) >= 0.9) resolveCombat(u, foeW);
return;
}
// 作品固有の騎兵行動（退路の封鎖・両翼包囲など）。処理したら true を返す
if (HOOKS.aiCavSpecial && HOOKS.aiCavSpecial(u)) return;
// その他の騎兵: 最も近い敵へ（目標選定は作品固有フックで差し替え可能）
const target = HOOKS.aiCavTarget ? HOOKS.aiCavTarget(u) : nearestFoe(u);
if (target && distance(u.col, u.row, target.col, target.row) > 1) {
moveToward(u, (c, r) => {
let s = distance(c, r, target.col, target.row) * 100 + terrainAt(c, r).cost - terrainAt(c, r).def * 2;
if (distance(c, r, target.col, target.row) > 1 && inEnemyZoc(c, r, u.side)) s += 15;
return s;
}, { aspect: true});
}
const foe = bestAttackTarget(u);
if (foe && effectiveRatio(u, foe) >= 0.9) resolveCombat(u, foe);
}

// ---------- ロシア歩兵AI（保塁死守） ----------
// 方針（第10版で全面変更）: 環状築城線を守ることに徹し、堡塁から出ない。
// 従来の予備AIは脅威へ前進して側背を晒し、パイクに崩されやすかった。
// - 担当ヘックス（初期配置）を離れないのが原則。退却させられたら担当へ戻る。
// - 戦列（第1線＝guard 中隊の担当ヘックス）に欠けができたら、最も近い予備
//   中隊が埋める。予備は戦列の後方（自らの担当）で待機し、前へは出ない。
// - 反撃は、堡塁線の内側（突破線 breachRow より内側）に入った敵に対して
//   だけ行い、線の外（南側）へは追撃しない。
// - その場の射撃・隣接白兵は通常どおり行う（前進はしない）。
// - 移動は縦隊・守備は横隊（第11版）: 担当ヘックスから遠く離れた歩兵は
//   縦隊で移動し、担当ヘックスに着いたら横隊に展開してから射撃する。
// 欠け埋めの申し送り（どの予備がどの欠けに向かっているか）を掃除する
function pruneGapClaims() {
for (const k of Object.keys(state.gapClaims)) {
const claimer = state.units.find(v => v.id === state.gapClaims[k]);
const [c, r] = k.split(",").map(Number);
if (!claimer ||!onMap(claimer) || (claimer.col === c && claimer.row === r)) delete state.gapClaims[k];
}
}
// この中隊が守るべきヘックスを返す。第1線は自らの担当。予備は、戦列に
// 欠けがあればそのヘックス、なければ自らの待機位置（初期配置）。
function rusPostFor(u) {
if (u.guard) return [u.postCol, u.postRow];
pruneGapClaims();
for (const k of Object.keys(state.gapClaims)) {
if (state.gapClaims[k] === u.id) { const [c, r] = k.split(",").map(Number); return [c, r];}
}
// 既に欠けを埋めて立っている場合は、そこを担当とする
const here = LINE_POST_OWNER.get(key(u.col, u.row));
if (here && here!== u.id) return [u.col, u.row];
let best = null, bestD = Infinity, bestEff = Infinity;
const expertRus = aiExpert(FOE_SIDE);
for (const [k, ownerId] of LINE_POST_OWNER) {
const owner = state.units.find(v => v.id === ownerId);
const [c, r] = k.split(",").map(Number);
if (owner && onMap(owner)) {
// 担当者が健在なら（退却中でも）原則は自力で戻る。ただし難易度Aでは、
// 担当者が担当ヘックスから4ヘックス以上弾き飛ばされている場合は
// 「欠け」とみなして先に埋める（戻るまでの間に突破されるため）。
if (!(expertRus && distance(owner.col, owner.row, c, r) > 3)) continue;
}
if (unitAt(c, r)) continue; // 誰かが立っている
if (state.gapClaims[k]) continue; // 別の予備が向かっている
const d = distance(u.col, u.row, c, r);
// 難易度A: 敵中隊が迫っている欠け（2ヘックス以内）を優先して埋める。
// 静かな区画の欠けより、突破されつつある欠けが先（優先度の比較だけに
// 使う実効距離。bestD は実距離を保持する）。
let eff = d;
if (expertRus && state.units.some(v => onMap(v) && v.side === "sweden" &&
isCompany(v) && distance(c, r, v.col, v.row) <= 2)) eff -= 3;
if (eff < bestEff) { bestEff = eff; bestD = d; best = k; }
}
if (best) {
const [gc, gr] = best.split(",").map(Number);
// 難易度A: 近衛予備（精鋭の予備大隊）と損害を受けた予備は「最後の
// 予備」として温存する。ただし、その欠けを健在な通常予備がほぼ同じ
// 近さ（+2ヘックス以内）で埋められる場合にだけ譲る。自分が最も近い
// なら温存より穴埋めを優先する（譲りすぎると欠けが開くため、実測で
// 確認してこの形にした）。
if (aiExpert(FOE_SIDE) &&!state.collapse && (u.quality === 2 || u.str * 2 <= u.maxStr)) {
const altNear = state.units.some(v => onMap(v) && v!== u && v.side === FOE_SIDE &&
!v.guard && isCompany(v) && v.quality!== 2 && v.str * 2 > v.maxStr &&
!Object.values(state.gapClaims).includes(v.id) &&
distance(v.col, v.row, gc, gr) <= bestD + 2);
if (altNear) return [u.postCol, u.postRow];
}
state.gapClaims[best] = u.id;
return [gc, gr];
}
return [u.postCol, u.postRow];
}
function aiActivateRusHoldInf(u) {
if (u.guard) aiFaceNearest(u, 99); // 第1線は常に最も近い脅威を向く
// 第11版: 移動は縦隊・守備は横隊。担当ヘックスに着いた縦隊の歩兵は
// 横隊に展開してから射撃する（隊形変更は移動力を全て使うため、展開は
// 移動の次の活性化になる）。担当から遠い横隊の歩兵は、まず縦隊に
// 変わってから移動する（変更した活性化は移動できない）。
const post0 = rusPostFor(u);
const atPost = post0 && u.col === post0[0] && u.row === post0[1];
if (u.form === "column") {
if (atPost) {
aiSetForm(u, "line");
tryAttackInPlace(u, true); // 展開後の攻撃（横隊なので隣接白兵・弱い突撃も可）
return;
}
// B以上: 担当ヘックスの手前でも、戦闘敵（中隊・騎兵）が3ヘックス以内に
// 迫れば、その場で横隊に展開して迎え撃つ（脅威での展開判断）。
if (aiSmart(u.side) && combatFoeDist(u) <= 3) {
aiSetForm(u, "line");
tryAttackInPlace(u, true);
return;
}
// 移動中はそのまま担当ヘックスへ向かう（下の処理に任せる。0.18で
// 縦隊でも戦闘は可能になったが戦闘力は半分。担当への移動を優先する）
} else if (u.form === "line" && post0 &&!atPost &&
distance(u.col, u.row, post0[0], post0[1]) >= 4 &&!bestAttackTarget(u)) {
aiSetForm(u, "column");
return;
}
// 内側に入った敵への反撃: 隣接する敵がいない場合に限り、近い内側の敵へ
// 寄って迎え撃つ。移動先は築城線の外（南側、14行以南）には出ない。
// 難易度Aでは、最も近い侵入者ではなく最も損害の大きい侵入者を狙う
// （とどめを刺して勝利点に変える。火力集中の移動版）。
let inside = null;
if (aiExpert(u.side)) {
const cands = state.units.filter(v => onMap(v) && v.side!== u.side &&
isCompany(v) && v.row <= SCENARIO.breachRow);
cands.sort((a, b) => (a.str - b.str) ||
(distance(u.col, u.row, a.col, a.row) - distance(u.col, u.row, b.col, b.row)));
inside = cands[0] || null;
} else {
inside = nearestFoe(u, v => isCompany(v) && v.row <= SCENARIO.breachRow);
}
if (inside &&!bestAttackTarget(u)) {
const dIn = distance(u.col, u.row, inside.col, inside.row);
// 難易度A: 半数以上の損害を受けた中隊は反撃に出さず温存する
if (dIn > 1 && dIn <= 6 &&!(aiExpert(u.side) && u.str * 2 <= u.maxStr)) {
moveToward(u, (c, r) => {
let s = distance(c, r, inside.col, inside.row) * 100 + terrainAt(c, r).cost;
if (r > SCENARIO.holdLimitRow) s += 10000;
return s;
});
}
}
if (tryAttackInPlace(u, true)) return;
// 担当ヘックスへ戻る（退却させられた場合・欠け埋めの移動）
const post = rusPostFor(u);
if (post && (u.col!== post[0] || u.row!== post[1])) {
moveToward(u, (c, r) => distance(c, r, post[0], post[1]) * 100 + terrainAt(c, r).cost);
tryAttackInPlace(u, true);
}
}

// ---------- スウェーデン歩兵AI ----------
// 方針: 縦隊で接近し、近づけば横隊に展開してから攻撃する（銃兵・パイク
// とも）。0.18で縦隊のままでも戦闘は可能になった（戦闘力は半分）が、
// AI は従来どおり展開を優先する。展開は活性化の冒頭で判断し、展開した
// 活性化は待機する。展開できないまま接敵した場合に限り、縦隊のまま
// 半分の戦闘力で戦う（その場攻撃の戦力比しきい値は従来どおり）。
// 自分の正面帯の守備中隊を狙い、線を越えたら野営地の将軍・予備を狙う。
function aiActivateSweInf(u) {
const smart = aiSmart(u.side), expert = aiExpert(u.side);
const foe0 = nearestFoe(u);
const d0 = foe0? distance(u.col, u.row, foe0.col, foe0.row): 99;
// B以上では展開判断に「戦闘に参加できる敵（中隊・騎兵）」との距離を使う
const dC = smart? combatFoeDist(u): 99;
const cavF = smart? nearestFoe(u, v => v.type === "cav"): null;
const dCav = cavF? distance(u.col, u.row, cavF.col, cavF.row): 99;
// 第11版: 敵に近づいたら横隊に展開する。隊形変更は移動力を全て使うため、
// 展開した活性化はそのまま待機し、次の活性化で前進・突撃する。
// 展開の判断: C は従来どおり最も近い敵まで5ヘックス。B以上は「戦闘に
// 参加できる敵（中隊・騎兵）」までの距離で判断する（同じく5ヘックス、
// 敵騎兵の突撃圏も5ヘックス）。後方の指揮官・砲兵だけを見て早く展開
// しすぎることがないのが C との違いで、接近の間合いは下の「縦隊の
// まま接敵圏に止まらない」判断と組み合わせて保つ。縦隊への復帰は
// 全難易度とも従来どおり最も近い敵で判断する（戦場で縦隊に戻る判断を
// 戦闘敵だけで見ると、近くの将軍・砲兵を無視して突如縦隊化する事故が
// 起きるため。測定で確認済みの調整）。
const deploy = smart? (dC <= 5 || dCav <= 5): d0 <= 5;
if (u.form === "column" && deploy) { aiSetForm(u, "line"); return;}
if (u.form === "line" && d0 > 6) aiSetForm(u, "column"); // 遠ければ縦隊で接近し直す（変更した活性化は移動できない）
if (tryAttackInPlace(u, true)) return;
// 難易度A: 半数以上の損害を受けた中隊は前に出さない（温存）。中隊の
// 壊滅は相手への勝利点が大きいため、止めどなく突っ込ませない。敵に
// 接していれば上のその場攻撃で戦う。射程内の射撃もそちらで処理済み。
if (expert && u.str * 2 <= u.maxStr && dC > 2) return;
// 難易度A: 予備大隊は解放まで温存する（下の移動で敵に近づきすぎない）。
const reserveHold = expert && isAiReserve(u) &&!aiReserveReleased();
// 目標選定
let goal = null;
if (state.collapse) {
// 総崩れ後は敗走兵を追わず、野営地の占領と将軍の捕捉へ向かう
goal = nearestFoe(u, v => v.type === "gen") || nearestFoe(u, v => v.type === "art") || null;
if (goal) {
moveToward(u, (c, r) => distance(c, r, goal.col, goal.row) * 100 + terrainAt(c, r).cost);
tryAttackInPlace(u, true);
}
return;
}
if (u.row <= SCENARIO.breachRow + 2) {
goal = nearestFoe(u, v => v.type === "gen") || nearestFoe(u);
} else {
const line = state.units.filter(v => onMap(v) && v.side === FOE_SIDE && v.guard && isCompany(v));
const band = line.filter(v => Math.abs(v.row - u.row) <= 7);
const pool = band.length? band: line;
if (pool.length) {
if (smart && u.bn) {
// B以上: 大隊の結束。同じ大隊の仲間が既に接している守備中隊を優先し、
// 大隊の攻撃を一点に集める（距離2ヘックス分までの差なら結束を取る）。
const engaged = (g) => state.units.some(v => onMap(v) && v!== u && v.side === u.side &&
v.bn === u.bn && isCompany(v) && distance(v.col, v.row, g.col, g.row) === 1);
pool.sort((a, b) => (distance(u.col, u.row, a.col, a.row) - (engaged(a)? 2: 0)) -
(distance(u.col, u.row, b.col, b.row) - (engaged(b)? 2: 0)));
} else {
pool.sort((a, b) => distance(u.col, u.row, a.col, a.row) - distance(u.col, u.row, b.col, b.row));
}
goal = pool[0];
} else goal = nearestFoe(u);
}
if (goal) {
moveToward(u, (c, r) => {
const dGoal = distance(c, r, goal.col, goal.row);
const t = terrainAt(c, r);
let s = dGoal * 100 + t.cost - t.def * 2;
if (dGoal > 1 && inEnemyZoc(c, r, u.side)) s += 15;
if (SCENARIO.map[r][c] === SCENARIO.worksChar &&!unitAt(c, r)) s -= 25; // 空いた障害物ヘックスを抜ける
// B以上: 縦隊のまま戦闘敵の2ヘックス以内には止まらない。接敵したまま
// 展開に手番を費やす形を避け、手前で止まって展開してから当たる。
if (smart && u.form === "column" && state.units.some(v => onMap(v) && v.side!== u.side &&
isCompany(v) && distance(c, r, v.col, v.row) <= 2)) s += 10000;
// A・予備温存中: 敵中隊・騎兵の4ヘックス以内には入らない（後方で待機）
if (reserveHold && state.units.some(v => onMap(v) && v.side!== u.side &&
isCompany(v) && distance(c, r, v.col, v.row) <= 4)) s += 10000;
return s;
}, { aspect: true});
}
// 移動した後は隊形変更できない（移動力が最大でないため）。縦隊のまま
// 近づいた場合は、次の活性化の冒頭で横隊に展開する。
tryAttackInPlace(u, true);
}

// ロシア予備歩兵は aiActivateRusHoldInf（保塁死守）に統合された（第10版）。
// 従来の「脅威へ前進して迎え撃つ」予備AIは廃止した。

// ---------- 総崩れ時のロシア軍AI（橋への敗走） ----------
function aiRout(u) {
if (tryEscape(u)) return;
if (u.type === "art") return; // 砲兵は置き去りにされる
const routGoal = HOOKS.escape && HOOKS.escape.routGoal ? HOOKS.escape.routGoal(u) : null;
if (routGoal) moveToward(u, (c, r) => distance(c, r, routGoal.col, routGoal.row) * 100 + terrainAt(c, r).cost, { flee: true });
bumpOcc();
tryEscape(u);
const foe = bestAttackTarget(u);
if (foe && GameRNG.next() < 0.35 && effectiveRatio(u, foe) >= 0.9) {
resolveCombat(u, foe);
}
}

// ---------- ターン進行 ----------
function startPhase() {
OpLog.record("phase", { turn: state.turn, side: state.phase });
// 隊形の乱れは、自軍フェイズ開始時に「指揮下」のユニットだけ1ずつ回復する
for (const u of state.units) {
if (u.side === state.phase && (u.disorderTurns || 0) > 0 && inCommand(u)) u.disorderTurns--;
}
log(`— ターン${state.turn} ${sideLabel(state.phase)}フェイズ${state.phase === state.player? "（あなた）": "（AI）"} —`);
sfx("phase");
if (state.phase === FOE_SIDE) checkCollapse();
if (window.Replay && Replay.active) {
// リプレイ再生中：フェイズ開始の処理（乱れ回復・総崩れ判定）だけを行い、
// AI は起動しない。操作は記録側の列を再生側が順に適用する。
state.busy = true;
updateStatus();
draw();
Replay._phaseReady();
return;
}
if (state.phase === state.player) {
state.busy = false;
updateStatus();
draw();
return;
}
state.busy = true;
updateStatus();
draw();
aiTakeTurn(state.phase, () => {
state.busy = false;
if (state.phase === "over") { updateStatus(); draw(); return;}
advancePhase();
});
}
function advancePhase() {
state.selected = null;
setGapaArmed(false);
setChargeArmed(false);
state.reachable = new Map();
if (state.phase === "sweden") {
state.phase = FOE_SIDE;
replaySyncStreamBeforePhase();
startPhase();
return;
}
if (HOOKS.crowdCheck) HOOKS.crowdCheck(); // 退路への殺到の処理は作品固有
if (state.phase === "over") return;
if (checkVictory()) return;
if (state.turn >= SCENARIO.maxTurns) { judgeAtEnd(); return;}
state.turn++;
state.crossings = 0;
for (const u of state.units) { u.moved = false; u.attacked = false; u.mpLeft = maxMpOf(u); u.chargeDist = 0;}
state.phase = "sweden";
if (HOOKS.onNewTurn) HOOKS.onNewTurn(); // ターン経過の知らせは作品固有
noteBreach();
updateStatus();
replaySyncStreamBeforePhase();
startPhase();
}
function endPhase() {
if (state.phase!== state.player || state.busy) return;
for (const u of state.units) {
if (onMap(u) && u.side === state.player && HOOKS.escape && u.side === HOOKS.escape.side) tryEscape(u);
}
advancePhase();
}
function kickoff() {
if (state.phase!== "over" && state.phase!== state.player) startPhase();
}

// ---------- リプレイ用（shared/js/replay.js から使う） ----------
// 再生側が次フェイズの記録位置（phase の手の r）を預けている場合、
// startPhase の直前に論理ストリームをその位置へ戻す。startPhase 内の
// 総崩れ判定（checkCollapse）は phase の記録の直後に乱数を引くため、
// 遷移の途中ではなくこの位置で戻す必要がある。
function replaySyncStreamBeforePhase() {
if (window.Replay && Replay.active && Replay._pendingPhaseR != null) {
GameRNG.setStreamStates({ logic: Replay._pendingPhaseR, fx: GameRNG.streamStates().fx });
Replay._pendingPhaseR = null;
}
}
// 次のフェイズへの遷移を、AI を起動せずに行う。プレイヤーフェイズからの
// 遷移では endPhase と同じ脱出処理を先に行う。遷移先の startPhase は
// リプレイ中なら AI を起動せず、再生側へ制御を戻す。
function replayAdvancePhase() {
if (state.phase === state.player) {
for (const u of state.units) {
if (onMap(u) && u.side === state.player && HOOKS.escape && u.side === HOOKS.escape.side) tryEscape(u);
}
}
advancePhase();
}
// 記録された移動を再現する。プレイヤーのクリック移動と AI の moveToward が
// 行う盤面変更だけを、行き先ヘックスから再構成する（到達可能範囲の計算は
// 乱数を使わないため、同じ盤面では同じ entry が得られる）。
// 脱出の追随は実プレイの呼び出し位置に合わせる：プレイヤーの移動では
// 移動直後、AI の総崩れ時（aiRout）でも移動直後。それ以外では呼ばない。
function replayMoveUnit(u, to) {
if (!u || !to) return false;
// 総崩れ時の AI の移動（aiRout）は flee 側の到達範囲（ZOC を無視する）
// から行き先を選ぶため、その場合は flee の entry を優先する。通常の
// 移動と flee では同じ行き先でもコストが異なりうる。
const rout = u.side === FOE_SIDE && state.collapse &&
!(HOOKS.escape && HOOKS.escape.routBlocked && HOOKS.escape.routBlocked());
let entry = null;
if (rout) entry = computeReachable(u, true).get(key(to[0], to[1]));
if (!entry) entry = computeReachable(u).get(key(to[0], to[1]));
if (!entry && !rout) entry = computeReachable(u, true).get(key(to[0], to[1]));
if (!entry) return false;
u.col = to[0]; u.row = to[1];
u.face = entry.face;
u.mpLeft -= entry.cost;
u.moved = u.mpLeft < maxMpOf(u);
u.chargeDist = (u.chargeDist || 0) + (entry.steps || 0);
bumpOcc();
if (HOOKS.escape && u.side === HOOKS.escape.side && (u.side === state.player || state.collapse)) tryEscape(u);
return true;
}

// ---------- 入力 ----------
// ---------- ズーム／パン（ビュー変換） ----------
// 描画はビュー変換（拡大率 k ＋平行移動 tx, ty）を通す。ワールド座標（center()
// が返す設計座標）の点 (wx, wy) は、キャンバス座標 (wx*k + tx, wy*k + ty) に
// 写る。ワールド（盤面）の設計寸法は WORLD_W × WORLD_H で固定し、キャンバス
// は表示領域（#map-area）いっぱいに広げる。初期表示は盤面全体がキャンバスに
// ちょうど収まる「フィット」表示（0.121 の自動フィット）。倍率の範囲は
// フィット倍率を基準に 0.5〜2.5 倍。手動のズーム／パンでフィットは解除
// され、全体表示（resetView）でフィットに戻る。
const WORLD_W = SCENARIO.worldW, WORLD_H = SCENARIO.worldH;
const view = { k: 1, tx: 0, ty: 0, fit: true, fitK: 1 };
const VIEW_MIN = 0.5, VIEW_MAX = 2.5; // フィット倍率に対する相対範囲
function viewMinK() { return view.fitK * VIEW_MIN; }
function viewMaxK() { return view.fitK * VIEW_MAX; }
// ズーム段階に応じた詳細表示（表示改善・2026-12-08）：ユニットの
// 向きの楔と戦力バッジは、全体表示（フィット付近）では隠し、
// 拡大したときだけ出す。全体表示では矢印と数字が全ユニットに
// 付いて「模様」として最も目立ってしまう問題への対処で、閾値は
// フィット倍率の1.25倍（ズームイン操作1回分で出る程度）。
function detailZoom() { return view.k >= view.fitK * 1.25; }
// ---------- 視点反転（0.115） ----------
// 既定表示で上端に展開する軍（本作ではロシア軍）をプレイヤーが指揮する
// 場合、盤面を180°反転して表示し、自軍が常に画面下側にいて上方向へ進む
// 見た目にする。ロジックの座標・ルールは一切変えず、表示座標（dcenter）と
// それを使う入力判定だけで実現する。文字（ユニット名・地名・数字）は
// 常に正立で描き、位置と向き（棒・楔・アイコンの角度）だけを反転させる。
let flipped = false;
const TOP_SIDE = SCENARIO.topSide; // 既定表示で上端に展開する軍
function worldW() { return WORLD_W; }
function worldH() { return WORLD_H; }
// 表示用の中心座標。反転時はキャンバス中心に対する点対称の位置を返す。
// ロジックは center() を使い続ける（inFrontFan の方位計算など）。
function dcenter(col, row) {
  const p = center(col, row);
  return flipped ? { x: worldW() - p.x, y: worldH() - p.y } : p;
}
// 方位表示（北矢印）の向きを現在の表示向きに合わせる。
// 本作の既定表示は 上=東・右=南・下=西・左=北（北は画面左）。
// 反転時は 上=西・右=北・下=東・左=南（北は画面右）。
// 北矢印（先端に N）は常に画面上の実際の北を指すよう回転させる
function updateCompass() {
  const dirs = flipped ? SCENARIO.compassDirs.flipped : SCENARIO.compassDirs.normal;
  const deg = [0, 90, 180, 270][dirs.indexOf("北")];
  const arrow = document.getElementById("compass-arrow");
  if (arrow) arrow.style.transform = `rotate(${deg}deg)`;
}
// 方位表示の位置をキャンバス（マップ本体）の表示矩形の内側右上に
// 合わせる。回転してもマップの外へはみ出さないよう、中心をキャンバス
// の右上隅から内側へ（矢印の外接半径＋余白）だけ離して置く
function placeCompass() {
  const compass = document.getElementById("compass");
  const area = document.getElementById("map-area");
  const canvas = document.getElementById("map");
  if (!compass || !area || !canvas || !canvas.getBoundingClientRect) return;
  const a = area.getBoundingClientRect();
  const c = canvas.getBoundingClientRect();
  if (!c.width) return;
  const w = compass.offsetWidth || 36;
  const h = compass.offsetHeight || 65;
  const r = Math.ceil(Math.max(w, h) / 2);
  const cx = c.left - a.left + c.width - 8 - r;
  const cy = c.top - a.top + 8 + r;
  compass.style.left = Math.round(cx - w / 2) + "px";
  compass.style.top = Math.round(cy - h / 2) + "px";
}
function clampView() {
  const canvas = document.getElementById("map");
  const cw = canvas.width, ch = canvas.height;
  view.k = Math.min(viewMaxK(), Math.max(viewMinK(), view.k));
  const w = WORLD_W * view.k, h = WORLD_H * view.k; // ワールドの広がりをキャンバス実寸と比較
  view.tx = w <= cw ? (cw - w) / 2 : Math.min(0, Math.max(cw - w, view.tx));
  view.ty = h <= ch ? (ch - h) / 2 : Math.min(0, Math.max(ch - h, view.ty));
}
// フィット表示：盤面全体がキャンバスにちょうど収まる倍率・位置にする
function fitView() {
  const canvas = document.getElementById("map");
  const cw = canvas.width, ch = canvas.height;
  if (!cw || !ch) return;
  view.fitK = Math.min(cw / WORLD_W, ch / WORLD_H);
  view.k = view.fitK;
  view.tx = (cw - WORLD_W * view.k) / 2;
  view.ty = (ch - WORLD_H * view.k) / 2;
  view.fit = true;
}
function resetView() {
  fitView();
  draw();
}
// キャンバスを #map-area の実寸（× devicePixelRatio、上限2・下限1）に
// 合わせる。フィット中なら再フィットし、手動表示中なら倍率・位置を
// 保ったまま範囲だけ締め直す。表示領域のサイズ変化（ウィンドウ
// リサイズ／サイドパネル開閉）への追従は ResizeObserver と window
// resize から呼ばれ、syncSideArea からも呼ばれる（二重実行は冪等）。
function resizeMapCanvas() {
  const area = document.getElementById("map-area");
  const canvas = document.getElementById("map");
  if (!area || !canvas || !area.getBoundingClientRect) return;
  const rect = area.getBoundingClientRect();
  const w = Math.floor(rect.width), h = Math.floor(rect.height);
  if (!w || !h) return;
  const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
  const bw = Math.round(w * dpr), bh = Math.round(h * dpr);
  if (canvas.width !== bw) canvas.width = bw;
  if (canvas.height !== bh) canvas.height = bh;
  if (view.fit) fitView();
  else clampView();
  placeCompass();
  draw();
}
// キャンバス座標 (px, py) の下にあるワールド点を固定したまま倍率を変える
function zoomAt(px, py, factor) {
  const wx = (px - view.tx) / view.k, wy = (py - view.ty) / view.k;
  view.fit = false; // 手動ズームでフィット解除
  view.k = Math.min(viewMaxK(), Math.max(viewMinK(), view.k * factor));
  view.tx = px - wx * view.k;
  view.ty = py - wy * view.k;
  clampView();
  draw();
}
// 矢印キー: 表示位置を1ヘックス分ずつ動かす。(dx, dy) は画面の向きへの
// 移動量（ヘックス単位）で、盤面の内容は逆向きにずれる。
function panView(dx, dy) {
  view.fit = false; // 手動パンでフィット解除
  const step = HEX_SIZE * view.k;
  view.tx -= dx * step;
  view.ty -= dy * step;
  clampView();
  draw();
}
// 選択ユニットが画面外にあるとき、見える位置まで表示を寄せる（キー巡回用）
function ensureUnitVisible(u) {
  const canvas = document.getElementById("map");
  const pt = dcenter(u.col, u.row);
  const px = pt.x * view.k + view.tx, py = pt.y * view.k + view.ty;
  const m = HEX_SIZE * view.k + 4;
  if (px < m) view.tx += m - px;
  else if (px > canvas.width - m) view.tx -= px - (canvas.width - m);
  if (py < m) view.ty += m - py;
  else if (py > canvas.height - m) view.ty -= py - (canvas.height - m);
  clampView();
}
// イベント座標 → キャンバスピクセル座標
function canvasPoint(ev) {
  const canvas = (ev.target && ev.target.getBoundingClientRect)
    ? ev.target : document.getElementById("map");
  const rect = canvas.getBoundingClientRect();
  return {
    x: (ev.clientX - rect.left) * (canvas.width / rect.width),
    y: (ev.clientY - rect.top) * (canvas.height / rect.height)
  };
}
function hexFromEvent(ev) {
  const p = canvasPoint(ev);
  // ビュー変換の逆変換でワールド座標に戻してから判定する
  const px = (p.x - view.tx) / view.k;
  const py = (p.y - view.ty) / view.k;
  let best = null, bestD = Infinity;
  for (let r = 0; r < SCENARIO.rows; r++) {
    for (let c = 0; c < SCENARIO.cols; c++) {
      const { x, y } = dcenter(c, r);
      const d = Math.hypot(px - x, py - y);
      if (d < bestD) { bestD = d; best = [c, r]; }
    }
  }
  return bestD <= HEX_SIZE * 1.05 ? best : null;
}
// ---------- ポインタ操作（タップ選択／ドラッグでパン／ピンチズーム） ----------
// タップ（動かさずに離す）は従来どおりユニット選択・攻撃に使う。パンとピンチは
// タップと競合しないよう、移動量がしきい値を超えた時点でタップを無効化する。
const activePointers = new Map(); // pointerId -> キャンバス座標
let gesture = null; // {type:"pan",...} | {type:"pinch",...}
function onPointerDown(ev) {
  const canvas = document.getElementById("map");
  try { canvas.setPointerCapture(ev.pointerId); } catch (e) { /* 捕捉できなくても続行 */ }
  const p = canvasPoint(ev);
  activePointers.set(ev.pointerId, p);
  if (activePointers.size === 1) {
    gesture = { type: "pan", startX: p.x, startY: p.y, tx0: view.tx, ty0: view.ty, moved: false };
  } else if (activePointers.size === 2) {
    const [a, b] = [...activePointers.values()];
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    gesture = {
      type: "pinch",
      d0: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
      k0: view.k,
      wx: (mid.x - view.tx) / view.k, wy: (mid.y - view.ty) / view.k,
      moved: true
    };
  }
}
function onPointerMove(ev) {
  if (!activePointers.has(ev.pointerId)) return;
  const p = canvasPoint(ev);
  activePointers.set(ev.pointerId, p);
  if (!gesture) return;
  if (gesture.type === "pan" && activePointers.size === 1) {
    const dx = p.x - gesture.startX, dy = p.y - gesture.startY;
    if (Math.hypot(dx, dy) > 7) gesture.moved = true;
    if (gesture.moved) {
      view.fit = false; // ドラッグによるパンでフィット解除
      view.tx = gesture.tx0 + dx;
      view.ty = gesture.ty0 + dy;
      clampView();
      draw();
    }
  } else if (gesture.type === "pinch" && activePointers.size === 2) {
    const [a, b] = [...activePointers.values()];
    const d = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    view.fit = false; // ピンチズームでフィット解除
    view.k = Math.min(viewMaxK(), Math.max(viewMinK(), gesture.k0 * d / gesture.d0));
    view.tx = mid.x - gesture.wx * view.k;
    view.ty = mid.y - gesture.wy * view.k;
    clampView();
    draw();
  }
}
function onPointerUp(ev) {
  const wasTap = !!gesture && gesture.type === "pan" && !gesture.moved && activePointers.size === 1;
  activePointers.delete(ev.pointerId);
  if (activePointers.size === 0) {
    gesture = null;
  } else if (activePointers.size === 1) {
    // ピンチから1本指に戻ったらパンを仕切り直す（タップにはしない）
    const [p] = [...activePointers.values()];
    gesture = { type: "pan", startX: p.x, startY: p.y, tx0: view.tx, ty0: view.ty, moved: true };
  }
  if (wasTap) onTap(ev);
}
function onPointerCancel(ev) {
  activePointers.delete(ev.pointerId);
  if (activePointers.size === 0) gesture = null;
}
// ---------- ユニット情報欄のイラスト（兵科×陣営で出し分け） ----------
const UNIT_ART = SCENARIO.unitArt || { inf: {}, art: {}, cav: {} };
const UNIT_ART_ALT = SCENARIO.unitArtAlt || {};
// 表示すべきイラストのパス。u が無ければ選択中ユニット、それも無ければ
// プレイヤー側の歩兵絵。歩兵（mus/pike）と指揮官（gen/cmd）は陣営の歩兵絵、
// 砲兵・騎兵は兵科×陣営の絵を使う。
const unitArtSrc = HOOKS.unitArtSrc || function (u) {
  const target = u || state.selected;
  if (!target) return UNIT_ART.inf[state.player] || UNIT_ART.inf.sweden;
  if (target.type === "art") return UNIT_ART.art[target.side];
  if (target.type === "cav") return UNIT_ART.cav[target.side];
  return UNIT_ART.inf[target.side];
};

function updateUnitArt(u) {
  const img = document.getElementById("unit-art");
  if (!img) return;
  // イラスト選択は表示専用。作品側フックが例外を投げても、呼び出し側
  // （開始ボタン・選択解除など）の処理を止めないための防御。
  let src = null;
  try { src = unitArtSrc(u); } catch (e) { /* 失敗時は現在のイラストのまま */ }
  if (!src) return;
  if (img.getAttribute("src") !== src) {
    img.src = src;
    img.alt = UNIT_ART_ALT[src] || "";
  }
}
// ---------- サイドパネル（ユニット情報／地形／ログ／ヘルプ） ----------
// 0.114：情報系の表示はマップ右側のサイドエリア（#side-area）内の
// パネルとし、同時に開くのは1つだけとする。パネルが開くとサイド
// エリアが現れてマップが横に縮み、全部閉じるとエリアごと畳まれる
// （syncSideArea）。各パネルは✕ボタンで閉じ、地形／ログ／ヘルプは
// 操作バーのトグルボタンから開く。ユニット情報はユニット／地形の
// 表示（showUnitInfo）に連動して開閉する。
const PANEL_IDS = ["unit-info", "legend", "log-wrap", "help-panel"];
function syncSideArea() {
  const area = document.getElementById("side-area");
  if (!area) return;
  const anyOpen = PANEL_IDS.some((id) => {
    const el = document.getElementById(id);
    return el && !el.classList.contains("hidden-panel");
  });
  area.classList.toggle("side-empty", !anyOpen);
  placeCompass();
  resizeMapCanvas(); // 開閉で #map-area の寸法が変わるため（ResizeObserver が拾う場合と二重になっても冪等）
}
function setPanelVisible(id, vis) {
  const el = document.getElementById(id);
  if (el) el.classList.toggle("hidden-panel", !vis);
  syncSideArea();
}
function showPanel(id) {
  for (const p of PANEL_IDS) setPanelVisible(p, p === id);
  if (id === "log-wrap") {
    const el = document.getElementById("log");
    if (el) el.scrollTop = el.scrollHeight;
  }
}
function hidePanel(id) { setPanelVisible(id, false); }
function togglePanel(id) {
  const el = document.getElementById(id);
  if (el && !el.classList.contains("hidden-panel")) hidePanel(id);
  else showPanel(id);
}
function showUnitInfo(u, col, row) {
  updateUnitArt(u);
  const el = document.getElementById("unit-detail");
  if (u) {
    const t = terrainAt(u.col, u.row);
    const gapaNote = u.side === "sweden"; // Gå på の可否表示はスウェーデン歩兵のみ（0.115）
    const chargeNote = u.side === FOE_SIDE; // 弱い突撃の可否表示は相手陣営の歩兵のみ
    const formNote = isInfantry(u)
      ? (u.form === "line" ? `横隊（射撃最大${gapaNote ? "・Gå på 可" : ""}${chargeNote ? "・突撃 可" : ""}・旋回遅・側面に弱い）` : u.form === "column" ? `縦隊（移動力+3・難地形に速い・旋回速・${SCENARIO.texts.columnFormNote}${gapaNote ? "・Gå på 不可" : ""}${chargeNote ? "・突撃 不可" : ""}）` : "方陣（全方向が正面・対騎兵に強い・移動不可・射撃は一面分・砲撃に弱い）")
      : "—";
    el.innerHTML = `<strong>${u.name}</strong>（${sideLabel(u.side)}・${TYPE_NAMES[u.type]}${u.bnName ? "／" + u.bnName : ""}）<br>` +
      `<strong>戦力</strong> ${u.str} / ${u.maxStr}（攻撃時 ${attackStrength(u)}・防御時 ${defenseStrength(u, true)}${u.type === "mus" ? `・射撃力 ${fireStrength(u, u)}` : ""}）<br>` +
      `<strong>向き：</strong>${u.form === "square" ? "なし（方陣は全方向が正面）" : DIR_NAMES[u.face]}／<strong>地形：</strong>${t.name}／<strong>練度：</strong>${QUALITY_NAMES[u.quality]}／<strong>隊形：</strong>${formNote}<br>` +
      `<strong>指揮：</strong>${inCommand(u) ? "指揮下（乱れ回復・士気に有利）" : "指揮外（ペナルティなし）"}` +
      (u.type === "cmd" ? `<br><strong>指揮範囲：</strong>自大隊の中隊へ ${cmdRange.bn} ヘックス以内` : u.type === "gen" ? `<br><strong>指揮範囲：</strong>全軍へ ${cmdRadiusOf(u)} ヘックス以内` : "") +
      ((u.disorderTurns || 0) > 0 ? `<br>⚠ <strong>隊形の乱れ</strong> ${u.disorderTurns}（攻撃・防御-1${u.side === "sweden" && isInfantry(u) ? "、Gå på 不可" : ""}${u.side === FOE_SIDE && isInfantry(u) ? "、突撃 不可" : ""}）` : "") +
      (u.side === "sweden" && u.type === "cav" && (u.chargeDist || 0) >= 2 ? `<br><strong>楔・密集突撃の勢い：</strong>今フェイズ ${u.chargeDist} ヘックス駆けて攻撃+${u.chargeDist >= 3 ? 2 : 1}` : "") +
      (u.side === state.player && state.phase === state.player ? `<br><strong>移動力：</strong>残り ${u.mpLeft}（移動：${u.moved ? "一部使用" : "未使用"}／攻撃：${u.attacked ? "済" : "可"}）　旋回 Q（左）／E（右）・隊形変更 F（歩兵のみ、移動前のみ可＝変更で移動力を使い切る）` : "") +
      (HOOKS.escape && HOOKS.escape.infoHint ? HOOKS.escape.infoHint(u) : "");
  } else if (col !== undefined) {
    const t = terrainAt(col, row);
    el.innerHTML = t.cost === Infinity
      ? `<strong>地形：</strong>${t.name}（進入不可）`
      : `<strong>地形：</strong>${t.name}（移動コスト ${t.cost}、防御ボーナス +${t.def}）`;
  }
  refreshFormButtons();
  // サイドパネルの連動：ユニット／地形を表示するときは情報パネルを開き、
  // 選択解除（ユニットも座標も渡されない呼び出し）のときは閉じる
  if (u || col !== undefined) showPanel("unit-info");
  else hidePanel("unit-info");
}
function afterAction(sel, c, r) {
  state.reachable = new Map();
  state.selected = onMap(sel) ? sel : null;
  showUnitInfo(state.selected, c, r);
  updateStatus();
  draw();
}
// ユニットを選択する共通処理（タップ選択と N／Tab キーの巡回で共用する）
function selectUnit(u) {
  state.selected = u;
  setGapaArmed(false);
  setChargeArmed(false);
  sfx("tap");
  state.reachable = (!u.attacked && u.mpLeft > 0) ? computeReachable(u) : new Map();
  showUnitInfo(u);
}
// 選択を解除して「何も選んでいない」状態に戻す（Escキー）
function clearSelection() {
  state.selected = null;
  setGapaArmed(false);
  setChargeArmed(false);
  state.reachable = new Map();
  showUnitInfo(null);
  draw();
}
// そのフェイズでまだ行動を終えていないユニットか。行動済みの判定は既存の
// 状態管理（moved／attacked／mpLeft、ターン開始時に advancePhase で初期化）
// に合わせる: 攻撃すると attacked が立ち（描画でも attacked のユニットを
// 行動済みとして薄く表示している）、移動で移動力を使い切ると mpLeft が
// 0 になる。移動力が残っているか、まだ移動していない（方陣など移動力0の
// ユニットを含む）ものは未行動として扱う。
function unitPending(u) {
  return !u.attacked && (u.mpLeft > 0 || !u.moved);
}
// N／Tabキー: 未行動の自軍ユニットを、state.units の並び順で巡回選択する。
// 全て行動済みなら生存ユニット全体を巡回する。dir>0 で次、dir<0 で逆順。
function selectNextUnit(dir) {
  if (state.phase !== state.player || state.busy) return;
  const mine = state.units.filter((u) => onMap(u) && u.side === state.player);
  if (!mine.length) return;
  let pool = mine.filter(unitPending);
  if (!pool.length) pool = mine;
  const cur = state.selected ? state.units.indexOf(state.selected) : -1;
  let next = null;
  if (dir > 0) {
    next = pool.find((u) => state.units.indexOf(u) > cur) || pool[0];
  } else {
    const before = pool.filter((u) => state.units.indexOf(u) < (cur < 0 ? state.units.length : cur));
    next = before.length ? before[before.length - 1] : pool[pool.length - 1];
  }
  if (!next) return;
  selectUnit(next);
  ensureUnitVisible(next);
  draw();
}
function onTap(ev) {
  if (state.phase !== state.player || state.busy) return;
  const hex = hexFromEvent(ev);
  if (!hex) return;
  const [c, r] = hex;
  const clicked = unitAt(c, r);
  const sel = state.selected;
  if (sel && clicked && clicked.side !== state.player && !sel.attacked) {
    if (state.gapaArmed && canGapa(sel, clicked)) {
      setGapaArmed(false);
      resolveGapa(sel, clicked);
      afterAction(sel, c, r);
      return;
    }
    if (state.chargeArmed && canCharge(sel, clicked)) {
      setChargeArmed(false);
      resolveCharge(sel, clicked);
      afterAction(sel, c, r);
      return;
    }
    if (sel.type === "art") {
      if (canBombard(sel, clicked)) {
        resolveBombard(sel, clicked);
        afterAction(sel, c, r);
        return;
      }
    } else if (distance(sel.col, sel.row, c, r) === 1) {
      resolveCombat(sel, clicked);
      afterAction(sel, c, r);
      return;
    } else if (sel.type === "mus" && canFire(sel, clicked)) {
      resolveFire(sel, clicked);
      afterAction(sel, c, r);
      return;
    }
  }
  if (sel && !clicked && state.reachable.has(key(c, r)) && !sel.attacked) {
    const entry = state.reachable.get(key(c, r));
    OpLog.record("move", { u: sel.id, to: [c, r] });
    sel.col = c; sel.row = r; sel.face = entry.face;
    sel.mpLeft -= entry.cost;
    sel.moved = sel.mpLeft < maxMpOf(sel);
    sel.chargeDist = (sel.chargeDist || 0) + (entry.steps || 0);
    bumpOcc();
    sfx("move");
    if (HOOKS.escape && sel.side === HOOKS.escape.side) tryEscape(sel);
    if (!onMap(sel)) { state.selected = null; state.reachable = new Map(); }
    else state.reachable = (sel.mpLeft > 0 && !sel.attacked) ? computeReachable(sel) : new Map();
    showUnitInfo(onMap(sel) ? sel : null, c, r);
    updateStatus();
    draw();
    return;
  }
  if (clicked && clicked.side === state.player) {
    selectUnit(clicked);
  } else {
    state.selected = clicked && clicked.side !== state.player ? state.selected : null;
    if (!clicked) { state.reachable = new Map(); }
    showUnitInfo(clicked, c, r);
  }
  draw();
}

// ---------- 描画・演出（プレゼンテーション層） ----------
// この節は見た目専用であり、ゲームの状態は一切変更しない。
const renderPos = new Map();
const combatFx = [];
let snowFlakes = null;
let paperTex = null;

// ---------- 背景の絵図（0.25） ----------
// シナリオの地形データから描き出した下絵を水彩の絵図に変換した画像を、
// 盤面の背景としてワールド座標系に敷く。絵図の地形（川・橋・要塞・
// 築城線・街道・丘・林）はデータのヘックス位置と照合済み（DESIGN-NOTES
// §33）。読み込み完了までは従来の手続き描画で表示し、読み込めない
// 環境でも手続き描画にフォールバックする。地形データと判定は無変更。
const mapPainting = new Image();
mapPainting.src = "images/map-painting.webp";
function paintingReady() {
  return mapPainting.complete && mapPainting.naturalWidth > 0;
}

function sfx(name, arg) {
  try {
    if (typeof Snd !== "undefined" && Snd && typeof Snd[name] === "function") Snd[name](arg);
  } catch (e) { /* 音響の失敗は無視する */ }
}
// 戦闘演出（煙・閃光・踏み込み等の見た目）の有効フラグ。音は Snd 側の
// オン／オフと音量に従うので、ここでは見た目だけを止める。作品側で最初から
// 止めたいときは SCENARIO.combatFx = false、実行中に切り替えたいときは
// window.setCombatFxEnabled(false) を使う。
let combatFxEnabled = !(typeof SCENARIO !== "undefined" && SCENARIO && SCENARIO.combatFx === false);
window.setCombatFxEnabled = function (v) { combatFxEnabled = !!v; };
window.combatFxEnabled = function () { return combatFxEnabled; };
// 戦闘演出の登録。音は攻撃の種類で振り分ける: 砲撃=大砲（cannon）、歩兵白兵=斉射＋歓声、
// 騎兵=いななき＋雄叫び（戦列版と同じ割り当て）。
// 0.117 ではアニメーションも登録する: 砲撃=砲口と着弾点の煙＋画面の微振動、
// 白兵=攻撃ユニットの踏み込み＋接触点の閃光、銃撃=前面の煙の列＋着弾の小煙。
// 2026-12-29 強化: 銃撃の煙を密な煙幕＋残煙の層に増やし、銃口の閃光を追加。
// 砲撃の煙も増量。煙の描画は単色円から柔らかいスプライトへ替えた。
function fxCombat(defender, die, attacker, silent) {
  const { x, y } = dcenter(defender.col, defender.row);
  combatFx.push({ x, y, die, t0: performance.now() });
  if (combatFxEnabled) {
    if (attacker && attacker.type === "art") fxArtillery(attacker, defender);
    else if (attacker) fxMelee(attacker, defender);
  }
  if (silent) return;
  if (!attacker) sfx("combat");
  else if (attacker.type === "art") sfx("cannon");
  else if (attacker.type === "cav") sfx("meleeCav");
  else sfx("meleeInf");
}
// 射撃演出（斉射の音＋銃煙）
function fxFire(attacker, defender, die) {
  const { x, y } = dcenter(defender.col, defender.row);
  combatFx.push({ x, y, die, t0: performance.now() });
  if (attacker && combatFxEnabled) fxMusket(attacker, defender);
  sfx("volley");
}

// ---------- 戦闘アニメーション（0.117 追加。演出のみでルールには影響しない） ----------
// 煙のパーティクルは控えめな数にし、上限を超えたら古いものから落とす
// （AI の連続行動でも描画が詰まらないように）。
const smokeFx = [];
const flashFx = [];   // 銃口・砲口の閃光
const clashFx = [];   // 白兵の接触点の小さな閃光
const floatFx = [];   // 浮かぶ損害数・「乱れ」・「壊滅」
const lungeFx = new Map();   // ユニットID → 踏み込み {dx, dy, t0}
const wobbleFx = new Map();  // ユニットID → 混乱の震えを開始した時刻
let shakeT0 = -1e9, shakeAmp = 0;
let bnGlowSelId = null, bnGlowT0 = 0;  // 大隊ハイライトの「咲く」入りの起点（選択中ユニットのIDと選択時刻）
const SMOKE_MAX = 300, FLOAT_MAX = 14, FLASH_MAX = 24;
// 風の向き（表示座標）。粉雪・吹雪と同じで、既定表示では画面上（東）へ、
// 反転時は画面下へ流れる。煙はこの風下へ流す。
function windVec() { return flipped ? { x: -9, y: 24 } : { x: 9, y: -24 }; }
function spawnSmoke(x, y, o) {
  const w = windVec();
  const wind = o.wind === undefined ? 1 : o.wind;
  for (let i = 0; i < o.n; i++) {
    if (smokeFx.length >= SMOKE_MAX) smokeFx.shift();
    smokeFx.push({
      x: x + (GameRNG.fx() - 0.5) * o.spread, y: y + (GameRNG.fx() - 0.5) * o.spread,
      vx: (o.vx || 0) + w.x * wind + (GameRNG.fx() - 0.5) * 6,
      vy: (o.vy || 0) + w.y * wind + (GameRNG.fx() - 0.5) * 6,
      r0: o.r0, r1: o.r1, t0: performance.now() + GameRNG.fx() * 60,
      dur: o.dur, shade: o.shade, alpha: o.alpha,
      rot: GameRNG.fx() * Math.PI * 2, vr: (GameRNG.fx() - 0.5) * 0.9,
      spr: GameRNG.fxInt(3)
    });
  }
}
// 銃口・砲口の閃光（短命。煙の下に敷く）
function spawnFlash(x, y, r) {
  if (flashFx.length >= FLASH_MAX) flashFx.shift();
  flashFx.push({ x, y, r, t0: performance.now() });
}
// 砲撃: 砲口の閃光と大きな白灰色の煙（＋長く残る残煙）＋着弾点の煙・土煙＋画面の微振動
function fxArtillery(attacker, defender) {
  const a = dcenter(attacker.col, attacker.row);
  const d = dcenter(defender.col, defender.row);
  const dx = d.x - a.x, dy = d.y - a.y, len = Math.hypot(dx, dy) || 1;
  const ux = dx / len, uy = dy / len;
  const mx = a.x + ux * HEX_SIZE * 0.55, my = a.y + uy * HEX_SIZE * 0.55;
  spawnFlash(mx, my, 16);
  spawnSmoke(mx, my,
    { n: 9, shade: "smoke", r0: 4, r1: 21, dur: 1150, vx: ux * 14, vy: uy * 14, spread: 6, alpha: 0.6 });
  spawnSmoke(mx, my,
    { n: 3, shade: "smoke", r0: 5, r1: 27, dur: 2100, vx: ux * 6, vy: uy * 6, spread: 8, alpha: 0.34 });
  spawnSmoke(d.x, d.y, { n: 6, shade: "dirt", r0: 3.5, r1: 17, dur: 950, spread: 9, alpha: 0.55 });
  spawnSmoke(d.x, d.y, { n: 5, shade: "smoke", r0: 3.5, r1: 16, dur: 1250, spread: 9, alpha: 0.48 });
  shakeT0 = performance.now(); shakeAmp = 4.2;
}
// 白兵: 攻撃ユニットの踏み込みと、接触点の小さな閃光
function fxMelee(attacker, defender) {
  const a = dcenter(attacker.col, attacker.row);
  const d = dcenter(defender.col, defender.row);
  const dx = d.x - a.x, dy = d.y - a.y, len = Math.hypot(dx, dy) || 1;
  lungeFx.set(attacker.id, { dx: dx / len, dy: dy / len, t0: performance.now() });
  if (clashFx.length >= 10) clashFx.shift();
  clashFx.push({ x: (a.x + d.x) / 2, y: (a.y + d.y) / 2, t0: performance.now() });
}
// 銃撃: 射撃ユニットの前面に銃口の閃光と密な白煙の列（斉射の煙幕）、
// その背後に長く残って風に流れる残煙の層、着弾側に小さな煙と土煙
function fxMusket(attacker, defender) {
  const a = dcenter(attacker.col, attacker.row);
  const axis = -Math.PI / 3 * attacker.face - Math.PI / 6 + (flipped ? Math.PI : 0);
  const fxv = Math.cos(axis), fyv = Math.sin(axis);
  const pxv = -fyv, pyv = fxv;
  for (let i = 0; i < 11; i++) {
    const off = (i - 5) * (BAR_LEN / 6.5);
    const sx = a.x + fxv * HEX_SIZE * 0.5 + pxv * off, sy = a.y + fyv * HEX_SIZE * 0.5 + pyv * off;
    if (i % 3 === 0) spawnFlash(sx, sy, 9);
    spawnSmoke(sx, sy,
      { n: 1, shade: "smoke", r0: 3.2, r1: 16 + GameRNG.fx() * 5, dur: 1500 + GameRNG.fx() * 500, vx: fxv * 11, vy: fyv * 11, spread: 2.5, alpha: 0.55, wind: 0.8 });
    if (i % 2 === 0) {
      spawnSmoke(sx, sy,
        { n: 1, shade: "smoke", r0: 4.5, r1: 23, dur: 2300 + GameRNG.fx() * 600, vx: fxv * 5, vy: fyv * 5, spread: 3.5, alpha: 0.32, wind: 1 });
    }
  }
  const d = dcenter(defender.col, defender.row);
  spawnSmoke(d.x, d.y, { n: 3, shade: "smoke", r0: 2.2, r1: 8, dur: 600, spread: 7, alpha: 0.4, wind: 0.5 });
  spawnSmoke(d.x, d.y, { n: 2, shade: "dirt", r0: 2, r1: 7.5, dur: 650, spread: 7, alpha: 0.38, wind: 0.4 });
}
// 浮かぶ文字（損害数・「乱れ」・「壊滅」）
function fxFloat(unit, text, color) {
  const { x, y } = dcenter(unit.col, unit.row);
  if (floatFx.length >= FLOAT_MAX) floatFx.shift();
  floatFx.push({ x, y: y - HEX_SIZE * 0.9, text, color, t0: performance.now(), dur: 680 });
}
function fxDamage(unit, loss) {
  if (loss >= 99) fxFloat(unit, "壊滅", "#ff9d8a");
  else if (loss > 0) fxFloat(unit, "-" + loss, "#ffe9a8");
}
// 混乱の震え（バーが少し傾いて震える。drawUnit 側で角度に変える）
function fxWobble(unit) { wobbleFx.set(unit.id, performance.now()); }
// 煙の塊スプライト（初回だけ生成して使い回す）。柔らかい円を重ねて
// 不規則な輪郭にし、単色円よりも煙らしく見せる。色味は2種（白煙・土煙）、
// 形のばらつき用に3枚ずつ用意し、粒ごとに回転も変える。
let smokeSprites = null;
function getSmokeSprites() {
  if (smokeSprites) return smokeSprites;
  const mk = (rgb, cores) => {
    const out = [];
    for (let v = 0; v < 3; v++) {
      const cv = document.createElement("canvas");
      cv.width = cv.height = 128;
      const g = cv.getContext("2d");
      const blobs = [[64, 64, 42], [40, 52, 27], [88, 54, 28], [52, 84, 26], [78, 82, 25], [64, 40, 25]];
      for (let i = 0; i < blobs.length; i++) {
        const bx = blobs[i][0] + (v - 1) * 3 * (i % 2 ? 1 : -1), by = blobs[i][1] + (v - 1) * 2, br = blobs[i][2];
        const grad = g.createRadialGradient(bx, by, 0, bx, by, br);
        grad.addColorStop(0, `rgba(${rgb},${cores[v]})`);
        grad.addColorStop(1, `rgba(${rgb},0)`);
        g.fillStyle = grad;
        g.fillRect(bx - br, by - br, br * 2, br * 2);
      }
      out.push(cv);
    }
    return out;
  };
  smokeSprites = {
    smoke: mk("233,231,225", [0.8, 0.72, 0.66]),
    dirt: mk("146,124,96", [0.75, 0.68, 0.62])
  };
  return smokeSprites;
}
function drawSmokeFx(ctx, now) {
  const sprites = getSmokeSprites();
  for (const p of smokeFx) {
    const age = now - p.t0;
    if (age < 0 || age > p.dur) continue;
    const t = age / p.dur, sec = age / 1000;
    const grow = 1 - (1 - t) * (1 - t); // 立ち上がりは速く、膨らみは次第に緩やかに
    const r = p.r0 + (p.r1 - p.r0) * grow;
    const a = p.alpha * Math.pow(1 - t, 1.15) * Math.min(1, t * 9);
    if (a <= 0.003) continue;
    const img = (p.shade === "dirt" ? sprites.dirt : sprites.smoke)[p.spr % 3];
    ctx.save();
    ctx.globalAlpha = a;
    ctx.translate(p.x + p.vx * sec, p.y + p.vy * sec);
    ctx.rotate(p.rot + p.vr * sec);
    ctx.drawImage(img, -r, -r, r * 2, r * 2);
    ctx.restore();
  }
}
function drawFlashFx(ctx, now) {
  for (const f of flashFx) {
    const age = now - f.t0;
    if (age < 0 || age > 110) continue;
    const t = age / 110;
    const r = f.r * (0.7 + t * 0.7);
    const grad = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, r);
    grad.addColorStop(0, `rgba(255,246,200,${0.85 * (1 - t)})`);
    grad.addColorStop(0.45, `rgba(255,196,92,${0.5 * (1 - t)})`);
    grad.addColorStop(1, "rgba(255,160,60,0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(f.x, f.y, r, 0, Math.PI * 2);
    ctx.fill();
  }
}
function drawClashFx(ctx, now) {
  for (const c of clashFx) {
    const age = now - c.t0;
    if (age < 0 || age > 280) continue;
    const t = age / 280;
    ctx.save();
    ctx.strokeStyle = `rgba(255,224,130,${0.9 * (1 - t)})`;
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 5; i++) {
      const ang = i * (Math.PI * 2 / 5) + 0.5;
      ctx.beginPath();
      ctx.moveTo(c.x + Math.cos(ang) * (3 + t * 3), c.y + Math.sin(ang) * (3 + t * 3));
      ctx.lineTo(c.x + Math.cos(ang) * (7 + t * 8), c.y + Math.sin(ang) * (7 + t * 8));
      ctx.stroke();
    }
    ctx.restore();
  }
}
function drawFloatFx(ctx, now) {
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "bold 13px 'Hiragino Kaku Gothic ProN', 'Yu Gothic', sans-serif";
  for (const f of floatFx) {
    const age = now - f.t0;
    if (age < 0 || age > f.dur) continue;
    const t = age / f.dur;
    const yy = f.y - t * 20;
    ctx.globalAlpha = t > 0.6 ? Math.max(0, 1 - (t - 0.6) / 0.4) : 1;
    ctx.lineWidth = 3;
    ctx.strokeStyle = "rgba(30,28,24,0.75)";
    ctx.strokeText(f.text, f.x, yy);
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, f.x, yy);
  }
  ctx.restore();
}
function hash2(c, r, k) {
  let n = (c * 374761393 + r * 668265263 + (k || 0) * 1442695041) >>> 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}
function getPaper(w, h) {
  if (paperTex) return paperTex;
  const cv = document.createElement("canvas");
  cv.width = w; cv.height = h;
  const g = cv.getContext("2d");
  g.fillStyle = "#e6e4da";
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 32; i++) {
    const x = hash2(i, 7, 1) * w, y = hash2(3, i, 2) * h, r = 90 + hash2(i, i, 3) * 190;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    // 0.21: 3つに1つは暖色（セピア）のウォッシュにし、古地図の紙の色むらを強める
    grad.addColorStop(0, i % 3 === 0 ? "rgba(150,118,66,0.05)" : i % 2 === 0 ? "rgba(90,100,120,0.05)" : "rgba(255,255,250,0.06)");
    grad.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grad;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  for (let i = 0; i < 2400; i++) {
    const x = hash2(i, 11, 4) * w, y = hash2(13, i, 5) * h;
    g.fillStyle = i % 3 === 0 ? "rgba(100,105,110,0.05)" : "rgba(255,255,250,0.05)";
    g.fillRect(x, y, 1.4, 1.4);
  }
  paperTex = cv;
  return cv;
}
// ---------- 机の天板（表示改善・2026-12-08） ----------
// キャンバスの盤面外（レターボックス余白）は、冷たい青灰色の無地を
// やめ、木目の机の天板として描く。地図を机に広げた世界観にし、
// 盤面（紙）の影も落とす。キャンバス実寸ごとに生成して使い回す。
let deskTex = null, deskTexW = 0, deskTexH = 0;
function getDesk(w, h) {
  if (deskTex && deskTexW === w && deskTexH === h) return deskTex;
  const cv = document.createElement("canvas");
  cv.width = w; cv.height = h;
  const g = cv.getContext("2d");
  const grad = g.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, "#5d4630");
  grad.addColorStop(0.5, "#4e3a26");
  grad.addColorStop(1, "#41301e");
  g.fillStyle = grad;
  g.fillRect(0, 0, w, h);
  // 木目：横方向にうねる濃淡の線
  for (let i = 0; i < 130; i++) {
    const y0 = hash2(i, 31, 7) * h;
    const amp = 2 + hash2(i, 17, 8) * 5;
    const dark = i % 3 !== 0;
    g.strokeStyle = dark
      ? `rgba(30,20,10,${0.05 + hash2(i, 3, 9) * 0.08})`
      : `rgba(214,178,128,${0.04 + hash2(i, 5, 10) * 0.05})`;
    g.lineWidth = 0.8 + hash2(i, 7, 11) * 1.6;
    g.beginPath();
    for (let x = 0; x <= w; x += 26) {
      const yy = y0 + Math.sin((x / Math.max(1, w)) * Math.PI * (1.5 + hash2(i, 11, 12) * 2) + i) * amp;
      if (x === 0) g.moveTo(x, yy); else g.lineTo(x, yy);
    }
    g.stroke();
  }
  // 板の継ぎ目（縦の暗線＋脇の明線）
  const seams = 3 + Math.floor(hash2(7, 7, 13) * 2);
  for (let i = 1; i <= seams; i++) {
    const x = (w / (seams + 1)) * i + (hash2(i, 21, 14) - 0.5) * 40;
    g.fillStyle = "rgba(24,15,6,0.35)";
    g.fillRect(x, 0, 1.6, h);
    g.fillStyle = "rgba(220,185,135,0.10)";
    g.fillRect(x + 1.6, 0, 1, h);
  }
  deskTex = cv; deskTexW = w; deskTexH = h;
  return cv;
}
function hexPath(ctx, x, y, size) {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const angle = Math.PI / 180 * (60 * i - 30);
    const hx = x + size * Math.cos(angle);
    const hy = y + size * Math.sin(angle);
    if (i === 0) ctx.moveTo(hx, hy); else ctx.lineTo(hx, hy);
  }
  ctx.closePath();
}
function roundRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + h - r);
  ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
  ctx.lineTo(x + r, y + h);
  ctx.arcTo(x, y + h, x, y + h - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

// ---------- 地形の装飾 ----------
function drawDecor(ctx, ch, x, y, c, r) {
  if (ch === "h") drawHillDecor(ctx, x, y, c, r);
  else if (ch === "w") drawWoodsDecor(ctx, x, y, c, r);
  else if (ch === SCENARIO.worksChar) drawWorksDecor(ctx, x, y, c, r);
  else if (ch === "~") drawRiverDecor(ctx, x, y, c, r);
  else if (HOOKS.drawDecorExtra && HOOKS.drawDecorExtra(ctx, ch, x, y, c, r)) { /* 作品固有の地形装飾 */ }
  else if (ch === "C" || ch === "I") drawFortIcon(ctx, x, y);
  else if (ch === ".") drawPlainDecor(ctx, x, y, c, r);
}
function drawHillDecor(ctx, x, y, c, r) {
  const mounds = [[-8, 2, 11], [7, 4, 9], [-1, -5, 8]];
  for (let i = 0; i < mounds.length; i++) {
    const px = x + mounds[i][0] + (hash2(c, r, 20 + i) - 0.5) * 3;
    const py = y + mounds[i][1];
    const w = mounds[i][2], h = w * 0.58;
    ctx.beginPath();
    ctx.moveTo(px - w / 2, py + h / 2);
    ctx.quadraticCurveTo(px, py - h, px + w / 2, py + h / 2);
    ctx.closePath();
    ctx.fillStyle = (SCENARIO.theme && SCENARIO.theme.hillFill) || "rgba(133,118,84,0.55)";
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(px, py - h * 0.82);
    ctx.quadraticCurveTo(px + w * 0.18, py - h * 0.05, px + w / 2, py + h / 2);
    ctx.lineTo(px, py + h / 2);
    ctx.closePath();
    ctx.fillStyle = (SCENARIO.theme && SCENARIO.theme.hillShade) || "rgba(96,84,55,0.35)";
    ctx.fill();
  }
}
function drawTree(ctx, x, y, s) {
  ctx.fillStyle = "#4a3826";
  ctx.fillRect(x - 1, y + 3 * s, 2, 3.4 * s);
  ctx.beginPath();
  ctx.moveTo(x, y - 6 * s);
  ctx.lineTo(x - 4.6 * s, y + 1.6 * s);
  ctx.lineTo(x + 4.6 * s, y + 1.6 * s);
  ctx.closePath();
  ctx.fillStyle = "#3d5c38";
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(x, y - 3.4 * s);
  ctx.lineTo(x - 3.8 * s, y + 3.6 * s);
  ctx.lineTo(x + 3.8 * s, y + 3.6 * s);
  ctx.closePath();
  ctx.fillStyle = "#4c7046";
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(x, y - 6 * s);
  ctx.lineTo(x - 1.8 * s, y - 3.2 * s);
  ctx.lineTo(x + 1.8 * s, y - 3.2 * s);
  ctx.closePath();
  ctx.fillStyle = SCENARIO.theme.treeFill;
  ctx.fill();
}
function drawWoodsDecor(ctx, x, y, c, r) {
  const spots = [[-9, -3], [8, -7], [1, 6], [-3, -10]];
  for (let i = 0; i < spots.length; i++) {
    const px = x + spots[i][0] + (hash2(c, r, 30 + i) - 0.5) * 4;
    const py = y + spots[i][1] + (hash2(c, r, 40 + i) - 0.5) * 3;
    drawTree(ctx, px, py, 0.7 + hash2(c, r, 50 + i) * 0.3);
  }
}
function drawPlainDecor(ctx, x, y, c, r) {
  ctx.strokeStyle = SCENARIO.theme.plainStroke;
  ctx.lineWidth = 1;
  for (let i = 0; i < 3; i++) {
    const px = x + (hash2(c, r, 70 + i) - 0.5) * 22;
    const py = y + (hash2(c, r, 80 + i) - 0.5) * 17;
    ctx.beginPath();
    ctx.moveTo(px - 4, py);
    ctx.quadraticCurveTo(px, py - 2.2, px + 4, py);
    ctx.stroke();
  }
}
function drawWorksDecor(ctx, x, y, c, r) {
  // 下側（スウェーデン側）の壕の影
  ctx.fillStyle = "rgba(70,55,30,0.35)";
  ctx.beginPath();
  ctx.ellipse(x + 2, y + 8, 11, 4.5, 0, 0, Math.PI * 2);
  ctx.fill();
  // 土塁
  ctx.beginPath();
  ctx.ellipse(x, y - 2, 12, 9, 0, 0, Math.PI * 2);
  ctx.fillStyle = (SCENARIO.theme && SCENARIO.theme.worksFill) || "rgba(122,95,52,0.75)";
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(x, y - 3, 8, 6, 0, 0, Math.PI * 2);
  ctx.fillStyle = (SCENARIO.theme && SCENARIO.theme.worksHi) || "rgba(146,118,66,0.8)";
  ctx.fill();
  // 逆茂木・杭（下＝攻め手側へ向けて）
  ctx.strokeStyle = "#5d4630";
  ctx.lineWidth = 1.5;
  for (let i = -1; i <= 1; i++) {
    ctx.beginPath();
    ctx.moveTo(x + i * 6, y + 4);
    ctx.lineTo(x + i * 6 - 2, y + 11);
    ctx.stroke();
  }
}
function drawRiverDecor(ctx, x, y, c, r) {
  ctx.strokeStyle = "rgba(230,240,248,0.4)";
  ctx.lineWidth = 1.1;
  for (let i = 0; i < 2; i++) {
    const off = (i - 0.5) * 9 + (hash2(c, r, 60 + i) - 0.5) * 3;
    ctx.beginPath();
    ctx.moveTo(x - 10, y + off);
    ctx.quadraticCurveTo(x, y + off + 2, x + 10, y + off);
    ctx.stroke();
  }
}
function drawBridgeDecor(ctx, x, y) {
  if (state.bridgeDown) {
    ctx.strokeStyle = "#6d5133";
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(x - 2, y - 12); ctx.lineTo(x + 5, y - 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x - 3, y + 12); ctx.lineTo(x + 4, y + 3); ctx.stroke();
    ctx.strokeStyle = "rgba(230,240,248,0.6)";
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(x + 8, y - 4); ctx.lineTo(x + 9, y + 5); ctx.stroke();
    return;
  }
  // 木橋の橋板（川を上下に渡る向き）
  ctx.fillStyle = "#8a6d45";
  ctx.fillRect(x - 6, y - 13, 12, 26);
  ctx.strokeStyle = "#5d4630";
  ctx.lineWidth = 1;
  for (let i = -2; i <= 2; i++) {
    ctx.beginPath();
    ctx.moveTo(x - 6, y + i * 5 - 2.5);
    ctx.lineTo(x + 6, y + i * 5 - 2.5);
    ctx.stroke();
  }
  ctx.strokeStyle = "#4c3823";
  ctx.lineWidth = 1.6;
  ctx.strokeRect(x - 6, y - 13, 12, 26);
}
function drawFortIcon(ctx, x, y) {
  ctx.save();
  ctx.translate(x, y - 8);
  ctx.fillStyle = "#7d7466";
  ctx.beginPath();
  ctx.moveTo(-10, 7); ctx.lineTo(-7, 0); ctx.lineTo(7, 0); ctx.lineTo(10, 7);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#efe9da";
  ctx.fillRect(-6, -6, 12, 6);
  ctx.strokeStyle = "rgba(60,50,35,0.6)";
  ctx.lineWidth = 0.8;
  ctx.strokeRect(-6, -6, 12, 6);
  ctx.fillStyle = "#4c4438";
  ctx.beginPath();
  ctx.moveTo(-9, -6); ctx.lineTo(0, -11); ctx.lineTo(9, -6);
  ctx.closePath(); ctx.fill();
  ctx.restore();
}
function drawRoads(ctx) {
  const roadSet = new Set();
  for (let r = 0; r < SCENARIO.rows; r++)
    for (let c = 0; c < SCENARIO.cols; c++)
      if (SCENARIO.map[r][c] === "r") roadSet.add(key(c, r));
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const [w, col] of [[8, (SCENARIO.theme && SCENARIO.theme.roadEdge) || "rgba(160,145,105,0.9)"], [5, (SCENARIO.theme && SCENARIO.theme.roadFill) || "#f0e8d2"]]) {
    ctx.strokeStyle = col;
    ctx.lineWidth = w;
    ctx.beginPath();
    for (const k of roadSet) {
      const [c, r] = k.split(",").map(Number);
      const a = dcenter(c, r);
      for (const [nc, nr] of neighbors(c, r)) {
        if (!roadSet.has(key(nc, nr))) continue;
        if (key(nc, nr) < k) continue;
        const b = dcenter(nc, nr);
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
      }
    }
    ctx.stroke();
  }
}

// ---------- 地形の連続描画（0.21） ----------
// 林と築城線は、隣接する同種ヘックス同士を視覚的につなぎ、1ヘックス
// ごとの「スタンプ」ではなく、連続した森・防衛線として読めるようにする。
// 道路と同じく表示座標（dcenter）で結ぶため、盤面反転時もそのまま合う。
// 地形データと判定には一切触れない（表示のみの変更）。
function drawTerrainLinks(ctx) {
  // 築城線: 隣接する築城ヘックス同士を土塁の帯でつなぐ
  ctx.lineCap = "round";
  for (const [w, col] of [[11, (SCENARIO.theme && SCENARIO.theme.worksBandA) || "rgba(122,95,52,0.50)"], [5.5, (SCENARIO.theme && SCENARIO.theme.worksBandB) || "rgba(150,120,68,0.55)"]]) {
    ctx.strokeStyle = col;
    ctx.lineWidth = w;
    ctx.beginPath();
    for (let r = 0; r < SCENARIO.rows; r++) {
      for (let c = 0; c < SCENARIO.cols; c++) {
        if (SCENARIO.map[r][c] !== SCENARIO.worksChar) continue;
        const a = dcenter(c, r);
        for (const [nc, nr] of neighbors(c, r)) {
          if (SCENARIO.map[nr][nc] !== SCENARIO.worksChar) continue;
          if (key(nc, nr) < key(c, r)) continue;
          const b = dcenter(nc, nr);
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
        }
      }
    }
    ctx.stroke();
  }
  // 林: 隣接する林ヘックスとの間に木を足し、森がつながって見えるようにする
  for (let r = 0; r < SCENARIO.rows; r++) {
    for (let c = 0; c < SCENARIO.cols; c++) {
      if (SCENARIO.map[r][c] !== "w") continue;
      const a = dcenter(c, r);
      for (const [nc, nr] of neighbors(c, r)) {
        if (SCENARIO.map[nr][nc] !== "w") continue;
        if (key(nc, nr) < key(c, r)) continue;
        const b = dcenter(nc, nr);
        for (let i = 0; i < 2; i++) {
          const t = 0.38 + i * 0.24 + (hash2(c + nc, r + nr, 130 + i) - 0.5) * 0.1;
          const px = a.x + (b.x - a.x) * t + (hash2(c, r + nr, 140 + i) - 0.5) * 7;
          const py = a.y + (b.y - a.y) * t + (hash2(c + nr, r, 150 + i) - 0.5) * 6;
          drawTree(ctx, px, py, 0.75 + hash2(nc, nr, 160 + i) * 0.3);
        }
      }
    }
  }
}

// ---------- 連隊旗（様式化した識別意匠） ----------
// 各大隊（連隊）に固有の旗を、大隊IDから決定的に割り当てる。色の組と模様は
// ハッシュで選ぶ。スウェーデンは方形の連隊旗、ロシアは燕尾形で雰囲気を変える。
// 史実の連隊旗の正確な再現ではなく、識別用の様式化した意匠である。
const FLAG_PALETTES = [
  ["#f2c230", "#1d4e89"], ["#e8e4da", "#a52a21"], ["#2e6b34", "#e8e4da"],
  ["#20242c", "#f2c230"], ["#a52a21", "#e8e4da"], ["#1d4e89", "#e8e4da"],
  ["#e07b24", "#20242c"], ["#7fb2d9", "#e8e4da"], ["#7a1f2b", "#d9a441"],
  ["#e8e4da", "#2e6b34"], ["#d9a441", "#5b2d8e"], ["#31572c", "#f2c230"]
];
const FLAG_PATTERNS = ["cross", "hstripes", "vstripes", "solid", "diagonal", "canton", "quartered", "border"];
// 旗・色の識別キー（国民区別のある作品では nation、無ければ陣営ID）
function flagKeyOf(u) { return u.nation || u.side; }
// ユニットの色（玉・バーの基調色）。作品固有の配色は HOOKS.unitColors。
function unitColors(u) {
  if (HOOKS.unitColors) return HOOKS.unitColors(u);
  if (u.side === "sweden") return { base: "#26548f", dark: "#16345c", key: "swe", bar0: "#2a63a8", bar1: "#1a3f6e" };
  return { base: "#2f5c3a", dark: "#1d3a24", key: "rus", bar0: "#3a7048", bar1: "#22452b" };
}
function flagSpec(u) {
  const key = u.bn || (u.type === "art" ? "art" : u.id);
  const s = flagKeyOf(u) + ":" + key;
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) >>> 0;
  const fam = (SCENARIO.flagFamilies && SCENARIO.flagFamilies[flagKeyOf(u)]) || FLAG_PALETTES.map((_, i) => i);
  const pal = FLAG_PALETTES[fam[h % fam.length]];
  return { fg: pal[0], bg: pal[1], pattern: FLAG_PATTERNS[Math.floor(h / 16) % FLAG_PATTERNS.length] };
}
function flagPath(ctx, x, y, w, h, side) {
  ctx.beginPath();
  if (side === "rus" || side === FOE_SIDE) {
    // 燕尾形（旗の尾に切り込み）
    ctx.moveTo(x, y);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x + w * 0.7, y + h / 2);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x, y + h);
    ctx.closePath();
  } else {
    ctx.rect(x, y, w, h);
  }
}
function drawFlagCloth(ctx, x, y, w, h, spec, side) {
  ctx.save();
  flagPath(ctx, x, y, w, h, side);
  ctx.clip();
  ctx.fillStyle = spec.bg;
  ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
  ctx.fillStyle = spec.fg;
  const cx = x + w / 2, cy = y + h / 2;
  switch (spec.pattern) {
    case "cross":
      ctx.fillRect(cx - Math.max(0.8, w * 0.09), y, Math.max(1.6, w * 0.18), h);
      ctx.fillRect(x, cy - Math.max(0.7, h * 0.14), w, Math.max(1.4, h * 0.28));
      break;
    case "hstripes":
      ctx.fillRect(x, y + h / 3, w, h / 3);
      break;
    case "vstripes":
      ctx.fillRect(x + w / 3, y, w / 3, h);
      break;
    case "diagonal":
      ctx.beginPath();
      ctx.moveTo(x, y + h);
      ctx.lineTo(x + w, y);
      ctx.lineTo(x + w, y + h * 0.45);
      ctx.lineTo(x + w * 0.45, y + h);
      ctx.closePath();
      ctx.fill();
      break;
    case "canton":
      ctx.fillRect(x, y, w * 0.45, h * 0.52);
      break;
    case "quartered":
      ctx.fillRect(x, y, w / 2, h / 2);
      ctx.fillRect(x + w / 2, y + h / 2, w / 2, h / 2);
      break;
    case "border":
      ctx.strokeStyle = spec.fg;
      ctx.lineWidth = Math.max(1.1, h * 0.16);
      ctx.strokeRect(x + 0.7, y + 0.7, w - 1.4, h - 1.4);
      break;
    default: // solid: 中央に円章
      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(1.2, h * 0.26), 0, Math.PI * 2);
      ctx.fill();
  }
  ctx.restore();
  flagPath(ctx, x, y, w, h, side);
  ctx.strokeStyle = "rgba(30,25,15,0.55)";
  ctx.lineWidth = 0.7;
  ctx.stroke();
}

// ---------- 指揮官名（透け文字用） ----------
// シナリオデータに大隊長の人名は無いため、中隊と大隊長は所属大隊（連隊）名で
// 代用する。将軍と、人名を持つ指揮官（レーンスキョルド等）は自身の名を使う。
function commanderLabel(u) {
  if (u.type === "gen") return u.name;
  if (u.type === "cmd") {
    if (!/(大隊長|指揮官)$/.test(u.name)) return u.name;
    return u.bnName || u.name;
  }
  if (u.bnName) return u.bnName;
  if (u.bn) {
    const leader = state.units.find(v => v.bn === u.bn && (v.type === "cmd" || v.type === "gen"));
    if (leader) return commanderLabel(leader);
  }
  return u.name;
}

// ---------- ユニット図形（棒／玉の集合） ----------
// 隊形は図形の向きそのもので示す: 横隊＝正面と直交する横長、縦隊＝正面に
// 沿う縦長。「横」「縦」の文字による区別表示は置かない。図形はヘックス内に
// 収まる大きさとし、戦力数字は図形に重ならない専用バッジ（ヘックス右下）で
// 常に読めるようにする。
// 0.118: 歩兵・騎兵は棒をやめ、軍の色の小さな円（玉）の集合で描く。砲兵・
// 指揮官・将軍は従来どおり棒＋アイコン／文字のまま。
const BAR_LEN = 40, BAR_TH = 13;
const TYPE_GLYPH = { mus: "銃", pike: "パイク", cav: "騎", art: "砲", cmd: "長", gen: "将" };
// ---------- 玉の集合（0.118） ----------
// 隊形は玉の並びで示す: 横隊＝横に広く4列（この時代の歩兵の列数）、縦隊＝
// 正面方向に深い集合、方陣＝中空の四角。騎兵は3列で玉をやや大きめにする。
// 玉には左上のハイライトと下側の陰でごく薄い陰影をつける。スマホの描画
// 負荷を抑えるため、玉の集合は陣営×並びごとにオフスクリーンへ事前描画
// （スプライト化）し、毎フレームは drawImage で貼る。1ユニットの玉数は
// 歩兵40・方陣28・騎兵24。
const BALL_SS = 2; // スプライトの解像度倍率（ズーム時の粗さ防止）
const ballSpriteCache = {};
function ballPalette(u) {
  const c = unitColors(u);
  return { base: c.base, dark: c.dark, key: c.key };
}
// 玉の並び（ローカル座標。x は従来の棒の長軸方向、原点はユニット中心）。
// 横隊と縦隊は同じ格子で、回転角（shapeAng）の違いで意味が変わる:
// 横隊は格子の長辺が正面と直交し、縦隊は長辺が正面方向に沿う。
// 戻り値: {w, h（玉の外接寸法）, pts: [[x, y, r], ...]}
function ballLayout(u) {
  const pts = [];
  if (u.type === "cav") {
    const sp = 4.8, r = 2.4;
    for (let j = 0; j < 3; j++) for (let i = 0; i < 8; i++)
      pts.push([(i - 3.5) * sp, (j - 1) * sp, r]);
    return { w: 7 * sp + r * 2, h: 2 * sp + r * 2, pts };
  }
  const sp = 4.2, r = 2.05;
  if (u.form === "square") {
    const n = 8, span = (n - 1) * sp;
    for (let i = 0; i < n; i++) {
      pts.push([-span / 2 + i * sp, -span / 2, r], [-span / 2 + i * sp, span / 2, r]);
      if (i > 0 && i < n - 1) pts.push([-span / 2, -span / 2 + i * sp, r], [span / 2, -span / 2 + i * sp, r]);
    }
    const s = span + r * 2;
    return { w: s, h: s, pts };
  }
  for (let j = 0; j < 4; j++) for (let i = 0; i < 10; i++)
    pts.push([(i - 4.5) * sp, (j - 1.5) * sp, r]);
  return { w: 9 * sp + r * 2, h: 3 * sp + r * 2, pts };
}
function ballSprite(u) {
  const pal = ballPalette(u);
  const kind = u.type === "cav" ? "cav" : (u.form === "square" ? "square" : "grid");
  const key = pal.key + "|" + kind;
  let spr = ballSpriteCache[key];
  if (spr) return spr;
  const lay = ballLayout(u);
  const pad = 2;
  const cv = document.createElement("canvas");
  cv.width = Math.ceil((lay.w + pad * 2) * BALL_SS);
  cv.height = Math.ceil((lay.h + pad * 2) * BALL_SS);
  const c = cv.getContext("2d");
  c.scale(BALL_SS, BALL_SS);
  c.translate(pad + lay.w / 2, pad + lay.h / 2);
  for (const pt of lay.pts) {
    const px = pt[0], py = pt[1], r = pt[2];
    c.save();
    c.beginPath();
    c.arc(px, py, r, 0, Math.PI * 2);
    c.clip();
    c.fillStyle = pal.base;
    c.fillRect(px - r, py - r, r * 2, r * 2);
    c.fillStyle = pal.dark; // 下側の陰
    c.beginPath();
    c.ellipse(px, py + r * 0.95, r * 1.05, r * 0.75, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "rgba(255,255,255,0.5)"; // 左上のハイライト
    c.beginPath();
    c.ellipse(px - r * 0.34, py - r * 0.38, r * 0.42, r * 0.3, -0.6, 0, Math.PI * 2);
    c.fill();
    c.restore();
    c.beginPath();
    c.arc(px, py, r, 0, Math.PI * 2);
    c.strokeStyle = "rgba(15,15,12,0.3)";
    c.lineWidth = 0.5;
    c.stroke();
  }
  spr = { cv, w: lay.w + pad * 2, h: lay.h + pad * 2, fw: lay.w, fh: lay.h };
  ballSpriteCache[key] = spr;
  return spr;
}
// ---------- 兵種アイコン（シルエット） ----------
// 銃兵・パイク・騎兵・砲兵は文字ではなく描画アイコンで示す。座標系はユニット
// の正面（facing の軸）方向を +x とするローカル座標で、アイコンは正面を向く。
// 小さなサイズとズームの両方で判別できるよう、単純な形＋濃い縁取り＋影で描く。
function drawTypeIcon(ctx, type, x, y, axis) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(axis);
  ctx.shadowColor = "rgba(18,18,14,0.6)";
  ctx.shadowBlur = 2;
  ctx.fillStyle = "#fff6e0";
  ctx.strokeStyle = "rgba(24,22,16,0.75)";
  ctx.lineWidth = 0.8;
  ctx.lineJoin = "round";
  if (type === "pike") {
    // 斜めの長い槍（穂先つき）
    ctx.strokeStyle = "#fff6e0";
    ctx.lineWidth = 2.1;
    ctx.beginPath();
    ctx.moveTo(-11, 7);
    ctx.lineTo(8, -6);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(12.6, -9.1);
    ctx.lineTo(9.0, -4.5);
    ctx.lineTo(7.0, -7.5);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "rgba(24,22,16,0.75)";
    ctx.lineWidth = 0.7;
    ctx.stroke();
  } else if (type === "mus") {
    // 小銃（銃身と銃床）
    ctx.beginPath();
    ctx.moveTo(-12, 4.6);
    ctx.lineTo(-12, 0.6);
    ctx.lineTo(-3, -0.9);
    ctx.lineTo(12, -0.9);
    ctx.lineTo(12, 1.0);
    ctx.lineTo(-3, 1.0);
    ctx.lineTo(-8, 3.4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillRect(-1, 1.7, 11, 0.9); // 槊杖
  } else if (type === "art") {
    // 大砲（砲身＋車輪）
    ctx.beginPath();
    ctx.moveTo(-7, -2.3);
    ctx.lineTo(8, -3.3);
    ctx.lineTo(8, 3.3);
    ctx.lineTo(-7, 2.3);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(-8.4, 0, 1.7, 0, Math.PI * 2); // 砲尾のつまみ
    ctx.fill();
    ctx.beginPath();
    ctx.arc(-1.5, 5.0, 4.3, 0, Math.PI * 2); // 車輪（濃い縁→白の順で二重に描く）
    ctx.strokeStyle = "rgba(24,22,16,0.8)";
    ctx.lineWidth = 2.8;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(-1.5, 5.0, 4.3, 0, Math.PI * 2);
    ctx.strokeStyle = "#fff6e0";
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(-1.5, 5.0, 1.1, 0, Math.PI * 2); // 車軸
    ctx.fill();
  } else if (type === "cav") {
    // 馬の頭部
    ctx.beginPath();
    ctx.moveTo(-3.2, -8.2); // 耳
    ctx.lineTo(-0.8, -6.2); // 頭頂
    ctx.quadraticCurveTo(3.5, -5.2, 6.2, -2.6); // 額
    ctx.lineTo(9.2, 1.2); // 鼻先
    ctx.quadraticCurveTo(9.4, 3.0, 7.2, 3.4); // 口元
    ctx.lineTo(3.4, 3.2); // 顎
    ctx.quadraticCurveTo(0.5, 3.0, -0.6, 5.2); // 喉
    ctx.lineTo(-2.2, 8.2); // 首の前側
    ctx.lineTo(-5.4, 8.2); // 首の付け根
    ctx.quadraticCurveTo(-6.2, 2.0, -5.6, -3.4); // たてがみ側
    ctx.lineTo(-4.6, -6.4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "rgba(24,22,16,0.85)";
    ctx.beginPath();
    ctx.arc(2.2, -1.6, 0.95, 0, Math.PI * 2); // 目
    ctx.fill();
  }
  ctx.restore();
}
function drawUnit(ctx, u, now) {
  let rp = renderPos.get(u.id);
  if (!rp) {
    const ctr = dcenter(u.col, u.row);
    rp = { x: ctr.x, y: ctr.y };
    renderPos.set(u.id, rp);
  }
  // 向きの楔と戦力バッジは拡大時のみ出す（detailZoom のコメント参照）
  const showDetail = detailZoom();
  let x = rp.x, y = rp.y;
  // 白兵の踏み込み（0.117）: 攻撃したユニットが相手の方向へ少し寄って戻る
  const lg = lungeFx.get(u.id);
  if (lg) {
    const la = (now - lg.t0) / 450;
    if (la >= 0 && la <= 1) {
      const s = Math.sin(la * Math.PI) * HEX_SIZE * 0.36;
      x += lg.dx * s; y += lg.dy * s;
    }
  }
  const done = state.phase === state.player && u.side === state.player && (u.attacked || (u.moved && u.mpLeft <= 0));
  const axis = -Math.PI / 3 * u.face - Math.PI / 6 + (flipped ? Math.PI : 0); // 正面の軸（頂点方向。反転時は表示に合わせて180°回す）
  const column = isInfantry(u) && u.form === "column";
  const barAng = column ? axis : axis + Math.PI / 2;
  // 方陣は回転なしで描く（棒時代は一辺30pxの正方形、0.118 からは玉の中空の四角）
  const square = isInfantry(u) && u.form === "square";
  // 歩兵・騎兵は玉の集合、砲兵・指揮官・将軍は従来の棒で描く
  const spr = (u.type === "mus" || u.type === "pike" || u.type === "cav") ? ballSprite(u) : null;
  const shapeW = spr ? spr.fw : (square ? 30 : BAR_LEN), shapeH = spr ? spr.fh : (square ? 30 : BAR_TH);
  // 混乱の震え（0.117）: 混乱が発生した直後の約0.6秒だけ、図形を小さく傾けて震わせる（0.118 からは玉の集合にも効く）
  let wob = 0;
  const wt0 = wobbleFx.get(u.id);
  if (wt0 !== undefined) {
    const wa = (now - wt0) / 600;
    if (wa >= 0 && wa <= 1) wob = Math.sin(wa * Math.PI * 3) * 0.055 * (1 - wa);
  }
  const shapeAng = (square ? 0 : barAng) + wob;
  const bCos = Math.cos(barAng), bSin = Math.sin(barAng);
  ctx.save();
  ctx.globalAlpha = done ? 0.55 : 1;
  // 影
  ctx.save();
  ctx.translate(x + 2, y + 3);
  ctx.rotate(shapeAng);
  roundRectPath(ctx, -shapeW / 2, -shapeH / 2, shapeW, shapeH, 4);
  ctx.fillStyle = "rgba(30,35,45,0.3)";
  ctx.fill();
  ctx.restore();
  // 本体: 歩兵・騎兵は玉の集合（スプライト）、それ以外は棒（方陣は四角形）
  if (spr) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(shapeAng);
    ctx.drawImage(spr.cv, -spr.w / 2, -spr.h / 2, spr.w, spr.h);
    ctx.restore();
  } else {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(shapeAng);
  const grad = ctx.createLinearGradient(0, -shapeH / 2, 0, shapeH / 2);
  { const uc = unitColors(u); grad.addColorStop(0, uc.bar0); grad.addColorStop(1, uc.bar1); }
  roundRectPath(ctx, -shapeW / 2, -shapeH / 2, shapeW, shapeH, 4);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.lineWidth = u.hq ? 2.4 : 1.3;
  ctx.strokeStyle = u.hq ? "#f2c230" : "#eef0e6";
  ctx.stroke();
  if (square) {
    // 方陣の内枠（隊列の二重の枠取りで棒と見分けやすくする）
    roundRectPath(ctx, -shapeW / 2 + 5, -shapeH / 2 + 5, shapeW - 10, shapeH - 10, 2);
    ctx.strokeStyle = "rgba(255,252,240,0.4)";
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  ctx.restore();
  }
  // 選択パルス（図形の外形に沿わせる）
  if (state.selected === u) {
    const pad = 3 + Math.sin(now / 220) * 0.8;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(shapeAng);
    roundRectPath(ctx, -shapeW / 2 - pad, -shapeH / 2 - pad, shapeW + pad * 2, shapeH + pad * 2, 6);
    ctx.strokeStyle = "#ffdf3a";
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.restore();
  }
  // 連隊旗（0.21 で旗を大隊長へ集約）: 大きな連隊旗は大隊長・将軍だけが
  // 持ち（従来より一回り大きくした）、大隊所属の中隊は細い小旗（ペナント）
  // に替えた。全体表示で戦列が旗の縞模様に見える問題への対処で、史実でも
  // 軍旗は大隊単位で持つものに近い。大隊に属さない独立ユニット（砲兵
  // など）は従来の旗のまま（0.110 で布を約2倍にし、取り付け位置をバーの
  // 左端の外側かつ上方へずらした形を維持する）。
  const spec = flagSpec(u);
  if (u.type === "cmd" || u.type === "gen") {
    ctx.strokeStyle = "#3a2c18";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, y - 30);
    ctx.stroke();
    drawFlagCloth(ctx, x + 1.2, y - 30, 22, 14, spec, flagKeyOf(u));
  } else if (u.bn) {
    // 大隊所属中隊の細い小旗: 竿は短く、布は細長いペナントにする
    const fx = square ? x - 12 : x - bCos * (shapeW / 2 + 3), fy = square ? y - 12 : y - bSin * (shapeW / 2 + 3);
    ctx.strokeStyle = "#3a2c18";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(fx, fy + 2);
    ctx.lineTo(fx, fy - 9);
    ctx.stroke();
    drawFlagCloth(ctx, fx - 0.5, fy - 14.5, 10.5, 5.5, spec, flagKeyOf(u));
  } else {
    const fx = square ? x - 12 : x - bCos * (shapeW / 2 + 3), fy = square ? y - 12 : y - bSin * (shapeW / 2 + 3);
    ctx.strokeStyle = "#3a2c18";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(fx, fy + 2);
    ctx.lineTo(fx, fy - 14);
    ctx.stroke();
    drawFlagCloth(ctx, fx - 1, fy - 27, 20, 13, spec, flagKeyOf(u));
  }
  // 指揮官名の透け文字（ウォーターマーク）。読み取りを妨げない薄さにする
  ctx.fillStyle = "rgba(255,252,240,0.17)";
  ctx.font = "bold 11px 'Hiragino Kaku Gothic ProN', 'Yu Gothic', sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(commanderLabel(u), x, y + 0.5);
  // 兵種表示（棒の中央）: 銃兵・パイク・騎兵・砲兵はシルエットアイコン、
  // 指揮官（長／将）は旗があるため従来どおり文字で示す
  if (u.type === "cmd" || u.type === "gen") {
    ctx.fillStyle = "#fff8ea";
    ctx.font = "bold 10px 'Hiragino Kaku Gothic ProN', 'Yu Gothic', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(TYPE_GLYPH[u.type], x, y - 0.5);
  } else {
    drawTypeIcon(ctx, u.type, x, y, axis);
  }
  // 精鋭マーク
  if (u.quality === 2) {
    ctx.fillStyle = "#ffd94a";
    ctx.font = "bold 8px sans-serif";
    ctx.fillText("★", x + 17, y - 10);
  }
  // 向きマーカー（楔）: 正面の軸（頂点方向）を指す。縦隊では棒の先端の先に置く
  // 方陣は全方向が正面のため楔は付けない。全体表示では隠す（表示改善・2026-12-08）
  if (!square && showDetail) {
    const ca = Math.cos(axis), sa = Math.sin(axis);
    const off = (column ? shapeW : shapeH) / 2 + 8;
    const tipX = x + ca * (off + 6), tipY = y + sa * (off + 6);
    const bx = x + ca * (off - 4), by = y + sa * (off - 4);
    const px = -sa, py = ca;
    ctx.beginPath();
    ctx.moveTo(bx + px * 5.2, by + py * 5.2);
    ctx.lineTo(tipX, tipY);
    ctx.lineTo(bx - px * 5.2, by - py * 5.2);
    ctx.closePath();
    ctx.fillStyle = "#ffd94a";
    ctx.fill();
    ctx.strokeStyle = "rgba(40,32,10,0.85)";
    ctx.lineWidth = 1.1;
    ctx.stroke();
  }
  // 隊形の乱れ（図形の下端の帯）
  if ((u.disorderTurns || 0) > 0) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(shapeAng);
    roundRectPath(ctx, -shapeW / 2 + 2, shapeH / 2 - 3.4, shapeW - 4, 3, 1.5);
    ctx.fillStyle = "rgba(255,130,40,0.85)";
    ctx.fill();
    ctx.restore();
  }
  // ステップロス（図形を暗く沈ませる）
  if (u.str < u.maxStr) {
    const severity = 1 - u.str / u.maxStr;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(shapeAng);
    roundRectPath(ctx, -shapeW / 2, -shapeH / 2, shapeW, shapeH, 4);
    ctx.fillStyle = `rgba(52,48,44,${0.16 + severity * 0.3})`;
    ctx.fill();
    ctx.restore();
  }
  // 戦力バッジ（ヘックス右下の固定位置・最後に描くので棒や旗に隠れない）。
  // 全体表示では隠す（表示改善・2026-12-08）
  if (showDetail) {
    const bx = x + 14.5, by = y + 13;
    ctx.beginPath();
    ctx.arc(bx, by, 7.4, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(22,26,34,0.82)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255,248,234,0.65)";
    ctx.lineWidth = 0.9;
    ctx.stroke();
    ctx.fillStyle = "#fff8ea";
    ctx.font = "bold 10px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(u.str), bx, by + 0.5);
  }
  ctx.restore();
}

// ---------- 選択中ユニットの盤面ラベル（引き出し線つき・透け表示） ----------
// ユニットを選択すると、その中隊名と所属大隊名を、ユニットから少し
// 離れた位置に半透明のラベルで示し、ユニットとラベルを「斜め＋水平」の
// 引き出し線で結ぶ（地図の注記ラベルの様式）。従来はユニットの真上に
// 重ねていたため、攻撃時に戦闘アニメーション（煙・閃光・損害数）が
// ラベルに隠れて見づらいという実機フィードバックを受けて 0.120 で変更。
// 離れる分、文字は少し大きくし、背景・文字とも少し透明にして盤面が
// うっすら透けるようにした。ビュー変換の中で描くためズームに追随し、
// 選択を外すと消える。0.22 では引き出し線を長くしてラベルをさらに
// 離した（横隊で並んだ隣のユニットに当たらないようにするため）。
function drawSelectionLabel(ctx) {
  const u = state.selected;
  if (!u || !onMap(u)) return;
  const rp = renderPos.get(u.id);
  const ctr = rp || dcenter(u.col, u.row);
  const x = ctr.x, y = ctr.y;
  const lines = [u.name];
  if (u.bnName) lines.push(u.bnName);
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  let w = 0;
  ctx.font = "bold 13px 'Hiragino Kaku Gothic ProN', 'Yu Gothic', sans-serif";
  w = Math.max(w, ctx.measureText(lines[0]).width || 0);
  if (lines[1]) {
    ctx.font = "11px 'Hiragino Kaku Gothic ProN', 'Yu Gothic', sans-serif";
    w = Math.max(w, ctx.measureText(lines[1]).width || 0);
  }
  if (!(w > 0)) w = 76; // 計測できない環境向けの保険
  const bw = w + 22, bh = lines.length > 1 ? 40 : 26;
  // いま見えている範囲（ワールド座標）。取れない環境では盤面全体で代用
  let visL = 0, visT = 0, visR = worldW(), visB = worldH();
  const cv = document.getElementById("map");
  if (cv && view.k > 0) {
    visL = -view.tx / view.k;
    visT = -view.ty / view.k;
    visR = (cv.width - view.tx) / view.k;
    visB = (cv.height - view.ty) / view.k;
  }
  // 左右の向き：戦闘アニメーションの最中は、対象（防御側）の反対側へ
  // 出して演出と重ならないようにする。それ以外は盤面の中央より右の
  // ユニットは左側、左のユニットは右側へ出す（盤面端では反対側へ回す）
  let sx = x > (visL + visR) / 2 ? -1 : 1;
  for (let i = combatFx.length - 1; i >= 0; i--) {
    if (performance.now() - combatFx[i].t0 <= 1400) {
      sx = combatFx[i].x >= x ? -1 : 1;
      break;
    }
  }
  let sy = -1; // 上下は上側を基本とする
  // 引き出し線の幾何：ユニットの斜めの縁を起点に、斜めへ伸ばして
  // 水平に折れ、ラベルの脇（縦中央）へつなぐ。0.22 では実機フィード
  // バックを受けて各区間を長くし、ラベルをユニットからさらに離した
  // （ラベルの近い側の端まで横 約48→72、縦の中心まで 約28→44）。
  // 横隊で横に並んだときに、隣のユニットのカウンターや旗へラベルが
  // 重ならないようにするため
  const geom = (gsx, gsy) => {
    const sxp = x + gsx * 18, syp = y + gsy * 12; // 線の起点（ユニットの縁）
    const ex = sxp + gsx * 32, ey = syp + gsy * 32; // 折れ点
    const bx = gsx > 0 ? ex + 22 : ex - 22 - bw; // ラベルの左端
    const by = ey - bh / 2; // ラベルの上端（折れ点の高さに縦中央を合わせる）
    return { sxp, syp, ex, ey, bx, by };
  };
  let g = geom(sx, sy);
  if (g.by < visT + 6) { sy = 1; g = geom(sx, sy); } // 上端では下側に出す
  if (g.by + bh > visB - 6 && sy > 0) { sy = -1; g = geom(sx, sy); }
  if (g.bx < visL + 6 || g.bx + bw > visR - 6) { // 左右の端では反対側へ回す
    sx = -sx;
    g = geom(sx, sy);
  }
  // 引き出し線（斜め＋水平）と起点の丸
  ctx.beginPath();
  ctx.moveTo(g.sxp, g.syp);
  ctx.lineTo(g.ex, g.ey);
  ctx.lineTo(sx > 0 ? g.bx : g.bx + bw, g.ey);
  ctx.strokeStyle = "rgba(28,32,42,0.55)";
  ctx.lineWidth = 1.1;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(g.sxp, g.syp, 1.9, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(28,32,42,0.6)";
  ctx.fill();
  // ラベル本体（従来より少し透明にし、盤面がうっすら透けるように）
  roundRectPath(ctx, g.bx, g.by, bw, bh, 6);
  ctx.fillStyle = "rgba(22,27,36,0.60)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255,248,234,0.38)";
  ctx.lineWidth = 0.8;
  ctx.stroke();
  const cxT = g.bx + bw / 2;
  ctx.fillStyle = "rgba(255,252,240,0.94)";
  ctx.font = "bold 13px 'Hiragino Kaku Gothic ProN', 'Yu Gothic', sans-serif";
  ctx.fillText(lines[0], cxT, g.by + (lines.length > 1 ? 13 : bh / 2 + 0.5));
  if (lines[1]) {
    ctx.font = "11px 'Hiragino Kaku Gothic ProN', 'Yu Gothic', sans-serif";
    ctx.fillStyle = "rgba(255,252,240,0.80)";
    ctx.fillText(lines[1], cxT, g.by + 30);
  }
  ctx.restore();
}

// ---------- 包囲される要塞の煙 ----------
function drawFortressSmoke(ctx, now) {
  const ctr = dcenter(SCENARIO.smokeAt.col, SCENARIO.smokeAt.row);
  const fx0 = ctr.x, fy = ctr.y - 14;
  for (let i = 0; i < 8; i++) {
    const age = ((now / 3200) + i / 8) % 1;
    const sx = fx0 + Math.sin(age * 5 + i * 1.7) * 3 + age * 10;
    const sy = fy - age * 30;
    const sr = 2.2 + age * 6;
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(100,98,95,${0.28 * (1 - age) * Math.min(1, age * 7)})`;
    ctx.fill();
  }
}

// ---------- 戦闘演出（フラッシュ＋ダイス） ----------
function drawCombatFx(ctx, now) {
  const pips = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
  for (const f of combatFx) {
    const age = now - f.t0;
    if (age < 0 || age > 1400) continue;
    if (age < 480) {
      const p = age / 480;
      ctx.beginPath();
      ctx.arc(f.x, f.y, 6 + p * 26, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255,214,90,${0.85 * (1 - p)})`;
      ctx.lineWidth = 3 * (1 - p) + 0.5;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(f.x, f.y, 15 * (1 - p) + 3, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255,240,180,${0.35 * (1 - p)})`;
      ctx.fill();
    }
    const pop = age < 130 ? 0.55 + 0.45 * (age / 130) : 1;
    const fade = age > 1050 ? Math.max(0, 1 - (age - 1050) / 350) : 1;
    const s = 24 * pop;
    const dx = f.x - s / 2, dy = f.y - HEX_SIZE - s - 4;
    ctx.save();
    ctx.globalAlpha = fade;
    roundRectPath(ctx, dx, dy, s, s, 5 * pop);
    ctx.fillStyle = "#fffdf4";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#4a3a20";
    ctx.stroke();
    ctx.fillStyle = f.die === 1 ? "#b03a2e" : "#33302a";
    for (const p of pips[f.die]) {
      const gx = (p % 3 - 1) * s * 0.26, gy = (Math.floor(p / 3) - 1) * s * 0.26;
      ctx.beginPath();
      ctx.arc(f.x + gx, dy + s / 2 + gy, s * 0.085, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

// ---------- 吹雪 ----------
// 風は史実の西（画面の下）から東（画面の上）へ吹く。雪は上へ流れる。
function ensureSnow(w, h) {
  if (snowFlakes) return;
  snowFlakes = [];
  for (let i = 0; i < 190; i++) {
    snowFlakes.push({
      x: GameRNG.fx() * w, y: GameRNG.fx() * h,
      r: 1 + GameRNG.fx() * 1.9, sp: 130 + GameRNG.fx() * 190,
      drift: 26 + GameRNG.fx() * 40, ph: GameRNG.fx() * Math.PI * 2
    });
  }
}
function updateSnow(dt, w, h, now) {
  ensureSnow(w, h);
  const s = dt / 1000;
  const vy = flipped ? 1 : -1; // 反転時は雪の流れも逆にする（風は史実の西から東へ。0.115）
  for (const d of snowFlakes) {
    d.y += vy * d.sp * s;
    d.x += (Math.sin(now / 500 + d.ph) * 22 + d.drift * 0.3) * s * (flipped ? -1 : 1);
    if (vy < 0 && d.y < -6) { d.y = h + 6; d.x = GameRNG.fx() * w; }
    if (vy > 0 && d.y > h + 6) { d.y = -6; d.x = GameRNG.fx() * w; }
    if (!flipped && d.x > w + 6) { d.x = -6; d.y = GameRNG.fx() * h; }
    if (flipped && d.x < -6) { d.x = w + 6; d.y = GameRNG.fx() * h; }
  }
}
function drawSnow(ctx, w, h) {
  ctx.fillStyle = "rgba(200,214,228,0.13)";
  ctx.fillRect(0, 0, w, h);
  if (!snowFlakes) return;
  ctx.fillStyle = "rgba(250,252,255,0.8)";
  for (const d of snowFlakes) {
    ctx.beginPath();
    ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
    ctx.fill();
  }
}

// ---------- 演出の更新とアニメーションループ ----------
function updateFx(dt, now) {
  const canvas = document.getElementById("map");
  const f = 1 - Math.exp(-dt / 85);
  for (const u of state.units) {
    if (!onMap(u)) continue;
    const ctr = dcenter(u.col, u.row);
    const rp = renderPos.get(u.id);
    if (!rp) { renderPos.set(u.id, { x: ctr.x, y: ctr.y }); continue; }
    const dx = ctr.x - rp.x, dy = ctr.y - rp.y;
    if (Math.hypot(dx, dy) > HEX_SIZE * 4) { rp.x = ctr.x; rp.y = ctr.y; }
    else { rp.x += dx * f; rp.y += dy * f; }
  }
  for (let i = combatFx.length - 1; i >= 0; i--) {
    if (now - combatFx[i].t0 > 1450) combatFx.splice(i, 1);
  }
  for (let i = smokeFx.length - 1; i >= 0; i--) {
    if (now - smokeFx[i].t0 > smokeFx[i].dur + 80) smokeFx.splice(i, 1);
  }
  for (let i = clashFx.length - 1; i >= 0; i--) {
    if (now - clashFx[i].t0 > 300) clashFx.splice(i, 1);
  }
  for (let i = floatFx.length - 1; i >= 0; i--) {
    if (now - floatFx[i].t0 > floatFx[i].dur + 40) floatFx.splice(i, 1);
  }
  for (const [id, t0] of wobbleFx) if (now - t0 > 650) wobbleFx.delete(id);
  for (const [id, l] of lungeFx) if (now - l.t0 > 500) lungeFx.delete(id);
  const storm = isBlizzard() && (state.phase !== "over" || endStormHold);
  if (storm) updateSnow(dt, canvas.width, canvas.height, now);
  sfx("syncSnow", storm);
}
let lastFrameT = 0;
function animate(t) {
  const dt = lastFrameT ? Math.min(64, t - lastFrameT) : 16;
  lastFrameT = t;
  updateFx(dt, t);
  draw(t);
  requestAnimationFrame(animate);
}

// ---------- 描画本体 ----------
function draw(now) {
  if (now === undefined) now = performance.now();
  const canvas = document.getElementById("map");
  const ctx = canvas.getContext("2d");
  const W = canvas.width, H = canvas.height;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  // キャンバス全面に机の天板を描く（フィット時のレターボックス余白が
  // 真っ白や残像にならないように）。紙テクスチャはビュー変換の中で
  // ワールドの範囲だけに敷く。盤面の表示矩形には柔らかい影を落とし、
  // 机の上に地図を広げた見た目にする（表示改善・2026-12-08）
  ctx.drawImage(getDesk(W, H), 0, 0);
  ctx.save();
  ctx.shadowColor = "rgba(15,8,2,0.55)";
  ctx.shadowBlur = 18;
  ctx.shadowOffsetX = 6;
  ctx.shadowOffsetY = 9;
  ctx.fillStyle = "#4e3a26";
  ctx.fillRect(view.tx, view.ty, WORLD_W * view.k, WORLD_H * view.k);
  ctx.restore();
  // ワールド描画（地形・ハイライト・ラベル・ユニット・演出）はビュー変換を通す
  ctx.save();
  ctx.setTransform(view.k, 0, 0, view.k, view.tx, view.ty);
  ctx.drawImage(getPaper(WORLD_W, WORLD_H), 0, 0);
  // 砲撃時の画面の微振動（0.117。演出のみ）
  const shAge = now - shakeT0;
  if (shAge >= 0 && shAge < 380) {
    const sd = 1 - shAge / 380;
    ctx.translate(Math.sin(shAge * 0.09) * shakeAmp * sd, Math.cos(shAge * 0.113) * shakeAmp * 0.7 * sd);
  }
  // 背景の絵図（0.25）: 読み込み済みならワールド全面に敷く。盤面反転
  // 時は dcenter と同じ点対称（中心に対する180°回転）で描き、地形の
  // 位置が反転表示のヘックスと一致するようにする
  const usePainting = paintingReady();
  if (usePainting) {
    ctx.save();
    if (flipped) {
      ctx.translate(WORLD_W / 2, WORLD_H / 2);
      ctx.rotate(Math.PI);
      ctx.translate(-WORLD_W / 2, -WORLD_H / 2);
    }
    ctx.drawImage(mapPainting, 0, 0, WORLD_W, WORLD_H);
    ctx.restore();
  }
  for (let r = 0; r < SCENARIO.rows; r++) {
    for (let c = 0; c < SCENARIO.cols; c++) {
      const { x, y } = dcenter(c, r);
      const ch = SCENARIO.map[r][c];
      if (!usePainting) {
        const t = terrainAt(c, r);
        hexPath(ctx, x, y, HEX_SIZE - 1);
        ctx.fillStyle = t.color;
        ctx.fill();
        const v = hash2(c, r, 90);
        hexPath(ctx, x, y, HEX_SIZE - 1);
        ctx.fillStyle = v > 0.5
          ? `rgba(255,255,252,${(v - 0.5) * 0.10})`
          : `rgba(80,90,110,${(0.5 - v) * 0.10})`;
        ctx.fill();
      }
      // 0.21: ヘックス線は細く薄くし、盤面が「絵図」として読めるようにする
      // （0.25: 絵図の上にも従来どおり薄く重ねる）
      // （0.26: 実機フィードバックを受け、格子がきちんと読めるよう
      //   不透明度 0.20→0.38、幅 0.8→1.1 に視認性を引き上げた）
      hexPath(ctx, x, y, HEX_SIZE - 1);
      ctx.strokeStyle = "rgba(90,95,100,0.38)";
      ctx.lineWidth = 1.1;
      ctx.stroke();
      if (!usePainting) {
        if (flipped) {
          // 装飾の向きも盤面に合わせて180°回す（土塁の杭の向きなど）
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(Math.PI);
          drawDecor(ctx, ch, 0, 0, c, r);
          ctx.restore();
        } else {
          drawDecor(ctx, ch, x, y, c, r);
        }
      } else if (HOOKS.drawPaintingOverlay) {
        // 絵図の上に重ねる作品固有の変化（例：落ちた橋）
        HOOKS.drawPaintingOverlay(ctx, ch, x, y);
      }
    }
  }
  if (!usePainting) {
    drawTerrainLinks(ctx);
    drawRoads(ctx);
  }
  // 行動済みユニットのヘクスを薄く暗くする（地形・道路の後、ハイライト
  // 類より前に描くので、ハイライトとユニット自体の見た目は損なわない。
  // 「行動済み」の定義は drawUnit の done と同じ＝自軍フェイズで、攻撃済み
  // か、移動力を使い切った（隊形変更で使い切った場合を含む）自軍ユニット）
  if (state.phase === state.player) {
    ctx.fillStyle = "rgba(40,43,50,0.27)";
    const doneHexes = new Set();
    for (const u of state.units) {
      if (!onMap(u) || u.side !== state.player || !(u.attacked || (u.moved && u.mpLeft <= 0))) continue;
      const k = key(u.col, u.row);
      if (doneHexes.has(k)) continue;
      doneHexes.add(k);
      const { x, y } = dcenter(u.col, u.row);
      hexPath(ctx, x, y, HEX_SIZE - 1);
      ctx.fill();
    }
  }
  // 選択中ユニットの正面（正面ペア＋射程内の正面の扇形）
  if (state.selected && state.phase === state.player && onMap(state.selected)) {
    const u = state.selected;
    const arcKeys = new Set();
    const ns = neighbors(u.col, u.row);
    for (let i = 0; i < ns.length; i++) {
      if (relOffset(u.face, i) <= 1) arcKeys.add(key(ns[i][0], ns[i][1]));
    }
    const rng = u.type === "art" ? ART_RANGE : u.type === "mus" ? MUSKET_RANGE : 0;
    if (rng > 0) {
      for (let r = 0; r < SCENARIO.rows; r++) {
        for (let c = 0; c < SCENARIO.cols; c++) {
          const d = distance(u.col, u.row, c, r);
          if (d >= 1 && d <= rng && inFrontFan(u, c, r)) {
            arcKeys.add(key(c, r));
          }
        }
      }
    }
    for (const k of arcKeys) {
      const [c, r] = k.split(",").map(Number);
      const { x, y } = dcenter(c, r);
      hexPath(ctx, x, y, HEX_SIZE - 2);
      ctx.fillStyle = "rgba(255,255,255,0.20)";
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.55)";
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }
  // 移動可能ヘックス
  if (state.selected && state.phase === state.player) {
    for (const [k, entry] of state.reachable.entries()) {
      const [c, r] = k.split(",").map(Number);
      const { x, y } = dcenter(c, r);
      hexPath(ctx, x, y, HEX_SIZE - 2);
      ctx.fillStyle = entry.turned ? "rgba(255,186,110,0.45)" : "rgba(255,244,196,0.42)";
      ctx.fill();
      ctx.strokeStyle = entry.turned ? "rgba(170,95,25,0.9)" : "rgba(150,112,36,0.9)";
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, 2, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(130,98,32,0.55)";
      ctx.fill();
    }
  }
  // 選択中の指揮官（大隊長・将軍）の指揮範囲。設定（狭め／標準／広め）が反映される
  if (state.selected && onMap(state.selected) && cmdRadiusOf(state.selected) > 0) {
    const u = state.selected;
    const R = cmdRadiusOf(u);
    for (let r = 0; r < SCENARIO.rows; r++) {
      for (let c = 0; c < SCENARIO.cols; c++) {
        if (distance(u.col, u.row, c, r) <= R) {
          const { x, y } = dcenter(c, r);
          hexPath(ctx, x, y, HEX_SIZE - 2);
          ctx.fillStyle = "rgba(110,190,255,0.13)";
          ctx.fill();
          ctx.strokeStyle = "rgba(110,190,255,0.4)";
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      }
    }
  }
  // 地名（表示改善・2026-12-08）：古地図風の書き文字として、墨色の
  // 明朝で従来（10px）より大幅に大きく描き、全体表示でも読める
  // ようにした。絵図へ焼き込まずにこの層（絵図の直上・ユニット
  // より下）で描くのは、盤面反転時も文字を正立に保つため
  // （エンジンの文字は常に正立が原則）。大きさはシナリオ側
  // labels の size で地名ごとに調整でき、未指定は 19。
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const lb of SCENARIO.labels) {
    const { x, y } = dcenter(lb.col, lb.row);
    const size = lb.size || 19;
    ctx.font = `bold ${size}px 'Hiragino Mincho ProN', 'Yu Mincho', serif`;
    const ty = y + HEX_SIZE * 0.55;
    ctx.lineWidth = Math.max(3, size / 4.5);
    ctx.strokeStyle = "rgba(247,244,233,0.88)";
    ctx.strokeText(lb.text, x, ty);
    ctx.fillStyle = "rgba(43,38,30,0.92)";
    ctx.fillText(lb.text, x, ty);
  }
  // 攻撃可能な敵のハイライト
  if (state.selected && state.phase === state.player && state.selected.side === state.player && !state.selected.attacked) {
    for (const u of state.units) {
      if (!onMap(u) || u.side === state.player) continue;
      const sel = state.selected;
      const inRange = sel.type === "art" ? canBombard(sel, u)
        : canMelee(sel, u) || (sel.type === "mus" && canFire(sel, u));
      if (!inRange) continue;
      const { x, y } = dcenter(u.col, u.row);
      ctx.beginPath();
      ctx.arc(x, y, HEX_SIZE * 0.52 + Math.sin(now / 200) * 1.8, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(200,40,25,0.85)";
      ctx.lineWidth = 2.2;
      ctx.stroke();
    }
  }
  // 大隊ハイライト（0.22 でシルエット方式に変更、0.23 で輪郭と明滅を
  // 強化）: 大隊所属のユニットを選ぶと、その大隊のヘックス群を
  // 「1つの塊」として浮かび上がらせる。
  // 0.21 はヘックスごとのグローで「同じ大隊という一体感がない」との
  // 実機フィードバックを受けたため、塗りは所属ヘックス全部を1つの
  // パスにまとめて1回で塗る一様な赤のウォッシュにし（重なる部分も
  // 二重に濃くならない）、輪郭は大隊の外周だけ（隣のヘックスが同じ
  // 大隊に属さない辺だけ）を引く。大隊長から各中隊へは淡い指揮線を
  // 引いて一体感を補う。明滅は塊全体に一体で適用する：周期は約3秒、
  // レイズドコサインに smoothstep を重ねたイーズで「ふわっと膨らんで
  // ふわっと引く」呼吸にする。振幅は 0.22 で塗り 0.05〜0.24・輪郭
  // 0.20〜0.70 としたが、実機で「明滅が弱い」「囲んでいるイメージを
  // 強く」との再フィードバックを受け、0.23 で塗り 0.06〜0.35・輪郭
  // 0.32〜0.90 へ引き上げ、輪郭の本線も幅2→5（約2.5倍、ハローは
  // 5.5→13）に太くした。0.24 では実機で「もっと太くて良い」
  // 「色は赤に」とのフィードバックを受け、本線を幅5→9、ハローを
  // 幅13→22 へさらに太くし、色も金系から赤系へ変えた（塗りは
  // 朱赤、指揮線は淡い赤、ハローは鮮やかな赤、本線は深紅。太さと
  // 色以外は 0.23 のまま無変更）。
  // 選択した瞬間は約0.75秒だけ強めに光る「咲く」入りを付け、その後
  // ゆっくりした明滅に落ち着く。選択中のみ・所属ヘックスだけの
  // 処理なので描画負荷は小さい。
  // 表示改善（2026-12-08）：色だけを変えた。赤は「敵・危険」の連想が
  // 強く、オレンジ色の移動範囲と重なると濁って見えるとの指摘を受け、
  // 塗りはスウェーデンの金色、輪郭の本線は濃紺、ハローは紺、
  // 指揮線は鋼色の紺にした。太さ（本線9・ハロー22）・明滅の振幅・
  // 波形・周期・「咲く」入りは 0.24 のまま無変更。
  if (state.selected && state.selected.bn && onMap(state.selected)) {
    const bn = state.selected.bn;
    if (bnGlowSelId !== state.selected.id) { bnGlowSelId = state.selected.id; bnGlowT0 = now; }
    const members = [];
    for (const u of state.units) if (onMap(u) && u.bn === bn) members.push(u);
    const ph = ((now - bnGlowT0) % 3000) / 3000; // 明滅の位相（約3秒周期）
    const sw = 0.5 - 0.5 * Math.cos(ph * Math.PI * 2); // 0→1→0（両端で水平になる波）
    const ease = sw * sw * (3 - 2 * sw); // smoothstep で滞留感（メリハリ）を強める
    const bt = (now - bnGlowT0) / 750; // 「咲く」入りの経過（750ms）
    const bb = bt < 1 ? 1 - bt : 0;
    const bloom = bb * bb * (3 - 2 * bb); // 入り始めに強く、なめらかに消える
    const pts = members.map(u => dcenter(u.col, u.row));
    const ctrKey = (px, py) => Math.round(px * 4) + "," + Math.round(py * 4);
    const ctrSet = new Set(pts.map(p => ctrKey(p.x, p.y)));
    const cornerOf = (p, i, size) => {
      const a = Math.PI / 180 * (60 * i - 30); // hexPath と同じ角の置き方
      return { x: p.x + size * Math.cos(a), y: p.y + size * Math.sin(a) };
    };
    ctx.save();
    // 塗り：和集合を1つのパスにまとめて1回で塗る
    ctx.beginPath();
    for (const p of pts) {
      for (let i = 0; i < 6; i++) {
        const c = cornerOf(p, i, HEX_SIZE + 0.6); // 隣との間に隙間が出ないよう少しだけ大きく
        if (i === 0) ctx.moveTo(c.x, c.y); else ctx.lineTo(c.x, c.y);
      }
      ctx.closePath();
    }
    ctx.fillStyle = `rgba(242,196,44,${0.06 + ease * 0.29 + bloom * 0.15})`; // 塗り（0.23：上限を 0.24→0.35 に引き上げ、0.24：色を金から朱赤に変更、表示改善（2026-12-08）：赤をやめスウェーデンの金色に戻した）
    ctx.fill();
    // 指揮線：大隊長から各中隊へ（淡く、明滅に連動させる）
    const cmd = members.find(u => u.type === "cmd");
    if (cmd && members.length > 1) {
      const cp = dcenter(cmd.col, cmd.row);
      ctx.beginPath();
      for (const u of members) {
        if (u === cmd) continue;
        const p = dcenter(u.col, u.row);
        ctx.moveTo(cp.x, cp.y);
        ctx.lineTo(p.x, p.y);
      }
      ctx.strokeStyle = `rgba(74,102,148,${0.16 + ease * 0.14 + bloom * 0.12})`; // 指揮線（0.23：輪郭の強化に合わせて少し強めに、0.24：色を淡い金から淡い赤に変更、表示改善（2026-12-08）：鋼色の紺に変更）
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }
    // 輪郭：外周の辺だけを集める（辺の向こう側に同大隊のヘックスが
    // あれば内側の辺なので引かない）。表示座標上で幾何的に判定する
    // ので、盤面反転時でもそのまま合う
    ctx.beginPath();
    for (const p of pts) {
      for (let e = 0; e < 6; e++) {
        const c1 = cornerOf(p, e, HEX_SIZE);
        const c2 = cornerOf(p, (e + 1) % 6, HEX_SIZE);
        const nx = c1.x + c2.x - p.x, ny = c1.y + c2.y - p.y; // その辺の向こう側にある隣ヘックスの中心
        if (ctrSet.has(ctrKey(nx, ny))) continue;
        ctx.moveTo(c1.x, c1.y);
        ctx.lineTo(c2.x, c2.y);
      }
    }
    ctx.lineCap = "round"; // 辺同士の継ぎ目を丸くして外周をなめらかに見せる
    ctx.strokeStyle = `rgba(36,56,96,${0.05 + ease * 0.12 + bloom * 0.15})`; // ハロー（太く淡く、0.23 で幅 5.5→13・上限 0.09→0.17、0.24 で幅 13→22・色を金から鮮やかな赤に変更、表示改善（2026-12-08）：紺に変更）
    ctx.lineWidth = 22;
    ctx.stroke();
    ctx.strokeStyle = `rgba(16,32,62,${0.32 + ease * 0.58 + bloom * 0.10})`; // 本線（0.23 で幅 2→5・不透明度 0.32〜0.90、0.24 で幅 5→9・色を金から深紅に変更、表示改善（2026-12-08）：濃紺に変更）
    ctx.lineWidth = 9;
    ctx.stroke();
    ctx.restore();
  } else if (bnGlowSelId !== null) {
    bnGlowSelId = null; // 選択が外れたら次回の選択でまた「咲く」入りを出す
  }
  for (const u of state.units) {
    if (!onMap(u)) continue;
    drawUnit(ctx, u, now);
  }
  if (SCENARIO.smokeAt) drawFortressSmoke(ctx, now);
  drawFlashFx(ctx, now);
  drawSmokeFx(ctx, now);
  drawCombatFx(ctx, now);
  drawClashFx(ctx, now);
  drawFloatFx(ctx, now);
  drawSelectionLabel(ctx);
  ctx.restore();
  // 枠と吹雪は画面座標で描く（ズームに追随しない）。枠は机の縁の
  // 暗い木と象嵌の明線にした（表示改善・2026-12-08）
  ctx.strokeStyle = "#241708";
  ctx.lineWidth = 3;
  ctx.strokeRect(5, 5, W - 10, H - 10);
  ctx.strokeStyle = "rgba(226,200,150,0.35)";
  ctx.lineWidth = 1;
  ctx.strokeRect(10.5, 10.5, W - 21, H - 21);
  if (isBlizzard() && state.phase !== "over") {
    drawSnow(ctx, W, H);
  }
}

// ---------- 起動 ----------
function refreshSoundUi() {
  let on = true;
  try { if (typeof Snd !== "undefined" && Snd) on = Snd.isOn(); } catch (e) { /* 既定はオン表示 */ }
  const btn = document.getElementById("sound-toggle");
  if (btn) btn.textContent = on ? "🔊 音オン（M）" : "🔇 音オフ（M）";
  const chk = document.getElementById("sound-check");
  if (chk) chk.checked = on;
  // 音量ボタンと開始画面の音量ラジオを、現在の音量段階に合わせる
  try {
    if (typeof Snd !== "undefined" && Snd && Snd.volumeName) {
      const vb = document.getElementById("volume-btn");
      if (vb) vb.textContent = "🔉 音量：" + Snd.volumeName() + "（V）";
      if (typeof document.querySelectorAll === "function" && Snd.volumeIndex) {
        const idx = Snd.volumeIndex();
        document.querySelectorAll('input[name="volume"]').forEach((el) => {
          el.checked = parseInt(el.value, 10) === idx;
        });
      }
    }
  } catch (e) { /* 音量UIの同期失敗は無視する */ }
}
document.getElementById("map").addEventListener("pointerdown", onPointerDown);
document.getElementById("map").addEventListener("pointermove", onPointerMove);
document.getElementById("map").addEventListener("pointerup", onPointerUp);
document.getElementById("map").addEventListener("pointercancel", onPointerCancel);
document.getElementById("map").addEventListener("wheel", (ev) => {
  ev.preventDefault();
  const p = canvasPoint(ev);
  zoomAt(p.x, p.y, ev.deltaY < 0 ? 1.12 : 1 / 1.12);
}, { passive: false });
// 拡大／縮小（ボタンと +/- キーで共用）
function zoomInView() {
  sfx("click");
  const c = document.getElementById("map");
  zoomAt(c.width / 2, c.height / 2, 1.3);
}
function zoomOutView() {
  sfx("click");
  const c = document.getElementById("map");
  zoomAt(c.width / 2, c.height / 2, 1 / 1.3);
}
document.getElementById("zoom-in").addEventListener("click", zoomInView);
document.getElementById("zoom-out").addEventListener("click", zoomOutView);
document.getElementById("zoom-fit").addEventListener("click", () => { sfx("tap"); resetView(); });
document.getElementById("end-phase").addEventListener("click", endPhase);
window.addEventListener("resize", resizeMapCanvas);
if (typeof ResizeObserver !== "undefined") {
  const mapAreaEl = document.getElementById("map-area");
  if (mapAreaEl) new ResizeObserver(() => resizeMapCanvas()).observe(mapAreaEl);
}
placeCompass();
document.getElementById("rot-left").addEventListener("click", () => rotateSelected(1));
document.getElementById("rot-right").addEventListener("click", () => rotateSelected(-1));
document.getElementById("gapa-toggle").addEventListener("click", toggleGapa);
document.getElementById("charge-toggle").addEventListener("click", toggleCharge);
document.getElementById("form-line").addEventListener("click", () => formSelectedTo("line"));
document.getElementById("form-column").addEventListener("click", () => formSelectedTo("column"));
document.getElementById("form-square").addEventListener("click", () => formSelectedTo("square"));
document.getElementById("bn-form-line").addEventListener("click", () => formBattalionTo("line"));
document.getElementById("bn-form-column").addEventListener("click", () => formBattalionTo("column"));
document.getElementById("bn-form-square").addEventListener("click", () => formBattalionTo("square"));
document.getElementById("toggle-legend").addEventListener("click", () => togglePanel("legend"));
document.getElementById("toggle-log").addEventListener("click", () => togglePanel("log-wrap"));
document.getElementById("toggle-help").addEventListener("click", () => togglePanel("help-panel"));
document.getElementById("unit-close").addEventListener("click", () => hidePanel("unit-info"));
document.getElementById("legend-close").addEventListener("click", () => hidePanel("legend"));
document.getElementById("log-close").addEventListener("click", () => hidePanel("log-wrap"));
document.getElementById("help-close").addEventListener("click", () => hidePanel("help-panel"));
// 開始画面（start-overlay）か終了画面（end-overlay）が表示されているか。
// 表示中はキーボードショートカットを全て無効にする。
function anyOverlayOpen() {
  const so = document.getElementById("start-overlay");
  if (so && so.style.display !== "none") return true;
  const eo = document.getElementById("end-overlay");
  if (eo && eo.classList && !eo.classList.contains("hidden")) return true;
  return false;
}
// ---------- キーボードショートカット ----------
// Q: 左旋回 / E: 右旋回 / G: ゴーポー切替 / F: 隊形サイクル（従来から）
// 1: 横隊 / 2: 縦隊 / 3: 方陣 / Space: フェイズ終了
// N・Tab: 次の未行動ユニット（Shiftで逆順） / Esc: 選択解除
// +: 拡大 / -: 縮小 / 0: 全体表示 / 矢印キー: マップを1ヘックスずつパン
// M: 音オン／オフ / V: 音量サイクル
// Ctrl／Cmd／Alt との同時押しはブラウザ操作として無視する（Shiftは逆順用）。
document.addEventListener("keydown", (ev) => {
  if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
  if (anyOverlayOpen()) return;
  const k = ev.key;
  const lk = k && k.length === 1 ? k.toLowerCase() : k;
  if (lk === "q") rotateSelected(1);
  else if (lk === "e") rotateSelected(-1);
  else if (lk === "g") { toggleGapa(); toggleCharge(); }
  else if (lk === "f") formSelected();
  else if (k === "1") formSelectedTo("line");
  else if (k === "2") formSelectedTo("column");
  else if (k === "3") formSelectedTo("square");
  else if (k === " ") { ev.preventDefault(); endPhase(); }
  else if (k === "Tab") { ev.preventDefault(); selectNextUnit(ev.shiftKey ? -1 : 1); }
  else if (lk === "n") selectNextUnit(ev.shiftKey ? -1 : 1);
  else if (k === "Escape") clearSelection();
  else if (k === "+") zoomInView();
  else if (k === "-") zoomOutView();
  else if (k === "0") { sfx("tap"); resetView(); }
  else if (k === "ArrowUp") { ev.preventDefault(); panView(0, -1); }
  else if (k === "ArrowDown") { ev.preventDefault(); panView(0, 1); }
  else if (k === "ArrowLeft") { ev.preventDefault(); panView(-1, 0); }
  else if (k === "ArrowRight") { ev.preventDefault(); panView(1, 0); }
  else if (lk === "m") toggleSound();
  else if (lk === "v") cycleVolume();
});
document.getElementById("restart").addEventListener("click", () => { if (window.Replay && Replay.active) { Replay.exit(); return; } sfx("tap"); initGame(); showUnitInfo(null); kickoff(); });
document.getElementById("again").addEventListener("click", () => {
  if (window.Replay && Replay.active) { Replay.exit(); return; }
  sfx("tap");
  document.getElementById("end-overlay").classList.add("hidden");
  initGame();
  showUnitInfo(null);
  kickoff();
});
// 音オン／オフ切替（ボタンと M キーで共用）
function toggleSound() {
  try {
    if (typeof Snd !== "undefined" && Snd) { Snd.unlock(); Snd.toggle(); }
  } catch (e) { /* 音響の失敗は無視する */ }
  refreshSoundUi();
  sfx("tap");
}
document.getElementById("sound-toggle").addEventListener("click", toggleSound);
document.getElementById("sound-check").addEventListener("change", (ev) => {
  try { if (typeof Snd !== "undefined" && Snd) Snd.setOn(ev.target.checked); } catch (e) { /* 音響の失敗は無視する */ }
  refreshSoundUi();
});
// 音量サイクル（ボタンと V キーで共用）
function cycleVolume() {
  try {
    if (typeof Snd !== "undefined" && Snd) { Snd.unlock(); Snd.cycleVolume(); }
  } catch (e) { /* 音響の失敗は無視する */ }
  refreshSoundUi();
  sfx("click"); // 新しい音量で軽く鳴らし、目安にする
}
document.getElementById("volume-btn").addEventListener("click", cycleVolume);
try {
  if (typeof document.querySelectorAll === "function") {
    document.querySelectorAll('input[name="volume"]').forEach((el) => {
      el.addEventListener("change", (ev) => {
        try { if (typeof Snd !== "undefined" && Snd) Snd.setVolume(parseInt(ev.target.value, 10)); } catch (e) { /* 音響の失敗は無視する */ }
        refreshSoundUi();
      });
    });
  }
} catch (e) { /* 音量UIが無くても続行 */ }
document.getElementById("start-game").addEventListener("click", () => {
  state.player = document.querySelector('input[name="side"]:checked').value;
  const crEl = document.querySelector('input[name="cmdrange"]:checked');
  if (crEl && CMD_RANGES[crEl.value]) cmdRange = CMD_RANGES[crEl.value];
  const dfEl = document.querySelector('input[name="difficulty"]:checked');
  if (dfEl && AI_LEVEL_NAMES[dfEl.value]) {
    AI_LEVEL.sweden = dfEl.value;
    AI_LEVEL[FOE_SIDE] = dfEl.value;
    try { localStorage.setItem(DIFFICULTY_LS_KEY, dfEl.value); } catch (e) { /* 保存できなくてもこの回は効く */ }
  }
  updateUnitArt(null); // 未選択時のイラストを選んだ陣営の歩兵絵に合わせる
  try {
    if (typeof Snd !== "undefined" && Snd) {
      const chk = document.getElementById("sound-check");
      if (chk) Snd.setOn(chk.checked);
      Snd.unlock();
    }
  } catch (e) { /* 音響の失敗は無視する */ }
  sfx("tap");
  // 開始の軍楽：プレイヤーの軍の行進曲を1回流す（スウェーデンが先手の
  // ため、ロシアを選んだ場合のみロシアの曲。それ以外はスウェーデン）。
  sfx("music", state.player === FOE_SIDE ? FOE_SIDE : "sweden");
  refreshSoundUi();
  document.getElementById("start-overlay").style.display = "none";
  initGame();
  kickoff();
});
// 保存済みのAI難易度を開始画面の選択と実効難易度に復元する（音量と同じ流儀）
try {
  const savedDiff = localStorage.getItem(DIFFICULTY_LS_KEY);
  if (savedDiff && AI_LEVEL_NAMES[savedDiff]) {
    AI_LEVEL.sweden = savedDiff;
    AI_LEVEL[FOE_SIDE] = savedDiff;
    const dEl = document.querySelector(`input[name="difficulty"][value="${savedDiff}"]`);
    if (dEl) dEl.checked = true;
  }
} catch (e) { /* 保存が使えない環境では既定のB */ }
refreshSoundUi();
initGame();
resizeMapCanvas(); // キャンバスを #map-area の実寸に合わせ、フィット表示で始める
requestAnimationFrame(animate);
