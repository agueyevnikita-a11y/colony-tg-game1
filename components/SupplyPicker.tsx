'use client';

import { useRef, type ReactNode } from 'react';
import { timingLabel } from '@/components/SupplySchedule';
import type { SupplyTiming } from '@/lib/game/supply-timing';
import { goalBudget } from '@/lib/game/goal-budget';
import { GameAmount, GameIcon } from '@/components/GameIcon';
import type { SupplyProjectState } from '@/lib/game/supply-projects';
import type { SupplyTarget } from '@/lib/game/supply-targets';
import { projectForecast, type ProjectForecast } from '@/lib/game/project-forecast';
import '@/app/supply-picker.css';

export type SupplyComparison = {
  targets?: SupplyTarget[];
  targetId?: string;
  onSelectTarget?: (id: string) => void;
  onOpenTarget?: (item: SupplyTarget) => void;
};

type Props = SupplyComparison & {
  projects: SupplyProjectState[];
  timings?: ReadonlyMap<string, SupplyTiming | null>;
  direct?: ReactNode;
  selected?: string;
  resources: Record<string, unknown>;
  queuedParts: number;
  onSelect: (id: string) => void;
  busy: boolean;
};

const keys = ['credits', 'science', 'crystals', 'ore', 'parts', 'energy'] as const;
const groups = { research: 'Исследования', upgrade: 'Улучшения', build: 'Новые здания' };
const value = (amount: number) => amount.toLocaleString('ru-RU');
const any = (amounts: Record<string, number>) => Object.values(amounts).some(n => n > 0);

export function GoalSelect({ target, targets, busy, onSelectTarget, contracts = false }: {
  target: SupplyTarget; targets: SupplyTarget[]; busy: boolean; onSelectTarget?: (id: string) => void; contracts?: boolean;
}) {
  return <label>На что копим
    <select data-goal-select={contracts ? undefined : true} data-contract-target={contracts ? true : undefined}
      value={target.id} disabled={busy || !onSelectTarget} onChange={event => onSelectTarget?.(event.target.value)}>
      {(['upgrade', 'research', 'build'] as const).map(kind => {
        const options = targets.filter(item => item.kind === kind);
        return options.length > 0 && <optgroup key={kind} label={groups[kind]}>
          {options.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </optgroup>;
      })}
    </select>
  </label>;
}

function Ledger({ amounts }: { amounts: Partial<Record<typeof keys[number], number>> }) {
  return <span className="projectLedger">{keys.map(key => {
    const n = amounts[key];
    return n && n > 0 ? <GameAmount resource={key} size={15} key={key}>{value(n)}</GameAmount> : null;
  })}</span>;
}

function StageQuote({ project, quote, timing, target }: {
  project: SupplyProjectState; quote: ProjectForecast; timing?: SupplyTiming | null; target: SupplyTarget;
}) {
  const after = timing?.stage
    ? goalBudget({ cost: target.cost, resources: timing.stage.stock }).missing : quote.after;
  return <span className="projectQuote" data-project-quote={project.id}>
    <span data-stage-left>{project.ready ? 'Можно забрать награду' : <>Доставить<Ledger amounts={project.remaining} /></>}</span>
    {any(quote.missingForStage) && <span className="projectShort">
      Не хватает на поставку<Ledger amounts={quote.missingForStage} />
      {quote.incomingParts > 0 && <small>Из них в очереди <GameAmount resource="parts">{value(quote.incomingParts)}</GameAmount></small>}
    </span>}
    <span className="projectPayout" data-stage-reward>Награда<Ledger amounts={quote.reward} /></span>
    {(!timing || timing.stage) && <span className="projectGap" data-goal-gap>{any(after)
      ? <>После награды не хватит<Ledger amounts={after} /></> : 'Ресурсов хватит на цель'}</span>}
    {timing && <span className={timing.issue ? 'projectShort' : 'projectETA'} data-goal-time>
      <GameIcon name="clock" size={14} />{timingLabel(timing)}
    </span>}
  </span>;
}

export function SupplyPicker({ projects, selected, resources, queuedParts, targets = [], targetId,
  onSelectTarget, onOpenTarget, onSelect, busy, timings, direct }: Props) {
  const picker = useRef<HTMLDetailsElement>(null);
  const target = targets.find(item => item.id === targetId);
  const complete = projects.filter(item => item.completed).length;
  const rows = projects.map(item => ({ item, quote: target ? projectForecast(item, resources, target.cost, queuedParts) : null }))
    .sort((a, b) => Number(a.item.completed) - Number(b.item.completed));
  const currentGap = target && goalBudget({ cost: target.cost, resources }).missing;
  return <details className="supplyPicker" ref={picker}>
    <summary><GameIcon name="target" size={18} /><span>Выбрать цель<span>{complete}/{projects.length} проектов завершено</span></span></summary>
    {target && currentGap && <div className="projectTarget">
      <GoalSelect target={target} targets={targets} busy={busy} onSelectTarget={onSelectTarget} />
      <div className="projectCurrent">{any(currentGap)
        ? <>Сейчас не хватает<Ledger amounts={currentGap} /></> : 'Сейчас ресурсов на цель хватает'}</div>
      {target.requirement && <small className="projectRequirement">{target.requirement}.</small>}
      {complete !== projects.length && <small>{direct
        ? 'Сравни сроки до оплаты. В каждом проекте учтены добыча, очередь, обычная плавка и награда за один этап.'
        : 'Учтены оставшиеся поставки и награда текущего этапа. Без добычи и затрат на новую плавку.'}</small>}
      {onOpenTarget && <button type="button" className="miniButton" disabled={busy} onClick={() => onOpenTarget(target)}>
        {target.kind === 'research' ? 'К технологии' : target.kind === 'upgrade' ? 'К улучшению' : 'К выбору места'}
        <GameIcon name="arrow" size={14} />
      </button>}
      {direct}
    </div>}
    <div className="supplyProjectChoices">{rows.map(({ item, quote }) => {
      const chosen = item.id === selected;
      return <button type="button" className={`supplyProjectChoice${chosen ? ' isSelected' : ''}`}
        aria-pressed={chosen} disabled={busy} key={item.id} onClick={() => {
          onSelect(item.id);
          if (picker.current) {
            picker.current.open = false;
            picker.current.querySelector('summary')?.focus({ preventScroll: true });
            picker.current.scrollIntoView({ block: 'nearest' });
          }
        }}>
        <GameIcon name={item.icon} size={26} />
        <span>
          <strong>{item.name}</strong>
          <small>{item.completed ? 'Все этапы завершены'
            : `${item.stageIndex + 1}/${item.stages.length} · ${item.stages[item.stageIndex]?.name ?? 'Текущий этап'}`}</small>
          {quote && target ? <StageQuote project={item} quote={quote} target={target} timing={timings?.get(item.id)} />
            : !item.completed && <small>{item.description}</small>}
          {!item.completed && <small className="projectPickLabel">{chosen ? 'Выбран' : item.started ? 'Продолжить' : 'Выбрать'}</small>}
        </span>
      </button>;
    })}</div>
    <p>При смене цели поставки сохраняются. Выбор ничего не списывает.</p>
  </details>;
}
