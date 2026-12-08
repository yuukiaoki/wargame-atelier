// フラウシュタット 1706・戦術級 — 作品固有の関数群（GAME_HOOKS）
// エンジン本体は shared/js/engine.js。ここにはフラウシュタット固有の
// 仕組み（両翼包囲、ロシア歩兵の粘り、街道への脱出、ザクセン軍の
// 配色・号令など）だけを置く。
"use strict";

const ESCAPE_HEXES = SCENARIO.escapeHexes; // 連合軍の退路（フラウシュタットへの街道の出口、上端）
const ESCAPE_CAPACITY = 4; // 1ターンに退路から脱出できる連合軍ユニット数

function isEscapeHex(col, row) {
return ESCAPE_HEXES.some(([c, r]) => c === col && r === row);
}

function tryEscape(unit) {
if (unit.side!== "allied") return false;
if (state.roadCut) return false; // 退路の街道はスウェーデン軍に断たれている
if (!isEscapeHex(unit.col, unit.row)) return false;
if (state.crossings >= ESCAPE_CAPACITY) return false;
unit.escaped = true;
bumpOcc();
state.crossings++;
log(`　連合軍の${unit.name} は街道を北へ脱出した（今ターン ${state.crossings}/${ESCAPE_CAPACITY}）。`);
updateStatus();
return true;
}

