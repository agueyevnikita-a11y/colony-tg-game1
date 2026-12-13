import { GameAmount, GameIcon } from '@/components/GameIcon';
import type { GoalCost } from '@/lib/game/goal-budget';
import type { MarketResource } from '@/lib/game/market';
import { goalPurchaseAmount, marketGoalGap, marketGoalImpact, type MarketTrade } from '@/lib/game/market-goal';
import type { SupplyTarget } from '@/lib/game/supply-targets';
import '@/app/market-goal.css';

type Context = { target: SupplyTarget; resources: Record<string, unknown> };

const labels = { now: 'Сейчас', buy: 'После покупки', sell: 'После размещения', sold: 'При выкупе целиком' };

function Gap({ phase, missing, worse }: { phase: keyof typeof labels; missing: GoalCost; worse?: boolean }) {
  const entries = Object.entries(missing);
  const verb = phase === 'now' ? 'хватает' : 'хватит';
  return <div className={worse ? 'marketGoalGap isWarning' : 'marketGoalGap'}>
    {labels[phase]} {entries.length === 0 ? 'ресурсов' : 'не'} {verb}
    {entries.map(([key, value]) => <GameAmount key={key} resource={key} size={15}>{value.toLocaleString('ru-RU')}</GameAmount>)}
  </div>;
}

export function MarketGoal({ target, resources, locked, onOpenTarget, onPickTarget }: Context & {
  locked: boolean; onOpenTarget?: (target: SupplyTarget) => void; onPickTarget?: () => void;
}) {
  const missing = marketGoalGap(target.cost, resources);
  return <div className="marketGoal" data-market-goal={target.id}>
    <strong><GameIcon name="target" size={16} />Цель · {target.name}</strong>
    {missing && <Gap phase="now" missing={missing} />}
    {target.requirement && <span className="marketGoalRequirement">{target.requirement}</span>}
    {(onPickTarget || onOpenTarget) && <div className="marketGoalActions">
      {onPickTarget && <button type="button" className="miniButton" disabled={locked} onClick={onPickTarget}>Сменить цель</button>}
      {onOpenTarget && <button type="button" className="miniButton" disabled={locked} onClick={() => onOpenTarget(target)}>
        {target.kind === 'research' ? 'К технологии' : target.kind === 'upgrade' ? 'К улучшению' : 'К выбору места'}
        <GameIcon name="arrow" size={14} />
      </button>}
    </div>}
  </div>;
}

export function MarketGoalFill({ target, resources, resource, price, affordable, current, onFill }: Context & {
  resource: MarketResource; price: number; affordable: number; current: number; onFill: (amount: number) => void;
}) {
  const amount = goalPurchaseAmount(target.cost, resources, resource, price, affordable);
  if (!amount) return null;
  return <button type="button" className="miniButton" data-market-goal-fill={amount} disabled={amount === current} onClick={() => onFill(amount)}>
    Подставить для цели <GameAmount resource={resource}>{amount.toLocaleString('ru-RU')}</GameAmount>
  </button>;
}

export function MarketGoalImpact({ target, resources, trade }: Context & { trade: MarketTrade }) {
  const quote = marketGoalImpact(target.cost, resources, trade);
  if (!quote) return null;
  return <div className="marketGoalImpact" data-market-goal-impact={trade.kind}>
    <strong>Для цели «{target.name}»</strong>
    {trade.kind === 'buy' && <Gap phase="now" missing={quote.before} />}
    <Gap phase={trade.kind} missing={quote.after} worse={quote.worse} />
    {quote.sold && <>
      {quote.after.credits !== quote.sold.credits && <Gap phase="sold" missing={quote.sold} />}
      {quote.storageGap > 0
        ? <span className="marketGoalRequirement">Пока товар в резерве, для цели не хватит места под <GameAmount resource={trade.resource}>{quote.storageGap.toLocaleString('ru-RU')}</GameAmount>.</span>
        : <span>Товар в резерве занимает место на складе.</span>}
      <span>Кредиты поступят только за проданный товар.</span>
    </>}
  </div>;
}
