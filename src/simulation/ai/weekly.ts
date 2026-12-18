import type { CountryId, WorldState } from '../../world/schema';
import { readRandom, type RandomState } from '../random';
import { validateValues, type StatsMode, type CountryStats } from '../stats';
import { buildSituations, canEvaluate, createProfile, type Profile } from './analysis';
import {
  actionReason, actions, candidateWindow, chooseGoal, goals, holdScore, minimumActionScore, type Action, type Goal,
} from './decision';
import {
  actionCooldown, decideAction, intentActions, intentDuration, type ActionTiming, type Decision,
} from './intent';

export interface CountryMind extends ActionTiming {
  readonly countryId: CountryId;
  readonly profile: Profile;
  readonly goal: Goal | null;
  readonly goalSinceTick: number | null;
  readonly lastEvaluationTick: number | null;
}

export function createMind(countryId: CountryId, seed: number, aiStartTick: number): CountryMind {
  return {
    countryId, profile: createProfile(seed, countryId), goal: null, goalSinceTick: null,
    intent: null, lastEvaluationTick: null, lastDecision: null, nextActionTick: aiStartTick,
    cooldownUntil: {
      develop: aiStartTick, prepareDefense: aiStartTick, stabilize: aiStartTick, exploreExpansion: aiStartTick,
    },
  };
}

export function nextEvaluationTick(tick: number, aiStartTick: number) {
  return 7 * (Math.floor(Math.max(tick, aiStartTick) / 7) + 1);
}

const mindFields = ['countryId', 'profile', 'goal', 'goalSinceTick', 'intent', 'lastEvaluationTick',
  'lastDecision', 'nextActionTick', 'cooldownUntil'];
const profileFields = ['aggression', 'riskTolerance', 'developmentPreference'];
const decisionFields = ['action', 'goalAtDecision', 'createdTick', 'score', 'targetCountryId', 'reasonCodes'];
const intentFields = [...decisionFields, 'expiresTick'];

function hasFields(value: object, fields: readonly string[]) {
  return value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === fields.length && fields.every(key => Object.hasOwn(value, key));
}

function validTick(value: number, start: number, end: number | null) {
  return Number.isSafeInteger(value) && value > start && end !== null && value <= end && value % 7 === 0;
}

function trait(value: number) {
  return Number.isInteger(value) && value >= 0 && value <= 100;
}

function validDecision(decision: Decision, start: number, last: number | null) {
  const { action, goalAtDecision, createdTick, score, targetCountryId, reasonCodes } = decision;
  if (!actions.includes(action) || !goals.includes(goalAtDecision) || !validTick(createdTick, start, last) ||
      targetCountryId !== null || !trait(score) || (action === 'hold' ? score !== holdScore : score < minimumActionScore) ||
      !Array.isArray(reasonCodes) || (reasonCodes[0] !== 'sole-candidate' && reasonCodes[0] !== 'weighted-choice')) {
    return false;
  }
  // A sole non-hold choice has to put hold outside the candidate window.
  if (action !== 'hold' && score <= holdScore + candidateWindow && reasonCodes[0] === 'sole-candidate') return false;
  const reason = actionReason(action, goalAtDecision);
  return reasonCodes.length === (reason ? 2 : 1) && reasonCodes[1] === reason;
}

// A hold does not replace the deadlines of previous non-hold actions.
function validateWaits(row: CountryMind, start: number) {
  const { cooldownUntil, lastEvaluationTick, lastDecision, nextActionTick } = row;
  let latest: number | null = null;
  for (let i = 0; i < intentActions.length; i++) {
    const until = cooldownUntil[intentActions[i]!];
    if (until === start) continue;
    const created = until - actionCooldown;
    if (!Number.isSafeInteger(until) || !validTick(created, start, lastEvaluationTick)) {
      throw new Error('Invalid AI cooldown for ' + row.countryId);
    }
    for (let j = 0; j < i; j++) {
      const other = cooldownUntil[intentActions[j]!];
      if (other !== start && Math.abs(other - until) < intentDuration) {
        throw new Error('Overlapping AI actions for ' + row.countryId);
      }
    }
    if (latest === null || created > latest) latest = created;
  }
  const expected = latest === null ? start : latest + intentDuration;
  if (!Number.isSafeInteger(nextActionTick) || nextActionTick !== expected ||
      (lastDecision === null && latest !== null) ||
      (lastDecision?.action === 'hold' && lastDecision.createdTick < expected) ||
      (lastDecision && lastDecision.action !== 'hold' && (lastDecision.createdTick !== latest ||
        cooldownUntil[lastDecision.action] !== latest + actionCooldown))) {
    throw new Error('Invalid AI action timing for ' + row.countryId);
  }
}

