import { GameLoop } from './GameLoop';
import { PixelCanvas } from './PixelCanvas';
import { SpriteAtlas, type CleanedFrame } from './SpriteAtlas';
import { Zombie } from './Zombie';
import { WaveManager } from './WaveManager';
import type { AnswerVerdict } from '../flags/flagEvaluator';

export interface GameHudSnapshot {
  hp: number;
  maxHp: number;
  wave: number;
  kills: number;
  isGameOver: boolean;
}

export interface GameHooks {
  onFps?: (fps: number) => void;
  onHudChange?: (snapshot: GameHudSnapshot) => void;
}

export interface AttackOutcome {
  hadTarget: boolean;
  killed: boolean;
  killScore: number;
}

interface FloatingText {
  text: string;
  x: number;
  y: number;
  color: string;
  life: number;
  maxLife: number;
}

interface TracerEffect {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  color: string;
  thickness: number;
  life: number;
}

/**
 * Core game controller.
 * Manages the horizontal battlefield, Soldier & Zombie states, progressive waves,
 * HP bars, target lock, and combat feedback.
 */
export class Game {
  private readonly pixelCanvas: PixelCanvas;
  private readonly loop: GameLoop;
  private readonly waveManager = new WaveManager();
  private readonly hooks: GameHooks;

  private soldierAtlas: SpriteAtlas | null = null;
  private zombieAtlas: SpriteAtlas | null = null;

  private readonly groundY = 236;
  private readonly soldierX = 104;
  private readonly zombieStopX = 166;
  private readonly spawnX = 672;

  private readonly maxHp = 100;
  private hp = 100;
  private kills = 0;
  private isGameOver = false;

  private zombies: Zombie[] = [];
  private floatingTexts: FloatingText[] = [];
  private tracer: TracerEffect | null = null;

  private elapsed = 0;
  private soldierShootTimer = 0;
  private soldierHurtTimer = 0;
  private screenShakeTimer = 0;

  private bannerText = 'WAVE 1';
  private bannerSubtext = 'DEFEND THE LINE';
  private bannerTimer = 1.8;

  constructor(canvas: HTMLCanvasElement, hooks: GameHooks = {}) {
    this.hooks = hooks;
    this.pixelCanvas = new PixelCanvas(canvas, 640, 360);
    this.loop = new GameLoop(
      (dt) => this.update(dt),
      () => this.render(),
      hooks.onFps,
    );
    void this.loadSprites();
    this.emitHud();
  }

  private async loadSprites(): Promise<void> {
    try {
      const [soldier, zombie] = await Promise.all([
        SpriteAtlas.load('/sprites/soldier', 160),
        SpriteAtlas.load('/sprites/zombie', 160),
      ]);
      this.soldierAtlas = soldier;
      this.zombieAtlas = zombie;
    } catch (err) {
      console.error('Failed to load sprite atlases:', err);
    }
  }

  start(): void {
    this.loop.start();
  }

  stop(): void {
    this.loop.stop();
  }

  reset(): void {
    this.hp = this.maxHp;
    this.kills = 0;
    this.isGameOver = false;
    this.zombies = [];
    this.floatingTexts = [];
    this.tracer = null;
    this.soldierShootTimer = 0;
    this.soldierHurtTimer = 0;
    this.screenShakeTimer = 0;
    this.waveManager.reset();
    this.showBanner('WAVE 1', 'DEFEND THE LINE', 1.8);
    this.emitHud();
  }

  /**
   * Executes an attack triggered by a flag submission against the closest living zombie.
   */
  handleFlagAttack(verdict: AnswerVerdict, damage: number): AttackOutcome {
    if (this.isGameOver) {
      return { hadTarget: false, killed: false, killScore: 0 };
    }

    const target = this.getClosestLivingZombie();

    if (verdict === 'miss') {
      const textX = target ? target.x : this.soldierX + 60;
      this.spawnFloatingText('MISS', textX, this.groundY - 108, '#f87171');
      return { hadTarget: Boolean(target), killed: false, killScore: 0 };
    }

    // Exact or typo shot fires the rifle
    this.soldierShootTimer = verdict === 'exact' ? 0.26 : 0.2;

    if (!target) {
      this.spawnFloatingText('NO TARGET', this.soldierX + 76, this.groundY - 96, '#94a3b8');
      return { hadTarget: false, killed: false, killScore: 0 };
    }

    const knockback = verdict === 'exact' ? (target.kind === 'tank' ? 8 : 16) : 6;
    const killed = target.takeDamage(damage, knockback);

    // Bullet tracer from rifle muzzle to zombie chest
    this.tracer = {
      fromX: this.soldierX + 46,
      fromY: this.groundY - 46,
      toX: target.x - 10,
      toY: this.groundY - Math.round(target.drawHeight * 0.44),
      color: verdict === 'exact' ? '#fef08a' : '#fdba74',
      thickness: verdict === 'exact' ? 3 : 2,
      life: 0.11,
    };

    const label = verdict === 'exact' ? `-${damage}` : `-${damage} TYPO`;
    const color = verdict === 'exact' ? '#4ade80' : '#fbbf24';
    this.spawnFloatingText(label, target.x, this.groundY - target.drawHeight - 10, color);

    if (killed) {
      this.kills += 1;
      this.spawnFloatingText(
        `+${target.killScore}`,
        target.x,
        this.groundY - target.drawHeight - 26,
        '#38bdf8',
      );
      this.emitHud();
      return { hadTarget: true, killed: true, killScore: target.killScore };
    }

    return { hadTarget: true, killed: false, killScore: 0 };
  }

