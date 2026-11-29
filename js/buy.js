// Purchase flow: price → options (buy / boost / borrow / save up).
import { app, registerScreen, go, commit, soundButtonHTML, toggleSound } from './core.js';
import {
  balance, formatMoney, parseMoney, purchase, purchaseOptions, borrowableChores, borrowAmount, borrow,
  owedCredits, MAX_OWED, savePlan, startBoost, payGame, BOOST_LIMIT, uid,
} from './store.js';
import { realWorldQuestion } from './questions.js';
import { startGame } from './game.js';
import { mascotSVG } from './mascot.js';
import { sound, haptic } from './fx.js';
import { esc, openSheet, closeSheet, numPadHTML, bindNumPad, toast } from './ui.js';
import { celebrate } from './celebrate.js';

const THINGS = [
  { emoji: '🍭', label: 'a treat' },
  { emoji: '🧸', label: 'a toy' },
  { emoji: '📚', label: 'a book' },
  { emoji: '🎮', label: 'a game' },
  { emoji: '👗', label: 'clothes' },
  { emoji: '⚽', label: 'sport stuff' },
  { emoji: '🎨', label: 'art stuff' },
  { emoji: '🛍️', label: 'something' },
];

// One purchase "session" from typing the price until she buys or leaves.
let session = null;

function back(to = 'home') {
  return `<button class="icon-btn" data-action="back" data-to="${to}" aria-label="Back">←</button>`;
}

function leave(el) {
  const to = el.dataset.to;
  if (to === 'home') session = null;
  go(to);
}

// ---------- price ----------

registerScreen('buy', (root) => {
  session = { price: 0, thing: THINGS[THINGS.length - 1], boostEarned: 0 };
  root.innerHTML = `
    <div class="screen-head">${back()}<h1>Buy something</h1>${soundButtonHTML()}</div>
    <p class="center muted">What is it?</p>
    <div class="things">
      ${THINGS.map((t, i) => `<button class="thing ${i === THINGS.length - 1 ? 'on' : ''}" data-action="thing" data-i="${i}" aria-label="${t.label}">${t.emoji}</button>`).join('')}
    </div>
    <p class="center muted">How much does it cost?</p>
    <div class="price-display" id="price"></div>
    ${numPadHTML()}
    <button class="btn primary wide big" data-action="next" id="next" disabled>Next</button>`;

  const display = root.querySelector('#price');
  const next = root.querySelector('#next');
  const draw = (v) => {
    // Typed digits in white, the rest of "0.00" as a faint guide.
    const [int, dec] = v.split('.');
    const ghost = v === '' ? '0.00' : dec === undefined ? '.00' : '00'.slice(dec.length);
    display.innerHTML = `<span class="dollar">$</span>${esc(v)}<span class="ghost">${ghost}</span>`;
    const cents = parseMoney(v);
    next.disabled = !(cents > 0);
    session.price = cents || 0;
  };
  draw('');
  bindNumPad(root.querySelector('.numpad'), { onChange: draw });

  return {
    back: leave,
    'toggle-sound': toggleSound,
    thing: (el) => {
      sound('tap');
      session.thing = THINGS[Number(el.dataset.i)];
      root.querySelectorAll('.thing').forEach((b) => b.classList.toggle('on', b === el));
    },
    next: () => go('buy-options'),
  };
});

// ---------- options ----------

function progressBar(have, price) {
  const pct = price ? Math.max(0, Math.min(100, (have / price) * 100)) : 0;
  return `
    <div class="progress">
      <div class="progress-fill" style="width:${pct}%"></div>
    </div>
    <div class="progress-labels"><span>I have ${formatMoney(Math.max(0, have))}</span><span>${formatMoney(price)}</span></div>`;
}

registerScreen('buy-options', (root) => {
  if (!session?.price) return go('home');
  const s = app.state;
  const { price, thing } = session;
  const bal = balance(s);
  const o = purchaseOptions(s, price, session.boostEarned);

  const options = o.canAfford
    ? `<p class="big-msg">You have enough! 🎉</p>
       <button class="btn primary wide big" data-action="buy">Buy it! ${thing.emoji}</button>
       <button class="btn ghost wide" data-action="back" data-to="home">Not now</button>`
    : `<p class="big-msg">You need <b>${formatMoney(o.short)}</b> more</p>
       <div class="option-list">
         ${o.canBoost ? `<button class="option boost" data-action="boost"><span>⚡</span><b>Boost game</b><small>Earn $1 for each right answer</small></button>` : ''}
         ${o.canBorrow ? `<button class="option borrow" data-action="borrow"><span>🤝</span><b>Borrow from a chore</b><small>Get half a chore’s pay now</small></button>` : ''}
         <button class="option save" data-action="save"><span>🐷</span><b>Save up for it</b><small>See how many chores it takes</small></button>
       </div>`;

  root.innerHTML = `
    <div class="screen-head">${back('buy')}<h1>Buy something</h1>${soundButtonHTML()}</div>
    <div class="buy-summary">
      <div class="buy-mascot">${mascotSVG(o.canAfford ? 'happy' : 'encourage')}</div>
      <div><div class="buy-thing">${thing.emoji}</div><div class="buy-price">${formatMoney(price)}</div></div>
    </div>
    ${progressBar(bal, price)}
    ${options}`;

  if (o.canAfford) sound('coin');

  return {
    back: leave,
    'toggle-sound': toggleSound,
    buy: () => {
      const before = balance(s);
      purchase(s, price, { label: `Bought ${thing.label}`, emoji: thing.emoji });
      commit();
      session = null;
      celebrate({
        text: 'Enjoy it!',
        gains: [{ text: `${thing.emoji} −${formatMoney(price)}`, kind: 'spend' }],
        onClose: () => go('home', { fromBalance: before }),
      });
    },
    boost: playBoost,
    borrow: () => go('buy-borrow'),
    save: () => go('buy-save'),
  };
});

