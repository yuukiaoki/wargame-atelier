// ポルタヴァ 1709 — ヘックスウォーゲーム試作エンジン
// ルール概要:
// - ターン制（スウェーデンフェイズ → ロシアフェイズ）。全10ターン（午前4時〜午後1時）。
// - 移動はダイクストラで到達可能ヘックスを計算（地形コスト＋敵ZOCで停止）。川は通行不可。
// - 白兵戦は戦力比によるCRT（戦闘結果表）を1d6で解決。損害（戦力減少）と退却。
// - 砲兵は白兵戦を行わず、2ヘックス以内を砲撃する（砲撃だけでは壊滅しない）。
// - スウェーデン歩兵はカール12世本隊の指揮範囲（5ヘックス）内で突撃（gå-på）+2。
// - 味方から2ヘックス以内に味方のいないユニットは「孤立」し防御-1（ロース隊の分離を再現）。
// - ロシア軍は陣地に待機し、第6ターン（午前9時）か、スウェーデン軍の陣地接近で「出撃」する。
// - 開始時に指揮する軍（スウェーデン／ロシア）を選択可能。選ばなかった側はAIが指揮する。
"use strict";

const HEX_SIZE = 34;
const MARGIN = 36;
const SQRT3 = Math.sqrt(3);
const COMMAND_RADIUS = 5; // カール12世本隊の指揮範囲（gå-på の適用範囲）
const SORTIE_TURN = 6;    // ロシア軍が陣地から出撃するターン（午前9時）
let AI_DELAY = 350;       // AI の1手ごとの間隔（検証用に短縮可能）

const state = {
  player: "sweden", // プレイヤーが指揮する軍（もう一方はAI）
  turn: 1,
  phase: "sweden", // "sweden" | "russia" | "over"
  units: [],
  selected: null,
  reachable: new Map(), // "col,row" -> cost
  sortie: false,        // ロシア軍が出撃したか
  initStr: { sweden: 0, russia: 0 },
  busy: false,
  log: []
};

// ---------- 座標ユーティリティ（odd-r オフセット座標） ----------
function key(col, row) { return col + "," + row; }
function inBounds(col, row) { return col >= 0 && col < SCENARIO.cols && row >= 0 && row < SCENARIO.rows; }
function terrainAt(col, row) { return TERRAIN[SCENARIO.map[row][col]]; }
function isRiver(col, row) { return SCENARIO.map[row][col] === "R"; }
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
function enemyOf(unit) { return unit.side === "sweden" ? "russia" : "sweden"; }
function sideLabel(side) { return side === "sweden" ? "スウェーデン軍" : "ロシア軍"; }
function kindLabel(kind) {
  return { inf: "歩兵", cav: "騎兵", art: "砲兵", hq: "本隊" }[kind] || kind;
}
function inEnemyZoc(col, row, side) {
  const foe = enemyOf({ side });
  return state.units.some(u => u.alive && u.side === foe && distance(u.col, u.row, col, row) === 1);
}
function hqOf(side) { return state.units.find(u => u.alive && u.side === side && u.hq) || null; }
// 孤立：2ヘックス以内に味方ユニットがいない（ロース隊のような分離部隊が陥る状態）
function isIsolated(unit) {
  return !state.units.some(v => v.alive && v !== unit && v.side === unit.side &&
    distance(unit.col, unit.row, v.col, v.row) <= 2);
}
// 指揮範囲：カール12世本隊から COMMAND_RADIUS 以内か（gå-på の条件）
function inCommand(unit) {
  const hq = hqOf("sweden");
  if (!hq) return false;
  return distance(unit.col, unit.row, hq.col, hq.row) <= COMMAND_RADIUS;
}
function hasGaPa(unit) {
  return unit.side === "sweden" && unit.kind === "inf" && inCommand(unit);
}

// ---------- 初期化 ----------
function initGame() {
  state.units = SCENARIO.units.map(u => ({
    ...u, maxStr: u.str, alive: true, moved: false, attacked: false
  }));
  state.initStr = { sweden: 0, russia: 0 };
  for (const u of state.units) state.initStr[u.side] += u.str;
  state.turn = 1;
  state.phase = "sweden";
  state.selected = null;
  state.reachable = new Map();
  state.sortie = false;
  state.busy = false;
  state.log = [];
  const logEl = document.getElementById("log");
  if (logEl) logEl.innerHTML = "";
  log("ゲーム開始。1709年6月27日（スウェーデン暦）未明、スウェーデン軍は堡塁線へ接近する。");
  log("カール12世は足の傷のため輿に担がれている。実質の指揮はレーンスケルドとレーヴェンハウプト。");
  log("ロシア軍は堡塁線と築城陣地に拠り、陣地砲群の砲撃で迎え撃つ構えである。");
  log("ロース歩兵隊は堡塁線の先で主力から分離している。メンシコフの騎兵がこれを狙う。");
  log(state.player === "sweden"
    ? "あなたはスウェーデン軍を指揮する。堡塁線を突破し、ロシア軍に大損害を与えよ。"
    : "あなたはロシア軍を指揮する。陣地で迎え撃ち、出撃の機にスウェーデン軍を撃滅せよ。");
  updateStatus();
  draw();
}

