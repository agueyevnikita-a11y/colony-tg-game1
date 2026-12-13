import React from 'react';
import { createRoot } from 'react-dom/client';
import { createTutorialDemo } from './tutorial-demo.js';
import Home from '@/app/page';
import { Sandbox } from './offline-link.js';

function freshSession(id) {
  sandboxClock.reset();
  return { instance: createTutorialDemo(Date.now()), id };
}

class Guard extends React.Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed
      ? <div className="demoFailed" role="alert">Не удалось открыть этот раздел. Нажми «Начать заново», чтобы вернуться к обучению.</div>
      : this.props.children;
  }
}

function timeReport(before, after, seconds) {
  if (seconds === 8 * 3600) return after.returnReport
    ? 'Прошло 8 часов. Отчёт о смене на карте города.' : 'Прошло 8 часов.';
  const events = [seconds === 3600 ? 'Прошёл 1 час' : 'Прошло 5 минут'];
  if (before.expeditions?.runs.some(run => run.status === 'active' &&
    after.expeditions?.runs.some(next => next.id === run.id && (next.status === 'event' || next.status === 'ready')))) {
    events.push('Разведка вернулась. Проверь груз в экспедициях.');
  }
  const research = before.research.active;
  if (research && after.research.completed.includes(research.research_key)) {
    const item = after.research.catalog.find(t => t.key === research.research_key);
    events.push('Изучено «' + item.name + '»', item.effectText);
  }
  for (const building of after.buildings) {
    if (building.status !== 'active' || before.buildings.find(b => b.id === building.id)?.status === 'active') continue;
    const name = after.catalog.find(b => b.type === building.type)?.name;
    if (name) events.push(name + ' · ур. ' + building.level + ' ✓');
  }
  for (const [key, name] of [['parts', 'Детали'], ['ore', 'Руда'], ['energy', 'Энергия'], ['credits', 'Кредиты'], ['science', 'Наука']]) {
    const amount = after.state[key] - before.state[key];
    if (amount > 0) events.push(name + ' +' + amount);
  }
  return events.join(' · ');
}

function Demo() {
  const [session, replace] = React.useState(() => freshSession(1));
  const [notice, setNotice] = React.useState('');
  const [confirm, setConfirm] = React.useState(false);
  const instance = session.instance;
  const game = React.useSyncExternalStore(instance.subscribe, instance.getState);
  const delay = React.useRef(null);
  const show = text => {
    setNotice(text);
    window.clearTimeout(delay.current);
    delay.current = window.setTimeout(() => setNotice(''), 3800);
  };
  const advance = React.useCallback(seconds => {
    sandboxClock.advance(seconds);
    instance.advance(seconds);
  }, [instance]);
  React.useEffect(() => {
    const timer = window.setInterval(() => advance(1), 1000);
    return () => {
      window.clearInterval(timer);
      window.clearTimeout(delay.current);
    };
  }, [advance]);
  const restart = () => {
    setConfirm(false);
    setNotice('');
    replace(freshSession(session.id + 1));
    window.scrollTo({ top: 0, behavior: 'auto' });
  };
  const quickAdvance = seconds => {
    const before = instance.getState();
    advance(seconds);
    show(timeReport(before, instance.getState(), seconds));
  };
  const constrain = event => {
    const button = event.target.closest?.('button.tab') ?? event.target.closest?.('button.sectionTab');
    if (button && /^(Магазин|Связи|Рынок)/.test(button.getAttribute('aria-label') || button.textContent.trim())) {
      event.preventDefault();
      event.stopPropagation();
      show('Этот раздел доступен в полной игре. В демо можно строить, торговать, изучать технологии и отправляться в локальную разведку.');
    }
  };
  return <>
    <header className="playBar">
      <div className="playRow">
        {confirm ? <>
          <span>Сбросить прогресс?</span>
          <button type="button" className="playBoost" onClick={() => setConfirm(false)}>Отмена</button>
          <button type="button" className="playReset" onClick={restart}>Сбросить</button>
        </> : <>
          <span><strong>{game.tutorial.completed ? 'Обучение пройдено' : 'Демо обучения'}</strong>Без сохранения</span>
          <button type="button" className="playBoost" title="Пропустить пять минут игрового времени" onClick={() => quickAdvance(300)}>+5 мин</button>
          {game.tutorial.completed && <>
            <button type="button" className="playBoost" title="Пропустить час игрового времени" onClick={() => quickAdvance(3600)}>+1 ч</button>
            <button type="button" className="playBoost playMorning" title="Пропустить восемь часов и посмотреть отчёт на карте" onClick={() => quickAdvance(8 * 3600)}>+8 ч</button>
          </>}
          <button type="button" className="playReset" onClick={() => setConfirm(true)}>Начать заново</button>
        </>}
      </div>
      {notice && <div className="playNotice" role="status">{notice}</div>}
    </header>
    <div onClickCapture={constrain}>
      <Guard key={session.id}><Sandbox.Provider value={instance}><Home /></Sandbox.Provider></Guard>
    </div>
  </>;
}

document.addEventListener('click', event => {
  const link = event.target.closest?.('a');
  if (link && !(link.getAttribute('href') || '').startsWith('#')) event.preventDefault();
}, true);
createRoot(document.querySelector('.playRoot')).render(<Demo />);
