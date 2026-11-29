// The question screen shared by the Boost Game and the Bonus Round.
//
// Rules: 60-second timer per try, which stops for good on the first digit typed.
// Wrong or out of time → one more try with the hint shown. Missed again → no
// money, move on (a parent can grant another try with the PIN). Every question
// is logged, and adaptive levels are updated per question type.
import { app, registerScreen, commit, go, soundButtonHTML, toggleSound } from './core.js';
import { uid } from './store.js';
import { generate, pickType, levelOf, recordOutcome, checkAnswer, answerText, speechText, TYPE_NAMES } from './questions.js';
import { mascotSVG, playMascot } from './mascot.js';
import { sound, haptic, confetti } from './fx.js';
import { esc, numPadHTML, bindNumPad, openSheet, closeSheet, confirmSheet, toast } from './ui.js';
import { unlockParent } from './parent.js';

const TIME_LIMIT = 60000;

const PRAISE = {
  addsub: ['You used the make-10 trick! 🧠', 'Make-10 magic! ✨', 'Super adding!'],
  times: ['Skip-counting star! ⭐', 'You know your tables!', 'Great skip counting!'],
  money: ['Counting-up champ! 💰', 'Money whiz!', 'You counted up!'],
  general: ['Yes! 🎉', 'Brilliant!', 'You got it!', 'Awesome!'],
};
const ENCOURAGE = ['Nearly! Have another go. Here’s a tip 💡', 'Good try! Let’s look at a tip 💡', 'So close! Try this tip 💡'];

const pick = (list) => list[(Math.random() * list.length) | 0];

// The game in progress. config is supplied by the Boost Game / Bonus Round:
// {
//   game: 'boost' | 'bonus', sessionId,
//   firstQuestion?: question,                 // asked before the random ones
//   rewardText: '+$1',                        // shown on a right answer
//   onCorrect(run, q),                        // pay her (and save)
//   shouldContinue(run) → bool,               // ask another question?
//   progressHTML(run) → string,               // top-bar progress
//   onFinish(run), onQuit(run),               // navigation when done
// }
let run = null;

// Local development only: lets automated checks see the current question.
if (globalThis.location?.hostname === 'localhost') globalThis.__game = () => run;

export function startGame(config) {
  run = {
    config,
    asked: 0,
    correct: 0,
    results: [], // true/false per finished question, for progress dots
    recentTypes: [],
    q: null,
  };
  nextQuestion();
}

function nextQuestion() {
  if (run.asked > 0 && !run.config.shouldContinue(run)) {
    const r = run;
    run = null;
    r.config.onFinish(r);
    return;
  }
  let q;
  if (run.asked === 0 && run.config.firstQuestion) q = run.config.firstQuestion;
  else {
    const type = pickType(run.recentTypes);
    q = generate(type, levelOf(app.state.levels, type));
  }
  run.recentTypes.push(q.type);
  run.asked++;
  run.q = q;
  run.entry = {
    id: uid(),
    at: new Date().toISOString(),
    game: run.config.game,
    sessionId: run.config.sessionId,
    type: q.type,
    level: q.level,
    kind: q.kind,
    question: q.text,
    answer: answerText(q),
    answers: [],
    correct: false,
    firstKeyMs: null,
    totalMs: null,
    hintUsed: false,
    retryUsed: false,
  };
  run.shownAt = Date.now();
  run.attempt = 1;
  showAttempt();
}

// ---------- screen ----------

