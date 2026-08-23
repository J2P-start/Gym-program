import { localDateStr } from './dates';
import { DEFAULT_HYROX } from '../data/hyrox';

const KEY_USERS = 'bjj_users';
const key1RM = (u) => `bjj_1rm_${u}`;
const keyLog = (u) => `bjj_log_${u}`;
const keyBlock = (u) => `bjj_block_${u}`;
const keyHyrox = (u) => `bjj_hyrox_${u}`;
const keyDraft = (u) => `bjj_draft_${u}`;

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

export function renameUser(oldName, newName) {
  const rms = get1RMs(oldName);
  const logs = getLogs(oldName);
  const block = getBlock(oldName);
  const hyrox = getHyrox(oldName);
  setAll1RMs(newName, rms);
  set(keyLog(newName), logs);
  setBlock(newName, block);
  set(keyHyrox(newName), hyrox);
  localStorage.removeItem(key1RM(oldName));
  localStorage.removeItem(keyLog(oldName));
  localStorage.removeItem(keyBlock(oldName));
  localStorage.removeItem(keyHyrox(oldName));
  clearDraft(oldName);
  const users = getUsers().map((u) => (u === oldName ? newName : u));
  setUsers(users);
}
