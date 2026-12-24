import { PHYS, type PhysicsParams } from '../config';
import { Track, type Motion, type PlatformProps, type Vec } from '../track/track';
import { TrackWorld } from '../track/world';
import type { Rect, SimSetup } from '../physics/sim';
import type { Entity } from '../entities/entities';

/** Schema da fase (ver README.md). fixedTracks[0] é sempre a rampa de largada. */
export interface LevelData {
  id: string;
  name: string;
  world: number;
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
  start: { v: number };
  material: number; // metros de pista disponíveis
  materialPar: number; // 3ª estrela: usar no máximo isso
  fuel?: number; // segundos de impulso (0 = sem impulso)
  fixedTracks: [number, number][][];
  movingTracks?: { points: [number, number][]; motion: Motion }[];
  platforms?: Platform[]; // plataformas especiais (móveis, giratórias, que somem, quebráveis, elásticas, magnéticas)
  entities?: Entity[];
  stars?: [number, number][];
  goal?: Rect; // sem meta = Sandbox
  hint?: string;
  params?: Partial<PhysicsParams>; // física própria (Sandbox)
  tutorial?: TutorialStep[]; // tutorial interativo (primeiras fases)
}

/** Passo do tutorial: mostra o texto até a condição acontecer; target = botão que pulsa. */
export interface TutorialStep { text: string; until: 'strokes' | 'preview' | 'start'; count?: number; target?: string }

export interface Platform extends PlatformProps { points: [number, number][] }

/** Traço do jogador. smooth=false para formas geradas (linha, arco, loop, pedaços da borracha). */
export interface Stroke { pts: Vec[]; smooth: boolean }

/** Formato salvo/JSON: [[x,y],...] (à mão) ou { smooth, pts: [[x,y],...] }. */
export type StrokeJson = [number, number][] | { smooth?: boolean; pts: [number, number][] };

export const toVecs = (pts: [number, number][]): Vec[] => pts.map(([x, y]) => ({ x, y }));
export const parseStroke = (s: StrokeJson): Stroke =>
  Array.isArray(s) ? { pts: toVecs(s), smooth: true } : { pts: toVecs(s.pts), smooth: s.smooth ?? true };
export const strokeToJson = (s: Stroke): StrokeJson => ({ smooth: s.smooth, pts: s.pts.map((p) => [+p.x.toFixed(3), +p.y.toFixed(3)] as [number, number]) });

const cache = new WeakMap<Stroke, Track | null>();
/** Pista construída de um traço (memoizada por objeto: traços são imutáveis). */
export function strokeTrack(s: Stroke): Track | null {
  if (!cache.has(s)) cache.set(s, Track.build(s.pts, { smooth: s.smooth }));
  return cache.get(s)!;
}

export const materialOf = (strokes: Stroke[]) => strokes.reduce((a, s) => a + (strokeTrack(s)?.length ?? 0), 0);

export interface Built { tracks: Track[]; owner: number[]; setup: SimSetup } // owner[i] = índice do traço, ou -1 (fixa)

const levelTracks = new WeakMap<LevelData, Track[]>();

/** Monta pistas fixas/móveis + traços do jogador e a configuração da simulação. */
export function buildSetup(level: LevelData, strokes: Stroke[], inputs: number[] = []): Built {
  let fixed = levelTracks.get(level);
  if (!fixed) {
    fixed = [];
    for (const pts of level.fixedTracks) {
      const t = Track.build(toVecs(pts), { fixed: true, smooth: false });
      if (t) fixed.push(t);
    }
    for (const pl of [...(level.movingTracks ?? []), ...(level.platforms ?? [])]) {
      const { points, ...props } = pl;
      const t = Track.build(toVecs(points), { ...props, fixed: true, smooth: false });
      if (t) fixed.push(t);
    }
    levelTracks.set(level, fixed);
  }
  const tracks = [...fixed];
  const owner = fixed.map(() => -1);
  strokes.forEach((s, i) => {
    const t = strokeTrack(s);
    if (t) { tracks.push(t); owner.push(i); }
  });
  const world = new TrackWorld(tracks, PHYS.joinDist);
  return {
    tracks, owner,
    setup: {
      world, start: { track: 0, s: 0, v: level.start.v }, goal: level.goal, bounds: level.bounds, params: level.params,
      entities: level.entities ?? [], stars: toVecs(level.stars ?? []), fuel: level.fuel ?? 0, inputs,
    },
  };
}
