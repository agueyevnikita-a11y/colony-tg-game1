'use client';

import { useState } from 'react';
import { flushSync } from 'react-dom';
import { HQ_UPGRADES, cityGridSize, type BuildingConfig, type BuildingType, type ResourceCost } from '@/lib/game/config';
import { constructionQueue, constructionQueueLimit } from '@/lib/game/construction';
import { buildTimeSec } from '@/lib/game/economy';
import { BuildingArt } from '@/components/BuildingArt';
import { CityActionSheet } from '@/components/CityActionSheet';
import { GameAmount, GameIcon } from '@/components/GameIcon';
import { ResourceShortage } from '@/components/ResourceShortage';
import { durationText as duration } from '@/lib/game/format';
import '@/app/building-catalog.css';

export type BuildingCategory = 'resources' | 'production' | 'development' | 'appearance';
export type CatalogBuilding = BuildingConfig & {
  type: BuildingType;
  unlockedByResearch?: boolean;
  researchRequirementName?: string | null;
};

type Props = {
  catalog: CatalogBuilding[];
  buildings: { type: string; status: string }[];
  hqLevel: number;
  resources: Record<string, unknown>;
  busy: boolean;
  category: BuildingCategory;
  onCategoryChange: (category: BuildingCategory) => void;
  suggestedLocation?: string;
  freeCells?: number;
  onOpenMap?: () => void;
  onRefresh?: () => void;
  onProduction?: () => void;
  onBuild: (type: string) => void;
  onPlanResearch: (key: string) => void;
  onUpgradeHq: () => void;
};

const CATEGORIES: { key: BuildingCategory; name: string; types: BuildingType[] }[] = [
  { key: 'resources', name: 'Добыча', types: ['mine', 'solar', 'deep_mine', 'solar_array', 'habitat'] },
  { key: 'production', name: 'Цеха', types: ['foundry', 'warehouse', 'logistics'] },
  { key: 'development', name: 'Развитие', types: ['research_lab', 'trade_hub', 'expedition_center'] },
  { key: 'appearance', name: 'Облик', types: ['alliance_hub', 'observatory'] },
];

const ROLES: Record<string, string> = {
  foundry: 'Делает детали из руды', warehouse: 'Увеличивает вместимость',
  research_lab: 'Наука и технологии', trade_hub: 'Контракты и рынок', expedition_center: 'Полёты за добычей',
  logistics: 'Проекты снабжения', alliance_hub: 'Повышает рейтинг города', observatory: 'Повышает рейтинг города',
};

function number(value: number) { return value.toLocaleString('ru-RU', { maximumFractionDigits: 20 }); }

function buildingRole(item: CatalogBuilding) {
  if (!item.passive) return ROLES[item.type] ?? 'Здание колонии';
  const units = { ore: 'руды', energy: 'энергии', credits: 'кредитов' };
  return `${number(item.passive.perHour)} ${units[item.passive.resource]}/ч без бонусов`;
}

function BuildCost({ cost, resources }: { cost: ResourceCost; resources: Props['resources'] }) {
  return <span className="buildingCatalogCost">
    <span className="gameSrOnly">Стоимость</span>
    {Object.entries(cost).filter(([, amount]) => Number(amount) > 0).map(([resource, amount]) =>
      <span key={resource} className={Number(resources[resource] ?? 0) < amount ? 'isMissing' : undefined}>
        <GameAmount resource={resource}>{number(amount)}</GameAmount>
      </span>)}
  </span>;
}

function canAfford(cost: ResourceCost, resources: Record<string, unknown>) {
  return Object.entries(cost).every(([resource, required]) => !required || Number(resources[resource] ?? 0) >= required);
}