// ---------- ログ・表示 ----------
function log(msg) {
  state.log.push(msg);
  const el = document.getElementById("log");
  if (!el) return;
  const p = document.createElement("p");
  p.textContent = msg;
  el.appendChild(p);
  el.scrollTop = el.scrollHeight;
}
function hourLabel() { return `${state.turn + 3}時`; }
function updateStatus() {
  document.getElementById("turn-info").textContent =
    `ターン ${Math.min(state.turn, SCENARIO.maxTurns)} / ${SCENARIO.maxTurns}（${hourLabel()}）`;
  document.getElementById("phase-info").textContent =
    state.phase === "over" ? "終了" :
    `${sideLabel(state.phase)}フェイズ（${state.phase === state.player ? "あなた" : "AI"}）`;
  document.getElementById("alarm-info").textContent =
    state.phase === "over" ? "" : (state.sortie ? "露軍：出撃" : "露軍：陣地に待機");
  document.getElementById("end-phase").disabled = state.busy || state.phase !== state.player;
}

// ---------- 戦力計算 ----------
function attackStrength(unit) {
  let s = unit.str;
  if (hasGaPa(unit)) s += 2; // gå-på（突撃）：精鋭歩兵の突撃は破壊的だった
  return Math.max(1, s);
}
function defenseStrength(unit) {
  let s = unit.str + terrainAt(unit.col, unit.row).def;
  if (isIsolated(unit)) s -= 1; // 孤立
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

// ---------- 白兵戦 ----------
const CRT = [
  // 比率列: [0]<1:2 [1]1:2 [2]1:1 [3]2:1 [4]3:1 [5]4:1以上 / 各 [攻損失, 守損失, 守退却]
  [[3, 0, 0], [2, 0, 0], [2, 0, 0], [1, 1, 0], [1, 0, 1], [0, 1, 1]],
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
    let options = neighbors(unit.col, unit.row)
      .filter(([c, r]) => !unitAt(c, r))
      .sort((a, b) => distance(b[0], b[1], attacker.col, attacker.row) - distance(a[0], a[1], attacker.col, attacker.row));
    // 川へは退却しない（他に行き先がある限り）
    const dry = options.filter(([c, r]) => !isRiver(c, r));
    if (dry.length) options = dry;
    else { applyLoss(unit, 1); log(`　${sideLabel(unit.side)}の${unit.name} は川に追い詰められ追加損害。`); continue; }
    const safe = options.filter(([c, r]) => !inEnemyZoc(c, r, unit.side));
    const pick = (safe.length ? safe : options)[0];
    if (!pick) { applyLoss(unit, 1); log(`　${sideLabel(unit.side)}の${unit.name} は退却できず追加損害。`); continue; }
    unit.col = pick[0]; unit.row = pick[1];
  }
}
function resolveCombat(attacker, defender) {
  const aStr = attackStrength(attacker);
  const dStr = defenseStrength(defender);
  const ratio = aStr / dStr;
  const die = 1 + Math.floor(Math.random() * 6);
  const [aLoss, dLoss, dRet] = CRT[crtColumn(ratio)][die - 1];
  log(`⚔ ${sideLabel(attacker.side)}・${attacker.name}（戦力${aStr}${hasGaPa(attacker) ? "、突撃" : ""}）→ ${sideLabel(defender.side)}・${defender.name}（防御${dStr}）比${ratio.toFixed(1)}:1、ダイス${die}：攻-${aLoss === 99 ? "壊滅" : aLoss} 守-${dLoss === 99 ? "壊滅" : dLoss}${dRet ? ` 守退却${dRet}` : ""}`);
  fxCombat(defender, die); // 演出層への通知（見た目のみ。結果には影響しない）
  if (defender.side === "russia" && SCENARIO.map[defender.row][defender.col] === "E") triggerSortie("陣地が攻撃を受けた");
  if (defender.hq && defender.side === "russia") triggerSortie("本隊が攻撃を受けた");
  applyLoss(defender, dLoss);
  if (defender.alive && dRet) retreat(defender, dRet, attacker);
  applyLoss(attacker, aLoss);
  attacker.attacked = true;
  checkVictory();
}

