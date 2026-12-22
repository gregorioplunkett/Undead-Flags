import 'flag-icons/css/flag-icons.min.css';
import './style.css';
import { Game } from './engine/Game';
import { FlagDeck } from './flags/FlagDeck';
import { evaluateAnswer, type AnswerVerdict } from './flags/flagEvaluator';
import type { Country } from './flags/countries';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
const fpsValue = document.getElementById('fps-value');
const streakValue = document.getElementById('streak-value');
const scoreValue = document.getElementById('score-value');
const flagDisplay = document.getElementById('flag-display');
const answerForm = document.getElementById('answer-form') as HTMLFormElement | null;
const countryInput = document.getElementById('country-input') as HTMLInputElement | null;
const feedbackLine = document.getElementById('feedback-line');

if (!canvas) {
  throw new Error('Missing #game-canvas element');
}

const game = new Game(canvas, {
  onFps: (fps) => {
    if (fpsValue) {
      fpsValue.textContent = `${fps} FPS`;
    }
  },
});

game.start();

// Step 2: World flags deck & spelling evaluation state
const deck = new FlagDeck();
let currentCountry: Country = deck.next();
let flagShownAt = performance.now();
let streak = 0;
let score = 0;
let inputFlashTimeout: number | null = null;

function renderCurrentFlag(country: Country): void {
  if (!flagDisplay) return;
  flagDisplay.innerHTML = `<span class="fi fi-${country.code} flag-icon" role="img" aria-label="Flag to identify"></span>`;
}

function dealNextFlag(): void {
  currentCountry = deck.next();
  flagShownAt = performance.now();
  renderCurrentFlag(currentCountry);
}

function updateHud(): void {
  if (streakValue) streakValue.textContent = `${streak}x`;
  if (scoreValue) scoreValue.textContent = String(score);
}

function flashInput(verdict: AnswerVerdict): void {
  if (!countryInput) return;
  countryInput.classList.remove('flash-exact', 'flash-typo', 'flash-miss');
  // Force reflow so repeated misses re-trigger the shake animation
  void countryInput.offsetWidth;
  countryInput.classList.add(`flash-${verdict}`);

  if (inputFlashTimeout !== null) {
    window.clearTimeout(inputFlashTimeout);
  }
  inputFlashTimeout = window.setTimeout(() => {
    countryInput.classList.remove('flash-exact', 'flash-typo', 'flash-miss');
  }, 350);
}

// Deal the initial flag
renderCurrentFlag(currentCountry);
if (feedbackLine) {
  feedbackLine.textContent = `${deck.totalCountries} world flags loaded — type the country in English and press Enter!`;
}

answerForm?.addEventListener('submit', (event) => {
  event.preventDefault();
  if (!countryInput) return;

  const typed = countryInput.value.trim();
  if (!typed) return;

  const elapsedSeconds = (performance.now() - flagShownAt) / 1000;
  const result = evaluateAnswer(typed, currentCountry, elapsedSeconds, streak);

  if (result.verdict === 'exact') {
    streak += 1;
    score += result.damage * 10;
    const speedTag = result.speedBonus > 0 ? ` (+${result.speedBonus} speed)` : '';
    if (feedbackLine) {
      feedbackLine.dataset.verdict = 'exact';
      feedbackLine.textContent = `EXACT! ${currentCountry.name} — ${result.damage} DMG${speedTag} · ${elapsedSeconds.toFixed(1)}s`;
    }
  } else if (result.verdict === 'typo') {
    score += result.damage * 10;
    if (feedbackLine) {
      feedbackLine.dataset.verdict = 'typo';
      feedbackLine.textContent = `TYPO! "${currentCountry.name}" — ${result.damage} DMG (reduced)`;
    }
  } else {
    streak = 0;
    if (feedbackLine) {
      feedbackLine.dataset.verdict = 'miss';
      const confusedNote = result.confusedWith ? ` (you typed ${result.confusedWith})` : '';
      feedbackLine.textContent = `MISS! It was ${currentCountry.name}${confusedNote} — 0 DMG`;
    }
  }

  updateHud();
  flashInput(result.verdict);
  game.triggerShot(result.verdict, result.damage);

  // Switch flag automatically on every submit (exact, typo, or miss)
  dealNextFlag();

  countryInput.value = '';
  countryInput.focus();
});

// Keep input focused when clicking anywhere on the game stage
document.querySelector('.game-stage')?.addEventListener('click', () => {
  countryInput?.focus();
});
