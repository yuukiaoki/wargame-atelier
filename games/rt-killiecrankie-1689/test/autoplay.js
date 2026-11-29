// キリークランキー 1689 — ヘッドレス自動対戦検証
// 使い方: node test/autoplay.js [回数]
// sim.js / ai.js / scenario.js をそのまま読み込み、AI 同士で対戦させて
// 終局・勝敗・所要ステップ・処理時間を集計する。
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const base = path.join(__dirname, "..", "js");
["scenario.js", "sim.js", "ai.js"].forEach(function (f) {
  vm.runInThisContext(fs.readFileSync(path.join(base, f), "utf8"), { filename: f });
});

const SC = globalThis.RTScenario;
const SIM = globalThis.RTSim;
const AI = globalThis.RTAI;

const N = parseInt(process.argv[2] || "50", 10);
const results = { jac: 0, gov: 0, draw: 0 };
let errors = 0;
let totalSteps = 0;
let totalMs = 0;
let maxSteps = 0;
let dundeeDown = 0;
let durationsMin = [];

for (let g = 0; g < N; g++) {
  const seed = 1000 + g * 77;
  try {
    const state = SIM.createGame(SC, seed);
    const aiJac = AI.create("jac");
    const aiGov = AI.create("gov");
    const t0 = process.hrtime.bigint();
    let steps = 0;
    const MAX = Math.ceil(SC.TIME_LIMIT / SIM.DT) + 10;
    while (!state.result && steps < MAX) {
      aiJac.update(state, SIM.DT);
      aiGov.update(state, SIM.DT);
      SIM.step(state);
      steps++;
      // イベントは捨てる（UI 側で消費する想定だが、溜め続けるとメモリを食うため定期的に空にする）
      if (state.events.length > 500) state.events.length = 0;
    }
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    totalMs += ms;
    totalSteps += steps;
    if (steps > maxSteps) maxSteps = steps;
    durationsMin.push(state.t / 60);
    if (!state.result) {
      errors++;
      console.log("game " + g + ": NO RESULT (steps=" + steps + ")");
      continue;
    }
    results[state.result.winner]++;
    if (!state.commanderAlive.jac) dundeeDown++;
  } catch (e) {
    errors++;
    console.log("game " + g + ": ERROR " + e.stack.split("\n")[0]);
  }
}

const avgMin = durationsMin.reduce((a, b) => a + b, 0) / Math.max(1, durationsMin.length);
console.log("=== キリークランキー 1689 自動対戦 ===");
console.log("回数: " + N + " / エラー・無結果: " + errors);
console.log("勝敗: ジャコバイト " + results.jac + " / 政府軍 " + results.gov + " / 引き分け " + results.draw);
console.log("ダンディー戦死: " + dundeeDown + " 回");
console.log("平均決着時間: " + avgMin.toFixed(1) + " 分（シミュレーション内）");
console.log("平均ステップ数: " + Math.round(totalSteps / N) + " / 最大 " + maxSteps);
console.log("1ゲーム平均処理: " + (totalMs / N).toFixed(1) + " ms / 1ステップ平均 " + (totalMs / Math.max(1, totalSteps) * 1000).toFixed(1) + " µs");
console.log("→ ブラウザで ×4 速度・60fps の場合、1フレームあたり約 " + Math.ceil(4 / 60 / SIM.DT) + " ステップ = " + ((totalMs / Math.max(1, totalSteps)) * Math.ceil(4 / 60 / SIM.DT)).toFixed(3) + " ms 程度");
