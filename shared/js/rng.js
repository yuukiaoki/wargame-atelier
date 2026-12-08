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

const GameRNG = (() => {
  // mulberry32: 32bit シードの決定的乱数生成器
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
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
  let logicStream = mulberry32(seed);
  let fxStream = mulberry32((seed ^ 0x9E3779B9) >>> 0);
  return {
    // 現在のページシード
    seed() { return seed; },
    // シードを指定して両ストリームを初期化し直す（検証用）
    seedAll(n) {
      seed = n >>> 0;
      logicStream = mulberry32(seed);
      fxStream = mulberry32((seed ^ 0x9E3779B9) >>> 0);
    },
    // 論理ストリームだけをページシードから初期化し直す（initGame 用）
    resetLogic() { logicStream = mulberry32(seed); },
    // --- 論理ストリーム（ゲームの状態を左右する乱数） ---
    next() { return logicStream(); },                    // [0,1)
    die() { return 1 + Math.floor(logicStream() * 6); },  // 1〜6 のダイス
    int(n) { return Math.floor(logicStream() * n); },     // 0〜n-1
    // --- 演出ストリーム（画面・音だけに影響する乱数） ---
    fx() { return fxStream(); },
    fxInt(n) { return Math.floor(fxStream() * n); },
  };
})();

// 操作記録：ヘッダ（対局の同定情報）＋操作列。
// window.getPlayRecord() で JSON 文字列として取り出せる。
const OpLog = (() => {
  let header = null;
  let ops = [];
  const api = {
    start(h) { header = h || {}; ops = []; },
    record(type, data) {
      if (!header) return;
      ops.push(Object.assign({ t: type }, data || {}));
    },
    header() { return header; },
    ops() { return ops.slice(); },
    toJSON() { return JSON.stringify({ header, ops }); },
  };
  try { window.getPlayRecord = () => api.toJSON(); } catch (e) { /* 記録の公開に失敗してもゲームは止めない */ }
  return api;
})();
