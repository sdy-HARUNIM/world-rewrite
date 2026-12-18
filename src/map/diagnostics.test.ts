import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WarState } from '../simulation/war/types';
import { diagnosticsEnabled, FRAME_LIMIT, WEEK_LIMIT, MapDiagnostics } from './diagnostics';
import { countryOnly, emptySelection } from './selection';

describe('opt-in map diagnostics', () => {
  const visibility = { hidden: false };
  let queued: Map<number, FrameRequestCallback>;
  let time: number;

  beforeEach(() => {
    visibility.hidden = false;
    queued = new Map();
    time = 0;
    let sequence = 0;
    vi.stubGlobal('document', visibility);
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      queued.set(++sequence, callback);
      return sequence;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => queued.delete(id));
    vi.spyOn(performance, 'now').mockImplementation(() => time);
  });

  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  function flush(now: number) {
    time = now;
    const callbacks = [...queued.values()];
    queued.clear();
    callbacks.forEach(callback => callback(now));
  }

  function motion(d: MapDiagnostics, ...times: number[]) {
    for (const timestamp of times) {
      d.motion(timestamp);
      d.frame(timestamp);
    }
  }

  it.each([
    ['', false], ['?diagnostics=1', true], ['?diagnostics=true', false],
    ['?diagnostics=01', false], ['?diagnostics=1&diagnostics=0', false], ['?other=1&diagnostics=1', true],
  ])('enables only a single exact query value (%s)', (query, enabled) => {
    expect(diagnosticsEnabled(query)).toBe(enabled);
  });

  it('uses interval totals for FPS and counts only frames longer than 50 ms', () => {
    const d = new MapDiagnostics();
    d.start();
    motion(d, 0, 10, 30, 80, 140);
    expect(d.snapshot()).toMatchObject({
      frame: { count: 4, p95: 60 }, fps: 4000 / 140, durationMs: 140, longFrames: 1,
    });
  });

  it('starts from a baseline and excludes gaps, terminal frames and background', () => {
    const d = new MapDiagnostics();
    expect(d.snapshot()).toMatchObject({ fps: null, frame: null, selection: null });
    d.start();
    motion(d, 0, 16);
    motion(d, 200, 217);
    d.endMotion();
    d.frame(250);
    visibility.hidden = true;
    d.interrupt();
    motion(d, 300, 350);
    visibility.hidden = false;
    motion(d, 400, 420);
    expect(d.snapshot()).toMatchObject({ frame: { count: 3, p95: 20 }, durationMs: 53 });
  });

  it('measures only new committed selections and summarizes the frame after each commit', () => {
    const d = new MapDiagnostics();
    const a = countryOnly('c-1'), b = countryOnly('c-2');
    d.start();
    d.beginSelection(emptySelection, a);
    d.commitSelection(a);
    flush(10);
    d.beginSelection(a, a);
    d.commitSelection(a);
    flush(20);
    d.beginSelection(a, b);
    d.commitSelection(b);
    flush(50);
    d.beginSelection(b, a);
    d.commitSelection(a);
    flush(110);
    expect(d.snapshot().selection).toEqual({ count: 3, median: 30, p95: 60, max: 60 });
  });

  it('drops superseded, backgrounded and stopped selections and releases scheduled callbacks', () => {
    const d = new MapDiagnostics();
    const a = countryOnly('c-1'), b = countryOnly('c-2');
    d.start();
    d.beginSelection(emptySelection, a);
    d.beginSelection(emptySelection, b);
    d.commitSelection(a);
    expect(queued.size).toBe(0);
    d.commitSelection(b);
    expect(queued.size).toBe(1);
    visibility.hidden = true;
    d.interrupt();
    expect(queued.size).toBe(0);
    flush(30);
    visibility.hidden = false;
    d.beginSelection(emptySelection, a);
    d.commitSelection(a);
    d.stop();
    expect(queued.size).toBe(0);
    flush(50);
    expect(d.snapshot().selection).toBeNull();
  });

  it('bounds stored intervals and resets statistics while retaining original map timing', () => {
    const d = new MapDiagnostics();
    d.initialLoad = { source: 'fetch', fetchMs: 20, prepareMs: 10, succeeded: true };
    d.start();
    for (let index = 0; index < FRAME_LIMIT + 10; index++) motion(d, index * 16);
    expect(d.snapshot()).toMatchObject({ frame: { count: FRAME_LIMIT, p95: 16 }, limited: true });
    d.reset();
    expect(d.active).toBe(false);
    expect(d.snapshot()).toMatchObject({ fps: null, limited: false });
    expect(d.initialLoad).toMatchObject({ fetchMs: 20 });
  });
});

