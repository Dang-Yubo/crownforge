// CrownForge Procedural Web Audio SFX Engine (Zero external audio files!)
// Synthesizes crisp, tactile tabletop card-game sound effects with persisted mute toggle.

const STORAGE_KEY = 'crownforge.sfx.muted.v1';

class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;

  constructor() {
    try {
      this.muted = globalThis.localStorage?.getItem(STORAGE_KEY) === '1';
    } catch {
      this.muted = false;
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(next: boolean): void {
    this.muted = next;
    try {
      globalThis.localStorage?.setItem(STORAGE_KEY, next ? '1' : '0');
    } catch {
      // ignore storage quota errors
    }
  }

  toggleMute(): boolean {
    this.setMuted(!this.muted);
    if (!this.muted) this.playAmberGain(0);
    return this.muted;
  }

  /** Lazily initializes/resumes AudioContext on user gesture. */
  unlock(): void {
    if (this.muted) return;
    const ac = this.ensureContext();
    if (ac && ac.state === 'suspended') {
      void ac.resume().catch(() => {});
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {});
      return this.ctx;
    }
    const Ctor = (globalThis as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext
      ?? (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    try {
      this.ctx = new Ctor();
      return this.ctx;
    } catch {
      return null;
    }
  }

  private tone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType,
    gainPeak: number,
    delay = 0,
  ): void {
    const ac = this.ensureContext();
    if (!ac) return;
    const now = ac.currentTime + delay;
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freqStart), now);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
    }
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(gainPeak, now + Math.min(0.02, duration * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(g);
    g.connect(ac.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  private noise(duration: number, filterFreq: number, q: number, gainPeak: number, delay = 0): void {
    const ac = this.ensureContext();
    if (!ac) return;
    const now = ac.currentTime + delay;
    const len = Math.max(1, Math.floor(ac.sampleRate * duration));
    const buf = ac.createBuffer(1, len, ac.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;

    const src = ac.createBufferSource();
    src.buffer = buf;

    const filt = ac.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.setValueAtTime(filterFreq, now);
    filt.Q.setValueAtTime(q, now);

    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(gainPeak, now + Math.min(0.015, duration * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(filt);
    filt.connect(g);
    g.connect(ac.destination);
    src.start(now);
    src.stop(now + duration + 0.02);
  }

  playCardSlam(): void {
    this.tone(135, 48, 0.16, 'triangle', 0.24);
    this.noise(0.08, 900, 1.2, 0.14);
  }

  playDraw(index = 0): void {
    this.noise(0.09, 2200 + index * 180, 1.8, 0.09, index * 0.06);
  }

  playAmberGain(step = 0): void {
    const notes = [880, 1046.5, 1174.7, 1318.5, 1568, 1760];
    const base = notes[step % notes.length]!;
    this.tone(base, base * 1.01, 0.22, 'sine', 0.14, step * 0.075);
    this.tone(base * 2, base * 2, 0.16, 'triangle', 0.06, step * 0.075 + 0.01);
  }

  playAmberSteal(): void {
    this.tone(720, 320, 0.22, 'sawtooth', 0.09);
    this.tone(980, 1320, 0.2, 'sine', 0.12, 0.12);
  }

  playAmberLose(): void {
    this.tone(420, 170, 0.24, 'triangle', 0.14);
    this.noise(0.1, 1600, 2.5, 0.08);
  }

  playReap(): void {
    this.tone(587.3, 880, 0.18, 'sine', 0.12);
    this.tone(1174.7, 1318.5, 0.24, 'triangle', 0.08, 0.06);
  }

  playClash(): void {
    this.tone(150, 42, 0.22, 'sawtooth', 0.22);
    this.noise(0.14, 650, 0.9, 0.22);
  }

  playArmorBlock(): void {
    this.tone(1120, 920, 0.18, 'square', 0.08);
    this.tone(1680, 1480, 0.22, 'triangle', 0.1);
  }

  playDestroy(): void {
    this.tone(110, 32, 0.34, 'sawtooth', 0.22);
    this.noise(0.28, 420, 0.7, 0.2);
  }

  playHeal(): void {
    this.tone(523.25, 523.25, 0.22, 'sine', 0.1, 0);
    this.tone(659.25, 659.25, 0.22, 'sine', 0.1, 0.07);
    this.tone(783.99, 783.99, 0.3, 'sine', 0.12, 0.14);
  }

  playStun(apply: boolean): void {
    if (apply) {
      this.tone(1400, 360, 0.18, 'sawtooth', 0.11);
      this.noise(0.14, 3400, 2.2, 0.12);
    } else {
      this.tone(420, 980, 0.18, 'triangle', 0.1);
    }
  }

  playPurge(): void {
    this.tone(240, 55, 0.42, 'sine', 0.18);
    this.tone(480, 120, 0.36, 'sawtooth', 0.08, 0.04);
    this.noise(0.32, 1100, 2.5, 0.1);
  }

  playChain(gain: boolean): void {
    if (gain) {
      this.tone(620, 460, 0.14, 'square', 0.07, 0);
      this.tone(520, 380, 0.16, 'square', 0.08, 0.09);
      this.noise(0.12, 2600, 3.2, 0.1, 0.04);
    } else {
      this.tone(480, 1240, 0.2, 'triangle', 0.1);
      this.noise(0.08, 3200, 2.4, 0.08);
    }
  }

  playAoeWave(): void {
    this.tone(190, 58, 0.45, 'sawtooth', 0.16);
    this.noise(0.42, 780, 1.1, 0.18);
  }

  playProjectile(): void {
    this.tone(920, 310, 0.2, 'sawtooth', 0.11);
    this.noise(0.14, 2400, 2.0, 0.08);
  }

  playActivate(): void {
    this.tone(440, 740, 0.18, 'triangle', 0.11);
    this.tone(880, 1175, 0.22, 'sine', 0.08, 0.06);
  }

  playControlSteal(): void {
    this.tone(310, 620, 0.28, 'sawtooth', 0.1);
    this.tone(620, 466, 0.26, 'triangle', 0.1, 0.14);
  }

  playCheck(): void {
    this.tone(120, 88, 0.22, 'triangle', 0.2, 0);
    this.tone(146, 98, 0.28, 'triangle', 0.22, 0.18);
    this.tone(587, 587, 0.35, 'sine', 0.09, 0.18);
  }

  playUnforge(): void {
    this.tone(660, 220, 0.38, 'sawtooth', 0.14);
    this.noise(0.24, 1400, 1.6, 0.14);
  }

  playForgeShard(shard: 1 | 2 | 3): void {
    const chord = shard === 3 ? [261.6, 329.6, 392, 523.25, 659.25] : [293.66, 440, 587.33];
    chord.forEach((f, idx) => {
      this.tone(f, f * 1.005, shard === 3 ? 1.1 : 0.65, idx % 2 === 0 ? 'triangle' : 'sine', 0.14, idx * 0.07);
    });
    this.tone(146.8, 73.4, 0.45, 'triangle', 0.2);
  }

  /** Crisp 3D card-flip & magical portal shimmer for deck-top reveal/play/archive. */
  playDeckFlip(): void {
    this.noise(0.09, 2800, 1.8, 0.12, 0);
    this.tone(520, 1040, 0.22, 'sine', 0.11, 0.05);
    this.tone(1040, 1396, 0.26, 'triangle', 0.07, 0.14);
  }

  /** Realistic tactile casino riffle-shuffle flutter + stack tap! */
  playShuffle(): void {
    for (let i = 0; i < 9; i++) {
      this.noise(0.032, 1800 + (i % 3) * 420, 2.2, 0.085, i * 0.042);
    }
    this.tone(140, 58, 0.14, 'triangle', 0.16, 0.42);
  }
}

export const sfx = new SoundEngine();
