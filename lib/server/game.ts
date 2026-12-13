import { sql, type Transaction } from './db';
import { assertAccountOpen } from './account-closure';
import { BUILDINGS, HQ_UPGRADES, cityGridSize, type BuildingType } from '@/lib/game/config';
import { ACHIEVEMENTS, DAILY_QUESTS, WEEKLY_QUESTS } from '@/lib/game/progression';
import { upgradeTimeSec, passiveRate, storageCaps, upgradeCost } from '@/lib/game/economy';
import { ensureProgressionRows, recordProgressEvent, unlockAchievements } from '@/lib/server/progression';
import { getMarketState, reconcileExpiredMarketOrders } from '@/lib/server/market';
import { getSeasonState } from '@/lib/server/season';
import { getAllianceState } from '@/lib/server/alliance';
import { cityScore } from '@/lib/game/city-score';
import { DECOR_CATALOG } from '@/lib/game/decor';
import { completedResearchKeys, getResearchState, reconcileResearch } from '@/lib/server/research';
import { getExpeditionState, reconcileExpeditions } from '@/lib/server/expeditions';
import { offlineCapHours, productionMultipliers, researchByKey, sciencePerHour } from '@/lib/game/research';
import { calculateResearchIncomeSegments } from '@/lib/game/research-income';
import { buildReturnReport } from '@/lib/game/return-report';
import { getTutorialStateFromRows } from '@/lib/server/tutorial';
import { getNotificationPreferences } from '@/lib/server/notifications';
import { ensureDailyLogin, getDailyLoginState } from '@/lib/server/daily-login';
import { ensureWelcomeInbox, getInbox } from '@/lib/server/inbox';
import { getFeatureFlags } from '@/lib/server/feature-flags';
import { assertRateLimitTx } from '@/lib/server/rate-limit';
import { BetaAccessError, betaAttemptKey, getAccessState, hasBetaAccess, MaintenanceAccessError, reserveBetaCode } from '@/lib/server/access';
import { accrueIncome } from '@/lib/server/passive-income';
import { availableFoundryRecipes, collectableFoundryJobs } from '@/lib/game/foundry';
import { recipeSchemaReady } from '@/lib/server/production-schema';
import { getColonyEventState } from '@/lib/server/colony-events';
import { calculateComfort } from '@/lib/game/comfort';
import { getColonyUnlocks } from '@/lib/server/feature-access';
import { referralTelegramId, referralUserId, REFERRAL_QUALIFICATION_HQ } from '@/lib/game/referrals';
import { getReferralProgram } from '@/lib/server/referrals';
import { getSupplyProjectsState } from '@/lib/server/supply-projects';

type PlayerIdentity = {
  id: number;
  first_name: string;
  username?: string;
  language_code?: string;
  allows_write_to_pm?: boolean;
};

async function checkEntry(tx: Transaction, telegramId: number) {
  const access = await getAccessState(tx, null, telegramId);
  if (access.blockReason === 'maintenance') throw new MaintenanceAccessError(access, telegramId);
  if (process.env.NODE_ENV !== 'development' || process.env.ACCOUNT_ERASURE_SECRET || process.env.ACCOUNT_CLOSURE_DIR) {
    // This also serializes admission and closure for the same signed identity.
    await assertAccountOpen(tx, telegramId);
  }
  return access;
}

export async function ensurePlayer(tg: PlayerIdentity, startParam?: string) {
  return sql.begin(async tx => {
    const access = await checkEntry(tx, tg.id);
    if (access.blockReason === 'beta_required' && !await hasBetaAccess(tx, tg.id)) {
      throw new BetaAccessError(access, tg.id);
    }
    return initializePlayer(tx, tg, startParam);
  });
}

