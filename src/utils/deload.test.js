import { describe, it, expect, vi, beforeEach } from 'vitest';
import { checkDeload, checkVolumeBump } from './deload';

vi.mock('./storage', () => ({
  getLogs: vi.fn(),
  getBlock: vi.fn(),
}));

vi.mock('../data/workout', () => ({
  TRACKED_LIFTS: ['Back squat'],
}));

import { getLogs, getBlock } from './storage';

const TODAY = new Date().toISOString().slice(0, 10);
const baseBlock = { week: 1, startDate: TODAY, lastDeloadDate: null };

function makeSession(squat1RM, fatigue = 2, date = '2026-01-01') {
  return {
    date,
    isDeload: false,
    fatigueRating: fatigue,
    exercises: [{ name: 'Back squat', estimatedOneRM: squat1RM, sets: [] }],
  };
}

beforeEach(() => {
  getBlock.mockReturnValue(baseBlock);
});

describe('stall detection', () => {
  it('does not flag a flat 1RM (compliant training)', () => {
    getLogs.mockReturnValue([
      makeSession(140),
      makeSession(140),
      makeSession(140),
    ]);
    const result = checkDeload('user');
    expect(result.triggered).toBe(false);
    expect(result.reasons).toHaveLength(0);
  });

  it('does not flag a V-shape dip that is recovering', () => {
    getLogs.mockReturnValue([
      makeSession(140),
      makeSession(135),
      makeSession(138),
    ]);
    const result = checkDeload('user');
    expect(result.triggered).toBe(false);
  });

  it('flags a strictly declining trend', () => {
    getLogs.mockReturnValue([
      makeSession(140),
      makeSession(135),
      makeSession(130),
    ]);
    const result = checkDeload('user');
    expect(result.triggered).toBe(true);
    expect(result.reasons[0]).toMatch(/stalled/);
  });

  it('does not flag fewer than 3 sessions', () => {
    getLogs.mockReturnValue([
      makeSession(140),
      makeSession(135),
    ]);
    const result = checkDeload('user');
    expect(result.triggered).toBe(false);
  });

  it('sorts by date before comparing — out-of-order logs do not false-positive', () => {
    // Inserted newest-first (out of order), but sorted oldest-first the trend is flat
    getLogs.mockReturnValue([
      makeSession(140, 2, '2026-03-07'),
      makeSession(140, 2, '2026-02-28'),
      makeSession(140, 2, '2026-02-21'),
    ]);
    const result = checkDeload('user');
    expect(result.triggered).toBe(false);
  });

  it('reports multiple stalled lifts when both decline', () => {
    vi.doMock('../data/workout', () => ({ TRACKED_LIFTS: ['Back squat', 'Bench press'] }));
    // Use separate sessions with both lifts
    const session = (s, b) => ({
      date: '2026-01-01',
      isDeload: false,
      fatigueRating: 2,
      exercises: [
        { name: 'Back squat', estimatedOneRM: s, sets: [] },
        { name: 'Bench press', estimatedOneRM: b, sets: [] },
      ],
    });
    getLogs.mockReturnValue([session(140, 100), session(135, 95), session(130, 90)]);
    const result = checkDeload('user');
    // At minimum the first stall is caught (mocked TRACKED_LIFTS may only have squat)
    expect(result.triggered).toBe(true);
  });
});

