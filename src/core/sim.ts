import { LEVELS, type LevelDef } from './levels';
import {
  at, buildMaze, Cell, CHERRY, COLS, deltaX, Food, GATE, HOUSE, ROWS, START, wrapX, type Maze,
} from './mazes';
import { Rng } from './rng';

/** Direções absolutas: 0 norte, 1 leste, 2 sul, 3 oeste. */
export type Dir = 0 | 1 | 2 | 3;
export const DX = [0, 1, 0, -1] as const;
export const DY = [-1, 0, 1, 0] as const;

/** O que o manche pede, sempre do ponto de vista de quem joga. */
export type Stick = 'up' | 'down' | 'left' | 'right' | null;

export type GhostMode = 'house' | 'leaving' | 'normal' | 'eyes' | 'entering';
export type Status = 'ready' | 'playing' | 'dying' | 'clear' | 'over';

export type SimEvent =
  | { type: 'dot' | 'power' | 'cherryShown' | 'death' | 'clear' | 'over' | 'life' | 'turn' | 'go' }
  | { type: 'cherry' | 'ghost'; points: number };

/** Quem anda de casa em casa: está em `x, y` e já percorreu `p` do caminho até a próxima. */
export interface Walker { x: number; y: number; dir: Dir; p: number }

export interface Ghost extends Walker {
  id: 0 | 1 | 2 | 3;
  mode: GhostMode;
  frightened: boolean;
  /** Posição livre, usada só dentro da casa. */
  fx: number;
  fy: number;
  wait: number;
}

export interface Popup { x: number; y: number; points: number; t: number }

export const READY_SECONDS = 2.2;
export const DYING_SECONDS = 1.9;
export const FRIGHT_WARNING = 2;
export const START_LIVES = 5;
const EXTRA_LIFE = 10000;
const CHERRY_SECONDS = 14;
const TOUCH_DISTANCE = 0.5;
/** Tempo em que um toque no manche continua valendo até a próxima esquina. */
const WANT_SECONDS = 1.1;
/** Quem vira logo depois de passar da esquina ainda consegue entrar. */
const LATE_TURN = 0.38;
const TRUCE = [9, 8, 7, 6];
const RELEASE = [0, 4, 12, 20];
const CORNERS: [number, number][] = [[COLS - 2, -1], [1, -1], [COLS - 2, ROWS], [1, ROWS]];
const SCAN: Dir[] = [0, 3, 2, 1];

export const opposite = (d: Dir): Dir => ((d + 2) & 3) as Dir;

export class Sim {
  readonly def: LevelDef;
  readonly maze: Maze;
  readonly events: SimEvent[] = [];
  readonly player: Walker = { x: START.x, y: START.y, dir: 3, p: 0 };
  readonly ghosts: Ghost[];
  status: Status = 'ready';
  /** Segundos no estado atual. */
  time = 0;
  score: number;
  lives: number;
  eaten = 0;
  cherries = 0;
  /** Segundos que restam para a cereja sumir; zero é sem cereja. */
  cherry = 0;
  fright = 0;
  popups: Popup[] = [];
  /** Distância percorrida, para a animação. */
  walked = 0;
  moving = false;
  /** Ângulo da câmera, que persegue a direção do jogador. */
  yaw: number;
  /** Salto visual de uma curva atrasada, que se desfaz aos poucos. */
  slipX = 0;
  slipY = 0;
  private want: Dir | null = null;
  private wantTime = 0;
  private lastStick: Stick = null;
  private stuck = 0;
  private freeze = 0;
  private combo = 0;
  private cherriesShown = 0;
  private wave = 0;
  private waveTime = 0;
  private scatter = true;
  private readonly rng: Rng;
  private readonly home: Int16Array;

