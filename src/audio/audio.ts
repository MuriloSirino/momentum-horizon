// Áudio 100% sintetizado (Web Audio API): motor, efeitos e música synthwave em loop.

export type Sfx =
  | 'click' | 'star' | 'boost' | 'booster' | 'whoosh' | 'land' | 'perfect' | 'win' | 'fail'
  | 'spring' | 'portal' | 'bounce' | 'crack' | 'invert' | 'loop' | 'barrier' | 'ui';

export const BPM = 104;
const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
// Progressão Am – F – C – G, um compasso (16 semicolcheias) cada
const CHORDS = [[57, 60, 64], [53, 57, 60], [60, 64, 67], [55, 59, 62]];
const BASS = [45, 41, 48, 43];

export interface Step { bass?: number; arp: number; kick: boolean; snare: boolean; hat: number } // hat: volume 0..1

/** Padrão do sequenciador (função pura do passo: determinística e testável). */
export function musicStep(step: number): Step {
  const bar = Math.floor(step / 16) % 4, s = step % 16, ch = CHORDS[bar];
  const arpIdx = [0, 1, 2, 1][s % 4] + (s >= 8 ? 3 : 0); // sobe e desce; 2ª metade uma oitava acima
  const arp = mtof(ch[arpIdx % 3] + 12 * Math.floor(arpIdx / 3) + 12);
  return {
    bass: [0, 3, 6, 8, 11, 14].includes(s) ? mtof(BASS[bar] - 12 + (s === 14 ? 12 : 0)) : undefined,
    arp,
    kick: s % 4 === 0,
    snare: s === 4 || s === 12,
    hat: s % 2 === 1 ? 0.35 : s % 4 === 2 ? 0.6 : 0,
  };
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private music!: GainNode;
  private sfx!: GainNode;
  private noise!: AudioBuffer;
  private eng: { osc: OscillatorNode; sub: OscillatorNode; filt: BiquadFilterNode; gain: GainNode } | null = null;
  private seqTimer = 0;
  private step = 0;
  private nextTime = 0;
  private musicWanted = false;
  private muted = false;
  private paused = false;
  private vol = { music: 0.5, sfx: 0.8 };

  /** O navegador só libera áudio após um gesto do usuário: chamado no primeiro toque/tecla. */
  unlock() {
    if (this.ctx) { this.applySilence(); return; }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    const master = ctx.createGain();
    const comp = ctx.createDynamicsCompressor();
    master.connect(comp).connect(ctx.destination);
    this.music = ctx.createGain(); this.music.connect(master);
    this.sfx = ctx.createGain(); this.sfx.connect(master);
    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    let seed = 7;
    for (let i = 0; i < d.length; i++) { seed = (seed * 16807) % 2147483647; d[i] = (seed / 2147483647) * 2 - 1; }
    this.setVolumes(this.vol.music, this.vol.sfx);
    if (this.musicWanted) this.startMusic();
    this.applySilence();
  }

  setMuted(muted: boolean) { this.muted = muted; this.applySilence(); }
  setPaused(paused: boolean) { this.paused = paused; this.applySilence(); }

  /** Mudo ou em pausa, o relógio do áudio para: nada toca nem se acumula. */
  private applySilence() {
    if (!this.ctx) return;
    if (this.muted || this.paused) void this.ctx.suspend();
    else if (this.ctx.state !== 'running') void this.ctx.resume();
  }

  setVolumes(music: number, sfx: number) {
    this.vol = { music, sfx };
    if (!this.ctx) return;
    this.music.gain.setTargetAtTime(music * 0.55, this.ctx.currentTime, 0.05);
    this.sfx.gain.setTargetAtTime(sfx, this.ctx.currentTime, 0.05);
  }

  // ---------- blocos ----------
  private tone(type: OscillatorType, f0: number, f1: number, t0: number, dur: number, gain: number, dest: AudioNode, filter?: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t0);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    let out: AudioNode = g;
    if (filter) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = filter; g.connect(f); out = f; }
    o.connect(g); out.connect(dest);
    o.start(t0); o.stop(t0 + dur + 0.05);
  }

  private noiseHit(type: BiquadFilterType, f0: number, f1: number, t0: number, dur: number, gain: number, dest: AudioNode) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = this.noise;
    f.type = type; f.Q.value = 1.2;
    f.frequency.setValueAtTime(f0, t0);
    if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f).connect(g).connect(dest);
    src.start(t0, Math.random() * 0.5); src.stop(t0 + dur + 0.05);
  }

  // ---------- efeitos ----------
  play(s: Sfx) {
    const ctx = this.ctx;
    if (!ctx || this.vol.sfx <= 0 || this.muted || this.paused) return;
    const t = ctx.currentTime, d = this.sfx;
    switch (s) {
      case 'click': this.tone('square', 1200, 900, t, 0.04, 0.05, d, 3000); break;
      case 'ui': this.tone('triangle', 660, 880, t, 0.07, 0.08, d); break;
      case 'star': this.tone('sine', 1046, 1046, t, 0.12, 0.2, d); this.tone('sine', 1568, 1568, t + 0.07, 0.22, 0.18, d); break;
      case 'boost': this.noiseHit('bandpass', 400, 2600, t, 0.35, 0.35, d); this.tone('sawtooth', 110, 260, t, 0.3, 0.08, d, 1800); break;
      case 'booster': this.noiseHit('bandpass', 800, 3000, t, 0.25, 0.25, d); break;
      case 'whoosh': this.noiseHit('bandpass', 300, 1400, t, 0.45, 0.18, d); break;
      case 'land': this.tone('sine', 110, 40, t, 0.2, 0.5, d); this.noiseHit('lowpass', 900, 200, t, 0.12, 0.25, d); break;
      case 'perfect': this.tone('sine', 110, 40, t, 0.2, 0.4, d); this.tone('triangle', 1318, 1318, t + 0.03, 0.3, 0.12, d); this.tone('triangle', 1760, 1760, t + 0.1, 0.3, 0.1, d); break;
      case 'win': [523, 659, 784, 1046].forEach((f, i) => this.tone('triangle', f, f, t + i * 0.09, 0.35, 0.16, d));
        [523, 659, 784].forEach((f) => this.tone('sawtooth', f, f, t + 0.4, 0.8, 0.05, d, 2200)); break;
      case 'fail': this.tone('sawtooth', 330, 70, t, 0.7, 0.14, d, 1200); this.noiseHit('lowpass', 1200, 100, t, 0.5, 0.3, d); break;
      case 'spring': this.tone('sine', 260, 980, t, 0.28, 0.25, d); break;
      case 'portal': [600, 900, 1200].forEach((f, i) => this.tone('sine', f, f * 1.5, t + i * 0.05, 0.4, 0.08, d)); break;
      case 'bounce': this.tone('sine', 180, 520, t, 0.18, 0.3, d); break;
      case 'crack': this.noiseHit('highpass', 3000, 3000, t, 0.05, 0.3, d); this.noiseHit('highpass', 2500, 2500, t + 0.08, 0.05, 0.25, d); break;
      case 'invert': this.tone('sine', 900, 300, t, 0.35, 0.12, d); this.tone('sine', 300, 900, t, 0.35, 0.12, d); break;
      case 'loop': [660, 880, 1100].forEach((f, i) => this.tone('triangle', f, f, t + i * 0.06, 0.2, 0.1, d)); break;
      case 'barrier': this.tone('sawtooth', 120, 240, t, 0.25, 0.08, d, 1500); break;
    }
  }

  /** Motor: altura proporcional à velocidade. */
  engine(speed: number, on: boolean) {
    const ctx = this.ctx;
    if (!ctx) return;
    if (!this.eng) {
      const osc = ctx.createOscillator(), sub = ctx.createOscillator(), filt = ctx.createBiquadFilter(), gain = ctx.createGain();
      osc.type = 'sawtooth'; sub.type = 'square';
      filt.type = 'lowpass'; filt.Q.value = 3;
      gain.gain.value = 0;
      osc.connect(filt); sub.connect(filt); filt.connect(gain).connect(this.sfx);
      osc.start(); sub.start();
      this.eng = { osc, sub, filt, gain };
    }
    const t = ctx.currentTime, e = this.eng;
    e.osc.frequency.setTargetAtTime(45 + speed * 4.5, t, 0.05);
    e.sub.frequency.setTargetAtTime((45 + speed * 4.5) / 2, t, 0.05);
    e.filt.frequency.setTargetAtTime(250 + speed * 45, t, 0.05);
    e.gain.gain.setTargetAtTime(on ? 0.035 + Math.min(0.06, speed * 0.002) : 0, t, 0.08);
  }

  // ---------- música ----------
  musicOn(on: boolean) {
    this.musicWanted = on;
    if (!this.ctx) return;
    if (on) this.startMusic(); else { clearInterval(this.seqTimer); this.seqTimer = 0; }
  }

  private startMusic() {
    if (this.seqTimer || !this.ctx) return;
    this.nextTime = this.ctx.currentTime + 0.1;
    this.seqTimer = window.setInterval(() => this.schedule(), 25);
  }

  /** Agenda as notas com antecedência (sequenciador com lookahead): não depende do ritmo dos quadros. */
  private schedule() {
    const ctx = this.ctx!, m = this.music, dt = 60 / BPM / 4;
    while (this.nextTime < ctx.currentTime + 0.12) {
      const st = musicStep(this.step), t = this.nextTime;
      if (st.bass) this.tone('sawtooth', st.bass, st.bass, t, dt * 1.8, 0.22, m, 420);
      this.tone('square', st.arp, st.arp, t, dt * 0.9, 0.05, m, 2600);
      if (st.kick) this.tone('sine', 130, 42, t, 0.16, 0.8, m);
      if (st.snare) { this.noiseHit('bandpass', 1800, 1500, t, 0.16, 0.35, m); this.tone('triangle', 190, 160, t, 0.08, 0.15, m); }
      if (st.hat) this.noiseHit('highpass', 7500, 7500, t, 0.035, 0.12 * st.hat, m);
      this.step++;
      this.nextTime += dt;
    }
  }
}
