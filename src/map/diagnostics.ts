import type { DrawCounts } from '../simulation/ai/decision';
import type { CountryMind } from '../simulation/ai/weekly';
import type { WarMetrics, WarState } from '../simulation/war/types';
import { PlaybackStatistics } from '../time/statistics';
import type { LoadTiming } from './loadWorld';
import type { Selection } from './selection';

export const LONG_FRAME_MS = 50;
export const INPUT_GAP_MS = 100;
export const FRAME_LIMIT = 36_000;
export const SELECTION_LIMIT = 2_000;
export const WEEK_LIMIT = 6_000;

function weekSummary(records: readonly CountryMind[], tick: number) {
  const goals = { survival: 0, development: 0, defense: 0, expansion: 0 };
  const intents = { develop: 0, prepareDefense: 0, stabilize: 0, exploreExpansion: 0 };
  const choices = { ...intents, hold: 0 };
  let evaluated = 0;
  let retained = 0;
  let waiting = 0;
  for (const { lastEvaluationTick, goal, intent, lastDecision } of records) {
    if (lastEvaluationTick !== tick) continue;
    evaluated++;
    if (goal) goals[goal]++;
    if (intent) intents[intent.action]++;
    if (lastDecision?.createdTick === tick) choices[lastDecision.action]++;
    else if (intent) retained++;
    else waiting++;
  }
  return { tick, evaluated, excluded: records.length - evaluated, goals, intents, choices, retained, waiting };
}

export function diagnosticsEnabled(search: string) {
  const values = new URLSearchParams(search).getAll('diagnostics');
  return values.length === 1 && values[0] === '1';
}

export function sameSelection(a: Selection, b: Selection) {
  return a.selectedCountryId === b.selectedCountryId && a.selectedTerritoryId === b.selectedTerritoryId;
}

function statistics(samples: number[]) {
  if (!samples.length) return null;
  const ordered = [...samples].sort((a, b) => a - b);
  const middle = Math.floor(ordered.length / 2);
  return {
    count: ordered.length,
    median: ordered.length % 2 ? ordered[middle]! : (ordered[middle - 1]! + ordered[middle]!) / 2,
    p95: ordered[Math.ceil(ordered.length * .95) - 1]!,
    max: ordered.at(-1)!,
  };
}

function emptyWarTotals() {
  return { reviews: 0, attempts: 0, proposals: 0, accepted: 0, rejected: 0, battles: 0, captures: 0, recaptures: 0, draws: 0 };
}

export class MapDiagnostics {
  readonly playback = new PlaybackStatistics();
  started: string | null = null;
  active = false;
  initialLoad?: LoadTiming;
  latestRetry?: LoadTiming & { attempt: number };
  private frames: number[] = [];
  private selections: number[] = [];
  private weeks: { aiMs: number; tickMs: number; monthly: boolean }[] = [];
  private warTimes: { warMs: number; tickMs: number; battleMs: number | null; combined: boolean }[] = [];
  private warTotals = emptyWarTotals();
  private latestWar?: WarState;
  private latestWeek?: ReturnType<typeof weekSummary>;
  private multiple = 0;
  private draws = 0;
  private previousFrame?: number;
  private lastMotion?: number;
  private pending?: { target: Selection; start: number };
  private selectionFrame?: number;

  start() {
    this.reset();
    this.started = new Date().toISOString();
    this.active = true;
  }

  stop() {
    this.active = false;
    this.interrupt();
  }

  reset() {
    this.stop();
    this.playback.reset();
    this.warTimes = [];
    this.warTotals = emptyWarTotals();
    this.latestWar = undefined;
    this.weeks = [];
    this.latestWeek = undefined;
    this.multiple = this.draws = 0;
    this.started = null;
    this.frames = [];
    this.selections = [];
  }

  recordWeek(records: readonly CountryMind[], tick: number, counts: DrawCounts,
    aiMs: number, tickMs: number, monthly: boolean) {
    if (!this.active) return;
    if (this.weeks.length < WEEK_LIMIT) this.weeks.push({ aiMs, tickMs, monthly });
    this.latestWeek = weekSummary(records, tick);
    this.multiple += counts.multiple;
    this.draws += counts.draws;
  }

