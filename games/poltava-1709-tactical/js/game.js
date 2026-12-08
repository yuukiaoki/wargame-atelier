// ポルタヴァ 1709・戦術級 — 作品固有の関数群（GAME_HOOKS）
// エンジン本体は shared/js/engine.js。ここにはポルタヴァ固有の仕組み
// （堡塁線、ロース隊の分離と孤立、負傷したカール12世、下端からの
// 離脱など）だけを置く。
"use strict";

const WITHDRAW_ROW = SCENARIO.withdrawRow; // スウェーデン軍が離脱できる行（画面下端）

function isIsolatedFoe(v) {
const grp = v.grp || v.bn;
return !state.units.some(w => onMap(w) && w!== v && w.side === v.side &&
isCompany(w) && (w.grp || w.bn)!== grp &&
distance(v.col, v.row, w.col, w.row) <= 3);
}

function tryEscape(unit) {
if (unit.side!== "sweden") return false;
if (unit.row < WITHDRAW_ROW) return false;
unit.escaped = true;
bumpOcc();
state.crossings++;
log(`　スウェーデン軍の${unit.name} は下端から離脱し、プシカリフカ方面へ退いた（今ターン ${state.crossings} 隊目）。`);
updateStatus();
return true;
}

function drawRedoubtDecor(ctx, x, y, c, r, unfinished) {
  ctx.save();
  ctx.translate(x, y);
  // 壕の影（攻め手側＝下）
  ctx.fillStyle = "rgba(70,55,30,0.35)";
  ctx.beginPath();
  ctx.ellipse(1, 9, 12, 4.5, 0, 0, Math.PI * 2);
  ctx.fill();
  // 稜堡（張り出しを持つ星形）
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const ang = -Math.PI / 2 + i * Math.PI / 5;
    const rad = i % 2 === 0 ? 13 : 8.5;
    const px = Math.cos(ang) * rad, py = Math.sin(ang) * rad * 0.82;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = unfinished ? "rgba(150,118,70,0.55)" : "rgba(122,95,52,0.85)";
  ctx.fill();
  ctx.strokeStyle = unfinished ? "rgba(96,74,40,0.5)" : "rgba(84,62,32,0.8)";
  ctx.lineWidth = 1.4;
  ctx.stroke();
  // 内側の土盛り
  ctx.beginPath();
  ctx.ellipse(0, -1, 6.5, 5, 0, 0, Math.PI * 2);
  ctx.fillStyle = unfinished ? "rgba(168,134,80,0.6)" : "rgba(150,120,68,0.9)";
  ctx.fill();
  // 杭（下＝攻め手側へ向けて。未完成は2本だけ）
  ctx.strokeStyle = "#5d4630";
  ctx.lineWidth = 1.5;
  const stakes = unfinished ? [-0.5, 0.5] : [-1, -0.34, 0.34, 1];
  for (const k of stakes) {
    ctx.beginPath();
    ctx.moveTo(k * 6, 5);
    ctx.lineTo(k * 6 - 2, 12);
    ctx.stroke();
  }
  ctx.restore();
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
const captured = 0; // 総崩れによる捕虜はない（1709年のロシア軍は崩れない）
const sweEscaped = countSide("sweden", u => u.escaped && isCompany(u));
const sweVP = rusCompDead + rusCmdDead + rusGenDead * 3 + captured + beyond;
const rusVP = sweCompDead + Math.floor(sweCompDead / 2) + sweCmdDead + sweGenDead * 4 + // 瑞軍中隊の壊滅は1.5倍で数える（攻め手の損害は重い）
(state.breachNoted? 0: 10); // 本陣を守り切れば+10。離脱（温存）した瑞軍中隊は露軍の得点にならない
return { sweVP, rusVP, rusCompDead, rusEscaped, captured, sweCompDead, beyond, sweEscaped};
}

