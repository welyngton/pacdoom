import { LEVELS } from './core/levels';
import type { Quality } from './gfx/view';

const KEY = 'pacdoom';

export interface Save { unlocked: number; best: number; muted: boolean; quality: Quality }

function load(): Save {
  const save: Save = { unlocked: 1, best: 0, muted: false, quality: 'auto' };
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Save>;
    if (Number.isInteger(raw.unlocked)) save.unlocked = Math.max(1, Math.min(LEVELS.length, raw.unlocked!));
    if (Number.isFinite(raw.best)) save.best = raw.best!;
    if (raw.quality === 'alta' || raw.quality === 'leve') save.quality = raw.quality;
    save.muted = raw.muted === true;
  } catch {
    // Sem armazenamento (navegação privada) o jogo segue sem lembrar o progresso.
  }
  return save;
}

export const save: Save = load();

export function persist(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(save));
  } catch {
    // Mesmo caso acima.
  }
}

/** Atalho para testar: abrir a página com ?fases=todas libera as dez, sem gravar. */
const unlockAll = new URLSearchParams(location.search).get('fases') === 'todas';
export const isUnlocked = (index: number): boolean => unlockAll || index < save.unlocked;
