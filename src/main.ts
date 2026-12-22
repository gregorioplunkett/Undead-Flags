import './style.css';
import { Game } from './engine/Game';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
const fpsValue = document.getElementById('fps-value');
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

// Step 1 input wiring test (Step 2 will connect real country/flag evaluation)
answerForm?.addEventListener('submit', (event) => {
  event.preventDefault();
  if (!countryInput) return;

  const typed = countryInput.value.trim();
  if (!typed) return;

  game.triggerTestAction();
  if (feedbackLine) {
    feedbackLine.textContent = `Input received: "${typed}" (Step 2 will match against world flags)`;
  }

  countryInput.value = '';
  countryInput.focus();
});

// Keep input focused when clicking anywhere on the game stage
document.querySelector('.game-stage')?.addEventListener('click', () => {
  countryInput?.focus();
});