function judgeByPoints(prefix) {
const vp = victoryPoints();
const diff = vp.sweVP - vp.rusVP;
const detail = `（VP スウェーデン ${vp.sweVP} ― ロシア ${vp.rusVP}。露軍中隊壊滅 ${vp.rusCompDead}、瑞軍中隊壊滅 ${vp.sweCompDead}、瑞軍の離脱 ${vp.sweEscaped}）`;
// 引き分け条件（設計メモの指定）: スウェーデン軍が開始時の中隊の
// 半数以上を離脱させて温存し、ロシア軍が決定的なVP差（20超）を
// つけていない場合は、壊滅を免れた撤退として引き分けとする。
const sweStart = state.sweStartCompanies || 0;
if (sweStart > 0 && vp.sweEscaped * 2 >= sweStart && diff > -20) {
endGame("draw", "引き分け", `${prefix}スウェーデン軍は壊滅を免れて戦場を離れ、ロシア軍は野戦で優勢だったものの敵軍を捕捉できなかった。史実に近い結末である。${detail}`);
return;
}
if (diff >= 35) endGame("sweden", "スウェーデン軍の決定的勝利", `${prefix}ロシア軍本陣は陥ち、主力は大きな損害を受けた。史実を覆す結末である。${detail}`);
else if (diff >= 20) endGame("sweden", "スウェーデン軍の勝利", `${prefix}堡塁線は破られ本陣は割れた。ロシア軍はポルタヴァを放棄せざるを得ない。${detail}`);
else if (diff >= 8) endGame("sweden", "スウェーデン軍の小勝利", `${prefix}スウェーデン軍は本陣に食い込んだが、ロシア軍の主力を崩すには至らなかった。${detail}`);
else if (diff > -8) endGame("draw", "引き分け", `${prefix}両軍とも決め手を欠き、夏の草原の戦いは痛み分けに終わった。${detail}`);
else if (diff > -20) endGame("russia", "ロシア軍の勝利", `${prefix}堡塁線と本陣は持ちこたえ、スウェーデン軍の強襲は頓挫した。${detail}`);
else endGame("russia", "ロシア軍の決定的勝利", `${prefix}スウェーデン軍は手痛い敗北を喫し、ウクライナにおける攻勢は終わった。史実に近い結末である。${detail}`);
}

