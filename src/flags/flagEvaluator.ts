import { COUNTRIES, type Country } from './countries';

export type AnswerVerdict = 'exact' | 'typo' | 'miss';

export interface EvaluationResult {
  verdict: AnswerVerdict;
  /** Final damage dealt to the closest zombie (0 on miss) */
  damage: number;
  /** Extra damage granted for fast typing on an exact hit */
  speedBonus: number;
  /** Best Levenshtein edit distance to the target country */
  distance: number;
  /** True when the player typed the exact name of a different country */
  confusedWith?: string;
}

/** Normalizes country text: lowercase, no diacritics, '&' -> 'and', punctuation -> spaces */
export function normalizeCountryName(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Standard Levenshtein edit distance */
export function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  let prev = new Array<number>(b.length + 1);
  let curr = new Array<number>(b.length + 1);

  for (let j = 0; j <= b.length; j++) {
    prev[j] = j;
  }

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= b.length; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(
        prev[j] + 1, // deletion
        curr[j - 1] + 1, // insertion
        prev[j - 1] + cost, // substitution
      );
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }

  return prev[b.length];
}

// Precompute normalized name -> Country lookup so we can detect naming a DIFFERENT country
const EXACT_LOOKUP = new Map<string, Country>();
for (const country of COUNTRIES) {
  const candidates = [country.name, ...(country.aliases ?? [])];
  for (const candidate of candidates) {
    const norm = normalizeCountryName(candidate);
    if (norm && !EXACT_LOOKUP.has(norm)) {
      EXACT_LOOKUP.set(norm, country);
    }
  }
}

/** Max allowed edit distance for a spelling mistake ("typo") based on target length */
function maxTypoDistance(targetLength: number): number {
  if (targetLength <= 3) return 0; // Don't fuzzy-match 2-3 letter codes like US/UK/UAE
  if (targetLength <= 6) return 1;
  if (targetLength <= 11) return 2;
  return 3;
}

const BASE_EXACT_DAMAGE = 40;
const BASE_TYPO_DAMAGE = 20;

/**
 * Evaluates a player's typed country answer against the active flag.
 *
 * Rules:
 * - Exact match (canonical name or alias) -> full damage + speed bonus + streak bonus
 * - Typed the exact name of a DIFFERENT country -> miss (0 damage)
 * - Within typo edit distance -> reduced damage (no speed/streak bonus)
 * - Otherwise -> miss (0 damage)
 */
export function evaluateAnswer(
  rawInput: string,
  target: Country,
  responseTimeSeconds: number,
  currentStreak: number,
): EvaluationResult {
  const typed = normalizeCountryName(rawInput);
  if (!typed) {
    return { verdict: 'miss', damage: 0, speedBonus: 0, distance: Infinity };
  }

  const targetCandidates = [target.name, ...(target.aliases ?? [])].map(normalizeCountryName);

  // 1. Exact match against canonical name or any valid alias
  if (targetCandidates.includes(typed)) {
    const speedBonus = computeSpeedBonus(responseTimeSeconds);
    const streakBonus = Math.min(currentStreak, 10) * 3;
    return {
      verdict: 'exact',
      damage: BASE_EXACT_DAMAGE + speedBonus + streakBonus,
      speedBonus,
      distance: 0,
    };
  }

  // 2. If the player typed the exact name of ANOTHER country, treat it as a miss
  const matchedOther = EXACT_LOOKUP.get(typed);
  if (matchedOther && matchedOther.code !== target.code) {
    return {
      verdict: 'miss',
      damage: 0,
      speedBonus: 0,
      distance: levenshteinDistance(typed, targetCandidates[0]),
      confusedWith: matchedOther.name,
    };
  }

  // 3. Check Levenshtein distance for a spelling mistake (typo)
  let bestDistance = Infinity;
  let isTypo = false;

  for (const candidate of targetCandidates) {
    const dist = levenshteinDistance(typed, candidate);
    if (dist < bestDistance) {
      bestDistance = dist;
    }
    const allowed = maxTypoDistance(candidate.length);
    if (allowed > 0 && dist <= allowed) {
      isTypo = true;
    }
  }

  if (isTypo) {
    return {
      verdict: 'typo',
      damage: BASE_TYPO_DAMAGE,
      speedBonus: 0,
      distance: bestDistance,
    };
  }

  // 4. Miss
  return {
    verdict: 'miss',
    damage: 0,
    speedBonus: 0,
    distance: bestDistance,
  };
}

function computeSpeedBonus(responseTimeSeconds: number): number {
  if (responseTimeSeconds <= 2.0) return 20;
  if (responseTimeSeconds <= 3.5) return 12;
  if (responseTimeSeconds <= 5.0) return 6;
  return 0;
}
