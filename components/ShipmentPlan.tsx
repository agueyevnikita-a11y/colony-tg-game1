'use client';

import type { ReactNode } from 'react';
import { GameAmount, GameIcon } from '@/components/GameIcon';
import type { LabOrder } from '@/lib/game/lab-budget';
import { shipmentPlan, type ShipmentSnapshot } from '@/lib/game/shipment-plan';
import type { SupplyProjectResource, SupplyProjectState } from '@/lib/game/supply-projects';
import '@/app/shipment-plan.css';

type Props = {
  game?: ShipmentSnapshot;
  project: Pick<SupplyProjectState, 'remaining' | 'ready' | 'completed'>;
  busy: boolean;
  onFill?: (resource: SupplyProjectResource, amount: number) => void;
  onProduction?: (order: LabOrder) => void;
  children?: ReactNode;
};
const format = (n: number) => n.toLocaleString('ru-RU');
const linkLabel = { none: '', ore: ' · экономия руды', energy: ' · экономия энергии' };
const cycleForms = new Intl.PluralRules('ru');
function cycles(n: number) {
  const form = cycleForms.select(n);
  return n + (form === 'one' ? ' цикл' : form === 'few' ? ' цикла' : ' циклов');
}

export function ShipmentPlan({ game, project, busy, onFill, onProduction, children }: Props) {
  const plan = shipmentPlan(game, project);
  if (!plan) return children ?? null;

  function fill(resource: SupplyProjectResource, amount: number) {
    const value = <GameAmount resource={resource}>{format(amount)}</GameAmount>;
    return onFill ? <button type="button" className="miniButton" data-shipment-fill={resource}
      disabled={busy} onClick={() => onFill(resource, amount)}>Подставить {value}</button> : value;
  }

  if (plan.kind === 'storage') return <aside className="shipmentPlan" data-shipment-plan="storage">
    <strong>Освободи место для плавки</strong>
    <p>Сначала доставь со склада <GameAmount resource="parts">{format(plan.release)}</GameAmount>. Тогда на складе хватит места ещё на один цикл.</p>
    {onFill && fill('parts', plan.release)}
  </aside>;

  const { order, short, safe, affected } = plan;
  const keep = affected.filter(key => safe[key] === 0);
  const send = affected.filter(key => safe[key] > 0);
  return <aside className="shipmentPlan" data-shipment-plan="batch">
    <strong>Оставь на обычную плавку</strong>
    <div className="shipmentQuote">
      <GameAmount resource="ore">{format(order.ore)}</GameAmount> +
      <GameAmount resource="energy">{format(order.energy)}</GameAmount>
      <GameIcon name="arrow" size={14} />
      <GameAmount resource="parts">{format(order.parts)}</GameAmount>
    </div>
    <small>{cycles(order.cycles)}{linkLabel[order.link]}
      {plan.remainingAfterBatch > 0 && <>. После партии останется произвести <GameAmount resource="parts">{format(plan.remainingAfterBatch)}</GameAmount>.</>}
    </small>
    {(short.ore > 0 || short.energy > 0) && <p className="shipmentGap">Для запуска не хватает
      {short.ore > 0 && <GameAmount resource="ore">{format(short.ore)}</GameAmount>}
      {short.energy > 0 && <GameAmount resource="energy">{format(short.energy)}</GameAmount>}
    </p>}
    {keep.length > 0 && <p>{keep.length === 2 ? 'Руду и энергию' : keep[0] === 'ore' ? 'Руду' : 'Энергию'} пока не отправляй.</p>}
    {send.length > 0 && <>
      <p>Можно отправить без задержки плавки</p>
      <div className="shipmentFills">{send.map(key => <span key={key}>{fill(key, safe[key])}</span>)}</div>
    </>}
    {onProduction && <button type="button" className="miniButton" data-shipment-production disabled={busy}
      onClick={() => onProduction(order)}>Проверить партию в цехе<GameIcon name="arrow" size={14} /></button>}
    {send.length > 0 && onFill && <small>«Подставить» только заполняет форму.</small>}
  </aside>;
}
