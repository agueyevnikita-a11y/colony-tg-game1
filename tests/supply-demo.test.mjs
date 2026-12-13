import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { loadComponent } from './render-component.mjs';

const { createTutorialDemo } = loadComponent('scripts/demo/tutorial-demo.js');
const { BUILDINGS } = loadComponent('lib/game/config.ts');
const { SUPPLY_PROJECTS, SUPPLY_PROJECT_RESOURCES } = loadComponent('lib/game/supply-projects.ts');
const { supplyTiming } = loadComponent('lib/game/supply-timing.ts');
const { shiftForecast } = loadComponent('lib/game/shift-forecast.ts');
const { firstShift } = loadComponent('lib/game/first-shift.ts');
const { blueLine } = loadComponent('lib/game/blue-line.ts');
const shift = 8 * 3600;
const empty = { ore: 0, energy: 0, parts: 0 };

function start() {
  const demo = createTutorialDemo(Date.UTC(2026, 0, 1));
  const call = (path, data) => demo.api('/api/game/' + path, data);
  const projects = () => demo.getState().supplyProjects;
  return {
    ...demo, call, projects,
    project: key => projects().projects.find(item => item.id === key),
    send: data => call('supply-projects', data),
    build: (type, x, y) => call('build', { type, x, y }),
    upgrade: type => call('building/upgrade', { buildingId: 'Building-' + type }),
    sell: () => call('contracts/complete', { contractId: demo.getState().contracts[0].id }),
    smelt: cycles => call('foundry/start', {
      buildingId: 'Building-foundry', cycles, link: 'ore', mode: 'standard', recipe: 'standard_alloy',
    }),
  };
}

async function finishTutorial(demo) {
  const { api, call, build, advance, smelt, sell, upgrade } = demo;
  const claim = () => call('tutorial/claim');
  await api('/api/profile/update', { colonyName: 'Полярная' });
  await claim();
  await build('foundry', 1, 2);
  advance(300);
  await claim();
  await smelt(1);
  await claim();
  advance(300);
  await build('trade_hub', 3, 2);
  advance(300);
  await claim();
  await sell();
  await claim();
  await upgrade('hq');
  advance(300);
  await claim();
}

// Reach level three with only the public demo actions. Extra shifts fund each project's parts.
async function reachBase(demo) {
  await finishTutorial(demo);
  const { advance, smelt, sell, upgrade } = demo;
  advance(shift);
  await smelt(6);
  advance(shift);
  await upgrade('hq');
  advance(shift);
  await sell();
}

async function startCenter(demo) {
  await demo.smelt(3);
  demo.advance(shift);
  await demo.build('logistics', 4, 4);
}

function delivery(project, resource, amount) {
  return {
    projectKey: project.id, definitionVersion: project.version, expectedStage: project.stageIndex,
    requestId: randomUUID(), action: 'deliver', resource, amount,
  };
}

function claim(project) {
  return {
    projectKey: project.id, definitionVersion: project.version, expectedStage: project.stageIndex,
    requestId: randomUUID(), action: 'claim',
  };
}

