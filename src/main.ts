import 'pixi.js/unsafe-eval'; // o Playloop bloqueia eval, que o Pixi usa por padrão
import '@fontsource/orbitron/700.css';
import '@fontsource/orbitron/900.css';
import './ui/style.css';
import { Application, DisplacementFilter, Sprite, Texture } from 'pixi.js';
import { CAMERA, EDITOR, PHYS, SCORE } from './config';
import { CAMPAIGN, GROUPS, LABS, LEVELS, SOLUTIONS, WORLDS, isUnlocked, levelLabel } from './levels/index';
import {
  buildSetup, materialOf, parseStroke, strokeToJson, type Built, type LevelData, type Platform, type Stroke, type StrokeJson,
} from './levels/level';
import { scoreRun } from './levels/score';
import { Simulation, type CarState } from './physics/sim';
import { predict, type Prediction } from './physics/predict';
import { Background } from './render/background';
import { Camera, WorldView } from './render/worldView';
import { attachInput } from './editor/input';
import { Editor } from './editor/editor';
import { History } from './editor/history';
import type { Tool } from './editor/tools';
import { Hud, type PlaceType, type ResultView } from './ui/hud';
import { loadRecord, updateRecord } from './storage/storage';
import { flushStore, initStore, playloop } from './storage/store';
import { AudioEngine, type Sfx } from './audio/audio';
import { Particles } from './render/particles';
import { newDirector, stepDirector } from './render/director';
import { QUALITY, loadSettings, saveSettings, type Settings } from './settings';
import { Menu, type WorldCard } from './ui/menu';
import { AdvancedPanel } from './ui/advanced';
import { advanceTutorial } from './levels/tutorial';
import { COLORS } from './config';
import { defaultEntity, entityHit, type Entity, type EntityType } from './entities/entities';
import {
  defaultSandbox, deleteSlot, listSlots, loadSlot, parseSandbox, sandboxLevel, saveSlot, serializeSandbox, type SandboxData,
} from './sandbox/sandbox';

type Mode = 'build' | 'run' | 'replay';
/** Documento editável: pistas do jogador (+ elementos e plataformas, no Sandbox). Imutável: entra no histórico. */
interface Doc { strokes: Stroke[]; ents: Entity[]; plats: Platform[] }
interface Attempt { strokes: Stroke[]; inputs: number[]; quality: number }

const TOOLS: Tool[] = ['pen', 'line', 'arc', 'loop', 'eraser', 'select'];
const SPEEDS = [1, 0.5, 0.25, 2];
const EMPTY: Doc = { strokes: [], ents: [], plats: [] };
const AUTOSAVE = '__atual';

const HAZARD: Record<string, { title: string; sub: string }> = {
  spikes: { title: 'Bateu nos espinhos!', sub: 'Passe longe dos obstáculos.' },
  wall: { title: 'Bateu na parede!', sub: 'Passe por cima ou por baixo dela.' },
  laser: { title: 'Atingido pelo laser!', sub: 'O laser liga e desliga: chegue na hora certa.' },
  door: { title: 'A porta estava fechada!', sub: 'Ajuste o caminho para chegar quando ela abrir.' },
  saw: { title: 'Cortado pela serra!', sub: 'Observe o vaivém da serra.' },
};

function failText(st: CarState): { title: string; sub: string } {
  if (st.lostContact && st.diag)
    return st.diag.kind === 'loop'
      ? { title: 'Você perdeu contato com a pista!', sub: `Faltaram ${st.diag.missingKmh} km/h para completar o loop.` }
      : { title: 'Você perdeu contato com a pista!', sub: 'Rápido demais na crista: o carrinho decolou.' };
  switch (st.failReason) {
    case 'hazard':
      if (st.hazard?.type === 'barrier') return { title: 'Barreira de energia!', sub: `É preciso chegar a ${Math.round((st.hazard.minSpeed ?? 0) * 3.6)} km/h para atravessar.` };
      return HAZARD[st.hazard?.type ?? 'spikes'] ?? HAZARD.spikes;
    case 'crash': return { title: 'Aterrissagem forte demais!', sub: 'Chegue mais paralelo à pista.' };
    case 'stopped': return { title: 'Velocidade insuficiente!', sub: 'O carrinho parou. Mais queda = mais velocidade.' };
    case 'timeout': return { title: 'Tempo esgotado!', sub: '' };
    default: return { title: 'O carrinho caiu no vazio!', sub: 'Leve a pista (ou um salto) até a meta.' };
  }
}

const SFX: Partial<Record<string, Sfx>> = {
  star: 'star', boost: 'boost', booster: 'booster', launch: 'whoosh', spring: 'spring', land: 'land', perfect: 'perfect',
  win: 'win', fail: 'fail', portal: 'portal', bounce: 'bounce', crack: 'crack', vanish: 'crack', invert: 'invert', loop: 'loop', barrier: 'barrier',
};

/** Instante em que começou o voo atual (para a câmera lenta). */
function flightT0(sim: Simulation): number {
  for (let i = sim.events.length - 1; i >= 0; i--) {
    const e = sim.events[i];
    if (e.type === 'land' || e.type === 'perfect') return sim.state.t;
    if (e.type === 'launch' || e.type === 'detach' || e.type === 'spring' || e.type === 'portal' || e.type === 'invert' || e.type === 'bounce' || e.type === 'vanish') return e.t;
  }
  return sim.state.t;
}

