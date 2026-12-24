import { EDITOR, PHYS } from '../config';
import type { Vec } from '../track/track';
import { Simulation, type CarState, type SimSetup } from './sim';

export interface Prediction { points: Vec[]; end: CarState }

/**
 * Previsão de trajetória: a MESMA simulação determinística, sem render e sem impulsos do jogador.
 * ~2400 passos em poucos ms: roda síncrona a cada edição.
 */
export function predict(setup: SimSetup, seconds = EDITOR.previewSeconds, every = EDITOR.previewEvery): Prediction {
  const sim = new Simulation({ ...setup, inputs: [] });
  const points: Vec[] = [{ x: sim.state.x, y: sim.state.y }];
  sim.run(Math.ceil(seconds / PHYS.dt), (s) => { if (s.step % every === 0 || s.status !== 'running') points.push({ x: s.x, y: s.y }); });
  return { points, end: sim.state };
}
