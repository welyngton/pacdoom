/**
 * Labirintos desenhados pela metade esquerda e espelhados, como os do fliperama:
 * casa dos fantasmas no centro, túneis nas laterais e quatro bolas grandes perto dos cantos.
 *
 * `#` parede, `.` bolinha, `o` bola grande, `-` portão da casa, `_` chão da casa, espaço é chão vazio.
 */
export const COLS = 19;
export const ROWS = 21;

/** Saída da casa, logo acima do portão. */
export const GATE = { x: 9, y: 7 };
export const HOUSE = { x: 9, y: 9 };
export const START = { x: 9, y: 15 };
/** A cereja aparece embaixo da casa, como no original. */
export const CHERRY = { x: 9, y: 11 };

const HALVES: string[][] = [
  [
    '##########',
    '#........#',
    '#o##.###.#',
    '#.........',
    '#.##.#.###',
    '#....#...#',
    '####.### #',
    '####.#    ',
    '####.# ##-',
    '    .  #__',
    '####.# ###',
    '####.#    ',
    '####.# ###',
    '#........#',
    '#.##.###.#',
    '#o.#......',
    '##.#.#.###',
    '#....#...#',
    '#.######.#',
    '#.........',
    '##########',
  ],
  [
    '##########',
    '#....#....',
    '#o##.#.##.',
    '#.##......',
    '#.##.##.##',
    '#.......##',
    '##.##.#.##',
    '  .##.    ',
    '##.### ##-',
    '##.....#__',
    '##.### ###',
    '  .###    ',
    '##.### ###',
    '#.........',
    '#.##.##.##',
    '#o.#.#....',
    '##.#.#.###',
    '#....#...#',
    '#.##.###.#',
    '#.........',
    '##########',
  ],
  [
    '##########',
    '#.........',
    '#.##.###.#',
    '#o##.#...#',
    '#....#.###',
    '#.##...#..',
    '#.##.###.#',
    '#....#    ',
    '##.### ##-',
    '  .    #__',
    '##.### ###',
    '#....#    ',
    '#.##.# ###',
    '#.##......',
    '#....#.##.',
    '##.#......',
    '#..#.####.',
    '#o##...##.',
    '#.####.##.',
    '#.........',
    '##########',
  ],
  [
    '##########',
    '#...#.....',
    '#o#.#.###.',
    '#.#...#...',
    '#.###.#.##',
    '#.........',
    '###.#.##.#',
    '###.#.    ',
    '###.## ##-',
    '   .   #__',
    '###.## ###',
    '#...##    ',
    '#.#### ###',
    '#....#...#',
    '#.##.###.#',
    '#o.#......',
    '##.#.##.##',
    '#....#..##',
    '#.##.#.###',
    '#.........',
    '##########',
  ],
  [
    '##########',
    '#........#',
    '#.#.####.#',
    '#o#.#.....',
    '#...#.##.#',
    '#.###.#..#',
    '#.....#.##',
    '###.##    ',
    '###.## ##-',
    '   .   #__',
    '###.## ###',
    '###.##    ',
    '#....# ###',
    '#.##......',
    '#.##.####.',
    '#o.#.#....',
    '##.#.#.##.',
    '#......##.',
    '#.####.##.',
    '#.........',
    '##########',
  ],
];

export enum Cell { Wall, Floor, Gate, House }
export enum Food { None, Dot, Power }

export interface Maze { cells: Uint8Array; food: Uint8Array; total: number }

export const wrapX = (x: number): number => ((x % COLS) + COLS) % COLS;
export const at = (x: number, y: number): number => y * COLS + wrapX(x);

/** Diferença horizontal mais curta, contando a passagem pelo túnel. */
export function deltaX(from: number, to: number): number {
  let d = (to - from) % COLS;
  if (d > COLS / 2) d -= COLS;
  else if (d < -COLS / 2) d += COLS;
  return d;
}

export function buildMaze(index: number): Maze {
  const cells = new Uint8Array(COLS * ROWS), food = new Uint8Array(COLS * ROWS);
  let total = 0;
  HALVES[index].forEach((half, y) => {
    const row = half + [...half.slice(0, 9)].reverse().join('');
    for (let x = 0; x < COLS; x++) {
      const c = row[x], i = y * COLS + x;
      cells[i] = c === '#' ? Cell.Wall : c === '-' ? Cell.Gate : c === '_' ? Cell.House : Cell.Floor;
      // O jogador nasce sobre uma casa sem bolinha.
      if (x === START.x && y === START.y) continue;
      food[i] = c === '.' ? Food.Dot : c === 'o' ? Food.Power : Food.None;
      if (food[i]) total++;
    }
  });
  return { cells, food, total };
}

export const MAZE_COUNT = HALVES.length;
