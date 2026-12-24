import { PHYS, type PhysicsParams } from '../config';
import type { TrackWorld } from '../track/world';
import type { Vec } from '../track/track';
import {
  circleHitsRect, doorRect, field, inRect, laserOn, onSpring, sawPos, zonePower, type Entity, type EntityType,
} from '../entities/entities';

export type Mode = 'EM_PISTA' | 'VOO';
export type Status = 'running' | 'won' | 'failed';
export type FailReason = 'fell' | 'crash' | 'stopped' | 'timeout' | 'hazard';

export interface Rect { x: number; y: number; w: number; h: number }

export interface SimSetup {
  world: TrackWorld;
  start: { track: number; s: number; v: number };
  params?: Partial<PhysicsParams>;
  goal?: Rect;
  bounds?: { minX: number; minY: number; maxX: number; maxY: number };
  entities?: Entity[];
  stars?: Vec[];
  fuel?: number; // segundos de impulso disponíveis
  inputs?: number[]; // índices de passo em que o impulso foi acionado (replay/ghost)
}

export type EventType =
  | 'detach' | 'launch' | 'land' | 'perfect' | 'win' | 'fail'
  | 'star' | 'spring' | 'portal' | 'booster' | 'boost' | 'loop' | 'jump'
  | 'invert' | 'bounce' | 'crack' | 'vanish' | 'barrier';
export interface SimEvent { type: EventType; t: number; x: number; y: number; value?: number }

/** Diagnóstico da última perda de contato. */
export interface Diag { x: number; y: number; kind: 'loop' | 'crest'; missingKmh: number }

export interface Stats {
  maxSpeed: number; airTime: number; longestJump: number; perfect: number; loops: number; streak: number; bestStreak: number;
}

export interface CarState {
  mode: Mode;
  status: Status;
  failReason?: FailReason;
  hazard?: { type: EntityType; minSpeed?: number }; // o que causou falha 'hazard'
  lostContact: boolean; // a última saída da pista foi por força normal < 0
  diag?: Diag;
  t: number;
  step: number; // passos fixos executados
  track: number; s: number; v: number; // em pista
  side: 1 | -1; // lado do carro: +1 = à esquerda da direção +s
  at: number; // aceleração tangencial (m/s²)
  nPerM: number; // força normal / massa (m/s²); força G = nPerM / g
  x: number; y: number; vx: number; vy: number; // ponto de contato (centro entre as rodas), mundo
  angle: number; // eixo do carro (rad, anti-horário); "cima" do carro = normal esquerda do eixo
  angVel: number;
  facing: 1 | -1; // 1 = andando no sentido do eixo
  gravSign: 1 | -1; // -1 depois de um inversor de gravidade
  fuel: number;
  boosting: number; // s restantes do impulso atual
  stars: boolean[];
  stats: Stats;
}

const RAD = Math.PI / 180;

/** Simulação determinística do carrinho em trilhos (passo fixo). Sem render, sem aleatoriedade. */
export class Simulation {
  readonly p: PhysicsParams;
  readonly state: CarState;
  readonly events: SimEvent[] = [];
  readonly inputs: number[];
  /** Instante em que cada plataforma quebrável quebra (Infinity = intacta). */
  readonly breakAt: number[];
  private ents: Entity[];
  private stars: Vec[];
  private inPtr = 0;
  private flightStart = 0;
  private flightX = 0;
  private stillTime = 0;
  private spinAcc = 0;
  private lastAngle = 0;
  private resetSpin = true;
  private inside: boolean[]; // por entidade: já estava dentro (borda de entrada)
  private portalLock = -1;

