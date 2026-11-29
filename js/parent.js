// First-run setup, PIN entry, and all parent-mode screens.
import { app, registerScreen, go, render, commit, APP_VERSION } from './core.js';
import {
  balance, tokens, formatMoney, parseMoney, FREQUENCIES, upsertChore, deleteChore, moveChore,
  adjustBalance, recordCashOut, undoTx, owedCredits, owedCredit, creditRepaid,
} from './store.js';
import { hashPin, checkPin, backupBlob, backupFilename, shareOrDownload, readBackupFile, wipe } from './persist.js';
import { esc, openSheet, closeSheet, confirmSheet, toast, pinPadHTML, bindPinPad } from './ui.js';
import { mascotSVG } from './mascot.js';
import { questionStats, toCSV } from './stats.js';
import { TYPES, levelOf, MAX_LEVEL } from './questions.js';
import { sound, setMuted } from './fx.js';

const BACKUP_DUE_DAYS = 14;

function weakPin(pin) {
  return /^(\d)\1{5}$/.test(pin) || '0123456789'.includes(pin) || '9876543210'.includes(pin);
}

function pickFile() {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json';
    input.onchange = () => resolve(input.files[0] || null);
    input.click();
  });
}

// ---------- PIN entry ----------

let failedAttempts = 0;
let lockedUntil = 0;

// once: check the PIN for a single action (e.g. a retry in a game) without
// leaving parent mode unlocked.
export function unlockParent(onSuccess, { title = 'Parent PIN', subtitle = 'Grown-ups only!', once = false } = {}) {
  if (app.parentUnlocked && !once) {
    onSuccess();
    return;
  }
  sound('tap');
  const sheet = openSheet(
    `${pinPadHTML(title, subtitle)}
     <div class="sheet-buttons">
       <button class="btn ghost" data-action="close-sheet">Cancel</button>
       <button class="btn ghost small" data-action="forgot">Forgot PIN?</button>
     </div>`,
    { forgot: forgotPin },
    { className: 'pin-sheet' },
  );
  bindPinPad(sheet, async (pin) => {
    if (Date.now() < lockedUntil) {
      return `Too many tries. Wait ${Math.ceil((lockedUntil - Date.now()) / 1000)} seconds.`;
    }
    if (await checkPin(app.state.pin, pin)) {
      failedAttempts = 0;
      if (!once) app.parentUnlocked = true;
      closeSheet();
      onSuccess();
      return true;
    }
    failedAttempts++;
    if (failedAttempts >= 5) {
      lockedUntil = Date.now() + 30000;
      failedAttempts = 0;
      return 'Too many tries. Wait 30 seconds.';
    }
    return 'That’s not the PIN.';
  });
}

async function forgotPin() {
  const ok = await confirmSheet({
    title: 'Forgot the PIN?',
    body: 'There’s no way to recover it, because it’s never stored. The only option is to <b>erase everything on this phone</b> and set up again. If you have a backup, choose <b>Set up</b> with a new PIN, then restore it from parent mode → Settings &amp; backup (that keeps your new PIN).',
    yes: 'Erase everything',
    no: 'Cancel',
    danger: true,
  });
  if (!ok) return;
  const sure = await confirmSheet({ title: 'Are you sure?', body: 'All chores, money and history on this phone will be deleted.', yes: 'Yes, erase', danger: true });
  if (!sure) return;
  wipe();
  location.reload();
}

function guard() {
  if (!app.parentUnlocked) {
    go('home');
    return false;
  }
  return true;
}

function head(title, backTo) {
  return `
    <div class="screen-head parent-head">
      <button class="icon-btn" data-action="nav" data-to="${backTo}" aria-label="Back">←</button>
      <h1>${esc(title)}</h1>
      <span></span>
    </div>`;
}

const nav = (el) => go(el.dataset.to);

// ---------- first-run setup ----------

