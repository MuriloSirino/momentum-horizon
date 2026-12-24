import type { Track, Vec } from '../track/track';
import type { Stroke } from '../levels/level';

export type Tool = 'pen' | 'line' | 'arc' | 'loop' | 'eraser' | 'select';

export const snapGrid = (p: Vec, g: number): Vec => ({ x: Math.round(p.x / g) * g, y: Math.round(p.y / g) * g });

/** Ponta de pista com a direção "para fora" (a direção em que o carro chega nela). */
export interface End { x: number; y: number; dx: number; dy: number }
export function trackEnds(tracks: Track[]): End[] {
  const out: End[] = [];
  for (const t of tracks) {
    if (t.motion) continue;
    const n = t.n - 1;
    out.push({ x: t.xs[0], y: t.ys[0], dx: -t.tx[0], dy: -t.ty[0] });
    out.push({ x: t.xs[n], y: t.ys[n], dx: t.tx[n], dy: t.ty[n] });
  }
  return out;
}
export function nearestEnd(ends: End[], p: Vec, dist: number): End | null {
  let best: End | null = null, bd = dist;
  for (const e of ends) {
    const d = Math.hypot(e.x - p.x, e.y - p.y);
    if (d < bd) { bd = d; best = e; }
  }
  return best;
}

/** Arco de circunferência de a até b passando por c. Colineares => reta. */
export function arcThrough(a: Vec, c: Vec, b: Vec, step = 0.1): Vec[] {
  const d = 2 * (a.x * (c.y - b.y) + c.x * (b.y - a.y) + b.x * (a.y - c.y));
  if (Math.abs(d) < 1e-6) return [a, b];
  const a2 = a.x * a.x + a.y * a.y, c2 = c.x * c.x + c.y * c.y, b2 = b.x * b.x + b.y * b.y;
  const ox = (a2 * (c.y - b.y) + c2 * (b.y - a.y) + b2 * (a.y - c.y)) / d;
  const oy = (a2 * (b.x - c.x) + c2 * (a.x - b.x) + b2 * (c.x - a.x)) / d;
  const r = Math.hypot(a.x - ox, a.y - oy);
  if (r > 500) return [a, b];
  const ang = (p: Vec) => Math.atan2(p.y - oy, p.x - ox);
  const t0 = ang(a);
  const norm = (x: number) => ((x % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  const ccwC = norm(ang(c) - t0), ccwB = norm(ang(b) - t0);
  const sweep = ccwC < ccwB ? ccwB : ccwB - 2 * Math.PI; // sentido que passa por c
  const n = Math.max(2, Math.ceil((Math.abs(sweep) * r) / step));
  const pts: Vec[] = [];
  for (let i = 0; i <= n; i++) {
    const t = t0 + (sweep * i) / n;
    pts.push({ x: ox + r * Math.cos(t), y: oy + r * Math.sin(t) });
  }
  pts[0] = a; pts[n] = b;
  return pts;
}

/**
 * Loop com transições em clotoide (curvatura cresce linearmente: sem quinas nem saltos de curvatura).
 * Começa em p na direção `ang` (rad), raio mínimo r; curva para cima em relação ao mundo.
 * Perfil de κ: reta (0,6r) | clotoide (πr/2, 0→1/r) | arco (2πr − πr/2) | clotoide | reta. Giro total 2π.
 */
export function loopStroke(p: Vec, ang: number, r: number, ds = 0.05): Vec[] {
  const turn = Math.cos(ang) >= 0 ? 1 : -1;
  const lead = 0.6 * r, Lt = (Math.PI * r) / 2, Lc = 2 * Math.PI * r - Lt;
  const total = 2 * lead + 2 * Lt + Lc;
  const kappa = (u: number) => {
    if (u < lead) return 0;
    u -= lead;
    if (u < Lt) return u / Lt / r;
    u -= Lt;
    if (u < Lc) return 1 / r;
    u -= Lc;
    if (u < Lt) return (1 - u / Lt) / r;
    return 0;
  };
  const pts: Vec[] = [{ x: p.x, y: p.y }];
  let th = ang, x = p.x, y = p.y;
  const n = Math.ceil(total / ds), h = total / n;
  for (let i = 0; i < n; i++) {
    const k = turn * kappa((i + 0.5) * h);
    const thMid = th + (k * h) / 2; // ponto médio: integração precisa de θ
    x += Math.cos(thMid) * h; y += Math.sin(thMid) * h;
    th += k * h;
    pts.push({ x, y });
  }
  return pts;
}

/** Índice da pista mais próxima de p (até `dist`), considerando só pistas com owner ≥ 0. */
export function pickTrack(tracks: Track[], owner: number[], p: Vec, dist: number): number {
  let best = -1, bd = dist * dist;
  tracks.forEach((t, i) => {
    if (owner[i] < 0) return;
    for (let k = 0; k < t.n; k++) {
      const d = (t.xs[k] - p.x) ** 2 + (t.ys[k] - p.y) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
  });
  return best;
}

/**
 * Borracha: remove as amostras a menos de `radius` de p. Traços tocados viram pedaços (smooth=false,
 * a partir da pista já construída). Retorna null se nada mudou.
 */
export function eraseAt(strokes: Stroke[], trackOf: (s: Stroke) => Track | null, p: Vec, radius: number, minLen: number): Stroke[] | null {
  let changed = false;
  const out: Stroke[] = [];
  for (const s of strokes) {
    const t = trackOf(s);
    if (!t) continue;
    const r2 = radius * radius;
    let hit = false;
    for (let k = 0; k < t.n && !hit; k++) hit = (t.xs[k] - p.x) ** 2 + (t.ys[k] - p.y) ** 2 < r2;
    if (!hit) { out.push(s); continue; }
    changed = true;
    let piece: Vec[] = [];
    const flush = () => {
      if (piece.length >= 2 && (piece.length - 1) * t.ds >= minLen) out.push({ pts: piece, smooth: false });
      piece = [];
    };
    for (let k = 0; k < t.n; k++) {
      if ((t.xs[k] - p.x) ** 2 + (t.ys[k] - p.y) ** 2 < r2) flush();
      else piece.push({ x: t.xs[k], y: t.ys[k] });
    }
    flush();
  }
  return changed ? out : null;
}

export const translate = (s: Stroke, dx: number, dy: number): Stroke => ({ smooth: s.smooth, pts: s.pts.map((p) => ({ x: p.x + dx, y: p.y + dy })) });
