// ポワティエ 1356 — ヘックスウォーゲームエンジン
// ルール概要:
// - ターン制（仏軍フェイズ → 英軍フェイズ）。全9ターン。仏軍が先手。
// - 仏軍は波状攻撃：戦列ごとに決められたターンのはじめに戦場へ到着する。
// - 移動はダイクストラで到達可能ヘックスを計算（地形コスト＋敵ZOCで停止）。
// - 白兵戦闘は戦力比によるCRT（戦闘結果表）を1d6で解決。損害（戦力減少）と退却。
// - 長弓兵は射程2の射撃ができる（CRT流用。損害は最大2・退却は最大1、射撃だけでは壊滅しない）。
// - キャプタル・ド・ビュシュ隊は奇襲持ち（最初の白兵攻撃に+2）。
// - 国王ジャン2世 本隊の壊滅は「捕獲」を意味し、英軍の即時勝利。黒太子 本隊の壊滅は仏軍の即時勝利。
// - 開始時に指揮する軍（英軍／仏軍）を選択可能。選ばなかった側はAIが指揮する。
"use strict";

const HEX_SIZE = 34;
const MARGIN = 36;
const SQRT3 = Math.sqrt(3);

const state = {
  player: "eng", // プレイヤーが指揮する軍（もう一方はAI）
  turn: 1,
  phase: "fra", // "fra" | "eng" | "over"（仏軍が先手）
  units: [],
  selected: null,
  reachable: new Map(), // "col,row" -> cost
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
  return state.units.find(u => u.alive && u.arrived && u.col === col && u.row === row) || null;
}
function enemyOf(unit) { return unit.side === "eng" ? "fra" : "eng"; }
function sideLabel(side) { return side === "eng" ? "英軍" : "仏軍"; }
function inEnemyZoc(col, row, side) {
  const foe = enemyOf({ side });
  return state.units.some(u => u.alive && u.arrived && u.side === foe && distance(u.col, u.row, col, row) === 1);
}

