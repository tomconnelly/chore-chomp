// The child's screens: home, chore celebration, history.
import { app, registerScreen, go, render, commit } from './core.js';
import { balance, tokens, formatMoney, isChoreAvailable, completeChore, resetLabel, activeTx, dayKey, owedCredit } from './store.js';
import { mascotSVG, playMascot } from './mascot.js';
import { sound, haptic, countUp, setMuted } from './fx.js';
import { celebrate, comingSoon } from './celebrate.js';
import { esc, openSheet, closeSheet } from './ui.js';
import './buy.js';
import { unlockParent } from './parent.js';

const PRAISE = ['Chomp! Yum!', 'Nom nom nom!', 'Delicious work!', 'Super job, NAME!', 'Yum, a chore snack!', 'You did it, NAME!'];

function pick(list) {
  return list[(Math.random() * list.length) | 0].replace('NAME', app.state.child.name);
}

function topBar() {
  const muted = app.state.settings.muted;
  return `
    <div class="topbar">
      <button class="icon-btn" data-action="toggle-sound" aria-label="${muted ? 'Turn sound on' : 'Turn sound off'}">${muted ? '🔇' : '🔊'}</button>
      <button class="icon-btn parent-btn" data-action="parent" aria-label="Parent mode">🔒</button>
    </div>`;
}

function toggleSound() {
  app.state.settings.muted = !app.state.settings.muted;
  setMuted(app.state.settings.muted);
  commit();
  render();
  sound('tap');
}

// ---------- home ----------

registerScreen('home', (root, params) => {
  const s = app.state;
  const now = new Date();
  const bal = balance(s);
  const tok = tokens(s);
  const startBal = params.fromBalance ?? bal;

  const chores = s.chores
    .map((c) => {
      const avail = isChoreAvailable(s, c, now);
      const owed = !!owedCredit(s, c.id);
      let note = '';
      if (!avail) note = `<small>✓ Done! ${resetLabel(c.freq)}</small>`;
      else if (owed) note = '<small class="owed-note">Borrowed: no pay this time</small>';
      return `
      <button class="chore ${avail ? '' : 'done'} ${owed ? 'owed' : ''}" data-action="chore" data-id="${c.id}" ${avail ? '' : 'aria-disabled="true"'}>
        <span class="chore-emoji">${esc(c.emoji || '⭐')}</span>
        <span class="chore-name">${esc(c.name)}${note}</span>
        <span class="chore-pay">${owed ? '🤝 Owed' : formatMoney(c.pay)}</span>
      </button>`;
    })
    .join('');

  root.innerHTML = `
    ${topBar()}
    <header class="hello">
      <div class="hello-mascot" data-action="poke">${mascotSVG()}</div>
      <div class="bubble">Hi ${esc(s.child.name)}!</div>
    </header>

    <section class="balance-card">
      <div class="balance-label">My money</div>
      <div class="balance ${bal < 0 ? 'neg' : ''}" id="balance">${formatMoney(startBal)}</div>
      <div class="token-chip" id="tokens">⭐ ${tok} bonus token${tok === 1 ? '' : 's'}</div>
    </section>

    <h2 class="section-title">Chores</h2>
    <div class="chore-list">
      ${chores || '<p class="muted center">No chores yet. Ask a grown-up to add some!</p>'}
    </div>

    <nav class="main-actions">
      <button class="big-btn blue" data-action="buy"><span>🛍️</span>Buy something</button>
      <button class="big-btn pink" data-action="bonus"><span>⭐</span>Bonus round<em>${tok}</em></button>
      <button class="big-btn purple" data-action="history"><span>📜</span>History</button>
    </nav>
  `;

  if (startBal !== bal) {
    setTimeout(() => {
      countUp(root.querySelector('#balance'), startBal, bal, formatMoney);
      root.querySelector('.balance-card').classList.add('bump');
      if (params.tokenUp) root.querySelector('#tokens').classList.add('bump');
    }, 150);
    app.params = {}; // don't replay on the next render
  }

  return {
    'toggle-sound': toggleSound,
    parent: () => unlockParent(() => go('parent')),
    poke: (el) => {
      sound('tap');
      playMascot(el, 'happy', 900);
    },
    chore: (el) => askChoreDone(el),
    buy: () => go('buy'),
    bonus: () => comingSoon('The bonus round is coming soon!'),
    history: () => go('history'),
  };
});

