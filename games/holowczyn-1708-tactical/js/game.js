// ホロフチン 1708・戦術級 — 作品固有の関数群（GAME_HOOKS）
// エンジン本体は shared/js/engine.js。ここにはホロフチン固有の仕組み
// （雨天、夜明けの強襲、ヴァビチ川と湿地の渡河、築城線、分散した
// 宿営と連携の失敗＝両翼の活性化制、シュクロフ街道への退路）だけを置く。
// 設計の正本は docs/holowczyn-1708-tactical-design.md、実装記録は
// DESIGN-NOTES.md。
"use strict";

const ESCAPE_HEXES = SCENARIO.escapeHexes; // 上端のシュクロフ街道出口（ロシア軍の退路）
const ESCAPE_CAPACITY = 3; // 1ターンに脱出できるロシア軍ユニット数
const CAPTURE_SAFE_ROW = 2; // 総崩れ時、この行まで退いた部隊は捕虜に数えない

function isEscapeHex(col, row) {
  return ESCAPE_HEXES.some(([c, r]) => c === col && r === row);
}
/* 退路が塞がっているか（スウェーデン中隊が出口の上にいる） */
function escapeCutNow() {
  return state.units.some(u => onMap(u) && u.side === "sweden" && isCompany(u) && isEscapeHex(u.col, u.row));
}

function tryEscape(unit) {
  if (unit.side !== "russia") return false;
  if (unit.type !== "mus" && unit.type !== "pike" && unit.type !== "cav") return false;
  if (!isEscapeHex(unit.col, unit.row)) return false;
  if (escapeCutNow()) return false;
  if (state.crossings >= ESCAPE_CAPACITY) return false;
  unit.escaped = true;
  unit.alive = false;
  bumpOcc();
  state.crossings++;
  log(`　ロシア軍の${unit.name} はシュクロフ方面へ脱出した（今ターン ${state.crossings}/${ESCAPE_CAPACITY}）。`);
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
  for (const name of entered) log(`　スウェーデン軍 ${name} が南の街道から到着した。`);
}

/* ===== 分散した宿営と連携の失敗（ロシア両翼の活性化制） =====
   シェレメーテフ翼とゴルツ翼は不活性の状態で始まる。ターン4以降の
   毎ターン、活性化判定（d10＋経過補正。ゴルツは-2）に成功するか、
   スウェーデン軍が陣地へ迫る／砲台が損害を受けると活性化し、
   以後は1ターンに1グループずつ到着する。史実でシェレメーテフが
   なかなか動かず、ゴルツとの連携も取れなかった姿の再現。 */
