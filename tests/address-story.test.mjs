import assert from 'node:assert/strict';
import test from 'node:test';
import { act, createElement, createRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { loadComponent } from './render-component.mjs';
import ui from '../scripts/demo/mini-ui.cjs';

const { AddressJournal } = loadComponent('components/AddressJournal.tsx');
const { addressStory } = loadComponent('lib/game/address-story.ts');
const { SUPPLY_PROJECTS } = loadComponent('lib/game/supply-projects.ts');

function city(cargo = 0, dawn = 0, polar = 3) {
  const claims = { cargo_route: cargo, dawn_district: dawn, polar_lab: polar };
  return {
    tutorial: { completed: true }, research: { completed: ['basic_theory', 'extraction_ai'] },
    stats: { expeditions_completed: '1' }, state: { hq_level: 3 },
    supplyProjects: { available: true, unlocked: true, projects: SUPPLY_PROJECTS.map(project => ({
      ...project, stageIndex: claims[project.id], completed: claims[project.id] === project.stages.length,
    })) },
  };
}
const render = game => renderToStaticMarkup(createElement(AddressJournal, { game, busy: false, onAction: assert.fail }));

test('an address needs the full polar story, even if the other two projects were completed first', () => {
  const game = city(3, 3);
  assert.equal(render(city(3, 3, 2)), '');
  assert.equal(render({ ...game, stats: {} }), '');
  assert.equal(render({ ...game, tutorial: { completed: false } }), '');
  assert.equal(render({ ...game, research: { completed: ['basic_theory'] } }), '');
  const legacy = { ...game, stats: {}, expeditions: { recent: [{ status: 'claimed' }] } };
  legacy.supplyProjects.projects.reverse();
  assert.match(render(legacy), /Первый адрес · 6\/6.*Посылка вручена/);
});

test('every pair of claimed stages restores just its own letters, in either order and in offline play', () => {
  for (let cargo = 0; cargo <= 3; cargo++) {
    for (let dawn = 0; dawn <= 3; dawn++) {
      const game = city(cargo, dawn), snapshot = structuredClone(game);
      const html = render(game), complete = cargo === 3 && dawn === 3;
      assert.equal(render({ ...game, offlineDemo: true }), html);
      assert.ok(html.includes('Первый адрес · ' + (cargo + dawn) + '/6'));
      for (const [key, count] of [['cargo_route', cargo], ['dawn_district', dawn]]) {
        assert.equal(html.includes('data-address-action="' + key + '"'), count < 3);
        for (let index = 1; index <= 3; index++) {
          assert.equal(html.split('data-address-entry="' + key + '-' + index + '"').length - 1, Number(index <= count));
        }
      }
      assert.equal(html.includes('data-address-action="supply_picker"'), cargo < 3 && dawn < 3);
      assert.equal(html.includes('data-address-action="research"'), complete);
      assert.equal(html.includes('старый дверной косяк'), complete);
      assert.deepEqual(game, snapshot);
    }
  }
});

test('partial shipments and unclaimed rewards never reveal letters, even while the logistics center is upgrading', () => {
  const game = city(0, 2);
  const route = game.supplyProjects.projects.find(p => p.id === 'cargo_route');
  Object.assign(route, { started: true, delivered: { parts: 35 } });
  assert.doesNotMatch(render(game), /две ячейки|Первый конвой прибыл|дом 1/);
  game.supplyProjects.unlocked = false;
  assert.doesNotMatch(render(game), /data-address-action="cargo_route"|data-address-action="dawn_district"/);
  route.ready = true;
  const waiting = render(game);
  assert.match(waiting, /К награде · Подготовка грузовой площадки/);
  assert.doesNotMatch(waiting, /две ячейки|data-address-action="dawn_district"/);
  route.stageIndex = 1;
  route.ready = false;
  assert.match(render(game), /две ячейки/);
});

test('unavailable or inconsistent snapshots do not offer false progress or navigation', () => {
  const game = city();
  for (const supplyProjects of [null, { ...game.supplyProjects, available: false },
    { ...game.supplyProjects, projects: game.supplyProjects.projects.filter(p => p.id !== 'dawn_district') }]) {
    assert.equal(render({ ...game, supplyProjects }), '');
  }
  const route = game.supplyProjects.projects.find(p => p.id === 'cargo_route');
  for (const index of [3, -1, 0.5, NaN, undefined]) {
    route.stageIndex = index;
    assert.equal(addressStory(game), null);
  }
});

test('opening a journal does not choose a project and only enabled buttons navigate', async t => {
  const { window, document } = ui;
  Object.assign(globalThis, { window, document, IS_REACT_ACT_ENVIRONMENT: true });
  const { createRoot } = await import('react-dom/client');
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  t.after(() => act(() => root.unmount()));
  const actions = [], journalRef = createRef();
  const update = (game, busy) => act(() => root.render(createElement(AddressJournal, {
    game, busy, journalRef, onAction: key => actions.push(key),
  })));
  const click = key => act(() => host.querySelector('[data-address-action="' + key + '"]').click());
  await update(city(), true);
  assert.equal(journalRef.current, host.querySelector('details.addressJournal'));
  await act(() => host.querySelector('summary').click());
  const choices = ['supply_picker', 'dawn_district', 'cargo_route'];
  for (const key of choices) await click(key);
  assert.deepEqual(actions, []);
  await update(city(), false);
  for (const key of choices) await click(key);
  await update(city(3, 3), false);
  await click('research');
  assert.deepEqual(actions, [...choices, 'research']);
});
