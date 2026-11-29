import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../js/store.js';

function setup(bal = 0) {
  const s = S.emptyState();
  s.chores = [
    { id: 'bed', name: 'Bed', emoji: '🛏️', pay: 50, freq: 'daily' },
    { id: 'room', name: 'Room', emoji: '🧸', pay: 200, freq: 'weekly' },
    { id: 'dish', name: 'Dishes', emoji: '🧼', pay: 100, freq: 'anytime' },
    { id: 'hug', name: 'Free hug', emoji: '🤗', pay: 0, freq: 'anytime' },
  ];
  if (bal) S.adjustBalance(s, bal);
  return s;
}

test('purchase deducts and can be undone', () => {
  const s = setup(1000);
  const tx = S.purchase(s, 495, { label: 'Bought a treat', emoji: '🍭' });
  assert.equal(S.balance(s), 505);
  S.undoTx(s, tx.id);
  assert.equal(S.balance(s), 1000);
  assert.throws(() => S.purchase(s, 0));
});

test('purchase options: enough money', () => {
  const s = setup(1000);
  assert.deepEqual(S.purchaseOptions(s, 1000), { short: 0, canAfford: true, canBoost: false, canBorrow: false });
});

test('purchase options: short by $5 or less offers boost and borrow', () => {
  const s = setup(300);
  const o = S.purchaseOptions(s, 800);
  assert.equal(o.short, 500);
  assert.equal(o.canBoost, true);
  assert.equal(o.canBorrow, true);
});

test('purchase options: short by more than $5 has no boost', () => {
  const s = setup(300);
  const o = S.purchaseOptions(s, 900); // short $6, max borrow $1.50 + $5 boost later = $6.50
  assert.equal(o.canBoost, false);
  assert.equal(o.canBorrow, true);
  const far = S.purchaseOptions(s, 2000); // short $17, can never get there
  assert.equal(far.canBorrow, false);
  assert.equal(far.canBoost, false);
});

test('borrowing gives half now, chore then pays nothing but still earns a token', () => {
  const s = setup();
  const credit = S.borrow(s, 'room');
  assert.equal(credit.amount, 100);
  assert.equal(S.balance(s), 100);
  assert.equal(S.owedCredit(s, 'room').id, credit.id);
  const done = S.completeChore(s, 'room');
  assert.equal(done.amount, 0);
  assert.equal(done.tokens, 1);
  assert.equal(done.repaysTx, credit.id);
  assert.equal(S.owedCredit(s, 'room'), null);
  assert.equal(S.balance(s), 100);
  assert.equal(S.tokens(s), 1);
});

test('next time after paying back, the chore pays normally', () => {
  const s = setup();
  S.borrow(s, 'dish');
  S.completeChore(s, 'dish');
  const again = S.completeChore(s, 'dish');
  assert.equal(again.amount, 100);
});

test('max 2 owed chores, one per chore, none on unpaid chores', () => {
  const s = setup();
  S.borrow(s, 'bed');
  assert.throws(() => S.borrow(s, 'bed'), 'same chore twice');
  assert.throws(() => S.borrow(s, 'hug'), 'zero-pay chore');
  S.borrow(s, 'room');
  assert.equal(S.borrowSlots(s), 0);
  assert.deepEqual(S.borrowableChores(s), []);
  assert.throws(() => S.borrow(s, 'dish'));
  assert.equal(S.maxBorrow(s), 0);
});

test('maxBorrow uses the best chores for the free slots', () => {
  const s = setup();
  assert.equal(S.maxBorrow(s), 100 + 50); // room + dish
  S.borrow(s, 'room');
  assert.equal(S.maxBorrow(s), 50);
});

test('undoing a credit cancels the debt; undoing the repayment makes it owed again', () => {
  const s = setup();
  const c = S.borrow(s, 'dish');
  S.undoTx(s, c.id);
  assert.equal(S.owedCredits(s).length, 0);
  assert.equal(S.balance(s), 0);

  const c2 = S.borrow(s, 'dish');
  const rep = S.completeChore(s, 'dish');
  assert.equal(S.creditRepaid(s, c2.id), true);
  S.undoTx(s, rep.id);
  assert.equal(S.owedCredit(s, 'dish').id, c2.id);
});

test('deleting an owed chore cancels the debt', () => {
  const s = setup();
  S.borrow(s, 'room');
  S.deleteChore(s, 'room');
  assert.equal(S.owedCredits(s).length, 0);
  assert.equal(S.borrowSlots(s), 2);
});

test('odd chore pay rounds the borrowed half', () => {
  assert.equal(S.borrowAmount({ pay: 75 }), 38);
  assert.equal(S.borrowAmount({ pay: 50 }), 25);
});

test('save plan covers the gap using the best chores', () => {
  const s = setup();
  const plan = S.savePlan(s, 450);
  assert.deepEqual(plan.map((c) => c.id), ['room', 'dish', 'bed', 'room']);
  assert.ok(plan.reduce((a, c) => a + c.pay, 0) >= 450);
  S.borrow(s, 'room');
  assert.ok(!S.savePlan(s, 450).some((c) => c.id === 'room'), 'owed chores do not count');
  assert.deepEqual(S.savePlan(s, 0), []);
});

test('boost session: one transaction that grows, reversible as a whole', () => {
  const s = setup(300);
  const tx = S.startBoost(s, 'sess1');
  assert.equal(S.balance(s), 300);
  S.payGame(s, tx.id, 100);
  S.payGame(s, tx.id, 100);
  assert.equal(S.balance(s), 500);
  assert.equal(s.transactions.filter((t) => t.type === 'boost').length, 1);
  S.undoTx(s, tx.id);
  assert.equal(S.balance(s), 300);
  assert.equal(S.payGame(s, tx.id, 100), null, 'cannot pay into an undone session');
});

test('boost is no longer offered once $5 has been earned this purchase', () => {
  const s = setup(300);
  assert.equal(S.purchaseOptions(s, 700, 0).canBoost, true);
  assert.equal(S.purchaseOptions(s, 700, 500).canBoost, false);
});

test('bonus round spends a token; undo returns the token and the winnings', () => {
  const s = setup();
  assert.throws(() => S.startBonus(s, 'r0'), 'needs a token');
  S.completeChore(s, 'dish');
  S.completeChore(s, 'dish');
  assert.equal(S.tokens(s), 2);
  const round = S.startBonus(s, 'r1');
  assert.equal(S.tokens(s), 1);
  for (let i = 0; i < 7; i++) S.payGame(s, round.id, S.BONUS_REWARD);
  assert.equal(S.balance(s), 200 + 70);
  S.undoTx(s, round.id);
  assert.equal(S.tokens(s), 2);
  assert.equal(S.balance(s), 200);
});
