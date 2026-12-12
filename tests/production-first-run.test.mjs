import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { loadComponent } from './render-component.mjs';

const { ProductionPanel } = loadComponent('components/ProductionPanel.tsx');
const { FoundryLinksCard } = loadComponent('components/FoundryLinksCard.tsx');
const { foundryLinksPreview } = loadComponent('lib/game/production-network.ts');
const workshop = { id: 'a', level: 1, x: 1, y: 1, type: 'foundry', status: 'active' };
const mine = { ...workshop, id: 'm', x: 2, type: 'mine' };
const solar = { ...workshop, id: 's', y: 2, type: 'solar' };
const job = { id: 'q', building_id: workshop.id, parts_reward: 35, ore_spent: 100, energy_spent: 40,
  started_at: '2025-01-01T00:00:00Z', completes_at: '2025-01-01T00:05:00Z' };
const future = '2099-01-01T00:00:00Z';
const render = (props = {}) => renderToStaticMarkup(createElement(ProductionPanel, {
  buildings: [workshop], jobs: [], resources: { ore: 100, energy: 40, parts: 0 }, partsMultiplier: 1,
  partsCapacity: 800, busy: false, onRefresh() {}, onSelectBuilding() {}, ...props,
}));
const text = html => html.replace(/<span class="gameSrOnly">[^<]*<\/span>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('construction and first smelt have separate quotes and only construction opens the map', () => {
  const first = render({ buildings: [], resources: { ore: 175, credits: 114 } });
  assert.match(text(first), /Построй литейный цех 180 120 30 сек. Не хватает: 5 руды, 6 кредитов. Первая плавка без скидок 100 \+ 40 35 5 мин./);
  assert.match(first, /Обновить запасы/);
  assert.match(first, /Выбрать место для цеха/);
  assert.doesNotMatch(first, /Запустить плавку/);
  const pending = completes_at => render({ buildings: [{ ...workshop, level: 0, status: 'building', completes_at }] });
  assert.match(pending(future), /До готовности цеха/);
  assert.doesNotMatch(pending(future), /ур. 0|Проверить готовность|Запустить плавку|Очередь пуста/);
  assert.match(pending(job.completes_at), /Проверить готовность/);
  assert.match(pending(null), /Проверить готовность/);
});

test('one working foundry shows the actual order and skips an empty selector and queue', () => {
  const html = render();
  assert.doesNotMatch(html, /<select|Очередь пуста|Подставить вариант/);
  assert.match(html, /data-production-queue-building="a"/);
  assert.match(text(html), /Потратишь сразу 100 руды 40 энергии Получишь 35 деталей 5 мин. работы/);
  assert.match(html, /class="action productionStart">Запустить плавку · 1 цикл/);
});

test('an underfunded order stays disabled and offers a payable alternative without stacking links', () => {
  const low = (ore, energy, extra) => render({ buildings: [workshop, mine, solar], resources: { ore, energy, parts: 0 }, ...extra });
  const html = low(85, 25);
  assert.match(html, /class="action productionStart" disabled=""/);
  assert.match(text(html), /Не хватает: 15 руды, 15 энергии. Доступно · 1 цикл Стандартный сплав · Экономный · Руда −15% 85 \+ 25 35 10 мин. Подставить вариант/);
  assert.match(text(low(100, 32)), /Обычный · Энергия −20% 100 \+ 32 35 5 мин./);
  assert.doesNotMatch(low(85, 20), /Подставить вариант/);
  assert.match(low(85, 20), /Обновить запасы/);
  assert.doesNotMatch(low(85, 25, { buildings: [workshop, { ...mine, status: 'upgrading' }] }), /Подставить вариант/);
});

test('alternate recipes require both research and a live recipe catalog', () => {
  const resources = { ore: 70, energy: 90 };
  const unlockedRecipes = ['precision_casting'];
  assert.doesNotMatch(render({ resources }), /Подставить вариант/);
  assert.doesNotMatch(render({ resources, unlockedRecipes, recipesEnabled: false }), /Подставить вариант/);
  assert.match(text(render({ resources, unlockedRecipes })), /Доступно · 1 цикл Точное литьё · Обычный · Без связи 70 \+ 90 35 7 мин./);
});

test('a full workshop shows a timer and a free workshop instead of a zero-cycle order', () => {
  const jobs = Array.from({ length: 6 }, (_, id) => ({ ...job, id: String(id), completes_at: future }));
  const html = render({ jobs, buildings: [workshop, { ...workshop, id: 'b', x: 3 }] });
  assert.match(text(html), /Очередь заполнена · 6 \/ 6 До конца цикла/);
  assert.match(html, /К свободному цеху/);
  assert.doesNotMatch(html, /productionStepper|productionStart|productionRecipePicker/);
  assert.match(html, /data-production-queue-building="a"/);
});

test('storage distinguishes partial pickup from an impossible pickup and shows the exact gap', () => {
  const warehouse = { ...workshop, type: 'warehouse', id: 'w' };
  const blocked = render({ buildings: [workshop, warehouse], jobs: [job], partsCapacity: 800,
    resources: { ore: 200, energy: 200, parts: 785 } });
  assert.match(text(blocked), /Для выдачи потрать ещё 20 из запаса/);
  assert.match(blocked, /Проверить склад/);
  assert.doesNotMatch(blocked, /Забрать на склад|К выдаче деталей/);
  const partial = render({ jobs: [job, { ...job, id: 'r' }], partsCapacity: 45 });
  assert.match(text(partial), /поместится 1 из 2 циклов.*Забрать на склад 35/);
  assert.match(render({ partsCapacity: 34 }), /Даже один цикл не поместится/);
});

test('link actions identify the chosen supplier and show both charges for that choice', () => {
  const preview = foundryLinksPreview(workshop, [workshop, mine, solar]);
  const links = text(renderToStaticMarkup(createElement(FoundryLinksCard, { preview, onChooseLink() {} })));
  assert.match(links, /85 \+ 40 Экономия 15 Выбрать шахту/);
  assert.match(links, /100 \+ 32 Экономия 8 Выбрать электростанцию/);
  assert.doesNotMatch(links, /85 \+ 32/);
});

test('lab estimate includes ore reserved for construction and counts each paid order once', () => {
  const plan = (jobs = [], extra = {}) => render({ jobs, resources: { ore: 400, energy: 150, parts: 0 },
    resourceRates: { ore: 120 }, onLabGoal() {}, ...extra });
  assert.match(text(plan()), /На стройку оставь 400 руды и 600 кредитов.*Подставить 3 цикла.*105.*нужно ещё 300 руды.*около 2 ч. 30 мин./);
  assert.match(text(plan([{ ...job, completes_at: future }])), /Подставить 2 цикла.*70.*нужно ещё 200 руды/);
  const covered = plan([job, { ...job, id: 's', parts_reward: 45, completes_at: future }]);
  assert.match(covered, /Хватит после выдачи всех очередей/);
  assert.doesNotMatch(covered, /productionSupplyApply|предложенную партию/);
  const supply = plan([], { supplyGoal: { name: 'Поселение', stageName: 'Купол', requiredParts: 30 } });
  assert.match(text(supply), /Поселение Купол.*Подставить 1 цикл/);
  assert.doesNotMatch(supply, /data-production-lab-goal|На стройку оставь/);
});

test('block payment only when a single cycle exceeds the entire parts limit', () => {
  const tooLarge = render({ partsCapacity: 34 });
  assert.match(tooLarge, /class="action productionStart" disabled=""/);
  assert.doesNotMatch(tooLarge, /освободи резерв/);
  assert.match(render({ partsCapacity: 34, onSales() {} }), /освободи резерв.*>Мои продажи</);
  const crowded = render({ partsCapacity: 35, resources: { ore: 100, energy: 40, parts: 10 } });
  assert.match(crowded, /Лишние циклы подождут/);
  assert.match(crowded, /class="action productionStart">Запустить плавку/);
});

test('the workshop follows the chosen map goal when a lab and logistics both need parts', () => {
  const options = { resources: { ore: 500, energy: 160, parts: 70 }, onLabGoal() {},
    supplyGoal: { name: 'Лунный грузовой маршрут', stageName: 'Этап 1', requiredParts: 70 } };
  const lab = text(render({ ...options, goalFocus: 'research' }));
  assert.match(lab, /Исследовательский центр.*Для стройки 80.*Не хватает 10.*Подставить 1 цикл/);
  assert.doesNotMatch(lab, /Лунный грузовой маршрут|Деталей на складе хватает/);
  const logistics = text(render({ ...options, goalFocus: 'supplies' }));
  assert.match(logistics, /Лунный грузовой маршрут.*Деталей на складе хватает/);
  assert.doesNotMatch(logistics, /Подставить 1 цикл|Для стройки/);
  assert.match(render({ ...options, goalFocus: 'research', onLabGoal: undefined }), /Лунный грузовой маршрут/);
});
