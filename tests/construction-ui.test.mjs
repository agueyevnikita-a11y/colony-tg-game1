import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { loadComponent } from './render-component.mjs';
import { constructionQueue } from '../lib/game/construction.ts';
import { BUILDINGS } from '../lib/game/config.ts';

const { BuildingCatalog } = loadComponent('components/BuildingCatalog.tsx');
const { ConstructionStatus } = loadComponent('components/ConstructionStatus.tsx');
const { BuildingUpgradePreview } = loadComponent('components/BuildingUpgradePreview.tsx');
const render = (component, props) => renderToStaticMarkup(React.createElement(component, props));
const pending = [{ type: 'mine', status: 'building' }, { type: 'solar', status: 'upgrading' }];
const stock = { credits: 5000, ore: 5000, parts: 5000 };
const noop = () => {};

// Pick the card that a tap would open before rendering its native dialog.
function buildingDialog(t, type, props = {}) {
  const pick = t.mock.method(React, 'useState', () => [type, noop], { times: 1 });
  const html = render(BuildingCatalog, {
    catalog: [{ type, ...BUILDINGS[type] }], category: 'resources', buildings: [], hqLevel: 3,
    freeCells: 2, resources: stock, busy: false, onProduction: noop, onRefresh: noop, onOpenMap: noop,
    ...props,
  });
  pick.mock.restore();
  return html.split('<dialog')[1];
}

test('construction and upgrades use one queue, including when premium expires with three jobs', () => {
  const active = { type: 'hq', status: 'active' };
  assert.deepEqual(constructionQueue([...pending, active], false), { count: 2, limit: 2, full: true });
  assert.deepEqual(constructionQueue(pending, true), { count: 2, limit: 3, full: false });
  const three = [...pending, pending[0]];
  assert.equal(constructionQueue(three, true).full, true);
  assert.equal(constructionQueue(three, false).full, true);
});

test('a full queue offers a check, and a free slot offers location selection before charging', t => {
  const blocked = buildingDialog(t, 'mine', { buildings: pending });
  assert.match(blocked, /data-building-place[^>]*disabled/);
  assert.match(blocked, /Очередь заполнена.*2\/2/);
  assert.match(blocked, /Проверить очередь/);
  const ready = buildingDialog(t, 'mine', { buildings: pending, resources: { ...stock, premium: true }, suggestedLocation: '3:2' });
  assert.doesNotMatch(ready, /data-building-place[^>]*disabled/);
  assert.match(ready, /К клетке 3:2/);
  assert.match(ready, /после нажатия «Построить здесь»/);
});

test('shortages and occupied cells block placement with a recovery action', t => {
  const short = buildingDialog(t, 'trade_hub', { resources: { ...stock, parts: 5 } });
  assert.match(short, /data-building-place[^>]*disabled/);
  assert.match(short, /15 деталей/);
  assert.match(short, /К производству деталей/);
  const full = buildingDialog(t, 'foundry', { freeCells: 0 });
  assert.match(full, /data-building-place[^>]*disabled/);
  assert.match(full, /Нет свободных клеток/);
  assert.match(full, /Открыть карту/);
  assert.match(full, /Расширение карты · база ур. 5/);
});

test('research and base requirements have independent actions', t => {
  const gated = buildingDialog(t, 'deep_mine', { hqLevel: 1, catalog: [
    { type: 'deep_mine', ...BUILDINGS.deep_mine, unlockedByResearch: false, researchRequirementName: 'Глубокое бурение' },
  ] });
  assert.doesNotMatch(gated, /data-building-place/);
  assert.match(gated, /К улучшению базы/);
  assert.match(gated, /Глубокое бурение/);
  assert.match(gated, /План исследования/);
});

test('an unfinished building with an elapsed or unavailable deadline offers a server check', t => {
  const now = Date.parse('2030-01-01T01:00:00Z');
  t.mock.method(Date, 'now', () => now);
  const status = (end, status = 'upgrading') => render(ConstructionStatus, { busy: false, onRefresh: noop,
    building: { status, updated_at: new Date(now - 30000).toISOString(), completes_at: end } });
  assert.equal(status(null, 'active'), '');
  assert.match(status(null), /Проверить готовность/);
  assert.match(status(new Date(now).toISOString()), /Проверить готовность/);
  const running = status(new Date(now + 30000).toISOString(), 'building');
  assert.match(running, /aria-valuenow="50"/);
  assert.match(running, /30 сек\./);
  assert.doesNotMatch(running, /Проверить готовность/);
});

test('only changed values take priority in the upgrade preview', () => {
  const [visible, details] = render(BuildingUpgradePreview, { preview: { currentLevel: 1, targetLevel: 2, metrics: [
    { key: 'grid', label: 'Территория', before: '6×6', after: '6×6' },
    { key: 'rating', label: 'Рейтинг города', before: '1000', after: '4000' },
  ] } }).split('<details');
  assert.match(visible, /Рейтинг города/);
  assert.doesNotMatch(visible, /Территория/);
  assert.match(details, /Территория/);
});
