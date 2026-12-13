'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { GameAmount, GameIcon } from '@/components/GameIcon';
import { ContractGoal, TradeImpact } from '@/components/ContractPlan';
import type { SupplyComparison } from '@/components/SupplyPicker';
import { contractPlan, tradeFits } from '@/lib/game/contract-plan';
import type { TimingSnapshot } from '@/lib/game/supply-timing';
import type { LabOrder } from '@/lib/game/lab-budget';
import { ResourceShortage } from '@/components/ResourceShortage';
import { BUILDINGS, HQ_UPGRADES } from '@/lib/game/config';
import { alloyPlan, labReserve, type LabPlan } from '@/lib/game/lab-budget';
import type { FlightExpenses, SignalGoal } from '@/lib/game/signal-plan';
import type { TutorialStep } from '@/lib/game/tutorial';
import { MechanicGuide } from '@/components/MechanicGuide';
import { contractCompletionReceipt } from '@/lib/game/contract-receipt';
import { durationText } from '@/lib/game/format';
import '@/app/rewards-panels.css';

type Props = SupplyComparison & {
  game?: TimingSnapshot;
  onPlan?: () => void;
  onMarket?: () => void;
  onPrepare?: (id: string, order: LabOrder) => void;
  contracts: any[];
  info?: { enabled: boolean; nextAt: string | null };
  buildings: any[];
  resources: Record<string, unknown>;
  labBudget?: LabPlan | null;
  storyGoal?: SignalGoal;
  flightExpenses?: FlightExpenses;
  workshop?: Omit<Parameters<typeof alloyPlan>[0], 'resources' | 'buildings'>;
  tutorial?: { completed?: boolean; current?: (Pick<TutorialStep, 'key' | 'reward'> & { conditionMet: boolean }) | null };
  onMap?: () => void;
  busy: boolean;
  onComplete: (id: string) => Promise<unknown>;
  onBuild: () => void;
  onProduction: () => void;
  onOpenMine?: () => void;
  onRefresh: () => void;
};
type Feedback = { id: string; error: boolean; text: string; resource?: string; amount?: number; credits?: number };

function number(value: unknown) {
  const parsed = typeof value === 'number' || typeof value === 'string' ? Number(value) : 0;
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}
function quantity(value: number) { return value.toLocaleString('ru-RU', { maximumFractionDigits: 1 }); }
function timeLeft(end: number, now: number) {
  return durationText((end - now) / 1000);
}

const hubCost = BUILDINGS.trade_hub.baseBuildCost;

function starterGoal({ buildings, resources, tutorial, labBudget }: Props) {
  const hq = buildings.find(building => building.type === 'hq');
  const level = number(resources.hq_level ?? hq?.level);
  const step = tutorial?.current;
  const firstSold = tutorial?.completed || step?.key === 'hq2' || (step?.key === 'first_contract' && step.conditionMet);
  if (level === 1 && firstSold && hq?.status !== 'upgrading') {
    return { name: 'базы уровня 2', cost: HQ_UPGRADES[2].cost };
  }
  if (level === 2 && !buildings.some(building => building.type === 'research_lab')) {
    return { name: labBudget?.order ? 'предложенной плавки и исследовательского центра' : 'исследовательского центра',
      cost: labReserve(labBudget) };
  }
  return null;
}

function saleWarning(goal: ReturnType<typeof starterGoal>, resource: string, stock: number, amount: number, reward?: TutorialStep['reward']) {
  if (!goal || (resource !== 'ore' && resource !== 'parts')) return null;
  const cost = goal.cost[resource] ?? 0;
  const pending = number(reward?.[resource]);
  // Only count a reward the player can already claim. It cannot fund the sale itself.
  const after = Math.floor(stock - amount) + pending;
  if (after >= cost) return null;
  return <div className="contractForecast">
    После продажи для {goal.name} не хватит <GameAmount resource={resource}>{quantity(cost - after)}</GameAmount>
    {pending > 0 ? ' даже с наградой за задание.' : '.'}
  </div>;
}

function contractTerms(contract: any, resources: Props['resources'], now: number) {
  const contractId = String(contract.id ?? '');
  const amount = number(contract.amount);
  const credits = number(contract.credit_reward);
  const stock = number(resources[contract.resource]);
  const deadline = Date.parse(contract.expires_at ?? '');
  const expired = Number.isFinite(deadline) && deadline <= now;
  const valid = !!contractId && ['ore', 'parts'].includes(contract.resource)
    && Number.isSafeInteger(amount) && amount > 0
    && Number.isSafeInteger(credits) && credits > 0 && Number.isFinite(deadline);
  return { contractId, amount, credits, stock, deadline, expired, valid, ready: valid && !expired && stock >= amount };
}

