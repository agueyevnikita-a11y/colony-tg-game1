export type TelegramWebApp = {
  initData: string;
  initDataUnsafe?: { start_param?: string; user?: { id: number; first_name: string } };
  version?: string;
  isActive?: boolean;
  viewportStableHeight?: number;
  ready: () => void;
  expand: () => void;
  isVersionAtLeast?: (version: string) => boolean;
  onEvent?: (event: string, handler: () => void) => void;
  offEvent?: (event: string, handler: () => void) => void;
  openInvoice?: (url: string, cb?: (status: string) => void) => void;
  openTelegramLink?: (url: string) => void;
  requestWriteAccess?: (cb?: (granted: boolean) => void) => void;
  BackButton?: { show: () => void; hide: () => void; onClick: (cb: () => void) => void; offClick: (cb: () => void) => void };
  HapticFeedback?: { impactOccurred: (style: string) => void };
};

declare global {
  interface Window { Telegram?: { WebApp: TelegramWebApp } }
}

export function telegramHeaders(initData: string, development: boolean): Record<string, string> {
  if (!initData && !development) throw new Error('Откройте COLONY из Telegram, чтобы войти в колонию.');
  return { 'content-type': 'application/json', ...(initData ? { 'x-telegram-init-data': initData } : { 'x-dev-user-id': '10001' }) };
}

export function botAppLink(username: string | undefined, startParam?: string): string | null {
  const bot = username?.trim().replace(/^@/, '') ?? '';
  if (!/^[a-z][a-z\d_]{4,31}$/i.test(bot) || !/bot$/i.test(bot) || /replace[_-]?me|replace[_-]?with|change[_-]?me|placeholder|your[_-]|example/i.test(bot)) return null;
  if (startParam !== undefined && !/^[a-zA-Z0-9_-]{1,512}$/.test(startParam)) return null;
  return `https://t.me/${bot}?startapp=${startParam ? encodeURIComponent(startParam) : ''}`;
}

export function playerStartParam(kind: 'ref' | 'city', id: unknown): string | undefined {
  return typeof id === 'string' && id.length === 36 && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)
    ? `${kind}_${id.toLowerCase()}` : undefined;
}

/** Old shared links remain readable; new links contain only the game's UUID. */
export function cityStartTarget(startParam: unknown): { userId: string } | { telegramId: number } | undefined {
  if (typeof startParam !== 'string' || !startParam.startsWith('city_')) return;
  const value = startParam.slice(5);
  const canonical = playerStartParam('city', value);
  if (canonical) return { userId: canonical.slice(5) };
  if (!/^[1-9]\d*$/.test(value) || /\s/.test(value)) return;
  const telegramId = Number(value);
  return Number.isSafeInteger(telegramId) ? { telegramId } : undefined;
}

export function supportsTelegram(app: TelegramWebApp | undefined, minimumVersion: string): boolean {
  if (!app?.initData) return false;
  if (app.isVersionAtLeast) return app.isVersionAtLeast(minimumVersion);
  const actual = (app.version ?? '0').split('.').map(Number);
  const wanted = minimumVersion.split('.').map(Number);
  for (let i = 0; i < Math.max(actual.length, wanted.length); i++) {
    if ((actual[i] ?? 0) !== (wanted[i] ?? 0)) return (actual[i] ?? 0) > (wanted[i] ?? 0);
  }
  return true;
}

/** Request only from an explicit gesture; late SDK callbacks cannot revive a cancelled attempt. */
export function requestTelegramWriteAccess(app: TelegramWebApp | undefined, signal?: AbortSignal, timeoutMs = 30_000): Promise<boolean> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new Error('Запрос разрешения отменён.')); return; }
    if (!app?.requestWriteAccess || !supportsTelegram(app, '6.9')) {
      reject(new Error('Разрешение на сообщения доступно внутри актуального Telegram.')); return;
    }
    let settled = false;
    const finish = (granted: boolean, error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
      if (error) reject(error); else resolve(granted);
    };
    const cancel = () => finish(false, new Error('Запрос разрешения отменён.'));
    const timer = setTimeout(() => finish(false, new Error('Telegram пока не ответил. Повтори запрос разрешения.')), timeoutMs);
    signal?.addEventListener('abort', cancel, { once: true });
    try { app.requestWriteAccess(granted => finish(granted === true)); }
    catch { finish(false, new Error('Не удалось запросить разрешение. Обнови Telegram и попробуй снова.')); }
  });
}

/** Resolve even when the SDK CDN is unavailable; the launch gate can retry it. */
export function waitForTelegram(signal: AbortSignal, timeoutMs = 8_000, read = () => window.Telegram?.WebApp): Promise<TelegramWebApp | undefined> {
  return new Promise((resolve) => {
    let timer: ReturnType<typeof setTimeout>;
    const started = Date.now();
    const finish = (app?: TelegramWebApp) => { clearTimeout(timer); signal.removeEventListener('abort', onAbort); resolve(app); };
    const onAbort = () => finish();
    const check = () => {
      if (signal.aborted) return finish();
      const app = read();
      if (app || Date.now() - started >= timeoutMs) return finish(app);
      timer = setTimeout(check, 100);
    };
    signal.addEventListener('abort', onAbort, { once: true });
    check();
  });
}

// A loading hint only. The API still verifies the signed Telegram payload.
// Reloads may use launch parameters cached by the Telegram WebApp SDK.
export function hasTelegramLaunch(hash: string, cached: () => string | null): boolean {
  if (/(?:^#|[?&])tgWebAppData=[^&]+/.test(hash)) return true;
  try {
    const data = JSON.parse(cached() ?? 'null')?.tgWebAppData;
    return typeof data === 'string' && data.length > 0;
  } catch {
    return false;
  }
}

export function loadTelegramForLaunch(retry = false) {
  if (window.Telegram?.WebApp) return true;
  if (!hasTelegramLaunch(window.location.hash, () => window.sessionStorage.getItem('__telegram__initParams'))) return false;
  const previous = document.getElementById('telegram-sdk');
  if (previous && !retry) return true;
  previous?.remove();
  const script = document.createElement('script');
  script.id = 'telegram-sdk';
  script.src = 'https://telegram.org/js/telegram-web-app.js?63';
  script.referrerPolicy = 'no-referrer';
  script.async = true;
  document.head.append(script);
  return true;
}

export async function shareTelegramLink(link: string, text: string, app: TelegramWebApp | undefined, browser: Pick<Navigator, 'share' | 'clipboard'>): Promise<'shared' | 'copied' | 'cancelled' | 'manual'> {
  if (supportsTelegram(app, '6.1') && app?.openTelegramLink) {
    try { app.openTelegramLink(`https://t.me/share/url?${new URLSearchParams({ url: link, text })}`); return 'shared'; } catch { /* Try browser sharing below. */ }
  }
  if (browser.share) {
    try { await browser.share({ text, url: link }); return 'shared'; }
    catch (error) { if (error instanceof Error && error.name === 'AbortError') return 'cancelled'; }
  }
  try {
    if (!browser.clipboard?.writeText) return 'manual';
    await browser.clipboard.writeText(link);
    return 'copied';
  } catch { return 'manual'; }
}