  constructor(readonly level: number, carry: { score: number; lives: number } = { score: 0, lives: START_LIVES }) {
    this.def = LEVELS[level];
    this.maze = buildMaze(this.def.maze);
    this.score = carry.score;
    this.lives = carry.lives;
    this.rng = new Rng(level * 97 + 13);
    this.home = this.distances(GATE.x, GATE.y);
    this.ghosts = ([0, 1, 2, 3] as const).map((id) => ({ id, x: 0, y: 0, dir: 3, p: 0, mode: 'house', frightened: false, fx: 0, fy: 0, wait: 0 }));
    this.yaw = -Math.PI / 2;
    this.place();
  }

  /** Volta todos aos lugares de saída, sem repor as bolinhas. */
  private place(): void {
    Object.assign(this.player, { x: START.x, y: START.y, dir: 3, p: 0 });
    this.yaw = -Math.PI / 2;
    this.slipX = this.slipY = this.walked = 0;
    this.want = this.lastStick = null;
    this.moving = false;
    this.fright = this.freeze = this.cherry = 0;
    this.wave = this.waveTime = 0;
    this.scatter = true;
    this.popups = [];
    for (const g of this.ghosts) {
      Object.assign(g, { x: GATE.x, y: GATE.y, dir: 3, p: 0, frightened: false, wait: RELEASE[g.id], mode: g.id === 0 ? 'normal' : 'house' });
      g.fx = HOUSE.x + [0, 0, -1, 1][g.id];
      g.fy = g.id === 0 ? GATE.y : HOUSE.y;
    }
    this.enter('ready');
  }

  private enter(status: Status): void {
    this.status = status;
    this.time = 0;
  }

  isOpen(x: number, y: number): boolean {
    return y >= 0 && y < ROWS && this.maze.cells[at(x, y)] === Cell.Floor;
  }

  canGo(w: { x: number; y: number }, d: Dir): boolean {
    return this.isOpen(w.x + DX[d], w.y + DY[d]);
  }

  static position(w: Walker): { x: number; y: number } {
    return { x: w.x + DX[w.dir] * w.p + 0.5, y: w.y + DY[w.dir] * w.p + 0.5 };
  }

  ghostPosition(g: Ghost): { x: number; y: number } {
    return g.mode === 'normal' || g.mode === 'eyes' ? Sim.position(g) : { x: g.fx + 0.5, y: g.fy + 0.5 };
  }

  playerPosition(): { x: number; y: number } {
    const p = Sim.position(this.player);
    return { x: p.x + this.slipX, y: p.y + this.slipY };
  }

  /** Distância em linha reta até um fantasma, contando o túnel. */
  distanceTo(g: Ghost): number {
    const a = Sim.position(this.player), b = this.ghostPosition(g);
    return Math.hypot(deltaX(a.x, b.x), b.y - a.y);
  }

  isDangerous(g: Ghost): boolean {
    return !g.frightened && g.mode !== 'eyes' && g.mode !== 'entering';
  }

  distances(tx: number, ty: number): Int16Array {
    const out = new Int16Array(COLS * ROWS).fill(-1);
    const queue: [number, number][] = [[tx, ty]];
    out[at(tx, ty)] = 0;
    for (let i = 0; i < queue.length; i++) {
      const [x, y] = queue[i];
      for (const d of SCAN) {
        const nx = wrapX(x + DX[d]), ny = y + DY[d];
        if (!this.isOpen(nx, ny) || out[at(nx, ny)] >= 0) continue;
        out[at(nx, ny)] = out[at(x, y)] + 1;
        queue.push([nx, ny]);
      }
    }
    return out;
  }

  step(dt: number, stick: Stick): void {
    this.time += dt;
    for (const p of this.popups) p.t += dt;
    this.popups = this.popups.filter((p) => p.t < 1);
    if (this.status === 'ready') {
      this.readStick(dt, stick);
      this.easeCamera(dt);
      if (this.time >= READY_SECONDS) {
        this.enter('playing');
        this.events.push({ type: 'go' });
      }
      return;
    }
    if (this.status === 'dying') {
      if (this.time < DYING_SECONDS) return;
      if (this.lives > 0) this.place();
      else {
        this.enter('over');
        this.events.push({ type: 'over' });
      }
      return;
    }
    if (this.status !== 'playing') return;
    this.readStick(dt, stick);
    this.easeCamera(dt);
    if (this.freeze > 0) {
      this.freeze -= dt;
      return;
    }
    this.tickModes(dt);
    this.movePlayer(this.def.speed * dt);
    if ((this.status as Status) !== 'playing') return;
    for (const g of this.ghosts) this.moveGhost(g, dt);
    this.touch();
  }

