/**
 * Manages a fixed low-resolution logical pixel canvas (16:9)
 * rendered crisp without anti-aliasing so pixel-art stays sharp at any screen size.
 */
export class PixelCanvas {
  readonly width: number;
  readonly height: number;
  readonly ctx: CanvasRenderingContext2D;

  constructor(canvas: HTMLCanvasElement, logicalWidth = 480, logicalHeight = 270) {
    this.width = logicalWidth;
    this.height = logicalHeight;

    canvas.width = logicalWidth;
    canvas.height = logicalHeight;

    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) {
      throw new Error('Could not acquire 2D rendering context');
    }

    ctx.imageSmoothingEnabled = false;
    this.ctx = ctx;
  }

  clear(color = '#141926'): void {
    this.ctx.fillStyle = color;
    this.ctx.fillRect(0, 0, this.width, this.height);
  }
}
