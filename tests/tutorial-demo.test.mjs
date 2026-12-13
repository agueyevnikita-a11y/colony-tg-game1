import assert from 'node:assert/strict';
import test from 'node:test';
import { loadComponent } from './render-component.mjs';

const { createTutorialDemo } = loadComponent('scripts/demo/tutorial-demo.js');
const { researchByKey } = loadComponent('lib/game/research.ts');
const { FOUNDRY_MODES, quoteFoundry } = loadComponent('lib/game/foundry.ts');
const { BUILDINGS } = loadComponent('lib/game/config.ts');
const hour = 3600;

function start() {
  const demo = createTutorialDemo(Date.UTC(2026, 0, 1));
  const call = (action, body) => demo.api('/api/game/' + action, body);
  return {
    ...demo, call,
    claim: () => call('tutorial/claim'),
    build: (type, x, y) => call('build', { type, x, y }),
    study: researchKey => call('research/start', { researchKey }),
    smelt: (cycles, extra) => call('foundry/start', {
      buildingId: 'Building-foundry', cycles, link: 'ore', mode: 'standard', recipe: 'standard_alloy', ...extra,
    }),
  };
}

async function reachBase({ x = 1, y = 2, link = 'ore', mode = 'standard', cycles = 1, contractId = 'contract-0', hubWait = 300 } = {}) {
  const demo = start();
  const { claim, build, advance, smelt, call, getState } = demo;
  await demo.api('/api/profile/update', { colonyName: 'Луна 01' });
  await claim();
  await build('foundry', x, y);
  advance(29);
  await assert.rejects(claim, /выполни задание/);
  advance(1);
  await claim();
  const { cycleSeconds } = quoteFoundry({ level: 1, link, mode, cycles });
  const order = { mode, link, requestId: 'first', partsMultiplier: 10 };
  await smelt(cycles, order);
  await claim();
  advance(cycleSeconds);
  assert.equal(getState().state.parts, 50, 'one cycle plus tutorial reward, no unearned multiplier');
  const snapshot = getState();
  const duplicate = await smelt(cycles, order);
  assert.equal(duplicate.result.alreadyStarted, true);
  assert.equal(duplicate.state, snapshot.state);
  assert.equal(getState(), snapshot);
  await build('trade_hub', 1, 3);
  advance(hubWait);
  assert.equal(Date.parse(getState().contractsInfo.nextAt), Date.UTC(2026, 0, 1) + (30 + cycleSeconds + 45 + 6 * hour) * 1000);
  await claim();
  await call('contracts/complete', { contractId });
  await claim();
  await call('building/upgrade', { buildingId: 'Building-hq' });
  advance(120);
  await claim();
  assert.equal(getState().tutorial.completed, true);
  assert.equal(getState().state.science, 15);
  const graduate = getState();
  await assert.rejects(claim, /выполни задание/);
  assert.equal(getState(), graduate, 'graduation cannot be claimed again');
  assert.equal(getState().state.hq_level, 2);
  return demo;
}

test('tutorial remains playable across foundry modes, connections, batch sizes and both ore deliveries', async () => {
  for (const [x, link] of [[1, 'ore'], [3, 'energy'], [5, 'none']]) {
    for (const { id: mode } of FOUNDRY_MODES) {
      for (const cycles of [1, 2, 3]) {
        for (const contractId of ['contract-0', 'contract-1']) {
          await reachBase({ x, link, mode, cycles, contractId });
        }
      }
    }
  }
});

