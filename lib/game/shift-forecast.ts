import { BUILDINGS, cityGridSize, type BuildingType } from './config';
import { constructionQueue } from './construction';
import { buildTimeSec, storageCaps } from './economy';
import { calculateResearchIncomeSegments, type IncomeBuilding, type IncomeResearch } from './research-income';
import { productionMultipliers } from './research';
import { buildingHourlyProduction } from './upgrade-preview';

type Stock = { ore: number; credits: number };
type Site = {
  type: string; status: string; level: string | number; target_level?: number | string | null;
  completes_at?: string | null; created_at?: string | null;
};
export type ShiftSnapshot = {
  state: Record<string, unknown>;
  buildings: readonly Site[];
  decor?: readonly unknown[];
  gridSize?: number;
  caps: { ore?: unknown };
  escrow?: { ore?: unknown };
  market?: { ownOrders?: readonly { resource: string; amount_remaining: unknown; expires_at: string; status: string }[] };
  research: { completed: readonly string[]; active?: { research_key: string; completes_at: string } | null };
};
export type ShiftOption = {
  type: 'habitat' | 'mine'; cost: Stock; missing: Stock; seconds: number; rate: number;
  after: Stock | null; delta: Stock | null; storageLimited: boolean;
};

const valid = (n: number) => Number.isSafeInteger(n) && n >= 0;
function amount(raw: unknown) {
  return typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() ? Number(raw) : NaN;
}
function timestamp(raw: unknown) {
  return typeof raw === 'string' ? Date.parse(raw) : NaN;
}

function incomeBuildings(sites: readonly Site[]) {
  const buildings: IncomeBuilding[] = [];
  for (const site of sites) {
    if (!site || !Object.hasOwn(BUILDINGS, site.type)) return null;
    const type = site.type as BuildingType;
    const level = amount(site.level);
    if (!valid(level) || level > BUILDINGS[type].maxLevel
      || (site.created_at != null && !Number.isFinite(timestamp(site.created_at)))) return null;
    if (site.status === 'active' && level > 0) {
      buildings.push({ type, level, status: site.status, created_at: site.created_at });
      continue;
    }
    const target = amount(site.target_level);
    if (!Number.isFinite(timestamp(site.completes_at)) || target !== level + 1 || target > BUILDINGS[type].maxLevel
      || site.status !== (level === 0 ? 'building' : 'upgrading')) return null;
    buildings.push({ type, level, status: site.status, target_level: target, completes_at: site.completes_at });
  }
  return buildings;
}

/** One uninterrupted absence from this settlement. No purchases, claims or further spending.
 * The player must already be able to pay at placement. Every alternative starts from the
 * same inventory, fractional income and list of unfinished buildings and research. */
