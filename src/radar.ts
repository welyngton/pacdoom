import { at, Cell, CHERRY, COLS, Food, ROWS } from './core/mazes';
import type { Sim } from './core/sim';
import { cssColor } from './gfx/view';

/** Mapa do labirinto que gira com o jogador: o que está à frente fica sempre para cima. */
export class Radar {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly walls = document.createElement('canvas');
  private built: Sim | null = null;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
  }

  private build(sim: Sim, cell: number, neon: string): void {
    const { cells } = sim.maze, c = this.walls;
    c.width = COLS * cell;
    c.height = ROWS * cell;
    const g = c.getContext('2d')!;
    g.fillStyle = 'rgba(4,6,14,.8)';
    g.fillRect(0, 0, c.width, c.height);
    g.strokeStyle = neon;
    g.lineWidth = Math.max(1, cell * 0.2);
    g.lineCap = 'round';
    g.beginPath();
    const open = (x: number, y: number): boolean => y >= 0 && y < ROWS && x >= 0 && x < COLS && cells[at(x, y)] !== Cell.Wall;
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
      if (!open(x, y)) continue;
      const l = x * cell, t = y * cell, r = l + cell, b = t + cell;
      if (!open(x, y - 1)) { g.moveTo(l, t); g.lineTo(r, t); }
      if (!open(x, y + 1)) { g.moveTo(l, b); g.lineTo(r, b); }
      if (x > 0 && !open(x - 1, y)) { g.moveTo(l, t); g.lineTo(l, b); }
      if (x < COLS - 1 && !open(x + 1, y)) { g.moveTo(r, t); g.lineTo(r, b); }
    }
    g.stroke();
  }

  draw(sim: Sim, clock: number, neon: string): void {
    const { canvas, ctx } = this, css = canvas.clientWidth;
    if (!css) return;
    const size = Math.round(css * Math.min(2, devicePixelRatio || 1)), cell = size / (ROWS + 0.6);
    if (canvas.width !== size) {
      canvas.width = canvas.height = size;
      this.built = null;
    }
    if (this.built !== sim) {
      this.build(sim, cell, neon);
      this.built = sim;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, size, size);
    ctx.translate(size / 2, size / 2);
    ctx.rotate(-sim.yaw);
    ctx.translate((-COLS * cell) / 2, (-ROWS * cell) / 2);
    ctx.drawImage(this.walls, 0, 0);
    const dot = (x: number, y: number, r: number): void => {
      ctx.beginPath();
      ctx.arc(x * cell, y * cell, r * cell, 0, 7);
      ctx.fill();
    };
    ctx.fillStyle = '#ffd9a0';
    const blink = Math.floor(clock * 5) % 2 === 0;
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
      const f = sim.maze.food[at(x, y)];
      if (f === Food.Dot) dot(x + 0.5, y + 0.5, 0.13);
      else if (f === Food.Power && blink) dot(x + 0.5, y + 0.5, 0.4);
    }
    if (sim.cherry > 0) {
      ctx.fillStyle = blink ? '#ff2030' : '#ff9090';
      dot(CHERRY.x + 0.5, CHERRY.y + 0.5, 0.5);
    }
    for (const g of sim.ghosts) {
      const p = sim.ghostPosition(g), eyes = g.mode === 'eyes' || g.mode === 'entering';
      ctx.fillStyle = eyes ? '#ffffff' : g.frightened ? (sim.fright < 2 && blink ? '#ffffff' : '#4060ff') : cssColor(g.id);
      dot(p.x, p.y, eyes ? 0.25 : 0.58);
    }
    const p = sim.playerPosition();
    ctx.translate(p.x * cell, p.y * cell);
    ctx.rotate(sim.yaw);
    ctx.fillStyle = '#ffe020';
    ctx.strokeStyle = '#000';
    ctx.lineWidth = cell * 0.15;
    ctx.beginPath();
    ctx.moveTo(0, -cell * 0.95);
    ctx.lineTo(cell * 0.68, cell * 0.7);
    ctx.lineTo(0, cell * 0.35);
    ctx.lineTo(-cell * 0.68, cell * 0.7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
}
