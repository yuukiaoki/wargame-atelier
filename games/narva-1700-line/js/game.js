// ナルヴァ 1700・戦列版 — ヘックスウォーゲームエンジン（向きシステム導入版）
// ルール概要:
// - ターン制（スウェーデン フェイズ → ロシア フェイズ）。全8ターン。
// - 【戦列版の追加要素】全ユニットが6方向のうち1つの「向き（facing）」を持つ。
//   移動は前方3ヘックスが通常コスト、側方・後方への移動は旋回コスト込み。
//   旋回（60°）は移動力を消費する（歩兵2・騎兵1・砲兵3。砲兵は移動力全消費でも1回だけ旋回可）。
//   砲撃は正面アーク（正面＋前左＋前右）内のみ可能。側面・背面からの攻撃は
//   攻撃側が有利になり、攻撃された側の応射（攻撃側の損害）は弱まる。
//   自分の正面アーク外への攻撃も弱くなる。退却は自軍の後方方向を優先する。
// - 移動は（ヘックス, 向き）状態のダイクストラで計算（地形コスト＋旋回コスト＋敵ZOCで停止）。
//   移動力の範囲内なら複数回に分けて動ける。移動後の向きは最後の移動方向になる。
// - 戦闘は戦力比によるCRT（戦闘結果表）を1d6で解決。損害（戦力減少）と退却。
// - 砲兵は射程3の砲撃のみ（攻撃側は損害を受けず、防御側の退却もない）。
// - 第2ターンから吹雪。ロシア軍の防御が弱まる（雪が顔を打ち、銃火が届かない）。
// - スウェーデン歩兵は突撃（ゴー・ポー）で攻撃+1、築城線への強襲は束柴でさらに+1。
// - ロシア軍は損害が蓄積すると「総崩れ」になり得る。退路はカンペルホルム橋のみで、
//   1ターンに渡れるのは2ユニットまで。橋の周囲に殺到すると橋が落ちることがある。
// - 開始時に指揮する軍（スウェーデン／ロシア）を選択可能。選ばなかった側はAIが指揮する。
"use strict";

const HEX_SIZE = 28;
const MARGIN = 36;
const SQRT3 = Math.sqrt(3);
const ART_RANGE = 3;      // 砲兵の射程
const BRIDGE = { col: 15, row: 2 };   // カンペルホルム橋
const EAST_BANK = { col: 16, row: 2 }; // 橋の東岸（ここへ進むと離脱＝脱出）
const BRIDGE_CAPACITY = 2; // 1ターンに橋を渡って脱出できるロシア軍ユニット数

// ---------- 向き（facing） ----------
// 方向番号: 0=東 1=北東 2=北西 3=西 4=南西 5=南東（neighbors() の並びと一致）
// 旋回コスト（60°あたりの移動力消費）。歩兵の戦列は高め、騎兵は安く、砲兵は最も高い。
const TURN_COST = { inf: 2, cav: 1, art: 3 };
const DIR_NAMES = ["東", "北東", "北西", "西", "南西", "南東"];
// 2ヘックス間の方向番号（隣接時のみ正確）。隣接でなければ -1。
function dirBetween(fc, fr, tc, tr) {
  const ns = neighbors(fc, fr);
  for (let d = 0; d < ns.length; d++) {
    if (ns[d][0] === tc && ns[d][1] === tr) return d;
  }
  return -1;
}
// 任意の2ヘックス間の扇形方向（キューブ座標方向ベクトルとの内積が最大の方向）
const CUBE_DIRS = [[1, -1, 0], [1, 0, -1], [0, 1, -1], [-1, 1, 0], [-1, 0, 1], [0, -1, 1]];
function sectorDir(fc, fr, tc, tr) {
  const [ax, ay, az] = toCube(fc, fr);
  const [bx, by, bz] = toCube(tc, tr);
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  let best = 0, bestDot = -Infinity;
  for (let d = 0; d < 6; d++) {
    const dot = dx * CUBE_DIRS[d][0] + dy * CUBE_DIRS[d][1] + dz * CUBE_DIRS[d][2];
    if (dot > bestDot) { bestDot = dot; best = d; }
  }
  return best;
}
// 方向aから方向bまでの最短旋回ステップ数（0〜3）
function circDist(a, b) {
  const d = Math.abs(a - b) % 6;
  return Math.min(d, 6 - d);
}
// 移動方向への旋回上乗せコスト。前方3方向（正面・前左・前右）は前進に伴う
// 方向転換として上乗せなし。側方は2ステップ分、後方は3ステップ分を上乗せする。
function turnSurcharge(unit, fromFace, moveDir) {
  const steps = circDist(fromFace, moveDir);
  if (steps <= 1) return 0;
  return steps * TURN_COST[unit.type];
}
// 攻撃の局面: 攻撃者が守備側から見てどのアークにいるか
// "front"（正面アーク） | "flank"（側面） | "rear"（背面）
function attackAspect(attacker, defender) {
  const d = dirBetween(defender.col, defender.row, attacker.col, attacker.row);
  if (d < 0) return "front";
  const rel = circDist(d, defender.face);
  return rel <= 1 ? "front" : rel === 2 ? "flank" : "rear";
}
// 向きを加味した実効戦力。resolveCombat / AI の双方がこれを使う。
// - 側面攻撃: 攻+1・守-1、背面攻撃: 攻+2・守-2。騎兵の側背面攻撃はさらに攻+1。
// - 攻撃側が自分の正面アーク外へ攻撃すると攻-1（側方）/-2（後方）。
function facingAdjusted(attacker, defender) {
  let aStr = attackStrength(attacker, defender);
  let dStr = defenseStrength(defender);
  const aspect = attackAspect(attacker, defender);
  if (aspect === "flank") { aStr += 1; dStr -= 1; if (attacker.type === "cav") aStr += 1; }
  else if (aspect === "rear") { aStr += 2; dStr -= 2; if (attacker.type === "cav") aStr += 1; }
  const ownDir = dirBetween(attacker.col, attacker.row, defender.col, defender.row);
  if (ownDir >= 0) {
    const ownRel = circDist(ownDir, attacker.face);
    if (ownRel === 2) aStr -= 1;
    else if (ownRel === 3) aStr -= 2;
  }
  return { aStr: Math.max(1, aStr), dStr: Math.max(1, dStr), aspect };
}

const state = {
  player: "sweden", // プレイヤーが指揮する軍（もう一方はAI）
  turn: 1,
  phase: "sweden", // "sweden" | "russia" | "over"
  units: [],
  selected: null,
  gapaArmed: false, // ゴーポー突撃の宣言待ちか
  reachable: new Map(), // "col,row" -> cost
  busy: false,
  log: [],
  shock: 0,          // ロシア軍の動揺（損害の蓄積）
  breachNoted: false, // スウェーデン軍が築城線を突破したか（動揺+1は一度だけ）
  collapse: false,   // ロシア軍の総崩れが始まったか
  bridgeDown: false, // カンペルホルム橋が落ちたか
  crossings: 0,      // このターンに橋を渡って脱出したロシア軍ユニット数
  winner: null
};

// ---------- 座標ユーティリティ（odd-r オフセット座標） ----------
function key(col, row) { return col + "," + row; }
function inBounds(col, row) { return col >= 0 && col < SCENARIO.cols && row >= 0 && row < SCENARIO.rows; }
function terrainAt(col, row) { return TERRAIN[SCENARIO.map[row][col]]; }
function passable(col, row) { return terrainAt(col, row).cost !== Infinity; }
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
function distance(aCol, aRow, bCol, bRow) {
  const [ax, ay, az] = toCube(aCol, aRow);
  const [bx, by, bz] = toCube(bCol, bRow);
  return Math.max(Math.abs(ax - bx), Math.abs(ay - by), Math.abs(az - bz));
}
function center(col, row) {
  return {
    x: MARGIN + HEX_SIZE * SQRT3 * (col + 0.5 * (row & 1)),
    y: MARGIN + HEX_SIZE * 1.5 * row + HEX_SIZE
  };
}
function unitAt(col, row) {
  return state.units.find(u => u.alive && !u.escaped && u.col === col && u.row === row) || null;
}
function onMap(u) { return u.alive && !u.escaped; }
function enemyOf(unit) { return unit.side === "sweden" ? "russia" : "sweden"; }
function sideLabel(side) { return side === "sweden" ? "スウェーデン軍" : "ロシア軍"; }
function inEnemyZoc(col, row, side) {
  const foe = enemyOf({ side });
  return state.units.some(u => onMap(u) && u.side === foe && u.type !== "art" &&
    distance(u.col, u.row, col, row) === 1);
}
function isBlizzard() { return state.turn >= 2; }

// ---------- 初期化 ----------
function initGame() {
  state.units = SCENARIO.units.map(u => ({
    ...u, maxStr: u.str, alive: true, escaped: false, moved: false, attacked: false,
    face: (u.face !== undefined ? u.face : 0), mpLeft: u.mp, disorderTurns: 0, chargeDist: 0
  }));
  // 初期の向き: シナリオで指定がなければ、最も近い敵の方向を向く
  for (const u of state.units) {
    if (SCENARIO.units.find(s => s.id === u.id && s.face !== undefined)) continue;
    const foes = state.units.filter(v => v.side !== u.side);
    foes.sort((a, b) => distance(u.col, u.row, a.col, a.row) - distance(u.col, u.row, b.col, b.row));
    if (foes.length) u.face = sectorDir(u.col, u.row, foes[0].col, foes[0].row);
  }
  state.turn = 1;
  state.phase = "sweden";
  state.selected = null;
  state.gapaArmed = false;
  state.reachable = new Map();
  state.busy = false;
  state.log = [];
  state.shock = 0;
  state.breachNoted = false;
  state.collapse = false;
  state.bridgeDown = false;
  state.crossings = 0;
  state.winner = null;
  document.getElementById("log").innerHTML = "";
  log("ゲーム開始。1700年11月19日（スウェーデン暦）、ナルヴァ西方。");
  log("【戦列版】全ユニットに向きがある。黄の楔が正面。砲撃は正面アーク内のみ、側面・背面攻撃が有利になる。旋回は Q／E キー（移動力を消費）。");
  log("カール12世の救援軍が、包囲中のロシア軍の環状築城線に迫る。午後、強襲が始まる。");
  log("第2ターンからは吹雪が戦場を覆い、ロシア軍の射撃を妨げる。");
  log(state.player === "sweden"
    ? "あなたはスウェーデン軍を指揮する。築城線を突破し、包囲軍を崩壊させよ。"
    : "あなたはロシア軍を指揮する。築城線を守り、スウェーデン軍の強襲を撃退せよ。退路は北のカンペルホルム橋のみ。");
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
    state.phase === "over" ? "終了" :
    `${sideLabel(state.phase)}フェイズ（${state.phase === state.player ? "あなた" : "AI"}）`;
  document.getElementById("weather-info").textContent = isBlizzard() ? "❄ 吹雪" : "曇天";
  document.getElementById("morale-info").textContent =
    state.collapse ? "露軍：総崩れ" : (state.shock > 0 ? `露軍の動揺：${state.shock}` : "");
  document.getElementById("bridge-info").textContent =
    state.bridgeDown ? "橋：崩落" : `橋：健在（今ターンの脱出 ${state.crossings}/${BRIDGE_CAPACITY}）`;
  document.getElementById("end-phase").disabled = state.busy || state.phase !== state.player;
}

