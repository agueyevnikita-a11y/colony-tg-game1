import assert from 'node:assert/strict';
import test from 'node:test';
import { act, createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { loadComponent } from './render-component.mjs';
import ui from '../scripts/demo/mini-ui.cjs';

const { ResearchPanel } = loadComponent('components/ResearchPanel.tsx');
const { RESEARCH_TREE } = loadComponent('lib/game/research.ts');
const { BUILDINGS } = loadComponent('lib/game/config.ts');
const ready = { science: 9999, credits: 9999, parts: 9999, ore: 9999 };
const activeLab = { id: 'lab', type: 'research_lab', status: 'active', level: 4, x: 1, y: 1 };

function panel({ goal = 'deep_drilling', completed = [], active, lab = activeLab, hqLevel = 5, resources = ready, ...props } = {}) {
  const available = lab?.status === 'active';
  const catalog = RESEARCH_TREE.map(item => ({
    ...item, unlockedByHq: hqLevel >= item.unlockHq, unlockedByLab: available && lab.level >= item.labLevel,
    prereqsMet: item.prereqs.every(key => completed.includes(key)),
    status: completed.includes(item.key) ? 'completed' : item.key === active?.research_key ? 'researching' : 'locked',
  }));
  return createElement(ResearchPanel, {
    research: { enabled: available, labLevel: lab?.level ?? 0, labStatus: lab?.status ?? 'missing', active: active ?? null, catalog, completed },
    resources, hqLevel, plannedResearchKey: goal, focusResearchKey: goal, busy: false, scienceRate: 18, offlineCapHours: 8,
    onContracts() {}, onOpenFeature() {}, onProduction() {}, onStart() { assert.fail('A route or a plan cannot charge resources'); },
    ...props,
  });
}
const render = options => renderToStaticMarkup(panel(options));
const plan = html => html.match(/<section class="researchPlanner".*?<\/section>/s)[0];
const card = (html, key) => html.split('data-research-key="' + key + '"')[1].split('</article>')[0];

test('the goal picker covers the whole server catalog, including first-tier technologies', () => {
  for (const { key } of RESEARCH_TREE) {
    const html = render({ goal: key });
    assert.ok(html.includes('data-research-goal="' + key + '"'), key);
    assert.ok(html.includes('data-research-key="' + key + '"'), key);
  }
});

test('the plan charges only the first unstudied step and exposes its price and duration before the action', () => {
  const html = render({ goal: 'industrial_casting' });
  assert.match(plan(html), /data-step-research="basic_theory".*Стоимость запуска.*20.*300.*5 мин\..*data-start-research="basic_theory"/s);
  assert.match(card(html, 'industrial_casting'), /Сначала «Прикладная ксенология»/);
  const mid = render({ goal: 'industrial_casting', completed: ['basic_theory', 'thermal_recovery'] });
  assert.match(plan(mid), /data-start-research="extraction_ai"/);
  assert.doesNotMatch(card(mid, 'industrial_casting'), /data-start-research/);
  assert.match(card(mid, 'industrial_casting'), /Сначала «Адаптивная добыча»/);
  assert.match(plan(render({ busy: true })), /data-start-research="basic_theory"[^>]*disabled/);
});

test('missing funds lead to contracts and production without offering a paid launch', () => {
  const html = render({ goal: 'extraction_ai', completed: ['basic_theory'], resources: { ...ready, credits: 0, parts: 0 } });
  for (const view of [plan(html), card(html, 'extraction_ai')]) {
    assert.match(view, /Кредиты за контракты/);
    assert.match(view, /К производству деталей/);
    assert.doesNotMatch(view, /data-start-research/);
  }
});

test('a missing laboratory shows the actual construction budget and respects the colony level gate', () => {
  const early = plan(render({ lab: null, hqLevel: 1 }));
  assert.match(early, /К улучшению центра колонии/);
  assert.doesNotMatch(early, /Выбрать место|data-start-research/);
  const eligible = plan(render({ lab: null, hqLevel: 2, resources: {} }));
  assert.match(eligible, /Стоимость постройки центра/);
  for (const amount of Object.values(BUILDINGS.research_lab.baseBuildCost)) assert.ok(eligible.includes(String(amount)));
  assert.match(eligible, /К производству деталей/);
  assert.doesNotMatch(eligible, /data-start-research/);
  assert.match(plan(render({ lab: { ...activeLab, status: 'building' } })), /Проверить готовность центра/);
});

test('already paid research stays protected during work, after expiry and on a malformed timer', () => {
  for (const [completes_at, expected] of [['2099-01-01', 'К текущему исследованию'], ['2020-01-01', 'Проверить результат'], ['invalid', 'Обновить данные']]) {
    const html = render({ active: { research_key: 'basic_theory', started_at: '2019-01-01', completes_at } });
    assert.ok(plan(html).includes(expected));
    assert.doesNotMatch(html, /data-start-research|NaN/);
  }
});

test('a studied route points to the missing prerequisite, respects legacy access, then checks the expedition center', () => {
  const opts = { goal: 'deep_navigation', completed: ['basic_theory', 'deep_navigation'], productionBuildings: [] };
  const closed = render({ ...opts, expeditionsUnlocked: false });
  for (const view of [plan(closed), card(closed, opts.goal)]) {
    assert.match(view, /К технологии «Экспедиционные протоколы»/);
    assert.doesNotMatch(view, /К маршрутам экспедиций/);
  }
  const access = { ...opts, expeditionsUnlocked: true };
  assert.match(plan(render(access)), /Выбрать место для центра экспедиций/);
  const center = { ...activeLab, type: 'expedition_center' };
  assert.match(plan(render({ ...access, productionBuildings: [{ ...center, status: 'building' }] })), /Проверить готовность центра/);
  assert.match(plan(render({ ...access, productionBuildings: [center] })), /К маршрутам экспедиций/);
});

test('precision casting compares inputs when both recipes produce the same quantity', () => {
  const key = 'precision_casting';
  const html = render({ goal: key, completed: ['basic_theory', 'thermal_recovery', key],
    productionBuildings: [{ ...activeLab, type: 'foundry', level: 1 }] });
  const result = card(html, key);
  assert.match(result, /Руда 100 → 70 · энергия 40 → 90/);
  assert.doesNotMatch(result, /38 → 38/);
  assert.equal(result.match(/Открыть рецепт в цехе/g)?.length, 1);
});

const { window, document } = ui;
Object.assign(globalThis, {
  window, document, HTMLDetailsElement: window.HTMLDetailsElement, IS_REACT_ACT_ENVIRONMENT: true,
  ResizeObserver: class { observe() {} disconnect() {} },
  requestAnimationFrame: window.requestAnimationFrame, cancelAnimationFrame: window.cancelAnimationFrame,
});
const { createRoot } = await import('react-dom/client');

for (const source of ['.researchPlanner', '.researchFoundation']) {
  test(`launch from ${source} focuses the timer once, then shows the confirmed bonus instead of a stale launch notice`, async t => {
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    t.after(async () => {
      await act(() => root.unmount());
      document.body.removeChild(host);
    });
    const starts = [], visits = [];
    const active = { research_key: 'basic_theory', started_at: '2020-01-01', completes_at: '2099-01-01' };
    const view = state => panel({
      focusResearchKey: null,
      onStart: async key => { starts.push(key); },
      onInspectResearch: key => visits.push(key),
      ...state,
    });
    await act(() => root.render(view({})));
    const start = host.querySelector(source).querySelector('[data-start-research="basic_theory"]');
    await act(async () => { start.click(); start.click(); });
    assert.deepEqual(starts, ['basic_theory']);
    await act(() => root.render(view({ active })));
    assert.ok(document.activeElement === host.querySelector('.researchCurrent'));
    const toggle = host.querySelector('.researchPlanToggle');
    toggle.focus();
    await act(() => root.render(view({ active: { ...active } })));
    assert.ok(document.activeElement === toggle, 'background refresh must not steal focus');
    await act(() => root.render(view({ completed: ['basic_theory'] })));
    assert.doesNotMatch(host.textContent, /началось/);
    const result = host.querySelector('.researchResult');
    assert.match(result.querySelector('[role="status"]').textContent, /Изучено «Прикладная ксенология».*\+10%/);
    await act(() => result.querySelector('button').click());
    assert.deepEqual(visits, ['basic_theory']);
    assert.deepEqual(starts, ['basic_theory']);
    assert.equal(host.querySelector('[data-start-research="basic_theory"]'), null);
  });
}
