import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { loadComponent } from './render-component.mjs';

const { signalPlan } = loadComponent('lib/game/signal-plan.ts');
const { RESEARCH_TREE } = loadComponent('lib/game/research.ts');
const { FlightBudget } = loadComponent('components/FlightBudget.tsx');

function flight({ level = 2, base = 'active', center, active, done = ['basic_theory', 'extraction_ai'], pinnedKey, progress } = {}) {
  const buildings = [{ type: 'hq', level, status: base }];
  if (center) buildings.push({ type: 'expedition_center', status: center });
  const research = { completed: done, active: active ? { research_key: active } : null,
    catalog: RESEARCH_TREE, labStatus: 'active' };
  return signalPlan({ buildings, research, pinnedKey,
    development: { expeditions: { runs: [] }, ...progress }, now: Date.now() });
}

test('the first survey budget excludes paid construction, study and retained permissions', () => {
  const before = flight();
  assert.equal(before.expenses.credits, 2800);
  assert.deepEqual(before.expenses.steps.map(row => row.cost.parts), [180, undefined, 180, undefined]);
  assert.equal(before.expenses.steps.at(-1).cost.energy, 150);
  const during = flight({ base: 'upgrading' });
  assert.equal(during.expenses.credits, 2000);
  assert.equal(during.workshopGoal.name, 'Центр экспедиций');
  const protocols = flight({ level: 3 });
  assert.equal(protocols.contractGoal.name, 'Экспедиционные протоколы');
  assert.equal(protocols.expenses.steps[0].cost.science, 90);
  assert.equal(protocols.workshopGoal.name, 'Центр экспедиций');
  for (const extra of [{ active: 'expedition_protocols' }, { progress: { expeditionsUnlocked: true } }]) {
    const plan = flight({ level: 3, ...extra });
    assert.equal(plan.expenses.credits, 1200);
    assert.equal(plan.expenses.steps[0].label, 'Центр экспедиций');
  }
  assert.equal(flight({ level: 3, center: 'building', progress: { expeditionsUnlocked: true } }).expenses, undefined);
});

test('parallel orders never override a separate plan or a flight already in progress', () => {
  const input = { done: ['basic_theory'], active: 'extraction_ai', pinnedKey: 'extraction_ai' };
  assert.equal(flight(input).workshopGoal.name, 'База уровня 3');
  assert.equal(flight({ ...input, pinnedKey: 'solar_lattice' }).expenses, undefined);
  for (const progress of [{ expeditionsEnabled: false }, { flightsCompleted: 1 },
    { expeditions: { runs: [{ status: 'event' }] } }, { flightsStarted: 1 }]) {
    assert.equal(flight({ progress }).expenses, undefined);
  }
  assert.equal(flight({ active: 'solar_lattice' }).expenses, undefined);
});

test('pending quest rewards never count as stock and the smelting shortcut needs enough fuel and ore', () => {
  const plan = flight({ level: 3 }).expenses;
  function show(credits, energy) {
    return renderToStaticMarkup(createElement(FlightBudget, {
      plan, stock: { ore: 425, energy }, credits, offers: [{ period: 'weekly', credits: 2400 }],
      parallel: { ore: 425, energy: 200, parts: 175, seconds: 1500 }, goal: 'Центр экспедиций',
      busy: false, onAction: assert.fail,
    })).replace(/<[^>]+>/g, ' ').replace(/\s+/gu, ' ');
  }
  assert.match(show(244, 200), /175 деталей.*Неделя.*2 400.*Ещё 1 756 кр.*Осталось заплатить 2 000/);
  assert.doesNotMatch(show(2000, 199), /Неделя|Рассчитать плавку/);
});
