import { describe, expect, it } from 'vitest';
import { Track, type Vec } from '../src/track/track';
import { TrackWorld } from '../src/track/world';
import { Simulation } from '../src/physics/sim';
import { PHYS } from '../src/config';
import { LEVELS } from '../src/levels/index';
import { defaultSandbox, parseSandbox, sandboxLevel, serializeSandbox } from '../src/sandbox/sandbox';

const g = PHYS.g, r = 4;
const line = (x0: number, y0: number, x1: number, y1: number, n = 20): Vec[] =>
  Array.from({ length: n + 1 }, (_, i) => ({ x: x0 + ((x1 - x0) * i) / n, y: y0 + ((y1 - y0) * i) / n }));
function loopWorld() {
  const pts = line(-15, 0, 0, 0, 30);
  for (let i = 1; i <= 200; i++) { const a = -Math.PI / 2 + (2 * Math.PI * i) / 200; pts.push({ x: r * Math.cos(a), y: r + r * Math.sin(a) }); }
  return new TrackWorld([Track.build(pts.concat(line(0, 0, 15, 0, 30).slice(1)))!], PHYS.joinDist);
}

describe('impulso para ajudar no loop', () => {
  // entra no loop com ~8% menos velocidade que o mínimo: sem ajuda, descola no alto
  const vIn = Math.sqrt(5 * g * r) * 0.92;
  const run = (inputs: number[]) => {
    const sim = new Simulation({ world: loopWorld(), start: { track: 0, s: 0, v: vIn }, params: { rollingFriction: 0, airDrag: 0 }, fuel: 0.9, inputs });
    sim.run(900, (s) => { if (s.x > 8 && s.mode === 'EM_PISTA' && s.s > 40) s.status = 'won'; });
    return sim;
  };

  it('sem impulso o carro perde contato no loop', () => {
    const sim = run([]);
    expect(sim.events.some((e) => e.type === 'detach')).toBe(true);
    expect(sim.state.status).not.toBe('won');
  });

  it('dois toques na subida completam o loop', () => {
    const tEnter = 15 / vIn; // chega na base do loop
    const step = Math.round(tEnter / PHYS.dt);
    const sim = run([step, step + Math.round(PHYS.boostPulse / PHYS.dt) + 1]);
    expect(sim.events.filter((e) => e.type === 'boost').length).toBe(2);
    expect(sim.events.some((e) => e.type === 'detach')).toBe(false);
    expect(sim.state.status).toBe('won');
    expect(sim.state.stats.loops).toBe(1);
  });

  it('as fases com loop têm combustível de impulso', () => {
    for (const id of ['w1-3', 'w1-4', 'w3-4']) expect(LEVELS.find((l) => l.id === id)!.fuel).toBeGreaterThanOrEqual(0.9);
  });

  it('Sandbox: impulso ajustável, salvo e carregado', () => {
    const d = { ...defaultSandbox(), fuel: 4.5 };
    expect(defaultSandbox().fuel).toBe(3);
    expect(sandboxLevel(d).fuel).toBe(4.5);
    expect(parseSandbox(serializeSandbox(d)).fuel).toBe(4.5);
    expect(parseSandbox(JSON.stringify({ version: 1, strokes: [], fuel: 99 })).fuel).toBe(10);
  });
});
