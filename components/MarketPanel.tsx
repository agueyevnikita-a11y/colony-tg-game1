'use client';

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { GameAmount, GameIcon } from '@/components/GameIcon';
import { MarketGoal, MarketGoalFill, MarketGoalImpact } from '@/components/MarketGoal';
import type { SupplyTarget } from '@/lib/game/supply-targets';
import { MechanicGuide } from '@/components/MechanicGuide';
import { durationText } from '@/lib/game/format';
import { MARKET_FEE_RATE, MARKET_MAX_AMOUNT, MARKET_MAX_OPEN_ORDERS, MARKET_MIN_ORDER_VALUE, MARKET_ORDER_TTL_HOURS, MARKET_RULES, marketFee, type MarketResource } from '@/lib/game/market';
import '@/app/market-panel.css';

type View = 'buy' | 'sell' | 'mine' | 'prices';
type Props = {
  market: any;
  tradeHub?: { status: string; completes_at?: string | null } | null;
  view: View;
  resources: Record<string, unknown>;
  capacities: Partial<Record<MarketResource, number>>;
  userId: string;
  featureEnabled: boolean;
  busy: boolean;
  onCreate: (body: { resource: string; amount: number; unitPrice: number }) => Promise<unknown>;
  onBuy: (body: { orderId: string; amount: number }) => Promise<unknown>;
  onCancel: (orderId: string) => Promise<unknown>;
  onBuild: () => void;
  onRefresh: () => void;
  onOwnOrders?: () => void;
  onContracts?: () => void;
  target?: SupplyTarget;
  onOpenTarget?: (target: SupplyTarget) => void;
  onPickTarget?: () => void;
};
type Feedback = { view: View; target: string; text: string; error: boolean };
const RESOURCE_KEYS: MarketResource[] = ['ore', 'energy', 'parts'];
const TITLES: Record<View, string> = { buy: 'Купить ресурсы', sell: 'Продать ресурсы', mine: 'Мои продажи', prices: 'Цены за 24 часа' };
const VIEW_ICONS: Record<View, string> = { buy: 'buy', sell: 'sell', mine: 'orders', prices: 'chart' };
const GUIDE_TITLES: Record<View, string> = {
  buy: 'Как купить часть предложения',
  sell: 'Как рассчитать доход',
  mine: 'Как вернуть остаток',
  prices: 'Как считаются цены',
};
const GUIDE_STEPS: Record<View, readonly string[]> = {
  buy: [
    'Укажи количество или выбери максимум по запасу кредитов и свободному месту на складе. Резерв под твои продажи уже учтён.',
    'Кредиты спишутся по кнопке «Купить». Если другой игрок успел купить ресурс, обнови рынок.',
  ],
  sell: [
    'После размещения товар сразу попадает в резерв. Покупатели могут забрать его целиком или частями.',
    'Кредиты поступают после каждой сделки. Комиссия округляется вниз до целого кредита, минимум 1 кредит. При продаже по частям итоговый доход может измениться.',
    'Остаток можно вернуть в разделе «Мои продажи».',
  ],
  mine: [
    'После отмены на склад вернётся весь остаток из резерва. Место для него уже отложено. Завершённые сделки сохранятся.',
    'Продажу можно отменить даже во время паузы на рынке. Если срок уже истёк, обнови список, чтобы проверить возврат.',
  ],
  prices: [
    'Цена за единицу берётся по медиане сделок за последние сутки. Если медиана недоступна, показана средняя цена.',
    'Объём показывает, сколько единиц купили. В столбце «Сделки» указано число покупок. Цены действующих предложений могут отличаться.',
  ],
};
const PAGE_SIZE = 8;
function number(value: number) { return value.toLocaleString('ru-RU', { maximumFractionDigits: 2 }); }
function available(value: unknown) { const amount = Number(value); return Number.isFinite(amount) && amount >= 0 ? amount : 0; }
// Keep invalid input visible. Stripping punctuation could turn "1,5" into a purchase of 15.
export function readMarketUnits(raw: string) {
  const value = /^[0-9]+$/.test(raw) ? Number(raw) : NaN;
  return Number.isSafeInteger(value) && value > 0 ? value : NaN;
}
function resourceName(resource: string) { return MARKET_RULES[resource as MarketResource]?.label ?? 'Ресурс'; }
function expiresAt(value: unknown) {
  const date = new Date(String(value ?? ''));
  return Number.isFinite(date.getTime()) ? date.toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'указанного срока';
}