test('demo supplies open at HQ3 and only after paid construction, failed requests leave no receipt or debit', async () => {
  const demo = start();
  const { getState, projects, project, send, build, advance, smelt } = demo;
  const order = delivery(project('polar_lab'), 'parts', 70);
  assert.equal(projects().available, true);
  assert.equal(projects().lockReason, 'hq');
  assert.equal(projects().requiredHq, BUILDINGS.logistics.unlockHq);
  assert.ok(getState().catalog.some(b => b.type === 'logistics'));
  await assert.rejects(send(order), /центр колонии ур. 3/);
  await assert.rejects(build('logistics', 4, 4), /закрыто/);
  await reachBase(demo);
  assert.equal(projects().lockReason, 'logistics');
  assert.equal(projects().logistics, null);
  await assert.rejects(send(order), /логистический центр/);
  const before = getState();
  await assert.rejects(build('logistics', 4, 4), /не хватает/i);
  assert.equal(getState(), before);
  await smelt(3);
  advance(shift);
  const stock = getState().state;
  const { result } = await build('logistics', 4, 4);
  for (const [resource, amount] of Object.entries(BUILDINGS.logistics.baseBuildCost)) {
    assert.equal(getState().state[resource], stock[resource] - amount);
  }
  assert.equal(result.seconds, BUILDINGS.logistics.baseBuildTimeSec);
  advance(result.seconds - 1);
  const building = getState().buildings.find(item => item.type === 'logistics');
  assert.deepEqual(projects().logistics, { status: 'building', completesAt: building.completes_at });
  await assert.rejects(send(order), /логистический центр/);
  advance(1);
  assert.equal(projects().unlocked, true);
  assert.deepEqual(projects().logistics, { status: 'active', completesAt: null });
  const ready = getState();
  await assert.rejects(send(order), /не хватает 55 деталей/);
  await assert.rejects(send(claim(project('polar_lab'))), /Сначала доставь/);
  for (const invalid of [{ projectKey: 'fake' }, { definitionVersion: 2 }, { expectedStage: 1 }, { requestId: 'bad' },
    { amount: -1 }, { amount: 0.1 }, { amount: 1_000_001 }, { resource: 'credits' }, { action: 'skip' }]) {
    await assert.rejects(send({ ...order, ...invalid }));
  }
  assert.equal(getState(), ready);
  assert.ok(projects().projects.every(p => !p.started));
  await smelt(2);
  advance(shift);
  assert.equal((await send(order)).result.accepted, 70);
  await assert.rejects(start().send(order), /центр колонии ур. 3/, 'receipts belong to one demo only');
});

test('partial deliveries survive a logistics upgrade, even when the earned stage is claimed during it', async () => {
  const demo = start();
  const { getState, projects, project, send, advance, upgrade, refresh } = demo;
  await reachBase(demo);
  await startCenter(demo);
  for (let i = 0; i < 2; i++) {
    await demo.smelt(6);
    advance(shift);
  }
  const polar = () => project('polar_lab');
  const first = delivery(polar(), 'ore', 27);
  const { result } = await send(first);
  const receipt = structuredClone(result);
  assert.deepEqual(result, {
    projectKey: polar().id, definitionVersion: polar().version, stageIndex: 0,
    resource: 'ore', requested: 27, accepted: 27, delivered: { ...empty, ore: 27 },
    remaining: { ore: 173, energy: 150, parts: 70 }, ready: false,
  });
  result.delivered.ore = 0;
  assert.equal(polar().delivered.ore, 27);
  await send(delivery(project('cargo_route'), 'parts', 11));
  const balance = getState().state.ore;
  const { result: clipped } = await send(delivery(polar(), 'ore', 1000));
  assert.equal(clipped.accepted, 173);
  assert.equal(getState().state.ore, balance - 173);
  await assert.rejects(send(delivery(polar(), 'ore', 1)), /уже доставлен/);
  await send(delivery(polar(), 'energy', 150));
  await send(delivery(polar(), 'parts', 70));
  await assert.rejects(send(delivery(polar(), 'ore', 1)), /Сначала получи/);
  const { result: construction } = await upgrade('logistics');
  assert.equal(projects().logistics.status, 'upgrading');
  assert.equal(projects().unlocked, false);
  assert.equal(polar().ready, true);
  await send(claim(polar()));
  const after = getState();
  assert.equal(polar().stageIndex, 1);
  assert.deepEqual((await send({ ...first, requestId: first.requestId.toUpperCase() })).result, receipt);
  await assert.rejects(send({ ...first, amount: 28 }), /уже использован/);
  await assert.rejects(send({ ...first, requestId: randomUUID() }), /изменились/);
  await assert.rejects(send(delivery(polar(), 'ore', 1)), /логистический центр/);
  assert.equal(getState(), after);
  advance(construction.seconds);
  refresh();
  assert.equal(projects().unlocked, true);
  assert.deepEqual(project('cargo_route').delivered, { ...empty, parts: 11 });
  assert.deepEqual(polar().delivered, empty);
  assert.equal(project('dawn_district').started, false);
});

