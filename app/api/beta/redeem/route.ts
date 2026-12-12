import { NextResponse } from 'next/server';
import { getInitDataFromRequest, TelegramAuthError } from '@/lib/server/telegram-auth';
import { redeemPlayerBeta } from '@/lib/server/game';
import { MaintenanceAccessError } from '@/lib/server/access';
import { AccountClosedError } from '@/lib/server/account-closure';
import { RateLimitError } from '@/lib/server/rate-limit';

export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'no-store' };

export async function POST(request: Request) {
  try {
    const auth = getInitDataFromRequest(request);
    const body = await request.json().catch(() => null);
    const code = typeof body?.code === 'string' ? body.code.trim().toUpperCase() : '';
    if (code.length < 4 || code.length > 64) {
      return NextResponse.json({ ok: false, error: 'Введите beta-код длиной от 4 до 64 символов' }, { status: 400, headers });
    }
    const result = await redeemPlayerBeta(auth.user, auth.startParam, code);
    if (!result) {
      return NextResponse.json({ ok: false, error: 'Beta-код недействителен или лимит активаций исчерпан' }, { status: 400, headers });
    }
    return NextResponse.json({ ok: true, ...result }, { headers });
  } catch (error) {
    if (error instanceof RateLimitError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 429, headers: { ...headers, 'Retry-After': String(error.retryAfterSec) } });
    }
    if (error instanceof MaintenanceAccessError || error instanceof AccountClosedError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 400, headers });
    }
    if (error instanceof TelegramAuthError) {
      return NextResponse.json({ ok: false, error: 'Откройте игру через Telegram заново.' }, { status: 401, headers });
    }
    return NextResponse.json({ ok: false, error: 'Не удалось активировать доступ. Повторите попытку позже.' }, { status: 503, headers });
  }
}
