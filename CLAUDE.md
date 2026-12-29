# Gym Program — CLAUDE.md

## Project Overview

A client-side React PWA for tracking a structured gym programme. No backend — all data lives in `localStorage`. Deployed to GitHub Pages.

The app runs a **strength programme built around three BJJ sessions a week**: two strength days, one easy aerobic day, and Sunday for recovery. 1RM tracking, the Epley estimate, progress charts and the Recovery tab are unchanged from the original BJJ app.

Two earlier programmes have been retired but not deleted — the original BJJ strength sessions and a 17-week Hyrox Doubles plan. Their sessions stay in the registry so old logs resolve, their lifts stay in `TRACKED_LIFTS` so the charts and stored 1RMs survive, and `bjj_hyrox_<user>` is left untouched in storage. Nothing logged has ever been removed.

## Tech Stack

- **React 19** + **Vite 8** (no TypeScript)
- **Chart.js** / **react-chartjs-2** for progress charts
- **Vitest** for unit tests
- **ESLint** for linting

## Branch & Deploy Flow

```
feature branch → claude/create-readme-j9a9O → main → GitHub Pages
```

- The deploy workflow (`.github/workflows/deploy.yml`) only triggers on pushes to **`main`**
- All feature PRs merge into `claude/create-readme-j9a9O` first, then that branch is merged to `main` to deploy
- GitHub Pages URL: `https://j2p-start.github.io/Gym-program/`
- After merging to `main`, Pages updates within ~1–2 minutes — a normal tab reload is enough (no cache clear needed, as that would wipe localStorage data)

## Project Structure

```
src/
├── components/
│   ├── Home.jsx            # Weekly schedule, session picker, deload banner
│   ├── SessionScreen.jsx   # Active workout UI (warm-up, collapsible cards, set logging)
│   ├── Progress.jsx        # Hyrox metrics, lift charts, session history
│   ├── SessionDetail.jsx   # Read-only view of one logged session
│   ├── Settings.jsx        # Manual 1RM management
│   ├── Recovery.jsx        # Recovery day checklist
│   └── ProfileSelector.jsx # First-run name setup (single athlete)
├── data/
│   ├── programme.js        # ACTIVE: Strength A/B, Zone 2, the weekly template
│   ├── cues.js             # Effort cues shown on exercise cards
│   ├── workout.js          # TRACKED_LIFTS, RETIRED_LIFTS, legacy BJJ sessions
│   ├── hyrox.js            # Retired: phases, stations, Hyrox sessions
│   └── sessions.js         # getSessionById() — every session, keyed by id
├── utils/
│   ├── storage.js          # localStorage API (all reads/writes go here)
│   ├── oneRM.js            # Epley formula, workingWeight(), bestEstimated1RM()
│   ├── deload.js           # Deload triggers + volume suggestion
│   ├── migrate.js          # Versioned, additive schema migrations
│   ├── hyroxPhase.js       # Retired: date → plan week → phase
│   ├── hyroxStats.js       # Run pace/volume + station rates, read back from logs
│   └── time.js             # parseTime()/formatTime() for mm:ss durations
├── index.css               # All styles (~600 lines, dark theme, CSS variables)
└── App.jsx                 # Top-level routing and state
```

## Data Model (localStorage)

All keys are namespaced by username:

| Key | Value |
|-----|-------|
| `bjj_users` | `string[]` — the first entry is the active (only) athlete; extra entries are legacy |
| `bjj_1rm_<user>` | `{ [exerciseName]: number }` — estimated 1RMs in kg |
| `bjj_log_<user>` | `SessionLog[]` — full workout history |
| `bjj_block_<user>` | `{ week, startDate, lastDeloadDate }` — block progression |
| `bjj_hyrox_<user>` | `{ raceDate, weekOverride }` — retired Hyrox config; kept, never read by the active UI |
| `bjj_draft_<user>` | `{ sessionId, date, exerciseSets }` — in-progress session, saved on every set |
| `bjj_programme_<user>` | `{ swapStrengthDays, zone2Modality, rirOffsets, extraSets, dismissedVolumeBump }` |
| `bjj_schema_<user>` | `number` — schema version, so migrations run once |

