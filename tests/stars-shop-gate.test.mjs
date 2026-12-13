import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import ts from 'typescript';

// Execute the actual route SQL against an in-memory fixture. Network requests are
// intercepted here, with no real database connection, Telegram token or accounts.
const moduleUrl = source => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
function compile(path, imports = {}) {
  let source = readFileSync(new URL(path, import.meta.url), 'utf8');
  for (const [name, url] of Object.entries(imports)) source = source.replaceAll(`'${name}'`, `'${url}'`);
  return moduleUrl(ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 },
  }).outputText);
}

const stubs = moduleUrl(`
  export const NextResponse = Response;
  export const getInitDataFromRequest = () => ({ user: { id: 42 } });
  export const ensurePlayer = async () => 'player';
  export const sql = async (parts, ...values) =>
    globalThis.__starsFixture.prepare(parts.join('?')).all(...values);
  sql.begin = callback => callback(sql);
  const unexpected = () => { throw new Error('Unexpected side effect'); };
  export const logErrorEvent = unexpected;
  export const lockAccountIdentity = unexpected, readAccountCase = unexpected, isClosedCase = unexpected;
  export const fulfillPurchase = unexpected, markRefundedPurchase = unexpected;
`);
const common = { 'next/server': stubs, '@/lib/server/db': stubs };
const config = compile('../lib/game/config.ts');
const { POST: invoice } = await import(compile('../app/api/payments/invoice/route.ts', {
  ...common, '@/lib/server/telegram-auth': stubs, '@/lib/server/game': stubs,
  '@/lib/game/product-ownership': compile('../lib/game/product-ownership.ts', { './config': config }),
  '@/lib/game/config': config,
  '@/lib/server/feature-flags': compile('../lib/server/feature-flags.ts'),
}));
const { POST: webhook } = await import(compile('../app/api/telegram/webhook/route.ts', {
  ...common, '@/lib/server/errors': stubs, '@/lib/server/payments': stubs,
  '@/lib/server/support-config': compile('../lib/server/support-config.ts'),
  '@/lib/server/account-closure': stubs, '@/scripts/privacy/lib/case-store.mjs': stubs,
  '@/lib/server/telegram-api': compile('../lib/server/telegram-api.ts'),
  '@/lib/server/bot-commands': compile('../lib/server/bot-commands.ts'),
}));

test('Stars gates reject new and outstanding invoices when the shop or the payer is disabled', async t => {
  const db = globalThis.__starsFixture = new DatabaseSync(':memory:');
  const before = { BOT_TOKEN: process.env.BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET: process.env.TELEGRAM_WEBHOOK_SECRET };
  t.after(() => {
    db.close();
    delete globalThis.__starsFixture;
    for (const [key, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  Object.assign(process.env, { BOT_TOKEN: 'fixture-token', TELEGRAM_WEBHOOK_SECRET: 'fixture-secret' });
  db.exec(`
    CREATE TABLE users(id TEXT PRIMARY KEY, telegram_id INTEGER);
    CREATE TABLE user_cosmetics(user_id TEXT, cosmetic_id TEXT, expires_at TEXT);
    CREATE TABLE purchases(id INTEGER PRIMARY KEY, user_id TEXT, product_id TEXT, stars_paid INTEGER,
      invoice_payload TEXT UNIQUE, status TEXT DEFAULT 'created');
    CREATE TABLE feature_flags(flag_key TEXT PRIMARY KEY, enabled INTEGER, rollout_percent INTEGER);
    CREATE TABLE feature_flag_overrides(user_id TEXT, flag_key TEXT, enabled INTEGER, PRIMARY KEY(user_id,flag_key));
    INSERT INTO users VALUES ('player',42);
    INSERT INTO feature_flags VALUES ('stars_shop',1,100), ('other',1,100);
    INSERT INTO feature_flag_overrides VALUES ('other-player','stars_shop',0), ('player','other',0);
  `);
  const invoices = [], answers = [];
  t.mock.method(globalThis, 'fetch', async (url, request) => {
    const body = JSON.parse(request.body);
    if (url.endsWith('/createInvoiceLink')) invoices.push(body);
    else if (url.endsWith('/answerPreCheckoutQuery')) answers.push(body);
    else assert.fail('Unexpected Telegram API method');
    return Response.json({ ok: true, result: 'fixture' });
  });

  const create = (productId = 'premium_30d') => invoice(new Request('https://example.test/invoice', {
    method: 'POST', body: JSON.stringify({ productId }),
  }));
  assert.equal((await create()).status, 200);
  const query = { id: 'payment', from: { id: 42 }, currency: 'XTR', total_amount: 199, invoice_payload: invoices[0].payload };
  async function check(expected) {
    const response = await webhook(new Request('https://example.test/webhook', {
      method: 'POST', headers: { 'x-telegram-bot-api-secret-token': 'fixture-secret' },
      body: JSON.stringify({ update_id: 1, pre_checkout_query: query }),
    }));
    assert.equal(response.status, 200);
    assert.equal(answers.length, 1);
    const answer = answers.pop();
    assert.equal(answer.ok, expected);
    if (!expected) assert.match(answer.error_message, /Открой магазин.*\/paysupport/);
  }
  await check(true);
  for (const change of [
    "UPDATE feature_flags SET enabled=0 WHERE flag_key='stars_shop'",
    "INSERT INTO feature_flag_overrides VALUES ('player','stars_shop',1)",
    "UPDATE feature_flags SET enabled=1, rollout_percent=0 WHERE flag_key='stars_shop'",
    "UPDATE feature_flags SET rollout_percent=100 WHERE flag_key='stars_shop'; UPDATE feature_flag_overrides SET enabled=0 WHERE user_id='player' AND flag_key='stars_shop'",
    "DELETE FROM feature_flags WHERE flag_key='stars_shop'",
  ]) {
    db.exec(change);
    await check(false);
    assert.equal((await create()).status, 400, change);
    assert.equal(invoices.length, 1, change);
    assert.equal(db.prepare('SELECT count(*) AS n FROM purchases').get().n, 1, change);
  }

  await t.test('each Telegram invoice keeps its original product, Stars price and payment payload', async () => {
    db.exec("INSERT INTO feature_flags VALUES ('stars_shop',1,100); DELETE FROM feature_flag_overrides");
    const { PRODUCTS } = await import(config);
    for (const [id, product] of Object.entries(PRODUCTS)) {
      if (id !== 'premium_30d') assert.equal((await create(id)).status, 200);
      const bill = invoices.find(item => item.payload.startsWith('shop:' + id + ':'));
      assert.equal(bill.currency, 'XTR');
      assert.equal(bill.prices.length, 1);
      assert.equal(bill.prices[0].amount, product.stars);
      assert.equal(db.prepare('SELECT invoice_payload FROM purchases WHERE product_id=?').get(id).invoice_payload, bill.payload);
      assert.notEqual(bill.title, bill.prices[0].label);
      assert.ok(bill.title.length <= 32);
      for (const text of [bill.title, bill.description, bill.prices[0].label]) {
        assert.match(text, /[А-Яа-яЁё]/);
        assert.doesNotMatch(text, /COLONY|—/);
      }
    }
    assert.equal(invoices[0].title, 'Premium на ' + PRODUCTS.premium_30d.days + ' дней');
    assert.match(invoices[0].description, /Без автопродления/);
  });
});
