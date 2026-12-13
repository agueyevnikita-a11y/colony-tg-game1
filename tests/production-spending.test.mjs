import assert from 'node:assert/strict';
import test from 'node:test';
import { act, createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { loadComponent } from './render-component.mjs';
import ui from '../scripts/demo/mini-ui.cjs';

const { ProductionPanel } = loadComponent('components/ProductionPanel.tsx');
const foundry = { id: 'a', level: 1, x: 1, y: 1, type: 'foundry', status: 'active' };
const mine = { ...foundry, id: 'mine', type: 'mine', x: 2 };
const view = options => createElement(ProductionPanel, {
  buildings: [foundry, mine], jobs: [], resources: { ore: 500, energy: 160, parts: 70 },
  partsCapacity: 800, partsMultiplier: 1, busy: false, onLabGoal() {}, ...options,
});
const markup = options => renderToStaticMarkup(view(options));
const impact = options => markup(options).match(/<p class="productionImpact".*?>(.*?)<\/p>/s)?.[1].replace(/<[^>]*>/g, ' ');
const paid = (id, parts, building = 'a') => ({ id, parts_reward: parts, building_id: building,
  started_at: '2098-01-01', completes_at: '2099-01-01', ore_spent: 100, energy_spent: 40 });

test('only whole cycles that fit, in server order across workshops, can cover the goal without a new order', () => {
  const options = { buildings: [foundry, { ...foundry, id: 'b', x: 4 }], partsCapacity: 85,
    resources: { ore: 500, energy: 160, parts: 40 } };
  assert.match(impact({ ...options, jobs: [paid('2', 35, 'b'), paid('1', 42)] }), /хватит уже оплаченных циклов/);
  assert.match(impact({ ...options, jobs: [paid('2', 42), paid('1', 35, 'b')] }), /Проверь место/);
  assert.match(impact({ ...options, jobs: [paid('1', 70), paid('2', 42, 'b')] }), /хватит уже оплаченных циклов/);
});

test('the preview accounts for prepaid parts without charging ore twice or treating research as construction', () => {
  const options = { resources: { ore: 500, energy: 160, parts: 0 }, jobs: [paid('1', 35)] };
  assert.match(impact(options), /останется 400 руды.*произвести 10 деталей/);
  const goal = (name, ore) => ({ name, kind: 'building', cost: { ore, parts: 180, credits: 800 } });
  assert.match(impact({ ...options, storyGoal: goal('База уровня 3', 1000) }), /не хватит 600 руды.*произвести 110 деталей/);
  assert.match(impact({ ...options, storyGoal: goal('Центр экспедиций', 800) }), /не хватит 400 руды/);
  const research = impact({ ...options, storyGoal: { name: 'Адаптивная добыча', kind: 'research', cost: { parts: 40, credits: 1200 } } });
  assert.match(research, /Адаптивная добыча.*деталей хватит/);
  assert.doesNotMatch(research, /стройку/);
});

test('disabled orders and unrelated supply projects get no spending advice, uncertain storage gets no ETA', () => {
  assert.equal(impact({ resources: { ore: 99, parts: 70, energy: 90 } }), undefined);
  assert.equal(impact({ goalFocus: 'supplies', supplyGoal: { name: 'Маршрут', requiredParts: 30 } }), undefined);
  assert.equal(impact({ jobs: [paid('1', undefined)] }), undefined);
  assert.doesNotMatch(markup({ jobs: [{ ...paid('1', 35), completes_at: 'unknown' }] }), /productionImpact|Готовность ≈/);
  for (const partsCapacity of [undefined, 80]) {
    const options = { resources: { ore: 200, parts: 65, energy: 90 }, partsCapacity, resourceRates: { ore: 120 } };
    assert.doesNotMatch(markup(options), /При текущей добыче это около/);
    assert.doesNotMatch(impact(options), /деталей хватит/);
  }
});

const { window, document } = ui;
Object.assign(globalThis, { window, document, IS_REACT_ACT_ENVIRONMENT: true });
const { createRoot } = await import('react-dom/client');
test('changing the selected order updates its real cost, warns about extra cycles and leaves payment to the player', async t => {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  t.after(async () => { await act(() => root.unmount()); document.body.removeChild(host); });
  const starts = [];
  const options = { onStart: async order => { starts.push(order); return true; } };
  const message = () => host.querySelector('.productionImpact').textContent;
  const increase = () => act(() => host.querySelector('[aria-label="Увеличить число циклов"]').click());
  await act(() => root.render(view(options)));
  assert.match(message(), /останется 400 руды.*деталей хватит/);
  await increase();
  assert.match(message(), /останется 300 руды.*не хватит 100 руды.*убрать 1 цикл/);
  await act(() => root.render(view({ ...options, requestedLink: { buildingId: 'a', request: 1, link: 'ore' } })));
  await increase();
  assert.match(message(), /останется 330 руды.*не хватит 70 руды.*убрать 1 цикл/);
  assert.equal(starts.length, 0);
  await act(async () => { host.querySelector('.productionStart').click(); });
  assert.equal(starts.length, 1);
  assert.equal(starts[0].cycles, 2);
  assert.equal(starts[0].link, 'ore');
});
