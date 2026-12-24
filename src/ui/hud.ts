import type { Tool } from '../editor/tools';
import type { EntityType } from '../entities/entities';
import { SANDBOX_LIMITS, type SandboxData } from '../sandbox/sandbox';

export interface HudActions {
  tool(t: Tool): void;
  undo(): void; redo(): void; remove(): void;
  toggleGrid(): void; togglePreview(): void;
  start(): void; edit(): void; restart(): void;
  replay(): void; replaySpeed(): void; boost(): void;
  levels(): void; pickLevel(id: string): void; next(): void; sandbox(): void; menu(): void;
  // Sandbox
  sbParam(key: 'g' | 'rollingFriction' | 'airDrag' | 'startV' | 'fuel', v: number): void;
  sbMaterial(infinite: boolean, v: number): void;
  sbPlace(type: PlaceType | null): void;
  sbSave(name: string): void; sbLoad(name: string): void; sbDelete(name: string): void;
  sbExport(): void; sbImport(file: File): void; sbClear(): void;
  timeScale(x: number): void; pause(): void;
}

export type PlaceType = EntityType | 'platform-moving' | 'platform-bounce';

export interface ResultView {
  won: boolean; title: string; sub?: string; stars: boolean[]; score: number;
  bonuses: { label: string; points: number }[]; record: boolean; hasNext: boolean;
}

export interface LevelCard { id: string; label: string; stars: boolean[]; current: boolean; locked: boolean }

const ico = (d: string) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const ICONS: Record<Tool | 'grid' | 'preview', string> = {
  pen: ico('<path d="M3 20c4-1 5-6 9-8s5-6 9-9"/>'),
  line: ico('<path d="M4 19 20 5"/><circle cx="4" cy="19" r="1.5"/><circle cx="20" cy="5" r="1.5"/>'),
  arc: ico('<path d="M3 18a10 10 0 0 1 18 0"/>'),
  loop: ico('<path d="M2 20h7c4 0 6-3 6-7a4 4 0 1 0-8 0c0 4 2 7 6 7h9"/>'),
  eraser: ico('<path d="m7 21-4-4L14 6l6 6-9 9z"/><path d="M7 21h13"/>'),
  select: ico('<path d="M5 3l12 7-6 1.5L8 18z"/>'),
  grid: ico('<path d="M4 4h16v16H4zM4 10h16M4 15h16M10 4v16M15 4v16"/>'),
  preview: ico('<path d="M3 18c3-8 6-11 9-11s5 3 9 11" stroke-dasharray="2 3"/>'),
};
const TOOL_NAMES: Record<Tool, string> = { pen: 'Caneta (1)', line: 'Linha (2)', arc: 'Arco (3)', loop: 'Loop (4)', eraser: 'Borracha (5)', select: 'Seleção (6)' };
const PALETTE: [PlaceType, string][] = [
  ['booster', 'Booster'], ['brake', 'Freio'], ['spring', 'Mola'], ['magnet', 'Ímã'], ['portal', 'Portal'], ['wind', 'Vento'],
  ['lowgrav', 'Grav. baixa'], ['inverter', 'Inversor'], ['spikes', 'Espinhos'], ['wall', 'Parede'], ['laser', 'Laser'], ['door', 'Porta'],
  ['saw', 'Serra'], ['barrier', 'Barreira'], ['platform-moving', 'Plat. móvel'], ['platform-bounce', 'Plat. elástica'],
];
const starSvg = (on: boolean) => `<svg viewBox="0 0 24 24" class="star ${on ? 'on' : ''}"><path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.5 1.3 6.6L12 17.2l-5.9 3.3 1.3-6.6L2.5 9.4l6.6-.8z"/></svg>`;
const lockSvg = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';

/** HUD em HTML (glassmorphism) sobre o canvas. */
export class Hud {
  private el = document.createElement('div');
  private toastTimer = 0;
  private introTimer = 0;
  private cache = new Map<string, string>();
  private pulsing: string | null = null;
  private q = <T extends HTMLElement = HTMLElement>(s: string) => this.el.querySelector(s) as T;

