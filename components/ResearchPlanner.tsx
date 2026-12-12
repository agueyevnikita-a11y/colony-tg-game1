'use client';

import { useEffect, useId, useState, type ReactNode } from 'react';
import { BuildingArt } from '@/components/BuildingArt';
import { GameAmount, GameIcon } from '@/components/GameIcon';
import { SectionTabs } from '@/components/SectionTabs';
import type { ResearchConfig } from '@/lib/game/research';
import { buildResearchPlan, researchBlocker } from '@/lib/game/research-plan';
import { BUILDINGS } from '@/lib/game/config';
import { scienceSupplyComparison, type ScienceSupplyStage } from '@/lib/game/research-supply';
import { durationText as duration } from '@/lib/game/format';
import '@/app/research-plan.css';

type Props = {
  catalog: ResearchConfig[];
  completed: string[];
  active: { research_key: string; completes_at: string } | null;
  targetKey: string | null;
  onTargetChange: (key: string | null) => void;
  hqLevel: number;
  labLevel: number;
  labStatus: string;
  enabled?: boolean;
  resources: Record<string, unknown>;
  scienceRate: number;
  offlineCapHours?: number;
  busy: boolean;
  onResearch: (key: string) => void;
  onUpgradeHq: () => void;
  onBuildLab: () => void;
  onUpgradeLab: () => void;
  onProduction: () => void;
  onRefresh: () => void;
  onContracts?: () => void;
  onCurrentResearch: () => void;
  renderStart: (key: string) => ReactNode;
  renderFeedback: (key: string) => ReactNode;
  completedAction: (item: ResearchConfig) => { label: string; run: () => void; reason?: string } | null;
  scienceSupply?: ScienceSupplyStage | null;
  onScienceSupply?: (projectKey: string) => void;
};

const GOAL_GROUPS = [
  { key: 'resources', name: 'Ресурсы', icon: 'ore' },
  { key: 'production', name: 'Производство', icon: 'parts' },
  { key: 'exploration', name: 'Экспедиции', icon: 'rocket' },
  { key: 'infrastructure', name: 'Колония', icon: 'city' },
] as const;
type GoalGroup = typeof GOAL_GROUPS[number]['key'];

// Prefer the player's objective to a technology name. New technologies remain selectable by default.
const GOAL_TITLES: Partial<Record<ResearchConfig['key'], string>> = {
  extraction_ai: 'Больше руды',
  solar_lattice: 'Больше энергии',
  deep_drilling: 'Глубинная шахта',
  photovoltaic_arrays: 'Солнечный массив',
  thermal_recovery: 'Больше деталей за цикл',
  compact_storage: 'Больше места на складе',
  archive_network: 'Дольше копить ресурсы',
  trade_network: 'Рынок игроков',
  urban_ecology: 'Гидропонный модуль',
  public_spaces: 'Комфорт колонии',
  expedition_protocols: 'Первые экспедиции',
  deep_navigation: 'Орбитальные руины',
  signal_analysis: 'Больше науки за вылет',
  autonomous_drones: 'Ещё один слот вылетов',
  deep_space_protocol: 'Дальний сигнал',
};

function number(value: number) { return value.toLocaleString('ru-RU', { maximumFractionDigits: 1 }); }
function iconFor(item: ResearchConfig) {
  if (item.branch === 'infrastructure') return item.key === 'trade_network' ? 'market' : 'comfort';
  if (item.branch === 'exploration') return 'rocket';
  if (item.branch === 'production') return 'parts';
  if (item.branch === 'resources') return item.key === 'solar_lattice' || item.key === 'photovoltaic_arrays' ? 'energy' : 'ore';
  return 'research';
}
function costEntries(cost: Record<string, number>) {
  return Object.entries(cost).filter(([, amount]) => Number(amount) > 0);
}

