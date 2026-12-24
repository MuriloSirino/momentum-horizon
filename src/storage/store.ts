/**
 * Onde o jogo guarda dados. No Playloop, tudo passa por Playloop.save()/load();
 * fora dele, usa o localStorage. Leituras vêm sempre da memória.
 */
interface PlayloopSdk {
  ready(): void; start(): void; complete(): void; score(n: number): void;
  save(data: unknown): Promise<void>; load(): Promise<unknown>;
  onPause(f: () => void): void; onResume(f: () => void): void; onMuteChange(f: (muted: boolean) => void): void;
}
type Data = Record<string, any>;

/** SDK do Playloop, ou null com o jogo aberto fora dele. */
export const playloop: PlayloopSdk | null =
  typeof window !== 'undefined' && window.parent !== window ? ((window as any).Playloop ?? null) : null;

export const PROGRESS_KEY = 'momentum.progress.v1';
/** O Playloop aceita 100 KB; a folga cobre o envelope. */
export const MAX_BYTES = 98 * 1024;
const SAVE_DELAY_MS = 400;

let data: Data = {};
let timer = 0;

const bytes = (d: Data) => new TextEncoder().encode(JSON.stringify(d)).length;

/**
 * Faz o save caber: descarta primeiro os fantasmas, depois os rascunhos das fases.
 * Estrelas, recordes e construções do Sandbox nunca são descartados. Devolve null se ainda não couber.
 */
export function fit(d: Data, max = MAX_BYTES): Data | null {
  if (bytes(d) <= max) return d;
  const progress: Data = { ...d[PROGRESS_KEY] };
  const out = { ...d, [PROGRESS_KEY]: progress };
  for (const field of ['best', 'draft']) {
    for (const id of Object.keys(progress)) {
      if (!progress[id]?.[field]) continue;
      progress[id] = { ...progress[id], [field]: undefined };
      if (bytes(out) <= max) return out;
    }
  }
  return null;
}

/** Carrega o save antes de o jogo começar. Erro não é "sem save": insiste, para não apagar o progresso. */
export async function initStore() {
  if (!playloop) return;
  for (;;) {
    try {
      const saved = (await playloop.load()) as { v?: number; data?: Data } | null;
      if (saved?.v === 1 && saved.data && typeof saved.data === 'object') data = saved.data;
      return;
    } catch { await new Promise((r) => setTimeout(r, 300)); }
  }
}

export function flushStore() {
  if (!playloop || !timer) return;
  clearTimeout(timer);
  timer = 0;
  playloop.save({ v: 1, data }).catch(() => { /* o app avisa a pessoa; o jogo segue em memória */ });
}

export function readStore(key: string): any {
  if (playloop) return data[key];
  try { return JSON.parse(localStorage.getItem(key) ?? 'null') ?? undefined; } catch { return undefined; }
}

export function writeStore(key: string, value: unknown): boolean {
  if (!playloop) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
  }
  const next = fit({ ...data, [key]: value });
  if (!next) return false;
  data = next;
  if (!timer) timer = window.setTimeout(flushStore, SAVE_DELAY_MS);
  return true;
}
