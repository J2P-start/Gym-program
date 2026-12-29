import { describe, it, expect } from 'vitest';
import {
  PROGRAMME_SESSIONS, getWeek, PERCENT_FOR_REPS, VOLUME_BUMP_LIFTS,
  STRENGTH_A_ID, STRENGTH_B_ID, ZONE2_ID, ZONE2_MODALITIES,
} from './programme';
import { TRACKED_LIFTS, RETIRED_LIFTS, SESSIONS } from './workout';
import { getSessionById } from './sessions';

const allExercises = Object.values(PROGRAMME_SESSIONS).flatMap((s) => s.exercises);
const byName = (n) => allExercises.find((e) => e.name === n);

describe('the week', () => {
  it('runs 2 strength days, 1 aerobic day, 3 BJJ days and a recovery day', () => {
    const week = getWeek();
    expect(week).toHaveLength(7);
    expect(week.filter((d) => d.type === 'gym')).toHaveLength(2);
    expect(week.filter((d) => d.type === 'cardio')).toHaveLength(1);
    expect(week.filter((d) => d.type === 'bjj')).toHaveLength(3);
    expect(week.filter((d) => d.type === 'recovery')).toHaveLength(1);
  });

  it('keeps BJJ on Tuesday, Thursday and Saturday and never schedules a session there', () => {
    const week = getWeek();
    for (const day of ['Tuesday', 'Thursday', 'Saturday']) {
      const entry = week.find((d) => d.day === day);
      expect(entry.type).toBe('bjj');
      expect(entry.sessionId).toBeNull();
    }
  });

  it('leaves Sunday to the Recovery tab', () => {
    const sunday = getWeek().find((d) => d.day === 'Sunday');
    expect(sunday.type).toBe('recovery');
    expect(sunday.sessionId).toBeNull();
  });

  it('puts Strength A on Monday by default', () => {
    const week = getWeek();
    expect(week.find((d) => d.day === 'Monday').sessionId).toBe(STRENGTH_A_ID);
    expect(week.find((d) => d.day === 'Friday').sessionId).toBe(STRENGTH_B_ID);
  });

  it('swaps the strength days on request, and nothing else', () => {
    const swapped = getWeek({ swapStrengthDays: true });
    expect(swapped.find((d) => d.day === 'Monday').sessionId).toBe(STRENGTH_B_ID);
    expect(swapped.find((d) => d.day === 'Friday').sessionId).toBe(STRENGTH_A_ID);
    // The rest of the week is untouched.
    expect(swapped.map((d) => d.type)).toEqual(getWeek().map((d) => d.type));
  });

  it('every scheduled session resolves in the registry', () => {
    for (const day of getWeek()) {
      if (day.sessionId) expect(getSessionById(day.sessionId)).toBeTruthy();
    }
  });
});

describe('load prescription', () => {
  // The earlier targets (80–85% for 4–5 reps) were roughly a 5RM, which
  // contradicts the programme's own rule of stopping 1–3 reps short.
  it('leaves reps in reserve at the top of every rep range', () => {
    expect(PERCENT_FOR_REPS['4-5']).toEqual([75, 80]);
    expect(PERCENT_FOR_REPS['6-8']).toEqual([68, 73]);
    expect(PERCENT_FOR_REPS['8-10']).toEqual([63, 68]);
  });

  it('never prescribes a percentage that implies training to failure', () => {
    for (const ex of allExercises) {
      if (ex.loadType !== 'percent') continue;
      const topReps = ex.repRange[1];
      const [, topPct] = ex.percentRange;
      // Rough Epley inverse: the percentage you could just manage for topReps.
      const failurePct = 100 / (1 + topReps / 30);
      expect(topPct).toBeLessThan(failurePct);
    }
  });

  it('gives the overhead press a 1.25 kg increment, and lower body 2.5', () => {
    expect(byName('Overhead press').increment).toBe(1.25);
    expect(byName('Back squat').increment).toBe(2.5);
    expect(byName('Trap bar deadlift').increment).toBe(2.5);
  });

  it('gives every percent lift a 1RM entry to read from', () => {
    for (const ex of allExercises) {
      if (ex.loadType === 'percent') expect(TRACKED_LIFTS).toContain(ex.name);
    }
  });
});

describe('exercise identifiers', () => {
  // Logs and 1RMs are keyed by exercise name. A rename orphans the history.
  it('reuses the exact stored names for lifts that already existed', () => {
    const existing = new Set(SESSIONS.flatMap((s) => s.exercises.map((e) => e.name)));
    for (const name of ['Back squat', 'Barbell bench press', 'Trap bar deadlift',
                        'Chest-supported DB row', 'Weighted pull-ups', 'Box jump']) {
      expect(existing.has(name)).toBe(true);
      expect(byName(name)).toBeTruthy();
    }
  });

  it('keeps dropped lifts tracked so their charts and 1RMs survive', () => {
    for (const lift of RETIRED_LIFTS) expect(TRACKED_LIFTS).toContain(lift);
    // ...and does not prescribe them any more.
    for (const lift of RETIRED_LIFTS) expect(byName(lift)).toBeUndefined();
  });
});

