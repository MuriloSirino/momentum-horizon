import { CAMERA } from '../config';

/**
 * Câmera cinematográfica (puramente visual: muda o ritmo do relógio de parede, nunca a simulação).
 * - velocidade alta: abre o zoom; loops/força G alta: fecha; voo: abre e entra em câmera lenta;
 * - grandes quedas: abre mais; aterrissagem: "close" rápido que se desfaz.
 */
export interface DirectorInput {
  flying: boolean;
  airTime: number; // s no ar no voo atual
  speed: number; // m/s
  vy: number; // m/s
  gForce: number; // N/(m·g) em pista
  baseZoom: number;
}

export interface Director { zoom: number; timeScale: number; pulse: number }

export const newDirector = (zoom: number): Director => ({ zoom, timeScale: 1, pulse: 0 });

export function targetOf(d: Director, i: DirectorInput): { zoom: number; timeScale: number } {
  let z = i.baseZoom * (1 - CAMERA.speedZoomOut * Math.min(1, i.speed / CAMERA.speedZoomRef));
  if (!i.flying && i.gForce > 1.8) z *= 1 + Math.min(0.18, (i.gForce - 1.8) * 0.08); // loops e curvas fechadas
  if (i.flying && i.airTime > 0.25) z *= 0.88; // saltos: mais aberto
  if (i.vy < -12) z *= 0.88; // grandes quedas
  z *= 1 + 0.14 * d.pulse; // close na aterrissagem
  const slow = i.flying && i.airTime > CAMERA.slowMoAfter && i.airTime < CAMERA.slowMoUntil;
  return { zoom: z, timeScale: slow ? CAMERA.slowMo : 1 };
}

/** Avança a câmera dt segundos (relógio real). `landed` = houve aterrissagem neste quadro. */
export function stepDirector(d: Director, i: DirectorInput, dt: number, landed: boolean): Director {
  const pulse = landed ? 1 : Math.max(0, d.pulse - dt * 2.5);
  const t = targetOf({ ...d, pulse }, i);
  const kz = 1 - Math.exp(-dt * 2), kt = 1 - Math.exp(-dt * 6);
  return { zoom: d.zoom + (t.zoom - d.zoom) * kz, timeScale: d.timeScale + (t.timeScale - d.timeScale) * kt, pulse };
}
