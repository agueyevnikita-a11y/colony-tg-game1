'use client';

import { useEffect, useState } from 'react';
import { GameAmount, GameIcon } from './GameIcon';
import { PulseAligner } from './PulseAligner';
import { durationText } from '@/lib/game/format';
import { upgradeTarget } from '@/lib/game/supply-targets';
import type { EchoPlan, parallelEchoGoal } from '@/lib/game/echo-plan';
import type { GoalCost } from '@/lib/game/goal-budget';
import type { LabOrder } from '@/lib/game/lab-budget';
import '@/app/echo-journal.css';

type Quote = Extract<EchoPlan, { cost: GoalCost }>;
type Props = {
  plan: EchoPlan;
  busy: boolean;
  solved: boolean;
  journalRef?: React.Ref<HTMLDetailsElement>;
  order?: LabOrder | null;
  parallel?: ReturnType<typeof parallelEchoGoal>;
  queueFull: boolean;
  freeCells: number;
  earnings: { action: string; label: string };
  onSolve: () => void;
  onAction: (action: string) => void;
  onWorkshop: (goal: string, order: LabOrder | null) => void;
  onRefresh: () => void;
};

// Only the solved flag is local. Research and construction always
// come from the settled game, even after changing devices or clearing storage.
export function useEchoAlignment(owner: string, offline: boolean) {
  const [alignedOwner, setAlignedOwner] = useState('');
  const key = 'colony:echo-aligned:v1:' + owner;
  useEffect(() => {
    let aligned = false;
    if (owner && !offline) {
      try { aligned = localStorage.getItem(key) === '1'; } catch { /* Memory still works. */ }
    }
    setAlignedOwner(aligned ? owner : '');
  }, [owner, key, offline]);
  function solve() {
    if (!owner) return;
    setAlignedOwner(owner);
    if (!offline) {
      try { localStorage.setItem(key, '1'); } catch { /* Keep it for this session. */ }
    }
  }
  return { solved: !!owner && alignedOwner === owner, solve };
}

function Amounts({ cost }: { cost: GoalCost }) {
  return <span className="echoAmounts">{(['ore', 'energy', 'parts', 'credits', 'science'] as const).map(key =>
    cost[key] ? <GameAmount key={key} resource={key}>{cost[key].toLocaleString('ru-RU')}</GameAmount> : null)}</span>;
}

function Deadline({ endsAt, busy, onRefresh }: Pick<Props, 'busy' | 'onRefresh'> & { endsAt: string }) {
  const [now, setNow] = useState(() => Date.now());
  const end = Date.parse(endsAt);
  useEffect(() => {
    const interval = window.setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= end) window.clearInterval(interval);
    }, 1000);
    return () => window.clearInterval(interval);
  }, [end]);
  return end > now
    ? <span className="echoRow" role="timer"><GameIcon name="clock" size={16} />Осталось {durationText((end - now) / 1000)}</span>
    : <button type="button" className="miniButton" disabled={busy} onClick={onRefresh}>Проверить готовность</button>;
}

function Batch({ order }: { order: LabOrder }) {
  return <div className="echoRow echoBatch">
    <small>Циклов плавки · {order.cycles}</small>
    <span className="echoAmounts">
      <Amounts cost={{ ore: order.ore, energy: order.energy }} />
      <GameIcon name="arrow" size={14} /><Amounts cost={{ parts: order.parts }} />
    </span>
  </div>;
}

function Preparation({ plan, busy, onAction, order, queueFull, freeCells, earnings, onWorkshop, onRefresh }: Props & { plan: Quote }) {
  const { missing, queuedParts, partsToProduce } = plan;
  const technology = plan.phase === 'research';
  const goal = technology ? 'research:signal_analysis' : plan.phase === 'build'
    ? 'build:research_lab' : upgradeTarget(plan.labId, plan.targetLevel);
  const title = technology ? 'Спектральный анализ' : 'Исследовательский центр · ур. ' + plan.targetLevel;
  const action = technology ? goal : plan.phase === 'build' ? 'build_lab' : 'upgrade_lab';
  const blocked = Object.keys(plan.capacityMissing).length > 0;
  const space = plan.phase === 'build' && freeCells < 1;
  const needs = Object.keys(missing).length > 0;
  return <>
    <div className="echoRow"><strong>{title}</strong><span>{durationText(plan.seconds)}</span></div>
    <div className="echoRow">Стоимость <Amounts cost={plan.cost} /></div>
    {needs && <div className="echoRow echoGap">Не хватает <Amounts cost={missing} /></div>}
    {!!missing.parts && queuedParts > 0 && <small>Из них в оплаченной очереди · {Math.min(queuedParts, missing.parts)} дет.</small>}
    {space ? <>
      <p>Для центра нужна свободная клетка. Проверь декор на карте.</p>
      <button type="button" className="miniButton" disabled={busy} onClick={() => onAction('decor')}>К декору</button>
    </> : blocked ? <>
      <div className="echoRow">Нужно больше места на складе <Amounts cost={plan.capacityMissing} /></div>
      <button type="button" className="miniButton" disabled={busy} onClick={() => onAction(action)}>Проверить вместимость</button>
    </> : <>
      {!technology && queueFull && <div className="echoRow">Строители заняты
        <button type="button" className="miniButton" disabled={busy} onClick={onRefresh}>Проверить</button>
      </div>}
      {partsToProduce > 0 && order && <Batch order={order} />}
      <div className="echoActions">
        {partsToProduce > 0 && <button type="button" className="miniButton" data-echo-workshop disabled={busy}
          onClick={() => onWorkshop(goal, order ?? null)}>{order ? 'Проверить партию в цехе' : 'К цехам'}</button>}
        {!!missing.credits && <button type="button" className="miniButton" disabled={busy} onClick={() => onAction(earnings.action)}>{earnings.label}</button>}
        {!!missing.ore && <button type="button" className="miniButton" disabled={busy} onClick={() => onAction('building:mine')}>К шахте</button>}
        {!!missing.parts && !partsToProduce && <button type="button" className="miniButton" disabled={busy} onClick={onRefresh}>Проверить выдачу</button>}
        <button type="button" className="miniButton" disabled={busy} data-echo-next={plan.phase} onClick={() => onAction(action)}>
          {technology ? 'К технологии' : plan.phase === 'build' ? 'Выбрать место' : 'К улучшению центра'}<GameIcon name="arrow" size={14} />
        </button>
      </div>
    </>}
  </>;
}