**No key is ever renamed or deleted.** New state goes in a new key; `renameUser()` carries every key including the two new ones.

## Backup / restore

`src/utils/backup.js` + the **Your data** section at the top of Settings. Export writes every `bjj_*` key to `gym-program-backup-YYYY-MM-DD.json`; Import validates, shows a per-profile summary, and restores behind a confirm step.

Three things it does deliberately:

- **Raw strings, not parsed objects.** `readAllAppKeys()`/`writeRawKeys()` work at the string level, so a value the app can no longer parse still round-trips byte-for-byte. Re-serialising through `JSON.parse`/`stringify` would quietly rewrite a corrupt entry, and the one job of a backup is to return exactly what was there.
- **Sweeps by `bjj_` prefix, not by `getUsers()`.** The app is single-athlete, but keys from a second profile may still be in storage with no UI route to them. Enumerating from the users list would drop them silently.
- **All-or-nothing restore.** `writeRawKeys()` snapshots current values first and rolls back if any write throws (a full quota being the realistic cause) — a half-applied restore would leave logs from the backup beside 1RMs from the current state. Keys absent from the file are left alone rather than deleted, so restoring an older backup can't destroy a profile it never knew about.

**SessionLog entry shape:**
```js
{
  user: string,
  date: "YYYY-MM-DD",
  session: "Monday — Push & Legs",   // matches `${session.day} — ${session.name}`
  fatigueRating: 1–5,
  blockWeek: number,
  isDeload: boolean,
  exercises: [
    {
      name: string,
      estimatedOneRM: number | null,  // null for non-tracked lifts
      // distanceM / timeSec are added only for exercises that track them.
      // actualWeight and reps are always written, so every existing reader
      // (charts, 1RM estimation, deload) works against one unchanged shape.
      // rir, heartRate and modality are added only where the exercise asks for
      // them. Every optional field is absent on older sets, and every reader
      // treats absent as "no information" rather than as a zero.
      sets: [{ setNumber, actualWeight, reps, completed,
               distanceM?, timeSec?, rir?, heartRate?, modality? }]
    }
  ]
}
```

## Exercise Load Types

Each exercise has a `loadType`. Active exercises are in `src/data/programme.js`; `workout.js` holds the retired ones.

| loadType | Behaviour | Weight input |
|----------|-----------|--------------|
| `'percent'` | Weight from 1RM × ramped % — `blockPercent()` ramps from percentRange low to high (+2.5 pts every 2 block weeks) | Auto-filled from 1RM |
| `'bodyweight'` | Displays "Bodyweight" | No weight tracking |
| `'note'` | Displays guidance text (e.g. "Moderate-heavy") | Manual entry; shows "Last: X kg" hint from previous session |
| `'added'` | For weighted accessories (e.g. "+10–20 kg added") | Manual entry |
| `'fixed'` | Race-spec load (e.g. 152 kg sled) — shown, not entered | None; `fixedWeight` is logged automatically |

**Optional exercise fields** (absent = original behaviour):

| Field | Purpose |
|-------|---------|
| `track` | Which set-logger columns to show. Defaults to `['weight','reps']`. Options: `'weight' \| 'reps' \| 'distance' \| 'time' \| 'hr' \| 'modality'` |
| `defaults` | Starting values per tracked field, e.g. `{ distance: 500 }`, `{ modality: 'Bike' }` |
| `effort` | Pacing guidance shown under the load label |
| `cue` | The effort instruction (from `data/cues.js`), shown prominently on the card |
| `id` | Stable key, so a station can appear more than once in a session |
| `repRange` | `[min, max]` — drives double progression |
| `increment` | Smallest load step in kg: 2.5 lower body, 1.25 upper |
| `progression` | `'percent' \| 'double' \| 'time' \| 'none'` |
| `logRIR` | Show the reps-in-reserve tap row on each completed set |
| `timeRange` / `timeStep` | For hold progressions, e.g. Copenhagen `[20, 30]` by 5 |

