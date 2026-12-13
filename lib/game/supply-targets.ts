import type { BuildingConfig, ResourceCost } from './config';
import type { GoalCost } from './goal-budget';
import type { ResearchConfig } from './research';
import { buildResearchPlan } from './research-plan';

export type SupplyTarget = {
  id: string;
  name: string;
  cost: GoalCost;
  kind: 'research' | 'upgrade' | 'build';
  key: string;
  requirement?: string;
};

type Snapshot = {
  state?: { hq_level?: number | string };
  catalog?: (BuildingConfig & { type: string; unlockedByResearch?: boolean })[];
  buildings?: {
    id: string; type: string; x: number; y: number; status: string; level: number | string;
    nextUpgrade?: { level: number; cost: ResourceCost } | null;
  }[];
  research?: { labLevel?: number; labStatus?: string; catalog: ResearchConfig[]; completed: string[]; active?: { research_key: string } | null };
};

export const upgradeTarget = (id: string, level: number) => 'upgrade:' + id + ':' + level;

/** Only use current prices supplied by the session, including actual levels and unlocked buildings. */
export function supplyTargets(game: Snapshot | null, plannedKey: string | null): SupplyTarget[] {
  const targets: SupplyTarget[] = [];
  const catalog = game?.catalog ?? [];
  const buildings = game?.buildings ?? [];
  const research = game?.research;
  const active = research?.active?.research_key;
  const technologies = research?.catalog ?? [];
  const completed = research?.completed ?? [];
  const next = plannedKey ? buildResearchPlan(plannedKey, technologies, completed, active)?.next : null;
  const level = Number(game?.state?.hq_level);
  for (const building of buildings) {
    const item = catalog.find(cfg => cfg.type === building.type);
    const upgrade = building.nextUpgrade;
    if (building.status !== 'active' || !item || !upgrade?.cost || upgrade.level !== Number(building.level) + 1) continue;
    const multiple = buildings.some(other => other.type === building.type && other.id !== building.id);
    const position = multiple ? ' (' + (Number(building.x) + 1) + ', ' + (Number(building.y) + 1) + ')' : '';
    targets.push({ id: upgradeTarget(building.id, upgrade.level), kind: 'upgrade', key: building.id,
      name: (building.type === 'hq' ? 'База' : item.name) + position + ' · ур. ' + upgrade.level, cost: upgrade.cost });
  }
  const hqId = buildings.find(b => b.type === 'hq')?.id;
  targets.sort((a, b) => Number(b.key === hqId) - Number(a.key === hqId));
  for (const item of technologies) {
    if (item.key === active || completed.includes(item.key) || !item.prereqs.every(key => completed.includes(key))) continue;
    const requirement = level < item.unlockHq ? 'Для запуска нужна база ур. ' + item.unlockHq
      : Number(research?.labLevel) < item.labLevel ? 'Нужен исследовательский центр ур. ' + item.labLevel
      : active ? 'Дождись окончания текущего исследования'
      : research?.labStatus && research.labStatus !== 'active' ? 'Дождись готовности исследовательского центра' : undefined;
    const goal: SupplyTarget = { id: 'research:' + item.key, name: item.name, kind: 'research', key: item.key,
      cost: { ...item.cost, science: item.science }, requirement };
    if (item.key === next?.key) targets.unshift(goal);
    else targets.push(goal);
  }
  for (const item of catalog) {
    if (item.type === 'hq' || !(level >= item.unlockHq) || !item.baseBuildCost || item.unlockedByResearch === false
      || (item.unlockResearch && !item.unlockedByResearch && !completed.includes(item.unlockResearch))) continue;
    targets.push({ id: 'build:' + item.type, name: item.name, kind: 'build', key: item.type, cost: item.baseBuildCost });
  }
  return targets;
}
