// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { getDraft, saveDraft, clearDraft, addLog, updateLastLog, getLogs } from './storage';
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
