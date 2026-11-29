// Maths question engine: generators, strategy hints, answer checking and
// per-type adaptive levels. Pure logic (no DOM); rng is injectable for tests.
import { parseMoney } from './store.js';

export const TYPES = ['addsub', 'times', 'money'];
export const TYPE_NAMES = { addsub: 'Adding & taking away', times: 'Times tables', money: 'Money' };
export const MAX_LEVEL = { addsub: 7, times: 5, money: 4 };

const UP_AFTER = 3; // first-try correct answers in a row to step up
const DOWN_AFTER = 2; // missed questions in a row to step down

const randInt = (rng, lo, hi) => lo + Math.floor(rng() * (hi - lo + 1));
const pickOne = (rng, list) => list[Math.floor(rng() * list.length)];

// $5 for whole dollars, $3.50 otherwise.
export function moneyText(cents) {
  const d = Math.floor(cents / 100);
  const c = cents % 100;
  return c ? `$${d}.${String(c).padStart(2, '0')}` : `$${d}`;
}

function centsText(cents) {
  return cents >= 100 ? moneyText(cents) : `${cents}c`;
}

// ---------- adding & taking away (bridging 10) ----------

function addHint(a, b) {
  // a + b where b is a single digit that crosses the next ten.
  const next = Math.ceil((a + 1) / 10) * 10;
  const need = next - a;
  return [
    `Make ${next}! ${a} needs ${need} more to make ${next}.`,
    `Split ${b} into ${need} and ${b - need}.`,
    `${a} + ${need} = ${next}`,
    `Now ${next} + ${b - need} = ?`,
  ];
}

function subHint(a, b) {
  // a − b where b is a single digit that crosses back past a ten.
  const ten = Math.floor(a / 10) * 10;
  const down = a - ten;
  return [
    `Jump back to ${ten} first.`,
    `${a} − ${down} = ${ten}`,
    `You still need to take away ${b - down} more.`,
    `${ten} − ${b - down} = ?`,
  ];
}

function genAddSub(level, rng) {
  let a;
  let b;
  let op = '+';
  let hint;
  switch (level) {
    case 1: // 9 + x
      a = 9;
      b = randInt(rng, 2, 9);
      break;
    case 2: // 6–8 + x, crossing 10
      a = randInt(rng, 6, 8);
      b = randInt(rng, 11 - a, 9);
      break;
    case 3: // teen − x, crossing 10
      op = '−';
      a = randInt(rng, 11, 17);
      b = randInt(rng, a - 9, 9);
      break;
    case 4: // 2-digit + 1-digit, crossing a ten
      a = randInt(rng, 2, 8) * 10 + randInt(rng, 3, 9);
      b = randInt(rng, 11 - (a % 10), 9);
      break;
    case 5: // 2-digit − 1-digit, crossing a ten
      op = '−';
      a = randInt(rng, 2, 9) * 10 + randInt(rng, 1, 6);
      b = randInt(rng, (a % 10) + 1, 9);
      break;
    case 6: { // 2-digit + 2-digit, ones cross ten
      const ao = randInt(rng, 3, 9);
      a = randInt(rng, 1, 5) * 10 + ao;
      const bo = randInt(rng, 11 - ao, 9);
      b = randInt(rng, 1, 3) * 10 + bo;
      break;
    }
    default: { // 2-digit − 2-digit, ones cross ten
      op = '−';
      const ao = randInt(rng, 1, 6);
      a = randInt(rng, 5, 9) * 10 + ao;
      const bo = randInt(rng, ao + 1, 9);
      b = randInt(rng, 1, Math.floor(a / 10) - 2) * 10 + bo;
    }
  }

  if (b >= 10) {
    // Tens first, then make the next ten with the ones.
    const tens = Math.floor(b / 10) * 10;
    const ones = b % 10;
    const mid = op === '+' ? a + tens : a - tens;
    hint = [
      `Do the tens first: ${a} ${op} ${tens} = ${mid}`,
      ...(op === '+' ? addHint(mid, ones) : subHint(mid, ones)),
    ];
  } else {
    hint = op === '+' ? addHint(a, b) : subHint(a, b);
  }

  const answer = op === '+' ? a + b : a - b;
  return {
    type: 'addsub',
    level,
    kind: op === '+' ? 'add' : 'sub',
    big: `${a} ${op} ${b}`,
    text: `${a} ${op} ${b} = ?`,
    answer,
    money: false,
    hintTitle: 'Make-10 trick',
    hint,
  };
}

