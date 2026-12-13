import { BUILDINGS, HQ_UPGRADES, cityGridSize } from '@/lib/game/config';
import { upgradeCost, storageCaps, passiveRate, upgradeTimeSec, buildTimeSec } from '@/lib/game/economy';
import { constructionQueue } from '@/lib/game/construction';
import { cityScore } from '@/lib/game/city-score';
import { RESEARCH_TREE, researchByKey, sciencePerHour, productionMultipliers, offlineCapHours } from '@/lib/game/research';
import { calculateResearchIncomeSegments } from '@/lib/game/research-income';
import { buildReturnReport, RETURN_REPORT_MIN_SECONDS } from '@/lib/game/return-report';
import { colonyUnlocks } from '@/lib/game/unlocks';
import { TUTORIAL_STEPS, tutorialConditionMet } from '@/lib/game/tutorial';
import { quoteFoundry, availableFoundryLinks, availableFoundryRecipes, foundryQueueCapacity, collectableFoundryJobs } from '@/lib/game/foundry';
import { DECOR_CATALOG, decorByType, decorRequirements } from '@/lib/game/decor';
import { confirmBlueLine } from '@/lib/game/blue-line';
import { ARTIFACTS, EXPEDITION_EVENTS, artifactByRoll, expeditionByKey, expeditionSlots } from '@/lib/game/expeditions';
import { quoteExpeditionSettlement } from '@/lib/game/expedition-quote';
import {
  SUPPLY_PROJECTS, SUPPLY_PROJECT_REQUIRED_HQ, SUPPLY_PROJECT_RESOURCES,
  parseSupplyProjectRequest, remainingSupplyRequirements,
} from '@/lib/game/supply-projects';

const PASSIVE_RESOURCES = ['ore', 'energy', 'credits', 'science'];
const CONTRACT_PERIOD = 6 * 3600 * 1000;
// Do not sell unlocks for features that have no implementation in this session.
const availableResearch = RESEARCH_TREE.filter(item =>
  (item.branch !== 'exploration' || ['expedition_protocols', 'signal_analysis'].includes(item.key))
  && item.unlockFeature !== 'market' && item.key !== 'archive_network');
const survey = expeditionByKey('local_survey');

// The introductory survey always finds a probe, so the player can practise a choice.
// Later launches use the normal distribution. Loot is fixed at launch, hidden until return.
function surveyOutcome(first, completed) {
  const { reward } = survey;
  const draw = ([low, high]) => first ? Math.floor((low + high) / 2) : low + Math.floor(Math.random() * (high - low + 1));
  const events = Object.keys(EXPEDITION_EVENTS);
  return {
    baseReward: {
      ore: draw(reward.ore), credits: draw(reward.credits),
      science: Math.floor(draw(reward.science) * productionMultipliers(completed).expeditionScience),
      crystals: !first && Math.random() < reward.crystalsChance ? draw(reward.crystals) : 0,
    },
    baseArtifactId: !first && Math.random() < survey.artifactChance ? artifactByRoll(survey.key, Math.floor(Math.random() * 1000)) : null,
    eventKey: first ? 'ancient_probe' : Math.random() < survey.eventChance ? events[Math.floor(Math.random() * events.length)] : null,
  };
}

function guard(ok, message = 'Проверь выбранное действие.') {
  if (!ok) throw new Error(message);
}

function capacities(warehouseLevels, multiplier) {
  const limits = storageCaps(warehouseLevels);
  for (const key of Object.keys(limits)) limits[key] = Math.floor(limits[key] * multiplier);
  return limits;
}

function researchCatalog(game, completed) {
  const labs = game.buildings.filter(b => b.type === 'research_lab').sort((a, b) => b.level - a.level);
  const activeLabs = labs.filter(b => b.status === 'active');
  const best = activeLabs[0] ?? labs[0];
  const { active } = game.research;
  const enabled = activeLabs.length > 0;
  game.scienceRate = sciencePerHour(activeLabs.map(b => b.level), completed);
  game.research = {
    enabled, active, completed: [...completed], labLevel: best?.level ?? 0, labStatus: best?.status ?? 'missing',
    catalog: availableResearch.map(item => ({
      ...item,
      unlockedByHq: game.state.hq_level >= item.unlockHq,
      unlockedByLab: enabled && best.level >= item.labLevel,
      prereqsMet: item.prereqs.every(key => completed.has(key)),
      status: completed.has(item.key) ? 'completed' : active?.research_key === item.key ? 'researching' : 'locked',
    })),
  };
}

