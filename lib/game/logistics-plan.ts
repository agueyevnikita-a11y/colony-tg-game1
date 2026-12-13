import { BUILDINGS } from './config';
import type { quoteExpeditionSettlement } from './expedition-quote';
import type { SupplyProjectsState } from './supply-projects';

/** Show spendable stock after this specific choice, before any new construction. */
export function logisticsAfterFlight(
  supply: SupplyProjectsState | undefined, resources: Record<string, unknown>,
  quote: ReturnType<typeof quoteExpeditionSettlement>, cost: Record<string, unknown> = {},
) {
  if (!quote.canClaim || !supply?.available || supply.logistics || supply.lockReason !== 'logistics') return null;
  const price = BUILDINGS.logistics.baseBuildCost;
  const after = { credits: 0, parts: 0, ore: 0 };
  const missing = { ...after };
  for (const key of ['credits', 'parts', 'ore'] as const) {
    const raw = resources[key];
    const current = typeof raw === 'string' && raw.trim() ? Number(raw) : raw;
    if (typeof current !== 'number' || !Number.isFinite(current) || current < 0) return null;
    after[key] = Math.floor(current - Number(cost[key] ?? 0) + quote.reward[key]);
    if (!Number.isSafeInteger(after[key]) || after[key] < 0) return null;
    missing[key] = Math.max(0, (price[key] ?? 0) - after[key]);
  }
  return { after, missing };
}
