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

const stock = () => Object.fromEntries(find('.stockItem').map(row => [
  text(row.querySelector('small')), Number(text(row.querySelector('b')).replace(/\s/g, '').replace(',', '.')),
]));

async function preparePolarBatch(stage) {
  const available = stock();
  if (stage === 1) {
    // A shipment of all 200 ore would delay production. Preview only the unreserved stock.
    assert.match(text(find('[data-shipment-plan="batch"]')[0]), /Руда: 170.*Энергия: 80.*Детали: 70/);
    await tap(/^Подставить /, 'button[data-shipment-fill="ore"]');
    assert.equal(find('.supplyAmountLabel')[0].querySelector('input').value, String(available.Руда - 170));
    await tap('Проверить партию в цехе', 'button[data-shipment-production]');
    assert.match(text(find('.productionIngredients')[0]), /170 руды.*80 энергии/);
  } else {
    await tap('Рассчитать недостающие детали', 'button', '.supplyPartsPlan');
    await tap(/^Подставить /, 'button.productionSupplyApply');
  }
  assert.deepEqual(stock(), available);
  assert.match(text(find('[data-production-supply-goal]')[0]), /Полярная лаборатория/);
  assert.equal(text(find('output[aria-label="Число циклов"]')[0]), String(stage * 2));
  await tap(/^Запустить( плавку)? · /);
  await tap('+8 ч');
  await tap('К поставкам', 'button', '.productionSupplyHeading');
}

async function deliverPolarResources(stage) {
  const deliver = async amount => {
    await tap(/^Доставить /, 'button', '.supplyShipment');
    assert.equal(text(find('.supplyFeedback')[0]), 'Доставлено ' + amount + '. Поставка сохранена.');
  };

  if (stage === 1) {
    // Changing the active project must preserve the first half shipment.
    find('.supplyAmountLabel')[0].querySelector('input').input('35');
    await wait();
    await deliver('35 деталей');
    await tap(/Выбрать цель/, 'summary', '.supplyPicker');
    await tap(/^Лунный грузовой маршрут/, 'button', '.supplyPicker');
    assert.equal(text(find('.supplyProjectHeading')[0]), 'Лунный грузовой маршрут');
    await tap(/Выбрать цель/, 'summary', '.supplyPicker');
    await tap(/^Полярная лаборатория/, 'button', '.supplyPicker');
    const progress = find('[aria-label="Детали: доставлено"]')[0];
    assert.equal(progress.getAttribute('aria-valuenow'), '35');
    assert.equal(progress.getAttribute('aria-valuemax'), '70');
    await deliver('35 деталей');
  } else {
    await deliver(70 * stage + ' деталей');
  }
  await tap('Выбрать: Руда', 'button', '.supplyNextResource');
  await deliver(200 * stage + ' руды');
  await tap('Выбрать: Энергия', 'button', '.supplyNextResource');
  await deliver(150 * stage + ' энергии');
  assert.equal(find('.supplyShipment').length, 0);
  assert.match(text(find('.supplyClaim')[0]), /Все ресурсы доставлены/);
}