// ---------- 砲撃 ----------
// 砲兵は白兵戦を行わず、距離2以内を砲撃する。砲撃の損害は防御側のみで、
// 砲撃だけではユニットは壊滅しない（戦力を1残して止まる）。射線の遮蔽は見ない。
const BOMB_TABLE = [
  // 戦力比（砲兵の戦力 ÷ 防御側の防御戦力）の列: [0]<0.75 [1]0.75〜1.5 [2]1.5超 / 値は防御側の損失
  [0, 0, 0, 0, 1, 1],
  [0, 0, 1, 1, 1, 2],
  [0, 1, 1, 1, 2, 2]
];
function bombColumn(ratio) {
  if (ratio < 0.75) return 0;
  if (ratio <= 1.5) return 1;
  return 2;
}
function canBombard(attacker, defender) {
  if (attacker.kind !== "art" || !defender.alive) return false;
  const d = distance(attacker.col, attacker.row, defender.col, defender.row);
  return d >= 1 && d <= 2;
}
function resolveBombard(attacker, defender) {
  const dStr = defenseStrength(defender);
  const ratio = attacker.str / dStr;
  const die = 1 + Math.floor(Math.random() * 6);
  let loss = BOMB_TABLE[bombColumn(ratio)][die - 1];
  loss = Math.min(loss, Math.max(0, defender.str - 1)); // 砲撃では壊滅しない
  log(`💥 ${sideLabel(attacker.side)}・${attacker.name} の砲撃 → ${sideLabel(defender.side)}・${defender.name}（防御${dStr}）ダイス${die}：守-${loss}`);
  fxCombat(defender, die);
  if (defender.side === "russia" && SCENARIO.map[defender.row][defender.col] === "E") triggerSortie("陣地が砲撃を受けた");
  if (loss > 0) applyLoss(defender, loss);
  attacker.attacked = true;
  checkVictory();
}

// ---------- ロシア軍の出撃 ----------
function triggerSortie(reason) {
  if (state.sortie) return;
  state.sortie = true;
  log(`⚠ ロシア軍主力が陣地から出撃した（${reason}）。`);
  sfx("alarm");
  updateStatus();
}
function checkSortie() {
  if (state.sortie) return;
  if (state.turn >= SORTIE_TURN) { triggerSortie("午前9時、ピョートルの決断"); return; }
  // スウェーデン軍が陣地に隣接するまで迫れば出撃する（通常は第6ターンの時刻で出撃）
  const campHexes = [];
  for (let r = 0; r < SCENARIO.rows; r++)
    for (let c = 0; c < SCENARIO.cols; c++)
      if (SCENARIO.map[r][c] === "E") campHexes.push([c, r]);
  const near = state.units.some(u => u.alive && u.side === "sweden" &&
    campHexes.some(([c, r]) => distance(u.col, u.row, c, r) <= 1));
  if (near) triggerSortie("スウェーデン軍が陣地に迫った");
}

