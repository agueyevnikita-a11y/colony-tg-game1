import assert from 'node:assert/strict';
import test from 'node:test';
import { act, createElement, useState } from 'react';
import { loadComponent } from './render-component.mjs';
import ui from '../scripts/demo/mini-ui.cjs';

const { useCargoTransfer } = loadComponent('lib/client/use-cargo-transfer.ts');
const { ExpeditionsPanel } = loadComponent('components/ExpeditionsPanel.tsx');
const { SupplyProjectsPanel } = loadComponent('components/SupplyProjectsPanel.tsx');
const { SUPPLY_PROJECTS } = loadComponent('lib/game/supply-projects.ts');
const { window, document } = ui;
Object.assign(globalThis, { window, document, IS_REACT_ACT_ENVIRONMENT: true });
const { createRoot } = await import('react-dom/client');

const polar = SUPPLY_PROJECTS.find(item => item.id === 'polar_lab');
const freight = SUPPLY_PROJECTS.find(item => item.id === 'cargo_route');
const resources = { ore: 980.5, parts: 190, energy: 150 };
function state(stageIndex = 0, shipped = 0) {
  const requirements = polar.stages[stageIndex].requirements;
  return { available: true, unlocked: true, lockReason: null, logistics: { status: 'active' }, projects: [{
    ...polar, stageIndex, completed: false, ready: false, started: stageIndex > 0 || shipped > 0,
    delivered: { ore: shipped, parts: 0, energy: 0 }, remaining: { ...requirements, ore: requirements.ore - shipped },
  }] };
}

// The contracts tab hides the shipment form without unmounting it, as in the main game.
function Trip({ owner = 'pilot', contracts = false, crew = true, shipped = 0, preferred = polar.id, onAction }) {
  const [flight, setFlight] = useState(true);
  const runs = crew ? [{ id: 'crew', status: 'ready', baseReward: { ore: 80 } }] : [];
  const cargo = useCargoTransfer(owner, runs, !flight && !contracts, flight);
  const stock = { ...resources, ore: resources.ore - shipped };
  const supplies = state(0, shipped);
  if (preferred === freight.id) supplies.projects.unshift({
    ...freight, stageIndex: 0, started: true, completed: false, ready: false,
    delivered: { ore: 300, parts: 0, energy: 0 }, remaining: { ...freight.stages[0].requirements, ore: 0 },
  });
  if (flight) return createElement(ExpeditionsPanel, {
    expeditions: { enabled: true, runs }, supplyProjects: supplies, selectedSupplyKey: preferred,
    resources: stock, capacities: { ore: 1000, parts: 200 }, busy: false, featureEnabled: true, hqLevel: 3,
    onResolve: assert.fail, requestedRun: cargo.requestedRun,
    onCargoSupply: plan => { cargo.prepare(plan); setFlight(false); },
  });
  return createElement('div', { hidden: contracts }, createElement(SupplyProjectsPanel, {
    key: owner, ownerKey: owner, state: supplies, selectedProjectKey: cargo.cargoDraft?.projectKey ?? preferred, resources: stock,
    busy: false, onAction, cargoDraft: cargo.cargoDraft, onReturnToCargo: () => { cargo.resume(); setFlight(true); },
  }));
}

function mount(t) {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  t.after(async () => { await act(() => root.unmount()); document.body.removeChild(host); });
  const render = (component, props) => act(() => root.render(createElement(component, props)));
  const sent = [];
  const cargoDraft = { projectKey: polar.id, stageIndex: 0, amount: 61, resource: 'ore', runId: 'crew', requestId: 1 };
  const onAction = async body => {
    sent.push(body);
    return { result: { projectKey: body.projectKey, definitionVersion: body.definitionVersion,
      stageIndex: body.expectedStage, resource: body.resource, accepted: body.amount } };
  };
  const trip = overrides => render(Trip, { onAction, ...overrides });
  const supply = overrides => render(SupplyProjectsPanel, {
    state: state(), ownerKey: 'pilot', selectedProjectKey: polar.id, resources, busy: false,
    cargoDraft: { ...cargoDraft }, onReturnToCargo: assert.fail, onAction, ...overrides,
  });
  const amount = () => host.querySelector('.supplyAmountLabel').querySelector('input');
  const click = selector => act(async () => { host.querySelector(selector).click(); });
  return { host, trip, supply, sent, amount, click, cargoDraft };
}

