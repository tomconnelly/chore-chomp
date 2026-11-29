// Question-log statistics and CSV export. Pure logic (no DOM).
import { TYPES, TYPE_NAMES } from './questions.js';

const MIN_FOR_VERDICT = 5; // questions of a type before calling it strong or weak

export function kindName(kind) {
  if (/^x\d+$/.test(kind)) return `×${kind.slice(1)} table`;
  return {
    add: 'Adding',
    sub: 'Taking away',
    change: 'Change',
    total: 'Totals',
    howmore: 'How much more',
    real: 'Real shopping (Boost)',
  }[kind] || kind;
}

const avg = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);

// Questions she finished (stopping a game mid-question doesn't count).
function finished(log, since) {
  return log.filter((e) => !e.quit && (!since || e.at >= since));
}

function summarise(entries) {
  const n = entries.length;
  const correct = entries.filter((e) => e.correct).length;
  const firstTry = entries.filter((e) => e.correct && e.answers.length === 1 && !e.hintUsed && !e.retryUsed).length;
  return {
    n,
    correct,
    firstTry,
    pct: n ? Math.round((correct / n) * 100) : null,
    firstPct: n ? Math.round((firstTry / n) * 100) : null,
    avgMs: avg(entries.map((e) => e.totalMs).filter((x) => x != null)),
    avgFirstKeyMs: avg(entries.map((e) => e.firstKeyMs).filter((x) => x != null)),
    hints: entries.filter((e) => e.hintUsed).length,
  };
}

// since: ISO string or null for all time.
export function questionStats(log, since = null) {
  const entries = finished(log, since);
  const byType = {};
  for (const type of TYPES) {
    const list = entries.filter((e) => e.type === type);
    const kinds = {};
    for (const e of list) (kinds[e.kind] ||= []).push(e);
    byType[type] = {
      ...summarise(list),
      name: TYPE_NAMES[type],
      kinds: Object.entries(kinds)
        .map(([kind, l]) => ({ kind, name: kindName(kind), ...summarise(l) }))
        .sort((a, b) => a.pct - b.pct || b.n - a.n),
    };
  }

  // Strongest and weakest type by right-first-time rate, once there's enough data.
  const rated = TYPES.filter((t) => byType[t].n >= MIN_FOR_VERDICT).sort((a, b) => byType[b].firstPct - byType[a].firstPct);
  let strongest = null;
  let weakest = null;
  if (rated.length >= 2 && byType[rated[0]].firstPct > byType[rated.at(-1)].firstPct) {
    strongest = rated[0];
    weakest = rated.at(-1);
  } else if (rated.length === 1) {
    if (byType[rated[0]].firstPct >= 75) strongest = rated[0];
    else if (byType[rated[0]].firstPct < 50) weakest = rated[0];
  }

  // Trickiest specific kinds (e.g. ×7 table) with at least 3 tries and under 70% right.
  const tricky = TYPES.flatMap((t) => byType[t].kinds)
    .filter((k) => k.n >= 3 && k.pct < 70)
    .sort((a, b) => a.pct - b.pct)
    .slice(0, 3);

  return { total: summarise(entries), byType, strongest, weakest, tricky };
}

// ---------- CSV ----------

const COLUMNS = [
  ['date_time', (e) => localDateTime(e.at)],
  ['game', (e) => e.game],
  ['type', (e) => e.type],
  ['kind', (e) => e.kind],
  ['level', (e) => e.level ?? ''],
  ['question', (e) => e.question],
  ['correct_answer', (e) => e.answer],
  ['her_answers', (e) => e.answers.join(' | ')],
  ['correct', (e) => (e.correct ? 'yes' : 'no')],
  ['seconds_to_first_key', (e) => secs(e.firstKeyMs)],
  ['total_seconds', (e) => secs(e.totalMs)],
  ['hint_used', (e) => (e.hintUsed ? 'yes' : 'no')],
  ['retry_used', (e) => (e.retryUsed ? 'yes' : 'no')],
  ['stopped_early', (e) => (e.quit ? 'yes' : 'no')],
];

function secs(ms) {
  return ms == null ? '' : (ms / 1000).toFixed(1);
}

function localDateTime(iso) {
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function cell(v) {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCSV(log) {
  const rows = [COLUMNS.map(([h]) => h).join(',')];
  for (const e of log) rows.push(COLUMNS.map(([, f]) => cell(f(e))).join(','));
  return rows.join('\r\n') + '\r\n';
}
