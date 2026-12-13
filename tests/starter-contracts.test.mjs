import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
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