// ---------- times tables (skip counting) ----------

const TABLES = { 1: [2, 5, 10], 2: [2, 5, 10], 3: [3, 4], 4: [3, 4, 6, 8], 5: [6, 7, 8, 9] };

function genTimes(level, rng) {
  const by = pickOne(rng, TABLES[level] || TABLES[5]);
  const jumps = level === 1 ? randInt(rng, 2, 6) : randInt(rng, 2, 10);
  // Hint counts in the friendlier number (e.g. 10 × 7 → count in 10s).
  const easy = [2, 5, 10];
  const [hBy, hJumps] = easy.includes(jumps) && !easy.includes(by) ? [jumps, by] : [by, jumps];
  const shown = [];
  for (let i = 1; i <= Math.min(hJumps - 1, 3); i++) shown.push(hBy * i);
  return {
    type: 'times',
    level,
    kind: `x${by}`,
    big: `${jumps} × ${by}`,
    text: `${jumps} × ${by} = ?`,
    answer: jumps * by,
    money: false,
    hintTitle: 'Skip counting',
    hint: [
      `Count in ${hBy}s, ${hJumps} jumps.`,
      `${shown.join(', ')}, …`,
      `Count your jumps on your fingers until you get to ${hJumps}!`,
    ],
  };
}

// ---------- money word problems (counting up) ----------

// [emoji, name, plural?]
const ITEMS = [
  ['🧸', 'A toy'], ['🍦', 'An ice cream'], ['📚', 'A book'], ['🎨', 'Paints', true],
  ['🍪', 'Biscuits', true], ['⚽', 'A ball'], ['🪀', 'A yo-yo'], ['🖍️', 'Crayons', true],
];
const costs = (item) => (item[2] ? 'cost' : 'costs');
const is = (item) => (item[2] ? 'are' : 'is');
const lower = (name) => (name.startsWith('A') && name[1] === ' ') || name.startsWith('An ') ? name[0].toLowerCase() + name.slice(1) : name.toLowerCase();

// Amount in cents on the step size for this level.
function amount(level, rng, loDollars, hiDollars) {
  const step = { 1: 100, 2: 50, 3: 10, 4: 5 }[level] || 5;
  const lo = Math.ceil((loDollars * 100) / step);
  const hi = Math.floor((hiDollars * 100) / step);
  let v = randInt(rng, lo, hi) * step;
  // Make sure harder levels actually use the smaller coins.
  if (step < 100 && v % 100 === 0) v += step;
  return v;
}

// Count up from `from` to `to` in friendly jumps: to the next 10c, the next
// dollar, whole dollars, then the last few cents. She adds the jumps herself.
function countUpHint(from, to) {
  const steps = [`Count up from ${moneyText(from)} to ${moneyText(to)}.`];
  let at = from;
  const jump = (target) => {
    if (target <= at || target > to) return;
    const gap = target - at;
    steps.push(gap >= 200 && gap % 100 === 0
      ? `Count the dollars: ${moneyText(at)} → ${moneyText(at + 100)} → … → ${moneyText(target)}`
      : `${moneyText(at)} → ${moneyText(target)} is ${centsText(gap)}`);
    at = target;
  };
  jump(Math.ceil(at / 10) * 10);
  jump(Math.ceil(at / 100) * 100);
  jump(Math.floor(to / 100) * 100);
  jump(to);
  steps.push(steps.length === 2 ? 'How many dollar jumps?' : 'Add up your jumps!');
  return steps;
}

