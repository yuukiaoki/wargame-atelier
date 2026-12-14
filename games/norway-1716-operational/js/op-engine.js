// ノルウェー攻略戦 1716・作戦級 — 作戦級エンジン
//
// 戦術級の共通エンジン（shared/js/engine.js）は向き・隊形・白兵など
// 戦術級固有の仕組みに深く結びついているため、作戦級では流用しない。
// 流用するのは基盤の考え方と資産である：
//   - shared/js/rng.js（GameRNG：論理／演出の分離、OpLog：操作記録）
//   - 記録の形式と再生・検証の考え方（js/op-replay.js が作戦級用に実装）
//   - 終了画面の演出基盤（判定帯→戦報・後日譚。shared/css/common.css の
//     pres-dark / pres-bright 等のスタイルをそのまま使う）
// 作戦級ルール（移動・補給線トレース・攻城の段階制・制海権ゾーンと
// 船団・季節カレンダー・民心と占領コスト）は本ファイルに新規実装する。
// 設計の正本は docs/norway-1716-operational-design.md。
"use strict";

/* ================= ヘックス幾何（pointy-top、odd-r オフセット） ================= */
const HEX = { size: 26 };
function hexCenter(col, row) {
  const w = Math.sqrt(3) * HEX.size;
  return { x: w * (col + 0.5 * (row & 1)) + w / 2, y: HEX.size * (1.5 * row + 1) };
}
// 盤面全体のワールド寸法（ヘックスの外接まで含む）。表示フィットの計算専用で、
// ゲームロジック（隣接・距離・補給）はヘックス座標のみで決まる。
const WORLD_W = Math.sqrt(3) * HEX.size * (SCENARIO.cols + 0.5);
const WORLD_H = HEX.size * (1.5 * (SCENARIO.rows - 1) + 2);
function neighbors(col, row) {
  const d = (row & 1)
    ? [[1, 0], [-1, 0], [1, -1], [0, -1], [1, 1], [0, 1]]
    : [[1, 0], [-1, 0], [0, -1], [-1, -1], [0, 1], [-1, 1]];
  const out = [];
  for (const [dc, dr] of d) {
    const c = col + dc, r = row + dr;
    if (c >= 0 && r >= 0 && c < SCENARIO.cols && r < SCENARIO.rows) out.push([c, r]);
  }
  return out;
}
function offsetToCube(col, row) {
  const x = col - (row - (row & 1)) / 2, z = row;
  return { x, z, y: -x - z };
}
function hexDistance(a, b) {
  const A = offsetToCube(a[0], a[1]), B = offsetToCube(b[0], b[1]);
  return (Math.abs(A.x - B.x) + Math.abs(A.y - B.y) + Math.abs(A.z - B.z)) / 2;
}
const key = (c, r) => c + "," + r;
const terrainAt = (c, r) => SCENARIO.terrain[SCENARIO.map[r][c]];
const isSea = (c, r) => !!terrainAt(c, r).sea;
const isNaval = (u) => u.type === "fleet" || u.type === "convoy";
const seaZone = (c, r) => (r <= SCENARIO.seaZoneBoundaryRow ? "oslo" : "coast");
const PLACE_CHARS = ["C", "P", "T"];
function isPlace(c, r) { return PLACE_CHARS.includes(SCENARIO.map[r][c]); }
function isFortress(c, r) { return SCENARIO.map[r][c] === "F"; }
function isEntry(c, r) { return SCENARIO.map[r][c] === "B"; }

/* ================= 状態 ================= */
let state = null;
function unitById(id) { return state.units.find(u => u.id === id) || null; }
function onMap(u) { return u.alive && !u.escaped && !u.embarked; }
function unitsAt(c, r, side) {
  return state.units.filter(u => onMap(u) && u.col === c && u.row === r && (!side || u.side === side));
}
function log(msg) {
  state.log.push(msg);
  const el = document.getElementById("log");
  if (el) {
    const p = document.createElement("p");
    p.textContent = msg;
    el.appendChild(p);
    el.scrollTop = el.scrollHeight;
  }
}

function buildUnits() {
  return SCENARIO.units.map(d => ({
    ...d, maxStr: d.str, mpLeft: 0, alive: true, escaped: false, embarked: false,
    acted: false, moved: false, foraged: false, supply: "ok", dockedAt: null, carrying: null, raidCool: 0,
  }));
}

function initGame() {
  GameRNG.resetLogic();
  const playerSel = document.querySelector('input[name="side"]:checked');
  const diffSel = document.querySelector('input[name="difficulty"]:checked');
  const player = playerSel ? playerSel.value : "sweden";
  const lvl = diffSel ? diffSel.value : "B";
  state = {
    turn: 1, phase: "sweden", player,
    aiLevel: { sweden: lvl, denmark: lvl },
    weather: "clear",
    units: buildUnits(),
    hearts: {}, holder: {}, placeWeeks: {}, cityWeeks: 0,
    sweVP: 0, dnVP: 0,
    siege: { progress: 0, food: SCENARIO.siege.foodStart, encircled: false },
    convoyLost: 0, lossSteps: { sweden: 0, denmark: 0 },
    initialStr: { sweden: 0, denmark: 0 },
    winner: null, endTitle: null, endLevel: null, over: false,
    selected: null, reachable: new Map(),
    log: [], started: true, withdraw: { sweden: false },
  };
  for (let r = 0; r < SCENARIO.rows; r++) for (let c = 0; c < SCENARIO.cols; c++) {
    if (isPlace(c, r)) state.hearts[key(c, r)] = SCENARIO.heartsStart;
    if (isPlace(c, r) || isFortress(c, r)) state.holder[key(c, r)] = "denmark";
  }
  for (const u of state.units) state.initialStr[u.side] += u.str;
  rollWeather();
  OpLog.start({
    game: SCENARIO.id, version: SCENARIO.version, engine: "op-1",
    seed: GameRNG.seed(), player, ai: lvl,
  });
  recomputeHolders();
  log(`―― ${SCENARIO.title} ――`);
  log("1716年3月、スウェーデン軍が国境を越えた。目標はクリスチャニアとアーケシュフース。補給は街道と海の細い線に懸かっている。");
  OpLog.record("phase", { turn: 1, side: "sweden" });
  startPhase("sweden");
}

/* ================= 暦・天候 ================= */
function turnDates() {
  const base = new Date(SCENARIO.startDateGregorian + "T00:00:00Z");
  const g = new Date(base.getTime() + (state.turn - 1) * 7 * 86400000);
  const s = new Date(g.getTime() - SCENARIO.julianLagDays * 86400000);
  const fmt = (d) => `${d.getUTCFullYear()}年${d.getUTCMonth() + 1}月${d.getUTCDate()}日`;
  return { gregorian: fmt(g), swedish: fmt(s) };
}
function weatherEntry() {
  return SCENARIO.weatherCalendar.find(w => state.turn >= w.turns[0] && state.turn <= w.turns[1])
    || SCENARIO.weatherCalendar[SCENARIO.weatherCalendar.length - 1];
}
function rollWeather() {
  const w = weatherEntry();
  if (GameRNG.next() < w.mud) state.weather = "mud";
  else if (GameRNG.next() < w.storm) state.weather = "storm";
  else state.weather = "clear";
}
const WEATHER_LABEL = { clear: "晴", mud: "泥濘", storm: "嵐" };

/* ================= 占領・補給 ================= */
function recomputeHolders() {
  for (let r = 0; r < SCENARIO.rows; r++) for (let c = 0; c < SCENARIO.cols; c++) {
    if (!isPlace(c, r) && !isFortress(c, r)) continue;
    const here = unitsAt(c, r).filter(u => !isNaval(u));
    if (here.length) state.holder[key(c, r)] = here[0].side;
  }
  const gar = unitById("dn-gar-akershus");
  if (gar && !gar.alive) state.holder[key(gar.col, gar.row)] = "sweden";
}
// 船団が入港している港（補給源として有効なもの）を返す
function activePorts(side) {
  const ports = [];
  for (const u of state.units) {
    if (u.type !== "convoy" || u.side !== side || !u.dockedAt || !u.alive || u.escaped) continue;
    ports.push(u.dockedAt);
  }
  return ports;
}
function supplySources(side) {
  const src = [];
  for (let r = 0; r < SCENARIO.rows; r++) for (let c = 0; c < SCENARIO.cols; c++) {
    const t = SCENARIO.map[r][c];
    if (side === "sweden") {
      if (t === "B") src.push([c, r]);
    } else {
      if ((isPlace(c, r) || isFortress(c, r)) && state.holder[key(c, r)] === "denmark") src.push([c, r]);
    }
  }
  if (side === "sweden") {
    // 占領した港は、守備ユニットがいて船団が荷揚げしている週だけ補給源になる
    for (const pk of activePorts("sweden")) {
      const [c, r] = pk.split(",").map(Number);
      if (terrainAt(c, r).anchorage) { src.push([c, r]); continue; } // 停泊地は国境地帯の扱い
      if (state.holder[pk] === "sweden" && unitsAt(c, r, "sweden").some(u => !isNaval(u))) src.push([c, r]);
    }
  }
  return src;
}
function traceCost(c, r, side) {
  const t = terrainAt(c, r);
  if (t.sea) return Infinity;
  let cost = { ".": 2, "r": 1, "w": 3, "M": 4, "C": 1, "F": 1, "P": 1, "T": 1, "B": 1 }[SCENARIO.map[r][c]];
  if (side === "sweden") {
    // 民心の尽きた占領地の周辺は、補給線への襲撃で経路が割高になる
    for (const [dc, dr] of [[0, 0], ...neighbors(c, r).map(([x, y]) => [x - c, y - r])]) {
      const hc = c + dc, hr = r + dr;
      if (isPlace(hc, hr) && (state.hearts[key(hc, hr)] ?? 2) <= 0) { cost += 1; break; }
    }
  }
  return cost;
}
function computeSupply(side) {
  const src = supplySources(side);
  const dist = new Map();
  const pq = [];
  for (const [c, r] of src) { dist.set(key(c, r), 0); pq.push([0, c, r]); }
  while (pq.length) {
    pq.sort((a, b) => a[0] - b[0]);
    const [d, c, r] = pq.shift();
    if (d > (dist.get(key(c, r)) ?? Infinity)) continue;
    for (const [nc, nr] of neighbors(c, r)) {
      if (isSea(nc, nr)) continue;
      const occ = unitsAt(nc, nr).filter(u => !isNaval(u) && u.side !== side);
      if (occ.length) continue; // 敵ユニットのいるヘックスは通れない
      let w = traceCost(nc, nr, side);
      // 敵ユニットに隣接するヘックス（支配地域）は割高になる
      if (neighbors(nc, nr).some(([x, y]) => unitsAt(x, y).some(u => !isNaval(u) && u.side !== side))) w += 2;
      const nd = d + w;
      if (nd < (dist.get(key(nc, nr)) ?? Infinity)) { dist.set(key(nc, nr), nd); pq.push([nd, nc, nr]); }
    }
  }
  for (const u of state.units) {
    if (u.side !== side || !u.alive || u.escaped) continue;
    if (isNaval(u) || u.embarked) { u.supply = "ok"; continue; }
    if (u.id === "dn-gar-akershus") { u.supply = state.siege.food > 0 ? "ok" : "out"; continue; }
    const d = dist.get(key(u.col, u.row));
    u.supply = d === undefined || d > SCENARIO.supply.lowMax ? "out" : d > SCENARIO.supply.suppliedMax ? "low" : "ok";
  }
}

