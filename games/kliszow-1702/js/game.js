// クリッソウ 1702 — ヘックスウォーゲームエンジン
// ルール概要:
// - ターン制（スウェーデン軍フェイズ → 連合軍フェイズ）。全8ターン。スウェーデン軍が先手。
// - 移動はダイクストラで到達可能ヘックスを計算（地形コスト＋敵ZOCで停止）。
// - 戦闘は戦力比によるCRT（戦闘結果表）を1d6で解決。損害（戦力減少）と退却。
// - 砲兵は射程内の敵を砲撃できる（砲撃では攻撃側に損害が出ない）。ザクセン砲兵は射程3、スウェーデン砲兵は射程2。
// - スウェーデン歩兵は突撃（gå-på）で攻撃+1。砲の圧倒的劣勢を歩兵の強襲で覆す構図。
// - ポーランド騎兵は第3ターンに西端から遅参する。損害を受けるたび信頼性判定（1d6で1〜2なら潰走）。
// - 開始時に指揮する軍（スウェーデン／連合軍）を選択可能。選ばなかった側はAIが指揮する。
"use strict";

const HEX_SIZE = 34;
const MARGIN = 36;
const SQRT3 = Math.sqrt(3);

const state = {
  player: "sweden", // プレイヤーが指揮する軍（もう一方はAI）
  turn: 1,
  phase: "sweden", // "sweden" | "allied" | "over"
  units: [],
  selected: null,
  reachable: new Map(), // "col,row" -> cost
  polishArrived: false,
  busy: false,
  log: []
};

// ---------- 座標ユーティリティ（odd-r オフセット座標） ----------
function key(col, row) { return col + "," + row; }
function inBounds(col, row) { return col >= 0 && col < SCENARIO.cols && row >= 0 && row < SCENARIO.rows; }
function terrainAt(col, row) { return TERRAIN[SCENARIO.map[row][col]]; }
function terrainCost(unit, col, row) {
  const ch = SCENARIO.map[row][col];
  let cost = TERRAIN[ch].cost;
  if (ch === "m" && unit.type === "cav") cost = 6; // 湿地は騎兵を大きく阻む
  return cost;
}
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
  return state.units.find(u => u.alive && u.col === col && u.row === row) || null;
}
function enemyOf(unit) { return unit.side === "sweden" ? "allied" : "sweden"; }
function sideLabel(side) { return side === "sweden" ? "スウェーデン軍" : "連合軍"; }
function typeLabel(type) { return type === "inf" ? "歩兵" : type === "cav" ? "騎兵" : "砲兵"; }
function inEnemyZoc(col, row, side) {
  const foe = enemyOf({ side });
  return state.units.some(u => u.alive && u.side === foe && distance(u.col, u.row, col, row) === 1);
}

