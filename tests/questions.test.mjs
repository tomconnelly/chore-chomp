import test from 'node:test';
import assert from 'node:assert/strict';
import * as Q from '../js/questions.js';

// Small seeded RNG so failures are reproducible.
function seeded(seed) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

function sample(type, level, n = 400, seed = 1) {
  const rng = seeded(seed);
  return Array.from({ length: n }, () => Q.generate(type, level, rng));
}

function evalBig(big) {
  const [a, op, b] = big.split(' ');
  return op === '+' ? +a + +b : op === '−' ? a - b : a * b;
}

test('add/sub: every level bridges a ten, answer is right and positive', () => {
  for (let level = 1; level <= Q.MAX_LEVEL.addsub; level++) {
    for (const q of sample('addsub', level)) {
      const [a, op, b] = q.big.split(' ').map((x) => (isNaN(x) ? x : Number(x)));
      assert.equal(q.answer, evalBig(q.big), q.big);
      assert.ok(q.answer > 0, q.big);
      const crosses = op === '+' ? (a % 10) + (b % 10) >= 10 : (a % 10) < (b % 10);
      assert.ok(crosses, `L${level} ${q.big} should bridge 10`);
      assert.ok(q.hint.length >= 3, 'has hint steps');
      assert.ok(!q.hint.join(' ').includes(`= ${q.answer}`), `L${level} ${q.big} hint gives the answer away: ${q.hint.join(' | ')}`);
      assert.ok(!q.hint.join(' ').includes('− 0 '), `no "minus 0" step: ${q.hint.join(' | ')}`);
    }
  }
});

test('add level 1 matches the spec example style (9 + x)', () => {
  const q = sample('addsub', 1, 1)[0];
  assert.match(q.big, /^9 \+ \d$/);
  assert.match(q.hint[0], /Make 10/);
});

test('times: level 1 only 2s, 5s, 10s; hints skip count without the answer', () => {
  for (const q of sample('times', 1)) assert.ok([2, 5, 10].includes(Number(q.big.split(' × ')[1])), q.big);
  for (let level = 1; level <= Q.MAX_LEVEL.times; level++) {
    for (const q of sample('times', level)) {
      assert.equal(q.answer, evalBig(q.big.replace('×', '*')));
      assert.ok(!q.hint.join(' ').split(/[ ,]+/).includes(String(q.answer)), `${q.big} hint: ${q.hint.join(' | ')}`);
    }
  }
});

test('money: amounts use the right coins per level, answers positive, hints never state the answer', () => {
  const step = { 1: 100, 2: 50, 3: 10, 4: 5 };
  for (let level = 1; level <= 4; level++) {
    for (const q of sample('money', level)) {
      assert.ok(q.answer > 0, q.text);
      assert.ok(q.money);
      const amounts = [...q.text.matchAll(/\$(\d+)(?:\.(\d\d))?/g)].map((m) => Number(m[1]) * 100 + Number(m[2] || 0));
      for (const a of amounts) assert.equal(a % step[level], 0, `L${level}: ${q.text}`);
      const hint = q.hint.join(' | ');
      const ans = Q.moneyText(q.answer);
      assert.ok(!hint.includes(` is ${ans}`) && !hint.includes(`= ${ans}`) && !hint.includes(`${ans}…`), `L${level} ${q.text} → ${hint}`);
    }
  }
});

test('real-world question is the actual shortfall', () => {
  const q = Q.realWorldQuestion(550, 450);
  assert.equal(q.answer, 100);
  assert.equal(q.kind, 'real');
  assert.equal(q.level, null);
  assert.match(q.text, /\$5\.50.*\$4\.50/);
  assert.equal(Q.realWorldQuestion(300, -100).answer, 300, 'negative balance counts as $0');
});

test('checkAnswer', () => {
  const plain = { money: false, answer: 16 };
  assert.ok(Q.checkAnswer(plain, '16'));
  assert.ok(!Q.checkAnswer(plain, '16.0'));
  assert.ok(!Q.checkAnswer(plain, ''));
  assert.ok(!Q.checkAnswer(plain, '15'));
  const money = { money: true, answer: 150 };
  assert.ok(Q.checkAnswer(money, '1.50'));
  assert.ok(Q.checkAnswer(money, '1.5'));
  assert.ok(!Q.checkAnswer(money, '150'), '150 means $150');
  assert.ok(Q.checkAnswer({ money: true, answer: 300 }, '3'));
});

test('levels: up after 3 first-try correct, down after 2 misses, per type', () => {
  const levels = {};
  assert.equal(Q.levelOf(levels, 'times'), 1);
  Q.recordOutcome(levels, 'times', 'first');
  Q.recordOutcome(levels, 'times', 'first');
  assert.equal(Q.recordOutcome(levels, 'times', 'first'), 1);
  assert.equal(Q.levelOf(levels, 'times'), 2);
  assert.equal(Q.levelOf(levels, 'addsub'), 1, 'other types unaffected');
  Q.recordOutcome(levels, 'times', 'miss');
  assert.equal(Q.recordOutcome(levels, 'times', 'miss'), -1);
  assert.equal(Q.levelOf(levels, 'times'), 1);
  // never below 1
  Q.recordOutcome(levels, 'times', 'miss');
  Q.recordOutcome(levels, 'times', 'miss');
  assert.equal(Q.levelOf(levels, 'times'), 1);
  // a retry-correct breaks the streak
  Q.recordOutcome(levels, 'money', 'first');
  Q.recordOutcome(levels, 'money', 'first');
  Q.recordOutcome(levels, 'money', 'retry');
  Q.recordOutcome(levels, 'money', 'first');
  assert.equal(Q.levelOf(levels, 'money'), 1);
  // never above max
  for (let i = 0; i < 50; i++) Q.recordOutcome(levels, 'money', 'first');
  assert.equal(Q.levelOf(levels, 'money'), Q.MAX_LEVEL.money);
});

test('pickType avoids three of a kind in a row', () => {
  for (let i = 0; i < 200; i++) assert.notEqual(Q.pickType(['times', 'times'], seeded(i)), 'times');
});

test('speechText strips emoji and reads symbols', () => {
  assert.equal(Q.speechText({ text: '🧸 7 × 4 = ?' }), '7 times 4 = ?');
});
