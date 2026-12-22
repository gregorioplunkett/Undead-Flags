import 'flag-icons/css/flag-icons.min.css';
import './style.css';
import { Game, type GameHudSnapshot, type GameMode } from './engine/Game';
import { SoundFX } from './engine/SoundFX';
import { FlagDeck } from './flags/FlagDeck';
import { evaluateAnswer, type AnswerVerdict } from './flags/flagEvaluator';
import type { Country } from './flags/countries';

const BEST_SCORE_KEY = 'undead-flags-best-score';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
const hpFill = document.getElementById('hp-fill');
const hpValue = document.getElementById('hp-value');
const waveValue = document.getElementById('wave-value');
const streakValue = document.getElementById('streak-value');
const scoreValue = document.getElementById('score-value');
const bestValue = document.getElementById('best-value');
const muteBtn = document.getElementById('mute-btn');
const pauseBtn = document.getElementById('pause-btn');
const pauseIconSvg = document.getElementById('pause-icon-svg');
const playIconSvg = document.getElementById('play-icon-svg');

const startOverlay = document.getElementById('start-overlay');
const startBestValue = document.getElementById('start-best-value');
const startBtn = document.getElementById('start-btn');

const pauseOverlay = document.getElementById('pause-overlay');
const resumeBtn = document.getElementById('resume-btn');
const pauseHomeBtn = document.getElementById('pause-home-btn');
const pauseRestartBtn = document.getElementById('pause-restart-btn');

const gameOverOverlay = document.getElementById('gameover-overlay');
const goWave = document.getElementById('go-wave');
const goKills = document.getElementById('go-kills');
const goScore = document.getElementById('go-score');
const goBest = document.getElementById('go-best');
const goAccuracy = document.getElementById('go-accuracy');
const goStreak = document.getElementById('go-streak');
const goFatalFlag = document.getElementById('go-fatal-flag');
const restartBtn = document.getElementById('restart-btn');

const typingPanel = document.getElementById('typing-panel');
const flagDisplay = document.getElementById('flag-display');
const speedFill = document.getElementById('speed-fill');
const speedLabel = document.getElementById('speed-label');
const answerForm = document.getElementById('answer-form') as HTMLFormElement | null;
const countryInput = document.getElementById('country-input') as HTMLInputElement | null;
const feedbackLine = document.getElementById('feedback-line');

if (!canvas) {
  throw new Error('Missing #game-canvas element');
}

const sfx = new SoundFX();
const deck = new FlagDeck();

let currentCountry: Country = deck.next();
let flagShownAt = performance.now();
let pausedAt: number | null = null;
let mode: GameMode = 'title';

let streak = 0;
let maxStreak = 0;
let totalAttempts = 0;
let hitAttempts = 0;
let score = 0;
let bestScore = loadBestScore();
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

function updateMuteButton(): void {
  if (!muteBtn) return;
  const enabled = !sfx.isMuted;
  muteBtn.setAttribute('aria-checked', String(enabled));
  muteBtn.setAttribute('aria-label', enabled ? 'Sound effects on' : 'Sound effects off');
}

function updateScoreHud(): void {
  if (score > bestScore) {
    bestScore = score;
    saveBestScore(bestScore);
  }
  if (streakValue) streakValue.textContent = `${streak}x`;
  if (scoreValue) scoreValue.textContent = String(score);
  if (bestValue) bestValue.textContent = String(bestScore);
  if (startBestValue) startBestValue.textContent = String(bestScore);
}

function syncOverlays(nextMode: GameMode, snapshot: GameHudSnapshot): void {
  const prevMode = mode;
  mode = nextMode;

  startOverlay?.classList.toggle('hidden', mode !== 'title');
  pauseOverlay?.classList.toggle('hidden', mode !== 'paused');
  gameOverOverlay?.classList.toggle('hidden', mode !== 'gameover');
  typingPanel?.classList.toggle('hidden', mode === 'title');
  pauseBtn?.classList.toggle('hidden', mode !== 'playing' && mode !== 'paused');

  if (pauseBtn) {
    const isPaused = mode === 'paused';
    pauseIconSvg?.classList.toggle('hidden', isPaused);
    playIconSvg?.classList.toggle('hidden', !isPaused);
    pauseBtn.setAttribute('aria-label', isPaused ? 'Resume game' : 'Pause game');
    pauseBtn.title = isPaused ? 'Resume game (Esc)' : 'Pause game (Esc)';
  }

  if (countryInput) {
    countryInput.disabled = mode !== 'playing';
    if (mode === 'playing') {
      countryInput.focus();
    } else {
      countryInput.blur();
    }
  }

  if (mode === 'gameover' && prevMode !== 'gameover') {
    const accuracy = totalAttempts > 0 ? Math.round((hitAttempts / totalAttempts) * 100) : 0;
    if (goWave) goWave.textContent = String(snapshot.wave);
    if (goKills) goKills.textContent = String(snapshot.kills);
    if (goScore) goScore.textContent = String(score);
    if (goBest) goBest.textContent = String(bestScore);
    if (goAccuracy) goAccuracy.textContent = `${accuracy}%`;
    if (goStreak) goStreak.textContent = `${maxStreak}x`;
    if (goFatalFlag) {
      goFatalFlag.innerHTML = `<span class="fi fi-${currentCountry.code} fatal-flag-icon"></span><span>Active flag: <strong>${currentCountry.name}</strong></span>`;
    }
  }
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

  syncOverlays(snapshot.mode, snapshot);
}

