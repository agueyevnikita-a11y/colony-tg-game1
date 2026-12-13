'use client';

import { GameIcon } from '@/components/GameIcon';
import type { FirstFlight } from '@/lib/game/first-flight';
import type { ResearchConfig } from '@/lib/game/research';
import '@/app/signal-journal.css';

type Props = {
  colonyName?: string;
  journalRef?: React.Ref<HTMLDetailsElement>;
  tutorialStep: number;
  conditionMet: boolean;
  graduated: boolean;
  labStatus: string;
  completed: ReadonlySet<string>;
  catalog: readonly ResearchConfig[];
  flight: FirstFlight;
  centerPending: boolean;
  busy: boolean;
  target?: string | null;
  onPlanChange?: (key: string) => void;
  onAction: (action: string) => void;
  onRefresh: () => void;
};

// Reconstruct the log from confirmed milestones, including for players who joined before the story.
// The reports are fiction. No local save, deadline, random drop or extra reward is required.
export function SignalJournal({ journalRef, colonyName, tutorialStep, conditionMet, graduated, labStatus, completed,
  catalog, flight, centerPending, busy, target, onPlanChange, onAction, onRefresh }: Props) {
  const reached = (index: number) => graduated || tutorialStep > index || (tutorialStep === index && conditionMet);
  const theory = graduated && completed.has('basic_theory');
  const mine = theory && completed.has('extraction_ai');
  const surveyed = theory && flight.kind === 'done';
  const airborne = ['active', 'ready', 'event'].includes(flight.kind);
  const chapter = theory ? 3 : graduated ? 2 : 1;
  const callSign = colonyName?.trim() ? `«${colonyName.trim()}»` : 'нашей колонии';
  const entries = [
    { source: 'Шахта', text: 'Ночная смена жалуется на стук в наушниках. Проверим связь при запуске первой плавки.' },
  ];
  let headline = 'В шахте слышен странный стук';
  let objective = reached(1) ? 'Запусти первую плавку, чтобы проверить связь.' : 'Построй цех и запусти первую плавку.';
  if (reached(2)) {
    entries.push({ source: 'Литейный цех', text: 'При запуске печи самописец поймал три коротких импульса. Потом тишина. Может, помехи от плавки?' });
    headline = 'Датчики цеха поймали три импульса';
    objective = 'Для второй записи нужен приёмник торгового узла.';
  }
  if (reached(3)) {
    entries.push({ source: 'Торговый узел', text: 'Тот же ритм на грузовой частоте. Сверили часы. Узел слышит импульсы чуть раньше цеха.' });
    headline = 'Узел слышит сигнал раньше цеха';
    objective = 'Выполни первый контракт и улучши базу до уровня 2. Тогда можно будет построить исследовательский центр.';
  }
  if (reached(4)) {
    headline = 'Первая зацепка в журнале рейсов';
    entries.push({ source: 'Диспетчер', text: 'Пилот первого грузового рейса слышал стук ещё на подлёте. Я запросил архив шахты за день высадки.' });
    objective = graduated ? 'Построй исследовательский центр, чтобы прочитать архив шахты.'
      : reached(5) ? 'Забери награду за обучение.' : 'Улучши базу до уровня 2 и забери награду за обучение.';
  }
  if (graduated && labStatus === 'building') objective = 'Дождись исследовательского центра. В нём прочитаем архив шахты.';
  if (graduated && (labStatus === 'active' || labStatus === 'upgrading' || theory)) {
    entries.push({ source: 'Архив шахты', text: 'Нашли запись с первого бура. На ней те же три удара. В тот день цеха ещё не было.' });
    headline = 'Запись старше самого цеха';
    objective = 'Изучи «Прикладную ксенологию», чтобы сравнить записи.';
  }
  if (theory) {
    entries.push({ source: 'Лаборатория', text: 'Наложили записи друг на друга. После каждого третьего импульса остаётся пауза. Будто кто-то ждёт ответа.' });
    headline = 'Кто ждёт ответа после третьего удара?';
    if (mine) {
      entries.push({ source: 'Карта жил', text: 'Сверили показания буров. Чем ближе к одной из рудных жил, тем короче пауза. На самой жиле мы услышали четвёртый удар.' });
      headline = 'В глубине шахты услышали четвёртый удар';
      if (flight.kind === 'research' || flight.kind === 'build' || flight.kind === 'launch') {
        entries.push({ source: 'Старший смены', text: 'Остановили все буры. Стук остался. Попроси пилота включить самописец за городской чертой.' });
      }
    }
    if (surveyed) {
      entries.push({ source: 'Отчёт экспедиции', text: 'За пределами города в паузе слышен слабый четвёртый импульс. Он приходит со стороны нашей шахты.' });
      headline = 'Четвёртый импульс идёт из шахты';
    }
    if (mine && surveyed) {
      entries.push({ source: 'Расшифровка', text: `Совместили обе записи. Четвёртый импульс повторяет посадочный позывной ${callSign}. Но первый бур записал его за минуту до передачи.` });
      headline = 'В записи узнали наш позывной';
    }
    objective = mine && surveyed ? 'Обе проверки закончены. Записи остались в журнале колонии.'
      : surveyed ? 'Сравни отчёт с картой рудных жил. Для этого изучи «Адаптивную добычу».'
      : flight.kind === 'unavailable' ? (mine ? 'Проверка в шахте закончена. Источник четвёртого удара скрыт в рудной жиле.' : 'Изучи «Адаптивную добычу» и проверь, где шахтёры слышат сигнал громче всего.')
      : flight.kind === 'refresh' ? 'Обнови данные экспедиции, чтобы проверить состояние вылета и маршрутов.'
      : airborne ? 'Забери добычу после возвращения аппарата. Тогда мы сможем сверить записи. Редкая находка не нужна.'
      : mine ? 'Осталось проверить сигнал за городом. Отправь аппарат в экспедицию и забери добычу.'
      : 'Проверь сигнал в шахте или за городом. Для расшифровки нужны обе записи. Порядок выбираешь ты.';
  }
  const research = (key: string, label: string) => {
    const item = catalog.find(entry => entry.key === key);
    if (!item || !onPlanChange) return null;
    const pinned = target === key;
    return <button type="button" className="miniButton" disabled={busy} onClick={() => pinned ? onAction(`research:${key}`) : onPlanChange(key)}>
      <GameIcon name={key === 'extraction_ai' ? 'ore' : 'rocket'} size={18} />
      <span>{label}<small>{pinned ? 'Открыть' : 'Выбрать цель'} «{item.name}»</small></span>
      <GameIcon name="arrow" size={14} />
    </button>;
  };
  const build = flight.kind === 'build' && !centerPending;
  return <details ref={journalRef} className="gameDetails signalJournal" data-story-chapter={chapter}>
    <summary>
      <svg viewBox="0 0 42 30" width="42" height="30" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true">
        <path d="M0 16h4l2-10 3 19 2-9h3l2-13 3 24 2-11h3l2-10 3 19 2-9h3" />
        <path d={mine || surveyed ? 'M34 16h1l2-6 2 11 1-5h2' : 'M34 16h8'} stroke="#f4cb89" />
      </svg>
      <span><small>Три импульса · Глава {chapter} из 3</small>{headline}</span>
    </summary>
    <div className="signalLog">
      <h3>Журнал смены</h3>
      <ol>{entries.map(entry => <li key={entry.source}><strong>{entry.source}</strong>{entry.text}</li>)}</ol>
      <p>{objective}</p>
      {theory && <div className="signalRoutes">
        {!mine && research('extraction_ai', 'Проверить шахту')}
        {flight.kind === 'research' && research('expedition_protocols', 'Проверить за городом')}
        {(flight.kind === 'refresh' || flight.kind === 'build' || flight.kind === 'launch' || airborne) && <button type="button" className="miniButton" disabled={busy}
          onClick={flight.kind === 'refresh' ? onRefresh : () => onAction(build ? 'build_expedition_center' : 'expeditions')}>
          <GameIcon name="rocket" size={18} /><span>{build ? 'Выбрать место для центра экспедиций' : flight.kind === 'refresh' ? 'Обновить данные вылета' : 'К экспедициям'}</span><GameIcon name="arrow" size={14} />
        </button>}
      </div>}
    </div>
  </details>;
}
