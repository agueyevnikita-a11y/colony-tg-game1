import assert from 'node:assert/strict';
import test from 'node:test';
import { act, createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { loadComponent } from './render-component.mjs';
import ui from '../scripts/demo/mini-ui.cjs';

const { ShiftReport, useShiftReport } = loadComponent('components/ShiftReport.tsx');
const { ColonyGuide } = loadComponent('components/ColonyGuide.tsx');
const { signalPlan } = loadComponent('lib/game/signal-plan.ts');
const { alloyPlan } = loadComponent('lib/game/lab-budget.ts');
const { RESEARCH_TREE } = loadComponent('lib/game/research.ts');
const { HQ_UPGRADES } = loadComponent('lib/game/config.ts');
const receipt = {
  id: '2026-12-13T04:30:00Z', seconds: 36000, incomeSeconds: 28800,
  gains: { ore: 960, energy: 800, science: 158, parts: 35, credits: 0 },
  completedBuildings: ['mine', 'mine'], completedResearch: ['basic_theory'], blockedParts: 35,
};
const text = html => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const render = (component, props) => renderToStaticMarkup(createElement(component, props));
const basic = ['basic_theory'];
const mined = [...basic, 'extraction_ai'];
const readyCity = { energy: 800, ore: 974, credits: 874, science: 159, parts: 60 };
const job = { id: 'paid', building_id: 'oven', parts_reward: 35, completes_at: '2099-12-15T03:00:00Z' };

function view({ completed = basic, hq = 2, resources = {}, jobs = [], pinnedKey, partsCapacity = 800 } = {}) {
  const buildings = [
    { type: 'hq', level: hq, status: 'active', nextUpgrade: HQ_UPGRADES[hq + 1] },
    { type: 'research_lab', status: 'active', level: 1 }, { id: 'trade', type: 'trade_hub', status: 'active' },
    { id: 'mine', type: 'mine', level: 1, status: 'active', x: 0, y: 2 },
    { id: 'oven', type: 'foundry', level: 1, status: 'active', x: 1, y: 2 },
  ];
  const research = { completed, catalog: RESEARCH_TREE, active: null, labLevel: 1, labStatus: 'active' };
  const development = {
    resources: { ...readyCity, ...resources }, scienceRate: 19.8, oreRate: 120, offlineCapHours: 8,
    caps: { parts: partsCapacity }, jobs, expeditions: { runs: [] }, expeditionsEnabled: true,
  };
  const { workshopGoal } = signalPlan({ buildings, research, development, pinnedKey, now: Date.now() });
  const required = workshopGoal?.cost.parts;
  if (required) development.storyBatch = alloyPlan({ buildings, resources: development.resources, jobs, partsCapacity }, required)?.order;
  const html = render(ColonyGuide, { tutorial: { step: 6, completed: true }, buildings, research, development,
    plannedResearchKey: pinnedKey, busy: false });
  return { main: text(html.split('class="gameDetails signalJournal"')[0]),
    primary: text(html.match(/<button[^>]*colonyNextStepAction[^>]*>(.*?)<\/button>/s)?.[1] ?? '').trim() };
}

test('the morning receipt names actual completions, capped hours and stock kept in workshops separately', () => {
  const full = text(render(ShiftReport, { report: receipt, onDismiss() {}, onProduction() {} }));
  assert.match(full, /Отчёт смены за 10 ч.*уже зачислены.*Руда \+960.*Детали \+35/);
  assert.match(full, /Шахта × 2.*Прикладная ксенология.*учтено 8 ч.*ждут выдачи.*35.*Проверить выдачу/);
  assert.doesNotMatch(full, /Кредиты|Забрать|\+70/);
  const empty = { ...receipt, seconds: 28800, gains: {}, blockedParts: 0, completedBuildings: [], completedResearch: [] };
  const quiet = text(render(ShiftReport, { report: empty }));
  assert.match(quiet, /не поступали/);
  assert.doesNotMatch(quiet, /лимит|выдачу|зачислены/);
});

test('one evening order, then credits, then research. Do not send a player back to pay for a queued cycle', () => {
  const short = { parts: 25, science: 1 };
  const evening = view({ resources: short });
  assert.equal(evening.primary, 'К цехам');
  assert.match(evening.main, /1 цикл.*85 руды и 40 энергии/);
  assert.equal(view({ resources: short, jobs: [job] }).primary, 'К контрактам');
  assert.equal(view({ resources: { ...short, credits: 1200 }, jobs: [job] }).primary, 'К очереди');
  assert.equal(view({ resources: short, partsCapacity: 32 }).primary, 'Проверить склад');
  assert.equal(view().primary, 'К контрактам');
  const ready = view({ resources: { credits: 1200 } });
  assert.match(ready.main, /Науки, деталей и кредитов хватает/);
  assert.equal(ready.primary, 'К технологии');
  assert.doesNotMatch(view({ resources: { credits: 1200, science: 158 } }).main, /кредитов хватает/);
  assert.doesNotMatch(view({ pinnedKey: 'solar_lattice' }).main, /Проверка в шахте/);
});

test('mining opens preparation for the first flight and only unpaid parts go into its estimate', () => {
  const stock = { parts: 20, credits: 821, ore: 625 };
  const base = view({ completed: mined, resources: stock, pinnedKey: 'extraction_ai' });
  assert.equal(base.primary, 'К цехам');
  assert.match(base.main, /Подготовка к вылету · 1 из 3.*5 циклов.*1425 руды/);
  const queued = view({ completed: mined, resources: stock, jobs: [job] });
  assert.match(queued.main, /4 цикла.*1340 руды/);
  const upgraded = view({ completed: mined, hq: 3 });
  assert.match(upgraded.main, /Подготовка к вылету · 2 из 3.*Экспедиционные протоколы/);
  const protocols = view({ completed: [...mined, 'expedition_protocols'], hq: 3 });
  assert.match(protocols.main, /Подготовка к вылету · 3 из 3.*Построй центр экспедиций/);
});

const { window, document } = ui;
Object.assign(globalThis, { window, document, IS_REACT_ACT_ENVIRONMENT: true });
const { createRoot } = await import('react-dom/client');

test('polls retain a receipt, dismissals survive duplicates, account switches and new receipts are isolated', async t => {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  t.after(async () => { await act(() => root.unmount()); document.body.removeChild(host); });
  function Container({ owner, incoming }) {
    const { report, dismiss } = useShiftReport(owner, incoming);
    return report ? createElement(ShiftReport, { report, onDismiss: dismiss }) : null;
  }
  const update = (incoming, owner = 'a') => act(() => root.render(createElement(Container, { incoming, owner })));
  await update(receipt);
  await update(null);
  assert.match(host.textContent, /Отчёт смены/);
  await act(() => host.querySelector('.shiftDismiss').click());
  await update({ ...receipt });
  assert.equal(host.textContent, '');
  await update({ ...receipt, id: '2026-12-13T06:00:00Z', seconds: 5400, incomeSeconds: 5400 });
  await update(receipt);
  assert.match(host.textContent, /1 ч. 30 мин/);
  await update(null, 'b');
  assert.equal(host.textContent, '');
  await update(null);
  assert.equal(host.textContent, '');
});
