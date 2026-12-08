// クリッソウ 1702・戦術級 — 作品固有の関数群（GAME_HOOKS）
// エンジン本体は shared/js/engine.js。ここにはクリッソウ固有の仕組み
// （不確実なポーランド王冠軍の到着と戦意、フレデリク4世の戦死、
// クルキ高地の砲台占領、ピンチュフへの街道を退路とする脱出）だけを置く。
// 設計の正本は docs/kliszow-1702-tactical-design.md、実装記録は
// DESIGN-NOTES.md。
"use strict";

const ESCAPE_HEXES = SCENARIO.escapeHexes; // 連合軍の退路（ピンチュフへの街道の出口、上端）
const ESCAPE_CAPACITY = 2; // 1ターンに退路から脱出できる連合軍ユニット数（街道の出口は狭い）
const SUMMIT_HEXES = [[11, 8], [18, 8]]; // クルキ高地頂上の重砲台
const CAPTURE_SAFE_ROW = 5; // この行以下（row<=5）まで退いた連合軍中隊は捕虜に数えない

function isEscapeHex(col, row) {
  return ESCAPE_HEXES.some(([c, r]) => c === col && r === row);
}

function tryEscape(unit) {
  if (unit.side !== "allied") return false;
  if (state.roadCut) return false; // 退路の街道はスウェーデン軍に断たれている
  if (!isEscapeHex(unit.col, unit.row)) return false;
  if (state.crossings >= ESCAPE_CAPACITY) return false;
  unit.escaped = true;
  bumpOcc();
  state.crossings++;
  log(`　連合軍の${unit.name} はピンチュフへの街道を脱出した（今ターン ${state.crossings}/${ESCAPE_CAPACITY}）。`);
  updateStatus();
  return true;
}

// ---------- 増援進入（ポーランド王冠軍の到着） ----------
// 共通エンジンには増援進入の仕組みがないため、ここで実装する（デュナと同方式）。
// enterTurn を持つユニットは盤外で待機し（alive=false の pending 状態）、
// そのターンの開始時（onNewTurn）に進入ヘックス（埋まっていれば最も近い
// 空きヘックス）へ進入する。進入位置の探索は決定的な順序で行い、
// 乱数は消費しない（対局再現の土台を壊さない）。
function findEntryHex(u) {
  const ec = u.enterCol != null ? u.enterCol : u.col;
  const er = u.enterRow != null ? u.enterRow : u.row;
  let best = null, bestD = Infinity;
  for (let r = 0; r < SCENARIO.rows; r++) {
    for (let c = 0; c < SCENARIO.cols; c++) {
      if (!passable(c, r) || unitAt(c, r)) continue;
      const d = distance(c, r, ec, er);
      if (d < bestD) { bestD = d; best = [c, r]; }
    }
  }
  return best;
}

function enterUnit(u) {
  const spot = findEntryHex(u);
  if (!spot) return false;
  u.col = spot[0]; u.row = spot[1];
  u.alive = true; u.pending = false;
  u.moved = false; u.attacked = false; u.mpLeft = maxMpOf(u); u.chargeDist = 0;
  u.polStr = u.str;
  if (u.guard) { u.postCol = u.col; u.postRow = u.row; } // 守備位置は進入したヘックス
  bumpOcc();
  return true;
}

function enterDueUnits(turn) {
  const entered = [];
  for (const u of state.units) {
    if (u.pending && u.enterTurn != null && u.enterTurn <= turn) {
      if (enterUnit(u)) entered.push(u);
    }
  }
  return entered;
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
    const oy = (hash2(c, r, 50 + i) - 0.5) * 8;
    ctx.beginPath();
    ctx.moveTo(x + ox, y + oy + 5);
    ctx.quadraticCurveTo(x + ox + 1.5, y + oy, x + ox + 3, y + oy - 5);
    ctx.stroke();
  }
  ctx.fillStyle = "rgba(110,130,140,0.35)";
  ctx.beginPath(); ctx.ellipse(x, y + 3, 9, 3, 0, 0, Math.PI * 2); ctx.fill();
}