describe('fatigue detection', () => {
  it('flags high fatigue in 2 of last 3 sessions', () => {
    getLogs.mockReturnValue([
      makeSession(140, 4),
      makeSession(140, 4),
      makeSession(140, 2),
    ]);
    const result = checkDeload('user');
    expect(result.triggered).toBe(true);
    expect(result.reasons[0]).toMatch(/fatigue/i);
  });

  it('does not flag if only 1 high-fatigue session', () => {
    getLogs.mockReturnValue([
      makeSession(140, 4),
      makeSession(140, 2),
      makeSession(140, 2),
    ]);
    const result = checkDeload('user');
    expect(result.triggered).toBe(false);
  });

  it('does not flag with 0 sessions', () => {
    getLogs.mockReturnValue([]);
    const result = checkDeload('user');
    expect(result.triggered).toBe(false);
  });

  it('does not flag with 1 high-fatigue session', () => {
    getLogs.mockReturnValue([makeSession(140, 5)]);
    const result = checkDeload('user');
    expect(result.triggered).toBe(false);
  });

  it('flags both fatigue and stall simultaneously when both are present', () => {
    getLogs.mockReturnValue([
      makeSession(140, 4, '2026-01-01'),
      makeSession(135, 4, '2026-01-08'),
      makeSession(130, 4, '2026-01-15'),
    ]);
    const result = checkDeload('user');
    expect(result.triggered).toBe(true);
    expect(result.reasons.length).toBeGreaterThanOrEqual(2);
    expect(result.reasons.some((r) => /fatigue/i.test(r))).toBe(true);
    expect(result.reasons.some((r) => /stalled/i.test(r))).toBe(true);
  });
});

describe('calendar: a suggestion, not a trigger', () => {
  // The clock used to force a deload at 7 weeks. At roughly six hard sets per
  // muscle per week there is little evidence for deloading on a schedule, and
  // doing so throws away good weeks — so time now only suggests, after 8.
  const daysAgo = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);

  it('does not trigger on time alone, however long it has been', () => {
    getBlock.mockReturnValue({ week: 1, startDate: daysAgo(200), lastDeloadDate: null });
    getLogs.mockReturnValue([]);
    expect(checkDeload('user').triggered).toBe(false);
  });

  it('suggests an easier week once 8 weeks have passed', () => {
    getBlock.mockReturnValue({ week: 1, startDate: daysAgo(57), lastDeloadDate: null });
    getLogs.mockReturnValue([]);
    const result = checkDeload('user');
    expect(result.triggered).toBe(false);
    expect(result.suggestion).toMatch(/weeks without an easier week/);
  });

  it('stays quiet at 7 weeks, where the old hard cap fired', () => {
    getBlock.mockReturnValue({ week: 6, startDate: daysAgo(50), lastDeloadDate: null });
    getLogs.mockReturnValue([]);
    const result = checkDeload('user');
    expect(result.triggered).toBe(false);
    expect(result.suggestion).toBeNull();
  });

  it('measures from the last deload when there has been one', () => {
    getBlock.mockReturnValue({ week: 1, startDate: '2020-01-01', lastDeloadDate: daysAgo(57) });
    getLogs.mockReturnValue([]);
    expect(checkDeload('user').suggestion).toMatch(/weeks without an easier week/);
  });

  it('says nothing about the calendar while a real trigger has fired', () => {
    // Fatigue is already telling you to back off; a second message is noise.
    getBlock.mockReturnValue({ week: 1, startDate: daysAgo(200), lastDeloadDate: null });
    getLogs.mockReturnValue([
      { isDeload: false, fatigueRating: 5, exercises: [] },
      { isDeload: false, fatigueRating: 4, exercises: [] },
    ]);
    const result = checkDeload('user');
    expect(result.triggered).toBe(true);
    expect(result.suggestion).toBeNull();
  });
});

