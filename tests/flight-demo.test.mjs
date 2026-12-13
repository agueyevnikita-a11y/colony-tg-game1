import assert from 'node:assert/strict';
import test from 'node:test';
import { loadComponent } from './render-component.mjs';

const { createTutorialDemo } = loadComponent('scripts/demo/tutorial-demo.js');
const { firstFlight } = loadComponent('lib/game/first-flight.ts');
const { expeditionByKey } = loadComponent('lib/game/expeditions.ts');
const survey = expeditionByKey('local_survey');
const hour = 3600;

// Use the same buttons, cells and time steps as the standalone playthrough. No fixture balances.
async function prepareLaunch() {
  const { getState, advance, api, refresh } = createTutorialDemo(Date.UTC(2026, 0, 1));
  const call = (action, data) => api('/api/game/' + action, data);
  const claim = () => call('tutorial/claim');
  const build = (type, x, y) => call('build', { type, x, y });
  const upgrade = () => call('building/upgrade', { buildingId: 'Building-hq' });
  const study = researchKey => call('research/start', { researchKey });
  const sell = () => call('contracts/complete', { contractId: getState().contracts[0].id });
  const smelt = cycles => call('foundry/start', {
    buildingId: 'Building-foundry', cycles, link: 'ore', mode: 'standard', recipe: 'standard_alloy',
  });
  const launch = () => call('expedition/start', { expeditionKey: survey.key });
  const receive = (expeditionId, choiceId) => call('expedition/resolve', { expeditionId, choiceId });
  const center = () => build('expedition_center', 3, 1);
  const progress = () => {
    const game = getState();
    return firstFlight({
      expeditions: game.expeditions, launches: game.flags.expeditions, unlocked: game.unlocks.expeditions.unlocked,
      started: game.stats.expeditions_started, completed: game.stats.expeditions_completed, hqLevel: game.state.hq_level,
      centerStatus: game.buildings.find(b => b.type === 'expedition_center')?.status,
      now: Date.parse(game.expeditions.runs[0]?.started_at ?? '2026-01-01'),
    }).kind;
  };

  await api('/api/profile/update', { colonyName: 'Луна 01' });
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
  await upgrade();
  advance(300);
  await claim();
  await smelt(3);
  advance(900);
  await build('research_lab', 1, 1);
  advance(1500);
  await study('basic_theory');
  advance(300);
  await smelt(1);
  advance(8 * hour);
  await sell();
  await study('extraction_ai');
  advance(hour);
  assert.equal(progress(), 'research');
  await assert.rejects(study('expedition_protocols'), /база ур. 3/);
  await smelt(5);
  advance(8 * hour);
  await upgrade();
  advance(8 * hour);
  advance(8 * hour);
  await sell();
  await sell();
  await smelt(5);
  await study('expedition_protocols');
  await assert.rejects(center, /закрыто/);
  await assert.rejects(launch, /протоколы/);
  advance(hour);
  assert.equal(progress(), 'build');
  await center();
  await assert.rejects(launch, /центр экспедиций/);
  advance(900);
  assert.equal(progress(), 'launch');
  assert.equal(getState().expeditions.slots, 1);
  const ready = getState();
  await assert.rejects(call('expedition/start', { expeditionKey: 'orbital_ruins' }), /Локальная разведка/);
  assert.equal(getState(), ready);
  return { getState, advance, launch, receive, smelt, refresh, sell, progress };
}

test('survey ends the first story only after a real claim, and duplicate requests settle once', async t => {
  const { getState, advance, launch, receive, refresh, progress } = await prepareLaunch();
  const energy = getState().state.energy;
  const { result: { id } } = await launch();
  const started = getState();
  assert.equal(started.state.energy, energy - survey.cost.energy);
  assert.equal(started.stats.expeditions_started, 1);
  assert.equal(started.expeditions.runs[0].baseReward, null);
  assert.equal(started.expeditions.runs[0].event, null);
  assert.equal(progress(), 'active');
  await assert.rejects(launch, /слоты/);
  assert.equal(getState(), started);
  advance(survey.durationSec - 1);
  await assert.rejects(receive(id, 'decode'), /не вернулась/);
  advance(1);
  assert.equal(progress(), 'event');
  const returned = refresh();
  const run = returned.expeditions.runs[0];
  assert.equal(returned.stats.expeditions_completed, 0);
  assert.equal(run.event.title, 'Неизвестный зонд');
  await assert.rejects(launch, /слоты/);
  await assert.rejects(receive(id), /решение/);
  await assert.rejects(receive(id, 'recover'), /ресурсов/);
  assert.equal(getState(), returned);
  const [first, repeated] = await Promise.all([receive(id, 'decode'), receive(id, 'decode')]);
  assert.deepEqual(repeated.result, first.result);
  assert.equal(first.result.science, run.baseReward.science + 75);
  for (const resource of ['science', 'credits', 'ore', 'parts', 'crystals']) {
    assert.equal(getState().state[resource], returned.state[resource] + first.result[resource], resource);
  }
  assert.equal(progress(), 'done');
  assert.equal(getState().expeditions.activeCount, 0);
  assert.equal(getState().stats.expeditions_completed, 1);
  assert.deepEqual(getState().expeditions.recent[0].result, first.result);
  assert.ok(getState().expeditions.artifacts.every(item => item.count === 0));
  await assert.rejects(receive(id, 'recover'), /другое решение/);
  // Later flights may return without an event. A choice from the previous flight must not apply.
  t.mock.method(Math, 'random', () => 0.9);
  const second = await launch();
  assert.equal(progress(), 'done');
  assert.equal(getState().stats.expeditions_started, 2);
  advance(survey.durationSec);
  assert.equal(getState().expeditions.runs[0].status, 'ready');
  await assert.rejects(receive(second.result.id, 'decode'), /не требуется/);
  const normal = await receive(second.result.id);
  assert.equal(normal.result.choiceId, null);
  assert.equal(getState().stats.expeditions_completed, 2);
});

test('the paid decision spends parts and awards a signal fragment exactly once', async () => {
  const { getState, advance, launch, receive, smelt } = await prepareLaunch();
  await smelt(1);
  const { result: { id } } = await launch();
  advance(survey.durationSec);
  const stock = getState().state;
  const { result } = await receive(id, 'recover');
  assert.equal(result.artifactId, 'signal_fragment');
  await receive(id, 'recover');
  assert.equal(getState().state.parts, stock.parts - 30);
  assert.equal(getState().state.credits, stock.credits + result.credits);
  assert.equal(getState().expeditions.artifacts.find(item => item.id === result.artifactId).count, 1);
  assert.equal(getState().stats.artifacts_found, 1);
  assert.equal(getState().stats.unique_artifacts_found, 1);
});

test('a full warehouse keeps the survey pending until the entire cargo fits', async () => {
  const { getState, advance, launch, receive, sell, progress } = await prepareLaunch();
  const { result: { id } } = await launch();
  for (let i = 0; i < 4; i++) advance(8 * hour);
  const full = getState();
  assert.equal(full.state.ore, full.caps.ore);
  await assert.rejects(receive(id, 'decode'), /складе/);
  assert.equal(getState(), full);
  assert.equal(progress(), 'event');
  await sell();
  const ore = getState().state.ore;
  const { result } = await receive(id, 'decode');
  assert.equal(getState().state.ore, ore + result.ore);
  assert.equal(progress(), 'done');
});
