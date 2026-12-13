'use client';

import { useState } from 'react';
import '@/app/pulse-aligner.css';

type Props = { solved: boolean; analyzed: boolean; onSolve: () => void };

// Times are grid divisions. Only the three calls are used for alignment.
const calls = [6, 9, 13];
const reply = 16;
const limit = 4;
const x = (tick: number) => 10 + tick * 14;

function trace(ticks: number[], baseline: number, weak = false) {
  let d = 'M6 ' + baseline;
  ticks.forEach((tick, i) => {
    const center = x(tick);
    const height = weak && tick === reply - 1 ? 7 : [19, 13, 17, 15][i];
    d += ` H${center - 7} l2 -2 2 5 L${center} ${baseline - height} l2 ${height + 9} 2 -13 2 5 1 -1`;
  });
  return d + ' H266';
}

export function PulseAligner({ solved, analyzed, onSolve }: Props) {
  const [offset, setOffset] = useState(2);
  const [hint, setHint] = useState(false);
  const shift = solved ? 0 : offset;
  const helmet = calls.map(tick => tick + shift);
  const matches = calls.filter(tick => helmet.includes(tick));
  const aligned = matches.length === calls.length;
  const revealed = solved && analyzed;
  const lower = revealed ? [...helmet, reply - 1] : helmet;
  const upper = [...calls, reply];

  function move(step: number) {
    setHint(false);
    setOffset(value => Math.max(-limit, Math.min(limit, value + step)));
  }

  return <div className="pulseAligner" data-pulse-matches={matches.length}>
    <svg viewBox="0 0 272 126" role="img"
      aria-label={`Полюс. Импульсы на делениях ${upper.join(', ')}. Каска Лиды. Импульсы на делениях ${lower.join(', ')}.`}>
      <g stroke="#284553" strokeWidth=".7">
        {Array.from({ length: 19 }, (_, i) => <path key={i} d={`M${x(i)} 22v35m0 27v35`} />)}
        {[26, 40, 54, 88, 102, 116].map(y => <path key={y} d={`M6 ${y}h260`} />)}
      </g>
      {matches.map(tick => <g key={tick} transform={`translate(${x(tick)} 0)`} fill="#91f4be">
        <rect x="-5" y="21" width="10" height="96" rx="4" opacity=".1" />
        <path d="M0 43v49" stroke="#91f4be" strokeDasharray="2 3" />
        <path d="M-3 69l2 2 4-5" fill="none" stroke="#91f4be" strokeWidth="1.7" />
      </g>)}
      <g fontSize="13" fontWeight="650">
        <text x="8" y="15" fill="#91eff0">Полюс</text>
        <text x="8" y="77" fill="#ffd38d">Каска Лиды</text>
      </g>
      <g fill="none" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round">
        <path d={trace(upper, 40)} stroke="#91eff0" />
        <path d={trace(lower, 102, revealed)} stroke="#ffd38d" />
        <circle cx={x(reply)} cy="25" r="4" stroke="#91eff0" />
        {revealed && <g stroke="#ffd38d">
          <circle cx={x(reply - 1)} cy="95" r="4" />
          <path d={`M${x(reply)} 48v36m-14-26v26`} strokeWidth="1" strokeDasharray="2 3" />
          <path d={`M${x(reply)} 70h-14l4-4m-4 4 4 4`} />
        </g>}
      </g>
    </svg>
    <div className="pulseReadout" role="status" aria-atomic="true">
      <strong>Совпадения · {matches.length} из 3</strong>
      {!solved && <span>Сдвиг {shift > 0 ? '+' : ''}{shift}</span>}
      {solved ? <span data-pulse-solved>Записи совмещены</span> : hint && <span data-pulse-hint>
        Первый удар на каске звучит {shift > 0 ? 'позже. Сдвинь запись влево.' : 'раньше. Сдвинь запись вправо.'}
      </span>}
      {revealed && <span data-pulse-reply>На каске слабый четвёртый импульс пришёл на одно деление раньше.</span>}
    </div>
    {!solved && <>
      <span>{aligned ? 'Все три пика совпали. Проверь запись.' : 'Сдвинь нижнюю запись, чтобы совместить первые три пика.'}</span>
      <div className="pulseButtons">
        <button type="button" data-pulse-left aria-label="Сдвинуть влево" disabled={shift <= -limit} onClick={() => move(-1)}>←</button>
        <button type="button" data-pulse-right aria-label="Сдвинуть вправо" disabled={shift >= limit} onClick={() => move(1)}>→</button>
        <button type="button" data-pulse-check onClick={() => aligned ? onSolve() : setHint(true)}>Проверить</button>
      </div>
    </>}
  </div>;
}