window.GAME_HOOKS = {
  // 移動力の上書き: 負傷して輿に乗るカール12世は移動が遅い
  baseMp(u) { return u.litter ? 4 : null; },
  // 指揮範囲の上書き: 負傷したカールの指揮範囲は将軍並みに低下する
  cmdRadius(u) { return (u.type === "gen" && u.hq && u.litter) ? cmdRange.gen : null; },
  initState() {
    state.sweStartCompanies = state.units.filter(u => u.side === "sweden" && isCompany(u)).length; // 離脱による引き分け判定の分母
  },
  // 防御修正: 吹雪・総崩れ（本作では実質無効）と、ロース隊の孤立
  // （分離部隊は、別の大隊群の味方中隊が3ヘックス以内にいない間、防御-1）
  defenseAdjust(unit, s) {
    if (unit.side === "russia" && isBlizzard()) s -= 1;
    if (unit.side === "russia" && state.collapse) s -= 1;
    if (unit.detached) {
      const grp = unit.grp || unit.bn;
      const supported = state.units.some(v => onMap(v) && v !== unit && v.side === unit.side &&
        isCompany(v) && (v.grp || v.bn) !== grp &&
        distance(unit.col, unit.row, v.col, v.row) <= 3);
      if (!supported) s -= 1;
    }
    return s;
  },
  fireAdjust(attacker, s) {
    if (attacker.side === "russia" && isBlizzard()) s -= 1;
    return s;
  },
  interceptAdjust(defender, loss) {
    if (defender.side === "russia" && isBlizzard()) loss -= 1;
    return loss;
  },
  introLogs() {
    log("ゲーム開始。1709年7月8日（グレゴリオ暦）、ポルタヴァ西方の草原。夜明けの攻撃が始まる。");
    log(flipped
      ? "1ヘックス＝1中隊（50m）。盤面はあなたの視点に合わせ180°回転表示で、画面の上が史実の北である。ロシア軍（あなた）は下に展開し、スウェーデン軍は上から攻め下りてくる。方位は右上の表示を参照。"
      : "1ヘックス＝1中隊（50m）。地図は180度回転表示で、画面の上が史実の南（ポルタヴァ方面）である。スウェーデン軍は下から上へ攻め上がる。");
    log("黄の楔がユニットの正面で、正面は楔の先にある2ヘックス。ユニットは棒で描かれ、横隊は正面と直交する横棒、縦隊は正面に沿う縦棒になる。旋回は兵種と隊形でコストが変わり、歩兵中隊は横隊／縦隊を切り替えられる（ボタンか F キー）。");
    log(`指揮範囲の設定は「${cmdRange.label}」（大隊長${cmdRange.bn}／将軍${cmdRange.gen}／総司令官${cmdRange.hq}ヘックス）。指揮官を選ぶと範囲が青く表示される。`);
    log(`AI難易度は「${AI_LEVEL_NAMES[aiLevel(state.player === "sweden" ? "russia" : "sweden")]}」（差は判断の質のみで、戦力・ダイスは変わらない）。`);
    log("カール12世の軍は夜明けとともに、ロシア軍の堡塁線へ強襲をかける。ロース隊は既に線を抜けて分離している。");
    log("堡塁は正面からの突撃に強く（防御+3）、未完成の2基だけが弱い。素通りすれば側背から撃たれる。ロシア軍の練度は高く、1700年のような総崩れは起きない。");
    log(state.player === "sweden"
      ? "あなたはスウェーデン軍を指揮する。堡塁線を破って本陣を割り、ロシア軍主力を崩せ。窮地に陥れば下端（プシカリフカ方面）へ離脱して軍を温存することもできる。"
      : "あなたはロシア軍を指揮する。堡塁線と本陣を守り、強襲を撃退せよ。メンシコフの騎兵で孤立したロース隊を狩り、本陣の砲列で攻め手を砕く。");
  },
  statusInfo() {
    return {
      weather: "☀ 晴天（6月の朝）",
      morale: state.breachNoted ? "露軍本陣：突破された" : "露軍本陣：健在",
      escape: `瑞軍の離脱：今ターン ${state.crossings} 隊（累計 ${countSide("sweden", u => u.escaped)} 隊）`,
    };
  },
  // 離脱：スウェーデン軍が下端（プシカリフカ方面）から戦場を離れる
  escape: {
    side: "sweden",
    tryEscape,
    routGoal() { return SCENARIO.hqRefuge; },
    routBlocked() { return state.bridgeDown; },
    infoHint(u) {
      return (u.side === "sweden" && u.row >= WITHDRAW_ROW
        ? `<br>下端にいる。選択するかフェイズ終了時に、戦場から離脱して温存できる（離脱した中隊は露軍の得点にならない）。` : "");
    },
  },
  onBreach() { log("⚠ スウェーデン軍がロシア軍本陣の築城線に達した。"); },
  onNewTurn() {
    if (state.turn === 11) log("日は高くなってきた。戦いの帰趨は、堡塁線と本陣を巡る攻防に懸かっている。");
  },
  // 予備の解放条件（本作版）: 終盤か、分離部隊以外の中隊が解放線に達したら
  reserveReleased() {
    if (state.turn >= 16) return true;
    // 堡塁線を越えた（分離部隊ロース隊を除く）中隊が出たら予備温存を解く
    return state.units.some(v => onMap(v) && v.side === "sweden" &&
    isCompany(v) &&!v.detached && v.row <= SCENARIO.reserveReleaseRow);
  },
  // 騎兵の目標選定: ロシア騎兵は孤立したスウェーデン歩兵を優先して狙う
  aiCavTarget(u) {
    if (u.side === "russia") {
      return nearestFoe(u, v => isInfantry(v) && v.side === "sweden" && isIsolatedFoe(v)) ||
        nearestFoe(u);
    }
    return nearestFoe(u);
  },
  // スウェーデン軍中隊が全て消えた場合は点数判定に進む（離脱による温存がありうるため）
  onSweCompaniesGone() { judgeByPoints("戦場にスウェーデン軍の中隊は残っていない（壊滅または離脱）。"); },
  victoryPoints,
  judgeByPoints,
  // 固有の地形装飾：堡塁（完成・未完成）
  drawDecorExtra(ctx, ch, x, y, c, r) {
    if (ch === "B") { drawRedoubtDecor(ctx, x, y, c, r, false); return true; }
    if (ch === "b") { drawRedoubtDecor(ctx, x, y, c, r, true); return true; }
    return false;
  },
};
