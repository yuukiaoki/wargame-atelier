// フラウシュタット 1706 — ヘックスウォーゲームエンジン
// ルール概要:
// - ターン制（スウェーデン軍フェイズ → 連合軍フェイズ）。全8ターン。
// - 移動はダイクストラで到達可能ヘックスを計算（地形コスト＋敵ZOCで停止）。
//   騎兵は障害物（逆茂木）ヘックスに入れない。
// - 戦闘は戦力比によるCRT（戦闘結果表）を1d6で解決。損害（戦力減少）と退却。
// - 連合軍の陣地歩兵は前面の障害物で掩護され防御+1。ロシア歩兵は退却せず
//   損害で耐え（頑強）、密集で防御+1。ザクセン騎兵は損害が拡大する（脆弱）。
//   スウェーデン歩兵は突撃で攻撃+1。連合軍砲兵は射程2で射撃できる。
// - 背後（連合軍にとっての東、スウェーデン軍にとっての西）からの攻撃は防御-1。
// - スウェーデン軍が東端の退路ヘックスを押さえると「退路遮断」となり、
//   連合軍は退却できなくなる（二重包囲の完成）。
// - 開始時に指揮する軍（スウェーデン／連合軍）を選択可能。選ばなかった側はAIが指揮する。
"use strict";

const HEX_SIZE = 34;
const MARGIN = 36;
const SQRT3 = Math.sqrt(3);

const state = {
  player: "swe", // プレイヤーが指揮する軍（もう一方はAI）
  turn: 1,
  phase: "swe", // "swe" | "all" | "over"
  units: [],
  selected: null,
  reachable: new Map(), // "col,row" -> cost
  cutOff: false, // 連合軍の退路が遮断されたか
  busy: false,
  log: []
};

// ---------- 座標ユーティリティ（odd-r オフセット座標） ----------
function key(col, row) { return col + "," + row; }
function inBounds(col, row) { return col >= 0 && col < SCENARIO.cols && row >= 0 && row < SCENARIO.rows; }
function terrainAt(col, row) { return TERRAIN[SCENARIO.map[row][col]]; }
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
function enemyOf(unit) { return unit.side === "swe" ? "all" : "swe"; }
function sideLabel(side) { return side === "swe" ? "スウェーデン軍" : "連合軍"; }
function inEnemyZoc(col, row, side) {
  const foe = enemyOf({ side });
  return state.units.some(u => u.alive && u.side === foe && distance(u.col, u.row, col, row) === 1);
}
function isRetreatHex(col, row) {
  return SCENARIO.retreatHexes.some(([c, r]) => c === col && r === row);
}

// ---------- 初期化 ----------
function initGame() {
  state.units = SCENARIO.units.map(u => ({
    ...u, maxStr: u.str, alive: true, moved: false, attacked: false, exited: false, exitPoints: 0
  }));
  state.turn = 1;
  state.phase = "swe";
  state.selected = null;
  state.reachable = new Map();
  state.cutOff = false;
  state.busy = false;
  state.log = [];
  document.getElementById("log").innerHTML = "";
  log("ゲーム開始。1706年2月、フラウシュタット近郊の雪原。");
  log("連合軍はゲイエルスドルフ〜レールスドルフ間の陣地線に布陣。前面は障害物（逆茂木）、退路は東端の街道のみ。");
  log(state.player === "swe"
    ? "あなたはスウェーデン軍を指揮する。中央歩兵で正面を固定し、両翼騎兵で敵騎兵を破って背後に回り、退路を断て。"
    : "あなたはザクセン＝ロシア連合軍を指揮する。陣地線と砲兵で攻勢を挫き、退路を守り切れ。両翼のザクセン騎兵は脆いぞ。");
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
  document.getElementById("weather-info").textContent = "❄ 厳冬";
  document.getElementById("alarm-info").textContent =
    state.phase === "over" ? "" : (state.cutOff ? "連合軍の退路：遮断" : "連合軍の退路：開放");
  document.getElementById("end-phase").disabled = state.busy || state.phase !== state.player;
}