function EchoStep(props: Props) {
  const { plan, onRefresh, busy, parallel, order } = props;
  if (plan.phase === 'complete') return <strong>Спектральный анализ изучен</strong>;
  if (plan.phase === 'refresh') return <>
    <p>Сверь состояние центра и список изученных технологий.</p>
    <button type="button" className="miniButton" disabled={busy} onClick={onRefresh}>Обновить данные</button>
  </>;
  if ('endsAt' in plan) return <>
    <strong>{plan.phase === 'upgrading' ? 'Работы оплачены · центр ур. ' + plan.targetLevel
      : plan.phase === 'waiting' ? 'Ждём завершения «' + plan.name + '»' : 'Спектральный анализ оплачен'}</strong>
    <Deadline key={plan.endsAt} endsAt={plan.endsAt} busy={busy} onRefresh={onRefresh} />
    {plan.phase === 'upgrading' && parallel && <div className="echoParallel" data-echo-parallel>
      <strong>Дальше · {parallel.name}</strong>
      {parallel.queuedParts > 0 && <small>В оплаченной очереди · {parallel.queuedParts} дет.</small>}
      {parallel.partsToProduce > 0 ? <>
        <p>Для следующего шага не хватает {parallel.partsToProduce} дет. Цех может работать во время стройки.</p>
        {order && <Batch order={order} />}
        <button type="button" className="miniButton" data-echo-workshop disabled={busy}
          onClick={() => props.onWorkshop(parallel.id, order ?? null)}>{order ? 'Проверить партию в цехе' : 'К цехам'}</button>
      </> : <small>На следующий шаг деталей хватит с учётом очереди.</small>}
    </div>}
  </>;
  return <Preparation {...props} plan={plan} />;
}

export function EchoJournal(props: Props) {
  const { plan, busy, solved, onSolve, journalRef, onAction } = props;
  const analyzed = plan.phase === 'complete';
  const done = solved && analyzed;
  const [replay, setReplay] = useState(false);
  return <details className="gameDetails echoJournal" ref={journalRef} data-echo-phase={plan.phase}>
    <summary>
      <svg width="44" height="38" viewBox="0 0 44 38" fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.7" aria-hidden="true">
        <rect x="2" y="3" width="40" height="31" rx="7" stroke="#52899b"/>
        <path d="M6 14h5l2-7 3 12 3-10 2 5h4l2-6 2 6h9" stroke="#91eff0"/>
        <path d="M6 26h8l2-6 3 10 3-8 2 4h4l2-5 2 5h6" stroke="#ffce88"/>
      </svg>
      <span><small>Стук под настилом · {Number(solved) + Number(analyzed)}/2</small>
        {done ? 'Вторая площадка' : !solved ? 'Сравнить две записи' : 'Найти ответ маяка'}
      </span>
    </summary>
    <div className="echoBody">
      <p>За чаем Лида включила запись с каски. Три удара. Саша перестала звенеть ложкой. «Мам, ты тут ещё в шахте. Откуда этот стук?»</p>
      <p>На полюсе сохранился позывной пилота и ответ посадочного маяка. Сравни их с записью Лиды.</p>
      <PulseAligner key={replay ? 'replay' : 'record'} solved={solved && !replay} analyzed={analyzed} onSolve={() => { setReplay(false); onSolve(); }} />
      {solved && !analyzed && <p>Первые три удара повторяют позывной. Лида слышит в паузе ещё один звук. Чтобы отделить его от шума бура, нужен спектральный анализ.</p>}
      {done && !replay ? <div className="echoEnding" data-echo-ending>
        <strong>Диспетчер · Архив посадок</strong>
        <p>«Наш маяк отвечает через три деления. А этот через два. Лида, дай ещё раз».</p>
        <p>На старой схеме Саша заметила маленькую двойку рядом с шахтой. Лида стряхнула крошки и расправила сгиб. Под ним пряталось слово «Запасная».</p>
        <small>След в журнале · Вторая площадка</small>
      </div> : !done && <div className="echoStep">
        {!analyzed && <small>Цель · центр ур. 3 и «Спектральный анализ»</small>}
        <EchoStep {...props} />
      </div>}
      {analyzed && <small>Новые экспедиции приносят на 15% больше науки за сам вылет. Бонус не действует на награды за события.</small>}
      <div className="echoActions">
        {solved && <button className="miniButton" type="button" disabled={busy} onClick={() => setReplay(!replay)}>
          {replay ? 'Вернуть совмещение' : 'Сравнить заново'}
        </button>}
        <button className="miniButton" type="button" disabled={busy} onClick={() => onAction('station')}>Архив полюса</button>
        {done && <button type="button" className="miniButton" disabled={busy} onClick={() => onAction('expeditions')}>К экспедициям</button>}
      </div>
    </div>
  </details>;
}
