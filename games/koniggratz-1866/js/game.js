// ケーニヒグレーツ 1866 — 戦術級ヘックスウォーゲーム試作エンジン
// ルール概要:
// - ターン制（プロイセン軍フェイズ → オーストリア軍フェイズ）。全12ターン（1ターン≒1時間）。
// - 移動はダイクストラで到達可能ヘックスを計算（地形コスト＋敵ZOCで停止）。
// - 戦闘は戦力比によるCRT（戦闘結果表）を1d6で解決。損害（戦力減少）と退却。
// - 針発銃: プロイセン歩兵は歩兵相手の戦闘で攻防とも+1（射撃速度の優位）。
// - 砲兵は射程2の砲撃のみ（移動したターンは撃てない）。墺軍砲兵は砲撃修正+1（砲兵優位）。
// - 第2軍（皇太子）は北東から順次到着する。到着時刻は開始時の選択と行軍ダイスで変動する。
// - 墺軍はエルベ川の橋・ケーニヒグレーツ要塞のヘックスから戦場を離脱できる。
// - 損害が総戦力の65%に達した軍は崩壊し、即時決着する。
// - 開始時に指揮する軍（プロイセン／オーストリア）を選択可能。選ばなかった側はAIが指揮する。
// - AI対AI（player === "none"）は Node 上でヘッドレス検証できる（runAiGame を export）。
"use strict";

