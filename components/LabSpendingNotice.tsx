import { GameAmount } from '@/components/GameIcon';
import { labSpendingGap, type LabPlan } from '@/lib/game/lab-budget';
import type { ResourceCost } from '@/lib/game/config';

export function LabSpendingNotice({ resources, cost, plan }: {
  resources: Record<string, unknown>; cost: ResourceCost; plan: LabPlan | null;
}) {
  const gap = labSpendingGap(resources, cost, plan);
  if (!gap) return null;
  return <div className="labSpendingNotice">
    <span>После оплаты на {plan?.order ? 'плавку и исследовательский центр' : 'исследовательский центр'} не хватит</span>
    <strong>{Object.entries(gap).map(([key, amount]) => <GameAmount key={key} resource={key} showLabel>{amount.toLocaleString('ru-RU')}</GameAmount>)}</strong>
    {plan?.order ? <small>С учётом предложенной партии и оплаченных циклов, без будущей добычи.</small>
      : !!plan?.incoming && <small>Оплаченные циклы уже учтены.</small>}
  </div>;
}
