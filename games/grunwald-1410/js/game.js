// グルンワルト 1410 — ヘックスウォーゲーム試作エンジン
// ルール概要:
// - ターン制（連合軍フェイズ → 騎士団フェイズ）。全10ターン。
// - 移動はダイクストラで到達可能ヘックスを計算（地形コスト＋敵ZOCで停止）。
// - 戦闘は戦力比によるCRT（戦闘結果表）を1d6で解決。損害（戦力減少）と退却。
// - 騎士団の総長予備隊は「未投入」で開始し、条件を満たすと投入される。
//   投入ターンの予備隊は攻撃+1（総長自ら率いる突撃）。
// - リトアニア軍には史観モードがある。偽装退却説モードでは、攻撃を受けると
//   退却しながら損害を軽減でき（回避退却）、退却も長く、敵から離れると
//   再集結で戦力が回復する。潰走説モードでは回避も回復もない。
// - 騎士団砲兵隊は射程2の射撃のみ可能（隣接攻撃不可、射撃では自軍損害なし）。
// - 開始時に指揮する軍（連合軍／騎士団）を選択可能。選ばなかった側はAIが指揮する。
"use strict";

const HEX_SIZE = 34;
const MARGIN = 36;
const SQRT3 = Math.sqrt(3);

const state = {
  mode: "feigned", // "feigned"（偽装退却説） | "rout"（潰走説）
  player: "allied", // プレイヤーが指揮する軍（もう一方はAI）
  turn: 1,
  phase: "allied", // "allied" | "teuton" | "over"
  units: [],
  selected: null,
  reachable: new Map(), // "col,row" -> cost
  reserveFree: false, // 総長予備隊が投入されたか
  chargeTurn: 0, // 予備隊が投入されたターン（その間だけ突撃ボーナス）
  vytautasDead: false, // ヴィータウタス戦死（再集結が止まる）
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
function enemyOf(unit) { return unit.side === "allied" ? "teuton" : "allied"; }
function sideLabel(side) { return side === "allied" ? "連合軍" : "騎士団軍"; }
function sideFull(side) { return side === "allied" ? "ポーランド・リトアニア連合軍" : "ドイツ騎士団軍"; }
function inEnemyZoc(col, row, side) {
  const foe = side === "allied" ? "teuton" : "allied";
  return state.units.some(u => u.alive && u.side === foe && distance(u.col, u.row, col, row) === 1);
}

// ---------- 初期化 ----------
function initGame() {
  state.units = SCENARIO.units.map(u => ({
    ...u, maxStr: u.str, alive: true, moved: false, attacked: false
  }));
  state.turn = 1;
  state.phase = "allied";
  state.selected = null;
  state.reachable = new Map();
  state.reserveFree = false;
  state.chargeTurn = 0;
  state.vytautasDead = false;
  state.busy = false;
  state.log = [];
  document.getElementById("log").innerHTML = "";
  log(`ゲーム開始（${state.mode === "feigned" ? "偽装退却説モード：リトアニア軍の退却と再集結" : "潰走説モード：リトアニア軍の退却は本物の潰走"}）。`);
  log("1410年7月15日、グルンワルトとタンネンベルクの間の野。ドイツ騎士団軍とポーランド・リトアニア連合軍が対峙した。");
  log("連合軍は数で勝り、騎士団は質と地形で対抗する。総長ユンギンゲンの予備隊はまだ投入されていない。");
  log(state.player === "allied"
    ? "あなたは連合軍を指揮する。騎士団の前線を崩し、総長ユンギンゲンを討ち取れば勝利。"
    : "あなたはドイツ騎士団軍を指揮する。予備隊の投入時機を計り、ヤギェウォ王を討ち取るか、連合軍を打ち破れば勝利。");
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
  document.getElementById("mode-info").textContent =
    state.mode === "feigned" ? "史観：偽装退却説" : "史観：潰走説";
  const jm = state.units.find(u => u.id === "jungingen");
  document.getElementById("reserve-info").textContent =
    !jm ? "" :
    !jm.alive ? "総長：戦死" :
    state.reserveFree
      ? (state.chargeTurn === state.turn ? "予備隊：突撃中！" : "予備隊：投入済み")
      : "予備隊：未投入";
  document.getElementById("end-phase").disabled = state.busy || state.phase !== state.player;
  const rb = document.getElementById("release-reserve");
  if (rb) {
    const canRelease = state.player === "teuton" && state.phase === "teuton" &&
      !state.reserveFree && !state.busy && state.turn >= 2;
    rb.disabled = !canRelease;
    rb.textContent = state.reserveFree ? "予備隊（投入済み）"
      : state.turn < 2 ? "予備隊投入（第2ターンから）" : "予備隊投入";
    rb.style.display = state.player === "teuton" ? "" : "none";
  }
}

// ---------- 戦力計算 ----------
function attackStrength(unit) {
  let s = unit.str;
  // 総長自ら率いる突撃：投入ターンの予備隊は攻撃+1
  if (unit.reserve && state.reserveFree && state.chargeTurn === state.turn) s += 1;
  return Math.max(1, s);
}
function defenseStrength(unit) {
  // 地形の防御ボーナスのみ。モードによる防御修正はない（両モードの差は
  // 回避退却と再集結の有無だけにする。検証の結果、防御ペナルティを重ねると
  // 潰走説モードが一方的に厳しくなりすぎたため）。
  return Math.max(1, unit.str + terrainAt(unit.col, unit.row).def);
}

// ---------- 移動 ----------
function computeReachable(unit) {
  const result = new Map();
  if (unit.reserve && !state.reserveFree) return result; // 未投入の予備隊は動けない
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
  if (unit.str <= 0 && unit.alive) {
    unit.alive = false;
    log(`　${sideLabel(unit.side)}の${unit.name} は壊滅した。`);
    if (unit.id === "vytautas") {
      state.vytautasDead = true;
      log("　ヴィータウタス大公が戦死した。リトアニア軍は再集結の要を失った。");
    } else if (unit.id === "wallenrode") {
      log("　大元帥ヴァレンローデが戦死した。騎士団の左翼は指揮官を失った。");
    } else if (unit.id === "lichtenstein") {
      log("　大管区長リヒテンシュタインが戦死した。騎士団の右翼は指揮官を失った。");
    }
  }
}
function retreat(unit, hexes, attacker) {
  for (let i = 0; i < hexes && unit.alive; i++) {
    const options = neighbors(unit.col, unit.row)
      .filter(([c, r]) => !unitAt(c, r) && terrainAt(c, r).cost < 100) // 湖へは退却しない
      .sort((a, b) => distance(b[0], b[1], attacker.col, attacker.row) - distance(a[0], a[1], attacker.col, attacker.row));
    const safe = options.filter(([c, r]) => !inEnemyZoc(c, r, unit.side));
    const pick = (safe.length ? safe : options)[0];
    if (!pick) { applyLoss(unit, 1); log(`　${sideLabel(unit.side)}の${unit.name} は退却できず追加損害。`); continue; }
    unit.col = pick[0]; unit.row = pick[1];
  }
}
function resolveCombat(attacker, defender, ranged) {
  const aStr = attackStrength(attacker);
  const dStr = defenseStrength(defender);
  const ratio = aStr / dStr;
  const die = 1 + Math.floor(Math.random() * 6);
  let [aLoss, dLoss, dRet] = CRT[crtColumn(ratio)][die - 1];
  if (ranged) aLoss = 0; // 砲撃では砲兵隊は損害を受けない
  log(`${ranged ? "💥 砲撃" : "⚔"} ${sideLabel(attacker.side)}・${attacker.name}（${ranged ? "砲撃" : "戦力"}${aStr}）→ ${sideLabel(defender.side)}・${defender.name}（防御${dStr}）比${ratio.toFixed(1)}:1、ダイス${die}：攻-${aLoss === 99 ? "壊滅" : aLoss} 守-${dLoss === 99 ? "壊滅" : dLoss}${dRet ? ` 守退却${dRet}` : ""}`);
  fxCombat(defender, die); // 演出層への通知（見た目のみ。結果には影響しない）
  // 偽装退却説モード：リトアニア軍（スモレンスク旗隊を除く）は退却しながら損害を軽減する
  // （回避退却）。損害を1軽減する代わりに2ヘックス退却する。壊滅結果には適用しない。
  let effDLoss = dLoss;
  let extraRet = 0;
  // 回避退却は、退路のある場合（隣接する敵が1ユニット以下）に限る。
  // 囲まれたリトアニア軍は逃げきれない。
  const adjFoes = state.units.filter(v => v.alive && v.side === attacker.side &&
    distance(defender.col, defender.row, v.col, v.row) === 1).length;
  if (!ranged && dLoss >= 1 && dLoss < 99 && defender.lithuanian &&
      state.mode === "feigned" && !defender.steadfast && adjFoes <= 1) {
    effDLoss = dLoss - 1;
    extraRet = 2;
    log(`　${sideLabel(defender.side)}・${defender.name} は退却しながら損害を軽減した。`);
  }
  // 偽装退却説モード：リトアニア軍（スモレンスク旗隊を除く）は退却結果が出ると1ヘックス余分に退く
  let dRetEff = dRet;
  if (dRet > 0 && defender.lithuanian && state.mode === "feigned" && !defender.steadfast) dRetEff = dRet + 1;
  applyLoss(defender, effDLoss);
  if (defender.alive && (dRetEff + extraRet)) retreat(defender, dRetEff + extraRet, attacker);
  if (aLoss) applyLoss(attacker, aLoss);
  attacker.attacked = true;
  checkReserveAuto();
  checkVictory();
}

// ---------- 総長予備隊 ----------
function releaseReserve(reason) {
  if (state.reserveFree || state.phase === "over") return;
  state.reserveFree = true;
  state.chargeTurn = state.turn;
  log(`⚠ 総長ユンギンゲンが予備隊を投入した（${reason}）。このターンの予備隊は攻撃+1。`);
  sfx("alarm");
  updateStatus();
}
function checkReserveAuto() {
  if (state.reserveFree || state.phase === "over") return;
  // 前線の旗隊が1つでも壊滅したら自動投入
  const frontLost = state.units.some(u => u.side === "teuton" && !u.reserve && !u.alive);
  if (frontLost) { releaseReserve("前線の旗隊が壊滅"); return; }
  // 連合軍が予備隊から2ヘックス以内に迫ったら自動投入
  const reserves = state.units.filter(u => u.alive && u.reserve);
  const near = state.units.some(u => u.alive && u.side === "allied" &&
    reserves.some(r => distance(u.col, u.row, r.col, r.row) <= 2));
  if (near) releaseReserve("敵が予備隊に接近");
}
// 騎士団AIの投入判断（startPhase の騎士団フェイズ開始時に呼ばれる）
function aiReserveDecision() {
  if (state.reserveFree) return;
  const frontLoss = state.units
    .filter(u => u.side === "teuton" && !u.reserve)
    .reduce((sum, u) => sum + (u.alive ? (u.maxStr - u.str) : u.maxStr), 0);
  if (state.turn >= 3 && frontLoss >= 8) { releaseReserve("前線の損害拡大"); return; }
  const reserves = state.units.filter(u => u.alive && u.reserve);
  const near = state.units.some(u => u.alive && u.side === "allied" &&
    reserves.some(r => distance(u.col, u.row, r.col, r.row) <= 5));
  if (state.turn >= 4 && near) releaseReserve("敵主力を迎え撃つ");
}

// ---------- リトアニア軍の再集結（偽装退却説モード） ----------
// 新ターンの連合軍フェイズ開始時に判定する。敵から2ヘックス以上離れた
// リトアニア軍ユニットは戦力1を回復する（上限は初期戦力）。
// 退却しなかったスモレンスク旗隊は再集結の対象にもならない。
// ヴィータウタスが戦死している場合、再集結は行われない。
function doRally() {
  if (state.mode !== "feigned" || state.vytautasDead) return;
  for (const u of state.units) {
    if (!u.alive || !u.lithuanian || u.steadfast || u.str >= u.maxStr) continue;
    let dMin = Infinity;
    for (const v of state.units) {
      if (v.alive && v.side === "teuton") dMin = Math.min(dMin, distance(u.col, u.row, v.col, v.row));
    }
    if (dMin >= 3) {
      u.str += 1;
      log(`↩ ${u.name} は再集結した（戦力 ${u.str} / ${u.maxStr}）。`);
    }
  }
}

// ---------- 勝敗 ----------
function checkVictory() {
  const jm = state.units.find(u => u.id === "jungingen");
  const jg = state.units.find(u => u.id === "jagiello");
  if (jm && !jm.alive) {
    endGame("allied", state.turn <= 6 ? "連合軍の大勝利" : "連合軍の勝利",
      `総長ウルリヒ・フォン・ユンギンゲンは戦死し、ドイツ騎士団軍は崩壊した（ターン${state.turn}）。史実どおり、騎士団の指導層は壊滅的な打撃を受けた。`);
    return true;
  }
  if (jg && !jg.alive) {
    endGame("teuton", state.turn <= 6 ? "騎士団軍の大勝利" : "騎士団軍の勝利",
      `ヴワディスワフ2世ヤギェウォ王が戦死した（ターン${state.turn}）。ポーランド・リトアニア連合軍は総崩れとなった。`);
    return true;
  }
  return false;
}
function destroyedValue(side) {
  // side の軍が失った戦力（壊滅したユニットの初期戦力の合計）
  return state.units.filter(u => u.side === side && !u.alive)
    .reduce((sum, u) => sum + u.maxStr, 0);
}
function villageHolder(v) {
  const u = unitAt(v.col, v.row);
  return u ? u.side : null;
}
function judgeAtEnd() {
  let vpAllied = destroyedValue("teuton");
  let vpTeuton = destroyedValue("allied");
  const details = [];
  for (const v of SCENARIO.villages) {
    if (villageHolder(v) === v.forSide) {
      if (v.forSide === "allied") vpAllied += 5; else vpTeuton += 5;
      details.push(`${v.name}を${sideLabel(v.forSide)}が占領（+5）`);
    }
  }
  const diff = vpAllied - vpTeuton;
  const scoreText = `勝利点：連合軍 ${vpAllied}（騎士団の壊滅 ${destroyedValue("teuton")}）／騎士団軍 ${vpTeuton}（連合軍の壊滅 ${destroyedValue("allied")}）${details.length ? "。" + details.join("、") : ""}。`;
  log(`■ 10ターン終了。${scoreText}`);
  if (diff >= 8) endGame("allied", "連合軍の勝利", `10ターン終了。${scoreText} 騎士団軍は大損害を受けて戦場を維持できなかった。`);
  else if (diff >= 4) endGame("allied", "連合軍の小勝利", `10ターン終了。${scoreText} 連合軍がやや優勢のまま日没を迎えた。`);
  else if (diff <= -8) endGame("teuton", "騎士団軍の勝利", `10ターン終了。${scoreText} 連合軍は大損害を受けて退いた。`);
  else if (diff <= -4) endGame("teuton", "騎士団軍の小勝利", `10ターン終了。${scoreText} 騎士団軍がやや優勢のまま日没を迎えた。`);
  else endGame("draw", "引き分け", `10ターン終了。${scoreText} 両軍とも決定的な打撃を与えられないまま日没となった。`);
}
function endGame(winner, baseTitle, text) {
  if (state.phase === "over") return; // 終了処理は一度だけ
  state.phase = "over";
  const title = winner === "draw"
    ? `引き分け ― ${baseTitle}`
    : `${winner === state.player ? "勝利" : "敗北"} ― ${baseTitle}`;
  document.getElementById("end-title").textContent = title;
  document.getElementById("end-text").textContent = text;
  document.getElementById("end-overlay").classList.remove("hidden");
  sfx(winner === "draw" ? "phase" : winner === state.player ? "win" : "lose");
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
      checkReserveAuto();
    }
    draw();
    if (checkVictory()) { done(); return; }
    setTimeout(step, 350);
  };
  step();
}
function bestAttackTarget(u) {
  const foeSide = enemyOf(u);
  if (u.artillery) {
    // 砲兵は射程2の敵のうち防御の最も低いものを狙う
    const foes = state.units.filter(v => v.alive && v.side === foeSide &&
      distance(u.col, u.row, v.col, v.row) === 2);
    if (!foes.length) return null;
    foes.sort((a, b) => defenseStrength(a) - defenseStrength(b));
    return foes[0];
  }
  const foes = state.units.filter(v => v.alive && v.side === foeSide &&
    distance(u.col, u.row, v.col, v.row) === 1);
  if (!foes.length) return null;
  // 敵の総司令官が隣接していれば最優先で狙う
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
// 目標（ユニットまたは {col,row}）へ近づく移動。防御に利く地形を好み、
// 攻撃位置以外では敵ZOCに留まらず、敵に囲まれる位置を避ける。
function aiMoveToward(u, goal, opts) {
  if (!goal) return;
  opts = opts || {};
  const stopAt = opts.stopAt || 0;
  const dNow = distance(u.col, u.row, goal.col, goal.row);
  if (dNow <= Math.max(1, stopAt)) return; // すでに攻撃位置／停止距離にいる
  const reach = computeReachable(u);
  if (!reach.size) return;
  const adjPenalty = u.hq ? 45 : 12;
  const scoreOf = (c, r) => {
    const dGoal = Math.max(0, distance(c, r, goal.col, goal.row) - stopAt);
    const t = terrainAt(c, r);
    let s = dGoal * 100 + t.cost - t.def * 2;
    if (distance(c, r, goal.col, goal.row) > 1 && inEnemyZoc(c, r, u.side)) s += 15;
    const adj = state.units.filter(v => v.alive && v.side !== u.side &&
      distance(c, r, v.col, v.row) === 1).length;
    s += adj * adjPenalty;
    return s;
  };
  let best = null, bestScore = scoreOf(u.col, u.row);
  for (const k of reach.keys()) {
    const [c, r] = k.split(",").map(Number);
    const s = scoreOf(c, r);
    if (s < bestScore) { bestScore = s; best = [c, r]; }
  }
  if (best) { u.col = best[0]; u.row = best[1]; }
}
function aiActivate(u) {
  if (u.side === "teuton") aiActivateTeuton(u);
  else aiActivateAllied(u);
}

// ---------- 騎士団軍AI ----------
// 前線の旗隊は防御に利く地形（丘陵・森・村）を選びながら前進し、接触を図る。
// すでに防御地形にいて敵が2ヘックス以内にいれば、その場を守る。
// 砲兵隊は射程2を保って射撃する。予備隊は投入されるまで動かず、
// 投入後の総長は最寄りの敵に突撃する（王が4ヘックス以内にいれば王を狙う）。
// 総長は敗北条件そのものなので、戦力が3以下になるとタンネンベルクへ退く。
function aiActivateTeuton(u) {
  if (u.reserve && !state.reserveFree) return; // 未投入の予備隊は動かない
  if (u.artillery) { aiArtillery(u); return; }
  const nf = nearestFoe(u);
  if (u.hq) {
    // 総長は敗北条件そのものなので慎重に扱う。戦力が3以下ではタンネンベルクへ退く。
    if (u.str <= 3) { aiMoveToward(u, { col: 13, row: 1 }); return; }
    const king = state.units.find(v => v.id === "jagiello");
    const goal = (king && king.alive && distance(u.col, u.row, king.col, king.row) <= 4) ? king : nf;
    aiMoveToward(u, goal);
  } else {
    const t = terrainAt(u.col, u.row);
    const holding = nf && distance(u.col, u.row, nf.col, nf.row) <= 2 && t.def > 0;
    if (!holding) {
      let goal = nf;
      // 近衛・マリエンブルク旗隊は、投入後は総長の側近として総長に最も近い敵を狙う
      if ((u.id === "garde" || u.id === "marienburg") && state.reserveFree) {
        const jm = state.units.find(v => v.id === "jungingen");
        if (jm && jm.alive) {
          const foes = state.units.filter(v => v.alive && v.side === "allied");
          foes.sort((a, b) => distance(jm.col, jm.row, a.col, a.row) - distance(jm.col, jm.row, b.col, b.row));
          if (foes.length) goal = foes[0];
        }
      }
      aiMoveToward(u, goal);
    }
  }
  const foe = bestAttackTarget(u);
  if (foe) {
    const ratio = attackStrength(u) / defenseStrength(foe);
    const need = (u.hq && !foe.hq) ? 1.3 : 0.9; // 総長は格下との戦闘で消耗しない
    if (ratio >= need) resolveCombat(u, foe);
  }
}
function aiArtillery(u) {
  const foe = bestAttackTarget(u);
  if (foe) { resolveCombat(u, foe, true); return; }
  const nf = nearestFoe(u);
  if (!nf) return;
  const d = distance(u.col, u.row, nf.col, nf.row);
  if (d === 1) aiMoveToward(u, { col: 7, row: 0 }); // 隣接されたら北へ下がる
  else if (d > 2) aiMoveToward(u, nf, { stopAt: 2 }); // 射程まで近づく
}

// ---------- 連合軍AI ----------
// ポーランド軍は正面から騎士団の前線に圧迫をかけ、クラクフ大旗隊と王室近衛は
// 予備隊投入後に総長を狙う。ヤギェウォ王は敗北条件そのものなので慎重に扱う。
// リトアニア軍は半減すると後退して隊伍を立て直す。偽装退却説モードでは
// 再集結で回復して戦線に戻るが、潰走説モードでは回復しない。
function aiActivateAllied(u) {
  // リトアニア軍の後退（両モード共通）：半減し、敵が迫っていれば後方へ下がる。
  // 偽装退却説モードではその後の再集結で回復するが、潰走説モードでは回復しない。
  if (u.lithuanian && !state.vytautasDead && !u.steadfast &&
      u.str * 2 <= u.maxStr) {
    const nf = nearestFoe(u);
    if (nf && distance(u.col, u.row, nf.col, nf.row) <= 2) {
      const reach = computeReachable(u);
      const score = (c, r) => {
        let dMin = Infinity;
        for (const v of state.units) {
          if (v.alive && v.side === "teuton") dMin = Math.min(dMin, distance(c, r, v.col, v.row));
        }
        return dMin * 100 + r * 2; // 敵から遠く、南（自軍側）寄りを選ぶ
      };
      let best = null, bestScore = score(u.col, u.row);
      for (const k of reach.keys()) {
        const [c, r] = k.split(",").map(Number);
        const s = score(c, r);
        if (s > bestScore) { bestScore = s; best = [c, r]; }
      }
      if (best) {
        u.col = best[0]; u.row = best[1];
        log(state.mode === "feigned"
          ? `↩ ${u.name} は再集結のため後退した。`
          : `↩ ${u.name} は隊伍を立て直すため後退した。`);
      }
      return; // 後退したターンは攻撃しない
    }
  }
  // ヤギェウォ王は敗北条件そのものなので、戦線の後方に留まって指揮する。
  // 敵から2ヘックスの距離を保ち、敵に囲まれそうになるか戦力が2/3以下に
  // なったらグルンワルト村へ退く。
  if (u.hq) {
    const foesNear = state.units.filter(v => v.alive && v.side === "teuton" &&
      distance(u.col, u.row, v.col, v.row) <= 2).length;
    if (u.str * 3 <= u.maxStr * 2 || foesNear >= 2) {
      aiMoveToward(u, { col: 2, row: 10 });
      return;
    }
    aiMoveToward(u, nearestFoe(u), { stopAt: 2 });
    const foe = bestAttackTarget(u);
    if (foe && (foe.hq || attackStrength(u) / defenseStrength(foe) >= 1.5)) resolveCombat(u, foe);
    return;
  }
  let goal = nearestFoe(u);
  if ((u.id === "krakow" || u.id === "royal-guard") && state.reserveFree) {
    const jm = state.units.find(v => v.id === "jungingen");
    if (jm && jm.alive) goal = jm; // 投入された総長予備隊を狙う
  }
  aiMoveToward(u, goal);
  const foe = bestAttackTarget(u);
  if (foe) {
    const ratio = attackStrength(u) / defenseStrength(foe);
    if (ratio >= 0.9) resolveCombat(u, foe);
  }
}

// ---------- ターン進行 ----------
// 1ターンは連合軍フェイズ → 騎士団フェイズ。騎士団フェイズの終了でターンが進む。
function startPhase() {
  log(`— ターン${state.turn} ${sideLabel(state.phase)}フェイズ${state.phase === state.player ? "（あなた）" : "（AI）"} —`);
  sfx("phase");
  if (state.phase === "teuton") {
    if (!state.reserveFree && state.turn >= 5) releaseReserve("総長の決断（時間経過）");
    if (!state.reserveFree && state.player !== "teuton") aiReserveDecision();
    checkReserveAuto();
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
    if (state.phase === "over") { updateStatus(); draw(); return; }
    advancePhase();
  });
}
function advancePhase() {
  state.selected = null;
  state.reachable = new Map();
  if (state.phase === "allied") {
    state.phase = "teuton";
    startPhase();
    return;
  }
  // 騎士団フェイズ終了＝ターン終了
  if (state.turn >= SCENARIO.maxTurns) { judgeAtEnd(); return; }
  state.turn++;
  for (const u of state.units) { u.moved = false; u.attacked = false; }
  state.phase = "allied";
  doRally(); // 新ターンの開始時にリトアニア軍の再集結を判定
  startPhase();
}
function endPhase() {
  if (state.phase !== state.player || state.busy) return;
  advancePhase();
}
function kickoff() {
  // ゲーム開始直後、先手（連合軍）がAIなら自動でそのフェイズを動かす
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
    const tags = [];
    if (u.hq) tags.push("総司令官（壊滅で即時決着）");
    if (u.reserve) tags.push(state.reserveFree ? "予備隊（投入済み）" : "予備隊（未投入：行動不可）");
    if (u.artillery) tags.push("砲兵（射程2の射撃のみ）");
    if (u.lithuanian) tags.push(state.mode === "feigned" ? "リトアニア軍（退却・再集結の対象）" : "リトアニア軍");
    if (u.steadfast) tags.push("退却に動じない");
    el.innerHTML = `<strong>${u.name}</strong>（${sideFull(u.side)}）<br>` +
      `戦力 ${u.str} / ${u.maxStr}（攻撃時 ${attackStrength(u)}・防御時 ${defenseStrength(u)}）<br>` +
      `地形：${t.name}${tags.length ? `／${tags.join("／")}` : ""}` +
      (u.side === state.player && state.phase === state.player ? `<br>移動：${u.moved ? "済" : "可"}／攻撃：${u.attacked ? "済" : "可"}` : "");
  } else if (col !== undefined) {
    const t = terrainAt(col, row);
    el.innerHTML = t.cost >= 100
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
  if (sel && clicked && clicked.side !== state.player && !sel.attacked &&
      !(sel.reserve && !state.reserveFree)) {
    const d = distance(sel.col, sel.row, c, r);
    const canHit = sel.artillery ? d === 2 : d === 1; // 砲兵は射程2のみ
    if (canHit) {
      resolveCombat(sel, clicked, sel.artillery);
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
    checkReserveAuto(); // 接近による予備隊の自動投入を判定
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
function drawVillageDecor(ctx, x, y, c, r) {
  const houses = [[-11, 2, 11, 8], [8, 5, 13, 9], [-2, -8, 10, 7]];
  for (let i = 0; i < houses.length; i++) {
    const hx = x + houses[i][0] + (hash2(c, r, 110 + i) - 0.5) * 3;
    const hy = y + houses[i][1];
    const w = houses[i][2], h = houses[i][3];
    ctx.fillStyle = "#e6d9b8";
    ctx.fillRect(hx - w / 2, hy - h / 2, w, h);
    ctx.strokeStyle = "rgba(80,60,30,0.6)";
    ctx.lineWidth = 0.8;
    ctx.strokeRect(hx - w / 2, hy - h / 2, w, h);
    ctx.beginPath();
    ctx.moveTo(hx - w / 2 - 1.5, hy - h / 2);
    ctx.lineTo(hx, hy - h / 2 - 4.5);
    ctx.lineTo(hx + w / 2 + 1.5, hy - h / 2);
    ctx.closePath();
    ctx.fillStyle = "#8a5a30";
    ctx.fill();
  }
}
function drawLakeDecor(ctx, x, y, c, r) {
  ctx.strokeStyle = "rgba(240,248,255,0.55)";
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 3; i++) {
    const off = (i - 1) * 8 + (hash2(c, r, 120 + i) - 0.5) * 3;
    ctx.beginPath();
    ctx.moveTo(x - 13, y + off);
    ctx.quadraticCurveTo(x - 5, y + off - 3.4, x + 2, y + off);
    ctx.quadraticCurveTo(x + 8, y + off + 3.4, x + 14, y + off);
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

// ---------- 紋章（総司令官カウンター用、Canvas パスで描画） ----------
function drawEmblem(ctx, x, y, side) {
  ctx.beginPath();
  ctx.arc(x, y, 8.6, 0, Math.PI * 2);
  if (side === "teuton") {
    // ドイツ騎士団：白地に黒十字
    ctx.fillStyle = "#f6efdb";
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(50,38,20,0.65)";
    ctx.stroke();
    ctx.fillStyle = "#1e1e22";
    ctx.fillRect(x - 1.6, y - 5.6, 3.2, 11.2);
    ctx.fillRect(x - 5.6, y - 1.6, 11.2, 3.2);
  } else {
    // ポーランド：赤地に白鷲（幾何学的な抽象化）
    ctx.fillStyle = "#a33327";
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(246,239,219,0.8)";
    ctx.stroke();
    ctx.fillStyle = "#f6efdb";
    ctx.beginPath(); // 胴（菱形）
    ctx.moveTo(x, y - 4.6); ctx.lineTo(x + 2.6, y); ctx.lineTo(x, y + 5.2); ctx.lineTo(x - 2.6, y);
    ctx.closePath(); ctx.fill();
    ctx.beginPath(); // 両翼
    ctx.moveTo(x - 2.2, y - 1.4); ctx.lineTo(x - 6.2, y - 4.4); ctx.lineTo(x - 5.4, y + 0.8); ctx.lineTo(x - 2.2, y + 1.2);
    ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x + 2.2, y - 1.4); ctx.lineTo(x + 6.2, y - 4.4); ctx.lineTo(x + 5.4, y + 0.8); ctx.lineTo(x + 2.2, y + 1.2);
    ctx.closePath(); ctx.fill();
    ctx.beginPath(); // 頭
    ctx.arc(x, y - 5.6, 1.5, 0, Math.PI * 2);
    ctx.fill();
  }
}
// 総司令官の軍旗（カウンターの右上に小さく立てる）
function drawStandard(ctx, x, y, side) {
  const px = x + 21, py = y - 20;
  ctx.strokeStyle = "#4a3a20";
  ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.moveTo(px, py + 14); ctx.lineTo(px, py - 8); ctx.stroke();
  if (side === "teuton") {
    ctx.fillStyle = "#f6efdb";
    ctx.fillRect(px, py - 8, 11, 7);
    ctx.strokeStyle = "rgba(50,38,20,0.6)";
    ctx.lineWidth = 0.7;
    ctx.strokeRect(px, py - 8, 11, 7);
    ctx.fillStyle = "#1e1e22";
    ctx.fillRect(px + 4.4, py - 7.4, 2.2, 5.8);
    ctx.fillRect(px + 1.2, py - 5.4, 8.6, 2);
  } else {
    ctx.fillStyle = "#b03a2e";
    ctx.fillRect(px, py - 8, 11, 7);
    ctx.fillStyle = "#f6efdb";
    ctx.beginPath();
    ctx.moveTo(px + 5.5, py - 7); ctx.lineTo(px + 8, py - 4.5); ctx.lineTo(px + 5.5, py - 2); ctx.lineTo(px + 3, py - 4.5);
    ctx.closePath(); ctx.fill();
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
  if (u.side === "allied") { grad.addColorStop(0, "#c0452f"); grad.addColorStop(1, "#93301f"); }
  else { grad.addColorStop(0, "#4a4a52"); grad.addColorStop(1, "#232329"); }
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
  // 紋章（総司令官のみ、左上）
  if (u.hq) drawEmblem(ctx, x - COUNTER_W / 2 + 11, y - COUNTER_H / 2 + 11, u.side);
  // 未投入の予備隊マーク
  if (u.reserve && !state.reserveFree) {
    ctx.fillStyle = "#ffd94a";
    ctx.font = "bold 9px 'Hiragino Kaku Gothic ProN', 'Yu Gothic', sans-serif";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillText("予備", x + COUNTER_W / 2 - 4, y - COUNTER_H / 2 + 6);
    ctx.textAlign = "center";
  }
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
  // 総司令官の軍旗
  if (u.hq) drawStandard(ctx, x, y, u.side);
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
      else if (ch === "v") drawVillageDecor(ctx, x, y, c, r);
      else if (ch === "L") drawLakeDecor(ctx, x, y, c, r);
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
  // 攻撃可能な敵のハイライト（選択中ユニットに隣接する敵軍。砲兵は射程2）
  if (state.selected && state.phase === state.player && state.selected.side === state.player && !state.selected.attacked) {
    const want = state.selected.artillery ? 2 : 1;
    for (const u of state.units) {
      if (!u.alive || u.side === state.player) continue;
      if (distance(state.selected.col, state.selected.row, u.col, u.row) !== want) continue;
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
document.getElementById("release-reserve").addEventListener("click", () => {
  if (state.player !== "teuton" || state.phase !== "teuton" || state.busy) return;
  if (state.reserveFree || state.turn < 2) return;
  releaseReserve("プレイヤーの判断");
  draw();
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
  sfx("tap"); // オンにしたときだけ鳴る（オフにしたときは無音）
});
document.getElementById("sound-check").addEventListener("change", (ev) => {
  try { if (typeof Snd !== "undefined" && Snd) Snd.setOn(ev.target.checked); } catch (e) { /* 音響の失敗は無視する */ }
  refreshSoundUi();
});
document.getElementById("start-game").addEventListener("click", () => {
  state.mode = document.querySelector('input[name="mode"]:checked').value;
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
