import { GameLoop } from './GameLoop';
import { PixelCanvas } from './PixelCanvas';
import { SpriteAtlas, type CleanedFrame } from './SpriteAtlas';
import type { AnswerVerdict } from '../flags/flagEvaluator';

export interface GameHooks {
  onFps?: (fps: number) => void;
}

interface FloatingText {
  text: string;
  x: number;
  y: number;
  color: string;
  life: number;
  maxLife: number;
}

/**
 * Core game controller.
 * Renders the pixel-perfect scene, Soldier/Zombie sprites, and Step 2 shot feedback.
 * Step 3 will add full horizontal zombie waves, HP bars, and Game Over.
 */
export class Game {
  private readonly pixelCanvas: PixelCanvas;
  private readonly loop: GameLoop;

  private soldierAtlas: SpriteAtlas | null = null;
  private zombieAtlas: SpriteAtlas | null = null;

  private elapsed = 0;
  private readonly groundY = 236;
  private attackFlashTimer = 0;
  private lastShotVerdict: AnswerVerdict | null = null;
  private floatingTexts: FloatingText[] = [];

  constructor(canvas: HTMLCanvasElement, hooks: GameHooks = {}) {
    this.pixelCanvas = new PixelCanvas(canvas, 640, 360);
    this.loop = new GameLoop(
      (dt) => this.update(dt),
      () => this.render(),
      hooks.onFps,
    );
    void this.loadSprites();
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

  /** Trigger visual shot feedback based on the flag answer verdict */
  triggerShot(verdict: AnswerVerdict, damage: number): void {
    this.lastShotVerdict = verdict;

    if (verdict === 'exact') {
      this.attackFlashTimer = 0.28;
      this.spawnFloatingText(`-${damage}`, 506, this.groundY - 108, '#4ade80');
    } else if (verdict === 'typo') {
      this.attackFlashTimer = 0.22;
      this.spawnFloatingText(`-${damage} TYPO`, 496, this.groundY - 108, '#fbbf24');
    } else {
      this.attackFlashTimer = 0;
      this.spawnFloatingText('MISS', 506, this.groundY - 108, '#f87171');
    }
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

  private update(dt: number): void {
    this.elapsed += dt;
    if (this.attackFlashTimer > 0) {
      this.attackFlashTimer = Math.max(0, this.attackFlashTimer - dt);
    }

    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.life -= dt;
      ft.y -= 28 * dt;
      if (ft.life <= 0) {
        this.floatingTexts.splice(i, 1);
      }
    }
  }

  private render(): void {
    const { ctx, width, height } = this.pixelCanvas;
    ctx.imageSmoothingEnabled = false;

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
    const isFiring = this.attackFlashTimer > 0;
    const soldierState = isFiring ? 'soldado disparando' : 'soldado predeterminado';
    const soldierFrame = this.soldierAtlas?.getFrame(soldierState);
    if (soldierFrame) {
      const bob = isFiring ? 0 : Math.floor(Math.sin(this.elapsed * 4) > 0 ? 0 : 1);
      this.drawGroundSprite(ctx, soldierFrame, 108, this.groundY + 6 + bob, 114);
    }

    // 4. Zombie (right side — reacts to exact/typo shots)
    const zombieState = isFiring ? 'zombie balazo' : 'zombie comun';
    const zombieFrame = this.zombieAtlas?.getFrame(zombieState);
    if (zombieFrame) {
      const bob = isFiring ? 0 : Math.floor(Math.sin(this.elapsed * 3.5 + 1) > 0 ? 0 : 1);
      const knockback = isFiring ? (this.lastShotVerdict === 'exact' ? 6 : 3) : 0;
      this.drawGroundSprite(ctx, zombieFrame, 512 + knockback, this.groundY + 6 + bob, 112);
    }

    // Tracer line on hit
    if (this.attackFlashTimer > 0.14) {
      ctx.fillStyle = this.lastShotVerdict === 'exact' ? '#fef08a' : '#fdba74';
      const thickness = this.lastShotVerdict === 'exact' ? 3 : 2;
      ctx.fillRect(156, this.groundY - 46, 332, thickness);
    }

    // 5. Floating damage / verdict numbers
    ctx.font = 'bold 14px monospace';
    ctx.textAlign = 'center';
    for (const ft of this.floatingTexts) {
      ctx.globalAlpha = Math.max(0, ft.life / ft.maxLife);
      ctx.fillStyle = '#0b0e17';
      ctx.fillText(ft.text, Math.round(ft.x) + 1, Math.round(ft.y) + 1);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, Math.round(ft.x), Math.round(ft.y));
    }
    ctx.globalAlpha = 1;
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
