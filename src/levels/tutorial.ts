import type { TutorialStep } from './level';

export interface TutorialCtx { strokes: number; previewWon: boolean; started: boolean }

/** Avança o tutorial enquanto as condições dos passos já estiverem satisfeitas. Retorna o índice do passo atual. */
export function advanceTutorial(steps: TutorialStep[], idx: number, c: TutorialCtx): number {
  while (idx < steps.length) {
    const s = steps[idx];
    const done = s.until === 'strokes' ? c.strokes >= (s.count ?? 1) : s.until === 'preview' ? c.previewWon : c.started;
    if (!done) break;
    idx++;
  }
  return idx;
}
