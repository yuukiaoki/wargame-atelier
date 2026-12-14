// ノルウェー攻略戦 1716・作戦級 — 対局記録のリプレイ（作戦級用）
//
// 戦術級の共通リプレイ（shared/js/replay.js）は戦術級エンジンの行動関数に
// 結びついているため流用できない。ここでは同じ記録形式と考え方を作戦級
// エンジン用に実装する：
//   { kind, format, game, version, engine, seed, player, ai, ops, finalHash, finished }
// - ops は OpLog の操作列。各手は適用前に論理ストリームを記録位置へ戻す
//   ため、行動関数の外で消費された乱数（AI の判断等）があっても再現が
//   ずれない（戦術級と同じ仕組み）。
// - finalHash は記録時点の盤面ハッシュ。再生終了時に照合する。
// - バージョン（ゲーム／エンジン）が一致しない記録は再生しない。
"use strict";

const OpReplay = (() => {
  let active = false;
  let record = null;
  let pos = 0;
  let snapshots = [];
  let timer = null;
  let els = null;

  const HASH_EXCLUDE = ["units", "log", "selected", "reachable", "busy"];
  function stateHash() {
    const parts = [];
    for (const k of Object.keys(state).sort()) {
      if (HASH_EXCLUDE.includes(k)) continue;
      const v = state[k];
      if (v === null || typeof v === "string" || typeof v === "number" || typeof v === "boolean") parts.push(k + "=" + v);
    }
    parts.push("siege=" + [state.siege.progress, state.siege.food, state.siege.encircled ? 1 : 0].join(","));
    parts.push("hearts=" + Object.keys(state.hearts).sort().map(k => k + ":" + state.hearts[k]).join(","));
    parts.push("holder=" + Object.keys(state.holder).sort().map(k => k + ":" + state.holder[k]).join(","));
    for (const u of state.units) {
      parts.push([u.id, u.col, u.row, u.str, u.alive ? 1 : 0, u.escaped ? 1 : 0, u.embarked ? 1 : 0,
        u.dockedAt || "", u.carrying || "", u.mpLeft, u.acted ? 1 : 0, u.supply, u.raidCool || 0].join(","));
    }
    const s = parts.join("|");
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return ("0000000" + (h >>> 0).toString(16)).slice(-8);
  }
  function buildRecord() {
    const hd = OpLog.header();
    if (!hd) return null;
    return {
      kind: "wargame-atelier-replay", format: 1,
      game: hd.game, version: hd.version, engine: "op-1",
      seed: hd.seed, player: hd.player, ai: hd.ai,
      ops: OpLog.ops(),
      finalHash: stateHash(),
      finished: !!state.over,
    };
  }
  function setLogic(r) {
    if (typeof r !== "number") return;
    GameRNG.setStreamStates({ logic: r, fx: GameRNG.streamStates().fx });
  }
  function setStatus(msg, isErr) {
    if (els && els.status) { els.status.textContent = msg; els.status.style.color = isErr ? "#b03a2e" : ""; }
  }
  function refreshUi() {
    if (!els) return;
    els.pos.textContent = record ? `${pos}／${record.ops.length} 手` : "";
    if (typeof updateStatus === "function") updateStatus();
    if (typeof draw === "function") draw();
  }

  /* ---------- 保存（デスクトップは直接ダウンロード、iOS は保存ダイアログ） ---------- */
  function isIosLike() {
    try {
      const ua = navigator.userAgent || "";
      return /iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    } catch (e) { return false; }
  }
  let saveDlg = null, saveUrl = null, saveFile = null;
  function showSaveDialog(text, filename) {
    if (!saveDlg) {
      const wrap = document.createElement("div");
      wrap.style.cssText = "position:fixed;inset:0;background:rgba(43,36,24,0.6);display:flex;align-items:center;justify-content:center;z-index:30;padding:16px;";
      const card = document.createElement("div");
      card.className = "card";
      card.innerHTML = "<h2>対局記録の保存</h2><p>保存方法を選んでください。</p>";
      const bShare = document.createElement("button"); bShare.type = "button"; bShare.textContent = "共有して保存（ファイルに保存）";
      const aDl = document.createElement("a"); aDl.textContent = "ダウンロードリンクをタップ";
      aDl.style.cssText = "display:block;margin-top:10px;font-size:16px;";
      const bCopy = document.createElement("button"); bCopy.type = "button"; bCopy.textContent = "記録テキストをコピー";
      const ta = document.createElement("textarea");
      ta.style.cssText = "width:100%;height:90px;margin-top:10px;";
      ta.readOnly = true;
      const bClose = document.createElement("button"); bClose.type = "button"; bClose.textContent = "閉じる";
      card.appendChild(bShare); card.appendChild(aDl); card.appendChild(bCopy); card.appendChild(ta); card.appendChild(bClose);
      wrap.appendChild(card);
      document.body.appendChild(wrap);
      saveDlg = { wrap, bShare, aDl, ta };
      bShare.addEventListener("click", async () => {
        try {
          if (saveFile && navigator.canShare && navigator.canShare({ files: [saveFile] })) await navigator.share({ files: [saveFile] });
          else if (navigator.share) await navigator.share({ text: ta.value });
        } catch (e) { /* 共有がキャンセルされても落とさない */ }
      });
      bCopy.addEventListener("click", async () => {
        try { await navigator.clipboard.writeText(ta.value); bCopy.textContent = "コピーしました"; }
        catch (e) { ta.select(); document.execCommand && document.execCommand("copy"); }
      });
      bClose.addEventListener("click", closeSaveDialog);
      wrap.addEventListener("click", (ev) => { if (ev.target === wrap) closeSaveDialog(); });
    }
    saveDlg.ta.value = text;
    saveDlg.aDl.href = saveUrl || "";
    saveDlg.aDl.download = filename;
    saveDlg.wrap.style.display = "flex";
  }
  function closeSaveDialog() {
    if (saveDlg) saveDlg.wrap.style.display = "none";
    if (saveUrl) { setTimeout(() => { try { URL.revokeObjectURL(saveUrl); } catch (e) {} saveUrl = null; }, 1000); }
    saveFile = null;
  }
  function exportRecord() {
    const rec = buildRecord();
    if (!rec) { setStatus("記録がありません（対局を開始してください）。", true); return; }
    const text = JSON.stringify(rec);
    const filename = `${rec.game}-replay.json`;
    try {
      const blob = new Blob([text], { type: "application/json" });
      saveUrl = URL.createObjectURL(blob);
      try { saveFile = new File([blob], filename, { type: "application/json" }); } catch (e) { saveFile = null; }
      if (isIosLike()) { showSaveDialog(text, filename); return; }
      const a = document.createElement("a");
      a.href = saveUrl; a.download = filename;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { a.remove(); }, 1000);
      setTimeout(() => { try { URL.revokeObjectURL(saveUrl); } catch (e) {} saveUrl = null; }, 60000);
      setStatus("記録を保存しました。");
    } catch (e) {
      showSaveDialog(text, filename);
    }
  }

  /* ---------- 再生 ---------- */
  function takeSnapshot() {
    const st = structuredClone({ ...state, selected: null, reachable: new Map() });
    return { pos, state: st, rng: GameRNG.streamStates() };
  }
  function restoreSnapshot(snap) {
    for (const k of Object.keys(state)) delete state[k];
    Object.assign(state, structuredClone(snap.state));
    state.selected = null;
    state.reachable = new Map();
    GameRNG.setStreamStates(snap.rng);
    pos = snap.pos;
    snapshots = snapshots.filter(s => s.pos <= snap.pos);
    const el = document.getElementById("log");
    if (el) {
      el.innerHTML = "";
      for (const m of state.log || []) { const p = document.createElement("p"); p.textContent = m; el.appendChild(p); }
    }
    const eo = document.getElementById("end-overlay");
    if (eo && !state.over) eo.classList.add("hidden");
    refreshUi();
  }
  function applyOp(op) {
    if (op.t !== "phase" && op.t !== "end") setLogic(op.r);
    switch (op.t) {
      case "move": return doMove(unitById(op.u), op.path);
      case "attack": return doAttack(op.a, op.to[0], op.to[1]);
      case "dock": return doDock(unitById(op.u));
      case "undock": return doUndock(unitById(op.u));
      case "embark": return doEmbark(unitById(op.u), unitById(op.v));
      case "disembark": return doDisembark(unitById(op.v));
      case "forage": return doForage(unitById(op.u));
      case "exit": return doExit(unitById(op.u));
      case "declare": judgeAndEnd("スウェーデン軍は撤退を宣言した。残る部隊は順次国境へ退く。"); return state.over;
      case "phase": {
        if (pos === 0 && state.turn === op.turn && state.phase === op.side) return true;
        setLogic(op.r);
        advanceInternal();
        if (state.over) return true;
        return state.turn === op.turn && state.phase === op.side;
      }
      case "end": return state.over && state.winner === op.winner;
      default: return false;
    }
  }
  function applyNext() {
    if (!active || pos >= record.ops.length) return false;
    const op = record.ops[pos];
    const ok = applyOp(op);
    pos++;
    if (op.t === "phase" && ok) snapshots.push(takeSnapshot());
    if (!ok) {
      pause();
      setStatus(`再現がずれました（${pos}手目：${op.t}）。記録と現在の版の組み合わせでは再現できません。`, true);
      refreshUi();
      return false;
    }
    refreshUi();
    if (pos >= record.ops.length) finishPlayback();
    return true;
  }
  function finishPlayback() {
    pause();
    const h = stateHash();
    if (record.finalHash) {
      setStatus(h === record.finalHash
        ? `再生終了：ハッシュ一致（${h}）。記録どおりに再現できました。`
        : `再生終了：ハッシュ不一致（記録 ${record.finalHash}／再現 ${h}）。再現がずれている可能性があります。`, h !== record.finalHash);
    } else setStatus("再生終了。");
    refreshUi();
  }
  function play() {
    if (!active || timer || pos >= record.ops.length) return;
    timer = setInterval(() => { if (!applyNext()) pause(); }, 450);
  }
  function pause() { if (timer) { clearInterval(timer); timer = null; } }
  function seekPhaseBack() {
    if (!active) return;
    pause();
    let snap = snapshots[0];
    for (const s of snapshots) if (s.pos < pos) snap = s;
    if (snap) restoreSnapshot(snap);
    refreshUi();
  }
  function setup(rec) {
    if (!rec || rec.kind !== "wargame-atelier-replay") { setStatus("記録の形式が違います。", true); return false; }
    // 0.11 の記録は形式・ロジックとも互換（0.12 は表示のみの修正）のため受け付ける
    if (rec.game !== SCENARIO.id || (rec.version !== SCENARIO.version && rec.version !== "0.11") || rec.engine !== "op-1") {
      setStatus(`版が一致しない記録です（記録：${rec.game} ${rec.version}／現在：${SCENARIO.id} ${SCENARIO.version}）。`, true);
      return false;
    }
    record = rec;
    pos = 0;
    snapshots = [];
    active = true;
    OpLog.setEnabled(false);
    GameRNG.seedAll(rec.seed >>> 0);
    document.getElementById("start-overlay").style.display = "none";
    initGame();
    state.player = rec.player;
    state.aiLevel = { sweden: rec.ai, denmark: rec.ai };
    snapshots.push(takeSnapshot());
    if (els) { els.bar.style.display = ""; }
    setStatus("再生モード：記録を読み込みました。");
    refreshUi();
    return true;
  }
  function exit() {
    pause();
    location.reload();
  }
  function loadFile(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try { setup(JSON.parse(reader.result)); }
      catch (e) { setStatus("記録ファイルを読み取れませんでした。", true); }
    };
    reader.readAsText(file);
  }
  function mount() {
    const bar = document.getElementById("replay-bar");
    if (!bar) return;
    bar.innerHTML = "";
    const bSave = document.createElement("button"); bSave.type = "button"; bSave.textContent = "記録を保存";
    const bLoad = document.createElement("button"); bLoad.type = "button"; bLoad.textContent = "記録を開く";
    const file = document.createElement("input"); file.type = "file"; file.accept = ".json,application/json"; file.style.display = "none";
    const ctl = document.createElement("span"); ctl.style.display = "none";
    const bBack = document.createElement("button"); bBack.type = "button"; bBack.textContent = "⏮ フェイズ戻る";
    const bPlay = document.createElement("button"); bPlay.type = "button"; bPlay.textContent = "▶ 再生";
    const bPause = document.createElement("button"); bPause.type = "button"; bPause.textContent = "⏸ 停止";
    const bStep = document.createElement("button"); bStep.type = "button"; bStep.textContent = "1手進む";
    const bExit = document.createElement("button"); bExit.type = "button"; bExit.textContent = "再生を終了";
    const posEl = document.createElement("span");
    const status = document.createElement("div"); status.className = "replay-status";
    ctl.append(bBack, bPlay, bPause, bStep, bExit, posEl);
    bar.append(bSave, bLoad, file, ctl, status);
    els = { bar: ctl, status, pos: posEl };
    bSave.addEventListener("click", exportRecord);
    bLoad.addEventListener("click", () => file.click());
    file.addEventListener("change", () => { if (file.files && file.files[0]) loadFile(file.files[0]); });
    bPlay.addEventListener("click", play);
    bPause.addEventListener("click", pause);
    bStep.addEventListener("click", () => { pause(); applyNext(); });
    bBack.addEventListener("click", seekPhaseBack);
    bExit.addEventListener("click", exit);
  }
  return {
    get active() { return active; },
    mount, exportRecord, setup, stateHash, buildRecord,
    _applyNext: applyNext, _finish: finishPlayback,
  };
})();
try { window.OpReplay = OpReplay; } catch (e) { /* 公開に失敗してもゲームは止めない */ }