export function BuildingCatalog(props: Props) {
  const [selectedType, setSelectedType] = useState<string | null>(null);
  const selected = props.catalog.find((item) => item.type === selectedType);
  const category = CATEGORIES.find((item) => item.key === props.category) ?? CATEGORIES[0];
  const items = category.types.flatMap((type) => props.catalog.filter((item) => item.type === type));
  const available = items.filter((item) => props.hqLevel >= item.unlockHq);
  const future = items.filter((item) => props.hqLevel < item.unlockHq);
  const owned = (type: string) => props.buildings.filter((building) => building.type === type).length;
  const hqReady = selected ? props.hqLevel >= selected.unlockHq : false;
  const researchReady = selected?.unlockedByResearch !== false;
  const premium = props.resources.premium === true;
  const queue = constructionQueue(props.buildings, premium);
  const fullMap = props.freeCells !== undefined && props.freeCells <= 0;
  const gridSize = cityGridSize(props.hqLevel);
  const nextExpansion = fullMap && Object.keys(HQ_UPGRADES).map(Number).find(level => cityGridSize(level) > gridSize);
  const canRemoveDecor = fullMap && props.buildings.length < gridSize ** 2;
  const hqUpgrading = props.buildings.some(item => item.type === 'hq' && item.status === 'upgrading');
  const canUpgradeHq = Boolean(HQ_UPGRADES[props.hqLevel + 1]) && !hqUpgrading;
  const affordable = selected && canAfford(selected.baseBuildCost, props.resources);
  const missingParts = Number(props.resources.parts ?? 0) < (selected?.baseBuildCost.parts ?? 0);
  const blocked = fullMap || queue.full || !affordable;
  const queueLabel = `${queue.full ? 'Очередь заполнена' : 'Очередь'} · ${queue.count}/${queue.limit}`;

  function closeThen(action: () => void) {
    // Restore the page scroll and focus before a map or research navigation runs.
    flushSync(() => setSelectedType(null));
    action();
  }

  function tile(item: CatalogBuilding) {
    const count = owned(item.type);
    const requirement = props.hqLevel < item.unlockHq ? `База ур. ${item.unlockHq}`
      : item.unlockedByResearch === false ? 'Нужна технология' : null;
    const short = !canAfford(item.baseBuildCost, props.resources);
    const ready = !requirement && !short && !queue.full && !fullMap;
    return <button key={item.type} type="button" className={`buildingCatalogTile${ready ? ' isReady' : ''}`} data-building-type={item.type}
      aria-haspopup="dialog" onClick={() => setSelectedType(item.type)}>
      <BuildingArt type={item.type} />
      <span className="buildingCatalogTileInfo">
        <strong>{item.name}{count > 0 && <span className="buildingCatalogOwned">
          <span className="gameSrOnly"> В колонии </span><span aria-hidden="true"> ×</span>{count}
        </span>}</strong>
        <span className="buildingCatalogRole">{buildingRole(item)}</span>
        {requirement ? <span className="buildingCatalogStatus"><GameIcon name="lock" size={14} />{requirement}</span> : <>
          <BuildCost cost={item.baseBuildCost} resources={props.resources} />
          {short && <span className="buildingCatalogStatus">Не хватает ресурсов</span>}
        </>}
      </span>
      <GameIcon name="arrow" size={16} />
    </button>;
  }

  return <>
    <div className="buildingCatalogHeading">
      <h2><GameIcon name="build" />Строительство</h2>
      <button type="button" className="buildingCatalogHq" disabled={props.busy} onClick={props.onUpgradeHq}>
        <GameIcon name={canUpgradeHq ? 'upgrade' : 'building'} size={15} />
        {hqUpgrading ? 'База улучшается' : `База ур. ${props.hqLevel}`}<GameIcon name="arrow" size={14} />
      </button>
    </div>
    <div className="buildingCatalogCategories" role="group" aria-label="Назначение постройки">
      {CATEGORIES.map((item) => <button type="button" key={item.key}
        className={`buildingCatalogCategory ${category.key === item.key ? 'isSelected' : ''}`} data-building-category={item.key}
        aria-pressed={category.key === item.key} onClick={() => props.onCategoryChange(item.key)}>{item.name}</button>)}
    </div>
    <div className="buildingCatalogCapacity" role="status">
      <span className={queue.full ? 'isFull' : undefined}><GameIcon name="clock" size={15} />{queueLabel}</span>
      {fullMap ? <span className="isFull">Нет свободных клеток</span>
        : props.suggestedLocation ? <span>Клетка {props.suggestedLocation}</span>
        : props.freeCells !== undefined && <span>Свободных клеток · {props.freeCells}</span>}
    </div>
    {items.length > 0 ? <div className="buildingCatalogGrid">{(available.length ? available : future).map(tile)}</div>
      : <p className="buildingCatalogEmpty">В этом разделе пока нет построек.</p>}
    {available.length > 0 && future.length > 0 && <details className="gameDetails buildingCatalogFuture" key={category.key} data-building-future>
      <summary>Откроются позже ({future.length})</summary>
      <div className="buildingCatalogGrid">{future.map(tile)}</div>
    </details>}
    <CityActionSheet open={Boolean(selected)} title={selected?.name ?? 'Постройка'} eyebrow="Строительство" closeLabel="Закрыть карточку постройки" onClose={() => setSelectedType(null)}>
      {selected && <div className="buildingCatalogDetail" data-building-detail={selected.type}>
        <div className="buildingCatalogDetailHeading">
          <BuildingArt type={selected.type} />
          <div><h3>{selected.name}</h3><span>{buildingRole(selected)}</span></div>
        </div>
        <dl className="buildingCatalogFacts">
          <div><dt>Цена</dt><dd><BuildCost cost={selected.baseBuildCost} resources={props.resources} /></dd></div>
          <div><dt><GameIcon name="clock" size={14} />Время стройки</dt><dd>{duration(buildTimeSec(selected.type, 1, premium))}</dd></div>
        </dl>
        {(!hqReady || !researchReady) && <div className="buildingCatalogRequirements">
          {!hqReady && <p><GameIcon name="upgrade" size={14} />Нужна база ур. {selected.unlockHq} · сейчас {props.hqLevel}</p>}
          {!researchReady && selected.unlockResearch && <p><GameIcon name="research" size={14} />
            Изучи «{selected.researchRequirementName ?? selected.unlockResearch}»
          </p>}
        </div>}
        <div className="buildingCatalogActions">
          {!hqReady ? <button type="button" className="action" disabled={props.busy} onClick={() => closeThen(props.onUpgradeHq)}>
            <GameIcon name="upgrade" size={18} />{hqUpgrading ? 'Ход улучшения базы' : 'К улучшению базы'}
          </button> : !researchReady && selected.unlockResearch ? <button type="button" className="action" disabled={props.busy}
            onClick={() => closeThen(() => props.onPlanResearch(selected.unlockResearch!))}>
            <GameIcon name="research" size={18} />План исследования
          </button> : <>
            {blocked && <div className="buildingCatalogBlockers" role="status">
              {fullMap && <p>Нет свободных клеток. {canRemoveDecor ? 'Можно убрать декор на карте.'
                : nextExpansion ? `Карта расширится на уровне базы ${nextExpansion}.` : 'Можно улучшать существующие здания.'}</p>}
              {queue.full && <p>{queueLabel}. Дождись окончания стройки или улучшения.</p>}
              <ResourceShortage cost={selected.baseBuildCost} resources={props.resources} />
            </div>}
            <button type="button" className="action" data-building-place disabled={props.busy || blocked} onClick={() => closeThen(() => props.onBuild(selected.type))}>
              <GameIcon name="build" size={18} />{props.suggestedLocation ? `К клетке ${props.suggestedLocation}` : 'Выбрать место'}
            </button>
            {nextExpansion && <button type="button" className="action secondary" disabled={props.busy} onClick={() => closeThen(props.onUpgradeHq)}>
              <GameIcon name="upgrade" size={17} />{hqUpgrading ? 'Ход улучшения базы' : `Расширение карты · база ур. ${nextExpansion}`}
            </button>}
            {fullMap && props.onOpenMap && <button type="button" className="action secondary" disabled={props.busy} onClick={() => closeThen(props.onOpenMap!)}>
              <GameIcon name="city" size={17} />Открыть карту
            </button>}
            {!fullMap && missingParts && props.onProduction && <button type="button" className="action secondary" disabled={props.busy} onClick={() => closeThen(props.onProduction!)}>
              <GameIcon name="parts" size={17} />К производству деталей
            </button>}
            {!fullMap && blocked && props.onRefresh && <button type="button" className="miniButton" disabled={props.busy} onClick={props.onRefresh}>
              <GameIcon name="refresh" size={15} />{queue.full ? 'Проверить очередь' : 'Обновить запасы'}
            </button>}
            {!blocked && <p className="buildingCatalogPaymentHint">Ресурсы спишутся после нажатия «Построить здесь».</p>}
          </>}
          {!hqReady && !researchReady && selected.unlockResearch && <button type="button" className="miniButton" disabled={props.busy}
            onClick={() => closeThen(() => props.onPlanResearch(selected.unlockResearch!))}><GameIcon name="research" size={15} />План исследования</button>}
        </div>
        <details className="gameDetails">
          <summary>О здании и строительстве</summary>
          {selected.description && <p>{selected.description}</p>}
          <p>Одновременно можно строить и улучшать до {constructionQueueLimit(false)} зданий, с Premium — до {constructionQueueLimit(true)}.</p>
        </details>
      </div>}
    </CityActionSheet>
  </>;
}
