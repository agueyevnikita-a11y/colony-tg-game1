'use client';

import { GameIcon } from '@/components/GameIcon';
import { minuteStory, type MinuteGame } from '@/lib/game/minute-story';
import '@/app/minute-journal.css';

type Props = { hasAddress?: boolean; journalRef?: React.Ref<HTMLDetailsElement>; game: MinuteGame; busy: boolean; onAction: (action: string) => void };

export function MinuteJournal({ game, busy, onAction, journalRef, hasAddress }: Props) {
  const story = minuteStory(game);
  if (!story) return null;
  const action = story.next?.action;
  const headline = story.complete ? 'Сверка завершена' : story.module ? 'Кто ответил с поверхности?'
    : story.camp ? 'Часы бура шли точно' : 'Куда пропала минута?';
  return <details className="gameDetails minuteJournal" ref={journalRef}>
    <summary>
      <svg viewBox="0 0 42 36" width="42" height="36" fill="none" stroke="currentColor"
        strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="18" cy="18" r="14" />
        <path d="M18 8v2m0 16v2M8 18h2m8-5v5l-4 3" />
        <path d="M22 18h3l2-5 3 10 3-10 2 5h5" stroke="#efcb8c" />
      </svg>
      <span><small>Минута до высадки · {story.complete ? 3 : story.module ? 2 : story.camp ? 1 : 0}/3</small>{headline}</span>
    </summary>
    <div className="minuteLog">
      <p><strong>Диспетчер</strong>Пилот передал позывной в момент посадки. Бур записал его на минуту раньше. Чьи часы соврали?</p>
      <p><strong>Старший смены</strong>На полюсе есть старый приёмник. Он записал весь эфир в день высадки.</p>
      {story.camp && <p><strong>Разведочный лагерь</strong>Нашли приёмник. Его часы совпадают с часами бура до секунды.</p>}
      {story.module && <p><strong>Научный модуль</strong>Убрали шум двигателей. С борта пришли три коротких сигнала. Четвёртый шёл снизу.</p>}
      {story.complete && <>
        <div className="minuteRecord">
          <strong>Полярная лаборатория · Часы сверены</strong>
          <p>За минуту до касания посадочный маяк под рудной жилой передал наш позывной. При посадке пилот повторил его.</p>
        </div>
        <p><strong>Пилот</strong>Теперь вспомнил. Так маяк отвечал на наш запрос. Четвёртый удар означал «Площадка свободна».</p>
      </>}
      {story.complete && hasAddress && <button type="button" className="miniButton" disabled={busy} onClick={() => onAction('address')}>
        Читать «Первый адрес»<GameIcon name="arrow" size={16} />
      </button>}
      {story.complete && game.supplyProjects?.available && game.supplyProjects.projects.some(item => !item.completed) &&
        <button type="button" className="miniButton" disabled={busy} onClick={() => onAction('supply_picker')}>
          Выбрать следующий проект<GameIcon name="arrow" size={16} />
        </button>}
      {story.next && <div className="minuteNext">
        <p>{story.next.note}</p>
        {action && <button className="miniButton" type="button" disabled={busy} onClick={() => onAction(action.id)}>
          {action.label}<GameIcon name="arrow" size={16} />
        </button>}
      </div>}
    </div>
  </details>;
}
