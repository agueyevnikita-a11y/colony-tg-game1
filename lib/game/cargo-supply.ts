import type { quoteExpeditionSettlement } from './expedition-quote';
import { SUPPLY_PROJECTS, type SupplyProjectResource, type SupplyProjectsState } from './supply-projects';

export type CargoSupplyPlan = {
  runId: string; projectKey: string; stageIndex: number; resource: SupplyProjectResource; amount: number;
};

type Suggestion = { plan: CargoSupplyPlan; projectName: string; remainingSpaceNeeded: Record<string, number> };

function quantity(value: unknown) {
  return typeof value === 'number' || typeof value === 'string' && value.trim() ? Number(value) : NaN;
}

/** One draft only. The settlement quote already accounts for the space freed by paying for a choice. */
export function cargoSupplySuggestion({ runId, quote, resources, cost = {}, supplyProjects, selectedSupplyKey }: {
  runId: string;
  quote: ReturnType<typeof quoteExpeditionSettlement>;
  resources: Record<string, unknown>;
  cost?: Record<string, unknown>;
  supplyProjects?: SupplyProjectsState;
  selectedSupplyKey?: string;
}): Suggestion | null {
  if (!runId || quote.canClaim || Object.keys(quote.shortages).length > 0
    || !supplyProjects?.available || !supplyProjects.unlocked || supplyProjects.lockReason
    || supplyProjects.logistics?.status !== 'active' || !Array.isArray(supplyProjects.projects)) return null;

  let partial: Suggestion | null = null;
  for (const key of new Set([selectedSupplyKey, 'polar_lab'])) {
    if (!SUPPLY_PROJECTS.some(item => item.id === key)) continue;
    const project = supplyProjects.projects.find(item => item.id === key);
    if (!project || project.completed || project.ready || !Number.isSafeInteger(project.stageIndex)
      || !project.stages?.[project.stageIndex]) continue;
    for (const resource of ['ore', 'parts'] as const) {
      const needed = Math.ceil(quote.storageShortages[resource]);
      const remaining = project.remaining?.[resource];
      const stock = quantity(resources[resource]);
      const reserved = quantity(cost[resource] ?? 0);
      if (!Number.isSafeInteger(needed) || needed <= 0 || !Number.isSafeInteger(remaining) || remaining <= 0
        || !Number.isFinite(stock) || !Number.isFinite(reserved) || reserved < 0 || stock - reserved < needed) continue;
      const amount = Math.min(needed, remaining, 1_000_000);
      const suggestion = {
        projectName: project.name,
        plan: { runId, projectKey: project.id, stageIndex: project.stageIndex, resource, amount },
        remainingSpaceNeeded: { ...quote.storageShortages, [resource]: Math.max(0, quote.storageShortages[resource] - amount) },
      };
      // Prefer clearing one whole bottleneck, even if the selected stage only takes a small part.
      if (amount === needed) return suggestion;
      partial ??= suggestion;
    }
  }
  return partial;
}
