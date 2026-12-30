import { expect, it } from 'vitest';
import { botSteer } from '../src/core/bot';
import { LEVELS } from '../src/core/levels';
import { Sim } from '../src/core/sim';

const DT = 1 / 60;

/** Um robô joga a fase até limpá-la, sem nunca sair dos corredores. */
export function botClears(level: number): void {
  it(`${level + 1} ${LEVELS[level].name}: o robô limpa a fase`, () => {
    const sim = new Sim(level, { score: 0, lives: 60 });
    let steps = 0;
    for (; steps < 900 * 60 && sim.status !== 'clear'; steps++) {
      if (steps % 6 === 0) botSteer(sim);
      sim.step(DT, null);
      const p = Sim.position(sim.player);
      if (!sim.isOpen(Math.floor(p.x), Math.floor(p.y))) throw new Error(`fora do corredor em ${p.x}, ${p.y}`);
      sim.events.length = 0;
    }
    expect(sim.status).toBe('clear');
  }, 30000);
}