// ---------- 初期化 ----------
function initGame() {
  state.units = SCENARIO.units.map(u => ({
    ...u, maxStr: u.str, alive: true, arrived: (u.enterTurn || 1) <= 1,
    moved: false, attacked: false, ambushUsed: false
  }));
  state.turn = 1;
  state.phase = "fra";
  state.selected = null;
  state.reachable = new Map();
  state.busy = false;
  state.log = [];
  document.getElementById("log").innerHTML = "";
  log("ゲーム開始。1356年9月19日、ポワティエ南方モーペルテュイ。");
  log("英軍は丘の上に生垣を前にして布陣。仏軍は北から戦列を重ねて迫る。");
  log(state.player === "eng"
    ? "あなたは英軍を指揮する。仏軍の波状攻撃を生垣と長弓でしのぎ、国王ジャン2世を捕らえれば大勝利。"
    : "あなたは仏軍を指揮する。戦列は順次到着する。生垣の隘路を突破し、黒太子を討ち取れ。国王自身が捕らえられれば敗北。");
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
function nextWaveText() {
  const pending = state.units
    .filter(u => u.side === "fra" && !u.arrived && u.alive)
    .sort((a, b) => (a.enterTurn || 1) - (b.enterTurn || 1));
  if (!pending.length) return "全戦列が参戦済み";
  const t = pending[0].enterTurn || 1;
  const names = [...new Set(pending.filter(u => (u.enterTurn || 1) === t).map(u => u.wave))].join("・");
  return `次の戦列：${names}（第${t}ターン到着）`;
}
function updateStatus() {
  document.getElementById("turn-info").textContent = `ターン ${Math.min(state.turn, SCENARIO.maxTurns)} / ${SCENARIO.maxTurns}`;
  document.getElementById("phase-info").textContent =
    state.phase === "over" ? "終了" :
    `${sideLabel(state.phase)}フェイズ（${state.phase === state.player ? "あなた" : "AI"}）`;
  document.getElementById("wave-info").textContent = state.phase === "over" ? "" : nextWaveText();
  document.getElementById("end-phase").disabled = state.busy || state.phase !== state.player;
}

// ---------- 戦力計算 ----------
function attackStrength(unit) {
  let s = unit.str;
  if (unit.ambush && !unit.ambushUsed) s += 2; // キャプタルの奇襲
  return Math.max(1, s);
}
function fireStrength(unit, target) {
  let s = unit.bow || 0;
  if (target && target.mounted) s += 1; // 騎乗の敵は矢の的にされやすい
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
    if (unit.id === "king") log(`　${sideLabel(unit.side)}の${unit.name} は壊滅した――国王ジャン2世は捕らえられた。`);
    else log(`　${sideLabel(unit.side)}の${unit.name} は壊滅した。`);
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
function resolveCombat(attacker, defender) {
  const aStr = attackStrength(attacker);
  const dStr = defenseStrength(defender);
  const ratio = aStr / dStr;
  const die = 1 + Math.floor(Math.random() * 6);
  const [aLoss, dLoss, dRet] = CRT[crtColumn(ratio)][die - 1];
  const ambushNote = attacker.ambush && !attacker.ambushUsed ? "（奇襲+2）" : "";
  log(`⚔ ${sideLabel(attacker.side)}・${attacker.name}（戦力${aStr}${ambushNote}）→ ${sideLabel(defender.side)}・${defender.name}（防御${dStr}）比${ratio.toFixed(1)}:1、ダイス${die}：攻-${aLoss === 99 ? "壊滅" : aLoss} 守-${dLoss === 99 ? "壊滅" : dLoss}${dRet ? ` 守退却${dRet}` : ""}`);
  if (attacker.ambush) attacker.ambushUsed = true;
  fxCombat(defender, die); // 演出層への通知（見た目のみ。結果には影響しない）
  applyLoss(defender, dLoss);
  if (defender.alive && dRet) retreat(defender, dRet, attacker);
  applyLoss(attacker, aLoss);
  attacker.attacked = true;
  checkVictory();
}
// 長弓の射撃：射程2。CRTを使うが、攻撃側は損害を受けず、防御側の損害は最大2・
// 退却は最大1に制限され、射撃だけではユニットは壊滅しない（最低1残る）。
function resolveFire(archer, target) {
  const fStr = fireStrength(archer, target);
  const dStr = defenseStrength(target);
  const ratio = fStr / dStr;
  const die = 1 + Math.floor(Math.random() * 6);
  const [, rawLoss, rawRet] = CRT[crtColumn(ratio)][die - 1];
  let dLoss = rawLoss >= 99 ? 2 : Math.min(rawLoss, 2);
  dLoss = Math.min(dLoss, Math.max(0, target.str - 1)); // 射撃では壊滅しない
  const dRet = Math.min(rawRet, 1);
  log(`🏹 ${sideLabel(archer.side)}・${archer.name} の射撃（射撃力${fStr}${target.mounted ? "・対騎乗+1" : ""}）→ ${sideLabel(target.side)}・${target.name}（防御${dStr}）比${ratio.toFixed(1)}:1、ダイス${die}：守-${dLoss}${dRet ? ` 守退却${dRet}` : ""}`);
  fxCombat(target, die);
  applyLoss(target, dLoss);
  if (target.alive && dRet) retreat(target, dRet, archer);
  archer.attacked = true;
  checkVictory();
}

// ---------- 仏軍戦列の到着 ----------
function processArrivals() {
  const arriving = state.units.filter(u => u.alive && !u.arrived && (u.enterTurn || 1) <= state.turn);
  for (const u of arriving) {
    if (unitAt(u.col, u.row)) {
      // 配置ヘックスが埋まっていれば、最も近い空きヘックスに置く
      let best = null, bestD = Infinity;
      for (let r = 0; r < SCENARIO.rows; r++) {
        for (let c = 0; c < SCENARIO.cols; c++) {
          if (unitAt(c, r)) continue;
          const d = distance(c, r, u.col, u.row);
          if (d < bestD) { bestD = d; best = [c, r]; }
        }
      }
      if (best) { u.col = best[0]; u.row = best[1]; }
    }
    u.arrived = true;
    log(`仏軍の${u.wave}・${u.name} が戦場に到着した。`);
    if (u.id === "king") sfx("alarm");
  }
}

// ---------- 勝敗 ----------
function destroyedValue(side) {
  return state.units.filter(u => u.side === side && !u.alive).reduce((s, u) => s + u.maxStr, 0);
}
function checkVictory() {
  const king = state.units.find(u => u.id === "king");
  const prince = state.units.find(u => u.id === "prince");
  if (king && king.arrived && !king.alive) {
    endGame("eng", state.turn <= 6 ? "英軍の大勝利" : "英軍の勝利",
      `国王ジャン2世は捕らえられた（ターン${state.turn}）。フランス軍は総崩れとなり、歴史通りの結末となった。王はロンドンへ送られ、やがてブレティニー条約へとつながる。`);
    return true;
  }
  if (prince && !prince.alive) {
    endGame("fra", "仏軍の勝利", "黒太子本隊が壊滅した。シェヴォシェは潰え、ガスコーニュ遠征軍は壊滅した。");
    return true;
  }
  return false;
}
function judgeAtEnd() {
  const engVP = destroyedValue("fra"); // 英軍が与えた損害
  const fraVP = destroyedValue("eng"); // 仏軍が与えた損害
  const diff = engVP - fraVP;
  if (diff >= 10) {
    endGame("eng", "英軍の勝利", `9ターン終了（仏軍の損害${engVP}／英軍の損害${fraVP}）。仏軍は大損害を受けて戦場を退いた。国王は逃れたが、フランス軍の攻勢は完全に挫かれた。`);
  } else if (diff >= 4) {
    endGame("eng", "英軍の小勝利", `9ターン終了（仏軍の損害${engVP}／英軍の損害${fraVP}）。英軍は丘の陣地を守り切り、仏軍に手痛い損害を与えた。国王は捕らえられなかったが、シェヴォシェの軍は無事に引き揚げられる。`);
  } else if (diff <= -8) {
    endGame("fra", "仏軍の勝利", `9ターン終了（仏軍の損害${engVP}／英軍の損害${fraVP}）。英軍は大損害を受けて戦場を明け渡した。国王は捕らえられなかったものの、黒太子の軍は壊滅的打撃を受けた。`);
  } else if (diff <= -3) {
    endGame("fra", "仏軍の小勝利", `9ターン終了（仏軍の損害${engVP}／英軍の損害${fraVP}）。仏軍は英軍に損害を与えて押し戻したが、国王捕獲という最悪の事態だけは避けられた。`);
  } else {
    endGame("draw", "引き分け", `9ターン終了（仏軍の損害${engVP}／英軍の損害${fraVP}）。両軍とも決め手を欠き、日没とともに戦いは終わった。`);
  }
}
function endGame(winner, baseTitle, text) {
  if (state.phase === "over") return; // 二重終了を防ぐ
  state.phase = "over";
  const title = winner === "draw" ? `引き分け ― ${baseTitle}`
    : `${winner === state.player ? "勝利" : "敗北"} ― ${baseTitle}`;
  document.getElementById("end-title").textContent = title;
  document.getElementById("end-text").textContent = text;
  document.getElementById("end-overlay").classList.remove("hidden");
  sfx(winner === "draw" ? "lose" : winner === state.player ? "win" : "lose");
  log(`■ ${title}：${text}`);
  updateStatus();
  draw();
}

// ---------- AI（両軍共用ドライバ） ----------
function aiTakeTurn(side, done) {
  const actors = state.units.filter(u => u.alive && u.arrived && u.side === side);
  let i = 0;
  const step = () => {
    if (state.phase === "over") { done(); return; }
    if (i >= actors.length) { done(); return; }
    const u = actors[i++];
    if (u.alive && u.arrived) {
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
function arrivedFoes(u) {
  const foeSide = enemyOf(u);
  return state.units.filter(v => v.alive && v.arrived && v.side === foeSide);
}
function bestAttackTarget(u) {
  const foes = arrivedFoes(u).filter(v => distance(u.col, u.row, v.col, v.row) === 1);
  if (!foes.length) return null;
  // 英軍は国王を、仏軍は黒太子を最優先で狙う
  const hq = foes.find(v => v.hq);
  if (hq) return hq;
  foes.sort((a, b) => defenseStrength(a) - defenseStrength(b));
  return foes[0];
}
function bestFireTarget(u) {
  const foes = arrivedFoes(u).filter(v => distance(u.col, u.row, v.col, v.row) === 2);
  if (!foes.length) return null;
  // 騎乗の敵を優先し、次に防御の低い敵を狙う
  foes.sort((a, b) => {
    const am = a.mounted ? 0 : 1, bm = b.mounted ? 0 : 1;
    if (am !== bm) return am - bm;
    return defenseStrength(a) - defenseStrength(b);
  });
  return foes[0];
}
function nearestFoe(u) {
  const foes = arrivedFoes(u);
  if (!foes.length) return null;
  foes.sort((a, b) => distance(u.col, u.row, a.col, a.row) - distance(u.col, u.row, b.col, b.row));
  return foes[0];
}
function aiActivate(u) {
  if (u.side === "fra") aiActivateFra(u);
  else aiActivateEng(u);
}
// 到達可能ヘックスの中から、スコア最小の移動先を選んで移動する（現在地より良ければ）
function aiMoveToward(u, scoreOf) {
  const reach = computeReachable(u);
  let best = null, bestScore = scoreOf(u.col, u.row);
  for (const k of reach.keys()) {
    const [c, r] = k.split(",").map(Number);
    const s = scoreOf(c, r);
    if (s < bestScore) { bestScore = s; best = [c, r]; }
  }
  if (best) { u.col = best[0]; u.row = best[1]; u.moved = true; }
}

// ---------- 仏軍AI ----------
// 方針: 到着した戦列から順に英軍の陣地へ前進する。元帥隊（騎乗）は長弓兵と
// 生垣の切れ目を、国王隊は黒太子を主目標にする。国王は敗北条件そのものなので
// 不利な戦闘と包囲される位置を避け、戦力が半分以下になると北へ退く。
function aiActivateFra(u) {
  const prince = state.units.find(v => v.id === "prince");
  // 国王が半減したら北へ退却する
  const retreating = u.hq && u.str * 2 <= u.maxStr;
  const foeNow = bestAttackTarget(u);
  if (!foeNow) {
    let goal;
    if (retreating) goal = { col: 6, row: 0 };
    else if (u.mounted) goal = nearestFoe(u); // 元帥隊は最も近い敵（長弓兵を含む）へ突撃
    else if (u.hq && prince && prince.alive) goal = prince;
    else goal = nearestFoe(u);
    if (goal) {
      aiMoveToward(u, (c, r) => {
        let s = distance(c, r, goal.col, goal.row) * 100 + terrainAt(c, r).cost;
        if (u.hq && !retreating) {
          // 国王は敵に囲まれる位置を避ける
          const adj = arrivedFoes(u).filter(v => distance(c, r, v.col, v.row) === 1).length;
          s += adj * 45;
        }
        if (distance(c, r, goal.col, goal.row) > 1 && inEnemyZoc(c, r, u.side)) s += 15;
        return s;
      });
    }
  }
  const foe = bestAttackTarget(u);
  if (foe) {
    const ratio = attackStrength(u) / defenseStrength(foe);
    const need = u.hq ? (foe.hq ? 0.9 : 1.0) : (u.mounted ? 0.8 : 0.85);
    if (ratio >= need) resolveCombat(u, foe);
  }
}

// ---------- 英軍AI ----------
// 方針: 長弓兵は射程に入った敵を射撃し（騎乗優先）、武装兵は生垣と丘の線を
// 守って隣接した敵を叩く。黒太子は慎重に扱う。キャプタル隊は林を抜けて
// 仏軍の側面・背後へ回り、国王隊が到着していればそれを奇襲する。
function aiActivateEng(u) {
  if (u.bow) { // 長弓兵：射撃を最優先
    const ft = bestFireTarget(u);
    if (ft) { resolveFire(u, ft); return; }
    const foe = bestAttackTarget(u);
    if (foe && attackStrength(u) / defenseStrength(foe) >= 1.0) { resolveCombat(u, foe); return; }
    // 射程に敵がいなければ、防御の利く地形を保ちながら射程へ近づく
    const goal = nearestFoe(u);
    if (goal && distance(u.col, u.row, goal.col, goal.row) > 2) {
      aiMoveToward(u, (c, r) => {
        const d = distance(c, r, goal.col, goal.row);
        let s = Math.abs(d - 2) * 100 - terrainAt(c, r).def * 10 + terrainAt(c, r).cost;
        if (d > 1 && inEnemyZoc(c, r, u.side)) s += 15;
        return s;
      });
    }
    return;
  }
  if (u.id === "captal") { aiActivateCaptal(u); return; }
  // 武装兵：陣地を守る。隣接する敵がいなければ、防御地形を保ちながら接敵する
  const retreating = u.hq && u.str * 2 <= u.maxStr;
  const foeNow = bestAttackTarget(u);
  if (!foeNow) {
    const goal = retreating ? { col: 6, row: 8 } : nearestFoe(u);
    if (goal) {
      aiMoveToward(u, (c, r) => {
        let s = distance(c, r, goal.col, goal.row) * 100 - terrainAt(c, r).def * 8 + terrainAt(c, r).cost;
        if (!retreating && terrainAt(c, r).def === 0 && terrainAt(u.col, u.row).def > 0) s += 30; // 良い陣地は安易に離れない
        if (distance(c, r, goal.col, goal.row) > 1 && inEnemyZoc(c, r, u.side)) s += 15;
        if (u.hq) {
          const adj = arrivedFoes(u).filter(v => distance(c, r, v.col, v.row) === 1).length;
          s += adj * 30;
        }
        return s;
      });
    }
  }
  const foe = bestAttackTarget(u);
  if (foe) {
    const ratio = attackStrength(u) / defenseStrength(foe);
    const need = u.hq ? (foe.hq ? 0.9 : 1.1) : 0.9;
    if (ratio >= need) resolveCombat(u, foe);
  }
}
// キャプタル隊：国王（到着後）または最も近い仏軍を目標に、林を好んで進む。
// 奇襲（初回+2）込みで有利なときだけ攻撃する。
function aiActivateCaptal(u) {
  const king = state.units.find(v => v.id === "king");
  const goal = (king && king.alive && king.arrived) ? king : nearestFoe(u);
  const foeNow = bestAttackTarget(u);
  if (!foeNow && goal) {
    aiMoveToward(u, (c, r) => {
      let s = distance(c, r, goal.col, goal.row) * 100 + terrainAt(c, r).cost;
      if (SCENARIO.map[r][c] === "w") s -= 4; // 林を好む
      const adj = arrivedFoes(u).filter(v => distance(c, r, v.col, v.row) === 1).length;
      if (adj >= 2) s += 40; // 囲まれる位置は避ける
      return s;
    });
  }
  const foe = bestAttackTarget(u);
  if (foe) {
    const ratio = attackStrength(u) / defenseStrength(foe);
    if (ratio >= 0.85) resolveCombat(u, foe);
  }
}

// ---------- ターン進行 ----------
// 1ターンは仏軍フェイズ → 英軍フェイズ。英軍フェイズの終了でターンが進む。
// 仏軍フェイズのはじめに、そのターンの戦列が到着する。
function startPhase() {
  if (state.phase === "fra") processArrivals();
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
  if (state.phase === "fra") {
    state.phase = "eng";
    startPhase();
    return;
  }
  // 英軍フェイズ終了＝ターン終了
  if (state.turn >= SCENARIO.maxTurns) { judgeAtEnd(); return; }
  state.turn++;
  for (const u of state.units) { u.moved = false; u.attacked = false; }
  state.phase = "fra";
  startPhase();
}
function endPhase() {
  if (state.phase !== state.player || state.busy) return;
  advancePhase();
}
function kickoff() {
  // ゲーム開始直後、先手（仏軍）がAIなら自動でそのフェイズを動かす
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
    let html = `<strong>${u.name}</strong>（${sideLabel(u.side)}）<br>` +
      `戦力 ${u.str} / ${u.maxStr}（攻撃時 ${attackStrength(u)}・防御時 ${defenseStrength(u)}）<br>`;
    if (u.bow) html += `長弓：射撃力 ${u.bow}（射程2、騎乗の敵には+1）<br>`;
    const tags = [];
    if (u.mounted) tags.push("騎乗");
    if (u.ambush && !u.ambushUsed) tags.push("奇襲（最初の攻撃+2）");
    if (u.wave) tags.push(u.wave);
    if (tags.length) html += tags.join("／") + "<br>";
    html += `地形：${t.name}` +
      (u.side === state.player && state.phase === state.player ? `<br>移動：${u.moved ? "済" : "可"}／攻撃：${u.attacked ? "済" : "可"}` : "");
    el.innerHTML = html;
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
      state.selected = state.units.find(u => u.id === sel.id && u.alive) ? sel : null;
      showUnitInfo(state.selected, c, r);
      updateStatus();
      draw();
      return;
    }
    if (d === 2 && sel.bow) {
      resolveFire(sel, clicked);
      showUnitInfo(sel);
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
// 戦闘演出は resolveCombat / resolveFire から fxCombat() で通知を受けるだけにとどめる。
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
// 生垣：茂みの丸みを横一列に重ねる
function drawHedgeDecor(ctx, x, y, c, r) {
  for (let i = 0; i < 6; i++) {
    const px = x - 22 + i * 9 + (hash2(c, r, 100 + i) - 0.5) * 3;
    const py = y + (hash2(c, r, 110 + i) - 0.5) * 10;
    const rad = 6.5 + hash2(c, r, 120 + i) * 3.5;
    ctx.beginPath();
    ctx.arc(px, py, rad, 0, Math.PI * 2);
    ctx.fillStyle = i % 2 === 0 ? "rgba(46,74,32,0.75)" : "rgba(62,94,42,0.75)";
    ctx.fill();
  }
  ctx.fillStyle = "rgba(30,50,20,0.5)";
  ctx.fillRect(x - 24, y + 7, 48, 2.4);
}
// 湿地：水面の楕円と葦
function drawMarshDecor(ctx, x, y, c, r) {
  ctx.beginPath();
  ctx.ellipse(x, y + 4, 17, 6.5, 0, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(84,120,130,0.45)";
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(x - 4, y + 2, 8, 2.6, 0, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(230,242,238,0.35)";
  ctx.fill();
  ctx.strokeStyle = "rgba(52,84,58,0.7)";
  ctx.lineWidth = 1.3;
  for (let i = 0; i < 4; i++) {
    const px = x - 13 + i * 8 + (hash2(c, r, 130 + i) - 0.5) * 3;
    ctx.beginPath();
    ctx.moveTo(px, y + 6);
    ctx.quadraticCurveTo(px + 1.5, y - 2, px + (hash2(c, r, 140 + i) - 0.5) * 5, y - 8 - hash2(c, r, 150 + i) * 4);
    ctx.stroke();
  }
}
// ブドウ畑：杭と蔓の列
function drawVineyardDecor(ctx, x, y, c, r) {
  ctx.strokeStyle = "rgba(84,64,34,0.75)";
  ctx.lineWidth = 1.6;
  for (let rowI = 0; rowI < 2; rowI++) {
    const py = y - 7 + rowI * 13;
    ctx.beginPath();
    ctx.moveTo(x - 19, py + 2);
    ctx.lineTo(x + 19, py + 2);
    ctx.stroke();
    for (let i = 0; i < 4; i++) {
      const px = x - 16 + i * 10.5 + (hash2(c, r, 160 + rowI * 7 + i) - 0.5) * 2;
      ctx.beginPath();
      ctx.moveTo(px, py - 4);
      ctx.lineTo(px, py + 5);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(px + 2, py - 2, 3.4 + hash2(c, r, 170 + i) * 1.4, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(74,96,44,0.65)";
      ctx.fill();
    }
  }
}
// 道路：隣接する道路ヘックス同士を中心線で結び、滑らかな道として描く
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
function drawBadge(ctx, x, y, side) {
  ctx.beginPath();
  ctx.arc(x, y, 8.6, 0, Math.PI * 2);
  ctx.fillStyle = side === "eng" ? "#a33327" : "#2e4053";
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = "#f2c230";
  ctx.stroke();
  if (side === "eng") {
    // イングランド王室紋章の金獅子を3つの金丸で近似
    ctx.fillStyle = "#f2c230";
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.arc(x + i * 4.6, y, 1.9, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    // フランス王室の百合（フルール・ド・リス）を簡略化して描く
    ctx.fillStyle = "#f2c230";
    ctx.beginPath();
    ctx.ellipse(x, y - 2.6, 1.9, 3.6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(x - 3.3, y - 0.6, 1.5, 2.7, 0.7, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(x + 3.3, y - 0.6, 1.5, 2.7, -0.7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(x - 3.6, y + 1.6, 7.2, 1.5);
    ctx.beginPath();
    ctx.moveTo(x, y + 3.1);
    ctx.lineTo(x - 1.5, y + 6);
    ctx.lineTo(x + 1.5, y + 6);
    ctx.closePath();
    ctx.fill();
  }
}

// ---------- ユニットカウンター ----------
const COUNTER_W = 58, COUNTER_H = 42;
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
  if (u.side === "eng") { grad.addColorStop(0, "#c0452f"); grad.addColorStop(1, "#93301f"); }
  else { grad.addColorStop(0, "#3a5878"); grad.addColorStop(1, "#26394f"); }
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
  if (u.hq) drawBadge(ctx, x - COUNTER_W / 2 + 11, y - COUNTER_H / 2 + 11, u.side);
  // 指揮官名（幅に合わせて自動縮小）
  ctx.fillStyle = "#fff8ea";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  let nameSize = 12;
  ctx.font = `bold ${nameSize}px 'Hiragino Kaku Gothic ProN', 'Yu Gothic', sans-serif`;
  const nameX = u.hq ? x + 5 : x;
  const maxNameW = COUNTER_W - (u.hq ? 14 : 6);
  const measured = ctx.measureText(u.short).width;
  if (measured > maxNameW) {
    nameSize = Math.max(8, Math.floor(nameSize * maxNameW / measured));
    ctx.font = `bold ${nameSize}px 'Hiragino Kaku Gothic ProN', 'Yu Gothic', sans-serif`;
  }
  ctx.fillText(u.short, nameX, y - 8);
  // 戦力・射撃力・移動力
  ctx.font = "bold 10.5px sans-serif";
  ctx.textAlign = "left";
  ctx.fillStyle = "rgba(255,248,234,0.95)";
  ctx.fillText("戦" + u.str, x - COUNTER_W / 2 + 5, y + 10);
  if (u.bow) {
    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(255,214,120,0.98)";
    ctx.fillText("射" + u.bow, x, y + 10);
  }
  ctx.textAlign = "right";
  ctx.fillStyle = "rgba(255,248,234,0.75)";
  ctx.fillText("移" + u.mp, x + COUNTER_W / 2 - 5, y + 10);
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

// ---------- 国王の聖旗（オリフラム） ----------
function drawOriflamme(ctx, now) {
  const king = state.units.find(u => u.id === "king");
  if (!king || !king.alive || !king.arrived) return;
  const rp = renderPos.get(king.id);
  const ctr = rp || center(king.col, king.row);
  const px = ctr.x + 24, py = ctr.y - 12;
  // 旗竿
  ctx.strokeStyle = "#5d4028";
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(px, py + 12);
  ctx.lineTo(px, py - 16);
  ctx.stroke();
  // 赤い旗（金の炎の舌）— 風になびく
  const wave = Math.sin(now / 300) * 1.6;
  ctx.beginPath();
  ctx.moveTo(px, py - 16);
  ctx.lineTo(px + 13, py - 14 + wave * 0.4);
  ctx.lineTo(px + 9, py - 10 + wave);
  ctx.lineTo(px + 13, py - 7 + wave * 0.4);
  ctx.lineTo(px, py - 6);
  ctx.closePath();
  ctx.fillStyle = "#b03024";
  ctx.fill();
  ctx.fillStyle = "#f2c230";
  ctx.beginPath();
  ctx.moveTo(px + 3.4, py - 13.4);
  ctx.lineTo(px + 5.6, py - 10.4);
  ctx.lineTo(px + 3.4, py - 8.6);
  ctx.closePath();
  ctx.fill();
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
    if (!u.arrived) continue;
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
      else if (ch === "g") drawHedgeDecor(ctx, x, y, c, r);
      else if (ch === "m") drawMarshDecor(ctx, x, y, c, r);
      else if (ch === "y") drawVineyardDecor(ctx, x, y, c, r);
      else if (ch === ".") drawPlainDecor(ctx, x, y, c, r);
    }
  }
  // 道路（滑らかな線）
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
  // 攻撃可能な敵のハイライト（選択中ユニットに隣接する敵＝赤、射程2の敵＝オレンジ）
  if (state.selected && state.phase === state.player && state.selected.side === state.player && !state.selected.attacked) {
    for (const u of state.units) {
      if (!u.alive || !u.arrived || u.side === state.player) continue;
      const d = distance(state.selected.col, state.selected.row, u.col, u.row);
      const isMelee = d === 1;
      const isFire = d === 2 && state.selected.bow;
      if (!isMelee && !isFire) continue;
      const { x, y } = center(u.col, u.row);
      ctx.beginPath();
      ctx.arc(x, y, HEX_SIZE * 0.52 + Math.sin(now / 200) * 2, 0, Math.PI * 2);
      ctx.strokeStyle = isMelee ? "rgba(200,40,25,0.85)" : "rgba(225,115,15,0.9)";
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }
  }
  // ユニット
  for (const u of state.units) {
    if (!u.alive || !u.arrived) continue;
    drawUnit(ctx, u, now);
  }
  // 国王の聖旗
  drawOriflamme(ctx, now);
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
