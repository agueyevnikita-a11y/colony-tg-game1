'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { GameAmount, GameIcon } from '@/components/GameIcon';
import { BuildingArt } from '@/components/BuildingArt';
import { FlightBudget, QuestCreditOffers } from '@/components/FlightBudget';
import { SignalJournal } from '@/components/SignalJournal';
import { signalPlan, type FlightProgress } from '@/lib/game/signal-plan';
import { collectableFoundryJobs } from '@/lib/game/foundry';
import { creditSource } from '@/lib/game/construction';
import { BUILDINGS, HQ_UPGRADES } from '@/lib/game/config';
import { durationText } from '@/lib/game/format';
import type { ResearchConfig } from '@/lib/game/research';
import { buildResearchPlan } from '@/lib/game/research-plan';
import { TUTORIAL_STEPS } from '@/lib/game/tutorial';
import { goalBudget, type GoalCost } from '@/lib/game/goal-budget';
import { labWaitSeconds, type LabOrder } from '@/lib/game/lab-budget';
import type { SupplyProjectState } from '@/lib/game/supply-projects';
import '@/app/onboarding.css';
import '@/app/colony-guide.css';

type Props = {
  tutorial: any;
  buildings: any[];
  busy: boolean;
  onAction: (action: string) => void;
  onClaim: () => Promise<void>;
  onRefresh: () => void;
  research?: {
    catalog: ResearchConfig[];
    completed: string[];
    active: { research_key: string; completes_at: string } | null;
    labLevel: number;
    labStatus: string;
  };
  plannedResearchKey?: string | null;
  colonyName?: string;
  journalRef?: React.Ref<HTMLDetailsElement>;
  onPlanChange?: (key: string) => void;
  focus?: 'research' | 'supplies';
  onFocusChange?: (focus: 'research' | 'supplies') => void;
  development?: FlightProgress & {
    resources: Record<string, unknown>; oreRate?: number; scienceRate?: number; caps?: Record<string, unknown>; escrow?: Record<string, unknown>;
    jobs?: readonly { id: string; building_id: string; parts_reward: number | string; completes_at: string }[];
    firstShift?: 'planning' | 'upgrading' | 'open';
    supplyGoal?: SupplyProjectState | null; supplyUnlocked?: boolean; allSupplied?: boolean;
    marketEnabled?: boolean;
    questCredits?: readonly { period: 'daily' | 'weekly'; credits: number }[];
    labBatch?: LabOrder | null; storyBatch?: LabOrder | null; offlineCapHours?: number;
  };
};

function Amounts({ value, showLabel }: { value: GoalCost; showLabel?: boolean }) {
  return <>{Object.entries(value).map(([resource, value]) => <GameAmount key={resource} resource={resource} showLabel={showLabel}>{Number(value).toLocaleString('ru-RU')}</GameAmount>)}</>;
}
function preparationAction(buildings: readonly { type: string; status?: string }[], types: readonly string[]) {
  const sources = buildings.filter(building => types.includes(building.type));
  const source = sources.find(building => building.status === 'active') ?? sources[0];
  return source ? `building:${source.type}` : 'build';
}
function GoalNeeds({ budget, partial, onAction, buildings, storageResearch, labBatch }: {
  labBatch?: LabOrder | null;
  budget: ReturnType<typeof goalBudget>; partial?: boolean; onAction: (action: string) => void;
  buildings: readonly { type: string; status?: string }[]; storageResearch?: ResearchConfig;
}) {
  const missing = Object.keys(budget.missing).length > 0;
  const limits = budget.storageLimits;
  const expandStorage = limits.some(limit => limit.required > limit.capacity);
  const reservedStorage = limits.some(limit => limit.reserved > 0);
  const warehouseAction = preparationAction(buildings, ['warehouse']);
  return <div className="colonyGoalBudget">
    <div><span>{partial ? 'Осталось доставить' : 'Стоимость'}</span><strong><Amounts value={budget.cost} /></strong></div>
    {missing && <div className="colonyGoalMissing"><span>Не хватает</span><strong><Amounts value={budget.missing} /></strong></div>}
    {limits.length > 0 && <div className="colonyGoalCapacity" data-goal-storage>
      <strong><GameIcon name="warehouse" size={18} />{expandStorage ? 'Цель пока не помещается на складе' : 'Резерв продаж ограничивает запас'}</strong>
      <div className="colonyGoalCapacityGap"><span>Не хватает вместимости</span><strong><Amounts value={budget.capacityMissing} /></strong></div>
      <div className="colonyGoalPreparation">
        {expandStorage && <button type="button" className="miniButton" onClick={() => onAction(warehouseAction)}>{warehouseAction === 'build' ? 'Найти склад в постройках' : 'Проверить склад'}<GameIcon name="arrow" size={14} /></button>}
        {reservedStorage && <button type="button" className="miniButton" onClick={() => onAction('market')}>К рынку<GameIcon name="arrow" size={14} /></button>}
      </div>
      <details className="colonyGoalCapacityDetails"><summary>Как увеличить запас<GameIcon name="arrow" size={14} /></summary>
        {limits.map(limit => <div className="colonyGoalCapacityRow" key={limit.resource}>
          <GameIcon name={limit.resource} size={18} />
          <dl><div><dt>Нужно для шага</dt><dd><GameAmount resource={limit.resource}>{limit.required.toLocaleString('ru-RU')}</GameAmount></dd></div>
            <div><dt>Вместимость</dt><dd>{limit.capacity.toLocaleString('ru-RU')}</dd></div>
            {limit.reserved > 0 && <div><dt>Занято продажами</dt><dd>{limit.reserved.toLocaleString('ru-RU')}</dd></div>}
            <div><dt>Доступный лимит запаса</dt><dd>{limit.usableCapacity.toLocaleString('ru-RU')}</dd></div>
          </dl>
        </div>)}
        <p>{expandStorage ? 'Расширь склад или сравни другие способы увеличить вместимость. Ожидание добычи само по себе лимит не изменит.' : 'Полной вместимости хватает, но часть занята выставленными на продажу ресурсами.'}</p>
        {reservedStorage && <p>На рынке открой «Мои продажи». Выставленные ресурсы занимают место на складе до продажи.</p>}
        {expandStorage && storageResearch && <><p>«{storageResearch.name}»: {storageResearch.effectText}. Проверь, достаточно ли этого для цели.</p><button type="button" className="miniButton" onClick={() => onAction(`research:${storageResearch.key}`)}>Сравнить технологию хранения<GameIcon name="arrow" size={14} /></button></>}
      </details>
    </div>}
    {missing && <details className="colonyGoalResources"><summary>Где взять ресурсы<GameIcon name="arrow" size={14} /></summary>
    {(budget.missing.parts ?? 0) > 0 && <div className="colonyGoalProduction">
      {budget.queuedParts > 0 && <p>В оплаченных очередях: <GameAmount resource="parts">{budget.queuedParts.toLocaleString('ru-RU')}</GameAmount>. Это будущие детали; выдача требует свободного места.</p>}
      <p>{budget.partsToProduce > 0 ? <>Дополнительно произвести: <GameAmount resource="parts">{budget.partsToProduce.toLocaleString('ru-RU')}</GameAmount>.</> : 'Оплаченные циклы покрывают нехватку деталей. Новую партию для этой цели запускать не нужно.'}</p>
      <button type="button" className="miniButton" onClick={() => onAction(labBatch && budget.partsToProduce > 0 ? 'lab_batch' : 'production')}>{budget.partsToProduce > 0 ? 'Рассчитать производство' : 'Проверить оплаченные циклы'}<GameIcon name="arrow" size={14} /></button>
    </div>}
    {(budget.missing.credits ?? 0) > 0 && <button type="button" className="miniButton" onClick={() => onAction('contracts')}>Кредиты за контракты<GameIcon name="arrow" size={14} /></button>}
    {(budget.missing.ore ?? 0) > 0 || (budget.missing.energy ?? 0) > 0 ? <><p>Руда и энергия поступают от работающих добывающих зданий. Если сырья не хватает, развивай добычу; ускорение цеха само по себе сырья не добавит. Во время строительства или улучшения это здание не производит ресурсы.</p><div className="colonyGoalPreparation">
      {(budget.missing.ore ?? 0) > 0 && <button type="button" className="miniButton" onClick={() => onAction(preparationAction(buildings, ['mine', 'deep_mine']))}>Проверить добычу руды<GameIcon name="arrow" size={14} /></button>}
      {(budget.missing.energy ?? 0) > 0 && <button type="button" className="miniButton" onClick={() => onAction(preparationAction(buildings, ['solar', 'solar_array']))}>Проверить выработку энергии<GameIcon name="arrow" size={14} /></button>}
    </div></> : null}
    {(budget.missing.science ?? 0) > 0 && <><p>Наука производится работающими исследовательскими центрами. Проекты снабжения и экспедиции дают дополнительную науку по своим условиям. Склад не ограничивает науку.</p><button type="button" className="miniButton" onClick={() => onAction(preparationAction(buildings, ['research_lab']))}>Проверить источник науки<GameIcon name="arrow" size={14} /></button></>}
    </details>}
  </div>;
}

