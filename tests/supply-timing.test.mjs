import assert from 'node:assert/strict';
import test from 'node:test';
import { loadComponent } from './render-component.mjs';

const { supplyTiming } = loadComponent('lib/game/supply-timing.ts');
const { SUPPLY_PROJECTS, remainingSupplyRequirements } = loadComponent('lib/game/supply-projects.ts');
const stamp = seconds => new Date(Date.UTC(2026, 11, 13) + seconds * 1000).toISOString();
const foundry = { id: 'a', type: 'foundry', level: 1, status: 'active', x: 1, y: 1 };
const second = { ...foundry, id: 'b', x: 3 };
const mine = { ...foundry, id: 'm', type: 'mine', x: 0 };
const caps = { ore: 2000, energy: 1200, parts: 800 };
const supplyProjects = { available: true, unlocked: true };
const job = (building_id, seconds, parts_reward = 35) => ({
  id: building_id + '-' + seconds, building_id, parts_reward, completes_at: stamp(seconds),
});
function city(stock = {}, changes = {}) {
  return { buildings: [foundry], activeJobs: [], caps, supplyProjects,
    state: { ore: 1000, energy: 500, parts: 0, credits: 0, science: 0, last_tick_at: stamp(0), ...stock }, ...changes };
}
function cargo(shipped = {}) {
  const definition = structuredClone(SUPPLY_PROJECTS.find(p => p.id === 'cargo_route'));
  const delivered = { parts: 0, ore: 0, energy: 0, ...shipped };
  const remaining = remainingSupplyRequirements(definition.stages[0].requirements, delivered);
  return { ...definition, stageIndex: 0, delivered, remaining, ready: !Object.values(remaining).some(Boolean),
    started: Object.values(delivered).some(Boolean), completed: false, completedAt: null };
}

test('parallel paid queues cover the shipment and then the goal at their own completion times', () => {
  const game = city({ ore: 300, energy: 100 }, {
    buildings: [foundry, { ...second, status: 'upgrading' }],
    activeJobs: [job('a', 900), job('b', 180, '35'), job('a', 300)],
  });
  const before = structuredClone(game);
  const plan = supplyTiming(game, cargo(), { parts: 35, credits: 700 });
  assert.deepEqual(game, before);
  assert.equal(plan.queuedParts, 105);
  assert.equal(plan.firstOrder, null);
  assert.equal(plan.nextOrder, null);
  assert.equal(plan.stage.seconds, 300);
  assert.equal(plan.goal.seconds, 900);
  assert.deepEqual(plan.stage.stock, { ore: 0, energy: 0, parts: 0, credits: 700, science: 0 });
  assert.deepEqual(plan.goal.stock, { ...plan.stage.stock, parts: 35 });
  assert.equal(plan.stage.oreSpent + plan.goal.oreSpent, 0);
});

test('a blocked whole cycle stays in its workshop while a later smaller cycle fits', () => {
  const game = city({ parts: 30 }, { buildings: [foundry, second], escrow: { parts: 730 },
    activeJobs: [job('a', -60, 70), job('b', 121.25)] });
  const direct = supplyTiming(game, null, { parts: 65 });
  assert.equal(direct.goal.seconds, 122);
  assert.equal(direct.goal.stock.parts, 65);
  assert.equal(direct.goal.cycles, 0);
  const blocked = supplyTiming(game, null, { parts: 70 });
  assert.equal(blocked.goal, null);
  assert.deepEqual(blocked.issue, { phase: 'goal', kind: 'space', resource: 'parts', amount: 65 });
});

test('an immediate partial shipment frees a paid cycle without waiting for a later workshop', () => {
  const game = city({ parts: 35 }, { buildings: [foundry, second], escrow: { parts: 765 },
    activeJobs: [job('a', -1), job('b', 3600)] });
  const plan = supplyTiming(game, cargo(), { credits: 700 });
  assert.equal(plan.stage.seconds, 0);
  assert.equal(plan.stage.partial, true);
  assert.equal(plan.goal.seconds, 0);
  assert.equal(plan.firstOrder, null);
});

test('a new order pays only for missing cycles and starts behind the same workshop queue', () => {
  const game = city({ ore: 100, energy: 40 }, { activeJobs: [job('a', 480)] });
  const plan = supplyTiming(game, null, { parts: 70 });
  assert.equal(plan.firstOrder.cycles, 1);
  assert.equal(plan.goal.seconds, 780);
  assert.equal(plan.goal.oreSpent, 100);
  assert.equal(plan.goal.energySpent, 40);
  assert.equal(plan.goal.stock.parts, 70);
  const parallel = supplyTiming({ ...game, buildings: [foundry, second] }, null, { parts: 70 });
  assert.equal(parallel.firstOrder.buildingId, 'b');
  assert.equal(parallel.goal.seconds, 480);
});

test('a full queue delays the next launch until a slot opens and never bills paid cycles again', () => {
  const activeJobs = Array.from({ length: 6 }, (_, i) => job('a', 60 + 300 * i));
  const goal = { parts: 245 };
  const plan = supplyTiming(city({}, { activeJobs }), null, goal);
  assert.equal(plan.firstOrder, null);
  assert.equal(plan.nextOrder.seconds, 60);
  assert.equal(plan.nextOrder.order.cycles, 1);
  assert.equal(plan.goal.seconds, 1860);
  assert.equal(plan.goal.oreSpent, 100);
  const fresh = supplyTiming(city(), null, goal);
  assert.equal(fresh.firstOrder.cycles, 6);
  assert.equal(fresh.goal.batches, 2);
  assert.equal(fresh.goal.cycles, 7);
  assert.equal(fresh.goal.seconds, 2100);
  assert.equal(fresh.goal.oreSpent, 700);
});