// ---------- 乱数（シード付き。ハーネス検証用に再現可能にする） ----------
let _rngState = 1;
function seedRng(seed) {
  _rngState = (seed >>> 0) || 1;
}
function rng() {
  _rngState = (_rngState + 0x6D2B79F5) >>> 0;
  let t = _rngState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
function rollDie() { return 1 + Math.floor(rng() * 6); }

const HEADLESS = typeof document === "undefined";
function el(id) { return HEADLESS ? null : document.getElementById(id); }

// ---------- 座標ユーティリティ（odd-r オフセット座標、桶狭間と同方式） ----------
const HEX_SIZE = 26;
const MARGIN = 36;
const SQRT3 = Math.sqrt(3);
function key(col, row) { return col + "," + row; }
function inBounds(col, row) { return col >= 0 && col < SCENARIO.cols && row >= 0 && row < SCENARIO.rows; }
function terrainAt(col, row) { return TERRAIN[SCENARIO.map[row][col]]; }
function isExit(col, row) { return SCENARIO.exits.some(e => e.col === col && e.row === row); }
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

// ---------- ゲーム状態 ----------
const state = {
  arrivalMode: "historical", // "historical" | "early" | "late"
  player: "prussia", // "prussia" | "austria" | "none"（AI対AI）
  turn: 1,
  phase: "prussia", // "prussia" | "austria" | "over"
  units: [],
  selected: null,
  reachable: new Map(),
  busy: false,
  log: [],
  lostSteps: { prussia: 0, austria: 0 },
  initTotal: { prussia: 0, austria: 0 },
  escaped: 0, // 離脱した墺軍ユニット数
  retreatMode: false, // 墺軍が総退却の局面に入ったか（AI の判断用）
  winner: null,
  resultTitle: null
};
function unitAt(col, row) {
  return state.units.find(u => u.alive && u.col === col && u.row === row) || null;
}
function enemyOf(unit) { return unit.side === "prussia" ? "austria" : "prussia"; }
function otherSide(side) { return side === "prussia" ? "austria" : "prussia"; }
function sideLabel(side) { return side === "prussia" ? "プロイセン軍" : "オーストリア軍"; }
function typeLabel(type) { return type === "inf" ? "歩兵" : type === "cav" ? "騎兵" : "砲兵"; }
function inEnemyZoc(col, row, side) {
  const foe = otherSide(side);
  return state.units.some(u => u.alive && u.side === foe && u.type !== "art" && distance(u.col, u.row, col, row) === 1);
}
function hourLabel(turn) { return `${6 + turn}時台`; }

// ---------- 初期化 ----------
function startGame(playerSide, arrivalMode, seed) {
  seedRng(seed || (Date.now() % 2147483647));
  state.player = playerSide;
  state.arrivalMode = arrivalMode || "historical";
  state.units = SCENARIO.units.map(u => ({
    ...u, maxStr: u.str, alive: u.arrive === 0, placed: u.arrive === 0,
    moved: false, attacked: false, escaped: false, arriveTurn: u.arrive
  }));
  state.turn = 1;
  state.phase = "prussia";
  state.selected = null;
  state.reachable = new Map();
  state.busy = false;
  state.log = [];
  state.lostSteps = { prussia: 0, austria: 0 };
  state.initTotal = {
    prussia: SCENARIO.units.filter(u => u.side === "prussia").reduce((a, u) => a + u.str, 0),
    austria: SCENARIO.units.filter(u => u.side === "austria").reduce((a, u) => a + u.str, 0)
  };
  state.escaped = 0;
  state.retreatMode = false;
  state.winner = null;
  state.resultTitle = null;
  const logBox = el("log");
  if (logBox) logBox.innerHTML = "";
  scheduleArrivals();
  log("1866年7月3日、早朝。プロイセン第1軍とエルベ軍はビストリッツ川に迫り、ベネデクの北軍はリパ・フルムの高地に陣を敷く。");
  for (const g of state.arrivalLog) {
    log(`第2軍の${g.name}は${hourLabel(g.turn)}に到着の見込み${g.shift > 0 ? "（泥濘で遅延）" : g.shift < 0 ? "（強行軍で前倒し）" : ""}。`);
  }
  log(state.player === "none" ? "（AI対AIの自動対戦）"
    : state.player === "prussia"
      ? "あなたはプロイセン軍を指揮する。第1軍とエルベ軍で墺軍を拘束し、第2軍の到着までに陣地を揺さぶれ。"
      : "あなたはオーストリア軍を指揮する。高地と砲兵でプロイセン軍を迎え撃ち、フルムを守り切れ。危うくなればエルベ川の橋と要塞から離脱できる。");
  updateStatus();
  draw();
  kickoff();
}

// 第2軍の到着ターンを決める。グループ（基本到着ターン）ごとに行軍の遅速が変わる。
function scheduleArrivals() {
  const groupNames = { 6: "先鋒（近衛・第6軍団）", 7: "第1軍団と第2軍砲兵", 8: "第5軍団" };
  const groups = new Map();
  for (const u of state.units) {
    if (u.arrive > 0) {
      if (!groups.has(u.arrive)) groups.set(u.arrive, []);
      groups.get(u.arrive).push(u);
    }
  }
  state.arrivalLog = [];
  for (const [base, units] of [...groups.entries()].sort((a, b) => a[0] - b[0])) {
    let shift = 0;
    if (state.arrivalMode === "early") shift = -1;
    else if (state.arrivalMode === "late") shift = 1;
    else { const d = rollDie(); shift = d === 1 ? 1 : d === 6 ? -1 : 0; }
    const turn = Math.max(2, base + shift);
    for (const u of units) u.arriveTurn = turn;
    state.arrivalLog.push({ base, turn, shift, name: groupNames[base] || "後続" });
  }
}
function findEntry(u) {
  for (const [c, r] of u.entry) if (!unitAt(c, r)) return [c, r];
  for (const [c, r] of u.entry) {
    for (const [nc, nr] of neighbors(c, r)) {
      if (!unitAt(nc, nr) && terrainAt(nc, nr).cost !== Infinity) return [nc, nr];
    }
  }
  return null;
}
function placeArrivals() {
  let arrived = false;
  for (const u of state.units) {
    if (u.arrive > 0 && !u.placed && u.arriveTurn === state.turn) {
      const spot = findEntry(u);
      if (spot) {
        u.col = spot[0]; u.row = spot[1];
        u.placed = true; u.alive = true;
        arrived = true;
        log(`➤ ${u.name} が戦場の北東に到着した（${hourLabel(state.turn)}）。`);
      } else {
        u.arriveTurn = state.turn + 1;
        log(`➤ ${u.name} は進路が混雑し、到着が遅れている。`);
      }
    }
  }
  if (arrived) { sfx("alarm"); updateStatus(); }
}

// ---------- ログ・表示 ----------
function log(msg) {
  state.log.push(msg);
  const box = el("log");
  if (box) {
    const p = document.createElement("p");
    p.textContent = msg;
    box.appendChild(p);
    box.scrollTop = box.scrollHeight;
  }
}
function nextArrivalTurn() {
  const rest = state.units.filter(u => u.arrive > 0 && !u.placed).map(u => u.arriveTurn);
  return rest.length ? Math.min(...rest) : null;
}
function updateStatus() {
  const ti = el("turn-info");
  if (ti) ti.textContent = `ターン ${Math.min(state.turn, SCENARIO.maxTurns)} / ${SCENARIO.maxTurns}（${hourLabel(Math.min(state.turn, SCENARIO.maxTurns))}）`;
  const pi = el("phase-info");
  if (pi) pi.textContent = state.phase === "over" ? "終了"
    : `${sideLabel(state.phase)}フェイズ（${state.phase === state.player ? "あなた" : "AI"}）`;
  const wi = el("weather-info");
  if (wi) {
    const na = nextArrivalTurn();
    wi.textContent = state.phase === "over" ? ""
      : na !== null ? `第2軍の残りは${hourLabel(na)}到着予定` : "第2軍：到着済み";
  }
  const ai = el("alarm-info");
  if (ai) ai.textContent = state.retreatMode ? `墺軍：総退却中（離脱 ${state.escaped} 個）` : "";
  const ep = el("end-phase");
  if (ep) ep.disabled = state.busy || state.phase !== state.player;
}

// ---------- 戦力計算 ----------
function attackStrength(attacker, defender) {
  let s = attacker.str;
  // 針発銃（ドライゼ銃）: プロイセン歩兵は歩兵相手に射撃速度で勝る
  if (attacker.side === "prussia" && attacker.type === "inf" && defender.type === "inf") s += 1;
  if (attacker.type === "cav") {
    const dt = terrainAt(defender.col, defender.row);
    if (defender.type === "art" && dt.def === 0) s += 2; // 開けた地形での砲兵への突撃
    else if (dt.def >= 1) s -= 1; // 森・高地・村落・要塞への騎兵攻撃は不利
  }
  return Math.max(1, s);
}
function defenseStrength(defender, attacker) {
  let s = defender.str + terrainAt(defender.col, defender.row).def;
  if (defender.type === "art") s -= 1; // 砲兵は近接戦闘に弱い（ただし歩兵の掩護がある分、壊滅はしにくい）
  // 針発銃: プロイセン歩兵が歩兵の攻撃を受ける場合も射撃速度が効く
  if (attacker && defender.side === "prussia" && defender.type === "inf" && attacker.type === "inf") s += 1;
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
    const stopped = !(c === unit.col && r === unit.row) && inEnemyZoc(c, r, unit.side);
    if (stopped) continue;
    for (const [nc, nr] of neighbors(c, r)) {
      const occ = unitAt(nc, nr);
      if (occ && occ.side !== unit.side) continue; // 敵ユニットのヘックスには入れない
      let step = terrainAt(nc, nr).cost;
      if (step === Infinity) continue;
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
function moveUnit(unit, c, r) {
  unit.col = c; unit.row = r; unit.moved = true;
  if (unit.side === "austria" && isExit(c, r)) escapeUnit(unit);
}
function escapeUnit(unit) {
  unit.alive = false;
  unit.escaped = true;
  state.escaped++;
  log(`➤ ${unit.name} はエルベ川を渡って戦場を離脱した（残存戦力${unit.str}を保持）。`);
  updateStatus();
}

// ---------- 戦闘（近接） ----------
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
  const actual = loss >= 99 ? unit.str : Math.min(loss, unit.str);
  if (actual > 0) state.lostSteps[unit.side] += actual;
  unit.str -= actual;
  if (unit.str <= 0 && unit.alive) {
    unit.alive = false;
    log(`　${sideLabel(unit.side)}の${unit.name} は壊滅した。`);
  }
}
function retreat(unit, hexes, attacker) {
  for (let i = 0; i < hexes && unit.alive; i++) {
    const options = neighbors(unit.col, unit.row)
      .filter(([c, r]) => !unitAt(c, r) && terrainAt(c, r).cost !== Infinity)
      .sort((a, b) => distance(b[0], b[1], attacker.col, attacker.row) - distance(a[0], a[1], attacker.col, attacker.row));
    const safe = options.filter(([c, r]) => !inEnemyZoc(c, r, unit.side));
    const pick = (safe.length ? safe : options)[0];
    if (!pick) { applyLoss(unit, 1); log(`　${sideLabel(unit.side)}の${unit.name} は退却できず追加損害。`); continue; }
    unit.col = pick[0]; unit.row = pick[1];
  }
}
function resolveCombat(attacker, defender) {
  const aStr = attackStrength(attacker, defender);
  const dStr = defenseStrength(defender, attacker);
  const ratio = aStr / dStr;
  const die = rollDie();
  const [aLoss, dLoss, dRet] = CRT[crtColumn(ratio)][die - 1];
  log(`⚔ ${sideLabel(attacker.side)}・${attacker.name}（戦力${aStr}）→ ${sideLabel(defender.side)}・${defender.name}（防御${dStr}）比${ratio.toFixed(1)}:1、ダイス${die}：攻-${aLoss === 99 ? "壊滅" : aLoss} 守-${dLoss === 99 ? "壊滅" : dLoss}${dRet ? ` 守退却${dRet}` : ""}`);
  fxCombat(defender, die);
  applyLoss(defender, dLoss);
  if (defender.alive && dRet) retreat(defender, dRet, attacker);
  applyLoss(attacker, aLoss);
  attacker.attacked = true;
  checkVictory();
}

// ---------- 砲撃（砲兵のみ、射程2） ----------
function bombardTargets(unit) {
  return state.units.filter(v => v.alive && v.side !== unit.side &&
    distance(unit.col, unit.row, v.col, v.row) <= 2);
}
function resolveBombard(firer, target) {
  let mod = 0;
  if (firer.side === "austria") mod += 1; // 墺軍砲兵の優位（射程・精度）
  if (firer.str >= 5) mod += 1; // 大口径・多数の砲
  if (terrainAt(target.col, target.row).def >= 1) mod -= 1; // 目標が遮蔽の内
  const die = rollDie();
  const total = die + mod;
  // 墺軍の砲は命中水準自体も高い（前装砲ながら射程・精度で勝った）
  const hitAt = firer.side === "austria" ? 5 : 6;
  const heavyAt = firer.side === "austria" ? 7 : 8;
  const loss = total >= heavyAt ? 2 : total >= hitAt ? 1 : 0;
  log(`💥 ${sideLabel(firer.side)}・${firer.name} の砲撃 → ${sideLabel(target.side)}・${target.name}：ダイス${die}（修正${mod >= 0 ? "+" : ""}${mod}）＝${total}：${loss ? `損害${loss}` : "効果なし"}`);
  fxCombat(target, die);
  if (loss) applyLoss(target, loss);
  firer.attacked = true;
  firer.moved = true; // 砲撃したターンは移動できない
  checkVictory();
}

// ---------- 勝敗 ----------
function checkVictory() {
  if (state.phase === "over") return true;
  if (state.lostSteps.austria >= Math.ceil(state.initTotal.austria * 0.65)) {
    endGame("prussia", "プロイセン軍の決定的勝利",
      `オーストリア北軍は戦力の65%を失って崩壊した（損害 ${state.lostSteps.austria} / ${state.initTotal.austria}）。ベネデクの軍は再起不能となった。`);
    return true;
  }
  if (state.lostSteps.prussia >= Math.ceil(state.initTotal.prussia * 0.65)) {
    endGame("austria", "オーストリア軍の決定的勝利",
      `プロイセン軍は戦力の65%を失って崩壊した（損害 ${state.lostSteps.prussia} / ${state.initTotal.prussia}）。モルトケの賭けは潰えた。`);
    return true;
  }
  return false;
}
function objectiveHolder(o) {
  const u = unitAt(o.col, o.row);
  return u ? u.side : null;
}
function vpScore(side) {
  let vp = 0;
  for (const o of SCENARIO.objectives) if (objectiveHolder(o) === side) vp += o.vp;
  vp += Math.floor(state.lostSteps[otherSide(side)] / 4); // 敵に与えた損害
  if (side === "austria") vp += Math.floor(state.escaped / 2); // 秩序ある離脱
  return vp;
}
function judgeAtEnd() {
  const vpP = vpScore("prussia");
  const vpA = vpScore("austria");
  const chlum = objectiveHolder(SCENARIO.objectives[0]);
  const lipa = objectiveHolder(SCENARIO.objectives[1]);
  const scoreText = `得点はプロイセン軍 ${vpP} 対オーストリア軍 ${vpA}（目標・損害・離脱の合計）。墺軍の離脱 ${state.escaped} 個、損害はプロイセン軍 ${state.lostSteps.prussia}・オーストリア軍 ${state.lostSteps.austria}。`;
  if (chlum === "prussia") {
    const m = vpP - vpA;
    endGame("prussia",
      m >= 6 ? "プロイセン軍の大勝利" : m >= 3 ? "プロイセン軍の勝利" : "プロイセン軍の小勝利",
      `日没。フルム高地はプロイセン軍の手に落ち、墺軍の陣地は崩れた。${scoreText}`);
  } else if (chlum === "austria" && lipa === "austria") {
    const m = vpA - vpP;
    endGame("austria",
      m >= 6 ? "オーストリア軍の大勝利" : m >= 3 ? "オーストリア軍の勝利" : "オーストリア軍の小勝利",
      `日没。フルムとリパの高地は墺軍が守り切った。ベネデクは面目を保ち、戦線は持ちこたえた。${scoreText}`);
  } else if (vpP > vpA) {
    endGame("prussia", "プロイセン軍の小勝利",
      `日没。フルムの帰属は決しなかったが、戦い全体ではプロイセン軍が優位に立った。${scoreText}`);
  } else if (vpA > vpP) {
    endGame("austria", "オーストリア軍の小勝利",
      `日没。フルムの帰属は決しなかったが、墺軍は陣地の大半と軍の多くを保った。${scoreText}`);
  } else {
    endGame("draw", "引き分け",
      `日没。両軍とも決め手を欠き、戦場は膠着したまま終わった。${scoreText}`);
  }
}
function endGame(winner, baseTitle, text) {
  state.phase = "over";
  state.winner = winner;
  state.resultTitle = baseTitle;
  const title = state.player === "none" ? baseTitle
    : `${winner === state.player ? "勝利" : winner === "draw" ? "引き分け" : "敗北"} ― ${baseTitle}`;
  const et = el("end-title");
  if (et) et.textContent = title;
  const ex = el("end-text");
  if (ex) ex.textContent = text;
  const eo = el("end-overlay");
  if (eo) eo.classList.remove("hidden");
  if (state.player !== "none") sfx(winner === state.player ? "win" : winner === "draw" ? "phase" : "lose");
  log(`■ ${baseTitle}：${text}`);
  updateStatus();
  draw();
}

// ---------- 墺軍の総退却（AI 判断用） ----------
function updateRetreatMode() {
  if (state.retreatMode) return;
  const chlum = unitAt(SCENARIO.objectives[0].col, SCENARIO.objectives[0].row);
  if ((chlum && chlum.side === "prussia") || state.turn >= 9 ||
      state.lostSteps.austria >= Math.ceil(state.initTotal.austria * 0.40)) {
    state.retreatMode = true;
    log("⚠ 墺軍は総退却の局面に入った。エルベ川の橋とケーニヒグレーツ要塞への離脱が始まる。");
    sfx("alarm");
    updateStatus();
  }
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
      if (u.alive && (u.col !== pc || u.row !== pr)) sfx("step");
    }
    draw();
    if (checkVictory()) { done(); return; }
    if (HEADLESS) step();
    else setTimeout(step, 300);
  };
  step();
}
function nearestFoe(u) {
  const foes = state.units.filter(v => v.alive && v.side !== u.side);
  if (!foes.length) return null;
  foes.sort((a, b) => distance(u.col, u.row, a.col, a.row) - distance(u.col, u.row, b.col, b.row));
  return foes[0];
}
function bestAttackTarget(u) {
  const foes = state.units.filter(v => v.alive && v.side !== u.side &&
    distance(u.col, u.row, v.col, v.row) === 1);
  if (!foes.length) return null;
  const onObj = v => SCENARIO.objectives.some(o => o.col === v.col && o.row === v.row) ? 0 : 1;
  foes.sort((a, b) => (onObj(a) - onObj(b)) || (defenseStrength(a, u) - defenseStrength(b, u)));
  return foes[0];
}
function bestBombardTarget(u) {
  const targets = bombardTargets(u);
  if (!targets.length) return null;
  targets.sort((a, b) => (a.str + terrainAt(a.col, a.row).def * 2) - (b.str + terrainAt(b.col, b.row).def * 2));
  return targets[0];
}
function aiActivate(u) {
  if (u.side === "austria" && isExit(u.col, u.row)) { escapeUnit(u); return; } // 退却で橋・要塞に乗ったままの部隊
  if (u.type === "art") { aiActivateArtillery(u); return; }
  if (u.side === "prussia") aiActivatePrussia(u);
  else aiActivateAustria(u);
}

