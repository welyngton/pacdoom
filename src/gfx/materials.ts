import * as THREE from 'three';
import type { Theme } from '../core/levels';
import { clamp01, fbm, hash, mixn, smooth, voronoi, type CellInfo } from './noise';

/** Altura do mundo que a textura de parede cobre; o muro usa só a parte de baixo dela. */
export const TEXTURE_HEIGHT = 1.12;
/** Muro baixo: cinco fiadas de tijolo, para a cabeça dos fantasmas aparecer por cima. */
export const WALL_HEIGHT = (TEXTURE_HEIGHT * 5) / 12;

/** O que cada ponto de uma superfície tem de físico. Cores em sRGB, de 0 a 1. */
interface Texel { r: number; g: number; b: number; height: number; rough: number; metal: number; ao: number; er: number; eg: number; eb: number }
type Painter = (u: number, v: number, o: Texel) => void;

interface Maps { map: THREE.DataTexture; normalMap: THREE.DataTexture; orm: THREE.DataTexture; emissive: THREE.DataTexture | null }

let anisotropy = 4;
export const setAnisotropy = (value: number): void => void (anisotropy = value);

function texture(data: Uint8Array, w: number, h: number, srgb: boolean): THREE.DataTexture {
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = anisotropy;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

/** Pinta cor, relevo, rugosidade, metal e oclusão de uma vez; o relevo vira mapa de normais. */
function paint(w: number, h: number, spanU: number, spanV: number, relief: number, glows: boolean, painter: Painter): Maps {
  const color = new Uint8Array(w * h * 4), orm = new Uint8Array(w * h * 4), normal = new Uint8Array(w * h * 4);
  const emissive = glows ? new Uint8Array(w * h * 4) : null;
  const heights = new Float32Array(w * h);
  const o: Texel = { r: 0, g: 0, b: 0, height: 0, rough: 1, metal: 0, ao: 1, er: 0, eg: 0, eb: 0 };
  const byte = (v: number): number => clamp01(v) * 255;
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
    o.metal = o.er = o.eg = o.eb = 0;
    o.ao = 1;
    painter((x + 0.5) / w, (y + 0.5) / h, o);
    heights[i] = o.height;
    const k = i * 4;
    color[k] = byte(o.r); color[k + 1] = byte(o.g); color[k + 2] = byte(o.b); color[k + 3] = 255;
    orm[k] = byte(o.ao); orm[k + 1] = byte(o.rough); orm[k + 2] = byte(o.metal); orm[k + 3] = 255;
    if (emissive) { emissive[k] = byte(o.er); emissive[k + 1] = byte(o.eg); emissive[k + 2] = byte(o.eb); emissive[k + 3] = 255; }
  }
  const sx = (relief * w) / spanU / 2, sy = (relief * h) / spanV / 2;
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
    const l = heights[y * w + ((x + w - 1) % w)], r = heights[y * w + ((x + 1) % w)];
    const d = heights[((y + h - 1) % h) * w + x], u = heights[((y + 1) % h) * w + x];
    const nx = (l - r) * sx, ny = (d - u) * sy, n = 1 / Math.sqrt(nx * nx + ny * ny + 1);
    const k = i * 4;
    normal[k] = (nx * n * 0.5 + 0.5) * 255; normal[k + 1] = (ny * n * 0.5 + 0.5) * 255; normal[k + 2] = (n * 0.5 + 0.5) * 255; normal[k + 3] = 255;
  }
  return {
    map: texture(color, w, h, true), normalMap: texture(normal, w, h, false), orm: texture(orm, w, h, false),
    emissive: emissive && texture(emissive, w, h, true),
  };
}

type Rgb = [number, number, number];
const put = (o: Texel, a: Rgb, b: Rgb, t: number, gain = 1): void => {
  o.r = mixn(a[0], b[0], t) * gain;
  o.g = mixn(a[1], b[1], t) * gain;
  o.b = mixn(a[2], b[2], t) * gain;
};
const tint = (o: Texel, c: Rgb, t: number): void => {
  o.r = mixn(o.r, c[0], t);
  o.g = mixn(o.g, c[1], t);
  o.b = mixn(o.b, c[2], t);
};
/** Distância até a borda de um azulejo que ocupa a fração `f` (0 a 1) em cada eixo, em unidades do mundo. */
const edge = (fx: number, fy: number, w: number, h: number): number => Math.min(Math.min(fx, 1 - fx) * w, Math.min(fy, 1 - fy) * h);
const cell: CellInfo = { d1: 0, d2: 0, id: 0 };

