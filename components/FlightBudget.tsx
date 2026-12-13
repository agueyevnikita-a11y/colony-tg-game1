'use client';

import { GameAmount, GameIcon } from '@/components/GameIcon';
import type { FlightExpenses } from '@/lib/game/signal-plan';
import type { LabOrder } from '@/lib/game/lab-budget';
import { durationText } from '@/lib/game/format';
import '@/app/flight-budget.css';

type Props = {
  plan: FlightExpenses;
  credits: number;
  stock: Record<string, unknown>;
  offers?: readonly { period: 'daily' | 'weekly'; credits: number }[];
  parallel?: LabOrder | null;
  goal?: string;
  busy: boolean;
  onAction: (action: string) => void;
};

const amount = (n: number) => n.toLocaleString('ru-RU');

export function QuestCreditOffers({ offers, busy, onAction }: Pick<Props, 'offers' | 'busy' | 'onAction'>) {
  const ready = offers?.filter(item => item.credits > 0);
  if (!ready?.length) return null;
  return <div className="flightOffers">
    <span>Перед продажей руды проверь награды за задания.</span>
    {ready.map(item => <button key={item.period} type="button" className="miniButton" disabled={busy}
      onClick={() => onAction(item.period)}>
      {item.period === 'weekly' ? 'Неделя' : 'Сегодня'} <GameAmount resource="credits">+{amount(item.credits)}</GameAmount>
      <GameIcon name="arrow" size={14} />
    </button>)}
  </div>;
}

export function FlightBudget({ plan, credits, stock, offers, parallel, goal, busy, onAction }: Props) {
  if (!Number.isFinite(credits) || credits < 0) return null;
  const gap = Math.max(0, plan.credits - credits);
  const canStart = parallel && Number(stock.ore) >= parallel.ore && Number(stock.energy) >= parallel.energy;
  return <div className="flightBudget">
    {parallel && goal && canStart && <div className="flightBatch">
      <span><strong>Подготовь детали заранее</strong>
        Для цели «{goal}» цех выплавит {parallel.parts} деталей за {durationText(parallel.seconds)}</span>
      <button type="button" className="miniButton" disabled={busy} onClick={() => onAction('production')}>
        Рассчитать плавку<GameIcon name="arrow" size={14} /></button>
    </div>}
    {gap > 0 && <QuestCreditOffers offers={offers} busy={busy} onAction={onAction} />}
    <details className="gameDetails flightLedger">
      <summary><span>До первой разведки</span><span>{gap ? 'Ещё ' + amount(gap) + ' кр.' : 'Кредитов хватает'}</span></summary>
      <div className="flightRows">
        {plan.steps.map(step => <div key={step.label}><span>{step.label}</span>
          <div>{Object.entries(step.cost).map(([key, n]) =>
            <GameAmount key={key} resource={key} showLabel size={15}>{amount(n)}</GameAmount>)}</div>
        </div>)}
      </div>
      <p>Осталось заплатить {amount(plan.credits)} кр. В наличии {amount(credits)} кр.
        {' '}В расчёте только неоплаченные этапы. Руда и энергия на изготовление деталей считаются отдельно в цехе.</p>
    </details>
  </div>;
}
