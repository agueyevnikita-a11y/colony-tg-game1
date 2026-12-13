export type SupportTarget = { userId: number; messageId: number };
// The store is scoped to the current bot and owner. Replies never consume the mapping.
export type SupportBotStorage = {
  save(ticket: number, target: SupportTarget): Promise<void>;
  find(ticket: number): Promise<SupportTarget | null>;
};
export type SupportBotDeps = {
  ownerId: number;
  botId: number;
  ticket: number;
  storage: SupportBotStorage;
};
export type SupportBotReply = {
  chat_id: number;
  reply_parameters?: { message_id: number; allow_sending_without_reply: true };
} & (
  | { method: 'sendMessage'; text: string; link_preview_options: { is_disabled: true } }
  | { method: 'sendPhoto'; photo: string; caption?: string }
);

const email = 'colonygamehelpdesk@yandex.com';
const playerHelp = `Привет, камрад! Это поддержка Colony Games.

Зависла игра? Напиши, что ты делал перед этим. Скриншот пришли как фото. Здесь же можно оставить отзыв лично.

В общий чат ничего не попадёт. Команда увидит текст и фото без имени и ссылки на твой профиль. Если не хочешь себя выдавать, закрой ник на скриншоте. Для ответа бот хранит твой Telegram ID и номер сообщения 14 дней.

Здесь отвечает дежурный. Автоматического подтверждения не будет. Если ответа нет или вопрос касается личных данных, пиши на ${email}. Пароли и коды сюда не присылай.`;
const testLine = 'Проверка связи. Нажми «Ответить» и напиши пару слов. Ответ увидишь только ты.';
const ownerHelp = `На связи поддержка Colony Games.

Нажми «Ответить» на сообщении с номером обращения. Напиши текст или пришли скриншот как фото. Игрок увидит ответ от бота.

В течение 14 дней можно ответить несколько раз. Каждый раз выбирай исходное обращение. Подтверждения доставки не будет.

Не проси коды и пароли. По вопросам доступа и личных данных направляй на ${email}.`;