test('all nine demo stages debit real stocks and pay only on explicit claim, once per reward and title', async () => {
  const demo = start();
  const { getState, project, send, advance, refresh } = demo;
  await reachBase(demo);
  await startCenter(demo);
  let time = Date.parse(demo.projects().logistics.completesAt) - 1000 * BUILDINGS.logistics.baseBuildTimeSec;
  for (const definition of SUPPLY_PROJECTS) {
    for (let i = 0; i < 3; i++) {
      await demo.smelt(6);
      advance(shift);
      time += shift * 1000;
    }
    const current = () => project(definition.id);
    for (const [index, stage] of definition.stages.entries()) {
      assert.equal(current().stageIndex, index);
      assert.deepEqual(current().remaining, stage.requirements);
      const initial = getState().state;
      for (const key of SUPPLY_PROJECT_RESOURCES) {
        const { result } = await send(delivery(current(), key, stage.requirements[key]));
        assert.equal(result.accepted, stage.requirements[key]);
        assert.equal(getState().state[key], initial[key] - result.accepted);
      }
      assert.equal(current().ready, true);
      assert.deepEqual(current().remaining, empty);
      for (const key of ['credits', 'science', 'crystals']) {
        assert.equal(getState().state[key], initial[key], 'payment alone cannot grant the reward');
      }
      const order = { ...claim(current()), reward: { crystals: 9999, cosmeticIds: ['fake'] } };
      const [paid, retry] = await Promise.all([send(order), send(order)]);
      const completed = index === definition.stages.length - 1;
      assert.deepEqual(paid.result, {
        projectKey: definition.id, definitionVersion: definition.version, claimedStage: index, stageIndex: index + 1,
        completed, reward: stage.reward,
      });
      assert.deepEqual(retry.result, paid.result);
      assert.ok(getState().cosmetics.every(c => c.cosmetic_id !== 'fake'));
      for (const key of ['credits', 'science', 'crystals']) {
        assert.equal(getState().state[key], initial[key] + stage.reward[key]);
      }
      for (const id of stage.reward.cosmeticIds) {
        assert.equal(getState().cosmetics.filter(c => c.cosmetic_id === id && c.category === 'title').length, 1);
      }
      assert.equal(current().completedAt, completed ? new Date(time).toISOString() : null);
      assert.equal(current().started, true);
      assert.equal(current().ready, false);
      assert.deepEqual(current().delivered, empty);
      await assert.rejects(send({ ...order, requestId: randomUUID() }), completed ? /уже завершён/ : /изменились/);
    }
    assert.equal(current().completed, true);
    assert.deepEqual(current().remaining, empty);
  }
  assert.ok(refresh().supplyProjects.projects.every(item => item.completed));
});

async function completeStage(demo, key) {
  const stage = demo.project(key);
  for (const [resource, amount] of Object.entries(stage.remaining)) {
    if (amount) await demo.send(delivery(stage, resource, amount));
  }
  assert.equal(demo.project(key).ready, true);
  await demo.send(claim(stage));
}

// Match the one-mine path in verify-play.cjs, including the actual survey and the three polar receipts.
async function finishStation() {
  const demo = start();
  const { call, advance, build, smelt, sell, upgrade, project } = demo;
  const study = researchKey => call('research/start', { researchKey });
  const hour = 3600;
  await finishTutorial(demo);
  await smelt(3);
  advance(900);
  await build('research_lab', 1, 1);
  advance(1500);
  await study('basic_theory');
  advance(300);
  await smelt(1);
  advance(shift);
  await sell();
  await study('extraction_ai');
  advance(hour);
  await smelt(5);
  advance(shift);
  await upgrade('hq');
  advance(shift);
  advance(shift);
  await sell();
  await sell();
  await study('expedition_protocols');
  advance(hour);
  await smelt(5);
  advance(hour);
  await build('expedition_center', 3, 1);
  advance(900);
  const { result } = await call('expedition/start', { expeditionKey: 'local_survey' });
  advance(900);
  await call('expedition/resolve', { expeditionId: result.id, choiceId: 'decode' });
  advance(hour);
  await smelt(4);
  advance(3 * hour);
  await build('logistics', 4, 4);
  advance(600);
  for (const cycles of [2, 4, 6]) {
    await smelt(cycles);
    advance(shift);
    await completeStage(demo, 'polar_lab');
  }
  assert.equal(project('polar_lab').completed, true);
  assert.equal(project('cargo_route').started, false);
  assert.equal(project('dawn_district').started, false);
  assert.deepEqual(cityStock(demo), { ore: 1134, energy: 1650, parts: 30, credits: 1671, science: 1511 });
  return demo;
}

function cityStock(demo) {
  const { ore, energy, parts, credits, science } = demo.getState().state;
  return { ore, energy, parts, credits, science };
}

