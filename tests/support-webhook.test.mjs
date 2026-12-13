import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import ts from 'typescript';

const route = await readFile(new URL('../app/api/support/telegram/route.ts', import.meta.url), 'utf8');
const js = ts.transpileModule(route, { compilerOptions: { target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.ES2022 } }).outputText;
const handler = js.replace(/'@\/lib\/server\/([\w-]+)'/g, (_, name) => JSON.stringify(new URL('../lib/server/' + name + '.ts', import.meta.url).href));
const { GET, POST } = await import('data:text/javascript;base64,' + Buffer.from(handler).toString('base64'));
const config = { username: 'ColonyHelpBot', botId: 55555, ownerId: 77777, secret: 'private-test-value-for-test-only-abcde' };
const owner = config.ownerId;
async function setup(t) {
  const directory = await mkdtemp(join(tmpdir(), 'colony-support-'));
  const env = { COLONY_SUPPORT_DIR: directory, COLONY_SUPPORT_DATA: directory, ADMIN_TELEGRAM_IDS: String(owner) };
  const old = { ...process.env };
  Object.assign(process.env, env);
  t.after(async () => {
    for (const key of Object.keys(env)) {
      if (key in old) process.env[key] = old[key];
      else delete process.env[key];
    }
    await rm(directory, { recursive: true, force: true });
  });
  await writeFile(join(directory, 'bot.json'), JSON.stringify(config));
  return directory;
}
function post(update, secret = config.secret) {
  return POST(new Request('https://colony.invalid/api/support/telegram', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': secret },
    body: typeof update === 'string' ? update : JSON.stringify(update),
  }));
}
function msg(sender, id, fields) {
  return { update_id: id, message: { message_id: id + 20, from: { id: sender, is_bot: false, username: 'no_exposure' },
    chat: { id: sender, type: 'private' }, ...fields } };
}

test('discovery returns only the verified public name and never credentials or owner details', async t => {
  const dir = await setup(t);
  assert.deepEqual(await (await GET()).json(), { username: null });
  await writeFile(join(dir, 'published'), String(config.botId));
  const status = await GET();
  assert.match(status.headers.get('cache-control'), /no-store/);
  assert.deepEqual(await status.json(), { username: 'ColonyHelpBot' });
  process.env.ADMIN_TELEGRAM_IDS = '1234';
  assert.deepEqual(await (await GET()).json(), { username: null });
  assert.equal((await post({})).status, 503);
});

test('rejects unauthenticated and oversized requests, ignores group messages', async t => {
  await setup(t);
  assert.equal((await post('{', 'wrong')).status, 401);
  assert.equal((await post('{')).status, 400);
  assert.equal((await post(' '.repeat(262145))).status, 400);
  assert.equal(await (await post(msg(1234, 33, { chat: { type: 'group', id: -22 }, text: 'group' }))).text(), '');
});

test('private report, deduplication and owner reply work over separate webhook requests without a token', async t => {
  const dir = await setup(t);
  const event = msg(112233, 12, { text: 'Не строится шахта' });
  const first = await (await post(event)).json();
  assert.equal(first.chat_id, owner);
  assert.equal(first.method, 'sendMessage');
  assert.match(first.text, /^Обращение №[0-9A-F]{12}\n\n│ Не строится шахта$/);
  assert.doesNotMatch(JSON.stringify(first), /no_exposure/);
  assert.equal(await (await post(event)).text(), '');
  const reply_to_message = { chat: { type: 'private', id: owner }, message_id: 555, text: first.text, from: { id: config.botId, is_bot: true } };
  const back = await (await post(msg(owner, 20, { text: 'Проверь склад', reply_to_message }))).json();
  assert.equal(back.chat_id, 112233);
  assert.equal(back.text, 'Проверь склад');
  assert.equal(back.reply_parameters.message_id, 32);
  const stored = await readFile(join(dir, 'support.sqlite'));
  for (const field of [event.message.text, back.text, 'no_exposure', config.secret]) assert.equal(stored.includes(field), false);
});

test('rate limit is per sender and repeats of the same update are suppressed', async t => {
  await setup(t);
  for (let id = 1; id <= 8; id++) assert.equal((await (await post(msg(1234, id, { text: 'question' }))).json()).chat_id, owner);
  const limited = await (await post(msg(1234, 9, { text: 'question' }))).json();
  assert.equal(limited.chat_id, 1234);
  assert.match(limited.text, /минуту/);
  assert.equal(await (await post(msg(1234, 9, { text: 'question' }))).text(), '');
  assert.equal((await (await post(msg(4321, 10, { text: 'another' }))).json()).chat_id, owner);
});

test('the owner can run a private loopback test without contacting players', async t => {
  await setup(t);
  const a = await (await post(msg(owner, 1, { text: '/test' }))).json();
  assert.equal(a.chat_id, owner);
  assert.match(a.text, /Проверка связи/);
  const reply_to_message = { chat: { type: 'private', id: owner }, message_id: 666, text: a.text, from: { id: config.botId, is_bot: true } };
  const b = await (await post(msg(owner, 2, { text: 'Тест', reply_to_message }))).json();
  assert.equal(b.chat_id, owner);
  assert.match(b.text, /Связь есть/);
  const c = await (await post(msg(1234, 3, { text: '/test' }))).json();
  assert.equal(c.chat_id, 1234);
  assert.doesNotMatch(c.text, /Проверка связи/);
});
