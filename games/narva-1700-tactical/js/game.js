// ナルヴァ 1700・戦術級 — 作品固有の関数群（GAME_HOOKS）
// エンジン本体は shared/js/engine.js。ここにはナルヴァ固有の仕組み
// （カンペルホルム橋と脱出、吹雪、総崩れへの反応、橋への殺到）だけを置く。
"use strict";

const BRIDGE = SCENARIO.bridge;
const EAST_BANK = SCENARIO.eastBank;
const BRIDGE_CAPACITY = 5; // 1ターンに橋を渡って脱出できるロシア軍ユニット数

function tryEscape(unit) {
if (unit.side!== "russia" || state.bridgeDown) return false;
if (unit.col!== BRIDGE.col || unit.row!== BRIDGE.row) return false;
if (state.crossings >= BRIDGE_CAPACITY) return false;
if (unitAt(EAST_BANK.col, EAST_BANK.row)) return false;
unit.col = EAST_BANK.col; unit.row = EAST_BANK.row;
unit.escaped = true;
bumpOcc();
state.crossings++;
log(`　ロシア軍の${unit.name} はカンペルホルム橋を渡って脱出した（今ターン ${state.crossings}/${BRIDGE_CAPACITY}）。`);
updateStatus();
return true;
}

function checkBridgeCrowd() {
if (state.bridgeDown ||!state.collapse) return;
const near1 = state.units.filter(u => onMap(u) && u.side === "russia" &&
distance(u.col, u.row, BRIDGE.col, BRIDGE.row) <= 1).length;
const near2 = state.units.filter(u => onMap(u) && u.side === "russia" &&
distance(u.col, u.row, BRIDGE.col, BRIDGE.row) <= 2).length;
if (near1 >= 6 || near2 >= 10) {
const die = GameRNG.die();
if (die <= 3) {
state.bridgeDown = true;
const onBridge = unitAt(BRIDGE.col, BRIDGE.row);
log(`⚠ カンペルホルム橋が逃亡兵の重みで崩落した（判定ダイス${die}）。`);
if (onBridge) {
onBridge.alive = false;
bumpOcc();
log(`　橋の上にいた${onBridge.name} は川に落ちて壊滅した。`);
if (onBridge.side === "russia") addShock(1, "落橋");
}
sfx("alarm");
updateStatus();
} else {
log(`　カンペルホルム橋は殺到する兵の重みに軋みながらも持ちこたえた（判定ダイス${die}）。`);
}
}
}

function victoryPoints() {
const rusCompDead = countSide("russia", u =>!u.alive && isCompany(u));
const rusCmdDead = countSide("russia", u =>!u.alive && u.type === "cmd");
const rusGenDead = countSide("russia", u =>!u.alive && u.type === "gen");
const rusEscaped = countSide("russia", u => u.escaped);
const rusRemaining = countSide("russia", u => onMap(u));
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
const detail = `（VP スウェーデン ${vp.sweVP} ― ロシア ${vp.rusVP}。露軍中隊壊滅 ${vp.rusCompDead}、捕虜 ${vp.captured}、脱出 ${vp.rusEscaped}、瑞軍中隊壊滅 ${vp.sweCompDead}）`;
if (diff >= 35) endGame("sweden", "スウェーデン軍の決定的勝利", `${prefix}ロシア包囲軍は壊滅し、ナルヴァの包囲は解かれた。史実に迫る結末である。${detail}`);
else if (diff >= 20) endGame("sweden", "スウェーデン軍の勝利", `${prefix}ロシア軍は大きな損害を受けて退き、包囲は解かれた。${detail}`);
else if (diff >= 8) endGame("sweden", "スウェーデン軍の小勝利", `${prefix}スウェーデン軍は築城線を破ったが、ロシア軍の多くは残った。包囲の帰趨はなお予断を許さない。${detail}`);
else if (diff > -8) endGame("draw", "引き分け", `${prefix}両軍とも決め手を欠き、吹雪の中の戦いは痛み分けに終わった。${detail}`);
else if (diff > -20) endGame("russia", "ロシア軍の勝利", `${prefix}築城線は持ちこたえ、スウェーデン軍の強襲は頓挫した。${detail}`);
else endGame("russia", "ロシア軍の決定的勝利", `${prefix}スウェーデン救援軍は手痛い敗北を喫し、ナルヴァの運命は決した。${detail}`);
}