/** Paredes: a textura cobre duas casas de largura e TEXTURE_HEIGHT de altura. */
const WALLS: Record<Theme, { relief: number; glows?: boolean; painter: Painter }> = {
  // Chapas de aço pintadas de azul-marinho, com parafusos, arranhões e ferrugem.
  tech: {
    relief: 0.02,
    painter: (u, v, o) => {
      const x = u * 2, y = v * TEXTURE_HEIGHT;
      const col = Math.floor(x / 0.5), fx = x / 0.5 - col;
      const rows = [0, 0.15, WALL_HEIGHT, 0.9, TEXTURE_HEIGHT];
      let row = 0;
      while (y >= rows[row + 1]) row++;
      const high = rows[row + 1] - rows[row], fy = (y - rows[row]) / high;
      const d = edge(fx, fy, 0.5, high);
      const grime = fbm(u, v, 6, 4, 5, 11), fine = fbm(u, v, 64, 40, 3, 12), streak = fbm(u, v, 90, 3, 3, 13);
      const plate = smooth(0.004, 0.012, d);
      let bolt = 0;
      const bx = Math.min(fx, 1 - fx) * 0.5 - 0.035, by = Math.min(fy, 1 - fy) * high - 0.035;
      const br = Math.sqrt(bx * bx + by * by);
      if (br < 0.013) bolt = Math.sqrt(1 - (br / 0.013) ** 2);
      let vent = 0;
      if (row === 1 && hash(col, row, 5) > 0.45) {
        const vx = Math.abs(fx - 0.5) * 0.5, vy = Math.abs(fy - 0.5) * high;
        if (vx < 0.15 && vy < 0.12) vent = smooth(0.2, 0.5, Math.abs(((fy * high) / 0.03) % 1 - 0.5) * 2);
      }
      const chip = smooth(0.58, 0.66, fbm(u, v, 24, 14, 4, 14) + (1 - smooth(0, 0.05, d)) * 0.16);
      const rust = smooth(0.52, 0.75, grime + (1 - smooth(0, 0.09, d)) * 0.12) * 0.8;
      put(o, [0.09, 0.13, 0.25], [0.2, 0.28, 0.46], grime * 0.7 + streak * 0.3, 0.8 + hash(col, row, 3) * 0.35);
      tint(o, [0.52, 0.54, 0.57], Math.max(chip, bolt * 0.7));
      tint(o, [0.3, 0.14, 0.06], rust * 0.6 * (1 - bolt));
      const gap = (1 - plate) * 0.75 + vent * 0.8;
      tint(o, [0.015, 0.016, 0.02], clamp01(gap));
      o.height = plate + bolt * 0.7 + fine * 0.06 - vent * 1.2 - chip * 0.06;
      o.metal = clamp01(0.35 + chip * 0.6 + bolt * 0.6 - rust * 0.6);
      o.rough = clamp01(0.3 + grime * 0.28 + fine * 0.12 + rust * 0.4 - chip * 0.1);
      o.ao = clamp01(1 - gap * 0.7);
    },
  },
  // Tijolo antigo com argamassa funda e umidade embaixo.
  brick: {
    relief: 0.022,
    painter: (u, v, o) => {
      const rows = 12, row = Math.floor(v * rows), fy = v * rows - row;
      const shifted = u * 8 + (row % 2) * 0.5, col = Math.floor(shifted) % 8, fx = shifted - Math.floor(shifted);
      const wobble = (fbm(u, v, 40, 24, 3, 21) - 0.5) * 0.012;
      const d = edge(fx, fy, 0.25, TEXTURE_HEIGHT / rows) + wobble;
      const body = smooth(0.004, 0.014, d);
      const fine = fbm(u, v, 80, 48, 3, 22), stain = fbm(u, v, 5, 3, 5, 23), id = hash(col, row, 24);
      put(o, [0.3, 0.12, 0.08], [0.6, 0.3, 0.2], id * 0.7 + fine * 0.4, 0.75 + hash(col, row, 25) * 0.4);
      if (id > 0.88) tint(o, [0.13, 0.1, 0.1], 0.65);
      const mortar = 0.24 + fine * 0.16;
      tint(o, [mortar, mortar * 0.92, mortar * 0.82], 1 - body);
      const damp = smooth(0.4, 0.85, stain * 0.7 + (1 - v) * 0.45);
      o.r *= 1 - damp * 0.5; o.g *= 1 - damp * 0.45; o.b *= 1 - damp * 0.45;
      const moss = damp * smooth(0.5, 0.7, fbm(u, v, 20, 12, 4, 26));
      tint(o, [0.1, 0.15, 0.05], moss * 0.7);
      o.height = body * (0.8 + hash(col, row, 27) * 0.35) + fine * 0.28;
      o.rough = clamp01(0.92 - damp * 0.45 - (1 - fine) * 0.05);
      o.ao = 0.5 + body * 0.5;
    },
  },
  // Blocos de mármore verde polido com veios claros.
  marble: {
    relief: 0.012,
    painter: (u, v, o) => {
      const courses = 4.8, row = Math.floor(v * courses), sx = u * 3 + (row % 2) * 0.5, col = Math.floor(sx) % 3;
      const d = edge(sx - Math.floor(sx), v * courses - row, 2 / 3, TEXTURE_HEIGHT / courses);
      const warp = fbm(u, v, 5, 3, 5, 31 + col + row * 3);
      const vein = 1 - smooth(0, 0.05, Math.abs(fbm(u + warp * 0.12, v + warp * 0.12, 4, 3, 5, 32) - 0.5));
      const thin = 1 - smooth(0, 0.022, Math.abs(fbm(u + warp * 0.2, v, 9, 6, 4, 33) - 0.48));
      const block = smooth(0.003, 0.012, d), dirt = fbm(u, v, 12, 8, 4, 34);
      put(o, [0.03, 0.12, 0.075], [0.13, 0.33, 0.22], warp, 0.8 + hash(col, row, 35) * 0.4);
      tint(o, [0.62, 0.74, 0.62], vein * 0.5 + thin * 0.25);
      tint(o, [0.03, 0.035, 0.025], (1 - block) * 0.9);
      o.height = block;
      o.rough = clamp01(0.13 + smooth(0.45, 0.8, dirt) * 0.5 + (1 - block) * 0.6);
      o.ao = 0.55 + block * 0.45;
    },
  },
  // Tecido vivo, molhado, com dobras e veias.
  flesh: {
    relief: 0.026,
    painter: (u, v, o) => {
      const warp = fbm(u, v, 4, 3, 4, 41);
      const fold = 1 - Math.abs(Math.sin((fbm(u + warp * 0.18, v + warp * 0.1, 3, 3, 4, 42) * 7 + v * 4) * Math.PI));
      const vein = 1 - smooth(0, 0.045, Math.abs(fbm(u + warp * 0.1, v, 6, 4, 5, 43) - 0.5));
      const pore = fbm(u, v, 90, 56, 2, 44), blotch = fbm(u, v, 8, 5, 4, 45);
      put(o, [0.26, 0.05, 0.05], [0.68, 0.26, 0.21], blotch * 0.6 + (1 - fold) * 0.45);
      tint(o, [0.2, 0.03, 0.12], vein * 0.6);
      tint(o, [0.1, 0.01, 0.015], smooth(0.75, 1, fold) * 0.85);
      o.height = (1 - fold ** 3) + vein * 0.18 + pore * 0.08;
      o.rough = clamp01(0.2 + pore * 0.25 + blotch * 0.15);
      o.ao = clamp01(1 - smooth(0.6, 1, fold) * 0.6);
    },
  },
  // Basalto rachado com magma nas fendas.
  hell: {
    relief: 0.045,
    glows: true,
    painter: (u, v, o) => {
      const warp = fbm(u, v, 6, 4, 4, 51) * 0.09;
      voronoi(u + warp, v + warp, 7, 4, 52, cell);
      const gap = cell.d2 - cell.d1, rock = smooth(0.02, 0.14, gap), id = cell.id;
      const rough = fbm(u, v, 24, 14, 5, 53), hot = smooth(0.35, 0.75, fbm(u, v, 4, 3, 4, 54) * 0.7 + (1 - v) * 0.5);
      put(o, [0.05, 0.04, 0.045], [0.24, 0.17, 0.15], rough * 0.8 + id * 0.25);
      const glow = (1 - smooth(0, 0.09, gap)) * hot;
      o.er = glow; o.eg = glow * glow * 0.5; o.eb = glow ** 4 * 0.18;
      const near = (1 - smooth(0.05, 0.3, gap)) * hot * 0.3;
      o.er += near * 0.7; o.eg += near * 0.08;
      o.height = rock * (0.7 + id * 0.4) + rough * 0.45;
      o.rough = 0.62 + rough * 0.3;
      o.ao = 0.5 + rock * 0.5;
    },
  },
};

