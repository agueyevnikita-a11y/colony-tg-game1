import assert from 'node:assert/strict';
import test from 'node:test';
import { act, createElement } from 'react';
import { loadComponent } from './render-component.mjs';
import ui from '../scripts/demo/mini-ui.cjs';

const { marketGoalImpact, goalPurchaseAmount } = loadComponent('lib/game/market-goal.ts');
const { MarketPanel } = loadComponent('components/MarketPanel.tsx');
const { window, document } = ui;
Object.assign(globalThis, { window, document, IS_REACT_ACT_ENVIRONMENT: true });
const { createRoot } = await import('react-dom/client');

const target = { id: 'build:warehouse', name: 'Склад', kind: 'build', key: 'warehouse', cost: { ore: 180, credits: 70 } };
const resources = Object.freeze({ ore: '150', credits: '100' });
const order = { id: 'one', resource: 'ore', unit_price: 3, amount_remaining: '80', status: 'open', user_id: 'seller' };

test('a buyer can use only spare credits, up to missing units, free space and available stock', () => {
  const fill = (cost, limit) => goalPurchaseAmount(cost, resources, 'ore', 3, limit);
  assert.equal(fill(target.cost, 33), 10);
  assert.equal(fill(target.cost, 6), 6);
  assert.equal(fill({ ore: 155 }, 33), 5);
  assert.equal(fill({ ore: 150 }, 33), 0);
  assert.equal(fill({ ore: 170, credits: 110 }, 33), 0);
  assert.equal(fill({ ore: 170, credits: 98 }, 33), 0);
  assert.equal(fill({ ore: NaN }, 33), 0);
  assert.equal(fill(target.cost, -1), 0);
});

test('goal estimates exclude invalid values and unavailable resources', () => {
  const buy = { kind: 'buy', resource: 'ore', amount: 10, cost: 30 };
  for (const value of [null, '', -4, NaN, true, '1e3', '2.5', Number.MAX_SAFE_INTEGER]) {
    assert.equal(marketGoalImpact(target.cost, { ...resources, ore: value }, buy), null);
  }
  assert.equal(marketGoalImpact(target.cost, resources, { ...buy, cost: 101 }), null);
  assert.equal(marketGoalImpact(target.cost, resources, { kind: 'sell', amount: 151, resource: 'ore', net: 285 }), null);
  assert.equal(marketGoalImpact({ science: 500 }, resources, buy), null);
  assert.deepEqual(marketGoalImpact({ science: 500 }, { ...resources, science: 100 }, buy).after, { science: 400 });
});

function mount(t) {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  t.after(async () => { await act(() => root.unmount()); document.body.removeChild(host); });
  const orders = [], navigation = [];
  const render = props => act(() => root.render(createElement(MarketPanel, {
    market: { enabled: true, orders: [order] }, userId: 'buyer', featureEnabled: true, busy: false,
    view: 'buy', target, resources, capacities: { ore: 300 },
    onBuy: async body => orders.push(body), onCreate: async body => orders.push(body),
    onOpenTarget: item => navigation.push(item), onPickTarget: () => navigation.push('pick'), ...props,
  })));
  const find = selector => host.querySelector(selector);
  const click = element => act(async () => { element.click(); });
  const type = value => act(async () => { find('input').input(value); });
  const impact = () => find('[data-market-goal-impact]');
  return { render, find, click, type, impact, orders, navigation };
}

test('a live purchase shows the credit trade-off, and prefilling never submits a trade', async t => {
  const { render, find, click, type, impact, orders, navigation } = mount(t);
  await render();
  const [pick, open] = find('.marketGoalActions').querySelectorAll('button');
  await click(pick);
  await click(open);
  assert.deepEqual(navigation, ['pick', target]);
  await click(find('[data-market-select]'));
  assert.match(impact().textContent, /Сейчас не хватает.*Руда: 30.*После покупки не хватит.*Кредиты: 69/);
  await type('34');
  assert.equal(impact(), null);
  await type('3.4');
  assert.equal(impact(), null);
  await click(find('[data-market-goal-fill="10"]'));
  assert.equal(find('input').value, '10');
  assert.match(impact().textContent, /После покупки не хватит.*Руда: 20/);
  assert.doesNotMatch(impact().textContent, /Кредиты/);
  await render({ capacities: { ore: 155 } });
  assert.equal(impact(), null);
  await click(find('[data-market-goal-fill="5"]'));
  assert.match(impact().textContent, /Руда: 25/);
  await render({ target: { ...target, cost: { ore: 155, credits: 85 } } });
  assert.match(impact().textContent, /После покупки ресурсов хватит/);
  assert.deepEqual(orders, []);
  await click(find('[data-market-buy]'));
  assert.deepEqual(orders, [{ orderId: 'one', amount: 5 }]);
});

test('the listing reserves stock immediately but only full purchase adds the quoted net once', async t => {
  const { render, find, click, type, impact, orders } = mount(t);
  const props = { view: 'sell', target: { ...target, cost: { ore: 110, credits: 400 } } };
  await render(props);
  assert.match(impact().textContent, /После размещения не хватит.*Руда: 60.*Кредиты: 300.*При выкупе целиком не хватит.*Руда: 60.*Кредиты: 15/);
  assert.match(impact().textContent, /резерве занимает место/);
  assert.match(find('form').textContent, /При продаже по частям доход может измениться/);
  await render({ ...props, capacities: { ore: 190 } });
  assert.match(impact().textContent, /в резерве, для цели не хватит места под Руда: 20/);
  await type('151');
  assert.equal(impact(), null);
  await type('50');
  assert.match(impact().textContent, /Руда: 10.*Кредиты: 300.*Руда: 10.*Кредиты: 157/);
  await render({ ...props, busy: true });
  assert.equal(impact(), null);
  await render(props);
  assert.deepEqual(orders, []);
  await click(find('[data-market-create]'));
  assert.deepEqual(orders, [{ resource: 'ore', amount: 50, unitPrice: 3 }]);
});

test('only a live trade screen with a current goal shows comparisons', async t => {
  const { render, find, impact } = mount(t);
  for (const props of [{ view: 'prices' }, { view: 'mine' }, { featureEnabled: false }, { market: { enabled: false } }, { target: undefined }]) {
    await render({ view: 'sell', ...props });
    assert.equal(find('[data-market-goal]'), null);
    assert.equal(impact(), null);
  }
});
