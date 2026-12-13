import { GameIcon } from '@/components/GameIcon';
import { durationText } from '@/lib/game/format';
import { minePayback, type MineSnapshot } from '@/lib/game/mine-payback';
import '@/app/mine-payback.css';

const number = (value: number) => value.toLocaleString('ru-RU', { maximumFractionDigits: 2 });
function interval(seconds: number) {
  if (!seconds) return 'уже есть';
  const rest = seconds % 60;
  return seconds > 60 && rest ? durationText(seconds - rest) + ' ' + durationText(rest) : durationText(seconds);
}

export function MinePayback({ game }: { game: MineSnapshot }) {
  const quote = minePayback(game);
  if (!quote) return null;
  const goal = quote.comparison;
  return <section className="minePayback" aria-label="Прогноз для второй шахты">
    <div className="minePaybackRates">
      <span><GameIcon name="ore" size={17} /> Добыча руды</span>
      <strong>{number(quote.before)} → {number(quote.after)}/ч (+{number(quote.added)})</strong>
    </div>
    <div>При текущих бонусах вторая шахта восполнит {number(quote.oreCost)} руды за <strong>{interval(quote.repaySeconds)}</strong> с учётом стройки{quote.extraSpace ? ', если освободить склад' : ''}.</div>
    {quote.extraSpace > 0 && <div className="minePaybackWarning">После оплаты свободно {number(quote.free)} ед. Для всей добычи освободи ещё {number(quote.extraSpace)} ед.</div>}
    {goal && <div>Руда на {goal.lab ? 'исследовательский центр' : 'базу ур. 3'}{goal.withSmelting ? ' и плавку' : ''} без новой шахты {goal.currentSeconds ? 'поступит за ' : ''}{interval(goal.currentSeconds)}, с ней накопится за {interval(goal.newSeconds)}</div>}
    <div className={quote.creditGap ? 'minePaybackWarning' : 'minePaybackBalance'}>
      После оплаты останется {number(quote.creditBalance)} кр.
      {quote.creditGap > 0 && <> На базу ур. 3 не хватит {number(quote.creditGap)} кр.</>}
    </div>
  </section>;
}
