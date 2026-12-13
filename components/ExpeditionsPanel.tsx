'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { BuildingArt } from '@/components/BuildingArt';
import { ArtifactArt } from '@/components/ArtifactArt';
import { GameAmount, GameIcon } from '@/components/GameIcon';
import { MechanicGuide } from '@/components/MechanicGuide';
import { ARTIFACTS, EXPEDITIONS, artifactDropChance, type ArtifactId, type ExpeditionKey } from '@/lib/game/expeditions';
import { RESEARCH_TREE } from '@/lib/game/research';
import { FEATURE_RESEARCH } from '@/lib/game/unlocks';
import { artifactCollectionCounts } from '@/lib/game/artifact-art';
import { alloyPlan, type LabOrder } from '@/lib/game/lab-budget';
import { logisticsAfterFlight } from '@/lib/game/logistics-plan';
import { cargoSupplySuggestion, type CargoSupplyPlan } from '@/lib/game/cargo-supply';
import type { SupplyProjectsState } from '@/lib/game/supply-projects';
import { quoteExpeditionSettlement } from '@/lib/game/expedition-quote';
import { expeditionScienceRange, expeditionScienceComparison, expeditionSettlementReceipt } from '@/lib/game/expedition-guidance';
import type { ResearchScienceGoal } from '@/lib/game/research-supply';
import { durationText as duration } from '@/lib/game/format';
import '@/app/expeditions-panel.css';

export type ArtifactExpeditionFocus = { routeKey: ExpeditionKey; artifactId: ArtifactId; requestId: number };

type Props = {
  expeditions: any;
  resources: Record<string, unknown>;
  capacities: Partial<Record<'ore' | 'energy' | 'parts', number>>;
  hqLevel: number;
  featureEnabled: boolean;
  busy: boolean;
  accessUnlocked?: boolean;
  artifactFocus?: ArtifactExpeditionFocus | null;
  requestedRun?: { runId: string; requestId: number } | null;
  supplyProjects?: SupplyProjectsState;
  selectedSupplyKey?: string;
  workshop?: Parameters<typeof alloyPlan>[0];
  onBatch?: (order: LabOrder) => void;
  onCargoSupply?: (plan: CargoSupplyPlan) => void;
  completedResearch?: readonly string[];
  researchGoal?: ResearchScienceGoal | null;
  onArtifacts?: (artifactId?: ArtifactId) => void;
  onStart: (key: string) => Promise<unknown>;
  onResolve: (id: string, choiceId?: string) => Promise<unknown>;
  onBuild: () => void;
  onUpgradeHq: () => void;
  onResearch: (key?: string) => void;
  onRefresh: () => void;
  onJournal?: () => void;
};

type Values = Record<string, any>;
type Feedback = { target: string; text: string; error: boolean };
const RESOURCES = ['ore', 'energy', 'parts', 'credits', 'science', 'crystals'];
function record(value: unknown): Values { return value && typeof value === 'object' && !Array.isArray(value) ? value as Values : {}; }
function entries(value: unknown) {
  const source = record(value);
  return RESOURCES.flatMap((resource): [string, number][] => {
    const amount = Number(source[resource] ?? 0);
    return Number.isFinite(amount) && amount > 0 ? [[resource, amount]] : [];
  });
}
function number(value: number) { return value.toLocaleString('ru-RU', { maximumFractionDigits: 1 }); }
function percent(value: number) { return (value * 100).toLocaleString('ru-RU', { maximumFractionDigits: 2 }); }
function focusCard(element: HTMLElement | null) {
  if (!element) return;
  element.focus({ preventScroll: true });
  element.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}