/* ================= 移動（ダイクストラ） ================= */
function moveCostInto(u, c, r) {
  const t = terrainAt(c, r);
  if (isNaval(u)) {
    if (!t.sea) return Infinity;
    return state.weather === "storm" ? 2 : 1;
  }
  if (t.sea) return Infinity;
  if (isFortress(c, r)) return Infinity; // 要塞ヘックスへは入れない（攻城・強襲で扱う）
  if ((u.type === "art" || u.type === "siege") && SCENARIO.map[r][c] === "M") return Infinity;
  let cost = t.cost;
  if (state.weather === "mud" && SCENARIO.map[r][c] !== "r" && !isPlace(c, r) && SCENARIO.map[r][c] !== "B") cost += 1;
  // 敵支配地域への進入は割高
  if (neighbors(c, r).some(([x, y]) => unitsAt(x, y).some(e => !isNaval(e) && e.side !== u.side))) cost += 2;
  return cost;
}
function stackingOk(u, c, r) {
  if (isNaval(u)) return unitsAt(c, r).filter(isNaval).length < 3;
  const sum = unitsAt(c, r).filter(e => !isNaval(e) && e.id !== u.id).reduce((s, e) => s + e.str, 0);
  return sum + u.str <= SCENARIO.stacking.maxPoints;
}
function reachableFrom(u) {
  const out = new Map();
  if (!u || u.mpLeft <= 0 || u.type === "garrison") return out;
  const dist = new Map([[key(u.col, u.row), 0]]);
  const prev = new Map();
  const pq = [[0, u.col, u.row]];
  while (pq.length) {
    pq.sort((a, b) => a[0] - b[0]);
    const [d, c, r] = pq.shift();
    if (d > (dist.get(key(c, r)) ?? Infinity)) continue;
    for (const [nc, nr] of neighbors(c, r)) {
      const w = moveCostInto(u, nc, nr);
      if (!isFinite(w)) continue;
      if (unitsAt(nc, nr).some(e => e.side !== u.side)) continue; // 敵のいるヘックスへは入れない
      if (!stackingOk(u, nc, nr)) continue;
      const nd = d + w;
      if (nd <= u.mpLeft && nd < (dist.get(key(nc, nr)) ?? Infinity)) {
        dist.set(key(nc, nr), nd);
        prev.set(key(nc, nr), key(c, r));
        pq.push([nd, nc, nr]);
      }
    }
  }
  for (const [k, d] of dist) {
    if (k === key(u.col, u.row)) continue;
    const path = [];
    let cur = k;
    while (cur) { const [c, r] = cur.split(",").map(Number); path.unshift([c, r]); if (cur === key(u.col, u.row)) break; cur = prev.get(cur); }
    out.set(k, { cost: d, path });
  }
  return out;
}
function findPath(u, tc, tr) {
  const saved = u.mpLeft;
  u.mpLeft = 99;
  const reach = reachableFrom(u);
  u.mpLeft = saved;
  const hit = reach.get(key(tc, tr));
  return hit || null;
}

