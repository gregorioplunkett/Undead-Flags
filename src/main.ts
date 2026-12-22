import 'flag-icons/css/flag-icons.min.css';
import './style.css';
import { Game, type GameHudSnapshot } from './engine/Game';
import { FlagDeck } from './flags/FlagDeck';
import { evaluateAnswer, type AnswerVerdict } from './flags/flagEvaluator';
import type { Country } from './flags/countries';

const BEST_SCORE_KEY = 'undead-flags-best-score';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
const fpsValue = document.getElementById('fps-value');
const hpFill = document.getElementById('hp-fill');
const hpValue = document.getElementById('hp-value');
const waveValue = document.getElementById('wave-value');
const streakValue = document.getElementById('streak-value');
const scoreValue = document.getElementById('score-value');
const bestValue = document.getElementById('best-value');
const flagDisplay = document.getElementById('flag-display');
const speedFill = document.getElementById('speed-fill');
const speedLabel = document.getElementById('speed-label');
const answerForm = document.getElementById('answer-form') as HTMLFormElement | null;
const countryInput = document.getElementById('country-input') as HTMLInputElement | null;
const feedbackLine = document.getElementById('feedback-line');

const gameOverOverlay = document.getElementById('gameover-overlay');
const goWave = document.getElementById('go-wave');
const goKills = document.getElementById('go-kills');
const goScore = document.getElementById('go-score');
const goBest = document.getElementById('go-best');
const restartBtn = document.getElementById('restart-btn');

if (!canvas) {
  throw new Error('Missing #game-canvas element');
}

// World flags deck & scoring state
const deck = new FlagDeck();
let currentCountry: Country = deck.next();
let flagShownAt = performance.now();
let streak = 0;
let score = 0;
let bestScore = loadBestScore();
let isGameOver = false;
let inputFlashTimeout: number | null = null;