function drawMarshDecor(ctx, x, y, c, r) {
  // 氷の張った面と、枯れた葦の束
  ctx.fillStyle = "rgba(240,246,248,0.55)";
  ctx.beginPath();
  ctx.ellipse(x, y + 3, 15, 7, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(120,110,80,0.8)";
  ctx.lineWidth = 1.1;
  for (let i = 0; i < 3; i++) {
    const bx = x - 9 + hash2(c * 3 + i, r, 41) * 18;
    ctx.beginPath();
    ctx.moveTo(bx, y + 6);
    ctx.lineTo(bx - 1.5, y - 3 - hash2(c, r + i, 42) * 4);
    ctx.moveTo(bx, y + 6);
    ctx.lineTo(bx + 1.5, y - 2 - hash2(c + i, r, 43) * 4);
    ctx.stroke();
  }
}

function drawVillageDecor(ctx, x, y, c, r) {
  // 小さな家屋2棟（壁と雪の屋根）
  for (let i = 0; i < 2; i++) {
    const hx = x - 11 + i * 13 + hash2(c + i, r, 51) * 3;
    const hy = y - 4 + i * 8;
    ctx.fillStyle = "#8a6f4d";
    ctx.fillRect(hx, hy, 10, 7);
    ctx.fillStyle = "#f4f6f2";
    ctx.beginPath();
    ctx.moveTo(hx - 1.5, hy);
    ctx.lineTo(hx + 5, hy - 5);
    ctx.lineTo(hx + 11.5, hy);
    ctx.closePath();
    ctx.fill();
  }
}

function victoryPoints() {
const rusCompDead = countSide("allied", u =>!u.alive && isCompany(u));
const rusCmdDead = countSide("allied", u =>!u.alive && u.type === "cmd");
const rusGenDead = countSide("allied", u =>!u.alive && u.type === "gen");
const rusEscaped = countSide("allied", u => u.escaped);
const rusRemaining = countSide("allied", u => onMap(u));
const sweCompDead = countSide("sweden", u =>!u.alive && isCompany(u));
const sweCmdDead = countSide("sweden", u =>!u.alive && u.type === "cmd");
const sweGenDead = countSide("sweden", u =>!u.alive && u.type === "gen");
const beyond = Math.min(8, countSide("sweden", u => onMap(u) && isCompany(u) && u.row <= SCENARIO.breachRow));
const captured = state.collapse? rusRemaining: 0;
const sweVP = rusCompDead + rusCmdDead + rusGenDead * 3 + captured + beyond;
const rusVP = sweCompDead * 2 + sweCmdDead + sweGenDead * 4 + rusEscaped +
(state.breachNoted? 0: 10);
return { sweVP, rusVP, rusCompDead, rusEscaped, captured, sweCompDead, beyond};
}

function judgeByPoints(prefix) {
const vp = victoryPoints();
const diff = vp.sweVP - vp.rusVP;
const detail = `（VP スウェーデン ${vp.sweVP} ― 連合軍 ${vp.rusVP}。連合軍中隊壊滅 ${vp.rusCompDead}、捕虜 ${vp.captured}、脱出 ${vp.rusEscaped}、瑞軍中隊壊滅 ${vp.sweCompDead}）`;
if (diff >= 30) endGame("sweden", "スウェーデン軍の決定的勝利", `${prefix}連合軍は包囲され壊滅した。「近代のカンネー」と呼ばれる結末である。${detail}`);
else if (diff >= 18) endGame("sweden", "スウェーデン軍の勝利", `${prefix}連合軍は大損害を受けて崩壊し、戦場はスウェーデン軍のものとなった。${detail}`);
else if (diff >= 7) endGame("sweden", "スウェーデン軍の小勝利", `${prefix}スウェーデン軍は戦線を破ったが、連合軍の多くは退路を確保した。${detail}`);
else if (diff > -7) endGame("draw", "引き分け", `${prefix}両軍とも決め手を欠き、雪原の戦いは痛み分けに終わった。${detail}`);
else if (diff > -18) endGame("allied", "連合軍の勝利", `${prefix}陣地線は持ちこたえ、スウェーデン軍の包囲は失敗した。${detail}`);
else endGame("allied", "連合軍の決定的勝利", `${prefix}スウェーデン軍は手痛い敗北を喫し、シレジアから退いていった。${detail}`);
}

window.GAME_HOOKS = {
  // 縦隊の半分化は「後段」方式（facingAdjusted で結果を半分にする）
  columnHalving: "late",
  // 防御修正: 総崩れの混乱と、ロシア歩兵の密集隊形（隣接する自軍の
  // ロシア歩兵中隊がいれば結束で+1）
  defenseAdjust(unit, s) {
    if (unit.side === "allied" && state.collapse) s -= 1; // 総崩れの混乱
    if (unit.rus && isInfantry(unit)) {
      const packed = state.units.some(v => v !== unit && onMap(v) && v.rus && isInfantry(v) &&
        distance(unit.col, unit.row, v.col, v.row) === 1);
      if (packed) s += 1;
    }
    return s;
  },
  // ロシア歩兵の粘り: 退却結果は退却せず、追加損害に変換される
  convertRetreat(defender, dRet) {
    if (defender.alive && dRet && defender.rus && isInfantry(defender)) {
      log(`　${defender.name} は退却を拒み、踏みとどまって損害を受けた。`);
      applyLoss(defender, 1);
      return 0;
    }
    return dRet;
  },
  // ゴーポーで崩れたロシア歩兵は退却せず、その場で白兵を受ける
  gapaBreakSpecial(attacker, defender) {
    if (defender.rus && isInfantry(defender)) {
      log(`　${defender.name} は崩れながらも退却せず、踏みとどまった。`);
      if (defender.alive) resolveGapaMelee(attacker, defender, true);
      return true;
    }
    return false;
  },
  introLogs() {
    log("ゲーム開始。1706年2月13日（グレゴリオ暦）、シレジアのフラウシュタット東方の雪原。");
    log(flipped
      ? "1ヘックス＝1中隊（50m）。盤面はあなたの視点に合わせ180°回転表示で、画面の上が史実の西である。連合軍（あなた）は下に展開し、スウェーデン軍は上から攻め下りてくる。方位は右上の表示を参照。"
      : "1ヘックス＝1中隊（50m）。地図は回転表示で、画面の上が史実の東（フラウシュタット方面）である。スウェーデン軍は下（西）から上へ攻め上がる。");
    log("黄の楔がユニットの正面で、正面は楔の先にある2ヘックス。ユニットは棒で描かれ、横隊は正面と直交する横棒、縦隊は正面に沿う縦棒になる。旋回は兵種と隊形でコストが変わり、歩兵中隊は横隊／縦隊を切り替えられる（ボタンか F キー）。");
    log(`指揮範囲の設定は「${cmdRange.label}」（大隊長${cmdRange.bn}／将軍${cmdRange.gen}／総司令官${cmdRange.hq}ヘックス）。指揮官を選ぶと範囲が青く表示される。`);
    log(`AI難易度は「${AI_LEVEL_NAMES[aiLevel(state.player === "sweden" ? "allied" : "sweden")]}」（差は判断の質のみで、戦力・ダイスは変わらない）。`);
    log("レーンスケルドの軍が、ゲイエルスドルフとレールスドルフの間に布陣する連合軍に迫る。午前、両翼の騎兵が動き出した。");
    log(state.player === "sweden"
      ? "あなたはスウェーデン軍を指揮する。両翼の騎兵で包囲し、連合軍を殲滅せよ。スウェーデン軍に砲兵はない。"
      : "あなたはザクセン＝ロシア連合軍を指揮する。陣地線を守り、スウェーデン軍の包囲を防げ。退路は上端の街道のみ。");
  },
  statusInfo() {
    return {
      weather: "厳寒（晴れ）",
      morale: state.collapse ? "連合軍：総崩れ" : (state.shock > 0 ? `連合軍の動揺：${state.shock}` : ""),
      escape: state.collapse ? `退路：総崩れで殺到中（今ターンの脱出 ${state.crossings}/${ESCAPE_CAPACITY}）` : `退路：街道は開いている（今ターンの脱出 ${state.crossings}/${ESCAPE_CAPACITY}）`,
    };
  },
  // 脱出：上端の街道の出口から北へ。退路到達線を断たれると脱出できない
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
  onBreach() { addShock(2, "戦線の突破"); },
  // スウェーデン軍中隊が退路到達線（roadRow）に達すると退路が断たれる
  noteBreachExtra() {
    if (!state.roadCut) {
      const cut = state.units.some(u => onMap(u) && u.side === "sweden" &&
        isCompany(u) && u.row <= SCENARIO.roadRow);
      if (cut) {
        state.roadCut = true;
        addShock(2, "退路の街道への到達");
      }
    }
  },
  // 騎兵AIの固有行動：両翼騎兵が陣地線の両端を回り込んで背後へ抜ける
  aiCavSpecial(u) {
    if (u.side === "sweden" && (u.bn === "cav-n" || u.bn === "cav-s")) {
      const wp = u.bn === "cav-n" ? { col: 2, row: 3 } : { col: 27, row: 3 };
      if (u.row > 5) {
        const foeW = bestAttackTarget(u);
        if (foeW && effectiveRatio(u, foeW) >= 0.9) { resolveCombat(u, foeW); return true; }
        moveToward(u, (c, r) => {
          let s = distance(c, r, wp.col, wp.row) * 100 + terrainAt(c, r).cost;
          if (distance(c, r, wp.col, wp.row) > 1 && inEnemyZoc(c, r, u.side)) s += 15;
          return s;
        }, { aspect: true });
        const foeB = bestAttackTarget(u);
        if (foeB && effectiveRatio(u, foeB) >= 0.9) resolveCombat(u, foeB);
        return true;
      }
    }
    return false;
  },
  // 配色：ザクセン軍は赤、ロシア軍は緑、スウェーデン軍は青
  unitColors(u) {
    if (u.side === "sweden") return { base: "#26548f", dark: "#16345c", key: "swe", bar0: "#2a63a8", bar1: "#1a3f6e" };
    if (u.nation === "rus") return { base: "#2f5c3a", dark: "#1d3a24", key: "rus", bar0: "#3a7048", bar1: "#22452b" };
    return { base: "#8f231a", dark: "#571209", key: "sax", bar0: "#a52a21", bar1: "#6e1a12" };
  },
  // 情報欄のイラストは国民別に出し分ける
  unitArtSrc(u) {
    const target = u || state.selected;
    if (!target) return state.player === "allied" ? "images/saxon-infantry.webp" : "images/swedish-infantry.webp";
    if (target.side === "sweden") {
      return target.type === "cav" ? "images/swedish-cavalry.webp" : "images/swedish-infantry.webp";
    }
    if (target.type === "art") return "images/saxon-artillery.webp";
    if (target.type === "cav") return "images/saxon-cavalry.webp";
    return target.nation === "rus" ? "images/russian-infantry.webp" : "images/saxon-infantry.webp";
  },
  victoryPoints,
  judgeByPoints,
  // 固有の地形装飾：湿地と村
  drawDecorExtra(ctx, ch, x, y, c, r) {
    if (ch === "m") { drawMarshDecor(ctx, x, y, c, r); return true; }
    if (ch === "V") { drawVillageDecor(ctx, x, y, c, r); return true; }
    return false;
  },
};
