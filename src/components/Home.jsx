import { useMemo, useState } from 'react';
import { getWeek, DAY_CARD_COPY, RUN_DOWN, VOLUME_BUMP_LIFTS } from '../data/programme';
import { getSessionById } from '../data/sessions';
import { getProgramme, setProgramme } from '../utils/storage';
import { checkDeload, checkVolumeBump } from '../utils/deload';
import { trainingWeek } from '../utils/progression';
import { localDateStr } from '../utils/dates';

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const shortDate = (date) =>
  date ? date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) : null;

/** Monday of the calendar week containing `date`, at local midnight. */
function mondayOf(date) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
}

/**
 * The load a plan view can honestly promise.
 *
 * Percentage lifts show the range rather than a weight: the working percentage
 * ramps with the block week, so the kg depends on how much you actually train.
 */
function loadHint(ex) {
  if (ex.loadType === 'percent') {
    const [lo, hi] = ex.percentRange ?? [];
    if (lo == null) return null;
    return lo === hi ? `${lo}% 1RM` : `${lo}–${hi}% 1RM`;
  }
  if (ex.loadType === 'bodyweight') return 'Bodyweight';
  if (ex.loadType === 'added') return ex.addedNote ?? null;
  if (ex.loadType === 'fixed') return ex.fixedLabel ?? null;
  return ex.note ?? null;
}

function scheme(ex) {
  const rep = ex.repLabel ?? (ex.reps != null ? String(ex.reps) : null);
  if (!rep) return ex.sets ? `${ex.sets} sets` : '';
  return ex.sets > 1 ? `${ex.sets} × ${rep}` : rep;
}