/* ================= 行動（プレイヤー・AI・リプレイ共通の入口） ================= */
function afterAction() {
  recomputeHolders();
  updateStatus();
  draw();
}
function doMove(unit, path) {
  if (!unit || !onMap(unit) || !path || path.length < 2) return false;
  const reach = reachableFrom(unit);
  const dest = path[path.length - 1];
  const hit = reach.get(key(dest[0], dest[1]));
  if (!hit) return false;
  if (unit.type === "convoy" && unit.dockedAt) { unit.dockedAt = null; log(`　${unit.name} は出港した。`); }
  unit.col = dest[0]; unit.row = dest[1];
  unit.mpLeft -= hit.cost;
  unit.moved = true;
  OpLog.record("move", { u: unit.id, path });
  afterAction();
  return true;
}
function distributeLoss(units, loss) {
  // 大きいユニットから順に損害を受ける（決定的な配分規則）
  const sorted = units.slice().sort((a, b) => b.str - a.str || (a.id < b.id ? -1 : 1));
  let left = loss;
  for (const u of sorted) {
    if (left <= 0) break;
    const take = Math.min(u.str, left);
    u.str -= take; left -= take;
    if (u.str <= 0) { u.str = 0; u.alive = false; onUnitDestroyed(u); }
  }
  return loss - left;
}
function onUnitDestroyed(u) {
  log(`　${u.name} は壊滅した。`);
  if (u.type === "convoy") {
    state.convoyLost++;
    if (u.carrying) {
      const cargo = unitById(u.carrying);
      if (cargo) { cargo.alive = false; cargo.embarked = false; log(`　船団とともに ${cargo.name} も失われた。`); }
      u.carrying = null;
    }
    log("　船団の喪失はスウェーデンの補給上限を大きく引き下げる。");
  }
  if (u.carrying) { /* 艦の喪失時の積荷処理は上で実施 */ }
  if (u.id === "dn-gar-akershus") fallOfAkershus();
}
function retreatTarget(u, fromC, fromR) {
  let best = null, bestScore = -Infinity;
  for (const [c, r] of neighbors(u.col, u.row)) {
    if (isNaval(u) ? !isSea(c, r) : isSea(c, r) || isFortress(c, r)) continue;
    if (unitsAt(c, r).some(e => e.side !== u.side)) continue;
    if (!isNaval(u) && !stackingOk(u, c, r)) continue;
    let score = hexDistance([c, r], [fromC, fromR]) * 10;
    score -= neighbors(c, r).filter(([x, y]) => unitsAt(x, y).some(e => e.side !== u.side)).length * 3;
    score -= c * 0.01 + r * 0.001; // 決定的なタイブレーク
    if (score > bestScore) { bestScore = score; best = [c, r]; }
  }
  return best;
}
function resolveAttack(attackers, tc, tr) {
  const main = attackers[0];
  const defenders = unitsAt(tc, tr).filter(e => e.side !== main.side && (isNaval(main) ? isNaval(e) : !isNaval(e)));
  if (!defenders.length) return false;
  const t = terrainAt(tc, tr);
  let defMul = t.defMul;
  if (isFortress(tc, tr)) defMul = state.siege.progress >= SCENARIO.siege.breachAt ? SCENARIO.siege.breachDefMul : SCENARIO.siege.preBreachDefMul;
  let atkPow = 0;
  attackers.forEach((u, i) => {
    let p = u.str * (i === 0 ? 1 : 0.5);
    if (u.supply === "low") p *= 0.85;
    if (isNaval(u) && state.weather === "storm") p *= 0.7;
    atkPow += p;
  });
  // 停泊中の船団への襲撃は奇襲の利が大きい（デュネキーレンの再現）
  if (isNaval(main) && defenders.some(d => d.type === "convoy" && d.dockedAt)) atkPow *= 1.3;
  let defPow = 0;
  for (const d of defenders) {
    let p = d.str * defMul;
    if (d.supply === "out") p *= 0.6;
    if (d.type === "convoy" && d.dockedAt) p *= 0.5; // 停泊中の船団は身動きが取れない
    defPow += p;
  }
  if (isNaval(main)) {
    // 隣接する味方艦隊が船団の画面（スクリーン）になって守る
    for (const [c, r] of neighbors(tc, tr)) {
      for (const e of unitsAt(c, r)) {
        if (e.side === defenders[0].side && e.type === "fleet") defPow += e.str * 0.5;
      }
    }
  }
  if (defPow <= 0) return false;
  const ratio = atkPow / defPow;
  const roll = GameRNG.die();
  const clamp = (v) => Math.max(0.5, Math.min(1.8, v));
  const defLoss = Math.round(atkPow * 0.05 * roll * clamp(ratio));
  const atkLoss = Math.round(defPow * 0.07 * (7 - roll) * clamp(1 / ratio));
  const defName = isFortress(tc, tr) ? "アーケシュフース守備隊" : defenders.map(d => d.name).join("・");
  log(`${main.name} らが ${defName} を攻撃（戦力比 ${ratio.toFixed(1)}、ダイス ${roll}）。`);
  // 襲撃では停泊中の船団が狙われる（損害は船団から先に受ける）
  const ordered = defenders.some(d => d.type === "convoy" && d.dockedAt)
    ? defenders.slice().sort((a, b) => (b.type === "convoy" && b.dockedAt ? 1 : 0) - (a.type === "convoy" && a.dockedAt ? 1 : 0))
    : defenders;
  distributeLoss(ordered, defLoss);
  if (atkLoss > 0) {
    // 攻撃側の損害は主攻ユニットが受ける
    const before = main.str;
    main.str = Math.max(0, main.str - atkLoss);
    if (main.str <= 0 && before > 0) { main.alive = false; onUnitDestroyed(main); }
  }
  log(`　結果：守備側の損害 ${defLoss}、攻撃側の損害 ${atkLoss}。`);
  // 後退：守備側の損害が大きく攻撃側を上回れば、守備側は1ヘックス退く
  const survivors = defenders.filter(d => d.alive);
  if (defLoss >= 2 && defLoss > atkLoss && survivors.length) {
    for (const d of survivors) {
      if (d.type === "garrison" || d.type === "convoy") continue;
      const rt = retreatTarget(d, main.col, main.row);
      if (rt) { d.col = rt[0]; d.row = rt[1]; }
      else { d.str = Math.max(0, d.str - 1); if (d.str <= 0) { d.alive = false; onUnitDestroyed(d); } }
    }
    if (survivors.some(d => d.type !== "garrison" && d.type !== "convoy")) log("　守備側は後退した。");
  }
  for (const a of attackers) { a.acted = true; a.mpLeft = 0; }
  return true;
}
function doAttack(attackerIds, tc, tr) {
  const attackers = attackerIds.map(unitById).filter(u => u && onMap(u) && !u.acted && u.supply !== "out");
  if (!attackers.length) return false;
  const main = attackers[0];
  if (hexDistance([main.col, main.row], [tc, tr]) !== 1) return false;
  if (main.type === "hq" || main.type === "convoy" || main.type === "garrison") return false;
  if (main.type === "siege" && !isFortress(tc, tr)) return false;
  // 船団への襲撃は一度きりの奇襲に近い。襲った艦隊は補給・修理のため
  // 数週間は次の襲撃に出られない（襲撃の連打で必ず沈む形にしない）。
  const vsConvoy = main.type === "fleet" && unitsAt(tc, tr).some(e => e.type === "convoy");
  if (vsConvoy && state.turn < (main.raidCool || 0)) return false;
  // 記録は解決の乱数を消費する前に行う（記録位置 r が解決開始時点を指し、
  // 再生側はその位置から同じ乱数列で解決を再現する）
  if (!unitsAt(tc, tr).some(e => e.side !== main.side && (isNaval(main) ? isNaval(e) : !isNaval(e)))) return false;
  OpLog.record("attack", { a: attackerIds, to: [tc, tr] });
  if (!resolveAttack(attackers, tc, tr)) return false;
  if (vsConvoy) main.raidCool = state.turn + 3;
  afterAction();
  return true;
}
function dockHexFor(c, r) {
  // 港・都市に入港する船団が停まる海ヘックス（最も近い海ヘックス、決定的）
  if (terrainAt(c, r).anchorage) return [c, r];
  const seas = neighbors(c, r).filter(([x, y]) => isSea(x, y)).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return seas[0] || null;
}
function portAtDock(u) {
  // 船団のいる海ヘックスに隣接する港・都市・停泊地（入港先）
  if (terrainAt(u.col, u.row).anchorage) return [u.col, u.row];
  const cands = neighbors(u.col, u.row).filter(([x, y]) => {
    const t = terrainAt(x, y);
    return t.port || SCENARIO.map[y][x] === "C";
  }).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  // アーケシュフースが落ちていない間、クリスチャニア湾には入港できない（城塞の砲が湾を制する）
  for (const [c, r] of cands) {
    if (SCENARIO.map[r][c] === "C" && state.holder[key(6, 3)] === "denmark") continue;
    return [c, r];
  }
  return null;
}
function doDock(unit) {
  if (!unit || unit.type !== "convoy" || !onMap(unit) || unit.dockedAt) return false;
  const p = portAtDock(unit);
  if (!p) return false;
  unit.dockedAt = key(p[0], p[1]);
  unit.mpLeft = 0;
  log(`　${unit.name} は ${terrainAt(p[0], p[1]).name} に入港し、荷揚げを始めた。`);
  OpLog.record("dock", { u: unit.id });
  afterAction();
  return true;
}
function doUndock(unit) {
  if (!unit || unit.type !== "convoy" || !unit.dockedAt) return false;
  unit.dockedAt = null;
  log(`　${unit.name} は出港した。`);
  OpLog.record("undock", { u: unit.id });
  afterAction();
  return true;
}
function doEmbark(train, convoy) {
  if (!train || !convoy || train.type !== "siege" || convoy.type !== "convoy") return false;
  if (!convoy.dockedAt || convoy.carrying) return false;
  const near = hexDistance([train.col, train.row], [convoy.col, convoy.row]) <= 1;
  const onPort = key(train.col, train.row) === convoy.dockedAt;
  if (!near && !onPort) return false;
  train.embarked = true;
  convoy.carrying = train.id;
  log(`　${train.name} は ${convoy.name} に積み込まれた。`);
  OpLog.record("embark", { u: train.id, v: convoy.id });
  afterAction();
  return true;
}
function doDisembark(convoy) {
  if (!convoy || convoy.type !== "convoy" || !convoy.carrying || !convoy.dockedAt) return false;
  const train = unitById(convoy.carrying);
  if (!train) return false;
  const [pc, pr] = convoy.dockedAt.split(",").map(Number);
  let spot = null;
  if (!terrainAt(pc, pr).sea && stackingOk(train, pc, pr)) spot = [pc, pr];
  else {
    const lands = neighbors(pc, pr).filter(([x, y]) => !isSea(x, y) && !isFortress(x, y) && stackingOk(train, x, y))
      .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    spot = lands[0] || null;
  }
  if (!spot) return false;
  train.col = spot[0]; train.row = spot[1];
  train.embarked = false;
  convoy.carrying = null;
  log(`　${train.name} は ${terrainAt(pc, pr).name} に陸揚げされた。`);
  OpLog.record("disembark", { v: convoy.id });
  afterAction();
  return true;
}
function doForage(unit) {
  if (!unit || !onMap(unit) || isNaval(unit) || unit.supply !== "out" || unit.foraged) return false;
  unit.foraged = true;
  unit.supply = "low";
  let best = null, bestD = Infinity;
  for (let r = 0; r < SCENARIO.rows; r++) for (let c = 0; c < SCENARIO.cols; c++) {
    if (!isPlace(c, r)) continue;
    const d = hexDistance([unit.col, unit.row], [c, r]);
    if (d < bestD) { bestD = d; best = key(c, r); }
  }
  if (best && bestD <= 2) {
    state.hearts[best] = Math.max(0, (state.hearts[best] ?? 2) - 1);
    log(`　${unit.name} は現地徴発で凌いだ（近くの町の民心が下がった）。`);
  } else log(`　${unit.name} は現地徴発で凌いだ。`);
  OpLog.record("forage", { u: unit.id });
  afterAction();
  return true;
}
function doExit(unit) {
  if (!unit || !onMap(unit) || isNaval(unit)) return false;
  if (unit.side !== "sweden" || !isEntry(unit.col, unit.row)) return false;
  unit.escaped = true;
  log(`　${unit.name} は国境を越えて本国へ退いた。`);
  OpLog.record("exit", { u: unit.id });
  afterAction();
  if (!state.units.some(u => u.side === "sweden" && onMap(u) && !isNaval(u))) {
    judgeAndEnd("スウェーデン軍は全軍がノルウェーを離れた。");
  }
  return true;
}
function doDeclareWithdrawal() {
  if (state.phase !== "sweden" || state.over) return false;
  OpLog.record("declare", {});
  judgeAndEnd("スウェーデン軍は撤退を宣言した。残る部隊は順次国境へ退く。");
  return true;
}

