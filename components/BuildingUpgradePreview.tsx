import { useId } from 'react';
import { GameIcon } from '@/components/GameIcon';
import type { UpgradePreview } from '@/lib/game/upgrade-preview';
import '@/app/building-upgrade-preview.css';

export type BuildingUpgradePreviewData = Omit<UpgradePreview, 'metrics'> & {
  metrics: Readonly<UpgradePreview['metrics']>;
};

/** The caller supplies verified benefits; this view never starts an upgrade. */
export function BuildingUpgradePreview({ preview }: { preview: BuildingUpgradePreviewData | null }) {
  const id = useId();
  if (!preview || !Number.isInteger(preview.currentLevel) || !Number.isInteger(preview.targetLevel)
    || preview.currentLevel < 1 || preview.targetLevel <= preview.currentLevel) return null;
  const changes = preview.metrics.filter(metric => metric.before !== metric.after);
  const unchanged = preview.metrics.filter(metric => metric.before === metric.after);

  return <section className="buildingUpgradePreview" aria-labelledby={`${id}-title`} data-upgrade-preview>
    <div className="buildingUpgradePreviewHeading">
      <h3 id={`${id}-title`}>{preview.title ?? 'Что изменится'}</h3>
      <span className="buildingUpgradeLevels" aria-label={`Уровень ${preview.currentLevel}, после улучшения ${preview.targetLevel}`}>
        <span>Ур. {preview.currentLevel}</span><GameIcon name="arrow" size={13} /><strong>{preview.targetLevel}</strong>
      </span>
    </div>
    {changes.length > 0 &&
      <dl className="buildingUpgradeMetrics">
        {changes.map(metric => <div className="buildingUpgradeMetric" key={metric.key} data-upgrade-metric={metric.key}>
          <dt>{(metric.resource || metric.icon) && <GameIcon name={metric.resource ?? metric.icon!} size={18} />}<span>{metric.label}</span></dt>
          <dd><span className="buildingUpgradeBefore"><span className="gameSrOnly">Сейчас: </span>{metric.before}</span>
            <GameIcon name="arrow" size={13} />
            <strong className="buildingUpgradeAfter"><span className="gameSrOnly">После: </span>{metric.after}</strong></dd>
        </div>)}
      </dl>}
    {preview.note && <p className="buildingUpgradeNote">{preview.note}</p>}
    {(preview.details || unchanged.length > 0) && <details className="gameDetails" key={preview.details ?? preview.targetLevel}>
      <summary>{unchanged.length ? 'Что останется прежним' : 'Как рассчитано'}</summary>
      {unchanged.length > 0 && <dl className="buildingUpgradeUnchanged">
        {unchanged.map(metric => <div key={metric.key} data-upgrade-metric={metric.key}>
          <dt>{metric.label}</dt><dd>{metric.after}</dd>
        </div>)}
      </dl>}
      {preview.details && <p>{preview.details}</p>}
    </details>}
  </section>;
}
