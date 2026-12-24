import { describe, expect, it } from 'vitest';
import { Track, type BuildOpts, type Vec } from '../src/track/track';
import { TrackWorld } from '../src/track/world';
import { Simulation, type SimSetup } from '../src/physics/sim';
import { PHYS } from '../src/config';
import type { Entity } from '../src/entities/entities';

const noLoss = { rollingFriction: 0, airDrag: 0 };
const line = (x0: number, y0: number, x1: number, y1: number, n = 20): Vec[] =>
  Array.from({ length: n + 1 }, (_, i) => ({ x: x0 + ((x1 - x0) * i) / n, y: y0 + ((y1 - y0) * i) / n }));
const world = (paths: Vec[][], opts: BuildOpts[] = []) =>
  new TrackWorld(paths.map((p, i) => Track.build(p, { smooth: false, ...opts[i] })!), PHYS.joinDist);
const flat = (entities: Entity[], v = 8, extra: Partial<SimSetup> = {}) =>
  new Simulation({ world: world([line(0, 0, 60, 0, 60)]), start: { track: 0, s: 1, v }, params: noLoss, entities, ...extra });
const hazardOf = (s: Simulation) => (s.state.failReason === 'hazard' ? s.state.hazard?.type : undefined);

describe('elementos da Fase 3', () => {
  it('rampa de freio desacelera (v² = v0² − 2ad) sem inverter o sentido', () => {
    const sim = flat([{ type: 'brake', x: 5, y: -1, w: 4, h: 2, power: 5 }], 10);
    sim.run(600, (s) => { if (s.x > 12) s.status = 'won'; });
    expect(Math.abs(sim.state.v)).toBeCloseTo(Math.sqrt(100 - 2 * 5 * 4), 1);
    const stop = flat([{ type: 'brake', x: 0, y: -1, w: 60, h: 2, power: 20 }], 5);
    stop.run(300);
    expect(stop.state.failReason).toBe('stopped');
  });

  it('vento e gravidade baixa alongam o voo', () => {
    const ramp = line(0, 5, 6, 5, 12);
    const flyTime = (ents: Entity[]) => {
      const sim = new Simulation({ world: world([ramp]), start: { track: 0, s: 0, v: 8 }, params: noLoss, entities: ents, bounds: { minX: -5, minY: 0, maxX: 200, maxY: 100 } });
      sim.run(3000);
      return sim.state.t;
    };
    const base = flyTime([]);
    expect(flyTime([{ type: 'wind', x: 6, y: -10, w: 40, h: 40, fx: 0, fy: 7 }])).toBeGreaterThan(base * 1.2);
    expect(flyTime([{ type: 'lowgrav', x: 6, y: -10, w: 40, h: 40, scale: 0.2 }])).toBeGreaterThan(base * 1.5);
  });

  it('inversor de gravidade: entra em voo e reconecta por baixo de um teto', () => {
    const w = world([line(0, 0, 30, 0, 30), line(0, 4, 40, 4, 40)]);
    const sim = new Simulation({ world: w, start: { track: 0, s: 1, v: 8 }, params: noLoss, entities: [{ type: 'inverter', x: 8, y: 0.2, r: 0.8 }] });
    let onCeiling = false;
    sim.run(400, (s) => { if (s.mode === 'EM_PISTA' && s.track === 1) onCeiling = true; });
    expect(sim.events.some((e) => e.type === 'invert')).toBe(true);
    expect(sim.state.gravSign).toBe(-1);
    expect(onCeiling).toBe(true);
    expect(sim.state.side).toBe(-1); // por baixo da pista
  });

  it('laser só machuca quando ligado', () => {
    const laser = (phase: number): Entity => ({ type: 'laser', x: 10, y: -1, w: 0.3, h: 4, on: 1, off: 1, phase });
    const a = flat([laser(0)], 8); a.run(300); // chega em ~1,1 s: desligado (fase 1..2)
    const b = flat([laser(1)], 8); b.run(300); // deslocado: ligado
    expect(a.state.failReason).not.toBe('hazard');
    expect(hazardOf(b)).toBe('laser');
  });

  it('porta: fechada bate, aberta passa', () => {
    const door = (phase: number): Entity => ({ type: 'door', x: 10, y: -0.5, w: 0.6, h: 4, closed: 2, open: 2, phase });
    const closed = flat([door(0)], 8); closed.run(300);
    const open = flat([door(2.6)], 8); open.run(300); // em t≈1,1 o ciclo está em 3,7: aberta
    expect(hazardOf(closed)).toBe('door');
    expect(open.state.failReason).not.toBe('hazard');
  });

  it('serra em vaivém, parede e espinhos causam falha', () => {
    const saw = flat([{ type: 'saw', x: 10, y: 3, r: 0.8, ay: 3, period: 2, phase: -Math.PI / 2 - (2 * Math.PI * 1.1) / 2 }], 8);
    saw.run(300);
    expect(hazardOf(saw)).toBe('saw');
    const wall = flat([{ type: 'wall', x: 10, y: -1, w: 1, h: 5 }]); wall.run(300);
    expect(hazardOf(wall)).toBe('wall');
  });

  it('barreira de energia exige velocidade mínima', () => {
    const b = (v: number) => { const s = flat([{ type: 'barrier', x: 10, y: -1, w: 0.5, h: 4, minSpeed: 10 }], v); s.run(300); return s; };
    const slow = b(8), fast = b(12);
    expect(hazardOf(slow)).toBe('barrier');
    expect(slow.state.hazard?.minSpeed).toBe(10);
    expect(fast.state.failReason).not.toBe('hazard');
    expect(fast.events.some((e) => e.type === 'barrier')).toBe(true);
  });
});

