import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TUTORIAL_STEPS } from '../lib/game/tutorial.ts';
import { loadComponent } from './render-component.mjs';

const { ColonyGuide } = loadComponent('components/ColonyGuide.tsx');

function renderStep(step, { ore, rate = 120, mine = 'active', credits = 500, parts = 100, cap = 3500, held = 0, ready = false }) {
  const html = renderToStaticMarkup(createElement(ColonyGuide, {
    tutorial: { step, current: { ...TUTORIAL_STEPS[step], conditionMet: ready } },
    buildings: [
      { type: 'mine', level: 1, status: mine },
      { type: 'warehouse', level: 1, status: 'active' },
      { type: 'hq', level: 1, status: 'active' },
    ],
    development: { resources: { ore, parts, credits }, oreRate: rate, caps: { ore: cap }, escrow: { ore: held } },
    busy: false,
  }));
  const main = html.match(/<div class="colonyGuideActions"><button[^>]*>([^<]+)/);
  assert.ok(main, 'the lesson should always have a visible action');
  return { html, button: main[1] };
}

test('spending ore early sends players to mining until the foundry, hub or HQ is affordable', () => {
  for (const [step, cost] of [[1, 180], [3, 220], [5, 400]]) {
    const short = renderStep(step, { ore: cost - 60 });
    assert.equal(short.button, 'К добыче');
    assert.match(short.html, /руды хватит примерно через 30 мин\./);
    assert.ok(short.html.includes('появится кнопка «' + TUTORIAL_STEPS[step].actionLabel + '»'));
    const enough = renderStep(step, { ore: cost });
    assert.equal(enough.button, TUTORIAL_STEPS[step].actionLabel);
    assert.doesNotMatch(enough.html, /К добыче|примерно через/);
  }
});

test('the tutorial avoids impossible mining estimates when the mine or warehouse is unavailable', () => {
  const upgrading = renderStep(1, { ore: 120, mine: 'upgrading', rate: 0 });
  assert.match(upgrading.html, /после завершения работ в шахте/);
  const reserved = renderStep(3, { ore: 120, cap: 300, held: 100 });
  assert.equal(reserved.button, 'К моим продажам');
  const limited = renderStep(5, { ore: 200, cap: 300 });
  assert.equal(limited.button, 'Проверить склад');
  for (const state of [upgrading, reserved, limited]) assert.doesNotMatch(state.html, /примерно через/);
});

test('a shortage never hides an earned reward or displaces a parts or credit action', () => {
  assert.equal(renderStep(3, { ore: 0, parts: 0 }).button, 'К цехам');
  assert.equal(renderStep(1, { ore: 0, credits: 0 }).button, 'К заданиям');
  assert.equal(renderStep(3, { ore: 0, ready: true }).button, 'Забрать награду');
  assert.equal(renderStep(4, { ore: 3500, ready: true }).button, 'Забрать награду');
});

test('after xenology, suggestions respect enabled modes without replacing an explicit goal', () => {
  const { RESEARCH_TREE } = loadComponent('lib/game/research.ts');
  function guide(expeditionsEnabled, plannedResearchKey, completed = ['basic_theory']) {
    return renderToStaticMarkup(createElement(ColonyGuide, {
      tutorial: { step: 6, completed: true },
      buildings: [{ type: 'hq', level: 3, status: 'active' }, { type: 'research_lab', level: 2, status: 'active' }],
      research: { completed, catalog: RESEARCH_TREE, labStatus: 'active', labLevel: 2 },
      development: { resources: { ore: 500, parts: 100, credits: 2500, science: 70 }, scienceRate: 20, expeditionsEnabled },
      plannedResearchKey, busy: false,
    }));
  }
  assert.match(guide(true), /Экспедиционные протоколы/);
  assert.match(guide(false), /Адаптивная добыча.*науки хватит примерно через 4 ч. 27 мин./);
  assert.match(guide(false, 'solar_lattice'), /Энергетическая решётка/);
  assert.doesNotMatch(guide(false, null, ['basic_theory', 'expedition_protocols']), /Построй центр экспедиций/);
});
