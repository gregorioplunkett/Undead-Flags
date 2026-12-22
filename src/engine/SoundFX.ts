const MUTE_STORAGE_KEY = 'undead-flags-muted';

/**
 * Zero-dependency 8-bit retro sound effects synthesized via Web Audio API.
 */
export class SoundFX {
  private ctx: AudioContext | null = null;
  private muted: boolean;

  constructor() {
    this.muted = this.loadMutePref();
  }

  get isMuted(): boolean {
    return this.muted;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    this.saveMutePref(this.muted);
    return this.muted;
  }

  playShot(fastCrit: boolean): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Punchy gunshot noise burst
    this.playNoise(ctx, now, 0.08, fastCrit ? 0.16 : 0.12, fastCrit ? 1800 : 1200);
    // Low square-wave kick
    this.playTone(ctx, 'square', fastCrit ? 260 : 210, 70, now, 0.09, 0.11);
    if (fastCrit) {
      // Crisp high arcade ping for FAST! hits
      this.playTone(ctx, 'triangle', 880, 1320, now + 0.03, 0.09, 0.09);
    }
  }

  playTypoShot(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    this.playNoise(ctx, now, 0.06, 0.08, 900);
    this.playTone(ctx, 'square', 320, 220, now, 0.1, 0.08);
  }

  playMiss(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    this.playTone(ctx, 'sawtooth', 165, 115, now, 0.16, 0.1);
  }

  playZombieKill(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    this.playTone(ctx, 'square', 440, 120, now, 0.14, 0.09);
    this.playTone(ctx, 'triangle', 660, 880, now + 0.07, 0.08, 0.07);
  }

  playSoldierHurt(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    this.playNoise(ctx, now, 0.11, 0.14, 650);
    this.playTone(ctx, 'sawtooth', 140, 62, now, 0.18, 0.14);
  }

  playWaveClear(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const notes = [523.25, 659.25, 783.99, 1046.5]; // C5, E5, G5, C6
    notes.forEach((freq, idx) => {
      this.playTone(ctx, 'square', freq, freq, now + idx * 0.085, 0.12, 0.08);
    });
  }

  playGameOver(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const notes = [392.0, 349.23, 311.13, 261.63]; // G4, F4, Eb4, C4
    notes.forEach((freq, idx) => {
      const dur = idx === notes.length - 1 ? 0.35 : 0.15;
      this.playTone(ctx, 'sawtooth', freq, freq * 0.96, now + idx * 0.15, dur, 0.09);
    });
  }

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private playTone(
    ctx: AudioContext,
    type: OscillatorType,
    startFreq: number,
    endFreq: number,
    startTime: number,
    duration: number,
    volume: number,
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, startTime);
    if (endFreq !== startFreq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), startTime + duration);
    }

    gain.gain.setValueAtTime(volume, startTime);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.01);
  }

  private playNoise(
    ctx: AudioContext,
    startTime: number,
    duration: number,
    volume: number,
    filterFreq: number,
  ): void {
    const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    const source = ctx.createBufferSource();
    source.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(filterFreq, startTime);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, startTime);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    source.start(startTime);
    source.stop(startTime + duration + 0.01);
  }

  private loadMutePref(): boolean {
    try {
      return localStorage.getItem(MUTE_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  }

  private saveMutePref(muted: boolean): void {
    try {
      localStorage.setItem(MUTE_STORAGE_KEY, muted ? '1' : '0');
    } catch {
      // Ignore storage errors
    }
  }
}