describe('progression rules', () => {
  it('gives every lift without a 1RM a rep range to progress through', () => {
    for (const ex of allExercises) {
      if (ex.progression !== 'double') continue;
      expect(ex.repRange).toHaveLength(2);
      expect(ex.increment).toBeGreaterThan(0);
    }
  });

  it('covers the accessories named in the plan', () => {
    for (const name of ['Chest-supported DB row', 'Split squat', 'Hamstring curl',
                        'Neck work', 'Weighted pull-ups']) {
      expect(byName(name).progression).toBe('double');
    }
  });

  it('progresses the Copenhagen plank on time, up to 30 seconds', () => {
    const cp = byName('Copenhagen plank');
    expect(cp.progression).toBe('time');
    expect(cp.timeRange).toEqual([20, 30]);
    expect(cp.track).toEqual(['time']);
  });

  it('gives explosive work no progression rule and no 1RM', () => {
    const bj = byName('Box jump');
    expect(bj.progression).toBe('none');
    expect(bj.repRange).toBeUndefined();
    expect(TRACKED_LIFTS).not.toContain('Box jump');
  });
});

describe('Zone 2', () => {
  const zone2 = byName('Zone 2 cardio');

  it('logs duration, modality and an optional heart rate', () => {
    expect(zone2.track).toEqual(['time', 'modality', 'hr']);
  });

  it('defaults to the bike', () => {
    expect(zone2.defaults.modality).toBe('Bike');
    expect(ZONE2_MODALITIES[0]).toBe('Bike');
  });

  it('keeps rowing and incline walking as alternatives', () => {
    expect(ZONE2_MODALITIES).toContain('Row');
    expect(ZONE2_MODALITIES).toContain('Incline walk');
  });

  it('carries no progression — easy work stays easy', () => {
    expect(zone2.progression).toBe('none');
  });
});

describe('session shape', () => {
  it('every exercise has a name, a set count and a load type', () => {
    for (const ex of allExercises) {
      expect(typeof ex.name).toBe('string');
      expect(ex.sets).toBeGreaterThan(0);
      expect(['percent', 'bodyweight', 'note', 'added', 'fixed']).toContain(ex.loadType);
    }
  });

  it('carries an effort cue on every exercise, since that is the central rule', () => {
    for (const ex of allExercises) expect(ex.cue).toBeTruthy();
  });

  it('only asks for RIR on lifts where reps in reserve means something', () => {
    // Not on an easy aerobic piece, and not on explosive work that is
    // deliberately stopped a long way from failure.
    expect(byName('Zone 2 cardio').logRIR).toBeFalsy();
    expect(byName('Box jump').logRIR).toBeFalsy();
    expect(byName('Copenhagen plank').logRIR).toBeFalsy();
    expect(byName('Back squat').logRIR).toBe(true);
  });

  it('keeps Strength B shorter than Strength A, for Saturday BJJ', () => {
    const a = PROGRAMME_SESSIONS[STRENGTH_A_ID];
    const b = PROGRAMME_SESSIONS[STRENGTH_B_ID];
    const load = (s) => s.exercises.reduce((n, e) => n + e.sets, 0);
    expect(load(b)).toBeLessThan(load(a));
  });

  it('opens Strength A with the explosive work, while you are fresh', () => {
    expect(PROGRAMME_SESSIONS[STRENGTH_A_ID].exercises[0].name).toBe('Box jump');
  });

  it('offers extra volume only on the two main barbell lifts', () => {
    expect(VOLUME_BUMP_LIFTS).toEqual(['Trap bar deadlift', 'Back squat']);
    for (const lift of VOLUME_BUMP_LIFTS) expect(byName(lift)).toBeTruthy();
  });

  it('gives the Zone 2 session a warm-up array, even though it is empty', () => {
    expect(Array.isArray(PROGRAMME_SESSIONS[ZONE2_ID].warmup)).toBe(true);
  });

  it('never uses max-effort language', () => {
    const text = JSON.stringify(PROGRAMME_SESSIONS).toLowerCase();
    for (const phrase of ['all out', 'all-out', 'max effort', 'to failure', 'as hard as']) {
      // "stop before failure" and "short of failure" are the point, so only
      // bare "to failure" is forbidden.
      expect(text).not.toContain(phrase);
    }
  });
});