test('trade clock tracks paid cycles, and a full-stock shipment settles exactly once across batches', async () => {
  const { getState, call, advance, smelt } = await reachBase({ hubWait: 45 });
  const sell = contractId => call('contracts/complete', { contractId });
  const initial = getState();
  assert.equal(initial.supplyProjects.unlocked, false);
  const oldParts = initial.contracts.find(order => order.resource === 'parts');
  await assert.rejects(sell(oldParts.id), /Не хватает/);
  assert.equal(getState(), initial);
  await smelt(2);
  advance(1);
  const ticking = getState().state;
  assert.equal(Date.parse(ticking.last_tick_at), Date.parse(initial.state.last_tick_at) + 1000);
  assert.ok(Math.abs(ticking.passive_carry.ore - (initial.state.passive_carry.ore + 120 / hour)) < 1e-9);
  advance((Date.parse(oldParts.expires_at) - Date.parse(ticking.last_tick_at)) / 1000);
  const batch = getState();
  await assert.rejects(sell(oldParts.id), /недоступен/);
  assert.equal(getState(), batch);
  const order = batch.contracts.find(item => item.resource === 'parts');
  assert.equal(batch.state.parts, order.amount);
  const receipt = { contractId: order.id, resource: 'parts', amount: order.amount, credits: order.credit_reward };
  const [first, retry] = await Promise.all([sell(order.id), sell(order.id)]);
  assert.deepEqual(first.result, receipt);
  assert.deepEqual(retry.result, receipt);
  assert.deepEqual(getState().state, { ...batch.state, parts: 0, credits: batch.state.credits + receipt.credits });
  assert.equal(getState().stats.contracts_completed, batch.stats.contracts_completed + 1);
  assert.equal(getState().contracts.length, 2);
  first.result.credits = 0;
  advance(6 * hour);
  const refreshed = getState();
  assert.deepEqual((await sell(order.id)).result, receipt);
  assert.equal(getState().state, refreshed.state);
  assert.equal(getState().contracts.length, 3);
  assert.equal(getState().stats.contracts_completed, refreshed.stats.contracts_completed);
});

test('a hub upgrade blocks pending contracts, not a retry of the tutorial receipt', async () => {
  const { getState, call, advance, smelt } = await reachBase();
  const sell = contractId => call('contracts/complete', { contractId });
  const pending = getState().contracts.find(order => order.resource === 'ore');
  await smelt(2);
  advance(3 * hour);
  const upgrade = await call('building/upgrade', { buildingId: 'Building-trade_hub' });
  const paused = getState();
  assert.equal(paused.contractsInfo.enabled, false);
  assert.ok(paused.state.ore >= pending.amount);
  await assert.rejects(sell(pending.id), /активный торговый узел/);
  assert.deepEqual((await sell('contract-0')).result, { contractId: 'contract-0', resource: 'ore', amount: 310, credits: 874 });
  assert.equal(getState(), paused);
  advance(upgrade.result.seconds);
  const before = getState().state;
  await sell(pending.id);
  assert.deepEqual(getState().state, { ...before, ore: before.ore - pending.amount, credits: before.credits + pending.credit_reward });
});

async function startLab() {
  const demo = await reachBase();
  const { advance, smelt, build, getState } = demo;
  await smelt(3);
  advance(4 * hour);
  const before = getState().state;
  await build('research_lab', 3, 3);
  for (const [key, amount] of Object.entries(BUILDINGS.research_lab.baseBuildCost)) {
    assert.equal(getState().state[key], before[key] - amount);
  }
  return demo;
}

test('demo fast-forward matches real-time ticks across construction and upgrades', async () => {
  const quick = start(), slow = start();
  for (const demo of [quick, slow]) {
    demo.advance(hour);
    await demo.build('mine', 1, 1);
    await demo.call('building/upgrade', { buildingId: 'Building-solar' });
  }
  const before = quick.getState().state;
  quick.advance(300);
  for (let second = 0; second < 300; second++) slow.advance(1);
  assert.deepEqual(quick.getState(), slow.getState());
  assert.equal(quick.getState().state.ore - before.ore, 19);
  assert.equal(quick.getState().state.energy - before.energy, 11);
  assert.throws(() => quick.advance(-1));
  assert.equal(quick.refresh(), quick.getState());
});

test('demo respects offline cap, warehouse capacity and stock during upgrades', async () => {
  const { getState, advance, call } = start();
  const before = getState();
  advance(24 * hour);
  assert.equal(getState().state.ore, before.state.ore + 120 * 8);
  advance(8 * hour);
  advance(8 * hour);
  assert.equal(getState().state.ore, 3500);
  await call('building/upgrade', { buildingId: 'Building-warehouse' });
  assert.equal(getState().caps.ore, 2000);
  const paid = getState().state.ore;
  assert.ok(paid > getState().caps.ore);
  advance(30);
  assert.equal(getState().state.ore, paid);
  advance(30);
  assert.equal(getState().state.ore, paid + 1);
});

