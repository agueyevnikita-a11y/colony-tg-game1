import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { loadComponent } from './render-component.mjs';

const { ColonyGuide } = loadComponent('components/ColonyGuide.tsx');
const { ProductionPanel } = loadComponent('components/ProductionPanel.tsx');
const { signalPlan } = loadComponent('lib/game/signal-plan.ts');
const { RESEARCH_TREE } = loadComponent('lib/game/research.ts');
const { EXPEDITIONS } = loadComponent('lib/game/expeditions.ts');
const { HQ_UPGRADES } = loadComponent('lib/game/config.ts');
const { SUPPLY_PROJECTS } = loadComponent('lib/game/supply-projects.ts');
const { TUTORIAL_STEPS } = loadComponent('lib/game/tutorial.ts');
const project = { ...SUPPLY_PROJECTS[0], stageIndex: 0, remaining: SUPPLY_PROJECTS[0].stages[0].requirements };
const later = '2099-12-13T12:00:00Z';
const active = { status: 'active', completes_at: later };
const theory = ['basic_theory'];
const trained = [...theory, 'expedition_protocols'];
const render = (component, props) => renderToStaticMarkup(createElement(component, props));
const text = html => html.replace(/<span class="gameSrOnly">[^<]*<\/span>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const main = html => text(html.split('class="gameDetails signalJournal"')[0]);
const workshop = { id: 'oven', type: 'foundry', level: 1, status: 'active', x: 2, y: 1 };
function state({ completed = trained, hq = 3, center = 'active', runs = [], energy = 150, research, development, ...rest } = {}) {
  const buildings = [workshop, { type: 'hq', level: hq, status: 'active', nextUpgrade: HQ_UPGRADES[hq + 1] },
    { type: 'solar', status: 'active' }, { type: 'research_lab', status: 'active', level: 1 }];
  if (center) buildings.push({ type: 'expedition_center', status: center, completes_at: later });
  return {
    tutorial: { step: 6, completed: true }, colonyName: 'Кассиопея', buildings, busy: false, onPlanChange() {}, onFocusChange() {},
    research: { completed, catalog: RESEARCH_TREE, active: null, labLevel: 1, labStatus: 'active', ...research },
    development: {
      resources: { energy, ore: 1800, parts: 200, credits: 2200, science: 180 }, supplyGoal: project,
      expeditionsEnabled: true, expeditions: { slots: 1, enabled: center === 'active', runs,
        catalog: EXPEDITIONS.map(route => ({ ...route, unlocked: true })), recent: [] },
      ...development,
    },
    ...rest,
  };
}
const city = options => render(ColonyGuide, state(options));

test('shift log reveals entries at confirmed milestones, keeps the map action outside and has no spoilers', () => {
  const step = (index, conditionMet) => city({ tutorial: { step: index, current: { ...TUTORIAL_STEPS[index], conditionMet } } });
  assert.doesNotMatch(step(2, false), /самописец|грузовой частоте|Расшифровка/);
  assert.match(step(2, true), /Забрать награду.*<details class="gameDetails signalJournal" data-story-chapter="1".*самописец/);
  assert.doesNotMatch(step(3, false), /грузовой частоте/);
  assert.match(step(3, true), /грузовой частоте/);
  assert.doesNotMatch(step(5, true), /Улучши базу до уровня 2/);
  assert.match(city({ completed: [], center: null, hq: 2 }), /data-story-chapter="2".*Архив шахты/);
  assert.doesNotMatch(city({ completed: [] }), /Карта жил|Проверить шахту/);
});

test('HQ2 suggests the mine first while both investigations remain selectable', () => {
  const morning = { completed: theory, hq: 2, center: null };
  const entry = city(morning);
  assert.match(main(entry), /Адаптивная добыча/);
  assert.match(entry, /Проверить шахту.*Проверить за городом/);
  assert.doesNotMatch(entry, /Старший смены|четвёртый удар/);
  assert.match(main(city({ ...morning, plannedResearchKey: 'basic_theory' })), /Адаптивная добыча/);
  assert.match(main(city({ ...morning, plannedResearchKey: 'expedition_protocols' })), /Улучши базу до уровня 3/);
  assert.match(main(city({ ...morning, plannedResearchKey: 'solar_lattice' })), /Энергетическая решётка/);
  assert.match(main(city({ ...morning, focus: 'supplies' })), /Лунный грузовой маршрут/);
  const completed = city({ ...morning, completed: [...theory, 'extraction_ai'], plannedResearchKey: 'extraction_ai' });
  assert.match(main(completed), /Улучши базу до уровня 3/);
  assert.match(completed, /четвёртый удар.*Старший смены.*самописец за городской чертой/);
  assert.doesNotMatch(completed, /Расшифровка|Отчёт экспедиции/);
});

test('the morning suggestion never interrupts an upgrade, active research, legacy access or an existing flight', () => {
  const morning = { completed: theory, hq: 2, center: null };
  const upgrading = state(morning);
  Object.assign(upgrading.buildings.find(b => b.type === 'hq'), { status: 'upgrading', completes_at: later });
  assert.match(main(render(ColonyGuide, upgrading)), /Улучши базу до уровня 3/);
  const researching = state({ ...morning, research: { active: { research_key: 'solar_lattice', completes_at: later } } });
  assert.match(main(render(ColonyGuide, researching)), /Сейчас исследуется.*Энергетическая решётка/);
  assert.equal(signalPlan({ ...researching, now: Date.now() }).workshopGoal, undefined);
  assert.match(main(city({ ...morning, development: { expeditionsUnlocked: true } })), /Улучши базу до уровня 3/);
  assert.match(main(city({ ...morning, runs: [active] })), /Аппарат в пути/);
  assert.match(main(city({ ...morning, runs: [{ status: 'ready' }] })), /Проверить добычу/);
  assert.doesNotMatch(city({ ...morning, completed: [...theory, 'extraction_ai'], runs: [active] }), /Старший смены/);
});

test('the first flight outranks automatic logistics, without taking over chosen research or supplies', () => {
  assert.match(main(city({ completed: [...theory, 'extraction_ai'], hq: 2, center: null })), /Улучши базу до уровня 3/);
  assert.match(main(city({ completed: theory, center: null })), /Экспедиционные протоколы/);
  assert.match(main(city({ plannedResearchKey: 'expedition_protocols', center: null })), /Построй центр экспедиций/);
  assert.match(main(city({ center: 'building' })), /Центр экспедиций строится/);
  assert.match(main(city({ plannedResearchKey: 'solar_lattice' })), /Энергетическая решётка/);
  assert.match(main(city({ focus: 'supplies' })), /Лунный грузовой маршрут/);
  assert.match(main(city({ completed: theory, development: { expeditionsUnlocked: true } })), /Локальная разведка/);
});

test('first launch uses the route price, gives a way to find energy and never repeats launch cost in flight', () => {
  const launch = main(city());
  assert.match(launch, /15 мин.*Локальная разведка.*К маршрутам.*Стоимость.*150/);
  assert.doesNotMatch(launch, /Не хватает/);
  assert.match(main(city({ energy: 149 })), /К источнику энергии.*Не хватает 1/);
  const sent = city({ energy: 0, runs: [active] });
  assert.match(sent, /Аппарат в пути.*role="timer".*Показать вылет/);
  assert.doesNotMatch(main(sent), /Стоимость|Не хватает|К маршрутам/);
  const elapsed = city({ runs: [{ ...active, completes_at: '2000-01-01T00:00:00Z' }] });
  assert.match(main(elapsed), /Обновить данные/);
  assert.doesNotMatch(elapsed, /Аппарат вернулся|Отчёт экспедиции|Забери добычу после/);
});

test('a returned flight remains reachable during maintenance of the center or a concurrent research job', () => {
  for (const [status, label] of [['ready', /Проверить добычу/], ['event', /Сравнить варианты/]]) {
    const html = city({ runs: [active, { status }], center: 'upgrading', development: { expeditionsEnabled: false },
      research: { active: { research_key: 'solar_lattice', completes_at: later } } });
    assert.match(main(html), label);
    assert.doesNotMatch(html, /Отчёт экспедиции|Расшифровка/);
  }
});

test('both investigation orders lead to one personalized ending, including historical flights', () => {
  const mined = [...trained, 'extraction_ai'];
  const flightOnly = city({ development: { flightsCompleted: '1' } });
  assert.match(main(flightOnly), /Адаптивная добыча/);
  assert.match(flightOnly, /Отчёт экспедиции/);
  assert.doesNotMatch(flightOnly, /Расшифровка/);
  const mineOnly = city({ completed: mined, plannedResearchKey: 'extraction_ai' });
  assert.match(main(mineOnly), /Локальная разведка/);
  assert.match(mineOnly, /Карта жил/);
  assert.doesNotMatch(mineOnly, /Расшифровка/);
  const both = city({ completed: mined, development: { expeditions: { recent: [{ status: 'claimed' }] } }, colonyName: 'Альфа <2>' });
  assert.match(both, /Расшифровка.*«Альфа &lt;2&gt;»/);
  assert.doesNotMatch(both, /Первый вылет|Проверить шахту|К экспедициям|Старший смены/);
  assert.match(main(both), /Построй логистический центр/);
});

test('the polar route reserves logistics costs after the survey and respects manually pinned objectives', () => {
  const development = {
    flightsCompleted: 1, needsLogistics: true, questCredits: [{ period: 'daily', credits: 220 }],
    resources: { energy: 1000, ore: 620, parts: 30, credits: 582, science: 200 },
    storyBatch: { cycles: 3, ore: 255, energy: 120, parts: 105 },
  };
  const options = { completed: [...trained, 'extraction_ai'], development };
  const props = state(options);
  const plan = overrides => signalPlan({ ...props, now: Date.now(), ...overrides });
  const goal = plan().workshopGoal;
  assert.equal(goal.name, 'Логистический центр');
  assert.deepEqual(goal.cost, { ore: 600, parts: 120, credits: 800 });
  assert.deepEqual(plan().contractGoal, goal);
  assert.equal(plan({ pinnedKey: 'deep_drilling' }).workshopGoal, undefined);
  assert.equal(plan({ buildings: [...props.buildings, { type: 'logistics', status: 'building' }] }).workshopGoal, undefined);
  assert.equal(plan({ research: { ...props.research, active: { research_key: 'deep_drilling' } } }).workshopGoal, undefined);
  assert.equal(plan({ development: { ...development, needsLogistics: false } }).workshopGoal, undefined);
  const card = main(city(options));
  assert.match(card, /К цехам.*3 цикла.*855 руды/);
  assert.match(card, /проверь награды за задания.*220/);
  assert.doesNotMatch(card, /До первой разведки/);
});

test('the offline log can finish the mining lead without advertising unsupported routes', () => {
  const offline = { expeditionsEnabled: false, expeditions: undefined, supplyGoal: null };
  const entry = city({ completed: theory, development: offline });
  assert.match(entry, /Проверить шахту/);
  assert.doesNotMatch(entry, /Экспедиционные протоколы|К экспедициям|Проверить за городом/);
  const report = city({ completed: [...theory, 'extraction_ai'], development: offline });
  assert.match(report, /четвёртый удар/);
  assert.doesNotMatch(report, /Отчёт экспедиции|Расшифровка|К экспедициям|Старший смены/);
});

test('workshop quotes the map goal, counts paid parts and leaves manual supply focus alone', () => {
  const production = (options, goalFocus = 'research') => {
    const props = state(options);
    const { workshopGoal } = signalPlan({ ...props, pinnedKey: props.plannedResearchKey, now: Date.now() });
    return text(render(ProductionPanel, {
      buildings: [workshop], jobs: [{ id: 'one', building_id: workshop.id, parts_reward: 35, started_at: '2025-01-01', completes_at: later }],
      resources: { ore: 1100, energy: 300, parts: 0 }, partsMultiplier: 1, partsCapacity: 800, busy: false,
      goalFocus, storyGoal: workshopGoal, onStoryGoal() {}, supplyGoal: { name: project.name, requiredParts: 70 },
    }));
  };
  const morning = { completed: theory, hq: 2, center: null };
  assert.match(production(morning), /Адаптивная добыча.*Для исследования 40.*Не хватает 5/);
  assert.match(production({ ...morning, plannedResearchKey: 'expedition_protocols' }), /База уровня 3.*1000 руды.*Для стройки 180.*Не хватает 145/);
  assert.match(production({ ...morning, completed: [...theory, 'extraction_ai'] }), /База уровня 3.*1000 руды.*Для стройки 180.*Не хватает 145/);
  assert.match(production({ center: null }), /Центр экспедиций.*800 руды.*Для стройки 180.*Не хватает 145/);
  assert.match(production({ plannedResearchKey: 'extraction_ai' }), /Адаптивная добыча.*Для исследования 40.*Не хватает 5/);
  assert.match(production({ center: null }, 'supplies'), /Лунный грузовой маршрут.*Для поставки 70/);
  assert.doesNotMatch(production({ center: 'building' }), /Для стройки/);
});
