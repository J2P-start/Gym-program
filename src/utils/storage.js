import { localDateStr } from './dates';
import { DEFAULT_HYROX } from '../data/hyrox';

const KEY_USERS = 'bjj_users';
const APP_PREFIX = 'bjj_';
const key1RM = (u) => `bjj_1rm_${u}`;
const keyLog = (u) => `bjj_log_${u}`;
const keyBlock = (u) => `bjj_block_${u}`;
const keyHyrox = (u) => `bjj_hyrox_${u}`;
const keyDraft = (u) => `bjj_draft_${u}`;
const keyProgramme = (u) => `bjj_programme_${u}`;
const keySchema = (u) => `bjj_schema_${u}`;

/**
 * Programme state for the current routine. A new key — nothing existing is
 * renamed or repurposed — holding only things that had no home before:
 * preferences, and the per-lift RIR correction.
 */
export const DEFAULT_PROGRAMME = {
  swapStrengthDays: false,   // move the squat day to Monday
  zone2Modality: 'Bike',
  rirOffsets: {},            // exercise name → kg added to the prescribed load
  extraSets: {},             // exercise name → accepted extra working sets
  dismissedVolumeBump: null, // ISO date the suggestion was last declined
};

function get(key, fallback) {
  try {
    const v = localStorage.getItem(key);
    return v !== null ? JSON.parse(v) : fallback;
  } catch {
    return fallback;
  }
}

function set(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function storageAvailable() {
  try {
    const t = '__test__';
    localStorage.setItem(t, '1');
    localStorage.removeItem(t);
    return true;
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* Raw key access — for backup and restore only                        */
/*                                                                     */
/* These deliberately work in raw strings rather than parsed objects.  */
/* A backup has to round-trip whatever is actually in storage, even a  */
/* value this app can no longer parse: re-serialising through JSON     */
/* would quietly "clean" a corrupt entry into something else, and the  */
/* one job of a backup is to give back exactly what was there.         */
/* ------------------------------------------------------------------ */

/** Every app-owned key with its raw stored string, including keys for
 *  profiles the UI no longer shows. */
export function readAllAppKeys() {
  const out = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(APP_PREFIX)) out[key] = localStorage.getItem(key);
    }
  } catch { /* storage unavailable — the caller sees an empty backup and says so */ }
  return out;
}

/**
 * Write raw strings back, all or nothing.
 *
 * A half-applied restore is worse than a failed one — it would leave logs from
 * the backup beside 1RMs from the current state. So the current values are
 * snapshotted first and rolled back if any write fails (a full quota being the
 * realistic cause).
 *
 * Keys absent from `entries` are left alone rather than deleted: restoring an
 * older backup should not destroy a profile that backup never knew about.
 */
export function writeRawKeys(entries) {
  if (!entries || typeof entries !== 'object') return { ok: false, written: [], error: 'Nothing to restore' };
  const pairs = Object.entries(entries)
    .filter(([key, value]) => typeof key === 'string' && key.startsWith(APP_PREFIX) && typeof value === 'string');
  if (pairs.length === 0) return { ok: false, written: [], error: 'No app data found in that file' };

  const snapshot = pairs.map(([key]) => [key, localStorage.getItem(key)]);
  const written = [];
  try {
    for (const [key, value] of pairs) {
      localStorage.setItem(key, value);
      written.push(key);
    }
    return { ok: true, written, error: null };
  } catch {
    for (const [key, prior] of snapshot) {
      try {
        if (prior === null) localStorage.removeItem(key);
        else localStorage.setItem(key, prior);
      } catch { /* best effort — nothing more we can do from here */ }
    }
    return { ok: false, written: [], error: 'Restore failed — storage may be full. Your existing data was left unchanged.' };
  }
}

export function getUsers() { return get(KEY_USERS, []); }
export function setUsers(names) { set(KEY_USERS, names); }

export function get1RMs(username) { return get(key1RM(username), {}); }
export function set1RM(username, lift, value) {
  const rms = get1RMs(username);
  rms[lift] = value;
  set(key1RM(username), rms);
}
export function setAll1RMs(username, obj) { set(key1RM(username), obj); }

export function getLogs(username) { return get(keyLog(username), []); }
export function addLog(username, entry) {
  const logs = getLogs(username);
  logs.push(entry);
  return set(keyLog(username), logs);
}

/**
 * In-progress session, saved on every set so nothing depends on remembering to
 * press Finish. A session used to exist only in React state until the whole
 * tick → Finish → rate ritual completed, so a reload, a phone call, or backing
 * out silently threw away the work.
 *
 * Scoped to one session on one day: a draft from yesterday, or from a different
 * session, is stale and ignored rather than restored into the wrong workout.
 */
export function getDraft(username, sessionId) {
  const draft = get(keyDraft(username), null);
  if (!draft || draft.sessionId !== sessionId || draft.date !== localDateStr()) return null;
  return draft;
}
export function saveDraft(username, sessionId, exerciseSets) {
  return set(keyDraft(username), { sessionId, date: localDateStr(), exerciseSets });
}
export function clearDraft(username) {
  try { localStorage.removeItem(keyDraft(username)); } catch { /* nothing to clear */ }
}

