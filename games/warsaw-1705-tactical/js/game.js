// ワルシャワ 1705・戦術級 — 作品固有の関数群（GAME_HOOKS）
// エンジン本体は shared/js/engine.js。ここにはワルシャワ固有の仕組み
// （純騎兵戦＋歩兵1個中隊、中央の間隙、オドラニ再集結と伏兵、
// パイクルの捕縛、穀物と塵、補助騎兵の戦意）だけを置く。
// 設計の正本は docs/warsaw-1705-tactical-design.md、実装記録は DESIGN-NOTES.md。
"use strict";

const ESCAPE_HEXES = SCENARIO.escapeHexes; // ブウォニエ街道の出口（上端＝西方）
const ESCAPE_CAPACITY = 3; // 1ターンに脱出できる連合軍ユニット数
const CAPTURE_SAFE_ROW = 2; // 総崩れ時、この行まで退いた部隊は捕虜に数えない
const ODOLANY_ZONE = (c, r) => r <= 3 && c >= 14 && c <= 28; // オドラニ陣地の範囲

function isEscapeHex(col, row) {
  return ESCAPE_HEXES.some(([c, r]) => c === col && r === row);
}
/* 退路が塞がっているか（スウェーデン中隊が出口の上にいる） */
function escapeCutNow() {
  return state.units.some(u => onMap(u) && u.side === "sweden" && isCompany(u) && isEscapeHex(u.col, u.row));
}

function tryEscape(unit) {
  if (unit.side !== "allied") return false;
  if (unit.type !== "mus" && unit.type !== "pike" && unit.type !== "cav") return false;
  if (!isEscapeHex(unit.col, unit.row)) return false;
  if (escapeCutNow()) return false;
  if (state.crossings >= ESCAPE_CAPACITY) return false;
  unit.escaped = true;
  bumpOcc();
  state.crossings++;
  log(`　連合軍の${unit.name} はブウォニエ街道を西へ脱出した（今ターン ${state.crossings}/${ESCAPE_CAPACITY}）。`);
  updateStatus();
  return true;
}

/* 補助騎兵（ポーランド／リトアニア）が戦場を離れる（離脱・退却の共通処理） */
function fleeAux(u, reason) {
  u.fled = true;
  u.alive = false;
  bumpOcc();
  addShock(1, reason);
  log(`　${u.name}は戦場を離れた。`);
}
function withdrawAux(u) {
  u.withdrew = true;
  u.alive = false;
  bumpOcc();
  log(`　${u.name}は西方へ退き、戦場を離れた。`);
}
const isAux = u => (u.nation === "pol" || u.nation === "lit") && isCompany(u);

/* オドラニ再集結の解放判定：ザクセン第1線が壊滅するか、戦いが長引くか、
   スウェーデン軍が陣地に迫れば、予備と伏兵が動き出す */
