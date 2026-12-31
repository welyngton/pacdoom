export type Theme = 'tech' | 'brick' | 'marble' | 'flesh' | 'hell';

export interface LevelDef {
  name: string;
  subtitle: string;
  maze: number;
  theme: Theme;
  /** Casas por segundo. */
  speed: number;
  /** Velocidade dos fantasmas em relação à do jogador. */
  ghost: number;
  /** Segundos de fantasmas azuis. */
  fright: number;
  /** Pontos da cereja. */
  cherry: number;
  /** Segundos de perseguição entre uma trégua e outra. */
  chase: number;
}

const level = (
  name: string, subtitle: string, maze: number, theme: Theme,
  speed: number, ghost: number, fright: number, cherry: number, chase: number,
): LevelDef => ({ name, subtitle, maze, theme, speed, ghost, fright, cherry, chase });

/** A dificuldade sobe como no fliperama: fantasmas mais rápidos, tréguas e bolas grandes mais curtas. */
export const LEVELS: LevelDef[] = [
  level('HANGAR AZUL', 'COMA TODAS AS BOLINHAS', 0, 'tech', 3.2, 0.66, 11, 100, 14),
  level('PORÃO DE TIJOLO', 'DOIS TÚNEIS DE CADA LADO', 1, 'brick', 3.2, 0.69, 10, 300, 15),
  level('TEMPLO VERDE', 'CUIDADO COM AS ESQUINAS', 2, 'marble', 3.3, 0.72, 9.5, 500, 16),
  level('GARGANTA', 'ELES ESTÃO MAIS RÁPIDOS', 3, 'flesh', 3.3, 0.75, 9, 700, 17),
  level('PORTÃO DO INFERNO', 'METADE DO CAMINHO', 4, 'hell', 3.4, 0.77, 8.5, 1000, 18),
  level('REATOR', 'O AZUL DURA POUCO', 0, 'tech', 3.5, 0.79, 8, 2000, 20),
  level('CATACUMBAS', 'NÃO PARE DE ANDAR', 1, 'brick', 3.5, 0.81, 7.5, 2000, 22),
  level('ALTAR PERDIDO', 'USE OS TÚNEIS', 2, 'marble', 3.6, 0.83, 7, 3000, 24),
  level('ENTRANHAS', 'QUASE LÁ', 3, 'flesh', 3.6, 0.85, 6.5, 3000, 27),
  level('ABISMO FINAL', 'SEM TRÉGUA', 4, 'hell', 3.7, 0.87, 6, 5000, 30),
];
