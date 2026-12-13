import type { GoalCost } from './goal-budget';
import { supplyTiming, type SupplySale, type TimingSnapshot } from './supply-timing';

export type Offer = SupplySale & { id: string; deadline: number };

/** Quote each contract in isolation. Never borrow the reward of an unclaimed project,
 * a second contract or an unfilled market listing to pay for this one. */
export function contractPlan(game: TimingSnapshot | undefined, cost: GoalCost, offers: Offer[]) {
  const direct = supplyTiming(game, null, cost);
  if (!game || !direct) return null;
  const snapshot = Date.parse(String(game.state.last_tick_at ?? ''));
  const gap = Math.max(0, (cost.credits ?? 0) - Number(game.state.credits));
  const materials = { ore: cost.ore, parts: cost.parts, energy: cost.energy };
  const baseline = Object.values(materials).some(n => n && n > 0)
    ? supplyTiming(game, null, materials)?.goal?.seconds : undefined;
  const rows = offers.flatMap(offer => {
    if (!offer.id || !Number.isFinite(offer.deadline)) return [];
    const plan = supplyTiming(game, null, cost, offer);
    if (!plan) return [];
    const after = plan.trade && baseline !== undefined
      ? supplyTiming(game, null, materials, offer)?.goal?.seconds : undefined;
    const delay = after !== undefined && baseline !== undefined ? after - baseline : null;
    const remaining = plan.trade ? Math.max(0, (cost.credits ?? 0) - plan.trade.stock.credits) : null;
    return [{ ...offer, plan, delay, remaining, snapshot }];
  });
  return { direct, gap, baseline, rows };
}
export type ContractPlan = NonNullable<ReturnType<typeof contractPlan>>;
export type TradeRow = ContractPlan['rows'][number];

/** Mining and paid queues are already running while the offer is on screen.
 * A new batch still has to be launched by the player. */
export function preparationSeconds(row: TradeRow, now: number) {
  const trade = row.plan.trade;
  if (!trade) return Infinity;
  if (trade.cycles || !Number.isFinite(row.snapshot)) return trade.seconds;
  return Math.max(0, trade.seconds - Math.max(0, now - row.snapshot) / 1000);
}

/** Only delivery must beat the deadline. The city may finish saving much later. */
export function tradeFits(row: TradeRow, now: number) {
  return now + preparationSeconds(row, now) * 1000 < row.deadline;
}

export function compareContracts(plan: ContractPlan, now: number) {
  const candidates = plan.rows.filter(row => plan.gap > 0 && row.remaining === 0 && tradeFits(row, now)
    && row.plan.goal && row.plan.goal.seconds < (plan.direct.goal?.seconds ?? Infinity))
    .sort((a, b) => a.plan.goal!.seconds - b.plan.goal!.seconds
      || a.plan.trade!.seconds - b.plan.trade!.seconds || b.credits - a.credits);
  const best = candidates[0];
  const instant = candidates.find(row => row.plan.trade?.seconds === 0);
  const saving = instant && best ? instant.plan.goal!.seconds - best.plan.goal!.seconds : 0;
  return { best, instant, saving };
}
