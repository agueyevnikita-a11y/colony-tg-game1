import { BUILDINGS, type ResourceCost } from './config';
import { buildTimeSec, upgradeCost, upgradeTimeSec } from './economy';
import { upgradeTarget, type SupplyTarget } from './supply-targets';
import { goalBudget, type GoalBudgetInput, type GoalCost } from './goal-budget';

type Site = {
  id: string; type: string; status: string; level: number | string;
  target_level?: number | string | null; completes_at?: string | null;
  nextUpgrade?: { level: number; timeSec: number; cost: ResourceCost } | null;
};
type Entry = {
  key: string; name: string; status?: string; unlockHq: number; labLevel: number;
  prereqs: readonly string[]; science: number; cost: ResourceCost; timeSec: number;
};
export type EchoSnapshot = {
  state: Record<string, unknown>;
  buildings: readonly Site[];
  activeJobs?: GoalBudgetInput['jobs'];
  caps?: GoalBudgetInput['caps'];
  escrow?: GoalBudgetInput['escrow'];
  catalog?: readonly { type: string; baseBuildCost: ResourceCost }[];
  research: {
    completed: readonly string[]; catalog?: readonly Entry[];
    active?: { research_key: string; completes_at: string } | null;
    enabled?: boolean; labLevel?: number; labStatus?: string;
  };
};
type Quote = {
  seconds: number; cost: GoalCost; missing: GoalCost; capacityMissing: GoalCost;
  queuedParts: number; partsToProduce: number;
};
type Lab = { labId: string; level: number };
type Timer = { endsAt: string; seconds: number };
export type EchoPlan =
  | { phase: 'complete' } | { phase: 'refresh' }
  | ({ phase: 'analyzing'; name: string } & Timer)
  | ({ phase: 'waiting'; name: string } & Timer)
  | ({ phase: 'upgrading'; targetLevel: number } & Lab & Timer)
  | ({ phase: 'build'; targetLevel: 1 } & Quote)
  | ({ phase: 'upgrade'; targetLevel: number } & Lab & Quote)
  | ({ phase: 'research' } & Lab & Quote);

const key = 'signal_analysis';

// A busy lab cannot accept another upgrade. Its foundry can still prepare
// the next batch, using the same price as the next settled city snapshot.
export function parallelEchoGoal(game: EchoSnapshot, plan: EchoPlan | null) {
  if (plan?.phase !== 'upgrading') return null;
  const target = game.research.catalog?.find(item => item?.key === key);
  if (!target || !Number.isSafeInteger(target.labLevel) || target.labLevel < 1) return null;
  const level = plan.targetLevel + 1;
  const goal: SupplyTarget = plan.targetLevel < target.labLevel
    ? { id: upgradeTarget(plan.labId, level), key: plan.labId, name: 'Исследовательский центр · ур. ' + level,
        kind: 'upgrade', cost: upgradeCost('research_lab', plan.targetLevel) }
    : { id: 'research:' + key, key, name: target.name, kind: 'research', cost: { ...target.cost, science: target.science } };
  const seconds = goal.kind === 'upgrade' ? upgradeTimeSec('research_lab', level, game.state.premium === true) : target.timeSec;
  const budget = seconds && quote(game, goal.cost, seconds);
  if (!budget || budget.capacityMissing.parts) return null;
  return { ...goal, partsToProduce: budget.partsToProduce, queuedParts: Math.min(budget.queuedParts, budget.missing.parts ?? 0) };
}
const positive = (n: unknown) => typeof n === 'number' && Number.isSafeInteger(n) && n > 0;
const amount = (n: unknown) => typeof n === 'string' && n.trim() ? Number(n) : typeof n === 'number' ? n : NaN;

function remaining(endsAt: string | null | undefined, now: number): Timer | null {
  if (typeof endsAt !== 'string') return null;
  const seconds = Math.ceil((Date.parse(endsAt) - now) / 1000);
  return positive(seconds) ? { endsAt, seconds } : null;
}

function quote(game: EchoSnapshot, cost: GoalCost, seconds: number): Quote | null {
  const { buildings, state: resources, activeJobs: jobs, caps, escrow } = game;
  if (!cost || !positive(seconds) || (jobs !== undefined && (!Array.isArray(jobs) || jobs.some(job => !job)))) return null;
  for (const [resource, value] of Object.entries(cost)) {
    if (value === undefined || value === 0) continue;
    const stock = amount(resources[resource]);
    if (!positive(value) || !Number.isSafeInteger(stock) || stock < 0) return null;
  }
  const budget = goalBudget({ cost, resources, buildings, jobs, caps, escrow });
  if (!budget.cost.credits || !budget.cost.parts) return null;
  const { missing, capacityMissing, queuedParts, partsToProduce } = budget;
  return { seconds, cost: budget.cost, missing, capacityMissing, queuedParts, partsToProduce };
}

