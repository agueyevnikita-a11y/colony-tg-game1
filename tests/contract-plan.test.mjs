import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { loadComponent } from './render-component.mjs';

const { contractPlan, compareContracts, tradeFits, preparationSeconds } = loadComponent('lib/game/contract-plan.ts');
const { supplyTiming } = loadComponent('lib/game/supply-timing.ts');
const { ContractsPanel } = loadComponent('components/ContractsPanel.tsx');
const now = Date.parse('2026-01-02T00:00:00Z');
const stamp = seconds => new Date(now + seconds * 1000).toISOString();
const building = (type, x) => ({ type, id: type, level: 1, status: 'active', x, y: 0 });
const game = {
  state: { ore: 650, parts: 30, energy: 900, science: 40, credits: 400, last_tick_at: stamp(0) },
  caps: { ore: 2000, energy: 1200, parts: 800 }, activeJobs: [],
  buildings: [building('mine', 1), building('foundry', 2), building('trade_hub', 3)],
};
const goal = { credits: 500, ore: 1300, parts: 70 };
const ore = { id: 'ore', resource: 'ore', amount: 470, credits: 1438, deadline: now + 1000000 };
const parts = { ...ore, id: 'parts', resource: 'parts', amount: 85, credits: 1913 };
const quote = (city = game, cost = goal, offers = [ore, parts]) => contractPlan(city, cost, offers);

test('rank by time to afford, including preparation, not by payout or size alone', () => {
  const before = structuredClone(game);
  const plan = quote(game, goal, [{ ...ore, credits: 3000 }, parts]);
  const { best, instant, saving } = compareContracts(plan, now);
  assert.equal(plan.gap, 100);
  assert.equal(plan.direct.issue.resource, 'credits');
  assert.equal(best.id, parts.id);
  assert.equal(instant.id, ore.id);
  assert.equal(best.plan.trade.seconds, 600);
  assert.equal(best.plan.firstOrder.cycles, 2);
  assert.equal(best.plan.trade.stock.parts, 15);
  assert.equal(instant.plan.firstOrder, null);
  assert.ok(best.delay > 0 && saving > 0);
  assert.equal(instant.delay - best.delay, saving);
  assert.equal(best.plan.goal.seconds, plan.baseline + best.delay);
  assert.ok(best.plan.goal.seconds > (parts.deadline - now) / 1000);
  assert.deepEqual(game, before);
});

test('fresh batches must finish strictly before expiry, including time spent deciding', () => {
  const plan = quote();
  assert.equal(compareContracts(plan, now + 399999).best.id, parts.id);
  assert.equal(compareContracts(plan, now + 400000).best.id, ore.id);
  assert.equal(compareContracts(plan, ore.deadline).best, undefined);
  assert.equal(tradeFits(plan.rows[1], now + 400000), false);
});

test('an already paid cycle runs while the offer is open and is used only once', () => {
  const city = { ...game, activeJobs: [{ building_id: 'foundry', parts_reward: 70, completes_at: stamp(300) }] };
  const [row] = quote(city, goal, [{ ...parts, deadline: now + 305000 }]).rows;
  assert.equal(row.plan.firstOrder, null);
  assert.equal(row.plan.trade.stock.parts, 15);
  assert.equal(row.plan.trade.cycles, 0);
  assert.equal(preparationSeconds(row, now + 6000), 294);
  assert.ok(tradeFits(row, now + 6000));
  assert.ok(!tradeFits(row, now + 305000));
  assert.equal(row.plan.goal.cycles, 2);
});

test('short payouts never borrow another reward or suggest a redundant sale', () => {
  const short = quote(game, { credits: 500, science: 20 }, [{ ...ore, credits: 99 }, { ...parts, credits: 99 }]);
  assert.deepEqual(short.rows.map(r => r.remaining), [1, 1]);
  assert.ok(short.rows.every(row => row.delay === null));
  assert.equal(compareContracts(short, now).best, undefined);
  assert.equal(compareContracts(quote(game, { ...goal, credits: 400 }), now).best, undefined);
  const storage = quote({ ...game, escrow: { parts: 720 } });
  assert.equal(storage.rows[1].plan.issue.phase, 'trade');
  assert.equal(storage.rows[1].remaining, null);
  assert.ok(!tradeFits(storage.rows[1], now));
});

test('invalid offers, overflow and combined project plus sale have no forecast', () => {
  assert.equal(quote(game, goal, [{ ...ore, id: '' }, { ...ore, deadline: NaN },
    { ...ore, amount: 0 }, { ...ore, credits: 0 }, { ...ore, resource: 'energy' },
    { ...ore, credits: Number.MAX_SAFE_INTEGER }, { ...ore, amount: 12.5 }]).rows.length, 0);
  assert.equal(supplyTiming(game, {}, goal, ore), null);
  assert.equal(quote({ ...game, caps: null }), null);
});

test('unavailable hub, invalid quotes and missed deadlines cannot advertise a batch or accept a sale', () => {
  const target = { id: 'hq', name: 'База', key: 'hq', kind: 'upgrade', cost: goal };
  const render = (patch = {}, overrides = {}) => renderToStaticMarkup(createElement(ContractsPanel, {
    game, contracts: [{ ...parts, credit_reward: 1913, expires_at: new Date(Date.now() + 300000).toISOString(), ...patch }],
    resources: game.state, buildings: game.buildings, info: { enabled: true }, targets: [target], targetId: target.id,
    onPrepare() {}, ...overrides,
  }));
  assert.match(render(), /До конца заказа не успеть/);
  assert.match(render({ expires_at: '2999-01-01T00:00:00Z' }), /data-contract-order/);
  for (const page of [render(), render({ amount: 1, credit_reward: 0 }), render({ amount: 1, expires_at: '?' }),
    render({ amount: 1 }, { buildings: game.buildings.map(b => b.type === 'trade_hub' ? { ...b, status: 'upgrading' } : b) })]) {
    assert.doesNotMatch(page, /data-contract-pick|data-contract-order|data-contract-action/);
  }
});
