import { availableFoundryLinks, foundryQueueCapacity, quoteFoundry } from './foundry';
import type { GoalCost, GoalResource } from './goal-budget';
import type { LabOrder } from './lab-budget';
import { projectForecast } from './project-forecast';
import type { ShipmentSnapshot } from './shipment-plan';
import { supplyIncome, type SupplyIncomeSnapshot } from './supply-income';
import type { SupplyProjectState } from './supply-projects';

export type TimingSnapshot = ShipmentSnapshot & SupplyIncomeSnapshot & { offlineDemo?: boolean };
type Stock = Record<GoalResource, number>;
type Phase = 'stage' | 'trade' | 'goal';
export type SupplySale = { resource: 'ore' | 'parts'; amount: number; credits: number };
type Job = { id: string; workshop: string; at: number; parts: number };
type Issue = {
  phase: Phase; kind: 'capacity' | 'income' | 'foundry' | 'space' | 'limit';
  resource: GoalResource; amount: number;
};
export type SupplyStep = {
  seconds: number; stock: Stock; cycles: number; batches: number;
  oreSpent: number; energySpent: number; partial: boolean;
};
export type SupplyTiming = {
  stage: SupplyStep | null; trade?: SupplyStep | null; goal: SupplyStep | null; issue: Issue | null;
  firstOrder: LabOrder | null; nextOrder: { seconds: number; order: LabOrder } | null;
  queuedParts: number; demo: boolean; offlineHours: number;
};
const passive = ['ore', 'energy', 'credits', 'science'] as const;
const materials = ['ore', 'energy', 'parts'] as const;
const valid = (n: number) => Number.isSafeInteger(n) && n >= 0;
function amount(raw: unknown) {
  const n = typeof raw === 'string' && raw.trim() ? Number(raw) : raw;
  return typeof n === 'number' && valid(n) ? n : NaN;
}

/** Project one standard-alloy route at current rates. The player confirms each batch,
 * shipment and reward. A null project plans only the goal, e.g. just after a claim.
 * Time is measured from the stock snapshot, never from the viewer's wall clock. */
