// Run from the project root with Node 24: node scripts/verify-ai.mjs > long.json
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { arch, cpus, platform, release } from 'node:os';
import { runnerImport } from 'vite';
import baseline from '../src/simulation/fixtures/v2-baseline.json' with { type: 'json' };

const load = async file => (await runnerImport('./src/simulation/' + file + '.ts')).module;
const { createSimulation, restoreSimulation, serializeSimulation } = await load('state');
const { advanceTick, advanceTicks } = await load('engine');
const { nextRandom } = await load('random');
const { createInitialWorld } = (await runnerImport('./src/world/state.ts')).module;
const { buildSituations } = await load('ai/analysis');
const { actions, actionScores, goals, goalScores } = await load('ai/decision');
const longSeeds = [0, 42, 4294967295];
const now = () => performance.now();
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const keyed = (keys, fn) => Object.fromEntries(keys.map(key => [key, fn(key)]));
const counts = keys => keyed(keys, () => 0);
const shares = (totals, denominator) => keyed(Object.keys(totals), key => totals[key] / denominator);
const times = () => ({ ai: [], weeklyTick: [], weeklyWithGrowth: [] });
const summarize = series => keyed(Object.keys(series), key => distribution(series[key]));
const pooled = times();

function distribution(samples) {
  const values = samples.toSorted((a, b) => a - b);
  const n = values.length;
  if (!n) return { n };
  const median = (values[Math.floor((n - 1) / 2)] + values[Math.floor(n / 2)]) / 2;
  return { n, min: values[0], median, p95: values[Math.ceil(n * 0.95) - 1], max: values.at(-1) };
}

// Reconstruct the eligible set independently of the selection and instrumentation paths.
function checkCandidates(old, mind, situation, tick) {
  const decision = mind.lastDecision;
  const scores = actionScores(mind.profile, situation, mind.goal);
  const available = actions.filter(a => a === 'hold' || (old.cooldownUntil[a] <= tick && scores[a] >= 50));
  const best = Math.max(...available.map(a => scores[a]));
  const candidates = available.filter(a => scores[a] >= best - 8);
  assert.ok(candidates.includes(decision.action));
  assert.equal(decision.score, scores[decision.action]);
  assert.equal(decision.goalAtDecision, mind.goal);
  assert.equal(decision.targetCountryId, null);
  assert.equal(decision.reasonCodes[0], candidates.length > 1 ? 'weighted-choice' : 'sole-candidate');
  return candidates.length > 1;
}

function recordGap(histogram, days, minimum) {
  assert.ok(days >= minimum && days % 7 === 0);
  histogram[days] = (histogram[days] ?? 0) + 1;
}

function observeWeek(data, previous, state, weekly) {
  const tick = state.tickCount;
  const situations = buildSituations(state.world, state.countryStats);
  const before = new Map(previous.ai.records.map(row => [row.countryId, row]));
  const chosen = counts(actions);
  let starts = 0;
  let multiple = 0;
  for (const mind of state.ai.records) {
    const { countryId, goal, intent, lastDecision } = mind;
    const old = before.get(countryId);
    const situation = situations.get(countryId);
    assert.ok(before.delete(countryId));
    assert.deepEqual(mind.profile, old.profile);
    assert.equal(mind.lastEvaluationTick, tick);
    const scores = goalScores(mind.profile, situation);
    assert.ok(Number.isInteger(scores[goal]));
    assert.equal(mind.goalSinceTick, old.goal === goal ? old.goalSinceTick : tick);
    if (tick === 7) data.firstGoals[goal]++;
    if (old.goal && old.goal !== goal) {
      // This roster has no emergencies or changes of eligibility.
      assert.ok(tick - old.goalSinceTick >= 28 && scores[goal] >= scores[old.goal] + 10);
      data.completed[old.goal].push(tick - old.goalSinceTick);
      data.changes++;
    }
    if (old.intent?.expiresTick === tick) data.expired++;
    if (lastDecision?.createdTick !== tick) {
      assert.ok(tick < old.nextActionTick);
      assert.deepEqual(lastDecision, old.lastDecision);
      if (intent) {
        assert.deepEqual(intent, old.intent);
        data.retained++;
      } else data.deferred++;
      continue;
    }
    assert.ok(tick >= old.nextActionTick);
    if (checkCandidates(old, mind, situation, tick)) multiple++;
    const { action } = lastDecision;
    chosen[action]++;
    data.actions[action]++;
    data.countryActions[countryId][action]++;
    if (action === 'hold') {
      assert.equal(intent, null);
      assert.equal(mind.nextActionTick, old.nextActionTick);
      assert.deepEqual(mind.cooldownUntil, old.cooldownUntil);
      continue;
    }
    starts++;
    assert.equal(intent.action, action);
    assert.equal(intent.createdTick, tick);
    assert.equal(intent.expiresTick, tick + 14);
    assert.equal(mind.nextActionTick, tick + 14);
    assert.equal(mind.cooldownUntil[action], tick + 28);
    if (old.nextActionTick) recordGap(data.startGaps, tick - (old.nextActionTick - 14), 14);
    const until = old.cooldownUntil[action];
    if (until) recordGap(data.sameActionGaps, tick - (until - 28), 28);
  }
  assert.equal(before.size, 0);
  assert.equal(weekly.multiple, multiple);
  assert.equal(weekly.draws, multiple);
  let expected = previous.rng;
  for (let i = 0; i < multiple; i++) expected = nextRandom(expected).rng;
  assert.deepEqual(state.rng, expected);
  data.multiple += multiple;
  data.draws += weekly.draws;
  data.startsByWeek.push(starts);
  if (tick <= 28) data.firstWeeks.push({ tick, chosen, starts, multiple, draws: weekly.draws });
}

