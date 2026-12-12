import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { loadComponent } from './render-component.mjs';

const { DailyLoginPanel } = loadComponent('components/DailyLoginPanel.tsx');
const { QuestPanel } = loadComponent('components/QuestPanel.tsx');
const { AchievementsPanel } = loadComponent('components/AchievementsPanel.tsx');
const { SeasonPanel } = loadComponent('components/SeasonPanel.tsx');
const { missionReadiness } = loadComponent('lib/game/mission-readiness.ts');
const { DAILY_QUESTS, WEEKLY_QUESTS, ACHIEVEMENTS } = loadComponent('lib/game/progression.ts');
const { SEASON_REWARDS } = loadComponent('lib/game/season.ts');

const now = Date.now();
const past = new Date(now - 3_600_000).toISOString();
const future = new Date(now + 3_600_000).toISOString();
const render = (panel, props) => renderToStaticMarkup(createElement(panel, {
  busy: false, onRefresh() {}, onNavigate() {}, onAction() {}, ...props,
}));
const period = (catalog, progress) => ({
  catalog, resetsAt: future,
  quests: catalog.map((item, index) => ({
    id: 'id_' + item.key, quest_key: item.key, target: item.target, progress: progress[index] ?? 0,
    credit_reward: item.credits, crystal_reward: item.crystals,
  })),
});
const daily = period(DAILY_QUESTS, [1, 0, 1, 0]);
const weekly = period(WEEKLY_QUESTS, [7, 9, 3, 0]);
const dailyLogin = { today: { reward_date: past.slice(0, 10), cycle_day: 3, credit_reward: 400, crystal_reward: 2 } };
const season = { id: 's1', starts_at: past, ends_at: future, points: '150', claims: [{ level: '1' }], rewards: SEASON_REWARDS };

test('mission badges equal the number of individually claimable rewards, including the separate login bonus', () => {
  const achievements = [{ achievement_key: 'comfort_25' }, { achievement_key: 'builder_10', claimed_at: past }];
  const rows = ACHIEVEMENTS.map(item => ({ ...item, progress: 0, status: achievements.find(row => row.achievement_key === item.key) }));
  const { counts } = missionReadiness({
    dailyLogin, dailyQuests: daily.quests, weeklyQuests: weekly.quests, questPeriods: { daily, weekly },
    achievements, achievementCatalog: ACHIEVEMENTS, season,
  }, now);
  const login = render(DailyLoginPanel, { dailyLogin, resetsAt: future });
  const day = render(QuestPanel, { period: 'daily', ...daily });
  const week = render(QuestPanel, { period: 'weekly', ...weekly });
  const collection = render(AchievementsPanel, { rows });
  const levels = render(SeasonPanel, { season });
  assert.deepEqual({
    daily: [...login.matchAll(/data-daily-claim=/g), ...day.matchAll(/data-quest-claim=/g)].length,
    weekly: [...week.matchAll(/data-quest-claim=/g)].length,
    achievements: [...collection.matchAll(/data-achievement-claim=/g)].length,
    season: [...levels.matchAll(/data-season-claim=/g)].length,
  }, counts);
  assert.match(day, /data-quest-ready-count[^>]*>1</);
  assert.doesNotMatch(day, /data-quest-claim-all/);
  assert.match(week, /data-quest-claim-all/);
  assert.match(levels, /data-season-claim-all/);
  assert.doesNotMatch(levels, /data-season-next-action/);
});

test('the first actionable quest and the season shortcut lead directly to production', () => {
  const day = render(QuestPanel, { period: 'daily', ...daily });
  assert.match(day, /data-quest-key="daily_smelt"[^>]+>.*?data-quest-next-goal.*?data-quest-navigate="production"/);
  const panel = render(SeasonPanel, { season: { ...season, points: 50 }, questPeriods: { daily } });
  assert.match(panel, /data-season-next-reward="2"/);
  assert.match(panel, /data-season-next-action="production"/);
  assert.ok(panel.indexOf('data-season-next-action') < panel.indexOf('<details'));
  assert.doesNotMatch(panel, /data-season-claim/);
});