// ---------- 戦力計算 ----------
function attackStrength(unit, defender) {
  let s = unit.str;
  if (unit.side === "sweden" && unit.type === "inf") {
    s += 1; // ゴー・ポー（突撃戦術）
    if (defender && SCENARIO.map[defender.row][defender.col] === "t") s += 1; // 束柴で壕を埋めての強襲
  }
  if (unit.side === "sweden" && unit.type === "cav") {
    // 楔・密集突撃: 拳銃に頼らず駆けて接触した騎兵は勢いが付く
    const cd = unit.chargeDist || 0;
    if (cd >= 5) s += 2;
    else if (cd >= 3) s += 1;
    if (defender && SCENARIO.map[defender.row][defender.col] === "t") s -= 1; // 騎兵は築城線に弱い
  }
  return Math.max(1, s);
}
function defenseStrength(unit) {
  let s = unit.str + terrainAt(unit.col, unit.row).def;
  if (unit.side === "russia" && isBlizzard()) s -= 1; // 吹雪が顔を打ち、銃火が効かない
  if (unit.side === "russia" && state.collapse) s -= 1; // 総崩れの混乱
  if ((unit.disorderTurns || 0) > 0) s -= 1; // ゴーポー突撃の反動（隊形の乱れ）
  return Math.max(1, s);
}

// ---------- 移動 ----------
// （ヘックス, 向き）状態のダイクストラ。到達可能ヘックスごとに
// { cost, face（到着時の向き）, turned（旋回上乗せを含むか）, steps（経路のヘックス数） } を返す。
// 予算は unit.mpLeft（このフェイズの残り移動力）。
function computeReachable(unit) {
  const result = new Map();
  const dist = new Map(); // "col,row,face" -> cost
  const sKey = (c, r, f) => c + "," + r + "," + f;
  dist.set(sKey(unit.col, unit.row, unit.face), 0);
  const pq = [[0, unit.col, unit.row, unit.face, 0, 0]]; // [cost, c, r, face, surchargeTotal, steps]
  while (pq.length) {
    pq.sort((a, b) => a[0] - b[0]);
    const [cost, c, r, f, sur, steps] = pq.shift();
    if (cost > (dist.get(sKey(c, r, f)) ?? Infinity)) continue;
    // 敵ZOCに入ったらそこで停止（開始ヘックスを除く）
    const stopped = !(c === unit.col && r === unit.row) && inEnemyZoc(c, r, unit.side);
    if (stopped) continue;
    const ns = neighbors(c, r);
    for (let d = 0; d < ns.length; d++) {
      const nc = ns[d][0], nr = ns[d][1];
      if (!passable(nc, nr)) continue;
      if (nc === EAST_BANK.col && nr === EAST_BANK.row) continue; // 東岸へは橋からの脱出でのみ入る
      if (state.bridgeDown && nc === BRIDGE.col && nr === BRIDGE.row) continue; // 落橋後は渡れない
      const occ = unitAt(nc, nr);
      if (occ && occ.side !== unit.side) continue; // 敵ユニットのヘックスには入れない
      let step = terrainAt(nc, nr).cost + turnSurcharge(unit, f, d);
      if (inEnemyZoc(nc, nr, unit.side)) step += 2;
      const nCost = cost + step;
      if (nCost > unit.mpLeft) continue;
      const nk = sKey(nc, nr, d);
      if (nCost < (dist.get(nk) ?? Infinity)) {
        dist.set(nk, nCost);
        const nSur = sur + turnSurcharge(unit, f, d);
        if (!occ) {
          const hk = key(nc, nr);
          const prev = result.get(hk);
          if (!prev || nCost < prev.cost) result.set(hk, { cost: nCost, face: d, turned: nSur > 0, steps: steps + 1 });
        }
        pq.push([nCost, nc, nr, d, nSur, steps + 1]);
      }
    }
  }
  return result;
}
// その場旋回（60°）。dir=+1 は左旋回、-1 は右旋回（画面上）。
// 移動力をまだ全く使っていないユニットは、コストが残量を超えても
// 移動力全消費で1回だけ旋回できる（低移動力の砲兵のための規定）。
function rotateUnit(unit, dir) {
  if (unit.attacked || unit.mpLeft <= 0) return false;
  const cost = TURN_COST[unit.type];
  if (unit.mpLeft >= cost) unit.mpLeft -= cost;
  else if (unit.mpLeft === unit.mp) unit.mpLeft = 0;
  else return false;
  unit.face = (unit.face + dir + 6) % 6;
  unit.moved = unit.mpLeft < unit.mp;
  return true;
}
// ゴーポー突撃の宣言待ちを切り替える（ボタン／Gキー）
function setGapaArmed(v) {
  state.gapaArmed = !!v;
  const btn = document.getElementById("gapa-toggle");
  if (btn) {
    btn.classList.toggle("armed", state.gapaArmed);
    btn.textContent = state.gapaArmed ? "ゴーポー突撃：目標を選べ" : "ゴーポー突撃（G）";
  }
}
function toggleGapa() {
  if (state.phase !== state.player || state.busy) return;
  const u = state.selected;
  if (!u || u.side !== state.player || u.side !== "sweden" || u.type !== "inf" ||
      u.attacked || (u.disorderTurns || 0) > 0) {
    setGapaArmed(false);
    return;
  }
  sfx("tap");
  setGapaArmed(!state.gapaArmed);
  draw();
}
// プレイヤーの選択中ユニットを旋回させる（ボタン／Q・Eキーから呼ぶ）
function rotateSelected(dir) {
  const u = state.selected;
  if (!u || state.phase !== state.player || state.busy || u.side !== state.player) return;
  if (!onMap(u)) return;
  if (rotateUnit(u, dir)) {
    sfx("tap");
    state.reachable = (u.mpLeft > 0 && !u.attacked) ? computeReachable(u) : new Map();
    showUnitInfo(u);
    draw();
  }
}

