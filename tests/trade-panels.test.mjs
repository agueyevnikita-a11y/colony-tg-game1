import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { loadComponent } from './render-component.mjs';

const { ContractsPanel } = loadComponent('components/ContractsPanel.tsx');
const { MarketPanel, readMarketUnits } = loadComponent('components/MarketPanel.tsx');
const future = '2999-01-01T00:00:00Z';
const past = '2000-01-01T00:00:00Z';
const contract = { id: 'ready', resource: 'ore', amount: 300, credit_reward: 846, expires_at: future };
const order = {
  id: 'ore-order', user_id: 'seller', resource: 'ore', amount_total: 100, amount_remaining: 80,
  unit_price: 3, expires_at: future, status: 'open',
};

function contracts(overrides = {}) {
  return renderToStaticMarkup(createElement(ContractsPanel, {
    contracts: [contract], buildings: [{ type: 'trade_hub', status: 'active' }],
    resources: { ore: 320, parts: 0 }, busy: false, onOpenMine() {}, onProduction() {}, ...overrides,
  }));
}

function market(overrides = {}) {
  return renderToStaticMarkup(createElement(MarketPanel, {
    market: { enabled: true, orders: [order] }, userId: 'buyer', featureEnabled: true,
    view: 'buy', resources: { ore: 300, credits: 21 }, capacities: { ore: 500 },
    busy: false, onContracts() {}, ...overrides,
  }));
}

test('a trade hub can be prepared from the contracts screen before choosing a cell', () => {
  const missing = contracts({ buildings: [] });
  assert.match(missing, /Стоимость/);
  assert.match(missing, /Не хватает/);
  assert.match(missing, /К производству деталей/);
  assert.match(missing, /Выбрать место для узла/);
  const pending = contracts({ buildings: [{ type: 'trade_hub', status: 'building', completes_at: future }] });
  assert.match(pending, /Проверить готовность узла/);
  assert.doesNotMatch(pending, /Выбрать место|data-contract-action/);
});

test('a ready contract comes first with its cost, reward and remaining stock linked to the action', () => {
  const page = contracts({ contracts: [
    { ...contract, id: 'parts', resource: 'parts' },
    { ...contract, id: 'short', amount: 350 },
    contract,
  ] });
  assert.equal(page.match(/data-contract-id="([^"]+)"/)[1], 'ready');
  assert.deepEqual(page.match(/data-contract-action="[^"]+"/g), ['data-contract-action="ready"']);
  const [terms, stock] = page.match(/aria-describedby="([^"]+)"/)[1].split(' ');
  assert.ok(page.includes(`id="${terms}"`) && page.includes(`id="${stock}"`));
  assert.match(page, /Спишется.*>300<.*Получишь.*>846<.*Останется на складе.*>20</);
  assert.match(page, /К производству деталей/);
  assert.match(page, /К шахте/);
});

test('expired or incomplete orders offer a refresh without a false zero payout', () => {
  const page = contracts({ contracts: [
    { ...contract, expires_at: past }, { ...contract, id: 'bad', credit_reward: null },
  ] });
  assert.match(page, /Срок истёк/);
  assert.match(page, /Условия недоступны/);
  assert.match(page, /Обновить заказы/);
  assert.doesNotMatch(page, /data-contract-action|rewardExchange/);
});

test('buy quantities, sell quantities and prices reject ambiguous input intact', () => {
  for (const value of ['1,5', '1.5', '-10', '1e2', '1 2', '3 шт.', '', '0', '9007199254740992']) {
    assert.ok(Number.isNaN(readMarketUnits(value)), value);
  }
  assert.equal(readMarketUnits('0015'), 15);
});

test('buying shows the lower of affordable quantity, free whole units and remaining stock', () => {
  assert.match(market(), /до 7 ед\./);
  assert.match(market({ capacities: { ore: 302.9 } }), /до 2 ед\./);
  assert.match(market({ resources: { credits: 900 } }), /до 80 ед\./);
  const blocked = market({ resources: { credits: 2, ore: 500 } });
  assert.match(blocked, /На складе нет места/);
  assert.match(blocked, /На 1 ед. не хватает/);
  assert.match(blocked, /Заработать на контрактах/);
  assert.doesNotMatch(blocked, /data-market-select|data-market-buy/);
});

test('a paused market keeps cancellation available and never offers to build another hub', () => {
  const paused = { featureEnabled: false, market: { enabled: false, orders: [order] } };
  assert.doesNotMatch(market(paused), /Выбрать место|data-market-select/);
  const mine = market({ ...paused, userId: 'seller', view: 'mine' });
  assert.match(mine, /Отменить и вернуть/);
  assert.doesNotMatch(mine, /disabled=""[^>]*data-market-cancel/);
});

test('the seller can compare the reserve, gross price, fee and net before placing the order', () => {
  const page = market({ view: 'sell' });
  assert.match(page, /Сразу в резерв.*>100<.*Общая цена.*>300<.*Комиссия 5%.*>15<.*Получишь за выкуп целиком.*>285</);
  assert.match(page, /Через 24 ч.*остаток вернётся.*data-market-create/);
});
