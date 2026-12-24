import type { LevelData, StrokeJson } from './level';

/** Fases jogáveis em ordem + soluções de referência (validadas em tests/solutions.test.ts). */
const levelFiles = import.meta.glob<LevelData>(['./w*.json', './lab-*.json'], { eager: true, import: 'default' });
const solutionFiles = import.meta.glob<{ level: string; inputs: number[]; strokes: StrokeJson[] }>('./solutions/*.json', { eager: true, import: 'default' });

export const WORLDS = [
  { id: 1, name: 'Sunset Hills', tagline: 'Pistas, quedas, saltos e o primeiro loop' },
  { id: 2, name: 'Neon City', tagline: 'Boosters, portas, ímãs, portais e saltos longos' },
  { id: 3, name: 'Cosmic Playground', tagline: 'Gravidade baixa, inversões e plataformas flutuantes' },
];

const CAMPAIGN_ORDER = ['w1-1', 'w1-2', 'w1-3', 'w1-4', 'w2-1', 'w2-2', 'w2-3', 'w2-4', 'w3-1', 'w3-2', 'w3-3', 'w3-4'];
const LAB_ORDER = ['lab-booster', 'lab-spring', 'lab-platform', 'lab-spikes', 'lab-magnet', 'lab-portal', 'lab-brake'];
const byId = new Map(Object.values(levelFiles).map((l) => [l.id, l]));

export const CAMPAIGN: LevelData[] = CAMPAIGN_ORDER.map((id) => byId.get(id)!).filter(Boolean);
export const LABS: LevelData[] = LAB_ORDER.map((id) => byId.get(id)!).filter(Boolean);
export const LEVELS: LevelData[] = [...CAMPAIGN, ...LABS];
export const SOLUTIONS = new Map(Object.values(solutionFiles).map((s) => [s.level, s]));

export const GROUPS = [
  ...WORLDS.map((w) => ({ title: `Mundo ${w.id} · ${w.name}`, world: w.id, levels: CAMPAIGN.filter((l) => l.world === w.id) })),
  { title: 'Laboratório · um elemento por fase', world: 0, levels: LABS },
];

export const levelLabel = (l: LevelData) => (l.world === 0 ? `LAB · ${l.name}` : `${l.id.replace('w', '').toUpperCase()} · ${l.name}`);

/** Desbloqueio: cada fase da campanha abre quando a anterior foi completada. Laboratório sempre aberto. */
export function isUnlocked(l: LevelData, completed: (id: string) => boolean): boolean {
  const i = CAMPAIGN.indexOf(l);
  return i <= 0 || completed(CAMPAIGN[i - 1].id);
}
