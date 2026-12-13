'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { CityGrid } from '@/components/CityGrid';
import { BlueLineMark, BlueLinePlanner, firstBlueLine } from '@/components/BlueLinePlanner';
import { CityActionDock } from '@/components/CityActionDock';
import { CityActionSheet } from '@/components/CityActionSheet';
import { BuildingCatalog, type BuildingCategory } from '@/components/BuildingCatalog';
import { BuildingUpgradePreview } from '@/components/BuildingUpgradePreview';
import { FoundryLinksCard } from '@/components/FoundryLinksCard';
import { DecorPanel } from '@/components/DecorPanel';
import { DecorInspector } from '@/components/DecorInspector';
import { DecorArt } from '@/components/DecorArt';
import { ReferralsPanel } from '@/components/ReferralsPanel';
import { FeatureUnlock } from '@/components/FeatureUnlock';
import { ResourceShortage } from '@/components/ResourceShortage';
import { ProductionPanel } from '@/components/ProductionPanel';
import { ResearchPanel } from '@/components/ResearchPanel';
import { GameIcon, GameAmount } from '@/components/GameIcon';
import { AchievementsPanel, type AchievementCategory } from '@/components/AchievementsPanel';
import { InboxPanel } from '@/components/InboxPanel';
import { AlliancePanel } from '@/components/AlliancePanel';
import { AllianceCompetitionPanel } from '@/components/AllianceCompetitionPanel';
import { BuildingArt } from '@/components/BuildingArt';
import { ResourceBar, ResourceSummary } from '@/components/ResourceBar';
import { ConstructionStatus } from '@/components/ConstructionStatus';
import { InviteEntry, PublicAccessNotice } from '@/components/ColonyAccess';
import { ColonyWelcome } from '@/components/ColonyWelcome';
import { SupportContact } from '@/components/SupportContact';
import { MinePayback } from '@/components/MinePayback';
import { minuteStory } from '@/lib/game/minute-story';
import { FirstShift } from '@/components/FirstShift';
import { firstShift } from '@/lib/game/first-shift';
import { EchoJournal, useEchoAlignment } from '@/components/EchoJournal';
import { echoPlan, parallelEchoGoal } from '@/lib/game/echo-plan';
import { AddressJournal } from '@/components/AddressJournal';
import { addressStory } from '@/lib/game/address-story';
import { useSupplyTarget } from '@/lib/client/use-supply-target';
import { upgradeTarget, type SupplyTarget } from '@/lib/game/supply-targets';
import { MinuteJournal } from '@/components/MinuteJournal';
import { ColonyGuide } from '@/components/ColonyGuide';
import { ColonyGuideEntry } from '@/components/ColonyGuideEntry';
import { ColonyEventCard } from '@/components/ColonyEventCard';
import { ContractsPanel } from '@/components/ContractsPanel';
import { SupplyProjectsPanel } from '@/components/SupplyProjectsPanel';
import type { SupplyProjectState } from '@/lib/game/supply-projects';
import { currentScienceSupply, nextResearchScienceGoal } from '@/lib/game/research-supply';
import { DailyLoginPanel } from '@/components/DailyLoginPanel';
import { QuestPanel } from '@/components/QuestPanel';
import { SeasonPanel } from '@/components/SeasonPanel';
import { ExpeditionsPanel, type ArtifactExpeditionFocus } from '@/components/ExpeditionsPanel';
import { ArtifactsPanel, type ArtifactCollectionFocus } from '@/components/ArtifactsPanel';
import { MarketPanel } from '@/components/MarketPanel';
import { SectionTabs } from '@/components/SectionTabs';
import { SectionAtmosphere } from '@/components/SectionAtmosphere';
import { MechanicsHelp, type HelpTopic } from '@/components/MechanicsHelp';
import { CosmeticsShop } from '@/components/CosmeticsShop';
import { ColonyIdentity } from '@/components/CosmeticAppearance';
import { AudioSettings, useColonyMedia } from '@/components/AudioSettings';
import { ColonyProfilePanel, NotificationSettings, FeedbackPanel } from '@/components/PlayerSettingsPanels';
import { primeColonyAudioFromGesture, playColonySound } from '@/lib/client/colony-audio';
import './front.css';
import type { FoundryLink, FoundryMode, FoundryRecipeKey } from '@/lib/game/foundry';
import { constructionQueue, creditSource } from '@/lib/game/construction';
import { goalBudget } from '@/lib/game/goal-budget';
import { questCreditOffers } from '@/lib/game/mission-readiness';
import { signalPlan } from '@/lib/game/signal-plan';
import { ShiftReport, useShiftReport } from '@/components/ShiftReport';
import { alloyPlan, labPlan, type LabOrder } from '@/lib/game/lab-budget';
import { LabSpendingNotice } from '@/components/LabSpendingNotice';
import { buildTimeSec } from '@/lib/game/economy';
import { PRODUCTS } from '@/lib/game/config';
import { calculateComfort, comfortPlacementGain } from '@/lib/game/comfort';
import { cityActionItems } from '@/lib/game/city-actions';
import { durationText } from '@/lib/game/format';
import { buildingHourlyProduction, buildingUpgradePreview } from '@/lib/game/upgrade-preview';
import { createProductionNetwork, foundryLinksPreview, type ProductionResource } from '@/lib/game/production-network';
import { permanentProductOwned } from '@/lib/game/product-ownership';
import { parsePremiumHold, premiumHoldConfirmed, type PremiumHold } from '@/lib/client/purchase-holds';
import { usePremiumPurchaseHold } from '@/lib/client/use-premium-purchase-hold';
import { recoverShopPurchases } from '@/lib/client/shop-recovery';
import { APP_VERSION } from '@/lib/version';
import { useCargoTransfer } from '@/lib/client/use-cargo-transfer';
import { useGameConnection } from '@/lib/client/use-game-connection';
import { useCompletionRefresh } from '@/lib/client/use-completion-refresh';
import { useMissionReadiness } from '@/lib/client/use-mission-readiness';
import { RequestCancelled } from '@/lib/client/requests';
import { botAppLink, cityStartTarget, playerStartParam, shareTelegramLink, supportsTelegram, telegramHeaders } from '@/lib/client/telegram';

type MapSite = { owner: string; x: number; y: number };
type Tab = 'city' | 'build' | 'market' | 'missions' | 'shop' | 'social';
const botLink = botAppLink(process.env.NEXT_PUBLIC_BOT_USERNAME);
const SECTION_TITLES: Record<Tab, string> = {
  city: 'Город', build: 'Развитие', market: 'Рынок', missions: 'Задания', shop: 'Магазин', social: 'Связи',
};
const HELP_TOPICS: Partial<Record<Tab, Record<string, HelpTopic>>> = {
  city: { map: 'city', production: 'production', contracts: 'supplies', events: 'events', decor: 'comfort' },
  build: { buildings: 'city', research: 'research', expeditions: 'expeditions', artifacts: 'expeditions' },
  social: { friends: 'friends', alliance: 'alliance', rating: 'alliance' },
};
function sectionHelp(tab: Tab, subsection: string): HelpTopic {
  if (tab === 'market') return 'trade';
  if (tab === 'missions' || tab === 'shop') return tab;
  return HELP_TOPICS[tab]?.[subsection] ?? 'resources';
}
const SUBSECTIONS: Record<Tab, { key: string; label: string; icon?: string }[]> = {
  city: [{ key: 'map', label: 'Карта', icon: 'map' }, { key: 'production', label: 'Цеха', icon: 'foundry' }, { key: 'contracts', label: 'Поставки', icon: 'contracts' }, { key: 'events', label: 'События', icon: 'events' }, { key: 'decor', label: 'Декор', icon: 'decor' }],
  build: [{ key: 'research', label: 'Исследования', icon: 'research' }, { key: 'buildings', label: 'Постройки', icon: 'build' }, { key: 'expeditions', label: 'Экспедиции', icon: 'rocket' }, { key: 'artifacts', label: 'Артефакты', icon: 'artifact_lens' }],
  market: [{ key: 'buy', label: 'Купить', icon: 'buy' }, { key: 'sell', label: 'Продать', icon: 'sell' }, { key: 'mine', label: 'Мои продажи', icon: 'orders' }, { key: 'prices', label: 'Цены', icon: 'chart' }],
  missions: [{ key: 'daily', label: 'Сегодня', icon: 'missions' }, { key: 'weekly', label: 'Неделя', icon: 'clock' }, { key: 'achievements', label: 'Достижения', icon: 'trophy' }, { key: 'season', label: 'Сезон', icon: 'star' }],
  shop: [{ key: 'offers', label: 'Предложения', icon: 'shop' }, { key: 'collection', label: 'Моё оформление', icon: 'palette' }],
  social: [{ key: 'profile', label: 'Профиль', icon: 'city' }, { key: 'alliance', label: 'Альянс', icon: 'social' }, { key: 'rating', label: 'Рейтинг', icon: 'trophy' }, { key: 'friends', label: 'Друзья', icon: 'network' }, { key: 'inbox', label: 'Почта', icon: 'mail' }, { key: 'settings', label: 'Настройки', icon: 'settings' }, { key: 'admin', label: 'Управление', icon: 'shield' }],
};
const DEFAULT_SUBSECTIONS: Record<Tab, string> = { city: 'map', build: 'research', market: 'buy', missions: 'daily', shop: 'offers', social: 'profile' };
const BUILDING_SHORTCUTS: Record<string, { action: string; label: string; icon: string }> = {
  foundry: { action: 'production', label: 'Открыть этот цех', icon: 'foundry' },
  research_lab: { action: 'research', label: 'Открыть исследования', icon: 'research' },
  trade_hub: { action: 'contracts', label: 'Открыть контракты', icon: 'contracts' },
  logistics: { action: 'supplies', label: 'Проекты снабжения', icon: 'contracts' },
  expedition_center: { action: 'expeditions', label: 'Открыть экспедиции', icon: 'rocket' },
  alliance_hub: { action: 'alliance', label: 'Открыть альянс', icon: 'social' },
};
function readAwaitingProducts(key: string): string[] {
  try {
    const stored: unknown = JSON.parse(sessionStorage.getItem(key) ?? '[]');
    return Array.isArray(stored) ? [...new Set(stored.filter((id): id is string => typeof id === 'string' && Object.hasOwn(PRODUCTS, id) && PRODUCTS[id as keyof typeof PRODUCTS].kind !== 'premium'))] : [];
  } catch { return []; }
}
function saveAwaitingProducts(key: string, products: string[]) {
  try { if (products.length) sessionStorage.setItem(key, JSON.stringify(products)); else sessionStorage.removeItem(key); } catch { /* The in-memory hold still protects this session. */ }
}
function readPremiumHold(key: string): PremiumHold | null {
  try { return parsePremiumHold(sessionStorage.getItem(`${key}:premium`)); } catch { return null; }
}

function n(value: unknown) {
  return new Intl.NumberFormat('ru-RU', {
    notation: Number(value) > 99999 ? 'compact' : 'standard',
    maximumFractionDigits: 1,
  }).format(Number(value ?? 0));
}

function costDisplay(cost?: Record<string, number> | null) {
  if (!cost) return 'Максимальный уровень';
  return <span className="resourceCostInline">{Object.entries(cost).filter(([, value]) => Number(value) > 0).map(([resource, value]) => <GameAmount key={resource} resource={resource}>{n(value)}</GameAmount>)}</span>;
}

function productionText(p?: { resource: string; perHour: number } | null, type?: string) {
  if (p) return <GameAmount resource={p.resource}>{n(p.perHour)}/ч</GameAmount>;
  if (type === 'foundry') return 'Детали по выбранному рецепту';
  if (type === 'research_lab') return 'Наука для исследований';
  return 'не производит ресурс напрямую';
}