/** Collapsible list of what a session actually contains. */
function SessionPlan({ session, open, onToggle }) {
  const exercises = session.exercises ?? [];
  if (exercises.length === 0) return null;
  return (
    <div className="session-plan">
      <button className="plan-toggle" onClick={onToggle} aria-expanded={open}>
        {open ? 'Hide' : 'View'} exercises ({exercises.length}) {open ? '▾' : '▸'}
      </button>
      {open && (
        <ol className="plan-list">
          {exercises.map((ex, i) => {
            const hint = loadHint(ex);
            return (
              <li key={ex.id ?? `${ex.name}-${i}`}>
                <span className="plan-name">{ex.name}</span>
                <span className="plan-scheme">{scheme(ex)}</span>
                {hint && <span className="plan-load">{hint}</span>}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

export default function Home({ user, onStartSession, onDismissDeload, deloadDismissed, lastFinished }) {
  const todayName = DAY_NAMES[new Date().getDay()];
  const todayDateStr = localDateStr();

  const blockWeek = useMemo(() => trainingWeek(user), [user, lastFinished]);
  const deload = useMemo(() => checkDeload(user), [user, lastFinished]);
  const volume = useMemo(() => checkVolumeBump(user), [user, lastFinished]);
  const [programme, setProg] = useState(() => getProgramme(user));

  // The week is the same every week — there are no phases or blocks to schedule
  // around. The only thing that varies is the Mon/Fri order, and whether a
  // session is run at half volume because a deload has triggered.
  const week = useMemo(
    () => getWeek({ swapStrengthDays: programme.swapStrengthDays }),
    [programme.swapStrengthDays],
  );

  // Day index is Monday-based (0=Mon…6=Sun) to match the weekly template.
  const todayIndex = (new Date().getDay() + 6) % 7;
  const [selectedDayIndex, setSelectedDayIndex] = useState(todayIndex);
  const [planOpen, setPlanOpen] = useState(false);
  const [runDownOpen, setRunDownOpen] = useState(false);

  const dates = useMemo(() => {
    const monday = mondayOf(new Date());
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(monday);
      d.setDate(monday.getDate() + i);
      return d;
    });
  }, []);

  const selected = week[selectedDayIndex];
  const selectedDate = dates[selectedDayIndex];
  const selectedSession = selected?.sessionId ? getSessionById(selected.sessionId) : null;
  const isToday = selected?.day === todayName;

  const showDeload = deload.triggered && !deloadDismissed;
  const showSuggestion = !deload.triggered && deload.suggestion && !deloadDismissed;
  const showVolume = volume.suggest
    && !programme.dismissedVolumeBump
    && !VOLUME_BUMP_LIFTS.every((l) => (programme.extraSets?.[l] ?? 0) > 0);

  function acceptVolume() {
    const extraSets = { ...programme.extraSets };
    for (const lift of VOLUME_BUMP_LIFTS) extraSets[lift] = 1;
    setProg(setProgramme(user, { extraSets }));
  }

  function declineVolume() {
    setProg(setProgramme(user, { dismissedVolumeBump: localDateStr() }));
  }

  const copy = DAY_CARD_COPY[selected?.type];

  return (
    <div className="home">
      <div className="home-header">
        <span className="phase-badge phase-base">Strength &amp; BJJ</span>
        <span className="user-badge">{user}</span>
      </div>

      <div className="plan-meta">
        <span className="plan-week">Block week {blockWeek}</span>
        <span className="plan-sep">·</span>
        <span>2 strength · 1 easy aerobic · 3 BJJ</span>
      </div>

      {showDeload && (
        <div className="deload-banner">
          <div>
            <strong>Take an easier week</strong>
            <ul>
              {deload.reasons.map((r) => <li key={r}>{r}</li>)}
            </ul>
            <span className="deload-how">Same weights, half the sets. Keep the quality, cut the volume.</span>
          </div>
          <button className="btn-dismiss" onClick={onDismissDeload}>Dismiss</button>
        </div>
      )}

      {/* The calendar never forces a deload — it only mentions it, and only once
          nothing else has. */}
      {showSuggestion && (
        <div className="suggest-banner">
          <div>
            <strong>Worth considering</strong>
            <p>{deload.suggestion}</p>
          </div>
          <button className="btn-dismiss" onClick={onDismissDeload}>Dismiss</button>
        </div>
      )}

      {showVolume && (
        <div className="suggest-banner">
          <div>
            <strong>Ready for more?</strong>
            <p>
              Eight weeks without needing an easier week, and your sets are averaging{' '}
              {volume.averageRir} reps in reserve. You could add a fourth set to the trap bar
              deadlift and back squat.
            </p>
          </div>
          <div className="suggest-actions">
            <button className="btn-secondary" onClick={acceptVolume}>Add a set</button>
            <button className="btn-dismiss" onClick={declineVolume}>No thanks</button>
          </div>
        </div>
      )}

      <div className="week-strip">
        {week.map((day, di) => {
          const dateStr = localDateStr(dates[di]);
          const isTodayChip = day.day === todayName;
          const isSelected = di === selectedDayIndex;
          return (
            <button
              key={di}
              className={`day-chip ${isTodayChip ? 'today' : ''} ${isSelected ? 'selected' : ''} type-${day.type}`}
              onClick={() => setSelectedDayIndex(di)}
              title={dateStr}
            >
              <span className="day-abbr">{day.day.slice(0, 3)}</span>
              <span className="day-type">{day.label}</span>
              {isTodayChip && dateStr === todayDateStr && <span className="today-dot" />}
            </button>
          );
        })}
      </div>

      <div className="today-card">
        {selectedSession ? (
          <>
            <div className="session-day-label">
              {selected.day}
              {!isToday && <span className="preview-date"> · {shortDate(selectedDate)}</span>}
            </div>
            <h2>{selectedSession.name}</h2>
            <p className="session-note">{selectedSession.note}</p>
            <p className="session-duration">{selectedSession.duration}</p>
            {/* While a deload is live, the easier version is the default action
                — the banner says to take one, so the button should offer it
                rather than leave you to remember to halve the sets yourself. */}
            {showDeload ? (
              <>
                <button
                  className="btn-primary start-btn"
                  onClick={() => onStartSession(selectedSession.id, true)}
                >
                  Start easier session
                </button>
                <button
                  className="btn-link start-normal"
                  onClick={() => onStartSession(selectedSession.id, false)}
                >
                  Start it as normal instead
                </button>
              </>
            ) : (
              <button className="btn-primary start-btn" onClick={() => onStartSession(selectedSession.id)}>
                {isToday ? 'Start session' : `Start ${selected.day}'s session`}
              </button>
            )}
            <SessionPlan session={selectedSession} open={planOpen} onToggle={() => setPlanOpen((o) => !o)} />
          </>
        ) : (
          <div className="rest-card">
            <div className="session-day-label">
              {selected?.day}
              {!isToday && <span className="preview-date"> · {shortDate(selectedDate)}</span>}
            </div>
            <h2>{copy?.title ?? 'Rest day'}</h2>
            <p>{copy?.body ?? 'Nothing scheduled.'}</p>
          </div>
        )}
      </div>

      {/* Which session comes out when the week does not survive contact. */}
      <div className="run-down">
        <button className="plan-toggle" onClick={() => setRunDownOpen((o) => !o)} aria-expanded={runDownOpen}>
          If the week goes wrong {runDownOpen ? '▾' : '▸'}
        </button>
        {runDownOpen && (
          <ul className="run-down-list">
            {RUN_DOWN.map((line) => <li key={line}>{line}</li>)}
          </ul>
        )}
      </div>
    </div>
  );
}
