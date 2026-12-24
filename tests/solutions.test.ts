import { describe, expect, it } from 'vitest';
import { CAMPAIGN, LEVELS, SOLUTIONS, isUnlocked } from '../src/levels/index';
import { buildSetup, materialOf, parseStroke } from '../src/levels/level';
import { scoreRun } from '../src/levels/score';
import { Simulation } from '../src/physics/sim';
import { predict } from '../src/physics/predict';

describe('soluções de referência', () => {
  it('12 fases de campanha em 3 mundos (4 cada) + laboratório; todas com solução', () => {
    expect(CAMPAIGN.length).toBe(12);
    for (const w of [1, 2, 3]) expect(CAMPAIGN.filter((l) => l.world === w).length).toBe(4);
    for (const l of LEVELS) expect(SOLUTIONS.has(l.id)).toBe(true);
  });

  it('desbloqueio progressivo', () => {
    const done = new Set(['w1-1']);
    expect(isUnlocked(CAMPAIGN[1], (id) => done.has(id))).toBe(true);
    expect(isUnlocked(CAMPAIGN[2], (id) => done.has(id))).toBe(false);
  });

  for (const level of LEVELS) {
    it(`${level.id}: vence com 3 estrelas`, () => {
      const sol = SOLUTIONS.get(level.id)!;
      const strokes = sol.strokes.map(parseStroke);
      const mat = materialOf(strokes);
      expect(mat).toBeLessThanOrEqual(level.material);
      const { setup } = buildSetup(level, strokes, sol.inputs);
      const sim = new Simulation(setup);
      sim.run();
      const r = scoreRun(level, sim.state, mat);
      expect(sim.state.failReason).toBeUndefined();
      expect(r.stars).toEqual([true, true, true]);
      // a previsão (sem impulsos) termina igual quando a solução não usa impulso
      if (!sol.inputs.length) expect(predict(buildSetup(level, strokes).setup, 60).end.status).toBe('won');
    });
  }

  it('todos os elementos e tipos de plataforma aparecem em alguma fase', () => {
    const types = new Set(LEVELS.flatMap((l) => (l.entities ?? []).map((e) => e.type)));
    for (const t of ['booster', 'brake', 'spring', 'spikes', 'wall', 'laser', 'door', 'saw', 'barrier', 'magnet', 'wind', 'lowgrav', 'inverter', 'portal'])
      expect(types.has(t as never), t).toBe(true);
    const plats = LEVELS.flatMap((l) => [...(l.movingTracks ?? []), ...(l.platforms ?? [])]);
    expect(plats.some((p) => p.motion && (p.motion.ax || p.motion.ay))).toBe(true); // móvel
    expect(plats.some((p) => p.motion?.pivot)).toBe(true); // giratória
    for (const k of ['blink', 'breakAfter', 'bounce', 'magnetic'] as const) expect(plats.some((p) => 'points' in p && (p as never)[k] !== undefined), k).toBe(true);
  });
});