// ---------- 戦力計算 ----------
function attackStrength(unit) {
  let s = unit.str;
  if (unit.shock) s += 1; // スウェーデン歩兵の突撃（ゴー・ポー）
  return Math.max(1, s);
}
function defenseStrength(unit, attacker) {
  let s = unit.str + terrainAt(unit.col, unit.row).def;
  // 障害物の掩護：連合軍の非騎兵ユニットは、西隣が障害物ヘックスなら防御+1
  if (unit.side === "all" && !unit.cav && unit.col > 0 && SCENARIO.map[unit.row][unit.col - 1] === "o") s += 1;
  // ロシア歩兵の密集：隣接する味方ロシア歩兵がいれば防御+1
  if (unit.rus && state.units.some(v => v.alive && v.rus && v.id !== unit.id &&
      distance(unit.col, unit.row, v.col, v.row) === 1)) s += 1;
  // 退路遮断後の士気崩壊：退路を断たれた連合軍は、死に物狂いで戦うロシア歩兵を除き防御-1
  if (state.cutOff && unit.side === "all" && !unit.rus) s -= 1;
  // 背後攻撃：連合軍は東から、スウェーデン軍は西から攻撃されると防御-1
  if (attacker) {
    if (unit.side === "all" && attacker.col > unit.col) s -= 1;
    if (unit.side === "swe" && attacker.col < unit.col) s -= 1;
  }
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
      if (unit.cav && terrainAt(nc, nr).noCav) continue; // 騎兵は障害物に入れない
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
  if (unit.str <= 0) {
    unit.alive = false;
    log(`　${sideLabel(unit.side)}の${unit.name} は壊滅した。`);
  }
}
function retreat(unit, hexes, attacker) {
  for (let i = 0; i < hexes && unit.alive; i++) {
    const options = neighbors(unit.col, unit.row)
      .filter(([c, r]) => !unitAt(c, r))
      .filter(([c, r]) => !(unit.cav && terrainAt(c, r).noCav))
      .sort((a, b) => distance(b[0], b[1], attacker.col, attacker.row) - distance(a[0], a[1], attacker.col, attacker.row));
    const safe = options.filter(([c, r]) => !inEnemyZoc(c, r, unit.side));
    const pick = (safe.length ? safe : options)[0];
    if (!pick) { applyLoss(unit, 1); log(`　${sideLabel(unit.side)}の${unit.name} は退却できず追加損害。`); continue; }
    unit.col = pick[0]; unit.row = pick[1];
  }
}
function resolveCombat(attacker, defender) {
  const dist = distance(attacker.col, attacker.row, defender.col, defender.row);
  const ranged = dist > 1; // 砲兵の射程射撃（攻撃側は損害を受けない）
  const aStr = attackStrength(attacker);
  const dStr = defenseStrength(defender, attacker);
  const ratio = aStr / dStr;
  const die = 1 + Math.floor(Math.random() * 6);
  let [aLoss, dLoss, dRet] = CRT[crtColumn(ratio)][die - 1];
  const notes = [];
  if (ranged) { aLoss = 0; notes.push("砲撃"); }
  if (defender.stubborn && dRet > 0) { dLoss += 1; dRet = 0; notes.push("頑強：退却せず損害で耐える"); }
  if (state.cutOff && defender.side === "all" && dRet > 0) { dLoss += 1; dRet = 0; notes.push("退路遮断：退却できない"); }
  if (defender.fragile && dLoss > 0) { dLoss += 1; notes.push("脆弱：損害拡大"); }
  if (attacker.fragile && aLoss > 0) { aLoss += 1; }
  log(`⚔ ${sideLabel(attacker.side)}・${attacker.name}（戦力${aStr}）→ ${sideLabel(defender.side)}・${defender.name}（防御${dStr}）比${ratio.toFixed(1)}:1、ダイス${die}：攻-${aLoss === 99 ? "壊滅" : aLoss} 守-${dLoss === 99 ? "壊滅" : dLoss}${dRet ? ` 守退却${dRet}` : ""}${notes.length ? "（" + notes.join("、") + "）" : ""}`);
  fxCombat(defender, die); // 演出層への通知（見た目のみ。結果には影響しない）
  applyLoss(defender, dLoss);
  if (defender.alive && dRet) retreat(defender, dRet, attacker);
  applyLoss(attacker, aLoss);
  attacker.attacked = true;
  checkVictory();
}

// ---------- 退路遮断 ----------
// スウェーデン軍フェイズ開始時点で退路ヘックスにスウェーデン軍ユニットがいれば成立する
// （退路に駆け込んだだけでは成立せず、連合軍フェイズの反撃をしのいで保持する必要がある。
// 一度成立したら覆らない）。判定は advancePhase のフェイズ移行時に行う。
function checkCutoff() {
  if (state.cutOff) return;
  const held = state.units.some(u => u.alive && u.side === "swe" && isRetreatHex(u.col, u.row));
  if (held) {
    state.cutOff = true;
    log("⚠ スウェーデン騎兵がフラウシュタットへの街道を押さえた。連合軍の退路は遮断された！");
    sfx("alarm");
    updateStatus();
  }
}

// ---------- 連合軍の戦場離脱 ----------
// 連合軍ユニットは東端（col 15）のヘックスから戦場を離脱できる。
// 連合軍フェイズの開始時に、東端にいる連合軍ユニットは退却に成功して離脱する
// （壊滅には数えないが、戦力の半分を失ったものとして損害点に数える）。
function processExits() {
  for (const u of state.units) {
    if (u.alive && u.side === "all" && u.col === SCENARIO.cols - 1) {
      u.alive = false;
      u.exited = true;
      u.exitPoints = Math.ceil(u.maxStr / 2);
      log(`　連合軍の${u.name} は東へ退却し、戦場を離脱した。`);
    }
  }
}