  /**
   * Cada empurrão no manche vale uma curva: segurar para a esquerda não faz o jogador rodar
   * em círculos. Parado na parede, o manche seguro volta a valer.
   */
  private readStick(dt: number, stick: Stick): void {
    this.wantTime -= dt;
    this.stuck = this.moving ? 0 : this.stuck + dt;
    if (stick !== this.lastStick) {
      this.lastStick = stick;
      if (stick) this.ask(stick);
    } else if (stick === 'left' || stick === 'right') {
      if (this.want !== null) this.wantTime = WANT_SECONDS;
      else if (this.status === 'playing' && this.stuck > 0.12) this.ask(stick);
    }
    if (this.wantTime <= 0) this.want = null;
  }

  private ask(stick: Exclude<Stick, null>): void {
    const { player } = this;
    if (stick === 'up') {
      this.want = null;
      return;
    }
    const turn = stick === 'left' ? 3 : stick === 'right' ? 1 : 2;
    this.steer(((player.dir + turn) & 3) as Dir);
  }

  /** Pede uma direção absoluta; dar meia-volta é imediato. */
  steer(d: Dir): void {
    const { player } = this;
    this.want = d;
    this.wantTime = WANT_SECONDS;
    if (d === opposite(player.dir) && this.status === 'playing') {
      if (player.p > 0) this.flip(player);
      else if (this.canGo(player, d)) player.dir = d;
      else return;
      this.want = null;
      this.events.push({ type: 'turn' });
    }
  }

  private flip(w: Walker): void {
    w.x = wrapX(w.x + DX[w.dir]);
    w.y += DY[w.dir];
    w.p = 1 - w.p;
    w.dir = opposite(w.dir);
  }

  private easeCamera(dt: number): void {
    const target = (this.player.dir * Math.PI) / 2;
    let d = (target - this.yaw) % (Math.PI * 2);
    if (d > Math.PI) d -= Math.PI * 2;
    if (d < -Math.PI) d += Math.PI * 2;
    this.yaw += Math.abs(d) < 0.004 ? d : d * (1 - Math.exp(-dt * 10));
    const k = Math.exp(-dt * 12);
    this.slipX *= k;
    this.slipY *= k;
  }

  private movePlayer(distance: number): void {
    const { player } = this;
    // Curva atrasada: volta à esquina que acabou de passar.
    if (this.want !== null && this.want !== player.dir && player.p > 0 && player.p < LATE_TURN && this.canGo(player, this.want)) {
      this.slipX += DX[player.dir] * player.p;
      this.slipY += DY[player.dir] * player.p;
      player.p = 0;
    }
    let left = distance;
    this.moving = false;
    while (left > 1e-6) {
      if (player.p === 0) {
        if (this.want !== null && this.canGo(player, this.want)) {
          if (this.want !== player.dir) this.events.push({ type: 'turn' });
          player.dir = this.want;
          this.want = null;
        }
        if (!this.canGo(player, player.dir)) return;
      }
      this.moving = true;
      const go = Math.min(left, 1 - player.p);
      player.p += go;
      this.walked += go;
      left -= go;
      if (player.p >= 1 - 1e-6) {
        player.x = wrapX(player.x + DX[player.dir]);
        player.y += DY[player.dir];
        player.p = 0;
      }
      this.eat();
      if (this.status !== 'playing') return;
    }
  }

