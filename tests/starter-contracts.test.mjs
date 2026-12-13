import assert from 'node:assert/strict';
import test from 'node:test';
import { act, createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ui from '../scripts/demo/mini-ui.cjs';
import { loadComponent } from './render-component.mjs';

const { ContractsPanel } = loadComponent('components/ContractsPanel.tsx');
const { BUILDINGS, HQ_UPGRADES } = loadComponent('lib/game/config.ts');
const ore = { id: 'ore', resource: 'ore', amount: 300, credit_reward: 650, expires_at: '2999-01-01T00:00:00Z' };
const parts = { ...ore, id: 'parts', resource: 'parts', amount: 50 };
const hub = { type: 'trade_hub', status: 'active' };
const first = { key: 'first_contract', conditionMet: false, reward: { ore: 350, parts: 20, credits: 250 } };
const second = { key: 'hq2', conditionMet: false, reward: { ore: 350, cosmeticId: 'title_cadet' } };
function panel(current, overrides = {}) {
  return renderToStaticMarkup(createElement(ContractsPanel, {
    contracts: [ore], buildings: [hub, { type: 'hq', level: 1, status: 'active' }],
    tutorial: { current, completed: !current }, onMap() {},
    resources: { ore: 500, parts: 100 }, busy: false, ...overrides,
  }));
}
function rows(page) {
  return Object.fromEntries([...page.matchAll(/data-contract-id="([^"]+)"[^>]*>(.*?)<\/article>/gs)].map(([, id, row]) => [id, row]));
}

test('a protocol sale compares the full credit budget and protects stock for the expedition center', () => {
  const page = panel(null, {
    resources: { ore: 1050, parts: 265, credits: 244 },
    contracts: [{ ...ore, amount: 390, credit_reward: 1147 }, { ...parts, amount: 85, credit_reward: 1913 }],
    storyGoal: { name: 'Экспедиционные протоколы', cost: { credits: 800 }, kind: 'research' },
    flightExpenses: { steps: [
      { label: 'Экспедиционные протоколы', cost: { credits: 800 } },
      { label: 'Центр экспедиций', cost: BUILDINGS.expedition_center.baseBuildCost },
    ], credits: 2000 },
  });
  const result = rows(page);
  assert.match(result.ore, /останется накопить 609 кр.*Центр экспедиций.*140/);
  assert.match(result.parts, /хватит на все этапы/);
  assert.doesNotMatch(result.parts, /не хватит/);
});

test('first task singles out the smallest ready ore shipment without reordering or comparing parts', () => {
  const page = panel(first, { contracts: [
    parts, { ...ore, id: 'larger', amount: 350 }, ore,
    { ...ore, id: 'expired', amount: 10, expires_at: '2000-01-01T00:00:00Z' },
    { ...ore, id: 'bad', amount: 20, credit_reward: null },
  ] });
  assert.match(page, /достаточно одного контракта.*забери награду на карте/);
  assert.deepEqual(Object.keys(rows(page)).slice(0, 3), ['parts', 'larger', 'ore']);
  assert.match(rows(page).ore, /Самая маленькая партия руды/);
  assert.equal(page.match(/contractLeastOre/g).length, 1);
  assert.doesNotMatch(page, /contractForecast|К награде на карте/);
  assert.doesNotMatch(panel(first, { resources: { ore: 0, parts: 50 }, contracts: [ore, parts] }), /contractLeastOre/);
});

test('a claimable reward has its own map action, never changes sale eligibility or stock', () => {
  const step = { ...first, conditionMet: true };
  const page = panel(step, { contracts: [ore, { ...ore, id: 'short', amount: 501 }] });
  assert.match(page, /Награда за задание ещё не зачислена.*>\+350<.*К награде на карте/);
  assert.match(rows(page).ore, /Останется на складе.*>200</);
  assert.doesNotMatch(rows(page).short, /data-contract-action|contractForecast/);
  assert.doesNotMatch(page, /contractLeastOre|contractForecast/);
  assert.match(panel(step, { contracts: [] }), /К награде на карте/);
  assert.doesNotMatch(panel(step, { onMap: undefined }), /К награде на карте/);
});

test('an additional sale warns only for an uncovered material deficit, without blocking the action', () => {
  const needed = HQ_UPGRADES[2].cost.ore;
  const stock = needed + ore.amount - first.reward.ore;
  const step = { ...first, conditionMet: true };
  assert.doesNotMatch(panel(step, { resources: { ore: stock } }), /contractForecast/);
  const warning = rows(panel(step, { resources: { ore: stock - 0.1 } })).ore;
  assert.match(warning, /для базы уровня 2 не хватит.*>1<.*даже с наградой/);
  assert.match(warning, /data-contract-action="ore"[^>]*>Выполнить контракт/);
  const claimed = panel(second, { resources: { ore: stock } });
  assert.match(claimed, /для базы уровня 2 не хватит.*>350</);
  assert.doesNotMatch(claimed, /даже с наградой|К награде на карте/);
  assert.doesNotMatch(panel(second, { buildings: [hub, { type: 'hq', level: 1, status: 'upgrading' }] }), /contractForecast/);
});

test('HQ2 uses the research centre cost only until construction begins', () => {
  const resources = { hq_level: '2', parts: BUILDINGS.research_lab.baseBuildCost.parts + parts.amount - 3 };
  const props = { resources, contracts: [parts] };
  assert.match(panel(null, props), /для исследовательского центра не хватит.*>3</);
  for (const status of ['building', 'active', 'upgrading']) {
    assert.doesNotMatch(panel(null, { ...props, buildings: [hub, { type: 'research_lab', status }] }), /contractForecast/);
  }
  assert.doesNotMatch(panel(null, { ...props, resources: { ...resources, hq_level: 3 } }), /contractForecast/);
  const pending = panel({ ...second, conditionMet: true }, { resources: { hq_level: 2, ore: 500 } });
  assert.match(pending, /База улучшена.*К награде на карте/);
  assert.doesNotMatch(pending, /contractForecast|title_cadet/);
});

test('the contract warning protects the same ore as the recommended lab batch and excludes prepaid costs', () => {
  const resources = { hq_level: 2, ore: 900, parts: 70 };
  const proposed = { order: { ore: 255, energy: 120 }, incoming: 105 };
  assert.match(panel(null, { resources, labBudget: proposed }), /предложенной плавки и исследовательского центра не хватит.*>55</);
  const prepaid = { order: null, incoming: 105 };
  assert.doesNotMatch(panel(null, { resources, contracts: [ore, parts], labBudget: prepaid }), /contractForecast/);
});

const mineGoal = { name: 'Адаптивная добыча', cost: { credits: 1200, parts: 40 }, kind: 'research' };
const morning = { storyGoal: mineGoal, buildings: [hub, { type: 'research_lab' }],
  resources: { ore: 500, parts: 60, credits: '550', hq_level: 2 } };

test('only the smallest available ore lot covering the story credit gap is marked', () => {
  const page = panel(null, { ...morning, contracts: [
    { ...ore, id: 'large', amount: 350 }, parts, { ...ore, id: 'poor', amount: 200, credit_reward: 649 },
    { ...ore, id: 'expired', amount: 100, expires_at: '2000-01-01' },
    { ...ore, id: 'bad', amount: 100, expires_at: '?' }, ore, { ...ore, id: 'equal' },
  ] });
  assert.match(page, /Цель «Адаптивная добыча».*Нужно ещё.*>650</);
  assert.match(rows(page).ore, /contractCreditPick/);
  assert.equal(page.match(/contractCreditPick/g).length, 1);
  assert.match(rows(page).parts, /После продажи для цели «Адаптивная добыча» не хватит.*>30<.*data-contract-action="parts"/);
  assert.doesNotMatch(page, /К цели на карте/);
  assert.doesNotMatch(panel(null, { ...morning, resources: { ...morning.resources, ore: 299 } }), /contractCreditPick/);
  assert.doesNotMatch(panel(null, { ...morning, resources: { ...morning.resources, credits: 549 } }), /contractCreditPick/);
  assert.doesNotMatch(panel(null, { ...morning, resources: { ...morning.resources, credits: 1200 } }), /contractCreditPick/);
});

test('story credit guidance shows actual material gaps and leaves the tutorial alone', () => {
  const options = { ...morning, storyGoal: { name: 'База уровня 3', kind: 'building', cost: HQ_UPGRADES[3].cost },
    resources: { ore: 1200, parts: 160, credits: 300, hq_level: 2 } };
  const page = panel(null, options);
  assert.match(page, /Нужно ещё.*>500<.*На складе пока не хватает.*>20</);
  assert.match(rows(page).ore, /contractCreditPick.*После продажи для цели «База уровня 3» не хватит.*>100<.*Выполнить контракт/);
  assert.doesNotMatch(page, /К цели на карте|Кредитов хватает/);
  const tutorial = panel({ ...first, conditionMet: true }, options);
  assert.match(tutorial, /К награде на карте/);
  assert.doesNotMatch(tutorial, /contractStoryGoal|contractCreditPick|К цели на карте/);
});

test('after a confirmed sale the map shortcut waits for the real balance and still shows missing parts', async t => {
  const { window, document } = ui;
  Object.assign(globalThis, { window, document, IS_REACT_ACT_ENVIRONMENT: true });
  const { createRoot } = await import('react-dom/client');
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  t.after(async () => { await act(() => root.unmount()); document.body.removeChild(host); });
  let opened = 0;
  const calls = [];
  const render = credits => act(() => root.render(createElement(ContractsPanel, {
    ...morning, contracts: [ore], resources: { ...morning.resources, parts: 15, credits }, busy: false,
    onComplete: async contractId => {
      calls.push(contractId);
      return { ok: true, result: { contractId, resource: 'ore', amount: 300, credits: 650 } };
    },
    onMap: () => { opened++; },
  })));
  await render(550);
  assert.deepEqual(calls, []);
  await act(async () => host.querySelector('[data-contract-action="ore"]').click());
  assert.deepEqual(calls, ['ore']);
  assert.doesNotMatch(host.textContent, /К цели на карте/);
  await render(1200);
  assert.match(host.textContent, /Кредитов хватает.*На складе пока не хватает.*25.*К цели на карте/);
  assert.equal(opened, 0);
  await act(() => host.querySelector('.contractStoryGoal').querySelector('button').click());
  assert.equal(opened, 1);
});

test('the optional delivery saves ore only if the alloy fits, finishes before expiry and keeps all research parts', () => {
  const links = [{ id: 'oven', level: 1, type: 'foundry', status: 'active', x: 1, y: 2 },
    { id: 'mine', level: 1, type: 'mine', status: 'active', x: 0, y: 2 }];
  const stock = { ...morning.resources, ore: 974, credits: 874, energy: 1043 };
  const delivery = { ...parts, amount: 70, credit_reward: 1470 };
  const workshop = { partsCapacity: 800, jobs: [] };
  const options = { ...morning, workshop, buildings: [...morning.buildings, ...links], resources: stock,
    contracts: [{ ...ore, amount: 390, credit_reward: 1147 }, delivery] };
  const view = patch => panel(null, { ...options, ...patch });
  assert.match(view(), /сберечь 220 руды.*70 деталей.*40 для исследования.*связь с шахтой.*170 руды и 80 энергии.*10 мин/);
  for (const patch of [{ resources: { ...stock, energy: 79 } }, { workshop: { ...workshop, partsCapacity: 120 } },
    { workshop: { ...workshop, jobs: [{}] } }, { contracts: [ore, { ...delivery, expires_at: new Date(Date.now() + 120000).toISOString() }] }]) {
    assert.doesNotMatch(view(patch), /contractAlternative/);
  }
});
