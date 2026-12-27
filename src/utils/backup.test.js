// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { buildBackup, parseBackup, summariseBackup, restoreBackup, backupFilename, BACKUP_FORMAT } from './backup';
import { getLogs, get1RMs, getUsers } from './storage';

/** Real-shaped data for two profiles — the second is the orphaned one the UI
 *  no longer shows, which is exactly the case a backup must not drop. */
function seedTwoProfiles() {
  localStorage.clear();
  localStorage.setItem('bjj_users', JSON.stringify(['Joe']));

  localStorage.setItem('bjj_1rm_Joe', JSON.stringify({
    'Back squat': 140,
    'Trap bar deadlift': 180,
    'Barbell bench press': 102.5,
    'Romanian deadlift': 120,
  }));
  localStorage.setItem('bjj_log_Joe', JSON.stringify([
    {
      user: 'Joe', date: '2026-10-05', session: 'Monday — Strength — Lower & Hips',
      fatigueRating: 3, blockWeek: 2, isDeload: false,
      exercises: [{ name: 'Back squat', estimatedOneRM: 140, sets: [{ setNumber: 1, actualWeight: 120, reps: 5, completed: true }] }],
    },
    {
      user: 'Joe', date: '2026-11-16', session: 'Wednesday — Hyrox Technique Circuit',
      fatigueRating: null, blockWeek: 7, isDeload: false,
      exercises: [{ name: 'SkiErg', estimatedOneRM: null, sets: [{ setNumber: 1, actualWeight: 0, reps: 0, completed: true, distanceM: 250, timeSec: 62 }] }],
    },
  ]));
  localStorage.setItem('bjj_block_Joe', JSON.stringify({ week: 4, startDate: '2026-09-28', lastDeloadDate: null }));
  localStorage.setItem('bjj_hyrox_Joe', JSON.stringify({ raceDate: '2027-01-24', weekOverride: null }));

  // Second profile: data only, no UI route to it.
  localStorage.setItem('bjj_1rm_Sam', JSON.stringify({ 'Back squat': 90, 'Barbell hip thrust': 110 }));
  localStorage.setItem('bjj_log_Sam', JSON.stringify([
    { user: 'Sam', date: '2026-06-01', session: 'Monday — Push & Legs', fatigueRating: 2, blockWeek: 1, isDeload: false, exercises: [] },
  ]));

  // Something that isn't ours must never be swept into the backup.
  localStorage.setItem('unrelated_key', 'leave me alone');
}

beforeEach(seedTwoProfiles);

describe('buildBackup', () => {
  it('captures every app key, including the profile the UI never shows', () => {
    const b = buildBackup();
    expect(b.format).toBe(BACKUP_FORMAT);
    expect(Object.keys(b.data).sort()).toEqual([
      'bjj_1rm_Joe', 'bjj_1rm_Sam', 'bjj_block_Joe', 'bjj_hyrox_Joe', 'bjj_log_Joe', 'bjj_log_Sam', 'bjj_users',
    ]);
  });

  it('leaves keys belonging to other apps alone', () => {
    expect(Object.keys(buildBackup().data)).not.toContain('unrelated_key');
  });

  it('stores raw strings, so a value this app cannot parse still round-trips', () => {
    localStorage.setItem('bjj_log_Broken', '{ this is not json');
    const b = buildBackup();
    expect(b.data.bjj_log_Broken).toBe('{ this is not json');
    localStorage.clear();
    restoreBackup(b);
    expect(localStorage.getItem('bjj_log_Broken')).toBe('{ this is not json');
  });

  it('names the file by local date, not UTC', () => {
    // 1 Jan 00:30 local is still 2026 in UTC-negative zones; the name must
    // follow the user's calendar, as every other date in the app does.
    expect(backupFilename(new Date(2027, 0, 1, 0, 30))).toBe('gym-program-backup-2027-01-01.json');
  });
});