async function completePolarStory() {
  const openJournal = () => tap(/Минута до высадки/, 'summary', 'details.minuteJournal');
  const log = () => text(find('.minuteLog')[0]);
  await openJournal();
  assert.match(log(), /Диспетчер.*На полюсе есть старый приёмник/);
  assert.doesNotMatch(log(), /Нашли приёмник|Площадка свободна/);

  // Smelt for the centre first. The remaining 30 parts won't cover the first shipment.
  await tap('+1 ч');
  await tap('Цеха', 'button.sectionTab');
  for (let i = 0; i < 3; i++) await tap('Увеличить число циклов');
  await tap(/^Запустить( плавку)? · 4 цикла$/);
  for (let i = 0; i < 3; i++) await tap('+1 ч');
  await tap('Поставки', 'button.sectionTab');
  await tap('Проекты', 'button.sectionTab');
  assert.match(text(find('[data-supply-lock]')[0]), /Нужен логистический центр/);
  assert.ok(find('.supplyShipment')[0].querySelector('button[type="submit"]').disabled);
  await tap('Карта', 'button.sectionTab');
  await openJournal();
  await tap('Выбрать место для центра', 'button', '.minuteNext');
  await tap(/^Пустая клетка 5, 5/);
  await tap('Построить здесь');
  await tap('+5 мин');
  await openJournal();
  assert.match(log(), /Проверить стройку/);
  await tap('+5 мин');

  assert.equal(stock().Детали, 30);
  for (const [stage, credits, science, crystals] of [[1, 150, 60, 0], [2, 300, 120, 0], [3, 500, 220, 15]]) {
    await tap('К поставкам на полюс', 'button', '.minuteNext');
    assert.equal(text(find('.supplyProjectHeading')[0]), 'Полярная лаборатория');
    assert.ok(text(find('.supplyStageHeading')[0]).startsWith('Этап ' + stage + '/3'));
    assert.equal(find('.supplyClaim').length, 0);
    if (stage === 3) assert.equal(text(find('.supplyTitleReward')[0]), 'Исследователь полюса');
    await preparePolarBatch(stage);
    const before = stock();
    await deliverPolarResources(stage);
    if (stage === 1) {
      await tap('Карта', 'button.sectionTab');
      await openJournal();
      assert.doesNotMatch(log(), /Нашли приёмник/);
      await tap('К награде этапа', 'button', '.minuteNext');
    }
    await tap('Забрать награду этапа', 'button', '.supplyClaim');
    assert.ok(text(find('.supplyFeedback')[0]).startsWith('Награда этапа ' + stage + ' получена.'));
    assert.equal(find('.supplyClaim').length, 0);
    if (stage === 3) {
      assert.match(text(find('.supplyCompleted')[0]), /Проект завершён.*Титул получен/);
      assert.equal(find('.supplyCollectionLink').length, 0);
    }
    await tap('К журналу станции', 'button', '.supplyFeedback');
    assert.ok(text(find('details.minuteJournal[open]')[0]).startsWith('Минута до высадки · ' + stage + '/3'));
    assert.match(log(), /Разведочный лагерь.*Нашли приёмник/);
    if (stage === 1) assert.doesNotMatch(log(), /Убрали шум двигателей/);
    else assert.match(log(), /Научный модуль.*Убрали шум двигателей/);
    if (stage < 3) {
      assert.equal(find('.minuteRecord').length, 0);
      assert.equal(find('.addressJournal').length, 0);
    } else {
      assert.match(text(find('.addressJournal')[0]), /^Первый адрес · 0\/6/);
      assert.equal(host.querySelector('[data-address-entry]'), null);
    }

    const after = stock();
    assert.deepEqual(Object.fromEntries(Object.keys(after).map(key => [key, after[key] - before[key]])), {
      Руда: -200 * stage, Энергия: -150 * stage, Детали: -70 * stage, Кредиты: credits, Наука: science, Кристаллы: crystals,
    });
  }
  assert.match(log(), /Полярная лаборатория · Часы сверены.*Площадка свободна/);
  assert.doesNotMatch(log(), /К поставкам на полюс|К награде этапа/);
  await tap('Выбрать следующий проект', 'button', '.minuteJournal');
  assert.match(text(find('.supplyPicker[open]')[0]), /1\/3 проектов завершено.*Полярная лаборатория.*Все этапы завершены/);
}

