import { GameLoop } from './GameLoop';
import { PixelCanvas } from './PixelCanvas';
import { SpriteAtlas, type CleanedFrame } from './SpriteAtlas';
import { Zombie } from './Zombie';
import { WaveManager } from './WaveManager';
import { ParticleSystem } from './ParticleSystem';
import type { AnswerVerdict } from '../flags/flagEvaluator';

export type GameMode = 'title' | 'playing' | 'paused' | 'gameover';

export interface GameHudSnapshot {
  hp: number;
  maxHp: number;
  wave: number;
  kills: number;
  mode: GameMode;
}

export interface GameHooks {
  onFps?: (fps: number) => void;
  onHudChange?: (snapshot: GameHudSnapshot) => void;
  onSoldierHurt?: () => void;
  onWaveClear?: () => void;
  onGameOver?: () => void;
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
  scale: number;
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

interface Cloud {
  x: number;
  y: number;
  w: number;
  h: number;
  speed: number;
}

/**
 * Core game controller.
 * Manages the horizontal battlefield, Soldier & Zombie states, progressive waves,
 * pixel-art particle effects, atmospheric scenery, and combat feedback.
 */
export class Game {
  private readonly pixelCanvas: PixelCanvas;
  private readonly loop: GameLoop;
  private readonly waveManager = new WaveManager();
  private readonly particles = new ParticleSystem();
  private readonly hooks: GameHooks;

  private soldierAtlas: SpriteAtlas | null = null;
  private zombieAtlas: SpriteAtlas | null = null;

  private readonly groundY = 236;
  private readonly soldierX = 104;
  private readonly barricadeX = 148;
  private readonly zombieStopX = 170;
  private readonly spawnX = 672;

  private readonly maxHp = 100;
  private hp = 100;
  private kills = 0;
  private mode: GameMode = 'title';

  private zombies: Zombie[] = [];
  private floatingTexts: FloatingText[] = [];
  private tracer: TracerEffect | null = null;
  private readonly clouds: Cloud[] = [
    { x: 60, y: 36, w: 66, h: 12, speed: 5.5 },
    { x: 250, y: 54, w: 84, h: 14, speed: 4.0 },
    { x: 470, y: 42, w: 58, h: 10, speed: 6.5 },
  ];

  private elapsed = 0;
  private soldierShootTimer = 0;
  private soldierRecoilOffset = 0;
  private soldierHurtTimer = 0;
  private screenShakeTimer = 0;
  private screenShakeMagnitude = 3;
  private hurtVignetteAlpha = 0;

  private bannerText = '';
  private bannerSubtext = '';
  private bannerTimer = 0;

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

  get currentMode(): GameMode {
    return this.mode;
  }

  startRun(): void {
    this.reset();
    this.mode = 'playing';
    this.emitHud();
  }

  setPaused(paused: boolean): void {
    if (paused && this.mode === 'playing') {
      this.mode = 'paused';
      this.emitHud();
    } else if (!paused && this.mode === 'paused') {
      this.mode = 'playing';
      this.emitHud();
    }
  }

  reset(): void {
    this.hp = this.maxHp;
    this.kills = 0;
    this.mode = 'playing';
    this.zombies = [];
    this.floatingTexts = [];
    this.particles.clear();
    this.tracer = null;
    this.soldierShootTimer = 0;
    this.soldierRecoilOffset = 0;
    this.soldierHurtTimer = 0;
    this.screenShakeTimer = 0;
    this.hurtVignetteAlpha = 0;
    this.waveManager.reset();
    this.showBanner('WAVE 1', 'DEFEND THE LINE', 1.8);
    this.emitHud();
  }

