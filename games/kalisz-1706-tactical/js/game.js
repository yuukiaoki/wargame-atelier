// カリシュ 1706・戦術級 — 作品固有の関数群（GAME_HOOKS）
// エンジン本体は shared/js/engine.js。ここにはカリシュ固有の仕組み
// （プロスナ川の陣地、ポーランド両翼の早期潰走、捕虜出身部隊の降伏、
// メンシコフ予備の解放と過剰追撃の孤立、方陣の最後の抵抗、ザクセン軍の
// 戦意の鈍さ、マルデフェルトの降伏、輜重略奪、夕闇）だけを置く。
// 設計の正本は docs/kalisz-1706-tactical-design.md、実装記録は DESIGN-NOTES.md。
"use strict";

const ESCAPE_HEXES = SCENARIO.escapeHexes; // 北端の街道出口（連合軍の退路）
const ESCAPE_CAPACITY = 3; // 1ターンに脱出できる連合軍ユニット数
const CAPTURE_SAFE_ROW = 2; // 総崩れ時、この行まで退いた部隊は捕虜に数えない
const RIVER_ROW = SCENARIO.riverRow; // プロスナ川の行
const CAMP_HEXES = [];
for (let r = 0; r < SCENARIO.rows; r++)
  for (let c = 0; c < SCENARIO.cols; c++)
    if (SCENARIO.map[r][c] === "c") CAMP_HEXES.push([c, r]);

function isEscapeHex(col, row) {
  return ESCAPE_HEXES.some(([c, r]) => c === col && r === row);
}
function isCampHex(c, r) { return SCENARIO.map[r] && SCENARIO.map[r][c] === "c"; }
function nearestCampHex(u) {
  let best = null, bd = 1e9;
  for (const [c, r] of CAMP_HEXES) {
    const d = distance(c, r, u.col, u.row);
    if (d < bd) { bd = d; best = { col: c, row: r }; }
  }
  return best;
}
/* 退路が塞がっているか（スウェーデン中隊が出口の上にいる） */
function escapeCutNow() {
  return state.units.some(u => onMap(u) && u.side === "sweden" && isCompany(u) && isEscapeHex(u.col, u.row));
}

function tryEscape(unit) {
  if (unit.side !== "allied") return false;
  if (unit.type !== "mus" && unit.type !== "pike" && unit.type !== "cav") return false;
  if (!isEscapeHex(unit.col, unit.row)) return false;
  if (escapeCutNow()) return false;
  if (state.crossings >= ESCAPE_CAPACITY) return false;
  unit.escaped = true;
  unit.alive = false;
  bumpOcc();
  state.crossings++;
  log(`　連合軍の${unit.name} は北の街道へ脱出した（今ターン ${state.crossings}/${ESCAPE_CAPACITY}）。`);
  updateStatus();
  return true;
}

/* ===== スウェーデン側の同盟軍（ポーランド／リトアニア）の戦意 ===== */
const isAllyAux = u => u.side === "sweden" && (u.nation === "pol" || u.nation === "lit") && isCompany(u);
function fleeAlly(u) {
  u.fled = true;
  u.alive = false;
  bumpOcc();
  log(`　${u.name}は戦場を離れた。`);
}
function withdrawAlly(u) {
  u.withdrew = true;
  u.alive = false;
  bumpOcc();
  log(`　${u.name}はカリシュ方面へ退き、戦場を離れた。`);
}

/* ===== 輜重略奪（連合軍騎兵） ===== */
function lootTick() {
  for (const u of state.units) {
    if (!onMap(u) || u.side !== "allied" || u.type !== "cav") continue;
    if (u.lootTurns > 0) {
      u.lootTurns--;
      if (u.lootTurns > 0) { u.mp = 0; u.mpLeft = 0; u.attacked = true; }
      else {
        u.mp = u.fullMp != null ? u.fullMp : baseMp(u);
        u.mpLeft = maxMpOf(u);
        log(`　${u.name} は輜重の略奪からようやく隊伍に戻った。`);
      }
    } else if (isCampHex(u.col, u.row)) {
      u.lootTurns = 2;
      u.fullMp = u.mp;
      u.mp = 0; u.mpLeft = 0; u.attacked = true;
      addDisorder(u, 1);
      if (!state.lootNoted) {
        state.lootNoted = true;
        log("　連合軍の騎兵がスウェーデン軍の輜重に殺到し、略奪を始めた。追撃は止まった。");
      } else {
        log(`　${u.name} は輜重の略奪に没頭している。`);
      }
    }
  }
}

