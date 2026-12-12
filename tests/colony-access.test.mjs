import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement, act } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { loadComponent } from './render-component.mjs';
import ui from '../scripts/demo/mini-ui.cjs';

const { InviteEntry, publicAccessNotice, PublicAccessNotice } = loadComponent('components/ColonyAccess.tsx');
const ok = { service: 'colony', ok: true, maintenance: false, betaRequired: true };

test('the public hint distinguishes closed testing, open entry, maintenance and unknown status', () => {
  assert.match(publicAccessNotice(ok), /Закрытый тест.*первого входа.*уже активировал/i);
  assert.match(publicAccessNotice({ ...ok, betaRequired: false }), /без кода/);
  const offline = publicAccessNotice({ ...ok, maintenance: true });
  assert.match(offline, /технические работы/);
  assert.doesNotMatch(offline, /код/);
  for (const bad of [undefined, null, false, {}, { ok: true }, { ...ok, ok: false }, { ...ok, service: 'other' },
    { ...ok, maintenance: 'false' }, { ...ok, betaRequired: null }]) assert.equal(publicAccessNotice(bad), '');
});

test('the code prompt identifies the field, explains referrals and does not ask for a support code', () => {
  const panel = renderToStaticMarkup(createElement(InviteEntry, { busy: false }));
  assert.match(panel, /<label for="beta-invite">Код приглашения<\/label>/);
  assert.match(panel, /<input id="beta-invite".*autoComplete="off"/i);
  assert.match(panel, /type="submit"[^>]+disabled/);
  assert.match(panel, /Ссылка от друга сама по себе не открывает доступ/);
  assert.match(panel, /Код для обращения в поддержку не подходит/);
  assert.doesNotMatch(panel, /<form[^>]+action=|telegramUser|Telegram ID/);
});

const { window, document } = ui;
Object.assign(globalThis, { window, document, IS_REACT_ACT_ENVIRONMENT: true });
const { createRoot } = await import('react-dom/client');

async function mount(t, component, props) {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  t.after(async () => {
    await act(() => root.unmount());
    document.body.removeChild(host);
  });
  await act(() => root.render(createElement(component, props)));
  return host;
}

test('rechecking access needs no code, failed redemption can be corrected and a granted code is never resubmitted', async t => {
  const submitted = [];
  let checks = 0;
  let finish;
  const host = await mount(t, InviteEntry, {
    busy: false,
    onRefresh: async () => { checks++; return null; },
    onRedeem: async code => {
      submitted.push(code);
      if (code === 'BAD!') throw Error('Код недействителен');
      await new Promise(resolve => { finish = resolve; });
    },
  });
  const click = selector => act(async () => { host.querySelector(selector).click(); });
  const input = value => act(async () => { host.querySelector('input').input(value); });
  await click('button.secondary');
  assert.equal(checks, 1);
  assert.deepEqual(submitted, []);
  await input(' abc  ');
  assert.ok(host.querySelector('button[type="submit"]').disabled);
  await input('bad!');
  await click('button[type="submit"]');
  assert.equal(host.querySelector('[role="alert"]').textContent, 'Код недействителен');
  await input(' col-1234 ');
  assert.equal(host.querySelector('[role="alert"]'), null);
  const form = host.querySelector('form');
  await act(async () => {
    form.dispatchEvent({ type: 'submit' });
    form.dispatchEvent({ type: 'submit' });
  });
  assert.ok(host.querySelector('button.secondary').disabled);
  assert.deepEqual(submitted, ['BAD!', 'COL-1234']);
  await act(async () => finish());
  assert.equal(checks, 2);
  assert.match(host.textContent, /Доступ открыт/);
  assert.equal(host.querySelector('input'), null);
  await click('button.secondary');
  assert.equal(checks, 3);
  assert.equal(submitted.length, 2);
});

test('a public status check sends no credentials and leaves no state on a failed response', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    calls.push({ url, opts });
    return { ok: calls.length === 1, json: async () => ok };
  });
  const success = await mount(t, PublicAccessNotice, {});
  assert.match(success.textContent, /Закрытый тест/);
  const failure = await mount(t, PublicAccessNotice, {});
  assert.equal(failure.textContent, '');
  assert.equal(calls.length, 2);
  for (const { url, opts } of calls) {
    assert.equal(url, '/api/health');
    assert.equal(opts.credentials, 'omit');
    assert.equal(opts.cache, 'no-store');
    assert.equal(opts.redirect, 'error');
    assert.equal(opts.body, undefined);
  }
});
