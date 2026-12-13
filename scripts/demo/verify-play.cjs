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
  assert.ok(!buttons().includes('+8 ч'));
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
  assert.match(text(journal()), /Экспедиционные протоколы/);
  assert.doesNotMatch(text(journal()), /К экспедициям|четвёртый удар/);
  assert.match(text(find('.labOrderEstimate')[0]), /1 цикл.*85 руды/);
  await tap(/Проверить шахту/);
  assert(find('[data-research-target="extraction_ai"]').length);
  await tap('К производству деталей', 'button', '.researchPlanActions');
  assert.match(text(find('[data-story-goal="research"]')[0]), /Адаптивная добыча/);
  await tap(/^Подставить 1 цикл/);
  await tap(/^Запустить( плавку)? · 1 цикл$/);
  await tap('К цели на карте');
  assert.match(text(find('.colonyNextStep')[0]), /Плавка уже оплачена/);
  await tap('+8 ч');
  const report = () => text(find('.shiftReport')[0]);
  assert.match(report(), /Отчёт смены за 8 ч/);
  assert.match(report(), /Детали\s*\+35/);
  assert.match(report(), /Наука\s*\+15[89]/);
  assert.doesNotMatch(report(), /забрать/i);
  await tap('К контрактам', 'button', '.colonyNextStep');
  assert.match(text(find('.contractStoryGoal')[0]), /Адаптивная добыча/);
  assert.equal(find('.contractCreditPick').length, 1);
  await tap('Как сберечь 220 руды', 'summary');
  assert.match(text(find('.contractAlternative')[0]), /2 цикла.*170 руды и 80 энергии.*10 мин/);
  await tap('Как сберечь 220 руды', 'summary');
  assert.equal(find('.shiftRibbon').length, 1);
  const deliverOre = async index => {
    const oreContract = find('button').find(el => el.getAttribute('data-contract-action')?.startsWith('contract-' + index + '-'));
    assert(oreContract);
    await tap('Выполнить контракт', 'button[data-contract-action="' + oreContract.getAttribute('data-contract-action') + '"]');
  };
  await deliverOre(0);
  await tap('К цели на карте', 'button', '.contractStoryGoal');
  assert.match(report(), /Отчёт смены за 8 ч/);
  assert.match(text(find('.goalFunded')[0]), /Науки, деталей и кредитов хватает/);
  await tap('Закрыть отчёт смены');
  assert.equal(find('.shiftReport').length, 0);
  await tap('К технологии');
  await tap('Начать исследование «Адаптивная добыча»', 'button', '.researchPlanActions');
  await tap('Город', 'button.tab');
  await tap('Карта', 'button.sectionTab');
  assert.doesNotMatch(text(journal()), /четвёртый удар/);
  assert.equal(find('.shiftReport').length, 0);
  await tap(/До первой разведки/, 'summary');
  assert.match(text(find('.flightRows')[0]), /База ур. 3.*Экспедиционные протоколы.*Центр экспедиций.*Локальная разведка/);
  assert.match(text(find('.flightLedger')[0]), /Осталось заплатить 2 800 кр/);
  await tap(/До первой разведки/, 'summary');
  await tap('Рассчитать плавку', 'button', '.flightBatch');
  assert.match(text(find('[data-story-goal="building"]')[0]), /База уровня 3/);
  await tap('К цели на карте');
  await tap('+1 ч');
  assert.match(report(), /Изучено.*Адаптивная добыча/);
  assert.match(text(journal()), /четвёртый удар/);
  const guide = () => text(find('.colonyNextStep')[0]);
  const prepareParts = async forBuilding => {
    await tap('К цехам', 'button', '.colonyNextStep');
    assert.match(text(find('[data-story-goal="building"]')[0]), forBuilding);
    await tap(/^Подставить 5 циклов/);
    assert.match(text(find('.productionIngredients')[0]), /425 руды.*200 энергии/);
    await tap(/^Запустить( плавку)? · 5 циклов$/);
    await tap('К цели на карте');
  };
  assert.match(guide(), /Подготовка к вылету · 1 из 3/);
  await prepareParts(/База уровня 3/);
  await tap('+8 ч');
  await tap('К улучшению базы', 'button', '.colonyNextStep');
  await tap('Улучшить до ур. 3');
  await tap('Закрыть действия на карте');
  await tap('+8 ч');
  assert.match(report(), /Центр колонии/);
  assert.match(guide(), /Подготовка к вылету · 2 из 3.*Экспедиционные протоколы/);
  await tap('+8 ч');
  await tap('К контрактам', 'button', '.colonyNextStep');
  assert.match(text(find('.contractForecast')[0]), /до первой разведки останется накопить/);
  await deliverOre(0);
  assert.match(text(find('.contractsList')[0]), /хватит на все этапы/);
  await deliverOre(1);
  await tap('Карта', 'button.sectionTab');
  await tap('К технологии', 'button', '.colonyNextStep');
  await tap('Начать исследование «Экспедиционные протоколы»');
  await tap('+1 ч');
  await tap('Город', 'button.tab');
  await tap('Карта', 'button.sectionTab');
  assert.match(guide(), /Подготовка к вылету · 3 из 3/);
  await prepareParts(/Центр экспедиций/);
  await tap('+1 ч');
  await tap('Выбрать место', 'button', '.colonyNextStep');
  await tap(/^Пустая клетка 4, 2/);
  await tap('Построить здесь');
  for (let i = 0; i < 3; i++) await tap('+5 мин');
  assert.match(guide(), /Первый вылет.*Локальная разведка/);
  await tap('К маршрутам');
  const launch = 'button[data-expedition-start="local_survey"]';
  await tap('Отправить экспедицию', launch);
  assert.ok(find(launch)[0].disabled);
  assert.match(text(find('.xpRunWait')[0]), /До возвращения/);
  for (let i = 0; i < 3; i++) await tap('+5 мин');
  assert.match(text(find('.xpEvent')[0]), /Неизвестный зонд/);
  assert.equal(find('.xpReceipt').length, 0);
  await tap('Город', 'button.tab');
  await tap('Карта', 'button.sectionTab');
  assert.equal(find('.minuteJournal').length, 0);
  assert.doesNotMatch(text(journal()), /Расшифровка/);
  await tap('Сравнить варианты');
  await tap('Принять решение: Считать память', 'button', '[data-expedition-choice="decode"]');
  assert.match(text(find('.xpReceipt')[0]), /Локальная разведка.*завершена.*Получено/);
  assert.equal(find('.xpClaim').length, 0);
  await tap(/Последние возвращения · 1/, 'summary');
  assert.equal(find('[data-expedition-recent]').length, 1);
  await tap('К журналу смены', 'button', '.xpReceipt');
  assert.match(text(find('.signalLog')[0]), /Расшифровка.*Луна 01/);
  await tap(/Минута до высадки/, 'summary', 'details.minuteJournal');
  assert.match(text(find('.minuteLog')[0]), /Диспетчер.*В полной игре.*Полярную лабораторию/);
  await tap('Магазин');
  assert.ok(find('.playNotice').length);
  await tap('Связи');
  assert.ok(find('.playNotice').length);
  await tap('Развитие', 'button.tab');
  await tap('Исследования', 'button.sectionTab');
  await tap('Сменить цель');
  await tap(/^Глубинная шахта/, 'button[data-research-goal="deep_drilling"]');
  assert(find('[data-research-target="deep_drilling"]').length);
  await tap('Экспедиции', 'button.sectionTab', 'nav[aria-label="Подразделы: Развитие"]');
  await tap(/Последние возвращения · 1/, 'summary');
  assert.equal(find('[data-expedition-recent]').length, 1);
  assert.match(text(find('[data-expedition-recent]')[0]), /Локальная разведка.*Получено/);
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
  assert.equal(host.querySelector('.shiftReport'), null);
  assert.equal(host.querySelector('.minuteJournal'), null);
  assert.deepEqual(attempts, []);
  console.log('Offline play test passed: name, foundry, smelt, trade hub, contract, HQ2, production, lab, first research, signal journal, overnight report, contracts, mining, HQ3, protocols, survey, event, receipt, second story, reset.', actions, 'actions. Zero network, storage or Telegram accesses.');
}

run().catch(error => {
  console.error(error.message, error.stack?.split('\n').slice(1, 6).join('\n'), buttons(), find('.tutorialStep').map(text), attempts);
  process.exitCode = 1;
});