  constructor(private setup: SimSetup) {
    this.p = { ...PHYS, ...setup.params };
    this.ents = setup.entities ?? [];
    this.stars = setup.stars ?? [];
    this.inputs = [...(setup.inputs ?? [])];
    this.inside = this.ents.map(() => false);
    this.breakAt = setup.world.tracks.map(() => Infinity);
    const { track, s, v } = setup.start;
    this.state = {
      mode: 'EM_PISTA', status: 'running', lostContact: false, t: 0, step: 0,
      track, s, v, side: 1, at: 0, nPerM: this.p.g,
      x: 0, y: 0, vx: 0, vy: 0, angle: 0, angVel: 0, facing: 1, gravSign: 1,
      fuel: setup.fuel ?? 0, boosting: 0,
      stars: this.stars.map(() => false),
      stats: { maxSpeed: 0, airTime: 0, longestJump: 0, perfect: 0, loops: 0, streak: 0, bestStreak: 0 },
    };
    this.touch(track);
    this.syncPose();
  }

  get world() { return this.setup.world; }

  /** A plataforma é sólida no instante t? (some/volta, quebrada) */
  solid(ti: number, t: number): boolean {
    if (t >= this.breakAt[ti]) return false;
    const b = this.world.tracks[ti].props.blink;
    if (!b) return true;
    const T = b.on + b.off;
    return ((((t + (b.phase ?? 0)) % T) + T) % T) < b.on;
  }

  /** Primeiro contato com uma plataforma quebrável inicia a contagem. */
  private touch(ti: number) {
    const ba = this.world.tracks[ti].props.breakAfter;
    if (ba !== undefined && this.breakAt[ti] === Infinity) {
      this.breakAt[ti] = this.state.t + ba;
      this.emit('crack');
    }
  }

  /** Aciona o impulso (jogo ao vivo). Fica registrado em `inputs` para replay. */
  press() {
    if (this.state.status === 'running') this.inputs.push(this.state.step);
  }

  /** Um passo fixo (p.dt) dividido em subpassos. */
  step() {
    const st = this.state, p = this.p;
    if (st.status !== 'running') return;
    while (this.inPtr < this.inputs.length && this.inputs[this.inPtr] <= st.step) {
      if (this.inputs[this.inPtr] === st.step && st.fuel >= p.boostPulse - 1e-9 && st.boosting <= 0) {
        st.fuel -= p.boostPulse;
        st.boosting = p.boostPulse;
        this.emit('boost');
      }
      this.inPtr++;
    }
    const h = p.dt / p.substeps;
    for (let i = 0; i < p.substeps && st.status === 'running'; i++) {
      if (st.mode === 'EM_PISTA') this.trackSub(h); else this.flightSub(h);
      st.t += h;
      if (st.boosting > 0) st.boosting = Math.max(0, st.boosting - h);
      if (st.status === 'running') { this.syncPose(); this.checkEntities(); }
    }
    st.step++;
    if (st.status !== 'running') return;
    const speed = Math.hypot(st.vx, st.vy);
    if (speed > st.stats.maxSpeed) st.stats.maxSpeed = speed;
    if (st.mode === 'VOO') st.stats.airTime += p.dt;
    const { goal, bounds } = this.setup;
    if (goal && inRect(st.x, st.y, goal)) {
      st.status = 'won';
      this.emit('win');
      return;
    }
    if (bounds && (st.y < bounds.minY || st.y > bounds.maxY + 10 || st.x < bounds.minX || st.x > bounds.maxX)) return this.fail('fell');
    if (st.mode === 'EM_PISTA' && Math.abs(st.v) < p.stopSpeed) {
      this.stillTime += p.dt;
      if (this.stillTime > p.stopTime) return this.fail('stopped');
    } else this.stillTime = 0;
    if (st.t > p.maxSimTime) this.fail('timeout');
  }

  /** Roda até terminar (ou maxSteps). Útil para testes e previsão headless. */
  run(maxSteps = Math.ceil(this.p.maxSimTime / this.p.dt) + 1, onStep?: (s: CarState) => void) {
    for (let i = 0; i < maxSteps && this.state.status === 'running'; i++) {
      this.step();
      onStep?.(this.state);
    }
    return this.state;
  }

  private thrust(x: number, y: number) {
    const z = zonePower(this.ents, x, y);
    return { push: z.boost + (this.state.boosting > 0 ? this.p.boostAccel : 0), brake: z.brake };
  }

