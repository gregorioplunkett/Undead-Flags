export type ZombieKind = 'normal' | 'fast' | 'tank';
export type ZombieState = 'walk' | 'hurt' | 'attack' | 'dead';

export interface ZombieConfig {
  kind: ZombieKind;
  maxHp: number;
  speed: number;
  attackDamage: number;
  attackCooldown: number;
  drawHeight: number;
  killScore: number;
}

export const ZOMBIE_ARCHETYPES: Record<ZombieKind, ZombieConfig> = {
  normal: {
    kind: 'normal',
    maxHp: 80,
    speed: 20,
    attackDamage: 12,
    attackCooldown: 1.35,
    drawHeight: 112,
    killScore: 100,
  },
  fast: {
    kind: 'fast',
    maxHp: 45,
    speed: 32,
    attackDamage: 8,
    attackCooldown: 1.0,
    drawHeight: 96,
    killScore: 120,
  },
  tank: {
    kind: 'tank',
    maxHp: 170,
    speed: 12,
    attackDamage: 20,
    attackCooldown: 1.8,
    drawHeight: 132,
    killScore: 220,
  },
};

let nextZombieId = 1;

export class Zombie {
  readonly id: number;
  readonly kind: ZombieKind;
  readonly maxHp: number;
  readonly speed: number;
  readonly attackDamage: number;
  readonly attackCooldown: number;
  readonly drawHeight: number;
  readonly killScore: number;

  hp: number;
  x: number;
  state: ZombieState = 'walk';
  hurtTimer = 0;
  attackAnimTimer = 0;
  attackCooldownTimer = 0;
  deathTimer = 0;
  readonly deathDuration = 1.1;
  readonly bobOffset: number;

  constructor(kind: ZombieKind, spawnX: number, waveScale = 1) {
    const cfg = ZOMBIE_ARCHETYPES[kind];
    this.id = nextZombieId++;
    this.kind = kind;
    this.maxHp = Math.round(cfg.maxHp * waveScale);
    this.hp = this.maxHp;
    this.speed = cfg.speed * (1 + (waveScale - 1) * 0.25);
    this.attackDamage = cfg.attackDamage;
    this.attackCooldown = cfg.attackCooldown;
    this.drawHeight = cfg.drawHeight;
    this.killScore = cfg.killScore;
    this.x = spawnX;
    this.bobOffset = Math.random() * Math.PI * 2;
  }

  get isAlive(): boolean {
    return this.state !== 'dead';
  }

  get isExpired(): boolean {
    return this.state === 'dead' && this.deathTimer >= this.deathDuration;
  }

  /** Returns the sprite atlas frame key matching the current zombie state */
  get spriteFrameName(): string {
    switch (this.state) {
      case 'dead':
        return 'zombie muerto';
      case 'hurt':
        return 'zombie balazo';
      case 'attack':
        return 'zombie ataca';
      case 'walk':
      default:
        return 'zombie comun';
    }
  }

  /**
   * Updates zombie movement and attacks.
   * Returns damage dealt to the soldier on this frame (0 if no bite landed).
   */
  update(dt: number, stopX: number, soldierAlive: boolean): number {
    if (this.state === 'dead') {
      this.deathTimer += dt;
      return 0;
    }

    if (this.hurtTimer > 0) {
      this.hurtTimer = Math.max(0, this.hurtTimer - dt);
      if (this.hurtTimer === 0) {
        this.state = 'walk';
      }
      return 0;
    }

    if (this.attackCooldownTimer > 0) {
      this.attackCooldownTimer = Math.max(0, this.attackCooldownTimer - dt);
    }

    if (this.attackAnimTimer > 0) {
      this.attackAnimTimer = Math.max(0, this.attackAnimTimer - dt);
      if (this.attackAnimTimer === 0) {
        this.state = 'walk';
      }
    }

    if (this.x > stopX) {
      this.x = Math.max(stopX, this.x - this.speed * dt);
      if (this.attackAnimTimer === 0) {
        this.state = 'walk';
      }
      return 0;
    }

    // Reached the soldier — attack periodically if soldier is alive
    if (soldierAlive && this.attackCooldownTimer <= 0) {
      this.state = 'attack';
      this.attackAnimTimer = 0.34;
      this.attackCooldownTimer = this.attackCooldown;
      return this.attackDamage;
    }

    return 0;
  }

  /**
   * Applies damage and knockback. Returns true if this hit killed the zombie.
   */
  takeDamage(amount: number, knockbackPx: number): boolean {
    if (!this.isAlive) return false;

    this.hp = Math.max(0, this.hp - amount);
    this.x = Math.min(665, this.x + knockbackPx);

    if (this.hp <= 0) {
      this.state = 'dead';
      this.deathTimer = 0;
      return true;
    }

    this.state = 'hurt';
    this.hurtTimer = 0.24;
    return false;
  }
}