/* ================= フェイズ進行 ================= */
function startPhase(side) {
  state.phase = side;
  computeSupply("sweden");
  computeSupply("denmark");
  for (const u of state.units) {
    if (u.side !== side || !u.alive || u.escaped) continue;
    u.acted = false; u.moved = false; u.foraged = false;
    let mp = u.mp;
    if (!isNaval(u)) {
      if (u.supply === "low") mp = Math.max(1, mp - 2);
      else if (u.supply === "out") mp = Math.ceil(mp / 2);
    }
    u.mpLeft = u.embarked ? 0 : mp;
  }
  state.selected = null;
  state.reachable = new Map();
  updateStatus();
  draw();
  const isAi = state.player !== side;
  if (isAi && !(window.OpReplay && OpReplay.active)) {
    state.busy = true;
    setTimeout(() => { state.busy = false; runAi(side); }, 30);
  }
}
function siegeProgressPhase() {
  const F = [6, 3];
  const adj = neighbors(F[0], F[1]);
  const besiegers = state.units.filter(u => u.side === "sweden" && onMap(u) && !isNaval(u)
    && adj.some(([c, r]) => c === u.col && r === u.row));
  const str = besiegers.filter(u => u.type !== "siege").reduce((s, u) => s + u.str, 0);
  if (str < 3) return;
  if (besiegers.every(u => u.supply === "out")) {
    log("　攻囲軍の全てが補給切れで、攻城の前進は止まった。");
    return;
  }
  let gain = 1 + (besiegers.some(u => u.type === "siege") ? 1 : 0) + (str >= 8 ? 1 : 0);
  if (besiegers.some(u => u.supply !== "ok")) gain = Math.ceil(gain / 2);
  if (state.weather === "mud") gain = Math.floor(gain / 2);
  // 救援の圧力：デンマーク野戦軍が攻囲軍に迫ると前進が鈍る
  const relief = state.units.some(u => u.side === "denmark" && onMap(u) && !isNaval(u) && u.type !== "garrison"
    && besiegers.some(b => hexDistance([u.col, u.row], [b.col, b.row]) <= 2));
  if (relief && gain > 0) { gain -= 1; log("　デンマーク軍の接近が攻囲軍に圧力をかけている。"); }
  if (gain > 0) {
    state.siege.progress = Math.min(SCENARIO.siege.breachAt + 3, state.siege.progress + gain);
    log(`　アーケシュフース攻城：対壕は前進した（前進度 ${state.siege.progress}／${SCENARIO.siege.breachAt}）。`);
    if (state.siege.progress >= SCENARIO.siege.breachAt) log("　城壁に突破口が開いた。強襲が可能になった。");
  }
}
function weekEnd() {
  // 包囲の成立と食糧
  const F = [6, 3];
  const gar = unitById("dn-gar-akershus");
  if (gar && gar.alive) {
    const adj = neighbors(F[0], F[1]).filter(([c, r]) => !isSea(c, r));
    // 包囲の成立は隣接ヘックスの実占領（と都市の保持）で判定する。
    // 支配地域だけでは封鎖にならない（検証で判明した過剰な降伏の修正）。
    const covered = adj.every(([c, r]) => {
      if (unitsAt(c, r).some(u => u.side === "sweden" && !isNaval(u))) return true;
      if (SCENARIO.map[r][c] === "C" && state.holder[key(c, r)] === "sweden") return true;
      return false;
    });
    state.siege.encircled = covered;
    // 要塞は海に臨む。フィヨルドの制海権がデンマーク側にある間は、
    // 陸から包囲しても海から補給が届き、食糧は減らない。
    const zoneStr = (side) => state.units.filter(u => u.side === side && u.type === "fleet" && onMap(u) && seaZone(u.col, u.row) === "oslo").reduce((s, u) => s + u.str, 0);
    const seaResupply = zoneStr("denmark") >= zoneStr("sweden");
    if (covered && !seaResupply) {
      state.siege.food = Math.max(0, state.siege.food - 1);
      log(`　アーケシュフースは包囲され、食糧が減っている（残り ${state.siege.food}）。`);
      if (state.siege.food <= 0) {
        const roll = GameRNG.die();
        if (roll >= 5) {
          log("　食糧の尽きたアーケシュフース守備隊は降伏した。");
          gar.str = 0; gar.alive = false;
          fallOfAkershus();
          return;
        }
        log("　守備隊はなお持ちこたえている。");
      }
    } else {
      state.siege.food = Math.min(SCENARIO.siege.foodStart, state.siege.food + 1);
    }
  }
  // VP の週次集計（占領の維持には守備ユニットの駐留が要る＝占領コスト）
  recomputeHolders();
  const garrisoned = (c, r) => unitsAt(c, r).some(u => u.side === "sweden" && !isNaval(u));
  if (state.holder[key(6, 2)] === "sweden" && garrisoned(6, 2)) { state.sweVP += SCENARIO.vp.cityPerWeek; state.cityWeeks++; }
  for (let r = 0; r < SCENARIO.rows; r++) for (let c = 0; c < SCENARIO.cols; c++) {
    if (!isPlace(c, r) || SCENARIO.map[r][c] === "C") continue;
    if (state.holder[key(c, r)] === "sweden" && garrisoned(c, r)) {
      state.sweVP += SCENARIO.vp.placePerWeek;
      state.placeWeeks[key(c, r)] = (state.placeWeeks[key(c, r)] || 0) + 1;
    }
  }
  if (gar && gar.alive) state.dnVP += SCENARIO.vp.akershusHoldPerWeek;
  computeSupply("sweden");
  const sweLand = state.units.filter(u => u.side === "sweden" && onMap(u) && !isNaval(u));
  if (sweLand.length && sweLand.filter(u => u.supply === "out").length * 2 >= sweLand.length) {
    state.dnVP += SCENARIO.vp.supplyCutPerWeek;
    log("　スウェーデン軍の過半が補給切れに陥っている。");
  }
  // 補給切れの消耗
  for (const side of ["sweden", "denmark"]) {
    computeSupply(side);
    for (const u of state.units) {
      if (u.side !== side || !onMap(u) || isNaval(u) || u.supply !== "out" || u.foraged) continue;
      if (u.id === "dn-gar-akershus") continue;
      if (GameRNG.die() <= 3) {
        u.str -= 1;
        log(`　補給切れの ${u.name} が消耗した（戦力 ${Math.max(0, u.str)}）。`);
        if (u.str <= 0) { u.str = 0; u.alive = false; onUnitDestroyed(u); }
      }
    }
  }
  // 民心の尽きた占領地での襲撃
  for (let r = 0; r < SCENARIO.rows; r++) for (let c = 0; c < SCENARIO.cols; c++) {
    if (!isPlace(c, r) || state.holder[key(c, r)] !== "sweden") continue;
    if ((state.hearts[key(c, r)] ?? 2) > 0) continue;
    const g = unitsAt(c, r).find(u => u.side === "sweden" && !isNaval(u));
    if (g && GameRNG.die() === 1) {
      g.str -= 1;
      log(`　占領地の抵抗が ${g.name} を襲った（戦力 ${Math.max(0, g.str)}）。`);
      if (g.str <= 0) { g.str = 0; g.alive = false; onUnitDestroyed(g); }
    }
  }
  applyLossSteps();
}
function applyLossSteps() {
  for (const side of ["sweden", "denmark"]) {
    const now = state.units.filter(u => u.side === side).reduce((s, u) => s + (u.alive || u.escaped ? u.str : 0), 0);
    const lost = state.initialStr[side] - now;
    const steps = Math.floor(lost / (state.initialStr[side] * 0.25));
    if (steps > state.lossSteps[side]) {
      const d = steps - state.lossSteps[side];
      if (side === "sweden") state.sweVP -= SCENARIO.vp.lossStepVP * d; else state.dnVP -= SCENARIO.vp.lossStepVP * d;
      state.lossSteps[side] = steps;
      log(`　${side === "sweden" ? "スウェーデン" : "デンマーク＝ノルウェー"}軍の損害が累積し、勝利点が下がった。`);
    }
  }
}
function advancePhase() {
  if (state.over) return;
  const cur = state.phase;
  const nextSide = cur === "sweden" ? "denmark" : "sweden";
  const nextTurn = cur === "denmark" ? state.turn + 1 : state.turn;
  OpLog.record("phase", { turn: nextTurn, side: nextSide });
  advanceInternal();
}
function advanceInternal() {
  if (state.phase === "sweden") {
    siegeProgressPhase();
    startPhase("denmark");
  } else {
    weekEnd();
    if (state.over) return;
    state.turn++;
    if (state.turn > SCENARIO.maxTurns) {
      const gar = unitById("dn-gar-akershus");
      if (gar && gar.alive) state.dnVP += SCENARIO.vp.akershusHoldEnd;
      judgeAndEnd("戦役の期間が終わった。");
      return;
    }
    rollWeather();
    const d = turnDates();
    log(`―― 第${state.turn}週（スウェーデン暦 ${d.swedish} の週／グレゴリオ暦 ${d.gregorian} の週）。天候は ${WEATHER_LABEL[state.weather]}。`);
    startPhase("sweden");
  }
}
function endPhase() {
  if (state.over || state.busy) return;
  if (window.OpReplay && OpReplay.active) return;
  advancePhase();
}

/* ================= 判定と終了画面 ================= */
function currentForce(side) {
  return state.units.filter(u => u.side === side).reduce((s, u) => s + (u.alive || u.escaped ? u.str : 0), 0);
}
function judgeLevel(diff) {
  for (const b of SCENARIO.bands) if (diff >= b.min) return b.level;
  return -3;
}
function fallOfAkershus() {
  if (state.over) return;
  state.holder[key(6, 3)] = "sweden";
  log("　アーケシュフース要塞が陥落した！");
  judgeAndEnd("アーケシュフース要塞が陥落した。");
}
function judgeAndEnd(prefix) {
  if (state.over) return;
  applyLossSteps();
  let swe = state.sweVP, dn = state.dnVP;
  const gar = unitById("dn-gar-akershus");
  const fortressFell = !(gar && gar.alive);
  if (fortressFell) swe += SCENARIO.vp.akershusFall;
  // 船団VPは「船団戦力の喪失」として数える：最初の1船団で ±15、
  // 2船団目以降は +5 ずつ（設計表の ±15 の解釈。DESIGN-NOTES に明記）
  const convoySwing = state.convoyLost > 0 ? SCENARIO.vp.convoyLost + (state.convoyLost - 1) * 5 : 0;
  swe -= convoySwing;
  dn += convoySwing;
  const diff = swe - dn;
  const level = judgeLevel(diff);
  state.over = true;
  state.winner = level > 0 ? "sweden" : level < 0 ? "denmark" : "draw";
  state.endLevel = level;
  const pres = SCENARIO.presentation[String(level)];
  state.endTitle = pres.title;
  OpLog.record("end", { winner: state.winner });
  const detail = `（VP スウェーデン ${swe} ― デンマーク＝ノルウェー ${dn}。クリスチャニア占領 ${state.cityWeeks} 週、船団喪失 ${state.convoyLost}、戦力損失 瑞 ${Math.round((1 - currentForce("sweden") / state.initialStr.sweden) * 100)}%／丁 ${Math.round((1 - currentForce("denmark") / state.initialStr.denmark) * 100)}%）`;
  endGame(state.winner, pres.title, `${prefix}${pres.text}${detail}`, {
    band: String(level),
    level: state.player === "sweden" ? level : state.player === "denmark" ? -level : level,
    epilogue: pres.epilogue,
    report: endReport(fortressFell),
  });
}
function endReport(fortressFell) {
  const lines = [];
  const gar = unitById("dn-gar-akershus");
  lines.push(fortressFell ? "アーケシュフース要塞：陥落" : `アーケシュフース要塞：保持（守備隊の戦力 ${gar.str}）`);
  lines.push(`攻城の前進度：${state.siege.progress}／${SCENARIO.siege.breachAt}、守備隊の食糧：${state.siege.food}`);
  lines.push(`クリスチャニアの占領：${state.cityWeeks} 週`);
  const places = Object.keys(state.placeWeeks);
  if (places.length) lines.push(`その他の占領地：${places.map(k => { const [c, r] = k.split(",").map(Number); return `${terrainAt(c, r).name} ${state.placeWeeks[k]}週`; }).join("、")}`);
  lines.push(`スウェーデン輸送船団の喪失：${state.convoyLost} 船団`);
  lines.push(`残存戦力：スウェーデン ${currentForce("sweden")}／${state.initialStr.sweden}、デンマーク＝ノルウェー ${currentForce("denmark")}／${state.initialStr.denmark}`);
  return lines;
}
function endGame(winner, title, text, pres) {
  const eo = document.getElementById("end-overlay");
  if (!eo) return;
  document.getElementById("end-title").textContent = title;
  document.getElementById("end-text").textContent = text;
  const card = eo.querySelector(".card");
  const presEl = document.getElementById("end-pres");
  presEl.innerHTML = "";
  if (card) {
    card.classList.toggle("pres-dark", pres && pres.level < 0);
    card.classList.toggle("pres-bright", pres && pres.level > 0);
  }
  if (pres) {
    if (pres.report && pres.report.length) {
      const rep = document.createElement("div");
      rep.className = "end-pres-report";
      rep.innerHTML = "<h3>戦報</h3>";
      const ul = document.createElement("ul");
      for (const line of pres.report) { const li = document.createElement("li"); li.textContent = line; ul.appendChild(li); }
      rep.appendChild(ul);
      presEl.appendChild(rep);
    }
    if (pres.epilogue) {
      const ep = document.createElement("div");
      ep.className = "end-pres-epilogue";
      ep.innerHTML = "<h3>後日譚</h3>";
      const p = document.createElement("p");
      p.textContent = pres.epilogue;
      ep.appendChild(p);
      presEl.appendChild(ep);
    }
  }
  eo.classList.remove("hidden");
  updateStatus();
}

