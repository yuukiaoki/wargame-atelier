// ヤーコプシュタット 1704・戦術級 — 作品固有の関数群（GAME_HOOKS）
// エンジン本体は shared/js/engine.js。ここにはヤーコプシュタット固有の
// 仕組み（サピエハ軍の不確実さ、車陣＝ラーゲルの死守、西日、橋と
// ダウガヴァ川の退路）だけを置く。設計の正本は
// docs/jakobstadt-1704-tactical-design.md、実装記録は DESIGN-NOTES.md。
"use strict";

const ESCAPE_HEXES = SCENARIO.escapeHexes; // 連合軍の退路（ダウガヴァ川対岸の出口、上端）
const BRIDGE_HEXES = SCENARIO.bridgeHexes; // ヤーコプシュタットの橋
const ESCAPE_CAPACITY = 2; // 1ターンに橋を渡って脱出できる連合軍ユニット数
const CAPTURE_SAFE_ROW = 2; // この行以下（row<=2＝川の上か対岸）まで退いた連合軍中隊は捕虜に数えない
const CAMP_BONUS = 6; // 終了時にロシア歩兵が車陣を保持していれば連合軍に入る点

function isEscapeHex(col, row) {
  return ESCAPE_HEXES.some(([c, r]) => c === col && r === row);
}
function isBridgeHex(col, row) {
  return BRIDGE_HEXES.some(([c, r]) => c === col && r === row);
}
function isLaagerHex(col, row) {
  return SCENARIO.map[row][col] === SCENARIO.worksChar;
}

/* 橋がスウェーデン軍に押さえられているか（退路遮断の判定）。
   スウェーデン中隊が橋の上か対岸の出口にいれば、橋は開いていない。 */
function bridgeCutNow() {
  return state.units.some(u => onMap(u) && u.side === "sweden" && isCompany(u) &&
    (isBridgeHex(u.col, u.row) || isEscapeHex(u.col, u.row)));
}

function tryEscape(unit) {
  if (unit.side !== "allied") return false;
  if (bridgeCutNow()) return false; // 橋はスウェーデン軍に押さえられている
  if (!isEscapeHex(unit.col, unit.row)) return false;
  if (state.crossings >= ESCAPE_CAPACITY) return false;
  unit.escaped = true;
  bumpOcc();
  state.crossings++;
  log(`　連合軍の${unit.name} は橋を渡り、対岸へ脱出した（今ターン ${state.crossings}/${ESCAPE_CAPACITY}）。`);
  updateStatus();
  return true;
}

/* サピエハ軍の部隊が戦場を離れる（離脱・退却の共通処理）。
   スウェーデン側の損害として勝利点に数える（fleeSap/withdrawSap を参照）。 */