const FALLBACKS: Record<string, { action: string; label: string; why: string; hint: string; building?: string }> = {
  welcome: { action: 'city', label: 'Показать город', why: 'Стартовый резерв поможет запустить первое производство.', hint: 'Забери резерв, затем выберем место для литейного цеха.' },
  build_foundry: { action: 'build_foundry', label: 'Выбрать место', why: 'Детали нужны для улучшения базы. Цех превращает в них руду и энергию.', hint: 'Выбери свободную клетку, сравни связи с соседями и нажми «Построить здесь».', building: 'foundry' },
  first_smelt: { action: 'production', label: 'К цехам', why: 'Первая партия деталей откроет путь к улучшениям и новым зданиям.', hint: 'В панели производства выбери цех и запусти один цикл плавки.', building: 'foundry' },
  build_trade_hub: { action: 'build_trade_hub', label: 'Выбрать место', why: 'Торговля превращает лишние ресурсы в кредиты для развития.', hint: 'Выбери место для торгового узла на карте.', building: 'trade_hub' },
  first_contract: { action: 'contracts', label: 'К контрактам', why: 'Контракты дают колонии первые доходы от продажи ресурсов.', hint: 'В разделе «Поставки» выбери контракт и обменяй ресурсы на кредиты.', building: 'trade_hub' },
  hq2: { action: 'upgrade_hq', label: 'Показать улучшение центра', why: 'Следующий уровень центра колонии открывает исследовательский центр и технологии.', hint: 'Открой центр колонии на карте и начни улучшение.', building: 'hq' },
};

const LESSONS: Record<string, { purpose: string; done: string; art?: string; icon?: string }> = {
  welcome: { purpose: '', done: 'Запас для первого цеха', icon: 'gift' },
  build_foundry: { purpose: 'Цех превращает руду и энергию в детали.', done: 'Литейный цех готов', art: 'foundry' },
  first_smelt: { purpose: 'Детали пригодятся для торгового узла.', done: 'Первая плавка запущена', icon: 'parts' },
  build_trade_hub: { purpose: 'Откроются контракты за кредиты.', done: 'Торговый узел готов', art: 'trade_hub' },
  first_contract: { purpose: 'Обменяй руду или детали на кредиты.', done: 'Первый контракт выполнен', icon: 'contracts' },
  hq2: { purpose: 'Откроется исследовательский центр.', done: 'База достигла уровня 2', art: 'hq' },
};

function partsArrival(missing: number, buildings: Props['buildings'], development: Props['development']) {
  if (!missing || !development?.jobs?.length) return null;
  const foundries = new Set(buildings.filter(b => b.type === 'foundry').map(b => b.id));
  const jobs = development.jobs.filter(job => foundries.has(job.building_id) && Number(job.parts_reward) > 0)
    .sort((a, b) => Date.parse(a.completes_at) - Date.parse(b.completes_at) || String(a.id).localeCompare(String(b.id)));
  const capacity = Number(development.caps?.parts ?? Infinity) - Number(development.escrow?.parts ?? 0)
    - Number(development.resources.parts ?? 0);
  let incoming = 0;
  // A cycle must fit in full. An earlier, oversized batch can be skipped by the server.
  for (const job of collectableFoundryJobs(jobs, capacity)) {
    incoming += Number(job.parts_reward);
    if (incoming >= missing) return { incoming, endsAt: job.completes_at, buildingId: job.building_id };
  }
  return null;
}