// ---------- 初期化 ----------
function initGame() {
  state.units = SCENARIO.units.map(u => ({
    ...u, maxStr: u.str, alive: !u.enter, offmap: !!u.enter, moved: false, attacked: false
  }));
  state.turn = 1;
  state.phase = "sweden";
  state.selected = null;
  state.reachable = new Map();
  state.polishArrived = false;
  state.busy = false;
  state.log = [];
  document.getElementById("log").innerHTML = "";
  log("ゲーム開始。1702年7月8日（スウェーデン暦）、ポーランドのクリッソウ近郊。");
  log("カール12世の軍は北から進み、湿地の谷を隔てて高地に布陣するザクセン＝ポーランド連合軍に挑む。砲は連合軍約50門に対しスウェーデン軍は4門のみ。");
  log("ポーランド騎兵（ルボミルスキ）はまだ戦場に到着していない（第3ターンの連合軍フェイズに西端から参戦する）。");
  log(state.player === "sweden"
    ? "あなたはスウェーデン軍を指揮する。湿地を越え、高地の連合軍を打ち破れ。"
    : "あなたは連合軍を指揮する。高地と砲兵を活かしてスウェーデン軍の強襲を跳ね返せ。");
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
function polishStatusText() {
  const pols = state.units.filter(u => u.polish);
  if (!state.polishArrived) return "ポーランド騎兵：未参戦（第3ターン参戦）";
  const alive = pols.filter(u => u.alive).length;
  if (alive === 0) return "ポーランド騎兵：潰走";
  return `ポーランド騎兵：参戦（残 ${alive} 隊）`;
}
function updateStatus() {
  document.getElementById("turn-info").textContent = `ターン ${Math.min(state.turn, SCENARIO.maxTurns)} / ${SCENARIO.maxTurns}`;
  document.getElementById("phase-info").textContent =
    state.phase === "over" ? "終了" :
    `${sideLabel(state.phase)}フェイズ（${state.phase === state.player ? "あなた" : "AI"}）`;
  document.getElementById("wing-info").textContent = polishStatusText();
  document.getElementById("end-phase").disabled = state.busy || state.phase !== state.player;
}

// ---------- 戦力計算 ----------
function attackStrength(unit) {
  let s = unit.str;
  // スウェーデン歩兵の突撃（gå-på）：白兵突撃の威力
  if (unit.side === "sweden" && unit.type === "inf") s += 1;
  return Math.max(1, s);
}
function defenseStrength(unit) {
  return Math.max(1, unit.str + terrainAt(unit.col, unit.row).def);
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
      const occ = unitAt(nc, nr);
      if (occ && occ.side !== unit.side) continue; // 敵ユニットのヘックスには入れない
      let step = terrainCost(unit, nc, nr);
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
  if (unit.str <= 0) {
    unit.alive = false;
    log(`　${sideLabel(unit.side)}の${unit.name} は壊滅した。`);
  }
}
function retreat(unit, hexes, attacker) {
  for (let i = 0; i < hexes && unit.alive; i++) {
    const options = neighbors(unit.col, unit.row)
      .filter(([c, r]) => !unitAt(c, r))
      .sort((a, b) => distance(b[0], b[1], attacker.col, attacker.row) - distance(a[0], a[1], attacker.col, attacker.row));
    const safe = options.filter(([c, r]) => !inEnemyZoc(c, r, unit.side));
    const pick = (safe.length ? safe : options)[0];
    if (!pick) { applyLoss(unit, 1); log(`　${sideLabel(unit.side)}の${unit.name} は退却できず追加損害。`); continue; }
    unit.col = pick[0]; unit.row = pick[1];
  }
}
// ポーランド騎兵の信頼性判定：損害（1以上）を受けたか退却させられた場合に1回だけ判定する
function polishCheck(unit, suffered) {
  if (!unit.polish || !unit.alive || !suffered) return;
  const die = 1 + Math.floor(Math.random() * 6);
  if (die <= 2) {
    unit.alive = false;
    log(`　💨 ${unit.name} は信頼性判定（ダイス${die}）に失敗し、戦場から潰走した。`);
    sfx("alarm");
  } else {
    log(`　${unit.name} は信頼性判定（ダイス${die}）に持ちこたえた。`);
  }
}
function resolveCombat(attacker, defender) {
  const aStr = attackStrength(attacker);
  const dStr = defenseStrength(defender);
  const ratio = aStr / dStr;
  const die = 1 + Math.floor(Math.random() * 6);
  const [aLoss, dLoss, dRet] = CRT[crtColumn(ratio)][die - 1];
  log(`⚔ ${sideLabel(attacker.side)}・${attacker.name}（戦力${aStr}）→ ${sideLabel(defender.side)}・${defender.name}（防御${dStr}）比${ratio.toFixed(1)}:1、ダイス${die}：攻-${aLoss === 99 ? "壊滅" : aLoss} 守-${dLoss === 99 ? "壊滅" : dLoss}${dRet ? ` 守退却${dRet}` : ""}`);
  fxCombat(defender, die); // 演出層への通知（見た目のみ。結果には影響しない）
  applyLoss(defender, dLoss);
  if (defender.alive && dRet) retreat(defender, dRet, attacker);
  applyLoss(attacker, aLoss);
  polishCheck(defender, dLoss > 0 || dRet > 0);
  polishCheck(attacker, aLoss > 0);
  attacker.attacked = true;
  checkVictory();
}
// 砲撃：射程内の敵を一方的に撃つ。攻撃側の損害は発生しない（CRTの攻損失は無視する）
function resolveBombard(arty, target) {
  const aStr = arty.str;
  const dStr = defenseStrength(target);
  const ratio = aStr / dStr;
  const die = 1 + Math.floor(Math.random() * 6);
  const [, dLoss, dRet] = CRT[crtColumn(ratio)][die - 1];
  log(`💥 ${sideLabel(arty.side)}・${arty.name} が ${sideLabel(target.side)}・${target.name}（防御${dStr}）を砲撃。比${ratio.toFixed(1)}:1、ダイス${die}：守-${dLoss === 99 ? "壊滅" : dLoss}${dRet ? ` 守退却${dRet}` : ""}`);
  fxCombat(target, die);
  applyLoss(target, dLoss);
  if (target.alive && dRet) retreat(target, dRet, arty);
  polishCheck(target, dLoss > 0 || dRet > 0);
  arty.attacked = true;
  checkVictory();
}
function canBombard(arty, target) {
  if (arty.type !== "arty" || arty.attacked || !target.alive) return false;
  const d = distance(arty.col, arty.row, target.col, target.row);
  return d >= 2 && d <= arty.range;
}

// ---------- ポーランド騎兵の参戦 ----------
function arrivePolish() {
  if (state.polishArrived) return;
  state.polishArrived = true;
  const spots = SCENARIO.polishEntry.slice();
  for (const u of state.units) {
    if (!u.polish || !u.offmap) continue;
    const spot = spots.find(([c, r]) => !unitAt(c, r));
    if (spot) { u.col = spot[0]; u.row = spot[1]; }
    u.offmap = false;
    u.alive = true;
    log(`🐎 ルボミルスキのポーランド騎兵が西から戦場に到着した（${u.name}）。`);
  }
  sfx("alarm");
  updateStatus();
}

// ---------- 勝敗 ----------
function lostCount(side) {
  return state.units.filter(u => u.side === side && !u.alive && !u.offmap).length;
}
function checkVictory() {
  const karl = state.units.find(u => u.id === "karl");
  const aug = state.units.find(u => u.id === "augustus");
  if (aug && !aug.alive) {
    endGame("sweden", state.turn <= 5 ? "スウェーデン軍の大勝利" : "スウェーデン軍の勝利",
      `アウグスト2世の本陣は崩壊した（ターン${state.turn}）。ザクセン＝ポーランド連合軍は総退却に入った。`);
    return true;
  }
  if (karl && !karl.alive) {
    endGame("allied", "連合軍の勝利", "カール12世の本隊が壊滅した。スウェーデン軍のポーランド遠征はここで挫折した。");
    return true;
  }
  if (lostCount("allied") >= 9) {
    endGame("sweden", "スウェーデン軍の勝利",
      `連合軍は ${lostCount("allied")} 隊を失い、戦線が崩壊した。アウグスト2世はクラクフ方面へ退却した。`);
    return true;
  }
  if (lostCount("sweden") >= 7) {
    endGame("allied", "連合軍の勝利",
      `スウェーデン軍は ${lostCount("sweden")} 隊を失い、攻勢の限界に達した。高地は守り切られた。`);
    return true;
  }
  return false;
}
function judgeAtEnd() {
  const aLost = lostCount("allied");
  const sLost = lostCount("sweden");
  const onHeights = state.units.filter(u => u.alive && u.side === "sweden" &&
    (SCENARIO.map[u.row][u.col] === "h" || SCENARIO.map[u.row][u.col] === "V")).length;
  const diff = aLost - sLost;
  if ((diff >= 2 && onHeights >= 1) || onHeights >= 3) {
    endGame("sweden", "スウェーデン軍の小勝利",
      `8ターン終了。連合軍の損害 ${aLost} 隊（スウェーデン軍 ${sLost} 隊）。スウェーデン軍は高地に足場を築き、連合軍は夜陰に乗じて退却した。`);
  } else if (diff <= -3) {
    endGame("allied", "連合軍の小勝利",
      `8ターン終了。スウェーデン軍の損害 ${sLost} 隊（連合軍 ${aLost} 隊）。強襲は大きな損害を出して頓挫した。`);
  } else {
    endGame("allied", "連合軍の勝利",
      `8ターン終了。連合軍は高地の布陣を守り切った（損害：連合軍 ${aLost} 隊、スウェーデン軍 ${sLost} 隊）。カール12世は攻めあぐねて兵を引いた。`);
  }
}
function endGame(winner, baseTitle, text) {
  state.phase = "over";
  const title = `${winner === state.player ? "勝利" : "敗北"} ― ${baseTitle}`;
  document.getElementById("end-title").textContent = title;
  document.getElementById("end-text").textContent = text;
  document.getElementById("end-overlay").classList.remove("hidden");
  sfx(winner === state.player ? "win" : "lose");
  log(`■ ${title}：${text}`);
  updateStatus();
  draw();
}

// ---------- AI（両軍共用ドライバ） ----------
function aiTakeTurn(side, done) {
  const actors = state.units.filter(u => u.alive && u.side === side);
  let i = 0;
  const step = () => {
    if (state.phase === "over") { done(); return; }
    if (i >= actors.length) { done(); return; }
    const u = actors[i++];
    if (u.alive) {
      const pc = u.col, pr = u.row;
      aiActivate(u);
      if (u.alive && (u.col !== pc || u.row !== pr)) sfx("step"); // AIの移動には弱い足音
    }
    draw();
    if (checkVictory()) { done(); return; }
    setTimeout(step, 350);
  };
  step();
}
function bestAttackTarget(u) {
  const foeSide = enemyOf(u);
  const foes = state.units.filter(v => v.alive && v.side === foeSide &&
    distance(u.col, u.row, v.col, v.row) === 1);
  if (!foes.length) return null;
  // どちらの軍も、隣接していれば敵の本陣ユニットを最優先で狙う
  const hq = foes.find(v => v.hq);
  if (hq) return hq;
  foes.sort((a, b) => defenseStrength(a) - defenseStrength(b));
  return foes[0];
}
function nearestFoe(u) {
  const foeSide = enemyOf(u);
  const foes = state.units.filter(v => v.alive && v.side === foeSide);
  if (!foes.length) return null;
  foes.sort((a, b) => distance(u.col, u.row, a.col, a.row) - distance(u.col, u.row, b.col, b.row));
  return foes[0];
}
// 到達可能ヘックスの中から、目標への接近と地形を採点して最良の移動先を選ぶ
function aiMoveToward(u, goal, opts) {
  if (!goal) return;
  const reach = computeReachable(u);
  const scoreOf = (c, r) => {
    const ch = SCENARIO.map[r][c];
    const t = TERRAIN[ch];
    let s = distance(c, r, goal.col, goal.row) * 100 + t.cost - t.def * 3;
    if (u.type === "cav" && ch === "m") s += 60; // 騎兵は湿地を避ける
    if (opts && opts.preferHigh && ch === "h") s -= 12; // 高地を好む
    if (!(opts && opts.allowZoc) && distance(c, r, goal.col, goal.row) > 1 && inEnemyZoc(c, r, u.side)) s += 15;
    // 敵に囲まれる位置を避ける（本陣ユニットは強めに）
    const adj = state.units.filter(v => v.alive && v.side !== u.side &&
      distance(c, r, v.col, v.row) === 1).length;
    s += adj * (u.hq ? 45 : 12);
    return s;
  };
  let best = null, bestScore = Infinity;
  const curScore = scoreOf(u.col, u.row);
  for (const k of reach.keys()) {
    const [c, r] = k.split(",").map(Number);
    const s = scoreOf(c, r);
    if (s < bestScore) { bestScore = s; best = [c, r]; }
  }
  if (best && bestScore < curScore) { u.col = best[0]; u.row = best[1]; u.moved = true; }
}
function aiActivate(u) {
  if (u.type === "arty") { aiActivateArty(u); return; }
  if (u.side === "sweden") aiActivateSweden(u);
  else aiActivateAllied(u);
}
// 砲兵AI：射程内に敵がいれば最も脆い敵を砲撃。いなければ（守備指定でない場合のみ）前進する
function aiActivateArty(u) {
  const foeSide = enemyOf(u);
  const targets = state.units.filter(v => v.alive && v.side === foeSide && canBombard(u, v));
  if (targets.length) {
    targets.sort((a, b) => defenseStrength(a) - defenseStrength(b));
    resolveBombard(u, targets[0]);
    return;
  }
  if (u.guard) return; // 布陣した砲兵は動かない
  const foe = nearestFoe(u);
  if (foe && distance(u.col, u.row, foe.col, foe.row) > u.range) aiMoveToward(u, foe, {});
  const targets2 = state.units.filter(v => v.alive && v.side === foeSide && canBombard(u, v));
  if (targets2.length) {
    targets2.sort((a, b) => defenseStrength(a) - defenseStrength(b));
    resolveBombard(u, targets2[0]);
  }
}
// スウェーデン軍AI：
// - 歩兵は湿地を越えて高地のアウグスト本陣を目指し、戦力比0.75以上で果敢に攻撃する（突撃の再現）。
// - 騎兵は最寄りの敵を追い、湿地を避ける。本隊（カール12世）は敗北条件そのものなので慎重に扱う。
function aiActivateSweden(u) {
  if (u.hq) {
    const retreating = u.str * 2 <= u.maxStr;
    if (!retreating) {
      const foe = nearestFoe(u);
      if (foe && distance(u.col, u.row, foe.col, foe.row) > 1) aiMoveToward(u, foe, {});
    } else {
      aiMoveToward(u, { col: 7, row: 0 }, { allowZoc: true });
    }
    const foe = bestAttackTarget(u);
    if (foe) {
      const ratio = attackStrength(u) / defenseStrength(foe);
      const need = foe.hq ? 0.9 : 1.3; // 本隊は雑兵戦で消耗しない
      if (ratio >= need) resolveCombat(u, foe);
    }
    return;
  }
  const aug = state.units.find(v => v.id === "augustus");
  const goal = (u.type === "inf" && aug && aug.alive) ? aug : nearestFoe(u);
  const foeNow = bestAttackTarget(u);
  if (!foeNow && goal) aiMoveToward(u, goal, { preferHigh: u.type === "inf" });
  const foe = bestAttackTarget(u);
  if (foe) {
    const ratio = attackStrength(u) / defenseStrength(foe);
    const need = u.type === "inf" ? 0.75 : 0.9;
    if (ratio >= need) resolveCombat(u, foe);
  }
}
// 連合軍AI：
// - 守備ユニット（歩兵・砲兵・本陣）は高地を離れない（隣接する敵への攻撃のみ）。
// - ザクセン騎兵は湿地やその前面に出たスウェーデン軍を迎え撃つ。ポーランド騎兵は参戦後、慎重に前進する。
function aiActivateAllied(u) {
  if (u.guard) {
    const foe = bestAttackTarget(u);
    if (foe && attackStrength(u) / defenseStrength(foe) >= 0.9) resolveCombat(u, foe);
    return;
  }
  const foe0 = nearestFoe(u);
  if (foe0 && distance(u.col, u.row, foe0.col, foe0.row) > 1) {
    // 騎兵は高地の前面（湿地の南縁）までで止まり、むやみに北へ深追いしない
    aiMoveToward(u, foe0, { preferHigh: true });
  }
  const foe = bestAttackTarget(u);
  if (foe) {
    const ratio = attackStrength(u) / defenseStrength(foe);
    const need = u.polish ? 1.0 : 0.9;
    if (ratio >= need) resolveCombat(u, foe);
  }
}

// ---------- ターン進行 ----------
// 1ターンはスウェーデン軍フェイズ → 連合軍フェイズ。連合軍フェイズの終了でターンが進む。
// 第3ターンの連合軍フェイズ開始時にポーランド騎兵が参戦する。
function startPhase() {
  if (state.phase === "allied" && state.turn === 3 && !state.polishArrived) arrivePolish();
  log(`— ターン${state.turn} ${sideLabel(state.phase)}フェイズ${state.phase === state.player ? "（あなた）" : "（AI）"} —`);
  sfx("phase");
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
    state.phase = "allied";
    startPhase();
    return;
  }
  // 連合軍フェイズ終了＝ターン終了
  if (state.turn >= SCENARIO.maxTurns) { judgeAtEnd(); return; }
  state.turn++;
  for (const u of state.units) { u.moved = false; u.attacked = false; }
  state.phase = "sweden";
  startPhase();
}
function endPhase() {
  if (state.phase !== state.player || state.busy) return;
  advancePhase();
}
function kickoff() {
  // ゲーム開始直後、先手（スウェーデン軍）がAIなら自動でそのフェイズを動かす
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
    let extra = "";
    if (u.type === "arty") extra = `<br>砲撃：射程 ${u.range} ヘックス（砲撃では自軍に損害が出ない）`;
    if (u.side === "sweden" && u.type === "inf") extra += `<br>スウェーデン歩兵の突撃（gå-på）：攻撃時 +1`;
    if (u.polish) extra += `<br>ポーランド騎兵：損害を受けるたび信頼性判定（1d6で1〜2なら潰走）`;
    if (u.offmap) extra += `<br>まだ戦場に到着していない`;
    el.innerHTML = `<strong>${u.name}</strong>（${sideLabel(u.side)}・${typeLabel(u.type)}）<br>` +
      `戦力 ${u.str} / ${u.maxStr}（攻撃時 ${attackStrength(u)}・防御時 ${defenseStrength(u)}）<br>` +
      `地形：${t.name}${extra}` +
      (u.side === state.player && state.phase === state.player && !u.offmap ? `<br>移動：${u.moved ? "済" : "可"}／攻撃：${u.attacked ? "済" : "可"}` : "");
  } else if (col !== undefined) {
    const t = terrainAt(col, row);
    el.innerHTML = `地形：${t.name}（移動コスト ${t.cost}、防御ボーナス +${t.def}）`;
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
    const d = distance(sel.col, sel.row, c, r);
    if (d === 1) {
      resolveCombat(sel, clicked);
      state.selected = sel.alive ? sel : null;
      showUnitInfo(state.selected, c, r);
      updateStatus();
      draw();
      return;
    }
    if (canBombard(sel, clicked)) {
      resolveBombard(sel, clicked);
      state.selected = sel.alive ? sel : null;
      showUnitInfo(state.selected, c, r);
      updateStatus();
      draw();
      return;
    }
  }
  if (sel && !clicked && state.reachable.has(key(c, r)) && !sel.moved && !sel.attacked) {
    sel.col = c; sel.row = r; sel.moved = true;
    sfx("move");
    state.reachable = new Map();
    showUnitInfo(sel);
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
// 追随させる（移動・退却・AI の移動すべて同じ仕組みで滑って見える）。
// 戦闘演出は resolveCombat / resolveBombard から fxCombat() で通知を受けるだけにとどめる。
const renderPos = new Map(); // unit.id -> {x, y} 表示用ピクセル座標
const combatFx = [];         // {x, y, die, t0} 戦闘フラッシュ＋ダイス表示
let paperTex = null;         // 和紙テクスチャ（オフスクリーンに一度だけ生成）

// 効果音への通知（sound.js の Snd）。音響まわりの失敗がゲームに影響しないよう、
// ここで全て握りつぶす。sound.js が読み込まれていなくても安全。
function sfx(name, arg) {
  try {
    if (typeof Snd !== "undefined" && Snd && typeof Snd[name] === "function") Snd[name](arg);
  } catch (e) { /* 音響の失敗は無視する */ }
}

// 戦闘演出の登録（resolveCombat から呼ばれる。ゲーム結果には影響しない）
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

// 和紙テクスチャ（染みムラ＋紙の粒・繊維）をオフスクリーンに生成
function getPaper(w, h) {
  if (paperTex) return paperTex;
  const cv = document.createElement("canvas");
  cv.width = w; cv.height = h;
  const g = cv.getContext("2d");
  g.fillStyle = "#eadfc0";
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 26; i++) {
    const x = hash2(i, 7, 1) * w, y = hash2(3, i, 2) * h, r = 90 + hash2(i, i, 3) * 190;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, i % 2 === 0 ? "rgba(150,120,60,0.055)" : "rgba(255,252,240,0.06)");
    grad.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grad;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  for (let i = 0; i < 2400; i++) {
    const x = hash2(i, 11, 4) * w, y = hash2(13, i, 5) * h;
    g.fillStyle = i % 3 === 0 ? "rgba(120,95,45,0.05)" : "rgba(255,255,246,0.05)";
    g.fillRect(x, y, 1.4, 1.4);
  }
  g.strokeStyle = "rgba(130,105,55,0.045)";
  g.lineWidth = 1;
  for (let i = 0; i < 130; i++) {
    const x = hash2(i, 21, 6) * w, y = hash2(23, i, 7) * h, len = 6 + hash2(i, i, 8) * 16;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + len, y + (hash2(i, 5, 9) - 0.5) * 2); g.stroke();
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
  const mounds = [[-11, 4, 16], [10, 6, 13], [-1, -7, 11]];
  for (let i = 0; i < mounds.length; i++) {
    const px = x + mounds[i][0] + (hash2(c, r, 20 + i) - 0.5) * 4;
    const py = y + mounds[i][1];
    const w = mounds[i][2], h = w * 0.58;
    ctx.beginPath();
    ctx.moveTo(px - w / 2, py + h / 2);
    ctx.quadraticCurveTo(px, py - h, px + w / 2, py + h / 2);
    ctx.closePath();
    ctx.fillStyle = "rgba(133,95,45,0.55)";
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(px, py - h * 0.82);
    ctx.quadraticCurveTo(px + w * 0.18, py - h * 0.05, px + w / 2, py + h / 2);
    ctx.lineTo(px, py + h / 2);
    ctx.closePath();
    ctx.fillStyle = "rgba(96,64,28,0.35)";
    ctx.fill();
  }
}
function drawTree(ctx, x, y, s) {
  ctx.fillStyle = "#5d4028";
  ctx.fillRect(x - 1, y + 3 * s, 2, 3.4 * s);
  ctx.beginPath();
  ctx.moveTo(x, y - 6 * s);
  ctx.lineTo(x - 4.6 * s, y + 1.6 * s);
  ctx.lineTo(x + 4.6 * s, y + 1.6 * s);
  ctx.closePath();
  ctx.fillStyle = "#4c7038";
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(x, y - 3.4 * s);
  ctx.lineTo(x - 3.8 * s, y + 3.6 * s);
  ctx.lineTo(x + 3.8 * s, y + 3.6 * s);
  ctx.closePath();
  ctx.fillStyle = "#5d8146";
  ctx.fill();
}
function drawWoodsDecor(ctx, x, y, c, r) {
  const spots = [[-13, -5], [11, -10], [1, 8], [-4, -14]];
  for (let i = 0; i < spots.length; i++) {
    const px = x + spots[i][0] + (hash2(c, r, 30 + i) - 0.5) * 5;
    const py = y + spots[i][1] + (hash2(c, r, 40 + i) - 0.5) * 4;
    drawTree(ctx, px, py, 0.9 + hash2(c, r, 50 + i) * 0.35);
  }
}
function drawMarshDecor(ctx, x, y, c, r) {
  // 水面の光
  ctx.fillStyle = "rgba(70,110,130,0.28)";
  ctx.beginPath();
  ctx.ellipse(x - 4, y + 2, 14, 5.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "rgba(220,238,245,0.35)";
  ctx.beginPath();
  ctx.ellipse(x - 7, y + 1, 6, 2, 0, 0, Math.PI * 2);
  ctx.fill();
  // 葦の束
  ctx.strokeStyle = "rgba(74,96,52,0.75)";
  ctx.lineWidth = 1.3;
  for (let i = 0; i < 5; i++) {
    const px = x + (hash2(c, r, 60 + i) - 0.5) * 30;
    const py = y + (hash2(c, r, 65 + i) - 0.5) * 18 + 4;
    const lean = (hash2(c, r, 70 + i) - 0.5) * 4;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.quadraticCurveTo(px + lean, py - 6, px + lean * 1.6, py - 10 - hash2(c, r, 75 + i) * 4);
    ctx.stroke();
  }
}
function drawVillageIcon(ctx, x, y) {
  ctx.save();
  ctx.translate(x, y - 2);
  for (const [hx, hy, s] of [[-10, 2, 0.9], [8, 4, 0.75], [0, -6, 0.65]]) {
    ctx.fillStyle = "#e8dfc8";
    ctx.fillRect(hx - 6 * s, hy - 3 * s, 12 * s, 7 * s);
    ctx.strokeStyle = "rgba(60,50,35,0.55)";
    ctx.lineWidth = 0.8;
    ctx.strokeRect(hx - 6 * s, hy - 3 * s, 12 * s, 7 * s);
    ctx.fillStyle = "#8a4a30";
    ctx.beginPath();
    ctx.moveTo(hx - 8 * s, hy - 3 * s);
    ctx.lineTo(hx, hy - 9 * s);
    ctx.lineTo(hx + 8 * s, hy - 3 * s);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}
function drawPlainDecor(ctx, x, y, c, r) {
  ctx.strokeStyle = "rgba(110,95,40,0.35)";
  ctx.lineWidth = 1;
  for (let i = 0; i < 3; i++) {
    const px = x + (hash2(c, r, 70 + i) - 0.5) * 34;
    const py = y + (hash2(c, r, 80 + i) - 0.5) * 26;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px - 1.6, py - 4);
    ctx.moveTo(px + 1.8, py);
    ctx.lineTo(px + 3, py - 3.6);
    ctx.stroke();
  }
}
// 街道：隣接する街道ヘックス同士を中心線で結び、滑らかな道として描く
function drawRoads(ctx) {
  const roadSet = new Set();
  for (let r = 0; r < SCENARIO.rows; r++)
    for (let c = 0; c < SCENARIO.cols; c++)
      if (SCENARIO.map[r][c] === "r") roadSet.add(key(c, r));
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const [w, col] of [[11, "rgba(168,140,84,0.9)"], [7, "#efdfae"]]) {
    ctx.strokeStyle = col;
    ctx.lineWidth = w;
    ctx.beginPath();
    for (const k of roadSet) {
      const [c, r] = k.split(",").map(Number);
      const a = center(c, r);
      for (const [nc, nr] of neighbors(c, r)) {
        if (!roadSet.has(key(nc, nr))) continue;
        if (key(nc, nr) < k) continue; // 各区間は一度だけ描く
        const b = center(nc, nr);
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
      }
    }
    ctx.stroke();
  }
}