// ---------- 戦闘 ----------
const CRT = [
  // 比率列: [0]<1:2 [1]1:2 [2]1:1 [3]2:1 [4]3:1 [5]4:1以上 / 各 [攻損失, 守損失, 守退却]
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
function applyLoss(unit, loss) {
  if (loss >= 99) { unit.str = 0; }
  else { unit.str -= loss; }
  if (unit.str <= 0 && unit.alive) {
    unit.alive = false;
    log(`　${sideLabel(unit.side)}の${unit.name} は壊滅した。`);
    if (unit.side === "russia") addShock(unit.hq ? 2 : 1, unit.hq ? "ド・クロワ本陣の壊滅" : `${unit.name}の壊滅`);
  }
}
function retreat(unit, hexes, attacker) {
  for (let i = 0; i < hexes && unit.alive; i++) {
    const options = neighbors(unit.col, unit.row)
      .filter(([c, r]) => passable(c, r) && !unitAt(c, r) &&
        !(c === EAST_BANK.col && r === EAST_BANK.row) &&
        !(state.bridgeDown && c === BRIDGE.col && r === BRIDGE.row))
      .sort((a, b) => retreatScore(unit, b, attacker) - retreatScore(unit, a, attacker));
    const safe = options.filter(([c, r]) => !inEnemyZoc(c, r, unit.side));
    const pick = (safe.length ? safe : options)[0];
    if (!pick) { applyLoss(unit, 1); if (unit.alive) log(`　${sideLabel(unit.side)}の${unit.name} は退却できず追加損害。`); continue; }
    unit.col = pick[0]; unit.row = pick[1];
  }
}
// 退却先の評価: 攻撃者から遠いほど良く、かつ自軍の後方方向（向きの真後ろ）を優先する。
// 退却しても向きは変わらない（背を向けて下がる）。
function retreatScore(unit, hex, attacker) {
  const d = dirBetween(unit.col, unit.row, hex[0], hex[1]);
  const rearDir = (unit.face + 3) % 6;
  const rearAlign = d >= 0 ? 3 - circDist(d, rearDir) : 0;
  return distance(hex[0], hex[1], attacker.col, attacker.row) * 4 + rearAlign;
}
function resolveCombat(attacker, defender) {
  const { aStr, dStr, aspect } = facingAdjusted(attacker, defender);
  const ratio = aStr / dStr;
  const die = 1 + Math.floor(Math.random() * 6);
  let [aLoss, dLoss, dRet] = CRT[crtColumn(ratio)][die - 1];
  // 側面・背面から攻撃された側の応射は弱まる（攻撃側の損害を軽減）。
  // 背面攻撃はさらに退却を強いる。
  if (aspect !== "front" && aLoss < 99) aLoss = Math.max(0, aLoss - 1);
  if (aspect === "rear") dRet += 1;
  const aspectNote = aspect === "flank" ? "【側面攻撃】" : aspect === "rear" ? "【背面攻撃】" : "";
  log(`⚔ ${aspectNote}${sideLabel(attacker.side)}・${attacker.name}（戦力${aStr}）→ ${sideLabel(defender.side)}・${defender.name}（防御${dStr}）比${ratio.toFixed(1)}:1、ダイス${die}：攻-${aLoss === 99 ? "壊滅" : aLoss} 守-${dLoss === 99 ? "壊滅" : dLoss}${dRet ? ` 守退却${dRet}` : ""}`);
  fxCombat(defender, die, attacker); // 演出層への通知（見た目と音のみ。結果には影響しない）
  applyLoss(defender, dLoss);
  if (defender.alive && dRet) retreat(defender, dRet, attacker);
  applyLoss(attacker, aLoss);
  // 背面を突かれて損害を受けたロシア軍は動揺が深まる
  if (aspect === "rear" && dLoss >= 1 && defender.side === "russia" && defender.alive) {
    addShock(1, `${defender.name}が背面攻撃を受けた`);
  }
  attacker.attacked = true;
  noteBreach();
  checkVictory();
}
// 砲撃：射程内かつ正面アーク内の敵を砲撃する。攻撃側は損害を受けず、防御側は退却しない。損害は最大2。
function resolveBombard(attacker, defender) {
  const aStr = attackStrength(attacker, defender);
  // 着弾が守備側の側面・背面に当たれば防御は弱まる
  const shotDir = sectorDir(defender.col, defender.row, attacker.col, attacker.row);
  const rel = circDist(shotDir, defender.face);
  let dStr = defenseStrength(defender);
  let aspect = "front";
  if (rel === 2) { dStr = Math.max(1, dStr - 1); aspect = "flank"; }
  else if (rel === 3) { dStr = Math.max(1, dStr - 2); aspect = "rear"; }
  const ratio = aStr / dStr;
  const die = 1 + Math.floor(Math.random() * 6);
  const raw = CRT[crtColumn(ratio)][die - 1][1];
  const dLoss = Math.min(2, raw);
  const aspectNote = aspect === "flank" ? "【側面射撃】" : aspect === "rear" ? "【背面射撃】" : "";
  log(`💥 ${aspectNote}${sideLabel(attacker.side)}・${attacker.name} が砲撃（戦力${aStr}）→ ${sideLabel(defender.side)}・${defender.name}（防御${dStr}）比${ratio.toFixed(1)}:1、ダイス${die}：守-${dLoss === 99 ? "壊滅" : dLoss}`);
  fxCombat(defender, die, attacker);
  applyLoss(defender, dLoss);
  attacker.attacked = true;
  noteBreach();
  checkVictory();
}
function canBombard(attacker, defender) {
  if (attacker.type !== "art" || attacker.attacked) return false;
  const d = distance(attacker.col, attacker.row, defender.col, defender.row);
  if (d < 1 || d > ART_RANGE) return false;
  // 射撃は正面アーク（正面＋前左＋前右）内のみ
  const dir = sectorDir(attacker.col, attacker.row, defender.col, defender.row);
  return circDist(dir, attacker.face) <= 1;
}

// ---------- ゴーポー（gå-på）突撃 ----------
// スウェーデン歩兵の特殊アクション。遠距離の撃ち合いをせず、斉射を数十mまで
// 控えて接近し、守備側の迎撃射撃を受けながら、斉射と白兵を一体化して叩く。
// 1ヘックスは数百mの感覚であり、これは遠距離射撃の変種ではなく突撃アクション。
// ロシア軍は火力戦中心の教義のため使えない（史実の非対称）。
function canGapa(attacker, defender) {
  if (!attacker || !defender) return false;
  if (attacker.side !== "sweden" || attacker.type !== "inf") return false;
  if (attacker.attacked || (attacker.disorderTurns || 0) > 0) return false;
  if (distance(attacker.col, attacker.row, defender.col, defender.row) !== 1) return false;
  // 正面アーク内の敵に対してのみ宣言できる
  const dir = dirBetween(attacker.col, attacker.row, defender.col, defender.row);
  return dir >= 0 && circDist(dir, attacker.face) <= 1;
}
function resolveGapa(attacker, defender) {
  const aspect = attackAspect(attacker, defender);
  log(`🐎 ${sideLabel(attacker.side)}・${attacker.name} がゴーポー突撃を宣言（→ ${defender.name}）。斉射を控えて一気に接近する。`);
  sfx("cheer");
  attacker.attacked = true;
  attacker.disorderTurns = 2; // 反動: 隊形の乱れ（防御-1、回復までゴーポー不可）
  // 1) 守備側の迎撃射撃（至近で受ける。背面からは撃てない、側面からは弱まる）
  if (aspect !== "rear") {
    const die = 1 + Math.floor(Math.random() * 6);
    let loss = die <= 2 ? 0 : die <= 5 ? 1 : 2;
    if (defender.side === "russia" && isBlizzard()) loss -= 1; // 吹雪が迎撃射撃を乱す
    if (aspect === "flank") loss -= 1;
    if ((defender.disorderTurns || 0) > 0) loss -= 1; // 乱れた隊形の射撃は鈍る
    loss = Math.max(0, loss);
    sfx("volley");
    log(`　迎撃射撃（ダイス${die}）：${attacker.name} は損害 ${loss} を受けながら接近を続ける。`);
    if (loss > 0) applyLoss(attacker, loss);
    if (!attacker.alive) { checkVictory(); return; }
  } else {
    log(`　背面からの突撃のため、${defender.name} は迎撃射撃ができない。`);
  }
  // 2) 守備側の士気判定（白兵の前に崩れることがある）
  const mdie = 1 + Math.floor(Math.random() * 6);
  let mmod = 0;
  if (defender.str <= 2) mmod += 1;
  if ((defender.disorderTurns || 0) > 0) mmod += 1;
  if (aspect === "flank") mmod += 1;
  else if (aspect === "rear") mmod += 2;
  if (defender.hq) mmod -= 1;
  if (SCENARIO.map[defender.row][defender.col] === "t") mmod -= 1; // 築城線の内側は踏みとどまりやすい
  if (mdie + mmod >= 6) {
    log(`　${defender.name} は白兵の前に崩れた（士気判定ダイス${mdie}、修正${mmod >= 0 ? "+" : ""}${mmod}）。`);
    if (defender.side === "russia") addShock(1, `${defender.name}がゴーポー突撃に崩れた`);
    retreat(defender, 2, attacker);
    // 退却できず隣接したままなら、崩れた隊形に白兵を続ける
    if (defender.alive && distance(attacker.col, attacker.row, defender.col, defender.row) === 1) {
      resolveGapaMelee(attacker, defender, true);
    }
    noteBreach();
    checkVictory();
    return;
  }
  log(`　${defender.name} は踏みとどまった（士気判定ダイス${mdie}、修正${mmod >= 0 ? "+" : ""}${mmod}）。白兵戦に突入する。`);
  // 3) 斉射と白兵を一体化した攻撃
  resolveGapaMelee(attacker, defender, false);
  noteBreach();
  checkVictory();
}
// ゴーポーの白兵解決（通常の白兵戦に追加ボーナス。broken は退却不能で崩れた相手）
function resolveGapaMelee(attacker, defender, broken) {
  const adj = facingAdjusted(attacker, defender);
  const aStr = adj.aStr + 1; // 突撃の上乗せ（attackStrength の教義+1に加えて）
  const dStr = Math.max(1, adj.dStr - 1 - (broken ? 1 : 0)); // 間近の斉射と気迫に圧される
  const ratio = aStr / dStr;
  const die = 1 + Math.floor(Math.random() * 6);
  let [aLoss, dLoss, dRet] = CRT[crtColumn(ratio)][die - 1];
  if (adj.aspect !== "front" && aLoss < 99) aLoss = Math.max(0, aLoss - 1);
  if (adj.aspect === "rear") dRet += 1;
  log(`⚔ 【ゴーポー】${sideLabel(attacker.side)}・${attacker.name}（戦力${aStr}）→ ${sideLabel(defender.side)}・${defender.name}（防御${dStr}）比${ratio.toFixed(1)}:1、ダイス${die}：攻-${aLoss === 99 ? "壊滅" : aLoss} 守-${dLoss === 99 ? "壊滅" : dLoss}${dRet ? ` 守退却${dRet}` : ""}`);
  fxCombat(defender, die, attacker, true); // 音は宣言時の歓声・迎撃の斉射で表現済み
  applyLoss(defender, dLoss);
  if (defender.alive && dRet) retreat(defender, dRet, attacker);
  applyLoss(attacker, aLoss);
  if (adj.aspect === "rear" && dLoss >= 1 && defender.side === "russia" && defender.alive) {
    addShock(1, `${defender.name}が背面攻撃を受けた`);
  }
}

// ---------- ロシア軍の動揺と総崩れ ----------
function addShock(n, reason) {
  state.shock += n;
  log(`　ロシア軍の動揺が深まる（${reason}、動揺 ${state.shock}）。`);
}
function noteBreach() {
  if (state.breachNoted) return;
  const crossed = state.units.some(u => onMap(u) && u.side === "sweden" && u.col >= 11);
  if (crossed) {
    state.breachNoted = true;
    addShock(1, "築城線の突破");
  }
}
function checkCollapse() {
  if (state.collapse || state.shock < 6) return;
  const die = 1 + Math.floor(Math.random() * 6);
  if (die <= state.shock - 5) {
    state.collapse = true;
    log("⚠ ロシア軍は総崩れとなった。将校団は統制を失い、兵はカンペルホルム橋へ殺到し始める。");
    sfx("alarm");
    updateStatus();
  }
}
// ロシア軍ユニットが橋を渡って脱出する（橋の上にいて、枠が残っている場合）
function tryEscape(unit) {
  if (unit.side !== "russia" || state.bridgeDown) return false;
  if (unit.col !== BRIDGE.col || unit.row !== BRIDGE.row) return false;
  if (state.crossings >= BRIDGE_CAPACITY) return false;
  if (unitAt(EAST_BANK.col, EAST_BANK.row)) return false;
  unit.col = EAST_BANK.col; unit.row = EAST_BANK.row;
  unit.escaped = true;
  state.crossings++;
  log(`　ロシア軍の${unit.name} はカンペルホルム橋を渡って脱出した（今ターン ${state.crossings}/${BRIDGE_CAPACITY}）。`);
  updateStatus();
  return true;
}
// ロシアフェイズ終了時：橋の周囲に殺到していれば落橋判定
function checkBridgeCrowd() {
  if (state.bridgeDown || !state.collapse) return;
  const near1 = state.units.filter(u => onMap(u) && u.side === "russia" &&
    distance(u.col, u.row, BRIDGE.col, BRIDGE.row) <= 1).length;
  const near2 = state.units.filter(u => onMap(u) && u.side === "russia" &&
    distance(u.col, u.row, BRIDGE.col, BRIDGE.row) <= 2).length;
  if (near1 >= 3 || near2 >= 5) {
    const die = 1 + Math.floor(Math.random() * 6);
    if (die <= 3) {
      state.bridgeDown = true;
      const onBridge = unitAt(BRIDGE.col, BRIDGE.row);
      log(`⚠ カンペルホルム橋が逃亡兵の重みで崩落した（判定ダイス${die}）。`);
      if (onBridge) {
        onBridge.alive = false;
        log(`　橋の上にいた${onBridge.name} は川に落ちて壊滅した。`);
        if (onBridge.side === "russia") addShock(onBridge.hq ? 2 : 1, "落橋");
      }
      sfx("alarm");
      updateStatus();
    } else {
      log(`　カンペルホルム橋は殺到する兵の重みに軋みながらも持ちこたえた（判定ダイス${die}）。`);
    }
  }
}

// ---------- 勝敗 ----------
function countSide(side, pred) {
  return state.units.filter(u => u.side === side && pred(u)).length;
}
function victoryPoints() {
  const rusDestroyed = countSide("russia", u => !u.alive);
  const rusEscaped = countSide("russia", u => u.escaped);
  const rusRemaining = countSide("russia", u => onMap(u));
  const sweDestroyed = countSide("sweden", u => !u.alive);
  const croy = state.units.find(u => u.id === "croy");
  const eastCount = Math.min(3, countSide("sweden", u => onMap(u) && u.col >= 11));
  // 総崩れの後に残ったロシア軍は捕虜になったものとして数える（壊滅より低く1点）
  const captured = state.collapse ? rusRemaining : 0;
  const sweVP = 2 * rusDestroyed + captured + (croy && !croy.alive ? 2 : 0) + eastCount;
  const rusVP = 3 * sweDestroyed + 2 * rusEscaped + (eastCount === 0 ? 4 : 0);
  return { sweVP, rusVP, rusDestroyed, rusEscaped, captured, sweDestroyed };
}
function judgeByPoints(prefix) {
  const vp = victoryPoints();
  const diff = vp.sweVP - vp.rusVP;
  const detail = `（VP スウェーデン ${vp.sweVP} ― ロシア ${vp.rusVP}。露軍壊滅・捕虜 ${vp.rusDestroyed + vp.captured}、脱出 ${vp.rusEscaped}、瑞軍壊滅 ${vp.sweDestroyed}）`;
  if (diff >= 10) endGame("sweden", "スウェーデン軍の大勝利", `${prefix}ロシア包囲軍は壊滅し、ナルヴァの包囲は解かれた。史実に迫る結末である。${detail}`);
  else if (diff >= 5) endGame("sweden", "スウェーデン軍の勝利", `${prefix}ロシア軍は大きな損害を受けて退き、包囲は解かれた。${detail}`);
  else if (diff >= 1) endGame("sweden", "スウェーデン軍の小勝利", `${prefix}スウェーデン軍は築城線を破ったが、ロシア軍の多くは残った。包囲の帰趨はなお予断を許さない。${detail}`);
  else if (diff === 0) endGame("draw", "引き分け", `${prefix}両軍とも決め手を欠き、吹雪の中の戦いは痛み分けに終わった。${detail}`);
  else if (diff <= -6) endGame("russia", "ロシア軍の大勝利", `${prefix}スウェーデン救援軍は手痛い敗北を喫し、ナルヴァの運命は決した。${detail}`);
  else endGame("russia", "ロシア軍の勝利", `${prefix}築城線は持ちこたえ、スウェーデン軍の強襲は頓挫した。${detail}`);
}
function checkVictory() {
  if (state.phase === "over") return true;
  const karl = state.units.find(u => u.id === "karl");
  if (karl && !karl.alive) {
    endGame("russia", "ロシア軍の勝利", "カール12世が戦死した。18歳の王の冒険はナルヴァの雪原で終わり、スウェーデン軍は退いていった。");
    return true;
  }
  const rusLeft = countSide("russia", u => onMap(u));
  if (rusLeft === 0) { judgeByPoints("戦場にロシア軍は残っていない。"); return true; }
  const sweLeft = countSide("sweden", u => onMap(u));
  if (sweLeft === 0) {
    endGame("russia", "ロシア軍の勝利", "スウェーデン救援軍は壊滅した。ナルヴァの包囲は続く。");
    return true;
  }
  return false;
}
function judgeAtEnd() {
  judgeByPoints("8ターン終了。");
}
function endGame(winner, baseTitle, text) {
  state.phase = "over";
  state.winner = winner;
  const title = winner === "draw" ? baseTitle :
    `${winner === state.player ? "勝利" : "敗北"} ― ${baseTitle}`;
  document.getElementById("end-title").textContent = title;
  document.getElementById("end-text").textContent = text;
  document.getElementById("end-overlay").classList.remove("hidden");
  sfx(winner === state.player ? "win" : "lose");
  log(`■ ${baseTitle}：${text}`);
  updateStatus();
  draw();
}

// ---------- AI（両軍共用ドライバ） ----------
function aiTakeTurn(side, done) {
  const actors = state.units.filter(u => onMap(u) && u.side === side);
  let i = 0;
  const step = () => {
    if (state.phase === "over") { done(); return; }
    if (i >= actors.length) { done(); return; }
    const u = actors[i++];
    if (onMap(u)) {
      const pc = u.col, pr = u.row;
      aiActivate(u);
      if (onMap(u) && (u.col !== pc || u.row !== pr)) sfx("step"); // AIの移動には弱い足音
    }
    draw();
    if (checkVictory()) { done(); return; }
    setTimeout(step, 350);
  };
  step();
}
function bestAttackTarget(u) {
  const foeSide = enemyOf(u);
  const foes = state.units.filter(v => onMap(v) && v.side === foeSide &&
    distance(u.col, u.row, v.col, v.row) === 1 && u.type !== "art");
  if (!foes.length) return null;
  // 向きを加味した実効戦力比で評価する（側面・背面の目標を優先）。
  // 本陣は同程度の比率なら優先する。
  let best = null, bestScore = -Infinity;
  for (const v of foes) {
    const { aStr, dStr } = facingAdjusted(u, v);
    const score = aStr / dStr + (v.hq ? 0.35 : 0);
    if (score > bestScore) { bestScore = score; best = v; }
  }
  return best;
}
// AI用: ゴーポー突撃の好機の目標があれば返す
function bestGapaTarget(u) {
  if (u.side !== "sweden" || u.type !== "inf" || (u.disorderTurns || 0) > 0 || u.str <= 2) return null;
  const foes = state.units.filter(v => onMap(v) && v.side === "russia" && canGapa(u, v));
  if (!foes.length) return null;
  let best = null, bestScore = -Infinity;
  for (const v of foes) {
    const adj = facingAdjusted(u, v);
    const gapaRatio = (adj.aStr + 1) / Math.max(1, adj.dStr - 1);
    // 好機: 守備隊・本陣・弱った敵・側背面の目標、または突撃比率が高い場合
    const tempting = v.guard || v.hq || v.str <= 3 || adj.aspect !== "front";
    const need = u.hq ? 1.6 : (tempting ? 0.9 : 1.25); // 本隊は慎重に
    const score = gapaRatio - need;
    if (gapaRatio >= need && score > bestScore) { bestScore = score; best = v; }
  }
  return best;
}
// 向きを加味した実効戦力比（AI の攻撃可否判断用）
function effectiveRatio(u, v) {
  const { aStr, dStr } = facingAdjusted(u, v);
  return aStr / dStr;
}
function bestBombardTarget(u) {
  const foeSide = enemyOf(u);
  const foes = state.units.filter(v => onMap(v) && v.side === foeSide && canBombard(u, v));
  if (!foes.length) return null;
  const hq = foes.find(v => v.hq);
  if (hq) return hq;
  // 側面・背面に着弾する目標（防御が下がる）を優先する
  const adjDef = (v) => {
    const rel = circDist(sectorDir(v.col, v.row, u.col, u.row), v.face);
    return defenseStrength(v) - (rel === 2 ? 1 : rel === 3 ? 2 : 0);
  };
  foes.sort((a, b) => adjDef(a) - adjDef(b));
  return foes[0];
}
function nearestFoe(u) {
  const foeSide = enemyOf(u);
  const foes = state.units.filter(v => onMap(v) && v.side === foeSide);
  if (!foes.length) return null;
  foes.sort((a, b) => distance(u.col, u.row, a.col, a.row) - distance(u.col, u.row, b.col, b.row));
  return foes[0];
}
function aiActivate(u) {
  if (u.side === "russia" && state.collapse && !state.bridgeDown) { aiRout(u); return; }
  if (u.type === "art") { aiActivateArt(u); }
  else if (u.side === "sweden") aiActivateSweden(u);
  else aiActivateRussia(u);
  // 行動の最後に、最も近い脅威へ正面を向ける（背面を晒さない）
  if (onMap(u)) aiFaceNearest(u, 4);
}
// 最も近い敵（maxDist ヘックス以内）の方向へ、残り移動力の許す範囲で旋回する
function aiFaceNearest(u, maxDist) {
  if (u.attacked) return;
  const foe = nearestFoe(u);
  if (!foe || !onMap(foe)) return;
  if (distance(u.col, u.row, foe.col, foe.row) > maxDist) return;
  const want = sectorDir(u.col, u.row, foe.col, foe.row);
  let guard = 0;
  while (u.face !== want && guard++ < 3) {
    const diff = (want - u.face + 6) % 6;
    const dir = diff <= 3 ? 1 : -1;
    if (!rotateUnit(u, dir)) break;
  }
}
// 目標ヘックスへ近づく移動（スコア最小の到達可能ヘックスへ）
// opts.aspect が真なら、敵の側面・背面に付ける位置を優遇する。
function moveToward(u, goalFn, opts) {
  const reach = computeReachable(u);
  let best = null, bestScore = Infinity, bestEntry = null;
  const curScore = goalFn(u.col, u.row);
  for (const [k, entry] of reach.entries()) {
    const [c, r] = k.split(",").map(Number);
    let s = goalFn(c, r);
    if (opts && opts.aspect && u.type !== "art") {
      for (const v of state.units) {
        if (!onMap(v) || v.side === u.side) continue;
        if (distance(c, r, v.col, v.row) !== 1) continue;
        const rel = circDist(dirBetween(v.col, v.row, c, r), v.face);
        if (rel === 3) s -= 30;      // 敵の背面に付ける位置
        else if (rel === 2) s -= 15; // 敵の側面に付ける位置
      }
    }
    if (s < bestScore) { bestScore = s; best = [c, r]; bestEntry = entry; }
  }
  if (best && bestScore < curScore) {
    u.col = best[0]; u.row = best[1];
    u.face = bestEntry.face;
    u.mpLeft -= bestEntry.cost;
    u.moved = u.mpLeft < u.mp;
    u.chargeDist = (u.chargeDist || 0) + (bestEntry.steps || 0); // 騎兵の突撃ボーナス用
  }
}

// ---------- 砲兵AI（両軍共用） ----------
// 砲撃できる敵がいれば砲撃。いなければ、スウェーデン砲兵は丘陵へ前進し、
// ロシア砲兵は陣地を動かない（攻城砲）か線の後方を保つ。
function aiActivateArt(u) {
  const foe = bestBombardTarget(u);
  if (foe) { resolveBombard(u, foe); return; }
  if (u.side === "sweden") {
    // ヘルマンスベルクの丘陵（射程が線に届く位置）を目指す
    moveToward(u, (c, r) => {
      const t = terrainAt(c, r);
      const dLine = Math.max(0, 10 - c); // 築城線は col 10
      let s = distance(c, r, 7, 5) * 10;
      if (t.name === "丘陵") s -= 30;
      if (dLine <= ART_RANGE) s -= 20;
      return s;
    });
    const foe2 = bestBombardTarget(u);
    if (foe2) resolveBombard(u, foe2);
  }
}

// ---------- スウェーデン軍AI ----------
// 方針: 歩兵は築城線の最も弱い守備隊（または空きヘックス）を破って野営地へ進み、
// ド・クロワ本陣を狙う。騎兵は北翼がカンペルホルム橋の西詰めを抑えて退路を断ち、
// 他は線の突破に加わる。カール12世本隊は敗北条件そのものなので慎重に扱う。
function aiActivateSweden(u) {
  if (u.type === "cav" && u.id === "cav-n") {
    // 北翼騎兵は橋の西詰め (14,2) を目指す
    if (!(u.col === 14 && u.row === 2)) {
      moveToward(u, (c, r) => {
        let s = distance(c, r, 14, 2) * 100 + terrainAt(c, r).cost - terrainAt(c, r).def * 2;
        if (distance(c, r, 14, 2) > 1 && inEnemyZoc(c, r, u.side)) s += 15;
        return s;
      });
    }
    const foeB = bestAttackTarget(u);
    if (foeB && effectiveRatio(u, foeB) >= 0.9) resolveCombat(u, foeB);
    return;
  }
  const foeNow = bestAttackTarget(u);
  if (!(foeNow && foeNow.hq)) {
    const retreating = u.hq && u.str * 2 <= u.maxStr;
    const lineUnits = state.units.filter(v => onMap(v) && v.side === "russia" && v.guard && v.type === "inf");
    const croy = state.units.find(v => v.id === "croy");
    const breached = state.units.some(v => onMap(v) && v.side === "sweden" && v.col >= 11) ||
      lineUnits.length <= 2;
    let goal = null;
    if (retreating) goal = { col: 1, row: 5 };
    else if (u.type === "cav") goal = (croy && onMap(croy)) ? croy : nearestFoe(u);
    else if (breached && croy && onMap(croy)) goal = croy;
    else if (lineUnits.length) {
      lineUnits.sort((a, b) => defenseStrength(a) - defenseStrength(b));
      goal = lineUnits[0];
    } else goal = nearestFoe(u);
    if (goal) {
      moveToward(u, (c, r) => {
        const dGoal = distance(c, r, goal.col, goal.row);
        const t = terrainAt(c, r);
        let s = dGoal * 100 + t.cost - t.def * 2;
        if (dGoal > 1 && inEnemyZoc(c, r, u.side)) s += 15; // 攻撃位置以外では敵ZOCに留まらない
        const adj = state.units.filter(v => onMap(v) && v.side === "russia" &&
          distance(c, r, v.col, v.row) === 1).length;
        s += adj * (u.hq ? 45 : 12); // 囲まれる位置を避ける（本隊は強めに）
        // 空いた築城線ヘックスを抜ける動きを促す
        if (SCENARIO.map[r][c] === "t" && !unitAt(c, r)) s -= 25;
        return s;
      }, { aspect: true });
    }
  }
  const gapaFoe = bestGapaTarget(u);
  if (gapaFoe) { resolveGapa(u, gapaFoe); return; }
  const foe = bestAttackTarget(u);
  if (foe) {
    const ratio = effectiveRatio(u, foe);
    const need = (u.hq && !foe.hq) ? 1.3 : 0.9; // 本隊は雑兵戦で消耗しない
    if (ratio >= need) resolveCombat(u, foe);
  }
}

// ---------- ロシア軍AI ----------
// 方針: 第1線と砲兵・本陣は陣地を動かない。予備は突破口（築城線以東にいる
// スウェーデン軍、または線に迫る敵）へ向かう。騎兵は両翼で敵騎兵と対峙し、
// 北のシェレメーチェフは橋の西詰めを守る。
function aiActivateRussia(u) {
  if (u.hq) {
    // 本陣は敵が迫れば橋方面へ下がる（ド・クロワは最後まで統制を保とうとした）
    const threat = state.units.some(v => onMap(v) && v.side === "sweden" &&
      distance(u.col, u.row, v.col, v.row) <= 2);
    if (threat) {
      moveToward(u, (c, r) => distance(c, r, 14, 3) * 100 + terrainAt(c, r).cost - terrainAt(c, r).def * 2);
    }
    const foeH = bestAttackTarget(u);
    if (foeH && effectiveRatio(u, foeH) >= 0.9) resolveCombat(u, foeH);
    return;
  }
  if (u.guard) { // 第1線・砲兵は移動しない（向きを変えて迎え撃ち、攻撃のみ）
    aiFaceNearest(u, 3);
    const foe = bestAttackTarget(u);
    if (foe && effectiveRatio(u, foe) >= 0.9) resolveCombat(u, foe);
    return;
  }
  if (u.type === "cav" && u.id === "sheremetev") {
    const threat = state.units.some(v => onMap(v) && v.side === "sweden" &&
      distance(v.col, v.row, 14, 2) <= 4);
    if (threat && !(u.col === 13 && u.row === 2)) {
      moveToward(u, (c, r) => distance(c, r, 13, 2) * 100 + terrainAt(c, r).cost);
    } else {
      const foe = nearestFoe(u);
      if (foe && distance(u.col, u.row, foe.col, foe.row) > 1) {
        moveToward(u, (c, r) => distance(c, r, foe.col, foe.row) * 100 + terrainAt(c, r).cost - terrainAt(c, r).def * 2);
      }
    }
    const foeB = bestAttackTarget(u);
    if (foeB && effectiveRatio(u, foeB) >= 0.9) resolveCombat(u, foeB);
    return;
  }
  // 予備・騎兵：線を越えた敵、なければ最も近い敵へ
  const invader = state.units.filter(v => onMap(v) && v.side === "sweden" && v.col >= 10)
    .sort((a, b) => distance(u.col, u.row, a.col, a.row) - distance(u.col, u.row, b.col, b.row))[0];
  const target = invader || nearestFoe(u);
  if (target && distance(u.col, u.row, target.col, target.row) > 1) {
    moveToward(u, (c, r) => {
      let s = distance(c, r, target.col, target.row) * 100 + terrainAt(c, r).cost - terrainAt(c, r).def * 2;
      if (SCENARIO.map[r][c] === "t") s -= 20; // 築城線の上を好む
      return s;
    }, { aspect: true });
  }
  const foe = bestAttackTarget(u);
  if (foe && effectiveRatio(u, foe) >= 0.9) resolveCombat(u, foe);
}

// ---------- 総崩れ時のロシア軍AI（橋への敗走） ----------
function aiRout(u) {
  if (tryEscape(u)) return; // すでに橋の上にいれば渡る
  if (u.type === "art") return; // 砲兵は置き去りにされる（動けない）
  moveToward(u, (c, r) => {
    let s = distance(c, r, BRIDGE.col, BRIDGE.row) * 100 + terrainAt(c, r).cost;
    if (c === 14 && r === 2) s -= 40; // 橋の西詰めを強く好む
    return s;
  });
  tryEscape(u);
  // 橋に殺到する中でも、隣接する敵には反撃することがある（追い詰められた兵）
  const foe = bestAttackTarget(u);
  if (foe && Math.random() < 0.35 && effectiveRatio(u, foe) >= 0.9) {
    resolveCombat(u, foe);
  }
}

// ---------- ターン進行 ----------
// 1ターンはスウェーデン フェイズ → ロシア フェイズ。ロシアフェイズの終了でターンが進む。
function startPhase() {
  // ゴーポー突撃の反動（隊形の乱れ）は、自軍フェイズ開始時に1ずつ回復する
  for (const u of state.units) {
    if (u.side === state.phase && (u.disorderTurns || 0) > 0) u.disorderTurns--;
  }
  log(`— ターン${state.turn} ${sideLabel(state.phase)}フェイズ${state.phase === state.player ? "（あなた）" : "（AI）"} —`);
  sfx("phase");
  if (state.phase === "russia") checkCollapse(); // ロシアフェイズ開始時に総崩れ判定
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
    if (state.phase === "over") { updateStatus(); draw(); return; }
    advancePhase();
  });
}
function advancePhase() {
  state.selected = null;
  setGapaArmed(false);
  state.reachable = new Map();
  if (state.phase === "sweden") {
    state.phase = "russia";
    startPhase();
    return;
  }
  // ロシアフェイズ終了＝ターン終了
  checkBridgeCrowd();
  if (state.phase === "over") return;
  if (checkVictory()) return;
  if (state.turn >= SCENARIO.maxTurns) { judgeAtEnd(); return; }
  state.turn++;
  state.crossings = 0;
  for (const u of state.units) { u.moved = false; u.attacked = false; u.mpLeft = u.mp; u.chargeDist = 0; }
  state.phase = "sweden";
  if (state.turn === 2) log("❄ 吹雪が戦場を覆った。雪はロシア軍の顔を打ち、その銃火を乱している。スウェーデン軍は風を背に進む。");
  noteBreach();
  updateStatus();
  startPhase();
}
function endPhase() {
  if (state.phase !== state.player || state.busy) return;
  // プレイヤーのロシア軍ユニットが橋の上にいれば、フェイズ終了時に渡らせる
  for (const u of state.units) {
    if (onMap(u) && u.side === state.player && u.side === "russia") tryEscape(u);
  }
  advancePhase();
}
function kickoff() {
  // ゲーム開始直後、先手（スウェーデン）がAIなら自動でそのフェイズを動かす
  if (state.phase !== "over" && state.phase !== state.player) startPhase();
}

