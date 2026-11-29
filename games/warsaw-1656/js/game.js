// ワルシャワ 1656 — ヘックスウォーゲームエンジン
// ルール概要:
// - ターン制（連合軍フェイズ → ポーランド軍フェイズ）。全6ターン（3日間×半日）。
// - 移動はダイクストラで到達可能ヘックスを計算（地形コスト＋敵ZOCで停止）。
// - 戦闘は戦力比によるCRT（戦闘結果表）を1d6で解決。損害（戦力減少）と退却。
// - 砲兵は距離2まで射撃できる（距離2の射撃では攻撃側は損害を受けない）。
// - フサリアは最初の攻撃に限り突撃ボーナス+2（槍が折れれば終わる一度きりの威力）。
// - タタール騎兵は ZOC を無視して駆け抜け、攻撃後も移動できる。ただし敵を壊滅
//   させると略奪に逸れて、次の自軍フェイズは行動できない。
// - 第3日（第5〜6ターン）は連合軍の総攻撃で攻撃+1。
// - ポーランド軍ユニットは橋を渡ってワルシャワへ脱出できる（盤外へ退く）。
// - 開始時に指揮する軍（連合軍／ポーランド軍）を選択可能。選ばなかった側はAI。
"use strict";

const HEX_SIZE = 30;
const MARGIN = 36;
const SQRT3 = Math.sqrt(3);

const state = {
  player: "allies", // プレイヤーが指揮する軍（もう一方はAI）
  turn: 1,
  phase: "allies", // "allies" | "poland" | "over"
  units: [],
  selected: null,
  reachable: new Map(), // "col,row" -> cost
  busy: false,
  winner: null,
  log: []
};

// ---------- 座標ユーティリティ（odd-r オフセット座標） ----------
function key(col, row) { return col + "," + row; }
function inBounds(col, row) { return col >= 0 && col < SCENARIO.cols && row >= 0 && row < SCENARIO.rows; }
function terrainChar(col, row) { return SCENARIO.map[row][col]; }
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
  return state.units.find(u => u.alive && !u.escaped && u.col === col && u.row === row) || null;
}
function enemyOf(unit) { return unit.side === "allies" ? "poland" : "allies"; }
function sideLabel(side) { return side === "allies" ? "連合軍" : "ポーランド軍"; }
function inEnemyZoc(col, row, side) {
  const foe = enemyOf({ side });
  return state.units.some(u => u.alive && !u.escaped && u.side === foe && distance(u.col, u.row, col, row) === 1);
}
function isMounted(unit) { return unit.type === "cav" || unit.type === "hussar" || unit.type === "tatar"; }
function onMapCount(side) {
  return state.units.filter(u => u.alive && !u.escaped && u.side === side).length;
}