/* ================= AI（難易度差は判断の質のみ） ================= */
function enemyOf(side) { return side === "sweden" ? "denmark" : "sweden"; }
function landUnits(side) { return state.units.filter(u => u.side === side && onMap(u) && !isNaval(u)); }
function initialLandStr(side) { return SCENARIO.units.filter(d => d.side === side && d.type !== "fleet" && d.type !== "convoy").reduce((s, d) => s + d.str, 0); }
function moveToward(unit, tc, tr, maxSteps) {
  let steps = 0;
  while (unit.mpLeft > 0 && !(unit.col === tc && unit.row === tr) && steps < (maxSteps || 2)) {
    const reach = reachableFrom(unit);
    let bestK = null, bestD = Infinity, bestCost = -1;
    for (const [k, v] of reach) {
      const [c, r] = k.split(",").map(Number);
      const d = hexDistance([c, r], [tc, tr]);
      if (d < bestD || (d === bestD && v.cost > bestCost)) { bestD = d; bestCost = v.cost; bestK = k; }
    }
    if (!bestK) break;
    const cur = hexDistance([unit.col, unit.row], [tc, tr]);
    if (bestD >= cur && steps > 0) break;
    if (!doMove(unit, reach.get(bestK).path)) break;
    steps++;
  }
}
function estimateAttack(attackers, tc, tr) {
  const main = attackers[0];
  const defenders = unitsAt(tc, tr).filter(e => e.side !== main.side && (isNaval(main) ? isNaval(e) : !isNaval(e)));
  if (!defenders.length) return 0;
  let defMul = terrainAt(tc, tr).defMul;
  if (isFortress(tc, tr)) defMul = state.siege.progress >= SCENARIO.siege.breachAt ? SCENARIO.siege.breachDefMul : SCENARIO.siege.preBreachDefMul;
  let atk = 0;
  attackers.forEach((u, i) => { atk += u.str * (i === 0 ? 1 : 0.5) * (u.supply === "low" ? 0.85 : 1); });
  const def = defenders.reduce((s, d) => s + d.str * defMul * (d.supply === "out" ? 0.6 : 1), 0);
  return def > 0 ? atk / def : 0;
}
function supportsFor(unit, tc, tr) {
  return state.units.filter(u => u.side === unit.side && u.id !== unit.id && onMap(u) && !u.acted
    && u.type !== "hq" && u.type !== "convoy" && u.type !== "garrison" && u.supply !== "out"
    && (unit.type === "siege" ? u.type === "siege" : true)
    && hexDistance([u.col, u.row], [tc, tr]) === 1 && isNaval(u) === isNaval(unit)).slice(0, 2);
}
function tryAttack(unit, threshold, targetFilter) {
  if (unit.acted || unit.supply === "out" || unit.type === "hq" || unit.type === "convoy" || unit.type === "garrison") return false;
  let best = null, bestRatio = 0;
  for (const [c, r] of neighbors(unit.col, unit.row)) {
    const foes = unitsAt(c, r).filter(e => e.side !== unit.side && (isNaval(unit) ? isNaval(e) : !isNaval(e)));
    if (!foes.length) continue;
    if (targetFilter && !targetFilter(c, r, foes)) continue;
    if (unit.type === "siege" && !isFortress(c, r)) continue;
    if (unit.type !== "siege" && isFortress(c, r) && unit.side !== "sweden") continue;
    const group = [unit, ...supportsFor(unit, c, r)];
    const ratio = estimateAttack(group, c, r);
    if (ratio > bestRatio) { bestRatio = ratio; best = { group, c, r }; }
  }
  if (best && bestRatio >= threshold) return doAttack(best.group.map(u => u.id), best.c, best.r);
  return false;
}
const AI_THRESHOLD = { A: 1.0, B: 1.25, C: 1.6 };