function supplyProgress(definition, stageIndex, delivered = { ore: 0, energy: 0, parts: 0 }, completedAt = null) {
  const completed = stageIndex === definition.stages.length;
  const remaining = completed ? { ore: 0, energy: 0, parts: 0 }
    : remainingSupplyRequirements(definition.stages[stageIndex].requirements, delivered);
  return {
    stageIndex, delivered, remaining, completed, completedAt,
    ready: !completed && SUPPLY_PROJECT_RESOURCES.every(resource => remaining[resource] === 0),
    started: stageIndex > 0 || SUPPLY_PROJECT_RESOURCES.some(resource => delivered[resource] > 0),
  };
}

function supplyCatalog(game) {
  const centers = game.buildings.filter(b => b.type === 'logistics');
  const center = centers.find(b => b.status === 'active') ?? centers.find(b => b.status === 'upgrading') ?? centers[0];
  const lockReason = game.state.hq_level < SUPPLY_PROJECT_REQUIRED_HQ ? 'hq' : center?.status !== 'active' ? 'logistics' : null;
  game.supplyProjects = {
    available: true, requiredHq: SUPPLY_PROJECT_REQUIRED_HQ, unlocked: lockReason === null, lockReason,
    logistics: center ? { status: center.status, completesAt: center.completes_at ?? null } : null,
    projects: game.supplyProjects?.projects ?? SUPPLY_PROJECTS.map(item => ({ ...structuredClone(item), ...supplyProgress(item, 0) })),
  };
}