test('demo allows the first technology only after the actual build and accrual, then applies the bonus', async () => {
  const { getState, advance, study } = await startLab();
  const theory = researchByKey('basic_theory');
  advance(299);
  assert.equal(getState().research.labStatus, 'building');
  await assert.rejects(study(theory.key), /центр/);
  advance(1);
  assert.equal(getState().state.science, 15);
  assert.equal(getState().scienceRate, 18);
  advance(999);
  assert.equal(getState().state.science, 19);
  const before = getState();
  await assert.rejects(study(theory.key), /20 науки/);
  assert.equal(getState(), before);
  advance(1);
  await assert.rejects(study('extraction_ai'), /предыдущие исследования/);
  const { result } = await study(theory.key);
  assert.equal(result.key, theory.key);
  const running = getState();
  assert.equal(running.state.science, 0);
  assert.equal(running.state.credits, before.state.credits - theory.cost.credits);
  assert.equal(running.research.catalog.find(item => item.key === theory.key).status, 'researching');
  const { started_at, completes_at } = running.research.active;
  assert.equal(Date.parse(completes_at) - Date.parse(started_at), theory.timeSec * 1000);
  await assert.rejects(study(theory.key), /текущего исследования/);
  assert.equal(getState(), running);
  advance(theory.timeSec - 1);
  assert.equal(getState().scienceRate, 18);
  assert.equal(getState().research.active.research_key, theory.key);
  advance(1);
  assert.equal(getState().research.active, null);
  assert.deepEqual(getState().research.completed, [theory.key]);
  assert.equal(getState().research.catalog.find(item => item.key === theory.key).status, 'completed');
  assert.equal(getState().research.catalog.find(item => item.key === 'extraction_ai').prereqsMet, true);
  assert.equal(getState().scienceRate, 19.8);
  await assert.rejects(study(theory.key), /уже завершено/);
  advance(hour);
  assert.equal(getState().state.science, 21); // 1.5 during research plus 19.8 after it.
});

test('demo time jumps do not backdate research bonuses and research unlocks apply to actual actions', async () => {
  const { advance, getState, study, call, smelt, api } = await startLab();
  await assert.rejects(smelt(1, { recipe: 'precision_casting' }), /рецепт/);
  advance(300 + 1000);
  assert.equal(getState().state.science, 20);
  await study('basic_theory');
  advance(300 + 800); // 1.5 while active, 4.4 after completion, still below 6.
  assert.equal(getState().state.science, 5);
  advance(3 * hour);
  const place = () => call('decor/place', { type: 'flowerbed', x: 1, y: 1 });
  await assert.rejects(place, /закрыт/);
  await study('urban_ecology');
  advance(599);
  await assert.rejects(place, /закрыт/);
  advance(1);
  assert.equal(getState().decorCatalog.find(item => item.type === 'flowerbed').unlockedByResearch, true);
  await place();
  assert.equal(getState().decor[0].type, 'flowerbed');
  advance(3 * hour);
  const contractId = getState().contracts.find(item => item.resource === 'ore').id;
  await call('contracts/complete', { contractId });
  const previous = getState();
  for (const key of ['trade_network', 'deep_navigation', 'archive_network']) {
    assert.ok(!previous.research.catalog.some(item => item.key === key));
    await assert.rejects(study(key), /полной версии/);
  }
  assert.ok(previous.catalog.some(item => item.type === 'logistics'));
  await assert.rejects(call('build', { type: 'logistics', x: 4, y: 4 }), /закрыто/);
  assert.equal(getState(), previous, 'unavailable content never spends player resources');
  assert.ok(previous.research.catalog.every(item => item.prereqs.every(key => previous.research.catalog.some(entry => entry.key === key))));
  await assert.rejects(call('expedition/start', { expeditionKey: 'local_survey' }), /протоколы/i);
  await assert.rejects(api('/api/market/order/create'), /полной версии/);
});