async function firstAddress() {
  const route = 'Лунный грузовой маршрут', dawn = 'Жилой район «Рассвет»';
  const quote = (key, field) => text(find('[data-project-quote="' + key + '"]')[0].querySelector('[data-' + field + ']'));
  const before = stock();
  assert.equal(before.Детали, 30);
  assert.match(quote('cargo_route', 'stage-left'), /Руда: 300.*Детали: 70.*Энергия: 100/);
  assert.match(quote('dawn_district', 'stage-left'), /Руда: 400.*Детали: 105.*Энергия: 100/);
  assert.match(quote('cargo_route', 'stage-reward'), /Кредиты: 700/);
  assert.match(quote('dawn_district', 'stage-reward'), /Кредиты: 500.*Наука: 20/);
  assert.match(quote('cargo_route', 'goal-gap'), /Кредиты: 129/);
  assert.match(quote('dawn_district', 'goal-gap'), /Кредиты: 329/);

  const changeGoal = async value => {
    const select = find('select[data-goal-select]')[0];
    assert.ok(select.options.some(option => option.getAttribute('value') === value));
    select.value = value;
    select.dispatchEvent({ type: 'change' });
    await wait();
    assert.deepEqual(stock(), before);
  };
  assert.match(quote('cargo_route', 'goal-time'), /Нужно ещё 129 кредитов/);
  assert.match(quote('dawn_district', 'goal-time'), /Нужно ещё 329 кредитов/);
  await changeGoal('upgrade:Building-research_lab:2');
  assert.match(quote('cargo_route', 'goal-time'), /1 ч 50 мин/);
  assert.match(quote('dawn_district', 'goal-time'), /3 ч 15 мин/);
  await tap(/Без новых поставок.*15 мин/, 'summary', '[data-supply-schedule="direct"]');
  assert.match(text(find('[data-timing-step="goal"]')[0]), /Руда: 911.*Энергия: 1 555.*Детали: 135/);
  await tap(/Проверить в цехе.*3 цикла/, 'button[data-timing-order]', '[data-supply-schedule="direct"]');
  assert.deepEqual(stock(), before);
  assert.equal(text(find('output[aria-label="Число циклов"]')[0]), '3');
  assert.match(text(find('.productionSupplyHeading')[0]), /Исследовательский центр.*ур. 2.*Без новых поставок/);
  await tap('К плану', 'button', '.productionSupplyHeading');
  assert.match(text(find('.supplyPicker[open]')[0]), /Без новых поставок.*Исследовательский центр.*ур. 2/);
  assert.match(quote('cargo_route', 'goal-time'), /1 ч 50 мин/);
  assert.deepEqual(stock(), before);
  await changeGoal('build:warehouse');
  for (const key of ['cargo_route', 'dawn_district']) assert.match(quote(key, 'goal-gap'), /Ресурсов хватит/);
  await changeGoal('upgrade:Building-hq:4');
  assert.match(quote('cargo_route', 'goal-gap'), /Кредиты: 129/);
  const inspect = find('[data-supply-schedule="direct"]')[0];
  if (!inspect.open) await tap(/Без новых поставок/, 'summary', '[data-supply-schedule="direct"]');
  await tap('Сравнить контракты', 'button', '[data-supply-schedule="direct"]');
  assert.ok(find('[data-contract-gap="829"]').length);
  assert.match(text(find('.contractPick')[0]), /85.*1 913.*2 ч 20 мин.*470/);
  await tap(/^Подготовить/, 'button.contractPick');
  await tap('Проверить партию в цехе', 'button[data-contract-order]');
  assert.match(text(find('[data-contract-preparation]')[0]), /Поставка деталей.*1 913/);
  assert.equal(text(find('output[aria-label="Число циклов"]')[0]), '2');
  assert.match(text(find('.productionIngredients')[0]), /170 руды.*80 энергии/);
  await tap('К контрактам', 'button', '[data-contract-preparation]');
  assert.deepEqual(stock(), before);
  assert.ok(find('[data-contract-goal="upgrade:Building-hq:4"]').length);
  await tap('К плану', 'button', '.contractGoal');
  assert.match(quote('cargo_route', 'goal-gap'), /Кредиты: 129/);
  await tap(/^Лунный грузовой маршрут/, 'button', '.supplyPicker');
  assert.equal(text(find('.supplyProjectHeading')[0]), route);
  assert.match(text(find('[data-target-warning]')[0]), /База.*Детали: 500.*Детали: 0/);
  assert.deepEqual(stock(), before);
  await tap(/^Доставить /, 'button', '.supplyShipment');
  assert.deepEqual(stock(), { ...before, Детали: 0 });
  await tap(/Выбрать цель/, 'summary', '.supplyPicker');
  assert.match(quote('cargo_route', 'stage-left'), /Детали: 40/);
  await tap(/^Жилой район «Рассвет»/, 'button', '.supplyPicker');

  // Complete the two branches in different orders. The last district shipment needs two batches.
  const stages = [
    [dawn,  1, [3],    105,  400, 100,  500,  20,  0],
    [route, 1, [2],     40,  300, 100,  700,   0,  0],
    [route, 2, [4],    140,  500, 200, 1300,  20,  0],
    [dawn,  2, [6],    210,  600, 200, 1000,  60,  0],
    [route, 3, [6],    210,  800, 300, 2200,  40, 15],
    [dawn,  3, [6, 3], 315, 1000, 300, 1700, 120, 25],
  ];
  const opened = [];
  for (const [title, stage, batches, parts, ore, energy, credits, science, crystals] of stages) {
    const key = title === dawn ? 'dawn_district' : 'cargo_route';
    if (opened.length) await tap(/^К поставке/, 'button[data-address-action="' + key + '"]');
    assert.equal(text(find('.supplyProjectHeading')[0]), title);
    assert.ok(text(find('.supplyStageHeading')[0]).startsWith('Этап ' + stage + '/3'));
    if (title === route && stage === 1) {
      const progress = find('[aria-label="Детали: доставлено"]')[0];
      assert.equal(progress.getAttribute('aria-valuenow'), '30');
      assert.equal(progress.getAttribute('aria-valuemax'), '70');
    }
    if (stage > 1) await tap('+8 ч');
    for (const cycles of batches) {
      const startingParts = stock().Детали;
      if (title === dawn && stage === 1) {
        const unchanged = stock();
        await tap(/С учётом поставки/, 'summary', '[data-supply-schedule="project"]');
        await tap(/Проверить в цехе.*3 цикла/, 'button[data-timing-order]', '[data-supply-schedule="project"]');
        assert.match(text(find('.productionSupplyHeading')[0]), /Рассвет/);
        assert.deepEqual(stock(), unchanged);
      } else {
        await tap('Рассчитать недостающие детали', 'button', '.supplyPartsPlan');
        await tap(/^Подставить /, 'button.productionSupplyApply');
      }
      assert.equal(text(find('output[aria-label="Число циклов"]')[0]), String(cycles));
      await tap(/^Запустить( плавку)? · /);
      if (stage > 1) await tap('+8 ч');
      else for (let i = 0; i < cycles; i++) await tap('+5 мин');
      await tap('К поставкам', 'button', '.productionSupplyHeading');
      assert.equal(stock().Детали, startingParts + cycles * 35);
    }

    const initial = stock();
    await tap(/^Доставить /, 'button', '.supplyShipment');
    for (const resource of ['Руда', 'Энергия']) {
      await tap('Выбрать: ' + resource, 'button', '.supplyNextResource');
      await tap(/^Доставить /, 'button', '.supplyShipment');
    }
    const paid = { ...initial, Руда: initial.Руда - ore, Детали: initial.Детали - parts, Энергия: initial.Энергия - energy };
    assert.deepEqual(stock(), paid);
    await tap('Забрать награду этапа', 'button', '.supplyClaim');
    const rewarded = { ...paid, Кредиты: paid.Кредиты + credits, Наука: paid.Наука + science, Кристаллы: paid.Кристаллы + crystals };
    assert.deepEqual(stock(), rewarded);
    assert.match(text(find('.supplyFeedback')[0]), /Без новых поставок/);
    assert.equal(find('.supplyClaim').length, 0);
    if (stage === 3) assert.match(text(find('.supplyCompleted')[0]), /Проект завершён.*Титул получен/);

    await tap(/К журналу.*Первый адрес/, 'button', '.supplyFeedback');
    const journal = find('details.addressJournal[open]')[0];
    opened.push(key + '-' + stage);
    assert.ok(text(journal).startsWith('Первый адрес · ' + opened.length + '/6'));
    const letters = journal.querySelectorAll('[data-address-entry]').map(el => el.getAttribute('data-address-entry'));
    assert.deepEqual(letters.sort(), [...opened].sort());
    assert.equal(Boolean(journal.querySelector('[data-address-finale]')), opened.length === 6);
    assert.deepEqual(stock(), rewarded);
  }
  assert.equal(find('button[data-address-action="supply_picker"]').length, 0);
  assert.match(text(find('.colonyNextStep')[0]), /Все проекты завершены/);
  assert.equal(text(find('.colonyNextStepAction')[0]), 'К первой смене');
  await tap('К первой смене', 'button[data-address-action="firstShift"]');
  assert.match(text(find('.firstShift[open]')[0]), /Как подготовить базу IV.*Не хватает.*Детали: 470/);
  await tap('К исследованиям', 'button[data-address-action="research"]');
  assert.equal(find('.researchPanel').length, 1);
  await tap('Город', 'button.tab');
  await tap('Карта', 'button.sectionTab');
  assert.equal(host.querySelectorAll('[data-address-entry]').length, 6);
  assert.ok(host.querySelector('[data-address-finale]'));
}