test('after the station, compare first rewards and time to pay for lab level two on the same five-minute grid', async t => {
  await t.test('upgrade before starting either project', async () => {
    const demo = await finishStation();
    const game = demo.getState();
    const { cost } = game.buildings.find(item => item.type === 'research_lab').nextUpgrade;
    const direct = supplyTiming(game, null, cost);
    assert.equal(direct.stage, null);
    assert.equal(direct.goal.seconds, 900);
    assert.equal(direct.firstOrder.cycles, 3);
    await demo.smelt(direct.firstOrder.cycles);
    demo.advance(600);
    assert.ok(cityStock(demo).parts < cost.parts);
    demo.advance(300);
    assert.deepEqual(direct.goal.stock, cityStock(demo));
    await demo.upgrade('research_lab');
    assert.equal(cityStock(demo).credits, 1671 - cost.credits);
    assert.ok(demo.projects().projects.every(project => project.completed || !project.started));
  });

  const routes = [
    { key: 'cargo_route', cycles: 2, ore: 686, energy: 1486, credits: 2371, science: 1514, labWaitMinutes: 100 },
    { key: 'dawn_district', cycles: 3, ore: 511, energy: 1455, credits: 2171, science: 1536, labWaitMinutes: 180 },
  ];
  for (const route of routes) await t.test(route.key, async () => {
    const demo = await finishStation();
    const { advance, smelt, getState, upgrade } = demo;
    const { cost } = getState().buildings.find(item => item.type === 'research_lab').nextUpgrade;
    const forecast = () => supplyTiming(getState(), demo.project(route.key), cost);
    const before = structuredClone(getState());
    const plan = forecast();
    assert.deepEqual(getState(), before, 'previewing the route must leave the demo untouched');
    assert.equal(plan.stage.seconds, route.cycles * 300);
    assert.equal(plan.stage.cycles, route.cycles);
    assert.equal(plan.goal.seconds, plan.stage.seconds + route.labWaitMinutes * 60);
    assert.equal(plan.goal.cycles, 3);
    assert.deepEqual(plan.firstOrder, {
      buildingId: 'Building-foundry', link: 'ore', cycles: route.cycles, seconds: route.cycles * 300,
      ore: 85 * route.cycles, energy: 40 * route.cycles, parts: 35 * route.cycles,
    });
    await smelt(plan.firstOrder.cycles);
    // Sending what is already on hand changes the outstanding shipment, not the paid queue.
    await demo.send(delivery(demo.project(route.key), 'parts', cityStock(demo).parts));
    advance(300 * (route.cycles - 1));
    assert.ok(getState().state.parts < demo.project(route.key).remaining.parts);
    const pending = forecast();
    assert.equal(pending.firstOrder, null);
    assert.equal(pending.stage.cycles, 0);
    assert.equal(pending.stage.seconds, 300);
    assert.equal(pending.goal.seconds, 300 + route.labWaitMinutes * 60);
    assert.deepEqual(pending.stage.stock, plan.stage.stock);
    assert.deepEqual(pending.goal.stock, plan.goal.stock);
    advance(300);
    await completeStage(demo, route.key);
    assert.deepEqual(cityStock(demo), {
      ore: route.ore, energy: route.energy, parts: 30, credits: route.credits, science: route.science,
    });
    assert.deepEqual(plan.stage.stock, cityStock(demo));

    // The same three additional cycles cover the missing 100 parts, but consume 255 more ore.
    const direct = supplyTiming(getState(), null, cost);
    assert.equal(direct.goal.seconds, route.labWaitMinutes * 60);
    assert.equal(direct.firstOrder.cycles, 3);
    assert.equal(direct.firstOrder.ore, 255);
    await smelt(direct.firstOrder.cycles);
    const paid = supplyTiming(getState(), null, cost);
    assert.equal(paid.firstOrder, null);
    assert.equal(paid.goal.cycles, 0);
    assert.equal(paid.goal.seconds, direct.goal.seconds);
    advance((route.labWaitMinutes - 5) * 60);
    assert.ok(getState().state.ore < cost.ore);
    assert.ok(getState().state.parts >= cost.parts);
    advance(300);
    for (const estimate of [plan, direct, paid]) assert.deepEqual(estimate.goal.stock, cityStock(demo));
    assert.equal(supplyTiming(getState(), null, cost).goal.seconds, 0);
    await upgrade('research_lab');
    assert.equal(getState().state.credits, route.credits - cost.credits);
    assert.equal(getState().state.parts, 5);
  });
});

