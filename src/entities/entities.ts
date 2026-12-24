// Elementos do cenário: todos cinemáticos e determinísticos (código próprio, sem engine; estado só depende de t).
// Plataformas (estáticas, móveis, giratórias, que somem, quebráveis, elásticas, trilhos magnéticos) são pistas:
// ver LevelData.platforms.

interface R { x: number; y: number; w: number; h: number }
export interface Booster extends R { type: 'booster'; power: number } // acelera (m/s²) na direção do movimento
export interface Brake extends R { type: 'brake'; power: number } // desacelera (m/s²), sem inverter o sentido
export interface Spring { type: 'spring'; x: number; y: number; w: number; angle: number; strength: number } // centro da placa, normal (graus), lançamento (m/s)
export interface Spikes extends R { type: 'spikes' } // tocar = falha
export interface Wall extends R { type: 'wall' } // parede sólida: bater = falha
export interface Laser extends R { type: 'laser'; on: number; off: number; phase?: number } // liga/desliga em ciclo
export interface Door extends R { type: 'door'; closed: number; open: number; phase?: number } // fecha/abre em ciclo (persiana sobe)
export interface Saw { type: 'saw'; x: number; y: number; r: number; ax?: number; ay?: number; period?: number; phase?: number } // serra (opcionalmente em vaivém)
export interface Barrier extends R { type: 'barrier'; minSpeed: number } // só atravessa com velocidade ≥ minSpeed (m/s)
export interface Magnet { type: 'magnet'; x: number; y: number; r: number; strength: number } // atrai para o centro (m/s²) dentro do raio
export interface Wind extends R { type: 'wind'; fx: number; fy: number } // ventilador: aceleração constante (m/s²)
export interface LowGrav extends R { type: 'lowgrav'; scale: number } // gravidade multiplicada por `scale`
export interface Inverter { type: 'inverter'; x: number; y: number; r: number } // inverte a gravidade ao entrar
export interface Portal { type: 'portal'; x: number; y: number; r: number; tx: number; ty: number; exitAngle: number } // entra em (x,y), sai em (tx,ty)

export type Entity = Booster | Brake | Spring | Spikes | Wall | Laser | Door | Saw | Barrier | Magnet | Wind | LowGrav | Inverter | Portal;
export type EntityType = Entity['type'];

export const DOOR_SLIDE = 0.4; // s para abrir/fechar

export const inRect = (x: number, y: number, r: R) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;

export function circleHitsRect(cx: number, cy: number, rad: number, r: R) {
  if (r.w <= 0 || r.h <= 0) return false;
  const nx = Math.max(r.x, Math.min(cx, r.x + r.w)), ny = Math.max(r.y, Math.min(cy, r.y + r.h));
  return (cx - nx) ** 2 + (cy - ny) ** 2 <= rad * rad;
}

const cyc = (t: number, period: number, phase = 0) => (((t + phase) % period) + period) % period;
export const laserOn = (e: Laser, t: number) => cyc(t, e.on + e.off, e.phase) < e.on;

/** Fração fechada da porta (1 = fechada, 0 = aberta) no instante t. */
export function doorClosed(e: Door, t: number): number {
  const T = e.closed + e.open + 2 * DOOR_SLIDE, u = cyc(t, T, e.phase);
  if (u < e.closed) return 1;
  if (u < e.closed + DOOR_SLIDE) return 1 - (u - e.closed) / DOOR_SLIDE;
  if (u < e.closed + DOOR_SLIDE + e.open) return 0;
  return (u - e.closed - DOOR_SLIDE - e.open) / DOOR_SLIDE;
}
/** Parte sólida da porta: a persiana recolhe para cima. */
export function doorRect(e: Door, t: number): R {
  const f = doorClosed(e, t);
  return { x: e.x, y: e.y + e.h * (1 - f), w: e.w, h: e.h * f };
}

export function sawPos(e: Saw, t: number) {
  if (!e.period) return { x: e.x, y: e.y };
  const s = Math.sin((2 * Math.PI * t) / e.period + (e.phase ?? 0));
  return { x: e.x + (e.ax ?? 0) * s, y: e.y + (e.ay ?? 0) * s };
}