/** Pisos: a textura cobre duas por duas casas. */
const FLOORS: Record<Theme, { relief: number; glows?: boolean; painter: Painter }> = {
  // Concreto liso com poças.
  tech: {
    relief: 0.012,
    painter: (u, v, o) => {
      const fx = (u * 2) % 1, fy = (v * 2) % 1, seam = smooth(0.003, 0.012, edge(fx, fy, 1, 1));
      const wet = smooth(0.47, 0.6, fbm(u, v, 3, 3, 5, 61)), fine = fbm(u, v, 90, 90, 3, 62), big = fbm(u, v, 5, 5, 5, 63);
      const crack = 1 - smooth(0, 0.008, Math.abs(fbm(u, v, 4, 4, 5, 64) - 0.5));
      put(o, [0.16, 0.17, 0.19], [0.38, 0.39, 0.41], big * 0.6 + fine * 0.4);
      tint(o, [0.03, 0.03, 0.035], (1 - seam) * 0.9 + crack * 0.5 * seam);
      const k = 1 - wet * 0.45;
      o.r *= k; o.g *= k; o.b *= k;
      o.height = (seam + fine * 0.35 - crack * 0.4) * (1 - wet * 0.85);
      o.rough = mixn(0.5 + fine * 0.25, 0.05, wet);
      o.ao = 0.6 + seam * 0.4;
    },
  },
  // Paralelepípedos molhados.
  brick: {
    relief: 0.03,
    painter: (u, v, o) => {
      const warp = (fbm(u, v, 10, 10, 3, 71) - 0.5) * 0.02;
      voronoi(u + warp, v + warp, 13, 13, 72, cell);
      const gap = cell.d2 - cell.d1, stone = smooth(0.04, 0.32, gap), id = cell.id;
      const fine = fbm(u, v, 70, 70, 3, 73), wet = smooth(0.45, 0.62, fbm(u, v, 3, 3, 4, 74));
      put(o, [0.17, 0.155, 0.15], [0.42, 0.38, 0.35], id * 0.7 + fine * 0.35);
      tint(o, [0.05, 0.045, 0.04], (1 - stone) * 0.85);
      const k = 1 - wet * 0.35;
      o.r *= k; o.g *= k; o.b *= k;
      const flood = wet * (1 - stone);
      o.height = Math.max(stone * (0.8 + id * 0.3) + fine * 0.14, wet * 0.55);
      o.rough = clamp01(mixn(0.72, 0.2, wet) + fine * 0.12 - flood * 0.25);
      o.ao = 0.45 + stone * 0.55;
    },
  },
  // Xadrez de mármore polido.
  marble: {
    relief: 0.006,
    painter: (u, v, o) => {
      const n = 4, cx = Math.floor(u * n), cy = Math.floor(v * n), dark = (cx + cy) % 2 === 1;
      const seam = smooth(0.002, 0.006, edge(u * n - cx, v * n - cy, 0.5, 0.5));
      const warp = fbm(u, v, 6, 6, 5, 81 + ((cx * 3 + cy) % 4));
      const vein = 1 - smooth(0, 0.035, Math.abs(fbm(u + warp * 0.15, v + warp * 0.1, 5, 5, 5, 82) - 0.5));
      if (dark) put(o, [0.03, 0.06, 0.045], [0.07, 0.14, 0.1], warp);
      else put(o, [0.4, 0.42, 0.36], [0.62, 0.63, 0.55], warp);
      tint(o, dark ? [0.45, 0.52, 0.45] : [0.2, 0.23, 0.19], vein * 0.45);
      tint(o, [0.03, 0.03, 0.025], (1 - seam) * 0.8);
      const worn = smooth(0.5, 0.75, fbm(u, v, 5, 5, 5, 83));
      o.height = seam;
      o.rough = 0.08 + worn * 0.35 + (1 - seam) * 0.5;
    },
  },
  // Pedra escura encharcada.
  flesh: {
    relief: 0.035,
    painter: (u, v, o) => {
      const big = fbm(u, v, 6, 6, 6, 91), fine = fbm(u, v, 60, 60, 3, 92), wet = 1 - smooth(0.4, 0.52, big);
      put(o, [0.13, 0.06, 0.055], [0.4, 0.2, 0.16], big * 0.6 + fine * 0.35);
      tint(o, [0.12, 0.012, 0.012], wet * 0.8);
      o.height = Math.max(big + fine * 0.12, 0.46);
      o.rough = mixn(0.65 + fine * 0.2, 0.05, wet);
      o.ao = 0.7 + big * 0.3;
    },
  },
  // Placas de basalto com brasa nas frestas.
  hell: {
    relief: 0.03,
    glows: true,
    painter: (u, v, o) => {
      const warp = fbm(u, v, 8, 8, 4, 101) * 0.05;
      voronoi(u + warp, v + warp, 6, 6, 102, cell);
      const gap = cell.d2 - cell.d1, rock = smooth(0.02, 0.13, gap), id = cell.id;
      const rough = fbm(u, v, 30, 30, 5, 103), hot = smooth(0.4, 0.62, fbm(u, v, 3, 3, 4, 104));
      put(o, [0.06, 0.05, 0.05], [0.25, 0.19, 0.17], rough * 0.8 + id * 0.25);
      const glow = (1 - smooth(0, 0.08, gap)) * hot;
      o.er = glow; o.eg = glow * glow * 0.45; o.eb = glow ** 4 * 0.15;
      o.er += (1 - smooth(0.04, 0.25, gap)) * hot * 0.16;
      o.height = rock * (0.8 + id * 0.25) + rough * 0.25;
      o.rough = clamp01(0.3 + rough * 0.5);
      o.ao = 0.5 + rock * 0.5;
    },
  },
};