**TRACKED_LIFTS** (in `workout.js`) are the exercises that get 1RM estimates updated after each session via the Epley formula. **This list only ever grows** — removing a lift would take its stored 1RM and its chart out of the app. **RETIRED_LIFTS** names the subset no longer prescribed.

`'modality'` renders as a `<select>` rather than an input; `FIELDS` in `SessionScreen.jsx` carries `inputType: 'select'` and its options.

## Key Utilities

- **Sessions are saved when you press Finish, not when you rate fatigue.** The rating patches the entry via `updateLastLog()`, so walking away from the rating screen no longer discards the session. Unrated entries carry `fatigueRating: null`, which the deload fatigue trigger ignores (`null >= 4` is false) and the history/detail views render as "Not rated".
- **Reopening a session logged earlier today resumes it.** `findTodaysLog()` finds that entry, it is converted back to the in-progress shape, and finishing again calls `replaceLog()` on the same index rather than appending a second entry for one workout. The block counter does not advance on an update. The rating uses `patchLog()`, which reads the entry as it stands — writing back a copy captured at mount would undo edits made before finishing.
- **Drafts autosave on every set.** `saveDraft()` writes the in-progress session to `bjj_draft_<user>`; `getDraft()` only restores it for the same session on the same day. The draft is seeded into parent state *and* handed down to each `ExerciseCard` as `restoredSets` — without the latter the cards mount empty and their own mount effect wipes the restore.
- **`storage.getLastSession(username, sessionName)`** — finds the most recent log entry for a given session name, excluding today. Used to show previous weights for `note`-type exercises.
- **`oneRM.workingWeight(rm, pct)`** — working weight for a 1RM and percentage, rounded to 2.5 kg. `progression.roundTo(kg, increment)` is the per-exercise version.
- **`oneRM.bestEstimated1RM(sets)`** — returns the highest Epley-estimated 1RM across all sets (only sets with ≤ 10 reps).
- **`progression.blockPercent(percentRange, week)`** — % of 1RM for a block week: ramps from `percentRange[0]` by +2.5 points every 2 weeks, capped at `percentRange[1]`. **No longer takes `isDeload`** — a deload halves the sets instead.
- **`progression.blockWeight(rm, range, week, { increment, offset })`** — converts that to kg, applying the exercise's rounding increment and its stored RIR offset. The old positional `isDeload` fourth argument is still accepted and ignored, so no call site could silently change meaning.
- **`progression.trainingWeek(username)`** — the block week used for the ramp and all "Block week N" displays: 1 + distinct *past* calendar weeks (Mon–Sun) with a non-deload session since `block.startDate`. Counts weeks actually trained, so missed weeks don't advance the ramp; the stored `block.week` session counter is legacy.
- **`deload.checkDeload(username)`** — returns `{ triggered, reasons[], suggestion }`. See Deload Logic below.
- **`migrate.migrate(username)`** — runs additive schema steps once per load, from `App.jsx`. Steps are idempotent and swallow their own failures: a malformed key must never stop the app opening, because a user with broken data still needs to be able to export.
- **`warmup.warmupSets(workingWeight)`** — barbell ramp-up sets (bar ×10, then 40/60/80% with falling reps, deduped and clamped). Shown on `percent` exercise cards. Each session also has a `warmup: [{ name, detail }]` array rendered as a checklist at the top.

## The Programme

Defined in `src/data/programme.js`. One fixed week, every week:

| Day | Session |
|-----|---------|
| Mon | **Strength A** (45–50 min) — box jump, trap bar deadlift, bench, chest-supported row, split squat, neck |
| Tue / Thu / Sat | **BJJ** — not logged, no session attached |
| Wed | **Zone 2** (30–45 min) — bike by default, row or incline walk as alternatives |
| Fri | **Strength B** (35–40 min) — back squat, weighted pull-ups, overhead press, hamstring curl, Copenhagen plank |
| Sun | **Recovery tab** — unchanged |

