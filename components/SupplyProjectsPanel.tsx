'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { GameAmount, GameIcon } from '@/components/GameIcon';
import { SupplyPicker, type SupplyComparison } from '@/components/SupplyPicker';
import { SupplySchedule } from '@/components/SupplySchedule';
import { supplyTiming, type TimingSnapshot } from '@/lib/game/supply-timing';
import { projectForecast } from '@/lib/game/project-forecast';
import { ShipmentPlan } from '@/components/ShipmentPlan';
import type { CargoSupplyPlan } from '@/lib/game/cargo-supply';
import type { LabOrder } from '@/lib/game/lab-budget';
import { MechanicGuide } from '@/components/MechanicGuide';
import type { SupplyProjectsState } from '@/lib/game/supply-projects';
import { scienceSupplyComparison, type ResearchScienceGoal } from '@/lib/game/research-supply';
import '@/app/supply-projects.css';

type Resource = 'ore' | 'energy' | 'parts';
type Props = SupplyComparison & {
  state?: SupplyProjectsState;
  resources: Record<string, unknown>;
  queuedParts?: number;
  ownerKey: string;
  selectedProjectKey?: string | null;
  onSelectProject: (key: string) => void;
  busy: boolean;
  onAction: (body: Record<string, unknown>) => Promise<any>;
  onBuildLogistics: () => void;
  onUpgradeHq?: () => void;
  game?: TimingSnapshot;
  cargoDraft?: (CargoSupplyPlan & { requestId: number }) | null;
  onReturnToCargo?: () => void;
  onProduction: (order?: LabOrder, direct?: boolean) => void;
  onContracts?: () => void;
  onJournal?: () => void;
  onAddress?: () => void;
  onOpenCollection?: () => void;
  researchGoal?: ResearchScienceGoal | null;
  onResearch?: (key?: string) => void;
  onRefresh: () => void;
};
type Feedback = { projectKey: string; text: string; error: boolean; claimed?: boolean; cargoRequest?: number; scienceClaimed?: boolean };
const RESOURCE_ORDER: Resource[] = ['parts', 'ore', 'energy'];
const RESOURCE_LABELS: Record<Resource, string> = { ore: 'Руда', energy: 'Энергия', parts: 'Детали' };
const RESOURCE_UNITS: Record<Resource, string> = { ore: 'руды', energy: 'энергии', parts: 'деталей' };
const TITLES: Record<string, string> = {
  title_cargo_dispatcher: 'Диспетчер лунного конвоя',
  title_polar_engineer: 'Исследователь полюса',
  title_dawn_founder: 'Основатель Рассвета',
};
const n = (value: unknown) => Math.max(0, Number(value ?? 0)).toLocaleString('ru-RU');
function receiptId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64; bytes[8] = (bytes[8] & 63) | 128;
  const hex = [...bytes].map(value => value.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
function rewardAmounts(reward: { credits: number; science: number; crystals: number; cosmeticIds: string[] }) {
  return <><span className="supplyAmounts">{(['credits', 'science', 'crystals'] as const).filter(resource => reward[resource] > 0).map(resource => <GameAmount key={resource} resource={resource}>{n(reward[resource])}</GameAmount>)}</span>{reward.cosmeticIds.length > 0 && <small className="supplyTitleReward"><GameIcon name="trophy" size={14} />{reward.cosmeticIds.map(id => TITLES[id] ?? 'Памятный титул').join(' · ')}</small>}</>;
}

/** Planning is local. Every shipment and reward requires a separate explicit action. */
export function SupplyProjectsPanel(props: Props) {
  const id = useId();
  const [resource, setResource] = useState<Resource>('parts');
  const [draft, setDraft] = useState({ key: '', text: '' });
  const [pending, setPending] = useState('');
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const receipts = useRef(new Map<string, string>());
  const guard = useRef(false);
  const requestSequence = useRef(0);
  const owner = useRef(props.ownerKey);
  owner.current = props.ownerKey;
  const target = props.targets?.find(item => item.id === props.targetId);
  const project = props.state?.projects.find(item => item.id === props.selectedProjectKey)
    ?? props.state?.projects.find(item => !item.completed) ?? props.state?.projects[0];
  const stage = project && !project.completed ? project.stages[project.stageIndex] : null;
  const locked = props.busy || Boolean(pending);
  const remaining = Math.max(0, Number(project?.remaining[resource] ?? 0));
  const formPrefix = `${props.ownerKey}:${project?.id}:${project?.stageIndex}:`;
  const formKey = formPrefix + resource;
  const cargo = props.cargoDraft;
  const cargoSent = cargo && feedback?.projectKey === cargo.projectKey && feedback.cargoRequest === cargo.requestId;
  const cargoExpired = cargo && (cargoSent || cargo.projectKey !== project?.id || cargo.stageIndex !== project?.stageIndex ||
    !stage || project?.ready || !props.state?.unlocked || !Number.isSafeInteger(cargo.amount) || cargo.amount < 1 ||
    !(Number(props.resources[cargo.resource]) >= cargo.amount) || !(Number(project?.remaining[cargo.resource]) >= cargo.amount));
  const appliedCargo = useRef<number | null>(null);
  const shipment = useRef<HTMLFormElement>(null);
  const receipt = useRef<HTMLDivElement>(null);
  function fill(key: Resource, amount: number) {
    setResource(key);
    setDraft({ key: formPrefix + key, text: String(amount) });
  }
  const available = Math.max(0, Math.floor(Number(props.resources[resource] ?? 0)));
  const amountText = draft.key === formKey ? draft.text : String((Math.min(available, remaining) || remaining) || '');
  const validAmount = /^[1-9]\d*$/.test(amountText) && Number.isSafeInteger(Number(amountText)) && Number(amountText) <= 1_000_000;
  const requested = validAmount ? Number(amountText) : 0;
  const accepted = Math.min(requested, remaining);
  const shortage = Math.max(0, accepted - available);
  const deliveryIssue = remaining <= 0 ? 'Этот ресурс уже доставлен. Выбери другой.' : !validAmount ? 'Введи целое число от 1 до 1 000 000.' : '';
  const requiredParts = Math.max(0, Number(project?.remaining.parts ?? 0));
  const stockParts = Math.max(0, Math.floor(Number(props.resources.parts ?? 0)));
  const queuedParts = Math.max(0, Math.floor(Number(props.queuedParts ?? 0)));
  const forecast = target && project && props.state?.unlocked && !cargo
    ? projectForecast(project, props.resources, target.cost, queuedParts) : null;
  const schedules = useMemo(() => {
    if (!target || !props.game || !props.state?.available || cargo) return null;
    return {
      direct: supplyTiming(props.game, null, target.cost),
      projects: new Map(props.state.projects.filter(p => !p.completed)
        .map(p => [p.id, supplyTiming(props.game, p, target.cost)])),
    };
  }, [props.game, props.state, target, cargo]);
  const timing = project && schedules?.projects.get(project.id);
  const direct = target && schedules?.direct
    ? <SupplySchedule direct onContracts={props.onContracts} plan={schedules.direct} target={target} busy={locked}
        onProduction={order => props.onProduction(order, true)} /> : null;
  const spare = forecast?.unreserved[resource] ?? 0;
  const missingParts = Math.max(0, requiredParts - stockParts - queuedParts);
  const stageScience = stage && Number.isSafeInteger(stage.reward.science) && stage.reward.science > 0 ? stage.reward.science : 0;
  const researchScience = props.researchGoal && stageScience > 0 ? scienceSupplyComparison({
    currentScience: props.resources.science, requiredScience: props.researchGoal.science, rewardScience: stageScience,
  }) : null;
  const nextResource = RESOURCE_ORDER.find(key => Number(project?.remaining[key] ?? 0) > 0 && Number(props.resources[key] ?? 0) >= 1)
    ?? RESOURCE_ORDER.find(key => Number(project?.remaining[key] ?? 0) > 0);
  const supplyLockReason = props.state?.lockReason === 'hq' ? `Для поставок нужен центр колонии ур. ${props.state.requiredHq}.`
    : props.state?.logistics ? `Поставки возобновятся, когда логистический центр ${props.state.logistics.status === 'upgrading' ? 'завершит улучшение' : 'будет построен'}.`
    : 'Для поставок нужен работающий логистический центр.';

  useEffect(() => {
    requestSequence.current++;
    guard.current = false; setPending(''); setFeedback(null); setResource('parts'); setDraft({ key: '', text: '' });
  }, [props.ownerKey]);
  useEffect(() => {
    setResource(RESOURCE_ORDER.find(key => Number(project?.remaining[key] ?? 0) > 0 && Number(props.resources[key] ?? 0) >= 1)
      ?? RESOURCE_ORDER.find(key => Number(project?.remaining[key] ?? 0) > 0) ?? 'parts');
    setDraft({ key: '', text: '' });
  }, [props.ownerKey, project?.id, project?.stageIndex, cargo?.requestId]);

  useEffect(() => {
    if (!cargo) {
      if (appliedCargo.current !== null) setFeedback(null);
      appliedCargo.current = null;
      return;
    }
    if (cargoExpired || appliedCargo.current === cargo.requestId) return;
    appliedCargo.current = cargo.requestId;
    fill(cargo.resource, cargo.amount);
    shipment.current?.scrollIntoView({ block: 'center' });
  }, [cargo?.requestId, cargoExpired]);
  useEffect(() => {
    if (feedback && (feedback.claimed || cargo || feedback.error)) receipt.current?.scrollIntoView({ block: 'nearest' });
  }, [feedback]);

  async function act(action: 'deliver' | 'claim') {
    if (!project || !stage || project.completed || !props.state?.available || locked || guard.current) return;
    if (action === 'deliver' && (cargoExpired || !props.state.unlocked || deliveryIssue || shortage > 0 || accepted <= 0 || project.ready)) return;
    if (action === 'claim' && !project.ready) return;
    const body = { action, projectKey: project.id, definitionVersion: project.version, expectedStage: project.stageIndex,
      ...(action === 'deliver' ? { resource, amount: requested } : {}) };
    const storageKey = `colony:supply:${props.ownerKey}:${JSON.stringify(body)}`;
    const capturedOwner = props.ownerKey, capturedProject = project.id, capturedStage = project.stageIndex;
    const sequence = ++requestSequence.current;
    guard.current = true; setPending(action); setFeedback(null);
    try {
      let requestId = receipts.current.get(storageKey);
      if (!requestId) {
        try { requestId = sessionStorage.getItem(storageKey) ?? undefined; } catch { /* Keep the receipt in memory if storage is unavailable. */ }
        if (!requestId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId)) requestId = receiptId();
        receipts.current.set(storageKey, requestId);
        try { sessionStorage.setItem(storageKey, requestId); } catch { /* The current session still retains the receipt. */ }
      }
      const response = await props.onAction({ ...body, requestId });
      if (owner.current !== capturedOwner || requestSequence.current !== sequence) return;
      const result = response?.result;
      const identityMatches = result?.projectKey === capturedProject && result?.definitionVersion === body.definitionVersion;
      const acknowledged = identityMatches && (action === 'deliver'
        ? result.stageIndex === capturedStage && result.resource === resource && Number.isSafeInteger(result.accepted)
          && result.accepted > 0 && result.accepted <= requested && result.accepted <= accepted
        : result.claimedStage === capturedStage && result.stageIndex === capturedStage + 1);
      if (!acknowledged) throw new Error('Подтверждение поставки не получено. Обнови проект и проверь результат.');
      const text = action === 'claim' ? `Награда этапа ${capturedStage + 1} получена. ${capturedStage + 1 >= project.stages.length ? 'Проект завершён. Все его награды получены.' : 'Следующий этап открыт.'}`
        : `Доставлено ${n(result.accepted)} ${RESOURCE_UNITS[resource]}. Поставка сохранена.`;
      setFeedback({ projectKey: capturedProject, text, error: false, cargoRequest: action === 'deliver' ? cargo?.requestId : undefined, claimed: action === 'claim', scienceClaimed: action === 'claim' && stageScience > 0 });
      receipts.current.delete(storageKey);
      try { sessionStorage.removeItem(storageKey); } catch { /* A stale receipt can only replay its original result. */ }
    } catch (cause) {
      if (owner.current === capturedOwner && requestSequence.current === sequence) setFeedback({ projectKey: capturedProject,
        text: cause instanceof Error ? cause.message : 'Не удалось выполнить действие. Обнови колонию и попробуй снова.', error: true });
    } finally {
      if (owner.current === capturedOwner && requestSequence.current === sequence) { guard.current = false; setPending(''); }
    }
  }

  return <section className="card supplyProjects" data-supply-projects aria-labelledby={`${id}-title`}>
    <div className="cardTitleRow"><div><h2 id={`${id}-title`}><GameIcon name="contracts" size={22} />Проекты снабжения</h2></div><span className="supplyNoDeadline"><GameIcon name="check" size={14} />Без срока</span></div>
    {!props.state?.available ? <div className="supplyNotice" role="status"><p>Проекты появятся после обновления сервера. Существующие запасы сохраняются.</p><button type="button" className="miniButton" disabled={locked} onClick={props.onRefresh}>Проверить проекты</button></div> : <>
      {!props.state.unlocked && <div className="supplyNotice" data-supply-lock><GameIcon name="lock" size={20} /><div><strong>{props.state.lockReason === 'hq' ? `Нужен центр колонии ур. ${props.state.requiredHq}` : props.state.logistics ? `Логистический центр ${props.state.logistics.status === 'upgrading' ? 'улучшается' : 'строится'}` : 'Нужен логистический центр'}</strong><p>Прогресс сохранён. Готовые награды можно забрать.</p>{props.state.logistics?.completesAt && <small>Готовность: {new Date(props.state.logistics.completesAt).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</small>}
        {props.state.lockReason === 'hq' ? props.onUpgradeHq && <button type="button" className="miniButton" disabled={locked} onClick={props.onUpgradeHq}>К центру колонии</button> : !props.state.logistics ? <button type="button" className="miniButton" disabled={locked} onClick={props.onBuildLogistics}>Построить логистический центр</button> : <button type="button" className="miniButton" disabled={locked} onClick={props.onRefresh}>Проверить готовность</button>}</div></div>}
      <SupplyPicker projects={props.state.projects} selected={project?.id} busy={locked}
        timings={schedules?.projects} direct={direct}
        resources={props.resources} queuedParts={queuedParts} onSelect={props.onSelectProject}
        targets={props.targets} targetId={props.targetId} onSelectTarget={props.onSelectTarget} onOpenTarget={props.onOpenTarget} />
      {project && <>
        <div className="supplyProjectHeading"><GameIcon name={project.icon} size={36} /><div><h3>{project.name}</h3></div></div>
        {project.completed ? <div className="supplyCompleted" role="status"><GameIcon name="trophy" size={26} /><div><strong>Проект завершён</strong><p>{props.game?.offlineDemo ? 'Титул получен в этой игре.' : 'Новый титул доступен в разделе «Моё оформление».'}</p>{project.completedAt && <small>{new Date(project.completedAt).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })}</small>}{props.onOpenCollection && project.stages.some(item => item.reward.cosmeticIds.length > 0) && <button type="button" className="miniButton supplyCollectionLink" disabled={locked} onClick={props.onOpenCollection}><GameIcon name="palette" size={15} />Моё оформление<GameIcon name="arrow" size={14} /></button>}</div></div> : stage && <>
          <div className="supplyStageHeading"><span>Этап {project.stageIndex + 1}/{project.stages.length}</span><h4>{stage.name}</h4></div>
          <div className="supplyProgressList">{RESOURCE_ORDER.map(key => {
            const total = Number(stage.requirements[key]), supplied = Number(project.delivered[key]);
            return total > 0 ? <div className="supplyResourceProgress" key={key}><div><GameAmount resource={key}>{n(supplied)} / {n(total)}</GameAmount><span>{supplied >= total ? 'Доставлено' : `Осталось ${n(project.remaining[key])}`}</span></div><div className="supplyProgressBar" role="progressbar" aria-label={`${RESOURCE_LABELS[key]}: доставлено`} aria-valuemin={0} aria-valuemax={total} aria-valuenow={Math.min(total, supplied)}><i style={{ width: `${Math.min(100, supplied / total * 100)}%` }} /></div></div> : null;
          })}</div>
          <div className="supplyStageReward"><span>Награда этого этапа</span>{rewardAmounts(stage.reward)}</div>
          {target && timing && <SupplySchedule onContracts={props.onContracts} key={formPrefix} plan={timing} target={target}
            busy={locked} onProduction={props.onProduction} />}
          {stageScience > 0 && <details className="gameDetails" key={`${project.id}:${project.stageIndex}`}>
            <summary>Как награда поможет исследованиям</summary>
            <div className="supplyResearchBridge" data-supply-research-bridge>
              {props.researchGoal && researchScience ? <>
                <p>Следующая технология в плане «{props.researchGoal.name}»</p>
                {researchScience.currentGap > 0 ? <div>
                  <span>Не хватает <GameAmount resource="science">{n(researchScience.currentGap)}</GameAmount></span>
                  {researchScience.afterGap > 0
                    ? <span>После награды останется накопить <GameAmount resource="science">{n(researchScience.afterGap)}</GameAmount></span>
                    : <span>После награды науки хватит.</span>}
                </div> : <p>Науки уже хватает.</p>}
              </> : <p>Потрать науку на новые рецепты, улучшение добычи или расширение склада.</p>}
              <small>Наука поступит, когда заберёшь награду за этап.</small>
              {props.onResearch && <button type="button" className="miniButton" disabled={locked} onClick={() => props.onResearch?.(props.researchGoal?.key)}>{props.researchGoal ? 'К технологии' : 'Выбрать технологию'}<GameIcon name="arrow" size={14} /></button>}
              <small>Запуск исследования оплачивается отдельно.</small>
            </div>
          </details>}
          {!project.ready && requiredParts > 0 && <div className="supplyPartsPlan" data-supply-parts-plan>
            <strong><GameIcon name="foundry" size={17} />Детали для этого этапа</strong>
            <div><span>Ещё доставить <GameAmount resource="parts">{n(requiredParts)}</GameAmount></span><span>На складе <GameAmount resource="parts">{n(stockParts)}</GameAmount></span>{queuedParts > 0 && <span>В оплаченных очередях <GameAmount resource="parts">{n(queuedParts)}</GameAmount></span>}</div>
            <p>{stockParts >= requiredParts ? 'Деталей на складе хватает.'
              : missingParts > 0 ? <>Ещё произвести: <GameAmount resource="parts">{n(missingParts)}</GameAmount>. {stockParts > 0 ? 'Часть со склада можно доставить уже сейчас.' : 'Сейчас на складе нет деталей для отправки.'}</>
                : 'Дождись выдачи деталей из очереди.'}</p>
            <ShipmentPlan game={props.game} project={project} busy={locked || !!cargoExpired} onFill={fill} onProduction={props.onProduction}>
            {stockParts < requiredParts && <button type="button" className="miniButton" disabled={locked} onClick={() => props.onProduction()}>{missingParts > 0 ? 'Рассчитать недостающие детали' : 'Проверить очереди цехов'}<GameIcon name="arrow" size={14} /></button>}
            <small>Расчёт на весь этап. Плавка оплачивается отдельно.</small>
            </ShipmentPlan>
          </div>}
          {project.ready ? <div className="supplyClaim"><p><GameIcon name="check" size={16} />Все ресурсы доставлены. {project.stageIndex + 1 < project.stages.length ? 'Забери награду, чтобы открыть следующий этап.' : 'Забери последнюю награду, чтобы завершить проект.'}</p><button type="button" className="action" disabled={locked} onClick={() => { void act('claim'); }}>{pending === 'claim' ? 'Получаем…' : 'Забрать награду этапа'}</button>{props.busy && !pending && <p className="supplyHint" role="status">Дождись завершения текущего действия колонии.</p>}</div> : cargoSent ? null : <form ref={shipment} className="supplyShipment" onSubmit={event => { event.preventDefault(); void act('deliver'); }}>
            {cargo && !cargoSent && <div className="supplyNotice"><div>
              <strong>Место для груза экспедиции</strong>
              <p>{cargoExpired ? 'Условия изменились. Вернись к экипажу и проверь груз.' : 'Проверь количество. Ресурсы спишутся по кнопке «Доставить».'}</p>
              <button type="button" className="miniButton" data-cargo-return disabled={locked} onClick={props.onReturnToCargo}>Вернуться к грузу</button>
            </div></div>}
            <fieldset disabled={locked}><legend>Что доставить</legend><div className="supplyResourceChoices">{RESOURCE_ORDER.map(key => <label key={key} className={key === resource ? 'isSelected' : ''}><input type="radio" name={`${id}-resource`} value={key} checked={key === resource} onChange={() => setResource(key)} /><GameIcon name={key} size={23} /><span>{RESOURCE_LABELS[key]}</span>{Number(project.remaining[key]) <= 0 && <GameIcon name="check" size={13} />}</label>)}</div></fieldset>
            <label className="supplyAmountLabel" htmlFor={`${id}-amount`}>Количество<input id={`${id}-amount`} inputMode="numeric" autoComplete="off" value={amountText} maxLength={7} disabled={locked || remaining <= 0} onChange={event => setDraft({ key: formKey, text: event.target.value })} aria-describedby={`${id}-shipment-help`} /></label>
            <div className="supplyAmountShortcuts"><button type="button" className="miniButton" disabled={locked || remaining <= 0} onClick={() => setDraft({ key: formKey, text: String(remaining) })}>Остаток этапа · {n(remaining)}</button><button type="button" className="miniButton" disabled={locked || available <= 0 || remaining <= 0} onClick={() => setDraft({ key: formKey, text: String(Math.min(available, remaining)) })}>Из запасов · {n(Math.min(available, remaining))}</button></div>
            <div className="supplyShipmentSummary" id={`${id}-shipment-help`}><span>В наличии <GameAmount resource={resource}>{n(available)}</GameAmount></span><strong>Спишется <GameAmount resource={resource}>{n(accepted)}</GameAmount></strong>{requested > remaining && remaining > 0 && <small>Этап примет только оставшиеся {n(remaining)} {RESOURCE_UNITS[resource]}.</small>}</div>
            {target && forecast && !shortage && accepted > spare && !deliveryIssue &&
              <div className="targetWarning" data-target-warning>
                <span>На цель «{target.name}» нужно <GameAmount resource={resource}>{n(target.cost[resource])}</GameAmount>.
                  {' '}После поставки на складе останется <GameAmount resource={resource}>{n(available - accepted)}</GameAmount>.</span>
                {spare > 0 && <button type="button" className="miniButton" data-fill-spare disabled={locked}
                  onClick={() => fill(resource, spare)}>Подставить без ущерба цели <GameAmount resource={resource}>{n(spare)}</GameAmount></button>}
              </div>}
            {deliveryIssue && <p className="supplyHint">{deliveryIssue}</p>}
            {remaining <= 0 && nextResource && <div className="supplyNextResource" data-supply-next-resource><span>Продолжи поставку другим ресурсом.</span><button type="button" className="miniButton" disabled={locked} onClick={() => { setResource(nextResource); setDraft({ key: '', text: '' }); }}>Выбрать: {RESOURCE_LABELS[nextResource]}<GameIcon name="arrow" size={14} /></button><small>Меняется только форма. Отправка — по кнопке «Доставить».</small></div>}
            {shortage > 0 && <div className="supplyShortage" role="status"><span>Для этой партии не хватает <GameAmount resource={resource}>{n(shortage)}</GameAmount></span></div>}
            {!props.state.unlocked && <p className="supplyActionLock"><GameIcon name="lock" size={15} />{supplyLockReason} Уже доставленное сохранено.</p>}
            {props.busy && !pending && <p className="supplyHint" role="status">Дождись завершения текущего действия колонии.</p>}
            <button type="submit" className="action" disabled={locked || !!cargoExpired || !props.state.unlocked || !!deliveryIssue || shortage > 0 || accepted <= 0}>{pending === 'deliver' ? 'Доставляем…' : <>Доставить <GameAmount resource={resource}>{n(accepted)}</GameAmount></>}</button>
            <p className="supplyHint">Можно доставлять частями.</p>
          </form>}
        </>}
        {cargo && !cargoSent && (project.ready || project.completed) && <button type="button" className="miniButton" data-cargo-return disabled={locked} onClick={props.onReturnToCargo}>Вернуться к грузу</button>}
        {feedback?.projectKey === project.id && <div ref={receipt}
          className={`supplyFeedback${feedback.error ? ' isError' : ''}`} role={feedback.error ? 'alert' : 'status'}>
          {feedback.text}
          {cargoSent && <button type="button" className="miniButton" data-cargo-return disabled={locked} onClick={props.onReturnToCargo}>
            Вернуться к грузу<GameIcon name="arrow" size={14} />
          </button>}
          {feedback.error && <button type="button" className="miniButton" disabled={locked} onClick={props.onRefresh}>Обновить колонию</button>}
          {feedback.claimed && project.id === 'polar_lab' && props.onJournal &&
            <button type="button" className="miniButton" disabled={locked} onClick={props.onJournal}>
              К журналу станции<GameIcon name="arrow" size={14} />
            </button>}
          {feedback.claimed && (project.id === 'cargo_route' || project.id === 'dawn_district') && props.onAddress &&
            <button type="button" className="miniButton" disabled={locked} onClick={props.onAddress}>
              К журналу «Первый адрес»<GameIcon name="arrow" size={14} />
            </button>}
          {feedback.claimed && direct}
          {feedback.claimed && target && props.onOpenTarget &&
            <button type="button" className="miniButton" disabled={locked} onClick={() => props.onOpenTarget?.(target)}>
              К цели · {target.name}<GameIcon name="arrow" size={14} />
            </button>}
          {feedback.scienceClaimed && target?.kind !== 'research' && props.onResearch &&
            <button type="button" className="miniButton" disabled={locked} onClick={() => props.onResearch?.(props.researchGoal?.key)}>
              К исследованиям<GameIcon name="arrow" size={14} />
            </button>}
        </div>}
        <details className="supplyStagePlan" key={project.id}><summary>Этапы и награды проекта</summary><p>{project.description}</p><ol>{project.stages.map((item, index) => <li className={index < project.stageIndex ? 'isCompleted' : index === project.stageIndex ? 'isCurrent' : ''} key={index}><div><strong>{index + 1}. {item.name}</strong><small>{index < project.stageIndex ? 'Награда получена' : index === project.stageIndex ? 'Текущий этап' : 'Следующий этап'}</small></div><span className="supplyAmounts">{RESOURCE_ORDER.filter(key => item.requirements[key] > 0).map(key => <GameAmount resource={key} key={key}>{n(item.requirements[key])}</GameAmount>)}</span><div className="supplyPlanReward"><span>Награда</span>{rewardAmounts(item.reward)}</div></li>)}</ol></details>
      </>}
      <MechanicGuide title="Правила поставок" steps={[
        'Выбор цели бесплатный. При смене проекта все поставки сохраняются.',
        'Подойдут свои запасы и покупки с рынка. Можно доставлять частями.',
        'Когда доставишь все ресурсы этапа, забери награду. Следующий этап откроется сразу.',
      ]} />
    </>}
  </section>;
}
