'use client';

import { GameAmount, GameIcon } from '@/components/GameIcon';
import { durationText } from '@/lib/game/format';
import type { LabOrder } from '@/lib/game/lab-budget';
import type { SupplyTarget } from '@/lib/game/supply-targets';
import type { SupplyStep, SupplyTiming } from '@/lib/game/supply-timing';
import '@/app/supply-schedule.css';

type Props = {
  plan: SupplyTiming;
  target: SupplyTarget;
  busy: boolean;
  onProduction: (order: LabOrder) => void;
  direct?: boolean;
  onContracts?: () => void;
};

const format = (n: number) => n.toLocaleString('ru-RU');
const duration = (seconds: number) => durationText(seconds).replaceAll('.', '');
const time = (seconds: number) => seconds ? '≈ ' + duration(seconds) : 'сейчас';
const plurals = new Intl.PluralRules('ru');
function count(n: number, one: string, few: string, many: string) {
  const form = plurals.select(n);
  return format(n) + ' ' + (form === 'one' ? one : form === 'few' ? few : many);
}
const cycles = (n: number) => count(n, 'цикл', 'цикла', 'циклов');

export function timingLabel({ goal, issue }: SupplyTiming): string {
  if (issue) {
    const { kind, resource, amount } = issue;
    if (kind === 'foundry') return 'Нужен работающий цех';
    if (kind === 'space') return 'Нужно место для деталей';
    if (kind === 'capacity') return 'Не хватит места на складе';
    if (kind === 'limit') return 'Уточни план после пополнения запасов';
    if (resource === 'credits') return (plurals.select(amount) === 'one' ? 'Нужен ещё ' : 'Нужно ещё ')
      + count(amount, 'кредит', 'кредита', 'кредитов');
    if (resource === 'parts') return (plurals.select(amount) === 'one' ? 'Нужна ещё ' : 'Нужно ещё ')
      + count(amount, 'деталь', 'детали', 'деталей');
    return 'Нужно ещё ' + format(amount) + ' ' + ({ ore: 'руды', energy: 'энергии', science: 'науки' } as const)[resource];
  }
  if (!goal) return 'Проверь запасы';
  return goal.seconds ? 'До цели ' + time(goal.seconds) : 'На цель хватит';
}

function ScheduleStep({ step, stage = false }: { step: SupplyStep; stage?: boolean }) {
  return <div className="scheduleStep" data-timing-step={stage ? 'stage' : 'goal'}>
    <strong>{stage ? 'После награды' : 'Перед оплатой'}<span>{time(step.seconds)}</span></strong>
    {step.cycles > 0 && <div>Плавка · {cycles(step.cycles)}
      {step.batches > 1 && <> · {count(step.batches, 'партия', 'партии', 'партий')}</>}
      <GameAmount resource="ore">{format(step.oreSpent)}</GameAmount>
      <GameAmount resource="energy">{format(step.energySpent)}</GameAmount>
    </div>}
    <div className="scheduleStock"><span>На складе</span>
      {(['ore', 'energy', 'parts'] as const).map(resource =>
        <GameAmount key={resource} resource={resource}>{format(step.stock[resource])}</GameAmount>)}
    </div>
  </div>;
}

export function SupplySchedule({ plan, target, busy, onProduction, onContracts, direct = false }: Props) {
  const { issue, goal, stage, queuedParts, firstOrder, nextOrder } = plan;
  return <details className="supplySchedule" data-supply-schedule={direct ? 'direct' : 'project'}>
    <summary>
      <GameIcon name="clock" size={18} />
      <span><small>{direct ? 'Без новых поставок' : 'С учётом поставки'} · {target.name}</small>
        {issue && stage && <span>Награда {time(stage.seconds)}</span>}
        <strong className={issue ? 'scheduleWarning' : undefined}>{timingLabel(plan)}</strong>
      </span>
    </summary>
    <div className="scheduleBody">
      {queuedParts > 0 && <div className="scheduleLine">Уже оплачено в очереди <GameAmount resource="parts">{format(queuedParts)}</GameAmount></div>}
      {stage?.partial && <span className="scheduleWarning">Доставляй частями, чтобы освободить склад для следующей партии.</span>}
      {stage && <ScheduleStep step={stage} stage />}
      {goal && <ScheduleStep step={goal} />}
      {issue && <div className="scheduleWarning" data-timing-issue={issue.kind}>
        {issue.kind === 'capacity' && <>Расширь склад{!plan.demo && ' или сними товары с продажи'}. Не помещается <GameAmount resource={issue.resource}>{format(issue.amount)}</GameAmount>.</>}
        {issue.kind === 'space' && <>Для выдачи целого цикла нужно ещё {count(issue.amount, 'место', 'места', 'мест')} под детали.</>}
        {issue.kind === 'income' && (issue.resource === 'credits' ? 'Кредиты сами не копятся. Выполни контракт.' : 'Этот ресурс не поступает. Проверь производство в городе.')}
        {issue.kind === 'foundry' && 'Построй литейный цех или дождись, когда он заработает.'}
        {issue.kind === 'limit' && 'Проверь очередь цеха и вернись к расчёту.'}
      </div>}
      {issue?.kind === 'income' && issue.resource === 'credits' && onContracts &&
        <button type="button" className="miniButton" disabled={busy} onClick={onContracts}>Сравнить контракты</button>}
      {target.requirement && <span className="scheduleWarning">{target.requirement}.</span>}
      {!firstOrder && nextOrder && <div className="scheduleLine" data-timing-wait>
        В очередь {nextOrder.seconds ? 'через ' + duration(nextOrder.seconds) : 'после поставки'} · {cycles(nextOrder.order.cycles)}
      </div>}
      {firstOrder && <div className="scheduleBatch">
        <div className="scheduleLine scheduleIngredients"><span>Первая партия</span>
          <GameAmount resource="ore">{format(firstOrder.ore)}</GameAmount>
          <GameAmount resource="energy">{format(firstOrder.energy)}</GameAmount>
          <GameIcon name="arrow" size={14} />
          <GameAmount resource="parts">{format(firstOrder.parts)}</GameAmount>
        </div>
        <button type="button" className="miniButton" data-timing-order disabled={busy} onClick={() => onProduction(firstOrder)}>
          Проверить в цехе · {cycles(firstOrder.cycles)}<GameIcon name="arrow" size={15} />
        </button>
      </div>}
      <small>Срок до оплаты при текущей добыче и обычной плавке. Запускай партии{!direct && ' и забирай награду'} сразу.
        {' '}За один перерыв ресурсы копятся до {format(plan.offlineHours)} ч.{plan.demo && ' Шаг в демо — 5 мин.'}</small>
    </div>
  </details>;
}
