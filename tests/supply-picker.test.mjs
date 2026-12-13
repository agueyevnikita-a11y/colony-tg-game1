import assert from 'node:assert/strict';
import test from 'node:test';
import { act, createElement, useState } from 'react';
import { loadComponent } from './render-component.mjs';
import ui from '../scripts/demo/mini-ui.cjs';

const { SupplyProjectsPanel } = loadComponent('components/SupplyProjectsPanel.tsx');
const { SUPPLY_PROJECTS, remainingSupplyRequirements } = loadComponent('lib/game/supply-projects.ts');
const { useSupplyTarget } = loadComponent('lib/client/use-supply-target.ts');
const { BUILDINGS, HQ_UPGRADES } = loadComponent('lib/game/config.ts');
const { RESEARCH_TREE } = loadComponent('lib/game/research.ts');
const { window, document } = ui;
Object.assign(globalThis, { window, document, IS_REACT_ACT_ENVIRONMENT: true });
const { createRoot } = await import('react-dom/client');

const storage = RESEARCH_TREE.find(item => item.key === 'compact_storage');
const researchId = 'research:' + storage.key;
const game = {
  state: { hq_level: 3 }, catalog: [{ ...BUILDINGS.hq, type: 'hq' }, { ...BUILDINGS.warehouse, type: 'warehouse' }],
  buildings: [{ id: 'hq', type: 'hq', level: 3, x: 2, y: 2, status: 'active',
    nextUpgrade: { level: 4, cost: HQ_UPGRADES[4].cost } }],
  research: { catalog: RESEARCH_TREE, completed: ['basic_theory', 'extraction_ai', 'expedition_protocols'] },
};
const stock = { ore: 3000, energy: 450, parts: 530, credits: 1671, science: 200 };

function project(id, parts = 0, stageIndex = 0) {
  const definition = SUPPLY_PROJECTS.find(item => item.id === id);
  const completed = stageIndex === definition.stages.length;
  const delivered = { parts, ore: 0, energy: 0 };
  const remaining = completed ? { ...delivered }
    : remainingSupplyRequirements(definition.stages[stageIndex].requirements, delivered);
  return { ...definition, stageIndex, delivered, remaining, started: stageIndex > 0 || parts > 0,
    ready: false, completed, completedAt: completed ? '2026-12-01T12:00:00Z' : null };
}

function mount(t) {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  t.after(async () => { await act(() => root.unmount()); document.body.removeChild(host); });
  const sent = [], choices = [], plans = [], opened = [];
  function Panel({ freight = project('cargo_route'), resources = stock, busy = false, owner = 'pilot', pinned = null, stale = false }) {
    const [selected, select] = useState(freight.id);
    const comparison = useSupplyTarget(owner, game, pinned);
    const state = { available: true, unlocked: true, lockReason: null, requiredHq: 3,
      logistics: { status: 'active' }, projects: [freight, project('polar_lab', 0, 3), project('dawn_district')] };
    return createElement(SupplyProjectsPanel, {
      state, resources, ownerKey: owner, selectedProjectKey: selected, busy, ...comparison,
      onSelectProject(key) { choices.push(key); select(key); },
      onSelectTarget(key) { plans.push(key); comparison.onSelectTarget(key); },
      onOpenTarget: target => opened.push(target.key), onProduction: assert.fail, onBuildLogistics: assert.fail, onRefresh: assert.fail,
      async onAction(body) {
        sent.push(body);
        if (body.action === 'claim') return { result: { projectKey: body.projectKey, definitionVersion: body.definitionVersion,
          claimedStage: body.expectedStage, stageIndex: body.expectedStage + (stale ? 0 : 1) } };
        return { result: { projectKey: body.projectKey, definitionVersion: body.definitionVersion,
          stageIndex: body.expectedStage, resource: body.resource, accepted: body.amount } };
      },
    });
  }
  const render = props => act(() => root.render(createElement(Panel, props)));
  const find = query => host.querySelector(query);
  const quote = id => find('[data-project-quote="' + id + '"]');
  const line = (id, key) => quote(id).querySelector('[data-' + key + ']').textContent;
  const amount = () => find('.supplyAmountLabel').querySelector('input');
  const click = element => act(async () => { element.click(); });
  const open = () => click(find('.supplyPicker').querySelector('summary'));
  const choose = id => click(quote(id).closest('button'));
  const change = id => act(async () => {
    const input = find('[data-goal-select]');
    input.value = id;
    input.dispatchEvent({ type: 'change' });
  });
  return { render, find, quote, line, amount, click, open, choose, change, sent, choices, plans, opened };
}

test('changing the comparison goal updates both quotes without selecting a different project or spending', async t => {
  const { render, open, change, line, choices, plans, sent } = mount(t);
  await render();
  await open();
  assert.match(line('cargo_route', 'stage-reward'), /Кредиты: 700/);
  assert.match(line('dawn_district', 'stage-reward'), /Кредиты: 500.*Наука: 20/);
  assert.match(line('cargo_route', 'goal-gap'), /Кредиты: 129/);
  assert.match(line('dawn_district', 'goal-gap'), /Кредиты: 329/);
  await change(researchId);
  assert.deepEqual(plans, [researchId]);
  assert.match(line('cargo_route', 'goal-gap'), /Наука: 20/);
  assert.match(line('dawn_district', 'goal-gap'), /Ресурсов хватит/);
  assert.deepEqual(choices, []);
  assert.deepEqual(sent, []);
});