function checkpoint(state, reference, data, midpoint, timing) {
  const { tickCount: tick, currentDate: date, ai } = state;
  const weekly = data.startsByWeek.length;
  const monthly = data.monthly;
  const worldSha256 = hash(state.world);
  const statsSha256 = hash(state.countryStats);
  assert.equal(worldSha256, baseline.worldSha256);
  assert.deepEqual({ tick, date, weekly, monthly, statsSha256 }, reference);
  const replay = advanceTicks(restoreSimulation(midpoint), tick - Math.floor(tick / 2)).state;
  assert.deepEqual(replay, state);
  const save = serializeSimulation(state);
  assert.deepEqual(restoreSimulation(save), state);
  const goalCounts = counts(goals);
  const open = keyed(goals, () => []);
  for (const mind of ai.records) {
    goalCounts[mind.goal]++;
    open[mind.goal].push(tick - mind.goalSinceTick);
  }
  const choices = Object.values(data.actions).reduce((sum, count) => sum + count, 0);
  assert.equal(choices + data.retained + data.deferred, weekly * ai.records.length);
  assert.equal(choices - data.actions.hold, data.startsByWeek.reduce((sum, n) => sum + n, 0));
  const { completed, ...totals } = data;
  return {
    ...structuredClone(totals), years: monthly / 12, tick, date, weekly, worldSha256, statsSha256,
    goalCounts, goalShares: shares(goalCounts, ai.records.length),
    completedGoalDays: summarize(completed), openGoalDays: summarize(open),
    choices, actionShares: shares(data.actions, choices), multipleShare: data.multiple / choices,
    weeklyStarts: distribution(data.startsByWeek), timingsMs: summarize(timing), rngState: state.rng.state,
    saveBytes: Buffer.byteLength(save), replayFrom: Math.floor(tick / 2), replayMatched: true,
  };
}

function run(seed) {
  let state = createSimulation(seed, { world: createInitialWorld(), startDate: '2026-12-06' });
  assert.equal(state.rng.state, seed);
  const { records } = state.ai;
  assert.equal(records.length, 202);
  const profile = keyed(Object.keys(records[0].profile), key => distribution(records.map(row => row.profile[key])));
  const data = {
    seed, profile, firstGoals: counts(goals), firstWeeks: [], changes: 0, completed: keyed(goals, () => []),
    actions: counts(actions), countryActions: keyed(records.map(row => row.countryId), () => counts(actions)),
    retained: 0, deferred: 0, expired: 0, multiple: 0, draws: 0, monthly: 0,
    startsByWeek: [], startGaps: {}, sameActionGaps: {}, initialSaveBytes: Buffer.byteLength(serializeSimulation(state)),
  };
  const timing = times();
  const results = [];
  // Half of 36,524 days falls one day before the 50-year checkpoint.
  const halfway = new Set(baseline.growth.map(row => Math.floor(row.tick / 2)));
  const saves = new Map();
  for (const reference of baseline.growth) {
    if (reference.monthly > 120 && !longSeeds.includes(seed)) break;
    while (state.tickCount < reference.tick) {
      const previous = state;
      const start = now();
      const result = advanceTick(previous, now);
      const elapsed = now() - start;
      state = result.state;
      const { cycles, weekly } = result;
      assert.equal(state.world, previous.world);
      assert.equal(cycles.weekly, state.tickCount % 7 === 0);
      if (cycles.monthly) data.monthly++;
      else assert.equal(state.countryStats, previous.countryStats);
      if (cycles.weekly) {
        timing.ai.push(weekly.aiMs);
        timing.weeklyTick.push(elapsed);
        if (cycles.monthly) timing.weeklyWithGrowth.push(elapsed);
        observeWeek(data, previous, state, weekly);
      } else {
        assert.equal(state.ai, previous.ai);
        assert.equal(state.rng, previous.rng);
      }
      if (halfway.has(state.tickCount)) saves.set(state.tickCount, serializeSimulation(state));
    }
    results.push(checkpoint(state, reference, data, saves.get(Math.floor(reference.tick / 2)), timing));
    console.error('Verified seed', seed, 'through', state.currentDate);
  }
  for (const key of Object.keys(timing)) pooled[key].push(...timing[key]);
  return results;
}

const results = [...longSeeds, 1, 2, 3, 4, 5, 6, 7].flatMap(run);
console.log(JSON.stringify({
  base: baseline.base,
  environment: { node: process.version, platform: platform(), release: release(), arch: arch(), cpu: cpus()[0].model },
  method: {
    results: 'Cumulative from tick 0. Each midpoint save is restored and replayed without timing to the same endpoint.',
    goals: 'Shares of 202 countries at endpoint. Days since goal selection to change (completed) or endpoint (open).',
    actions: 'Actions and countryActions count new choices. Action and multiple shares divide by choices including hold.',
    starts: 'Non-hold starts per completed week from tick 7. Gap histograms count intervals in days per country, any or same action.',
    timingsMs: 'Median and nearest-rank P95. Weekly ticks include those with growth. Pooled samples count each measured tick once.',
    errors: 'Assertions terminate on the first failure.',
  },
  errors: 0, pooledTimingsMs: summarize(pooled), results,
}));
