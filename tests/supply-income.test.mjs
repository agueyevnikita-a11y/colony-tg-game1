import assert from 'node:assert/strict';
import test from 'node:test';
import { loadComponent } from './render-component.mjs';

const { supplyIncome } = loadComponent('lib/game/supply-income.ts');
const { createTutorialDemo } = loadComponent('scripts/demo/tutorial-demo.js');
const { calculateResearchIncome } = loadComponent('lib/game/research-income.ts');
const building = (type, level = 1, status = 'active') => ({ type, level, status });
const caps = { ore: 3500, energy: 2100, parts: 1400 };
const zero = { ore: 0, energy: 0, credits: 0, science: 0 };

test('the starting demo produces the forecast stock in one hour without a preview changing the session', () => {
  const demo = createTutorialDemo(Date.UTC(2026, 11, 13));
  const game = demo.getState(), copy = structuredClone(game);
  const income = supplyIncome(game);
  assert.deepEqual(game, copy);
  assert.deepEqual(income, { rates: { ...zero, ore: 120, energy: 100 }, caps, carry: zero, offlineHours: 8 });
  demo.advance(3600);
  for (const key of Object.keys(zero)) assert.equal(demo.getState().state[key] - copy.state[key], income.rates[key]);
});

test('all active producers match settlement with research, premium and a partially built city', () => {
  const buildings = [
    { ...building('mine', 2), production: { resource: 'ore', perHour: 186 } },
    building('deep_mine'), building('solar_array'), building('solar'), building('habitat'),
    building('research_lab'), building('research_lab', 2), building('trade_hub'),
    building('solar', 0, 'building'), building('research_lab', 3, 'upgrading'),
  ];
  const completed = ['extraction_ai', 'solar_lattice', 'basic_theory', 'archive_network'];
  const income = supplyIncome({ state: { premium: true }, buildings, caps, research: { completed } });
  const hourly = calculateResearchIncome({ buildings, premium: true, from: 0, to: 3600000,
    research: completed.map(key => ({ key, completedAt: null })) });
  assert.deepEqual(income.rates, hourly);
  assert.equal(income.offlineHours, 12);
  assert.equal(income.rates.credits, 63);
  assert.ok(Math.abs(income.rates.ore - 532.539) < 1e-8);
  assert.ok(Math.abs(income.rates.science - 46.2) < 1e-8);
});

test('carry and liquid capacity match the snapshot even when escrow exceeds a temporary cap', () => {
  const state = { ore: 800, passive_carry: { ore: 0.6, energy: '0.1', science: 0.999 } };
  const income = supplyIncome({ state, buildings: [building('mine', '1')], caps: { ...caps, parts: '1400' },
    escrow: { ore: '3000', energy: 150, parts: 1500 }, offlineCapHours: 4.5 });
  assert.deepEqual(income.caps, { ore: 500, energy: 1950, parts: 0 });
  assert.deepEqual(income.carry, { ore: 0.6, energy: 0.1, credits: 0, science: 0.999 });
  assert.equal(income.offlineHours, 4.5);
  assert.equal(state.ore, 800);
});

test('invalid capacity, carry or production values do not yield a forecast', () => {
  const game = { state: {}, buildings: [], caps };
  for (const change of [
    { caps: undefined }, { caps: { ...caps, energy: ' ' } }, { escrow: { parts: -1 } },
    { state: { passive_carry: { energy: 1 } } }, { state: { passive_carry: { science: NaN } } },
    { state: { premium: 'false' } }, { research: { completed: 'invalid' } },
    { buildings: [building('mine', 0)] }, { buildings: [building('habitat', 100)] },
    { buildings: [building('unknown')] }, { offlineCapHours: Infinity }, { offlineCapHours: 0 },
  ]) assert.equal(supplyIncome({ ...game, ...change }), null);
  assert.equal(supplyIncome(null), null);
});