- **`getWeek({ swapStrengthDays })`** returns the seven days. The swap moves the squat day to Monday, after Sunday's recovery, because Strength B otherwise squats the day before Saturday BJJ.
- **There is no carousel.** Every week is identical, so Home shows one week strip; a multi-week view would have been four copies of the same thing. (The Hyrox plan needed one because its weeks differed.)
- **Exercise names are the stored identifiers.** Logs and 1RMs key off `name`, so lifts that already existed reuse their exact spelling — `Barbell bench press`, `Chest-supported DB row`, `Weighted pull-ups`, `Box jump` — even where the plan was written more loosely. A test in `data/programme.test.js` fails if any of them drifts.
- **Strength B is deliberately lighter than Strength A** (fewer total sets), and a test enforces it, because its whole justification is leaving something for Saturday.

### Load prescription

Percentages are set so three sets at the top of the rep range still leave 1–3 reps in reserve:

| Reps | % of 1RM | Ramp (block weeks) |
|------|----------|--------------------|
| 4–5 | 75–80% | 75 → 77.5 → 80 |
| 6–8 | 68–73% | 68 → 70.5 → 73 |
| 8–10 | 63–68% | 63 → 65.5 → 68 |

The earlier targets (80–85% for 4–5) were roughly a 5RM, which contradicted the programme's own RIR rule — they would have meant training to failure every set. A test computes the Epley inverse for each exercise's top rep count and fails if a prescribed percentage reaches it.

**Three things could move the bar, so they have an explicit order:**

```
suggested = round( 1RM × blockPercent(range, week) + rirOffset[lift] )
```

The 1RM keeps its own rule (Epley, higher estimates only). The percentage ramp is the planned progression. `rirOffset` is the error-correction term, stored per lift in `bjj_programme_<user>` and **never written back into the 1RM** — Epley estimates drift, especially off higher-rep sets, and the stored 1RM should not inherit that drift.

Rounding is per-exercise via `increment`: 2.5 kg lower body, 1.25 kg upper (the overhead press moves in 1.25s).

### Progression

- **`rirAdjustment(sets, increment)`** — every working set at RIR 3+ → `+increment`; any set at RIR 0 → `−increment`; otherwise hold. **If any set lacks an RIR it returns 0**, which is what guarantees sets logged before RIR existed move nothing. Only applied to `percent` lifts: a double-progression lift answers the same signal through its reps, so storing kg against it would be a correction nothing reads.
- **`doubleProgression(lastSets, repRange, increment)`** — for lifts with no 1RM (row, split squat, hamstring curl, neck, weighted pull-ups): fill the rep range on every set, then take the smallest step and drop to the bottom of the range. A flat +2.5 kg is over 10% on a dumbbell.
- **`timeProgression(lastSets, timeRange, step)`** — Copenhagen plank: +5 sec a side to 30, then `harderVariation` prompts a longer lever rather than more time.
- **Explosive work carries no progression at all.** Box jumps are `progression: 'none'` and not in `TRACKED_LIFTS`: rate of force development is trained by intent, not creeping load.

### RIR logging

Per-set, tapped **after** the set is ticked, so the logging row stays uncluttered while you're lifting. `.set-row` is `display: contents`, so `.rir-row` needs `grid-column: 1 / -1` to span the parent grid.

A card auto-collapses when complete — **except** while a completed set still has no RIR, or ticking the last set would hide the control before it could be answered.

## Deload Logic

**Fatigue first, the calendar second.** `checkDeload()` returns `{ triggered, reasons[], suggestion }` — `triggered` and `reasons` keep exactly the meaning they always had, so existing readers are unaffected; `suggestion` is new.

Triggers (any one fires):

1. **Fatigue** — fatigueRating ≥ 4 in 2 of the last 3 non-deload sessions
2. **Stall** — a tracked lift's estimated 1RM **strictly declining** across 3 consecutive sessions. Flat = compliant training, not stagnation.
3. **No reps in reserve** — a main lift at RIR 0 in 2 consecutive sessions. The same signal as a stall, caught sooner: a declining 1RM takes three sessions to show, by which point you have already ground through two. **Sessions with no RIR are skipped entirely**, neither passing nor failing, so history logged before RIR existed can never fire it.

