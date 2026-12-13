// ヘルシンボリ 1710・戦術級 — 作品固有の関数群（GAME_HOOKS）
// エンジン本体は shared/js/engine.js。ここにはヘルシンボリ固有の
// 仕組み（朝の濃霧、ランカウの負傷と統帥の喪失、誤報による右翼の
// 動揺、ヘルシンボリへの退路、ステンボックの軍温存の制約）だけを
// 置く。設計の正本は docs/helsingborg-1710-tactical-design.md、
// 実装記録は DESIGN-NOTES.md。
"use strict";

const ESCAPE_HEXES = SCENARIO.escapeHexes; // ヘルシンボリ市街の西端（ゼーラントへの渡船場。デンマーク軍の退路）
const ESCAPE_CAPACITY = 4; // 1ターンに脱出できるデンマーク軍ユニット数
const RANZAU_LOSS = 10; // ランカウ負傷の条件（デンマーク中隊の壊滅数）
const RANZAU_FORCED_TURN = 19; // このターンには損害によらず負傷が起きる（戦闘の帰結として。史実の決着は14時頃）
const CAPTURE_LIMIT_ROW = 6; // 総崩れ時、この行以南（row>=6）に残るデンマーク中隊を捕虜に数える（市街と丘の線まで退けなかった部隊）
const STENBOCK_LOSS_LIMIT = 20; // 温存の制約：スウェーデン中隊の壊滅がこの数以上だと勝利が1段格下げ

function isEscapeHex(col, row) {
  return ESCAPE_HEXES.some(([c, r]) => c === col && r === row);
}
/* 退路が塞がっているか（スウェーデン中隊が出口の上にいる） */
function escapeCutNow() {
  return state.units.some(u => onMap(u) && u.side === "sweden" && isCompany(u) && isEscapeHex(u.col, u.row));
}

function tryEscape(unit) {
  if (unit.side !== "denmark") return false;
  if (unit.type === "art") return false; // 砲は市街へ運び込めず失われる（史実どおり全門喪失）
  if (!isEscapeHex(unit.col, unit.row)) return false;
  if (escapeCutNow()) return false;
  if (state.crossings >= ESCAPE_CAPACITY) return false;
  unit.escaped = true;
  unit.alive = false;
  bumpOcc();
  state.crossings++;
  log(`　デンマーク軍の${unit.name} はヘルシンボリからゼーラントへ脱出した（今ターン ${state.crossings}/${ESCAPE_CAPACITY}）。`);
  updateStatus();
  return true;
}

/* ===== 濃霧の段階（ターンで決まる。乱数は使わない） =====
   ターン1〜4（10時台）：濃霧（射撃-2）、ターン5〜6：霧が晴れつつ
   ある（射撃-1）、ターン7（11時30分）〜：晴れ。史実では10時頃に
   霧が晴れ、11時30分にデンマーク砲兵が発砲を始めた */
function fogLevel() {
  if (state.turn <= 4) return 2;
  if (state.turn <= 6) return 1;
  return 0;
}

/* ===== 退却の向き直し =====
   総崩れ／退却が始まったら、デンマーク軍の盤上全ユニットは北西
   （ヘルシンボリ、行0・列0の方向＝face 2）を向く。エンジンの
   敗走移動は正面方向への移動を前提に旋回コストを課すため、
   南を向いたままでは市街へ退けなくなる。向きの変更は盤面の
   状態だけで決まり、乱数は使わない。onNewTurn で毎ターン適用
   するため、損害による総崩れ（フェイズ開始時に発生）にも
   翌ターンから追随する（マラティツェと同じ作法）。 */
function faceRoutNorthWest() {
  if (!state.collapse) return;
  for (const u of state.units) {
    if (onMap(u) && u.side === "denmark") u.face = 2;
  }
}

/* ===== ランカウの負傷と統帥の喪失 =====
   史実では、右翼へ赴いたランカウが肺を撃たれて全軍の統帥を失い、
   「スウェーデン騎兵が背後にいる」という誤報で右翼が潰走した。
   損害による総崩れ（エンジン標準）とは別に、条件を満たせば
   onNewTurn で決定的に総崩れ状態へ移す。あわせて右翼（東翼、
   列21以東）のデンマーク中隊に動揺（隊形の乱れ2）を与えて
   誤報の効果を表す。判定は盤面の状態だけから行い、乱数は
   使わない（リプレイで同じ結果になる）。 */
