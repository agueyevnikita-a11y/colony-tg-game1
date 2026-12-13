import assert from 'node:assert/strict';
import test from 'node:test';
import { loadComponent } from './render-component.mjs';

const { buildReturnReport } = loadComponent('lib/game/return-report.ts');
const { calculateResearchIncomeSegments } = loadComponent('lib/game/research-income.ts');
const from = Date.UTC(2026, 0, 1);
const time = hours => new Date(from + hours * 3_600_000);
const before = Object.freeze({ ore: '1900', energy: '1200', credits: 781, science: '1', parts: '765' });
const after = Object.freeze({ ore: 2000, energy: 1200, credits: 781, science: 159, parts: 800 });
const options = { from, to: time(10), before, after, buildings: [], research: [], blockedParts: 35 };
const segments = (overrides = {}) => calculateResearchIncomeSegments({
  from, to: time(10), buildings: [{ type: 'mine', level: 1, status: 'active' }], premium: false, research: [], ...overrides,
});
const report = overrides => buildReturnReport({ ...options, segments: segments(), ...overrides });

test('ordinary polling, bad dates and reversed ticks produce no report, exactly 30 minutes qualifies', () => {
  for (const to of ['?', time(-1), time(0), from + 30_000, from + 1_799_999]) assert.equal(report({ to }), null);
  assert.equal(report({ from: 'invalid' }), null);
  const to = time(0.5).toISOString();
  const result = report({ to, segments: segments({ to }) });
  assert.equal(result.seconds, 1800);
  assert.equal(result.incomeSeconds, 1800);
  assert.equal(result.id, to);
});

test('one receipt shows credited whole balances only and separates uncollected jobs', () => {
  const result = report();
  assert.deepEqual(result, {
    id: time(10).toISOString(), seconds: 36000, incomeSeconds: 28800,
    gains: { ore: 100, energy: 0, credits: 0, science: 158, parts: 35 },
    completedBuildings: [], completedResearch: [], blockedParts: 35,
  });
  assert.deepEqual(report({ after: before }).gains, { ore: 0, energy: 0, credits: 0, science: 0, parts: 0 });
});

test('only jobs completing during this absence are listed, including work after the income window', () => {
  const result = report({
    buildings: [
      { type: 'research_lab', status: 'building', completes_at: time(2) },
      { type: 'mine', status: 'upgrading', completes_at: time(10).toISOString() },
      { type: 'solar', status: 'active', completes_at: time(3) },
      { type: 'warehouse', status: 'building', completes_at: time(11) },
      { type: 'hq', status: 'upgrading', completes_at: null },
      { type: 'foundry', status: 'building', completes_at: time(0) },
    ],
    research: [
      { research_key: 'basic_theory', status: 'completed', completes_at: time(1) },
      { research_key: 'extraction_ai', status: 'researching', completes_at: time(9).getTime() },
      { research_key: 'solar_lattice', status: 'researching', completes_at: time(11) },
    ],
  });
  assert.deepEqual(result.completedBuildings, ['research_lab', 'mine']);
  assert.deepEqual(result.completedResearch, ['extraction_ai']);
});

test('receipt follows the actual income segments when Archive unlocks after the old horizon', () => {
  const to = time(18);
  for (const [premium, completedAt, hours] of [[false, 7, 10], [false, 9, 9], [false, 12, 8], [true, 11, 11]]) {
    const research = [{ key: 'archive_network', completedAt: time(completedAt) }];
    const result = report({ to, segments: segments({ to, premium, research }) });
    assert.equal(result.seconds, 18 * 3600);
    assert.equal(result.incomeSeconds, hours * 3600);
  }
});