describe('parseBackup', () => {
  const good = () => JSON.stringify(buildBackup());

  it('accepts a backup it made', () => {
    expect(parseBackup(good()).ok).toBe(true);
  });

  it.each([
    ['not json at all', 'hello'],
    ['an array', '[]'],
    ['a foreign json file', '{"some":"thing"}'],
    ['an empty data block', JSON.stringify({ format: BACKUP_FORMAT, version: 1, data: {} })],
    ['data holding no app keys', JSON.stringify({ format: BACKUP_FORMAT, version: 1, data: { other: 'x' } })],
  ])('refuses %s', (_label, text) => {
    const r = parseBackup(text);
    expect(r.ok).toBe(false);
    expect(r.error).toBeTruthy();
  });

  it('refuses a backup from a newer version rather than guessing at it', () => {
    const r = parseBackup(JSON.stringify({ format: BACKUP_FORMAT, version: 99, data: { bjj_users: '[]' } }));
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/newer version/);
  });

  it('drops non-app keys smuggled into the data block', () => {
    const r = parseBackup(JSON.stringify({
      format: BACKUP_FORMAT, version: 1, data: { bjj_users: '["Joe"]', evil_key: 'x' },
    }));
    expect(Object.keys(r.backup.data)).toEqual(['bjj_users']);
  });
});

describe('summariseBackup', () => {
  it('reports both profiles, their sessions, 1RMs and date range', () => {
    const s = summariseBackup(buildBackup());
    expect(s.activeProfile).toBe('Joe');
    expect(s.profiles.map((p) => p.name)).toEqual(['Joe', 'Sam']);

    const joe = s.profiles.find((p) => p.name === 'Joe');
    expect(joe.sessions).toBe(2);
    expect(joe.oneRMs).toBe(4);
    expect(joe.firstDate).toBe('2026-10-05');
    expect(joe.lastDate).toBe('2026-11-16');
    expect(joe.lifts['Trap bar deadlift']).toBe(180);

    expect(s.profiles.find((p) => p.name === 'Sam').oneRMs).toBe(2);
  });

  it('survives a malformed profile instead of throwing', () => {
    localStorage.setItem('bjj_log_Joe', 'not json');
    const joe = summariseBackup(buildBackup()).profiles.find((p) => p.name === 'Joe');
    expect(joe.sessions).toBe(0);
    expect(joe.oneRMs).toBe(4);     // the intact half is still reported
  });
});

describe('restoreBackup', () => {
  it('puts every byte back after storage is wiped', () => {
    const before = buildBackup();
    localStorage.clear();
    expect(getLogs('Joe')).toEqual([]);

    const result = restoreBackup(before);
    expect(result.ok).toBe(true);

    expect(buildBackup().data).toEqual(before.data);
    expect(getUsers()).toEqual(['Joe']);
    expect(getLogs('Joe')).toHaveLength(2);
    expect(get1RMs('Joe')['Trap bar deadlift']).toBe(180);
    expect(get1RMs('Sam')['Barbell hip thrust']).toBe(110);
  });

  it('restores both profiles, not just the active one', () => {
    const before = buildBackup();
    localStorage.clear();
    restoreBackup(before);
    expect(get1RMs('Sam')).toEqual({ 'Back squat': 90, 'Barbell hip thrust': 110 });
  });

  it('leaves keys the backup never knew about alone', () => {
    const before = buildBackup();
    localStorage.setItem('bjj_1rm_Later', JSON.stringify({ 'Overhead press': 60 }));
    restoreBackup(before);
    expect(get1RMs('Later')).toEqual({ 'Overhead press': 60 });
  });

  it('overwrites a changed value with the backup version', () => {
    const before = buildBackup();
    localStorage.setItem('bjj_1rm_Joe', JSON.stringify({ 'Back squat': 5 }));
    restoreBackup(before);
    expect(get1RMs('Joe')['Back squat']).toBe(140);
  });

  it('refuses an empty restore rather than wiping anything', () => {
    expect(restoreBackup({ data: {} }).ok).toBe(false);
    expect(restoreBackup(null).ok).toBe(false);
    expect(get1RMs('Joe')['Back squat']).toBe(140);
  });

  it('rolls back completely if a write fails part-way', () => {
    const backup = buildBackup();
    localStorage.clear();
    localStorage.setItem('bjj_1rm_Joe', JSON.stringify({ 'Back squat': 999 }));

    // Fail on the third write, after some keys have already landed.
    const real = Storage.prototype.setItem;
    let calls = 0;
    Storage.prototype.setItem = function (k, v) {
      if (++calls === 3) throw new DOMException('QuotaExceededError');
      return real.call(this, k, v);
    };
    const result = restoreBackup(backup);
    Storage.prototype.setItem = real;

    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/left unchanged/);
    // Pre-existing value survived; no half-written keys from the backup remain.
    expect(get1RMs('Joe')['Back squat']).toBe(999);
    expect(localStorage.getItem('bjj_log_Joe')).toBeNull();
  });
});
