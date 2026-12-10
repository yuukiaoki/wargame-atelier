"use strict";
/* ゲモイアーホフ 1705・戦術級：固有の仕組み（共通エンジンのフック）
   - 予定外の開戦：ロシア本隊は第1ターンだけ移動力半減（バウアー旅団と
     前衛を除く）。AI のスウェーデン前哨は最初の2ターン前のめりに仕掛ける
   - ロシア歩兵の遅着：3個連隊は第2〜4ターンに北端から到着する
   - 輜重略奪：輜重地帯に入ったロシア騎兵は2ターン略奪に没頭する
   - 第2線騎兵予備：AI のスウェーデン軍は解放条件まで予備騎兵を温存する
   - 渡河：シュヴェーテ川の中の部隊は防御-1
   - 夕闇：第19ターンから両軍の歩兵の射撃-1
   - ロシア軍の脱出（北端の退路）と終了時の勝利判定 */

const ESCAPE_HEXES = SCENARIO.escapeHexes;
const ESCAPE_CAPACITY = 4; // 1ターンに脱出できる部隊数（退路の幅）
const CAPTURE_SAFE_ROW = 1; // 総崩れ時、この行まで退いた部隊は捕虜に数えない
const CAMP_HEXES = [];
for (let r = 0; r < SCENARIO.rows; r++)
  for (let c = 0; c < SCENARIO.cols; c++)
    if (SCENARIO.map[r][c] === "c") CAMP_HEXES.push([c, r]);

function isEscapeHex(c, r) { return ESCAPE_HEXES.some(([ec, er]) => ec === c && er === r); }
function isCampHex(c, r) { return SCENARIO.map[r] && SCENARIO.map[r][c] === "c"; }
function nearestCampHex(u) {
  let best = null, bd = 1e9;
  for (const [c, r] of CAMP_HEXES) {
    const d = distance(c, r, u.col, u.row);
    if (d < bd) { bd = d; best = { col: c, row: r }; }
  }
  return best;
}
/* 退路が塞がっているか（スウェーデン軍の中隊が脱出ヘックス上にいる） */
function escapeCutNow() {
  return state.units.some(u => onMap(u) && u.side === "sweden" && isCompany(u) && isEscapeHex(u.col, u.row));
}

/* 到着部隊の進入：進入位置に最も近い空きマスへ（決定的配置、乱数なし） */
function findEntryHex(u) {
  const passable = (c, r) => c >= 0 && r >= 0 && c < SCENARIO.cols && r < SCENARIO.rows &&
    terrainAt(c, r).cost != null && !unitAt(c, r, u);
  if (passable(u.enterCol, u.enterRow)) return { col: u.enterCol, row: u.enterRow };
  for (let rad = 1; rad <= 12; rad++) {
    for (let dc = -rad; dc <= rad; dc++) for (let dr = -rad; dr <= rad; dr++) {
      if (Math.max(Math.abs(dc), Math.abs(dr)) !== rad) continue;
      const c = u.enterCol + dc, r = u.enterRow + dr;
      if (passable(c, r)) return { col: c, row: r };
    }
  }
  return { col: u.enterCol, row: u.enterRow };
}
function enterUnit(u) {
  const spot = findEntryHex(u);
  u.col = spot.col; u.row = spot.row;
  u.alive = true; u.pending = false;
  u.mpLeft = maxMpOf(u);
}
function enterDueUnits(turn) {
  const due = state.units.filter(u => u.pending && u.enterTurn === turn);
  const entered = [];
  for (const u of due) {
    enterUnit(u);
    if (u.bnName && !entered.includes(u.bnName)) entered.push(u.bnName);
  }
  for (const name of entered) log(`ロシア軍 ${name} が北から戦場に到着した。`);
  if (due.some(u => u.type === "art")) log("ロシア軍の榴弾砲砲台が到着した。");
}