// ---------- 砲兵AI ----------
// 射程内に敵がいれば砲撃。いなければ射程2の位置へ前進する（遮蔽を好み、敵には隣接しない）。
// 墺軍が総退却中なら、撃てる場合を除いて離脱を優先する。
function aiActivateArtillery(u) {
  const target = bestBombardTarget(u);
  if (target) { resolveBombard(u, target); return; }
  if (u.side === "austria" && state.retreatMode) { aiRetreatMove(u); return; }
  const foe = nearestFoe(u);
  if (!foe) return;
  const reach = computeReachable(u);
  let best = null, bestScore = Infinity;
  for (const k of reach.keys()) {
    const [c, r] = k.split(",").map(Number);
    const d = distance(c, r, foe.col, foe.row);
    let s = Math.abs(d - 2) * 100;
    s -= terrainAt(c, r).def * 6;
    if (inEnemyZoc(c, r, u.side)) s += 60;
    if (s < bestScore) { bestScore = s; best = [c, r]; }
  }
  if (best && (best[0] !== u.col || best[1] !== u.row)) moveUnit(u, best[0], best[1]);
}

// ---------- プロイセン軍AI ----------
// 方針: 第1軍はスヴィエプの森とリパへ、エルベ軍はプロブルスからロスベリッツへ抜けて
// 墺軍の退路を断ち、第2軍はフルムを奪う。針発銃の優位を信じて戦力比0.85から攻撃する。
function prussianGoal(u) {
  const held = (c, r) => { const x = unitAt(c, r); return x && x.side === "prussia"; };
  switch (u.group) {
    case "first-n":
      if (!held(9, 3)) return { col: 9, row: 3 };
      if (!held(10, 6)) return { col: 10, row: 6 };
      return { col: 12, row: 6 };
    case "first-c":
      if (!held(10, 6)) return { col: 10, row: 6 };
      if (!held(12, 6)) return { col: 12, row: 6 };
      return { col: 12, row: 8 };
    case "elbe":
      if (!held(8, 11)) return { col: 8, row: 11 };
      if (!held(12, 8)) return { col: 12, row: 8 };
      return { col: 21, row: 8 };
    case "second":
      if (!held(12, 6)) return { col: 12, row: 6 };
      if (!held(12, 8)) return { col: 12, row: 8 };
      return { col: 21, row: 8 };
    case "second-s":
      if (!held(12, 8)) return { col: 12, row: 8 };
      if (!held(12, 6)) return { col: 12, row: 6 };
      return { col: 21, row: 8 };
    default: {
      const f = nearestFoe(u);
      return f ? { col: f.col, row: f.row } : null;
    }
  }
}
function prussianScore(u, c, r, goal) {
  const dGoal = distance(c, r, goal.col, goal.row);
  const t = terrainAt(c, r);
  let s = dGoal * 100 + t.cost - t.def * 3;
  if (dGoal > 1 && inEnemyZoc(c, r, u.side)) s += 18; // 攻撃位置以外では敵ZOCに留まらない
  const adj = state.units.filter(v => v.alive && v.side === "austria" && distance(c, r, v.col, v.row) === 1).length;
  s += adj * 10; // 包囲される位置を避ける
  return s;
}
function aiActivatePrussia(u) {
  const goal = prussianGoal(u);
  if (goal) {
    const reach = computeReachable(u);
    let best = null, bestScore = Infinity;
    const curScore = prussianScore(u, u.col, u.row, goal);
    for (const k of reach.keys()) {
      const [c, r] = k.split(",").map(Number);
      const s = prussianScore(u, c, r, goal);
      if (s < bestScore) { bestScore = s; best = [c, r]; }
    }
    if (best && bestScore < curScore) moveUnit(u, best[0], best[1]);
  }
  if (!u.alive || u.attacked) return;
  const foe = bestAttackTarget(u);
  if (foe) {
    const ratio = attackStrength(u, foe) / defenseStrength(foe, u);
    const need = u.type === "cav" && foe.type === "art" ? 0.7 : 0.85;
    if (ratio >= need) resolveCombat(u, foe);
  }
}