function askChoreDone(cardEl) {
  const chore = app.state.chores.find((c) => c.id === cardEl.dataset.id);
  if (!chore) return;
  if (!isChoreAvailable(app.state, chore)) {
    sound('gentle');
    cardEl.classList.add('wiggle');
    setTimeout(() => cardEl.classList.remove('wiggle'), 500);
    return;
  }
  sound('tap');
  haptic(8);
  openSheet(
    `<div class="center">
      <div class="ask-emoji">${esc(chore.emoji || '⭐')}</div>
      <h2>${esc(chore.name)}</h2>
      <p class="muted">Did you finish it?</p>
      <div class="sheet-buttons">
        <button class="btn ghost" data-action="close-sheet">Not yet</button>
        <button class="btn primary" data-action="yes">Yes, done! ✅</button>
      </div>
    </div>`,
    {
      yes: () => {
        closeSheet();
        celebrateChore(chore, cardEl);
      },
    },
  );
}

function celebrateChore(chore, cardEl) {
  const before = balance(app.state);
  const tx = completeChore(app.state, chore.id);
  commit();
  const paidBack = !!tx.repaysTx;
  celebrate({
    text: paidBack ? 'You paid back your chore!' : pick(PRAISE),
    gains: [
      paidBack ? { text: 'Paid back ✅', kind: 'money' } : { text: `+${formatMoney(tx.amount)}`, kind: 'money' },
      { text: '+1 ⭐', kind: 'token' },
    ],
    emoji: chore.emoji || '⭐',
    fromEl: cardEl.querySelector('.chore-emoji'),
    onClose: () => go('home', { fromBalance: before, tokenUp: true }),
  });
}

// ---------- history ----------

function dayHeading(key) {
  const today = dayKey(new Date());
  const y = new Date();
  y.setDate(y.getDate() - 1);
  if (key === today) return 'Today';
  if (key === dayKey(y)) return 'Yesterday';
  const [yr, m, d] = key.split('-').map(Number);
  return new Date(yr, m - 1, d).toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long' });
}

registerScreen('history', (root) => {
  const list = activeTx(app.state).filter((t) => t.amount || t.tokens).sort((a, b) => b.at.localeCompare(a.at));
  let html = '';
  let currentDay = null;
  for (const t of list) {
    const key = dayKey(t.at);
    if (key !== currentDay) {
      if (currentDay) html += '</div>';
      html += `<h3 class="day">${esc(dayHeading(key))}</h3><div class="hist-group">`;
      currentDay = key;
    }
    const amt = t.amount ? `<span class="amt ${t.amount < 0 ? 'minus' : 'plus'}">${t.amount > 0 ? '+' : ''}${formatMoney(t.amount)}</span>` : '';
    const tok = t.tokens ? `<span class="tok">${t.tokens > 0 ? '+' : ''}${t.tokens} ⭐</span>` : '';
    html += `
      <div class="hist-row">
        <span class="hist-emoji">${esc(t.emoji || '•')}</span>
        <span class="hist-label">${esc(t.label)}</span>
        <span class="hist-vals">${amt}${tok}</span>
      </div>`;
  }
  if (currentDay) html += '</div>';

  root.innerHTML = `
    <div class="screen-head">
      <button class="icon-btn" data-action="back" aria-label="Back">←</button>
      <h1>History</h1>
      <span></span>
    </div>
    ${html || `<div class="empty">${mascotSVG()}<p>Nothing yet! Do a chore to get started.</p></div>`}
  `;
  return { back: () => go('home') };
});