registerScreen('setup', (root, params) => {
  const step = params.step || 'welcome';

  if (step === 'welcome') {
    root.innerHTML = `
      <div class="setup">
        <div class="setup-mascot">${mascotSVG()}</div>
        <h1 class="logo">Chore Chomp</h1>
        <p class="muted">Let’s get set up. This part is for a grown-up.</p>
        <button class="btn primary wide" data-action="start">Set up</button>
        <button class="btn ghost wide" data-action="restore">Restore from a backup</button>
        <a class="guide-link" href="guide.html">📖 What is Chore Chomp? Read the parent guide</a>
      </div>`;
    return {
      start: () => go('setup', { step: 'name' }),
      restore: async () => {
        const file = await pickFile();
        if (!file) return;
        const { state, error } = await readBackupFile(file);
        if (error) return toast(error, 3500);
        app.state = state;
        commit();
        if (!state.pin) return go('setup', { step: 'pin' });
        if (!state.child.name) return go('setup', { step: 'name' });
        toast('Backup restored 🎉');
        go('home');
      },
    };
  }

  if (step === 'name') {
    root.innerHTML = `
      <div class="setup">
        <h1>Who’s chomping chores?</h1>
        <label class="field">
          <span>Child’s first name</span>
          <input id="name" type="text" maxlength="20" autocomplete="off" autocapitalize="words" value="${esc(app.state.child.name)}">
        </label>
        <button class="btn primary wide" data-action="next">Next</button>
      </div>`;
    const input = root.querySelector('#name');
    setTimeout(() => input.focus(), 50);
    return {
      next: () => {
        const name = input.value.trim();
        if (!name) return toast('Type a name first');
        app.state.child.name = name;
        commit();
        go('setup', { step: app.state.pin ? 'done' : 'pin' });
      },
    };
  }

  if (step === 'pin') {
    root.innerHTML = `<div class="setup">${pinPadHTML('Choose a parent PIN', '6 digits. Keep it secret from little eyes!')}</div>`;
    let first = null;
    const pad = bindPinPad(root.querySelector('.setup'), async (pin) => {
      if (!first) {
        if (weakPin(pin)) return 'Too easy to guess. Try another.';
        first = pin;
        pad.reset('Type it again', 'Just to be sure.');
        return null;
      }
      if (pin !== first) {
        first = null;
        pad.reset('Choose a parent PIN', '6 digits. Keep it secret from little eyes!');
        return 'They didn’t match. Start again.';
      }
      app.state.pin = await hashPin(pin);
      commit();
      go('setup', { step: 'done' });
      return true;
    });
    return {};
  }

  // done
  root.innerHTML = `
    <div class="setup">
      <div class="setup-mascot">${mascotSVG('dance')}</div>
      <h1>All set!</h1>
      <p class="muted">I’ve added some sample chores. Tap 🔒 on the main screen to edit them in parent mode.</p>
      <p class="muted small">Tip: in Safari tap Share → <b>Add to Home Screen</b> so it works like an app (and offline).</p>
      <a class="guide-link" href="guide.html">📖 Read the parent guide: how everything works</a>
      <button class="btn primary wide" data-action="go">Let’s go!</button>
    </div>`;
  return { go: () => go('home') };
});

// ---------- parent home ----------

function backupDue() {
  const last = app.state.settings.lastBackupAt;
  if (!last) return app.state.transactions.length > 0;
  return Date.now() - new Date(last).getTime() > BACKUP_DUE_DAYS * 864e5;
}

registerScreen('parent', (root) => {
  if (!guard()) return;
  const s = app.state;
  const last = s.settings.lastBackupAt;
  root.innerHTML = `
    <div class="screen-head parent-head">
      <button class="btn ghost small" data-action="lock">🔓 Done</button>
      <h1>Parent mode</h1>
      <span></span>
    </div>
    ${backupDue() ? `
      <button class="banner warn" data-action="backup">
        💾 ${last ? `Last backup ${new Date(last).toLocaleDateString('en-AU')}` : 'No backup yet'}. Tap to back up now.
      </button>` : ''}
    <section class="card summary">
      <div><small>${esc(s.child.name)}’s money</small><strong>${formatMoney(balance(s))}</strong></div>
      <div><small>Bonus tokens</small><strong>⭐ ${tokens(s)}</strong></div>
    </section>
    ${owedHTML()}
    <div class="menu">
      <button class="menu-item" data-action="nav" data-to="parent-chores"><span>🧹</span>Chores<em>${s.chores.length}</em></button>
      <button class="menu-item" data-action="adjust"><span>➕</span>Adjust balance</button>
      <button class="menu-item" data-action="cashout"><span>💵</span>Cash paid out</button>
      <button class="menu-item" data-action="nav" data-to="parent-tx"><span>🧾</span>Transactions &amp; undo</button>
      <button class="menu-item" data-action="nav" data-to="parent-stats"><span>📊</span>Maths progress<em>${s.questionLog.length || ''}</em></button>
      <button class="menu-item" data-action="nav" data-to="parent-settings"><span>⚙️</span>Settings &amp; backup</button>
      <a class="menu-item" href="guide.html"><span>📖</span>Parent guide</a>
    </div>`;
  return {
    lock: () => {
      app.parentUnlocked = false;
      go('home');
    },
    nav,
    adjust: openAdjust,
    cashout: openCashOut,
    backup: doBackup,
  };
});