  private trackSub(h: number) {
    const st = this.state, p = this.p;
    const tr = this.world.tracks[st.track];
    const q = tr.worldAt(st.s, st.t);
    if (!this.solid(st.track, st.t)) { // a plataforma sumiu/quebrou sob o carro
      this.toFlight(q.x, q.y, q.tx * st.v + q.fvx, q.ty * st.v + q.fvy, 'vanish');
      this.flightSub(h);
      return;
    }
    // campo externo no referencial da pista (plataforma móvel/giratória: menos aceleração do referencial e Coriolis)
    const F = field(this.ents, q.x, q.y, p.g, st.gravSign);
    const fx = F.x - q.fax + 2 * q.w * q.ty * st.v, fy = F.y - q.fay - 2 * q.w * q.tx * st.v;
    const ncx = -q.ty * st.side, ncy = q.tx * st.side; // normal que aponta para o carro
    // N/m = v²κ·lado − F·n_c   (derivação em physics/README.md)
    const n = st.v * st.v * q.k * st.side - (fx * ncx + fy * ncy);
    st.nPerM = n;
    if (n < -p.detachTolerance && !tr.props.magnetic) {
      st.lostContact = true;
      st.diag = this.diagnose(q.k * st.side, fx * ncx + fy * ncy, q.x, q.y);
      this.toFlight(q.x, q.y, q.tx * st.v + q.fvx, q.ty * st.v + q.fvy, 'detach');
      st.angVel = st.v * q.k;
      this.flightSub(h);
      return;
    }
    const v0 = st.v;
    const dir = Math.sign(st.v) || st.facing * st.side;
    const th = this.thrust(q.x, q.y);
    st.v += (fx * q.tx + fy * q.ty + dir * th.push) * h;
    const fr = (p.rollingFriction * (tr.props.magnetic ? Math.abs(n) : Math.max(0, n)) + p.airDrag * st.v * st.v + th.brake) * h;
    st.v -= Math.sign(st.v) * Math.min(Math.abs(st.v), fr); // atrito e freio nunca invertem o sentido
    st.at = (st.v - v0) / h;
    st.s += st.v * h;
    if (st.s > tr.length || st.s < 0) this.leaveEnd(st.s > tr.length ? 1 : 0);
  }

  /**
   * Por que soltou: numa curva "por dentro" (loop), estima quantos km/h faltavam na entrada da curva.
   * Usa energia sem atrito: exige v² ≥ F·n/(κ·lado) em todo o trecho curvo à frente.
   */
  private diagnose(kSide: number, fn: number, x: number, y: number): Diag {
    const st = this.state, p = this.p;
    if (kSide <= 0.02) return { x, y, kind: 'crest', missingKmh: 0 };
    const tr = this.world.tracks[st.track];
    const dir = Math.sign(st.v) || 1, ds = tr.ds, g = p.g * st.gravSign;
    const v2 = st.v * st.v, y0 = tr.pointAt(st.s).y;
    let need = fn / kSide;
    for (let s = st.s + dir * ds; s > 0 && s < tr.length; s += dir * ds) { // à frente, enquanto curva por dentro
      const q = tr.pointAt(s);
      const ks = q.k * st.side;
      if (ks <= 0.02) break;
      need = Math.max(need, (-g * q.tx * st.side) / ks + 2 * g * (q.y - y0)); // F·n_c só com gravidade = −g·n_c,y
    }
    let yMin = y0; // entrada da curva: ponto mais baixo para trás
    for (let s = st.s - dir * ds; s > 0 && s < tr.length; s -= dir * ds) {
      const q = tr.pointAt(s);
      if (q.k * st.side <= 0.02) break;
      yMin = Math.min(yMin, q.y);
    }
    const vb2 = v2 + 2 * g * (y0 - yMin);
    const missing = Math.sqrt(Math.max(0, vb2 + Math.max(0, need - v2))) - Math.sqrt(Math.max(0, vb2));
    return { x, y, kind: 'loop', missingKmh: Math.max(1, Math.ceil(missing * 3.6)) };
  }

