import assert from 'node:assert/strict';
import test from 'node:test';
import { act, createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { loadComponent } from './render-component.mjs';
import ui from '../scripts/demo/mini-ui.cjs';

const { shipmentPlan } = loadComponent('lib/game/shipment-plan.ts');
const { ShipmentPlan } = loadComponent('components/ShipmentPlan.tsx');
const foundry = { id: 'a', type: 'foundry', status: 'active', level: 1, x: 2, y: 2 };
const mine = { ...foundry, id: 'm', type: 'mine', x: 1 };
const solar = { ...foundry, id: 's', type: 'solar_array', y: 3 };
const job = { building_id: 'a', parts_reward: '35', completes_at: '2026-01-01T10:00:00Z' };
const stage = { ready: false, completed: false, remaining: { ore: 300, parts: 70, energy: 100 } };
const city = {
  buildings: [foundry, mine], state: { ore: '300', parts: 0, energy: 100 },
  activeJobs: [], caps: { parts: 800 }, supplyProjects: { available: true, unlocked: true },
};
const order = { buildingId: 'a', link: 'ore', cycles: 2, ore: 170, energy: 80, parts: 70, seconds: 600 };
const plan = (overrides = {}, project = {}) => shipmentPlan({ ...city, ...overrides }, { ...stage, ...project });

test('the ordinary batch leaves only the stock above its price for a partial shipment', () => {
  const snapshot = structuredClone(city);
  assert.deepEqual(plan(), { kind: 'batch', order, safe: { ore: 130, energy: 20 },
    short: { ore: 0, energy: 0 }, affected: ['ore', 'energy'], remainingAfterBatch: 0 });
  assert.deepEqual(city, snapshot);
  const partlyDelivered = plan({}, { remaining: { ore: 100, energy: 60, parts: 70 } });
  assert.deepEqual(partlyDelivered.safe, { ore: 100, energy: 20 });
  assert.deepEqual(partlyDelivered.affected, ['energy']);
  assert.equal(plan({ state: { ore: 470, energy: 180, parts: 0 } }), null);
  assert.equal(plan({}, { remaining: { ore: 130, energy: 20, parts: 70 } }), null);
});

test('queued rewards across workshops count once, including ready orders and production bonuses', () => {
  const other = { ...foundry, id: 'b', status: 'upgrading' };
  const shared = { buildings: [foundry, other, mine], activeJobs: [{ ...job, building_id: 'b' }] };
  const next = plan(shared);
  assert.deepEqual(next.order, { ...order, cycles: 1, ore: 85, energy: 40, parts: 35, seconds: 300 });
  assert.deepEqual(next.safe, { ore: 215, energy: 60 });
  assert.equal(plan({ ...shared, state: { ...city.state, parts: '35' } }), null);
  const boosted = plan({ buildings: [{ ...foundry, level: 2 }], state: { ...city.state, parts: 29 },
    production: { partsMultiplier: 1.1 } });
  assert.deepEqual(boosted.order, { buildingId: 'a', link: 'none', cycles: 1, ore: 100, energy: 40, parts: 41, seconds: 268 });
});

test('choose a real affordable adjacent link without stacking mine and power discounts', () => {
  const state = { ...city.state, energy: 70 };
  const linked = plan({ state, buildings: [foundry, mine, solar] });
  assert.deepEqual(linked.order, { ...order, link: 'energy', ore: 200, energy: 64 });
  assert.deepEqual(linked.safe, { ore: 100, energy: 6 });
  const unlinked = plan({ state, buildings: [foundry, { ...mine, status: 'building' }, { ...solar, x: 1 }] });
  assert.deepEqual(unlinked.order, { ...order, link: 'none', ore: 200 });
  assert.deepEqual(unlinked.short, { ore: 0, energy: 10 });
  assert.equal(unlinked.safe.energy, 0);
});

test('only a whole batch that fits the remaining slots and market-adjusted capacity is suggested', () => {
  const project = { remaining: { ...stage.remaining, parts: 315 } };
  const partial = plan({ activeJobs: Array(5).fill(job) }, project);
  assert.equal(partial.order.cycles, 1);
  assert.equal(partial.remainingAfterBatch, 105);
  assert.equal(plan({ activeJobs: Array(6).fill(job) }, project), null);
  const limited = plan({ caps: { parts: 120 }, escrow: { parts: '50', ore: 80, energy: 25 }, activeJobs: [job] }, project);
  assert.deepEqual(limited.safe, { ore: 215, energy: 60 });
  assert.equal(limited.remainingAfterBatch, 245);
  const release = plan({ caps: { parts: 110 }, escrow: { parts: 40 }, state: { ...city.state, parts: 20 },
    activeJobs: [job] }, project);
  assert.deepEqual(release, { kind: 'storage', release: 20 });
  assert.equal(plan({ caps: { parts: 34 }, state: { ...city.state, parts: 30 } }), null);
});

test('silence for locked stages, incomplete snapshots, no active workshop or no decision to make', () => {
  for (const change of [{ buildings: [mine] }, { buildings: [{ ...foundry, status: 'upgrading' }] },
    { activeJobs: undefined }, { activeJobs: [{ ...job, completes_at: 'bad' }] }, { activeJobs: [{ ...job, parts_reward: 0 }] },
    { production: { partsMultiplier: -1 } }, { caps: {} }, { escrow: { parts: -1 } }, { state: { ...city.state, ore: '' } },
    { supplyProjects: { available: true, unlocked: false } }, { supplyProjects: undefined }]) {
    assert.equal(plan(change), null);
  }
  assert.equal(plan({}, { ready: true }), null);
  assert.equal(plan({}, { completed: true }), null);
  assert.equal(plan({}, { remaining: { ore: 0, energy: 0, parts: 70 } }), null);
  assert.equal(renderToStaticMarkup(createElement(ShipmentPlan, { game: city, project: { ...stage, ready: true } })), '');
  assert.equal(renderToStaticMarkup(createElement(ShipmentPlan, { project: stage }, 'К очереди')), 'К очереди');
});

test('one click only fills the input or opens a quote, and busy controls are inert', async t => {
  const { window, document } = ui;
  Object.assign(globalThis, { window, document, IS_REACT_ACT_ENVIRONMENT: true });
  const { createRoot } = await import('react-dom/client');
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  t.after(() => act(() => root.unmount()));
  const actions = [];
  const update = (busy, game = city) => act(() => root.render(createElement(ShipmentPlan, {
    game, busy, project: stage, onFill: (...args) => actions.push(args), onProduction: quote => actions.push(quote),
  })));
  const click = selector => act(() => host.querySelector(selector).click());
  await update(true);
  await click('[data-shipment-fill="ore"]');
  await click('[data-shipment-production]');
  await update(false);
  assert.deepEqual(actions, []);
  await click('[data-shipment-fill="ore"]');
  await click('[data-shipment-fill="energy"]');
  await click('[data-shipment-production]');
  assert.deepEqual(actions, [['ore', 130], ['energy', 20], order]);
  await update(false, { ...city, state: { ore: 60, energy: 20, parts: 0 } });
  assert.equal(host.querySelector('[data-shipment-fill]'), null);
  assert.match(host.textContent, /Для запуска не хватает/);
  await update(false, { ...city, caps: { parts: 70 }, state: { ...city.state, parts: 50 } });
  await click('[data-shipment-fill="parts"]');
  assert.deepEqual(actions.at(-1), ['parts', 15]);
  assert.equal(host.querySelector('[data-shipment-production]'), null);
});