// ---------- オーストリア軍AI ----------
// 方針: 高地・森・村落の陣地を守り、砲兵で削る。北翼は第2軍に正面を向け、
// 予備の第6軍団はフルム方面の危機に駆けつける。ザクセン軍団はプロブルスを守り、
// 押されれば東へ下がる。総退却の局面では橋・要塞へ離脱し、フルムとリパに
// 残る部隊が殿（しんがり）を務める。
function isRearguard(u) {
  return SCENARIO.objectives.slice(0, 2).some(o => o.col === u.col && o.row === u.row);
}
function aiRetreatMove(u) {
  let target = null, td = Infinity;
  for (const e of SCENARIO.exits) {
    const d = distance(u.col, u.row, e.col, e.row);
    if (d < td) { td = d; target = e; }
  }
  if (!target) return;
  const reach = computeReachable(u);
  let best = null, bestScore = Infinity;
  const curScore = td * 100;
  for (const k of reach.keys()) {
    const [c, r] = k.split(",").map(Number);
    const s = distance(c, r, target.col, target.row) * 100 + terrainAt(c, r).cost - terrainAt(c, r).def * 2;
    if (s < bestScore) { bestScore = s; best = [c, r]; }
  }
  if (best && bestScore < curScore) moveUnit(u, best[0], best[1]); // 離脱ヘックスに入れば離脱する
}
function aiMoveToward(u, goal, attackNeed) {
  const reach = computeReachable(u);
  let best = null, bestScore = Infinity;
  const scoreOf = (c, r) => {
    const t = terrainAt(c, r);
    let s = distance(c, r, goal.col, goal.row) * 100 + t.cost - t.def * 3;
    if (distance(c, r, goal.col, goal.row) > 1 && inEnemyZoc(c, r, u.side)) s += 18;
    return s;
  };
  const curScore = scoreOf(u.col, u.row);
  for (const k of reach.keys()) {
    const [c, r] = k.split(",").map(Number);
    const s = scoreOf(c, r);
    if (s < bestScore) { bestScore = s; best = [c, r]; }
  }
  if (best && bestScore < curScore) moveUnit(u, best[0], best[1]);
  if (!u.alive || u.escaped || u.attacked) return;
  const foe = bestAttackTarget(u);
  if (foe && attackStrength(u, foe) / defenseStrength(foe, u) >= attackNeed) resolveCombat(u, foe);
}
function aiActivateAustria(u) {
  if (state.retreatMode && !isRearguard(u)) {
    aiRetreatMove(u);
    if (!u.alive || u.escaped || u.attacked) return;
    const foe = bestAttackTarget(u);
    if (foe && attackStrength(u, foe) / defenseStrength(foe, u) >= 1.1) resolveCombat(u, foe);
    return;
  }
  // 隣接する敵への反撃（有利な場合のみ）
  const foe = bestAttackTarget(u);
  if (foe && attackStrength(u, foe) / defenseStrength(foe, u) >= 1.1) { resolveCombat(u, foe); return; }
  const chlum = SCENARIO.objectives[0], lipa = SCENARIO.objectives[1];
  const foeNear = (o, d) => state.units.some(v => v.alive && v.side === "prussia" && distance(v.col, v.row, o.col, o.row) <= d);
  if (u.group === "north") {
    // 北翼は陣地を守って迎え撃つ。ごく近い敵にだけ接敵し、不利な攻撃はしない
    const f = nearestFoe(u);
    if (f && distance(u.col, u.row, f.col, f.row) <= 2) aiMoveToward(u, { col: f.col, row: f.row }, 1.15);
    return;
  }
  if (u.group === "reserve") {
    if (foeNear(chlum, 3) && distance(u.col, u.row, chlum.col, chlum.row) > 1) { aiMoveToward(u, chlum, 1.0); return; }
    if (foeNear(lipa, 3) && distance(u.col, u.row, lipa.col, lipa.row) > 1) { aiMoveToward(u, lipa, 1.0); return; }
    return;
  }
  if (u.group === "saxon") {
    const problus = { col: 8, row: 11 };
    const holder = unitAt(problus.col, problus.row);
    if ((holder && holder.side === "prussia") || u.str <= 2) {
      aiMoveToward(u, { col: 14, row: 11 }, 1.1); // 東へ下がって戦線を保つ
    }
    return;
  }
  // 中央: 担当する目標が敵に奪われていれば奪回に向かう。それ以外は陣地を守る
  for (const o of SCENARIO.objectives) {
    const holder = unitAt(o.col, o.row);
    if (holder && holder.side === "prussia" && distance(u.col, u.row, o.col, o.row) <= 4) {
      aiMoveToward(u, o, 1.0);
      return;
    }
  }
}