export function MarketPanel(props: Props) {
  const id = useId();
  const [resource, setResource] = useState<MarketResource>('ore');
  const [sellAmount, setSellAmount] = useState('100');
  const [sellPrice, setSellPrice] = useState('3');
  const [buyAmounts, setBuyAmounts] = useState<Record<string, string>>({});
  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | MarketResource>('all');
  const [page, setPage] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [pending, setPending] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const guard = useRef(false);
  const feedbackRef = useRef<HTMLDivElement>(null);
  const previousCount = useRef(0);
  const market = props.market ?? {};
  const orders: any[] = Array.isArray(market.orders) ? market.orders : [];
  const mineSource: any[] = Array.isArray(market.ownOrders) ? market.ownOrders : orders.filter((order) => order.user_id === props.userId);
  const openOrder = (order: any) => order.status === 'open' && available(order.amount_remaining) > 0;
  const mine = mineSource.filter(openOrder);
  const buying = orders.filter((order) => order.user_id !== props.userId && openOrder(order)
    && (!order.expires_at || new Date(order.expires_at).getTime() > now));
  const source = props.view === 'mine' ? mine : buying;
  const filtered = source.filter((order) => filter === 'all' || order.resource === filter);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const shownOrders = filtered.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);
  const rule = market.rules?.[resource] ?? MARKET_RULES[resource];
  const balance = available(props.resources.credits);
  const trading = props.featureEnabled && market.enabled;
  const amount = readMarketUnits(sellAmount);
  const unitPrice = readMarketUnits(sellPrice);
  const gross = Number.isSafeInteger(amount * unitPrice) && amount > 0 && unitPrice > 0 ? amount * unitPrice : 0;
  const fee = marketFee(gross);
  const amountValid = Number.isInteger(amount) && amount >= rule.minAmount && amount <= MARKET_MAX_AMOUNT;
  const priceValid = Number.isInteger(unitPrice) && unitPrice >= rule.minUnitPrice && unitPrice <= rule.maxUnitPrice;
  const sellMissing = Math.max(0, amount - available(props.resources[resource]));
  const valueValid = gross >= MARKET_MIN_ORDER_VALUE;
  const priced = amountValid && priceValid && valueValid;
  const maxOrders = mine.filter((order) => !order.expires_at || new Date(order.expires_at).getTime() > now).length >= MARKET_MAX_OPEN_ORDERS;
  const locked = props.busy || pending !== null;
  const canSell = !locked && trading && priced && !sellMissing && !maxOrders;
  const hubPending = props.tradeHub?.status === 'building' || props.tradeHub?.status === 'upgrading';
  const hubEnd = Date.parse(props.tradeHub?.completes_at ?? '');

  useEffect(() => { setFilter('all'); }, [props.view]);
  useEffect(() => { setPage(0); setEditingOrderId(null); setFeedback(null); }, [props.view, filter]);
  useEffect(() => {
    if (filtered.length < previousCount.current) setPage(0);
    previousCount.current = filtered.length;
  }, [filtered.length]);
  useEffect(() => {
    if (!orders.length && !mineSource.length && !hubPending) return;
    const timer = window.setInterval(() => setNow(Date.now()), 15000);
    return () => window.clearInterval(timer);
  }, [orders.length, mineSource.length, hubPending]);
  useEffect(() => {
    if (feedback?.view === props.view) feedbackRef.current?.scrollIntoView({ block: 'nearest' });
  }, [feedback, props.view]);

  function clearFeedback() { setFeedback(null); }
  function showOwnOrders() {
    setFilter('all'); setPage(0); setEditingOrderId(null);
    props.onOwnOrders?.();
  }
  async function run(target: string, operation: () => Promise<unknown>, successText: string) {
    if (locked || guard.current) return;
    const view = props.view;
    guard.current = true; setPending(target); clearFeedback();
    try { await operation(); setFeedback({ view, target, text: successText, error: false }); }
    catch (error) { setFeedback({ view, target, text: error instanceof Error ? error.message : 'Не удалось выполнить действие. Обнови данные и попробуй ещё раз.', error: true }); }
    finally { guard.current = false; setPending(null); }
  }
  function notice(target: string) {
    if (feedback?.view !== props.view || feedback.target !== target) return null;
    return <div ref={feedbackRef} className={`marketFeedback ${feedback.error ? 'isError' : 'isSuccess'}`} role={feedback.error ? 'alert' : 'status'}><span>{feedback.text}</span>{feedback.error && <button type="button" className="miniButton" disabled={locked} onClick={props.onRefresh}>Обновить данные</button>}</div>;
  }
  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSell) return;
    void run('create', () => props.onCreate({ resource, amount, unitPrice }), `На продаже · ${resourceName(resource)} × ${number(amount)}. Кредиты поступят после выкупа.`);
  }
  const orphanFeedback = feedback?.view === props.view && feedback.target !== 'create'
    && !shownOrders.some((order) => feedback.target === `buy:${order.id}` || feedback.target === `cancel:${order.id}`);

  return <section className="card marketPanel" aria-labelledby={`${id}-title`} data-market-view={props.view}>
    <div className="marketPanelHeading">
      <h2 id={`${id}-title`}><GameIcon name={VIEW_ICONS[props.view]} size={22} /> {TITLES[props.view]}</h2>
      <button type="button" className="miniButton marketRefresh" disabled={locked} aria-label="Обновить рынок" onClick={props.onRefresh}><GameIcon name="refresh" size={17} /></button>
    </div>
    {props.busy && !pending && <p className="marketWarning" role="status">Дождись завершения текущего действия.</p>}
    {!props.featureEnabled && <div className="marketPanelNotice" role="status">Торговля приостановлена. Твои продажи можно отменить.</div>}
    {props.featureEnabled && !market.enabled && (props.view === 'buy' || props.view === 'sell') && <div className="marketPanelNotice" role="status">
      <span>{hubPending
        ? <>Торговый узел {props.tradeHub?.status === 'upgrading' ? 'улучшается' : 'строится'}. {Number.isFinite(hubEnd) && hubEnd > now ? `Осталось ${durationText((hubEnd - now) / 1000)}.` : 'Проверь готовность.'}</>
        : props.tradeHub ? 'Проверь готовность торгового узла.' : 'Для торговли нужен торговый узел.'}</span>
      <button type="button" className="miniButton" disabled={locked} onClick={props.tradeHub ? props.onRefresh : props.onBuild}>{props.tradeHub ? 'Проверить узел' : 'Выбрать место для узла'}</button>
    </div>}
    {orphanFeedback && feedback && notice(feedback.target)}
    {trading && props.target && (props.view === 'buy' || props.view === 'sell') &&
      <MarketGoal target={props.target} resources={props.resources} locked={locked}
        onOpenTarget={props.onOpenTarget} onPickTarget={props.onPickTarget} />}

    {(props.view === 'buy' || props.view === 'mine') && <>
      {source.length > 0 && <div className="marketResourceFilters" role="group" aria-label="Выбрать ресурс"><button type="button" className={filter === 'all' ? 'isSelected' : ''} aria-pressed={filter === 'all'} disabled={locked} onClick={() => { setFilter('all'); clearFeedback(); }}>Все</button>{RESOURCE_KEYS.map((key) => <button key={key} type="button" data-market-resource={key} className={filter === key ? 'isSelected' : ''} aria-pressed={filter === key} disabled={locked} onClick={() => { setFilter(key); clearFeedback(); }}><GameIcon name={key} size={14} />{resourceName(key)}</button>)}</div>}
      {filtered.length === 0 ? <div className="marketEmpty">
        <GameIcon name="market" size={25} />
        <span>{props.view === 'mine' ? 'Нет активных продаж' : 'Пока нет предложений'}{filter !== 'all' && ` · ${resourceName(filter)}`}</span>
        {filter !== 'all' && <button type="button" className="miniButton" disabled={locked} onClick={() => setFilter('all')}>Все ресурсы</button>}
      </div> : <>
        {props.view === 'buy' && <div className="marketBalance">
          <span>Баланс <GameAmount resource="credits">{number(Math.floor(balance))}</GameAmount></span>
          <span>Комиссию платит продавец</span>
          {trading && props.onContracts && shownOrders.some(order => available(order.unit_price) > balance) &&
            <button type="button" className="miniButton" disabled={locked} onClick={props.onContracts}>Заработать на контрактах <GameIcon name="arrow" size={14} /></button>}
        </div>}
        <div className="marketPanelOrders">{shownOrders.map((order) => {
          const key = order.resource as MarketResource;
          const remaining = available(order.amount_remaining);
          const total = available(order.amount_total);
          const price = available(order.unit_price);
          const free = Math.floor(Math.max(0, available(props.capacities[key]) - available(props.resources[key])));
          const affordableAmount = price > 0 ? Math.min(Math.floor(remaining), Math.floor(balance / price), free) : 0;
          const expanded = editingOrderId === order.id;
          const rowId = `${id}-${order.id}`;
          const typed = buyAmounts[order.id] ?? '';
          const requested = readMarketUnits(typed);
          const valid = Number.isSafeInteger(requested) && requested <= remaining && price > 0;
          const cost = valid ? requested * price : 0;
          const creditsMissing = valid ? Math.max(0, Math.ceil(cost - balance)) : 0;
          const spaceMissing = valid ? Math.max(0, requested - free) : 0;
          const expired = !!order.expires_at && new Date(order.expires_at).getTime() <= now;
          const target = `${props.view === 'mine' ? 'cancel' : 'buy'}:${order.id}`;
          const sellerName = order.colony_name || 'Колонист';
          const canBuy = trading && !locked && valid && !creditsMissing && !spaceMissing && !expired;
          return <article className="marketPanelOrder" key={order.id} data-market-order={order.id} aria-labelledby={`${rowId}-title`}>
            <div className="marketOrderHeading"><h3 id={`${rowId}-title`}><GameIcon name={key} size={17} />{resourceName(key)}</h3><strong><GameAmount resource="credits">{number(price)}</GameAmount><small>/ ед.</small></strong></div>
            <div className="marketOrderSummary"><span>{props.view === 'mine' ? 'В резерве' : 'Осталось'}: {number(remaining)} ед.</span>{order.expires_at && <span>До {expiresAt(order.expires_at)}</span>}</div>
            {props.view === 'mine' ? <>
              {total >= remaining && total > 0 && <p className="marketOrderProgress">Продано: {number(total - remaining)} из {number(total)} ед.</p>}
              {expired && <p className="marketWarning">Срок истёк. Обнови список, чтобы проверить возврат.</p>}
              <button type="button" className="action secondary marketOrderAction" disabled={locked} data-market-cancel={order.id} onClick={() => void run(target, () => props.onCancel(order.id), 'Продажа отменена. Остаток вернулся на склад.')}>{pending === target ? 'Отменяем…' : <>Отменить и вернуть <GameAmount resource={key}>{number(remaining)}</GameAmount></>}<GameIcon name="close" size={15} /></button>
            </> : <>
              <p className="marketSeller">Продавец: {sellerName}</p>
              {trading && !expanded && affordableAmount === 0 ? <div className="marketBlocked">
                {free < 1 && <span>На складе нет места</span>}
                {balance < price && <span>На 1 ед. не хватает <GameAmount resource="credits">{number(Math.ceil(price - balance))}</GameAmount></span>}
                {!price && <span>Цена недоступна. Обнови рынок.</span>}
              </div> : trading && <>
                <button type="button" className="miniButton marketSelectOrder" disabled={locked} data-market-select={order.id}
                  aria-expanded={expanded} aria-controls={expanded ? `${rowId}-calculation` : undefined}
                  onClick={() => {
                    if (!expanded && buyAmounts[order.id] === undefined) {
                      const initial = Math.min(affordableAmount, key === 'parts' ? 10 : 50);
                      setBuyAmounts(previous => ({ ...previous, [order.id]: String(initial) }));
                    }
                    setEditingOrderId(expanded ? null : order.id);
                    clearFeedback();
                  }}>
                  {expanded ? 'Свернуть расчёт' : <>Выбрать количество <span>до {number(affordableAmount)} ед.</span></>}
                  <GameIcon name="arrow" size={14} />
                </button>
                {expanded && <div id={`${rowId}-calculation`}>
                  <label className="marketBuyAmount" htmlFor={`${rowId}-amount`}>
                    <span>Количество</span>
                    <input id={`${rowId}-amount`} type="text" inputMode="numeric" pattern="[0-9]*" value={typed} disabled={locked}
                      aria-invalid={!valid || !!creditsMissing || !!spaceMissing}
                      aria-describedby={`${rowId}-quote`}
                      onChange={(event) => {
                        const value = event.currentTarget.value;
                        setBuyAmounts(previous => ({ ...previous, [order.id]: value }));
                        clearFeedback();
                      }} />
                  </label>
                  <div className="marketAffordable" data-market-affordable={order.id}>
                    <p>Свободно на складе · {number(free)} ед.</p>
                    <button type="button" className="miniButton" disabled={locked || affordableAmount <= 0 || expired}
                      onClick={() => { setBuyAmounts(old => ({ ...old, [order.id]: String(affordableAmount) })); clearFeedback(); }}
                      aria-label={`Выбрать максимум, ${number(affordableAmount)} ед.`}>Максимум <GameAmount resource={key}>{number(affordableAmount)}</GameAmount></button>
                    {props.target && !locked && !expired && <MarketGoalFill target={props.target} resources={props.resources}
                      resource={key} price={price} affordable={affordableAmount} current={requested}
                      onFill={amount => { setBuyAmounts(old => ({ ...old, [order.id]: String(amount) })); clearFeedback(); }} />}
                  </div>
                  <div id={`${rowId}-quote`} aria-live="polite" aria-atomic="true">
                    {valid ? <div className="marketBuyPreview">
                      <div><span>Спишется</span><GameAmount resource="credits">{number(cost)}</GameAmount></div>
                      <GameIcon name="arrow" size={14} />
                      <div><span>Получишь</span><GameAmount resource={key}>{number(requested)}</GameAmount></div>
                    </div> : <p className="marketWarning">Укажи целое количество от 1 до {number(remaining)}.</p>}
                    {canBuy && props.target && <MarketGoalImpact target={props.target} resources={props.resources}
                      trade={{ kind: 'buy', resource: key, amount: requested, cost }} />}
                    {creditsMissing > 0 && <p className="marketWarning">Не хватает <GameAmount resource="credits">{number(creditsMissing)}</GameAmount>.</p>}
                    {spaceMissing > 0 && <p className="marketWarning">На складе нужно ещё место для <GameAmount resource={key}>{number(spaceMissing)}</GameAmount>.</p>}
                  </div>
                  <button type="button" className="action marketOrderAction" disabled={!canBuy} data-market-buy={order.id}
                    aria-describedby={`${rowId}-quote`}
                    onClick={() => {
                      if (!canBuy) return;
                      void run(target, () => props.onBuy({ orderId: order.id, amount: requested }), `Куплено · ${resourceName(key)} × ${number(requested)}. Списано ${number(cost)} кредитов.`);
                    }}>
                    {pending === target ? 'Покупаем…' : !valid ? 'Купить' : <>Купить за <GameAmount resource="credits">{number(cost)}</GameAmount></>}
                    <GameIcon name="arrow" size={15} />
                  </button>
                </div>}
              </>}
            </>}{notice(target)}
          </article>;
        })}</div>
        {pageCount > 1 && <nav className="marketPagination" aria-label="Страницы предложений"><button type="button" className="miniButton" disabled={locked || currentPage === 0} onClick={() => { setPage(currentPage - 1); setEditingOrderId(null); clearFeedback(); }}>Назад</button><span>Страница {currentPage + 1} из {pageCount}</span><button type="button" className="miniButton" disabled={locked || currentPage >= pageCount - 1} onClick={() => { setPage(currentPage + 1); setEditingOrderId(null); clearFeedback(); }}>Вперёд</button></nav>}
      </>}
    </>}

    {props.view === 'sell' && <form className="marketSellForm" onSubmit={create}>
      <label htmlFor={`${id}-resource`}><span>Ресурс</span><select id={`${id}-resource`} value={resource} disabled={locked} onChange={(event) => { const key = event.target.value as MarketResource; setResource(key); const nextRule = market.rules?.[key] ?? MARKET_RULES[key]; setSellAmount(String(Math.max(nextRule.minAmount, Math.ceil(MARKET_MIN_ORDER_VALUE / nextRule.minUnitPrice)))); setSellPrice(String(nextRule.minUnitPrice)); clearFeedback(); }}>{RESOURCE_KEYS.map((key) => <option key={key} value={key}>{resourceName(key)}</option>)}</select></label>
      <p className="marketSellAvailable">Доступно <GameAmount resource={resource}>{number(Math.floor(available(props.resources[resource])))}</GameAmount></p>
      <div className="marketSellFields">
        <label htmlFor={`${id}-sell-amount`}>
          <span>Количество</span>
          <input id={`${id}-sell-amount`} type="text" inputMode="numeric" pattern="[0-9]*" value={sellAmount} disabled={locked}
            aria-invalid={!amountValid || sellMissing > 0} aria-describedby={`${id}-sell-limits ${id}-sell-errors`}
            onChange={(event) => { setSellAmount(event.currentTarget.value); clearFeedback(); }} />
        </label>
        <label htmlFor={`${id}-sell-price`}>
          <span>Цена за единицу</span>
          <input id={`${id}-sell-price`} type="text" inputMode="numeric" pattern="[0-9]*" value={sellPrice} disabled={locked}
            aria-invalid={!priceValid} aria-describedby={`${id}-sell-limits ${id}-sell-errors`}
            onChange={(event) => { setSellPrice(event.currentTarget.value); clearFeedback(); }} />
        </label>
      </div>
      <p className="marketRules" id={`${id}-sell-limits`}>{number(rule.minAmount)}–{number(MARKET_MAX_AMOUNT)} ед. · {number(rule.minUnitPrice)}–{number(rule.maxUnitPrice)} кредитов/ед. · от {number(MARKET_MIN_ORDER_VALUE)} кредитов за партию.</p>
      <div id={`${id}-sell-quote`} aria-live="polite" aria-atomic="true">
        {priced && <div className="marketSellPreview">
          <div><span>Сразу в резерв</span><GameAmount resource={resource}>{number(amount)}</GameAmount></div>
          <div><span>Общая цена</span><GameAmount resource="credits">{number(gross)}</GameAmount></div>
          <div><span>Комиссия {Math.round(MARKET_FEE_RATE * 100)}%</span><GameAmount resource="credits">{number(fee)}</GameAmount></div>
          <div className="marketNet"><span>Получишь за выкуп целиком</span><GameAmount resource="credits">{number(gross - fee)}</GameAmount></div>
        </div>}
        {canSell && props.target && <MarketGoalImpact target={props.target} resources={props.resources}
          trade={{ kind: 'sell', resource, amount, net: gross - fee, usableCapacity: props.capacities[resource] }} />}
        <div id={`${id}-sell-errors`}>
          {!amountValid && <p className="marketWarning">Введи целое количество от {number(rule.minAmount)} до {number(MARKET_MAX_AMOUNT)}.</p>}
          {!priceValid && <p className="marketWarning">Введи целую цену от {number(rule.minUnitPrice)} до {number(rule.maxUnitPrice)} кредитов.</p>}
          {amountValid && priceValid && !valueValid && <p className="marketWarning">Для этой цены нужно хотя бы {number(Math.ceil(MARKET_MIN_ORDER_VALUE / unitPrice))} ед.</p>}
          {amountValid && sellMissing > 0 && <p className="marketWarning">Не хватает <GameAmount resource={resource}>{number(Math.ceil(sellMissing))}</GameAmount>.</p>}
          {priced && marketFee(unitPrice) === unitPrice && <p className="marketWarning">Если купят одну единицу, весь доход с неё уйдёт на комиссию.</p>}
        </div>
      </div>
      <p className="marketRules">Комиссия за каждую сделку, минимум 1 кредит. При продаже по частям доход может измениться.</p>
      {maxOrders && <p className="marketWarning">Уже выставлено {MARKET_MAX_OPEN_ORDERS} предложений. Дождись продажи или отмени одно.</p>}
      {props.onOwnOrders && (maxOrders || feedback?.view === 'sell' && feedback.target === 'create' && !feedback.error) && <button type="button" className="miniButton marketOwnOrdersLink" disabled={locked} data-market-own-orders onClick={showOwnOrders}>Мои продажи<GameIcon name="arrow" size={14} /></button>}
      <p className="marketRules">Через {MARKET_ORDER_TTL_HOURS} ч или при отмене остаток вернётся на склад.</p>
      <button type="submit" className="action marketOrderAction" disabled={!canSell} aria-describedby={`${id}-sell-quote`} data-market-create="">
        {pending === 'create' ? 'Размещаем…' : !props.featureEnabled ? 'Торговля приостановлена' : !market.enabled ? 'Нужен торговый узел' : 'Выставить на продажу'}
        <GameIcon name="arrow" size={16} />
      </button>
      {notice('create')}
    </form>}

    {props.view === 'prices' && <>{(market.stats?.length ?? 0) === 0 ? <div className="marketEmpty"><GameIcon name="market" size={26} /><span>За последние 24 часа сделок пока нет.</span></div> : <><div className="marketPricesTable"><table><thead><tr><th>Ресурс</th><th>Цена/ед.</th><th>Объём</th><th>Сделки</th></tr></thead><tbody>{market.stats.map((stat: any) => <tr key={stat.resource}><th scope="row"><GameIcon name={stat.resource} size={15} /><span>{resourceName(stat.resource)}</span></th><td><GameAmount resource="credits">{number(available(stat.median_price ?? stat.avg_price))}</GameAmount></td><td>{number(available(stat.volume))}</td><td>{number(available(stat.trades))}</td></tr>)}</tbody></table></div></>}</>}
    <MechanicGuide key={props.view} title={GUIDE_TITLES[props.view]} steps={GUIDE_STEPS[props.view]} />
  </section>;
}
