import { minuteStory, type MinuteGame } from './minute-story';
import type { SupplyProjectState } from './supply-projects';

function chapter(project: SupplyProjectState | undefined) {
  if (!project) return null;
  if (project.completed === true) return { count: 3, next: null };
  const index = project.stageIndex;
  const stage = project.stages?.[index];
  if (!Number.isSafeInteger(index) || index < 0 || index >= 3 || !stage?.name) return null;
  return { count: index, next: { name: stage.name, ready: project.ready === true } };
}

/** The route and the district can be supplied in either order, even before the polar story.
 * A filled shipment is not a new entry until the corresponding stage reward is claimed.
 */
export function addressStory(game: MinuteGame) {
  const supply = game.supplyProjects;
  if (!supply?.available || !Array.isArray(supply.projects) || !minuteStory(game)?.complete) return null;
  const route = chapter(supply.projects.find(item => item.id === 'cargo_route'));
  const district = chapter(supply.projects.find(item => item.id === 'dawn_district'));
  if (!route || !district) return null;
  return {
    cargo: route.count, dawn: district.count,
    complete: !route.next && !district.next,
    unlocked: supply.unlocked,
    branches: [
      { id: 'cargo_route', ...route },
      { id: 'dawn_district', ...district },
    ] as const,
  };
}
