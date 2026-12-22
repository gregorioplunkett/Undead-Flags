interface AtlasFrameRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface AtlasJson {
  frames: Record<string, { frame: AtlasFrameRect }>;
  meta: {
    image: string;
  };
}

export interface CleanedFrame {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  /** Distance in pixels from the lowest opaque pixel to the bottom of the frame */
  bottomOffset: number;
}

/**
 * Loads a TexturePacker-style spritesheet (.json + .png),
 * removes solid exterior backgrounds via edge flood-fill (preserving interior whites like eyes/teeth),
 * and caches crisp per-frame canvases ready for fast drawImage().
 */
export class SpriteAtlas {
  private readonly frames = new Map<string, CleanedFrame>();

  private constructor() {}

  static async load(basePath: string, targetHeight = 160): Promise<SpriteAtlas> {
    const atlas = new SpriteAtlas();
    const jsonRes = await fetch(`${basePath}/spritesheet.json`);
    if (!jsonRes.ok) {
      throw new Error(`Failed to load atlas JSON at ${basePath}/spritesheet.json`);
    }
    const data = (await jsonRes.json()) as AtlasJson;

    const img = await SpriteAtlas.loadImage(`${basePath}/${data.meta.image}`);

    for (const [rawKey, entry] of Object.entries(data.frames)) {
      const normalizedKey = SpriteAtlas.normalizeKey(rawKey);
      const cleaned = SpriteAtlas.extractAndCleanFrame(img, entry.frame, targetHeight);
      atlas.frames.set(normalizedKey, cleaned);
    }

    return atlas;
  }

  getFrame(name: string): CleanedFrame | undefined {
    return this.frames.get(SpriteAtlas.normalizeKey(name));
  }

  private static normalizeKey(key: string): string {
    return key.normalize('NFC').trim().toLowerCase();
  }

  private static loadImage(src: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(`Failed to load sprite image: ${src}`));
      img.src = src;
    });
  }

  private static extractAndCleanFrame(
    img: HTMLImageElement,
    rect: AtlasFrameRect,
    targetHeight: number,
  ): CleanedFrame {
    const scale = Math.min(1, targetHeight / rect.h);
    const w = Math.max(1, Math.round(rect.w * scale));
    const h = Math.max(1, Math.round(rect.h * scale));

    const offscreen = document.createElement('canvas');
    offscreen.width = w;
    offscreen.height = h;
    const ctx = offscreen.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      return { canvas: offscreen, width: w, height: h, bottomOffset: 0 };
    }

    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, rect.x, rect.y, rect.w, rect.h, 0, 0, w, h);

    const imageData = ctx.getImageData(0, 0, w, h);
    const pixels = imageData.data;

    // Sample top-left pixel as backdrop reference color
    const bgR = pixels[0];
    const bgG = pixels[1];
    const bgB = pixels[2];
    const bgA = pixels[3];

    // Only run flood-fill removal if the frame actually has an opaque backdrop
    if (bgA > 200) {
      const tolerance = 34;
      const visited = new Uint8Array(w * h);
      const queue = new Int32Array(w * h);
      let head = 0;
      let tail = 0;

      const isBackground = (idx: number): boolean => {
        const p = idx * 4;
        if (pixels[p + 3] === 0) return true;
        const dr = Math.abs(pixels[p] - bgR);
        const dg = Math.abs(pixels[p + 1] - bgG);
        const db = Math.abs(pixels[p + 2] - bgB);
        return dr + dg + db <= tolerance * 3 && dr <= tolerance && dg <= tolerance && db <= tolerance;
      };

      const enqueue = (x: number, y: number): void => {
        if (x < 0 || x >= w || y < 0 || y >= h) return;
        const idx = y * w + x;
        if (visited[idx]) return;
        if (!isBackground(idx)) return;
        visited[idx] = 1;
        queue[tail++] = idx;
      };

      // Seed all 4 borders of the frame
      for (let x = 0; x < w; x++) {
        enqueue(x, 0);
        enqueue(x, h - 1);
      }
      for (let y = 0; y < h; y++) {
        enqueue(0, y);
        enqueue(w - 1, y);
      }

      // BFS flood-fill
      while (head < tail) {
        const idx = queue[head++];
        const p = idx * 4;
        pixels[p + 3] = 0;

        const x = idx % w;
        const y = (idx - x) / w;
        enqueue(x + 1, y);
        enqueue(x - 1, y);
        enqueue(x, y + 1);
        enqueue(x, y - 1);
      }

      ctx.putImageData(imageData, 0, 0);
    }

    // Measure lowest opaque pixel so feet align nicely on the ground plane
    let lowestY = h - 1;
    let found = false;
    for (let y = h - 1; y >= 0 && !found; y--) {
      for (let x = 0; x < w; x++) {
        if (pixels[(y * w + x) * 4 + 3] > 20) {
          lowestY = y;
          found = true;
          break;
        }
      }
    }

    return {
      canvas: offscreen,
      width: w,
      height: h,
      bottomOffset: found ? h - 1 - lowestY : 0,
    };
  }
}
