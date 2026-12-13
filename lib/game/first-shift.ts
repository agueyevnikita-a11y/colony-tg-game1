import { addressStory } from './address-story';
import type { MinuteGame } from './minute-story';
import type { ResourceCost } from './config';

type Site = {
  id: string; type: string; status: string; level: number | string;
  target_level?: number | string | null; completes_at?: string | null;
  nextUpgrade?: { level: number; timeSec: number; cost: ResourceCost } | null;
};
type City = MinuteGame & { buildings?: readonly Site[] };
type Phase = 'planning' | 'upgrading' | 'open';
export type ShiftRoute = {
  type: 'habitat' | 'mine'; status: 'missing' | 'building' | 'done'; site?: Site;
};

function route(sites: Site[], type: ShiftRoute['type']): ShiftRoute {
  // The original mine is part of the landing site. Improving or moving it cannot
  // stand in for opening a second shaft. A deep mine also supplies ore.
  const relevant = sites.filter(site => site.type === type || (type === 'mine' && site.type === 'deep_mine'));
  const existing = relevant.filter(site => ['active', 'upgrading'].includes(site.status)
    && Number.isSafeInteger(Number(site.level)) && Number(site.level) > 0);
  const required = type === 'mine' ? 2 : 1;
  if (existing.length >= required) return { type, status: 'done', site: existing[required - 1] };
  const pending = relevant.filter(site => site.status === 'building' && Number(site.target_level) === 1);
  const site = pending[required - existing.length - 1];
  return site ? { type, status: 'building', site } : { type, status: 'missing' };
}

/** Both notes are earned independently. Settled buildings and claimed letters
 * survive reconnection without recording a choice on a device or awarding loot. */
export function firstShift(game?: City | null) {
  if (!game?.tutorial?.completed || !Array.isArray(game.buildings)) return null;
  const sites: Site[] = game.buildings;
  if (sites.some(site => !site?.id) || new Set(sites.map(site => site.id)).size !== sites.length) return null;
  const bases = sites.filter(site => site.type === 'hq');
  const hq = bases[0];
  const level = Number(game.state?.hq_level);
  if (bases.length !== 1 || !Number.isSafeInteger(level) || level < 3 || Number(hq.level) !== level
    || !['active', 'upgrading'].includes(hq.status)) return null;
  const address = addressStory(game);
  const letters = address ? address.cargo + address.dawn : 0;
  let phase: Phase = 'open';
  if (level === 3) {
    if (hq.status === 'upgrading' && Number(hq.target_level) === 4) phase = 'upgrading';
    else if (hq.status === 'active' && letters && hq.nextUpgrade?.level === 4) phase = 'planning';
    else return null;
  }
  const routes = phase === 'open' ? [route(sites, 'habitat'), route(sites, 'mine')] : [];
  const count = routes.filter(item => item.status === 'done').length;
  return { phase, hq, routes, count, letters, hasAddress: !!address,
    finale: count === 2 && address?.complete === true };
}

export type FirstShiftStory = NonNullable<ReturnType<typeof firstShift>>;
