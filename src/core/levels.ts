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
  level('HANGAR AZUL', 'COMA TODAS AS BOLINHAS', 0, 'tech', 3.3, 0.78, 9, 100, 18),
  level('PORÃO DE TIJOLO', 'DOIS TÚNEIS DE CADA LADO', 1, 'brick', 3.4, 0.82, 8, 300, 20),
  level('TEMPLO VERDE', 'CUIDADO COM AS ESQUINAS', 2, 'marble', 3.5, 0.85, 7, 500, 20),
  level('GARGANTA', 'ELES ESTÃO MAIS RÁPIDOS', 3, 'flesh', 3.5, 0.86, 6.5, 700, 22),
  level('PORTÃO DO INFERNO', 'METADE DO CAMINHO', 4, 'hell', 3.6, 0.88, 6, 1000, 24),
  level('REATOR', 'O AZUL DURA POUCO', 0, 'tech', 3.7, 0.9, 5, 2000, 26),
  level('CATACUMBAS', 'NÃO PARE DE ANDAR', 1, 'brick', 3.8, 0.92, 4.5, 2000, 30),
  level('ALTAR PERDIDO', 'USE OS TÚNEIS', 2, 'marble', 3.9, 0.93, 4, 3000, 36),
  level('ENTRANHAS', 'QUASE LÁ', 3, 'flesh', 4, 0.94, 3.5, 3000, 45),
  level('ABISMO FINAL', 'SEM TRÉGUA', 4, 'hell', 4.1, 0.95, 3, 5000, 60),
];
