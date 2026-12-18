// Node 24, from the repository root: node scripts/verify-war.mjs > war-results.json
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { arch, cpus, platform, release } from 'node:os';
import { runnerImport } from 'vite';
import baseline from '../src/simulation/fixtures/v3-baseline.json' with { type: 'json' };

const load = async file => (await runnerImport('./src/' + file + '.ts')).module;
const { createSimulation, restoreSimulation, serializeSimulation } = await load('simulation/state');
const { advanceTick, advanceTicks } = await load('simulation/engine');
const { actions, goals, isEmergency } = await load('simulation/ai/decision');
const { elapsedDays } = await load('simulation/calendar');
const { nextRandom } = await load('simulation/random');
const { createInitialWorld } = await load('world/state');
const { allocateCountryId } = await load('world/ids');
const { accessDataSha256, accessDataVersion } = await load('simulation/war/access');
const startDate = '2026-12-06';
const longSeeds = [0, 42, 4294967295];
const years = [1, 10, 50, 100];
const dates = years.map(n => (2026 + n) + '-12-06');
const milestones = dates.map(date => elapsedDays(startDate, date));
assert.deepEqual(milestones, [365, 3653, 18263, 36524]);
const now = () => performance.now();
const sha256 = text => createHash('sha256').update(text).digest('hex');
const keyed = (keys, fn) => Object.fromEntries(keys.map(key => [key, fn(key)]));
const counts = keys => keyed(keys, () => 0);
const inc = (group, key, n = 1) => { group[key] = (group[key] ?? 0) + n; };
const fields = ['populationMilli', 'economyMilli', 'militaryMilli', 'stability', 'warFatigue'];
const metrics = () => counts(['reviews', 'attempts', 'proposals', 'accepted', 'rejected', 'battles', 'captures', 'recaptures', 'draws']);
function accumulate(group, m) {
  for (const key of Object.keys(group)) group[key] += m[key];
}

function distribution(numbers) {
  const values = numbers.toSorted((a, b) => a - b);
  const n = values.length;
  if (!n) return { n };
  return {
    n, min: values[0], median: (values[Math.floor((n - 1) / 2)] + values[Math.floor(n / 2)]) / 2,
    p95: values[Math.ceil(n * 0.95) - 1], max: values.at(-1),
  };
}

function measure(samples) {
  const weeks = samples.filter((_, i) => (i + 1) % 7 === 0);
  const battles = samples.filter(row => row[4]);
  const triple = weeks.filter(row => row[4] && row[5]);
  const summary = (rows, i) => distribution(rows.map(row => row[i]));
  return {
    all: summary(samples, 0), war: summary(samples, 1), battleTicks: summary(battles, 0), battles: summary(battles, 2),
    weeklyTicks: summary(weeks, 0), ai: summary(weeks, 3), tripleTicks: summary(triple, 0),
    tripleWar: summary(triple, 1), tripleBattles: summary(triple, 2), tripleAI: summary(triple, 3),
  };
}

function observeStats(data, stats) {
  for (const row of stats) {
    for (const key of fields) {
      const value = row[key];
      if (value === null) continue;
      const range = data.ranges[key];
      range.min = Math.min(range.min, value);
      range.max = Math.max(range.max, value);
    }
  }
}

