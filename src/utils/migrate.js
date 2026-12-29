import { getSchemaVersion, setSchemaVersion, getProgramme, setProgramme } from './storage';

/**
 * Versioned, additive migrations.
 *
 * Rules this follows, because the data is irreplaceable and lives in one
 * browser:
 *
 *   - Nothing is ever renamed or deleted. Every migration only adds.
 *   - Each step is idempotent, so a half-run migration can be run again.
 *   - A step that throws is swallowed: a malformed or missing value must never
 *     stop the app from loading. A user with a broken key still gets an app
 *     they can export from.
 *
 * SCHEMA_VERSION is stored under its own key, so a browser that has never run
 * a migration reads 0 and gets every step in order.
 */
export const SCHEMA_VERSION = 1;

const STEPS = [
  {
    version: 1,
    name: 'programme state',
    // Introduces bjj_programme_<user>. Nothing is read from or written to the
    // existing keys: the new programme's preferences simply did not exist
    // before, and every one of them has a working default.
    run(username) {
      const existing = getProgramme(username);
      setProgramme(username, existing);   // writes the defaults, keeps anything already there
    },
  },
];

/**
 * Bring one user's stored data up to the current schema.
 *
 * Returns the steps that ran, so the caller can say what happened. Safe to
 * call on every load: steps already applied are skipped by version.
 */
export function migrate(username) {
  if (!username) return { from: null, to: null, applied: [] };

  let from = getSchemaVersion(username);
  if (!Number.isFinite(from) || from < 0) from = 0;
  if (from >= SCHEMA_VERSION) return { from, to: from, applied: [] };

  const applied = [];
  for (const step of STEPS) {
    if (step.version <= from) continue;
    try {
      step.run(username);
      applied.push(step.name);
    } catch {
      // A step that cannot complete must not block the app or the later steps.
      // The version is still advanced past it: retrying a step that throws on
      // malformed data would fail identically on every load.
    }
  }

  setSchemaVersion(username, SCHEMA_VERSION);
  return { from, to: SCHEMA_VERSION, applied };
}
