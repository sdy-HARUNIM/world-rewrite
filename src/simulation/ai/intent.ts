import type { RandomState } from '../random';
import type { Profile, Situation } from './analysis';
import {
  actionReason, actions, actionScores, selectAction, type Action, type DrawCounts, type Goal, type SelectionMethod,
} from './decision';

export const intentActions = actions.filter(action => action !== 'hold');
export const intentDuration = 14;
export const actionCooldown = 28;
export type IntentAction = Exclude<Action, 'hold'>;

export interface Decision {
  readonly action: Action;
  readonly goalAtDecision: Goal;
  readonly createdTick: number;
  readonly score: number;
  readonly targetCountryId: null;
  readonly reasonCodes: readonly [SelectionMethod, ('goal-match' | 'hold')?];
}

interface Intent extends Decision {
  readonly action: IntentAction;
  readonly expiresTick: number;
}

export interface ActionTiming {
  readonly intent: Intent | null;
  readonly lastDecision: Decision | null;
  readonly nextActionTick: number;
  readonly cooldownUntil: Readonly<Record<IntentAction, number>>;
}

export function decideAction(previous: ActionTiming, profile: Profile, situation: Situation,
  goal: Goal, tick: number, rng: RandomState, counts?: DrawCounts):
  ActionTiming & { selected: Action | null; rng: RandomState } {
  const { intent, nextActionTick, cooldownUntil } = previous;
  const scores = actionScores(profile, situation, goal);
  // Retention checks only availability, never the new score, goal bonus or cooldown.
  if (intent && tick < intent.expiresTick && scores[intent.action] !== undefined) {
    return { intent, lastDecision: previous.lastDecision, nextActionTick, cooldownUntil, selected: null, rng };
  }
  if (tick < nextActionTick) {
    return { intent: null, lastDecision: previous.lastDecision, nextActionTick, cooldownUntil, selected: null, rng };
  }

  for (const action of intentActions) {
    if (tick < cooldownUntil[action]) scores[action] = undefined;
  }
  const { action, method, rng: nextRng } = selectAction(scores, rng, counts);
  const reason = actionReason(action, goal);
  const lastDecision: Decision = {
    action, goalAtDecision: goal, createdTick: tick, score: scores[action]!, targetCountryId: null,
    reasonCodes: reason ? [method, reason] : [method],
  };
  if (action === 'hold') {
    return { intent: null, lastDecision, nextActionTick, cooldownUntil, selected: action, rng: nextRng };
  }

  const expiresTick = tick + intentDuration;
  return {
    intent: { ...lastDecision, action, expiresTick }, lastDecision,
    nextActionTick: expiresTick,
    cooldownUntil: { ...cooldownUntil, [action]: tick + actionCooldown },
    selected: action, rng: nextRng,
  };
}
