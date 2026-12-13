import assert from 'node:assert/strict';
import test from 'node:test';
import { act, createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { loadComponent } from './render-component.mjs';
import ui from '../scripts/demo/mini-ui.cjs';

const { PulseAligner } = loadComponent('components/PulseAligner.tsx');

test('only the aligned and analyzed recordings reveal the early reply', () => {
  for (const solved of [false, true]) for (const analyzed of [false, true]) {
    const html = renderToStaticMarkup(createElement(PulseAligner, { solved, analyzed, onSolve: assert.fail }));
    assert.equal(html.includes('data-pulse-solved'), solved);
    assert.equal(html.includes('data-pulse-check'), !solved);
    assert.equal(html.includes('data-pulse-reply'), solved && analyzed);
    assert.equal(html.includes('на одно деление раньше'), solved && analyzed);
    assert.equal(html.match(/<circle /g).length, solved && analyzed ? 2 : 1);
    assert.match(html, /Полюс. Импульсы на делениях 6, 9, 13, 16/);
    if (solved) assert.ok(html.includes('Каска Лиды. Импульсы на делениях 6, 9, 13' + (analyzed ? ', 15.' : '.')));
  }
});

test('moving the tape and checking a partial match never complete the puzzle', async t => {
  const { window, document } = ui;
  Object.assign(globalThis, { window, document, IS_REACT_ACT_ENVIRONMENT: true });
  const { createRoot } = await import('react-dom/client');
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  t.after(async () => { await act(() => root.unmount()); document.body.removeChild(host); });
  let calls = 0;
  const render = () => act(() => root.render(createElement(PulseAligner, {
    solved: calls > 0, analyzed: true, onSolve: () => { calls++; },
  })));
  const find = id => host.querySelector('[data-pulse-' + id + ']');
  const tap = id => act(() => find(id).click());
  const matches = () => Number(find('matches').getAttribute('data-pulse-matches'));
  await render();
  assert.equal(matches(), 0);
  assert.equal(find('left').getAttribute('aria-label'), 'Сдвинуть влево');
  assert.equal(find('right').getAttribute('aria-label'), 'Сдвинуть вправо');
  await tap('check');
  assert.match(find('hint').textContent, /влево/);
  await tap('left');
  assert.equal(find('hint'), null);
  await tap('left');
  assert.equal(matches(), 3);
  assert.equal(find('reply'), null);
  for (let step = 0; step < 4; step++) await tap('left');
  assert.ok(find('left').disabled);
  await tap('check');
  assert.equal(matches(), 1);
  assert.match(find('hint').textContent, /вправо/);
  for (let step = 0; step < 8; step++) await tap('right');
  assert.ok(find('right').disabled);
  await tap('check');
  assert.equal(calls, 0);
  for (let step = 0; step < 4; step++) await tap('left');
  assert.equal(calls, 0);
  await tap('check');
  assert.equal(calls, 1);
  await render();
  assert.ok(find('reply'));
  assert.equal(find('check'), null);
});