test('one remaining season reward has one claim control, then the next goal replaces it', () => {
  const partial = { ...season, claims: [{ level: 1 }, { level: 2 }] };
  const ready = render(SeasonPanel, { season: partial, questPeriods: { daily } });
  assert.match(ready, /data-season-claim="3"/);
  assert.doesNotMatch(ready, /data-season-claim-all|data-season-next-action/);
  const collected = render(SeasonPanel, { season: { ...partial, claims: [...partial.claims, { level: 3 }] }, questPeriods: { daily } });
  assert.doesNotMatch(collected, /data-season-claim/);
  assert.match(collected, /data-season-next-reward="4"/);
  assert.match(collected, /data-season-next-action="production"/);
});

test('checking an unconfirmed login is never presented as the nearest gameplay objective', () => {
  const pending = render(QuestPanel, { period: 'daily', ...period(DAILY_QUESTS, []) });
  const cards = pending.match(/<article[^>]+data-quest-key="[^"]+"[\s\S]+?<\/article>/g);
  const login = cards.find(card => card.includes('data-quest-key="daily_login"'));
  const build = cards.find(card => card.includes('data-quest-key="daily_build"'));
  assert.match(login, /data-quest-check/);
  assert.doesNotMatch(login, /data-quest-next-goal/);
  assert.match(build, /data-quest-next-goal/);
  assert.match(build, /data-quest-navigate="build"/);
});

test('expired rewards cannot be collected and do not offer progress toward an ended season', () => {
  const login = render(DailyLoginPanel, { dailyLogin, resetsAt: past });
  const day = render(QuestPanel, { period: 'daily', ...daily, resetsAt: past });
  const week = render(QuestPanel, { period: 'weekly', ...weekly, resetsAt: past });
  const levels = render(SeasonPanel, { season: { ...season, starts_at: new Date(now - 7_200_000), ends_at: past } });
  assert.match(login, /Обновить награду/);
  assert.match(day, /Обновить задания/);
  assert.match(week, /Обновить задания/);
  assert.match(levels, /Проверить сезон/);
  assert.doesNotMatch(login + day + week + levels, /data-(daily-claim|quest-claim|quest-navigate|season-claim|season-next-)/);
});

test('unknown or empty reward snapshots offer verification instead of a payout or a completion claim', () => {
  for (const override of [{ rewards: [] }, { points: '' }, { starts_at: now - 1000 }, { rewards: [{ level: 0, points: 1 }] }]) {
    const markup = render(SeasonPanel, { season: { ...season, ...override } });
    assert.match(markup, /Проверить сезон/);
    assert.doesNotMatch(markup, /Все награды сезона получены|data-season-claim/);
  }
  assert.match(render(AchievementsPanel, { rows: [] }), /Обновить достижения/);
  assert.match(render(QuestPanel, { period: 'weekly', catalog: [], quests: [] }), /Обновить задания/);
});

test('a completed achievement counter does not imply a payout until the server unlocks it', () => {
  const row = { ...ACHIEVEMENTS[0], progress: ACHIEVEMENTS[0].target };
  const verification = render(AchievementsPanel, { rows: [row] });
  assert.match(verification, /data-achievement-check/);
  assert.doesNotMatch(verification, /data-achievement-(claim|navigate)/);
  const claimed = render(AchievementsPanel, { rows: [{ ...row, status: { claimed_at: past } }] });
  assert.match(claimed, /data-achievement-status="claimed"/);
  assert.doesNotMatch(claimed, /data-achievement-(claim|check)/);
});

test('all payout buttons are disabled while a request is pending', () => {
  const markup = [
    render(DailyLoginPanel, { dailyLogin, busy: true }),
    render(QuestPanel, { period: 'weekly', ...weekly, busy: true }),
    render(AchievementsPanel, { rows: [{ ...ACHIEVEMENTS[0], status: {} }], busy: true }),
    render(SeasonPanel, { season, busy: true }),
  ].join('');
  const buttons = markup.match(/<button[^>]+data-(?:daily|quest|achievement|season)-claim[^>]*>/g);
  assert.equal(buttons.length, 8);
  for (const button of buttons) assert.match(button, / disabled=/);
});
