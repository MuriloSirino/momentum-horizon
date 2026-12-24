import { describe, expect, it } from 'vitest';
import { newDirector, stepDirector, type DirectorInput } from '../src/render/director';
import { advanceTutorial } from '../src/levels/tutorial';
import { DEFAULT_SETTINGS, QUALITY, parseSettings } from '../src/settings';
import { musicStep } from '../src/audio/audio';
import { CAMERA } from '../src/config';
import w11 from '../src/levels/w1-1.json';
import type { TutorialStep } from '../src/levels/level';

const base: DirectorInput = { flying: false, airTime: 0, speed: 0, vy: 0, gForce: 1, baseZoom: 1 };
const settle = (i: DirectorInput, secs = 3, landedFirst = false) => {
  let d = newDirector(1);
  for (let k = 0; k < secs * 60; k++) d = stepDirector(d, i, 1 / 60, landedFirst && k === 0);
  return d;
};

describe('câmera cinematográfica', () => {
  it('abre em alta velocidade e fecha em loops (força G alta)', () => {
    expect(settle({ ...base, speed: 30 }).zoom).toBeLessThan(0.8);
    expect(settle({ ...base, speed: 10, gForce: 3.5 }).zoom).toBeGreaterThan(settle({ ...base, speed: 10 }).zoom * 1.1);
  });
  it('câmera lenta só no meio de um salto', () => {
    expect(settle({ ...base, flying: true, airTime: 0.8 }).timeScale).toBeCloseTo(CAMERA.slowMo, 2);
    expect(settle({ ...base, flying: true, airTime: 0.1 }).timeScale).toBeCloseTo(1, 2);
    expect(settle({ ...base, flying: true, airTime: 3 }).timeScale).toBeCloseTo(1, 2); // voo longo não fica lento
  });
  it('aterrissagem dá um close que se desfaz', () => {
    let d = newDirector(1);
    d = stepDirector(d, base, 1 / 60, true);
    expect(d.pulse).toBe(1);
    for (let k = 0; k < 60; k++) d = stepDirector(d, base, 1 / 60, false);
    expect(d.pulse).toBe(0);
  });
});

describe('tutorial interativo', () => {
  const steps = (w11 as { tutorial: TutorialStep[] }).tutorial;
  it('avança com as ações do jogador', () => {
    expect(advanceTutorial(steps, 0, { strokes: 0, previewWon: false, started: false })).toBe(0);
    expect(advanceTutorial(steps, 0, { strokes: 1, previewWon: false, started: false })).toBe(1);
    expect(advanceTutorial(steps, 1, { strokes: 1, previewWon: true, started: false })).toBe(2);
    expect(advanceTutorial(steps, 2, { strokes: 1, previewWon: true, started: true })).toBe(3);
  });
});

describe('configurações e áudio', () => {
  it('valores inválidos voltam ao padrão', () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings({ music: 7, quality: 'ultra', fps: 'sim' })).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings({ music: 0.2, quality: 'low' })).toMatchObject({ music: 0.2, quality: 'low' });
  });
  it('bloom e distorção só em média e alta', () => {
    expect(QUALITY.low.bloom || QUALITY.low.distortion).toBe(false);
    expect(QUALITY.medium.bloom && QUALITY.medium.distortion && QUALITY.high.bloom).toBe(true);
    expect(QUALITY.low.particles).toBeLessThan(QUALITY.medium.particles);
  });
  it('sequenciador: compasso de 4/4 com bumbo nos tempos e caixa no 2 e 4, loop de 4 compassos', () => {
    const bar = Array.from({ length: 16 }, (_, i) => musicStep(i));
    expect(bar.filter((s) => s.kick).length).toBe(4);
    expect(bar.map((s, i) => (s.snare ? i : -1)).filter((i) => i >= 0)).toEqual([4, 12]);
    expect(musicStep(64)).toEqual(musicStep(0));
    expect(musicStep(16).arp).not.toBe(musicStep(0).arp); // troca de acorde
  });
});