// ---------- boost game ----------

function boostProgress() {
  const filled = Math.round(session.boostEarned / 100);
  const slots = Array.from({ length: BOOST_LIMIT / 100 }, (_, i) => `<span class="coin ${i < filled ? 'on' : ''}">$1</span>`).join('');
  const short = purchaseOptions(app.state, session.price, session.boostEarned).short;
  return `<div class="coins">${slots}</div><small>${short ? `Need ${formatMoney(short)} more` : 'Enough! 🎉'}</small>`;
}

function playBoost() {
  const s = app.state;
  const sessionId = uid();
  const tx = startBoost(s, sessionId);
  commit();
  sound('tap');
  startGame({
    game: 'boost',
    sessionId,
    firstQuestion: realWorldQuestion(session.price, balance(s), session.thing.emoji),
    rewardText: '+$1',
    onCorrect: () => {
      payGame(s, tx.id, 100);
      session.boostEarned += 100;
      commit();
    },
    shouldContinue: () => session.boostEarned < BOOST_LIMIT && balance(s) < session.price,
    progressHTML: boostProgress,
    quitMessage: () => (tx.amount ? `You keep the ${formatMoney(tx.amount)} you earned.` : ''),
    onFinish: () => {
      const enough = balance(s) >= session.price;
      celebrate({
        text: enough ? 'You’ve got enough! 🎉' : 'You earned the full $5!',
        gains: [{ text: `+${formatMoney(tx.amount)}`, kind: 'money' }],
        onClose: () => go('buy-options'),
      });
    },
    onQuit: () => go('buy-options'),
  });
}

// ---------- borrow ----------

registerScreen('buy-borrow', (root) => {
  if (!session?.price) return go('home');
  const s = app.state;
  const chores = borrowableChores(s);
  const owed = owedCredits(s).length;
  const eg = chores.slice().sort((a, b) => b.pay - a.pay)[0];

  root.innerHTML = `
    <div class="screen-head">${back('buy-options')}<h1>Borrow</h1>${soundButtonHTML()}</div>
    <section class="explain">
      <div class="explain-mascot">${mascotSVG()}</div>
      <div>
        <h2>Borrowing costs you half!</h2>
        ${eg ? `<p class="explain-eg">
          <span>${esc(eg.emoji)} pays ${formatMoney(eg.pay)}</span>
          <span>➜ get <b>${formatMoney(borrowAmount(eg))}</b> now</span>
          <span>➜ do it later for <b>$0</b></span></p>` : ''}
      </div>
    </section>
    <p class="center muted">You can owe ${MAX_OWED} chores at a time. You owe ${owed}.</p>
    <div class="chore-list">
      ${chores.map((c) => `
        <button class="chore" data-action="pick" data-id="${c.id}">
          <span class="chore-emoji">${esc(c.emoji)}</span>
          <span class="chore-name">${esc(c.name)}<small class="muted">Pays ${formatMoney(c.pay)}</small></span>
          <span class="chore-pay borrow-pay">Get ${formatMoney(borrowAmount(c))}</span>
        </button>`).join('')}
    </div>`;

  return {
    back: leave,
    'toggle-sound': toggleSound,
    pick: (el) => {
      const c = chores.find((x) => x.id === el.dataset.id);
      sound('tap');
      openSheet(
        `<div class="center">
          <div class="ask-emoji">${esc(c.emoji)}</div>
          <h2>Borrow on “${esc(c.name)}”?</h2>
          <p>You get <b>${formatMoney(borrowAmount(c))}</b> now.</p>
          <p class="muted">Next time you do it, you get <b>$0</b> instead of ${formatMoney(c.pay)}.</p>
          <div class="sheet-buttons">
            <button class="btn ghost" data-action="close-sheet">No thanks</button>
            <button class="btn primary" data-action="yes">Borrow 🤝</button>
          </div>
        </div>`,
        {
          yes: () => {
            closeSheet();
            borrow(s, c.id);
            commit();
            sound('coin');
            haptic(15);
            toast(`+${formatMoney(borrowAmount(c))} borrowed`);
            go('buy-options');
          },
        },
      );
    },
  };
});

// ---------- save up ----------

registerScreen('buy-save', (root) => {
  if (!session?.price) return go('home');
  const s = app.state;
  const short = purchaseOptions(s, session.price, session.boostEarned).short;
  const plan = savePlan(s, short);
  sound('gentle');

  root.innerHTML = `
    <div class="screen-head">${back('buy-options')}<h1>Save up</h1>${soundButtonHTML()}</div>
    <div class="save-up center">
      <div class="save-mascot">${mascotSVG('encourage')}</div>
      <p class="big-msg">You need <b>${formatMoney(short)}</b> more</p>
      ${plan.length ? `
        <p class="big-msg small">That’s about <b>${plan.length}</b> chore${plan.length === 1 ? '' : 's'}!</p>
        <div class="plan">${plan.map((c) => `<span>${esc(c.emoji)}</span>`).join('')}</div>
        <p class="muted">You can do it, ${esc(s.child.name)}! 💪</p>` : '<p class="muted">Ask a grown-up to add some chores.</p>'}
      <button class="btn primary wide big" data-action="back" data-to="home">OK!</button>
    </div>`;
  return { back: leave, 'toggle-sound': toggleSound };
});