async function firstShift() {
  await tap('Карта', 'button.sectionTab');
  const journal = () => find('.firstShift[open]')[0];
  const open = async () => {
    if (!journal()) await tap(/Первая смена/, 'summary', '.firstShift');
  };
  await open();
  assert.match(text(journal()), /Как подготовить базу IV.*Детали: 470/);
  await tap('План базы IV', 'button', '.firstShift');
  for (const cycles of [6, 6, 2]) {
    const direct = find('[data-supply-schedule="direct"]')[0];
    assert.match(text(direct), /База.*ур. 4/);
    if (!direct.open) await tap(/Без новых поставок/, 'summary', '[data-supply-schedule="direct"]');
    await tap(/Проверить в цехе/, 'button[data-timing-order]', '[data-supply-schedule="direct"]');
    assert.equal(text(find('output[aria-label="Число циклов"]')[0]), String(cycles));
    await tap(/^Запустить( плавку)? · /);
    await tap('+8 ч');
    await tap('К плану', 'button', '.productionSupplyHeading');
  }
  const funded = stock();
  assert.equal(funded.Детали, 520);
  await tap('К улучшению', 'button', '.projectTarget');
  await tap('Улучшить до ур. 4');
  await tap('Закрыть действия на карте');
  assert.deepEqual(stock(), { ...funded, Руда: funded.Руда - 2500, Детали: 20, Кредиты: funded.Кредиты - 2500 });
  await open();
  assert.match(text(journal()), /Улучшение базы оплачено/);
  assert.equal(find('[data-shift-build]').length, 0);
  await tap('+1 ч');
  await tap('К первой смене', 'button[data-report-shift]');
  const before = stock();
  assert.equal(find('[data-shift-build]').length, 2);
  assert.match(text(find('[data-shift-delta="habitat"]')[0]), /Кредиты: \+379/);
  await tap('1 ч', 'button[data-shift-hours]');
  assert.match(text(find('[data-shift-delta="habitat"]')[0]), /Кредиты: -41/);
  await tap('4 ч', 'button[data-shift-hours]');
  assert.match(text(find('[data-shift-delta="habitat"]')[0]), /Кредиты: \+139/);
  await tap('Выбрать место для шахты');
  await tap('Отмена', 'button.miniButton');
  assert.ok(journal());
  assert.equal(find('button[data-shift-hours="4"]')[0].getAttribute('aria-pressed'), 'true');
  await tap('8 ч', 'button[data-shift-hours]');
  assert.deepEqual(stock(), before);
  await tap('Выбрать место для модуля');
  await tap(/^Пустая клетка 7, 7/);
  await tap('Построить здесь');
  assert.ok(journal());
  assert.equal(find('[data-shift-note]').length, 0);
  assert.deepEqual(stock(), { ...before, Руда: before.Руда - 160, Кредиты: before.Кредиты - 100 });
  await tap('+8 ч');
  assert.match(text(find('.shiftReport')[0]), /479.*Жилой модуль/);
  assert.equal(stock().Кредиты, before.Кредиты + 379);
  await tap('К первой смене', 'button[data-report-shift]');
  assert.equal(find('[data-shift-note]').length, 1);
  await tap('Выбрать место для шахты');
  await tap(/^Пустая клетка 3, 7/);
  await tap('Построить здесь');
  await tap('+8 ч');
  assert.equal(find('[data-shift-note]').length, 2);
  assert.match(text(find('[data-shift-finale]')[0]), /Саша.*карандаш.*чай/);
  const supplies = stock();
  await tap('Стук под настилом', 'button[data-shift-echo]');
  assert.ok(find('.echoJournal[open]').length, 'The road is optional for the new chapter');
  assert.deepEqual(stock(), supplies);
  await tap('Синяя линия', 'button[data-shift-line]');
  assert.equal(find('[data-blue-line-section="new"]').length, 3);
  assert.match(text(find('.blueLineQuote')[0]), /3 × 50.*150/);
  await tap(/Выбрать шахту/, 'button[data-blue-line-site]');
  assert.ok(find('[data-blue-line-section="new"]').length > 3);
  await tap('Отмена', 'button', '.blueLinePlanner');
  assert.ok(journal());
  assert.deepEqual(stock(), supplies);
  await tap('Синяя линия', 'button[data-shift-line]');
  await tap('Проложить за 150 кредитов', 'button[data-blue-line-confirm]');
  assert.deepEqual(stock(), { ...supplies, Кредиты: supplies.Кредиты - 150 });
  assert.equal(find('[data-blue-line-section="existing"]').length, 3);
  assert.equal(find('[data-blue-line-confirm]').length, 0);
  assert.match(text(find('[data-blue-line-ready]')[0]), /Списано 150 кредитов.*чайник/);
  await tap('Готово', 'button', '.blueLinePlanner');
  assert.match(text(journal()), /Чай на всех.*кружки/);
  await tap('Синяя линия', 'button.blueLineEntry');
  assert.equal(find('[data-blue-line-confirm]').length, 0);
  assert.match(text(find('[data-blue-line-ready]')[0]), /Платить не нужно/);
  await tap('Готово', 'button', '.blueLinePlanner');
  assert.equal(find('[data-blue-line-map]').length, 0);
  assert.deepEqual(stock(), { ...supplies, Кредиты: supplies.Кредиты - 150 });
  await open();
  await tap('Что открылось на базе IV', 'summary', '.firstShift');
  assert.match(text(journal()), /монумент первопроходцев.*Спектральный анализ/);
  await tap('Спектральный анализ', 'button', '.firstShift');
  assert.equal(find('.researchPanel').length, 1);
  await tap('К записи Лиды', 'button[data-return-echo="card"]');
  await echoChapter();
}