  /** O carro passou de uma ponta: segue pela emenda ou é lançado em voo. */
  private leaveEnd(end: 0 | 1) {
    const st = this.state, p = this.p;
    const tr = this.world.tracks[st.track];
    const over = end ? st.s - tr.length : -st.s;
    const q = tr.worldAt(end ? tr.length : 0, st.t);
    const dir = Math.sign(st.v) || 1;
    const dx = q.tx * dir, dy = q.ty * dir; // direção de movimento
    const ncx = -q.ty * st.side, ncy = q.tx * st.side;
    const speed = Math.abs(st.v);
    const link = this.world.joinOf(st.track, end);
    if (link && this.solid(link.track, st.t)) {
      const nt = this.world.tracks[link.track];
      const q2 = nt.pointAt(link.end ? nt.length : 0);
      const dir2 = link.end === 0 ? 1 : -1;
      const d2x = q2.tx * dir2, d2y = q2.ty * dir2;
      const ang = Math.acos(Math.max(-1, Math.min(1, dx * d2x + dy * d2y)));
      const convex = d2x * ncx + d2y * ncy < 0;
      if (!(convex && ang > p.convexKinkDeg * RAD)) {
        st.track = link.track;
        st.side = ncx * -q2.ty + ncy * q2.tx >= 0 ? 1 : -1;
        st.v = speed * Math.cos(ang) * dir2; // quina côncava: perde a componente normal
        st.s = link.end === 0 ? Math.min(over, nt.length) : Math.max(0, nt.length - over);
        this.touch(link.track);
        return;
      }
    }
    st.s = end ? tr.length : 0;
    this.toFlight(q.x + dx * over, q.y + dy * over, dx * speed + q.fvx, dy * speed + q.fvy, 'launch');
  }

  private toFlight(x: number, y: number, vx: number, vy: number, ev: EventType) {
    const st = this.state;
    if (ev !== 'detach') st.lostContact = false;
    if (st.mode === 'EM_PISTA') {
      // afasta 1 mm para o lado do carro: evita reencontrar a pista no próprio ponto de saída
      const q = this.world.tracks[st.track].worldAt(st.s, st.t);
      x += -q.ty * st.side * 1e-3; y += q.tx * st.side * 1e-3;
      this.flightStart = st.t;
      this.flightX = x;
    }
    st.mode = 'VOO';
    st.x = x; st.y = y; st.vx = vx; st.vy = vy;
    st.angVel = 0;
    st.nPerM = 0;
    st.at = 0;
    this.spinAcc = 0;
    this.emit(ev);
  }

  private flightSub(h: number) {
    const st = this.state, p = this.p;
    const ox = st.x, oy = st.y;
    const sp = Math.hypot(st.vx, st.vy);
    const F = field(this.ents, ox, oy, p.g, st.gravSign);
    const th = this.thrust(ox, oy);
    const k = sp > 1e-6 ? th.push / sp : 0;
    st.vx += (F.x - p.airDrag * sp * st.vx + k * st.vx) * h;
    st.vy += (F.y - p.airDrag * sp * st.vy + k * st.vy) * h;
    if (th.brake > 0) { // freio no ar: reduz o módulo
      const s2 = Math.hypot(st.vx, st.vy), f = s2 > 1e-9 ? Math.max(0, s2 - th.brake * h) / s2 : 0;
      st.vx *= f; st.vy *= f;
    }
    st.x += st.vx * h;
    st.y += st.vy * h;
    st.angle += st.angVel * h;
    const t0 = st.t, t1 = st.t + h;
    const hit = this.world.sweep(ox, oy, st.x, st.y, t0, t1, { track: st.track, s: st.s }, (ti) => !this.solid(ti, t1));
    if (hit) this.land(hit.track, hit.s, ox, oy, t0, t1);
  }