test('the stage can be split across a tight warehouse but a single building payment cannot', () => {
  const game = city({ parts: 35 }, { escrow: { parts: '765' } });
  const plan = supplyTiming(game, cargo(), { parts: 36 });
  assert.equal(plan.stage.partial, true);
  assert.equal(plan.stage.cycles, 1);
  assert.equal(plan.stage.seconds, 300);
  assert.equal(plan.stage.stock.parts, 0);
  assert.equal(plan.firstOrder, null);
  assert.equal(plan.nextOrder.seconds, 0);
  assert.deepEqual(plan.issue, { phase: 'goal', kind: 'capacity', resource: 'parts', amount: 1 });
  const partial = supplyTiming(city({ ore: 100, energy: 0 }, { buildings: [mine], escrow: { ore: 1900 } }),
    cargo({ parts: 70, energy: 100 }), { ore: 100 });
  assert.equal(partial.stage.partial, true);
  assert.equal(partial.stage.seconds, 6000);
  assert.equal(partial.goal.seconds, 9000);
});

test('partial receipts and saved rewards are applied once even if logistics closes before claiming', () => {
  const game = city({ ore: 10, parts: 35, energy: 0 });
  const stage = cargo({ ore: 290, parts: 35, energy: 100 });
  assert.equal(supplyTiming(game, stage, { credits: 700 }).goal.seconds, 0);
  const closed = { ...game, supplyProjects: { ...supplyProjects, unlocked: false } };
  assert.equal(supplyTiming(closed, stage, {}), null);
  const ready = cargo({ ore: 300, parts: 70, energy: 100 });
  ready.stages[0].reward = { credits: 400, science: 25, crystals: 0, cosmeticIds: [] };
  const plan = supplyTiming(closed, ready, { credits: 401, science: 25 });
  assert.equal(plan.stage.seconds, 0);
  assert.deepEqual(plan.stage.stock, { ore: 10, parts: 35, energy: 0, credits: 400, science: 25 });
  assert.equal(plan.goal, null);
  assert.deepEqual(plan.issue, { phase: 'goal', kind: 'income', resource: 'credits', amount: 1 });
});

test('passive income continues during smelting and the demo rounds actions to five-minute steps', () => {
  const game = city({ ore: 84, passive_carry: { ore: 0.5 } }, { buildings: [foundry, mine] });
  const goal = { parts: 35, ore: 10 };
  const live = supplyTiming(game, null, goal);
  assert.equal(live.firstOrder, null);
  assert.equal(live.nextOrder.seconds, 15);
  assert.equal(live.nextOrder.order.ore, 85);
  assert.equal(live.goal.seconds, 315);
  assert.equal(live.goal.stock.ore, 10);
  const demo = supplyTiming({ ...game, offlineDemo: true }, null, goal);
  assert.equal(demo.nextOrder.seconds, 300);
  assert.equal(demo.goal.seconds, 600);
  assert.equal(demo.goal.stock.ore, 19);
});

test('no timer when production, raw materials or room for a whole cycle are missing', () => {
  for (const [game, kind, resource, amount] of [
    [city({}, { buildings: [mine] }), 'foundry', 'parts', 70],
    [city({ energy: 38 }), 'income', 'energy', 2],
    [city({ ore: 0 }, { buildings: [mine, foundry], escrow: { ore: 1920 } }), 'capacity', 'ore', 5],
    [city({}, { escrow: { parts: 766 } }), 'space', 'parts', 1],
  ]) {
    const plan = supplyTiming(game, cargo(), {});
    assert.equal(plan.stage, null);
    assert.equal(plan.goal, null);
    assert.deepEqual(plan.issue, { phase: 'stage', kind, resource, amount });
  }
  assert.equal(supplyTiming(city(), null, { science: 1 }).issue.resource, 'science');
});

test('malformed jobs, mixed snapshots and unsafe values never produce a timetable', () => {
  const invalid = [
    undefined, city({ ore: -1 }), city({ science: 1.2 }), city({}, { activeJobs: null }),
    city({}, { buildings: [foundry, foundry] }), city({}, { production: { partsMultiplier: 0 } }),
    city({ last_tick_at: 'bad' }, { activeJobs: [job('a', 30)] }),
    ...[job('unknown', 20), job('a', 60, -3), job('a', 1, ' '), { ...job('a', 60), completes_at: 'bad' }]
      .map(item => city({}, { activeJobs: [item] })),
  ];
  for (const game of invalid) assert.equal(supplyTiming(game, null, { parts: 1 }), null);
  assert.equal(supplyTiming(city(), { ...cargo(), ready: true }, {}), null);
  assert.equal(supplyTiming(city(), cargo(), { credits: Infinity }), null);
});

test('freeing storage issues older blocked cycles first even when their IDs sort last', () => {
  const shipment = cargo({ parts: 30, ore: 300, energy: 100 });
  const afterDelivery = older => supplyTiming(city({ parts: 40 }, {
    buildings: [foundry, second], escrow: { parts: 730 },
    activeJobs: [job('a', -100), job('b', older, 70)],
  }), shipment, { parts: 70 });
  const ordered = afterDelivery(-200);
  assert.equal(ordered.stage.stock.parts, 70);
  assert.equal(ordered.goal.seconds, 0);
  const tied = afterDelivery(-100);
  assert.equal(tied.stage.stock.parts, 35);
  assert.equal(tied.issue.kind, 'space');
});
