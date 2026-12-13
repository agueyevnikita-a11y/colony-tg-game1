import assert from 'node:assert/strict';
import test from 'node:test';
import { act, createElement } from 'react';
import { loadComponent } from './render-component.mjs';
import ui from '../scripts/demo/mini-ui.cjs';

const { cargoSupplySuggestion } = loadComponent('lib/game/cargo-supply.ts');
const { quoteExpeditionSettlement } = loadComponent('lib/game/expedition-quote.ts');
const { SUPPLY_PROJECTS } = loadComponent('lib/game/supply-projects.ts');
const { ExpeditionsPanel } = loadComponent('components/ExpeditionsPanel.tsx');

const resources = { ore: '980.5', parts: 190, energy: 100 };
const capacities = { ore: 1000, parts: 200 };
function project(key, overrides = {}) {
  const definition = SUPPLY_PROJECTS.find(item => item.id === key);
  return { ...definition, stageIndex: 1, started: true, completed: false, ready: false,
    remaining: { ...definition.stages[1].requirements }, ...overrides };
}
function supplies(projects = [project('cargo_route'), project('polar_lab')]) {
  return { available: true, unlocked: true, lockReason: null, logistics: { status: 'active' }, projects };
}
function suggest({ reward = { ore: 80 }, cost = {}, stock = resources, state = supplies(), key = 'cargo_route' } = {}) {
  const quote = quoteExpeditionSettlement(reward, {}, cost, stock, capacities);
  return cargoSupplySuggestion({ runId: 'return', quote, cost, resources: stock, supplyProjects: state, selectedSupplyKey: key });
}

test('cargo drafts round the required space up, reserve the choice price and ignore incoming inventory', () => {
  const cost = { ore: 25, energy: 60 };
  const draft = suggest({ cost });
  assert.deepEqual(draft.plan, { runId: 'return', projectKey: 'cargo_route', stageIndex: 1, resource: 'ore', amount: 36 });
  const after = { ...resources, ore: Number(resources.ore) - draft.plan.amount };
  assert.equal(quoteExpeditionSettlement({ ore: 80 }, {}, cost, after, capacities).canClaim, true);
  assert.equal(suggest({ cost: { ore: 70 } }), null, 'the decision itself already makes room');
  assert.equal(suggest({ cost: { energy: 101 } }), null, 'cannot afford the choice');
  assert.equal(suggest({ reward: { parts: 201 }, cost: { parts: 190 } }), null, 'do not ship inventory reserved for a choice');
  assert.equal(suggest({ reward: { ore: 1001 } }), null, 'even an empty warehouse would be too small');
  assert.equal(suggest({ reward: { science: 10 } }), null);
});

test('one resource per draft, accounting for separate storage and the current stage only', () => {
  const projects = [project('cargo_route', { remaining: { ore: 20, parts: 22, energy: 100 } }), project('polar_lab')];
  const state = supplies(projects);
  const before = structuredClone(state);
  const both = suggest({ state, reward: { ore: 80, parts: 25 } });
  assert.deepEqual(both.plan, { runId: 'return', projectKey: 'cargo_route', stageIndex: 1, resource: 'parts', amount: 15 });
  assert.equal(both.remainingSpaceNeeded.ore, 60.5);
  assert.deepEqual(suggest({ state }).plan, { ...both.plan, projectKey: 'polar_lab', resource: 'ore', amount: 61 });
  const partial = suggest({ state: supplies([projects[0]]) });
  assert.equal(partial.plan.amount, 20);
  assert.equal(partial.remainingSpaceNeeded.ore, 40.5);
  assert.deepEqual(state, before);
});

test('locked logistics, stale stages and unrelated projects never offer a draft', () => {
  for (const patch of [{ available: false }, { unlocked: false }, { lockReason: 'hq' }, { logistics: null },
    { logistics: { status: 'upgrading' } }, { projects: [] }]) {
    assert.equal(suggest({ state: { ...supplies(), ...patch } }), null);
  }
  for (const patch of [{ completed: true }, { ready: true }, { stageIndex: 3 }, { stageIndex: -1 },
    { remaining: { ore: 0, parts: 140 } }, { remaining: { ore: NaN } }]) {
    assert.equal(suggest({ state: supplies([project('cargo_route', patch), project('dawn_district')]) }), null);
  }
  assert.equal(suggest({ state: supplies([project('cargo_route', { ready: true }), project('polar_lab')]) }).plan.projectKey, 'polar_lab');
});

test('returned crews open a draft only on request, recheck each decision and focus the correct return', async t => {
  const { window, document } = ui;
  Object.assign(globalThis, { window, document, IS_REACT_ACT_ENVIRONMENT: true });
  const { createRoot } = await import('react-dom/client');
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  t.after(() => act(() => root.unmount()));
  const opened = [];
  const runs = [
    { id: 'first', status: 'ready', baseReward: { ore: 80 } },
    { id: 'second', status: 'event', baseReward: { parts: 25 }, event: { title: 'Выбор', choices: [
      { id: 'paid', title: 'Помочь', cost: { parts: 20 } },
      { id: 'extra', title: 'Взять груз', reward: { parts: 7 }, cost: { parts: 5 } },
    ] } },
  ];
  const render = (overrides = {}) => act(() => root.render(createElement(ExpeditionsPanel, {
    expeditions: { enabled: true, slots: 2, runs }, resources, capacities, busy: false,
    featureEnabled: true, hqLevel: 3, supplyProjects: supplies(), selectedSupplyKey: 'cargo_route',
    onCargoSupply: plan => opened.push(plan), onResolve: assert.fail, onRefresh: assert.fail, ...overrides,
  })));
  await render({ busy: true });
  await act(() => host.querySelector('[data-cargo-supply="ore"]').click());
  await render();
  assert.deepEqual(opened, []);
  assert.equal(host.querySelectorAll('[data-cargo-supply]').length, 2);
  assert.equal(host.querySelector('[data-expedition-choice="paid"]').querySelector('[data-cargo-supply]'), null);
  await act(() => host.querySelector('[data-cargo-supply="parts"]').click());
  assert.deepEqual(opened, [{ runId: 'second', projectKey: 'cargo_route', stageIndex: 1, resource: 'parts', amount: 17 }]);
  await render({ resources: { ...resources, parts: 173 }, requestedRun: { runId: 'second', requestId: 1 } });
  assert.equal(document.activeElement.getAttribute('data-expedition-run'), 'second');
  assert.equal(host.querySelector('[data-cargo-supply="parts"]'), null);
  assert.equal(host.querySelector('[data-expedition-action="second:extra"]').hasAttribute('disabled'), false);
  await render({ onCargoSupply: undefined });
  assert.equal(host.querySelector('[data-cargo-supply]'), null);
  assert.equal(opened.length, 1);
});
