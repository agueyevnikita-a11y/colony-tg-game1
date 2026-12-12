'use client';

import { useEffect, useRef, useState } from 'react';
import { durationText } from '@/lib/game/format';
import { GameAmount, GameIcon } from '@/components/GameIcon';
import { ALLIANCE_DAILY_GOALS, allianceCreationQuote, contributionPoints, type AllianceCreationQuote, type AllianceResource } from '@/lib/game/alliance';
import { progressGoalForEvent } from '@/lib/game/progress-goals';
import { AllianceCooperationPanel, type AllianceCooperationState } from '@/components/AllianceCooperationPanel';
import { AllianceDirectory } from '@/components/AllianceDirectory';
import { SectionTabs } from '@/components/SectionTabs';
import type { AllianceDirectoryState } from '@/lib/game/alliance-directory';
import '@/app/alliance-panel.css';

type AllianceMember = {
  user_id: string;
  colony_name?: string;
  role: 'owner' | 'officer' | 'member';
  hq_level: string | number;
  city_score: string | number;
  contribution_points: string | number;
};

type AllianceState = {
  cooperation?: AllianceCooperationState;
  directory?: AllianceDirectoryState;
  entry?: { availableAt: string | null };
  membership?: { role: 'owner' | 'officer' | 'member' } | null;
  alliance?: {
    id?: string;
    name: string;
    code: string;
    members?: AllianceMember[];
    memberLimit: number;
    officerCount?: number;
    prestige: number;
    seasonPoints: number;
  };
  project?: {
    title: string;
    description: string;
    status: string;
    cycle: number;
    stage: number;
    ore_contributed: string | number;
    energy_contributed: string | number;
    parts_contributed: string | number;
    stageConfig: { title: string; description: string; target: Record<AllianceResource, number>; minimumContributionPoints: number; rewardCosmeticId?: string; rewardDays?: number };
    myContribution?: { points: string | number }[];
    canRestart?: boolean;
    restartAvailableAt?: string | null;
  };
  dailyGoals?: {
    goal_key: string;
    title?: string;
    description?: string;
    completed_at?: string | null;
    my_claimed_at?: string | null;
    my_contribution?: string | number;
    progress: string | number;
    target: string | number;
    reward_crystals: string | number;
    reward_credits: string | number;
  }[];
  recommended?: { id: string; name: string; code: string; members: number; member_limit: number; season_points: string | number }[];
  rules?: { createCost?: number; createCurrency?: 'credits' | 'crystals'; createHq?: number; joinHq?: number; memberLimit?: number; officerLimit?: number; rejoinCooldownHours?: number; restartCooldownHours?: number };
};

type Props = {
  alliance?: AllianceState;
  cooperation?: AllianceCooperationState;
  resources: Partial<Record<AllianceResource | 'credits' | 'science' | 'crystals', number | string>>;
  hqLevel: number;
  userId?: string;
  busy: boolean;
  enabled: boolean;
  initialCode?: string;
  onShare: () => void;
  onViewCity: (userId: string) => void;
  onAction: (path: string, body?: Record<string, unknown>) => Promise<any>;
  onDirectorySearch?: (query: string, page: number) => Promise<AllianceDirectoryState>;
  onRefresh?: () => void;
  onNavigate?: (action: 'build' | 'production' | 'contracts') => void;
  onPersonalResearch?: () => void;
  onOpenRating?: () => void;
  dailyResetsAt?: string | null;
};

type Feedback = { text: string; error: boolean; scope?: string };
type Confirmation = { kind: 'leave' } | { kind: 'kick' | 'transfer'; userId: string; name: string };
type AllianceSection = 'mining' | 'technology' | 'project' | 'goals' | 'members';
type EntrySection = 'find' | 'code' | 'create';
const MEMBERS_PER_PAGE = 5;
const RESOURCES: AllianceResource[] = ['ore', 'energy', 'parts'];
const RESOURCE_LABELS = { ore: 'руды', energy: 'энергии', parts: 'деталей' };
const RESOURCE_COLUMNS = { ore: 'ore_contributed', energy: 'energy_contributed', parts: 'parts_contributed' } as const;
const PROJECT_REWARD_NAMES: Record<string, string> = { effect_alliance_signal: 'Эффект «Общий сигнал»', frame_alliance_relay: 'Рамка «Ретранслятор»', monument_alliance_relay: 'Монумент орбитального ретранслятора' };
const n = (value: unknown) => Number(value ?? 0).toLocaleString('ru-RU');
const pct = (value: unknown, target: unknown) => Math.min(100, Math.max(0, Number(value ?? 0) / Math.max(1, Number(target ?? 1)) * 100));
const memberName = (member: AllianceMember) => member.colony_name || 'Колонист';
const DAILY_GOAL_ACTIONS: Record<string, { action: 'build' | 'production' | 'contracts'; label: string }> = {
  team_build: { action: 'build', label: 'К постройкам' },
  team_foundry: { action: 'production', label: 'К цехам' },
  team_contracts: { action: 'contracts', label: 'К контрактам' },
};

function timeRemaining(timestamp: string | null | undefined, now: number) {
  if (!timestamp) return '';
  return durationText((Date.parse(timestamp) - now) / 1000);
}

