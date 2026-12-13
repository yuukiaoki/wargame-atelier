// ガーデブッシュ 1712・戦術級 — 作品固有の関数群（GAME_HOOKS）
// エンジン本体は shared/js/engine.js。ここにはガーデブッシュ固有の
// 仕組み（クローンステットの機動砲兵、配置転換の混乱、湿った火薬、
// ラーデガスト渡河、西方への退却）だけを置く。設計の正本は
// docs/gadebusch-1712-tactical-design.md、実装記録は DESIGN-NOTES.md。
"use strict";

const ESCAPE_HEXES = SCENARIO.escapeHexes; // 西端（ガーデブッシュ方面）。デンマーク軍の退路
const ESCAPE_CAPACITY = SCENARIO.escapeMaxPerTurn; // 1ターンに脱出できるデンマーク軍ユニット数
const CAPTURE_LIMIT_ROW = 5; // 総崩れ時、この行以南（row>=5）に残るデンマーク中隊を捕虜に数える
const WET_POWDER_MAX_COL = 10; // 火薬の湿ったスウェーデン左翼歩兵の範囲（列10以西＝画面左）

function isEscapeHex(col, row) {
  return ESCAPE_HEXES.some(([c, r]) => c === col && r === row);
}

function tryEscape(unit) {
  if (unit.side !== "denmark") return false;
  if (unit.type === "art") return false; // 砲は退却時に置き去りになる（史実どおり鹵獲対象）
  if (!isEscapeHex(unit.col, unit.row)) return false;
  if (state.crossings >= ESCAPE_CAPACITY) return false;
  unit.escaped = true;
  unit.alive = false;
  bumpOcc();
  state.crossings++;
  log(`　デンマーク軍の${unit.name} は西方へ脱出した（今ターン ${state.crossings}/${ESCAPE_CAPACITY}）。`);
  updateStatus();
  return true;
}

/* ===== 退却の向き直し =====
   総崩れ／退却が始まったら、デンマーク軍の盤上全ユニットは西
   （画面上、行0の方向＝face 1）を向く。エンジンの敗走移動は正面
   方向への移動を前提に旋回コストを課すため、南を向いたままでは
   西へ退けなくなる。向きの変更は盤面の状態だけで決まり、乱数は
   使わない。onNewTurn で毎ターン適用する（ヘルシンボリと同じ作法）。 */
function faceRoutWest() {
  if (!state.collapse) return;
  for (const u of state.units) {
    if (onMap(u) && u.side === "denmark") u.face = 1;
  }
}

// ---------- 地形の装飾 ----------
function drawVillageDecor(ctx, x, y, c, r) {
  // 小さな家屋2棟（壁と雪を載せた屋根。12月の戦い）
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
    ctx.fillStyle = "rgba(245,248,250,0.9)";
    ctx.beginPath();
    ctx.moveTo(hx + 1, hy - 2.6);
    ctx.lineTo(hx + 5, hy - 5);
    ctx.lineTo(hx + 9, hy - 2.6);
    ctx.lineTo(hx + 5, hy - 3.8);
    ctx.closePath();
    ctx.fill();
  }
}

function drawMarshDecor(ctx, x, y, c, r) {
  // 川面と湿地の葦
  ctx.fillStyle = "rgba(110,140,170,0.5)";
  ctx.beginPath(); ctx.ellipse(x, y + 1, 15, 5.5, 0, 0, 6.29); ctx.fill();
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
}

