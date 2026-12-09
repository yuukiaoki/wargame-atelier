// プウトゥスク 1703・戦術級 — 作品固有の関数群（GAME_HOOKS）
// エンジン本体は shared/js/engine.js。ここにはプウトゥスク固有の仕組み
// （純騎兵戦、ザクセン軍の初期硬直、ブフヴァルト竜騎兵の橋への疾走、
// 橋の隘路と溺死、ポーランド補助騎兵の早期離脱、ボイストの捕獲）
// だけを置く。設計の正本は docs/pultusk-1703-tactical-design.md、
// 実装記録は DESIGN-NOTES.md。
"use strict";

const ESCAPE_HEXES = SCENARIO.escapeHexes; // 連合軍の退路（ナレフ川対岸の出口、上端）
const BRIDGE_HEXES = SCENARIO.bridgeHexes; // ナレフ川南腕の橋
const ESCAPE_CAPACITY = 2; // 1ターンに橋を渡って脱出できる連合軍ユニット数
const CAPTURE_LINE_ROW = 6; // この行より北（row<6＝川の上か対岸）まで渡り終えた中隊は捕虜に数えない
const RALLY_HEX = [15, 9]; // ザクセン軍の後退の目安（町の中。史実のシュタイナウの退却）

function isEscapeHex(col, row) {
  return ESCAPE_HEXES.some(([c, r]) => c === col && r === row);
}
function isBridgeHex(col, row) {
  return BRIDGE_HEXES.some(([c, r]) => c === col && r === row);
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

/* ポーランド補助騎兵が戦場を離れる（離脱・退却の共通処理） */
function fleePol(u, reason) {
  u.fled = true;
  u.alive = false;
  bumpOcc();
  addShock(1, reason);
  log(`　${u.name}は戦場を離れた。`);
}
function withdrawPol(u) {
  u.withdrew = true;
  u.alive = false;
  bumpOcc();
  log(`　${u.name}は東方へ退き、戦場を離れた。`);
}

// ---------- 地形の装飾 ----------
function drawVillageDecor(ctx, x, y, c, r) {
  // 小さな家屋2棟（壁と茶色の屋根。5月の戦いのため雪は載せない）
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
// 総崩れの時点で盤上に残る連合軍中隊のうち、ナレフ川を渡り終えていない
// （中州以南＝CAPTURE_LINE_ROW 以南に残る）部隊だけを捕虜とする。
// 橋の上の部隊は渡河中として数えず、対岸まで渡った部隊と盤外へ脱出した
// 部隊も数えない。補助騎兵の離脱・退却は「壊滅」に含めて数える
// （戦場を離れた戦力は失われた戦力である）。
function victoryPoints() {
  // 将軍4名（ブフヴァルト、リッデルヒエルム、ボイスト、シューレンブルク）は
  // 騎兵ユニットとして表現しているため（general フラグ）、中隊の数からは
  // 除き、将軍として別に数える（DESIGN-NOTES 参照）。
  const isGen = u => u.type === "gen" || u.general;
  const foeCompDead = countSide("allied", u => !u.alive && !u.pending && isCompany(u) && !isGen(u));
  const foeGenDead = countSide("allied", u => !u.alive && !u.pending && isGen(u));
  const foeEscaped = countSide("allied", u => u.escaped);
  const captured = state.collapse
    ? countSide("allied", u => onMap(u) && isCompany(u) && !isGen(u) && u.row >= CAPTURE_LINE_ROW)
    : 0;
  const beustBonus = state.beustCaptured ? 2 : 0;
  const bridgeHeld = state.units.some(u => onMap(u) && u.side === "sweden" && isCompany(u) && isBridgeHex(u.col, u.row)) ? 3 : 0;
  const sweCompDead = countSide("sweden", u => !u.alive && !u.pending && isCompany(u) && !isGen(u));
  const sweGenDead = countSide("sweden", u => !u.alive && !u.pending && isGen(u));
  const orderlyBonus = foeEscaped >= 8 ? 5 : 0; // 秩序ある撤退
  const townBonus = state.townEntered ? 0 : 3; // 町を最後まで渡させなければ+3
  const sweVP = foeCompDead + foeGenDead * 3 + captured + beustBonus + bridgeHeld;
  const foeVP = sweCompDead * 2 + sweGenDead * 4 + foeEscaped + orderlyBonus + townBonus;
  return { sweVP, foeVP, foeCompDead, foeEscaped, captured, sweCompDead, beustBonus, bridgeHeld, orderlyBonus, townBonus };
}

function judgeByPoints(prefix) {
  const vp = victoryPoints();
  const diff = vp.sweVP - vp.foeVP;
  const detail = `（VP スウェーデン ${vp.sweVP} ― 連合軍 ${vp.foeVP}。連合軍中隊壊滅 ${vp.foeCompDead}、捕虜 ${vp.captured}、脱出 ${vp.foeEscaped}、瑞軍中隊壊滅 ${vp.sweCompDead}）`;
  if (diff >= 26) endGame("sweden", "スウェーデン軍の決定的勝利", `${prefix}ザクセン軍は橋のたもとで潰え、町と輜重はスウェーデン軍の手に落ちた。史実に迫る完勝である。${detail}`);
  else if (diff >= 16) endGame("sweden", "スウェーデン軍の勝利", `${prefix}連合軍は大きな損害を受け、橋を渡って退いた。${detail}`);
  else if (diff >= 4) endGame("sweden", "スウェーデン軍の辛勝", `${prefix}稜線の戦いは制したが、連合軍の損害は限られた。${detail}`);
  else if (diff > -4) endGame("draw", "引き分け", `${prefix}両軍とも決定的な優位を得られなかった。${detail}`);
  else if (diff > -16) endGame("allied", "連合軍の辛勝", `${prefix}スウェーデン軍の奇襲は稜線の前で止まった。${detail}`);
  else if (diff > -26) endGame("allied", "連合軍の勝利", `${prefix}連合軍は陣地を守り、秩序を保って戦場を制した。${detail}`);
  else endGame("allied", "連合軍の決定的勝利", `${prefix}スウェーデン軍は湿地の縁で大きな損害を受け、撃退された。${detail}`);
}

window.GAME_HOOKS = {
  initState() {
    // ザクセン軍の初期硬直: 最初の2ターン、ザクセン軍（補助騎兵を除く）の
    // 移動力を半減する。u.mp を書き換え、ターン3の開始時に戻す
    // （advancePhase の移動力リセットは maxMpOf＝u.mp 基準のため、
    // リセット前に戻せばそのターンから全速になる）。
    state.rigid = true;
    state.townEntered = false;
    state.bridgeCutNoted = false;
    state.beustDone = false;
    state.beustCaptured = false;
    state.polWithdrawn = false;
    state.polNerveDone = false;
    for (const u of state.units) {
      if (u.nation === "sax") {
        u.fullMp = u.mp;
        u.mp = Math.max(2, Math.floor(u.mp / 2));
        u.mpLeft = maxMpOf(u);
      }
      if (u.nation === "pol" && isCompany(u)) u.polStr = u.str;
    }
  },
  // 防御修正: 総崩れの混乱（連合軍の防御-1）
  defenseAdjust(unit, s, forMelee) {
    if (unit.side === "allied" && state.collapse) s -= 1;
    return s;
  },
  // 指揮範囲: 騎兵ユニットとして表現した将軍（general フラグ）にも
  // 将軍の指揮範囲を持たせる（エンジンの cmdRadiusOf は兵種で決めるため）
  cmdRadius(u) {
    if (u.general) return cmdRange.gen;
    return null;
  },
  introLogs() {
    log("ゲーム開始。1703年5月1日の朝、ポーランドのプウトゥスク。カール12世の騎兵だけの軍が、夜間の湿地を抜けてザクセン軍の前に現れた。");
    log(flipped
      ? "1ヘックス＝1中隊（50m）。盤面はあなたの視点に合わせ180°回転表示で、画面の上が史実の南方（ワルシャワ方面）である。連合軍（あなた）は下に展開し、スウェーデン軍は上から攻め寄せる。方位は右上の表示を参照。"
      : "1ヘックス＝1中隊（50m）。地図は画面の上が史実の北方（ナレフ川の対岸）である。スウェーデン軍は下端の湿地帯から現れ、上方の町と橋を目指す。");
    log("黄の楔がユニットの正面で、正面は楔の先にある2ヘックス。両軍とも歩兵・砲兵はおらず、戦いは騎兵の突撃と追撃で決まる。旋回（60°）の移動力消費は騎兵1・指揮官0。");
    log(`指揮範囲の設定は「${cmdRange.label}」（大隊長${cmdRange.bn}／将軍${cmdRange.gen}／総司令官${cmdRange.hq}ヘックス）。指揮官を選ぶと範囲が青く表示される。`);
    log(`AI難易度は「${AI_LEVEL_NAMES[aiLevel(state.player === "sweden" ? "allied" : "sweden")]}」（差は判断の質のみで、戦力・ダイスは変わらない）。`);
    log("シュタイナウはスウェーデン歩兵の随伴を誤認し、退却を決めた。ザクセン軍は最初の2ターン、移動力が半減する（初期硬直）。ポーランド＝リトアニア補助騎兵は損害に弱く、戦場を離れやすい。");
    log("連合軍の退路は、町の東の橋を渡った対岸の出口だけだ。スウェーデン中隊が橋を押さえると脱出はできなくなる。先鋒ブフヴァルトの竜騎兵は、敵が近くにいなければ橋へ疾走する。");
    log(state.player === "sweden"
      ? "あなたはスウェーデン軍を指揮する。硬直したザクセン軍に退却の暇を与えず、稜線の2線を崩して町へ突入し、橋を押さえよ。王自身が戦死すれば、その時点で遠征は終わる。"
      : "あなたはザクセン＝リトアニア連合軍を指揮する。序盤の硬直を凌ぎ、稜線で迎え撃つか、秩序を保って橋を渡り切れ。橋を押さえられると退路は絶たれる。");
  },
  statusInfo() {
    return {
      weather: "☀ 晴天（5月の朝）",
      morale: state.collapse ? "連合軍：総崩れ" : (state.shock > 0 ? `連合軍の動揺：${state.shock}` : ""),
      escape: (bridgeCutNow() ? "橋：スウェーデン軍が押さえている（脱出不可）" : `橋の脱出 今ターン ${state.crossings}/${ESCAPE_CAPACITY}`)
        + (state.rigid ? "／ザクセン軍は初期硬直" : "")
        + (state.polWithdrawn ? "／補助騎兵は退却した" : ""),
    };
  },
  // 脱出：ナレフ川の橋を渡り、対岸の出口へ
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
    // 橋が押さえられている間、総崩れの部隊は潰走せずに戦い続ける
    routBlocked() { return bridgeCutNow(); },
    infoHint(u) {
      return (u.side === "allied" && isEscapeHex(u.col, u.row)
        ? `<br>対岸の出口にいる。フェイズ終了時に枠があれば脱出する（今ターン ${state.crossings}/${ESCAPE_CAPACITY}）。橋が押さえられている間は脱出できない。` : "");
    },
  },
  // 町への突入・橋の遮断・補助騎兵の戦意・ボイストの捕獲
  // （突破とは独立の記録。戦闘解決のたびに呼ばれる）
  noteBreachExtra() {
    // 町への突入: スウェーデン中隊が初めて町のヘックスに入る
    if (!state.townEntered) {
      const entered = state.units.some(u => onMap(u) && u.side === "sweden" &&
        isCompany(u) && SCENARIO.map[u.row][u.col] === "V");
      if (entered) {
        state.townEntered = true;
        addShock(2, "スウェーデン軍の町への突入");
        log("　スウェーデン騎兵がプウトゥスクの町へ突入した！ 町中での騎兵戦になる。");
      }
    }
    // 橋の遮断（動揺は初回のみ）
    if (!state.bridgeCutNoted && bridgeCutNow()) {
      state.bridgeCutNoted = true;
      addShock(2, "退路の橋の遮断");
      log("　スウェーデン軍がナレフ川の橋を押さえた。連合軍の退路が絶たれた！");
    }
    // 補助騎兵の戦意判定: 損害を受けた補助騎兵の中隊は、判定に外れると
    // 戦場を離れる（ダイス3以下）。戦闘解決のたびに走査するため、
    // 損害の発生した中隊だけが判定の対象になる。
    for (const u of state.units) {
      if (u.nation !== "pol" || !isCompany(u) || !onMap(u)) continue;
      if (u.polStr == null) u.polStr = u.str;
      if (u.str >= u.polStr) continue;
      if (GameRNG.die() <= 3) {
        fleePol(u, "補助騎兵の部隊が戦場を離れた");
      } else {
        u.polStr = u.str;
      }
    }
    // ボイストの捕獲: 損害を受けたボイスト中将は、町での戦いが始まると
    // 水車小屋に隠れていたところをカール12世自身に捕らえられる（故事の再現）。
    // 王の隣接を条件にしないのは、共通エンジンの将軍AIが歩兵の重心に
    // 追随する設計で、純騎兵戦では総司令官が前線へ進まないため
    // （DESIGN-NOTES 参照）。
    if (!state.beustDone) {
      const karl = state.units.find(u => u.hq && u.side === "sweden");
      const beust = state.units.find(u => (u.type === "gen" || u.general) && /ボイスト/.test(u.name));
      if (beust && !onMap(beust)) {
        state.beustDone = true; // 戦死した場合は捕獲は起きない
      } else if (karl && beust && onMap(karl) && onMap(beust) &&
        beust.str < beust.maxStr && (state.townEntered || state.bridgeCutNoted)) {
        state.beustDone = true;
        state.beustCaptured = true;
        beust.alive = false;
        bumpOcc();
        addShock(2, "ボイスト中将の捕獲");
        log("　ボイスト中将は水車小屋に隠れていたが、カール12世自身に捕らえられた！");
      }
    }
  },
  onNewTurn() {
    // ザクセン軍の初期硬直の解除（ターン3から全速）
    if (state.rigid && state.turn >= 3) {
      state.rigid = false;
      for (const u of state.units) {
        if (u.nation === "sax" && u.fullMp != null) {
          u.mp = u.fullMp;
          u.mpLeft = maxMpOf(u);
        }
      }
      log("ザクセン軍は態勢を立て直し、通常の速度で動けるようになった。");
    }
    // 補助騎兵の動揺（ターン2）: スウェーデン軍の全容を見て、判定に
    // 外れた（ダイス2以下）部隊は戦う前に戦場を離れる
    if (!state.polNerveDone && state.turn >= 2) {
      state.polNerveDone = true;
      for (const u of state.units) {
        if (u.nation !== "pol" || !isCompany(u) || !onMap(u)) continue;
        if (GameRNG.die() <= 2) fleePol(u, "補助騎兵の部隊が戦場を離れた");
      }
    }
    // 補助騎兵の退却: 中隊の半数が失われると、残りは東方へ退く
    if (!state.polWithdrawn) {
      const pol = state.units.filter(u => u.nation === "pol" && isCompany(u));
      const gone = pol.filter(u => u.fled || u.withdrew || !u.alive).length;
      if (pol.length && gone * 2 >= pol.length) {
        state.polWithdrawn = true;
        log("　ポーランド＝リトアニア補助騎兵は戦場から退却し始めた。残りの旗隊は東方へ去っていく。");
        for (const u of pol) if (onMap(u)) u.withdrawing = true;
      }
    }
  },
  // 作品固有の騎兵行動
  aiCavSpecial(u) {
    // 退却中の補助騎兵は東端を目指し、端に達したら盤外へ去る
    if (u.nation === "pol" && u.withdrawing) {
      if (u.col >= SCENARIO.cols - 1) { withdrawPol(u); return true; }
      moveToward(u, (c, r) => (SCENARIO.cols - 1 - c) * 100 + terrainAt(c, r).cost);
      if (u.col >= SCENARIO.cols - 1) withdrawPol(u);
      return true;
    }
    // 初期硬直中のザクセン騎兵は、町方面への後退を優先する。
    // ただし既に敵と接している中隊は、背を見せずその場で応戦する
    // （後退一辺倒だと殿の部隊から順に各個撃破されるため、検証で調整）。
    if (u.nation === "sax" && state.rigid) {
      const adj = bestAttackTarget(u);
      if (adj && effectiveRatio(u, adj) >= 0.9) return false; // 通常の騎兵AIで応戦
      moveToward(u, (c, r) => distance(c, r, RALLY_HEX[0], RALLY_HEX[1]) * 100 + terrainAt(c, r).cost);
      u.face = 4; // 敵に正面を向けたまま後退する（戦闘後退。背を見せると
      // 側面・背面攻撃の修正で一方的に崩れるため、検証で調整）
      const foe = bestAttackTarget(u);
      if (foe && effectiveRatio(u, foe) >= 1.0) resolveCombat(u, foe);
      return true;
    }
    // ブフヴァルトの竜騎兵は、近くに敵がいなければ橋へ疾走する。
    // 第3ターンから（本隊と歩調を合わせて前進してから側面へ回る。
    // 初手から全力で走らせると退路遮断が確定しすぎたため、検証で調整）
    if (u.flank && state.turn >= 3) {
      const foe = nearestFoe(u);
      if (foe && distance(u.col, u.row, foe.col, foe.row) <= 3) return false; // 通常の騎兵AIに委ねる
      moveToward(u, (c, r) => {
        let d = Infinity;
        for (const [bc, br] of BRIDGE_HEXES) d = Math.min(d, distance(c, r, bc, br));
        return d * 100 + terrainAt(c, r).cost;
      });
      const foe2 = bestAttackTarget(u);
      if (foe2 && effectiveRatio(u, foe2) >= 0.9) resolveCombat(u, foe2);
      return true;
    }
    return false;
  },
  // スウェーデン中隊が盤上から消えたら点数判定（盤外に残る部隊はない）
  onSweCompaniesGone() {
    judgeByPoints("戦場にスウェーデン軍の中隊は残っていない。");
  },
  // 配色：スウェーデン軍は青、ザクセン軍は赤、補助騎兵は白
  unitColors(u) {
    if (u.side === "sweden") return { base: "#26548f", dark: "#16345c", key: "swe", bar0: "#2a63a8", bar1: "#1a3f6e" };
    if (u.nation === "pol") return { base: "#ddd3b8", dark: "#8a7a52", key: "pol", bar0: "#e8e0c8", bar1: "#b09a68" };
    return { base: "#8f231a", dark: "#571209", key: "sax", bar0: "#a52a21", bar1: "#6e1a12" };
  },
  // 情報欄のイラストは両軍とも騎兵の絵（歩兵・砲兵はいない）
  unitArtSrc(u) {
    const target = u || state.selected;
    if (!target) return state.player === "allied" ? "images/saxon-cavalry.webp" : "images/swedish-cavalry.webp";
    return target.side === "sweden" ? "images/swedish-cavalry.webp" : "images/saxon-cavalry.webp";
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