export function ResearchPlanner(props: Props) {
  const id = useId();
  const [now, setNow] = useState(() => Date.now());
  const [choicesOpen, setChoicesOpen] = useState(false);
  const targetGroup = props.catalog.find(item => item.key === props.targetKey)?.branch;
  const [goalGroup, setGoalGroup] = useState<GoalGroup>(targetGroup && targetGroup !== 'foundation' ? targetGroup : 'resources');
  const completed = new Set(props.completed);
  const plan = props.targetKey ? buildResearchPlan(props.targetKey, props.catalog, props.completed, props.active?.research_key) : null;
  const next = plan?.next ?? null;
  const blocker = next ? researchBlocker(next, {
    hqLevel: props.hqLevel, labLevel: props.labLevel, labStatus: props.labStatus,
    activeKey: props.active?.research_key, completed: props.completed, resources: props.resources,
  }) : null;
  const activeEndsAt = props.active ? new Date(props.active.completes_at).getTime() : 0;
  const activeReady = !!props.active && Number.isFinite(activeEndsAt) && activeEndsAt <= now;
  const activeName = props.catalog.find((item) => item.key === props.active?.research_key)?.name ?? 'текущая технология';
  const goals = props.catalog.filter(item => item.branch === goalGroup);
  const foundation = props.catalog.find((item) => item.key === 'basic_theory' && !completed.has(item.key));
  const outcome = plan && !next ? props.completedAction(plan.target) : null;

  useEffect(() => {
    if (targetGroup && targetGroup !== 'foundation') setGoalGroup(targetGroup);
    setChoicesOpen(false);
  }, [targetGroup, props.targetKey]);

  useEffect(() => {
    if (!props.active) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [props.active?.research_key, props.active?.completes_at]);

  function renderStep(item: ResearchConfig, index: number) {
    const done = completed.has(item.key);
    const active = !done && props.active?.research_key === item.key;
    const isNext = !done && !active && next?.key === item.key;
    const status = done ? 'Изучено' : active ? 'Исследуется' : isNext ? 'Следующий шаг' : 'Впереди';
    return <li key={item.key} data-plan-step={item.key} className={`researchPlanStep ${done ? 'isDone' : active ? 'isActive' : isNext ? 'isNext' : 'isLocked'}`}>
      <span className="researchPlanStepNumber" aria-hidden="true">{done ? <GameIcon name="check" size={13} /> : index + 1}</span>
      <div className="researchPlanStepContent">
        <div className="researchPlanStepTitle"><button type="button" disabled={props.busy} onClick={() => props.onResearch(item.key)}>{item.name}<GameIcon name="arrow" size={13} /></button><span>{status}</span></div>
        <p>{item.effectText}</p>
        {!done && !active && <small><GameIcon name="clock" size={12} /> {duration(item.timeSec)} · Центр колонии ур. {item.unlockHq} · Исследовательский центр ур. {item.labLevel}</small>}
      </div>
      {item.unlockBuilding ? <BuildingArt type={item.unlockBuilding} className="researchPlanStepArt" />
        : <span className="researchPlanStepIcon"><GameIcon name={iconFor(item)} size={22} /></span>}
    </li>;
  }

  function renderNextAction() {
    if (!plan || !next || !blocker) return null;
    let message = '';
    let actionLabel = '';
    let action = () => props.onResearch(next.key);
    switch (blocker.kind) {
      case 'hq':
        message = `Нужен центр колонии ур. ${next.unlockHq} · сейчас ${props.hqLevel}.`;
        actionLabel = 'К улучшению центра колонии'; action = props.onUpgradeHq; break;
      case 'lab_missing':
        message = 'Нужен исследовательский центр.';
        actionLabel = 'Выбрать место для центра'; action = props.onBuildLab; break;
      case 'lab_busy':
        message = props.labStatus === 'upgrading' ? 'Исследовательский центр улучшается.' : 'Исследовательский центр строится.';
        actionLabel = 'Проверить готовность центра'; action = props.onRefresh; break;
      case 'lab_level':
        message = `Нужен исследовательский центр ур. ${next.labLevel} · сейчас ${props.labLevel}.`;
        actionLabel = 'Показать улучшение центра'; action = props.onUpgradeLab; break;
      case 'prerequisite': {
        const prerequisite = props.catalog.find((item) => item.key === blocker.missingPrereq);
        message = `Сначала изучи «${prerequisite?.name ?? 'предыдущую технологию'}».`;
        actionLabel = 'Показать нужную технологию'; action = () => props.onResearch(blocker.missingPrereq ?? next.key); break;
      }
      case 'researching':
      case 'busy':
        message = activeReady ? `«${activeName}» готово к проверке.`
          : `Сейчас исследуется «${activeName}».${Number.isFinite(activeEndsAt) && activeEndsAt > now ? ` Осталось ${duration((activeEndsAt - now) / 1000)}.` : ' Дождись завершения.'}`;
        actionLabel = activeReady ? 'Проверить результат' : 'К текущему исследованию';
        action = activeReady ? props.onRefresh : props.onCurrentResearch;
        if (!Number.isFinite(activeEndsAt)) {
          message = 'Уточни срок текущего исследования.';
          actionLabel = 'Обновить данные'; action = props.onRefresh;
        }
        break;
      case 'resources':
        if (blocker.shortages?.science && props.scienceRate <= 0) {
          actionLabel = 'К исследовательскому центру'; action = props.onUpgradeLab;
        } else if (blocker.shortages?.science) {
          actionLabel = 'Обновить запасы'; action = props.onRefresh;
        }
        break;
      case 'completed':
        message = 'Технология изучена.';
        actionLabel = 'Обновить план'; action = props.onRefresh; break;
      case 'ready':
        break;
    }
    if (props.enabled === false && props.labStatus === 'active' && (blocker.kind === 'ready' || blocker.kind === 'resources')) {
      message = 'Исследования временно недоступны.';
      actionLabel = 'Обновить данные';
      action = props.onRefresh;
    }
    const buildLab = blocker.kind === 'lab_missing';
    const shortages = buildLab ? Object.fromEntries(Object.entries(BUILDINGS.research_lab.baseBuildCost).map(([resource, amount]) =>
      [resource, Math.max(0, Number(amount) - Number(props.resources[resource] ?? 0))]))
      : blocker.kind === 'resources' ? blocker.shortages ?? {} : {};
    const canLaunch = blocker.kind === 'ready' && props.enabled !== false;
    const scienceMissing = Number(shortages.science ?? 0);
    const supplyComparison = props.scienceSupply ? scienceSupplyComparison({ currentScience: props.resources.science,
      requiredScience: next.science, rewardScience: props.scienceSupply.science }) : null;
    const scienceWaitHours = props.scienceRate > 0 ? scienceMissing / props.scienceRate : 0;
    const offlineCapHours = props.offlineCapHours;
    const stepCost = (buildLab ? BUILDINGS.research_lab.baseBuildCost : { science: next.science, ...next.cost }) as Record<string, number>;
    return <div className="researchPlanNext" data-step-research={next.key} aria-labelledby={`${id}-next`}>
      <span className="researchPlanEyebrow" id={`${id}-next`}>{blocker.kind === 'researching' ? 'Текущий шаг' : 'Следующий шаг'} · {plan.completedCount + 1}/{plan.total}</span>
      <strong className="researchPlanStepName">{next.name}</strong>
      {canLaunch && next.key !== plan.target.key && <p>{next.effectText}</p>}
      {message && <p>{message}</p>}
      {(buildLab || blocker.kind === 'resources' || blocker.kind === 'ready') && <div className="researchPlanNextCost"><span>{buildLab ? 'Стоимость постройки центра' : 'Стоимость запуска'}</span><div>{costEntries(stepCost).map(([resource, amount]) => <GameAmount key={resource} resource={resource}>{number(amount)}</GameAmount>)}{!buildLab && <span><GameIcon name="clock" size={12} /> {duration(next.timeSec)}</span>}</div></div>}
      {costEntries(shortages).length > 0 && <div className="researchPlanShortages"><span>Не хватает:</span>{costEntries(shortages).map(([resource, amount]) => <GameAmount key={resource} resource={resource}>{number(Math.ceil(amount))}</GameAmount>)}</div>}
      {scienceMissing > 0 && props.scienceRate > 0 && <p className="researchPlanWait">Наука накопится примерно за {duration(scienceWaitHours * 3600)} без новых трат.</p>}
      {Number.isFinite(scienceWaitHours) && typeof offlineCapHours === 'number' && Number.isFinite(offlineCapHours) && offlineCapHours > 0 && scienceWaitHours > offlineCapHours && <p className="researchPlanWait">Вне игры наука копится до {number(offlineCapHours)} ч. Затем зайди снова.</p>}
      {scienceMissing > 0 && props.scienceRate <= 0 && <p className="researchPlanWait">Нет притока науки. Проверь исследовательский центр.</p>}
      {scienceMissing > 0 && supplyComparison && props.scienceSupply && props.onScienceSupply && <div className="researchPlanScienceSupply" data-research-science-supply>
        <strong><GameIcon name="contracts" size={17} />За поставку <GameAmount resource="science">+{number(supplyComparison.rewardScience)}</GameAmount></strong>
        <span>{props.scienceSupply.projectName} · {props.scienceSupply.stageName}</span>
        <p>{supplyComparison.afterGap > 0 ? `После награды останется накопить ${number(supplyComparison.afterGap)} науки.` : 'После награды науки хватит.'}</p>
        <button type="button" className="miniButton" disabled={props.busy} onClick={() => props.onScienceSupply?.(props.scienceSupply!.projectKey)}>{props.scienceSupply.ready ? 'К награде за поставку' : 'К поставке'}<GameIcon name="arrow" size={14} /></button>
      </div>}
      <div className="researchPlanActions">
        {canLaunch ? props.renderStart(next.key) : actionLabel && <button type="button" className="action secondary" disabled={props.busy} onClick={action}>{actionLabel}<GameIcon name="arrow" size={15} /></button>}
        {Number(shortages.credits ?? 0) > 0 && props.onContracts && <button type="button" className="miniButton" disabled={props.busy} onClick={props.onContracts}><GameIcon name="credits" size={14} /> Кредиты за контракты</button>}
        {Number(shortages.parts ?? 0) > 0 && <button type="button" className="miniButton" disabled={props.busy} onClick={props.onProduction}><GameIcon name="parts" size={14} /> К производству деталей</button>}
      </div>
      {props.renderFeedback(next.key)}
    </div>;
  }

  return <section className="researchPlanner" data-research-target={props.targetKey ?? ''} aria-labelledby={`${id}-title`}>
    <div className="researchPlannerHeading">
      <h3 id={`${id}-title`}><GameIcon name="missions" size={20} /> Цель развития</h3>
      <button type="button" className="miniButton researchPlanToggle" disabled={props.busy}
        aria-expanded={choicesOpen} aria-controls={`${id}-choices`} onClick={() => setChoicesOpen(open => !open)}>
        {choicesOpen ? 'Свернуть' : plan ? 'Сменить цель' : 'Выбрать цель'}
      </button>
    </div>
    <div id={`${id}-choices`} className="researchPlanChoices" hidden={!choicesOpen}>
      <p className="researchPlanSafeHint"><GameIcon name="info" size={13} /> Выбор цели бесплатный. Ресурсы списываются при запуске.</p>
      {foundation && <button type="button" className="researchPlanFoundation" data-research-goal="basic_theory" disabled={props.busy} onClick={() => { props.onTargetChange('basic_theory'); setChoicesOpen(false); }}><GameIcon name="research" size={22} /><span><strong>{foundation.name}</strong><small>Первая технология</small></span><GameIcon name="arrow" size={16} /></button>}
      <div className="researchPlanGroups"><SectionTabs label="Направление цели" items={GOAL_GROUPS.filter(group => props.catalog.some(tech => tech.branch === group.key)).map(group => ({ key: group.key, label: group.name, icon: group.icon }))} value={goalGroup} onChange={key => setGoalGroup(key as GoalGroup)} /></div>
      <div className="researchPlanGoals" role="group" aria-label="Цели развития">
        {goals.map((goal) => <button type="button" key={goal.key} data-research-goal={goal.key} className={`researchPlanGoal ${props.targetKey === goal.key ? 'isSelected' : ''}`} aria-pressed={props.targetKey === goal.key} disabled={props.busy} onClick={() => { props.onTargetChange(goal.key); setChoicesOpen(false); }}>
          <span className="researchPlanGoalVisual" aria-hidden="true">{goal.unlockBuilding ? <BuildingArt type={goal.unlockBuilding} /> : <GameIcon name={iconFor(goal)} size={22} />}</span>
          <span className="researchPlanGoalLabel">{GOAL_TITLES[goal.key] ?? goal.name}</span>{completed.has(goal.key) ? <small className="researchPlanGoalState"><GameIcon name="check" size={11} /> Изучено</small> : props.active?.research_key === goal.key ? <small className="researchPlanGoalState">Исследуется</small> : props.targetKey === goal.key ? <small className="researchPlanGoalState">Текущая цель</small> : null}
        </button>)}
      </div>
      {props.targetKey && <button type="button" className="miniButton researchPlanReset" disabled={props.busy} onClick={() => { setChoicesOpen(false); props.onTargetChange(null); }}>Убрать план</button>}
    </div>

    {!plan && props.targetKey && <div className="researchPlanEmpty" role="status">Эта цель недоступна. Выбери другую.</div>}
    {plan && <>
      <div className="researchPlanTarget"><div><h3>{plan.target.name}</h3><p>{plan.target.effectText}</p></div>
        {plan.target.unlockBuilding && <BuildingArt type={plan.target.unlockBuilding} />}
      </div>
      {!next ? <div className="researchPlanComplete" role="status">
        <strong><GameIcon name="check" size={19} />Технология изучена</strong>
        {outcome?.reason && <p>{outcome.reason}</p>}
        {outcome && <button type="button" className="action secondary" disabled={props.busy} onClick={outcome.run}>{outcome.label}<GameIcon name="arrow" size={15} /></button>}
      </div>
        : <>
          {renderNextAction()}
          <details className="researchPlanBudget"><summary>Общий бюджет до цели</summary><div>{costEntries(plan.remainingCost).length ? costEntries(plan.remainingCost).map(([resource, amount]) => <GameAmount key={resource} resource={resource}>{number(amount)}</GameAmount>) : <span>Все оставшиеся расходы уже оплачены.</span>}</div><p>Только будущие исследования. Здания и улучшения оплачиваются отдельно.{plan.activeInPlan ? ' Текущий шаг уже оплачен.' : ''}</p>{plan.remainingTimeSec > 0 && <p><GameIcon name="clock" size={11} /> {duration(plan.remainingTimeSec)} на незапущенные исследования, без ожидания ресурсов и улучшений.</p>}</details>
        </>}
      <details className="researchPlanChain"><summary>Цепочка технологий · изучено {plan.completedCount} из {plan.total}</summary><ol>{plan.steps.map(renderStep)}</ol></details>
    </>}
  </section>;
}
