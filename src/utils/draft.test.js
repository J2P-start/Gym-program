// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { getDraft, saveDraft, clearDraft, addLog, updateLastLog, getLogs,
         findTodaysLog, replaceLog, patchLog } from './storage';
import { localDateStr } from './dates';

beforeEach(() => localStorage.clear());

const sets = { 'run-easy': { name: 'Easy run', complete: true, sets: [{ setNumber: 1, distanceM: 6500, timeSec: 1800 }] } };

describe('session drafts', () => {
  // A session used to live only in React state until the whole
  // tick -> Finish -> rate ritual completed, so a reload threw the work away.
  it('round-trips an in-progress session', () => {
    saveDraft('joe', 'base-run-easy', sets);
    expect(getDraft('joe', 'base-run-easy').exerciseSets).toEqual(sets);
  });

  it('does not restore a draft from a different session', () => {
    saveDraft('joe', 'base-run-easy', sets);
    expect(getDraft('joe', 'base-technique')).toBeNull();
  });

  it('does not restore yesterday\'s draft into today\'s session', () => {
    const yesterday = new Date(Date.now() - 86400000);
    localStorage.setItem('bjj_draft_joe', JSON.stringify({
      sessionId: 'base-run-easy', date: localDateStr(yesterday), exerciseSets: sets,
    }));
    expect(getDraft('joe', 'base-run-easy')).toBeNull();
  });

  it('keeps drafts separate per user', () => {
    saveDraft('joe', 'base-run-easy', sets);
    expect(getDraft('sam', 'base-run-easy')).toBeNull();
  });

  it('clears', () => {
    saveDraft('joe', 'base-run-easy', sets);
    clearDraft('joe');
    expect(getDraft('joe', 'base-run-easy')).toBeNull();
  });

  it('returns null when nothing was ever saved', () => {
    expect(getDraft('joe', 'base-run-easy')).toBeNull();
  });
});

describe('updateLastLog', () => {
  // The session is written when Finish is pressed; the fatigue rating patches
  // it afterwards. Previously nothing was saved until a rating was tapped, so
  // walking away from the rating screen discarded the session.
  const entry = (session, fatigueRating = null) => ({
    user: 'joe', date: '2026-08-23', session, fatigueRating, blockWeek: 1, isDeload: false, exercises: [],
  });

  it('attaches a rating to the session already saved', () => {
    addLog('joe', entry('Sunday — Easy Run'));
    expect(getLogs('joe')[0].fatigueRating).toBeNull();
    updateLastLog('joe', { fatigueRating: 3 });
    expect(getLogs('joe')[0].fatigueRating).toBe(3);
  });

  it('patches only the most recent entry', () => {
    addLog('joe', entry('Monday — Strength', 2));
    addLog('joe', entry('Sunday — Easy Run'));
    updateLastLog('joe', { fatigueRating: 5 });
    const logs = getLogs('joe');
    expect(logs[0].fatigueRating).toBe(2);
    expect(logs[1].fatigueRating).toBe(5);
  });

  it('leaves the rest of the entry untouched', () => {
    addLog('joe', entry('Sunday — Easy Run'));
    updateLastLog('joe', { fatigueRating: 4 });
    expect(getLogs('joe')[0].session).toBe('Sunday — Easy Run');
    expect(getLogs('joe')[0].blockWeek).toBe(1);
  });

  it('is a no-op when there is nothing to patch', () => {
    expect(updateLastLog('joe', { fatigueRating: 3 })).toBe(false);
  });
});

describe('resuming a session already logged today', () => {
  const entry = (session, date, weight) => ({
    user: 'joe', date, session, fatigueRating: 3, blockWeek: 1, isDeload: false,
    exercises: [{ name: 'Back squat', estimatedOneRM: null, sets: [{ setNumber: 1, actualWeight: weight, reps: 5 }] }],
  });

  it('finds an entry logged today for the same session', () => {
    addLog('joe', entry('Monday — Push', localDateStr(), 80));
    const found = findTodaysLog('joe', 'Monday — Push');
    expect(found.index).toBe(0);
    expect(found.entry.exercises[0].sets[0].actualWeight).toBe(80);
  });

  it('ignores the same session logged on a previous day', () => {
    const yesterday = localDateStr(new Date(Date.now() - 86400000));
    addLog('joe', entry('Monday — Push', yesterday, 80));
    expect(findTodaysLog('joe', 'Monday — Push')).toBeNull();
  });

  it('ignores a different session logged today', () => {
    addLog('joe', entry('Friday — Pull', localDateStr(), 80));
    expect(findTodaysLog('joe', 'Monday — Push')).toBeNull();
  });

  it('replaces rather than appends, so one workout is one entry', () => {
    addLog('joe', entry('Monday — Push', localDateStr(), 80));
    const { index, entry: original } = findTodaysLog('joe', 'Monday — Push');
    replaceLog('joe', index, { ...original, exercises: [{ name: 'Back squat', estimatedOneRM: null, sets: [{ setNumber: 1, actualWeight: 90, reps: 5 }] }] });
    const logs = getLogs('joe');
    expect(logs).toHaveLength(1);
    expect(logs[0].exercises[0].sets[0].actualWeight).toBe(90);
  });

  it('patchLog reads the entry as it stands, so a rating cannot undo an edit', () => {
    // The rating screen used to write back the copy captured when the session
    // opened, silently reverting corrections made before finishing.
    addLog('joe', entry('Monday — Push', localDateStr(), 80));
    const stale = findTodaysLog('joe', 'Monday — Push').entry;   // captured at "mount"
    replaceLog('joe', 0, { ...stale, exercises: [{ name: 'Back squat', estimatedOneRM: null, sets: [{ setNumber: 1, actualWeight: 90, reps: 5 }] }] });
    patchLog('joe', 0, { fatigueRating: 5 });
    const saved = getLogs('joe')[0];
    expect(saved.exercises[0].sets[0].actualWeight).toBe(90);   // edit survives
    expect(saved.fatigueRating).toBe(5);
  });

  it('patchLog is a no-op for an index that does not exist', () => {
    expect(patchLog('joe', 3, { fatigueRating: 2 })).toBe(false);
  });
});