  constructor(private a: HudActions) {
    this.el.id = 'hud';
    const L = SANDBOX_LIMITS;
    const slider = (key: string, label: string, lo: number, hi: number, step: number) =>
      `<label class="sl"><span>${label} <b data-sv="${key}"></b></span><input type="range" data-sb="${key}" min="${lo}" max="${hi}" step="${step}"></label>`;
    this.el.innerHTML = `
      <div class="panel top-left">
        <button class="logo" data-a="menu" title="Menu principal">MOMENTUM<small>HORIZON</small></button>
        <button class="lvl" data-a="levels" title="Escolher fase"></button>
      </div>
      <div class="panel top-right">
        <div class="stat stars-stat"><b data-v="stars">0/0</b><span>estrelas</span></div>
        <div class="stat speed"><b data-v="speed">0</b><span>km/h</span></div>
        <div class="stat"><b data-v="height">0</b><span>altura m</span></div>
        <div class="stat mat"><b data-v="mat">0</b><span>material m</span><div class="bar"><i data-v="matbar"></i></div></div>
        <div class="stat fuel"><b data-v="fuel">0</b><span>impulso</span><div class="bar"><i data-v="fuelbar"></i></div></div>
      </div>
      <div class="panel rail">
        ${(Object.keys(TOOL_NAMES) as Tool[]).map((t) => `<button class="icon" data-tool="${t}" title="${TOOL_NAMES[t]}">${ICONS[t]}</button>`).join('')}
        <hr/>
        <button class="icon" data-a="toggleGrid" title="Grade com snap (G)">${ICONS.grid}</button>
        <button class="icon" data-a="togglePreview" title="Previsão de trajetória (P)">${ICONS.preview}</button>
      </div>
      <div class="panel hint"></div>
      <div id="toast"></div>
      <div class="panel sbpanel sandbox-only build-only">
        <button class="sbtoggle" data-a="sbCollapse">Sandbox ▾</button>
        <div class="sbbody">
          <h4>Física</h4>
          ${slider('g', 'Gravidade', L.g[0], L.g[1], 0.1)}
          ${slider('rollingFriction', 'Atrito', L.rollingFriction[0], L.rollingFriction[1], 0.001)}
          ${slider('airDrag', 'Resistência do ar', L.airDrag[0], L.airDrag[1], 0.0001)}
          ${slider('startV', 'Velocidade inicial', L.startV[0], L.startV[1], 0.5)}
          ${slider('fuel', 'Impulso (Espaço / toque)', L.fuel[0], L.fuel[1], 0.3)}
          <h4>Material</h4>
          <div class="row"><label><input type="checkbox" data-sbm="inf"> Infinito</label><input type="number" data-sbm="val" min="${L.material[0]}" max="${L.material[1]}" step="5"> m</div>
          <h4>Elementos <small>toque no cenário para colocar; a borracha remove</small></h4>
          <div class="palette">${PALETTE.map(([t, n]) => `<button data-place="${t}">${n}</button>`).join('')}</div>
          <h4>Arquivo</h4>
          <div class="row"><input type="text" data-sbname placeholder="nome da construção" maxlength="40"><button data-a="sbSaveBtn">Salvar</button></div>
          <ul class="slots"></ul>
          <div class="row"><button data-a="sbExport">Exportar JSON</button><button data-a="sbImportBtn">Importar JSON</button><button data-a="sbClear">Limpar tudo</button></div>
          <input type="file" accept=".json,application/json" data-sbfile hidden>
        </div>
      </div>
      <div class="panel toolbar build-only">
        <button data-a="undo" title="Desfazer (Ctrl+Z)">Desfazer</button>
        <button data-a="redo" title="Refazer (Ctrl+Y)">Refazer</button>
        <button data-a="remove" class="sel-only" title="Remover selecionada (Delete)">Remover</button>
        <button data-a="start" class="primary" title="Iniciar (Enter)">Iniciar</button>
        <button data-a="replay" title="Assistir a última tentativa">Replay</button>
      </div>
      <div class="panel toolbar run-only">
        <button data-a="edit" title="Voltar a editar (Enter / Esc)">Editar</button>
        <button data-a="restart" title="Reiniciar tentativa (R)">Reiniciar</button>
        <button data-a="replaySpeed" class="replay-only" title="Velocidade do replay">1×</button>
        <span class="tc sandbox-only">
          <button data-a="pause" title="Pausar / continuar">⏸</button>
          ${[0.25, 0.5, 1, 2].map((x) => `<button data-ts="${x}">${x}×</button>`).join('')}
        </span>
      </div>
      <button class="boost run-only" data-a="boost" title="Impulso (Espaço ou toque)"><span>IMPULSO</span></button>
      <div class="tag replay-only">REPLAY</div>
      <div class="fps hidden"></div>
      <div class="vignette"></div>
      <div class="intro hidden"><small></small><h1></h1><p></p></div>
      <div class="fade"></div>
      <div class="overlay result hidden"><div class="card"></div></div>
      <div class="overlay levels hidden"><div class="card"></div></div>`;
    const extra: Record<string, () => void> = {
      sbCollapse: () => this.el.classList.toggle('sb-collapsed'),
      sbSaveBtn: () => { const n = (this.q<HTMLInputElement>('[data-sbname]').value || '').trim(); if (n) a.sbSave(n); else this.toast('Dê um nome à construção'); },
      sbImportBtn: () => this.q<HTMLInputElement>('[data-sbfile]').click(),
    };
    this.el.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null;
      if (!b) return;
      b.blur();
      if (b.dataset.tool) a.tool(b.dataset.tool as Tool);
      else if (b.dataset.level) a.pickLevel(b.dataset.level);
      else if (b.dataset.place) a.sbPlace(b.classList.contains('active') ? null : (b.dataset.place as PlaceType));
      else if (b.dataset.ts) a.timeScale(+b.dataset.ts);
      else if (b.dataset.slotLoad) a.sbLoad(b.dataset.slotLoad);
      else if (b.dataset.slotDel) a.sbDelete(b.dataset.slotDel);
      else if (b.dataset.a && extra[b.dataset.a]) extra[b.dataset.a]();
      else if (b.dataset.a) (a as unknown as Record<string, () => void>)[b.dataset.a]();
    });
    for (const inp of this.el.querySelectorAll<HTMLInputElement>('[data-sb]'))
      inp.addEventListener('input', () => { a.sbParam(inp.dataset.sb as 'g', +inp.value); this.q(`[data-sv=${inp.dataset.sb}]`).textContent = fmt(inp.dataset.sb!, +inp.value); });
    const inf = this.q<HTMLInputElement>('[data-sbm=inf]'), val = this.q<HTMLInputElement>('[data-sbm=val]');
    const mat = () => { val.disabled = inf.checked; a.sbMaterial(inf.checked, +val.value || 100); };
    inf.addEventListener('change', mat); val.addEventListener('change', mat);
    this.q<HTMLInputElement>('[data-sbfile]').addEventListener('change', (e) => {
      const f = (e.target as HTMLInputElement).files?.[0];
      if (f) a.sbImport(f);
      (e.target as HTMLInputElement).value = '';
    });
    this.q('.overlay.levels').addEventListener('click', (e) => { if (e.target === e.currentTarget) this.hideLevels(); });
    this.q('.intro').addEventListener('click', () => this.q('.intro').classList.add('hidden'));
    document.body.appendChild(this.el);
  }

  setLevel(label: string, hint: string | undefined, fuel: number, sandbox: boolean) {
    this.q('.lvl').textContent = label + ' ▾';
    this.q('.hint').textContent = hint ?? '';
    this.el.classList.toggle('has-fuel', fuel > 0);
    this.el.classList.toggle('sandbox', sandbox);
  }

  setMode(mode: 'build' | 'run' | 'replay', s: { canUndo: boolean; canRedo: boolean; selection: boolean; canReplay: boolean; tool: Tool | null; grid: boolean; preview: boolean }) {
    this.el.dataset.mode = mode;
    (this.q('[data-a=undo]') as HTMLButtonElement).disabled = !s.canUndo;
    (this.q('[data-a=redo]') as HTMLButtonElement).disabled = !s.canRedo;
    (this.q('[data-a=replay]') as HTMLButtonElement).disabled = !s.canReplay;
    this.el.classList.toggle('has-sel', s.selection);
    for (const b of this.el.querySelectorAll<HTMLButtonElement>('[data-tool]')) b.classList.toggle('active', b.dataset.tool === s.tool);
    this.q('[data-a=toggleGrid]').classList.toggle('active', s.grid);
    this.q('[data-a=togglePreview]').classList.toggle('active', s.preview);
    this.q('.hint').classList.toggle('hidden', mode !== 'build' || !this.q('.hint').textContent);
  }

  /** Escreve no DOM só quando o valor muda (evita trabalho de layout a cada quadro). */
  private put(sel: string, v: string, style = false) {
    const k = sel + (style ? ':w' : '');
    if (this.cache.get(k) === v) return;
    this.cache.set(k, v);
    if (style) this.q(sel).style.width = v; else this.q(sel).textContent = v;
  }

  setStats(o: { speedKmh: number; height: number; matLeft: number; matTotal: number; fuel: number; fuelTotal: number; stars: number; starsTotal: number }) {
    const inf = !Number.isFinite(o.matTotal);
    this.put('[data-v=speed]', String(Math.round(o.speedKmh)));
    this.put('[data-v=height]', o.height.toFixed(1));
    this.put('[data-v=mat]', inf ? '∞' : o.matLeft.toFixed(0));
    this.put('[data-v=matbar]', inf ? '100%' : `${Math.max(0, (o.matLeft / o.matTotal) * 100).toFixed(1)}%`, true);
    this.put('[data-v=fuel]', o.fuel.toFixed(1) + 's');
    this.put('[data-v=fuelbar]', `${o.fuelTotal > 0 ? ((o.fuel / o.fuelTotal) * 100).toFixed(1) : 0}%`, true);
    this.put('[data-v=stars]', `${o.stars}/${o.starsTotal}`);
    this.q('.boost').classList.toggle('empty', o.fuel < 0.3 - 1e-9);
  }

  /** Dica da fase ou passo do tutorial; `target` pulsa para mostrar onde tocar. */
  setHint(text: string | undefined, target?: string) {
    this.q('.hint').textContent = text ?? '';
    this.q('.hint').classList.toggle('tutorial', !!target);
    if (this.pulsing) this.el.querySelector(this.pulsing)?.classList.remove('pulse');
    this.pulsing = target ?? null;
    if (target) this.el.querySelector(target)?.classList.add('pulse');
  }

  setFps(v: number | null) {
    const f = this.q('.fps');
    f.classList.toggle('hidden', v === null);
    if (v !== null) this.put('.fps', `${Math.round(v)} fps`);
  }

  setReplaySpeed(x: number) { this.q('[data-a=replaySpeed]').textContent = `${x}×`; }

  setTimeControl(paused: boolean, scale: number) {
    this.q('[data-a=pause]').textContent = paused ? '▶' : '⏸';
    for (const b of this.el.querySelectorAll<HTMLButtonElement>('[data-ts]')) b.classList.toggle('active', +b.dataset.ts! === scale);
  }

  /** Sincroniza os controles do Sandbox com a construção. */
  setSandbox(d: SandboxData, place: PlaceType | null, slots: string[]) {
    for (const k of ['g', 'rollingFriction', 'airDrag', 'startV', 'fuel'] as const) {
      const v = k === 'startV' ? d.startV : k === 'fuel' ? d.fuel : d.params[k];
      this.q<HTMLInputElement>(`[data-sb=${k}]`).value = String(v);
      this.q(`[data-sv=${k}]`).textContent = fmt(k, v);
    }
    const inf = this.q<HTMLInputElement>('[data-sbm=inf]'), val = this.q<HTMLInputElement>('[data-sbm=val]');
    inf.checked = d.material === null; val.disabled = inf.checked; val.value = String(d.material ?? 150);
    for (const b of this.el.querySelectorAll<HTMLButtonElement>('[data-place]')) b.classList.toggle('active', b.dataset.place === place);
    const ul = this.q('.slots');
    ul.innerHTML = slots.length ? '' : '<li class="empty">Nenhuma construção salva.</li>';
    for (const n of slots) {
      const li = document.createElement('li');
      li.innerHTML = '<span></span><button data-slot-load>Carregar</button><button data-slot-del title="Apagar">✕</button>';
      li.children[0].textContent = n;
      (li.children[1] as HTMLElement).dataset.slotLoad = n;
      (li.children[2] as HTMLElement).dataset.slotDel = n;
      ul.appendChild(li);
    }
  }

  toast(title: string, sub = '', ms = 1600) {
    const t = this.q('#toast');
    t.textContent = title;
    if (sub) { const s = document.createElement('small'); s.textContent = sub; t.appendChild(s); }
    t.classList.add('show');
    clearTimeout(this.toastTimer);
    if (ms > 0) this.toastTimer = window.setTimeout(() => t.classList.remove('show'), ms);
  }
  hideToast() { clearTimeout(this.toastTimer); this.q('#toast').classList.remove('show'); }

  /** Introdução da fase (com fade de transição). */
  intro(kicker: string, title: string, sub: string) {
    const f = this.q('.fade');
    f.classList.add('on');
    window.setTimeout(() => f.classList.remove('on'), 40); // timer, não rAF: rAF para em abas ocultas
    const i = this.q('.intro');
    i.querySelector('small')!.textContent = kicker;
    i.querySelector('h1')!.textContent = title;
    i.querySelector('p')!.textContent = sub;
    i.classList.remove('hidden');
    clearTimeout(this.introTimer);
    this.introTimer = window.setTimeout(() => i.classList.add('hidden'), 2200);
  }

  showResult(r: ResultView) {
    const card = this.q('.overlay.result .card');
    card.className = 'card ' + (r.won ? 'won' : 'lost');
    card.innerHTML = `
      <h2></h2><p class="sub"></p>
      ${r.won ? `<div class="stars-row">${r.stars.map((s, i) => `<span style="animation-delay:${150 + i * 180}ms">${starSvg(s)}</span>`).join('')}</div>
      <div class="goals"><span>Completar</span><span>Todas as estrelas</span><span>Material ≤ meta</span></div>
      <div class="score">${r.score.toLocaleString('pt-BR')}<small>pontos</small></div>
      ${r.record ? '<div class="record">Novo recorde!</div>' : ''}
      <ul class="bonuses"></ul>` : ''}
      <div class="actions">
        ${r.won && r.hasNext ? '<button class="primary" data-a="next">Próxima fase</button>' : `<button class="primary" data-a="restart">${r.won ? 'Correr de novo' : 'Tentar de novo'}</button>`}
        <button data-a="replay">Replay</button>
        <button data-a="edit">Editar</button>
      </div>`;
    card.querySelector('h2')!.textContent = r.title;
    card.querySelector('.sub')!.textContent = r.sub ?? '';
    const ul = card.querySelector('.bonuses');
    if (ul) for (const b of r.bonuses) { const li = document.createElement('li'); li.innerHTML = '<span></span><b></b>'; li.children[0].textContent = b.label; li.children[1].textContent = '+' + b.points; ul.appendChild(li); }
    this.q('.overlay.result').classList.remove('hidden');
  }
  hideResult() { this.q('.overlay.result').classList.add('hidden'); }

  showLevels(groups: { title: string; subtitle: string; levels: LevelCard[] }[]) {
    const card = this.q('.overlay.levels .card');
    card.innerHTML = '<h2>Fases</h2><button class="primary sbbtn" data-a="sandbox">Sandbox · construção livre</button>' + groups.map(() => `
      <h3></h3><p class="wsub"></p><div class="grid"></div>`).join('');
    const h3s = card.querySelectorAll('h3'), subs = card.querySelectorAll('.wsub'), grids = card.querySelectorAll('.grid');
    groups.forEach((g, gi) => {
      h3s[gi].textContent = g.title;
      subs[gi].textContent = g.subtitle;
      for (const l of g.levels) {
        const b = document.createElement('button');
        b.className = `lv ${l.current ? 'current' : ''} ${l.locked ? 'locked' : ''}`;
        b.disabled = l.locked;
        if (!l.locked) b.dataset.level = l.id;
        b.innerHTML = `<span class="name"></span><span class="mini">${l.locked ? lockSvg : l.stars.map(starSvg).join('')}</span>`;
        b.children[0].textContent = l.label;
        grids[gi].appendChild(b);
      }
    });
    this.q('.overlay.levels').classList.remove('hidden');
  }
  hideLevels() { this.q('.overlay.levels').classList.add('hidden'); }
}

function fmt(k: string, v: number) {
  if (k === 'g') return `${v.toFixed(1)} m/s²`;
  if (k === 'startV') return `${(v * 3.6).toFixed(0)} km/h`;
  if (k === 'fuel') return v > 0 ? `${v.toFixed(1)} s (${Math.floor(v / 0.3 + 1e-9)} toques)` : 'desligado';
  if (k === 'airDrag') return v.toFixed(4);
  return v.toFixed(3);
}
