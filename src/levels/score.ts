import { SCORE } from '../config';
import type { CarState } from '../physics/sim';
import type { LevelData } from './level';

export interface RunResult {
  won: boolean;
  stars: [boolean, boolean, boolean]; // completar, todas as estrelas, material ≤ par
  collected: number;
  totalStars: number;
  material: number;
  score: number;
  bonuses: { label: string; points: number }[];
}

/** Estrelas e pontuação de uma tentativa terminada. */
export function scoreRun(level: LevelData, st: CarState, material: number): RunResult {
  const won = st.status === 'won';
  const collected = st.stars.filter(Boolean).length;
  const totalStars = st.stars.length;
  const s = st.stats;
  const bonuses: { label: string; points: number }[] = [];
  const add = (label: string, points: number) => { if (points > 0) bonuses.push({ label, points: Math.round(points) }); };
  if (won) {
    add('Fase completa', SCORE.complete);
    add(`Estrelas ×${collected}`, collected * SCORE.star);
    add('Economia de material', (level.materialPar - material) * SCORE.materialPerM);
    add(`Loops ×${s.loops}`, s.loops * SCORE.loop);
    add(`Maior salto ${s.longestJump.toFixed(1)} m`, s.longestJump * SCORE.jumpPerM);
    add(`Velocidade máx. ${Math.round(s.maxSpeed * 3.6)} km/h`, s.maxSpeed * 3.6 * SCORE.perKmh);
    add(`Aterrissagens perfeitas ×${s.perfect}`, s.perfect * SCORE.perfect);
    if (s.bestStreak >= 2) add(`Sequência ×${s.bestStreak}`, s.bestStreak * SCORE.streak);
  }
  return {
    won, collected, totalStars, material,
    stars: [won, won && collected === totalStars, won && material <= level.materialPar + 1e-6],
    score: bonuses.reduce((a, b) => a + b.points, 0),
    bonuses,
  };
}
