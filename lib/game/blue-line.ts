import { cityGridSize, HQ_UPGRADES } from './config';
import { DECOR_CATALOG } from './decor';

export type RoadCell = { x: number; y: number };
export type RoadSite = RoadCell & { id: string; type: string; status: string; level: number | string };
export type RoadCity = {
  gridSize: number;
  buildings: readonly RoadSite[];
  decor: readonly (RoadCell & { type: string })[];
};
export type BlueLine = {
  mineId: string; homeId: string;
  from: RoadCell; to: RoadCell;
  /** Interior cells only, in walking order from the mine to the habitat. */
  path: RoadCell[];
  missing: RoadCell[];
  cost: number;
};

const maxGrid = cityGridSize(Math.max(...Object.keys(HQ_UPGRADES).map(Number)));

function inside(cell: RoadCell, size: number) {
  return Number.isInteger(cell?.x) && Number.isInteger(cell.y)
    && cell.x >= 0 && cell.y >= 0 && cell.x < size && cell.y < size;
}

export function blueLineSites(city: RoadCity): { mines: RoadSite[]; homes: RoadSite[] } {
  const size = city?.gridSize;
  const empty = { mines: [], homes: [] };
  if (!Number.isInteger(size) || size < 1 || size > maxGrid
    || !Array.isArray(city.buildings) || !Array.isArray(city.decor)) return empty;

  // Ambiguous snapshots must never produce a payable quote.
  const occupied = new Set<number>();
  for (const cell of [...city.buildings, ...city.decor]) {
    if (!inside(cell, size)) return empty;
    const index = cell.y * size + cell.x;
    if (occupied.has(index)) return empty;
    occupied.add(index);
  }
  const ids = new Set<string>();
  const mines: RoadSite[] = [], homes: RoadSite[] = [];
  for (const site of city.buildings) {
    if (typeof site.id !== 'string' || !site.id || ids.has(site.id)) return empty;
    ids.add(site.id);
    if ((site.status !== 'active' && site.status !== 'upgrading')
      || !Number.isSafeInteger(Number(site.level)) || Number(site.level) < 1) continue;
    if (site.type === 'mine' || site.type === 'deep_mine') mines.push(site);
    if (site.type === 'habitat') homes.push(site);
  }
  return { mines, homes };
}

export function blueLine(city: RoadCity, mineId: string, homeId: string): BlueLine | null {
  const { mines, homes } = blueLineSites(city);
  const mine = mines.find(site => site.id === mineId), home = homes.find(site => site.id === homeId);
  if (!mine || !home) return null;

  const size = city.gridSize, count = size * size;
  const index = ({ x, y }: RoadCell) => y * size + x;
  const cell = (i: number) => ({ x: i % size, y: Math.floor(i / size) });
  const start = index(mine), end = index(home);
  const blocked = new Set(city.buildings.map(index)), roads = new Set<number>();
  blocked.delete(start);
  blocked.delete(end);
  for (const item of city.decor) (item.type === 'road' ? roads : blocked).add(index(item));

  // Dijkstra on at most 64 cells. One new panel outweighs the entire length
  // of any simple path. Row-major ties make previews independent of SQL order.
  const distance = Array<number>(count).fill(Infinity);
  const previous = Array<number>(count).fill(-1);
  distance[start] = 0;
  while (true) {
    let current = -1, best = Infinity;
    for (let i = 0; i < count; i++) {
      if (distance[i] < best && !blocked.has(i)) {
        current = i;
        best = distance[i];
      }
    }
    if (current < 0) return null;
    if (current === end) break;
    blocked.add(current);
    const { x, y } = cell(current);
    for (const neighbor of [{ x: x - 1, y }, { x: x + 1, y }, { x, y: y - 1 }, { x, y: y + 1 }]) {
      if (!inside(neighbor, size)) continue;
      const next = index(neighbor);
      const score = best + 1 + (next === end || roads.has(next) ? 0 : count);
      if (!blocked.has(next) && score < distance[next]) {
        distance[next] = score;
        previous[next] = current;
      }
    }
  }

  const path: RoadCell[] = [];
  for (let i = previous[end]; i !== start; i = previous[i]) path.push(cell(i));
  path.reverse();
  const missing = path.filter(point => !roads.has(index(point)));
  return { mineId, homeId, from: cell(start), to: cell(end), path, missing, cost: missing.length * DECOR_CATALOG.road.credits };
}

function sameCell(expected: RoadCell, actual: unknown) {
  return actual !== null && typeof actual === 'object' && 'x' in actual && 'y' in actual
    && actual.x === expected.x && actual.y === expected.y;
}

function samePath(expected: RoadCell[], actual: unknown) {
  return Array.isArray(actual) && actual.length === expected.length
    && expected.every((cell, i) => sameCell(cell, actual[i]));
}

export function sameBlueLine(plan: BlueLine, body: unknown): boolean {
  const quote = body as Partial<BlueLine> | null;
  return !!quote && quote.mineId === plan.mineId && quote.homeId === plan.homeId && quote.cost === plan.cost
    && sameCell(plan.from, quote.from) && sameCell(plan.to, quote.to)
    && samePath(plan.path, quote.path) && samePath(plan.missing, quote.missing);
}

/** Recompute against the locked city, then return only server-derived values. */
export function confirmBlueLine(city: RoadCity, body: unknown): BlueLine {
  const quote = body as Partial<BlueLine> | null;
  if (typeof quote?.mineId !== 'string' || typeof quote.homeId !== 'string') {
    throw new Error('Сначала выбери шахту и жилой модуль');
  }
  const plan = blueLine(city, quote.mineId, quote.homeId);
  if (plan && !plan.missing.length) throw new Error('Шахта и дом уже соединены. Платить за настил не нужно.');
  if (!plan || !sameBlueLine(plan, quote)) {
    throw new Error('Маршрут изменился. Открой карту и проверь путь заново.');
  }
  return plan;
}