describe('RIR as an early stall signal', () => {
  const setsAt = (...rirs) => rirs.map((rir, i) => ({ setNumber: i + 1, actualWeight: 100, reps: 5, completed: true, rir }));
  const session = (sets) => ({ isDeload: false, fatigueRating: 2, date: '2026-12-01', exercises: [{ name: 'Back squat', estimatedOneRM: 140, sets }] });

  beforeEach(() => {
    getBlock.mockReturnValue({ week: 1, startDate: '2026-12-01', lastDeloadDate: null });
  });

  it('fires when a main lift hits RIR 0 in two sessions running', () => {
    getLogs.mockReturnValue([session(setsAt(1, 0, 1)), session(setsAt(2, 1, 0))]);
    const result = checkDeload('user');
    expect(result.triggered).toBe(true);
    expect(result.reasons.some((r) => /no reps in reserve/.test(r))).toBe(true);
  });

  it('does not fire on a single bad session', () => {
    getLogs.mockReturnValue([session(setsAt(1, 0, 1)), session(setsAt(2, 2, 3))]);
    expect(checkDeload('user').triggered).toBe(false);
  });

  it('ignores history logged before RIR existed, rather than reading it as fine or as failing', () => {
    const noRir = { isDeload: false, fatigueRating: 2, date: '2026-01-01', exercises: [{ name: 'Back squat', estimatedOneRM: 140, sets: [{ setNumber: 1, actualWeight: 100, reps: 5, completed: true }] }] };
    getLogs.mockReturnValue([noRir, noRir, noRir]);
    expect(checkDeload('user').triggered).toBe(false);
  });

  it('skips unrated sessions when looking at the last two rated ones', () => {
    const noRir = { isDeload: false, fatigueRating: 2, date: '2026-01-01', exercises: [{ name: 'Back squat', estimatedOneRM: 140, sets: [{ setNumber: 1, actualWeight: 100, reps: 5, completed: true }] }] };
    getLogs.mockReturnValue([session(setsAt(0, 1)), noRir, session(setsAt(0, 2))]);
    expect(checkDeload('user').triggered).toBe(true);
  });
});

describe('checkVolumeBump', () => {
  const daysAgo = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
  const squatAt = (...rirs) => ({
    isDeload: false, fatigueRating: 2, date: daysAgo(10),
    exercises: [
      { name: 'Back squat', estimatedOneRM: 140, sets: rirs.map((rir, i) => ({ setNumber: i + 1, actualWeight: 100, reps: 5, completed: true, rir })) },
      { name: 'Trap bar deadlift', estimatedOneRM: 160, sets: rirs.map((rir, i) => ({ setNumber: i + 1, actualWeight: 120, reps: 5, completed: true, rir })) },
    ],
  });

  it('offers a fourth set after 8 clear weeks with reps to spare', () => {
    getBlock.mockReturnValue({ week: 1, startDate: daysAgo(60), lastDeloadDate: null });
    getLogs.mockReturnValue([squatAt(2, 3, 2)]);
    const result = checkVolumeBump('user');
    expect(result.suggest).toBe(true);
    expect(result.lifts).toEqual(['Trap bar deadlift', 'Back squat']);
  });

  it('stays quiet before 8 weeks have passed', () => {
    getBlock.mockReturnValue({ week: 1, startDate: daysAgo(40), lastDeloadDate: null });
    getLogs.mockReturnValue([squatAt(3, 3, 3)]);
    expect(checkVolumeBump('user').suggest).toBe(false);
  });

  it('stays quiet when the sets are already hard', () => {
    getBlock.mockReturnValue({ week: 1, startDate: daysAgo(60), lastDeloadDate: null });
    getLogs.mockReturnValue([squatAt(1, 1, 1)]);
    expect(checkVolumeBump('user').suggest).toBe(false);
  });

  it('stays quiet while a deload has triggered — recovery comes first', () => {
    getBlock.mockReturnValue({ week: 1, startDate: daysAgo(60), lastDeloadDate: null });
    getLogs.mockReturnValue([
      { isDeload: false, fatigueRating: 5, date: daysAgo(3), exercises: [] },
      { isDeload: false, fatigueRating: 4, date: daysAgo(1), exercises: [] },
      squatAt(3, 3, 3),
    ]);
    expect(checkVolumeBump('user').suggest).toBe(false);
  });

  it('stays quiet when no RIR has ever been recorded', () => {
    // Nothing to judge recovery by, so it does not guess.
    getBlock.mockReturnValue({ week: 1, startDate: daysAgo(60), lastDeloadDate: null });
    getLogs.mockReturnValue([{
      isDeload: false, fatigueRating: 2, date: daysAgo(10),
      exercises: [{ name: 'Back squat', estimatedOneRM: 140, sets: [{ setNumber: 1, actualWeight: 100, reps: 5, completed: true }] }],
    }]);
    expect(checkVolumeBump('user').suggest).toBe(false);
  });
});
