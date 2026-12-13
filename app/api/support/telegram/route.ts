import { createHmac } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { matchesWebhookSecret } from '@/lib/server/telegram-api';
import { handleSupportUpdate } from '@/lib/server/support-bot';
import { openSupportStore } from '@/lib/server/support-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'private, no-store' };
const empty = (status = 200) => new Response(null, { status, headers });

async function config() {
  const directory = process.env.COLONY_SUPPORT_DIR;
  const data = process.env.COLONY_SUPPORT_DATA;
  if (!directory || !data) return;
  const raw = JSON.parse(await readFile(join(directory, 'bot.json'), 'utf8'));
  const { ownerId, botId, secret, username } = raw;
  if (username !== 'ColonyHelpBot' || !Number.isSafeInteger(botId) || botId <= 0 ||
      !Number.isSafeInteger(ownerId) || ownerId <= 0 || botId === ownerId ||
      !process.env.ADMIN_TELEGRAM_IDS?.split(',').some(id => id.trim() === String(ownerId)) ||
      typeof secret !== 'string' || !/^[a-zA-Z0-9_-]{32,128}$/.test(secret) ||
      secret === process.env.TELEGRAM_WEBHOOK_SECRET) return;
  return { directory, data, ownerId, botId, secret, username };
}

// Never publish a chat link before the owner verified private message delivery.
export async function GET() {
  try {
    const cfg = await config();
    if (cfg && (await readFile(join(cfg.directory, 'published'), 'utf8')).trim() === String(cfg.botId)) {
      return Response.json({ username: cfg.username }, { headers });
    }
  } catch { /* Email stays available while support is offline. */ }
  return Response.json({ username: null }, { headers });
}

async function body(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) throw new Error('Empty request');
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 256 * 1024) { await reader.cancel(); throw new Error('Update too large'); }
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } finally { reader.releaseLock(); }
}

// Telegram executes the one returned method. No outbound connection, game token or game DB required.
export async function POST(request: Request) {
  const incoming = request.headers.get('x-telegram-bot-api-secret-token');
  if (!incoming) return empty(401);
  const cfg = await config().catch(() => undefined);
  if (!cfg) return empty(503);
  if (!matchesWebhookSecret(incoming, cfg.secret)) return empty(401);
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) return empty(415);
  let update;
  try { update = await body(request); } catch { return empty(400); }
  const id = update?.update_id;
  const message = update?.message;
  const sender = message?.from?.id;
  if (!Number.isSafeInteger(id) || id < 0 || !Number.isSafeInteger(sender) || sender <= 0 ||
      message.chat?.type !== 'private' || message.chat.id !== sender || message.from.is_bot !== false) return empty();
  const hash = (key: string) => createHmac('sha256', cfg.secret).update(key).digest();
  const ticket = hash('case:' + id + ':' + sender + ':' + message.message_id).readUIntBE(0, 6) || 1;
  let storage;
  try {
    storage = openSupportStore(cfg.data, cfg.botId + ':' + cfg.ownerId);
    const status = storage.claim(id, hash('sender:' + sender).toString('hex'), sender === cfg.ownerId);
    if (status === 'busy') return empty(503);
    if (status === 'duplicate') return empty();
    if (status === 'limited') return Response.json({
      method: 'sendMessage', chat_id: sender, text: 'Слишком много сообщений подряд. Подожди минуту и отправь последнее ещё раз.',
    }, { headers });
    const answer = await handleSupportUpdate(update, { ownerId: cfg.ownerId, botId: cfg.botId, ticket, storage });
    const response = answer ? Response.json(answer, { headers }) : empty();
    storage.done(id);
    return response;
  } catch {
    // Let Telegram retry. Never write messages, tokens or chat identifiers to logs.
    try { storage?.retry(id); } catch { /* An abandoned lease expires automatically. */ }
    return empty(503);
  } finally { storage?.close(); }
}
