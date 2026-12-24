import { describe, expect, it } from 'vitest';
import { Track, type Vec } from '../src/track/track';
import { TrackWorld } from '../src/track/world';
import { Simulation, type SimSetup } from '../src/physics/sim';
import { PHYS } from '../src/config';

const g = PHYS.g;
const noLoss = { rollingFriction: 0, airDrag: 0 };

function world(...paths: Vec[][]) {
  return new TrackWorld(paths.map((p) => Track.build(p)!), PHYS.joinDist);
}
function line(x0: number, y0: number, x1: number, y1: number, n = 20): Vec[] {
  return Array.from({ length: n + 1 }, (_, i) => ({ x: x0 + ((x1 - x0) * i) / n, y: y0 + ((y1 - y0) * i) / n }));
}
/** Entrada plana, loop circular completo de raio r (anti-horário) e saída plana. */
function loopPath(r: number): Vec[] {
  const pts = line(-15, 0, 0, 0, 30);
  for (let i = 1; i <= 200; i++) {
    const a = -Math.PI / 2 + (2 * Math.PI * i) / 200;
    pts.push({ x: r * Math.cos(a), y: r + r * Math.sin(a) });
  }
  return pts.concat(line(0, 0, 15, 0, 30).slice(1));
}

describe('física do carrinho', () => {
  it('1. conserva energia sem atrito', () => {
    // vale suave: y = 4 - 4cos(x·π/20) entre x=-20 e 20
    const pts = Array.from({ length: 201 }, (_, i) => { const x = -20 + i * 0.2; return { x, y: 4 - 4 * Math.cos((x * Math.PI) / 20) }; });
    const sim = new Simulation({ world: world(pts), start: { track: 0, s: 0.5, v: 0 }, params: noLoss });
    const E0 = 0.5 * sim.state.v ** 2 + g * sim.state.y;
    let maxErr = 0;
    for (let i = 0; i < 600; i++) {
      sim.step();
      const s = sim.state;
      maxErr = Math.max(maxErr, Math.abs(0.5 * s.v ** 2 + g * s.y - E0) / E0);
    }
    expect(sim.state.mode).toBe('EM_PISTA');
    expect(maxErr).toBeLessThan(0.005);
  });

  it('2. velocidade após queda de altura h é √(2gh)', () => {
    const h = 10;
    // rampa cossenoidal de altura h até o plano, depois plano
    const ramp = Array.from({ length: 101 }, (_, i) => { const x = i * 0.2; return { x, y: (h / 2) * (1 + Math.cos((x * Math.PI) / 20)) }; });
    const pts = ramp.concat(line(20, 0, 40, 0, 40).slice(1));
    const sim = new Simulation({ world: world(pts), start: { track: 0, s: 0, v: 0 }, params: noLoss });
    sim.run(2000, (s) => { if (s.x > 25) s.status = 'won'; });
    expect(Math.abs(sim.state.v)).toBeCloseTo(Math.sqrt(2 * g * h), 1);
  });

  it('3. completa o loop com v no topo ≥ √(g·r)', () => {
    const r = 4;
    const vEntry = Math.sqrt(5 * g * r) * 1.04; // v_topo² = v_base² - 4gr
    const sim = new Simulation({ world: world(loopPath(r)), start: { track: 0, s: 0, v: vEntry }, params: noLoss });
    let detached = false, vTop = 0;
    sim.run(3000, (s) => {
      if (s.mode === 'VOO') detached = true;
      if (s.y > 2 * r - 0.05) vTop = Math.abs(s.v);
      if (s.x > 10 && s.s > 30) s.status = 'won';
    });
    expect(detached).toBe(false);
    expect(sim.state.status).toBe('won');
    expect(vTop).toBeGreaterThanOrEqual(Math.sqrt(g * r) * 0.98);
  });

  it('4. perde contato no loop com velocidade insuficiente', () => {
    const r = 4;
    const sim = new Simulation({ world: world(loopPath(r)), start: { track: 0, s: 0, v: Math.sqrt(5 * g * r) * 0.85 }, params: noLoss });
    let detachY = -1;
    sim.run(3000, (s) => { if (s.mode === 'VOO' && detachY < 0) detachY = s.y; if (s.t > 6) s.status = 'failed'; });
    expect(detachY).toBeGreaterThan(r); // soltou na metade de cima do loop
    expect(sim.events.some((e) => e.type === 'detach')).toBe(true);
  });

  it('5. aterrissa em outra pista após um salto', () => {
    // rampa terminando na horizontal a 2 m de altura; pista de pouso separada abaixo
    const ramp = Array.from({ length: 51 }, (_, i) => { const x = i * 0.2; return { x, y: 2 + 3 * (1 - Math.sin((x * Math.PI) / 20)) }; });
    const w = world(ramp, line(14, 0, 40, 0, 50));
    const sim = new Simulation({ world: w, start: { track: 0, s: 0, v: 10 } });
    let flew = false;
    sim.run(3000, (s) => { if (s.mode === 'VOO') flew = true; if (flew && s.mode === 'EM_PISTA' && s.x > 30) s.status = 'won'; });
    expect(flew).toBe(true);
    expect(sim.state.status).toBe('won');
    expect(sim.state.track).toBe(1);
    expect(sim.events.some((e) => e.type === 'land' || e.type === 'perfect')).toBe(true);
  });

  it('6. determinismo: mesma pista, mesmas posições', () => {
    const setup = (): SimSetup => ({ world: world(loopPath(3), line(15, 0, 15, -1)), start: { track: 0, s: 0, v: 13 } });
    const trace = () => { const out: number[] = []; new Simulation(setup()).run(4000, (s) => out.push(s.x, s.y, s.v)); return out; };
    const a = trace(), b = trace();
    expect(a.length).toBeGreaterThan(100);
    expect(a).toEqual(b);
  });
});
