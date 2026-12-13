// 共通：対局記録のリプレイ（保存・読み込み・再生プレイヤー）
//
// 対局は「シード＋操作列」で完全に決まる（shared/js/rng.js の GameRNG／
// OpLog）ため、記録は小さな JSON で表せる：
//   { kind, format, game, version, engine, seed, player, ai, cmdRange,
//     ops, finalHash, finished }
// - game / version … 記録したゲームとそのバージョン
// - engine … 共通エンジンのバージョン（ENGINE_VERSION）
// - finalHash … 記録時点の盤面ハッシュ（stateHash）。再生し終えた時点の
//   ハッシュと照合し、再現できたかを検証する。finished は記録時点で
//   対局が終了していたかどうか。
// バージョン（ゲーム／エンジン）が一致しない記録は再生しない（黙って
// ずれた再現を見せないため）。読み込み順は engine.js の直前。
// 詳細は docs/replay.md。
"use strict";

const Replay = (() => {
  let active = false;
  let record = null;
  let pos = 0;               // 適用済みの手数
  let phaseStarted = false;  // 現在フェイズの startPhase が実行済みか
  let snapshots = [];        // ターン境界（フェイズ開始直後）のスナップショット
  let timer = null;
  let els = null;            // UI 要素
  let pendingPhaseR = null;  // 次フェイズの記録位置（エンジンが startPhase 直前に消費する）
  let phaseCtx = null;       // 現在フェイズの行動順（総崩れ時の脱出の追随用）

  // ---------- 総崩れフェイズの脱出の追随 ----------
  // 総崩れ時の AI フェイズでは、aiRout が各ユニットの行動前に脱出を
  // 試みる（盤上のユニット順）。脱出自体は操作として記録されないため、
  // 再生側でも同じ順序で追随しないと、脱出の成否と街道の容量（今ターン
  // の脱出数上限）の配分がずれる。行動の手が来た時点で、そのユニット
  // より前に行動するはずの全ユニットについて行動前脱出を実行する。
  function isRoutPhase() {
    return state.phase === FOE_SIDE && state.phase !== state.player && state.collapse &&
      HOOKS.escape && HOOKS.escape.side === FOE_SIDE &&
      !(HOOKS.escape.routBlocked && HOOKS.escape.routBlocked());
  }
  function capturePhaseCtx() {
    phaseCtx = {
      rout: isRoutPhase(),
      actors: state.units.filter(u => onMap(u) && u.side === state.phase).map(u => u.id),
      activated: [],
    };
  }
  function preEscapeOne(id) {
    if (phaseCtx.activated.includes(id)) return;
    phaseCtx.activated.push(id);
    const u = unitById(id);
    if (u && onMap(u)) tryEscape(u);
  }
  function preEscapeUpTo(unitId) {
    if (!phaseCtx || !phaseCtx.rout) return;
    const idx = phaseCtx.actors.indexOf(unitId);
    if (idx < 0) return;
    for (let i = 0; i <= idx; i++) preEscapeOne(phaseCtx.actors[i]);
  }
  function flushEscapes() {
    if (!phaseCtx || !phaseCtx.rout) return;
    for (const id of phaseCtx.actors) preEscapeOne(id);
  }

  // 論理ストリームだけを指定位置へ戻す（演出ストリームは再現に無関係）。
  // 行動関数の外（AI の判断層など）で消費された乱数は操作列に残らない
  // ため、各手の適用前に記録位置へ戻して消費のずれを吸収する。
  function setLogic(r) {
    if (typeof r !== "number") return;
    GameRNG.setStreamStates({ logic: r, fx: GameRNG.streamStates().fx });
  }

  // ---------- 盤面ハッシュ ----------
  // 再現の一致検証用。ユニットの要約列と state のスカラー項目から作る
  // FNV-1a ハッシュ（16進8桁）。表示や乱数には使わない。
  // busy や突撃の宣言中フラグのような UI の一時状態は、対局の内容では
  // ないので含めない（再生中は入力ロックのため busy が常時 true になる）。
  const HASH_EXCLUDE = ["units", "log", "selected", "reachable", "busy", "gapaArmed", "chargeArmed"];
  function stateHash() {
    const parts = [];
    for (const k of Object.keys(state).sort()) {
      if (HASH_EXCLUDE.includes(k)) continue;
      const v = state[k];
      if (v === null || typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
        parts.push(k + "=" + v);
      }
    }
    for (const u of state.units) {
      parts.push([u.id, u.col, u.row, u.face, u.str, u.alive ? 1 : 0, u.escaped ? 1 : 0,
        u.form, u.disorderTurns || 0, u.mpLeft, u.moved ? 1 : 0, u.attacked ? 1 : 0,
        u.chargeDist || 0].join(","));
    }
    const s = parts.join("|");
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return ("0000000" + (h >>> 0).toString(16)).slice(-8);
  }

  // ---------- 記録の組み立て・保存 ----------
  function buildRecord() {
    const hd = OpLog.header();
    if (!hd) return null;
    return {
      kind: "wargame-atelier-replay", format: 1,
      game: hd.game, version: hd.version, engine: ENGINE_VERSION,
      seed: hd.seed, player: hd.player, ai: hd.ai, cmdRange: hd.cmdRange,
      ops: OpLog.ops(),
      finalHash: stateHash(),
      finished: state.phase === "over",
    };
  }
  // 保存の経路は環境で分ける。通常環境（デスクトップ等）では従来どおり
  // Blob＋a[download] の直接ダウンロード。iOS / iPadOS では、合成
  // クリックによるダウンロードが「保存画面が出たあとエラー」で失敗
  // することがあるため、共有（ファイルに保存）・実リンクのタップ・
  // テキストのコピーを選べる保存ダイアログを出す。
  let saveDlg = null;    // 保存ダイアログの要素一式（初回に構築）
  let saveUrl = null;    // ダイアログ表示中の Blob URL（閉じたら破棄）
  let saveFile = null;   // 共有用の File（ダイアログ表示中のみ）
  function isIosLike() {
    try {
      const ua = navigator.userAgent || "";
      if (/iPad|iPhone|iPod/.test(ua)) return true;
      // iPadOS は Mac と名乗るため、タッチ点数で見分ける
      return navigator.platform === "MacIntel" && (navigator.maxTouchPoints || 0) > 1;
    } catch (e) { return false; }
  }
  function canShareFile(file) {
    try { return !!(file && navigator.canShare && navigator.canShare({ files: [file] })); }
    catch (e) { return false; }
  }
  function downloadViaAnchor(url, filename) {
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    // クリック直後の要素除去・URL 破棄は、一部のモバイルブラウザで
    // 保存処理を取りこぼす原因になるため、どちらも遅らせる。
    setTimeout(() => { try { a.remove(); } catch (e) {} }, 1000);
    setTimeout(() => { try { URL.revokeObjectURL(url); } catch (e) {} }, 60000);
  }
  function exportRecord() {
    const rec = buildRecord();
    if (!rec) { setStatus("まだ対局が始まっていません。", true); return; }
    const json = JSON.stringify(rec);
    const filename = `${rec.game}-replay.json`;
    let blob = null, url = null, file = null;
    try {
      blob = new Blob([json], { type: "application/json" });
      url = URL.createObjectURL(blob);
      try { file = new File([blob], filename, { type: "application/json" }); } catch (e) { file = null; }
    } catch (e) { /* Blob が作れない環境ではダイアログのコピーに落とす */ }
    if (isIosLike()) {
      showSaveDialog({ json, filename, url, file });
      setStatus(`記録を用意しました（${rec.ops.length}手、ハッシュ ${rec.finalHash}）。ダイアログから保存してください。`);
      return;
    }
    if (!url) { setStatus("記録の保存に失敗しました。", true); return; }
    try {
      downloadViaAnchor(url, filename);
      setStatus(`記録を保存しました（${rec.ops.length}手、ハッシュ ${rec.finalHash}）。`);
    } catch (e) {
      showSaveDialog({ json, filename, url, file });
      setStatus("直接保存できなかったため、ダイアログから保存してください。", true);
    }
  }

  // ---------- 保存ダイアログ（iOS 等のフォールバック） ----------
  function buildSaveDialog() {
    if (saveDlg) return saveDlg;
    const style = document.createElement("style");
    style.textContent = [
      "#rp-save-dialog{position:fixed;inset:0;z-index:200;background:rgba(0,0,0,.55);",
      "display:flex;align-items:center;justify-content:center}",
      "#rp-save-dialog[hidden]{display:none}",
      ".rp-save-card{background:rgba(26,21,14,.97);color:#eadfc2;border:1px solid #8a6d3b;",
      "border-radius:10px;padding:14px;width:min(92vw,520px);max-height:88vh;overflow:auto;",
      "box-shadow:0 4px 24px rgba(0,0,0,.5);font-size:13px}",
      ".rp-save-title{font-weight:bold;font-size:15px;margin-bottom:6px}",
      ".rp-save-desc{margin:0 0 10px;line-height:1.5}",
      ".rp-save-btns{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px}",
      ".rp-save-btns button,.rp-save-btns a{font-size:13px;padding:7px 10px;cursor:pointer;",
      "background:#3a2f1c;color:#eadfc2;border:1px solid #8a6d3b;border-radius:6px;",
      "text-decoration:none;display:inline-block}",
      "#rp-save-text{width:100%;box-sizing:border-box;font-size:11px;font-family:monospace;",
      "background:#12100b;color:#cfc4a5;border:1px solid #5c4a28;border-radius:6px;padding:6px}",
      "#rp-save-note{margin-top:6px;min-height:1em}",
    ].join("");
    document.head.appendChild(style);
    const wrap = document.createElement("div");
    wrap.id = "rp-save-dialog";
    wrap.hidden = true;
    wrap.innerHTML =
      '<div class="rp-save-card">' +
      '<div class="rp-save-title">記録の保存</div>' +
      '<p class="rp-save-desc">対局記録（JSONファイル）を保存します。「共有して保存」から「ファイルに保存」を選ぶのが確実です。ダウンロード、またはテキストをコピーしても保存できます（コピーの場合は、貼り付けた内容を .json ファイルとして保存してください）。</p>' +
      '<div class="rp-save-btns">' +
      '<button id="rp-save-share" type="button">共有して保存</button>' +
      '<a id="rp-save-download" href="#" download>ダウンロード</a>' +
      '<button id="rp-save-copy" type="button">テキストをコピー</button>' +
      '<button id="rp-save-close" type="button">閉じる</button>' +
      '</div>' +
      '<textarea id="rp-save-text" readonly rows="6" aria-label="記録のテキスト"></textarea>' +
      '<div id="rp-save-note"></div>' +
      '</div>';
    document.body.appendChild(wrap);
    const dlg = {
      wrap,
      share: document.getElementById("rp-save-share"),
      download: document.getElementById("rp-save-download"),
      copy: document.getElementById("rp-save-copy"),
      close: document.getElementById("rp-save-close"),
      text: document.getElementById("rp-save-text"),
      note: document.getElementById("rp-save-note"),
    };
    dlg.close.addEventListener("click", hideSaveDialog);
    wrap.addEventListener("click", (ev) => { if (ev.target === wrap) hideSaveDialog(); });
    dlg.share.addEventListener("click", async () => {
      if (!saveFile) return;
      try {
        await navigator.share({ files: [saveFile], title: saveFile.name });
        dlg.note.textContent = "共有しました。";
      } catch (e) {
        // ユーザーのキャンセル（AbortError）は失敗として扱わない
        dlg.note.textContent = (e && e.name === "AbortError") ? "" :
          "共有できませんでした。ダウンロードかコピーを使ってください。";
      }
    });
    dlg.copy.addEventListener("click", async () => {
      try {
        if (!navigator.clipboard || !navigator.clipboard.writeText) throw new Error("no clipboard");
        await navigator.clipboard.writeText(dlg.text.value);
        dlg.note.textContent = "コピーしました。";
      } catch (e) {
        dlg.text.focus();
        dlg.text.select();
        let ok = false;
        try { ok = document.execCommand("copy"); } catch (e2) { /* 選択だけでも残す */ }
        dlg.note.textContent = ok ? "コピーしました。" :
          "自動コピーできませんでした。テキストが選択されているので、そのままコピーしてください。";
      }
    });
    saveDlg = dlg;
    return dlg;
  }
  function showSaveDialog(ctx) {
    const dlg = buildSaveDialog();
    if (saveUrl && saveUrl !== ctx.url) { try { URL.revokeObjectURL(saveUrl); } catch (e) {} }
    saveUrl = ctx.url || null;
    saveFile = ctx.file || null;
    dlg.text.value = ctx.json;
    dlg.note.textContent = "";
    if (ctx.url) {
      dlg.download.href = ctx.url;
      dlg.download.setAttribute("download", ctx.filename);
      dlg.download.style.display = "";
    } else {
      dlg.download.style.display = "none";
    }
    dlg.share.style.display = canShareFile(saveFile) ? "" : "none";
    dlg.wrap.hidden = false;
  }
  function hideSaveDialog() {
    if (!saveDlg) return;
    saveDlg.wrap.hidden = true;
    if (saveUrl) { try { URL.revokeObjectURL(saveUrl); } catch (e) {} saveUrl = null; }
    saveFile = null;
  }

  // ---------- 読み込みと検証 ----------
  function loadRecord(rec) {
    const fail = (msg) => { setStatus(msg, true); return { ok: false, message: msg }; };
    if (!rec || typeof rec !== "object") return fail("記録の形式が正しくありません。再生しません。");
    if (!Array.isArray(rec.ops)) return fail("記録に操作列がありません。再生しません。");
    if (rec.game !== SCENARIO.id) return fail(`この記録は「${rec.game}」用です（このページは「${SCENARIO.id}」）。再生しません。`);
    if ((rec.version || null) !== (SCENARIO.version || null)) {
      return fail(`ゲームのバージョンが一致しません（記録 ${rec.version} ／ 現在 ${SCENARIO.version}）。再生しません。`);
    }
    if ((rec.engine || null) !== ENGINE_VERSION) {
      return fail(`エンジンのバージョンが一致しません（記録 ${rec.engine} ／ 現在 ${ENGINE_VERSION}）。再生しません。`);
    }
    if (typeof rec.seed !== "number") return fail("記録にシードがありません。再生しません。");
    setup(rec);
    return { ok: true };
  }
  function setup(rec) {
    pause();
    record = rec;
    pos = 0;
    phaseStarted = false;
    pendingPhaseR = null;
    phaseCtx = null;
    snapshots = [];
    GameRNG.seedAll(rec.seed);
    state.player = rec.player || "sweden";
    if (rec.ai) {
      if (rec.ai.sweden) AI_LEVEL.sweden = rec.ai.sweden;
      if (rec.ai[FOE_SIDE]) AI_LEVEL[FOE_SIDE] = rec.ai[FOE_SIDE];
    }
    const cr = Object.values(CMD_RANGES).find(r => r.label === rec.cmdRange);
    if (cr) cmdRange = cr;
    active = true;
    OpLog.setEnabled(false); // 再現した操作を記録し直さない
    const so = document.getElementById("start-overlay");
    if (so) so.style.display = "none";
    const eo = document.getElementById("end-overlay");
    if (eo) eo.classList.add("hidden");
    initGame();
    state.busy = true; // 再生中は通常の入力を受け付けない
    snapshots = [takeSnapshot()];
    buildTurnOptions();
    showControls(true);
    setStatus(`リプレイを読み込みました（全${rec.ops.length}手）。`);
    refreshUi();
    if (rec.ops.length === 0) finish();
  }
  function exit() {
    if (!active) return;
    pause();
    active = false;
    record = null;
    snapshots = [];
    pos = 0;
    phaseStarted = false;
    pendingPhaseR = null;
    phaseCtx = null;
    OpLog.setEnabled(true);
    showControls(false);
    setStatus("");
    const eo = document.getElementById("end-overlay");
    if (eo) eo.classList.add("hidden");
    initGame();
    showUnitInfo(null);
    kickoff();
  }

  // ---------- スナップショット（ターン境界へのシーク用） ----------
  function takeSnapshot() {
    let st = null;
    try { st = structuredClone(state); } catch (e) { /* 取れない環境では先頭から再生し直す */ }
    return {
      pos, state: st, rng: GameRNG.streamStates(), phaseStarted,
      phaseCtx: phaseCtx ? { rout: phaseCtx.rout, actors: phaseCtx.actors.slice(), activated: phaseCtx.activated.slice() } : null,
    };
  }
  function restoreSnapshot(snap) {
    if (!snap || !snap.state) { // フォールバック：組み立て直して先頭から
      const rec = record;
      setup(rec);
      return;
    }
    for (const k of Object.keys(state)) delete state[k];
    Object.assign(state, structuredClone(snap.state));
    state.selected = null;
    state.reachable = new Map();
    state.busy = true;
    GameRNG.setStreamStates(snap.rng);
    pos = snap.pos;
    phaseStarted = snap.phaseStarted;
    phaseCtx = snap.phaseCtx
      ? { rout: snap.phaseCtx.rout, actors: snap.phaseCtx.actors.slice(), activated: snap.phaseCtx.activated.slice() }
      : null;
    snapshots = snapshots.filter(s => s.pos <= snap.pos);
    bumpOcc();
    try { renderPos.clear(); } catch (e) { /* 描画補助の初期化に失敗しても続行 */ }
    try { combatFx.length = 0; } catch (e) { /* 同上 */ }
    rebuildLog();
    const eo = document.getElementById("end-overlay");
    if (eo && state.phase !== "over") eo.classList.add("hidden");
    updateStatus();
    draw();
  }
  function rebuildLog() {
    const el = document.getElementById("log");
    if (!el) return;
    el.innerHTML = "";
    for (const m of state.log || []) {
      const p = document.createElement("p");
      p.textContent = m;
      el.appendChild(p);
    }
    el.scrollTop = el.scrollHeight;
  }

  // ---------- 操作の適用 ----------
  function unitById(id) { return state.units.find(u => u.id === id) || null; }
  function applyOp(op) {
    // phase / end 以外の手は、適用前に論理ストリームを記録位置へ戻す
    if (op.t !== "phase" && op.t !== "end") {
      setLogic(op.r);
      // 総崩れフェイズでは、この手の主体より前に行動するユニットの
      // 行動前脱出を先に追随する（aiRout の順序の再現）
      preEscapeUpTo(op.u || op.a);
    }
    switch (op.t) {
      case "move": return replayMoveUnit(unitById(op.u), op.to);
      case "rotate": rotateUnit(unitById(op.u), op.dir); return true;
      case "form": setForm(unitById(op.u), op.form); return true;
      case "melee": resolveCombat(unitById(op.a), unitById(op.d)); return true;
      case "fire": resolveFire(unitById(op.a), unitById(op.d)); return true;
      case "bombard": resolveBombard(unitById(op.a), unitById(op.d)); return true;
      case "gapa": resolveGapa(unitById(op.a), unitById(op.d)); return true;
      case "charge": resolveCharge(unitById(op.a), unitById(op.d)); return true;
      case "sync": {
        // AI 活性化の結果同期。フックによる直接の書き換え（向き固定・
        // 離脱など）を、記録されたタプルでそのまま上書きする。
        const u = unitById(op.u);
        if (u && Array.isArray(op.s)) {
          const s = op.s;
          u.col = s[0]; u.row = s[1]; u.face = s[2]; u.str = s[3];
          u.alive = !!s[4]; u.escaped = !!s[5]; u.form = s[6];
          u.disorderTurns = s[7]; u.mpLeft = s[8]; u.moved = !!s[9];
          u.attacked = !!s[10]; u.chargeDist = s[11];
          u.withdrew = !!s[12]; u.fled = !!s[13];
          bumpOcc();
        }
        return true;
      }
      case "phase": {
        if (!phaseStarted && op.turn === state.turn && op.side === state.phase) {
          setLogic(op.r);
          startPhase(); // 対局冒頭のフェイズ（kickoff 経由で始まる分）
        } else {
          flushEscapes(); // 終わるフェイズの残りの行動前脱出を済ませる
          // 遷移（advancePhase）の途中にある乱数消費は記録位置より前の
          // 出来事なので、ストリームは startPhase の直前にエンジン側で
          // 戻す（replaySyncStreamBeforePhase）。ここでは位置を預ける。
          pendingPhaseR = typeof op.r === "number" ? op.r : null;
          replayAdvancePhase();
          if (pendingPhaseR != null) { // 遷移で対局が終わった場合などの後始末
            setLogic(op.r);
            pendingPhaseR = null;
          }
        }
        phaseStarted = true;
        if (state.phase === "over") return false;
        if (state.turn !== op.turn || state.phase !== op.side) return false;
        capturePhaseCtx();
        return true;
      }
      case "end": {
        // 終了がターン末の判定で決まる場合は、保留している遷移を進めると
        // endGame が自然に呼ばれる。それ以外は適用済みの操作の中で既に
        // 終了しているはず。
        if (state.phase !== "over") { flushEscapes(); replayAdvancePhase(); phaseStarted = true; }
        setLogic(op.r);
        phaseCtx = null;
        return state.phase === "over" && state.winner === op.winner;
      }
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
    if (pos >= record.ops.length) finish();
    return true;
  }
  function finish() {
    pause();
    const h = stateHash();
    if (record && record.finalHash) {
      if (h === record.finalHash) {
        setStatus(`再生終了：ハッシュ一致（${h}）。記録どおりに再現できました。`);
      } else {
        setStatus(`再生終了：ハッシュ不一致（記録 ${record.finalHash} ／ 再現 ${h}）。再現がずれている可能性があります。`, true);
      }
    } else {
      setStatus("再生終了。");
    }
    refreshUi();
  }

  // ---------- シーク・再生制御 ----------
  function seek(target) {
    if (!active) return;
    pause();
    target = Math.max(0, Math.min(record.ops.length, target));
    if (target < pos) {
      let snap = snapshots[0];
      for (const s of snapshots) if (s.pos <= target) snap = s;
      restoreSnapshot(snap);
    }
    // 巻き戻し・早送りの追随実行は音を止めて行う（演出の乱数消費は
    // 論理に影響しないため、音の有無で再現は変わらない）。
    let sndWasOn = false;
    try { sndWasOn = typeof Snd !== "undefined" && Snd && Snd.isOn(); if (sndWasOn) Snd.setOn(false); } catch (e) { /* 音響の失敗は無視 */ }
    while (pos < target) { if (!applyNext()) break; }
    try { if (sndWasOn) Snd.setOn(true); } catch (e) { /* 同上 */ }
    refreshUi();
  }
  function phaseBoundaries() {
    const bs = [0];
    record.ops.forEach((op, i) => { if (op.t === "phase") bs.push(i + 1); });
    return bs;
  }
  function seekPhase(dir) {
    const bs = phaseBoundaries();
    if (dir < 0) {
      let target = 0;
      for (const b of bs) if (b < pos) target = b;
      seek(target);
    } else {
      let target = record.ops.length;
      for (const b of bs) if (b > pos) { target = b; break; }
      seek(target);
    }
  }
  function play() {
    if (!active || timer || pos >= record.ops.length) return;
    const speed = els ? parseFloat(els.speed.value) || 1 : 1;
    timer = setInterval(() => { if (!applyNext()) pause(); }, Math.round(700 / speed));
    refreshUi();
  }
  function pause() {
    if (timer) { clearInterval(timer); timer = null; }
    refreshUi();
  }

  // ---------- UI ----------
  function setStatus(msg, isError) {
    if (!els) return;
    els.status.textContent = msg || "";
    els.status.classList.toggle("rp-error", !!isError);
  }
  function showControls(v) {
    if (els) els.controls.hidden = !v;
  }
  function buildTurnOptions() {
    if (!els) return;
    els.turn.innerHTML = "";
    const opt0 = document.createElement("option");
    opt0.value = "0";
    opt0.textContent = "開始時";
    els.turn.appendChild(opt0);
    record.ops.forEach((op, i) => {
      if (op.t !== "phase") return;
      const o = document.createElement("option");
      o.value = String(i + 1);
      o.textContent = `ターン${op.turn} ${op.side === "sweden" ? SCENARIO.sideLabels.sweden : SCENARIO.sideLabels.foe}`;
      els.turn.appendChild(o);
    });
  }
  function refreshUi() {
    if (!els) return;
    els.progress.textContent = active && record ? `${pos} / ${record.ops.length} 手` : "";
    els.play.textContent = timer ? "⏸" : "▶";
    if (active && record) {
      // 現在位置に最も近いターン選択へ寄せる
      let best = "0";
      record.ops.forEach((op, i) => { if (op.t === "phase" && i + 1 <= pos) best = String(i + 1); });
      els.turn.value = best;
    }
  }
  function buildUi() {
    if (document.getElementById("replay-bar")) return;
    const style = document.createElement("style");
    style.textContent = [
      "#replay-bar{position:fixed;right:10px;bottom:10px;z-index:90;background:rgba(26,21,14,.93);",
      "color:#eadfc2;border:1px solid #8a6d3b;border-radius:8px;padding:6px 8px;font-size:12px;",
      "max-width:min(94vw,600px);box-shadow:0 2px 10px rgba(0,0,0,.4)}",
      "#replay-bar button,#replay-bar select{font-size:12px;margin:0 2px;cursor:pointer}",
      "#replay-bar .rp-title{font-weight:bold;margin-right:4px}",
      "#rp-status{margin-top:4px;white-space:pre-wrap;max-width:560px}",
      "#rp-status.rp-error{color:#ff9d8a}",
      "#rp-controls{margin-top:4px}",
    ].join("");
    document.head.appendChild(style);
    const bar = document.createElement("div");
    bar.id = "replay-bar";
    bar.innerHTML =
      '<div><span class="rp-title">リプレイ</span>' +
      '<button id="rp-export" type="button">記録を保存</button>' +
      '<button id="rp-open" type="button">記録を開く</button>' +
      '<input id="rp-file" type="file" accept=".json,application/json" hidden></div>' +
      '<div id="rp-controls" hidden>' +
      '<button id="rp-phase-back" type="button" title="前のフェイズへ">⏮</button>' +
      '<button id="rp-back" type="button" title="1手戻す">◀ 1手</button>' +
      '<button id="rp-play" type="button" title="再生／一時停止">▶</button>' +
      '<button id="rp-fwd" type="button" title="1手進める">1手 ▶</button>' +
      '<button id="rp-phase-fwd" type="button" title="次のフェイズへ">⏭</button>' +
      '<select id="rp-speed"><option value="0.5">0.5倍</option><option value="1" selected>1倍</option>' +
      '<option value="2">2倍</option><option value="4">4倍</option></select>' +
      '<select id="rp-turn"></select>' +
      '<span id="rp-progress"></span>' +
      '<button id="rp-exit" type="button">リプレイ終了</button></div>' +
      '<div id="rp-status"></div>';
    document.body.appendChild(bar);
    els = {
      controls: document.getElementById("rp-controls"),
      status: document.getElementById("rp-status"),
      progress: document.getElementById("rp-progress"),
      play: document.getElementById("rp-play"),
      speed: document.getElementById("rp-speed"),
      turn: document.getElementById("rp-turn"),
      file: document.getElementById("rp-file"),
    };
    document.getElementById("rp-export").addEventListener("click", exportRecord);
    document.getElementById("rp-open").addEventListener("click", () => els.file.click());
    els.file.addEventListener("change", () => {
      const f = els.file.files && els.file.files[0];
      els.file.value = "";
      if (!f) return;
      const reader = new FileReader();
      reader.onload = () => {
        try { loadRecord(JSON.parse(String(reader.result))); }
        catch (e) { setStatus("記録ファイルを読み込めませんでした。", true); }
      };
      reader.readAsText(f);
    });
    document.getElementById("rp-phase-back").addEventListener("click", () => seekPhase(-1));
    document.getElementById("rp-phase-fwd").addEventListener("click", () => seekPhase(1));
    document.getElementById("rp-back").addEventListener("click", () => seek(pos - 1));
    document.getElementById("rp-fwd").addEventListener("click", () => { pause(); applyNext(); });
    els.play.addEventListener("click", () => { if (timer) pause(); else play(); });
    els.speed.addEventListener("change", () => { if (timer) { pause(); play(); } });
    els.turn.addEventListener("change", () => seek(parseInt(els.turn.value, 10) || 0));
    document.getElementById("rp-exit").addEventListener("click", exit);
  }
  try {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", buildUi);
    else buildUi();
  } catch (e) { /* UI の構築に失敗してもゲーム本体は止めない */ }

  return {
    get active() { return active; },
    get _pendingPhaseR() { return pendingPhaseR; },
    set _pendingPhaseR(v) { pendingPhaseR = v; },
    buildRecord,
    exportRecord,
    loadRecord,
    exit,
    seek,
    stepForward: () => applyNext(),
    stepBack: () => seek(pos - 1),
    stateHash,
    _phaseReady() { /* startPhase から呼ばれる。再生は適用側が同期的に進めるため処理なし */ },
  };
})();

try { window.Replay = Replay; } catch (e) { /* 公開に失敗してもゲームは止めない */ }