// ---------- 勝利点 ----------
// 捕虜の数え方はデュナの先例に倣う動的な数え方とする（DESIGN-NOTES 参照）:
// 総崩れの時点で盤上に残る連合軍中隊のうち、南の森の縁（CAPTURE_SAFE_ROW）
// まで退き終えていない部隊だけを捕虜とする。森の縁まで退いた部隊と、
// 盤外へ脱出した部隊は数えない。王冠軍の離脱・退却は「壊滅」に含めて数える
// （戦場を離れた戦力は失われた戦力である）。
function victoryPoints() {
  const foeCompDead = countSide("allied", u => !u.alive && !u.pending && isCompany(u));
  const foeCmdDead = countSide("allied", u => !u.alive && !u.pending && u.type === "cmd");
  const foeGenDead = countSide("allied", u => !u.alive && !u.pending && u.type === "gen");
  const foeEscaped = countSide("allied", u => u.escaped);
  const polGone = countSide("allied", u => u.nation === "pol" && isCompany(u) && (u.fled || u.withdrew));
  const captured = state.collapse
    ? countSide("allied", u => onMap(u) && isCompany(u) && u.row > CAPTURE_SAFE_ROW)
    : 0;
  const sweCompDead = countSide("sweden", u => !u.alive && !u.pending && isCompany(u));
  const sweCmdDead = countSide("sweden", u => !u.alive && !u.pending && u.type === "cmd");
  // フレデリク4世の脚本による戦死は、どちらの勝利点にも数えない
  const sweGenDead = countSide("sweden", u => !u.alive && !u.pending && u.type === "gen" && !u.scriptedDeath);
  const beyond = Math.min(8, countSide("sweden", u => onMap(u) && isCompany(u) && u.row <= SCENARIO.breachRow));
  const summit = SUMMIT_HEXES.filter(([c, r], i) => summitTaken(c, r, i)).length * 3;
  const sweVP = foeCompDead + foeCmdDead + foeGenDead * 3 + captured + beyond + summit;
  const foeVP = sweCompDead * 2 + sweCmdDead + sweGenDead * 4 + foeEscaped +
    (state.breachNoted ? 0 : 10); // 拒馬の線を最後まで渡させなければ+10
  return { sweVP, foeVP, foeCompDead, foeEscaped, captured, sweCompDead, polGone, summit };
}

function judgeByPoints(prefix) {
  const vp = victoryPoints();
  const diff = vp.sweVP - vp.foeVP;
  const detail = `（VP スウェーデン ${vp.sweVP} ― 連合軍 ${vp.foeVP}。連合軍中隊壊滅 ${vp.foeCompDead}、捕虜 ${vp.captured}、脱出 ${vp.foeEscaped}、瑞軍中隊壊滅 ${vp.sweCompDead}、高地の砲台占領 ${vp.summit / 3}、王冠軍の離脱 ${vp.polGone}）`;
  if (diff >= 34) endGame("sweden", "スウェーデン軍の決定的勝利", `${prefix}クルキ高地は陥ち、連合軍は潰走した。史実に迫る完勝である。${detail}`);
  else if (diff >= 22) endGame("sweden", "スウェーデン軍の勝利", `${prefix}連合軍は高地を失い、ピンチュフ方面へ退いた。${detail}`);
  else if (diff >= 8) endGame("sweden", "スウェーデン軍の辛勝", `${prefix}高地は奪ったが、連合軍の損害は限られた。${detail}`);
  else if (diff > -8) endGame("draw", "引き分け", `${prefix}両軍とも決定的な優位を得られなかった。${detail}`);
  else if (diff > -22) endGame("allied", "連合軍の辛勝", `${prefix}スウェーデン軍の攻撃は高地の前で止まった。${detail}`);
  else if (diff > -34) endGame("allied", "連合軍の勝利", `${prefix}クルキ高地は守り切られた。スウェーデン軍は森へ退く。${detail}`);
  else endGame("allied", "連合軍の決定的勝利", `${prefix}スウェーデン軍は湿地の谷で大きな損害を受け、撃退された。${detail}`);
}