/** Campo de aceleração externo: gravidade (com sinal e zonas de gravidade baixa) + ímãs + vento. */
export function field(ents: readonly Entity[], x: number, y: number, g: number, gravSign = 1): { x: number; y: number } {
  let scale = 1, fx = 0, fy = 0;
  for (const e of ents) {
    if (e.type === 'lowgrav') { if (inRect(x, y, e)) scale *= e.scale; }
    else if (e.type === 'wind') { if (inRect(x, y, e)) { fx += e.fx; fy += e.fy; } }
    else if (e.type === 'magnet') {
      const dx = e.x - x, dy = e.y - y, d = Math.hypot(dx, dy);
      if (d < e.r && d > 1e-6) { fx += (e.strength * dx) / d; fy += (e.strength * dy) / d; }
    }
  }
  return { x: fx, y: fy - g * gravSign * scale };
}

/** Soma da potência dos boosters (positiva) e freios (negativa, separada) que contêm o ponto. */
export function zonePower(ents: readonly Entity[], x: number, y: number): { boost: number; brake: number } {
  let boost = 0, brake = 0;
  for (const e of ents) {
    if (e.type === 'booster' && inRect(x, y, e)) boost += e.power;
    else if (e.type === 'brake' && inRect(x, y, e)) brake += e.power;
  }
  return { boost, brake };
}

/** O ponto de contato está sobre a placa da mola? */
export function onSpring(e: Spring, x: number, y: number): boolean {
  const a = (e.angle * Math.PI) / 180, nx = Math.cos(a), ny = Math.sin(a);
  const dx = x - e.x, dy = y - e.y;
  const along = dx * -ny + dy * nx, perp = dx * nx + dy * ny;
  return Math.abs(along) <= e.w / 2 && perp >= -0.35 && perp <= 0.6;
}

/** Elementos novos com tamanho padrão (Sandbox): centro em (x, y). */
export function defaultEntity(type: EntityType, x: number, y: number): Entity {
  switch (type) {
    case 'booster': return { type, x: x - 2.5, y: y - 1, w: 5, h: 2, power: 10 };
    case 'brake': return { type, x: x - 2.5, y: y - 1, w: 5, h: 2, power: 8 };
    case 'spring': return { type, x, y, w: 2, angle: 80, strength: 15 };
    case 'spikes': return { type, x: x - 2, y: y - 0.4, w: 4, h: 0.8 };
    case 'wall': return { type, x: x - 0.5, y: y - 2, w: 1, h: 4 };
    case 'laser': return { type, x: x - 0.15, y: y - 2.5, w: 0.3, h: 5, on: 1.5, off: 1.5 };
    case 'door': return { type, x: x - 0.4, y: y - 2.5, w: 0.8, h: 5, closed: 2, open: 2 };
    case 'saw': return { type, x, y, r: 0.9, ay: 2, period: 3 };
    case 'barrier': return { type, x: x - 0.3, y: y - 2.5, w: 0.6, h: 5, minSpeed: 12 };
    case 'magnet': return { type, x, y, r: 6, strength: 8 };
    case 'wind': return { type, x: x - 3, y: y - 3, w: 6, h: 6, fx: 0, fy: 12 };
    case 'lowgrav': return { type, x: x - 5, y: y - 4, w: 10, h: 8, scale: 0.35 };
    case 'inverter': return { type, x, y, r: 0.9 };
    case 'portal': return { type, x, y, r: 0.9, tx: x + 12, ty: y + 6, exitAngle: 0 };
  }
}

/** Distância do ponto ao elemento (0 = dentro): usada pela borracha do Sandbox. */
export function entityHit(e: Entity, x: number, y: number, tol: number): boolean {
  if ('w' in e && 'h' in e) return x >= e.x - tol && x <= e.x + e.w + tol && y >= e.y - tol && y <= e.y + e.h + tol;
  if (e.type === 'spring') return Math.hypot(x - e.x, y - e.y) < e.w / 2 + tol;
  if (e.type === 'portal') return Math.hypot(x - e.x, y - e.y) < e.r + tol || Math.hypot(x - e.tx, y - e.ty) < e.r + tol;
  if (e.type === 'magnet') return Math.hypot(x - e.x, y - e.y) < 1 + tol; // o ícone, não o raio de atração
  return Math.hypot(x - e.x, y - e.y) < e.r + tol;
}
