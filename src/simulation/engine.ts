import { planWeek } from './ai/weekly';
import { elapsedDays, lastDate, nextDate } from './calendar';
import { growMonth } from './growth';
import { validateClock, type SimulationState } from './state';
import { resolveBattles } from './war/battle';
import { reviewWars } from './war/proposals';
import type { WarMetrics } from './war/types';
import { checkWarHeader, readWar } from './war/validation';

function step(state: SimulationState, now?: () => number) {
  const currentDate = nextDate(state.currentDate);
  const tickCount = state.tickCount + 1;
  const cycles = {
    daily: true,
    weekly: tickCount % 7 === 0,
    monthly: currentDate.slice(5, 7) !== state.currentDate.slice(5, 7),
  };
  const countryStats = cycles.monthly ? growMonth(state) : state.countryStats;
  let next: SimulationState = { ...state, currentDate, tickCount, countryStats };
  const enabled = state.war.mode === 'enabled';
  const warMetrics: WarMetrics | undefined = now ? {
    reviews: 0, attempts: 0, proposals: 0, accepted: 0, rejected: 0,
    battles: 0, captures: 0, recaptures: 0, draws: 0, battleMs: 0, warMs: 0,
  } : undefined;
  const start = enabled ? now?.() : undefined;
  if (enabled) next = resolveBattles(next, warMetrics);
  if (warMetrics && start !== undefined) warMetrics.battleMs = now!() - start;

  const evaluated = cycles.weekly ? evaluateWeek(next, now) : undefined;
  if (evaluated) next = evaluated.state;

  const reviewStart = enabled ? now?.() : undefined;
  if (enabled && cycles.weekly) next = reviewWars(next, warMetrics);
  // Check the whole transaction at the point of publication. Unchanged
  // records already passed this check when created or restored.
  if (next.war !== state.war) {
    readWar(next.war, next.world, next.countryStats, next.startDate, tickCount);
  } else {
    checkWarHeader(next.war, state.tickCount, next.world.territories.length);
  }
  if (warMetrics && reviewStart !== undefined) warMetrics.warMs = warMetrics.battleMs + (now!() - reviewStart);
  return { state: next, cycles, weekly: evaluated?.weekly, warMetrics };
}

function evaluateWeek(state: SimulationState, now?: () => number) {
  const { tickCount, countryStats } = state;
  const started = now?.();
  const { aiStartTick, records } = state.ai;
  const { plans, rng, counts } = planWeek(state.world, countryStats, records, tickCount, state.rng,
    now !== undefined, aiStartTick, state.war.mode);
  // Numeric evaluation order need not be the storage order of a restored roster.
  const ordered = plans.map(plan => plan.mind);
  let nextRecords = ordered;
  if (ordered.some((row, i) => row.countryId !== records[i]!.countryId)) {
    const byId = new Map(ordered.map(row => [row.countryId, row]));
    nextRecords = records.map(row => byId.get(row.countryId)!);
  }
  const ai = { ...state.ai, records: nextRecords };
  const weekly = now && started !== undefined && counts ? { ...counts, aiMs: now() - started } : undefined;
  return { state: { ...state, rng, ai }, weekly };
}

export function advanceTick(state: SimulationState, now?: () => number) {
  validateClock(state.startDate, state.currentDate, state.tickCount);
  return step(state, now);
}

export function advanceTicks(state: SimulationState, count: number) {
  validateClock(state.startDate, state.currentDate, state.tickCount);
  if (!Number.isSafeInteger(count) || count < 0 || count > elapsedDays(state.currentDate, lastDate)) {
    throw new RangeError('Invalid tick request or date beyond 9999-12-31');
  }

  const counts = { daily: 0, weekly: 0, monthly: 0 };
  let current = state;
  for (let i = 0; i < count; i++) {
    const result = step(current);
    current = result.state;
    counts.daily++;
    if (result.cycles.weekly) counts.weekly++;
    if (result.cycles.monthly) counts.monthly++;
  }
  return { state: current, counts };
}
