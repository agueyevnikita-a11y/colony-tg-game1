import { firstFlight, type FlightSnapshot } from './first-flight';
import type { SupplyProjectState, SupplyProjectsState } from './supply-projects';
import { TUTORIAL_STEPS } from './tutorial';

export type MinuteGame = {
  tutorial?: { completed?: boolean; step?: number; total?: number };
  research?: { completed?: readonly string[] };
  stats?: { expeditions_completed?: number | string; expeditions_started?: number | string };
  state?: { hq_level?: number | string };
  expeditions?: FlightSnapshot;
  flags?: { expeditions?: boolean };
  unlocks?: { expeditions?: { unlocked?: boolean } };
  supplyProjects?: SupplyProjectsState | null;
  offlineDemo?: boolean;
};

type Next = {
  note: string;
  action?: { id: 'polar_lab' | 'upgrade_hq' | 'building:logistics' | 'build_logistics'; label: string };
};

function nextStep(supply: MinuteGame['supplyProjects'], project?: SupplyProjectState): Next {
  if (!supply?.available || !project || !project.stages?.[project.stageIndex]) {
    return { note: 'Сводка снабжения пока недоступна. Проверь журнал позже.' };
  }
  const stage = project.stages[project.stageIndex].name;
  // Completed deliveries can still be claimed during a logistics upgrade.
  if (project.ready) return {
    note: 'Всё для этапа «' + stage + '» доставлено. Забери награду, чтобы получить запись станции.',
    action: { id: 'polar_lab', label: 'К награде этапа' },
  };
  if (supply.lockReason === 'hq') return {
    note: 'Для поставок на полюс нужна база уровня ' + supply.requiredHq + '.',
    action: { id: 'upgrade_hq', label: 'К центру колонии' },
  };
  if (supply.lockReason === 'logistics' && !supply.logistics) return {
    note: 'Построй логистический центр, чтобы отправить оборудование на полюс.',
    action: { id: 'build_logistics', label: 'Выбрать место для центра' },
  };
  if (!supply.unlocked && supply.logistics) return {
    note: 'Поставки продолжатся, когда в логистическом центре закончатся работы.',
    action: { id: 'building:logistics', label: 'Проверить стройку' },
  };
  return {
    note: 'Этап «' + stage + '». В проект «Полярная лаборатория» можно отправлять ресурсы частями.',
    action: { id: 'polar_lab', label: 'К поставкам на полюс' },
  };
}

/** Rebuild the log from the same settled flight and claimed supply stages as the game.
 * Reading, reopening and navigating never create a project or issue a reward.
 */
export function minuteStory(game: MinuteGame) {
  const { tutorial, research, stats, supplyProjects } = game;
  const total = Number(tutorial?.total) > 0 ? Number(tutorial?.total) : TUTORIAL_STEPS.length;
  const completed = research?.completed;
  if (!tutorial || !(tutorial.completed || Number(tutorial.step) >= total)
    || !Array.isArray(completed) || !completed.includes('basic_theory') || !completed.includes('extraction_ai')) return null;
  const flight = firstFlight({
    expeditions: game.expeditions, started: stats?.expeditions_started, completed: stats?.expeditions_completed,
    hqLevel: Number(game.state?.hq_level), now: Date.now(), launches: game.flags?.expeditions !== false,
    unlocked: game.unlocks?.expeditions?.unlocked ?? completed.includes('expedition_protocols'),
  });
  if (flight.kind !== 'done') return null;

  const demo = game.offlineDemo === true;
  const project = demo ? undefined : supplyProjects?.projects?.find(item => item.id === 'polar_lab');
  const done = project?.completed === true;
  const next: Next | null = demo
    ? { note: 'В полной игре отправь оборудование в Полярную лабораторию, чтобы сверить часы.' }
    : done ? null : nextStep(supplyProjects, project);
  return {
    camp: done || Number(project?.stageIndex) >= 1,
    module: done || Number(project?.stageIndex) >= 2,
    complete: done,
    next,
  };
}
