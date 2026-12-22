export type FrameCallback = (dt: number) => void;
export type FpsCallback = (fps: number) => void;

/**
 * Fixed-safety requestAnimationFrame loop with clamped delta-time (in seconds).
 */
export class GameLoop {
  private rafId: number | null = null;
  private lastTimestamp = 0;
  private running = false;

  private fpsAccumulator = 0;
  private fpsFrames = 0;

  private readonly maxDeltaSeconds = 0.05; // Clamp to avoid huge jumps after tab switch

  constructor(
    private readonly onUpdate: FrameCallback,
    private readonly onRender: () => void,
    private readonly onFps?: FpsCallback,
  ) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastTimestamp = performance.now();
    this.rafId = requestAnimationFrame(this.tick);
  }

  stop(): void {
    if (!this.running) return;
    this.running = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private tick = (now: number): void => {
    if (!this.running) return;

    const rawDt = (now - this.lastTimestamp) / 1000;
    this.lastTimestamp = now;
    const dt = Math.min(Math.max(rawDt, 0), this.maxDeltaSeconds);

    this.onUpdate(dt);
    this.onRender();

    // Update FPS readout twice per second
    this.fpsAccumulator += rawDt;
    this.fpsFrames += 1;
    if (this.fpsAccumulator >= 0.5) {
      const fps = Math.round(this.fpsFrames / this.fpsAccumulator);
      this.onFps?.(fps);
      this.fpsAccumulator = 0;
      this.fpsFrames = 0;
    }

    this.rafId = requestAnimationFrame(this.tick);
  };
}
