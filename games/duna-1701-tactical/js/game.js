// デュナ渡河戦 1701・戦術級 — 作品固有の関数群（GAME_HOOKS）
// エンジン本体は shared/js/engine.js。ここにはデュナ固有の仕組み
// （波状上陸、煙幕、拒馬の橋頭堡、浮橋の完成、シュタイナウの帰着、
// レプニン隊の傍観、支流の橋を退路とする脱出）だけを置く。
// 設計の正本は docs/duna-1701-tactical-design.md、実装記録は
// DESIGN-NOTES.md。
"use strict";

const ESCAPE_HEXES = SCENARIO.escapeHexes; // 連合軍の退路（コブロンへの街道の出口、上端）
const ESCAPE_CAPACITY = 4; // 1ターンに退路から脱出できる連合軍ユニット数
const STREAM_ROW = 6; // シュピルヴェ支流の行。この行より上（row<6）へ渡り終えた部隊は退却に成功したものとする
const LANDING_ROW = 23; // 煙幕が守る上陸地帯（この行以南＝row>=23）
const REDOUBT_HEXES = [[12, 22], [18, 22], [9, 9]]; // 堡塁のヘックス（ガラス堡塁／クレーマースホフ砲台／星形堡塁）

function isEscapeHex(col, row) {
  return ESCAPE_HEXES.some(([c, r]) => c === col && r === row);
}

function tryEscape(unit) {
  if (unit.side !== "allied" || unit.passive) return false;
  if (state.roadCut) return false; // 退路の街道はスウェーデン軍に断たれている
  if (!isEscapeHex(unit.col, unit.row)) return false;
  if (state.crossings >= ESCAPE_CAPACITY) return false;
  unit.escaped = true;
  bumpOcc();
  state.crossings++;
  log(`　連合軍の${unit.name} は支流の橋を渡ってコブロン方面へ脱出した（今ターン ${state.crossings}/${ESCAPE_CAPACITY}）。`);
  updateStatus();
  return true;
}

// ---------- 増援進入（波状上陸・シュタイナウの帰着・浮橋完成後の渡河） ----------
// 共通エンジンには増援進入の仕組みがないため、ここで実装する。
// enterTurn を持つユニットは盤外で待機し（alive=false の pending 状態）、
// そのターンの開始時（onNewTurn／初期配置は initState）に進入ヘックス
// （埋まっていれば最も近い空きヘックス）へ進入する。進入位置の探索は
// 決定的な順序で行い、乱数は消費しない（対局再現の土台を壊さない）。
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
function drawChevauxDecor(ctx, x, y, c, r) {
  // 交差させた杭（拒馬・スペイン騎兵）の列と、束柴を束ねる横木
  ctx.strokeStyle = "#5d4630";
  ctx.lineWidth = 1.6;
  for (let i = 0; i < 3; i++) {
    const ox = x - 10 + i * 9 + (hash2(c, r, 61 + i) - 0.5) * 3;
    ctx.beginPath();
    ctx.moveTo(ox - 4, y + 6);
    ctx.lineTo(ox + 4, y - 6);
    ctx.moveTo(ox - 4, y - 6);
    ctx.lineTo(ox + 4, y + 6);
    ctx.stroke();
  }
  ctx.strokeStyle = "rgba(93,70,48,0.7)";
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(x - 13, y + 1);
  ctx.lineTo(x + 13, y + 1);
  ctx.stroke();
}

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

