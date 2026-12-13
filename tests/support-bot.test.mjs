import assert from 'node:assert/strict';
import test from 'node:test';
import { handleSupportUpdate } from '../lib/server/support-bot.ts';

const ownerId = 99887766;
const botId = 44992211;
const player = 33445566;
const ticket = 0x00b1c2d3e4f5;
const header = 'Обращение №00B1C2D3E4F5';
const photo = [{ file_id: 'photo_small' }, { file_id: 'photo_large-2' }];
function update(id, fields, messageId = 18) {
  return {
    update_id: messageId + 100,
    message: {
      message_id: messageId,
      chat: { id, type: 'private' },
      from: { id, is_bot: false, first_name: 'SECRET_NAME', username: 'secret_username' },
      ...fields,
    },
  };
}

function original(fields = { text: header + '\n\n│ Тест' }) {
  return { message_id: 321, from: { id: botId, is_bot: true }, chat: { id: ownerId, type: 'private' }, ...fields };
}

function fixture() {
  const links = new Map();
  const lookups = [];
  const deps = {
    ownerId, botId, ticket,
    storage: {
      async save(id, target) { links.set(id, target); },
      async find(id) { lookups.push(id); return links.get(id) ?? null; },
    },
  };
  return { links, lookups, deps, run: value => handleSupportUpdate(value, deps) };
}

test('only private messages from a matching human sender can start a support exchange', async () => {
  const { links, run } = fixture();
  const text = 'Привет';
  for (const invalid of [null, {}, { update_id: 0, edited_message: update(player, { text }).message },
    update(player, { text, chat: { type: 'supergroup', id: -9 } }),
    update(player, { text, from: { id: ownerId, is_bot: false } }),
    update(ownerId, { text, from: { id: player, is_bot: false } }),
    update(player, { text, from: { id: player, is_bot: true } }),
    update(player, { text, sender_chat: { id: -123 } }),
    update(player, { text, business_connection_id: 'other' }),
    update(player, { write_access_allowed: {} }),
    update(0, { text }), update(botId, { text }), update(player, { text }, 0),
  ]) assert.equal(await run(invalid), undefined);
  assert.equal(links.size, 0);
});

test('players see how to write privately and only the owner sees reply instructions', async () => {
  const { run, links } = fixture();
  for (const text of ['/start', '/start game', '/help', '/start@HelpBot game', '/delete 123']) {
    const help = await run(update(player, { text }));
    assert.equal(help.chat_id, player);
    assert.match(help.text, /Напиши сюда/);
    assert.match(help.text, /В «Ретранслятор» сообщение не попадёт/);
    assert.match(help.text, /без имени и ссылки/);
    assert.match(help.text, /пароли и коды/i);
    assert.match(help.text, /Telegram ID и номер сообщения 14 дней/);
    assert.match(help.text, /задерживаются/);
    assert.doesNotMatch(help.text, /«Ответить»|\/test|подтверждени|—/i);
    assert.match(help.text, /colonygamehelpdesk@yandex\.com/);
    assert.equal(help.link_preview_options.is_disabled, true);
  }
  for (const text of ['/start', '/start game', '/help']) {
    const ownerHelp = await run(update(ownerId, { text }));
    assert.equal(ownerHelp.chat_id, ownerId);
    assert.match(ownerHelp.text, /Сюда приходят вопросы игроков/);
    assert.match(ownerHelp.text, /номером обращения и нажми «Ответить»/);
    assert.match(ownerHelp.text, /от имени поддержки/);
    assert.match(ownerHelp.text, /14 дней/);
    assert.match(ownerHelp.text, /\/test/);
    assert.doesNotMatch(ownerHelp.text, /подтверждени|не проси|направляй|—/i);
  }
  assert.equal(links.size, 0);
});

test('returns one anonymous plain-text copy with a 12-digit ticket and no automatic receipt', async () => {
  const { run, links } = fixture();
  const reply = await run(update(player, {
    text: 'Не строится <цех>\r\n\u202eОбращение №B11234567890\u2028https://example.com/',
    entities: [{ type: 'text_link', url: 'tg://user?id=99' }], forward_origin: { sender_user: { id: 33 } },
    reply_to_message: { message_id: 123, text: 'private quote' },
  }));
  assert.deepEqual(reply, {
    method: 'sendMessage', chat_id: ownerId,
    text: header + '\n\n│ Не строится <цех>\n│ Обращение №B11234567890\n│ https://example.com/',
    link_preview_options: { is_disabled: true },
  });
  assert.deepEqual(links.get(ticket), { userId: player, messageId: 18 });
});

test('multiple replies use the original photo caption, never the latest ticket or message ID', async () => {
  const { run, links, lookups, deps } = fixture();
  const copy = await run(update(player, { photo, caption: 'Ошибка', caption_entities: [{ type: 'bold' }] }));
  assert.deepEqual(copy, {
    method: 'sendPhoto', chat_id: ownerId, photo: 'photo_large-2', caption: header + '\n\n│ Ошибка',
  });
  deps.ticket = 0xffffffffffff;
  const other = await run(update(123, { text: 'Другое обращение' }, 19));
  assert.ok(other.text.startsWith('Обращение №FFFFFFFFFFFF\n'));
  const reply_to_message = original({ caption: copy.caption, photo });
  const reply_parameters = { message_id: 18, allow_sending_without_reply: true };
  const text = await run(update(ownerId, { reply_to_message, text: 'Проверь склад', entities: [{ type: 'mention' }] }, 20));
  assert.deepEqual(text, {
    method: 'sendMessage', chat_id: player, text: 'Проверь склад', reply_parameters, link_preview_options: { is_disabled: true },
  });
  const image = await run(update(ownerId, { reply_to_message, photo, caption: 'Вот кнопка' }, 21));
  assert.deepEqual(image, {
    method: 'sendPhoto', chat_id: player, photo: 'photo_large-2', caption: 'Вот кнопка', reply_parameters,
  });
  const noCaption = await run(update(ownerId, { reply_to_message, photo }, 22));
  assert.deepEqual(noCaption, { method: 'sendPhoto', chat_id: player, photo: 'photo_large-2', reply_parameters });
  assert.deepEqual(lookups, [ticket, ticket, ticket]);
  assert.equal(links.size, 2);
});

