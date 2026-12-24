/** Configurações do jogador (localStorage). Valores fora da faixa voltam ao padrão. */
export type Quality = 'high' | 'medium' | 'low';

export interface Settings {
  music: number; // 0..1
  sfx: number; // 0..1
  quality: Quality;
  grid: boolean; // grade ligada por padrão ao construir
  advanced: boolean; // painel avançado de física
  fps: boolean; // contador de quadros
}

export const DEFAULT_SETTINGS: Settings = { music: 0.5, sfx: 0.8, quality: 'medium', grid: false, advanced: false, fps: false };

/** O que cada nível de qualidade liga. Bloom e distorção só em média/alta (requisito). */
export const QUALITY: Record<Quality, { resolution: number; bloom: boolean; blurQuality: number; distortion: boolean; particles: number; trail: boolean; trackSparks: number }> = {
  high: { resolution: 2, bloom: true, blurQuality: 2, distortion: true, particles: 400, trail: true, trackSparks: 24 },
  medium: { resolution: 1.5, bloom: true, blurQuality: 1, distortion: true, particles: 180, trail: true, trackSparks: 10 },
  low: { resolution: 1, bloom: false, blurQuality: 1, distortion: false, particles: 50, trail: false, trackSparks: 0 },
};

const KEY = 'momentum.settings.v1';

export function parseSettings(raw: unknown): Settings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const vol = (v: unknown, d: number) => (typeof v === 'number' && v >= 0 && v <= 1 ? v : d);
  const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
  const D = DEFAULT_SETTINGS;
  return {
    music: vol(r.music, D.music), sfx: vol(r.sfx, D.sfx),
    quality: r.quality === 'high' || r.quality === 'medium' || r.quality === 'low' ? r.quality : D.quality,
    grid: bool(r.grid, D.grid), advanced: bool(r.advanced, D.advanced), fps: bool(r.fps, D.fps),
  };
}

export function loadSettings(): Settings {
  try { return parseSettings(JSON.parse(localStorage.getItem(KEY) ?? '{}')); } catch { return { ...DEFAULT_SETTINGS }; }
}
export function saveSettings(s: Settings) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* sem armazenamento */ }
}