  private land(ti: number, s: number, ox: number, oy: number, t0: number, t1: number) {
    const st = this.state, p = this.p;
    const tr = this.world.tracks[ti];
    const q = tr.worldAt(s, t1);
    const rvx = st.vx - q.fvx, rvy = st.vy - q.fvy; // velocidade relativa à pista
    const tl = rvx * q.tx + rvy * q.ty;
    const nl = rvx * -q.ty + rvy * q.tx;
    const ang = Math.atan2(Math.abs(nl), Math.abs(tl));
    // lado: de onde veio, no referencial da pista
    const lq = tr.pointAt(s), lp = tr.toLocal(ox, oy, t0);
    const side: 1 | -1 = (lp.x - lq.x) * -lq.ty + (lp.y - lq.y) * lq.tx >= 0 ? 1 : -1;
    const e = tr.props.bounce;
    if (e && Math.abs(nl) * e > 1) { // elástica: rebate a componente normal
      const nx = -q.ty, ny = q.tx, bn = -nl * e;
      st.vx = q.fvx + tl * q.tx + bn * nx;
      st.vy = q.fvy + tl * q.ty + bn * ny;
      st.x = q.x + nx * side * 1e-3; st.y = q.y + ny * side * 1e-3;
      this.touch(ti);
      this.emit('bounce');
      return;
    }
    st.x = q.x; st.y = q.y;
    if (ang > p.maxLandingAngleDeg * RAD && Math.abs(nl) > p.softLandingSpeed) return this.fail('crash');
    st.side = side;
    st.mode = 'EM_PISTA';
    st.track = ti; st.s = s; st.v = tl;
    st.lostContact = false;
    this.touch(ti);
    const air = st.t - this.flightStart;
    const stats = st.stats;
    if (air > p.jumpMinAirTime) {
      const dist = Math.abs(st.x - this.flightX);
      if (dist > stats.longestJump) stats.longestJump = dist;
      this.emit('jump', dist);
    }
    if (ang < p.perfectLandingDeg * RAD && air > p.perfectMinAirTime) {
      stats.perfect++;
      stats.streak++;
      stats.bestStreak = Math.max(stats.bestStreak, stats.streak);
      this.emit('perfect', stats.streak);
    } else {
      if (air > p.perfectMinAirTime) stats.streak = 0;
      this.emit('land');
    }
    this.resetSpin = true;
    this.syncPose();
  }

  private hazard(type: EntityType, minSpeed?: number) {
    this.state.hazard = { type, minSpeed };
    this.fail('hazard');
  }

  /** Molas, portais, obstáculos, barreiras, inversores, boosters (entrada) e estrelas. */
  private checkEntities() {
    const st = this.state, p = this.p, t = st.t;
    const ux = -Math.sin(st.angle), uy = Math.cos(st.angle);
    const cx = st.x + ux * p.bodyOffset, cy = st.y + uy * p.bodyOffset; // centro do corpo
    const R = p.bodyRadius;
    for (let i = 0; i < this.ents.length; i++) {
      const e = this.ents[i];
      switch (e.type) {
        case 'spikes': case 'wall':
          if (circleHitsRect(cx, cy, R, e)) return this.hazard(e.type);
          break;
        case 'laser':
          if (laserOn(e, t) && circleHitsRect(cx, cy, R, e)) return this.hazard(e.type);
          break;
        case 'door':
          if (circleHitsRect(cx, cy, R, doorRect(e, t))) return this.hazard(e.type);
          break;
        case 'saw': {
          const sp = sawPos(e, t);
          if (Math.hypot(cx - sp.x, cy - sp.y) < e.r + R) return this.hazard(e.type);
          break;
        }
        case 'barrier': {
          const inn = circleHitsRect(cx, cy, R, e);
          if (inn && !this.inside[i]) {
            if (Math.hypot(st.vx, st.vy) < e.minSpeed) return this.hazard(e.type, e.minSpeed);
            this.emit('barrier');
          }
          this.inside[i] = inn;
          break;
        }
        case 'booster': {
          const inn = inRect(st.x, st.y, e);
          if (inn && !this.inside[i]) this.emit('booster');
          this.inside[i] = inn;
          break;
        }
        case 'spring': {
          const inn = onSpring(e, st.x, st.y);
          if (inn && !this.inside[i]) {
            const a = e.angle * RAD, nx = Math.cos(a), ny = Math.sin(a);
            const vn = st.vx * nx + st.vy * ny;
            this.toFlight(st.x + nx * 0.05, st.y + ny * 0.05, st.vx - vn * nx + e.strength * nx, st.vy - vn * ny + e.strength * ny, 'spring');
          }
          this.inside[i] = inn;
          break;
        }
        case 'inverter': {
          const inn = Math.hypot(st.x - e.x, st.y - e.y) < e.r;
          if (inn && !this.inside[i]) {
            st.gravSign = st.gravSign === 1 ? -1 : 1;
            // regra: ao inverter, o carro entra em voo e reconecta pela aterrissagem normal (lado = de onde chega)
            if (st.mode === 'EM_PISTA') this.toFlight(st.x, st.y, st.vx, st.vy, 'invert');
            else this.emit('invert');
          }
          this.inside[i] = inn;
          break;
        }
        case 'portal':
          if (this.portalLock >= 0 && t >= this.portalLock) this.portalLock = -1;
          if (this.portalLock < 0 && Math.hypot(st.x - e.x, st.y - e.y) < e.r) this.teleport(e);
          break;
      }
      if (st.status !== 'running') return;
    }
    for (let i = 0; i < this.stars.length; i++) {
      if (st.stars[i]) continue;
      const sp = this.stars[i];
      if ((sp.x - cx) ** 2 + (sp.y - cy) ** 2 < p.starRadius ** 2) {
        st.stars[i] = true;
        this.events.push({ type: 'star', t: st.t, x: sp.x, y: sp.y, value: i });
      }
    }
  }

