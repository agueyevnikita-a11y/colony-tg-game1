import assert from 'node:assert/strict';
import test from 'node:test';
import { loadComponent } from './render-component.mjs';

const { blueLineSites, blueLine, confirmBlueLine, sameBlueLine } = loadComponent('lib/game/blue-line.ts');
const { DECOR_CATALOG } = loadComponent('lib/game/decor.ts');
const p = (x, y) => ({ x, y });
const road = (x, y) => ({ x, y, type: 'road' });
const site = (type, x, y, id = type) => ({ type, id, x, y, status: 'active', level: 1 });
const city = (x = 4, y = 0) => ({ gridSize: 6, buildings: [site('mine', 0, 0), site('habitat', x, y)], decor: [] });
const plan = board => blueLine(board, 'mine', 'habitat');

test('only occupied, commissioned sites qualify, including deep mines during an upgrade', () => {
  const board = city();
  board.buildings.push({ ...site('deep_mine', 0, 1), status: 'upgrading', level: '2' },
    { ...site('mine', 0, 2, 'empty'), level: 0 }, { ...site('habitat', 2, 1, 'new'), status: 'building' },
    site('warehouse', 3, 1));
  assert.deepEqual(blueLineSites(board), { mines: [board.buildings[0], board.buildings[2]], homes: [board.buildings[1]] });
  assert.ok(blueLine(board, 'deep_mine', 'habitat'));
  for (const [from, to] of [['mine', 'new'], ['empty', 'habitat'], ['mine', 'mine'], ['warehouse', 'habitat'],
    ['habitat', 'mine'], ['other', 'habitat']]) assert.equal(blueLine(board, from, to), null);
});

test('a longer detour with fewer new panels wins, and a cost tie uses the shorter route', () => {
  const board = city();
  board.decor = [road(0, 1), road(1, 1), road(3, 1), road(4, 1)];
  const before = structuredClone(board);
  const quote = plan(board);
  assert.deepEqual(quote.path, [p(0, 1), p(1, 1), p(2, 1), p(3, 1), p(4, 1)]);
  assert.deepEqual(quote.missing, [p(2, 1)]);
  assert.equal(quote.cost, DECOR_CATALOG.road.credits);
  assert.deepEqual(before, board);
  board.decor.reverse();
  board.buildings.reverse();
  assert.deepEqual(plan(board), quote);
  board.decor.push(road(1, 0), road(3, 0));
  assert.deepEqual(plan(board).path, [p(1, 0), p(2, 0), p(3, 0)]);
});

test('building sites and other decorations block the route, including on a full grid', () => {
  const board = city(2, 0);
  board.gridSize = 3;
  board.buildings.push({ ...site('warehouse', 1, 0), status: 'building', level: 0 });
  assert.deepEqual(plan(board).missing, [p(0, 1), p(1, 1), p(2, 1)]);
  board.decor = [0, 1, 2].map(x => ({ ...p(x, 2), type: 'lamp' }));
  board.decor.push(road(0, 1), road(1, 1), road(2, 1));
  assert.equal(plan(board).cost, 0);
  board.decor[4].type = 'park';
  assert.equal(plan(board), null);
  const adjacent = plan(city(1));
  assert.deepEqual([adjacent.path, adjacent.missing, adjacent.cost], [[], [], 0]);
  assert.throws(() => confirmBlueLine(city(1), adjacent), /уже соединены/);
});

test('a moved home invalidates the quote even if the price and interior cells remain identical', () => {
  const board = city(2);
  const before = plan(board);
  Object.assign(board.buildings[1], p(1, 1));
  const after = plan(board);
  assert.deepEqual(before.path, after.path);
  assert.equal(before.cost, after.cost);
  assert.throws(() => confirmBlueLine(board, before), /Маршрут изменился/);
  assert.deepEqual(confirmBlueLine(board, after), after);
});

test('confirmation checks each coordinate, order, cost and endpoint and cannot charge for a replay', () => {
  const board = city();
  const quote = plan(board);
  const accepted = confirmBlueLine(board, JSON.parse(JSON.stringify(quote)));
  assert.deepEqual(accepted, quote);
  assert.notEqual(accepted.path, quote.path);
  assert.ok(sameBlueLine(quote, accepted));
  for (const invalid of [null, {}, false, { mineId: [] }, { ...quote, cost: 0 }, { ...quote, cost: String(quote.cost) },
    { ...quote, mineId: 'other' }, { ...quote, homeId: 'other' }, { ...quote, from: p(1, 0) }, { ...quote, to: p(4, '0') },
    { ...quote, path: quote.path.toReversed() }, { ...quote, missing: [null, ...quote.missing.slice(1)] },
    { ...quote, missing: [...quote.missing, p(-1, 0)] }, { ...quote, missing: Array(quote.missing.length) }]) {
    assert.equal(sameBlueLine(quote, invalid), false);
    assert.throws(() => confirmBlueLine(board, invalid), /выбери|изменился/);
  }
  board.decor.push(road(1, 0));
  assert.throws(() => confirmBlueLine(board, quote), /изменился/);
  board.decor.push(road(2, 0), road(3, 0));
  assert.throws(() => confirmBlueLine(board, quote), /уже соединены/);
});

test('out-of-bounds, duplicate and overlapping rows never yield a payable plan', () => {
  const board = city();
  for (const invalid of [null, {}, { ...board, gridSize: 2.5 }, { ...board, gridSize: 4 },
    { ...board, gridSize: Number.MAX_SAFE_INTEGER }, { ...board, decor: [road(0, 0)] },
    { ...board, decor: [road(1.5, 0)] }, { ...board, decor: [road(1, 0), road(1, 0)] },
    { ...board, buildings: [...board.buildings, site('mine', 3, 2)] }]) assert.equal(plan(invalid), null);
});

test('all 2,187 small maps agree with exhaustive enumeration of legal walking paths', () => {
  const cells = Array.from({ length: 9 }, (_, i) => p(i % 3, Math.floor(i / 3)));
  const paths = [];
  function walk(visited) {
    const current = visited.at(-1);
    if (current === 8) { paths.push(visited.slice(1, -1)); return; }
    cells.forEach(({ x, y }, i) => {
      if (!visited.includes(i) && Math.abs(x - cells[current].x) + Math.abs(y - cells[current].y) === 1) walk([...visited, i]);
    });
  }
  walk([0]);
  const board = { ...city(2, 2), gridSize: 3 };
  for (let map = 0; map < 3 ** 7; map++) {
    const types = cells.map((_, i) => i > 0 && i < 8 ? Math.floor(map / 3 ** (i - 1)) % 3 : 0);
    board.decor = types.flatMap((type, i) => type ? [{ ...cells[i], type: type === 1 ? 'road' : 'tree' }] : []);
    const legal = paths.filter(path => path.every(i => types[i] !== 2));
    const quote = plan(board);
    if (!legal.length) { assert.equal(quote, null); continue; }
    const optimum = Math.min(...legal.map(path => 100 * path.filter(i => !types[i]).length + path.length));
    const route = quote.path.map(({ x, y }) => 3 * y + x);
    assert.ok(legal.some(path => path.join() === route.join()));
    assert.deepEqual(quote.missing, route.filter(i => !types[i]).map(i => cells[i]));
    assert.equal(quote.missing.length * 100 + quote.path.length, optimum);
    assert.equal(quote.cost, quote.missing.length * DECOR_CATALOG.road.credits);
  }
});
