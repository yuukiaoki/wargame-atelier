// プルート 1711・戦術級 — 作品固有の関数群（GAME_HOOKS）
// エンジン本体は shared/js/engine.js。ここにはプルート固有の
// 仕組み（取水と渇き、講和の成立、カール12世の強硬工作、環への
// 突入、ロシア軍の総崩れと河への敗走、タタールの河岸封鎖）だけを
// 置く。設計の正本は docs/pruth-1711-tactical-design.md、
// 実装記録は DESIGN-NOTES.md。
// 陣営スロットの対応：エンジンの「sweden」側＝オスマン軍（攻撃側）、
// 相手陣営（russia）＝ロシア軍（守備側）。表示名は SCENARIO.sideLabels。
"use strict";

const WATER_HEXES = SCENARIO.waterHexes; // プルート河岸の取水点
const CAMP = SCENARIO.campBox; // 野営陣地の環（列19〜26×行9〜18）
const ESCAPE_CAPACITY = 3; // 1ターンに河を渡って脱出できるロシア軍ユニット数
const THIRST_FROM_TURN = 10; // 渇きが進み始めるターン（21日の局面の抽象化）
const PEACE_BASE_TURN = 13; // 講和成立の判定を始めるターン
const PEACE_DELAYED_TURN = 17; // カール12世の工作で遅延した場合の成立ターン
const CHARLES_TURN = 13; // 強硬工作の成否を判定するターン
const CHARLES_THRESHOLD = 30; // 遅延の条件（ロシア中隊の壊滅数）

function isWaterHex(col, row) {
  return WATER_HEXES.some(([c, r]) => c === col && r === row);
}
function insideCamp(col, row) {
  return col >= CAMP.c0 && col <= CAMP.c1 && row >= CAMP.r0 && row <= CAMP.r1;
}
/* 環の内側（環そのものを含む）にオスマン歩兵中隊がいるか。
   騎兵の角への斬り込みだけでは「突入」とも「講和の妨げ」とも
   数えない（歩兵が環を破って初めて陣地戦の帰趨が決まる）。 */
function ottInsideCamp() {
  return state.units.some(u => onMap(u) && u.side === "sweden" && (u.type === "mus" || u.type === "pike") && insideCamp(u.col, u.row));
}
/* 環の内陣（環の内側の陣地内部）にいるオスマン歩兵中隊の数。
   環そのものの上での戦闘は講和を妨げない。内陣への小規模な
   踏み込み（2中隊まで）も交渉を止めないが、3中隊以上が内陣で
   戦闘を続ける間は講和は成立せず、環への突入の動揺も内陣への
   踏み込みで数える。 */
const INTERIOR = { c0: 20, c1: 25, r0: 10, r1: 17 };
function ottInsideInterior() {
  return state.units.some(u => onMap(u) && u.side === "sweden" && (u.type === "mus" || u.type === "pike")
    && u.col >= INTERIOR.c0 && u.col <= INTERIOR.c1 && u.row >= INTERIOR.r0 && u.row <= INTERIOR.r1);
}
function ottInteriorCount() {
  return countSide("sweden", u => onMap(u) && (u.type === "mus" || u.type === "pike")
    && u.col >= INTERIOR.c0 && u.col <= INTERIOR.c1 && u.row >= INTERIOR.r0 && u.row <= INTERIOR.r1);
}
function rusCompaniesDestroyed() {
  return countSide("russia", u => !u.alive && !u.pending && isCompany(u) && !u.escaped);
}

/* ===== 脱出（総崩れ時の河への敗走） =====
   ロシア軍が総崩れしたら、兵は取水点の河岸からプルートを渡って
   脱出を試みる。講和による撤退は対局終了として扱うため、脱出は
   総崩れのときに限る。砲兵は渡河できず置き去りになる。 */
