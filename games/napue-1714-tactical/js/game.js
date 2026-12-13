// ナプエ 1714・戦術級 — 作品固有の関数群（GAME_HOOKS）
// エンジン本体は shared/js/engine.js。ここにはナプエ固有の仕組み
// （凍結した川の防御修正、砲弾の枯渇、北端への脱出と脱出路の遮断、
// 崩壊後の捕虜計算、非対称の得点判定）だけを置く。
// 設計の正本は docs/napue-1714-tactical-design.md。
"use strict";

const ESCAPE_HEXES = SCENARIO.escapeHexes; // 北端の街道周辺（ヤコブスタードへの退路）
const ESCAPE_CAPACITY = 4; // 1ターンに脱出できるスウェーデン軍ユニット数
const CAPTURE_LIMIT_ROW = 5; // 総崩れ時、この行以南（row>=5）に残るスウェーデン中隊を捕虜に数える
const RUS_LOSS_LIMIT = 24; // ロシア軍の損耗制約：中隊壊滅がこの数以上だと勝利が1段格下げ

function isEscapeHex(col, row) {
  return ESCAPE_HEXES.some(([c, r]) => c === col && r === row);
}
/* 脱出路が塞がっているか（ロシア軍中隊が脱出ヘックスの上にいる） */
function escapeCutNow() {
  return state.units.some(u => onMap(u) && u.side === "sweden" && isCompany(u) && isEscapeHex(u.col, u.row));
}

function tryEscape(unit) {
  if (unit.side !== FOE_SIDE) return false;
  if (unit.type === "art") return false; // 砲は運び出せず失われる（史実どおり全門喪失）
  if (!isEscapeHex(unit.col, unit.row)) return false;
  if (escapeCutNow()) return false;
  if (state.crossings >= ESCAPE_CAPACITY) return false;
  unit.escaped = true;
  unit.alive = false;
  bumpOcc();
  state.crossings++;
  log(`　スウェーデン軍の${unit.name} は北の街道へ脱出した（今ターン ${state.crossings}/${ESCAPE_CAPACITY}）。`);
  updateStatus();
  return true;
}

/* ===== 勝利点 ===== */
function victoryPoints() {
  const isGen = u => u.type === "gen" || u.general;
  const dead = (side, pred) => countSide(side, u => !u.alive && !u.pending && !u.escaped && pred(u));
  const foeInfDead = dead(FOE_SIDE, u => (u.type === "mus" || u.type === "cmd") && !isGen(u));
  const foeCavDead = dead(FOE_SIDE, u => u.type === "cav" && !isGen(u));
  const foeGenDead = dead(FOE_SIDE, u => isGen(u));
  const capturedArt = state.collapse ? countSide(FOE_SIDE, u => onMap(u) && u.type === "art") : 0;
  const exitCut = escapeCutNow() ? 10 : 0;
  const prisoners = state.collapse ? countSide(FOE_SIDE, u => onMap(u) && isCompany(u) && !isGen(u) && u.row >= CAPTURE_LIMIT_ROW) : 0;
  const rusVP = foeInfDead * 2 + foeCavDead + foeGenDead * 3 + capturedArt * 2 + exitCut + prisoners;

  const rusCompDead = dead("sweden", u => isCompany(u) && !isGen(u));
  const rusGenDead = dead("sweden", u => isGen(u));
  const sweEscapedInf = countSide(FOE_SIDE, u => u.escaped && (u.type === "mus" || u.type === "cmd"));
  const sweVP = rusCompDead + rusGenDead * 4 + sweEscapedInf;
  return { foeInfDead, foeCavDead, foeGenDead, capturedArt, exitCut, prisoners, rusVP, rusCompDead, rusGenDead, sweEscapedInf, sweVP };
}

