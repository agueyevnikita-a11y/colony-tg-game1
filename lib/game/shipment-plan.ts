import { availableFoundryLinks, foundryQueueCapacity, quoteFoundry, type FoundryBuilding } from './foundry';
import type { LabOrder } from './lab-budget';
import type { SupplyProjectState } from './supply-projects';
import { supplyProductionPlan } from './supply-production';

export type ShipmentSnapshot = {
  buildings: FoundryBuilding[];
  activeJobs?: readonly { building_id: string; parts_reward: number | string; completes_at: string }[];
  state: Record<string, unknown>;
  caps: { parts?: unknown };
  escrow?: { parts?: unknown };
  production?: { partsMultiplier?: number };
  supplyProjects?: { available: boolean; unlocked: boolean };
};
type Stage = Pick<SupplyProjectState, 'remaining' | 'completed' | 'ready'>;
const inputs = ['ore', 'energy'] as const;
type Material = typeof inputs[number];
type Batch = {
  order: LabOrder;
  remainingAfterBatch: number;
  safe: Record<Material, number>;
  short: Record<Material, number>;
  affected: Material[];
};

function stock(value: unknown) {
  const count = typeof value === 'string' && value.trim() ? Number(value) : value;
  return typeof count === 'number' && Number.isSafeInteger(count) && count >= 0 ? count : NaN;
}

/** One standard batch. The market has already removed listed stock, but still occupies storage. */
export function shipmentPlan(game: ShipmentSnapshot | undefined, project: Stage) {
  if (!game?.supplyProjects?.available || !game.supplyProjects.unlocked || project.completed || project.ready
    || !Array.isArray(game.buildings) || !Array.isArray(game.activeJobs)) return null;
  const { remaining } = project;
  const ore = stock(game.state?.ore), energy = stock(game.state?.energy), parts = stock(game.state?.parts);
  const capacity = stock(game.caps?.parts) - stock(game.escrow?.parts ?? 0);
  const partsMultiplier = game.production?.partsMultiplier ?? 1;
  if (![ore, energy, parts, capacity].every(Number.isFinite) || parts > capacity
    || ![remaining.ore, remaining.energy, remaining.parts].every(n => Number.isSafeInteger(n) && n >= 0)
    || remaining.parts <= parts || !Number.isFinite(partsMultiplier) || partsMultiplier <= 0) return null;

  const foundries = game.buildings.filter(b => b.type === 'foundry');
  const ids = new Set(foundries.map(b => b.id));
  const jobs = game.activeJobs.filter(job => ids.has(job.building_id));
  if (jobs.some(job => !(stock(job.parts_reward) > 0) || !Number.isFinite(Date.parse(job.completes_at)))) return null;
  const queuedParts = jobs.reduce((sum, job) => sum + stock(job.parts_reward), 0);
  if (parts + queuedParts >= remaining.parts) return null;
  const room = capacity - parts - queuedParts;
  const deliverable = { ore: Math.min(remaining.ore, ore), energy: Math.min(remaining.energy, energy) };
  const choices: Batch[] = [];
  let release = Infinity;

  for (const foundry of foundries) {
    const level = Number(foundry.level);
    if (!foundry.id || foundry.status !== 'active' || !Number.isInteger(level) || level < 1 || level > 15) continue;
    const slots = foundryQueueCapacity(level) - jobs.filter(job => job.building_id === foundry.id).length;
    if (slots <= 0) continue;
    const standard = { level, mode: 'standard', partsMultiplier } as const;
    const { cycleParts } = quoteFoundry({ ...standard, link: 'none', cycles: 1 });
    if (cycleParts <= 0 || !Number.isSafeInteger(cycleParts * slots)) continue;
    if (room < cycleParts) {
      release = Math.min(release, cycleParts - room);
      continue;
    }
    const plan = supplyProductionPlan({ requiredParts: remaining.parts, currentParts: parts, queuedParts,
      cycleParts, freeSlots: Math.min(slots, Math.floor(room / cycleParts)) });
    const cycles = plan.suggestedCycles;
    for (const link of availableFoundryLinks(foundry, game.buildings)) {
      const quote = quoteFoundry({ ...standard, link, cycles });
      const order = { buildingId: foundry.id, link, cycles, ore: quote.ore, energy: quote.energy,
        parts: quote.parts, seconds: quote.seconds };
      const safe = { ore: Math.min(remaining.ore, Math.max(0, ore - order.ore)),
        energy: Math.min(remaining.energy, Math.max(0, energy - order.energy)) };
      const short = { ore: Math.max(0, order.ore - ore), energy: Math.max(0, order.energy - energy) };
      choices.push({ order, remainingAfterBatch: plan.remainingAfterBatch, safe, short,
        affected: inputs.filter(key => safe[key] < deliverable[key]) });
    }
  }

  // Prefer a payable order, then stage progress and the fewest conflicts with deliveries.
  const payable = (choice: Batch) => Number(!choice.short.ore && !choice.short.energy);
  const batch = choices.sort((a, b) => payable(b) - payable(a) || a.remainingAfterBatch - b.remainingAfterBatch
    || a.affected.length - b.affected.length || a.short.ore - b.short.ore || a.short.energy - b.short.energy
    || a.order.ore - b.order.ore || a.order.energy - b.order.energy || a.order.seconds - b.order.seconds)[0];
  if (!batch) return release <= parts ? { kind: 'storage' as const, release } : null;
  return batch.affected.length ? { kind: 'batch' as const, ...batch } : null;
}