function tryEscape(unit) {
  if (unit.side !== "russia") return false;
  if (!state.collapse) return false;
  if (unit.type === "art") return false;
  if (!isWaterHex(unit.col, unit.row)) return false;
  if (state.crossings >= ESCAPE_CAPACITY) return false;
  unit.escaped = true;
  unit.alive = false;
  bumpOcc();
  state.crossings++;
  log(`　ロシア軍の${unit.name} はプルートを渡って対岸へ逃れた（今ターン ${state.crossings}/${ESCAPE_CAPACITY}）。`);
  updateStatus();
  return true;
}
/* 河岸の取水点がすべてオスマン中隊に押さえられていれば敗走は封じられる */
function routBlockedNow() {
  return WATER_HEXES.every(([c, r]) => {
    const u = unitAt(c, r);
    return u && u.side === "sweden";
  });
}

/* ===== 退却の向き直し =====
   総崩れが始まったら、ロシア軍の盤上全ユニットは河（東）を向く。
   エンジンの敗走移動は正面方向への移動を前提に旋回コストを課す
   ため、西や南を向いたままでは河岸へ退けない。判定は盤面の状態
   だけで行い、乱数は使わない（ヘルシンボリと同じ作法）。 */
function faceRoutEast() {
  if (!state.collapse) return;
  for (const u of state.units) {
    if (onMap(u) && u.side === "russia") u.face = u.row <= 14 ? 0 : 5;
  }
}

/* ===== 取水と渇き =====
   史実ではオスマン軍（特に対岸と河岸のタタール）が水の入手を
   妨げ、ロシア軍は渇きと飢えに追い詰められた。ターン10以降、
   取水点にロシア中隊がいなければ渇きが進み、ロシア全中隊に
   隊形の乱れ1を与える（指揮下の部隊は自軍フェイズ開始時に
   回復しうる。エンジン標準）。渇き3以上で隊形の乱れが広がり、
   6以上では動揺も深まる。 */
function processThirst() {
  if (state.turn < THIRST_FROM_TURN) return;
  const held = state.units.some(u => onMap(u) && u.side === "russia" && isCompany(u) && isWaterHex(u.col, u.row));
  if (held) {
    if (state.thirst > 0) {
      state.thirst--;
      log("　ロシア軍の給水隊がタタールの目を盗んでプルートの水を確保した。渇きはやや和らいだ。");
    }
  } else {
    state.thirst++;
    log(`　ロシア軍は水を得られていない。渇きと飢えが軍を蝕む（渇き ${state.thirst}）。`);
    if (state.thirst >= 6) addShock(1, "渇きと飢え");
  }
  if (state.thirst >= 3) {
    for (const u of state.units) {
      if (onMap(u) && u.side === "russia" && isCompany(u)) {
        u.disorderTurns = Math.max(u.disorderTurns || 0, 1);
      }
    }
  }
}

/* ===== カール12世の強硬工作 =====
   講和の直前、ベンデルのカール12世の使者ポニャトフスキが大宰相に
   ロシア軍の殲滅と強硬条件を迫った。ロシア軍の損害が大きければ
   大宰相は交渉を引き延ばし、講和の成立が遅れる（決定的判定）。 */
function processCharles() {
  if (state.turn !== CHARLES_TURN || state.charlesDone) return;
  state.charlesDone = true;
  if (rusCompaniesDestroyed() >= CHARLES_THRESHOLD) {
    state.peaceTurn = PEACE_DELAYED_TURN;
    log("　ベンデルのカール12世の使者ポニャトフスキが大宰相のもとへ駆けつけ、ロシア軍の殲滅と強硬な講和条件を迫った。大宰相は交渉を引き延ばした。戦闘は続く。");
  } else {
    log("　カール12世の使者が講和への介入を図ったが、ロシア軍の損害はまだ浅く、大宰相は予定どおり交渉を進める構えを見せた。");
  }
}

/* ===== 講和の成立 =====
   成立ターン以降、各ターンの終わりに判定する。環の内側に
   オスマン中隊がおらず、ロシア軍が総崩れしていなければ、講和が
   成立して対局を終える（ロシア軍は武装したまま撤退する）。
   判定は crowdCheck（ロシア軍フェイズの終了時）で行う。 */
