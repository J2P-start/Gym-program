import { getLogs, getBlock } from './storage';
import { TRACKED_LIFTS } from '../data/workout';
import { VOLUME_BUMP_LIFTS } from '../data/programme';

/** Calendar nudge only once nothing else has fired, and only after 8 weeks. */
const SUGGEST_AFTER_DAYS = 56;

/**
 * Returns { triggered, reasons[], suggestion }.
 *
 * `triggered` and `reasons` keep exactly the meaning they always had, so
 * everything already reading them is unaffected. What changed is which rule
 * belongs in which field:
 *
 *   Fatigue and stall are real signals of accumulated fatigue, so they trigger.
 *   The calendar is not. At roughly six hard sets per muscle per week there is
 *   little evidence for deloading on a fixed schedule, and doing so throws away
 *   good weeks — so the clock now only *suggests*, only after eight weeks, and
 *   only when nothing else has fired.
 */
export function checkDeload(username) {
  const logs = getLogs(username);
  const block = getBlock(username);
  const reasons = [];

  // 1. Fatigue: rated 4 or 5 on 2 of last 3 sessions. Unchanged.
  const recent3 = logs.filter((l) => !l.isDeload).slice(-3);
  const highFatigue = recent3.filter((l) => l.fatigueRating >= 4).length;
  if (recent3.length >= 2 && highFatigue >= 2) {
    reasons.push('High fatigue in recent sessions');
  }

  // 2. Stall: estimated 1RM strictly declining across 3 consecutive sessions.
  // Unchanged — a flat 1RM is compliant training, not stagnation.
  for (const lift of TRACKED_LIFTS) {
    const liftSessions = logs
      .filter((l) => !l.isDeload && l.exercises?.some((e) => e.name === lift && e.estimatedOneRM != null))
      .slice(-3)
      .sort((a, b) => a.date.localeCompare(b.date));
    if (liftSessions.length >= 3) {
      const orms = liftSessions.map((l) => l.exercises.find((e) => e.name === lift)?.estimatedOneRM ?? 0);
      if (orms[2] < orms[1] && orms[1] < orms[0]) {
        reasons.push(`${lift} has stalled for 3 sessions`);
      }
    }
  }

  // 3. No reps left in reserve on a main lift, twice running.
  //
  // This is the same signal as a stall, caught sooner: a declining 1RM needs
  // three sessions to show up, by which point you have already ground through
  // two. Sessions with no RIR recorded are skipped entirely rather than
  // counted either way, so history logged before RIR existed can never fire it.
  for (const lift of TRACKED_LIFTS) {
    const rated = logs
      .filter((l) => !l.isDeload)
      .map((l) => l.exercises?.find((e) => e.name === lift))
      .filter((e) => e?.sets?.some((s) => typeof s?.rir === 'number'))
      .slice(-2);
    if (rated.length === 2 && rated.every((e) => e.sets.some((s) => s.rir === 0))) {
      reasons.push(`${lift}: no reps in reserve for 2 sessions`);
    }
  }

  const triggered = reasons.length > 0;

  // 4. Calendar — a suggestion, not a trigger, and silent while anything above
  // has fired (you would be deloading anyway).
  let suggestion = null;
  const referenceDate = block.lastDeloadDate ?? block.startDate;
  if (!triggered && referenceDate) {
    const daysSince = (Date.now() - new Date(referenceDate).getTime()) / 86400000;
    if (daysSince >= SUGGEST_AFTER_DAYS) {
      suggestion = `${Math.floor(daysSince / 7)} weeks without an easier week — take one if you feel you need it.`;
    }
  }

  return { triggered, reasons, suggestion };
}

/** Average RIR across recent working sets of a lift, or null if none recorded. */
function averageRir(logs, lift, sinceDate) {
  const values = [];
  for (const log of logs) {
    if (log.isDeload) continue;
    if (sinceDate && log.date < sinceDate) continue;
    const ex = log.exercises?.find((e) => e.name === lift);
    for (const s of ex?.sets ?? []) {
      if (typeof s?.rir === 'number' && isFinite(s.rir)) values.push(s.rir);
    }
  }
  if (!values.length) return null;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

/**
 * Whether to offer a fourth working set on the main lifts.
 *
 * Only after eight clear weeks with nothing triggered and an average RIR of 2
 * or better — i.e. the evidence says you are recovering well, not merely that
 * time has passed. Offered, never applied: adding volume is the user's call.
 */
export function checkVolumeBump(username) {
  const logs = getLogs(username);
  const block = getBlock(username);
  const { triggered } = checkDeload(username);
  if (triggered) return { suggest: false, lifts: [], averageRir: null };

  const referenceDate = block.lastDeloadDate ?? block.startDate;
  if (!referenceDate) return { suggest: false, lifts: [], averageRir: null };
  const daysSince = (Date.now() - new Date(referenceDate).getTime()) / 86400000;
  if (daysSince < SUGGEST_AFTER_DAYS) return { suggest: false, lifts: [], averageRir: null };

  const rirs = VOLUME_BUMP_LIFTS
    .map((lift) => averageRir(logs, lift, referenceDate))
    .filter((v) => v !== null);
  if (!rirs.length) return { suggest: false, lifts: [], averageRir: null };

  const avg = rirs.reduce((a, b) => a + b, 0) / rirs.length;
  return { suggest: avg >= 2, lifts: VOLUME_BUMP_LIFTS, averageRir: Math.round(avg * 10) / 10 };
}
