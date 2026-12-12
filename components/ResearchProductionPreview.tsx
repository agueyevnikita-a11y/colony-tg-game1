'use client';

import { useId } from 'react';
import { GameAmount, GameIcon } from '@/components/GameIcon';
import type { FoundryBuilding } from '@/lib/game/foundry';
import { durationText } from '@/lib/game/format';
import type { ResearchConfig } from '@/lib/game/research';
import { researchProductionPreview } from '@/lib/game/research-production-preview';
import '@/app/research-production-preview.css';

type Props = {
  researchKey: string;
  catalog: readonly ResearchConfig[];
  completed: readonly string[];
  buildings: readonly FoundryBuilding[];
  selectedBuildingId?: string | null;
};

export function ResearchProductionPreview(props: Props) {
  const id = useId();
  const preview = researchProductionPreview(props);
  if (!preview) return null;
  const { before, after, workshop } = preview;
  const thermal = props.researchKey === 'thermal_recovery';
  const precise = props.researchKey === 'precision_casting';
  const chain = preview.additionalPrerequisites.length > 0;
  const row = (label: string, quote: NonNullable<typeof before>, isAfter: boolean) => <div className={`researchCycleQuote${isAfter ? ' isAfter' : ''}`}>
    <strong>{label}</strong>
    <span className="researchCycleOutput"><GameAmount resource="parts">{quote.parts.toLocaleString('ru-RU')}</GameAmount> деталей</span>
    <span className="researchCycleCost"><GameAmount resource="ore">{quote.ore.toLocaleString('ru-RU')}</GameAmount><span>+</span><GameAmount resource="energy">{quote.energy.toLocaleString('ru-RU')}</GameAmount></span>
    <small><GameIcon name="clock" size={13} />{durationText(quote.seconds)}</small>
  </div>;
  return <div className="researchProductionPreview" data-research-production-preview={props.researchKey} aria-labelledby={`${id}-title`}>
    <details className="researchCycleDetails">
      <summary id={`${id}-title`}>
        <span className="researchCycleSummaryBody"><strong className="researchCycleHeading"><GameIcon name="foundry" size={17} />Что меняется в цехе</strong>
          <small>{before && after ? <>
            {precise
              ? <>Руда {before.ore} → {after.ore} · энергия {before.energy} → {after.energy}</>
              : <>{before.parts.toLocaleString('ru-RU')} → {after.parts.toLocaleString('ru-RU')} деталей за цикл</>}
            {chain && ' · после цепочки'}
          </> : 'Для сравнения нужен работающий цех'}</small></span>
        <GameIcon name="arrow" size={14} />
      </summary>
    {workshop && before && after ? <>
      <p className="researchCycleContext">Цех ({workshop.x + 1}, {workshop.y + 1}) · ур. {workshop.level}. Один новый цикл, обычный режим, без связи с соседями.</p>
      <div className="researchCycleComparison">
        {row(thermal && preview.done ? 'Без этой технологии' : 'Стандартный сплав', before, false)}
        {row(preview.done ? thermal ? 'С технологией' : 'Открытый рецепт' : chain ? 'После цепочки исследований' : 'После исследования', after, true)}
      </div>
      {chain && <p className="researchCycleChain">Сначала изучи {preview.additionalPrerequisites.map(item => `«${item.name}»`).join(', ')}. Бонусы учтены в расчёте.</p>}
      {!thermal && <p className="researchCycleTradeoff">{precise ? 'Рецепт бережёт руду ценой энергии и времени.' : 'Больше деталей за одно место в очереди, но выше предоплата руды.'}</p>}
    </> : <p className="researchCycleContext">После постройки или улучшения цеха обнови колонию, чтобы сравнить выпуск.</p>}
    <p className="researchCycleRule">Здесь указан расход на новый цикл. Исследование оплачивается отдельно. У оплаченных циклов сохраняются выпуск и время.</p>
    </details>
  </div>;
}
