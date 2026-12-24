import type { Settings, Quality } from '../settings';
import type { LevelCard } from './hud';

export interface MenuActions {
  play(): void;
  sandbox(): void;
  pickLevel(id: string): void;
  settings(s: Settings): void;
  sound(): void; // clique de interface
}

export interface WorldCard { title: string; tagline: string; stars: number; total: number; locked: boolean; theme: number; levels: LevelCard[] }

const LOCK = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
const starSvg = (on: boolean) => `<svg viewBox="0 0 24 24" class="star ${on ? 'on' : ''}"><path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.5 1.3 6.6L12 17.2l-5.9 3.3 1.3-6.6L2.5 9.4l6.6-.8z"/></svg>`;

/** Menu principal e telas de mundo, configurações e créditos (HTML sobre o cenário). */
export class Menu {
  private el = document.createElement('div');
  private q = <T extends HTMLElement = HTMLElement>(s: string) => this.el.querySelector(s) as T;
  private s: Settings;

  constructor(private a: MenuActions, settings: Settings, private worlds: () => WorldCard[]) {
    this.s = { ...settings };
    this.el.id = 'menu';
    this.el.innerHTML = `
      <section class="screen main">
        <div class="biglogo"><div class="m">MOMENTUM</div><div class="h">HORIZON</div></div>
        <nav>
          <button class="primary" data-m="play">Jogar<small class="cont"></small></button>
          <button data-m="worlds">Selecionar mundo</button>
          <button data-m="sandbox">Sandbox</button>
          <button data-m="settings">Configurações</button>
          <button class="tertiary" data-m="credits">Créditos</button>
        </nav>
      </section>
      <section class="screen worlds hidden">
        <h2>Selecionar mundo</h2>
        <div class="wgrid"></div>
        <button class="tertiary" data-m="back">Voltar</button>
      </section>
      <section class="screen settings hidden">
        <h2>Configurações</h2>
        <label class="sl"><span>Música <b data-o="music"></b></span><input type="range" min="0" max="1" step="0.05" data-set="music"></label>
        <label class="sl"><span>Efeitos <b data-o="sfx"></b></span><input type="range" min="0" max="1" step="0.05" data-set="sfx"></label>
        <div class="qual"><span>Qualidade gráfica</span>
          <div class="seg">${(['high', 'medium', 'low'] as Quality[]).map((q) => `<button data-q="${q}">${{ high: 'Alta', medium: 'Média', low: 'Baixa' }[q]}</button>`).join('')}</div>
          <small>Bloom e distorção só em média e alta; menos partículas na baixa.</small>
        </div>
        <label class="tg"><input type="checkbox" data-set="grid"> Grade com snap ligada ao construir</label>
        <label class="tg"><input type="checkbox" data-set="advanced"> Painel avançado de física</label>
        <label class="tg"><input type="checkbox" data-set="fps"> Mostrar quadros por segundo</label>
        <button class="tertiary" data-m="back">Voltar</button>
      </section>
      <section class="screen credits hidden">
        <h2>Créditos</h2>
        <p><b>Momentum · Horizon</b>: puzzle de física 2D num universo synthwave.</p>
        <p>Gráficos vetoriais e procedurais, áudio sintetizado em tempo real e física própria em trilhos. Nenhuma imagem ou som externo.</p>
        <p>Feito com TypeScript, Vite, PixiJS, Vitest e Web Audio API. Fonte Orbitron (SIL Open Font License) via @fontsource.</p>
        <button class="tertiary" data-m="back">Voltar</button>
      </section>`;
    this.el.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null;
      if (!b || b.disabled) return;
      b.blur();
      a.sound();
      const m = b.dataset.m;
      if (m === 'play') a.play();
      else if (m === 'sandbox') a.sandbox();
      else if (m === 'worlds') this.screen('worlds');
      else if (m === 'settings') this.screen('settings');
      else if (m === 'credits') this.screen('credits');
      else if (m === 'back') this.screen('main');
      else if (b.dataset.level) a.pickLevel(b.dataset.level);
      else if (b.dataset.q) { this.s.quality = b.dataset.q as Quality; this.sync(); a.settings({ ...this.s }); }
    });
    for (const inp of this.el.querySelectorAll<HTMLInputElement>('[data-set]')) {
      inp.addEventListener(inp.type === 'range' ? 'input' : 'change', () => {
        const k = inp.dataset.set as keyof Settings;
        (this.s as unknown as Record<string, unknown>)[k] = inp.type === 'range' ? +inp.value : inp.checked;
        this.sync();
        a.settings({ ...this.s });
      });
    }
    this.sync();
    document.body.appendChild(this.el);
  }

  get open() { return !this.el.classList.contains('hidden'); }

  show(continueLabel: string) {
    this.q('.cont').textContent = continueLabel;
    this.screen('main');
    this.el.classList.remove('hidden');
    document.body.classList.add('menu-open');
  }
  hide() { this.el.classList.add('hidden'); document.body.classList.remove('menu-open'); }

  private screen(name: string) {
    for (const s of this.el.querySelectorAll('.screen')) s.classList.toggle('hidden', !s.classList.contains(name));
    if (name === 'worlds') this.renderWorlds();
  }

  private renderWorlds() {
    const grid = this.q('.wgrid');
    grid.innerHTML = '';
    for (const w of this.worlds()) {
      const card = document.createElement('div');
      card.className = `wcard theme${w.theme} ${w.locked ? 'locked' : ''}`;
      card.innerHTML = `<h3></h3><p></p><div class="wst">${starSvg(true)}<span></span></div><div class="wlv"></div>`;
      card.querySelector('h3')!.textContent = w.title;
      card.querySelector('p')!.textContent = w.tagline;
      card.querySelector('.wst span')!.textContent = `${w.stars}/${w.total}`;
      const lv = card.querySelector('.wlv')!;
      for (const l of w.levels) {
        const b = document.createElement('button');
        b.className = `lv ${l.locked ? 'locked' : ''}`;
        b.disabled = l.locked;
        if (!l.locked) b.dataset.level = l.id;
        b.innerHTML = `<span class="name"></span><span class="mini">${l.locked ? LOCK : l.stars.map(starSvg).join('')}</span>`;
        b.children[0].textContent = l.label;
        lv.appendChild(b);
      }
      grid.appendChild(card);
    }
  }

  private sync() {
    const s = this.s;
    this.q<HTMLInputElement>('[data-set=music]').value = String(s.music);
    this.q<HTMLInputElement>('[data-set=sfx]').value = String(s.sfx);
    this.q('[data-o=music]').textContent = `${Math.round(s.music * 100)}%`;
    this.q('[data-o=sfx]').textContent = `${Math.round(s.sfx * 100)}%`;
    for (const k of ['grid', 'advanced', 'fps'] as const) this.q<HTMLInputElement>(`[data-set=${k}]`).checked = s[k];
    for (const b of this.el.querySelectorAll<HTMLButtonElement>('[data-q]')) b.classList.toggle('active', b.dataset.q === s.quality);
  }
}