export interface ThemeLook {
  neon: number;
  fog: number;
  /** Alto do céu, horizonte e nuvens iluminadas. */
  sky: [number, number, number];
  moon: number;
  moonLight: number;
  ambient: number;
}

export const LOOKS: Record<Theme, ThemeLook> = {
  tech: { neon: 0x2f5bff, fog: 0x0a1226, sky: [0x04070f, 0x16264c, 0x5a74a8], moon: 0xcfdcff, moonLight: 2.6, ambient: 0.75 },
  brick: { neon: 0xff8a1c, fog: 0x1f1210, sky: [0x0d0b1a, 0x7a3a1e, 0xd08048], moon: 0xffc890, moonLight: 2.8, ambient: 0.75 },
  marble: { neon: 0x20ff78, fog: 0x0a1814, sky: [0x04100f, 0x17463c, 0x7cb09c], moon: 0xd8ffe8, moonLight: 2.6, ambient: 0.8 },
  flesh: { neon: 0xff2f9c, fog: 0x1e070f, sky: [0x10030a, 0x541430, 0xb04868], moon: 0xffb0b8, moonLight: 2.5, ambient: 0.75 },
  hell: { neon: 0xff3414, fog: 0x240a05, sky: [0x120302, 0x7a1c06, 0xff6a20], moon: 0xff9a60, moonLight: 2.6, ambient: 0.7 },
};

