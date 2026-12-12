// レスナヤ 1708・戦術級 — 作品固有の関数群（GAME_HOOKS）
// エンジン本体は shared/js/engine.js。ここにはレスナヤ固有の仕組み
// （輜重車列の焼却、両軍の増援到着、スウェーデン軍の弾薬不足、
// 夕暮れと雪、レーヴェンハウプトの撤退決断と夜の崩壊、
// プロポイスクへの退路）だけを置く。
// 設計の正本は docs/lesnaya-1708-tactical-design.md、実装記録は
// DESIGN-NOTES.md。
"use strict";

const ESCAPE_HEXES = SCENARIO.escapeHexes; // 下端のプロポイスクへの街道出口（スウェーデン軍の退路）
const ESCAPE_CAPACITY = 4; // 1ターンに脱出できるスウェーデン軍ユニット数
const CAPTURE_LIMIT_ROW = 16; // 夜の崩壊の捕虜は、この行以北（row<=16＝村の線に残ったまま夜を迎えた）歩兵中隊を数える
const AMMO_TURN = 19; // スウェーデン軍の弾薬不足が始まるターン（17時30分）
const DUSK_TURN = 25; // 夕暮れと雪が始まるターン（19時）
const WITHDRAW_TURN = 21; // 撤退決断が可能になるターン（18時）
const WITHDRAW_LOSS = 10; // 撤退決断の条件（スウェーデン中隊の壊滅数）
const WITHDRAW_FORCED_TURN = 25; // このターンには損害によらず撤退を決断する（夕暮れ）

function isEscapeHex(col, row) {
  return ESCAPE_HEXES.some(([c, r]) => c === col && r === row);
}
/* 退路が塞がっているか（ロシア中隊が出口の上にいる） */
function escapeCutNow() {
  return state.units.some(u => onMap(u) && u.side === "russia" && isCompany(u) && isEscapeHex(u.col, u.row));
}

function tryEscape(unit) {
  if (unit.side !== "sweden") return false;
  if (unit.type === "art") return false; // 砲は河岸に埋没・放棄される（史実どおり全門喪失）
  if (!isEscapeHex(unit.col, unit.row)) return false;
  if (escapeCutNow()) return false;
  if (state.crossings >= ESCAPE_CAPACITY) return false;
  unit.escaped = true;
  unit.alive = false;
  bumpOcc();
  state.crossings++;
  log(`　スウェーデン軍の${unit.name} はプロポイスクへ脱出した（今ターン ${state.crossings}/${ESCAPE_CAPACITY}）。`);
  updateStatus();
  return true;
}

/* ===== 増援の進入（進入位置に最も近い空きマスへ。決定的配置、乱数なし） ===== */
function findEntryHex(u) {
  const ok = (c, r) => c >= 0 && r >= 0 && c < SCENARIO.cols && r < SCENARIO.rows &&
    terrainAt(c, r).cost !== Infinity && !unitAt(c, r);
  if (ok(u.enterCol, u.enterRow)) return { col: u.enterCol, row: u.enterRow };
  for (let rad = 1; rad <= 12; rad++) {
    for (let dc = -rad; dc <= rad; dc++) for (let dr = -rad; dr <= rad; dr++) {
      if (Math.max(Math.abs(dc), Math.abs(dr)) !== rad) continue;
      const c = u.enterCol + dc, r = u.enterRow + dr;
      if (ok(c, r)) return { col: c, row: r };
    }
  }
  return { col: u.enterCol, row: u.enterRow };
}
function enterUnit(u) {
  const spot = findEntryHex(u);
  u.col = spot.col; u.row = spot.row;
  u.alive = true; u.pending = false;
  u.mpLeft = maxMpOf(u);
  bumpOcc();
}
/* 両軍の到着（ターン固定）。スウェーデン軍はプロポイスク派遣隊の
   帰還、ロシア軍はバウアー師団の来援 */