// ---------- 入力 ----------
function hexFromEvent(ev) {
  const rect = ev.target.getBoundingClientRect();
  const scaleX = ev.target.width / rect.width;
  const scaleY = ev.target.height / rect.height;
  const px = (ev.clientX - rect.left) * scaleX;
  const py = (ev.clientY - rect.top) * scaleY;
  let best = null, bestD = Infinity;
  for (let r = 0; r < SCENARIO.rows; r++) {
    for (let c = 0; c < SCENARIO.cols; c++) {
      const { x, y } = center(c, r);
      const d = Math.hypot(px - x, py - y);
      if (d < bestD) { bestD = d; best = [c, r]; }
    }
  }
  return bestD <= HEX_SIZE * 1.05 ? best : null;
}
function showUnitInfo(u, col, row) {
  const el = document.getElementById("unit-detail");
  if (u) {
    const t = terrainAt(u.col, u.row);
    const typeName = u.type === "inf" ? "歩兵" : u.type === "cav" ? "騎兵" : "砲兵（射程3・正面アーク内のみ砲撃可）";
    el.innerHTML = `<strong>${u.name}</strong>（${sideLabel(u.side)}・${typeName}）<br>` +
      `戦力 ${u.str} / ${u.maxStr}（攻撃時 ${attackStrength(u)}・防御時 ${defenseStrength(u)}）<br>` +
      `向き：${DIR_NAMES[u.face]}／地形：${t.name}` +
      ((u.disorderTurns || 0) > 0 ? `<br>⚠ 隊形の乱れ（ゴーポー突撃の反動：防御-1、回復するまでゴーポー不可）` : "") +
      (u.side === "sweden" && u.type === "cav" && (u.chargeDist || 0) >= 3 ? `<br>楔・密集突撃の勢い：今フェイズ ${u.chargeDist} ヘックス駆けて攻撃+${u.chargeDist >= 5 ? 2 : 1}` : "") +
      (u.side === state.player && state.phase === state.player ? `<br>移動力：残り ${u.mpLeft}（移動：${u.moved ? "一部使用" : "未使用"}／攻撃：${u.attacked ? "済" : "可"}）　旋回は Q（左）／E（右）キーかボタン（歩兵2・騎兵1・砲兵3）` : "") +
      (u.side === "russia" && u.col === BRIDGE.col && u.row === BRIDGE.row && !state.bridgeDown
        ? `<br>橋の上にいる。フェイズ終了時に枠があれば東岸へ脱出する（今ターン ${state.crossings}/${BRIDGE_CAPACITY}）。` : "");
  } else if (col !== undefined) {
    const t = terrainAt(col, row);
    el.innerHTML = t.cost === Infinity
      ? `地形：${t.name}（進入不可）`
      : `地形：${t.name}（移動コスト ${t.cost}、防御ボーナス +${t.def}）`;
  }
}
function onTap(ev) {
  if (state.phase !== state.player || state.busy) return;
  const hex = hexFromEvent(ev);
  if (!hex) return;
  const [c, r] = hex;
  const clicked = unitAt(c, r);
  const sel = state.selected;
  if (sel && clicked && clicked.side !== state.player && !sel.attacked) {
    // ゴーポー突撃の宣言待ちなら、条件を満たす目標には突撃で解決する
    if (state.gapaArmed && canGapa(sel, clicked)) {
      setGapaArmed(false);
      resolveGapa(sel, clicked);
      state.reachable = new Map();
      state.selected = onMap(sel) ? sel : null;
      showUnitInfo(state.selected, c, r);
      updateStatus();
      draw();
      return;
    }
    if (sel.type === "art") {
      if (canBombard(sel, clicked)) {
        resolveBombard(sel, clicked);
        state.reachable = new Map();
        state.selected = onMap(sel) ? sel : null;
        showUnitInfo(state.selected, c, r);
        updateStatus();
        draw();
        return;
      }
    } else if (distance(sel.col, sel.row, c, r) === 1) {
      resolveCombat(sel, clicked);
      state.reachable = new Map();
      state.selected = onMap(sel) ? sel : null;
      showUnitInfo(state.selected, c, r);
      updateStatus();
      draw();
      return;
    }
  }
  if (sel && !clicked && state.reachable.has(key(c, r)) && !sel.attacked) {
    const entry = state.reachable.get(key(c, r));
    sel.col = c; sel.row = r; sel.face = entry.face;
    sel.mpLeft -= entry.cost;
    sel.moved = sel.mpLeft < sel.mp;
    sel.chargeDist = (sel.chargeDist || 0) + (entry.steps || 0); // 騎兵の突撃ボーナス用
    sfx("move");
    if (sel.side === "russia") tryEscape(sel); // 橋に乗ったら即座に渡る判定
    if (!onMap(sel)) { state.selected = null; state.reachable = new Map(); } // 脱出したユニットは選択を外す
    else state.reachable = (sel.mpLeft > 0 && !sel.attacked) ? computeReachable(sel) : new Map();
    showUnitInfo(onMap(sel) ? sel : null, c, r);
    updateStatus();
    draw();
    return;
  }
  if (clicked && clicked.side === state.player) {
    state.selected = clicked;
    setGapaArmed(false);
    sfx("tap");
    state.reachable = (!clicked.attacked && clicked.mpLeft > 0) ? computeReachable(clicked) : new Map();
    showUnitInfo(clicked);
  } else {
    state.selected = clicked && clicked.side !== state.player ? state.selected : null;
    if (!clicked) { state.reachable = new Map(); }
    showUnitInfo(clicked, c, r);
  }
  draw();
}

