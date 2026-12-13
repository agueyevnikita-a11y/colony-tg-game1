import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { loadComponent } from './render-component.mjs';

const { firstBlueLine, BlueLinePlanner } = loadComponent('components/BlueLinePlanner.tsx');
const site = (type, x, y) => ({ id: type, type, status: 'active', level: 1, x, y });
const city = () => ({
  gridSize: 5, buildings: [site('mine', 0, 0), site('deep_mine', 0, 3), site('habitat', 4, 3)],
  decor: [{ type: 'road', x: 2, y: 3 }], state: { hq_level: 4, credits: 130 },
});
const render = (game, props = {}) => renderToStaticMarkup(createElement(BlueLinePlanner, {
  game, busy: false, start: firstBlueLine(game), story: false, onAction: assert.fail,
  onConfirm: assert.fail, onClose: assert.fail, onRefresh: assert.fail, ...props,
}, preview => preview ? 'preview' : 'regular map'));

test('planner opens the cheapest available pair and prices only the missing panels with diminishing comfort', () => {
  const game = city();
  const choice = firstBlueLine(game);
  assert.equal(choice.mineId, 'deep_mine');
  assert.equal(choice.plan.cost, 100);
  const html = render(game);
  assert.match(html, /Готовые · 1.*Комфорт 4 → 6.*Проложить за 100 кредитов.*после оплаты · 30 кр/);
  assert.match(render(game, { busy: true }), /disabled=""[^>]*data-blue-line-confirm/);
  assert.equal(render(game, { start: null }), 'regular map');
  game.buildings.pop();
  assert.equal(firstBlueLine(game), null);
});

test('reopening a connection never suggests a second purchase or reveals the ending early', () => {
  const game = city();
  game.decor.push({ type: 'road', x: 1, y: 3 }, { type: 'road', x: 3, y: 3 });
  assert.match(render(game), /Платить не нужно/);
  assert.doesNotMatch(render(game), /чайник|data-blue-line-confirm/);
  assert.match(render(game, { story: true }), /чайник/);
  game.buildings[2].x = 0;
  game.buildings[2].y = 1;
  assert.match(render(game), /Дом рядом.*Настил не нужен/);
  assert.doesNotMatch(render(game), /data-blue-line-confirm/);
});

test('a change at equal cost needs a fresh review while a balance update alone keeps the quote', () => {
  const game = city();
  const start = firstBlueLine(game);
  game.state.credits = 99;
  game.buildings.push(site('trade_hub', 1, 0));
  assert.match(render(game, { start }), /Не хватает 1 кр.*К контрактам/);
  assert.doesNotMatch(render(game, { start }), /data-blue-line-confirm/);
  game.state.credits = 100;
  assert.match(render(game, { start }), /data-blue-line-confirm/);
  game.decor[0].x = 1;
  assert.equal(firstBlueLine(game).plan.cost, start.plan.cost);
  assert.match(render(game, { start }), /Проверить новую смету/);
  assert.doesNotMatch(render(game, { start }), /data-blue-line-confirm/);
});

test('blocked, full or removed sites offer a way out without a purchase', () => {
  const game = city(), start = firstBlueLine(game);
  for (let y = 0; y < game.gridSize; y++) game.decor.push({ type: 'lamp', x: 3, y });
  assert.match(render(game), /Проход перекрыт.*К зданиям.*К декору/);
  for (let y = 0; y < game.gridSize; y++) for (let x = 0; x < game.gridSize; x++) {
    if (![...game.buildings, ...game.decor].some(s => s.x === x && s.y === y)) game.decor.push({ type: 'tree', x, y });
  }
  assert.match(render(game), /Все клетки заняты.*К базе/);
  assert.doesNotMatch(render(game), /data-blue-line-confirm/);
  game.buildings.pop();
  assert.match(render(game, { start }), /Здание больше недоступно.*Отмена|Отмена.*Здание больше недоступно/);
  assert.doesNotMatch(render(game, { start }), /data-blue-line-confirm/);
});