// ---------- 勝利点 ----------
// 捕虜の数え方が本作のバランスの要である（DESIGN-NOTES §5）:
// 総崩れの時点で盤上に残る連合軍中隊のうち、シュピルヴェ支流を渡り
// 終えていない部隊（支流の行より南＝7行以南に取り残された部隊）だけを
// 捕虜とする。橋を渡った部隊（6行以北、橋の上の部隊を含む）は退却に
// 成功したものとして数えず、受動的なレプニン隊と島の守備隊（盤外へ
// 退くか立て籠もる部隊）も数えない。
function victoryPoints() {
  const foeCompDead = countSide("allied", u => !u.alive && !u.pending && isCompany(u));
  const foeCmdDead = countSide("allied", u => !u.alive && !u.pending && u.type === "cmd");
  const foeGenDead = countSide("allied", u => !u.alive && !u.pending && u.type === "gen");
  const foeEscaped = countSide("allied", u => u.escaped && !u.passive);
  const captured = state.collapse
    ? countSide("allied", u => onMap(u) && isCompany(u) && !u.passive && u.row > STREAM_ROW)
    : 0;
  const sweCompDead = countSide("sweden", u => !u.alive && !u.pending && isCompany(u));
  const sweCmdDead = countSide("sweden", u => !u.alive && !u.pending && u.type === "cmd");
  const sweGenDead = countSide("sweden", u => !u.alive && !u.pending && u.type === "gen");
  const beyond = Math.min(8, countSide("sweden", u => onMap(u) && isCompany(u) && u.row <= SCENARIO.breachRow));
  const redoubts = REDOUBT_HEXES.filter(([c, r]) => {
    const o = unitAt(c, r);
    return o && o.side === "sweden" && isCompany(o);
  }).length * 3;
  const sweVP = foeCompDead + foeCmdDead + foeGenDead * 3 + captured + beyond + redoubts;
  const foeVP = sweCompDead * 2 + sweCmdDead + sweGenDead * 4 + foeEscaped +
    (state.breachNoted ? 0 : 10); // 支流の線を最後まで渡させなければ+10
  return { sweVP, foeVP, foeCompDead, foeEscaped, captured, sweCompDead, beyond, redoubts };
}

function judgeByPoints(prefix) {
  const vp = victoryPoints();
  const diff = vp.sweVP - vp.foeVP;
  const detail = `（VP スウェーデン ${vp.sweVP} ― 連合軍 ${vp.foeVP}。連合軍中隊壊滅 ${vp.foeCompDead}、捕虜 ${vp.captured}、脱出 ${vp.foeEscaped}、瑞軍中隊壊滅 ${vp.sweCompDead}、堡塁の占領 ${vp.redoubts / 3}）`;
  if (diff >= 30) endGame("sweden", "スウェーデン軍の決定的勝利", `${prefix}ザクセン軍は支流の手前で捕捉され、リガの包囲は解かれた。史実を上回る完勝である。${detail}`);
  else if (diff >= 18) endGame("sweden", "スウェーデン軍の勝利", `${prefix}橋頭堡は押し広げられ、ザクセン軍は大きな損害を受けて退いた。リガは救われた。${detail}`);
  else if (diff >= 7) endGame("sweden", "スウェーデン軍の小勝利", `${prefix}スウェーデン軍は対岸に確たる足場を築いたが、ザクセン軍の主力を崩すには至らなかった。${detail}`);
  else if (diff > -7) endGame("draw", "引き分け", `${prefix}上陸は果たされたものの決着はつかず、両軍はデュナ川を挟んで対峙を続けた。${detail}`);
  else if (diff > -18) endGame("allied", "連合軍の勝利", `${prefix}橋頭堡は押し潰され、スウェーデン軍は川向こうへ押し戻された。リガの包囲は続く。${detail}`);
  else endGame("allied", "連合軍の決定的勝利", `${prefix}スウェーデン軍の渡河は完全に失敗し、上陸部隊は壊滅した。カール12世の遠征はここで挫折する。${detail}`);
}

