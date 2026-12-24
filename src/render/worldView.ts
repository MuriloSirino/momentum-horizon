import { BlurFilter, Container, Graphics } from 'pixi.js';
import { CAMERA, CAR, COLORS, PX_PER_M } from '../config';
import type { LevelData } from '../levels/level';
import type { CarState } from '../physics/sim';
import type { Track, Vec } from '../track/track';
import { doorRect, laserOn, sawPos, type Entity } from '../entities/entities';
import type { Overlay } from '../editor/editor';

/** Câmera: centro (x, y) em metros e zoom (multiplica PX_PER_M). */
export class Camera {
  x = 0; y = 0; zoom = 1;
  get ppm() { return PX_PER_M * this.zoom; }
  apply(c: Container, w: number, h: number) {
    c.scale.set(this.ppm, -this.ppm); // y para cima no mundo
    c.position.set(w / 2 - this.x * this.ppm, h / 2 + this.y * this.ppm);
  }
  toWorld(sx: number, sy: number, w: number, h: number): Vec {
    return { x: (sx - w / 2) / this.ppm + this.x, y: -(sy - h / 2) / this.ppm + this.y };
  }
  zoomAt(factor: number, sx: number, sy: number, w: number, h: number) {
    const before = this.toWorld(sx, sy, w, h);
    this.zoom = Math.min(CAMERA.maxZoom, Math.max(CAMERA.minZoom, this.zoom * factor));
    const after = this.toWorld(sx, sy, w, h);
    this.x += before.x - after.x; this.y += before.y - after.y;
  }
  fit(b: { minX: number; minY: number; maxX: number; maxY: number }, w: number, h: number) {
    this.x = (b.minX + b.maxX) / 2; this.y = (b.minY + b.maxY) / 2;
    this.zoom = Math.max(CAMERA.minZoom, Math.min(w / (b.maxX - b.minX), h / (b.maxY - b.minY)) / PX_PER_M * 0.95);
  }
}

function polyline(g: Graphics, xs: ArrayLike<number>, ys: ArrayLike<number>, n: number) {
  g.moveTo(xs[0], ys[0]);
  for (let i = 1; i < n; i++) g.lineTo(xs[i], ys[i]);
}

/** Pista neon: 3 camadas de brilho (com blur = bloom) + traço ciano + núcleo branco. */
function neonTrack(glow: Graphics, core: Graphics, tracks: Track[]) {
  for (const [w, a] of [[0.7, 0.18], [0.4, 0.35], [0.22, 0.6]] as const) {
    for (const t of tracks) polyline(glow, t.xs, t.ys, t.n);
    glow.stroke({ width: w, color: COLORS.cyan, alpha: a, cap: 'round', join: 'round' });
  }
  for (const t of tracks) polyline(core, t.xs, t.ys, t.n);
  core.stroke({ width: 0.12, color: COLORS.cyan, cap: 'round', join: 'round' });
  for (const t of tracks) polyline(core, t.xs, t.ys, t.n);
  core.stroke({ width: 0.04, color: COLORS.warmWhite, cap: 'round', join: 'round' });
  // setas de direção (sentido +s) a cada 4 m
  for (const t of tracks) {
    for (let s = 2; s < t.length - 1; s += 4) {
      const i = Math.round(s / t.ds), x = t.xs[i], y = t.ys[i], tx = t.tx[i], ty = t.ty[i];
      const nx = -ty, ny = tx;
      core.moveTo(x - tx * 0.18 + nx * 0.12, y - ty * 0.18 + ny * 0.12).lineTo(x, y).lineTo(x - tx * 0.18 - nx * 0.12, y - ty * 0.18 - ny * 0.12);
    }
  }
  core.stroke({ width: 0.035, color: COLORS.warmWhite, alpha: 0.6, cap: 'round', join: 'round' });
}