function observeAI(data, previous, state, weekly) {
  const tick = state.tickCount;
  let starts = 0;
  let weighted = 0;
  for (const [i, mind] of state.ai.records.entries()) {
    const { countryId: id, goal, lastDecision: choice } = mind;
    const old = previous.ai.records[i];
    const stats = state.countryStats[i];
    assert.equal(old.countryId, id);
    assert.equal(stats.countryId, id);
    assert.equal(mind.lastEvaluationTick, tick);
    const country = data.countries[id];
    if (tick === 7) {
      country.firstGoal = goal;
      data.firstGoals[goal]++;
    }
    const emergency = isEmergency(stats);
    if (emergency) {
      assert.equal(goal, 'survival');
      country.firstEmergency ??= tick;
    }
    const lostExpansion = old.goal === 'expansion' && (stats.stability < 60 || stats.warFatigue >= 50 ||
      !stats.militaryMilli || !stats.populationMilli || !stats.economyMilli);
    if (lostExpansion) {
      assert.notEqual(goal, 'expansion');
      data.expansionLost++;
    }
    if (old.goal && old.goal !== goal) {
      inc(data.transitions, old.goal + '->' + goal);
      data.goalChanges.push({ id, tick, from: old.goal, to: goal, days: tick - old.goalSinceTick,
        lostExpansion, emergency, stability: stats.stability, warFatigue: stats.warFatigue });
    }
    if (choice?.createdTick !== tick) continue;
    if (choice.reasonCodes[0] === 'weighted-choice') weighted++;
    const action = choice.action;
    data.actions[action]++;
    country.actions[action]++;
    if (action === 'hold') continue;
    starts++;
    if (old.nextActionTick) inc(data.startGaps, tick - old.nextActionTick + 14);
    if (old.cooldownUntil[action]) inc(data.repeatGaps, tick - old.cooldownUntil[action] + 28);
  }
  assert.equal(weekly.multiple, weighted);
  assert.equal(weekly.draws, weighted);
  data.aiDraws += weighted;
  data.startsByWeek.push(starts);
}

function observeWars(data, prev, state, m, cycles) {
  const wars = state.war.wars;
  const tick = state.tickCount;
  accumulate(data.totals, m);
  const year = +state.currentDate.slice(0, 4) - 2026 + Number(state.currentDate.slice(5) > '12-06');
  const annual = data.byYear[year] ??= metrics();
  accumulate(annual, m);
  if (cycles.weekly) {
    accumulate(data.byWeeklyGroup[tick / 7 % 4], m);
    inc(data.newWarsPerWeek, m.accepted);
    inc(data.attemptsPerWeek, m.attempts);
  }
  if (m.battles) inc(data.battlesByTickMod7, tick % 7, m.battles);
  if (m.rejected) data.conflicts.push({ tick, attempts: m.attempts, proposals: m.proposals, accepted: m.accepted });
  assert.equal(m.attempts + m.battles, m.draws);
  assert.equal(m.proposals, m.accepted + m.rejected);
  assert.equal(wars.length, data.totals.accepted);
  if (state.war === prev.war) return;
  const active = wars.filter(w => w.status === 'active').map(w => w.id);
  assert.ok(active.length <= 12 && wars.length <= 72 && m.accepted <= 2);
  data.maxActive = Math.max(data.maxActive, active.length);
  const stamp = { tick, date: state.currentDate };
  if (active.length > 1) data.first.simultaneous ??= { ...stamp, active };
  for (const w of wars) {
    const event = { ...stamp, id: w.id, attacker: w.attackerId, defender: w.defenderId };
    if (w.startedTick === tick) data.first.war ??= event;
    if (w.awaitingSinceTick === tick) data.first.awaitingPeace ??= { ...event, reason: w.stopReason };
    if (w.lastBattle?.tick !== tick) continue;
    event.battle = w.lastBattle;
    data.first.battle ??= event;
    if (cycles.weekly && cycles.monthly) data.first.monthlyWeeklyBattle ??= event;
    if (w.lastCaptureTick !== tick) continue;
    const territory = state.world.territories.find(t => t.id === w.lastBattle.targetId);
    const kind = territory.ownerId === territory.controllerId ? 'recapture' : 'capture';
    data.first[kind] ??= event;
    data.controlChanges.push({ ...event, kind });
  }
}

function checkReplay(state, midpoint) {
  const start = restoreSimulation(midpoint);
  const replay = advanceTicks(start, state.tickCount - start.tickCount).state;
  assert.deepEqual(replay, state);
  const save = serializeSimulation(state);
  assert.deepEqual(restoreSimulation(save), state);
  const replaySha256 = sha256(serializeSimulation(replay));
  assert.equal(sha256(save), replaySha256);
  return {
    from: start.tickCount, mode: start.war.mode, active: start.war.wars?.filter(w => w.status === 'active').length ?? 0,
    awaiting: start.war.wars?.filter(w => w.status === 'awaitingPeace').length ?? 0,
    matched: true, saveBytes: Buffer.byteLength(save), sha256: replaySha256,
  };
}