export default function Home() {
  const { game, setGame, busy, message, setMessage, phase, retry, api, refresh, connectionError } = useGameConnection();
  useCompletionRefresh(phase === 'ready' ? game : null, busy, refresh);
  const readyMissionCounts = useMissionReadiness(game);
  const media = useColonyMedia();
  const [tab, setTab] = useState<Tab>('city');
  const [subsections, setSubsections] = useState(DEFAULT_SUBSECTIONS);
  const [catalogCategory, setCatalogCategory] = useState<BuildingCategory>('resources');
  const [shareFallbackLink, setShareFallbackLink] = useState('');
  const handledStart = useRef(false);
  const [viewedCity, setViewedCity] = useState<any | null>(null);
  const [selectedBuildingId, setSelectedBuildingId] = useState<string | null>(null);
  const [placementType, setPlacementType] = useState<string | null>(null);
  const [moveBuildingId, setMoveBuildingId] = useState<string | null>(null);
  const [productionNetworkVisible, setProductionNetworkVisible] = useState(false);
  const [mapSite, setMapSite] = useState<MapSite | null>(null);
  const [planningCell, setPlanningCell] = useState<MapSite | null>(null);
  const placementGuard = useRef(false);
  const returnToGuide = useRef(false);
  const placementRef = useRef<HTMLDivElement>(null);
  const [moveDecorId, setMoveDecorId] = useState<string | null>(null);
  const [decorPlacementType, setDecorPlacementType] = useState<string | null>(null);
  const [lineOrigin, setLineOrigin] = useState<{
    owner: string; from: 'firstShift' | 'map'; start: NonNullable<ReturnType<typeof firstBlueLine>>;
  } | null>(null);
  const [selectedDecorId, setSelectedDecorId] = useState<string | null>(null);
  const [decorMapFocus, setDecorMapFocus] = useState<{ owner: string; id: string; requestId: number } | null>(null);
  const decorMapFocusVersion = useRef(0);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [constructionFeedback, setConstructionFeedback] = useState<{ target: string; text: string; error: boolean; workingBuildingId?: string } | null>(null);
  const cityMapRef = useRef<HTMLElement>(null);
  const mapFeedbackRef = useRef<HTMLDivElement>(null);
  const constructionFeedbackRef = useRef<HTMLDivElement>(null);
  const pendingProduction = useRef<{ key: string; requestId: string } | null>(null);
  const [focusedResearch, setFocusedResearch] = useState<string | null>(null);
  const [researchFocusVersion, setResearchFocusVersion] = useState(0);
  const [artifactExpedition, setArtifactExpedition] = useState<(ArtifactExpeditionFocus & { owner: string }) | null>(null);
  const artifactExpeditionVersion = useRef(0);
  const [artifactCollection, setArtifactCollection] = useState<(ArtifactCollectionFocus & { owner: string }) | null>(null);
  const artifactCollectionVersion = useRef(0);
  const [researchTarget, setResearchTarget] = useState<{ owner: string; key: string | null }>({ owner: '', key: null });
  const [requestedProductionRecipe, setRequestedProductionRecipe] = useState<FoundryRecipeKey | undefined>();
  const [supplyView, setSupplyView] = useState<'projects' | 'contracts'>('contracts');
  const [supplyFocus, setSupplyFocus] = useState<{ owner: string; key: string | null }>({ owner: '', key: null });
  const linkRequestId = useRef(0);
  const [workshopTarget, setWorkshopTarget] = useState<{ owner: string; id: string; contract?: boolean; echo?: boolean } | null>(null);
  const [requestedProductionLink, setRequestedProductionLink] = useState<{ buildingId: string; link: FoundryLink; request: number; cycles?: number } | null>(null);
  const [requestedProductionQueue, setRequestedProductionQueue] = useState<{ owner: string; buildingId: string; requestId: number } | null>(null);
  const productionQueueVersion = useRef(0);
  const productionPanelRef = useRef<HTMLDivElement>(null);
  const productionNavigationPending = useRef(false);
  const [helpTopic, setHelpTopic] = useState<HelpTopic | null>(null);
  const helpOpen = helpTopic !== null;
  const [invoiceOpen, setInvoiceOpen] = useState(false);
  const [awaitingPurchases, setAwaitingPurchases] = useState<{ key: string; products: string[] }>({ key: '', products: [] });
  const [crystalPurchaseChecks, setCrystalPurchaseChecks] = useState<Set<string>>(() => new Set());
  const crystalPurchaseChecksRef = useRef<Set<string>>(new Set());
  const invoiceOpening = useRef(false);
  const navigationToTop = useRef(false);
  const [guideNavigationVersion, setGuideNavigationVersion] = useState(0);
  const firstShiftRef = useRef<HTMLDetailsElement>(null);
  const echoRef = useRef<HTMLDetailsElement>(null);
  const shiftPlacement = useRef<{ owner: string; type: string } | null>(null);
  const addressRef = useRef<HTMLDetailsElement>(null);
  const stationRef = useRef<HTMLDetailsElement>(null);
  const journalRef = useRef<HTMLDetailsElement>(null);
  const guideNavigationPending = useRef<'journal' | 'station' | 'address' | 'firstShift' | 'echo' | 'picker' | 'map' | 'production' | 'contracts' | 'research' | 'build' | 'events' | 'publicCity' | null>(null);
  const publicCityRef = useRef<HTMLElement>(null);
  const colonyEventsRef = useRef<HTMLDivElement>(null);
  const contractsRef = useRef<HTMLDivElement>(null);
  const researchPanelRef = useRef<HTMLDivElement>(null);
  const buildingCatalogRef = useRef<HTMLElement>(null);
  const [allianceCode,setAllianceCode]=useState('');
  const [achievementFocus, setAchievementFocus] = useState<{ owner: string; category: AchievementCategory; key?: string | null; requestId: number }>({ owner: '', category: 'all', requestId: 0 });
  const [adminDashboard,setAdminDashboard]=useState<any | null>(null);
  const [profileName,setProfileName]=useState('');
  const [profileBio,setProfileBio]=useState('');
  const profileDraftSource = useRef<{ owner: string; colonyName: string; bio: string } | null>(null);
  const [feedbackCategory,setFeedbackCategory]=useState('general');
  const [feedbackMessage,setFeedbackMessage]=useState('');
  const [adminGeneratedCode,setAdminGeneratedCode]=useState('');
  const purchaseUser = game?.userId ?? game?.telegramUser?.id;
  const purchaseStorageKey = purchaseUser ? `colony:awaiting-cosmetics:${purchaseUser}` : '';
  const { pending: premiumAwaiting, remember: rememberPremiumPurchase } = usePremiumPurchaseHold(purchaseStorageKey, game?.paidPremiumPurchaseIds);
  const awaitingCosmetics = awaitingPurchases.key === purchaseStorageKey ? awaitingPurchases.products : [];
  const awaitingProducts = premiumAwaiting
    ? [...awaitingCosmetics, 'premium_30d'] : awaitingCosmetics;
  const planOwner = purchaseUser ? String(purchaseUser) : '';
  const shift = useShiftReport(game?.limited ? '' : planOwner, game?.returnReport);
  const activeSite = mapSite?.owner === planOwner ? mapSite : null;
  const artifactExpeditionFocus = artifactExpedition?.owner === planOwner ? artifactExpedition : null;
  const artifactCollectionFocus = artifactCollection?.owner === planOwner ? artifactCollection : null;
  const settingsOwner = useRef(planOwner);
  settingsOwner.current = planOwner;
  function clearProductionQueueFocus() { productionQueueVersion.current++; setRequestedProductionQueue(null); }
  function requireCrystalCheck(owner: string, required: boolean) {
    if (!owner || crystalPurchaseChecksRef.current.has(owner) === required) return;
    const next = new Set(crystalPurchaseChecksRef.current);
    if (required) next.add(owner); else next.delete(owner);
    crystalPurchaseChecksRef.current = next;
    setCrystalPurchaseChecks(next);
  }
  const supplyProjects = (game?.supplyProjects?.projects ?? []) as SupplyProjectState[];
  const cargo = useCargoTransfer(planOwner, game?.expeditions?.runs,
    tab === 'city' && subsections.city === 'contracts' && supplyView === 'projects',
    tab === 'build' && subsections.build === 'expeditions');
  const stationStory = game ? minuteStory(game) : null;
  const chapter = useMemo(() => firstShift(game), [game]);
  const echo = useMemo(() => chapter?.finale ? echoPlan(game) : null, [chapter, game]);
  const alignment = useEchoAlignment(echo ? planOwner : '', !!game?.offlineDemo);
  const defaultLine = useMemo(() => game?.tutorial?.completed && !game.limited ? firstBlueLine(game) : null, [game]);
  const lineActive = lineOrigin?.owner === planOwner && tab === 'city' && subsections.city === 'map';
  const hasAddress = stationStory?.complete && !!addressStory(game);
  const selectedSupplyKey = supplyFocus.owner === planOwner ? supplyFocus.key : null;
  const selectedSupply = supplyProjects.find(project => project.id === selectedSupplyKey)
    ?? supplyProjects.find(project => project.started && !project.completed)
    ?? (stationStory && !stationStory.complete ? supplyProjects.find(project => project.id === 'polar_lab') : undefined)
    ?? supplyProjects.find(project => !project.completed) ?? supplyProjects[0];
  const plannedResearchKey = researchTarget.owner === planOwner ? researchTarget.key : null;
  const comparison = useSupplyTarget(planOwner, game, plannedResearchKey);
  const canCompare = game?.supplyProjects?.available && game.supplyProjects.unlocked && supplyProjects.some(p => !p.completed);
  const scienceSupply = game?.supplyProjects?.available ? currentScienceSupply(supplyProjects, selectedSupply?.id) : null;
  const researchScienceGoal = nextResearchScienceGoal(game?.research?.catalog ?? [], game?.research?.completed ?? [],
    plannedResearchKey, game?.research?.active?.research_key);
  const [guideFocus, setGuideFocus] = useState<{ owner: string; kind: 'research' | 'supplies' | null }>({ owner: '', kind: null });
  const activeGuideFocus = guideFocus.owner === planOwner && guideFocus.kind ? guideFocus.kind
    : plannedResearchKey ? 'research' : selectedSupply?.started && !selectedSupply.completed ? 'supplies' : 'research';

  useEffect(() => { setArtifactExpedition(null); setArtifactCollection(null); setDecorMapFocus(null); clearProductionQueueFocus(); }, [planOwner]);

  useEffect(() => {
    if (!planOwner) return;
    let kind: 'research' | 'supplies' | null = null;
    try {
      const saved = localStorage.getItem(`colony:guide-focus:${planOwner}`);
      if (saved === 'research' || saved === 'supplies') kind = saved;
    } catch { /* An unavailable preference never blocks development. */ }
    setGuideFocus({ owner: planOwner, kind });
  }, [planOwner]);

  function chooseGuideFocus(kind: 'research' | 'supplies') {
    if (!planOwner) return;
    setGuideFocus({ owner: planOwner, kind });
    try { localStorage.setItem(`colony:guide-focus:${planOwner}`, kind); } catch { /* The choice remains available in memory. */ }
  }

  useEffect(() => {
    if (!game || phase !== 'ready' || !planOwner) return;
    const previous = profileDraftSource.current;
    const next = { owner: planOwner, colonyName: game.profile?.colony_name || 'Моя колония', bio: game.profile?.profile_bio || '' };
    profileDraftSource.current = next;
    setProfileName(value => previous?.owner === planOwner && value !== previous.colonyName ? value : next.colonyName);
    setProfileBio(value => previous?.owner === planOwner && value !== previous.bio ? value : next.bio);
    if (previous?.owner !== planOwner) { setFeedbackCategory('general'); setFeedbackMessage(''); }
  }, [planOwner, phase, game?.profile?.colony_name, game?.profile?.profile_bio]);

  useEffect(() => {
    if (!planOwner || !game?.supplyProjects?.projects) return;
    setSupplyFocus(previous => {
      let key = previous.owner === planOwner ? previous.key : null;
      if (previous.owner !== planOwner) {
        try { key = localStorage.getItem(`colony:supply-goal:${planOwner}`); } catch { /* Focus is optional and never sends supplies. */ }
      }
      if (key && !game.supplyProjects.projects.some((project: SupplyProjectState) => project.id === key)) key = null;
      return previous.owner === planOwner && previous.key === key ? previous : { owner: planOwner, key };
    });
  }, [planOwner, game?.supplyProjects?.projects]);

  function chooseSupplyProject(key: string) {
    if (!planOwner || !supplyProjects.some(project => project.id === key)) return;
    setSupplyFocus({ owner: planOwner, key });
    chooseGuideFocus('supplies');
    try { localStorage.setItem(`colony:supply-goal:${planOwner}`, key); } catch { /* The current focus remains available in memory. */ }
  }

  useEffect(() => {
    if (!planOwner || !game?.research?.catalog) return;
    setResearchTarget(previous => {
      let key = previous.owner === planOwner ? previous.key : null;
      if (previous.owner !== planOwner) {
        try { key = localStorage.getItem(`colony:research-target:${planOwner}`); } catch { /* Planning remains available in memory. */ }
      }
      if (key && !game.research.catalog.some((item: any) => item.key === key)) key = null;
      return previous.owner === planOwner && previous.key === key ? previous : { owner: planOwner, key };
    });
  }, [planOwner, game?.research?.catalog]);

  function chooseResearchTarget(key: string | null) {
    if (!planOwner || (key && !game?.research?.catalog?.some((item: any) => item.key === key))) return;
    showSection('build', 'research');
    setResearchTarget({ owner: planOwner, key });
    chooseGuideFocus('research');
    try {
      const storageKey = `colony:research-target:${planOwner}`;
      if (key) localStorage.setItem(storageKey, key); else localStorage.removeItem(storageKey);
    } catch { /* The selected plan still works until this page is closed. */ }
    setFocusedResearch(null);
    guideNavigationPending.current = 'research';
    setGuideNavigationVersion(version => version + 1);
  }

  useEffect(() => {
    if (!purchaseStorageKey) return;
    setAwaitingPurchases(previous => {
      const products = previous.key === purchaseStorageKey ? previous.products : readAwaitingProducts(purchaseStorageKey);
      const waiting = products.filter(id => !permanentProductOwned(id, game?.cosmetics ?? []));
      if (previous.key === purchaseStorageKey && waiting.length === products.length) return previous;
      return { key: purchaseStorageKey, products: waiting };
    });
  }, [purchaseStorageKey, game?.cosmetics]);

  useEffect(() => {
    if (awaitingPurchases.key) saveAwaitingProducts(awaitingPurchases.key, awaitingPurchases.products);
  }, [awaitingPurchases]);

  useEffect(() => {
    if (!navigationToTop.current) return;
    navigationToTop.current = false;
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [tab, subsections]);

  function showSection(nextTab: Tab, section: string, site: MapSite | null = null) {
    setLineOrigin(null);
    setMapSite(site);
    setInspectorOpen(false);
    setDecorMapFocus(null);
    setTab(nextTab);
    setSubsections(previous => previous[nextTab] === section ? previous : { ...previous, [nextTab]: section });
  }

  function showSectionFromGuide(nextTab: Tab, section: string) {
    const alreadyVisible = tab === nextTab && subsections[nextTab] === section;
    navigationToTop.current = !alreadyVisible;
    showSection(nextTab, section);
    if (alreadyVisible) window.scrollTo({ top: 0, behavior: 'auto' });
  }

  function openAchievements(category: AchievementCategory = 'all', key?: string) {
    setAchievementFocus(previous => ({ owner: planOwner, category, key: key ?? null, requestId: previous.requestId + 1 }));
    openSection('missions');
    showSection('missions', 'achievements');
    if (key) navigationToTop.current = false;
  }

  function openSubsection(section: string) {
    if (!SUBSECTIONS[tab].some(item => item.key === section)) return;
    if (tab === 'city' && section === 'contracts') {
      const firstContract = game?.tutorial?.current?.key === 'first_contract';
      if (firstContract || !game?.supplyProjects?.unlocked) setSupplyView('contracts');
      else if (supplyProjects.some(project => project.ready)) setSupplyView('projects');
    }
    clearProductionQueueFocus();
    setArtifactExpedition(null);
    setArtifactCollection(null);
    setDecorMapFocus(null);
    if (tab === 'missions' && section === 'achievements') setAchievementFocus(previous => ({ owner: planOwner, category: 'all', key: null, requestId: previous.requestId + 1 }));
    navigationToTop.current = true;
    guideNavigationPending.current = null;
    productionNavigationPending.current = false;
    setFocusedResearch(null);
    setPlacementType(null); setMoveBuildingId(null); setMoveDecorId(null); setDecorPlacementType(null);
    setPlanningCell(null);
    setConstructionFeedback(null); setMessage('');
    showSection(tab, section);
    if (subsections[tab] === section) { navigationToTop.current = false; window.scrollTo({ top: 0, behavior: 'auto' }); }
  }

  function openMainTab(nextTab: Tab) {
    // Direct links still select their exact target. Main navigation favours unclaimed rewards.
    openSection(nextTab);
    if (nextTab === 'city') {
      setSelectedBuildingId(null); setSelectedDecorId(null);
      showSection('city', 'map');
    } else if (nextTab === 'missions') {
      const current = subsections.missions as keyof typeof readyMissionCounts;
      const available = Object.entries(readyMissionCounts).find(([, count]) => count > 0)?.[0];
      if (available) {
        const destination = tab !== 'missions' && readyMissionCounts[current] ? current : available;
        showSection('missions', destination);
        if (destination === 'achievements') setAchievementFocus(previous => ({
          owner: planOwner, category: 'all', key: null, requestId: previous.requestId + 1,
        }));
      }
    }
  }

  function openSection(nextTab: Tab) {
    setLineOrigin(null);
    setMapSite(null);
    clearProductionQueueFocus();
    setArtifactExpedition(null);
    setArtifactCollection(null);
    setDecorMapFocus(null);
    setInspectorOpen(false);
    navigationToTop.current = true;
    setFocusedResearch(null);
    guideNavigationPending.current = null;
    productionNavigationPending.current = false;
    setPlacementType(null);
    setPlanningCell(null);
    setMoveBuildingId(null); setMoveDecorId(null);
    setDecorPlacementType(null);
    setConstructionFeedback(null);
    setTab(nextTab);
    if (nextTab === tab) { showSection(nextTab, DEFAULT_SUBSECTIONS[nextTab]); navigationToTop.current = false; window.scrollTo({ top: 0, behavior: 'auto' }); }
  }

  useEffect(() => {
    if (tab !== 'city' || subsections.city !== 'map') {
      returnToGuide.current = false;
    } else if (placementType || decorPlacementType || moveBuildingId || moveDecorId) {
      cityMapRef.current?.scrollIntoView({ block: 'start', behavior: 'auto' });
    } else if (returnToGuide.current) {
      returnToGuide.current = false;
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [tab, subsections.city, placementType, decorPlacementType, moveBuildingId, moveDecorId]);

  useEffect(() => {
    if (constructionFeedback?.error) {
      const feedback = constructionFeedback.target === 'map' ? mapFeedbackRef.current : constructionFeedbackRef.current;
      feedback?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [tab, constructionFeedback]);

  useEffect(() => {
    if (tab !== 'city' || subsections.city !== 'production') setWorkshopTarget(null);
    if (tab === 'city' && productionNavigationPending.current) {
      productionNavigationPending.current = false;
      productionPanelRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
  }, [tab, subsections.city, requestedProductionRecipe]);

  useEffect(() => {
    const target = guideNavigationPending.current;
    if (inspectorOpen && target === 'map') { guideNavigationPending.current = null; return; }
    const refs = { echo: echoRef, firstShift: firstShiftRef, address: addressRef, station: stationRef, journal: journalRef, map: cityMapRef, production: productionPanelRef, contracts: contractsRef, research: researchPanelRef, build: buildingCatalogRef, events: colonyEventsRef, publicCity: publicCityRef };
    const element = target === 'picker' ? contractsRef.current?.querySelector<HTMLDetailsElement>('.supplyPicker') : target ? refs[target].current : null;
    if (element) {
      guideNavigationPending.current = null;
      if (target === 'echo' || target === 'firstShift' || target === 'address' || target === 'station' || target === 'journal' || target === 'picker') (element as HTMLDetailsElement).open = true;
      element.setAttribute('tabindex', '-1');
      element.focus({ preventScroll: true });
      element.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }
  }, [tab, subsections, guideNavigationVersion, inspectorOpen]);

  function navigateGuide(action: string, order?: LabOrder) {
    setWorkshopTarget(null);
    clearProductionQueueFocus();
    setArtifactExpedition(null);
    setArtifactCollection(null);
    setDecorMapFocus(null);
    setInspectorOpen(false);
    setHelpTopic(null);
    setConstructionFeedback(null);
    setMessage('');
    setPlacementType(null);
    setPlanningCell(null);
    setMoveBuildingId(null); setMoveDecorId(null);
    setDecorPlacementType(null);
    setSelectedDecorId(null);
    productionNavigationPending.current = false;
    guideNavigationPending.current = null;
    if (action === 'build_foundry') return beginPlacement('foundry');
    if (action === 'build_trade_hub') return beginPlacement('trade_hub');
    if (action === 'build_lab') return beginPlacement('research_lab');
    if (action === 'build_logistics') return beginPlacement('logistics');
    if (action === 'build_expedition_center') return beginPlacement('expedition_center');
    if (action === 'journal' || action === 'station' || action === 'address' || action === 'firstShift' || action === 'echo') {
      setSelectedBuildingId(null);
      showSection('city', 'map');
      guideNavigationPending.current = action;
    } else if (action === 'map' || action === 'blueLine' || action === 'shiftLine') {
      setSelectedBuildingId(null);
      showSection('city', 'map');
      if (action !== 'map' && defaultLine) setLineOrigin({ owner: planOwner, from: action === 'shiftLine' ? 'firstShift' : 'map', start: defaultLine });
      guideNavigationPending.current = 'map';
    } else if ((action === 'planned_production' && order) || (action === 'lab_batch' && labBatch) || (action === 'production' && storyBatch)) {
      const batch = order ?? (action === 'lab_batch' ? labBatch! : storyBatch!);
      setSelectedBuildingId(batch.buildingId);
      setRequestedProductionRecipe('standard_alloy');
      setRequestedProductionLink({ buildingId: batch.buildingId, link: batch.link, request: ++linkRequestId.current, cycles: order?.cycles });
      showSection('city', 'production'); guideNavigationPending.current = 'production';
    } else if (action === 'production' || action === 'planned_production' || action === 'first_smelt' || action === 'lab_batch') {
      setRequestedProductionLink(null);
      const foundry = (game?.buildings ?? []).find((building: any) => building.type === 'foundry' && building.status === 'active');
      if (foundry) setSelectedBuildingId(foundry.id);
      if (action === 'first_smelt' && foundry) {
        setRequestedProductionRecipe('standard_alloy');
        const preview = foundryLinksPreview(foundry, game.buildings);
        const best = preview?.options.find(option =>
          Number(game.state.ore) >= (option.link === 'ore' ? option.after : preview.base.ore) &&
          Number(game.state.energy) >= (option.link === 'energy' ? option.after : preview.base.energy)
        ) ?? preview?.options[0];
        setRequestedProductionLink({ buildingId: foundry.id, link: best?.link ?? 'none', request: ++linkRequestId.current });
      }
      showSection('city', 'production'); guideNavigationPending.current = 'production';
    } else if (action.startsWith('queue:')) {
      const buildingId = action.slice('queue:'.length);
      if ((game?.buildings ?? []).some((building: any) => building.id === buildingId && building.type === 'foundry')) {
        setSelectedBuildingId(buildingId);
        setRequestedProductionQueue({ owner: planOwner, buildingId, requestId: ++productionQueueVersion.current });
      }
      showSection('city', 'production');
    } else if (action === 'events') {
      showSection('city', 'events'); guideNavigationPending.current = 'events';
    } else if (action.startsWith('building:')) {
      const type = action.slice('building:'.length);
      const building = (game?.buildings ?? []).find((item: any) => item.type === type && item.status === 'active')
        ?? (game?.buildings ?? []).find((item: any) => item.type === type);
      if (building) setSelectedBuildingId(building.id);
      showSection('city', 'map'); guideNavigationPending.current = 'map';
      setInspectorOpen(!!building);
    } else if (action === 'contracts') {
      setSupplyView('contracts');
      showSection('city', 'contracts'); guideNavigationPending.current = 'contracts';
    } else if (action === 'supplies' || action === 'supply_picker' || supplyProjects.some(item => item.id === action)) {
      if (action !== 'supplies' && action !== 'supply_picker') chooseSupplyProject(action);
      setSupplyView('projects');
      showSection('city', 'contracts'); guideNavigationPending.current = action === 'supply_picker' ? 'picker' : 'contracts';
    } else if (action === 'upgrade_hq') {
      const center = (game?.buildings ?? []).find((building: any) => building.type === 'hq');
      if (center) setSelectedBuildingId(center.id);
      showSection('city', 'map'); guideNavigationPending.current = 'map';
      setInspectorOpen(!!center);
    } else if (action === 'upgrade_lab') {
      const labs = (game?.buildings ?? []).filter((building: any) => building.type === 'research_lab');
      const lab = labs.filter((building: any) => building.status === 'active').sort((a: any, b: any) => Number(b.level) - Number(a.level))[0]
        ?? labs.sort((a: any, b: any) => Number(b.level) - Number(a.level))[0];
      if (lab) setSelectedBuildingId(lab.id);
      showSection('city', 'map'); guideNavigationPending.current = 'map';
      setInspectorOpen(!!lab);
    } else if (action.startsWith('research:')) {
      const key = action.slice('research:'.length);
      if (game?.research?.catalog?.some((item: any) => item.key === key)) {
        setFocusedResearch(key);
        setResearchFocusVersion(version => version + 1);
      }
      showSection('build', 'research');
    } else if (action === 'warehouse') {
      setCatalogCategory('production');
      showSection('build', 'buildings'); guideNavigationPending.current = 'build';
    } else if (action === 'research') {
      setFocusedResearch(null);
      showSection('build', 'research'); guideNavigationPending.current = 'research';
    } else if (action === 'build') {
      showSection('build', 'buildings'); guideNavigationPending.current = 'build';
    } else if (action === 'sales') {
      showSectionFromGuide('market', 'mine');
    } else if (action === 'market') {
      showSection('market', 'buy'); window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (action === 'expeditions') {
      showSectionFromGuide('build', 'expeditions');
    } else if (action === 'artifacts') {
      showSectionFromGuide('build', 'artifacts');
    } else if (action === 'achievements') {
      openAchievements('all');
    } else if (action === 'daily' || action === 'weekly') {
      showSectionFromGuide('missions', action);
    } else if (action === 'alliance') {
      showSectionFromGuide('social', 'alliance');
    } else if (action === 'rating') {
      showSectionFromGuide('social', 'rating');
    } else if (action === 'season') {
      showSectionFromGuide('missions', 'season');
    } else if (action === 'decor') {
      showSectionFromGuide('city', 'decor');
    } else if (action === 'friends') {
      showSectionFromGuide('social', 'friends');
    } else {
      const target = game?.tutorial?.current?.targetBuilding;
      const building = (game?.buildings ?? []).find((item: any) => item.type === target && item.status !== 'active');
      if (building) setSelectedBuildingId(building.id);
      showSection('city', 'map'); guideNavigationPending.current = 'map';
      setInspectorOpen(!!building);
    }
    setGuideNavigationVersion((version) => version + 1);
  }

  function compareTarget(id: string) {
    comparison.onSelectTarget(id);
    navigateGuide('supply_picker');
  }

  function openSupplyTarget(target: SupplyTarget) {
    if (!comparison.targets.some(item => item.id === target.id)) return;
    if (target.kind === 'research') return navigateGuide('research:' + target.key);
    if (target.kind === 'build') return beginPlacement(target.key);
    navigateGuide('map');
    setSelectedBuildingId(target.key);
    setInspectorOpen(true);
  }

  function constructionNotice(target: string) {
    if (constructionFeedback?.target !== target) return null;
    const id = constructionFeedback.workingBuildingId;
    if (id && !game?.buildings?.some((building: any) =>
      building.id === id && (building.status === 'building' || building.status === 'upgrading'))) return null;
    return <div ref={constructionFeedbackRef} className={`notice actionFeedback ${constructionFeedback.error ? 'error' : ''}`} role={constructionFeedback.error ? 'alert' : 'status'}>{constructionFeedback.text}</div>;
  }

  async function constructionAction(target: string, path: string, body: object, successText: string) {
    setConstructionFeedback(null);
    try {
      const response = await api(path, body);
      const workingBuildingId = path === '/api/game/build' || path === '/api/game/building/upgrade'
        ? response.result?.buildingId : undefined;
      setConstructionFeedback({ target, text: successText, error: false, workingBuildingId });
      return true;
    } catch (error) {
      if (!(error instanceof RequestCancelled)) {
        setMessage('');
        setConstructionFeedback({ target, text: error instanceof Error ? error.message : 'Не удалось выполнить действие.', error: true });
      }
      return false;
    }
  }

  function viewCity(userId: string) {
    return loadCity({ userId });
  }

  async function loadCity(target: { userId: string } | { telegramId: number }) {
    try {
      const data = await api('/api/social/city', target);
      setViewedCity(data.city);
      showSection('social', 'friends');
      guideNavigationPending.current = 'publicCity';
      setGuideNavigationVersion(version => version + 1);
    } catch {}
  }

  async function startProduction(body: { buildingId: string; recipe: FoundryRecipeKey; mode: FoundryMode; link: FoundryLink; cycles: number }) {
    const key = JSON.stringify(body);
    if (pendingProduction.current?.key !== key) {
      const bytes = crypto.getRandomValues(new Uint8Array(16));
      bytes[6] = (bytes[6] & 15) | 64;
      bytes[8] = (bytes[8] & 63) | 128;
      const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
      pendingProduction.current = { key, requestId: `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}` };
    }
    const succeeded = await constructionAction(`production:${body.buildingId}`, '/api/game/foundry/start',
      { ...body, requestId: pendingProduction.current.requestId }, 'Партия принята. Расходы уже списаны. Готовые детали поступят на склад, если хватит места.');
    if (succeeded) pendingProduction.current = null;
    return succeeded;
  }

  useEffect(() => {
    if (!game || phase !== 'ready') return;
    if (handledStart.current || game.limited) return;
    handledStart.current = true;
    void (async () => {
      const start = window.Telegram?.WebApp?.initDataUnsafe?.start_param;
      const cityTarget = cityStartTarget(start);
      if (cityTarget) await loadCity(cityTarget);
      if (start && /^ally_[a-zA-Z0-9_-]{1,64}$/.test(start)) {
        setAllianceCode(start.slice(5).toUpperCase());
        showSection('social', 'alliance');
      }
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game, phase]);

  useEffect(() => {
    const app = window.Telegram?.WebApp;
    if (phase !== 'ready' || !supportsTelegram(app, '6.1') || !app?.BackButton) return;
    const back = () => {
      const dialog = document.querySelector<HTMLDialogElement>('dialog[open]');
      if (dialog) { dialog.dispatchEvent(new Event('cancel', { cancelable: true })); return; }
      if (helpOpen) { setHelpTopic(null); return; }
      if (inspectorOpen) { setInspectorOpen(false); setMapSite(null); return; }
      if (lineActive || placementType || decorPlacementType || moveBuildingId || moveDecorId) { cancelMapAction(); return; }
      if (tab === 'city' && subsections.city === 'map' && (selectedBuildingId || selectedDecorId)) { setSelectedBuildingId(null); setSelectedDecorId(null); return; }
      if (tab === 'social' && subsections.social === 'friends' && viewedCity) { setViewedCity(null); return; }
      if (subsections[tab] !== DEFAULT_SUBSECTIONS[tab]) { openSubsection(DEFAULT_SUBSECTIONS[tab]); return; }
      openSection('city'); showSection('city', 'map');
    };
    const visible = !!game && !game.limited && !!game.profile?.profile_completed_at && (helpOpen || inspectorOpen || lineActive || tab !== 'city' || subsections.city !== 'map' || !!placementType || !!decorPlacementType || !!moveBuildingId || !!moveDecorId || (subsections.city === 'map' && (!!selectedBuildingId || !!selectedDecorId)));
    app.BackButton.onClick(back);
    if (visible) app.BackButton.show(); else app.BackButton.hide();
    return () => { app.BackButton?.offClick(back); app.BackButton?.hide(); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, tab, subsections, helpOpen, inspectorOpen, viewedCity, lineOrigin, placementType, decorPlacementType, moveBuildingId, moveDecorId, selectedBuildingId, selectedDecorId, game?.limited, game?.profile?.profile_completed_at]);

  useEffect(() => {
    if (phase !== 'ready') return;
    const report = (message: string, stack?: string) => {
      if (!navigator.onLine) return;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5_000);
      try {
        void fetch('/api/client/error', { method:'POST', headers:telegramHeaders(window.Telegram?.WebApp?.initData ?? '', process.env.NODE_ENV === 'development'), body:JSON.stringify({ message, stack, path:window.location.pathname }), signal:controller.signal }).catch(()=>{}).finally(() => clearTimeout(timeout));
      } catch { clearTimeout(timeout); }
    };
    const onError = (event: ErrorEvent) => report(event.message || 'window.error', event.error?.stack);
    const onRejection = (event: PromiseRejectionEvent) => report(`unhandledrejection: ${String(event.reason?.message ?? event.reason)}`, event.reason?.stack);
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    return () => { window.removeEventListener('error', onError); window.removeEventListener('unhandledrejection', onRejection); };
  }, [phase]);

  const achievementRows = useMemo(() => {
    const unlocked = new Map((game?.achievements ?? []).map((x: any) => [x.achievement_key, x]));
    return (game?.achievementCatalog ?? []).map((a: any) => ({ ...a, status: unlocked.get(a.key), progress: Number(game?.stats?.[a.stat] ?? 0) }));
  }, [game]);
  const selectedBuilding = useMemo(
    () => (game?.buildings ?? []).find((b: any) => b.id === selectedBuildingId) ?? null,
    [game, selectedBuildingId],
  );

  const selectedDecor = useMemo(
    () => (game?.decor ?? []).find((d: any) => d.id === selectedDecorId) ?? null,
    [game, selectedDecorId],
  );

  const movingFoundry = (game?.buildings ?? []).find((building: any) => building.id === moveBuildingId && building.type === 'foundry');
  const planningFoundry = placementType === 'foundry' || Boolean(movingFoundry);
  const productionNetwork = useMemo(() => createProductionNetwork(game?.buildings ?? [], game?.decor ?? [], Number(game?.gridSize ?? 6)), [game?.buildings, game?.decor, game?.gridSize]);
  const productionResourceRates = useMemo(() => {
    if (!Array.isArray(game?.buildings)) return undefined;
    const rates = { ore: 0, energy: 0 };
    for (const building of game.buildings) {
      const rate = buildingHourlyProduction({ ...building, level: Number(building.level) }, { completedResearch: game?.research?.completed ?? [], premium: !!game?.state?.premium });
      if (rate && (rate.resource === 'ore' || rate.resource === 'energy')) {
        if (!Number.isFinite(rate.perHour)) return undefined;
        rates[rate.resource] += rate.perHour;
      }
    }
    return rates;
  }, [game?.buildings, game?.research?.completed, game?.state?.premium]);
  const needsLab = game?.tutorial?.completed && game.state.hq_level >= 2
    && !(game.buildings ?? []).some((b: any) => b.type === 'research_lab');
  const labBudget = needsLab ? labPlan({ buildings: game.buildings ?? [], resources: game.state, jobs: game.activeJobs,
    partsMultiplier: game.production?.partsMultiplier, partsCapacity: Number(game.caps?.parts) - Number(game.escrow?.parts ?? 0) }) : null;
  const labBatch = labBudget?.order;
  const checkingSite = Boolean(placementType || decorPlacementType || movingFoundry);
  const plannedSite = checkingSite && planningCell?.owner === planOwner
    ? productionNetwork.placement(planningCell.x, planningCell.y, movingFoundry?.id) : null;
  const siteAvailable = Boolean(plannedSite?.available);
  const site = siteAvailable ? planningCell : null;
  const previewFoundry = planningFoundry && siteAvailable ? plannedSite?.foundry : null;
  const sitePreview = previewFoundry ? foundryLinksPreview(previewFoundry, game?.buildings ?? []) : null;

  useEffect(() => {
    if (!planningCell || siteAvailable || busy || placementGuard.current) return;
    setPlanningCell(null);
    if (checkingSite && planningCell.owner === planOwner) {
      setConstructionFeedback({ target: 'map', text: 'Место уже занято. Выбери другую клетку.', error: true });
    }
  }, [checkingSite, siteAvailable, planningCell, busy, planOwner]);

  useEffect(() => {
    if (!site) return;
    placementRef.current?.focus({ preventScroll: true });
    placementRef.current?.scrollIntoView({ block: 'nearest', behavior: 'auto' });
  }, [site]);

  const equippedTheme = (game?.cosmetics ?? []).find((c: any) => c.equipped && c.category === 'theme')?.cosmetic_id ?? '';
  const equippedWeather = (game?.cosmetics ?? []).find((c: any) => c.equipped && c.category === 'weather')?.cosmetic_id ?? '';
  const equippedBuildingSkin = (game?.cosmetics ?? []).find((c: any) => c.equipped && c.category === 'building_skin')?.cosmetic_id ?? '';
  const equippedFrame = (game?.cosmetics ?? []).find((c: any) => c.equipped && c.category === 'frame')?.cosmetic_id ?? '';
  const equippedEffect = (game?.cosmetics ?? []).find((c: any) => c.equipped && c.category === 'effect')?.cosmetic_id ?? '';
  const equippedBadge = (game?.cosmetics ?? []).find((c: any) => c.equipped && c.category === 'badge')?.cosmetic_id ?? '';

  async function loadAdminDashboard() {
    try {
      const data = await api('/api/admin/dashboard');
      setAdminDashboard(data);
      setMessage('Метрики обновлены');
    } catch {}
  }

  async function buyStars(productId: string) {
    if (game?.flags?.stars_shop === false) throw new Error('Покупки за Stars временно недоступны.');
    if (invoiceOpening.current) throw new Error('Сначала заверши или закрой открытый счёт Telegram.');
    if (awaitingProducts.includes(productId)) throw new Error('Ожидаем подтверждения предыдущей оплаты. Проверь покупку перед повтором.');
    const storedPremium = productId === 'premium_30d' && purchaseStorageKey ? readPremiumHold(purchaseStorageKey) : null;
    if (storedPremium && !premiumHoldConfirmed(storedPremium, game?.paidPremiumPurchaseIds)) throw new Error('Ожидаем подтверждения оплаты Premium. Проверь покупку перед повтором.');
    const app = window.Telegram?.WebApp;
    if (!supportsTelegram(app, '6.1') || !app?.openInvoice) throw new Error('Покупки доступны внутри актуального Telegram.');
    invoiceOpening.current = true;
    setInvoiceOpen(true);
    try {
      const data = await api('/api/payments/invoice', { productId });
      const product = PRODUCTS[productId as keyof typeof PRODUCTS];
      const premiumHold = product?.kind === 'premium' ? parsePremiumHold({ purchaseId: data.purchaseId }) : null;
      if (product?.kind === 'premium' && !premiumHold) throw new Error('Не удалось подтвердить номер покупки. Обнови игру перед оплатой Premium.');
      const invoice = new URL(data.invoiceLink);
      if (invoice.protocol !== 'https:' || invoice.hostname !== 't.me') throw new Error('Не удалось открыть счёт Telegram. Попробуйте позже.');
      await new Promise<void>((resolve, reject) => {
        app.openInvoice!(invoice.href, (status) => {
          if ((status === 'paid' || status === 'pending') && purchaseStorageKey) {
            if (premiumHold) {
              rememberPremiumPurchase(premiumHold);
            } else {
              const products = [...new Set([...awaitingCosmetics, productId])];
              saveAwaitingProducts(purchaseStorageKey, products);
              setAwaitingPurchases({ key: purchaseStorageKey, products });
            }
          }
          invoiceOpening.current = false;
          setInvoiceOpen(false);
          void refresh(true);
          if (status === 'failed') reject(new Error('Платёж не завершён. Проверь покупки перед повтором.'));
          else if (status === 'cancelled') reject(new Error('Покупка отменена.'));
          else resolve();
        });
      });
    } catch (error) {
      invoiceOpening.current = false;
      setInvoiceOpen(false);
      setMessage('');
      throw error;
    }
  }

  async function shareLink(start: string | undefined, text: string) {
    const link = start ? botAppLink(process.env.NEXT_PUBLIC_BOT_USERNAME, start) : null;
    if (!link) { setMessage('Ссылка приглашения пока недоступна. Попробуйте позже.'); return; }
    setShareFallbackLink('');
    const result = await shareTelegramLink(link, text, window.Telegram?.WebApp, navigator);
    if (result === 'copied') setMessage('Ссылка скопирована');
    if (result === 'manual') { setShareFallbackLink(link); setMessage('Не удалось скопировать автоматически. Нажмите на поле со ссылкой и скопируйте её.'); }
  }

  function shareCity() {
    void shareLink(playerStartParam('city', game?.userId), 'Загляни в мою колонию. Куда бы ты поставил следующий цех?');
  }

  function shareReferral() {
    void shareLink(playerStartParam('ref', game?.userId), 'Строю город на Луне в Colony Games. Полетишь со мной?');
  }

  function shareAlliance() {
    const code = game?.alliance?.alliance?.code;
    void shareLink(typeof code === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(code) ? `ally_${code}` : undefined, `Вступай в наш альянс «${game?.alliance?.alliance?.name}» в Colony Games`);
  }

  function openSiteCatalog(kind: 'build' | 'decor') {
    if (!activeSite || busy) return;
    const destination = kind === 'build' ? 'build' : 'city';
    if (kind === 'build' && !game?.tutorial?.current?.conditionMet) {
      if (game?.tutorial?.current?.action === 'build_foundry') setCatalogCategory('production');
      if (game?.tutorial?.current?.action === 'build_trade_hub') setCatalogCategory('development');
    }
    openSection(destination);
    navigationToTop.current = true;
    showSection(destination, kind === 'build' ? 'buildings' : 'decor', activeSite);
  }

  async function handleCityCell(x: number, y: number, building?: any, decor?: any) {
    if (busy || placementGuard.current) return;
    setDecorMapFocus(null);
    setMapSite(null);
    if (moveDecorId && (building || decor)) {
      if (decor?.id === moveDecorId) {
        cancelMapAction();
        setSelectedDecorId(moveDecorId);
        setInspectorOpen(true);
        setConstructionFeedback({ target: 'map', text: 'Декор остался на прежнем месте. Перенос отменён.', error: false });
      } else {
        setConstructionFeedback({ target: 'map', text: 'Клетка занята. Выбери свободную клетку для выбранного декора.', error: true });
      }
      return;
    }
    if (building || decor) {
      if (editingMap) {
        setPlanningCell(null);
        setConstructionFeedback({ target: 'map', text: 'Клетка занята. Выбери свободную.', error: true });
        return;
      }
      setSelectedBuildingId(building?.id ?? null);
      setSelectedDecorId(decor?.id ?? null);
      setConstructionFeedback(null);
      setInspectorOpen(true);
      return;
    }
    if (placementType || decorPlacementType || movingFoundry) {
      if (!productionNetwork.placement(x, y, movingFoundry?.id).available) return;
      setPlanningCell({ x, y, owner: planOwner });
      setConstructionFeedback(null);
      return;
    }
    if (moveBuildingId) {
      const buildingId = moveBuildingId;
      if (await constructionAction('map', '/api/game/building/move', { buildingId, x, y }, 'Здание перемещено')) {
        setMoveBuildingId(null); setMoveDecorId(null);
        setSelectedBuildingId(buildingId);
      }
      return;
    }
    if (moveDecorId) {
      const decorId = moveDecorId;
      if (await constructionAction('map', '/api/game/decor/move', { decorId, x, y }, 'Декор перемещён бесплатно')) {
        setMoveDecorId(null); setSelectedDecorId(decorId);
      }
      return;
    }
    setSelectedBuildingId(null); setSelectedDecorId(null);
    setConstructionFeedback(null);
    setMapSite({ owner: planOwner, x, y });
    setInspectorOpen(true);
  }

  function canPlaceOnMap() {
    if (busy) return false;
    if (usedCells < totalCells) return true;
    showSection('city', 'map');
    setMessage('');
    setConstructionFeedback({ target: 'map', text: 'Все клетки заняты. Территория расширяется на 3-м и 5-м уровнях базы.', error: true });
    return false;
  }

  function returnToShift() {
    if (shiftPlacement.current?.owner === planOwner && shiftPlacement.current.type === placementType && chapter) {
      guideNavigationPending.current = 'firstShift';
      setGuideNavigationVersion(version => version + 1);
    }
    shiftPlacement.current = null;
  }

  function beginPlacement(type: string, fromShift = false) {
    if (!canPlaceOnMap()) return;
    shiftPlacement.current = fromShift ? { owner: planOwner, type } : null;
    const site = tab === 'build' && subsections.build === 'buildings' ? activeSite : null;
    setPlanningCell(site);
    setPlacementType(type);
    setMoveBuildingId(null); setMoveDecorId(null);
    setDecorPlacementType(null);
    setSelectedBuildingId(null);
    setSelectedDecorId(null);
    showSection('city', 'map');
    setMessage('');
    setConstructionFeedback(null);
  }

  function beginMove(building: any) {
    setPlanningCell(null);
    setInspectorOpen(false);
    setMoveDecorId(null);
    setMoveBuildingId(building.id);
    setPlacementType(null);
    setDecorPlacementType(null);
    setSelectedDecorId(null);
    setMessage('');
    setConstructionFeedback(null);
  }

  function beginDecorPlacement(type: string) {
    if (!canPlaceOnMap()) return;
    setPlanningCell(activeSite);
    setDecorPlacementType(type);
    setPlacementType(null);
    setMoveBuildingId(null); setMoveDecorId(null);
    setSelectedBuildingId(null);
    setSelectedDecorId(null);
    showSection('city', 'map');
    setMessage('');
    setConstructionFeedback(null);
  }

  function beginDecorMove(decor: any) {
    if (busy) return;
    if ((game?.buildings ?? []).length + (game?.decor ?? []).length >= Number(game?.gridSize ?? 6) ** 2) {
      setConstructionFeedback({ target: 'map', text: 'Для переноса нужна свободная клетка. Освободи место на карте.', error: true });
      return;
    }
    setPlanningCell(null);
    setInspectorOpen(false); setMoveDecorId(decor.id); setMoveBuildingId(null);
    setPlacementType(null); setDecorPlacementType(null); setSelectedBuildingId(null);
    setMessage(''); setConstructionFeedback(null);
  }

  function findPlacedDecor(decorId: string) {
    const target = (game?.decor ?? []).find((item: any) => item.id === decorId);
    if (!target) { setMessage('Объект больше не найден. Обнови данные колонии.'); return; }
    openSection('city');
    showSection('city', 'map');
    setSelectedBuildingId(null);
    setSelectedDecorId(target.id);
    setDecorMapFocus({ owner: planOwner, id: target.id, requestId: ++decorMapFocusVersion.current });
    setConstructionFeedback({ target: 'map', text: 'Декор выделен на карте. Нажми на него, чтобы посмотреть действия: перенос и демонтаж выполняются отдельно.', error: false });
  }

  function cancelMapAction() {
    if (busy || placementGuard.current) return;
    if (lineActive) return navigateGuide(lineOrigin.from);
    returnToShift();
    returnToGuide.current = Boolean(placementType && game?.tutorial?.current?.targetBuilding === placementType);
    setMapSite(null);
    setPlanningCell(null);
    setPlacementType(null);
    setDecorPlacementType(null);
    setMoveBuildingId(null); setMoveDecorId(null);
    setMessage('');
    setConstructionFeedback(null);
  }

  async function confirmMapSite() {
    if (busy || placementGuard.current || !site || placementBlocked) return;
    if (!productionNetwork.placement(site.x, site.y, movingFoundry?.id).available) return;
    const { x, y } = site;
    placementGuard.current = true;
    try {
      const success = movingFoundry
        ? await constructionAction('map', '/api/game/building/move', { buildingId: movingFoundry.id, x, y }, 'Цех перемещён. Очередь сохранена.')
        : decorPlacementType
          ? await constructionAction('map', '/api/game/decor/place', { type: decorPlacementType, x, y }, 'Декор размещён.')
          : await constructionAction('map', '/api/game/build', { type: placementType, x, y }, 'Строительство начато.');
      if (!success || settingsOwner.current !== planOwner) return;
      returnToShift();
      returnToGuide.current = Boolean(placementType && game?.tutorial?.current?.targetBuilding === placementType);
      setPlanningCell(null);
      setPlacementType(null);
      setDecorPlacementType(null);
      setMoveBuildingId(null);
      if (movingFoundry) { setSelectedBuildingId(movingFoundry.id); setProductionNetworkVisible(true); }
    } finally { placementGuard.current = false; }
  }

  function changeSite() {
    if (placementGuard.current) return;
    setPlanningCell(null);
    setConstructionFeedback(null);
    cityMapRef.current?.scrollIntoView({ block: 'start', behavior: 'auto' });
  }

  function chooseProductionLink(buildingId: string, link: ProductionResource) {
    const foundry = (game?.buildings ?? []).find((building: any) => building.id === buildingId);
    if (!foundry || !foundryLinksPreview(foundry, game?.buildings ?? [])?.options.some(option => option.link === link)) return;
    navigateGuide('production');
    setSelectedBuildingId(buildingId);
    setRequestedProductionRecipe('standard_alloy');
    setRequestedProductionLink({ buildingId, link, request: ++linkRequestId.current });
  }

  if (phase !== 'ready') {
    return <main className="app colonyApp accessGate"><section className="card accessCard launchCard">
      <img className="launchArtwork" src="/art/colony-arrival.webp" alt="Колония на далёкой планете" width={1672} height={941} />
      <div className="betaMark">COLONY · v{APP_VERSION}</div>
      <h1>{phase === 'loading' ? 'Подключаем Telegram…' : phase === 'outside' ? 'Ваша колония в Telegram' : 'Не удалось подключить Telegram'}</h1>
      <p>{phase === 'loading' ? 'Проверяем запуск приложения. Это займёт несколько секунд.' : phase === 'outside' ? 'Построй производственный город: добывай ресурсы, выпускай детали, торгуй и открывай технологии. Войди через приложение в Telegram, чтобы сохранить свою колонию.' : 'Проверьте подключение к интернету и попробуйте снова. Если эта страница открыта в браузере, перейдите в бота.'}</p>
      {phase !== 'loading' && <><PublicAccessNotice />{botLink ? <a className="action launchLink" href={botLink}>Играть в Telegram</a> : <p>Откройте приложение через бота, который прислал вам приглашение.</p>}<button className="action secondary" onClick={retry}>Попробовать снова</button></>}
      <SupportContact />
    </section></main>;
  }

  if (!game) {
    const error = message || connectionError;
    return <main className="app accessGate"><section className="card accessCard launchCard"><div className="betaMark">COLONY · v{APP_VERSION}</div><h1>{error ? 'Колония пока недоступна' : 'Загружаем вашу колонию…'}</h1>{error && <><div className="notice error" role="alert">{error}</div><button className="action" disabled={busy} onClick={() => refresh()}>Попробовать снова</button>{botLink && <a className="action secondary launchLink" href={botLink}>Открыть из бота</a>}</>}<SupportContact authenticated={phase === 'ready'} isAdmin={Boolean(game?.admin)} /></section></main>;
  }

  if (game.limited) {
    if (game.closed) return <main className="app accessGate"><section className="card accessCard"><div className="betaMark">COLONY · v{APP_VERSION}</div><h1>Аккаунт закрыт</h1><p>Доступ к игре остановлен по твоей заявке. Статус удаления рабочей базы и копий можно проверить ниже. До начала удаления заявку можно отозвать.</p><SupportContact key={String(game.telegramUser?.id ?? 'closed')} authenticated /></section></main>;
    const maintenance = game.access?.blockReason === 'maintenance';
    return <main className="app colonyApp accessGate"><section className="card accessCard">
      <div className="betaMark">COLONY · v{APP_VERSION}</div>
      {maintenance ? <>
        <h1><GameIcon name="settings" size={24} className="interfaceActionIcon" />Техническое обслуживание</h1>
        <p>{game.access?.maintenance?.message ?? 'Мы временно закрыли игру на обслуживание. Прогресс сохранён.'}</p>
        <button className="action secondary" disabled={busy} onClick={() => refresh()}>Проверить снова</button>
      </> : <InviteEntry key={planOwner} busy={busy} onRedeem={async code => {
        try { await api('/api/beta/redeem', { code }); }
        finally { setMessage(''); }
      }} onRefresh={refresh} />}
      {connectionError && <div className="notice error" role="status">{connectionError}</div>}
      <details className="gameDetails accessSupport">
        <summary>Поддержка и управление аккаунтом</summary>
        <SupportContact authenticated isAdmin={Boolean(game?.admin)} />
        <small>Telegram ID {game.telegramUser?.id} · версия {game.version}</small>
      </details>
    </section></main>;
  }

  const s = game.state;
  const comfort = game.comfort ?? calculateComfort(game.decor ?? []);
  const marketLocked = game.unlocks?.market?.unlocked === false;
  const expeditionsLocked = game.unlocks?.expeditions?.unlocked === false;
  const flightProgress = {
    needsLogistics: stationStory?.next?.action?.id === 'build_logistics',
    expeditionsEnabled: game.flags?.expeditions, expeditions: game.expeditions, expeditionsUnlocked: game.unlocks?.expeditions?.unlocked,
    flightsStarted: game.stats?.expeditions_started, flightsCompleted: game.stats?.expeditions_completed,
  };
  const story = game.tutorial?.completed && activeGuideFocus === 'research'
    ? signalPlan({ buildings: game.buildings ?? [], research: game.research, development: flightProgress, pinnedKey: plannedResearchKey, now: Date.now() })
    : undefined;
  const storyGoal = story?.workshopGoal;
  const tradeGoals = game.tutorial?.completed && (game.supplyProjects?.unlocked ||
    (!marketLocked && game.unlocks?.market?.unlocked && !story?.contractGoal))
    ? comparison.targets : undefined;
  const tradeTarget = tradeGoals?.find(item => item.id === comparison.targetId);
  const preparingContract = workshopTarget?.owner === planOwner && workshopTarget.contract;
  const workshopOffer = preparingContract && game.contractsInfo?.enabled
    ? game.contracts?.find((item: any) => item.id === workshopTarget.id && item.resource === 'parts') : null;
  const parallelGoal = parallelEchoGoal(game, echo);
  const echoWorkshop = !!echo && workshopTarget?.owner === planOwner && workshopTarget.echo;
  const directGoal = workshopTarget?.owner === planOwner && !workshopTarget.contract && (echoWorkshop || workshopTarget.id === comparison.targetId)
    ? echoWorkshop && parallelGoal?.id === workshopTarget.id ? parallelGoal
      : comparison.targets.find(item => item.id === workshopTarget.id)
    : undefined;
  const workshop = {
    buildings: game.buildings ?? [], resources: s, jobs: game.activeJobs, partsMultiplier: game.production?.partsMultiplier,
    partsCapacity: Number(game.caps?.parts) - Number(game.escrow?.parts ?? 0),
  };
  const echoGoal = echo && 'cost' in echo ? echo : parallelGoal;
  const echoBatch = echoGoal && echoGoal.partsToProduce > 0 && echoGoal.cost.parts
    ? alloyPlan(workshop, echoGoal.cost.parts)?.order : null;
  const storyBatch = storyGoal?.cost.parts
    ? alloyPlan(workshop, storyGoal.cost.parts)?.order : null;
  const usedCells = (game.buildings ?? []).length + (game.decor ?? []).length;
  const hasFoundry = (game.buildings ?? []).some((building: any) => building.type === 'foundry');
  const editingMap = Boolean(lineActive || placementType || decorPlacementType || moveBuildingId || moveDecorId);
  const suggestedLocation = activeSite ? `${activeSite.x + 1}:${activeSite.y + 1}` : undefined;
  const totalCells = Number(game.gridSize ?? 6) ** 2;
  const queue = constructionQueue(game.buildings ?? [], Boolean(s.premium));
  const earnings = creditSource(game.buildings ?? []);
  const plannedBuilding = placementType ? game.catalog?.find((item: any) => item.type === placementType) : null;
  const plannedDecor = decorPlacementType ? game.decorCatalog?.find((item: any) => item.type === decorPlacementType) : null;
  const placementCost = plannedBuilding?.baseBuildCost ?? (plannedDecor ? { credits: Number(plannedDecor.credits) } : null);
  const placementBudget = goalBudget({ cost: placementCost ?? {}, resources: s, caps: game.caps, escrow: game.escrow });
  const queueBlocked = Boolean(placementType && queue.full);
  const placementBlocked = !movingFoundry && (!placementCost || queueBlocked || Object.keys(placementBudget.missing).length > 0);
  const plannedName = plannedBuilding?.name ?? plannedDecor?.name ?? (movingFoundry ? 'Литейный цех' : '');
  const plannedDuration = plannedBuilding ? buildTimeSec(plannedBuilding.type, 1, Boolean(s.premium)) : 0;
  const tutorialReward = game.tutorial?.current?.conditionMet && !game.tutorial?.completed && game.tutorial.step > 0
    && (tab !== 'city' || subsections.city !== 'map') ? game.tutorial.current : null;
  const dockActions = tab === 'city' && subsections.city === 'map' && !editingMap ? cityActionItems({ ...game, comfort }) : [];
  const readyRewards = Object.values(readyMissionCounts).reduce((sum, count) => sum + count, 0);

  return (
    <main className="app colonyApp" data-tutorial-reward={tutorialReward ? true : undefined} data-section={tab} data-city-motion={media.motionActive ? 'on' : 'off'} onClickCapture={(event) => {
      if (event.target instanceof Element && event.target.closest('button,summary,a,[role="button"]')) {
        primeColonyAudioFromGesture();
        playColonySound('tap');
      }
    }}>
      <SectionAtmosphere section={tab} />
      {!game.profile?.profile_completed_at && <ColonyWelcome colonyName={profileName} onNameChange={setProfileName} bio={profileBio} onBioChange={setProfileBio} busy={busy} onSubmit={async () => {
        try { await api('/api/profile/update', { colonyName: profileName, bio: profileBio }); }
        catch (error) { setMessage(''); throw error; }
      }} />}
      <MechanicsHelp topic={helpTopic} onTopicChange={setHelpTopic} onClose={() => setHelpTopic(null)} onNavigate={navigateGuide} />
      <div className={`header ${tab === 'city' ? 'cityHeader' : 'sectionHeader'}`}>
        <div className="brandGroup"><div className="brandMark" aria-hidden="true">{tab === 'city' ? <BuildingArt type="hq" /> : <GameIcon name={tab === 'build' ? 'research' : tab === 'missions' ? 'missions' : tab === 'social' ? 'social' : tab} size={26} />}</div><div>
          <h1 className="brand">{tab === 'city' ? game.profile?.colony_name || 'Моя колония' : SECTION_TITLES[tab]}</h1>
          {tab === 'city' && <div className="level">База ур. {s.hq_level} · занято {usedCells}/{totalCells} клеток</div>}
        </div></div>
        <button type="button" className="headerHelp" aria-label="Как играть" aria-haspopup="dialog" onClick={() => setHelpTopic(sectionHelp(tab, subsections[tab]))}>
          <GameIcon name="help" size={23} />
        </button>
      </div>

      {tab === 'city' && <details className="resourceOverview">
        <ResourceSummary state={s} caps={game.caps} escrow={game.escrow} />
        <ResourceBar state={s} caps={game.caps} escrow={game.escrow} scienceRate={Number(game.scienceRate ?? 0)} onHelp={() => setHelpTopic('resources')} /></details>}
      {(tab === 'build' || tab === 'market') && <div className="sectionResources" aria-label="Ресурсы для этого раздела"><span>В наличии</span>{(tab === 'build' ? ['ore', 'energy', 'parts', 'credits', 'science'] : ['ore', 'energy', 'parts', 'credits']).map(resource => <GameAmount key={resource} resource={resource}>{n(s[resource])}</GameAmount>)}</div>}

      {connectionError && <div className="notice error connectionNotice" role="status"><span>{connectionError}</span><button className="miniButton" disabled={busy} onClick={() => refresh()}>Обновить</button>{botLink && connectionError.includes('Сессия Telegram') && <a href={botLink}>Открыть из бота</a>}</div>}
      {shareFallbackLink && <label className="shareFallback">Ссылка приглашения<input readOnly value={shareFallbackLink} onFocus={event => event.target.select()} /></label>}

      {message && <div role="status" className={`notice ${message.toLowerCase().includes('ошиб') || message.toLowerCase().includes('не хватает') || message.toLowerCase().includes('занята') ? 'error' : ''}`}>{message}</div>}

      <SectionTabs key={tab} label={`Подразделы: ${SECTION_TITLES[tab]}`}
        items={SUBSECTIONS[tab].filter(item => item.key !== 'admin' || game.admin).map(item => ({ ...item, locked: tab === 'build' && item.key === 'expeditions' && expeditionsLocked, badge: tab === 'city' && item.key === 'events' && game.colonyEvents?.active ? 1 : tab === 'social' && item.key === 'inbox' ? Number(game.inbox?.unread ?? 0) : tab === 'social' && item.key === 'friends' ? Number(game.referralProgram?.pendingCount ?? 0) : tab === 'missions' ? readyMissionCounts[item.key as keyof typeof readyMissionCounts] : undefined }))}
        value={subsections[tab]} onChange={openSubsection} />

      {shift.report && !editingMap && <ShiftReport report={shift.report} onDismiss={shift.dismiss}
        onEcho={echo && (shift.report.completedBuildings.includes('research_lab') || shift.report.completedResearch.includes('signal_analysis'))
          ? () => navigateGuide('echo') : undefined}
        onShift={chapter?.phase === 'open' && shift.report.completedBuildings.some(type => ['hq', 'habitat', 'mine', 'deep_mine'].includes(type))
          ? () => navigateGuide('firstShift') : undefined}
        onView={tab === 'city' && subsections.city === 'map' ? undefined : () => {
          openSection('city'); showSectionFromGuide('city', 'map');
        }}
        onProduction={() => navigateGuide('production')} />}

      {tab === 'city' && subsections.city === 'map' && !editingMap && <ColonyGuide key={planOwner} journalRef={journalRef} tutorial={game.tutorial} buildings={game.buildings ?? []} research={game.research} plannedResearchKey={plannedResearchKey} busy={busy}
        focus={activeGuideFocus} onFocusChange={chooseGuideFocus} onPlanChange={chooseResearchTarget} colonyName={game.profile?.colony_name}
        development={{ resources: s, oreRate: productionResourceRates?.ore, scienceRate: game.scienceRate,
              ...flightProgress, marketEnabled: game.flags?.market, labBatch, storyBatch,
              questCredits: story?.expenses || flightProgress.needsLogistics ? questCreditOffers(game, Date.now()) : undefined, offlineCapHours: game.offlineCapHours,
              caps: game.caps, escrow: game.escrow, jobs: game.activeJobs ?? [],
              supplyGoal: game.supplyProjects?.available ? selectedSupply : null, allSupplied: supplyProjects.length > 0 && supplyProjects.every(p => p.completed),
              firstShift: chapter && !chapter.finale ? chapter.phase : undefined,
              supplyUnlocked: game.supplyProjects?.unlocked }}
        onAction={navigateGuide} onRefresh={() => { void refresh(); }}
        onClaim={async () => { try { await api('/api/game/tutorial/claim'); } catch (error) { setMessage(''); throw error; } }} />}

      {tab === 'city' && subsections.city === 'map' && !editingMap &&
        <><MinuteJournal hasAddress={hasAddress} journalRef={stationRef} key={'minute:' + planOwner} game={game} busy={busy} onAction={navigateGuide} />
          {hasAddress && <AddressJournal journalRef={addressRef} key={'address:' + planOwner}
            game={game} busy={busy} onAction={navigateGuide} onShift={chapter ? () => navigateGuide('firstShift') : undefined} />}
        </>}
      {tab === 'city' && subsections.city === 'map' && chapter && <div hidden={editingMap}>
          <FirstShift game={game} key={'first-shift:' + planOwner} story={chapter} busy={busy}
            line={defaultLine ? defaultLine.plan?.cost === 0 ? 'ready' : 'available' : undefined}
            journalRef={firstShiftRef} onAction={navigateGuide} onRefresh={() => { void refresh(); }}
            onPlan={game.supplyProjects?.unlocked && !cargo.cargoDraft
              ? () => compareTarget(upgradeTarget(chapter.hq.id, 4)) : undefined}
            onPrepare={type => {
              if (earnings.action === 'contracts') comparison.onSelectTarget('build:' + type);
              navigateGuide(earnings.action);
            }}
            onBuild={type => beginPlacement(type, true)} />
          {echo && <EchoJournal key={'echo:' + planOwner} journalRef={echoRef} plan={echo} busy={busy}
            solved={alignment.solved} onSolve={alignment.solve} order={echoBatch} parallel={parallelGoal}
            onAction={navigateGuide} onRefresh={() => { void refresh(); }}
            queueFull={queue.full} freeCells={totalCells - usedCells} earnings={earnings}
            onWorkshop={(id, order) => {
              if (order) navigateGuide('planned_production', order);
              else navigateGuide('production');
              setWorkshopTarget({ owner: planOwner, id, echo: true });
            }} />}
      </div>}

      {tab === 'city' && <>
        {subsections.city === 'map' && <div data-section-panel="city-map">
<section className="card cityCard" ref={cityMapRef}>
          <h2 className="gameSrOnly">Карта города</h2>
          {!editingMap && <div className="cityMapTools">
            <button type="button" className="miniButton" aria-label={`Комфорт ${comfort.score} из 100. Открыть декор`} onClick={() => openSubsection('decor')}>
              <GameIcon name="comfort" size={17} />Комфорт {comfort.score}/100<GameIcon name="arrow" size={14} />{!hasFoundry && 'Декор'}
            </button>
            {hasFoundry && <button type="button" className="miniButton" aria-pressed={productionNetworkVisible} onClick={() => setProductionNetworkVisible(value => !value)}>
              <GameIcon name="network" size={17} />{productionNetworkVisible ? 'Скрыть связи' : 'Связи цехов'}
            </button>}
            {defaultLine && <button type="button" className="miniButton blueLineEntry" disabled={busy} onClick={() => navigateGuide('blueLine')}>
              <BlueLineMark />Синяя линия<GameIcon name="arrow" size={14} />
            </button>}
          </div>}
          {editingMap && !lineActive && <div className="mapModeBar">
            <div className="mapModeItem">
              {placementType ? <BuildingArt type={placementType} /> : decorPlacementType ? <DecorArt type={decorPlacementType} /> : <GameIcon name="move" size={22} />}
              <div><strong>{plannedName || 'Перемещение'}</strong>
                <span>{site ? `Клетка ${site.x + 1}:${site.y + 1}` : checkingSite ? 'Выбери место на карте' : 'Выбери новое место · бесплатно'}</span>
              </div>
            </div>
            <button type="button" className="miniButton" disabled={busy} onClick={cancelMapAction}>Отмена</button>
          </div>}
          {checkingSite && !site && <div className="placementEstimate">
            {movingFoundry ? 'Перенос бесплатный' : placementCost ? costDisplay(placementCost) : 'Обнови данные колонии'}
            {plannedDuration > 0 && <span><GameIcon name="clock" size={15} />{durationText(plannedDuration)}</span>}
            {plannedDecor && <span>Комфорт +{comfortPlacementGain(game.decor ?? [], decorPlacementType!)}</span>}
            {!movingFoundry && <small>Оплата после подтверждения</small>}
          </div>}
          {!editingMap && <div ref={mapFeedbackRef}>
            {constructionNotice('map')}
            {constructionFeedback?.target === 'map' && constructionFeedback.error && usedCells >= totalCells && <div className="buildNudge">
              {game.decor?.length > 0 && <button type="button" className="miniButton" onClick={() => navigateGuide('decor')}>К декору</button>}
              {Number(s.hq_level) < 5 && <button type="button" className="miniButton" onClick={() => navigateGuide('upgrade_hq')}>Открыть базу</button>}
            </div>}
          </div>}
          <BlueLinePlanner key={'line:' + planOwner} game={game} busy={busy} story={!!chapter?.finale}
            start={lineActive ? lineOrigin.start : null} onClose={cancelMapAction} onAction={navigateGuide}
            onRefresh={refresh} onConfirm={async plan => {
              const data = await api('/api/game/decor/route', plan);
              return data.result;
            }}>
          {blueLine => <CityGrid
            blueLine={blueLine}
            buildings={game.buildings ?? []}
            decor={game.decor ?? []}
            catalog={game.catalog ?? []}
            decorCatalog={game.decorCatalog ?? []}
            gridSize={Number(game.gridSize ?? 6)}
            selectedId={selectedBuildingId}
            selectedDecorId={selectedDecorId}
            decorFocus={decorMapFocus?.owner === planOwner ? decorMapFocus : null}
            onDecorFocused={(requestId, found) => {
              if (decorMapFocusVersion.current !== requestId || settingsOwner.current !== decorMapFocus?.owner) return;
              setDecorMapFocus(null);
              if (!found) setConstructionFeedback({ target: 'map', text: 'Объект больше не виден на карте. Обнови данные колонии.', error: true });
            }}
            placementMode={!!placementType}
            decorPlacementMode={!!decorPlacementType}
            moveMode={!!moveBuildingId || !!moveDecorId}
            planningType={placementType ?? (game.buildings ?? []).find((building: any) => building.id === moveBuildingId)?.type}
            movingBuildingId={moveBuildingId ?? undefined}
            productionNetwork={hasFoundry && productionNetworkVisible && !editingMap}
            production={{ jobs: game.activeJobs, currentParts: s.parts, partsCapacity: game.caps?.parts == null ? undefined : Math.max(0, Number(game.caps.parts) - Number(game.escrow?.parts ?? 0)) }}
            onFoundryQueue={id => navigateGuide(`queue:${id}`)}
            planningDecorType={decorPlacementType ?? undefined}
            planningCell={site}
            theme={equippedTheme}
            weather={equippedWeather}
            buildingSkin={equippedBuildingSkin}
            frame={equippedFrame}
            effect={equippedEffect}
            badge={equippedBadge}
            onCell={handleCityCell}
          />}
          </BlueLinePlanner>
          {site && <div className="placementConfirmation" ref={placementRef} tabIndex={-1}
            data-foundry-site-preview={planningFoundry || undefined} aria-label="Подтверждение места">
            <div className="placementLocation"><strong>{plannedName} · {site.x + 1}:{site.y + 1}</strong>
              {plannedDuration > 0 && <span><GameIcon name="clock" size={15} />{durationText(plannedDuration)}</span>}
              {plannedDecor && <span>Комфорт +{comfortPlacementGain(game.decor ?? [], decorPlacementType!)}</span>}
            </div>
            {sitePreview && <FoundryLinksCard preview={sitePreview} title="Соседство цеха"
              caption={movingFoundry ? 'Оплаченные заказы сохранятся.' : 'Экономия на одном цикле стандартного сплава.'} />}
            <div className="placementPrice">{movingFoundry ? 'Перенос бесплатный' : placementCost ? <>Спишется {costDisplay(placementCost)}</> : 'Не удалось получить цену'}</div>
            {placementType === 'mine' && !placementBlocked && <MinePayback game={game} />}
            {needsLab && !placementBlocked && !movingFoundry && placementType !== 'research_lab' && placementCost &&
              <LabSpendingNotice resources={s} cost={placementCost} plan={labBudget} />}
            <div className="placementActions">
              <button type="button" className="action" disabled={busy || placementBlocked} onClick={() => void confirmMapSite()}>
                {movingFoundry ? 'Переместить сюда' : decorPlacementType ? 'Разместить здесь' : 'Построить здесь'}
              </button>
              <button type="button" className="miniButton" disabled={busy} onClick={changeSite}>Другое место</button>
            </div>
          </div>}
          {editingMap && !lineActive && <div className="mapFeedback" ref={mapFeedbackRef}>
            {constructionNotice('map')}
            {checkingSite && !movingFoundry && <>
              <ResourceShortage cost={placementCost} resources={s} />
              {queueBlocked && <p role="status">Все места в очереди заняты ({queue.count}/{queue.limit}).</p>}
              {(queueBlocked || !placementCost) && <button type="button" className="miniButton" disabled={busy} onClick={() => void refresh()}>Обновить</button>}
              {canCompare && placementType && !decorPlacementType && Object.keys(placementBudget.missing).length > 0 &&
                <button type="button" className="miniButton" disabled={busy} onClick={() => compareTarget('build:' + placementType)}>Сравнить проекты</button>}
              {placementBudget.missing.credits && <button type="button" className="miniButton" disabled={busy} onClick={() => navigateGuide(earnings.action)}>{earnings.label}</button>}
              {placementBudget.missing.ore && <button type="button" className="miniButton" disabled={busy} onClick={() => navigateGuide('building:mine')}>К шахте</button>}
              {placementBudget.missing.parts && <button type="button" className="miniButton" disabled={busy} onClick={() => navigateGuide('production')}>К цехам</button>}
            </>}
          </div>}
          {!editingMap && <CityActionDock items={dockActions} busy={busy}
            onAction={action => action === 'share' ? shareCity() : navigateGuide(dockActions.find(item => item.key === action)?.action ?? action)} />}
        </section>

        <CityActionSheet open={inspectorOpen && !!(activeSite || selectedBuilding || selectedDecor)}
          title={activeSite ? 'Что разместить?' : 'Действия на карте'}
          eyebrow={activeSite ? `Клетка ${suggestedLocation} · Что разместить?` : undefined}
          onClose={() => { setInspectorOpen(false); setMapSite(null); }}>
        {activeSite && !editingMap && <div className="siteCatalogActions">
          <button type="button" className="action" disabled={busy} onClick={() => openSiteCatalog('build')}><GameIcon name="build" size={19} />Постройки<GameIcon name="arrow" size={17} /></button>
          <button type="button" className="action secondary" disabled={busy} onClick={() => openSiteCatalog('decor')}><GameIcon name="decor" size={19} />Декор<GameIcon name="arrow" size={17} /></button>
        </div>}
        {selectedBuilding && <section className="card buildingInspector">
          {(() => {
            const cfg = game.catalog.find((x: any) => x.type === selectedBuilding.type);
            const upgradeContext = { buildings: game.buildings ?? [], completedResearch: game.research?.completed ?? [], premium: Boolean(s.premium) };
            const upgradePreview = buildingUpgradePreview(selectedBuilding, upgradeContext);
            const hourlyProduction = buildingHourlyProduction(selectedBuilding, upgradeContext);
            const linksPreview = foundryLinksPreview(selectedBuilding, game.buildings ?? []);
            const upgrade = selectedBuilding.status === 'active' ? selectedBuilding.nextUpgrade : null;
            const upgradeNeeds = goalBudget({ cost: upgrade?.cost ?? {}, resources: s, caps: game.caps, escrow: game.escrow });
            const upgradeBlocked = queue.full || Object.keys(upgradeNeeds.missing).length > 0;
            const hasWarehouse = (game.buildings ?? []).some((building: any) => building.type === 'warehouse');
            return <>
              <div className="inspectorHead"><div className="inspectorEmoji"><BuildingArt type={selectedBuilding.type} /></div><div><h2>{cfg?.name ?? selectedBuilding.type}</h2><p>Уровень {selectedBuilding.level} · клетка {Number(selectedBuilding.x) + 1}:{Number(selectedBuilding.y) + 1}</p></div></div>
              <div className="inspectorStats">
                <div><span>Статус</span><b>{selectedBuilding.status === 'active' ? 'Работает' : `${selectedBuilding.status === 'upgrading' ? 'Улучшается' : 'Строится'} → ур. ${selectedBuilding.target_level}`}</b></div>
                {!upgradePreview && <div><span>Производство</span><b>{selectedBuilding.status !== 'active' && (selectedBuilding.production || selectedBuilding.type === 'research_lab') ? 'Возобновится после работ' : productionText(hourlyProduction, selectedBuilding.type)}</b></div>}
              </div>
              {BUILDING_SHORTCUTS[selectedBuilding.type] && <button type="button" className="action inspectorShortcut" disabled={busy || selectedBuilding.status !== 'active'} onClick={() => {
                const id = selectedBuilding.id;
                navigateGuide(BUILDING_SHORTCUTS[selectedBuilding.type].action);
                if (selectedBuilding.type === 'foundry') setSelectedBuildingId(id);
              }}><GameIcon name={BUILDING_SHORTCUTS[selectedBuilding.type].icon} size={18} /> {BUILDING_SHORTCUTS[selectedBuilding.type].label}</button>}
              <ConstructionStatus building={selectedBuilding} busy={busy} onRefresh={() => { void refresh(); }} />
              {linksPreview && <FoundryLinksCard preview={linksPreview} caption="Стандартный сплав · обычный режим · 1 цикл. Выбор откроет этот вариант в производстве без запуска." disabled={busy} onChooseLink={link => chooseProductionLink(selectedBuilding.id, link)} />}
              <BuildingUpgradePreview preview={upgradePreview} />
              {upgrade && <>
                <div className="upgradeBox">
                  <span>Стоимость улучшения</span><b>{costDisplay(upgrade.cost)}</b>
                  {Number(upgrade.timeSec) > 0 && <small className="inspectorUpgradeTime"><GameIcon name="clock" size={14} />{durationText(upgrade.timeSec)}</small>}
                </div>
                {needsLab && !upgradeBlocked && <LabSpendingNotice resources={s} cost={upgrade.cost} plan={labBudget} />}
                <ResourceShortage cost={upgrade.cost} resources={s} />
                {upgradeNeeds.storageLimits.length > 0 ? <div className="buildNudge">
                  <span>Нужна дополнительная вместимость {costDisplay(upgradeNeeds.capacityMissing)}</span>
                  {upgradeNeeds.storageLimits.some(limit => limit.required > limit.capacity) && <button type="button" className="miniButton" onClick={() => navigateGuide(hasWarehouse ? 'building:warehouse' : 'warehouse')}>{hasWarehouse ? 'Открыть склад' : 'Найти склад'}</button>}
                  {upgradeNeeds.storageLimits.some(limit => limit.reserved > 0) && <button type="button" className="miniButton" onClick={() => navigateGuide('sales')}>Мои продажи</button>}
                </div> : upgradeBlocked && <div className="buildNudge">
                  {canCompare && <button type="button" className="miniButton" disabled={busy}
                    onClick={() => compareTarget(upgradeTarget(selectedBuilding.id, upgrade.level))}>Сравнить проекты</button>}
                  {upgradeNeeds.missing.parts && <button type="button" className="miniButton" onClick={() => navigateGuide('production')}>К цехам</button>}
                  {upgradeNeeds.missing.credits && <button type="button" className="miniButton" onClick={() => navigateGuide(earnings.action)}>{earnings.label}</button>}
                  {upgradeNeeds.missing.ore && selectedBuilding.type !== 'mine' && <button type="button" className="miniButton" onClick={() => navigateGuide('building:mine')}>К шахте</button>}
                </div>}
                {queue.full && <div className="buildNudge" role="status">Очередь заполнена ({queue.count}/{queue.limit})
                  <button type="button" className="miniButton" disabled={busy} onClick={() => void refresh()}>Обновить</button>
                </div>}
              </>}
              {selectedBuilding.status === 'active' && <>
                {!upgrade && <p className="finePrint">Достигнут максимальный уровень.</p>}
                <div className="inspectorActions">
                  {upgrade && <button type="button" className="action" disabled={busy || upgradeBlocked} onClick={() => constructionAction(`upgrade:${selectedBuilding.id}`, '/api/game/building/upgrade', { buildingId: selectedBuilding.id }, 'Улучшение запущено')}>
                    <GameIcon name="upgrade" size={17} /> Улучшить до ур. {upgrade.level}
                  </button>}
                  <button type="button" className="action secondary" disabled={busy || usedCells >= totalCells} onClick={() => beginMove(selectedBuilding)}>
                    <GameIcon name="move" size={17} /> Переместить
                  </button>
                </div>
                {usedCells >= totalCells && <p className="finePrint">Для переноса нужна свободная клетка.</p>}
              </>}
              {constructionNotice(`upgrade:${selectedBuilding.id}`)}
              {echo && selectedBuilding.type === 'research_lab' && <button className="miniButton" type="button" disabled={busy}
                data-return-echo="lab" onClick={() => navigateGuide('echo')}>К записи Лиды<GameIcon name="arrow" size={14} /></button>}
              {(cfg?.description || selectedBuilding.type === 'hq') && <details className="gameDetails" key={selectedBuilding.id}>
                <summary>{selectedBuilding.type === 'hq' ? 'Уровни базы' : 'О здании'}</summary>
                {cfg?.description && <p>{cfg.description}</p>}
                {selectedBuilding.type === 'hq' && <p>На уровне 2 доступен исследовательский центр. На уровне 3 появятся новые здания и карта 7×7, на уровне 5 карта расширится до 8×8.</p>}
              </details>}
            </>;
          })()}
        </section>}

        {selectedDecor && <DecorInspector key={selectedDecor.id} decor={selectedDecor}
          catalogItem={(game.decorCatalog ?? []).find((item: any) => item.type === selectedDecor.type)}
          allDecor={game.decor ?? []} open={inspectorOpen} busy={busy} freeCells={Math.max(0, totalCells - usedCells)} onMove={() => beginDecorMove(selectedDecor)}
          onRemove={async () => {
            try {
              const data = await api('/api/game/decor/remove', { decorId: selectedDecor.id });
              setInspectorOpen(false); setSelectedDecorId(null);
              setConstructionFeedback({ target: 'map', text: `Декор демонтирован · возврат кредитов: ${n(data.result?.refund)}`, error: false });
            } catch (error) { setMessage(''); throw error; }
          }} />}
        </CityActionSheet>
        </div>}
        <div data-section-panel="city-production" hidden={subsections.city !== 'production'}>
<div ref={productionPanelRef}><ProductionPanel
          buildings={game.buildings ?? []}
          jobs={game.activeJobs ?? []}
          resources={s}
          partsCapacity={Math.max(0, Number(game.caps?.parts ?? 800) - Number(game.escrow?.parts ?? 0))}
          partsMultiplier={Number(game.production?.partsMultiplier ?? 1)}
          resourceRates={productionResourceRates}
          unlockedRecipes={game.production?.unlockedRecipes ?? ['standard_alloy']}
          recipesEnabled={game.production?.recipesEnabled}
          contractGoal={workshopOffer ? { requiredParts: Number(workshopOffer.amount), credits: Number(workshopOffer.credit_reward),
            deadline: Date.parse(workshopOffer.expires_at) } : undefined}
          onContracts={preparingContract ? () => navigateGuide('contracts') : undefined}
          supplyGoal={!preparingContract && selectedSupply && game.supplyProjects?.available && (game.supplyProjects?.unlocked || selectedSupply.started) ? {
            projectKey: selectedSupply.id, name: selectedSupply.name,
            stageName: selectedSupply.stages[selectedSupply.stageIndex]?.name ?? 'Проект завершён',
            requiredParts: selectedSupply.remaining.parts, ready: selectedSupply.ready, completed: selectedSupply.completed,
          } : undefined}
          onSupplyProjects={() => navigateGuide('supplies')}
          onSales={Number(game.escrow?.parts) > 0 ? () => navigateGuide('sales') : undefined}
          goalFocus={directGoal ? 'research' : activeGuideFocus}
          storyGoal={directGoal ? { name: directGoal.name, cost: directGoal.cost,
            kind: directGoal.kind === 'research' ? 'research' : 'building' } : storyGoal}
          onStoryGoal={() => echoWorkshop ? navigateGuide('echo') : directGoal ? navigateGuide('supply_picker') : openSubsection('map')}
          returnToPlan={!!directGoal}
          onLabGoal={needsLab
            ? () => openSubsection('map') : undefined}
          selectedRecipe={requestedProductionRecipe}
          requestedLink={requestedProductionLink}
          queueFocus={tab === 'city' && subsections.city === 'production' && requestedProductionQueue?.owner === planOwner ? requestedProductionQueue : null}
          onQueueFocused={(requestId, found) => {
            if (productionQueueVersion.current !== requestId || settingsOwner.current !== planOwner) return;
            setRequestedProductionQueue(current => current?.requestId === requestId && current.owner === planOwner ? null : current);
            if (!found && settingsOwner.current === planOwner) setConstructionFeedback({ target: 'production:queue', text: 'Цех больше не доступен. Обнови данные колонии.', error: true });
          }}
          busy={busy}
          selectedBuildingId={selectedBuildingId}
          onFoundryChange={id => { clearProductionQueueFocus(); setSelectedBuildingId(id); }}
          onChangeSelection={() => { clearProductionQueueFocus(); setConstructionFeedback(null); }}
          onStart={startProduction}
          onResearch={(key) => navigateGuide(`research:${key}`)}
          onRefresh={() => { void refresh(); }}
          onBuild={() => beginPlacement('foundry')}
          onSelectBuilding={(id) => { clearProductionQueueFocus(); setSelectedBuildingId(id); setSelectedDecorId(null); setConstructionFeedback(null); showSection('city', 'map'); setInspectorOpen(true); guideNavigationPending.current = 'map'; setGuideNavigationVersion(version => version + 1); }}
          feedback={constructionFeedback?.target.startsWith('production:') && (constructionFeedback.error ||
            (game.activeJobs ?? []).some((job: any) => constructionFeedback.target === `production:${job.building_id}`))
            ? constructionNotice(constructionFeedback.target) : undefined}
        /></div>
        </div>
        {subsections.city === 'contracts' && <div data-section-panel="city-contracts">
<div ref={contractsRef}>
        <SectionTabs label="Поставки колонии" value={supplyView} items={[
          { key: 'contracts', label: 'Контракты', icon: 'contracts' },
          { key: 'projects', label: 'Проекты', icon: 'build', badge: supplyProjects.filter(project => project.ready).length },
        ]} onChange={key => setSupplyView(key as 'projects' | 'contracts')} />
        <div hidden={supplyView !== 'projects'}><SupplyProjectsPanel key={planOwner}
          state={game.supplyProjects} resources={s} queuedParts={(game.activeJobs ?? []).reduce((total: number, job: any) => total + Number(job.parts_reward), 0)} ownerKey={planOwner} selectedProjectKey={cargo.cargoDraft?.projectKey ?? selectedSupply?.id ?? ''}
          onSelectProject={key => { cargo.cancel(); chooseSupplyProject(key); }} busy={busy}
          game={game} cargoDraft={cargo.cargoDraft} onReturnToCargo={() => { cargo.resume(); navigateGuide('expeditions'); }}
          {...comparison} targets={game.supplyProjects?.unlocked ? comparison.targets : undefined} onOpenTarget={openSupplyTarget}
          onContracts={() => navigateGuide('contracts')}
          onAddress={hasAddress ? () => navigateGuide('address') : undefined}
          onJournal={stationStory ? () => navigateGuide('station') : undefined}
          onAction={async body => {
            if (body.action === 'claim' && !cargo.cargoDraft && selectedSupply && !selectedSupplyKey) chooseSupplyProject(selectedSupply.id);
            try { return await api('/api/game/supply-projects', body); } catch (error) { setMessage(''); throw error; }
          }}
          onBuildLogistics={() => beginPlacement('logistics')}
          onUpgradeHq={() => navigateGuide('upgrade_hq')}
          onProduction={(order, direct) => {
            if (!direct) chooseGuideFocus('supplies');
            navigateGuide('planned_production', order);
            if (direct && comparison.targetId) setWorkshopTarget({ owner: planOwner, id: comparison.targetId });
          }} onRefresh={() => { void refresh(); }}
          researchGoal={researchScienceGoal} onResearch={key => navigateGuide(key ? `research:${key}` : 'research')}
          onOpenCollection={game.offlineDemo ? undefined : () => { openSection('shop'); showSection('shop', 'collection'); }}
        /></div>
        <div hidden={supplyView !== 'contracts'}><ContractsPanel key={planOwner}
          {...comparison} targets={tradeGoals} game={game} onOpenTarget={openSupplyTarget}
          onPlan={game.supplyProjects?.unlocked ? () => navigateGuide('supply_picker') : undefined}
          onMarket={!game.offlineDemo && !marketLocked && game.flags?.market !== false
            ? () => { openSection('market'); showSection('market', 'buy'); } : undefined}
          onPrepare={(id, order) => {
            navigateGuide('planned_production', order);
            setWorkshopTarget({ owner: planOwner, id, contract: true });
          }}
          contracts={game.contracts ?? []} info={game.contractsInfo} tutorial={game.tutorial} labBudget={labBudget} storyGoal={story?.contractGoal} flightExpenses={story?.expenses} workshop={workshop} onMap={() => openSubsection('map')}
          buildings={game.buildings ?? []} resources={s} busy={busy}
          onComplete={async (contractId) => {
            try { return await api('/api/game/contracts/complete', { contractId }); }
            catch (error) { setMessage(''); throw error; }
          }}
          onBuild={() => beginPlacement('trade_hub')}
          onOpenMine={() => navigateGuide('building:mine')}
          onProduction={() => navigateGuide('production')}
          onRefresh={() => { void refresh(); }}
        /></div></div>
        </div>}
        {subsections.city === 'events' && <div data-section-panel="city-events">
<div ref={colonyEventsRef}><ColonyEventCard
          key={planOwner}
          playerKey={planOwner}
          eventState={game.colonyEvents}
          resources={s}
          capacities={{
            ore: Math.max(0, Number(game.caps?.ore ?? 0) - Number(game.escrow?.ore ?? 0)),
            energy: Math.max(0, Number(game.caps?.energy ?? 0) - Number(game.escrow?.energy ?? 0)),
            parts: Math.max(0, Number(game.caps?.parts ?? 0) - Number(game.escrow?.parts ?? 0)),
          }}
          completedResearch={game.research?.completed ?? []}
          busy={busy}
          onNavigate={navigateGuide}
          onResolve={async (eventId, choiceId) => {
            try { return await api('/api/game/event/resolve', { eventId, choiceId }); }
            catch (error) { setMessage(''); throw error; }
          }}
          onShowBuilding={(type) => navigateGuide(`building:${type}`)}
          onResearch={(key) => navigateGuide(`research:${key}`)}
          onRefresh={async () => {
            const data = await refresh();
            const refreshedOwner = data?.userId ?? data?.telegramUser?.id;
            return planOwner && data && String(refreshedOwner ?? '') === planOwner
              ? { playerKey: planOwner, eventState: data.colonyEvents } : null;
          }}
        /></div>
        </div>}
        {subsections.city === 'decor' && <div data-section-panel="city-decor">
          <DecorPanel key={planOwner} catalog={game.decorCatalog ?? []} decor={game.decor ?? []}
            hqLevel={Number(s.hq_level)} completedResearch={game.research?.completed ?? []} resources={s} busy={busy}
            freeCells={Math.max(0, totalCells - usedCells)} highestComfort={Number(game.stats?.max_comfort ?? comfort.score)}
            onOpenMap={() => showSection('city', 'map')} onFindOnMap={findPlacedDecor}
            onPlace={beginDecorPlacement} suggestedLocation={suggestedLocation} onResearch={chooseResearchTarget}
            onUpgradeHq={() => navigateGuide('upgrade_hq')} onAchievements={() => openAchievements('comfort')} />
        </div>}
      </>}

      {tab === 'build' && <>
        {subsections.build === 'research' && <div data-section-panel="build-research">
{game.research && <div id="colony-research" ref={researchPanelRef}><ResearchPanel
          research={game.research}
          resources={s}
          hqLevel={Number(s.hq_level)}
          scienceRate={Number(game.scienceRate ?? 0)}
          offlineCapHours={Number(game.offlineCapHours ?? 8)}
          busy={busy}
          focusResearchKey={focusedResearch}
          focusResearchVersion={researchFocusVersion}
          plannedResearchKey={plannedResearchKey}
          productionBuildings={game.buildings ?? []} selectedProductionBuildingId={selectedBuildingId}
          onCompareProjects={canCompare ? key => compareTarget('research:' + key) : undefined}
          scienceSupply={scienceSupply}
          onScienceSupply={projectKey => {
            if (!game.supplyProjects?.available || !currentScienceSupply(supplyProjects.filter(project => project.id === projectKey))) return;
            chooseSupplyProject(projectKey);
            navigateGuide('supplies');
          }}
          onPlanChange={chooseResearchTarget}
          onInspectResearch={(key) => navigateGuide(`research:${key}`)}
          onEcho={echo ? () => navigateGuide('echo') : undefined}
          onUpgradeHq={() => navigateGuide('upgrade_hq')}
          onUpgradeLab={() => navigateGuide('upgrade_lab')}
          onShowProduction={() => navigateGuide('production')}
          onOpenFeature={(feature) => { if (feature === 'decor') { openSection('city'); showSection('city', 'decor'); } else if (feature === 'market') { openSection('market'); showSection('market', 'buy'); } else { openSection('build'); showSection('build', 'expeditions'); } }}
          onProduction={(recipe, buildingId) => {
            const requestedId = buildingId ?? selectedBuildingId;
            const activeFoundries = (game.buildings ?? []).filter((building: any) => building.type === 'foundry' && building.status === 'active');
            const foundry = activeFoundries.find((building: any) => building.id === requestedId) ?? activeFoundries[0];
            if (foundry) setSelectedBuildingId(foundry.id);
            setConstructionFeedback(null); setRequestedProductionLink(null); productionNavigationPending.current = true; setRequestedProductionRecipe(recipe); showSection('city', 'production');
          }}
          onStart={async (researchKey) => {
            try { await api('/api/game/research/start', { researchKey }); }
            catch (error) { setMessage(''); throw error; }
          }}
          onBuildLab={() => beginPlacement('research_lab')}
          onContracts={() => navigateGuide('contracts')} expeditionsUnlocked={!expeditionsLocked}
          onBuild={type => beginPlacement(type)}
          onRefresh={() => { void refresh(); }}
        /></div>}
        </div>}
        {subsections.build === 'buildings' && <div data-section-panel="build-buildings">
<section className="card" id="colony-buildings" ref={buildingCatalogRef}>
          <BuildingCatalog catalog={game.catalog ?? []} buildings={game.buildings ?? []}
            hqLevel={Number(s.hq_level)} resources={s} busy={busy}
            freeCells={Math.max(0, totalCells - usedCells)} onOpenMap={() => navigateGuide('map')}
            onRefresh={() => { void refresh(); }} onProduction={() => navigateGuide('production')}
            category={catalogCategory} onCategoryChange={setCatalogCategory} suggestedLocation={suggestedLocation}
            onBuild={type => beginPlacement(type)} onPlanResearch={chooseResearchTarget}
            onUpgradeHq={() => navigateGuide('upgrade_hq')} />
        </section>
        </div>}
        {subsections.build === 'expeditions' && <div data-section-panel="build-expeditions">
{expeditionsLocked && !artifactExpeditionFocus && !game.expeditions?.runs?.length ? <FeatureUnlock feature="expeditions" busy={busy} onResearch={chooseResearchTarget} /> : <ExpeditionsPanel key={planOwner}
          expeditions={game.expeditions} resources={s} hqLevel={Number(s.hq_level)}
          completedResearch={game.research?.completed} researchGoal={researchScienceGoal}
          featureEnabled={game.flags?.expeditions !== false} busy={busy}
          accessUnlocked={!expeditionsLocked} artifactFocus={artifactExpeditionFocus}
          supplyProjects={game.supplyProjects} selectedSupplyKey={selectedSupply?.id} requestedRun={cargo.requestedRun}
          workshop={workshop} onBatch={order => navigateGuide('planned_production', order)}
          onCargoSupply={plan => { cargo.prepare(plan); navigateGuide('supplies'); }}
          onArtifacts={(artifactId) => {
            navigateGuide('artifacts');
            if (artifactId) {
              navigationToTop.current = false;
              setArtifactCollection({ owner: planOwner, artifactId, requestId: ++artifactCollectionVersion.current });
            }
          }}
          capacities={{
            ore: Math.max(0, Number(game.caps?.ore ?? 0) - Number(game.escrow?.ore ?? 0)),
            energy: Math.max(0, Number(game.caps?.energy ?? 0) - Number(game.escrow?.energy ?? 0)),
            parts: Math.max(0, Number(game.caps?.parts ?? 0) - Number(game.escrow?.parts ?? 0)),
          }}
          onJournal={game.tutorial?.completed && game.research?.completed?.includes('basic_theory') &&
            Number(game.stats?.expeditions_completed ?? 0) <= 1 ? () => navigateGuide('journal') : undefined}
          onStart={async (expeditionKey) => {
            try { return await api('/api/game/expedition/start', { expeditionKey }); }
            catch (error) { setMessage(''); throw error; }
          }}
          onResolve={async (expeditionId, choiceId) => {
            try { return await api('/api/game/expedition/resolve', { expeditionId, choiceId }); }
            catch (error) { setMessage(''); throw error; }
          }}
          onBuild={() => (game.buildings ?? []).some((building: any) => building.type === 'expedition_center') ? navigateGuide('building:expedition_center') : beginPlacement('expedition_center')}
          onUpgradeHq={() => navigateGuide('upgrade_hq')}
          onResearch={(key) => navigateGuide(key ? `research:${key}` : 'research')}
          onRefresh={() => { void refresh(); }}
        />}
        </div>}
        {subsections.build === 'artifacts' && <div data-section-panel="build-artifacts">
<ArtifactsPanel key={planOwner} artifacts={game.expeditions?.artifacts} artifactFocus={artifactCollectionFocus} onExpeditions={() => navigateGuide('expeditions')} onAchievements={() => openAchievements('exploration', 'artifact_4')}
  routeCatalog={game.expeditions?.catalog} accessUnlocked={!expeditionsLocked} featureEnabled={game.flags?.expeditions !== false} onRefresh={() => { void refresh(); }}
  onShowRoute={(routeKey, artifactId) => {
    navigateGuide('expeditions');
    navigationToTop.current = false;
    setArtifactExpedition({ owner: planOwner, routeKey, artifactId, requestId: ++artifactExpeditionVersion.current });
  }} />
        </div>}
      </>}

      {tab === 'market' && <div data-section-panel={`market-${subsections.market}`}>{marketLocked && subsections.market !== 'mine' ? <FeatureUnlock feature="market" busy={busy} onResearch={chooseResearchTarget} /> : <MarketPanel onContracts={() => navigateGuide('contracts')}
        target={tradeTarget} onOpenTarget={openSupplyTarget}
        onPickTarget={game.supplyProjects?.unlocked ? () => navigateGuide('supply_picker')
          : game.contractsInfo?.enabled ? () => navigateGuide('contracts') : undefined}
        key={planOwner} market={game.market} view={subsections.market as 'buy' | 'sell' | 'mine' | 'prices'}
        tradeHub={(game.buildings ?? []).find((building: any) => building.type === 'trade_hub' && building.status === 'active') ?? (game.buildings ?? []).find((building: any) => building.type === 'trade_hub')}
        resources={s} userId={String(game.userId ?? '')} featureEnabled={game.flags?.market !== false} busy={busy}
        capacities={{ ore: Math.max(0, Number(game.caps?.ore ?? 0) - Number(game.escrow?.ore ?? 0)), energy: Math.max(0, Number(game.caps?.energy ?? 0) - Number(game.escrow?.energy ?? 0)), parts: Math.max(0, Number(game.caps?.parts ?? 0) - Number(game.escrow?.parts ?? 0)) }}
        onCreate={async (body) => { try { return await api('/api/market/order/create', body); } catch (error) { setMessage(''); throw error; } }}
        onBuy={async (body) => { try { return await api('/api/market/order/buy', body); } catch (error) { setMessage(''); throw error; } }}
        onCancel={async (orderId) => { try { return await api('/api/market/order/cancel', { orderId }); } catch (error) { setMessage(''); throw error; } }}
        onOwnOrders={() => showSectionFromGuide('market', 'mine')}
        onBuild={() => (game.buildings ?? []).some((building: any) => building.type === 'trade_hub') ? navigateGuide('building:trade_hub') : beginPlacement('trade_hub')} onRefresh={() => { void refresh(); }}
      />}</div>}

      {tab === 'missions' && <>
        {subsections.missions === 'daily' && <div data-section-panel="missions-daily">
          <DailyLoginPanel key={planOwner} dailyLogin={game.dailyLogin} resetsAt={game.questPeriods?.daily?.resetsAt} busy={busy}
            onClaim={async () => { try { return await api('/api/game/daily-login/claim'); } catch (error) { setMessage(''); throw error; } }}
            onRefresh={() => { void refresh(); }} />
          <QuestPanel key={planOwner + ':daily'} period="daily" quests={game.dailyQuests ?? []} catalog={game.dailyQuestCatalog ?? []} resetsAt={game.questPeriods?.daily?.resetsAt} busy={busy}
            achievements={achievementRows} relatedPeriod={{ period: 'weekly', quests: game.weeklyQuests ?? [], catalog: game.weeklyQuestCatalog ?? [], resetsAt: game.questPeriods?.weekly?.resetsAt }}
            onAchievements={key => openAchievements('all', key)} onRelatedPeriod={period => showSectionFromGuide('missions', period)}
            onClaim={async (selection) => { try { const data = await api('/api/game/quests/claim', selection); return data.result; } catch (error) { setMessage(''); throw error; } }}
            onNavigate={navigateGuide} onRefresh={() => { void refresh(); }} />
        </div>}
        {subsections.missions === 'weekly' && <div data-section-panel="missions-weekly">
          <QuestPanel key={planOwner + ':weekly'} period="weekly" quests={game.weeklyQuests ?? []} catalog={game.weeklyQuestCatalog ?? []} resetsAt={game.questPeriods?.weekly?.resetsAt} busy={busy}
            achievements={achievementRows} relatedPeriod={{ period: 'daily', quests: game.dailyQuests ?? [], catalog: game.dailyQuestCatalog ?? [], resetsAt: game.questPeriods?.daily?.resetsAt }}
            onAchievements={key => openAchievements('all', key)} onRelatedPeriod={period => showSectionFromGuide('missions', period)}
            onClaim={async (selection) => { try { const data = await api('/api/game/quests/claim', selection); return data.result; } catch (error) { setMessage(''); throw error; } }}
            onNavigate={navigateGuide} onRefresh={() => { void refresh(); }} />
        </div>}
        {subsections.missions === 'achievements' && <div data-section-panel="missions-achievements">
          <AchievementsPanel key={planOwner} rows={achievementRows} cosmetics={game.shopCosmetics ?? []} busy={busy}
            focusCategory={achievementFocus.owner === planOwner ? achievementFocus.category : 'all'} focusKey={achievementFocus.owner === planOwner ? achievementFocus.key : null} focusRequestId={achievementFocus.owner === planOwner ? achievementFocus.requestId : 0}
            onNavigate={navigateGuide} onRefresh={() => { void refresh(); }}
            onClaim={async (achievementKey) => { try {
              const data = await api('/api/game/achievements/claim', { achievementKey });
              return Array.isArray(data.achievements) && data.achievements.some((row: any) => row.achievement_key === achievementKey && typeof row.claimed_at === 'string' && Number.isFinite(Date.parse(row.claimed_at)));
            } catch (error) { setMessage(''); throw error; } }}
            onOpenCollection={() => { openSection('shop'); showSection('shop', 'collection'); }} />
        </div>}
        {subsections.missions === 'season' && <div data-section-panel="missions-season">
          <SeasonPanel key={planOwner + ':' + (game.season?.id ?? 'none')} season={game.season} busy={busy}
            cosmetics={game.shopCosmetics ?? []} onAction={navigateGuide}
            questPeriods={{ daily: { quests: game.dailyQuests ?? [], catalog: game.dailyQuestCatalog ?? [], resetsAt: game.questPeriods?.daily?.resetsAt }, weekly: { quests: game.weeklyQuests ?? [], catalog: game.weeklyQuestCatalog ?? [], resetsAt: game.questPeriods?.weekly?.resetsAt } }}
            onClaim={async (selection) => { try { const data = await api('/api/season/claim', selection); return data.result; } catch (error) { setMessage(''); throw error; } }}
            onNavigate={(nextTab, section) => { openSection(nextTab); showSection(nextTab, section); }}
            onRefresh={() => { void refresh(); }} />
        </div>}
      </>}

      {tab === 'shop' && <div data-section-panel={`shop-${subsections.shop}`}><CosmeticsShop key={planOwner} view={subsections.shop as 'offers' | 'collection'}
        cosmetics={game.cosmetics ?? []} shopCosmetics={game.shopCosmetics ?? []}
        busy={busy || invoiceOpen} starsEnabled={game.flags?.stars_shop !== false}
        awaitingProducts={awaitingProducts}
        premium={!!s.premium} premiumUntil={s.premium_until} crystals={Number(s.crystals ?? 0)}
        crystalCheckRequired={crystalPurchaseChecks.has(planOwner)}
        onBuy={buyStars}
        onOpenCollection={() => showSectionFromGuide('shop', 'collection')}
        onOpenMap={() => { openSection('city'); showSection('city', 'map'); }}
        onOpenDecor={() => { openSection('city'); showSection('city', 'decor'); }}
        onAchievements={() => openAchievements()}
        onEquip={async (cosmeticId, equipped = true) => {
          try { await api('/api/shop/equip', { cosmeticId, equipped }); }
          catch (error) { setMessage(''); throw error; }
        }}
        onPremiumCrystals={async () => {
          const owner = planOwner;
          if (settingsOwner.current !== owner) throw new Error('Профиль изменился. Открой магазин заново.');
          if (crystalPurchaseChecksRef.current.has(owner)) throw new Error('Сначала обнови данные и проверь результат предыдущей покупки.');
          try { await api('/api/shop/premium-crystals'); }
          catch (error) { requireCrystalCheck(owner, true); setMessage(''); throw error; }
        }}
        onRefresh={async () => {
          const owner = planOwner;
          try {
            if (settingsOwner.current !== owner) throw new Error('Профиль изменился. Открой магазин заново.');
            await api('/api/session');
            if (settingsOwner.current !== owner) throw new Error('Профиль изменился. Открой магазин заново.');
            requireCrystalCheck(owner, false);
          } catch (error) { setMessage(''); throw error; }
        }}
        onRecover={async () => {
          const owner = planOwner;
          try {
            const receipt = await recoverShopPurchases({
              recover: () => api('/api/payments/recover'),
              refresh: () => api('/api/session'),
              isCurrentOwner: () => settingsOwner.current === owner,
            });
            if (receipt.stateUpdated && settingsOwner.current === owner) requireCrystalCheck(owner, false);
            setMessage('');
            return receipt;
          }
          catch (error) { setMessage(''); throw error; }
        }}
      /></div>}
      {tab === 'social' && <>
        {subsections.social === 'profile' && <div data-section-panel="social-profile">
          <ColonyProfilePanel key={planOwner} colonyName={game.profile?.colony_name || 'Твоя колония'} bio={game.profile?.profile_bio || ''}
            draft={{ colonyName: profileDraftSource.current?.owner === planOwner ? profileName : game.profile?.colony_name || 'Твоя колония', bio: profileDraftSource.current?.owner === planOwner ? profileBio : game.profile?.profile_bio || '' }}
            onDraftChange={draft => { setProfileName(draft.colonyName); setProfileBio(draft.bio); }}
            cosmetics={game.cosmetics ?? []} hqLevel={Number(s.hq_level)} cityScore={Number(s.city_score)} premium={!!s.premium} busy={busy}
            onSave={async draft => {
              try {
                const data = await api('/api/profile/update', draft);
                if (settingsOwner.current === planOwner && data.ok === true && typeof data.profile?.colony_name === 'string'
                  && (data.profile.profile_bio === null || typeof data.profile.profile_bio === 'string')) {
                  setProfileName(data.profile.colony_name); setProfileBio(data.profile.profile_bio ?? '');
                }
                return data;
              } catch (error) { setMessage(''); throw error; }
            }}
            onOpenCollection={() => { openSection('shop'); showSection('shop', 'collection'); }} />
        </div>}
        {subsections.social === 'alliance' && <div data-section-panel="social-alliance">
          <AlliancePanel key={planOwner} alliance={game.alliance} cooperation={game.alliance?.cooperation} resources={s} hqLevel={Number(s.hq_level)} userId={game.userId} busy={busy} enabled={game.flags?.alliances !== false} initialCode={allianceCode}
            dailyResetsAt={game.questPeriods?.daily?.resetsAt}
            onPersonalResearch={() => navigateGuide('research')} onOpenRating={() => navigateGuide('rating')}
            onShare={shareAlliance} onViewCity={viewCity} onRefresh={() => { void refresh(); }} onNavigate={navigateGuide}
            onDirectorySearch={async (query, page) => { try { return (await api('/api/alliance/directory', { query, page })).directory; } catch (error) { setMessage(''); throw error; } }}
            onAction={async (path, body) => { try { return await api(path, body); } catch (error) { setMessage(''); throw error; } }} />
        </div>}
        {subsections.social === 'rating' && <div data-section-panel="social-rating">
          <AllianceCompetitionPanel key={planOwner} state={game.alliance?.competition} cosmetics={game.shopCosmetics ?? []} currentAllianceId={game.alliance?.membership ? game.alliance?.alliance?.id : null} onOpenAlliance={() => navigateGuide('alliance')} onOpenSeason={() => navigateGuide('season')} onOpenCollection={() => { openSection('shop'); showSection('shop', 'collection'); }} busy={busy} onRefresh={() => { void refresh(); }} onClaim={async periodId => { try { return await api('/api/alliance/competition/claim', { periodId }); } catch (error) { setMessage(''); throw error; } }} />
          <details className="card"><summary>История Первого сигнала · без призового зачёта</summary>
            <h2><GameIcon name="trophy" />Рейтинг I сезона</h2>
            <p className="finePrint">Это история развития, без призов за место. SP — очки личного сезона за действия в колонии. AP — исторический зачёт альянса: взносы в мегапроект и четверть суммы SP его нынешних участников, с округлением вниз.</p>
            <p className="finePrint">Рейтинг города показывает развитие базы, престиж — успехи альянса. Эти показатели не заменяют очки недельной лиги: в ней учитываются только оплаченные смены совместной добычи.</p>
            <div className="leaderboardColumns"><div><h3>Игроки</h3>{(game.alliance?.playerLeaderboard ?? []).slice(0, 10).map((p: any, i: number) => <div className="leaderRow" key={p.user_id}><span>{i + 1}</span><b>{p.colony_name || 'Колонист'}</b><em>{n(p.points)} SP · <span className="interfaceIconLabel"><GameIcon name="city" size={12} title="Рейтинг города" />{n(p.city_score)}</span></em></div>)}</div><div><h3>Альянсы</h3>{(game.alliance?.allianceLeaderboard ?? []).slice(0, 10).map((a: any, i: number) => <div className="leaderRow" key={a.id}><span>{i + 1}</span><b>{a.name}</b><em>{n(a.points)} AP · <span className="interfaceIconLabel"><GameIcon name="star" size={12} title="Престиж альянса" />{n(a.prestige)}</span></em></div>)}</div></div>
            <button type="button" className="miniButton" onClick={() => navigateGuide('season')}>Награды за SP сезона<GameIcon name="arrow" size={13} /></button>
          </details>
        </div>}
        {subsections.social === 'friends' && <div data-section-panel="social-friends">
          <ReferralsPanel key={planOwner} program={game.referralProgram} busy={busy} inviteLink={botAppLink(process.env.NEXT_PUBLIC_BOT_USERNAME, playerStartParam('ref', game.userId))} betaRequired={game.access?.betaRequired} onShare={shareReferral} onViewCity={viewCity} onAchievements={() => openAchievements('friends')} onUpgradeHq={() => navigateGuide('upgrade_hq')} onRefresh={() => { void refresh(); }} onClaim={async () => { try { const data = await api('/api/referrals/claim'); return data.result; } catch (error) { setMessage(''); throw error; } }} />
        {viewedCity && <section className="card publicCity" ref={publicCityRef}><div className="cardTitleRow"><div><ColonyIdentity name={viewedCity.colony_name || 'Колония'} cosmetics={(viewedCity.cosmetics ?? []).map((item: any) => ({ ...item, equipped: true }))} /><p>Центр ур. {viewedCity.hq_level} · Рейтинг города {n(viewedCity.city_score)} · Комфорт {n(viewedCity.comfort?.score ?? calculateComfort(viewedCity.decor ?? []).score)}/100{viewedCity.premium ? ' · Premium' : ''}</p></div><button className="miniButton" onClick={()=>setViewedCity(null)}>Закрыть</button></div>
          {(viewedCity.cosmetics?.length ?? 0) > 0 && <div className="chips">{viewedCity.cosmetics.map((c:any)=><span key={c.cosmetic_id}>{c.name}</span>)}</div>}
          <CityGrid
            buildings={viewedCity.buildings ?? []}
            decor={viewedCity.decor ?? []}
            catalog={game.catalog ?? []}
            decorCatalog={game.decorCatalog ?? []}
            gridSize={Number(viewedCity.gridSize ?? 6)}
            theme={viewedCity.cosmetics?.find((c:any)=>c.category==='theme')?.cosmetic_id ?? ''}
            weather={viewedCity.cosmetics?.find((c:any)=>c.category==='weather')?.cosmetic_id ?? ''}
            buildingSkin={viewedCity.cosmetics?.find((c:any)=>c.category==='building_skin')?.cosmetic_id ?? ''}
            frame={viewedCity.cosmetics?.find((c:any)=>c.category==='frame')?.cosmetic_id ?? ''}
            effect={viewedCity.cosmetics?.find((c:any)=>c.category==='effect')?.cosmetic_id ?? ''}
            badge={viewedCity.cosmetics?.find((c:any)=>c.category==='badge')?.cosmetic_id ?? ''}
            compact
          />
        </section>}
        </div>}
        {subsections.social === 'inbox' && <div data-section-panel="social-inbox">
          <InboxPanel key={planOwner} initialInbox={game.inbox} busy={busy}
            onLoadPage={async (query) => { try { const data = await api('/api/inbox/list', query); return data.inboxPage; } catch (error) { setMessage(''); throw error; } }}
            onRead={async (ids) => { try { const data = await api('/api/inbox/read', { ids }); return data.inbox ?? data.inboxCounts; } catch (error) { setMessage(''); throw error; } }} />
        </div>}
        {subsections.social === 'settings' && <div data-section-panel="social-settings">
        <ColonyGuideEntry onOpen={() => setHelpTopic('resources')} />
        <AudioSettings />
        <NotificationSettings key={planOwner + ':notifications'} preferences={game.notifications} available={game.flags?.notifications !== false} busy={busy}
          onChange={async enabled => {
            try {
              const data = await api('/api/settings/notifications', { enabled });
              setGame((old: any) => String(old?.userId ?? old?.telegramUser?.id ?? '') === planOwner ? { ...old, notifications: data.notifications } : old);
              return data.notifications;
            } catch (error) { setMessage(''); throw error; }
          }} onRefresh={() => { void refresh(); }} />
        <FeedbackPanel key={planOwner + ':feedback'} category={feedbackCategory} message={feedbackMessage} onCategoryChange={setFeedbackCategory} onMessageChange={setFeedbackMessage} busy={busy}
          onSend={async body => {
            try {
              const data = await api('/api/feedback', { ...body, context: { tab, version: game?.version } });
              if (settingsOwner.current === planOwner && data.ok === true && typeof data.id === 'string' && data.id) {
                setFeedbackMessage(current => current === body.message ? '' : current);
              }
              return data;
            } catch (error) { setMessage(''); throw error; }
          }}
          onOpenInbox={() => showSection('social', 'inbox')} />
        <section className="card"><SupportContact key={planOwner + ':support'} authenticated isAdmin={Boolean(game.admin)} /></section>
        </div>}
      </>}

      {tab==='social' && subsections.social === 'admin' && game.admin && <section className="card adminCard" data-section-panel="social-admin">
        <div className="cardTitleRow"><div><h2><GameIcon name="settings" />Закрытый тест · Admin</h2><p>Только агрегированные метрики и сигналы подозрительной активности. Автобанов нет.</p></div><button className="miniButton" disabled={busy} onClick={loadAdminDashboard}>Обновить</button></div>
        {!adminDashboard ? <button className="action secondary" disabled={busy} onClick={loadAdminDashboard}>Загрузить метрики</button> : <>
          <div className="socialStats"><div><b>{n(adminDashboard.users?.total)}</b><span>игроков</span></div><div><b>{n(adminDashboard.users?.active_24h)}</b><span>активны 24ч</span></div><div><b>{n(adminDashboard.users?.new_24h)}</b><span>новых 24ч</span></div></div>
          <div className="socialStats"><div><b><GameIcon name="star" size={15} /> {n(adminDashboard.monetization?.stars_7d)}</b><span>Stars 7д</span></div><div><b>{n(adminDashboard.market?.trades_24h)}</b><span>сделок 24ч</span></div><div><b><GameAmount resource="credits">{n(adminDashboard.market?.fee_sink_24h)}</GameAmount></b><span>списано комиссий</span></div></div>
          <div className="socialStats"><div><b>{n(adminDashboard.errors?.errors_24h)}</b><span>ошибок 24ч</span></div><div><b>{n(adminDashboard.errors?.client_errors_24h)}</b><span>client errors</span></div><div><b>{(adminDashboard.featureFlags??[]).filter((f:any)=>f.enabled).length}</b><span>flags включено</span></div></div>
          <div className="stack"><b>Feature flags</b>{(adminDashboard.featureFlags??[]).map((f:any)=><div className="rowCard" key={f.flag_key}><div><strong>{f.flag_key}</strong><small>{f.description} · rollout {f.rollout_percent}%</small></div><button className="miniButton" disabled={busy} onClick={()=>api('/api/admin/feature-flag',{key:f.flag_key,enabled:!f.enabled,rolloutPercent:f.rollout_percent}).then(()=>loadAdminDashboard()).catch(()=>{})}>{f.enabled?'ON':'OFF'}</button></div>)}</div>
          <div className="stack adminOps"><b>Доступ и обслуживание</b>{(adminDashboard.systemSettings??[]).map((x:any)=><div className="rowCard" key={x.setting_key}><div><strong>{x.setting_key}</strong><small>{x.value?.enabled?'включено':'выключено'}</small></div><button className="miniButton" disabled={busy} onClick={()=>api('/api/admin/system-setting',{key:x.setting_key,enabled:!x.value?.enabled,message:x.value?.message}).then(()=>loadAdminDashboard()).catch(()=>{})}>{x.value?.enabled?'ON':'OFF'}</button></div>)}<div className="rowCard"><div><strong>Beta-коды</strong><small>доступов {n(adminDashboard.beta?.access_count)} · активных кодов {n(adminDashboard.beta?.active_codes)}</small></div><button className="miniButton" disabled={busy} onClick={()=>api('/api/admin/beta-code',{maxUses:25,expiresDays:30,label:'phone-beta'}).then((d:any)=>{setAdminGeneratedCode(d.code);setMessage('Beta-код создан')}).catch(()=>{})}>+ код ×25</button></div>{adminGeneratedCode&&<div className="generatedCode"><b>{adminGeneratedCode}</b><small>Показывается только сейчас — скопируй и отправь тестерам.</small></div>}</div>
          {(adminDashboard.feedback?.length??0)>0&&<div className="stack"><b>Последняя обратная связь</b>{adminDashboard.feedback.slice(0,10).map((f:any)=><div className="rowCard" key={f.id}><div><strong>{f.category} · {f.colony_name||f.username||f.telegram_id}</strong><small>{f.message}</small></div></div>)}</div>}
          <p>D1-когорта: {n(adminDashboard.d1?.returned_next_day)}/{n(adminDashboard.d1?.cohort)} · медиана City Score {n(adminDashboard.economy?.median_city_score)}.</p>
          <div className="stack"><b>Воронка обучения</b>{(adminDashboard.tutorial??[]).map((x:any)=><div className="rowCard" key={x.tutorial_step}><div><strong>Шаг {x.tutorial_step}</strong><small>{x.users} игроков</small></div></div>)}</div>
          {(adminDashboard.suspicious?.length??0)>0&&<div className="stack"><b><GameIcon name="info" size={16} className="interfaceActionIcon" />Высокая активность за час</b>{adminDashboard.suspicious.map((x:any)=><div className="rowCard" key={x.telegram_id}><div><strong>{x.username||x.first_name||x.telegram_id}</strong><small>{x.signal}: {x.value} — только сигнал для ручной проверки</small></div></div>)}</div>}
        </>}
      </section>}

      {tab === 'city' && game.flags?.closed_beta_banner && <details className="betaBanner compactBeta"><summary><GameIcon name="research" size={14} />Тестовая версия · {APP_VERSION}</summary><span>Баланс и механики ещё меняются. Прогресс тестовой версии может корректироваться перед публичным запуском.</span></details>}

      <nav className="tabs" aria-label="Разделы колонии">
        {tutorialReward && <button type="button" className="tutorialReturn" onClick={() => openMainTab('city')}>
          <span><GameIcon name="gift" size={19} />Шаг {game.tutorial.step + 1} выполнен</span>
          <strong>К награде<GameIcon name="arrow" size={16} /></strong>
        </button>}
        {([
          { key: 'city', icon: 'city' }, { key: 'build', icon: 'research' }, { key: 'market', icon: 'market' },
          { key: 'missions', icon: 'missions' }, { key: 'shop', icon: 'shop' }, { key: 'social', icon: 'social' },
        ] as const).map(item => {
          const label = SECTION_TITLES[item.key];
          const badge = item.key === 'missions' ? readyRewards : item.key === 'social' ? Number(game.inbox?.unread ?? 0) : 0;
          const locked = item.key === 'market' && marketLocked;
          return <button type="button" key={item.key} className={`tab ${tab === item.key ? 'active' : ''}`}
            aria-current={tab === item.key ? 'page' : undefined}
            aria-label={locked ? 'Рынок. Открывается исследованием' : badge > 0
              ? `${label}. ${item.key === 'missions' ? 'Готовых наград' : 'Непрочитанных сообщений'} — ${badge}` : undefined}
            onClick={() => openMainTab(item.key)}>
            <span className="navigationIcon" aria-hidden="true">
              <GameIcon name={item.icon} size={22} />
              {locked && <span className="navigationLock"><GameIcon name="lock" size={10} /></span>}
              {badge > 0 && <span className="navigationBadge">{badge > 99 ? '99+' : badge}</span>}
            </span>
            <span>{label}</span>
          </button>;
        })}
      </nav>
    </main>
  );
}
