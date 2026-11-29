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
  // A chore that was borrowed against pays nothing this time (it still earns a token).
  const credit = owedCredit(state, chore.id);
  return addTx(state, {
    at: now.toISOString(),
    type: 'chore',
    amount: credit ? 0 : chore.pay,
    tokens: 1,
    choreId: chore.id,
    label: credit ? `${chore.name} (paid back)` : chore.name,
    emoji: chore.emoji,
    ...(credit ? { repaysTx: credit.id } : {}),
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

// ---------- buying ----------

export const MAX_OWED = 2;
export const BOOST_LIMIT = 500; // the Boost Game can earn at most $5 per purchase

export function purchase(state, cents, { label = 'Bought something', emoji = '🛍️' } = {}) {
  if (!(cents > 0)) throw new Error('Price must be more than zero');
  return addTx(state, { type: 'purchase', amount: -cents, label, emoji });
}

// A Boost Game session is one transaction whose amount grows with each right
// answer, so a parent can reverse the whole session in one go.
export function startBoost(state, sessionId) {
  return addTx(state, { type: 'boost', amount: 0, label: 'Boost game', emoji: '⚡', sessionId });
}

// ---------- bonus round ----------

export const BONUS_QUESTIONS = 10;
export const BONUS_REWARD = 10; // 10c per right answer, so at most $1 a round

// One transaction per round: spends a token, and its amount grows with each right answer.
export function startBonus(state, sessionId) {
  if (tokens(state) < 1) throw new Error('No bonus tokens');
  return addTx(state, { type: 'bonus', amount: 0, tokens: -1, label: 'Bonus round', emoji: '⭐', sessionId });
}

// Adds winnings to a Boost Game or Bonus Round transaction.
export function payGame(state, txId, cents) {
  const tx = state.transactions.find((t) => t.id === txId);
  if (!tx || !['boost', 'bonus'].includes(tx.type) || tx.undoneAt) return null;
  tx.amount += cents;
  return tx;
}

export function shortfall(state, price) {
  return Math.max(0, price - balance(state));
}

// ---------- credit (borrowing against a future chore) ----------
// A credit is "owed" until an active chore transaction repays it. Owed state is
// derived from transactions, so undoing either side keeps everything consistent.
// Credits for deleted chores are dropped (the debt is cancelled).

export function owedCredits(state) {
  const active = activeTx(state);
  const repaid = new Set(active.filter((t) => t.repaysTx).map((t) => t.repaysTx));
  const choreIds = new Set(state.chores.map((c) => c.id));
  return active
    .filter((t) => t.type === 'credit' && !repaid.has(t.id) && choreIds.has(t.choreId))
    .sort((a, b) => a.at.localeCompare(b.at));
}

export function owedCredit(state, choreId) {
  return owedCredits(state).find((t) => t.choreId === choreId) || null;
}

export function borrowAmount(chore) {
  return Math.round(chore.pay / 2);
}

export function borrowSlots(state) {
  return Math.max(0, MAX_OWED - owedCredits(state).length);
}

export function borrowableChores(state) {
  if (!borrowSlots(state)) return [];
  const owed = new Set(owedCredits(state).map((t) => t.choreId));
  return state.chores.filter((c) => c.pay > 0 && !owed.has(c.id));
}

// The most she could get by borrowing on her best remaining chores.
export function maxBorrow(state) {
  return borrowableChores(state)
    .map(borrowAmount)
    .sort((a, b) => b - a)
    .slice(0, borrowSlots(state))
    .reduce((a, b) => a + b, 0);
}

export function borrow(state, choreId) {
  const chore = borrowableChores(state).find((c) => c.id === choreId);
  if (!chore) throw new Error('Can’t borrow on that chore');
  return addTx(state, {
    type: 'credit',
    amount: borrowAmount(chore),
    choreId: chore.id,
    label: `Borrowed on ${chore.name}`,
    emoji: '🤝',
  });
}

export function creditRepaid(state, creditId) {
  return activeTx(state).some((t) => t.repaysTx === creditId);
}

// What the purchase screen can offer for a given price. boostEarned is what the
// Boost Game has already paid in this purchase session.
export function purchaseOptions(state, price, boostEarned = 0) {
  const short = shortfall(state, price);
  const boostLeft = Math.max(0, BOOST_LIMIT - boostEarned);
  const canBoost = short > 0 && short <= BOOST_LIMIT && boostLeft > 0;
  // Borrowing is only worth offering if it (plus any boost still to come) could get her there.
  const canBorrow = short > 0 && borrowSlots(state) > 0 && maxBorrow(state) + boostLeft >= short && maxBorrow(state) > 0;
  return { short, canAfford: short === 0, canBoost, canBorrow };
}

// A concrete "save up" plan: cycle through the best-paying chores until the gap is covered.
export function savePlan(state, short, limit = 30) {
  const owed = new Set(owedCredits(state).map((t) => t.choreId));
  const paying = state.chores.filter((c) => c.pay > 0 && !owed.has(c.id)).sort((a, b) => b.pay - a.pay);
  if (!paying.length || short <= 0) return [];
  const plan = [];
  let total = 0;
  for (let i = 0; total < short && plan.length < limit; i++) {
    const c = paying[i % paying.length];
    plan.push(c);
    total += c.pay;
  }
  return plan;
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
    transactions: s.transactions || [],
    questionLog: s.questionLog || [],
    levels: s.levels || {},
    schema: SCHEMA_VERSION,
  };
}