/* ===== メンシコフ予備の解放判定 ===== */
function checkReserveRelease() {
  if (state.reserveReleased) return;
  const line1 = state.units.filter(u => u.bn === "cav-rus-1" && isCompany(u));
  const line1Gone = line1.length > 0 && line1.every(u => !onMap(u));
  const sweCrossed = state.units.some(u => onMap(u) && u.side === "sweden" && u.type === "cav" && u.row < RIVER_ROW);
  if (line1Gone || sweCrossed || state.turn >= 6) {
    state.reserveReleased = true;
    log("　メンシコフは予備の竜騎兵を解き放った。新鮮な戦隊が戦場へなだれ込む。");
  }
}

// ---------- 地形の装飾 ----------
function drawVillageDecor(ctx, x, y, c, r) {
  // 小さな家屋2棟（壁と茶色の屋根。10月末のため雪は載せない）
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

function drawRiverDecor(ctx, x, y, c, r) {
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
}

function drawBridgeDecor(ctx, x, y) {
  // 木橋の橋板と欄干
  ctx.fillStyle = "rgba(122,92,58,0.95)";
  ctx.fillRect(x - 13, y - 5, 26, 10);
  ctx.strokeStyle = "rgba(80,58,32,0.9)";
  ctx.lineWidth = 1.2;
  for (let i = -2; i <= 2; i++) {
    ctx.beginPath(); ctx.moveTo(x + i * 5.2, y - 5); ctx.lineTo(x + i * 5.2, y + 5); ctx.stroke();
  }
  ctx.strokeStyle = "rgba(60,42,22,0.9)";
  ctx.beginPath(); ctx.moveTo(x - 13, y - 6.5); ctx.lineTo(x + 13, y - 6.5); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x - 13, y + 6.5); ctx.lineTo(x + 13, y + 6.5); ctx.stroke();
}

function drawCampDecor(ctx, x, y) {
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
}

// ---------- 勝利点 ----------
// 捕虜の数え方はワルシャワ／ゲモイアーホフの動的な数え方に倣う：
// 総崩れの時点で盤上に残る連合軍中隊のうち、北端の帯（row<=2）まで
// 退き終えた部隊は数えない。スウェーデン軍団（正規・捕虜出身を問わず
// 瑞軍団の中隊）の壊滅・降伏は連合軍の得点として重く数え、同盟
// ポーランド／リトアニアの壊滅・離脱は軽く数える。
const CORPS_NATIONS = ["swe", "bav", "fra", "swi"];
function victoryPoints() {
  const isGen = u => u.type === "gen" || u.general;
  const foeCompDead = countSide("allied", u => !u.alive && !u.pending && isCompany(u) && !isGen(u) && !u.escaped);
  const foeGenDead = countSide("allied", u => !u.alive && !u.pending && isGen(u));
  const foeEscaped = countSide("allied", u => u.escaped);
  const captured = state.collapse
    ? countSide("allied", u => onMap(u) && isCompany(u) && !isGen(u) && u.row > CAPTURE_SAFE_ROW)
    : 0;
  // 陣地保持は「川の南に残った瑞軍団中隊」の数で数える（最大12）。
  // 軍団を温存して陣地を守ることがスウェーデン側の勝ち筋であるため。
  const corpsSouth = countSide("sweden", u => onMap(u) && isCompany(u) &&
    CORPS_NATIONS.includes(u.nation) && u.row > RIVER_ROW);
  const positionHeld = Math.min(12, corpsSouth);
  const corpsDead = countSide("sweden", u => !u.alive && !u.pending && isCompany(u) && !isGen(u) && CORPS_NATIONS.includes(u.nation));
  // 同盟軍は戦死だけを数える。逃亡・退却した旗隊は、戦場を失うこと
  // 自体がスウェーデン側の不利益であり、得点で二重に数えない。
  const auxDead = countSide("sweden", u => !u.alive && !u.pending && !u.fled && !u.withdrew && isCompany(u) && !isGen(u) && !CORPS_NATIONS.includes(u.nation));
  // スウェーデン側の将軍の壊滅は瑞軍団の将軍だけを数える。同盟軍の
  // 指揮官（ポトツキ／サピエハ）の喪失は、両翼の崩壊そのものに含まれる。
  const sweGenDead = countSide("sweden", u => !u.alive && !u.pending && isGen(u) && CORPS_NATIONS.includes(u.nation));
  const orderlyBonus = foeEscaped >= 8 ? 5 : 0; // 秩序ある撤退
  const baggageHeld = state.units.some(u => onMap(u) && u.side === "allied" && isCompany(u) && isCampHex(u.col, u.row)) ? 4 : 0;
  const kaliszHeld = state.units.some(u => onMap(u) && u.side === "allied" && isCompany(u) &&
    SCENARIO.map[u.row][u.col] === "V") ? 4 : 0;
  const sweVP = foeCompDead + foeGenDead * 3 + captured + positionHeld;
  const foeVP = corpsDead * 2 + auxDead + sweGenDead * 4 + foeEscaped + orderlyBonus + baggageHeld + kaliszHeld;
  return { sweVP, foeVP, foeCompDead, foeGenDead, foeEscaped, captured, positionHeld, corpsDead, auxDead, sweGenDead, orderlyBonus, baggageHeld, kaliszHeld };
}

