import { describe, expect, it } from 'vitest';
import { LEVELS } from '../src/core/levels';
import { at, buildMaze, Cell, CHERRY, COLS, Food, GATE, MAZE_COUNT, ROWS, START } from '../src/core/mazes';
import { DX, DY, Sim, START_LIVES, type Dir, type Stick } from '../src/core/sim';

const DT = 1 / 60;
const run = (sim: Sim, seconds: number, stick: Stick = null): void => {
  for (let t = 0; t < seconds; t += DT) sim.step(DT, stick);
};
/** Partida em andamento, com os fantasmas presos em casa. */
const quiet = (level = 0): Sim => {
  const sim = new Sim(level);
  run(sim, 2.3);
  for (const g of sim.ghosts) Object.assign(g, { mode: 'house', wait: 1e9, fx: 9, fy: 9 });
  return sim;
};
const put = (sim: Sim, x: number, y: number, dir: Dir): void => void Object.assign(sim.player, { x, y, dir, p: 0 });

describe('labirintos', () => {
  for (let m = 0; m < MAZE_COUNT; m++) {
    it(`${m + 1}: tudo alcançável, sem beco nem praça`, () => {
      const { cells, food } = buildMaze(m);
      const open = (x: number, y: number): boolean => y >= 0 && y < ROWS && cells[at(x, y)] === Cell.Floor;
      const field = new Sim(LEVELS.findIndex((l) => l.maze === m)).distances(START.x, START.y);
      for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
        if (!open(x, y)) continue;
        expect(field[at(x, y)], `${x},${y}`).toBeGreaterThanOrEqual(0);
        expect(DX.filter((dx, d) => open(x + dx, y + DY[d])).length, `${x},${y}`).toBeGreaterThan(1);
        expect(open(x + 1, y) && open(x, y + 1) && open(x + 1, y + 1), `${x},${y}`).toBe(false);
      }
      expect(food.filter((f) => f === Food.Power).length).toBe(4);
      expect(open(CHERRY.x, CHERRY.y) && open(GATE.x, GATE.y)).toBe(true);
    });
  }
});

describe('manche', () => {
  it('segurar para um lado faz uma curva só', () => {
    const sim = quiet();
    put(sim, 7, 3, 1); // corredor longo para leste; a descida seguinte fica à direita, na coluna 12
    run(sim, 1.8, 'right');
    expect(sim.player.dir).toBe(2);
    run(sim, 0.1, 'right');
    expect(sim.player.dir).toBe(2);
  });

  it('para na parede e sai dela com o manche seguro', () => {
    const sim = quiet();
    put(sim, 3, 1, 3);
    run(sim, 1.5);
    expect(sim.moving).toBe(false);
    expect([sim.player.x, sim.player.y]).toEqual([1, 1]);
    run(sim, 0.4, 'left');
    expect(sim.player.dir).toBe(2);
    expect(sim.moving).toBe(true);
  });

  it('puxar para trás dá meia-volta no meio do corredor', () => {
    const sim = quiet();
    put(sim, 7, 19, 3);
    run(sim, 0.5);
    run(sim, 0.1, 'down');
    expect(sim.player.dir).toBe(1);
  });

  it('atravessa o túnel', () => {
    const sim = quiet();
    put(sim, 2, 9, 3);
    run(sim, 1.5);
    expect(sim.player.x).toBeGreaterThan(12);
  });
});

describe('regras', () => {
  it('bola grande permite engolir fantasmas em sequência', () => {
    const sim = quiet();
    put(sim, 1, 3, 0);
    run(sim, 0.5);
    expect(sim.fright).toBeGreaterThan(0);
    const score = sim.score;
    for (const id of [1, 2]) {
      Object.assign(sim.ghosts[id], { ...sim.player, mode: 'normal', frightened: true });
    }
    sim.step(DT, null);
    expect(sim.score - score).toBeGreaterThanOrEqual(600);
    expect(sim.ghosts[1].mode).toBe('eyes');
    run(sim, 8);
    expect(['normal', 'leaving']).toContain(sim.ghosts[1].mode);
    expect(sim.ghosts[1].frightened).toBe(false);
  });

  it('encostar num fantasma custa uma vida e acaba no fim delas', () => {
    const sim = quiet();
    for (let life = START_LIVES - 1; life >= 0; life--) {
      Object.assign(sim.ghosts[0], { ...sim.player, mode: 'normal' });
      sim.step(DT, null);
      expect(sim.lives).toBe(life);
      run(sim, 4.3);
    }
    expect(sim.status).toBe('over');
  });

  it('a cereja aparece e vale pontos', () => {
    const sim = quiet();
    sim.eaten = Math.ceil(sim.maze.total / 4) - 1;
    run(sim, 0.7);
    expect(sim.cherry).toBeGreaterThan(0);
    const score = sim.score;
    put(sim, CHERRY.x, CHERRY.y, 3);
    sim.step(DT, null);
    expect(sim.score - score).toBe(100);
    expect(sim.cherries).toBe(1);
  });
});