registerScreen('game', (root) => {
  if (!run?.q) return go('home');
  const q = run.q;
  const word = q.money;
  root.innerHTML = `
    <div class="game-top">
      <div class="game-left"><button class="icon-btn" data-action="quit" aria-label="Stop">✕</button>${soundButtonHTML()}</div>
      <div class="game-progress">${run.config.progressHTML(run)}</div>
      <button class="icon-btn parent-btn" data-action="parent" aria-label="Grown-up">🔒</button>
    </div>
    <div class="q-area">
      <div class="q-mascot">${mascotSVG()}</div>
      <div class="q-card ${word ? 'word' : 'sum'}">
        ${word ? `<div class="q-emoji">${esc(q.emoji || '')}</div>` : ''}
        <div class="q-text">${word ? esc(q.text) : `${esc(q.big)} = ?`}</div>
        ${word ? '<button class="read-btn" data-action="read" aria-label="Read it to me">🔊</button>' : ''}
      </div>
      <div class="q-timer" aria-hidden="true">
        <svg viewBox="0 0 44 44"><circle class="t-bg" cx="22" cy="22" r="19"/><circle class="t-ring" cx="22" cy="22" r="19" pathLength="100"/></svg>
        <span>🍪</span>
      </div>
    </div>
    <p class="q-msg" aria-live="polite"></p>
    <div class="hint-card" hidden>
      <b>💡 ${esc(q.hintTitle)}</b>
      <ol>${q.hint.map((h) => `<li>${esc(h)}</li>`).join('')}</ol>
    </div>
    <div class="q-play">
      <div class="answer-row">
        <div class="answer-box">${word ? '<span class="dollar">$</span>' : ''}<span class="typed"></span><span class="caret"></span></div>
        <button class="btn ghost hint-btn" data-action="hint">💡 Hint</button>
      </div>
      ${numPadHTML({ decimal: word })}
      <button class="btn primary wide big" data-action="check" disabled>Check ✓</button>
    </div>
    <div class="q-miss" hidden>
      <p class="big-msg">Tricky one!</p>
      <p class="muted center">No money for this one, but you’re getting better every time. 💜</p>
      <button class="btn primary wide big" data-action="next">Next ➜</button>
    </div>
    <div class="reward-pop" hidden><span class="reward-amt"></span><span class="reward-text"></span></div>`;

  run.pad = bindNumPad(root.querySelector('.numpad'), {
    maxInt: 3,
    onChange: (v) => {
      if (!run) return;
      root.querySelector('.typed').textContent = v;
      root.querySelector('[data-action=check]').disabled = v === '' || v === '.';
      if (v !== '' && !run.keyed) {
        run.keyed = true;
        if (run.attempt === 1 && run.entry.firstKeyMs == null) run.entry.firstKeyMs = Date.now() - run.shownAt;
        stopTimer(true);
      }
    },
  });

  return {
    check: submit,
    hint: () => showHint(true),
    read: () => readAloud(q),
    next: moveOn,
    quit: quit,
    'toggle-sound': toggleSound,
    parent: parentMenu,
  };
});

function el(sel) {
  return document.querySelector(`#app ${sel}`);
}

function showAttempt() {
  if (run.attempt === 1) go('game');
  else {
    // Same question again: reset the answer, keep the screen.
    run.pad.clear();
    el('.q-play').hidden = false;
    el('.q-miss').hidden = true;
  }
  run.keyed = false;
  if (run.attempt > 1) {
    showHint(false);
    el('.q-msg').textContent = run.entry.retryUsed ? 'One more go! 💪' : pick(ENCOURAGE);
  }
  startTimer();
}

// ---------- timer ----------

function startTimer() {
  stopTimer(false);
  const started = Date.now();
  const ring = el('.t-ring');
  const timerEl = el('.q-timer');
  timerEl.classList.remove('stopped', 'low');
  run.timerTick = setInterval(() => {
    const left = Math.max(0, TIME_LIMIT - (Date.now() - started));
    ring.style.strokeDashoffset = String(100 - (left / TIME_LIMIT) * 100);
    timerEl.classList.toggle('low', left < 15000);
    if (left <= 0) {
      stopTimer(false);
      wrong('⏰');
    }
  }, 250);
}

function stopTimer(frozen) {
  clearInterval(run?.timerTick);
  if (frozen) el('.q-timer')?.classList.add('stopped');
}

// ---------- answering ----------

function submit() {
  if (!run || run.busy) return;
  const typed = run.pad.value;
  if (!typed) return;
  stopTimer(true);
  run.entry.answers.push(typed);
  if (checkAnswer(run.q, typed)) right();
  else wrong(typed);
}

function right() {
  run.busy = true;
  const { q, entry } = run;
  entry.correct = true;
  const outcome = run.attempt === 1 && !entry.hintUsed ? 'first' : 'retry';
  const levelChange = q.level != null ? recordOutcome(app.state.levels, q.type, outcome) : 0;
  run.correct++;
  run.results.push(true);
  run.config.onCorrect(run, q);
  finishEntry();

  const praise = Math.random() < 0.6 ? pick(PRAISE[q.type]) : pick(PRAISE.general);
  playMascot(el('.q-mascot'), 'dance', 1500);
  sound('coin');
  haptic(15);
  const rect = el('.answer-box').getBoundingClientRect();
  confetti({ x: (rect.left + rect.width / 2) / innerWidth, y: rect.top / innerHeight, count: 60, spread: 0.8 });
  const pop = el('.reward-pop');
  pop.querySelector('.reward-amt').textContent = run.config.rewardText;
  pop.querySelector('.reward-text').textContent = praise;
  pop.hidden = false;
  el('.answer-box').classList.add('right');
  el('.game-progress').innerHTML = run.config.progressHTML(run);
  if (levelChange > 0) setTimeout(() => {
    toast(`⬆️ Level up: ${TYPE_NAMES[q.type]}!`);
    sound('levelup');
  }, 600);
  setTimeout(() => {
    if (!run) return;
    run.busy = false;
    nextQuestion();
  }, 1700);
}