// ---------- 王冠（本陣ユニット用、Canvas パスで描画） ----------
function drawCrown(ctx, x, y) {
  ctx.beginPath();
  ctx.arc(x, y, 8.6, 0, Math.PI * 2);
  ctx.fillStyle = "#f6efdb";
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = "rgba(50,38,20,0.65)";
  ctx.stroke();
  ctx.fillStyle = "#c9962e";
  ctx.beginPath();
  ctx.moveTo(x - 5.2, y + 3.4);
  ctx.lineTo(x - 5.2, y - 2.6);
  ctx.lineTo(x - 2.6, y + 0.4);
  ctx.lineTo(x, y - 4.2);
  ctx.lineTo(x + 2.6, y + 0.4);
  ctx.lineTo(x + 5.2, y - 2.6);
  ctx.lineTo(x + 5.2, y + 3.4);
  ctx.closePath();
  ctx.fill();
}

// ---------- ユニットカウンター ----------
const COUNTER_W = 56, COUNTER_H = 42;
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
  roundRectPath(ctx, x - COUNTER_W / 2 + 2, y - COUNTER_H / 2 + 3, COUNTER_W, COUNTER_H, 6);
  ctx.fillStyle = "rgba(46,32,12,0.3)";
  ctx.fill();
  // 本体（縦グラデーション）：スウェーデン軍＝青、連合軍＝深紅
  const grad = ctx.createLinearGradient(x, y - COUNTER_H / 2, x, y + COUNTER_H / 2);
  if (u.side === "sweden") { grad.addColorStop(0, "#2f5aa8"); grad.addColorStop(1, "#1d3a6e"); }
  else if (u.polish) { grad.addColorStop(0, "#a03a50"); grad.addColorStop(1, "#6e2436"); }
  else { grad.addColorStop(0, "#8e2f26"); grad.addColorStop(1, "#5f1f18"); }
  roundRectPath(ctx, x - COUNTER_W / 2, y - COUNTER_H / 2, COUNTER_W, COUNTER_H, 6);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.lineWidth = u.hq ? 3 : 1.6;
  ctx.strokeStyle = u.hq ? "#f2c230" : "#f3ead2";
  ctx.stroke();
  // 選択中ハイライト（脈動する金の枠）
  if (state.selected === u) {
    const pad = 3.4 + Math.sin(now / 220) * 0.9;
    roundRectPath(ctx, x - COUNTER_W / 2 - pad, y - COUNTER_H / 2 - pad,
      COUNTER_W + pad * 2, COUNTER_H + pad * 2, 8);
    ctx.strokeStyle = "#ffdf3a";
    ctx.lineWidth = 2.6;
    ctx.stroke();
  }
  // 王冠（本陣ユニットのみ、左上）
  if (u.hq) drawCrown(ctx, x - COUNTER_W / 2 + 11, y - COUNTER_H / 2 + 11);
  // ユニット名
  ctx.fillStyle = "#fff8ea";
  ctx.font = "bold 10.5px 'Hiragino Kaku Gothic ProN', 'Yu Gothic', sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(u.short, u.hq ? x + 6 : x, y - 9);
  // 兵科・戦力・移動力
  ctx.font = "bold 10.5px sans-serif";
  ctx.textAlign = "left";
  ctx.fillStyle = "rgba(255,248,234,0.95)";
  ctx.fillText(typeLabel(u.type) + " " + u.str, x - COUNTER_W / 2 + 5, y + 9);
  ctx.textAlign = "right";
  ctx.fillStyle = "rgba(255,248,234,0.75)";
  ctx.fillText(u.type === "arty" ? "射" + u.range : "移" + u.mp, x + COUNTER_W / 2 - 5, y + 9);
  ctx.textAlign = "center";
  // ステップロス：彩度を落とし、ひび（欠け）を入れる
  if (u.str < u.maxStr) {
    const severity = 1 - u.str / u.maxStr;
    roundRectPath(ctx, x - COUNTER_W / 2, y - COUNTER_H / 2, COUNTER_W, COUNTER_H, 6);
    ctx.fillStyle = `rgba(52,48,44,${0.16 + severity * 0.3})`;
    ctx.fill();
    ctx.strokeStyle = "rgba(28,20,12,0.6)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(x - 6, y - COUNTER_H / 2 + 1);
    ctx.lineTo(x - 2, y - 6);
    ctx.lineTo(x - 5, y + 1);
    ctx.lineTo(x, y + 8);
    ctx.stroke();
    if (severity >= 0.5) {
      ctx.beginPath();
      ctx.moveTo(x + 12, y - COUNTER_H / 2 + 1);
      ctx.lineTo(x + 9, y - 4);
      ctx.lineTo(x + 13, y + 4);
      ctx.stroke();
    }
  }
  ctx.restore();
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
      ctx.arc(f.x, f.y, 8 + p * 36, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255,214,90,${0.85 * (1 - p)})`;
      ctx.lineWidth = 3.5 * (1 - p) + 0.5;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(f.x, f.y, 20 * (1 - p) + 4, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255,240,180,${0.35 * (1 - p)})`;
      ctx.fill();
    }
    // ダイス（防御側ヘックスの上にポップ表示）
    const pop = age < 130 ? 0.55 + 0.45 * (age / 130) : 1;
    const fade = age > 1050 ? Math.max(0, 1 - (age - 1050) / 350) : 1;
    const s = 30 * pop;
    const dx = f.x - s / 2, dy = f.y - HEX_SIZE - s - 4;
    ctx.save();
    ctx.globalAlpha = fade;
    roundRectPath(ctx, dx, dy, s, s, 6 * pop);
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

