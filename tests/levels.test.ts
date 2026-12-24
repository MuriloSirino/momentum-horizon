import { expect, it } from 'vitest';
import level from './fixtures/loop-level.json';
import solution from './fixtures/loop-level.solution.json';
import handdrawn from './fixtures/handdrawn-loop.json';
import { buildSetup, parseStroke, type LevelData, type StrokeJson } from '../src/levels/level';
import { Simulation } from '../src/physics/sim';

const lv = level as LevelData;

it('fase de teste: solução de referência vence', () => {
  const { setup } = buildSetup(lv, (solution.strokes as StrokeJson[]).map(parseStroke));
  const sim = new Simulation(setup);
  let vMin = Infinity;
  sim.run(undefined, (s) => { if (s.mode === 'EM_PISTA' && s.track === 2 && s.y > 7.5) vMin = Math.min(vMin, Math.abs(s.v)); });
  expect(sim.state.failReason).toBeUndefined();
  expect(sim.state.status).toBe('won');
  expect(vMin).toBeGreaterThan(Math.sqrt(9.8 * 3.5)); // passou pelo topo do loop com folga
});

it('traço à mão livre (capturado no navegador, com tremor) completa o loop e vence', () => {
  const { setup } = buildSetup(lv, (handdrawn as StrokeJson[]).map(parseStroke));
  const sim = new Simulation(setup);
  let topReached = false;
  sim.run(undefined, (s) => { if (s.mode === 'EM_PISTA' && s.track === 2 && s.y > 7.8) topReached = true; });
  expect(topReached).toBe(true);
  expect(sim.state.status).toBe('won');
});