// ---------- ターン進行 ----------
// 1ターンはプロイセン軍フェイズ → オーストリア軍フェイズ。墺軍フェイズの終了でターンが進む。
function startPhase() {
  if (state.phase === "prussia") placeArrivals();
  if (state.phase === "austria") updateRetreatMode();
  log(`— ターン${state.turn}（${hourLabel(state.turn)}） ${sideLabel(state.phase)}フェイズ${state.phase === state.player ? "（あなた）" : "（AI）"} —`);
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
  if (state.phase === "prussia") {
    state.phase = "austria";
    startPhase();
    return;
  }
  // 墺軍フェイズ終了＝ターン終了
  if (state.turn >= SCENARIO.maxTurns) { judgeAtEnd(); return; }
  state.turn++;
  for (const u of state.units) { u.moved = false; u.attacked = false; }
  state.phase = "prussia";
  startPhase();
}
function endPhase() {
  if (state.phase !== state.player || state.busy) return;
  advancePhase();
}
function kickoff() {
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
  const elm = el("unit-detail");
  if (!elm) return;
  if (u) {
    const t = terrainAt(u.col, u.row);
    let html = `<strong>${u.name}</strong>（${sideLabel(u.side)}・${typeLabel(u.type)}）<br>` +
      `戦力 ${u.str} / ${u.maxStr}　移動力 ${u.mp}　地形：${t.name}（防御 +${t.def}）`;
    if (u.type === "art") html += `<br>砲兵：移動せず、射程2以内の敵をタップすると砲撃できます（移動したターンは砲撃不可）。`;
    if (u.side === "prussia" && u.type === "inf") html += `<br>針発銃：歩兵相手の戦闘では攻防とも戦力+1。`;
    if (u.side === "austria") html += `<br>橋（エルベ川）・ケーニヒグレーツ要塞のヘックスへ移動すると、戦場を離脱して戦力を保全できます。`;
    if (u.side === state.player && state.phase === state.player) {
      html += `<br>移動：${u.moved ? "済" : "可"}／${u.type === "art" ? "砲撃" : "攻撃"}：${u.attacked ? "済" : "可"}`;
    }
    elm.innerHTML = html;
  } else if (col !== undefined) {
    const t = terrainAt(col, row);
    const obj = SCENARIO.objectives.find(o => o.col === col && o.row === row);
    elm.innerHTML = `地形：${t.name}（移動コスト ${t.cost === Infinity ? "進入不可" : t.cost}、防御ボーナス +${t.def}）` +
      (obj ? `<br>目標ヘックス：${obj.name}（終了時 ${obj.vp} 点）` : "") +
      (isExit(col, row) ? `<br>墺軍の離脱ヘックス：墺軍ユニットがここへ移動すると戦場を離脱します。` : "");
  }
}
function onTap(ev) {
  if (state.phase !== state.player || state.busy) return;
  const hex = hexFromEvent(ev);
  if (!hex) return;
  const [c, r] = hex;
  const clicked = unitAt(c, r);
  const sel = state.selected;
  // 砲撃（選択中の砲兵から射程2以内の敵）
  if (sel && sel.type === "art" && clicked && clicked.side !== state.player &&
      !sel.moved && !sel.attacked && distance(sel.col, sel.row, c, r) <= 2) {
    resolveBombard(sel, clicked);
    state.selected = sel.alive ? sel : null;
    showUnitInfo(state.selected, c, r);
    updateStatus();
    draw();
    return;
  }
  // 近接攻撃
  if (sel && sel.type !== "art" && clicked && clicked.side !== state.player && !sel.attacked &&
      distance(sel.col, sel.row, c, r) === 1) {
    resolveCombat(sel, clicked);
    state.selected = sel.alive ? sel : null;
    showUnitInfo(state.selected, c, r);
    updateStatus();
    draw();
    return;
  }
  // 移動（墺軍が離脱ヘックスに入れば離脱）
  if (sel && !clicked && state.reachable.has(key(c, r)) && !sel.moved && !sel.attacked) {
    moveUnit(sel, c, r);
    sfx("move");
    state.reachable = new Map();
    if (!sel.alive) state.selected = null; // 離脱した
    showUnitInfo(state.selected, c, r);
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
    if (!clicked) { state.selected = null; state.reachable = new Map(); }
    showUnitInfo(clicked, c, r);
  }
  draw();
}