window.GAME_HOOKS = {
  // 防御修正: 吹雪（ロシア軍の顔を打ち銃火が効かない）と総崩れの混乱
  defenseAdjust(unit, s) {
    if (unit.side === "russia" && isBlizzard()) s -= 1;
    if (unit.side === "russia" && state.collapse) s -= 1;
    return s;
  },
  // 射撃修正: 吹雪でロシア軍の銃火が乱れる
  fireAdjust(attacker, s) {
    if (attacker.side === "russia" && isBlizzard()) s -= 1;
    return s;
  },
  // ゴーポー迎撃射撃の修正: 吹雪で迎撃が鈍る
  interceptAdjust(defender, loss) {
    if (defender.side === "russia" && isBlizzard()) loss -= 1;
    return loss;
  },
  introLogs() {
    log("ゲーム開始。1700年11月30日（グレゴリオ暦）、ナルヴァ西方の雪原。");
    log(flipped
      ? "1ヘックス＝1中隊（50m）。盤面はあなたの視点に合わせ180°回転表示で、画面の上が史実の西である。ロシア軍（あなた）は下に展開し、スウェーデン軍は上から攻め下りてくる。方位は右上の表示を参照。"
      : "1ヘックス＝1中隊（50m）。地図は回転表示で、画面の上が史実の東（ナロヴァ川）である。スウェーデン軍は下から上へ攻め上がる。");
    log("黄の楔がユニットの正面で、正面は楔の先にある2ヘックス。ユニットは棒で描かれ、横隊は正面と直交する横棒、縦隊は正面に沿う縦棒になる。旋回は兵種と隊形でコストが変わり、歩兵中隊は横隊／縦隊を切り替えられる（ボタンか F キー）。");
    log(`指揮範囲の設定は「${cmdRange.label}」（大隊長${cmdRange.bn}／将軍${cmdRange.gen}／総司令官${cmdRange.hq}ヘックス）。指揮官を選ぶと範囲が青く表示される。`);
    log(`AI難易度は「${AI_LEVEL_NAMES[aiLevel(state.player === "sweden" ? "russia" : "sweden")]}」（差は判断の質のみで、戦力・ダイスは変わらない）。`);
    log("カール12世の救援軍が、包囲中のロシア軍の環状築城線に迫る。午後、強襲が始まる。");
    log(`第${SCENARIO.blizzardFrom}ターンからは吹雪が戦場を覆い、ロシア軍の射撃を妨げる。`);
    log(state.player === "sweden"
      ? "あなたはスウェーデン軍を指揮する。築城線を突破し、包囲軍を崩壊させよ。"
      : "あなたはロシア軍を指揮する。築城線を守り、強襲を撃退せよ。退路は上部左のカンペルホルム橋のみ。");
  },
  statusInfo() {
    return {
      weather: isBlizzard() ? "❄ 吹雪" : "曇天",
      morale: state.collapse ? "露軍：総崩れ" : (state.shock > 0 ? `露軍の動揺：${state.shock}` : ""),
      escape: state.bridgeDown ? "橋：崩落" : `橋：健在（今ターンの脱出 ${state.crossings}/${BRIDGE_CAPACITY}）`,
    };
  },
  // 脱出：カンペルホルム橋を渡って対岸（東岸）へ
  escape: {
    side: "russia",
    tryEscape,
    blocksMovement(c, r) {
      if (c === EAST_BANK.col && r === EAST_BANK.row) return true;
      if (state.bridgeDown && c === BRIDGE.col && r === BRIDGE.row) return true;
      return false;
    },
    routGoal() { return SCENARIO.bridge; },
    routBlocked() { return state.bridgeDown; },
    infoHint(u) {
      return (u.side === "russia" && u.col === BRIDGE.col && u.row === BRIDGE.row && !state.bridgeDown
        ? `<br>橋の上にいる。フェイズ終了時に枠があれば対岸へ脱出する（今ターン ${state.crossings}/${BRIDGE_CAPACITY}）。` : "");
    },
  },
  crowdCheck: checkBridgeCrowd, // 総崩れ時の橋への殺到（橋の崩落判定）
  onBreach() { addShock(2, "築城線の突破"); },
  onNewTurn() {
    if (state.turn === SCENARIO.blizzardFrom) log("❄ 吹雪が戦場を覆った。雪はロシア軍の顔を打ち、その銃火を乱している。スウェーデン軍は風を背に進む。");
  },
  // 騎兵AIの固有行動：左翼騎兵は橋の手前を抑え、橋側竜騎兵は橋を守る
  aiCavSpecial(u) {
    const approach = SCENARIO.bridgeApproach;
    // スウェーデン左翼騎兵: カンペルホルム橋の手前を抑えて退路を断つ
    if (u.side === "sweden" && u.bn === "cav-n") {
      if (distance(u.col, u.row, approach.col, approach.row) > 1) {
        moveToward(u, (c, r) => {
          let s = distance(c, r, approach.col, approach.row) * 100 + terrainAt(c, r).cost;
          if (distance(c, r, approach.col, approach.row) > 1 && inEnemyZoc(c, r, u.side)) s += 15;
          return s;
        });
      }
      const foeB = bestAttackTarget(u);
      if (foeB && effectiveRatio(u, foeB) >= 0.9) resolveCombat(u, foeB);
      return true;
    }
    // ロシア橋側竜騎兵: 橋の手前を守る
    if (u.side === "russia" && u.bn === "drag-n") {
      const threat = state.units.some(v => onMap(v) && v.side === "sweden" &&
        distance(v.col, v.row, approach.col, approach.row) <= 5);
      if (threat && distance(u.col, u.row, approach.col, approach.row) > 1) {
        moveToward(u, (c, r) => distance(c, r, approach.col, approach.row) * 100 + terrainAt(c, r).cost);
      }
      const foeD = bestAttackTarget(u);
      if (foeD && effectiveRatio(u, foeD) >= 0.9) resolveCombat(u, foeD);
      return true;
    }
    return false;
  },
  victoryPoints,
  judgeByPoints,
  // 絵図の上に重ねる変化：橋が落ちた場合だけ壊れた橋の装飾を描く
  drawPaintingOverlay(ctx, ch, x, y) {
    if (ch !== "B" || !state.bridgeDown) return;
    if (flipped) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.PI);
      drawBridgeDecor(ctx, 0, 0);
      ctx.restore();
    } else {
      drawBridgeDecor(ctx, x, y);
    }
  },
};