function denCompaniesDestroyed() {
  return countSide("denmark", u => !u.alive && !u.pending && isCompany(u) && !u.escaped);
}
function checkRantzauWound() {
  if (state.rantzauDown || state.collapse) return;
  const lost = denCompaniesDestroyed();
  const due = lost >= RANZAU_LOSS || state.turn >= RANZAU_FORCED_TURN;
  if (!due) return;
  state.rantzauDown = true;
  state.collapse = true;
  let panicked = 0;
  for (const u of state.units) {
    if (onMap(u) && u.side === "denmark" && isCompany(u) && u.col >= 21) {
      u.disorderTurns = Math.max(u.disorderTurns || 0, 2);
      panicked++;
    }
  }
  log(state.turn >= RANZAU_FORCED_TURN && lost < RANZAU_LOSS
    ? "　戦闘の帰趨が定まり、右翼に赴いたランカウが肺を撃たれて倒れた。統帥を失ったデンマーク軍はヘルシンボリへ退き始める。"
    : "　損害が嵩み、右翼に赴いたランカウが肺を撃たれて倒れた。統帥を失ったデンマーク軍はヘルシンボリへ退き始める。");
  if (panicked > 0) log(`　「スウェーデン騎兵が背後にいる」という誤報が走り、デンマーク右翼の ${panicked} 中隊が動揺した。`);
  sfx("alarm");
  updateStatus();
}

