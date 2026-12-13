import { createHash, randomBytes } from 'node:crypto';
import { closeSync, constants, openSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { SupportTarget } from './support-bot';

const MINUTE = 60_000;
const LINK_TTL = 14 * 24 * 60 * MINUTE;
const UPDATE_TTL = 48 * 60 * MINUTE;
const LEASE = 90_000;
type Claim = 'ok' | 'limited' | 'duplicate' | 'busy';

function validTicket(ticket: number) {
  return Number.isSafeInteger(ticket) && ticket > 0 && ticket < 2 ** 48;
}

// Each webhook handler owns its connection. A reclaimed update cannot be released by its old handler.
export function openSupportStore(directory: string, scope: string) {
  if (!directory || !scope) throw new Error('Missing support store directory or scope');
  const file = join(directory, 'support.sqlite');
  closeSync(openSync(file, constants.O_CREAT | constants.O_RDWR | constants.O_NOFOLLOW, 0o600));
  const db = new DatabaseSync(file);
  const key = createHash('sha256').update(scope).digest();
  const holder = randomBytes(16);
  try {
    db.exec(`
      PRAGMA busy_timeout = 1500;
      PRAGMA secure_delete = ON;
      CREATE TABLE IF NOT EXISTS tickets (
        scope BLOB, ticket INTEGER, user_id INTEGER NOT NULL, message_id INTEGER NOT NULL,
        expires INTEGER NOT NULL, PRIMARY KEY(scope, ticket)
      ) STRICT;
      CREATE INDEX IF NOT EXISTS tickets_expiry ON tickets(expires);
      CREATE TABLE IF NOT EXISTS updates (
        scope BLOB, update_id INTEGER, created INTEGER NOT NULL, sender BLOB,
        holder BLOB, lease_until INTEGER, PRIMARY KEY(scope, update_id)
      ) STRICT;
      CREATE INDEX IF NOT EXISTS updates_age ON updates(created);
      CREATE INDEX IF NOT EXISTS recent_senders ON updates(created) WHERE sender IS NOT NULL;
    `);
  } catch (error) {
    db.close();
    throw error;
  }

  function acquire(id: number, senderHash: string, isOwner: boolean): Claim {
    const now = Date.now();
    db.prepare('DELETE FROM tickets WHERE expires <= ?').run(now);
    db.prepare('DELETE FROM updates WHERE created <= ?').run(now - UPDATE_TTL);
    db.prepare('UPDATE updates SET sender = NULL WHERE sender IS NOT NULL AND created <= ?').run(now - MINUTE);
    const existing = db.prepare('SELECT lease_until FROM updates WHERE scope = ? AND update_id = ?').get(key, id);
    if (existing) {
      // NULL is terminal, zero is an explicit retry. Retries reuse their original rate-limit slot.
      if (existing.lease_until === null) return 'duplicate';
      if (Number(existing.lease_until) > now) return 'busy';
      db.prepare('UPDATE updates SET holder = ?, lease_until = ? WHERE scope = ? AND update_id = ?')
        .run(holder, now + LEASE, key, id);
      return 'ok';
    }

    const sender = isOwner ? null : createHash('sha256').update(senderHash).digest();
    const limited = sender && db.prepare('SELECT 1 FROM updates WHERE scope = ? AND sender = ? LIMIT 1 OFFSET 7')
      .get(key, sender);
    db.prepare('INSERT INTO updates (scope, update_id, created, sender, holder, lease_until) VALUES (?, ?, ?, ?, ?, ?)')
      .run(key, id, now, limited ? null : sender, limited ? null : holder, limited ? null : now + LEASE);
    return limited ? 'limited' : 'ok';
  }

  function release(id: number, until: number | null) {
    db.prepare('UPDATE updates SET holder = NULL, lease_until = ? WHERE scope = ? AND update_id = ? AND holder = ?')
      .run(until, key, id, holder);
  }

  return {
    async save(ticket: number, target: SupportTarget) {
      if (!validTicket(ticket)) throw new RangeError('Invalid support ticket');
      const now = Date.now();
      const result = db.prepare(`INSERT INTO tickets VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(scope, ticket) DO UPDATE SET user_id = excluded.user_id, message_id = excluded.message_id,
          expires = excluded.expires WHERE expires <= ? OR (user_id = excluded.user_id AND message_id = excluded.message_id)`)
        .run(key, ticket, target.userId, target.messageId, now + LINK_TTL, now);
      if (!result.changes) throw new Error('Conflicting support ticket');
    },
    async find(ticket: number): Promise<SupportTarget | null> {
      if (!validTicket(ticket)) return null;
      const row = db.prepare('SELECT user_id, message_id FROM tickets WHERE scope = ? AND ticket = ? AND expires > ?')
        .get(key, ticket, Date.now());
      return row ? { userId: Number(row.user_id), messageId: Number(row.message_id) } : null;
    },
    claim(updateId: number, senderHash: string, isOwner: boolean): Claim {
      db.exec('BEGIN IMMEDIATE');
      try {
        const status = acquire(updateId, senderHash, isOwner);
        db.exec('COMMIT');
        return status;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    done(updateId: number) { release(updateId, null); },
    retry(updateId: number) { release(updateId, 0); },
    close() { if (db.isOpen) db.close(); },
  };
}