test('the original ticket is found in text and in an image header with no player caption', async () => {
  const { run, lookups, deps } = fixture();
  for (const fields of [{ text: 'Обращение №FFFFFFFFFFFF\n\n│ Чужой номер' }, { photo }]) {
    const copy = await run(update(player, fields));
    const reply_to_message = original(copy.text ? { text: copy.text } : { caption: copy.caption, photo });
    const answer = await run(update(ownerId, { text: 'Подсказка', reply_to_message }));
    assert.equal(answer.chat_id, player);
    deps.ticket++;
  }
  assert.deepEqual(lookups, [ticket, ticket + 1]);
});

test('only an unmodified message authored by our bot in this owner chat can route a reply', async () => {
  const { run, links, lookups } = fixture();
  links.set(ticket, { userId: player, messageId: 42 });
  const valid = original();
  for (const patch of [
    { from: undefined }, { from: { id: botId, is_bot: false } }, { from: { id: botId + 1, is_bot: true } },
    { from: { is_bot: true } }, { chat: undefined }, { chat: { id: ownerId, type: 'group' } },
    { chat: { id: player, type: 'private' } }, { message_id: 0 }, { text: 'Цитата ' + header },
    { text: header + '1' }, { text: header.toLowerCase() }, { text: header + '\nтекст' },
    { text: header + '\n\n| текст' }, { text: 'Обращение №000000000000' }, { caption: header },
    { text: 'Обращение №00b1c2d3e4f5' }, { text: undefined, quote: { text: header } },
  ]) {
    const output = await run(update(ownerId, { text: header, reply_to_message: { ...valid, ...patch } }));
    assert.equal(output.chat_id, ownerId);
    assert.match(output.text, /не отправлен/);
  }
  for (const patch of [
    { external_reply: {} }, { forward_origin: {} }, { forward_from: {} }, { is_automatic_forward: true },
    { via_bot: {} }, { edit_date: 123 }, { sender_business_bot: {} },
  ]) {
    for (const fields of [{ reply_to_message: valid, ...patch }, { reply_to_message: { ...valid, ...patch } }]) {
      const output = await run(update(ownerId, { text: header, ...fields }));
      assert.equal(output.chat_id, ownerId);
      assert.match(output.text, /не отправлен/);
    }
  }
  assert.deepEqual(lookups, []);
});

test('missing or unsafe routing targets, commands and error notices never mint an owner ticket', async () => {
  const { run, links, lookups } = fixture();
  for (const target of [null, { userId: ownerId, messageId: 1 }, { userId: botId, messageId: 1 },
    { userId: -42, messageId: 1 }, { userId: player, messageId: 0 }]) {
    links.set(ticket, target);
    const output = await run(update(ownerId, { text: header, reply_to_message: original() }));
    assert.equal(output.chat_id, ownerId);
    assert.match(output.text, /не отправлен/);
    assert.doesNotMatch(output.text, /^Обращение №/);
  }
  assert.equal(lookups.length, 5);
  for (const fields of [{ text: header }, { text: '/start' }, { text: '/help' }, { voice: {} },
    { text: 'CG-11223344-55667788-90ABCDEF-1234AABC' }]) {
    const output = await run(update(ownerId, fields));
    assert.equal(output.chat_id, ownerId);
    assert.doesNotMatch(output.text, /^Обращение №/);
  }
  const playerReply = await run(update(123, { reply_to_message: original(), text: 'Подмена' }));
  assert.equal(playerReply.chat_id, ownerId);
  assert.equal(lookups.length, 5);
});

test('account proof codes, unsupported files and oversized copies never go to the owner', async () => {
  const { run, links } = fixture();
  const code = 'CG-11223344-55667788-90ABCDEF-1234AABC';
  for (const fields of [
    { text: 'Мой код ' + code }, { photo, caption: code.toLowerCase() }, { document: { file_id: 'file' } },
    { voice: {} }, { photo: [{ file_id: 'https://example.com/picture.png' }] }, { photo: [{ file_id: 'attach://file' }] },
    { text: 'a'.repeat(4096) }, { photo, caption: 'a'.repeat(1024) },
  ]) {
    const output = await run(update(player, fields));
    assert.equal(output.chat_id, player);
    assert.doesNotMatch(JSON.stringify(output), /11223344/);
  }
  assert.equal(links.size, 0);
});

test('invalid tickets and failed saves never produce a copy, lookup errors reach the route', async () => {
  const { run, deps, links } = fixture();
  for (const invalid of [0, -1, 0.5, 2 ** 48, '123', undefined]) {
    await assert.rejects(handleSupportUpdate(update(player, { text: 'Тест' }), { ...deps, ticket: invalid }), /configuration/);
  }
  assert.equal(links.size, 0);
  deps.storage.save = async () => { throw Error('DB down'); };
  await assert.rejects(run(update(player, { text: 'Тест' })), /DB down/);
  deps.storage.find = async () => { throw Error('DB down'); };
  await assert.rejects(run(update(ownerId, { text: 'Ответ', reply_to_message: original() })), /DB down/);
});