// ---------- 勝利点 ----------
// スウェーデン軍の目的はデンマーク・ザクセン連合軍を戦場から
// 駆逐し、その戦力を奪うこと。デンマーク軍の目的は、損害を
// 抑えて主力を西方（ガーデブッシュ方面）へ退かせること。
// 鹵獲砲は、終了時に盤上に残るデンマーク砲兵を数える（史実では
// デンマーク軍は砲を置き去りにした）。捕虜はシリーズの動的な
// 数え方に倣い、総崩れの時点で盤上に残るデンマーク中隊のうち、
// 退却線（行5）まで退けなかった部隊だけを数える（史実の捕虜
// 2,500の表現）。脱出したデンマーク歩兵中隊はデンマーク側の
// 得点になる（主力を退かせた働き。騎兵の脱出は数えない）。
function victoryPoints() {
  const isGen = u => u.type === "gen" || u.general;
  const dead = (side, pred) => countSide(side, u => !u.alive && !u.pending && !u.escaped && pred(u));
  // スウェーデンVP：デンマーク歩兵中隊の壊滅×2＋騎兵中隊の壊滅×1
  // ＋将軍×3＋鹵獲したデンマーク砲×2＋捕虜×1
  const foeInfDead = dead("denmark", u => (u.type === "mus" || u.type === "pike") && !isGen(u));
  const foeCavDead = dead("denmark", u => u.type === "cav" && !isGen(u));
  const foeCompDead = foeInfDead + foeCavDead;
  const foeGenDead = dead("denmark", u => isGen(u));
  const capturedArt = countSide("denmark", u => onMap(u) && u.type === "art");
  const captured = state.collapse
    ? countSide("denmark", u => onMap(u) && isCompany(u) && !isGen(u) && u.row >= CAPTURE_LIMIT_ROW)
    : 0;
  // デンマークVP：スウェーデン中隊の壊滅×1＋スウェーデン将軍の
  // 壊滅×4＋脱出した自軍歩兵中隊×1
  const sweCompDead = dead("sweden", u => isCompany(u) && !isGen(u));
  const sweGenDead = dead("sweden", u => isGen(u));
  const denEscaped = countSide("denmark", u => u.escaped && (u.type === "mus" || u.type === "pike"));
  const sweVP = foeInfDead * 2 + foeCavDead + foeGenDead * 3 + capturedArt * 2 + captured;
  const foeVP = sweCompDead + sweGenDead * 4 + denEscaped;
  return { sweVP, foeVP, foeCompDead, foeGenDead, capturedArt, captured, denEscaped, sweCompDead, sweGenDead };
}

function judgeByPoints(prefix) {
  const vp = victoryPoints();
  const diff = vp.sweVP - vp.foeVP;
  const level = diff >= 20 ? 3 : diff >= 10 ? 2 : diff >= 4 ? 1 : diff > -4 ? 0 : diff > -10 ? -1 : diff > -20 ? -2 : -3;
  const detail = `（VP スウェーデン ${vp.sweVP} ― デンマーク ${vp.foeVP}。デンマーク中隊壊滅 ${vp.foeCompDead}、捕虜 ${vp.captured}、鹵獲砲 ${vp.capturedArt}、脱出したデンマーク歩兵中隊 ${vp.denEscaped}、スウェーデン中隊壊滅 ${vp.sweCompDead}）`;
  if (level === 3) endGame("sweden", "スウェーデン軍の決定的勝利", `${prefix}デンマーク・ザクセン連合軍は戦場で壊滅した。ステンボックの軍は健在であり、史実を超える完勝である。${detail}`);
  else if (level === 2) endGame("sweden", "スウェーデン軍の勝利", `${prefix}デンマーク軍は大きな損害と捕虜、砲を残して西方へ退いた。大北方戦争におけるスウェーデン軍最後の大規模な野戦勝利——史実に近い決着である。${detail}`);
  else if (level === 1) endGame("sweden", "スウェーデン軍の辛勝", `${prefix}デンマーク軍は退いたが、スウェーデン軍の損害も小さくない。${detail}`);
  else if (level === 0) endGame("draw", "引き分け", `${prefix}デンマーク軍は主力を西方へ退かせ、スウェーデン軍は戦場を保持したものの決定的な戦果には届かなかった。${detail}`);
  else if (level === -1) endGame("denmark", "デンマーク軍の辛勝", `${prefix}スウェーデン軍は手ひどく叩かれ、デンマーク軍は戦場を保った。${detail}`);
  else if (level === -2) endGame("denmark", "デンマーク軍の勝利", `${prefix}ステンボックの攻撃は退けられ、デンマーク軍はメクレンブルクの足場を保った。${detail}`);
  else endGame("denmark", "デンマーク軍の決定的勝利", `${prefix}スウェーデン軍は壊滅し、ステンボックの軍は再起不能となった。${detail}`);
}

