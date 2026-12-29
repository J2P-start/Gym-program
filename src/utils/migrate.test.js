// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { migrate, SCHEMA_VERSION } from './migrate';
import { getProgramme, getSchemaVersion, get1RMs, getBlock } from './storage';

/**
 * Real-shaped data for two profiles, as it exists in a browser that has been
 * running the app since before any of this: Joe active, and Sam left behind from
 * when the app had two athletes — still in storage, with no UI route to it.
 */
const JOE_1RM = {
  'Back squat': 127.5,
  'Romanian deadlift': 110,
  'Barbell bench press': 92.5,
  'Trap bar deadlift': 150,
  'Barbell hip thrust': 140,
  'Power clean / hang clean': 70,
};

const JOE_LOGS = [
  {
    user: 'Joe', date: '2026-11-02', session: 'Monday — Push & Legs',
    fatigueRating: 3, blockWeek: 2, isDeload: false,
    exercises: [
      { name: 'Back squat', estimatedOneRM: 127.5, sets: [
        { setNumber: 1, actualWeight: 100, reps: 5, completed: true },
        { setNumber: 2, actualWeight: 100, reps: 5, completed: true },
      ] },
      { name: 'Barbell bench press', estimatedOneRM: 92.5, sets: [
        { setNumber: 1, actualWeight: 75, reps: 6, completed: true },
      ] },
    ],
  },
  {
    user: 'Joe', date: '2026-11-09', session: 'Wednesday — Intervals',
    fatigueRating: null, blockWeek: 3, isDeload: false,
    exercises: [
      { name: 'Run', estimatedOneRM: null, sets: [
        { setNumber: 1, actualWeight: 0, reps: 0, completed: true, distanceM: 1000, timeSec: 300 },
      ] },
    ],
  },
];

const SAM_1RM = { 'Back squat': 90, 'Barbell hip thrust': 110 };
const SAM_LOGS = [{
  user: 'Sam', date: '2026-10-01', session: 'Monday — Push & Legs',
  fatigueRating: 4, blockWeek: 1, isDeload: false,
  exercises: [{ name: 'Back squat', estimatedOneRM: 90, sets: [
    { setNumber: 1, actualWeight: 70, reps: 5, completed: true },
  ] }],
}];

function seed() {
  localStorage.clear();
  localStorage.setItem('bjj_users', JSON.stringify(['Joe']));
  localStorage.setItem('bjj_1rm_Joe', JSON.stringify(JOE_1RM));
  localStorage.setItem('bjj_log_Joe', JSON.stringify(JOE_LOGS));
  localStorage.setItem('bjj_block_Joe', JSON.stringify({ week: 4, startDate: '2026-10-26', lastDeloadDate: null }));
  localStorage.setItem('bjj_hyrox_Joe', JSON.stringify({ raceDate: '2027-01-24', weekOverride: null }));
  // Sam has no users entry — orphaned, but the data is still there.
  localStorage.setItem('bjj_1rm_Sam', JSON.stringify(SAM_1RM));
  localStorage.setItem('bjj_log_Sam', JSON.stringify(SAM_LOGS));
}

describe('migration', () => {
  beforeEach(seed);

  it('leaves every 1RM untouched, for both profiles', () => {
    migrate('Joe');
    migrate('Sam');
    expect(get1RMs('Joe')).toEqual(JOE_1RM);
    expect(get1RMs('Sam')).toEqual(SAM_1RM);
  });

  it('leaves logs byte-for-byte identical', () => {
    const joeBefore = localStorage.getItem('bjj_log_Joe');
    const samBefore = localStorage.getItem('bjj_log_Sam');
    migrate('Joe');
    migrate('Sam');
    expect(localStorage.getItem('bjj_log_Joe')).toBe(joeBefore);
    expect(localStorage.getItem('bjj_log_Sam')).toBe(samBefore);
  });

  it('leaves block progression and the Hyrox config alone', () => {
    const hyroxBefore = localStorage.getItem('bjj_hyrox_Joe');
    migrate('Joe');
    expect(getBlock('Joe')).toMatchObject({ week: 4, startDate: '2026-10-26' });
    expect(localStorage.getItem('bjj_hyrox_Joe')).toBe(hyroxBefore);
  });

  it('adds programme state with working defaults', () => {
    migrate('Joe');
    const prog = getProgramme('Joe');
    expect(prog.swapStrengthDays).toBe(false);
    expect(prog.zone2Modality).toBe('Bike');
    expect(prog.rirOffsets).toEqual({});
  });

  it('records the schema version so it only runs once', () => {
    const first = migrate('Joe');
    expect(first.applied).toContain('programme state');
    expect(getSchemaVersion('Joe')).toBe(SCHEMA_VERSION);

    const second = migrate('Joe');
    expect(second.applied).toEqual([]);
  });

  it('is idempotent — running it repeatedly changes nothing', () => {
    migrate('Joe');
    const snapshot = JSON.stringify(Object.fromEntries(
      Object.keys(localStorage).map((k) => [k, localStorage.getItem(k)]),
    ));
    migrate('Joe');
    migrate('Joe');
    const after = JSON.stringify(Object.fromEntries(
      Object.keys(localStorage).map((k) => [k, localStorage.getItem(k)]),
    ));
    expect(after).toBe(snapshot);
  });

  it('keeps preferences a user has already set', () => {
    localStorage.setItem('bjj_programme_Joe', JSON.stringify({ swapStrengthDays: true }));
    migrate('Joe');
    expect(getProgramme('Joe').swapStrengthDays).toBe(true);
    expect(getProgramme('Joe').zone2Modality).toBe('Bike');   // default still filled in
  });

  it('does not crash, or touch other keys, when a value is malformed', () => {
    localStorage.setItem('bjj_programme_Joe', '{ not json at all');
    expect(() => migrate('Joe')).not.toThrow();
    expect(get1RMs('Joe')).toEqual(JOE_1RM);
  });

  it('survives a profile whose log is unparseable', () => {
    localStorage.setItem('bjj_log_Joe', '{ truncated');
    expect(() => migrate('Joe')).not.toThrow();
    // The broken value is left exactly as it was, for the backup to round-trip.
    expect(localStorage.getItem('bjj_log_Joe')).toBe('{ truncated');
  });

  it('does nothing at all without a username', () => {
    const before = localStorage.length;
    expect(migrate(null).applied).toEqual([]);
    expect(migrate(undefined).applied).toEqual([]);
    expect(localStorage.length).toBe(before);
  });

  it('treats a malformed schema version as never migrated', () => {
    localStorage.setItem('bjj_schema_Joe', '"banana"');
    expect(migrate('Joe').applied).toContain('programme state');
  });

  it('migrates each profile independently', () => {
    migrate('Joe');
    expect(getSchemaVersion('Joe')).toBe(SCHEMA_VERSION);
    expect(getSchemaVersion('Sam')).toBe(0);
    expect(get1RMs('Sam')).toEqual(SAM_1RM);
  });
});
