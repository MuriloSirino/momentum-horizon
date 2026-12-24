import { describe, expect, it } from 'vitest';
import { Track, type Vec, type Motion } from '../src/track/track';
import { TrackWorld } from '../src/track/world';
import { Simulation, type SimSetup } from '../src/physics/sim';
import { predict } from '../src/physics/predict';
import { PHYS } from '../src/config';
import type { Entity } from '../src/entities/entities';

const g = PHYS.g;
const noLoss = { rollingFriction: 0, airDrag: 0 };
const line = (x0: number, y0: number, x1: number, y1: number, n = 20): Vec[] =>
  Array.from({ length: n + 1 }, (_, i) => ({ x: x0 + ((x1 - x0) * i) / n, y: y0 + ((y1 - y0) * i) / n }));
const world = (paths: Vec[][], motions: (Motion | null)[] = []) =>
  new TrackWorld(paths.map((p, i) => Track.build(p, { motion: motions[i] ?? null })!), PHYS.joinDist);
const flat = (entities: Entity[], v = 8, extra: Partial<SimSetup> = {}): Simulation =>
  new Simulation({ world: world([line(0, 0, 60, 0, 60)]), start: { track: 0, s: 1, v }, params: noLoss, entities, ...extra });

describe('elementos do cenário', () => {
  it('booster acelera na direção do movimento (v² = v0² + 2·a·d)', () => {
    const sim = flat([{ type: 'booster', x: 5, y: -1, w: 5, h: 2, power: 10 }], 5);
    sim.run(2000, (s) => { if (s.x > 15) s.status = 'won'; });
    expect(Math.abs(sim.state.v)).toBeCloseTo(Math.sqrt(25 + 2 * 10 * 5), 1);
    expect(sim.events.some((e) => e.type === 'booster')).toBe(true);
  });

  it('mola lança o carro na direção da normal', () => {
    const sim = flat([{ type: 'spring', x: 10, y: 0, w: 1.5, angle: 90, strength: 12 }], 6);
    let vyMax = -Infinity;
    sim.run(400, (s) => { if (s.mode === 'VOO') vyMax = Math.max(vyMax, s.vy); });
    expect(sim.events.some((e) => e.type === 'spring')).toBe(true);
    expect(vyMax).toBeGreaterThan(11);
  });

  it('espinhos causam falha', () => {
    const sim = flat([{ type: 'spikes', x: 10, y: 0, w: 2, h: 0.6 }]);
    sim.run(2000);
    expect(sim.state.status).toBe('failed');
    expect(sim.state.failReason).toBe('hazard');
  });

  it('ímã atrai o carro em voo', () => {
    const ramp = line(0, 5, 6, 5, 12); // termina em voo horizontal
    const run = (ents: Entity[]) => {
      const sim = new Simulation({ world: world([ramp]), start: { track: 0, s: 0, v: 8 }, params: noLoss, entities: ents });
      sim.run(200);
      return sim.state;
    };
    const free = run([]), pulled = run([{ type: 'magnet', x: 14, y: 8, r: 12, strength: 10 }]);
    expect(pulled.y).toBeGreaterThan(free.y + 1);
  });

  it('ímã sob uma crista mantém o carro colado (entra na força normal)', () => {
    // crista: arco de raio 6 em alta velocidade descolaria sozinho (v² κ > g)
    const crest = Array.from({ length: 61 }, (_, i) => { const a = Math.PI / 2 + 0.5 - (i / 60); return { x: 6 * Math.cos(a), y: 6 * Math.sin(a) - 6 }; });
    const path = line(-12, crest[0].y, crest[0].x, crest[0].y, 10).concat(crest.slice(1));
    const run = (ents: Entity[]) => {
      const sim = new Simulation({ world: world([path]), start: { track: 0, s: 0, v: 10 }, params: noLoss, entities: ents });
      sim.run(300, (s) => { if (s.x > 2.5) s.status = 'won'; });
      return sim;
    };
    expect(run([]).events.some((e) => e.type === 'detach')).toBe(true);
    expect(run([{ type: 'magnet', x: 0, y: -6, r: 6.5, strength: 15 }]).events.some((e) => e.type === 'detach')).toBe(false);
  });

  it('portal teletransporta mantendo a velocidade', () => {
    const sim = flat([{ type: 'portal', x: 10, y: 0.2, r: 0.8, tx: 40, ty: 10, exitAngle: 0 }], 9);
    let at: { x: number; y: number } | null = null;
    sim.run(200, (s) => { if (!at && s.mode === 'VOO') at = { x: s.x, y: s.y }; });
    expect(sim.events.some((e) => e.type === 'portal')).toBe(true);
    expect(at!.x).toBeCloseTo(40, 0);
    expect(at!.y).toBeCloseTo(10, 0);
  });

  it('plataforma móvel: aterrissa e é carregado por ela', () => {
    const ramp = line(0, 6, 5, 6, 10);
    const motion: Motion = { ax: 0, ay: 1.5, period: 3, phase: 0 };
    const w = world([ramp, line(8, 3, 22, 3, 28)], [null, motion]);
    const sim = new Simulation({ world: w, start: { track: 0, s: 0, v: 7 } });
    let onPlat = false, yMin = Infinity, yMax = -Infinity;
    sim.run(600, (s) => {
      if (s.mode === 'EM_PISTA' && s.track === 1) { onPlat = true; yMin = Math.min(yMin, s.y); yMax = Math.max(yMax, s.y); }
    });
    expect(onPlat).toBe(true);
    expect(yMax - yMin).toBeGreaterThan(0.5); // subiu/desceu com a plataforma
  });

  it('coleta estrelas', () => {
    const sim = flat([], 8, { stars: [{ x: 10, y: 0.5 }, { x: 20, y: 5 }] });
    sim.run(500);
    expect(sim.state.stars).toEqual([true, false]);
  });
});