test('unaffordable research rolls back all costs, and ore bonuses start exactly at completion', async () => {
  const { getState, advance, study, smelt, call } = await startLab();
  advance(300 + 1000);
  await study('basic_theory');
  advance(300 + 8 * hour);
  advance(hour);
  const item = researchByKey('extraction_ai');
  const before = getState();
  assert.ok(before.state.science >= item.science && before.state.credits < item.cost.credits);
  await assert.rejects(study(item.key), /ресурсов/);
  assert.equal(getState(), before);
  const contractId = before.contracts.find(order => order.resource === 'ore').id;
  await call('contracts/complete', { contractId });
  const missingParts = getState();
  assert.ok(missingParts.state.credits >= item.cost.credits && missingParts.state.parts < item.cost.parts);
  await assert.rejects(study(item.key), /ресурсов/);
  assert.equal(getState(), missingParts);
  await smelt(1);
  advance(300);
  const available = getState().state;
  await study(item.key);
  const paid = getState().state;
  assert.equal(paid.credits, available.credits - item.cost.credits);
  assert.equal(paid.science, available.science - item.science);
  assert.equal(paid.parts, available.parts - item.cost.parts);
  advance(hour); // 20 min at 120/h then 40 min at 128.4/h, plus any fractional ore.
  const produced = getState().state.ore - paid.ore;
  assert.ok(produced === 125 || produced === 126);
  assert.equal(getState().buildings.find(b => b.type === 'mine').production.perHour, 128);
});

test('tutorial rewards survive full storage without raising passive income above the cap', async () => {
  const { advance, api, claim, getState } = start();
  await api('/api/profile/update', { colonyName: 'Луна 01' });
  for (let n = 0; n < 3; n++) advance(8 * hour);
  const cap = getState().caps.ore;
  assert.equal(getState().state.ore, cap);
  await claim();
  assert.equal(getState().state.ore, cap + 50);
  advance(hour);
  assert.equal(getState().state.ore, cap + 50);
});

test('first evening: pay for the actual lab and finish basic theory within an hour on the small demo contract', async () => {
  const { labPlan } = loadComponent('lib/game/lab-budget.ts');
  for (const [x, y, link, extraWait, elapsed] of [[1, 2, 'ore', 0, 2995], [5, 1, 'none', 405, 3400], [3, 2, 'energy', 405, 3400]]) {
    const { getState, advance, smelt, build, study } = await reachBase({ x, y, link, hubWait: 45 });
    const city = getState();
    const { order } = labPlan({ buildings: city.buildings, jobs: city.activeJobs, resources: city.state,
      partsMultiplier: city.production?.partsMultiplier, partsCapacity: city.caps.parts });
    assert.equal(order.link, link);
    assert.equal(order.cycles, 3);
    await smelt(order.cycles, { link });
    assert.equal(getState().state.ore, city.state.ore - order.ore);
    advance(order.seconds);
    assert.equal(getState().state.parts, 105);
    if (extraWait) {
      advance(extraWait - 1);
      await assert.rejects(build('research_lab', 3, 3));
      advance(1);
    }
    const lab = await build('research_lab', 3, 3);
    advance(lab.result.seconds);
    assert.equal(getState().state.parts, 25);
    assert.equal(getState().state.science, 15);
    advance(1000);
    await study('basic_theory');
    const end = Date.parse(getState().research.active.completes_at);
    assert.equal((end - Date.UTC(2026, 0, 1)) / 1000, elapsed);
    advance(300);
    assert.deepEqual(getState().research.completed, ['basic_theory']);
    assert.equal(getState().state.credits, 874);
  }
});