function runAi(side) {
  if (state.over) return;
  if (side === "sweden") runAiSweden(); else runAiDenmark();
  if (!state.over) endPhase();
}
function runAiSweden() {
  const L = state.aiLevel.sweden;
  const th = AI_THRESHOLD[L];
  // 撤退の判断
  const land = landUnits("sweden");
  const landNow = land.reduce((s, u) => s + u.str, 0);
  const convoysAlive = state.units.filter(u => u.type === "convoy" && u.alive && !u.escaped).length;
  if (!state.withdraw.sweden) {
    if (convoysAlive === 0) state.withdraw.sweden = true;
    else if (state.turn >= 15 && state.siege.progress < 3 && state.holder[key(6, 2)] !== "sweden") state.withdraw.sweden = true;
    else if (landNow < initialLandStr("sweden") * 0.5) state.withdraw.sweden = true;
    if (state.withdraw.sweden) log("　スウェーデン軍は撤退の決断をした。");
  }
  if (state.withdraw.sweden) {
    for (const u of land) {
      if (isEntry(u.col, u.row)) { doExit(u); continue; }
      // 最も近い国境出入口へ
      const entries = [[15, 6], [15, 16], [15, 21]].sort((a, b) => hexDistance([u.col, u.row], a) - hexDistance([u.col, u.row], b));
      moveToward(u, entries[0][0], entries[0][1], 3);
      if (isEntry(u.col, u.row)) doExit(u);
    }
    return;
  }
  // ---- 海上：船団と護衛 ----
  const train = unitById("swe-siege");
  const mossHeld = state.holder[key(6, 13)] === "sweden";
  const convoyTarget = (u) => {
    if (u.carrying) return mossHeld ? [6, 13] : [11, 21];
    // 船団甲はモスが開けばモスに留まり、攻囲軍の補給線を支える
    if (u.id === "swe-convoy-a") return mossHeld ? [6, 13] : [11, 21];
    if (u.id === "swe-convoy-b") return state.holder[key(8, 18)] === "sweden" ? [8, 18] : [11, 21];
    return [11, 21];
  };
  for (const cv of state.units.filter(u => u.type === "convoy" && onMap(u))) {
    const tgt = convoyTarget(cv);
    const tgtKey = key(tgt[0], tgt[1]);
    if (cv.dockedAt === tgtKey) {
      if (cv.carrying && !terrainAt(tgt[0], tgt[1]).anchorage) doDisembark(cv);
      continue;
    }
    if (cv.dockedAt) doUndock(cv);
    const dh = dockHexFor(tgt[0], tgt[1]);
    if (dh) {
      moveToward(cv, dh[0], dh[1], 3);
      if (cv.col === dh[0] && cv.row === dh[1]) {
        doDock(cv);
        if (cv.carrying && !terrainAt(tgt[0], tgt[1]).anchorage) doDisembark(cv);
      }
    }
  }
  const escort = unitById("swe-escort");
  if (escort && onMap(escort)) {
    if (L === "C") moveToward(escort, 4, 12, 2); // フィヨルド口の哨戒（船団から離れる）
    else {
      // A は攻城砲を積んだ船団に、B は手近な船団に付く。
      // 護衛の仕事は船団と同ヘックスにいて盾になること（画面防御）。
      // 不利な相手への積極攻撃は護衛を失わせ逆効果だったため採らない
      // （自走対戦で確認済み。DESIGN-NOTES 参照）。
      const cv = (L === "A" && state.units.find(u => u.type === "convoy" && onMap(u) && u.carrying))
        || state.units.find(u => u.type === "convoy" && onMap(u));
      if (cv) moveToward(escort, cv.col, cv.row, 3);
    }
    tryAttack(escort, th, null);
  }
  // ---- 攻城トレイン ----
  if (train && onMap(train)) {
    const convoyA = unitById("swe-convoy-a");
    if (!train.embarked) {
      if (convoyA && convoyA.dockedAt === key(11, 21) && hexDistance([train.col, train.row], [convoyA.col, convoyA.row]) <= 1) {
        doEmbark(train, convoyA);
      } else if (state.siege.progress > 0 || state.holder[key(6, 2)] === "sweden") {
        moveToward(train, 7, 4, 3); // 陸路で要塞方面へ
      } else {
        moveToward(train, 12, 21, 3); // 停泊地の岸へ
        if (convoyA && convoyA.dockedAt === key(11, 21) && hexDistance([train.col, train.row], [convoyA.col, convoyA.row]) <= 1) doEmbark(train, convoyA);
      }
    }
  }
  // ---- 陸上部隊 ----
  const cityHeld = state.holder[key(6, 2)] === "sweden";
  const fredrikstadHeld = state.holder[key(8, 18)] === "sweden";
  // 支隊：セーデルマンランド連隊はフレドリクスタを取って補給港を開く
  const sod = unitById("swe-sod");
  if (sod && onMap(sod) && !fredrikstadHeld) {
    if (sod.supply === "out") doForage(sod);
    if (!tryAttack(sod, th, (c, r) => !isFortress(c, r))) {
      moveToward(sod, 8, 18, 3);
      tryAttack(sod, th, (c, r) => !isFortress(c, r));
    }
  }
  // 支隊：ウップランド連隊はモスを取ってフィヨルドの補給港を開き、
  // 要塞が落ちるまでモスの守備に残る（港は守備ユニットがいないと
  // 補給源として働かない。攻囲軍の生命線である）。
  const upland = unitById("swe-upland");
  const garAkershus = unitById("dn-gar-akershus");
  const mossDuty = upland && onMap(upland) && garAkershus && garAkershus.alive && (fredrikstadHeld || state.turn >= 4);
  if (mossDuty) {
    if (upland.supply === "out") doForage(upland);
    if (!mossHeld || !(upland.col === 6 && upland.row === 13)) {
      if (!tryAttack(upland, th, (c, r) => !isFortress(c, r))) {
        moveToward(upland, 6, 13, 3);
        tryAttack(upland, th, (c, r) => !isFortress(c, r));
      }
    }
  }
  // 攻囲配置：都市そのものも要塞隣接ヘックスであり、占領VPと包囲の要になる
  const siegeSpots = [[6, 2], [7, 3], [7, 4], [6, 4], [7, 2]];
  let spotIdx = 0;
  const mains = ["swe-guard-inf", "swe-vg-inf", "swe-art", "swe-guard-cav", "swe-vg-cav"];
  if (!mossDuty && upland && onMap(upland)) mains.splice(1, 0, "swe-upland");
  if (fredrikstadHeld && sod && onMap(sod)) mains.splice(3, 0, "swe-sod");
  const assault = (u) => {
    if (state.siege.progress < SCENARIO.siege.breachAt || L === "C") return false;
    return tryAttack(u, L === "A" ? 0.9 : 1.05, (c, r) => isFortress(c, r));
  };
  for (const id of mains) {
    const u = unitById(id);
    if (!u || !onMap(u)) continue;
    if (u.supply === "out") { doForage(u); }
    if (u.type === "cav") {
      // 騎兵はデンマーク野戦軍への牽制
      if (tryAttack(u, th, (c, r, foes) => !isFortress(c, r))) continue;
      const foe = landUnits("denmark").filter(e => e.type !== "garrison")
        .sort((a, b) => hexDistance([u.col, u.row], [a.col, a.row]) - hexDistance([u.col, u.row], [b.col, b.row]))[0];
      if (foe && hexDistance([u.col, u.row], [foe.col, foe.row]) > 2) moveToward(u, foe.col, foe.row, 2);
      tryAttack(u, th, (c, r) => !isFortress(c, r));
      continue;
    }
    // 持ち場は部隊ごとに固定する（都市→対壕の順）。自分の持ち場に着くまでは
    // 他の持ち場に腰を落ち着けない。
    const spot = siegeSpots[Math.min(spotIdx++, siegeSpots.length - 1)];
    if (u.col === spot[0] && u.row === spot[1]) {
      assault(u); // 突破口が開けば強襲、それ以外は持ち場を守る
      continue;
    }
    if (unitsAt(spot[0], spot[1]).some(e => e.side === "denmark")) {
      if (hexDistance([u.col, u.row], spot) > 1) moveToward(u, spot[0], spot[1], 3);
      tryAttack(u, th, (c, r) => c === spot[0] && r === spot[1]);
    } else {
      moveToward(u, spot[0], spot[1], 3);
    }
    if (u.col === spot[0] && u.row === spot[1]) assault(u);
  }
  // 北方別働隊：ハルデン経由でクリスチャニア東方へ
  for (const id of ["swe-helsing", "swe-jamt-cav"]) {
    const u = unitById(id);
    if (!u || !onMap(u)) continue;
    if (u.supply === "out") doForage(u);
    if (tryAttack(u, th, (c, r) => !isFortress(c, r))) continue;
    const tgt = state.holder[key(12, 17)] !== "sweden" ? [12, 17] : [8, 3];
    moveToward(u, tgt[0], tgt[1], 3);
    tryAttack(u, th, (c, r) => !isFortress(c, r));
  }
  // ボーフスレーン連隊：当初は停泊地の守り、フレドリクスタが落ちればその守備、
  // 攻城トレインが発った後は主力へ合流する
  const bohus = unitById("swe-bohus");
  if (bohus && onMap(bohus)) {
    if (bohus.supply === "out") doForage(bohus);
    const trainGone = !train || train.embarked || !train.alive || hexDistance([train.col, train.row], [12, 21]) > 3;
    if (fredrikstadHeld && !(bohus.col === 8 && bohus.row === 18)) {
      moveToward(bohus, 8, 18, 3); // 占領港の守備（補給源の有効化と占領VPに要る）
    } else if (trainGone && state.turn > 3 && !fredrikstadHeld) {
      moveToward(bohus, 8, 18, 3);
      tryAttack(bohus, th, (c, r) => !isFortress(c, r));
    } else if (!trainGone) moveToward(bohus, 12, 21, 2);
    // フレドリクスタ守備についた後は持ち場を離れない
  }
  // 司令部は主力の近くへ
  const hq = unitById("swe-hq");
  if (hq && onMap(hq)) {
    const lead = unitById("swe-guard-inf");
    if (lead && onMap(lead)) moveToward(hq, lead.col, lead.row, 3);
  }
}
function runAiDenmark() {
  const L = state.aiLevel.denmark;
  const th = AI_THRESHOLD[L] + 0.3; // 守りが本分：野戦の攻撃には慎重になる
  // ---- トーデンショル戦隊：入港中の船団への襲撃（デュネキーレンの再現） ----
  const fleetB = unitById("dn-fleet-a");
  if (fleetB && onMap(fleetB)) {
    const docked = state.units.filter(u => u.type === "convoy" && onMap(u) && u.dockedAt);
    let target = null;
    if (docked.length && state.turn >= (fleetB.raidCool || 0)) {
      const sorted = docked.slice().sort((a, b) => hexDistance([fleetB.col, fleetB.row], [a.col, a.row]) - hexDistance([fleetB.col, fleetB.row], [b.col, b.row]));
      target = (L === "A" && docked.find(u => u.carrying)) || sorted[0];
      if (L === "C" && unitsAt(target.col, target.row).some(u => u.id === "swe-escort")) target = null;
      if (L === "A" && state.weather === "storm") target = null; // 嵐の日は襲わない
    }
    if (target) {
      moveToward(fleetB, target.col, target.row, 3);
      if (hexDistance([fleetB.col, fleetB.row], [target.col, target.row]) === 1) {
        tryAttack(fleetB, 0.1, (c, r) => c === target.col && r === target.row);
      }
    } else {
      moveToward(fleetB, 8, 19, 2); // 沿岸の哨戒
      tryAttack(fleetB, th, null);
    }
  }
  // ---- フィヨルド戦隊：フィヨルドの守り ----
  const fleetA = unitById("dn-fleet-b");
  if (fleetA && onMap(fleetA)) {
    const intruder = state.units.find(u => u.id === "swe-escort" && onMap(u) && seaZone(u.col, u.row) === "oslo");
    if (intruder) {
      moveToward(fleetA, intruder.col, intruder.row, 3);
      tryAttack(fleetA, th, null);
    } else moveToward(fleetA, 5, 4, 2);
  }
  // ---- 野戦軍 ----
  const army = ["dn-inf-a", "dn-inf-b", "dn-cav", "dn-art"].map(unitById).filter(u => u && onMap(u));
  const swe = landUnits("sweden");
  if (swe.length && army.length) {
    const centroid = [Math.round(swe.reduce((s, u) => s + u.col, 0) / swe.length), Math.round(swe.reduce((s, u) => s + u.row, 0) / swe.length)];
    const siegeOn = state.siege.progress > 0 || neighbors(6, 3).some(([c, r]) => unitsAt(c, r).some(u => u.side === "sweden" && !isNaval(u)));
    for (const u of army) {
      if (u.supply === "out") doForage(u);
      const myLocal = landUnits("denmark").filter(e => hexDistance([e.col, e.row], [u.col, u.row]) <= 2).reduce((s, e) => s + e.str, 0);
      const foeLocal = swe.filter(e => hexDistance([e.col, e.row], [u.col, u.row]) <= 2).reduce((s, e) => s + e.str, 0);
      if (foeLocal > myLocal * 1.6) {
        moveToward(u, 6, 4, 3); // 要塞・都市の側へ退く
        continue;
      }
      if (tryAttack(u, th, (c, r) => !isFortress(c, r))) continue;
      if (siegeOn) {
        // 攻囲軍へ圧力をかける（救援の圧力）。ただし野戦軍が半減していたら
        // 要塞・都市の側で持ちこたえる。
        const dnFieldLeft = landUnits("denmark").filter(e => e.type !== "garrison").reduce((s, e) => s + e.str, 0);
        const besieger = swe.filter(e => neighbors(6, 3).some(([c, r]) => c === e.col && r === e.row))
          .sort((a, b) => hexDistance([u.col, u.row], [a.col, a.row]) - hexDistance([u.col, u.row], [b.col, b.row]))[0];
        if (besieger && dnFieldLeft >= initialLandStr("denmark") * 0.5 && hexDistance([u.col, u.row], [besieger.col, besieger.row]) > 2) moveToward(u, besieger.col, besieger.row, 2);
        tryAttack(u, th, (c, r) => !isFortress(c, r));
      } else if (hexDistance([u.col, u.row], centroid) > 3) {
        moveToward(u, centroid[0], centroid[1], 2);
        tryAttack(u, th, (c, r) => !isFortress(c, r));
      }
    }
    // 都市の防衛：スウェーデン軍が迫れば歩兵を市街へ
    const cityThreat = swe.some(u => hexDistance([u.col, u.row], [6, 2]) <= 2);
    const cityGuard = unitsAt(6, 2).some(u => u.side === "denmark" && !isNaval(u));
    if (cityThreat && !cityGuard && state.holder[key(6, 2)] === "denmark") {
      const inf = army.find(u => u.type === "inf" && u.mpLeft > 0);
      if (inf) moveToward(inf, 6, 2, 2);
    }
  }
  const hq = unitById("dn-hq");
  if (hq && onMap(hq)) {
    const lead = unitById("dn-inf-a");
    if (lead && onMap(lead)) moveToward(hq, lead.col, lead.row, 3);
  }
}

