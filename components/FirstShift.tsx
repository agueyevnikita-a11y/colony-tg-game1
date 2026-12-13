'use client';

import { useEffect, useMemo, useState } from 'react';
import { BuildingArt } from '@/components/BuildingArt';
import { GameAmount, GameIcon } from '@/components/GameIcon';
import { creditSource } from '@/lib/game/construction';
import { durationText } from '@/lib/game/format';
import type { FirstShiftStory, ShiftRoute } from '@/lib/game/first-shift';
import { goalBudget } from '@/lib/game/goal-budget';
import { shiftForecast, type ShiftOption, type ShiftSnapshot } from '@/lib/game/shift-forecast';
import { supplyTiming, type TimingSnapshot } from '@/lib/game/supply-timing';
import '@/app/first-shift.css';

type City = ShiftSnapshot & TimingSnapshot & {
  research: { catalog?: readonly { key: string; unlockHq: number; name: string }[]; labLevel?: number };
};
type Props = {
  game: City; story: FirstShiftStory; busy: boolean;
  journalRef?: React.Ref<HTMLDetailsElement>;
  line?: 'available' | 'ready';
  onAction: (action: string) => void;
  onPlan?: () => void;
  onPrepare: (type: ShiftOption['type']) => void;
  onBuild: (type: ShiftOption['type']) => void;
  onRefresh: () => void;
};

const number = (n: number) => n.toLocaleString('ru-RU', { maximumFractionDigits: 2 });
const signed = (n: number) => (n > 0 ? '+' : '') + number(n);
const duration = (seconds: number) => durationText(seconds).replaceAll('.', '');

function Ledger({ values, difference = false }: { values: Partial<ShiftOption['cost']> & { parts?: number }; difference?: boolean }) {
  return <span className="firstShiftLedger">{(['ore', 'parts', 'credits'] as const).map(key => {
    const n = values[key];
    return n === undefined ? null : <span key={key} className={difference && n > 0 ? 'shiftPositive' : undefined}>
      <GameAmount resource={key} size={16}>{difference ? signed(n) : number(n)}</GameAmount>
    </span>;
  })}</span>;
}

