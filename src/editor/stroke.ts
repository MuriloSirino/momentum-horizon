import type { Vec } from '../track/track';

/** Corta a polilinha no comprimento máximo (material restante). */
export function truncate(pts: Vec[], maxLen: number): Vec[] {
  const out = [pts[0]];
  let L = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    if (L + d >= maxLen) {
      const u = d > 0 ? (maxLen - L) / d : 0;
      out.push({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u });
      return out;
    }
    L += d;
    out.push(b);
  }
  return out;
}