  private eat(): void {
    const { player, maze } = this;
    const x = wrapX(player.x + (player.p > 0.5 ? DX[player.dir] : 0)), y = player.y + (player.p > 0.5 ? DY[player.dir] : 0);
    const i = at(x, y);
    if (this.cherry > 0 && x === CHERRY.x && y === CHERRY.y) {
      this.cherry = 0;
      this.cherries++;
      this.popups.push({ x: x + 0.5, y: y + 0.5, points: this.def.cherry, t: 0 });
      this.add(this.def.cherry);
      this.events.push({ type: 'cherry', points: this.def.cherry });
    }
    const food = maze.food[i];
    if (food === Food.None) return;
    maze.food[i] = Food.None;
    this.eaten++;
    if (food === Food.Dot) {
      this.add(10);
      this.events.push({ type: 'dot' });
    } else {
      this.add(50);
      this.fright = this.def.fright;
      this.combo = 0;
      for (const g of this.ghosts) {
        if (g.mode === 'eyes' || g.mode === 'entering') continue;
        g.frightened = true;
        if (g.mode === 'normal') this.turnBack(g);
      }
      this.events.push({ type: 'power' });
    }
    // Três cerejas por fase, com um quarto, metade e três quartos das bolinhas comidas.
    if (this.cherriesShown < 3 && this.eaten >= (maze.total * (this.cherriesShown + 1)) / 4) {
      this.cherriesShown++;
      this.cherry = CHERRY_SECONDS;
      this.events.push({ type: 'cherryShown' });
    }
    if (this.eaten === maze.total) {
      this.enter('clear');
      this.events.push({ type: 'clear' });
    }
  }

  private add(points: number): void {
    const before = Math.floor(this.score / EXTRA_LIFE);
    this.score += points;
    if (Math.floor(this.score / EXTRA_LIFE) > before) {
      this.lives++;
      this.events.push({ type: 'life' });
    }
  }

  private tickModes(dt: number): void {
    if (this.cherry > 0) this.cherry = Math.max(0, this.cherry - dt);
    if (this.fright > 0) {
      this.fright -= dt;
      if (this.fright <= 0) {
        this.fright = 0;
        for (const g of this.ghosts) g.frightened = false;
      }
      return;
    }
    // Trégua e perseguição se alternam; na quarta perseguição não há mais trégua.
    if (!this.scatter && this.wave >= TRUCE.length) return;
    this.waveTime += dt;
    const truce = Math.max(1, TRUCE[this.wave] - this.level * 0.3);
    if (this.waveTime < (this.scatter ? truce : this.def.chase)) return;
    this.waveTime = 0;
    if (this.scatter) this.wave++;
    this.scatter = !this.scatter;
    for (const g of this.ghosts) if (g.mode === 'normal') this.turnBack(g);
  }

  private turnBack(g: Ghost): void {
    if (g.p > 0) this.flip(g);
    else if (this.canGo(g, opposite(g.dir))) g.dir = opposite(g.dir);
  }

  private inTunnel(w: Walker): boolean {
    return (w.x < 3 || w.x > COLS - 4) && this.isOpen(0, w.y);
  }

  ghostSpeed(g: Ghost): number {
    const { speed, ghost } = this.def;
    if (g.mode === 'eyes' || g.mode === 'entering') return speed * 2.1;
    if (g.mode !== 'normal') return speed * 0.5;
    if (g.frightened) return speed * 0.5;
    if (this.inTunnel(g)) return speed * 0.5;
    // O vermelho acelera quando restam poucas bolinhas.
    const rush = g.id === 0 && this.maze.total - this.eaten < 30 ? 0.07 : 0;
    return speed * (ghost + rush);
  }

