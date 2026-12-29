import { describe, it, expect, vi, beforeEach } from 'vitest';
import { blockPercent, blockWeight, weekStart, trainingWeek, deloadSets,
         rirAdjustment, doubleProgression, timeProgression } from './progression';

vi.mock('./storage', () => ({
  getLogs: vi.fn(),
  getBlock: vi.fn(),
}));

import { getLogs, getBlock } from './storage';

describe('blockPercent', () => {
  it('uses the low end of the range in weeks 1 and 2', () => {
    expect(blockPercent([80, 85], 1)).toBe(80);
    expect(blockPercent([80, 85], 2)).toBe(80);
  });

  it('steps up 2.5 points every 2 weeks', () => {
    expect(blockPercent([80, 85], 3)).toBe(82.5);
    expect(blockPercent([80, 85], 4)).toBe(82.5);
    expect(blockPercent([80, 85], 5)).toBe(85);
  });

  it('caps at the high end of the range', () => {
    expect(blockPercent([80, 85], 6)).toBe(85);
    expect(blockPercent([80, 85], 7)).toBe(85);
    expect(blockPercent([80, 85], 12)).toBe(85);
  });

  it('keeps a flat range constant across the block', () => {
    expect(blockPercent([70, 70], 1)).toBe(70);
    expect(blockPercent([70, 70], 4)).toBe(70);
    expect(blockPercent([70, 70], 7)).toBe(70);
  });

  it('ramps a wider range over more weeks', () => {
    expect(blockPercent([75, 80], 1)).toBe(75);
    expect(blockPercent([75, 80], 3)).toBe(77.5);
    expect(blockPercent([75, 80], 5)).toBe(80);
  });

  // A deload used to drop the bar to 60%. It now keeps the weight and halves
  // the sets instead, so the percentage no longer knows about deloads at all.
  it('is unaffected by a deload — the set count carries it now', () => {
    expect(blockPercent([75, 80], 1)).toBe(75);
    expect(blockPercent([75, 80], 5)).toBe(80);
    expect(deloadSets(3)).toBe(2);
    expect(deloadSets(2)).toBe(1);
    expect(deloadSets(1)).toBe(1);
  });

  it('treats missing or invalid week as week 1', () => {
    expect(blockPercent([80, 85], 0)).toBe(80);
    expect(blockPercent([80, 85], -3)).toBe(80);
  });
});

describe('blockWeight', () => {
  it('derives weight from the ramped percentage, rounded to 2.5 kg', () => {
    // 1RM 130: week 1 → 80% = 104 → 105; week 3 → 82.5% = 107.25 → 107.5
    expect(blockWeight(130, [80, 85], 1)).toBe(105);
    expect(blockWeight(130, [80, 85], 3)).toBe(107.5);
    expect(blockWeight(130, [80, 85], 5)).toBe(110);
  });

  it('keeps the working weight on a deload', () => {
    expect(blockWeight(130, [75, 80], 5)).toBe(105);   // 130 * 0.80 = 104 -> 105
  });

  it('rounds to the exercise increment, so overhead press moves in 1.25s', () => {
    // 60 * 0.68 = 40.8 — to 2.5 that is 40, but a press can take 41.25.
    expect(blockWeight(60, [68, 73], 1, { increment: 2.5 })).toBe(40);
    expect(blockWeight(60, [68, 73], 1, { increment: 1.25 })).toBe(41.25);
  });

  it('applies the RIR offset on top of the percentage, not inside the 1RM', () => {
    const base = blockWeight(140, [75, 80], 1);
    expect(blockWeight(140, [75, 80], 1, { offset: 2.5 })).toBe(base + 2.5);
    expect(blockWeight(140, [75, 80], 1, { offset: -2.5 })).toBe(base - 2.5);
  });

  it('never suggests a negative load however far the offset has fallen', () => {
    expect(blockWeight(40, [75, 80], 1, { offset: -500 })).toBe(0);
  });
});

describe('weekStart', () => {
  it('returns the Monday of the week', () => {
    expect(weekStart('2026-06-12')).toBe('2026-06-08'); // Friday → Monday
    expect(weekStart('2026-06-08')).toBe('2026-06-08'); // Monday → itself
    expect(weekStart('2026-06-14')).toBe('2026-06-08'); // Sunday → previous Monday
  });
});

