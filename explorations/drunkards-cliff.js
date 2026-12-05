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
    fallView: 'mass',
    playing: false,
    t: 0,
    steps: 40,
    exact: null,
    sim: null,
    curves: null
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
    return x + (x === 1 ? ' step' : ' steps');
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
      ? 'The calculated chance allows any number of steps. We stop the simulated walks at step ' + formatInt(HORIZON) + '.'
      : '';

    $('count-readout').textContent = String(state.count);
    $('speed-readout').textContent = state.speed + ' steps a second';
    if (document.activeElement !== $('count-slider')) $('count-slider').value = String(state.count);
    if (document.activeElement !== $('speed-slider')) $('speed-slider').value = String(state.speed);

    $('btn-play').disabled = state.playing || state.t >= state.steps;
    $('btn-pause').disabled = !state.playing;
    $('btn-step').disabled = state.t >= state.steps;
    $('fall-mass').classList.toggle('active', state.fallView === 'mass');
    $('fall-conditional').classList.toggle('active', state.fallView === 'conditional');
    $('fall-mass').setAttribute('aria-pressed', state.fallView === 'mass' ? 'true' : 'false');
    $('fall-conditional').setAttribute('aria-pressed', state.fallView === 'conditional' ? 'true' : 'false');
  }

  function curveP(forever, steps) {
    const xs = [];
    for (let i = 0; i <= 100; i++) xs.push(i / 100);
    xs.push(1 - state.p);
    xs.sort((a, b) => a - b);
    const points = [];
    const horizonPoints = [];
    let prev = null;
    for (let i = 0; i < xs.length; i++) {
      const q = xs[i];
      const p = 1 - q;
      if (prev != null && Math.abs(q - prev) < 1e-12) continue;
      prev = q;
      points.push({
        x: q,
        y: forever ? math.eventualFall(p, state.x) : math.firstPassage(p, state.x, steps).total
      });
      if (forever) horizonPoints.push({ x: q, y: math.firstPassage(p, state.x, HORIZON).total });
    }
    return { points, horizonPoints };
  }

  function curveX(forever, steps) {
    const maxX = Math.max(16, state.x);
    const points = [];
    const horizonPoints = [];
    for (let x = 1; x <= maxX; x++) {
      points.push({
        x,
        y: forever ? math.eventualFall(state.p, x) : math.firstPassage(state.p, x, steps).total
      });
      if (forever) horizonPoints.push({ x, y: math.firstPassage(state.p, x, HORIZON).total });
    }
    return { points, horizonPoints, maxX };
  }

  function compute() {
    stopPlay();
    const steps = horizon();
    state.steps = steps;
    state.t = 0;
    try {
      const fp = math.firstPassage(state.p, state.x, steps);
      const dist = math.distribution(state.p, state.x, steps);
      const eventual = math.eventualFall(state.p, state.x);
      const mean = math.meanTime(state.p, state.x);
      const sim = math.simulate({
        p: state.p,
        x: state.x,
        steps,
        count: state.count,
        pathCount: Math.min(70, state.count)
      });
      state.exact = { fp, dist, eventual, mean, steps };
      state.sim = sim;
      state.curves = {
        p: curveP(state.forever, state.n),
        x: curveX(state.forever, state.n)
      };
      render();
    } catch (error) {
      console.error(error);
      $('live-summary').textContent = 'The picture hit a problem while recomputing. Move a control and it will try again.';
    }
  }

  function render() {
    syncControls();
    drawStage();
    renderReadouts();
    renderNotice();
    renderCharts();
    renderRightNow();
    announce();
  }

  function exactFallDisplay() {
    if (state.forever) return state.exact.eventual;
    return state.exact.fp.total;
  }

  function exactMeanDisplay() {
    if (state.forever) return state.exact.mean.value;
    return state.exact.fp.meanGiven;
  }

  function exactStillDisplay() {
    if (state.forever) return 1 - state.exact.eventual;
    return Math.max(0, 1 - state.exact.fp.total);
  }

  function renderReadouts() {
    const steps = state.steps;
    $('exact-fall').textContent = formatProb(exactFallDisplay());
    $('sim-fall').textContent = formatProb(state.sim.fallRate);
    $('exact-mean').textContent = formatSteps(exactMeanDisplay());
    $('sim-mean').textContent = formatSteps(state.sim.meanTime);
    $('exact-still').textContent = formatProb(exactStillDisplay());
    $('sim-still').textContent = formatProb(state.sim.stillWalking);

    if (state.forever) {
      $('exact-fall-label').textContent = 'Exact, if the walk never stops';
      $('sim-fall-label').textContent = 'This batch, by step ' + formatInt(steps);
      const mean = state.exact.mean;
      $('exact-mean-label').textContent = mean.kind === 'conditional'
        ? 'Exact average, among those who do fall'
        : mean.kind === 'infinite'
          ? 'Exact average, with no time limit'
          : mean.kind === 'never'
            ? 'Exact: he does not fall'
            : 'Exact average';
      $('sim-mean-label').textContent = 'This batch, if he fell by step ' + formatInt(steps);
      $('exact-still-label').textContent = 'Exact chance he never falls';
      $('sim-still-label').textContent = 'This batch, still walking at step ' + formatInt(steps);
      $('readout-note').textContent = foreverReadoutNote();
    } else {
      const within = 'by step ' + state.n;
      $('exact-fall-label').textContent = 'Exact, ' + within;
      $('sim-fall-label').textContent = 'This batch, ' + within;
      $('exact-mean-label').textContent = 'Exact average, ' + within;
      $('sim-mean-label').textContent = 'This batch, average ' + within;
      $('exact-still-label').textContent = 'Exact, still walking after ' + state.n + ' steps';
      $('sim-still-label').textContent = 'This batch, still walking';
      $('readout-note').textContent = 'Blue is the calculated result. Orange is what happened in these ' + formatInt(state.count) + ' walks. Choose Run another batch to see how much the result varies.';
    }
  }

  function foreverReadoutNote() {
    return 'Blue gives the answer with no step limit. The orange numbers come from walks we stopped at step ' + formatInt(HORIZON) + '. Some of the people still on the path then could fall later.';
  }

  function renderNotice() {
    const reg = math.regime(state.p);
    const notice = $('notice');
    notice.className = 'notice' + (reg === 'fair' ? '' : ' ' + reg);
    const body = $('notice-body');
    body.replaceChildren();
    let title = 'What if he keeps walking?';
    const paragraphs = [];
    if (state.p === 0) {
      paragraphs.push('He steps right every time. You can put him one step from the edge and he’ll still get away.');
    } else if (state.p === 1) {
      paragraphs.push('Every step takes him closer. Count how many steps he starts from the edge and you know exactly when he’ll fall.');
    } else if (reg === 'toward') {
      paragraphs.push('He’s more likely to step towards the cliff. Moving him farther back buys him time, but wherever you start him, his chance of eventually falling is 100%.');
    } else if (reg === 'away') {
      paragraphs.push('He’s more likely to step away. Each extra step you put between him and the edge multiplies his chance of eventually falling by ' + formatP(state.p) + ' ÷ ' + formatP(1 - state.p) + '.');
    } else {
      title = 'Hang on, even with a fair coin?';
      paragraphs.push('Yes. From any finite distance he eventually falls with probability 100%. But ask how long that takes on average and the answer is infinite. Try the 40-step limit and see how many walks are still going when you stop.');
    }
    $('notice-title').textContent = title;
    paragraphs.forEach((text) => {
      const p = document.createElement('p');
      p.textContent = text;
      body.append(p);
    });
  }

  function renderRightNow() {
    const distance = state.x === 1 ? 'one step' : state.x + ' steps';
    const eventual = formatProb(state.exact.eventual);
    let summary = 'With your settings he starts ' + distance + ' away and steps right with probability ' + rightLabel(1 - state.p) + '.';
    if (!state.forever) {
      summary += ' His chance of falling by step ' + state.n + ' is ' + formatProb(state.exact.fp.total) + '.';
    }
    $('right-now').textContent = summary + ' With unlimited steps his chance of falling is ' + eventual + '.';
  }

  function announce() {
    const text = 'Chance of stepping right, ' + rightLabel(1 - state.p)
      + '. He starts ' + state.x + ' steps away. '
      + (state.forever ? 'The walk is not stopped. ' : 'He gets ' + state.n + ' steps. ')
      + 'Exact chance he has fallen: ' + formatProb(exactFallDisplay())
      + '. This batch: ' + formatProb(state.sim.fallRate)
      + '. Average wait: ' + formatSteps(exactMeanDisplay())
      + '. Still walking, exact: ' + formatProb(exactStillDisplay()) + '.';
    $('live-summary').textContent = text;
  }

  function renderCharts() {
    const forever = state.forever;
    $('legend-exact').textContent = forever ? 'Exact, if the walk never stops' : 'Exact, by step ' + state.n;
    $('legend-sim').textContent = forever ? 'This batch, by step ' + formatInt(HORIZON) : 'This batch, by step ' + state.n;
    $('legend-horizon').hidden = !forever;
    $('legend-horizon-swatch').hidden = !forever;
    if (forever) $('legend-horizon').textContent = 'Exact, by step ' + formatInt(HORIZON);

    const when = forever ? 'eventually' : 'by step ' + state.n;
    const yLabel = 'Chance of falling ' + when;
    $('chart-p-title').textContent = 'What if he’s more likely to step right?';
    $('chart-x-title').textContent = 'What if he starts farther away?';

    drawLineChart($('chart-p'), {
      curves: state.curves.p,
      xMin: 0,
      xMax: 1,
      current: 1 - state.p,
      sim: state.sim.fallRate,
      xTicks: [
        { x: 0, label: '0%' },
        { x: 0.5, label: '50%' },
        { x: 1, label: '100%' }
      ],
      xLabel: 'Chance of stepping right', yLabel, percentAxis: true,
      width: Math.max(240, $('chart-p').clientWidth), height: 230
    });
    const xCurve = state.curves.x;
    const xTicks = Array.from({ length: 5 }, (_, i) => {
      const x = Math.max(1, Math.round(xCurve.maxX * i / 4));
      return { x, label: String(x) };
    });
    drawLineChart($('chart-x'), {
      curves: xCurve,
      xMin: 1,
      xMax: xCurve.maxX,
      current: state.x,
      sim: state.sim.fallRate,
      xTicks,
      xLabel: 'Starting distance (steps)', yLabel, percentAxis: true,
      width: Math.max(240, $('chart-x').clientWidth), height: 230
    });

    const pExact = forever ? math.eventualFall(state.p, state.x) : math.firstPassage(state.p, state.x, state.n).total;
    $('chart-p-note').textContent = lineNote('p', pExact);
    const xExact = forever ? math.eventualFall(state.p, state.x) : math.firstPassage(state.p, state.x, state.n).total;
    $('chart-x-note').textContent = lineNote('x', xExact);

    renderFallChart();
    renderPositionChart();
  }

  function lineNote(which, exact) {
    const here = which === 'p' ? 'With a ' + rightLabel(1 - state.p) + ' chance of stepping right' : 'Starting ' + distanceLabel(state.x) + ' away';
    if (!state.forever) {
      return here + ', the chance is ' + formatProb(exact) + '. The orange dot shows the fraction who fell in this batch.';
    }
    const byStop = state.exact.fp.total;
    return 'The solid line allows unlimited steps. The dashed line stops at ' + formatInt(HORIZON) + ', the same as the simulated walks. ' + here + ', the chance of falling by then is ' + formatProb(byStop) + '.';
  }

  function renderFallChart() {
    const plot = $('chart-time-plot');
    const story = $('forever-story');
    const toggle = $('fall-toggle');
    if (state.forever) {
      plot.hidden = true;
      toggle.hidden = true;
      story.hidden = false;
      $('chart-time-note').hidden = true;
      plot.replaceChildren();
      fillForeverStory(story);
      $('chart-time-title').textContent = 'If the walk never stops';
      return;
    }
    plot.hidden = false;
    toggle.hidden = false;
    story.hidden = true;
    $('chart-time-note').hidden = false;
    story.replaceChildren();
    $('chart-time-title').textContent = 'When does he fall?';
    const fp = state.exact.fp;
    const bins = timeBins(fp.points, 28);
    const eventual = state.exact.eventual;
    const later = Math.max(0, eventual - fp.total);
    const never = Math.max(0, 1 - eventual);
    const conditional = state.fallView === 'conditional';
    const bars = bins.map((bin) => ({
      label: bin.label,
      exact: conditional ? (fp.total > 0 ? bin.prob / fp.total : 0) : bin.prob,
      sim: simBin(bin.lo, bin.hi, conditional),
      tone: 'time'
    }));
    if (!conditional) {
      if (later > 0.0008) bars.push({ label: 'later', exact: later, sim: null, tone: 'later' });
      if (never > 0.0008 || math.regime(state.p) === 'away') {
        bars.push({ label: 'never', exact: never, sim: null, tone: 'never' });
      }
    }
    if (conditional && fp.total <= 0) {
      plot.replaceChildren();
      $('chart-time-note').textContent = 'With these settings nobody can fall by step ' + state.n + '.';
      return;
    }
    drawBars(plot, bars);
    $('chart-time-note').textContent = conditional ? conditionalNote(fp) : massNote(fp, later, never);
  }

  function conditionalNote(fp) {
    let text = 'Among the walks that fall by step ' + state.n + ', how many fall at each time? The blue bars add up to 100%.';
    if (state.sim.fell) text += ' The dots show the timing of the ' + state.sim.fell + ' simulated falls.';
    else text += ' Nobody fell in this batch, so there are no orange dots.';
    return text;
  }

  function massNote(fp, later, never) {
    let text = 'Pick a step or range along the bottom. The height of its blue bar is the chance he first falls there. Together the timing bars add up to ' + formatProb(fp.total) + ', the chance of falling by step ' + state.n + '.';
    if (later > 0.0008) text += ' “Later” counts walks that reach the cliff after step ' + state.n + '.';
    if (math.regime(state.p) === 'away') text += ' “Never” counts the walks that escape for good. Their share is ' + formatProb(never) + '.';
    return text;
  }

  function fillForeverStory(host) {
    host.replaceChildren();
    const eventual = state.exact.eventual;
    const byStop = state.exact.fp.total;
    const later = Math.max(0, eventual - byStop);
    const never = Math.max(0, 1 - eventual);
    const reg = math.regime(state.p);

    const lead = document.createElement('p');
    lead.className = 'forever-lead';
    lead.textContent = 'His chance of eventually falling is ' + formatProb(eventual) + '.';
    host.append(lead);

    const bar = document.createElement('div');
    bar.className = 'composition';
    bar.setAttribute('aria-hidden', 'true');
    [['by', byStop], ['later', later], ['never', never]].forEach((part) => {
      if (part[1] <= 0.0005) return;
      const span = document.createElement('span');
      span.className = part[0];
      span.style.flexGrow = String(Math.max(part[1], 0.004));
      bar.append(span);
    });
    host.append(bar);

    const list = document.createElement('ul');
    list.className = 'mass-list';
    addMass(list, 'Fallen by step ' + formatInt(HORIZON), formatProb(byStop) + ' exact. This batch: ' + formatProb(state.sim.fallRate) + '.');
    addMass(list, 'Falls after that step', formatProb(later) + ' exact.');
    addMass(list, 'Never falls', formatProb(never) + '.');
    host.append(list);

    const note = document.createElement('p');
    if (reg === 'fair') {
      note.textContent = 'The average time to fall is infinite. Even a simulation that ran for a million steps would cut off some of the longest walks.';
    } else if (reg === 'toward') {
      note.textContent = 'On average it takes him ' + formatSteps(state.exact.mean.value) + ' steps to fall.';
    } else {
      note.textContent = 'If he’s still walking when the simulation ends, we can’t tell from that walk alone whether he’ll ever come back.';
    }
    host.append(note);
    $('chart-time-note').textContent = '';
  }

  function addMass(list, name, detail) {
    const li = document.createElement('li');
    const strong = document.createElement('strong');
    strong.textContent = name + '. ';
    li.append(strong, document.createTextNode(detail));
    list.append(li);
  }

  function renderPositionChart() {
    const steps = state.steps;
    $('chart-pos-title').textContent = 'Where he is after ' + formatInt(steps) + ' steps';
    const bars = positionBars(state.exact.dist, state.sim.finals);
    drawBars($('chart-pos'), bars);
    const spike = state.exact.dist.fallen;
    let note = 'Everyone who has fallen stays in the bar at 0. The other bars show how far the remaining walkers are from the edge. The calculated share at 0 is ' + formatProb(spike) + '.';
    if (state.forever) note += ' This chart shows positions at step ' + formatInt(HORIZON) + '.';
    $('chart-pos-note').textContent = note;
  }

  function timeBins(points, maxBins) {
    if (!points.length) return [];
    if (points.length <= maxBins) {
      return points.map((pt) => ({ lo: pt.t, hi: pt.t, prob: pt.prob, label: String(pt.t) }));
    }
    const size = Math.ceil(points.length / maxBins);
    const bins = [];
    for (let i = 0; i < points.length; i += size) {
      const slice = points.slice(i, i + size);
      let prob = 0;
      for (let j = 0; j < slice.length; j++) prob += slice[j].prob;
      const lo = slice[0].t;
      const hi = slice[slice.length - 1].t;
      bins.push({ lo, hi, prob, label: lo === hi ? String(lo) : lo + '–' + hi });
    }
    return bins;
  }

  function simBin(lo, hi, conditional) {
    const times = state.sim.fallTimes;
    let hits = 0;
    for (let i = 0; i < times.length; i++) {
      const t = times[i];
      if (t != null && t >= lo && t <= hi) hits += 1;
    }
    const denom = conditional ? state.sim.fell : times.length;
    return denom ? hits / denom : 0;
  }

  function positionBars(dist, finals) {
    let maxY = 1;
    for (let i = 0; i < dist.at.length; i++) if (dist.at[i].y > maxY) maxY = dist.at[i].y;
    const count = finals.length || 1;
    const bars = [];
    function push(lo, hi, label, exact, tone) {
      let hits = 0;
      for (let i = 0; i < finals.length; i++) {
        const pos = finals[i];
        if (pos >= lo && pos <= hi) hits += 1;
      }
      bars.push({ label, exact, sim: hits / count, tone });
    }
    push(0, 0, '0', dist.fallen, 'cliff');
    if (maxY <= 26) {
      const lookup = new Map();
      for (let i = 0; i < dist.at.length; i++) lookup.set(dist.at[i].y, dist.at[i].prob);
      for (let y = 1; y <= maxY; y++) push(y, y, String(y), lookup.get(y) || 0, 'time');
    } else {
      const width = Math.ceil(maxY / 22);
      for (let lo = 1; lo <= maxY; lo += width) {
        const hi = Math.min(maxY, lo + width - 1);
        let exact = 0;
        for (let i = 0; i < dist.at.length; i++) {
          const row = dist.at[i];
          if (row.y >= lo && row.y <= hi) exact += row.prob;
        }
        push(lo, hi, lo === hi ? String(lo) : lo + '–' + hi, exact, 'time');
      }
    }
    return bars;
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
    const yTicks = spec.percentAxis ? [0, 0.25, 0.5, 0.75, 1] : [0, 0.5, 1];
    yTicks.forEach((tick) => {
      svg.append(svgEl('line', {
        x1: m.l, x2: w - m.r, y1: Y(tick), y2: Y(tick),
        stroke: tick === 0 ? INK : LINE, 'stroke-width': 1
      }));
      svg.append(svgText(m.l - 8, Y(tick) + 4, spec.percentAxis ? (100 * tick) + '%' : formatProb(tick), {
        'text-anchor': 'end', fill: INK, 'font-size': '12'
      }));
    });

    svg.append(svgEl('line', {
      x1: X(spec.current), x2: X(spec.current), y1: m.t, y2: m.t + plotH,
      stroke: '#c5cbbd', 'stroke-width': 1, 'stroke-dasharray': '2 3'
    }));

    function poly(points, dash) {
      if (!points.length) return;
      const d = points.map((pt, i) => (i ? 'L' : 'M') + X(pt.x).toFixed(2) + ',' + Y(pt.y).toFixed(2)).join('');
      svg.append(svgEl('path', {
        d, fill: 'none', stroke: BLUE, 'stroke-width': dash ? 1.6 : 2.25,
        'stroke-dasharray': dash ? '5 4' : 'none', 'stroke-linejoin': 'round', 'stroke-linecap': 'round'
      }));
    }
    poly(spec.curves.points, false);
    if (spec.curves.horizonPoints) poly(spec.curves.horizonPoints, true);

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

  function drawBars(host, bars) {
    host.replaceChildren();
    if (!bars.length) return;
    const w = 640;
    const h = 250;
    const m = { l: 46, r: 10, t: 14, b: 42 };
    const svg = svgEl('svg', { viewBox: '0 0 ' + w + ' ' + h, 'aria-hidden': 'true' });
    let yMax = 0.02;
    bars.forEach((bar) => {
      yMax = Math.max(yMax, bar.exact || 0, bar.sim || 0);
    });
    yMax = Math.min(1, yMax * 1.12);
    const plotW = w - m.l - m.r;
    const plotH = h - m.t - m.b;
    const Y = (y) => m.t + (1 - y / yMax) * plotH;
    const gap = bars.length > 18 ? 2 : 3;
    const barW = Math.max(1, (plotW - gap * (bars.length - 1)) / bars.length);

    svg.append(svgEl('line', {
      x1: m.l, x2: w - m.r, y1: Y(0), y2: Y(0), stroke: LINE, 'stroke-width': 1
    }));
    svg.append(svgText(m.l - 8, Y(yMax) + 4, formatProb(yMax), {
      'text-anchor': 'end', fill: INK, 'font-size': '12', 'font-family': 'Georgia, serif'
    }));
    svg.append(svgText(m.l - 8, Y(0) + 4, '0', {
      'text-anchor': 'end', fill: INK, 'font-size': '12', 'font-family': 'Georgia, serif'
    }));

    const every = bars.length <= 14 ? 1 : bars.length <= 24 ? 2 : Math.ceil(bars.length / 10);
    bars.forEach((bar, i) => {
      const x = m.l + i * (barW + gap);
      const fill = bar.tone === 'cliff' ? ORANGE : bar.tone === 'never' ? '#e4c7b4' : bar.tone === 'later' ? '#c5d0f4' : '#c9d4f6';
      const stroke = bar.tone === 'cliff' || bar.tone === 'never' ? ORANGE : bar.tone === 'later' ? '#8aa0e0' : BLUE;
      const top = Y(bar.exact || 0);
      const base = Y(0);
      svg.append(svgEl('rect', {
        x: x.toFixed(2), y: top.toFixed(2), width: barW.toFixed(2), height: Math.max(0, base - top).toFixed(2),
        fill, stroke, 'stroke-width': 1
      }));
      if (bar.sim != null) {
        svg.append(svgEl('circle', {
          cx: (x + barW / 2).toFixed(2), cy: Y(bar.sim).toFixed(2), r: Math.min(3.2, barW / 2),
          fill: ORANGE
        }));
      }
      const special = bar.tone === 'cliff' || bar.tone === 'later' || bar.tone === 'never';
      if (special || i % every === 0) {
        svg.append(svgText(x + barW / 2, h - 18, bar.label, {
          'text-anchor': 'middle', fill: INK, 'font-size': '11', 'font-family': 'Georgia, serif'
        }));
      }
    });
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

  function scrollToReadouts() {
    const node = $('readouts');
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    node.focus({ preventScroll: true });
    node.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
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
    $('fall-mass').addEventListener('click', () => { state.fallView = 'mass'; renderFallChart(); syncControls(); });
    $('fall-conditional').addEventListener('click', () => { state.fallView = 'conditional'; renderFallChart(); syncControls(); });

    document.querySelectorAll('[data-try]').forEach((button) => {
      button.addEventListener('click', () => {
        const name = button.getAttribute('data-try');
        state.forever = true;
        if (name === 'fair') state.p = 0.5;
        if (name === 'third-1') { state.p = 1 / 3; state.x = 1; }
        if (name === 'third-2') { state.p = 1 / 3; state.x = 2; }
        if (name === 'certain') state.p = 1;
        if (name === 'escape') state.p = 0;
        schedule(true);
        scrollToReadouts();
      });
    });

    let lastWidth = 0;
    if (window.ResizeObserver) {
      const observer = new ResizeObserver((entries) => {
        const width = entries[0].contentRect.width;
        if (Math.abs(width - lastWidth) < 2) return;
        lastWidth = width;
        if (state.sim) renderCharts();
      });
      observer.observe($('chart-p'));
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
        curves: { points }, xMin: 1, xMax: 8, current: x, selectedY: exact,
        sim: matchingBatch ? batch.fallRate : null, simX: start,
        xTicks: distances.map(value => ({ x: value, label: String(value) })),
        xLabel: 'Starting distance (steps)', yLabel: 'Chance of falling by step 40', percentAxis: true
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

  bind();
  bindGuide();
  compute();
})();