function wingState(wing) { return state.hol[wing]; }
function activateWing(wing, reason) {
  const W = wingState(wing);
  if (W.active) return;
  W.active = true;
  // 活性化の瞬間、その翼の盤上ユニットは警報に慌てる（隊形の乱れ+1）
  for (const u of state.units) {
    if (!onMap(u) || u.side !== "russia") continue;
    const isWingUnit = wing === "sher"
      ? (u.type === "art" && u.col >= 19)
      : (u.holdWing === "goltz");
    if (isWingUnit) addDisorder(u, 1);
  }
  log(wing === "sher"
    ? `　シェレメーテフは${reason}、ついに自軍の前進を命じた。北の陣地からロシア軍の増援が動き始める。`
    : `　ゴルツの竜騎兵が${reason}、馬に飛び乗った。南からロシア騎兵が到着し始める。`);
  updateStatus();
}
function enterNextGroup(wing) {
  const W = wingState(wing);
  if (W.nextGroup > W.maxGroup) return;
  const due = state.units.filter(u => u.pending && u.wing === wing && u.enterGroup === W.nextGroup);
  if (!due.length) { W.nextGroup++; return; }
  const names = [];
  for (const u of due) {
    enterUnit(u);
    const label = u.bnName || u.name;
    if (!names.includes(label)) names.push(label);
  }
  log(wing === "sher"
    ? `　シェレメーテフ翼の増援が北から到着した：${names.join("、")}。`
    : `　ゴルツ翼の増援が南から到着した：${names.join("、")}。`);
  W.nextGroup++;
  W.lastEntry = state.turn;
}
function activationTick() {
  for (const wing of ["sher", "goltz"]) {
    const W = wingState(wing);
    if (!W.active) {
      let act = false, reason = "";
      if (wing === "sher" && state.turn >= 14) {
        act = true; reason = "戦況の悪化を受けて";
      } else if (state.turn >= 4) {
        const roll = 1 + GameRNG.int(10) + (state.turn - 4) + (wing === "goltz" ? -2 : 0);
        if (roll >= 10) { act = true; reason = "伝令を受けて"; }
      }
      if (act) activateWing(wing, reason);
    }
    if (W.active && W.nextGroup <= W.maxGroup && state.turn > W.lastEntry) enterNextGroup(wing);
  }
}
/* 接近による自動活性化（戦闘解決のたびに確認する） */
function checkProximityActivation() {
  if (!wingState("sher").active) {
    const battery = state.units.find(u => u.side === "russia" && u.type === "art" && u.col >= 19);
    const batteryHit = battery && (!battery.alive || battery.str < battery.maxStr);
    const sweNear = state.units.some(u => onMap(u) && u.side === "sweden" && isCompany(u) &&
      distance(u.col, u.row, 24, 12) <= 6);
    if (batteryHit) activateWing("sher", "砲台への攻撃を受けて");
    else if (sweNear) activateWing("sher", "スウェーデン軍の接近を前にして");
  }
  if (!wingState("goltz").active) {
    const sweNear = state.units.some(u => onMap(u) && u.side === "sweden" && isCompany(u) &&
      distance(u.col, u.row, 0, 11) <= 5);
    if (sweNear) activateWing("goltz", "スウェーデン軍の接近を前にして");
  }
}

