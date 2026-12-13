import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { loadComponent } from './render-component.mjs';

const { createTutorialDemo } = loadComponent('scripts/demo/tutorial-demo.js');
const { BUILDINGS } = loadComponent('lib/game/config.ts');
const { SUPPLY_PROJECTS, SUPPLY_PROJECT_RESOURCES } = loadComponent('lib/game/supply-projects.ts');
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

// Reach level three with only the public demo actions. Extra shifts fund each project's parts.
async function reachBase(demo) {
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