const game = new Game(canvas, {
  onHudChange: handleHudChange,
  onSoldierHurt: () => sfx.playSoldierHurt(),
  onWaveClear: () => sfx.playWaveClear(),
  onGameOver: () => sfx.playGameOver(),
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

function startNewRun(): void {
  streak = 0;
  maxStreak = 0;
  totalAttempts = 0;
  hitAttempts = 0;
  score = 0;
  pausedAt = null;
  updateScoreHud();

  if (countryInput) {
    countryInput.value = '';
  }
  if (feedbackLine) {
    delete feedbackLine.dataset.verdict;
    feedbackLine.textContent = `${deck.totalCountries} world flags active — type the country in English to fire!`;
  }

  dealNextFlag();
  game.startRun();
}

function togglePause(): void {
  if (mode === 'playing') {
    pausedAt = performance.now();
    game.setPaused(true);
  } else if (mode === 'paused') {
    if (pausedAt !== null) {
      // Shift flagShownAt forward by the paused duration so speed bonus freezes cleanly
      flagShownAt += performance.now() - pausedAt;
      pausedAt = null;
    }
    game.setPaused(false);
  }
}

function returnToTitle(): void {
  streak = 0;
  maxStreak = 0;
  totalAttempts = 0;
  hitAttempts = 0;
  score = 0;
  pausedAt = null;
  updateScoreHud();
  if (countryInput) {
    countryInput.value = '';
  }
  game.returnToTitle();
}

// Initial setup (renders live animated backdrop behind Start screen)
updateMuteButton();
updateScoreHud();
renderCurrentFlag(currentCountry);
game.start();

answerForm?.addEventListener('submit', (event) => {
  event.preventDefault();
  if (!countryInput || mode !== 'playing') return;

  const typed = countryInput.value.trim();
  if (!typed) return;

  const elapsedSeconds = (performance.now() - flagShownAt) / 1000;
  const result = evaluateAnswer(typed, currentCountry, elapsedSeconds, streak);
  const nextStreak =
    result.verdict === 'exact' ? streak + 1 : result.verdict === 'typo' ? streak : 0;
  const attack = game.handleFlagAttack(
    result.verdict,
    result.damage,
    result.speedBonus,
    nextStreak,
  );

  totalAttempts += 1;

  if (result.verdict === 'exact') {
    hitAttempts += 1;
    streak = nextStreak;
    if (streak > maxStreak) maxStreak = streak;
    score += result.damage * 10 + attack.killScore;

    sfx.playShot(result.speedBonus >= 20);
    if (attack.killed) sfx.playZombieKill();

    const speedTag = result.speedBonus > 0 ? ` (+${result.speedBonus} speed)` : '';
    const killTag = attack.killed ? ' · KILL!' : '';
    if (feedbackLine) {
      feedbackLine.dataset.verdict = 'exact';
      feedbackLine.textContent = `EXACT! ${currentCountry.name} — ${result.damage} DMG${speedTag}${killTag}`;
    }
  } else if (result.verdict === 'typo') {
    hitAttempts += 1;
    streak = nextStreak;
    score += result.damage * 10 + attack.killScore;

    sfx.playTypoShot();
    if (attack.killed) sfx.playZombieKill();

    const killTag = attack.killed ? ' · KILL!' : '';
    if (feedbackLine) {
      feedbackLine.dataset.verdict = 'typo';
      feedbackLine.textContent = `TYPO! "${currentCountry.name}" — ${result.damage} DMG (reduced)${killTag}`;
    }
  } else {
    streak = 0;
    sfx.playMiss();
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

// UI Buttons
startBtn?.addEventListener('click', startNewRun);
restartBtn?.addEventListener('click', startNewRun);
pauseRestartBtn?.addEventListener('click', startNewRun);
pauseHomeBtn?.addEventListener('click', returnToTitle);
pauseBtn?.addEventListener('click', togglePause);
resumeBtn?.addEventListener('click', togglePause);
muteBtn?.addEventListener('click', () => {
  sfx.toggleMute();
  updateMuteButton();
  if (mode === 'playing') countryInput?.focus();
});

// Keyboard shortcuts: Esc to pause/resume, Enter on title/gameover to start
window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && (mode === 'playing' || mode === 'paused')) {
    event.preventDefault();
    togglePause();
  } else if (event.key === 'Enter' && (mode === 'title' || mode === 'gameover')) {
    event.preventDefault();
    startNewRun();
  }
});

// Keep speed-bonus meter visually synced while playing
window.setInterval(() => {
  if (mode !== 'playing' || !speedFill || !speedLabel) return;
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
document.querySelector('.game-stage')?.addEventListener('click', (event) => {
  const target = event.target as HTMLElement | null;
  if (mode === 'playing' && !target?.closest('button')) {
    countryInput?.focus();
  }
});
