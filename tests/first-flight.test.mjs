import assert from 'node:assert/strict';
import test from 'node:test';
import { EXPEDITIONS } from '../lib/game/expeditions.ts';
import { firstFlight } from '../lib/game/first-flight.ts';

const now = Date.UTC(2026, 11, 13);
const stamp = seconds => new Date(now + seconds * 1000).toISOString();
const active = seconds => ({ status: 'active', completes_at: stamp(seconds) });
const catalog = EXPEDITIONS.map(route => ({ ...route, unlocked: true })).reverse();
const snapshot = { enabled: true, slots: 1, activeCount: 0, runs: [], recent: [], catalog };
const input = { expeditions: snapshot, started: '0', completed: '0', launches: true, unlocked: true, hqLevel: 3, centerStatus: 'active', now };
const guide = (data = {}, state = {}) => firstFlight({ ...input, expeditions: { ...snapshot, ...data }, ...state });

test('only a settled expedition finishes the guide, including legacy history and bigint counters', () => {
  for (const completed of [1, '1', '127']) assert.equal(guide({}, { completed }).kind, 'done');
  assert.equal(guide({ recent: [{ status: 'claimed', result: null }] }).kind, 'done');
  assert.equal(guide({ recent: [{ reward_claimed: true }] }, { launches: false }).kind, 'done');
  assert.equal(guide({ runs: [{ status: 'claimed' }] }).kind, 'done');
  assert.equal(guide({ runs: [active(60)] }, { completed: '2' }).kind, 'done');
  assert.equal(guide({}, { started: '1' }).kind, 'refresh');
});

test('a new launch requires the feature, HQ, access grant and working center', () => {
  assert.equal(guide({}, { expeditions: undefined }).kind, 'unavailable');
  assert.equal(guide({}, { launches: false }).kind, 'unavailable');
  assert.equal(guide({}, { hqLevel: 2 }).kind, 'research');
  assert.equal(guide({}, { unlocked: false }).kind, 'research');
  for (const centerStatus of [undefined, 'building', 'upgrading']) {
    assert.equal(guide({ enabled: false }, { centerStatus }).kind, 'build');
  }
  assert.equal(guide({ enabled: false }).kind, 'refresh');
});

test('legacy access needs no second technology check and the short flight uses the live quote', () => {
  assert.deepEqual(guide(), { kind: 'launch', route: { name: 'Локальная разведка', cost: { energy: 150 }, durationSec: 900 } });
  const updated = { key: 'local_survey', name: 'Пробный вылет', cost: { energy: 175, parts: 2 }, durationSec: 420, unlocked: true };
  const result = guide({ catalog: [updated] });
  assert.deepEqual(result.route, { name: updated.name, cost: updated.cost, durationSec: updated.durationSec });
  assert.notEqual(result.route.cost, updated.cost);
});

test('missing route data, invalid prices and occupied slots cannot prompt payment', () => {
  for (const patch of [{ slots: 0 }, { activeCount: 1 }, { runs: undefined }, { catalog: [] }, { catalog: undefined }]) {
    assert.equal(guide(patch).kind, 'refresh');
  }
  const local = catalog.find(route => route.key === 'local_survey');
  for (const patch of [{ unlocked: false }, { durationSec: 0 }, { name: '' }, { cost: undefined },
    { cost: {} }, { cost: { energy: -1 } }, { cost: { energy: '150' } }, { cost: { crystals: 30 } }]) {
    assert.equal(guide({ catalog: [{ ...local, ...patch }] }).kind, 'refresh');
  }
});

test('a returned crew takes priority over an active flight even if new launches are paused', () => {
  const paused = { launches: false, unlocked: false, centerStatus: 'upgrading', started: 2 };
  for (const status of ['ready', 'event']) {
    assert.deepEqual(guide({ enabled: false, runs: [active(20), { status }], activeCount: 2 }, paused), { kind: status });
  }
  assert.equal(guide({ runs: [{ status: 'event' }, { status: 'ready' }] }).kind, 'event');
});

test('the earliest active flight remains visible and an elapsed or invalid timer needs a server check', () => {
  const runs = Object.freeze([active(1800), active(90)]);
  assert.deepEqual(guide({ runs, activeCount: 2, slots: 3 }, { launches: false, started: '2' }),
    { kind: 'active', endsAt: stamp(90) });
  for (const run of [active(0), active(-1), { status: 'active' }, { status: 'active', completes_at: 'invalid' }, null]) {
    assert.equal(guide({ runs: [active(10), run] }).kind, 'refresh');
  }
});
