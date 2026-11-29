// Run: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../js/store.js';

function setup() {
  const s = S.emptyState();
  s.chores = [
    { id: 'bed', name: 'Bed', emoji: '🛏️', pay: 50, freq: 'daily' },
    { id: 'bins', name: 'Bins', emoji: '🗑️', pay: 100, freq: 'weekly' },
    { id: 'dish', name: 'Dishes', emoji: '🧼', pay: 100, freq: 'anytime' },
  ];
  return s;
}

test('parseMoney / formatMoney', () => {
  assert.equal(S.parseMoney('2'), 200);
  assert.equal(S.parseMoney('2.5'), 250);
  assert.equal(S.parseMoney('$2.50'), 250);
  assert.equal(S.parseMoney('.5'), 50);
  assert.equal(S.parseMoney('0.05'), 5);
  assert.equal(S.parseMoney('2.555'), null);
  assert.equal(S.parseMoney('abc'), null);
  assert.equal(S.parseMoney(''), null);
  assert.equal(S.formatMoney(250), '$2.50');
  assert.equal(S.formatMoney(-100), '-$1.00');
});

test('chore pays money and a token', () => {
  const s = setup();
  S.completeChore(s, 'bed', new Date(2026, 10, 30, 9));
  assert.equal(S.balance(s), 50);
  assert.equal(S.tokens(s), 1);
});

test('daily chore resets at midnight', () => {
  const s = setup();
  const bed = s.chores[0];
  S.completeChore(s, 'bed', new Date(2026, 10, 30, 9));
  assert.equal(S.isChoreAvailable(s, bed, new Date(2026, 10, 30, 23, 59)), false);
  assert.throws(() => S.completeChore(s, 'bed', new Date(2026, 10, 30, 20)));
  assert.equal(S.isChoreAvailable(s, bed, new Date(2026, 11, 1, 0, 1)), true);
});

test('weekly chore resets on Monday', () => {
  const s = setup();
  const bins = s.chores[1];
  // Wed 2 Dec 2026
  S.completeChore(s, 'bins', new Date(2026, 11, 2, 18));
  assert.equal(S.isChoreAvailable(s, bins, new Date(2026, 11, 6, 22)), false); // Sunday
  assert.equal(S.isChoreAvailable(s, bins, new Date(2026, 11, 7, 7)), true); // Monday
});

test('anytime chore can repeat', () => {
  const s = setup();
  S.completeChore(s, 'dish');
  S.completeChore(s, 'dish');
  assert.equal(S.balance(s), 200);
  assert.equal(S.tokens(s), 2);
});

test('undo chore removes money and token, and frees the chore', () => {
  const s = setup();
  const now = new Date();
  const tx = S.completeChore(s, 'bed', now);
  S.undoTx(s, tx.id);
  assert.equal(S.balance(s), 0);
  assert.equal(S.tokens(s), 0);
  assert.equal(S.isChoreAvailable(s, s.chores[0], now), true);
  assert.equal(S.undoTx(s, tx.id), null, 'cannot undo twice');
});

test('undoing a chore whose token was spent never makes tokens negative', () => {
  const s = setup();
  const t1 = S.completeChore(s, 'dish', new Date(2026, 10, 30, 9));
  s.transactions.push({ id: 'spend', at: new Date(2026, 10, 30, 10).toISOString(), type: 'bonus', amount: 0, tokens: -1 });
  S.undoTx(s, t1.id);
  assert.equal(S.tokens(s), 0);
  assert.equal(S.balance(s), 0);
  S.completeChore(s, 'dish', new Date(2026, 10, 30, 11));
  assert.equal(S.tokens(s), 1, 'next chore earns a usable token');
});

test('adjust and cash out', () => {
  const s = setup();
  S.adjustBalance(s, 500, 'Birthday');
  S.adjustBalance(s, -100);
  S.recordCashOut(s, 250);
  assert.equal(S.balance(s), 150);
});

test('backup validation and migration', () => {
  assert.ok(S.validateBackup({}));
  assert.ok(S.validateBackup({ app: 'chore-chomp', state: { schema: 99, chores: [], transactions: [] } }));
  assert.equal(S.validateBackup({ app: 'chore-chomp', state: { chores: [], transactions: [] } }), null);
  const m = S.migrate({ chores: [], transactions: [], child: { name: 'G' } });
  assert.deepEqual(m.transactions, []);
  assert.equal(m.settings.muted, false);
  assert.equal(m.child.name, 'G');
});
