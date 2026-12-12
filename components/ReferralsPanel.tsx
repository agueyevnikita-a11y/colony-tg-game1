'use client';

import { useRef, useState } from 'react';
import { GameAmount, GameIcon } from '@/components/GameIcon';
import { MechanicGuide } from '@/components/MechanicGuide';
import type { ReferralProgram } from '@/lib/game/referrals';
import '@/app/referrals.css';

type Props = {
  program?: ReferralProgram;
  busy: boolean;
  inviteLink?: string | null;
  betaRequired?: boolean;
  onShare: () => void;
  onClaim: () => Promise<{ count: number; credits: number; crystals: number }>;
  onViewCity: (userId: string) => void;
  onAchievements?: () => void;
  onUpgradeHq?: () => void;
  onRefresh?: () => void;
};

const n = (value: number) => value.toLocaleString('ru-RU');
const PAGE_SIZE = 4;
const STATUS_LABEL = { locked: 'Впереди', available: 'Забрать в достижениях', received: 'Получено', pending: 'Ожидает выдачи' };

export function ReferralsPanel({ program, busy, inviteLink, betaRequired, onShare, onClaim, onViewCity, onAchievements, onUpgradeHq, onRefresh }: Props) {
  const [page, setPage] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const [copyFeedback, setCopyFeedback] = useState('');
  const submittingRef = useRef(false);
  if (!program) return <section className="card referralsPanel"><h2><GameIcon name="network" />Сеть колоний</h2><p>Обнови колонию, чтобы увидеть приглашения и награды.</p>{onRefresh && <button type="button" className="miniButton" disabled={busy} onClick={onRefresh}>Обновить приглашения</button>}</section>;

  const pending = program.pendingCount > 0;
  const totalPages = Math.max(1, Math.ceil(program.friends.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages - 1);
  const visibleFriends = program.friends.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);
  const nextMilestone = program.roadmap.find((entry) => entry.status !== 'received');
  const ownBonusReady = Boolean(program.invitedBy?.qualified && !program.invitedBy.bonusClaimed);
  const ownBonusAhead = Boolean(program.invitedBy && !program.invitedBy.qualified && !program.invitedBy.bonusClaimed);
  const ownLevelReached = ownBonusAhead && Number(program.invitedBy?.hqLevel) >= program.qualificationHq;
  const locked = busy || submitting;
  async function claim() {
    if (!program?.enabled || !pending || busy || submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setFeedback('');
    setError('');
    try {
      const result = await onClaim();
      setFeedback(result.count ? `Получено: ${n(result.credits)} кредитов и ${n(result.crystals)} кристаллов.` : 'Все доступные награды уже получены.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось получить награду. Попробуй снова.');
    } finally { submittingRef.current = false; setSubmitting(false); }
  }
  async function copy() {
    if (!inviteLink) return;
    try {
      await navigator.clipboard.writeText(inviteLink);
      setCopyFeedback('Ссылка скопирована');
    } catch { setCopyFeedback('Нажми на поле со ссылкой и скопируй её вручную.'); }
  }

  return <div className="referralsPanel">
    <section className="card referralHero">
      <h2><GameIcon name="network" />Приглашения</h2>
      <div className="referralPairReward">
        <span>Друг впервые входит по твоей ссылке. Когда он улучшит центр до ур. {program.qualificationHq}, бонус получат оба.</span>
        <div><GameAmount resource="credits" size={19}>+{n(program.reward.credits)}</GameAmount><GameAmount resource="crystals" size={19}>+{n(program.reward.crystals)}</GameAmount></div>
      </div>
      <div className="referralShareActions"><button className="action" onClick={onShare}><GameIcon name="share" size={17} />Пригласить друга</button>{inviteLink && <button className="action secondary" onClick={copy}><GameIcon name="copy" size={17} />Копировать ссылку</button>}</div>
      {inviteLink && <details className="referralLinkDetails"><summary>Моя ссылка</summary><input aria-label="Личная ссылка приглашения" readOnly value={inviteLink} onFocus={(event) => event.target.select()} /></details>}
      {copyFeedback && <p className="finePrint" role="status">{copyFeedback}</p>}
      {betaRequired && <p className="finePrint">Для входа в закрытый тест другу понадобится и бета-код.</p>}
      <MechanicGuide title="Условия бонуса" steps={[
        'Друг должен впервые открыть COLONY по твоей ссылке.',
        `После улучшения его центра до ур. ${program.qualificationHq} каждый из вас забирает свой бонус отдельно.`,
        'За каждую новую колонию бонус выдаётся один раз.',
      ]} />
    </section>

    <section className="card referralBonusCard">
      <div className="referralCounts"><div><b>{n(program.totalInvited)}</b><span>приглашено</span></div><div><b>{n(program.qualifiedInvited)}</b><span>дошли до ур. {program.qualificationHq}</span></div><div><b>{n(program.receivedCount)}</b><span>наград получено</span></div></div>
      {pending && <>
        <div className="referralClaimSummary">
          <GameIcon name="gift" size={24} />
          <div><strong>Готово наград · {n(program.pendingCount)}</strong>
            {ownBonusReady && <span>Включён бонус за твой центр</span>}
          </div>
        </div>
        <div className="referralClaimReward"><GameAmount resource="credits">+{n(program.pendingReward.credits)}</GameAmount><GameAmount resource="crystals">+{n(program.pendingReward.crystals)}</GameAmount></div>
        <button className="action" disabled={!program.enabled || locked} onClick={claim}>{submitting ? 'Получаем…' : 'Забрать награды'}</button>
      </>}
      {!program.enabled && <div className="referralRefresh"><p className="finePrint">Приглашения сохранены. Награды станут доступны после обновления.</p>{onRefresh && <button type="button" className="miniButton" disabled={locked} onClick={onRefresh}>Обновить приглашения</button>}</div>}
      {feedback && <div className="notice" role="status">{feedback}</div>}{error && <div className="notice error" role="alert">{error}</div>}
      {program.invitedBy && <div className="referralInvitedBy"><GameIcon name="social" size={19} /><div>
        <strong>Тебя пригласил {program.invitedBy.name}</strong>
        {program.invitedBy.bonusClaimed && <span>Бонус за твой центр получен</span>}
        {ownBonusAhead && <span>{ownLevelReached ? 'Уровень достигнут. Ждём подтверждения бонуса.' : `Для бонуса улучши центр с ур. ${program.invitedBy.hqLevel} до ур. ${program.qualificationHq}.`}</span>}
        {ownBonusAhead && (ownLevelReached
          ? onRefresh && <button type="button" className="miniButton" disabled={locked} onClick={onRefresh}>Проверить бонус</button>
          : onUpgradeHq && <button type="button" className="miniButton" disabled={locked} onClick={onUpgradeHq}><GameIcon name="city" size={16} />Показать центр на карте<GameIcon name="arrow" size={13} /></button>)}
      </div></div>}
    </section>

    <section className="card referralRoadmapCard">
      <h2><GameIcon name="trophy" />Достижения за приглашения</h2>
      {nextMilestone && <div className="referralNextReward"><span>{nextMilestone.status === 'available' ? 'Награда уже ждёт в достижениях' : nextMilestone.status === 'pending' ? 'Этап выполнен · ожидает выдачи' : `Следующая цель: ${nextMilestone.target} ${nextMilestone.target === 1 ? 'колония' : nextMilestone.target < 5 ? 'колонии' : 'колоний'} с центром ур. ${program.qualificationHq}`}</span><strong>{nextMilestone.rewardText}</strong>{nextMilestone.status === 'available' && onAchievements && <button className="miniButton" onClick={onAchievements}>Открыть достижения</button>}</div>}
      <details className="referralRoadmap"><summary>Все этапы сети · {program.roadmap.filter((entry) => entry.status === 'received').length}/{program.roadmap.length}</summary><ol>{program.roadmap.map((entry) => <li key={entry.target} className={`is-${entry.status}`}><span className="referralMilestoneNumber">{entry.status === 'received' ? <GameIcon name="check" size={17} /> : entry.target}</span><div><strong>{entry.name} · {entry.target}</strong><span>{entry.rewardText}</span><small>{STATUS_LABEL[entry.status]}</small></div>{entry.status === 'available' && onAchievements && <button className="miniButton" onClick={onAchievements}>Открыть</button>}</li>)}</ol></details>
    </section>

    <section className="card referralFriendsCard"><h2><GameIcon name="social" />Приглашённые колонии</h2>{program.friends.length ? <>
      <div className="referralFriends">{visibleFriends.map((friend) => <div className="referralFriend" key={friend.userId}><span className={`referralFriendIcon ${friend.qualifiedAt ? 'isQualified' : ''}`}><GameIcon name={friend.qualifiedAt ? 'check' : 'city'} size={19} /></span><div><strong>{friend.name}</strong><small>{friend.qualifiedAt ? friend.bonusClaimed ? 'Твоя награда получена' : 'Твоя награда готова' : `Центр ур. ${friend.hqLevel} → ${program.qualificationHq}`}</small></div><button className="miniButton" onClick={() => onViewCity(friend.userId)}>Город</button></div>)}</div>
      {totalPages > 1 && <nav className="referralPagination" aria-label="Страницы приглашённых"><button className="miniButton" disabled={!currentPage} onClick={() => setPage(currentPage - 1)}>Назад</button><span>{currentPage + 1}/{totalPages}</span><button className="miniButton" disabled={currentPage + 1 >= totalPages} onClick={() => setPage(currentPage + 1)}>Далее</button></nav>}
      {program.totalInvited > program.friends.length && <p className="finePrint">Показаны последние {program.friends.length} приглашений. В счётчиках и наградах учтены все.</p>}
    </> : <p className="referralEmpty">Здесь появятся друзья, которые впервые войдут по твоей ссылке.</p>}</section>
  </div>;
}
