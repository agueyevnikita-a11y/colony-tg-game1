import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { loadComponent } from './render-component.mjs';

const { minePayback } = loadComponent('lib/game/mine-payback.ts');
const { MinePayback } = loadComponent('components/MinePayback.tsx');
const { createTutorialDemo } = loadComponent('scripts/demo/tutorial-demo.js');
const { calculateResearchIncome } = loadComponent('lib/game/research-income.ts');
const render = game => renderToStaticMarkup(createElement(MinePayback, { game })).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const b = (type, level = 1, status = 'active') => ({ id: type, type, status, level, x: type === 'foundry' ? 1 : 0, y: 2 });
function graduate() {
  return {
    state: { premium: false, ore: 671, credits: 1774, parts: 0, energy: 300, hq_level: 2 },
    buildings: [b('hq', 2), b('mine'), b('foundry')], research: { completed: [] }, activeJobs: [],
    caps: { ore: 3500, parts: 1400 }, escrow: { ore: 0, parts: 0 }, offlineCapHours: 8,
  };
}

test('second mine estimates the extra mine alone, including construction time, without changing the city', () => {
  const game = createTutorialDemo().getState();
  const copy = structuredClone(game);
  const quote = minePayback(game);
  assert.deepEqual([quote.before, quote.after, quote.repaySeconds], [120, 240, 3615]);
  assert.match(render(game), /120 → 240\/ч.*120 руды.*1 ч\. 15 сек\..*600 кр\./);
  assert.deepEqual(game, copy);
});

test('premium and technology use live fractional rates, not rounded snapshot production', () => {
  const game = graduate();
  game.state.premium = true;
  game.research.completed = ['extraction_ai'];
  game.buildings[1].level = 2;
  game.buildings[1].production = { resource: 'ore', perHour: 186 };
  const quote = minePayback(game);
  assert.ok(Math.abs(quote.before - 195.489) < 1e-8);
  assert.ok(Math.abs(quote.added - 134.82) < 1e-8);
  const output = seconds => calculateResearchIncome({
    from: 0, to: seconds * 1000, premium: true,
    buildings: [{ ...b('mine', 0, 'building'), target_level: 1, completes_at: 15000 }],
    research: [{ key: 'extraction_ai', completedAt: 0 }],
  }).ore;
  assert.ok(output(quote.repaySeconds - 1) < quote.oreCost && output(quote.repaySeconds) >= quote.oreCost);
  assert.match(render(game), /195,49 → 330,31\/ч.*134,82/);
});

test('ore for the lab includes the neighbouring foundry and the first mine continues during construction', () => {
  const game = graduate();
  const target = minePayback(game).comparison;
  assert.equal(target.ore, 655);
  assert.equal(target.currentSeconds, 0);
  assert.equal(target.newSeconds, 1568);
  assert.match(render(game), /исследовательский центр и плавку.*уже есть.*26 мин\. 8 сек\./);
  game.activeJobs = [{ building_id: 'foundry', parts_reward: 35, completes_at: '2030-01-01T00:00:00Z' }];
  const funded = minePayback(game).comparison;
  assert.equal(funded.ore, 570);
  assert.equal(funded.newSeconds, 293);
  game.state.passive_carry = { ore: 0.5 };
  assert.equal(minePayback(game).comparison.newSeconds, 285);
});

test('the HQ3 reserve shows a credit shortfall even if ore comes in faster', () => {
  const game = graduate();
  game.buildings.push(b('research_lab'));
  Object.assign(game.state, { credits: '821', ore: '624', parts: 20 });
  game.research.completed = ['basic_theory', 'extraction_ai'];
  const quote = minePayback(game);
  assert.equal(quote.comparison.ore, 1425);
  assert.ok(quote.comparison.newSeconds < quote.comparison.currentSeconds);
  assert.equal(quote.creditGap, 79);
  assert.match(render(game), /721 кр\. На базу ур\. 3 не хватит 79 кр\./);
  game.buildings[0].status = 'upgrading';
  assert.equal(minePayback(game).comparison, null);
  assert.equal(minePayback(game).creditGap, 0);
});

test('storage counts escrow and ore spent on placement, and projections respect the offline horizon', () => {
  const game = graduate();
  game.caps.ore = 2000;
  game.escrow.ore = 1300;
  const quote = minePayback(game);
  assert.equal(quote.free, 149);
  assert.equal(quote.extraSpace, 92);
  assert.match(render(game), /если освободить склад.*149 ед\..*92 ед\./);
  game.escrow.ore = 1400;
  assert.equal(minePayback(game).comparison, null);
  game.escrow.ore = 0;
  game.offlineCapHours = 0.4;
  assert.equal(minePayback(game).comparison, null);
});

test('no quote for an unavailable placement, another mine, or an incomplete snapshot', () => {
  const game = graduate();
  for (const patch of [
    { buildings: [] }, { buildings: [...game.buildings, b('mine', 0, 'building')] },
    { buildings: [b('mine', 1, 'upgrading')] },
    { buildings: [...game.buildings, b('warehouse', 0, 'building'), b('solar', 1, 'upgrading')] },
    { state: { ore: 119, credits: 200 } }, { state: { ore: 120, credits: 99 } },
    { caps: undefined }, { research: {} }, { escrow: { ore: 'unknown' } },
  ]) assert.equal(render({ ...game, ...patch }), '');
});