function wrong(typed) {
  if (typed === '⏰') run.entry.answers.push('(time up)');
  sound('gentle');
  haptic(8);
  playMascot(el('.q-mascot'), 'encourage', 1600);
  el('.answer-box').classList.add('wobble');
  setTimeout(() => el('.answer-box')?.classList.remove('wobble'), 500);
  if (run.attempt === 1) {
    run.attempt++;
    if (typed === '⏰') el('.q-msg').textContent = 'Time’s up, no worries!';
    setTimeout(() => run && showAttempt(), typed === '⏰' ? 1200 : 700);
    return;
  }
  // Missed twice: offer Next (a grown-up can still allow another go).
  run.missed = true;
  el('.q-msg').textContent = '';
  el('.q-play').hidden = true;
  el('.q-miss').hidden = false;
}

function moveOn() {
  if (!run) return;
  const { q } = run;
  if (q.level != null) recordOutcome(app.state.levels, q.type, 'miss');
  run.results.push(false);
  finishEntry();
  toast(q.money ? `The answer was ${answerText(q)}` : `${q.big} = ${answerText(q)}`, 1800);
  run.missed = false;
  nextQuestion();
}

function finishEntry() {
  run.entry.totalMs = Date.now() - run.shownAt;
  app.state.questionLog.push(run.entry);
  commit();
}

// ---------- hint, read aloud ----------

function showHint(asked) {
  const card = el('.hint-card');
  if (!card) return;
  if (asked) sound('tap');
  run.entry.hintUsed = true;
  card.hidden = false;
  el('.hint-btn').disabled = true;
  playMascot(el('.q-mascot'), 'happy', 900);
}

function readAloud(q) {
  if (!('speechSynthesis' in window)) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(speechText(q));
  u.lang = 'en-AU';
  u.rate = 0.9;
  const voice = speechSynthesis.getVoices().find((v) => v.lang === 'en-AU');
  if (voice) u.voice = voice;
  speechSynthesis.speak(u);
}

// ---------- quitting & the hidden parent button ----------

async function quit() {
  if (!run) return;
  stopTimer(false);
  const ok = await confirmSheet({
    title: 'Stop playing?',
    body: run.config.quitMessage?.(run) || '',
    yes: 'Stop',
    no: 'Keep playing',
  });
  if (!ok) {
    if (!run.keyed && !run.missed && !run.busy) startTimer();
    return;
  }
  endNow();
}

function endNow() {
  const r = run;
  stopTimer(false);
  // Keep a record of a question she'd already tried (no level change).
  if (r.entry.answers.length && !r.entry.correct) {
    r.entry.quit = true;
    finishEntry();
  }
  run = null;
  r.config.onQuit(r);
}

function parentMenu() {
  if (!run) return;
  stopTimer(false); // no ticking while a grown-up is busy
  const resume = () => {
    if (run && !run.keyed && !run.missed && !run.busy) startTimer();
  };
  unlockParent(() => {
    openSheet(
      `<h2>Grown-up options</h2>
       ${run.missed ? '<button class="menu-item" data-action="retry"><span>🔁</span>Let her try this one again</button>' : '<p class="muted small">“Try again” appears here after she misses a question twice.</p>'}
       <button class="menu-item" data-action="end"><span>⏹️</span>End the game</button>
       <div class="sheet-buttons"><button class="btn ghost" data-action="close-sheet">Back to the game</button></div>`,
      {
        retry: () => {
          closeSheet();
          run.missed = false;
          run.entry.retryUsed = true;
          run.attempt++;
          showAttempt();
        },
        end: () => {
          closeSheet();
          endNow();
        },
        'close-sheet': () => {
          closeSheet();
          resume();
        },
      },
    );
  }, { once: true, subtitle: 'Grown-ups only!' });
}