  private getClosestLivingZombie(): Zombie | null {
    let closest: Zombie | null = null;
    for (const z of this.zombies) {
      if (!z.isAlive) continue;
      if (!closest || z.x < closest.x) {
        closest = z;
      }
    }
    return closest;
  }

  private showBanner(title: string, subtitle: string, duration = 2.0): void {
    this.bannerText = title;
    this.bannerSubtext = subtitle;
    this.bannerTimer = duration;
  }

  private spawnFloatingText(text: string, x: number, y: number, color: string): void {
    this.floatingTexts.push({
      text,
      x,
      y,
      color,
      life: 0.85,
      maxLife: 0.85,
    });
  }

  private emitHud(): void {
    this.hooks.onHudChange?.({
      hp: this.hp,
      maxHp: this.maxHp,
      wave: this.waveManager.wave,
      kills: this.kills,
      isGameOver: this.isGameOver,
    });
  }

  private update(dt: number): void {
    this.elapsed += dt;

    if (this.soldierShootTimer > 0) {
      this.soldierShootTimer = Math.max(0, this.soldierShootTimer - dt);
    }
    if (this.soldierHurtTimer > 0) {
      this.soldierHurtTimer = Math.max(0, this.soldierHurtTimer - dt);
    }
    if (this.screenShakeTimer > 0) {
      this.screenShakeTimer = Math.max(0, this.screenShakeTimer - dt);
    }
    if (this.bannerTimer > 0) {
      this.bannerTimer = Math.max(0, this.bannerTimer - dt);
    }
    if (this.tracer) {
      this.tracer.life -= dt;
      if (this.tracer.life <= 0) {
        this.tracer = null;
      }
    }

    // Update floating damage texts
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.life -= dt;
      ft.y -= 26 * dt;
      if (ft.life <= 0) {
        this.floatingTexts.splice(i, 1);
      }
    }

    if (this.isGameOver) {
      return;
    }

    // Update zombies & collect bite damage
    let totalDamageToSoldier = 0;
    let livingCount = 0;

    for (let i = this.zombies.length - 1; i >= 0; i--) {
      const z = this.zombies[i];
      const biteDmg = z.update(dt, this.zombieStopX, !this.isGameOver);
      totalDamageToSoldier += biteDmg;

      if (z.isAlive) {
        livingCount += 1;
      } else if (z.isExpired) {
        this.zombies.splice(i, 1);
      }
    }

    if (totalDamageToSoldier > 0) {
      this.hp = Math.max(0, this.hp - totalDamageToSoldier);
      this.soldierHurtTimer = 0.32;
      this.screenShakeTimer = 0.18;
      this.spawnFloatingText(
        `-${totalDamageToSoldier} HP`,
        this.soldierX,
        this.groundY - 116,
        '#f87171',
      );

      if (this.hp <= 0) {
        this.isGameOver = true;
      }
      this.emitHud();
    }

    if (this.isGameOver) return;