/* ロシア軍の脱出（北端の退路） */
function tryEscape(u) {
  if (u.type !== "mus" && u.type !== "pike" && u.type !== "cav") return false;
  if (!isEscapeHex(u.col, u.row)) return false;
  if (escapeCutNow()) return false; // 退路を塞がれている間は脱出できない
  if (state.crossings >= ESCAPE_CAPACITY) return false;
  state.crossings++;
  u.alive = false; u.escaped = true;
  log(`${u.name} は北端の退路から戦場を離れた。`);
  return true;
}

/* 輜重略奪：輜重地帯へ入ったロシア騎兵は、2ターンの間、略奪に没頭して
   動けない（隊形の乱れも残る）。ターン開始時（onNewTurn）に処理する */
function lootTick() {
  for (const u of state.units) {
    if (!onMap(u) || u.side !== FOE_SIDE || u.type !== "cav") continue;
    if (u.lootTurns > 0) {
      u.lootTurns--;
      if (u.lootTurns > 0) { u.mp = 0; u.mpLeft = 0; u.attacked = true; }
      else {
        u.mp = u.fullMp != null ? u.fullMp : baseMp(u);
        u.mpLeft = maxMpOf(u);
        log(`${u.name} は輜重の略奪からようやく隊伍に戻った。`);
      }
    } else if (isCampHex(u.col, u.row)) {
      u.lootTurns = 2;
      u.fullMp = u.mp;
      u.mp = 0; u.mpLeft = 0; u.attacked = true;
      addDisorder(u, 1);
      if (!state.lootNoted) {
        state.lootNoted = true;
        log("ロシア竜騎兵がスウェーデン軍の輜重に殺到し、略奪を始めた。追撃は止まった。");
      } else {
        log(`${u.name} は輜重の略奪に没頭している。`);
      }
    }
  }
}

