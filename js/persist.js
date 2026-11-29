// Saving to the device, PIN hashing, and backup files.
import { emptyState, migrate, validateBackup } from './store.js';

const KEY = 'chorechomp.v1';

export function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    return migrate(JSON.parse(raw));
  } catch (e) {
    console.error('Could not load saved data', e);
    return null;
  }
}

export function save(state) {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    return true;
  } catch (e) {
    console.error('Could not save', e);
    return false;
  }
}

export function fresh() {
  return emptyState();
}

export function wipe() {
  localStorage.removeItem(KEY);
}

// Ask the browser not to evict our data (best effort; Safari decides).
export async function requestPersistence() {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) {
      await navigator.storage.persist();
    }
  } catch {
    /* not supported */
  }
}

// ---------- PIN (PBKDF2-SHA256, random salt) ----------

const ITERATIONS = 150000;

function toHex(buf) {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function fromHex(hex) {
  return new Uint8Array(hex.match(/../g).map((h) => parseInt(h, 16)));
}

async function derive(pin, saltBytes, iterations) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: saltBytes, iterations }, key, 256);
  return toHex(bits);
}

export async function hashPin(pin) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return { salt: toHex(salt), hash: await derive(pin, salt, ITERATIONS), iterations: ITERATIONS };
}

export async function checkPin(record, pin) {
  if (!record) return false;
  const hash = await derive(pin, fromHex(record.salt), record.iterations);
  return hash === record.hash;
}

// ---------- backup files ----------

export function backupBlob(state) {
  const payload = { app: 'chore-chomp', exportedAt: new Date().toISOString(), state };
  return new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
}

export function backupFilename() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `chore-chomp-backup-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}.json`;
}

// On iPhone the share sheet is the reliable way to save a file (Save to Files,
// AirDrop, Mail). Elsewhere fall back to a normal download.
export async function shareOrDownload(blob, filename) {
  const file = new File([blob], filename, { type: blob.type });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: filename });
      return 'shared';
    } catch (e) {
      if (e.name === 'AbortError') return 'cancelled';
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return 'downloaded';
}

// Returns { state } or { error }.
export async function readBackupFile(file) {
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {
    return { error: 'That file isn’t a Chore Chomp backup.' };
  }
  const error = validateBackup(data);
  if (error) return { error };
  return { state: migrate(data.state) };
}
