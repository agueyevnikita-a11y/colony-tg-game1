import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { loadComponent } from './render-component.mjs';

const { logisticsAfterFlight } = loadComponent('lib/game/logistics-plan.ts');
const { quoteExpeditionSettlement } = loadComponent('lib/game/expedition-quote.ts');
const { EXPEDITION_EVENTS } = loadComponent('lib/game/expeditions.ts');
const { ExpeditionsPanel } = loadComponent('components/ExpeditionsPanel.tsx');
const event = EXPEDITION_EVENTS.ancient_probe;
const supply = { available: true, logistics: null, lockReason: 'logistics' };
const resources = { ore: '409.98', credits: '157', parts: 30, energy: 30 };
const baseReward = { credits: 425, ore: 190 };
const caps = { ore: 3500, parts: 900 };
function preview(choice = {}, stock = resources, state = supply) {
  const quote = quoteExpeditionSettlement(baseReward, choice.reward ?? {}, choice.cost ?? {}, stock, caps);
  return logisticsAfterFlight(state, stock, quote, choice.cost);
}

test('probe decisions show the resources left after both base cargo and the cost of the selected choice', () => {
  const [memory, core] = event.choices;
  assert.deepEqual(preview(memory), {
    after: { credits: 582, ore: 599, parts: 30 }, missing: { credits: 218, ore: 1, parts: 90 },
  });
  assert.deepEqual(preview(core), {
    after: { credits: 1082, ore: 599, parts: 0 }, missing: { credits: 0, ore: 1, parts: 120 },
  });
  assert.deepEqual(preview({ cost: { credits: 157 }, reward: { parts: 110 } }).missing,
    { credits: 375, ore: 1, parts: 0 });
  assert.deepEqual(preview({}, { ore: 410, parts: 120, credits: 375 }).missing, { credits: 0, ore: 0, parts: 0 });
  assert.equal(preview(core, { ...resources, parts: 29 }), null);
  assert.equal(preview(memory, { ...resources, ore: 3500 }), null);
  for (const credits of [undefined, null, '', -1, false, NaN]) assert.equal(preview(memory, { ...resources, credits }), null);
  for (const state of [null, { available: false }, { ...supply, lockReason: 'hq' }, { ...supply, logistics: { status: 'building' } }]) {
    assert.equal(preview(memory, resources, state), null);
  }
});

test('the expedition panel previews each actionable exchange independently and hides it once the center exists', () => {
  const render = supplyProjects => renderToStaticMarkup(createElement(ExpeditionsPanel, {
    expeditions: { enabled: true, slots: 1, runs: [{ id: 'one', status: 'event', baseReward, event }] },
    supplyProjects, resources, capacities: caps, busy: false, featureEnabled: true, hqLevel: 3,
    onResolve: assert.fail, onRefresh: assert.fail,
  }));
  const forecasts = render(supply).split('data-logistics-forecast');
  assert.equal(forecasts.length, 3);
  assert.match(forecasts[1], /На складе после получения.*582.*не хватает.*218/);
  assert.match(forecasts[2], /На складе после получения.*не хватает.*120/);
  assert.doesNotMatch(render({ ...supply, logistics: { status: 'active' } }), /data-logistics-forecast/);
});