function enterDueUnits(turn) {
  const due = state.units.filter(u => u.pending && u.enterTurn === turn);
  const entered = { sweden: [], russia: [] };
  for (const u of due) {
    enterUnit(u);
    const label = u.bnName || u.name;
    if (!entered[u.side].includes(label)) entered[u.side].push(label);
  }
  for (const name of entered.sweden) log(`　スウェーデン軍 ${name} がプロポイスクから帰還した。`);
  for (const name of entered.russia) log(`　ロシア軍 ${name} が北方から到着した。`);
}

/* ===== 輜重車列の焼却 =====
   ターン開始時に、ロシア中隊が留まっている車両ヘックスは焼却・
   略奪されたものとして記録する。判定は盤面の状態だけから行い、
   乱数は使わない（リプレイで同じ結果になる）。 */
const WAGON_HEXES = (() => {
  const list = [];
  SCENARIO.map.forEach((rowStr, r) => {
    for (let c = 0; c < rowStr.length; c++) if (rowStr[c] === "g") list.push(c + "," + r);
  });
  return list;
})();
function burnWagons() {
  let burned = 0;
  for (const u of state.units) {
    if (!onMap(u) || u.side !== "russia" || !isCompany(u)) continue;
    const k = u.col + "," + u.row;
    if (SCENARIO.map[u.row][u.col] === "g" && !state.burnedWagons.has(k)) {
      state.burnedWagons.add(k);
      burned++;
    }
  }
  if (burned > 0) {
    log(`　ロシア軍が輜重車列の一部を焼き払った（焼却 ${state.burnedWagons.size}／${WAGON_HEXES.length}）。`);
    sfx("alarm");
    updateStatus();
  }
}
/* 焼失した車両の数（記録済みの焼却＋現在ロシア中隊が押さえている分） */
function wagonsDestroyed() {
  let n = state.burnedWagons.size;
  for (const u of state.units) {
    if (!onMap(u) || u.side !== "russia" || !isCompany(u)) continue;
    const k = u.col + "," + u.row;
    if (SCENARIO.map[u.row][u.col] === "g" && !state.burnedWagons.has(k)) n++;
  }
  return n;
}

/* ===== 撤退の向き直し =====
   撤退が始まったら、スウェーデン軍の盤上全ユニットは南
   （プロポイスク、行29の方向＝face 4）を向く。エンジンの移動は
   正面方向への移動を前提に旋回コストを課すため、北を向いたまま
   では退路への移動が滞る。向きの変更は盤面の状態だけで決まり、
   乱数は使わない。onNewTurn で毎ターン適用する。 */
function faceWithdrawalSouth() {
  if (!state.sweWithdrawal) return;
  for (const u of state.units) {
    if (onMap(u) && u.side === "sweden") u.face = 4;
  }
}

/* ===== レーヴェンハウプトの撤退決断 =====
   史実の撤退は総崩れではなく、任務（本軍への合流）と夕暮れによる
   判断だったため、損害によるロシア軍の総崩れ（エンジン標準）とは
   別に、条件を満たせば onNewTurn で決定的に撤退状態へ移す。 */
function sweCompaniesDestroyed() {
  return countSide("sweden", u => !u.alive && !u.pending && isCompany(u) && !u.escaped);
}
function checkWithdrawalDecision() {
  if (state.sweWithdrawal) return;
  const lost = sweCompaniesDestroyed();
  const due = (state.turn >= WITHDRAW_TURN && lost >= WITHDRAW_LOSS) || state.turn >= WITHDRAW_FORCED_TURN;
  if (!due) return;
  state.sweWithdrawal = true;
  log(state.turn >= WITHDRAW_FORCED_TURN && lost < WITHDRAW_LOSS
    ? "　夕暮れが迫り、レーヴェンハウプトは夜間撤退を決断した。軍団は車列と砲を捨て、プロポイスクへ向かう。"
    : "　損害の蓄積と任務を量り、レーヴェンハウプトは夜間撤退を決断した。軍団は車列と砲を捨て、プロポイスクへ向かう。");
  sfx("alarm");
  updateStatus();
}

