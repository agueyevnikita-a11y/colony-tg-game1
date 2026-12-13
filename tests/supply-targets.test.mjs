import assert from 'node:assert/strict';
import test from 'node:test';
import { loadComponent } from './render-component.mjs';

const { supplyTargets } = loadComponent('lib/game/supply-targets.ts');
const { BUILDINGS, HQ_UPGRADES } = loadComponent('lib/game/config.ts');
const { RESEARCH_TREE } = loadComponent('lib/game/research.ts');

const mine = { type: 'mine', id: 'west', status: 'active', x: 1, y: 2, level: 2,
  nextUpgrade: { level: 3, cost: { ore: 392, parts: 7, credits: 262 } } };
const hq = { type: 'hq', id: 'base', status: 'active', level: '3', nextUpgrade: { level: 4, ...HQ_UPGRADES[4] } };
const city = {
  buildings: [mine, hq, { ...mine, id: 'east', x: 3 }, { ...mine, id: 'busy', status: 'upgrading' }],
  catalog: Object.entries(BUILDINGS).map(([type, cfg]) => ({ type, ...cfg })),
  state: { hq_level: '3' },
  research: { completed: ['basic_theory'], catalog: RESEARCH_TREE, labStatus: 'active', labLevel: 1 },
};

test('a building comparison distinguishes identical sites, excludes paid work and uses current prices', () => {
  const saved = structuredClone(city);
  const choices = supplyTargets(city, null);
  const byId = id => choices.find(item => item.id === id);
  assert.equal(choices[0].id, 'upgrade:base:4');
  assert.deepEqual(choices[0].cost, HQ_UPGRADES[4].cost);
  assert.deepEqual(byId('upgrade:west:3').cost, mine.nextUpgrade.cost);
  assert.match(byId('upgrade:west:3').name, /2, 3/);
  assert.match(byId('upgrade:east:3').name, /4, 3/);
  for (const id of ['upgrade:busy:3', 'build:hq', 'build:observatory', 'build:deep_mine', 'research:basic_theory']) {
    assert.equal(byId(id), undefined);
  }
  assert.deepEqual(byId('build:warehouse').cost, BUILDINGS.warehouse.baseBuildCost);
  assert.deepEqual(city, saved);
  assert.deepEqual(supplyTargets(null, null), []);
});

test('a pinned technology follows its unpaid prerequisite, respects a paid timer and flags missing lab levels', () => {
  const target = 'deep_drilling';
  const first = supplyTargets(city, target);
  assert.equal(first[0].id, 'research:extraction_ai');
  assert.deepEqual(first[0].cost, { science: 159, credits: 1200, parts: 40 });
  const studying = supplyTargets({ ...city, research: { ...city.research, active: { research_key: 'extraction_ai' } } }, target);
  assert.equal(studying[0].kind, 'upgrade');
  assert.ok(!studying.some(item => item.key === 'extraction_ai' || item.key === target));
  const researched = { ...city.research, completed: ['basic_theory', 'extraction_ai'] };
  const next = supplyTargets({ ...city, research: researched }, target);
  assert.equal(next[0].key, target);
  assert.match(next[0].requirement, /центр ур. 2/);
  assert.deepEqual(next[0].cost, { science: 360, credits: 2800, parts: 160 });
  const later = supplyTargets({ ...city, research: { ...researched, labLevel: 2 } }, target);
  assert.equal(later[0].requirement, undefined);
  assert.ok(supplyTargets({ ...city, research: { ...researched, completed: [...researched.completed, target] } }, target)
    .some(item => item.id === 'build:deep_mine'));
});