function judgeByPoints(prefix) {
  const vp = victoryPoints();
  const diff = vp.sweVP - vp.foeVP;
  const detail = `（VP スウェーデン ${vp.sweVP} ― 連合軍 ${vp.foeVP}。連合軍中隊壊滅 ${vp.foeCompDead}、捕虜 ${vp.captured}、脱出 ${vp.foeEscaped}、瑞軍団中隊壊滅・降伏 ${vp.corpsDead}、同盟軍壊滅・離脱 ${vp.auxDead}）`;
  if (diff >= 30) endGame("sweden", "スウェーデン軍の決定的勝利", `${prefix}連合軍はプロスナ川の陣地に砕け、北へ敗走した。史実を覆す完勝である。${detail}`);
  else if (diff >= 16) endGame("sweden", "スウェーデン軍の勝利", `${prefix}マルデフェルトは陣地を守り切り、連合軍を退けた。カリシュの敗北は回避された。${detail}`);
  else if (diff >= 5) endGame("sweden", "スウェーデン軍の辛勝", `${prefix}陣地は持ちこたえたが、軍団の損害も小さくない。${detail}`);
  else if (diff > -5) endGame("draw", "引き分け", `${prefix}両軍とも決定的な優位を得られず、夕闇の中で戦いは終わった。${detail}`);
  else if (diff > -16) endGame("allied", "連合軍の辛勝", `${prefix}スウェーデン軍団は持ちこたえたものの、戦場の優位は連合軍に傾いた。${detail}`);
  else if (diff > -30) endGame("allied", "連合軍の勝利", `${prefix}スウェーデン軍団は手痛い打撃を受けた。マルデフェルトはポズナン方面への退路を模索するほかない。${detail}`);
  else endGame("allied", "連合軍の決定的勝利", `${prefix}スウェーデン軍団は壊滅した。史実に迫る連合軍の完勝である。${detail}`);
}