test('a partial Dawn delivery can be resumed after the first cargo reward without paying twice', async () => {
  const demo = await finishStation();
  const { project, send, advance, smelt, refresh, getState } = demo;
  const initial = delivery(project('dawn_district'), 'parts', 30);
  const { result } = await send(initial);
  await smelt(2);
  advance(600);
  await completeStage(demo, 'cargo_route');
  refresh();
  assert.equal(project('cargo_route').stageIndex, 1);
  assert.deepEqual(project('dawn_district').remaining, { ore: 400, parts: 75, energy: 100 });
  await smelt(3);
  advance(900);
  assert.deepEqual((await send(initial)).result, result);
  assert.equal(getState().state.parts, 105);
  await completeStage(demo, 'dawn_district');
  assert.equal(project('dawn_district').stageIndex, 1);
  assert.equal(project('cargo_route').stageIndex, 1);
  const { ore, energy, parts, credits, science } = getState().state;
  assert.deepEqual({ ore, energy, parts, credits, science }, { ore: 63, energy: 1291, parts: 30, credits: 2871, science: 1539 });
});

test('after the station, each sale forecast matches a paid HQ4 through contract rotation', async t => {
  const routes = [
    { key: 'cargo_route', cycles: 2, creditGap: 129, materials: 1405, ore: 1625, parts: 1485 },
    { key: 'dawn_district', cycles: 3, creditGap: 329, materials: 1490, ore: 1705, parts: 1565 },
  ];
  async function payForUpgrade(route, resource) {
    const demo = await finishStation();
    const { getState, advance, smelt, call, upgrade } = demo;
    await smelt(route.cycles);
    advance(route.cycles * 300);
    await completeStage(demo, route.key);
    const game = getState();
    const { cost } = game.buildings.find(b => b.type === 'hq').nextUpgrade;
    assert.equal(firstShift(game).phase, 'planning');
    assert.equal(cost.credits - game.state.credits, route.creditGap);
    assert.equal(supplyTiming(game, null, cost).issue.resource, 'credits');
    const materials = supplyTiming(game, null, { ...cost, credits: 0 }).goal;
    assert.equal(materials.seconds, route.materials * 60);

    const order = game.contracts.find(item => item.resource === resource && item.amount === (resource === 'ore' ? 470 : 85));
    const sale = { resource, amount: order.amount, credits: order.credit_reward };
    assert.equal(sale.credits, resource === 'ore' ? 1438 : 1913);
    const plan = supplyTiming(game, null, cost, sale);
    assert.equal(plan.goal.seconds, route[resource] * 60);
    assert.equal(plan.trade.seconds, resource === 'ore' ? 0 : 600);
    assert.ok(Date.parse(game.state.last_tick_at) + plan.trade.seconds * 1000 < Date.parse(order.expires_at));
    if (resource === 'parts') {
      assert.equal(plan.firstOrder.cycles, 2);
      await smelt(plan.firstOrder.cycles);
      advance(300);
      const paid = supplyTiming(getState(), null, cost, sale);
      assert.equal(paid.firstOrder, null);
      assert.equal(paid.trade.seconds, 300);
      assert.deepEqual(paid.trade.stock, plan.trade.stock);
      assert.deepEqual(paid.goal.stock, plan.goal.stock);
      advance(300);
    } else assert.equal(plan.firstOrder, null);
    const { result } = await call('contracts/complete', { contractId: order.id });
    assert.deepEqual(result, { contractId: order.id, ...sale });
    assert.deepEqual(cityStock(demo), plan.trade.stock);
    assert.equal(getState().contracts.length, 2);

    // Run the actual batches, revisiting at least every six hours. No further sales.
    const period = 6 * 3600;
    let elapsed = plan.trade.seconds;
    while (elapsed < plan.goal.seconds - 300) {
      const next = supplyTiming(getState(), null, cost);
      assert.equal(next.goal.seconds, plan.goal.seconds - elapsed);
      assert.deepEqual(next.goal.stock, plan.goal.stock);
      if (next.firstOrder) await smelt(next.firstOrder.cycles);
      const queued = next.firstOrder ? supplyTiming(getState(), null, cost) : next;
      const wait = queued.nextOrder?.seconds ?? Infinity;
      const seconds = Math.min(wait, period - elapsed % period, next.goal.seconds - 300);
      assert.ok(seconds > 0);
      advance(seconds);
      elapsed += seconds;
      if (elapsed === period) {
        const { contracts } = demo.refresh();
        assert.equal(contracts.length, 3);
        assert.ok(contracts.every(fresh => !game.contracts.some(old => old.id === fresh.id)));
        assert.equal(cityStock(demo).credits, plan.trade.stock.credits);
      }
    }
    assert.ok(cityStock(demo).ore < cost.ore);
    advance(300);
    assert.deepEqual(cityStock(demo), plan.goal.stock);
    assert.equal(Date.parse(getState().state.last_tick_at) - Date.parse(game.state.last_tick_at), plan.goal.seconds * 1000);
    const paid = await upgrade('hq');
    assert.equal(paid.result.targetLevel, 4);
    for (const [key, amount] of Object.entries(cost)) {
      assert.equal(cityStock(demo)[key], plan.goal.stock[key] - amount);
    }
    assert.equal(firstShift(getState()).phase, 'upgrading');
    assert.equal(paid.result.seconds, 1800);
    return demo;
  }

  for (const route of routes) {
    await t.test(route.key + ' / ore', async () => { await payForUpgrade(route, 'ore'); });
    // Compare all three choices from the same paid parts contract. No extra sales or grants.
    for (const type of [null, 'habitat', 'mine']) await t.test(route.key + ' / parts / ' + (type ?? 'no build'), async () => {
      const demo = await payForUpgrade(route, 'parts');
      const { advance, getState, build, refresh } = demo;
      advance(1800);
      assert.equal(getState().state.hq_level, 4);
      assert.equal(getState().gridSize, 7);
      assert.equal(firstShift(getState()).phase, 'open');
      assert.ok(shiftForecast(getState()).options.every(option => option.missing.ore > 0 && !option.after));
      advance(45 * 60);
      const cargo = route.key === 'cargo_route';
      const before = cityStock(demo);
      assert.equal(before.ore, cargo ? 164 : 161);
      assert.equal(before.credits, cargo ? 1784 : 1584);
      const preview = shiftForecast(getState());
      assert.equal(preview.hours, 8);
      assert.deepEqual(preview.baseline, { ore: before.ore + 1027, credits: before.credits });
      const option = preview.options.find(item => item.type === type);
      const routeState = () => firstShift(getState()).routes.find(item => item.type === type);
      if (type) {
        assert.equal(routeState().status, 'missing');
        const { result } = await build(type, 6, 6);
        assert.equal(result.seconds, type === 'mine' ? 15 : 45);
        assert.notEqual(result.buildingId, 'Building-mine');
        assert.equal(routeState().status, 'building');
        assert.equal(routeState().site.id, result.buildingId);
        assert.equal(getState().state.credits, before.credits - 100);
        assert.equal(getState().state.ore, before.ore - (type === 'mine' ? 120 : 160));
        assert.deepEqual(option.delta, type === 'mine' ? { ore: 907, credits: -100 } : { ore: -160, credits: 379 });
      }
      advance(shift);
      const { ore, credits } = cityStock(demo);
      assert.deepEqual({ ore, credits }, type ? option.after : preview.baseline);
      const report = getState().returnReport;
      assert.equal(report.incomeSeconds, shift);
      assert.deepEqual(report.completedBuildings, type ? [type] : []);
      assert.equal(report.gains.credits, type === 'habitat' ? 479 : 0);
      assert.equal(report.gains.ore, type === 'mine' ? 2054 : 1027);
      if (type) assert.equal(routeState().status, 'done');
      assert.equal(refresh().returnReport, null);
      assert.deepEqual({ ore, credits }, { ore: getState().state.ore, credits: getState().state.credits });
      if (type) await finishShift(demo, type === 'mine' ? 'habitat' : 'mine');
    });
  }
});

