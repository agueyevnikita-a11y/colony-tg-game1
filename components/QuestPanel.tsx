'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { GameAmount, GameIcon } from '@/components/GameIcon';
import { MechanicGuide } from '@/components/MechanicGuide';
import type { AchievementRow } from '@/components/AchievementsPanel';
import { nearestAchievement, progressGoalForEvent, type ProgressDestination } from '@/lib/game/progress-goals';
import { compareQuestProgress, questNumber as number, questProgressRatio, relatedQuestForEvent, validQuestClaimReceipt,
  type QuestPeriod, type QuestClaimResult, type QuestSnapshot, type QuestCatalogEntry } from '@/lib/game/quest-guidance';
import '@/app/quests.css';

export type { QuestPeriod, QuestClaimResult } from '@/lib/game/quest-guidance';
export type QuestClaimSelection = { period: QuestPeriod; questKey: string } | { period: QuestPeriod; all: true };
export type QuestDestination = ProgressDestination;
type Quest = QuestSnapshot;
type QuestConfig = QuestCatalogEntry;
type Props = {
  period: QuestPeriod;
  quests: Quest[];
  catalog: readonly QuestConfig[];
  busy: boolean;
  onClaim: (selection: QuestClaimSelection) => Promise<QuestClaimResult>;
  onNavigate: (destination: QuestDestination) => void;
  onRefresh?: () => void;
  resetsAt?: string;
  achievements?: readonly AchievementRow[];
  relatedPeriod?: { period: QuestPeriod; quests: readonly Quest[]; catalog: readonly QuestConfig[]; resetsAt?: string };
  onAchievements?: (key: string) => void;
  onRelatedPeriod?: (period: QuestPeriod) => void;
};
type Feedback = { scope: string; error: boolean; text: string; result?: QuestClaimResult };