window.GAME_HOOKS = {
  // 配置転換の混乱：デンマーク主戦列は開始時に隊形の乱れ2、
  // 到着直後のザクセン騎兵は乱れ1。盤面の状態だけで決まり、
  // 乱数は使わない（リプレイで同じ結果になる）
  initState() {
    for (const u of state.units) {
      if (u.id.startsWith("den-main-")) u.disorderTurns = 2;
      else if (u.id.startsWith("sax-")) u.disorderTurns = 1;
    }
  },
  // 防御修正: ラーデガスト川・湿地の中（-1）の無防備さ
  // （川と泥の中で隊形を整えにくく、追撃の的になる）
  defenseAdjust(unit, s) {
    const ch = SCENARIO.map[unit.row] && SCENARIO.map[unit.row][unit.col];
    if (ch === "m") s -= 1;
    return s;
  },
  // 射撃修正: 湿った火薬。スウェーデン左翼歩兵（列10以西）は
  // 雨雪で火薬が湿り、マスケット射撃-1。史実ではこの一帯の
  // 歩兵はパイク・銃剣・剣で戦った（白兵への誘因として働く）
  fireAdjust(attacker, s) {
    if (attacker.side === "sweden" && (attacker.type === "mus" || attacker.type === "pike") && attacker.col <= WET_POWDER_MAX_COL) s -= 1;
    return s;
  },
  // 機動砲兵: クローンステットの行軍棒（anmarschbommar）により、
  // スウェーデン砲兵は馬なしで砲を押し進められる（移動力8。
  // 通常のスウェーデン砲兵は3、デンマーク砲兵は2）
  baseMp(u) {
    if (u.side === "sweden" && u.type === "art") return 8;
    return null;
  },
  // 指揮範囲: 騎兵ユニットとして表現した将軍（フレミング）にも
  // 将軍の指揮範囲を持たせる
  cmdRadius(u) {
    if (u.general) return cmdRange.gen;
    return null;
  },
  // 騎兵AIの目標選定: 連合軍の騎兵はパイクの戦列へ正面から
  // 突っ込まず、まずスウェーデン騎兵を追う。相手騎兵がいなければ
  // 標準どおり最も近い敵へ。スウェーデン騎兵は標準どおり
  aiCavTarget(u) {
    if (u.side !== "denmark") return nearestFoe(u);
    let best = null, bd = Infinity;
    for (const v of state.units) {
      if (!onMap(v) || v.side !== "sweden" || v.type !== "cav") continue;
      const d = distance(u.col, u.row, v.col, v.row);
      if (d < bd) { bd = d; best = v; }
    }
    return best || nearestFoe(u);
  },
  // 難易度Aの予備大隊の解放：ターン9、またはスウェーデン歩兵が
  // デンマーク前進線（行10）に達したら解放
  reserveReleased() {
    if (state.turn >= 9 || state.collapse) return true;
    return state.units.some(v => onMap(v) && v.side === "sweden" && isInfantry(v) && isCompany(v) && v.row <= 10);
  },
  introLogs() {
    log("ゲーム開始。1712年12月20日の11時、ガーデブッシュ南方のヴァーケンシュテット付近。雪は霙に変わりつつある。デンマーク軍は未明から待機し、スウェーデン軍は東方から姿を現した。");
    log(flipped
      ? "1ヘックス＝1中隊（50m）。盤面はあなたの視点に合わせ180°回転表示で、画面の上が史実の東方（スウェーデン軍の来路）である。デンマーク軍（あなた）は下に展開し、スウェーデン軍は上方にいる。方位は右上の表示を参照。"
      : "1ヘックス＝1中隊（50m）。盤面は史実の西方を上にして表示する。画面の上が西（デンマーク軍の退路・ガーデブッシュ方面）、下が東（スウェーデン軍の来攻方向）、左が南（ザクセン騎兵と近衛歩兵のいるデンマーク右翼）、右が北（ラーデガスト川）である。");
    log("黄の楔がユニットの正面で、正面は楔の先にある2ヘックス。スウェーデン歩兵は大隊（大隊長＋中隊3）で戦い、ゴーポー（Gå på）で突撃できる。ラーデガスト川・湿地の中の部隊は無防備になる。");
    log(`指揮範囲の設定は「${cmdRange.label}」（大隊長${cmdRange.bn}／将軍${cmdRange.gen}／総司令官${cmdRange.hq}ヘックス）。指揮官を選ぶと範囲が青く表示される。`);
    log(`AI難易度は「${AI_LEVEL_NAMES[aiLevel(state.player === "sweden" ? "denmark" : "sweden")]}」（差は判断の質のみで、戦力・ダイスは変わらない）。`);
    log("クローンステットの砲兵は行軍棒で歩兵の前方を機動し（移動力8）、調製済み散弾の速射（砲戦力4）で敵戦列を崩す。デンマーク主戦列は配置転換の混乱で乱れており（乱れ2）、ザクセン騎兵は到着直後で整っていない（乱れ1）。スウェーデン左翼歩兵は火薬が湿って射撃-1のため、白兵で戦うのが常道である。");
    log("デンマーク軍が総崩れすれば、西端（行0）からガーデブッシュ方面へ脱出できる（1ターン4ユニットまで、砲兵は置き去りになる）。退却線（行5）まで退けなかったデンマーク中隊は捕虜として数えられる。");
    log(state.player === "sweden"
      ? "あなたはスウェーデン軍を指揮する。砲兵を先頭に戦列を崩し、右翼騎兵にラーデガスト川を渡らせてデンマーク左翼を巻き上げよ。左翼は倍する敵騎兵を持ちこたえるのが仕事である。ステンボックの戦死は即時敗北である。"
      : "あなたはデンマーク軍を指揮する。前進大隊群と砲兵で迎え撃ち、右翼のザクセン騎兵で敵の左翼を圧せ。主戦列の混乱が回復するまでが正念場である。形勢が悪くなれば主力を西へ退かせよ。");
  },
  statusInfo() {
    const v = victoryPoints();
    return {
      weather: "❄ 雪まじりの雨（左翼歩兵の火薬は湿っている）",
      morale: state.collapse ? "デンマーク軍：総崩れ" : (state.shock > 0 ? `デンマーク軍の動揺：${state.shock}` : ""),
      escape: `西方への脱出 今ターン ${state.crossings}/${ESCAPE_CAPACITY}／勝利点 瑞 ${v.sweVP} : 丁 ${v.foeVP}`,
    };
  },
  // 脱出：西端（ガーデブッシュ方面）へ。総崩れ時の敗走先も同じ
  // 西端とする。退路は幅が広いため、一点の遮断では塞がらない
  escape: {
    side: "denmark",
    tryEscape,
    routGoal(u) {
      let goal = ESCAPE_HEXES[0], bestD = Infinity;
      for (const [ec, er] of ESCAPE_HEXES) {
        const d = distance(u.col, u.row, ec, er);
        if (d < bestD) { bestD = d; goal = [ec, er]; }
      }
      return { col: goal[0], row: goal[1] };
    },
    routBlocked() { return false; },
    infoHint(u) {
      return (u.side === "denmark" && isEscapeHex(u.col, u.row)
        ? `<br>西方への退路上にいる。フェイズ終了時に枠があれば脱出する（今ターン ${state.crossings}/${ESCAPE_CAPACITY}）。砲兵は脱出できない（置き去りになり鹵獲される）。` : "");
    },
  },
  onNewTurn() {
    // 退却中のデンマーク軍は西（画面上）を向いて退く
    faceRoutWest();
  },
  // スウェーデン歩兵がデンマーク主戦列の背後（行8以北）に達した
  onBreach() {
    addShock(2, "スウェーデン軍が主戦列を突破");
  },
  // スウェーデン中隊が盤上から消えたら点数判定
  onSweCompaniesGone() {
    judgeByPoints("戦場にスウェーデン軍の中隊は残っていない。");
  },
  // 配色：スウェーデン軍は青、デンマーク軍は赤、ザクセン軍は白
  unitColors(u) {
    if (u.nation === "swe") return { base: "#26548f", dark: "#16345c", key: "swe", bar0: "#2a63a8", bar1: "#1a3f6e" };
    if (u.nation === "sax") return { base: "#ddd6c4", dark: "#8d8574", key: "sax", bar0: "#e8e2d2", bar1: "#a39a86" };
    return { base: "#93322b", dark: "#5f1f1a", key: "den", bar0: "#a83e33", bar1: "#6e261f" };
  },
  // 情報欄のイラスト
  unitArtSrc(u) {
    const target = u || state.selected;
    if (!target) return state.player === "denmark" ? "images/danish-cavalry.webp" : "images/swedish-cavalry.webp";
    if (target.type === "art") return target.side === "sweden" ? "images/artillery-battery.webp" : "images/danish-artillery.webp";
    if (target.type === "mus" || target.type === "pike") return target.side === "sweden" ? "images/swedish-infantry.webp" : "images/danish-infantry.webp";
    if (target.side === "sweden") return "images/swedish-cavalry.webp";
    return target.nation === "sax" ? "images/saxon-cavalry.webp" : "images/danish-cavalry.webp";
  },
  victoryPoints,
  judgeByPoints,
  // 固有の地形装飾：村・川と湿地
  drawDecorExtra(ctx, ch, x, y, c, r) {
    if (ch === "V") { drawVillageDecor(ctx, x, y, c, r); return true; }
    if (ch === "m") { drawMarshDecor(ctx, x, y, c, r); return true; }
    return false;
  },
};
