'use client';

import { useEffect } from 'react';

type Timed = { completes_at?: string | null; status?: string };
type Snapshot = {
  limited?: boolean;
  state?: { last_tick_at?: string };
  buildings?: Timed[];
  activeJobs?: Timed[];
  research?: { active?: Timed | null };
  expeditions?: { runs?: Timed[] };
  contractsInfo?: { enabled?: boolean; nextAt?: string };
};

// Compare against the last server tick. A finished job can stay in the queue
// while the warehouse is full and must never start a refresh loop.
export function nextCompletionDelay(game: Snapshot, now: number): number | null {
  const tick = Date.parse(game.state?.last_tick_at ?? '');
  const from = Number.isFinite(tick) ? tick : now;
  let next = Infinity;
  function consider(value?: string | null) {
    const at = Date.parse(value ?? '');
    if (at > from && at < next) next = at;
  }
  for (const building of game.buildings ?? []) {
    if (building.status === 'building' || building.status === 'upgrading') consider(building.completes_at);
  }
  for (const job of game.activeJobs ?? []) consider(job.completes_at);
  consider(game.research?.active?.completes_at);
  for (const run of game.expeditions?.runs ?? []) {
    if (run.status === 'active') consider(run.completes_at);
  }
  if (game.contractsInfo?.enabled) consider(game.contractsInfo.nextAt);
  // Allow for normal network latency without trusting a badly skewed device clock.
  const current = Math.abs(now - from) < 5000 ? Math.max(now, from) : from;
  const delay = Math.max(0, next - current) + 350;
  return delay <= 2_147_483_647 ? delay : null;
}

function visible() {
  return navigator.onLine && document.visibilityState === 'visible' && window.Telegram?.WebApp?.isActive !== false;
}

export function useCompletionRefresh(game: Snapshot | null, busy: boolean, refresh: (background: boolean) => Promise<unknown>) {
  useEffect(() => {
    if (!game || game.limited || busy || !visible()) return;
    const delay = nextCompletionDelay(game, Date.now());
    if (delay === null) return;
    // One session check covers simultaneous completions. Reconnects and wake-ups
    // are handled by the regular session poll in useGameConnection.
    const timer = window.setTimeout(() => {
      if (visible()) void refresh(true);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [game, busy, refresh]);
}