export async function redeemPlayerBeta(tg: PlayerIdentity, startParam: string | undefined, code: string) {
  return sql.begin(async tx => {
    await checkEntry(tx, tg.id);
    if (await hasBetaAccess(tx, tg.id)) return { alreadyGranted: true };

    const key = betaAttemptKey(tg.id);
    await assertRateLimitTx(tx, key, 10, 600);
    const hash = await reserveBetaCode(tx, code);
    // Commit just the attempt counter on invalid, expired or exhausted invitations.
    if (!hash) return null;

    const userId = await initializePlayer(tx, tg, startParam);
    await tx`INSERT INTO beta_access(user_id,source,invite_code_hash) VALUES(${userId},'code',${hash})`;
    await tx`DELETE FROM api_rate_limits WHERE bucket_key=${key}`;
    return { alreadyGranted: false };
  });
}

async function initializePlayer(tx: Transaction, tg: PlayerIdentity, startParam?: string) {
  const rows = await tx<{ id: string; created_at: Date }[]>`
    INSERT INTO users (telegram_id, username, first_name, language_code)
    VALUES (${tg.id}, ${tg.username ?? null}, ${tg.first_name ?? ''}, ${tg.language_code ?? null})
    ON CONFLICT (telegram_id) DO UPDATE SET
      username = EXCLUDED.username,
      first_name = EXCLUDED.first_name,
      language_code = EXCLUDED.language_code,
      last_seen_at = now()
    RETURNING id, created_at
  `;
  const user = rows[0];
  if (!user) throw new Error('Could not create player');

  // Only signed Telegram user data or a verified service update can grant this.
  if (tg.allows_write_to_pm === true) {
    await tx`UPDATE users SET bot_write_allowed=true WHERE id=${user.id}`;
  }

  // Global per-player protection for all authenticated game API calls.
  await assertRateLimitTx(tx, `global:${user.id}`, 120, 60);

  await tx`
    INSERT INTO game_states (user_id) VALUES (${user.id})
    ON CONFLICT (user_id) DO NOTHING
  `;
  await ensureProgressionRows(tx, user.id);

  const existingBuildings = await tx<{ count: string }[]>`
    SELECT count(*)::text AS count FROM buildings WHERE user_id = ${user.id}
  `;
  if (Number(existingBuildings[0]?.count ?? 0) === 0) {
    await tx`
      INSERT INTO buildings (user_id, type, level, x, y, status)
      VALUES
        (${user.id}, 'hq', 1, 2, 2, 'active'),
        (${user.id}, 'mine', 1, 0, 2, 'active'),
        (${user.id}, 'solar', 1, 4, 2, 'active'),
        (${user.id}, 'warehouse', 1, 2, 4, 'active')
    `;
  }

  const refUserId = referralUserId(startParam, user.id);
  const refTelegramId = referralTelegramId(startParam, tg.id);
  if (refUserId !== null) {
    await tx`
      UPDATE users target
      SET referred_by = ref.id
      FROM users ref
      WHERE target.id = ${user.id}
        AND target.referred_by IS NULL
        AND ref.id = ${refUserId}
        AND target.created_at > now() - interval '15 minutes'
        AND ref.created_at < target.created_at
    `;
  } else if (refTelegramId !== null) {
    await tx`
      UPDATE users target
      SET referred_by = ref.id
      FROM users ref
      WHERE target.id = ${user.id}
        AND target.referred_by IS NULL
        AND ref.telegram_id = ${refTelegramId}
        AND target.created_at > now() - interval '15 minutes'
        AND ref.created_at < target.created_at
    `;
  }
  return user.id;
}