async function finishShift(demo, remainingType) {
  const { getState, build, advance, smelt, project, upgrade } = demo;
  await build(remainingType, 5, 6);
  advance(shift);
  assert.ok(firstShift(getState()).routes.every(route => route.status === 'done'));
  assert.equal(firstShift(getState()).finale, false, 'the remaining letters still require their own claims');
  for (const key of ['cargo_route', 'dawn_district']) {
    for (let i = project(key).stageIndex; i < 3; i++) {
      const parts = project(key).remaining.parts - getState().state.parts;
      for (let cycles = Math.ceil(parts / 35); cycles > 0; cycles -= 6) {
        await smelt(Math.min(6, cycles));
        advance(shift);
      }
      await completeStage(demo, key);
    }
  }
  assert.equal(firstShift(getState()).letters, 6);
  assert.equal(firstShift(getState()).finale, true);

  // An upgrade can put both delivery points on hold, but not the city clock or the ending.
  for (const cycles of [6, 1]) {
    await smelt(cycles);
    advance(shift);
  }
  const tick = getState().state.last_tick_at;
  await upgrade('trade_hub');
  await upgrade('logistics');
  const game = getState();
  assert.equal(game.supplyProjects.unlocked, false);
  assert.equal(game.contractsInfo.enabled, false);
  assert.equal(game.state.last_tick_at, tick);
  assert.equal(game.state.passive_carry.credits, 0.25);
  assert.equal(firstShift(game).finale, true);
  assert.equal(shiftForecast(game).queueFull, true);
}

