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
    p: 0.5,
    x: 4,
    n: 40,
    forever: false,
    count: 200,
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

  function formatProb(p) {
    if (p == null || Number.isNaN(p)) return '—';
    if (p > 1 && p < 1 + 1e-6) p = 1;
    if (p < 0 && p > -1e-6) p = 0;
    if (Math.abs(p) < 5e-8) return '0';
    if (Math.abs(p - 1) < 5e-8) return '1';
    const fractions = [[1, 2], [1, 3], [2, 3], [1, 4], [3, 4], [1, 5], [2, 5], [3, 5], [4, 5], [1, 6], [5, 6], [1, 8], [3, 8], [5, 8], [7, 8], [1, 9], [1, 16], [1, 27], [1, 32]];
    for (let i = 0; i < fractions.length; i++) {
      const a = fractions[i][0];
      const b = fractions[i][1];
      if (Math.abs(p - a / b) < 1e-8) return a + '/' + b;
    }
    if (p < 0.0005) return '< 0.001';
    return p.toFixed(3);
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
    const t = String(text).trim();
    if (t === '1/2' || t === '.5' || t === '0.5') return 0.5;
    if (t === '1/3') return 1 / 3;
    if (t === '2/3') return 2 / 3;
    const v = Number(t);
    if (!Number.isFinite(v)) return null;
    return clamp(v, 0, 1);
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
    const buttons = document.querySelectorAll('[data-p]');
    buttons.forEach((button) => {
      const value = parseP(button.getAttribute('data-p'));
      const on = value != null && Math.abs(value - state.p) < 1e-10;
      button.classList.toggle('active', on);
      button.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function syncControls() {
    const slider = $('p-slider');
    const text = $('p-text');
    if (document.activeElement !== slider) slider.value = String(state.p);
    if (document.activeElement !== text) text.value = formatP(state.p);
    slider.setAttribute('aria-valuetext', formatP(state.p));
    $('q-readout').textContent = formatP(1 - state.p);
    const reg = math.regime(state.p);
    const drift = $('drift-label');
    drift.className = 'drift-label' + (reg === 'fair' ? '' : ' ' + reg);
    drift.textContent = reg === 'toward' ? 'Toward the cliff more often' : reg === 'away' ? 'Away from the cliff more often' : 'A fair coin';
    pChips();

    if (document.activeElement !== $('x-input')) $('x-input').value = String(state.x);
    if (document.activeElement !== $('n-input')) $('n-input').value = String(state.n);
    $('x-dec').disabled = state.x <= 1;
    $('x-inc').disabled = state.x >= 40;
    $('n-dec').disabled = state.forever || state.n <= 1;
    $('n-inc').disabled = state.forever || state.n >= 400;
    $('n-input').disabled = state.forever;
    $('n-stepper').classList.toggle('is-disabled', state.forever);

    $('mode-finite').classList.toggle('selected', !state.forever);
    $('mode-forever').classList.toggle('selected', state.forever);
    $('mode-finite').setAttribute('aria-pressed', state.forever ? 'false' : 'true');
    $('mode-forever').setAttribute('aria-pressed', state.forever ? 'true' : 'false');
    $('n-help').textContent = state.forever
      ? 'This asks whether he falls if you never stop the walk. The drawings still have to end, and they end at step ' + formatInt(HORIZON) + '.'
      : 'Stop asking after ' + state.n + (state.n === 1 ? ' step' : ' steps') + '. He needs at least ' + state.x + (state.x === 1 ? ' step' : ' steps') + ' to reach the cliff.';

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
    xs.push(state.p);
    xs.sort((a, b) => a - b);
    const points = [];
    const horizonPoints = [];
    let prev = null;
    for (let i = 0; i < xs.length; i++) {
      const p = xs[i];
      if (prev != null && Math.abs(p - prev) < 1e-12) continue;
      prev = p;
      points.push({
        x: p,
        y: forever ? math.eventualFall(p, state.x) : math.firstPassage(p, state.x, steps).total
      });
      if (forever) horizonPoints.push({ x: p, y: math.firstPassage(p, state.x, HORIZON).total });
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
      $('readout-note').textContent = 'The blue number and the orange one answer the same question: has he fallen within these ' + state.n + ' steps? They should be close. This batch has ' + formatInt(state.count) + ' walks. Draw new walks and the orange numbers move. The blue ones stay put.';
    }
  }

  function foreverReadoutNote() {
    const reg = math.regime(state.p);
    const stop = 'The walks in the picture are only followed to step ' + formatInt(HORIZON) + '. ';
    if (reg === 'fair') {
      return stop + 'The exact chance he falls, if you never stop him, is 1. The orange number only counts falls before that step, so it sits under 1, and the orange average stays finite. The people still walking are the long walks. They are what makes the true average infinite.';
    }
    if (reg === 'toward') {
      return stop + 'More of his steps point at the cliff, so he has almost always fallen well before that step. The orange chance of falling should sit on the exact value, 1.';
    }
    return stop + 'The exact chance he ever falls is (p/q)^x. Most walks that will fall have done so by that step. The ones still going are mostly people who never fall.';
  }

  function renderNotice() {
    const reg = math.regime(state.p);
    const notice = $('notice');
    notice.className = 'notice' + (reg === 'fair' ? '' : ' ' + reg);
    const body = $('notice-body');
    body.replaceChildren();
    let title = 'A fair coin, and he still falls';
    const paragraphs = [];
    if (reg === 'toward') {
      title = 'More steps point at the cliff';
      paragraphs.push('A step toward the cliff is now more likely than a step away. From any finite start, the chance he falls is 1. Starting farther away only delays it. The average wait is x / (2p − 1) steps, and then the edge wins.');
      paragraphs.push('Ease p down to a fair coin and the push is gone. He still falls almost surely, which means the chance he is still walking shrinks to 0. The average wait, though, becomes infinite.');
    } else if (reg === 'away') {
      if (!(state.p > 0)) {
        title = 'Every step walks him away';
        paragraphs.push('Right now p is 0, so he never steps toward the cliff. He starts a positive number of steps away, and every step adds one more. He does not fall. The chance is 0.');
        paragraphs.push('The nearby surprise is the fair coin. At p = 1/2 the escape disappears. He falls almost surely, which means the chance he is still out there shrinks to 0, and the average wait is infinite.');
      } else {
        title = 'More steps point away from the cliff';
        paragraphs.push('A step away is now the more common one. Ask whether starting farther from the edge can save him. It can. From x steps away, the chance he eventually falls is (p/q)^x, which is less than 1. The chance he never falls is 1 − (p/q)^x.');
        paragraphs.push('Each extra step of starting distance multiplies the danger by p/q. That number is smaller than 1, so the danger shrinks. Among the walks that do fall, the average time is x / (1 − 2p).');
        paragraphs.push('Put p back to 1/2 and the escape is gone. A fair coin makes him fall almost surely, meaning the chance he is still walking shrinks to 0, while the average wait is infinite.');
      }
    } else {
      paragraphs.push('Each step is a fair coin, so nothing pushes him toward the cliff or away from it. It is tempting to think he can wander off and never come back.');
      paragraphs.push('He cannot. From any finite start, the chance he falls is 1. The careful name for that is almost surely. It means the chance he is still walking, after a very long time, shrinks to 0. It shrinks slowly. One walk can stay out there for a long time. The share of walks still going gets smaller and smaller.');
      paragraphs.push('Then the surprise. He falls almost surely, and the average wait is still infinite. A few walks wander extremely far and last so long that they drag the average up without any ceiling. The average never settles.');
    }
    $('notice-title').textContent = title;
    paragraphs.forEach((text) => {
      const p = document.createElement('p');
      p.textContent = text;
      body.append(p);
    });
  }

  function renderRightNow() {
    const q = 1 - state.p;
    const ev = state.exact.eventual;
    const within = state.exact.fp.total;
    const mean = state.exact.mean;
    const bits = ['He starts ' + state.x + ' steps from the cliff. p = ' + formatP(state.p) + ', so a step toward the cliff has that chance, and q = ' + formatP(q) + '.'];
    if (mean.kind === 'never') {
      bits.push('Every step walks him away from the cliff. If the walk never stops, the chance he falls is 0.');
    } else if (math.regime(state.p) === 'away') {
      bits.push('If the walk never stops, he falls with chance (p/q)^x = ' + formatProb(ev) + '. The chance he never falls is ' + formatProb(1 - ev) + '.');
      if (mean.value != null) bits.push('Among the ones who do fall, the average wait is ' + formatSteps(mean.value) + ' steps.');
    } else if (math.regime(state.p) === 'fair') {
      bits.push('If the walk never stops, the chance he falls is 1. The average wait is infinite.');
    } else {
      bits.push('If the walk never stops, the chance he falls is 1. The average wait is ' + formatSteps(mean.value) + ' steps.');
    }
    if (!state.forever) {
      bits.push('Within ' + state.n + ' steps, the exact chance he has already fallen is ' + formatProb(within) + '.');
      if (state.exact.fp.meanGiven != null) {
        bits.push('Among those who have fallen by then, the average wait is ' + formatSteps(state.exact.fp.meanGiven) + ' steps.');
      }
    }
    $('right-now').textContent = bits.join(' ');
  }

  function announce() {
    const text = 'Chance of a step toward the cliff, ' + formatP(state.p)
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

    $('chart-p-title').textContent = forever
      ? 'Does he fall in the end, as p changes?'
      : 'Has he fallen by step ' + state.n + ', as p changes?';
    $('chart-x-title').textContent = forever
      ? 'Does he fall in the end, as his start changes?'
      : 'Has he fallen by step ' + state.n + ', as his start changes?';

    drawLineChart($('chart-p'), {
      curves: state.curves.p,
      xMin: 0,
      xMax: 1,
      current: state.p,
      sim: state.sim.fallRate,
      xTicks: [
        { x: 0, label: '0' },
        { x: 0.5, label: '1/2' },
        { x: 1, label: '1' }
      ],
      xLabel: 'p'
    });
    const xCurve = state.curves.x;
    const xTicks = [];
    const tick = xCurve.maxX > 16 ? 4 : 2;
    for (let x = 1; x <= xCurve.maxX; x += tick) xTicks.push({ x, label: String(x) });
    if (xTicks[xTicks.length - 1].x !== xCurve.maxX) xTicks.push({ x: xCurve.maxX, label: String(xCurve.maxX) });
    drawLineChart($('chart-x'), {
      curves: xCurve,
      xMin: 1,
      xMax: xCurve.maxX,
      current: state.x,
      sim: state.sim.fallRate,
      xTicks,
      xLabel: 'x'
    });

    const pExact = forever ? math.eventualFall(state.p, state.x) : math.firstPassage(state.p, state.x, state.n).total;
    $('chart-p-note').textContent = lineNote('p', pExact);
    const xExact = forever ? math.eventualFall(state.p, state.x) : math.firstPassage(state.p, state.x, state.n).total;
    $('chart-x-note').textContent = lineNote('x', xExact);

    renderFallChart();
    renderPositionChart();
  }

  function lineNote(which, exact) {
    const here = which === 'p' ? 'At this p' : 'At this start';
    if (!state.forever) {
      return 'The curve is the exact chance he has already fallen by step ' + state.n + '. ' + here + ', that chance is ' + formatProb(exact) + '. This batch of walks got ' + formatProb(state.sim.fallRate) + '. The dot should sit on the curve, give or take the luck of a finite batch.';
    }
    const byStop = math.firstPassage(state.p, state.x, HORIZON).total;
    return 'The solid curve is the chance he falls if the walk never stops. The dashed curve is the exact chance he has fallen by step ' + formatInt(HORIZON) + '. ' + here + ', the dashed chance is ' + formatProb(byStop) + ', and the dot, this batch, is ' + formatProb(state.sim.fallRate) + '. The dot should sit on the dashed curve. The gap up to the solid curve is the people who fall later than the drawing shows.';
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
      $('chart-time-note').textContent = 'Nobody can fall within ' + state.n + ' steps from this start, so there is nothing to spread out yet. He needs at least ' + state.x + ' steps to reach the cliff.';
      return;
    }
    drawBars(plot, bars);
    $('chart-time-note').textContent = conditional ? conditionalNote(fp) : massNote(fp, later, never);
  }

  function conditionalNote(fp) {
    let text = 'These bars are only the walks that fall within ' + state.n + ' steps. They show how those fall times spread out, and they add up to 1. The exact chance of having fallen by then is ' + formatProb(fp.total) + '.';
    if (state.sim.fell) text += ' The orange dots are that same group in this batch (' + state.sim.fell + ' falls).';
    else text += ' None of these walks have fallen yet, so there is no orange dot to place.';
    return text;
  }

  function massNote(fp, later, never) {
    let text = 'Each blue bar is the exact chance that his first fall happens in that stretch of steps. Together they add to ' + formatProb(fp.total) + '. The orange dots are this batch, as a share of all ' + formatInt(state.count) + ' walks.';
    if (later > 0.0008) text += ' Later is the exact chance he falls after step ' + state.n + ', which is ' + formatProb(later) + '.';
    if (math.regime(state.p) === 'away') {
      text += ' Never is different. It is the chance he never falls, ' + formatProb(never) + ', which is 1 − (p/q)^x. A walk that is still going might be late, or it might be gone for good. This batch cannot tell those apart yet.';
    } else if (math.isFair(state.p)) {
      text += ' With a fair coin, later is the start of a tail that has no last step. He does fall in the end, and the average of those times is infinite.';
    } else {
      text += ' When more steps point at the cliff, later shrinks toward 0 as you give him more steps, and never stays empty.';
    }
    text += ' Switch to just the ones who fell, and those timed bars get stretched so the shape is easier to see.';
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
    if (reg === 'away') lead.textContent = 'If the walk never stops, he falls with chance (p/q)^x, which comes to ' + formatProb(eventual) + '.';
    else lead.textContent = 'If the walk never stops, he falls with chance ' + formatProb(eventual) + '.';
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
    addMass(list, 'Falls after that step', formatProb(later) + ' exact. A picture has to stop somewhere. This is the part it cuts off.');
    addMass(list, 'Never falls', reg === 'away'
      ? formatProb(never) + '. That is 1 − (p/q)^x. These walks get away. They are not just late.'
      : formatProb(never) + '. When p is 1/2 or more, this share is 0.');
    host.append(list);

    const note = document.createElement('p');
    if (reg === 'fair') {
      note.textContent = 'A bar chart of fall times wants a last bar. A walk that never stops does not have one. He falls almost surely, which means the chance he is still walking shrinks to 0, so the piece that falls after the stop is a tail with no end, and the average of those times is infinite. The drawing stops at step ' + formatInt(HORIZON) + '. The question does not. That is why the average in this batch stays finite: the walks that would pull the true average to infinity have not finished.';
    } else if (reg === 'toward') {
      note.textContent = 'When more steps point at the cliff, almost nobody is left after step ' + formatInt(HORIZON) + ', so a bar chart would have almost nothing left to draw. The chance he falls is 1, and the average wait is finite: ' + formatSteps(state.exact.mean.value) + ' steps.';
    } else {
      note.textContent = 'Cut the story off at a finite step and two leftovers get mixed: walks that fall very late, and walks that never fall. Only the second is the escape, 1 − (p/q)^x. The chance he survives forever is ' + formatProb(never) + '.';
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
    let note = 'The bar at 0 is the cliff. Exact share who have fallen: ' + formatProb(spike) + '. This batch: ' + formatProb(state.sim.fallRate) + '. The other bars are walks that have stayed off the cliff the whole time. Give him more steps, and more of that share slides into the cliff.';
    if (state.forever) {
      note += ' This frame is step ' + formatInt(HORIZON) + ', not forever. If the walk never stops and p is at least 1/2, everyone ends at the cliff. If more steps point away, the survivors walk off and never settle in one place. Their share is ' + formatProb(1 - state.exact.eventual) + '.';
    }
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
    const w = 640;
    const h = 250;
    const m = { l: 46, r: 14, t: 14, b: 36 };
    const svg = svgEl('svg', { viewBox: '0 0 ' + w + ' ' + h, 'aria-hidden': 'true' });
    const plotW = w - m.l - m.r;
    const plotH = h - m.t - m.b;
    const X = (x) => m.l + ((x - spec.xMin) / (spec.xMax - spec.xMin || 1)) * plotW;
    const Y = (y) => m.t + (1 - clamp(y, 0, 1)) * plotH;

    [0, 0.5, 1].forEach((tick) => {
      svg.append(svgEl('line', {
        x1: m.l, x2: w - m.r, y1: Y(tick), y2: Y(tick),
        stroke: LINE, 'stroke-width': 1
      }));
      svg.append(svgText(m.l - 8, Y(tick) + 4, tick === 0.5 ? '1/2' : String(tick), {
        'text-anchor': 'end', fill: INK, 'font-size': '12', 'font-family': 'Georgia, serif'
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
    if (state.forever && spec.curves.horizonPoints) poly(spec.curves.horizonPoints, true);

    svg.append(svgEl('circle', {
      cx: X(spec.current), cy: Y(spec.sim), r: 5.5, fill: ORANGE, stroke: '#fcfcf8', 'stroke-width': 1.5
    }));

    spec.xTicks.forEach((tick) => {
      svg.append(svgText(X(tick.x), h - 12, tick.label, {
        'text-anchor': 'middle', fill: INK, 'font-size': '12', 'font-family': 'Georgia, serif'
      }));
    });
    svg.append(svgText(m.l, h - 2, spec.xLabel, {
      fill: INK, 'font-size': '12', 'font-family': 'Georgia, Times New Roman, serif', 'font-style': 'italic'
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
      ? 'The one we are watching fell at step ' + heroFellAt + ', and he has stopped.'
      : (t === 0
        ? 'The one we are watching starts ' + heroPos + ' steps from the cliff.'
        : 'The one we are watching is ' + heroPos + ' steps from the cliff, after ' + t + (t === 1 ? ' step.' : ' steps.'));
    const cloud = still + ' of ' + formatInt(state.count) + ' walks are still on the path. You can see ' + paths.length + ' of them.';
    const frame = clipped ? ' Someone has walked past the edge of the picture. That edge is only the frame, not a wall.' : '';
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

  function setForever(on) {
    state.forever = on;
    schedule(true);
  }

  function scrollToReadouts() {
    const node = $('readouts');
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    node.focus({ preventScroll: true });
    node.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  }

  function bind() {
    $('p-slider').addEventListener('input', () => {
      state.p = clamp(Number($('p-slider').value), 0, 1);
      if (document.activeElement !== $('p-text')) $('p-text').value = formatP(state.p);
      $('q-readout').textContent = formatP(1 - state.p);
      schedule(false);
    });
    $('p-text').addEventListener('change', () => {
      const parsed = parseP($('p-text').value);
      if (parsed == null) {
        $('p-text').value = formatP(state.p);
        return;
      }
      state.p = parsed;
      schedule(true);
    });
    document.querySelectorAll('[data-p]').forEach((button) => {
      button.addEventListener('click', () => {
        state.p = parseP(button.getAttribute('data-p'));
        schedule(true);
      });
    });

    function bindInt(input, key, lo, hi) {
      input.addEventListener('change', () => {
        const v = parseInt(input.value, 10);
        if (!Number.isInteger(v)) {
          input.value = String(state[key]);
          return;
        }
        state[key] = clamp(v, lo, hi);
        schedule(true);
      });
    }
    bindInt($('x-input'), 'x', 1, 40);
    bindInt($('n-input'), 'n', 1, 400);
    $('x-dec').addEventListener('click', () => { state.x = Math.max(1, state.x - 1); schedule(true); });
    $('x-inc').addEventListener('click', () => { state.x = Math.min(40, state.x + 1); schedule(true); });
    $('n-dec').addEventListener('click', () => { if (!state.forever) { state.n = Math.max(1, state.n - 1); schedule(true); } });
    $('n-inc').addEventListener('click', () => { if (!state.forever) { state.n = Math.min(400, state.n + 1); schedule(true); } });

    $('mode-finite').addEventListener('click', () => setForever(false));
    $('mode-forever').addEventListener('click', () => setForever(true));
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
    const stage = $('stage');
    if (window.ResizeObserver) {
      const observer = new ResizeObserver((entries) => {
        const width = entries[0].contentRect.width;
        if (Math.abs(width - lastWidth) < 2) return;
        lastWidth = width;
        if (state.sim) drawStage();
      });
      observer.observe(stage);
    }
  }

  bind();
  compute();
})();