window.GAME_HOOKS = {
  // 受動ユニット（レプニン隊と島の守備隊）は移動力を持たない
  baseMp(u) { return u.passive ? 0 : null; },
  initState() {
    // 増援進入: enterTurn を持つユニットは盤外で待機させ、第1波だけを
    // 初期配置として進入させる
    for (const u of state.units) {
      if (u.enterTurn != null) { u.alive = false; u.pending = true; }
    }
    enterDueUnits(1);
    state.redoubtsTaken = {}; // 陥落した堡塁の記録（key: "col,row"）
    state.repninWithdrawn = false;
    state.sweGoneNoted = false;
  },
  // 防御修正: 総崩れの混乱、煙幕（射撃・砲撃を受ける際のみ）、拒馬の橋頭堡
  defenseAdjust(unit, s, forMelee) {
    if (unit.side === "allied" && state.collapse) s -= 1;
    // 煙幕: 序盤（smokeTurns まで）、上陸地帯にいるスウェーデン軍は連合軍の
    // 射撃・砲撃から煙に守られる。砲撃も defenseStrength を通るため、
    // 射撃と砲撃の両方にここで効く（白兵には効かない）
    if (!forMelee && unit.side === "sweden" && state.turn <= SCENARIO.smokeTurns && unit.row >= LANDING_ROW) s += 1;
    // 拒馬・束柴: 白兵（とりわけ騎兵の突入）を阻む
    if (forMelee && SCENARIO.map[unit.row][unit.col] === "o") s += 1;
    return s;
  },
  introLogs() {
    log("ゲーム開始。1701年7月19日（グレゴリオ暦）、リガ前面のデュナ川。夜明けとともに強襲渡河が始まる。");
    log(flipped
      ? "1ヘックス＝1中隊（50m）。盤面はあなたの視点に合わせ180°回転表示で、画面の上が史実の北東（リガ方面）である。連合軍（あなた）は下に展開し、スウェーデン軍は上から上陸してくる。方位は右上の表示を参照。"
      : "1ヘックス＝1中隊（50m）。地図は回転表示で、画面の上が史実の南西（コブロン方面）である。スウェーデン軍は下端のデュナ川から上陸し、上へ前進する。");
    log("黄の楔がユニットの正面で、正面は楔の先にある2ヘックス。ユニットは棒で描かれ、横隊は正面と直交する横棒、縦隊は正面に沿う縦棒になる。旋回は兵種と隊形でコストが変わり、歩兵中隊は横隊／縦隊を切り替えられる（ボタンか F キー）。");
    log(`指揮範囲の設定は「${cmdRange.label}」（大隊長${cmdRange.bn}／将軍${cmdRange.gen}／総司令官${cmdRange.hq}ヘックス）。指揮官を選ぶと範囲が青く表示される。`);
    log(`AI難易度は「${AI_LEVEL_NAMES[aiLevel(state.player === "sweden" ? "allied" : "sweden")]}」（差は判断の質のみで、戦力・ダイスは変わらない）。`);
    log("第1波（近衛擲弾兵・近衛・ヴェストマンランド）が上陸し、拒馬と束柴の橋頭堡を築いた。後続の波はターンごとに上陸してくる。序盤の煙幕が残るうちは、連合軍の射撃・砲撃は上陸地帯に届きにくい。");
    log("浮橋は強風で固定できず、完成はターン20。シュタイナウの増援はターン7にコーケンフーゼン方面から帰着する。支流の後方のレプニン隊（ロシア軍）は戦わず、傍観を続ける。");
    log(state.player === "sweden"
      ? "あなたはスウェーデン軍を指揮する。橋頭堡を押し広げ、堡塁を奪い、支流の線を越えよ。ザクセン騎兵の逆襲に橋頭堡を潰されてはならない。"
      : "あなたはザクセン＝ロシア連合軍を指揮する。上陸直後の薄い橋頭堡を騎兵で叩くか、戦列を保って損害で勝つか。退路は支流の橋を渡った上端の街道のみ。レプニン隊は動かない。");
  },
  statusInfo() {
    return {
      weather: state.turn <= SCENARIO.smokeTurns ? "🌫 煙幕（連合軍の射撃・砲撃が上陸地帯に不利）" : "☀ 晴天（7月の朝）",
      morale: state.collapse ? "連合軍：総崩れ" : (state.shock > 0 ? `連合軍の動揺：${state.shock}` : ""),
      escape: state.turn >= SCENARIO.bridgeTurn
        ? `浮橋：完成（退路の脱出 今ターン ${state.crossings}/${ESCAPE_CAPACITY}）`
        : `浮橋：未完成（ターン${SCENARIO.bridgeTurn}に完成）／退路の脱出 今ターン ${state.crossings}/${ESCAPE_CAPACITY}`,
    };
  },
  // 脱出：シュピルヴェ支流の橋を渡り、上端の街道の出口からコブロンへ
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
      return (u.side === "allied" && !u.passive && isEscapeHex(u.col, u.row)
        ? `<br>退路の出口にいる。フェイズ終了時に枠があれば脱出する（今ターン ${state.crossings}/${ESCAPE_CAPACITY}）。` : "");
    },
  },
  onBreach() { addShock(2, "支流の線の突破"); },
  // 退路の遮断と堡塁の陥落（突破とは独立の到達記録）
  noteBreachExtra() {
    if (!state.roadCut) {
      const cut = state.units.some(u => onMap(u) && u.side === "sweden" &&
        isCompany(u) && u.row <= SCENARIO.roadRow);
      if (cut) {
        state.roadCut = true;
        addShock(2, "退路のコブロン街道への到達");
      }
    }
    for (const [c, r] of REDOUBT_HEXES) {
      const k = c + "," + r;
      if (state.redoubtsTaken[k]) continue;
      const occ = unitAt(c, r);
      if (occ && occ.side === "sweden" && isCompany(occ)) {
        state.redoubtsTaken[k] = true;
        addShock(2, "堡塁の陥落");
      }
    }
  },
  onNewTurn() {
    // 増援の進入（波状上陸／シュタイナウの帰着／浮橋完成後の渡河）
    const entered = enterDueUnits(state.turn);
    if (entered.length) {
      if (state.turn === SCENARIO.bridgeTurn) {
        log("浮橋がようやく対岸に固定された。残っていた騎兵とヴェステルボッテン第2大隊が渡河する。");
      } else if (entered.some(u => u.side === "allied")) {
        log("シュタイナウ元帥が、コーケンフーゼン方面から近衛連隊の増援を率いて帰着した。");
      } else {
        log(`スウェーデン軍の後続波が上陸し、橋頭堡が厚くなった（ターン${state.turn}）。`);
      }
    }
    if (state.turn === SCENARIO.smokeTurns + 1) log("煙幕が晴れた。連合軍の射界が開ける。");
    // レプニン隊の退却: 総崩れが起きるか終盤（ターン20）になると戦わずに退く
    if (!state.repninWithdrawn && (state.collapse || state.turn >= 20)) {
      state.repninWithdrawn = true;
      let n = 0;
      for (const u of state.units) {
        if (u.passive && u.rus && u.bn !== "rus-island" && onMap(u)) { u.escaped = true; n++; }
      }
      if (n) {
        bumpOcc();
        log("レプニン隊のロシア軍は、戦わずしてコブロン方面へ退却した。");
      }
    }
    // 受動ユニットの固定: 移動力を0に戻し、退却で押し出されていたら
    // 担当位置へ戻す（エンジンに受動の仕組みがないための措置）
    for (const u of state.units) {
      if (!u.passive || !onMap(u)) continue;
      u.mpLeft = 0;
      if (u.form !== "line") u.form = "line";
      if (u.postCol != null && (u.col !== u.postCol || u.row !== u.postRow) && !unitAt(u.postCol, u.postRow)) {
        u.col = u.postCol; u.row = u.postRow;
        bumpOcc();
      }
    }
  },
  // 予備の解放条件（本作版）: 波状上陸そのものが予備の逐次投入なので、
  // ナルヴァ式の「後方大隊の温存」は短く区切る
  reserveReleased() {
    if (state.collapse || state.turn >= 3) return true;
    return state.units.some(v => onMap(v) && v.side === "sweden" &&
      isCompany(v) && v.row <= 22);
  },
  // スウェーデン中隊が盤上から消えても、後続波が残っていれば敗北にしない
  onSweCompaniesGone() {
    if (state.units.some(u => u.pending && u.side === "sweden")) {
      if (!state.sweGoneNoted) {
        state.sweGoneNoted = true;
        log("上陸部隊は壊滅したが、後続の波がまだ川を渡りつつある。");
      }
      return;
    }
    judgeByPoints("戦場にスウェーデン軍の中隊は残っていない。");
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
      if (target.type === "art") return "images/artillery-battery.webp";
      return target.type === "cav" ? "images/swedish-cavalry.webp" : "images/swedish-infantry.webp";
    }
    if (target.type === "art") return "images/saxon-artillery.webp";
    if (target.type === "cav") return "images/saxon-cavalry.webp";
    return target.nation === "rus" ? "images/russian-infantry.webp" : "images/saxon-infantry.webp";
  },
  victoryPoints,
  judgeByPoints,
  // 固有の地形装飾：橋・村落・拒馬
  drawDecorExtra(ctx, ch, x, y, c, r) {
    if (ch === "B") { drawBridgeDecor(ctx, x, y); return true; }
    if (ch === "V") { drawVillageDecor(ctx, x, y, c, r); return true; }
    if (ch === "o") { drawChevauxDecor(ctx, x, y, c, r); return true; }
    return false;
  },
};
