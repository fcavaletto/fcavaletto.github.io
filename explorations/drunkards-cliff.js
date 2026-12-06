'use strict';

(function () {
  const math = window.CliffMath;
  const HORIZON = 2000;
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const BLUE = '#2e4bc3';
  const ORANGE = '#a96138';
  const INK = '#243024';
  const LINE = '#d9ddd2';
  const PAPER = '#f4f3ed';

  const state = {
    p: 1 / 3,
    x: 4,
    n: 40,
    forever: false,
    customLimit: false,
    count: 100,
    speed: 8,
    playing: false,
    t: 0,
    steps: 40,
    exact: null,
    sim: null
  };

  const $ = (id) => document.getElementById(id);
  let timer = 0;
  let raf = 0;
  let lastTick = 0;
  let acc = 0;
  let stageNodes = null;

  function clamp(value, lo, hi) {
    return Math.min(hi, Math.max(lo, value));
  }

  function formatP(p) {
    if (Math.abs(p - 1 / 3) < 1e-10) return '1/3';
    if (Math.abs(p - 2 / 3) < 1e-10) return '2/3';
    if (math.isFair(p)) return '1/2';
    if (p <= 1e-12) return '0';
    if (p >= 1 - 1e-12) return '1';
    return (Math.round(p * 1000) / 1000).toFixed(3);
  }

  function formatProb(value) {
    if (value == null || !Number.isFinite(value)) return '—';
    const prob = clamp(value, 0, 1);
    if (prob > 0 && prob < 0.0005) return '< 0.1%';
    if (prob > 0.9995 && prob < 1 - 1e-12) return '> 99.9%';
    return (100 * prob).toFixed(1) + '%';
  }

  function rightLabel(q, withPercent = false) {
    const fraction = formatP(q);
    if (fraction.includes('/')) return withPercent ? fraction + ' (' + formatProb(q) + ')' : fraction;
    return formatProb(q);
  }

  function distanceLabel(x) {
    return formatInt(x) + (x === 1 ? ' step' : ' steps');
  }

  function formatSteps(v) {
    if (v == null || Number.isNaN(v)) return '—';
    if (!Number.isFinite(v)) return 'infinite';
    if (Math.abs(v - Math.round(v)) < 1e-6) return String(Math.round(v));
    return (Math.round(v * 10) / 10).toFixed(1);
  }

  function formatInt(n) {
    return n.toLocaleString('en-GB');
  }

  function parseP(text) {
    const parts = String(text).trim().split('/');
    if (parts.length > 2 || parts.some(part => part.trim() === '')) return null;
    const value = Number(parts[0]) / (parts.length === 2 ? Number(parts[1]) : 1);
    return Number.isFinite(value) && value >= 0 && value <= 1 ? value : null;
  }

  function horizon() {
    return state.forever ? HORIZON : state.n;
  }

  function stopPlay() {
    state.playing = false;
    lastTick = 0;
    acc = 0;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  function schedule(immediate) {
    clearTimeout(timer);
    if (immediate) compute();
    else timer = setTimeout(compute, 90);
  }

  function pChips() {
    const buttons = document.querySelectorAll('[data-right]');
    buttons.forEach((button) => {
      const value = parseP(button.getAttribute('data-right'));
      const on = value != null && Math.abs(value - (1 - state.p)) < 1e-10;
      button.classList.toggle('active', on);
      button.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function syncControls() {
    const q = 1 - state.p;
    $('sim-right').value = String(Math.round(300 * q));
    const label = rightLabel(q, true);
    $('sim-right').setAttribute('aria-valuetext', label);
    $('sim-right-value').textContent = label;
    if (document.activeElement !== $('right-text')) {
      const fraction = formatP(q);
      $('right-text').value = fraction.includes('/') ? fraction : String(Number(q.toPrecision(14)));
    }
    pChips();
    $('sim-distance').value = String(state.x);
    $('sim-distance-value').textContent = distanceLabel(state.x);
    $('sim-distance').setAttribute('aria-valuetext', distanceLabel(state.x));
    $('sim-limit').value = state.forever ? 'forever' : state.customLimit ? 'custom' : String(state.n);
    $('custom-limit').hidden = !state.customLimit || state.forever;
    $('n-input').value = String(state.n);
    $('n-help').textContent = state.forever
      ? 'His chance of eventually falling is ' + formatProb(math.eventualFall(state.p, state.x)) + '. For the comparison below, each simulated walk gets up to ' + formatInt(HORIZON) + ' steps.'
      : '';

    $('count-readout').textContent = String(state.count);
    $('speed-readout').textContent = state.speed + ' steps a second';
    if (document.activeElement !== $('count-slider')) $('count-slider').value = String(state.count);
    if (document.activeElement !== $('speed-slider')) $('speed-slider').value = String(state.speed);

    $('btn-play').disabled = state.playing || state.t >= state.steps;
    $('btn-pause').disabled = !state.playing;
    $('btn-step').disabled = state.t >= state.steps;
  }

  function compute() {
    stopPlay();
    const steps = horizon();
    state.steps = steps;
    state.t = 0;
    try {
      const fp = math.firstPassage(state.p, state.x, steps);
      const sim = math.simulate({
        p: state.p,
        x: state.x,
        steps,
        count: state.count,
        pathCount: Math.min(70, state.count)
      });
      state.exact = fp;
      state.sim = sim;
      $('run-error').textContent = '';
      render();
    } catch (error) {
      console.error(error);
      $('run-error').textContent = 'The picture hit a problem while recomputing. Move a control and it will try again.';
    }
  }

  function render() {
    syncControls();
    drawStage();
    renderReadouts();
  }

  function renderReadouts() {
    const expected = state.exact;
    const run = state.sim;
    $('run-caption').textContent = formatInt(state.count) + ' walks, each followed for up to ' + distanceLabel(state.steps) + '.';
    $('expected-fall').textContent = formatProb(expected.total);
    $('observed-fall').textContent = formatProb(run.fallRate) + ' (' + run.fell + ' of ' + state.count + ')';
    $('expected-wait').textContent = expected.meanGiven == null ? 'No falls expected' : formatSteps(expected.meanGiven);
    $('observed-wait').textContent = run.fell ? formatSteps(run.meanTime) : 'No falls in this run';
  }

  const oddsCases = [
    { q: 1 / 2, label: '1/2', color: '#474448', dash: '8 4' },
    { q: 3 / 5, label: '3/5', color: '#18745d', dash: '2 3' },
    { q: 2 / 3, label: '2/3', color: BLUE },
    { q: 3 / 4, label: '3/4', color: '#ac5728', dash: '8 3 2 3' }
  ];

  function drawOddsKey(host) {
    const title = document.createElement('strong');
    title.textContent = 'Chance of stepping right';
    host.replaceChildren(title);
    for (const { label, color, dash } of oddsCases) {
      const item = document.createElement('span');
      const swatch = svgEl('svg', { width: 25, height: 8, 'aria-hidden': 'true' });
      swatch.append(svgEl('line', { x1: 0, x2: 25, y1: 4, y2: 4, stroke: color,
        'stroke-width': 2.5, 'stroke-dasharray': dash || 'none' }));
      item.append(swatch, label);
      host.append(item);
    }
  }

  function drawOddsExamples() {
    function plot(id, settings) {
      const host = $(id);
      drawLineChart(host, { width: Math.max(240, host.clientWidth), height: 240, ...settings });
    }
    const baseline = 2 / 3;
    const bias = Array.from({ length: 151 }, (_, i) => ({ x: i / 150, y: math.eventualFall(1 - i / 150, 1) }));
    const ticks = values => values.map(x => ({ x, label: String(x) }));
    plot('odds-bias', {
      series: [{ points: bias, color: BLUE }], xMin: 0, xMax: 1,
      current: baseline, selectedY: math.eventualFall(1 - baseline, 1), reference: true,
      xTicks: [{ x: 0, label: '0%' }, { x: 0.5, label: '50%' }, { x: baseline, label: '2/3' }, { x: 1, label: '100%' }],
      xLabel: 'Chance of stepping right', yLabel: 'Chance of ever falling'
    });
    plot('odds-distance', {
      series: oddsCases.map(line => ({
        ...line, points: Array.from({ length: 6 }, (_, i) => ({ x: i + 1, y: math.eventualFall(1 - line.q, i + 1) }))
      })),
      markers: true, xMin: 1, xMax: 6, xTicks: ticks([1, 2, 3, 4, 5, 6]),
      xLabel: 'Starting distance (steps)', yLabel: 'Chance of ever falling'
    });
    plot('odds-time', {
      series: oddsCases.map(line => {
        const { points: falls } = math.firstPassage(1 - line.q, 1, 100);
        const firstFalls = new Map(falls.map(({ t, prob }) => [t, prob]));
        let total = 0;
        const points = Array.from({ length: 101 }, (_, n) => {
          total += firstFalls.get(n) || 0;
          return { x: n, y: total };
        });
        return { ...line, points };
      }),
      xMin: 0, xMax: 100, xTicks: ticks([0, 10, 25, 50, 75, 100]),
      xLabel: 'Steps allowed', yLabel: 'Chance of falling by then'
    });
  }

  function svgEl(name, attrs) {
    const node = document.createElementNS(SVG_NS, name);
    if (attrs) {
      Object.keys(attrs).forEach((key) => node.setAttribute(key, attrs[key]));
    }
    return node;
  }

  function drawLineChart(host, spec) {
    host.replaceChildren();
    const w = spec.width || 640;
    const h = spec.height || 250;
    const m = { l: 48, r: 26, t: spec.yLabel ? 34 : 14, b: 48 };
    const svg = svgEl('svg', { viewBox: '0 0 ' + w + ' ' + h, 'aria-hidden': 'true' });
    const plotW = w - m.l - m.r;
    const plotH = h - m.t - m.b;
    const X = (x) => m.l + ((x - spec.xMin) / (spec.xMax - spec.xMin || 1)) * plotW;
    const Y = (y) => m.t + (1 - clamp(y, 0, 1)) * plotH;

    if (spec.yLabel) {
      svg.append(svgText(m.l, 16, spec.yLabel, { fill: INK, 'font-size': 14 }));
    }
    const yTicks = [0, 0.25, 0.5, 0.75, 1];
    yTicks.forEach((tick) => {
      svg.append(svgEl('line', {
        x1: m.l, x2: w - m.r, y1: Y(tick), y2: Y(tick),
        stroke: tick === 0 ? INK : LINE, 'stroke-width': 1
      }));
      svg.append(svgText(m.l - 8, Y(tick) + 4, (100 * tick) + '%', {
        'text-anchor': 'end', fill: INK, 'font-size': '12'
      }));
    });

    if (spec.current != null) {
      svg.append(svgEl('line', {
        x1: X(spec.current), x2: X(spec.current), y1: m.t, y2: m.t + plotH,
        stroke: spec.reference ? INK : LINE, 'stroke-width': spec.reference ? 1.5 : 1, 'stroke-dasharray': spec.reference ? '5 4' : '2 3'
      }));
    }
    for (const { points, color, dash } of spec.series) {
      const d = points.map((pt, i) => (i ? 'L' : 'M') + X(pt.x).toFixed(2) + ',' + Y(pt.y).toFixed(2)).join('');
      svg.append(svgEl('path', { d, fill: 'none', stroke: color, 'stroke-width': 2.25,
        'stroke-dasharray': dash || 'none', 'stroke-linejoin': 'round' }));
      if (spec.markers) {
        for (const pt of points) svg.append(svgEl('circle', { cx: X(pt.x), cy: Y(pt.y), r: 2.5, fill: color }));
      }
    }
    if (spec.selectedY != null) {
      svg.append(svgEl('circle', { cx: X(spec.current), cy: Y(spec.selectedY), r: 5, fill: BLUE }));
    }
    if (spec.sim != null) {
      svg.append(svgEl('circle', {
        cx: X(spec.simX ?? spec.current), cy: Y(spec.sim), r: 5.5, fill: ORANGE, stroke: '#fcfcf8', 'stroke-width': 1.5
      }));
    }

    spec.xTicks.forEach((tick) => {
      const base = h - m.b;
      svg.append(svgEl('line', { x1: X(tick.x), x2: X(tick.x), y1: base, y2: base + 4, stroke: INK }));
      svg.append(svgText(X(tick.x), base + 20, tick.label, {
        'text-anchor': 'middle', fill: INK, 'font-size': '12'
      }));
    });
    svg.append(svgText(m.l + plotW / 2, h - 5, spec.xLabel, {
      'text-anchor': 'middle',
      fill: INK, 'font-size': '14'
    }));
    host.append(svg);
  }

  function svgText(x, y, content, attrs) {
    const node = svgEl('text', Object.assign({ x, y }, attrs));
    node.textContent = content;
    return node;
  }

  function viewMax(paths) {
    const maxima = [];
    for (let i = 0; i < paths.length; i++) {
      let m = 0;
      const path = paths[i];
      for (let t = 0; t < path.length; t++) if (path[t] > m) m = path[t];
      maxima.push(m);
    }
    maxima.sort((a, b) => a - b);
    const idx = maxima.length ? Math.min(maxima.length - 1, Math.floor(0.92 * (maxima.length - 1))) : 0;
    const q = maxima.length ? maxima[idx] : state.x;
    return Math.max(state.x + 4, q, 8);
  }

  function drawStage() {
    const host = $('stage');
    host.replaceChildren();
    const paths = state.sim.paths;
    const steps = state.steps;
    const maxPos = viewMax(paths);
    const w = 720;
    const h = 320;
    const svg = svgEl('svg', { viewBox: '0 0 ' + w + ' ' + h, 'aria-hidden': 'true' });
    const origin = 52;
    const right = 680;
    const lineY = 86;
    const plotTop = 168;
    const plotBottom = 300;

    svg.append(svgEl('rect', { x: 10, y: 48, width: 30, height: 58, fill: '#e6e1d6', stroke: '#b7b1a4' }));
    for (let i = 0; i < 5; i++) {
      svg.append(svgEl('line', {
        x1: 16, x2: 34, y1: 58 + i * 9, y2: 64 + i * 9, stroke: '#8d8374', 'stroke-width': 1
      }));
    }
    svg.append(svgEl('line', { x1: origin, x2: origin, y1: 36, y2: 118, stroke: INK, 'stroke-width': 1.4 }));
    svg.append(svgText(14, 32, 'cliff', { fill: INK, 'font-size': '12', 'font-family': 'Georgia, serif' }));

    const px = (pos) => origin + (clamp(pos, 0, maxPos) / maxPos) * (right - origin);
    svg.append(svgEl('line', { x1: origin, x2: right, y1: lineY, y2: lineY, stroke: INK, 'stroke-width': 1.25 }));
    const step = niceStep(maxPos, 7);
    for (let pos = 0; pos <= maxPos; pos += step) {
      const x = px(pos);
      svg.append(svgEl('line', { x1: x, x2: x, y1: lineY, y2: lineY + 6, stroke: INK }));
      svg.append(svgText(x, lineY + 20, String(pos), {
        'text-anchor': 'middle', fill: INK, 'font-size': '12', 'font-family': 'Georgia, serif'
      }));
    }

    const tx = (t) => origin + (t / Math.max(1, steps)) * (right - origin);
    const py = (pos) => plotBottom - (clamp(pos, 0, maxPos) / maxPos) * (plotBottom - plotTop);
    svg.append(svgEl('line', { x1: origin, x2: right, y1: py(0), y2: py(0), stroke: ORANGE, 'stroke-width': 1.25 }));
    svg.append(svgText(origin - 10, py(0) + 4, '0', { 'text-anchor': 'end', fill: ORANGE, 'font-size': '12', 'font-family': 'Georgia, serif' }));
    svg.append(svgText(origin - 10, py(maxPos) + 4, String(maxPos), {
      'text-anchor': 'end', fill: INK, 'font-size': '12', 'font-family': 'Georgia, serif'
    }));

    const stride = steps > 360 ? Math.ceil(steps / 360) : 1;
    const ghosts = [];
    paths.forEach((path, index) => {
      const fell = state.sim.fallTimes[index] != null;
      let d = '';
      for (let t = 0; t <= steps; t += stride) {
        d += (d ? 'L' : 'M') + tx(t).toFixed(1) + ',' + py(path[t]).toFixed(1);
      }
      if (steps % stride !== 0) d += 'L' + tx(steps).toFixed(1) + ',' + py(path[steps]).toFixed(1);
      const pathEl = svgEl('path', {
        d, fill: 'none',
        stroke: fell ? 'rgba(169,97,56,0.35)' : 'rgba(46,75,195,0.28)',
        'stroke-width': index === 0 ? 2.4 : 1.15,
        'stroke-linejoin': 'round', 'stroke-linecap': 'round'
      });
      if (index === 0) pathEl.setAttribute('stroke', BLUE);
      svg.append(pathEl);
      if (index !== 0) {
        const dot = svgEl('circle', { r: 3.2, cy: lineY - 10 });
        svg.append(dot);
        ghosts.push(dot);
      }
    });

    const cursor = svgEl('line', { y1: plotTop, y2: plotBottom, stroke: INK, 'stroke-width': 1 });
    svg.append(cursor);
    const hero = svgEl('circle', { r: 8, stroke: PAPER, 'stroke-width': 2 });
    svg.append(hero);
    const heroLabel = svgText(0, 0, '', { 'text-anchor': 'middle', fill: INK, 'font-size': '12', 'font-family': 'Georgia, serif' });
    svg.append(heroLabel);
    host.append(svg);

    stageNodes = { px, lineY, tx, cursor, hero, heroLabel, ghosts, maxPos, steps };
    placeWalkers();
  }

  function niceStep(span, target) {
    const raw = span / target;
    const pow = 10 ** Math.floor(Math.log10(Math.max(raw, 1)));
    const n = raw / pow;
    const f = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10;
    return Math.max(1, Math.round(f * pow));
  }

  function placeWalkers() {
    if (!stageNodes) return;
    const t = state.t;
    const { px, lineY, tx, cursor, hero, heroLabel, ghosts, maxPos } = stageNodes;
    cursor.setAttribute('x1', tx(t).toFixed(1));
    cursor.setAttribute('x2', tx(t).toFixed(1));
    const paths = state.sim.paths;
    let ghostIndex = 0;
    let fallenPile = 0;
    for (let i = 1; i < paths.length; i++) {
      const dot = ghosts[ghostIndex++];
      if (!dot) break;
      const pos = paths[i][t];
      const fell = state.sim.fallTimes[i] != null && state.sim.fallTimes[i] <= t;
      if (fell) {
        dot.setAttribute('cx', String(30 - (fallenPile % 4) * 6));
        dot.setAttribute('cy', String(108 + (fallenPile % 5) * 4));
        dot.setAttribute('fill', 'rgba(169,97,56,0.55)');
        fallenPile += 1;
      } else {
        dot.setAttribute('cx', px(pos).toFixed(1));
        dot.setAttribute('cy', String(lineY - 12));
        dot.setAttribute('fill', 'rgba(46,75,195,0.45)');
      }
    }
    const heroPath = paths[0];
    const heroFellAt = state.sim.fallTimes[0];
    const heroFell = heroFellAt != null && heroFellAt <= t;
    const heroPos = heroPath ? heroPath[t] : state.x;
    if (heroFell) {
      hero.setAttribute('cx', '28');
      hero.setAttribute('cy', '124');
      hero.setAttribute('fill', ORANGE);
      heroLabel.textContent = 'fallen';
      heroLabel.setAttribute('x', '28');
      heroLabel.setAttribute('y', '148');
    } else {
      const x = px(heroPos);
      hero.setAttribute('cx', x.toFixed(1));
      hero.setAttribute('cy', String(lineY - 16));
      hero.setAttribute('fill', BLUE);
      const past = heroPos > maxPos;
      heroLabel.textContent = past ? '>' + maxPos : String(heroPos);
      heroLabel.setAttribute('x', x.toFixed(1));
      heroLabel.setAttribute('y', String(lineY - 28));
    }

    let still = 0;
    const times = state.sim.fallTimes;
    for (let i = 0; i < times.length; i++) {
      if (times[i] == null || times[i] > t) still += 1;
    }
    let clipped = heroPos > maxPos;
    for (let i = 0; i < paths.length && !clipped; i++) {
      if (paths[i][t] > maxPos) clipped = true;
    }
    const watched = heroFell
      ? 'The highlighted walker fell at step ' + heroFellAt + '.'
      : (t === 0
        ? 'The highlighted walker starts ' + heroPos + (heroPos === 1 ? ' step' : ' steps') + ' from the cliff.'
        : 'The highlighted walker is ' + heroPos + (heroPos === 1 ? ' step' : ' steps') + ' from the cliff.');
    const cloud = still + ' of ' + formatInt(state.count) + ' walks are still going. The animation tracks ' + paths.length + ' walks.';
    const frame = clipped ? ' Some walkers are farther right than the picture shows.' : '';
    $('stage-status').textContent = 'Step ' + t + ' of ' + formatInt(state.steps) + '. ' + watched + ' ' + cloud + frame;
  }

  function frame(now) {
    if (!state.playing) return;
    if (!lastTick) lastTick = now;
    const dt = Math.min(80, now - lastTick);
    lastTick = now;
    acc += dt;
    const interval = 1000 / state.speed;
    let guard = 0;
    while (acc >= interval && state.t < state.steps && guard < 40) {
      state.t += 1;
      acc -= interval;
      guard += 1;
    }
    placeWalkers();
    syncControls();
    if (state.t >= state.steps) {
      stopPlay();
      syncControls();
      return;
    }
    raf = requestAnimationFrame(frame);
  }

  function play() {
    if (state.t >= state.steps) return;
    state.playing = true;
    lastTick = 0;
    syncControls();
    raf = requestAnimationFrame(frame);
  }

  function stepOnce() {
    if (state.t >= state.steps) return;
    stopPlay();
    state.t += 1;
    placeWalkers();
    syncControls();
  }

  function resetTime() {
    stopPlay();
    state.t = 0;
    placeWalkers();
    syncControls();
  }

  function bind() {
    $('sim-right').addEventListener('input', () => {
      state.p = 1 - Number($('sim-right').value) / 300;
      syncControls();
      schedule(false);
    });
    $('right-text').addEventListener('change', () => {
      const q = parseP($('right-text').value);
      if (q == null) {
        $('right-text').value = String(Number((1 - state.p).toPrecision(14)));
        return;
      }
      state.p = 1 - q;
      schedule(true);
    });
    document.querySelectorAll('[data-right]').forEach(button => {
      button.addEventListener('click', () => {
        state.p = 1 - parseP(button.dataset.right);
        schedule(true);
      });
    });
    $('sim-distance').addEventListener('input', () => {
      state.x = Number($('sim-distance').value);
      syncControls();
      schedule(false);
    });
    $('sim-limit').addEventListener('change', () => {
      const choice = $('sim-limit').value;
      state.forever = choice === 'forever';
      state.customLimit = choice === 'custom';
      if (!state.customLimit && !state.forever) state.n = Number(choice);
      schedule(true);
    });
    $('n-input').addEventListener('change', () => {
      const value = $('n-input').valueAsNumber;
      if (Number.isFinite(value)) state.n = clamp(Math.round(value), 1, 400);
      schedule(true);
    });
    $('count-slider').addEventListener('input', () => {
      state.count = Number($('count-slider').value);
      $('count-readout').textContent = String(state.count);
      schedule(false);
    });
    $('speed-slider').addEventListener('input', () => {
      state.speed = Number($('speed-slider').value);
      $('speed-readout').textContent = state.speed + ' steps a second';
    });

    $('btn-play').addEventListener('click', play);
    $('btn-pause').addEventListener('click', () => { stopPlay(); syncControls(); });
    $('btn-step').addEventListener('click', stepOnce);
    $('btn-reset').addEventListener('click', resetTime);
    $('btn-resample').addEventListener('click', () => schedule(true));

    let lastWidth = 0;
    if (window.ResizeObserver) {
      const observer = new ResizeObserver((entries) => {
        const width = entries[0].contentRect.width;
        if (Math.abs(width - lastWidth) < 2) return;
        lastWidth = width;
        drawOddsExamples();
      });
      observer.observe($('odds-bias'));
    }
  }

  function bindGuide() {
    const start = 4;
    const limit = 40;
    const count = 100;
    const distances = Array.from({ length: 8 }, (_, i) => i + 1);
    // Three ticks per percentage point keeps 1/3 and 2/3 exactly selectable.
    const rightChance = name => Number($(name + '-right').value) / 300;
    let batch = null;
    let position = start;
    let step = 0;

    function startWalk() {
      position = start;
      step = 0;
      $('walk-result').textContent = 'He’s four steps from the edge. We’ll stop if he reaches 0 or takes 40 steps.';
      $('walk-step').textContent = 'Take one step';
      drawTrack();
    }

    function drawTrack() {
      const first = Math.max(0, position - 5);
      const track = $('walk-track');
      track.replaceChildren();
      for (let x = first; x <= first + 8; x++) {
        const tick = document.createElement('span');
        tick.textContent = x === 0 ? '0 (cliff)' : String(x);
        tick.classList.toggle('edge', x === 0);
        tick.classList.toggle('at', x === position);
        track.append(tick);
      }
    }

    $('walk-reset').addEventListener('click', startWalk);
    $('walk-step').addEventListener('click', () => {
      if (step === limit || position === 0) {
        startWalk();
        return;
      }
      step += 1;
      const previous = position;
      position += Math.random() < 1 - rightChance('walk') ? -1 : 1;
      const direction = position < previous ? 'left' : 'right';
      let message = 'Step ' + step + '. He went ' + direction + ', from ' + previous + ' to ' + position + '.';
      if (position === 0) message += ' That’s the edge. This walk is over.';
      else if (step === limit) message += ' He made it through all 40 steps.';
      if (position === 0 || step === limit) $('walk-step').textContent = 'Start another walk';
      $('walk-result').textContent = message;
      drawTrack();
    });

    const squares = $('walk-squares');
    squares.replaceChildren(...Array.from({ length: count }, () => document.createElement('i')));
    squares.classList.add('waiting');
    $('batch-run').addEventListener('click', () => {
      const q = rightChance('batch');
      const p = 1 - q;
      batch = math.simulate({ p, x: start, steps: limit, count });
      squares.classList.remove('waiting');
      Array.from(squares.children).forEach((square, i) => {
        square.classList.toggle('fell', batch.fallTimes[i] !== null);
      });
      $('batch-result').textContent = batch.fell + ' out of 100 fell. That’s ' + batch.fell + '% this time. The calculated chance is ' + formatProb(math.firstPassage(p, start, limit).total) + '.';
      $('batch-run').textContent = 'Run another 100';
      drawDistance();
    });

    function drawDistance() {
      const x = Number($('guide-distance').value);
      const q = rightChance('distance');
      const points = distances.map(x => ({ x, y: math.firstPassage(1 - q, x, limit).total }));
      const exact = points[x - 1].y;
      const matchingBatch = batch && q === rightChance('batch');
      const sample = $('distance-sample');
      sample.hidden = !matchingBatch;
      sample.textContent = matchingBatch ? 'The orange dot is your batch from position 4. In those 100 walks, ' + batch.fell + ' fell.' : '';
      drawLineChart($('distance-chart'), {
        width: Math.max(240, $('distance-chart').clientWidth), height: 230,
        series: [{ points, color: BLUE }], xMin: 1, xMax: 8, current: x, selectedY: exact,
        sim: matchingBatch ? batch.fallRate : null, simX: start,
        xTicks: distances.map(value => ({ x: value, label: String(value) })),
        xLabel: 'Starting distance (steps)', yLabel: 'Chance of falling by step 40'
      });
      $('distance-value').textContent = x + (x === 1 ? ' step' : ' steps');
      $('distance-result').textContent = 'From ' + x + (x === 1 ? ' step' : ' steps') + ' away, with a ' + rightLabel(q) + ' chance of stepping right, his chance of falling by step 40 is ' + formatProb(exact) + '.';
    }

    function readLimit() {
      const x = Number($('time-distance').value);
      const choice = $('guide-limit').value;
      const forever = choice === 'forever';
      const n = forever ? limit : Number(choice);
      return { x, n, forever, p: 1 - rightChance('time'), customLimit: false };
    }

    function showLimit(carryToSimulator = false) {
      const settings = readLimit();
      const { x, n, forever, p } = settings;
      $('time-distance-value').textContent = distanceLabel(x);
      const risk = forever ? math.eventualFall(p, x) : math.firstPassage(p, x, n).total;
      const when = forever ? 'eventually' : 'by step ' + n;
      const tooFar = !forever && x > n;
      let message = 'Starting ' + x + (x === 1 ? ' step' : ' steps') + ' away, with a ' + rightLabel(1 - p) + ' chance of stepping right, his chance of falling ' + when + ' is ' + formatProb(risk) + '.';
      if (tooFar) message += ' He can’t reach the cliff in that many steps.';
      if (forever) message += ' By step 40 it was ' + formatProb(math.firstPassage(p, x, limit).total) + '.';
      $('limit-result').textContent = message;
      if (carryToSimulator) {
        Object.assign(state, settings);
        syncControls();
        schedule(false);
      }
    }

    for (const name of ['walk', 'batch', 'distance', 'time']) {
      const slider = $(name + '-right');
      slider.addEventListener('input', () => {
        const label = rightLabel(rightChance(name), true);
        $(name + '-right-value').textContent = label;
        slider.setAttribute('aria-valuetext', label);
        if (name === 'batch') {
          batch = null;
          squares.classList.add('waiting');
          for (const square of squares.children) square.classList.remove('fell');
          $('batch-run').textContent = 'Run 100 walks';
          $('batch-result').textContent = 'Ready to run with the new odds.';
        }
        if (name === 'batch' || name === 'distance') drawDistance();
        if (name === 'time') showLimit(true);
      });
    }
    if (window.ResizeObserver) new ResizeObserver(drawDistance).observe($('distance-chart'));
    $('guide-distance').addEventListener('input', drawDistance);
    $('time-distance').addEventListener('input', () => showLimit(true));
    $('guide-limit').addEventListener('change', () => showLimit(true));
    startWalk();
    drawDistance();
    showLimit();
  }

  function bindFallPaths() {
    const select = $('fall-step');
    const grid = $('fall-paths');

    function drawWalk(moves) {
      const width = 220, bottom = 94;
      const x = t => 21 + t * 25;
      const y = distance => bottom - distance * 19;
      const chart = svgEl('svg', { viewBox: '0 0 220 121', 'aria-hidden': 'true' });
      for (let distance = 0; distance <= 4; distance++) {
        chart.append(svgEl('line', { x1: x(0), x2: width - 12, y1: y(distance), y2: y(distance),
          stroke: distance ? LINE : ORANGE, 'stroke-dasharray': distance ? '2 3' : 'none' }));
        chart.append(svgText(13, y(distance) + 4, distance, { 'text-anchor': 'end', fill: INK, 'font-size': 12 }));
      }
      let distance = 1;
      const points = [[x(0), y(distance)]];
      for (const move of moves) {
        distance += move === 'R' ? 1 : -1;
        points.push([x(points.length), y(distance)]);
      }
      chart.append(svgEl('polyline', { points: points.map(pair => pair.join(',')).join(' '),
        fill: 'none', stroke: BLUE, 'stroke-width': 2.5, 'stroke-linejoin': 'round' }));
      points.forEach(([cx, cy], t) => {
        chart.append(svgEl('circle', { cx, cy, r: 3.2, fill: t === moves.length ? ORANGE : BLUE }));
        chart.append(svgText(cx, bottom + 17, t, { 'text-anchor': 'middle', fill: INK, 'font-size': 12 }));
      });
      const fig = document.createElement('figure');
      const caption = document.createElement('figcaption');
      caption.textContent = moves.split('').join(' ');
      fig.append(chart, caption);
      return fig;
    }

    function render() {
      const step = Number(select.value);
      grid.replaceChildren();
      function visit(distance, moves) {
        const remaining = step - moves.length;
        if (distance === 0) {
          if (remaining === 0) grid.append(drawWalk(moves));
          return;
        }
        if (distance > remaining) return;
        visit(distance + 1, moves + 'R');
        visit(distance - 1, moves + 'L');
      }
      visit(1, '');
      const count = grid.childElementCount;
      $('path-count').textContent = count + (count === 1 ? ' walk reaches' : ' walks reach') +
        ' the edge for the first time on step ' + step + '.';
    }

    $('path-gallery').hidden = false;
    select.addEventListener('change', render);
    render();
  }

  function bindCatalanSeries() {
    const right = $('series-right');
    const limit = $('series-limit');
    const host = $('series-plot');
    const maxStep = Number(limit.max);
    function render() {
      const pRight = Number(right.value) / Number(right.max);
      const horizon = Number(limit.value);
      const label = rightLabel(pRight, true);
      $('series-right-value').textContent = label;
      right.setAttribute('aria-valuetext', label);
      $('series-limit-value').textContent = horizon;
      const eventual = math.eventualFall(1 - pRight, 1);
      const falls = math.firstPassage(1 - pRight, 1, maxStep).points;
      const curve = [{ x: 0, y: 0 }];
      let total = 0, byHorizon = 0;
      for (const { t, prob } of falls) {
        curve.push({ x: t, y: total });
        total += prob;
        curve.push({ x: t, y: total });
        if (t <= horizon) byHorizon = total;
      }
      curve.push({ x: maxStep, y: total });
      drawLineChart(host, {
        width: host.clientWidth, height: 230, current: horizon, selectedY: byHorizon,
        series: [
          { color: ORANGE, dash: '6 4', points: [{ x: 0, y: eventual }, { x: maxStep, y: eventual }] },
          { color: BLUE, points: curve }
        ],
        xMin: 0, xMax: maxStep, xTicks: [0, 25, 50, 75, 100].map(x => ({ x, label: String(x) })),
        xLabel: 'Steps taken', yLabel: 'Chance of falling'
      });
      $('series-result').textContent = 'By step ' + horizon + ' (blue dot), ' + formatProb(byHorizon) +
        '. With no step limit (dashed line), ' + formatProb(eventual) + '.';
    }
    $('series-figure').hidden = false;
    right.addEventListener('input', render);
    limit.addEventListener('input', render);
    if (window.ResizeObserver) new ResizeObserver(render).observe(host);
    render();
  }

  bindFallPaths();
  bindCatalanSeries();
  bind();
  bindGuide();
  drawOddsKey($('distance-key'));
  drawOddsKey($('time-key'));
  drawOddsExamples();
  compute();
})();
