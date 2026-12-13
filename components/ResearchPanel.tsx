'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { BUILDINGS } from '@/lib/game/config';
import type { ResearchConfig } from '@/lib/game/research';
import type { FoundryRecipeKey } from '@/lib/game/foundry';
import { durationText as duration } from '@/lib/game/format';
import { buildResearchPlan } from '@/lib/game/research-plan';
import { FEATURE_RESEARCH } from '@/lib/game/unlocks';
import { researchRouteOutcome } from '@/lib/game/research-outcome';
import type { FoundryBuilding } from '@/lib/game/foundry';
import type { ScienceSupplyStage } from '@/lib/game/research-supply';
import { ResearchProductionPreview } from '@/components/ResearchProductionPreview';
import { ResourceShortage } from '@/components/ResourceShortage';
import { GameAmount, GameIcon } from '@/components/GameIcon';
import { ResearchPlanner } from '@/components/ResearchPlanner';
import { MechanicGuide } from '@/components/MechanicGuide';
import { SectionTabs } from '@/components/SectionTabs';
import '@/app/research.css';

type ResearchItem = ResearchConfig & {
  unlockedByHq: boolean;
  unlockedByLab: boolean;
  prereqsMet: boolean;
  status: string;
};

type Props = {
  research: {
    enabled: boolean;
    labLevel: number;
    labStatus: 'missing' | 'building' | 'upgrading' | 'active';
    active: { research_key: string; started_at: string; completes_at: string } | null;
    completed: string[];
    catalog: ResearchItem[];
  };
  resources: Record<string, unknown>;
  hqLevel: number;
  scienceRate: number;
  offlineCapHours: number;
  busy: boolean;
  onStart: (key: string) => Promise<void>;
  onBuildLab: () => void;
  onBuild: (type: string, name: string) => void;
  onRefresh: () => void;
  focusResearchKey?: string | null;
  focusResearchVersion?: number;
  onProduction?: (recipe: FoundryRecipeKey, buildingId?: string) => void;
  productionBuildings?: readonly FoundryBuilding[];
  selectedProductionBuildingId?: string | null;
  scienceSupply?: ScienceSupplyStage | null;
  onCompareProjects?: (key: string) => void;
  onScienceSupply?: (projectKey: string) => void;
  plannedResearchKey?: string | null;
  onPlanChange: (key: string | null) => void;
  onInspectResearch: (key: string) => void;
  onEcho?: () => void;
  onUpgradeHq: () => void;
  onUpgradeLab: () => void;
  onShowProduction: () => void;
  onContracts?: () => void;
  expeditionsUnlocked?: boolean;
  onOpenFeature?: (feature: 'market' | 'expeditions' | 'decor') => void;
};

const BRANCHES = [
  { key: 'resources', name: 'Ресурсы', title: 'Ресурсы', icon: 'ore' },
  { key: 'production', name: 'Производство', title: 'Производство и хранение', icon: 'parts' },
  { key: 'exploration', name: 'Экспедиции', title: 'Экспедиции', icon: 'rocket' },
  { key: 'infrastructure', name: 'Колония', title: 'Город и связи', icon: 'city' },
] as const;
type Branch = typeof BRANCHES[number]['key'];

function number(value: unknown) { return Number(value ?? 0).toLocaleString('ru-RU', { maximumFractionDigits: 1 }); }
function costText(cost: Record<string, number | undefined>) {
  return Object.entries(cost).filter(([, amount]) => Number(amount) > 0)
    .map(([resource, amount], index) => <span key={resource}>{index > 0 && ' · '}<GameAmount resource={resource}>{number(amount)}</GameAmount></span>);
}

function technologyIcon(item: ResearchConfig) {
  if (item.branch === 'infrastructure') return item.key === 'trade_network' ? 'market' : 'comfort';
  if (item.branch === 'production') return item.key === 'compact_storage' ? 'building' : 'parts';
  if (item.branch === 'exploration') return 'rocket';
  if (item.branch === 'resources') return item.key === 'solar_lattice' || item.key === 'photovoltaic_arrays' ? 'energy' : 'ore';
  return 'research';
}