export interface Surfaces { wall: THREE.MeshStandardMaterial; floor: THREE.MeshStandardMaterial }

const cache = new Map<string, Surfaces>();

/** Materiais de uma fase, pintados na primeira vez em que ela abre. */
export function surfaces(theme: Theme, detail: 512 | 1024): Surfaces {
  const key = `${theme}/${detail}`;
  let found = cache.get(key);
  if (!found) {
    const make = (m: Maps): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({
      map: m.map, normalMap: m.normalMap, roughnessMap: m.orm, metalnessMap: m.orm, aoMap: m.orm,
      roughness: 1, metalness: 1, emissive: m.emissive ? 0xffffff : 0x000000, emissiveMap: m.emissive, emissiveIntensity: 2.4,
    });
    const w = WALLS[theme], f = FLOORS[theme];
    found = {
      wall: make(paint(detail, detail / 2, 2, TEXTURE_HEIGHT, w.relief, !!w.glows, w.painter)),
      floor: make(paint(detail, detail, 2, 2, f.relief, !!f.glows, f.painter)),
    };
    cache.set(key, found);
  }
  return found;
}

/** Madeira envernizada do console, para o painel do manche. */
export function woodUrl(): string {
  const w = 256, h = 256, canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!, image = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = x / w, v = y / h, i = (y * w + x) * 4;
    const ring = fbm(u, v, 2, 5, 4, 111), grain = fbm(u, v, 4, 64, 3, 112);
    const t = Math.abs(Math.sin(ring * 26)) * 0.5 + grain * 0.5;
    image.data[i] = 46 + t * 74; image.data[i + 1] = 22 + t * 42; image.data[i + 2] = 10 + t * 20; image.data[i + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  return canvas.toDataURL();
}
