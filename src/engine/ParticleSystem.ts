export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
  gravity: number;
  bounce: number;
}

/**
 * Lightweight pixel-art particle emitter for muzzle sparks, brass shell casings,
 * zombie hit splatters, soldier hurt scratches, and wave-clear sparks.
 */
export class ParticleSystem {
  private particles: Particle[] = [];

  clear(): void {
    this.particles = [];
  }

  /** Ejects a golden shell casing + muzzle sparks when the soldier fires */
  emitShot(muzzleX: number, muzzleY: number, strong: boolean): void {
    // Brass shell casing ejecting backward and bouncing on the road
    this.particles.push({
      x: muzzleX - 18,
      y: muzzleY - 2,
      vx: -36 - Math.random() * 28,
      vy: -78 - Math.random() * 28,
      size: 2,
      color: '#facc15',
      life: 0.9,
      maxLife: 0.9,
      gravity: 340,
      bounce: 0.42,
    });

    // Muzzle flash sparks
    const sparkCount = strong ? 7 : 4;
    for (let i = 0; i < sparkCount; i++) {
      this.particles.push({
        x: muzzleX,
        y: muzzleY + (Math.random() - 0.5) * 4,
        vx: 70 + Math.random() * 110,
        vy: (Math.random() - 0.5) * 65,
        size: Math.random() < 0.5 ? 2 : 3,
        color: i % 2 === 0 ? '#fef08a' : '#fb923c',
        life: 0.14 + Math.random() * 0.12,
        maxLife: 0.26,
        gravity: 40,
        bounce: 0,
      });
    }

    // Small rising gunsmoke puff
    for (let i = 0; i < 3; i++) {
      this.particles.push({
        x: muzzleX + 2 + Math.random() * 4,
        y: muzzleY - 2,
        vx: 10 + Math.random() * 16,
        vy: -18 - Math.random() * 18,
        size: 3,
        color: '#94a3b8',
        life: 0.35 + Math.random() * 0.2,
        maxLife: 0.55,
        gravity: -12,
        bounce: 0,
      });
    }
  }

  /** Blood & impact burst when a bullet hits a zombie */
  emitZombieHit(x: number, y: number, killed: boolean, strong: boolean): void {
    const count = killed ? 22 : strong ? 12 : 7;
    const colors = killed
      ? ['#dc2626', '#991b1b', '#65a30d', '#facc15']
      : ['#ef4444', '#b91c1c', '#84cc16'];

    for (let i = 0; i < count; i++) {
      const speedX = 35 + Math.random() * (killed ? 130 : 95);
      const speedY = -45 - Math.random() * (killed ? 110 : 75);
      this.particles.push({
        x: x + (Math.random() - 0.5) * 10,
        y: y + (Math.random() - 0.5) * 14,
        vx: killed ? (Math.random() - 0.25) * speedX * 1.4 : speedX,
        vy: speedY,
        size: Math.random() < 0.45 ? 3 : 2,
        color: colors[Math.floor(Math.random() * colors.length)],
        life: 0.42 + Math.random() * 0.35,
        maxLife: 0.77,
        gravity: 300,
        bounce: 0.25,
      });
    }
  }

  /** Red impact particles when a zombie hits the soldier */
  emitSoldierHurt(x: number, y: number): void {
    for (let i = 0; i < 12; i++) {
      this.particles.push({
        x: x + (Math.random() - 0.5) * 12,
        y: y + (Math.random() - 0.5) * 16,
        vx: -25 - Math.random() * 75,
        vy: -35 - Math.random() * 70,
        size: Math.random() < 0.5 ? 3 : 2,
        color: i % 3 === 0 ? '#fca5a5' : '#ef4444',
        life: 0.35 + Math.random() * 0.25,
        maxLife: 0.6,
        gravity: 260,
        bounce: 0.2,
      });
    }
  }

  /** Subtle golden celebration sparks on wave clear */
  emitWaveClear(centerX: number, y: number): void {
    const colors = ['#facc15', '#4ade80', '#38bdf8', '#fef08a'];
    for (let i = 0; i < 18; i++) {
      this.particles.push({
        x: centerX + (Math.random() - 0.5) * 180,
        y: y + (Math.random() - 0.5) * 20,
        vx: (Math.random() - 0.5) * 70,
        vy: -55 - Math.random() * 75,
        size: Math.random() < 0.5 ? 2 : 3,
        color: colors[Math.floor(Math.random() * colors.length)],
        life: 0.65 + Math.random() * 0.4,
        maxLife: 1.05,
        gravity: 130,
        bounce: 0,
      });
    }
  }

  update(dt: number, groundY: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }

      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;

      if (p.bounce > 0 && p.y >= groundY + 4) {
        p.y = groundY + 4;
        p.vy = -p.vy * p.bounce;
        p.vx *= 0.68;
      }
    }
  }

  render(ctx: CanvasRenderingContext2D): void {
    for (const p of this.particles) {
      const alpha = Math.max(0, Math.min(1, p.life / p.maxLife));
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
    }
    ctx.globalAlpha = 1;
  }
}