// ---------- 地形の装飾 ----------
function drawVillageDecor(ctx, x, y, c, r) {
  // 小さな家屋2棟（壁と茶色の屋根。9月末の戦いのため雪は載せない）
  for (let i = 0; i < 2; i++) {
    const hx = x - 11 + i * 13 + hash2(c + i, r, 51) * 3;
    const hy = y - 4 + i * 8;
    ctx.fillStyle = "#a08b62";
    ctx.fillRect(hx, hy, 10, 7);
    ctx.fillStyle = "#7a4a34";
    ctx.beginPath();
    ctx.moveTo(hx - 1.5, hy);
    ctx.lineTo(hx + 5, hy - 5);
    ctx.lineTo(hx + 11.5, hy);
    ctx.closePath();
    ctx.fill();
  }
}

function drawMarshDecor(ctx, x, y, c, r) {
  // 湿地の葦と水たまり
  ctx.strokeStyle = "rgba(84,102,52,0.8)";
  ctx.lineWidth = 1.1;
  for (let i = 0; i < 3; i++) {
    const ox = (hash2(c, r, 40 + i) - 0.5) * 14;
    const oy = (hash2(c, r, 44 + i) - 0.5) * 8;
    ctx.beginPath();
    ctx.moveTo(x + ox, y + oy + 6);
    ctx.lineTo(x + ox + 1, y + oy - 5);
    ctx.stroke();
  }
  ctx.fillStyle = "rgba(125,157,189,0.55)";
  ctx.beginPath(); ctx.ellipse(x + 3, y + 3, 6, 2.6, 0.2, 0, 6.29); ctx.fill();
}

function drawRiverDecor(ctx, x, y, c, r) {
  // 川面の流れと渡河点の石
  ctx.strokeStyle = "rgba(255,255,255,0.35)";
  ctx.lineWidth = 1.4;
  const ph = hash2(c, r, 5) * 6.28;
  for (let i = -1; i <= 1; i++) {
    ctx.beginPath();
    for (let t = 0; t <= 8; t++) {
      const px = x - 13 + t * 3.4, py = y + i * 9 + Math.sin(ph + t * 0.9) * 2.2;
      t === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
    }
    ctx.stroke();
  }
  ctx.fillStyle = "rgba(210,200,170,0.8)";
  for (const [dx, dy] of [[-8, 5], [2, 9], [9, -4], [-3, -8]]) {
    ctx.beginPath(); ctx.ellipse(x + dx, y + dy, 3.2, 2.0, 0.4, 0, 6.29); ctx.fill();
  }
}

function drawWagonDecor(ctx, x, y, c, r) {
  // 輜重の荷車（焼失した車両は黒く焦げた姿で描く）
  const burnt = state.burnedWagons && state.burnedWagons.has(c + "," + r);
  ctx.fillStyle = burnt ? "rgba(52,42,34,0.95)" : "rgba(120,90,50,0.9)";
  ctx.fillRect(x - 11, y - 3, 13, 7);
  ctx.fillStyle = burnt ? "rgba(30,24,20,0.95)" : "rgba(226,214,178,0.95)";
  ctx.beginPath(); ctx.moveTo(x - 12, y - 3); ctx.lineTo(x + 3, y - 3); ctx.lineTo(x - 4, y - 10); ctx.closePath(); ctx.fill();
  ctx.fillStyle = burnt ? "rgba(20,16,14,0.9)" : "rgba(70,52,30,0.9)";
  ctx.beginPath(); ctx.arc(x - 8, y + 6, 2.6, 0, 6.29); ctx.fill();
  ctx.beginPath(); ctx.arc(x + 1, y + 6, 2.6, 0, 6.29); ctx.fill();
  if (burnt) {
    ctx.strokeStyle = "rgba(90,80,70,0.7)";
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(x - 2, y - 8); ctx.lineTo(x + 1, y - 15); ctx.stroke();
  }
}

