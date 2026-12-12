import type { WorldState } from '../world/schema';
import { createInitialWorld } from '../world/state';
import { readWorldState } from '../world/validation';
import { elapsedDays } from './calendar';
import { createRandom, readRandom, type RandomState } from './random';

const versions = {
  simulationSchemaVersion: 1,
  engineVersion: 'engine-v1',
  rulesetVersion: 'ruleset-v1',
} as const;

export interface SimulationState extends Readonly<typeof versions> {
  readonly world: WorldState;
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
  return {
    ...versions, startDate, currentDate: startDate, tickCount: 0, rng,
    world: freezeWorld(world === undefined ? createInitialWorld() : readWorldState(world)),
  };
}

const fields = [...Object.keys(versions), 'world', 'startDate', 'currentDate', 'tickCount', 'rng'];

function readSimulation(value: unknown): SimulationState {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).length !== fields.length || !fields.every(key => Object.hasOwn(value, key))) {
    throw new Error('Invalid simulation fields');
  }
  const input = value as Record<string, unknown>;
  for (const [key, version] of Object.entries(versions)) {
    if (input[key] !== version) throw new Error('Unsupported ' + key);
  }
  const { startDate, currentDate, tickCount } = input;
  if (typeof startDate !== 'string' || typeof currentDate !== 'string' || typeof tickCount !== 'number') {
    throw new Error('Invalid simulation clock');
  }
  validateClock(startDate, currentDate, tickCount);
  return { ...versions, startDate, currentDate, tickCount, rng: readRandom(input.rng), world: readWorldState(input.world) };
}

export function serializeSimulation(state: SimulationState): string {
  return JSON.stringify(readSimulation(state));
}

export function restoreSimulation(json: string): SimulationState {
  const state = readSimulation(JSON.parse(json));
  freezeWorld(state.world);
  return state;
}