window.GAME_HOOKS = {
  initState() {
    state.reserveReleased = false;
    state.lootNoted = false;
    state.campNoted = false;
    state.escapeCutNoted = false;
    state.auxNerveDone = false;
    state.polWithdrawn = false;
    state.litWithdrawn = false;
    state.capitulationDone = false;
    for (const u of state.units) {
      u.lootTurns = 0;
      if (isAllyAux(u)) u.auxStr = u.str;
      if (u.exPow) u.powStr = u.str;
      if (u.side === "allied" && u.nation === "sax" && isCompany(u)) u.saxStr = u.str;
    }
  },
  // 防御修正: 連合軍総崩れ時の混乱（-1）、川の中の無防備さ（-1）、
  // 川を渡って孤立したスウェーデン騎兵（-1）、方陣の最後の抵抗（+1）
  defenseAdjust(unit, s, forMelee) {
    if (unit.side === "allied" && state.collapse) s -= 1;
    if (SCENARIO.map[unit.row] && SCENARIO.map[unit.row][unit.col] === "f") s -= 1;
    if (unit.side === "sweden" && unit.type === "cav" && unit.row < RIVER_ROW) {
      const supported = state.units.some(v => onMap(v) && v.side === "sweden" && isInfantry(v) &&
        distance(unit.col, unit.row, v.col, v.row) <= 4);
      if (!supported) s -= 1;
    }
    if (forMelee && unit.side === "sweden" && isInfantry(unit) && unit.form === "square") s += 1;
    return s;
  },
  // 射撃修正: 夕闇（ターン11以降）は両軍とも歩兵の射撃-1
  fireAdjust(attacker, s) {
    if (state.turn >= SCENARIO.darkTurn && isInfantry(attacker)) s -= 1;
    return s;
  },
  // 指揮範囲: 騎兵ユニットとして表現した将軍にも将軍の指揮範囲を持たせる
  cmdRadius(u) {
    if (u.general) return cmdRange.gen;
    return null;
  },
  introLogs() {
    log("ゲーム開始。1706年10月29日の午後、大ポーランドのカリシュ近郊。プロスナ川の南岸に、マルデフェルトのスウェーデン軍団が陣を敷いた。");
    log(flipped
      ? "1ヘックス＝1中隊（50m）。盤面はあなたの視点に合わせ180°回転表示で、画面の上が史実の南方（カリシュ／ポズナン方面）である。連合軍（あなた）は下に展開し、スウェーデン軍は上方の陣地に布陣する。方位は右上の表示を参照。"
      : "1ヘックス＝1中隊（50m）。地図は画面の上が史実の北方である。連合軍は北から現れ、スウェーデン軍はプロスナ川の南岸の陣地で迎え撃つ。両翼は湿地に守られている。");
    log("黄の楔がユニットの正面で、正面は楔の先にある2ヘックス。スウェーデン歩兵は大隊（大隊長＋中隊4）で戦い、ゴーポー（Gå på）で突撃できる。川の中の部隊は無防備になる。");
    log(`指揮範囲の設定は「${cmdRange.label}」（大隊長${cmdRange.bn}／将軍${cmdRange.gen}／総司令官${cmdRange.hq}ヘックス）。指揮官を選ぶと範囲が青く表示される。`);
    log(`AI難易度は「${AI_LEVEL_NAMES[aiLevel(state.player === "sweden" ? "allied" : "sweden")]}」（差は判断の質のみで、戦力・ダイスは変わらない）。`);
    log("アウグスト2世はアルトランシュテット条約を既に批准し、マルデフェルトへ「戦うな」と2度警告を送った。だが警告は届かなかったか、欺瞞と見て退けられた。戦う気の薄いザクセン軍と、開戦を主張したポトツキの同盟軍――両軍とも一枚岩ではない。");
    log("スウェーデン軍団の中核は4,360。うち正規の地方連隊はポメラニア歩兵連隊だけで、ゲルツ（バイエルン）・フランス・スイスの各大隊はフラウシュタットで捕虜となった元捕虜の部隊であり、損害を受ければ降伏しやすい。ポーランド両翼は数だけが頼りで、第一撃に弱い。");
    log("メンシコフは予備の竜騎兵を手元に残している。スウェーデン騎兵が川を渡って追撃に出れば、予備が解き放たれる。歩兵から切り離されて川の北に出た騎兵は包囲されやすい。ターン11からは夕闇で歩兵の射撃が乱れる。");
    log(state.player === "sweden"
      ? "あなたはスウェーデン軍を指揮する。川と湿地の陣地を守り、両翼の同盟軍が崩れても中央を支えよ。騎兵の追撃は歩兵の支援の届く範囲に留めること。マルデフェルトの戦死は即時敗北であり、騎兵を失った末の降伏もありうる。"
      : "あなたは連合軍を指揮する。圧倒的な数で川を渡り、ポーランド両翼を崩し、スウェーデン騎兵を歩兵から引き離して予備で包囲せよ。方陣を組んだ歩兵には砲撃が効く。退路は北端の街道だけである。");
  },
  statusInfo() {
    const v = victoryPoints();
    const lootActive = state.units.some(u => onMap(u) && u.side === "allied" && u.lootTurns > 0);
    return {
      weather: state.turn >= SCENARIO.darkTurn ? "🌆 夕闇（歩兵の射撃-1）" : "🍂 晴れ（10月の午後）",
      morale: state.collapse ? "連合軍：総崩れ" : (state.shock > 0 ? `連合軍の動揺：${state.shock}` : ""),
      escape: (escapeCutNow() ? "北の街道：スウェーデン軍が押さえている（脱出不可）" : `北端への脱出 今ターン ${state.crossings}/${ESCAPE_CAPACITY}`)
        + (lootActive ? "／輜重略奪 発生中" : "")
        + `／勝利点 瑞 ${v.sweVP} : 合 ${v.foeVP}`,
    };
  },
  // 脱出：北端の街道を北へ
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
    routBlocked() { return escapeCutNow(); },
    infoHint(u) {
      return (u.side === "allied" && isEscapeHex(u.col, u.row)
        ? `<br>北端の街道出口にいる。フェイズ終了時に枠があれば脱出する（今ターン ${state.crossings}/${ESCAPE_CAPACITY}）。スウェーデン中隊が出口を押さえている間は脱出できない。` : "");
    },
  },
  // 戦闘解決のたびに呼ばれる記録：同盟軍の戦意、捕虜出身部隊の降伏、
  // ザクセン軍の戦意、マルデフェルトの降伏、予備解放の判定
  noteBreachExtra() {
    // 同盟軍（ポーランド／リトアニア）の戦意: 損害を受けた旗隊は判定に外れると戦場を離れる
    for (const u of state.units) {
      if (!isAllyAux(u) || !onMap(u)) continue;
      if (u.auxStr == null) u.auxStr = u.str;
      if (u.str >= u.auxStr) continue;
      if (GameRNG.die() <= 2) fleeAlly(u);
      else u.auxStr = u.str;
    }
    // 捕虜出身部隊の降伏: 損害を受けた中隊は判定に外れると降伏する
    // （バイエルン≤3、その他≤2。史実でもバイエルン部隊が最初に降伏した）
    for (const u of state.units) {
      if (!u.exPow || !onMap(u)) continue;
      if (u.powStr == null) u.powStr = u.str;
      if (u.str >= u.powStr) continue;
      const limit = u.nation === "bav" ? 3 : 2;
      if (GameRNG.die() <= limit) {
        u.surrendered = true;
        u.alive = false;
        bumpOcc();
        log(`　${u.name}は降伏した。元捕虜の部隊の戦意はここまでだった。`);
      } else u.powStr = u.str;
    }
    // ザクセン軍の戦意の鈍さ: 初めて損害を受けた中隊は、判定（ダイス≤1）で戦場を離れる
    for (const u of state.units) {
      if (u.side !== "allied" || u.nation !== "sax" || !isCompany(u) || !onMap(u)) continue;
      if (u.saxStr == null) u.saxStr = u.str;
      if (u.str >= u.saxStr || u.saxChecked) continue;
      u.saxChecked = true;
      if (GameRNG.die() <= 1) {
        u.fled = true;
        u.alive = false;
        bumpOcc();
        addShock(1, "ザクセン戦隊が戦場を離れた");
        log(`　${u.name}は戦場を離れた。和約を抱えたアウグストの軍に、死兵として戦う理由は薄かった。`);
      }
    }
    // 輜重への初到達の知らせ
    if (!state.campNoted && state.units.some(u => onMap(u) && u.side === "allied" && u.type === "cav" && isCampHex(u.col, u.row))) {
      state.campNoted = true;
      log("　連合軍の騎兵がスウェーデン軍の輜重地帯に到達した。");
    }
    // 退路の遮断（知らせは初回のみ）
    if (!state.escapeCutNoted && escapeCutNow()) {
      state.escapeCutNoted = true;
      addShock(2, "北の街道の退路遮断");
      log("　スウェーデン軍が北の街道の出口を押さえた。連合軍の退路が絶たれた！");
    }
    // マルデフェルトの降伏: 損害を受けたマルデフェルトは、スウェーデン
    // 騎兵が盤上から消え、敵が迫ると、方陣の歩兵を連れて降伏する
    if (!state.capitulationDone && state.phase !== "over") {
      const mardefelt = state.units.find(u => u.hq && u.side === "sweden");
      if (mardefelt && !onMap(mardefelt)) {
        state.capitulationDone = true; // 戦死した場合は降伏は起きない
      } else if (mardefelt && onMap(mardefelt) && mardefelt.str < mardefelt.maxStr && state.turn >= 5) {
        const sweCavLeft = state.units.some(u => onMap(u) && u.side === "sweden" && u.nation === "swe" && u.type === "cav");
        const enemyNear = state.units.some(u => onMap(u) && u.side === "allied" && isCompany(u) &&
          distance(u.col, u.row, mardefelt.col, mardefelt.row) <= 3);
        if (!sweCavLeft && enemyNear) {
          state.capitulationDone = true;
          mardefelt.alive = false;
          bumpOcc();
          endGame("allied", "連合軍の勝利",
            "騎兵を失い、方陣の歩兵だけが残された。レネの進言を受けたマルデフェルトは降伏し、残存部隊は武器を置いた。捕虜の大半はアウグストの寛大な処遇を受け、やがてカール12世のもとへ解放された。史実どおりの結末である。");
          return;
        }
      }
    }
    // メンシコフ予備の解放判定
    checkReserveRelease();
  },
  onNewTurn() {
    checkReserveRelease();
    lootTick();
    // 同盟軍の動揺（ターン2）: 連合軍の第一撃の威力を見て、判定に
    // 外れた（ダイス2以下）旗隊は戦う前に戦場を離れる
    if (!state.auxNerveDone && state.turn >= 2) {
      state.auxNerveDone = true;
      for (const u of state.units) {
        if (!isAllyAux(u) || !onMap(u)) continue;
        if (GameRNG.die() <= 2) fleeAlly(u);
      }
    }
    // 同盟軍の退却: 国別に半数が失われると、残りは南（カリシュ方面）へ退く
    for (const [nation, key] of [["pol", "polWithdrawn"], ["lit", "litWithdrawn"]]) {
      if (state[key]) continue;
      const group = state.units.filter(u => u.side === "sweden" && u.nation === nation && isCompany(u));
      const gone = group.filter(u => u.fled || u.withdrew || !u.alive).length;
      if (group.length && gone * 2 >= group.length) {
        state[key] = true;
        log(nation === "pol"
          ? "　ポーランド軍は戦場から退却し始めた。残りの旗隊はカリシュ方面へ去っていく。敗残兵の一部は輜重に逃げ込んだ。"
          : "　リトアニア軍は戦場から退却し始めた。残りの旗隊はカリシュ方面へ去っていく。");
        for (const u of group) if (onMap(u)) u.withdrawing = true;
      }
    }
  },
  // 退路が塞がれたことを一度だけ知らせる
  crowdCheck() {
    if (escapeCutNow() && !state.escapeCutNoted) {
      state.escapeCutNoted = true;
      addShock(2, "北の街道の退路遮断");
      log("　スウェーデン軍が北の街道の出口を押さえた。連合軍の退路が絶たれた！");
    }
  },
  // 作品固有の騎兵行動
  aiCavSpecial(u) {
    // 退却中の同盟軍は南端（カリシュ方面）を目指し、端に達したら盤外へ去る
    if (isAllyAux(u) && u.withdrawing) {
      if (u.row >= SCENARIO.rows - 1) { withdrawAlly(u); return true; }
      moveToward(u, (c, r) => (SCENARIO.rows - 1 - r) * 100 + terrainAt(c, r).cost);
      if (u.row >= SCENARIO.rows - 1) withdrawAlly(u);
      return true;
    }
    if (u.side === "allied") {
      // 略奪中は動かない
      if (u.lootTurns > 0) { u.mpLeft = 0; return true; }
      // メンシコフ予備は解放まで待機する。ただし敵が迫れば迎え撃つ
      if (u.reserve && !state.reserveReleased) {
        const near = state.units.some(f => onMap(f) && f.side === "sweden" && isCompany(f) &&
          distance(u.col, u.row, f.col, f.row) <= 4);
        if (!near) { u.mpLeft = 0; return true; }
        return false; // 通常の騎兵AIで迎え撃つ
      }
      // 陣地より南へ出て、近くに敵中隊がいなければ輜重へ向かう
      if (u.row >= 24 && !isCampHex(u.col, u.row)) {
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
    }
    return false;
  },
  // スウェーデン中隊が盤上から消えたら点数判定
  onSweCompaniesGone() {
    judgeByPoints("戦場にスウェーデン軍の中隊は残っていない。");
  },
  // 配色：スウェーデン軍団は青、捕虜出身部隊は出身国ごとに淡く、
  // 同盟ポーランドは白、リトアニアは生成り＋青、ロシアは緑、
  // ザクセンは赤、サンドミエシュ・ポーランドは暗い赤茶
  unitColors(u) {
    if (u.nation === "swe") return { base: "#26548f", dark: "#16345c", key: "swe", bar0: "#2a63a8", bar1: "#1a3f6e" };
    if (u.nation === "bav") return { base: "#86a8cc", dark: "#4d6a8f", key: "bav", bar0: "#a3c0dd", bar1: "#5f7fa6" };
    if (u.nation === "fra") return { base: "#b9b3a4", dark: "#7d7663", key: "fra", bar0: "#d2ccbd", bar1: "#948b74" };
    if (u.nation === "swi") return { base: "#b0563a", dark: "#743522", key: "swi", bar0: "#c4714f", bar1: "#8a422a" };
    if (u.side === "sweden" && u.nation === "pol") return { base: "#ddd3b8", dark: "#8a7a52", key: "pol", bar0: "#e8e0c8", bar1: "#b09a68" };
    if (u.nation === "lit") return { base: "#7a86a8", dark: "#47536e", key: "lit", bar0: "#93a1bd", bar1: "#5a6a8c" };
    if (u.nation === "rus") return { base: "#2f5c3a", dark: "#1d3a24", key: "rus", bar0: "#3a7048", bar1: "#22452b" };
    if (u.nation === "sax") return { base: "#8f231a", dark: "#571209", key: "sax", bar0: "#a52a21", bar1: "#6e1a12" };
    return { base: "#9c4a38", dark: "#63302a", key: "pol", bar0: "#b25a44", bar1: "#7c3c2c" };
  },
  // 情報欄のイラスト
  unitArtSrc(u) {
    const target = u || state.selected;
    if (!target) return state.player === "allied" ? "images/russian-cavalry.webp" : "images/swedish-cavalry.webp";
    if (target.type === "art") return target.side === "sweden" ? "images/artillery-battery.webp" : "images/russian-artillery.webp";
    if (target.type === "mus" || target.type === "pike") return "images/swedish-infantry.webp";
    if (target.side === "sweden") return "images/swedish-cavalry.webp";
    return target.nation === "sax" ? "images/saxon-cavalry.webp" : "images/russian-cavalry.webp";
  },
  victoryPoints,
  judgeByPoints,
  // 固有の地形装飾：村落・湿地・川・橋・輜重地帯
  drawDecorExtra(ctx, ch, x, y, c, r) {
    if (ch === "V") { drawVillageDecor(ctx, x, y, c, r); return true; }
    if (ch === "m") { drawMarshDecor(ctx, x, y, c, r); return true; }
    if (ch === "f") { drawRiverDecor(ctx, x, y, c, r); return true; }
    if (ch === "B") { drawBridgeDecor(ctx, x, y); return true; }
    if (ch === "c") { drawCampDecor(ctx, x, y); return true; }
    return false;
  },
};
