import type { StrokeJson } from '../levels/level';

/** Progresso por fase no localStorage. Falhas de armazenamento (aba privada, cota) nunca quebram o jogo. */
export interface LevelRecord {
  stars: [boolean, boolean, boolean];
  score: number;
  best?: { strokes: StrokeJson[]; inputs: number[] }; // melhor tentativa (ghost)
  draft?: StrokeJson[]; // pistas atuais do jogador
}

const KEY = 'momentum.progress.v1';

function readAll(): Record<string, LevelRecord> {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}; } catch { return {}; }
}
function writeAll(all: Record<string, LevelRecord>) {
  try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* sem armazenamento: segue em memória */ }
}

export function loadRecord(id: string): LevelRecord | undefined {
  return readAll()[id];
}

export function updateRecord(id: string, f: (r: LevelRecord) => LevelRecord) {
  const all = readAll();
  all[id] = f(all[id] ?? { stars: [false, false, false], score: 0 });
  writeAll(all);
}