  /**
   * Executes an attack triggered by a flag submission against the closest living zombie.
   */
  handleFlagAttack(
    verdict: AnswerVerdict,
    damage: number,
    speedBonus = 0,
    newStreak = 0,
  ): AttackOutcome {
    if (this.mode !== 'playing') {
      return { hadTarget: false, killed: false, killScore: 0 };
    }

    const target = this.getClosestLivingZombie();

    if (verdict === 'miss') {
      const textX = target ? target.x : this.soldierX + 60;
      this.spawnFloatingText('MISS', textX, this.groundY - 108, '#f87171', 1);
      return { hadTarget: Boolean(target), killed: false, killScore: 0 };
    }

    const isExact = verdict === 'exact';
    const isFastCrit = isExact && speedBonus >= 20;

    // Soldier rifle fire + recoil + muzzle/shell particles
    this.soldierShootTimer = isExact ? 0.26 : 0.2;
    this.soldierRecoilOffset = isExact ? -4 : -2;
    this.particles.emitShot(this.soldierX + 46, this.groundY - 46, isExact);

    // Streak milestone callout above the soldier
    if (isExact && (newStreak === 3 || newStreak === 5 || (newStreak >= 10 && newStreak % 5 === 0))) {
      this.spawnFloatingText(`${newStreak}x STREAK!`, this.soldierX, this.groundY - 122, '#38bdf8', 1.15);
    }

    if (!target) {
      this.spawnFloatingText('NO TARGET', this.soldierX + 76, this.groundY - 96, '#94a3b8', 1);
      return { hadTarget: false, killed: false, killScore: 0 };
    }

    const knockback = isExact ? (target.kind === 'tank' ? 8 : 16) : 6;
    const killed = target.takeDamage(damage, knockback);
    const hitY = this.groundY - Math.round(target.drawHeight * 0.44);

    // Bullet tracer from rifle muzzle to zombie chest
    this.tracer = {
      fromX: this.soldierX + 46,
      fromY: this.groundY - 46,
      toX: target.x - 10,
      toY: hitY,
      color: isFastCrit ? '#38bdf8' : isExact ? '#fef08a' : '#fdba74',
      thickness: isFastCrit ? 3.5 : isExact ? 3 : 2,
      life: 0.12,
    };

    // Impact splatter particles & subtle shake on kills/crits
    this.particles.emitZombieHit(target.x, hitY, killed, isExact);
    if (killed || isFastCrit) {
      this.triggerScreenShake(killed ? 0.12 : 0.08, killed ? 2.5 : 1.5);
    }

    const label = isFastCrit
      ? `-${damage} FAST!`
      : isExact
        ? `-${damage}`
        : `-${damage} TYPO`;
    const color = isFastCrit ? '#38bdf8' : isExact ? '#4ade80' : '#fbbf24';
    this.spawnFloatingText(label, target.x, this.groundY - target.drawHeight - 10, color, isFastCrit ? 1.15 : 1);

    if (killed) {
      this.kills += 1;
      this.spawnFloatingText(
        `+${target.killScore}`,
        target.x,
        this.groundY - target.drawHeight - 28,
        '#facc15',
        1,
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

  private triggerScreenShake(duration: number, magnitude: number): void {
    this.screenShakeTimer = Math.max(this.screenShakeTimer, duration);
    this.screenShakeMagnitude = Math.max(this.screenShakeMagnitude, magnitude);
  }

  private showBanner(title: string, subtitle: string, duration = 2.0): void {
    this.bannerText = title;
    this.bannerSubtext = subtitle;
    this.bannerTimer = duration;
  }

  private spawnFloatingText(text: string, x: number, y: number, color: string, scale = 1): void {
    this.floatingTexts.push({
      text,
      x,
      y,
      color,
      life: 0.9,
      maxLife: 0.9,
      scale,
    });
  }

  private emitHud(): void {
    this.hooks.onHudChange?.({
      hp: this.hp,
      maxHp: this.maxHp,
      wave: this.waveManager.wave,
      kills: this.kills,
      mode: this.mode,
    });
  }

  private update(dt: number): void {
    if (this.mode === 'paused') {
      return;
    }

    this.elapsed += dt;

    // Drift background clouds
    for (const c of this.clouds) {
      c.x -= c.speed * dt;
      if (c.x + c.w < 0) {
        c.x = this.pixelCanvas.width + 20;
      }
    }

    if (this.mode === 'title') {
      return;
    }

    if (this.soldierShootTimer > 0) {
      this.soldierShootTimer = Math.max(0, this.soldierShootTimer - dt);
    }
    if (this.soldierRecoilOffset < 0) {
      this.soldierRecoilOffset = Math.min(0, this.soldierRecoilOffset + 24 * dt);
    }
    if (this.soldierHurtTimer > 0) {
      this.soldierHurtTimer = Math.max(0, this.soldierHurtTimer - dt);
    }
    if (this.hurtVignetteAlpha > 0) {
      this.hurtVignetteAlpha = Math.max(0, this.hurtVignetteAlpha - dt * 1.6);
    }
    if (this.screenShakeTimer > 0) {
      this.screenShakeTimer = Math.max(0, this.screenShakeTimer - dt);
      if (this.screenShakeTimer === 0) {
        this.screenShakeMagnitude = 0;
      }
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

    this.particles.update(dt, this.groundY);

    // Update floating damage texts
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.life -= dt;
      ft.y -= 28 * dt;
      if (ft.life <= 0) {
        this.floatingTexts.splice(i, 1);
      }
    }

    if (this.mode !== 'playing') {
      return;
    }

    // Update zombies & collect bite damage
    let totalDamageToSoldier = 0;
    let livingCount = 0;

    for (let i = this.zombies.length - 1; i >= 0; i--) {
      const z = this.zombies[i];
      const biteDmg = z.update(dt, this.zombieStopX, this.mode === 'playing');
      totalDamageToSoldier += biteDmg;

      if (z.isAlive) {
        livingCount += 1;
      } else if (z.isExpired) {
        this.zombies.splice(i, 1);
      }
    }

    if (totalDamageToSoldier > 0) {
      this.hp = Math.max(0, this.hp - totalDamageToSoldier);
      this.soldierHurtTimer = 0.34;
      this.hurtVignetteAlpha = 0.55;
      this.triggerScreenShake(0.2, 4);
      this.particles.emitSoldierHurt(this.soldierX + 12, this.groundY - 56);
      this.spawnFloatingText(
        `-${totalDamageToSoldier} HP`,
        this.soldierX,
        this.groundY - 116,
        '#f87171',
        1.1,
      );

      if (this.hp <= 0) {
        this.mode = 'gameover';
        this.hooks.onGameOver?.();
      } else {
        this.hooks.onSoldierHurt?.();
      }
      this.emitHud();
    }

    if (this.mode !== 'playing') return;

    // Advance wave spawning
    const waveEvent = this.waveManager.update(dt, livingCount, this.spawnX);
    if (waveEvent.spawned) {
      this.zombies.push(waveEvent.spawned);
    }
    if (waveEvent.waveCleared !== undefined) {
      const healed = Math.min(15, this.maxHp - this.hp);
      if (healed > 0) {
        this.hp += healed;
        this.spawnFloatingText(`+${healed} HP`, this.soldierX, this.groundY - 116, '#4ade80', 1.1);
      }
      this.particles.emitWaveClear(this.pixelCanvas.width / 2, 110);
      this.hooks.onWaveClear?.();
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
      const mag = this.screenShakeMagnitude;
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

    // Twinkling pixel stars
    const stars = [
      [48, 28], [125, 52], [216, 24], [325, 44],
      [424, 32], [517, 58], [590, 26], [170, 82], [468, 90], [290, 72],
    ];
    for (let i = 0; i < stars.length; i++) {
      const [sx, sy] = stars[i];
      const twinkle = Math.sin(this.elapsed * 2.5 + i * 1.7) > -0.35;
      ctx.fillStyle = twinkle ? '#e2e8f0' : '#64748b';
      ctx.fillRect(sx, sy, 2, 2);
    }

    // Moon with subtle halo
    ctx.fillStyle = 'rgba(226, 232, 240, 0.08)';
    ctx.fillRect(538, 24, 36, 36);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(544, 30, 24, 24);
    ctx.fillStyle = '#0f1629';
    ctx.fillRect(555, 30, 13, 13);

    // Drifting pixel clouds
    ctx.fillStyle = 'rgba(30, 41, 68, 0.72)';
    for (const c of this.clouds) {
      const cx = Math.round(c.x);
      ctx.fillRect(cx, c.y, c.w, c.h);
      ctx.fillRect(cx + 10, c.y - 4, c.w - 22, 4);
    }

    // Distant silhouette skyline with warm lit pixel windows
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
    for (let bi = 0; bi < buildings.length; bi++) {
      const [bx, by, bw, bh] = buildings[bi];
      ctx.fillStyle = '#131b2e';
      ctx.fillRect(bx, by, bw, bh);

      // Lit pixel windows
      ctx.fillStyle = '#eab308';
      for (let wy = by + 8; wy < this.groundY - 12; wy += 12) {
        for (let wx = bx + 6; wx < bx + bw - 8; wx += 10) {
          if ((wx + wy + bi * 7) % 3 === 0) {
            ctx.fillRect(wx, wy, 4, 4);
          }
        }
      }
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

    // Pixel-art sandbag barricade marking the defense line
    this.renderBarricade(ctx, this.barricadeX, this.groundY + 6);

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

    // 6. Pixel-art particles
    this.particles.render(ctx);

    // 7. Floating damage / verdict / streak numbers
    ctx.textAlign = 'center';
    for (const ft of this.floatingTexts) {
      ctx.globalAlpha = Math.max(0, ft.life / ft.maxLife);
      const fontSize = Math.round(13 * ft.scale);
      ctx.font = `bold ${fontSize}px monospace`;
      ctx.fillStyle = '#0b0e17';
      ctx.fillText(ft.text, Math.round(ft.x) + 1, Math.round(ft.y) + 1);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, Math.round(ft.x), Math.round(ft.y));
    }
    ctx.globalAlpha = 1;

    // 8. Wave announcement banner
    if (this.bannerTimer > 0 && this.mode === 'playing') {
      this.renderWaveBanner(ctx, width);
    }

    ctx.restore();

    // 9. Hurt / Low-HP red edge vignette (unshaken overlay)
    const lowHpPulse =
      this.mode === 'playing' && this.hp <= 25 ? 0.16 + Math.sin(this.elapsed * 7) * 0.08 : 0;
    const redAlpha = Math.max(this.hurtVignetteAlpha, lowHpPulse);
    if (redAlpha > 0.01) {
      ctx.save();
      ctx.strokeStyle = `rgba(239, 68, 68, ${redAlpha.toFixed(3)})`;
      ctx.lineWidth = 14;
      ctx.strokeRect(0, 0, width, height);
      ctx.restore();
    }
  }

  private renderBarricade(ctx: CanvasRenderingContext2D, x: number, groundY: number): void {
    // Ground shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.fillRect(x - 12, groundY - 2, 26, 4);

    // Bottom row of sandbags
    ctx.fillStyle = '#786246';
    ctx.fillRect(x - 10, groundY - 8, 12, 7);
    ctx.fillRect(x + 1, groundY - 8, 12, 7);
    ctx.fillStyle = '#9c8360';
    ctx.fillRect(x - 9, groundY - 7, 9, 2);
    ctx.fillRect(x + 2, groundY - 7, 9, 2);

    // Top sandbag
    ctx.fillStyle = '#8b7355';
    ctx.fillRect(x - 5, groundY - 14, 13, 7);
    ctx.fillStyle = '#b09673';
    ctx.fillRect(x - 4, groundY - 13, 10, 2);
  }

  private renderSoldier(ctx: CanvasRenderingContext2D): void {
    const dead = this.mode === 'gameover';
    let frameKey = 'soldado predeterminado';
    if (dead) {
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
    const recoil = Math.round(this.soldierRecoilOffset);
    const footY = dead ? this.groundY + 14 : this.groundY + 6 + bob;

    this.drawGroundSprite(ctx, frame, this.soldierX + hurtOffset + recoil, footY, 114);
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

    ctx.fillStyle = 'rgba(11, 14, 23, 0.78)';
    ctx.fillRect(width / 2 - 146, 56, 292, 46);
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 2;
    ctx.strokeRect(width / 2 - 146, 56, 292, 46);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#fef08a';
    ctx.font = 'bold 16px monospace';
    ctx.fillText(this.bannerText, width / 2, 76);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = 'bold 10px monospace';
    ctx.fillText(this.bannerSubtext, width / 2, 93);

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