function oreRecovery(budget: ReturnType<typeof goalBudget>, buildings: Props['buildings'], rate?: number) {
  const missing = budget.missing.ore;
  if (!missing) return null;
  const limit = budget.storageLimits.find(item => item.resource === 'ore');
  if (limit && limit.required > limit.capacity) {
    return { action: preparationAction(buildings, ['warehouse']), label: 'Проверить склад',
      note: 'Руда для этого шага не помещается на складе. Проверь его вместимость.' };
  }
  if (limit) {
    return { action: 'sales', label: 'К моим продажам',
      note: 'Часть склада занята товарами на рынке. Проверь свои продажи.' };
  }
  const action = preparationAction(buildings, ['mine', 'deep_mine']);
  if (action === 'build') {
    return { action, label: 'К постройкам', note: 'Для добычи руды нужна шахта.' };
  }
  const mining = buildings.some(b => (b.type === 'mine' || b.type === 'deep_mine') && b.status === 'active');
  const note = !mining ? 'Добыча начнётся после завершения работ в шахте.'
    : rate && Number.isFinite(rate) && rate > 0 ? `При текущей добыче руды хватит примерно через ${durationText(3600 * missing / rate)}`
    : 'Руда поступает автоматически. Проверь добычу в шахте.';
  return { action, label: 'К добыче', note };
}