// ---------- 描画・演出（プレゼンテーション層） ----------
// この節は見た目専用であり、ゲームの状態（state、ユニットの col/row/str 等）は
// 一切変更しない。ユニットの表示位置は renderPos で補間し、論理位置へ滑らかに
// 追随させる。戦闘演出は resolveCombat / resolveBombard から fxCombat() で
// 通知を受けるだけにとどめる。
const renderPos = new Map(); // unit.id -> {x, y} 表示用ピクセル座標
const combatFx = [];         // {x, y, die, t0} 戦闘フラッシュ＋ダイス表示
let snowFlakes = null;       // 吹雪の雪片 {x, y, r, sp, ph}
let paperTex = null;         // 紙テクスチャ（オフスクリーンに一度だけ生成）

// 効果音への通知（sound.js の Snd）。音響まわりの失敗がゲームに影響しないよう、
// ここで全て握りつぶす。sound.js が読み込まれていなくても安全。
function sfx(name, arg) {
  try {
    if (typeof Snd !== "undefined" && Snd && typeof Snd[name] === "function") Snd[name](arg);
  } catch (e) { /* 音響の失敗は無視する */ }
}

// 戦闘演出の登録（ゲーム結果には影響しない）
// 音は攻撃の種類で振り分ける: 砲撃=従来の戦闘音（大砲）、
// 歩兵の白兵戦=マスケット斉射＋歓声、騎兵の突撃=いななき＋歓声。
function fxCombat(defender, die, attacker, silent) {
  const { x, y } = center(defender.col, defender.row);
  combatFx.push({ x, y, die, t0: performance.now() });
  if (silent) return;
  if (!attacker) sfx("combat");
  else if (attacker.type === "art") sfx("combat");
  else if (attacker.type === "cav") sfx("meleeCav");
  else sfx("meleeInf");
}