/* クルキ高地の重砲台が「落ちた」か：スウェーデン中隊が砲台ヘックスを
   占領するか、その砲台自体が撃破された場合に数える（砲台は頂上に固定され、
   撃破＝鹵獲と同義であるため）。 */
function summitTaken(c, r, i) {
  const o = unitAt(c, r);
  if (o && o.side === "sweden" && isCompany(o)) return true;
  const b = state.summitBatteries && state.summitBatteries[i];
  return !!(b && !b.alive && !b.pending);
}

/* 王冠軍の騎兵1ユニットが戦場を離れる（軍ごとの退却の実行） */
function withdrawPol(u) {
  u.withdrew = true;
  u.alive = false;
  bumpOcc();
  log(`　${u.name}は戦場を離れた。`);
}

window.GAME_HOOKS = {
  initState() {
    state.roadCut = false;
    state.summitTaken = {}; // 陥落した砲台の記録（key: "col,row"）
    // 頂上の重砲台ユニットへの参照（撃破＝占領の判定に使う）
    state.summitBatteries = SUMMIT_HEXES.map(([c, r]) =>
      state.units.find(u => u.type === "art" && u.col === c && u.row === r) || null);
    state.polArrived = false;
    state.polWithdrawn = false;
    state.frederickDone = false;
    // 王冠軍の到着ターンを抽選する（ターン2〜4。ダイス1〜2→2、3〜5→3、6→4）。
    // initGame は HOOKS.initState の前に論理ストリームを初期化し直すため、
    // この抽選はシードに対して決定的（対局記録で再現できる）。
    const roll = GameRNG.die();
    state.arrivalTurn = roll <= 2 ? 2 : (roll <= 5 ? 3 : 4);
    for (const u of state.units) {
      if (u.nation !== "pol") continue;
      u.enterTurn = state.arrivalTurn;
      u.alive = false;
      u.pending = true;
      u.polStr = u.str;
    }
  },
  // 防御修正: 総崩れの混乱（連合軍の防御-1）
  defenseAdjust(unit, s, forMelee) {
    if (unit.side === "allied" && state.collapse) s -= 1;
    return s;
  },
  introLogs() {
    log("ゲーム開始。1702年7月19日、ポーランド南部クリッソウ。カール12世の軍が北方の大森林を抜け、クルキ高地の連合軍陣地に迫る。");
    log(flipped
      ? "1ヘックス＝1中隊（50m）。盤面はあなたの視点に合わせ180°回転表示で、画面の上が史実の北方（ボルチン方面）である。連合軍（あなた）は下に展開し、スウェーデン軍は上から攻め寄せる。方位は右上の表示を参照。"
      : "1ヘックス＝1中隊（50m）。地図は回転表示で、画面の上が史実の南方（ハイダシェクの森・ピンチュフ方面）である。スウェーデン軍は下端の森から現れ、上方の高地を目指す。");
    log("黄の楔がユニットの正面で、正面は楔の先にある2ヘックス。ユニットは棒で描かれ、横隊は正面と直交する横棒、縦隊は正面に沿う縦棒になる。旋回は兵種と隊形でコストが変わり、歩兵中隊は横隊／縦隊を切り替えられる（ボタンか F キー）。");
    log(`指揮範囲の設定は「${cmdRange.label}」（大隊長${cmdRange.bn}／将軍${cmdRange.gen}／総司令官${cmdRange.hq}ヘックス）。指揮官を選ぶと範囲が青く表示される。`);
    log(`AI難易度は「${AI_LEVEL_NAMES[aiLevel(state.player === "sweden" ? "allied" : "sweden")]}」（差は判断の質のみで、戦力・ダイスは変わらない）。`);
    log("ザクセン砲兵は46門、スウェーデン軍の砲はわずか4門。高地の砲台との砲撃戦は望めない。湿地の谷を渡れるのは、中央の土手道、東方の徒渉点、西方レブフの束柴橋の3か所だけだ。");
    log("ポーランド王冠軍（ルボミルスキ）はキイェ方面におり、会戦の途中で到着する見込みだが、いつ到着するかは分からない。王冠軍は損害に弱く、損害が嵩めば部隊ごと戦場を離れることもある。");
    log(state.player === "sweden"
      ? "あなたはスウェーデン軍を指揮する。湿地の谷を渡り、拒馬の線を破ってクルキ高地を奪え。王冠軍の到着前に連合軍の右翼を崩すのが理想だが、到着すれば左翼は挟撃の危機に陥る。"
      : "あなたはザクセン＝ポーランド連合軍を指揮する。クルキ高地と拒馬の線を守り切り、王冠軍の到着でスウェーデン軍の左翼を挟撃せよ。退路は上端のピンチュフへの街道のみ。");
  },
  statusInfo() {
    return {
      weather: "☀ 晴天（7月の午後）",
      morale: state.collapse ? "連合軍：総崩れ" : (state.shock > 0 ? `連合軍の動揺：${state.shock}` : ""),
      escape: (state.roadCut ? "退路：遮断された" : `退路の脱出 今ターン ${state.crossings}/${ESCAPE_CAPACITY}`)
        + (state.polWithdrawn ? "／王冠軍は退却した" : state.polArrived ? "／王冠軍は到着済み" : "／王冠軍は未到着"),
    };
  },
  // 脱出：ピンチュフへの街道（上端の出口）へ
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
    infoHint(u) {
      return (u.side === "allied" && isEscapeHex(u.col, u.row)
        ? `<br>退路の出口にいる。フェイズ終了時に枠があれば脱出する（今ターン ${state.crossings}/${ESCAPE_CAPACITY}）。` : "");
    },
  },
  onBreach() { addShock(2, "拒馬の線の突破"); },
  // 退路の遮断・砲台の陥落・王冠軍の戦意（突破とは独立の記録。戦闘解決のたびに呼ばれる）
  noteBreachExtra() {
    if (!state.roadCut) {
      const cut = state.units.some(u => onMap(u) && u.side === "sweden" &&
        isCompany(u) && u.row <= SCENARIO.roadRow);
      if (cut) {
        state.roadCut = true;
        addShock(2, "退路のピンチュフ街道への到達");
        log("　スウェーデン軍が連合軍の野営地に達した。ピンチュフへの退路が遮断された！");
      }
    }
    SUMMIT_HEXES.forEach(([c, r], i) => {
      const k = c + "," + r;
      if (state.summitTaken[k]) return;
      if (summitTaken(c, r, i)) {
        state.summitTaken[k] = true;
        addShock(2, "クルキ高地の砲台の陥落");
        log("　スウェーデン軍がクルキ高地の重砲台を占領した！ 鹵獲した砲が連合軍に向けられる。");
      }
    });
    // 王冠軍の戦意判定: 損害を受けた王冠軍の中隊は、判定に外れると戦場を
    // 離れる（フサリア等の精鋭は判定に強い）。戦闘解決のたびに走査するため、
    // 損害の発生した中隊だけが判定の対象になる。
    for (const u of state.units) {
      if (u.nation !== "pol" || !isCompany(u) || !onMap(u) || u.pending) continue;
      if (u.polStr == null) u.polStr = u.str;
      if (u.str >= u.polStr) continue;
      const need = u.quality >= 2 ? 1 : 2;
      if (GameRNG.die() <= need) {
        u.fled = true;
        u.alive = false;
        bumpOcc();
        addShock(1, "ポーランド軍の部隊が戦場を離れた");
        log(`　${u.name}は損害に耐えかね、戦場を離れた。`);
      } else {
        u.polStr = u.str;
      }
    }
  },
  onNewTurn() {
    // 王冠軍の到着
    const entered = enterDueUnits(state.turn);
    if (entered.length && !state.polArrived) {
      state.polArrived = true;
      log("ポーランド王冠軍がキイェ方面から到着した！ ルボミルスキの騎兵がザクセン軍右翼に布陣する。");
    }
    // フレデリク4世の戦死（脚本イベント）: 王冠軍の到着から2ターン後、
    // 再編成を終えた左翼の前進開始直後に小口径砲の直撃で戦死する。
    // すでに戦死している場合は起きない。脚本による戦死は勝利点に数えない。
    if (!state.frederickDone && state.polArrived && state.turn >= state.arrivalTurn + 2) {
      state.frederickDone = true;
      const f = state.units.find(u => u.type === "gen" && /フレデリク4世/.test(u.name));
      if (f && onMap(f)) {
        f.alive = false;
        f.scriptedDeath = true;
        bumpOcc();
        log("　ホルシュタイン＝ゴットルプ公フレデリク4世が小口径砲の直撃を受け、戦死した。左翼の指揮はヴェリングが引き継ぐ。");
      }
    }
    // 王冠軍の退却: 中隊の半数が離脱・壊滅すると、残りの騎兵は軍ごと退く
    if (state.polArrived && !state.polWithdrawn) {
      const pol = state.units.filter(u => u.nation === "pol" && isCompany(u));
      const gone = pol.filter(u => u.fled || u.withdrew || (!u.alive && !u.pending)).length;
      if (pol.length && gone * 2 >= pol.length) {
        state.polWithdrawn = true;
        log("　ルボミルスキは王冠軍を戦場から退却させ始めた。王冠軍の騎兵は東方へ去っていく。");
        for (const u of pol) if (onMap(u) && u.type === "cav") u.withdrawing = true;
      }
    }
  },
  // 退却中の王冠軍騎兵は東端（盤面左端）を目指し、端に達したら盤外へ去る
  aiCavSpecial(u) {
    if (u.nation !== "pol" || !u.withdrawing) return false;
    if (u.col <= 0) { withdrawPol(u); return true; }
    moveToward(u, (c, r) => c * 100 + terrainAt(c, r).cost);
    if (u.col <= 0) withdrawPol(u);
    return true;
  },
  // スウェーデン中隊が盤上から消えたら点数判定（盤外に残る部隊はない）
  onSweCompaniesGone() {
    judgeByPoints("戦場にスウェーデン軍の中隊は残っていない。");
  },
  // 配色：スウェーデン軍は青、ザクセン軍は赤、ポーランド王冠軍は白
  unitColors(u) {
    if (u.side === "sweden") return { base: "#26548f", dark: "#16345c", key: "swe", bar0: "#2a63a8", bar1: "#1a3f6e" };
    if (u.nation === "pol") return { base: "#ddd3b8", dark: "#8a7a52", key: "pol", bar0: "#e8e0c8", bar1: "#b09a68" };
    return { base: "#8f231a", dark: "#571209", key: "sax", bar0: "#a52a21", bar1: "#6e1a12" };
  },
  // 情報欄のイラストは国民別に出し分ける（王冠軍の騎兵絵はザクセン騎兵で代用）
  unitArtSrc(u) {
    const target = u || state.selected;
    if (!target) return state.player === "allied" ? "images/saxon-infantry.webp" : "images/swedish-infantry.webp";
    if (target.side === "sweden") {
      if (target.type === "art") return "images/artillery-battery.webp";
      return target.type === "cav" ? "images/swedish-cavalry.webp" : "images/swedish-infantry.webp";
    }
    if (target.type === "art") return target.nation === "pol" ? "images/artillery-battery.webp" : "images/saxon-artillery.webp";
    if (target.type === "cav") return "images/saxon-cavalry.webp";
    return "images/saxon-infantry.webp";
  },
  victoryPoints,
  judgeByPoints,
  // 固有の地形装飾：橋・村落・湿地
  drawDecorExtra(ctx, ch, x, y, c, r) {
    if (ch === "B") { drawBridgeDecor(ctx, x, y); return true; }
    if (ch === "V") { drawVillageDecor(ctx, x, y, c, r); return true; }
    if (ch === "m") { drawMarshDecor(ctx, x, y, c, r); return true; }
    return false;
  },
};
