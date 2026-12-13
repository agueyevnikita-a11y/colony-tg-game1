import { expeditionByKey } from './expeditions';
import type { GoalCost } from './goal-budget';
import { BUILDINGS, HQ_UPGRADES, type ResourceCost } from './config';
import { firstFlight, type FlightSnapshot } from './first-flight';
import type { ResearchConfig } from './research';

export type FlightProgress = {
  expeditions?: FlightSnapshot;
  expeditionsEnabled?: boolean;
  expeditionsUnlocked?: boolean;
  flightsStarted?: number | string;
  flightsCompleted?: number | string;
  needsLogistics?: boolean;
};

export type SignalGoal = { name: string; cost: ResourceCost; kind: 'building' | 'research' };

export type FlightExpenses = {
  steps: { label: string; cost: GoalCost }[];
  credits: number;
};

type PlanInput = {
  buildings: readonly { type: string; status?: string; level?: number | string; nextUpgrade?: { cost: ResourceCost } | null }[];
  research?: { completed: readonly string[]; active?: { research_key?: string } | null; catalog: readonly ResearchConfig[]; labStatus?: string };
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
  const expeditionsUnlocked = development?.expeditionsUnlocked ?? completedSet.has('expedition_protocols');
  const flight = firstFlight({
    expeditions: development?.expeditions, started: development?.flightsStarted, completed: development?.flightsCompleted,
    launches: development?.expeditionsEnabled !== false,
    unlocked: expeditionsUnlocked,
    hqLevel, centerStatus: center?.status, now,
  });
  const plannedResearchKey = pinnedKey && completedSet.has(pinnedKey)
    && ['basic_theory', 'extraction_ai', 'expedition_protocols'].includes(pinnedKey) ? null : pinnedKey;
  const mining = research?.catalog?.find(item => item.key === 'extraction_ai');
  const protocols = research?.catalog?.find(item => item.key === 'expedition_protocols');
  // At HQ2 the mine is already reachable. Keep the flight branch as soon as the player
  // commits to HQ3, has legacy access, or explicitly chooses the protocols.
  const mineFirst = flight.kind === 'research' && !expeditionsUnlocked && !research?.active
    && hqLevel === 2 && hq?.status === 'active' && !!protocols && hqLevel < protocols.unlockHq
    && !!mining && hqLevel >= mining.unlockHq;
  const followMine = !plannedResearchKey && !!mining && completedSet.has('basic_theory') && !completedSet.has('extraction_ai')
    && (mineFirst || flight.kind === 'unavailable' || flight.kind === 'done');
  const followFlight = !plannedResearchKey && !followMine && flight.kind !== 'unavailable' && flight.kind !== 'done';
  let workshopGoal: SignalGoal | undefined;
  if (!research?.active) {
    if (flight.kind === 'done' && development?.needsLogistics && !plannedResearchKey && hqLevel >= 3
      && !buildings.some(b => b.type === 'logistics')) {
      const { name, baseBuildCost: cost } = BUILDINGS.logistics;
      workshopGoal = { name, cost, kind: 'building' };
    } else if (followFlight && flight.kind === 'build' && !center) {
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
  // The protocols have no parts cost, but a player can fund the research at the hub.
  const needProtocols = protocols && flight.kind === 'research' && (followFlight || plannedResearchKey === protocols.key)
    && hqLevel >= protocols.unlockHq && completedSet.has('basic_theory') && !completedSet.has(protocols.key)
    && research?.labStatus === 'active' && !research?.active;
  // A started technology and an upgrade are already paid. Prepare the next batch
  // while either timer runs, without changing an unrelated, manually selected goal.
  const active = research?.active;
  const activeKey = active?.research_key;
  const studyingMine = activeKey === 'extraction_ai';
  const studyingProtocols = activeKey === 'expedition_protocols';
  const towardFlight = followFlight || plannedResearchKey === 'expedition_protocols'
    || (studyingMine && plannedResearchKey === 'extraction_ai');
  let expenses: FlightExpenses | undefined;
  if (towardFlight && (flight.kind === 'research' || flight.kind === 'build') &&
      completedSet.has('basic_theory') && hqLevel >= 2 && (!active || studyingMine || studyingProtocols)
      && (protocols || expeditionsUnlocked)) {
    const steps: FlightExpenses['steps'] = [];
    if (hqLevel === 2 && hq?.status === 'active') {
      const cost = hq.nextUpgrade?.cost ?? HQ_UPGRADES[3].cost;
      steps.push({ label: 'База ур. 3', cost });
      if (studyingMine) workshopGoal = { name: 'База уровня 3', cost, kind: 'building' };
    }
    if (!expeditionsUnlocked && protocols && !studyingProtocols && !completedSet.has(protocols.key)) {
      steps.push({ label: protocols.name, cost: { ...protocols.cost, science: protocols.science } });
    }
    if (!center) {
      const { name, baseBuildCost: cost } = BUILDINGS.expedition_center;
      steps.push({ label: name, cost });
      if (hqLevel >= 3 || hq?.status === 'upgrading') workshopGoal = { name, cost, kind: 'building' };
    }
    if (steps.length) {
      const survey = expeditionByKey('local_survey');
      if (survey) steps.push({ label: survey.name, cost: survey.cost });
      expenses = { steps, credits: steps.reduce((sum, row) => sum + (row.cost.credits ?? 0), 0) };
    }
  }
  const contractGoal: SignalGoal | undefined = needProtocols
    ? { name: protocols.name, cost: protocols.cost, kind: 'research' } : workshopGoal;
  return { flight, plannedResearchKey, followFlight, followMine, workshopGoal, contractGoal, expenses, completedKeys, completedSet };
}
