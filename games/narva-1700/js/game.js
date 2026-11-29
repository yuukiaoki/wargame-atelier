// ナルヴァ 1700 — ヘックスウォーゲームエンジン
// ルール概要:
// - ターン制（スウェーデン フェイズ → ロシア フェイズ）。全8ターン。
// - 移動はダイクストラで到達可能ヘックスを計算（地形コスト＋敵ZOCで停止）。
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

const state = {
  player: "sweden", // プレイヤーが指揮する軍（もう一方はAI）
  turn: 1,
  phase: "sweden", // "sweden" | "russia" | "over"
  units: [],
  selected: null,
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
    ...u, maxStr: u.str, alive: true, escaped: false, moved: false, attacked: false
  }));
  state.turn = 1;
  state.phase = "sweden";
  state.selected = null;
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
  if (unit.side === "sweden" && unit.type === "cav" && defender &&
      SCENARIO.map[defender.row][defender.col] === "t") s -= 1; // 騎兵は築城線に弱い
  return Math.max(1, s);
}
function defenseStrength(unit) {
  let s = unit.str + terrainAt(unit.col, unit.row).def;
  if (unit.side === "russia" && isBlizzard()) s -= 1; // 吹雪が顔を打ち、銃火が効かない
  if (unit.side === "russia" && state.collapse) s -= 1; // 総崩れの混乱
  return Math.max(1, s);
}

// ---------- 移動 ----------
function computeReachable(unit) {
  const result = new Map();
  const dist = new Map();
  const startK = key(unit.col, unit.row);
  dist.set(startK, 0);
  const pq = [[0, unit.col, unit.row]];
  while (pq.length) {
    pq.sort((a, b) => a[0] - b[0]);
    const [cost, c, r] = pq.shift();
    if (cost > (dist.get(key(c, r)) ?? Infinity)) continue;
    // 敵ZOCに入ったらそこで停止（開始ヘックスを除く）
    const stopped = !(c === unit.col && r === unit.row) && inEnemyZoc(c, r, unit.side);
    if (stopped) continue;
    for (const [nc, nr] of neighbors(c, r)) {
      if (!passable(nc, nr)) continue;
      if (nc === EAST_BANK.col && nr === EAST_BANK.row) continue; // 東岸へは橋からの脱出でのみ入る
      if (state.bridgeDown && nc === BRIDGE.col && nr === BRIDGE.row) continue; // 落橋後は渡れない
      const occ = unitAt(nc, nr);
      if (occ && occ.side !== unit.side) continue; // 敵ユニットのヘックスには入れない
      let step = terrainAt(nc, nr).cost;
      if (inEnemyZoc(nc, nr, unit.side)) step += 2;
      const nCost = cost + step;
      if (nCost > unit.mp) continue;
      const nk = key(nc, nr);
      if (nCost < (dist.get(nk) ?? Infinity)) {
        dist.set(nk, nCost);
        if (!occ) result.set(nk, nCost); // 味方のいるヘックスは通過のみ
        pq.push([nCost, nc, nr]);
      }
    }
  }
  return result;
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
      .sort((a, b) => distance(b[0], b[1], attacker.col, attacker.row) - distance(a[0], a[1], attacker.col, attacker.row));
    const safe = options.filter(([c, r]) => !inEnemyZoc(c, r, unit.side));
    const pick = (safe.length ? safe : options)[0];
    if (!pick) { applyLoss(unit, 1); if (unit.alive) log(`　${sideLabel(unit.side)}の${unit.name} は退却できず追加損害。`); continue; }
    unit.col = pick[0]; unit.row = pick[1];
  }
}
function resolveCombat(attacker, defender) {
  const aStr = attackStrength(attacker, defender);
  const dStr = defenseStrength(defender);
  const ratio = aStr / dStr;
  const die = 1 + Math.floor(Math.random() * 6);
  const [aLoss, dLoss, dRet] = CRT[crtColumn(ratio)][die - 1];
  log(`⚔ ${sideLabel(attacker.side)}・${attacker.name}（戦力${aStr}）→ ${sideLabel(defender.side)}・${defender.name}（防御${dStr}）比${ratio.toFixed(1)}:1、ダイス${die}：攻-${aLoss === 99 ? "壊滅" : aLoss} 守-${dLoss === 99 ? "壊滅" : dLoss}${dRet ? ` 守退却${dRet}` : ""}`);
  fxCombat(defender, die); // 演出層への通知（見た目のみ。結果には影響しない）
  applyLoss(defender, dLoss);
  if (defender.alive && dRet) retreat(defender, dRet, attacker);
  applyLoss(attacker, aLoss);
  attacker.attacked = true;
  noteBreach();
  checkVictory();
}
// 砲撃：射程内の敵を砲撃する。攻撃側は損害を受けず、防御側は退却しない。損害は最大2。
function resolveBombard(attacker, defender) {
  const aStr = attackStrength(attacker, defender);
  const dStr = defenseStrength(defender);
  const ratio = aStr / dStr;
  const die = 1 + Math.floor(Math.random() * 6);
  const raw = CRT[crtColumn(ratio)][die - 1][1];
  const dLoss = Math.min(2, raw);
  log(`💥 ${sideLabel(attacker.side)}・${attacker.name} が砲撃（戦力${aStr}）→ ${sideLabel(defender.side)}・${defender.name}（防御${dStr}）比${ratio.toFixed(1)}:1、ダイス${die}：守-${dLoss === 99 ? "壊滅" : dLoss}`);
  fxCombat(defender, die);
  applyLoss(defender, dLoss);
  attacker.attacked = true;
  noteBreach();
  checkVictory();
}
function canBombard(attacker, defender) {
  if (attacker.type !== "art" || attacker.attacked) return false;
  const d = distance(attacker.col, attacker.row, defender.col, defender.row);
  return d >= 1 && d <= ART_RANGE;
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
  const hq = foes.find(v => v.hq);
  if (hq) return hq;
  foes.sort((a, b) => defenseStrength(a) - defenseStrength(b));
  return foes[0];
}
function bestBombardTarget(u) {
  const foeSide = enemyOf(u);
  const foes = state.units.filter(v => onMap(v) && v.side === foeSide && canBombard(u, v));
  if (!foes.length) return null;
  const hq = foes.find(v => v.hq);
  if (hq) return hq;
  foes.sort((a, b) => defenseStrength(a) - defenseStrength(b));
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
  if (u.type === "art") { aiActivateArt(u); return; }
  if (u.side === "sweden") aiActivateSweden(u);
  else aiActivateRussia(u);
}
// 目標ヘックスへ近づく移動（スコア最小の到達可能ヘックスへ）
function moveToward(u, goalFn, opts) {
  const reach = computeReachable(u);
  let best = null, bestScore = Infinity;
  const curScore = goalFn(u.col, u.row);
  for (const k of reach.keys()) {
    const [c, r] = k.split(",").map(Number);
    const s = goalFn(c, r);
    if (s < bestScore) { bestScore = s; best = [c, r]; }
  }
  if (best && bestScore < curScore) { u.col = best[0]; u.row = best[1]; u.moved = true; }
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
    if (foeB && attackStrength(u, foeB) / defenseStrength(foeB) >= 0.9) resolveCombat(u, foeB);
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
      });
    }
  }
  const foe = bestAttackTarget(u);
  if (foe) {
    const ratio = attackStrength(u, foe) / defenseStrength(foe);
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
    if (foeH && attackStrength(u, foeH) / defenseStrength(foeH) >= 0.9) resolveCombat(u, foeH);
    return;
  }
  if (u.guard) { // 第1線・砲兵は移動しない（攻撃のみ）
    const foe = bestAttackTarget(u);
    if (foe && attackStrength(u, foe) / defenseStrength(foe) >= 0.9) resolveCombat(u, foe);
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
    if (foeB && attackStrength(u, foeB) / defenseStrength(foeB) >= 0.9) resolveCombat(u, foeB);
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
    });
  }
  const foe = bestAttackTarget(u);
  if (foe && attackStrength(u, foe) / defenseStrength(foe) >= 0.9) resolveCombat(u, foe);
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
  if (foe && Math.random() < 0.35 && attackStrength(u, foe) / defenseStrength(foe) >= 0.9) {
    resolveCombat(u, foe);
  }
}