// ---------- 初期化 ----------
function initGame() {
  state.units = SCENARIO.units.map(u => ({
    ...u, maxStr: u.str, alive: true, escaped: false,
    moved: false, attacked: false, postMoved: false, chargedUsed: false, plundered: false, plunderSit: false
  }));
  state.turn = 1;
  state.phase = "allies";
  state.selected = null;
  state.reachable = new Map();
  state.busy = false;
  state.winner = null;
  state.log = [];
  document.getElementById("log").innerHTML = "";
  log("ゲーム開始。1656年7月28日（新暦）、ワルシャワの戦い。");
  log("連合軍は北からプラガへ迫る。ポーランド軍はプラガと東の開地に布陣し、タタール騎兵が両翼に控える。");
  log(state.player === "allies"
    ? "あなたは連合軍（スウェーデン＝ブランデンブルク）を指揮する。ヤン2世カジミェシュ本陣を壊滅させるか、VPで上回れば勝利。"
    : "あなたはポーランド・リトアニア軍を指揮する。カール10世本隊を壊滅させるか、プラガと橋を守ってVPで上回れば勝利。王が危なくなれば橋を渡ってワルシャワへ脱出させよ。");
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
function isDay3() { return state.turn >= 5; }
function updateStatus() {
  document.getElementById("turn-info").textContent =
    `ターン ${Math.min(state.turn, SCENARIO.maxTurns)} / ${SCENARIO.maxTurns} ― ${SCENARIO.turnLabels[Math.min(state.turn, SCENARIO.maxTurns) - 1]}`;
  document.getElementById("phase-info").textContent =
    state.phase === "over" ? "終了" :
    `${sideLabel(state.phase)}フェイズ（${state.phase === state.player ? "あなた" : "AI"}）`;
  const jan = state.units.find(u => u.id === "jan");
  document.getElementById("event-info").textContent =
    (jan && jan.escaped) ? "ヤン王はワルシャワへ脱出" : (isDay3() && state.phase !== "over" ? "第3日：連合軍総攻撃（攻撃+1）" : "");
  const vp = currentVP();
  document.getElementById("score-info").textContent = `VP 連合軍 ${vp.allies} ― ポーランド ${vp.poland}`;
  document.getElementById("end-phase").disabled = state.busy || state.phase !== state.player;
}

// ---------- VP ----------
function killVP(unit) { return unit.hq ? 3 : 1; }
function currentVP() {
  const vp = { allies: 0, poland: 0 };
  for (const u of state.units) {
    if (!u.alive) vp[enemyOf(u)] += killVP(u); // 壊滅させた側に加点
  }
  const jan = state.units.find(u => u.id === "jan");
  if (jan && jan.escaped) vp.allies += 3; // 王の逃亡
  for (const name of Object.keys(SCENARIO.objectives)) {
    const o = SCENARIO.objectives[name];
    const occ = unitAt(o.col, o.row);
    if (occ) vp[occ.side] += o.vp;
  }
  return vp;
}

// ---------- 戦力計算 ----------
function attackStrength(unit) {
  let s = unit.str;
  if (unit.type === "hussar" && !unit.chargedUsed) s += 2; // フサリアの突撃（初回のみ）
  if (unit.levy) s -= 1; // 貴族徴集騎兵の統制不足
  if (unit.side === "allies" && isDay3()) s += 1; // 第3日の総攻撃
  return Math.max(1, s);
}
function defenseStrength(unit, attacker) {
  let s = unit.str + terrainAt(unit.col, unit.row).def;
  // 連合軍・ポーランド軍を問わず、歩兵は騎兵系の攻撃に対して規律で+1
  if (unit.type === "inf" && attacker && isMounted(attacker)) s += 1;
  // 砲兵は隣接戦闘で攻め込まれると弱い
  if (unit.type === "art" && attacker && distance(attacker.col, attacker.row, unit.col, unit.row) === 1) s -= 1;
  return Math.max(1, s);
}
function attackRange(unit) { return unit.range || 1; }

// ---------- 移動 ----------
function passableFor(unit, col, row) {
  const ch = terrainChar(col, row);
  if (ch === "~") return false; // 川は橋以外渡れない
  if (ch === "C" && unit.side !== "poland") return false; // ワルシャワはポーランド軍の脱出先
  return true;
}
function computeReachable(unit, mpOverride) {
  const mp = (mpOverride !== undefined) ? mpOverride : unit.mp;
  const result = new Map();
  const dist = new Map();
  dist.set(key(unit.col, unit.row), 0);
  const pq = [[0, unit.col, unit.row]];
  while (pq.length) {
    pq.sort((a, b) => a[0] - b[0]);
    const [cost, c, r] = pq.shift();
    if (cost > (dist.get(key(c, r)) ?? Infinity)) continue;
    // 敵ZOCに入ったらそこで停止（開始ヘックスとタタール騎兵を除く）
    const stopped = unit.type !== "tatar" && !(c === unit.col && r === unit.row) && inEnemyZoc(c, r, unit.side);
    if (stopped) continue;
    for (const [nc, nr] of neighbors(c, r)) {
      if (!passableFor(unit, nc, nr)) continue;
      const occ = unitAt(nc, nr);
      if (occ && occ.side !== unit.side) continue; // 敵ユニットのヘックスには入れない
      let step = terrainAt(nc, nr).cost;
      if (unit.type !== "tatar" && inEnemyZoc(nc, nr, unit.side)) step += 2;
      const nCost = cost + step;
      if (nCost > mp) continue;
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
// 移動の適用（ワルシャワへ入れば脱出）
function moveUnitTo(unit, col, row) {
  if (terrainChar(col, row) === "C") {
    unit.escaped = true;
    unit.col = -1; unit.row = -1;
    log(`➤ ${sideLabel(unit.side)}の${unit.name} は橋を渡ってワルシャワへ脱出した。`);
    if (unit.id === "jan") log("ヤン2世カジミェシュは戦場を離れた（連合軍にVP+3）。");
    sfx("move");
    return;
  }
  unit.col = col; unit.row = row;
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
  }
}
function retreat(unit, hexes, attacker) {
  for (let i = 0; i < hexes && unit.alive; i++) {
    const options = neighbors(unit.col, unit.row)
      .filter(([c, r]) => !unitAt(c, r) && terrainChar(c, r) !== "~" && terrainChar(c, r) !== "C")
      .sort((a, b) => distance(b[0], b[1], attacker.col, attacker.row) - distance(a[0], a[1], attacker.col, attacker.row));
    const safe = options.filter(([c, r]) => !inEnemyZoc(c, r, unit.side));
    const pick = (safe.length ? safe : options)[0];
    if (!pick) { applyLoss(unit, 1); log(`　${sideLabel(unit.side)}の${unit.name} は退却できず追加損害。`); continue; }
    unit.col = pick[0]; unit.row = pick[1];
  }
}
function resolveCombat(attacker, defender) {
  const dist = distance(attacker.col, attacker.row, defender.col, defender.row);
  const ranged = dist > 1;
  const aStr = attackStrength(attacker);
  const dStr = defenseStrength(defender, attacker);
  const ratio = aStr / dStr;
  const die = 1 + Math.floor(Math.random() * 6);
  let [aLoss, dLoss, dRet] = CRT[crtColumn(ratio)][die - 1];
  if (ranged) aLoss = 0; // 距離2の砲撃では攻撃側は損害を受けない
  const chargeNote = attacker.type === "hussar" && !attacker.chargedUsed ? "（フサリア突撃）" : "";
  log(`⚔ ${sideLabel(attacker.side)}・${attacker.name}（戦力${aStr}）→ ${sideLabel(defender.side)}・${defender.name}（防御${dStr}）比${ratio.toFixed(1)}:1、ダイス${die}：攻-${aLoss === 99 ? "壊滅" : aLoss} 守-${dLoss === 99 ? "壊滅" : dLoss}${dRet ? ` 守退却${dRet}` : ""}${ranged ? "［砲撃］" : ""}${chargeNote}`);
  fxCombat(defender, die); // 演出層への通知（見た目のみ。結果には影響しない）
  if (attacker.type === "hussar") attacker.chargedUsed = true; // 槍は一度きり
  const defenderDied = dLoss >= 99 || defender.str - dLoss <= 0;
  applyLoss(defender, dLoss);
  if (defender.alive && dRet) retreat(defender, dRet, attacker);
  applyLoss(attacker, aLoss);
  attacker.attacked = true;
  // タタール騎兵は敵を壊滅させると略奪に逸れる（次の自軍フェイズは行動不可）
  if (attacker.type === "tatar" && attacker.alive && defenderDied) {
    attacker.plundered = true;
    log(`　${attacker.name} は獲物を略奪しに散った（次のポーランド軍フェイズは行動できない）。`);
  }
  checkVictory();
}

// ---------- 勝敗 ----------
function checkVictory() {
  if (state.phase === "over") return true;
  const jan = state.units.find(u => u.id === "jan");
  const karl = state.units.find(u => u.id === "karl");
  if (jan && !jan.alive) {
    endGame("allies", state.turn <= 4 ? "連合軍の大勝利" : "連合軍の勝利",
      `ヤン2世カジミェシュは討ち取られた（${SCENARIO.turnLabels[state.turn - 1]}）。ポーランド軍は統制を失い総崩れとなった。`);
    return true;
  }
  if (karl && !karl.alive) {
    endGame("poland", "ポーランド軍の勝利",
      "カール10世グスタフ本隊が壊滅した。スウェーデンのポーランド遠征は王の死とともに潰えた。");
    return true;
  }
  if (onMapCount("poland") <= 3) {
    endGame("allies", "連合軍の大勝利",
      "ポーランド軍は戦場に残る部隊がほとんどなくなり、壊滅した。ワルシャワは連合軍の手に戻った。");
    return true;
  }
  if (onMapCount("allies") <= 3) {
    endGame("poland", "ポーランド軍の大勝利",
      "連合軍は戦場に残る部隊がほとんどなくなり、壊滅した。カール10世の野望はヴィスワ川で挫かれた。");
    return true;
  }
  return false;
}
function judgeAtEnd() {
  const vp = currentVP();
  const diff = vp.allies - vp.poland;
  const detail = `最終VPは連合軍 ${vp.allies} ― ポーランド ${vp.poland}。`;
  if (diff >= 5) endGame("allies", "連合軍の大勝利", `${detail}ポーランド軍は決定的な打撃を受け、ヤン2世はワルシャワを守れなかった。史実と同じく、同盟軍の損害は軽微でポーランド軍の死者は山をなした。`);
  else if (diff >= 2) endGame("allies", "連合軍の勝利", `${detail}3日間の戦いの末、連合軍が戦場を制した。ポーランド軍は橋を渡って退き、ワルシャワは連合軍の手に戻った。`);
  else if (diff <= -5) endGame("poland", "ポーランド軍の大勝利", `${detail}連合軍は大きな損害を受けて退いた。数の力とフサリアの突撃が、規律の軍隊を打ち破った。`);
  else if (diff <= -2) endGame("poland", "ポーランド軍の勝利", `${detail}ポーランド軍はプラガと橋を守り切り、連合軍を押し返した。カール10世のワルシャワ再奪取はならなかった。`);
  else endGame("draw", "引き分け（痛み分け）", `${detail}3日間の激戦は決着がつかず、両軍とも野営地に退いた。ワルシャワの帰趨は後日に持ち越された。`);
}
function endGame(winner, baseTitle, text) {
  state.phase = "over";
  state.winner = winner;
  const title = winner === "draw" ? baseTitle
    : `${winner === state.player ? "勝利" : "敗北"} ― ${baseTitle}`;
  document.getElementById("end-title").textContent = title;
  document.getElementById("end-text").textContent = text;
  document.getElementById("end-overlay").classList.remove("hidden");
  sfx(winner === "draw" ? "phase" : (winner === state.player ? "win" : "lose"));
  log(`■ ${title}：${text}`);
  updateStatus();
  draw();
}

// ---------- AI（両軍共用ドライバ） ----------
function aiTakeTurn(side, done) {
  const actors = state.units.filter(u => u.alive && !u.escaped && u.side === side);
  let i = 0;
  const step = () => {
    if (state.phase === "over") { done(); return; }
    if (i >= actors.length) { done(); return; }
    const u = actors[i++];
    if (u.alive && !u.escaped && !u.plunderSit) {
      const pc = u.col, pr = u.row;
      aiActivate(u);
      if (u.alive && !u.escaped && (u.col !== pc || u.row !== pr)) sfx("step");
    }
    draw();
    if (checkVictory()) { done(); return; }
    setTimeout(step, 350);
  };
  step();
}
function foesOf(u) { return state.units.filter(v => v.alive && !v.escaped && v.side === enemyOf(u)); }
function nearestFoe(u) {
  const foes = foesOf(u);
  if (!foes.length) return null;
  foes.sort((a, b) => distance(u.col, u.row, a.col, a.row) - distance(u.col, u.row, b.col, b.row));
  return foes[0];
}
function bestAttackTarget(u) {
  const range = attackRange(u);
  const foes = foesOf(u).filter(v => distance(u.col, u.row, v.col, v.row) <= range);
  if (!foes.length) return null;
  // 本陣ユニットを最優先で狙う
  const hq = foes.find(v => v.hq);
  if (hq) return hq;
  foes.sort((a, b) => defenseStrength(a, u) - defenseStrength(b, u));
  return foes[0];
}
// 目標ヘックスへ最も近づく到達可能ヘックスへ移動する（scoreFn で微調整）
function aiMoveToward(u, goal, scoreFn) {
  const reach = computeReachable(u);
  let best = null, bestScore = Infinity;
  const cur = scoreFn ? scoreFn(u.col, u.row) : distance(u.col, u.row, goal.col, goal.row) * 100;
  for (const k of reach.keys()) {
    const [c, r] = k.split(",").map(Number);
    const s = scoreFn ? scoreFn(c, r) : distance(c, r, goal.col, goal.row) * 100;
    if (s < bestScore) { bestScore = s; best = [c, r]; }
  }
  if (best && bestScore < cur) { moveUnitTo(u, best[0], best[1]); u.moved = true; return true; }
  return false;
}
function aiTryAttack(u, needRatio) {
  const foe = bestAttackTarget(u);
  if (!foe) return false;
  const need = (u.hq && !foe.hq) ? Math.max(needRatio, 1.2) : needRatio;
  if (attackStrength(u) / defenseStrength(foe, u) >= need) { resolveCombat(u, foe); return true; }
  return false;
}
function aiActivate(u) {
  if (u.side === "allies") aiActivateAllies(u);
  else aiActivatePoland(u);
}

// ---------- 連合軍AI ----------
// 方針: 歩兵と砲兵はプラガ・橋へ直進し、騎兵はポーランド騎兵を捉えてヤン本陣を狙う。
// 砲兵は距離2を保って射撃する。カール王本隊は敗北条件そのものなので慎重に扱う。
function aiActivateAllies(u) {
  if (u.type === "art") {
    if (aiTryAttack(u, 0.8)) return;
    const foe = nearestFoe(u);
    if (foe) {
      aiMoveToward(u, foe, (c, r) => {
        const d = distance(c, r, foe.col, foe.row);
        let s = Math.abs(d - 2) * 100; // 距離2が理想
        const adj = foesOf(u).filter(v => distance(c, r, v.col, v.row) === 1).length;
        s += adj * 30; // 敵に隣接する位置は避ける
        return s;
      });
      aiTryAttack(u, 0.8);
    }
    return;
  }
  // 目標：ヤン本陣がいればそれ、なければプラガ／橋
  const jan = state.units.find(v => v.id === "jan" && v.alive && !v.escaped);
  const goal = (u.type === "cav" && jan) ? jan
    : (nearestFoe(u) || { col: 2, row: 5 });
  const foeNow = bestAttackTarget(u);
  if (!(foeNow && foeNow.hq)) {
    const retreating = u.hq && u.str * 2 <= u.maxStr;
    const g = retreating ? { col: 5, row: 0 } : goal;
    aiMoveToward(u, g, (c, r) => {
      let s = distance(c, r, g.col, g.row) * 100;
      const t = terrainAt(c, r);
      s += t.cost - t.def * 2; // 防御の利く地形を好む
      if (distance(c, r, g.col, g.row) > 1 && inEnemyZoc(c, r, u.side)) s += 15;
      const adj = foesOf(u).filter(v => distance(c, r, v.col, v.row) === 1).length;
      if (u.hq) {
        // 本隊は敗北条件そのもの：敵に隣接する位置、囲まれる位置を強く避ける
        if (adj > 0) s += 800 + adj * 250;
        const near2 = foesOf(u).filter(v => distance(c, r, v.col, v.row) <= 2).length;
        s += near2 * 60;
      } else {
        s += adj * 12;
      }
      return s;
    });
  }
  aiTryAttack(u, 0.9);
}

// ---------- ポーランド軍AI ----------
// 方針: フサリアは突撃ボーナスのあるうちに敵歩兵・騎兵へ突撃する。タタールは
// 両翼から回り込んで連合軍の砲兵と後方を襲う。王国軍はプラガと橋を守る。
// ヤン本陣は危険が迫れば橋を渡ってワルシャワへ脱出する。
function aiActivatePoland(u) {
  if (u.id === "jan") {
    const foes = foesOf(u);
    const minD = foes.length ? Math.min(...foes.map(v => distance(u.col, u.row, v.col, v.row))) : 9;
    const adj = foes.filter(v => distance(u.col, u.row, v.col, v.row) === 1).length;
    // 脱出は最後の手段：重傷・包囲・終盤の危機のときだけ
    const critical = u.str <= 2 || adj >= 2 || (adj >= 1 && state.turn >= 4) || (state.turn >= 5 && minD <= 2);
    if (critical) {
      // 橋（1,5）→ ワルシャワ（0,5）へ。王の脱出を最優先する
      const reach = computeReachable(u);
      if (reach.has(key(0, 5))) { moveUnitTo(u, 0, 5); u.moved = true; return; }
      aiMoveToward(u, { col: 1, row: 5 });
      if (!u.alive || u.escaped) return;
    } else if (minD <= 3) {
      // 危険が近づいたら橋の方向へ下がり、敵との距離を保つ（まだ脱出はしない）
      aiMoveToward(u, { col: 1, row: 5 }, (c, r) => {
        if (c === 0 && r === 5) return Infinity; // ワルシャワ入りは危機のときだけ
        const dmin = foes.length ? Math.min(...foes.map(v => distance(c, r, v.col, v.row))) : 9;
        let s = distance(c, r, 1, 5) * 30 - dmin * 100;
        if (dmin <= 1) s += 500;
        return s;
      });
      if (!u.alive || u.escaped) return;
    }
    aiTryAttack(u, 1.0);
    return;
  }
  if (u.guard) { aiTryAttack(u, 0.9); return; } // プラガ守備隊は動かない
  if (u.id === "pancerni") {
    // 装甲騎兵は王の護衛：ヤン本陣のそばを離れず、近づく敵を迎え撃つ
    const jan = state.units.find(v => v.id === "jan" && v.alive && !v.escaped);
    const anchor = jan || { col: 1, row: 5 };
    if (distance(u.col, u.row, anchor.col, anchor.row) > 1) {
      aiMoveToward(u, anchor, (c, r) => {
        let s = Math.abs(distance(c, r, anchor.col, anchor.row) - 1) * 100;
        const adjFoes = foesOf(u).filter(v => distance(c, r, v.col, v.row) === 1).length;
        s -= adjFoes * 10; // 敵に隣接する位置はむしろ迎撃に好都合
        return s;
      });
    }
    aiTryAttack(u, 0.85);
    return;
  }
  if (u.type === "art") {
    if (aiTryAttack(u, 0.8)) return;
    const foe = nearestFoe(u);
    if (foe) {
      aiMoveToward(u, foe, (c, r) => {
        const d = distance(c, r, foe.col, foe.row);
        let s = Math.abs(d - 2) * 100;
        const adj = foesOf(u).filter(v => distance(c, r, v.col, v.row) === 1).length;
        s += adj * 30;
        s -= terrainAt(c, r).def * 10; // 丘など防御地形を好む
        return s;
      });
      aiTryAttack(u, 0.8);
    }
    return;
  }
  if (u.type === "tatar") {
    // 狙いは連合軍の砲兵、次いでカール王本隊、なければ最も近い敵
    const sparr = state.units.find(v => v.id === "sparr" && v.alive && !v.escaped);
    const karl = state.units.find(v => v.id === "karl" && v.alive && !v.escaped);
    const goal = sparr || karl || nearestFoe(u);
    if (goal) {
      aiMoveToward(u, goal, (c, r) => {
        let s = distance(c, r, goal.col, goal.row) * 100;
        const adj = foesOf(u).filter(v => distance(c, r, v.col, v.row) === 1).length;
        s += adj * 10;
        return s;
      });
    }
    const attacked = aiTryAttack(u, 0.8);
    // 攻撃後も移動できる：敵から離れて身をかわす
    if (attacked && u.alive && !u.escaped) {
      const reach = computeReachable(u, 6);
      let best = null, bestScore = -Infinity;
      for (const k of reach.keys()) {
        const [c, r] = k.split(",").map(Number);
        const foe = nearestFoe({ col: c, row: r, side: u.side });
        const d = foe ? distance(c, r, foe.col, foe.row) : 9;
        if (d > bestScore) { bestScore = d; best = [c, r]; }
      }
      if (best && (best[0] !== u.col || best[1] !== u.row)) { moveUnitTo(u, best[0], best[1]); }
    }
    return;
  }
  // フサリア・騎兵・歩兵：最も近い敵へ進み、好機に攻撃する
  // ただしポーランド歩兵はプラガと王の守りを離れない（敵が遠ければ前進しない）
  const foeNow = bestAttackTarget(u);
  if (!(foeNow && foeNow.hq)) {
    const goal = nearestFoe(u) || { col: 2, row: 5 };
    const holdPosition = u.type === "inf" && u.side === "poland" &&
      distance(u.col, u.row, goal.col, goal.row) > 6;
    if (!holdPosition) aiMoveToward(u, goal, (c, r) => {
      let s = distance(c, r, goal.col, goal.row) * 100;
      const t = terrainAt(c, r);
      s += t.cost - t.def * 2;
      if (distance(c, r, goal.col, goal.row) > 1 && inEnemyZoc(c, r, u.side)) s += 15;
      return s;
    });
  }
  const need = u.type === "hussar" && !u.chargedUsed ? 0.85 : 0.9;
  aiTryAttack(u, need);
}

// ---------- ターン進行 ----------
// 1ターン = 連合軍フェイズ → ポーランド軍フェイズ。ポーランド軍フェイズの
// 終了でターンが進む。プレイヤーの軍は入力待ち、AIの軍は自動で動く。
function startPhase() {
  // 略奪中のタタールはこのフェイズ行動できない
  if (state.phase === "poland") {
    for (const u of state.units) {
      if (u.alive && !u.escaped && u.plundered) {
        u.plundered = false;
        u.plunderSit = true;
        u.moved = true; u.attacked = true;
      }
    }
  }
  log(`— ${SCENARIO.turnLabels[state.turn - 1]} ${sideLabel(state.phase)}フェイズ${state.phase === state.player ? "（あなた）" : "（AI）"} —`);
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
  if (state.phase === "allies") {
    state.phase = "poland";
    startPhase();
    return;
  }
  // ポーランド軍フェイズ終了＝ターン終了
  if (checkVictory()) return;
  if (state.turn >= SCENARIO.maxTurns) { judgeAtEnd(); return; }
  state.turn++;
  for (const u of state.units) { u.moved = false; u.attacked = false; u.postMoved = false; u.plunderSit = false; }
  state.phase = "allies";
  if (state.turn === 5) log("第3日。連合軍は総攻撃に移る（攻撃+1）。シュパルが砲兵と選抜歩兵をもって森へ突入する。");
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
function traitText(u) {
  const traits = [];
  if (u.type === "hussar") traits.push(u.chargedUsed ? "突撃は使用済み（槍なし）" : "突撃ボーナス+2（初回攻撃のみ）");
  if (u.type === "tatar") traits.push("ZOC無視／攻撃後も移動可／敵を壊滅させると次フェイズ略奪で行動不可");
  if (u.type === "art") traits.push(`射程${attackRange(u)}／距離2の射撃では損害なし／隣接戦闘で防御-1`);
  if (u.type === "inf") traits.push("騎兵系の攻撃に対して防御+1（規律）");
  if (u.levy) traits.push("攻撃-1（統制不足）");
  if (u.plunderSit) traits.push("略奪中で行動できない");
  else if (u.plundered) traits.push("略奪中（次フェイズ行動不可）");
  return traits.length ? `<br>特性：${traits.join("、")}` : "";
}
function showUnitInfo(u, col, row) {
  const el = document.getElementById("unit-detail");
  if (u) {
    const t = terrainAt(u.col, u.row);
    const fc = FACTIONS[u.faction];
    el.innerHTML = `<strong>${u.name}</strong>（${sideLabel(u.side)}・${fc.name}・${TYPE_MARKS[u.type]}）<br>` +
      `戦力 ${u.str} / ${u.maxStr}（攻撃時 ${attackStrength(u)}・防御時 ${defenseStrength(u, null)}）<br>` +
      `地形：${t.name}` + traitText(u) +
      (u.side === state.player && state.phase === state.player ? `<br>移動：${u.moved ? "済" : "可"}／攻撃：${u.attacked ? "済" : "可"}` : "");
  } else if (col !== undefined) {
    const t = terrainAt(col, row);
    el.innerHTML = `地形：${t.name}（移動コスト ${t.cost === Infinity ? "進入不可" : t.cost}、防御ボーナス +${t.def}）`;
  }
}
// そのユニットがこの時点で移動に使える到達可能範囲（なければ null）
function movableRange(u) {
  if (!u.alive || u.escaped || u.plunderSit) return null;
  if (!u.moved && !u.attacked) return computeReachable(u); // 通常の移動
  if (u.type === "tatar" && u.attacked && !u.postMoved) return computeReachable(u, 6); // 攻撃後の離脱移動
  return null;
}
function onTap(ev) {
  if (state.phase !== state.player || state.busy) return;
  const hex = hexFromEvent(ev);
  if (!hex) return;
  const [c, r] = hex;
  const clicked = unitAt(c, r);
  const sel = state.selected;
  if (sel && clicked && clicked.side !== state.player && !sel.attacked && !sel.plunderSit &&
      distance(sel.col, sel.row, c, r) <= attackRange(sel) && distance(sel.col, sel.row, c, r) >= 1) {
    resolveCombat(sel, clicked);
    state.selected = sel.alive && !sel.escaped ? sel : null;
    const mr = state.selected ? movableRange(state.selected) : null;
    state.reachable = mr || new Map();
    if (state.selected) showUnitInfo(state.selected);
    updateStatus();
    draw();
    return;
  }
  if (sel && !clicked && state.reachable.has(key(c, r))) {
    const postAttackMove = sel.attacked; // 攻撃後の移動はタタールの離脱移動のみ到達範囲が出る
    moveUnitTo(sel, c, r);
    if (sel.escaped) { state.selected = null; state.reachable = new Map(); showUnitInfo(null); }
    else {
      if (postAttackMove) sel.postMoved = true; else sel.moved = true;
      sfx("move");
      state.reachable = new Map();
      showUnitInfo(sel);
    }
    updateStatus();
    draw();
    return;
  }
  if (clicked && clicked.side === state.player) {
    state.selected = clicked;
    sfx("tap");
    state.reachable = movableRange(clicked) || new Map();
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
// 追随させる。戦闘演出は resolveCombat から fxCombat() で通知を受けるだけ。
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
  const mounds = [[-10, 4, 15], [9, 6, 12], [-1, -6, 10]];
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
  const spots = [[-11, -4], [10, -9], [1, 7], [-3, -12]];
  for (let i = 0; i < spots.length; i++) {
    const px = x + spots[i][0] + (hash2(c, r, 30 + i) - 0.5) * 5;
    const py = y + spots[i][1] + (hash2(c, r, 40 + i) - 0.5) * 4;
    drawTree(ctx, px, py, 0.85 + hash2(c, r, 50 + i) * 0.3);
  }
}
function drawPlainDecor(ctx, x, y, c, r) {
  ctx.strokeStyle = "rgba(110,95,40,0.35)";
  ctx.lineWidth = 1;
  for (let i = 0; i < 3; i++) {
    const px = x + (hash2(c, r, 70 + i) - 0.5) * 30;
    const py = y + (hash2(c, r, 80 + i) - 0.5) * 22;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px - 1.6, py - 4);
    ctx.moveTo(px + 1.8, py);
    ctx.lineTo(px + 3, py - 3.6);
    ctx.stroke();
  }
}
function drawRiverDecor(ctx, x, y, c, r) {
  ctx.strokeStyle = "rgba(240,248,255,0.55)";
  ctx.lineWidth = 1.3;
  for (let i = 0; i < 3; i++) {
    const off = (i - 1) * 8 + (hash2(c, r, 60 + i) - 0.5) * 3;
    ctx.beginPath();
    ctx.moveTo(x - 13, y + off);
    ctx.quadraticCurveTo(x, y + off - 4, x + 13, y + off);
    ctx.stroke();
  }
}
function drawMarshDecor(ctx, x, y, c, r) {
  ctx.strokeStyle = "rgba(70,95,50,0.6)";
  ctx.lineWidth = 1.1;
  for (let i = 0; i < 4; i++) {
    const px = x + (hash2(c, r, 15 + i) - 0.5) * 26;
    const py = y + (hash2(c, r, 25 + i) - 0.5) * 16 + 4;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.quadraticCurveTo(px - 1.5, py - 6, px - 3, py - 8);
    ctx.moveTo(px + 2, py);
    ctx.quadraticCurveTo(px + 3, py - 5, px + 5, py - 7);
    ctx.stroke();
  }
  ctx.fillStyle = "rgba(90,120,150,0.25)";
  ctx.beginPath();
  ctx.ellipse(x, y + 5, 13, 4.5, 0, 0, Math.PI * 2);
  ctx.fill();
}
function drawSandDecor(ctx, x, y, c, r) {
  ctx.fillStyle = "rgba(150,120,60,0.4)";
  for (let i = 0; i < 7; i++) {
    const px = x + (hash2(c, r, 35 + i) - 0.5) * 28;
    const py = y + (hash2(c, r, 45 + i) - 0.5) * 20;
    ctx.beginPath();
    ctx.arc(px, py, 1.3, 0, Math.PI * 2);
    ctx.fill();
  }
}
function drawTownIcon(ctx, x, y, isCity) {
  ctx.save();
  ctx.translate(x, y - 8);
  // 家並み
  ctx.fillStyle = "#8a6d4a";
  ctx.fillRect(-13, 0, 9, 7);
  ctx.fillRect(3, -1, 10, 8);
  ctx.fillStyle = "#6d4a2e";
  ctx.beginPath();
  ctx.moveTo(-14, 0); ctx.lineTo(-8.5, -5); ctx.lineTo(-3, 0); ctx.closePath(); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(2, -1); ctx.lineTo(8, -6); ctx.lineTo(14, -1); ctx.closePath(); ctx.fill();
  if (isCity) {
    // 城壁と塔（ワルシャワ）
    ctx.fillStyle = "#7d7466";
    ctx.fillRect(-14, 6, 28, 3);
    ctx.fillRect(-3, -12, 6, 12);
    ctx.fillStyle = "#4c4438";
    ctx.beginPath();
    ctx.moveTo(-5, -12); ctx.lineTo(0, -17); ctx.lineTo(5, -12); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}
function drawBridgeDecor(ctx, x, y) {
  // 船橋：板と樽を横向きに描く
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = "#9a7648";
  ctx.fillRect(-16, -5, 32, 10);
  ctx.strokeStyle = "rgba(70,50,25,0.7)";
  ctx.lineWidth = 1;
  for (let i = -3; i <= 3; i++) {
    ctx.beginPath(); ctx.moveTo(i * 4.5, -5); ctx.lineTo(i * 4.5, 5); ctx.stroke();
  }
  ctx.fillStyle = "rgba(90,65,35,0.8)";
  for (let i = -1; i <= 1; i++) {
    ctx.beginPath(); ctx.arc(i * 11, 8, 2.6, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

// ---------- ユニットカウンター ----------
const COUNTER_W = 50, COUNTER_H = 40;
function drawUnit(ctx, u, now) {
  let rp = renderPos.get(u.id);
  if (!rp) {
    const ctr = center(u.col, u.row);
    rp = { x: ctr.x, y: ctr.y };
    renderPos.set(u.id, rp);
  }
  const x = rp.x, y = rp.y;
  const fc = FACTIONS[u.faction];
  const done = state.phase === state.player && u.side === state.player && u.attacked;
  ctx.save();
  ctx.globalAlpha = done ? 0.55 : 1;
  // 影
  roundRectPath(ctx, x - COUNTER_W / 2 + 2, y - COUNTER_H / 2 + 3, COUNTER_W, COUNTER_H, 6);
  ctx.fillStyle = "rgba(46,32,12,0.3)";
  ctx.fill();
  // 本体（陣営色の縦グラデーション）
  const grad = ctx.createLinearGradient(x, y - COUNTER_H / 2, x, y + COUNTER_H / 2);
  grad.addColorStop(0, fc.top);
  grad.addColorStop(1, fc.bottom);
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
  // フサリアの翼（背負い翼を弧で表現）
  if (u.type === "hussar") {
    ctx.strokeStyle = u.chargedUsed ? "rgba(240,230,200,0.4)" : "rgba(250,244,220,0.95)";
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.arc(x + COUNTER_W / 2 - 4 - i * 2.5, y - 2, 9 - i * 1.6, -1.25, 0.55);
      ctx.stroke();
    }
  }
  // 兵科マーク（左上の丸）
  ctx.beginPath();
  ctx.arc(x - COUNTER_W / 2 + 10, y - COUNTER_H / 2 + 10, 7.6, 0, Math.PI * 2);
  ctx.fillStyle = u.hq ? "#f2c230" : "#f6efdb";
  ctx.fill();
  ctx.lineWidth = 0.8;
  ctx.strokeStyle = "rgba(50,38,20,0.65)";
  ctx.stroke();
  ctx.fillStyle = "#3a2c14";
  ctx.font = "bold 10px 'Hiragino Kaku Gothic ProN', 'Yu Gothic', sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(u.hq ? "王" : TYPE_MARKS[u.type], x - COUNTER_W / 2 + 10, y - COUNTER_H / 2 + 10.5);
  // 指揮官名
  ctx.fillStyle = "#fff8ea";
  ctx.font = "bold 11px 'Hiragino Kaku Gothic ProN', 'Yu Gothic', sans-serif";
  ctx.fillText(u.short, x + 5, y - 7);
  // 戦力・移動力
  ctx.font = "bold 10px sans-serif";
  ctx.textAlign = "left";
  ctx.fillStyle = "rgba(255,248,234,0.95)";
  ctx.fillText("戦" + u.str, x - COUNTER_W / 2 + 5, y + 10);
  ctx.textAlign = "right";
  ctx.fillStyle = "rgba(255,248,234,0.75)";
  ctx.fillText("移" + u.mp, x + COUNTER_W / 2 - 5, y + 10);
  ctx.textAlign = "center";
  // 略奪中バッジ
  if (u.plundered || u.plunderSit) {
    ctx.beginPath();
    ctx.arc(x + COUNTER_W / 2 - 8, y + COUNTER_H / 2 - 8, 7, 0, Math.PI * 2);
    ctx.fillStyle = "#e8a020";
    ctx.fill();
    ctx.fillStyle = "#3a2c14";
    ctx.font = "bold 9px sans-serif";
    ctx.fillText("略", x + COUNTER_W / 2 - 8, y + COUNTER_H / 2 - 7.5);
  }
  // ステップロス：彩度を落とし、ひびを入れる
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
      ctx.arc(f.x, f.y, 8 + p * 32, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255,214,90,${0.85 * (1 - p)})`;
      ctx.lineWidth = 3.5 * (1 - p) + 0.5;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(f.x, f.y, 18 * (1 - p) + 4, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255,240,180,${0.35 * (1 - p)})`;
      ctx.fill();
    }
    const pop = age < 130 ? 0.55 + 0.45 * (age / 130) : 1;
    const fade = age > 1050 ? Math.max(0, 1 - (age - 1050) / 350) : 1;
    const s = 28 * pop;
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
  const f = 1 - Math.exp(-dt / 85);
  for (const u of state.units) {
    if (u.escaped || u.col < 0) continue;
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
      else if (ch === "~") drawRiverDecor(ctx, x, y, c, r);
      else if (ch === "m") drawMarshDecor(ctx, x, y, c, r);
      else if (ch === "s") drawSandDecor(ctx, x, y, c, r);
      else if (ch === "P" || ch === "v") drawTownIcon(ctx, x, y, false);
      else if (ch === "C") drawTownIcon(ctx, x, y, true);
      else if (ch === "b") drawBridgeDecor(ctx, x, y);
      else if (ch === ".") drawPlainDecor(ctx, x, y, c, r);
    }
  }
  // 移動可能ヘックス
  if (state.selected && state.phase === state.player) {
    for (const k of state.reachable.keys()) {
      const [c, r] = k.split(",").map(Number);
      const { x, y } = center(c, r);
      hexPath(ctx, x, y, HEX_SIZE - 2.5);
      ctx.fillStyle = terrainChar(c, r) === "C" ? "rgba(255,180,120,0.5)" : "rgba(255,244,196,0.42)";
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
  // 地名
  ctx.font = "bold 11px 'Hiragino Mincho ProN', 'Yu Mincho', serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  for (const lb of SCENARIO.labels) {
    const { x, y } = center(lb.col, lb.row);
    const ty = y + HEX_SIZE - 3;
    ctx.lineWidth = 3.4;
    ctx.strokeStyle = "rgba(246,239,219,0.92)";
    ctx.strokeText(lb.text, x, ty);
    ctx.fillStyle = "rgba(52,40,18,0.92)";
    ctx.fillText(lb.text, x, ty);
  }
  // 攻撃可能な敵のハイライト
  if (state.selected && state.phase === state.player && state.selected.side === state.player && !state.selected.attacked) {
    for (const u of state.units) {
      if (!u.alive || u.escaped || u.side === state.player) continue;
      const d = distance(state.selected.col, state.selected.row, u.col, u.row);
      if (d < 1 || d > attackRange(state.selected)) continue;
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
    if (!u.alive || u.escaped) continue;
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