function processPeace() {
  if (state.peaceDone || state.collapse) return;
  if (state.turn < state.peaceTurn) return;
  const rusLeft = countSide("russia", u => onMap(u) && isCompany(u));
  const ottLeft = countSide("sweden", u => onMap(u) && isCompany(u));
  if (rusLeft === 0 || ottLeft === 0) return; // 全滅の決着はエンジン標準の判定に任せる
  if (ottInteriorCount() >= 3) return; // 内陣で大規模な戦闘が続く間は成立しない
  state.peaceDone = true;
  judgeByPoints("講和が成立した。シャフィーロフの交渉により、ロシア軍は武装したまま北への撤退を認められた。");
}

// ---------- 地形の装飾 ----------
function drawVillageDecor(ctx, x, y, c, r) {
  // 家屋と天幕（7月の戦いのため雪は載せない）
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
  // 河岸の葦と水たまり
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
  // 川面の流れ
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
}

// ---------- 勝利点 ----------
// オスマン軍の目的は、講和が成立する前にロシア軍を降伏・壊滅に
// 追い込むこと。ロシア軍の目的は、軍を残したまま講和で脱出する
// こと。ロシア軍が総崩れした場合は、盤上に残るロシア中隊を捕虜、
// 砲兵を鹵獲砲として数える（史実では講和のため砲は失われなかった。
// 鹵獲は総崩れの帰結としてのみ数える）。
function victoryPoints() {
  const isGen = u => u.type === "gen" || u.general;
  const dead = (side, pred) => countSide(side, u => !u.alive && !u.pending && !u.escaped && pred(u));
  const rusInfDead = dead("russia", u => (u.type === "mus" || u.type === "pike") && !isGen(u));
  const rusCavDead = dead("russia", u => u.type === "cav" && !isGen(u));
  const rusGenDead = dead("russia", u => isGen(u));
  const peterDead = state.units.some(u => u.hq && !u.alive && !u.pending && !u.escaped) ? 1 : 0;
  const capturedArt = state.collapse ? countSide("russia", u => onMap(u) && u.type === "art") : 0;
  const prisoners = state.collapse ? countSide("russia", u => onMap(u) && isCompany(u) && !isGen(u)) : 0;
  const ottInfDead = dead("sweden", u => (u.type === "mus" || u.type === "pike") && !isGen(u));
  const ottCavDead = dead("sweden", u => u.type === "cav" && !isGen(u));
  const ottGenDead = dead("sweden", u => isGen(u));
  const ottArtDead = dead("sweden", u => u.type === "art");
  const rusCompDead = rusInfDead + rusCavDead;
  const ottCompDead = ottInfDead + ottCavDead;
  const preserveBonus = state.collapse ? 0 : (rusCompDead <= 10 ? 10 : rusCompDead <= 18 ? 5 : 0);
  const ottVP = Math.floor(rusInfDead * 7 / 5) + rusCavDead + rusGenDead * 4 + peterDead * 6 + capturedArt * 2 + prisoners;
  const rusVP = Math.floor(ottCompDead / 2) + ottGenDead * 4 + ottArtDead * 3 + preserveBonus;
  return {
    sweVP: ottVP, foeVP: rusVP, ottVP, rusVP,
    rusInfDead, rusCavDead, rusGenDead, peterDead, capturedArt, prisoners,
    ottInfDead, ottCavDead, ottGenDead, ottArtDead, rusCompDead, ottCompDead, preserveBonus,
  };
}