function Amounts({ value, empty = 'Без затрат' }: { value: unknown; empty?: string }) {
  const values = entries(value);
  return <span className="xpAmounts">{values.length ? values.map(([resource, amount]) => <GameAmount key={resource} resource={resource}>{number(amount)}</GameAmount>) : empty}</span>;
}
function ArtifactNames({ ids }: { ids: unknown[] }) {
  const counts = new Map<string, number>();
  for (const value of ids) if (typeof value === 'string' && value) counts.set(value, (counts.get(value) ?? 0) + 1);
  return <>{[...counts].map(([artifactId, count]) => <span className="xpArtifact" key={artifactId} data-artifact-id={artifactId}><ArtifactArt artifactId={artifactId} size={28} /><span>{ARTIFACTS.find((item) => item.id === artifactId)?.name ?? 'Неизвестный артефакт'}{count > 1 ? ` ×${count}` : ''}</span></span>)}</>;
}
function Receipt({ result, onArtifacts }: { result: Values; onArtifacts?: Props['onArtifacts'] }) {
  const finds = ARTIFACTS.filter(artifact => artifact.id === result.artifactId || artifact.id === result.extraArtifactId);
  return <div className="xpReceiptContents"><div><span className="xpMetaLabel">Получено</span><Amounts value={result} empty="Без ресурсной награды" /></div>
    <ArtifactNames ids={[result.artifactId, result.extraArtifactId]} />
    {finds.length > 0 && <div className="xpCollectionReceipt"><p>Находки сохранены в коллекции. Повторы увеличивают количество.</p>{onArtifacts && finds.map(artifact => <button type="button" className="miniButton" key={artifact.id} onClick={() => onArtifacts(artifact.id)}>В коллекцию: {artifact.name}<GameIcon name="arrow" size={14} /></button>)}</div>}
    {entries(result.cost).length > 0 && <div className="xpReceiptCost"><span>Списано за решение:</span><Amounts value={result.cost} /></div>}
  </div>;
}
function ClaimWarnings({ quote, runId, cost, panel, disabled }: {
  quote: ReturnType<typeof quoteExpeditionSettlement>; runId: string; cost?: Record<string, unknown>;
  panel: Pick<Props, 'onRefresh' | 'workshop' | 'onBatch' | 'onCargoSupply' | 'resources' | 'supplyProjects' | 'selectedSupplyKey'>; disabled: boolean;
}) {
  const { onRefresh, onCargoSupply, resources, supplyProjects, selectedSupplyKey } = panel;
  const missingResources = entries(quote.shortages).length > 0;
  const missingStorage = entries(quote.storageShortages).length > 0;
  const partsPlan = panel.workshop && quote.shortages.parts > 0 && !missingStorage
    ? alloyPlan(panel.workshop, Number(cost?.parts)) : null;
  const order = partsPlan?.order;
  const logistics = logisticsAfterFlight(supplyProjects, resources, quote, cost);
  const suggestion = missingStorage && onCargoSupply
    ? cargoSupplySuggestion({ runId, quote, cost, resources, supplyProjects, selectedSupplyKey }) : null;
  return <>
    {logistics && <div className="xpLogistics" data-logistics-forecast>
      <span>На складе после получения</span><Amounts value={logistics.after} empty="Запасы исчерпаны" />
      {entries(logistics.missing).length > 0
        ? <><span>До логистического центра не хватает</span><Amounts value={logistics.missing} /></>
        : <strong>На логистический центр хватит ресурсов</strong>}
    </div>}
    {missingResources && <div className="xpWarning"><span>Не хватает для решения:</span><Amounts value={quote.shortages} />
      {order && panel.onBatch && <div className="xpCargoSupply">
        <span>Экипаж подождёт. Партия в цехе даст <GameAmount resource="parts">{number(order.parts)}</GameAmount>.</span>
        <button type="button" className="miniButton" data-flight-batch disabled={disabled} onClick={() => panel.onBatch?.(order)}>
          Проверить плавку<GameIcon name="arrow" size={14} />
        </button>
      </div>}
      {!order && partsPlan && partsPlan.incoming >= quote.shortages.parts && <small>Детали уже в очереди. Экипаж дождётся выдачи.</small>}
    </div>}
    {missingStorage && <div className="xpWarning"><span>Освободи место на складе ещё для:</span><Amounts value={quote.storageShortages} /><small>Полная добыча останется у экспедиции до получения.</small>
      {suggestion && onCargoSupply && <div className="xpCargoSupply">
        <strong>{suggestion.projectName}</strong>
        <button type="button" className="miniButton" disabled={disabled} data-cargo-supply={suggestion.plan.resource} onClick={() => onCargoSupply(suggestion.plan)}>
          Подготовить поставку <GameAmount resource={suggestion.plan.resource}>{number(suggestion.plan.amount)}</GameAmount><GameIcon name="arrow" size={14} />
        </button>
        {entries(suggestion.remainingSpaceNeeded).length > 0 && <span>Ещё понадобится место для <Amounts value={suggestion.remainingSpaceNeeded} /></span>}
        <small>Ресурсы спишутся после подтверждения.</small>
      </div>}
    </div>}
    {!quote.canClaim && !missingResources && !missingStorage && <div className="xpFeedback isError"><span>Данные добычи пришли не полностью. Обнови их перед получением.</span><button type="button" className="miniButton" disabled={disabled} onClick={onRefresh}>Обновить добычу</button></div>}
  </>;
}

