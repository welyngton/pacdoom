import * as THREE from 'three';
import { at, Cell, COLS, Food, ROWS, type Maze } from '../core/mazes';
import { DX, DY } from '../core/sim';
import type { ThemeLook, Surfaces } from './materials';
import { TEXTURE_HEIGHT, WALL_HEIGHT } from './materials';

/** Casas repetidas além de cada lado, para o túnel mostrar o outro lado do labirinto. */
const APRON = 11;
const LIGHT_RES = 12;
const GATE_BARS = 7;

const solid = (maze: Maze, x: number, y: number): boolean => y < 0 || y >= ROWS || maze.cells[at(x, y)] === Cell.Wall;

/** Claridade do néon e sombra de canto no piso, calculadas uma vez por labirinto. */
function floorLight(maze: Maze): THREE.DataTexture {
  const w = COLS * LIGHT_RES, h = ROWS * LIGHT_RES, data = new Uint8Array(w * h * 4);
  for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) {
    const x = (px + 0.5) / LIGHT_RES, y = (py + 0.5) / LIGHT_RES, cx = Math.floor(x), cy = Math.floor(y);
    let light = 0;
    if (!solid(maze, cx, cy)) {
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        if (!solid(maze, cx + i, cy + j)) continue;
        const dx = Math.max(cx + i - x, 0, x - (cx + i + 1)), dy = Math.max(cy + j - y, 0, y - (cy + j + 1));
        light = Math.max(light, 0.9 / (1 + (Math.hypot(dx, dy) * 7) ** 2)) ;
      }
      light += 0.07;
    }
    const k = (py * w + px) * 4;
    data[k] = data[k + 1] = data[k + 2] = Math.min(255, light * 255);
    data[k + 3] = 255;
  }
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  t.wrapS = THREE.RepeatWrapping;
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.channel = 1;
  t.needsUpdate = true;
  return t;
}

/** Claridade dos dois tubos de néon ao longo da altura do muro. */
function wallLight(): THREE.DataTexture {
  const h = 64, data = new Uint8Array(h * 4);
  for (let i = 0; i < h; i++) {
    const y = ((i + 0.5) / h) * WALL_HEIGHT;
    const glow = (c: number): number => 1 / (1 + (Math.abs(y - c) * 13) ** 2);
    data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = Math.min(255, (glow(LOW) * 0.7 + glow(HIGH) * 0.8 + 0.04) * 255);
    data[i * 4 + 3] = 255;
  }
  const t = new THREE.DataTexture(data, 1, h, THREE.RGBAFormat);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.channel = 1;
  t.needsUpdate = true;
  return t;
}

const LOW = 0.03, HIGH = WALL_HEIGHT;
const glowMap = wallLight();

export interface Uniform { value: unknown }

/** Tudo o que não se mexe: muros, piso, néon, portão, e as bolinhas que vão sumindo. */
export class Maze3D {
  readonly group = new THREE.Group();
  readonly floor: THREE.Mesh;
  private readonly neon: THREE.MeshStandardMaterial;
  private readonly wall: THREE.MeshStandardMaterial;
  private readonly floorMaterial: THREE.MeshStandardMaterial;
  private readonly dots: THREE.InstancedMesh;
  private readonly slots: { cell: number; x: number; z: number }[] = [];
  private readonly orbs: THREE.InstancedMesh;
  private readonly orbSlots: { cell: number; x: number; z: number }[] = [];
  private readonly orbMaterial: THREE.MeshStandardMaterial;
  private readonly garbage: { dispose(): void }[] = [];
  private readonly color: THREE.Color;
  private readonly even: number;
  private left = -1;

