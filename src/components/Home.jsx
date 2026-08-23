import { useMemo, useState } from 'react';
import { getWeekTemplate, DAY_CARD_COPY, TOTAL_WEEKS } from '../data/hyrox';
import { getSessionById } from '../data/sessions';
import { getHyrox } from '../utils/storage';
import { checkDeload } from '../utils/deload';
import { trainingWeek } from '../utils/progression';
import { localDateStr } from '../utils/dates';
import { currentPlanWeek, phaseForWeek, weekWithinPhase, daysUntilRace, dateForPlanDay } from '../utils/hyroxPhase';

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const WEEKS_TO_SHOW = 4;

const shortDate = (date) =>
  date ? date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) : null;

/**
 * The load a preview can honestly promise.
 *
 * Percentage lifts show the block range rather than a weight: the working
 * percentage ramps with the block week, so the kg for a session three weeks out
 * depends on how much you actually train between now and then.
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
  const hyrox = useMemo(() => getHyrox(user), [user, lastFinished]);

  const week = currentPlanWeek(hyrox);
  const phase = phaseForWeek(week);
  const daysToRace = daysUntilRace(hyrox);

  // Day index is Monday-based (0=Mon…6=Sun) to match the weekly template.
  const todayIndex = (new Date().getDay() + 6) % 7;

  // Held as an offset from the current plan week rather than an absolute week
  // number, so a selection stays where the user put it relative to "now" when
  // the calendar rolls over or the race date changes underneath it.
  const [selectedDayIndex, setSelectedDayIndex] = useState(todayIndex);
  const [weekOffset, setWeekOffset] = useState(0);
  const [planOpen, setPlanOpen] = useState(false);

  // The 4-week scroll shows genuinely different weeks, since each upcoming week
  // resolves its own template (and may sit in a different phase). It stops at
  // the end of the plan rather than repeating week 17 to fill the carousel.
  const weekCount = Math.max(1, Math.min(WEEKS_TO_SHOW, TOTAL_WEEKS - week + 1));
  const weeks = useMemo(() => Array.from({ length: weekCount }, (_, i) => {
    const w = week + i;
    return {
      weekNumber: w,
      offset: i,
      phase: phaseForWeek(w),
      label: i === 0 ? 'This week' : i === 1 ? 'Next week' : `+${i} weeks`,
      days: getWeekTemplate(w),
      isCurrent: i === 0,
      dates: Array.from({ length: 7 }, (_, di) => dateForPlanDay(hyrox, w, di)),
    };
  }), [week, weekCount, hyrox]);

  // Clamped rather than trusted: the plan can shorten under a stored offset when
  // the race date moves closer.
  const activeOffset = Math.min(weekOffset, weekCount - 1);
  const isPreview = activeOffset > 0;
  const selectedWeek = week + activeOffset;
  const template = useMemo(() => getWeekTemplate(selectedWeek), [selectedWeek]);
  const selected = template[selectedDayIndex];
  const selectedDate = dateForPlanDay(hyrox, selectedWeek, selectedDayIndex);
  const selectedSession = selected?.sessionId ? getSessionById(selected.sessionId) : null;
  const attachedSession = selected?.attachedId ? getSessionById(selected.attachedId) : null;

  // Selecting a future day is an act of looking ahead, so open the exercise list
  // straight away; on the current week the card stays a quick start button.
  const selectDay = (offset, dayIndex) => {
    setWeekOffset(offset);
    setSelectedDayIndex(dayIndex);
    if (offset > 0) setPlanOpen(true);
  };

  // The Taper phase is a planned deload by design — surfacing a "take it
  // easier" banner during race week would be noise, so it's suppressed there.
  // The trigger logic in deload.js is unchanged.
  const showDeload = deload.triggered && !deloadDismissed && phase.key !== 'taper';

  const copy = DAY_CARD_COPY[selected?.type];

  return (
    <div className="home">
      <div className="home-header">
        <span className={`phase-badge phase-${phase.key}`}>{phase.name}</span>
        <span className="user-badge">{user}</span>
      </div>

      <div className="plan-meta">
        <span className="plan-week">Week {week} of {TOTAL_WEEKS}</span>
        <span className="plan-sep">·</span>
        <span>Week {weekWithinPhase(week)} of {phase.name}</span>
        {daysToRace !== null && daysToRace >= 0 && (
          <>
            <span className="plan-sep">·</span>
            <span className="race-countdown">
              {daysToRace === 0 ? 'Race day' : `${daysToRace} days to race`}
            </span>
          </>
        )}
        <span className="plan-sep">·</span>
        <span className="block-badge-inline">Block wk {blockWeek}</span>
      </div>

      <p className="phase-focus">{phase.focus}</p>
      <p className="phase-bjj">BJJ this phase: {phase.bjj}</p>

      {showDeload && (
        <div className="deload-banner">
          <div>
            <strong>Time for a lighter week</strong>
            <ul>
              {deload.reasons.map((r) => <li key={r}>{r}</li>)}
            </ul>
          </div>
          <button className="btn-dismiss" onClick={onDismissDeload}>Dismiss</button>
        </div>
      )}

      {/* Scrollable week view */}
      <div className="multi-week-scroll">
        {weeks.map(({ label, days, weekNumber, offset, phase: wPhase, isCurrent, dates }) => (
          <div key={weekNumber} className="week-block">
            <div className="week-label">
              {label}
              <span className={`week-phase-tag phase-${wPhase.key}`}>Wk {weekNumber} · {wPhase.name}</span>
            </div>
            <div className="week-strip">
              {days.map((day, di) => {
                const dateStr = dates[di] ? localDateStr(dates[di]) : null;
                const isToday = isCurrent && day.day === todayName;
                const isSelected = offset === activeOffset && di === selectedDayIndex;
                return (
                  <button
                    key={di}
                    className={`day-chip ${isToday ? 'today' : ''} ${isSelected ? 'selected' : ''} type-${day.type}`}
                    onClick={() => selectDay(offset, di)}
                    title={dateStr}
                  >
                    <span className="day-abbr">{day.day.slice(0, 3)}</span>
                    <span className="day-type">{day.label}</span>
                    {isToday && dateStr === todayDateStr && <span className="today-dot" />}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {/* Session card for the selected day, in whichever week is selected.
          A future week is read-only: you can see everything the session holds,
          but starting it would log next week's work against today. */}
      <div className={`today-card ${isPreview ? 'preview' : ''}`}>
        {selectedSession ? (
          <>
            <div className="session-day-label">
              {selected.day}
              {isPreview && <span className="preview-date"> · {shortDate(selectedDate)}</span>}
            </div>
            <h2>{selectedSession.name}</h2>
            <p className="session-note">{selectedSession.note}</p>
            <p className="session-duration">{selectedSession.duration}</p>
            {isPreview ? (
              <p className="preview-note">Week {selectedWeek} — starts when you get there.</p>
            ) : (
              <button className="btn-primary start-btn" onClick={() => onStartSession(selectedSession.id)}>
                Start session
              </button>
            )}
            <SessionPlan session={selectedSession} open={planOpen} onToggle={() => setPlanOpen((o) => !o)} />
          </>
        ) : (
          <div className="rest-card">
            <div className="session-day-label">
              {selected?.day}
              {isPreview && <span className="preview-date"> · {shortDate(selectedDate)}</span>}
            </div>
            <h2>{copy?.title ?? 'Rest day'}</h2>
            <p>{copy?.body ?? 'Nothing scheduled.'}</p>
          </div>
        )}

        {attachedSession && (
          <div className="attached-session">
            <div className="attached-label">{isPreview ? 'Also that day' : 'Also today'}</div>
            <h3>{attachedSession.name}</h3>
            <p className="session-note">{attachedSession.note}</p>
            {isPreview ? (
              <SessionPlan session={attachedSession} open={planOpen} onToggle={() => setPlanOpen((o) => !o)} />
            ) : (
              <button className="btn-secondary" onClick={() => onStartSession(attachedSession.id)}>
                Start {attachedSession.duration}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