function checkpoint(state, data, midpoint, samples) {
  const { tickCount: tick, currentDate: date, war, countryStats, ai } = state;
  const { totals } = data;
  const stopReasons = {};
  const outcomeHints = {};
  const wars = war.wars.map(w => {
    if (w.stopReason) inc(stopReasons, w.stopReason);
    if (w.outcomeHint) inc(outcomeHints, w.outcomeHint);
    return {
      id: w.id, attacker: w.attackerId, defender: w.defenderId, start: w.startedTick, date: w.startedDate,
      duration: (w.awaitingSinceTick ?? tick) - w.startedTick, status: w.status, stopped: w.awaitingSinceTick,
      reason: w.stopReason, hint: w.outcomeHint, battles: w.battleCount, occupations: w.occupations.length,
    };
  });
  assert.equal(wars.reduce((sum, w) => sum + w.battles, 0), totals.battles);
  assert.equal(wars.reduce((sum, w) => sum + w.occupations, 0), totals.captures - totals.recaptures);
  assert.equal(totals.captures + totals.recaptures, data.controlChanges.length);
  const awaiting = wars.filter(w => w.status === 'awaitingPeace').length;
  const goalCounts = counts(goals);
  for (const row of ai.records) goalCounts[row.goal]++;
  const atEnd = keyed(fields, key => {
    const values = countryStats.map(row => row[key]);
    const known = values.filter(v => v !== null);
    return { min: Math.min(...known), max: Math.max(...known), null: values.length - known.length,
      zero: known.filter(v => !v).length };
  });
  return structuredClone({
    ...data, tick, date, weekly: data.startsByWeek.length, goalCounts, atEnd, active: wars.length - awaiting,
    awaiting, maxUnresolved: wars.length, maxBusyCountries: wars.length * 2, wars, stopReasons, outcomeHints,
    completedGoalDays: distribution(data.goalChanges.map(entry => entry.days)),
    openGoalDays: distribution(ai.records.map(row => tick - row.goalSinceTick)),
    emergencyCountries: Object.values(data.countries).filter(row => row.firstEmergency).length,
    starts: distribution(data.startsByWeek), rng: state.rng, totalDraws: data.aiDraws + totals.draws,
    replay: checkReplay(state, midpoint), timingsMs: measure(samples), errors: 0, integrityViolations: 0,
  });
}

function simulate(seed) {
  let state = createSimulation(seed);
  assert.equal(state.war.mode, 'enabled');
  assert.equal(state.world.countries.filter(c => c.participation === 'eligible').length, 144);
  const owners = state.world.territories.map(t => [t.id, t.ownerId]);
  const data = {
    seed, first: {}, maxActive: 0, totals: metrics(), byYear: {}, byWeeklyGroup: Array.from({ length: 4 }, metrics),
    newWarsPerWeek: {}, attemptsPerWeek: {}, battlesByTickMod7: {}, conflicts: [], controlChanges: [],
    actions: counts(actions), countries: keyed(state.world.countries.map(c => c.id), () => ({ actions: counts(actions) })),
    aiDraws: 0, firstGoals: counts(goals), goalChanges: [], transitions: {}, expansionLost: 0, monthly: 0,
    startsByWeek: [], startGaps: {}, repeatGaps: {}, ranges: keyed(fields, () => ({ min: Infinity, max: -Infinity })),
  };
  observeStats(data, state.countryStats);
  const results = [];
  const samples = [];
  const midpoints = new Map(milestones.map(n => [Math.floor(n / 2), null]));
  for (const [i, end] of milestones.entries()) {
    if (years[i] > 10 && !longSeeds.includes(seed)) break;
    while (state.tickCount < end) {
      const prev = state;
      const start = now();
      const result = advanceTick(prev, now);
      const elapsed = now() - start;
      state = result.state;
      const { cycles, weekly, warMetrics: m } = result;
      samples.push([elapsed, m.warMs, m.battleMs, weekly?.aiMs ?? 0, m.battles, Number(cycles.monthly)]
        .map(x => +x.toFixed(6)));
      if (cycles.monthly) data.monthly++;
      if (cycles.weekly) observeAI(data, prev, state, weekly);
      observeWars(data, prev, state, m, cycles);
      if (m.captures || m.recaptures) assert.deepEqual(state.world.territories.map(t => [t.id, t.ownerId]), owners);
      else assert.equal(state.world, prev.world);
      if (m.battles || cycles.monthly) observeStats(data, state.countryStats);
      else assert.equal(state.countryStats, prev.countryStats);
      let expected = prev.rng;
      for (let j = 0; j < m.draws + (weekly?.draws ?? 0); j++) expected = nextRandom(expected).rng;
      assert.deepEqual(state.rng, expected);
      if (midpoints.has(state.tickCount)) midpoints.set(state.tickCount, serializeSimulation(state));
    }
    assert.equal(state.currentDate, dates[i]);
    assert.equal(data.monthly, years[i] * 12);
    assert.equal(Object.keys(data.byYear).length, years[i]);
    assert.deepEqual(data.byYear[0], undefined);
    assert.equal(data.startsByWeek.length, Math.floor(end / 7));
    results.push(checkpoint(state, data, midpoints.get(Math.floor(end / 2)), samples));
    console.error('Verified', seed, state.currentDate, JSON.stringify(data.totals));
  }
  return { seed, results, samples };
}