test('demo Blue Line reuses existing panels, rejects stale quotes and charges a confirmed route only once', async () => {
  const demo = start();
  await finishTutorial(demo);
  const { build, call, getState, advance } = demo;
  const { result: { buildingId } } = await build('habitat', 1, 5);
  advance(45);
  const preview = () => blueLine(getState(), 'Building-mine', buildingId);
  const initial = preview();
  await call('decor/place', { type: 'road', x: 0, y: 3 });
  const existing = getState().decor[0];
  const partial = preview();
  assert.equal(partial.cost, initial.cost - 50);
  await assert.rejects(call('decor/route', initial), /Маршрут изменился/);
  assert.deepEqual(preview(), partial);
  await call('building/move', { buildingId, x: 2, y: 5 });
  const before = structuredClone(getState());
  const quote = preview();
  assert.equal(quote.cost, 150);
  await assert.rejects(call('decor/route', partial), /Маршрут изменился/);
  await assert.rejects(call('decor/route', { ...quote, cost: 1 }), /Маршрут изменился/);
  assert.deepEqual(getState(), before);

  const stock = cityStock(demo);
  const { result, decor } = await call('decor/route', quote);
  assert.deepEqual(result, { sections: 3, cost: 150 });
  assert.deepEqual(cityStock(demo), { ...stock, credits: stock.credits - 150 });
  assert.deepEqual(decor[0], existing);
  assert.ok(decor.every(item => item.type === 'road'));
  assert.deepEqual(decor.slice(1).map(({ x, y }) => ({ x, y })), quote.missing);
  assert.equal(new Set(decor.map(item => item.id)).size, 4);
  const paid = structuredClone(getState());
  assert.equal(preview().cost, 0);
  await assert.rejects(call('decor/route', quote), /уже соединены/);
  await assert.rejects(call('decor/route', preview()), /уже соединены/);
  assert.deepEqual(getState(), paid);
  const { result: removal } = await call('decor/remove', { decorId: decor[1].id });
  assert.equal(removal.refund, 25);
  assert.equal(preview().cost, 50);
});

test('demo Blue Line with too few credits leaves no partially paid road', async () => {
  const demo = start();
  await finishTutorial(demo);
  const { build, call, getState, advance } = demo;
  const { result: { buildingId } } = await build('habitat', 2, 5);
  advance(45);
  const quote = blueLine(getState(), 'Building-mine', buildingId);
  // Spend elsewhere after previewing the route. Leave enough credits for some panels.
  for (const y of [0, 1, 3, 4]) {
    for (const x of [3, 4, 5]) {
      if (getState().state.credits >= quote.cost) await call('decor/place', { type: 'lamp', x, y });
    }
  }
  const before = structuredClone(getState());
  assert.ok(before.state.credits >= 50 && before.state.credits < quote.cost);
  assert.deepEqual(blueLine(before, 'Building-mine', buildingId), quote);
  await assert.rejects(call('decor/route', quote), /Не хватает/);
  assert.deepEqual(getState(), before);
});