function Pending({ end, busy, onRefresh }: Pick<Props, 'busy' | 'onRefresh'> & { end?: string | null }) {
  const [now, setNow] = useState(() => Date.now());
  const until = Date.parse(end ?? '');
  useEffect(() => {
    if (!Number.isFinite(until)) return;
    const timer = window.setInterval(() => {
      const clock = Date.now();
      setNow(clock);
      if (clock >= until) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [until]);
  return until > now ? <span className="firstShiftLine" role="timer" aria-live="off">
    <GameIcon name="clock" size={16} />До окончания ≈ {duration((until - now) / 1000)}
  </span> : <button type="button" className="miniButton" disabled={busy} onClick={onRefresh}>Проверить готовность</button>;
}

function BasePlan({ story, game, busy, onAction, onRefresh, onPlan }: Props) {
  if (story.phase === 'upgrading') return <div className="firstShiftWait">
    <strong>Улучшение базы оплачено</strong>
    <Pending end={story.hq.completes_at} busy={busy} onRefresh={onRefresh} />
    <p>Когда центр откроется, сравни, сколько руды и кредитов будет к утру в каждом варианте.</p>
  </div>;
  const upgrade = story.hq.nextUpgrade!;
  const { missing, queuedParts } = goalBudget({ cost: upgrade.cost, resources: game.state,
    buildings: game.buildings, jobs: game.activeJobs });
  const enough = Object.keys(missing).length === 0;
  return <>
    <p>На базе IV бригада Лиды возьмётся за ночную смену. Сначала улучши центр колонии.</p>
    <div className="firstShiftLine">База IV · {duration(upgrade.timeSec)}<Ledger values={upgrade.cost} /></div>
    {!enough && <div className="firstShiftLine shiftShort">Не хватает <Ledger values={missing} /></div>}
    {!!missing.parts && queuedParts > 0 && <small>Из них уже в очереди {number(Math.min(missing.parts, queuedParts))} дет.</small>}
    <div className="firstShiftLine">
      {!enough && onPlan && <button className="miniButton" type="button" disabled={busy} onClick={onPlan}>План базы IV</button>}
      <button type="button" className="miniButton" disabled={busy} onClick={() => onAction('upgrade_hq')}>К улучшению базы</button>
    </div>
  </>;
}

function BuildQuote({ game, option, busy, onPrepare, onBuild, onAction }: Props & { option: ShiftOption }) {
  const { type, rate, seconds, cost, missing, after, delta, storageLimited } = option;
  const resource = type === 'mine' ? 'ore' : 'credits';
  const short = !!(missing.ore || missing.credits);
  const wait = short ? supplyTiming(game, null, cost)?.goal?.seconds : undefined;
  const source = creditSource(game.buildings);
  return <div className="firstShiftQuote">
    <div className="firstShiftLine">Стройка · {duration(seconds)}<Ledger values={cost} /></div>
    <div className="firstShiftLine">После запуска <GameAmount resource={resource}>+{number(rate)}/ч</GameAmount></div>
    {after && delta ? <>
      <div className="firstShiftLine firstShiftTotal">К возвращению <Ledger values={after} /></div>
      <div className="firstShiftLine" data-shift-delta={type}>Разница <Ledger values={delta} difference /></div>
      {storageLimited && <small className="shiftShort">Часть руды не поместится на складе.
        {type === 'mine' && delta.ore <= 0 && ' За этот перерыв шахта не увеличит запас.'}</small>}
      <button type="button" className="miniButton" disabled={busy} data-shift-build={type} onClick={() => onBuild(type)}>
        {type === 'mine' ? 'Выбрать место для шахты' : 'Выбрать место для модуля'}<GameIcon name="arrow" size={15} />
      </button>
    </> : short && <>
      <div className="firstShiftLine shiftShort">Не хватает
        <Ledger values={{ ore: missing.ore || undefined, credits: missing.credits || undefined }} />
      </div>
      {!!wait && <small>При текущей добыче хватит примерно через {duration(wait)}.</small>}
      {missing.credits > 0 ? <button type="button" className="miniButton" disabled={busy} onClick={() => onPrepare(type)}>{source.label}</button>
        : !wait && <button type="button" className="miniButton" disabled={busy} onClick={() => onAction('building:mine')}>К шахте</button>}
    </>}
  </div>;
}

function Branch(props: Props & { route: ShiftRoute; option?: ShiftOption }) {
  const { route, option, busy, onRefresh } = props;
  const home = route.type === 'habitat';
  const done = route.status === 'done';
  return <section className="firstShiftBranch" data-shift-branch={route.type} data-shift-status={route.status}>
    <div className="firstShiftSite">
      <BuildingArt type={route.site?.type ?? route.type} />
      <div>
        <strong>{home ? 'Жилой модуль' : 'Вторая шахта'}</strong>
        <small>{done ? 'Запись получена' : route.status === 'building' ? 'Идёт стройка' : home ? 'Доход в кредитах' : 'Руда для цехов'}</small>
      </div>
      {done && <GameIcon name="check" size={18} />}
    </div>
    {done ? <>
      <p className="firstShiftNote" data-shift-note={route.type}>{home
        ? 'Лида. «Новосёлы поставили чайник у окна. Ночью его видно даже от дальнего шлюза».'
        : 'Машинист. «Из второй шахты вышла первая вагонетка. За ней вся смена, по следам до самого посёлка».'
      }</p>
      {option && <details><summary>{home ? 'Ещё один жилой модуль' : 'Ещё одна обычная шахта'}</summary><BuildQuote {...props} option={option} /></details>}
    </> : route.status === 'building' ? <Pending busy={busy} onRefresh={onRefresh} end={route.site?.completes_at} />
      : option && <BuildQuote {...props} option={option} />}
  </section>;
}

function NewAtFour({ game, busy, onAction }: Props) {
  const technologies = game.research.catalog?.filter(item => item.unlockHq === 4) ?? [];
  const lab = game.buildings.some(b => b.type === 'research_lab');
  return <details className="firstShiftUnlocks">
    <summary>Что открылось на базе IV</summary>
    <p>Штаб альянса даёт очки рейтинга. В декоре появился монумент первопроходцев. На уровне IV поле 7×7, с уровня V оно вырастает до 8×8.</p>
    {technologies.length > 0 && <>
      <p>Для новых технологий нужен исследовательский центр уровня 3 и предыдущие исследования ветки.</p>
      <div className="firstShiftLine">
        {technologies.map(item => <button type="button" key={item.key} disabled={busy} className="miniButton"
          onClick={() => onAction('research:' + item.key)}>{item.name}</button>)}
        {Number(game.research.labLevel ?? 0) < 3 && <button type="button" className="miniButton" disabled={busy}
          onClick={() => onAction(lab ? 'upgrade_lab' : 'build_lab')}>{lab ? 'К исследовательскому центру' : 'Выбрать место для центра'}</button>}
      </div>
    </>}
  </details>;
}

export function FirstShift(props: Props) {
  const { story, game, busy, journalRef, onAction, onRefresh } = props;
  const [hours, setHours] = useState(8);
  const open = story.phase === 'open';
  const forecast = useMemo(() => open ? shiftForecast(game, hours) : null, [game, hours, open]);
  const title = !open ? story.phase === 'planning' ? 'Как подготовить базу IV' : 'Центр колонии улучшается'
    : story.finale ? props.line === 'ready' ? 'Чай на всех' : 'Дорога домой' : story.count === 2 ? 'Обе записи получены' : 'Где зажечь свет?';
  return <details className="gameDetails firstShift" ref={journalRef} data-first-shift={story.phase}>
    <summary>
      <svg width="46" height="38" viewBox="0 0 46 38" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 30h40M5 30V19l8-6 8 6v11M10 30v-6h6v6m12 0 5-20 6 20m-9-8h7M28 13h11l-3-4h-6l-2 4ZM22 8v5m-2-3h4" />
        <path d="M7 4a7 7 0 0 0 8 8A6 6 0 1 1 7 4Z" fill="#ffd694" stroke="#ffd694" />
        <path d="M2 35c16-6 24 3 41-2M10 20h6" stroke="#ffcb8a" />
      </svg>
      <span><small>Первая смена · {open ? story.count + '/2' : 'База IV'}</small>{title}</span>
    </summary>
    <div className="firstShiftBody">
      {!open ? <BasePlan {...props} /> : <>
        {story.count < 2 && <p>{story.routes.some(route => route.status === 'building')
          ? 'Стройка оплачена. Запись появится, когда бригада закончит работу.'
          : story.count === 0
            ? 'Лида прислала два наряда. С чего начнём? Каждый готовый объект откроет запись. Можно построить оба.'
            : 'Одна запись уже в журнале. Заверши второй объект, чтобы собрать обе.'}</p>}
        {story.finale && <div className="firstShiftFinale" data-shift-finale>
          {props.line === 'ready' ? <>
            <strong>«Рассвет», дом 1 · После смены</strong>
            <p>Лида вернула Саше рисунок. На синей линии появились крошечные следы от ботинок. У самого порога их было столько, что карандаш порвал бумагу.</p>
            <p>«Я только тебя ждала», — сказала Саша и достала из шкафа остальные кружки.</p>
          </> : <>
          <strong>«Рассвет», дом 1 · Утро</strong>
          <p>Саша положила на стол листок. Синим карандашом она нарисовала две шахты, дом и дорожку между ними.</p>
          <p>«Здесь же нет дороги», — сказала Лида. Саша подвинула к ней карандаш. «Мам, а как вы ночью найдёте чай?»</p>
          </>}
          {props.line && <button type="button" className="miniButton" data-shift-line disabled={busy} onClick={() => onAction('shiftLine')}>
            Синяя линия<GameIcon name="arrow" size={14} />
          </button>}
          <button type="button" className="miniButton" data-shift-echo disabled={busy} onClick={() => onAction('echo')}>
            Стук под настилом<GameIcon name="arrow" size={14} />
          </button>
        </div>}
        {forecast ? <>
          <div className="firstShiftHours" role="group" aria-label="Через сколько вернёшься">
            <strong>Вернусь через</strong>
            {[1, 4, 8].map(h => <button type="button" data-shift-hours={h} key={h}
              aria-pressed={h === hours} onClick={() => setHours(h)}>{h} ч</button>)}
          </div>
          <div className="firstShiftLine" data-shift-baseline>Без новой стройки <Ledger values={forecast.baseline} /></div>
          <small>Сравниваем с тем же перерывом без стройки. Стоимость и время строительства уже учтены.</small>
          {!forecast.freeCells ? <div className="firstShiftLine shiftShort">Все клетки заняты.
            <button type="button" className="miniButton" disabled={busy} onClick={() => onAction(game.decor?.length ? 'decor' : 'upgrade_hq')}>
              {game.decor?.length ? 'К декору' : 'К центру колонии'}
            </button></div>
            : forecast.queueFull && <p className="shiftShort">Строители заняты. Дождись окончания работ.</p>}
          {forecast.reservedOre > 0 && <small>На рынке {number(forecast.reservedOre)} руды. Без покупателей вернётся {number(forecast.returnedOre)}.</small>}
          {forecast.premiumEnds && <small>К возвращению Premium истечёт. Доход рассчитан без его бонуса.</small>}
        </> : <div className="firstShiftLine">Не удалось сверить запасы.
          <button type="button" className="miniButton" onClick={onRefresh} disabled={busy}>Обновить</button></div>}
        {story.routes.map(route => <Branch key={route.type} {...props} route={route}
          option={forecast?.options.find(option => option.type === route.type)} />)}
        {story.hasAddress && !story.finale && <button type="button" className="miniButton" disabled={busy} onClick={() => onAction('address')}>
          Первый адрес · {story.letters}/6 писем<GameIcon name="arrow" size={15} />
        </button>}
        {story.count === 2 && !story.finale && <small>{story.hasAddress
          ? 'Для финала собери все шесть писем «Первого адреса».'
          : 'Продолжение истории откроется после полярной станции и шести писем «Первого адреса».'}</small>}
        <NewAtFour {...props} />
      </>}
    </div>
  </details>;
}
