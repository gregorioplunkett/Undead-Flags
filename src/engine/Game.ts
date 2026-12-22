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

  returnToTitle(): void {
    this.hp = this.maxHp;
    this.kills = 0;
    this.mode = 'title';
    this.zombies = [];
    this.floatingTexts = [];
    this.particles.clear();
    this.tracer = null;
    this.soldierShootTimer = 0;
    this.soldierRecoilOffset = 0;
    this.soldierHurtTimer = 0;
    this.screenShakeTimer = 0;
    this.hurtVignetteAlpha = 0;
    this.bannerTimer = 0;
    this.waveManager.reset();
    this.emitHud();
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

    // 1. Post-apocalyptic war-zone sky, ruined skyline & burning building
    this.renderWarzoneBackground(ctx, width);

    // 2. Battle-scarred road & rubble ground plane
    this.renderWarzoneRoad(ctx, width, height);

    // Pixel-art sandbag & barbed-wire barricade marking the defense line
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

  private renderWarzoneBackground(ctx: CanvasRenderingContext2D, width: number): void {
    // 1. Smoky war-zone sky bands (soot -> charred plum -> ember horizon)
    ctx.fillStyle = '#120d14';
    ctx.fillRect(0, 0, width, 66);
    ctx.fillStyle = '#1f151b';
    ctx.fillRect(0, 66, width, 62);
    ctx.fillStyle = '#331d1d';
    ctx.fillRect(0, 128, width, 62);
    ctx.fillStyle = '#4f241c';
    ctx.fillRect(0, 190, width, this.groundY - 190);

    // Distant flickering horizon glow behind the burning ruin
    const firePulse = 0.85 + Math.sin(this.elapsed * 9.5) * 0.15;
    ctx.fillStyle = `rgba(234, 88, 12, ${(0.18 * firePulse).toFixed(3)})`;
    ctx.fillRect(284, 114, 184, 122);
    ctx.fillStyle = `rgba(249, 115, 22, ${(0.14 * firePulse).toFixed(3)})`;
    ctx.fillRect(322, 134, 108, 102);

    // Pale hazy moon veiled by smoke
    ctx.fillStyle = 'rgba(254, 215, 170, 0.09)';
    ctx.fillRect(540, 22, 34, 34);
    ctx.fillStyle = '#fde68a';
    ctx.fillRect(546, 28, 22, 22);
    ctx.fillStyle = '#120d14';
    ctx.fillRect(556, 28, 12, 12);

    // Ash & smoke clouds drifting across the sky
    ctx.fillStyle = 'rgba(38, 28, 34, 0.78)';
    for (const c of this.clouds) {
      const cx = Math.round(c.x);
      ctx.fillRect(cx, c.y, c.w, c.h);
      ctx.fillRect(cx + 10, c.y - 4, c.w - 22, 4);
      ctx.fillRect(cx + 6, c.y + c.h, c.w - 16, 3);
    }

    // 2. Far background ruined silhouette layer
    ctx.fillStyle = '#1c1317';
    const farRuins = [
      [12, 166, 46, 70],
      [96, 154, 38, 82],
      [218, 160, 52, 76],
      [430, 152, 44, 84],
      [548, 162, 54, 74],
    ];
    for (const [rx, ry, rw, rh] of farRuins) {
      ctx.fillRect(rx, ry, rw, rh);
      // Jagged blasted roofline cutout
      ctx.fillStyle = '#331d1d';
      ctx.fillRect(rx + 6, ry, 10, 6);
      ctx.fillRect(rx + rw - 14, ry, 8, 10);
      ctx.fillStyle = '#1c1317';
    }

    // 3. Midground war-torn buildings (jagged roofs, exposed rebar, broken windows)
    const ruins = [
      { x: 0, y: 174, w: 54, h: 62, notchX: 28, notchW: 16, antenna: 12 },
      { x: 58, y: 158, w: 46, h: 78, notchX: 8, notchW: 14, antenna: 34 },
      { x: 112, y: 186, w: 66, h: 50, notchX: 38, notchW: 20, antenna: -1 },
      { x: 186, y: 168, w: 48, h: 68, notchX: 16, notchW: 18, antenna: 6 },
      { x: 248, y: 180, w: 72, h: 56, notchX: 44, notchW: 16, antenna: -1 },
      // x: 344..404 reserved for the main burning building!
      { x: 420, y: 176, w: 62, h: 60, notchX: 10, notchW: 18, antenna: 48 },
      { x: 494, y: 164, w: 58, h: 72, notchX: 30, notchW: 16, antenna: -1 },
      { x: 564, y: 182, w: 76, h: 54, notchX: 18, notchW: 22, antenna: 54 },
    ];

    for (let i = 0; i < ruins.length; i++) {
      const r = ruins[i];
      ctx.fillStyle = '#140f14';
      ctx.fillRect(r.x, r.y, r.w, r.h);

      // Blasted roof chunks & exposed rebar
      ctx.fillStyle = '#331d1d';
      ctx.fillRect(r.x + r.notchX, r.y, r.notchW, 8);
      ctx.fillRect(r.x + r.notchX + 4, r.y + 8, Math.max(4, r.notchW - 8), 4);

      if (r.antenna >= 0) {
        ctx.fillStyle = '#140f14';
        ctx.fillRect(r.x + r.antenna, r.y - 14, 2, 14);
        ctx.fillRect(r.x + r.antenna - 3, r.y - 10, 8, 2);
      }

      // Broken dark/amber-reflected windows
      for (let wy = r.y + 14; wy < this.groundY - 12; wy += 12) {
        for (let wx = r.x + 6; wx < r.x + r.w - 8; wx += 11) {
          const hash = (wx + wy + i * 11) % 5;
          if (hash === 0) {
            // Faint fire reflection in shattered window
            ctx.fillStyle = 'rgba(217, 119, 6, 0.45)';
            ctx.fillRect(wx, wy, 4, 5);
          } else if (hash === 1 || hash === 2) {
            // Dark hollow broken window
            ctx.fillStyle = '#26181c';
            ctx.fillRect(wx, wy, 5, 5);
          }
        }
      }
    }

    // 4. Main Burning Building (x=344..404, roof at y=148) with animated flames & smoke!
    this.renderBurningBuilding(ctx, 344, 148, 60, this.groundY - 148);

    // 5. Rubble mounds along the base of the skyline
    ctx.fillStyle = '#1a1417';
    for (let x = 0; x < width; x += 42) {
      const moundH = 4 + ((x * 13) % 7);
      ctx.fillRect(x, this.groundY - moundH, 24, moundH);
      ctx.fillRect(x + 6, this.groundY - moundH - 3, 12, 3);
    }

    // 6. Drifting ambient ash & glowing embers across the sky
    for (let i = 0; i < 16; i++) {
      const speedX = 14 + (i % 5) * 6;
      const speedY = 8 + (i % 4) * 5;
      const ex = ((i * 53 - this.elapsed * speedX) % width + width) % width;
      const ey = ((i * 29 - this.elapsed * speedY) % (this.groundY - 10) + (this.groundY - 10)) % (this.groundY - 10);
      const isEmber = i % 3 !== 0;
      ctx.fillStyle = isEmber
        ? i % 2 === 0
          ? '#fb923c'
          : '#facc15'
        : '#9ca3af';
      ctx.fillRect(Math.round(ex), Math.round(ey), 2, 2);
    }
  }

  private renderBurningBuilding(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
  ): void {
    // Rising dark pixel smoke plume billowing diagonally up-left
    for (let i = 0; i < 14; i++) {
      const cycle = ((this.elapsed * 0.55 + i / 14) % 1);
      const smokeX = Math.round(x + w * 0.52 - cycle * 58 + Math.sin(this.elapsed * 2.2 + i) * 5);
      const smokeY = Math.round(y - 12 - cycle * 118);
      const size = Math.round(8 + cycle * 14);
      const alpha = (1 - cycle) * 0.52;
      ctx.fillStyle = `rgba(24, 18, 22, ${alpha.toFixed(3)})`;
      ctx.fillRect(smokeX - Math.round(size / 2), smokeY, size, Math.round(size * 0.8));
    }

    // Charred building silhouette
    ctx.fillStyle = '#120c10';
    ctx.fillRect(x, y, w, h);

    // Warm orange edge rim-light on the ruined upper walls from the fire
    ctx.fillStyle = 'rgba(234, 88, 12, 0.35)';
    ctx.fillRect(x, y, w, 4);
    ctx.fillRect(x + 2, y + 4, 2, 28);
    ctx.fillRect(x + w - 4, y + 4, 2, 28);

    // Shattered top roofline teeth
    ctx.fillStyle = '#331d1d';
    ctx.fillRect(x + 10, y, 14, 7);
    ctx.fillRect(x + 36, y, 12, 9);

    // Animated rooftop flames spanning the broken roof
    this.renderPixelFlames(ctx, x + 4, y + 4, w - 8, 28, 12, 0);

    // Two blown-out upper windows actively engulfed in flames
    const burningWindows = [
      { wx: x + 10, wy: y + 22, ww: 14, wh: 14, phase: 1.4 },
      { wx: x + 36, wy: y + 32, ww: 14, wh: 14, phase: 3.1 },
    ];
    for (const bw of burningWindows) {
      ctx.fillStyle = '#7c2d12';
      ctx.fillRect(bw.wx, bw.wy, bw.ww, bw.wh);
      this.renderPixelFlames(ctx, bw.wx + 1, bw.wy + bw.wh, bw.ww - 2, 16, 4, bw.phase);
    }

    // Lower dark/smoldering windows
    for (let wy = y + 54; wy < this.groundY - 10; wy += 14) {
      ctx.fillStyle = '#291718';
      ctx.fillRect(x + 10, wy, 10, 7);
      ctx.fillRect(x + 26, wy, 10, 7);
      ctx.fillRect(x + 42, wy, 10, 7);
    }

    // Rising bright fire sparks above the burning roof
    for (let i = 0; i < 8; i++) {
      const cycle = (this.elapsed * 0.9 + i * 0.13) % 1;
      const sx = Math.round(x + 8 + ((i * 19) % (w - 16)) - cycle * 18 + Math.sin(this.elapsed * 6 + i) * 3);
      const sy = Math.round(y - 6 - cycle * 64);
      ctx.fillStyle = cycle < 0.45 ? '#fef08a' : '#f97316';
      ctx.globalAlpha = 1 - cycle;
      ctx.fillRect(sx, sy, 2, 2);
    }
    ctx.globalAlpha = 1;
  }

  /**
   * Draws multi-layered flickering pixel-art flames anchored at baseY.
   */
  private renderPixelFlames(
    ctx: CanvasRenderingContext2D,
    startX: number,
    baseY: number,
    width: number,
    maxHeight: number,
    columns: number,
    phaseOffset: number,
  ): void {
    const colW = Math.max(2, Math.floor(width / columns));
    const stepTime = Math.floor(this.elapsed * 14); // Stepped 14fps pixel-art flame animation

    for (let i = 0; i < columns; i++) {
      const cx = startX + i * colW;
      const centerBias = 1 - Math.abs((i + 0.5) / columns - 0.5) * 1.15;
      const wave1 = Math.sin(stepTime * 0.75 + i * 1.3 + phaseOffset);
      const wave2 = Math.cos(stepTime * 1.25 - i * 0.9 + phaseOffset);
      const intensity = Math.max(0.22, Math.min(1, centerBias * 0.72 + (wave1 * 0.22 + wave2 * 0.16) + 0.25));

      const outerH = Math.max(4, Math.round(maxHeight * intensity));
      const midH = Math.max(3, Math.round(outerH * 0.72));
      const coreH = Math.max(2, Math.round(outerH * 0.42));

      // Outer deep red-orange flame
      ctx.fillStyle = '#dc2626';
      ctx.fillRect(cx, baseY - outerH, colW, outerH);

      // Mid bright orange flame
      ctx.fillStyle = '#f97316';
      ctx.fillRect(cx, baseY - midH, colW, midH);

      // Inner golden-yellow core
      ctx.fillStyle = '#facc15';
      ctx.fillRect(cx, baseY - coreH, colW, coreH);

      // Hot pale-yellow tip flicker on tallest tongues
      if (intensity > 0.72 && (stepTime + i) % 2 === 0) {
        ctx.fillStyle = '#fef08a';
        ctx.fillRect(cx, baseY - outerH - 2, Math.max(2, colW - 1), 2);
      }
    }
  }

  private renderWarzoneRoad(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    // Cracked dark asphalt
    ctx.fillStyle = '#29292e';
    ctx.fillRect(0, this.groundY, width, height - this.groundY);

    // Scorched dirt & dead weeds curb strip
    ctx.fillStyle = '#3b2f26';
    ctx.fillRect(0, this.groundY, width, 6);
    ctx.fillStyle = '#524133';
    for (let x = 0; x < width; x += 18) {
      ctx.fillRect(x, this.groundY, 8, 2);
    }

    // Faded cracked yellow road dashes
    ctx.fillStyle = '#78663a';
    for (let x = 10; x < width; x += 40) {
      ctx.fillRect(x, this.groundY + 22, 16, 3);
      ctx.fillStyle = '#29292e';
      ctx.fillRect(x + 7, this.groundY + 22, 2, 3); // weathered crack
      ctx.fillStyle = '#78663a';
    }

    // Asphalt cracks & small debris pebbles
    ctx.fillStyle = '#18181b';
    const cracks = [
      [82, 12, 14, 2],
      [94, 14, 6, 2],
      [218, 30, 18, 2],
      [340, 15, 12, 2],
      [462, 28, 16, 2],
      [560, 14, 14, 2],
    ];
    for (const [cx, cy, cw, ch] of cracks) {
      ctx.fillRect(cx, this.groundY + cy, cw, ch);
    }

    ctx.fillStyle = '#4b4846';
    for (let x = 24; x < width; x += 58) {
      ctx.fillRect(x, this.groundY + 8, 4, 3);
      ctx.fillRect(x + 28, this.groundY + 34, 3, 2);
    }
  }

  private renderBarricade(ctx: CanvasRenderingContext2D, x: number, groundY: number): void {
    // Barbed-wire wooden X-post behind the sandbags
    ctx.fillStyle = '#4a3728';
    ctx.fillRect(x - 14, groundY - 22, 3, 20);
    ctx.fillRect(x + 12, groundY - 22, 3, 20);
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(x - 15, groundY - 19, 31, 2);
    ctx.fillRect(x - 15, groundY - 14, 31, 1);
    // Tiny pixel barbs
    ctx.fillStyle = '#cbd5e1';
    for (let bx = x - 11; bx <= x + 10; bx += 7) {
      ctx.fillRect(bx, groundY - 20, 2, 4);
    }

    // Ground shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
    ctx.fillRect(x - 13, groundY - 2, 28, 4);

    // Bottom row of sandbags
    ctx.fillStyle = '#6b563c';
    ctx.fillRect(x - 10, groundY - 8, 12, 7);
    ctx.fillRect(x + 1, groundY - 8, 12, 7);
    ctx.fillStyle = '#8f7656';
    ctx.fillRect(x - 9, groundY - 7, 9, 2);
    ctx.fillRect(x + 2, groundY - 7, 9, 2);

    // Top sandbag
    ctx.fillStyle = '#7c6548';
    ctx.fillRect(x - 5, groundY - 14, 13, 7);
    ctx.fillStyle = '#a38967';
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
