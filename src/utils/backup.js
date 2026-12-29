import { readAllAppKeys, writeRawKeys } from './storage';

export const BACKUP_FORMAT = 'gym-program-backup';
export const BACKUP_VERSION = 1;

/**
 * Export and restore of everything this app has stored.
 *
 * The backup holds raw strings keyed exactly as localStorage holds them, so it
 * captures data for profiles the UI no longer shows — the app is single-athlete
 * now, but keys from a second profile may still be sitting there, and a backup
 * that silently dropped them would lose data without ever saying so.
 */

/** Pad to two digits for a local-date filename. */
const pad = (n) => String(n).padStart(2, '0');

export function backupFilename(now = new Date()) {
  return `gym-program-backup-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.json`;
}

/** Collect the current contents of storage into a backup object. */
export function buildBackup(now = new Date()) {
  const data = readAllAppKeys();
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    keyCount: Object.keys(data).length,
    data,
  };
}

/**
 * Parse and validate a backup file.
 *
 * Deliberately strict about the envelope and forgiving about the contents: a
 * wrong file should be refused outright, but a backup holding one unparseable
 * profile is still worth restoring for the profiles that are intact.
 */
export function parseBackup(text) {
  let obj;
  try {
    obj = JSON.parse(text);
  } catch {
    return { ok: false, error: "That file isn't valid JSON." };
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    return { ok: false, error: "That file isn't a backup." };
  }
  if (obj.format !== BACKUP_FORMAT) {
    return { ok: false, error: "That file isn't a Gym Program backup." };
  }
  if (typeof obj.version !== 'number' || obj.version > BACKUP_VERSION) {
    return { ok: false, error: `That backup was made by a newer version of the app (v${obj.version}).` };
  }
  if (!obj.data || typeof obj.data !== 'object' || Array.isArray(obj.data)) {
    return { ok: false, error: 'That backup has no data in it.' };
  }
  const entries = Object.entries(obj.data)
    .filter(([k, v]) => typeof k === 'string' && k.startsWith('bjj_') && typeof v === 'string');
  if (entries.length === 0) {
    return { ok: false, error: 'That backup has no app data in it.' };
  }
  return { ok: true, backup: { ...obj, data: Object.fromEntries(entries) }, error: null };
}

/** Parse one stored value without letting a malformed one throw. */
function safeParse(raw, fallback) {
  try {
    const v = JSON.parse(raw);
    return v ?? fallback;
  } catch {
    return fallback;
  }
}

/**
 * Human-readable summary of what a backup holds, per profile.
 *
 * This is what makes "nothing was lost" checkable rather than asserted: the
 * same summary is shown before a restore and can be compared against the
 * figures the app shows afterwards.
 */
export function summariseBackup(backup) {
  const data = backup?.data ?? {};
  const profiles = new Map();
  const profileOf = (name) => {
    if (!profiles.has(name)) {
      profiles.set(name, { name, sessions: 0, oneRMs: 0, lifts: {}, firstDate: null, lastDate: null, hasBlock: false, hasDraft: false });
    }
    return profiles.get(name);
  };

  for (const [key, raw] of Object.entries(data)) {
    if (key === 'bjj_users') continue;
    // Every per-profile key type, so a new one is attributed to its profile in
    // the summary rather than counted as an anonymous extra. Restore works off
    // the raw map regardless, so an unlisted type was never at risk — it just
    // would not have been shown.
    const match = /^bjj_(1rm|log|block|hyrox|draft|programme|schema)_(.+)$/.exec(key);
    if (!match) continue;
    const [, kind, name] = match;
    const p = profileOf(name);

    if (kind === '1rm') {
      const rms = safeParse(raw, {});
      const entries = Object.entries(rms).filter(([, v]) => typeof v === 'number' && isFinite(v));
      p.oneRMs = entries.length;
      p.lifts = Object.fromEntries(entries.sort(([a], [b]) => a.localeCompare(b)));
    } else if (kind === 'log') {
      const logs = safeParse(raw, []);
      if (Array.isArray(logs)) {
        p.sessions = logs.length;
        const dates = logs.map((l) => l?.date).filter((d) => typeof d === 'string' && d).sort();
        p.firstDate = dates[0] ?? null;
        p.lastDate = dates[dates.length - 1] ?? null;
      }
    } else if (kind === 'block') {
      p.hasBlock = true;
    } else if (kind === 'draft') {
      p.hasDraft = true;
    }
  }

  const listed = safeParse(data.bjj_users ?? '[]', []);
  const active = Array.isArray(listed) && typeof listed[0] === 'string' ? listed[0] : null;

  return {
    exportedAt: backup?.exportedAt ?? null,
    keyCount: Object.keys(data).length,
    activeProfile: active,
    profiles: [...profiles.values()].sort((a, b) => a.name.localeCompare(b.name)),
  };
}

/** Apply a validated backup. Returns { ok, written, error }. */
export function restoreBackup(backup) {
  return writeRawKeys(backup?.data);
}

/** Trigger a file download in the browser. Separated so the rest is testable. */
export function downloadBackup(now = new Date()) {
  const backup = buildBackup(now);
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = backupFilename(now);
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return backup;
}
