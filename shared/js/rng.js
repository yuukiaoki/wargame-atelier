// 共通：シード付き乱数（GameRNG）と操作記録（OpLog）
//
// 戦術級シリーズ共通の土台。将来の点数検証（サーバ側で対局を再現して
// 点数を検証する仕組み）に備え、ゲームの乱数はすべてここを通す。
//
// - GameRNG は mulberry32 による決定的乱数。ストリームは2本に分ける:
//   - 論理ストリーム（next / die / int）: ダイス・士気判定・AI の確率判断
//     など、ゲームの状態を左右する乱数はすべてこちら。対局の再現は
//     このストリームの消費順序が一致することで担保される。
//   - 演出ストリーム（fx / fxInt）: 煙・雪・音の合成 jitter など、画面や
//     音だけに影響する乱数。描画回数（フレームレート）に依存して消費
//     量が変わるため、論理ストリームとは混ぜない。こちらも同じシード
//     から初期化される決定的乱数である。
// - シードはページ読み込み時に決まる（URL の ?seed=<数値> があれば
//   それを使い、無ければ時刻と Math.random から生成する）。生成された
//   シードは OpLog のヘッダに記録され、対局の再現に使える。
// - initGame のたびに論理ストリームはページのシードから初期化し直す
//   （再戦しても同じシード＋同じ操作列なら同じ対局になる）。
// - OpLog は「シード＋全操作（プレイヤーとAIの両方）」を記録する。
//   記録点はエンジンの行動関数（移動・隊形変更・旋回・射撃・砲撃・
//   白兵・ゴーポー・突撃・フェイズ遷移・脱出）で、AI もプレイヤーも
//   同じ関数を通るため、両方の操作が同じ列に残る。点数そのものの
//   計算・送信は将来の設計で行い、ここには記録の仕組みだけを置く。
"use strict";

// 共通エンジンのバージョン。エンジンの論理（乱数の消費順序や行動の
// 解決手順）に影響する変更をしたら上げる。リプレイ記録はこの版が
// 一致しないと再生しない（黙って再現のずれた再生をしないため）。
const ENGINE_VERSION = "1.0";

const GameRNG = (() => {
  // mulberry32: 32bit シードの決定的乱数生成器。内部状態 a を保持する
  // オブジェクトとして実装し、リプレイのスナップショット用に状態の
  // 取得・復元ができるようにする（生成列は従来のクロージャ版と同一）。
  function makeStream(seed) {
    return {
      a: seed >>> 0,
      next() {
        this.a = (this.a + 0x6D2B79F5) >>> 0;
        let t = this.a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      },
    };
  }
  // ページのシード: URL 指定 > 時刻と Math.random から生成
  function pageSeed() {
    try {
      const m = /[?&]seed=(\d+)/.exec(window.location && window.location.search || "");
      if (m) return parseInt(m[1], 10) >>> 0;
    } catch (e) { /* URL が読めない環境では生成にフォールバック */ }
    return ((Date.now() >>> 0) ^ Math.floor(Math.random() * 0xFFFFFFFF)) >>> 0;
  }
  let seed = pageSeed();
  let logicStream = makeStream(seed);
  let fxStream = makeStream((seed ^ 0x9E3779B9) >>> 0);
  return {
    // 現在のページシード
    seed() { return seed; },
    // シードを指定して両ストリームを初期化し直す（検証用）
    seedAll(n) {
      seed = n >>> 0;
      logicStream = makeStream(seed);
      fxStream = makeStream((seed ^ 0x9E3779B9) >>> 0);
    },
    // 論理ストリームだけをページシードから初期化し直す（initGame 用）
    resetLogic() { logicStream = makeStream(seed); },
    // --- 論理ストリーム（ゲームの状態を左右する乱数） ---
    next() { return logicStream.next(); },                    // [0,1)
    die() { return 1 + Math.floor(logicStream.next() * 6); },  // 1〜6 のダイス
    int(n) { return Math.floor(logicStream.next() * n); },     // 0〜n-1
    // --- 演出ストリーム（画面・音だけに影響する乱数） ---
    fx() { return fxStream.next(); },
    fxInt(n) { return Math.floor(fxStream.next() * n); },
    // --- リプレイ用：両ストリームの内部状態の取得・復元 ---
    streamStates() { return { logic: logicStream.a, fx: fxStream.a }; },
    setStreamStates(s) {
      if (!s) return;
      logicStream.a = s.logic >>> 0;
      fxStream.a = s.fx >>> 0;
    },
  };
})();

// 操作記録：ヘッダ（対局の同定情報）＋操作列。
// window.getPlayRecord() で JSON 文字列として取り出せる。
const OpLog = (() => {
  let header = null;
  let ops = [];
  let enabled = true; // リプレイ再生中は false（再現した操作を記録し直さない）
  const api = {
    start(h) { header = h || {}; ops = []; },
    record(type, data) {
      if (!header || !enabled) return;
      // r は記録時点の論理ストリーム状態。行動関数の外（AI の判断層など）
      // で消費される乱数は操作列に残らないため、再生側は各手の適用前に
      // ストリームをこの位置へ戻し、消費のずれを吸収する。
      ops.push(Object.assign({ t: type }, data || {}, { r: GameRNG.streamStates().logic }));
    },
    setEnabled(v) { enabled = !!v; },
    isEnabled() { return enabled; },
    header() { return header; },
    ops() { return ops.slice(); },
    toJSON() { return JSON.stringify({ header, ops }); },
  };
  try { window.getPlayRecord = () => api.toJSON(); } catch (e) { /* 記録の公開に失敗してもゲームは止めない */ }
  return api;
})();