describe('trainingWeek', () => {
  // 2026-06-08 is a Monday; "today" is Friday 2026-06-12 unless stated.
  const log = (date, isDeload = false) => ({ date, isDeload });

  beforeEach(() => {
    getBlock.mockReturnValue({ week: 1, startDate: '2026-05-18', lastDeloadDate: null });
  });

  it('is week 1 with no sessions logged', () => {
    getLogs.mockReturnValue([]);
    expect(trainingWeek('user', '2026-06-12')).toBe(1);
  });

  it('stays week 1 for every session within the first week', () => {
    getLogs.mockReturnValue([log('2026-06-08'), log('2026-06-10')]);
    expect(trainingWeek('user', '2026-06-12')).toBe(1);
  });

  it('advances to week 2 once a prior week was trained', () => {
    getLogs.mockReturnValue([log('2026-06-01'), log('2026-06-03'), log('2026-06-05')]);
    expect(trainingWeek('user', '2026-06-12')).toBe(2);
  });

  it('does not advance across missed weeks', () => {
    // Trained the weeks of May 18 and May 25, missed two weeks, back June 12
    getLogs.mockReturnValue([log('2026-05-18'), log('2026-05-20'), log('2026-05-27')]);
    expect(trainingWeek('user', '2026-06-12')).toBe(3);
  });

  it('ignores deload sessions and sessions before the block start', () => {
    getLogs.mockReturnValue([
      log('2026-05-11'),       // before startDate — previous block
      log('2026-05-20', true), // deload
      log('2026-06-01'),
    ]);
    expect(trainingWeek('user', '2026-06-12')).toBe(2);
  });

  it('counts all weeks when the block has no startDate', () => {
    getBlock.mockReturnValue({ week: 1, startDate: null, lastDeloadDate: null });
    getLogs.mockReturnValue([log('2026-05-25'), log('2026-06-01')]);
    expect(trainingWeek('user', '2026-06-12')).toBe(3);
  });
});

describe('rirAdjustment', () => {
  const sets = (...rirs) => rirs.map((rir, i) => ({ setNumber: i + 1, actualWeight: 100, reps: 5, completed: true, rir }));

  it('adds an increment when every set finished with 3 or more left', () => {
    expect(rirAdjustment(sets(3, 3, 4), 2.5)).toBe(2.5);
    expect(rirAdjustment(sets(4, 4, 4), 1.25)).toBe(1.25);
  });

  it('takes one off when any set reached failure', () => {
    expect(rirAdjustment(sets(3, 3, 0), 2.5)).toBe(-2.5);
    expect(rirAdjustment(sets(0, 4, 4), 1.25)).toBe(-1.25);
  });

  it('holds inside the target band', () => {
    expect(rirAdjustment(sets(1, 2, 2), 2.5)).toBe(0);
    expect(rirAdjustment(sets(3, 3, 1), 2.5)).toBe(0);
  });

  it('holds when any set has no RIR, so old history moves nothing', () => {
    // This is the guarantee that sets logged before RIR existed load and
    // calculate exactly as they always did.
    expect(rirAdjustment([
      { actualWeight: 100, reps: 5, completed: true },
      { actualWeight: 100, reps: 5, completed: true },
    ], 2.5)).toBe(0);
    expect(rirAdjustment([...sets(3, 3), { actualWeight: 100, reps: 5, completed: true }], 2.5)).toBe(0);
  });

  it('holds on an empty or missing set list', () => {
    expect(rirAdjustment([], 2.5)).toBe(0);
    expect(rirAdjustment(null, 2.5)).toBe(0);
    expect(rirAdjustment(undefined, 2.5)).toBe(0);
  });

  it('prefers backing off: a 0 outweighs otherwise easy sets', () => {
    expect(rirAdjustment(sets(4, 4, 0), 2.5)).toBe(-2.5);
  });
});

describe('doubleProgression', () => {
  const at = (weight, ...reps) => reps.map((r, i) => ({ setNumber: i + 1, actualWeight: weight, reps: r, completed: true }));

  it('steps the load up once every set reaches the top of the range', () => {
    expect(doubleProgression(at(20, 10, 10, 10), [8, 10], 1.25))
      .toEqual({ weight: 21.25, reps: 8, advanced: true });
  });

  it('holds the load while any set is still short', () => {
    expect(doubleProgression(at(20, 10, 9, 8), [8, 10], 1.25))
      .toEqual({ weight: 20, reps: 10, advanced: false });
  });

  it('uses the lower-body increment where the exercise asks for it', () => {
    expect(doubleProgression(at(40, 8, 8), [8, 8], 2.5).weight).toBe(42.5);
  });

  it('returns nothing when there is no history to read', () => {
    expect(doubleProgression([], [8, 10], 1.25)).toBeNull();
    expect(doubleProgression(null, [8, 10], 1.25)).toBeNull();
    expect(doubleProgression(at(20, 10), null, 1.25)).toBeNull();
  });

  it('ignores sets that were not completed', () => {
    const mixed = [...at(20, 10, 10), { setNumber: 3, actualWeight: 20, reps: 4, completed: false }];
    expect(doubleProgression(mixed, [8, 10], 1.25).advanced).toBe(true);
  });
});

describe('timeProgression', () => {
  const held = (...secs) => secs.map((t, i) => ({ setNumber: i + 1, timeSec: t, completed: true }));

  it('adds a few seconds a side until the top of the range', () => {
    expect(timeProgression(held(20, 20), [20, 30], 5)).toEqual({ seconds: 25, harderVariation: false });
  });

  it('calls for a harder lever once the top is held', () => {
    expect(timeProgression(held(30, 30), [20, 30], 5)).toEqual({ seconds: 30, harderVariation: true });
  });

  it('never overshoots the top of the range', () => {
    expect(timeProgression(held(28), [20, 30], 5).seconds).toBe(30);
  });

  it('returns nothing without history', () => {
    expect(timeProgression([], [20, 30], 5)).toBeNull();
  });
});
