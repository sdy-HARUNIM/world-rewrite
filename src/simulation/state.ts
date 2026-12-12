import type { WorldState } from '../world/schema';
import { createInitialWorld } from '../world/state';
import { readWorldState } from '../world/validation';
import { elapsedDays } from './calendar';
import { createRandom, readRandom, type RandomState } from './random';
import { createCountryStats, readCountryStats, type CountryStats } from './stats';

const versions = {
  simulationSchemaVersion: 2,
  engineVersion: 'engine-v2',
  rulesetVersion: 'ruleset-v2',
} as const;

const v1 = {
  simulationSchemaVersion: 1,
  engineVersion: 'engine-v1',
  rulesetVersion: 'ruleset-v1',
} as const;

export interface SimulationState extends Readonly<typeof versions> {
  readonly world: WorldState;
  readonly countryStats: readonly CountryStats[];
  readonly startDate: string;
  readonly currentDate: string;
  readonly tickCount: number;
  readonly rng: RandomState;
}

export function validateClock(startDate: string, currentDate: string, tickCount: number) {
  if (!Number.isSafeInteger(tickCount) || tickCount < 0 || elapsedDays(startDate, currentDate) !== tickCount) {
    throw new RangeError('Invalid simulation date or tick count');
  }
}

// Freeze only the independent, decoded world at the boundary. All ticks share it.
function freezeWorld<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freezeWorld(child);
    Object.freeze(value);
  }
  return value;
}

type InitialOptions = { startDate?: string; world?: never } | { startDate: string; world: WorldState };

export function createSimulation(seed: number, options: InitialOptions = {}): SimulationState {
  const { startDate = '2026-12-06', world } = options;
  if (world !== undefined && options.startDate === undefined) throw new Error('Existing world requires a start date');
  validateClock(startDate, startDate, 0);
  const rng = createRandom(seed);
  const decoded = freezeWorld(world === undefined ? createInitialWorld() : readWorldState(world));
  return {
    ...versions, startDate, currentDate: startDate, tickCount: 0, rng,
    world: decoded, countryStats: createCountryStats(decoded, startDate),
  };
}

const v1Fields = [...Object.keys(v1), 'world', 'startDate', 'currentDate', 'tickCount', 'rng'];
const v2Fields = [...v1Fields, 'countryStats'];

function readSimulation(value: unknown, allowV1 = false): SimulationState {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid simulation');
  const input = value as Record<string, unknown>;
  const legacy = allowV1 && input.simulationSchemaVersion === v1.simulationSchemaVersion;
  const fields = legacy ? v1Fields : v2Fields;
  if (Object.keys(input).length !== fields.length || !fields.every(key => Object.hasOwn(input, key))) {
    throw new Error('Invalid simulation fields');
  }
  for (const [key, version] of Object.entries(legacy ? v1 : versions)) {
    if (input[key] !== version) throw new Error('Unsupported ' + key);
  }
  const { startDate, currentDate, tickCount } = input;
  if (typeof startDate !== 'string' || typeof currentDate !== 'string' || typeof tickCount !== 'number') {
    throw new Error('Invalid simulation clock');
  }
  validateClock(startDate, currentDate, tickCount);
  const rng = readRandom(input.rng);
  const world = readWorldState(input.world);
  const countryStats = legacy
    ? createCountryStats(world, currentDate)
    : readCountryStats(input.countryStats, world, startDate, currentDate);
  return { ...versions, startDate, currentDate, tickCount, rng, world, countryStats };
}

export function serializeSimulation(state: SimulationState): string {
  return JSON.stringify(readSimulation(state));
}

export function restoreSimulation(json: string): SimulationState {
  const state = readSimulation(JSON.parse(json), true);
  freezeWorld(state.world);
  return state;
}