async function ensureNpcContracts(tx: any, userId: string, hqLevel: number, buildings: any[]) {
  const hasTradeHub = buildings.some((b) => b.type === 'trade_hub' && b.status === 'active');
  if (!hasTradeHub) return { contracts: [], info: { enabled: false, nextAt: null } };

  const recentBatch = await tx<{ count: string; next_at: Date | null }[]>`
    SELECT count(*)::text AS count,min(created_at)+interval '6 hours' AS next_at FROM npc_contracts
    WHERE user_id=${userId} AND created_at > now()-interval '6 hours'
  `;

  // Не выдаём бесконечные контракты после каждого выполнения: максимум 3 новых за 6 часов.
  const missing = Math.max(0, 3 - Number(recentBatch[0]?.count ?? 0));
  for (let i = 0; i < missing; i++) {
    const partsContract = (Number(recentBatch[0]?.count ?? 0) + i) % 3 === 2;
    if (partsContract) {
      const amount = 35 + hqLevel * 15 + Math.floor(Math.random() * 20);
      const reward = Math.round(amount * (18 + hqLevel * 1.5));
      await tx`
        INSERT INTO npc_contracts (user_id, resource, amount, credit_reward, expires_at)
        VALUES (${userId}, 'parts', ${amount}, ${reward}, now()+interval '6 hours')
      `;
    } else {
      const amount = 220 + hqLevel * 80 + Math.floor(Math.random() * 100);
      const reward = Math.round(amount * (2.7 + hqLevel * 0.12));
      await tx`
        INSERT INTO npc_contracts (user_id, resource, amount, credit_reward, expires_at)
        VALUES (${userId}, 'ore', ${amount}, ${reward}, now()+interval '6 hours')
      `;
    }
  }

  const contracts = await tx<any[]>`
    SELECT * FROM npc_contracts
    WHERE user_id=${userId} AND completed_at IS NULL AND expires_at > now()
    ORDER BY expires_at ASC
  `;
  return { contracts, info: { enabled: true, nextAt: recentBatch[0]?.next_at ? new Date(recentBatch[0].next_at).toISOString() : null } };
}

async function qualifyReferralIfNeeded(userId: string, hqLevel: number): Promise<boolean> {
  if (hqLevel < REFERRAL_QUALIFICATION_HQ) return false;
  return sql.begin(async (tx) => {
    const [candidate] = await tx<{ referred_by: string }[]>`
      SELECT referred_by FROM users WHERE id=${userId} AND referred_by IS NOT NULL
        AND referred_by<>id AND referral_qualified_at IS NULL
    `;
    if (!candidate) return false;
    // Qualification may award an inviter milestone. Match the market's canonical
    // two-player balance order, after the invitee reconciliation has committed.
    const states = await tx`SELECT user_id FROM game_states WHERE user_id IN (${userId},${candidate.referred_by}) ORDER BY user_id FOR UPDATE`;
    if (states.length !== 2) return false;
    const [hq] = await tx<{ level: number }[]>`SELECT level FROM buildings WHERE user_id=${userId} AND type='hq' LIMIT 1`;
    if (Number(hq?.level ?? 0) < REFERRAL_QUALIFICATION_HQ) return false;
    const rows = await tx<{ referred_by: string }[]>`
      UPDATE users SET referral_qualified_at=now()
      WHERE id=${userId} AND referred_by=${candidate.referred_by} AND referral_qualified_at IS NULL
      RETURNING referred_by
    `;
    if (!rows.length) return false;
    await recordProgressEvent(tx, candidate.referred_by, 'qualified_referral', 1, { referral_user_id: userId });
    return true;
  });
}