// ---------- 描画・演出（プレゼンテーション層） ----------
// この節は見た目専用であり、ゲームの状態（state、ユニットの col/row/str 等）は
// 一切変更しない。ユニットの表示位置は renderPos で補間し、論理位置へ滑らかに追随させる。
const renderPos = new Map(); // unit.id -> {x, y} 表示用ピクセル座標
const combatFx = [];         // {x, y, die, t0} 戦闘フラッシュ＋ダイス表示
let paperTex = null;         // 和紙テクスチャ（オフスクリーンに一度だけ生成）

function sfx(name, arg) {
  try {
    if (typeof Snd !== "undefined" && Snd && typeof Snd[name] === "function") Snd[name](arg);
  } catch (e) { /* 音響の失敗は無視する */ }
}
function fxCombat(defender, die) {
  const { x, y } = center(defender.col, defender.row);
  combatFx.push({ x, y, die, t0: typeof performance !== "undefined" ? performance.now() : 0 });
  sfx("combat");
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
    const px = x + mounds[i][0] + (hash2(c, r, 20 + i) - 0.5) * 4;
    const py = y + mounds[i][1];
    const w = mounds[i][2], h = w * 0.58;
    ctx.beginPath();
    ctx.moveTo(px - w / 2, py + h / 2);
    ctx.quadraticCurveTo(px, py - h, px + w / 2, py + h / 2);
    ctx.closePath();
    ctx.fillStyle = "rgba(133,95,45,0.55)";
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
  const spots = [[-10, -4], [9, -8], [0, 7], [-3, -11]];
  for (let i = 0; i < spots.length; i++) {
    const px = x + spots[i][0] + (hash2(c, r, 30 + i) - 0.5) * 4;
    const py = y + spots[i][1] + (hash2(c, r, 40 + i) - 0.5) * 3;
    drawTree(ctx, px, py, 0.75 + hash2(c, r, 50 + i) * 0.3);
  }
}
function drawPlainDecor(ctx, x, y, c, r) {
  ctx.strokeStyle = "rgba(110,95,40,0.35)";
  ctx.lineWidth = 1;
  for (let i = 0; i < 3; i++) {
    const px = x + (hash2(c, r, 70 + i) - 0.5) * 28;
    const py = y + (hash2(c, r, 80 + i) - 0.5) * 20;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px - 1.4, py - 3.4);
    ctx.moveTo(px + 1.6, py);
    ctx.lineTo(px + 2.6, py - 3);
    ctx.stroke();
  }
}
function drawWaterDecor(ctx, x, y, c, r, dark) {
  ctx.strokeStyle = dark ? "rgba(230,242,250,0.5)" : "rgba(70,110,140,0.45)";
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 2; i++) {
    const off = (i - 0.5) * 8 + (hash2(c, r, 60 + i) - 0.5) * 3;
    ctx.beginPath();
    ctx.moveTo(x - 10, y + off);
    ctx.quadraticCurveTo(x - 3, y + off - 3, x + 2, y + off);
    ctx.quadraticCurveTo(x + 6, y + off + 3, x + 11, y + off);
    ctx.stroke();
  }
}
function drawVillageDecor(ctx, x, y, c, r) {
  const houses = [[-9, 2, 8, 6], [4, -3, 9, 7], [6, 6, 7, 5]];
  for (let i = 0; i < houses.length; i++) {
    const hx = x + houses[i][0] + (hash2(c, r, 15 + i) - 0.5) * 3;
    const hy = y + houses[i][1];
    const w = houses[i][2], h = houses[i][3];
    ctx.fillStyle = "#efe6cc";
    ctx.fillRect(hx - w / 2, hy - h / 2, w, h);
    ctx.strokeStyle = "rgba(80,62,30,0.55)";
    ctx.lineWidth = 0.7;
    ctx.strokeRect(hx - w / 2, hy - h / 2, w, h);
    ctx.beginPath();
    ctx.moveTo(hx - w / 2 - 1, hy - h / 2);
    ctx.lineTo(hx, hy - h / 2 - 3.4);
    ctx.lineTo(hx + w / 2 + 1, hy - h / 2);
    ctx.closePath();
    ctx.fillStyle = "#8a4a34";
    ctx.fill();
  }
}
function drawBridgeDecor(ctx, x, y) {
  ctx.strokeStyle = "rgba(70,50,20,0.75)";
  ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.moveTo(x - 13, y - 5); ctx.lineTo(x + 13, y - 5); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x - 13, y + 5); ctx.lineTo(x + 13, y + 5); ctx.stroke();
  ctx.lineWidth = 1;
  ctx.strokeStyle = "rgba(70,50,20,0.5)";
  for (let i = -2; i <= 2; i++) {
    ctx.beginPath(); ctx.moveTo(x + i * 5, y - 6); ctx.lineTo(x + i * 5, y + 6); ctx.stroke();
  }
}
function drawFortressDecor(ctx, x, y) {
  ctx.save();
  ctx.translate(x, y - 6);
  ctx.fillStyle = "#7d7466";
  ctx.beginPath();
  ctx.moveTo(-11, 8); ctx.lineTo(-8, 0); ctx.lineTo(8, 0); ctx.lineTo(11, 8);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#f2ecdc";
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
// 街道と川：隣接する同種ヘックス同士を中心線で結んで滑らかに描く
function drawLines(ctx, ch, w1, col1, w2, col2) {
  const set = new Set();
  for (let r = 0; r < SCENARIO.rows; r++)
    for (let c = 0; c < SCENARIO.cols; c++)
      if (SCENARIO.map[r][c] === ch) set.add(key(c, r));
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const [w, col] of [[w1, col1], [w2, col2]]) {
    ctx.strokeStyle = col;
    ctx.lineWidth = w;
    ctx.beginPath();
    for (const k of set) {
      const [c, r] = k.split(",").map(Number);
      const a = center(c, r);
      for (const [nc, nr] of neighbors(c, r)) {
        if (!set.has(key(nc, nr))) continue;
        if (key(nc, nr) < k) continue;
        const b = center(nc, nr);
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
      }
    }
    ctx.stroke();
  }
}

