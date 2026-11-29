import test from 'node:test';
import assert from 'node:assert/strict';
import { questionStats, toCSV, kindName } from '../js/stats.js';

let n = 0;
function entry(type, kind, { correct = true, answers = ['1'], hint = false, retry = false, quit = false, at = '2026-11-20T10:00:00.000Z', total = 5000, first = 2000 } = {}) {
  return {
    id: String(n++), at, game: 'bonus', type, kind, level: 1, question: 'Q', answer: '1',
    answers, correct, firstKeyMs: first, totalMs: total, hintUsed: hint, retryUsed: retry, ...(quit ? { quit } : {}),
  };
}

function log() {
  return [
    // times: 6/6 right first time
    ...Array.from({ length: 6 }, () => entry('times', 'x5')),
    // addsub: 3 first-try, 1 after hint, 2 missed
    entry('addsub', 'add'), entry('addsub', 'add'), entry('addsub', 'add'),
    entry('addsub', 'sub', { hint: true, answers: ['3', '4'] }),
    entry('addsub', 'sub', { correct: false, answers: ['1', '2'] }),
    entry('addsub', 'sub', { correct: false, answers: ['1', '2'] }),
    // money: only 2 (not enough for a verdict); one stopped early (ignored)
    entry('money', 'change'), entry('money', 'change', { correct: false, answers: ['1', '2'] }),
    entry('money', 'change', { quit: true, correct: false }),
  ];
}

test('per-type percentages and times', () => {
  const s = questionStats(log());
  assert.equal(s.total.n, 14);
  assert.equal(s.byType.times.pct, 100);
  assert.equal(s.byType.addsub.n, 6);
  assert.equal(s.byType.addsub.pct, 67);
  assert.equal(s.byType.addsub.firstPct, 50);
  assert.equal(s.byType.addsub.hints, 1);
  assert.equal(s.byType.money.n, 2, 'stopped-early question excluded');
  assert.equal(s.byType.times.avgMs, 5000);
  assert.equal(s.byType.times.avgFirstKeyMs, 2000);
});

test('strongest and weakest need enough questions', () => {
  const s = questionStats(log());
  assert.equal(s.strongest, 'times');
  assert.equal(s.weakest, 'addsub');
});

test('tricky kinds: at least 3 tries and under 70%', () => {
  const s = questionStats(log());
  assert.deepEqual(s.tricky.map((k) => k.kind), ['sub']);
  assert.equal(s.tricky[0].name, 'Taking away');
});

test('since filter', () => {
  const l = [...log(), entry('money', 'total', { at: '2026-11-28T10:00:00.000Z' })];
  const s = questionStats(l, '2026-11-25T00:00:00.000Z');
  assert.equal(s.total.n, 1);
  assert.equal(s.strongest, null);
});

test('empty log', () => {
  const s = questionStats([]);
  assert.equal(s.total.n, 0);
  assert.equal(s.byType.money.pct, null);
  assert.equal(s.strongest, null);
});

test('CSV has a header, one row per question, and escapes commas and quotes', () => {
  const e = entry('money', 'change', { answers: ['1.50', '2'] });
  e.question = 'A toy costs $3.50, "really"';
  const csv = toCSV([e]);
  const lines = csv.trim().split('\r\n');
  assert.equal(lines.length, 2);
  assert.match(lines[0], /^date_time,game,type,kind,level,question,correct_answer,her_answers,correct,seconds_to_first_key,total_seconds,hint_used,retry_used,stopped_early$/);
  assert.ok(lines[1].includes('"A toy costs $3.50, ""really"""'));
  assert.ok(lines[1].includes('1.50 | 2'));
  assert.ok(lines[1].includes(',2.0,5.0,'));
});

test('kind names', () => {
  assert.equal(kindName('x7'), '×7 table');
  assert.equal(kindName('howmore'), 'How much more');
});
