'use client';

import { GameIcon } from '@/components/GameIcon';
import { addressStory } from '@/lib/game/address-story';
import type { MinuteGame } from '@/lib/game/minute-story';
import '@/app/address-journal.css';

type Props = {
  game: MinuteGame;
  busy: boolean;
  journalRef?: React.Ref<HTMLDetailsElement>;
  onAction: (key: string) => void;
  onShift?: () => void;
};

const letters = {
  cargo_route: {
    title: 'Лунный грузовой маршрут', author: 'Пилот',
    entries: [
      'Пришлось отвести под ящик две ячейки на площадке. А весит он меньше моего шлема.',
      'Прогнал ящик через сканер на перевалочном узле. Внутри узкая доска и синий карандаш.',
      'Первый конвой прибыл. Снял с ящика ремень, а под ним подпись. «Саша, семь лет».',
    ],
  },
  dawn_district: {
    title: 'Жилой район «Рассвет»', author: 'Бригадир Лида',
    entries: [
      'Только залили основание, а дочка уже спрашивает, какой у нас адрес. Обвела ей на плане первый дом.',
      'Ставим жилые модули. Дочка велела оставить у двери свободную полоску стены. У неё там важное дело.',
      'Повесили табличку «Рассвет, дом 1». Саша с утра сидит у окна. Ждёт посылку с Земли.',
    ],
  },
};

export function AddressJournal({ game, busy, journalRef, onAction, onShift }: Props) {
  const story = addressStory(game);
  if (!story) return null;
  const { cargo, dawn, complete, branches, unlocked } = story;
  return <details className="gameDetails addressJournal" ref={journalRef}>
    <summary>
      <svg width="42" height="36" viewBox="0 0 42 36" fill="none" stroke="currentColor"
        strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M4 11h28v20H4zM4 11l14 11 14-11M4 31l10-12m18 12L22 19" />
        <path d="M21 10l9-7 9 7m-15-2v9h12V8" fill="#1a3543" stroke="#ffce90" />
        <path d="M29 17v-5h3v5" stroke="#ffce90" />
      </svg>
      <span><small>Первый адрес · {cargo + dawn}/6</small>{complete ? 'Посылка вручена' : 'Кому доставить посылку?'}</span>
    </summary>
    <div className="addressLog">
      <p>С Земли прислали длинный ящик. На крышке детским почерком выведено «В наш дом на Луне». Ни улицы, ни номера.</p>
      {!complete && <small>{cargo + dawn === 0 && 'Начни с любого проекта. '}Каждая награда за этап открывает письмо.</small>}
      {branches.map(({ id, count, next }) => {
        const { title, author, entries } = letters[id];
        return <div className="addressBranch" data-address-branch={id} key={id}>
          <div className="addressHeading">
            <strong>{title}</strong><span>{count}/3</span>
          </div>
          {count > 0 && <>
            <small>{author}</small>
            <ol>{entries.slice(0, count).map((entry, index) =>
              <li key={index} data-address-entry={id + '-' + (index + 1)}>{entry}</li>)}</ol>
          </>}
          {next && (next.ready || unlocked) && <button type="button" className="miniButton" data-address-action={id}
            disabled={busy} onClick={() => onAction(id)}>
            <span>{next.ready ? 'К награде' : 'К поставке'} · {next.name}</span><GameIcon name="arrow" size={15} />
          </button>}
        </div>;
      })}
      {!unlocked && branches.some(branch => branch.next && !branch.next.ready) &&
        <small>Для новых поставок нужен работающий логистический центр. Полученные письма сохранены.</small>}
      {cargo < 3 && dawn < 3 && <button type="button" className="miniButton" data-address-action="supply_picker"
        disabled={busy} onClick={() => onAction('supply_picker')}>
        Сравнить проекты<GameIcon name="arrow" size={15} />
      </button>}
      {complete && <>
        <div className="addressFinale" data-address-finale>
          <strong>«Рассвет», дом 1</strong>
          <p>Саша приложила к стене старый дверной косяк. На нём целая лесенка карандашных чёрточек.</p>
          <p>«Мам, измерь меня! Только погоди, я ботинки сниму. А то сразу на три сантиметра вырасту».</p>
        </div>
        <button type="button" className="miniButton" data-address-action="research" disabled={busy} onClick={() => onAction('research')}>
          К исследованиям<GameIcon name="arrow" size={15} />
        </button>
      </>}
      {onShift && <button type="button" className="miniButton" data-address-action="firstShift" disabled={busy} onClick={onShift}>
        К первой смене<GameIcon name="arrow" size={15} />
      </button>}
    </div>
  </details>;
}