// ---------- 勝敗 ----------
function sideStrength(side) {
  return state.units.filter(u => u.alive && u.side === side).reduce((s, u) => s + u.str, 0);
}
function checkVictory() {
  const karl = state.units.find(u => u.id === "karl");
  const peter = state.units.find(u => u.id === "peter");
  if (karl && !karl.alive) {
    endGame("russia", "ロシア軍の大勝利",
      "カール12世本隊が壊滅した。王は戦死するか捕らえられた。スウェーデン軍の攻勢はここに潰えた。");
    return true;
  }
  if (peter && !peter.alive) {
    endGame("sweden", "スウェーデン軍の大勝利",
      "ピョートル1世本隊が壊滅した。ツァーリを失ったロシア軍は総崩れとなり、カロリーネルの奇跡が再現された。");
    return true;
  }
  return false;
}
function judgeAtEnd() {
  const sweLeft = sideStrength("sweden");
  const rusLeft = sideStrength("russia");
  const rusLost = state.initStr.russia - rusLeft;
  const swePct = sweLeft * 100 / state.initStr.sweden;
  if (swePct <= 30) {
    endGame("russia", "ロシア軍の大勝利",
      `10ターン終了。スウェーデン軍は戦力の7割以上を失い、野戦軍として壊滅した（残存${sweLeft}）。史実どおりの大敗北である。`);
  } else if (swePct <= 45) {
    endGame("russia", "ロシア軍の勝利",
      `10ターン終了。スウェーデン軍は戦力の半分以上を失い、攻勢を維持できなくなった（残存${sweLeft}）。ポルタヴァの結末は変わらなかった。`);
  } else if (rusLost >= 25 && swePct > 50) {
    endGame("sweden", "スウェーデン軍の勝利",
      `10ターン終了。ロシア軍に大損害（戦力${rusLost}を喪失）を与え、自軍の半分以上を保って戦場を離れた。カール12世の賭けは実った。`);
  } else if (rusLost >= 12 && swePct >= 65) {
    endGame("sweden", "スウェーデン軍の小勝利",
      `10ターン終了。ロシア軍に損害（戦力${rusLost}を喪失）を与え、自軍の大半を保存した。大敗北は回避された。`);
  } else {
    endGame("russia", "ロシア軍の小勝利",
      `10ターン終了。スウェーデン軍の攻勢は跳ね返されたが、野戦軍は健在である（残存${sweLeft}、ロシア軍の喪失${rusLost}）。ピョートルは戦場を制した。`);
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
    setTimeout(step, AI_DELAY);
  };
  step();
}
function meleeTargets(u) {
  const foeSide = enemyOf(u);
  return state.units.filter(v => v.alive && v.side === foeSide &&
    distance(u.col, u.row, v.col, v.row) === 1);
}
function bestMeleeTarget(u) {
  const foes = meleeTargets(u);
  if (!foes.length) return null;
  // 本隊は割に合うときだけ最優先（陣地の奥の本隊を無理に叩かない）
  const hq = foes.find(v => v.hq);
  if (hq && attackStrength(u) / defenseStrength(hq) >= 1.0) return hq;
  foes.sort((a, b) => defenseStrength(a) - defenseStrength(b));
  return foes[0];
}
function bestBombardTarget(u) {
  const foeSide = enemyOf(u);
  const foes = state.units.filter(v => v.alive && v.side === foeSide && canBombard(u, v));
  if (!foes.length) return null;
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
function nearestFriend(u) {
  const friends = state.units.filter(v => v.alive && v !== u && v.side === u.side);
  if (!friends.length) return null;
  friends.sort((a, b) => distance(u.col, u.row, a.col, a.row) - distance(u.col, u.row, b.col, b.row));
  return friends[0];
}
// 目標ヘックスへ近づく移動。scoreOf で地形・ZOC・包囲の回避を調整する。
function moveToward(u, goal, scoreExtra) {
  if (!goal) return;
  const reach = computeReachable(u);
  const scoreOf = (c, r) => {
    const dGoal = distance(c, r, goal.col, goal.row);
    const t = terrainAt(c, r);
    let s = dGoal * 100 + t.cost - t.def * 2;
    if (dGoal > 1 && inEnemyZoc(c, r, u.side)) s += 15; // 攻撃位置以外では敵ZOCに留まらない
    const adj = state.units.filter(v => v.alive && v.side === enemyOf(u) &&
      distance(c, r, v.col, v.row) === 1).length;
    s += adj * 12;
    if (scoreExtra) s += scoreExtra(c, r);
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
function aiAttackIfGood(u, need) {
  if (u.kind === "art") {
    const t = bestBombardTarget(u);
    if (t) { resolveBombard(u, t); return true; }
    return false;
  }
  const foe = bestMeleeTarget(u);
  if (foe) {
    const ratio = attackStrength(u) / defenseStrength(foe);
    // スウェーデン軍は、堡塁・築城に拠る敵には十分な比率がなければ突撃しない（野戦で戦う）
    const fortNeed = (u.side === "sweden" && terrainAt(foe.col, foe.row).def >= 2) ? 1.2 : (need ?? 0.9);
    if (ratio >= fortNeed) { resolveCombat(u, foe); return true; }
  }
  return false;
}
// 敵から離れる移動（撤退用）。北へ下がり、敵との距離を取り、囲まれる位置を避ける。
function moveAway(u, goal) {
  const reach = computeReachable(u);
  const scoreOf = (c, r) => {
    let dMin = Infinity;
    let adj = 0;
    for (const v of state.units) {
      if (!v.alive || v.side !== enemyOf(u)) continue;
      const d = distance(c, r, v.col, v.row);
      if (d < dMin) dMin = d;
      if (d === 1) adj++;
    }
    let s = distance(c, r, goal.col, goal.row) * 40 - dMin * 25 + adj * 30;
    if (inEnemyZoc(c, r, u.side)) s += 20;
    return s;
  };
  let best = null, bestScore = Infinity;
  const curScore = scoreOf(u.col, u.row);
  for (const k of reach.keys()) {
    const [c, r] = k.split(",").map(Number);
    const s = scoreOf(c, r);
    if (s < bestScore) { bestScore = s; best = [c, r]; }
  }
  if (best && bestScore < curScore + 200 && (best[0] !== u.col || best[1] !== u.row)) {
    u.col = best[0]; u.row = best[1]; u.moved = true;
  }
}
function aiActivate(u) {
  if (u.side === "sweden") aiActivateSweden(u);
  else aiActivateRussia(u);
}

// ---------- スウェーデン軍AI ----------
// 方針: 主目標はピョートル本隊とロシア軍陣地。全軍が南下して決戦を挑む。
// ロース隊は孤立しているため、まず主力への合流を図り、東翼の騎兵がその支援に向かう。
// カール本隊は輿で遅く、味方歩兵の近くに留まって指揮範囲を保つ（壊滅すれば即敗北）。
// ロシア軍に十分な損害を与えた後（または戦力が大きく減った後）は、
// 北のプシカリフカ方面への「撤退モード」に移り、軍の保存を図る。
// 砲兵は射程に入れば砲撃し、入らなければ前進する。
function swedenWithdrawing() {
  const swePct = sideStrength("sweden") * 100 / state.initStr.sweden;
  const rusLost = state.initStr.russia - sideStrength("russia");
  return swePct <= 45 || state.turn >= 9 || (rusLost >= 20 && swePct <= 65);
}
function aiActivateSweden(u) {
  if (u.kind === "art") {
    if (aiAttackIfGood(u)) return;
    if (swedenWithdrawing()) moveAway(u, { col: 7, row: 0 });
    else moveToward(u, hqOf("russia"));
    aiAttackIfGood(u);
    return;
  }
  if (u.id === "roos") {
    // 孤立したロース隊は主力への合流を優先する。合流後も単独では南下せず、
    // 最も近い味方歩兵に付き従って主力の一部として戦う
    if (isIsolated(u)) {
      const friend = nearestFriend(u);
      if (friend) moveToward(u, friend);
    } else if (swedenWithdrawing()) {
      moveAway(u, { col: 7, row: 0 });
    } else {
      moveToward(u, nearestFriendOfKind(u, "inf") || hqOf("russia"));
    }
    aiAttackIfGood(u);
    return;
  }
  if (u.hq) {
    const retreating = u.str * 2 <= u.maxStr;
    // 本隊は最も近い味方歩兵に付き従い、指揮範囲を保つ（敵からは距離を取る）
    const anchor = retreating ? null : nearestFriendOfKind(u, "inf");
    const goal = retreating ? { col: 7, row: 0 } : (anchor || hqOf("russia"));
    moveToward(u, goal, retreating ? null : (c, r) => {
      let dMin = Infinity;
      let cluster = 0;
      for (const v of state.units) {
        if (!v.alive) continue;
        const d = distance(c, r, v.col, v.row);
        if (v.side === "russia") dMin = Math.min(dMin, d);
        else if (d <= 2) cluster++;
      }
      return (dMin < 2 ? 500 : 0) - cluster * 6; // 味方の群れの中に留まる
    });
    aiAttackIfGood(u, 1.3); // 本隊は有利なときだけ戦う
    return;
  }
  if (u.kind === "cav") {
    // 東翼の騎兵は、分離したロース隊の救援を優先する
    const roos = state.units.find(v => v.id === "roos");
    if (roos && roos.alive && isIsolated(roos) && u.col >= 9) {
      moveToward(u, roos);
      aiAttackIfGood(u);
      return;
    }
    if (swedenWithdrawing()) {
      if (!aiAttackIfGood(u)) moveAway(u, { col: 7, row: 0 });
      return;
    }
    // 騎兵は敵の騎兵・砲兵を狩り、本隊への道を開く
    const prey = nearestFoeOfKinds(u, ["cav", "art"]);
    const foeNow = bestMeleeTarget(u);
    if (!foeNow) moveToward(u, prey || hqOf("russia"));
    aiAttackIfGood(u);
    return;
  }
  // 歩兵
  if (swedenWithdrawing()) {
    if (!aiAttackIfGood(u, 1.2)) moveAway(u, { col: 7, row: 0 });
    return;
  }
  const foeNow = bestMeleeTarget(u);
  if (!(foeNow && foeNow.hq)) moveToward(u, hqOf("russia"));
  aiAttackIfGood(u);
}
function nearestFoeOfKinds(u, kinds) {
  const foes = state.units.filter(v => v.alive && v.side === enemyOf(u) && kinds.includes(v.kind));
  if (!foes.length) return null;
  foes.sort((a, b) => distance(u.col, u.row, a.col, a.row) - distance(u.col, u.row, b.col, b.row));
  return foes[0];
}
function nearestFriendOfKind(u, kind) {
  const friends = state.units.filter(v => v.alive && v !== u && v.side === u.side && v.kind === kind);
  if (!friends.length) return null;
  friends.sort((a, b) => distance(u.col, u.row, a.col, a.row) - distance(u.col, u.row, b.col, b.row));
  return friends[0];
}

// ---------- ロシア軍AI ----------
// 方針: 出撃までは陣地・堡塁に拠って迎え撃つ（歩兵・陣地砲は動かない）。
// 騎兵は最初から活動し、孤立したスウェーデン部隊（ロース隊）を優先して狙う。
// 出撃後は歩兵も陣地を出て、最も近いスウェーデン部隊との決戦に向かう。
// ピョートル本隊と守備隊（guard）は移動しない。
function aiActivateRussia(u) {
  if (u.kind === "art") {
    if (aiAttackIfGood(u)) return;
    if (!u.guard && state.sortie) {
      moveToward(u, nearestFoe(u));
      aiAttackIfGood(u);
    }
    return;
  }
  if (u.guard || u.hq) { aiAttackIfGood(u); return; }
  if (u.kind === "cav") {
    // 孤立した敵がいればそれを、なければ最も近い敵を狙う
    const isolated = state.units.filter(v => v.alive && v.side === "sweden" && isIsolated(v));
    const goal = isolated.length ? isolated[0] : nearestFoe(u);
    const foeNow = bestMeleeTarget(u);
    if (!foeNow) moveToward(u, goal);
    aiAttackIfGood(u);
    return;
  }
  // 歩兵：出撃前は陣地を離れない
  if (!state.sortie) { aiAttackIfGood(u); return; }
  const foeNow = bestMeleeTarget(u);
  if (!foeNow) moveToward(u, nearestFoe(u));
  aiAttackIfGood(u);
}

// ---------- ターン進行 ----------
// 1ターンはスウェーデンフェイズ → ロシアフェイズ。ロシアフェイズの終了でターンが進む。
function startPhase() {
  if (state.phase === "russia") checkSortie();
  log(`— ターン${state.turn}（${hourLabel()}） ${sideLabel(state.phase)}フェイズ${state.phase === state.player ? "（あなた）" : "（AI）"} —`);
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
    state.phase = "russia";
    startPhase();
    return;
  }
  // ロシアフェイズ終了＝ターン終了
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
    const notes = [];
    if (u.kind === "art") notes.push("砲兵：白兵戦は行わず、2ヘックス以内を砲撃（砲撃では壊滅しない）");
    if (hasGaPa(u)) notes.push("突撃（gå-på）：指揮範囲内のため攻撃+2");
    if (u.side === "sweden" && u.kind === "inf" && !inCommand(u)) notes.push("本隊の指揮範囲外：突撃ボーナスなし");
    if (isIsolated(u)) notes.push("孤立：防御-1");
    if (u.hq && u.side === "sweden") notes.push("王は輿に担がれている（移動力が低い）");
    el.innerHTML = `<strong>${u.name}</strong>（${sideLabel(u.side)}・${kindLabel(u.kind)}）<br>` +
      `戦力 ${u.str} / ${u.maxStr}（攻撃時 ${u.kind === "art" ? "砲撃" : attackStrength(u)}・防御時 ${defenseStrength(u)}）<br>` +
      `地形：${t.name}` +
      (notes.length ? `<br>${notes.join("／")}` : "") +
      (u.side === state.player && state.phase === state.player ? `<br>移動：${u.moved ? "済" : "可"}／攻撃：${u.attacked ? "済" : "可"}` : "");
  } else if (col !== undefined) {
    const t = terrainAt(col, row);
    el.innerHTML = isRiver(col, row)
      ? `地形：${t.name}（通行不可）`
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
    const d = distance(sel.col, sel.row, c, r);
    if (sel.kind === "art" && d >= 1 && d <= 2) {
      resolveBombard(sel, clicked);
      state.selected = sel.alive ? sel : null;
      showUnitInfo(state.selected, c, r);
      updateStatus();
      draw();
      return;
    }
    if (sel.kind !== "art" && d === 1) {
      resolveCombat(sel, clicked);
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

// 戦闘演出の登録（resolveCombat / resolveBombard から呼ばれる。ゲーム結果には影響しない）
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
function drawMarshDecor(ctx, x, y, c, r) {
  // 水たまり
  for (let i = 0; i < 2; i++) {
    const px = x + (hash2(c, r, 100 + i) - 0.5) * 30;
    const py = y + (hash2(c, r, 110 + i) - 0.5) * 20;
    ctx.beginPath();
    ctx.ellipse(px, py, 9, 3.4, 0, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(110,150,180,0.5)";
    ctx.fill();
  }
  // 葦
  ctx.strokeStyle = "rgba(70,95,50,0.6)";
  ctx.lineWidth = 1.1;
  for (let i = 0; i < 4; i++) {
    const px = x + (hash2(c, r, 120 + i) - 0.5) * 36;
    const py = y + (hash2(c, r, 130 + i) - 0.5) * 22 + 4;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.quadraticCurveTo(px + 1.5, py - 5, px + (hash2(c, r, 140 + i) - 0.5) * 4, py - 8);
    ctx.stroke();
  }
}
function drawRiverDecor(ctx, x, y, c, r) {
  ctx.strokeStyle = "rgba(240,248,255,0.45)";
  ctx.lineWidth = 1.4;
  for (let i = 0; i < 3; i++) {
    const off = (i - 1) * 9 + (hash2(c, r, 150 + i) - 0.5) * 4;
    ctx.beginPath();
    ctx.moveTo(x - 13, y + off);
    ctx.quadraticCurveTo(x, y + off + 3.5, x + 13, y + off);
    ctx.stroke();
  }
}
function drawRedoubtDecor(ctx, x, y, c, r) {
  // 土塁（台形の土盛り）＋逆茂木の杭
  ctx.beginPath();
  ctx.moveTo(x - 16, y + 8);
  ctx.lineTo(x - 9, y - 6);
  ctx.lineTo(x + 9, y - 6);
  ctx.lineTo(x + 16, y + 8);
  ctx.closePath();
  ctx.fillStyle = "rgba(122,79,40,0.85)";
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(x - 9, y - 6);
  ctx.lineTo(x + 9, y - 6);
  ctx.lineTo(x + 13, y + 2);
  ctx.lineTo(x - 13, y + 2);
  ctx.closePath();
  ctx.fillStyle = "rgba(146,102,58,0.9)";
  ctx.fill();
  ctx.strokeStyle = "#4c3420";
  ctx.lineWidth = 1.6;
  for (let i = -2; i <= 2; i++) {
    ctx.beginPath();
    ctx.moveTo(x + i * 6, y + 11);
    ctx.lineTo(x + i * 6 + (i % 2 === 0 ? -2 : 2), y + 5);
    ctx.stroke();
  }
}
function drawEntrenchDecor(ctx, x, y, c, r) {
  // 塹壕のジグザグ線＋土塁
  ctx.strokeStyle = "rgba(96,70,36,0.85)";
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(x - 17, y + 6);
  ctx.lineTo(x - 9, y - 2);
  ctx.lineTo(x - 2, y + 6);
  ctx.lineTo(x + 5, y - 2);
  ctx.lineTo(x + 12, y + 6);
  ctx.lineTo(x + 18, y - 1);
  ctx.stroke();
  ctx.strokeStyle = "rgba(120,90,48,0.55)";
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(x - 17, y + 11);
  ctx.lineTo(x - 9, y + 3);
  ctx.lineTo(x - 2, y + 11);
  ctx.lineTo(x + 5, y + 3);
  ctx.lineTo(x + 12, y + 11);
  ctx.stroke();
}
function drawTownDecor(ctx, x, y, c, r) {
  // 家々と教会の尖塔
  ctx.fillStyle = "#8a6a44";
  ctx.fillRect(x - 14, y + 1, 9, 7);
  ctx.fillRect(x + 4, y + 3, 10, 6);
  ctx.fillStyle = "#6d4c2c";
  ctx.beginPath();
  ctx.moveTo(x - 16, y + 1); ctx.lineTo(x - 9.5, y - 4); ctx.lineTo(x - 3, y + 1);
  ctx.closePath(); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(x + 2, y + 3); ctx.lineTo(x + 9, y - 2); ctx.lineTo(x + 16, y + 3);
  ctx.closePath(); ctx.fill();
  // 教会
  ctx.fillStyle = "#e8e0cc";
  ctx.fillRect(x - 3, y - 6, 7, 12);
  ctx.fillStyle = "#54707e";
  ctx.beginPath();
  ctx.moveTo(x - 5, y - 6); ctx.lineTo(x + 0.5, y - 15); ctx.lineTo(x + 6, y - 6);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = "#c9a227";
  ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.moveTo(x + 0.5, y - 18); ctx.lineTo(x + 0.5, y - 14); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x - 1.5, y - 16.4); ctx.lineTo(x + 2.5, y - 16.4); ctx.stroke();
}

// ---------- 本隊の紋章（カウンター用、Canvas パスで描画） ----------
function drawEmblem(ctx, x, y, side) {
  ctx.beginPath();
  ctx.arc(x, y, 8.6, 0, Math.PI * 2);
  ctx.fillStyle = side === "sweden" ? "#f2c230" : "#e9e2ce";
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = "rgba(50,38,20,0.65)";
  ctx.stroke();
  if (side === "sweden") {
    // スウェーデンの王冠：帯＋3つの尖り
    ctx.fillStyle = "#2c4f78";
    ctx.fillRect(x - 4.6, y + 0.6, 9.2, 2.6);
    ctx.beginPath();
    ctx.moveTo(x - 4.6, y + 0.6);
    ctx.lineTo(x - 4.6, y - 3.4);
    ctx.lineTo(x - 2.2, y - 0.8);
    ctx.lineTo(x, y - 4.2);
    ctx.lineTo(x + 2.2, y - 0.8);
    ctx.lineTo(x + 4.6, y - 3.4);
    ctx.lineTo(x + 4.6, y + 0.6);
    ctx.closePath();
    ctx.fill();
  } else {
    // ロシアの二重横棒十字（正教十字）
    ctx.strokeStyle = "#8a6d1f";
    ctx.lineWidth = 1.7;
    ctx.beginPath(); ctx.moveTo(x, y - 5); ctx.lineTo(x, y + 5.4); ctx.stroke();
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(x - 3.6, y - 2.4); ctx.lineTo(x + 3.6, y - 2.4); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x - 2.7, y + 1.2); ctx.lineTo(x + 2.7, y + 1.2); ctx.stroke();
  }
}

// ---------- ユニットカウンター ----------
const COUNTER_W = 52, COUNTER_H = 42;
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
  // 本体（縦グラデーション）
  const grad = ctx.createLinearGradient(x, y - COUNTER_H / 2, x, y + COUNTER_H / 2);
  if (u.side === "sweden") { grad.addColorStop(0, "#35618f"); grad.addColorStop(1, "#23456b"); }
  else { grad.addColorStop(0, "#43784e"); grad.addColorStop(1, "#2c5433"); }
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
  // 孤立マーカー（左下の小さな赤点）
  if (isIsolated(u)) {
    ctx.beginPath();
    ctx.arc(x - COUNTER_W / 2 + 5, y + COUNTER_H / 2 - 5, 2.6, 0, Math.PI * 2);
    ctx.fillStyle = "#e0483a";
    ctx.fill();
    ctx.lineWidth = 0.8;
    ctx.strokeStyle = "#fff3d6";
    ctx.stroke();
  }
  // 紋章（本隊のみ、左上）
  if (u.hq) drawEmblem(ctx, x - COUNTER_W / 2 + 11, y - COUNTER_H / 2 + 11, u.side);
  // 指揮官名（長い場合は縮小）
  ctx.fillStyle = "#fff8ea";
  const nameSize = u.short.length <= 4 ? 12 : (u.short.length <= 5 ? 11 : 10);
  ctx.font = `bold ${nameSize}px 'Hiragino Kaku Gothic ProN', 'Yu Gothic', sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(u.short, u.hq ? x + 5 : x, y - 8);
  // 戦力・移動力
  ctx.font = "bold 11px sans-serif";
  ctx.textAlign = "left";
  ctx.fillStyle = "rgba(255,248,234,0.95)";
  ctx.fillText(u.kind === "art" ? "砲" + u.str : "戦" + u.str, x - COUNTER_W / 2 + 6, y + 10);
  ctx.textAlign = "right";
  ctx.fillStyle = "rgba(255,248,234,0.75)";
  ctx.fillText("移" + u.mp, x + COUNTER_W / 2 - 6, y + 10);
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

// ---------- ポルタヴァの町の煙 ----------
function drawTownSmoke(ctx, now) {
  const gx = MARGIN + HEX_SIZE * SQRT3 * (13 + 0.5 * (10 & 1));
  const gy = MARGIN + HEX_SIZE * 1.5 * 10 + HEX_SIZE;
  for (let i = 0; i < 8; i++) {
    const age = ((now / 3400) + i / 8) % 1;
    const sx = gx + 16 + Math.sin(age * 5 + i * 1.7) * 3.5 + age * 10;
    const sy = gy - 16 - age * 38;
    const sr = 2.6 + age * 8;
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(105,100,95,${0.26 * (1 - age) * Math.min(1, age * 7)})`;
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
      const gx2 = (p % 3 - 1) * s * 0.26, gy2 = (Math.floor(p / 3) - 1) * s * 0.26;
      ctx.beginPath();
      ctx.arc(f.x + gx2, dy + s / 2 + gy2, s * 0.085, 0, Math.PI * 2);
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
  if (!canvas) return;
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
      if (ch === "w") drawWoodsDecor(ctx, x, y, c, r);
      else if (ch === "m") drawMarshDecor(ctx, x, y, c, r);
      else if (ch === "R") drawRiverDecor(ctx, x, y, c, r);
      else if (ch === "B") drawRedoubtDecor(ctx, x, y, c, r);
      else if (ch === "E") drawEntrenchDecor(ctx, x, y, c, r);
      else if (ch === "T") drawTownDecor(ctx, x, y, c, r);
      else if (ch === ".") drawPlainDecor(ctx, x, y, c, r);
    }
  }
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
  // 攻撃・砲撃可能な敵のハイライト（選択中ユニットから届く敵）
  if (state.selected && state.phase === state.player && state.selected.side === state.player && !state.selected.attacked) {
    const sel = state.selected;
    for (const u of state.units) {
      if (!u.alive || u.side === state.player) continue;
      const d = distance(sel.col, sel.row, u.col, u.row);
      const inRange = sel.kind === "art" ? (d >= 1 && d <= 2) : (d === 1);
      if (!inRange) continue;
      const { x, y } = center(u.col, u.row);
      ctx.beginPath();
      ctx.arc(x, y, HEX_SIZE * 0.52 + Math.sin(now / 200) * 2, 0, Math.PI * 2);
      ctx.strokeStyle = sel.kind === "art" ? "rgba(230,130,20,0.9)" : "rgba(200,40,25,0.85)";
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }
  }
  // ユニット
  for (const u of state.units) {
    if (!u.alive) continue;
    drawUnit(ctx, u, now);
  }
  // ポルタヴァの町の煙
  drawTownSmoke(ctx, now);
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

// 検証用デバッグ公開（ブラウザでは未使用。ヘッドレス検証ハーネスから状態を駆動するため）
if (typeof globalThis !== "undefined") {
  globalThis.PoltavaDebug = {
    state, SCENARIO, initGame, aiTakeTurn, advancePhase, startPhase,
    resolveCombat, resolveBombard, computeReachable, checkVictory,
    attackStrength, defenseStrength, isIsolated, inCommand, hasGaPa, canBombard,
    setAiDelay: (ms) => { AI_DELAY = ms; }
  };
}
