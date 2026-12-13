import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

async function load(path) {
  const source = await readFile(new URL(path, import.meta.url), 'utf8');
  const js = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 },
  }).outputText;
  return import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'));
}

test('standalone help does not load the game or third-party resources', async () => {
  const response = (await load('../app/legal/route.ts')).GET();
  const body = await response.text();
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-security-policy'), /default-src 'none'/);
  assert.match(body, /mailto:colonygamehelpdesk@yandex.com/);
  assert.match(body, /Закрытие аккаунта и удаление данных/);
  assert.doesNotMatch(body, /<script|<iframe|<form|<img|https?:|\/api\//i);
});

test('direct site visits and retries do not fetch Telegram SDK, signed launches can load it', async t => {
  const { loadTelegramForLaunch, hasTelegramLaunch } = await load('../lib/client/telegram.ts');
  const scripts = [];
  globalThis.window = { location: { hash: '' }, sessionStorage: { getItem: () => null } };
  globalThis.document = { getElementById: () => scripts[0], createElement: () => ({}), head: { append: s => scripts.push(s) } };
  t.after(() => { delete globalThis.window; delete globalThis.document; });
  assert.equal(loadTelegramForLaunch(), false);
  assert.equal(loadTelegramForLaunch(true), false);
  assert.equal(scripts.length, 0);
  assert.equal(hasTelegramLaunch('#ordinary', () => { throw Error('no storage'); }), false);
  assert.equal(hasTelegramLaunch('#tgWebAppData=', () => '{}'), false);
  assert.equal(hasTelegramLaunch('', () => '{"tgWebAppData":"launch"}'), true);
  window.location.hash = '#tgWebAppVersion=9&tgWebAppData=launch';
  assert.equal(loadTelegramForLaunch(), true);
  assert.equal(loadTelegramForLaunch(), true);
  assert.equal(scripts.length, 1);
  assert.equal(scripts[0].referrerPolicy, 'no-referrer');
});

test('private Colony bot links to help without embedding a Telegram ID or invitation', async () => {
  const { buildBotReply } = await load('../lib/server/bot-commands.ts');
  const env = { BOT_USERNAME: 'colony_city_game_bot', APP_URL: 'https://colonygame.ru' };
  const msg = { kind: 'command', chatId: 415522, privateChat: true, argument: 'ref_123' };
  for (const command of ['start', 'help']) {
    const reply = buildBotReply({ ...msg, command }, env);
    assert.ok(reply.text.endsWith('https://colonygame.ru/legal'));
    assert.doesNotMatch(reply.text, /415522|ref_123/);
  }
  assert.match(buildBotReply({ ...msg, command: 'paysupport' }, env).text, /colonygamehelpdesk@yandex.com/);
});

test('production keeps private support details and launch buttons, adding the chat only for start and help', async () => {
  const { buildBotReply } = await load('../lib/server/bot-commands.ts');
  const app = { APP_URL: 'https://colonygame.ru', BOT_USERNAME: 'colony_city_game_bot' };
  const alternate = { ...app, BOT_USERNAME: 'colony_launch_bot' };
  for (const [command, argument] of [['start'], ['start', 'ref_123'], ['help'], ['paysupport']]) {
    const update = { kind: 'command', chatId: 42, privateChat: true, command, argument };
    const original = buildBotReply(update, alternate);
    const reply = buildBotReply(update, app);
    if (command === 'paysupport') {
      assert.ok(reply.text.startsWith(original.text + '\n\n'));
      assert.deepEqual(reply.reply_markup, original.reply_markup);
      assert.doesNotMatch(JSON.stringify(reply), /ColonyRelay/);
    } else {
      assert.match(reply.text, /Colony Games/);
      assert.deepEqual(reply.reply_markup.inline_keyboard.slice(1).map(row => row.map(b => b.url)), [['https://t.me/ColonyRelay']]);
    }
    assert.doesNotMatch(original.text, /colonygamehelpdesk|\/legal/);
    if (command === 'paysupport') assert.match(reply.text, /colonygamehelpdesk@yandex\.com/);
    else assert.match(reply.text, /https:\/\/colonygame\.ru\/legal$/);
    if (argument) assert.equal(reply.reply_markup.inline_keyboard[0][0].url, 'https://t.me/colony_city_game_bot?startapp=ref_123');
    else assert.deepEqual(reply.reply_markup.inline_keyboard[0], original.reply_markup.inline_keyboard[0]);
    const group = buildBotReply({ ...update, privateChat: false }, app);
    assert.doesNotMatch(group.text, /colonygamehelpdesk|\/legal/);
  }
});