export function AlliancePanel({ alliance, cooperation, resources, hqLevel, userId, busy, enabled, initialCode = '', onShare, onViewCity, onAction, onDirectorySearch, onRefresh, onNavigate, onPersonalResearch, onOpenRating, dailyResetsAt }: Props) {
  const [code, setCode] = useState(initialCode);
  const [name, setName] = useState('');
  const [resource, setResource] = useState<AllianceResource>('ore');
  const [amount, setAmount] = useState('100');
  const [pendingKey, setPendingKey] = useState('');
  const [feedback, setFeedback] = useState<Record<string, Feedback>>({});
  const [membershipFeedback, setMembershipFeedback] = useState<Feedback | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [createConfirmation, setCreateConfirmation] = useState<(AllianceCreationQuote & { name: string }) | null>(null);
  const [section, setSection] = useState<AllianceSection>('mining');
  const [entrySection, setEntrySection] = useState<EntrySection>(() => initialCode ? 'code' : 'find');
  const [memberSearch, setMemberSearch] = useState('');
  const [memberPage, setMemberPage] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const submittingRef = useRef(false);
  const miningNavigationPending = useRef(false);
  const cooperationPanelRef = useRef<HTMLDivElement>(null);
  const contextRef = useRef({ owner: String(userId ?? ''), allianceKey: '' });
  useEffect(() => {
    if (section !== 'mining' || !miningNavigationPending.current) return;
    miningNavigationPending.current = false;
    const element = cooperationPanelRef.current;
    element?.focus({ preventScroll: true });
    element?.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [section]);
  useEffect(() => { setCode(initialCode); if (initialCode) setEntrySection('code'); }, [initialCode]);
  useEffect(() => { setSection('mining'); setConfirmation(null); setCreateConfirmation(null); setMemberSearch(''); setMemberPage(0); setFeedback({}); }, [alliance?.alliance?.id, alliance?.alliance?.code, userId]);
  useEffect(() => {
    setNow(Date.now());
    if (!(alliance?.project?.status === 'completed' && alliance.project.restartAvailableAt) && !alliance?.entry?.availableAt && !Number.isFinite(Date.parse(dailyResetsAt ?? ''))) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [alliance?.project?.status, alliance?.project?.restartAvailableAt, alliance?.entry?.availableAt, dailyResetsAt]);

  const locked = busy || !!pendingKey;
  const rules = alliance?.rules;
  const joinLevel = Number(rules?.joinHq ?? 2);
  const createLevel = Number(rules?.createHq ?? 3);
  const createQuote = allianceCreationQuote(rules);
  const createCost = createQuote?.cost ?? 0;
  const createCurrency = createQuote?.currency ?? 'crystals';
  const createCurrencyLabel = createCurrency === 'crystals' ? 'кристаллов' : 'кредитов';
  const createBalance = Number(resources[createCurrency] ?? 0);
  const cooldown = Number(rules?.rejoinCooldownHours ?? 24);
  const entryAvailableAt = alliance?.entry?.availableAt;
  const entryWaiting = !!entryAvailableAt && Date.parse(entryAvailableAt) > now;
  const entryWaitMessage = entryWaiting ? `После выхода действует перерыв. Осталось ${timeRemaining(entryAvailableAt, now)}.` : '';
  const directoryJoinIssue = entryWaitMessage || (hqLevel < joinLevel ? `Для вступления нужен центр колонии ур. ${joinLevel}. Сейчас ур. ${hqLevel}.` : '');
  const group = alliance?.alliance;
  contextRef.current = { owner: String(userId ?? ''), allianceKey: group?.id ?? group?.code ?? '' };
  const project = alliance?.project;
  const members = group?.members ?? [];
  const normalizedSearch = memberSearch.trim().toLocaleLowerCase('ru-RU').replace(/^@/, '');
  const matchingMembers = members.filter((member) => !normalizedSearch || [member.colony_name].some((value) => String(value ?? '').toLocaleLowerCase('ru-RU').includes(normalizedSearch)));
  const memberPages = Math.max(1, Math.ceil(matchingMembers.length / MEMBERS_PER_PAGE));
  const currentMemberPage = Math.min(memberPage, memberPages - 1);
  const visibleMembers = matchingMembers.slice(currentMemberPage * MEMBERS_PER_PAGE, (currentMemberPage + 1) * MEMBERS_PER_PAGE);
  const dailyGoals = alliance?.dailyGoals ?? [];
  const dailyResetAt = Date.parse(dailyResetsAt ?? '');
  const dailyScope = `${group?.id ?? group?.code ?? ''}:${dailyResetsAt ?? 'unknown'}`;
  const dailyExpired = Number.isFinite(dailyResetAt) && dailyResetAt <= now;
  const readyGoals = dailyExpired ? 0 : dailyGoals.filter((goal) => goal.completed_at && !goal.my_claimed_at && Number(goal.my_contribution ?? 0) > 0).length;
  const myRole = alliance?.membership?.role;
  const hasMembership = !!alliance?.membership && !!group;
  const cooperationState = cooperation ?? alliance?.cooperation;
  const ownerMustTransfer = myRole === 'owner' && members.length > 1;
  const available = Math.max(0, Math.floor(Number(resources[resource] ?? 0)));
  const needed = project ? Math.max(0, Number(project.stageConfig.target[resource] ?? 0) - Number(project[RESOURCE_COLUMNS[resource]] ?? 0)) : 0;
  const validInteger = /^[1-9]\d*$/.test(amount) && Number.isSafeInteger(Number(amount));
  const requested = validInteger ? Number(amount) : 0;
  const minimum = resource === 'parts' ? 10 : 100;
  const accepted = Math.min(requested, needed);
  const deficit = Math.max(0, accepted - available);
  const contributionIssue = !validInteger ? 'Введи целое положительное число без пробелов.'
    : requested < minimum ? `Минимальный запрос — ${n(minimum)} ${RESOURCE_LABELS[resource]}. Если до завершения этапа нужно меньше, спишется только остаток.`
    : !project || project.status !== 'active' ? 'Сейчас нет активного этапа.'
    : needed <= 0 ? 'Этот ресурс для текущего этапа уже собран. Выбери другой.'
    : deficit > 0 ? `Не хватает ${n(deficit)} ${RESOURCE_LABELS[resource]} для этого взноса.` : '';
  const cleanName = name.trim().replace(/\s+/g, ' ');
  const nameIssue = cleanName.length < 3 || cleanName.length > 28 ? 'Название должно содержать от 3 до 28 символов.'
    : !/^[\p{L}\p{N} ._\-]+$/u.test(cleanName) ? 'Используй буквы, цифры, пробел, точку, дефис или знак подчёркивания.' : '';
  const createDeficit = Math.max(0, createCost - createBalance);
  const joinIssue = entryWaitMessage || (hqLevel < joinLevel ? `Улучши центр колонии до ур. ${joinLevel}. Сейчас ур. ${hqLevel}.` : !code.trim() ? 'Введи код, которым поделился участник альянса.' : '');
  const createIssue = !createQuote ? 'Цена пока не получена. Обнови игру перед созданием альянса.'
    : entryWaitMessage || (hqLevel < createLevel ? `Для создания нужен центр колонии ур. ${createLevel}. Сейчас ур. ${hqLevel}.`
    : createDeficit > 0 ? `Нужно ${n(createCost)} ${createCurrencyLabel}, в наличии ${n(createBalance)}. Не хватает ${n(createDeficit)}.` : nameIssue);
  const createConfirmationMatches = !!createConfirmation && createConfirmation.name === cleanName && createConfirmation.cost === createCost && createConfirmation.currency === createCurrency;
  const restartWaiting = !!project?.restartAvailableAt && new Date(project.restartAvailableAt).getTime() > now;
  const hiddenMemberFeedback = Object.keys(feedback).filter((key) => key.startsWith('member-') && !visibleMembers.some((member) => key === `member-${member.user_id}`));
  const hiddenSectionFeedback = Object.keys(feedback).filter((key) =>
    ((key === 'contribute' || key === 'restart') && (section !== 'project' || !project)) ||
    (key.startsWith('daily-') && section !== 'goals') ||
    (key.startsWith('member-') && section !== 'members'));

  function cancelMemberConfirmation() {
    setConfirmation((previous) => previous?.kind === 'leave' ? previous : null);
  }

  function changeSection(next: AllianceSection) {
    if (next === section) return;
    cancelMemberConfirmation();
    setSection(next);
  }

  function status(key: string) {
    const item = feedback[key];
    if (key.startsWith('daily-') && item?.scope !== dailyScope) return null;
    return item ? <div className={`allianceFeedback ${item.error ? 'isError' : ''}`} role={item.error ? 'alert' : 'status'}>{item.text}{item.error && onRefresh && <button type="button" className="miniButton" disabled={locked} onClick={onRefresh}>Проверить альянс</button>}</div> : null;
  }

  async function act(key: string, path: string, body: Record<string, unknown> | undefined, success: (data: any) => string, membershipChange = false) {
    if (!enabled || busy || submittingRef.current || contextRef.current.owner !== String(userId ?? '') || contextRef.current.allianceKey !== (group?.id ?? group?.code ?? '')) return;
    submittingRef.current = true;
    setPendingKey(key);
    setFeedback((previous) => { const next = { ...previous }; delete next[key]; return next; });
    if (membershipChange) setMembershipFeedback(null);
    const requestContext = contextRef.current;
    const scope = path === '/api/alliance/daily/claim' ? dailyScope : undefined;
    try {
      const data = await onAction(path, body);
      if (contextRef.current.owner !== requestContext.owner || (!membershipChange && contextRef.current.allianceKey !== requestContext.allianceKey)) return;
      const result = { text: success(data), error: false, scope };
      setFeedback((previous) => ({ ...previous, [key]: result }));
      if (membershipChange) setMembershipFeedback(result);
      setConfirmation(null);
      setCreateConfirmation(null);
    } catch (cause) {
      if (contextRef.current.owner !== requestContext.owner || (!membershipChange && contextRef.current.allianceKey !== requestContext.allianceKey)) return;
      setFeedback((previous) => ({ ...previous, [key]: { text: cause instanceof Error ? cause.message : 'Не удалось выполнить действие. Попробуй ещё раз.', error: true, scope } }));
    } finally {
      submittingRef.current = false;
      setPendingKey('');
    }
  }

  function join(joinCode: string, key = 'join', allianceName?: string) {
    if (entryWaiting || hqLevel < joinLevel || !joinCode.trim()) return;
    void act(key, '/api/alliance/join', { code: joinCode.trim().toUpperCase() }, () => allianceName ? `Ты вступил в «${allianceName}».` : 'Ты вступил в альянс.', true);
  }

  function confirmCreate() {
    if (!createConfirmationMatches || !createConfirmation || createIssue || locked) return;
    const confirmed = createConfirmation;
    void act('create', '/api/alliance/create', {
      name: confirmed.name, expectedCreateCost: confirmed.cost, expectedCreateCurrency: confirmed.currency,
    }, () => `Альянс «${confirmed.name}» создан. Списано ${n(confirmed.cost)} ${confirmed.currency === 'crystals' ? 'кристаллов' : 'кредитов'}.`, true);
  }

  function confirmAction() {
    if (!confirmation || locked) return;
    if (confirmation.kind === 'leave') {
      if (ownerMustTransfer) return;
      void act('leave', '/api/alliance/leave', undefined, () => `Ты вышел из «${group?.name ?? 'альянса'}». Следующее вступление доступно через ${cooldown} ч.`, true);
      return;
    }
    const target = confirmation;
    const current = members.find((member) => String(member.user_id) === String(target.userId));
    const isMe = String(target.userId) === String(userId);
    if (!current || isMe) { setConfirmation(null); return; }
    const canKick = (myRole === 'owner' && current.role !== 'owner') || (myRole === 'officer' && current.role === 'member');
    if (target.kind === 'kick' ? !canKick : myRole !== 'owner') { setConfirmation(null); return; }
    void act(`member-${target.userId}`, `/api/alliance/manage/${target.kind}`, { userId: target.userId }, () => target.kind === 'kick' ? `«${target.name}» исключён из альянса.` : `Руководство передано игроку «${target.name}». Ты теперь обычный участник.`);
  }

  function confirmationBox(target: Confirmation) {
    const leave = target.kind === 'leave';
    return <div className="allianceConfirm" role="group" aria-label="Подтверждение действия">
      <strong>{leave ? `Выйти из «${group?.name ?? 'альянса'}»?` : target.kind === 'kick' ? `Исключить «${target.name}»?` : `Передать руководство игроку «${target.name}»?`}</strong>
      <p>{leave ? `${myRole === 'owner' ? 'Альянс будет удалён, поскольку в нём остался только ты. ' : ''}Взносы в проект не возвращаются. Оплаченные доли добычи и заработанные призы лиги сохранятся. Вступить в другой альянс или создать свой можно через ${cooldown} ч.` : target.kind === 'kick' ? `Игрок потеряет членство и сможет вступить в альянс снова через ${cooldown} ч. Взносы останутся в проекте. Его оплаченная добыча и заработанные призы лиги сохранятся.` : 'Ты станешь обычным участником и потеряешь управление альянсом. Новый владелец сможет назначать офицеров и передавать руководство.'}</p>
      <div className="allianceConfirmActions"><button type="button" className="miniButton" disabled={locked} onClick={() => setConfirmation(null)}>Отмена</button><button type="button" className={`miniButton ${target.kind === 'transfer' ? '' : 'dangerMini'}`} disabled={locked} onClick={confirmAction}>{pendingKey ? 'Выполняем…' : leave ? 'Да, выйти' : target.kind === 'kick' ? 'Да, исключить' : 'Да, передать'}</button></div>
    </div>;
  }

  if (!enabled) return <section className="card"><h2><GameIcon name="shield" />Альянсы временно на паузе</h2><p>Альянсы недоступны на текущем этапе закрытого теста. Уже созданные данные сохраняются.</p></section>;

  return <div className="alliancePanel">
    {hasMembership && group ? <>
      <section className="card allianceHero">
        <div className="cardTitleRow"><div><h2><GameIcon name="shield" />{group.name}</h2><p>Код: <b>{group.code}</b> · {members.length}/{group.memberLimit} участников · престиж {n(group.prestige)}</p></div><div className="coopHeroScience">{cooperationState?.progress ? <GameAmount resource="science" size={22}>{n(cooperationState.progress.sharedScience)}</GameAmount> : <span className="allianceScienceUnknown">Данные не загружены</span>}<span>общая наука</span></div></div>
        <details className="alliancePurpose" data-alliance-purpose><summary>Что развивать вместе</summary><div>
          <p><strong>Добыча</strong> даёт личные ресурсы за оплаченные смены и общую науку для технологий команды. Само вступление запасы колонии не увеличивает.</p>
          <p><strong>Цели дня</strong> продвигаются обычными стройками, плавками и контрактами. Для личной награды нужен вклад до завершения цели, а получить её нужно до смены игрового дня.</p>
          <p><strong>Мегапроект</strong> открывает оформление за накопленные AP текущего цикла. Это отдельный вклад; его не заменяют смены добычи или очки лиги.</p>
          <div className="alliancePurposeLinks"><button type="button" className="miniButton" disabled={locked} onClick={() => changeSection('technology')}>Технологии команды<GameIcon name="arrow" size={13} /></button><button type="button" className="miniButton" disabled={locked} onClick={() => changeSection('goals')}>Цели команды<GameIcon name="arrow" size={13} /></button>{onOpenRating && <button type="button" className="miniButton" disabled={locked} onClick={onOpenRating}>Недельная лига<GameIcon name="arrow" size={13} /></button>}</div>
        </div></details>
        <div className="allianceHeroActions"><button type="button" className="action" disabled={locked} onClick={onShare}><GameIcon name="share" size={15} />Пригласить</button><button type="button" className="action secondary" disabled={locked || ownerMustTransfer} onClick={() => { setConfirmation({ kind: 'leave' }); setFeedback((previous) => { const next = { ...previous }; delete next.leave; return next; }); }}>Выйти</button></div>
        {ownerMustTransfer && <p className="finePrint">Чтобы выйти, сначала передай руководство в разделе «Участники».</p>}
        {confirmation?.kind === 'leave' && confirmationBox(confirmation)}
        {status('leave')}
        {membershipFeedback && <div className="allianceFeedback" role="status">{membershipFeedback.text}</div>}
        {hiddenSectionFeedback.map((key) => <div key={key}>{status(key)}</div>)}
      </section>

      <SectionTabs label="Разделы альянса" items={[
        { key: 'mining', label: 'Добыча', icon: 'ore', badge: cooperationState?.pending.filter(item => item.status === 'ready').length },
        { key: 'technology', label: 'Технологии', icon: 'research' },
        { key: 'project', label: 'Проект', icon: 'signal' },
        { key: 'goals', label: 'Цели', icon: 'target', badge: readyGoals },
        { key: 'members', label: 'Участники', icon: 'social', badge: members.length },
      ]} value={section} onChange={key => changeSection(key as AllianceSection)} />

      <div ref={cooperationPanelRef} tabIndex={-1} hidden={section !== 'mining' && section !== 'technology'}><AllianceCooperationPanel cooperation={cooperationState} view={section === 'technology' ? 'technology' : 'mining'} resources={resources} hasMembership={hasMembership} ownerKey={String(userId ?? '')} allianceKey={group.id ?? group.code} busy={locked} onAction={onAction} onRefresh={onRefresh} onMining={() => { miningNavigationPending.current = true; changeSection('mining'); }} onTechnology={() => changeSection('technology')} onPersonalResearch={onPersonalResearch} onOpenRating={onOpenRating} /></div>

      {section === 'goals' && <section className="card allianceDaily" id="alliance-goals-section" data-alliance-daily-state={dailyExpired ? 'expired' : 'current'}><h2><GameIcon name="target" />Командные цели дня</h2>
        <p>Внеси вклад до завершения цели и забери награду {Number.isFinite(dailyResetAt) ? <>до <time dateTime={dailyResetsAt ?? undefined}>{new Date(dailyResetAt).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' })}</time></> : 'до конца игрового дня'}.</p>
        {dailyExpired && <div className="allianceFeedback" role="status" data-alliance-daily-expired>Показан прошлый набор целей. Обнови альянс для проверки нового дня.{onRefresh && <button type="button" className="miniButton" disabled={locked} onClick={onRefresh}>Обновить цели</button>}</div>}
        <details className="alliancePurpose"><summary>Какие действия засчитываются</summary><div>{ALLIANCE_DAILY_GOALS.map(goal => <p key={goal.key}><strong>{goal.title}.</strong> {progressGoalForEvent(goal.event)?.countHint}</p>)}<p>Общий прогресс перестаёт расти после завершения цели. Поздние действия не добавят личный вклад в уже выполненную цель.</p></div></details><div className="stack">{dailyGoals.map((goal) => {
        const done = !!goal.completed_at;
        const contributed = Number(goal.my_contribution ?? 0) > 0;
        const key = `daily-${goal.goal_key}`;
        const destination = DAILY_GOAL_ACTIONS[goal.goal_key];
        return <div className="mission" key={goal.goal_key} data-alliance-goal={goal.goal_key}>
          <div className="missionHead"><div><strong>{goal.title ?? goal.goal_key}</strong><small>{goal.description?.replace('NPC-контрактов', 'контрактов с колонией')}</small></div><span className="missionRewards"><GameAmount resource="crystals">{n(goal.reward_crystals)}</GameAmount><GameAmount resource="credits">{n(goal.reward_credits)}</GameAmount></span></div>
          <div className="progress"><i style={{ width: `${pct(goal.progress, goal.target)}%` }} /></div>
          <div className="missionFoot"><span>{n(goal.progress)}/{n(goal.target)} · твой вклад {n(goal.my_contribution)}</span>
            {dailyExpired ? <span className="finePrint">Период завершён</span> : !done && destination && onNavigate
              ? <button type="button" className="miniButton" disabled={locked} onClick={() => onNavigate(destination.action)}>{destination.label}<GameIcon name="arrow" size={13} /></button>
              : <button type="button" className="miniButton" disabled={locked || !done || !contributed || !!goal.my_claimed_at} onClick={() => {
                if (Number.isFinite(dailyResetAt) && Date.now() >= dailyResetAt) { setNow(Date.now()); return; }
                void act(key, '/api/alliance/daily/claim', { goalKey: goal.goal_key }, (data) => {
                  const result = data?.result;
                  if (!result || !Number.isSafeInteger(result.credits) || !Number.isSafeInteger(result.crystals) || result.credits < 0 || result.crystals < 0 || result.credits !== Number(goal.reward_credits) || result.crystals !== Number(goal.reward_crystals)) throw new Error('Обнови цели альянса, чтобы проверить результат получения награды.');
                  return `Награда получена: ${n(result.credits)} кредитов и ${n(result.crystals)} кристаллов.`;
                });
              }}>{pendingKey === key ? 'Получаем…' : goal.my_claimed_at ? 'Получено' : done ? contributed ? 'Забрать' : 'Нет вклада' : 'В процессе'}</button>}
          </div>
          {done && !contributed && <p className="finePrint">Цель завершилась без твоего вклада.</p>}{status(key)}
        </div>;
      })}</div>{!dailyGoals.length && <p className="finePrint">Командные цели появятся здесь после обновления дня.</p>}</section>}

      {section === 'project' && (project ? <section className="card allianceProject" id="alliance-project-section">
        <div className="cardTitleRow"><div><h2><GameIcon name="signal" />{project.title}</h2></div><div className="projectStage">{project.status === 'completed' ? `Цикл ${project.cycle} готов` : `Цикл ${project.cycle} · этап ${project.stage}/3`}</div></div>
        {project.status === 'active' ? <>
          <h3>{project.stageConfig.title}</h3>
          <div className="projectResources">{RESOURCES.map((item) => {
            const have = Number(project[RESOURCE_COLUMNS[item]] ?? 0);
            const target = Number(project.stageConfig.target[item] ?? 0);
            return <div className="projectResource" key={item}><div><b><GameAmount resource={item}>{n(have)}</GameAmount></b><span>/ {n(target)}</span></div><div className="progress"><i style={{ width: `${pct(have, target)}%` }} /></div></div>;
          })}</div>
          <form className="allianceContributionForm" onSubmit={(event) => {
            event.preventDefault();
            if (contributionIssue || locked) return;
            void act('contribute', '/api/alliance/contribute', { resource, amount: requested }, (data) => {
              const result = data.result ?? {};
              const actual = Number(result.accepted ?? 0);
              if (!Number.isSafeInteger(result.accepted) || actual <= 0 || actual > requested || !Number.isSafeInteger(result.points) || result.points !== contributionPoints(resource, actual) || typeof result.stageCompleted !== 'boolean') throw new Error('Обнови проект альянса, чтобы проверить принятый взнос.');
              return `Внесено ${n(actual)} ${RESOURCE_LABELS[resource]} · +${n(result.points)} AP.${actual < requested ? ` Остальные ${n(requested - actual)} ${RESOURCE_LABELS[resource]} не списаны.` : ''}${result.stageCompleted ? ' Этап завершён!' : ''}`;
            });
          }}>
            <div className="allianceContributionFields"><label>Ресурс<select value={resource} disabled={locked} onChange={(event) => { setResource(event.target.value as AllianceResource); setFeedback((previous) => { const next = { ...previous }; delete next.contribute; return next; }); }}><option value="ore">Руда</option><option value="energy">Энергия</option><option value="parts">Детали</option></select></label><label>Количество<input aria-label="Количество для взноса" aria-describedby="alliance-contribution-help" inputMode="numeric" pattern="[0-9]*" autoComplete="off" value={amount} disabled={locked} onChange={(event) => { setAmount(event.target.value); setFeedback((previous) => { const next = { ...previous }; delete next.contribute; return next; }); }} /></label></div>
            <div className="allianceContributionSummary"><span>В наличии <GameAmount resource={resource}>{n(available)}</GameAmount></span><span>Нужно этапу <GameAmount resource={resource}>{n(needed)}</GameAmount></span></div>
            <p className={`allianceContributionHelp ${contributionIssue ? 'isUnavailable' : ''}`} id="alliance-contribution-help">{contributionIssue || `Спишется ${n(accepted)} ${RESOURCE_LABELS[resource]}, твой вклад +${n(contributionPoints(resource, accepted))} AP.${requested > needed ? ` Оставшиеся ${n(requested - accepted)} не списываются.` : ''}`}</p>
            <p className="finePrint">Взнос нельзя вернуть.</p>
            <button type="submit" className="action" disabled={locked || !!contributionIssue}>{pendingKey === 'contribute' ? 'Вносим…' : 'Внести в проект'}</button>
          </form>
          <div className="allianceProjectReward" data-alliance-project-reward><strong><GameIcon name="palette" size={16} />Награда этапа</strong><span>{project.stageConfig.rewardCosmeticId ? `${PROJECT_REWARD_NAMES[project.stageConfig.rewardCosmeticId] ?? 'Оформление альянса'} · ${project.stageConfig.rewardDays ? `${n(project.stageConfig.rewardDays)} дн. с выдачи` : 'навсегда'}` : 'Обнови альянс, чтобы проверить оформление этапа.'}</span>
            <p>Твой вклад за цикл · {n((project.myContribution ?? []).reduce((sum, entry) => sum + Number(entry.points ?? 0), 0))} / {n(project.stageConfig.minimumContributionPoints)} AP</p>
            <p>Набери нужные AP и останься в альянсе до конца этапа. Награда придёт автоматически.</p>
          </div>
          <details className="alliancePurpose">
            <summary>Об этапе и очках AP</summary>
            <div>
              <p>{project.description}</p>
              <p>{project.stageConfig.description}</p>
              <p>AP показывают твой вклад за все этапы этого цикла. Очки недельной лиги считаются отдельно.</p>
            </div>
          </details>
        </> : <div className="projectComplete"><b><GameIcon name="check" size={16} />Цикл {project.cycle} завершён</b><span>Каждый новый цикл добавляет к требованиям 35% ресурсов первого цикла, повышает пожизненный престиж альянса и продлевает ветеранский визуальный эффект.</span>{project.canRestart && <><button type="button" className="action" disabled={locked || restartWaiting} onClick={() => { void act('restart', '/api/alliance/project/restart', undefined, () => 'Новый цикл мегапроекта запущен.'); }}><GameIcon name="refresh" size={15} />{pendingKey === 'restart' ? 'Запускаем…' : 'Запустить следующий цикл'}</button>{restartWaiting && <p className="finePrint">Можно запустить через {timeRemaining(project.restartAvailableAt, now)}.</p>}</>}{!project.canRestart && <p className="finePrint">Следующий цикл запускает владелец или офицер альянса после перерыва {rules?.restartCooldownHours ?? 6} ч.</p>}</div>}
        {status('contribute')}
        {status('restart')}
      </section> : <section className="card allianceProject" id="alliance-project-section"><h2><GameIcon name="signal" />Проект альянса</h2><p>Данные проекта появятся после обновления альянса.</p></section>)}

      {section === 'members' && <section className="card allianceMembers" id="alliance-members-section"><h2><GameIcon name="social" />Участники альянса</h2>
        <details className="alliancePurpose"><summary>Права офицеров</summary><div><p>Владелец назначает до {rules?.officerLimit ?? 5} офицеров. Они могут исключать обычных участников, изучать технологии и запускать следующий цикл проекта.</p></div></details>
        <label className="allianceMemberSearch" htmlFor="alliance-member-search">Поиск участников<input id="alliance-member-search" type="search" autoComplete="off" placeholder="Название колонии" value={memberSearch} onChange={(event) => { cancelMemberConfirmation(); setMemberSearch(event.target.value); setMemberPage(0); }} /></label>
        <p className="allianceMemberCount">{normalizedSearch ? `Найдено: ${matchingMembers.length} из ${members.length}` : `Всего: ${members.length} из ${group.memberLimit}`}</p>
        {hiddenMemberFeedback.map((key) => <div key={key}>{status(key)}</div>)}
        <div className="stack">{visibleMembers.map((member, index) => {
          const isMe = String(member.user_id) === String(userId);
          const canKick = (myRole === 'owner' && !isMe && member.role !== 'owner') || (myRole === 'officer' && !isMe && member.role === 'member');
          const key = `member-${member.user_id}`;
          const officerLimitReached = member.role !== 'officer' && Number(group.officerCount ?? members.filter((entry) => entry.role === 'officer').length) >= Number(rules?.officerLimit ?? 5);
          return <div className="memberCard" data-alliance-member={String(member.user_id)} key={member.user_id}><div><strong>{currentMemberPage * MEMBERS_PER_PAGE + index + 1}. {memberName(member)} {isMe && <span className="allianceMe">· ты</span>} {member.role === 'owner' ? <GameIcon name="crown" size={15} title="Владелец альянса" /> : member.role === 'officer' ? <GameIcon name="shield" size={15} title="Офицер альянса" /> : null}</strong><small>Центр ур. {member.hq_level} · рейтинг города {n(member.city_score)} · проект {n(member.contribution_points)} AP</small></div><div className="memberActions"><button type="button" className="miniButton" disabled={locked} onClick={() => onViewCity(member.user_id)}>Город</button>{myRole === 'owner' && !isMe && member.role !== 'owner' && <button type="button" className="miniButton" disabled={locked || officerLimitReached} onClick={() => {
            void act(key, '/api/alliance/manage/role', { userId: member.user_id, role: member.role === 'officer' ? 'member' : 'officer' }, () => member.role === 'officer' ? `«${memberName(member)}» теперь обычный участник.` : `«${memberName(member)}» назначен офицером.`);
          }}>{member.role === 'officer' ? 'Снять офицера' : 'Назначить офицером'}</button>}{myRole === 'owner' && !isMe && <button type="button" className="miniButton" disabled={locked} onClick={() => setConfirmation({ kind: 'transfer', userId: member.user_id, name: memberName(member) })}>Передать руководство</button>}{canKick && <button type="button" className="miniButton dangerMini" disabled={locked} onClick={() => setConfirmation({ kind: 'kick', userId: member.user_id, name: memberName(member) })}>Исключить</button>}</div>
            {myRole === 'owner' && !isMe && officerLimitReached && <p className="finePrint allianceMemberNote">Все места офицеров заняты. Сначала сними роль с одного из действующих офицеров.</p>}
            {confirmation && confirmation.kind !== 'leave' && String(confirmation.userId) === String(member.user_id) && confirmationBox(confirmation)}
            <div className="allianceMemberFeedback">{status(key)}</div>
          </div>;
        })}</div>
        {!matchingMembers.length && <p className="allianceMemberEmpty">Никого не нашли. Попробуй другое название колонии.</p>}
        {memberPages > 1 && <div className="allianceMemberPagination" aria-label="Страницы участников"><button type="button" className="miniButton" disabled={currentMemberPage === 0} onClick={() => { cancelMemberConfirmation(); setMemberPage(currentMemberPage - 1); }}>Назад</button><span aria-live="polite">{currentMemberPage + 1}/{memberPages}</span><button type="button" className="miniButton" disabled={currentMemberPage + 1 >= memberPages} onClick={() => { cancelMemberConfirmation(); setMemberPage(currentMemberPage + 1); }}>Далее</button></div>}
      </section>}
    </> : <>
      {Array.isArray(cooperationState?.pending) && cooperationState.pending.length > 0 && <AllianceCooperationPanel cooperation={cooperationState} view="mining" resources={resources} hasMembership={false} ownerKey={String(userId ?? '')} busy={locked} onAction={onAction} onRefresh={onRefresh} />}
      <section className="card allianceEntry"><h2><GameIcon name="shield" />Альянсы</h2>
        <details className="alliancePurpose" data-alliance-entry-purpose>
          <summary>Зачем вступать в альянс</summary>
          <div>
            <p><strong>Добыча.</strong> Любой участник может запустить её бесплатно. Оплати смену из своих запасов и забери долю после завершения.</p>
            <p><strong>Технологии.</strong> Общая наука за смены усиливает будущую добычу команды.</p>
            <p><strong>Награды.</strong> Участвуй в целях дня и успей забрать награду до обновления. Взносы в мегапроект открывают оформление.</p>
            {onOpenRating && <button type="button" className="miniButton" disabled={locked} onClick={onOpenRating}>Призы недельной лиги<GameIcon name="arrow" size={13} /></button>}
          </div>
        </details>
        {membershipFeedback && <div className="allianceFeedback" role="status">{membershipFeedback.text}</div>}
        {entryWaiting && <div className="allianceEntryWait" role="status"><GameIcon name="clock" size={19} /><div><strong>Перерыв перед новой командой</strong><p>{entryWaitMessage}</p><small>Доступно {new Date(entryAvailableAt!).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}. Список можно изучать сейчас.</small></div></div>}
        <SectionTabs label="Вступление в альянс" value={entrySection} items={[{ key: 'find', label: 'Найти', icon: 'network' }, { key: 'code', label: 'По коду', icon: 'share' }, { key: 'create', label: 'Создать', icon: 'shield' }]} onChange={key => { setEntrySection(key as EntrySection); setCreateConfirmation(null); }} />
        <div hidden={entrySection !== 'find'}>
          {alliance?.directory ? <AllianceDirectory initial={alliance.directory} busy={locked} joinIssue={directoryJoinIssue} pendingJoin={pendingKey} onSearch={onDirectorySearch} onJoin={entry => join(entry.code, `join-${entry.id}`, entry.name)} renderFeedback={id => status(`join-${id}`)} /> : <div className="allianceRecommended"><h3>Открытые альянсы</h3>{directoryJoinIssue && <p className="finePrint">{directoryJoinIssue}</p>}<div className="stack">{(alliance?.recommended ?? []).map(entry => <div className="allianceRecommendedRow" key={entry.id}><div><strong>{entry.name}</strong><small>{entry.code} · {entry.members}/{entry.member_limit} участников</small></div><button type="button" className="miniButton" disabled={locked || !!directoryJoinIssue || entry.members >= entry.member_limit} onClick={() => join(entry.code, `join-${entry.id}`, entry.name)}>{pendingKey === `join-${entry.id}` ? 'Вступаем…' : entry.members >= entry.member_limit ? 'Мест нет' : 'Вступить'}</button><div className="allianceRecommendedFeedback">{status(`join-${entry.id}`)}</div></div>)}</div>{!alliance?.recommended?.length && <p className="finePrint">Список пока пуст. Можно вступить по коду или создать команду.</p>}</div>}
        </div>
        <div hidden={entrySection !== 'code'}><form className="allianceEntryForm" onSubmit={(event) => { event.preventDefault(); if (!joinIssue && !locked) join(code); }}><label htmlFor="alliance-join-code">Код из приглашения<input id="alliance-join-code" aria-describedby="alliance-join-help" value={code} maxLength={80} autoCapitalize="characters" autoComplete="off" disabled={locked} onChange={(event) => setCode(event.target.value.toUpperCase())} placeholder="Код альянса" /></label><button type="submit" className="action" disabled={locked || !!joinIssue}>{pendingKey === 'join' ? 'Вступаем…' : 'Вступить бесплатно'}</button><p className="finePrint" id="alliance-join-help">{joinIssue || `Вступление с центра ур. ${joinLevel}.`}</p>{status('join')}</form></div>
        <div hidden={entrySection !== 'create'}><form className="allianceEntryForm" onSubmit={(event) => { event.preventDefault(); if (createIssue || locked || !createQuote) return; setCreateConfirmation({ ...createQuote, name: cleanName }); }}>
          <p className="finePrint">Для создания нужен центр ур. {createLevel}. Вступить в готовый альянс можно бесплатно.</p>
          <label htmlFor="alliance-create-name">Название команды<input id="alliance-create-name" aria-describedby="alliance-create-help" value={name} maxLength={28} disabled={locked} onChange={(event) => { setName(event.target.value); setCreateConfirmation(null); }} placeholder="Название нового альянса" /></label>
          {!createConfirmationMatches && <button type="submit" className="action secondary" disabled={locked || !!createIssue}>{createQuote ? <>Создать · <GameAmount resource={createCurrency}>{n(createCost)}</GameAmount></> : 'Обнови игру для получения цены'}</button>}
          <p className="finePrint" id="alliance-create-help">{createIssue || `В наличии ${n(createBalance)} ${createCurrencyLabel}. При создании спишется ${n(createCost)}.`}</p>
          {createCurrency === 'crystals' && createDeficit > 0 && <p className="finePrint">Кристаллы дают за задания и достижения.</p>}
          {createConfirmationMatches && createConfirmation && <div className="allianceConfirm allianceCreateConfirm" role="group" aria-label="Подтверждение создания альянса">
            <strong>Создать «{createConfirmation.name}»?</strong>
            <p>Спишется <GameAmount resource={createConfirmation.currency}>{n(createConfirmation.cost)}</GameAmount> {createCurrencyLabel}. После выхода или удаления альянса вернуть плату нельзя.</p>
            <p>Бонус к добыче открывает совместная работа.</p>
            <div className="allianceConfirmActions"><button type="button" className="miniButton" disabled={locked} onClick={() => setCreateConfirmation(null)}>Отмена</button><button type="button" className="miniButton" disabled={locked || !!createIssue} onClick={confirmCreate}>{pendingKey === 'create' ? 'Создаём…' : <>Подтвердить · <GameAmount resource={createConfirmation.currency}>{n(createConfirmation.cost)}</GameAmount></>}</button></div>
          </div>}
          {status('create')}
        </form></div>
        <details className="allianceEntryRules"><summary>Правила вступления</summary><p className="finePrint">Вступление бесплатное с центра ур. {joinLevel}. После выхода или исключения действует перерыв {cooldown} ч. Вместимость — {rules?.memberLimit ?? 30} участников. Оплаченная добыча и заработанные призы сохраняются после выхода.</p></details>
      </section>
    </>}
  </div>;
}
