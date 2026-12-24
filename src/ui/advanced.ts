import type { CarState } from '../physics/sim';

/**
 * Painel avançado de física: energia (rosa = potencial, ciano = cinética), velocímetro, aceleração, força G,
 * contato com a pista, gráfico de altura e gráfico de velocidade no percurso.
 */
export class AdvancedPanel {
  private el = document.createElement('div');
  private hist: { x: number; y: number; v: number }[] = [];
  private last = 0;
  private q = <T extends HTMLElement = HTMLElement>(s: string) => this.el.querySelector(s) as T;

  constructor() {
    this.el.className = 'panel advanced hidden';
    this.el.innerHTML = `
      <div class="arow"><div class="big"><b data-a="v">0</b><span>km/h</span></div>
        <div class="kv"><span>aceleração</span><b data-a="a">0</b></div>
        <div class="kv"><span>G</span><b data-a="g">0</b></div>
        <div class="kv"><span>contato</span><i class="dot" data-a="c"></i></div></div>
      <div class="ebar"><i class="pot"></i><i class="kin"></i></div>
      <div class="elab"><span>potencial</span><span>cinética</span></div>
      <canvas width="240" height="54" data-g="h"></canvas><div class="clab">altura no percurso</div>
      <canvas width="240" height="54" data-g="v"></canvas><div class="clab">velocidade no percurso</div>`;
    document.getElementById('hud')!.appendChild(this.el);
  }

  setVisible(on: boolean) { this.el.classList.toggle('hidden', !on); }
  reset() { this.hist = []; }

  /** Chamado a cada quadro; o DOM e os gráficos atualizam a ~15 Hz. */
  update(st: CarState, g: number, minY: number, now: number) {
    if (this.el.classList.contains('hidden')) return;
    const speed = Math.hypot(st.vx, st.vy);
    const h = this.hist, prev = h[h.length - 1];
    if (!prev || Math.hypot(st.x - prev.x, st.y - prev.y) > 0.4) { h.push({ x: st.x, y: st.y, v: speed }); if (h.length > 400) h.shift(); }
    if (now - this.last < 1 / 15) return;
    this.last = now;
    this.q('[data-a=v]').textContent = String(Math.round(speed * 3.6));
    this.q('[data-a=a]').textContent = `${st.at.toFixed(1)} m/s²`;
    this.q('[data-a=g]').textContent = st.mode === 'EM_PISTA' ? (st.nPerM / g).toFixed(2) : '0.00';
    this.q('[data-a=c]').classList.toggle('on', st.mode === 'EM_PISTA');
    const pot = Math.max(0, g * (st.y - minY)), kin = 0.5 * speed * speed, tot = pot + kin || 1;
    this.q('.pot').style.width = `${(pot / tot) * 100}%`;
    this.q('.kin').style.width = `${(kin / tot) * 100}%`;
    this.graph('h', h.map((p) => p.y), '#ff4fa3');
    this.graph('v', h.map((p) => p.v), '#4df3ff');
  }

  private graph(id: string, vals: number[], color: string) {
    const c = this.q<HTMLCanvasElement>(`[data-g=${id}]`), ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);
    if (vals.length < 2) return;
    let lo = Math.min(...vals), hi = Math.max(...vals);
    if (hi - lo < 1) hi = lo + 1;
    ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.beginPath();
    vals.forEach((v, i) => {
      const x = (i / (vals.length - 1)) * (c.width - 4) + 2, y = c.height - 4 - ((v - lo) / (hi - lo)) * (c.height - 8);
      if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    });
    ctx.stroke();
  }
}