function judgeByPoints(prefix) {
  const vp = victoryPoints();
  const diff = vp.rusVP - vp.ottVP;
  let level = diff >= 18 ? 3 : diff >= 10 ? 2 : diff >= 5 ? 1 : diff > -5 ? 0 : diff > -10 ? -1 : diff > -18 ? -2 : -3;
  // 総崩れした軍に勝利はない（捕虜と鹵獲砲の計上と合わせた制限）
  if (state.collapse) level = Math.min(level, -2);
  // 全滅した側に勝利はない（点数の重み付けと独立した制限）
  const ottLeftNow = countSide("sweden", u => onMap(u) && isCompany(u));
  const rusLeftNow = countSide("russia", u => onMap(u) && isCompany(u));
  if (ottLeftNow === 0 && !state.collapse) level = Math.max(level, 2);
  if (rusLeftNow === 0) level = -3;
  const detail = `（VP ロシア ${vp.rusVP} ― オスマン ${vp.ottVP}。ロシア中隊壊滅 ${vp.rusCompDead}、オスマン中隊壊滅 ${vp.ottCompDead}、ロシア軍の温存ボーナス ${vp.preserveBonus}${state.collapse ? `、捕虜 ${vp.prisoners}、鹵獲砲 ${vp.capturedArt}` : ""}${vp.peterDead ? "、ピョートル1世は倒れた" : ""}）`;
  if (level === 3) endGame("russia", "ロシア軍の決定的勝利", `${prefix}オスマン軍は大損害を受けて包囲を解いた。ロシア軍は陣地と軍を守り抜き、ピョートルの威信は保たれた。${detail}`);
  else if (level === 2) endGame("russia", "ロシア軍の勝利", `${prefix}ロシア軍は軍の主力を残して危機を脱した。オスマン軍の攻勢は実を結ばなかった。${detail}`);
  else if (level === 1) endGame("russia", "ロシア軍の辛勝", `${prefix}ロシア軍は脱出に成功したが、損害は大きく、講和の条件は重い。${detail}`);
  else if (level === 0) endGame("draw", "引き分け", `${prefix}ロシア軍は壊滅を免れて脱出したが、アゾフの返還など講和の条件はオスマン側に有利だった。史実に近い決着である。${detail}`);
  else if (level === -1) endGame("sweden", "オスマン軍の辛勝", `${prefix}ロシア軍は脱出したものの手ひどく叩かれ、講和の条件はさらに重くなった。${detail}`);
  else if (level === -2 && state.collapse) endGame("sweden", "オスマン軍の勝利", `${prefix}ロシア軍は崩壊し、残兵は川へ逃れるか捕虜となった。大宰相は皇帝の軍を捕らえたに等しい戦果を挙げた。${detail}`);
  else if (level === -2) endGame("sweden", "オスマン軍の勝利", `${prefix}ロシア軍は脱出を許されたが、損害は甚大で、講和の条件はアゾフ返還にとどまらない苛烈なものとなった。大宰相の外交的勝利である。${detail}`);
  else if (level === -3 && state.peaceDone) endGame("sweden", "オスマン軍の決定的勝利", `${prefix}ロシア軍は壊滅寸前の損害を受け、屈辱的な条件で講和を結んで退いた。ピョートルの南下政策は潰えた。${detail}`);
  else endGame("sweden", "オスマン軍の決定的勝利", `${prefix}ピョートルの軍はプルート河畔で殲滅された。カール12世の望んだ帰結が、ここに実現した。${detail}`);
}