describe('plataformas especiais', () => {
  it('plataforma que some derruba o carro', () => {
    const w = world([line(0, 2, 40, 2, 40)], [{ blink: { on: 1, off: 1 } }]);
    const sim = new Simulation({ world: w, start: { track: 0, s: 1, v: 5 }, params: noLoss, bounds: { minX: -5, minY: -3, maxX: 80, maxY: 20 } });
    sim.run(600);
    expect(sim.events.some((e) => e.type === 'vanish')).toBe(true);
    expect(sim.state.failReason).toBe('fell');
  });

  it('plataforma quebrável quebra depois do primeiro toque', () => {
    const w = world([line(0, 2, 60, 2, 60)], [{ breakAfter: 1.5 }]);
    const sim = new Simulation({ world: w, start: { track: 0, s: 1, v: 5 }, params: noLoss, bounds: { minX: -5, minY: -3, maxX: 80, maxY: 20 } });
    sim.run(600);
    const crack = sim.events.find((e) => e.type === 'crack')!, vanish = sim.events.find((e) => e.type === 'vanish')!;
    expect(vanish.t - crack.t).toBeCloseTo(1.5, 1);
    expect(sim.solid(0, 0.5)).toBe(true);
    expect(sim.solid(0, 2)).toBe(false);
  });

  it('plataforma elástica rebate', () => {
    const w = world([line(0, 5, 5, 5, 10), line(5, 0, 40, 0, 40)], [{}, { bounce: 0.8 }]);
    const sim = new Simulation({ world: w, start: { track: 0, s: 0, v: 6 }, params: noLoss });
    let vyAfter = -Infinity;
    sim.run(300, (s) => { if (sim.events.some((e) => e.type === 'bounce')) vyAfter = Math.max(vyAfter, s.vy); });
    expect(sim.events.some((e) => e.type === 'bounce')).toBe(true);
    expect(vyAfter).toBeGreaterThan(5); // caiu de 5 m: ~9,9 m/s · 0,8
  });

  it('trilho magnético não deixa descolar numa crista', () => {
    const crest = Array.from({ length: 61 }, (_, i) => { const a = Math.PI / 2 + 0.5 - i / 60; return { x: 6 * Math.cos(a), y: 6 * Math.sin(a) - 6 }; });
    const run = (magnetic: boolean) => {
      const sim = new Simulation({ world: world([crest], [{ magnetic }]), start: { track: 0, s: 0, v: 12 }, params: noLoss });
      sim.run(200, (s) => { if (s.x > 2.5) s.status = 'won'; });
      return sim.events.some((e) => e.type === 'detach');
    };
    expect(run(false)).toBe(true);
    expect(run(true)).toBe(false);
  });

  it('plataforma giratória: aterrissa e é girada junto (referencial em rotação)', () => {
    const plat = line(10, 2, 20, 2, 20);
    const w = world([line(0, 3, 6, 3, 12), plat], [{}, { motion: { pivot: [15, 2], swing: 0.15, swingPeriod: 4 } }]);
    const sim = new Simulation({ world: w, start: { track: 0, s: 0, v: 9 } });
    let rode = false;
    const angles: number[] = [];
    sim.run(700, (s) => { if (s.mode === 'EM_PISTA' && s.track === 1) { rode = true; angles.push(s.angle); } });
    expect(rode).toBe(true);
    expect(Math.max(...angles) - Math.min(...angles)).toBeGreaterThan(0.08); // inclinou com a plataforma
  });

  it('determinismo com todos os elementos novos', () => {
    const setup = (): SimSetup => ({
      world: world([line(0, 8, 10, 2, 20), line(12, 0, 60, 0, 60)], [{}, { blink: { on: 3, off: 0.5 } }]),
      start: { track: 0, s: 0, v: 3 },
      entities: [
        { type: 'wind', x: 20, y: -2, w: 5, h: 6, fx: 2, fy: 3 }, { type: 'lowgrav', x: 26, y: -2, w: 6, h: 8, scale: 0.5 },
        { type: 'brake', x: 34, y: -1, w: 3, h: 2, power: 2 }, { type: 'saw', x: 45, y: 6, r: 0.6, ay: 1, period: 2 },
      ],
      bounds: { minX: -5, minY: -5, maxX: 80, maxY: 40 },
    });
    const trace = () => { const o: number[] = []; new Simulation(setup()).run(3000, (s) => o.push(s.x, s.y)); return o; };
    expect(trace()).toEqual(trace());
  });
});