// ---------- ユニットカウンター ----------
const COUNTER_W = 46, COUNTER_H = 36;
const TYPE_BADGE = { inf: "歩", cav: "騎", art: "砲" };
function drawUnit(ctx, u, now) {
  let rp = renderPos.get(u.id);
  if (!rp) {
    const ctr = center(u.col, u.row);
    rp = { x: ctr.x, y: ctr.y };
    renderPos.set(u.id, rp);
  }
  const x = rp.x, y = rp.y;
  const done = state.phase === state.player && u.side === state.player && u.attacked;
  const dark = u.side === "austria"; // 墺軍は白い軍服＝明るいカウンターに濃色文字
  ctx.save();
  ctx.globalAlpha = done ? 0.55 : 1;
  roundRectPath(ctx, x - COUNTER_W / 2 + 2, y - COUNTER_H / 2 + 3, COUNTER_W, COUNTER_H, 5);
  ctx.fillStyle = "rgba(46,32,12,0.3)";
  ctx.fill();
  const grad = ctx.createLinearGradient(x, y - COUNTER_H / 2, x, y + COUNTER_H / 2);
  if (u.side === "prussia") { grad.addColorStop(0, "#33507e"); grad.addColorStop(1, "#22344f"); }
  else { grad.addColorStop(0, "#f0e9d6"); grad.addColorStop(1, "#d5c8a6"); }
  roundRectPath(ctx, x - COUNTER_W / 2, y - COUNTER_H / 2, COUNTER_W, COUNTER_H, 5);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.lineWidth = u.elite ? 2.6 : 1.4;
  ctx.strokeStyle = u.elite ? "#f2c230" : dark ? "#8a7648" : "#f3ead2";
  ctx.stroke();
  if (state.selected === u) {
    const pad = 3 + Math.sin(now / 220) * 0.8;
    roundRectPath(ctx, x - COUNTER_W / 2 - pad, y - COUNTER_H / 2 - pad,
      COUNTER_W + pad * 2, COUNTER_H + pad * 2, 7);
    ctx.strokeStyle = "#ffdf3a";
    ctx.lineWidth = 2.4;
    ctx.stroke();
  }
  // 兵種バッジ（左上の丸）
  ctx.beginPath();
  ctx.arc(x - COUNTER_W / 2 + 9, y - COUNTER_H / 2 + 9, 7, 0, Math.PI * 2);
  ctx.fillStyle = u.type === "art" ? "#8a4a34" : u.type === "cav" ? "#4a6b8a" : "#5d7050";
  ctx.fill();
  ctx.fillStyle = "#fff8ea";
  ctx.font = "bold 10px 'Hiragino Kaku Gothic ProN', 'Yu Gothic', sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(TYPE_BADGE[u.type], x - COUNTER_W / 2 + 9, y - COUNTER_H / 2 + 9.5);
  // ユニット名
  ctx.fillStyle = dark ? "#3a2c14" : "#fff8ea";
  ctx.font = "bold 10.5px 'Hiragino Kaku Gothic ProN', 'Yu Gothic', sans-serif";
  ctx.fillText(u.short, x + 5, y - 7);
  // 戦力・移動力
  ctx.font = "bold 10px sans-serif";
  ctx.textAlign = "left";
  ctx.fillStyle = dark ? "rgba(58,44,20,0.95)" : "rgba(255,248,234,0.95)";
  ctx.fillText("戦" + u.str, x - COUNTER_W / 2 + 5, y + 9);
  ctx.textAlign = "right";
  ctx.fillStyle = dark ? "rgba(58,44,20,0.7)" : "rgba(255,248,234,0.75)";
  ctx.fillText("移" + u.mp, x + COUNTER_W / 2 - 5, y + 9);
  ctx.textAlign = "center";
  // ステップロス：彩度を落とし、ひび（欠け）を入れる
  if (u.str < u.maxStr) {
    const severity = 1 - u.str / u.maxStr;
    roundRectPath(ctx, x - COUNTER_W / 2, y - COUNTER_H / 2, COUNTER_W, COUNTER_H, 5);
    ctx.fillStyle = `rgba(52,48,44,${0.16 + severity * 0.3})`;
    ctx.fill();
    ctx.strokeStyle = "rgba(28,20,12,0.6)";
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(x - 4, y - COUNTER_H / 2 + 1);
    ctx.lineTo(x - 1, y - 5);
    ctx.lineTo(x - 4, y + 1);
    ctx.lineTo(x, y + 7);
    ctx.stroke();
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
      ctx.arc(f.x, f.y, 6 + p * 26, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255,214,90,${0.85 * (1 - p)})`;
      ctx.lineWidth = 3 * (1 - p) + 0.5;
      ctx.stroke();
    }
    const pop = age < 130 ? 0.55 + 0.45 * (age / 130) : 1;
    const fade = age > 1050 ? Math.max(0, 1 - (age - 1050) / 350) : 1;
    const s = 24 * pop;
    const dx = f.x - s / 2, dy = f.y - HEX_SIZE - s - 2;
    ctx.save();
    ctx.globalAlpha = fade;
    roundRectPath(ctx, dx, dy, s, s, 5 * pop);
    ctx.fillStyle = "#fffdf4";
    ctx.fill();
    ctx.lineWidth = 1.8;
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
  const f = 1 - Math.exp(-dt / 85);
  for (const u of state.units) {
    if (!u.placed) continue;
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
  if (HEADLESS) return;
  if (now === undefined) now = performance.now();
  const canvas = el("map");
  if (!canvas) return;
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
        ? `rgba(255,252,235,${(v - 0.5) * 0.10})`
        : `rgba(105,80,35,${(0.5 - v) * 0.10})`;
      ctx.fill();
      ctx.strokeStyle = "rgba(90,74,40,0.45)";
      ctx.lineWidth = 1;
      ctx.stroke();
      const ch = SCENARIO.map[r][c];
      if (ch === "h") drawHillDecor(ctx, x, y, c, r);
      else if (ch === "w") drawWoodsDecor(ctx, x, y, c, r);
      else if (ch === "f") drawVillageDecor(ctx, x, y, c, r);
      else if (ch === "F") drawFortressDecor(ctx, x, y);
      else if (ch === "B") drawBridgeDecor(ctx, x, y);
      else if (ch === "E") drawWaterDecor(ctx, x, y, c, r, true);
      else if (ch === "s") drawWaterDecor(ctx, x, y, c, r, false);
      else if (ch === ".") drawPlainDecor(ctx, x, y, c, r);
    }
  }
  drawLines(ctx, "s", 9, "rgba(110,150,180,0.85)", 5, "#a8c8dd"); // 川
  drawLines(ctx, "r", 8, "rgba(168,140,84,0.9)", 4.5, "#efdfae"); // 街道
  // 目標ヘックスの星印
  for (const o of SCENARIO.objectives) {
    const { x, y } = center(o.col, o.row);
    ctx.font = "bold 13px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineWidth = 3;
    ctx.strokeStyle = "rgba(246,239,219,0.9)";
    ctx.strokeText("★", x, y - HEX_SIZE + 7);
    ctx.fillStyle = "#c99612";
    ctx.fillText("★", x, y - HEX_SIZE + 7);
  }
  // 移動可能ヘックス
  if (state.selected && state.phase === state.player) {
    for (const k of state.reachable.keys()) {
      const [c, r] = k.split(",").map(Number);
      const { x, y } = center(c, r);
      hexPath(ctx, x, y, HEX_SIZE - 2);
      ctx.fillStyle = isExit(c, r) ? "rgba(160,220,255,0.45)" : "rgba(255,244,196,0.42)";
      ctx.fill();
      ctx.strokeStyle = isExit(c, r) ? "rgba(40,110,160,0.9)" : "rgba(150,112,36,0.9)";
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, 2.2, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(130,98,32,0.55)";
      ctx.fill();
    }
  }
  // 地名
  ctx.font = "bold 11px 'Hiragino Mincho ProN', 'Yu Mincho', serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  for (const lb of SCENARIO.labels) {
    const { x, y } = center(lb.col, lb.row);
    const ty = y + HEX_SIZE - 3;
    ctx.lineWidth = 3.2;
    ctx.strokeStyle = "rgba(246,239,219,0.92)";
    ctx.strokeText(lb.text, x, ty);
    ctx.fillStyle = "rgba(52,40,18,0.92)";
    ctx.fillText(lb.text, x, ty);
  }
  // 攻撃・砲撃可能な敵のハイライト
  const sel = state.selected;
  if (sel && state.phase === state.player && sel.side === state.player && !sel.attacked) {
    for (const u of state.units) {
      if (!u.alive || u.side === state.player) continue;
      const d = distance(sel.col, sel.row, u.col, u.row);
      const inRange = sel.type === "art" ? (!sel.moved && d <= 2) : d === 1;
      if (!inRange) continue;
      const { x, y } = center(u.col, u.row);
      ctx.beginPath();
      ctx.arc(x, y, HEX_SIZE * 0.55 + Math.sin(now / 200) * 1.6, 0, Math.PI * 2);
      ctx.strokeStyle = sel.type === "art" ? "rgba(230,120,20,0.9)" : "rgba(200,40,25,0.85)";
      ctx.lineWidth = 2.2;
      ctx.stroke();
    }
  }
  // ユニット
  for (const u of state.units) {
    if (!u.alive) continue;
    drawUnit(ctx, u, now);
  }
  drawCombatFx(ctx, now);
  // 地図の枠（二重罫）
  ctx.strokeStyle = "#6d5326";
  ctx.lineWidth = 3;
  ctx.strokeRect(5, 5, W - 10, H - 10);
  ctx.lineWidth = 1;
  ctx.strokeRect(10.5, 10.5, W - 21, H - 21);
}

// ---------- 起動 ----------
function refreshSoundUi() {
  let on = true;
  try { if (typeof Snd !== "undefined" && Snd) on = Snd.isOn(); } catch (e) { /* 既定はオン表示 */ }
  const btn = el("sound-toggle");
  if (btn) btn.textContent = on ? "🔊 音オン" : "🔇 音オフ";
  const chk = el("sound-check");
  if (chk) chk.checked = on;
}
if (!HEADLESS && typeof window !== "undefined") {
  el("map").addEventListener("click", onTap);
  el("end-phase").addEventListener("click", endPhase);
  el("restart").addEventListener("click", () => {
    sfx("tap");
    renderPos.clear();
    startGame(state.player === "none" ? "prussia" : state.player, state.arrivalMode);
    showUnitInfo(null);
  });
  el("again").addEventListener("click", () => {
    sfx("tap");
    el("end-overlay").classList.add("hidden");
    renderPos.clear();
    startGame(state.player === "none" ? "prussia" : state.player, state.arrivalMode);
    showUnitInfo(null);
  });
  el("sound-toggle").addEventListener("click", () => {
    try {
      if (typeof Snd !== "undefined" && Snd) { Snd.unlock(); Snd.toggle(); }
    } catch (e) { /* 音響の失敗は無視する */ }
    refreshSoundUi();
    sfx("tap");
  });
  el("sound-check").addEventListener("change", (ev) => {
    try { if (typeof Snd !== "undefined" && Snd) Snd.setOn(ev.target.checked); } catch (e) { /* 音響の失敗は無視する */ }
    refreshSoundUi();
  });
  el("start-game").addEventListener("click", () => {
    const side = document.querySelector('input[name="side"]:checked').value;
    const arrival = document.querySelector('input[name="arrival"]:checked').value;
    try {
      if (typeof Snd !== "undefined" && Snd) {
        const chk = el("sound-check");
        if (chk) Snd.setOn(chk.checked);
        Snd.unlock();
      }
    } catch (e) { /* 音響の失敗は無視する */ }
    sfx("tap");
    refreshSoundUi();
    el("start-overlay").style.display = "none";
    renderPos.clear();
    startGame(side, arrival);
    showUnitInfo(null);
  });
  refreshSoundUi();
  // 開始画面の裏で初期配置だけ見せておく
  seedRng(42);
  state.units = SCENARIO.units.map(u => ({
    ...u, maxStr: u.str, alive: u.arrive === 0, placed: u.arrive === 0,
    moved: false, attacked: false, escaped: false, arriveTurn: u.arrive
  }));
  draw();
  requestAnimationFrame(animate);
}

// ---------- ハーネス用エクスポート（Node検証） ----------
function runAiGame(seed, arrivalMode) {
  startGame("none", arrivalMode || "historical", seed);
  return {
    winner: state.winner,
    title: state.resultTitle,
    turns: state.turn,
    vpPrussia: vpScore("prussia"),
    vpAustria: vpScore("austria"),
    lostSteps: { ...state.lostSteps },
    escaped: state.escaped,
    logLines: state.log.length
  };
}
if (typeof module !== "undefined" && module.exports) {
  module.exports = { startGame, runAiGame, state, SCENARIO, CRT, vpScore };
}
