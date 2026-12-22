import { Zombie, type ZombieKind } from './Zombie';

export interface WaveUpdateResult {
  spawned?: Zombie;
  waveStarted?: number;
  waveCleared?: number;
}

/**
 * Orchestrates progressive zombie waves:
 * - Spawns a curated queue of zombie archetypes per wave
 * - Scales HP/speed gently with each wave
 * - Inserts a brief breather banner between waves
 */
export class WaveManager {
  wave = 1;
  private spawnQueue: ZombieKind[] = [];
  private spawnTimer = 0;
  private spawnInterval = 2.4;
  private betweenWaveTimer = 0;
  private waitingForNextWave = false;

  constructor() {
    this.prepareWave(1);
  }

  reset(): void {
    this.wave = 1;
    this.waitingForNextWave = false;
    this.betweenWaveTimer = 0;
    this.prepareWave(1);
  }

  get remainingToSpawn(): number {
    return this.spawnQueue.length;
  }

  get isBetweenWaves(): boolean {
    return this.waitingForNextWave;
  }

  update(dt: number, livingZombiesCount: number, spawnX: number): WaveUpdateResult {
    // Waiting during the short breather before next wave starts
    if (this.waitingForNextWave) {
      this.betweenWaveTimer -= dt;
      if (this.betweenWaveTimer <= 0) {
        this.waitingForNextWave = false;
        this.wave += 1;
        this.prepareWave(this.wave);
        return { waveStarted: this.wave };
      }
      return {};
    }

    // Still zombies left to spawn in the current wave
    if (this.spawnQueue.length > 0) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        const nextKind = this.spawnQueue.shift()!;
        const waveScale = 1 + (this.wave - 1) * 0.1;
        const zombie = new Zombie(nextKind, spawnX, waveScale);
        // Add slight jitter to spawn spacing so zombies don't stack identically
        const jitter = 0.78 + Math.random() * 0.44;
        this.spawnTimer = this.spawnInterval * jitter;
        return { spawned: zombie };
      }
      return {};
    }

    // All zombies spawned AND defeated -> wave cleared!
    if (livingZombiesCount === 0) {
      this.waitingForNextWave = true;
      this.betweenWaveTimer = 2.1;
      return { waveCleared: this.wave };
    }

    return {};
  }

  private prepareWave(waveNum: number): void {
    const totalCount = 3 + waveNum * 2; // Wave 1: 5, Wave 2: 7, Wave 3: 9, ...
    this.spawnInterval = Math.max(1.15, 2.75 - (waveNum - 1) * 0.2);
    this.spawnTimer = 0.5; // First zombie enters quickly

    const queue: ZombieKind[] = [];
    for (let i = 0; i < totalCount; i++) {
      queue.push(this.pickArchetype(waveNum, i, totalCount));
    }
    this.spawnQueue = queue;
  }

  private pickArchetype(waveNum: number, index: number, total: number): ZombieKind {
    // Always lead Wave 1 with a normal walker
    if (waveNum === 1) {
      return index === total - 1 ? 'fast' : 'normal';
    }
    if (waveNum === 2) {
      return Math.random() < 0.35 ? 'fast' : 'normal';
    }

    // Wave 3+: mix of normal, fast, and tank (guarantee at least 1 tank near the end)
    if (index === total - 1) {
      return 'tank';
    }
    const roll = Math.random();
    const tankChance = Math.min(0.28, 0.12 + (waveNum - 3) * 0.03);
    const fastChance = Math.min(0.4, 0.28 + (waveNum - 2) * 0.02);

    if (roll < tankChance) return 'tank';
    if (roll < tankChance + fastChance) return 'fast';
    return 'normal';
  }
}
