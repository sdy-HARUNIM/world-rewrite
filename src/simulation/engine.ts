import { planWeek } from './ai/weekly';
import { elapsedDays, lastDate, nextDate } from './calendar';
import { growMonth } from './growth';
import { validateClock, type SimulationState } from './state';

function step(state: SimulationState, now?: () => number) {
  const currentDate = nextDate(state.currentDate);
  const tickCount = state.tickCount + 1;
  const cycles = {
    daily: true,
    weekly: tickCount % 7 === 0,
    monthly: currentDate.slice(5, 7) !== state.currentDate.slice(5, 7),
  };
  const countryStats = cycles.monthly ? growMonth(state) : state.countryStats;
  const next = { ...state, currentDate, tickCount, countryStats };
  if (!cycles.weekly) return { state: next, cycles };

  // Measure only around the complete batch. Clock values never enter a decision or save.
  const started = now?.();
  const { aiStartTick, records } = state.ai;
  const { plans, rng, counts } = planWeek(state.world, countryStats, records, tickCount, state.rng,
    now !== undefined, aiStartTick);
  // Numeric evaluation order need not be the storage order of a restored roster.
  const ordered = plans.map(plan => plan.mind);
  let nextRecords = ordered;
  if (ordered.some((row, i) => row.countryId !== records[i]!.countryId)) {
    const byId = new Map(ordered.map(row => [row.countryId, row]));
    nextRecords = records.map(row => byId.get(row.countryId)!);
  }
  const ai = { ...state.ai, records: nextRecords };
  const weekly = now && started !== undefined && counts ? { ...counts, aiMs: now() - started } : undefined;
  return { state: { ...next, rng, ai }, cycles, weekly };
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