/** Patch the most recent log entry — used to attach a fatigue rating after the
 *  session itself has already been saved. */
export function updateLastLog(username, patch) {
  const logs = getLogs(username);
  if (logs.length === 0) return false;
  logs[logs.length - 1] = { ...logs[logs.length - 1], ...patch };
  return set(keyLog(username), logs);
}

/**
 * Today's entry for a session, if it has already been logged.
 *
 * Reopening a session you finished earlier today should show what you actually
 * did rather than a blank slate, and finishing again should correct that entry
 * instead of writing a second one for the same workout.
 */
export function findTodaysLog(username, sessionName) {
  const logs = getLogs(username);
  const today = localDateStr();
  for (let i = logs.length - 1; i >= 0; i--) {
    if (logs[i].session === sessionName && logs[i].date === today) return { index: i, entry: logs[i] };
  }
  return null;
}

/**
 * Merge fields into one log entry, by index.
 *
 * Reads the entry as it stands rather than taking a caller-held copy — a stale
 * copy from before an edit would silently undo that edit.
 */
export function patchLog(username, index, patch) {
  const logs = getLogs(username);
  if (index < 0 || index >= logs.length) return false;
  logs[index] = { ...logs[index], ...patch };
  return set(keyLog(username), logs);
}

/** Replace one log entry outright, by index. */
export function replaceLog(username, index, entry) {
  const logs = getLogs(username);
  if (index < 0 || index >= logs.length) return false;
  logs[index] = entry;
  return set(keyLog(username), logs);
}

export function getLastSession(username, sessionName) {
  const logs = getLogs(username);
  const today = localDateStr();
  for (let i = logs.length - 1; i >= 0; i--) {
    if (logs[i].session === sessionName && logs[i].date !== today) return logs[i];
  }
  return null;
}

export function getBlock(username) {
  return get(keyBlock(username), { week: 1, startDate: localDateStr(), lastDeloadDate: null });
}
export function setBlock(username, data) { set(keyBlock(username), data); }

/**
 * Hyrox plan config: race date and an optional manual week override.
 *
 * planStartDate used to be stored here and is now derived from the race date,
 * so it is stripped on read — otherwise it would be written back on every save
 * and copied on rename indefinitely.
 */
export function getHyrox(username) {
  // eslint-disable-next-line no-unused-vars -- destructured out to drop the key
  const { planStartDate, ...stored } = get(keyHyrox(username), {});
  return { ...DEFAULT_HYROX, ...stored };
}
export function setHyrox(username, data) { set(keyHyrox(username), { ...getHyrox(username), ...data }); }

/* ------------------------------------------------------------------ */
/* Programme state and schema version                                   */
/* ------------------------------------------------------------------ */

export function getProgramme(username) {
  const stored = get(keyProgramme(username), {});
  const safe = stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {};
  return {
    ...DEFAULT_PROGRAMME,
    ...safe,
    // Nested objects need their own defaults — a stored `null` or a string
    // here would otherwise crash every reader.
    rirOffsets: safe.rirOffsets && typeof safe.rirOffsets === 'object' ? safe.rirOffsets : {},
    extraSets: safe.extraSets && typeof safe.extraSets === 'object' ? safe.extraSets : {},
  };
}

export function setProgramme(username, data) {
  return set(keyProgramme(username), { ...getProgramme(username), ...data });
}

/** Add kg to the stored RIR correction for one lift. */
export function bumpRirOffset(username, lift, deltaKg) {
  const prog = getProgramme(username);
  const next = { ...prog.rirOffsets, [lift]: (prog.rirOffsets[lift] ?? 0) + deltaKg };
  return setProgramme(username, { rirOffsets: next });
}

export function getSchemaVersion(username) {
  const v = get(keySchema(username), 0);
  return typeof v === 'number' && isFinite(v) ? v : 0;
}
export function setSchemaVersion(username, version) { return set(keySchema(username), version); }


export function renameUser(oldName, newName) {
  const rms = get1RMs(oldName);
  const logs = getLogs(oldName);
  const block = getBlock(oldName);
  const hyrox = getHyrox(oldName);
  const programme = getProgramme(oldName);
  const schema = getSchemaVersion(oldName);
  setAll1RMs(newName, rms);
  set(keyLog(newName), logs);
  setBlock(newName, block);
  set(keyHyrox(newName), hyrox);
  set(keyProgramme(newName), programme);
  set(keySchema(newName), schema);
  localStorage.removeItem(key1RM(oldName));
  localStorage.removeItem(keyLog(oldName));
  localStorage.removeItem(keyBlock(oldName));
  localStorage.removeItem(keyHyrox(oldName));
  localStorage.removeItem(keyProgramme(oldName));
  localStorage.removeItem(keySchema(oldName));
  clearDraft(oldName);
  const users = getUsers().map((u) => (u === oldName ? newName : u));
  setUsers(users);
}