function owedHTML() {
  const owed = owedCredits(app.state);
  if (!owed.length) return '';
  const chores = app.state.chores;
  return `<section class="card owed-list">
    <small class="muted">Owed chores (borrowed, ${owed.length} of 2)</small>
    ${owed.map((t) => {
      const c = chores.find((x) => x.id === t.choreId);
      return `<p>${esc(c.emoji)} ${esc(c.name)}: borrowed ${formatMoney(t.amount)}</p>`;
    }).join('')}
    <p class="muted small">To cancel one, undo it in Transactions.</p>
  </section>`;
}

function moneySheet({ title, intro, button, withDirection, onSave }) {
  const sheet = openSheet(
    `<h2>${esc(title)}</h2>
     <p class="muted">${intro}</p>
     ${withDirection ? `
       <div class="seg" role="radiogroup">
         <button class="seg-btn on" data-action="dir" data-dir="1">Add money</button>
         <button class="seg-btn" data-action="dir" data-dir="-1">Take money</button>
       </div>` : ''}
     <label class="field"><span>Amount</span><input id="amt" type="text" inputmode="decimal" placeholder="$0.00" autocomplete="off"></label>
     <label class="field"><span>Note (optional)</span><input id="note" type="text" maxlength="60" autocomplete="off"></label>
     <div class="sheet-buttons">
       <button class="btn ghost" data-action="close-sheet">Cancel</button>
       <button class="btn primary" data-action="save">${esc(button)}</button>
     </div>`,
    {
      dir: (el) => {
        sheet.querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('on', b === el));
      },
      save: () => {
        const cents = parseMoney(sheet.querySelector('#amt').value);
        if (!cents) return toast('Enter an amount, like 2.50');
        const dir = withDirection ? Number(sheet.querySelector('.seg-btn.on').dataset.dir) : 1;
        onSave(cents * dir, sheet.querySelector('#note').value.trim());
        closeSheet();
        render();
      },
    },
  );
  setTimeout(() => sheet.querySelector('#amt').focus(), 300);
}

function openAdjust() {
  moneySheet({
    title: 'Adjust balance',
    intro: `Current balance: <b>${formatMoney(balance(app.state))}</b>`,
    button: 'Save',
    withDirection: true,
    onSave: (cents, note) => {
      adjustBalance(app.state, cents, note);
      commit();
      toast(`${cents > 0 ? 'Added' : 'Took'} ${formatMoney(Math.abs(cents))}`);
    },
  });
}

function openCashOut() {
  moneySheet({
    title: 'Cash paid out',
    intro: `Record real money you’ve given ${esc(app.state.child.name)}. It comes off her balance. Current balance: <b>${formatMoney(balance(app.state))}</b>`,
    button: 'Record',
    onSave: (cents, note) => {
      recordCashOut(app.state, cents, note);
      commit();
      toast(`Recorded ${formatMoney(cents)} paid out`);
    },
  });
}

// ---------- chores ----------

const EMOJIS = ['🛏️', '🍽️', '🧼', '👕', '🧸', '🗑️', '🧹', '🧺', '🧽', '🚿', '🦷', '📚', '🎒', '👟', '🐶', '🐱', '🐟', '🐰', '🌱', '🪴', '🍳', '🥕', '🚗', '🎹', '🛒', '📦', '🪥', '⭐'];