function starShape(g: Graphics, x: number, y: number, r: number) {
  const pts: number[] = [];
  for (let i = 0; i < 10; i++) {
    const a = Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r * 0.45 : r;
    pts.push(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  return g.poly(pts);
}

/** Carro vetorial: corpo ouro, cabine escura, farol com cone, rodas com miolo ouro. */
function makeCar(): { root: Container; body: Container } {
  const r = CAR.wheelRadius, half = CAR.bodyLength / 2;
  const root = new Container(), body = new Container();
  const cone = new Graphics().poly([half - 0.05, 0.45, half + 3.2, 1.0, half + 3.2, -0.1]).fill({ color: COLORS.warmWhite, alpha: 0.08 });
  cone.blendMode = 'add';
  const wheels = new Graphics();
  for (const wx of [-0.5, 0.5]) {
    wheels.circle(wx, r, r).fill(0x1b0f30).stroke({ width: 0.03, color: COLORS.gold, alpha: 0.6 });
    wheels.circle(wx, r, r * 0.4).fill(COLORS.gold);
  }
  const g = new Graphics()
    .poly([-0.42, 0.58, -0.24, 0.86, 0.22, 0.86, 0.44, 0.58]).fill(COLORS.night).stroke({ width: 0.04, color: COLORS.gold })
    .poly([-0.3, 0.62, -0.18, 0.8, 0.02, 0.8, 0.02, 0.62]).fill({ color: COLORS.warmWhite, alpha: 0.14 })
    .roundRect(-half, 0.24, half * 2, 0.36, 0.12).fill(COLORS.gold)
    .rect(-half + 0.1, 0.38, half * 2 - 0.2, 0.05).fill(COLORS.coral)
    .circle(half - 0.06, 0.46, 0.06).fill(COLORS.warmWhite)
    .rect(-half, 0.42, 0.07, 0.08).fill(COLORS.pink);
  body.addChild(cone, g);
  root.addChild(body, wheels);
  return { root, body };
}

/** Tudo que vive em coordenadas de mundo (metros, y para cima). */
export class WorldView {
  readonly view = new Container();
  private grid = new Graphics();
  private level = new Graphics();
  private ents = new Graphics(); // partes estáticas dos elementos
  private anim = new Graphics(); // partes animadas (redesenhadas por quadro)
  private glow = new Container();
  private glowG = new Graphics();
  private core = new Graphics();
  private ends = new Graphics();
  private moving: { c: Container; t: Track; ti: number }[] = [];
  private movingLayer = new Container();
  private preview = new Graphics();
  private starsLayer = new Container();
  private stars: Graphics[] = [];
  private select = new Graphics();
  private overlayG = new Graphics();
  private marker = new Graphics();
  private car = makeCar();
  private ghost = makeCar();
  private entities: Entity[] = [];
  private vectors = new Graphics();
  private blur = new BlurFilter({ strength: 6, quality: 2 });

  constructor() {
    this.glow.addChild(this.glowG);
    this.glow.filters = [this.blur]; // bloom
    this.glow.blendMode = 'add';
    this.ghost.root.alpha = 0.3;
    this.ghost.root.visible = false;
    this.view.addChild(this.grid, this.level, this.ents, this.anim, this.movingLayer, this.glow, this.core, this.select, this.ends,
      this.preview, this.starsLayer, this.overlayG, this.marker, this.ghost.root, this.car.root, this.vectors);
  }

  setLevel(lv: LevelData, levelTracks: Track[]) {
    const g = this.level.clear();
    for (const pts of lv.fixedTracks) { // plataformas de vidro sob as pistas fixas
      const top = pts.map(([x, y]) => [x, y - 0.12]);
      const bottom = pts.map(([x, y]) => [x, y - 0.7]).reverse();
      g.poly([...top.flat(), ...bottom.flat()]).fill({ color: COLORS.warmWhite, alpha: 0.12 });
      g.moveTo(bottom[0][0], bottom[0][1]);
      for (const [x, y] of bottom) g.lineTo(x, y);
      g.stroke({ width: 0.05, color: COLORS.pink, alpha: 0.8 });
    }
    const [sx, sy] = lv.fixedTracks[0][0];
    g.rect(sx - 0.1, sy - 0.7, 0.5, -(sy - 0.7 - lv.bounds.minY)).fill({ color: COLORS.warmWhite, alpha: 0.06 });
    if (lv.goal) { // meta: pórtico neon + bandeira quadriculada
      const { x, y, w, h } = lv.goal;
      g.rect(x, y, 0.12, h).fill(COLORS.pink).rect(x + w - 0.12, y, 0.12, h).fill(COLORS.pink).rect(x, y + h - 0.12, w, 0.12).fill(COLORS.pink);
      const cs = 0.4;
      for (let i = 0; i < Math.floor(w / cs); i++)
        for (let j = 0; j < 2; j++) g.rect(x + i * cs, y + h + j * cs, cs, cs).fill((i + j) % 2 ? COLORS.night : COLORS.warmWhite);
      g.rect(x, y, w, h).fill({ color: COLORS.gold, alpha: 0.07 });
    }

    this.entities = lv.entities ?? [];
    this.drawEntities();

    // plataformas especiais: cada uma num container próprio (posição/rotação/opacidade por quadro)
    this.movingLayer.removeChildren();
    this.moving = [];
    levelTracks.forEach((t, ti) => {
      if (!t.special) return;
      const p = t.props;
      const c = new Container();
      const deck = new Graphics();
      const top = Array.from({ length: t.n }, (_, i) => [t.xs[i], t.ys[i] - 0.12]);
      const bottom = Array.from({ length: t.n }, (_, i) => [t.xs[i], t.ys[i] - 0.6]).reverse();
      const breakable = p.breakAfter !== undefined;
      const fill = p.bounce ? COLORS.pink : p.magnetic ? 0x6c3bd1 : breakable ? COLORS.warmWhite : COLORS.violet;
      deck.poly([...top.flat(), ...bottom.flat()]).fill({ color: fill, alpha: breakable ? 0.25 : 0.6 }).stroke({ width: 0.05, color: COLORS.pink });
      if (p.bounce) { // molas sob a plataforma elástica
        for (let i = 2; i < t.n - 2; i += 6) deck.moveTo(t.xs[i], t.ys[i] - 0.6).lineTo(t.xs[i] + 0.15, t.ys[i] - 0.45).lineTo(t.xs[i] - 0.15, t.ys[i] - 0.3).lineTo(t.xs[i], t.ys[i] - 0.15);
        deck.stroke({ width: 0.05, color: COLORS.warmWhite });
      }
      if (p.magnetic) for (let i = 3; i < t.n; i += 8) deck.circle(t.xs[i], t.ys[i] - 0.36, 0.08).fill(COLORS.warmWhite);
      if (breakable) { // rachaduras
        for (let i = 4; i < t.n - 4; i += 9) deck.moveTo(t.xs[i], t.ys[i] - 0.12).lineTo(t.xs[i] + 0.2, t.ys[i] - 0.35).lineTo(t.xs[i] - 0.1, t.ys[i] - 0.6);
        deck.stroke({ width: 0.04, color: COLORS.pink, alpha: 0.9 });
      }
      if (p.motion?.pivot) deck.circle(p.motion.pivot[0], p.motion.pivot[1] - 0.36, 0.18).fill(COLORS.gold);
      const gl = new Graphics(), co = new Graphics();
      neonTrack(gl, co, [t]);
      gl.alpha = 0.6;
      c.addChild(deck, gl, co);
      this.movingLayer.addChild(c);
      this.moving.push({ c, t, ti });
      const m = p.motion;
      if (m && (m.ax || m.ay)) { // trilho do movimento (tracejado)
        const ax = m.ax ?? 0, ay = m.ay ?? 0, mx = (t.xs[0] + t.xs[t.n - 1]) / 2, my = t.ys[0];
        for (let k = -1; k < 1; k += 2 / 8) g.moveTo(mx + ax * k, my + ay * k).lineTo(mx + ax * (k + 1 / 8), my + ay * (k + 1 / 8));
        g.stroke({ width: 0.05, color: COLORS.pink, alpha: 0.5 });
      }
    });

    this.starsLayer.removeChildren();
    this.stars = (lv.stars ?? []).map(([sx2, sy2]) => {
      const s = new Graphics();
      s.circle(0, 0, 0.75).fill({ color: COLORS.star, alpha: 0.15 });
      starShape(s, 0, 0, 0.45).fill(COLORS.star).stroke({ width: 0.04, color: COLORS.warmWhite });
      s.position.set(sx2, sy2);
      this.starsLayer.addChild(s);
      return s;
    });
  }

  private drawEntities() {
    const g = this.ents.clear();
    for (const e of this.entities) {
      if (e.type === 'spikes') {
        g.rect(e.x, e.y, e.w, e.h).fill({ color: COLORS.night, alpha: 0.6 });
        const n = Math.max(1, Math.round(e.w / 0.5)), tw = e.w / n;
        for (let i = 0; i < n; i++) g.poly([e.x + i * tw, e.y + e.h - 0.45, e.x + (i + 0.5) * tw, e.y + e.h, e.x + (i + 1) * tw, e.y + e.h - 0.45]);
        g.fill(COLORS.warmWhite).stroke({ width: 0.04, color: COLORS.pink });
        if (e.h > 1) { // espinhos também embaixo (parede no ar)
          for (let i = 0; i < n; i++) g.poly([e.x + i * tw, e.y + 0.45, e.x + (i + 0.5) * tw, e.y, e.x + (i + 1) * tw, e.y + 0.45]);
          g.fill(COLORS.warmWhite).stroke({ width: 0.04, color: COLORS.pink });
        }
        g.rect(e.x, e.y, e.w, e.h).stroke({ width: 0.05, color: COLORS.pink, alpha: 0.8 });
      } else if (e.type === 'booster') {
        g.roundRect(e.x, e.y, e.w, e.h, 0.3).fill({ color: COLORS.coral, alpha: 0.12 }).stroke({ width: 0.06, color: COLORS.coral, alpha: 0.8 });
      } else if (e.type === 'spring') {
        const a = (e.angle * Math.PI) / 180, nx = Math.cos(a), ny = Math.sin(a), tx = -ny, ty = nx;
        const hw = e.w / 2;
        g.moveTo(e.x - tx * hw, e.y - ty * hw).lineTo(e.x + tx * hw, e.y + ty * hw).stroke({ width: 0.14, color: COLORS.pink, cap: 'round' });
        const bx = e.x - nx * 0.8, by = e.y - ny * 0.8; // mola em zigue-zague sob a placa
        g.moveTo(bx, by);
        for (let i = 1; i <= 6; i++) { const u = i / 6, side = i % 2 ? 1 : -1; g.lineTo(bx + nx * 0.8 * u + tx * 0.35 * side * (i < 6 ? 1 : 0), by + ny * 0.8 * u + ty * 0.35 * side * (i < 6 ? 1 : 0)); }
        g.stroke({ width: 0.07, color: COLORS.warmWhite });
        g.moveTo(bx - tx * hw * 0.7, by - ty * hw * 0.7).lineTo(bx + tx * hw * 0.7, by + ty * hw * 0.7).stroke({ width: 0.1, color: COLORS.violet });
      } else if (e.type === 'magnet') {
        g.circle(e.x, e.y, e.r).fill({ color: COLORS.violet, alpha: 0.12 }).stroke({ width: 0.05, color: COLORS.pink, alpha: 0.35 });
        // ímã em ferradura
        g.moveTo(e.x - 0.7, e.y + 0.2).arc(e.x, e.y + 0.2, 0.7, Math.PI, 0, true).stroke({ width: 0.35, color: COLORS.pink });
        g.rect(e.x - 0.875, e.y + 0.2, 0.35, 0.4).fill(COLORS.warmWhite).rect(e.x + 0.525, e.y + 0.2, 0.35, 0.4).fill(COLORS.warmWhite);
      } else if (e.type === 'portal') {
        g.moveTo(e.x, e.y).lineTo(e.tx, e.ty).stroke({ width: 0.04, color: COLORS.gold, alpha: 0.25 });
      } else if (e.type === 'brake') {
        g.roundRect(e.x, e.y, e.w, e.h, 0.3).fill({ color: COLORS.violet, alpha: 0.25 }).stroke({ width: 0.06, color: COLORS.pink, alpha: 0.8 });
      } else if (e.type === 'wall') {
        g.rect(e.x, e.y, e.w, e.h).fill(0x241046).stroke({ width: 0.08, color: COLORS.pink });
        for (let yy = e.y + 0.5; yy < e.y + e.h - 0.4; yy += 0.8) g.moveTo(e.x, yy).lineTo(e.x + e.w, yy + 0.4);
        g.stroke({ width: 0.05, color: COLORS.pink, alpha: 0.4 });
      } else if (e.type === 'laser') { // emissores nas pontas
        g.rect(e.x - 0.15, e.y - 0.3, e.w + 0.3, 0.3).fill(COLORS.violet).stroke({ width: 0.04, color: COLORS.pink });
        g.rect(e.x - 0.15, e.y + e.h, e.w + 0.3, 0.3).fill(COLORS.violet).stroke({ width: 0.04, color: COLORS.pink });
      } else if (e.type === 'door') { // batentes e caixa da persiana
        g.rect(e.x - 0.15, e.y, 0.15, e.h).rect(e.x + e.w, e.y, 0.15, e.h).fill(0x241046);
        g.rect(e.x - 0.25, e.y + e.h, e.w + 0.5, 0.35).fill(COLORS.violet).stroke({ width: 0.04, color: COLORS.pink });
      } else if (e.type === 'barrier') {
        g.rect(e.x, e.y, e.w, e.h).fill({ color: COLORS.gold, alpha: 0.12 });
      } else if (e.type === 'wind') {
        g.rect(e.x, e.y, e.w, e.h).fill({ color: COLORS.warmWhite, alpha: 0.04 }).stroke({ width: 0.04, color: COLORS.warmWhite, alpha: 0.25 });
        const len = Math.hypot(e.fx, e.fy) || 1, dx = e.fx / len, dy = e.fy / len; // ventilador do lado de onde o vento sai
        g.circle(e.x + e.w / 2 - (dx * e.w) / 2, e.y + e.h / 2 - (dy * e.h) / 2, 0.5).fill(COLORS.violet).stroke({ width: 0.06, color: COLORS.warmWhite });
      } else if (e.type === 'lowgrav') {
        g.rect(e.x, e.y, e.w, e.h).fill({ color: 0x6f8cff, alpha: 0.08 }).stroke({ width: 0.05, color: 0x9fb4ff, alpha: 0.35 });
      } else if (e.type === 'inverter') {
        g.circle(e.x, e.y, e.r).fill({ color: COLORS.violet, alpha: 0.5 }).stroke({ width: 0.08, color: COLORS.warmWhite });
      }
    }
  }


  /** Anima elementos e plataformas: tSim = tempo da simulação (plataformas), time = relógio (efeitos). */
  animate(tSim: number, time: number, solid: (ti: number) => boolean = () => true) {
    for (const { c, t, ti } of this.moving) {
      const f = t.frameAt(tSim);
      c.pivot.set(f.px, f.py); c.position.set(f.px + f.ox, f.py + f.oy); c.rotation = f.th;
      c.alpha = solid(ti) ? 1 : t.props.breakAfter !== undefined ? 0 : 0.15;
    }
    const g = this.anim.clear();
    for (const e of this.entities) {
      if (e.type === 'brake') { // chevrons para trás
        const n = Math.max(2, Math.floor(e.w / 1.2)), sp = e.w / n, off = (time * 1.5) % sp, cy = e.y + e.h / 2, hh = Math.min(0.6, e.h / 3);
        for (let i = 0; i < n; i++) { const x = e.x + e.w - i * sp - off; if (x - 0.4 < e.x) continue; g.moveTo(x, cy + hh).lineTo(x - 0.4, cy).lineTo(x, cy - hh); }
        g.stroke({ width: 0.12, color: COLORS.pink, cap: 'round', join: 'round' });
      } else if (e.type === 'laser') {
        if (laserOn(e, tSim)) {
          g.rect(e.x - 0.1, e.y, e.w + 0.2, e.h).fill({ color: 0xe040fb, alpha: 0.3 });
          g.rect(e.x + e.w * 0.3, e.y, e.w * 0.4, e.h).fill(COLORS.warmWhite);
        } else g.rect(e.x + e.w * 0.4, e.y, e.w * 0.2, e.h).fill({ color: 0xe040fb, alpha: 0.15 });
      } else if (e.type === 'door') {
        const r = doorRect(e, tSim);
        if (r.h > 0) {
          g.rect(r.x, r.y, r.w, r.h).fill(0x3a1a6a).stroke({ width: 0.05, color: COLORS.pink });
          for (let yy = r.y + 0.3; yy < r.y + r.h; yy += 0.4) g.moveTo(r.x, yy).lineTo(r.x + r.w, yy);
          g.stroke({ width: 0.03, color: COLORS.pink, alpha: 0.5 });
        }
      } else if (e.type === 'saw') {
        const c = sawPos(e, tSim), n = 12, rot = time * 8;
        const pts: number[] = [];
        for (let i = 0; i < n * 2; i++) { const a = rot + (i * Math.PI) / n, rr = i % 2 ? e.r * 0.78 : e.r; pts.push(c.x + Math.cos(a) * rr, c.y + Math.sin(a) * rr); }
        if (e.period) g.moveTo(e.x - (e.ax ?? 0), e.y - (e.ay ?? 0)).lineTo(e.x + (e.ax ?? 0), e.y + (e.ay ?? 0)).stroke({ width: 0.04, color: COLORS.pink, alpha: 0.3 });
        g.poly(pts).fill(0xd9d4ff).stroke({ width: 0.05, color: COLORS.pink });
        g.circle(c.x, c.y, e.r * 0.3).fill(COLORS.violet);
      } else if (e.type === 'barrier') {
        for (let i = 0; i < 4; i++) { const yy = e.y + ((time * 1.2 + i / 4) % 1) * (e.h - 0.2); g.moveTo(e.x, yy).lineTo(e.x + e.w, yy + 0.2); }
        g.stroke({ width: 0.06, color: COLORS.gold, alpha: 0.8 });
        g.rect(e.x, e.y, e.w, e.h).stroke({ width: 0.05, color: COLORS.gold, alpha: 0.6 + 0.3 * Math.sin(time * 4) });
      } else if (e.type === 'wind') {
        const len = Math.hypot(e.fx, e.fy) || 1, dx = e.fx / len, dy = e.fy / len;
        for (let i = 0; i < 8; i++) {
          const u = (time * 0.8 + i * 0.37) % 1, v = ((i * 0.61) % 1) * 0.8 + 0.1;
          // partículas: posição transversal fixa (v), avançando na direção do vento (u)
          const px = Math.abs(dx) > Math.abs(dy) ? e.x + (dx > 0 ? u : 1 - u) * e.w : e.x + v * e.w;
          const py = Math.abs(dx) > Math.abs(dy) ? e.y + v * e.h : e.y + (dy > 0 ? u : 1 - u) * e.h;
          g.moveTo(px, py).lineTo(px + dx * 0.8, py + dy * 0.8);
        }
        g.stroke({ width: 0.06, color: COLORS.warmWhite, alpha: 0.5, cap: 'round' });
      } else if (e.type === 'lowgrav') {
        for (let i = 0; i < 10; i++) g.circle(e.x + ((i * 0.37) % 1) * e.w, e.y + ((time * 0.1 + i * 0.23) % 1) * e.h, 0.08);
        g.fill({ color: 0x9fb4ff, alpha: 0.6 });
      } else if (e.type === 'inverter') {
        const s2 = Math.sin(time * 3) * 0.15;
        g.moveTo(e.x - 0.25, e.y + 0.1 + s2).lineTo(e.x, e.y + 0.45 + s2).lineTo(e.x + 0.25, e.y + 0.1 + s2);
        g.moveTo(e.x - 0.25, e.y - 0.1 - s2).lineTo(e.x, e.y - 0.45 - s2).lineTo(e.x + 0.25, e.y - 0.1 - s2);
        g.stroke({ width: 0.08, color: COLORS.gold, cap: 'round', join: 'round' });
      }

      if (e.type === 'booster') { // chevrons correndo
        const n = Math.max(2, Math.floor(e.w / 1.2)), sp = e.w / n, off = (time * 3) % sp;
        const cy = e.y + e.h / 2, hh = Math.min(0.6, e.h / 3);
        for (let i = 0; i < n; i++) {
          const x = e.x + i * sp + off;
          if (x + 0.4 > e.x + e.w) continue;
          g.moveTo(x, cy + hh).lineTo(x + 0.4, cy).lineTo(x, cy - hh);
        }
        g.stroke({ width: 0.12, color: COLORS.coral, cap: 'round', join: 'round' });
      } else if (e.type === 'magnet') {
        const k = (time * 0.6) % 1;
        g.circle(e.x, e.y, e.r * (1 - k)).stroke({ width: 0.05, color: COLORS.pink, alpha: 0.4 * k });
      } else if (e.type === 'portal') {
        for (const [px, py, col] of [[e.x, e.y, COLORS.pink], [e.tx, e.ty, COLORS.gold]] as const) {
          g.circle(px, py, e.r).fill({ color: col, alpha: 0.18 }).stroke({ width: 0.12, color: col });
          for (let i = 0; i < 3; i++) {
            const a = time * 2 + (i * 2 * Math.PI) / 3;
            g.moveTo(px + Math.cos(a) * e.r * 0.6, py + Math.sin(a) * e.r * 0.6).arc(px, py, e.r * 0.6, a, a + 1.2).stroke({ width: 0.06, color: COLORS.warmWhite, alpha: 0.8 });
          }
        }
      }
    }
    for (const s of this.stars) { s.rotation = Math.sin(time * 1.5 + s.x) * 0.25; s.scale.set(1 + Math.sin(time * 3 + s.x) * 0.06); }
  }

  /** Insere uma camada (ex.: partículas) logo abaixo do carro. */
  addLayer(c: Container) { this.view.addChildAt(c, this.view.getChildIndex(this.ghost.root)); }

  /** Qualidade: bloom (blur no brilho da pista) só em média/alta. */
  setQuality(bloom: boolean, blurQuality: number) {
    this.blur.quality = blurQuality;
    this.blur.strength = blurQuality > 1 ? 6 : 4;
    this.glow.filters = bloom ? [this.blur] : [];
    this.glow.visible = true;
  }

  /** Vetores do painel avançado: velocidade (ciano) e gravidade (rosa). */
  drawVectors(st: CarState | null) {
    const g = this.vectors.clear();
    if (!st) return;
    const cx = st.x - Math.sin(st.angle) * 0.45, cy = st.y + Math.cos(st.angle) * 0.45;
    const arrow = (dx: number, dy: number, color: number) => {
      const l = Math.hypot(dx, dy);
      if (l < 0.05) return;
      const ux = dx / l, uy = dy / l, ex = cx + dx, ey = cy + dy;
      g.moveTo(cx, cy).lineTo(ex, ey).moveTo(ex - ux * 0.35 - uy * 0.2, ey - uy * 0.35 + ux * 0.2).lineTo(ex, ey).lineTo(ex - ux * 0.35 + uy * 0.2, ey - uy * 0.35 - ux * 0.2);
      g.stroke({ width: 0.09, color, cap: 'round', join: 'round' });
    };
    arrow(st.vx * 0.15, st.vy * 0.15, COLORS.cyan);
    arrow(0, -1.6 * st.gravSign, COLORS.pink);
  }

  setStarsCollected(c: boolean[]) { this.stars.forEach((s, i) => (s.visible = !c[i])); }

  /** Pistas estáticas (fixas + jogador); as móveis são desenhadas em setLevel. */
  drawTracks(tracks: Track[], showEnds: boolean) {
    const st = tracks.filter((t) => !t.special);
    const gl = this.glowG.clear(), c = this.core.clear(), e = this.ends.clear();
    neonTrack(gl, c, st);
    if (showEnds) {
      for (const t of st) {
        if (!t.fixed) e.circle(t.xs[0], t.ys[0], 0.18);
        e.circle(t.xs[t.n - 1], t.ys[t.n - 1], 0.18);
      }
      e.stroke({ width: 0.05, color: COLORS.pink, alpha: 0.9 });
    }
  }

  setSelection(t: Track | null) {
    const g = this.select.clear();
    if (!t) return;
    polyline(g, t.xs, t.ys, t.n);
    g.stroke({ width: 0.45, color: COLORS.pink, alpha: 0.35, cap: 'round', join: 'round' });
  }

  /** Brilho da pista ligado à velocidade. */
  setSpeedGlow(speed: number) { this.glow.alpha = 0.55 + 0.45 * Math.min(1, speed / 25); }

  drawPreview(points: Vec[] | null, won = false) {
    const g = this.preview.clear();
    if (!points || points.length < 2) return;
    let acc = 0;
    for (let i = 1; i < points.length; i++) {
      acc += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
      if (acc >= 0.6) { acc = 0; g.circle(points[i].x, points[i].y, 0.07); }
    }
    g.fill({ color: COLORS.warmWhite, alpha: 0.7 });
    const end = points[points.length - 1];
    if (won) starShape(g, end.x, end.y + 0.8, 0.3).fill(COLORS.star);
    else {
      const s = 0.3;
      g.moveTo(end.x - s, end.y - s).lineTo(end.x + s, end.y + s).moveTo(end.x - s, end.y + s).lineTo(end.x + s, end.y - s);
      g.stroke({ width: 0.08, color: COLORS.pink, alpha: 0.8 });
    }
  }

  drawOverlay(o: Overlay) {
    const g = this.overlayG.clear();
    for (const l of o.lines) {
      if (l.length < 2) continue;
      g.moveTo(l[0].x, l[0].y);
      for (const p of l) g.lineTo(p.x, p.y);
      g.stroke({ width: 0.08, color: COLORS.warmWhite, alpha: 0.85, cap: 'round', join: 'round' });
    }
    for (const c of o.circles) g.circle(c.c.x, c.c.y, c.r).stroke({ width: 0.05, color: COLORS.pink });
  }

  drawGrid(on: boolean, b: { x0: number; y0: number; x1: number; y1: number }, step: number) {
    const g = this.grid.clear();
    if (!on) return;
    const n = (b.x1 - b.x0) / step;
    const s = n > 150 ? step * 5 : step;
    for (let x = Math.floor(b.x0 / s) * s; x <= b.x1; x += s) g.moveTo(x, b.y0).lineTo(x, b.y1);
    for (let y = Math.floor(b.y0 / s) * s; y <= b.y1; y += s) g.moveTo(b.x0, y).lineTo(b.x1, y);
    g.stroke({ width: 0.02, color: COLORS.warmWhite, alpha: 0.12 });
  }

  setMarker(p: Vec | null) {
    const g = this.marker.clear();
    if (!p) return;
    const s = 0.45;
    g.circle(p.x, p.y, 0.7).fill({ color: COLORS.pink, alpha: 0.18 });
    g.moveTo(p.x - s, p.y - s).lineTo(p.x + s, p.y + s).moveTo(p.x - s, p.y + s).lineTo(p.x + s, p.y - s);
    g.stroke({ width: 0.12, color: COLORS.pink, cap: 'round' });
  }

  private pose(car: { root: Container; body: Container }, st: CarState, g: number) {
    car.root.position.set(st.x, st.y);
    car.root.rotation = st.angle;
    car.root.scale.x = st.facing;
    // suspensão visual: o corpo afunda com força G alta
    const comp = st.mode === 'EM_PISTA' ? Math.max(-1, Math.min(2, st.nPerM / g - 1)) : -0.5;
    car.body.y = -0.04 * comp;
  }

  updateCar(st: CarState, g: number) { this.pose(this.car, st, g); }

  updateGhost(st: CarState | null, g: number) {
    this.ghost.root.visible = !!st;
    if (st) this.pose(this.ghost, st, g);
  }
}
