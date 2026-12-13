import type { ResearchIncomeSegment } from './research-income';

export const RETURN_REPORT_MIN_SECONDS = 30 * 60;

export type ReturnReport = {
  id: string;
  seconds: number;
  incomeSeconds: number;
  gains: { ore: number; energy: number; credits: number; parts: number; science: number };
  completedBuildings: string[];
  completedResearch: string[];
  blockedParts: number;
};

type Time = Date | string | number;
type Balances = Record<keyof ReturnReport['gains'], number | string>;
type Pending = { status: string; completes_at?: Time | null };
type ReportInput = {
  from: Time;
  to: Time;
  before: Balances;
  after: Balances;
  buildings: readonly (Pending & { type: string })[];
  research: readonly (Pending & { research_key: string })[];
  segments: readonly Pick<ResearchIncomeSegment, 'durationMs'>[];
  blockedParts: number;
};

/** Describe one settled tick. No claim or additional accrual is associated with the report. */
export function buildReturnReport(input: ReportInput): ReturnReport | null {
  const start = new Date(input.from).getTime();
  const end = new Date(input.to).getTime();
  const seconds = Math.floor((end - start) / 1000);
  if (!Number.isFinite(seconds) || seconds < RETURN_REPORT_MIN_SECONDS) return null;

  // Actual credited balances include carry and capacity limits. Only passive production
  // has an offline horizon. Jobs, buildings and research can still finish later.
  const gain = (key: keyof Balances) => Math.max(0, Number(input.after[key]) - Number(input.before[key]));
  const finished = (row: Pending) => {
    const at = row.completes_at == null ? NaN : new Date(row.completes_at).getTime();
    return at > start && at <= end;
  };
  const incomeMs = input.segments.reduce((sum, segment) => sum + segment.durationMs, 0);
  return {
    id: new Date(end).toISOString(),
    seconds,
    incomeSeconds: Math.min(seconds, Math.floor(incomeMs / 1000)),
    gains: { ore: gain('ore'), energy: gain('energy'), credits: gain('credits'), parts: gain('parts'), science: gain('science') },
    completedBuildings: input.buildings.filter(row => (row.status === 'building' || row.status === 'upgrading') && finished(row))
      .map(row => row.type),
    completedResearch: input.research.filter(row => row.status === 'researching' && finished(row)).map(row => row.research_key),
    blockedParts: input.blockedParts,
  };
}
