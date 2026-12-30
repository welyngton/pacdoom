import { Rng } from '../core/rng';

const TABLE = new Float32Array(65536);
{
  const rng = new Rng(20261230);
  for (let i = 0; i < TABLE.length; i++) TABLE[i] = rng.next();
}

export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
export const mixn = (a: number, b: number, t: number): number => a + (b - a) * t;
export function smooth(a: number, b: number, v: number): number {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
}

/** Valor sorteado para uma casa da grade, sempre o mesmo. */
export const hash = (x: number, y: number, seed = 0): number =>
  TABLE[(Math.imul(x, 7919) + Math.imul(y, 104729) + Math.imul(seed, 1299721)) & 65535];

/** Ruído de valor que se repete a cada `px` por `py` casas. */
export function noise(x: number, y: number, px: number, py: number, seed: number): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  let tx = x - xi, ty = y - yi;
  tx = tx * tx * (3 - 2 * tx);
  ty = ty * ty * (3 - 2 * ty);
  const x0 = ((xi % px) + px) % px, y0 = ((yi % py) + py) % py, x1 = (x0 + 1) % px, y1 = (y0 + 1) % py;
  const a = hash(x0, y0, seed), b = hash(x1, y0, seed), c = hash(x0, y1, seed), d = hash(x1, y1, seed);
  return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
}

/** Soma de oitavas, de 0 a 1, em coordenadas `u, v` que se repetem em 1. */
export function fbm(u: number, v: number, fu: number, fv: number, octaves: number, seed: number): number {
  let sum = 0, amp = 0.5, total = 0;
  for (let o = 0; o < octaves; o++) {
    sum += noise(u * fu, v * fv, fu, fv, seed + o) * amp;
    total += amp;
    amp *= 0.5;
    fu *= 2;
    fv *= 2;
  }
  return sum / total;
}

export interface CellInfo { d1: number; d2: number; id: number }

/** Mosaico de Voronoi que se repete: distância à semente mais próxima e à segunda. */
export function voronoi(u: number, v: number, nu: number, nv: number, seed: number, out: CellInfo): CellInfo {
  const x = u * nu, y = v * nv, xi = Math.floor(x), yi = Math.floor(y);
  let d1 = 9, d2 = 9, id = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = (((xi + i) % nu) + nu) % nu, cy = (((yi + j) % nv) + nv) % nv;
    const dx = xi + i + 0.15 + hash(cx, cy, seed) * 0.7 - x, dy = yi + j + 0.15 + hash(cx, cy, seed + 1) * 0.7 - y;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d < d1) { d2 = d1; d1 = d; id = hash(cx, cy, seed + 2); } else if (d < d2) d2 = d;
  }
  out.d1 = d1;
  out.d2 = d2;
  out.id = id;
  return out;
}
