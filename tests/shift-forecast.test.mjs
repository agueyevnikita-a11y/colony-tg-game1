import assert from 'node:assert/strict';
import test from 'node:test';
import { loadComponent } from './render-component.mjs';

const { shiftForecast } = loadComponent('lib/game/shift-forecast.ts');
const { accrueIncome } = loadComponent('lib/server/passive-income.ts');
const { calculateResearchIncomeSegments } = loadComponent('lib/game/research-income.ts');
const { storageCaps } = loadComponent('lib/game/economy.ts');
const stamp = s => new Date(Date.UTC(2026, 11, 13) + 1000 * s).toISOString();
const building = (type, level = 1) => ({ type, level, status: 'active' });
const pending = (type, seconds) => ({ type, level: 0, target_level: 1, status: 'building', completes_at: stamp(seconds) });
const city = () => ({
  state: { premium: false, last_tick_at: stamp(0), hq_level: 4, ore: '500', credits: '500' },
  buildings: [building('hq', 4), building('mine'), building('warehouse')],
  caps: { ore: 3500 }, research: { completed: [] }, decor: [],
});

test('a first shift starts with placement, charges once and produces only after construction', () => {
  const game = city();
  const copy = structuredClone(game);
  const { freeCells, options: [home, mine], baseline } = shiftForecast(game);
  assert.equal(freeCells, 46);
  assert.deepEqual(baseline, { ore: 1460, credits: 500 });
  assert.deepEqual([home.type, home.seconds, home.rate, home.cost], ['habitat', 45, 60, { ore: 160, credits: 100 }]);
  assert.deepEqual(home.after, { ore: 1300, credits: 879 });
  assert.deepEqual(home.delta, { ore: -160, credits: 379 });
  assert.deepEqual([mine.type, mine.seconds, mine.rate, mine.cost], ['mine', 15, 120, { ore: 120, credits: 100 }]);
  assert.deepEqual(mine.after, { ore: 2299, credits: 400 });
  assert.deepEqual(mine.delta, { ore: 839, credits: -100 });
  assert.deepEqual(shiftForecast(game, 24).options, [home, mine]);
  assert.deepEqual(game, copy);
});

test('both routes keep fractional income and share the effect of ongoing work at exact completion times', () => {
  const game = city();
  game.state.passive_carry = { ore: 0.9, credits: 0.75 };
  game.buildings.push(pending('habitat', 7200));
  game.research.active = { research_key: 'extraction_ai', completes_at: stamp(14400) };
  const { baseline, options: [home, mine] } = shiftForecast(game);
  assert.deepEqual(baseline, { ore: 1494, credits: 860 });
  assert.deepEqual(home.after, { ore: 1334, credits: 1240 });
  assert.deepEqual(mine.after, { ore: 2367, credits: 760 });
  assert.equal(mine.rate, 120);
  game.research = { completed: ['extraction_ai'] };
  assert.ok(Math.abs(shiftForecast(game).options[1].rate - 128.4) < 1e-8);
});

test('a late warehouse cannot restore earlier ore losses, with escrow and a temporary storage downgrade', () => {
  const game = city();
  game.buildings[2] = { ...building('warehouse'), status: 'upgrading', target_level: 2, completes_at: stamp(25200) };
  game.caps.ore = 2000;
  game.state.ore = 3000;
  game.escrow = { ore: '700' };
  const { baseline, options: [home, mine] } = shiftForecast(game);
  assert.equal(baseline.ore, 3120);
  assert.equal(home.after.ore, 2960);
  assert.equal(mine.after.ore, 3120);
  assert.ok(mine.storageLimited);
  game.buildings[2] = building('warehouse');
  game.caps.ore = 3500;
  game.state.ore = 2000;
  const capped = shiftForecast(game);
  assert.equal(capped.baseline.ore, 2800);
  assert.equal(capped.options[1].delta.ore, 0);
});

test('expiry returns unsold ore only at settlement and never finances the initial placement', () => {
  const game = city();
  game.state.ore = 140;
  game.escrow = { ore: 300 };
  const order = { status: 'open', resource: 'ore', amount_remaining: '250', expires_at: stamp(28800) };
  game.market = { ownOrders: [order, { ...order, amount_remaining: '50', expires_at: stamp(28801) }] };
  const { baseline, reservedOre, returnedOre, options: [home, mine] } = shiftForecast(game);
  assert.deepEqual([reservedOre, returnedOre, baseline.ore], [300, 250, 1350]);
  assert.deepEqual(home.missing, { ore: 20, credits: 0 });
  assert.equal(home.after, null);
  assert.deepEqual(mine.after, { ore: 2189, credits: 400 });
  game.escrow.ore = 250;
  assert.equal(shiftForecast(game), null, 'inconsistent listings must not release any stock');
});