// One isolated session. Only game rules, no imports from the server, Telegram or persistence.
export function createTutorialDemo(time = Date.now()) {
  let now = time;
  let serial = 0;
  const stamp = (delta = 0) => new Date(now + 1000 * delta).toISOString();
  const subscribers = new Set();
  const receipts = new Map();
  const contractReceipts = new Map();
  const supplyReceipts = new Map();
  const flights = new Map();
  const fractional = { ore: 0, energy: 0, credits: 0, science: 0 };
  const id = (prefix, items) => items.some(x => x.id === prefix) ? prefix + '-' + (++serial) : prefix;
  const startingBuildings = [['hq', 2, 2], ['mine', 0, 2], ['solar', 4, 2], ['warehouse', 2, 4]];
  let game = {
    userId: 'qa', telegramUser: { id: 11001 }, returnReport: null, offlineDemo: true,
    state: {
      user_id: 'qa', ore: 1100, energy: 300, parts: 0, credits: 700, crystals: 20,
      science: 0, hq_level: 1, premium: false, tutorial_step: 0,
    },
    stats: {
      foundry_jobs_started: 0, contracts_completed: 0, expeditions_started: 0, expeditions_completed: 0,
      artifacts_found: 0, unique_artifacts_found: 0,
    },
    escrow: { ore: 0, parts: 0, energy: 0 },
    profile: { colony_name: 'Моя колония', profile_bio: '', profile_completed_at: null },
    buildings: startingBuildings.map(([type, x, y]) => ({ type, id: 'Building-' + type, x, y, level: 1, status: 'active' })),
    decor: [], cosmetics: [], activeJobs: [],
    flags: { closed_beta_banner: true, market: false, expeditions: true },
    expeditions: {
      runs: [], recent: [], artifactCatalog: ARTIFACTS,
      artifacts: ARTIFACTS.map(item => ({ ...item, count: 0, first_found_at: null, last_found_at: null })),
    },
    research: { completed: [], active: null },
    contracts: [], contractsInfo: { enabled: false, nextAt: null }, inbox: { messages: [], unread: 0 },
  };

  function cellIsFree(x, y) {
    return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < game.gridSize && y < game.gridSize
      && ![...game.buildings, ...game.decor].some(item => item.x === x && item.y === y);
  }

  function addDecor(type, x, y) {
    game.decor.push({ type, x, y, id: id('Decor-' + type, game.decor) });
  }

  function needsForecastClock() {
    return game.state.hq_level >= 4 || game.supplyProjects.unlocked || game.contractsInfo.enabled;
  }

  function publish() {
    const s = game.state;
    const hq = s.hq_level;
    const completed = new Set(game.research.completed);
    const effects = productionMultipliers(completed);
    game.gridSize = cityGridSize(hq);
    s.city_score = cityScore(game.buildings, hq);
    game.offlineCapHours = offlineCapHours(false, completed);
    game.unlocks = colonyUnlocks(completed);
    const centerLevel = Math.max(0, ...game.buildings.filter(b => b.type === 'expedition_center' && b.status === 'active').map(b => b.level));
    const unlocked = game.unlocks.expeditions.unlocked && hq >= survey.unlockHq && centerLevel > 0;
    game.expeditions = {
      ...game.expeditions, centerLevel, enabled: centerLevel > 0, slots: expeditionSlots(centerLevel, completed),
      activeCount: game.expeditions.runs.length,
      catalog: [{
        ...survey, unlocked, lockReason: unlocked ? null : 'Нужен центр экспедиций',
        ...(game.stats.expeditions_started === 0 && {
          description: 'В первом вылете демо ты встретишь неизвестный зонд. Выбери, что забрать с собой. В следующих вылетах события и находки случайны.',
          eventChance: 1, artifactChance: 0, reward: { ...survey.reward, crystalsChance: 0 },
        }),
      }],
    };
    game.production = {
      partsMultiplier: effects.foundryParts, recipesEnabled: true,
      unlockedRecipes: availableFoundryRecipes(completed).map(recipe => recipe.id),
    };
    const catalog = items => Object.entries(items).map(([type, cfg]) => ({
      type, ...cfg, unlockedByResearch: !cfg.unlockResearch || completed.has(cfg.unlockResearch),
      researchRequirementName: researchByKey(cfg.unlockResearch)?.name ?? null,
    }));
    game.catalog = catalog(BUILDINGS);
    game.decorCatalog = catalog(DECOR_CATALOG);
    for (const b of game.buildings) {
      const level = b.level + 1;
      const duration = upgradeTimeSec(b.type, level);
      const rate = passiveRate(b.type, b.level);
      b.production = rate && { ...rate, perHour: Math.floor(rate.perHour * (effects[rate.resource] ?? 1)) };
      b.nextUpgrade = duration ? {
        level, cost: b.type === 'hq' ? HQ_UPGRADES[level].cost : upgradeCost(b.type, b.level), timeSec: duration,
      } : null;
    }
    researchCatalog(game, completed);
    supplyCatalog(game);
    // Shift forecasts still need this inventory's clock and fractions while both hubs upgrade.
    if (needsForecastClock()) {
      s.last_tick_at = stamp();
      s.passive_carry = { ...fractional };
    } else {
      delete s.last_tick_at;
      delete s.passive_carry;
    }
    const step = s.tutorial_step;
    const done = step >= TUTORIAL_STEPS.length;
    const conditionMet = tutorialConditionMet(step, s, game.buildings, game.stats);
    game.tutorial = {
      step, total: TUTORIAL_STEPS.length, completed: done,
      current: done ? null : { ...TUTORIAL_STEPS[step], conditionMet }, catalog: TUTORIAL_STEPS,
    };
    for (const fn of [...subscribers]) fn();
  }

  function apply(resources, direction = 1, { reward = false } = {}) {
    for (const [key, value] of Object.entries(resources)) {
      if (key === 'cosmeticId') {
        game.cosmetics.push({ cosmetic_id: value, category: 'title' });
        continue;
      }
      if (!value) continue;
      const amount = game.state[key] + direction * value;
      guard(Number.isFinite(amount) && amount >= 0, 'Не хватает ресурсов. Проверь запасы.');
      // Existing stock can exceed the reduced cap during a warehouse upgrade.
      game.state[key] = reward ? amount : Math.min(amount, Math.max(game.state[key], game.caps[key] ?? Infinity));
    }
  }

  function due() {
    const hub = game.buildings.some(b => b.type === 'trade_hub' && b.status === 'active');
    return game.buildings.some(b => b.status !== 'active' && Date.parse(b.completes_at) <= now)
      || (game.research.active && Date.parse(game.research.active.completes_at) <= now)
      || game.expeditions.runs.some(run => run.status === 'active' && Date.parse(run.completes_at) <= now)
      || game.activeJobs.some(j => Date.parse(j.completes_at) <= now && j.parts_reward + game.state.parts <= game.caps.parts)
      || (hub && (!game.contractsInfo.nextAt || Date.parse(game.contractsInfo.nextAt) <= now));
  }

  function settleContracts(hubReadyAt) {
    const hub = game.buildings.some(b => b.type === 'trade_hub' && b.status === 'active');
    game.contractsInfo.enabled = hub;
    if (!hub || Date.parse(game.contractsInfo.nextAt) > now) return;
    // Keep the six-hour cycle anchored at the completion of the first trading hub.
    const previous = game.contractsInfo.nextAt;
    const start = Math.max(previous ? Date.parse(previous) : 0, hubReadyAt ?? 0);
    const expires = start + (Math.floor((now - start) / CONTRACT_PERIOD) + 1) * CONTRACT_PERIOD;
    const batch = previous || expires > start + CONTRACT_PERIOD ? '-' + expires : '';
    const hq = game.state.hq_level;
    game.contractsInfo.nextAt = new Date(expires).toISOString();
    game.contracts = [['ore', 230 + 80 * hq], ['ore', 295 + 80 * hq], ['parts', 40 + 15 * hq]].map(([resource, amount], i) => ({
      id: 'contract-' + i + batch, resource, amount,
      credit_reward: Math.round(amount * (resource === 'ore' ? 2.7 + .12 * hq : 18 + 1.5 * hq)),
      expires_at: game.contractsInfo.nextAt,
    }));
  }

  function settle() {
    const { active, completed } = game.research;
    if (active && Date.parse(active.completes_at) <= now) {
      completed.push(active.research_key);
      game.research.active = null;
    }
    let hubReadyAt;
    for (const b of game.buildings) {
      if (b.status === 'active' || Date.parse(b.completes_at) > now) continue;
      if (b.type === 'trade_hub' && !game.contractsInfo.enabled) {
        hubReadyAt = Math.min(hubReadyAt ?? Infinity, Date.parse(b.completes_at));
      }
      b.status = 'active';
      b.level = b.target_level ?? 1;
      b.target_level = null;
      b.completes_at = null;
      if (b.type === 'hq') game.state.hq_level = b.level;
    }
    const warehouses = game.buildings.filter(b => b.type === 'warehouse' && b.status === 'active');
    game.caps = capacities(warehouses.map(b => b.level), productionMultipliers(new Set(completed)).storage);
    game.activeJobs.sort((a, b) => Date.parse(a.completes_at) - Date.parse(b.completes_at) || a.id.localeCompare(b.id));
    const ready = game.activeJobs.filter(job => Date.parse(job.completes_at) <= now);
    const collected = new Set(collectableFoundryJobs(ready, game.caps.parts - game.state.parts));
    for (const job of collected) apply({ parts: job.parts_reward });
    game.activeJobs = game.activeJobs.filter(job => !collected.has(job));
    for (const run of game.expeditions.runs) {
      if (run.status !== 'active' || Date.parse(run.completes_at) > now) continue;
      const { eventKey, baseReward, baseArtifactId } = flights.get(run.id);
      Object.assign(run, {
        status: eventKey ? 'event' : 'ready', baseReward, baseArtifactId,
        event: eventKey ? EXPEDITION_EVENTS[eventKey] : null,
      });
    }
    settleContracts(hubReadyAt);
  }

  function advance(seconds = 0) {
    guard(Number.isFinite(seconds) && seconds >= 0 && Number.isFinite(new Date(now + seconds * 1000).getTime()));
    const from = now;
    now += 1000 * seconds;
    const { completed, active } = game.research;
    const research = completed.map(key => ({ key, completedAt: null }));
    if (active) research.push({ key: active.research_key, completedAt: active.completes_at });
    // The same timeline as the server. No income before a building opens or a bonus takes effect.
    const segments = calculateResearchIncomeSegments({ from, to: now, premium: false, buildings: game.buildings, research });
    const state = { ...game.state };
    let changed = false;
    for (const segment of segments) {
      const limits = capacities(segment.warehouseLevels, segment.storageMultiplier);
      for (const key of PASSIVE_RESOURCES) {
        const total = fractional[key] + segment[key];
        const whole = Math.floor(total + 1e-9);
        const limit = Math.max(state[key], limits[key] ?? Infinity);
        const amount = Math.min(state[key] + whole, limit);
        fractional[key] = amount >= limit ? 0 : Math.max(0, total - whole);
        changed ||= amount !== state[key];
        state[key] = amount;
      }
    }
    const queueTick = seconds > 0 && needsForecastClock() && game.activeJobs.length > 0;
    if (!changed && !due() && !queueTick && seconds < RETURN_REPORT_MIN_SECONDS) {
      if (seconds > 0) clearReport();
      return;
    }
    const before = game;
    game = structuredClone(before);
    game.state = state;
    settle();
    const blockedParts = game.activeJobs.reduce((total, job) =>
      total + (Date.parse(job.completes_at) <= now ? job.parts_reward : 0), 0);
    game.returnReport = buildReturnReport({
      from, to: now, before: before.state, after: game.state, buildings: before.buildings,
      research: active ? [active] : [], segments, blockedParts,
    });
    publish();
  }

  // A report belongs to one settlement. Reading the same snapshot never repeats it as income.
  function clearReport() {
    if (!game.returnReport) return;
    game = { ...game, returnReport: null };
    for (const fn of [...subscribers]) fn();
  }

  function refresh() {
    advance(0);
    clearReport();
    return game;
  }

  // Keep the guided route viable if the player explores optional spending first.
  function reserve() {
    const s = game.state;
    if (s.hq_level >= 2 || game.buildings.some(b => b.type === 'hq' && b.status === 'upgrading')) return;
    const needs = type => !game.buildings.some(b => b.type === type);
    const unfinished = !game.stats.contracts_completed;
    const needsCycle = !game.stats.foundry_jobs_started;
    const ore = (needs('foundry') ? 180 : 0) + (needs('trade_hub') ? 220 : 0) + (needsCycle ? 100 : 0)
      + (unfinished ? 310 : 0) + (s.tutorial_step <= 4 ? 50 : 400);
    const credits = (needs('foundry') ? 120 : 0) + (needs('trade_hub') ? 180 : 0) + (unfinished ? 0 : 250);
    const expected = s.parts + game.activeJobs.reduce((a, j) => a + j.parts_reward, 0)
      + (needsCycle ? 35 : 0) + (s.tutorial_step <= 2 ? 15 : 0) + (s.tutorial_step <= 4 ? 20 : 0);
    guard(s.ore >= ore && s.credits >= credits && expected >= 50 + (needs('trade_hub') ? 20 : 0),
      'Эти ресурсы нужны для обучения. Сначала выполни задание на карте или выбери меньшую партию.');
  }

  function startResearch(key) {
    const item = researchByKey(key);
    const research = game.research;
    guard(item, 'Исследование не найдено.');
    guard(availableResearch.some(entry => entry.key === key), 'Эта технология доступна в полной версии игры.');
    guard(research.enabled, 'Нужен работающий исследовательский центр.');
    guard(game.state.hq_level >= item.unlockHq, 'Требуется база ур. ' + item.unlockHq + '.');
    guard(research.labLevel >= item.labLevel, 'Требуется исследовательский центр ур. ' + item.labLevel + '.');
    guard(!research.completed.includes(key), 'Исследование уже завершено.');
    guard(!research.active, 'Дождись завершения текущего исследования.');
    guard(item.prereqs.every(required => research.completed.includes(required)), 'Сначала заверши предыдущие исследования ветки.');
    guard(game.state.science >= item.science, 'Нужно ' + item.science + ' науки.');
    apply({ ...item.cost, science: item.science }, -1);
    research.active = { research_key: key, status: 'researching', started_at: stamp(), completes_at: stamp(item.timeSec) };
    return item;
  }

  function launchSurvey(key) {
    const data = game.expeditions;
    guard(key === survey.key, 'В демо доступна только «Локальная разведка».');
    guard(game.unlocks.expeditions.unlocked, 'Сначала изучи «Экспедиционные протоколы».');
    guard(data.catalog[0].unlocked, 'Сначала построй центр экспедиций.');
    guard(data.runs.length < data.slots, 'Все слоты экспедиций заняты.');
    apply(survey.cost, -1);
    const run = {
      id: 'survey-' + (++serial), expedition_key: key, status: 'active',
      started_at: stamp(), completes_at: stamp(survey.durationSec),
    };
    flights.set(run.id, surveyOutcome(game.stats.expeditions_started === 0, new Set(game.research.completed)));
    data.runs.unshift({ ...run, config: survey, baseReward: null, baseArtifactId: null, event: null });
    game.stats.expeditions_started++;
    return run;
  }

  function receiveSurvey(id, choiceId) {
    const data = game.expeditions;
    const outcome = flights.get(id);
    guard(outcome, 'Экспедиция не найдена.');
    if (outcome.result) {
      guard(outcome.result.choiceId === (choiceId ?? null), 'Для этой экспедиции уже выбрано другое решение.');
      return outcome.result;
    }
    const run = data.runs.find(item => item.id === id);
    guard(run && run.status !== 'active', 'Экспедиция ещё не вернулась.');
    const choice = run.event?.choices.find(item => item.id === choiceId);
    if (run.status === 'event') guard(choice, 'Выбери решение для события.');
    else guard(choiceId === undefined, 'Для этой экспедиции не требуется выбор решения.');
    const cost = choice?.cost ?? {};
    const extra = choice?.reward ?? {};
    const quote = quoteExpeditionSettlement(outcome.baseReward, extra, cost, game.state, game.caps);
    guard(!Object.keys(quote.storageShortages).length, 'На складе не хватает места. Освободи место и забери груз позже.');
    guard(quote.canClaim, 'Не хватает ресурсов для выбранного решения.');
    apply(cost, -1);
    apply(quote.reward);
    const finds = [outcome.baseArtifactId, extra.artifactId].filter(Boolean);
    for (const artifactId of finds) {
      const artifact = data.artifacts.find(item => item.id === artifactId);
      if (!artifact.count) game.stats.unique_artifacts_found++;
      game.stats.artifacts_found++;
      artifact.count++;
      artifact.first_found_at ??= stamp();
      artifact.last_found_at = stamp();
    }
    const result = {
      ...quote.reward, cost: { ...cost }, choiceId: choice?.id ?? null,
      artifactId: finds[0] ?? null, extraArtifactId: finds[1] ?? null,
    };
    data.runs = data.runs.filter(item => item.id !== id);
    data.recent.unshift({
      id, expedition_key: survey.key, config: survey, status: 'claimed', reward_claimed: true,
      started_at: run.started_at, completed_at: stamp(), event_key: outcome.eventKey, event_choice: result.choiceId, result,
    });
    data.recent = data.recent.slice(0, 8);
    game.stats.expeditions_completed++;
    flights.set(id, { result });
    return result;
  }

  function supplyAction(request) {
    const { projectKey, definitionVersion, expectedStage } = request;
    const definition = SUPPLY_PROJECTS.find(item => item.id === projectKey);
    const project = game.supplyProjects.projects.find(item => item.id === projectKey);
    guard(!project.completed, 'Этот проект уже завершён. Повторная награда недоступна.');
    guard(definitionVersion === definition.version && expectedStage === project.stageIndex,
      'Условия или этап проекта изменились. Обнови проект перед действием.');
    if (request.action === 'deliver') {
      guard(game.state.hq_level >= SUPPLY_PROJECT_REQUIRED_HQ, 'Для поставок нужен центр колонии ур. ' + SUPPLY_PROJECT_REQUIRED_HQ);
      guard(game.supplyProjects.unlocked, 'Для поставок нужен работающий логистический центр. Прогресс проекта сохранён.');
      guard(!project.ready, 'Все ресурсы этапа доставлены. Сначала получи награду.');
      const { resource, amount } = request;
      const accepted = Math.min(amount, project.remaining[resource]);
      guard(accepted > 0, 'Этот ресурс для этапа уже доставлен. Выбери другой.');
      const shortage = accepted - game.state[resource];
      const unit = resource === 'ore' ? 'руды' : resource === 'energy' ? 'энергии' : 'деталей';
      guard(shortage <= 0, 'Для этой поставки не хватает ' + shortage + ' ' + unit);
      apply({ [resource]: accepted }, -1);
      const delivered = { ...project.delivered, [resource]: project.delivered[resource] + accepted };
      Object.assign(project, supplyProgress(definition, expectedStage, delivered));
      return {
        projectKey, definitionVersion, stageIndex: expectedStage, resource, requested: amount, accepted,
        delivered: { ...delivered }, remaining: { ...project.remaining }, ready: project.ready,
      };
    }

    // An upgrade can pause deliveries, but it never holds up a fully paid reward.
    guard(project.ready, 'Сначала доставь все ресурсы текущего этапа');
    const reward = definition.stages[expectedStage].reward;
    const { cosmeticIds, ...payout } = reward;
    apply(payout, 1, { reward: true });
    for (const cosmeticId of cosmeticIds) apply({ cosmeticId });
    const stageIndex = expectedStage + 1;
    const completed = stageIndex === definition.stages.length;
    Object.assign(project, supplyProgress(definition, stageIndex, undefined, completed ? stamp() : null));
    return { projectKey, definitionVersion, claimedStage: expectedStage, stageIndex, completed, reward: structuredClone(reward) };
  }

  function perform(url, body = {}) {
    const s = game.state;
    const b = game.buildings.find(b => b.id === body.buildingId);
    const checkBuild = () => guard(!constructionQueue(game.buildings, false).full, 'Дождись завершения текущей стройки.');
    const { x, y, type } = body;
    const checkCell = () => guard(cellIsFree(x, y), 'Место занято. Выбери свободную клетку.');
    switch (url) {
      case '/api/profile/update': {
        const clean = value => String(value ?? '').replace(/[\u0000-\u001F\u007F]/g, '').replace(/\s+/g, ' ').trim();
        const name = clean(body.colonyName), bio = clean(body.bio);
        guard(name.length >= 3 && name.length <= 24, 'Введи название от 3 до 24 символов.');
        guard(!/https?:\/\/|t\.me\//i.test(name), 'Убери ссылку из названия.');
        guard(bio.length <= 80, 'Сократи описание до 80 символов.');
        game.profile = { colony_name: name, profile_bio: bio, profile_completed_at: game.profile.profile_completed_at ?? stamp() };
        return;
      }
      case '/api/game/tutorial/claim': {
        const step = s.tutorial_step, item = TUTORIAL_STEPS[step];
        guard(game.profile.profile_completed_at && item && tutorialConditionMet(step, s, game.buildings, game.stats),
          'Сначала выполни задание.');
        // Tutorial grants are guaranteed on the server even when storage is full.
        apply(item.reward, 1, { reward: true });
        s.tutorial_step++;
        if (s.tutorial_step >= TUTORIAL_STEPS.length) s.tutorial_completed_at = stamp();
        return;
      }
      case '/api/game/research/start':
        return startResearch(body.researchKey);
      case '/api/game/expedition/start':
        return launchSurvey(body.expeditionKey);
      case '/api/game/expedition/resolve':
        return receiveSurvey(body.expeditionId, body.choiceId);
      case '/api/game/build': {
        checkCell();
        checkBuild();
        const cfg = BUILDINGS[type];
        guard(Object.hasOwn(BUILDINGS, type) && type !== 'hq' && s.hq_level >= cfg.unlockHq
          && (!cfg.unlockResearch || game.research.completed.includes(cfg.unlockResearch)), 'Это здание пока закрыто.');
        apply(cfg.baseBuildCost, -1);
        const buildingId = id('Building-' + type, game.buildings);
        const seconds = buildTimeSec(type);
        game.buildings.push({
          id: buildingId, x, y, type, level: 0, target_level: 1, status: 'building',
          started_at: stamp(), completes_at: stamp(seconds),
        });
        reserve();
        return { action: 'build', seconds, x, y, buildingId };
      }
      case '/api/game/decor/place': {
        checkCell();
        const cfg = decorByType(type);
        guard(cfg && decorRequirements(cfg, s.hq_level, game.research.completed).unlocked, 'Этот декор пока закрыт.');
        apply({ credits: cfg.credits }, -1);
        addDecor(type, x, y);
        reserve();
        return;
      }
      case '/api/game/decor/route': {
        guard(decorRequirements(DECOR_CATALOG.road, s.hq_level, game.research.completed).unlocked, 'Настил пока закрыт.');
        const plan = confirmBlueLine(game, body);
        apply({ credits: plan.cost }, -1);
        reserve();
        for (const cell of plan.missing) addDecor('road', cell.x, cell.y);
        return { sections: plan.missing.length, cost: plan.cost };
      }
      case '/api/game/decor/remove': {
        const index = game.decor.findIndex(item => item.id === body.decorId);
        guard(index >= 0);
        const [item] = game.decor.splice(index, 1);
        const refund = Math.floor(DECOR_CATALOG[item.type].credits / 2);
        apply({ credits: refund });
        return { refund };
      }
      case '/api/game/decor/move':
      case '/api/game/building/move': {
        checkCell();
        const item = url.includes('decor') ? game.decor.find(x => x.id === body.decorId) : b;
        guard(item && (!item.status || item.status === 'active'), 'Сначала дождись завершения стройки.');
        item.x = x;
        item.y = y;
        return;
      }
      case '/api/game/foundry/start': {
        guard(b?.type === 'foundry' && b.status === 'active', 'Дождись готовности литейного цеха.');
        guard(game.production.unlockedRecipes.includes(body.recipe), 'Сначала изучи этот рецепт.');
        guard(availableFoundryLinks(b, game.buildings).includes(body.link), 'Проверь соседние здания.');
        const jobs = game.activeJobs.filter(j => j.building_id === b.id);
        guard(jobs.length + body.cycles <= foundryQueueCapacity(b.level), 'Уменьши число циклов.');
        const q = quoteFoundry({ ...body, level: b.level, partsMultiplier: game.production.partsMultiplier });
        apply({ ore: q.ore, energy: q.energy }, -1);
        let start = Math.max(now, ...jobs.map(j => Date.parse(j.completes_at)));
        for (let i = 0; i < body.cycles; i++) {
          const end = start + 1000 * q.cycleSeconds;
          game.activeJobs.push({
            id: 'job-' + (++serial), building_id: b.id, recipe_key: body.recipe, mode: body.mode, link: body.link,
            started_at: new Date(start).toISOString(), completes_at: new Date(end).toISOString(), parts_reward: q.cycleParts,
            ore_spent: q.ore / body.cycles, energy_spent: q.energy / body.cycles,
          });
          start = end;
        }
        game.stats.foundry_jobs_started += body.cycles;
        reserve();
        return { buildingId: b.id, jobsStarted: body.cycles, completesAt: new Date(start).toISOString() };
      }
      case '/api/game/contracts/complete': {
        const i = game.contracts.findIndex(item => item.id === body.contractId);
        guard(game.contractsInfo.enabled, 'Для выполнения контракта нужен активный торговый узел.');
        guard(i >= 0 && Date.parse(game.contracts[i].expires_at) > now, 'Контракт больше недоступен.');
        const [item] = game.contracts.splice(i, 1);
        apply({ [item.resource]: item.amount }, -1);
        apply({ credits: item.credit_reward });
        game.stats.contracts_completed++;
        reserve();
        return { contractId: item.id, resource: item.resource, amount: item.amount, credits: item.credit_reward };
      }
      case '/api/game/building/upgrade': {
        checkBuild();
        guard(b?.status === 'active' && b.nextUpgrade, 'Выбери доступное улучшение.');
        const { level, cost, timeSec } = b.nextUpgrade;
        apply(cost, -1);
        Object.assign(b, { status: 'upgrading', target_level: level, started_at: stamp(), completes_at: stamp(timeSec) });
        reserve();
        return { buildingId: b.id, targetLevel: level, seconds: timeSec, cost };
      }
      default: throw new Error('Это действие доступно в полной версии игры.');
    }
  }

  async function api(url, body) {
    const contract = url === '/api/game/contracts/complete' && contractReceipts.get(body?.contractId);
    if (contract) {
      clearReport();
      return { ...game, ok: true, result: { ...contract } };
    }
    const supply = url === '/api/game/supply-projects' ? parseSupplyProjectRequest(body) : null;
    const fingerprint = supply && JSON.stringify(supply);
    const prior = supply && supplyReceipts.get(supply.requestId);
    if (prior) {
      guard(prior.fingerprint === fingerprint, 'Номер поставки уже использован для другого действия');
      clearReport();
      return { ...game, ok: true, result: structuredClone(prior.result) };
    }
    const requestId = url === '/api/game/foundry/start' && body?.requestId;
    if (requestId && receipts.has(requestId)) {
      clearReport();
      return { ...game, ok: true, result: { ...receipts.get(requestId), alreadyStarted: true } };
    }
    const previous = game;
    game = structuredClone(previous);
    game.returnReport = null;
    let result;
    try {
      result = supply ? supplyAction(supply) : perform(url, body);
      settle();
    } catch (error) {
      game = previous;
      throw error;
    }
    if (url === '/api/game/contracts/complete') contractReceipts.set(result.contractId, { ...result });
    if (supply) supplyReceipts.set(supply.requestId, { fingerprint, result: structuredClone(result) });
    publish();
    if (requestId) receipts.set(requestId, result);
    return { ok: true, result, ...game };
  }

  settle();
  publish();
  return { getState: () => game, subscribe(fn) { subscribers.add(fn); return () => subscribers.delete(fn); }, refresh, advance, api };
}
