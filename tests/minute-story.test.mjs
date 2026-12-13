import assert from 'node:assert/strict';
import test from 'node:test';
import { act, createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { loadComponent } from './render-component.mjs';
import ui from '../scripts/demo/mini-ui.cjs';

const { MinuteJournal } = loadComponent('components/MinuteJournal.tsx');
const { minuteStory } = loadComponent('lib/game/minute-story.ts');
const { SUPPLY_PROJECTS } = loadComponent('lib/game/supply-projects.ts');
const polar = SUPPLY_PROJECTS.find(item => item.id === 'polar_lab');
const freight = SUPPLY_PROJECTS.find(item => item.id === 'cargo_route');
const complete = { completed: true, stageIndex: 3, completedAt: '2026-01-01T10:00:00Z' };

function city(project = {}, supply = {}, overrides = {}) {
  return {
    tutorial: { completed: true }, state: { hq_level: 3 },
    research: { completed: ['basic_theory', 'extraction_ai'] },
    stats: { expeditions_completed: '1' },
    supplyProjects: {
      available: true, unlocked: true, requiredHq: 3, logistics: { status: 'active' }, lockReason: null,
      projects: [{ ...freight, ...complete }, { ...polar, stageIndex: 0, ...project }], ...supply,
    },
    ...overrides,
  };
}
const render = game => renderToStaticMarkup(createElement(MinuteJournal, { game, busy: false, onAction: assert.fail }));

test('the polar journal needs both confirmed clues even if supplies were completed first', () => {
  const game = city(complete);
  assert.equal(render({ ...game, tutorial: { step: 1 } }), '');
  assert.equal(render({ ...game, research: { completed: ['basic_theory'] } }), '');
  assert.equal(render({ ...game, research: { completed: ['extraction_ai'] } }), '');
  for (const status of ['active', 'ready', 'event']) {
    const pending = { stats: { expeditions_completed: '0' }, expeditions: { runs: [{ status, completes_at: '2000-01-01' }] } };
    assert.equal(render({ ...game, ...pending }), '');
  }
  for (const expeditions of [{ recent: [{ status: 'claimed' }] }, { runs: [{ reward_claimed: true }] }]) {
    const legacy = { ...game, flags: { expeditions: false }, stats: {}, expeditions };
    assert.match(render(legacy), /Минута до высадки.*Сверка завершена/);
  }
});

test('each polar receipt unlocks just its entry, independent of other projects and staged deliveries', () => {
  const start = render(city({ started: true, ready: true }));
  assert.match(start, /К награде этапа/);
  assert.doesNotMatch(start, /Нашли приёмник|Убрали шум|Площадка свободна/);
  const camp = render(city({ stageIndex: 1 }));
  assert.match(camp, /Нашли приёмник.*Изолированный научный модуль/);
  assert.doesNotMatch(camp, /Убрали шум|Площадка свободна/);
  const module = render(city({ stageIndex: 2, ready: true }));
  assert.match(module, /Убрали шум.*Запуск полярной станции.*К награде этапа/);
  assert.doesNotMatch(module, /Площадка свободна/);
  const archived = city(complete, { unlocked: false, logistics: null, lockReason: 'logistics' });
  const snapshot = structuredClone(archived);
  const report = render(archived);
  assert.match(report, /Нашли приёмник.*Убрали шум.*Часы сверены.*Площадка свободна/);
  assert.doesNotMatch(report, /<button|Построй|доставлено/);
  assert.equal(render(archived), report);
  assert.deepEqual(archived, snapshot);
});

test('the next action follows logistics availability but finished shipments are still claimable', () => {
  const locked = { unlocked: false, logistics: null, lockReason: 'logistics' };
  const action = (supply, project) => minuteStory(city(project, supply)).next.action.id;
  assert.equal(action({ ...locked, lockReason: 'hq' }), 'upgrade_hq');
  assert.equal(action(locked), 'build_logistics');
  for (const status of ['building', 'upgrading']) {
    const waiting = { ...locked, logistics: { status } };
    assert.equal(action(waiting), 'building:logistics');
    assert.equal(action(waiting, { ready: true }), 'polar_lab');
  }
  assert.equal(action({ unlocked: true }), 'polar_lab');
});

test('absent supply data and offline play offer no dead ends or phantom shipments', () => {
  for (const supplyProjects of [undefined, { available: false }, { available: true, projects: [] }]) {
    const html = render({ ...city(), supplyProjects });
    assert.match(html, /Сводка снабжения пока недоступна/);
    assert.doesNotMatch(html, /<button/);
  }
  const demo = render({ ...city(complete), offlineDemo: true });
  assert.match(demo, /Минута до высадки.*Сверка завершена.*Площадка свободна/);
  assert.doesNotMatch(demo, /<button|В полной игре/);
  assert.match(render({ ...city(), offlineDemo: true }), /К поставкам на полюс/);
  const completed = city(complete);
  completed.supplyProjects.projects[0].completed = false;
  assert.match(render(completed), /Выбрать следующий проект/);
});

test('opening the journal is inert and only an explicit click selects the polar project', async t => {
  const { window, document } = ui;
  Object.assign(globalThis, { window, document, IS_REACT_ACT_ENVIRONMENT: true });
  const { createRoot } = await import('react-dom/client');
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  t.after(() => act(() => root.unmount()));
  const actions = [];
  const update = busy => act(() => root.render(createElement(MinuteJournal, {
    game: city(), busy, onAction: key => actions.push(key),
  })));
  await update(true);
  await act(() => host.querySelector('summary').click());
  await act(() => host.querySelector('button').click());
  await update(false);
  assert.deepEqual(actions, []);
  await act(() => host.querySelector('button').click());
  assert.deepEqual(actions, ['polar_lab']);
});