  constructor(private readonly maze: Maze, look: ThemeLook, surfaces: Surfaces) {
    this.color = new THREE.Color(look.neon);
    // Verde e laranja parecem mais fortes que azul e vermelho: iguala a claridade das fases.
    const { r, g, b } = this.color;
    this.even = Math.min(1.5, 0.22 / (r * 0.2126 + g * 0.7152 + b * 0.0722));
    this.wall = surfaces.wall;
    this.floorMaterial = surfaces.floor;
    this.wall.lightMap = glowMap;
    this.wall.lightMapIntensity = 1;
    const light = floorLight(maze);
    this.floorMaterial.lightMap = light;
    this.neon = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: look.neon, emissiveIntensity: 2, roughness: 0.4 });

    const walls = new THREE.Mesh(this.wallGeometry(), this.wall);
    walls.castShadow = walls.receiveShadow = true;
    this.floor = new THREE.Mesh(this.floorGeometry(), this.floorMaterial);
    this.floor.receiveShadow = true;
    // Planície escura em volta, que some na névoa: os muros baixos deixam ver além do labirinto.
    const plain = new THREE.Mesh(new THREE.PlaneGeometry(160, 160).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x14141a, roughness: 0.95 }));
    plain.position.set(COLS / 2, -0.02, ROWS / 2);
    this.garbage.push(plain.geometry, plain.material);
    this.group.add(walls, this.floor, plain, this.tubes(), this.gate());

    const dot = new THREE.SphereGeometry(0.042, 12, 8), orb = new THREE.SphereGeometry(0.115, 24, 16);
    const gold = new THREE.MeshStandardMaterial({ color: 0xffc860, metalness: 0.9, roughness: 0.22, emissive: 0xff9a30, emissiveIntensity: 0.55 });
    this.orbMaterial = new THREE.MeshStandardMaterial({ color: 0xffe0b0, roughness: 0.25, emissive: 0xffa040, emissiveIntensity: 2 });
    for (let y = 0; y < ROWS; y++) for (let x = -APRON; x < COLS + APRON; x++) {
      const c = at(x, y);
      if (maze.food[c] === Food.Dot) this.slots.push({ cell: c, x: x + 0.5, z: y + 0.5 });
      else if (maze.food[c] === Food.Power) this.orbSlots.push({ cell: c, x: x + 0.5, z: y + 0.5 });
    }
    this.dots = new THREE.InstancedMesh(dot, gold, Math.max(1, this.slots.length));
    this.orbs = new THREE.InstancedMesh(orb, this.orbMaterial, Math.max(1, this.orbSlots.length));
    for (const m of [this.dots, this.orbs]) {
      m.castShadow = true;
      m.frustumCulled = false;
      this.group.add(m);
    }
    this.garbage.push(light, this.neon, walls.geometry, this.floor.geometry, dot, orb, gold, this.orbMaterial, this.dots, this.orbs);
  }

  private each(fn: (x: number, y: number) => void): void {
    for (let y = 0; y < ROWS; y++) for (let x = -APRON; x < COLS + APRON; x++) fn(x, y);
  }

  /** Um painel por lado de muro que dá para um corredor. */
  private wallGeometry(): THREE.BufferGeometry {
    const pos: number[] = [], nor: number[] = [], uv: number[] = [], uv1: number[] = [], idx: number[] = [];
    this.each((x, y) => {
      if (solid(this.maze, x, y)) {
        // Tampo do muro, bem à vista de quem olha por cima.
        const n = pos.length / 3;
        pos.push(x, WALL_HEIGHT, y, x + 1, WALL_HEIGHT, y, x + 1, WALL_HEIGHT, y + 1, x, WALL_HEIGHT, y + 1);
        for (let i = 0; i < 4; i++) { nor.push(0, 1, 0); uv1.push(0.5, 0.5); }
        const u = x / 2, v = -y / TEXTURE_HEIGHT;
        uv.push(u, v, u + 0.5, v, u + 0.5, v - 1 / TEXTURE_HEIGHT, u, v - 1 / TEXTURE_HEIGHT);
        idx.push(n, n + 2, n + 1, n, n + 3, n + 2);
        return;
      }
      for (let d = 0; d < 4; d++) {
        if (!solid(this.maze, x + DX[d], y + DY[d])) continue;
        // A parede fica do lado d da casa e olha de volta para ela.
        const nx = -DX[d], nz = -DY[d], cx = x + 0.5 + DX[d] * 0.5, cz = y + 0.5 + DY[d] * 0.5;
        const rx = nz, rz = -nx; // direita de quem olha para a parede
        const n = pos.length / 3, along = cx * rx + cz * rz;
        for (const [s, t] of [[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 1]]) {
          pos.push(cx + rx * s, t * WALL_HEIGHT, cz + rz * s);
          nor.push(nx, 0, nz);
          uv.push((along + s) / 2, (t * WALL_HEIGHT) / TEXTURE_HEIGHT);
          uv1.push(0.5, t);
        }
        idx.push(n, n + 1, n + 2, n, n + 2, n + 3);
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('uv1', new THREE.Float32BufferAttribute(uv1, 2));
    g.setIndex(idx);
    return g;
  }

  private floorGeometry(): THREE.BufferGeometry {
    const g = new THREE.PlaneGeometry(COLS + APRON * 2, ROWS);
    g.rotateX(-Math.PI / 2);
    g.translate(COLS / 2, 0, ROWS / 2);
    const p = g.getAttribute('position'), uv = new Float32Array(p.count * 2), uv1 = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) {
      uv[i * 2] = p.getX(i) / 2;
      uv[i * 2 + 1] = -p.getZ(i) / 2;
      uv1[i * 2] = p.getX(i) / COLS;
      uv1[i * 2 + 1] = p.getZ(i) / ROWS;
    }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('uv1', new THREE.BufferAttribute(uv1, 2));
    return g;
  }

  /** Tubos de néon no rodapé e no alto dos muros, como a linha dupla do fliperama. */
  private tubes(): THREE.InstancedMesh {
    const places: THREE.Matrix4[] = [];
    const turnX = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
    const turnZ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
    const one = new THREE.Vector3(1, 1, 1), off = 0.5 - 0.02;
    this.each((x, y) => {
      if (solid(this.maze, x, y)) return;
      for (let d = 0; d < 4; d++) {
        if (!solid(this.maze, x + DX[d], y + DY[d])) continue;
        for (const h of [LOW, HIGH]) {
          places.push(new THREE.Matrix4().compose(
            new THREE.Vector3(x + 0.5 + DX[d] * off, h, y + 0.5 + DY[d] * off), DX[d] ? turnZ : turnX, one));
        }
      }
    });
    const geo = new THREE.CylinderGeometry(0.009, 0.009, 1.03, 8, 1);
    const mesh = new THREE.InstancedMesh(geo, this.neon, places.length);
    places.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.frustumCulled = false;
    this.garbage.push(geo, mesh);
    return mesh;
  }

  private gate(): THREE.Object3D {
    const group = new THREE.Group();
    const steel = new THREE.MeshStandardMaterial({ color: 0x8a8f98, metalness: 1, roughness: 0.32 });
    const energy = new THREE.MeshStandardMaterial({ color: 0x100008, emissive: 0xff4fb0, emissiveIntensity: 3 });
    const post = new THREE.BoxGeometry(1, 0.07, 0.1), bar = new THREE.CylinderGeometry(0.016, 0.016, 0.36, 8);
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
      if (this.maze.cells[at(x, y)] !== Cell.Gate) continue;
      for (const h of [0.035, WALL_HEIGHT - 0.035]) {
        const m = new THREE.Mesh(post, steel);
        m.position.set(x + 0.5, h, y + 0.12);
        m.castShadow = true;
        group.add(m);
      }
      for (let i = 0; i < GATE_BARS; i++) {
        const m = new THREE.Mesh(bar, energy);
        m.position.set(x + (i + 0.5) / GATE_BARS, WALL_HEIGHT / 2, y + 0.12);
        group.add(m);
      }
    }
    this.garbage.push(steel, energy, post, bar);
    return group;
  }

  update(clock: number, eaten: number, clear: number): void {
    const m = new THREE.Matrix4();
    if (eaten !== this.left) {
      this.left = eaten;
      let n = 0;
      for (const s of this.slots) if (this.maze.food[s.cell]) this.dots.setMatrixAt(n++, m.makeTranslation(s.x, 0.25, s.z));
      this.dots.count = n;
      this.dots.instanceMatrix.needsUpdate = true;
    }
    let n = 0;
    const pulse = 0.5 + 0.5 * Math.sin(clock * 6);
    for (const s of this.orbSlots) {
      if (!this.maze.food[s.cell]) continue;
      m.makeScale(0.9 + pulse * 0.2, 0.9 + pulse * 0.2, 0.9 + pulse * 0.2).setPosition(s.x, 0.3 + Math.sin(clock * 2.4) * 0.02, s.z);
      this.orbs.setMatrixAt(n++, m);
    }
    this.orbs.count = n;
    this.orbs.instanceMatrix.needsUpdate = true;
    this.orbMaterial.emissiveIntensity = 1.2 + pulse * 2.2;

    // No fim da fase os muros piscam em branco, como no fliperama.
    const white = clear > 0 && Math.floor(clear * 5) % 2 === 0;
    const flicker = 0.96 + 0.04 * Math.sin(clock * 31) * Math.sin(clock * 7.3);
    this.neon.emissive.copy(this.color);
    if (white) this.neon.emissive.set(0xffffff);
    this.neon.emissiveIntensity = (white ? 2.4 : 1.4 + 0.7 * this.even) * flicker;
    for (const mat of [this.wall, this.floorMaterial]) {
      const tint = mat.userData.neon as THREE.Color | undefined;
      if (tint) tint.copy(this.neon.emissive).multiplyScalar((mat === this.wall ? 5.5 : 4.5) * this.even * flicker);
    }
  }

  dispose(): void {
    this.garbage.forEach((g) => g.dispose());
  }
}
