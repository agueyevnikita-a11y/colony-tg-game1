'use client';

import { useMemo, useState } from 'react';
import { supplyTargets } from '@/lib/game/supply-targets';

/** Comparing costs must never change the pinned technology or select a construction site. */
export function useSupplyTarget(owner: string, game: Parameters<typeof supplyTargets>[0], plannedKey: string | null) {
  const targets = useMemo(() => supplyTargets(game, plannedKey), [game, plannedKey]);
  const [choice, setChoice] = useState<{ owner: string; plannedKey: string | null; id: string } | null>(null);
  const selected = choice?.owner === owner && choice.plannedKey === plannedKey
    ? targets.find(item => item.id === choice.id) : null;
  const target = selected ?? targets[0];
  function onSelectTarget(id: string) {
    if (targets.some(item => item.id === id)) setChoice({ owner, plannedKey, id });
  }
  return { targets, targetId: target?.id, onSelectTarget };
}