  private moveGhost(g: Ghost, dt: number): void {
    let left = this.ghostSpeed(g) * dt;
    if (g.mode === 'house') {
      g.wait -= dt;
      g.fy = HOUSE.y + Math.sin(g.wait * 5) * 0.12;
      if (g.wait <= 0) g.mode = 'leaving';
      return;
    }
    if (g.mode === 'leaving' || g.mode === 'entering') {
      const out = g.mode === 'leaving';
      if (out && Math.abs(g.fx - GATE.x) > 1e-3) {
        g.fy = HOUSE.y;
        g.fx += Math.sign(GATE.x - g.fx) * Math.min(left, Math.abs(GATE.x - g.fx));
        return;
      }
      const goal = out ? GATE.y : HOUSE.y;
      g.fx = GATE.x;
      g.dir = out ? 0 : 2;
      g.fy += Math.sign(goal - g.fy) * Math.min(left, Math.abs(goal - g.fy));
      if (Math.abs(goal - g.fy) > 1e-3) return;
      if (out) Object.assign(g, { mode: 'normal', x: GATE.x, y: GATE.y, p: 0, dir: this.rng.next() < 0.5 ? 1 : 3 });
      else Object.assign(g, { mode: 'leaving', frightened: false });
      return;
    }
    while (left > 1e-6) {
      if (g.p === 0) {
        if (g.mode === 'eyes' && g.x === GATE.x && g.y === GATE.y) {
          Object.assign(g, { mode: 'entering', fx: GATE.x, fy: GATE.y });
          return;
        }
        g.dir = this.choose(g);
      }
      const go = Math.min(left, 1 - g.p);
      g.p += go;
      left -= go;
      if (g.p >= 1 - 1e-6) {
        g.x = wrapX(g.x + DX[g.dir]);
        g.y += DY[g.dir];
        g.p = 0;
      }
    }
  }

  private choose(g: Ghost): Dir {
    if (g.mode === 'eyes') return SCAN.filter((d) => this.canGo(g, d)).reduce((a, b) => (this.homeFrom(g, b) < this.homeFrom(g, a) ? b : a));
    const options = SCAN.filter((d) => d !== opposite(g.dir) && this.canGo(g, d));
    if (options.length === 0) return opposite(g.dir);
    if (options.length === 1) return options[0];
    if (g.frightened) return this.rng.pick(options);
    const [tx, ty] = this.target(g);
    const cost = (d: Dir): number => deltaX(g.x + DX[d], tx) ** 2 + (g.y + DY[d] - ty) ** 2;
    return options.reduce((a, b) => (cost(b) < cost(a) ? b : a));
  }

  private homeFrom(g: Walker, d: Dir): number {
    return this.home[at(g.x + DX[d], g.y + DY[d])];
  }

  /** As quatro personalidades do original: caçar, emboscar, cercar e vacilar. */
  target(g: Ghost): [number, number] {
    const p = this.player;
    if (this.scatter && !(g.id === 0 && this.maze.total - this.eaten < 30)) return CORNERS[g.id];
    switch (g.id) {
      case 0: return [p.x, p.y];
      case 1: return [p.x + DX[p.dir] * 3, p.y + DY[p.dir] * 3];
      case 2: {
        const red = this.ghosts[0];
        const ax = p.x + DX[p.dir] * 2, ay = p.y + DY[p.dir] * 2;
        return [ax + deltaX(red.x, ax), ay + (ay - red.y)];
      }
      case 3: return Math.hypot(deltaX(g.x, p.x), g.y - p.y) > 6 ? [p.x, p.y] : CORNERS[3];
    }
  }

  private touch(): void {
    for (const g of this.ghosts) {
      if (g.mode === 'eyes' || g.mode === 'entering' || this.distanceTo(g) > TOUCH_DISTANCE) continue;
      if (g.frightened) {
        const points = 200 * 2 ** this.combo++;
        const at = this.ghostPosition(g);
        this.popups.push({ ...at, points, t: 0 });
        this.add(points);
        this.events.push({ type: 'ghost', points });
        g.frightened = false;
        if (g.mode === 'normal') g.mode = 'eyes';
        else Object.assign(g, { mode: 'entering' });
        this.freeze = 0.45;
      } else {
        this.lives--;
        this.enter('dying');
        this.events.push({ type: 'death' });
        return;
      }
    }
  }
}