export function ResearchPanel(props: Props) {
  const panelId = useId();
  const { research } = props;
  const focusedBranch = research.catalog.find(item => item.key === props.focusResearchKey)?.branch;
  const [branch, setBranch] = useState<Branch>(focusedBranch && focusedBranch !== 'foundation' ? focusedBranch : 'resources');
  const [submittingKey, setSubmittingKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ key: string; text: string; error: boolean; fromPlan: boolean } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const submitGuard = useRef(false);
  const feedbackRef = useRef<HTMLDivElement>(null);
  const focusedCardRef = useRef<HTMLElement>(null);
  const currentResearchRef = useRef<HTMLDivElement>(null);
  const researchFocusPending = useRef(false);
  const completed = new Set([...research.completed, ...research.catalog.filter(item => item.status === 'completed').map(item => item.key)]);
  const locked = props.busy || submittingKey !== null;
  const offlineCapHours = Number.isFinite(props.offlineCapHours) && props.offlineCapHours > 0 ? props.offlineCapHours : null;
  const activeConfig = research.catalog.find((item) => item.key === research.active?.research_key);
  const finished = !research.active && feedback && !feedback.error && completed.has(feedback.key)
    ? research.catalog.find(item => item.key === feedback.key) : null;
  const activeEndsAt = research.active ? new Date(research.active.completes_at).getTime() : 0;
  const activeStartsAt = research.active ? new Date(research.active.started_at).getTime() : 0;
  const validEnd = Number.isFinite(activeEndsAt);
  const activeReady = !!research.active && validEnd && now >= activeEndsAt;
  const progress = research.active && validEnd && Number.isFinite(activeStartsAt) ? Math.max(0, Math.min(100, (now - activeStartsAt) / Math.max(1, activeEndsAt - activeStartsAt) * 100)) : 0;
  const selectedBranch = BRANCHES.find((item) => item.key === branch)!;

  useEffect(() => {
    researchFocusPending.current = !!props.focusResearchKey;
    if (focusedBranch && focusedBranch !== 'foundation') setBranch(focusedBranch);
  }, [props.focusResearchKey, props.focusResearchVersion, focusedBranch]);

  useEffect(() => {
    if (researchFocusPending.current && props.focusResearchKey && focusedCardRef.current) {
      researchFocusPending.current = false;
      const foundation = focusedCardRef.current.closest('details.researchFoundation');
      if (foundation instanceof HTMLDetailsElement) foundation.open = true;
      focusedCardRef.current.focus({ preventScroll: true });
      focusedCardRef.current.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }
  }, [props.focusResearchKey, props.focusResearchVersion, branch]);

  useEffect(() => {
    if (!research.active) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [research.active?.research_key, research.active?.completes_at]);

  useEffect(() => {
    if (feedback?.error) feedbackRef.current?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'nearest' });
    else if (feedback && feedback.key === research.active?.research_key) showCurrentResearch();
  }, [feedback, research.active?.research_key]);

  function isCompleted(item: ResearchItem) { return completed.has(item.key) || item.status === 'completed'; }
  function researchCost(item: ResearchItem): Record<string, number> {
    return { science: item.science, ...Object.fromEntries(Object.entries(item.cost).map(([key, value]) => [key, Number(value)])) };
  }
  function canAfford(item: ResearchItem) {
    return Object.entries(researchCost(item)).every(([resource, required]) => Number(props.resources[resource] ?? 0) >= required);
  }
  function canStart(item: ResearchItem) {
    return !locked && research.enabled && research.labStatus === 'active' && !research.active && !isCompleted(item)
      && item.status !== 'researching' && item.unlockedByHq && item.unlockedByLab && item.prereqsMet && canAfford(item);
  }

  function showCurrentResearch() {
    currentResearchRef.current?.focus({ preventScroll: true });
    currentResearchRef.current?.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }

  async function start(item: ResearchItem, fromPlan = false) {
    if (submitGuard.current || !canStart(item)) return;
    submitGuard.current = true;
    setSubmittingKey(item.key);
    setFeedback(null);
    try {
      await props.onStart(item.key);
      setFeedback({ key: item.key, fromPlan, text: `Исследование «${item.name}» началось.`, error: false });
    } catch (error) {
      setFeedback({ key: item.key, fromPlan, text: error instanceof Error ? error.message : 'Не удалось начать исследование. Попробуй ещё раз.', error: true });
    } finally {
      submitGuard.current = false;
      setSubmittingKey(null);
    }
  }

  function renderFeedback(key: string, fromPlan: boolean) {
    if (feedback?.key !== key || feedback.fromPlan !== fromPlan || completed.has(key)) return null;
    return <div ref={feedbackRef} className={`notice researchFeedback ${feedback.error ? 'error' : ''}`} role={feedback.error ? 'alert' : 'status'}>{feedback.text}</div>;
  }

  function renderStart(key: string, fromPlan = false) {
    const item = research.catalog.find(entry => entry.key === key);
    if (!item || (!locked && !canStart(item))) {
      return <button type="button" className="action secondary" disabled={locked} onClick={props.onRefresh}>Обновить условия запуска</button>;
    }
    return <button type="button" className="action researchStart" data-start-research={key}
      aria-label={`Начать исследование «${item.name}»`} disabled={!canStart(item)}
      onClick={() => void start(item, fromPlan)}>{submittingKey === key ? 'Запускаем…' : 'Начать исследование'}</button>;
  }

  function completedAction(item: ResearchConfig): { label: string; run: () => void; reason?: string } | null {
    const route = researchRouteOutcome(item.key);
    if (route || item.unlockFeature === 'expeditions') {
      const protocols = FEATURE_RESEARCH.expeditions;
      if (route && props.expeditionsUnlocked === false) {
        return { label: `К технологии «${protocols.name}»`, run: () => props.onInspectResearch(protocols.researchKey), reason: 'Для вылета открой экспедиции.' };
      }
      const level = route?.requiredHq ?? BUILDINGS.expedition_center.unlockHq;
      if (props.hqLevel < level) return { label: 'К центру колонии', run: props.onUpgradeHq, reason: `Для вылета нужен центр колонии ур. ${level}.` };
      const centers = props.productionBuildings?.filter(building => building.type === 'expedition_center');
      if (centers && !centers.length) return { label: 'Выбрать место для центра экспедиций', run: () => props.onBuild('expedition_center', BUILDINGS.expedition_center.name) };
      if (centers && !centers.some(building => building.status === 'active')) return { label: 'Проверить готовность центра', run: props.onRefresh, reason: 'Дождись завершения работ в центре экспедиций.' };
      if (props.onOpenFeature) return { label: 'К маршрутам экспедиций', run: () => props.onOpenFeature?.('expeditions') };
    }
    if (item.unlockBuilding) {
      const type = item.unlockBuilding;
      const building = BUILDINGS[type];
      return props.hqLevel < building.unlockHq
        ? { label: 'К центру колонии', run: props.onUpgradeHq, reason: `Для постройки нужен центр колонии ур. ${building.unlockHq}.` }
        : { label: `Выбрать место · ${building.name}`, run: () => props.onBuild(type, building.name) };
    }
    if (item.unlockRecipe || item.key === 'thermal_recovery') {
      const foundries = props.productionBuildings?.filter(building => building.type === 'foundry' && building.status === 'active');
      const workshop = foundries?.find(building => building.id === props.selectedProductionBuildingId) ?? foundries?.[0];
      if (!workshop || !props.onProduction) return { label: 'К литейным цехам', run: props.onShowProduction };
      return { label: item.unlockRecipe ? 'Открыть рецепт в цехе' : 'К новой партии в цехе', run: () => props.onProduction?.(item.unlockRecipe ?? 'standard_alloy', workshop.id) };
    }
    if (item.unlockFeature && props.onOpenFeature) return { label: item.unlockFeature === 'market' ? 'Открыть рынок' : 'К благоустройству', run: () => props.onOpenFeature?.(item.unlockFeature!) };
    if (item.key === 'compact_storage' || item.key === 'archive_network') return { label: 'Открыть цеха и очереди', run: props.onShowProduction };
    return null;
  }

  function renderTechnology(item: ResearchItem) {
    const done = isCompleted(item);
    const researching = item.status === 'researching' || research.active?.research_key === item.key;
    const readyToCheck = researching && research.active?.research_key === item.key && activeReady;
    const outcome = done ? completedAction(item) : null;
    const prerequisite = !done && !researching && !item.prereqsMet
      ? buildResearchPlan(item.key, research.catalog, [...completed], research.active?.research_key)?.next : null;
    const requirements = [
      { label: `Центр колонии ур. ${item.unlockHq}`, met: item.unlockedByHq },
      { label: `Исследовательский центр ур. ${item.labLevel}`, met: item.unlockedByLab },
      ...item.prereqs.map((key) => ({ label: research.catalog.find((other) => other.key === key)?.name ?? key, met: completed.has(key) })),
    ];
    const requirementsMet = item.unlockedByHq && item.unlockedByLab && item.prereqsMet;
    const available = !done && !researching && requirementsMet && research.enabled && research.labStatus === 'active' && !research.active && canAfford(item);
    const reason = researching ? 'Исследуется' : !item.prereqsMet ? 'Нужны исследования' : !item.unlockedByHq ? `Нужен центр колонии ур. ${item.unlockHq}`
      : research.labStatus === 'missing' ? 'Нужен исследовательский центр'
      : research.labStatus === 'building' ? 'Центр строится'
      : research.labStatus === 'upgrading' ? 'Центр улучшается'
      : !item.unlockedByLab ? `Нужен исследовательский центр ур. ${item.labLevel}`
      : research.active ? 'Дождись текущего исследования'
      : !research.enabled ? 'Запуск временно недоступен'
      : !canAfford(item) ? 'Не хватает ресурсов'
      : locked ? 'Выполняется действие' : '';
    const status = done ? 'Изучено' : readyToCheck ? 'Готово к проверке' : submittingKey === item.key ? 'Запуск исследования' : reason || 'Можно исследовать';
    const nextAction = !item.prereqsMet ? prerequisite && prerequisite.key !== item.key
      ? { label: `Сначала «${prerequisite.name}»`, run: () => props.onInspectResearch(prerequisite.key) }
      : { label: 'Обновить требования', run: props.onRefresh }
      : !item.unlockedByHq ? { label: 'К центру колонии', run: props.onUpgradeHq }
      : research.labStatus === 'missing' ? { label: 'Выбрать место для центра', run: props.onBuildLab }
      : research.labStatus === 'building' || research.labStatus === 'upgrading' ? { label: 'Проверить готовность центра', run: props.onRefresh }
      : !item.unlockedByLab ? { label: 'Показать улучшение центра', run: props.onUpgradeLab }
      : research.active ? { label: activeReady ? 'Обновить результат исследования' : 'К текущему исследованию', run: activeReady ? props.onRefresh : showCurrentResearch }
      : !research.enabled ? { label: 'Обновить данные', run: props.onRefresh } : null;
    const showResourceHelp = requirementsMet && research.labStatus === 'active' && research.enabled && !research.active;
    const scienceMissing = Math.max(0, item.science - Number(props.resources.science ?? 0));
    const scienceWaitHours = props.scienceRate > 0 ? scienceMissing / props.scienceRate : 0;

    return <article key={item.key} tabIndex={-1} data-research-key={item.key} ref={item.key === props.focusResearchKey ? focusedCardRef : undefined} className={`technologyCard ${done ? 'isCompleted' : researching ? 'isResearching' : available ? 'isAvailable' : ''} ${item.key === props.focusResearchKey ? 'isFocused' : ''} ${props.plannedResearchKey === item.key ? 'isPlanned' : ''}`} aria-labelledby={`${panelId}-${item.key}`}>
      <div className="technologyTitle">
        <span aria-hidden="true"><GameIcon name={technologyIcon(item)} size={23} /></span>
        <div>
          <h4 id={`${panelId}-${item.key}`}>{item.name}</h4>
          <span id={`${panelId}-${item.key}-status`} className={`technologyStatus ${done ? 'isCompleted' : researching ? 'isResearching' : available ? 'isAvailable' : ''}`}>{done && <GameIcon name="check" size={12} />}{status}</span>
        </div>
        {!done && <button type="button" className="miniButton technologyPlanButton" disabled={locked}
          aria-pressed={props.plannedResearchKey === item.key} onClick={() => props.onPlanChange(item.key)}
          aria-label={`${props.plannedResearchKey === item.key ? 'К цели' : 'В план развития'} «${item.name}»`}>
          <GameIcon name="missions" size={14} />{props.plannedResearchKey === item.key ? 'К цели' : 'В план'}
        </button>}
      </div>
      <p className="technologyEffect">{item.effectText}</p>
      <ResearchProductionPreview researchKey={item.key} catalog={research.catalog} completed={[...completed]}
        buildings={props.productionBuildings ?? []} selectedBuildingId={props.selectedProductionBuildingId} />
      {!done && <>
        {researching && <div className="technologyNextStep">
          {!readyToCheck && research.active?.research_key === item.key && validEnd && <p>Оплачено · осталось {duration((activeEndsAt - now) / 1000)}</p>}
          <button type="button" className="miniButton" disabled={locked} onClick={readyToCheck || !research.active ? props.onRefresh : showCurrentResearch}>{readyToCheck ? 'Обновить результат исследования' : research.active ? 'К текущему исследованию' : 'Проверить исследование'}<GameIcon name="arrow" size={13} /></button>
        </div>}
        {!researching && <>
          <div className="technologyCost"><span><span className="technologyCostLabel">Стоимость запуска</span>{costText(researchCost(item))}</span><span><GameIcon name="clock" size={13} /> {duration(item.timeSec)}</span></div>
          {available && renderStart(item.key)}
          {showResourceHelp && !available && <ResourceShortage cost={researchCost(item)} resources={props.resources} />}
          {nextAction && <div className="technologyNextStep"><button type="button" className="miniButton" disabled={locked} aria-describedby={`${panelId}-${item.key}-status`} onClick={nextAction.run}>{nextAction.label}<GameIcon name="arrow" size={13} /></button></div>}
          {showResourceHelp && <>
            {!available && <div className="technologyResourceActions">
              {Number(item.cost.credits ?? 0) > Number(props.resources.credits ?? 0) && props.onContracts && <button type="button" className="miniButton" disabled={locked} onClick={props.onContracts}><GameIcon name="credits" size={14} />Кредиты за контракты</button>}
              {Number(item.cost.parts ?? 0) > Number(props.resources.parts ?? 0) && <button type="button" className="miniButton" disabled={locked} onClick={props.onShowProduction}><GameIcon name="parts" size={14} />К производству деталей</button>}
              {props.onCompareProjects && <button type="button" className="miniButton" disabled={locked}
                onClick={() => props.onCompareProjects?.(item.key)}>Сравнить проекты</button>}
              {scienceMissing > 0 && props.scienceSupply && props.onScienceSupply && <button type="button" className="miniButton" disabled={locked} onClick={() => props.onScienceSupply?.(props.scienceSupply!.projectKey)}><GameIcon name="science" size={14} />{props.scienceSupply.ready ? 'К награде за поставку' : 'Наука за поставку'}</button>}
              {scienceWaitHours > 0 && <button type="button" className="miniButton" disabled={locked} onClick={props.onRefresh}>Обновить запасы</button>}
              {scienceMissing > 0 && props.scienceRate <= 0 && <button type="button" className="miniButton" disabled={locked} onClick={props.onUpgradeLab}><GameIcon name="science" size={14} />Показать исследовательский центр</button>}
            </div>}
            {scienceMissing > 0 && props.scienceRate <= 0 && <p className="technologyScienceWait">Исследовательский центр пока не производит науку.</p>}
            {scienceWaitHours > 0 && <p className="technologyScienceWait">Наука накопится примерно за {duration(scienceWaitHours * 3600)} без новых трат.{offlineCapHours !== null && scienceWaitHours > offlineCapHours ? ` Вне игры наука копится до ${number(offlineCapHours)} ч. Затем зайди снова.` : ''}</p>}
          </>}
        </>}
      </>}
      {!done && <details className="gameDetails technologyDetails">
        <summary>Описание и требования</summary>
        <p className="technologyDescription">{item.description}</p>
        <ul className="technologyRequirements" aria-label="Требования исследования">
          {requirements.map(requirement => <li key={requirement.label} className={requirement.met ? 'isMet' : ''}>
            <span aria-hidden="true">{requirement.met ? <GameIcon name="check" size={11} /> : '○'}</span> {requirement.label}
            <span className="researchSrOnly">{requirement.met ? ' — выполнено' : ' — требуется'}</span>
          </li>)}
        </ul>
      </details>}
      {outcome && <>
        {outcome.reason && <p className="technologyBlocker">{outcome.reason}</p>}
        <button type="button" className="action secondary technologyBuild" disabled={locked} onClick={outcome.run}>{outcome.label}<GameIcon name="arrow" size={14} /></button>
      </>}
      {renderFeedback(item.key, false)}
      {props.onEcho && item.key === 'signal_analysis' && <button type="button" className="miniButton"
        data-return-echo="card" disabled={locked} onClick={props.onEcho}>К записи Лиды<GameIcon name="arrow" size={15} /></button>}
    </article>;
  }

  return <section className="card researchPanel" aria-labelledby={`${panelId}-heading`}>
    <div className="researchPanelHeading"><div><h2 id={`${panelId}-heading`}><GameIcon name="research" size={22} /> Исследования</h2></div><span className="researchScienceRate"><GameAmount resource="science">+{number(props.scienceRate)}</GameAmount>/ч</span></div>
    <div className="researchOverview"><span>Наука: <strong><GameAmount resource="science">{number(props.resources.science)}</GameAmount></strong></span><span>Изучено: <strong>{research.catalog.filter(isCompleted).length} / {research.catalog.length}</strong></span></div>
    {research.catalog.some(isCompleted) && <details className="researchApplied"><summary>Бонусы изученных технологий</summary><ul>{research.catalog.filter(isCompleted).map((item) => <li key={item.key}><strong><GameIcon name={technologyIcon(item)} size={14} /> {item.name}</strong><span>{item.effectText}</span></li>)}</ul></details>}

    {research.active && <div ref={currentResearchRef} tabIndex={-1} className="researchCurrent" aria-labelledby={`${panelId}-current`}>
      <span className="researchCurrentLabel">{!validEnd ? 'Уточни срок исследования' : activeReady ? 'Исследование готово' : 'Сейчас исследуется'}</span>
      <h3 id={`${panelId}-current`}><GameIcon name={activeConfig ? technologyIcon(activeConfig) : 'research'} size={18} /> {activeConfig?.name ?? research.active.research_key}</h3>
      {activeConfig && <p>{activeConfig.effectText}</p>}
      <div className="researchCurrentFoot"><span>{!validEnd ? 'Срок неизвестен.' : activeReady ? 'Проверь результат.' : `Осталось ${duration((activeEndsAt - now) / 1000)}`}</span>{(activeReady || !validEnd) && <button type="button" className="miniButton" disabled={locked} onClick={props.onRefresh}>Обновить</button>}</div>
      <div className="researchProgress" role="progressbar" aria-label="Прогресс исследования" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.floor(progress)}><i style={{ width: `${progress}%` }} /></div>
    </div>}
    {props.onEcho && (research.active?.research_key === 'signal_analysis' || finished?.key === 'signal_analysis') &&
      <button type="button" className="miniButton" data-return-echo="research" disabled={locked} onClick={props.onEcho}>
        К записи Лиды<GameIcon name="arrow" size={15} />
      </button>}
    {finished && <div className="researchLabNotice researchResult">
      <div role="status"><strong>Изучено «{finished.name}»</strong><p>{finished.effectText}</p></div>
      <button type="button" className="miniButton" disabled={locked} onClick={() => props.onInspectResearch(finished.key)}>К технологии</button>
    </div>}

    {research.labStatus !== 'active' && !props.plannedResearchKey && <div className="researchLabNotice" role="status">
      <strong>{research.labStatus === 'missing' ? 'Нужен исследовательский центр' : research.labStatus === 'building' ? 'Исследовательский центр строится' : 'Исследовательский центр улучшается'}</strong>
      <p>{research.labStatus === 'missing' ? (props.hqLevel < BUILDINGS.research_lab.unlockHq ? `Откроется на ур. ${BUILDINGS.research_lab.unlockHq} центра колонии.` : 'Будет производить науку для исследований.') : research.labStatus === 'building' ? 'После постройки начнёт поступать наука.' : 'После улучшения можно начать новое исследование.'}</p>
      {research.labStatus === 'missing' && props.hqLevel >= BUILDINGS.research_lab.unlockHq && <>
        <div className="technologyCost"><span>{costText(BUILDINGS.research_lab.baseBuildCost)}</span></div>
        <ResourceShortage cost={BUILDINGS.research_lab.baseBuildCost} resources={props.resources} />
      </>}
      {research.labStatus === 'missing' && <button type="button" className="action secondary" disabled={locked} onClick={props.hqLevel < BUILDINGS.research_lab.unlockHq ? props.onUpgradeHq : props.onBuildLab}>{props.hqLevel < BUILDINGS.research_lab.unlockHq ? 'К центру колонии' : 'Выбрать место для центра'}</button>}
      {research.labStatus !== 'missing' && <button type="button" className="action secondary" disabled={locked} onClick={props.onRefresh}>Проверить готовность центра</button>}
    </div>}

    <ResearchPlanner catalog={research.catalog} completed={[...completed]} active={research.active}
      targetKey={props.plannedResearchKey ?? null} onTargetChange={props.onPlanChange}
      hqLevel={props.hqLevel} labLevel={research.labLevel} labStatus={research.labStatus} enabled={research.enabled}
      resources={props.resources} scienceRate={props.scienceRate} offlineCapHours={props.offlineCapHours} busy={locked}
      onResearch={props.onInspectResearch} onUpgradeHq={props.onUpgradeHq} onBuildLab={props.onBuildLab}
      onUpgradeLab={props.onUpgradeLab} onProduction={props.onShowProduction} onRefresh={props.onRefresh}
      scienceSupply={props.scienceSupply} onScienceSupply={props.onScienceSupply}
      onContracts={props.onContracts} onCurrentResearch={showCurrentResearch} completedAction={completedAction}
      renderStart={key => renderStart(key, true)} renderFeedback={key => renderFeedback(key, true)} />
    {research.catalog.some(item => item.branch === 'foundation') && (research.catalog.filter(item => item.branch === 'foundation').every(isCompleted)
      ? <details className="researchFoundation" open={research.catalog.some(item => item.branch === 'foundation' && item.key === props.focusResearchKey)}><summary><GameIcon name="check" size={14} /> Основа развития изучена</summary>{research.catalog.filter(item => item.branch === 'foundation').map(renderTechnology)}</details>
      : <div className="researchFoundation"><h3>Основа развития</h3>{research.catalog.filter(item => item.branch === 'foundation').map(renderTechnology)}</div>)}
    <SectionTabs label="Ветки исследований" items={BRANCHES.filter(group => research.catalog.some(tech => tech.branch === group.key)).map(item => ({ key: item.key, label: item.name, icon: item.icon }))} value={branch} onChange={key => setBranch(key as Branch)} />
    <div className="researchBranch" aria-labelledby={`${panelId}-branch`}>
      <h3 className="researchSrOnly" id={`${panelId}-branch`}>{selectedBranch.title}</h3>
      <div className="technologyList">{research.catalog.filter((item) => item.branch === branch).map(renderTechnology)}</div>
    </div>
    <MechanicGuide steps={[
      'Выбери цель бесплатно. План покажет нужные технологии и ближайший шаг.',
      'За один раз можно изучать одну технологию. Ресурсы списываются при запуске. Исследование продолжается, пока игра закрыта.',
      `После завершения бонус применяется к колонии, а открытые постройки и рецепты выбираются отдельно. ${offlineCapHours !== null ? `Наука копится без открытой игры до ${number(offlineCapHours)} ч. за одно отсутствие.` : 'Наука копится и при закрытой игре; за одно отсутствие действует лимит накопления.'}`,
    ]} />
  </section>;
}