function noWar(mode) {
  const world = createInitialWorld();
  if (mode === 'disabled') world.countries.push({ ...world.countries[0], id: allocateCountryId(world), sourceRef: null });
  let state = createSimulation(baseline.seed, { world, startDate });
  assert.equal(state.war.mode, mode);
  assert.ok(state.world.countries.every(c => c.participation === 'undecided'));
  const initial = state.war;
  let aiDraws = 0;
  const results = [];
  // Tick 18262 (half of 100 years) precedes the 50-year checkpoint by one day.
  const midpoints = new Map(milestones.map(n => [Math.floor(n / 2), null]));
  for (const reference of baseline.comparison.filter(r => r.mode === mode)) {
    while (state.tickCount < reference.tick) {
      const result = advanceTick(state, now);
      state = result.state;
      assert.equal(result.warMetrics.draws, 0);
      aiDraws += result.weekly?.draws ?? 0;
      assert.equal(state.war, initial);
      if (midpoints.has(state.tickCount)) midpoints.set(state.tickCount, serializeSimulation(state));
    }
    const { world, countryStats, ai, rng, currentDate, tickCount } = state;
    const hash = sha256(JSON.stringify({ world, countryStats, ai, rng, currentDate, tickCount, startDate }));
    assert.equal(hash, reference.sha256);
    assert.equal(currentDate, reference.currentDate);
    results.push({ ...reference, v4Sha256: hash, matched: true, aiDraws, warDraws: 0, replay: checkReplay(state, midpoints.get(Math.floor(reference.tick / 2))) });
    console.error('Verified v3', mode, state.currentDate);
  }
  return results;
}

const runs = [...longSeeds, 1, 2, 3, 4, 5, 6, 7].map(simulate);
const comparisons = ['enabled', 'disabled'].flatMap(noWar);
console.log(JSON.stringify({
  environment: { node: process.version, platform: platform(), release: release(), arch: arch(), cpu: cpus()[0].model },
  baseline: baseline.commit, accessDataSha256, accessDataVersion, startDate,
  method: {
    totals: 'Cumulative at each endpoint. Draws = war attempts + battles. Total draws include AI. Reviews count scheduled countries with free slots, usable bases and no individual stops.',
    actions: 'Only new decisions. Starts count non-hold choices per week, gaps in days by country. First emergency is the first emergency weekly evaluation.',
    years: 'byYear groups ticks from December 7 through December 6. byWeeklyGroup includes weekly ticks only, indexed by (tick / 7) % 4.',
    samples: 'Each row is one day starting at tick 1. Columns: tick ms, war ms, battle phase ms, AI ms, battle count, month boundary. Nearest-rank P95.',
    replay: 'Full state and serialized SHA-256 after untimed replay from each midpoint. v3 vs v4 hashes exclude versions and war.',
    integrity: 'Assertions stop on first violation.',
  },
  results: runs.flatMap(run => run.results), comparisons, samples: keyed(runs.map(r => r.seed), seed => runs.find(r => r.seed === seed).samples),
}));
