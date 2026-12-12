'use client';

import { useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { CityActionSheet } from '@/components/CityActionSheet';
import { DecorArt } from '@/components/DecorArt';
import { GameAmount, GameIcon } from '@/components/GameIcon';
import { COMFORT_MAX, COMFORT_MILESTONES, calculateComfort, comfortAvailableCeiling, comfortPlacementGain } from '@/lib/game/comfort';
import { decorRequirements, type DecorCatalogItem } from '@/lib/game/decor';
import { RESEARCH_TREE } from '@/lib/game/research';
import '@/app/decor.css';

type Props = {
  catalog: DecorCatalogItem[];
  decor: { id: string; type: string; x: number; y: number }[];
  hqLevel: number;
  completedResearch: string[];
  resources: { credits?: number };
  busy: boolean;
  highestComfort?: number;
  freeCells?: number;
  suggestedLocation?: string;
  onPlace: (type: string) => void;
  onResearch: (key: string) => void;
  onUpgradeHq: () => void;
  onAchievements?: () => void;
  onOpenMap?: () => void;
  onFindOnMap?: (decorId: string) => void;
};

const number = (value: number) => value.toLocaleString('ru-RU', { maximumFractionDigits: 20 });

export function DecorPanel(props: Props) {
  const id = useId();
  const [view, setView] = useState<'available' | 'comfort' | 'placed' | 'locked'>('available');
  const [selectedType, setSelectedType] = useState<string | null>(null);
  const [selectedPlacedId, setSelectedPlacedId] = useState<string | null>(null);
  const lockedFilterRef = useRef<HTMLButtonElement>(null);
  const comfort = calculateComfort(props.decor);
  const best = Math.min(COMFORT_MAX, Math.max(comfort.score, Number.isFinite(props.highestComfort) ? Number(props.highestComfort) : 0));
  const next = COMFORT_MILESTONES.find(milestone => milestone.target > best);
  const rewardsUnlocked = best >= COMFORT_MILESTONES[0].target;
  const placedCounts = new Map<string, number>();
  for (const item of props.decor) placedCounts.set(item.type, (placedCounts.get(item.type) ?? 0) + 1);
  const available = props.catalog.filter(item => decorRequirements(item, props.hqLevel, props.completedResearch).unlocked);
  const locked = props.catalog.filter(item => !decorRequirements(item, props.hqLevel, props.completedResearch).unlocked);
  const comfortItems = available.filter(item => comfortPlacementGain(props.decor, item.type) > 0);
  const placedTypes = props.catalog.filter(item => (placedCounts.get(item.type) ?? 0) > 0);
  const availableCeiling = comfortAvailableCeiling(available.map(item => item.type));
  const items = { available, comfort: comfortItems, placed: placedTypes, locked }[view];
  const selected = props.catalog.find(item => item.type === selectedType);
  const selectedPlaced = selected ? props.decor.filter(item => item.type === selected.type)
    .sort((a, b) => a.y - b.y || a.x - b.x || a.id.localeCompare(b.id)) : [];
  const chosenPlacedId = selectedPlaced.find(item => item.id === selectedPlacedId)?.id ?? selectedPlaced[0]?.id ?? '';
  const credits = Number(props.resources.credits ?? 0);
  const balance = Number.isFinite(credits) ? credits : 0;
  const full = Number.isFinite(props.freeCells) && Number(props.freeCells) <= 0;
  const selectedRequirements = selected ? decorRequirements(selected, props.hqLevel, props.completedResearch) : null;
  const selectedGain = selected ? comfortPlacementGain(props.decor, selected.type) : 0;
  const selectedCount = selectedPlaced.length;
  const researchName = selected?.researchRequirementName ?? RESEARCH_TREE.find(research => research.key === selected?.unlockResearch)?.name ?? 'нужную технологию';
  const needsNewTypes = next && next.target > availableCeiling && locked.length > 0;
  const emptyLabel = {
    available: locked.length ? 'Пока нет доступного декора.' : 'Каталог декора пуст.',
    placed: 'В городе пока нет декора.',
    locked: 'Все виды декора открыты.',
    comfort: comfort.score === COMFORT_MAX ? 'Комфорт уже максимальный.' : 'Для роста комфорта нужны новые виды декора.',
  };

  function closeThen(action: () => void) {
    // Restore map scroll and focus before the next screen opens.
    flushSync(() => setSelectedType(null));
    action();
  }

  function gainLabel(gain: number) {
    return gain > 0 ? `+${gain} к комфорту` : comfort.score === COMFORT_MAX ? 'Комфорт максимален' : 'Для оформления';
  }

  function showLockedTypes() {
    setView('locked');
    lockedFilterRef.current?.focus({ preventScroll: true });
    lockedFilterRef.current?.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }

  return <>
    <section className="card decorPanel" data-decor-panel aria-labelledby={`${id}-title`}>
      <div className="decorPanelHeading">
        <h2 id={`${id}-title`}><GameIcon name="decor" />Комфорт</h2>
        <span className="decorComfortValue" aria-label={`Текущий комфорт: ${comfort.score} из ${COMFORT_MAX}`}>
          <GameIcon name="comfort" size={17} /><strong>{comfort.score}</strong><small>/{COMFORT_MAX}</small>
        </span>
      </div>
      <div className="decorComfortTrack" role="progressbar" aria-label="Текущий комфорт колонии" aria-valuemin={0} aria-valuemax={COMFORT_MAX} aria-valuenow={comfort.score}><i style={{ width: `${comfort.score}%` }} /></div>
      <div className="decorComfortSummary">
        <span>Рекорд {best}</span><span>В городе {comfort.total}</span>
      </div>
      <div className="decorNextGoal" data-decor-next-goal>
        {next ? <>
          <span>Цель {next.target} · осталось {next.target - comfort.score}</span>
          <strong><GameIcon name="gift" size={16} />{next.reward}</strong>
        </> : <strong><GameIcon name="check" size={15} />Все награды открыты</strong>}
        {needsNewTypes && <div className="decorGoalUnlock" data-decor-goal-unlock>
          <small data-decor-available-ceiling>Доступный декор даёт до {availableCeiling} очков. Для цели нужны новые виды.</small>
          <button type="button" className="miniButton" data-decor-show-locked onClick={showLockedTypes}>
            Как открыть декор<GameIcon name="arrow" size={13} />
          </button>
        </div>}
      </div>
      {props.onAchievements && rewardsUnlocked && <button type="button" className="miniButton decorRewardsLink" disabled={props.busy} onClick={props.onAchievements}>К наградам за комфорт<GameIcon name="arrow" size={13} /></button>}
      {full && <div className="decorFullMap" role="status">
        <strong>На карте нет свободных клеток</strong>
        {props.onOpenMap && <button type="button" className="miniButton" data-decor-open-map disabled={props.busy} onClick={props.onOpenMap}>Открыть карту<GameIcon name="arrow" size={13} /></button>}
      </div>}
      <div className="decorFilters" role="group" aria-label="Виды декора">{([
        ['available', 'Открыто', available.length], ['comfort', 'Для комфорта', comfortItems.length],
        ['placed', 'В городе', placedTypes.length], ['locked', 'Закрыто', locked.length],
      ] as const).map(([key, label, count]) => <button key={key} ref={key === 'locked' ? lockedFilterRef : undefined} type="button" data-decor-view={key} className={view === key ? 'isActive' : ''} aria-pressed={view === key} onClick={() => setView(key)}>{label} <span>{count}</span></button>)}</div>
      <div className="decorItems" data-decor-catalog-view={view}>{items.map(item => {
        const requirements = decorRequirements(item, props.hqLevel, props.completedResearch);
        const gain = comfortPlacementGain(props.decor, item.type);
        const count = placedCounts.get(item.type) ?? 0;
        const status = !requirements.hqMet ? `Центр ур. ${item.unlockHq}` : !requirements.researchMet ? 'Нужна технология'
          : full ? 'Нет места' : balance < item.credits ? 'Нужны кредиты' : null;
        return <button type="button" className={`decorCatalogTile${requirements.unlocked || view === 'placed' ? '' : ' isLocked'}`} key={item.type} data-decor-type={item.type} aria-haspopup="dialog" onClick={() => setSelectedType(item.type)}>
          <span className="decorItemArt" aria-hidden="true"><DecorArt type={item.type} /></span>
          <strong>{item.name}{count > 0 && <span className="decorItemOwned"><span className="gameSrOnly"> В городе </span><span aria-hidden="true"> ×</span>{number(count)}</span>}</strong>
          {view === 'placed' ? <span className="decorTileStatus isReady">{props.onFindOnMap ? 'Найти на карте' : 'Об объекте'}<GameIcon name="arrow" size={14} /></span> : <>
            <span className="decorItemPrice" data-decor-price={item.type}><GameAmount resource="credits">{number(item.credits)}</GameAmount></span>
            <span className={`decorItemGain${gain === 0 ? ' isNeutral' : ''}`}>{gainLabel(gain)}</span>
            {status && <span className="decorTileStatus">{!requirements.unlocked && <GameIcon name="lock" size={12} />}{status}</span>}
          </>}
        </button>;
      })}</div>
      {items.length === 0 && <div className="decorEmpty" role="status">
        <p>{emptyLabel[view]}</p>
        <div className="decorEmptyActions">
          {view !== 'available' && available.length > 0 && <button type="button" className="miniButton" data-decor-show-available onClick={() => setView('available')}>Доступный декор<GameIcon name="arrow" size={13} /></button>}
          {view !== 'locked' && locked.length > 0 && <button type="button" className="miniButton" data-decor-empty-locked onClick={showLockedTypes}>Закрытые виды<GameIcon name="arrow" size={13} /></button>}
        </div>
      </div>}
      <details className="gameDetails decorInstructions">
        <summary>Как повысить комфорт</summary>
        <p>Первый объект каждого вида даёт полный бонус, второй — половину. Третий и следующие только украшают город.</p>
        {!needsNewTypes && <p data-decor-available-ceiling>С открытыми видами можно набрать до {availableCeiling} из {COMFORT_MAX} очков.</p>}
        <p>Каждый объект занимает клетку. До подтверждения размещение можно отменить. Перенос бесплатный, при демонтаже вернётся половина цены.</p>
        <p>Расположение, время вне игры, темы и монументы из магазина на комфорт не влияют. Декор не меняет производство и рейтинг города.</p>
        <p>Награды за рекорд забирай в достижениях. При демонтаже рекорд сохраняется.</p>
        <div className="decorMilestones" aria-label="Награды за комфорт">
          {COMFORT_MILESTONES.map(milestone => <div className={best >= milestone.target ? 'isReached' : ''} key={milestone.target}>
            <strong><GameIcon name={best >= milestone.target ? 'check' : 'comfort'} size={13} />{milestone.target} очков</strong>
            <span>{milestone.reward}</span>
            <small>{best >= milestone.target ? 'Открыта в достижениях' : 'Предстоит открыть'}</small>
          </div>)}
        </div>
      </details>
    </section>
    <CityActionSheet open={!!selected} title={selected?.name ?? 'Декор'} eyebrow="Декор" closeLabel="Закрыть описание декора" onClose={() => setSelectedType(null)}>
      {selected && selectedRequirements && <section className="card decorDetails" data-decor-details={selected.type}>
        <div className="decorDetailHeading">
          <span className="decorDetailArt" aria-hidden="true"><DecorArt type={selected.type} /></span>
          <div><h2>{selected.name}</h2><span>{selectedCount > 0 && 'Новая копия · '}{gainLabel(selectedGain)}</span></div>
        </div>
        {selectedCount > 0 && <div className="decorPlacedObjects" data-decor-placed-objects>
          {selectedCount === 1 ? <p>В городе · клетка {selectedPlaced[0].x + 1}:{selectedPlaced[0].y + 1}</p>
            : <label htmlFor={`${id}-placed`}>В городе · {number(selectedCount)}
              <select id={`${id}-placed`} data-decor-placed-select value={chosenPlacedId} onChange={event => setSelectedPlacedId(event.target.value)}>
                {selectedPlaced.map(item => <option key={item.id} value={item.id}>Клетка {item.x + 1}:{item.y + 1}</option>)}
              </select>
            </label>}
          {props.onFindOnMap && <button type="button" className="action secondary" data-decor-find={chosenPlacedId} disabled={props.busy}
            onClick={() => {
              if (props.busy || !selectedPlaced.some(item => item.id === chosenPlacedId)) return;
              closeThen(() => props.onFindOnMap?.(chosenPlacedId));
            }}>Показать на карте<GameIcon name="arrow" size={15} /></button>}
        </div>}
        <div className="decorDetailCost">
          <span>{selectedCount > 0 ? 'Цена копии' : 'Цена размещения'}</span>
          <strong><GameAmount resource="credits">{number(selected.credits)}</GameAmount></strong>
        </div>
        {selectedRequirements.unlocked ? <>
          <button type="button" className="action" data-decor-place disabled={props.busy || balance < selected.credits || full}
            onClick={() => closeThen(() => props.onPlace(selected.type))}>
            <GameIcon name="build" size={16} />{props.suggestedLocation ? `К клетке ${props.suggestedLocation}` : selectedCount > 0 ? 'Выбрать место для копии' : 'Выбрать место'}
          </button>
          {balance < selected.credits && <p className="decorItemShortage" role="status">Не хватает <GameAmount resource="credits">{number(Math.ceil(selected.credits - balance))}</GameAmount></p>}
          {full ? <div className="decorFullMap">
            <strong>На карте нет свободных клеток</strong>
            {props.onOpenMap && <button type="button" className="miniButton" data-decor-open-map disabled={props.busy} onClick={() => closeThen(props.onOpenMap!)}>Открыть карту<GameIcon name="arrow" size={13} /></button>}
          </div> : <p className="decorPlacementHint">Кредиты спишутся после нажатия «Разместить здесь».</p>}
        </> : <div className="decorItemGate">
          {!selectedRequirements.hqMet && <span>Нужен центр колонии ур. {selected.unlockHq}</span>}
          {!selectedRequirements.researchMet && <span>Изучи «{researchName}»</span>}
          {!selectedRequirements.hqMet && <button type="button" className="action secondary" data-decor-upgrade disabled={props.busy} onClick={() => closeThen(props.onUpgradeHq)}>К центру колонии<GameIcon name="arrow" size={15} /></button>}
          {!selectedRequirements.researchMet && selected.unlockResearch && <button type="button" className="action secondary" data-decor-research disabled={props.busy} onClick={() => closeThen(() => props.onResearch(selected.unlockResearch!))}>План исследования<GameIcon name="arrow" size={15} /></button>}
        </div>}
        {props.busy && <p className="decorPlacementHint" role="status">Дождись завершения действия.</p>}
        <details className="gameDetails">
          <summary>Об объекте и бонусах</summary>
          <p>{selected.description}</p>
          <p>Первый объект даёт +{selected.comfort} к комфорту, второй +{Math.floor(selected.comfort / 2)}. Остальные только украшают город. Предел комфорта для города — {COMFORT_MAX}.</p>
          {selectedCount > 0 && <p>Чтобы бесплатно перенести объект, выбери его на карте.</p>}
        </details>
      </section>}
    </CityActionSheet>
  </>;
}
