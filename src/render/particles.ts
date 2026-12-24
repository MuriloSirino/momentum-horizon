import { Container, Graphics, Sprite, type Renderer, type Texture } from 'pixi.js';
import { COLORS } from '../config';
import type { Track } from '../track/track';

interface P { s: Sprite; x: number; y: number; vx: number; vy: number; life: number; max: number; size: number; g: number; drag: number; spin: number; fade: boolean }

export interface BurstOpts {
  colors: number[];
  speed: number; // m/s (máximo; cada partícula sorteia 30–100%)
  angle?: number; // direção central (rad); omitido = todas as direções
  spread?: number; // abertura (rad)
  life: number; // s
  size: number; // m
  gravity?: number; // m/s² (para baixo)
  drag?: number; // 1/s
  rect?: boolean; // confete
}

/**
 * Partículas puramente visuais (relógio real; não tocam a simulação). Pool fixo de sprites com textura
 * gerada (nada de imagens externas); o limite vem da opção de qualidade.
 */
export class Particles {
  readonly view = new Container(); // em coordenadas de mundo
  private dots = new Container();
  private trailG = new Graphics();
  private pool: P[] = [];
  private live = 0;
  private dot: Texture;
  private rect: Texture;
  private seed = 1;
  private trail: { x: number; y: number }[] = [];
  private sparks: { ti: number; s: number; sp: Sprite }[] = [];
  limit: number;

  constructor(renderer: Renderer, limit: number, private trackSparkMax = 24) {
    const d = new Graphics();
    for (let r = 16; r > 0; r -= 2) d.circle(16, 16, r).fill({ color: 0xffffff, alpha: 0.12 + (1 - r / 16) * 0.35 });
    this.dot = renderer.generateTexture(d);
    this.rect = renderer.generateTexture(new Graphics().rect(0, 0, 16, 8).fill(0xffffff));
    this.limit = limit;
    this.dots.blendMode = 'add';
    this.view.addChild(this.trailG, this.dots);
  }

  private rnd() { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; }

  burst(x: number, y: number, n: number, o: BurstOpts) {
    for (let i = 0; i < n && this.live < this.limit; i++) {
      let p = this.pool[this.live];
      if (!p) {
        const s = new Sprite(this.dot);
        s.anchor.set(0.5);
        this.dots.addChild(s);
        p = { s, x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, size: 0, g: 0, drag: 0, spin: 0, fade: true };
        this.pool.push(p);
      }
      const a = o.angle === undefined ? this.rnd() * Math.PI * 2 : o.angle + (this.rnd() - 0.5) * (o.spread ?? 1);
      const v = o.speed * (0.3 + 0.7 * this.rnd());
      Object.assign(p, {
        x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: o.life * (0.6 + 0.4 * this.rnd()), max: o.life,
        size: o.size * (0.6 + 0.6 * this.rnd()), g: o.gravity ?? 0, drag: o.drag ?? 1.5, spin: o.rect ? (this.rnd() - 0.5) * 12 : 0, fade: !o.rect,
      });
      p.s.texture = o.rect ? this.rect : this.dot;
      p.s.tint = o.colors[Math.floor(this.rnd() * o.colors.length)];
      p.s.blendMode = o.rect ? 'normal' : 'add';
      p.s.visible = true;
      this.live++;
    }
  }

  /** Rastro de luz do carro em alta velocidade. */
  trailPush(x: number, y: number, on: boolean) {
    if (!on) { if (this.trail.length) this.trail.shift(); }
    else { this.trail.push({ x, y }); if (this.trail.length > 24) this.trail.shift(); }
  }
  clear() {
    for (let i = 0; i < this.live; i++) this.pool[i].s.visible = false;
    this.live = 0;
    this.trail = [];
    this.trailG.clear();
  }

  setTrackSparks(n: number) { this.trackSparkMax = n; for (const s of this.sparks) s.sp.destroy(); this.sparks = []; }

  /** Partículas de energia correndo pelas pistas (sentido +s), mais vivas com a velocidade. */
  private updateSparks(tracks: Track[], dt: number, glow: number) {
    const usable = tracks.map((t, i) => [t, i] as const).filter(([t]) => !t.special && t.length > 2);
    if (!usable.length || this.trackSparkMax === 0) { for (const s of this.sparks) s.sp.visible = false; return; }
    while (this.sparks.length < this.trackSparkMax) {
      const sp = new Sprite(this.dot);
      sp.anchor.set(0.5); sp.tint = COLORS.cyan; sp.blendMode = 'add';
      this.dots.addChild(sp);
      this.sparks.push({ ti: -1, s: 0, sp });
    }
    for (const k of this.sparks) {
      let t = tracks[k.ti];
      if (!t || t.special || k.s > t.length) {
        const [nt, ni] = usable[Math.floor(this.rnd() * usable.length)];
        k.ti = ni; k.s = this.rnd() * nt.length; t = nt;
      }
      k.s += dt * 7;
      const q = t.pointAt(Math.min(k.s, t.length));
      k.sp.position.set(q.x, q.y);
      k.sp.scale.set((0.3 / 32) * (0.6 + glow * 0.6)); // ~0,3 m de diâmetro (textura de 32 px)
      k.sp.alpha = 0.35 + glow * 0.5;
      k.sp.visible = true;
    }
  }

  update(dt: number, tracks: Track[] | null = null, glow = 0) {
    for (let i = 0; i < this.live; i++) {
      const p = this.pool[i];
      p.life -= dt;
      if (p.life <= 0) { // troca com o último vivo (sem alocação)
        p.s.visible = false;
        this.live--;
        const last = this.pool[this.live];
        this.pool[this.live] = p; this.pool[i] = last;
        i--;
        continue;
      }
      const k = Math.exp(-p.drag * dt);
      p.vx *= k; p.vy = p.vy * k - p.g * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      const u = p.life / p.max;
      p.s.position.set(p.x, p.y);
      p.s.scale.set((p.size / 16) * (p.fade ? 0.5 + u * 0.5 : 1));
      p.s.alpha = p.fade ? u : Math.min(1, u * 3);
      p.s.rotation += p.spin * dt;
    }
    const g = this.trailG.clear();
    for (let i = 1; i < this.trail.length; i++) {
      const a = this.trail[i - 1], b = this.trail[i], u = i / this.trail.length;
      g.moveTo(a.x, a.y + 0.45).lineTo(b.x, b.y + 0.45).stroke({ width: 0.35 * u, color: COLORS.gold, alpha: 0.5 * u, cap: 'round' });
    }
    if (tracks) this.updateSparks(tracks, dt, glow); else for (const s of this.sparks) s.sp.visible = false;
  }

  get count() { return this.live; }
}