registerScreen('parent-chores', (root) => {
  if (!guard()) return;
  const list = app.state.chores;
  root.innerHTML = `
    ${head('Chores', 'parent')}
    <div class="edit-list">
      ${list.map((c, i) => `
        <div class="edit-row">
          <span class="chore-emoji">${esc(c.emoji)}</span>
          <button class="edit-main" data-action="edit" data-id="${c.id}">
            <b>${esc(c.name)}</b>
            <small>${formatMoney(c.pay)} · ${FREQUENCIES[c.freq]}</small>
          </button>
          <div class="reorder">
            <button class="icon-btn tiny" data-action="move" data-id="${c.id}" data-dir="-1" ${i === 0 ? 'disabled' : ''} aria-label="Move up">▲</button>
            <button class="icon-btn tiny" data-action="move" data-id="${c.id}" data-dir="1" ${i === list.length - 1 ? 'disabled' : ''} aria-label="Move down">▼</button>
          </div>
        </div>`).join('') || '<p class="muted center">No chores yet.</p>'}
    </div>
    <button class="btn primary wide" data-action="add">+ Add a chore</button>`;
  return {
    nav,
    add: () => editChore(null),
    edit: (el) => editChore(app.state.chores.find((c) => c.id === el.dataset.id)),
    move: (el) => {
      moveChore(app.state, el.dataset.id, Number(el.dataset.dir));
      commit();
      render();
    },
  };
});

function editChore(chore) {
  const c = chore || { name: '', emoji: '⭐', pay: 100, freq: 'daily' };
  const sheet = openSheet(
    `<h2>${chore ? 'Edit chore' : 'New chore'}</h2>
     <div class="emoji-grid">
       ${EMOJIS.map((e) => `<button class="emoji-opt ${e === c.emoji ? 'on' : ''}" data-action="emoji" data-e="${e}">${e}</button>`).join('')}
     </div>
     <label class="field"><span>Chore</span><input id="cname" type="text" maxlength="40" value="${esc(c.name)}" autocomplete="off" autocapitalize="sentences"></label>
     <label class="field"><span>Pay</span><input id="cpay" type="text" inputmode="decimal" value="${(c.pay / 100).toFixed(2)}" autocomplete="off"></label>
     <div class="field"><span>How often</span>
       <div class="seg">
         ${Object.entries(FREQUENCIES).map(([k, v]) => `<button class="seg-btn ${k === c.freq ? 'on' : ''}" data-action="freq" data-f="${k}">${v}</button>`).join('')}
       </div>
     </div>
     <p class="muted small">Daily chores reset at midnight, weekly ones on Monday. “Any time” chores can be done again and again.</p>
     <div class="sheet-buttons">
       ${chore ? '<button class="btn danger" data-action="delete">Delete</button>' : ''}
       <button class="btn ghost" data-action="close-sheet">Cancel</button>
       <button class="btn primary" data-action="save">Save</button>
     </div>`,
    {
      emoji: (el) => sheet.querySelectorAll('.emoji-opt').forEach((b) => b.classList.toggle('on', b === el)),
      freq: (el) => sheet.querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('on', b === el)),
      save: () => {
        const name = sheet.querySelector('#cname').value.trim();
        const pay = parseMoney(sheet.querySelector('#cpay').value);
        if (!name) return toast('Give the chore a name');
        if (pay == null) return toast('Pay should be an amount, like 0.50');
        upsertChore(app.state, {
          ...(chore ? { id: chore.id } : {}),
          name,
          pay,
          emoji: sheet.querySelector('.emoji-opt.on')?.dataset.e || '⭐',
          freq: sheet.querySelector('.seg-btn.on')?.dataset.f || 'daily',
        });
        commit();
        closeSheet();
        render();
      },
      delete: async () => {
        const owedNote = owedCredit(app.state, chore.id) ? ' It’s currently <b>owed</b>: deleting it cancels that debt (she keeps the borrowed money).' : '';
        const ok = await confirmSheet({ title: `Delete “${chore.name}”?`, body: `Money already earned from it stays in the history.${owedNote}`, yes: 'Delete', danger: true });
        if (!ok) return;
        deleteChore(app.state, chore.id);
        commit();
        render();
      },
    },
  );
}

// ---------- transactions ----------

const TYPE_LABELS = { chore: 'Chore', adjust: 'Adjustment', cashout: 'Cash out', purchase: 'Purchase', credit: 'Borrowed', boost: 'Boost game', bonus: 'Bonus round' };

