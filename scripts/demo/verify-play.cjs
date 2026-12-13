'use strict';
// A smoke test for the trusted client bundle from build-play.cjs. It does not test browser layout.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { document, window } = require('./mini-ui.cjs');

const html = fs.readFileSync(process.argv[2] ?? 0, 'utf8');
const js = html.match(/<script>([\s\S]+?)<\/script>/)[1];
const policy = html.match(/Content-Security-Policy" content="([^"]+)"/)[1];
const directives = policy.split(';').map(rule => rule.trim());
assert.ok(directives.includes(`script-src 'sha256-${createHash('sha256').update(js).digest('base64')}'`));
for (const rule of ["default-src 'none'", "connect-src 'none'", "form-action 'none'", "base-uri 'none'", "img-src data:"]) {
  assert.ok(directives.includes(rule), 'Missing policy rule ' + rule);
}
assert.ok(!policy.includes('unsafe-eval'));

const attempts = [];
const trap = name => () => {
  attempts.push(name);
  throw new Error('Forbidden ' + name);
};
const context = {
  window, document, console, structuredClone, setImmediate, setTimeout, clearTimeout, queueMicrotask,
  AbortController, URL, URLSearchParams, crypto: globalThis.crypto, ResizeObserver: class { observe() {} disconnect() {} },
  Node: window.Node, Element: window.Element, HTMLElement: window.HTMLElement, HTMLInputElement: window.HTMLInputElement,
  HTMLDialogElement: window.HTMLDialogElement, HTMLDetailsElement: window.HTMLDetailsElement,
  requestAnimationFrame: window.requestAnimationFrame,
  cancelAnimationFrame: window.cancelAnimationFrame, getComputedStyle: window.getComputedStyle,
};
for (const target of [context, window]) {
  for (const name of ['Telegram', 'localStorage', 'sessionStorage', 'indexedDB']) {
    Object.defineProperty(target, name, { get: trap(name), configurable: true });
  }
  for (const name of ['fetch', 'XMLHttpRequest', 'WebSocket', 'open']) target[name] = trap(name);
}

const host = document.body.appendChild(document.createElement('div'));
host.className = 'playRoot';
const wait = (milliseconds = 32) => new Promise(resolve => setTimeout(resolve, milliseconds));
const text = el => (el?.textContent || '').replace(/\s+/g, ' ').trim();
const label = el => el.getAttribute('aria-label') || text(el);

function visible(el) {
  const active = host.querySelector('dialog[open]');
  if (active && !active.contains(el)) return false;
  for (let p = el; p?.nodeType === 1; p = p.parentNode) {
    if (p.hidden || p.inert || (p.localName === 'dialog' && !p.open)) return false;
    if (p.localName === 'details' && !p.open && !p.querySelector('summary')?.contains(el) && p !== el) return false;
  }
  return el.isConnected;
}
const find = query => host.querySelectorAll(query).filter(visible);
const buttons = () => find('button').map(el => (el.disabled ? '!' : '') + label(el)).filter(s => !s.includes('Пустая клетка'));

let actions = 0;
async function tap(pattern, query = 'button', within) {
  const hits = find(query).filter(el => !within || el.closest(within)).filter(el => pattern instanceof RegExp ? pattern.test(label(el)) : label(el) === pattern);
  assert.equal(hits.length, 1, 'Expected one ' + pattern + ', got ' + hits.length + ' among ' + JSON.stringify(buttons()));
  const [button] = hits;
  assert.ok(!button.disabled, 'Disabled ' + pattern);
  button.click();
  actions++;
  await wait();
  assert.equal(find('.demoFailed').length, 0);
}

async function run() {
  new vm.Script(js, { filename: 'Colony-Play.html' }).runInNewContext(context);
  await wait(180);
  const field = find('input').find(el => el.name === 'colonyName');
  assert(field, 'Missing colony name');
  assert(find('img')[0].getAttribute('src').startsWith('data:image/webp;base64,'));
  field.input('Л');
  await wait();
  await tap('Основать колонию');
  assert.equal(find('[role="alert"]').length, 1);
  field.input('Луна 01');
  await wait();
  await tap('Основать колонию');
  assert.match(text(host), /без сохранения/i);
  const journal = () => find('.signalJournal')[0];
  assert.equal(journal().getAttribute('data-story-chapter'), '1');
  assert.equal(find('.signalLog').length, 0);
  assert.doesNotMatch(text(journal()), /самописец|Расшифровка/);
  await tap('Забрать запас');
  await tap('Подсказка', 'summary');
  await tap('Выбрать место');
  await tap(/^Пустая клетка 2, 3/);
  await tap('Другое место');
  await tap(/^Пустая клетка 2, 3/);
  await tap('Построить здесь');
  assert.match(text(host), /Строительство начато/);
  await tap('+5 мин');
  assert.doesNotMatch(text(host), /Строительство начато/);
  await tap('Забрать награду');
  await tap('К цехам');
  await tap(/^Запустить( плавку)? · 1 цикл$/);
  await tap(/К награде/);
  await tap('Забрать награду');
  assert.match(text(find('.tutorialStep')[0]), /5 мин/);
  await tap(/Три импульса/, 'summary');
  assert.match(text(find('.signalLog')[0]), /самописец поймал три коротких импульса/);
  assert.doesNotMatch(text(journal()), /грузовой частоте/);
  await tap(/Три импульса/, 'summary');
  await tap('К очереди');
  await tap('+5 мин');
  await tap('Карта');
  await tap('Выбрать место');
  await tap(/^Пустая клетка 4, 3/);
  await tap('Построить здесь');
  assert.match(text(host), /Строительство начато/);
  await tap('+5 мин');
  assert.doesNotMatch(text(host), /Строительство начато/);
  await tap('Забрать награду');
  await tap('К контрактам');
  assert.ok(find('.contractLeastOre').length);
  await tap('Выполнить контракт', 'button[data-contract-action="contract-0"]');
  await tap('К награде на карте');
  await tap('Забрать награду');
  await tap('Открыть базу');
  await tap('Улучшить до ур. 2');
  await tap('Закрыть действия на карте');
  await tap('+5 мин');
  assert.match(text(find('.tutorialStep')[0]), /350/);
  assert.match(text(find('.tutorialStep')[0]), /15/);
  await tap('Забрать награду');
  assert.equal(find('.tutorialStep').length, 0);
  assert.match(text(host), /обучение пройдено/i);
  assert.equal(journal().getAttribute('data-story-chapter'), '2');
  assert.match(text(journal()), /грузовой частоте/);
  // One graduation award covers the recommended batch plus the lab on this route.
  assert.match(text(find('.labOrderEstimate')[0]), /3 цикла.*105 деталей.*655 руды/);
  await tap(/^Шахта, уровень 1/);
  assert.match(text(find('.labSpendingNotice')[0]), /плавку и исследовательский центр/);
  await tap('Закрыть действия на карте');
  await tap('Где взять ресурсы', 'summary');
  await tap('Рассчитать производство');
  await tap(/^Подставить 3 цикла/);
  assert.match(text(find('.productionIngredients')[0]), /255 руды.*120 энергии/);
  await tap('К цели на карте');
  await tap('К цехам');
  await tap(/^Подставить 3 цикла/);
  assert.match(text(find('[data-production-lab-goal]')[0]), /На стройку оставь 400 руды/);
  assert.match(text(find('.productionIngredients')[0]), /255 руды.*120 энергии/);
  assert.match(text(find('.productionImpact')[0]), /После запуска останется/);
  await tap(/^Запустить( плавку)? · 3 цикла$/);
  assert.ok(buttons().includes('Добавить в очередь · 1 цикл'));
  await tap('К цели на карте');
  assert.ok(buttons().includes('К очереди'));
  assert.match(text(find('.colonyNextStep')[0]), /Плавка оплачена/);
  for (let i = 0; i < 3; i++) await tap('+5 мин');
  assert.match(text(find('.goalFunded')[0]), /Все ресурсы для стройки на складе/);
  await tap('Выбрать место');
  await tap(/^Пустая клетка 2, 2/);
  await tap('Построить здесь');
  await tap('+5 мин');
  assert.match(text(find('.playNotice')[0]), /Исследовательский центр/);
  assert.match(text(find('.colonyNextStep')[0]), /скорости науки хватит/);
  for (let i = 0; i < 4; i++) await tap('+5 мин');
  assert.match(text(find('.goalFunded')[0]), /Науки и кредитов хватает для запуска/);
  await tap('К технологии');
  await tap('Начать исследование «Прикладная ксенология»');
  assert.ok(find('.researchCurrent').length);
  await tap('+5 мин');
  assert.ok(!find('.researchCurrent').length);
  assert.match(text(find('.playNotice')[0]), /Прикладная ксенология.+\+10%/);
  await tap('Город', 'button.tab');
  await tap('Карта', 'button.sectionTab');
  assert.match(text(find('.colonyNextStep')[0]), /Адаптивная добыча/);
  assert.equal(journal().getAttribute('data-story-chapter'), '3');
  await tap(/Три импульса/, 'summary');
  assert.doesNotMatch(text(journal()), /Экспедиционные протоколы|К экспедициям|четвёртый удар/);
  await tap(/Проверить шахту/);
  assert(find('[data-research-target="extraction_ai"]').length);
  await tap('К производству деталей', 'button', '.researchPlanActions');
  assert.match(text(find('[data-story-goal="research"]')[0]), /Адаптивная добыча/);
  await tap(/^Подставить 1 цикл/);
  await tap(/^Запустить( плавку)? · 1 цикл$/);
  await tap('К цели на карте');
  for (let hour = 0; hour < 9; hour++) await tap('+1 ч');
  await tap('К технологии');
  await tap('Кредиты за контракты', 'button', '.researchPlanActions');
  const oreContract = find('button').find(el => el.getAttribute('data-contract-action')?.startsWith('contract-0-'));
  assert(oreContract);
  await tap('Выполнить контракт', 'button[data-contract-action="' + oreContract.getAttribute('data-contract-action') + '"]');
  await tap('Карта', 'button.sectionTab');
  await tap('К технологии');
  await tap('Начать исследование «Адаптивная добыча»', 'button', '.researchPlanActions');
  await tap('Город', 'button.tab');
  await tap('Карта', 'button.sectionTab');
  assert.doesNotMatch(text(journal()), /четвёртый удар/);
  await tap('+1 ч');
  assert.match(text(journal()), /четвёртый удар/);
  assert.match(text(find('.colonyNextStep')[0]), /Энергетическая решётка/);
  await tap('Магазин');
  assert.ok(find('.playNotice').length);
  await tap('Связи');
  assert.ok(find('.playNotice').length);
  await tap('Развитие', 'button.tab');
  await tap('Исследования', 'button.sectionTab');
  await tap('Сменить цель');
  await tap(/^Глубинная шахта/, 'button[data-research-goal="deep_drilling"]');
  assert(find('[data-research-target="deep_drilling"]').length);
  assert.ok(!find('button[data-research-goal="expedition_protocols"]').length);
  await tap(/^Экспедиции/, 'button.sectionTab');
  assert.match(text(find('.playNotice')[0]), /полной игре/);
  await tap('Задания', 'button.tab');
  await tap(/^Рынок/, 'button.tab');
  assert.match(text(find('.playNotice')[0]), /полной игре/);
  await tap('Город', 'button.tab');
  await tap('Начать заново');
  await tap('Отмена');
  await tap('Начать заново');
  await tap('Сбросить');
  assert.ok(find('input').find(el => el.name === 'colonyName')?.value !== 'Луна 01');
  assert(find('dialog[open]').length);
  assert.doesNotMatch(text(host.querySelector('.signalJournal')), /четвёртый удар/);
  assert.deepEqual(attempts, []);
  console.log('Offline play test passed: name, foundry, smelt, trade hub, contract, HQ2, production, lab, first research, signal journal, mining, reset.', actions, 'actions. Zero network, storage or Telegram accesses.');
}

run().catch(error => {
  console.error(error.message, error.stack?.split('\n').slice(1, 6).join('\n'), buttons(), find('.tutorialStep').map(text), attempts);
  process.exitCode = 1;
});