describe('impulso, diagnóstico e previsão', () => {
  it('impulso usa combustível, acelera e é reproduzível pelos inputs', () => {
    const base = flat([], 5, { fuel: 1 });
    base.run(30);
    base.press();
    base.run(60);
    const boosted = base.state;
    const ref = flat([], 5, { fuel: 1 });
    ref.run(90);
    expect(Math.abs(boosted.v)).toBeGreaterThan(Math.abs(ref.state.v) + 3);
    expect(boosted.fuel).toBeCloseTo(1 - PHYS.boostPulse, 6);
    const replay = flat([], 5, { fuel: 1, inputs: [...base.inputs] });
    replay.run(90);
    expect(replay.state.x).toBe(boosted.x);
  });

  it('sem combustível o impulso não faz nada', () => {
    const a = flat([], 5, { fuel: 0, inputs: [10] }), b = flat([], 5);
    a.run(60); b.run(60);
    expect(a.state.x).toBe(b.state.x);
  });

  it('diagnóstico: quantos km/h faltaram no loop', () => {
    const r = 4;
    const pts = line(-15, 0, 0, 0, 30);
    for (let i = 1; i <= 200; i++) { const a = -Math.PI / 2 + (2 * Math.PI * i) / 200; pts.push({ x: r * Math.cos(a), y: r + r * Math.sin(a) }); }
    const vNeed = Math.sqrt(5 * g * r);
    const sim = new Simulation({ world: world([pts.concat(line(0, 0, 15, 0, 30).slice(1))]), start: { track: 0, s: 0, v: vNeed * 0.85 }, params: noLoss });
    sim.run(600);
    const d = sim.state.diag!;
    expect(d.kind).toBe('loop');
    const expected = vNeed * 0.15 * 3.6; // ~7,6 km/h
    expect(d.missingKmh).toBeGreaterThan(expected - 2.5);
    expect(d.missingKmh).toBeLessThan(expected + 2.5);
  });

  it('previsão bate exatamente com a execução real', () => {
    const setup = (): SimSetup => ({
      world: world([line(0, 8, 10, 2, 20), line(14, 0, 40, 0, 40)], [null, null]),
      start: { track: 0, s: 0, v: 3 },
      entities: [{ type: 'booster', x: 16, y: -1, w: 4, h: 2, power: 6 }, { type: 'spring', x: 30, y: 0, w: 1.5, angle: 70, strength: 9 }],
      bounds: { minX: -5, minY: -5, maxX: 80, maxY: 40 },
    });
    const pred = predict(setup(), 20, 1);
    const real: Vec[] = [];
    const sim = new Simulation(setup());
    real.push({ x: sim.state.x, y: sim.state.y });
    sim.run(Math.ceil(20 / PHYS.dt), (s) => real.push({ x: s.x, y: s.y }));
    expect(pred.points).toEqual(real);
    expect(pred.end.status).toBe(sim.state.status);
  });
});
