// Pure data logic: no DOM, no storage. Money is always integer cents.
// The balance and token count are derived from the transaction list, so
// undoing a transaction (marking it undone) can never leave totals out of sync.

export const SCHEMA_VERSION = 1;

export const FREQUENCIES = {
  daily: 'Every day',
  weekly: 'Every week',
  anytime: 'Any time',
};

export function uid() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

export function sampleChores() {
  const list = [
    ['Make your bed', '🛏️', 50, 'daily'],
    ['Set the table', '🍽️', 50, 'daily'],
    ['Unpack the dishwasher', '🧼', 100, 'anytime'],
    ['Fold the washing', '👕', 100, 'anytime'],
    ['Tidy your bedroom', '🧸', 200, 'weekly'],
    ['Put the bins out', '🗑️', 100, 'weekly'],
  ];
  return list.map(([name, emoji, pay, freq]) => ({ id: uid(), name, emoji, pay, freq }));
}

export function emptyState() {
  return {
    schema: SCHEMA_VERSION,
    createdAt: new Date().toISOString(),
    child: { name: '' },
    pin: null, // { salt, hash, iterations }
    settings: { muted: false, lastBackupAt: null },
    chores: sampleChores(),
    owed: [], // stage 2
    transactions: [],
    questionLog: [], // stage 3
    levels: {}, // stage 3
  };
}

// ---------- money ----------

const aud = new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'AUD' });

export function formatMoney(cents) {
  return aud.format(cents / 100);
}

// Parses "2", "2.5", "$2.50", ".5" → cents. Returns null if invalid.
export function parseMoney(text) {
  const s = String(text ?? '').replace(/[$,\s]/g, '');
  if (!/^\d*(\.\d{0,2})?$/.test(s) || s === '' || s === '.') return null;
  const [d, c = ''] = s.split('.');
  return Number(d || 0) * 100 + Number((c + '00').slice(0, 2));
}

// ---------- transactions ----------

export function activeTx(state) {
  return state.transactions.filter((t) => !t.undoneAt);
}

export function balance(state) {
  return activeTx(state).reduce((sum, t) => sum + (t.amount || 0), 0);
}

// Tokens are summed in time order and never allowed below zero. That way, undoing
// a chore whose token was already spent doesn't leave a "token debt".
export function tokens(state) {
  const sorted = activeTx(state).slice().sort((a, b) => a.at.localeCompare(b.at));
  let n = 0;
  for (const t of sorted) n = Math.max(0, n + (t.tokens || 0));
  return n;
}

function addTx(state, tx) {
  const full = { id: uid(), at: new Date().toISOString(), amount: 0, tokens: 0, ...tx };
  state.transactions.push(full);
  return full;
}

export function completeChore(state, choreId, now = new Date()) {
  const chore = state.chores.find((c) => c.id === choreId);
  if (!chore) throw new Error('Chore not found');
  if (!isChoreAvailable(state, chore, now)) throw new Error('Chore already done');
  return addTx(state, {
    at: now.toISOString(),
    type: 'chore',
    amount: chore.pay,
    tokens: 1,
    choreId: chore.id,
    label: chore.name,
    emoji: chore.emoji,
  });
}

export function adjustBalance(state, cents, note) {
  return addTx(state, { type: 'adjust', amount: cents, label: note || 'Balance adjustment', emoji: cents >= 0 ? '➕' : '➖' });
}

export function recordCashOut(state, cents, note) {
  return addTx(state, { type: 'cashout', amount: -Math.abs(cents), label: note || 'Cash paid out', emoji: '💵' });
}

export function undoTx(state, txId) {
  const tx = state.transactions.find((t) => t.id === txId);
  if (!tx || tx.undoneAt) return null;
  tx.undoneAt = new Date().toISOString();
  return tx;
}

// ---------- chore periods ----------

function pad(n) {
  return String(n).padStart(2, '0');
}

export function dayKey(date) {
  const d = new Date(date);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// Weeks start on Monday (local time).
export function weekKey(date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  const sinceMonday = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - sinceMonday);
  return dayKey(d);
}

export function periodKey(freq, date) {
  if (freq === 'daily') return dayKey(date);
  if (freq === 'weekly') return weekKey(date);
  return null;
}

export function lastDone(state, choreId) {
  let last = null;
  for (const t of activeTx(state)) {
    if (t.type === 'chore' && t.choreId === choreId && (!last || t.at > last.at)) last = t;
  }
  return last;
}

export function isChoreAvailable(state, chore, now = new Date()) {
  if (chore.freq === 'anytime') return true;
  const last = lastDone(state, chore.id);
  if (!last) return true;
  return periodKey(chore.freq, last.at) !== periodKey(chore.freq, now);
}

export function resetLabel(freq) {
  if (freq === 'daily') return 'Back tomorrow';
  if (freq === 'weekly') return 'Back on Monday';
  return '';
}

// ---------- chores ----------

export function upsertChore(state, chore) {
  const i = state.chores.findIndex((c) => c.id === chore.id);
  if (i >= 0) state.chores[i] = { ...state.chores[i], ...chore };
  else state.chores.push({ id: uid(), ...chore });
}

export function deleteChore(state, choreId) {
  state.chores = state.chores.filter((c) => c.id !== choreId);
}

export function moveChore(state, choreId, dir) {
  const i = state.chores.findIndex((c) => c.id === choreId);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= state.chores.length) return;
  [state.chores[i], state.chores[j]] = [state.chores[j], state.chores[i]];
}

// ---------- backup ----------

export function validateBackup(data) {
  if (!data || typeof data !== 'object') return 'That file isn’t a Chore Chomp backup.';
  if (data.app !== 'chore-chomp' || !data.state) return 'That file isn’t a Chore Chomp backup.';
  const s = data.state;
  if (!Array.isArray(s.transactions) || !Array.isArray(s.chores)) return 'The backup looks damaged.';
  if ((s.schema || 0) > SCHEMA_VERSION) return 'This backup is from a newer version of Chore Chomp. Update the app first.';
  return null;
}

// Fills in any fields added in later versions so old saves keep working.
export function migrate(s) {
  const base = emptyState();
  return {
    ...base,
    ...s,
    child: { ...base.child, ...s.child },
    settings: { ...base.settings, ...s.settings },
    chores: Array.isArray(s.chores) ? s.chores : base.chores,
    owed: s.owed || [],
    transactions: s.transactions || [],
    questionLog: s.questionLog || [],
    levels: s.levels || {},
    schema: SCHEMA_VERSION,
  };
}
