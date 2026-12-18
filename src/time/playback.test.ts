import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MapDiagnostics } from '../map/diagnostics';
import * as engine from '../simulation/engine';
import { nextRandom } from '../simulation/random';
import { createSimulation, serializeSimulation } from '../simulation/state';
import { loadScenario } from '../simulation/war/scenario.fixture';
import { Playback } from './playback';

const initial = createSimulation(42);
let page: EventTarget & { hidden: boolean };
let frames: Map<number, FrameRequestCallback>;
let clock: Playback;
let diagnostics: MapDiagnostics;
const notify = vi.fn<() => void>();
let unsubscribe: () => void;

beforeEach(() => {
  page = Object.assign(new EventTarget(), { hidden: false });
  vi.stubGlobal('document', page);
  vi.stubGlobal('window', new EventTarget());
  frames = new Map();
  let id = 0;
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => {
    frames.set(++id, fn);
    return id;
  });
  vi.stubGlobal('cancelAnimationFrame', (key: number) => frames.delete(key));
  vi.spyOn(performance, 'now').mockReturnValue(0);
  diagnostics = new MapDiagnostics();
  clock = new Playback(initial, diagnostics);
  notify.mockClear();
  unsubscribe = clock.subscribe(notify);
});

afterEach(() => {
  unsubscribe();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function frame(now: number) {
  expect(frames.size).toBe(1);
  const callback = [...frames.values()][0]!;
  frames.clear();
  callback(now);
}

function begin(speed: 1 | 5 | 10 | 30) {
  clock.setSpeed(speed);
  clock.play();
  frame(0);
}

describe('playback', () => {
  it('starts paused with an unconsumed seed and restricts the normal controller', () => {
    const normal = new Playback(initial);
    expect(normal.snapshot()).toMatchObject({
      playing: false, speed: 1, simulation: {
        tickCount: 0, currentDate: '2026-12-06', rng: { state: 42, initialSeed: 42 },
      },
    });
    normal.setSpeed(10);
    expect(() => normal.setSpeed(30)).toThrow();
    expect(normal.snapshot().speed).toBe(10);
    expect(normal.snapshot().simulation).toBe(initial);
    expect(frames.size).toBe(0);
  });

  it.each([1, 5, 10, 30] as const)('runs at %i× with identical results for 30 ticks', speed => {
    begin(speed);
    for (let i = 1; i <= 1800 / speed; i++) frame(i * 1000 / 60);
    const { simulation } = clock.snapshot();
    expect(simulation).toEqual(engine.advanceTicks(initial, 30).state);
    expect(simulation.world).toBe(initial.world);
    expect(simulation.rng.initialSeed).toBe(initial.rng.initialSeed);
    expect(simulation.ai.records.every(row => row.lastEvaluationTick === 28)).toBe(true);
  });

  it('does not round fractional day intervals over a long 30× run', () => {
    begin(30);
    for (let i = 1; i <= 9000; i++) {
      const callback = [...frames.values()][0]!;
      frames.clear();
      callback(i * 1000 / 30);
    }
    expect(clock.snapshot().simulation.tickCount).toBe(9000);
  }, 60_000);

  it('invalidates old callbacks, elapsed time and pending fractions on speed changes and pause', () => {
    begin(5);
    frame(190);
    const stale = [...frames.values()][0]!;
    clock.setSpeed(10);
    clock.play();
    stale(10000);
    frame(5000);
    frame(5099);
    expect(clock.snapshot().simulation).toBe(initial);
    clock.pause();
    clock.pause();
    clock.play();
    clock.play();
    frame(9000);
    frame(9100);
    expect(clock.snapshot().simulation.tickCount).toBe(1);
    clock.pause();
    expect(frames.size).toBe(0);
  });

  it('emits once for four ticks and drains only the carried remainder', () => {
    begin(30);
    notify.mockClear();
    frame(250);
    expect(clock.snapshot().simulation.tickCount).toBe(4);
    expect(notify).toHaveBeenCalledTimes(1);
    frame(251);
    expect(clock.snapshot().simulation.tickCount).toBe(7);
    frame(267);
    expect(clock.snapshot().simulation.tickCount).toBe(8);
  });

  it.each([4, 6])('keeps the first tick after spending %i ms and defers the next', cost => {
    begin(10);
    vi.mocked(performance.now).mockReturnValueOnce(0).mockReturnValueOnce(cost);
    frame(200);
    expect(clock.snapshot().simulation.tickCount).toBe(1);
    frame(201);
    expect(clock.snapshot().simulation.tickCount).toBe(2);
  });

  it('preserves the last success on a later engine exception and stops scheduling', () => {
    begin(30);
    const first = engine.advanceTick(initial);
    const tick = vi.spyOn(engine, 'advanceTick').mockReturnValueOnce(first).mockImplementation(() => {
      throw new Error('test failure');
    });
    notify.mockClear();
    frame(200);
    expect(tick).toHaveBeenCalledTimes(2);
    expect(clock.snapshot()).toMatchObject({ playing: false, reason: 'error' });
    expect(clock.snapshot().simulation).toBe(first.state);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(frames.size).toBe(0);
  });

  it('S21 · stops at the last completed day if monthly statistics fail in the same frame', () => {
    unsubscribe();
    const start = engine.advanceTicks(initial, 24).state;
    const rows = [...start.countryStats];
    rows[rows.length - 1] = { ...rows.at(-1)!, economyMilli: -1 };
    clock = new Playback({ ...start, countryStats: rows }, diagnostics);
    unsubscribe = clock.subscribe(notify);
    begin(30);
    notify.mockClear();
    frame(150);
    const { simulation, reason, playing } = clock.snapshot();
    expect([reason, playing, simulation.tickCount, simulation.currentDate]).toEqual(['error', false, 25, '2026-12-31']);
    expect(simulation.countryStats).toBe(rows);
    expect(simulation.world).toBe(initial.world);
    expect(simulation.rng).toBe(start.rng);
    expect(simulation.ai).toBe(start.ai);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(frames.size).toBe(0);
  });

  it('finishes the last date exactly once, then restricts play even after a speed change', () => {
    clock.restore(serializeSimulation(createSimulation(9, { startDate: '9999-12-30' })));
    const tick = vi.spyOn(engine, 'advanceTick');
    begin(30);
    frame(250);
    expect(clock.snapshot()).toMatchObject({
      reason: 'end', playing: false, simulation: { currentDate: '9999-12-31', tickCount: 1 },
    });
    clock.setSpeed(5);
    clock.play();
    expect(frames.size).toBe(0);
    expect(tick).toHaveBeenCalledTimes(1);
  });

  it('restores a saved clock and RNG into a fresh paused session and discards stale callbacks', () => {
    begin(30);
    frame(250);
    const stale = [...frames.values()][0]!;
    const saved = { ...clock.snapshot().simulation, rng: nextRandom(initial.rng).rng };
    const json = serializeSimulation(saved);
    expect(JSON.parse(json)).not.toHaveProperty('speed');
    expect(JSON.parse(json)).not.toHaveProperty('playing');
    expect(() => clock.restore('{')).toThrow();
    expect(clock.snapshot().playing).toBe(true);
    clock.restore(json);
    stale(500);
    expect(clock.snapshot()).toEqual({ simulation: saved, playing: false, reason: null, speed: 1 });
    expect(frames.size).toBe(0);
    clock.play();
    frame(9000);
    frame(9250);
    expect(clock.snapshot().simulation).toEqual(saved);
  });
});

describe('page lifecycle', () => {
  it.each(['visibilitychange', 'pagehide', 'pageshow'])('pauses on %s and requires explicit replay', event => {
    begin(10);
    frame(95);
    window.dispatchEvent(new Event('resize'));
    expect(clock.snapshot().playing).toBe(true);
    if (event === 'visibilitychange') {
      page.hidden = true;
      page.dispatchEvent(new Event(event));
      clock.play();
      page.hidden = false;
      page.dispatchEvent(new Event(event));
    } else {
      window.dispatchEvent(new Event(event));
    }
    expect(clock.snapshot()).toMatchObject({ playing: false, reason: 'background' });
    window.dispatchEvent(new Event('pageshow'));
    expect(frames.size).toBe(0);
    clock.play();
    frame(10000);
    frame(10099);
    expect(clock.snapshot().simulation).toBe(initial);
  });

  it('checks visibility inside a scheduled frame', () => {
    begin(10);
    page.hidden = true;
    frame(200);
    expect(clock.snapshot().simulation).toBe(initial);
    expect(frames.size).toBe(0);
  });

  it('cleans up successive subscriptions, including a queued frame on unmount', () => {
    const removed = vi.spyOn(window, 'removeEventListener');
    const detached = vi.spyOn(page, 'removeEventListener');
    unsubscribe();
    unsubscribe = clock.subscribe(notify);
    begin(10);
    const stale = [...frames.values()][0]!;
    unsubscribe();
    stale(200);
    expect(removed).toHaveBeenCalledTimes(4);
    expect(detached).toHaveBeenCalledTimes(2);
    expect(frames.size).toBe(0);
    expect(clock.snapshot().simulation).toBe(initial);
  });

  it.each([-1, NaN, Infinity, 1000, 5000])('stops on invalid or delayed frame %s', time => {
    begin(10);
    frame(time);
    expect(clock.snapshot()).toMatchObject({ playing: false, reason: 'gap' });
    expect(clock.snapshot().simulation).toBe(initial);
    expect(frames.size).toBe(0);
  });
});

describe('playback statistics', () => {
  it('AI-31 / 47 · records weekly choices, retained plans and combined timing without changing the saved simulation', () => {
    const start = createSimulation(42, { startDate: '2026-12-11' });
    clock.restore(serializeSimulation(start));
    let time = 0;
    vi.mocked(performance.now).mockImplementation(() => time += 0.25);
    diagnostics.start();
    begin(10);
    const weekDurations: number[] = [];
    for (let tick = 1; tick <= 21; tick++) {
      const before = time;
      frame(tick * 100);
      // Exclude the frame budget timestamp and the start timestamp, but include
      // all clock calls made by the engine, including war timing.
      if (tick % 7 === 0) weekDurations.push(time - before - 0.5);
      if (tick === 6) expect(diagnostics.weeklySnapshot()).toBeNull();
      if (tick === 14) expect(diagnostics.weeklySnapshot()).toMatchObject({
        evaluated: 202, excluded: 0, retained: 202, waiting: 0, choices: { hold: 0 }, draws: 0,
      });
    }
    const summary = diagnostics.weeklySnapshot()!;
    expect(summary).toMatchObject({
      tick: 21, ai: { count: 3, median: 0.25 },
      total: { count: 3, median: [...weekDurations].sort((a, b) => a - b)[1] },
      combined: { count: 1, max: weekDurations[2] }, retained: 0, waiting: 0,
    });
    expect(summary.draws).toBeGreaterThan(0);
    expect(summary.multiple).toBe(summary.draws);
    expect(Object.values(summary.choices).reduce((a, b) => a + b)).toBe(202);
    const saved = serializeSimulation(clock.snapshot().simulation);
    expect(saved).toBe(serializeSimulation(engine.advanceTicks(start, 21).state));
    clock.restore(saved);
    expect(clock.snapshot()).toEqual({ playing: false, reason: null, speed: 1, simulation: JSON.parse(saved) });
  });

  it.each([1, 5, 10] as const)('WAR-49/54/72 · replays a combined capture at %i× with and without diagnostics', speed => {
    const start = loadScenario();
    const expected = engine.advanceTick(start);
    expect(expected.cycles).toEqual({ daily: true, weekly: true, monthly: true });
    const saved = serializeSimulation(start);
    for (const measuring of [false, true]) {
      clock.restore(saved);
      if (measuring) diagnostics.start();
      begin(speed);
      for (let frameIndex = 1; frameIndex <= 10 / speed; frameIndex++) frame(frameIndex * 100);
      expect(clock.snapshot().simulation).toEqual(expected.state);
      const sample = diagnostics.warSnapshot();
      if (!measuring) {
        expect(sample).toBeNull();
        continue;
      }
      expect(sample).toMatchObject({
        mode: 'enabled', reason: null, battle: { count: 1 }, combined: { count: 1 }, total: { count: 1 },
      });
      expect(sample!.battles).toBeGreaterThanOrEqual(2);
      expect(sample!.captures).toBeGreaterThan(0);
      expect(sample!.reviews).toBeGreaterThan(0);
      expect(sample!.draws).toBe(sample!.battles + sample!.attempts);
      expect(diagnostics.weeklySnapshot()).toMatchObject({ evaluated: 202, combined: { count: 1 } });
      expect(serializeSimulation(clock.snapshot().simulation)).toBe(serializeSimulation(expected.state));
    }
  });

  it('includes raw intervals, backlog reset and the full abnormal gap exactly once', () => {
    diagnostics.start();
    begin(10);
    expect(diagnostics.playback.snapshot()[0]!.daysPerSecond).toBeNull();
    frame(999);
    expect(clock.snapshot().playing).toBe(true);
    expect(clock.snapshot().simulation.tickCount).toBe(2);
    frame(1999);
    const sample = diagnostics.playback.snapshot()[0]!;
    expect(sample).toMatchObject({
      ticks: 2, elapsedMs: 1999, frameLossMs: 749, resetLossMs: 50,
      gapStops: 1, gapLossMs: 1000, discardedMs: 1799,
    });
    expect(sample.daysPerSecond).toBeCloseTo(2000 / 1999);
    expect(sample.attainment).toBeCloseTo(20000 / 1999);
  });

  it('caps the pending queue at one real second without skipping a day', () => {
    diagnostics.start();
    begin(30);
    for (let i = 1; i <= 10; i++) frame(i * 250);
    expect(clock.snapshot().simulation).toEqual(engine.advanceTicks(initial, 40).state);
    clock.pause();
    const sample = diagnostics.playback.snapshot()[0]!;
    expect(sample.backlogLossMs).toBeCloseTo(300);
    expect(sample.resetLossMs).toBeCloseTo(1000 - 4000 / 30);
    expect(sample.discardedMs + sample.ticks * 1000 / 30).toBeCloseTo(2500);
  });

  it('separates rates, excludes pause and leaves the live simulation independent of measuring', () => {
    diagnostics.start();
    begin(5);
    frame(250);
    clock.setSpeed(10);
    frame(350);
    frame(450);
    clock.pause();
    clock.play();
    frame(5000);
    frame(5100);
    diagnostics.stop();
    frame(5200);
    expect(diagnostics.playback.snapshot()).toMatchObject([
      { speed: 5, ticks: 1, elapsedMs: 250, resetLossMs: 50, attainment: 80 },
      { speed: 10, ticks: 2, elapsedMs: 200, attainment: 100 },
    ]);
    diagnostics.reset();
    expect(diagnostics.playback.snapshot()).toEqual([]);
    expect(clock.snapshot().playing).toBe(true);
    expect(clock.snapshot().simulation.tickCount).toBe(4);
  });
});