// ---------- 勝利点 ----------
// ロシア軍の目的は補給車列の破壊と、合流を目指す軍団への打撃。
// スウェーデン軍の目的は車列の保全と、軍団主力を本軍へ届けること。
// 捕虜は夜の崩壊の表現として、撤退が始まった状態で終了時に
// 村の線（行16）以北に残るスウェーデン歩兵中隊だけを数える。
// 村から川の南岸までは夜間行軍を終えたものとして数えない。
// 車両は、日中に焼却された分がロシア軍の得点（×2）。残った車両は、
// 夜間撤退の混乱の中で置き去りにされロシア軍の手に落ちる（×1）が、
// ロシア軍が総崩れしていれば軍団が持ち去ったものとしてスウェーデン
// 軍の得点（×1）になる。
function victoryPoints() {
  const isGen = u => u.type === "gen" || u.general;
  const dead = (side, pred) => countSide(side, u => !u.alive && !u.pending && !u.escaped && pred(u));
  // スウェーデンVP：ロシア歩兵中隊の壊滅×2（飛行軍団の核であり、
  // 近衛を含む歩兵の損害はピョートルにとって最も痛い）＋騎兵中隊の
  // 壊滅×1＋将軍×3＋残った車両＋脱出した歩兵中隊
  const foeInfDead = dead("russia", u => (u.type === "mus" || u.type === "pike") && !isGen(u));
  const foeCavDead = dead("russia", u => u.type === "cav" && !isGen(u));
  const foeCompDead = foeInfDead + foeCavDead;
  const foeGenDead = dead("russia", u => isGen(u));
  const destroyed = wagonsDestroyed();
  const wagonsIntact = WAGON_HEXES.length - destroyed;
  const trainCaptured = (state.sweWithdrawal && !state.collapse) ? wagonsIntact : 0;
  const trainSaved = state.collapse ? wagonsIntact : 0;
  const sweInfEscaped = countSide("sweden", u => u.escaped && (u.type === "mus" || u.type === "pike"));
  // ロシアVP：日中に焼いた車両×2（車列こそが戦役の賞品）＋夜に
  // 鹵獲した車両×1＋スウェーデン中隊の壊滅×1＋スウェーデン将軍の
  // 壊滅×4＋夜の崩壊の捕虜
  const sweCompDead = dead("sweden", u => isCompany(u) && !isGen(u));
  const sweGenDead = dead("sweden", u => isGen(u));
  const captured = state.sweWithdrawal
    ? countSide("sweden", u => onMap(u) && isCompany(u) && isInfantry(u) && !isGen(u) && u.row <= CAPTURE_LIMIT_ROW)
    : 0;
  // 夜間行軍で置き去りにされた砲（史実では大半を埋めて放棄した）
  const abandonedArt = state.sweWithdrawal
    ? countSide("sweden", u => onMap(u) && u.type === "art")
    : 0;
  const sweVP = foeInfDead * 2 + foeCavDead + foeGenDead * 3 + trainSaved + sweInfEscaped;
  const foeVP = destroyed * 2 + trainCaptured + sweCompDead + sweGenDead * 4 + captured + abandonedArt * 2;
  return { sweVP, foeVP, foeCompDead, foeGenDead, destroyed, wagonsIntact, trainCaptured, trainSaved, sweInfEscaped, sweCompDead, sweGenDead, captured, abandonedArt };
}

