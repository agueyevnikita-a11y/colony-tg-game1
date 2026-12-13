import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

export async function supportConfig() {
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
export async function publishedSupportBot(): Promise<string | null> {
  try {
    const cfg = await supportConfig();
    if (cfg && (await readFile(join(cfg.directory, 'published'), 'utf8')).trim() === String(cfg.botId)) {
      return cfg.username;
    }
  } catch { /* Email stays available while support is offline. */ }
  return null;
}
