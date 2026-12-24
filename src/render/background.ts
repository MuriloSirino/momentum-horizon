import { Container, Graphics } from 'pixi.js';
import { COLORS } from '../config';

/** PRNG determinístico (mulberry32) para cenários procedurais reproduzíveis. */
export function rng(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function lerpColor(a: number, b: number, u: number) {
  const ar = a >> 16, ag = (a >> 8) & 255, ab = a & 255;
  const br = b >> 16, bg = (b >> 8) & 255, bb = b & 255;
  return (Math.round(ar + (br - ar) * u) << 16) | (Math.round(ag + (bg - ag) * u) << 8) | Math.round(ab + (bb - ab) * u);
}

/** Paleta e silhuetas de cada mundo (o ciano #4DF3FF fica reservado à pista). */
export interface Theme {
  sky: number[]; // 7 faixas, do alto ao horizonte
  sun: [number, number, number]; // topo, meio, base do sol/lua listrado
  glow: number;
  skyline: 'mountains' | 'city' | 'cosmos';
  farFill: number; nearFill: number; line: number;
  grid: number; gridAlpha: number; ground: number;
  stars: number; // quantidade de estrelas
}

export const THEMES: Record<number, Theme> = {
  1: { // Sunset Hills
    sky: COLORS.sky, sun: [COLORS.star, COLORS.gold, COLORS.coral], glow: COLORS.pink,
    skyline: 'mountains', farFill: COLORS.violet, nearFill: 0x2a0f4a, line: COLORS.pink,
    grid: COLORS.pink, gridAlpha: 0.45, ground: COLORS.night, stars: 140,
  },
  2: { // Neon City
    sky: [0x0a0a2e, 0x12124a, 0x1c1660, 0x2a1a78, 0x4a1a8a, 0x8a1fa0, 0xd02fb0], sun: [0xff8ad8, 0xc04cff, 0x5b6cff], glow: 0xe040fb,
    skyline: 'city', farFill: 0x1d1650, nearFill: 0x100c30, line: 0xe040fb,
    grid: 0xe040fb, gridAlpha: 0.4, ground: 0x0a0822, stars: 70,
  },
  3: { // Cosmic Playground
    sky: [0x05061a, 0x0a0f2e, 0x101842, 0x182058, 0x22266e, 0x2e2e86, 0x3d3a9e], sun: [0xffffff, 0xd8e4ff, 0x8fa8ff], glow: 0x9b8cff,
    skyline: 'cosmos', farFill: 0x2b2a6e, nearFill: 0x15183e, line: 0x9b8cff,
    grid: 0x7d6cff, gridAlpha: 0.25, ground: 0x070a22, stars: 320,
  },
};

/** Cenário em 4 camadas de parallax (espaço de tela), com tema por mundo. */
export class Background {
  readonly view = new Container();
  private sky = new Graphics(); // camada 1: céu, sol/lua, estrelas
  private far = new Graphics(); // camada 2: montanhas / prédios / planetas
  private near = new Graphics(); // camada 3: silhuetas intermediárias
  private ground = new Graphics(); // camada 4: chão com grade
  private w = 0; private h = 0; private horizon = 0;
  private farPeriod = 1; private nearPeriod = 1;
  private theme: Theme = THEMES[1];

  constructor() {
    this.view.addChild(this.sky, this.far, this.near, this.ground);
  }

  setTheme(world: number) {
    this.theme = THEMES[world] ?? THEMES[1];
    if (this.w) this.resize(this.w, this.h);
  }

  resize(w: number, h: number) {
    this.w = w; this.h = h; this.horizon = Math.round(h * 0.64);
    this.drawSky();
    this.farPeriod = Math.max(900, w * 1.3);
    this.nearPeriod = Math.max(700, w * 0.95);
    const t = this.theme;
    if (t.skyline === 'mountains') {
      this.drawMountains(this.far, this.farPeriod, h * 0.2, 7, 11, t.farFill, 0.5);
      this.drawMountains(this.near, this.nearPeriod, h * 0.13, 5, 23, t.nearFill, 0.8);
    } else if (t.skyline === 'city') {
      this.drawCity(this.far, this.farPeriod, h * 0.28, 31, t.farFill, 0.55, true);
      this.drawCity(this.near, this.nearPeriod, h * 0.18, 47, t.nearFill, 0.9, false);
    } else {
      this.drawPlanets(this.far, this.farPeriod);
      this.drawIslands(this.near, this.nearPeriod);
    }
  }

  /** camX/camY em pixels de mundo (posição da câmera × px/m). */
  update(camPxX: number, camPxY: number) {
    const sx = (period: number, f: number) => -(((camPxX * f) % period) + period) % period;
    const dy = Math.max(-40, Math.min(40, camPxY * 0.02));
    this.far.x = sx(this.farPeriod, 0.04); this.far.y = dy * 0.5;
    this.near.x = sx(this.nearPeriod, 0.1); this.near.y = dy;
    this.drawGround(camPxX * 0.6);
  }

  private drawSky() {
    const { w, horizon, theme: t } = this;
    const g = this.sky.clear();
    const bandH = horizon / t.sky.length;
    t.sky.forEach((c, i) => g.rect(0, Math.floor(i * bandH), w, Math.ceil(bandH) + 1).fill(c));
    const r = rng(7);
    for (let i = 0; i < t.stars; i++) {
      const y = Math.pow(r(), t.skyline === 'cosmos' ? 1 : 1.6) * horizon * (t.skyline === 'cosmos' ? 0.95 : 0.6);
      g.circle(r() * w, y, r() < 0.12 ? 1.6 : 0.9).fill({ color: COLORS.warmWhite, alpha: 0.35 + r() * 0.5 });
    }
    // sol (ou lua) listrado
    const R = Math.min(w, this.h) * (t.skyline === 'cosmos' ? 0.13 : 0.2);
    const cx = t.skyline === 'cosmos' ? w * 0.72 : w / 2, cy = t.skyline === 'cosmos' ? horizon * 0.35 : horizon - R * 0.6;
    for (const [k, a] of [[1.9, 0.06], [1.5, 0.08], [1.2, 0.12]] as const) g.circle(cx, cy, R * k).fill({ color: t.glow, alpha: a });
    const row = 2;
    for (let y = -R; y < R; y += row) {
      const u = (y + R) / (2 * R);
      if (y > 0) { // faixas cada vez mais largas na metade de baixo
        const stripe = (y / R) * 6, frac = stripe - Math.floor(stripe);
        if (frac < 0.15 + 0.12 * Math.floor(stripe)) continue;
      }
      const half = Math.sqrt(Math.max(0, R * R - (y + row / 2) ** 2));
      const color = u < 0.5 ? lerpColor(t.sun[0], t.sun[1], u * 2) : lerpColor(t.sun[1], t.sun[2], (u - 0.5) * 2);
      g.rect(cx - half, cy + y, half * 2, row).fill(color);
    }
  }

  /** Repete um desenho de largura `period` três vezes (para o parallax rolar sem emenda). */
  private tiled(g: Graphics, period: number, draw: (ox: number) => void) {
    g.clear();
    for (let rep = 0; rep < 3; rep++) draw(rep * period);
  }

  private drawMountains(g: Graphics, period: number, maxH: number, peaks: number, seed: number, fill: number, lineAlpha: number) {
    const r = rng(seed), base = this.horizon + 1, line = this.theme.line;
    const pts: [number, number][] = [];
    const n = peaks * 2;
    for (let i = 0; i < n; i++) pts.push([(i / n) * period, base - (i % 2 ? maxH * (0.15 + r() * 0.25) : maxH * (0.45 + r() * 0.55))]);
    this.tiled(g, period, (ox) => {
      const ridge = pts.map(([x, y]) => [x + ox, y] as [number, number]).concat([[period + ox, pts[0][1]]]);
      g.poly([ox, base, ...ridge.flat(), period + ox, base]).fill(fill);
      for (let i = 0; i < ridge.length; i++) { // wireframe interno
        const [x, y] = ridge[i];
        const nx = i + 1 < ridge.length ? ridge[i + 1][0] : x;
        g.moveTo(x, y).lineTo(x, base).moveTo(x, y).lineTo((x + nx) / 2, base);
        if (i > 0) g.moveTo(x, y).lineTo((x + ridge[i - 1][0]) / 2, base);
      }
      g.stroke({ width: 1, color: line, alpha: lineAlpha * 0.35 });
      g.moveTo(ridge[0][0], ridge[0][1]);
      for (const [x, y] of ridge) g.lineTo(x, y);
      g.stroke({ width: 2, color: line, alpha: lineAlpha });
    });
  }

  /** Arranha-céus com janelas acesas e placas neon. */
  private drawCity(g: Graphics, period: number, maxH: number, seed: number, fill: number, lineAlpha: number, windows: boolean) {
    const r = rng(seed), base = this.horizon + 1, line = this.theme.line;
    const blds: { x: number; w: number; h: number; sign: boolean; ant: boolean }[] = [];
    for (let x = 0; x < period - 20;) {
      const w = 30 + r() * 60;
      blds.push({ x, w: Math.min(w, period - x), h: maxH * (0.3 + r() * 0.7), sign: r() < 0.3, ant: r() < 0.4 });
      x += w + 2 + r() * 10;
    }
    const lit = [COLORS.gold, COLORS.pink, 0x6f8cff, COLORS.warmWhite];
    this.tiled(g, period, (ox) => {
      const wr = rng(seed + 1);
      for (const b of blds) {
        const x = b.x + ox, top = base - b.h;
        g.rect(x, top, b.w, b.h).fill(fill).stroke({ width: 1.5, color: line, alpha: lineAlpha * 0.6 });
        if (b.ant) g.moveTo(x + b.w / 2, top).lineTo(x + b.w / 2, top - 18).stroke({ width: 1.5, color: line, alpha: lineAlpha });
        if (windows) {
          for (let wy = top + 6; wy < base - 8; wy += 9)
            for (let wx = x + 5; wx < x + b.w - 6; wx += 8)
              if (wr() < 0.35) g.rect(wx, wy, 4, 4).fill({ color: lit[Math.floor(wr() * lit.length)], alpha: 0.75 });
        }
        if (b.sign) g.roundRect(x + 6, top + 10, Math.max(10, b.w - 12), 10, 4).stroke({ width: 2, color: COLORS.pink, alpha: 0.9 });
      }
    });
  }

  /** Planeta anelado e luas distantes. */
  private drawPlanets(g: Graphics, period: number) {
    const t = this.theme, hz = this.horizon;
    this.tiled(g, period, (ox) => {
      const cx = ox + period * 0.3, cy = hz * 0.55, R = Math.min(this.w, this.h) * 0.14;
      g.ellipse(cx, cy, R * 1.9, R * 0.45).stroke({ width: 3, color: 0xb9c6ff, alpha: 0.35 });
      g.circle(cx, cy, R).fill(t.farFill).stroke({ width: 2, color: t.line, alpha: 0.7 });
      for (let i = 1; i < 5; i++) g.moveTo(cx - R * Math.sqrt(1 - (i / 5) ** 2), cy - R + (2 * R * i) / 5).lineTo(cx + R * Math.sqrt(1 - (i / 5) ** 2), cy - R + (2 * R * i) / 5);
      g.stroke({ width: 1, color: t.line, alpha: 0.3 });
      g.moveTo(cx + R * 1.9, cy); // metade da frente do anel, por cima do planeta
      for (let i = 1; i <= 24; i++) { const a = (Math.PI * i) / 24; g.lineTo(cx + Math.cos(a) * R * 1.9, cy + Math.sin(a) * R * 0.45); }
      g.stroke({ width: 3, color: 0xb9c6ff, alpha: 0.6 });
      g.circle(ox + period * 0.78, hz * 0.3, R * 0.25).fill(0x3a3f8e).stroke({ width: 1.5, color: t.line, alpha: 0.6 });
    });
  }

  /** Ilhas e estruturas flutuantes. */
  private drawIslands(g: Graphics, period: number) {
    const t = this.theme, r = rng(53), base = this.horizon;
    const isl = Array.from({ length: 5 }, (_, i) => ({ x: (i + 0.2 + r() * 0.6) * (period / 5), y: base - 30 - r() * this.h * 0.25, w: 50 + r() * 70 }));
    this.tiled(g, period, (ox) => {
      for (const s of isl) {
        const x = s.x + ox;
        g.poly([x - s.w / 2, s.y, x + s.w / 2, s.y, x + s.w * 0.25, s.y + s.w * 0.35, x, s.y + s.w * 0.55, x - s.w * 0.3, s.y + s.w * 0.3])
          .fill(t.nearFill).stroke({ width: 1.5, color: t.line, alpha: 0.8 });
        g.moveTo(x - s.w / 2, s.y).lineTo(x + s.w / 2, s.y).stroke({ width: 2.5, color: t.line, alpha: 0.9 });
      }
    });
  }

  private drawGround(scroll: number) {
    const { w, h, horizon, theme: t } = this;
    const g = this.ground.clear();
    g.rect(0, horizon, w, h - horizon).fill(t.ground);
    g.rect(0, horizon, w, 3).fill({ color: t.grid, alpha: 0.9 });
    g.rect(0, horizon - 3, w, 9).fill({ color: t.grid, alpha: 0.12 });
    const depth = h - horizon;
    for (let i = 1; i <= 12; i++) {
      const y = horizon + depth * Math.pow(i / 12, 2.2);
      g.moveTo(0, y).lineTo(w, y);
    }
    const vx = w / 2, spacing = 90;
    const off = ((scroll % spacing) + spacing) % spacing;
    const spread = 6; // espalhamento das linhas na base da tela
    for (let x = -w * spread / 2 - off; x <= w * spread / 2; x += spacing) g.moveTo(vx + x / spread * 0.05, horizon).lineTo(vx + x, h);
    g.stroke({ width: 1.5, color: t.grid, alpha: t.gridAlpha });
  }
}
