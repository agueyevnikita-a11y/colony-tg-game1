import type { ExpeditionConfig } from './expeditions';

type Route = Pick<ExpeditionConfig, 'name' | 'cost' | 'durationSec'>;
type FlightOption = Partial<Route> & { key?: string; unlockHq?: number; unlocked?: boolean };
type Flight = { status?: string; completes_at?: string | null; reward_claimed?: boolean };

export type FlightSnapshot = {
  enabled?: boolean;
  slots?: number;
  activeCount?: number;
  runs?: readonly Flight[];
  recent?: readonly Flight[];
  catalog?: readonly FlightOption[];
};

export type FirstFlight =
  | { kind: 'done' | 'unavailable' | 'research' | 'build' | 'ready' | 'event' | 'refresh' }
  | { kind: 'active'; endsAt: string }
  | { kind: 'launch'; route: Route };

function positiveCount(value?: number | string) {
  return typeof value === 'string' ? /^\d+$/.test(value) && Number(value) > 0
    : typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

/** Guide the first round trip. Only settlement counts as completion, never a local timer. */
export function firstFlight(input: {
  expeditions?: FlightSnapshot;
  started?: number | string;
  completed?: number | string;
  launches: boolean;
  unlocked: boolean;
  hqLevel: number;
  centerStatus?: string;
  now: number;
}): FirstFlight {
  const data = input.expeditions;
  const settled = (run: Flight) => run?.status === 'claimed' || run?.reward_claimed === true;
  if (positiveCount(input.completed) || (Array.isArray(data?.recent) && data.recent.some(settled))) return { kind: 'done' };
  // A locked feature can still offer its prerequisite before the flight list loads.
  if (!data) return { kind: input.launches && !input.unlocked && !positiveCount(input.started) ? 'research' : 'unavailable' };
  const runs: readonly Flight[] = Array.isArray(data.runs) ? data.runs : [];
  if (runs.some(settled)) return { kind: 'done' };

  // A paused launch service or an upgrading center must not hide an existing flight.
  // Match the attention order in ExpeditionsPanel when several crews have returned.
  const returned = runs.find(run => run?.status === 'ready' || run?.status === 'event');
  if (returned) return { kind: returned.status === 'event' ? 'event' : 'ready' };
  if (runs.length) {
    let earliest = Infinity;
    let endsAt = '';
    for (const run of runs) {
      if (run?.status !== 'active' || typeof run.completes_at !== 'string') return { kind: 'refresh' };
      const end = Date.parse(run.completes_at);
      if (!Number.isFinite(end) || !Number.isFinite(input.now) || end <= input.now) return { kind: 'refresh' };
      if (end < earliest) { earliest = end; endsAt = run.completes_at; }
    }
    return { kind: 'active', endsAt };
  }
  if (!input.launches) return { kind: 'unavailable' };
  if (positiveCount(input.started) || (data.activeCount ?? 0) !== 0) return { kind: 'refresh' };

  const route: FlightOption | undefined = Array.isArray(data.catalog)
    ? data.catalog.find(item => item?.key === 'local_survey') : undefined;
  if (!input.unlocked || !Number.isFinite(input.hqLevel) || input.hqLevel < (route?.unlockHq ?? 3)) return { kind: 'research' };
  if (input.centerStatus !== 'active') return { kind: 'build' };
  if (data.enabled !== true || route?.unlocked !== true || !Array.isArray(data.runs)
    || !Number.isSafeInteger(data.slots) || (data.slots ?? 0) < 1) return { kind: 'refresh' };

  const { name, cost, durationSec } = route;
  if (typeof name !== 'string' || !name.trim() || typeof durationSec !== 'number' || !Number.isSafeInteger(durationSec) || durationSec <= 0
    || !cost || typeof cost !== 'object' || Array.isArray(cost) || !Object.keys(cost).length
    || Object.entries(cost).some(([key, amount]) => !['energy', 'parts', 'credits'].includes(key)
      || typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount < 0)) return { kind: 'refresh' };
  return { kind: 'launch', route: { name, cost: { ...cost }, durationSec } };
}