test('first morning: one eight-hour break covers mining science, one paid cycle and a refreshed shipment', async () => {
  const { getState, advance, build, smelt, study, call, refresh } = await reachBase({ hubWait: 45 });
  await smelt(3);
  advance(900);
  await build('research_lab', 3, 3);
  advance(300 + 1000);
  await study('basic_theory');
  advance(300);
  const mining = researchByKey('extraction_ai');
  assert.equal(getState().state.science, 1);
  assert.equal(getState().state.parts, 25);
  await smelt(1, { requestId: 'overnight' });
  const before = getState();
  assert.equal(before.returnReport, null);
  advance(8 * hour);
  const morning = getState();
  const report = morning.returnReport;
  assert.equal(report.seconds, 8 * hour);
  assert.equal(report.incomeSeconds, 8 * hour);
  assert.equal(report.gains.parts, 35);
  assert.equal(report.gains.ore, 960);
  assert.equal(report.gains.science, 158);
  for (const [key, gain] of Object.entries(report.gains)) {
    assert.equal(gain, morning.state[key] - before.state[key], key);
  }
  assert.equal(morning.state.science, 159);
  assert.equal(morning.state.science, mining.science);
  assert.equal(morning.state.parts, 60);
  assert.equal(morning.activeJobs.length, 0);
  assert.equal(report.blockedParts, 0);
  assert.notEqual(morning.contractsInfo.nextAt, before.contractsInfo.nextAt);
  advance(0);
  assert.equal(getState(), morning);
  const repeated = refresh();
  assert.equal(repeated.returnReport, null);
  assert.equal(repeated.state, morning.state);
  assert.equal(refresh(), repeated);
  assert.equal((await smelt(1, { requestId: 'overnight' })).result.alreadyStarted, true);
  assert.equal(getState(), repeated);
  const oreOffer = morning.contracts.find(order => order.resource === 'ore');
  await call('contracts/complete', { contractId: oreOffer.id });
  await study(mining.key);
  assert.equal(getState().state.science, 0);
  assert.equal(getState().state.parts, 20);
  assert.equal(getState().returnReport, null);
  advance(mining.timeSec);
  assert.ok(getState().research.completed.includes(mining.key));
});

test('timing the first HQ3 upgrade depends on the evening mine, morning shipment and parallel smelting', async t => {
  const routes = [
    { mine: 'none', sale: 'ore', readyAt: 6 * hour + 33 * 60 + 55, creditsLeft: 21 },
    { mine: 'none', sale: 'parts', readyAt: 4 * hour + 51 * 60 + 46, creditsLeft: 344 },
    { mine: 'morning', sale: 'parts', readyAt: 2 * hour + 55 * 60 + 1, creditsLeft: 244 },
    { mine: 'evening', sale: 'parts', readyAt: 35 * 60, creditsLeft: 244 },
    { mine: 'evening', sale: 'ore', creditGap: 79 },
  ];
  for (const route of routes) await t.test(`extra mine: ${route.mine}, sell ${route.sale}`, async () => {
    const { getState, advance, build, smelt, study, call } = await reachBase({ hubWait: 45 });
    const stock = () => getState().state;
    if (route.mine === 'evening') await build('mine', 1, 1);
    await smelt(3);
    advance(900);
    if (route.mine === 'evening') {
      assert.ok(stock().ore < BUILDINGS.research_lab.baseBuildCost.ore);
      advance(11 * 60);
    }
    await build('research_lab', 3, 3);
    advance(300 + 1000);
    await study('basic_theory');
    advance(300);
    await smelt(1);
    advance(8 * hour);

    if (route.mine === 'morning') await build('mine', 1, 1);
    const productionDelay = route.sale === 'parts' ? 600 : 0;
    if (productionDelay) {
      await smelt(2);
      advance(productionDelay);
    }
    const contract = getState().contracts.find(item => item.resource === route.sale);
    assert.equal(contract.amount, route.sale === 'parts' ? 70 : 390);
    await call('contracts/complete', { contractId: contract.id });
    await study('extraction_ai');
    // Keep the foundry running while the lab is busy. The last cycle may finish after research.
    await smelt(5);
    const upgrade = () => call('building/upgrade', { buildingId: 'Building-hq' });
    if (route.creditGap) {
      advance(25 * 60);
      assert.ok(stock().ore >= 1000 && stock().parts >= 180);
      assert.equal(800 - stock().credits, route.creditGap);
      await assert.rejects(upgrade);
      assert.equal(stock().hq_level, 2);
      return;
    }
    advance(route.readyAt - productionDelay - 1);
    assert.ok(getState().research.completed.includes('extraction_ai'));
    assert.ok(stock().ore < 1000 || stock().parts < 180, 'one second before the upgrade');
    advance(1);
    await upgrade();
    assert.equal(stock().credits, route.creditsLeft);
    assert.equal(stock().parts, 15);
    advance(600);
    assert.equal(stock().hq_level, 3);
  });
});