type Fields = Record<string, unknown>;
function record(value: unknown): value is Fields {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
function positiveId(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

// Keep only the visible body. Do not copy entities, reply quotes, forward origins or sender details.
function content(message: Fields): { text: string; photo?: string } | null {
  let text: string;
  let photo: string | undefined;
  if (typeof message.text === 'string' && !message.photo && message.caption === undefined) {
    text = message.text;
  } else if (Array.isArray(message.photo) && message.text === undefined) {
    const size = message.photo.at(-1);
    // sendPhoto accepts arbitrary URLs too. Only allow Telegram file IDs here.
    if (!record(size) || typeof size.file_id !== 'string' || !/^[a-zA-Z0-9_-]{1,1024}$/.test(size.file_id)) return null;
    if (message.caption !== undefined && typeof message.caption !== 'string') return null;
    photo = size.file_id;
    text = message.caption ?? '';
  } else {
    return null;
  }
  text = text.replace(/\r\n?|[\u0085\u2028\u2029]/g, '\n')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim();
  return photo || text ? { text, photo } : null;
}

function outgoing(chatId: number, text: string, photo?: string, replyId?: number): SupportBotReply {
  const reply_parameters = replyId ? { message_id: replyId, allow_sending_without_reply: true as const } : undefined;
  const destination = { chat_id: chatId, ...(reply_parameters ? { reply_parameters } : {}) };
  if (photo) return { method: 'sendPhoto', ...destination, photo, ...(text ? { caption: text } : {}) };
  return { method: 'sendMessage', ...destination, text, link_preview_options: { is_disabled: true } };
}

function indirect(message: Fields) {
  return Object.keys(message).some(key => key.startsWith('forward_') || key === 'is_automatic_forward'
    || key === 'external_reply' || key === 'via_bot' || key === 'edit_date'
    || key === 'sender_chat' || key === 'sender_business_bot' || key === 'business_connection_id');
}

// Only the bot's own original message in this owner's chat can identify a ticket.
// Never read the code from the owner's text, a quote, a forward or a supplied chat ID.
function originalTicket(message: Fields, { botId, ownerId }: SupportBotDeps) {
  const reply = message.reply_to_message;
  if (!record(reply) || !positiveId(reply.message_id) || indirect(message) || indirect(reply)) return;
  if (!record(reply.chat) || reply.chat.id !== ownerId || reply.chat.type !== 'private') return;
  if (!record(reply.from) || reply.from.is_bot !== true || reply.from.id !== botId) return;
  if (reply.text !== undefined && reply.caption !== undefined) return;
  const original = reply.text ?? reply.caption;
  if (typeof original !== 'string') return;
  const match = /^Обращение №([0-9A-F]{12})(?:\n\n│ |$)/.exec(original);
  return match ? Number.parseInt(match[1], 16) : undefined;
}

/** Telegram can execute a single method from the webhook response. No delivery result is available. */
export async function handleSupportUpdate(update: unknown, deps: SupportBotDeps): Promise<SupportBotReply | undefined> {
  if (!record(update) || !Number.isSafeInteger(update.update_id) || Number(update.update_id) < 0
    || !record(update.message) || update.edited_message !== undefined) return;
  const message = update.message;
  if (!positiveId(message.message_id) || !record(message.chat) || message.chat.type !== 'private'
    || !record(message.from) || message.from.is_bot !== false || !positiveId(message.from.id)
    || message.from.id !== message.chat.id || message.from.id === deps.botId || message.sender_chat || message.business_connection_id) return;
  if (!positiveId(deps.ownerId) || !positiveId(deps.botId) || deps.botId === deps.ownerId
    || !positiveId(deps.ticket) || deps.ticket > 0xffffffffffff) {
    throw new Error('Invalid support configuration');
  }

  const sender = message.from.id;
  const messageId = message.message_id;
  const owner = sender === deps.ownerId;
  const notify = (text: string) => outgoing(sender, text, undefined, messageId);
  const body = content(message);
  if (!body) {
    if (message.write_access_allowed) return;
    return notify('Напиши пару слов о том, что случилось. Если хочешь показать скриншот, прикрепи его как фото.');
  }
  const header = `Обращение №${deps.ticket.toString(16).toUpperCase().padStart(12, '0')}`;
  if (owner && !body.photo && body.text === '/test' && !indirect(message)) {
    await deps.storage.save(deps.ticket, { userId: sender, messageId });
    return outgoing(sender, header + '\n\n│ ' + testLine);
  }
  // /start (including /start game), /help and unknown commands never create or change a ticket.
  if (!body.photo && /^\/[a-zA-Z0-9_]+(?:@\w+)?(?:\s|$)/.test(body.text)) {
    return notify(owner ? ownerHelp : playerHelp);
  }
  if (/CG-(?:[A-F0-9]{8}-){3}[A-F0-9]{8}/i.test(body.text)) {
    return notify(`Сообщение с кодом не передано. Код из игры отправляй только на почту ${email}. Пароли и коды входа никому не сообщай.`);
  }

  if (owner) {
    const ticket = originalTicket(message, deps);
    const target = ticket ? await deps.storage.find(ticket) : null;
    if (target?.userId === sender && record(message.reply_to_message)
      && typeof message.reply_to_message.text === 'string'
      && message.reply_to_message.text.endsWith('\n\n│ ' + testLine)) {
      return outgoing(sender, 'Связь есть. Пробный ответ вернулся в этот чат.', undefined, target.messageId);
    }
    if (!target || !positiveId(target.userId) || target.userId === sender || target.userId === deps.botId || !positiveId(target.messageId)) {
      return notify('Ответ не отправлен. Нажми «Ответить» на исходном обращении игрока. Если прошло больше 14 дней, выбери более свежее сообщение.');
    }
    return outgoing(target.userId, body.text, body.photo, target.messageId);
  }

  // Preserve the distinction between the ticket header and player-supplied lines.
  const copy = body.text ? `${header}\n\n│ ${body.text.replaceAll('\n', '\n│ ')}` : header;
  if (Array.from(copy).length > (body.photo ? 1024 : 4096)) {
    return notify(body.photo
      ? 'Подпись слишком длинная. Отправь скриншот с короткой подписью, а подробности напиши отдельно.'
      : 'Сообщение слишком длинное. Раздели его на несколько частей и отправь ещё раз.');
  }
  await deps.storage.save(deps.ticket, { userId: sender, messageId });
  return outgoing(deps.ownerId, copy, body.photo);
}
