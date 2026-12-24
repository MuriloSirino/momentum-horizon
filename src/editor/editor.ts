import { EDITOR, TRACK } from '../config';
import { rdp, polylineLength, type Vec } from '../track/track';
import { materialOf, strokeTrack, type Built, type Stroke } from '../levels/level';
import { arcThrough, eraseAt, loopStroke, nearestEnd, pickTrack, snapGrid, trackEnds, translate, type Tool } from './tools';
import { truncate } from './stroke';

export interface Overlay { lines: Vec[][]; circles: { c: Vec; r: number }[]; selected: number } // selected = índice do traço

export interface EditorHost {
  strokes(): Stroke[]; // estado confirmado (histórico), nunca a pré-visualização
  built(): Built;
  material(): number; // limite da fase
  commit(next: Stroke[]): void; // entra no histórico
  live(next: Stroke[] | null): void; // pré-visualização (sem histórico); null = volta ao confirmado
  overlay(o: Overlay): void;
  toWorld(sx: number, sy: number): Vec;
  ppm(): number;
  toast(msg: string, sub?: string, ms?: number): void;
}

/** Ferramentas de construção: caneta, linha, arco, loop, borracha, seleção. */
export class Editor {
  tool: Tool = 'pen';
  grid = false;
  selected = -1;
  private pen: Vec[] | null = null;
  private a: Vec | null = null; // linha/arco/loop: ponto inicial
  private arcB: Vec | null = null; // arco: segundo ponto (aguardando o terceiro)
  private loopAng = 0;
  private loopFixed = false; // direção do loop veio de uma ponta existente
  private shape: Vec[] | null = null;
  private work: Stroke[] | null = null; // borracha / arrasto em andamento
  private dragFrom: Vec | null = null;
  private hoverAt: Vec | null = null;

  constructor(private h: EditorHost) {}

  setTool(t: Tool) {
    this.cancel();
    this.tool = t;
    if (t !== 'select') this.selected = -1;
    this.draw();
  }

  private snapPt(p: Vec): Vec {
    const e = nearestEnd(trackEnds(this.h.built().tracks), p, TRACK.snapPx / this.h.ppm());
    if (e) return { x: e.x, y: e.y };
    return this.grid ? snapGrid(p, EDITOR.gridSize) : p;
  }

  down(sx: number, sy: number) {
    const p = this.h.toWorld(sx, sy);
    switch (this.tool) {
      case 'pen': this.pen = [p]; break;
      case 'line': this.a = this.snapPt(p); this.shape = [this.a, this.a]; break;
      case 'arc':
        if (this.arcB) this.shape = arcThrough(this.a!, this.gridded(p), this.arcB);
        else { this.a = this.snapPt(p); this.shape = [this.a, this.a]; }
        break;
      case 'loop': {
        const e = nearestEnd(trackEnds(this.h.built().tracks), p, TRACK.snapPx / this.h.ppm());
        this.a = e ? { x: e.x, y: e.y } : this.gridded(p);
        this.loopFixed = !!e;
        this.loopAng = e ? Math.atan2(e.dy, e.dx) : 0;
        this.shape = loopStroke(this.a, this.loopAng, EDITOR.loopMinR);
        break;
      }
      case 'eraser': this.work = this.h.strokes(); this.erase(p); break;
      case 'select': {
        const b = this.h.built();
        const ti = pickTrack(b.tracks, b.owner, p, EDITOR.pickPx / this.h.ppm());
        this.selected = ti >= 0 ? b.owner[ti] : -1;
        this.dragFrom = this.selected >= 0 ? p : null;
        break;
      }
    }
    this.draw();
  }

  private gridded = (p: Vec) => (this.grid ? snapGrid(p, EDITOR.gridSize) : p);

  move(sx: number, sy: number) {
    const p = this.h.toWorld(sx, sy);
    this.hoverAt = p;
    switch (this.tool) {
      case 'pen': this.pen?.push(p); break;
      case 'line': if (this.a) this.shape = [this.a, this.gridded(p)]; break;
      case 'arc':
        if (this.arcB) this.shape = arcThrough(this.a!, this.gridded(p), this.arcB);
        else if (this.a) this.shape = [this.a, this.gridded(p)];
        break;
      case 'loop':
        if (this.a) {
          if (!this.loopFixed) this.loopAng = p.x >= this.a.x ? 0 : Math.PI;
          const r = Math.min(EDITOR.loopMaxR, Math.max(EDITOR.loopMinR, Math.hypot(p.x - this.a.x, p.y - this.a.y) / 2));
          this.shape = loopStroke(this.a, this.loopAng, r);
        }
        break;
      case 'eraser': if (this.work) this.erase(p); break;
      case 'select':
        if (this.dragFrom && this.selected >= 0) {
          const dx = p.x - this.dragFrom.x, dy = p.y - this.dragFrom.y;
          const next = this.h.strokes().slice();
          next[this.selected] = translate(next[this.selected], dx, dy);
          this.work = next;
          this.h.live(next);
        }
        break;
    }
    this.draw();
  }

