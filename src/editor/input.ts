import { TRACK } from '../config';

export interface InputHandlers {
  editing(): boolean; // modo construção?
  down(sx: number, sy: number): void;
  move(sx: number, sy: number): void;
  up(sx: number, sy: number): void;
  cancel(): void;
  hover(sx: number, sy: number): void;
  pan(dx: number, dy: number): void; // pixels de tela
  zoom(factor: number, sx: number, sy: number): void;
  runTap(): void; // toque durante a simulação = impulso
}

/**
 * Gestos (Pointer Events):
 * - 1 dedo / botão esquerdo: ferramenta ativa (na simulação: impulso).  - 2 dedos: pan + pinça.
 * - botão do meio ou espaço+arrastar: pan.  - roda: zoom.
 */
export function attachInput(el: HTMLElement, h: InputHandlers) {
  const pts = new Map<number, { x: number; y: number }>();
  let mode: 'none' | 'tool' | 'pan' | 'pinch' = 'none';
  let last = { x: 0, y: 0 }, lastDist = 0;
  let space = false;

  const centroid = () => {
    const a = [...pts.values()];
    return { x: (a[0].x + a[1].x) / 2, y: (a[0].y + a[1].y) / 2, d: Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) };
  };

  el.addEventListener('pointerdown', (e) => {
    el.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
    if (pts.size === 2) {
      if (mode === 'tool') h.cancel();
      const c = centroid();
      mode = 'pinch'; last = c; lastDist = c.d;
      return;
    }
    if (pts.size > 2) return;
    last = { x: e.offsetX, y: e.offsetY };
    if (e.button === 1 || (e.button === 0 && space && h.editing())) { mode = 'pan'; e.preventDefault(); }
    else if (e.button === 0 && h.editing()) { mode = 'tool'; h.down(e.offsetX, e.offsetY); }
    else if (e.button === 0) { h.runTap(); mode = 'none'; }
  });

  el.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) { if (e.pointerType === 'mouse' && h.editing()) h.hover(e.offsetX, e.offsetY); return; }
    pts.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
    if (mode === 'pinch' && pts.size >= 2) {
      const c = centroid();
      h.pan(c.x - last.x, c.y - last.y);
      if (lastDist > 0 && c.d > 0) h.zoom(c.d / lastDist, c.x, c.y);
      last = c; lastDist = c.d;
    } else if (mode === 'pan') {
      h.pan(e.offsetX - last.x, e.offsetY - last.y);
      last = { x: e.offsetX, y: e.offsetY };
    } else if (mode === 'tool') {
      if (Math.hypot(e.offsetX - last.x, e.offsetY - last.y) < TRACK.pointerMinPx) return;
      last = { x: e.offsetX, y: e.offsetY };
      h.move(e.offsetX, e.offsetY);
    }
  });

  const up = (e: PointerEvent) => {
    if (!pts.delete(e.pointerId)) return;
    if (mode === 'tool') h.up(e.offsetX, e.offsetY);
    if (mode === 'pinch' && pts.size > 0) return; // espera soltar todos os dedos
    mode = 'none';
  };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', (e) => { if (mode === 'tool') h.cancel(); mode = 'none'; pts.delete(e.pointerId); });

  el.addEventListener('wheel', (e) => {
    e.preventDefault();
    h.zoom(Math.exp(-e.deltaY * 0.0015), e.offsetX, e.offsetY);
  }, { passive: false });
  el.addEventListener('contextmenu', (e) => e.preventDefault());

  window.addEventListener('keydown', (e) => { if (e.code === 'Space' && !e.repeat) space = true; });
  window.addEventListener('keyup', (e) => { if (e.code === 'Space') space = false; });
  window.addEventListener('blur', () => { space = false; });
}
