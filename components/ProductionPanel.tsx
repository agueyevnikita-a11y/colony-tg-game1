'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import {
  FOUNDRY_MODES, FOUNDRY_RECIPES, availableFoundryLinks, collectableFoundryJobs, foundryQueueCapacity, foundryQueueOverview, quoteFoundry,
  type FoundryBuilding, type FoundryJob, type FoundryLink, type FoundryMode, type FoundryRecipeKey, type FoundryStorageGuidance,
} from '@/lib/game/foundry';
import { ResourceShortage } from '@/components/ResourceShortage';
import { GameAmount, GameIcon } from '@/components/GameIcon';
import { MechanicGuide } from '@/components/MechanicGuide';
import { supplyProductionPlan } from '@/lib/game/supply-production';
import { productionSustainability } from '@/lib/game/production-sustainability';
import { BUILDINGS } from '@/lib/game/config';
import type { SignalGoal } from '@/lib/game/signal-plan';
import { buildTimeSec } from '@/lib/game/economy';
import { durationText as duration } from '@/lib/game/format';
import '@/app/production.css';

type Props = {
  buildings: (FoundryBuilding & { completes_at?: string | null })[];
  jobs: FoundryJob[];
  resources: Record<string, unknown>;
  partsMultiplier: number;
  partsCapacity?: number;
  resourceRates?: Partial<Record<'ore' | 'energy', number>>;
  busy: boolean;
  selectedBuildingId?: string | null;
  selectedRecipe?: FoundryRecipeKey;
  requestedLink?: { buildingId: string; link: FoundryLink; request: number; cycles?: number } | null;
  queueFocus?: { buildingId: string; requestId: number } | null;
  onQueueFocused?: (requestId: number, found: boolean) => void;
  unlockedRecipes?: string[];
  recipesEnabled?: boolean;
  onStart: (body: { buildingId: string; recipe: FoundryRecipeKey; mode: FoundryMode; link: FoundryLink; cycles: number }) => Promise<boolean>;
  onBuild: () => void;
  onSelectBuilding?: (id: string) => void;
  onFoundryChange?: (id: string) => void;
  onChangeSelection?: () => void;
  onRefresh?: () => void;
  onResearch?: (researchKey: string) => void;
  feedback?: ReactNode;
  supplyGoal?: { projectKey: string; name: string; stageName: string; requiredParts: number; ready: boolean; completed: boolean };
  onSupplyProjects?: () => void;
  contractGoal?: { requiredParts: number; credits: number; deadline: number };
  onContracts?: () => void;
  onLabGoal?: () => void;
  storyGoal?: SignalGoal;
  onStoryGoal?: () => void;
  returnToPlan?: boolean;
  goalFocus?: 'research' | 'supplies';
  onSales?: () => void;
};

const number = (value: number) => value.toLocaleString('ru-RU');
const plurals = new Intl.PluralRules('ru');
const inflect = (value: number, one: string, few: string, many: string) => {
  const form = plurals.select(value);
  return form === 'one' ? one : form === 'few' ? few : many;
};
const cycleCount = (value: number) => `${value} ${inflect(value, 'цикл', 'цикла', 'циклов')}`;
const partsLabel = (value: number) => inflect(value, 'деталь', 'детали', 'деталей');
function finishTime(value: number, now: number) {
  return new Date(value).toLocaleString('ru-RU', {
    ...(new Date(value).toDateString() !== new Date(now).toDateString() ? { day: 'numeric', month: 'short' } : {}),
    hour: '2-digit', minute: '2-digit',
  });
}
const LINK_LABEL: Record<FoundryLink, string> = { none: 'Без связи', ore: 'Руда −15%', energy: 'Энергия −20%' };
const RECIPE_HINT: Record<FoundryRecipeKey, string> = {
  standard_alloy: 'Универсальный рецепт для повседневной плавки.',
  precision_casting: 'Бережёт руду, но требует больше энергии и времени.',
  industrial_casting: 'Вдвое больше деталей за цикл. Каждый цикл занимает одно место в очереди.',
};
const RECIPE_RESEARCH_NAME: Record<string, string> = {
  precision_casting: 'Точное литьё', industrial_casting: 'Поточное литьё',
};

function BatchPreview({ quote }: { quote: ReturnType<typeof quoteFoundry> }) {
  return <span className="productionBatchPreview">
    <GameAmount resource="ore">{number(quote.ore)}</GameAmount> + <GameAmount resource="energy">{number(quote.energy)}</GameAmount>
    <GameIcon name="arrow" size={15} /><GameAmount resource="parts">{number(quote.parts)}</GameAmount>
    <span><GameIcon name="clock" size={14} />{duration(quote.seconds)}</span>
  </span>;
}