  hover(sx: number, sy: number) {
    const p = this.h.toWorld(sx, sy);
    this.hoverAt = p;
    if (this.tool === 'arc' && this.arcB) this.shape = arcThrough(this.a!, this.gridded(p), this.arcB);
    this.draw();
  }

  up(sx: number, sy: number) {
    const p = this.h.toWorld(sx, sy);
    switch (this.tool) {
      case 'pen': {
        const pts = this.pen;
        this.pen = null;
        if (pts && pts.length >= 2) {
          // simplificação em escala de tela: remove o tremor da mão antes da suavização
          const simple = rdp(pts, Math.max(TRACK.rdpEpsilon, TRACK.jitterPx / this.h.ppm()));
          const ends = trackEnds(this.h.built().tracks);
          const d = TRACK.snapPx / this.h.ppm();
          for (const i of [0, simple.length - 1]) { const e = nearestEnd(ends, simple[i], d); if (e) simple[i] = { x: e.x, y: e.y }; }
          const left = this.h.material() - materialOf(this.h.strokes());
          if (left < TRACK.minStrokeLength) this.h.toast('Sem material!', `Limite: ${this.h.material()} m`);
          else this.add({ pts: truncate(simple, left), smooth: true });
        }
        break;
      }
      case 'line':
        if (this.a) {
          const a = this.a, b = this.snapPt(p);
          this.a = null; this.shape = null;
          this.add({ pts: [a, b], smooth: false });
        }
        break;
      case 'arc':
        if (this.arcB) {
          const s = arcThrough(this.a!, this.gridded(p), this.arcB);
          this.a = this.arcB = this.shape = null;
          this.add({ pts: s, smooth: false });
        } else if (this.a) {
          const b = this.snapPt(p);
          if (Math.hypot(b.x - this.a.x, b.y - this.a.y) < TRACK.minStrokeLength) { this.a = this.shape = null; break; }
          this.arcB = b; // agora o terceiro ponto define a curvatura
          this.shape = [this.a, b];
          this.h.toast('Agora toque para definir a curva', '', 1200);
        }
        break;
      case 'loop':
        if (this.shape) { const s = this.shape; this.a = this.shape = null; this.add({ pts: s, smooth: false }); }
        break;
      case 'eraser':
        if (this.work) { const w = this.work; this.work = null; if (w !== this.h.strokes()) this.h.commit(w); else this.h.live(null); }
        break;
      case 'select':
        if (this.work && this.selected >= 0) {
          let next = this.work;
          // mantém/forma emendas: se uma ponta movida cair perto de outra ponta, encaixa nela
          const t = strokeTrack(next[this.selected]);
          if (t) {
            const others = this.h.built();
            const ends = trackEnds(others.tracks.filter((_, i) => others.owner[i] !== this.selected));
            const d = TRACK.snapPx / this.h.ppm();
            for (const q of [{ x: t.xs[0], y: t.ys[0] }, { x: t.xs[t.n - 1], y: t.ys[t.n - 1] }]) {
              const e = nearestEnd(ends, q, d);
              if (e) { next = next.slice(); next[this.selected] = translate(next[this.selected], e.x - q.x, e.y - q.y); break; }
            }
          }
          this.work = null;
          this.h.commit(next);
        }
        this.dragFrom = null;
        break;
    }
    this.draw();
  }

  cancel() {
    this.pen = null; this.a = null; this.arcB = null; this.shape = null; this.dragFrom = null;
    if (this.work) { this.work = null; this.h.live(null); }
    this.draw();
  }

  removeSelected() {
    if (this.selected < 0) return;
    const next = this.h.strokes().filter((_, i) => i !== this.selected);
    this.selected = -1;
    this.h.commit(next);
    this.draw();
  }

  private add(s: Stroke) {
    if (polylineLength(s.pts) < TRACK.minStrokeLength) return;
    const len = strokeTrack(s)?.length ?? 0;
    if (materialOf(this.h.strokes()) + len > this.h.material() + 1e-6) {
      this.h.toast('Sem material!', `Esta peça usa ${len.toFixed(1)} m`);
      return;
    }
    this.h.commit([...this.h.strokes(), s]);
  }

  private erase(p: Vec) {
    const r = EDITOR.eraserPx / this.h.ppm();
    const next = eraseAt(this.work!, strokeTrack, p, r, TRACK.minStrokeLength);
    if (next) { this.work = next; this.h.live(next); }
  }

  /** Desenha a sobreposição da ferramenta (traço em andamento, formas, borracha). */
  draw() {
    const o: Overlay = { lines: [], circles: [], selected: this.tool === 'select' ? this.selected : -1 };
    if (this.pen) o.lines.push(this.pen);
    if (this.shape) o.lines.push(this.shape);
    if (this.tool === 'eraser' && this.hoverAt) o.circles.push({ c: this.hoverAt, r: EDITOR.eraserPx / this.h.ppm() });
    if (this.arcB) o.circles.push({ c: this.arcB, r: 0.15 }, { c: this.a!, r: 0.15 });
    this.h.overlay(o);
  }
}
