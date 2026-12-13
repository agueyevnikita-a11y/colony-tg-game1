import { BUILDINGS, type ResourceCost } from './config';
import { firstFlight, type FlightSnapshot } from './first-flight';
import type { ResearchConfig } from './research';

export type FlightProgress = {
  expeditions?: FlightSnapshot;
  expeditionsEnabled?: boolean;
  expeditionsUnlocked?: boolean;
  flightsStarted?: number | string;
  flightsCompleted?: number | string;
};

export type SignalGoal = { name: string; cost: ResourceCost; kind: 'building' | 'research' };

type PlanInput = {
  buildings: readonly { type: string; status?: string; level?: number | string; nextUpgrade?: { cost: ResourceCost } | null }[];
  research?: { completed: readonly string[]; active?: unknown; catalog: readonly ResearchConfig[]; labStatus?: string };
  development?: FlightProgress;
  pinnedKey?: string | null;
  now: number;
};

/** The city and workshop use the same next objective. Never overwrite the player's stored plan. */
export function signalPlan({ buildings, research, development, pinnedKey, now }: PlanInput) {
  const hq = buildings.find(b => b.type === 'hq');
  const hqLevel = Number(hq?.level ?? 1);
  const center = buildings.find(b => b.type === 'expedition_center' && b.status === 'active')
    ?? buildings.find(b => b.type === 'expedition_center');
  const completedKeys = Array.isArray(research?.completed) ? research.completed : [];
  const completedSet = new Set<string>(completedKeys);
  const flight = firstFlight({
    expeditions: development?.expeditions, started: development?.flightsStarted, completed: development?.flightsCompleted,
    launches: development?.expeditionsEnabled !== false,
    unlocked: development?.expeditionsUnlocked ?? completedSet.has('expedition_protocols'),
    hqLevel, centerStatus: center?.status, now,
  });
  const plannedResearchKey = pinnedKey && completedSet.has(pinnedKey)
    && ['basic_theory', 'extraction_ai', 'expedition_protocols'].includes(pinnedKey) ? null : pinnedKey;
  const followFlight = !plannedResearchKey && flight.kind !== 'unavailable' && flight.kind !== 'done';
  const mining = research?.catalog?.find(item => item.key === 'extraction_ai');
  const followMine = !plannedResearchKey && !followFlight && !!mining
    && completedSet.has('basic_theory') && !completedSet.has('extraction_ai');
  let workshopGoal: SignalGoal | undefined;
  if (!research?.active) {
    if (followFlight && flight.kind === 'build' && !center) {
      const { name, baseBuildCost: cost } = BUILDINGS.expedition_center;
      workshopGoal = { name, cost, kind: 'building' };
    } else if (completedSet.has('basic_theory') && research?.labStatus === 'active') {
      if (mining && (followMine || plannedResearchKey === mining.key)) {
        workshopGoal = { name: mining.name, cost: mining.cost, kind: 'research' };
      } else if ((followFlight || plannedResearchKey === 'expedition_protocols') && flight.kind === 'research'
        && hqLevel === 2 && hq?.status === 'active' && hq.nextUpgrade?.cost.parts) {
        workshopGoal = { name: 'База уровня 3', cost: hq.nextUpgrade.cost, kind: 'building' };
      }
    }
  }
  return { flight, plannedResearchKey, followFlight, followMine, workshopGoal, completedKeys, completedSet };
}