/** A read-only next step. A timer expiring locally never completes a paid
 * order. Use the same settled research and active labs as the research panel. */
export function echoPlan(game: EchoSnapshot | null | undefined, now = Date.now()): EchoPlan {
  const refresh = { phase: 'refresh' } as const;
  if (!game || !Array.isArray(game.research?.completed)) return refresh;
  const { completed, active, catalog } = game.research;
  if (completed.includes(key)) return { phase: 'complete' };
  if (!Array.isArray(catalog)) return refresh;
  if (active) {
    const item = catalog.find(entry => entry?.key === active.research_key);
    const timer = remaining(active.completes_at, now);
    if (!timer || !item?.name || completed.includes(active.research_key)) return refresh;
    return { phase: active.research_key === key ? 'analyzing' : 'waiting', name: item.name, ...timer };
  }
  const target: Entry | undefined = catalog.find(entry => entry?.key === key);
  const hq = amount(game.state?.hq_level);
  if (!target || target.status === 'completed' || target.status === 'researching'
    || !positive(target.labLevel) || !positive(target.unlockHq) || !positive(hq) || hq < target.unlockHq
    || !Array.isArray(target.prereqs) || !target.prereqs.every(k => completed.includes(k))
    || !Array.isArray(game.buildings) || game.buildings.some(b => !b?.id)
    || new Set(game.buildings.map(b => b.id)).size !== game.buildings.length) return refresh;

  const labs: Site[] = game.buildings.filter(b => b.type === 'research_lab');
  labs.sort((a, b) => Number(b.level) - Number(a.level));
  const best = labs.find(b => b.status === 'active');
  const level = best ? amount(best.level) : 0;
  const representative = best ?? labs[0];
  if (labs.some(b => b.status === 'active' ? !positive(amount(b.level)) || amount(b.level) > BUILDINGS.research_lab.maxLevel
      : b.status !== 'building' && b.status !== 'upgrading')
    || (game.research.enabled !== undefined && game.research.enabled !== !!best)
    || (game.research.labStatus !== undefined && game.research.labStatus !== (representative?.status ?? 'missing'))
    || (game.research.labLevel !== undefined && Number(game.research.labLevel) !== Number(representative?.level ?? 0))) return refresh;

  if (best && level >= target.labLevel) {
    if (!positive(target.science)) return refresh;
    const budget = quote(game, { ...target.cost, science: target.science }, target.timeSec);
    return budget ? { phase: 'research', labId: best.id, level, ...budget } : refresh;
  }
  // An upgrade already paid for can make another purchase unnecessary.
  let pending: Extract<EchoPlan, { phase: 'upgrading' }> | undefined;
  for (const lab of labs) {
    if (lab.status === 'active') continue;
    const current = amount(lab.level), targetLevel = amount(lab.target_level);
    const timer = remaining(lab.completes_at, now);
    if (!timer || !positive(targetLevel) || targetLevel > BUILDINGS.research_lab.maxLevel || targetLevel !== current + 1
      || (current === 0) !== (lab.status === 'building')) return refresh;
    if (targetLevel <= level) continue;
    const rank = Math.min(targetLevel, target.labLevel);
    if (pending) {
      const currentRank = Math.min(pending.targetLevel, target.labLevel);
      if (currentRank > rank || (currentRank === rank && pending.seconds <= timer.seconds)) continue;
    }
    pending = { phase: 'upgrading', labId: lab.id, level: current, targetLevel, ...timer };
  }
  if (pending) return pending;
  if (!best) {
    if (game.catalog !== undefined && !Array.isArray(game.catalog)) return refresh;
    const lab = game.catalog ? game.catalog.find(item => item?.type === 'research_lab') : BUILDINGS.research_lab;
    if (!lab) return refresh;
    const budget = quote(game, lab.baseBuildCost, buildTimeSec('research_lab', 1, game.state.premium === true));
    return budget?.cost.ore ? { phase: 'build', targetLevel: 1, ...budget } : refresh;
  }
  const next = best.nextUpgrade;
  if (!next || next.level !== level + 1) return refresh;
  const budget = quote(game, next.cost, next.timeSec);
  return budget?.cost.ore ? { phase: 'upgrade', labId: best.id, level, targetLevel: next.level, ...budget } : refresh;
}
