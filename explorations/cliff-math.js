/* Exact and simulated results for the drunkard's cliff.
   Positions are integers. 0 is absorbing. From x > 0 a step is −1 with
   probability p and +1 with probability q = 1 − p. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.CliffMath = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function isFair(p) {
    return Math.abs(p - 0.5) < 1e-14;
  }

  function regime(p) {
    if (isFair(p)) return 'fair';
    return p > 0.5 ? 'toward' : 'away';
  }

  /** Probability of eventual absorption at 0, starting from x. */
  function eventualFall(p, x) {
    if (!(x > 0)) return 1;
    if (!(p > 0)) return 0;
    if (p >= 0.5 || isFair(p)) return 1;
    return Math.exp(x * Math.log(p / (1 - p)));
  }

  /**
   * Mean steps until the fall.
   * kind 'certain': everyone falls, finite mean x / (2p − 1).
   * kind 'infinite': fair walk, almost-sure fall, infinite mean.
   * kind 'conditional': drift away, mean among those who do fall, x / (1 − 2p).
   * kind 'never': p = 0, nobody falls.
   */
  function meanTime(p, x) {
    if (!(x > 0)) return { kind: 'certain', value: 0 };
    if (!(p > 0)) return { kind: 'never', value: null };
    if (isFair(p)) return { kind: 'infinite', value: Infinity };
    if (p > 0.5) return { kind: 'certain', value: x / (2 * p - 1) };
    return { kind: 'conditional', value: x / (1 - 2 * p) };
  }

  /**
   * First-passage probabilities P(τ = t) for t = x, x+2, … ≤ n.
   * P(τ = t) = (x / t) · C(t, (t + x) / 2) · p^((t+x)/2) · q^((t−x)/2).
   * Computed by recurrence so the binomial coefficient never appears raw.
   */
  function firstPassage(p, x, n) {
    const points = [];
    if (!(x > 0) || !(n >= x)) {
      return { total: x > 0 ? 0 : 1, meanGiven: null, points };
    }
    if (!(p > 0)) return { total: 0, meanGiven: null, points };
    if (p >= 1) {
      points.push({ t: x, prob: 1 });
      return { total: 1, meanGiven: x, points };
    }

    let logF = x * Math.log(p);
    let total = 0;
    let moment = 0;
    let m = x;
    let down = x;
    let up = 0;
    const logP = Math.log(p);
    const logQ = Math.log(1 - p);

    while (m <= n) {
      if (logF > -700) {
        const prob = Math.exp(logF);
        if (prob > 0) {
          points.push({ t: m, prob });
          total += prob;
          moment += m * prob;
        }
      }
      if (m + 2 > n) break;
      logF += Math.log(m) + Math.log(m + 1) - Math.log(down + 1) - Math.log(up + 1) + logP + logQ;
      m += 2;
      down += 1;
      up += 1;
    }

    return {
      total,
      meanGiven: total > 0 ? moment / total : null,
      points
    };
  }

  /**
   * Position after n steps with absorption at 0.
   * Dynamic programming: mass at y > 0 has never touched the cliff.
   * The missing mass is the spike at 0.
   */
  function distribution(p, x, n) {
    const steps = Math.max(0, n | 0);
    const start = Math.max(0, x | 0);
    const width = start + steps + 1;
    let cur = new Float64Array(width);
    let next = new Float64Array(width);
    if (start < width) cur[start] = 1;
    const q = 1 - p;
    const toward = p > 0 ? p : 0;
    const away = q > 0 ? q : 0;

    for (let t = 0; t < steps; t++) {
      next.fill(0);
      const maxY = Math.min(width - 2, start + t);
      for (let y = 1; y <= maxY; y++) {
        const mass = cur[y];
        if (mass === 0) continue;
        if (away > 0) next[y + 1] += mass * away;
        if (toward > 0 && y > 1) next[y - 1] += mass * toward;
      }
      const swap = cur;
      cur = next;
      next = swap;
    }

    const at = [];
    let alive = 0;
    const maxY = Math.min(width - 1, start + steps);
    for (let y = 1; y <= maxY; y++) {
      const prob = cur[y];
      if (prob > 0) {
        at.push({ y, prob });
        alive += prob;
      }
    }
    let fallen = 1 - alive;
    if (fallen < 0 && fallen > -1e-9) fallen = 0;
    if (fallen > 1 && fallen < 1 + 1e-9) fallen = 1;
    return { fallen, alive, at };
  }

  /**
   * count independent walks, stopped at `steps` or at the cliff.
   * The first `pathCount` walks keep a full path (0 after a fall).
   */
  function simulate(options) {
    const p = options.p;
    const x = options.x | 0;
    const steps = options.steps | 0;
    const count = options.count | 0;
    const rng = options.rng || Math.random;
    const pathCount = Math.min(count, options.pathCount | 0);
    const fallTimes = new Array(count);
    const finals = new Array(count);
    const paths = new Array(pathCount);

    for (let i = 0; i < count; i++) {
      let pos = x;
      const keep = i < pathCount;
      const path = keep ? new Int16Array(steps + 1) : null;
      if (keep) path[0] = pos;
      let fellAt = null;
      for (let t = 1; t <= steps; t++) {
        pos += rng() < p ? -1 : 1;
        if (pos <= 0) {
          pos = 0;
          fellAt = t;
          if (keep) path[t] = 0;
          break;
        }
        if (keep) path[t] = pos;
      }
      if (keep && fellAt != null) {
        for (let t = fellAt; t <= steps; t++) path[t] = 0;
      }
      fallTimes[i] = fellAt;
      finals[i] = fellAt != null ? 0 : pos;
      if (keep) paths[i] = path;
    }

    let fell = 0;
    let timeSum = 0;
    for (let i = 0; i < count; i++) {
      if (fallTimes[i] != null) {
        fell += 1;
        timeSum += fallTimes[i];
      }
    }

    return {
      fallTimes,
      finals,
      paths,
      fell,
      fallRate: count ? fell / count : 0,
      meanTime: fell ? timeSum / fell : null,
      stillWalking: count ? (count - fell) / count : 0
    };
  }

  return {
    isFair,
    regime,
    eventualFall,
    meanTime,
    firstPassage,
    distribution,
    simulate
  };
});