// ヘックス座標から決定的に 0..1 を返す（装飾の配置をフレーム間で安定させる）
function hash2(c, r, k) {
  let n = (c * 374761393 + r * 668265263 + (k || 0) * 1442695041) >>> 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

// 紙テクスチャ（染みムラ＋紙の粒・繊維）をオフスクリーンに生成
function getPaper(w, h) {
  if (paperTex) return paperTex;
  const cv = document.createElement("canvas");
  cv.width = w; cv.height = h;
  const g = cv.getContext("2d");
  g.fillStyle = "#e6e4da";
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 26; i++) {
    const x = hash2(i, 7, 1) * w, y = hash2(3, i, 2) * h, r = 90 + hash2(i, i, 3) * 190;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, i % 2 === 0 ? "rgba(90,100,120,0.05)" : "rgba(255,255,250,0.06)");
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
function drawHillDecor(ctx, x, y, c, r) {
  const mounds = [[-9, 3, 13], [8, 5, 11], [-1, -6, 9]];
  for (let i = 0; i < mounds.length; i++) {
    const px = x + mounds[i][0] + (hash2(c, r, 20 + i) - 0.5) * 3;
    const py = y + mounds[i][1];
    const w = mounds[i][2], h = w * 0.58;
    ctx.beginPath();
    ctx.moveTo(px - w / 2, py + h / 2);
    ctx.quadraticCurveTo(px, py - h, px + w / 2, py + h / 2);
    ctx.closePath();
    ctx.fillStyle = "rgba(133,118,84,0.55)";
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(px, py - h * 0.82);
    ctx.quadraticCurveTo(px + w * 0.18, py - h * 0.05, px + w / 2, py + h / 2);
    ctx.lineTo(px, py + h / 2);
    ctx.closePath();
    ctx.fillStyle = "rgba(96,84,55,0.35)";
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
  // 雪帽子
  ctx.beginPath();
  ctx.moveTo(x, y - 6 * s);
  ctx.lineTo(x - 1.8 * s, y - 3.2 * s);
  ctx.lineTo(x + 1.8 * s, y - 3.2 * s);
  ctx.closePath();
  ctx.fillStyle = "rgba(245,248,250,0.85)";
  ctx.fill();
}
function drawWoodsDecor(ctx, x, y, c, r) {
  const spots = [[-10, -4], [9, -8], [1, 7], [-3, -11]];
  for (let i = 0; i < spots.length; i++) {
    const px = x + spots[i][0] + (hash2(c, r, 30 + i) - 0.5) * 4;
    const py = y + spots[i][1] + (hash2(c, r, 40 + i) - 0.5) * 3;
    drawTree(ctx, px, py, 0.75 + hash2(c, r, 50 + i) * 0.3);
  }
}
function drawPlainDecor(ctx, x, y, c, r) {
  // 雪原の吹きだまり
  ctx.strokeStyle = "rgba(140,150,160,0.35)";
  ctx.lineWidth = 1;
  for (let i = 0; i < 3; i++) {
    const px = x + (hash2(c, r, 70 + i) - 0.5) * 26;
    const py = y + (hash2(c, r, 80 + i) - 0.5) * 20;
    ctx.beginPath();
    ctx.moveTo(px - 5, py);
    ctx.quadraticCurveTo(px, py - 2.4, px + 5, py);
    ctx.stroke();
  }
}
function drawWorksDecor(ctx, x, y, c, r) {
  // 西側（左）の壕の影
  ctx.fillStyle = "rgba(70,55,30,0.35)";
  ctx.beginPath();
  ctx.ellipse(x - 8, y + 2, 4.5, 11, 0, 0, Math.PI * 2);
  ctx.fill();
  // 土塁
  ctx.beginPath();
  ctx.ellipse(x + 2, y, 9, 12, 0, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(122,95,52,0.75)";
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(x + 2, y - 2, 6, 8, 0, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(146,118,66,0.8)";
  ctx.fill();
  // 逆茂木・杭（西へ向けて）
  ctx.strokeStyle = "#5d4630";
  ctx.lineWidth = 1.6;
  for (let i = -1; i <= 1; i++) {
    ctx.beginPath();
    ctx.moveTo(x - 4, y + i * 6);
    ctx.lineTo(x - 11, y + i * 6 - 2);
    ctx.stroke();
  }
}
function drawRiverDecor(ctx, x, y, c, r) {
  ctx.strokeStyle = "rgba(230,240,248,0.4)";
  ctx.lineWidth = 1.1;
  for (let i = 0; i < 2; i++) {
    const off = (i - 0.5) * 9 + (hash2(c, r, 60 + i) - 0.5) * 3;
    ctx.beginPath();
    ctx.moveTo(x + off - 3, y - 10);
    ctx.quadraticCurveTo(x + off + 2, y, x + off - 3, y + 10);
    ctx.stroke();
  }
}
function drawBridgeDecor(ctx, x, y) {
  if (state.bridgeDown) {
    // 崩落した橋：折れた橋桁
    ctx.strokeStyle = "#6d5133";
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(x - 12, y - 2); ctx.lineTo(x - 2, y + 5); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x + 12, y - 3); ctx.lineTo(x + 3, y + 4); ctx.stroke();
    ctx.strokeStyle = "rgba(230,240,248,0.6)";
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(x - 4, y + 8); ctx.lineTo(x + 5, y + 9); ctx.stroke();
    return;
  }
  // 木橋の橋板
  ctx.fillStyle = "#8a6d45";
  ctx.fillRect(x - 13, y - 6, 26, 12);
  ctx.strokeStyle = "#5d4630";
  ctx.lineWidth = 1;
  for (let i = -2; i <= 2; i++) {
    ctx.beginPath();
    ctx.moveTo(x + i * 5 - 2.5, y - 6);
    ctx.lineTo(x + i * 5 - 2.5, y + 6);
    ctx.stroke();
  }
  ctx.strokeStyle = "#4c3823";
  ctx.lineWidth = 1.6;
  ctx.strokeRect(x - 13, y - 6, 26, 12);
}
function drawFortIcon(ctx, x, y) {
  ctx.save();
  ctx.translate(x, y - 9);
  // 星形要塞の稜堡を簡略化した石垣
  ctx.fillStyle = "#7d7466";
  ctx.beginPath();
  ctx.moveTo(-11, 8); ctx.lineTo(-8, 0); ctx.lineTo(8, 0); ctx.lineTo(11, 8);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#efe9da";
  ctx.fillRect(-7, -7, 14, 7);
  ctx.strokeStyle = "rgba(60,50,35,0.6)";
  ctx.lineWidth = 0.8;
  ctx.strokeRect(-7, -7, 14, 7);
  ctx.fillStyle = "#4c4438";
  ctx.beginPath();
  ctx.moveTo(-10, -7); ctx.lineTo(0, -13); ctx.lineTo(10, -7);
  ctx.closePath(); ctx.fill();
  ctx.restore();
}
// 街道：隣接する街道ヘックス同士を中心線で結ぶ
function drawRoads(ctx) {
  const roadSet = new Set();
  for (let r = 0; r < SCENARIO.rows; r++)
    for (let c = 0; c < SCENARIO.cols; c++)
      if (SCENARIO.map[r][c] === "r") roadSet.add(key(c, r));
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const [w, col] of [[9, "rgba(160,145,105,0.9)"], [5.5, "#f0e8d2"]]) {
    ctx.strokeStyle = col;
    ctx.lineWidth = w;
    ctx.beginPath();
    for (const k of roadSet) {
      const [c, r] = k.split(",").map(Number);
      const a = center(c, r);
      for (const [nc, nr] of neighbors(c, r)) {
        if (!roadSet.has(key(nc, nr))) continue;
        if (key(nc, nr) < k) continue;
        const b = center(nc, nr);
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
      }
    }
    ctx.stroke();
  }
}

// ---------- 陣営の紋（本陣カウンター用） ----------
function drawEmblem(ctx, x, y, side) {
  ctx.beginPath();
  ctx.arc(x, y, 7.4, 0, Math.PI * 2);
  if (side === "sweden") {
    ctx.fillStyle = "#1d4e89";
    ctx.fill();
    ctx.strokeStyle = "#f2c230";
    ctx.lineWidth = 1;
    ctx.stroke();
    // 黄の十字
    ctx.fillStyle = "#f2c230";
    ctx.fillRect(x - 1.1, y - 5, 2.2, 10);
    ctx.fillRect(x - 5, y - 1.1, 10, 2.2);
  } else {
    ctx.fillStyle = "#f2eee2";
    ctx.fill();
    ctx.strokeStyle = "#8a2f23";
    ctx.lineWidth = 1;
    ctx.stroke();
    // 聖アンデレ十字（青の斜十字）
    ctx.strokeStyle = "#2a4d8f";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x - 4, y - 4); ctx.lineTo(x + 4, y + 4);
    ctx.moveTo(x + 4, y - 4); ctx.lineTo(x - 4, y + 4);
    ctx.stroke();
  }
}

// ---------- ユニットカウンター ----------
const COUNTER_W = 46, COUNTER_H = 36;
function drawUnit(ctx, u, now) {
  let rp = renderPos.get(u.id);
  if (!rp) {
    const ctr = center(u.col, u.row);
    rp = { x: ctr.x, y: ctr.y };
    renderPos.set(u.id, rp);
  }
  const x = rp.x, y = rp.y;
  const done = state.phase === state.player && u.side === state.player && u.attacked;
  ctx.save();
  ctx.globalAlpha = done ? 0.55 : 1;
  // 影
  roundRectPath(ctx, x - COUNTER_W / 2 + 2, y - COUNTER_H / 2 + 3, COUNTER_W, COUNTER_H, 5);
  ctx.fillStyle = "rgba(30,35,45,0.3)";
  ctx.fill();
  // 本体（縦グラデーション）。スウェーデン＝青、ロシア＝緑
  const grad = ctx.createLinearGradient(x, y - COUNTER_H / 2, x, y + COUNTER_H / 2);
  if (u.side === "sweden") { grad.addColorStop(0, "#2a63a8"); grad.addColorStop(1, "#1a3f6e"); }
  else { grad.addColorStop(0, "#3a7048"); grad.addColorStop(1, "#22452b"); }
  roundRectPath(ctx, x - COUNTER_W / 2, y - COUNTER_H / 2, COUNTER_W, COUNTER_H, 5);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.lineWidth = u.hq ? 2.6 : 1.4;
  ctx.strokeStyle = u.hq ? "#f2c230" : "#eef0e6";
  ctx.stroke();
  // 選択中ハイライト（脈動する金の枠）
  if (state.selected === u) {
    const pad = 3 + Math.sin(now / 220) * 0.8;
    roundRectPath(ctx, x - COUNTER_W / 2 - pad, y - COUNTER_H / 2 - pad,
      COUNTER_W + pad * 2, COUNTER_H + pad * 2, 7);
    ctx.strokeStyle = "#ffdf3a";
    ctx.lineWidth = 2.4;
    ctx.stroke();
  }
  // 紋（本陣のみ、左上）
  if (u.hq) drawEmblem(ctx, x - COUNTER_W / 2 + 9, y - COUNTER_H / 2 + 9, u.side);
  // 兵種マーク（砲兵は大砲の丸、騎兵は馬蹄ふうの弧）
  ctx.fillStyle = "#fff8ea";
  ctx.font = "bold 10.5px 'Hiragino Kaku Gothic ProN', 'Yu Gothic', sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const label = u.type === "art" ? u.short + " ●" : u.short;
  ctx.fillText(label, u.hq ? x + 4 : x, y - 7);
  // 戦力・移動力
  ctx.font = "bold 10px sans-serif";
  ctx.textAlign = "left";
  ctx.fillStyle = "rgba(255,248,234,0.95)";
  ctx.fillText("戦" + u.str, x - COUNTER_W / 2 + 5, y + 9);
  ctx.textAlign = "right";
  ctx.fillStyle = "rgba(255,248,234,0.75)";
  ctx.fillText("移" + u.mp, x + COUNTER_W / 2 - 5, y + 9);
  ctx.textAlign = "center";
  // 向きマーカー（楔形の矢印）: カウンターの縁から向き方向へ突き出す
  {
    const ang = -Math.PI / 3 * u.face;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const tipX = x + ca * (COUNTER_H / 2 + 9), tipY = y + sa * (COUNTER_H / 2 + 9);
    const bx = x + ca * (COUNTER_H / 2 - 3), by = y + sa * (COUNTER_H / 2 - 3);
    const px = -sa, py = ca;
    ctx.beginPath();
    ctx.moveTo(bx + px * 6.5, by + py * 6.5);
    ctx.lineTo(tipX, tipY);
    ctx.lineTo(bx - px * 6.5, by - py * 6.5);
    ctx.closePath();
    ctx.fillStyle = "#ffd94a";
    ctx.fill();
    ctx.strokeStyle = "rgba(40,32,10,0.85)";
    ctx.lineWidth = 1.1;
    ctx.stroke();
  }
  // ステップロス：彩度を落とし、ひびを入れる
  if (u.str < u.maxStr) {
    const severity = 1 - u.str / u.maxStr;
    roundRectPath(ctx, x - COUNTER_W / 2, y - COUNTER_H / 2, COUNTER_W, COUNTER_H, 5);
    ctx.fillStyle = `rgba(52,48,44,${0.16 + severity * 0.3})`;
    ctx.fill();
    ctx.strokeStyle = "rgba(28,20,12,0.6)";
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(x - 5, y - COUNTER_H / 2 + 1);
    ctx.lineTo(x - 2, y - 5);
    ctx.lineTo(x - 4, y + 1);
    ctx.lineTo(x, y + 7);
    ctx.stroke();
    if (severity >= 0.5) {
      ctx.beginPath();
      ctx.moveTo(x + 10, y - COUNTER_H / 2 + 1);
      ctx.lineTo(x + 8, y - 3);
      ctx.lineTo(x + 11, y + 3);
      ctx.stroke();
    }
  }
  ctx.restore();
}

// ---------- 包囲される要塞の煙 ----------
function drawFortressSmoke(ctx, now) {
  const ctr = center(14, 6);
  const fx0 = ctr.x, fy = ctr.y - 16;
  for (let i = 0; i < 8; i++) {
    const age = ((now / 3200) + i / 8) % 1;
    const sx = fx0 + Math.sin(age * 5 + i * 1.7) * 3 + age * 14; // 風で東へ流れる
    const sy = fy - age * 34;
    const sr = 2.4 + age * 7;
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
      ctx.arc(f.x, f.y, 7 + p * 30, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255,214,90,${0.85 * (1 - p)})`;
      ctx.lineWidth = 3 * (1 - p) + 0.5;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(f.x, f.y, 17 * (1 - p) + 3, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255,240,180,${0.35 * (1 - p)})`;
      ctx.fill();
    }
    const pop = age < 130 ? 0.55 + 0.45 * (age / 130) : 1;
    const fade = age > 1050 ? Math.max(0, 1 - (age - 1050) / 350) : 1;
    const s = 26 * pop;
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
function ensureSnow(w, h) {
  if (snowFlakes) return;
  snowFlakes = [];
  for (let i = 0; i < 170; i++) {
    snowFlakes.push({
      x: Math.random() * w, y: Math.random() * h,
      r: 1 + Math.random() * 1.9, sp: 130 + Math.random() * 190,
      drift: 60 + Math.random() * 90, ph: Math.random() * Math.PI * 2
    });
  }
}
function updateSnow(dt, w, h, now) {
  ensureSnow(w, h);
  const s = dt / 1000;
  for (const d of snowFlakes) {
    d.y += d.sp * s;
    d.x += (d.drift + Math.sin(now / 500 + d.ph) * 22) * s; // 風は西から東へ
    if (d.y > h + 6) { d.y = -6; d.x = Math.random() * w - 60; }
    if (d.x > w + 6) { d.x = -6; d.y = Math.random() * h; }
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
    const ctr = center(u.col, u.row);
    const rp = renderPos.get(u.id);
    if (!rp) { renderPos.set(u.id, { x: ctr.x, y: ctr.y }); continue; }
    const dx = ctr.x - rp.x, dy = ctr.y - rp.y;
    if (Math.hypot(dx, dy) > HEX_SIZE * 4) { rp.x = ctr.x; rp.y = ctr.y; }
    else { rp.x += dx * f; rp.y += dy * f; }
  }
  for (let i = combatFx.length - 1; i >= 0; i--) {
    if (now - combatFx[i].t0 > 1450) combatFx.splice(i, 1);
  }
  const storm = isBlizzard() && state.phase !== "over";
  if (storm) updateSnow(dt, canvas.width, canvas.height, now);
  sfx("syncSnow", storm); // 風音を吹雪アニメーションと連動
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
  ctx.clearRect(0, 0, W, H);
  ctx.drawImage(getPaper(W, H), 0, 0);
  // 地形
  for (let r = 0; r < SCENARIO.rows; r++) {
    for (let c = 0; c < SCENARIO.cols; c++) {
      const { x, y } = center(c, r);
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
      ctx.strokeStyle = "rgba(90,95,100,0.45)";
      ctx.lineWidth = 1;
      ctx.stroke();
      const ch = SCENARIO.map[r][c];
      if (ch === "h") drawHillDecor(ctx, x, y, c, r);
      else if (ch === "w") drawWoodsDecor(ctx, x, y, c, r);
      else if (ch === "t") drawWorksDecor(ctx, x, y, c, r);
      else if (ch === "~") drawRiverDecor(ctx, x, y, c, r);
      else if (ch === "B") drawBridgeDecor(ctx, x, y);
      else if (ch === "C" || ch === "I") drawFortIcon(ctx, x, y);
      else if (ch === ".") drawPlainDecor(ctx, x, y, c, r);
    }
  }
  drawRoads(ctx);
  // 選択中ユニットの正面アーク（正面＋前左＋前右）を薄くハイライト
  if (state.selected && state.phase === state.player && onMap(state.selected)) {
    const u = state.selected;
    const arcKeys = new Set();
    const ns = neighbors(u.col, u.row);
    for (let i = 0; i < ns.length; i++) {
      if (circDist(i, u.face) <= 1) arcKeys.add(key(ns[i][0], ns[i][1]));
    }
    if (u.type === "art") {
      for (let r = 0; r < SCENARIO.rows; r++) {
        for (let c = 0; c < SCENARIO.cols; c++) {
          const d = distance(u.col, u.row, c, r);
          if (d >= 1 && d <= ART_RANGE && circDist(sectorDir(u.col, u.row, c, r), u.face) <= 1) {
            arcKeys.add(key(c, r));
          }
        }
      }
    }
    for (const k of arcKeys) {
      const [c, r] = k.split(",").map(Number);
      const { x, y } = center(c, r);
      hexPath(ctx, x, y, HEX_SIZE - 2);
      ctx.fillStyle = "rgba(255,255,255,0.20)";
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.55)";
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }
  // 移動可能ヘックス（旋回上乗せを含む経路はオレンジ寄りに表示）
  if (state.selected && state.phase === state.player) {
    for (const [k, entry] of state.reachable.entries()) {
      const [c, r] = k.split(",").map(Number);
      const { x, y } = center(c, r);
      hexPath(ctx, x, y, HEX_SIZE - 2);
      ctx.fillStyle = entry.turned ? "rgba(255,186,110,0.45)" : "rgba(255,244,196,0.42)";
      ctx.fill();
      ctx.strokeStyle = entry.turned ? "rgba(170,95,25,0.9)" : "rgba(150,112,36,0.9)";
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, 2.2, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(130,98,32,0.55)";
      ctx.fill();
    }
  }
  // 地名
  ctx.font = "bold 10.5px 'Hiragino Mincho ProN', 'Yu Mincho', serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  for (const lb of SCENARIO.labels) {
    const { x, y } = center(lb.col, lb.row);
    const ty = y + HEX_SIZE - 3;
    ctx.lineWidth = 3.2;
    ctx.strokeStyle = "rgba(246,248,244,0.92)";
    ctx.strokeText(lb.text, x, ty);
    ctx.fillStyle = "rgba(40,45,55,0.92)";
    ctx.fillText(lb.text, x, ty);
  }
  // 攻撃・砲撃可能な敵のハイライト
  if (state.selected && state.phase === state.player && state.selected.side === state.player && !state.selected.attacked) {
    for (const u of state.units) {
      if (!onMap(u) || u.side === state.player) continue;
      const inRange = state.selected.type === "art"
        ? canBombard(state.selected, u)
        : distance(state.selected.col, state.selected.row, u.col, u.row) === 1;
      if (!inRange) continue;
      const { x, y } = center(u.col, u.row);
      ctx.beginPath();
      ctx.arc(x, y, HEX_SIZE * 0.52 + Math.sin(now / 200) * 1.8, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(200,40,25,0.85)";
      ctx.lineWidth = 2.2;
      ctx.stroke();
    }
  }
  // ユニット
  for (const u of state.units) {
    if (!onMap(u)) continue;
    drawUnit(ctx, u, now);
  }
  drawFortressSmoke(ctx, now);
  drawCombatFx(ctx, now);
  // 地図の枠（二重罫）
  ctx.strokeStyle = "#5d6a7a";
  ctx.lineWidth = 3;
  ctx.strokeRect(5, 5, W - 10, H - 10);
  ctx.lineWidth = 1;
  ctx.strokeRect(10.5, 10.5, W - 21, H - 21);
  // 吹雪（第2ターン以降。描画だけなので操作は妨げない）
  if (isBlizzard() && state.phase !== "over") {
    drawSnow(ctx, W, H);
  }
}

// ---------- 起動 ----------
// サウンドUI（ヘッダのトグルボタンと開始オーバーレイのチェックボックスを同期させる）
function refreshSoundUi() {
  let on = true;
  try { if (typeof Snd !== "undefined" && Snd) on = Snd.isOn(); } catch (e) { /* 既定はオン表示 */ }
  const btn = document.getElementById("sound-toggle");
  if (btn) btn.textContent = on ? "🔊 音オン" : "🔇 音オフ";
  const chk = document.getElementById("sound-check");
  if (chk) chk.checked = on;
}
document.getElementById("map").addEventListener("click", onTap);
document.getElementById("end-phase").addEventListener("click", endPhase);
document.getElementById("rot-left").addEventListener("click", () => rotateSelected(1));
document.getElementById("rot-right").addEventListener("click", () => rotateSelected(-1));
document.getElementById("gapa-toggle").addEventListener("click", toggleGapa);
document.addEventListener("keydown", (ev) => {
  if (ev.key === "q" || ev.key === "Q") rotateSelected(1);
  else if (ev.key === "e" || ev.key === "E") rotateSelected(-1);
  else if (ev.key === "g" || ev.key === "G") toggleGapa();
});
document.getElementById("restart").addEventListener("click", () => { sfx("tap"); initGame(); showUnitInfo(null); kickoff(); });
document.getElementById("again").addEventListener("click", () => {
  sfx("tap");
  document.getElementById("end-overlay").classList.add("hidden");
  initGame();
  showUnitInfo(null);
  kickoff();
});
document.getElementById("sound-toggle").addEventListener("click", () => {
  try {
    if (typeof Snd !== "undefined" && Snd) { Snd.unlock(); Snd.toggle(); }
  } catch (e) { /* 音響の失敗は無視する */ }
  refreshSoundUi();
  sfx("tap");
});
document.getElementById("sound-check").addEventListener("change", (ev) => {
  try { if (typeof Snd !== "undefined" && Snd) Snd.setOn(ev.target.checked); } catch (e) { /* 音響の失敗は無視する */ }
  refreshSoundUi();
});
document.getElementById("start-game").addEventListener("click", () => {
  state.player = document.querySelector('input[name="side"]:checked').value;
  try {
    if (typeof Snd !== "undefined" && Snd) {
      const chk = document.getElementById("sound-check");
      if (chk) Snd.setOn(chk.checked);
      Snd.unlock();
    }
  } catch (e) { /* 音響の失敗は無視する */ }
  sfx("tap");
  refreshSoundUi();
  document.getElementById("start-overlay").style.display = "none";
  initGame();
  kickoff();
});
refreshSoundUi();
initGame();
requestAnimationFrame(animate);