  private teleport(e: Extract<Entity, { type: 'portal' }>) {
    const st = this.state;
    const speed = Math.hypot(st.vx, st.vy);
    const a = e.exitAngle * RAD;
    this.emit('portal');
    if (st.mode === 'EM_PISTA') { this.flightStart = st.t; this.flightX = e.tx; }
    st.mode = 'VOO';
    st.x = e.tx; st.y = e.ty;
    st.vx = speed * Math.cos(a); st.vy = speed * Math.sin(a);
    st.facing = Math.cos(a) >= 0 ? 1 : -1;
    st.angle = st.facing === 1 ? a : a - Math.PI;
    st.angVel = 0;
    st.lostContact = false;
    this.portalLock = st.t + this.p.portalCooldown;
  }

  private fail(r: FailReason) {
    this.state.status = 'failed';
    this.state.failReason = r;
    this.emit('fail');
  }

  private emit(type: EventType, value?: number) {
    this.events.push({ type, t: this.state.t, x: this.state.x, y: this.state.y, value });
  }

  /** Atualiza pose cartesiana a partir do estado em pista (duas rodas) e conta loops. */
  private syncPose() {
    const st = this.state;
    if (st.mode !== 'EM_PISTA') return;
    const tr = this.world.tracks[st.track];
    const q = tr.worldAt(st.s, st.t);
    const half = this.p.wheelBase / 2;
    const b = tr.worldAt(st.s - half, st.t), f = tr.worldAt(st.s + half, st.t);
    let ax = f.x - b.x, ay = f.y - b.y;
    if (Math.hypot(ax, ay) < 1e-6) { ax = q.tx; ay = q.ty; }
    st.x = q.x; st.y = q.y;
    st.vx = q.tx * st.v + q.fvx; st.vy = q.ty * st.v + q.fvy;
    st.angle = Math.atan2(ay * st.side, ax * st.side);
    if (st.v !== 0) st.facing = (Math.sign(st.v) * st.side) as 1 | -1;
    if (this.resetSpin) { this.resetSpin = false; this.lastAngle = st.angle; this.spinAcc = 0; return; }
    let d = st.angle - this.lastAngle;
    d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI;
    this.lastAngle = st.angle;
    this.spinAcc += d;
    if (Math.abs(this.spinAcc) >= 2 * Math.PI) {
      this.spinAcc -= Math.sign(this.spinAcc) * 2 * Math.PI;
      st.stats.loops++;
      this.emit('loop', st.stats.loops);
    }
  }
}
