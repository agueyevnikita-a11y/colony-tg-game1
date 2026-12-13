import { BUILDINGS, type BuildingType } from './config';
import { calculatePassiveGain } from './economy';
import { offlineCapHours, productionMultipliers, sciencePerHour } from './research';

type Storage = Record<'ore' | 'energy' | 'parts', number>;
type Passive = Record<'ore' | 'energy' | 'credits' | 'science', number>;
export type SupplyIncome = { rates: Passive; carry: Passive; caps: Storage; offlineHours: number };
export type SupplyIncomeSnapshot = {
  state?: Record<string, unknown>;
  buildings?: readonly { type: string; level: number | string; status: string }[];
  research?: { completed?: readonly string[] };
  caps?: Partial<Record<keyof Storage, unknown>>;
  escrow?: Partial<Record<keyof Storage, unknown>>;
  offlineCapHours?: number;
};

function numeric(value: unknown) {
  return typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN;
}
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/** Use current production, including fractions omitted from each building's display rate. */
export function supplyIncome(game?: SupplyIncomeSnapshot | null): SupplyIncome | null {
  if (!record(game?.state) || !Array.isArray(game.buildings) || !record(game.caps)
    || (game.escrow !== undefined && !record(game.escrow))) return null;
  const { premium = false, passive_carry = {} } = game.state;
  const keys = game.research?.completed ?? [];
  if (typeof premium !== 'boolean' || !record(passive_carry)
    || !Array.isArray(keys) || keys.some(key => typeof key !== 'string')) return null;
  const completed = new Set<string>(keys);
  const offlineHours = game.offlineCapHours ?? offlineCapHours(premium, completed);
  if (!Number.isFinite(offlineHours) || offlineHours <= 0) return null;

  // Listed goods have already left the player's balance, but still occupy slots.
  const caps = { ore: 0, energy: 0, parts: 0 };
  for (const key of ['ore', 'energy', 'parts'] as const) {
    const limit = numeric(game.caps[key]);
    const held = numeric(game.escrow?.[key] ?? 0);
    if (!Number.isSafeInteger(limit) || limit < 0 || !Number.isSafeInteger(held) || held < 0) return null;
    caps[key] = Math.max(0, limit - held);
  }
  const carry = { ore: 0, energy: 0, credits: 0, science: 0 };
  for (const key of ['ore', 'energy', 'credits', 'science'] as const) {
    const fraction = numeric(passive_carry[key] ?? 0);
    if (!(fraction >= 0 && fraction < 1)) return null;
    carry[key] = fraction;
  }

  const buildings: { type: BuildingType; level: number; status: string }[] = [];
  const labs: number[] = [];
  for (const building of game.buildings) {
    if (!building || typeof building.status !== 'string') return null;
    if (building.status !== 'active') continue;
    const type = building.type as BuildingType;
    const level = numeric(building.level);
    if (typeof type !== 'string' || !Object.hasOwn(BUILDINGS, type)
      || !Number.isInteger(level) || level < 1 || level > BUILDINGS[type].maxLevel) return null;
    buildings.push({ type, level, status: 'active' });
    if (type === 'research_lab') labs.push(level);
  }
  const { ore, energy } = productionMultipliers(completed);
  const gain = calculatePassiveGain({ buildings, hoursElapsed: 1, premium, resourceMultipliers: { ore, energy } });
  return { rates: { ...gain, science: sciencePerHour(labs, completed) }, carry, caps, offlineHours };
}