it('summarizes measured weeks separately from combined monthly ticks and bounds samples', () => {
  const d = new MapDiagnostics();
  const sample = { multiple: 2, draws: 2 };
  const decision = {
    action: 'develop', createdTick: 7, targetCountryId: null, goalAtDecision: 'development',
    score: 80, reasonCodes: ['sole-candidate', 'goal-match'],
  } as const;
  const record = {
    countryId: 'c-1', lastEvaluationTick: 7, goal: 'development', goalSinceTick: 7,
    profile: { aggression: 20, riskTolerance: 50, developmentPreference: 80 },
    lastDecision: decision, intent: { ...decision, expiresTick: 21 },
    nextActionTick: 21, cooldownUntil: { develop: 35, prepareDefense: 0, stabilize: 0, exploreExpansion: 0 },
  } as const;
  d.recordWeek([record], 7, sample, 1, 2, false);
  expect(d.weeklySnapshot()).toBeNull();
  d.start();
  d.recordWeek([record], 7, sample, 1, 2, false);
  expect(d.weeklySnapshot()?.combined).toBeNull();
  expect(d.weeklySnapshot()).toMatchObject({ choices: { develop: 1 }, retained: 0, waiting: 0 });
  d.recordWeek([{ ...record, lastEvaluationTick: 14 },
    { ...record, countryId: 'c-2', goal: null, goalSinceTick: null, intent: null }], 14, sample, 2, 4, true);
  d.stop();
  d.recordWeek([], 21, sample, 9, 9, true);
  expect(d.weeklySnapshot()).toMatchObject({
    tick: 14, evaluated: 1, excluded: 1, goals: { development: 1 }, intents: { develop: 1 },
    choices: { develop: 0, hold: 0 }, retained: 1, waiting: 0,
    multiple: 4, draws: 4, ai: { median: 1.5, p95: 2 }, total: { median: 3, max: 4 }, combined: { count: 1, p95: 4 },
  });
  d.start();
  d.recordWeek([{ ...record, lastEvaluationTick: 14, intent: null }], 14, { multiple: 0, draws: 0 }, 1, 2, false);
  expect(d.weeklySnapshot()).toMatchObject({ choices: { hold: 0 }, retained: 0, waiting: 1 });
  d.start();
  for (let i = 1; i <= WEEK_LIMIT + 1; i++) d.recordWeek([], i * 7, sample, 1, 2, false);
  expect(d.weeklySnapshot()).toMatchObject({
    tick: (WEEK_LIMIT + 1) * 7, draws: (WEEK_LIMIT + 1) * 2, limited: true,
    ai: { count: WEEK_LIMIT }, total: { count: WEEK_LIMIT },
  });
  d.reset();
  expect(d.weeklySnapshot()).toBeNull();
});

it('WAR-54 · separates war, battle and combined timing, bounds samples and keeps counting after the cap', () => {
  const d = new MapDiagnostics();
  const war: WarState = {
    version: 'war-v1', mode: 'disabled', reason: 'incompatible_world_identity', controlBaseline: [], warStartTick: 0,
  };
  const idle = {
    reviews: 0, attempts: 0, proposals: 0, accepted: 0, rejected: 0,
    battles: 0, captures: 0, recaptures: 0, draws: 0, warMs: 0, battleMs: 0,
  };
  expect(d.warSnapshot()).toBeNull();
  d.start();
  d.recordWar(war, idle, 1, true);
  expect(d.warSnapshot()).toMatchObject({
    mode: 'disabled', reason: 'incompatible_world_identity', active: 0, awaitingPeace: 0, draws: 0,
    total: { count: 1 }, battle: null, combined: null,
  });
  const running: WarState = {
    version: 'war-v1', mode: 'enabled', controlBaseline: [], warStartTick: 0, wars: [], nextWarId: 1,
    accessDataVersion: 'dev010-access-2026-12-15-r1', accessDataSha256: '',
  };
  const sample = { ...idle, attempts: 3, proposals: 2, accepted: 1, rejected: 1, battles: 2, draws: 5,
    captures: 1, recaptures: 1, warMs: 4, battleMs: 3 };
  d.start();
  d.recordWar(running, idle, 1, true);
  d.recordWar(running, sample, 5, false);
  d.recordWar(running, sample, 7, true);
  expect(d.warSnapshot()).toMatchObject({
    mode: 'enabled', reason: null, proposals: 4, attempts: 6, accepted: 2, rejected: 2, draws: 10,
    battles: 4, captures: 2, recaptures: 2, war: { count: 3, p95: 4 }, total: { count: 3, median: 5, max: 7 },
    battle: { count: 2, median: 3 }, combined: { count: 1, max: 7 },
  });
  for (let i = 3; i < FRAME_LIMIT; i++) d.recordWar(running, idle, 1, false);
  d.recordWar(running, sample, 100, true);
  d.stop();
  d.recordWar(running, sample, 100, true);
  expect(d.warSnapshot()).toMatchObject({ total: { count: FRAME_LIMIT, max: 7 }, limited: true, draws: 15 });
  d.reset();
  expect(d.warSnapshot()).toBeNull();
});