function judgeByPoints(prefix) {
  const vp = victoryPoints();
  const diff = vp.sweVP - vp.foeVP;
  const detail = `（VP スウェーデン ${vp.sweVP} ― ロシア ${vp.foeVP}。車両は焼失 ${vp.destroyed}・夜の鹵獲 ${vp.trainCaptured}・救出 ${vp.trainSaved}、ロシア中隊壊滅 ${vp.foeCompDead}、スウェーデン中隊壊滅 ${vp.sweCompDead}、捕虜 ${vp.captured}、放棄した砲 ${vp.abandonedArt}、脱出した歩兵 ${vp.sweInfEscaped}）`;
  if (diff >= 20) endGame("sweden", "スウェーデン軍の決定的勝利", `${prefix}飛行軍団は森の中で打ち破られ、車列の大半は守られた。史実とは逆の決着である。${detail}`);
  else if (diff >= 10) endGame("sweden", "スウェーデン軍の勝利", `${prefix}ロシア軍は大きな損害を残して北方へ退き、軍団は車列の多くを保って南下を続けた。${detail}`);
  else if (diff >= 4) endGame("sweden", "スウェーデン軍の辛勝", `${prefix}戦場は保持したが、車列と軍団の損害は小さくない。${detail}`);
  else if (diff > -4) endGame("draw", "引き分け", `${prefix}スウェーデン軍は戦場を保持したが、車列と軍団の損害は重く、ロシア軍も戦果を持ち帰った。${detail}`);
  else if (diff > -10) endGame("russia", "ロシア軍の辛勝", `${prefix}車列の大半は失われ、軍団は損害を抱えて本軍へ向かった。${detail}`);
  else if (diff > -20) endGame("russia", "ロシア軍の勝利", `${prefix}車列は失われ、軍団は半減して本軍へ逃れた。ピョートルが「勝利の母」と呼んだ史実に近い決着である。${detail}`);
  else endGame("russia", "ロシア軍の決定的勝利", `${prefix}車列は全て失われ、軍団は壊滅した。カール12世の遠征はここで潰えた。${detail}`);
}

