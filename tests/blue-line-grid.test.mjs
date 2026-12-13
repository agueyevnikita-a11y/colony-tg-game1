import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { loadComponent } from './render-component.mjs';

const { CityGrid } = loadComponent('components/CityGrid.tsx');
const { blueLine } = loadComponent('lib/game/blue-line.ts');
const active = (type, x, y) => ({ id: type, type, status: 'active', level: 1, x, y });
const city = {
  buildings: [active('mine', 0, 0), active('habitat', 2, 1), active('foundry', 0, 1), active('deep_mine', 3, 3)],
  decor: [{ id: 'deck', type: 'road', x: 1, y: 0 }],
  catalog: [{ type: 'mine', name: 'Шахта' }, { type: 'habitat', name: 'Жилой модуль' }],
  gridSize: 4, productionNetwork: true, production: { jobs: [], currentParts: 0, partsCapacity: 20 },
  selectedId: 'foundry', onCell() {}, onFoundryQueue() {},
};
const picker = {
  plan: blueLine(city, 'mine', 'habitat'), mineId: 'mine', homeId: 'habitat',
  eligible: ['mine', 'habitat', 'deep_mine'], busy: false, onSelect() {},
};
const render = (props = {}) => renderToStaticMarkup(createElement(CityGrid, { ...city, blueLine: picker, ...props }));
const enabled = html => (html.match(/<button\b[^>]*>/g) ?? []).filter(tag => !tag.includes('disabled='));

test('the line highlights only the quoted sections and lets the player choose an eligible mine or home', () => {
  const html = render();
  assert.match(html, /data-blue-line-map="true"/);
  assert.match(html, /data-blue-line-end="mine"[^>]+aria-pressed="true"[^>]+aria-label="Шахта, уровень 1, А, выбранная шахта, 1:1"/);
  assert.match(html, /data-blue-line-end="home"[^>]+aria-pressed="true"[^>]+aria-label="Жилой модуль, уровень 1, Б, выбранный дом, 3:2"/);
  assert.match(html, /data-blue-line-site="deep_mine"[^>]+aria-pressed="false"[^>]+Выбрать шахту/);
  assert.equal(enabled(html).length, 3);
  assert.ok(enabled(html).every(tag => tag.includes('data-blue-line-site=')));
  assert.match(html, /class="blueLineOverlay" viewBox="0 0 400 400"/);
  assert.equal(html.match(/data-blue-line-section="new"/g)?.length, 1);
  assert.equal(html.match(/class="blueLineGap"/g)?.length, 1);
  assert.equal(html.match(/data-blue-line-section="existing"/g)?.length, 1);
  assert.match(html, /Готовая секция настила, 2:1/);
  assert.match(html, /Новая секция настила/);
  assert.match(html, /Свободная клетка/);
  assert.doesNotMatch(html, /cityProductionOverlay|cityFoundryStatus|data-production-open-queue|Выбрать постройку/);
});

test('blocked routes keep both pins, pending requests disable the entire map and adjacent buildings need no sections', () => {
  const blocked = render({ blueLine: { ...picker, plan: null } });
  assert.equal(blocked.match(/class="blueLinePin"/g)?.length, 2);
  assert.doesNotMatch(blocked, /blueLineOverlay|data-blue-line-section/);
  assert.equal(enabled(blocked).length, 3);
  assert.equal(enabled(render({ blueLine: { ...picker, busy: true } })).length, 0);
  const close = { ...city, buildings: [active('mine', 0, 0), active('habitat', 0, 1)] };
  const joined = render({ ...close, blueLine: { ...picker, plan: blueLine(close, 'mine', 'habitat') } });
  assert.match(joined, /blueLineOverlay/);
  assert.doesNotMatch(joined, /blueLineGap|data-blue-line-section/);
});

test('leaving the planner restores production and normal map actions, and a guest view never shows the preview', () => {
  const normal = render({ blueLine: undefined });
  assert.match(normal, /data-production-open-queue/);
  assert.match(normal, /Выбрать постройку или декор/);
  assert.doesNotMatch(normal, /data-blue-line|blueLineOverlay/);
  assert.doesNotMatch(render({ compact: true, onCell: undefined }), /data-blue-line|blueLineOverlay/);
});
