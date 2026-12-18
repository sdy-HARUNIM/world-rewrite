import type { WorldState } from '../world/schema';
import { createInitialWorld } from '../world/state';
import { readWorldState } from '../world/validation';
import { canEvaluate } from './ai/analysis';
import { createMind, validateMind, type CountryMind } from './ai/weekly';
import { elapsedDays } from './calendar';
import { createRandom, readRandom, type RandomState } from './random';
import { createCountryStats, readCountryStats, type CountryStats } from './stats';
import { approvedCountries, createWar } from './war/access';
import type { WarState } from './war/types';
import { readWar } from './war/validation';

const versions = {
  simulationSchemaVersion: 4,
  engineVersion: 'engine-v4',
  rulesetVersion: 'ruleset-v4',
} as const;

const v3 = {
  simulationSchemaVersion: 3,
  engineVersion: 'engine-v3',
  rulesetVersion: 'ruleset-v3',
} as const;

const v2 = {
  simulationSchemaVersion: 2,
  engineVersion: 'engine-v2',
  rulesetVersion: 'ruleset-v2',
} as const;

const v1 = {
  simulationSchemaVersion: 1,
  engineVersion: 'engine-v1',
  rulesetVersion: 'ruleset-v1',
} as const;

interface AIState {
  readonly version: 'ai-v1';
  readonly aiStartTick: number;
  readonly records: readonly CountryMind[];
}

export interface SimulationState extends Readonly<typeof versions> {
  readonly world: WorldState;
  readonly countryStats: readonly CountryStats[];
  readonly ai: AIState;
  readonly war: WarState;
  readonly startDate: string;
  readonly currentDate: string;
  readonly tickCount: number;
  readonly rng: RandomState;
}

function createAI(world: WorldState, seed: number, aiStartTick: number): AIState {
  return {
    version: 'ai-v1', aiStartTick,
    records: world.countries.map(country => createMind(country.id, seed, aiStartTick)),
  };
}

function hasFields(value: object, fields: readonly string[]) {
  return Object.keys(value).length === fields.length && fields.every(key => Object.hasOwn(value, key));
}

function readAI(value: unknown, world: WorldState, tick: number): AIState {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid AI');
  const ai = value as AIState;
  const { version, aiStartTick, records } = ai;
  if (!hasFields(ai, ['version', 'aiStartTick', 'records']) ||
      version !== 'ai-v1' || !Number.isSafeInteger(aiStartTick) || aiStartTick < 0 || aiStartTick > tick ||
      !Array.isArray(records) || records.length !== world.countries.length) {
    throw new Error('Invalid AI version, clock or records');
  }
  const remaining = new Map(world.countries.map(country => [country.id, country]));
  for (const row of records) {
    const country = remaining.get(row?.countryId);
    if (!country) throw new Error('Unknown or duplicate AI country');
    remaining.delete(country.id);
    validateMind(row, aiStartTick, tick, canEvaluate(country));
  }
  return ai;
}

export function validateClock(startDate: string, currentDate: string, tickCount: number) {
  if (!Number.isSafeInteger(tickCount) || tickCount < 0 || elapsedDays(startDate, currentDate) !== tickCount) {
    throw new RangeError('Invalid simulation date or tick count');
  }
}

// Freeze only the independent, decoded world at the boundary. Captures replace only the affected territories.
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
  const decoded = world === undefined ? createInitialWorld() : readWorldState(world);
  if (world === undefined) {
    for (const country of decoded.countries) {
      if (approvedCountries.has(country.id)) country.participation = 'eligible';
    }
  }
  freezeWorld(decoded);
  return {
    ...versions, startDate, currentDate: startDate, tickCount: 0, rng,
    world: decoded, countryStats: createCountryStats(decoded, startDate),
    ai: createAI(decoded, seed, 0), war: createWar(decoded, 0),
  };
}

const v1Fields = [...Object.keys(v1), 'world', 'startDate', 'currentDate', 'tickCount', 'rng'];
const v2Fields = [...v1Fields, 'countryStats'];
const v3Fields = [...v2Fields, 'ai'];
const v4Fields = [...v3Fields, 'war'];

function readSimulation(value: unknown, allowLegacy = false): SimulationState {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid simulation');
  const input = value as Record<string, unknown>;
  const version = allowLegacy ? input.simulationSchemaVersion : 4;
  const [source, fields] = version === 1 ? [v1, v1Fields] :
    version === 2 ? [v2, v2Fields] : version === 3 ? [v3, v3Fields] : [versions, v4Fields];
  if (!hasFields(input, fields)) throw new Error('Invalid simulation fields');
  for (const [key, version] of Object.entries(source)) {
    if (input[key] !== version) throw new Error('Unsupported ' + key);
  }
  const { startDate, currentDate, tickCount } = input;
  if (typeof startDate !== 'string' || typeof currentDate !== 'string' || typeof tickCount !== 'number') {
    throw new Error('Invalid simulation clock');
  }
  validateClock(startDate, currentDate, tickCount);
  const rng = readRandom(input.rng);
  const world = readWorldState(input.world);
  const mode = source === versions ? (input.war as WarState | null)?.mode : 'legacy';
  if (source === versions && mode !== 'enabled' && mode !== 'disabled') throw new Error('Invalid war mode');
  const countryStats = source === v1
    ? createCountryStats(world, currentDate)
    : readCountryStats(input.countryStats, world, startDate, currentDate, mode);
  // Legacy worlds start evaluating on the next weekly boundary, never retroactively.
  const ai = source === v3 || source === versions ? readAI(input.ai, world, tickCount) : createAI(world, rng.initialSeed, tickCount);
  const war = source === versions
    ? readWar(input.war, world, countryStats, startDate, tickCount)
    : createWar(world, tickCount);
  return { ...versions, startDate, currentDate, tickCount, rng, world, countryStats, ai, war };
}

export function serializeSimulation(state: SimulationState): string {
  return JSON.stringify(readSimulation(state));
}

export function restoreSimulation(json: string): SimulationState {
  const state = readSimulation(JSON.parse(json), true);
  freezeWorld(state.world);
  return state;
}