    // Advance wave spawning
    const waveEvent = this.waveManager.update(dt, livingCount, this.spawnX);
    if (waveEvent.spawned) {
      this.zombies.push(waveEvent.spawned);
    }
    if (waveEvent.waveCleared !== undefined) {
      const healed = Math.min(15, this.maxHp - this.hp);
      if (healed > 0) {
        this.hp += healed;
        this.spawnFloatingText(`+${healed} HP`, this.soldierX, this.groundY - 116, '#4ade80');
      }
      this.showBanner(
        `WAVE ${waveEvent.waveCleared} CLEARED!`,
        healed > 0 ? `NEXT WAVE INCOMING · +${healed} HP` : 'NEXT WAVE INCOMING',
        2.0,
      );
      this.emitHud();
    }
    if (waveEvent.waveStarted !== undefined) {
      this.showBanner(`WAVE ${waveEvent.waveStarted}`, 'HOLD THE LINE', 1.6);
      this.emitHud();
    }
  }

  private render(): void {
    const { ctx, width, height } = this.pixelCanvas;
    ctx.imageSmoothingEnabled = false;

    ctx.save();
    if (this.screenShakeTimer > 0) {
      const mag = 3;
      const dx = Math.round((Math.random() - 0.5) * mag * 2);
      const dy = Math.round((Math.random() - 0.5) * mag * 2);
      ctx.translate(dx, dy);
    }

    // 1. Night sky bands (pixel-art gradient)
    ctx.fillStyle = '#0f1629';
    ctx.fillRect(0, 0, width, 86);
    ctx.fillStyle = '#17213a';
    ctx.fillRect(0, 86, width, 74);
    ctx.fillStyle = '#222f4f';
    ctx.fillRect(0, 160, width, this.groundY - 160);

    // Subtle pixel stars
    ctx.fillStyle = '#cbd5e1';
    const stars = [
      [48, 28], [125, 52], [216, 24], [325, 44],
      [424, 32], [517, 58], [590, 26], [170, 82], [468, 90],
    ];
    for (const [sx, sy] of stars) {
      ctx.fillRect(sx, sy, 2, 2);
    }

    // Moon
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(544, 30, 24, 24);
    ctx.fillStyle = '#0f1629';
    ctx.fillRect(555, 30, 13, 13);

    // Distant silhouette skyline
    ctx.fillStyle = '#131b2e';
    const buildings = [
      [0, 178, 52, 58],
      [56, 162, 42, 74],
      [108, 188, 62, 48],
      [186, 170, 38, 66],
      [252, 182, 70, 54],
      [356, 156, 48, 80],
      [426, 180, 58, 56],
      [508, 168, 54, 68],
      [576, 186, 64, 50],
    ];
    for (const [bx, by, bw, bh] of buildings) {
      ctx.fillRect(bx, by, bw, bh);
    }

    // 2. Ground plane (pixel-art road & grass edge)
    ctx.fillStyle = '#334155';
    ctx.fillRect(0, this.groundY, width, height - this.groundY);

    // Top grass/curb strip
    ctx.fillStyle = '#2d4a3e';
    ctx.fillRect(0, this.groundY, width, 6);
    ctx.fillStyle = '#3f6a58';
    for (let x = 0; x < width; x += 16) {
      ctx.fillRect(x, this.groundY, 8, 2);
    }

    // Road lane dashes
    ctx.fillStyle = '#475569';
    for (let x = 10; x < width; x += 36) {
      ctx.fillRect(x, this.groundY + 22, 18, 3);
    }

    // 3. Soldier (left side)
    this.renderSoldier(ctx);

    // 4. Zombies (dead first, then living sorted right-to-left so closest draws on top)
    const closestTarget = this.getClosestLivingZombie();
    const sortedZombies = [...this.zombies].sort((a, b) => {
      if (a.isAlive !== b.isAlive) return a.isAlive ? 1 : -1;
      return b.x - a.x;
    });

    for (const zombie of sortedZombies) {
      this.renderZombie(ctx, zombie, closestTarget?.id === zombie.id);
    }

    // 5. Bullet tracer
    if (this.tracer) {
      ctx.strokeStyle = this.tracer.color;
      ctx.lineWidth = this.tracer.thickness;
      ctx.beginPath();
      ctx.moveTo(this.tracer.fromX, this.tracer.fromY);
      ctx.lineTo(this.tracer.toX, this.tracer.toY);
      ctx.stroke();
    }

    // 6. Floating damage / verdict numbers
    ctx.font = 'bold 13px monospace';
    ctx.textAlign = 'center';
    for (const ft of this.floatingTexts) {
      ctx.globalAlpha = Math.max(0, ft.life / ft.maxLife);
      ctx.fillStyle = '#0b0e17';
      ctx.fillText(ft.text, Math.round(ft.x) + 1, Math.round(ft.y) + 1);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, Math.round(ft.x), Math.round(ft.y));
    }
    ctx.globalAlpha = 1;

    // 7. Wave announcement banner
    if (this.bannerTimer > 0 && !this.isGameOver) {
      this.renderWaveBanner(ctx, width);
    }

    ctx.restore();
  }

  private renderSoldier(ctx: CanvasRenderingContext2D): void {
    let frameKey = 'soldado predeterminado';
    if (this.isGameOver) {
      frameKey = 'soldado muerto';
    } else if (this.soldierHurtTimer > 0) {
      frameKey = 'soldado daño';
    } else if (this.soldierShootTimer > 0) {
      frameKey = 'soldado disparando';
    }

    const frame = this.soldierAtlas?.getFrame(frameKey);
    if (!frame) return;

    const isIdle = frameKey === 'soldado predeterminado';
    const bob = isIdle ? Math.floor(Math.sin(this.elapsed * 4) > 0 ? 0 : 1) : 0;
    const hurtOffset = this.soldierHurtTimer > 0 ? -3 : 0;
    const footY = this.isGameOver ? this.groundY + 14 : this.groundY + 6 + bob;

    this.drawGroundSprite(ctx, frame, this.soldierX + hurtOffset, footY, 114);
  }

  private renderZombie(ctx: CanvasRenderingContext2D, zombie: Zombie, isTarget: boolean): void {
    const frame = this.zombieAtlas?.getFrame(zombie.spriteFrameName);
    if (!frame) return;

    const isWalking = zombie.state === 'walk';
    const bob = isWalking
      ? Math.floor(Math.sin(this.elapsed * (zombie.speed * 0.25) + zombie.bobOffset) > 0 ? 0 : 2)
      : 0;
    const footY = zombie.state === 'dead' ? this.groundY + 14 : this.groundY + 6 + bob;

    if (zombie.state === 'dead') {
      const fade = Math.max(0, 1 - zombie.deathTimer / zombie.deathDuration);
      ctx.globalAlpha = fade;
    }

    this.drawGroundSprite(ctx, frame, zombie.x, footY, zombie.drawHeight);
    ctx.globalAlpha = 1;

    if (!zombie.isAlive) return;

    // HP bar above zombie
    const barW = zombie.kind === 'tank' ? 54 : 40;
    const barH = 5;
    const barX = Math.round(zombie.x - barW / 2);
    const barY = Math.round(this.groundY - zombie.drawHeight - 4);
    const ratio = Math.max(0, zombie.hp / zombie.maxHp);

    ctx.fillStyle = '#0b0e17';
    ctx.fillRect(barX - 1, barY - 1, barW + 2, barH + 2);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(barX, barY, barW, barH);

    let fillColor = '#22c55e';
    if (zombie.kind === 'fast') fillColor = '#f59e0b';
    if (zombie.kind === 'tank') fillColor = '#a855f7';
    ctx.fillStyle = fillColor;
    ctx.fillRect(barX, barY, Math.round(barW * ratio), barH);

    // Target arrow above the closest living zombie
    if (isTarget) {
      const pulse = Math.round(Math.sin(this.elapsed * 9) * 2);
      const tipY = barY - 4 + pulse;
      const cx = Math.round(zombie.x);
      ctx.fillStyle = '#facc15';
      ctx.fillRect(cx - 5, tipY - 5, 10, 2);
      ctx.fillRect(cx - 3, tipY - 3, 6, 2);
      ctx.fillRect(cx - 1, tipY - 1, 2, 2);
    }
  }

  private renderWaveBanner(ctx: CanvasRenderingContext2D, width: number): void {
    const alpha = Math.min(1, this.bannerTimer * 1.4);
    ctx.save();
    ctx.globalAlpha = alpha;

    ctx.fillStyle = 'rgba(11, 14, 23, 0.72)';
    ctx.fillRect(width / 2 - 140, 56, 280, 44);
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 2;
    ctx.strokeRect(width / 2 - 140, 56, 280, 44);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#fef08a';
    ctx.font = 'bold 16px monospace';
    ctx.fillText(this.bannerText, width / 2, 76);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = 'bold 10px monospace';
    ctx.fillText(this.bannerSubtext, width / 2, 92);

    ctx.restore();
  }

  private drawGroundSprite(
    ctx: CanvasRenderingContext2D,
    frame: CleanedFrame,
    centerX: number,
    footY: number,
    drawHeight: number,
  ): void {
    const scale = drawHeight / frame.height;
    const drawWidth = Math.round(frame.width * scale);
    const drawX = Math.round(centerX - drawWidth / 2);
    const drawY = Math.round(footY - drawHeight + frame.bottomOffset * scale);

    // Subtle ground shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.32)';
    ctx.fillRect(Math.round(centerX - drawWidth * 0.28), footY - 3, Math.round(drawWidth * 0.56), 5);

    ctx.drawImage(frame.canvas, drawX, drawY, drawWidth, drawHeight);
  }
}