/** Faltou pouco no loop e ainda havia impulso: lembra o jogador de usá-lo. */
function withBoostTip(f: { title: string; sub: string }, st: CarState) {
  return st.diag?.kind === 'loop' && st.lostContact && st.fuel >= PHYS.boostPulse - 1e-9
    ? { ...f, sub: `${f.sub} Dica: aperte Espaço ou toque na tela na subida do loop para um impulso.` }
    : f;
}

async function boot() {
  await initStore();
  const app = new Application();
  await app.init({ resizeTo: window, background: '#160A33', antialias: true, resolution: Math.min(2, devicePixelRatio), autoDensity: true });
  document.getElementById('app')!.appendChild(app.canvas);

  const bg = new Background();
  const wv = new WorldView();
  app.stage.addChild(bg.view, wv.view);
  let settings: Settings = loadSettings();
  const fx = new Particles(app.renderer, QUALITY[settings.quality].particles, QUALITY[settings.quality].trackSparks);
  wv.addLayer(fx.view);
  const audio = new AudioEngine();
  audio.setVolumes(settings.music, settings.sfx);
  audio.musicOn(true);
  const unlock = () => audio.unlock();
  window.addEventListener('pointerdown', unlock);
  window.addEventListener('keydown', unlock);
  // distorção sutil em alta velocidade: mapa de deslocamento procedural (ruído suave)
  const noise = document.createElement('canvas');
  noise.width = noise.height = 128;
  { const c = noise.getContext('2d')!; const img = c.createImageData(128, 128);
    for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
      const i = (y * 128 + x) * 4, v = 128 + 60 * Math.sin(x * 0.19 + Math.sin(y * 0.13) * 2) * Math.cos(y * 0.17);
      img.data[i] = v; img.data[i + 1] = 128 + 60 * Math.sin(y * 0.21 + x * 0.05); img.data[i + 2] = 128; img.data[i + 3] = 255;
    }
    c.putImageData(img, 0, 0); }
  const dispTex = Texture.from(noise);
  dispTex.source.addressMode = 'repeat';
  const dispSprite = new Sprite(dispTex);
  dispSprite.renderable = false;
  app.stage.addChild(dispSprite);
  const distortion = new DisplacementFilter({ sprite: dispSprite, scale: 0 });
  function applySettings(s: Settings) {
    const prevQ = settings.quality;
    settings = s;
    saveSettings(s);
    const q = QUALITY[s.quality];
    audio.setVolumes(s.music, s.sfx);
    wv.setQuality(q.bloom, q.blurQuality);
    fx.limit = q.particles;
    if (prevQ !== s.quality) fx.setTrackSparks(q.trackSparks);
    app.renderer.resize(W(), H(), Math.min(q.resolution, devicePixelRatio || 1));
    editor.grid = s.grid;
    advanced?.setVisible(s.advanced);
    if (!s.fps) hud.setFps(null);
  }
  const cam = new Camera();
  const W = () => app.screen.width, H = () => app.screen.height;

  // ---- estado do jogo (separado da renderização) ----
  let level: LevelData = LEVELS[0];
  let sandbox = false;
  let sb: SandboxData = defaultSandbox(); // física/material do Sandbox (elementos ficam no Doc)
  let place: PlaceType | null = null;
  const history = new History<Doc>(EMPTY);
  let live: Stroke[] | null = null; // borracha/arrasto em andamento
  let built: Built = buildSetup(level, []);
  let idle = new Simulation(built.setup); // carro parado na largada
  let pred: Prediction | null = null;
  let dirty = true;
  let mode: Mode = 'build';
  let sim: Simulation | null = null, ghost: Simulation | null = null;
  let acc = 0, seen = 0, speedIdx = 0, endTimer = -1;
  let paused = false, timeScale = 1;
  let pendingResult: ResultView | null = null;
  let attempts: Attempt[] = [];
  let best: Attempt | null = null;
  let showPreview = true;
  let buildCam = { x: 0, y: 0, zoom: 1 };
  let dir = newDirector(1);
  let demo = false; // menu aberto: corrida de demonstração ao fundo
  let tut = 0; // passo do tutorial da fase
  let fpsAvg = 60;
  let lastPredict = 0;

  const doc = () => history.current;
  let pend: { ents: Entity[]; plats: Platform[] } | null = null; // borracha do Sandbox em andamento (um gesto = um desfazer)
  const strokes = () => live ?? doc().strokes;
  const sbData = (): SandboxData => ({ ...sb, strokes: doc().strokes.map(strokeToJson), entities: (pend ?? doc()).ents, platforms: (pend ?? doc()).plats });
  const saveDraft = () => {
    if (sandbox) saveSlot(AUTOSAVE, sbData());
    else updateRecord(level.id, (r) => ({ ...r, draft: doc().strokes.map(strokeToJson) }));
  };

  const hud = new Hud({
    tool: (t) => { place = null; editor.setTool(t); syncSandboxHud(); rebuild(); },
    undo: () => undo(),
    redo: () => redo(),
    remove: () => editor.removeSelected(),
    toggleGrid: () => { editor.grid = !editor.grid; refreshHud(); },
    togglePreview: () => togglePreview(),
    start: () => startRun(),
    edit: () => edit(),
    restart: () => startRun(),
    replay: () => { if (attempts.length) startRun(attempts[attempts.length - 1]); },
    replaySpeed: () => { speedIdx = (speedIdx + 1) % SPEEDS.length; hud.setReplaySpeed(SPEEDS[speedIdx]); },
    boost: () => boost(),
    levels: () => showLevels(),
    pickLevel: (id) => { hud.hideLevels(); loadLevel(LEVELS.findIndex((l) => l.id === id)); },
    next: () => loadLevel(LEVELS.indexOf(level) + 1),
    sandbox: () => { hud.hideLevels(); openSandbox(loadSlot(AUTOSAVE) ?? defaultSandbox()); },
    sbParam: (k, v) => {
      if (k === 'startV') sb.startV = v; else if (k === 'fuel') { sb.fuel = v; hud.setLevel('Sandbox', undefined, v, true); } else sb.params[k] = v;
      refreshSandboxLevel(); saveDraft();
    },
    sbMaterial: (inf, v) => { sb.material = inf ? null : v; refreshSandboxLevel(); saveDraft(); },
    sbPlace: (t) => { place = t; editor.cancel(); syncSandboxHud(); refreshHud(); },
    sbSave: (n) => { if (saveSlot(n, sbData())) hud.toast('Construção salva', n); else hud.toast('Não foi possível salvar', 'Armazenamento indisponível'); syncSandboxHud(); },
    sbLoad: (n) => { const d = loadSlot(n); if (d) { openSandbox(d); hud.toast('Construção carregada', n); } else hud.toast('Arquivo salvo inválido'); },
    sbDelete: (n) => { deleteSlot(n); syncSandboxHud(); },
    sbExport: () => {
      const url = URL.createObjectURL(new Blob([serializeSandbox(sbData())], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url; a.download = 'momentum-sandbox.json'; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
    sbImport: (f) => {
      if (f.size > 2_000_000) { hud.toast('Arquivo grande demais'); return; }
      f.text().then((t) => { try { openSandbox(parseSandbox(t)); hud.toast('Construção importada'); } catch (e) { hud.toast('Não foi possível importar', (e as Error).message, 3000); } });
    },
    sbClear: () => { commitDoc(EMPTY); },
    timeScale: (x) => { timeScale = x; paused = false; hud.setTimeControl(paused, timeScale); },
    pause: () => { paused = !paused; hud.setTimeControl(paused, timeScale); },
    menu: () => openMenu(),
  });

  const editor = new Editor({
    strokes: () => doc().strokes,
    built: () => built,
    material: () => level.material,
    commit: (next) => { const p = pend; pend = null; commitDoc({ ...doc(), ...(p ? { ents: p.ents, plats: p.plats } : {}), strokes: next }); },
    live: (next) => { live = next; rebuild(); },
    overlay: (o) => {
      wv.drawOverlay(o);
      const ti = built.owner.indexOf(o.selected);
      wv.setSelection(o.selected >= 0 && ti >= 0 ? built.tracks[ti] : null);
      refreshHud();
    },
    toWorld: (sx, sy) => cam.toWorld(sx, sy, W(), H()),
    ppm: () => cam.ppm,
    toast: (m, s, ms) => hud.toast(m, s, ms),
  });

  function refreshHud() {
    hud.setMode(mode, {
      canUndo: history.canUndo, canRedo: history.canRedo, selection: editor.selected >= 0,
      canReplay: attempts.length > 0, tool: place ? null : editor.tool, grid: editor.grid, preview: showPreview,
    });
  }
  const syncSandboxHud = () => { if (sandbox) hud.setSandbox(sb, place, listSlots()); };

  /** Tutorial interativo: avança com as ações do jogador; ao terminar, volta a dica normal da fase. */
  function updateTutorial(started = false) {
    const steps = level.tutorial;
    if (!steps || sandbox || demo) return;
    tut = advanceTutorial(steps, tut, { strokes: doc().strokes.length, previewWon: pred?.end.status === 'won', started });
    if (tut < steps.length) hud.setHint(steps[tut].text, steps[tut].target);
    else hud.setHint(level.hint);
  }

  function rebuild() {
    built = buildSetup(level, strokes());
    idle = new Simulation(built.setup);
    dirty = true;
    wv.drawTracks(built.tracks, mode === 'build');
    const ti = built.owner.indexOf(editor.selected);
    wv.setSelection(mode === 'build' && editor.selected >= 0 && ti >= 0 ? built.tracks[ti] : null);
    refreshHud();
  }

  /** No Sandbox a "fase" é derivada da construção: refaz quando elementos/física mudam. */
  function refreshSandboxLevel() {
    if (!sandbox) return;
    level = sandboxLevel(sbData());
    built = buildSetup(level, strokes());
    wv.setLevel(level, built.tracks.filter((t) => t.fixed));
    rebuild();
  }

  function commitDoc(next: Doc) {
    live = null;
    audio.play('click');
    const entsChanged = sandbox; // no Sandbox a fase depende do documento inteiro
    history.push(next);
    if (entsChanged) refreshSandboxLevel(); else rebuild();
    saveDraft();
  }

  function afterHistory() {
    editor.cancel(); editor.selected = -1;
    if (sandbox) refreshSandboxLevel(); else rebuild();
    saveDraft();
  }
  function undo() { if (mode !== 'build') return; history.undo(); afterHistory(); }
  function redo() { if (mode !== 'build') return; history.redo(); afterHistory(); }
  function togglePreview() { showPreview = !showPreview; dirty = true; refreshHud(); }

  const completed = (id: string) => !!loadRecord(id)?.stars[0];

  function showLevels() {
    hud.showLevels(GROUPS.map((g) => ({
      title: g.title,
      subtitle: WORLDS.find((w) => w.id === g.world)?.tagline ?? 'Fases de teste: aprenda cada elemento isoladamente.',
      levels: g.levels.map((l) => ({
        id: l.id, label: levelLabel(l), stars: loadRecord(l.id)?.stars ?? [false, false, false],
        current: !sandbox && l === level, locked: !isUnlocked(l, completed),
      })),
    })));
  }

  function resetRunState() {
    mode = 'build';
    sim = ghost = null;
    attempts = [];
    pendingResult = null;
    live = null;
    editor.selected = -1;
    editor.cancel();
    hud.hideResult(); hud.hideToast();
    wv.setMarker(null);
  }

  function loadLevel(i: number) {
    if (i < 0 || i >= LEVELS.length) return;
    const next = LEVELS[i];
    if (!isUnlocked(next, completed)) { hud.toast('Fase bloqueada', 'Complete a fase anterior primeiro.'); return; }
    sandbox = false; place = null;
    level = next;
    resetRunState();
    const rec = loadRecord(level.id);
    best = rec?.best ? { strokes: rec.best.strokes.map(parseStroke), inputs: rec.best.inputs, quality: 1e6 + rec.score } : null;
    history.reset({ strokes: (rec?.draft ?? []).map(parseStroke), ents: [], plats: [] });
    hud.setLevel(levelLabel(level), level.hint, level.fuel ?? 0, false);
    tut = completed(level.id) ? (level.tutorial?.length ?? 0) : 0; // tutorial só até completar a fase
    bg.setTheme(level.world || 1);
    fx.clear();
    built = buildSetup(level, strokes());
    wv.setLevel(level, built.tracks.filter((t) => t.fixed));
    rebuild();
    cam.fit(level.bounds, W(), H());
    const w = WORLDS.find((x) => x.id === level.world);
    hud.intro(w ? `MUNDO ${w.id} · ${w.name.toUpperCase()}` : 'LABORATÓRIO', level.name, w && CAMPAIGN.indexOf(level) % 4 === 0 ? w.tagline : levelLabel(level));
    dirty = true;
    updateTutorial();
  }

  function openSandbox(d: SandboxData) {
    sandbox = true; place = null;
    sb = { ...d, params: { ...d.params } };
    resetRunState();
    best = null;
    history.reset({ strokes: d.strokes.map(parseStroke), ents: d.entities, plats: d.platforms });
    level = sandboxLevel(sbData());
    hud.setLevel('Sandbox', undefined, sb.fuel, true);
    bg.setTheme(3);
    fx.clear();
    built = buildSetup(level, strokes());
    wv.setLevel(level, built.tracks.filter((t) => t.fixed));
    rebuild();
    cam.fit({ minX: -5, minY: -5, maxX: 60, maxY: 25 }, W(), H());
    syncSandboxHud();
    paused = false; timeScale = 1; hud.setTimeControl(paused, timeScale);
    saveSlot(AUTOSAVE, sbData());
    hud.intro('MODO LIVRE', 'Sandbox', 'Construa sem objetivo, mude a física e salve suas criações.');
  }

  function startRun(replay?: Attempt) {
    if (mode === 'build') buildCam = { x: cam.x, y: cam.y, zoom: cam.zoom };
    editor.cancel();
    mode = replay ? 'replay' : 'run';
    const setupFor = (a: { strokes: Stroke[]; inputs: number[] }) => buildSetup(level, a.strokes, a.inputs).setup;
    sim = new Simulation(replay ? setupFor(replay) : { ...built.setup, inputs: [] });
    ghost = !replay && best ? new Simulation(setupFor(best)) : null;
    acc = 0; seen = 0; endTimer = -1; pendingResult = null; paused = false;
    dir = newDirector(Math.max(cam.zoom, 1));
    fx.clear();
    advanced.reset();
    if (!demo && !replay) playloop?.start();
    updateTutorial(true);
    hud.setTimeControl(paused, timeScale);
    if (!replay) { speedIdx = 0; hud.setReplaySpeed(1); }
    wv.setMarker(null);
    wv.drawPreview(null);
    wv.drawOverlay({ lines: [], circles: [], selected: -1 });
    wv.drawTracks(replay ? buildSetup(level, replay.strokes).tracks : built.tracks, false);
    wv.setSelection(null);
    hud.hideToast(); hud.hideResult();
    refreshHud();
  }

  function edit() {
    if (mode === 'build') return;
    mode = 'build';
    sim = ghost = null;
    pendingResult = null;
    Object.assign(cam, buildCam);
    wv.setMarker(null);
    hud.hideToast(); hud.hideResult();
    rebuild();
  }

  function boost() { if (mode === 'run' && sim) sim.press(); }

  /** Fim da tentativa: estrelas, pontuação, recorde, ghost e diagnóstico. */
  function finish() {
    const s = sim!, st = s.state;
    if (demo) { endTimer = 1.5; return; } // demonstração do menu: recomeça
    if (mode === 'replay') { hud.toast('Fim do replay', 'R para jogar · Enter para editar', 0); return; }
    playloop?.complete();
    const attemptBase = { strokes: doc().strokes, inputs: [...s.inputs] };
    if (sandbox) {
      attempts = [...attempts, { ...attemptBase, quality: 0 }].slice(-EDITOR.maxAttempts);
      const f = withBoostTip(failText(st), st);
      if (st.lostContact && st.diag) wv.setMarker(st.diag);
      hud.toast(f.title, `${f.sub} Velocidade máx.: ${Math.round(st.stats.maxSpeed * 3.6)} km/h · R para repetir`, 0);
      refreshHud();
      return;
    }
    const mat = materialOf(doc().strokes);
    const r = scoreRun(level, st, mat);
    const attempt: Attempt = { ...attemptBase, quality: r.won ? 1e6 + r.score : st.x };
    attempts = [...attempts, attempt].slice(-EDITOR.maxAttempts);
    if (!best || attempt.quality > best.quality) best = attempt;
    const prevScore = loadRecord(level.id)?.score ?? 0;
    const record = r.won && r.score > prevScore;
    if (r.won) playloop?.score(r.score);
    if (r.won) updateRecord(level.id, (rec) => ({
      ...rec,
      stars: rec.stars.map((v, i) => v || r.stars[i]) as [boolean, boolean, boolean],
      score: Math.max(rec.score, r.score),
      best: record ? { strokes: attempt.strokes.map(strokeToJson), inputs: attempt.inputs } : rec.best,
    }));
    if (r.won) {
      const i = LEVELS.indexOf(level);
      pendingResult = { won: true, title: 'Chegada!', sub: `${r.collected}/${r.totalStars} estrelas · ${mat.toFixed(0)} m de pista (meta ${level.materialPar} m)`, stars: r.stars, score: r.score, bonuses: r.bonuses, record, hasNext: i < LEVELS.length - 1 && level.world !== 0 && i < CAMPAIGN.length - 1 };
    } else {
      const f = withBoostTip(failText(st), st);
      const lastLeave = [...s.events].reverse().find((e) => e.type === 'detach' || e.type === 'launch');
      wv.setMarker(st.lostContact && st.diag ? st.diag : st.lostContact && lastLeave ? lastLeave : { x: st.x, y: st.y });
      pendingResult = { won: false, title: f.title, sub: f.sub, stars: [], score: 0, bonuses: [], record: false, hasNext: false };
    }
    endTimer = 0.7; // deixa ver o final antes do cartão
    refreshHud();
  }

  /** Partículas por evento da simulação. */
  function burst(type: string, x: number, y: number, st: CarState) {
    const back = Math.atan2(-st.vy, -st.vx);
    switch (type) {
      case 'land': fx.burst(x, y, 12, { colors: [COLORS.warmWhite, COLORS.pink], speed: 4, angle: Math.PI / 2, spread: 2.4, life: 0.6, size: 0.15, gravity: 4 }); break;
      case 'perfect': fx.burst(x, y, 22, { colors: [COLORS.gold, COLORS.warmWhite, COLORS.pink], speed: 6, angle: Math.PI / 2, spread: 2.6, life: 0.8, size: 0.16, gravity: 5 }); break;
      case 'boost': fx.burst(x, y + 0.4, 18, { colors: [COLORS.coral, COLORS.gold], speed: 9, angle: back, spread: 0.7, life: 0.45, size: 0.18 }); break;
      case 'booster': fx.burst(x, y + 0.4, 14, { colors: [COLORS.coral], speed: 7, angle: back, spread: 0.5, life: 0.4, size: 0.14 }); break;
      case 'spring': case 'bounce': fx.burst(x, y, 16, { colors: [COLORS.pink, COLORS.warmWhite], speed: 6, angle: -Math.PI / 2, spread: 2, life: 0.5, size: 0.15 }); break;
      case 'star': fx.burst(x, y, 20, { colors: [COLORS.star, COLORS.warmWhite], speed: 5, life: 0.6, size: 0.14 }); break;
      case 'portal': fx.burst(x, y, 18, { colors: [COLORS.pink], speed: 5, life: 0.5, size: 0.15 }); fx.burst(st.x, st.y, 18, { colors: [COLORS.gold], speed: 5, life: 0.5, size: 0.15 }); break;
      case 'crack': case 'vanish': fx.burst(x, y, 10, { colors: [COLORS.warmWhite, COLORS.violet], speed: 3, life: 0.6, size: 0.12, gravity: 8 }); break;
      case 'invert': case 'barrier': fx.burst(x, y + 0.4, 20, { colors: [COLORS.gold, COLORS.warmWhite], speed: 6, life: 0.6, size: 0.14 }); break;
      case 'fail': fx.burst(x, y + 0.4, 44, { colors: [COLORS.coral, COLORS.gold, COLORS.pink, COLORS.warmWhite], speed: 10, life: 0.9, size: 0.2, gravity: 6, drag: 2 }); break;
      case 'win': fx.burst(x, y + 1, 80, { colors: [COLORS.pink, COLORS.gold, COLORS.star, COLORS.coral, COLORS.warmWhite], speed: 12, angle: Math.PI / 2, spread: 1.6, life: 2.2, size: 0.2, gravity: 7, drag: 1, rect: true }); break;
    }
  }

  /** Sandbox: coloca um elemento/plataforma no ponto. */
  function placeAt(x: number, y: number) {
    if (!place) return;
    if (place === 'platform-moving') commitDoc({ ...doc(), plats: [...doc().plats, { points: [[x - 2.5, y], [x + 2.5, y]], motion: { ax: 0, ay: 1.5, period: 4, phase: 0 } }] });
    else if (place === 'platform-bounce') commitDoc({ ...doc(), plats: [...doc().plats, { points: [[x - 3, y], [x + 3, y]], bounce: 0.85 }] });
    else commitDoc({ ...doc(), ents: [...doc().ents, defaultEntity(place as EntityType, x, y)] });
  }
  /** Sandbox: a borracha também remove elementos e plataformas sob o cursor. */
  function eraseThings(x: number, y: number) {
    const tol = EDITOR.eraserPx / cam.ppm, cur = pend ?? doc();
    const ents = cur.ents.filter((e) => !entityHit(e, x, y, tol));
    const plats = cur.plats.filter((p) => !p.points.some((q, i) => {
      const r = p.points[Math.min(i + 1, p.points.length - 1)];
      const t = Math.max(0, Math.min(1, ((x - q[0]) * (r[0] - q[0]) + (y - q[1]) * (r[1] - q[1])) / (((r[0] - q[0]) ** 2 + (r[1] - q[1]) ** 2) || 1)));
      return Math.hypot(x - (q[0] + (r[0] - q[0]) * t), y - (q[1] + (r[1] - q[1]) * t)) < tol + 0.3;
    }));
    if (ents.length !== cur.ents.length || plats.length !== cur.plats.length) { pend = { ents, plats }; refreshSandboxLevel(); }
  }

  attachInput(app.canvas, {
    editing: () => mode === 'build',
    down: (x, y) => {
      const p = cam.toWorld(x, y, W(), H());
      if (sandbox && place) { placeAt(p.x, p.y); return; }
      if (sandbox && editor.tool === 'eraser') eraseThings(p.x, p.y);
      editor.down(x, y);
    },
    move: (x, y) => {
      if (sandbox && place) return;
      if (sandbox && editor.tool === 'eraser') { const p = cam.toWorld(x, y, W(), H()); eraseThings(p.x, p.y); }
      editor.move(x, y);
    },
    up: (x, y) => {
      if (sandbox && place) return;
      editor.up(x, y);
      if (pend) { const p = pend; pend = null; commitDoc({ ...doc(), ents: p.ents, plats: p.plats }); }
    },
    cancel: () => { editor.cancel(); if (pend) { pend = null; refreshSandboxLevel(); } },
    hover: (x, y) => editor.hover(x, y),
    pan: (dx, dy) => { if (mode === 'build') { cam.x -= dx / cam.ppm; cam.y += dy / cam.ppm; } },
    zoom: (f, sx, sy) => cam.zoomAt(f, sx, sy, W(), H()),
    runTap: () => boost(),
  });

  window.addEventListener('keydown', (e) => {
    if ((e.target as HTMLElement).tagName === 'INPUT') return;
    const ctrl = e.ctrlKey || e.metaKey;
    if (e.code === 'Space' && mode !== 'build') { e.preventDefault(); boost(); return; }
    if (e.code === 'KeyP' && mode === 'run' && sandbox) { hud_pause(); return; }
    if (e.code === 'KeyR' && !ctrl) startRun();
    else if (e.code === 'Enter') (mode === 'build' ? startRun() : edit());
    else if (e.code === 'Escape') { hud.hideLevels(); place = null; syncSandboxHud(); if (mode === 'build') editor.cancel(); else edit(); }
    else if (mode !== 'build') return;
    else if (ctrl && e.code === 'KeyZ') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
    else if (ctrl && e.code === 'KeyY') { e.preventDefault(); redo(); }
    else if (e.code === 'Delete' || e.code === 'Backspace') editor.removeSelected();
    else if (e.code === 'KeyG') { editor.grid = !editor.grid; refreshHud(); }
    else if (e.code === 'KeyP') togglePreview();
    else if (/^Digit[1-6]$/.test(e.code)) { place = null; editor.setTool(TOOLS[+e.code.slice(5) - 1]); syncSandboxHud(); rebuild(); }
  });
  const hud_pause = () => { paused = !paused; hud.setTimeControl(paused, timeScale); };

  let lastW = 0, lastH = 0;
  function onResize() {
    if (W() === lastW && H() === lastH) return;
    lastW = W(); lastH = H();
    bg.resize(W(), H());
  }

  /** Fase para "Jogar": a primeira da campanha ainda não completada (e desbloqueada). */
  const continueLevel = () => CAMPAIGN.find((l) => !completed(l.id) && isUnlocked(l, completed)) ?? CAMPAIGN[CAMPAIGN.length - 1];

  function worldCards(): WorldCard[] {
    const card = (title: string, tagline: string, theme: number, levels: LevelData[]): WorldCard => {
      const recs = levels.map((l) => loadRecord(l.id)?.stars ?? [false, false, false]);
      return {
        title, tagline, theme, total: levels.length * 3, stars: recs.flat().filter(Boolean).length,
        locked: !isUnlocked(levels[0], completed),
        levels: levels.map((l, i) => ({ id: l.id, label: levelLabel(l), stars: recs[i], current: false, locked: !isUnlocked(l, completed) })),
      };
    };
    return [...WORLDS.map((w) => card(`Mundo ${w.id} · ${w.name}`, w.tagline, w.id, CAMPAIGN.filter((l) => l.world === w.id))),
      card('Laboratório', 'Um elemento por fase, sempre aberto.', 0, LABS)];
  }

  const menu = new Menu({
    play: () => { closeMenu(); loadLevel(LEVELS.indexOf(continueLevel())); },
    sandbox: () => { closeMenu(); openSandbox(loadSlot(AUTOSAVE) ?? defaultSandbox()); },
    pickLevel: (id) => { closeMenu(); loadLevel(LEVELS.findIndex((l) => l.id === id)); },
    settings: (s) => applySettings(s),
    sound: () => { audio.unlock(); audio.play('ui'); },
  }, settings, worldCards);

  /** Abre o menu com uma corrida de demonstração (fase 1-3 com a solução de referência) ao fundo. */
  function openMenu() {
    demo = true;
    sandbox = false; place = null;
    level = LEVELS.find((l) => l.id === 'w1-3')!;
    resetRunState();
    best = null;
    history.reset({ strokes: (SOLUTIONS.get(level.id)?.strokes ?? []).map(parseStroke), ents: [], plats: [] });
    bg.setTheme(1);
    built = buildSetup(level, strokes());
    wv.setLevel(level, built.tracks.filter((t) => t.fixed));
    rebuild();
    cam.fit(level.bounds, W(), H());
    startRun();
    const c = continueLevel();
    menu.show(completed(CAMPAIGN[0].id) ? `Continuar: ${levelLabel(c)}` : 'Começar pelo Mundo 1');
  }
  function closeMenu() { demo = false; menu.hide(); }

  onResize();
  const advanced = new AdvancedPanel();
  applySettings(settings);
  openMenu();

  // debug/testes de navegador
  (window as any).__momentum = {
    app, cam,
    load: (s: StrokeJson[]) => commitDoc({ ...doc(), strokes: s.map(parseStroke) }),
    level: (id: string) => loadLevel(LEVELS.findIndex((l) => l.id === id)),
    sandbox: () => openSandbox(loadSlot(AUTOSAVE) ?? defaultSandbox()),
    start: () => startRun(),
    get state() { return (sim ?? idle).state; },
    get events() { return (sim ?? idle).events; },
    get strokes() { return doc().strokes; },
    get doc() { return doc(); },
    get prediction() { return pred; },
  };

  let clock = 0;
  app.ticker.add((tk) => {
    onResize();
    const dt = Math.min(tk.deltaMS / 1000, 0.25);
    clock += dt;
    if (sim) {
      const scale = (mode === 'replay' ? SPEEDS[speedIdx] : sandbox ? (paused ? 0 : timeScale) : 1) * dir.timeScale;
      // shortcut: sem interpolação entre passos de física; adicionar se houver tremor em telas >120 Hz
      acc += dt * scale;
      while (acc >= PHYS.dt) { sim.step(); ghost?.step(); acc -= PHYS.dt; }
      let landed = false;
      for (; seen < sim.events.length; seen++) {
        const ev = sim.events[seen];
        const sfx = SFX[ev.type];
        if (sfx && !demo) audio.play(sfx);
        burst(ev.type, ev.x, ev.y, sim.state);
        if (ev.type === 'land' || ev.type === 'perfect') landed = true;
        if (demo) { if (ev.type === 'win' || ev.type === 'fail') endTimer = 1.5; continue; }
        if (ev.type === 'perfect') hud.toast('Aterrissagem perfeita!', (ev.value ?? 0) >= 2 ? `Sequência ×${ev.value}` : '');
        else if (ev.type === 'jump' && (ev.value ?? 0) >= SCORE.bigJumpM) hud.toast('Salto incrível!', `${ev.value!.toFixed(1)} m`);
        else if (ev.type === 'loop') hud.toast('Loop!');
        else if (ev.type === 'invert') hud.toast('Gravidade invertida!');
        else if (ev.type === 'barrier') hud.toast('Barreira atravessada!');
        else if (ev.type === 'win' || ev.type === 'fail') finish();
      }
      if (endTimer >= 0) {
        endTimer -= dt;
        if (endTimer < 0 && pendingResult) { hud.hideToast(); hud.showResult(pendingResult); pendingResult = null; }
        if (endTimer < 0 && demo) startRun();
      }
      const st = sim.state;
      const speed = Math.hypot(st.vx, st.vy);
      const k = 1 - Math.exp(-dt * CAMERA.followLerp);
      cam.x += (st.x + st.vx * CAMERA.lookAhead - cam.x) * k;
      cam.y += (st.y + st.vy * CAMERA.lookAhead - cam.y) * k;
      dir = stepDirector(dir, {
        flying: st.mode === 'VOO', airTime: st.mode === 'VOO' ? st.t - flightT0(sim) : 0, speed, vy: st.vy,
        gForce: st.nPerM / PHYS.g, baseZoom: Math.max(buildCam.zoom, 1),
      }, dt, landed);
      if (mode === 'replay' || paused) dir.timeScale = 1;
      cam.zoom = dir.zoom;
      // contínuos: faíscas de atrito, partículas de velocidade, rastro de luz
      const q = QUALITY[settings.quality];
      if (st.status === 'running' && !paused) {
        if (st.mode === 'EM_PISTA' && speed > 14 && (st.nPerM / PHYS.g > 1.6 || Math.abs(st.at) > 6) && Math.random() < 0.6)
          fx.burst(st.x, st.y, 1, { colors: [COLORS.gold, COLORS.coral], speed: 4, angle: Math.atan2(-st.vy, -st.vx), spread: 1.2, life: 0.35, size: 0.12, gravity: 6 });
        if (speed > 20 && Math.random() < 0.5)
          fx.burst(st.x + (Math.random() - 0.5) * 6, st.y + (Math.random() - 0.2) * 4, 1, { colors: [COLORS.warmWhite], speed: speed * 0.3, angle: Math.atan2(-st.vy, -st.vx), spread: 0.05, life: 0.25, size: 0.08, drag: 0 });
      }
      fx.trailPush(st.x, st.y, q.trail && speed > 12 && st.status === 'running');
      wv.view.filters = q.distortion && speed > 18 && st.status === 'running' ? [distortion] : [];
      distortion.scale.set(Math.min(5, (speed - 18) * 0.4));
      dispSprite.x += dt * 40;
    } else if (dirty && (!live || clock - lastPredict > 0.15)) { // durante borracha/arrasto: no máx. ~7 previsões/s
      dirty = false;
      lastPredict = clock;
      pred = showPreview ? predict(built.setup) : null;
      wv.drawPreview(pred?.points ?? null, pred?.end.status === 'won');
      updateTutorial();
    }
    if (!sim) { wv.view.filters = []; fx.trailPush(0, 0, false); }
    const cur = sim ?? idle, st = cur.state;
    fx.update(dt, sim ? built.tracks : null, sim ? Math.min(1, Math.hypot(st.vx, st.vy) / 25) : 0);
    audio.engine(Math.hypot(st.vx, st.vy), !!sim && st.status === 'running' && !paused && !demo);
    advanced.update(st, PHYS.g, level.bounds.minY, clock);
    wv.drawVectors(settings.advanced && !demo && mode !== 'build' ? st : null);
    fpsAvg += (1 / Math.max(1e-3, tk.deltaMS / 1000) - fpsAvg) * 0.05;
    if (settings.fps) hud.setFps(fpsAvg);
    const speed = Math.hypot(st.vx, st.vy);
    wv.updateCar(st, PHYS.g);
    wv.updateGhost(ghost && ghost.state.status === 'running' ? ghost.state : null, PHYS.g);
    wv.setStarsCollected(st.stars);
    wv.animate(st.t, clock, (ti) => cur.solid(ti, st.t));
    wv.setSpeedGlow(sim ? speed : 0);
    cam.apply(wv.view, W(), H());
    const tl = cam.toWorld(0, 0, W(), H()), br = cam.toWorld(W(), H(), W(), H());
    wv.drawGrid(editor.grid && mode === 'build', { x0: tl.x, y0: br.y, x1: br.x, y1: tl.y }, EDITOR.gridSize);
    bg.update(cam.x * cam.ppm, cam.y * cam.ppm);
    hud.setStats({
      speedKmh: sim ? speed * 3.6 : 0, height: st.y, matLeft: level.material - materialOf(strokes()), matTotal: level.material,
      fuel: st.fuel, fuelTotal: level.fuel ?? 0, stars: st.stars.filter(Boolean).length, starsTotal: st.stars.length,
    });
  });

  if (playloop) {
    document.body.classList.add('in-playloop');
    // Desenha um quadro mesmo parado: o próximo jogo do feed já aparece pronto.
    const still = () => { if (!app.ticker.started) app.ticker.update(performance.now()); };
    playloop.onMuteChange((muted) => audio.setMuted(muted));
    playloop.onPause(() => { app.ticker.stop(); audio.setPaused(true); flushStore(); });
    playloop.onResume(() => { audio.setPaused(false); app.ticker.start(); });
    app.renderer.on('resize', () => setTimeout(still));
    app.ticker.update(performance.now());
    playloop.ready();
  }
}

boot();