export function ContractsPanel(props: Props) {
  const id = useId();
  const [clock, setNow] = useState(() => Date.now());
  const tick = Date.parse(String(props.game?.state.last_tick_at ?? '')) || 0;
  const now = Math.max(clock, tick);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [completedIds, setCompletedIds] = useState<Set<string>>(() => new Set());
  const entries = useRef(new Map<string, HTMLElement>());
  const submitGuard = useRef(false);
  const receiptRef = useRef<HTMLDivElement>(null);
  const locked = props.busy || pendingId !== null;
  const activeHub = props.buildings.some((building) => building.type === 'trade_hub' && building.status === 'active');
  const pendingHub = props.buildings.find((building) => building.type === 'trade_hub' && ['building', 'upgrading'].includes(building.status));
  const enabled = activeHub && props.info?.enabled !== false;
  const nextAt = Date.parse(props.info?.nextAt ?? '');
  const hubEnd = Date.parse(pendingHub?.completes_at ?? '');
  const contracts = props.contracts
    .filter(contract => !completedIds.has(String(contract.id)))
    .map(contract => ({ contract, ...contractTerms(contract, props.resources, now) }))
    .sort((a, b) => Number(b.ready) - Number(a.ready) || Number(a.expired) - Number(b.expired));
  const errorInList = feedback?.error && enabled && contracts.some(row => row.contractId === feedback.id);
  const step = props.tutorial?.completed ? null : props.tutorial?.current;
  const firstNeeded = step?.key === 'first_contract' && !step.conditionMet;
  const claimable = step?.conditionMet && (step.key === 'first_contract' || step.key === 'hq2');
  const reward = claimable ? step.reward : undefined;
  const target = !step && props.tutorial?.completed !== false
    ? props.targets?.find(item => item.id === props.targetId) : undefined;
  // Forecast once per settlement or target change. The second hand only checks deadlines.
  const plan = useMemo(() => {
    if (!props.game || !target || !enabled) return null;
    return contractPlan(props.game, target.cost, props.contracts.flatMap(item => {
      const terms = contractTerms(item, props.resources, tick);
      if (!terms.valid || terms.expired || completedIds.has(terms.contractId)) return [];
      return [{ id: terms.contractId, resource: item.resource, amount: terms.amount,
        credits: terms.credits, deadline: terms.deadline }];
    }));
  }, [props.game, props.contracts, props.resources, target, tick, enabled, completedIds]);
  const story = !plan && !step && props.tutorial?.completed !== false ? props.storyGoal : undefined;
  const goal = story ? { name: `цели «${story.name}»`, cost: story.cost } : starterGoal(props);
  const creditGap = Math.max(0, Math.ceil(number(story?.cost.credits) - number(props.resources.credits)));
  const flightGap = plan ? 0 : Math.max(0, number(props.flightExpenses?.credits) - number(props.resources.credits));
  const laterBuild = props.flightExpenses?.steps.find(item => (item.cost.ore || item.cost.parts)
    && item.label !== story?.name && story?.kind === 'research');
  const delivery = creditGap > 0 ? contracts
    .filter(row => row.ready && Number.isFinite(row.deadline) && row.contract.resource === 'ore' && row.credits >= creditGap)
    .sort((a, b) => a.amount - b.amount || b.credits - a.credits)[0] : undefined;
  // Only compare two current, executable routes. Do not promise space, a supplier or
  // a contract past its deadline when an existing production queue is involved.
  const reserveParts = story?.kind === 'research' ? story.cost.parts ?? 0 : 0;
  const alternative = delivery && reserveParts > 0 && props.workshop?.jobs?.length === 0
    ? contracts.find(row => row.contract.resource === 'parts' && row.valid && !row.expired && row.credits >= creditGap
      && row.stock >= reserveParts && Number.isFinite(row.deadline)) : null;
  const batch = alternative && props.workshop ? alloyPlan({
    ...props.workshop, buildings: props.buildings, resources: props.resources,
  }, alternative.amount + reserveParts)?.order : null;
  const supplier = batch && props.buildings.find(building => building.id === batch.buildingId);
  const materialGaps = (['ore', 'parts', 'energy'] as const).flatMap(resource => {
    const gap = Math.ceil(number(story?.cost[resource]) - number(props.resources[resource]));
    return gap > 0 ? [{ resource, gap }] : [];
  });
  const leastOre = firstNeeded ? Math.min(...contracts
    .filter(row => row.ready && row.contract.resource === 'ore')
    .map(row => row.amount)) : null;

  useEffect(() => {
    const receipt = receiptRef.current;
    if (!receipt || receipt.closest('[hidden]')) return;
    // The completed order and its focused button have been removed.
    if (document.activeElement === document.body) receipt.focus({ preventScroll: true });
    receipt.scrollIntoView({ block: 'nearest' });
  }, [feedback]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  async function complete(contract: any) {
    const { contractId, expired, ready } = contractTerms(contract, props.resources, Math.max(tick, Date.now()));
    if (locked || submitGuard.current || !enabled || completedIds.has(contractId)) return;
    if (expired) {
      setNow(Date.now());
      setFeedback({ id: contractId, error: true, text: 'Срок контракта истёк. Обнови заказы — ресурсы не списаны.' });
      return;
    }
    if (!ready) return;
    submitGuard.current = true;
    setPendingId(contractId);
    setFeedback(null);
    try {
      const result = contractCompletionReceipt(await props.onComplete(contractId), contractId);
      if (!result) throw new Error('Не удалось подтвердить результат контракта. Обнови колонию перед повтором.');
      setCompletedIds((previous) => new Set(previous).add(contractId));
      setFeedback({ id: contractId, error: false, text: 'Контракт выполнен.', resource: result.resource, amount: result.amount, credits: result.credits });
    } catch (cause) {
      setFeedback({ id: contractId, error: true, text: cause instanceof Error ? cause.message : 'Не удалось выполнить контракт. Обнови колонию перед повтором.' });
    } finally {
      submitGuard.current = false;
      setPendingId(null);
    }
  }

  return <section className="card contractsPanel rewardsPanel" aria-labelledby={`${id}-title`} aria-busy={pendingId !== null}>
    <h2 id={`${id}-title`}><GameIcon name="contracts" />Контракты колонии</h2>
    {props.busy && !pendingId && <p className="contractAvailability" role="status">Дождись завершения текущего действия.</p>}
    {feedback && !feedback.error && <div ref={receiptRef} tabIndex={-1} className="notice rewardFeedback rewardSuccess" role="status">
      <GameIcon name="check" size={18} />
      <div>
        <strong>{feedback.text}</strong>
        <span>Списано <GameAmount resource={feedback.resource ?? 'ore'}>{quantity(feedback.amount ?? 0)}</GameAmount></span>
        <span>Получено <GameAmount resource="credits">{quantity(feedback.credits ?? 0)}</GameAmount></span>
      </div>
    </div>}
    {plan && target && <ContractGoal {...props} target={target} plan={plan} now={now} locked={locked}
      onInspect={key => {
        const entry = entries.current.get(key);
        entry?.focus({ preventScroll: true });
        entry?.scrollIntoView({ block: 'nearest' });
      }} />}
    {enabled && firstNeeded && <div className="contractGuide">
      Для задания достаточно одного контракта. После сделки забери награду на карте.
    </div>}
    {claimable && <div className="contractGuide">
      <strong>{step.key === 'first_contract' ? 'Первая поставка выполнена.' : 'База улучшена.'} Награда за задание ещё не зачислена.</strong>
      <div className="contractGuideAmounts">{Object.entries(reward ?? {}).map(([resource, value]) =>
        resource !== 'cosmeticId' && number(value) > 0 && <GameAmount key={resource} resource={resource}>+{quantity(number(value))}</GameAmount>)}</div>
      {props.onMap && <button type="button" className="miniButton" disabled={locked} onClick={props.onMap}>К награде на карте</button>}
    </div>}
    {enabled && story && (creditGap > 0 || (feedback && !feedback.error)) && <div className="contractGuide contractStoryGoal">
      <strong>Цель «{story.name}»</strong>
      <span>{creditGap > 0 ? <>Нужно ещё <GameAmount resource="credits">{quantity(creditGap)}</GameAmount></> : 'Кредитов хватает.'}</span>
      {materialGaps.length > 0 && <div className="contractGuideAmounts">
        На складе пока не хватает {materialGaps.map(({ resource, gap }) =>
          <GameAmount key={resource} resource={resource}>{quantity(gap)}</GameAmount>)}
      </div>}
      {delivery && alternative && batch && batch.ore < delivery.amount && batch.energy <= number(props.resources.energy)
        && alternative.deadline > now + batch.seconds * 1000 && <details className="contractAlternative">
          <summary>Как сберечь {quantity(delivery.amount - batch.ore)} руды</summary>
          <p>Поставка деталей тоже покроет нехватку кредитов. Сдай {alternative.amount} деталей, оставь {reserveParts} для исследования.</p>
          <p>В цехе {supplier && <>{Number(supplier.x) + 1}:{Number(supplier.y) + 1} </>}выбери «Стандартный сплав», режим «Обычный»{batch.link === 'ore' ? ' и связь с шахтой' : batch.link === 'energy' ? ' и связь с электростанцией' : ' без связи'}.
          {' '}На {batch.cycles} {batch.cycles === 1 ? 'цикл' : batch.cycles < 5 ? 'цикла' : 'циклов'} уйдёт {batch.ore} руды и {batch.energy} энергии. Плавка займёт {durationText(batch.seconds)}</p>
        </details>}
      {!creditGap && props.onMap && <button type="button" className="miniButton" disabled={locked} onClick={props.onMap}>К цели на карте</button>}
    </div>}
    {!enabled ? activeHub ? <div className="rewardEmptyState">
      <p>Торговый узел работает. Заказы пока недоступны.</p>
      <button type="button" className="miniButton" disabled={locked} onClick={props.onRefresh}>Проверить заказы</button>
    </div> : pendingHub ? <div className="rewardEmptyState">
      <strong><GameIcon name="clock" size={16} />Торговый узел {pendingHub.status === 'upgrading' ? 'улучшается' : 'строится'}</strong>
      <p>{Number.isFinite(hubEnd) && hubEnd > now ? <>Контракты откроются через <span role="timer" aria-live="off">{timeLeft(hubEnd, now)}</span>.</> : 'Проверь, появились ли заказы.'}</p>
      <button type="button" className="miniButton" disabled={locked} onClick={props.onRefresh}>Проверить готовность узла</button>
    </div> : <div className="rewardEmptyState">
      <strong><GameIcon name="building" size={17} />Нужен торговый узел</strong>
      <div className="contractHubCost">Стоимость {Object.entries(hubCost).map(([resource, cost]) =>
        <GameAmount resource={resource} key={resource}>{quantity(cost)}</GameAmount>)}</div>
      <ResourceShortage cost={hubCost} resources={props.resources} />
      <div className="contractHubActions">
        {number(props.resources.parts) < (hubCost.parts ?? 0) && <button type="button" className="miniButton" disabled={locked} onClick={props.onProduction}>К производству деталей</button>}
        {props.onOpenMine && number(props.resources.ore) < (hubCost.ore ?? 0) && <button type="button" className="miniButton" disabled={locked} onClick={props.onOpenMine}>К шахте</button>}
        <button type="button" className="action secondary" disabled={locked} onClick={props.onBuild}>Выбрать место для узла</button>
      </div>
    </div> : contracts.length === 0 ? <div className="rewardEmptyState">
      <strong>Сейчас нет активных заказов</strong>
      {Number.isFinite(nextAt) && nextAt > now && <p>Новые заказы не раньше чем через <span role="timer" aria-live="off">{timeLeft(nextAt, now)}</span>.</p>}
      <button type="button" className="miniButton" disabled={locked} onClick={props.onRefresh}>Проверить заказы</button>
    </div> : <div className="contractsList">
      {contracts.map(({ contract, contractId, amount, credits, stock, deadline, expired, valid, ready }) => {
        const quote = plan?.rows.find(row => row.id === contractId);
        const order = quote && tradeFits(quote, now) ? quote.plan.firstOrder : null;
        const rowError = feedback?.error && feedback.id === contractId ? feedback.text : null;
        const rowId = `${id}-${contractId}`;
        return <article tabIndex={-1} ref={node => {
          if (node) entries.current.set(contractId, node);
          else entries.current.delete(contractId);
        }} className={`contractEntry${expired ? ' isExpired' : ready ? ' isReady' : ''}`} key={contractId} data-contract-id={contractId} aria-labelledby={rowId}>
          <div className="rewardEntryHeading">
            <h3 id={rowId}>{!valid ? 'Условия недоступны' : contract.resource === 'parts' ? 'Поставка деталей' : 'Поставка руды'}</h3>
            <span className="contractDeadline"><GameIcon name="clock" size={14} />{expired ? 'Срок истёк' : Number.isFinite(deadline) ? <span role="timer" aria-live="off"><span className="gameSrOnly">Осталось </span>{timeLeft(deadline, now)}</span> : 'Срок неизвестен'}</span>
          </div>
          {expired || !valid ? <div className="contractExpired">
            <button type="button" className="miniButton" disabled={locked} onClick={props.onRefresh}>Обновить заказы</button>
          </div> : <>
            <div className="rewardExchange" id={`${rowId}-terms`}>
              <div><span>Спишется</span><strong><GameAmount resource={contract.resource}>{quantity(amount)}</GameAmount></strong></div>
              <GameIcon name="arrow" size={16} />
              <div><span>Получишь</span><strong><GameAmount resource="credits">{quantity(credits)}</GameAmount></strong></div>
            </div>
            {quote && <TradeImpact row={quote} now={now} id={rowId + '-impact'} />}
            {ready ? <>
              <div className="contractAvailability isReady" id={`${rowId}-balance`}>
                <GameIcon name="check" size={14} />Останется на складе <GameAmount resource={contract.resource}>{quantity(Math.floor(stock - amount))}</GameAmount>
                {contract.resource === 'ore' && amount === leastOre && <strong className="contractLeastOre">Самая маленькая партия руды среди доступных</strong>}
                {contractId === delivery?.contractId && <strong className="contractCreditPick">
                  Для нужной суммы это самая маленькая доступная поставка руды.
                </strong>}
                {flightGap > 0 && <div className="contractForecast">
                  {credits >= flightGap ? 'После сделки кредитов хватит на все этапы до первой разведки.'
                    : 'После сделки до первой разведки останется накопить ' + quantity(flightGap - credits) + ' кр.'}
                </div>}
                {saleWarning(laterBuild ? { name: 'стройки «' + laterBuild.label + '»', cost: laterBuild.cost } : goal,
                  contract.resource, stock, amount, reward)}
              </div>
              <button type="button" className="action contractComplete" data-contract-action={contractId} aria-describedby={`${rowId}-terms ${rowId}-balance` + (quote ? ' ' + rowId + '-impact' : '')} disabled={locked} onClick={() => void complete(contract)}>
                {pendingId === contractId ? 'Выполняем контракт…' : 'Выполнить контракт'}
              </button>
            </> : <div className="rewardShortage">
              <span>Не хватает</span><GameAmount resource={contract.resource}>{quantity(Math.ceil(amount - stock))}</GameAmount>
              {order && props.onPrepare
                ? <button type="button" className="miniButton" data-contract-order={contractId} disabled={locked}
                    onClick={() => {
                      if (quote && tradeFits(quote, Math.max(tick, Date.now()))) props.onPrepare?.(contractId, order);
                      else props.onRefresh();
                    }}>Проверить партию в цехе</button>
                : contract.resource === 'parts'
                  ? <button type="button" className="miniButton" disabled={locked} onClick={props.onProduction}>К производству деталей</button>
                  : props.onOpenMine && <button type="button" className="miniButton" disabled={locked} onClick={props.onOpenMine}>К шахте</button>}
            </div>}
          </>}
          {rowError && <div className="notice error rewardFeedback" role="alert"><span>{rowError}</span><button type="button" className="miniButton" disabled={locked} onClick={props.onRefresh}>Обновить колонию</button></div>}
        </article>;
      })}
    </div>}
    {feedback?.error && !errorInList && <div className="notice error rewardFeedback" role="alert"><span>{feedback.text}</span><button type="button" className="miniButton" disabled={locked} onClick={props.onRefresh}>Обновить колонию</button></div>}
    <MechanicGuide title="Как выполнить контракт" steps={[
      'Передай всю партию руды или деталей по кнопке «Выполнить контракт». Сразу получишь кредиты. За пропуск штрафов нет.',
      'Торговый узел выдаёт до трёх новых заказов за шесть часов. У каждого свой срок.',
      'Для торговли с игроками дополнительно изучи «Межколониальную торговлю».',
    ]} />
  </section>;
}
