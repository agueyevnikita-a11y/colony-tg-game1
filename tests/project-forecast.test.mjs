import assert from 'node:assert/strict';
import test from 'node:test';
import { loadComponent } from './render-component.mjs';

const { projectForecast } = loadComponent('lib/game/project-forecast.ts');
const { SUPPLY_PROJECTS, remainingSupplyRequirements } = loadComponent('lib/game/supply-projects.ts');
const { HQ_UPGRADES } = loadComponent('lib/game/config.ts');
const { RESEARCH_TREE } = loadComponent('lib/game/research.ts');
const none = { ore: 0, energy: 0, parts: 0 };
const funded = { ...none, credits: 0, science: 0 };
const stock = { ore: 1134, energy: 1650, parts: 30, credits: '1671', science: 1511 };
const base = HQ_UPGRADES[4].cost;

function project(id, stageIndex = 0, shipped = {}) {
  const definition = structuredClone(SUPPLY_PROJECTS.find(item => item.id === id));
  const delivered = { ...none, ...shipped };
  const remaining = remainingSupplyRequirements(definition.stages[stageIndex].requirements, delivered);
  return { ...definition, stageIndex, delivered, remaining, completed: false, completedAt: null,
    started: !!stageIndex || Object.values(delivered).some(Boolean), ready: !Object.values(remaining).some(Boolean) };
}

test('the first two post-station choices compare the same HQ4 budget without charging for future smelting', () => {
  const route = projectForecast(project('cargo_route'), stock, base);
  const district = projectForecast(project('dawn_district'), stock, base);
  assert.deepEqual(route.before, { ...funded, ore: 1366, parts: 470, credits: 829 });
  assert.deepEqual(district.before, route.before);
  assert.deepEqual(route.after, { ...funded, ore: 1666, parts: 500, credits: 129 });
  assert.deepEqual(district.after, { ...funded, ore: 1766, parts: 500, credits: 329 });
  assert.deepEqual(route.missingForStage, { ...none, parts: 40 });
  assert.deepEqual(district.missingForStage, { ...none, parts: 75 });
  assert.deepEqual(route.unreserved, { ...none, energy: 100 });
  assert.deepEqual(district.unreserved, route.unreserved);
});

test('science can close the research gap, but donating materials may create a new one', () => {
  const tech = RESEARCH_TREE.find(item => item.key === 'deep_drilling');
  const cost = { ...tech.cost, science: tech.science };
  const city = { ore: 400, energy: 100, parts: 230, science: 340, credits: 2300 };
  const route = projectForecast(project('cargo_route'), city, cost);
  const district = projectForecast(project('dawn_district'), city, cost);
  assert.deepEqual(route.before, { ...funded, credits: 500, science: 20 });
  assert.deepEqual(route.after, { ...funded, science: 20 });
  assert.deepEqual(district.after, { ...funded, parts: 35 });
  assert.deepEqual(district.unreserved, { ore: 400, energy: 100, parts: 70 });
  const stocked = projectForecast(project('dawn_district'), { ...city, parts: 265 }, cost);
  assert.deepEqual(stocked.after, funded);
  assert.equal(stocked.unreserved.parts, 105);
});

test('a partial shipment uses only the unpaid balance and can be previewed repeatedly in either order', () => {
  const current = project('cargo_route', 0, { ore: 280, energy: 100, parts: 35 });
  const city = { ...stock, ore: '450.75', parts: '27.99', energy: 0 };
  const cost = { ore: 440, parts: 10, energy: 90, credits: 2500 };
  const snapshot = structuredClone({ current, city, cost });
  const forecast = projectForecast(current, city, cost);
  assert.deepEqual(forecast.before, { ...funded, energy: 90, credits: 829 });
  assert.deepEqual(forecast.after, { ...funded, ore: 10, parts: 10, energy: 90, credits: 129 });
  assert.deepEqual(forecast.unreserved, { ore: 10, parts: 17, energy: 0 });
  assert.deepEqual(forecast.missingForStage, { ...none, parts: 8 });
  assert.equal(forecast.incomingParts, 0);
  for (const queued of [5, 8, 35]) {
    assert.deepEqual(projectForecast(current, city, cost, queued), { ...forecast, incomingParts: Math.min(8, queued) });
  }
  projectForecast(project('dawn_district'), city, cost);
  assert.deepEqual(projectForecast(current, city, cost), forecast);
  assert.deepEqual({ current, city, cost }, snapshot);
});

test('ready shipments use the saved terms, with no second delivery or reward from a later stage', () => {
  const definition = SUPPLY_PROJECTS.find(row => row.id === 'cargo_route');
  const ready = project('cargo_route', 1, definition.stages[1].requirements);
  ready.version = 2;
  ready.stages[1].reward = { credits: 300, science: 10, crystals: 3, cosmeticIds: ['kept'] };
  const forecast = projectForecast(ready, stock, { ...base, science: 1550 }, 400);
  assert.deepEqual(forecast.before, { ...funded, ore: 1366, parts: 470, credits: 829, science: 39 });
  assert.deepEqual(forecast.after, { ...forecast.before, credits: 529, science: 29 });
  assert.deepEqual(forecast.missingForStage, none);
  assert.deepEqual(forecast.unreserved, none);
  assert.equal(forecast.incomingParts, 0);
  assert.deepEqual(forecast.reward, ready.stages[1].reward);
  forecast.reward.cosmeticIds.pop();
  assert.deepEqual(ready.stages[1].reward.cosmeticIds, ['kept']);
});

test('completed projects, mixed snapshots and invalid amounts do not produce a funding promise', () => {
  const valid = project('cargo_route');
  const bad = overrides => assert.equal(projectForecast({ ...valid, ...overrides }, stock, base), null);
  for (const overrides of [
    { completed: true }, { completedAt: '2026-12-13' }, { stageIndex: 3 }, { stageIndex: -1 }, { stageIndex: 0.5 },
    { id: 'missing' }, { version: 0 }, { stages: null }, { stages: [{}] }, { ready: true },
    { remaining: none }, { delivered: { ...none, parts: 1 } }, { delivered: undefined },
    { remaining: { ...valid.remaining, ore: -5 } }, { remaining: { ...valid.remaining, ore: 300.5 } },
  ]) bad(overrides);
  for (const value of [null, NaN, Infinity, -1, 'invalid', '', true, [], Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(projectForecast(valid, { ...stock, credits: value }, base), null);
    assert.equal(projectForecast(valid, stock, { parts: value }), null);
    assert.equal(projectForecast(valid, stock, base, value), null);
    const broken = project('dawn_district');
    broken.stages[0].reward.science = value;
    assert.equal(projectForecast(broken, stock, base), null);
  }
  assert.equal(projectForecast(valid, { ...stock, energy: undefined }, base), null);
  assert.equal(projectForecast(valid, stock, { parts: 0.5 }), null);
  assert.equal(projectForecast(valid, stock, base, 0.5), null);
});
