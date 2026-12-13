import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { loadComponent } from './render-component.mjs';

const { firstShift } = loadComponent('lib/game/first-shift.ts');
const { FirstShift } = loadComponent('components/FirstShift.tsx');
const { SUPPLY_PROJECTS } = loadComponent('lib/game/supply-projects.ts');
const now = Date.parse('2026-12-13T00:00:00Z');
const building = (type, id = type) => ({ type, id, status: 'active', level: 1, x: 0, y: 0 });
const hq = { ...building('hq'), level: 4 };
const mine = building('mine');
const home = building('habitat');
const deep = building('deep_mine');
function city(buildings = [hq, mine]) {
  return {
    tutorial: { completed: true }, buildings, gridSize: 7,
    caps: { ore: 2000, parts: 800, energy: 1200 }, activeJobs: [],
    state: { hq_level: 4, ore: 200, credits: 300, energy: 100, science: 0, parts: 0, last_tick_at: new Date(now).toISOString() },
    research: { catalog: [], completed: [] },
  };
}
const render = (game, busy = false) => renderToStaticMarkup(createElement(FirstShift, {
  game, story: firstShift(game), busy, onAction: assert.fail, onBuild: assert.fail, onRefresh: assert.fail, onPrepare: assert.fail,
}));

test('HQ4 makes the comparison available without claiming letters or assuming a previous choice', () => {
  const game = city(), before = structuredClone(game);
  assert.equal(firstShift(game).phase, 'open');
  assert.equal(firstShift(game).count, 0);
  assert.match(render(game), /data-shift-build="habitat".*data-shift-build="mine"/s);
  assert.doesNotMatch(render(game), /data-shift-finale|Саша|data-shift-note/);
  assert.deepEqual(game, before);
  for (const corrupt of [null, {}, city([mine]), city([hq, mine, mine]), city([hq, { ...hq, id: 'other' }]),
    { ...game, tutorial: {} }, { ...game, state: { hq_level: 3 } }]) assert.equal(firstShift(corrupt), null);
});

test('the landing shaft counts once, upgrades retain milestones, unbuilt sites never count', () => {
  const upgrading = { ...mine, status: 'upgrading', target_level: 2, completes_at: new Date(now + 120000).toISOString() };
  const pending = { ...home, status: 'building', level: 0, target_level: 1, completes_at: '2999-01-01T00:00:00Z' };
  assert.equal(firstShift(city([hq, upgrading])).count, 0);
  const game = city([hq, pending, deep, upgrading]);
  assert.deepEqual(firstShift(game).routes.map(item => item.status), ['building', 'done']);
  assert.match(render(game), /Стройка оплачена.*data-shift-note="mine"/s);
  assert.doesNotMatch(render(game), /data-shift-note="habitat"|data-shift-build="habitat"/);
  assert.equal(firstShift(city([deep, home, upgrading, hq])).count, 2);
  assert.equal(firstShift(city([{ ...hq, status: 'upgrading', target_level: 5 }, home, mine, deep])).count, 2);
});

test('an existing colony unlocks the ending only after the last claim, even with logistics offline', () => {
  const game = city([hq, mine, home, deep]);
  game.stats = { expeditions_completed: 1 };
  game.research.completed = ['basic_theory', 'extraction_ai'];
  game.supplyProjects = { available: true, unlocked: false, projects: SUPPLY_PROJECTS.map(p => ({
    ...p, completed: p.id !== 'dawn_district', stageIndex: p.id === 'dawn_district' ? 2 : 3, ready: true,
  })) };
  assert.equal(firstShift(game).letters, 5);
  assert.doesNotMatch(render(game), /data-shift-finale/);
  game.supplyProjects.projects.find(p => p.id === 'dawn_district').completed = true;
  assert.match(render(structuredClone(game)), /data-shift-finale.*Саша/s);
  assert.equal(firstShift(game).finale, true);
});

test('a full grid, a full queue or missing funds cannot offer a paid site', () => {
  const game = city();
  const full = { ...game, decor: Array(47).fill({}) };
  assert.match(render(full), /Все клетки заняты.*К декору/s);
  const broke = { ...game, state: { ...game.state, credits: 0 } };
  assert.match(render(broke), /Не хватает.*К заданиям/s);
  const pending = ['warehouse', 'foundry'].map(type => ({ ...building(type), status: 'building',
    level: 0, target_level: 1, completes_at: new Date(now + 10000).toISOString() }));
  const queue = city([hq, mine, ...pending]);
  assert.match(render(queue), /Строители заняты/);
  for (const input of [full, broke, queue]) assert.doesNotMatch(render(input), /data-shift-build/);
  assert.match(render(game, true), /disabled="" data-shift-build/);
});
