import { goalBudget, type GoalCost } from './goal-budget';
import { MARKET_RULES, type MarketResource } from './market';

type Stock = Record<string, unknown>;
export type MarketTrade = { resource: MarketResource; amount: number } & (
  | { kind: 'buy'; cost: number }
  | { kind: 'sell'; net: number; usableCapacity?: number }
);

function units(raw: unknown) {
  const n = typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : raw;
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : NaN;
}

export function marketGoalGap(cost: GoalCost, resources: Stock) {
  for (const key of ['ore', 'energy', 'parts', 'credits', 'science'] as const) {
    const required = cost[key];
    if (required === undefined) continue;
    if (!Number.isSafeInteger(required) || required < 0 || (required > 0 && !Number.isFinite(units(resources[key])))) return null;
  }
  return goalBudget({ cost, resources }).missing;
}

/** The form already limits the order by remaining units, funds and unreserved storage. */
export function goalPurchaseAmount(cost: GoalCost, resources: Stock, resource: MarketResource, price: number, affordable: number) {
  if (!Object.hasOwn(MARKET_RULES, resource) || !Number.isSafeInteger(price) || price <= 0
    || !Number.isSafeInteger(affordable) || affordable <= 0) return 0;
  const needed = marketGoalGap(cost, resources)?.[resource] ?? 0;
  const spare = units(resources.credits) - (cost.credits ?? 0);
  return spare > 0 ? Math.min(needed, affordable, Math.floor(spare / price)) : 0;
}

/** A listing moves stock into escrow immediately. Only a single full fill pays the form's quoted net. */
export function marketGoalImpact(cost: GoalCost, resources: Stock, trade: MarketTrade) {
  const { resource, amount } = trade;
  if (!Object.hasOwn(MARKET_RULES, resource) || !Number.isSafeInteger(amount) || amount <= 0) return null;
  const before = marketGoalGap(cost, resources);
  const stock = units(resources[resource]);
  const balance = units(resources.credits);
  const buying = trade.kind === 'buy';
  const money = buying ? trade.cost : trade.net;
  const quantity = buying ? stock + amount : stock - amount;
  const credits = buying ? balance - money : balance + money;
  if (!before || !Number.isSafeInteger(money) || money <= 0 || !Number.isSafeInteger(quantity) || quantity < 0
    || !Number.isSafeInteger(credits) || credits < 0) return null;
  const next = { ...resources, [resource]: quantity, credits: buying ? credits : balance };
  // The panel already subtracts existing listings from usable capacity.
  const reserved = buying ? undefined : { caps: { [resource]: trade.usableCapacity }, escrow: { [resource]: amount } };
  const { missing: after, capacityMissing } = goalBudget({ cost, resources: next, ...reserved });
  const sold = buying ? null : goalBudget({ cost, resources: { ...next, credits } }).missing;
  const atRisk = buying ? 'credits' : resource;
  return { before, after, sold, storageGap: capacityMissing[resource] ?? 0, worse: (after[atRisk] ?? 0) > (before[atRisk] ?? 0) };
}