/* 第2線騎兵予備の解放判定（AI がスウェーデン軍を操作する場合に意味を持つ） */
function checkReserveRelease() {
  if (state.reserveReleased) return;
  const sweCompLost = state.units.some(u => u.side === "sweden" && isCompany(u) && !u.alive && !u.pending);
  const rusDeep = state.units.some(u => onMap(u) && u.side === FOE_SIDE && isCompany(u) && u.row >= 16);
  if (sweCompLost || rusDeep || state.turn >= 5) {
    state.reserveReleased = true;
    log("スウェーデン軍の第2線騎兵予備が解放された。反撃に移る。");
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
// 捕虜の数え方はデュナ／ヤーコプシュタットの先例に倣う動的な数え方と
// する: 総崩れの時点で盤上に残るロシア軍中隊のうち、北端の帯
// （row<=1）まで退き終えた部隊は数えない。
function victoryPoints() {
  const foeCompDead = countSide(FOE_SIDE, u => !u.alive && !u.pending && isCompany(u) && !u.escaped);
  const foeCmdDead = countSide(FOE_SIDE, u => !u.alive && !u.pending && u.type === "cmd" && !u.escaped);
  const foeGenDead = countSide(FOE_SIDE, u => !u.alive && !u.pending && u.type === "gen");
  const foeEscaped = countSide(FOE_SIDE, u => u.escaped);
  const captured = state.collapse
    ? countSide(FOE_SIDE, u => onMap(u) && isCompany(u) && u.row > CAPTURE_SAFE_ROW)
    : 0;
  const fieldHeld = state.units.some(u => onMap(u) && u.side === "sweden" && isCompany(u) && u.row <= 8) ? 3 : 0;
  const lootHeld = state.units.some(u => onMap(u) && u.side === FOE_SIDE && isCampHex(u.col, u.row)) ? 6 : 0;
  const sweCompDead = countSide("sweden", u => !u.alive && !u.pending && isCompany(u));
  const sweCmdDead = countSide("sweden", u => !u.alive && !u.pending && u.type === "cmd");
  const sweGenDead = countSide("sweden", u => !u.alive && !u.pending && u.type === "gen");
  const orderlyBonus = foeEscaped >= 6 ? 5 : 0; // 秩序ある撤退
  const sweVP = foeCompDead + foeCmdDead + foeGenDead * 2 + captured + fieldHeld;
  const foeVP = sweCompDead * 2 + sweCmdDead + sweGenDead * 4 + foeEscaped + orderlyBonus + lootHeld;
  return { sweVP, foeVP, foeCompDead, foeCmdDead, foeGenDead, foeEscaped, captured, fieldHeld, lootHeld, sweCompDead, sweCmdDead, sweGenDead, orderlyBonus };
}

function judgeByPoints(prefix) {
  const vp = victoryPoints();
  const diff = vp.sweVP - vp.foeVP;
  const detail = `（VP スウェーデン ${vp.sweVP} ― ロシア ${vp.foeVP}。ロシア軍中隊壊滅 ${vp.foeCompDead}、捕虜 ${vp.captured}、脱出 ${vp.foeEscaped}、瑞軍中隊壊滅 ${vp.sweCompDead}、輜重の保持 ${vp.lootHeld ? "ロシア軍" : "なし"}）`;
  if (diff >= 30) endGame("sweden", "スウェーデン軍の決定的勝利", `${prefix}ロシア軍は大損害を受けて夜陰に紛れて退いた。レーヴェンハウプトの陣地戦術が実を結んだ、史実を超える完勝である。${detail}`);
  else if (diff >= 18) endGame("sweden", "スウェーデン軍の勝利", `${prefix}ロシア軍は手痛い損害を受けて退いた。レーヴェンハウプトはリガへの道を守った。${detail}`);
  else if (diff >= 5) endGame("sweden", "スウェーデン軍の辛勝", `${prefix}野戦には勝ったが代償も大きかった。史実のゲモイアーホフに近い決着である。${detail}`);
  else if (diff > -5) endGame("draw", "引き分け", `${prefix}両軍とも決定的な優位を得られず、暗闇の中で戦闘は終わった。${detail}`);
  else if (diff > -18) endGame("allied", "ロシア軍の辛勝", `${prefix}スウェーデン軍の陣地は持ちこたえたが、ロシア軍の損害は限られた。シェレメーテフは戦場に踏みとどまった。${detail}`);
  else if (diff > -30) endGame("allied", "ロシア軍の勝利", `${prefix}ロシア軍はスウェーデン軍に手痛い打撃を与えた。レーヴェンハウプトはゲモイアーホフへ退いた。${detail}`);
  else endGame("allied", "ロシア軍の決定的勝利", `${prefix}スウェーデン軍の陣地は崩れた。クールラントの情勢は一変した。${detail}`);
}

window.GAME_HOOKS = {
  initState() {
    state.lootNoted = false;
    state.reserveReleased = false;
    state.campNoted = false;
    state.escapeCutNoted = false;
    for (const u of state.units) {
      u.lootTurns = 0;
      // 到着部隊は盤外で待機する
      if (u.enterTurn != null) { u.alive = false; u.pending = true; }
      // 予定外の開戦：ロシア本隊（前衛とバウアー旅団を除く）は
      // 明朝まで待つつもりでいたため、第1ターンは移動力が半減する
      if (u.side === FOE_SIDE && u.enterTurn == null && !u.forward && !u.across) {
        u.fullMp = u.mp;
        u.mp = Math.max(2, Math.floor(u.mp / 2));
        u.mpLeft = maxMpOf(u);
      }
    }
  },

  introLogs() {
    log("ゲーム開始。1705年7月16日（スウェーデン暦）の夕方、クールラントのゲモイアーホフ。シェレメーテフのロシア軍が北から現れた。");
    log(flipped
      ? "1ヘックス＝1中隊（50m）。盤面はあなたの視点に合わせ180°回転表示で、画面の上が史実の南方（ミタウ方面）である。ロシア軍（あなた）は下に展開し、スウェーデン軍は上方の陣地に布陣する。方位は右上の表示を参照。"
      : "1ヘックス＝1中隊（50m）。地図は画面の上が史実の北方である。ロシア軍は上端から現れ、スウェーデン軍は下半分の陣地で迎え撃つ。左（西）がシュヴェーテ川、右（東）がクライン・ヴィルツェンの湿地。");
    log("黄の楔がユニットの正面で、正面は楔の先の2ヘックス。スウェーデン歩兵は大隊（大隊長＋中隊4）で戦い、ゴーポー（Gå på）で突撃できる。旋回（60°）の移動力消費は兵種と隊形で変わる。");
    log(`指揮範囲の設定は「${cmdRange.label}」（大隊長${cmdRange.bn}／将軍${cmdRange.gen}／総司令官${cmdRange.hq}ヘックス）。指揮官を選ぶと範囲が青く表示される。`);
    log(`AI難易度は「${AI_LEVEL_NAMES[aiLevel(state.player === "sweden" ? "allied" : "sweden")]}」（差は判断の質のみで、戦力・ダイスは変わらない）。`);
    log("ロシア軍は明朝まで待つつもりだったが、前哨のシュタッケルベルクの独断で戦闘が始まった。ロシア本隊は第1ターン移動力が半減し、歩兵3個連隊は第2〜4ターンに遅れて到着する。バウアーの竜騎兵旅団はシュヴェーテ川の西岸にいる。");
    log("スウェーデン軍の輜重は左翼の背後にある。ロシア騎兵がそこへ入れば略奪に没頭し、2ターン動けなくなる。第19ターンからは夕闇で両軍の歩兵の射撃が乱れる。");
    log(state.player === "sweden"
      ? "あなたはスウェーデン軍を指揮する。川と湿地に挟まれた陣地を守り、森の線まで戦場を押し戻せ。第2線の騎兵予備は自由に使える。レーヴェンハウプトの戦死は即時敗北である。"
      : "あなたはロシア軍を指揮する。竜騎兵の大軍と遅れて到着する歩兵で陣地を崩せ。本隊は第1ターン動きが鈍い。輜重の略奪は得点になるが、追撃を止めてしまう諸刃の剣である。");
  },

  statusInfo() {
    const v = victoryPoints();
    const lootActive = state.units.some(u => onMap(u) && u.side === FOE_SIDE && u.lootTurns > 0);
    return {
      weather: state.turn >= SCENARIO.darkTurn ? "夕闇（歩兵の射撃-1）" : "夕方（晴れ）",
      morale: state.collapse ? "ロシア軍：総崩れ" :
        (state.shock > 0 ? `ロシア軍の動揺：${state.shock}` : ""),
      escape: `北端への脱出 ${v.foeEscaped} 部隊 ／ 輜重略奪 ${lootActive ? "発生中" : "なし"} ／ 勝利点 瑞 ${v.sweVP} : 露 ${v.foeVP}`,
    };
  },

  escape: {
    side: "allied",
    tryEscape,
    routGoal(u) {
      let best = null, bd = 1e9;
      for (const [c, r] of ESCAPE_HEXES) {
        const d = distance(c, r, u.col, u.row);
        if (d < bd) { bd = d; best = { col: c, row: r }; }
      }
      return best;
    },
    infoHint() {
      return "ロシア軍の狙いは北端の退路（上端）への脱出です。スウェーデン軍が退路を塞げば脱出できなくなります。";
    },
  },

  onNewTurn() {
    // 第2ターン：ロシア本隊の混乱が解ける
    if (state.turn === 2) {
      for (const u of state.units) {
        if (u.side === FOE_SIDE && u.fullMp != null && !(u.lootTurns > 0)) {
          u.mp = u.fullMp; u.mpLeft = maxMpOf(u);
        }
      }
      log("ロシア軍本隊は態勢を立て直した（移動力の制限が解けた）。");
    }
    // ロシア歩兵の到着
    enterDueUnits(state.turn);
    // 輜重略奪の進行
    lootTick();
    // 第2線騎兵予備の解放判定
    checkReserveRelease();
  },

  /* 戦闘のたびに呼ばれる到達記録：輜重地帯への初到達の知らせと、
     予備解放の判定 */
  noteBreachExtra() {
    if (!state.campNoted && state.units.some(u => onMap(u) && u.side === FOE_SIDE && u.type === "cav" && isCampHex(u.col, u.row))) {
      state.campNoted = true;
      log("ロシア竜騎兵がスウェーデン軍の輜重地帯に到達した。");
    }
    checkReserveRelease();
  },

  onBreach() {
    addShock(2, "スウェーデン歩兵が森の線を破った");
  },

  /* 防御修正：ロシア軍総崩れ時の混乱（-1）と、シュヴェーテ川の中の
     部隊の無防備さ（-1、両軍共通） */
  defenseAdjust(unit, s) {
    if (unit.side === FOE_SIDE && state.collapse) s -= 1;
    if (SCENARIO.map[unit.row] && SCENARIO.map[unit.row][unit.col] === "f") s -= 1;
    return s;
  },
  /* 夕闇：第19ターンから両軍の歩兵の射撃-1 */
  fireAdjust(attacker, s) {
    if (state.turn >= SCENARIO.darkTurn && isInfantry(attacker)) s -= 1;
    return s;
  },

  /* 作品固有の騎兵AI：
     - スウェーデン前哨は最初の2ターン、独断で前のめりに仕掛ける
     - スウェーデン第2線騎兵予備は解放まで温存する
     - ロシア騎兵は略奪中は動かない。突破後に相手がいなければ輜重へ向かう */
  aiCavSpecial(u) {
    if (u.side === "sweden") {
      if (u.vanguard && state.turn <= 2) {
        const target = nearestFoe(u);
        if (target && distance(u.col, u.row, target.col, target.row) > 1) {
          moveToward(u, (c, r) => distance(c, r, target.col, target.row) * 100 + terrainAt(c, r).cost, { aspect: true });
        }
        const foe = bestAttackTarget(u);
        if (foe && effectiveRatio(u, foe) >= 0.55) resolveCombat(u, foe);
        return true;
      }
      if (u.reserve && !state.reserveReleased) {
        const near = state.units.some(f => onMap(f) && f.side === FOE_SIDE && isCompany(f) &&
          distance(u.col, u.row, f.col, f.row) <= 3);
        if (!near) { u.mpLeft = 0; return true; }
        return false; // 敵が迫れば通常の騎兵AIで迎え撃つ
      }
      return false;
    }
    // ロシア騎兵
    if (u.lootTurns > 0) { u.mpLeft = 0; return true; }
    // スウェーデン第1線より南に出て、近くに敵中隊がいなければ輜重へ
    if (u.row >= 19 && !isCampHex(u.col, u.row)) {
      const nearFoe = state.units.some(f => onMap(f) && f.side === "sweden" && isCompany(f) &&
        distance(u.col, u.row, f.col, f.row) <= 2);
      if (!nearFoe) {
        const camp = nearestCampHex(u);
        if (camp) {
          moveToward(u, (c, r) => distance(c, r, camp.col, camp.row) * 100 + terrainAt(c, r).cost);
          return true;
        }
      }
    }
    return false;
  },

  /* 退路が塞がれたことを一度だけ知らせる（脱出の可否自体は
     tryEscape が escapeCutNow で判定する） */
  crowdCheck() {
    if (escapeCutNow() && !state.escapeCutNoted) {
      state.escapeCutNoted = true;
      log("スウェーデン軍が北端の退路を塞いだ。ロシア軍の脱出路が断たれた。");
    }
  },

  /* スウェーデン軍の中隊が全滅したら勝利点で判定 */
  onSweCompaniesGone() {
    judgeByPoints("戦場にスウェーデン軍の中隊は残っていない。");
  },

  victoryPoints,
  judgeByPoints,

  /* 固有の地形装飾：橋・村落・湿地・川（渡河点）・輜重地帯 */
  drawDecorExtra(ctx, ch, x, y, c, r) {
    if (ch === "B") { drawBridgeDecor(ctx, x, y); return true; }
    if (ch === "V") { drawVillageDecor(ctx, x, y, c, r); return true; }
    if (ch === "m") { drawMarshDecor(ctx, x, y, c, r); return true; }
    if (ch === "f") {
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
      return true;
    }
    if (ch === "c") {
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
      return true;
    }
    return false;
  },
};