function judgeByPoints(prefix) {
  const v = victoryPoints();
  const diff = v.rusVP - v.sweVP;
  let level = diff >= 20 ? 3 : diff >= 10 ? 2 : diff >= 4 ? 1 : diff <= -20 ? -3 : diff <= -10 ? -2 : diff <= -4 ? -1 : 0;
  // 総崩れした軍に勝利はない
  if (state.collapse) level = Math.max(level, 1);
  // 全滅した側に勝利はない
  const foeLeft = countSide(FOE_SIDE, u => onMap(u) && isCompany(u));
  const rusLeft = countSide("sweden", u => onMap(u) && isCompany(u));
  if (foeLeft === 0) level = Math.max(level, 2);
  if (rusLeft === 0) level = -3;
  // ロシア軍の損耗制約：選り抜きの遠征軍を損耗し尽くした勝利は1段階下がる
  let downgraded = false;
  if (level > 0 && v.rusCompDead >= RUS_LOSS_LIMIT) { level -= 1; downgraded = true; }
  const detail = `（VP ロシア ${v.rusVP} ― スウェーデン ${v.sweVP}。スウェーデン歩兵中隊壊滅 ${v.foeInfDead}、騎兵中隊壊滅 ${v.foeCavDead}、将軍壊滅 ${v.foeGenDead}、鹵獲砲 ${v.capturedArt}、捕虜 ${v.prisoners}、脱出路遮断 ${v.exitCut ? "あり" : "なし"}、脱出したスウェーデン歩兵中隊 ${v.sweEscapedInf}、ロシア中隊壊滅 ${v.rusCompDead}${downgraded ? "、ロシア軍の損耗により勝利は1段階格下げ" : ""}）`;
  // 終了演出への受け渡し（表示専用。判定には使わない）。band は本作の
  // 判定帯（ロシア視点の level）、level はプレイヤー視点に直したもの。
  const presFor = (winner) => ({ band: String(level), level: winner === "draw" ? 0 : (state.player === winner ? Math.abs(level) : -Math.abs(level)) });
  if (level === 3) endGame("sweden", "ロシア軍の決定的勝利", `${prefix}フィンランド軍は戦場で壊滅した。歩兵は包囲されて倒れ、砲はロシア軍の手に落ちた。スウェーデン領フィンランドの組織的抵抗は終わり、「大いなる憤怒」の占領が始まる。${detail}`, presFor("sweden"));
  else if (level === 2) endGame("sweden", "ロシア軍の勝利", `${prefix}フィンランド軍は大損害を受けて戦場を失った。残兵は北へ逃れたが、フィンランド防衛の背骨は折れた。${detail}`, presFor("sweden"));
  else if (level === 1) endGame("sweden", "ロシア軍の辛勝", `${prefix}ロシア軍は戦場を制したが、深雪とフィンランド歩兵の抵抗に大きな代償を払った。フィンランド軍は傷つきながらも戦列を保って退いた。${detail}`, presFor("sweden"));
  else if (level === 0) endGame("draw", "引き分け", `${prefix}両軍とも決め手を欠いた。ロシア軍はナプエの陣地を崩せず、フィンランド軍も損害を受けて川の線を保ち続けた。${detail}`, presFor("draw"));
  else if (level === -1) endGame(FOE_SIDE, "スウェーデン軍の辛勝（遅滞成功）", `${prefix}フィンランド軍は時間を稼ぎ、軍の中核を残して北へ退いた。ゴリツィンはナプエを越えられず、遠征は足踏みした。${detail}`, presFor(FOE_SIDE));
  else if (level === -2) endGame(FOE_SIDE, "スウェーデン軍の勝利（軍の温存に成功）", `${prefix}フィンランド軍は歩兵の多くを脱出させ、ロシア軍に手痛い損害を与えた。フィンランド防衛戦はなお続く。${detail}`, presFor(FOE_SIDE));
  else endGame(FOE_SIDE, "スウェーデン軍の決定的勝利", `${prefix}ゴリツィンの遠征軍は深雪の中で壊滅的な打撃を受けた。1714年のフィンランド戦役は振り出しに戻った。${detail}`, presFor(FOE_SIDE));
}

