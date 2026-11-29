// Bonus Round: spend 1 ⭐ token for 10 questions at 10c each (up to $1).
import { app, go, commit, soundButtonHTML } from './core.js';
import { balance, tokens, formatMoney, startBonus, payGame, uid, BONUS_QUESTIONS, BONUS_REWARD } from './store.js';
import { mascotSVG } from './mascot.js';
import { sound } from './fx.js';
import { openSheet, closeSheet } from './ui.js';
import { startGame } from './game.js';
import { celebrate } from './celebrate.js';

export function openBonus() {
  const tok = tokens(app.state);
  if (tok < 1) {
    sound('gentle');
    openSheet(`
      <div class="center">
        <div class="sheet-mascot">${mascotSVG('encourage')}</div>
        <h2>No ⭐ tokens yet</h2>
        <p class="muted">Every chore you do earns a ⭐. Do a chore, then come back to play!</p>
        <button class="btn primary wide" data-action="close-sheet">OK</button>
      </div>`);
    return;
  }
  sound('tap');
  openSheet(
    `<div class="center">
      <div class="sheet-corner">${soundButtonHTML()}</div>
      <div class="sheet-mascot">${mascotSVG('happy')}</div>
      <h2>Bonus round!</h2>
      <p class="bonus-rules"><span>⭐</span> Use 1 token</p>
      <p class="bonus-rules"><span>❓</span> ${BONUS_QUESTIONS} questions</p>
      <p class="bonus-rules"><span>🪙</span> ${BONUS_REWARD}c for each right answer</p>
      <p class="muted">You have ${tok} token${tok === 1 ? '' : 's'}.</p>
      <div class="sheet-buttons">
        <button class="btn ghost" data-action="close-sheet">Not now</button>
        <button class="btn primary" data-action="play">Play! ⭐</button>
      </div>
    </div>`,
    {
      play: () => {
        closeSheet();
        play();
      },
    },
  );
}

// Bonus winnings read better in cents: "70c" rather than "$0.70".
const cents = (c) => (c < 100 ? `${c}c` : formatMoney(c));

function progress(run) {
  const dots = Array.from({ length: BONUS_QUESTIONS }, (_, i) => {
    const r = run.results[i];
    const cls = r === true ? 'right' : r === false ? 'missed' : i === run.results.length ? 'now' : '';
    return `<span class="dot ${cls}"></span>`;
  }).join('');
  const won = run.correct * BONUS_REWARD;
  return `<div class="dots">${dots}</div><small>Won ${cents(won)}</small>`;
}

function finishText(n) {
  if (n === BONUS_QUESTIONS) return 'Perfect round! 🏆';
  if (n >= 7) return 'Amazing!';
  if (n >= 4) return 'Great job!';
  return 'Good practice!';
}

function play() {
  const s = app.state;
  const before = balance(s);
  const tx = startBonus(s, uid());
  commit();
  startGame({
    game: 'bonus',
    sessionId: tx.sessionId,
    rewardText: `+${BONUS_REWARD}c`,
    onCorrect: () => {
      payGame(s, tx.id, BONUS_REWARD);
      commit();
    },
    shouldContinue: (run) => run.asked < BONUS_QUESTIONS,
    progressHTML: progress,
    quitMessage: () => (tx.amount ? `You keep the ${cents(tx.amount)} you won, but the ⭐ token is used up.` : 'The ⭐ token will be used up.'),
    onFinish: (run) => {
      celebrate({
        text: finishText(run.correct),
        gains: [
          { text: `+${cents(tx.amount)}`, kind: 'money' },
          { text: `${run.correct} of ${BONUS_QUESTIONS} ✓`, kind: 'token' },
        ],
        onClose: () => go('home', { fromBalance: before }),
      });
    },
    onQuit: () => go('home', { fromBalance: before }),
  });
}