window.GAME_HOOKS = {
  initState() {
    state.thirst = 0;
    state.peaceTurn = PEACE_BASE_TURN;
    state.charlesDone = false;
    state.campBreached = false;
    state.peaceDone = false;
  },
  // 防御修正: 湿地・河岸の葦原の中（-1）の無防備さ。野営陣地の
  // 防御は地形値側で与える
  defenseAdjust(unit, s) {
    const ch = SCENARIO.map[unit.row] && SCENARIO.map[unit.row][unit.col];
    if (ch === "m") s -= 1;
    return s;
  },
  // 指揮範囲: 騎兵ユニットとして表現した将軍（バルダジ、
  // デヴレト・ギレイ）にも将軍の指揮範囲を持たせる
  cmdRadius(u) {
    if (u.general) return cmdRange.gen;
    return null;
  },
  // 騎兵AIの目標選定: スィパーヒーはまずロシア騎兵（竜騎兵）を
  // 追い、相手騎兵がいなければ最も近い敵へ向かう（陣地への正面
  // 突撃の回避。ヘルシンボリと同じ作法）。ロシア竜騎兵は標準。
  aiCavTarget(u) {
    if (u.side !== "sweden" || u.nation !== "ott") return nearestFoe(u);
    let best = null, bd = Infinity;
    for (const v of state.units) {
      if (!onMap(v) || v.side !== "russia" || v.type !== "cav") continue;
      const d = distance(u.col, u.row, v.col, v.row);
      if (d < bd) { bd = d; best = v; }
    }
    return best || nearestFoe(u);
  },
  // タタール騎兵の固有AI: 陣地へは突っ込まず、プルート河岸の
  // 取水点に張り付いてロシア軍の取水を妨げる。環の外に出てきた
  // ロシア中隊（取水隊など）が近ければ襲う。
  aiCavSpecial(u) {
    if (u.nation !== "tat") return false;
    if (tryAttackInPlace(u, true)) return true;
    const prey = nearestFoe(u, v => isCompany(v) && !insideCamp(v.col, v.row));
    if (prey && distance(u.col, u.row, prey.col, prey.row) <= 5) {
      moveToward(u, (c, r) => distance(c, r, prey.col, prey.row) * 100 + terrainAt(c, r).cost, {});
      tryAttackInPlace(u, true);
      return true;
    }
    let best = null, bd = Infinity;
    for (const [c, r] of WATER_HEXES) {
      const d = distance(u.col, u.row, c, r);
      if (d < bd) { bd = d; best = [c, r]; }
    }
    if (best && bd > 1) {
      moveToward(u, (c, r) => distance(c, r, best[0], best[1]) * 100 + terrainAt(c, r).cost, {});
      tryAttackInPlace(u, true);
    }
    return true;
  },
  // 難易度Aの予備大隊の解放：ターン16、または環への突入か
  // ロシア軍の総崩れが始まったら解放（波状攻撃の第二波）
  reserveReleased() {
    if (state.turn >= 16) return true;
    if (state.collapse) return true;
    return ottInsideCamp();
  },
  introLogs() {
    log("ゲーム開始。1711年7月19日、スタニレシュティ付近。プルートを渡ったオスマン軍が、野営陣地に籠もるピョートル1世のロシア軍を包囲した。ロシア軍の補給は尽きかけ、水は川にしかない。");
    log(flipped
      ? "1ヘックス＝1中隊（50m）。盤面はあなたの視点に合わせ180°回転表示で、画面の上が史実の南方（オスマン軍主力の来路）である。ロシア軍（あなた）は中央東寄りの野営陣地にあり、プルート川は画面の左に流れる。方位は右上の表示を参照。"
      : "1ヘックス＝1中隊（50m）。盤面は史実の方位どおり北を上にして表示し、画面の右（東）がプルート川である。ロシア軍は中央東寄りの野営陣地（ワゴンブルクの環）に籠もり、オスマン軍は南・西・北から包囲する。");
    log("黄の楔がユニットの正面で、正面は楔の先にある2ヘックス。ロシア歩兵は大隊（大隊長＋中隊3）で担当ヘックスを死守し、オスマン歩兵は集団突撃で陣地に迫る。湿地・河岸の中の部隊は無防備になる。");
    log(`指揮範囲の設定は「${cmdRange.label}」（大隊長${cmdRange.bn}／将軍${cmdRange.gen}／総司令官${cmdRange.hq}ヘックス）。指揮官を選ぶと範囲が青く表示される。`);
    log(`AI難易度は「${AI_LEVEL_NAMES[aiLevel(state.player === "sweden" ? "russia" : "sweden")]}」（差は判断の質のみで、戦力・ダイスは変わらない）。`);
    log("ターン10からは渇きが進む。ロシア中隊がプルート河岸の取水点（河岸の3ヘックス）のいずれかにいないターン、ロシア軍は水を得られず、渇きが深まれば全中隊に隊形の乱れが広がり、やがて軍の動揺（総崩れの圧力）も増す。タタールは河岸に張り付いて取水を妨げる。");
    log(`講和はターン${PEACE_BASE_TURN}の終わりから成立しうる。ただし野営陣地の環の内側で戦闘が続く間は成立せず、ロシア軍の損害が大きければカール12世の工作で成立がターン${PEACE_DELAYED_TURN}まで遅れる。ロシア軍が総崩れすれば、兵は河岸から川を渡って逃れようとし、残った部隊は捕虜になる。`);
    log(state.player === "sweden"
      ? "あなたはオスマン軍を指揮する。イェニチェリの波状攻撃で環を破り、講和が成立する前にロシア軍を降伏・壊滅に追い込め。タタールは河岸を押さえて水を断て。ピョートルを討ち取れば決定的な戦果になる。"
      : "あなたはロシア軍を指揮する。環を守り抜き、講和が成立するまで軍を残せ。取水点を確保すれば渇きは和らぐが、環の外はタタールの海である。ピョートルの戦死・捕縛は致命的だ。");
  },
  statusInfo() {
    const v = victoryPoints();
    const toPeace = state.peaceDone ? 0 : Math.max(0, state.peaceTurn - state.turn + 1);
    return {
      weather: state.turn >= THIRST_FROM_TURN ? `💧 ロシア軍の渇き ${state.thirst}` : "",
      morale: state.collapse ? "ロシア軍：総崩れ・河へ敗走中" : (state.shock > 0 ? `ロシア軍の動揺：${state.shock}` : ""),
      escape: (state.peaceDone ? "講和成立" : state.turn >= state.peaceTurn ? "講和の判定中（環の内側の戦闘が続く間は成立しない）" : `講和まであと ${toPeace} ターン`)
        + `／勝利点 オ ${v.ottVP} : 露 ${v.rusVP}`,
    };
  },
  // 脱出：プルート河岸の取水点から対岸へ（ロシア軍。総崩れ時のみ）
  escape: {
    side: "russia",
    tryEscape,
    routGoal(u) {
      let goal = WATER_HEXES[0], bestD = Infinity;
      for (const [ec, er] of WATER_HEXES) {
        const d = distance(u.col, u.row, ec, er);
        if (d < bestD) { bestD = d; goal = [ec, er]; }
      }
      return { col: goal[0], row: goal[1] };
    },
    routBlocked() { return routBlockedNow(); },
    infoHint(u) {
      return (u.side === "russia" && isWaterHex(u.col, u.row)
        ? `<br>プルート河岸の取水点にいる。ロシア軍が水を得るには、この取水点のいずれかに中隊がいる必要がある。総崩れの際は、ここから川を渡って脱出を試みる（1ターン${ESCAPE_CAPACITY}ユニットまで。砲兵は渡れない）。` : "");
    },
  },
  onNewTurn() {
    // カール12世の強硬工作（講和直前の決定的判定）
    processCharles();
    // 取水と渇き
    processThirst();
    // 総崩れ中のロシア軍は河（東）を向いて退く
    faceRoutEast();
  },
  // オスマン歩兵が陣地の背後深く（行4以北）へ入った
  onBreach() {
    addShock(2, "オスマン軍が陣地の背後へ");
  },
  // 環への突入の記録（動揺は一度だけ）
  noteBreachExtra() {
    if (!state.campBreached && ottInsideInterior()) {
      state.campBreached = true;
      addShock(3, "オスマン軍が野営陣地へ突入");
      log("　オスマン軍が野営陣地の環を破って突入した！");
    }
  },
  // ターンの終わり：講和の成立判定
  crowdCheck() {
    processPeace();
  },
  // オスマン中隊が盤上から消えたら点数判定
  onSweCompaniesGone() {
    judgeByPoints("戦場にオスマン軍の中隊は残っていない。");
  },
  // 配色：オスマン軍は紅、タタールは青緑、ロシア軍は緑
  unitColors(u) {
    if (u.nation === "rus") return { base: "#2f5c3a", dark: "#1d3a24", key: "rus", bar0: "#3a7048", bar1: "#22452b" };
    if (u.nation === "tat") return { base: "#2e6b6b", dark: "#1d4545", key: "tat", bar0: "#3a8585", bar1: "#265656" };
    return { base: "#8c2f39", dark: "#5c1d24", key: "ott", bar0: "#a83a46", bar1: "#6e2530" };
  },
  victoryPoints,
  judgeByPoints,
  // 固有の地形装飾：村落・野営地、湿地・河岸、プルート川
  drawDecorExtra(ctx, ch, x, y, c, r) {
    if (ch === "V") { drawVillageDecor(ctx, x, y, c, r); return true; }
    if (ch === "m") { drawMarshDecor(ctx, x, y, c, r); return true; }
    if (ch === "~") { drawRiverDecor(ctx, x, y, c, r); return true; }
    return false;
  },
};