test('two evening mines fund the first survey and the polar camp via both contracts and probe choices', async t => {
  // Minutes from returning to the city. Once in HQ3, only advance on the demo's five-minute grid.
  const routes = [
    { byParts: true, choice: 'decode', buildAt: 535, campAt: 620, finalCredits: 1370 },
    { byParts: true, choice: 'recover', buildAt: 445, campAt: 530, finalCredits: 432 },
    { byParts: false, choice: 'decode', buildAt: 580, campAt: 670, finalCredits: 504 },
    { byParts: false, choice: 'recover', buildAt: 580, campAt: 670, finalCredits: 1004 },
  ];
  for (const route of routes) await t.test(`sell ${route.byParts ? 'parts' : 'ore'}, ${route.choice} the probe`, async () => {
    const { byParts, choice, buildAt, campAt, finalCredits } = route;
    const { getState, advance, build, smelt, study, call } = await reachBase({ hubWait: 45 });
    await build('mine', 1, 1);
    await smelt(3);
    advance(26 * 60);
    await build('research_lab', 3, 3);
    advance(1300);
    await study('basic_theory');
    advance(300);
    await smelt(1);
    advance(8 * hour);

    let elapsed = 0;
    const until = minute => { advance((minute - elapsed) * 60); elapsed = minute; };
    const sell = amount => call('contracts/complete', { contractId: getState().contracts.find(c => c.amount === amount).id });
    await smelt(2);
    until(10);
    await sell(70);
    await study('extraction_ai');
    await smelt(5);
    until(35);
    await call('building/upgrade', { buildingId: 'Building-hq' });
    until(45);
    assert.equal(getState().state.credits, 244);
    if (byParts) {
      await smelt(5);
      until(120);
      await smelt(3);
      until(200);
      await sell(85);
    } else {
      await sell(390);
      until(120);
      await sell(455);
      until(225);
      await smelt(5);
    }
    until(270);
    await study('expedition_protocols');
    until(byParts ? 280 : 405);
    await build('expedition_center', 3, 1);
    until(elapsed + 15);
    assert.equal(getState().state.credits, byParts ? 157 : 729);
    const { result } = await call('expedition/start', { expeditionKey: 'local_survey' });
    assert.equal(elapsed, byParts ? 295 : 420);
    const landing = elapsed + 15;
    if (!byParts && choice === 'recover') {
      // The ore route has only ten parts left. One concurrent cycle keeps both decisions open.
      assert.equal(getState().state.parts, 10);
      until(elapsed + 5);
      await smelt(1);
    }
    until(landing);
    const before = getState();
    const receive = choiceId => call('expedition/resolve', { expeditionId: result.id, choiceId });
    if (!byParts && choice === 'decode') {
      await assert.rejects(receive('recover'), /Не хватает ресурсов/);
      assert.equal(getState(), before);
    }
    const { result: cargo } = await receive(choice);
    assert.ok(before.caps.ore - before.state.ore >= cargo.ore);
    assert.equal(getState().state.ore, before.state.ore + cargo.ore);
    assert.equal(getState().state.parts, before.state.parts - (choice === 'recover' ? 30 : 0));
    assert.equal(getState().state.credits, (byParts ? 582 : 1154) + (choice === 'recover' ? 500 : 0));
    assert.equal(getState().stats.expeditions_completed, 1);

    if (byParts && choice === 'decode') {
      assert.equal(BUILDINGS.logistics.baseBuildCost.credits - getState().state.credits, 218);
      until(335);
      await sell(470);
      until(395);
    } else if (!byParts) until(440);
    const { cycleParts } = quoteFoundry({ level: 1, link: 'ore', mode: 'standard', cycles: 1 });
    const cycles = Math.ceil((BUILDINGS.logistics.baseBuildCost.parts - getState().state.parts) / cycleParts);
    await smelt(cycles);
    until(buildAt - 5);
    assert.ok(getState().state.ore < BUILDINGS.logistics.baseBuildCost.ore);
    until(buildAt);
    await build('logistics', 4, 4);
    until(buildAt + 5);
    assert.equal(getState().supplyProjects.unlocked, false);
    until(buildAt + 10);
    assert.equal(getState().supplyProjects.unlocked, true);
    const polar = () => getState().supplyProjects.projects.find(item => item.id === 'polar_lab');
    const order = data => call('supply-projects', {
      projectKey: 'polar_lab', requestId: crypto.randomUUID(), definitionVersion: polar().version, expectedStage: 0, ...data,
    });
    const ship = (resource, amount) => order({ action: 'deliver', resource, amount });
    await ship('energy', 150);
    assert.deepEqual(polar().remaining, { ore: 200, parts: 70, energy: 0 });
    until(buildAt + 40);
    await smelt(2);
    until(campAt - 5);
    await ship('parts', 70);
    assert.ok(getState().state.ore < 200);
    until(campAt);
    await ship('ore', 200);
    assert.equal(polar().ready, true);
    const { credits, science } = getState().state;
    await order({ action: 'claim' });
    assert.equal(getState().state.credits, credits + 150);
    assert.equal(getState().state.credits, finalCredits);
    assert.equal(getState().state.science, science + 60);
    assert.equal(polar().stageIndex, 1);
  });
});

