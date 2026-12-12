// マラティツェ 1708・戦術級 — 作品固有の関数群（GAME_HOOKS）
// エンジン本体は shared/js/engine.js。ここにはマラティツェ固有の仕組み
// （夜明けの濃霧、奇襲、湿地の渡渉、スウェーデン軍の増援到着、
// ゴリツィンの撤退決断、ドブロエへの退路）だけを置く。
// 設計の正本は docs/malatitze-1708-tactical-design.md、実装記録は
// DESIGN-NOTES.md。
"use strict";

const ESCAPE_HEXES = SCENARIO.escapeHexes; // 上端のドブロエへの街道出口（ロシア軍の退路）
const ESCAPE_CAPACITY = 3; // 1ターンに脱出できるロシア軍ユニット数
const CAPTURE_LIMIT_ROW = 12; // 総崩れ時、この行以南（row>=12）に残るロシア中隊を捕虜に数える
const WITHDRAW_TURN = 6; // 撤退決断が可能になるターン（増援が戦場に着き始める頃）
const WITHDRAW_LOSS = 5; // 撤退決断の条件（ロシア中隊の壊滅数）
const WITHDRAW_FORCED_TURN = 10; // このターンには損害によらず撤退を決断する

function isEscapeHex(col, row) {
  return ESCAPE_HEXES.some(([c, r]) => c === col && r === row);
}
/* 退路が塞がっているか（スウェーデン中隊が出口の上にいる） */
function escapeCutNow() {
  return state.units.some(u => onMap(u) && u.side === "sweden" && isCompany(u) && isEscapeHex(u.col, u.row));
}