function txValue(t) {
  const parts = [];
  if (t.amount) parts.push(`${t.amount > 0 ? '+' : ''}${formatMoney(t.amount)}`);
  if (t.tokens) parts.push(`${t.tokens > 0 ? '+' : ''}${t.tokens} ⭐`);
  return parts.join(' · ') || '—';
}

function undoNote(t) {
  if (t.type === 'chore' && t.repaysTx) return ' The chore becomes <b>owed</b> again.';
  if (t.type === 'chore') return ' If the bonus token was already used, only the money comes back off.';
  if (t.type === 'credit' && creditRepaid(app.state, t.id)) {
    return ' She has <b>already done that chore for no pay</b>, so undoing takes the borrowed money back and she still won’t get paid for it. Use Adjust balance if you want to pay her.';
  }
  if (t.type === 'credit') return ' The chore will no longer be owed.';
  if (t.type === 'purchase') return ' The money goes back into her balance.';
  if (t.type === 'boost') return ' This takes back everything she earned in that Boost Game.';
  if (t.type === 'bonus') return ' This takes back what she won and gives the ⭐ token back.';
  return '';
}

let txLimit = 50;

registerScreen('parent-tx', (root) => {
  if (!guard()) return;
  const all = app.state.transactions.slice().sort((a, b) => b.at.localeCompare(a.at));
  const shown = all.slice(0, txLimit);
  root.innerHTML = `
    ${head('Transactions', 'parent')}
    <div class="tx-list">
      ${shown.map((t) => `
        <div class="tx-row ${t.undoneAt ? 'undone' : ''}">
          <span class="hist-emoji">${esc(t.emoji || '•')}</span>
          <div class="tx-main">
            <b>${esc(t.label)}</b>
            <small>${TYPE_LABELS[t.type] || t.type} · ${new Date(t.at).toLocaleString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</small>
          </div>
          <div class="tx-side">
            <span class="tx-val">${txValue(t)}</span>
            ${t.undoneAt ? '<span class="tag">Undone</span>' : `<button class="btn ghost tiny" data-action="undo" data-id="${t.id}">Undo</button>`}
          </div>
        </div>`).join('') || '<p class="muted center">No transactions yet.</p>'}
    </div>
    ${all.length > txLimit ? '<button class="btn ghost wide" data-action="more">Show more</button>' : ''}`;
  return {
    nav: (el) => {
      txLimit = 50;
      nav(el);
    },
    more: () => {
      txLimit += 50;
      render();
    },
    undo: async (el) => {
      const t = app.state.transactions.find((x) => x.id === el.dataset.id);
      const ok = await confirmSheet({
        title: `Undo “${t.label}”?`,
        body: `This reverses <b>${txValue(t)}</b>.${undoNote(t)}`,
        yes: 'Undo it',
      });
      if (!ok) return;
      undoTx(app.state, t.id);
      commit();
      toast('Undone');
      render();
    },
  };
});

// ---------- maths progress ----------

const PERIODS = [[7, 'Last 7 days'], [30, 'Last 30 days'], [0, 'All time']];
let statsPeriod = 30;
let logLimit = 30;

const secsText = (ms) => (ms == null ? '–' : `${Math.round(ms / 1000)}s`);

function typeCard(type, t, verdict) {
  const lvl = levelOf(app.state.levels, type);
  return `
    <section class="card stat-card ${verdict || ''}">
      <div class="stat-head">
        <b>${esc(t.name)}</b>
        ${verdict === 'strong' ? '<span class="tag good">💪 Strongest</span>' : verdict === 'weak' ? '<span class="tag warn">🌱 Needs practice</span>' : ''}
      </div>
      ${t.n ? `
        <div class="bar"><span style="width:${t.pct}%"></span><i style="width:${t.firstPct}%"></i></div>
        <div class="stat-nums">
          <span><b>${t.pct}%</b> right</span>
          <span><b>${t.firstPct}%</b> first go</span>
          <span><b>${t.n}</b> questions</span>
        </div>
        <div class="stat-nums muted">
          <span>Avg ${secsText(t.avgMs)} per question</span>
          <span>${secsText(t.avgFirstKeyMs)} to start typing</span>
          <span>Level ${lvl}/${MAX_LEVEL[type]}</span>
        </div>
        ${t.kinds.length > 1 ? `<div class="kinds">${t.kinds.map((k) => `<span>${esc(k.name)} <b>${k.pct}%</b> <small>(${k.n})</small></span>`).join('')}</div>` : ''}`
      : `<p class="muted small">No questions yet. Level ${lvl}/${MAX_LEVEL[type]}.</p>`}
    </section>`;
}

registerScreen('parent-stats', (root) => {
  if (!guard()) return;
  const log = app.state.questionLog;
  const since = statsPeriod ? new Date(Date.now() - statsPeriod * 864e5).toISOString() : null;
  const st = questionStats(log, since);
  const recent = log.slice().sort((a, b) => b.at.localeCompare(a.at)).slice(0, logLimit);

  root.innerHTML = `
    ${head('Maths progress', 'parent')}
    <div class="seg">
      ${PERIODS.map(([d, label]) => `<button class="seg-btn ${d === statsPeriod ? 'on' : ''}" data-action="period" data-d="${d}">${label}</button>`).join('')}
    </div>
    ${st.total.n ? `
      <section class="card summary">
        <div><small>Questions</small><strong>${st.total.n}</strong></div>
        <div><small>Right</small><strong>${st.total.pct}%</strong></div>
      </section>
      ${st.tricky.length ? `<section class="card tricky"><small class="muted">Trickiest right now</small>
        ${st.tricky.map((k) => `<p>🌱 ${esc(k.name)}: ${k.pct}% right <small class="muted">(${k.n} questions)</small></p>`).join('')}</section>` : ''}`
      : '<p class="muted center">No questions in this period yet.</p>'}
    ${TYPES.map((t) => typeCard(t, st.byType[t], t === st.strongest ? 'strong' : t === st.weakest ? 'weak' : null)).join('')}
    <p class="muted small">“First go” means right on the first try with no hint. Bars: light = right in the end, bright = first go.</p>
    <button class="btn primary wide" data-action="csv" ${log.length ? '' : 'disabled'}>⬇️ Export question log (CSV)</button>

    <h3 class="log-title">Question log</h3>
    <div class="qlog">
      ${recent.map((e) => `
        <div class="qrow ${e.correct ? 'ok' : 'miss'}">
          <div class="qrow-main">
            <span class="qmark">${e.correct ? '✓' : e.quit ? '⏹' : '✗'}</span>
            <div>
              <b>${esc(e.question)}</b>
              <small>Answer ${esc(e.answer)} · she typed ${e.answers.length ? esc(e.answers.join(', ')) : '–'}</small>
              <small class="muted">${new Date(e.at).toLocaleString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
                · ${e.game === 'boost' ? 'Boost' : 'Bonus'} · start ${secsText(e.firstKeyMs)} · total ${secsText(e.totalMs)}
                ${e.hintUsed ? ' · 💡 hint' : ''}${e.retryUsed ? ' · 🔁 parent retry' : ''}${e.quit ? ' · stopped' : ''}</small>
            </div>
          </div>
        </div>`).join('') || '<p class="muted center">Nothing yet.</p>'}
    </div>
    ${log.length > logLimit ? '<button class="btn ghost wide" data-action="more">Show more</button>' : ''}`;

  return {
    nav: (el) => {
      logLimit = 30;
      nav(el);
    },
    period: (el) => {
      statsPeriod = Number(el.dataset.d);
      render();
    },
    more: () => {
      logLimit += 50;
      render();
    },
    csv: async () => {
      const d = new Date();
      const p = (n) => String(n).padStart(2, '0');
      const name = `chore-chomp-questions-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}.csv`;
      const result = await shareOrDownload(new Blob([toCSV(log)], { type: 'text/csv' }), name);
      if (result !== 'cancelled') toast('Question log exported');
    },
  };
});

// ---------- settings ----------

async function doBackup() {
  const result = await shareOrDownload(backupBlob(app.state), backupFilename());
  if (result === 'cancelled') return;
  app.state.settings.lastBackupAt = new Date().toISOString();
  commit();
  toast('Backup saved 💾');
  render();
}

function dataSize() {
  const kb = JSON.stringify(app.state).length / 1024;
  return kb < 1024 ? `${Math.max(1, Math.round(kb))} KB` : `${(kb / 1024).toFixed(1)} MB`;
}

registerScreen('parent-settings', (root) => {
  if (!guard()) return;
  const s = app.state;
  root.innerHTML = `
    ${head('Settings', 'parent')}
    <section class="card">
      <label class="field"><span>Child’s name</span>
        <div class="inline"><input id="name" type="text" maxlength="20" value="${esc(s.child.name)}" autocomplete="off"><button class="btn primary small" data-action="save-name">Save</button></div>
      </label>
    </section>
    <section class="card">
      <button class="menu-item" data-action="sound"><span>${s.settings.muted ? '🔇' : '🔊'}</span>Sound<em>${s.settings.muted ? 'Off' : 'On'}</em></button>
      <button class="menu-item" data-action="pin"><span>🔑</span>Change PIN</button>
    </section>
    <section class="card">
      <h3>Backup</h3>
      <p class="muted small">Everything is stored only on this phone. Save a backup file (e.g. to Files or iCloud Drive) every week or two.
        ${s.settings.lastBackupAt ? `Last backup: ${new Date(s.settings.lastBackupAt).toLocaleString('en-AU')}.` : 'No backup yet.'}</p>
      <button class="menu-item" data-action="backup"><span>💾</span>Back up now</button>
      <button class="menu-item" data-action="restore"><span>📂</span>Restore from a backup</button>
    </section>
    <section class="card">
      <button class="menu-item danger-text" data-action="erase"><span>🧨</span>Erase everything</button>
    </section>
    <p class="muted small center">Chore Chomp v${APP_VERSION} · ${dataSize()} saved on this phone</p>`;
  return {
    nav,
    'save-name': () => {
      const name = root.querySelector('#name').value.trim();
      if (!name) return toast('Type a name first');
      s.child.name = name;
      commit();
      toast('Saved');
    },
    sound: () => {
      s.settings.muted = !s.settings.muted;
      setMuted(s.settings.muted);
      commit();
      render();
    },
    pin: changePin,
    backup: doBackup,
    restore: async () => {
      const file = await pickFile();
      if (!file) return;
      const { state, error } = await readBackupFile(file);
      if (error) return toast(error, 3500);
      const ok = await confirmSheet({
        title: 'Restore this backup?',
        body: `It has <b>${state.chores.length}</b> chores, <b>${state.transactions.length}</b> transactions and a balance of <b>${formatMoney(balance(state))}</b>. Everything on this phone now will be replaced. Your current PIN stays the same.`,
        yes: 'Restore',
        danger: true,
      });
      if (!ok) return;
      state.pin = app.state.pin;
      app.state = state;
      setMuted(state.settings.muted);
      commit();
      toast('Backup restored 🎉');
      go('parent');
    },
    erase: async () => {
      const ok = await confirmSheet({ title: 'Erase everything?', body: 'All chores, money, history and the PIN will be deleted from this phone. Make a backup first if you might want it back.', yes: 'Erase', danger: true });
      if (!ok) return;
      const sure = await confirmSheet({ title: 'Really erase?', body: 'This can’t be undone.', yes: 'Yes, erase', danger: true });
      if (!sure) return;
      wipe();
      location.reload();
    },
  };
});

function changePin() {
  const sheet = openSheet(
    `${pinPadHTML('Current PIN', '')}
     <div class="sheet-buttons"><button class="btn ghost" data-action="close-sheet">Cancel</button></div>`,
    {},
    { className: 'pin-sheet' },
  );
  let stage = 'current';
  let first = null;
  const pad = bindPinPad(sheet, async (pin) => {
    if (stage === 'current') {
      if (!(await checkPin(app.state.pin, pin))) return 'That’s not the PIN.';
      stage = 'new';
      pad.reset('New PIN', '6 digits');
      return null;
    }
    if (stage === 'new') {
      if (weakPin(pin)) return 'Too easy to guess. Try another.';
      first = pin;
      stage = 'confirm';
      pad.reset('Type the new PIN again', '');
      return null;
    }
    if (pin !== first) {
      stage = 'new';
      pad.reset('New PIN', '6 digits');
      return 'They didn’t match. Try again.';
    }
    app.state.pin = await hashPin(pin);
    commit();
    closeSheet();
    toast('PIN changed 🔑');
    return true;
  });
}
