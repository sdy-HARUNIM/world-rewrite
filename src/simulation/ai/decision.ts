import { nextRandom, type RandomState } from '../random';
import type { Profile, Situation } from './analysis';

export const goals = ['survival', 'development', 'defense', 'expansion'] as const;
export const actions = ['hold', 'develop', 'prepareDefense', 'stabilize', 'exploreExpansion'] as const;
export type Goal = typeof goals[number];
export type Action = typeof actions[number];
export type SelectionMethod = 'sole-candidate' | 'weighted-choice';

type GoalScores = Partial<Record<Goal, number>> & { survival: number };
type ActionScores = Partial<Record<Action, number>>;
export const holdScore = 45;
export const minimumActionScore = 50;
export const candidateWindow = 8;
const actionGoals = {
  develop: 'development', prepareDefense: 'defense', stabilize: 'survival', exploreExpansion: 'expansion',
} as const;

export function actionReason(action: Action, goal: Goal) {
  if (action === 'hold') return 'hold';
  return actionGoals[action] === goal ? 'goal-match' : undefined;
}

function points(hundredths: number) {
  return Math.floor((Math.max(0, Math.min(10_000, hundredths)) + 50) / 100);
}

export function isEmergency({ stability, warFatigue }: Situation) {
  return stability < 40 || warFatigue >= 70;
}

// Goals and actions share these requirements. Known zeroes count as data.
function canDevelop(s: Situation): s is Situation & { e: number } {
  return s.populationMilli !== null && s.economyMilli !== null && s.e !== null;
}

function canPrepareDefense(s: Situation): s is Situation & { m: number } {
  return s.economyMilli !== null && s.militaryMilli !== null && s.m !== null;
}

function canExploreExpansion(s: Situation): s is Situation & { m: number } {
  // Positive raw values can round to zero in the relative scale.
  return s.populationMilli !== null && s.populationMilli > 0 &&
    s.economyMilli !== null && s.economyMilli > 0 && s.militaryMilli !== null && s.militaryMilli > 0 &&
    s.m !== null && s.stability >= 60 && s.warFatigue < 50;
}

export function goalScores(profile: Profile, situation: Situation): GoalScores {
  const { aggression, riskTolerance, developmentPreference } = profile;
  const { stability, warFatigue } = situation;
  const scores: GoalScores = {
    survival: points(2500 + 50 * (100 - stability) + 35 * warFatigue + 15 * (100 - riskTolerance)),
  };
  if (canDevelop(situation)) {
    scores.development = points(2500 + 50 * developmentPreference + 25 * (100 - situation.e));
  }
  if (canPrepareDefense(situation)) {
    scores.defense = points(2000 + 35 * (100 - riskTolerance) + 35 * (100 - situation.m) + 15 * aggression);
  }
  if (canExploreExpansion(situation)) {
    scores.expansion = points(1000 + 40 * aggression + 25 * riskTolerance + 25 * situation.m);
  }
  return scores;
}

export function chooseGoal(profile: Profile, situation: Situation, previousGoal: Goal | null,
  goalSinceTick: number | null, tick: number): Goal {
  if (isEmergency(situation)) return 'survival';
  const scores = goalScores(profile, situation);
  let best: Goal = 'survival';
  let bestScore = scores.survival;
  for (const goal of goals) {
    const score = scores[goal];
    if (score !== undefined && score > bestScore) {
      best = goal;
      bestScore = score;
    }
  }
  if (previousGoal === null || goalSinceTick === null || scores[previousGoal] === undefined) return best;
  return tick - goalSinceTick >= 28 && bestScore >= scores[previousGoal] + 10 ? best : previousGoal;
}

// A score is present only when the action is possible, even if it is below
// the selection threshold or still on cooldown.
export function actionScores(profile: Profile, situation: Situation, goal: Goal) {
  const { aggression, riskTolerance, developmentPreference } = profile;
  const { stability, warFatigue } = situation;
  const bonus = (action: keyof typeof actionGoals) => actionGoals[action] === goal ? 2500 : 0;
  const scores: ActionScores & { hold: number } = {
    hold: holdScore,
    stabilize: points(2000 + 45 * (100 - stability) + 20 * warFatigue + bonus('stabilize')),
  };
  if (isEmergency(situation)) return scores;
  if (canDevelop(situation)) {
    scores.develop = points(2000 + 35 * developmentPreference + 25 * (100 - situation.e) + bonus('develop'));
  }
  if (canPrepareDefense(situation)) {
    scores.prepareDefense = points(2000 + 30 * (100 - riskTolerance) + 25 * (100 - situation.m)
      + 10 * aggression + bonus('prepareDefense'));
  }
  if (canExploreExpansion(situation)) {
    scores.exploreExpansion = points(1000 + 30 * aggression + 20 * riskTolerance + 25 * situation.m
      + bonus('exploreExpansion'));
  }
  return scores;
}

export interface DrawCounts {
  multiple: number;
  draws: number;
}

export function selectAction(scores: Readonly<ActionScores>, rng: RandomState, counts?: DrawCounts):
  { action: Action; rng: RandomState; method: SelectionMethod } {
  let max = holdScore;
  for (const action of actions) {
    const score = scores[action];
    if (action === 'hold' || score === undefined) continue;
    if (!Number.isInteger(score) || score < 0 || score > 100) throw new RangeError('Invalid action score');
    if (score >= minimumActionScore) max = Math.max(max, score);
  }

  const floor = max - candidateWindow;
  const buckets: { action: Action; end: number }[] = [];
  let total = 0;
  for (const action of actions) {
    const score = action === 'hold' ? holdScore : scores[action];
    if (score === undefined || score < floor || (action !== 'hold' && score < minimumActionScore)) continue;
    total += 1 + score - floor;
    buckets.push({ action, end: total });
  }
  if (buckets.length === 1) return { action: buckets[0]!.action, rng, method: 'sole-candidate' };

  if (counts) counts.multiple++;
  const draw = nextRandom(rng);
  if (counts) counts.draws++;
  // value is uint32 / 2^32 and total <= 45, so the product is exact.
  const k = Math.floor(draw.value * total);
  return { action: buckets.find(({ end }) => k < end)!.action, rng: draw.rng, method: 'weighted-choice' };
}
