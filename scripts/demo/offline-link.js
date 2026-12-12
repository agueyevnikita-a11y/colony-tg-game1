import React from 'react';

// Only the standalone build substitutes this module for the live connection.
export const Sandbox = React.createContext(null);

export function useGameConnection() {
  const demo = React.useContext(Sandbox);
  const game = React.useSyncExternalStore(demo.subscribe, demo.getState);
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState('');
  const guard = React.useRef(false);

  const refresh = React.useCallback(async () => {
    demo.refresh();
    return demo.getState();
  }, [demo]);

  const api = React.useCallback(async (path, body = {}, background = false) => {
    if (path === '/api/session') return refresh();
    if (guard.current) throw new Error('Дождись завершения действия.');
    guard.current = true;
    if (!background) {
      setBusy(true);
      setMessage('');
    }
    try {
      return await demo.api(path, body);
    } catch (error) {
      const reason = error instanceof Error && /[А-Яа-яЁё]/.test(error.message)
        ? error.message
        : 'Это действие недоступно в демо. Следуй подсказкам на карте.';
      if (!background) setMessage(reason);
      throw new Error(reason);
    } finally {
      guard.current = false;
      if (!background) setBusy(false);
    }
  }, [demo, refresh]);

  return { game, busy, api, refresh, phase: 'ready', retry: refresh, message, setMessage, setGame: () => {}, connectionError: '' };
}