async function echoChapter() {
  const panel = () => find('.echoJournal[open]')[0];
  const phase = () => panel()?.getAttribute('data-echo-phase');
  const before = stock();
  assert.equal(phase(), 'upgrade');
  assert.match(text(panel()), /центр · ур. 2.*Не хватает.*Детали: 110/);
  await tap('Проверить', 'button[data-pulse-check]');
  assert.ok(find('[data-pulse-hint]').length);
  await tap('Сдвинуть влево');
  await tap('Сдвинуть влево');
  await tap('Проверить', 'button[data-pulse-check]');
  assert.equal(find('[data-pulse-solved]').length, 1);
  assert.equal(find('[data-pulse-reply]').length, 0);
  assert.deepEqual(stock(), before);

  async function smelt(cycles) {
    const current = stock();
    await tap('Проверить партию в цехе', 'button[data-echo-workshop]');
    assert.equal(text(find('output[aria-label="Число циклов"]')[0]), String(cycles));
    assert.deepEqual(stock(), current);
    await tap(/^Запустить( плавку)? · /);
    await tap('К плану', 'button', '.productionSupplyHeading');
    assert.match(text(panel()), /оплаченной очереди/);
    assert.equal(find('[data-echo-workshop]').length, 0);
    await tap('+1 ч');
    assert.equal(stock().Детали, current.Детали + cycles * 35);
    assert.equal(find('[data-pulse-solved]').length, 1);
  }

  await smelt(4);
  for (const [level, nextCycles, parts, credits] of [[2, 6, 130, 960], [3, 5, 210, 1540]]) {
    const funded = stock();
    await tap('К улучшению центра', 'button[data-echo-next]');
    await tap('Улучшить до ур. ' + level);
    await tap('К записи Лиды', 'button[data-return-echo="lab"]');
    assert.equal(phase(), 'upgrading');
    assert.equal(stock().Детали, funded.Детали - parts);
    assert.equal(stock().Кредиты, funded.Кредиты - credits);
    assert.equal(find('[data-echo-next]').length, 0);
    assert.ok(find('[data-echo-parallel]').length);
    await smelt(nextCycles);
    assert.equal(phase(), level === 2 ? 'upgrade' : 'research');
  }
  const ready = stock();
  assert.equal(ready.Детали, 205);
  assert.equal(ready.Кредиты, 6298);
  await tap('К технологии', 'button[data-echo-next]');
  await tap('Начать исследование «Спектральный анализ»', 'button', '[data-research-key="signal_analysis"]');
  await tap('К записи Лиды', 'button[data-return-echo="research"]');
  assert.equal(phase(), 'analyzing');
  assert.equal(stock().Кредиты, ready.Кредиты - 4200);
  assert.equal(stock().Детали, ready.Детали - 180);
  await tap('+1 ч');
  assert.equal(phase(), 'analyzing');
  assert.equal(find('[data-pulse-reply]').length, 0);
  await tap('+1 ч');
  assert.equal(phase(), 'complete');
  assert.match(text(find('[data-pulse-reply]')[0]), /на одно деление раньше/);
  assert.match(text(find('[data-echo-ending]')[0]), /Запасная/);
  const finished = stock();
  await tap('Сравнить заново', 'button', '.echoJournal');
  assert.equal(find('[data-echo-ending]').length, 0);
  await tap('Вернуть совмещение', 'button', '.echoJournal');
  assert.equal(find('[data-echo-ending]').length, 1);
  assert.deepEqual(stock(), finished);
  assert.equal(find('[data-echo-next]').length, 0);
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
  const suppliesBefore = stock();
  assert.equal(suppliesBefore.Детали, 10);
  await tap('Сравнить варианты');
  assert.match(text(find('[data-expedition-choice="decode"]')[0].querySelector('[data-logistics-forecast]')), /На складе после получения.*Детали: 10.*не хватает.*Детали: 110/);
  assert.match(text(find('[data-expedition-choice="recover"]')[0]), /Экипаж подождёт.*Детали: 35.*Проверить плавку/);
  await tap('Проверить плавку', 'button[data-flight-batch]');
  assert.equal(text(find('output[aria-label="Число циклов"]')[0]), '1');
  assert.deepEqual(stock(), suppliesBefore);
  await tap('Развитие', 'button.tab');
  await tap('Экспедиции', 'button.sectionTab', 'nav[aria-label="Подразделы: Развитие"]');
  assert.equal(find('.xpReceipt').length, 0);
  await tap('Принять решение: Считать память', 'button', '[data-expedition-choice="decode"]');
  assert.match(text(find('.xpReceipt')[0]), /Локальная разведка.*завершена.*Получено/);
  assert.equal(find('.xpClaim').length, 0);
  await tap(/Последние возвращения · 1/, 'summary');
  assert.equal(find('[data-expedition-recent]').length, 1);
  await tap('К журналу смены', 'button', '.xpReceipt');
  assert.match(text(find('.signalLog')[0]), /Расшифровка.*Луна 01/);
  await completePolarStory();
  await firstAddress();
  await tap('Поставки', 'button.sectionTab');
  await tap('Контракты', 'button.sectionTab');
  await tap('+8 ч');
  const selected = 'upgrade:Building-research_lab:2';
  const selection = find('select[data-contract-target]')[0];
  selection.value = selected;
  selection.dispatchEvent({ type: 'change' });
  await wait();
  const beforeSale = stock();
  const ids = () => find('[data-contract-id]').map(el => el.getAttribute('data-contract-id'));
  const initial = ids();
  const saleId = find('button[data-contract-action]').find(el => el.getAttribute('data-contract-action').startsWith('contract-0-')).getAttribute('data-contract-action');
  await tap('Выполнить контракт', 'button[data-contract-action="' + saleId + '"]');
  assert.deepEqual(stock(), { ...beforeSale, Руда: beforeSale.Руда - 470, Кредиты: beforeSale.Кредиты + 1438 });
  assert.match(text(find('.rewardSuccess')[0]), /Контракт выполнен.*470.*1 438/);
  assert.ok(!ids().includes(saleId));
  await tap('+8 ч');
  assert.equal(ids().length, 3);
  assert.ok(ids().every(id => !initial.includes(id)));
  assert.ok(find('[data-contract-goal="' + selected + '"]').length);
  await tap('К плану', 'button', '.contractGoal');
  assert.match(text(find('.supplyPicker[open]')[0]), /Без новых поставок.*Исследовательский центр.*ур. 2/);
  await firstShift();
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
  assert.equal(host.querySelector('.addressJournal'), null);
  assert.equal(host.querySelector('.firstShift'), null);
  assert.equal(host.querySelector('.echoJournal'), null);
  assert.deepEqual(attempts, []);
  console.log('Offline play test passed: name, foundry, smelt, trade hub, contract, HQ2, production, lab, first research, signal journal, overnight report, contracts, mining, HQ3, protocols, survey, event, receipt, logistics, partial shipment, polar rewards, station journal, project comparison, direct and staged production forecasts, district and cargo rewards, all six address letters, trade comparison, contract preparation, sale and rollover, HQ4, overnight comparison, both first shift notes and finale, Blue Line preview, payment and return, pulse alignment, lab upgrades, spectral analysis and replay, reset.', actions, 'actions. Zero network, storage or Telegram accesses.');
}

run().catch(error => {
  console.error(error.message, error.stack?.split('\n').slice(1, 6).join('\n'), buttons(), find('.tutorialStep').map(text), attempts);
  process.exitCode = 1;
});
