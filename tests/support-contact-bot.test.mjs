import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { act, createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import * as telegram from '../lib/client/telegram.ts';
import ui from '../scripts/demo/mini-ui.cjs';

// Run the real components, replacing only CSS module imports.
const require = createRequire(import.meta.url);
function compile(name) {
  const source = readFileSync(new URL('../components/' + name + '.tsx', import.meta.url), 'utf8');
  const js = ts.transpileModule(source, {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2023 },
  }).outputText;
  return new Function('require', 'exports', js + '\nreturn exports;')(path => {
    if (path.endsWith('.module.css')) return { default: {} };
    if (path === '@/lib/client/telegram') return telegram;
    if (path === './AccountClosureControls') return compile('AccountClosureControls');
    return require(path);
  }, {});
}
const { SupportContact } = compile('SupportContact');
const { window, document } = ui;
Object.assign(globalThis, { window, document, IS_REACT_ACT_ENVIRONMENT: true });
const { createRoot } = await import('react-dom/client');

async function mount(t) {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  t.after(() => document.body.removeChild(host));
  await act(() => root.render(createElement(SupportContact)));
  return { host, unmount: () => act(() => root.unmount()) };
}

test('email, account proof and legal options work before the bot is available', () => {
  const markup = renderToStaticMarkup(createElement(SupportContact, { authenticated: true }));
  assert.doesNotMatch(markup, /t\.me\/|Написать в поддержку|могут задерживаться/);
  const subject = encodeURIComponent('Colony Games · Поддержка и персональные данные');
  assert.ok(markup.includes(`mailto:colonygamehelpdesk@yandex.com?subject=${subject}`));
  assert.match(markup, /href="\/legal"/);
  assert.match(markup, /Закрытие аккаунта и удаление данных/);
  assert.match(markup, /только на почту поддержки/);
  assert.match(markup, /Получить код для обращения/);
});

test('missing configuration, malformed usernames and failed checks never expose a support link', async t => {
  let reply;
  t.mock.method(globalThis, 'fetch', async () => reply());
  const invalid = [null, 123, '', '  ', 'example_bot', 'Colony_Support', 'https://t.me/otherbot', 'AbcBot?start=bad', 'bad/@bot'];
  for (reply of [
    ...invalid.map(username => () => Response.json({ username })),
    () => Response.json({ username: 'ColonyHelpBot' }, { status: 503 }),
    () => new Response('non-JSON'),
    () => { throw Error('offline'); },
  ]) {
    const { host, unmount } = await mount(t);
    assert.equal(host.querySelector('a[aria-describedby]'), null);
    assert.match(host.textContent, /colonygamehelpdesk@yandex\.com/);
    await unmount();
  }
});

test('the public check sends no credentials, and unmount aborts it even if fetch ignores cancellation', async t => {
  let finish;
  const request = t.mock.method(globalThis, 'fetch', () => new Promise(resolve => { finish = resolve; }));
  const { host, unmount } = await mount(t);
  assert.equal(host.querySelector('a[aria-describedby]'), null);
  assert.equal(request.mock.calls.length, 1);
  const [url, options] = request.mock.calls[0].arguments;
  assert.equal(url, '/api/support/telegram');
  assert.equal(options.method, 'GET');
  assert.equal(options.credentials, 'omit');
  assert.equal(options.referrerPolicy, 'no-referrer');
  assert.equal(options.cache, 'no-store');
  assert.equal(options.redirect, 'error');
  assert.equal(options.headers, undefined);
  assert.equal(options.body, undefined);
  assert.equal(options.signal.aborted, false);
  await unmount();
  assert.equal(options.signal.aborted, true);
  await act(() => finish(Response.json({ username: 'ColonyHelpBot' })));
});

test('only a successful Telegram handoff cancels normal browser navigation', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ username: 'ColonyHelpBot' }));
  const link = 'https://t.me/ColonyHelpBot?start=game';
  const { host, unmount } = await mount(t);
  t.after(async () => { delete window.Telegram; await unmount(); });
  const anchor = host.querySelector('a[aria-describedby]');
  assert.equal(anchor.textContent, 'Написать в поддержку');
  assert.equal(anchor.getAttribute('href'), link);
  assert.equal(anchor.getAttribute('target'), '_blank');
  assert.equal(anchor.getAttribute('rel'), 'noopener noreferrer');
  const hint = host.querySelector(`[id="${anchor.getAttribute('aria-describedby')}"]`);
  assert.match(hint.textContent, /Сообщения в Telegram могут задерживаться/);
  assert.match(hint.textContent, /Не отправляй туда коды и личные данные/);
  assert.match(hint.textContent, /на почту/);
  const click = options => anchor.dispatchEvent({ type: 'click', button: 0, ...options });
  assert.equal(click(), true);
  const calls = [];
  const app = { initData: 'private', version: '6.0', openTelegramLink: url => calls.push(url) };
  window.Telegram = { WebApp: app };
  assert.equal(click(), true);
  app.version = '8.0';
  assert.equal(click({ metaKey: true }), true);
  assert.deepEqual(calls, []);
  assert.equal(click(), false);
  assert.deepEqual(calls, [link]);
  app.openTelegramLink = () => { throw Error('unavailable'); };
  assert.equal(click(), true);
});
