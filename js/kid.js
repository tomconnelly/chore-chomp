// The child's screens: home, chore celebration, history.
import { app, registerScreen, go, render, commit } from './core.js';
import { balance, tokens, formatMoney, isChoreAvailable, completeChore, resetLabel, activeTx, dayKey } from './store.js';
import { mascotSVG, playMascot } from './mascot.js';
import { sound, haptic, confetti, countUp, setMuted } from './fx.js';
import { esc, openSheet, closeSheet } from './ui.js';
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
      return `
      <button class="chore ${avail ? '' : 'done'}" data-action="chore" data-id="${c.id}" ${avail ? '' : 'aria-disabled="true"'}>
        <span class="chore-emoji">${esc(c.emoji || '⭐')}</span>
        <span class="chore-name">${esc(c.name)}
          ${avail ? '' : `<small>✓ Done! ${resetLabel(c.freq)}</small>`}
        </span>
        <span class="chore-pay">${formatMoney(c.pay)}</span>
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
    buy: () => comingSoon('Buying things is coming in the next update!'),
    bonus: () => comingSoon('The bonus round is coming soon!'),
    history: () => go('history'),
  };
});

function comingSoon(msg) {
  sound('gentle');
  openSheet(`
    <div class="center">
      <div class="sheet-mascot">${mascotSVG('encourage')}</div>
      <h2>Coming soon!</h2>
      <p class="muted">${esc(msg)}</p>
      <button class="btn primary wide" data-action="close-sheet">OK</button>
    </div>`);
}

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
  completeChore(app.state, chore.id);
  commit();

  const overlay = document.createElement('div');
  overlay.className = 'celebrate';
  overlay.innerHTML = `
    <div class="celebrate-mascot">${mascotSVG()}</div>
    <div class="celebrate-text">${esc(pick(PRAISE))}</div>
    <div class="celebrate-gains">
      <span class="gain money">+${formatMoney(chore.pay)}</span>
      <span class="gain token">+1 ⭐</span>
    </div>
    <p class="tap-hint">Tap to keep going</p>`;
  document.body.appendChild(overlay);

  // The chore's emoji flies from its card into the monster's mouth.
  const flyer = document.createElement('div');
  flyer.className = 'flyer';
  flyer.textContent = chore.emoji || '⭐';
  const from = cardEl.querySelector('.chore-emoji').getBoundingClientRect();
  flyer.style.left = `${from.left + from.width / 2}px`;
  flyer.style.top = `${from.top + from.height / 2}px`;
  document.body.appendChild(flyer);

  // Force a layout so the transitions below start from the initial styles.
  const mouth = overlay.querySelector('.m-mouth').getBoundingClientRect();
  void flyer.offsetWidth;
  overlay.classList.add('open');
  const dx = mouth.left + mouth.width / 2 - (from.left + from.width / 2);
  const dy = mouth.top + mouth.height / 2 - (from.top + from.height / 2);
  flyer.style.transform = `translate(${dx}px, ${dy}px) scale(0.3) rotate(320deg)`;
  flyer.style.opacity = '0';

  const svg = overlay.querySelector('.mascot');
  setTimeout(() => {
    playMascot(svg, 'chomp', 700);
    sound('chomp');
    haptic([10, 60, 10, 60, 10]);
  }, 450);
  setTimeout(() => {
    flyer.remove();
    playMascot(svg, 'dance', 1800);
    overlay.classList.add('gains');
    sound('coin');
    confetti({ y: 0.45 });
  }, 1050);

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    overlay.classList.remove('open');
    setTimeout(() => overlay.remove(), 300);
    go('home', { fromBalance: before, tokenUp: true });
  };
  setTimeout(() => overlay.addEventListener('click', close), 900);
  setTimeout(close, 4200);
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
  const list = activeTx(app.state).slice().sort((a, b) => b.at.localeCompare(a.at));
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