function ScienceDevelopment({ range, resources, goal, busy, onResearch }: {
  range: unknown; resources: Props['resources']; goal: Props['researchGoal']; busy: boolean; onResearch: Props['onResearch'];
}) {
  const comparison = expeditionScienceComparison({ currentScience: resources.science, goal, rewardRange: range });
  if (!comparison || !goal || comparison.rewardRange[1] <= 0) return null;
  const [least, most] = comparison.afterGapRange;
  return <details className="xpScienceDevelopment" data-expedition-science-goal={goal.key}>
    <summary><GameIcon name="science" size={16} />Наука для «{goal.name}»<GameIcon name="arrow" size={13} /></summary>
    <p>Сейчас не хватает <GameAmount resource="science">{number(comparison.currentGap)}</GameAmount>. {comparison.currentGap === 0 ? 'Науки для этого шага уже хватает.' : most === 0 ? 'После получения добычи науки хватит.' : <>После получения этой добычи останется <GameAmount resource="science">{number(least)}{least !== most ? `–${number(most)}` : ''}</GameAmount>.</>} Остальные ресурсы и требования технологии проверяются отдельно.</p>
    <button type="button" className="miniButton" disabled={busy} onClick={() => onResearch(goal.key)}>К технологии<GameIcon name="arrow" size={13} /></button>
    <small>До получения добычи эта наука не входит в запас. Просмотр исследования бесплатный; запуск оплачивается отдельно.</small>
  </details>;
}

const ROUTE_PURPOSE: Record<string, string> = {
  local_survey: 'Быстрый сбор ресурсов и науки.',
  orbital_ruins: 'Шанс найти звёздную карту.',
  deep_signal: 'Только здесь можно найти квантовую линзу.',
};

