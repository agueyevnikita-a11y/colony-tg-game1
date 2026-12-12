import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TUTORIAL_STEPS } from '../lib/game/tutorial.ts';
import { loadComponent } from './render-component.mjs';

const { ColonyWelcome } = loadComponent('components/ColonyWelcome.tsx');
const { ColonyGuide } = loadComponent('components/ColonyGuide.tsx');
const { ResourceSummary } = loadComponent('components/ResourceBar.tsx');
const { CityGrid } = loadComponent('components/CityGrid.tsx');
const { MechanicsHelp } = loadComponent('components/MechanicsHelp.tsx');
const render = (component, props) => renderToStaticMarkup(createElement(component, props));

test('a new player can name a colony without opening the optional description', () => {
  const html = render(ColonyWelcome, { colonyName: '', bio: '', busy: false });
  assert.match(html, /<input(?=[^>]*name="colonyName")[^>]*\brequired\b/);
  assert.match(html, /<details class="welcomeBio"><summary>[^<]+<\/summary>.*<textarea[^>]*name="bio".*<\/details>.*type="submit"/s);
});

test('tutorial hints start closed and never hide the action, timer or reward', () => {
  function step(conditionMet, buildings = []) {
    const current = { ...TUTORIAL_STEPS[1], conditionMet };
    return render(ColonyGuide, { tutorial: { step: 1, current }, buildings, busy: false });
  }
  const start = step(false);
  const hint = start.match(/<details class="gameDetails tutorialHint">([\s\S]*?)<\/details>/);
  assert.ok(hint);
  assert.ok(hint[1].includes(TUTORIAL_STEPS[1].hint));
  assert.ok(start.slice(0, hint.index).includes(TUTORIAL_STEPS[1].actionLabel));
  assert.match(start.slice(0, hint.index), /class="amountLabel">Кредиты<\/span>\+100/);
  assert.match(start.slice(0, hint.index), /class="amountLabel">Энергия<\/span>\+60/);
  const pending = step(false, [{ type: 'foundry', status: 'building', completes_at: new Date(Date.now() + 60_000).toISOString() }]);
  assert.match(pending, /role="timer"/);
  assert.ok(!pending.includes(TUTORIAL_STEPS[1].actionLabel));
  const ready = step(true);
  assert.match(ready, /Забрать награду/);
  assert.doesNotMatch(ready, /tutorialHint|role="timer"/);
});

function tradeLesson({ parts = 15, credits = 600, jobs = [], cap = 1000, held = 0, conditionMet = false } = {}) {
  return render(ColonyGuide, {
    tutorial: { step: 3, current: { ...TUTORIAL_STEPS[3], conditionMet } },
    buildings: [{ id: 'oven', type: 'foundry', level: 1, status: 'active' }], busy: false,
    development: { resources: { parts, ore: 1200, credits }, caps: { parts: cap }, escrow: { parts: held }, jobs },
  });
}

test('the first paid batch leads to the queue until enough parts are on hand', () => {
  const jobs = [{ id: '1', building_id: 'oven', parts_reward: '35', completes_at: new Date(Date.now() + 300_000).toISOString() }];
  const waiting = tradeLesson({ jobs });
  assert.match(waiting, /К очереди/);
  assert.match(waiting, /role="timer"/);
  assert.match(waiting, /\+35/);
  assert.doesNotMatch(waiting, /Выбрать место/);
  const ready = tradeLesson({ jobs, parts: 20 });
  assert.match(ready, /Выбрать место/);
  assert.doesNotMatch(ready, /role="timer"|К очереди/);
  const built = tradeLesson({ jobs, parts: 0, conditionMet: true });
  assert.match(built, /Торговый узел готов/);
  assert.match(built, /Забрать награду/);
  assert.doesNotMatch(built, /К очереди|Не хватает|Выбрать место|role="timer"/);
});