test('insufficient credits, a full grid and the shared queue block building without hiding the baseline', () => {
  const game = city();
  game.state.credits = 98;
  assert.deepEqual(shiftForecast(game).options.map(o => [o.missing.credits, o.after]), [[2, null], [2, null]]);
  game.state.credits = 100;
  game.decor = Array.from({ length: 46 }, () => ({}));
  const full = shiftForecast(game);
  assert.equal(full.freeCells, 0);
  assert.ok(full.options.every(o => !o.after && !o.delta));
  game.decor = [];
  game.buildings.push(pending('mine', 300), pending('habitat', 900));
  const queue = shiftForecast(game);
  assert.ok(queue.queueFull && queue.options.every(o => !o.after && !o.delta));
  assert.equal(queue.baseline.credits, 565);
  game.state.premium = true;
  assert.ok(shiftForecast(game).options.every(o => o.after));
});

test('construction speed uses Premium at placement, income uses Premium at return as in server settlement', () => {
  const game = city();
  game.state.premium = true;
  game.state.premium_until = stamp(28801);
  const steady = shiftForecast(game);
  assert.equal(steady.premiumEnds, false);
  assert.deepEqual(steady.options.map(o => [o.seconds, o.rate]), [[43, 63], [15, 126]]);
  assert.equal(steady.options[0].after.credits, 903);
  game.state.premium_until = stamp(28800);
  const expiring = shiftForecast(game);
  assert.equal(expiring.premiumEnds, true);
  assert.equal(expiring.options[0].seconds, 43);
  assert.equal(expiring.options[0].after.credits, 879);
  assert.equal(expiring.options[1].after.ore, 2299);
});

test('match the server accumulator across storage research, paid upgrades and fractional carry', () => {
  const game = city();
  game.state.ore = 3050;
  game.state.passive_carry = { ore: 0.85, credits: 0.21 };
  game.research = { completed: ['extraction_ai'], active: { research_key: 'compact_storage', completes_at: stamp(26540) } };
  game.escrow = { ore: 105 };
  game.buildings.push({ ...building('habitat'), status: 'upgrading', target_level: 2, completes_at: stamp(864) });
  for (const option of shiftForecast(game).options) {
    const segments = calculateResearchIncomeSegments({
      from: stamp(0), to: stamp(28800), premium: false, buildings: [...game.buildings, pending(option.type, option.seconds)],
      research: [{ key: 'extraction_ai', completedAt: null }, { key: 'compact_storage', completedAt: stamp(26540) }],
    });
    let ore = { amount: game.state.ore - option.cost.ore, carry: game.state.passive_carry.ore };
    let credits = 0;
    for (const segment of segments) {
      const capacity = Math.floor(storageCaps(segment.warehouseLevels).ore * segment.storageMultiplier) - 105;
      ore = accrueIncome({ current: ore.amount, carry: ore.carry, gain: segment.ore, capacity: Math.max(ore.amount, capacity) });
      credits += segment.credits;
    }
    const balance = accrueIncome({ current: 500 - option.cost.credits, carry: game.state.passive_carry.credits, gain: credits });
    assert.deepEqual(option.after, { ore: ore.amount, credits: balance.amount });
    assert.equal(option.storageLimited, true);
  }
});

test('corrupt snapshots and out-of-range quantities cannot generate an offer', () => {
  for (const value of [null, {}, { ...city(), caps: {} }, { ...city(), gridSize: -2 }, { ...city(), buildings: [null] },
    { ...city(), buildings: [building('fake')] }, { ...city(), buildings: [building('mine', 0)] },
    { ...city(), buildings: [{ ...pending('mine', 10), completes_at: 'bad date' }] },
    { ...city(), research: { completed: [], active: {} } }, { ...city(), escrow: { ore: -4 } }]) {
    assert.equal(shiftForecast(value), null);
  }
  for (const patch of [{ last_tick_at: '?' }, { ore: '1.5' }, { credits: 'none' }, { passive_carry: { ore: 1 } },
    { hq_level: '?' }, { premium: 'no' }, { premium: true, premium_until: '?' }, { credits: Number.MAX_SAFE_INTEGER }]) {
    assert.equal(shiftForecast({ ...city(), state: { ...city().state, ...patch } }), null);
  }
  for (const hours of [0, -1, null, NaN, Infinity]) assert.equal(shiftForecast(city(), hours), null);
});
