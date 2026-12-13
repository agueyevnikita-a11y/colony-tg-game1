import assert from 'node:assert/strict';
import test from 'node:test';
import { act, createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { loadComponent } from './render-component.mjs';
import ui from '../scripts/demo/mini-ui.cjs';

const { EchoJournal, useEchoAlignment } = loadComponent('components/EchoJournal.tsx');
const view = (plan, props = {}) => renderToStaticMarkup(h(EchoJournal, {
  plan, busy: false, solved: false, freeCells: 12, queueFull: false, earnings: { action: 'contracts', label: 'К контрактам' },
  onAction: assert.fail, onSolve: assert.fail, onWorkshop: assert.fail, onRefresh: assert.fail, ...props,
}));

test('old colonies can compare the tapes after researching and never pay twice', () => {
  const complete = { phase: 'complete' };
  const existing = view(complete);
  assert.match(existing, /1\/2.*Сравнить две записи.*Спектральный анализ изучен/s);
  assert.doesNotMatch(existing, /data-echo-ending|data-echo-next|data-pulse-reply|data-echo-workshop/);
  const solved = view(complete, { solved: true });
  assert.match(solved, /2\/2.*Вторая площадка.*data-pulse-reply.*data-echo-ending.*К экспедициям/s);
  assert.doesNotMatch(solved, /data-echo-next|data-echo-workshop/);
  const pending = view({ phase: 'analyzing', endsAt: new Date(Date.now() + 90000).toISOString() }, { solved: true });
  assert.match(pending, /Спектральный анализ оплачен.*Осталось/);
  assert.doesNotMatch(pending, /data-pulse-reply|data-echo-next|data-echo-ending/);
});

test('a blocked site or storage opens guidance instead of offering another batch', () => {
  const plan = { phase: 'build', targetLevel: 1, cost: { ore: 400, parts: 80, credits: 600 }, seconds: 300,
    missing: { parts: 80 }, capacityMissing: {}, queuedParts: 0, partsToProduce: 80 };
  const noSpace = view(plan, { freeCells: 0 });
  assert.match(noSpace, /нужна свободная клетка/);
  assert.doesNotMatch(noSpace, /data-echo-workshop|data-echo-next/);
  const small = view({ ...plan, capacityMissing: { parts: 5 } });
  assert.match(small, /Проверить вместимость/);
  assert.doesNotMatch(small, /data-echo-workshop/);
  assert.match(view({ phase: 'refresh' }), /Обновить данные/);
});

test('alignment is scoped to the current player, survives a reopen and never touches storage in the demo', async t => {
  const { window, document } = ui;
  Object.assign(globalThis, { window, document, IS_REACT_ACT_ENVIRONMENT: true });
  const saved = new Map();
  let requests = 0, denied = false;
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() {
    requests++;
    if (denied) throw Error('disabled');
    return { getItem: key => saved.get(key), setItem: (key, value) => saved.set(key, value) };
  } });
  const { createRoot } = await import('react-dom/client');
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  t.after(async () => {
    await act(() => root.unmount());
    document.body.removeChild(host);
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  });
  function Reader({ owner, offline }) {
    const alignment = useEchoAlignment(owner, offline);
    return h('button', { onClick: alignment.solve }, String(alignment.solved));
  }
  async function enter(owner, offline = false) {
    await act(() => root.render(h(Reader, { owner, offline })));
    return host.textContent;
  }
  const solve = () => act(() => host.querySelector('button').click());
  assert.equal(await enter('one'), 'false');
  await solve();
  assert.equal(saved.size, 1);
  assert.equal(await enter('two'), 'false');
  assert.equal(await enter('one'), 'true');
  const baseline = requests;
  assert.equal(await enter('demo', true), 'false');
  await solve();
  assert.equal(host.textContent, 'true');
  assert.equal(requests, baseline);
  denied = true;
  assert.equal(await enter('private'), 'false');
  await solve();
  assert.equal(host.textContent, 'true');
  assert.equal(saved.size, 1);
});
