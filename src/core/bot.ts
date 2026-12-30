import { at, Food, wrapX } from './mazes';
import { DX, DY, opposite, type Dir, type Sim } from './sim';

const DIRS: Dir[] = [0, 1, 2, 3];

/**
 * Joga sozinho: serve à demonstração do menu e aos testes. A cada esquina procura a bolinha
 * mais perto por um caminho em que nenhum fantasma chegue antes.
 */
export function botSteer(sim: Sim): void {
  const { player } = sim;
  if (sim.status !== 'playing') return;
  const danger = new Map<number, number>();
  for (const g of sim.ghosts) {
    if (!sim.isDangerous(g) || g.mode === 'house') continue;
    const p = sim.ghostPosition(g);
    const field = sim.distances(wrapX(Math.floor(p.x)), Math.floor(p.y));
    field.forEach((d, i) => { if (d >= 0) danger.set(i, Math.min(d, danger.get(i) ?? 99)); });
  }
  const px = wrapX(player.x), py = player.y;
  const from = new Map<number, Dir | null>([[at(px, py), null]]);
  const queue: [number, number, number][] = [[px, py, 0]];
  let goal: Dir | null = null, flee: Dir | null = null, safest = -1;
  for (let i = 0; i < queue.length && goal === null; i++) {
    const [x, y, d] = queue[i];
    const first = from.get(at(x, y))!;
    const margin = (danger.get(at(x, y)) ?? 99) - d;
    if (d > 0 && sim.maze.food[at(x, y)] !== Food.None) { goal = first; break; }
    if (first !== null && margin + d * 0.5 > safest) { safest = margin + d * 0.5; flee = first; }
    for (const dir of DIRS) {
      const nx = wrapX(x + DX[dir]), ny = y + DY[dir];
      if (!sim.isOpen(nx, ny) || from.has(at(nx, ny))) continue;
      if ((danger.get(at(nx, ny)) ?? 99) <= d + 1.4) continue;
      from.set(at(nx, ny), first ?? dir);
      queue.push([nx, ny, d + 1]);
    }
  }
  const pick = goal ?? flee;
  if (pick === null || pick === player.dir) return;
  if (pick === opposite(player.dir) || sim.canGo(player, pick)) sim.steer(pick);
}
