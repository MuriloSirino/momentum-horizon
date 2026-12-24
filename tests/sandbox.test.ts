import { describe, expect, it } from 'vitest';
import { defaultSandbox, parseSandbox, sandboxLevel, serializeSandbox, type SandboxData } from '../src/sandbox/sandbox';
import { buildSetup, parseStroke } from '../src/levels/level';
import { Simulation } from '../src/physics/sim';
import { defaultEntity } from '../src/entities/entities';

const sample = (): SandboxData => ({
  ...defaultSandbox(),
  strokes: [{ smooth: true, pts: [[7, 10], [12, 6], [20, 4], [30, 4]] }],
  entities: [defaultEntity('booster', 18, 4), defaultEntity('spring', 28, 4)],
  platforms: [{ points: [[34, 8], [38, 8]], motion: { ax: 0, ay: 1, period: 3, phase: 0 } }],
  params: { g: 5, rollingFriction: 0.02, airDrag: 0.001 },
  startV: 4, material: 120,
});

describe('Sandbox', () => {
  it('salva e carrega (ida e volta exata)', () => {
    const d = sample();
    expect(parseSandbox(serializeSandbox(d))).toEqual(d);
  });

  it('a construção carregada simula igual à original', () => {
    const run = (d: SandboxData) => { const s = new Simulation(buildSetup(sandboxLevel(d), d.strokes.map(parseStroke)).setup); s.run(1200); return [s.state.x, s.state.y, s.state.t]; };
    const d = sample();
    expect(run(parseSandbox(serializeSandbox(d)))).toEqual(run(d));
  });

  it('parâmetros de física valem: gravidade menor = queda mais lenta', () => {
    const fall = (g: number) => {
      const d = { ...defaultSandbox(), params: { ...defaultSandbox().params, g } };
      const s = new Simulation(buildSetup(sandboxLevel(d), []).setup);
      s.run(330); // sai da rampa e cai
      return s.state.y;
    };
    expect(fall(3)).toBeGreaterThan(fall(9.8) + 1);
  });

  it('material infinito vira null no arquivo e Infinity na fase', () => {
    const d = defaultSandbox();
    expect(JSON.parse(serializeSandbox(d)).material).toBeNull();
    expect(sandboxLevel(d).material).toBe(Infinity);
  });

  it('rejeita arquivos inválidos e limita valores fora da faixa', () => {
    expect(() => parseSandbox('não é json')).toThrow();
    expect(() => parseSandbox('{"version":2}')).toThrow();
    expect(() => parseSandbox(JSON.stringify({ version: 1, strokes: [], entities: [{ type: 'bomba' }] }))).toThrow(/tipo desconhecido/);
    expect(() => parseSandbox(JSON.stringify({ version: 1, strokes: [[[0, 0]]] }))).toThrow();
    const d = parseSandbox(JSON.stringify({ version: 1, strokes: [], params: { g: 999 }, entities: [{ type: 'magnet', x: 1, y: 2, evil: '<script>' }] }));
    expect(d.params.g).toBe(25);
    expect((d.entities[0] as unknown as Record<string, unknown>).evil).toBeUndefined();
  });
});
