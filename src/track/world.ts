import { TRACK } from '../config';
import { Track } from './track';

export interface EndRef { track: number; end: 0 | 1 } // track = índice em world.tracks
export interface Hit { track: number; s: number; u: number }

/**
 * Conjunto de segmentos + emendas automáticas + índice espacial em grade.
 * Pistas móveis ficam fora da grade e são varridas no referencial delas (movimento relativo).
 */
export class TrackWorld {
  private joins = new Map<number, EndRef>(); // chave = track*2+end
  private grid = new Map<string, number[]>(); // célula -> lista de (track*2^20 + aresta)
  private moving: number[] = [];
  readonly cell = TRACK.gridCell;

  constructor(readonly tracks: Track[], joinDist: number) {
    this.buildJoins(joinDist);
    tracks.forEach((t, ti) => {
      if (t.motion) { this.moving.push(ti); return; }
      for (let i = 0; i < t.n - 1; i++) {
        const x0 = Math.min(t.xs[i], t.xs[i + 1]), x1 = Math.max(t.xs[i], t.xs[i + 1]);
        const y0 = Math.min(t.ys[i], t.ys[i + 1]), y1 = Math.max(t.ys[i], t.ys[i + 1]);
        for (let cx = Math.floor(x0 / this.cell); cx <= Math.floor(x1 / this.cell); cx++)
          for (let cy = Math.floor(y0 / this.cell); cy <= Math.floor(y1 / this.cell); cy++) {
            const key = cx + ',' + cy;
            let list = this.grid.get(key);
            if (!list) this.grid.set(key, (list = []));
            list.push(ti * 1048576 + i);
          }
      }
    });
  }

  /** Emenda cada ponta à ponta mais próxima (de outro segmento estático) a menos de joinDist. */
  private buildJoins(joinDist: number) {
    const ends: { ref: EndRef; x: number; y: number }[] = [];
    this.tracks.forEach((t, ti) => {
      if (t.motion) return;
      ends.push({ ref: { track: ti, end: 0 }, x: t.xs[0], y: t.ys[0] });
      ends.push({ ref: { track: ti, end: 1 }, x: t.xs[t.n - 1], y: t.ys[t.n - 1] });
    });
    const pairs: [number, number, number][] = [];
    for (let a = 0; a < ends.length; a++)
      for (let b = a + 1; b < ends.length; b++) {
        if (ends[a].ref.track === ends[b].ref.track) continue;
        const d = Math.hypot(ends[a].x - ends[b].x, ends[a].y - ends[b].y);
        if (d < joinDist) pairs.push([d, a, b]);
      }
    pairs.sort((p, q) => p[0] - q[0] || p[1] - q[1] || p[2] - q[2]);
    for (const [, a, b] of pairs) {
      const ka = ends[a].ref.track * 2 + ends[a].ref.end, kb = ends[b].ref.track * 2 + ends[b].ref.end;
      if (this.joins.has(ka) || this.joins.has(kb)) continue;
      this.joins.set(ka, ends[b].ref);
      this.joins.set(kb, ends[a].ref);
    }
  }

  joinOf(track: number, end: 0 | 1): EndRef | undefined {
    return this.joins.get(track * 2 + end);
  }

  /**
   * Cruzamento do movimento p0 (tempo t0) -> p1 (tempo t1) com as pistas (um subpasso; sem atravessar).
   * Entre cruzamentos do mesmo subpasso, prefere o do segmento `prefer` mais próximo de prefer.s
   * (pistas sobrepostas, ex.: base do loop); senão, o primeiro ao longo do movimento.
   */
  sweep(x0: number, y0: number, x1: number, y1: number, t0 = 0, t1 = 0, prefer?: { track: number; s: number }, skip?: (ti: number) => boolean): Hit | null {
    let best: Hit | null = null, pref: Hit | null = null;
    const consider = (ti: number, i: number, px: number, py: number, qx: number, qy: number) => {
      if (skip?.(ti)) return;
      const t = this.tracks[ti];
      const r = segIntersect(px, py, qx, qy, t.xs[i], t.ys[i], t.xs[i + 1], t.ys[i + 1]);
      if (!r) return;
      const hit = { track: ti, s: (i + r[1]) * t.ds, u: r[0] };
      if (prefer && ti === prefer.track && (!pref || Math.abs(hit.s - prefer.s) < Math.abs(pref.s - prefer.s))) pref = hit;
      if (!best || r[0] < best.u || (r[0] === best.u && ti < best.track)) best = hit;
    };
    const seen = new Set<number>();
    const cx0 = Math.floor(Math.min(x0, x1) / this.cell), cx1 = Math.floor(Math.max(x0, x1) / this.cell);
    const cy0 = Math.floor(Math.min(y0, y1) / this.cell), cy1 = Math.floor(Math.max(y0, y1) / this.cell);
    for (let cx = cx0; cx <= cx1; cx++)
      for (let cy = cy0; cy <= cy1; cy++) {
        const list = this.grid.get(cx + ',' + cy);
        if (!list) continue;
        for (const code of list) {
          if (seen.has(code)) continue;
          seen.add(code);
          consider(Math.floor(code / 1048576), code % 1048576, x0, y0, x1, y1);
        }
      }
    for (const ti of this.moving) {
      const t = this.tracks[ti];
      const a = t.toLocal(x0, y0, t0), b = t.toLocal(x1, y1, t1); // referencial da plataforma
      for (let i = 0; i < t.n - 1; i++) consider(ti, i, a.x, a.y, b.x, b.y);
    }
    return pref ?? best;
  }
}

/** Interseção de segmentos; retorna [u ao longo de p, v ao longo de q] ou null. */
export function segIntersect(px: number, py: number, qx: number, qy: number, ax: number, ay: number, bx: number, by: number): [number, number] | null {
  const rx = qx - px, ry = qy - py, sx = bx - ax, sy = by - ay;
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-12) return null;
  const u = ((ax - px) * sy - (ay - py) * sx) / den;
  const v = ((ax - px) * ry - (ay - py) * rx) / den;
  return u >= 0 && u <= 1 && v >= 0 && v <= 1 ? [u, v] : null;
}