test('return report follows the passive horizon, completed work and a single settlement only', async () => {
  const { getState, study, advance, build } = await startLab();
  advance(300 + 1000);
  await study('basic_theory');
  await build('mine', 1, 1);
  const before = getState();
  advance(24 * hour);
  const after = getState();
  assert.equal(after.returnReport.seconds, 24 * hour);
  assert.equal(after.returnReport.incomeSeconds, 8 * hour);
  assert.deepEqual(after.returnReport.completedBuildings, ['mine']);
  assert.deepEqual(after.returnReport.completedResearch, ['basic_theory']);
  assert.equal(after.returnReport.gains.science, 158);
  assert.equal(after.returnReport.gains.ore, after.state.ore - before.state.ore);
  advance(1);
  assert.equal(getState().returnReport, null);
  advance(8 * hour);
  assert.deepEqual(getState().returnReport.completedBuildings, []);
  assert.deepEqual(getState().returnReport.completedResearch, []);
  const fresh = start();
  assert.equal(fresh.getState().returnReport, null);
  assert.equal(fresh.getState().state.science, 0);
  assert.equal(fresh.getState().state.ore, 1100);
  assert.equal(fresh.getState().activeJobs.length, 0);
});

test('a full warehouse reports whole issued cycles separately from blocked parts', async () => {
  const { getState, advance, smelt, build } = await reachBase();
  advance(8 * hour);
  for (let batch = 0; batch < 6; batch++) {
    await smelt(6);
    advance(8 * hour);
  }
  await smelt(5);
  advance(8 * hour);
  const full = getState();
  assert.equal(full.state.parts, full.caps.parts);
  assert.equal(full.returnReport.gains.parts, 140);
  assert.equal(full.returnReport.blockedParts, 35);
  assert.equal(full.activeJobs.length, 1);
  advance(8 * hour);
  assert.equal(getState().returnReport.gains.parts, 0);
  assert.equal(getState().returnReport.gains.ore, 0);
  assert.equal(getState().returnReport.blockedParts, 35);
  await build('research_lab', 3, 3);
  assert.equal(getState().returnReport, null);
  assert.equal(getState().activeJobs.length, 0);
  assert.equal(getState().state.parts, full.caps.parts - 80 + 35);
  advance(8 * hour);
  assert.equal(getState().returnReport.gains.parts, 0);
  assert.equal(getState().returnReport.blockedParts, 0);
});