// ---------- 地形の装飾 ----------
function drawVillageDecor(ctx, x, y, c, r) {
  // 小さな家屋2棟（壁と茶色の屋根。7月の戦いのため雪は載せない）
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

function drawBridgeDecor(ctx, x, y) {
  // 木橋の橋板と欄干
  ctx.fillStyle = "rgba(122,92,58,0.95)";
  ctx.fillRect(x - 13, y - 5, 26, 10);
  ctx.strokeStyle = "rgba(80,58,32,0.9)";
  ctx.lineWidth = 1.2;
  for (let i = -2; i <= 2; i++) {
    ctx.beginPath(); ctx.moveTo(x + i * 5.2, y - 5); ctx.lineTo(x + i * 5.2, y + 5); ctx.stroke();
  }
  ctx.strokeStyle = "rgba(60,42,22,0.9)";
  ctx.beginPath(); ctx.moveTo(x - 13, y - 6.5); ctx.lineTo(x + 13, y - 6.5); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x - 13, y + 6.5); ctx.lineTo(x + 13, y + 6.5); ctx.stroke();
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
// 捕虜の数え方はシリーズの動的な数え方に倣う：総崩れの時点で盤上に
// 残るロシア中隊のうち、上端の帯（row<=2）まで退き終えた部隊は
// 数えない。対岸確保は、危険を冒して渡河した褒賞として数える。
function victoryPoints() {
  const isGen = u => u.type === "gen" || u.general;
  const foeCompDead = countSide("russia", u => !u.alive && !u.pending && isCompany(u) && !isGen(u) && !u.escaped);
  const foeGenDead = countSide("russia", u => !u.alive && !u.pending && isGen(u) && !u.escaped);
  const foeEscaped = countSide("russia", u => u.escaped);
  // 捕虜は実際に戦闘に加わっていた西方（列<=18）の部隊だけを数える。
  // シェレメーテフの陣地に留まった部隊は、史実どおり秩序を保って
  // シュクロフ方面へ退いたものとして数えない（自己対戦での調整。
  // 経緯は DESIGN-NOTES 参照）。
  const captured = state.collapse
    ? countSide("russia", u => onMap(u) && isCompany(u) && !isGen(u) && u.row > CAPTURE_SAFE_ROW && u.col <= 18)
    : 0;
  const lodgment = Math.min(10, countSide("sweden", u => onMap(u) && isCompany(u) && u.row <= SCENARIO.breachRow));
  const sweCompDead = countSide("sweden", u => !u.alive && !u.pending && isCompany(u) && !isGen(u));
  const sweGenDead = countSide("sweden", u => !u.alive && !u.pending && isGen(u));
  const orderlyBonus = foeEscaped >= 8 ? 5 : 0; // 秩序ある撤退
  const worksHeld = Math.min(8, countSide("russia", u => onMap(u) && isCompany(u) &&
    SCENARIO.worksChars.includes(SCENARIO.map[u.row][u.col])));
  const sweVP = foeCompDead + foeGenDead * 3 + captured + lodgment;
  const foeVP = sweCompDead * 2 + sweGenDead * 4 + foeEscaped + orderlyBonus + worksHeld;
  return { sweVP, foeVP, foeCompDead, foeGenDead, foeEscaped, captured, lodgment, sweCompDead, sweGenDead, orderlyBonus, worksHeld };
}

function judgeByPoints(prefix) {
  const vp = victoryPoints();
  const diff = vp.sweVP - vp.foeVP;
  const detail = `（VP スウェーデン ${vp.sweVP} ― ロシア ${vp.foeVP}。ロシア中隊壊滅 ${vp.foeCompDead}、捕虜 ${vp.captured}、脱出 ${vp.foeEscaped}、スウェーデン中隊壊滅 ${vp.sweCompDead}）`;
  if (diff >= 28) endGame("sweden", "スウェーデン軍の決定的勝利", `${prefix}レプニンの師団は崩壊し、ロシア軍はドニエプル川の向こうへ敗走した。カール12世のお気に入りの勝利にふさわしい完勝である。${detail}`);
  else if (diff >= 14) endGame("sweden", "スウェーデン軍の勝利", `${prefix}ヴァビチ川の陣地は突破され、ロシア軍はシュクロフ方面へ退いた。史実に近い決着である。${detail}`);
  else if (diff >= 5) endGame("sweden", "スウェーデン軍の辛勝", `${prefix}対岸の足場は確保したが、精鋭の損害も小さくない。${detail}`);
  else if (diff > -5) endGame("draw", "引き分け", `${prefix}両軍とも決定的な優位を得られず、雨の中で戦いは終わった。${detail}`);
  else if (diff > -14) endGame("russia", "ロシア軍の辛勝", `${prefix}強襲は鈍り、ロシア軍は戦場の大勢を保った。${detail}`);
  else if (diff > -28) endGame("russia", "ロシア軍の勝利", `${prefix}スウェーデン軍は対岸に踏みとどまれず、西岸へ押し戻された。${detail}`);
  else endGame("russia", "ロシア軍の決定的勝利", `${prefix}強襲軍は壊滅的な打撃を受けた。ロシア遠征はここで挫折しかねない敗北である。${detail}`);
}

window.GAME_HOOKS = {
  initState() {
    state.escapeCutNoted = false;
    state.hol = {
      sher: { active: false, nextGroup: 1, lastEntry: -9, maxGroup: 5 },
      goltz: { active: false, nextGroup: 1, lastEntry: -9, maxGroup: 3 },
    };
    for (const u of state.units) {
      // 到着部隊は盤外で待機する
      if (u.enterTurn != null || u.enterGroup != null) { u.alive = false; u.pending = true; }
      // 夜明けの強襲：レプニン師団の盤上ユニットは隊形の乱れ2で始まる
      if (u.surprise) u.disorderTurns = 2;
    }
  },
  // 防御修正: ロシア軍総崩れ時の混乱（-1）、川の中（-1）と
  // 湿地の中（-1）の無防備さ（対岸の沼沢地で隊形を整えにくい）
  defenseAdjust(unit, s) {
    if (unit.side === "russia" && state.collapse) s -= 1;
    const ch = SCENARIO.map[unit.row] && SCENARIO.map[unit.row][unit.col];
    if (ch === "f" || ch === "m") s -= 1;
    return s;
  },
  // 射撃修正: 雨天（全ターン）につき両軍とも歩兵の射撃-1。砲撃は通常どおり
  fireAdjust(attacker, s) {
    if (isInfantry(attacker)) s -= 1;
    return s;
  },
  // 指揮範囲: 騎兵ユニットとして表現した将軍にも将軍の指揮範囲を持たせる
  cmdRadius(u) {
    if (u.general) return cmdRange.gen;
    return null;
  },
  // 難易度Aの予備大隊の解放：ターン5、または歩兵が川を渡れば解放
  reserveReleased() {
    if (state.turn >= 5) return true;
    return state.units.some(v => onMap(v) && v.side === "sweden" && isInfantry(v) && isCompany(v) && v.row <= 13);
  },
  introLogs() {
    log("ゲーム開始。1708年7月3日（旧暦）の未明、ヴァビチ川のほとり。雨の中、スウェーデン軍は真夜中の進軍を終え、川の西岸に展開した。");
    log(flipped
      ? "1ヘックス＝1中隊（50m）。盤面はあなたの視点に合わせ180°回転表示で、画面の上が史実の西方（スウェーデン軍の来攻方向）である。ロシア軍（あなた）は下に展開し、スウェーデン軍は上方から迫る。方位は右上の表示を参照。"
      : "1ヘックス＝1中隊（50m）。盤面は史実の方位から90度回転して表示し、画面の上が史実の東（ロシア軍の後方）である。スウェーデン軍は下端から現れ、ロシア軍はヴァビチ川の対岸（上半分）に陣地を築く。左（史実の南）にレプニン、右（史実の北）にシェレメーテフの陣地があり、その間の湿地の間隙が主攻軸となる。");
    log("黄の楔がユニットの正面で、正面は楔の先にある2ヘックス。スウェーデン歩兵は大隊（大隊長＋中隊4）で戦い、ゴーポー（Gå på）で突撃できる。川と湿地の中の部隊は無防備になる。");
    log(`指揮範囲の設定は「${cmdRange.label}」（大隊長${cmdRange.bn}／将軍${cmdRange.gen}／総司令官${cmdRange.hq}ヘックス）。指揮官を選ぶと範囲が青く表示される。`);
    log(`AI難易度は「${AI_LEVEL_NAMES[aiLevel(state.player === "sweden" ? "russia" : "sweden")]}」（差は判断の質のみで、戦力・ダイスは変わらない）。`);
    log("ロシア軍の配置は手薄な中央を抱えている。レプニンの築城は工兵不足で未完成で、シェレメーテフとの間は湿地と林の間隙が無防備に残る。シェレメーテフとゴルツの両翼は離れた宿営におり、伝令が届くまで動けない。両翼が活性化するのは早くてもターン4以降で、到着も1ターンに1グループずつである。");
    log("雨で火薬が湿り、両軍とも歩兵の射撃は終始-1。レプニンの部隊は夜明けの強襲に不意を突かれ、隊形の乱れを抱えて戦い始める。スウェーデン軍の旅団は南の街道から順次到着する。");
    log(state.player === "sweden"
      ? "あなたはスウェーデン軍を指揮する。陽動は済んだ。本攻は湿地の間隙からレプニンの築城線へ。渡河した歩兵は対岸の沼沢地で脆い。騎兵の到着を待ち、ゴルツの竜騎兵とシェレメーテフの増援が戦場に揃う前に決着をつけよ。カール12世の戦死は即時敗北である。"
      : "あなたはロシア軍を指揮する。レプニンの築城線で強襲を受け止め、両翼の到着まで時間を稼げ。退路は上端のシュクロフ街道だけである。築城を保持し、秩序よく脱出することも勝ち筋のひとつだ。");
  },
  statusInfo() {
    const v = victoryPoints();
    const sher = state.hol ? (state.hol.sher.active ? "シェレメーテフ翼：活性化" : "シェレメーテフ翼：不活性") : "";
    const goltz = state.hol ? (state.hol.goltz.active ? "ゴルツ翼：活性化" : "ゴルツ翼：不活性") : "";
    return {
      weather: "☂ 雨（歩兵の射撃-1）",
      morale: state.collapse ? "ロシア軍：総崩れ" : (state.shock > 0 ? `ロシア軍の動揺：${state.shock}` : ""),
      escape: (escapeCutNow() ? "シュクロフ街道：スウェーデン軍が押さえている（脱出不可）" : `上端への脱出 今ターン ${state.crossings}/${ESCAPE_CAPACITY}`)
        + `／${sher}／${goltz}／勝利点 瑞 ${v.sweVP} : 露 ${v.foeVP}`,
    };
  },
  // 脱出：上端のシュクロフ街道を北へ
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
        ? `<br>シュクロフ街道の出口にいる。フェイズ終了時に枠があれば脱出する（今ターン ${state.crossings}/${ESCAPE_CAPACITY}）。スウェーデン中隊が出口を押さえている間は脱出できない。` : "");
    },
  },
  onNewTurn() {
    // スウェーデン軍の旅団到着
    enterDueUnits(state.turn);
    // ロシア両翼の活性化判定と増援の到着
    activationTick();
  },
  // 戦闘解決のたびに呼ばれる記録：両翼の接近による自動活性化
  noteBreachExtra() {
    checkProximityActivation();
  },
  // スウェーデン歩兵が対岸（築城線の行）に達した
  onBreach() {
    addShock(2, "ヴァビチ川の渡河");
  },
  // 退路が塞がれたことを一度だけ知らせる
  crowdCheck() {
    if (escapeCutNow() && !state.escapeCutNoted) {
      state.escapeCutNoted = true;
      addShock(2, "シュクロフ街道の退路遮断");
      log("　スウェーデン軍がシュクロフ街道の出口を押さえた。ロシア軍の退路が絶たれた！");
    }
  },
  // 作品固有の騎兵行動：ゴルツ翼先行隊（イフラント）は活性化まで
  // 下馬して待機する。敵が3ヘックス以内に迫れば自衛のために動く
  aiCavSpecial(u) {
    if (u.side === "russia" && u.holdWing === "goltz" && state.hol && !state.hol.goltz.active) {
      const near = state.units.some(f => onMap(f) && f.side === "sweden" && isCompany(f) &&
        distance(u.col, u.row, f.col, f.row) <= 3);
      if (!near) { u.mpLeft = 0; return true; }
      return false; // 通常の騎兵AIで迎え撃つ
    }
    return false;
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
    if (target.type === "art") return target.side === "sweden" ? "images/artillery-battery.webp" : "images/russian-artillery.webp";
    if (target.type === "mus" || target.type === "pike") return target.side === "sweden" ? "images/swedish-infantry.webp" : "images/russian-infantry.webp";
    if (target.side === "sweden") return "images/swedish-cavalry.webp";
    return "images/russian-cavalry.webp";
  },
  victoryPoints,
  judgeByPoints,
  // 固有の地形装飾：村落・湿地・川・橋・輜重地帯・未完の築城
  drawDecorExtra(ctx, ch, x, y, c, r) {
    if (ch === "V") { drawVillageDecor(ctx, x, y, c, r); return true; }
    if (ch === "m") { drawMarshDecor(ctx, x, y, c, r); return true; }
    if (ch === "f") { drawRiverDecor(ctx, x, y, c, r); return true; }
    if (ch === "B") { drawBridgeDecor(ctx, x, y); return true; }
    if (ch === "c") { drawCampDecor(ctx, x, y); return true; }
    if (ch === "o") { drawWorksDecor(ctx, x, y, c, r); return true; }
    return false;
  },
};