function tryEscape(unit) {
  if (unit.side !== "russia") return false;
  if (unit.type === "art") return false; // 砲兵は置き去りにされる（本作のロシア軍に砲兵はない）
  if (!isEscapeHex(unit.col, unit.row)) return false;
  if (escapeCutNow()) return false;
  if (state.crossings >= ESCAPE_CAPACITY) return false;
  unit.escaped = true;
  unit.alive = false;
  bumpOcc();
  state.crossings++;
  log(`　ロシア軍の${unit.name} はドブロエへ脱出した（今ターン ${state.crossings}/${ESCAPE_CAPACITY}）。`);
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
/* スウェーデン軍の到着（ターン固定） */
function enterDueUnits(turn) {
  const due = state.units.filter(u => u.pending && u.enterTurn === turn);
  const entered = [];
  for (const u of due) {
    enterUnit(u);
    const label = u.bnName || u.name;
    if (!entered.includes(label)) entered.push(label);
  }
  for (const name of entered) log(`　スウェーデン軍 ${name} が本営から到着した。`);
}

/* ===== 濃霧の段階（ターンで決まる。乱数は使わない） =====
   ターン1〜4：濃霧（射撃-2）、ターン5〜6：霧（射撃-1）、ターン7〜：晴れ */
function fogLevel() {
  if (state.turn <= 4) return 2;
  if (state.turn <= 6) return 1;
  return 0;
}

/* ===== 退却の向き直し =====
   総崩れ／撤退が始まったら、ロシア軍の盤上全ユニットは北（ドブロエ、
   行0の方向＝face 1）を向く。エンジンの敗走移動は正面方向への移動を
   前提に旋回コストを課すため、南を向いたままでは湿地の中で身動きが
   取れなくなる。向きの変更は盤面の状態だけで決まり、乱数は使わない。
   onNewTurn で毎ターン適用するため、損害による総崩れ（フェイズ開始時
   に発生）にも翌ターンから追随する。 */
function faceRoutNorth() {
  if (!state.collapse) return;
  for (const u of state.units) {
    if (onMap(u) && u.side === "russia") u.face = 1;
  }
}

/* ===== ゴリツィンの撤退決断 =====
   史実の撤退は総崩れではなく判断によるものだったため、損害による
   総崩れ（エンジン標準）とは別に、条件を満たせば onNewTurn で
   決定的に総崩れ状態へ移す。移行の判定は盤面の状態だけから行い、
   乱数は使わない（リプレイで同じ結果になる）。 */
function foeCompaniesDestroyed() {
  return countSide("russia", u => !u.alive && !u.pending && isCompany(u) && !u.escaped);
}
function checkWithdrawalDecision() {
  if (state.collapse || state.withdrawal) return;
  const lost = foeCompaniesDestroyed();
  const due = (state.turn >= WITHDRAW_TURN && lost >= WITHDRAW_LOSS) || state.turn >= WITHDRAW_FORCED_TURN;
  if (!due) return;
  state.withdrawal = true;
  state.collapse = true;
  log(state.turn >= WITHDRAW_FORCED_TURN && lost < WITHDRAW_LOSS
    ? "　本軍の増援が揃い、ゴリツィンは撤退を決断した。ロシア軍はドブロエへ引き揚げ始める。"
    : "　損害の蓄積を見て、ゴリツィンは撤退を決断した。ロシア軍はドブロエへ引き揚げ始める。");
  sfx("alarm");
  updateStatus();
}

// ---------- 地形の装飾 ----------
function drawVillageDecor(ctx, x, y, c, r) {
  // 小さな家屋2棟（壁と茶色の屋根。8月末の戦いのため雪は載せない）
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

function drawCampDecor(ctx, x, y) {
  // 輜重の荷車と天幕
  ctx.fillStyle = "rgba(120,90,50,0.9)";
  ctx.fillRect(x - 11, y - 3, 13, 7);
  ctx.fillStyle = "rgba(226,214,178,0.95)";
  ctx.beginPath(); ctx.moveTo(x - 12, y - 3); ctx.lineTo(x + 3, y - 3); ctx.lineTo(x - 4, y - 10); ctx.closePath(); ctx.fill();
  ctx.fillStyle = "rgba(70,52,30,0.9)";
  ctx.beginPath(); ctx.arc(x - 8, y + 6, 2.6, 0, 6.29); ctx.fill();
  ctx.beginPath(); ctx.arc(x + 1, y + 6, 2.6, 0, 6.29); ctx.fill();
  ctx.strokeStyle = "rgba(96,74,44,0.85)";
  ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.moveTo(x + 7, y + 8); ctx.lineTo(x + 12, y - 6); ctx.lineTo(x + 17, y + 8); ctx.closePath(); ctx.stroke();
}

// ---------- 勝利点 ----------
// ロシア軍の目的はロース隊の切り離しと損害付与、そして本軍と会戦に
// なる前の離脱。スウェーデン軍の目的はロース隊の救援と戦場の確保。
// 捕虜はシリーズの動的な数え方に倣い、総崩れ（撤退）の時点で盤上に
// 残るロシア中隊のうち、湿地の南（行12以南）に取り残された部隊だけを
// 数える。湿地を渡り終えた部隊はドブロエへ退けたものとして数えない。
function victoryPoints() {
  const isGen = u => u.type === "gen" || u.general;
  const dead = (side, pred) => countSide(side, u => !u.alive && !u.pending && !u.escaped && pred(u));
  // スウェーデンVP：ロシア歩兵中隊の壊滅×2（襲撃隊の核であり、湿地で
  // 足が遅く捕捉されやすい）＋騎兵中隊の壊滅×1＋将軍×3＋捕虜＋戦場確保
  const foeInfDead = dead("russia", u => (u.type === "mus" || u.type === "pike") && !isGen(u));
  const foeCavDead = dead("russia", u => u.type === "cav" && !isGen(u));
  const foeCompDead = foeInfDead + foeCavDead;
  const foeGenDead = dead("russia", u => isGen(u));
  const foeEscaped = countSide("russia", u => u.escaped && (u.type === "mus" || u.type === "pike")); // 脱出の得点は歩兵中隊のみ（湿地を渡って帰るのが難しいのは歩兵。騎兵と指揮官の生還は、捕虜・壊滅にならないことで数える）
  const captured = state.collapse
    ? countSide("russia", u => onMap(u) && isCompany(u) && !isGen(u) && u.row >= CAPTURE_LIMIT_ROW)
    : 0;
  const fieldHeld = countSide("russia", u => onMap(u) && isCompany(u) && u.row >= CAPTURE_LIMIT_ROW) === 0 ? 6 : 0;
  // ロシアVP：ロース隊（前衛）の中隊の壊滅×2（襲撃の本来の標的）＋
  // 本隊の中隊の壊滅×1＋スウェーデン将軍の壊滅×4＋歩兵の脱出＋秩序ある撤退
  const sweVanDead = dead("sweden", u => isCompany(u) && !isGen(u) && u.vanguard);
  const sweCompDead = dead("sweden", u => isCompany(u) && !isGen(u));
  const sweGenDead = dead("sweden", u => isGen(u));
  const orderlyBonus = foeEscaped >= 8 ? 5 : 0; // 秩序ある撤退（歩兵の生還数で判定）
  const sweVP = foeInfDead * 2 + foeCavDead + foeGenDead * 3 + captured + fieldHeld;
  const foeVP = sweVanDead * 2 + (sweCompDead - sweVanDead) + sweGenDead * 4 + foeEscaped + orderlyBonus;
  return { sweVP, foeVP, foeCompDead, foeGenDead, foeEscaped, captured, fieldHeld, sweCompDead, sweGenDead, orderlyBonus };
}

function judgeByPoints(prefix) {
  const vp = victoryPoints();
  const diff = vp.sweVP - vp.foeVP;
  const detail = `（VP スウェーデン ${vp.sweVP} ― ロシア ${vp.foeVP}。ロシア中隊壊滅 ${vp.foeCompDead}、捕虜 ${vp.captured}、脱出 ${vp.foeEscaped}、スウェーデン中隊壊滅 ${vp.sweCompDead}）`;
  if (diff >= 20) endGame("sweden", "スウェーデン軍の決定的勝利", `${prefix}襲撃隊は湿地の南で壊滅し、ロース隊はほぼ無傷で戦場を確保した。${detail}`);
  else if (diff >= 10) endGame("sweden", "スウェーデン軍の勝利", `${prefix}ロシア軍は大きな損害を残してドブロエへ退いた。史実に近い決着である。${detail}`);
  else if (diff >= 4) endGame("sweden", "スウェーデン軍の辛勝", `${prefix}戦場は確保したが、ロース隊の損害も小さくない。${detail}`);
  else if (diff > -4) endGame("draw", "引き分け", `${prefix}ロシア軍はロース隊に打撃を与えて引き揚げ、スウェーデン軍は戦場を保持した。${detail}`);
  else if (diff > -10) endGame("russia", "ロシア軍の辛勝", `${prefix}奇襲は実を結び、ロシア軍は損害以上の戦果を持ち帰った。${detail}`);
  else if (diff > -20) endGame("russia", "ロシア軍の勝利", `${prefix}ロース隊は手ひどく叩かれ、ロシア軍は秩序を保ってドブロエへ帰った。${detail}`);
  else endGame("russia", "ロシア軍の決定的勝利", `${prefix}ロース隊は壊滅し、ピョートルの奇襲は完全な成功を収めた。${detail}`);
}

window.GAME_HOOKS = {
  initState() {
    state.escapeCutNoted = false;
    state.withdrawal = false;
    for (const u of state.units) {
      // 到着部隊は盤外で待機する
      if (u.enterTurn != null) { u.alive = false; u.pending = true; }
      // 夜明けの奇襲：襲撃を受けた2個大隊は隊形の乱れ2、ロース隊の
      // 他の歩兵大隊は乱れ1（宿営の警報と混乱）で始まる
      if (u.surprise) u.disorderTurns = 2;
      else if (u.alarm) u.disorderTurns = 1;
    }
  },
  // 防御修正: 湿地と川の中（-1）の無防備さ（湿地に嵌った部隊は
  // 隊形を整えにくく、追撃の的になる）。撤退決断・総崩れ自体による
  // 修正は付けない（撤退は秩序ある離脱として扱うため）
  defenseAdjust(unit, s) {
    const ch = SCENARIO.map[unit.row] && SCENARIO.map[unit.row][unit.col];
    if (ch === "m" || ch === "f") s -= 1;
    return s;
  },
  // 射撃修正: 夜明けの濃霧。ターン1〜4は両軍とも射撃-2（歩兵・砲兵
  // とも）、ターン5〜6は-1、ターン7に晴れる
  fireAdjust(attacker, s) {
    return s - fogLevel();
  },
  // 指揮範囲: 騎兵ユニットとして表現した将軍にも将軍の指揮範囲を持たせる
  cmdRadius(u) {
    if (u.general) return cmdRange.gen;
    return null;
  },
  // 難易度Aの予備大隊の解放：ターン4、または歩兵が湿地帯の南縁に
  // 達したら解放
  reserveReleased() {
    if (state.turn >= 4) return true;
    return state.units.some(v => onMap(v) && v.side === "sweden" && isInfantry(v) && isCompany(v) && v.row <= SCENARIO.breachRow + 2);
  },
  introLogs() {
    log("ゲーム開始。1708年8月31日の午前7時、マラティツェ。夜の間に湿地を渡ったゴリツィンの攻撃隊が、朝霧の中でロース隊の野営地に襲いかかった。");
    log(flipped
      ? "1ヘックス＝1中隊（50m）。盤面はあなたの視点に合わせ180°回転表示で、画面の上が史実の南方（スウェーデン軍本営）である。ロシア軍（あなた）は下に展開し、スウェーデン軍は上方にいる。方位は右上の表示を参照。"
      : "1ヘックス＝1中隊（50m）。盤面は史実の方位どおり北を上にして表示し、画面の上が北（ドブロエ、ロシア軍の宿営と退路）である。ロシア軍の攻撃隊は湿地を渡り終えてロース隊の野営地（中央右）に迫り、スウェーデン軍本営は下端にある。");
    log("黄の楔がユニットの正面で、正面は楔の先にある2ヘックス。スウェーデン歩兵は大隊（大隊長＋中隊4）で戦い、ゴーポー（Gå på）で突撃できる。湿地と川の中の部隊は無防備になる。");
    log(`指揮範囲の設定は「${cmdRange.label}」（大隊長${cmdRange.bn}／将軍${cmdRange.gen}／総司令官${cmdRange.hq}ヘックス）。指揮官を選ぶと範囲が青く表示される。`);
    log(`AI難易度は「${AI_LEVEL_NAMES[aiLevel(state.player === "sweden" ? "russia" : "sweden")]}」（差は判断の質のみで、戦力・ダイスは変わらない）。`);
    log("霧はターン4まで濃く（射撃-2）、ターン5〜6で薄れ（射撃-1）、ターン7に晴れる。襲撃を受けたロース隊第1・第2大隊は隊形の乱れ2、その他のロース隊歩兵は乱れ1で始まる。ロシア騎兵の半分はまだ湿地の中で遅れている。");
    log("スウェーデン軍の増援は本営からターン2〜6に到着する。ロシア軍はターン6以降、損害が嵩めば（あるいはターン10には）ゴリツィンが撤退を決断し、ドブロエへの退却が始まる。損害による総崩れもありうる。");
    log(state.player === "sweden"
      ? "あなたはスウェーデン軍を指揮する。ロース隊は孤立している。本営からの増援が着くまで野営地を保ち、やがて湿地へ追い返せ。湿地の南に取り残されたロシア軍は捕虜になる。カール12世の戦死は即時敗北である。"
      : "あなたはロシア軍を指揮する。ロース隊にできるだけ大きな損害を与え、本軍との会戦になる前に湿地を渡ってドブロエへ帰れ。脱出した部隊は得点になり、湿地の南に残ると捕虜として数えられる。");
  },
  statusInfo() {
    const v = victoryPoints();
    const fog = fogLevel();
    return {
      weather: fog === 2 ? "🌫 濃霧（射撃-2）" : fog === 1 ? "🌫 霧（射撃-1）" : "",
      morale: state.withdrawal ? "ロシア軍：撤退中" : state.collapse ? "ロシア軍：総崩れ" : (state.shock > 0 ? `ロシア軍の動揺：${state.shock}` : ""),
      escape: (escapeCutNow() ? "ドブロエへの退路：スウェーデン軍が押さえている（脱出不可）" : `上端への脱出 今ターン ${state.crossings}/${ESCAPE_CAPACITY}`)
        + `／勝利点 瑞 ${v.sweVP} : 露 ${v.foeVP}`,
    };
  },
  // 脱出：上端のドブロエへの街道を北へ
  escape: {
    side: "russia",
    tryEscape,
    routGoal(u) {
      let goal = ESCAPE_HEXES[0], bestD = Infinity;
      for (const [ec, er] of ESCAPE_HEXES) {
        const d = distance(u.col, u.row, ec, er);
        if (d < bestD) { bestD = d; goal = [ec, er]; }
      }
      return { col: goal[0], row: goal[1] };
    },
    routBlocked() { return escapeCutNow(); },
    infoHint(u) {
      return (u.side === "russia" && isEscapeHex(u.col, u.row)
        ? `<br>ドブロエへの街道の出口にいる。フェイズ終了時に枠があれば脱出する（今ターン ${state.crossings}/${ESCAPE_CAPACITY}）。スウェーデン中隊が出口を押さえている間は脱出できない。` : "");
    },
  },
  onNewTurn() {
    // スウェーデン軍の増援到着
    enterDueUnits(state.turn);
    // ゴリツィンの撤退決断（決定的判定）
    checkWithdrawalDecision();
    // 総崩れ／撤退中のロシア軍は北を向いて退く
    faceRoutNorth();
  },
  // スウェーデン歩兵が湿地帯（行10以北）に達した
  onBreach() {
    addShock(2, "スウェーデン軍の追撃が湿地帯へ");
  },
  // 退路が塞がれたことを一度だけ知らせる
  crowdCheck() {
    if (escapeCutNow() && !state.escapeCutNoted) {
      state.escapeCutNoted = true;
      addShock(2, "ドブロエへの退路遮断");
      log("　スウェーデン軍がドブロエへの街道の出口を押さえた。ロシア軍の退路が絶たれた！");
    }
  },
  // スウェーデン中隊が盤上から消えたら点数判定
  onSweCompaniesGone() {
    judgeByPoints("戦場にスウェーデン軍の中隊は残っていない。");
  },
  // 配色：スウェーデン軍は青、ロシア軍は緑、コサック／カルムイクは茶
  unitColors(u) {
    if (u.nation === "swe") return { base: "#26548f", dark: "#16345c", key: "swe", bar0: "#2a63a8", bar1: "#1a3f6e" };
    if (u.nation === "cos") return { base: "#8a6d3b", dark: "#5a4525", key: "cos", bar0: "#a5854e", bar1: "#6e552f" };
    return { base: "#2f5c3a", dark: "#1d3a24", key: "rus", bar0: "#3a7048", bar1: "#22452b" };
  },
  // 情報欄のイラスト
  unitArtSrc(u) {
    const target = u || state.selected;
    if (!target) return state.player === "russia" ? "images/russian-cavalry.webp" : "images/swedish-cavalry.webp";
    if (target.type === "art") return "images/artillery-battery.webp";
    if (target.type === "mus" || target.type === "pike") return target.side === "sweden" ? "images/swedish-infantry.webp" : "images/russian-infantry.webp";
    if (target.side === "sweden") return "images/swedish-cavalry.webp";
    return "images/russian-cavalry.webp";
  },
  victoryPoints,
  judgeByPoints,
  // 固有の地形装飾：村落・湿地・川・野営地
  drawDecorExtra(ctx, ch, x, y, c, r) {
    if (ch === "V") { drawVillageDecor(ctx, x, y, c, r); return true; }
    if (ch === "m") { drawMarshDecor(ctx, x, y, c, r); return true; }
    if (ch === "f") { drawRiverDecor(ctx, x, y, c, r); return true; }
    if (ch === "c") { drawCampDecor(ctx, x, y); return true; }
    return false;
  },
};
