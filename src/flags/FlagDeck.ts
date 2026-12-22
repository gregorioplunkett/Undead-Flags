import { COUNTRIES, type Country } from './countries';

/**
 * Shuffle-bag deck of world flags so every country appears once before reshuffling,
 * without repeating the same flag back-to-back across deck boundaries.
 */
export class FlagDeck {
  private bag: Country[] = [];
  private lastCode: string | null = null;

  constructor(private readonly pool: readonly Country[] = COUNTRIES) {
    this.refill();
  }

  next(): Country {
    if (this.bag.length === 0) {
      this.refill();
    }
    const picked = this.bag.pop()!;
    this.lastCode = picked.code;
    return picked;
  }

  get totalCountries(): number {
    return this.pool.length;
  }

  private refill(): void {
    this.bag = [...this.pool];
    // Fisher-Yates shuffle
    for (let i = this.bag.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = this.bag[i];
      this.bag[i] = this.bag[j];
      this.bag[j] = tmp;
    }
    // Avoid immediate repeat of the last dealt flag after reshuffle
    if (this.bag.length > 1 && this.bag[this.bag.length - 1].code === this.lastCode) {
      const swapIdx = 0;
      const tmp = this.bag[this.bag.length - 1];
      this.bag[this.bag.length - 1] = this.bag[swapIdx];
      this.bag[swapIdx] = tmp;
    }
  }
}
