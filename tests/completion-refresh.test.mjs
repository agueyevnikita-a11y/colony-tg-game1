import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement, act } from 'react';
import { loadComponent } from './render-component.mjs';
import ui from '../scripts/demo/mini-ui.cjs';

const { nextCompletionDelay, useCompletionRefresh } = loadComponent('lib/client/use-completion-refresh.ts');
const now = Date.UTC(2026, 11, 12, 12);
const iso = ms => new Date(now + ms).toISOString();
const job = (ms, status) => ({ completes_at: iso(ms), status });

test('one check for the closest event, ignoring jobs that remained after the last tick', () => {
  const game = {
    state: { last_tick_at: iso(0) },
    buildings: [job(200, 'active'), job(4000, 'upgrading'), job(5000, 'building')],
    activeJobs: [job(-1000), job(0), job(3000), job(3000), { completes_at: 'invalid' }],
    research: { active: job(2000) },
    expeditions: { runs: [job(100, 'ready'), job(1000, 'active')] },
    contractsInfo: { enabled: true, nextAt: iso(6000) },
  };
  for (let n = 1; n <= 6; n++) {
    assert.equal(nextCompletionDelay(game, now + 1000 * (n - 1)), 1350);
    game.state.last_tick_at = iso(1000 * n);
  }
  assert.equal(nextCompletionDelay(game, now + 6000), null);
  assert.equal(nextCompletionDelay({ activeJobs: [job(-50)] }, now), null);
  assert.equal(nextCompletionDelay({ state: { last_tick_at: iso(0) }, activeJobs: [job(100)] }, now + 400), 350);
  assert.equal(nextCompletionDelay({ state: { last_tick_at: iso(0) }, activeJobs: [job(100)] }, now + 3600000), 450);
});

const { window, document } = ui;
Object.assign(globalThis, { window, document, IS_REACT_ACT_ENVIRONMENT: true });
const { createRoot } = await import('react-dom/client');

test('the game schedules only one background check, cancels old timers and skips inactive sessions', async t => {
  const pending = new Map();
  let id = 0;
  t.mock.method(window, 'setTimeout', (fn, delay) => { pending.set(++id, { fn, delay }); return id; });
  t.mock.method(window, 'clearTimeout', key => pending.delete(key));
  t.mock.method(Date, 'now', () => now);
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true, writable: true });
  document.visibilityState = 'visible';
  const refresh = t.mock.fn(async () => null);
  function Probe({ game, busy }) {
    useCompletionRefresh(game, busy, refresh);
    return null;
  }
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  const render = (game, busy = false) => act(() => root.render(createElement(Probe, { game, busy })));
  const fire = () => {
    assert.equal(pending.size, 1);
    const [key, timer] = [...pending][0];
    pending.delete(key);
    timer.fn();
  };
  t.after(async () => {
    await act(() => root.unmount());
    document.body.removeChild(host);
    delete navigator.onLine;
    assert.equal(pending.size, 0);
  });
  const first = { activeJobs: [job(50), job(50)] };
  await render(first);
  assert.equal(pending.size, 1);
  await render({ buildings: [job(200, 'building')] });
  assert.equal(pending.size, 1);
  assert.equal([...pending.values()][0].delay, 550);
  fire();
  assert.deepEqual(refresh.mock.calls.map(call => call.arguments), [[true]]);
  await render(first);
  await render(first, true);
  assert.equal(pending.size, 0);
  await render({ ...first, limited: true });
  assert.equal(pending.size, 0);
  await render(first);
  document.visibilityState = 'hidden';
  fire();
  document.visibilityState = 'visible';
  await render({ ...first });
  navigator.onLine = false;
  fire();
  navigator.onLine = true;
  await render({ ...first });
  window.Telegram = { WebApp: { isActive: false } };
  fire();
  delete window.Telegram;
  assert.equal(refresh.mock.callCount(), 1);
  await render(first);
});
