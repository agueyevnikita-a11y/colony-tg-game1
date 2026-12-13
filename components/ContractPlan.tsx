'use client';

import { GameAmount, GameIcon } from '@/components/GameIcon';
import { GoalSelect, type SupplyComparison } from '@/components/SupplyPicker';
import { timingLabel } from '@/components/SupplySchedule';
import { compareContracts, preparationSeconds, tradeFits, type ContractPlan, type TradeRow } from '@/lib/game/contract-plan';
import { durationText } from '@/lib/game/format';
import type { SupplyTarget } from '@/lib/game/supply-targets';
import '@/app/contract-plan.css';

const wait = (seconds: number) => durationText(seconds).replaceAll('.', '');
const count = (n: number) => n.toLocaleString('ru-RU');
const lot = (row: TradeRow) => <GameAmount resource={row.resource}>{count(row.amount)}</GameAmount>;

type Props = SupplyComparison & {
  target: SupplyTarget; plan: ContractPlan; now: number; locked: boolean;
  onPlan?: () => void; onMarket?: () => void; onInspect: (id: string) => void;
};

export function ContractGoal({ target, targets, onSelectTarget, onOpenTarget, plan, now, locked, onPlan, onMarket, onInspect }: Props) {
  const { best, instant, saving } = compareContracts(plan, now);
  return <div className="projectTarget contractGuide contractGoal" data-contract-goal={target.id}>
    <GoalSelect contracts target={target} targets={targets ?? []} busy={locked} onSelectTarget={onSelectTarget} />
    <div className="contractGoalLine" data-contract-gap={plan.gap}>
      {plan.gap ? <>До оплаты не хватает <GameAmount resource="credits">{count(plan.gap)}</GameAmount></>
        : <><GameIcon name="check" size={15} />Кредитов хватает. Для этой цели продавать ничего не нужно.</>}
    </div>
    {best && <button type="button" className="contractPick" data-contract-pick={best.id}
      disabled={locked} onClick={() => onInspect(best.id)}>
      <span>{best.plan.trade?.seconds ? 'Подготовить' : 'Можно сдать'} {lot(best)}
        <GameIcon name="arrow" size={14} /><GameAmount resource="credits">{count(best.credits)}</GameAmount>
      </span>
      {saving > 0 && instant ? <span>Сэкономишь {wait(saving)} по сравнению с продажей {count(instant.amount)} {instant.resource === 'ore' ? 'руды' : 'деталей'} сейчас</span>
        : <span>{timingLabel(best.plan)} · посмотреть заказ</span>}
    </button>}
    {!!plan.gap && !best && plan.direct.goal && <span>Без продажи · {timingLabel(plan.direct)}</span>}
    {target.requirement && <small className="projectRequirement">{target.requirement}.</small>}
    <div className="contractGoalLine">
      {onOpenTarget && <button type="button" className="miniButton" disabled={locked} onClick={() => onOpenTarget(target)}>
        {target.kind === 'research' ? 'К технологии' : target.kind === 'upgrade' ? 'К улучшению' : 'К выбору места'}
      </button>}
      {onPlan && <button type="button" className="miniButton" disabled={locked} onClick={onPlan}>К плану</button>}
      {onMarket && <button type="button" className="miniButton" disabled={locked} onClick={onMarket}>На рынок</button>}
    </div>
    <details>
      <summary>Как считаем сроки</summary>
      <small>Считаем время до оплаты по текущей добыче, очереди и обычной плавке. Сравниваем по одному заказу.
        {' '}Забирай партии сразу и возвращайся каждые {count(plan.direct.offlineHours)} ч или чаще.
        {' '}Будущие награды проектов и продажи на рынке не учтены.{plan.direct.demo && ' Шаг в демо — 5 мин.'}</small>
    </details>
  </div>;
}

export function TradeImpact({ row, now, id }: { row: TradeRow; now: number; id: string }) {
  const { plan, delay, remaining } = row;
  const { trade } = plan;
  const seconds = preparationSeconds(row, now);
  if (!trade || !tradeFits(row, now)) return <div id={id} className="tradeImpact tradeCaution" data-trade-blocked>
    {!trade ? timingLabel(plan) : <>На подготовку нужно {wait(seconds)}. До конца заказа не успеть.</>}
  </div>;
  return <div id={id} className="tradeImpact" data-trade-impact={row.id}>
    {trade.seconds > 0 && <div>{seconds ? 'До сдачи ≈ ' + wait(seconds) : 'Проверь поступление на склад'}
      {trade.cycles > 0 && <> · плавка
        <GameAmount resource="ore">{count(trade.oreSpent)}</GameAmount>
        <GameAmount resource="energy">{count(trade.energySpent)}</GameAmount>
      </>}
    </div>}
    <strong>{remaining ? <>Не хватит ещё <GameAmount resource="credits">{count(remaining)}</GameAmount></>
      : plan.goal ? timingLabel(plan) : <>Кредитов хватит · {timingLabel(plan)}</>}</strong>
    {delay !== null && <div className={delay > 0 ? 'tradeCaution' : undefined} data-material-delay={delay}>
      {delay === 0 ? 'Материалы будут готовы в тот же срок'
        : 'Материалы на ' + wait(Math.abs(delay)) + (delay > 0 ? ' позже' : ' раньше') + ', чем без продажи'}
    </div>}
  </div>;
}
