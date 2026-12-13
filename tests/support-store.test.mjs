import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { openSupportStore } from '../lib/server/support-store.ts';

function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'colony-support-'));
  const stores = [];
  t.after(() => {
    for (const store of stores) store.close();
    rmSync(directory, { recursive: true, force: true });
  });
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  return {
    file: join(directory, 'support.sqlite'),
    advance(ms) { now += ms; },
    open(scope = 'bot-owner-scope') {
      const store = openSupportStore(directory, scope);
      stores.push(store);
      return store;
    },
  };
}

test('reply mappings persist privately, reject conflicting targets and expire after 14 days', async t => {
  const { open, advance, file } = fixture(t);
  const first = open();
  const target = { userId: 3_900_000_000_001, messageId: 47 };
  await first.save(110, { ...target, text: 'DO_NOT_PERSIST' });
  await first.save(110, target);
  await assert.rejects(first.save(110, { ...target, userId: 7 }), /Conflicting/);
  first.close();
  const next = open();
  assert.deepEqual(await next.find(110), target);
  assert.equal(await next.find(111), null);
  if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o077, 0);
  for (const value of ['DO_NOT_PERSIST', 'bot-owner-scope']) assert.equal(readFileSync(file).includes(value), false);
  advance(14 * 86_400_000 - 1);
  assert.deepEqual(await next.find(110), target);
  advance(1);
  assert.equal(await next.find(110), null);
});

test('tickets must be positive 48-bit integers', async t => {
  const store = fixture(t).open();
  const target = { userId: 7, messageId: 15 };
  for (const ticket of [1, 2 ** 48 - 1]) {
    await store.save(ticket, target);
    assert.deepEqual(await store.find(ticket), target);
  }
  for (const ticket of [0, -1, 1.5, 2 ** 48, NaN, '1']) {
    await assert.rejects(store.save(ticket, target), RangeError);
    assert.equal(await store.find(ticket), null);
  }
});

test('scopes separate ticket replies and duplicate updates even for identical IDs', async t => {
  const { open } = fixture(t);
  const a = open('owner-a'), b = open('owner-b');
  await a.save(10, { userId: 1, messageId: 111 });
  assert.equal(await b.find(10), null);
  await b.save(10, { userId: 2, messageId: 222 });
  assert.deepEqual(await a.find(10), { userId: 1, messageId: 111 });
  assert.equal(a.claim(12, 'player', false), 'ok');
  a.done(12);
  assert.equal(b.claim(12, 'player', false), 'ok');
  assert.equal(a.claim(12, 'player', false), 'duplicate');
  assert.equal(b.claim(12, 'player', false), 'busy');
});

test('explicit retries resume immediately and duplicate IDs become fresh at 48 hours', t => {
  const { open, advance } = fixture(t);
  const a = open();
  assert.equal(a.claim(10, 'player', false), 'ok');
  a.retry(10);
  a.close();
  const b = open();
  assert.equal(b.claim(10, 'player', false), 'ok');
  b.done(10);
  b.retry(10);
  advance(48 * 3_600_000 - 1);
  assert.equal(b.claim(10, 'player', false), 'duplicate');
  advance(1);
  assert.equal(b.claim(10, 'player', false), 'ok');
});

test('two connections serialize claims and a stale handler cannot release the new 90-second lease', t => {
  const { open, advance } = fixture(t);
  const a = open(), b = open();
  assert.equal(a.claim(42, 'player', false), 'ok');
  advance(89_999);
  assert.equal(b.claim(42, 'player', false), 'busy');
  advance(1);
  assert.equal(b.claim(42, 'player', false), 'ok');
  a.done(42);
  a.retry(42);
  assert.equal(a.claim(42, 'player', false), 'busy');
  b.done(42);
  assert.equal(a.claim(42, 'player', false), 'duplicate');
});

test('rolling minute admits eight distinct updates per player and scope, excluding owner and retries', t => {
  const { open, advance } = fixture(t);
  const a = open(), b = open();
  assert.equal(a.claim(1, 'player', false), 'ok');
  a.retry(1);
  advance(1000);
  for (let i = 2; i <= 8; i++) assert.equal(b.claim(i, 'player', false), 'ok');
  assert.equal(a.claim(9, 'player', false), 'limited');
  assert.equal(b.claim(9, 'player', false), 'duplicate');
  assert.equal(b.claim(1, 'player', false), 'ok');
  assert.equal(a.claim(10, 'another', false), 'ok');
  assert.equal(open('another-scope').claim(9, 'player', false), 'ok');
  for (let i = 11; i <= 22; i++) assert.equal(a.claim(i, 'player', true), 'ok');
  advance(58_999);
  assert.equal(a.claim(23, 'player', false), 'limited');
  advance(1);
  assert.equal(b.claim(24, 'player', false), 'ok');
  assert.equal(b.claim(25, 'player', false), 'limited');
});