// Compare the selected order with waiting for the paid cycles alone. The server
// may skip an oversized cycle and issue a later, smaller one from another workshop.
function partsImpact(plan: ReturnType<typeof supplyProductionPlan>, storage: FoundryStorageGuidance | null,
  jobs: FoundryJob[], cycles: number, batchParts: number) {
  if (!storage) return '';
  if (storage.storedParts >= plan.requiredParts) return 'Деталей на складе уже хватает.';
  if (plan.queuedParts + batchParts > storage.freeParts) {
    const ordered = [...jobs].sort((a, b) => Date.parse(a.completes_at) - Date.parse(b.completes_at)
      || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const incoming = collectableFoundryJobs(ordered, storage.freeParts).reduce((sum, job) => sum + Number(job.parts_reward), 0);
    if (storage.storedParts + incoming < plan.requiredParts) return 'Проверь место для выдачи целых циклов.';
  }
  if (!plan.neededCycles) return 'Для цели хватит уже оплаченных циклов.';
  if (cycles > plan.neededCycles) return `Для этой цели можно убрать ${cycleCount(cycles - plan.neededCycles)}.`;
  const missing = plan.missingParts - batchParts;
  return missing > 0 ? `После выдачи останется произвести ${number(missing)} ${partsLabel(missing)}.`
    : 'После выдачи деталей хватит.';
}

function FirstFoundry({ resources, buildings, onBuild, onRefresh, busy, partsMultiplier }: Props) {
  const cost = BUILDINGS.foundry.baseBuildCost;
  const premium = resources.premium === true;
  const missingMaterials = Object.entries(cost).some(([resource, amount]) => Number(resources[resource] ?? 0) < amount);
  const constructionFull = buildings.filter(b => b.status === 'building' || b.status === 'upgrading').length >= (premium ? 3 : 2);
  const firstCycle = quoteFoundry({ level: 1, recipe: 'standard_alloy', mode: 'standard', link: 'none', cycles: 1, partsMultiplier });
  return <>
    <div className="productionFirstSteps">
      <div><strong>Построй литейный цех</strong>
        <span className="productionBatchPreview">
          {Object.entries(cost).map(([resource, amount]) => <GameAmount resource={resource} key={resource}>{number(amount)}</GameAmount>)}
          <span><GameIcon name="clock" size={14} />{duration(buildTimeSec('foundry', 1, premium))}</span>
        </span>
        <ResourceShortage cost={cost} resources={resources} />
      </div>
      <div><strong>Первая плавка без скидок</strong><BatchPreview quote={firstCycle} /></div>
    </div>
    <p className="productionHint">Поставь цех рядом с шахтой или электростанцией, чтобы тратить меньше руды или энергии.</p>
    {(constructionFull || (missingMaterials && onRefresh)) && <div className="productionStatus">
      {constructionFull && <p>Очередь строительства заполнена. Дождись окончания одной из работ.</p>}
      {onRefresh && <button type="button" className="miniButton" disabled={busy} onClick={onRefresh}>{constructionFull ? 'Проверить готовность' : 'Обновить запасы'}</button>}
    </div>}
    <button type="button" className="action productionStart" disabled={busy} onClick={onBuild}>Выбрать место для цеха</button>
  </>;
}

export function ProductionPanel(props: Props) {
  const panelId = useId();
  const foundries = props.buildings.filter((building) => building.type === 'foundry');
  const [selectedId, setSelectedId] = useState(props.selectedBuildingId ?? '');
  const [recipe, setRecipe] = useState<FoundryRecipeKey>(props.selectedRecipe ?? 'standard_alloy');
  const [mode, setMode] = useState<FoundryMode>('standard');
  const [link, setLink] = useState<FoundryLink>('none');
  const [cycles, setCycles] = useState(1);
  const [now, setNow] = useState(() => Date.now());
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState('');
  const submittingRef = useRef(false);
  const recipePickerRef = useRef<HTMLDetailsElement>(null);
  const recipeSummaryRef = useRef<HTMLElement>(null);
  const queueHeadingRef = useRef<HTMLHeadingElement>(null);
  const workshopRef = useRef<HTMLDivElement>(null);
  const orderRef = useRef<HTMLDivElement>(null);
  const readyRef = useRef<HTMLDivElement>(null);
  const selected = foundries.find((building) => building.id === selectedId)
    ?? foundries.find((building) => building.status === 'active') ?? foundries[0];
  const requestedFoundryId = foundries.find((building) => building.id === props.selectedBuildingId)?.id;
  const queueFocusId = foundries.find(building => building.id === props.queueFocus?.buildingId)?.id;
  const requestedRecipeUnlocked = props.selectedRecipe === 'standard_alloy' || (props.recipesEnabled !== false && Boolean(props.unlockedRecipes?.includes(props.selectedRecipe ?? '')));

  useEffect(() => {
    if (requestedFoundryId) {
      setSelectedId(requestedFoundryId);
      if (requestedFoundryId !== selected?.id) { setCycles(1); setLink('none'); setLocalError(''); }
    }
  }, [requestedFoundryId]);
  useEffect(() => {
    if (props.selectedRecipe && requestedRecipeUnlocked) setRecipe(props.selectedRecipe);
  }, [props.selectedRecipe, requestedRecipeUnlocked]);
  useEffect(() => {
    const request = props.queueFocus;
    if (!request) return;
    if (!queueFocusId) { props.onQueueFocused?.(request.requestId, false); return; }
    setSelectedId(queueFocusId);
    setLocalError('');
    if (selected?.id !== queueFocusId) return;
    const frame = window.requestAnimationFrame(() => {
      // The refresh that opened this workshop may already have collected its last job.
      const heading = queueHeadingRef.current ?? workshopRef.current;
      const found = Boolean(heading?.isConnected && heading.dataset.productionQueueBuilding === queueFocusId);
      if (found) {
        heading!.focus({ preventScroll: true });
        heading!.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      }
      props.onQueueFocused?.(request.requestId, found);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [props.queueFocus?.requestId, queueFocusId, selected?.id]);
  useEffect(() => {
    const intent = props.requestedLink;
    if (!intent) return;
    const foundry = props.buildings.find(building => building.id === intent.buildingId && building.type === 'foundry' && building.status === 'active');
    if (!foundry) return;
    setSelectedId(foundry.id);
    setRecipe('standard_alloy'); setMode('standard'); setCycles(intent.cycles ?? 1);
    setLink(availableFoundryLinks(foundry, props.buildings).includes(intent.link) ? intent.link : 'none');
    setLocalError('');
    // The map clears the previous intent before choosing again, so request numbers can repeat.
  }, [props.requestedLink]);
  const countdown = props.jobs.length > 0 || Boolean(selected && selected.status !== 'active');
  useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), countdown ? 1000 : 5000);
    return () => window.clearInterval(timer);
  }, [countdown]);

  const selectedJobs = props.jobs.filter((job) => job.building_id === selected?.id)
    .sort((a, b) => new Date(a.completes_at).getTime() - new Date(b.completes_at).getTime());
  const links = selected ? availableFoundryLinks(selected, props.buildings) : ['none' as const];
  const effectiveLink = links.includes(link) ? link : 'none';
  const selectedLevel = Math.max(1, Number(selected?.level ?? 1));
  const capacity = foundryQueueCapacity(selectedLevel);
  const freeSlots = Math.max(0, capacity - selectedJobs.length);
  const effectiveCycles = Math.min(cycles, Math.max(1, freeSlots));
  const unlockedRecipes = props.unlockedRecipes ?? ['standard_alloy'];
  const recipeUnlocked = (key: FoundryRecipeKey) => key === 'standard_alloy' || (props.recipesEnabled !== false && unlockedRecipes.includes(key));
  const effectiveRecipe = recipeUnlocked(recipe) ? recipe : 'standard_alloy';
  const selectedRecipe = FOUNDRY_RECIPES.find((item) => item.id === effectiveRecipe) ?? FOUNDRY_RECIPES[0];
  const quote = quoteFoundry({ level: selectedLevel, recipe: effectiveRecipe, mode, link: effectiveLink, cycles: effectiveCycles, partsMultiplier: props.partsMultiplier });
  const sustainability = productionSustainability({ cycleCost: { ore: quote.ore / effectiveCycles, energy: quote.energy / effectiveCycles },
    cycleSeconds: quote.cycleSeconds, resourceRates: props.resourceRates });
  const ore = Number(props.resources.ore ?? 0);
  const energy = Number(props.resources.energy ?? 0);
  const insufficient = ore < quote.ore || energy < quote.energy;
  const queueEnd = Math.max(now, ...selectedJobs.map((job) => new Date(job.completes_at).getTime()));
  const batchEnd = queueEnd + quote.seconds * 1000;
  const isActive = selected?.status === 'active';
  const constructionEnd = Date.parse(selected?.completes_at ?? '');
  const locked = props.busy || submitting;
  const readyJobs = selectedJobs.filter((job) => new Date(job.completes_at).getTime() <= now);
  const nextJob = selectedJobs[readyJobs.length];
  const queueOverview = foundryQueueOverview({ buildings: props.buildings, jobs: props.jobs, now,
    currentParts: props.resources.parts, partsCapacity: props.partsCapacity });
  const selectedQueue = queueOverview.workshops.find(workshop => workshop.id === selected?.id);
  const otherReadyId = queueOverview.readyBuildingIds.find(id => id !== selected?.id);
  const otherReady = foundries.find(building => building.id === otherReadyId);
  const availableWorkshop = (!isActive || freeSlots === 0) ? foundries
    .filter(building => building.id !== selected?.id && building.status === 'active')
    .map(building => ({ building, queue: queueOverview.workshops.find(workshop => workshop.id === building.id) }))
    .filter(item => item.queue && item.queue.freeSlots > 0)
    .sort((a, b) => b.queue!.freeSlots - a.queue!.freeSlots)[0] : undefined;
  const storage = queueOverview.storage;
  const warehouse = props.buildings.find(building => building.type === 'warehouse' && building.status === 'active')
    ?? props.buildings.find(building => building.type === 'warehouse');
  const storageBlocked = readyJobs.length > 0 && selectedQueue?.collectableCount === 0;
  const selectedCyclesOversized = storage && readyJobs.length > 0
    && readyJobs.every(job => Number(job.parts_reward) > storage.capacity);
  const canOpenSupplyForStorage = queueOverview.collectableCount !== null && queueOverview.collectableCount < queueOverview.readyCount
    && props.onSupplyProjects && props.supplyGoal && !props.supplyGoal.ready && !props.supplyGoal.completed
    && props.supplyGoal.requiredParts > 0 && Number(props.resources.parts ?? 0) > 0;
  const singleCycleOversized = !!storage && quote.cycleParts > storage.capacity;
  const foundryIds = new Set(foundries.map(foundry => foundry.id));
  const cityJobs = props.jobs.filter(job => foundryIds.has(job.building_id));
  const knownQueue = cityJobs.every(job => Number.isSafeInteger(Number(job.parts_reward))
    && Number(job.parts_reward) > 0 && Number.isFinite(Date.parse(job.completes_at)));
  const queuedParts = cityJobs.reduce((sum, job) => sum + Number(job.parts_reward), 0);
  const storageShortfall = storage ? Math.max(0, storage.storedParts + queuedParts + quote.parts - storage.capacity) : 0;
  // Keep the map's selected goal when a logistics project is also available.
  const supplyGoal = (props.onLabGoal || props.storyGoal) && props.goalFocus === 'research' ? undefined : props.supplyGoal;
  const contract = props.contractGoal && props.contractGoal.deadline > now ? props.contractGoal : undefined;
  const storyGoal = !props.onContracts && !supplyGoal ? props.storyGoal : undefined;
  const labCost = !props.onContracts && !storyGoal && !supplyGoal && props.onLabGoal ? BUILDINGS.research_lab.baseBuildCost : null;
  const goalCost = storyGoal?.cost ?? labCost;
  const forResearch = storyGoal?.kind === 'research';
  const goalParts = contract?.requiredParts ?? supplyGoal?.requiredParts ?? goalCost?.parts;
  const stockedParts = Math.floor(Number(props.resources.parts));
  const supplyPlan = goalParts !== undefined && knownQueue && Number.isSafeInteger(stockedParts) && stockedParts >= 0
    ? supplyProductionPlan({ requiredParts: goalParts, currentParts: stockedParts,
    queuedParts, cycleParts: quote.cycleParts, freeSlots }) : null;

  const goalOreGap = goalCost && supplyPlan
    ? Math.max(0, (goalCost.ore ?? 0) + supplyPlan.suggestedCycles * (quote.ore / effectiveCycles) - ore) : 0;
  const oreAfter = Math.floor(ore - quote.ore);
  const orderGap = Math.max(0, (goalCost?.ore ?? 0) - oreAfter);
  const showImpact = goalCost && !insufficient && !singleCycleOversized
    && Number.isSafeInteger(oreAfter) && Number.isFinite(energy);

  // Keep the recipe if possible, then maximize cycles without combining two supplier links.
  function affordableBatch() {
    const recipes = [selectedRecipe, ...FOUNDRY_RECIPES.filter(item => item !== selectedRecipe && recipeUnlocked(item.id))];
    for (const candidate of recipes) {
      let best = null;
      for (const nextMode of new Set<FoundryMode>([mode, 'standard', 'economy'])) {
        for (const nextLink of new Set([effectiveLink, ...links])) {
          const settings = { level: selectedLevel, recipe: candidate.id, mode: nextMode, link: nextLink, partsMultiplier: props.partsMultiplier };
          const unit = quoteFoundry({ ...settings, cycles: 1 });
          if (storage && unit.cycleParts > storage.capacity) continue;
          const count = Math.min(effectiveCycles, Math.floor(ore / unit.ore), Math.floor(energy / unit.energy));
          if (!Number.isInteger(count) || count < 1 || (best && best.count >= count)) continue;
          best = { recipe: candidate, mode: nextMode, link: nextLink, count, quote: quoteFoundry({ ...settings, cycles: count }) };
          if (count === effectiveCycles) return best;
        }
      }
      if (best) return best;
    }
    return null;
  }
  const alternative = isActive && freeSlots && (insufficient || singleCycleOversized) ? affordableBatch() : null;

  function clearFeedback() { setLocalError(''); props.onChangeSelection?.(); }
  function selectWorkshop(id: string) {
    setSelectedId(id); setCycles(1); setLink('none'); clearFeedback();
    props.onFoundryChange?.(id);
  }
  function openQueue() {
    queueHeadingRef.current?.focus({ preventScroll: true });
    queueHeadingRef.current?.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }
  function focusOrder() {
    orderRef.current?.focus({ preventScroll: true });
    orderRef.current?.scrollIntoView({ block: 'nearest', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }

  async function start() {
    if (!selected || !isActive || locked || submittingRef.current || insufficient || singleCycleOversized || !freeSlots) return;
    submittingRef.current = true;
    setSubmitting(true);
    setLocalError('');
    try {
      const accepted = await props.onStart({ buildingId: selected.id, recipe: effectiveRecipe, mode, link: effectiveLink, cycles: effectiveCycles });
      if (accepted) setCycles(1);
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : 'Не удалось запустить плавку. Попробуй ещё раз.');
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  return <section className="card productionPanel" aria-labelledby={`${panelId}-title`}>
    <div className="cardTitleRow">
      <h2 id={`${panelId}-title`}><GameIcon name="foundry" size={22} /> Производство</h2>
      {foundries.length > 1 && <span className="productionBadge">{foundries.length} {inflect(foundries.length, 'цех', 'цеха', 'цехов')}</span>}
    </div>
    {props.onContracts && <div className="productionSupplyHeading" data-contract-preparation>
      <GameIcon name="contracts" size={20} />
      <div><strong>{contract ? 'Поставка деталей' : 'Заказ больше недоступен'}</strong>
        {contract && <small>За всю партию {number(contract.credits)} кредитов · осталось {duration((contract.deadline - now) / 1000)}</small>}
      </div>
      <button type="button" className="miniButton" disabled={locked} onClick={props.onContracts}>К контрактам</button>
    </div>}
    {supplyPlan && <div className="productionSupplyGoal" data-production-supply-goal={supplyGoal ? true : undefined} data-production-lab-goal={labCost ? true : undefined}>
      {goalCost && <div className="productionSupplyHeading" data-story-goal={storyGoal?.kind}>
        <GameIcon name={storyGoal && !forResearch ? 'build' : 'research'} size={20} />
        <div><strong>{storyGoal?.name ?? BUILDINGS.research_lab.name}</strong><small>{props.returnToPlan ? 'Без новых поставок' : forResearch
          ? `На исследование оставь ${goalCost.credits} кредитов.`
          : `На стройку оставь ${goalCost.ore} руды и ${goalCost.credits} кредитов.`}</small></div>
        <button type="button" className="miniButton" disabled={locked} onClick={storyGoal ? props.onStoryGoal : props.onLabGoal}>{props.returnToPlan ? 'К плану' : 'К цели на карте'}</button>
      </div>}
      {supplyGoal && <div className="productionSupplyHeading"><GameIcon name="target" size={20} /><div><strong>{supplyGoal.name}</strong><small>{supplyGoal.stageName}</small></div>{props.onSupplyProjects && <button type="button" className="miniButton" disabled={locked} onClick={props.onSupplyProjects}>К поставкам</button>}</div>}
      {supplyGoal?.completed ? <p>Проект завершён.</p>
        : supplyGoal?.ready ? <p>Награда за поставку готова.</p>
          : supplyPlan.requiredParts === 0 ? <p>Детали доставлены. Проверь руду и энергию.</p> : <>
            <div className="productionSupplyNumbers"><span>{contract ? 'Для контракта' : forResearch ? 'Для исследования' : goalCost ? 'Для стройки' : 'Для поставки'} <GameAmount resource="parts">{number(supplyPlan.requiredParts)}</GameAmount></span><span>На складе <GameAmount resource="parts">{number(supplyPlan.stockParts)}</GameAmount></span><span>В очередях <GameAmount resource="parts">{number(supplyPlan.queuedParts)}</GameAmount></span><strong>Не хватает <GameAmount resource="parts">{number(supplyPlan.missingParts)}</GameAmount></strong></div>
            {supplyPlan.missingParts === 0 ? <p>{supplyPlan.stockParts >= supplyPlan.requiredParts ? 'Деталей на складе хватает.' : 'Хватит после выдачи всех очередей. Проверь место на складе.'}</p>
              : !selected || !isActive ? <p>Для расчёта нужен работающий цех.</p>
                : !freeSlots ? <p>Для новой партии нужно место в очереди.</p>
                  : <><button type="button" className="miniButton productionSupplyApply" disabled={locked || supplyPlan.suggestedCycles <= 0} onClick={() => { setCycles(supplyPlan.suggestedCycles); clearFeedback(); focusOrder(); }}>Подставить {cycleCount(supplyPlan.suggestedCycles)} · <GameAmount resource="parts">{number(supplyPlan.batchParts)}</GameAmount></button>
                    {supplyPlan.remainingAfterBatch > 0 ? <p>После партии останется произвести {number(supplyPlan.remainingAfterBatch)} деталей.</p> : supplyPlan.surplusParts > 0 && <p>{forResearch ? 'После запуска исследования' : goalCost ? 'После стройки' : 'Сверх поставки'} останется {number(supplyPlan.surplusParts)} {partsLabel(supplyPlan.surplusParts)}.</p>}</>}
          </>}
      {goalOreGap > 0 && isActive && supplyPlan.suggestedCycles > 0 && <p>На предложенную партию{forResearch ? '' : ' и стройку'} нужно ещё {number(goalOreGap)} руды.
        {storage && queuedParts + supplyPlan.batchParts <= storage.freeParts && Number.isFinite(props.resourceRates?.ore)
          && Number(props.resourceRates?.ore) > 0 && <> При текущей добыче это около {duration(goalOreGap * 3600 / Number(props.resourceRates?.ore))}</>}</p>}
    </div>}

    {!selected ? <FirstFoundry {...props} /> : <>
      <div className="productionWorkshopRow" ref={workshopRef} tabIndex={-1} data-production-queue-building={selectedJobs.length === 0 ? selected.id : undefined}>
      {foundries.length === 1 ? <div className="productionSingleWorkshop">
        <strong>Литейный цех</strong>
        <span>{selected.x + 1}:{selected.y + 1}{selected.level > 0 && ` · ур. ${selected.level}`}</span>
      </div> : <label className="productionSelect" htmlFor={`${panelId}-foundry`}>Литейный цех
        <select id={`${panelId}-foundry`} value={selected.id} disabled={locked} onChange={(event) => {
          selectWorkshop(event.target.value);
        }}>
          {foundries.map((building) => {
            const workshop = queueOverview.workshops.find(item => item.id === building.id);
            return <option key={building.id} value={building.id}>
              Цех ({building.x + 1}, {building.y + 1}){building.level > 0 && ` · ур. ${building.level}`}{building.status === 'active' ? '' : building.status === 'upgrading' ? ' · улучшается' : ' · строится'} · {workshop?.readyCount ? `готово ${workshop.readyCount}` : `очередь ${workshop?.occupied ?? 0}/${workshop?.capacity ?? 0}`}
            </option>;
          })}
        </select>
      </label>}
      {props.onSelectBuilding && <button type="button" className="miniButton" disabled={locked} onClick={() => props.onSelectBuilding?.(selected.id)}><GameIcon name="map" size={14} /> На карте</button>}</div>

      {queueOverview.readyCount > 0 && <div ref={readyRef} tabIndex={-1} className="productionReadySummary" data-production-ready-summary>
        <div><strong>Готово <GameAmount resource="parts">{number(queueOverview.readyParts)}</GameAmount> · {cycleCount(queueOverview.readyCount)}</strong></div>
        {queueOverview.collectableCount === null ? <p>Проверь, сколько деталей примет склад.</p>
          : queueOverview.collectableCount === 0 && storage ? <p className="productionBlocked">
            {storage.nextFit ? <>Для выдачи потрать ещё <GameAmount resource="parts">{number(storage.nextFit.partsToSpend)}</GameAmount> из запаса или расширь склад.</>
              : <>Лимит склада <GameAmount resource="parts">{number(storage.capacity)}</GameAmount>. Для выдачи нужен лимит от <GameAmount resource="parts">{number(storage.minimumOversizedParts!)}</GameAmount>.</>}
          </p>
          : queueOverview.collectableCount < queueOverview.readyCount && <p>На склад поместится {queueOverview.collectableCount} из {queueOverview.readyCount} циклов. Остальные подождут в цехах.</p>}
        <div className="productionReadyActions">
          {props.onRefresh && queueOverview.collectableCount !== 0 && <button type="button" className="miniButton productionCollect" disabled={locked} onClick={props.onRefresh}>
            {queueOverview.collectableParts === null ? 'Проверить выдачу' : <>Забрать {foundries.length > 1 ? 'из всех цехов' : 'на склад'} <GameAmount resource="parts">{number(queueOverview.collectableParts)}</GameAmount></>}
          </button>}
          {storage && storage.blockedCount > 0 && warehouse && props.onSelectBuilding && <button type="button" className="miniButton" disabled={locked} onClick={() => props.onSelectBuilding?.(warehouse.id)}>Проверить склад<GameIcon name="arrow" size={14} /></button>}
          {props.onRefresh && queueOverview.collectableCount === 0 && <button type="button" className="miniButton" disabled={locked} onClick={props.onRefresh}>Обновить запасы</button>}
          {otherReady && <button type="button" className="miniButton" disabled={locked} onClick={() => selectWorkshop(otherReady.id)}>К готовому цеху ({otherReady.x + 1}, {otherReady.y + 1})</button>}
          {canOpenSupplyForStorage && <button type="button" className="miniButton" disabled={locked} onClick={props.onSupplyProjects}>К поставкам деталей</button>}
        </div>
        {storage && storage.blockedCount > 0 && <details className="productionStorageRecovery" data-production-storage-recovery>
          <summary>Как освободить место<GameIcon name="arrow" size={14} /></summary>
          <dl><div><dt>Детали на складе</dt><dd>{number(storage.storedParts)}</dd></div><div><dt>Доступный лимит запаса</dt><dd>{number(storage.capacity)}</dd></div><div><dt>Свободно сейчас</dt><dd>{number(storage.freeParts)}</dd></div></dl>
          {storage.nextFit && <p>{queueOverview.collectableCount! > 0 ? 'После выдачи для следующего цикла' : 'Для первого подходящего цикла'} на <GameAmount resource="parts">{number(storage.nextFit.parts)}</GameAmount> освободи ещё <GameAmount resource="parts">{number(storage.nextFit.partsToSpend)}</GameAmount>.</p>}
          {storage.oversizedCount > 0 && <p>Циклов больше лимита · {storage.oversizedCount}. Для самого маленького нужен склад минимум на <GameAmount resource="parts">{number(storage.minimumOversizedParts!)}</GameAmount>.</p>}
          <p>Склад принимает циклы целиком. Место освобождается, когда ты тратишь детали или покупатель забирает их с рынка. Резерв на продажу входит в лимит.</p>
        </details>}
      </div>}
      {selectedJobs.length > 0 && <div className={`productionQueueStatus ${freeSlots === 0 ? 'isFull' : ''}`}>
        <div><strong>{freeSlots ? 'В очереди' : 'Очередь заполнена'} · {selectedJobs.length} / {capacity}</strong>
          {nextJob && <span>До конца цикла · {duration((Date.parse(nextJob.completes_at) - now) / 1000)}</span>}
          {!freeSlots && <span>Место появится после выдачи деталей.</span>}
        </div>
        {freeSlots > 0 && isActive && <button type="button" className="miniButton" onClick={openQueue}>К очереди</button>}
      </div>}
      {availableWorkshop && <div className="productionAvailableWorkshop" data-production-workshop-shortcut>
        <button type="button" className="miniButton" disabled={locked} onClick={() => selectWorkshop(availableWorkshop.building.id)}>К свободному цеху ({availableWorkshop.building.x + 1}, {availableWorkshop.building.y + 1}) · {availableWorkshop.queue!.freeSlots} {availableWorkshop.queue!.freeSlots === 1 ? 'место' : availableWorkshop.queue!.freeSlots < 5 ? 'места' : 'мест'}<GameIcon name="arrow" size={14} /></button>
      </div>}

      {!isActive && <div className="notice productionStatus">
        <strong>{selected.status === 'upgrading' ? 'Цех улучшается' : 'Цех строится'}</strong>
        {constructionEnd > now ? <span className="productionCountdown"><GameIcon name="clock" size={16} />До готовности цеха · {duration((constructionEnd - now) / 1000)}</span>
          : <p>{Number.isFinite(constructionEnd) ? 'Время вышло. Проверь готовность цеха.' : 'Новые плавки доступны после окончания работ.'}</p>}
        {selectedJobs.length > 0 && <p>Текущие плавки продолжаются.</p>}
        {props.onRefresh && !(constructionEnd > now) && <button type="button" className="miniButton" disabled={locked} onClick={props.onRefresh}>Проверить готовность</button>}
      </div>}

      {isActive && freeSlots > 0 && <>
        <fieldset className="productionField" disabled={locked}>
          <legend>Рецепт</legend>
          {props.recipesEnabled === false && <p className="notice productionStatus" role="status">Новые рецепты временно недоступны. Стандартный сплав работает.</p>}
          <details className="productionRecipePicker" ref={recipePickerRef}>
            <summary ref={recipeSummaryRef}>
              <GameIcon name="foundry" size={30} />
              <span className="productionRecipeSummaryBody"><strong>{selectedRecipe.name}</strong><small><GameAmount resource="parts">{number(quote.cycleParts)}</GameAmount> за цикл <span>·</span><GameIcon name="clock" size={13} />{duration(quote.cycleSeconds)}</small></span>
              <span className="productionRecipeChange">Сменить<GameIcon name="arrow" size={13} /></span>
            </summary>
          <div className="productionRecipes">
            {FOUNDRY_RECIPES.map((item) => {
              const unlocked = recipeUnlocked(item.id);
              const recipeQuote = quoteFoundry({ level: selectedLevel, recipe: item.id, mode, link: effectiveLink, cycles: 1, partsMultiplier: props.partsMultiplier });
              return <div key={item.id} className={`productionRecipe ${effectiveRecipe === item.id ? 'isSelected' : ''} ${!unlocked ? 'isLocked' : ''}`}>
                <label className="productionRecipeChoice">
                  <input type="radio" name={`${panelId}-recipe`} value={item.id} checked={effectiveRecipe === item.id} disabled={!unlocked} onChange={() => {
                    setRecipe(item.id); clearFeedback();
                    if (recipePickerRef.current) recipePickerRef.current.open = false;
                    recipeSummaryRef.current?.focus({ preventScroll: true });
                  }} />
                  <span className="productionRecipeBody">
                    <span className="productionRecipeHeading"><strong>{item.name}</strong>{!unlocked && <small>Закрыт</small>}</span>
                    <span className="productionRecipeHint">{RECIPE_HINT[item.id]}</span>
                    <span className="productionRecipeCost"><GameAmount resource="ore">{number(recipeQuote.ore)}</GameAmount> · <GameAmount resource="energy">{number(recipeQuote.energy)}</GameAmount> → <GameAmount resource="parts">{number(recipeQuote.parts)}</GameAmount> деталей · {duration(recipeQuote.seconds)}</span>
                  </span>
                </label>
                {!unlocked && item.requiredResearch && props.recipesEnabled !== false && <div className="productionRecipeUnlock">
                  <span>Нужно исследование «{RECIPE_RESEARCH_NAME[item.requiredResearch] ?? item.requiredResearch}».</span>
                  {props.onResearch && <button type="button" className="miniButton" onClick={() => props.onResearch?.(item.requiredResearch!)}>К исследованию</button>}
                </div>}
              </div>;
            })}
          </div>
          </details>
        </fieldset>

        <details className="productionSettings">
          <summary><GameIcon name="settings" size={18} /><span><strong>Режим и связи</strong><small>{FOUNDRY_MODES.find((item) => item.id === mode)?.name} · {LINK_LABEL[effectiveLink]}</small></span><GameIcon name="arrow" size={14} /></summary>
        <fieldset className="productionField" disabled={locked}>
          <legend>Режим плавки</legend>
          <div className="productionModes">
            {FOUNDRY_MODES.map((item) => {
              const modeQuote = quoteFoundry({ level: selectedLevel, recipe: effectiveRecipe, mode: item.id, link: effectiveLink, cycles: 1, partsMultiplier: props.partsMultiplier });
              return <label key={item.id} className={`productionMode ${mode === item.id ? 'isSelected' : ''}`}>
                <input type="radio" name={`${panelId}-mode`} value={item.id} checked={mode === item.id} onChange={() => { setMode(item.id); clearFeedback(); }} />
                <strong>{item.name}</strong><span><GameAmount resource="energy">{number(modeQuote.energy)}</GameAmount></span><small>{duration(modeQuote.cycleSeconds)}</small>
              </label>;
            })}
          </div>
          <p className="productionHint">{FOUNDRY_MODES.find((item) => item.id === mode)?.description}</p>
        </fieldset>

        <fieldset className="productionField" disabled={locked}>
          <legend>Связь с соседним зданием</legend>
          <div className="productionLinks">
            {links.map((availableLink) => <label key={availableLink} className={`productionLink ${effectiveLink === availableLink ? 'isSelected' : ''}`}>
              <input type="radio" name={`${panelId}-link`} value={availableLink} checked={effectiveLink === availableLink} onChange={() => { setLink(availableLink); clearFeedback(); }} />
              {availableLink !== 'none' && <><GameIcon name={availableLink} size={13} /> </>}{LINK_LABEL[availableLink]}
            </label>)}
          </div>
          <p className="productionHint">{links.length === 1
            ? 'Поставь работающую шахту или электростанцию на соседнюю клетку по стороне. Перестановка бесплатная.'
            : 'Выбери одну связь. Скидка применяется к новым плавкам.'}</p>
        </fieldset>
        </details>

        <div className="productionCycles">
          <div><strong id={`${panelId}-cycles`}>Циклов подряд</strong><span>Свободно в очереди: {freeSlots} из {capacity}</span></div>
          <div className="productionStepper" role="group" aria-labelledby={`${panelId}-cycles`}>
            <button type="button" aria-label="Уменьшить число циклов" disabled={locked || effectiveCycles <= 1} onClick={() => { setCycles(effectiveCycles - 1); clearFeedback(); }}>−</button>
            <output aria-live="polite" aria-label="Число циклов">{effectiveCycles}</output>
            <button type="button" aria-label="Увеличить число циклов" disabled={locked || effectiveCycles >= freeSlots} onClick={() => { setCycles(effectiveCycles + 1); clearFeedback(); }}>+</button>
          </div>
        </div>

        <div className="productionOrder" ref={orderRef} tabIndex={-1} aria-label="Расчёт партии">
          <div className="productionQuote" aria-live="polite">
            <div><span>Потратишь сразу</span><strong className="productionIngredients">
              <span><GameAmount resource="ore" size={19}>{number(quote.ore)}</GameAmount> руды</span>
              <span><GameAmount resource="energy" size={19}>{number(quote.energy)}</GameAmount> энергии</span>
            </strong></div>
            <span className="productionArrow" aria-hidden="true"><GameIcon name="arrow" size={16} /></span>
            <div><span>Получишь</span><strong><GameAmount resource="parts" size={25}>{number(quote.parts)}</GameAmount> <small>{partsLabel(quote.parts)}</small></strong></div>
          </div>
          <p className="productionTiming"><GameIcon name="clock" size={16} /><span><strong>{duration(quote.seconds)} работы</strong>
            {Number.isFinite(batchEnd) && <small>Готовность ≈ {finishTime(batchEnd, now)}{queueEnd > now ? ' с учётом очереди' : ''}</small>}</span></p>
          {contract && batchEnd >= contract.deadline && <p role="status" className="productionStorage isBlocked">
            К концу заказа эта партия ещё не будет готова. Проверь число циклов и очередь.
          </p>}
          {showImpact && supplyPlan && <p className="productionImpact" aria-live="polite">
            <strong>{storyGoal?.name ?? BUILDINGS.research_lab.name}</strong>
            После запуска останется {number(oreAfter)} руды. {orderGap > 0 && <em>На стройку не хватит {number(orderGap)} руды. </em>}
            {partsImpact(supplyPlan, storage, cityJobs, effectiveCycles, quote.parts)}
          </p>}
        </div>
        {singleCycleOversized ? <div className="productionStorage productionCycleLimit isBlocked" data-production-single-cycle-warning>
          <p>За цикл <GameAmount resource="parts">{number(quote.cycleParts)}</GameAmount>, лимит склада <GameAmount resource="parts">{number(storage.capacity)}</GameAmount>. Даже один цикл не поместится.</p>
          <p>Чтобы запустить плавку, увеличь склад{props.onSales ? ' или освободи резерв в разделе «Мои продажи»' : ''}.</p>
          {props.onSales && <button type="button" className="miniButton" disabled={locked} onClick={props.onSales}>Мои продажи<GameIcon name="arrow" size={14} /></button>}
          {warehouse && props.onSelectBuilding && <button type="button" className="miniButton" disabled={locked} onClick={() => props.onSelectBuilding?.(warehouse.id)}>Проверить склад<GameIcon name="arrow" size={14} /></button>}
        </div> : storageShortfall > 0 && <p className="productionStorage isBlocked">С учётом всех очередей на складе не хватает места на <GameAmount resource="parts">{number(storageShortfall)}</GameAmount> {partsLabel(storageShortfall)}. Лишние циклы подождут в цехах.</p>}
        {insufficient && <div role="status" className="productionShortage">
          <ResourceShortage cost={{ ore: quote.ore, energy: quote.energy }} resources={props.resources} />
          {!alternative && props.onRefresh && <button type="button" className="miniButton" disabled={locked} onClick={props.onRefresh}>Обновить запасы</button>}
        </div>}
        {alternative && <div className="productionAlternative">
          <strong>Доступно · {cycleCount(alternative.count)}</strong>
          <small>{alternative.recipe.name} · {FOUNDRY_MODES.find(item => item.id === alternative.mode)?.name} · {LINK_LABEL[alternative.link]}</small>
          <BatchPreview quote={alternative.quote} />
          <button type="button" className="miniButton" disabled={locked} onClick={() => {
            setRecipe(alternative.recipe.id); setMode(alternative.mode); setLink(alternative.link);
            setCycles(alternative.count); clearFeedback(); focusOrder();
          }}>Подставить вариант</button>
        </div>}
        <button type="button" className="action productionStart" disabled={locked || insufficient || singleCycleOversized} onClick={() => void start()}>
          {submitting ? 'Запускаем…' : `${selectedJobs.length > 0 ? 'Добавить в очередь' : 'Запустить плавку'} · ${cycleCount(effectiveCycles)}`}
        </button>
        {props.busy && !submitting && <p className="productionHint" role="status">Дождись завершения действия.</p>}
      </>}

      {props.feedback}
      {localError && <div className="notice error actionFeedback" role="alert">{localError}</div>}

      {selectedJobs.length > 0 && <div className="productionQueue">
        <div className="productionQueueHeading"><h3 ref={queueHeadingRef} tabIndex={-1} data-production-queue-building={selected?.id}>Очередь этого цеха</h3><span>{selectedJobs.length} / {capacity}</span></div>
          {storageBlocked && <p className="productionStorage isBlocked" role="status">{selectedCyclesOversized
            ? 'Даже пустой склад не вместит цикл. Проверь лимит и резерв продаж.'
            : 'Мало места на складе. Потрать детали или дождись их продажи.'}</p>}
          {readyJobs.length > 0 && <button type="button" className="miniButton productionRefresh" onClick={() => {
            readyRef.current?.focus({ preventScroll: true });
            readyRef.current?.scrollIntoView({ block: 'nearest' });
          }}>{storageBlocked ? 'К расчёту места на складе' : 'К выдаче деталей'}</button>}
          <ol className="productionJobs">
            {selectedJobs.map((job, index) => {
              const startAt = new Date(job.started_at).getTime();
              const endAt = new Date(job.completes_at).getTime();
              const ready = endAt <= now;
              const queued = !ready && startAt > now;
              const progress = Math.max(0, Math.min(100, (now - startAt) / Math.max(1, endAt - startAt) * 100));
              const jobRecipe = FOUNDRY_RECIPES.find((item) => item.id === job.recipe_key) ?? FOUNDRY_RECIPES[0];
              return <li key={job.id} className={`productionJob ${ready ? 'isReady' : queued ? 'isQueued' : 'isRunning'}`}>
                <div className="productionJobTop"><strong>{index + 1}. <GameAmount resource="parts">{number(Number(job.parts_reward))}</GameAmount> {partsLabel(Number(job.parts_reward))}</strong><span>{ready ? 'Готово' : queued ? 'В очереди' : 'Плавка'}</span></div>
                <div className="productionJobRecipe">{jobRecipe.name}</div>
                <div className="productionJobBottom"><span><GameAmount resource="ore">{number(Number(job.ore_spent))}</GameAmount> · <GameAmount resource="energy">{number(Number(job.energy_spent))}</GameAmount></span><span>{ready ? 'Ожидает выдачи' : queued ? `Старт в ${finishTime(startAt, now)}` : `Ещё ${duration((endAt - now) / 1000)}`}</span></div>
                {!queued && !ready && <div className="productionProgress" role="progressbar" aria-label={`Плавка ${index + 1}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.floor(progress)}><i style={{ width: `${progress}%` }} /></div>}
              </li>;
            })}
          </ol>
      </div>}
    </>}
    {isActive && freeSlots > 0 && sustainability && <details className="productionSustainability">
      <summary><GameIcon name="foundry" size={18} /><span><strong>Добыча и расход в час</strong><small>{sustainability.every(row => row.sustainable) ? 'Добыча покрывает расход этого цеха' : 'Для непрерывной работы нужны запасы'}</small></span><GameIcon name="arrow" size={14} /></summary>
      <p>Ориентир для непрерывной работы цеха ({selected.x + 1}, {selected.y + 1}) с выбранными рецептом, режимом и связью. Паузы между партиями нормальны.</p>
      <div className="productionSupplyComparison">{sustainability.map(row => <div key={row.resource} className="productionSupplyComparisonRow" data-production-supply={row.resource}>
        <strong><GameIcon name={row.resource} size={17} />{row.resource === 'ore' ? 'Руда' : 'Энергия'}</strong>
        <span>Расход цеха <GameAmount resource={row.resource}>{row.requiredPerHour.toLocaleString('ru-RU', { maximumFractionDigits: 1 })}/ч</GameAmount></span>
        <span>Добыча города <GameAmount resource={row.resource}>{row.passivePerHour.toLocaleString('ru-RU', { maximumFractionDigits: 1 })}/ч</GameAmount></span>
        <small>{row.passivePerHour === 0 ? 'Пассивная добыча этого ресурса сейчас не работает.' : row.sustainable ? 'Доход покрывает этот расход при свободном складе.' : `Добыча покрывает ${Math.floor(row.coverage * 100)}% расхода. При нехватке запаса полезно развивать ${row.resource === 'ore' ? 'шахты' : 'энергетику'}, прежде чем ускорять цех.`}</small>
      </div>)}</div>
      <p>Это сравнение темпов при свободном складе, а не срок готовности. Другие расходы города не учтены. Текущие запасы, предоплата партии и уже оплаченная очередь показаны отдельно.</p>
    </details>}
    <MechanicGuide title="Как работает плавка" steps={[
      'Выбери рецепт, режим и число циклов. До запуска можно менять настройки бесплатно.',
      'При запуске вся партия оплачивается сразу. Циклы идут по очереди даже при закрытой игре. Настройки уже оплаченных циклов сохраняются.',
      'При обновлении игры склад принимает готовые циклы целиком. Если места мало, детали ждут в цехе.',
    ]} />
  </section>;
}
