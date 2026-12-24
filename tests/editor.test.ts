import { describe, expect, it } from 'vitest';
import { arcThrough, eraseAt, loopStroke } from '../src/editor/tools';
import { History } from '../src/editor/history';
import { Track, type Vec } from '../src/track/track';
import { TrackWorld } from '../src/track/world';
import { Simulation } from '../src/physics/sim';
import { strokeTrack, type Stroke } from '../src/levels/level';
import { PHYS } from '../src/config';

const line = (x0: number, y0: number, x1: number, y1: number, n = 20): Vec[] =>
  Array.from({ length: n + 1 }, (_, i) => ({ x: x0 + ((x1 - x0) * i) / n, y: y0 + ((y1 - y0) * i) / n }));

describe('ferramentas do editor', () => {
  it('arco passa pelos três pontos', () => {
    const a = { x: 0, y: 0 }, c = { x: 5, y: 3 }, b = { x: 10, y: 0 };
    const pts = arcThrough(a, c, b);
    expect(pts[0]).toEqual(a);
    expect(pts[pts.length - 1]).toEqual(b);
    expect(Math.min(...pts.map((p) => Math.hypot(p.x - c.x, p.y - c.y)))).toBeLessThan(0.1);
  });

  it('loop gerado: curvatura contínua (sem quinas) e percorrível com velocidade suficiente', () => {
    const r = 3;
    const loop = loopStroke({ x: 0, y: 0 }, 0, r);
    const t = Track.build(loop, { smooth: false })!;
    let maxJump = 0;
    for (let i = 1; i < t.n; i++) maxJump = Math.max(maxJump, Math.abs(t.k[i] - t.k[i - 1]));
    expect(maxJump).toBeLessThan(0.05); // κ vai de 0 a 1/r sem degrau
    const end = loop[loop.length - 1];
    expect(Math.abs(end.y)).toBeLessThan(0.05); // sai na mesma altura, à frente
    expect(end.x).toBeGreaterThan(0.5);
    const tracks = [Track.build(line(-12, 0, 0, 0), { smooth: false })!, t, Track.build(line(end.x, end.y, end.x + 12, 0), { smooth: false })!];
    const sim = new Simulation({ world: new TrackWorld(tracks, PHYS.joinDist), start: { track: 0, s: 0, v: 15 } });
    let detached = false;
    sim.run(2000, (s) => { if (s.mode === 'VOO') detached = true; if (s.track === 2) s.status = 'won'; });
    expect(detached).toBe(false);
    expect(sim.state.status).toBe('won');
    expect(sim.state.stats.loops).toBe(1);
  });

  it('loop para a esquerda também sobe', () => {
    const loop = loopStroke({ x: 0, y: 0 }, Math.PI, 3);
    expect(Math.max(...loop.map((p) => p.y))).toBeGreaterThan(5);
  });

  it('borracha corta um traço em dois pedaços', () => {
    const s: Stroke = { pts: line(0, 0, 10, 0), smooth: false };
    const out = eraseAt([s], strokeTrack, { x: 5, y: 0 }, 0.5, 0.4)!;
    expect(out.length).toBe(2);
    expect(out.every((p) => !p.smooth)).toBe(true);
    expect(eraseAt([s], strokeTrack, { x: 5, y: 3 }, 0.5, 0.4)).toBeNull();
  });

  it('desfazer/refazer ilimitado', () => {
    const h = new History<number[]>([]);
    for (let i = 1; i <= 50; i++) h.push([...h.current, i]);
    for (let i = 0; i < 50; i++) h.undo();
    expect(h.current).toEqual([]);
    expect(h.canUndo).toBe(false);
    for (let i = 0; i < 50; i++) h.redo();
    expect(h.current.length).toBe(50);
    h.undo(); h.push([0]);
    expect(h.canRedo).toBe(false);
  });
});
