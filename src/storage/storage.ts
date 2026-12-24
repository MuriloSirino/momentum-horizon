import type { StrokeJson } from '../levels/level';
import { PROGRESS_KEY, readStore, writeStore } from './store';

/** Progresso por fase. Falhas de armazenamento (aba privada, cota) nunca quebram o jogo. */
export interface LevelRecord {
  stars: [boolean, boolean, boolean];
  score: number;
  best?: { strokes: StrokeJson[]; inputs: number[] }; // melhor tentativa (ghost)
  draft?: StrokeJson[]; // pistas atuais do jogador
}

const readAll = (): Record<string, LevelRecord> => ({ ...readStore(PROGRESS_KEY) });

export function loadRecord(id: string): LevelRecord | undefined {
  return readAll()[id];
}

export function updateRecord(id: string, f: (r: LevelRecord) => LevelRecord) {
  const all = readAll();
  all[id] = f(all[id] ?? { stars: [false, false, false], score: 0 });
  writeStore(PROGRESS_KEY, all);
}
