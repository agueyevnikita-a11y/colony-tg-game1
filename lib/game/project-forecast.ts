import type { GoalCost, GoalResource } from './goal-budget';
import {
  SUPPLY_PROJECT_RESOURCES, SUPPLY_PROJECTS,
  type SupplyProjectReward, type SupplyProjectState, type SupplyRequirements,
} from './supply-projects';

export type ProjectForecast = {
  before: Record<GoalResource, number>;
  after: Record<GoalResource, number>;
  missingForStage: SupplyRequirements;
  unreserved: SupplyRequirements;
  incomingParts: number;
  reward: SupplyProjectReward;
};

const valid = (value: number) => Number.isSafeInteger(value) && value >= 0;
const keys = [...SUPPLY_PROJECT_RESOURCES, 'credits', 'science'] as const;

/**
 * Compare one unpaid reward against the goal. Any shortfall in the shipment
 * is sourced exactly when needed. No future income or smelting costs are assumed.
 */
export function projectForecast(project: SupplyProjectState, resources: Record<string, unknown>,
  cost: GoalCost, queuedParts = 0): ProjectForecast | null {
  if (!project || project.completed !== false || project.completedAt != null || !valid(queuedParts)
    || !valid(project.version) || !project.version || !valid(project.stageIndex)
    || !SUPPLY_PROJECTS.some(item => item.id === project.id)
    || !Array.isArray(project.stages) || !resources || !cost || typeof cost !== 'object' || Array.isArray(cost)) return null;

  // A started project's saved terms may differ from the current catalog.
  const stage = project.stages[project.stageIndex];
  const reward = stage?.reward;
  if (!reward || !valid(reward.credits) || !valid(reward.science) || !valid(reward.crystals)
    || !Array.isArray(reward.cosmeticIds) || reward.cosmeticIds.some(id => typeof id !== 'string')) return null;

  const before = { ore: 0, energy: 0, parts: 0, credits: 0, science: 0 };
  const after = { ...before };
  const missingForStage = { ore: 0, energy: 0, parts: 0 };
  const unreserved = { ...missingForStage };
  for (const key of keys) {
    const raw = resources[key];
    const amount = typeof raw === 'string' && raw.trim() ? Number(raw) : raw;
    const required = cost[key] === undefined ? 0 : cost[key];
    if (typeof amount !== 'number' || !valid(Math.floor(amount)) || !valid(required)) return null;
    const stock = Math.floor(amount);
    before[key] = Math.max(0, required - stock);
    if (key === 'credits' || key === 'science') {
      after[key] = Math.max(0, before[key] - reward[key]);
      continue;
    }
    const left = project.remaining?.[key];
    const delivered = project.delivered?.[key];
    const total = stage.requirements?.[key];
    if (!valid(left) || !valid(delivered) || !valid(total) || delivered + left !== total) return null;
    missingForStage[key] = Math.max(0, left - stock);
    unreserved[key] = Math.min(left, Math.max(0, stock - required));
    after[key] = Math.max(0, required - Math.max(0, stock - left));
  }
  if (project.ready !== SUPPLY_PROJECT_RESOURCES.every(key => project.remaining[key] === 0)) return null;
  return {
    before, after, missingForStage, unreserved,
    incomingParts: Math.min(queuedParts, missingForStage.parts),
    reward: { ...reward, cosmeticIds: [...reward.cosmeticIds] },
  };
}
