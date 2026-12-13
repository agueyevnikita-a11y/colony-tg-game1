'use client';

import { useRef } from 'react';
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

function Ledger({ amounts }: { amounts: Partial<Record<typeof keys[number], number>> }) {
  return <span className="projectLedger">{keys.map(key => {
    const n = amounts[key];
    return n && n > 0 ? <GameAmount resource={key} size={15} key={key}>{value(n)}</GameAmount> : null;
  })}</span>;
}

function StageQuote({ project, quote }: { project: SupplyProjectState; quote: ProjectForecast }) {
  return <span className="projectQuote" data-project-quote={project.id}>
    <span data-stage-left>{project.ready ? 'Можно забрать награду' : <>Доставить<Ledger amounts={project.remaining} /></>}</span>
    {any(quote.missingForStage) && <span className="projectShort">
      Не хватает на поставку<Ledger amounts={quote.missingForStage} />
      {quote.incomingParts > 0 && <small>Из них в очереди <GameAmount resource="parts">{value(quote.incomingParts)}</GameAmount></small>}
    </span>}
    <span className="projectPayout" data-stage-reward>Награда<Ledger amounts={quote.reward} /></span>
    <span className="projectGap" data-goal-gap>{any(quote.after)
      ? <>После награды не хватит<Ledger amounts={quote.after} /></> : 'Ресурсов хватит на цель'}</span>
  </span>;
}

export function SupplyPicker({ projects, selected, resources, queuedParts, targets = [], targetId,
  onSelectTarget, onOpenTarget, onSelect, busy }: Props) {
  const picker = useRef<HTMLDetailsElement>(null);
  const target = targets.find(item => item.id === targetId);
  const complete = projects.filter(item => item.completed).length;
  const rows = projects.map(item => ({ item, quote: target ? projectForecast(item, resources, target.cost, queuedParts) : null }))
    .sort((a, b) => Number(a.item.completed) - Number(b.item.completed));
  const example = rows.find(row => row.quote)?.quote;
  return <details className="supplyPicker" ref={picker}>
    <summary><GameIcon name="target" size={18} /><span>Выбрать цель<span>{complete}/{projects.length} проектов завершено</span></span></summary>
    {target && example && <div className="projectTarget">
      <label>На что копим
        <select data-goal-select value={target.id} disabled={busy || !onSelectTarget}
          onChange={event => onSelectTarget?.(event.target.value)}>
          {(['upgrade', 'research', 'build'] as const).map(kind => {
            const options = targets.filter(item => item.kind === kind);
            return options.length > 0 && <optgroup key={kind} label={groups[kind]}>
              {options.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </optgroup>;
          })}
        </select>
      </label>
      <div className="projectCurrent">{any(example.before)
        ? <>Сейчас не хватает<Ledger amounts={example.before} /></> : 'Сейчас ресурсов на цель хватает'}</div>
      {target.requirement && <small className="projectRequirement">{target.requirement}.</small>}
      <small>Учтены оставшиеся поставки и награда текущего этапа. Без добычи и затрат на новую плавку.</small>
      {onOpenTarget && <button type="button" className="miniButton" disabled={busy} onClick={() => onOpenTarget(target)}>
        {target.kind === 'research' ? 'К технологии' : target.kind === 'upgrade' ? 'К улучшению' : 'К выбору места'}
        <GameIcon name="arrow" size={14} />
      </button>}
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
          {quote ? <StageQuote project={item} quote={quote} />
            : !item.completed && <small>{item.description}</small>}
          {!item.completed && <small className="projectPickLabel">{chosen ? 'Выбран' : item.started ? 'Продолжить' : 'Выбрать'}</small>}
        </span>
      </button>;
    })}</div>
    <p>При смене цели поставки сохраняются. Выбор ничего не списывает.</p>
  </details>;
}