window.GAME_HOOKS = {
  initState() {
    state.escapeCutNoted = false;
    state.sweWithdrawal = false;
    state.burnedWagons = new Set();
    for (const u of state.units) {
      // 到着部隊は盤外で待機する
      if (u.enterTurn != null) { u.alive = false; u.pending = true; }
    }
  },
  // 防御修正: 湿地と川の中（-1）の無防備さ（泥と流れの中では隊形を
  // 整えにくく、追撃の的になる）。撤退自体による修正は付けない
  defenseAdjust(unit, s) {
    const ch = SCENARIO.map[unit.row] && SCENARIO.map[unit.row][unit.col];
    if (ch === "m" || ch === "f") s -= 1;
    return s;
  },
  // 射撃修正: ターン19以降はスウェーデン銃兵の弾薬不足（-1）、
  // ターン25以降は夕暮れと季節外れの雪で両軍とも-1
  fireAdjust(attacker, s) {
    if (state.turn >= DUSK_TURN) s -= 1;
    if (attacker.side === "sweden" && attacker.type === "mus" && state.turn >= AMMO_TURN) s -= 1;
    return s;
  },
  // 指揮範囲: 騎兵ユニットとして表現した将軍にも将軍の指揮範囲を持たせる
  cmdRadius(u) {
    if (u.general) return cmdRange.gen;
    return null;
  },
  // 騎兵AIの目標選定: ロシア竜騎兵はパイクの戦列へ正面から突っ込まず、
  // まずスウェーデン騎兵を追う（史実でメンシコフの攻撃が騎兵に阻止
  // された経過と、竜騎兵の機動戦の性格の表現）。相手騎兵がいなければ
  // 標準どおり最も近い敵へ向かう。スウェーデン騎兵も標準どおり。
  aiCavTarget(u) {
    if (u.side !== "russia") return nearestFoe(u);
    let best = null, bd = Infinity;
    for (const v of state.units) {
      if (!onMap(v) || v.side !== "sweden" || v.type !== "cav") continue;
      const d = distance(u.col, u.row, v.col, v.row);
      if (d < bd) { bd = d; best = v; }
    }
    return best || nearestFoe(u);
  },
  // 難易度Aの予備大隊の解放：ターン8、またはロシア歩兵が村の北
  // （行13）に達したら解放
  reserveReleased() {
    if (state.turn >= 8) return true;
    return state.units.some(v => onMap(v) && v.side === "russia" && isInfantry(v) && isCompany(v) && v.row >= 13);
  },
  introLogs() {
    log("ゲーム開始。1708年9月28日の13時、レスナヤ。ピョートル大帝自ら率いる飛行軍団が、補給車列を護衛して南下するレーヴェンハウプトの軍団に追いついた。主戦闘は村北の森の中で始まる。");
    log(flipped
      ? "1ヘックス＝1中隊（50m）。盤面はあなたの視点に合わせ180°回転表示で、画面の上が史実の南方（プロポイスク）である。スウェーデン軍（あなた）は下に展開し、ロシア軍は上方にいる。方位は右上の表示を参照。"
      : "1ヘックス＝1中隊（50m）。盤面は史実の方位どおり北を上にして表示し、画面の上が北（ロシア軍の後方と来援方向）である。レスナヤ村と土塁は中央、輜重車列は村の南、レスニャンカ川と湿地はその向こうにある。");
    log("黄の楔がユニットの正面で、正面は楔の先にある2ヘックス。スウェーデン歩兵は大隊（大隊長＋中隊4）で戦い、ゴーポー（Gå på）で突撃できる。湿地と川の中の部隊は無防備になる。");
    log(`指揮範囲の設定は「${cmdRange.label}」（大隊長${cmdRange.bn}／将軍${cmdRange.gen}／総司令官${cmdRange.hq}ヘックス）。指揮官を選ぶと範囲が青く表示される。`);
    log(`AI難易度は「${AI_LEVEL_NAMES[aiLevel(state.player === "sweden" ? "russia" : "sweden")]}」（差は判断の質のみで、戦力・ダイスは変わらない）。`);
    log("プロポイスクへ派遣されたスウェーデン竜騎兵は、ターン10と16に南端から帰還する。ロシア軍はターン13（16時）にバウアー師団の竜騎兵8戦隊が北東から到着し、スウェーデン右翼を圧迫する。");
    log("ターン19（17時30分）以降はスウェーデン銃兵の弾薬が乏しくなり射撃-1、ターン25（19時）以降は夕暮れと季節外れの雪で両軍とも射撃-1になる。ロシア中隊が車両ヘックスに留まると、その車両は焼かれて失われる。");
    log("スウェーデン軍はターン21以降に損害が嵩めば、あるいはターン25には、レーヴェンハウプトが夜間撤退を決断する。撤退後は南端の街道出口から脱出でき（1ターン4ユニットまで、砲は捨てられる）、終了時に村の線（行16）以北に残る歩兵中隊は夜間行軍に取り残されたものとして捕虜に数えられる。");
    log(state.player === "sweden"
      ? "あなたはスウェーデン軍を指揮する。森と土塁で飛行軍団を押し止め、車列を守り抜け。夕暮れが来たら、軍団を川の向こうへ抜けさせることが任務である。レーヴェンハウプトの戦死は即時敗北である。"
      : "あなたはロシア軍を指揮する。森の射撃戦で軍団をすり減らし、バウアー師団の到着で押し切って車列を焼け。車列の喪失こそがこの戦役の勝敗を決める。");
  },
  statusInfo() {
    const v = victoryPoints();
    return {
      weather: state.turn >= DUSK_TURN ? "🌆 夕暮れ・雪（射撃-1）" : "",
      morale: state.sweWithdrawal ? "スウェーデン軍：夜間撤退中" : state.collapse ? "ロシア軍：総崩れ" : (state.shock > 0 ? `ロシア軍の動揺：${state.shock}` : ""),
      escape: (escapeCutNow() ? "プロポイスクへの退路：ロシア軍が押さえている（脱出不可）" : `南端への脱出 今ターン ${state.crossings}/${ESCAPE_CAPACITY}`)
        + `／車両 残${v.wagonsIntact}・失${v.destroyed}／勝利点 瑞 ${v.sweVP} : 露 ${v.foeVP}`,
    };
  },
  // 脱出：下端のプロポイスクへの街道を南へ（スウェーデン軍）。
  // ロシア軍の総崩れ時は北方の本営方向を敗走先にする。
  escape: {
    side: "sweden",
    tryEscape,
    routGoal(u) {
      if (u.side === "russia") return { col: SCENARIO.hqRefuge.col, row: SCENARIO.hqRefuge.row };
      let goal = ESCAPE_HEXES[0], bestD = Infinity;
      for (const [ec, er] of ESCAPE_HEXES) {
        const d = distance(u.col, u.row, ec, er);
        if (d < bestD) { bestD = d; goal = [ec, er]; }
      }
      return { col: goal[0], row: goal[1] };
    },
    infoHint(u) {
      return (u.side === "sweden" && isEscapeHex(u.col, u.row)
        ? `<br>プロポイスクへの街道の出口にいる。フェイズ終了時に枠があれば脱出する（今ターン ${state.crossings}/${ESCAPE_CAPACITY}）。ロシア中隊が出口を押さえている間は脱出できない。砲兵は脱出できない（河岸に埋没・放棄される）。` : "");
    },
  },
  onNewTurn() {
    // 両軍の増援到着
    enterDueUnits(state.turn);
    // 輜重車列の焼却（決定的判定）
    burnWagons();
    // レーヴェンハウプトの撤退決断（決定的判定）
    checkWithdrawalDecision();
    // 撤退中のスウェーデン軍は南を向いて退く
    faceWithdrawalSouth();
  },
  // スウェーデン歩兵が森を抜けてロシア軍の後方（行5以北）に達した
  onBreach() {
    addShock(2, "スウェーデン軍の反撃が森の北へ");
  },
  // 退路が塞がれたことを一度だけ知らせる
  crowdCheck() {
    if (escapeCutNow() && !state.escapeCutNoted) {
      state.escapeCutNoted = true;
      log("　ロシア軍がプロポイスクへの街道の出口を押さえた。スウェーデン軍の退路が絶たれた！");
    }
  },
  // スウェーデン中隊が盤上から消えたら点数判定
  onSweCompaniesGone() {
    judgeByPoints("戦場にスウェーデン軍の中隊は残っていない。");
  },
  // 配色：スウェーデン軍は青、ロシア軍は緑
  unitColors(u) {
    if (u.nation === "swe") return { base: "#26548f", dark: "#16345c", key: "swe", bar0: "#2a63a8", bar1: "#1a3f6e" };
    return { base: "#2f5c3a", dark: "#1d3a24", key: "rus", bar0: "#3a7048", bar1: "#22452b" };
  },
  // 情報欄のイラスト
  unitArtSrc(u) {
    const target = u || state.selected;
    if (!target) return state.player === "russia" ? "images/russian-cavalry.webp" : "images/swedish-cavalry.webp";
    if (target.type === "art") return target.side === "sweden" ? "images/artillery-battery.webp" : "images/russian-artillery.webp";
    if (target.type === "mus" || target.type === "pike") return target.side === "sweden" ? "images/swedish-infantry.webp" : "images/russian-infantry.webp";
    if (target.side === "sweden") return "images/swedish-cavalry.webp";
    return "images/russian-cavalry.webp";
  },
  victoryPoints,
  judgeByPoints,
  // 固有の地形装飾：村落・湿地・川・輜重車列
  drawDecorExtra(ctx, ch, x, y, c, r) {
    if (ch === "V") { drawVillageDecor(ctx, x, y, c, r); return true; }
    if (ch === "m") { drawMarshDecor(ctx, x, y, c, r); return true; }
    if (ch === "f") { drawRiverDecor(ctx, x, y, c, r); return true; }
    if (ch === "g") { drawWagonDecor(ctx, x, y, c, r); return true; }
    return false;
  },
};