test('one confirmed shipment makes room for the returning crew without collecting cargo or shipping twice', async t => {
  const { host, trip, sent, amount, click } = mount(t);
  await trip();
  assert.equal(host.querySelector('[data-expedition-action="claim:crew"]').disabled, true);
  await click('[data-cargo-supply="ore"]');
  assert.equal(host.querySelectorAll('input[type="radio"]').find(input => input.checked).value, 'ore');
  assert.equal(amount().value, '61');
  assert.deepEqual(sent, []);
  await click('button[type="submit"]');
  assert.equal(sent.length, 1);
  const { requestId, ...body } = sent[0];
  assert.ok(requestId);
  assert.deepEqual(body, { action: 'deliver', projectKey: polar.id, definitionVersion: polar.version,
    expectedStage: 0, resource: 'ore', amount: 61 });
  await trip({ shipped: 61 });
  assert.match(host.textContent, /Доставлено 61 руды/);
  assert.equal(host.querySelector('button[type="submit"]'), null);
  await click('[data-cargo-return]');
  assert.equal(document.activeElement.getAttribute('data-expedition-run'), 'crew');
  assert.equal(host.querySelector('[data-expedition-action="claim:crew"]').disabled, false);
  assert.equal(host.querySelector('[data-cargo-supply]'), null);
  assert.equal(sent.length, 1);
});

test('a refresh preserves a manual edit until a different cargo request arrives', async t => {
  const { supply, amount, sent, cargoDraft } = mount(t);
  await supply();
  assert.equal(amount().value, '61');
  await act(async () => { amount().input('23'); });
  await supply({ resources: { ...resources, ore: 982 } });
  assert.equal(amount().value, '23');
  await supply({ cargoDraft: { ...cargoDraft, requestId: 2, amount: 62 } });
  assert.equal(amount().value, '62');
  assert.deepEqual(sent, []);
});

test('a stage change invalidates the open draft before a keyboard submission can spend resources', async t => {
  const { host, supply, amount, sent } = mount(t);
  await supply();
  assert.equal(amount().value, '61');
  await supply({ state: state(1) });
  const submit = host.querySelector('button[type="submit"]');
  assert.ok(!submit || submit.disabled);
  const form = host.querySelector('form');
  if (form) await act(async () => { form.dispatchEvent({ type: 'submit' }); });
  assert.deepEqual(sent, []);
});

for (const [reason, change] of [['switching accounts', { owner: 'other' }], ['opening contracts', { contracts: true }], ['settling elsewhere', { crew: false }]]) {
  test(reason + ' clears the cargo draft even after returning to the same project', async t => {
    const { host, trip, sent, amount, click } = mount(t);
    await trip();
    await click('[data-cargo-supply="ore"]');
    assert.equal(amount().value, '61');
    await trip(change);
    await trip();
    assert.equal(host.querySelector('[data-cargo-return]'), null);
    assert.notEqual(amount().value, '61');
    assert.deepEqual(sent, []);
  });
}

test('a temporary polar shipment leaves the selected freight project intact', async t => {
  const { host, trip, sent, click } = mount(t);
  const selected = () => host.querySelector('.supplyProjectChoice[aria-pressed="true"]').textContent;
  await trip({ preferred: freight.id });
  await click('[data-cargo-supply="ore"]');
  assert.ok(selected().includes(polar.name));
  await trip({ preferred: freight.id, contracts: true });
  await trip({ preferred: freight.id });
  assert.ok(selected().includes(freight.name));
  assert.deepEqual(sent, []);
});