test('visiting a compared goal passes the exact technology, building or upgrade without submitting a shipment', async t => {
  const { render, open, find, click, change, opened, sent, choices } = mount(t);
  await render();
  await open();
  const visit = () => click(find('.projectTarget').querySelector('button'));
  await visit();
  await change(researchId);
  assert.deepEqual(opened, ['hq']);
  await visit();
  await change('build:warehouse');
  await visit();
  assert.deepEqual(opened, ['hq', storage.key, 'warehouse']);
  assert.deepEqual([sent, choices], [[], []]);
});

test('the pinned research is the default, while a temporary upgrade comparison belongs to one player and plan', async t => {
  const { render, open, change, line, choices, plans, sent } = mount(t);
  await render({ pinned: storage.key });
  await open();
  assert.match(line('cargo_route', 'goal-gap'), /Наука: 20/);
  await change('upgrade:hq:4');
  assert.match(line('cargo_route', 'goal-gap'), /Кредиты: 129/);
  await render({ pinned: storage.key, resources: { ...stock, credits: stock.credits + 1 } });
  assert.match(line('cargo_route', 'goal-gap'), /Кредиты: 128/);
  await render({ owner: 'other', pinned: storage.key });
  assert.match(line('cargo_route', 'goal-gap'), /Наука: 20/);
  await render({ pinned: 'deep_drilling', resources: { ...stock, science: 350 } });
  assert.match(line('cargo_route', 'goal-gap'), /Наука: 10/);
  assert.deepEqual(plans, ['upgrade:hq:4']);
  assert.deepEqual([choices, sent], [[], []]);
});

test('a safe amount only fills the form and a confirmed partial shipment survives switching projects', async t => {
  const { render, find, line, amount, click, open, choose, sent, choices } = mount(t);
  await render();
  assert.equal(amount().value, '70');
  assert.ok(find('[data-target-warning]'));
  await click(find('[data-fill-spare]'));
  assert.equal(amount().value, '30');
  assert.equal(find('[data-target-warning]'), null);
  assert.equal(sent.length, 0);
  await click(find('button[type="submit"]'));
  assert.equal(sent.length, 1);
  const { requestId, ...body } = sent[0];
  assert.ok(requestId);
  assert.deepEqual(body, { projectKey: 'cargo_route', action: 'deliver', expectedStage: 0,
    definitionVersion: project('cargo_route').version, resource: 'parts', amount: 30 });
  await render({ freight: project('cargo_route', 30), resources: { ...stock, parts: 500 } });
  assert.match(find('.supplyFeedback').textContent, /Доставлено 30 деталей/);
  await open();
  await choose('dawn_district');
  assert.equal(amount().value, '105');
  await open();
  assert.match(line('cargo_route', 'stage-left'), /Детали: 40/);
  await choose('cargo_route');
  assert.equal(amount().value, '40');
  assert.ok(find('[data-target-warning]'));
  assert.equal(find('[data-fill-spare]'), null);
  assert.deepEqual(choices, ['dawn_district', 'cargo_route']);
  assert.equal(sent.length, 1);
});

test('only an acknowledged stage payment exposes the shortcut back to the compared goal', async t => {
  const { render, open, find, click, change, opened, sent } = mount(t);
  const freight = project('cargo_route');
  const ready = { ...freight, started: true, ready: true, delivered: freight.stages[0].requirements,
    remaining: { ore: 0, parts: 0, energy: 0 } };
  await render({ freight: ready, stale: true });
  await open();
  await change(researchId);
  await open();
  assert.equal(find('.supplyFeedback'), null);
  assert.deepEqual(sent, []);
  await click(find('.supplyClaim').querySelector('button'));
  assert.equal(find('.supplyFeedback').getAttribute('role'), 'alert');
  assert.ok(!find('.supplyFeedback').textContent.includes(storage.name));
  await render({ freight: ready });
  await click(find('.supplyClaim').querySelector('button'));
  assert.equal(sent[1].requestId, sent[0].requestId);
  await render({ freight: project('cargo_route', 0, 1), resources: { ...stock, credits: stock.credits + 700 } });
  assert.equal(find('.supplyClaim'), null);
  assert.deepEqual(opened, []);
  const goal = find('.supplyFeedback').querySelectorAll('button').find(item => item.textContent.includes(storage.name));
  await click(goal);
  assert.deepEqual(opened, [storage.key]);
  assert.equal(sent.length, 2);
  assert.equal(sent[0].action, 'claim');
  assert.equal(sent[0].expectedStage, 0);
});

test('a busy colony cannot edit the comparison or send supplies and a finished project has no future payment', async t => {
  const { render, open, find, quote, choose, click, choices, plans, sent } = mount(t);
  await render({ busy: true });
  await open();
  assert.ok(find('[data-goal-select]').disabled);
  assert.ok(quote('dawn_district').closest('button').disabled);
  assert.ok(find('[data-fill-spare]').disabled);
  assert.ok(find('button[type="submit"]').disabled);
  await choose('dawn_district');
  await click(find('[data-fill-spare]'));
  await click(find('button[type="submit"]'));
  assert.deepEqual([choices, plans, sent], [[], [], []]);
  const completed = find('.supplyPicker').querySelectorAll('.supplyProjectChoice')
    .find(button => button.textContent.includes('Полярная лаборатория'));
  assert.match(completed.textContent, /Все этапы завершены/);
  assert.equal(completed.querySelector('[data-goal-gap]'), null);
  assert.equal(completed.querySelector('[data-stage-reward]'), null);
});