function loadBestScore(): number {
  try {
    const raw = localStorage.getItem(BEST_SCORE_KEY);
    const parsed = raw ? Number.parseInt(raw, 10) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

function saveBestScore(value: number): void {
  try {
    localStorage.setItem(BEST_SCORE_KEY, String(value));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

function updateScoreHud(): void {
  if (score > bestScore) {
    bestScore = score;
    saveBestScore(bestScore);
  }
  if (streakValue) streakValue.textContent = `${streak}x`;
  if (scoreValue) scoreValue.textContent = String(score);
  if (bestValue) bestValue.textContent = String(bestScore);
}

function handleHudChange(snapshot: GameHudSnapshot): void {
  const hpPct = Math.max(0, Math.min(100, (snapshot.hp / snapshot.maxHp) * 100));
  if (hpFill) {
    hpFill.style.width = `${hpPct}%`;
    hpFill.classList.toggle('warn', hpPct <= 55 && hpPct > 25);
    hpFill.classList.toggle('danger', hpPct <= 25);
  }
  if (hpValue) hpValue.textContent = `${snapshot.hp}/${snapshot.maxHp}`;
  if (waveValue) waveValue.textContent = String(snapshot.wave);

  if (snapshot.isGameOver && !isGameOver) {
    isGameOver = true;
    if (countryInput) {
      countryInput.disabled = true;
      countryInput.blur();
    }
    if (goWave) goWave.textContent = String(snapshot.wave);
    if (goKills) goKills.textContent = String(snapshot.kills);
    if (goScore) goScore.textContent = String(score);
    if (goBest) goBest.textContent = String(bestScore);
    gameOverOverlay?.classList.remove('hidden');
  }
}

const game = new Game(canvas, {
  onFps: (fps) => {
    if (fpsValue) {
      fpsValue.textContent = `${fps} FPS`;
    }
  },
  onHudChange: handleHudChange,
});

function renderCurrentFlag(country: Country): void {
  if (!flagDisplay) return;
  flagDisplay.innerHTML = `<span class="fi fi-${country.code} flag-icon" role="img" aria-label="Flag to identify"></span>`;
}

function dealNextFlag(): void {
  currentCountry = deck.next();
  flagShownAt = performance.now();
  renderCurrentFlag(currentCountry);
}

function flashInput(verdict: AnswerVerdict): void {
  if (!countryInput) return;
  countryInput.classList.remove('flash-exact', 'flash-typo', 'flash-miss');
  void countryInput.offsetWidth;
  countryInput.classList.add(`flash-${verdict}`);

  if (inputFlashTimeout !== null) {
    window.clearTimeout(inputFlashTimeout);
  }
  inputFlashTimeout = window.setTimeout(() => {
    countryInput.classList.remove('flash-exact', 'flash-typo', 'flash-miss');
  }, 350);
}

function restartGame(): void {
  isGameOver = false;
  streak = 0;
  score = 0;
  updateScoreHud();
  gameOverOverlay?.classList.add('hidden');
  if (countryInput) {
    countryInput.disabled = false;
    countryInput.value = '';
    countryInput.focus();
  }
  if (feedbackLine) {
    delete feedbackLine.dataset.verdict;
    feedbackLine.textContent = 'Wave 1 started — type the country name in English to fire!';
  }
  dealNextFlag();
  game.reset();
}

// Initial setup
updateScoreHud();
renderCurrentFlag(currentCountry);
if (feedbackLine) {
  feedbackLine.textContent = `${deck.totalCountries} world flags ready — type the country in English to shoot!`;
}
game.start();

answerForm?.addEventListener('submit', (event) => {
  event.preventDefault();
  if (!countryInput || isGameOver) return;

  const typed = countryInput.value.trim();
  if (!typed) return;

  const elapsedSeconds = (performance.now() - flagShownAt) / 1000;
  const result = evaluateAnswer(typed, currentCountry, elapsedSeconds, streak);
  const nextStreak = result.verdict === 'exact' ? streak + 1 : result.verdict === 'typo' ? streak : 0;
  const attack = game.handleFlagAttack(
    result.verdict,
    result.damage,
    result.speedBonus,
    nextStreak,
  );

  if (result.verdict === 'exact') {
    streak = nextStreak;
    score += result.damage * 10 + attack.killScore;
    const speedTag = result.speedBonus > 0 ? ` (+${result.speedBonus} speed)` : '';
    const killTag = attack.killed ? ' · KILL!' : '';
    if (feedbackLine) {
      feedbackLine.dataset.verdict = 'exact';
      feedbackLine.textContent = `EXACT! ${currentCountry.name} — ${result.damage} DMG${speedTag}${killTag}`;
    }
  } else if (result.verdict === 'typo') {
    streak = nextStreak;
    score += result.damage * 10 + attack.killScore;
    const killTag = attack.killed ? ' · KILL!' : '';
    if (feedbackLine) {
      feedbackLine.dataset.verdict = 'typo';
      feedbackLine.textContent = `TYPO! "${currentCountry.name}" — ${result.damage} DMG (reduced)${killTag}`;
    }
  } else {
    streak = 0;
    if (feedbackLine) {
      feedbackLine.dataset.verdict = 'miss';
      const confusedNote = result.confusedWith ? ` (you typed ${result.confusedWith})` : '';
      feedbackLine.textContent = `MISS! It was ${currentCountry.name}${confusedNote} — 0 DMG`;
    }
  }

  updateScoreHud();
  flashInput(result.verdict);
  dealNextFlag();

  countryInput.value = '';
  countryInput.focus();
});

restartBtn?.addEventListener('click', restartGame);

// Keep speed-bonus meter visually synced while playing
window.setInterval(() => {
  if (isGameOver || !speedFill || !speedLabel) return;
  const elapsed = (performance.now() - flagShownAt) / 1000;
  const pct = Math.max(0, Math.min(100, (1 - elapsed / 5.0) * 100));
  speedFill.style.width = `${pct.toFixed(1)}%`;

  if (elapsed <= 2.0) {
    speedFill.classList.remove('mid', 'low');
    speedLabel.textContent = 'FAST BONUS +20';
  } else if (elapsed <= 3.5) {
    speedFill.classList.add('mid');
    speedFill.classList.remove('low');
    speedLabel.textContent = 'QUICK BONUS +12';
  } else if (elapsed <= 5.0) {
    speedFill.classList.remove('mid');
    speedFill.classList.add('low');
    speedLabel.textContent = 'SPEED BONUS +6';
  } else {
    speedFill.classList.remove('mid', 'low');
    speedLabel.textContent = 'BASE DAMAGE';
  }
}, 50);

// Keep input focused when clicking anywhere on the game stage (while playing)
document.querySelector('.game-stage')?.addEventListener('click', () => {
  if (!isGameOver) {
    countryInput?.focus();
  }
});