// ---------- 演出の更新とアニメーションループ ----------
function updateFx(dt, now) {
  // ユニット表示位置を論理位置へ補間（遠距離の瞬間移動はスナップ）
  const f = 1 - Math.exp(-dt / 85);
  for (const u of state.units) {
    if (u.offmap) continue;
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
  // 和紙背景
  ctx.drawImage(getPaper(W, H), 0, 0);
  // 地形
  for (let r = 0; r < SCENARIO.rows; r++) {
    for (let c = 0; c < SCENARIO.cols; c++) {
      const { x, y } = center(c, r);
      const t = terrainAt(c, r);
      hexPath(ctx, x, y, HEX_SIZE - 1);
      ctx.fillStyle = t.color;
      ctx.fill();
      // ヘックスごとの微妙な濃淡
      const v = hash2(c, r, 90);
      hexPath(ctx, x, y, HEX_SIZE - 1);
      ctx.fillStyle = v > 0.5
        ? `rgba(255,252,235,${(v - 0.5) * 0.10})`
        : `rgba(105,80,35,${(0.5 - v) * 0.10})`;
      ctx.fill();
      ctx.strokeStyle = "rgba(90,74,40,0.45)";
      ctx.lineWidth = 1;
      ctx.stroke();
      const ch = SCENARIO.map[r][c];
      if (ch === "h") drawHillDecor(ctx, x, y, c, r);
      else if (ch === "w") drawWoodsDecor(ctx, x, y, c, r);
      else if (ch === "m") drawMarshDecor(ctx, x, y, c, r);
      else if (ch === "V") drawVillageIcon(ctx, x, y);
      else if (ch === ".") drawPlainDecor(ctx, x, y, c, r);
    }
  }
  // 街道（滑らかな線）
  drawRoads(ctx);
  // 移動可能ヘックス
  if (state.selected && state.phase === state.player) {
    for (const k of state.reachable.keys()) {
      const [c, r] = k.split(",").map(Number);
      const { x, y } = center(c, r);
      hexPath(ctx, x, y, HEX_SIZE - 2.5);
      ctx.fillStyle = "rgba(255,244,196,0.42)";
      ctx.fill();
      ctx.strokeStyle = "rgba(150,112,36,0.9)";
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, 2.4, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(130,98,32,0.55)";
      ctx.fill();
    }
  }
  // 地名（明朝＋縁取りで可読性を上げる）
  ctx.font = "bold 12px 'Hiragino Mincho ProN', 'Yu Mincho', serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  for (const lb of SCENARIO.labels) {
    const { x, y } = center(lb.col, lb.row);
    const ty = y + HEX_SIZE - 4;
    ctx.lineWidth = 3.4;
    ctx.strokeStyle = "rgba(246,239,219,0.92)";
    ctx.strokeText(lb.text, x, ty);
    ctx.fillStyle = "rgba(52,40,18,0.92)";
    ctx.fillText(lb.text, x, ty);
  }
  // 攻撃可能な敵のハイライト（隣接する敵＋砲兵選択時は射程内の敵）
  if (state.selected && state.phase === state.player && state.selected.side === state.player && !state.selected.attacked) {
    for (const u of state.units) {
      if (!u.alive || u.side === state.player) continue;
      const d = distance(state.selected.col, state.selected.row, u.col, u.row);
      if (d !== 1 && !canBombard(state.selected, u)) continue;
      const { x, y } = center(u.col, u.row);
      ctx.beginPath();
      ctx.arc(x, y, HEX_SIZE * 0.52 + Math.sin(now / 200) * 2, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(200,40,25,0.85)";
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }
  }
  // ユニット
  for (const u of state.units) {
    if (!u.alive) continue;
    drawUnit(ctx, u, now);
  }
  // 戦闘演出
  drawCombatFx(ctx, now);
  // 地図の枠（二重罫）
  ctx.strokeStyle = "#6d5326";
  ctx.lineWidth = 3;
  ctx.strokeRect(5, 5, W - 10, H - 10);
  ctx.lineWidth = 1;
  ctx.strokeRect(10.5, 10.5, W - 21, H - 21);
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
  sfx("tap"); // オンにしたときだけ鳴る（オフにしたときは無音）
});
document.getElementById("sound-check").addEventListener("change", (ev) => {
  try { if (typeof Snd !== "undefined" && Snd) Snd.setOn(ev.target.checked); } catch (e) { /* 音響の失敗は無視する */ }
  refreshSoundUi();
});
document.getElementById("start-game").addEventListener("click", () => {
  state.player = document.querySelector('input[name="side"]:checked').value;
  // 音のオン／オフを開始オーバーレイのチェックに合わせ、この操作で AudioContext を起こす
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