// Follow the same six letters, ore contract and paid Blue Line as verify-play.cjs.
async function reachTea() {
  const demo = await finishStation();
  const { project, send, smelt, sell, upgrade, build, advance, getState, call } = demo;
  await send(delivery(project('cargo_route'), 'parts', 30));
  const cargo = 'cargo_route', dawn = 'dawn_district';
  for (const [key, orders] of [[dawn, [3]], [cargo, [2]], [cargo, [4]], [dawn, [6]], [cargo, [6]], [dawn, [6, 3]]]) {
    const first = project(key).stageIndex === 0;
    if (!first) advance(shift);
    for (const cycles of orders) {
      await smelt(cycles);
      advance(first ? cycles * 300 : shift);
    }
    await completeStage(demo, key);
  }
  advance(shift);
  await sell();
  advance(shift);
  for (const cycles of [6, 6, 2]) {
    await smelt(cycles);
    advance(shift);
  }
  await upgrade('hq');
  advance(3600);
  const { result: home } = await build('habitat', 6, 6);
  advance(shift);
  const { result: mine } = await build('mine', 2, 6);
  advance(shift);
  assert.equal(firstShift(getState()).finale, true);
  await call('decor/route', blueLine(getState(), mine.buildingId, home.buildingId));
  return demo;
}

test('the first shift pays for lab III and signal analysis, which boosts only base science on later launches', async t => {
  const demo = await reachTea();
  const { getState, call, smelt, advance, upgrade, refresh } = demo;
  const analyze = () => call('research/start', { researchKey: 'signal_analysis' });
  assert.equal(getState().state.credits, 8618);
  assert.equal(getState().state.parts, 20);
  await assert.rejects(analyze, /центр ур. 3/);

  // The workshop can run during lab upgrades. Pay each batch and each upgrade once.
  for (const [cycles, level, ore, parts, credits, seconds] of [[4, 2, 640, 130, 960, 450], [6, 3, 1030, 210, 1540, 675]]) {
    await smelt(cycles);
    advance(3600);
    const before = cityStock(demo);
    const { result } = await upgrade('research_lab');
    assert.equal(result.targetLevel, level);
    assert.equal(result.seconds, seconds);
    assert.deepEqual(cityStock(demo), { ...before, ore: before.ore - ore, parts: before.parts - parts, credits: before.credits - credits });
    assert.equal(getState().research.enabled, false);
    await assert.rejects(analyze, /работающий исследовательский центр/);
  }
  await smelt(5);
  advance(3600);
  assert.equal(getState().research.labLevel, 3);
  const ready = cityStock(demo);
  assert.equal(ready.credits, 6298);
  assert.equal(ready.parts, 205);
  const { result } = await analyze();
  assert.equal(result.timeSec, 5400);
  const paid = { ...ready, credits: ready.credits - 4200, parts: ready.parts - 180, science: ready.science - 450 };
  assert.deepEqual(cityStock(demo), paid);
  await assert.rejects(analyze, /текущего исследования/);
  assert.deepEqual(cityStock(demo), paid);

  // Identical rolls: 18 science plus 35 for assisting the distress beacon.
  // The first flight lands after the research, but left before it was finished.
  t.mock.method(Math, 'random', () => 0.2);
  const launch = async () => (await call('expedition/start', { expeditionKey: 'local_survey' })).result.id;
  async function collect(expeditionId, base) {
    const run = getState().expeditions.runs.find(item => item.id === expeditionId);
    assert.equal(run.baseReward.science, base);
    const before = getState().state.science;
    const { result } = await call('expedition/resolve', { expeditionId, choiceId: 'assist' });
    assert.equal(result.science, base + 35);
    assert.equal(getState().state.science, before + base + 35);
  }
  advance(4800);
  const earlier = await launch();
  advance(599);
  assert.equal(refresh().research.active.research_key, 'signal_analysis');
  advance(1);
  assert.equal(refresh().research.active, null);
  const completed = cityStock(demo);
  await assert.rejects(analyze, /уже завершено/);
  assert.deepEqual(cityStock(demo), completed);
  assert.equal(refresh().research.completed.filter(key => key === 'signal_analysis').length, 1);
  advance(300);
  await collect(earlier, 18);
  const later = await launch();
  advance(900);
  await collect(later, Math.floor(18 * 1.15));
});