export function supplyTiming(game: TimingSnapshot | undefined, project: SupplyProjectState | null,
  cost: GoalCost, sale?: SupplySale): SupplyTiming | null {
  if (sale && (project || !['ore', 'parts'].includes(sale.resource)
    || !valid(sale.amount) || !sale.amount || !valid(sale.credits) || !sale.credits)) return null;
  const income = supplyIncome(game);
  if (!game || !income || !Array.isArray(game.activeJobs) || !cost || typeof cost !== 'object') return null;
  const { carry, caps, rates, offlineHours } = income;
  const { state, buildings } = game;
  const stock: Stock = { ore: 0, energy: 0, parts: 0, credits: 0, science: 0 };
  for (const key of [...passive, 'parts'] as const) {
    stock[key] = amount(state[key]);
    if (!valid(stock[key]) || (cost[key] !== undefined && !valid(cost[key]!))) return null;
  }
  const quote = project && projectForecast(project, state, cost);
  if (project && (!quote || !game.supplyProjects?.available || (!project.ready && !game.supplyProjects.unlocked))) return null;

  const mult = game.production?.partsMultiplier ?? 1;
  if (!Number.isFinite(mult) || mult <= 0) return null;
  const foundries = buildings.filter(b => b.type === 'foundry');
  const ids = new Set(foundries.map(f => f.id));
  if (ids.size !== foundries.length || foundries.some(f => !f.id)) return null;
  const active = foundries.filter(f => f.status === 'active');
  const recipes = active.flatMap(f => availableFoundryLinks(f, buildings).map(link => {
    const unit = quoteFoundry({ level: Number(f.level), mode: 'standard', link, cycles: 1, partsMultiplier: mult });
    return { workshop: f.id, slots: foundryQueueCapacity(Number(f.level)), link, unit };
  }));
  if (recipes.some(({ unit }) => !valid(unit.parts * 12) || !unit.parts)) return null;

  const snapshot = Date.parse(String(state.last_tick_at ?? ''));
  const demo = !!game.offlineDemo;
  const tick = demo ? 300 : 1;
  const round = (seconds: number) => Math.ceil(seconds / tick) * tick;
  const jobs: Job[] = [];
  for (const job of game.activeJobs) {
    if (!job || !ids.has(job.building_id)) return null;
    // Preserve the order of older, blocked cycles when a partial delivery frees storage.
    const at = (Date.parse(job.completes_at) - snapshot) / 1000;
    const parts = amount(job.parts_reward);
    if (!valid(round(Math.max(0, at))) || !parts) return null;
    jobs.push({ workshop: job.building_id, id: String(job.id ?? jobs.length), at, parts });
  }
  const queuedParts = jobs.reduce((total, job) => total + job.parts, 0);
  if (!valid(queuedParts)) return null;
  const plan: SupplyTiming = { stage: null, goal: null, issue: null, firstOrder: null,
    nextOrder: null, queuedParts, offlineHours, demo };
  let elapsed = 0;
  let serial = 0;

  function collect() {
    // A blocked cycle keeps its slot. A smaller one can fit later, even in a different workshop.
    jobs.sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    for (let i = 0; i < jobs.length && jobs[i].at <= elapsed;) {
      const job = jobs[i];
      if (job.parts + stock.parts > caps.parts) { i++; continue; }
      stock.parts += job.parts;
      jobs.splice(i, 1);
    }
  }

  function advance(seconds: number) {
    const duration = round(seconds);
    if (!valid(elapsed + duration) || duration <= 0) return false;
    elapsed += duration;
    // Active play with a return at least once per offline limit, not one long offline shift.
    for (const key of passive) {
      const limit = key === 'ore' || key === 'energy' ? Math.max(stock[key], caps[key]) : Infinity;
      const gain = carry[key] + rates[key] * duration / 3600;
      const whole = Math.floor(gain + 1e-9);
      stock[key] = Math.min(limit, stock[key] + whole);
      carry[key] = stock[key] >= limit ? 0 : Math.max(0, gain - whole);
      if (!valid(stock[key])) return false;
    }
    collect();
    return true;
  }

  function waitFor(key: typeof passive[number], wanted: number) {
    if (wanted <= stock[key]) return 0;
    if (!rates[key]) return Infinity;
    return round(Math.max(1, (wanted - stock[key] - carry[key] - 1e-9) * 3600 / rates[key]));
  }

  function run(phase: Phase, target: GoalCost): SupplyStep | null {
    const shipment = phase === 'stage';
    const step = { seconds: 0, stock, cycles: 0, oreSpent: 0, energySpent: 0, batches: 0, partial: false };
    function stop(kind: Issue['kind'], resource: GoalResource, amount: number) {
      plan.issue = { phase, kind, resource, amount };
      return null;
    }

    if (!shipment) {
      for (const key of materials) {
        const lack = (target[key] ?? 0) - Math.max(caps[key], stock[key]);
        if (lack > 0) return stop('capacity', key, lack);
      }
      for (const key of ['credits', 'science'] as const) {
        const lack = (target[key] ?? 0) - stock[key];
        if (lack > 0 && !rates[key]) return stop('income', key, lack);
      }
    }

    // Work in events (batch starts, completions and deliveries), never in per-second iterations.
    let left = target.parts ?? 0;
    let events = 0;
    while (stock.parts < left) {
      if (++events > 256) return stop('limit', 'parts', left - stock.parts);
      const needed = left - stock.parts;
      const pending = jobs.reduce((n, j) => n + (j.parts <= caps.parts ? j.parts : 0), 0);
      const next = jobs.find(j => j.at > elapsed);
      const held = jobs.some(j => j.at <= elapsed && j.parts <= caps.parts);
      if (shipment && stock.parts > 0 && (held || stock.parts + pending > caps.parts)) {
        left -= stock.parts;
        stock.parts = 0;
        step.partial = true;
        collect();
        continue;
      }
      if (pending >= needed && next && advance(next.at - elapsed)) continue;
      if (pending >= needed) {
        const extra = Math.min(...jobs.map(j => j.parts)) + stock.parts - caps.parts;
        return stop('space', 'parts', extra);
      }
      if (!recipes.length) return stop('foundry', 'parts', needed - pending);

      const choices: { order: LabOrder; wait: number; start: number }[] = [];
      let roomNeeded = Infinity;
      let blocked: Issue | undefined;
      for (const { workshop, slots, link, unit } of recipes) {
        const queue = jobs.filter(j => j.workshop === workshop);
        if (queue.length >= slots) continue;
        const room = Math.max(0, caps.parts - stock.parts - pending);
        if (unit.parts > room) {
          roomNeeded = Math.min(roomNeeded, unit.parts - room);
          continue;
        }
        const cycles = Math.min(slots - queue.length, Math.ceil((needed - pending) / unit.parts),
          Math.floor(room / unit.parts), Math.floor(Math.max(stock.ore, caps.ore) / unit.ore),
          Math.floor(Math.max(stock.energy, caps.energy) / unit.energy),
          rates.ore ? Infinity : Math.floor(stock.ore / unit.ore),
          rates.energy ? Infinity : Math.floor(stock.energy / unit.energy));
        if (!cycles) {
          for (const key of ['ore', 'energy'] as const) {
            const lack = unit[key] - (rates[key] ? Math.max(stock[key], caps[key]) : stock[key]);
            if (lack > 0 && (!blocked || lack < blocked.amount))
              blocked = { phase, kind: rates[key] ? 'capacity' : 'income', resource: key, amount: lack };
          }
          continue;
        }
        const order: LabOrder = { buildingId: workshop, link, cycles, parts: unit.parts * cycles,
          seconds: unit.seconds * cycles, ore: unit.ore * cycles, energy: unit.energy * cycles };
        const wait = Math.max(waitFor('ore', order.ore), waitFor('energy', order.energy));
        const start = Math.max(elapsed + wait, ...queue.map(j => j.at));
        choices.push({ order, wait, start });
      }
      // Prefer an affordable batch, then one that covers more of the shortfall with less ore.
      const choice = choices.sort((a, b) => a.wait - b.wait
        || Math.min(needed - pending, b.order.parts) - Math.min(needed - pending, a.order.parts)
        || a.order.ore - b.order.ore || a.order.energy - b.order.energy
        || a.start + a.order.seconds - b.start - b.order.seconds)[0];

      if (!choice) {
        if (shipment && stock.parts && roomNeeded <= stock.parts) {
          left -= stock.parts;
          stock.parts = 0;
          step.partial = true;
          collect();
          continue;
        }
        if (next && advance(next.at - elapsed)) continue;
        if (blocked) return stop(blocked.kind, blocked.resource, blocked.amount);
        if (roomNeeded < Infinity) return stop('space', 'parts', roomNeeded);
        const gap = Math.min(...jobs.map(j => j.parts + stock.parts - caps.parts));
        return gap > 0 && gap < Infinity ? stop('space', 'parts', gap) : stop('limit', 'parts', needed);
      }
      const { order, wait, start } = choice;
      if (wait > 0) {
        if (!advance(Math.min(wait, next ? next.at - elapsed : Infinity))) return stop('limit', 'parts', needed);
        continue;
      }
      if (!plan.firstOrder && !plan.nextOrder && (!sale || phase === 'trade')) {
        if (elapsed === 0 && !step.partial && (shipment || !project)) plan.firstOrder = order;
        else plan.nextOrder = { seconds: elapsed, order };
      }
      stock.ore -= order.ore;
      stock.energy -= order.energy;
      step.oreSpent += order.ore;
      step.energySpent += order.energy;
      step.batches++;
      step.cycles += order.cycles;
      for (let n = 1; n <= order.cycles; n++) {
        jobs.push({ workshop: order.buildingId, id: 'planned-' + ++serial,
          at: start + order.seconds * n / order.cycles, parts: order.parts / order.cycles });
      }
      collect();
    }

    if (shipment) {
      stock.parts -= left;
      collect();
    }
    // Only supplies can be paid in instalments. A city goal must fit in the spendable warehouse.
    const due = { ore: target.ore ?? 0, energy: target.energy ?? 0, credits: target.credits ?? 0, science: target.science ?? 0 };
    for (;;) {
      if (++events > 256) return stop('limit', 'ore', due.ore);
      let wait = 0;
      for (const key of passive) {
        if (due[key] <= stock[key]) continue;
        const cap = key === 'ore' || key === 'energy' ? caps[key] : Infinity;
        if (due[key] > cap && (!shipment || !cap)) return stop('capacity', key, due[key] - cap);
        if (!rates[key]) return stop('income', key, due[key] - stock[key]);
        if (shipment && due[key] > cap) {
          step.partial = true;
          due[key] -= stock[key];
          stock[key] = 0;
        }
        wait = Math.max(wait, waitFor(key, Math.min(due[key], cap)));
      }
      if (!wait) break;
      if (!advance(wait)) return stop('limit', 'ore', due.ore);
    }
    if (shipment && quote) {
      stock.ore -= due.ore;
      stock.energy -= due.energy;
      stock.credits += quote.reward.credits;
      stock.science += quote.reward.science;
    }
    return { ...step, seconds: elapsed, stock: { ...stock } };
  }

  collect();
  if (project) {
    plan.stage = run('stage', project.remaining);
    if (!plan.stage) return plan;
  }
  if (sale) {
    // A contract must fit in one delivery. Continue on the same clock so a paid
    // cycle or a fraction of passive income cannot be counted a second time.
    const ready = run('trade', { [sale.resource]: sale.amount });
    if (!ready) return plan;
    stock[sale.resource] -= sale.amount;
    stock.credits += sale.credits;
    if (!valid(stock.credits)) return null;
    collect();
    plan.trade = { ...ready, stock: { ...stock } };
  }
  plan.goal = run('goal', cost);
  return plan;
}