function quantity(value: number) { return value.toLocaleString('ru-RU', { maximumFractionDigits: 1 }); }
function resetTime(value: string | undefined) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' }) : null;
}
export function QuestPanel({ period, quests, catalog, busy, onClaim, onNavigate, onRefresh, resetsAt, achievements = [], relatedPeriod, onAchievements, onRelatedPeriod }: Props) {
  const id = useId();
  const [readyScope, setReadyScope] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [claimedIds, setClaimedIds] = useState<Set<string>>(() => new Set());
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const submitGuard = useRef(false);
  const scope = `${period}:${quests.map((quest) => quest.id).sort().join(',')}`;
  const locked = busy || pending !== null;
  const resetAt = Date.parse(resetsAt ?? '');
  const relatedResetAt = Date.parse(relatedPeriod?.resetsAt ?? '');
  const expired = Number.isFinite(resetAt) && resetAt <= now;

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const check = () => {
      clearTimeout(timer);
      const timestamp = Date.now();
      setNow(timestamp);
      const next = Math.min(...[resetAt, relatedResetAt].filter(value => value > timestamp));
      if (Number.isFinite(next)) timer = setTimeout(check, Math.min(next - timestamp, 2_147_483_647));
    };
    check();
    document.addEventListener('visibilitychange', check);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [resetAt, relatedResetAt]);

  const rows = quests.map((quest, index) => {
    const config = catalog.find((item) => item.key === quest.quest_key);
    const claimed = !!quest.claimed_at || claimedIds.has(quest.id);
    const progress = number(quest.progress), target = number(quest.target);
    const ready = !expired && !claimed && progress >= target && target > 0;
    return { quest, config, claimed, ready, progress, target, index, rank: ready ? 0 : claimed ? 2 : 1 };
  }).sort((left, right) => left.rank - right.rank || (left.rank === 1 ? compareQuestProgress(left.quest, right.quest) : 0) || left.index - right.index);
  const ready = rows.filter((row) => row.ready);
  const claimed = rows.filter((row) => row.claimed).length;
  const credits = quests.reduce((sum, quest) => sum + number(quest.credit_reward), 0);
  const crystals = quests.reduce((sum, quest) => sum + number(quest.crystal_reward), 0);
  const onlyReady = readyScope === scope && ready.length > 0;
  const visibleRows = onlyReady ? ready : rows;
  const visibleFeedback = feedback?.scope === scope ? feedback : null;
  const nextReset = resetTime(resetsAt);
  const nearestQuestId = !expired ? rows.find((row) => !row.claimed && !row.ready && row.config?.event !== 'daily_session'
    && progressGoalForEvent(row.config?.event) && questProgressRatio(row.quest) !== null && row.progress < row.target)?.quest.id : undefined;

  async function claim(questKey?: string) {
    if (locked || submitGuard.current) return;
    const submittedAt = Date.now();
    if (Number.isFinite(resetAt) && resetAt <= submittedAt) {
      setNow(submittedAt);
      return;
    }
    const selected = ready.filter((row) => !questKey || row.quest.quest_key === questKey);
    if (!selected.length || (!questKey && selected.length < 2)) return;
    submitGuard.current = true;
    setPending(questKey ?? 'all');
    setFeedback(null);
    const requestScope = scope;
    try {
      const result = await onClaim(questKey ? { period, questKey } : { period, all: true });
      if (!validQuestClaimReceipt(result, period, selected.map((row) => row.quest))) throw new Error('Обнови колонию, чтобы проверить результат получения награды.');
      const keys = new Set(result.questKeys);
      if (keys.size === ready.length) setReadyScope(null);
      // Snapshot IDs keep a response from hiding tomorrow's identically named quests.
      setClaimedIds((previous) => new Set([...previous, ...selected.filter((row) => keys.has(row.quest.quest_key)).map((row) => row.quest.id)]));
      setFeedback({ scope: requestScope, error: false, text: result.count ? `Получено наград: ${quantity(result.count)}.` : 'Проверь задания. Новых выплат нет.', result });
    } catch (cause) {
      setFeedback({ scope: requestScope, error: true, text: cause instanceof Error ? cause.message : 'Не удалось получить награду. Повтори попытку.' });
    } finally {
      submitGuard.current = false;
      setPending(null);
    }
  }

  return <section className="card questPanel" data-quest-panel={period} data-quest-period-state={expired ? 'expired' : 'current'} aria-labelledby={`${id}-title`} aria-busy={pending !== null}>
    <div className="questPanelHeading">
      <h2 id={`${id}-title`}><GameIcon name="missions" />{period === 'daily' ? 'Ежедневные задания' : 'Недельные задания'}</h2>
      {rows.length > 0 && <span className="questPeriod">{expired ? 'Прошлый набор' : `Получено ${claimed}/${rows.length}`}</span>}
    </div>
    <p className="questReset">{nextReset ? <>{expired ? 'Завершено' : 'Обновление'} · <time dateTime={resetsAt}>{nextReset}</time></> : 'Обновление по времени сервера'}</p>
    {expired && <div className="questPeriodNotice" data-quest-period-expired role="status"><strong><GameIcon name="clock" size={16} />Период завершился</strong>{onRefresh && <button type="button" className="miniButton" disabled={locked} onClick={onRefresh}>Обновить задания<GameIcon name="arrow" size={13} /></button>}</div>}
    {ready.length >= 2 && <div className="questBulk"><div><strong>К получению · {ready.length}</strong><span><GameAmount resource="credits">{quantity(ready.reduce((sum, row) => sum + number(row.quest.credit_reward), 0))}</GameAmount><GameAmount resource="crystals">{quantity(ready.reduce((sum, row) => sum + number(row.quest.crystal_reward), 0))}</GameAmount></span></div><button type="button" className="action" data-quest-claim-all disabled={locked} onClick={() => void claim()}>{pending === 'all' ? 'Получаем награды…' : 'Забрать все'}</button></div>}
    {visibleFeedback && <div className={`notice questFeedback${visibleFeedback.error ? ' error' : ''}`} data-quest-feedback role={visibleFeedback.error ? 'alert' : 'status'}><span>{visibleFeedback.text}</span>{(visibleFeedback.error || visibleFeedback.result?.count === 0) && onRefresh && <button type="button" className="miniButton" disabled={locked} onClick={onRefresh}>Обновить задания</button>}{!visibleFeedback.error && !!visibleFeedback.result?.count && <strong><GameAmount resource="credits">{quantity(visibleFeedback.result.credits)}</GameAmount><GameAmount resource="crystals">{quantity(visibleFeedback.result.crystals)}</GameAmount></strong>}</div>}
    {!expired && rows.length > 0 && <div className="questFilters" role="group" aria-label="Показать задания">
      <button type="button" className={!onlyReady ? 'active' : ''} aria-pressed={!onlyReady} onClick={() => setReadyScope(null)}>Все · {rows.length}</button>
      <button type="button" className={onlyReady ? 'active' : ''} aria-pressed={onlyReady} disabled={!ready.length} onClick={() => setReadyScope(scope)}>Готовые · <span data-quest-ready-count>{ready.length}</span></button>
    </div>}
    {visibleRows.length ? <div className="questList">{visibleRows.map(({ quest, config, claimed: received, ready: done, progress, target }) => {
      const action = progressGoalForEvent(config?.event);
      const related = !expired && action && relatedPeriod && relatedPeriod.period !== period ? relatedQuestForEvent({ ...relatedPeriod, event: config?.event ?? '', now }) : null;
      const achievement = !expired && action?.stat ? nearestAchievement(achievements, action.stat) : null;
      const percent = Math.min(100, Math.round(progress / Math.max(1, target) * 100));
      return <article key={quest.id} className={`questEntry${done ? ' isReady' : received ? ' isClaimed' : expired ? ' isExpired' : ''}`} data-quest-key={quest.quest_key} data-quest-status={received ? 'claimed' : expired ? 'expired' : done ? 'ready' : 'progress'} aria-labelledby={`${id}-${quest.id}`}>
        <div className="questEntryHeading">
          <h3 id={`${id}-${quest.id}`}>{config?.title ?? quest.quest_key}</h3>
          {received || expired || done ? <span className="questStatus"><GameIcon name={received ? 'check' : done ? 'gift' : 'clock'} size={13} />{received ? 'Получено' : expired ? 'Срок истёк' : 'Готово'}</span>
            : quest.id === nearestQuestId && <span className="questNextGoal" data-quest-next-goal><GameIcon name="target" size={13} />Ближайшая цель</span>}
        </div>
        {!received && !done && <>
          {config?.description && <p>{config.description}</p>}
          <div className="questProgress" role="progressbar" aria-label={config?.title ?? quest.quest_key} aria-valuemin={0} aria-valuemax={Math.max(1, target)} aria-valuenow={Math.min(progress, Math.max(1, target))}><i style={{ width: `${percent}%` }} /></div>
          <div className="questProgressText"><span>{quantity(Math.min(progress, target))}/{quantity(target)}</span>{!expired && <span>Осталось {quantity(Math.max(0, target - progress))}</span>}</div>
        </>}
        <div className="questEntryFoot"><div className="questReward" aria-label={received ? 'Полученная награда' : expired ? 'Награда прошлого периода' : 'Награда'}><GameAmount resource="credits">{quantity(number(quest.credit_reward))}</GameAmount><GameAmount resource="crystals">{quantity(number(quest.crystal_reward))}</GameAmount></div>{!received && !expired && (done ? <button type="button" className="miniButton questClaim" data-quest-claim={quest.quest_key} aria-label={`Забрать награду за задание «${config?.title ?? quest.quest_key}»`} disabled={locked} onClick={() => void claim(quest.quest_key)}>{pending === quest.quest_key ? 'Получаем…' : 'Забрать'}</button> : config?.event === 'daily_session' || !action ? onRefresh && <button type="button" className="miniButton questNavigate" data-quest-check disabled={locked} onClick={onRefresh}>Проверить<GameIcon name="arrow" size={13} /></button> : <button type="button" className="miniButton questNavigate" data-quest-navigate={action.destination} disabled={locked} onClick={() => onNavigate(action.destination)}><GameIcon name={action.icon} size={13} />{action.label}<GameIcon name="arrow" size={13} /></button>)}</div>
        {!received && !expired && action && (!done || related || achievement) && <details className="questGoalDetails" data-quest-goal-details><summary>{related || achievement ? 'Условия и другие цели' : 'Что засчитывается'}</summary><div>
            <p>{action.purpose}</p><p className="questActionHint" data-quest-action-hint>{action.countHint}</p>
            {related && <div className="questRelatedGoal" data-quest-related-period={relatedPeriod?.period}><strong>{relatedPeriod?.period === 'weekly' ? 'Недельная цель' : 'Ежедневная цель'} · {related.config.title}</strong><span>Осталось: {quantity(related.remaining)}. Награда: <GameAmount resource="credits">{quantity(number(related.quest.credit_reward))}</GameAmount> <GameAmount resource="crystals">{quantity(number(related.quest.crystal_reward))}</GameAmount></span>{onRelatedPeriod && <button type="button" className="miniButton" disabled={locked} onClick={() => onRelatedPeriod(relatedPeriod!.period)}>{relatedPeriod?.period === 'weekly' ? 'К недельной цели' : 'К ежедневной цели'}<GameIcon name="arrow" size={13} /></button>}</div>}
            {achievement && <div className="questRelatedGoal" data-quest-related-achievement={achievement.key}><strong>Долгосрочная цель · {achievement.title}</strong><span>Осталось: {quantity(Math.max(0, Number(achievement.target) - Number(achievement.progress)))}.</span>{onAchievements && <button type="button" className="miniButton" disabled={locked} onClick={() => onAchievements(achievement.key)}>К достижению<GameIcon name="arrow" size={13} /></button>}</div>}
            {(related || achievement) && <p className="questSharedHint">Награду за каждую цель забирай отдельно.</p>}
          </div></details>}
      </article>;
    })}</div> : !expired && <div className="questEmpty" role="status">Задания пока не загрузились.{onRefresh && <button type="button" className="miniButton" disabled={locked} onClick={onRefresh}>Обновить задания</button>}</div>}
    <MechanicGuide title="Правила и награды" steps={[
      'Прогресс сохраняется автоматически. Кнопка в задании открывает нужный раздел.',
      rows.length ? `Награды за весь набор · кредиты ${quantity(credits)}, кристаллы ${quantity(crystals)}.` : 'Обнови задания, чтобы увидеть награды.',
      `Забери награды до смены ${period === 'daily' ? 'игрового дня' : 'игровой недели'}. Время обновления показано в твоём часовом поясе.`,
    ]} />
  </section>;
}
