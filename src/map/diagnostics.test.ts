import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { diagnosticsEnabled, FRAME_LIMIT, MapDiagnostics } from './diagnostics';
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
