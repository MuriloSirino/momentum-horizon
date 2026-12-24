import { PHYS } from '../config';
import { defaultEntity, type Entity, type EntityType } from '../entities/entities';
import type { LevelData, Platform, StrokeJson } from '../levels/level';

/** Construção do Sandbox (o que é salvo/exportado). */
export interface SandboxData {
  version: 1;
  strokes: StrokeJson[];
  entities: Entity[];
  platforms: Platform[];
  params: { g: number; rollingFriction: number; airDrag: number };
  startV: number;
  fuel: number; // segundos de impulso
  material: number | null; // null = infinito
}

export const SANDBOX_LIMITS = {
  g: [0, 25], rollingFriction: [0, 0.1], airDrag: [0, 0.01], startV: [0, 30], fuel: [0, 10], material: [5, 2000],
} as const;

export const defaultSandbox = (): SandboxData => ({
  version: 1, strokes: [], entities: [], platforms: [],
  params: { g: PHYS.g, rollingFriction: PHYS.rollingFriction, airDrag: PHYS.airDrag },
  startV: 3, fuel: 3, material: null,
});

/** Converte a construção em uma "fase" sem meta, com física própria e limites amplos. */
export function sandboxLevel(d: SandboxData): LevelData {
  return {
    id: 'sandbox', name: 'Sandbox', world: 0,
    bounds: { minX: -40, minY: -20, maxX: 400, maxY: 200 },
    start: { v: d.startV },
    material: d.material ?? Infinity, materialPar: Infinity, fuel: d.fuel,
    fixedTracks: [[[1, 12], [3, 11.7], [5, 11], [7, 10]]],
    platforms: d.platforms, entities: d.entities, stars: [],
    params: { g: d.params.g, rollingFriction: d.params.rollingFriction, airDrag: d.params.airDrag },
  };
}

export const serializeSandbox = (d: SandboxData) => JSON.stringify(d, null, 1);

const ENTITY_TYPES: EntityType[] = ['booster', 'brake', 'spring', 'spikes', 'wall', 'laser', 'door', 'saw', 'barrier', 'magnet', 'wind', 'lowgrav', 'inverter', 'portal'];
const num = (v: unknown, lo: number, hi: number, what: string): number => {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`Valor inválido: ${what}`);
  return Math.min(hi, Math.max(lo, v));
};
const pts = (v: unknown, what: string): [number, number][] => {
  if (!Array.isArray(v) || v.length < 2 || v.length > 20000) throw new Error(`Pontos inválidos: ${what}`);
  return v.map((p) => {
    if (!Array.isArray(p) || p.length !== 2) throw new Error(`Ponto inválido: ${what}`);
    return [num(p[0], -1e4, 1e4, what), num(p[1], -1e4, 1e4, what)];
  });
};

/**
 * Lê uma construção salva/importada. Arquivos importados são entrada não confiável: valida estrutura,
 * tipos e faixas, e reconstrói cada elemento a partir do padrão (campos desconhecidos são descartados).
 */
export function parseSandbox(text: string): SandboxData {
  let raw: any;
  try { raw = JSON.parse(text); } catch { throw new Error('Arquivo não é JSON válido.'); }
  if (!raw || typeof raw !== 'object' || raw.version !== 1) throw new Error('Não é uma construção do Momentum (versão desconhecida).');
  const L = SANDBOX_LIMITS;
  const d = defaultSandbox();
  if (!Array.isArray(raw.strokes) || raw.strokes.length > 500) throw new Error('Lista de pistas inválida.');
  d.strokes = raw.strokes.map((s: any, i: number) =>
    Array.isArray(s) ? pts(s, `pista ${i + 1}`) : { smooth: s?.smooth !== false, pts: pts(s?.pts, `pista ${i + 1}`) });
  if (!Array.isArray(raw.entities ?? []) || (raw.entities ?? []).length > 500) throw new Error('Lista de elementos inválida.');
  d.entities = (raw.entities ?? []).map((e: any, i: number) => {
    if (!ENTITY_TYPES.includes(e?.type)) throw new Error(`Elemento ${i + 1}: tipo desconhecido.`);
    const base = defaultEntity(e.type, 0, 0) as any;
    const out: any = { type: e.type };
    for (const k of Object.keys(base)) if (k !== 'type') out[k] = e[k] === undefined ? base[k] : num(e[k], -1e4, 1e4, `elemento ${i + 1}.${k}`);
    return out as Entity;
  });
  if (!Array.isArray(raw.platforms ?? []) || (raw.platforms ?? []).length > 200) throw new Error('Lista de plataformas inválida.');
  d.platforms = (raw.platforms ?? []).map((p: any, i: number) => {
    const out: Platform = { points: pts(p?.points, `plataforma ${i + 1}`) };
    if (p.motion) out.motion = {
      ax: num(p.motion.ax ?? 0, -100, 100, 'motion.ax'), ay: num(p.motion.ay ?? 0, -100, 100, 'motion.ay'),
      period: num(p.motion.period ?? 4, 0.2, 60, 'motion.period'), phase: num(p.motion.phase ?? 0, -100, 100, 'motion.phase'),
    };
    if (p.bounce !== undefined) out.bounce = num(p.bounce, 0, 1, 'bounce');
    if (p.magnetic) out.magnetic = true;
    if (p.breakAfter !== undefined) out.breakAfter = num(p.breakAfter, 0, 60, 'breakAfter');
    if (p.blink) out.blink = { on: num(p.blink.on, 0.1, 60, 'blink.on'), off: num(p.blink.off, 0.1, 60, 'blink.off'), phase: num(p.blink.phase ?? 0, -100, 100, 'blink.phase') };
    return out;
  });
  const pr = raw.params ?? {};
  d.params = {
    g: num(pr.g ?? PHYS.g, L.g[0], L.g[1], 'gravidade'),
    rollingFriction: num(pr.rollingFriction ?? PHYS.rollingFriction, L.rollingFriction[0], L.rollingFriction[1], 'atrito'),
    airDrag: num(pr.airDrag ?? PHYS.airDrag, L.airDrag[0], L.airDrag[1], 'arrasto'),
  };
  d.startV = num(raw.startV ?? 3, L.startV[0], L.startV[1], 'velocidade inicial');
  d.fuel = num(raw.fuel ?? 3, L.fuel[0], L.fuel[1], 'impulso');
  d.material = raw.material === null || raw.material === undefined ? null : num(raw.material, L.material[0], L.material[1], 'material');
  return d;
}

// ---- slots no localStorage ----
const KEY = 'momentum.sandbox.v1';
type Slots = Record<string, string>; // nome -> JSON serializado

function readSlots(): Slots {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}; } catch { return {}; }
}
function writeSlots(s: Slots): boolean {
  try { localStorage.setItem(KEY, JSON.stringify(s)); return true; } catch { return false; }
}
export const listSlots = () => Object.keys(readSlots()).filter((n) => n !== '__atual').sort((a, b) => a.localeCompare(b));
export const saveSlot = (name: string, d: SandboxData) => { const s = readSlots(); s[name] = serializeSandbox(d); return writeSlots(s); };
export function loadSlot(name: string): SandboxData | null {
  const t = readSlots()[name];
  if (!t) return null;
  try { return parseSandbox(t); } catch { return null; }
}
export const deleteSlot = (name: string) => { const s = readSlots(); delete s[name]; writeSlots(s); };
