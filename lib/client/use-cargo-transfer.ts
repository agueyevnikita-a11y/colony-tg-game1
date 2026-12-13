'use client';

import { useEffect, useRef, useState } from 'react';
import type { CargoSupplyPlan } from '@/lib/game/cargo-supply';

type Focus = { owner: string; runId: string; requestId: number };
type Run = { id: string; status: string };

/** A draft lives only during the trip from an unclaimed flight to the shipment form. */
export function useCargoTransfer(owner: string, runs: Run[] | undefined, inProjects: boolean, inFlights: boolean) {
  const sequence = useRef(0);
  const [draft, setDraft] = useState<(CargoSupplyPlan & Focus) | null>(null);
  const [returnRun, setReturnRun] = useState<Focus | null>(null);
  const active = draft?.owner === owner && runs?.some(run =>
    run.id === draft.runId && (run.status === 'ready' || run.status === 'event'));
  useEffect(() => {
    if (!inProjects || !active) setDraft(null);
    if (!inFlights || returnRun?.owner !== owner) setReturnRun(null);
  }, [owner, active, inProjects, inFlights, returnRun]);
  return {
    cargoDraft: inProjects && active ? draft : null,
    requestedRun: inFlights && returnRun?.owner === owner ? returnRun : null,
    cancel() { setDraft(null); },
    prepare(plan: CargoSupplyPlan) {
      setDraft({ ...plan, owner, requestId: ++sequence.current });
    },
    resume() {
      if (draft && active) setReturnRun({ owner, runId: draft.runId, requestId: ++sequence.current });
      setDraft(null);
    },
  };
}