export async function reconcilePlayer(userId: string) {
  const game = await sql.begin(async (tx) => {
    await ensureProgressionRows(tx, userId);
    await ensureDailyLogin(tx, userId);
    await ensureWelcomeInbox(tx, userId);
    await reconcileExpiredMarketOrders(tx, userId);
    await reconcileExpeditions(tx, userId);

    // Daily login, market and expedition settlement lock their rows before
    // game_states. Keep that order, then serialize research completion here.
    const stateRows = await tx<any[]>`
      SELECT *, now() AS reconciled_at FROM game_states WHERE user_id = ${userId} FOR UPDATE
    `;
    const state = stateRows[0];
    if (!state) throw new Error('Missing game state');
    const incomeBuildings = await tx<any[]>`
      SELECT type,level,status,target_level,completes_at,created_at FROM buildings WHERE user_id=${userId}
    `;
    const incomeResearch = await tx<any[]>`
      SELECT research_key,status,completes_at,completed_at FROM user_research WHERE user_id=${userId}
    `;
    await reconcileResearch(tx, userId);

    await tx`
      UPDATE buildings
      SET level = COALESCE(target_level, level), status = 'active', target_level = NULL,
          completes_at = NULL, updated_at = now()
      WHERE user_id = ${userId}
        AND status IN ('building','upgrading')
        AND completes_at <= now()
    `;

    const buildings = await tx<any[]>`
      SELECT * FROM buildings WHERE user_id = ${userId} ORDER BY created_at ASC
    `;
    const premium = !!state.premium_until && new Date(state.premium_until) > new Date();
    const researchKeys = await completedResearchKeys(tx, userId);
    const recipesEnabled = await recipeSchemaReady(tx);
    const researchEffects = productionMultipliers(researchKeys);
    const capHours = offlineCapHours(premium, researchKeys);
    const incomeSegments = calculateResearchIncomeSegments({
      buildings: incomeBuildings.map((building) => ({ ...building, level: Number(building.level), target_level: building.target_level == null ? null : Number(building.target_level) })),
      research: incomeResearch.filter((entry) => entry.status === 'completed' || (entry.status === 'researching' && new Date(entry.completes_at) <= new Date(state.reconciled_at)))
        .map((entry) => ({ key: entry.research_key, completedAt: entry.completes_at ?? entry.completed_at ?? null })),
      from: state.last_tick_at,
      to: state.reconciled_at,
      premium,
    });
    const gain = incomeSegments.reduce((sum, segment) => ({
      credits: sum.credits + segment.credits,
      science: sum.science + segment.science,
    }), { credits: 0, science: 0 });
    const labLevels = buildings.filter((b) => b.type === 'research_lab' && b.status === 'active').map((b) => Number(b.level));
    const scienceRate = sciencePerHour(labLevels, researchKeys);
    const whLevels = buildings.filter((b) => b.type === 'warehouse' && b.status === 'active').map((b) => b.level);
    const baseCaps = storageCaps(whLevels);
    const caps = {
      ore: Math.floor(baseCaps.ore * researchEffects.storage),
      energy: Math.floor(baseCaps.energy * researchEffects.storage),
      parts: Math.floor(baseCaps.parts * researchEffects.storage),
    };
    const escrowRows = await tx<any[]>`
      SELECT resource, COALESCE(sum(amount_remaining),0)::bigint AS amount
      FROM market_orders
      WHERE user_id=${userId} AND status='open' AND expires_at > now()
      GROUP BY resource
    `;
    const escrow = { ore: 0, energy: 0, parts: 0 };
    for (const row of escrowRows) {
      const resource = String(row.resource);
      if (resource === 'ore' || resource === 'energy' || resource === 'parts') escrow[resource] = Number(row.amount);
    }
    const liquidCaps = {
      ore: Math.max(0, caps.ore - escrow.ore),
      energy: Math.max(0, caps.energy - escrow.energy),
      parts: Math.max(0, caps.parts - escrow.parts),
    };
    const finishedJobs = await tx<any[]>`
      SELECT id,parts_reward FROM foundry_jobs
      WHERE user_id=${userId} AND claimed_at IS NULL AND completes_at <= now()
      ORDER BY completes_at ASC, id ASC
      FOR UPDATE
    `;
    const collectableJobs = collectableFoundryJobs(finishedJobs, liquidCaps.parts - Number(state.parts));
    const partsFromJobs = collectableJobs.reduce((sum, j) => sum + Number(j.parts_reward), 0);
    if (collectableJobs.length) {
      await tx`UPDATE foundry_jobs SET claimed_at=now() WHERE id IN ${tx(collectableJobs.map((job) => job.id))}`;
    }

    const carry = state.passive_carry ?? {};
    let oreIncome = { amount: Number(state.ore), carry: Number(carry.ore ?? 0) };
    let energyIncome = { amount: Number(state.energy), carry: Number(carry.energy ?? 0) };
    // A warehouse or storage research completed later cannot hold earlier
    // overflow. Existing stock survives a temporary capacity drop on upgrades.
    for (const segment of incomeSegments) {
      const segmentCaps = storageCaps(segment.warehouseLevels);
      const oreCapacity = Math.max(0, Math.floor(segmentCaps.ore * segment.storageMultiplier) - escrow.ore);
      const energyCapacity = Math.max(0, Math.floor(segmentCaps.energy * segment.storageMultiplier) - escrow.energy);
      oreIncome = accrueIncome({ current: oreIncome.amount, carry: oreIncome.carry, gain: segment.ore, capacity: Math.max(oreIncome.amount, oreCapacity) });
      energyIncome = accrueIncome({ current: energyIncome.amount, carry: energyIncome.carry, gain: segment.energy, capacity: Math.max(energyIncome.amount, energyCapacity) });
    }
    const creditIncome = accrueIncome({ current: Number(state.credits), gain: gain.credits, carry: Number(carry.credits ?? 0) });
    const scienceIncome = accrueIncome({ current: Number(state.science ?? 0), gain: gain.science, carry: Number(carry.science ?? 0) });
    const ore = oreIncome.amount;
    const energy = energyIncome.amount;
    const parts = Number(state.parts) + partsFromJobs;
    const credits = creditIncome.amount;
    const science = scienceIncome.amount;
    const hq = buildings.find((b) => b.type === 'hq');
    const hqLevel = Number(hq?.level ?? state.hq_level);
    const score = cityScore(buildings.map((b) => ({ type: b.type, level: Number(b.level), status: b.status })), hqLevel);

    await tx`
      UPDATE game_states SET
        hq_level=${hqLevel}, city_score=${score}, ore=${ore}, energy=${energy}, parts=${parts}, credits=${credits}, science=${science},
        passive_carry=${tx.json({ ore: oreIncome.carry, energy: energyIncome.carry, credits: creditIncome.carry, science: scienceIncome.carry })},
        last_tick_at=GREATEST(last_tick_at, ${state.reconciled_at}), updated_at=now()
      WHERE user_id=${userId}
    `;

    // Keep the result shape stable while a running server sees recipe_key added.
    const activeJobs = await tx<any[]>`
      SELECT id,user_id,building_id,ore_spent,energy_spent,parts_reward,started_at,completes_at,claimed_at,
             COALESCE(to_jsonb(foundry_jobs)->>'recipe_key', 'standard_alloy') AS recipe_key
      FROM foundry_jobs WHERE user_id=${userId} AND claimed_at IS NULL ORDER BY completes_at ASC
    `;
    const contractState = await ensureNpcContracts(tx, userId, hqLevel, buildings);
    const supplyProjects = await getSupplyProjectsState(tx, userId, hqLevel, buildings);
    const [questPeriodDates] = await tx<{ daily_resets_at: Date; weekly_resets_at: Date }[]>`
      SELECT (CURRENT_DATE + 1)::timestamptz AS daily_resets_at,
             (date_trunc('week', CURRENT_DATE) + interval '1 week')::timestamptz AS weekly_resets_at
    `;
    const questPeriods = {
      daily: { resetsAt: questPeriodDates.daily_resets_at.toISOString() },
      weekly: { resetsAt: questPeriodDates.weekly_resets_at.toISOString() },
    };
    const dailyQuests = await tx<any[]>`
      SELECT * FROM daily_quests WHERE user_id=${userId} AND quest_date=CURRENT_DATE ORDER BY quest_key
    `;
    const weeklyQuests = await tx<any[]>`
      SELECT * FROM weekly_quests
      WHERE user_id=${userId} AND week_start=date_trunc('week', CURRENT_DATE)::date
      ORDER BY quest_key
    `;
    const decor = await tx<any[]>`SELECT * FROM city_decor WHERE user_id=${userId} ORDER BY created_at ASC`;
    const comfort = calculateComfort(decor);
    await tx`UPDATE player_stats SET max_comfort=GREATEST(max_comfort,${comfort.score}) WHERE user_id=${userId}`;
    await unlockAchievements(tx, userId);
    const achievements = await tx<any[]>`
      SELECT * FROM user_achievements WHERE user_id=${userId} ORDER BY unlocked_at DESC
    `;
    const stats = (await tx<any[]>`SELECT * FROM player_stats WHERE user_id=${userId}`)[0];
    const cosmetics = await tx<any[]>`
      SELECT uc.cosmetic_id, uc.source, uc.expires_at, uc.equipped, uc.acquired_at,
             c.name, c.category, c.star_price, c.metadata
      FROM user_cosmetics uc
      JOIN cosmetics c ON c.id=uc.cosmetic_id
      WHERE uc.user_id=${userId} AND (uc.expires_at IS NULL OR uc.expires_at > now())
      ORDER BY uc.acquired_at DESC
    `;
    const shopCosmetics = await tx<any[]>`
      SELECT id, name, category, star_price, achievement_key, temporary_days, metadata
      FROM cosmetics ORDER BY category, name
    `;
    // Confirm only the player's exact paid renewal, never another active Premium period.
    const paidPremiumPurchases = await tx<{id:string}[]>`
      SELECT id FROM purchases
      WHERE user_id=${userId} AND status='paid' AND product_id='premium_30d'
      ORDER BY created_at DESC, id DESC LIMIT 100
    `;
    const referralProgram = await getReferralProgram(tx, userId);
    const referrals = referralProgram.friends.map((friend) => ({
      user_id: friend.userId, colony_name: friend.name, hq_level: friend.hqLevel,
      referral_qualified_at: friend.qualifiedAt,
    }));
    const market = await getMarketState(tx, userId);
    const season = await getSeasonState(tx, userId);
    const alliance = await getAllianceState(tx, userId);
    const research = await getResearchState(tx, userId, hqLevel, buildings);
    const unlocks = await getColonyUnlocks(tx, userId, new Set(research.completed));
    const expeditions = await getExpeditionState(tx, userId, hqLevel, buildings);

    const enrichedBuildings = buildings.map((b) => {
      const type = b.type as BuildingType;
      const cfg = BUILDINGS[type];
      const currentLevel = Number(b.level);
      const nextLevel = currentLevel + 1;
      const nextCost = type === 'hq' ? HQ_UPGRADES[nextLevel]?.cost ?? null : (cfg && nextLevel <= cfg.maxLevel ? upgradeCost(type, currentLevel) : null);
      const nextTimeSec = nextCost
        ? upgradeTimeSec(type, nextLevel, premium)
        : null;
      return {
        ...b,
        production: cfg?.passive ? (()=>{const rate=passiveRate(type,Math.max(1,currentLevel));if(!rate)return null;const mult=rate.resource==='ore'?researchEffects.ore:rate.resource==='energy'?researchEffects.energy:1;return {...rate,perHour:Math.floor(rate.perHour*mult)};})() : null,
        nextUpgrade: nextCost ? { level: nextLevel, cost: nextCost, timeSec: nextTimeSec } : null,
      };
    });

    const refreshedState = (await tx<any[]>`SELECT * FROM game_states WHERE user_id=${userId}`)[0];
    const freshState = { ...refreshedState, premium };
    const tutorial = getTutorialStateFromRows(freshState, buildings, stats);
    const colonyEvents = await getColonyEventState(tx, userId, freshState, buildings);
    const notifications = await getNotificationPreferences(tx, userId);
    const dailyLogin = await getDailyLoginState(tx, userId);
    const inbox = await getInbox(tx, userId);
    const flags = await getFeatureFlags(tx, userId);
    const profile = (await tx<any[]>`SELECT colony_name,profile_bio,profile_completed_at FROM users WHERE id=${userId}`)[0];
    await tx`
      INSERT INTO economy_daily_snapshots
        (user_id,snapshot_date,hq_level,buildings_count,ore,energy,parts,credits,crystals,science,open_market_orders)
      VALUES (${userId},CURRENT_DATE,${hqLevel},${buildings.length},${Number(freshState.ore)},${Number(freshState.energy)},${Number(freshState.parts)},${Number(freshState.credits)},${Number(freshState.crystals)},${Number(freshState.science ?? 0)},${market.ownOrders.filter((o:any)=>o.status==='open').length})
      ON CONFLICT(user_id,snapshot_date) DO UPDATE SET hq_level=EXCLUDED.hq_level,buildings_count=EXCLUDED.buildings_count,ore=EXCLUDED.ore,energy=EXCLUDED.energy,parts=EXCLUDED.parts,credits=EXCLUDED.credits,crystals=EXCLUDED.crystals,science=EXCLUDED.science,open_market_orders=EXCLUDED.open_market_orders,updated_at=now()
    `;
    return {
      state: freshState,
      returnReport: buildReturnReport({
        from: state.last_tick_at, to: state.reconciled_at,
        before: state, after: { ore, energy, parts, credits, science },
        buildings: incomeBuildings, research: incomeResearch, segments: incomeSegments,
        blockedParts: finishedJobs.reduce((sum, job) => sum + Number(job.parts_reward), 0) - partsFromJobs,
      }),
      gridSize: cityGridSize(hqLevel),
      buildings: enrichedBuildings,
      decor,
      comfort,
      unlocks,
      decorCatalog: Object.entries(DECOR_CATALOG).map(([type, cfg]) => ({ type, ...cfg, researchRequirementName: cfg.unlockResearch ? researchByKey(cfg.unlockResearch)?.name ?? cfg.unlockResearch : null })),
      activeJobs,
      production: {
        partsMultiplier: researchEffects.foundryParts,
        recipesEnabled,
        unlockedRecipes: recipesEnabled ? availableFoundryRecipes(researchKeys).map((recipe) => recipe.id) : ['standard_alloy'],
      },
      caps,
      escrow,
      contracts: contractState.contracts,
      contractsInfo: contractState.info,
      supplyProjects,
      dailyQuests,
      weeklyQuests,
      questPeriods,
      achievements,
      achievementCatalog: ACHIEVEMENTS,
      dailyQuestCatalog: DAILY_QUESTS,
      weeklyQuestCatalog: WEEKLY_QUESTS,
      stats,
      cosmetics,
      shopCosmetics,
      paidPremiumPurchaseIds: paidPremiumPurchases.map(purchase => purchase.id),
      referrals,
      referralProgram,
      market,
      season,
      alliance,
      research,
      expeditions,
      scienceRate,
      tutorial,
      colonyEvents,
      notifications,
      dailyLogin,
      inbox,
      flags,
      profile,
      offlineCapHours: capHours,
      catalog: Object.entries(BUILDINGS).map(([type, cfg]) => ({
        type,
        ...cfg,
        unlockedByResearch: !cfg.unlockResearch || researchKeys.has(cfg.unlockResearch) || (type === 'expedition_center' && unlocks.expeditions.legacy),
        researchRequirementName: cfg.unlockResearch ? researchByKey(cfg.unlockResearch)?.name ?? cfg.unlockResearch : null,
      })),
    };
  });
  if (await qualifyReferralIfNeeded(userId, Number(game.state.hq_level))) {
    game.referralProgram = await sql.begin((tx) => getReferralProgram(tx, userId));
  }
  return game;
}