function genMoney(level, rng) {
  const kind = pickOne(rng, ['change', 'total', 'howmore']);
  const item = pickOne(rng, ITEMS);
  const [emoji, name] = item;
  if (kind === 'change') {
    const paid = level <= 2 ? pickOne(rng, [500, 1000]) : pickOne(rng, [500, 1000, 2000]);
    const price = amount(level, rng, 1, paid / 100 - (level === 1 ? 2 : 1));
    return {
      type: 'money', level, kind, emoji,
      text: `${name} ${costs(item)} ${moneyText(price)}. You pay with ${moneyText(paid)}. How much change?`,
      answer: paid - price,
      money: true,
      hintTitle: 'Count up',
      hint: countUpHint(price, paid),
    };
  }
  if (kind === 'total') {
    const item2 = pickOne(rng, ITEMS.filter((i) => i[0] !== emoji));
    const [emoji2, name2] = item2;
    const a = amount(level, rng, 1, 5);
    const b = amount(level, rng, level === 1 ? 2 : 1, 4);
    const ad = Math.floor(a / 100) * 100;
    const bd = Math.floor(b / 100) * 100;
    let hint;
    if (a % 100 === 0 && b % 100 === 0) {
      // Whole dollars: count on from the bigger amount.
      const [big, small] = a >= b ? [a, b] : [b, a];
      hint = [
        `Start with the bigger one: ${moneyText(big)}`,
        `Count on ${small / 100} more dollars: ${moneyText(big + 100)}, ${moneyText(big + 200)}…`,
        'Where do you stop?',
      ];
      if (small === 200) hint[1] = `Count on 2 more dollars: ${moneyText(big + 100)}, …`;
    } else {
      hint = [`Add the dollars first: ${moneyText(ad)} + ${moneyText(bd)} = ${moneyText(ad + bd)}`];
    }
    if (a % 100 || b % 100) {
      hint.push(`Now add the cents: ${centsText(a % 100)} + ${centsText(b % 100)}`);
      hint.push('Remember: 100c makes $1!');
    }
    if (a % 100 || b % 100) hint.push('Put them together!');
    return {
      type: 'money', level, kind, emoji: `${emoji} ${emoji2}`,
      text: `${name} ${is(item)} ${moneyText(a)} and ${lower(name2)} ${is(item2)} ${moneyText(b)}. How much altogether?`,
      answer: a + b,
      money: true,
      hintTitle: 'Dollars, then cents',
      hint,
    };
  }
  const have = amount(level, rng, 1, 6);
  const cost = have + amount(level, rng, level === 1 ? 2 : 1, 5);
  return {
    type: 'money', level, kind, emoji,
    text: `${name} ${costs(item)} ${moneyText(cost)}. You have ${moneyText(have)}. How much more do you need?`,
    answer: cost - have,
    money: true,
    hintTitle: 'Count up',
    hint: countUpHint(have, cost),
  };
}

const GENERATORS = { addsub: genAddSub, times: genTimes, money: genMoney };

export function generate(type, level, rng = Math.random) {
  const lvl = Math.max(1, Math.min(MAX_LEVEL[type], level || 1));
  return GENERATORS[type](lvl, rng);
}

// The Boost Game always opens with her real shortfall.
export function realWorldQuestion(price, have, emoji = '🛍️') {
  return {
    type: 'money',
    level: null, // not part of the adaptive levels
    kind: 'real',
    emoji,
    text: `It costs ${moneyText(price)}. You have ${moneyText(Math.max(0, have))}. How much more money do you need?`,
    answer: price - Math.max(0, have),
    money: true,
    hintTitle: 'Count up',
    hint: countUpHint(Math.max(0, have), price),
  };
}

// Picks a type at random, avoiding the same type three times running.
export function pickType(recent = [], rng = Math.random) {
  const [a, b] = recent.slice(-2);
  const options = a && a === b ? TYPES.filter((t) => t !== a) : TYPES;
  return pickOne(rng, options);
}

export function checkAnswer(q, typed) {
  if (typed == null || String(typed).trim() === '') return false;
  if (q.money) return parseMoney(typed) === q.answer;
  return /^\d+$/.test(String(typed)) && Number(typed) === q.answer;
}

export function answerText(q) {
  return q.money ? moneyText(q.answer) : String(q.answer);
}

// ---------- adaptive levels ----------

export function levelOf(levels, type) {
  return levels?.[type]?.level || 1;
}

// outcome: 'first' (right first go), 'retry' (right on a later go), 'miss'.
// Returns +1, -1 or 0 for the level change. Mutates levels.
export function recordOutcome(levels, type, outcome) {
  const l = (levels[type] ||= { level: 1, streak: 0, misses: 0 });
  let change = 0;
  if (outcome === 'first') {
    l.streak++;
    l.misses = 0;
    if (l.streak >= UP_AFTER && l.level < MAX_LEVEL[type]) {
      l.level++;
      l.streak = 0;
      change = 1;
    }
  } else if (outcome === 'retry') {
    l.streak = 0;
    l.misses = 0;
  } else {
    l.streak = 0;
    l.misses++;
    if (l.misses >= DOWN_AFTER && l.level > 1) {
      l.level--;
      l.misses = 0;
      change = -1;
    }
  }
  return change;
}

// Short spoken version for the read-aloud button (no emoji).
export function speechText(q) {
  return (q.text || '').replace(/\p{Extended_Pictographic}|️/gu, '').replace(/−/g, 'take away').replace(/×/g, 'times').trim();
}