  weeklySnapshot() {
    if (!this.latestWeek) return null;
    return {
      ...this.latestWeek, multiple: this.multiple, draws: this.draws,
      ai: statistics(this.weeks.map(w => w.aiMs))!,
      total: statistics(this.weeks.map(w => w.tickMs))!,
      combined: statistics(this.weeks.filter(w => w.monthly).map(w => w.tickMs)),
      limited: this.weeks.length === WEEK_LIMIT,
    };
  }

  recordWar(war: WarState, sample: WarMetrics, tickMs: number, monthlyWeek: boolean) {
    if (!this.active) return;
    this.latestWar = war;
    const totals = this.warTotals;
    totals.reviews += sample.reviews;
    totals.attempts += sample.attempts;
    totals.proposals += sample.proposals;
    totals.accepted += sample.accepted;
    totals.rejected += sample.rejected;
    totals.battles += sample.battles;
    totals.captures += sample.captures;
    totals.recaptures += sample.recaptures;
    totals.draws += sample.draws;
    if (this.warTimes.length < FRAME_LIMIT) {
      this.warTimes.push({ warMs: sample.warMs, tickMs, battleMs: sample.battles ? sample.battleMs : null,
        combined: monthlyWeek && sample.battles > 0 });
    }
  }

  warSnapshot() {
    const war = this.latestWar;
    if (!war) return null;
    const wars = war.mode === 'enabled' ? war.wars : [];
    const active = wars.filter(w => w.status === 'active').length;
    return {
      mode: war.mode, reason: war.mode === 'disabled' ? war.reason : null,
      active, awaitingPeace: wars.length - active, ...this.warTotals,
      war: statistics(this.warTimes.map(t => t.warMs))!,
      total: statistics(this.warTimes.map(t => t.tickMs))!,
      battle: statistics(this.warTimes.flatMap(t => t.battleMs === null ? [] : [t.battleMs])),
      combined: statistics(this.warTimes.filter(t => t.combined).map(t => t.tickMs)),
      limited: this.warTimes.length === FRAME_LIMIT,
    };
  }

  motion(now: number) {
    if (!this.active || document.hidden || this.frames.length === FRAME_LIMIT) return;
    if (this.lastMotion === undefined || now - this.lastMotion > INPUT_GAP_MS) this.previousFrame = undefined;
    this.lastMotion = now;
  }

  frame(now: number) {
    if (this.lastMotion === undefined || document.hidden || this.frames.length === FRAME_LIMIT) return;
    if (this.previousFrame !== undefined && now > this.previousFrame) this.frames.push(now - this.previousFrame);
    this.previousFrame = now;
  }

  endMotion() {
    this.previousFrame = undefined;
    this.lastMotion = undefined;
  }

  beginSelection(current: Selection, target: Selection) {
    if (!this.active || document.hidden || this.selections.length === SELECTION_LIMIT) return;
    if (this.pending && sameSelection(this.pending.target, target)) return;
    // A new selection supersedes any sample still waiting for a browser frame.
    if (this.selectionFrame !== undefined) cancelAnimationFrame(this.selectionFrame);
    this.selectionFrame = undefined;
    const selected = target.selectedCountryId !== null || target.selectedTerritoryId !== null;
    this.pending = selected && !sameSelection(current, target) ? { target, start: performance.now() } : undefined;
  }

  commitSelection(committed: Selection) {
    const pending = this.pending;
    if (!pending || !sameSelection(pending.target, committed) || this.selectionFrame !== undefined) return;
    this.selectionFrame = requestAnimationFrame(() => {
      this.selectionFrame = undefined;
      this.pending = undefined;
      if (this.active && !document.hidden) this.selections.push(performance.now() - pending.start);
    });
  }

  interrupt() {
    this.endMotion();
    if (this.selectionFrame !== undefined) cancelAnimationFrame(this.selectionFrame);
    this.selectionFrame = undefined;
    this.pending = undefined;
  }

  snapshot() {
    const durationMs = this.frames.reduce((sum, ms) => sum + ms, 0);
    return {
      frame: statistics(this.frames),
      selection: statistics(this.selections),
      fps: durationMs ? 1000 * this.frames.length / durationMs : null,
      durationMs,
      longFrames: this.frames.filter(ms => ms > LONG_FRAME_MS).length,
      limited: this.frames.length === FRAME_LIMIT || this.selections.length === SELECTION_LIMIT,
    };
  }
}
