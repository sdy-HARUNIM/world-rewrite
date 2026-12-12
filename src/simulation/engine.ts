import { elapsedDays, lastDate, nextDate } from './calendar';
import { growMonth } from './growth';
import { validateClock, type SimulationState } from './state';

function step(state: SimulationState) {
  const currentDate = nextDate(state.currentDate);
  const tickCount = state.tickCount + 1;
  const cycles = {
    daily: true,
    weekly: tickCount % 7 === 0,
    monthly: currentDate.slice(5, 7) !== state.currentDate.slice(5, 7),
  };
  const countryStats = cycles.monthly ? growMonth(state) : state.countryStats;
  const next: SimulationState = { ...state, currentDate, tickCount, countryStats };
  return { state: next, cycles };
}

export function advanceTick(state: SimulationState) {
  validateClock(state.startDate, state.currentDate, state.tickCount);
  return step(state);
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
