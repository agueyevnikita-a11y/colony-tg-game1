'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { GameIcon } from './GameIcon';

// The public landing page has no Telegram identity. Only /api/session can grant entry.
export function publicAccessNotice(status: unknown) {
  if (!status || typeof status !== 'object' || !('ok' in status) || status.ok !== true
    || !('service' in status) || status.service !== 'colony'
    || !('maintenance' in status) || !('betaRequired' in status)) return '';
  if (status.maintenance === true) return 'Идут технические работы. Загляни позже.';
  if (status.maintenance !== false) return '';
  if (status.betaRequired === true) return 'Закрытый тест. Для первого входа нужен код приглашения. Если ты уже активировал код, открой игру с того же аккаунта Telegram.';
  if (status.betaRequired === false) return 'Вход через Telegram без кода приглашения.';
  return '';
}

export function PublicAccessNotice() {
  const [notice, setNotice] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 5000);
    void fetch('/api/health', { signal: controller.signal, credentials: 'omit', cache: 'no-store', redirect: 'error' })
      .then(response => response.ok ? response.json() : null)
      .then(status => { if (!controller.signal.aborted) setNotice(publicAccessNotice(status)); })
      .catch(() => { /* Keep the Telegram link usable even if the status check fails. */ })
      .finally(() => window.clearTimeout(timer));
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, []);
  return notice ? <div className="entryNotice" role="status">{notice}</div> : null;
}

type InviteProps = {
  busy: boolean;
  onRedeem: (code: string) => Promise<unknown>;
  onRefresh: () => Promise<unknown>;
};

export function InviteEntry({ busy, onRedeem, onRefresh }: InviteProps) {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [granted, setGranted] = useState(false);
  const [pending, setPending] = useState<'redeem' | 'refresh' | null>(null);
  const inFlight = useRef(false);
  const normalized = code.trim().toUpperCase();
  const valid = normalized.length >= 4 && normalized.length <= 64;
  const locked = busy || pending !== null;

  async function enter(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (locked || inFlight.current || (event && (!valid || granted))) return;
    inFlight.current = true;
    setError('');
    try {
      if (event) {
        setPending('redeem');
        await onRedeem(normalized);
        setCode('');
        setGranted(true);
      }
      setPending('refresh');
      await onRefresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Не удалось проверить доступ. Попробуй ещё раз.');
    } finally {
      inFlight.current = false;
      setPending(null);
    }
  }

  return <div className="inviteEntry">
    <h1><GameIcon name={granted ? 'city' : 'lock'} size={24} />{granted ? 'Доступ открыт' : 'Закрытый тест'}</h1>
    {granted
      ? <p role="status">Код принят. Если город не загрузился, проверь соединение и открой его ещё раз. Повторно вводить код не нужно.</p>
      : <>
        <p>Введи код из приглашения один раз. Доступ сохранится за этим аккаунтом Telegram.</p>
        <form onSubmit={enter}>
          <label htmlFor="beta-invite">Код приглашения</label>
          <input id="beta-invite" className="gateInput" type="text" required minLength={4} maxLength={64}
            autoCapitalize="characters" autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="go"
            placeholder="Вставь код" value={code} disabled={locked}
            onChange={event => { setCode(event.target.value); setError(''); }} />
          <button type="submit" className="action" disabled={locked || !valid}>
            {pending === 'redeem' ? 'Проверяем код…' : 'Активировать доступ'}
          </button>
        </form>
      </>}
    {error && <div className="notice error" role="alert">{error}</div>}
    <button className="action secondary" type="button" disabled={locked} onClick={() => void enter()}>
      {pending === 'refresh' ? 'Проверяем доступ…' : granted ? 'Открыть город' : 'Уже вводил код · проверить доступ'}
    </button>
    {!granted && <details className="gameDetails">
      <summary>Где взять код?</summary>
      <p>Код выдаёт команда игры участникам теста. Ссылка от друга сама по себе не открывает доступ. Если приглашение потерялось, напиши в поддержку.</p>
      <p>Код для обращения в поддержку не подходит для входа. Не публикуй коды в чате.</p>
    </details>}
  </div>;
}
