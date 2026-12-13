import assert from 'node:assert/strict';
import crypto from 'node:crypto';

/** New isolated identities only; never execute against a local playing database. */
export async function runSupplyProjectsIntegration({ t, sql, request, initData, playerId }) {
  const database = new URL(process.env.DATABASE_URL || '');
  assert.equal(process.env.COLONY_TEST_DATABASE, '1');
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(database.hostname));
  assert.match(database.pathname, /^\/colony_(ci|test)$/);
  const telegramIds = [];
  let sequence = playerId + 22000;
  const post = (player, body) => request('/api/game/supply-projects', { method: 'POST', auth: initData(player.telegramId), body });
  const balances = async player => Object.fromEntries(Object.entries((await sql`
    SELECT ore,energy,parts,credits,science,crystals FROM game_states WHERE user_id=${player.userId}
  `)[0]).map(([key, value]) => [key, Number(value)]));
  // postgres.Result is an Array subclass; compare row values rather than its prototype.
  const progress = async player => [...await sql`SELECT * FROM supply_project_progress WHERE user_id=${player.userId} ORDER BY project_key`];
  const receipts = async player => [...await sql`SELECT * FROM supply_project_requests WHERE user_id=${player.userId} ORDER BY request_id`];
  async function colony(player) {
    const reply = await request('/api/session', { method: 'POST', auth: initData(player.telegramId) });
    assert.equal(reply.status, 200, JSON.stringify(reply.data));
    assert.equal(reply.data.supplyProjects.available, true);
    return reply.data;
  }
  const session = async player => (await colony(player)).supplyProjects;
  const goal = (state, key = 'cargo_route') => state.projects.find(project => project.id === key);
  function body(project, action, extra = {}) {
    return { action, requestId: crypto.randomUUID(), projectKey: project.id, definitionVersion: project.version, expectedStage: project.stageIndex, ...extra };
  }
  async function player({ hq = 3, logistics = 'active' } = {}) {
    const telegramId = sequence++;
    telegramIds.push(telegramId);
    const [user] = await sql`INSERT INTO users(telegram_id,first_name,colony_name,profile_completed_at)
      VALUES(${telegramId},'Supply CI',${`Снабжение ${telegramId}`},now()) RETURNING id`;
    await sql`INSERT INTO game_states(user_id,hq_level,ore,energy,parts,credits,science,crystals,last_tick_at)
      VALUES(${user.id},${hq},50000,50000,50000,10000,1000,0,now()+interval '1 day')`;
    await sql`INSERT INTO player_stats(user_id) VALUES(${user.id})`;
    await sql`INSERT INTO buildings(user_id,type,level,x,y,status) VALUES(${user.id},'hq',${hq},2,2,'active')`;
    if (logistics) await sql`INSERT INTO buildings(user_id,type,level,x,y,status,target_level,completes_at)
      VALUES(${user.id},'logistics',1,0,0,${logistics},${logistics === 'active' ? null : 2},
        ${logistics === 'active' ? null : new Date(Date.now() + 86_400_000)})`;
    await sql`INSERT INTO beta_access(user_id,source) VALUES(${user.id},'integration_test')`;
    return { userId: user.id, telegramId };
  }
  async function send(player, project, resource, amount, extra = {}) {
    const input = body(project, 'deliver', { resource, amount, ...extra }), reply = await post(player, input);
    assert.equal(reply.status, 200, JSON.stringify(reply.data));
    return { reply, input };
  }
  async function fillStage(player, key) {
    let project = goal(await session(player), key);
    for (const resource of ['ore', 'energy', 'parts']) {
      if (project.remaining[resource] > 0) await send(player, project, resource, project.remaining[resource]);
      project = goal(await session(player), key);
    }
    assert.equal(project.ready, true);
    return project;
  }
  const withReward = (before, reward) => ({ ...before,
    credits: before.credits + reward.credits, science: before.science + reward.science, crystals: before.crystals + reward.crystals });

  try {
    await t.test('supply project reads are free and only a level-three colony with active logistics can deliver', async () => {
      for (const options of [{ hq: 2 }, { logistics: null }, { logistics: 'building' }, { logistics: 'upgrading' }]) {
        const pilot = await player(options), before = await balances(pilot), initial = await session(pilot);
        assert.equal(initial.unlocked, false);
        assert.equal(initial.requiredHq, 3);
        assert.equal(initial.projects.length, 3);
        assert.ok(initial.projects.every(project => !project.started && !project.ready && !project.completed && project.stageIndex === 0));
        assert.deepEqual(await progress(pilot), []);
        const denied = await post(pilot, body(goal(initial), 'deliver', { resource: 'ore', amount: 1 }));
        assert.equal(denied.status, 400, JSON.stringify(denied.data));
        await session(pilot);
        assert.deepEqual(await balances(pilot), before);
        assert.deepEqual(await progress(pilot), []);
        assert.deepEqual(await receipts(pilot), []);
      }
      const pilot = await player(), before = await balances(pilot), unlocked = await session(pilot);
      assert.equal(unlocked.unlocked, true);
      assert.equal(unlocked.lockReason, null);
      await session(pilot);
      assert.deepEqual(await balances(pilot), before);
      assert.deepEqual(await progress(pilot), []);
      assert.deepEqual(await receipts(pilot), []);
    });

    await t.test('supply project validation, stale conditions and shortages cannot debit another colony or create paid progress', async () => {
      const pilot = await player(), stranger = await player(), project = goal(await session(pilot));
      const before = await balances(pilot);
      const valid = body(project, 'deliver', { resource: 'parts', amount: 1 });
      const malformed = [null, [], {}, { ...valid, requestId: 'invalid' }, { ...valid, action: 'start' },
        { ...valid, resource: 'credits' }, { ...valid, amount: 0 }, { ...valid, amount: -1 }, { ...valid, amount: 1.5 },
        { ...valid, amount: '1' }, { ...valid, amount: 1_000_001 }, { ...valid, projectKey: 'foreign' },
        { ...valid, definitionVersion: project.version + 1 }, { ...valid, expectedStage: 1 }];
      for (const input of malformed) assert.equal((await post(pilot, input)).status, 400, JSON.stringify(input));
      assert.equal((await post(pilot, body(project, 'claim'))).status, 400, 'Unfunded projects cannot pay an early reward');
      assert.equal((await request('/api/game/supply-projects', { method: 'POST', body: valid })).status, 400);
      assert.deepEqual(await balances(pilot), before);
      assert.deepEqual(await progress(pilot), []);
      assert.deepEqual(await receipts(pilot), []);
      await sql`UPDATE game_states SET parts=0 WHERE user_id=${pilot.userId}`;
      const shortBefore = await balances(pilot);
      assert.equal((await post(pilot, valid)).status, 400);
      assert.deepEqual(await balances(pilot), shortBefore);
      assert.deepEqual(await progress(pilot), []);
      const otherBefore = await balances(stranger);
      const own = await post(stranger, { ...body(project, 'deliver', { resource: 'ore', amount: 3 }), userId: pilot.userId });
      assert.equal(own.status, 200, JSON.stringify(own.data));
      assert.deepEqual(await balances(pilot), shortBefore);
      assert.deepEqual(await progress(pilot), []);
      assert.deepEqual(await balances(stranger), { ...otherBefore, ore: otherBefore.ore - 3 });
      assert.equal((await progress(stranger)).length, 1);
    });

    await t.test('concurrent shipment receipts charge once and different shipments stop exactly at the remaining quota', async () => {
      const pilot = await player(), project = goal(await session(pilot)), before = await balances(pilot);
      const first = body(project, 'deliver', { resource: 'ore', amount: 50 });
      const repeated = await Promise.all([post(pilot, first), post(pilot, first)]);
      assert.ok(repeated.every(reply => reply.status === 200), JSON.stringify(repeated));
      assert.deepEqual(await balances(pilot), { ...before, ore: before.ore - 50 });
      assert.equal((await receipts(pilot)).length, 1);
      assert.equal((await post(pilot, { ...first, amount: 51 })).status, 400);
      const remaining = project.stages[0].requirements.ore - 50;
      const a = Math.max(1, remaining - 10);
      const final = await Promise.all([post(pilot, body(project, 'deliver', { resource: 'ore', amount: a })),
        post(pilot, body(project, 'deliver', { resource: 'ore', amount: a }))]);
      assert.ok(final.every(reply => reply.status === 200), JSON.stringify(final));
      assert.deepEqual(await balances(pilot), { ...before, ore: before.ore - project.stages[0].requirements.ore });
      let current = goal(await session(pilot));
      assert.equal(current.delivered.ore, project.stages[0].requirements.ore);
      assert.equal(current.remaining.ore, 0);
      assert.equal((await post(pilot, body(current, 'deliver', { resource: 'ore', amount: 1 }))).status, 400);
      const energyBefore = await balances(pilot);
      await send(pilot, current, 'energy', 1_000_000);
      assert.equal((await balances(pilot)).energy, energyBefore.energy - project.stages[0].requirements.energy,
        'Only the accepted remainder needs funding, even when the requested amount exceeds the balance');
      current = await fillStage(pilot, project.id);
      const funded = await balances(pilot), preserved = await progress(pilot);
      assert.equal(current.stageIndex, 0, 'Supplying a stage must not automatically advance it or pay its reward');
      await session(pilot);
      assert.deepEqual(await balances(pilot), funded);
      assert.deepEqual(await progress(pilot), preserved);
      assert.equal((await post(pilot, first)).status, 200, 'A paid receipt still replays after its resource quota is full');
      assert.deepEqual(await balances(pilot), funded);
    });

    await t.test('earned stage claims survive logistics downtime, serialize payment and reject stale-stage follow-up spending', async () => {
      const pilot = await player();
      const project = await fillStage(pilot, 'cargo_route'), before = await balances(pilot), reward = project.stages[0].reward;
      await sql`UPDATE buildings SET status='upgrading',target_level=2,completes_at=now()+interval '1 day'
        WHERE user_id=${pilot.userId} AND type='logistics'`;
      const inputs = [body(project, 'claim'), body(project, 'claim')];
      const replies = await Promise.all(inputs.map(input => post(pilot, input)));
      assert.equal(replies.filter(reply => reply.status === 200).length, 1, JSON.stringify(replies));
      assert.equal(replies.filter(reply => reply.status === 400).length, 1, JSON.stringify(replies));
      assert.deepEqual(await balances(pilot), withReward(before, reward));
      const current = goal(await session(pilot));
      assert.equal(current.stageIndex, 1);
      assert.deepEqual(current.delivered, { ore: 0, energy: 0, parts: 0 });
      assert.equal(current.ready, false);
      assert.equal((await post(pilot, body(current, 'deliver', { resource: 'ore', amount: 1 }))).status, 400);
      const winner = inputs[replies.findIndex(reply => reply.status === 200)];
      await sql`UPDATE buildings SET status='active',target_level=NULL,completes_at=NULL WHERE user_id=${pilot.userId} AND type='logistics'`;
      assert.equal((await post(pilot, body(project, 'deliver', { resource: 'parts', amount: 1 }))).status, 400,
        'A stale stage cannot debit the new stage even when delivery is otherwise available');
      await sql`DELETE FROM buildings WHERE user_id=${pilot.userId} AND type='logistics'`;
      assert.equal((await post(pilot, winner)).status, 200, 'Original paid claim is replayable even after logistics removal');
      assert.deepEqual(await balances(pilot), withReward(before, reward));
      assert.equal((await post(pilot, body(project, 'deliver', { resource: 'parts', amount: 1 }))).status, 400);
      assert.deepEqual(await balances(pilot), withReward(before, reward));
    });

    await t.test('partially supplied goals coexist and their saved future-stage terms survive later configuration differences', async () => {
      const pilot = await player(), first = goal(await session(pilot)), second = goal(await session(pilot), 'polar_lab');
      await send(pilot, first, 'ore', 17);
      await send(pilot, second, 'parts', 7);
      const [row] = await sql`SELECT definition_json FROM supply_project_progress WHERE user_id=${pilot.userId} AND project_key=${first.id}`;
      const snapshot = structuredClone(row.definition_json);
      snapshot.stages[1].requirements = { ore: 11, energy: 5, parts: 7 };
      snapshot.stages[1].reward = { credits: 17, science: 13, crystals: 2, cosmeticIds: [] };
      await sql`UPDATE supply_project_progress SET definition_json=${sql.json(snapshot)} WHERE user_id=${pilot.userId} AND project_key=${first.id}`;
      const beforeReads = await balances(pilot), saved = await progress(pilot);
      const read = await session(pilot);
      await session(pilot);
      assert.deepEqual(await balances(pilot), beforeReads);
      assert.deepEqual(await progress(pilot), saved);
      assert.equal(goal(read).delivered.ore, 17);
      assert.equal(goal(read, second.id).delivered.parts, 7);
      assert.deepEqual(goal(read).stages[1], snapshot.stages[1]);
      const ready = await fillStage(pilot, first.id);
      assert.equal((await post(pilot, body(ready, 'claim'))).status, 200);
      const next = goal(await session(pilot));
      assert.equal(next.stageIndex, 1);
      assert.deepEqual(next.remaining, snapshot.stages[1].requirements);
      const nextReady = await fillStage(pilot, first.id), beforeClaim = await balances(pilot);
      assert.equal((await post(pilot, body(nextReady, 'claim'))).status, 200);
      assert.deepEqual(await balances(pilot), withReward(beforeClaim, snapshot.stages[1].reward));
      assert.equal(goal(await session(pilot), second.id).delivered.parts, 7);
      const newcomer = await player(), original = goal(await session(newcomer));
      assert.notDeepEqual(original.stages[1].requirements, snapshot.stages[1].requirements, 'The saved goal must not be silently rebuilt from current defaults');
      assert.notDeepEqual(original.stages[1].reward, snapshot.stages[1].reward);
    });

    await t.test('a partial polar delivery makes room for survey cargo and the journal follows claimed stages across sessions and retries', async station => {
      const { loadComponent } = await import('./render-component.mjs');
      const { minuteStory } = loadComponent('lib/game/minute-story.ts');
      const { addressStory } = loadComponent('lib/game/address-story.ts');
      const pilot = await player(), initial = await colony(pilot);
      const polar = goal(initial.supplyProjects, 'polar_lab');
      await sql`UPDATE game_states SET tutorial_step=${initial.tutorial.total},tutorial_completed_at=now(),
        ore=${initial.caps.ore},parts=${initial.caps.parts},energy=${initial.caps.energy} WHERE user_id=${pilot.userId}`;
      for (const key of ['basic_theory', 'extraction_ai', 'expedition_protocols']) {
        await sql`INSERT INTO user_research(user_id,research_key,status,started_at,completes_at,completed_at)
          VALUES(${pilot.userId},${key},'completed',now()-interval '2 hours',now()-interval '1 hour',now()-interval '1 hour')`;
      }
      const cargo = { ore: 120, parts: 0, credits: 425, science: 22, crystals: 0 };
      const [{ id: expeditionId }] = await sql`INSERT INTO expeditions(user_id,expedition_key,status,started_at,completes_at,reward_json)
        VALUES(${pilot.userId},'local_survey','ready',now()-interval '20 minutes',now()-interval '5 minutes',${sql.json(cargo)}) RETURNING id`;
      const collect = () => request('/api/game/expedition/resolve', {
        method: 'POST', auth: initData(pilot.telegramId), body: { expeditionId },
      });
      await send(pilot, goal(initial.supplyProjects), 'parts', 7);
      const blocked = await collect();
      assert.equal(blocked.status, 400);
      assert.match(blocked.data.error, /места/);
      const partial = await send(pilot, polar, 'ore', cargo.ore);
      assert.equal(minuteStory(partial.reply.data), null, 'Making room is not accepting the survey cargo');
      const landed = await collect();
      assert.equal(landed.status, 200, JSON.stringify(landed.data));
      const checkJournal = (game, claims) => {
        const story = minuteStory(game);
        assert.ok(story, 'The settled flight opens the journal');
        assert.equal(story.camp, claims >= 1);
        assert.equal(story.module, claims >= 2);
        assert.equal(story.complete, claims === 3);
        if (claims < 3) assert.equal(addressStory(game), null);
        assert.equal(story.next?.action?.id, claims === 3 ? undefined : 'polar_lab');
      };
      checkJournal(landed.data, 0);
      const reopened = await colony(pilot), saved = goal(reopened.supplyProjects, polar.id);
      checkJournal(reopened, 0);
      assert.equal(Number(reopened.state.ore), initial.caps.ore);
      assert.equal(saved.delivered.ore, cargo.ore);
      assert.equal(saved.remaining.ore, polar.stages[0].requirements.ore - cargo.ore);

      const retries = [partial];
      for (let stage = 0; stage < polar.stages.length; stage++) {
        const ready = await fillStage(pilot, polar.id);
        checkJournal(await colony(pilot), stage);
        const input = body(ready, 'claim'), reply = await post(pilot, input);
        assert.equal(reply.status, 200, JSON.stringify(reply.data));
        checkJournal(reply.data, stage + 1);
        checkJournal(await colony(pilot), stage + 1);
        if (stage === 0) retries.push({ input, reply });
      }
      // Old receipts reproduce the original payment, but the response must carry today's journal.
      const settled = await balances(pilot);
      for (const { input, reply } of retries) {
        const replay = await post(pilot, input);
        assert.equal(replay.status, 200, JSON.stringify(replay.data));
        assert.deepEqual(replay.data.result, reply.data.result);
        checkJournal(replay.data, 3);
      }
      const restored = await colony(pilot);
      checkJournal(restored, 3);
      assert.equal(goal(restored.supplyProjects).delivered.parts, 7);
      assert.deepEqual(await balances(pilot), settled);

      await station.test('after the station, claim Dawn first and resume the half-funded lunar route without paying twice', async () => {
        const checkStory = (game, cargo, district) => {
          const story = addressStory(game);
          assert.ok(story, 'The station finale opens the next story');
          assert.deepEqual([story.cargo, story.dawn, story.complete], [cargo, district, false]);
        };
        checkStory(restored, 0, 0);
        const route = goal(restored.supplyProjects), dawn = goal(restored.supplyProjects, 'dawn_district');
        const half = await send(pilot, route, 'parts', 28);
        assert.equal(half.reply.data.result.accepted, 28);
        let expected = { ...settled, parts: settled.parts - 28 };
        assert.deepEqual(await balances(pilot), expected);

        const paid = [half.input];
        for (const key of [dawn.id, route.id]) {
          const resumed = await colony(pilot);
          checkJournal(resumed, 3);
          const freight = goal(resumed.supplyProjects, route.id);
          assert.equal(freight.delivered.parts, 35);
          assert.equal(freight.remaining.parts, 35);
          const dawnClaims = key === dawn.id ? 0 : 1;
          assert.equal(goal(resumed.supplyProjects, dawn.id).stageIndex, dawnClaims);
          checkStory(resumed, 0, dawnClaims);
          assert.deepEqual(await balances(pilot), expected);

          const project = goal(resumed.supplyProjects, key);
          const ready = await fillStage(pilot, key);
          checkStory(await colony(pilot), 0, dawnClaims);
          for (const [resource, amount] of Object.entries(project.remaining)) expected[resource] -= amount;
          assert.deepEqual(await balances(pilot), expected);
          const input = body(ready, 'claim'), claimed = await post(pilot, input);
          assert.equal(claimed.status, 200, JSON.stringify(claimed.data));
          assert.equal(claimed.data.result.claimedStage, 0);
          checkStory(claimed.data, key === route.id ? 1 : 0, 1);
          expected = withReward(expected, project.stages[0].reward);
          assert.deepEqual(await balances(pilot), expected);
          paid.push(input);
        }

        const snapshot = await progress(pilot);
        for (const input of paid) assert.equal((await post(pilot, input)).status, 200);
        const final = await colony(pilot);
        checkJournal(final, 3);
        checkStory(final, 1, 1);
        for (const key of [route.id, dawn.id]) assert.equal(goal(final.supplyProjects, key).stageIndex, 1);
        assert.deepEqual(await progress(pilot), snapshot);
        assert.deepEqual(await balances(pilot), expected);
      });
    });

    await t.test('a paid workshop queue matches the shipment and construction forecast across fresh sessions', async () => {
      const { loadComponent } = await import('./render-component.mjs');
      const { supplyTiming } = loadComponent('lib/game/supply-timing.ts');
      const pilot = await player();
      await sql`UPDATE game_states SET last_tick_at=now(),ore=1500,energy=900,parts=30,credits=100
        WHERE user_id=${pilot.userId}`;
      await sql`INSERT INTO buildings(user_id,type,level,x,y,status) VALUES(${pilot.userId},'foundry',1,1,1,'active')`;
      const first = await colony(pilot);
      const cost = first.catalog.find(b => b.type === 'research_lab').baseBuildCost;
      const stock = async () => {
        const { crystals, ...available } = await balances(pilot);
        return available;
      };
      const order = async ({ buildingId, cycles, link }) => {
        const reply = await request('/api/game/foundry/start', { method: 'POST', auth: initData(pilot.telegramId),
          body: { buildingId, cycles, link, mode: 'standard', requestId: crypto.randomUUID() } });
        assert.equal(reply.status, 200, JSON.stringify(reply.data));
      };
      const collect = async () => {
        await sql`UPDATE foundry_jobs SET started_at=now()-interval '10 minutes',completes_at=now()-interval '1 minute'
          WHERE user_id=${pilot.userId} AND claimed_at IS NULL`;
        return colony(pilot);
      };
      const predict = session => supplyTiming(session, goal(session.supplyProjects), cost);
      const initial = predict(first);
      assert.ok(initial?.stage && initial.goal);
      assert.deepEqual([initial.stage.seconds, initial.goal.seconds], [600, 1200]);
      const before = await stock();
      await order(initial.firstOrder);
      const paid = predict(await colony(pilot));
      assert.equal(paid.queuedParts, 70);
      assert.equal(paid.stage.cycles, 0);
      assert.equal(paid.firstOrder, null);
      assert.deepEqual(await stock(), { ...before, ore: before.ore - 200, energy: before.energy - 80 });
      assert.deepEqual(paid.goal.stock, initial.goal.stock);

      await collect();
      const ready = await fillStage(pilot, 'cargo_route');
      const claim = await post(pilot, body(ready, 'claim'));
      assert.equal(claim.status, 200, JSON.stringify(claim.data));
      assert.deepEqual(await stock(), initial.stage.stock);
      const direct = supplyTiming(await colony(pilot), null, cost);
      assert.equal(direct.firstOrder.cycles, 2);
      assert.equal(direct.goal.seconds, 600);
      await order(direct.firstOrder);
      const settled = await collect();
      assert.deepEqual(await stock(), initial.goal.stock);
      assert.equal(supplyTiming(settled, null, cost).goal.seconds, 0);
    });

    for (const [type, oreGain, creditGain] of [['habitat', 960, 479], ['mine', 1919, 0]]) {
      await t.test('first shift after HQ4 pays for a ' + type + ' and settles the forecast once on concurrent returns', async () => {
        const { loadComponent } = await import('./render-component.mjs');
        const { shiftForecast } = loadComponent('lib/game/shift-forecast.ts');
        const pilot = await player();
        const action = async (path, body) => {
          const reply = await request('/api/game/' + path, { method: 'POST', auth: initData(pilot.telegramId), body });
          assert.equal(reply.status, 200, JSON.stringify(reply.data));
          return reply.data;
        };
        const stock = game => ({ ore: Number(game.state.ore), credits: Number(game.state.credits) });
        await sql`UPDATE game_states SET ore=3000,credits=3000,parts=500,energy=900 WHERE user_id=${pilot.userId}`;
        await sql`INSERT INTO buildings(user_id,type,level,x,y,status,created_at)
          VALUES(${pilot.userId},'mine',1,0,2,'active',now()-interval '2 days'),
                (${pilot.userId},'warehouse',1,2,4,'active',now()-interval '2 days')`;
        const initial = await colony(pilot);
        const hq = initial.buildings.find(b => b.type === 'hq');
        const upgrading = await action('building/upgrade', { buildingId: hq.id });
        assert.equal(upgrading.result.seconds, 1800);
        assert.equal(upgrading.state.hq_level, 3);
        assert.equal(upgrading.research.catalog.find(r => r.key === 'signal_analysis').unlockedByHq, false);
        assert.deepEqual(stock(upgrading), { ore: 500, credits: 500 });
        assert.equal(Number(upgrading.state.parts), 0);
        await sql`UPDATE buildings SET completes_at=now()-interval '1 second' WHERE id=${hq.id}`;
        const ready = await colony(pilot);
        assert.equal(ready.state.hq_level, 4);
        assert.equal(ready.gridSize, 7);
        assert.equal(ready.catalog.find(b => b.type === 'alliance_hub').unlockHq, 4);
        assert.equal(ready.decorCatalog.find(d => d.type === 'statue').unlockHq, 4);
        const analysis = ready.research.catalog.find(r => r.key === 'signal_analysis');
        assert.ok(analysis.unlockedByHq && !analysis.unlockedByLab);
        const forecast = shiftForecast(ready);
        assert.deepEqual(forecast.baseline, { ore: 1460, credits: 500 });
        const option = forecast.options.find(item => item.type === type);
        assert.deepEqual(option.cost, { ore: type === 'mine' ? 120 : 160, credits: 100 });
        const paid = await action('build', { type, x: 6, y: 6 });
        const { buildingId, seconds } = paid.result;
        assert.equal(seconds, option.seconds);
        assert.deepEqual(stock(paid), { ore: 500 - option.cost.ore, credits: 500 - option.cost.credits });
        assert.equal(paid.buildings.find(b => b.id === buildingId).status, 'building');

        // Move the actual paid timer to the start of the night. The 8h cap absorbs request latency.
        await sql`UPDATE game_states SET last_tick_at=now()-interval '8 hours 1 minute' WHERE user_id=${pilot.userId}`;
        await sql`UPDATE buildings b SET created_at=s.last_tick_at, completes_at=s.last_tick_at+(b.completes_at-b.created_at)
          FROM game_states s WHERE b.id=${buildingId} AND s.user_id=b.user_id`;
        const sessions = await Promise.all([colony(pilot), colony(pilot)]);
        const returns = sessions.filter(game => game.returnReport);
        assert.equal(returns.length, 1);
        const [settled] = returns;
        assert.equal(settled.returnReport.incomeSeconds, 8 * 3600);
        assert.deepEqual(settled.returnReport.completedBuildings, [type]);
        assert.deepEqual(settled.returnReport.gains, { ore: oreGain, credits: creditGain, parts: 0, energy: 0, science: 0 });
        assert.deepEqual(stock(settled), option.after);
        const refresh = sessions.find(game => !game.returnReport);
        assert.equal(refresh.buildings.find(b => b.id === buildingId).status, 'active');
        // Only the time between requests can pay again, including any fractional income.
        const hours = (Date.parse(refresh.state.last_tick_at) - Date.parse(settled.state.last_tick_at)) / 3_600_000;
        const carry = settled.state.passive_carry;
        assert.deepEqual(stock(refresh), {
          ore: option.after.ore + Math.floor(carry.ore + hours * (type === 'mine' ? 240 : 120) + 1e-9),
          credits: option.after.credits + Math.floor(carry.credits + hours * (type === 'mine' ? 0 : 60) + 1e-9),
        });
      });
    }

    await t.test('the echo plan follows paid lab development and one spectral analysis across new sessions', async () => {
      const { loadComponent } = await import('./render-component.mjs');
      const { echoPlan } = loadComponent('lib/game/echo-plan.ts');
      const { productionMultipliers } = loadComponent('lib/game/research.ts');
      const pilot = await player({ hq: 4 });
      const key = 'signal_analysis';
      const [lab] = await sql`INSERT INTO buildings(user_id,type,level,x,y,status)
        VALUES(${pilot.userId},'research_lab',2,3,2,'active') RETURNING id`;
      await sql`INSERT INTO user_research(user_id,research_key,status,started_at,completes_at,completed_at)
        VALUES(${pilot.userId},'basic_theory','completed',now()-interval '2 hours',now()-interval '1 hour',now()-interval '1 hour')`;
      const act = (path, body) => request('/api/game/' + path, { method: 'POST', auth: initData(pilot.telegramId), body });
      const upgrade = () => act('building/upgrade', { buildingId: lab.id });
      const analyze = () => act('research/start', { researchKey: key });
      const before = await balances(pilot), initial = echoPlan(await colony(pilot));
      assert.equal(initial.phase, 'upgrade');
      assert.equal(initial.targetLevel, 3);
      assert.deepEqual(initial.cost, { ore: 1030, parts: 210, credits: 1540 });
      assert.equal((await analyze()).status, 400);
      assert.deepEqual(await balances(pilot), before);

      const paid = await upgrade();
      assert.equal(paid.status, 200, JSON.stringify(paid.data.error));
      assert.equal(paid.data.result.seconds, initial.seconds);
      assert.equal(echoPlan(paid.data).phase, 'upgrading');
      assert.equal((await upgrade()).status, 400);
      assert.equal((await analyze()).status, 400);
      const built = { ...before, ore: before.ore - 1030, parts: before.parts - 210, credits: before.credits - 1540 };
      assert.deepEqual(await balances(pilot), built);
      await sql`UPDATE buildings SET completes_at=now()-interval '1 second' WHERE id=${lab.id}`;
      const ready = echoPlan(await colony(pilot));
      assert.equal(ready.phase, 'research');
      assert.deepEqual(ready.cost, { science: 450, credits: 4200, parts: 180 });
      assert.equal(ready.seconds, 5400);

      // Enough for two orders. Only one start may be accepted, even with concurrent requests.
      const replies = await Promise.all([analyze(), analyze()]);
      assert.deepEqual(replies.map(r => r.status).sort(), [200, 400], JSON.stringify(replies.map(r => r.data.error)));
      const active = await colony(pilot);
      assert.equal(echoPlan(active).phase, 'analyzing');
      assert.equal(productionMultipliers(new Set(active.research.completed)).expeditionScience, 1);
      const spent = { ...built, science: built.science - 450, credits: built.credits - 4200, parts: built.parts - 180 };
      assert.deepEqual(await balances(pilot), spent);
      await sql`UPDATE user_research SET started_at=started_at-interval '2 hours',completes_at=completes_at-interval '2 hours'
        WHERE user_id=${pilot.userId} AND research_key=${key}`;
      assert.equal(echoPlan(await colony(pilot)).phase, 'complete');
      assert.equal((await analyze()).status, 400);
      const restored = await colony(pilot);
      assert.equal(restored.research.active, null);
      assert.equal(restored.research.completed.filter(item => item === key).length, 1);
      assert.equal(echoPlan(restored).phase, 'complete');
      assert.equal(productionMultipliers(new Set(restored.research.completed)).expeditionScience, 1.15);
      assert.deepEqual(await balances(pilot), spent);
    });

    async function blueLineFixture() {
      const pilot = await player({ hq: 4 });
      const sites = await sql`INSERT INTO buildings(user_id,type,level,x,y,status)
        VALUES(${pilot.userId},'mine',1,0,5,'active'),(${pilot.userId},'habitat',1,4,5,'active')
        RETURNING id,type`;
      const [existing] = await sql`INSERT INTO city_decor(user_id,type,x,y)
        VALUES(${pilot.userId},'road',2,5) RETURNING id`;
      const path = [1, 2, 3].map(x => ({ x, y: 5 }));
      const quote = {
        mineId: sites.find(s => s.type === 'mine').id, homeId: sites.find(s => s.type === 'habitat').id,
        from: { x: 0, y: 5 }, to: { x: 4, y: 5 }, path, missing: [path[0], path[2]], cost: 100,
      };
      const build = (input = quote, actor = pilot) => request('/api/game/decor/route',
        { method: 'POST', auth: initData(actor.telegramId), body: input });
      const tiles = async () => [...await sql`SELECT id,type,x,y FROM city_decor WHERE user_id=${pilot.userId} ORDER BY x,y`];
      return { pilot, quote, existing, build, tiles };
    }

    await t.test('Blue Line reuses existing panels and concurrent confirmations pay for each missing section once', async () => {
      const { pilot, quote, existing, build, tiles } = await blueLineFixture();
      const before = await balances(pilot);
      const replies = await Promise.all([build(), build()]);
      assert.deepEqual(replies.map(r => r.status).sort(), [200, 400], JSON.stringify(replies.map(r => r.data.error)));
      const { data } = replies.find(r => r.status === 200);
      assert.deepEqual(data.result, { sections: 2, cost: 100 });
      assert.equal(Number(data.state.credits), before.credits - 100);
      assert.equal(data.comfort.score, 6);
      assert.equal(data.decor.length, 3);
      assert.equal(data.decor.find(d => d.x === 2).id, existing.id);
      assert.equal((await build()).status, 400);
      assert.deepEqual(await balances(pilot), { ...before, credits: before.credits - 100 });
      assert.deepEqual((await tiles()).map(({ type, x, y }) => ({ type, x, y })), quote.path.map(pos => ({ type: 'road', ...pos })));
      const [stats] = await sql`SELECT max_comfort FROM player_stats WHERE user_id=${pilot.userId}`;
      assert.equal(Number(stats.max_comfort), 6);
      const events = await sql`SELECT payload FROM analytics_events WHERE user_id=${pilot.userId}
        AND event_name='decor_placed' ORDER BY payload->>'x'`;
      assert.deepEqual(events.map(e => e.payload), quote.missing.map(pos => ({ ...pos, type: 'road', credits: 50, source: 'blue_line' })));
    });

    await t.test('Blue Line rejects foreign, forged, unaffordable and stale routes without partial construction', async () => {
      const { pilot, quote, build, tiles } = await blueLineFixture();
      const stranger = await player(), otherBefore = await balances(stranger);
      const before = await balances(pilot), initial = await tiles();
      assert.equal((await request('/api/game/decor/route', { method: 'POST', body: quote })).status, 400);
      assert.equal((await build({ ...quote, userId: pilot.userId }, stranger)).status, 400);
      assert.deepEqual(await balances(stranger), otherBefore);
      for (const bad of [null, { ...quote, cost: 1 }, { ...quote, missing: [{ x: 1, y: 1 }, quote.missing[1]] },
        { ...quote, path: [...quote.path].reverse() }]) {
        assert.equal((await build(bad)).status, 400);
      }
      assert.deepEqual(await balances(pilot), before);
      await sql`UPDATE game_states SET credits=99 WHERE user_id=${pilot.userId}`;
      const short = await build();
      assert.equal(short.status, 400);
      assert.match(short.data.error, /100/);
      assert.deepEqual(await balances(pilot), { ...before, credits: 99 });
      assert.deepEqual(await tiles(), initial);

      await sql`UPDATE game_states SET credits=${before.credits} WHERE user_id=${pilot.userId}`;
      const move = await request('/api/game/building/move', { method: 'POST', auth: initData(pilot.telegramId),
        body: { buildingId: quote.homeId, x: 5, y: 5 } });
      assert.equal(move.status, 200, JSON.stringify(move.data.error));
      assert.equal((await build()).status, 400);
      assert.deepEqual(await balances(pilot), before);
      assert.deepEqual(await tiles(), initial);

      // A new decoration blocks the very last panel after the updated preview.
      const longer = { ...quote, to: { x: 5, y: 5 }, path: [...quote.path, quote.to], missing: [...quote.missing, quote.to], cost: 150 };
      await sql`INSERT INTO city_decor(user_id,type,x,y) VALUES(${pilot.userId},'tree',4,5)`;
      const occupied = await tiles();
      assert.equal((await build(longer)).status, 400);
      assert.deepEqual(await balances(pilot), before);
      assert.deepEqual(await tiles(), occupied);
    });

    await t.test('all nine finite supply stages grant their exact rewards and permanent titles only once', async () => {
      const pilot = await player(), initial = await session(pilot), before = await balances(pilot);
      const spend = { ore: 0, energy: 0, parts: 0 }, rewards = { credits: 0, science: 0, crystals: 0 }, titles = new Set();
      const claimInputs = [];
      for (const definition of initial.projects) for (const [index, stage] of definition.stages.entries()) {
        for (const resource of Object.keys(spend)) spend[resource] += stage.requirements[resource];
        for (const resource of Object.keys(rewards)) rewards[resource] += stage.reward[resource];
        for (const title of stage.reward.cosmeticIds) titles.add(title);
        const ready = await fillStage(pilot, definition.id);
        assert.equal(ready.stageIndex, index);
        const input = body(ready, 'claim'), claimed = await post(pilot, input);
        assert.equal(claimed.status, 200, JSON.stringify(claimed.data));
        claimInputs.push(input);
      }
      const expected = { ...before };
      for (const resource of Object.keys(spend)) expected[resource] -= spend[resource];
      for (const resource of Object.keys(rewards)) expected[resource] += rewards[resource];
      assert.deepEqual(await balances(pilot), expected);
      assert.equal(rewards.crystals, 55);
      const finished = await session(pilot);
      assert.ok(finished.projects.every(project => project.completed && project.stageIndex === 3 && project.completedAt && !project.ready));
      assert.equal((await progress(pilot)).length, 3);
      const owned = await sql`SELECT cosmetic_id,expires_at FROM user_cosmetics WHERE user_id=${pilot.userId} AND cosmetic_id=ANY(${sql.array([...titles])}::text[]) ORDER BY cosmetic_id`;
      assert.deepEqual(owned.map(row => row.cosmetic_id), [...titles].sort());
      assert.ok(owned.every(row => row.expires_at === null));
      for (const project of finished.projects) {
        const oldStage = { ...project, stageIndex: 2 };
        assert.equal((await post(pilot, body(oldStage, 'claim'))).status, 400);
        assert.equal((await post(pilot, body(oldStage, 'deliver', { resource: 'ore', amount: 1 }))).status, 400);
      }
      for (const input of [claimInputs[0], claimInputs.at(-1)]) assert.equal((await post(pilot, input)).status, 200);
      await session(pilot);
      assert.deepEqual(await balances(pilot), expected);
      assert.equal((await receipts(pilot)).length, 36, 'Exactly three shipments and one claim per stage have durable receipts');
      assert.deepEqual(await sql`SELECT cosmetic_id,expires_at FROM user_cosmetics WHERE user_id=${pilot.userId} AND cosmetic_id=ANY(${sql.array([...titles])}::text[]) ORDER BY cosmetic_id`, owned);
    });
  } finally {
    if (telegramIds.length) await sql`DELETE FROM users WHERE telegram_id=ANY(${sql.array(telegramIds)}::bigint[])`;
  }
}