// ---------- 勝敗 ----------
function lossesOf(side) {
  let destroyed = 0, points = 0, exited = 0;
  for (const u of state.units) {
    if (u.side !== side) continue;
    if (u.exited) { exited++; points += u.exitPoints || 0; }
    else if (!u.alive) { destroyed++; points += u.maxStr; }
    else points += u.maxStr - u.str;
  }
  return { destroyed, points, exited };
}
function checkVictory() {
  const schul = state.units.find(u => u.id === "schulenburg");
  const rehn = state.units.find(u => u.id === "rehnskold");
  if (schul && !schul.alive) {
    endGame("swe", state.turn <= 5 ? "スウェーデン軍の大勝利" : "スウェーデン軍の勝利",
      `シューレンブルク本隊が壊滅した（ターン${state.turn}）。指揮を失った連合軍は総崩れとなった。`);
    return true;
  }
  if (rehn && !rehn.alive) {
    endGame("all", "連合軍の勝利",
      "レーンスケルド本隊が壊滅した。スウェーデン軍の攻勢は指揮官を失って潰えた。");
    return true;
  }
  return false;
}
function judgeAtEnd() {
  const A = lossesOf("all");
  const S = lossesOf("swe");
  const detail = `連合軍は${A.destroyed}ユニット壊滅・${A.exited}ユニット離脱・損害${A.points}、スウェーデン軍は${S.destroyed}ユニット壊滅・損害${S.points}${state.cutOff ? "、退路は遮断された" : ""}。`;
  if (A.destroyed >= 7) {
    endGame("swe", "スウェーデン軍の大勝利", `8ターン終了。${detail}連合軍は文字通り殲滅された。史実に迫る「近代のカンネー」である。`);
  } else if (A.destroyed >= 4 && A.points > S.points) {
    endGame("swe", "スウェーデン軍の勝利", `8ターン終了。${detail}二重包囲が実を結び、連合軍は大損害を出して戦場を離れた。`);
  } else if (A.exited >= 4 && A.destroyed <= 3) {
    endGame("swe", "スウェーデン軍の小勝利", `8ターン終了。${detail}連合軍は主力を戦場から脱出させ、殲滅は免れた。しかし戦場はスウェーデン軍のものとなった。`);
  } else if (state.cutOff && A.points >= S.points + 6) {
    endGame("all", "連合軍の勝利", `8ターン終了。${detail}スウェーデン軍の攻勢は損害に耐えきれず挫けた。`);
  } else {
    endGame("all", "連合軍の小勝利", `8ターン終了。${detail}連合軍は陣地を守り切った。レーンスケルドの包囲網は完成しなかった。`);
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
  const range = u.range || 1;
  const foeSide = enemyOf(u);
  const foes = state.units.filter(v => v.alive && v.side === foeSide &&
    distance(u.col, u.row, v.col, v.row) <= range);
  if (!foes.length) return null;
  const hq = foes.find(v => v.hq);
  if (hq) return hq;
  // 砲兵は包囲を狙う騎兵を優先して叩く
  foes.sort((a, b) => (defenseStrength(a, u) - (u.range && a.cav ? 2 : 0)) -
                      (defenseStrength(b, u) - (u.range && b.cav ? 2 : 0)));
  return foes[0];
}
function nearestFoe(u) {
  const foeSide = enemyOf(u);
  const foes = state.units.filter(v => v.alive && v.side === foeSide);
  if (!foes.length) return null;
  foes.sort((a, b) => distance(u.col, u.row, a.col, a.row) - distance(u.col, u.row, b.col, b.row));
  return foes[0];
}
// AI の移動：目標ヘックスへの接近をスコアで選ぶ（地形の利と敵の包囲を加味）
// extraScore(c, r) を渡すと、そのヘックスで止まる追加の不利を加算できる
function aiMoveToward(u, goal, adjPenalty, extraScore) {
  if (!goal) return;
  const reach = computeReachable(u);
  const scoreOf = (c, r) => {
    const dGoal = distance(c, r, goal.col, goal.row);
    const t = terrainAt(c, r);
    let s = dGoal * 100 + t.cost - t.def * 2;
    if (dGoal > 1 && inEnemyZoc(c, r, u.side)) s += 15;
    const adj = state.units.filter(v => v.alive && v.side !== u.side &&
      distance(c, r, v.col, v.row) === 1).length;
    s += adj * (adjPenalty ?? 10);
    if (extraScore) s += extraScore(c, r);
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
function aiAttackStep(u, need) {
  const foe = bestAttackTarget(u);
  if (!foe) return;
  const ratio = attackStrength(u) / defenseStrength(foe, u);
  if (ratio >= need) resolveCombat(u, foe);
}
function aiActivate(u) {
  if (u.side === "swe") aiActivateSwe(u);
  else aiActivateAll(u);
}

// ---------- スウェーデン軍AI ----------
// 方針: 両翼騎兵はまず自翼のザクセン騎兵を破り、次いで東端の退路ヘックスへ回り込む。
// 中央歩兵は陣地線へ前進し、ザクセン歩兵を正面から固定する（ロシア歩兵の正面は避ける）。
// 本隊は半減したら後方へ下がる（敗北条件そのものなので温存する）。
function aiActivateSwe(u) {
  if (u.cav) {
    if (u.hq) {
      // 本隊：半減したら後退。平時は中央歩兵の後方に控え、弱った敵と敵騎兵だけを叩く
      if (u.str * 2 <= u.maxStr) {
        aiMoveToward(u, { col: 2, row: 5 }, 45);
        aiAttackStep(u, 1.3);
      } else {
        aiMoveToward(u, { col: 6, row: 5 }, 40);
        const foeH = bestAttackTarget(u);
        if (foeH && (foeH.cav || foeH.str <= 3) &&
            attackStrength(u) / defenseStrength(foeH, u) >= 1.2) resolveCombat(u, foeH);
      }
      return;
    }
    // 損害の大きい騎兵は後方へ下がって温存する（壊滅させない）
    if (u.str <= 2) {
      aiMoveToward(u, { col: 2, row: u.row }, 45);
      const foeW = bestAttackTarget(u);
      if (foeW && (foeW.cav || foeW.str <= 1) &&
          attackStrength(u) / defenseStrength(foeW, u) >= 0.9) resolveCombat(u, foeW);
      return;
    }
    const wing = u.row <= 4 ? "N" : (u.row >= 7 ? "S" : "C");
    const foeCav = state.units.filter(v => v.alive && v.side === "all" && v.cav &&
      (wing === "N" ? v.row <= 5 : wing === "S" ? v.row >= 6 : true));
    let goal;
    if (foeCav.length) {
      foeCav.sort((a, b) => distance(u.col, u.row, a.col, a.row) - distance(u.col, u.row, b.col, b.row));
      goal = foeCav[0];
    } else if (state.cutOff) {
      // 包囲完成後は最も弱った敵を追って仕留める（後方で遊兵化しない）
      const prey = state.units.filter(v => v.alive && v.side === "all");
      prey.sort((a, b) => (a.str - b.str) ||
        (distance(u.col, u.row, a.col, a.row) - distance(u.col, u.row, b.col, b.row)));
      goal = prey[0] || null;
    } else {
      const targets = wing === "S" ? [[15, 6], [15, 5]] : [[15, 5], [15, 6]];
      goal = null;
      for (const [c, r] of targets) {
        const occ = unitAt(c, r);
        if (!occ || occ.side === "swe") { goal = { col: c, row: r }; break; }
      }
      if (!goal) goal = nearestFoe(u);
    }
    // ロシア歩兵の隣で止まるのは危険（密集した歩兵は騎兵の天敵）ので大きく避ける
    const avoidRus = (c, r) => state.units.filter(v => v.alive && v.rus &&
      distance(c, r, v.col, v.row) === 1).length * 30;
    aiMoveToward(u, goal, 14, avoidRus);
    // 攻撃規律：最も弱い敵から崩す（本隊への正面挑み合いは避ける）。
    // 敵騎兵は積極的に叩く。歩兵・砲兵へは、弱っている敵か、
    // 退路遮断が成立して退却できなくなった敵に限って本格的にかかる。
    // ロシア歩兵はよほど有利でなければ手を出さない
    const foes = state.units.filter(v => v.alive && v.side === "all" &&
      distance(u.col, u.row, v.col, v.row) <= 1);
    if (foes.length) {
      // 最も弱い敵から崩す。ただし敵本隊は、弱っている場合を除き後回しにする
      // （本隊への正面挑み合いで騎兵をすり減らさない）
      foes.sort((a, b) => ((a.hq && a.str > 3 ? 100 : 0) + defenseStrength(a, u)) -
                          ((b.hq && b.str > 3 ? 100 : 0) + defenseStrength(b, u)));
      const foe = foes[0];
      let need;
      if (foe.str <= 2) need = 0.85;
      else if (foe.cav) need = 0.9;
      else if (foe.rus) need = 1.4;
      else need = state.cutOff ? 1.0 : 1.2;
      if (attackStrength(u) / defenseStrength(foe, u) >= need) resolveCombat(u, foe);
    }
    return;
  }
  // 歩兵：隣接する敵がいなければ最寄りの敵（陣地線）へ前進し、正面で固定する。
  // 損害の見合わない正面攻撃は避け、弱った敵は仕留める。
  // 複数の敵に接して不利な撃ち合いになる場合は、いったん下がって立て直す
  if (!bestAttackTarget(u)) {
    aiMoveToward(u, nearestFoe(u), 12);
  }
  const foeI = bestAttackTarget(u);
  if (foeI) {
    const ratio = attackStrength(u) / defenseStrength(foeI, u);
    const canHit = (foeI.str <= 3 && ratio >= 0.9) || ratio >= 1.15;
    const adjCount = state.units.filter(v => v.alive && v.side === "all" &&
      distance(u.col, u.row, v.col, v.row) === 1).length;
    if (!canHit && adjCount >= 2) {
      aiMoveToward(u, { col: Math.max(0, u.col - 3), row: u.row }, 45);
      return;
    }
    if (canHit) resolveCombat(u, foeI);
  }
}

// ---------- 連合軍AI ----------
// 方針: 陣地歩兵と本隊は動かず迎え撃つ（プレイヤーが連合軍の場合は自由に動ける）。
// 砲兵は射程内の敵を撃つ。予備歩兵は背後に回った敵に対応する。
// 両翼のザクセン騎兵はスウェーデン騎兵へ向かい、戦力が尽きれば東へ後退する。
function aiActivateAll(u) {
  if (u.cav) {
    if (u.str <= 2) {
      if (state.cutOff) { // 包囲が完成したら、東端からの戦場離脱を図る
        aiMoveToward(u, { col: 15, row: u.row }, 20);
      } else { // 退路ヘックスの手前を塞いで包囲の完成を遅らせる
        const targets = u.row <= 5 ? [[14, 5], [14, 6]] : [[14, 6], [14, 5]];
        let goal = null;
        for (const [c, r] of targets) {
          const occ = unitAt(c, r);
          if (!occ || occ.side === "all") { goal = { col: c, row: r }; break; }
        }
        aiMoveToward(u, goal || { col: 14, row: u.row <= 5 ? 0 : 11 }, 20);
      }
      aiAttackStep(u, 1.2);
      return;
    }
    // 局地的に圧倒されている場合は、退路ヘックスの手前まで下がって到着した敵を迎え撃つ
    const near3 = (v) => distance(u.col, u.row, v.col, v.row) <= 3;
    const myPow = state.units.filter(v => v.alive && v.side === "all" && v.cav && near3(v))
      .reduce((s, v) => s + v.str, 0);
    const foePow = state.units.filter(v => v.alive && v.side === "swe" && v.cav && near3(v))
      .reduce((s, v) => s + v.str, 0);
    if (foePow > myPow * 2) {
      aiMoveToward(u, { col: 14, row: u.row <= 5 ? 5 : 6 }, 20);
      const foeOnRoad = state.units.find(v => v.alive && v.side === "swe" &&
        isRetreatHex(v.col, v.row) && distance(u.col, u.row, v.col, v.row) === 1);
      if (foeOnRoad && attackStrength(u) / defenseStrength(foeOnRoad, u) >= 0.7) resolveCombat(u, foeOnRoad);
      else aiAttackStep(u, 1.0);
      return;
    }
    if (!bestAttackTarget(u)) {
      const foeCav = state.units.filter(v => v.alive && v.side === "swe" && v.cav);
      foeCav.sort((a, b) => distance(u.col, u.row, a.col, a.row) - distance(u.col, u.row, b.col, b.row));
      aiMoveToward(u, foeCav[0] || nearestFoe(u), 12);
    }
    aiAttackStep(u, 0.8);
    return;
  }
  if (u.range) { // 砲兵：移動せず射撃のみ。至近の不利な撃ち合いは避ける
    const foe = bestAttackTarget(u);
    if (foe) {
      const d = distance(u.col, u.row, foe.col, foe.row);
      if (d > 1 || attackStrength(u) / defenseStrength(foe, u) >= 0.9) resolveCombat(u, foe);
    }
    return;
  }
  // 戦場離脱：退路遮断後、まだ敵と接していない歩兵・予備・本隊は
  // 東へ下がって主力を温存する（東端に達すれば次のフェイズ開始時に離脱する）
  if (state.cutOff) {
    const engaged = state.units.some(v => v.alive && v.side === "swe" &&
      distance(u.col, u.row, v.col, v.row) <= 2);
    if (!engaged) {
      aiMoveToward(u, { col: 15, row: u.row }, 20);
      aiAttackStep(u, 1.2);
      return;
    }
  }
  // 反撃：スウェーデン騎兵がすべて陣地線の東（背後）に回り、中央が手薄になったら、
  // 陣地を捨てて西進し、中央のスウェーデン歩兵を叩く（第5ターン以降）
  const sweCavWest = state.units.some(v => v.alive && v.side === "swe" && v.cav && !v.hq && v.col <= 10);
  if (state.turn >= 5 && !sweCavWest) {
    if (!u.hq && !bestAttackTarget(u)) aiMoveToward(u, nearestFoe(u), 12);
    aiAttackStep(u, 0.9);
    return;
  }
  if (u.id === "sax-r") { // 予備歩兵：陣地線の東（背後）に回った敵に対応する
    const rear = state.units.filter(v => v.alive && v.side === "swe" && v.col >= 12);
    if (rear.length && !bestAttackTarget(u)) {
      rear.sort((a, b) => distance(u.col, u.row, a.col, a.row) - distance(u.col, u.row, b.col, b.row));
      aiMoveToward(u, rear[0], 12);
    }
  }
  // 陣地に拠る歩兵は防御本位：よほど有利なときだけ反撃に出る。本隊は特に慎重に戦う
  aiAttackStep(u, u.hq ? 1.2 : (u.rus ? 0.95 : 1.0));
}

// ---------- ターン進行 ----------
// 1ターンはスウェーデン軍フェイズ → 連合軍フェイズ。連合軍フェイズの終了でターンが進む。
// プレイヤーの軍は入力待ち、AIの軍は startPhase が自動で動かす。
function startPhase() {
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
  if (state.phase === "swe") {
    state.phase = "all";
    processExits(); // 連合軍フェイズ開始時、東端の連合軍ユニットは戦場を離脱する
    startPhase();
    return;
  }
  // 連合軍フェイズ終了＝ターン終了
  if (state.turn >= SCENARIO.maxTurns) { judgeAtEnd(); return; }
  checkCutoff(); // スウェーデン軍フェイズ開始時点で退路を保持していれば遮断成立
  state.turn++;
  for (const u of state.units) { u.moved = false; u.attacked = false; }
  state.phase = "swe";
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
function traitText(u) {
  const traits = [];
  if (u.hq) traits.push("本隊（壊滅で即時決着）");
  if (u.cav) traits.push("騎兵（障害物に入れない）");
  if (u.shock) traits.push("突撃：攻撃+1");
  if (u.stubborn) traits.push("頑強：退却しない");
  if (u.rus) traits.push("密集：隣接するロシア歩兵と組めば防御+1");
  if (u.fragile) traits.push("脆弱：受ける損害+1");
  if (u.range) traits.push(`射程${u.range}：距離2の射撃では損害を受けない`);
  return traits.length ? `<br>特性：${traits.join("／")}` : "";
}
function showUnitInfo(u, col, row) {
  const el = document.getElementById("unit-detail");
  if (u) {
    const t = terrainAt(u.col, u.row);
    el.innerHTML = `<strong>${u.name}</strong>（${u.side === "swe" ? "スウェーデン軍" : "ザクセン＝ロシア連合軍"}）<br>` +
      `戦力 ${u.str} / ${u.maxStr}（攻撃時 ${attackStrength(u)}・防御時 ${defenseStrength(u)}）<br>` +
      `地形：${t.name}${traitText(u)}` +
      (u.side === state.player && state.phase === state.player ? `<br>移動：${u.moved ? "済" : "可"}／攻撃：${u.attacked ? "済" : "可"}` : "");
  } else if (col !== undefined) {
    const t = terrainAt(col, row);
    el.innerHTML = `地形：${t.name}（移動コスト ${t.cost}、防御ボーナス +${t.def}）` +
      (isRetreatHex(col, row) ? `<br>フラウシュタットへの退路ヘックス。スウェーデン軍が押さえると退路遮断。` : "");
  }
}
function onTap(ev) {
  if (state.phase !== state.player || state.busy) return;
  const hex = hexFromEvent(ev);
  if (!hex) return;
  const [c, r] = hex;
  const clicked = unitAt(c, r);
  const sel = state.selected;
  if (sel && clicked && clicked.side !== state.player && !sel.attacked &&
      distance(sel.col, sel.row, c, r) <= (sel.range || 1)) {
    resolveCombat(sel, clicked);
    state.selected = state.units.find(u => u.id === sel.id && u.alive) ? sel : null;
    showUnitInfo(state.selected, c, r);
    updateStatus();
    draw();
    return;
  }
  if (sel && !clicked && state.reachable.has(key(c, r)) && !sel.moved && !sel.attacked) {
    sel.col = c; sel.row = r; sel.moved = true;
    sfx("move");
    state.reachable = new Map();
    showUnitInfo(sel);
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
// 追随させる（移動・退却・AI の移動すべて同じ仕組みで滑って見える）。
// 戦闘演出は resolveCombat から fxCombat() で通知を受けるだけにとどめる。
const renderPos = new Map(); // unit.id -> {x, y} 表示用ピクセル座標
const combatFx = [];         // {x, y, die, t0} 戦闘フラッシュ＋ダイス表示
let snowFlakes = null;       // 降雪 {x, y, r, sp, ph}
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
function drawTree(ctx, x, y, s) {
  ctx.fillStyle = "#5d4028";
  ctx.fillRect(x - 1, y + 3 * s, 2, 3.4 * s);
  ctx.beginPath();
  ctx.moveTo(x, y - 6 * s);
  ctx.lineTo(x - 4.6 * s, y + 1.6 * s);
  ctx.lineTo(x + 4.6 * s, y + 1.6 * s);
  ctx.closePath();
  ctx.fillStyle = "#476b3a";
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(x, y - 3.4 * s);
  ctx.lineTo(x - 3.8 * s, y + 3.6 * s);
  ctx.lineTo(x + 3.8 * s, y + 3.6 * s);
  ctx.closePath();
  ctx.fillStyle = "#577a45";
  ctx.fill();
  // 雪帽子
  ctx.beginPath();
  ctx.moveTo(x, y - 6 * s);
  ctx.lineTo(x - 2.2 * s, y - 2.2 * s);
  ctx.lineTo(x + 2.2 * s, y - 2.2 * s);
  ctx.closePath();
  ctx.fillStyle = "rgba(248,250,252,0.85)";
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
  // 雪原のきらめきと、まばらな枯草
  ctx.fillStyle = "rgba(255,255,255,0.5)";
  for (let i = 0; i < 4; i++) {
    const px = x + (hash2(c, r, 70 + i) - 0.5) * 36;
    const py = y + (hash2(c, r, 80 + i) - 0.5) * 28;
    ctx.fillRect(px, py, 1.6, 1.6);
  }
  ctx.strokeStyle = "rgba(120,105,60,0.35)";
  ctx.lineWidth = 1;
  for (let i = 0; i < 2; i++) {
    const px = x + (hash2(c, r, 75 + i) - 0.5) * 32;
    const py = y + (hash2(c, r, 85 + i) - 0.5) * 24;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px - 1.6, py - 4);
    ctx.moveTo(px + 1.8, py);
    ctx.lineTo(px + 3, py - 3.6);
    ctx.stroke();
  }
}
function drawVillageDecor(ctx, x, y, c, r) {
  const houses = [[-12, 2, 13, 9], [9, 5, 15, 10], [-2, -11, 12, 8]];
  for (let i = 0; i < houses.length; i++) {
    const hx = x + houses[i][0] + (hash2(c, r, 20 + i) - 0.5) * 3;
    const hy = y + houses[i][1];
    const w = houses[i][2], h = houses[i][3];
    // 壁
    ctx.fillStyle = "#e6dcc2";
    ctx.fillRect(hx - w / 2, hy - h / 2, w, h);
    ctx.strokeStyle = "rgba(90,70,40,0.55)";
    ctx.lineWidth = 0.8;
    ctx.strokeRect(hx - w / 2, hy - h / 2, w, h);
    // 屋根（雪を載せた三角屋根）
    ctx.beginPath();
    ctx.moveTo(hx - w / 2 - 2, hy - h / 2);
    ctx.lineTo(hx, hy - h / 2 - 6);
    ctx.lineTo(hx + w / 2 + 2, hy - h / 2);
    ctx.closePath();
    ctx.fillStyle = "#7a4a34";
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(hx - w / 2 - 2, hy - h / 2);
    ctx.lineTo(hx, hy - h / 2 - 6);
    ctx.lineTo(hx + w / 2 + 2, hy - h / 2);
    ctx.lineTo(hx + w / 4, hy - h / 2 - 1.5);
    ctx.lineTo(hx, hy - h / 2 - 3.4);
    ctx.lineTo(hx - w / 4, hy - h / 2 - 1.5);
    ctx.closePath();
    ctx.fillStyle = "rgba(248,250,252,0.9)";
    ctx.fill();
  }
}
function drawObstacleDecor(ctx, x, y, c, r) {
  // 逆茂木（シュバリエ＝ド＝フリーズ）：横木に斜めの杭を組んだ障害物を横一列に
  ctx.strokeStyle = "#6b4e2e";
  ctx.lineCap = "round";
  for (let i = 0; i < 3; i++) {
    const ox = x - 14 + i * 13 + (hash2(c, r, 60 + i) - 0.5) * 3;
    const oy = y + (hash2(c, r, 65 + i) - 0.5) * 10;
    ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.moveTo(ox - 5, oy + 5); ctx.lineTo(ox + 5, oy - 5); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(ox - 5, oy - 5); ctx.lineTo(ox + 5, oy + 5); ctx.stroke();
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(ox, oy + 6); ctx.lineTo(ox, oy - 7); ctx.stroke();
  }
  ctx.strokeStyle = "rgba(90,66,36,0.8)";
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(x - 19, y + 7); ctx.lineTo(x + 19, y + 7); ctx.stroke();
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

// ---------- 紋章（大将格カウンター用、Canvas パスで描画） ----------
function drawCrown(ctx, x, y, s) {
  ctx.beginPath();
  ctx.moveTo(x - 2.6 * s, y + 1.6 * s);
  ctx.lineTo(x - 2.6 * s, y - 1.4 * s);
  ctx.lineTo(x - 1.3 * s, y - 0.2 * s);
  ctx.lineTo(x, y - 1.9 * s);
  ctx.lineTo(x + 1.3 * s, y - 0.2 * s);
  ctx.lineTo(x + 2.6 * s, y - 1.4 * s);
  ctx.lineTo(x + 2.6 * s, y + 1.6 * s);
  ctx.closePath();
  ctx.fillStyle = "#e8b62a";
  ctx.fill();
}
function drawEmblem(ctx, x, y, side) {
  ctx.beginPath();
  ctx.arc(x, y, 8.6, 0, Math.PI * 2);
  ctx.fillStyle = "#f6efdb";
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = "rgba(50,38,20,0.65)";
  ctx.stroke();
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, 7.8, 0, Math.PI * 2);
  ctx.clip();
  if (side === "swe") {
    // スウェーデン：青地に三つの王冠（トレー・クローノル）
    ctx.fillStyle = "#2f5aa0";
    ctx.fillRect(x - 8, y - 8, 16, 16);
    drawCrown(ctx, x - 3.4, y - 2.8, 0.95);
    drawCrown(ctx, x + 3.4, y - 2.8, 0.95);
    drawCrown(ctx, x, y + 3.4, 0.95);
  } else {
    // ザクセン：緑白の横縞に金の斜め帯（ラウテンクランツの簡略表現）
    ctx.fillStyle = "#3f7a3a";
    ctx.fillRect(x - 8, y - 8, 16, 5.4);
    ctx.fillStyle = "#f2ecdc";
    ctx.fillRect(x - 8, y - 2.6, 16, 5.2);
    ctx.fillStyle = "#3f7a3a";
    ctx.fillRect(x - 8, y + 2.6, 16, 5.4);
    ctx.strokeStyle = "#e8b62a";
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(x - 8, y + 6);
    ctx.lineTo(x + 8, y - 6);
    ctx.stroke();
  }
  ctx.restore();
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
  if (u.side === "swe") { grad.addColorStop(0, "#35619f"); grad.addColorStop(1, "#22406e"); }
  else { grad.addColorStop(0, "#4a7040"); grad.addColorStop(1, "#2f4d29"); }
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
  // 紋章（大将格のみ、左上）
  if (u.hq) drawEmblem(ctx, x - COUNTER_W / 2 + 11, y - COUNTER_H / 2 + 11, u.side);
  // 指揮官名
  ctx.fillStyle = "#fff8ea";
  ctx.font = "bold 12px 'Hiragino Kaku Gothic ProN', 'Yu Gothic', sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(u.short, u.hq ? x + 5 : x, y - 8);
  // 戦力・移動力
  ctx.font = "bold 11px sans-serif";
  ctx.textAlign = "left";
  ctx.fillStyle = "rgba(255,248,234,0.95)";
  ctx.fillText("戦" + u.str, x - COUNTER_W / 2 + 6, y + 10);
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

// ---------- 村落の煙突の煙 ----------
function drawVillageSmoke(ctx, now) {
  for (const [vc, vr] of [[12, 1], [12, 10]]) {
    const ctr = center(vc, vr);
    const fx0 = ctr.x - 4, fy = ctr.y - 16;
    for (let i = 0; i < 8; i++) {
      const age = ((now / 3000) + i / 8 + vc * 0.13) % 1;
      const sx = fx0 + Math.sin(age * 5 + i * 1.7) * 3 + age * 12; // 風に東へ流れる
      const sy = fy - age * 34;
      const sr = 2.2 + age * 7;
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(105,100,95,${0.26 * (1 - age) * Math.min(1, age * 7)})`;
      ctx.fill();
    }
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
      const gx = (p % 3 - 1) * s * 0.26, gy = (Math.floor(p / 3) - 1) * s * 0.26;
      ctx.beginPath();
      ctx.arc(f.x + gx, dy + s / 2 + gy, s * 0.085, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

// ---------- 降雪 ----------
function ensureSnow(w, h) {
  if (snowFlakes) return;
  snowFlakes = [];
  for (let i = 0; i < 130; i++) {
    snowFlakes.push({
      x: Math.random() * w, y: Math.random() * h,
      r: 1 + Math.random() * 1.9, sp: 26 + Math.random() * 38,
      ph: Math.random() * Math.PI * 2
    });
  }
}
function updateSnow(dt, w, h, now) {
  ensureSnow(w, h);
  const s = dt / 1000;
  for (const f of snowFlakes) {
    f.y += f.sp * s;
    f.x += (Math.sin(now / 900 + f.ph) * 9 + 7) * s; // 弱い東風に流れる
    if (f.y > h + 4) { f.y = -4; f.x = Math.random() * w; }
    if (f.x > w + 4) f.x = -4;
  }
}
function drawSnow(ctx) {
  if (!snowFlakes) return;
  ctx.fillStyle = "rgba(255,255,255,0.75)";
  for (const f of snowFlakes) {
    ctx.beginPath();
    ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
    ctx.fill();
  }
}

// ---------- 演出の更新とアニメーションループ ----------
function updateFx(dt, now) {
  const canvas = document.getElementById("map");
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
  if (state.phase !== "over") updateSnow(dt, canvas.width, canvas.height, now);
  sfx("syncWind", state.phase !== "over"); // 風雪音を降雪アニメーションと連動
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
      if (ch === "V") drawVillageDecor(ctx, x, y, c, r);
      else if (ch === "o") drawObstacleDecor(ctx, x, y, c, r);
      else if (ch === "w") drawWoodsDecor(ctx, x, y, c, r);
      else if (ch === ".") drawPlainDecor(ctx, x, y, c, r);
    }
  }
  // 街道（滑らかな線）
  drawRoads(ctx);
  // 退路ヘックスの表示（街道の出口を赤枠で示す）
  for (const [c, r] of SCENARIO.retreatHexes) {
    const { x, y } = center(c, r);
    hexPath(ctx, x, y, HEX_SIZE - 3.5);
    ctx.strokeStyle = state.cutOff ? "rgba(200,40,25,0.95)" : "rgba(200,40,25,0.5)";
    ctx.lineWidth = 2.2;
    ctx.stroke();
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
  // 攻撃可能な敵のハイライト（選択中ユニットの射程内の敵軍）
  if (state.selected && state.phase === state.player && state.selected.side === state.player && !state.selected.attacked) {
    for (const u of state.units) {
      if (!u.alive || u.side === state.player) continue;
      if (distance(state.selected.col, state.selected.row, u.col, u.row) > (state.selected.range || 1)) continue;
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
  // 村落の煙
  drawVillageSmoke(ctx, now);
  // 戦闘演出
  drawCombatFx(ctx, now);
  // 地図の枠（二重罫）
  ctx.strokeStyle = "#6d5326";
  ctx.lineWidth = 3;
  ctx.strokeRect(5, 5, W - 10, H - 10);
  ctx.lineWidth = 1;
  ctx.strokeRect(10.5, 10.5, W - 21, H - 21);
  // 降雪（描画だけなので操作は妨げない）
  if (state.phase !== "over") {
    drawSnow(ctx);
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