function fleeSap(u, reason) {
  u.fled = true;
  u.alive = false;
  bumpOcc();
  log(`　${u.name}は戦場を離れた（${reason}）。`);
}
function withdrawSap(u) {
  u.withdrew = true;
  u.alive = false;
  bumpOcc();
  log(`　${u.name}は東方へ退き、戦場を離れた。`);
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
// 捕虜の数え方はデュナ／プウトゥスクの先例に倣う動的な数え方とする
// （DESIGN-NOTES 参照）: 総崩れの時点で盤上に残る連合軍中隊のうち、
// ダウガヴァ川を渡り終えた帯（row<=2）まで退いた部隊と、車陣に
// 踏みとどまる部隊は数えない。サピエハ軍の離脱・退却はスウェーデン軍の
// 壊滅に含めて数える（戦場を離れた同盟軍は失われた戦力である）。
function victoryPoints() {
  const isGen = u => u.type === "gen" || u.general;
  const foeCompDead = countSide("allied", u => !u.alive && !u.pending && isCompany(u) && !isGen(u));
  const foeCmdDead = countSide("allied", u => !u.alive && !u.pending && u.type === "cmd");
  const foeGenDead = countSide("allied", u => !u.alive && !u.pending && isGen(u));
  const foeEscaped = countSide("allied", u => u.escaped);
  const captured = state.collapse
    ? countSide("allied", u => onMap(u) && isCompany(u) && !isGen(u) &&
        u.row > CAPTURE_SAFE_ROW && !isLaagerHex(u.col, u.row))
    : 0;
  const bridgeHeld = state.units.some(u => onMap(u) && u.side === "sweden" && isCompany(u) && isBridgeHex(u.col, u.row)) ? 3 : 0;
  const campHeld = state.units.some(u => onMap(u) && u.side === "allied" &&
    isInfantry(u) && isLaagerHex(u.col, u.row)) ? CAMP_BONUS : 0;
  const sweCompDead = countSide("sweden", u => !u.alive && !u.pending && isCompany(u) && !isGen(u));
  const sweCmdDead = countSide("sweden", u => !u.alive && !u.pending && u.type === "cmd");
  const sweGenDead = countSide("sweden", u => !u.alive && !u.pending && isGen(u));
  // サピエハ軍の喪失は同盟軍の離脱として軽く数える（本隊の壊滅とは
  // 別格。史実でもサピエハ軍の逃亡は勝敗を決しなかった）
  const sapDead = countSide("sweden", u => u.nation === "sap" && !u.alive && !u.pending && isCompany(u) && !isGen(u));
  const orderlyBonus = foeEscaped >= 8 ? 5 : 0; // 秩序ある撤退
  const sweVP = foeCompDead + foeCmdDead + foeGenDead * 3 + captured + bridgeHeld;
  const foeVP = (sweCompDead - sapDead) * 2 + sapDead + sweCmdDead + sweGenDead * 4 + foeEscaped + orderlyBonus + campHeld;
  return { sweVP, foeVP, foeCompDead, foeEscaped, captured, sweCompDead, sapDead, bridgeHeld, campHeld, orderlyBonus };
}

function judgeByPoints(prefix) {
  const vp = victoryPoints();
  const diff = vp.sweVP - vp.foeVP;
  const detail = `（VP スウェーデン ${vp.sweVP} ― 連合軍 ${vp.foeVP}。連合軍中隊壊滅 ${vp.foeCompDead}、捕虜 ${vp.captured}、脱出 ${vp.foeEscaped}、瑞軍中隊壊滅 ${vp.sweCompDead}、車陣の保持 ${vp.campHeld ? "連合軍" : "なし"}）`;
  if (diff >= 30) endGame("sweden", "スウェーデン軍の決定的勝利", `${prefix}連合軍は野営地ごと潰え、ダウガヴァ川の戦場はスウェーデン軍のものとなった。史実を超える完勝である。${detail}`);
  else if (diff >= 18) endGame("sweden", "スウェーデン軍の勝利", `${prefix}連合軍は大きな損害を受け、橋を渡って退いた。${detail}`);
  else if (diff >= 5) endGame("sweden", "スウェーデン軍の辛勝", `${prefix}野戦には勝ったが、連合軍の損害は限られた。${detail}`);
  else if (diff > -5) endGame("draw", "引き分け", `${prefix}両軍とも決定的な優位を得られなかった。${detail}`);
  else if (diff > -18) endGame("allied", "連合軍の辛勝", `${prefix}スウェーデン軍の攻撃は野営地の前で止まった。${detail}`);
  else if (diff > -30) endGame("allied", "連合軍の勝利", `${prefix}連合軍は陣地を守り切り、スウェーデン軍を退けた。${detail}`);
  else endGame("allied", "連合軍の決定的勝利", `${prefix}スウェーデン軍は野営地の前で大きな損害を受け、ミータウへ退いた。${detail}`);
}

window.GAME_HOOKS = {
  initState() {
    state.bridgeCutNoted = false;
    state.campEntered = false;
    state.sapWithdrawn = false;
    state.sunsetNoted = false;
    for (const u of state.units) {
      if (u.nation === "sap" && isCompany(u)) u.sapStr = u.str;
    }
  },
  // 防御修正: 総崩れの混乱（連合軍の防御-1）と、車陣に踏みとどまる
  // ロシア歩兵の死守（車陣のヘックスで防御+2。車両を盾に戦う。
  // 史実でスウェーデン軍が車陣を破れなかったことの再現）
  defenseAdjust(unit, s, forMelee) {
    if (unit.side === "allied" && state.collapse) s -= 1;
    if (unit.nation === "rus" && isInfantry(unit) && isLaagerHex(unit.col, unit.row)) s += 2;
    return s;
  },
  // 西日: ターン17以降、沈む太陽が連合軍の目を射し、連合軍歩兵の
  // 射撃が乱れる（史実の第二攻撃の局面の再現）
  fireAdjust(attacker, s) {
    if (state.turn >= SCENARIO.sunsetTurn && attacker.side === "allied" && isInfantry(attacker)) s -= 1;
    return s;
  },
  introLogs() {
    log("ゲーム開始。1704年7月26日（スウェーデン暦）の午後、クールラントのヤーコプシュタット。レーヴェンハウプトの軍が、ダウガヴァ川のほとりの連合軍野営地に迫る。");
    log(flipped
      ? "1ヘックス＝1中隊（50m）。盤面はあなたの視点に合わせ180°回転表示で、画面の上が史実の南方（ミータウ方面）である。連合軍（あなた）は下に展開し、スウェーデン軍は上から攻め寄せる。方位は右上の表示を参照。"
      : "1ヘックス＝1中隊（50m）。地図は画面の上が史実の北方（ダウガヴァ川の対岸）である。スウェーデン軍は下端から現れ、上方の町と野営地を目指す。");
    log("黄の楔がユニットの正面で、正面は楔の先の2ヘックス。スウェーデン歩兵は大隊（大隊長＋中隊4）で戦い、ゴーポー（Gå på）で突撃できる。旋回（60°）の移動力消費は兵種と隊形で変わる。");
    log(`指揮範囲の設定は「${cmdRange.label}」（大隊長${cmdRange.bn}／将軍${cmdRange.gen}／総司令官${cmdRange.hq}ヘックス）。指揮官を選ぶと範囲が青く表示される。`);
    log(`AI難易度は「${AI_LEVEL_NAMES[aiLevel(state.player === "sweden" ? "allied" : "sweden")]}」（差は判断の質のみで、戦力・ダイスは変わらない）。`);
    log("サピエハのリトアニア軍はスウェーデン側の同盟軍だが、戦意は脆い。損害を受けるたびに戦意を試され、外れると戦場を離れる。半数が失われれば残りも東方へ退く。レーヴェンハウプトが彼らを追撃専用と見たゆえんである。");
    log("ロシア歩兵は野営地の車陣（茶色のヘックス）を最後の砦とする。総崩れしてもロシア歩兵は橋ではなく車陣へ退き、車陣の中では手強い。夕方（ターン17）からは西日が連合軍の目を射し、連合軍歩兵の射撃が乱れる。");
    log("連合軍のリトアニア騎兵も急ごしらえの貴族軍で、損害を受けると戦場を離れることがある（フサリアは例外的に粘る）。");
    log(state.player === "sweden"
      ? "あなたはスウェーデン軍を指揮する。数で勝る連合軍の戦列を破り、町と野営地を奪って橋を押さえよ。ただしサピエハ軍の離脱は自軍の損害として数えられる。レーヴェンハウプトの戦死は即時敗北である。"
      : "あなたはロシア＝リトアニア連合軍を指揮する。野営地と車陣を背に迎え撃ち、損害を抑えて橋を渡り切るか、ロシア歩兵で車陣を守り切れ。橋を押さえられると退路は絶たれる。");
  },
  statusInfo() {
    return {
      weather: state.turn >= SCENARIO.sunsetTurn ? "🌇 夕方（西日が連合軍の目を射す）" : "☀ 晴天（7月の午後）",
      morale: state.collapse ? "連合軍：総崩れ" : (state.shock > 0 ? `連合軍の動揺：${state.shock}` : ""),
      escape: (bridgeCutNow() ? "橋：スウェーデン軍が押さえている（脱出不可）" : `橋の脱出 今ターン ${state.crossings}/${ESCAPE_CAPACITY}`)
        + (state.sapWithdrawn ? "／サピエハ軍は退却した" : ""),
    };
  },
  // 脱出：ダウガヴァ川の橋を渡り、対岸の出口へ
  escape: {
    side: "allied",
    tryEscape,
    routGoal(u) {
      // ロシア歩兵は橋ではなく車陣（野営地）へ退く（史実の死守の再現）。
      // 最も近い車陣ヘックスを目標にする。
      if (u.nation === "rus" && isInfantry(u)) {
        let goal = null, bestD = Infinity;
        for (let r = 0; r < SCENARIO.rows; r++) {
          for (let c = 0; c < SCENARIO.cols; c++) {
            if (!isLaagerHex(c, r)) continue;
            const d = distance(u.col, u.row, c, r);
            if (d < bestD) { bestD = d; goal = { col: c, row: r }; }
          }
        }
        if (goal) return goal;
      }
      let goal = ESCAPE_HEXES[0], bestD = Infinity;
      for (const [ec, er] of ESCAPE_HEXES) {
        const d = distance(u.col, u.row, ec, er);
        if (d < bestD) { bestD = d; goal = [ec, er]; }
      }
      return { col: goal[0], row: goal[1] };
    },
    infoHint(u) {
      return (u.side === "allied" && isEscapeHex(u.col, u.row)
        ? `<br>対岸の出口にいる。フェイズ終了時に枠があれば脱出する（今ターン ${state.crossings}/${ESCAPE_CAPACITY}）。橋が押さえられている間は脱出できない。` : "");
    },
  },
  onBreach() { addShock(2, "連合軍戦列の突破"); },
  // 橋の遮断・野営地への突入・サピエハ軍の戦意（突破とは独立の記録。
  // 戦闘解決のたびに呼ばれる）
  noteBreachExtra() {
    // 橋の遮断（動揺は初回のみ）
    if (!state.bridgeCutNoted && bridgeCutNow()) {
      state.bridgeCutNoted = true;
      addShock(2, "退路の橋の遮断");
      log("　スウェーデン軍がダウガヴァ川の橋を押さえた。連合軍の退路が絶たれた！");
    }
    // 野営地への突入: スウェーデン中隊が初めて車陣のヘックスに入る
    if (!state.campEntered) {
      const entered = state.units.some(u => onMap(u) && u.side === "sweden" &&
        isCompany(u) && isLaagerHex(u.col, u.row));
      if (entered) {
        state.campEntered = true;
        addShock(2, "スウェーデン軍の野営地への突入");
        log("　スウェーデン軍が連合軍の野営地へ突入した！ 車両を巡る戦いになる。");
      }
    }
    // サピエハ軍の戦意判定: 損害を受けたサピエハ軍の中隊は、判定に
    // 外れると（ダイス3以下）戦場を離れる。戦闘解決のたびに走査する
    // ため、損害の発生した中隊だけが判定の対象になる。
    for (const u of state.units) {
      if (u.nation !== "sap" || !isCompany(u) || !onMap(u)) continue;
      if (u.sapStr == null) u.sapStr = u.str;
      if (u.str >= u.sapStr) continue;
      if (GameRNG.die() <= 3) {
        fleeSap(u, "サピエハ軍の部隊が戦意を失った");
      } else {
        u.sapStr = u.str;
      }
    }
    // リトアニア軍（連合軍）の戦意判定: 急ごしらえの貴族軍は損害に
    // 弱い。損害を受けたリトアニア騎兵の中隊は、判定に外れると
    // 戦場を離れる（フサリア等の精鋭は判定に強い。クリッソウの
    // 王冠軍の先例）。歩兵は野営地を背に踏みとどまるため対象外。
    for (const u of state.units) {
      if (u.nation !== "lit" || u.type !== "cav" || !onMap(u)) continue;
      if (u.litStr == null) u.litStr = u.str;
      if (u.str >= u.litStr) continue;
      const need = u.quality >= 2 ? 1 : 2;
      if (GameRNG.die() <= need) {
        u.fled = true;
        u.alive = false;
        bumpOcc();
        addShock(1, "リトアニア騎兵の部隊が戦場を離れた");
        log(`　${u.name}は損害に耐えかね、戦場を離れた。`);
      } else {
        u.litStr = u.str;
      }
    }
  },
  onNewTurn() {
    // 西日の知らせ
    if (!state.sunsetNoted && state.turn >= SCENARIO.sunsetTurn) {
      state.sunsetNoted = true;
      log("日が傾き、西日が連合軍の目を射し始めた。連合軍歩兵の射撃は乱れやすくなる。");
    }
    // サピエハ軍の退却: 中隊の半数が失われると、残りは東方へ退く
    if (!state.sapWithdrawn) {
      const sap = state.units.filter(u => u.nation === "sap" && isCompany(u));
      const gone = sap.filter(u => u.fled || u.withdrew || !u.alive).length;
      if (sap.length && gone * 2 >= sap.length) {
        state.sapWithdrawn = true;
        log("　サピエハのリトアニア軍は戦場から退却し始めた。残りの部隊は東方へ去っていく。");
        for (const u of sap) if (onMap(u)) u.withdrawing = true;
      }
    }
  },
  // 作品固有の騎兵行動
  aiCavSpecial(u) {
    // 退却中のサピエハ騎兵は東端を目指し、端に達したら盤外へ去る
    if (u.nation === "sap" && u.withdrawing) {
      if (u.col >= SCENARIO.cols - 1) { withdrawSap(u); return true; }
      moveToward(u, (c, r) => (SCENARIO.cols - 1 - c) * 100 + terrainAt(c, r).cost);
      if (u.col >= SCENARIO.cols - 1) withdrawSap(u);
      return true;
    }
    // サピエハの子の独断専行: AI がスウェーデン軍を操作する場合、
    // サピエハの騎兵は序盤から前のめりに敵へ進み、やや不利でも
    // 戦闘を仕掛ける（史実の介入の再現。通常の騎兵AIより前のめり）
    if (u.nation === "sap" && state.turn <= 4) {
      const target = nearestFoe(u);
      if (target && distance(u.col, u.row, target.col, target.row) > 1) {
        moveToward(u, (c, r) => distance(c, r, target.col, target.row) * 100 + terrainAt(c, r).cost, { aspect: true });
      }
      const foe = bestAttackTarget(u);
      if (foe && effectiveRatio(u, foe) >= 0.7) resolveCombat(u, foe);
      return true;
    }
    return false;
  },
  // スウェーデン中隊が盤上から消えたら点数判定（盤外に残る部隊はない）
  onSweCompaniesGone() {
    judgeByPoints("戦場にスウェーデン軍の中隊は残っていない。");
  },
  // 配色：スウェーデン軍は青、サピエハ軍は白、ロシア軍は緑、
  // リトアニア軍（連合軍）は赤
  unitColors(u) {
    if (u.nation === "sap") return { base: "#ddd3b8", dark: "#8a7a52", key: "sap", bar0: "#e8e0c8", bar1: "#b09a68" };
    if (u.side === "sweden") return { base: "#26548f", dark: "#16345c", key: "swe", bar0: "#2a63a8", bar1: "#1a3f6e" };
    if (u.nation === "rus") return { base: "#2f5c3a", dark: "#1d3a24", key: "rus", bar0: "#3a7048", bar1: "#22452b" };
    return { base: "#8f231a", dark: "#571209", key: "lit", bar0: "#a52a21", bar1: "#6e1a12" };
  },
  // 情報欄のイラストは国民・兵種別に出し分ける（リトアニア軍と
  // サピエハ軍の絵はザクセンの絵で代用する）
  unitArtSrc(u) {
    const target = u || state.selected;
    if (!target) return state.player === "allied" ? "images/russian-infantry.webp" : "images/swedish-infantry.webp";
    if (target.nation === "sap") return target.type === "cav" ? "images/saxon-cavalry.webp" : "images/saxon-infantry.webp";
    if (target.side === "sweden") {
      if (target.type === "art") return "images/artillery-battery.webp";
      return target.type === "cav" ? "images/swedish-cavalry.webp" : "images/swedish-infantry.webp";
    }
    if (target.nation === "rus") {
      if (target.type === "art") return "images/russian-artillery.webp";
      return target.type === "cav" ? "images/russian-cavalry.webp" : "images/russian-infantry.webp";
    }
    if (target.type === "art") return "images/saxon-artillery.webp";
    return target.type === "cav" ? "images/saxon-cavalry.webp" : "images/saxon-infantry.webp";
  },
  victoryPoints,
  judgeByPoints,
  // 固有の地形装飾：橋・村落・湿地（車陣は共通エンジンの障害物装飾）
  drawDecorExtra(ctx, ch, x, y, c, r) {
    if (ch === "B") { drawBridgeDecor(ctx, x, y); return true; }
    if (ch === "V") { drawVillageDecor(ctx, x, y, c, r); return true; }
    if (ch === "m") { drawMarshDecor(ctx, x, y, c, r); return true; }
    return false;
  },
};
