'use client';

import { useMemo, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { blueLine, blueLineSites, sameBlueLine, type BlueLine, type RoadCity, type RoadSite } from '@/lib/game/blue-line';
import { calculateComfort } from '@/lib/game/comfort';
import { creditSource } from '@/lib/game/construction';
import { DECOR_CATALOG } from '@/lib/game/decor';
import type { CityGrid } from './CityGrid';
import { GameAmount, GameIcon } from './GameIcon';
import '@/app/blue-line.css';

type City = RoadCity & { state: { credits: number | string; hq_level: number | string } };
type Choice = { mineId: string; homeId: string; plan: BlueLine | null };
type Receipt = { sections: number; cost: number };
type Props = {
  game: City; start: Choice | null; busy: boolean; story: boolean;
  onClose: () => void; onAction: (action: string) => void;
  onConfirm: (plan: BlueLine) => Promise<Receipt>;
  onRefresh: () => Promise<unknown>;
  children: (preview?: ComponentProps<typeof CityGrid>['blueLine']) => ReactNode;
};

// On reopening, an existing way home takes precedence over another purchase.
export function firstBlueLine(city: RoadCity): Choice | null {
  const { mines, homes } = blueLineSites(city);
  if (!mines.length || !homes.length) return null;
  let best: BlueLine | null = null;
  for (const mine of mines) for (const home of homes) {
    const plan = blueLine(city, mine.id, home.id);
    if (!plan) continue;
    if (!best || plan.cost < best.cost || (plan.cost === best.cost && plan.path.length < best.path.length)) best = plan;
    if (!best.cost) return bestChoice(best);
  }
  return best ? bestChoice(best) : { mineId: mines[0].id, homeId: homes[0].id, plan: null };
}

function bestChoice(plan: BlueLine) {
  return { mineId: plan.mineId, homeId: plan.homeId, plan };
}

export function BlueLineMark() {
  return <svg width="26" height="20" viewBox="0 0 26 20" fill="none" stroke="currentColor"
    strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 15h5q3 0 3-3V8q0-3 3-3h4" strokeDasharray="2 3" />
    <circle cx="4" cy="15" r="3" /><path d="m18 6 4-4 3 4v4h-7Z" />
  </svg>;
}

function point(site?: RoadSite) {
  if (!site) return 'Выбери здание';
  const name = site.type === 'habitat' ? 'Дом' : site.type === 'deep_mine' ? 'Глубинная шахта' : 'Шахта';
  return name + ' ' + (site.x + 1) + ':' + (site.y + 1);
}

export function BlueLinePlanner(props: Props) {
  return props.start ? <RouteView {...props} start={props.start} /> : props.children();
}

function RouteView({ game, start, story, busy, onClose, onAction, onConfirm, onRefresh, children }: Props & { start: Choice }) {
  // Keep the reviewed coordinates separate from background session updates.
  const [choice, setChoice] = useState(start);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [error, setError] = useState('');
  const pending = useRef(false);
  const { mines, homes } = useMemo(() => blueLineSites(game), [game]);
  const { mineId, homeId } = choice;
  const mine = mines.find(site => site.id === mineId), home = homes.find(site => site.id === homeId);
  const plan = useMemo(() => blueLine(game, mineId, homeId), [game, mineId, homeId]);
  const count = plan?.missing.length ?? 0;
  const connected = !!plan && !count;
  const changed = !!plan && !connected && !sameBlueLine(plan, choice.plan);
  const balance = Math.floor(Number(game.state.credits));
  const short = plan ? Math.max(0, plan.cost - balance) : 0;
  const pay = !!plan && !changed && !!count && Number.isFinite(balance) && !short && !error;
  const source = creditSource(game.buildings);
  const free = game.gridSize ** 2 - game.decor.length - game.buildings.length;
  const comfort = calculateComfort(game.decor).score;
  const after = plan && count ? calculateComfort([...game.decor, ...plan.missing.map(() => ({ type: 'road' }))]).score : comfort;

  function choose(id: string) {
    if (busy || pending.current || ![...mines, ...homes].some(site => site.id === id)) return;
    const a = mines.some(site => site.id === id) ? id : mineId;
    const b = homes.some(site => site.id === id) ? id : homeId;
    if (a === mineId && b === homeId) return;
    setReceipt(null);
    setChoice({ mineId: a, homeId: b, plan: blueLine(game, a, b) });
  }

  async function build() {
    if (busy || pending.current || !plan || !pay) return;
    pending.current = true;
    try {
      setReceipt(await onConfirm(plan));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Не удалось проверить оплату.');
    } finally { pending.current = false; }
  }

  return <div className="blueLinePlanner">
    <div className="blueLineHead">
      <strong><BlueLineMark />Синяя линия</strong>
      <button type="button" className="miniButton" disabled={busy} onClick={onClose}>{connected ? 'Готово' : 'Отмена'}</button>
    </div>
    <div className="blueLineEnds" aria-live="polite">
      <span><b>А</b>{point(mine)}</span><GameIcon name="arrow" size={14} /><span><b>Б</b>{point(home)}</span>
    </div>
    {(mines.length > 1 || homes.length > 1) && <small>Нажми на другую шахту или дом, чтобы сменить маршрут.</small>}
    {children({ plan, mineId, homeId, eligible: [...mines, ...homes].map(site => site.id), onSelect: choose, busy })}
    <div className="blueLineQuote" aria-live="polite" aria-atomic="true">
      {plan && <div className="blueLineLegend">
        <span>Новые · {count}</span><span>Готовые · {plan.path.length - count}</span>
        <span>Свободно · {free}</span>
      </div>}
      {error && !connected ? <>
        <p role="alert">{error}</p>
        <button type="button" className="miniButton" disabled={busy} onClick={async () => {
          if (await onRefresh()) setError('');
        }}>Сверить с картой</button>
      </> : !plan ? <>
        <strong>{!mine || !home ? 'Здание больше недоступно' : free ? 'Проход перекрыт' : 'Все клетки заняты'}</strong>
        <p>Настил можно уложить по свободным клеткам без диагоналей. Попробуй передвинуть здание или декор.</p>
        <div className="blueLineRow">
          <button type="button" className="miniButton" disabled={busy} onClick={() => onAction('map')}>К зданиям</button>
          {game.decor.length > 0 && <button type="button" className="miniButton" disabled={busy} onClick={() => onAction('decor')}>К декору</button>}
          {Number(game.state.hq_level) < 5 && !free && <button type="button" className="miniButton" disabled={busy} onClick={() => onAction('upgrade_hq')}>К базе</button>}
        </div>
      </> : connected ? <div data-blue-line-ready>
        <strong>{plan.path.length ? 'Путь домой открыт' : 'Дом рядом с шахтой'}</strong>
        <p>{receipt ? 'Новых секций · ' + receipt.sections + '. Списано ' + receipt.cost + ' кредитов.'
          : plan.path.length ? 'Весь настил уже на месте. Платить не нужно.' : 'Можно дойти напрямую. Настил не нужен.'}</p>
        {story && <p className="blueLineStory">«Как ты узнала, когда ставить чайник?» Саша подвела Лиду к окну. «Видишь, как фонарики качаются? А твой я сразу узнаю. Ты на ходу киваешь».</p>}
      </div> : <>
        <div className="blueLineRow">
          <strong>{count} × {DECOR_CATALOG.road.credits} = <GameAmount resource="credits">{plan.cost}</GameAmount></strong>
          <span>Комфорт {comfort} → {after}</span>
        </div>
        <small>Свободных клеток после укладки · {free - count}. Доход зданий не изменится.</small>
        {changed ? <>
          <p>Город изменился. На карте новый путь.</p>
          <button type="button" className="miniButton" disabled={busy} onClick={() => setChoice(bestChoice(plan))}>Проверить новую смету</button>
        </> : short ? <div className="blueLineRow">
          <strong>Не хватает {short} кр.</strong>
          <button type="button" className="miniButton" disabled={busy} onClick={() => onAction(source.action)}>{source.label}</button>
        </div> : <>
          <button type="button" className="action" disabled={busy || !pay} onClick={build} data-blue-line-confirm>
            Проложить за {plan.cost} кредитов
          </button>
          {pay && <small>Баланс после оплаты · {balance - plan.cost} кр.</small>}
        </>}
      </>}
    </div>
  </div>;
}
