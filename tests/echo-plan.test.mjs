import assert from 'node:assert/strict';
import test from 'node:test';
import { loadComponent } from './render-component.mjs';

const { echoPlan, parallelEchoGoal } = loadComponent('lib/game/echo-plan.ts');
const { RESEARCH_TREE } = loadComponent('lib/game/research.ts');
const { upgradeCost, upgradeTimeSec } = loadComponent('lib/game/economy.ts');
const now = Date.parse('2026-12-13T00:00:00Z');
const end = seconds => new Date(now + 1000 * seconds).toISOString();
function lab(id, level, seconds = null) {
  return {
    id, type: 'research_lab', level, status: seconds === null ? 'active' : level ? 'upgrading' : 'building',
    target_level: seconds === null ? null : level + 1, completes_at: seconds === null ? null : end(seconds),
    nextUpgrade: { level: level + 1, timeSec: upgradeTimeSec('research_lab', level + 1), cost: upgradeCost('research_lab', level) },
  };
}
function city(...labs) {
  return {
    state: { hq_level: 4, ore: '640', parts: 30, credits: '1250', science: 350 },
    buildings: [...labs, { id: 'oven', type: 'foundry', status: 'active', level: 1 }],
    activeJobs: [{ building_id: 'oven', parts_reward: '35' }, { building_id: 'unknown', parts_reward: 300 }],
    caps: { parts: 230 }, escrow: { parts: '40' },
    research: { completed: ['basic_theory'], active: null, catalog: structuredClone(RESEARCH_TREE) },
  };
}

test('parallel batches forecast the next price, count only paid parts and stop once covered', () => {
  const snapshot = city(lab('A', 1, 200));
  const prepare = () => parallelEchoGoal(snapshot, echoPlan(snapshot, now));
  assert.equal(prepare(), null, 'the reserved storage would block the upgrade');
  snapshot.escrow.parts = 0;
  assert.equal(prepare().id, 'upgrade:A:3');
  assert.equal(prepare().partsToProduce, 145);
  const settled = city(lab('A', 2));
  assert.deepEqual(prepare().cost, upgradeCost('research_lab', 2));
  assert.equal(prepare().cost.parts, echoPlan(settled, now).cost.parts);
  snapshot.buildings[0] = lab('A', 2, 200);
  assert.equal(prepare().id, 'research:signal_analysis');
  assert.equal(prepare().partsToProduce, 115);
  snapshot.activeJobs[0].parts_reward = '175';
  assert.equal(prepare().partsToProduce, 0);
  assert.equal(prepare().queuedParts, 150);
  snapshot.buildings[0] = lab('A', 3);
  assert.equal(prepare(), null);
});

test('initial construction and the paid build timer are distinct, including Premium', () => {
  const snapshot = city();
  const first = echoPlan(snapshot, now);
  assert.equal(first.phase, 'build');
  assert.equal(first.seconds, 300);
  assert.deepEqual(first.cost, { ore: 400, parts: 80, credits: 600 });
  snapshot.state.premium = true;
  assert.equal(echoPlan(snapshot, now).seconds, 285);
  snapshot.buildings.push(lab('new', 0, 60));
  assert.deepEqual(echoPlan(snapshot, now + 1), {
    phase: 'upgrading', labId: 'new', level: 0, targetLevel: 1, endsAt: end(60), seconds: 60,
  });
  assert.equal(echoPlan(snapshot, now + 60000).phase, 'refresh');
});

test('plan only the best active lab’s next step, counting foundry output as future stock', () => {
  const snapshot = city(lab('A', 1), lab('B', 2));
  snapshot.buildings[1].nextUpgrade.timeSec = 642;
  const before = structuredClone(snapshot);
  assert.deepEqual(echoPlan(snapshot, now), {
    phase: 'upgrade', labId: 'B', level: 2, targetLevel: 3, seconds: 642,
    cost: { ore: 1030, parts: 210, credits: 1540 }, missing: { ore: 390, parts: 180, credits: 290 },
    capacityMissing: { parts: 20 }, queuedParts: 35, partsToProduce: 145,
  });
  assert.deepEqual(snapshot, before);
  const first = echoPlan(city(lab('A', 1)), now);
  assert.deepEqual(first.cost, { ore: 640, parts: 130, credits: 960 });
  assert.equal(first.targetLevel, 2);
  assert.equal(first.seconds, 450);
});

test('prefer a paid route to level three over a duplicate upgrade, but use an already active level three immediately', () => {
  const snapshot = city(lab('low', 1), lab('mid', 1, 10), lab('high', 2, 70), lab('late', 3, 90));
  assert.deepEqual(echoPlan(snapshot, now), {
    phase: 'upgrading', labId: 'high', level: 2, targetLevel: 3, endsAt: end(70), seconds: 70,
  });
  snapshot.buildings.unshift(lab('working', 3));
  assert.equal(echoPlan(snapshot, now).phase, 'research');
  assert.equal(echoPlan(snapshot, now).labId, 'working');
});

test('research price includes science from the current catalog and fully funded quotes still await confirmation', () => {
  const snapshot = city(lab('A', 3));
  assert.deepEqual(echoPlan(snapshot, now), {
    phase: 'research', labId: 'A', level: 3, seconds: 5400,
    cost: { science: 450, credits: 4200, parts: 180 }, missing: { science: 100, credits: 2950, parts: 150 },
    capacityMissing: {}, queuedParts: 35, partsToProduce: 115,
  });
  const entry = snapshot.research.catalog.find(item => item.key === 'signal_analysis');
  entry.science = 410;
  entry.timeSec = 99;
  Object.assign(snapshot.state, { credits: 4200, science: '410', parts: 180 });
  const funded = echoPlan(snapshot, now);
  assert.equal(funded.phase, 'research');
  assert.equal(funded.cost.science, 410);
  assert.equal(funded.seconds, 99);
  assert.deepEqual(funded.missing, {});
});

test('another study, the paid analysis and confirmed completion never suggest another purchase', () => {
  const snapshot = city(lab('A', 3));
  const active = { research_key: 'extraction_ai', completes_at: end(7) };
  snapshot.research.active = active;
  assert.equal(echoPlan(snapshot, now).phase, 'waiting');
  active.research_key = 'signal_analysis';
  assert.deepEqual(echoPlan(snapshot, now + 3500), {
    phase: 'analyzing', name: 'Спектральный анализ', endsAt: end(7), seconds: 4,
  });
  assert.equal(echoPlan(snapshot, now + 7000).phase, 'refresh');
  snapshot.research.completed.push('signal_analysis');
  snapshot.buildings = [];
  snapshot.research.active = { research_key: 'solar_lattice', completes_at: end(20) };
  assert.deepEqual(echoPlan(structuredClone(snapshot), now), { phase: 'complete' });
});

test('stale or incomplete data do not generate a quote', () => {
  const snapshot = city(lab('A', 2));
  for (const invalid of [null, {}, city(lab('A', 2), lab('A', 1)), city(lab('A', 1, -3)),
    city({ ...lab('A', 2), nextUpgrade: null }), city({ ...lab('A', 1, 80), target_level: 3 }),
    { ...snapshot, state: { ...snapshot.state, credits: null } },
    ...[{ completed: [] }, { labLevel: 3 }, { catalog: [] }, { active: { research_key: 'signal_analysis' } }]
      .map(change => ({ ...snapshot, research: { ...snapshot.research, ...change } })),
  ]) assert.deepEqual(echoPlan(invalid, now), { phase: 'refresh' });
});
