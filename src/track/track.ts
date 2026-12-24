import { TRACK } from '../config';

export interface Vec { x: number; y: number }

/** Ramer-Douglas-Peucker: simplifica a polilinha com tolerância eps (m). */
export function rdp(pts: Vec[], eps: number): Vec[] {
  if (pts.length < 3) return pts.slice();
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const A = pts[a], B = pts[b];
    const dx = B.x - A.x, dy = B.y - A.y;
    const len = Math.hypot(dx, dy);
    let maxD = -1, idx = -1;
    for (let i = a + 1; i < b; i++) {
      const P = pts[i];
      const d = len < 1e-9 ? Math.hypot(P.x - A.x, P.y - A.y) : Math.abs(dx * (A.y - P.y) - dy * (A.x - P.x)) / len;
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (maxD > eps) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

/** Catmull-Rom centrípeta (alpha 0.5, sem cúspides/laços espúrios). Retorna polilinha densa. */
export function catmullRom(pts: Vec[], step: number): Vec[] {
  if (pts.length < 3) return pts.slice();
  const out: Vec[] = [pts[0]];
  const P = [extrap(pts[0], pts[1]), ...pts, extrap(pts[pts.length - 1], pts[pts.length - 2])];
  for (let i = 1; i < P.length - 2; i++) {
    const p0 = P[i - 1], p1 = P[i], p2 = P[i + 1], p3 = P[i + 2];
    const t0 = 0;
    const t1 = t0 + knot(p0, p1);
    const t2 = t1 + knot(p1, p2);
    const t3 = t2 + knot(p2, p3);
    const n = Math.max(1, Math.ceil(Math.hypot(p2.x - p1.x, p2.y - p1.y) / step));
    for (let j = 1; j <= n; j++) {
      const t = t1 + ((t2 - t1) * j) / n;
      const a1 = lerpT(p0, p1, t0, t1, t), a2 = lerpT(p1, p2, t1, t2, t), a3 = lerpT(p2, p3, t2, t3, t);
      const b1 = lerpT(a1, a2, t0, t2, t), b2 = lerpT(a2, a3, t1, t3, t);
      out.push(lerpT(b1, b2, t1, t2, t));
    }
  }
  return out;
}
const extrap = (a: Vec, b: Vec): Vec => ({ x: 2 * a.x - b.x, y: 2 * a.y - b.y });
const knot = (a: Vec, b: Vec) => Math.max(1e-6, Math.sqrt(Math.hypot(b.x - a.x, b.y - a.y)));
function lerpT(a: Vec, b: Vec, ta: number, tb: number, t: number): Vec {
  const u = (t - ta) / (tb - ta);
  return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
}

export function polylineLength(pts: Vec[]): number {
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  return L;
}

/** Reamostra a intervalos uniformes de arco (o passo final é L/round(L/ds0)). */
export function resample(pts: Vec[], ds0: number): Vec[] {
  const L = polylineLength(pts);
  const n = Math.max(1, Math.round(L / ds0));
  const ds = L / n;
  const out: Vec[] = [pts[0]];
  let seg = 1, segStart = 0;
  let segLen = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
  for (let k = 1; k < n; k++) {
    const target = k * ds;
    while (segStart + segLen < target && seg < pts.length - 1) {
      segStart += segLen;
      seg++;
      segLen = Math.hypot(pts[seg].x - pts[seg - 1].x, pts[seg].y - pts[seg - 1].y);
    }
    const u = segLen > 0 ? (target - segStart) / segLen : 0;
    const a = pts[seg - 1], b = pts[seg];
    out.push({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u });
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/** Suavização laplaciana (pontas fixas): remove o tremor da mão sem mudar curvas grandes. */
export function smooth(pts: Vec[], iterations: number): Vec[] {
  let cur = pts;
  for (let k = 0; k < iterations; k++) {
    const nxt = cur.slice();
    for (let i = 1; i < cur.length - 1; i++)
      nxt[i] = { x: (cur[i - 1].x + 2 * cur[i].x + cur[i + 1].x) / 4, y: (cur[i - 1].y + 2 * cur[i].y + cur[i + 1].y) / 4 };
    cur = nxt;
  }
  return cur;
}

export interface TrackPoint { x: number; y: number; tx: number; ty: number; k: number }

/**
 * Movimento cinemático de plataforma (função do tempo => determinístico).
 * Translação: (ax, ay)·sen(2πt/period + phase).  Rotação em torno de `pivot`: θ = spin·t + swing·sen(2πt/swingPeriod + swingPhase).
 */
export interface Motion {
  ax?: number; ay?: number; period?: number; phase?: number;
  pivot?: [number, number]; spin?: number; swing?: number; swingPeriod?: number; swingPhase?: number;
}

/** Referencial da plataforma no instante t: translação (o*), rotação θ em torno do pivô e suas derivadas. */
export interface Frame { ox: number; oy: number; vx: number; vy: number; ax: number; ay: number; th: number; w: number; al: number; px: number; py: number }
const STILL: Frame = { ox: 0, oy: 0, vx: 0, vy: 0, ax: 0, ay: 0, th: 0, w: 0, al: 0, px: 0, py: 0 };

export function frameAt(m: Motion | null | undefined, t: number): Frame {
  if (!m) return STILL;
  const f = { ...STILL };
  if (m.period && (m.ax || m.ay)) {
    const w = (2 * Math.PI) / m.period, a = w * t + (m.phase ?? 0), sn = Math.sin(a), cs = Math.cos(a);
    const ax = m.ax ?? 0, ay = m.ay ?? 0;
    f.ox = ax * sn; f.oy = ay * sn; f.vx = ax * w * cs; f.vy = ay * w * cs; f.ax = -ax * w * w * sn; f.ay = -ay * w * w * sn;
  }
  if (m.pivot) {
    [f.px, f.py] = m.pivot;
    f.th = (m.spin ?? 0) * t; f.w = m.spin ?? 0;
    if (m.swing && m.swingPeriod) {
      const w = (2 * Math.PI) / m.swingPeriod, a = w * t + (m.swingPhase ?? 0);
      f.th += m.swing * Math.sin(a); f.w += m.swing * w * Math.cos(a); f.al = -m.swing * w * w * Math.sin(a);
    }
  }
  return f;
}

/** Ponto da pista no mundo + velocidade e aceleração do referencial naquele ponto. */
export interface WorldPoint extends TrackPoint { fvx: number; fvy: number; fax: number; fay: number; w: number }

/** Propriedades especiais de plataformas da fase. */
export interface PlatformProps {
  motion?: Motion | null;
  blink?: { on: number; off: number; phase?: number }; // some e volta (sólida durante `on`)
  breakAfter?: number; // quebra N s depois do primeiro toque
  bounce?: number; // elástica: coeficiente de restituição na aterrissagem
  magnetic?: boolean; // trilho magnético: o carro nunca descola
}

export interface BuildOpts extends PlatformProps { fixed?: boolean; smooth?: boolean }

/** Segmento de pista: curva reamostrada com tangente, curvatura e comprimento de arco uniformes. */
export class Track {
  readonly n: number; // número de amostras
  readonly ds: number;
  readonly length: number;
  readonly xs: Float64Array; readonly ys: Float64Array;
  readonly tx: Float64Array; readonly ty: Float64Array;
  readonly k: Float64Array; // curvatura assinada (+ = curva à esquerda de +s)

  readonly fixed: boolean;
  readonly motion: Motion | null;
  readonly props: PlatformProps;

  constructor(samples: Vec[], opts: BuildOpts = {}) {
    this.fixed = !!opts.fixed;
    this.motion = opts.motion ?? null;
    this.props = opts;
    const n = samples.length;
    this.n = n;
    this.length = polylineLength(samples);
    this.ds = this.length / (n - 1);
    this.xs = new Float64Array(n); this.ys = new Float64Array(n);
    this.tx = new Float64Array(n); this.ty = new Float64Array(n);
    this.k = new Float64Array(n);
    for (let i = 0; i < n; i++) { this.xs[i] = samples[i].x; this.ys[i] = samples[i].y; }
    const ang = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
      const dx = this.xs[b] - this.xs[a], dy = this.ys[b] - this.ys[a];
      const l = Math.hypot(dx, dy) || 1;
      this.tx[i] = dx / l; this.ty[i] = dy / l;
      ang[i] = Math.atan2(dy, dx);
      if (i > 0) { // desembrulha o ângulo
        while (ang[i] - ang[i - 1] > Math.PI) ang[i] -= 2 * Math.PI;
        while (ang[i] - ang[i - 1] < -Math.PI) ang[i] += 2 * Math.PI;
      }
    }
    const raw = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
      raw[i] = b > a ? (ang[b] - ang[a]) / ((b - a) * this.ds) : 0;
    }
    const w = TRACK.curvatureWindow; // suavização em janela: evita tremedeira em traços à mão livre
    for (let i = 0; i < n; i++) {
      let sum = 0, c = 0;
      for (let j = Math.max(0, i - w); j <= Math.min(n - 1, i + w); j++) { sum += raw[j]; c++; }
      this.k[i] = sum / c;
    }
  }

  /**
   * Constrói a partir de pontos crus: RDP -> Catmull-Rom -> reamostragem [-> suavização -> reamostragem].
   * smooth (padrão true) é para traços à mão; formas geradas (linha, arco, loop) já são lisas.
   */
  static build(raw: Vec[], opts: BuildOpts = {}): Track | null {
    const clean = raw.filter((p, i) => i === 0 || Math.hypot(p.x - raw[i - 1].x, p.y - raw[i - 1].y) > 1e-6);
    if (clean.length < 2 || polylineLength(clean) < TRACK.minStrokeLength) return null;
    const simple = rdp(clean, TRACK.rdpEpsilon);
    const dense = catmullRom(simple, TRACK.sampleDs / 4);
    let samples = resample(dense, TRACK.sampleDs);
    if (opts.smooth !== false) samples = resample(smooth(samples, TRACK.smoothIterations), TRACK.sampleDs);
    return samples.length >= 2 ? new Track(samples, opts) : null;
  }

  /** Tem comportamento especial (desenhada e tratada à parte)? */
  get special(): boolean { const p = this.props; return !!(p.motion || p.blink || p.breakAfter || p.bounce || p.magnetic); }

  frameAt(t: number): Frame { return frameAt(this.motion, t); }

  /** Ponto no mundo no instante t (aplica translação e rotação da plataforma). */
  worldAt(s: number, t: number): WorldPoint {
    const q = this.pointAt(s);
    if (!this.motion) return { ...q, fvx: 0, fvy: 0, fax: 0, fay: 0, w: 0 };
    const f = this.frameAt(t), c = Math.cos(f.th), sn = Math.sin(f.th);
    const dx = q.x - f.px, dy = q.y - f.py;
    const rx = c * dx - sn * dy, ry = sn * dx + c * dy;
    return {
      x: f.px + rx + f.ox, y: f.py + ry + f.oy,
      tx: c * q.tx - sn * q.ty, ty: sn * q.tx + c * q.ty, k: q.k,
      fvx: f.vx - f.w * ry, fvy: f.vy + f.w * rx,
      fax: f.ax - f.al * ry - f.w * f.w * rx, fay: f.ay + f.al * rx - f.w * f.w * ry, w: f.w,
    };
  }

  /** Ponto do mundo -> coordenadas locais da pista no instante t. */
  toLocal(x: number, y: number, t: number): Vec {
    if (!this.motion) return { x, y };
    const f = this.frameAt(t), c = Math.cos(f.th), sn = Math.sin(f.th);
    const dx = x - f.ox - f.px, dy = y - f.oy - f.py;
    return { x: f.px + c * dx + sn * dy, y: f.py - sn * dx + c * dy };
  }

  pointAt(s: number): TrackPoint {
    const f = Math.min(Math.max(s / this.ds, 0), this.n - 1);
    const i = Math.min(Math.floor(f), this.n - 2);
    const u = f - i;
    const tx = this.tx[i] + (this.tx[i + 1] - this.tx[i]) * u;
    const ty = this.ty[i] + (this.ty[i + 1] - this.ty[i]) * u;
    const l = Math.hypot(tx, ty) || 1;
    return {
      x: this.xs[i] + (this.xs[i + 1] - this.xs[i]) * u,
      y: this.ys[i] + (this.ys[i + 1] - this.ys[i]) * u,
      tx: tx / l, ty: ty / l,
      k: this.k[i] + (this.k[i + 1] - this.k[i]) * u,
    };
  }
}
