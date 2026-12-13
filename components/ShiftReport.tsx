'use client';

import { useEffect, useState } from 'react';
import { GameAmount, GameIcon } from '@/components/GameIcon';
import { BUILDINGS, type BuildingType } from '@/lib/game/config';
import { durationText } from '@/lib/game/format';
import { researchByKey } from '@/lib/game/research';
import type { ReturnReport } from '@/lib/game/return-report';
import '@/app/shift-report.css';

type Receipt = { owner: string; report: ReturnReport; closed: boolean };

/** A session poll has no new receipt. Keep the last one until dismissal or an account change. */
export function useShiftReport(owner: string, incoming?: ReturnReport | null) {
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  useEffect(() => {
    setReceipt(previous => {
      const current = owner && previous?.owner === owner ? previous : null;
      if (!owner || !incoming?.id || (current && current.report.id >= incoming.id)) return current;
      return { owner, report: incoming, closed: false };
    });
  }, [owner, incoming]);
  const report = receipt?.owner === owner && !receipt.closed ? receipt.report : null;
  const dismiss = () => setReceipt(current => current && current === receipt ? { ...current, closed: true } : current);
  return { report, dismiss };
}

function buildingNames(items: string[]) {
  const names = new Map<string, number>();
  for (const key of items) {
    const name = BUILDINGS[key as BuildingType]?.name ?? 'Здание';
    names.set(name, (names.get(name) ?? 0) + 1);
  }
  return [...names].map(([name, count]) => count > 1 ? name + ' × ' + count : name).join(', ');
}

function elapsed(seconds: number) {
  return durationText(seconds >= 60 ? Math.floor(seconds / 60) * 60 : seconds);
}

type Props = {
  report: ReturnReport;
  onDismiss: () => void;
  onShift?: () => void;
  onEcho?: () => void;
  onView?: () => void;
  onProduction?: () => void;
};

export function ShiftReport({ report, onDismiss, onView, onProduction, onShift, onEcho }: Props) {
  const gains = Object.entries(report.gains).filter(([, value]) => value > 0);
  const title = 'Отчёт смены за ' + elapsed(report.seconds);
  const close = <button type="button" className="shiftDismiss" aria-label="Закрыть отчёт смены" onClick={onDismiss}><GameIcon name="close" size={18} /></button>;
  if (onView) return <div className="shiftRibbon">
    <button type="button" onClick={onView}><GameIcon name="city" />{title}<GameIcon name="arrow" size={16} /></button>{close}
  </div>;
  return <section className="shiftReport" aria-label="Отчёт смены">
    <div className="shiftHeading">
      <svg width="48" height="32" viewBox="0 0 48 32" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
        <path d="M12 22a12 12 0 0 1 24 0" fill="#edb765" fillOpacity=".16" />
        <path d="M24 3v3M5 22h3m32 0h3M10 9l2 2m26-2-2 2M4 23h40" />
        <path d="M11 27h26m-19 4h12" stroke="#80dac0" />
      </svg>
      <div><h2>{title}</h2><span>{gains.length ? 'Ресурсы уже зачислены' : 'За смену ресурсы не поступали'}</span></div>
      {close}
    </div>
    {!!gains.length && <div className="shiftGains">{gains.map(([resource, value]) =>
      <GameAmount key={resource} resource={resource} showLabel size={17}>+{value.toLocaleString('ru-RU')}</GameAmount>)}</div>}
    {report.completedBuildings.length > 0 && <p><GameIcon name="building" size={16} />Завершены работы · {buildingNames(report.completedBuildings)}</p>}
    {onShift && <button className="miniButton" type="button" data-report-shift onClick={onShift}>
      К первой смене<GameIcon name="arrow" size={15} />
    </button>}
    {report.completedResearch.map(key => <p key={key}><GameIcon name="research" size={16} />Изучено · {researchByKey(key)?.name ?? 'Новая технология'}</p>)}
    {onEcho && <button className="miniButton" type="button" data-report-echo onClick={onEcho}>
      К записи Лиды<GameIcon name="arrow" size={15} />
    </button>}
    {report.incomeSeconds < report.seconds && <p className="shiftLimit">За этот перерыв учтено {elapsed(report.incomeSeconds)} Достигнут лимит добычи.</p>}
    {report.blockedParts > 0 && <div className="shiftBlocked">
      <p>На складе не хватило места. В цехах ждут выдачи ещё {report.blockedParts.toLocaleString('ru-RU')} ед. деталей.</p>
      {onProduction && <button className="miniButton" type="button" onClick={onProduction}>Проверить выдачу</button>}
    </div>}
  </section>;
}
