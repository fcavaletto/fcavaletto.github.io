'use strict';

const math = require('./cliff-math.js');

let failed = 0;

function assert(cond, message) {
  if (!cond) {
    failed += 1;
    console.error('FAIL:', message);
  }
}

function close(a, b, tol, message) {
  const ok = Math.abs(a - b) <= tol;
  if (!ok) {
    failed += 1;
    console.error(`FAIL: ${message} (got ${a}, expected ${b}, tol ${tol})`);
  }
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function brute(p, x, n) {
  const q = 1 - p;
  const times = new Map();
  const pos = new Map();
  function rec(step, position, prob, fallTime) {
    if (prob === 0) return;
    if (step === n) {
      if (fallTime != null) {
        pos.set(0, (pos.get(0) || 0) + prob);
        times.set(fallTime, (times.get(fallTime) || 0) + prob);
      } else {
        pos.set(position, (pos.get(position) || 0) + prob);
      }
      return;
    }
    if (fallTime != null) {
      rec(step + 1, 0, prob, fallTime);
      return;
    }
    const down = position - 1;
    if (down <= 0) rec(step + 1, 0, prob * p, step + 1);
    else rec(step + 1, down, prob * p, null);
    rec(step + 1, position + 1, prob * q, null);
  }
  rec(0, x, 1, null);
  let fall = 0;
  for (const value of times.values()) fall += value;
  return { times, pos, fall };
}

/* Known eventual values. */
assert(math.eventualFall(0.5, 1) === 1, 'fair x=1');
assert(math.eventualFall(0.5, 2) === 1, 'fair x=2');
assert(math.eventualFall(0.5, 30) === 1, 'fair x=30');
assert(math.eventualFall(1, 1) === 1, 'p=1 x=1');
assert(math.eventualFall(1, 8) === 1, 'p=1 x=8');
assert(math.eventualFall(0, 1) === 0, 'p=0 x=1');
assert(math.eventualFall(0, 6) === 0, 'p=0 x=6');
close(math.eventualFall(1 / 3, 1), 1 / 2, 1e-12, 'p=1/3 x=1');
close(math.eventualFall(1 / 3, 2), 1 / 4, 1e-12, 'p=1/3 x=2');
close(math.eventualFall(1 / 3, 3), 1 / 8, 1e-12, 'p=1/3 x=3');
close(math.eventualFall(0.2, 1), 0.25, 1e-12, 'p=0.2 x=1 is (1/4)');
assert(math.eventualFall(0.7, 5) === 1, 'drift toward is certain');

/* Means. */
assert(math.meanTime(0.5, 4).kind === 'infinite', 'fair mean infinite');
assert(math.meanTime(0.5, 4).value === Infinity, 'fair mean value');
close(math.meanTime(1, 6).value, 6, 1e-12, 'p=1 mean is x');
close(math.meanTime(0.75, 5).value, 5 / (1.5 - 1), 1e-12, 'p=3/4 mean');
close(math.meanTime(1 / 3, 1).value, 3, 1e-12, 'p=1/3 x=1 conditional mean');
close(math.meanTime(1 / 3, 2).value, 6, 1e-12, 'p=1/3 x=2 conditional mean');
assert(math.meanTime(1 / 3, 2).kind === 'conditional', 'away mean is conditional');
assert(math.meanTime(0, 3).kind === 'never', 'p=0 never');

/* Hand-checked first-passage values. */
{
  const a = math.firstPassage(0.5, 1, 1);
  close(a.total, 0.5, 1e-12, 'x=1 n=1 fair');
  const b = math.firstPassage(0.5, 1, 3);
  close(b.total, 0.625, 1e-12, 'x=1 n=3 fair is 5/8');
  close(b.points.find((pt) => pt.t === 3).prob, 0.125, 1e-12, 'passage at 3');
  const c = math.firstPassage(0.5, 2, 2);
  close(c.total, 0.25, 1e-12, 'x=2 n=2 fair');
  const d = math.firstPassage(0.5, 2, 4);
  close(d.total, 0.375, 1e-12, 'x=2 n=4 fair');
  const e = math.firstPassage(1 / 3, 1, 3);
  close(e.points.find((pt) => pt.t === 1).prob, 1 / 3, 1e-12, 'p=1/3 fall at 1');
  close(e.points.find((pt) => pt.t === 3).prob, 2 / 27, 1e-12, 'p=1/3 fall at 3');
  const f = math.firstPassage(0.3, 4, 3);
  close(f.total, 0, 1e-15, 'n < x cannot fall');
  const g = math.firstPassage(1, 5, 9);
  close(g.total, 1, 1e-15, 'p=1 falls at x');
  close(g.meanGiven, 5, 1e-15, 'p=1 mean given');
  const h = math.firstPassage(0, 3, 10);
  close(h.total, 0, 1e-15, 'p=0 never within n');
}

/* Brute-force paths against the closed form and the position DP. */
const bruteCases = [];
for (const p of [0, 0.2, 1 / 3, 0.5, 0.7, 1]) {
  for (const x of [1, 2, 3, 4]) {
    for (const n of [1, 2, 5, 8, 11]) bruteCases.push([p, x, n]);
  }
}

for (const [p, x, n] of bruteCases) {
  const truth = brute(p, x, n);
  const fp = math.firstPassage(p, x, n);
  const dist = math.distribution(p, x, n);
  close(fp.total, truth.fall, 1e-9, `passage total p=${p} x=${x} n=${n}`);
  close(dist.fallen, truth.fall, 1e-9, `dp fallen p=${p} x=${x} n=${n}`);
  const seen = new Set();
  for (const [y, prob] of truth.pos) {
    seen.add(y);
    if (y === 0) continue;
    const got = dist.at.find((row) => row.y === y);
    close(got ? got.prob : 0, prob, 1e-9, `pos p=${p} x=${x} n=${n} y=${y}`);
  }
  for (const row of dist.at) {
    if (!seen.has(row.y)) close(row.prob, 0, 1e-9, `extra pos y=${row.y}`);
  }
  let moment = 0;
  for (const point of fp.points) {
    const truthP = truth.times.get(point.t) || 0;
    close(point.prob, truthP, 1e-9, `time p=${p} x=${x} n=${n} t=${point.t}`);
    moment += point.t * point.prob;
  }
  if (fp.total > 0) close(fp.meanGiven, moment / fp.total, 1e-9, `mean given p=${p} x=${x} n=${n}`);
}

/* Partial sums approach the known means, and fair partial expectations grow. */
{
  const toward = math.firstPassage(0.7, 5, 400);
  close(toward.total, 1, 1e-9, 'p=0.7 absorbed by 400');
  close(toward.meanGiven, 5 / 0.4, 1e-6, 'p=0.7 mean matches x/(2p-1)');

  const away = math.firstPassage(1 / 3, 2, 500);
  close(away.total, 0.25, 1e-6, 'p=1/3 x=2 absorbed mass by 500');
  close(away.meanGiven, 6, 1e-3, 'p=1/3 x=2 conditional mean');

  const fairShort = math.firstPassage(0.5, 1, 21);
  const fairLong = math.firstPassage(0.5, 1, 201);
  let shortM = 0;
  let longM = 0;
  for (const point of fairShort.points) shortM += point.t * point.prob;
  for (const point of fairLong.points) longM += point.t * point.prob;
  assert(longM > shortM + 1, 'fair partial expectation grows');
  assert(fairLong.total < 1, 'fair finite horizon is short of 1');
}

/* Simulation matches exact finite-n probabilities, including the known edges. */
function checkSim(p, x, steps, count, seed, tol, label) {
  const exact = math.firstPassage(p, x, steps).total;
  const sim = math.simulate({
    p, x, steps, count, rng: mulberry32(seed), pathCount: 0
  });
  close(sim.fallRate, exact, tol, label || `sim p=${p} x=${x} n=${steps}`);
  const dist = math.distribution(p, x, steps);
  const bins = new Map();
  for (const finalPos of sim.finals) bins.set(finalPos, (bins.get(finalPos) || 0) + 1);
  const se = Math.sqrt(0.25 / count);
  for (const [y, hits] of bins) {
    const emp = hits / count;
    let theory = 0;
    if (y === 0) theory = dist.fallen;
    else {
      const row = dist.at.find((item) => item.y === y);
      theory = row ? row.prob : 0;
    }
    if (Math.abs(emp - theory) > Math.max(0.02, 6 * se)) {
      failed += 1;
      console.error(`FAIL: position sim ${label} y=${y} emp ${emp} theory ${theory}`);
    }
  }
}

checkSim(1, 4, 10, 200, 1, 0, 'p=1 simulation is certain');
checkSim(0, 4, 10, 200, 2, 0, 'p=0 simulation never falls');
checkSim(0.5, 3, 40, 20000, 3, 0.01, 'fair finite simulation');
checkSim(1 / 3, 1, 80, 20000, 4, 0.01, 'p=1/3 x=1 simulation');
checkSim(1 / 3, 2, 80, 20000, 5, 0.01, 'p=1/3 x=2 simulation');
checkSim(0.8, 2, 30, 20000, 6, 0.01, 'drift toward simulation');

/* Eventual values against a long horizon, where the tail is small. */
{
  const cases = [
    [1 / 3, 1, 0.5],
    [1 / 3, 2, 0.25],
    [0.2, 2, 0.0625]
  ];
  for (const [p, x, target] of cases) {
    const sim = math.simulate({
      p, x, steps: 2000, count: 20000, rng: mulberry32(10 + x), pathCount: 0
    });
    close(sim.fallRate, target, 0.015, `long sim eventual p=${p} x=${x}`);
    close(math.eventualFall(p, x), target, 1e-12, `exact eventual p=${p} x=${x}`);
  }
  const fair = math.simulate({
    p: 0.5, x: 4, steps: 2000, count: 4000, rng: mulberry32(99), pathCount: 0
  });
  assert(fair.fallRate < 1, 'fair horizon simulation is not already 1');
  assert(fair.fallRate > 0.7, 'fair horizon simulation has mostly fallen');
  assert(math.eventualFall(0.5, 4) === 1, 'fair eventual is still 1');
}

/* Defaults used by the page: finite-n exact is in a readable middle. */
{
  const demo = math.firstPassage(0.5, 4, 40);
  console.log('default fair x=4 n=40 fall', demo.total.toFixed(4), 'mean|fall', demo.meanGiven.toFixed(2));
  const t0 = Date.now();
  math.distribution(0.5, 4, 2000);
  math.firstPassage(0.5, 4, 2000);
  console.log('horizon compute ms', Date.now() - t0);
}

if (failed) {
  console.error(`${failed} failed`);
  process.exit(1);
}
console.log('all math checks passed');
