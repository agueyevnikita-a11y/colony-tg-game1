'use client';

import { useEffect, useState } from 'react';
import { GameIcon } from '@/components/GameIcon';
import { durationText } from '@/lib/game/format';
import '@/app/construction-status.css';

type Props = {
  building: { status: string; completes_at?: string | null; updated_at?: string; created_at?: string };
  busy: boolean;
  onRefresh: () => void;
};

export function ConstructionStatus(props: Props) {
  const { building } = props;
  if (building.status !== 'building' && building.status !== 'upgrading') return null;
  return <ConstructionTimer key={building.completes_at} {...props} />;
}

function ConstructionTimer({ building, busy, onRefresh }: Props) {
  const [now, setNow] = useState(() => Date.now());
  const end = Date.parse(building.completes_at ?? '');
  const start = Date.parse(building.updated_at ?? building.created_at ?? '');
  const running = end > now;
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [running]);

  if (!running) return <div className="constructionStatus">
    <p role="status">{Number.isFinite(end) ? 'Таймер завершён' : 'Время окончания неизвестно'}</p>
    <button type="button" className="action" disabled={busy} onClick={onRefresh}>
      <GameIcon name="refresh" size={17} />Проверить готовность
    </button>
  </div>;

  const seconds = Math.ceil((end - now) / 1000);
  const progress = start < end ? Math.max(0, (now - start) / (end - start) * 100) : null;
  const minutes = Math.floor(seconds / 60);
  const time = minutes > 0 && minutes < 60 ? `${minutes} мин. ${seconds % 60} сек.` : durationText(seconds);
  return <div className="constructionStatus">
    <div className="constructionCountdown">
      <GameIcon name="clock" size={18} /><span>Осталось</span><strong role="timer">{time}</strong>
    </div>
    {progress !== null && <div className="constructionProgress" role="progressbar" aria-label="Готовность здания" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.floor(progress)}><i style={{ width: `${progress}%` }} /></div>}
    <p>Работы продолжатся и вне игры.</p>
  </div>;
}
