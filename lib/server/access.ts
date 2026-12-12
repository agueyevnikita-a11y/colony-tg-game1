import crypto from 'node:crypto';
import type { Transaction } from '@/lib/server/db';

function adminIds() {
  return new Set((process.env.ADMIN_TELEGRAM_IDS ?? '').split(',').map((x) => Number(x.trim())).filter(Number.isFinite));
}

export function hashBetaCode(code: string) {
  return crypto.createHash('sha256').update(code.trim().toUpperCase()).digest('hex');
}

export async function getSystemState(tx: any) {
  // Hold the admission policy stable until the enclosing transaction commits.
  const rows = await tx<any[]>`SELECT setting_key,value FROM system_settings WHERE setting_key IN ('maintenance','beta_required') FOR SHARE`;
  const map = Object.fromEntries(rows.map((r:any)=>[r.setting_key,r.value ?? {}]));
  return {
    maintenance: { enabled: Boolean(map.maintenance?.enabled), message: String(map.maintenance?.message ?? 'COLONY временно на обслуживании.') },
    betaRequired: Boolean(map.beta_required?.enabled),
  };
}

export async function getAccessState(tx:any,userId:string|null,telegramId:number) {
  const system = await getSystemState(tx);
  const isAdmin = adminIds().has(Number(telegramId));
  const access = userId ? (await tx<any[]>`SELECT granted_at,source FROM beta_access WHERE user_id=${userId}`)[0] ?? null : null;
  const maintenanceBlocked = system.maintenance.enabled && !isAdmin;
  const betaBlocked = system.betaRequired && !isAdmin && !access;
  return {
    allowed: !maintenanceBlocked && !betaBlocked,
    isAdmin,
    maintenance: system.maintenance,
    betaRequired: system.betaRequired,
    betaAccess: Boolean(access),
    blockReason: maintenanceBlocked ? 'maintenance' : betaBlocked ? 'beta_required' : null,
  };
}

export class MaintenanceAccessError extends Error {
  constructor(readonly access: Awaited<ReturnType<typeof getAccessState>>, readonly telegramId: number) {
    super(access.maintenance.message);
    this.name = 'MaintenanceAccessError';
  }
}

export class BetaAccessError extends Error {
  constructor(readonly access: Awaited<ReturnType<typeof getAccessState>>, readonly telegramId: number) {
    super('Нужен доступ к закрытой бете');
    this.name = 'BetaAccessError';
  }
}

export async function hasBetaAccess(tx: Transaction, telegramId: number) {
  const [grant] = await tx`
    SELECT 1 FROM users u JOIN beta_access b ON b.user_id=u.id
    WHERE u.telegram_id=${telegramId} FOR SHARE OF b
  `;
  return Boolean(grant);
}

export function betaAttemptKey(telegramId: number) {
  const secret = process.env.BOT_TOKEN || (process.env.NODE_ENV === 'development' && process.env.ALLOW_DEV_AUTH === 'true' ? 'local-test-only' : undefined);
  if (!secret) throw new Error('Missing beta rate-limit secret');
  const digest = crypto.createHmac('sha256', secret).update(`colony-beta-attempt-v1:${telegramId}`).digest('hex');
  return `beta-attempt:${digest}`;
}

// Reserve one use before any profile writes. A later failure rolls it back with the player and grant.
export async function reserveBetaCode(tx: Transaction, code: string) {
  const [invite] = await tx<{ code_hash: string }[]>`
    UPDATE beta_invite_codes SET uses=uses+1
    WHERE code_hash=${hashBetaCode(code)} AND active AND uses < max_uses
      AND (expires_at IS NULL OR expires_at > clock_timestamp())
    RETURNING code_hash
  `;
  return invite?.code_hash;
}
