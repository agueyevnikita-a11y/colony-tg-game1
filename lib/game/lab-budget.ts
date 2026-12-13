import { BUILDINGS, type ResourceCost } from './config';
import { availableFoundryLinks, foundryQueueCapacity, quoteFoundry, type FoundryBuilding, type FoundryLink } from './foundry';
import type { GoalCost } from './goal-budget';

export type LabOrder = {
  buildingId: string;
  link: FoundryLink;
  cycles: number;
  ore: number;
  energy: number;
  parts: number;
  seconds: number;
};

export type LabPlan = { order: LabOrder | null; incoming: number };
type Job = { building_id: string; parts_reward: number | string; completes_at: string };
type LabInput = {
  buildings: FoundryBuilding[];
  jobs?: readonly Job[];
  resources: Record<string, unknown>;
  partsMultiplier?: number;
  partsCapacity?: number;
};

function stock(value: unknown) {
  const parsed = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof parsed === 'number' && Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : NaN;
}

export function labPlan(input: LabInput): LabPlan | null {
  if (input.buildings.some(b => b.type === 'research_lab')) return null;
  return alloyPlan(input, BUILDINGS.research_lab.baseBuildCost.parts ?? 0);
}

/** Find a single ordinary alloy order for a city goal. Never charge for queued work twice. */
export function alloyPlan({ buildings, resources, jobs, partsMultiplier = 1, partsCapacity }: LabInput,
  required: number): LabPlan | null {
  const parts = stock(resources.parts);
  if (!Number.isSafeInteger(required) || required <= 0 || !Number.isFinite(parts) || !Array.isArray(jobs)
      || !(partsCapacity && Number.isSafeInteger(partsCapacity) && partsCapacity >= required)
      || !Number.isFinite(partsMultiplier) || partsMultiplier <= 0) return null;
  const foundries = buildings.filter(b => b.type === 'foundry');
  const ids = new Set(foundries.map(b => b.id));
  const paid = jobs.filter(job => ids.has(job.building_id));
  if (paid.some(job => !Number.isFinite(Date.parse(job.completes_at)) || !(stock(job.parts_reward) > 0))) return null;
  const pending = paid.reduce((sum, job) => sum + stock(job.parts_reward), 0);
  if (parts + pending > partsCapacity) return null;
  const gap = required - parts - pending;
  if (gap <= 0) return { order: null, incoming: pending };

  const choices: LabOrder[] = [];
  for (const foundry of foundries) {
    const level = Number(foundry.level);
    if (!foundry.id || foundry.status !== 'active' || !Number.isInteger(level) || level < 1 || level > 15) continue;
    const free = foundryQueueCapacity(level) - paid.filter(job => job.building_id === foundry.id).length;
    for (const link of availableFoundryLinks(foundry, buildings)) {
      const unit = quoteFoundry({ level, mode: 'standard', link, cycles: 1, partsMultiplier });
      const cycles = Math.ceil(gap / unit.cycleParts);
      if (cycles > free || parts + pending + unit.cycleParts * cycles > partsCapacity) continue;
      choices.push({ buildingId: foundry.id, link, cycles, ore: cycles * unit.ore, energy: cycles * unit.energy,
        parts: cycles * unit.cycleParts, seconds: cycles * unit.cycleSeconds });
    }
  }
  const short = (order: LabOrder) => Number(order.ore > stock(resources.ore) || order.energy > stock(resources.energy));
  const order = choices.sort((a, b) => short(a) - short(b) || a.ore - b.ore || a.energy - b.energy || a.seconds - b.seconds)[0] ?? null;
  return { order, incoming: pending + (order?.parts ?? 0) };
}

export function labReserve(plan?: LabPlan | null) {
  const cost = BUILDINGS.research_lab.baseBuildCost;
  return {
    ore: (cost.ore ?? 0) + (plan?.order?.ore ?? 0),
    energy: (cost.energy ?? 0) + (plan?.order?.energy ?? 0),
    credits: cost.credits ?? 0,
    parts: Math.max(0, (cost.parts ?? 0) - (plan?.incoming ?? 0)),
  };
}

/** Extra purchases are allowed. Warn only about balances they actually make worse. */
export function labSpendingGap(resources: Record<string, unknown>, purchase: ResourceCost, plan: LabPlan | null) {
  const cost = labReserve(plan);
  const gap: GoalCost = {};
  for (const key of ['ore', 'energy', 'credits', 'parts'] as const) {
    const price = stock(purchase[key] ?? 0);
    if (!Number.isFinite(price)) return null;
    if (!price) continue;
    const before = stock(resources[key]);
    if (!Number.isFinite(before) || before < price) return null;
    const target = cost[key];
    if (before - price < target) gap[key] = target - (before - price);
  }
  return Object.keys(gap).length ? gap : null;
}

/** Parallel sources are bounded by the slowest resource. Do not promise availability for blocked stock. */
export function labWaitSeconds({ missing, storageBlocked, partsAt, now, oreRate, offlineCapHours }: {
  missing: GoalCost; storageBlocked: boolean; partsAt?: string; now: number; oreRate?: number; offlineCapHours?: number;
}): number | null {
  if (storageBlocked || missing.credits || missing.energy || missing.science || !Number.isFinite(now)) return null;
  const partsSeconds = missing.parts ? (Date.parse(partsAt ?? '') - now) / 1000 : 0;
  if (!Number.isFinite(partsSeconds) || partsSeconds < 0) return null;
  if (missing.ore && !(oreRate && Number.isFinite(oreRate) && oreRate > 0)) return null;
  const oreSeconds = missing.ore && oreRate ? missing.ore * 3600 / oreRate : 0;
  if (oreSeconds > 0 && !(offlineCapHours && oreSeconds <= offlineCapHours * 3600)) return null;
  return Math.ceil(Math.max(oreSeconds, partsSeconds));
}
