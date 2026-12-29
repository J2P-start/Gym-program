import { getLogs, getBlock } from './storage';
import { localDateStr } from './dates';

/**
 * A deload is now the same weight for half the sets, rather than 60% of 1RM
 * for one set fewer. Kept exported because the value still describes what a
 * deload used to be, and logs written before the change carry loads derived
 * from it.
 */
export const LEGACY_DELOAD_PERCENT = 60;

/** Sets to run on a deload: half, rounded up, never below one. */
export function deloadSets(sets) {
  return Math.max(1, Math.ceil((Number(sets) || 1) / 2));
}

/** Round to an exercise's own smallest increment — 1.25 kg on upper body. */
export function roundTo(kg, increment = 2.5) {
  const step = Number(increment) > 0 ? Number(increment) : 2.5;
  return Math.round(kg / step) * step;
}

/** Monday of the week containing a YYYY-MM-DD date, as YYYY-MM-DD */
export function weekStart(dateStr) {
  const [y, m, day] = dateStr.split('-').map(Number);
  const d = new Date(y, m - 1, day);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return localDateStr(d);
}

/**
 * Current week of the training block, counted from weeks actually trained:
 * 1 + the number of distinct past calendar weeks (Mon–Sun) containing at
 * least one non-deload session since the block started. The current week
 * never counts itself, so every session within a week shares one percentage,
 * and weeks with no training don't advance the ramp.
 */
export function trainingWeek(username, todayStr = localDateStr()) {
  const { startDate } = getBlock(username);
  const thisWeek = weekStart(todayStr);
  const pastWeeks = new Set(
    getLogs(username)
      .filter((l) => !l.isDeload && (!startDate || l.date >= startDate))
      .map((l) => weekStart(l.date))
      .filter((w) => w < thisWeek)
  );
  return pastWeeks.size + 1;
}

/**
 * Percentage of 1RM for a percent-loaded exercise in a given block week.
 *
 * Ramps from percentRange[0] by +2.5 percentage points every 2 weeks, capped
 * at percentRange[1], so e.g. [75, 80] runs:
 *   weeks 1–2 → 75%, weeks 3–4 → 77.5%, week 5+ → 80%
 * A flat range like [70, 70] stays constant.
 *
 * A deload no longer changes the percentage: the weight stays where it is and
 * the set count halves instead (see deloadSets). Dropping load *and* volume
 * at this weekly volume takes away more training than the fatigue warrants.
 */
export function blockPercent(percentRange, week) {
  const [low, high] = percentRange;
  const ramp = Math.floor((Math.max(1, week) - 1) / 2) * 2.5;
  return Math.min(low + ramp, high);
}

/**
 * Suggested working weight for a percent-loaded exercise.
 *
 * Three things could move this number — the percentage ramp, the 1RM ratchet
 * and the RIR correction — so they are given an explicit order:
 *
 *   1RM × block% is the baseline, and `offset` is a correction on top of it.
 *
 * The offset accumulates from how the sets actually felt. It never touches the
 * stored 1RM, which keeps its own rule: Epley, and higher estimates only.
 */
export function blockWeight(oneRM, percentRange, week, isDeloadOrOpts = false, maybeOpts) {
  // Back-compatible signature: the old call passed `isDeload` fourth.
  const opts = (typeof isDeloadOrOpts === 'object' && isDeloadOrOpts !== null) ? isDeloadOrOpts : (maybeOpts ?? {});
  const { increment = 2.5, offset = 0 } = opts;
  const base = oneRM * (blockPercent(percentRange, week) / 100);
  return Math.max(0, roundTo(base + offset, increment));
}

export const RIR_MAX = 4;

/**
 * How the next session's load should move, from how this one felt.
 *
 * Every working set at RIR 3+ means the weight is doing too little, and any
 * set at RIR 0 means it is doing too much. Anything between is the band the
 * programme is aiming for, so it holds.
 *
 * Returns the kg to add to the stored offset, or 0. Sets without an RIR are
 * not evidence either way: if any set is missing one, the answer is hold.
 * That is what keeps history logged before RIR existed from moving anything.
 */
export function rirAdjustment(sets, increment = 2.5) {
  const working = (sets ?? []).filter((s) => s?.completed !== false);
  if (working.length === 0) return 0;
  const rirs = working.map((s) => s?.rir);
  if (rirs.some((r) => typeof r !== 'number' || !isFinite(r))) return 0;
  if (rirs.some((r) => r <= 0)) return -increment;
  if (rirs.every((r) => r >= 3)) return increment;
  return 0;
}

/**
 * Double progression for lifts with no 1RM: fill the rep range at a given
 * load, then take the smallest step up and start again at the bottom.
 *
 * A flat +2.5 kg is far too coarse here — on a 20 kg dumbbell row that is a
 * 12% jump, which buys a stall and a form breakdown rather than progress.
 */
export function doubleProgression(lastSets, repRange, increment = 2.5) {
  const [low, high] = repRange ?? [];
  const sets = (lastSets ?? []).filter((s) => s?.completed !== false);
  if (!sets.length || typeof high !== 'number') return null;

  const load = Math.max(...sets.map((s) => s.actualWeight ?? 0));
  const hitTop = sets.every((s) => (s.reps ?? 0) >= high);

  if (hitTop) {
    return { weight: roundTo(load + increment, increment), reps: low, advanced: true };
  }
  return { weight: load, reps: Math.min(high, Math.max(low, Math.max(...sets.map((s) => s.reps ?? 0)))), advanced: false };
}

/** Copenhagen-style hold progression: add a few seconds until the top, then change lever. */
export function timeProgression(lastSets, timeRange, step = 5) {
  const [low, high] = timeRange ?? [];
  const sets = (lastSets ?? []).filter((s) => s?.completed !== false);
  if (!sets.length || typeof high !== 'number') return null;
  const best = Math.max(...sets.map((s) => s.timeSec ?? 0));
  if (best >= high) return { seconds: high, harderVariation: true };
  return { seconds: Math.min(high, Math.max(low, best + step)), harderVariation: false };
}