The calendar is **not** a trigger. The old 7-week (49-day) hard cap is gone: at roughly six hard sets per muscle per week there is little evidence for deloading on a schedule, and doing so throws away good weeks. Instead, after **8 weeks** with nothing else fired, `suggestion` carries a note. It is silent while anything has triggered — you would be deloading anyway.

**A deload is the same weight for half the sets** (`deloadSets()` — halved, rounded up, never below 1). It is no longer 60% × (sets−1): the load is what maintains strength, the volume is what costs you. `blockPercent()` no longer takes an `isDeload` argument at all; `LEGACY_DELOAD_PERCENT` is exported only because logs written before the change carry loads derived from it.

Home's deload banner starts the session **as a deload by default**, with a secondary "start it as normal" link — before this there was no route to `isDeload: true` anywhere in the app, so the prescription was unreachable.

**`checkVolumeBump()`** — after 8 clear weeks with no deload triggered *and* an average RIR ≥ 2 on the main lifts, offers a 4th set on trap bar deadlift and back squat. Always an offer, stored as `extraSets` only once accepted. Returns `suggest: false` when no RIR has ever been recorded, rather than guessing.

## Retired: Hyrox and the original BJJ plan

Neither is scheduled any more; both are kept so history resolves and nothing is lost.

- `hyrox.js`, `hyroxPhase.js` and `hyroxStats.js` are untouched and still exported.
- `getSessionById()` still resolves every Hyrox and legacy BJJ session id.
- The Progress tab renders the Hyrox charts **only when the log actually contains run or station work**, so they disappear for a fresh profile and stay for one that has history. Likewise `RETIRED_LIFTS` (Romanian deadlift, hip thrust, power clean) are charted only if they were trained.
- `bjj_hyrox_<user>` is never read by the active UI and never written.

## Testing

```bash
npm test        # run all tests (vitest run)
npm run build   # production build
npm run lint    # ESLint
```

Tests live alongside source files as `*.test.js`. 284 tests across 13 files.

- `data/programme.test.js` — programme integrity: the week's shape, BJJ days never scheduled, Sunday left to Recovery, percentages that leave reps in reserve, **exercise names matching the stored identifiers**, retired lifts still tracked but not prescribed, Strength B lighter than Strength A.
- `utils/migrate.test.js` — runs against **real-shaped data for two profiles** (one active, one orphaned with no `bjj_users` entry). Asserts 1RMs untouched, logs byte-identical, idempotency, and that malformed values neither crash nor get rewritten.
- `utils/progression.test.js` — the RIR rule (including *holds when any set lacks an RIR*), double progression, time progression, per-exercise rounding.
- `utils/deload.test.js` — each trigger, the calendar as suggestion-only, RIR history that predates the feature, and the volume bump.
- Also `backup.test.js`, `oneRM.test.js`, `storage.test.js`, `time.test.js`, `hyroxPhase.test.js`, `data/hyrox.test.js` (retired plan, still green).

## CSS Conventions

All styles in `src/index.css`. Dark near-black theme with pale "light surface" accents (dribbble-style): accent elements are light cards/pills with dark text (`--on-accent`), not coloured text on dark. Font is Poppins (Google Fonts link in `index.html`). CSS custom properties defined on `:root`:
- `--bg`, `--bg2`, `--bg3` — background layers (near-black → panel → input)
- `--text`, `--text2` — primary / muted text
- `--accent`, `--accent2` — pale ice-blue highlight surface (+ pressed state)
- `--lavender` — pale lavender secondary surface
- `--on-accent` — dark text used on the light accent surfaces
- `--danger` — red
- `--warn` — amber
- `--radius`, `--radius-sm`, `--pill` — 24px cards, 14px inputs, fully-rounded pills