// ---------- 地形の装飾 ----------
function drawVillageDecor(ctx, x, y, c, r) {
  // 小さな家屋2棟（壁と茶色の屋根。2月末の戦いのため雪は載せない）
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

function drawSeaDecor(ctx, x, y, c, r) {
  // 海面の波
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

function drawStoneWallDecor(ctx, x, y, c, r) {
  // 石垣（畑の境界の石積み）
  ctx.fillStyle = "rgba(110,104,94,0.85)";
  for (let i = 0; i < 4; i++) {
    const ox = -12 + i * 6.5 + (hash2(c, r, 60 + i) - 0.5) * 2;
    const oy = (hash2(c, r, 64 + i) - 0.5) * 7;
    ctx.fillRect(x + ox, y + oy, 5.4, 3.4);
  }
  ctx.fillStyle = "rgba(140,134,122,0.8)";
  for (let i = 0; i < 3; i++) {
    const ox = -9 + i * 7 + (hash2(c, r, 70 + i) - 0.5) * 2;
    const oy = -3 + (hash2(c, r, 74 + i) - 0.5) * 6;
    ctx.fillRect(x + ox, y + oy, 4.6, 2.8);
  }
}

// ---------- 勝利点 ----------
// スウェーデン軍の目的はデンマーク軍をスコーネから駆逐すること。
// ただしステンボックには戦後もポメラニア方面で使う軍を残す必要が
// あり、自軍の損害が大きい場合は勝利の格が下がる（温存の制約）。
// デンマーク軍の目的はヘルシンボリとゼーラントへの退路の保持で、
// 脱出できた歩兵部隊が得点になる（殿を務めた精鋭2連隊の働き。
// 騎兵の脱出は容易なため数えない。マラティツェと同じ作法）。
// 鹵獲砲は、終了時に盤上に残るデンマーク砲兵を数える（史実では
// デンマーク軍は砲をすべて失った）。捕虜はシリーズの動的な
// 数え方に倣い、総崩れの時点で盤上に残るデンマーク中隊のうち、
// 市街と丘の線（行6）まで退けなかった部隊だけを数える（史実の
// 捕虜2,500の表現）。
function victoryPoints() {
  const isGen = u => u.type === "gen" || u.general;
  const dead = (side, pred) => countSide(side, u => !u.alive && !u.pending && !u.escaped && pred(u));
  // スウェーデンVP：デンマーク歩兵中隊の壊滅×2＋騎兵中隊の壊滅×1
  // ＋将軍×3＋鹵獲したデンマーク砲×2＋退路の遮断×10
  const foeInfDead = dead("denmark", u => (u.type === "mus" || u.type === "pike") && !isGen(u));
  const foeCavDead = dead("denmark", u => u.type === "cav" && !isGen(u));
  const foeCompDead = foeInfDead + foeCavDead;
  const foeGenDead = dead("denmark", u => isGen(u));
  const capturedArt = countSide("denmark", u => onMap(u) && u.type === "art");
  const exitCut = escapeCutNow() ? 10 : 0;
  const captured = state.collapse
    ? countSide("denmark", u => onMap(u) && isCompany(u) && !isGen(u) && u.row >= CAPTURE_LIMIT_ROW)
    : 0;
  // デンマークVP：スウェーデン中隊の壊滅×1＋スウェーデン将軍の
  // 壊滅×4＋脱出した自軍歩兵中隊×1
  const sweCompDead = dead("sweden", u => isCompany(u) && !isGen(u));
  const sweGenDead = dead("sweden", u => isGen(u));
  const denEscaped = countSide("denmark", u => u.escaped && (u.type === "mus" || u.type === "pike"));
  const sweVP = foeInfDead * 2 + foeCavDead + foeGenDead * 3 + capturedArt * 2 + exitCut + captured;
  const foeVP = sweCompDead + sweGenDead * 4 + denEscaped;
  return { sweVP, foeVP, foeCompDead, foeGenDead, capturedArt, exitCut, captured, denEscaped, sweCompDead, sweGenDead };
}

function judgeByPoints(prefix) {
  const vp = victoryPoints();
  const diff = vp.sweVP - vp.foeVP;
  let level = diff >= 20 ? 3 : diff >= 10 ? 2 : diff >= 4 ? 1 : diff > -4 ? 0 : diff > -10 ? -1 : diff > -20 ? -2 : -3;
  // ステンボックの温存の制約：自軍の損害が大きい勝ちは1段格下げ
  const downgraded = level > 0 && vp.sweCompDead >= STENBOCK_LOSS_LIMIT;
  if (downgraded) level -= 1;
  const detail = `（VP スウェーデン ${vp.sweVP} ― デンマーク ${vp.foeVP}。デンマーク中隊壊滅 ${vp.foeCompDead}、捕虜 ${vp.captured}、鹵獲砲 ${vp.capturedArt}、退路遮断 ${vp.exitCut ? "あり" : "なし"}、脱出したデンマーク歩兵中隊 ${vp.denEscaped}、スウェーデン中隊壊滅 ${vp.sweCompDead}${downgraded ? "。スウェーデン軍の損害が大きいため勝利は1段格下げ" : ""}）`;
  if (level === 3) endGame("sweden", "スウェーデン軍の決定的勝利", `${prefix}デンマーク軍は戦場で壊滅し、スコーネは奪回された。${detail}`);
  else if (level === 2) endGame("sweden", "スウェーデン軍の勝利", `${prefix}デンマーク軍は大きな損害と全ての砲を残してスコーネを去った。史実に近い決着である。${detail}`);
  else if (level === 1) endGame("sweden", "スウェーデン軍の辛勝", `${prefix}デンマーク軍は退いたが、スウェーデン軍の損害も小さくない。${detail}`);
  else if (level === 0) endGame("draw", "引き分け", `${prefix}デンマーク軍は主力の脱出に成功し、スウェーデン軍は戦場を保持したものの決定的な戦果には届かなかった。${detail}`);
  else if (level === -1) endGame("denmark", "デンマーク軍の辛勝", `${prefix}スウェーデン軍は手ひどく叩かれ、デンマーク軍はスコーネの足場を保った。${detail}`);
  else if (level === -2) endGame("denmark", "デンマーク軍の勝利", `${prefix}ステンボックの再建軍は敗れ、デンマーク軍のスコーネ占領は続いた。${detail}`);
  else endGame("denmark", "デンマーク軍の決定的勝利", `${prefix}スウェーデン再建軍は壊滅し、カール12世の本国はデンマークの脅威に晒され続けた。${detail}`);
}

window.GAME_HOOKS = {
  initState() {
    state.escapeCutNoted = false;
    state.rantzauDown = false;
  },
  // 防御修正: 湿地・溝の中（-1）の無防備さ（泥と溝の中で隊形を
  // 整えにくく、追撃の的になる）。石垣・丘・市街の防御は地形値
  // 側で与える
  defenseAdjust(unit, s) {
    const ch = SCENARIO.map[unit.row] && SCENARIO.map[unit.row][unit.col];
    if (ch === "m") s -= 1;
    return s;
  },
  // 射撃修正: 朝の濃霧。ターン1〜4は両軍とも射撃-2、ターン5〜6は
  // -1、ターン7に晴れる（歩兵・砲兵とも）
  fireAdjust(attacker, s) {
    return s - fogLevel();
  },
  // 指揮範囲: 騎兵ユニットとして表現した将軍（ランカウ）にも
  // 将軍の指揮範囲を持たせる
  cmdRadius(u) {
    if (u.general) return cmdRange.gen;
    return null;
  },
  // 騎兵AIの目標選定: デンマーク騎兵はパイクの戦列へ正面から
  // 突っ込まず、まずスウェーデン騎兵を追う（史実で右翼騎兵の
  // 突撃が当初成功した相手は騎兵であり、士官の損害で止まった
  // 経過の表現）。相手騎兵がいなければ標準どおり最も近い敵へ。
  // スウェーデン騎兵は標準どおり。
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
  // 難易度Aの予備大隊の解放：ターン7、またはデンマーク歩兵が
  // 分断地形帯の南縁（行13）に達したら解放
  reserveReleased() {
    if (state.turn >= 7) return true;
    return state.units.some(v => onMap(v) && v.side === "denmark" && isInfantry(v) && isCompany(v) && v.row >= 13);
  },
  introLogs() {
    log("ゲーム開始。1710年2月28日の10時、ヘルシンボリ北方。スコーネを占領したデンマーク軍と、ステンボックの再建軍が、濃霧の中で互いの位置を測りかねている。");
    log(flipped
      ? "1ヘックス＝1中隊（50m）。盤面はあなたの視点に合わせ180°回転表示で、画面の上が史実の南方（スウェーデン軍の来路）である。デンマーク軍（あなた）は下に展開し、スウェーデン軍は上方にいる。方位は右上の表示を参照。"
      : "1ヘックス＝1中隊（50m）。盤面は史実の方位どおり北を上にして表示し、画面の上が北（ヘルシンボリとゼーラントへの渡船場）である。デンマーク軍は北に戦列を張り、砲兵はリングストルプの丘の上にある。スウェーデン軍は南から展開する。");
    log("黄の楔がユニットの正面で、正面は楔の先にある2ヘックス。スウェーデン歩兵は大隊（大隊長＋中隊3）で戦い、ゴーポー（Gå på）で突撃できる。湿地・溝の中の部隊は無防備になる。");
    log(`指揮範囲の設定は「${cmdRange.label}」（大隊長${cmdRange.bn}／将軍${cmdRange.gen}／総司令官${cmdRange.hq}ヘックス）。指揮官を選ぶと範囲が青く表示される。`);
    log(`AI難易度は「${AI_LEVEL_NAMES[aiLevel(state.player === "sweden" ? "denmark" : "sweden")]}」（差は判断の質のみで、戦力・ダイスは変わらない）。`);
    log("霧はターン4まで濃く（射撃-2）、ターン5〜6で薄れ（射撃-1）、ターン7（11時30分）に晴れる。史実ではこの時刻にデンマーク砲兵が発砲を始めた。");
    log("デンマーク軍の損害が嵩めば（あるいはターン19には）ランカウが負傷して統帥を失い、デンマーク軍はヘルシンボリへ退き始める。その際、右翼（東翼）は誤報で動揺する。デンマーク軍は市街の西端の渡船場から脱出でき（1ターン4ユニットまで、砲は運び込めない）、脱出した歩兵中隊は得点になる。市街と丘の線まで退けなかったデンマーク中隊は捕虜として数えられる。スウェーデン中隊が渡船場を押さえると退路は絶たれる。");
    log("ステンボックには戦後も使う軍を残す必要がある。スウェーデン中隊の壊滅が20に達した状態での勝利は、1段格下げされる。");
    log(state.player === "sweden"
      ? "あなたはスウェーデン軍を指揮する。西翼の騎兵でデンマーク左翼を巻き、市街への退路を断て。中央では34門の砲に支えられた歩兵が戦列を破る。ただし自軍の損害は抑えよ。ステンボックの戦死は即時敗北である。"
      : "あなたはデンマーク軍を指揮する。丘の砲兵と戦列でスウェーデン軍を迎え撃ち、右翼騎兵で敵騎兵を叩け。形勢が悪くなれば、近衛と擲弾兵を殿に主力を市街へ退かせ、ゼーラントへ脱出させよ。");
  },
  statusInfo() {
    const v = victoryPoints();
    const fog = fogLevel();
    return {
      weather: fog === 2 ? "🌫 濃霧（射撃-2）" : fog === 1 ? "🌫 霧（射撃-1）" : "",
      morale: state.rantzauDown ? "デンマーク軍：ランカウ負傷・退却中" : state.collapse ? "デンマーク軍：総崩れ" : (state.shock > 0 ? `デンマーク軍の動揺：${state.shock}` : ""),
      escape: (escapeCutNow() ? "ゼーラントへの退路：スウェーデン軍が押さえている（脱出不可）" : `市街への脱出 今ターン ${state.crossings}/${ESCAPE_CAPACITY}`)
        + `／勝利点 瑞 ${v.sweVP} : 丁 ${v.foeVP}`,
    };
  },
  // 脱出：ヘルシンボリ市街の西端の渡船場からゼーラントへ
  // （デンマーク軍）。総崩れ時の敗走先も同じ渡船場とする。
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
    routBlocked() { return escapeCutNow(); },
    infoHint(u) {
      return (u.side === "denmark" && isEscapeHex(u.col, u.row)
        ? `<br>ゼーラントへの渡船場にいる。フェイズ終了時に枠があれば脱出する（今ターン ${state.crossings}/${ESCAPE_CAPACITY}）。スウェーデン中隊が渡船場を押さえている間は脱出できない。砲兵は脱出できない（市街へ運び込めず失われる）。` : "");
    },
  },
  onNewTurn() {
    // ランカウの負傷（決定的判定）
    checkRantzauWound();
    // 退却中のデンマーク軍は北西（ヘルシンボリ）を向いて退く
    faceRoutNorthWest();
  },
  // スウェーデン歩兵がデンマーク戦列の背後（行5以北）に達した
  onBreach() {
    addShock(2, "スウェーデン軍がリングストルプの線へ");
  },
  // 退路が塞がれたことを一度だけ知らせる
  crowdCheck() {
    if (escapeCutNow() && !state.escapeCutNoted) {
      state.escapeCutNoted = true;
      addShock(2, "ゼーラントへの退路遮断");
      log("　スウェーデン軍がヘルシンボリの渡船場を押さえた。デンマーク軍の退路が絶たれた！");
    }
  },
  // スウェーデン中隊が盤上から消えたら点数判定
  onSweCompaniesGone() {
    judgeByPoints("戦場にスウェーデン軍の中隊は残っていない。");
  },
  // 配色：スウェーデン軍は青、デンマーク軍は赤
  unitColors(u) {
    if (u.nation === "swe") return { base: "#26548f", dark: "#16345c", key: "swe", bar0: "#2a63a8", bar1: "#1a3f6e" };
    return { base: "#93322b", dark: "#5f1f1a", key: "den", bar0: "#a83e33", bar1: "#6e261f" };
  },
  // 情報欄のイラスト
  unitArtSrc(u) {
    const target = u || state.selected;
    if (!target) return state.player === "denmark" ? "images/danish-cavalry.webp" : "images/swedish-cavalry.webp";
    if (target.type === "art") return target.side === "sweden" ? "images/artillery-battery.webp" : "images/danish-artillery.webp";
    if (target.type === "mus" || target.type === "pike") return target.side === "sweden" ? "images/swedish-infantry.webp" : "images/danish-infantry.webp";
    if (target.side === "sweden") return "images/swedish-cavalry.webp";
    return "images/danish-cavalry.webp";
  },
  victoryPoints,
  judgeByPoints,
  // 固有の地形装飾：市街・湿地・海・石垣
  drawDecorExtra(ctx, ch, x, y, c, r) {
    if (ch === "V") { drawVillageDecor(ctx, x, y, c, r); return true; }
    if (ch === "m") { drawMarshDecor(ctx, x, y, c, r); return true; }
    if (ch === "~") { drawSeaDecor(ctx, x, y, c, r); return true; }
    if (ch === "k") { drawStoneWallDecor(ctx, x, y, c, r); return true; }
    return false;
  },
};