/* ================= 描画 ================= */
const view = { scale: 1, ox: 0, oy: 0, fit: true };
const SIDE_COLOR = { sweden: "#26548f", denmark: "#a33327" };
const SIDE_LABEL = { sweden: "スウェーデン軍", denmark: "デンマーク＝ノルウェー軍" };
const TYPE_LABEL = { inf: "歩兵連隊", cav: "騎兵連隊", art: "野戦砲兵隊", siege: "攻城砲兵隊", hq: "司令部", garrison: "守備隊", fleet: "戦隊", convoy: "輸送船団" };
const SUPPLY_LABEL = { ok: "補給あり", low: "補給不足", out: "補給切れ" };
const SUPPLY_DOT = { ok: "#3f9e4d", low: "#d9a41c", out: "#c22f22" };

function draw() {
  const cv = document.getElementById("map");
  if (!cv || !state) return;
  const ctx = cv.getContext("2d");
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, cv.width, cv.height);
  ctx.fillStyle = "#e8e2cf";
  ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.setTransform(view.scale, 0, 0, view.scale, view.ox, view.oy);
  const s = HEX.size;
  // ヘックス
  for (let r = 0; r < SCENARIO.rows; r++) for (let c = 0; c < SCENARIO.cols; c++) {
    const { x, y } = hexCenter(c, r);
    const t = terrainAt(c, r);
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = Math.PI / 180 * (60 * i - 30);
      const px = x + s * Math.cos(a), py = y + s * Math.sin(a);
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = t.color;
    if (t.sea && seaZone(c, r) === "oslo") ctx.fillStyle = "#8fb0c7";
    ctx.fill();
    ctx.strokeStyle = "rgba(90,80,55,0.35)";
    ctx.lineWidth = 1;
    ctx.stroke();
    const ch = SCENARIO.map[r][c];
    ctx.fillStyle = "rgba(60,50,30,0.75)";
    ctx.font = "11px sans-serif";
    ctx.textAlign = "center";
    if (ch === "C") { ctx.font = "13px sans-serif"; ctx.fillText("城", x, y - 12); }
    else if (ch === "F") { ctx.font = "13px sans-serif"; ctx.fillText("塞", x, y - 12); }
    else if (ch === "P") ctx.fillText("港", x, y - 12);
    else if (ch === "T") ctx.fillText("町", x, y - 12);
    else if (ch === "M") ctx.fillText("▲", x, y - 10);
  }
  // 街道（道路系ヘックス同士を結ぶ）
  const roadish = (c, r) => ["r", "B", "C", "P", "T", "F"].includes(SCENARIO.map[r][c]);
  ctx.strokeStyle = "rgba(146,118,66,0.8)";
  ctx.lineWidth = 3;
  for (let r = 0; r < SCENARIO.rows; r++) for (let c = 0; c < SCENARIO.cols; c++) {
    if (!roadish(c, r)) continue;
    const a = hexCenter(c, r);
    for (const [nc, nr] of neighbors(c, r)) {
      if (!roadish(nc, nr) || (nc < c && nr === r) || nr < r) continue;
      const b = hexCenter(nc, nr);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
  }
  // 移動可能ヘックス
  if (state.selected && state.reachable) {
    ctx.fillStyle = "rgba(230,140,40,0.35)";
    for (const k of state.reachable.keys()) {
      const [c, r] = k.split(",").map(Number);
      const { x, y } = hexCenter(c, r);
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = Math.PI / 180 * (60 * i - 30);
        const px = x + s * Math.cos(a), py = y + s * Math.sin(a);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath(); ctx.fill();
    }
  }
  // 地名ラベル
  ctx.fillStyle = "rgba(43,36,24,0.85)";
  ctx.textAlign = "center";
  for (const lb of SCENARIO.labels) {
    const { x, y } = hexCenter(lb.col, lb.row);
    ctx.font = `${lb.size}px "Hiragino Mincho ProN", serif`;
    ctx.fillText(lb.text, x, y + 20);
  }
  // 攻城の前進度（要塞の上に細い帯で表示）
  if (state.siege) {
    const { x, y } = hexCenter(6, 3);
    ctx.fillStyle = "rgba(30,25,18,0.7)";
    ctx.fillRect(x - 22, y - 24, 44, 5);
    ctx.fillStyle = "#d9a41c";
    ctx.fillRect(x - 22, y - 24, 44 * Math.min(1, state.siege.progress / SCENARIO.siege.breachAt), 5);
  }
  // ユニット
  const byHex = new Map();
  for (const u of state.units) {
    if (!onMap(u)) continue;
    const k = key(u.col, u.row);
    if (!byHex.has(k)) byHex.set(k, []);
    byHex.get(k).push(u);
  }
  for (const [k, us] of byHex) {
    us.forEach((u, i) => {
      const { x, y } = hexCenter(u.col, u.row);
      const ox = (i % 2) * 10 - 5, oy = Math.floor(i / 2) * 9 - 4;
      ctx.fillStyle = SIDE_COLOR[u.side];
      ctx.strokeStyle = state.selected === u ? "#ffb400" : "rgba(20,16,8,0.8)";
      ctx.lineWidth = state.selected === u ? 3 : 1.5;
      const w = 30, h = 20;
      ctx.beginPath();
      ctx.roundRect(x - w / 2 + ox, y - h / 2 + oy, w, h, 3);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#fff";
      ctx.font = "bold 11px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(`${u.short}${u.str}`, x + ox, y + 4 + oy);
      if (!isNaval(u)) {
        ctx.fillStyle = SUPPLY_DOT[u.supply] || "#888";
        ctx.beginPath();
        ctx.arc(x + w / 2 + ox - 3, y - h / 2 + oy + 3, 3, 0, Math.PI * 2);
        ctx.fill();
      }
      if (u.type === "convoy" && u.dockedAt) {
        ctx.fillStyle = "#22344a";
        ctx.font = "9px sans-serif";
        ctx.fillText("停泊", x + ox, y + 15 + oy);
      }
      if (u.type === "convoy" && u.carrying) {
        ctx.fillStyle = "#22344a";
        ctx.font = "9px sans-serif";
        ctx.fillText("攻城砲積載", x + ox, y - 13 + oy);
      }
    });
  }
}

/* ================= 状態表示・ユニット情報 ================= */
function updateStatus() {
  if (!state || !state.started) return;
  const d = turnDates();
  const w = weatherEntry();
  document.getElementById("turn-info").textContent = `第${state.turn}週／全${SCENARIO.maxTurns}週`;
  document.getElementById("phase-info").textContent = state.over ? "戦役終了"
    : `${SIDE_LABEL[state.phase]}の番${state.player !== state.phase ? "（AI）" : ""}`;
  document.getElementById("weather-info").textContent =
    `${w.label}・${WEATHER_LABEL[state.weather]}（瑞暦 ${d.swedish} の週／グレゴリオ暦 ${d.gregorian} の週）`;
  document.getElementById("morale-info").textContent = `勝利点 瑞 ${state.sweVP} ― 丁 ${state.dnVP}（船団喪失 ${state.convoyLost}）`;
  const outS = landUnits("sweden").filter(u => u.supply === "out").length;
  const outD = landUnits("denmark").filter(u => u.supply === "out").length;
  document.getElementById("bridge-info").textContent =
    `攻城 前進度 ${state.siege.progress}／${SCENARIO.siege.breachAt}・食糧 ${state.siege.food}${state.siege.encircled ? "・包囲成立" : ""}／補給切れ 瑞${outS} 丁${outD}`;
}
function showUnitInfo(u) {
  const el = document.getElementById("unit-detail");
  const act = document.getElementById("unit-actions");
  act.innerHTML = "";
  if (!u) {
    el.textContent = "ユニットをタップすると情報が表示されます。遊び方は「ヘルプ」から開けます。";
    return;
  }
  const lines = [
    `${u.name}（${SIDE_LABEL[u.side]}・${TYPE_LABEL[u.type]}）`,
    `戦力 ${u.str}／${u.maxStr}　移動力 ${u.mpLeft}／${u.mp}`,
    isNaval(u) ? (u.type === "convoy" ? (u.dockedAt ? `状態：入港・荷揚げ中（${u.dockedAt}）` : "状態：航行中") : `海域：${SCENARIO.seaZones[seaZone(u.col, u.row)]}`)
      : `補給：${SUPPLY_LABEL[u.supply]}${u.foraged ? "（現地徴発で凌いでいる）" : ""}`,
  ];
  if (u.type === "hq") lines.push(`指揮範囲：${u.cmd}ヘックス（表示のみ。作戦級0.11では指揮範囲外のペナルティは未実装＝要確認）`);
  if (u.type === "convoy" && u.carrying) lines.push(`積荷：${unitById(u.carrying)?.name || ""}`);
  if (u.embarked) lines.push("状態：船団に積載中");
  el.innerHTML = lines.map(t => `<span>${t}</span>`).join("<br>");
  // 行動ボタン
  const mine = state.player === u.side && state.phase === u.side && !state.over && !(window.OpReplay && OpReplay.active);
  if (!mine || !onMap(u)) return;
  const addBtn = (label, fn) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.addEventListener("click", () => { fn(); showUnitInfo(u); });
    act.appendChild(b);
  };
  if (u.type === "convoy" && !u.dockedAt && portAtDock(u)) addBtn("入港・荷揚げ", () => doDock(u));
  if (u.type === "convoy" && u.dockedAt) addBtn("出港", () => doUndock(u));
  if (u.type === "convoy" && u.carrying && u.dockedAt) addBtn("攻城砲を陸揚げ", () => doDisembark(u));
  if (u.type === "siege" && !u.embarked) {
    const cv = state.units.find(x => x.type === "convoy" && x.side === u.side && onMap(x) && x.dockedAt && !x.carrying
      && (hexDistance([u.col, u.row], [x.col, x.row]) <= 1 || key(u.col, u.row) === x.dockedAt));
    if (cv) addBtn("船団に積載", () => doEmbark(u, cv));
  }
  if (!isNaval(u) && u.supply === "out" && !u.foraged) addBtn("現地徴発", () => doForage(u));
  if (u.side === "sweden" && !isNaval(u) && isEntry(u.col, u.row)) addBtn("国境から離脱（撤退）", () => doExit(u));
}
function selectUnit(u) {
  state.selected = u;
  state.reachable = u && state.player === u.side && state.phase === u.side ? reachableFrom(u) : new Map();
  showUnitInfo(u);
  draw();
}