test('the queue hint skips a missing workshop and full batches that cannot fit after market reservations', () => {
  const jobs = [
    { id: '1', building_id: 'gone', parts_reward: 9, completes_at: new Date(Date.now() + 30_000).toISOString() },
    { id: '2', building_id: 'oven', parts_reward: 35, completes_at: new Date(Date.now() + 60_000).toISOString() },
  ];
  const blocked = tradeLesson({ cap: 58, held: 10, jobs });
  assert.doesNotMatch(blocked, /role="timer"|К очереди/);
  assert.match(blocked, /К цехам/);
  jobs.push({ id: '3', building_id: 'oven', parts_reward: 10, completes_at: new Date(Date.now() + 120_000).toISOString() });
  const fitting = tradeLesson({ cap: 58, held: 10, jobs });
  assert.match(fitting, /К очереди/);
  assert.match(fitting, /\+10</);
  assert.doesNotMatch(fitting, /\+35|\+9</);
});

test('a player short of credits is offered an available source of income', () => {
  const before = tradeLesson({ parts: 25, credits: 15 });
  assert.match(before, /К заданиям/);
  assert.doesNotMatch(before, /К контрактам|Выбрать место/);
  const after = render(ColonyGuide, {
    tutorial: { step: 5, current: { ...TUTORIAL_STEPS[5], conditionMet: false } },
    buildings: [{ type: 'trade_hub', level: 1, status: 'active' }], busy: false,
    development: { resources: { ore: 5000, energy: 5000, parts: 5000, credits: 0 } },
  });
  assert.match(after, /К контрактам/);
});

test('compact stocks label each resource and mark inventory held at sell-adjusted capacity', () => {
  const stock = render(ResourceSummary, { state: { parts: 25, ore: 29 }, caps: { parts: 30, ore: 30 }, escrow: { parts: 5 } });
  for (const resource of ['Руда', 'Энергия', 'Детали', 'Кредиты', 'Наука', 'Кристаллы']) {
    assert.ok(stock.includes('<small>' + resource + '</small>'));
  }
  assert.equal(stock.match(/stockItem isFull/g)?.length, 1);
  assert.match(stock, /Детали<\/small><b>25<\/b><\/span><span class="gameSrOnly">Склад заполнен/);
});

test('map previews the selected building or decoration on a free cell without adding foundry links', () => {
  const base = { buildings: [], catalog: [], gridSize: 3 };
  const map = { ...base, onCell() {} };
  const choice = /Выбрать постройку или декор/g;
  assert.equal(render(CityGrid, map).match(choice)?.length, 9);
  assert.doesNotMatch(render(CityGrid, { ...base, compact: true }), choice);
  const site = { x: 1, y: 2 };
  for (const mode of [{ placementMode: true, planningType: 'mine' }, { decorPlacementMode: true, planningDecorType: 'road' }]) {
    const html = render(CityGrid, { ...map, ...mode, planningCell: site });
    assert.match(html, /Выбрано место 2, 3/);
    assert.equal(html.match(/data-placement-preview/g)?.length, 1);
    assert.match(html, mode.planningType ? /data-building-art="mine"/ : /data-decor-art="road"/);
    assert.doesNotMatch(html, choice);
    assert.doesNotMatch(html, /data-production-candidate/);
    const occupied = render(CityGrid, { ...map, ...mode, planningCell: site, decor: [{ ...site, id: '1', type: 'road' }] });
    assert.doesNotMatch(occupied, /data-placement-preview/);
  }
  const foundry = render(CityGrid, { ...map, placementMode: true, planningType: 'foundry', planningCell: site });
  assert.match(foundry, /data-production-candidate="true"/);
});

test('the help dialog opens only the requested topic and keeps other topics selectable', () => {
  for (const key of ['city', 'production', 'trade', 'missions', 'shop', 'comfort']) {
    const html = render(MechanicsHelp, { topic: key });
    assert.equal(html.match(/<option[^>]+ selected=""/g)?.length, 1);
    assert.ok(html.includes(`<option value="${key}" selected=""`));
    assert.equal(html.match(/<section /g)?.length, 1);
    assert.ok(html.includes('Нажми на пустую клетку') === (key === 'city'));
  }
});