export function ExpeditionsPanel(props: Props) {
  const id = useId();
  const [now, setNow] = useState(() => Date.now());
  const [pending, setPending] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [receipt, setReceipt] = useState<{ runId: string; name: string; result: Values } | null>(null);
  const guard = useRef(false);
  const focusedRouteRef = useRef<HTMLElement>(null);
  const receiptRef = useRef<HTMLDivElement>(null);
  const attentionRunRef = useRef<HTMLElement>(null);
  const handledFocus = useRef<ArtifactExpeditionFocus | null>(null);
  const data = record(props.expeditions);
  const runs: any[] = Array.isArray(data.runs) ? data.runs : [];
  const catalog: any[] = Array.isArray(data.catalog) ? data.catalog : [];
  const recent: any[] = Array.isArray(data.recent) ? data.recent.slice(0, 3) : [];
  const collectionKnown = Array.isArray(data.artifacts);
  const { counts: artifactCounts } = artifactCollectionCounts(collectionKnown ? data.artifacts : undefined);
  const hasActive = runs.some((run) => run.status === 'active');
  const locked = props.busy || pending !== null;
  const slots = Math.max(1, Number(data.slots ?? 1));
  const activeCount = Number(data.activeCount ?? runs.length);
  const slotsFull = activeCount >= slots;
  const returnedCount = runs.filter((run) => run.status === 'ready' || run.status === 'event').length;
  const requestedRunId = runs.find(run => run.id === props.requestedRun?.runId && (run.status === 'ready' || run.status === 'event'))?.id;
  const attentionRunId = requestedRunId ?? (runs.find(run => run.status === 'ready' || run.status === 'event') ?? runs[0])?.id;
  const accessLocked = props.accessUnlocked === false;
  const focusedArtifact = props.artifactFocus && artifactDropChance(props.artifactFocus.routeKey, props.artifactFocus.artifactId) > 0
    ? ARTIFACTS.find(artifact => artifact.id === props.artifactFocus?.artifactId) : undefined;
  const focusedRouteAvailable = !!focusedArtifact && catalog.some(option => option.key === props.artifactFocus?.routeKey);

  useEffect(() => {
    if (!props.artifactFocus) { handledFocus.current = null; return; }
    if (!focusedRouteAvailable || !focusedRouteRef.current || handledFocus.current === props.artifactFocus) return;
    handledFocus.current = props.artifactFocus;
    focusCard(focusedRouteRef.current);
  }, [props.artifactFocus, focusedRouteAvailable]);

  useEffect(() => {
    if (requestedRunId) focusCard(attentionRunRef.current);
  }, [requestedRunId, props.requestedRun?.requestId]);

  useEffect(() => { if (receipt) focusCard(receiptRef.current); }, [receipt]);

  useEffect(() => {
    if (!hasActive) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [hasActive]);

  function expeditionName(run: any) {
    return run.config?.name ?? EXPEDITIONS.find((item) => item.key === run.expedition_key)?.name ?? 'Экспедиция';
  }
  function notice(target: string) {
    if (feedback?.target !== target) return null;
    return <div className={`xpFeedback ${feedback.error ? 'isError' : 'isSuccess'}`} role={feedback.error ? 'alert' : 'status'}><span>{feedback.text}</span>{feedback.error && <button type="button" className="miniButton" disabled={locked} onClick={props.onRefresh}>Обновить данные</button>}</div>;
  }
  async function start(option: any) {
    if (locked || guard.current || accessLocked || !props.featureEnabled || !data.enabled || !option.unlocked || slotsFull) return;
    const launchQuote = quoteExpeditionSettlement({}, {}, option.cost ?? {}, props.resources, props.capacities);
    if (!launchQuote.canClaim) return;
    const target = `start:${option.key}`;
    guard.current = true; setPending(target); setFeedback(null);
    try { await props.onStart(option.key); setFeedback({ target, text: `«${option.name}» отправлена. Ресурсы за запуск списаны.`, error: false }); }
    catch (error) { setFeedback({ target, text: error instanceof Error ? error.message : 'Не удалось отправить экспедицию.', error: true }); }
    finally { guard.current = false; setPending(null); }
  }
  async function resolve(run: any, choice?: any) {
    if (locked || guard.current || !run.baseReward || !['ready', 'event'].includes(run.status)) return;
    const quote = quoteExpeditionSettlement(run.baseReward, choice?.reward ?? {}, choice?.cost ?? {}, props.resources, props.capacities);
    if (!quote.canClaim || (run.status === 'event' && !choice)) return;
    const target = `resolve:${run.id}:${choice?.id ?? ''}`;
    guard.current = true; setPending(target); setFeedback(null); setReceipt(null);
    try {
      const result = expeditionSettlementReceipt(await props.onResolve(run.id, choice?.id));
      if (result && result.choiceId === (choice?.id ?? null)) setReceipt({ runId: run.id, name: expeditionName(run), result });
      else setFeedback({ target, text: 'Выдача пока не подтверждена полными данными. Обнови колонию и проверь сохранённый результат.', error: true });
    } catch (error) { setFeedback({ target, text: error instanceof Error ? error.message : 'Не удалось получить результат экспедиции.', error: true }); }
    finally { guard.current = false; setPending(null); }
  }

  return <section className="card expeditionsPanel" aria-labelledby={`${id}-title`} data-expeditions-panel="">
    <div className="xpHeading"><div><h2 id={`${id}-title`}><GameIcon name="rocket" size={22} /> Экспедиции</h2></div><BuildingArt type="expedition_center" /></div>
    <div className="xpSlots">
      <span>Свободно слотов <strong>{Math.max(0, slots - activeCount)} из {slots}</strong></span>
      {returnedCount > 0 && <small>Забери добычу, чтобы освободить слот.</small>}
    </div>
    <MechanicGuide title="Как проходят экспедиции" steps={[
      'Наука нужна для исследований, а за коллекцию из четырёх разных артефактов полагается рамка.',
      'Просмотр маршрутов бесплатный. Кнопка «Отправить экспедицию» списывает указанную стоимость запуска и занимает один слот.',
      'После возвращения забери всю добычу. Если встретилось событие, выбери решение: его стоимость и итоговая награда показаны у кнопки.',
      'Добыча ждёт получения и не пропадает за время отсутствия. При нехватке места освободи склад; слот останется занят до получения результата.',
    ]} />
    {!props.featureEnabled && <div className="xpPause" role="status">Новые запуски временно приостановлены. Результаты отправленных экспедиций можно получить.</div>}
    {receipt && <div className="xpReceipt" ref={receiptRef} tabIndex={-1} data-expedition-receipt={receipt.runId} role="status"><strong><GameIcon name="check" size={16} /> «{receipt.name}» завершена</strong><Receipt result={receipt.result} onArtifacts={props.onArtifacts} />
      {props.onJournal && <div className="xpResearchReturn">
        <p>Пилот передал запись с борта. {props.completedResearch?.includes('extraction_ai') ? 'Теперь можно сверить её с записью из шахты.' : 'Проверь, что услышали шахтёры.'}</p>
        <button type="button" className="miniButton" disabled={locked} onClick={props.onJournal}>К журналу смены<GameIcon name="arrow" size={14} /></button>
      </div>}
      {Number(receipt.result.science) > 0 && <div className="xpResearchReturn"><p>{props.researchGoal ? `Дальше по плану — «${props.researchGoal.name}».` : 'Наука зачислена.'}</p><button type="button" className="miniButton" disabled={locked} onClick={() => props.onResearch(props.researchGoal?.key)}>К исследованиям<GameIcon name="arrow" size={14} /></button></div>}
    </div>}
    {feedback?.target.startsWith('resolve:') && !runs.some((run) => feedback.target.startsWith(`resolve:${run.id}:`)) && notice(feedback.target)}

    {runs.length > 0 && <div className="xpRuns" aria-label="Отправленные экспедиции">{runs.map((run) => {
      const endsAt = new Date(run.completes_at).getTime();
      const elapsed = Number.isFinite(endsAt) && endsAt <= now;
      const hasReward = run.baseReward && typeof run.baseReward === 'object' && !Array.isArray(run.baseReward);
      const eventChoices = Array.isArray(run.event?.choices) ? run.event.choices : [];
      const quote = quoteExpeditionSettlement(run.baseReward ?? {}, {}, {}, props.resources, props.capacities);
      const claimTarget = `resolve:${run.id}:`;
      return <article className={`xpRun is-${run.status}`} key={run.id} ref={run.id === attentionRunId ? attentionRunRef : undefined} tabIndex={run.id === attentionRunId ? -1 : undefined} data-expedition-run={run.id} aria-labelledby={`${id}-${run.id}`}>
        <div className="xpRunHeading"><h3 id={`${id}-${run.id}`}><GameIcon name="rocket" size={16} />{expeditionName(run)}</h3><span>{run.status === 'active' ? 'В пути' : run.status === 'event' ? 'Нужно решение' : 'Вернулась'}</span></div>
        {run.status === 'active' ? <div className="xpRunWait"><GameIcon name="clock" size={16} /><span>{elapsed ? 'Время вылета вышло. Обнови данные, чтобы проверить возвращение.' : Number.isFinite(endsAt) ? `До возвращения: ${duration((endsAt - now) / 1000)}.` : 'Обнови данные, чтобы проверить время возвращения.'}</span>{(elapsed || !Number.isFinite(endsAt)) && <button className="miniButton" type="button" disabled={locked} onClick={props.onRefresh}>Проверить возвращение</button>}</div> : !hasReward ? <div className="xpRunWait"><span>Обнови данные, чтобы увидеть точную добычу перед получением.</span><button type="button" className="miniButton" disabled={locked} onClick={props.onRefresh}>Обновить добычу</button></div> : <>
          <div className="xpReturnedLoot"><span className="xpMetaLabel">Добыча экспедиции</span><Amounts value={run.baseReward} empty="Без ресурсной добычи" /><ArtifactNames ids={[run.baseArtifactId]} /></div>
          {run.status === 'ready' && <><ScienceDevelopment range={[quote.reward.science, quote.reward.science]} resources={props.resources} goal={props.researchGoal} busy={locked} onResearch={props.onResearch} /><ClaimWarnings quote={quote} runId={run.id} panel={props} disabled={locked} /><button type="button" className="action xpClaim" disabled={locked || !quote.canClaim} data-expedition-action={`claim:${run.id}`} onClick={() => void resolve(run)}>{pending === claimTarget ? 'Получаем добычу…' : 'Забрать всю добычу'}<GameIcon name="arrow" size={16} /></button>{notice(claimTarget)}</>}
          {run.status === 'event' && run.event && eventChoices.length > 0 && <div className="xpEvent"><h4>{run.event.title}</h4><p>{run.event.description}</p><div className="xpEventChoices">{eventChoices.map((choice: any) => {
            const settlement = quoteExpeditionSettlement(run.baseReward, choice.reward ?? {}, choice.cost ?? {}, props.resources, props.capacities);
            const target = `resolve:${run.id}:${choice.id}`;
            return <article className="xpEventChoice" key={choice.id} data-expedition-choice={choice.id}>
              <h5>{choice.title}</h5><div className="xpChoiceExchange"><div><span className="xpMetaLabel">Спишется за решение</span><Amounts value={choice.cost} /></div><div><span className="xpMetaLabel">Дополнительно за решение</span><Amounts value={choice.reward} empty="Без ресурсной награды" /><ArtifactNames ids={[choice.reward?.artifactId]} /></div></div>
              <div className="xpChoiceTotal"><span className="xpMetaLabel">Получишь всего</span><Amounts value={settlement.reward} empty="Без ресурсной награды" /><ArtifactNames ids={[run.baseArtifactId, choice.reward?.artifactId]} /></div>
              <ScienceDevelopment range={[settlement.reward.science, settlement.reward.science]} resources={props.resources} goal={props.researchGoal} busy={locked} onResearch={props.onResearch} />
              <ClaimWarnings quote={settlement} runId={run.id} cost={choice.cost ?? {}} panel={props} disabled={locked} /><button type="button" className="action secondary xpClaim" disabled={locked || !settlement.canClaim} aria-label={`Принять решение: ${choice.title}`} data-expedition-action={`${run.id}:${choice.id}`} onClick={() => void resolve(run, choice)}>{pending === target ? 'Применяем решение…' : 'Выбрать и получить добычу'}<GameIcon name="arrow" size={15} /></button>{notice(target)}
            </article>;
          })}</div></div>}
          {run.status === 'event' && (!run.event || eventChoices.length === 0) && <div className="xpFeedback isError"><span>Решения события пока недоступны. Обнови данные перед выбором.</span><button type="button" className="miniButton" disabled={locked} onClick={props.onRefresh}>Обновить событие</button></div>}
        </>}
      </article>;
    })}</div>}

    <div className="xpCatalog"><h3>Выбрать маршрут</h3>{catalog.length === 0 && <div className="xpRunWait"><span>Список маршрутов пока недоступен.</span><button type="button" className="miniButton" disabled={locked} onClick={props.onRefresh}>Обновить маршруты</button></div>}{catalog.map((option) => {
      const launchQuote = quoteExpeditionSettlement({}, {}, option.cost ?? {}, props.resources, props.capacities);
      const shortages = launchQuote.shortages;
      const missingResources = entries(shortages).length > 0;
      const hqLocked = props.hqLevel < Number(option.unlockHq ?? 3);
      const centerLocked = !data.enabled;
      const researchLocked = !hqLocked && !centerLocked && !option.unlocked && option.requiredResearch;
      const researchName = RESEARCH_TREE.find((item) => item.key === option.requiredResearch)?.name ?? 'нужная технология';
      const gateText = accessLocked ? `Нужно исследование «${FEATURE_RESEARCH.expeditions.name}».` : hqLocked ? `Нужна база ур. ${option.unlockHq}.` : centerLocked ? 'Нужен действующий центр экспедиций.' : researchLocked ? `Нужно исследование «${researchName}».` : !option.unlocked ? String(option.lockReason ?? 'Маршрут пока недоступен.').replace(/HQ(\d+)/g, 'база ур. $1') : '';
      const target = `start:${option.key}`;
      const reward = record(option.reward);
      const scienceRange = expeditionScienceRange(reward.science, props.completedResearch);
      const isFocused = !!focusedArtifact && option.key === props.artifactFocus?.routeKey;
      const routeFinds = option.artifactChance === 0 ? [] : ARTIFACTS.flatMap(artifact => {
        const chance = artifactDropChance(option.key, artifact.id);
        return chance > 0 ? [{ artifact, chance }] : [];
      });
      return <article className={`xpRoute${isFocused ? ' isArtifactTarget' : ''}`} key={option.key} ref={isFocused ? focusedRouteRef : undefined} tabIndex={isFocused ? -1 : undefined} data-expedition-catalog={option.key} aria-labelledby={`${id}-route-${option.key}`}>
        <div className="xpRouteHeading"><h4 id={`${id}-route-${option.key}`}><GameIcon name="rocket" size={18} />{option.name}</h4><span><GameIcon name="clock" size={13} />{duration(Number(option.durationSec ?? 0))}</span></div>
        {ROUTE_PURPOSE[option.key] && <p className="xpRoutePurpose">{ROUTE_PURPOSE[option.key]}</p>}
        {isFocused && <div className="xpArtifactTarget"><ArtifactArt artifactId={focusedArtifact.id} size={40} /><div><strong>Ищем: {focusedArtifact.name}</strong><span>Шанс за вылет {percent(artifactDropChance(option.key, focusedArtifact.id))}%.</span>{props.onArtifacts && <button type="button" className="miniButton" onClick={() => props.onArtifacts?.(focusedArtifact.id)}>К коллекции<GameIcon name="arrow" size={13} /></button>}</div></div>}
        <div className="xpRouteRewards"><span className="xpMetaLabel">Добыча без событий</span><div>{['ore', 'credits'].flatMap((resource) => Array.isArray(reward[resource]) ? [<GameAmount key={resource} resource={resource}>{number(Number(reward[resource][0]))}–{number(Number(reward[resource][1]))}</GameAmount>] : [])}{scienceRange ? <GameAmount resource="science">{number(scienceRange[0])}–{number(scienceRange[1])}</GameAmount> : <span>Обнови исследования для расчёта науки.</span>}</div>
          {Array.isArray(reward.crystals) && Number(reward.crystalsChance) > 0 && <small><GameAmount resource="crystals">{number(Number(reward.crystals[0]))}–{number(Number(reward.crystals[1]))}</GameAmount> · шанс {Math.round(Number(reward.crystalsChance) * 100)}%</small>}
        </div>
        <div className="xpLaunchCost"><span className="xpMetaLabel">Цена запуска</span><Amounts value={option.cost} /></div>
        {gateText && <div className="xpGate"><span>{gateText}</span>{accessLocked ? <button type="button" className="miniButton" disabled={locked} onClick={() => props.onResearch(FEATURE_RESEARCH.expeditions.researchKey)}>Показать исследование</button> : hqLocked ? <button type="button" className="miniButton" disabled={locked} onClick={props.onUpgradeHq}>Показать улучшение базы</button> : centerLocked ? <button type="button" className="miniButton" disabled={locked} onClick={props.onBuild}>Показать центр экспедиций</button> : researchLocked ? <button type="button" className="miniButton" disabled={locked} onClick={() => props.onResearch(option.requiredResearch)}>Показать исследование</button> : null}</div>}
        {missingResources && <div className="xpWarning"><span>Не хватает для запуска:</span><Amounts value={shortages} /></div>}
        {!launchQuote.canClaim && !missingResources && <div className="xpFeedback isError"><span>Цена запуска неизвестна.</span><button type="button" className="miniButton" disabled={locked} onClick={props.onRefresh}>Обновить маршруты</button></div>}
        {slotsFull && <div className="xpLaunchBlocker"><span>{returnedCount > 0 ? 'Забери добычу, чтобы освободить слот.' : 'Слот освободится после получения добычи.'}</span>{attentionRunId && <button type="button" className="miniButton" onClick={() => focusCard(attentionRunRef.current)}>{returnedCount > 0 ? 'К вернувшейся экспедиции' : 'Показать вылеты'}<GameIcon name="arrow" size={14} /></button>}</div>}
        <button type="button" className="action secondary xpLaunch" disabled={locked || accessLocked || !props.featureEnabled || !option.unlocked || centerLocked || hqLocked || slotsFull || !launchQuote.canClaim} data-expedition-start={option.key} onClick={() => void start(option)}>{pending === target ? 'Отправляем…' : !props.featureEnabled ? 'Запуски приостановлены' : gateText ? 'Маршрут пока недоступен' : slotsFull ? 'Все слоты заняты' : missingResources ? 'Не хватает ресурсов' : 'Отправить экспедицию'}<GameIcon name="arrow" size={15} /></button>
        {notice(target)}
        <details className="xpRouteDetails"><summary>Находки и наука<GameIcon name="arrow" size={14} /></summary><p>{option.description}</p>
          <ScienceDevelopment range={scienceRange} resources={props.resources} goal={props.researchGoal} busy={locked} onResearch={props.onResearch} />
          <div className="xpProbabilities"><span><GameIcon name="artifact_lens" size={18} />Любой артефакт: {Math.round(Number(option.artifactChance ?? 0) * 100)}%</span><span>Шанс события: {Math.round(Number(option.eventChance ?? 0) * 100)}%</span></div>
          {routeFinds.length > 0 && <><ul className="xpRouteFinds" aria-label="Основные находки и шанс за вылет">{routeFinds.map(({ artifact, chance }) => {
            const count = artifactCounts.get(artifact.id) ?? 0;
            const content = <><ArtifactArt artifactId={artifact.id} size={28} /><span className="xpFindName"><strong>{artifact.name}</strong><small>{collectionKnown ? count > 0 ? `В коллекции: ${count.toLocaleString('ru-RU')}` : 'Ещё не найден' : 'Основная находка'}</small></span><span className="xpFindChance">{percent(chance)}%</span></>;
            return <li key={artifact.id}>{props.onArtifacts ? <button type="button" className="xpFindLink" aria-label={`Показать в коллекции: ${artifact.name}`} onClick={() => props.onArtifacts?.(artifact.id)}>{content}<GameIcon name="arrow" size={13} /></button> : <div className="xpFindLink">{content}</div>}</li>;
          })}</ul><p>Проценты указаны за один вылет, находка не гарантирована. Дополнительные предметы событий сюда не входят.</p></>}
          <p>{props.completedResearch ? props.completedResearch.includes('signal_analysis') ? '«Спектральный анализ» уже учтён в показанной науке: +15% с округлением вниз.' : '«Спектральный анализ» увеличит базовую науку новых вылетов на 15% с округлением вниз.' : 'Обнови исследования, чтобы уточнить научную награду нового вылета.'} Награды событий этим бонусом не умножаются. Уже отправленные вылеты сохраняют добычу, рассчитанную при запуске.</p><p>Точная добыча станет известна после возвращения. {props.completedResearch && !props.completedResearch.includes('signal_analysis') && <button type="button" className="miniButton" disabled={locked} onClick={() => props.onResearch('signal_analysis')}>Показать «Спектральный анализ»<GameIcon name="arrow" size={13} /></button>}</p></details>
      </article>;
    })}</div>

    {recent.length > 0 && <details className="xpHistory"><summary>Последние возвращения · {recent.length}</summary><ol>{recent.map((run) => {
      const result = record(run.result);
      return <li key={run.id} data-expedition-recent={run.id}><strong>{expeditionName(run)}</strong>{Object.keys(result).length ? <Receipt result={result} onArtifacts={props.onArtifacts} /> : <p>Результат получен ранее. Подробная выдача для этой старой экспедиции не сохранена.</p>}</li>;
    })}</ol></details>}
  </section>;
}