function checkRallyRelease() {
  if (state.rallyReleased) return;
  const firstLine = state.units.filter(u => u.bn === "cav-sax-1" && isCompany(u));
  const firstLineGone = firstLine.length > 0 && firstLine.every(u => !onMap(u));
  const near = state.units.some(u => onMap(u) && u.side === "sweden" && isCompany(u) && u.row <= 6);
  if (firstLineGone || state.turn >= 10 || near) {
    state.rallyReleased = true;
    // 再集結：オドラニ周辺の連合軍部隊の乱れが解ける
    for (const u of state.units) {
      if (onMap(u) && u.side === "allied" && ODOLANY_ZONE(u.col, u.row)) u.disorderTurns = 0;
    }
    log("　パイクルはオドラニの陣地に再集結した。生垣の陰に伏兵の近衛騎兵が潜んでいる。");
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

function drawGrainDecor(ctx, x, y, c, r) {
  // 背の高い穀物の穂（金色の縦線と穂先）
  ctx.strokeStyle = "rgba(146,110,26,0.85)";
  ctx.lineWidth = 1.1;
  for (let i = 0; i < 5; i++) {
    const ox = (hash2(c, r, 60 + i) - 0.5) * 18;
    const oy = (hash2(c, r, 70 + i) - 0.5) * 10;
    ctx.beginPath();
    ctx.moveTo(x + ox, y + oy + 7);
    ctx.quadraticCurveTo(x + ox + 1, y + oy, x + ox + 2.5, y + oy - 6);
    ctx.stroke();
    ctx.fillStyle = "rgba(196,154,44,0.9)";
    ctx.beginPath(); ctx.ellipse(x + ox + 2.5, y + oy - 7, 1.6, 3.0, 0.5, 0, 6.29); ctx.fill();
  }
}

function drawHedgeDecor(ctx, x, y, c, r) {
  // 生垣：茂みの連なり
  ctx.fillStyle = "rgba(84,104,50,0.9)";
  for (let i = 0; i < 4; i++) {
    const ox = (hash2(c, r, 80 + i) - 0.5) * 16;
    const oy = (hash2(c, r, 90 + i) - 0.5) * 8;
    ctx.beginPath(); ctx.arc(x + ox, y + oy, 5.5 + hash2(c, r, 95 + i) * 2.5, 0, 6.29); ctx.fill();
  }
  ctx.fillStyle = "rgba(110,134,66,0.8)";
  for (let i = 0; i < 3; i++) {
    const ox = (hash2(c, r, 100 + i) - 0.5) * 14;
    const oy = (hash2(c, r, 110 + i) - 0.5) * 6;
    ctx.beginPath(); ctx.arc(x + ox, y + oy - 2, 3.4, 0, 6.29); ctx.fill();
  }
}

// ---------- 勝利点 ----------
// 捕虜の数え方はゲモイアーホフの先例に倣う動的な数え方とする：
// 総崩れの時点で盤上に残る連合軍中隊のうち、上端の帯（row<=2＝オドラニ／
// ブウォニエ方面）まで退き終えた部隊は数えない。補助騎兵の離脱・退却は
// 「壊滅」に含めて数える（戦場を離れた戦力は失われた戦力である）。
// 将軍は騎兵ユニットとして表現した者（general フラグ）も将軍として数える。
function victoryPoints() {
  const isGen = u => u.type === "gen" || u.general;
  const foeCompDead = countSide("allied", u => !u.alive && !u.pending && isCompany(u) && !isGen(u) && !u.escaped);
  const foeGenDead = countSide("allied", u => !u.alive && !u.pending && isGen(u));
  const foeEscaped = countSide("allied", u => u.escaped);
  const captured = state.collapse
    ? countSide("allied", u => onMap(u) && isCompany(u) && !isGen(u) && u.row > CAPTURE_SAFE_ROW)
    : 0;
  const paykullBonus = state.paykullCaptured ? 3 : 0;
  const odolanyHeld = state.units.some(u => onMap(u) && u.side === "sweden" && isCompany(u) &&
    SCENARIO.map[u.row][u.col] === "V" && u.row <= 1) ? 4 : 0;
  const sweCompDead = countSide("sweden", u => !u.alive && !u.pending && isCompany(u) && !isGen(u));
  const sweGenDead = countSide("sweden", u => !u.alive && !u.pending && isGen(u));
  const orderlyBonus = foeEscaped >= 8 ? 5 : 0; // 秩序ある撤退
  const warsawBonus = state.warsawThreat ? 4 : 0; // ワルシャワ方面への進出
  const sweVP = foeCompDead + foeGenDead * 3 + captured + paykullBonus + odolanyHeld;
  const foeVP = sweCompDead * 2 + sweGenDead * 4 + foeEscaped + orderlyBonus + warsawBonus;
  return { sweVP, foeVP, foeCompDead, foeGenDead, foeEscaped, captured, paykullBonus, odolanyHeld, sweCompDead, sweGenDead, orderlyBonus, warsawBonus };
}

function judgeByPoints(prefix) {
  const vp = victoryPoints();
  const diff = vp.sweVP - vp.foeVP;
  const detail = `（VP スウェーデン ${vp.sweVP} ― 連合軍 ${vp.foeVP}。連合軍中隊壊滅 ${vp.foeCompDead}、捕虜 ${vp.captured}、脱出 ${vp.foeEscaped}、瑞軍中隊壊滅 ${vp.sweCompDead}${vp.paykullBonus ? "、パイクル捕縛" : ""}）`;
  if (diff >= 34) endGame("sweden", "スウェーデン軍の決定的勝利", `${prefix}連合軍はラコヴィエツとオドラニの二度の戦いで崩れ、パイクルは捕らえられた。史実に迫る完勝である。${detail}`);
  else if (diff >= 20) endGame("sweden", "スウェーデン軍の勝利", `${prefix}連合軍は大きな損害を受けてブウォニエ方面へ退いた。ニエロートはワルシャワを守った。${detail}`);
  else if (diff >= 6) endGame("sweden", "スウェーデン軍の辛勝", `${prefix}野戦には勝ったが代償も大きかった。連合軍の主力はなお健在である。${detail}`);
  else if (diff > -6) endGame("draw", "引き分け", `${prefix}両軍とも決定的な優位を得られず、塵と穀物の中の戦いは終わった。${detail}`);
  else if (diff > -20) endGame("allied", "連合軍の辛勝", `${prefix}スウェーデン軍の突撃は数の前で止まった。パイクルは戦場に踏みとどまった。${detail}`);
  else if (diff > -34) endGame("allied", "連合軍の勝利", `${prefix}連合軍は寡兵のスウェーデン軍に手痛い打撃を与えた。ニエロートはワルシャワへ退いた。${detail}`);
  else endGame("allied", "連合軍の決定的勝利", `${prefix}スウェーデン軍は圧倒的な数の前に崩れた。ワルシャワの橋頭堡は危機に陥った。${detail}`);
}

window.GAME_HOOKS = {
  initState() {
    state.rallyReleased = false;
    state.rallyNoted = false;
    state.paykullDone = false;
    state.paykullCaptured = false;
    state.warsawThreat = false;
    state.escapeCutNoted = false;
    state.auxNerveDone = false;
    state.polWithdrawn = false;
    state.litWithdrawn = false;
    for (const u of state.units) {
      if (isAux(u)) u.auxStr = u.str;
    }
  },
  // 防御修正: 総崩れの混乱（連合軍の防御-1）と、開戦直後の塵
  // （ターン1〜2は両軍とも騎兵の防御+1。視界不良で突撃の勢いが鈍る）
  defenseAdjust(unit, s, forMelee) {
    if (unit.side === "allied" && state.collapse) s -= 1;
    if (forMelee && state.turn <= 2 && unit.type === "cav") s += 1;
    return s;
  },
  // 射撃修正: カフレ中隊の最初の斉射は伏兵の一斉射撃（+2）。
  // 旗（volley）は noteBreachExtra で同中隊の初回攻撃後に解除する
  // （AIの目標選定でも呼ばれるここでは解除しない）。
  fireAdjust(attacker, s) {
    if (attacker.volley) s += 2;
    return s;
  },
  // 指揮範囲: 騎兵ユニットとして表現した将軍（general フラグ）にも
  // 将軍の指揮範囲を持たせる
  cmdRadius(u) {
    if (u.general) return cmdRange.gen;
    return null;
  },
  introLogs() {
    log("ゲーム開始。1705年7月21日（スウェーデン暦）の朝8時、ワルシャワ西方ラコヴィエツ村北方の平原。ボンデの偵察隊の残りが、パイクルの大軍の接近を告げた。");
    log(flipped
      ? "1ヘックス＝1中隊（50m）。盤面はあなたの視点に合わせ180°回転表示で、画面の上が史実の東方（ワルシャワ）である。連合軍（あなた）は下に展開し、スウェーデン軍は上から攻め寄せる。方位は右上の表示を参照。"
      : "1ヘックス＝1中隊（50m）。盤面は90度回転表示で、画面の上が史実の西方（ブウォニエ／オドラニ）、下が東方（ワルシャワ）である。スウェーデン軍は下端から上端へ攻め上がる。");
    log("黄の楔がユニットの正面で、正面は楔の先にある2ヘックス。両軍とも砲兵はおらず、戦いは騎兵の突撃と追撃で決まる。唯一の歩兵は、ライ麦畑に潜むスカラボリ連隊のカフレ中隊60名だけである。");
    log(`指揮範囲の設定は「${cmdRange.label}」（大隊長${cmdRange.bn}／将軍${cmdRange.gen}／総司令官${cmdRange.hq}ヘックス）。指揮官を選ぶと範囲が青く表示される。`);
    log(`AI難易度は「${AI_LEVEL_NAMES[aiLevel(state.player === "sweden" ? "allied" : "sweden")]}」（差は判断の質のみで、戦力・ダイスは変わらない）。`);
    log("背の高い穀物と西風の塵で視界は悪い。両軍の戦列は包囲を狙って広がり、スウェーデン戦列の中央には間隙が開いている。開戦直後（ターン1〜2）は塵のため騎兵の防御が堅くなる。");
    log("パイクルはオドラニの生垣の前に予備を残し、近衛騎兵2戦隊を伏兵として潜ませている。第1線が崩れれば、オドラニで再び戦うことになる。ポーランド／リトアニアの補助騎兵は損害に弱く、戦場を離れやすい。");
    log(state.player === "sweden"
      ? "あなたはスウェーデン軍を指揮する。数は5分の1でも、突撃の質で上回る。中央の間隙を突かれる前に両翼で崩し、オドラニの再集結を打ち破れ。ニエロートの戦死は即時敗北である。"
      : "あなたは連合軍を指揮する。圧倒的な数で両翼から包囲せよ。スウェーデン戦列の中央の間隙は格好の突入点だ。第1線が崩れてもオドラニで再集結できる。退路はブウォニエ街道（上端）だけである。");
  },
  statusInfo() {
    const v = victoryPoints();
    return {
      weather: state.turn <= 2 ? "🌬 塵（騎兵の防御+1）" : "☀ 晴天（7月の朝）",
      morale: state.collapse ? "連合軍：総崩れ" : (state.shock > 0 ? `連合軍の動揺：${state.shock}` : ""),
      escape: (escapeCutNow() ? "ブウォニエ街道：スウェーデン軍が押さえている（脱出不可）" : `西方への脱出 今ターン ${state.crossings}/${ESCAPE_CAPACITY}`)
        + `／勝利点 瑞 ${v.sweVP} : 合 ${v.foeVP}`
        + (state.paykullCaptured ? "／パイクル捕縛" : ""),
    };
  },
  // 脱出：ブウォニエ街道を西（上端）へ
  escape: {
    side: "allied",
    tryEscape,
    routGoal(u) {
      let goal = ESCAPE_HEXES[0], bestD = Infinity;
      for (const [ec, er] of ESCAPE_HEXES) {
        const d = distance(u.col, u.row, ec, er);
        if (d < bestD) { bestD = d; goal = [ec, er]; }
      }
      return { col: goal[0], row: goal[1] };
    },
    // 退路が塞がれている間、総崩れの部隊は潰走せずに戦い続ける
    routBlocked() { return escapeCutNow(); },
    infoHint(u) {
      return (u.side === "allied" && isEscapeHex(u.col, u.row)
        ? `<br>ブウォニエ街道の出口にいる。フェイズ終了時に枠があれば脱出する（今ターン ${state.crossings}/${ESCAPE_CAPACITY}）。スウェーデン中隊が出口を押さえている間は脱出できない。` : "");
    },
  },
  // 戦闘解決のたびに呼ばれる記録：カフレ中隊の斉射消費、補助騎兵の戦意、
  // パイクルの捕縛、ワルシャワ進出、再集結の解放判定
  noteBreachExtra() {
    // カフレ中隊の伏兵斉射は一度きり（初回攻撃の解決後に旗を下ろす）
    const kafle = state.units.find(u => u.volley);
    if (kafle && kafle.attacked) {
      kafle.volley = false;
      log("　カフレ中隊の伏兵斉射が炸裂した。60名の銃口が一斉に火を吹いた。");
    }
    // 補助騎兵の戦意判定: 損害を受けた旗隊は、判定に外れると戦場を離れる
    for (const u of state.units) {
      if (!isAux(u) || !onMap(u)) continue;
      if (u.auxStr == null) u.auxStr = u.str;
      if (u.str >= u.auxStr) continue;
      if (GameRNG.die() <= 2) {
        fleeAux(u, "補助騎兵の旗隊が戦場を離れた");
      } else {
        u.auxStr = u.str;
      }
    }
    // ワルシャワ進出: 連合軍中隊が初めて下端付近（東）に達する
    if (!state.warsawThreat) {
      const deep = state.units.some(u => onMap(u) && u.side === "allied" && isCompany(u) && u.row >= 27);
      if (deep) {
        state.warsawThreat = true;
        log("　連合軍の騎兵がスウェーデン軍の背後を突き、ワルシャワ方面へ進出した！");
      }
    }
    // 退路の遮断（知らせは初回のみ）
    if (!state.escapeCutNoted && escapeCutNow()) {
      state.escapeCutNoted = true;
      addShock(2, "ブウォニエ街道の退路遮断");
      log("　スウェーデン軍がブウォニエ街道の出口を押さえた。連合軍の退路が絶たれた！");
    }
    // パイクルの捕縛: 損害を受けたパイクルは、軍が総崩れするか
    // スウェーデン軍がオドラニに迫ると、追撃の中で捕らえられる
    if (!state.paykullDone) {
      const paykull = state.units.find(u => u.hq && u.side === "allied");
      if (paykull && !onMap(paykull)) {
        state.paykullDone = true; // 戦死した場合は捕縛は起きない
      } else if (paykull && onMap(paykull) && paykull.str < paykull.maxStr) {
        const sweInOdolany = state.units.some(u => onMap(u) && u.side === "sweden" && isCompany(u) && ODOLANY_ZONE(u.col, u.row));
        const sweNear = state.units.some(u => onMap(u) && u.side === "sweden" && isCompany(u) &&
          distance(u.col, u.row, paykull.col, paykull.row) <= 3);
        if (state.collapse || sweInOdolany || (state.rallyReleased && sweNear)) {
          state.paykullDone = true;
          state.paykullCaptured = true;
          paykull.alive = false;
          bumpOcc();
          addShock(3, "パイクル将軍の捕縛");
          log("　パイクルは追撃の中で馬ごと溝に落ち、捕らえられた！ アウグストの作戦文書もスウェーデン軍の手に落ちた。");
        }
      }
    }
    // オドラニ再集結の解放判定
    checkRallyRelease();
  },
  onNewTurn() {
    checkRallyRelease();
    // 補助騎兵の動揺（ターン2）: スウェーデン軍の突撃の威力を見て、
    // 判定に外れた（ダイス2以下）旗隊は戦う前に戦場を離れる
    if (!state.auxNerveDone && state.turn >= 2) {
      state.auxNerveDone = true;
      for (const u of state.units) {
        if (!isAux(u) || !onMap(u)) continue;
        if (GameRNG.die() <= 2) fleeAux(u, "補助騎兵の旗隊が戦場を離れた");
      }
    }
    // 補助騎兵の退却: 国別に半数が失われると、残りは西方へ退く
    for (const [nation, key] of [["pol", "polWithdrawn"], ["lit", "litWithdrawn"]]) {
      if (state[key]) continue;
      const group = state.units.filter(u => u.nation === nation && isCompany(u));
      const gone = group.filter(u => u.fled || u.withdrew || !u.alive).length;
      if (group.length && gone * 2 >= group.length) {
        state[key] = true;
        log(nation === "pol"
          ? "　ポーランド騎兵は戦場から退却し始めた。残りの旗隊は西方へ去っていく。"
          : "　リトアニア騎兵は戦場から退却し始めた。残りの旗隊は西方へ去っていく。");
        for (const u of group) if (onMap(u)) u.withdrawing = true;
      }
    }
  },
  // 作品固有の騎兵行動
  aiCavSpecial(u) {
    // 退却中の補助騎兵は上端（西方）を目指し、端に達したら盤外へ去る
    if (isAux(u) && u.withdrawing) {
      if (u.row <= 0) { withdrawAux(u); return true; }
      moveToward(u, (c, r) => r * 100 + terrainAt(c, r).cost);
      if (u.row <= 0) withdrawAux(u);
      return true;
    }
    // オドラニ予備は再集結の解放まで待機する。ただし敵が迫れば迎え撃つ
    if (u.rallyReserve && !state.rallyReleased) {
      const near = state.units.some(f => onMap(f) && f.side === "sweden" && isCompany(f) &&
        distance(u.col, u.row, f.col, f.row) <= (u.ambush ? 3 : 4));
      if (!near) { u.mpLeft = 0; return true; }
      if (u.ambush) {
        // 伏兵は姿を現して最も近い敵に襲いかかる
        const foe = bestAttackTarget(u);
        if (foe && effectiveRatio(u, foe) >= 0.5) { resolveCombat(u, foe); return true; }
        const target = nearestFoe(u);
        if (target) moveToward(u, (c, r) => distance(c, r, target.col, target.row) * 100 + terrainAt(c, r).cost, { aspect: true });
        const foe2 = bestAttackTarget(u);
        if (foe2 && effectiveRatio(u, foe2) >= 0.5) resolveCombat(u, foe2);
        return true;
      }
      return false; // 予備は通常の騎兵AIで迎え撃つ
    }
    return false;
  },
  // スウェーデン中隊が盤上から消えたら点数判定
  onSweCompaniesGone() {
    judgeByPoints("戦場にスウェーデン軍の中隊は残っていない。");
  },
  // 配色：スウェーデン軍は青、ザクセン軍は赤、ポーランドは白、
  // リトアニアは生成り＋青
  unitColors(u) {
    if (u.side === "sweden") return { base: "#26548f", dark: "#16345c", key: "swe", bar0: "#2a63a8", bar1: "#1a3f6e" };
    if (u.nation === "pol") return { base: "#ddd3b8", dark: "#8a7a52", key: "pol", bar0: "#e8e0c8", bar1: "#b09a68" };
    if (u.nation === "lit") return { base: "#7a86a8", dark: "#47536e", key: "lit", bar0: "#93a1bd", bar1: "#5a6a8c" };
    return { base: "#8f231a", dark: "#571209", key: "sax", bar0: "#a52a21", bar1: "#6e1a12" };
  },
  // 情報欄のイラスト：歩兵中隊だけ歩兵の絵、それ以外は騎兵の絵
  unitArtSrc(u) {
    const target = u || state.selected;
    if (!target) return state.player === "allied" ? "images/saxon-cavalry.webp" : "images/swedish-cavalry.webp";
    if (target.type === "mus" || target.type === "pike") return "images/swedish-infantry.webp";
    return target.side === "sweden" ? "images/swedish-cavalry.webp" : "images/saxon-cavalry.webp";
  },
  victoryPoints,
  judgeByPoints,
  // 固有の地形装飾：村落・穀物畑・生垣
  drawDecorExtra(ctx, ch, x, y, c, r) {
    if (ch === "V") { drawVillageDecor(ctx, x, y, c, r); return true; }
    if (ch === "g") { drawGrainDecor(ctx, x, y, c, r); return true; }
    if (ch === "o") { drawHedgeDecor(ctx, x, y, c, r); return true; }
    return false;
  },
};