// Check the complete shape at the save and weekly input boundaries.
export function validateMind(row: CountryMind, start: number, tick: number, eligible: boolean) {
  if (!hasFields(row, mindFields) || !Number.isSafeInteger(start) || !Number.isSafeInteger(tick) ||
      start < 0 || start > tick || !hasFields(row.profile, profileFields) ||
      !hasFields(row.cooldownUntil, intentActions) ||
      (row.lastDecision !== null && !hasFields(row.lastDecision, decisionFields)) ||
      (row.intent !== null && !hasFields(row.intent, intentFields))) throw new Error('Invalid AI fields or clock');
  validateState(row, start, tick, eligible);
}

// Check computed results too, without enumerating their keys again. Historical
// scores describe the selection snapshot, not the current country's stats.
function validateState(row: CountryMind, start: number, tick: number, eligible: boolean) {
  const { profile, goal, goalSinceTick, intent, lastEvaluationTick: last, lastDecision } = row;
  if (!trait(profile.aggression) || !trait(profile.riskTolerance) || !trait(profile.developmentPreference) ||
      (last !== null && !validTick(last, start, tick)) ||
      (goal === null ? goalSinceTick !== null : !eligible || !goals.includes(goal) || goalSinceTick === null ||
        !validTick(goalSinceTick, start, last))) {
    throw new Error('Invalid AI profile or goal for ' + row.countryId);
  }
  if (lastDecision !== null && !validDecision(lastDecision, start, last)) {
    throw new Error('Invalid AI decision for ' + row.countryId);
  }
  validateWaits(row, start);
  if (intent !== null) {
    if (goal === null || !lastDecision || lastDecision.action === 'hold' ||
        intent.action !== lastDecision.action || intent.createdTick !== lastDecision.createdTick ||
        intent.goalAtDecision !== lastDecision.goalAtDecision || intent.score !== lastDecision.score ||
        intent.targetCountryId !== null || !Array.isArray(intent.reasonCodes) ||
        intent.reasonCodes.length !== lastDecision.reasonCodes.length ||
        intent.reasonCodes[0] !== lastDecision.reasonCodes[0] || intent.reasonCodes[1] !== lastDecision.reasonCodes[1] ||
        intent.expiresTick !== row.nextActionTick || intent.expiresTick <= tick) {
      throw new Error('Invalid AI intent for ' + row.countryId);
    }
  }
}

// Stage choices against one post-growth snapshot. A retained intent is not a
// fresh choice. Only the random stream passes from one country to the next.
export function planWeek(world: WorldState, stats: readonly CountryStats[], previous: readonly CountryMind[],
  tick: number, rng: RandomState, measure = false, aiStartTick = 0, mode: StatsMode = 'legacy') {
  if (!Number.isSafeInteger(aiStartTick) || aiStartTick < 0 ||
      !Number.isSafeInteger(tick) || tick <= aiStartTick || tick % 7 !== 0) {
    throw new RangeError('Invalid weekly tick');
  }
  readRandom(rng);
  for (const row of stats) validateValues(row, mode);
  const situations = buildSituations(world, stats);
  const byId = new Map(previous.map(mind => [mind.countryId, mind]));
  if (byId.size !== previous.length || byId.size !== world.countries.length) throw new Error('Invalid AI roster');
  const countries = [...world.countries].sort((a, b) => Number(a.id.slice(2)) - Number(b.id.slice(2)));
  const counts = measure ? { multiple: 0, draws: 0 } : undefined;
  const plans: { mind: CountryMind; selected: Action | null }[] = [];
  for (const country of countries) {
    const old = byId.get(country.id);
    if (!old) throw new Error('Missing AI for ' + country.id);
    // Eligibility may have just changed. Enforce the new status on the result.
    validateMind(old, aiStartTick, tick - 1, true);
    if (!canEvaluate(country)) {
      const mind = { ...old, goal: null, goalSinceTick: null, intent: null };
      validateState(mind, aiStartTick, tick, false);
      plans.push({ mind, selected: null });
      continue;
    }
    const situation = situations.get(country.id)!;
    const goal = chooseGoal(old.profile, situation, old.goal, old.goalSinceTick, tick);
    const goalSinceTick = goal === old.goal ? old.goalSinceTick : tick;
    const decision = decideAction(old, old.profile, situation, goal, tick, rng, counts);
    const { selected, intent, lastDecision, nextActionTick, cooldownUntil } = decision;
    const mind = { ...old, goal, goalSinceTick, lastEvaluationTick: tick, intent, lastDecision, nextActionTick, cooldownUntil };
    validateState(mind, aiStartTick, tick, true);
    plans.push({ mind, selected });
    rng = decision.rng;
  }
  readRandom(rng);
  return { plans, rng, counts };
}
