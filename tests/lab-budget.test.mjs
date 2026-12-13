import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { loadComponent } from './render-component.mjs';

const { labPlan, labReserve, labSpendingGap, labWaitSeconds } = loadComponent('lib/game/lab-budget.ts');
const { LabSpendingNotice } = loadComponent('components/LabSpendingNotice.tsx');
const foundry = { id: 'a', level: 1, x: 1, y: 1, type: 'foundry', status: 'active' };
const mine = { ...foundry, id: 'mine', type: 'mine', x: 2 };
const resources = { ore: 671, energy: 333, parts: 0, credits: 1774 };
const paid = { building_id: 'a', parts_reward: '35', completes_at: '2099-01-01T00:05:00Z' };
const plan = overrides => labPlan({ buildings: [foundry, mine], jobs: [], resources, partsCapacity: 800, ...overrides });

test('the city quote and the reserve include the same linked alloy order as the workshop', () => {
  assert.deepEqual(plan().order, { buildingId: 'a', link: 'ore', cycles: 3, ore: 255, energy: 120, parts: 105, seconds: 900 });
  assert.deepEqual(labReserve(plan()), { ore: 655, energy: 120, parts: 0, credits: 600 });
  assert.equal(labReserve(plan({ buildings: [foundry] })).ore, 700);
  const solar = { ...mine, x: 1, y: 2, id: 'solar', type: 'solar' };
  const low = plan({ buildings: [foundry, mine, solar], resources: { ...resources, energy: 100 } });
  assert.equal(low.order.link, 'energy');
  assert.equal(low.order.energy, 96);
  assert.equal(plan({ buildings: [{ ...foundry, id: 'b', x: 6 }, foundry, mine] }).order.buildingId, 'a');
});

test('only paid work from city foundries counts and each cycle must fit', () => {
  const part = plan({ jobs: [paid, { ...paid, building_id: 'other' }] });
  assert.equal(part.order.cycles, 2);
  assert.equal(part.incoming, 105);
  assert.equal(labReserve(part).ore, 570);
  const full = plan({ jobs: [paid, paid, paid] });
  assert.equal(full.order, null);
  assert.equal(labReserve(full).ore, 400);
  assert.equal(plan({ partsCapacity: 104 }).order, null);
  assert.equal(plan({ partsCapacity: 105 }).order.cycles, 3);
  assert.equal(plan({ jobs: Array(6).fill({ ...paid, parts_reward: 1 }) }).order, null);
});

test('missing or malformed information cannot produce a batch recommendation', () => {
  for (const patch of [{ jobs: undefined }, { resources: { parts: '' } }, { jobs: [{ ...paid, completes_at: '?' }] },
    { jobs: [{ ...paid, parts_reward: -35 }] }, { partsCapacity: Infinity }, { partsMultiplier: 0 },
    { buildings: [{ ...foundry, status: 'upgrading' }] }, { buildings: [{ ...foundry, level: 16 }] },
    { buildings: [foundry, { ...mine, type: 'research_lab', status: 'building' }] }]) {
    assert.equal(plan(patch)?.order ?? null, null);
  }
});

test('a spending warning quantifies only affected reserves and never replaces an action', () => {
  const budget = plan();
  const gap = cost => labSpendingGap(resources, cost, budget);
  assert.deepEqual(gap({ ore: 120, credits: 100 }), { ore: 104 });
  assert.deepEqual(gap({ ore: 200, credits: 160 }), { ore: 184 });
  assert.deepEqual(gap({ credits: 1200, energy: 220 }), { credits: 26, energy: 7 });
  assert.equal(gap({ ore: 16 }), null);
  assert.equal(gap({ ore: 700 }), null);
  const view = cost => renderToStaticMarkup(createElement(LabSpendingNotice, { cost, plan: budget, resources }));
  assert.match(view({ ore: 120 }), /плавку и исследовательский центр.*104/);
  assert.doesNotMatch(view({ ore: 120 }), /<button/);
  assert.equal(view({ ore: 16 }), '');
});

test('reserve uses the surplus of planned and already paid batches without spending future stock', () => {
  const stock = { ...resources, parts: 70 };
  for (const jobs of [[], [paid]]) {
    const budget = plan({ resources: stock, jobs });
    assert.equal(labSpendingGap(stock, { parts: 20 }, budget), null);
    assert.deepEqual(labSpendingGap(stock, { parts: 30 }, budget), { parts: 5 });
    assert.equal(labSpendingGap(stock, { parts: 71 }, budget), null);
  }
});

test('parallel mining and already paid work use the longer wait and respect offline limits', () => {
  const wait = overrides => labWaitSeconds({ now: Date.parse('2099-01-01T00:00:00Z'), partsAt: paid.completes_at,
    missing: { ore: 60, parts: 35 }, oreRate: 120, offlineCapHours: 8, storageBlocked: false, ...overrides });
  assert.equal(wait(), 1800);
  assert.equal(wait({ missing: { ore: 2, parts: 35 } }), 300);
  for (const patch of [{ storageBlocked: true }, { oreRate: 0 }, { partsAt: undefined }, { missing: { ore: 961 } },
    { missing: { credits: 1 } }, { missing: { energy: 1 } }, { missing: { science: 2 } }]) assert.equal(wait(patch), null);
});