window.GAME_HOOKS = {
  initState() {
    state.ammoGone = false;
    state.escapeCutNoted = false;
  },
  victoryPoints,
  judgeByPoints,
  // 終了画面の戦報への特記（表示専用。終了時の実データから組み立てる）
  endReport() {
    const v = victoryPoints();
    const lines = [];
    if (v.capturedArt) lines.push(`鹵獲されたスウェーデン軍の砲兵隊： ${v.capturedArt}隊（総崩れの戦場に残された砲）`);
    if (v.prisoners) lines.push(`捕虜となったスウェーデン軍中隊： ${v.prisoners}個中隊`);
    if (v.exitCut) lines.push("北への脱出路はロシア軍に押さえられた");
    if (v.sweEscapedInf) lines.push(`北へ脱出したスウェーデン歩兵中隊： ${v.sweEscapedInf}個中隊`);
    return lines;
  },
  // 配色：ロシア軍は緑、スウェーデン軍は青（スロットの既定色とは逆のため国籍基準）
  unitColors(u) {
    if (u.nation === "rus") return { base: "#2f5c3a", dark: "#1d3a24", key: "rus", bar0: "#3a7048", bar1: "#22452b" };
    return { base: "#26548f", dark: "#16345c", key: "swe", bar0: "#2a63a8", bar1: "#1a3f6e" };
  },
  unitArtSrc(u) {
    // エンジンは開始時・選択解除時に null で呼ぶ（他作品と同じ作法で、
    // 未選択時は選択中ユニット→プレイヤー側の歩兵絵に落とす）
    const target = u || state.selected;
    if (!target) return state.player === FOE_SIDE ? "images/swedish-infantry.webp" : "images/russian-line.webp";
    if (target.nation === "rus") {
      if (target.type === "cav") return "images/russian-cavalry.webp";
      if (target.type === "art") return "images/russian-artillery.webp";
      return "images/russian-line.webp";
    }
    if (target.type === "cav") return "images/swedish-cavalry.webp";
    if (target.type === "art") return "images/artillery-battery.webp";
    return "images/swedish-infantry.webp";
  },
  // 凍結した川：氷上の部隊は遮蔽がなく防御 −1
  defenseAdjust(u, base) {
    return SCENARIO.map[u.row][u.col] === "f" ? base - 1 : base;
  },
  // 砲弾の枯渇：史実でフィンランド軍の砲は全64発を撃ち尽くした
  onNewTurn() {
    if (state.turn === 13 && !state.ammoGone) {
      state.ammoGone = true;
      for (const u of state.units) {
        if (u.side === FOE_SIDE && u.type === "art" && onMap(u)) u.str = 1;
      }
      log("　スウェーデン軍の砲兵は砲弾を撃ち尽くした（残弾なし）。");
    }
    // 総崩れ後のスウェーデン軍は北（脱出路）を向いて退く
    if (state.collapse) {
      for (const u of state.units) {
        if (onMap(u) && u.side === FOE_SIDE) u.face = 1;
      }
    }
  },
  // ロシア軍が陣地の背後（行6以北）へ達した
  onBreach() {
    addShock(2, "ロシア軍が陣地の背後へ");
  },
  // 脱出路が塞がれたことを一度だけ知らせる
  crowdCheck() {
    if (escapeCutNow() && !state.escapeCutNoted) {
      state.escapeCutNoted = true;
      addShock(2, "北への脱出路遮断");
      log("　ロシア軍が北の街道を押さえた。スウェーデン軍の脱出路が絶たれた！");
    }
  },
  // ロシア軍中隊が盤上から消えたら点数判定
  onSweCompaniesGone() {
    judgeByPoints("戦場にロシア軍の中隊は残っていない。");
  },
  // 脱出：北端の街道周辺からヤコブスタード方面へ（スウェーデン軍）。
  // 総崩れ時の敗走先も同じ脱出ヘックスとする。
  escape: {
    side: "finland",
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
      return (u.side === FOE_SIDE && isEscapeHex(u.col, u.row)
        ? `<br>北への脱出口にいる。フェイズ終了時に枠があれば脱出する（今ターン ${state.crossings}/${ESCAPE_CAPACITY}）。ロシア軍中隊が脱出ヘックスを押さえている間は脱出できない。砲兵は脱出できない（置き去りになる）。` : "");
    },
  },
  statusInfo() {
    const v = victoryPoints();
    return {
      morale: state.collapse ? "スウェーデン軍：総崩れ" : (state.shock > 0 ? `スウェーデン軍の動揺：${state.shock}` : ""),
      escape: (escapeCutNow() ? "北への脱出路：ロシア軍が押さえている（脱出不可）" : `北への脱出 今ターン ${state.crossings}/${ESCAPE_CAPACITY}`)
        + `／勝利点 露 ${v.rusVP} : 瑞 ${v.sweVP}` + (state.ammoGone ? "／スウェーデン軍の砲弾は尽きた" : ""),
    };
  },
};