function text(value: unknown, fallback: string) { return typeof value === 'string' && value.trim() ? value : fallback; }
function remainingTime(endsAt: unknown, now: number) {
  const end = new Date(String(endsAt ?? '')).getTime();
  if (!Number.isFinite(end)) return 'Проверь готовность, чтобы обновить город.';
  const seconds = Math.max(0, Math.ceil((end - now) / 1000));
  if (!seconds) return 'Время вышло. Проверь готовность здания.';
  return `Осталось ${durationText(seconds)}`;
}
export function ColonyGuide({ tutorial, buildings, busy, onAction, onClaim, onRefresh, research, plannedResearchKey: pinnedKey, focus = 'research', onFocusChange, development, onPlanChange, colonyName, journalRef }: Props) {
  const id = useId();
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; error: boolean } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const submitGuard = useRef(false);
  const rawTotal = Number(tutorial?.total);
  const total = Number.isFinite(rawTotal) && rawTotal >= 1 ? Math.floor(rawTotal) : TUTORIAL_STEPS.length;
  const rawStep = Number(tutorial?.step);
  const step = Number.isFinite(rawStep) ? Math.max(0, Math.min(total, Math.floor(rawStep))) : 0;
  const completed = !!tutorial?.completed || step >= total;
  const current = tutorial?.current ?? TUTORIAL_STEPS[step] ?? null;
  const fallback = FALLBACKS[current?.key] ?? { action: 'city', label: 'Показать следующий шаг', why: 'Развивай производство и открывай новые возможности колонии.', hint: 'Следуй подсказке и возвращайся за наградой.' };
  const activeBuilding = fallback.building && buildings.some((building) => building.type === fallback.building && building.status === 'active' && Number(building.level) >= (fallback.building === 'hq' ? 2 : 1));
  const pending = !completed && !activeBuilding && fallback.building ? buildings.find((building) => building.type === fallback.building && ['building', 'upgrading'].includes(building.status)) : null;
  const canClaim = !completed && !!tutorial?.current?.conditionMet;
  const locked = busy || submitting;
  const hq = buildings.find((building) => building.type === 'hq');
  const hqLevel = Number(hq?.level ?? 1);
  const tutorialCost = completed || canClaim || pending ? null
    : current?.key === 'build_foundry' ? BUILDINGS.foundry.baseBuildCost
    : current?.key === 'build_trade_hub' ? BUILDINGS.trade_hub.baseBuildCost
    : current?.key === 'hq2' ? hq?.nextUpgrade?.cost ?? HQ_UPGRADES[2].cost : null;
  const needs = development && tutorialCost ? goalBudget({ ...development, buildings, cost: tutorialCost }) : null;
  const arrival = partsArrival(needs?.missing.parts ?? 0, buildings, development);
  const due = Date.parse(pending?.completes_at ?? arrival?.endsAt ?? '');
  const labs = buildings.filter((building) => building.type === 'research_lab').sort((a, b) => Number(b.level) - Number(a.level));
  const lab = labs.find((building) => building.status === 'active') ?? labs[0];
  const labStatus = research?.labStatus ?? lab?.status ?? 'missing';
  const labLevel = Number(research?.labLevel ?? (lab?.status === 'active' ? lab.level : 0));
  const currentResearch = research?.active;
  const labPending = completed && (labStatus === 'building' || labStatus === 'upgrading') ? lab : null;
  const logistics = buildings.find(building => building.type === 'logistics' && building.status === 'active') ?? buildings.find(building => building.type === 'logistics');
  const expeditionCenter = buildings.find(building => building.type === 'expedition_center' && building.status === 'active') ?? buildings.find(building => building.type === 'expedition_center');
  const otherBuildingPending = ['building', 'upgrading'].includes(logistics?.status ?? '') || ['building', 'upgrading'].includes(expeditionCenter?.status ?? '');
  const expeditionsEnabled = development?.expeditionsEnabled !== false;
  const { flight, plannedResearchKey, followFlight, followMine, completedKeys, completedSet, expenses, workshopGoal } =
    signalPlan({ buildings, research, development, pinnedKey, now });
  const flightEnd = flight.kind === 'active' ? flight.endsAt : null;
  const waitingForParts = completed && !!development?.jobs?.length;

  useEffect(() => {
    if (!pending && !waitingForParts && !Number.isFinite(due) && !(completed && (flightEnd || currentResearch || labPending || hq?.status === 'upgrading' || otherBuildingPending))) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [due, waitingForParts, pending?.id, pending?.completes_at, completed, flightEnd, currentResearch?.research_key, currentResearch?.completes_at, labPending?.id, labPending?.completes_at, hq?.status, hq?.completes_at, otherBuildingPending, logistics?.id, logistics?.completes_at, expeditionCenter?.id, expeditionCenter?.completes_at]);

  useEffect(() => {
    if (!feedback || feedback.error) return;
    const timeout = window.setTimeout(() => setFeedback(null), 3000);
    return () => window.clearTimeout(timeout);
  }, [feedback]);
  useEffect(() => { setFeedback(previous => previous?.error ? null : previous); }, [step]);

  async function claim() {
    if (locked || submitGuard.current || !canClaim) return;
    submitGuard.current = true;
    setSubmitting(true);
    setFeedback(null);
    try {
      await onClaim();
      setFeedback({ text: 'Награда получена', error: false });
    } catch (cause) {
      setFeedback({ text: cause instanceof Error ? cause.message : 'Не удалось получить награду. Попробуй ещё раз.', error: true });
    } finally {
      submitGuard.current = false;
      setSubmitting(false);
    }
  }

  if (!tutorial) return null;

  const catalog = Array.isArray(research?.catalog) ? research.catalog : [];
  const activeTechnology = catalog.find((item) => item.key === currentResearch?.research_key);
  const journal = <SignalJournal journalRef={journalRef} colonyName={colonyName} tutorialStep={step} conditionMet={canClaim}
    graduated={completed} labStatus={labStatus}
    completed={completedSet} catalog={catalog} flight={flight} centerPending={!!expeditionCenter} busy={locked}
    target={pinnedKey} onPlanChange={onPlanChange} onAction={onAction} onRefresh={onRefresh} />;
  const suggestions = catalog.filter(item => !completedSet.has(item.key)
    && (expeditionsEnabled || item.branch !== 'exploration')
    && (development?.marketEnabled !== false || item.unlockFeature !== 'market'));
  const priority = expeditionsEnabled
    ? ['basic_theory', 'expedition_protocols', 'deep_navigation', 'thermal_recovery', 'extraction_ai', 'deep_drilling']
    : ['basic_theory', 'extraction_ai', 'solar_lattice', 'compact_storage', 'deep_drilling', 'thermal_recovery'];
  const suggestedKey = priority.find(key => suggestions.some(item => item.key === key)) ?? suggestions[0]?.key;
  const targetKey = plannedResearchKey ?? (followMine ? 'extraction_ai' : suggestedKey);
  const plan = targetKey && !completedSet.has(targetKey)
    ? buildResearchPlan(targetKey, catalog, completedKeys, currentResearch?.research_key) : null;
  const allResearched = catalog.length > 0 && catalog.every((item) => completedSet.has(item.key));
  let nextEyebrow = 'Следующая цель';
  let nextAction = 'research';
  let nextLabel = 'Показать исследования';
  let nextTitle = 'Выбери направление развития';
  let nextWhy = 'Исследования усиливают добычу и открывают новые здания и рецепты плавки.';
  let nextHint = plannedResearchKey && completedSet.has(plannedResearchKey)
    ? 'Выбранная цель уже изучена. Выбери следующую технологию в исследованиях.'
    : 'Посмотри ветки исследований и выбери, что сейчас полезнее твоей колонии.';
  let nextRefresh = false;
  const nextWaiting: { title: string; endsAt: unknown; kind: 'building' | 'research' | 'flight' }[] = [];

  if (hqLevel < BUILDINGS.research_lab.unlockHq) {
    nextTitle = `Улучши базу до уровня ${BUILDINGS.research_lab.unlockHq}`;
    nextWhy = `База уровня ${BUILDINGS.research_lab.unlockHq} открывает исследовательский центр и первые технологии.`;
    nextAction = 'upgrade_hq';
    nextLabel = 'Открыть базу';
    nextHint = 'Сверь стоимость улучшения с запасами колонии.';
    if (hq?.status === 'upgrading') {
      nextHint = 'Улучшение уже запущено. После завершения можно будет построить исследовательский центр.';
      nextWaiting.push({ title: 'Центр колонии улучшается', endsAt: hq.completes_at, kind: 'building' });
    }
  } else if (currentResearch && !(followFlight && (flight.kind === 'event' || flight.kind === 'ready'))) {
    const ready = new Date(currentResearch.completes_at).getTime() <= now;
    nextRefresh = ready;
    nextEyebrow = ready ? 'Готово к проверке' : 'Сейчас исследуется';
    nextTitle = activeTechnology?.name ?? 'Исследование колонии';
    nextWhy = activeTechnology?.effectText ?? 'После завершения обнови колонию, чтобы увидеть результат.';
    nextHint = labPending ? `Центр ${labPending.status === 'building' ? 'строится' : 'улучшается'}, а запущенное исследование продолжает выполняться.` : 'Технология выполняется и при закрытой игре.';
    nextAction = activeTechnology ? `research:${activeTechnology.key}` : 'research';
    nextLabel = ready ? 'Обновить результат' : 'К исследованию';
    nextWaiting.push({ title: 'Готовность технологии', endsAt: currentResearch.completes_at, kind: 'research' });
    if (labPending) nextWaiting.push({ title: labPending.status === 'upgrading' ? 'Центр улучшается' : 'Центр строится', endsAt: labPending.completes_at, kind: 'building' });
  } else if (followFlight && flight.kind === 'build') {
    nextEyebrow = 'Подготовка к вылету · 3 из 3';
    nextTitle = expeditionCenter ? `Центр экспедиций ${expeditionCenter.status === 'upgrading' ? 'улучшается' : 'строится'}` : 'Построй центр экспедиций';
    nextWhy = 'Отсюда можно отправить аппарат за пределы города и проверить, слышен ли там сигнал.';
    nextHint = 'После строительства выбери маршрут. На запуск понадобится отдельный запас энергии.';
    nextAction = expeditionCenter ? 'expeditions' : 'build_expedition_center';
    nextLabel = expeditionCenter ? 'К экспедициям' : 'Выбрать место';
    if (expeditionCenter) nextWaiting.push({ title: 'Центр экспедиций', endsAt: expeditionCenter.completes_at, kind: 'building' });
  } else if (followFlight && flight.kind === 'launch') {
    nextEyebrow = `Первый вылет · ${durationText(flight.route.durationSec)}`;
    nextTitle = flight.route.name;
    nextWhy = 'Для проверки сигнала подойдёт любой маршрут. Начни с короткого вылета.';
    nextHint = 'Открытие маршрутов бесплатно. Для отправки нажми «Отправить экспедицию», а после возвращения забери добычу.';
    nextAction = 'expeditions';
    nextLabel = 'К маршрутам';
  } else if (followFlight && flight.kind !== 'research') {
    nextEyebrow = 'Первый вылет';
    nextAction = 'expeditions';
    nextWhy = 'Аппарат уже отправлен. Запускать второй для проверки сигнала не нужно.';
    nextHint = 'Сверь добычу со свободным местом на складе. Запись появится в журнале после получения груза.';
    if (flight.kind === 'active') {
      nextTitle = 'Аппарат в пути';
      nextLabel = 'Показать вылет';
      nextWaiting.push({ title: 'До возвращения', endsAt: flight.endsAt, kind: 'flight' });
    } else if (flight.kind === 'event') {
      nextTitle = 'Экспедиции нужно решение';
      nextLabel = 'Сравнить варианты';
      nextWhy = 'Аппарат вернулся с сообщением. Проверь расходы и награды каждого варианта перед выбором.';
    } else if (flight.kind === 'ready') {
      nextTitle = 'Аппарат вернулся';
      nextLabel = 'Проверить добычу';
    } else {
      nextTitle = 'Проверь данные экспедиции';
      nextWhy = 'Обнови данные, чтобы уточнить состояние вылета и доступные маршруты.';
      nextLabel = 'Обновить данные';
      nextRefresh = true;
    }
  } else if (allResearched) {
    const project = development?.supplyGoal;
    nextTitle = project && !project.completed ? 'Снабжай колонию' : 'Развивай город и производство';
    nextWhy = project && !project.completed ? project.description : 'Все технологии изучены. Улучшай здания, сравнивай рецепты и налаживай выпуск деталей.';
    nextHint = project && !project.completed ? 'В цели «Снабжение» видны оставшиеся ресурсы, оплаченные циклы и награда этапа.' : 'Проверь, хватает ли добычи и места на складе для следующей партии.';
    nextAction = project && !project.completed ? 'supplies' : 'production';
    nextLabel = project && !project.completed ? 'К проекту' : 'Показать производство';
  } else if (labStatus === 'missing' || (!lab && !research)) {
    nextTitle = 'Построй исследовательский центр';
    nextWhy = 'Центр производит науку. Технологии помогут получать больше ресурсов с каждой клетки и развивать производство.';
    nextHint = 'Выбери свободную клетку в городе для нового центра.';
    nextAction = 'build_lab';
    nextLabel = 'Выбрать место';
  } else if (labStatus === 'building' || labStatus === 'upgrading') {
    nextEyebrow = 'Научное развитие';
    nextTitle = labStatus === 'building' ? 'Исследовательский центр строится' : 'Исследовательский центр улучшается';
    nextWhy = labStatus === 'building' ? 'После готовности центр начнёт производить науку и откроет исследования.' : 'После улучшения станут доступны технологии, которым нужен новый уровень центра.';
    nextHint = 'Пока идут работы, можно выбрать следующую цель и посмотреть её требования.';
    if (lab) nextWaiting.push({ title: labStatus === 'building' ? 'Строительство идёт…' : 'Улучшение идёт…', endsAt: lab.completes_at, kind: 'building' });
    if (plan?.next) nextAction = `research:${plan.next.key}`;
  } else if (plannedResearchKey && completedSet.has(plannedResearchKey)) {
    const target = catalog.find(item => item.key === plannedResearchKey);
    nextEyebrow = 'Цель достигнута';
    nextTitle = target?.name ?? 'Технология открыта';
    nextWhy = target?.effectText ?? 'Бонус технологии уже действует в колонии.';
    nextHint = target?.unlockBuilding ? 'Открой карточку технологии, чтобы выбрать постройку нового здания.' : target?.unlockRecipe ? 'Открой карточку технологии и перейди к новому рецепту плавки.' : target?.unlockFeature ? 'Открой карточку технологии и перейди к новой возможности колонии.' : 'Можно выбрать новую цель в плане развития.';
    nextAction = `research:${plannedResearchKey}`;
    nextLabel = target?.unlockBuilding || target?.unlockRecipe || target?.unlockFeature ? 'Использовать технологию' : 'Сменить цель';
  } else if (!followFlight && !followMine && !plannedResearchKey && completedSet.has('basic_theory') && hqLevel >= 3 && development?.supplyGoal && logistics?.status !== 'active') {
    nextTitle = logistics ? `Логистический центр ${logistics.status === 'upgrading' ? 'улучшается' : 'строится'}` : 'Построй логистический центр';
    nextWhy = 'Логистический центр открывает проекты: поставляй произведённые ресурсы и получай кредиты, науку и титулы по этапам.';
    nextHint = logistics ? 'Поставки начнутся после завершения работ. Уже принятые поставки сохраняются.' : 'Это один из вариантов развития. Другую цель можно выбрать в исследованиях.';
    nextAction = logistics ? 'supplies' : 'build_logistics';
    nextLabel = logistics ? 'К поставкам' : 'Выбрать место';
    if (logistics) nextWaiting.push({ title: 'Логистический центр', endsAt: logistics.completes_at, kind: 'building' });
  } else if (!followFlight && !followMine && !plannedResearchKey && completedSet.has('basic_theory') && development?.supplyGoal && !development.supplyGoal.completed && logistics?.status === 'active') {
    nextTitle = 'Выпусти ресурсы для проекта';
    nextWhy = development.supplyGoal.description;
    nextHint = 'Выбери «Снабжение» выше: увидишь, сколько ещё доставить и какая часть деталей уже оплачена в очередях.';
    nextAction = 'supplies'; nextLabel = 'Выбрать этап';
  } else if (plan?.next) {
    nextEyebrow = plannedResearchKey && plan.next.key !== plan.target.key ? `К цели «${plan.target.name}»` : plannedResearchKey ? 'План развития' : 'Вариант развития';
    nextTitle = plan.next.name;
    nextWhy = plan.next.key === plan.target.key ? plan.target.effectText : `Цель «${plan.target.name}». ${plan.target.effectText}`;
    nextHint = hqLevel < plan.next.unlockHq ? `Следующий шаг — «${plan.next.name}». Для него нужна база уровня ${plan.next.unlockHq}.`
      : labLevel < plan.next.labLevel ? `Следующий шаг — «${plan.next.name}». Нужен исследовательский центр уровня ${plan.next.labLevel}.`
      : plan.next.key === plan.target.key ? 'Предыдущие технологии изучены. Посмотри стоимость и запусти исследование, когда хватит ресурсов.'
      : `Сначала изучи «${plan.next.name}». Это следующий шаг на пути к выбранной цели.`;
    nextAction = `research:${plan.next.key}`;
    nextLabel = 'К технологии';
    if (hqLevel < plan.next.unlockHq) {
      nextTitle = `Улучши базу до уровня ${plan.next.unlockHq}`;
      nextAction = 'upgrade_hq';
      nextLabel = 'К улучшению базы';
      if (hq?.status === 'upgrading') nextWaiting.push({ title: 'Центр колонии улучшается', endsAt: hq.completes_at, kind: 'building' });
    } else if (labLevel < plan.next.labLevel) {
      nextTitle = `Улучши исследовательский центр до уровня ${plan.next.labLevel}`;
      nextAction = 'upgrade_lab';
      nextLabel = 'К улучшению центра';
    }
  } else if (!plannedResearchKey && labStatus === 'active' && !completedSet.has('basic_theory')) {
    const foundation = catalog.find((item) => item.key === 'basic_theory');
    if (foundation) {
      nextTitle = `Изучи «${foundation.name}»`;
      nextWhy = `${foundation.effectText}. Эта технология открывает путь к остальным исследованиям.`;
      nextHint = 'Открой карточку первой технологии: там указаны стоимость и время. Наука копится в исследовательском центре.';
      nextAction = 'research:basic_theory';
      nextLabel = 'К первой технологии';
    }
  }

  if (completed) {
    const supplyGoal = development?.supplyGoal;
    const focusControl = supplyGoal && onFocusChange && <div className="colonyGoalFocus" role="group" aria-label="Цель развития колонии">
      <button type="button" aria-pressed={focus === 'research'} onClick={() => onFocusChange('research')}><GameIcon name="research" size={16} />Развитие</button>
      <button type="button" aria-pressed={focus === 'supplies'} onClick={() => onFocusChange('supplies')}><GameIcon name="contracts" size={16} />Снабжение</button>
    </div>;
    if (focus === 'supplies' && supplyGoal && development) {
      if (development.allSupplied) return <section className="card colonyGuide colonyGuideComplete colonyNextStep" aria-labelledby={`${id}-title`}>
        {focusControl}
        <div className="colonyNextStepMain">
          <div className="colonyNextStepHeading">
            <span className="onboardingEyebrow">Снабжение колонии</span>
            <h2 id={`${id}-title`}>Все проекты завершены</h2>
          </div>
          <button type="button" className="action secondary colonyNextStepAction" disabled={locked}
            onClick={() => onAction(development.firstShift ? 'firstShift' : allResearched ? 'production' : 'research')}>
            {development.firstShift ? 'К первой смене' : allResearched ? 'К производству' : 'К исследованиям'}<GameIcon name="arrow" size={16} />
          </button>
        </div>
        {journal}
      </section>;
      const stage = supplyGoal.completed ? null : supplyGoal.stages[supplyGoal.stageIndex];
      const budget = goalBudget({ cost: supplyGoal.remaining, ...development, buildings, partialDelivery: true });
      const preparingParts = !budget.deliverable && (budget.missing.parts ?? 0) > 0 && development.supplyUnlocked !== false;
      return <section className="card colonyGuide colonyGuideComplete colonyNextStep" aria-labelledby={`${id}-title`}>
        {focusControl}
        <div className="colonyNextStepMain"><div className="colonyNextStepHeading"><span className="onboardingEyebrow">{supplyGoal.name} · {supplyGoal.completed ? 'Завершён' : `Этап ${supplyGoal.stageIndex + 1}/${supplyGoal.stages.length}`}</span><h2 id={`${id}-title`}>{supplyGoal.completed ? 'Выбери следующую цель колонии' : supplyGoal.ready ? 'Награда этапа готова' : stage?.name ?? 'Продолжи проект снабжения'}</h2></div>
          <button type="button" className="action secondary colonyNextStepAction" disabled={locked} onClick={() => onAction(supplyGoal.completed ? 'supply_picker' : preparingParts && !supplyGoal.ready ? 'production' : 'supplies')}>{supplyGoal.completed ? 'Выбрать проект' : supplyGoal.ready ? 'К награде этапа' : preparingParts ? 'К производству' : 'К поставке'}<GameIcon name="arrow" size={16} /></button>
        </div>
        {stage && <div className="colonyGoalReward"><span>Награда этапа</span><strong>{(['credits', 'science', 'crystals'] as const).filter(resource => stage.reward[resource] > 0).map(resource => <GameAmount key={resource} resource={resource}>{stage.reward[resource].toLocaleString('ru-RU')}</GameAmount>)}{stage.reward.cosmeticIds.length > 0 && <span><GameIcon name="trophy" size={14} />Памятный титул</span>}</strong></div>}
        {!supplyGoal.completed && !supplyGoal.ready && <><GoalNeeds budget={budget} partial onAction={onAction} buildings={buildings} />{development.supplyUnlocked === false && <p className="colonyGoalStorage">Нужны работающий логистический центр и база ур. 3.</p>}
          <details className="gameDetails"><summary>Условия поставки</summary><p>{supplyGoal.description}</p><p>Можно доставлять частями. Срока сдачи нет.</p></details></>}
        {journal}
      </section>;
    }
    const waiting = nextWaiting[0];
    const waitingReady = waiting && new Date(String(waiting.endsAt)).getTime() <= now;
    const refreshAction = nextRefresh || (waiting?.kind === 'building' && waitingReady);
    const actionLabel = !nextRefresh && refreshAction ? 'Проверить готовность' : nextLabel;
    let nextCost: GoalCost | null = null;
    if (!waiting) {
      if (nextAction === 'expeditions' && flight.kind === 'launch') nextCost = flight.route.cost;
      else if (nextAction === 'build_lab') nextCost = BUILDINGS.research_lab.baseBuildCost;
      else if (nextAction === 'build_logistics') nextCost = BUILDINGS.logistics.baseBuildCost;
      else if (nextAction === 'build_expedition_center') nextCost = BUILDINGS.expedition_center.baseBuildCost;
      else if (nextAction === 'upgrade_hq' && hq?.status === 'active') nextCost = hq.nextUpgrade?.cost ?? null;
      else if (nextAction === 'upgrade_lab' && lab?.status === 'active') nextCost = lab.nextUpgrade?.cost ?? null;
      else if (nextAction.startsWith('research:')) {
        const next = catalog.find(item => item.key === nextAction.slice('research:'.length));
        if (next && !completedSet.has(next.key)) nextCost = { science: next.science, ...next.cost };
      }
    }
    const budget = nextCost && development ? goalBudget({ cost: nextCost, ...development, buildings }) : null;
    let primary = { action: nextAction, label: actionLabel };
    let preparation = '';
    const mining = !currentResearch && nextAction === 'research:extraction_ai' && completedSet.has('basic_theory') && !completedSet.has('extraction_ai');
    const preparingFlight = followFlight || plannedResearchKey === 'expedition_protocols';
    const flightBase = preparingFlight && nextAction === 'upgrade_hq' && hqLevel === 2 && completedSet.has('basic_theory');
    const protocols = preparingFlight && nextAction === 'research:expedition_protocols' && hqLevel >= 3;
    if (flightBase) {
      nextEyebrow = 'Подготовка к вылету · 1 из 3';
      nextWhy = 'С базы третьего уровня можно изучить «Экспедиционные протоколы». Затем построй центр экспедиций и выбери маршрут.';
    } else if (protocols && !waiting) {
      nextEyebrow = 'Подготовка к вылету · 2 из 3';
    } else if (mining && !waiting) {
      nextEyebrow = 'Три импульса · Проверка в шахте';
      nextWhy = 'Сравни показания буров на разных участках. Заодно шахты начнут добывать на 7% больше руды.';
    }
    const batch = nextAction === 'build_lab' ? development?.labBatch : null;
    const newCenter = nextAction === 'build_expedition_center' || nextAction === 'build_logistics';
    const storyBatch = mining || flightBase || newCenter ? development?.storyBatch : null;
    const labCost = BUILDINGS.research_lab.baseBuildCost;
    if (budget && (nextAction === 'build_lab' || flightBase || newCenter || nextAction === 'expeditions')) {
      const queued = partsArrival(budget.missing.parts ?? 0, buildings, development);
      if (budget.storageLimits.length) {
        const expand = budget.storageLimits.some(limit => limit.required > limit.capacity);
        primary = expand ? { action: preparationAction(buildings, ['warehouse']), label: 'Проверить склад' }
          : { action: 'sales', label: 'К моим продажам' };
      } else if (queued) {
        const wait = labWaitSeconds({ missing: budget.missing, storageBlocked: false, partsAt: queued.endsAt,
          now, oreRate: development?.oreRate, offlineCapHours: development?.offlineCapHours });
        if (budget.missing.credits) {
          primary = creditSource(buildings);
          preparation = 'Детали уже в плавке. Пока работает цех, можно получить недостающие кредиты.';
        } else {
          primary = { action: `queue:${queued.buildingId}`, label: 'К очереди' };
          preparation = wait && wait > 0
            ? `Плавка оплачена. Если больше ничего не тратить, ресурсов для ${nextAction === 'expeditions' ? 'вылета' : 'стройки'} хватит примерно через ${durationText(wait)}`
            : 'Детали уже в плавке. Проверь выдачу на склад.';
        }
      } else if (budget.missing.parts) {
        primary = { action: batch ? 'lab_batch' : 'production', label: 'К цехам' };
        preparation = batch || storyBatch ? '' : budget.partsToProduce > 0
          ? 'В цехе можно рассчитать партию для стройки.' : 'Проверь, хватит ли места для готовой партии.';
      } else if (budget.missing.credits) {
        primary = creditSource(buildings);
      } else if (budget.missing.ore) {
        const recovery = oreRecovery(budget, buildings, development?.oreRate);
        if (recovery) { primary = recovery; preparation = recovery.note; }
      } else if (budget.missing.energy) {
        primary = { action: preparationAction(buildings, ['solar', 'solar_array']), label: 'К источнику энергии' };
        preparation = 'Для вылета нужна энергия. Проверь выработку в городе.';
      }
    } else if (budget?.missing.science && development?.scienceRate && development.scienceRate > 0) {
      const seconds = 3600 * budget.missing.science / development.scienceRate;
      preparation = `При текущей скорости науки хватит примерно через ${durationText(seconds)}`;
      if (development.offlineCapHours && seconds > development.offlineCapHours * 3600) {
        preparation += ` За один перерыв засчитается до ${durationText(development.offlineCapHours * 3600)}`;
      }
      if (!mining && !protocols && budget.missing.parts && budget.partsToProduce > 0) preparation += ' Пока копится наука, подготовь детали в цехе.';
      else if (!mining && !protocols && budget.missing.credits) preparation += ' За это время можно выполнить контракт.';
    }
    if (budget && (mining || protocols)) {
      const queued = partsArrival(budget.missing.parts ?? 0, buildings, development);
      if (budget.storageLimits.length) {
        const expand = budget.storageLimits.some(limit => limit.required > limit.capacity);
        primary = expand ? { action: preparationAction(buildings, ['warehouse']), label: 'Проверить склад' }
          : { action: 'sales', label: 'К моим продажам' };
      } else if (budget.missing.parts && !queued) {
        primary = { action: 'production', label: 'К цехам' };
        if (!budget.partsToProduce) preparation += ' Проверь место для выдачи оплаченных деталей.';
        else if (!storyBatch) preparation += ' Подготовь детали в литейном цехе.';
      } else if (budget.missing.credits) {
        primary = creditSource(buildings);
        if (queued) preparation += ' Плавка уже оплачена.';
        if (primary.action === 'contracts') preparation += ' Для исследования можно обменять руду на кредиты.';
      } else if (queued) {
        primary = { action: 'queue:' + queued.buildingId, label: 'К очереди' };
        preparation += ' Плавка уже оплачена. Дождись выдачи деталей.';
      }
    }
    return <section className="card colonyGuide colonyGuideComplete colonyNextStep" aria-labelledby={`${id}-title`}>
      {focusControl}
      <div className="colonyNextStepMain">
        <div className="colonyNextStepHeading"><span className="onboardingEyebrow">{nextEyebrow}</span><h2 id={`${id}-title`}>{nextTitle}</h2>
          {waiting && <span className="colonyNextStepTimer" role="timer" aria-live="off" aria-label={`${waiting.title}: ${waitingReady ? 'Готово к проверке' : remainingTime(waiting.endsAt, now)}`}><GameIcon name={waiting.kind === 'research' ? 'research' : 'clock'} size={14} />{waitingReady ? 'Готово к проверке' : remainingTime(waiting.endsAt, now)}</span>}
        </div>
        <button className="action secondary colonyNextStepAction" type="button" disabled={locked} onClick={refreshAction ? onRefresh : () => onAction(primary.action)}>{primary.label}<GameIcon name={refreshAction ? 'refresh' : 'arrow'} size={16} /></button>
      </div>
      {preparation && <p className="colonyGoalStorage">{preparation}</p>}
      {batch && primary.action === 'lab_batch' && <p className="labOrderEstimate">
        <strong>Стандартный сплав · {batch.cycles} {batch.cycles === 1 ? 'цикл' : batch.cycles <= 4 ? 'цикла' : 'циклов'} · {batch.parts} деталей</strong>
        <br />На плавку нужно {batch.ore} руды и {batch.energy} энергии. Вместе со стройкой отложи {batch.ore + (labCost.ore ?? 0)} руды.
      </p>}
      {storyBatch && budget?.partsToProduce && primary.action === 'production' ? <p className="labOrderEstimate">
        <strong>Стандартный сплав · {storyBatch.cycles} {storyBatch.cycles === 1 ? 'цикл' : storyBatch.cycles <= 4 ? 'цикла' : 'циклов'}</strong>
        <br />На плавку нужно {storyBatch.ore} руды и {storyBatch.energy} энергии.
        {mining ? (budget.missing.science ? ' Цех может работать, пока копится наука.' : '') : <> Вместе со стройкой отложи {storyBatch.ore + (budget.cost.ore ?? 0)} руды.</>}
      </p> : null}
      {budget && !Object.keys(budget.missing).length && (nextAction === 'build_lab' || nextAction === 'research:basic_theory' || mining || protocols) &&
        <p className="colonyGoalStorage goalFunded">{nextAction === 'build_lab' ? 'Все ресурсы для стройки на складе.' : mining ? 'Науки, деталей и кредитов хватает для запуска.' : 'Науки и кредитов хватает для запуска.'}</p>}
      {budget && <GoalNeeds budget={budget} onAction={onAction} buildings={buildings} labBatch={batch}
        storageResearch={catalog.find(item => item.key === 'compact_storage' && !completedSet.has(item.key))} />}
      {nextAction === 'build_logistics' && !!budget?.missing.credits &&
        <QuestCreditOffers offers={development?.questCredits} busy={locked} onAction={onAction} />}
      {expenses && development && <FlightBudget plan={expenses} credits={Number(development.resources.credits)}
        offers={development.questCredits} busy={locked} onAction={onAction}
        parallel={currentResearch || protocols || hq?.status === 'upgrading' ? development.storyBatch : null}
        stock={development.resources} goal={workshopGoal?.name} />}
      <details key={nextAction} className="gameDetails"><summary>План действий</summary>
        <p>{nextWhy}</p>
        <p>{nextHint}</p>
        {primary.action !== nextAction && (mining || flightBase || protocols) &&
          <button type="button" className="miniButton" disabled={locked} onClick={() => onAction(nextAction)}>{flightBase ? 'К улучшению базы' : 'К технологии'}</button>}
        {nextWaiting.slice(1).map((item, index) => <p className="colonyNextStepExtraTimer" key={`${item.kind}-${index}`}><GameIcon name="clock" size={14} />{item.title}: {remainingTime(item.endsAt, now)}</p>)}
      </details>
      {journal}
    </section>;
  }
  const rewards = Object.entries(current?.reward ?? {}).filter(([resource, amount]) => resource !== 'cosmeticId' && typeof amount === 'number' && amount > 0);
  const lesson = LESSONS[current?.key];
  const title = canClaim && lesson ? lesson.done : pending ? pending.status === 'upgrading' ? 'База улучшается'
    : current?.key === 'build_foundry' ? 'Цех строится' : 'Торговый узел строится' : text(current?.title, 'Развивай колонию');
  const hint = text(current?.hint, FALLBACKS[current?.key]?.hint ?? text(current?.description, fallback.hint));
  const missing = needs && Object.keys(needs.missing).length > 0;
  const partsShort = (needs?.missing.parts ?? 0) > 0;
  const recovery = needs && !partsShort && !needs.missing.credits ? oreRecovery(needs, buildings, development?.oreRate) : null;
  const waitFinished = Number.isFinite(due) && now >= due;
  const { action, label } = pending ? { action: 'city', label: 'На карте' }
    : arrival ? { action: `queue:${arrival.buildingId}`, label: 'К очереди' }
    : partsShort ? { action: 'production', label: 'К цехам' }
    : needs?.missing.credits ? creditSource(buildings)
    : recovery ?? { action: current?.key === 'first_smelt' ? 'first_smelt' : text(current?.action, fallback.action),
        label: text(current?.actionLabel, fallback.label) };

  return <section className="card colonyGuide tutorialStep" aria-labelledby={`${id}-title`} aria-busy={submitting}>
    <div className="tutorialProgress" aria-hidden="true">
      {TUTORIAL_STEPS.map((item, index) => <i key={item.key} className={index < step || (index === step && canClaim) ? 'done' : index === step ? 'current' : ''} />)}
    </div>
    <div className="tutorialHeading">
      <span className="tutorialArt" aria-hidden="true">{lesson?.art ? <BuildingArt type={lesson.art} /> : <GameIcon name={lesson?.icon ?? 'target'} size={27} />}</span>
      <div>
        <h2 id={`${id}-title`}>{title}</h2>
        {canClaim && current?.key === 'hq2' && <span className="tutorialPurpose">Запас для исследовательского центра и первой технологии</span>}
        {!canClaim && !pending && !arrival && lesson?.purpose && <span className="tutorialPurpose">{recovery?.note ?? lesson.purpose}</span>}
      </div>
      <span className="colonyGuideCount" aria-label={`Шаг ${step + 1} из ${total}`}>{step + 1}/{total}</span>
    </div>
    {missing && <div className="tutorialMissing"><span>Не хватает</span><strong><Amounts value={needs.missing} showLabel /></strong></div>}
    {(pending || arrival) && !canClaim && <div className="colonyGuidePending">
      <GameIcon name="clock" size={18} />
      <div>{arrival && <strong>В плавке <GameAmount resource="parts">+{arrival.incoming}</GameAmount></strong>}
        <span role="timer" aria-live="off">{waitFinished ? 'Время вышло' : remainingTime(pending?.completes_at ?? arrival?.endsAt, now)}</span>
      </div>
      <button className="miniButton" type="button" disabled={locked} onClick={onRefresh}>{waitFinished ? 'Обновить' : 'Проверить'}</button>
    </div>}
    <div className="colonyGuideRewards">
      <span>{step === 0 ? 'Получишь' : 'Награда'}</span>
      <div>
        {rewards.map(([resource, amount]) => <GameAmount key={resource} resource={resource} showLabel>+{Number(amount).toLocaleString('ru-RU')}</GameAmount>)}
        {current?.reward?.cosmeticId && <span><GameIcon name="star" size={15} />Предмет оформления</span>}
      </div>
    </div>
    <div className="colonyGuideActions">
      {canClaim ? <button className="action colonyGuideClaim" type="button" disabled={locked} onClick={() => void claim()}>
        {submitting ? 'Получаем…' : step === 0 ? 'Забрать запас' : 'Забрать награду'}<GameIcon name="check" size={18} />
      </button> : <button className="action" type="button" disabled={locked} onClick={() => onAction(action)}>
        {label}<GameIcon name="arrow" size={17} />
      </button>}
      {!canClaim && !pending && !arrival && <details className="gameDetails tutorialHint" key={step}>
        <summary>Подсказка</summary>
        <p>{text(current?.why, fallback.why)}</p>
        <p>{recovery ? `Когда руды хватит, здесь появится кнопка «${text(current?.actionLabel, fallback.label)}».` : hint}</p>
      </details>}
    </div>
    {journal}
    {feedback && <div className={`notice onboardingFeedback${feedback.error ? ' error' : ''}`} role={feedback.error ? 'alert' : 'status'}>{feedback.text}</div>}
  </section>;
}
