import { BUILDINGS, HQ_UPGRADES } from './config';
import { constructionQueue } from './construction';
import { buildTimeSec } from './economy';
import { alloyPlan } from './lab-budget';
import { buildingHourlyProduction } from './upgrade-preview';

type Workshop = Parameters<typeof alloyPlan>[0];
export type MineSnapshot = {
  buildings: Workshop['buildings'];
  state: Record<string, unknown> & { passive_carry?: { ore?: number } };
  caps: { ore: unknown; parts?: unknown };
  escrow?: { ore?: unknown; parts?: unknown };
  activeJobs?: Workshop['jobs'];
  research: { completed: readonly string[] };
  production?: { partsMultiplier?: number };
  offlineCapHours?: number;
};

function stock(value: unknown) {
  const count = typeof value === 'string' && value.trim() ? Number(value) : value;
  return typeof count === 'number' && Number.isSafeInteger(count) && count >= 0 ? count : NaN;
}

// Compare the ore needed for the same order under both plans. Smelting and
// construction may run in parallel, so this is not an ETA for the whole project.
function oreGoal(game: MineSnapshot, lab: boolean) {
  const cost = lab ? BUILDINGS.research_lab.baseBuildCost : HQ_UPGRADES[3].cost;
  const planned = alloyPlan({
    buildings: game.buildings, jobs: game.activeJobs, resources: game.state,
    partsMultiplier: game.production?.partsMultiplier,
    partsCapacity: stock(game.caps.parts) - stock(game.escrow?.parts ?? 0),
  }, cost.parts ?? 0);
  if (!planned) return null;
  return {
    lab, withSmelting: !!planned.order,
    ore: (cost.ore ?? 0) + (planned.order?.ore ?? 0),
  };
}

/** A read-only comparison for placement of the second ordinary mine. */
export function minePayback(game: MineSnapshot) {
  if (!Array.isArray(game?.buildings) || !Array.isArray(game.research?.completed)) return null;
  const mines = game.buildings.filter(b => b.type === 'mine');
  if (mines.length !== 1 || mines[0].status !== 'active') return null;
  const premium = game.state?.premium === true;
  if (constructionQueue(game.buildings, premium).full) return null;
  const price = BUILDINGS.mine.baseBuildCost;
  const oreCost = price.ore ?? 0, creditCost = price.credits ?? 0;
  const ore = stock(game.state?.ore), credits = stock(game.state?.credits);
  const capacity = stock(game.caps?.ore) - stock(game.escrow?.ore ?? 0);
  if (!(ore >= oreCost && credits >= creditCost && Number.isFinite(capacity))) return null;

  const context = { completedResearch: game.research.completed, premium };
  let before = 0;
  for (const b of game.buildings) {
    if (b.type !== 'mine' && b.type !== 'deep_mine') continue;
    const level = Number(b.level);
    if (!Number.isInteger(level) || level < 1 || level > BUILDINGS[b.type].maxLevel || b.status !== 'active') return null;
    before += buildingHourlyProduction({ ...b, level }, context)!.perHour;
  }
  const added = buildingHourlyProduction({ ...mines[0], level: 1 }, context)!.perHour;
  const after = before + added;
  const buildSeconds = buildTimeSec('mine', 1, premium);
  // Ore break-even counts the extra mine alone. All mines occupy the same storage.
  const repaySeconds = buildSeconds + Math.ceil(3600 * oreCost / added);
  const free = Math.max(0, capacity - (ore - oreCost));
  const required = Math.ceil(oreCost + before * repaySeconds / 3600);
  const creditBalance = credits - creditCost;
  const planning = game.buildings.some(b => b.type === 'hq' && Number(b.level) === 2 && b.status === 'active');
  const hasLab = game.buildings.some(b => b.type === 'research_lab');
  const creditGap = planning && hasLab ? Math.max(0, (HQ_UPGRADES[3].cost.credits ?? 0) - creditBalance) : 0;
  const goal = planning ? oreGoal(game, !hasLab) : null;
  let comparison = null;
  if (goal && goal.ore <= capacity) {
    const carry = Number(game.state.passive_carry?.ore ?? 0);
    const stockNow = ore + (carry > 0 && carry < 1 ? carry : 0);
    const currentWait = 3600 * Math.max(0, goal.ore - stockNow) / before;
    const gap = Math.max(0, goal.ore - stockNow + oreCost);
    // The existing mine keeps producing while the new site is under construction.
    const newWait = Math.min(3600 * gap / before, (3600 * gap + added * buildSeconds) / after);
    if (Math.max(currentWait, newWait) <= Number(game.offlineCapHours) * 3600 && Math.ceil(currentWait) !== Math.ceil(newWait)) {
      comparison = { ...goal, currentSeconds: Math.ceil(currentWait), newSeconds: Math.ceil(newWait) };
    }
  }
  return { before, after, added, oreCost, creditCost, creditBalance, creditGap, repaySeconds,
    free, extraSpace: Math.max(0, required - free), comparison };
}