// ---------- ターン進行 ----------
// 1ターンはスウェーデン フェイズ → ロシア フェイズ。ロシアフェイズの終了でターンが進む。
function startPhase() {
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
  for (const u of state.units) { u.moved = false; u.attacked = false; }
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
    const typeName = u.type === "inf" ? "歩兵" : u.type === "cav" ? "騎兵" : "砲兵（射程3・砲撃のみ）";
    el.innerHTML = `<strong>${u.name}</strong>（${sideLabel(u.side)}・${typeName}）<br>` +
      `戦力 ${u.str} / ${u.maxStr}（攻撃時 ${attackStrength(u)}・防御時 ${defenseStrength(u)}）<br>` +
      `地形：${t.name}` +
      (u.side === state.player && state.phase === state.player ? `<br>移動：${u.moved ? "済" : "可"}／攻撃：${u.attacked ? "済" : "可"}` : "") +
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
    if (sel.type === "art") {
      if (canBombard(sel, clicked)) {
        resolveBombard(sel, clicked);
        state.selected = onMap(sel) ? sel : null;
        showUnitInfo(state.selected, c, r);
        updateStatus();
        draw();
        return;
      }
    } else if (distance(sel.col, sel.row, c, r) === 1) {
      resolveCombat(sel, clicked);
      state.selected = onMap(sel) ? sel : null;
      showUnitInfo(state.selected, c, r);
      updateStatus();
      draw();
      return;
    }
  }
  if (sel && !clicked && state.reachable.has(key(c, r)) && !sel.moved && !sel.attacked) {
    sel.col = c; sel.row = r; sel.moved = true;
    sfx("move");
    if (sel.side === "russia") tryEscape(sel); // 橋に乗ったら即座に渡る判定
    state.reachable = new Map();
    if (!onMap(sel)) state.selected = null; // 脱出したユニットは選択を外す
    showUnitInfo(onMap(sel) ? sel : null, c, r);
    updateStatus();
    draw();
    return;
  }
  if (clicked && clicked.side === state.player) {
    state.selected = clicked;
    sfx("tap");
    state.reachable = (!clicked.moved && !clicked.attacked) ? computeReachable(clicked) : new Map();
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
function fxCombat(defender, die) {
  const { x, y } = center(defender.col, defender.row);
  combatFx.push({ x, y, die, t0: performance.now() });
  sfx("combat");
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
  // 移動可能ヘックス
  if (state.selected && state.phase === state.player) {
    for (const k of state.reachable.keys()) {
      const [c, r] = k.split(",").map(Number);
      const { x, y } = center(c, r);
      hexPath(ctx, x, y, HEX_SIZE - 2);
      ctx.fillStyle = "rgba(255,244,196,0.42)";
      ctx.fill();
      ctx.strokeStyle = "rgba(150,112,36,0.9)";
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