export function shiftForecast(game: ShiftSnapshot | null | undefined, hours = 8) {
  if (!game?.state || !Array.isArray(game.buildings) || !Array.isArray(game.research?.completed)
    || game.research.completed.some(key => typeof key !== 'string')
    || (game.decor !== undefined && !Array.isArray(game.decor)) || !(hours > 0) || !Number.isFinite(hours)) return null;
  const { state, research: { completed, active } } = game;
  const from = timestamp(state.last_tick_at);
  const to = from + hours * 3_600_000;
  const starting = { ore: amount(state.ore), credits: amount(state.credits) };
  const { premium = false } = state;
  const premiumUntil = state.premium_until == null ? Infinity : timestamp(state.premium_until);
  const reservedOre = amount(game.escrow?.ore ?? 0);
  const initialCap = amount(game.caps?.ore);
  const hqLevel = amount(state.hq_level);
  const grid = game.gridSize ?? (valid(hqLevel) && hqLevel > 0 ? cityGridSize(hqLevel) : 0);
  const carry = state.passive_carry === undefined ? {} : state.passive_carry;
  if (!Number.isFinite(new Date(to).getTime()) || to <= from || typeof premium !== 'boolean'
    || (premium && !(premiumUntil > from)) || !valid(grid * grid) || !Number.isInteger(grid) || grid < 1
    || ![starting.ore, starting.credits, initialCap, reservedOre].every(valid)
    || !carry || typeof carry !== 'object' || Array.isArray(carry)) return null;
  const oreFraction = 'ore' in carry ? amount(carry.ore) : 0;
  const creditFraction = 'credits' in carry ? amount(carry.credits) : 0;
  if (![oreFraction, creditFraction].every(n => n >= 0 && n < 1)) return null;

  const buildings = incomeBuildings(game.buildings);
  if (!buildings) return null;
  const freeCells = grid * grid - buildings.length - (game.decor?.length ?? 0);
  if (freeCells < 0) return null;
  const queueFull = constructionQueue(buildings, premium).full;
  const research: IncomeResearch[] = completed.map(key => ({ key, completedAt: null }));
  if (active != null) {
    if (typeof active.research_key !== 'string' || !active.research_key || !Number.isFinite(timestamp(active.completes_at))) return null;
    research.push({ key: active.research_key, completedAt: active.completes_at });
  }

  // On login the server returns expired listings before settling production. Unsold
  // goods are not available at placement, and open listings still take storage.
  const orders = game.market?.ownOrders ?? [];
  if (!Array.isArray(orders)) return null;
  let returnedOre = 0, listedOre = 0;
  for (const order of orders) {
    if (!order) return null;
    if (order.resource !== 'ore' || order.status !== 'open') continue;
    const units = amount(order.amount_remaining), expiry = timestamp(order.expires_at);
    if (!valid(units) || !Number.isFinite(expiry) || expiry <= from) return null;
    listedOre += units;
    if (expiry <= to) returnedOre += units;
  }
  if (listedOre > reservedOre) return null;
  const held = reservedOre - returnedOre;
  const currentMultiplier = productionMultipliers(new Set(completed)).storage;
  const currentCapacity = storageCaps(buildings.filter(b => b.status === 'active' && b.type === 'warehouse').map(b => b.level)).ore;
  // Reconciliation uses the Premium flag at return, while the building timer and
  // construction slots are fixed by the flag at placement.
  const premiumEnds = premium && premiumUntil <= to;
  const premiumAtReturn = premium && !premiumEnds;

  function project(sites: IncomeBuilding[], cost: Stock) {
    const segments = calculateResearchIncomeSegments({ from, to, buildings: sites, research, premium: premiumAtReturn });
    let ore = starting.ore - cost.ore + returnedOre, fraction = oreFraction, gains = 0;
    let storageLimited = false;
    for (const segment of segments) {
      const base = storageCaps(segment.warehouseLevels).ore;
      const capacity = base === currentCapacity && segment.storageMultiplier === currentMultiplier
        ? initialCap : Math.floor(base * segment.storageMultiplier);
      const limit = Math.max(ore, capacity - held);
      const total = fraction + segment.ore;
      const whole = Math.floor(total + 1e-9);
      if (total > limit - ore + 1e-9) storageLimited = true;
      ore = Math.min(limit, ore + whole);
      fraction = ore >= limit ? 0 : Math.max(0, total - whole);
      gains += segment.credits;
    }
    const credits = starting.credits - cost.credits + Math.floor(gains + creditFraction + 1e-9);
    return { stock: { ore, credits }, storageLimited };
  }

  const baseline = project(buildings, { ore: 0, credits: 0 }).stock;
  if (![baseline.ore, baseline.credits].every(valid)) return null;
  const options: ShiftOption[] = [];
  for (const type of ['habitat', 'mine'] as const) {
    const price = BUILDINGS[type].baseBuildCost;
    const cost = { ore: price.ore ?? 0, credits: price.credits ?? 0 };
    const missing = { ore: Math.max(0, cost.ore - starting.ore), credits: Math.max(0, cost.credits - starting.credits) };
    const seconds = buildTimeSec(type, 1, premium);
    const rate = buildingHourlyProduction({ id: type, type, status: 'active', level: 1 }, { completedResearch: completed, premium })!.perHour;
    const forecast = freeCells && !queueFull && !missing.ore && !missing.credits
      ? project([...buildings, { type, level: 0, target_level: 1, status: 'building', completes_at: from + seconds * 1000 }], cost)
      : null;
    const after = forecast?.stock ?? null;
    if (after && ![after.ore, after.credits].every(valid)) return null;
    const delta = after && { ore: after.ore - baseline.ore, credits: after.credits - baseline.credits };
    options.push({ type, cost, missing, seconds, rate, after, delta, storageLimited: forecast?.storageLimited ?? false });
  }
  return { hours, baseline, freeCells, queueFull, premiumEnds, reservedOre, returnedOre, options };
}
