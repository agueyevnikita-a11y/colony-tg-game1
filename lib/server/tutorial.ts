import { TUTORIAL_STEPS, tutorialConditionMet } from '@/lib/game/tutorial';
import { grantCosmetic } from './cosmetics';
import { analyticsEvent } from './progression';
import { pushInbox } from './inbox';

export function getTutorialStateFromRows(state: any, buildings: any[], stats: any) {
  const step = Math.max(0, Math.min(TUTORIAL_STEPS.length, Number(state?.tutorial_step ?? 0)));
  const completed = step >= TUTORIAL_STEPS.length;
  const current = completed ? null : TUTORIAL_STEPS[step];
  return {
    step,
    total: TUTORIAL_STEPS.length,
    completed,
    completedAt: state?.tutorial_completed_at ?? null,
    current: current ? { ...current, conditionMet: tutorialConditionMet(step, state, buildings, stats) } : null,
    catalog: TUTORIAL_STEPS,
  };
}

export async function claimTutorialStep(tx: any, userId: string) {
  const state = (await tx<any[]>`SELECT * FROM game_states WHERE user_id=${userId} FOR UPDATE`)[0];
  if (!state) throw new Error('Игровой профиль не найден');
  const stepIndex = Number(state.tutorial_step ?? 0);
  if (stepIndex >= TUTORIAL_STEPS.length) throw new Error('Обучение уже завершено');
  const step = TUTORIAL_STEPS[stepIndex];
  const buildings = await tx<any[]>`SELECT type,level,status FROM buildings WHERE user_id=${userId}`;
  const stats = (await tx<any[]>`SELECT * FROM player_stats WHERE user_id=${userId}`)[0] ?? {};
  if (!tutorialConditionMet(stepIndex, state, buildings, stats)) throw new Error('Сначала выполни текущую задачу обучения');

  const inserted = await tx<any[]>`
    INSERT INTO tutorial_claims(user_id,step_index,step_key)
    VALUES(${userId},${stepIndex},${step.key})
    ON CONFLICT(user_id,step_index) DO NOTHING
    RETURNING step_index
  `;
  if (!inserted.length) throw new Error('Награда этого шага уже получена');
  const r = step.reward;
  await tx`
    UPDATE game_states SET
      ore=ore+${Number(r.ore ?? 0)}, energy=energy+${Number(r.energy ?? 0)}, parts=parts+${Number(r.parts ?? 0)},
      credits=credits+${Number(r.credits ?? 0)}, crystals=crystals+${Number(r.crystals ?? 0)},
      science=science+${Number(r.science ?? 0)},
      tutorial_step=tutorial_step+1,
      tutorial_completed_at=CASE WHEN tutorial_step+1 >= ${TUTORIAL_STEPS.length} THEN now() ELSE tutorial_completed_at END,
      updated_at=now()
    WHERE user_id=${userId}
  `;
  if (r.cosmeticId) await grantCosmetic(tx, userId, r.cosmeticId, `tutorial_${step.key}`);
  await analyticsEvent(tx, userId, 'tutorial_step_claimed', { step_index: stepIndex, step_key: step.key });
  if (stepIndex + 1 >= TUTORIAL_STEPS.length) {
    await pushInbox(tx,userId,{kind:'milestone',dedupeKey:'tutorial_complete',title:'Базовая подготовка завершена',body:`За завершение обучения ты получил ${r.ore} руды и ${r.science} науки. Построй исследовательский центр и изучи «Прикладную ксенологию». На карте города можно проверить, сколько деталей ещё нужно произвести.`});
  }
  return { stepIndex, step };
}