/* ================= 入力 ================= */
function pixelToHex(px, py) {
  let best = null, bestD = Infinity;
  for (let r = 0; r < SCENARIO.rows; r++) for (let c = 0; c < SCENARIO.cols; c++) {
    const { x, y } = hexCenter(c, r);
    const d = (x - px) ** 2 + (y - py) ** 2;
    if (d < bestD) { bestD = d; best = [c, r]; }
  }
  return best;
}
function onMapClick(ev) {
  if (!state || !state.started || state.over || state.busy) return;
  if (window.OpReplay && OpReplay.active) return;
  if (state.player !== state.phase) return;
  const cv = document.getElementById("map");
  const rect = cv.getBoundingClientRect();
  const px = (ev.clientX - rect.left) * (cv.width / rect.width);
  const py = (ev.clientY - rect.top) * (cv.height / rect.height);
  const hx = (px - view.ox) / view.scale, hy = (py - view.oy) / view.scale;
  const [c, r] = pixelToHex(hx, hy);
  const sel = state.selected;
  if (sel && state.reachable.has(key(c, r))) {
    doMove(sel, state.reachable.get(key(c, r)).path);
    selectUnit(sel);
    return;
  }
  const foes = unitsAt(c, r).filter(e => e.side !== state.player);
  if (sel && foes.length && hexDistance([sel.col, sel.row], [c, r]) === 1) {
    const group = [sel, ...supportsFor(sel, c, r)];
    if (doAttack(group.map(u => u.id), c, r)) { selectUnit(sel); return; }
  }
  const mine = unitsAt(c, r).filter(e => e.side === state.player);
  selectUnit(mine[0] || null);
}
// 手動表示中の倍率・位置を、盤面が画面から失われない範囲に締め直す
function clampView() {
  const cv = document.getElementById("map");
  if (!cv || !cv.width || !cv.height) return;
  const w = WORLD_W * view.scale, h = WORLD_H * view.scale;
  view.ox = w <= cv.width ? (cv.width - w) / 2 : Math.min(0, Math.max(cv.width - w, view.ox));
  view.oy = h <= cv.height ? (cv.height - h) / 2 : Math.min(0, Math.max(cv.height - h, view.oy));
}
// フィット表示：盤面全体が等倍のままキャンバスに収まる倍率・位置にする
function fitView() {
  const cv = document.getElementById("map");
  if (!cv || !cv.width || !cv.height) return;
  view.fit = true;
  view.scale = Math.min(cv.width / WORLD_W, cv.height / WORLD_H);
  view.ox = (cv.width - WORLD_W * view.scale) / 2;
  view.oy = (cv.height - WORLD_H * view.scale) / 2;
  draw();
}
// キャンバスの backing store を #map-area の実寸（× devicePixelRatio、
// 上限2・下限1）に合わせる。共通CSS（shared/css/common.css）が canvas を
// 領域いっぱいに広げるため、backing store を追従させないと縦横別々に
// 引き伸ばされてヘックスが歪む（0.11 の不具合、0.12 で修正。戦術級
// エンジンの resizeMapCanvas と同じ考え方）。フィット中なら再フィットし、
// 手動表示中なら倍率・位置を保ったまま範囲だけ締め直す。
function resizeMapCanvas() {
  const area = document.getElementById("map-area");
  const cv = document.getElementById("map");
  if (!area || !cv || !area.getBoundingClientRect) return;
  const rect = area.getBoundingClientRect();
  const w = Math.floor(rect.width), h = Math.floor(rect.height);
  if (!w || !h) return;
  const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
  const bw = Math.round(w * dpr), bh = Math.round(h * dpr);
  if (cv.width !== bw) cv.width = bw;
  if (cv.height !== bh) cv.height = bh;
  if (view.fit) fitView();
  else { clampView(); draw(); }
}
function boot() {
  // 開始オーバーレイの背後に盤面を見せるための仮状態
  state = {
    turn: 1, phase: "sweden", player: "sweden", aiLevel: { sweden: "B", denmark: "B" },
    weather: "clear", units: buildUnits(), hearts: {}, holder: {}, placeWeeks: {}, cityWeeks: 0,
    sweVP: 0, dnVP: 0, siege: { progress: 0, food: SCENARIO.siege.foodStart, encircled: false },
    convoyLost: 0, lossSteps: { sweden: 0, denmark: 0 }, initialStr: { sweden: 0, denmark: 0 },
    winner: null, endTitle: null, endLevel: null, over: false, selected: null, reachable: new Map(),
    log: [], started: false, withdraw: { sweden: false },
  };
  for (let r = 0; r < SCENARIO.rows; r++) for (let c = 0; c < SCENARIO.cols; c++) {
    if (isPlace(c, r) || isFortress(c, r)) state.holder[key(c, r)] = "denmark";
  }
  resizeMapCanvas();
  draw();
  const cv = document.getElementById("map");
  window.addEventListener("resize", resizeMapCanvas);
  const mapAreaEl = document.getElementById("map-area");
  if (mapAreaEl && window.ResizeObserver) new ResizeObserver(() => resizeMapCanvas()).observe(mapAreaEl);
  cv.addEventListener("click", onMapClick);
  let drag = null;
  cv.addEventListener("pointerdown", (ev) => {
    const rect = cv.getBoundingClientRect();
    drag = {
      x: ev.clientX, y: ev.clientY, ox: view.ox, oy: view.oy, moved: false,
      kx: rect.width ? cv.width / rect.width : 1, ky: rect.height ? cv.height / rect.height : 1,
    };
  });
  cv.addEventListener("pointermove", (ev) => {
    if (!drag) return;
    if (Math.abs(ev.clientX - drag.x) + Math.abs(ev.clientY - drag.y) > 6) drag.moved = true;
    if (drag.moved) {
      view.fit = false;
      view.ox = drag.ox + (ev.clientX - drag.x) * drag.kx;
      view.oy = drag.oy + (ev.clientY - drag.y) * drag.ky;
      clampView(); draw();
    }
  });
  cv.addEventListener("pointerup", () => { setTimeout(() => { drag = null; }, 0); });
  cv.addEventListener("wheel", (ev) => {
    ev.preventDefault();
    view.fit = false;
    view.scale = Math.max(0.2, Math.min(6, view.scale * (ev.deltaY < 0 ? 1.1 : 0.9)));
    clampView(); draw();
  }, { passive: false });
  document.getElementById("zoom-in").addEventListener("click", () => { view.fit = false; view.scale = Math.min(6, view.scale * 1.2); clampView(); draw(); });
  document.getElementById("zoom-out").addEventListener("click", () => { view.fit = false; view.scale = Math.max(0.2, view.scale / 1.2); clampView(); draw(); });
  document.getElementById("zoom-fit").addEventListener("click", fitView);
  document.getElementById("end-phase").addEventListener("click", () => { if (state.started) endPhase(); });
  document.getElementById("start-game").addEventListener("click", () => {
    document.getElementById("start-overlay").style.display = "none";
    initGame();
  });
  document.getElementById("again").addEventListener("click", () => {
    document.getElementById("end-overlay").classList.add("hidden");
    initGame();
  });
  document.getElementById("restart").addEventListener("click", () => {
    document.getElementById("end-overlay").classList.add("hidden");
    document.getElementById("start-overlay").style.display = "";
  });
  document.getElementById("declare-withdrawal").addEventListener("click", () => {
    if (state.started && state.player === "sweden" && state.phase === "sweden") doDeclareWithdrawal();
  });
  for (const [btn, panel] of [["toggle-legend", "legend"], ["toggle-log", "log-wrap"], ["toggle-help", "help-panel"], ["toggle-unit", "unit-info"]]) {
    const b = document.getElementById(btn);
    if (b) b.addEventListener("click", () => {
      const p = document.getElementById(panel);
      if (p) p.classList.toggle("hidden-panel");
    });
  }
  for (const [btn, panel] of [["unit-close", "unit-info"], ["legend-close", "legend"], ["log-close", "log-wrap"], ["help-close", "help-panel"]]) {
    const b = document.getElementById(btn);
    if (b) b.addEventListener("click", () => { const p = document.getElementById(panel); if (p) p.classList.add("hidden-panel"); });
  }
  document.addEventListener("keydown", (ev) => {
    if (ev.code === "Space" && state.started && !state.over) { ev.preventDefault(); endPhase(); }
  });
  if (window.OpReplay && OpReplay.mount) OpReplay.mount();
}
document.addEventListener("DOMContentLoaded", boot);
