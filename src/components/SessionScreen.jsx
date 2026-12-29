import { useState, useEffect, useMemo, useRef } from 'react';
import { TRACKED_LIFTS } from '../data/workout';
import { getSessionById } from '../data/sessions';
import { get1RMs, set1RM, addLog, updateLastLog, replaceLog, patchLog, findTodaysLog, getBlock, setBlock,
         getLastSession, getDraft, saveDraft, clearDraft, getProgramme, bumpRirOffset } from '../utils/storage';
import { ZONE2_MODALITIES } from '../data/programme';
import { bestEstimated1RM } from '../utils/oneRM';
import { blockPercent, blockWeight, trainingWeek, deloadSets, rirAdjustment,
         doubleProgression, timeProgression, RIR_MAX } from '../utils/progression';
import { localDateStr } from '../utils/dates';
import { warmupSets } from '../utils/warmup';
import { parseTime, formatTime } from '../utils/time';

// Which columns the set logger shows. Exercises without a `track` field get the
// original weight + reps pair, so every pre-existing exercise is unchanged.
const DEFAULT_TRACK = ['weight', 'reps'];

const FIELDS = {
  weight:   { label: 'kg',   placeholder: 'kg',    inputType: 'number' },
  reps:     { label: 'reps', placeholder: 'reps',  inputType: 'number' },
  distance: { label: 'm',    placeholder: 'm',     inputType: 'number' },
  time:     { label: 'time', placeholder: 'mm:ss', inputType: 'text' },
  hr:       { label: 'bpm',  placeholder: 'bpm',   inputType: 'number' },
  modality: { label: 'on',   placeholder: 'on',    inputType: 'select', options: ZONE2_MODALITIES },
};

const trackOf = (exercise) => exercise.track ?? DEFAULT_TRACK;
const keyOf = (exercise) => exercise.id ?? exercise.name;

/**
 * Turn a saved log entry back into the in-progress shape, so a session you
 * already finished today reopens showing the weights and reps you actually
 * did. Logs store exercise names, so they are matched back by name.
 */
function logToExerciseSets(session, entry, isDeload) {
  const byName = new Map((entry.exercises ?? []).map((e) => [e.name, e.sets ?? []]));
  const out = {};
  for (const ex of session.exercises) {
    const sets = byName.get(ex.name) ?? [];
    if (!sets.length) continue;
    const setCount = isDeload ? deloadSets(ex.sets) : ex.sets;
    out[keyOf(ex)] = { name: ex.name, sets, complete: sets.length >= setCount };
  }
  return out;
}

/**
 * iOS-style back gesture: a touch that starts at the left screen edge and
 * swipes right triggers onBack. Edge-start + strongly-horizontal requirements
 * keep it from firing on normal scrolling or input interaction.
 */
function useSwipeBack(onBack) {
  const onBackRef = useRef(onBack);
  useEffect(() => { onBackRef.current = onBack; });

  useEffect(() => {
    let start = null;
    function onTouchStart(e) {
      const t = e.touches[0];
      start = t.clientX <= 40 ? { x: t.clientX, y: t.clientY } : null;
    }
    function onTouchEnd(e) {
      if (!start) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - start.x;
      const dy = Math.abs(t.clientY - start.y);
      start = null;
      if (dx > 70 && dy < 60) onBackRef.current();
    }
    window.addEventListener('touchstart', onTouchStart);
    window.addEventListener('touchend', onTouchEnd);
    return () => {
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchend', onTouchEnd);
    };
  }, []);
}

function WarmupChecklist({ items }) {
  const [done, setDone] = useState(() => items.map(() => false));
  const [collapsed, setCollapsed] = useState(false);
  const doneCount = done.filter(Boolean).length;

  return (
    <div className="exercise-card warmup-card">
      <button className="card-header" onClick={() => setCollapsed((c) => !c)}>
        <h3>Warm-up</h3>
        <span className="exercise-meta">{doneCount}/{items.length} {collapsed ? '▸' : '▾'}</span>
      </button>
      {!collapsed && items.map((item, i) => (
        <label key={item.name} className={`checklist-item ${done[i] ? 'checked' : ''}`}>
          <input
            type="checkbox"
            checked={done[i]}
            onChange={() => setDone((prev) => prev.map((v, j) => (j === i ? !v : v)))}
          />
          <span>
            {item.name}
            <span className="warmup-detail">{item.detail}</span>
          </span>
        </label>
      ))}
    </div>
  );
}

function calcWeight(exercise, oneRMs, isDeload, week, offset = 0) {
  if (exercise.loadType !== 'percent') return null;
  const rm = oneRMs[exercise.name];
  if (!rm) return null;
  return blockWeight(rm, exercise.percentRange, week, {
    increment: exercise.increment ?? 2.5,
    offset,
  });
}

function SetRow({ setNum, exercise, oneRMs, isDeload, week, prevSet, restored, offset, suggestion, onChange }) {
  const track = trackOf(exercise);
  const suggested = calcWeight(exercise, oneRMs, isDeload, week, offset);
  const [values, setValues] = useState(() => ({
    // A restored draft wins over everything: it is what you actually logged.
    // Otherwise prescribed percentage, then the double-progression target, then
    // what you lifted last time, then the prescribed starting load.
    weight: restored?.actualWeight ?? suggested ?? suggestion?.weight ?? prevSet?.actualWeight ?? exercise.defaults?.weight ?? '',
    reps: restored?.reps ?? suggestion?.reps ?? exercise.reps ?? '',
    distance: restored?.distanceM ?? exercise.defaults?.distance ?? '',
    time: restored?.timeSec ? formatTime(restored.timeSec)
      : (suggestion?.seconds ? formatTime(suggestion.seconds) : ''),
    hr: restored?.heartRate ?? '',
    modality: restored?.modality ?? exercise.defaults?.modality ?? '',
  }));
  const [done, setDone] = useState(!!restored);
  const [rir, setRir] = useState(restored?.rir ?? null);

  useEffect(() => {
    // Never overwrite a set that has already been logged and restored.
    if (suggested !== null && !restored) setValues((v) => ({ ...v, weight: suggested }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- restored is fixed for the life of the row
  }, [suggested]);

  function update(field, value) {
    setValues((v) => ({ ...v, [field]: value }));
  }

  function toggleDone() {
    if (done) {
      setDone(false);
      onChange(setNum, null);
      return;
    }
    setDone(true);
    // actualWeight and reps are always written, even for runs and erg pieces,
    // so existing readers (progress charts, 1RM estimation, deload) keep
    // working against the same set shape they always have.
    const entry = {
      setNumber: setNum,
      actualWeight: exercise.loadType === 'fixed'
        ? (exercise.fixedWeight ?? 0)
        : (parseFloat(values.weight) || 0),
      reps: parseInt(values.reps) || 0,
      completed: true,
    };
    if (track.includes('distance')) entry.distanceM = parseFloat(values.distance) || 0;
    if (track.includes('time')) entry.timeSec = parseTime(values.time);
    if (track.includes('hr') && values.hr !== '') entry.heartRate = parseInt(values.hr) || 0;
    if (track.includes('modality') && values.modality) entry.modality = values.modality;
    if (rir !== null) entry.rir = rir;
    onChange(setNum, entry);
  }

  // RIR is recorded after the set is ticked, so the row stays uncluttered while
  // you are lifting and the taps appear exactly when you can answer them.
  function pickRir(value) {
    const next = rir === value ? null : value;
    setRir(next);
    if (done) {
      const entry = { setNumber: setNum, actualWeight: parseFloat(values.weight) || 0,
        reps: parseInt(values.reps) || 0, completed: true };
      if (track.includes('distance')) entry.distanceM = parseFloat(values.distance) || 0;
      if (track.includes('time')) entry.timeSec = parseTime(values.time);
      if (track.includes('hr') && values.hr !== '') entry.heartRate = parseInt(values.hr) || 0;
      if (track.includes('modality') && values.modality) entry.modality = values.modality;
      if (next !== null) entry.rir = next;
      onChange(setNum, entry);
    }
  }

  return (
    <>
      <div className={`set-row ${done ? 'set-done' : ''}`}>
        <span className="set-num">{setNum}</span>
        {track.map((field) => (
          FIELDS[field].inputType === 'select' ? (
            <select
              key={field}
              className="set-input"
              value={values[field]}
              onChange={(e) => update(field, e.target.value)}
              disabled={done}
            >
              {FIELDS[field].options.map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
          ) : (
            <input
              key={field}
              type={FIELDS[field].inputType}
              className="set-input"
              placeholder={FIELDS[field].placeholder}
              value={values[field]}
              onChange={(e) => update(field, e.target.value)}
              disabled={done}
            />
          )
        ))}
        <button className={`btn-set-done ${done ? 'checked' : ''}`} onClick={toggleDone}>
          {done ? '✓' : 'Done'}
        </button>
      </div>
      {exercise.logRIR && done && (
        <div className="rir-row">
          <span className="rir-label">Reps left</span>
          {[0, 1, 2, 3, RIR_MAX].map((v) => (
            <button
              key={v}
              className={`rir-chip ${rir === v ? 'active' : ''} ${v === 0 ? 'rir-zero' : ''}`}
              onClick={() => pickRir(v)}
            >
              {v === RIR_MAX ? '4+' : v}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

function ExerciseCard({ exercise, oneRMs, isDeload, week, prevSets, restoredSets, programme, onSetsChange }) {
  // An accepted volume suggestion adds a working set to a main lift.
  const totalSets = exercise.sets + (programme?.extraSets?.[exercise.name] ?? 0);
  const setCount = isDeload ? deloadSets(totalSets) : totalSets;
  const offset = programme?.rirOffsets?.[exercise.name] ?? 0;

  // Lifts with no 1RM progress by filling the rep range first, then taking the
  // smallest step up — a flat +2.5 kg is over 10% on a dumbbell.
  const suggestion = (() => {
    if (exercise.progression === 'double') {
      return doubleProgression(prevSets, exercise.repRange, exercise.increment ?? 2.5);
    }
    if (exercise.progression === 'time') {
      return timeProgression(prevSets, exercise.timeRange, exercise.timeStep ?? 5);
    }
    return null;
  })();
  const track = trackOf(exercise);
  const [completedSets, setCompletedSets] = useState(
    () => Object.fromEntries((restoredSets ?? []).map((set, i) => [i + 1, set])),
  );
  const [collapsed, setCollapsed] = useState(() => (restoredSets ?? []).length === setCount);
  const isComplete = Object.keys(completedSets).length === setCount;

  function handleSetChange(setNum, data) {
    setCompletedSets((prev) => {
      const next = { ...prev };
      if (data) next[setNum] = data;
      else delete next[setNum];
      return next;
    });
  }

  // Report the ordered set list up to the parent. Partial lists are reported
  // too, so finishing a session early still logs the sets that were done.
  // Runs as an effect so back-to-back set ticks can't race each other.
  const exerciseKey = keyOf(exercise);
  useEffect(() => {
    const ordered = Array.from({ length: setCount }, (_, i) => completedSets[i + 1]).filter(Boolean);
    const full = ordered.length === setCount;
    // Auto-collapse a finished exercise to keep the screen tidy — but not while
    // a completed set is still waiting for its RIR tap, or ticking the last set
    // would hide the control before it could be answered.
    const awaitingRir = exercise.logRIR
      && ordered.some((s) => typeof s.rir !== 'number');
    if (full && !awaitingRir) setCollapsed(true);
    onSetsChange(exerciseKey, exercise.name, ordered, full);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- onSetsChange is recreated by the parent each render; including it would loop
  }, [completedSets, setCount, exerciseKey, exercise.name, exercise.logRIR]);

  const suggested = calcWeight(exercise, oneRMs, isDeload, week, offset);
  const pct = exercise.loadType === 'percent' ? blockPercent(exercise.percentRange, week) : null;
  const loadLabel = (() => {
    if (exercise.loadType === 'percent') {
      return suggested ? `${pct}% → ${suggested} kg` : `${pct}% 1RM — set your 1RM`;
    }
    if (exercise.loadType === 'bodyweight') return 'Bodyweight';
    if (exercise.loadType === 'added') return exercise.addedNote;
    if (exercise.loadType === 'fixed') return exercise.fixedLabel;
    return exercise.note ?? '';
  })();

  const rampLine = (() => {
    if (exercise.loadType !== 'percent' || !suggested) return null;
    const ramp = warmupSets(suggested);
    if (ramp.length === 0) return null;
    return ramp.map((s) => `${s.label === 'Bar' ? 'Bar' : `${s.weight} kg`} ×${s.reps}`).join(' · ');
  })();

  const prevHint = (() => {
    if (exercise.loadType === 'percent' || exercise.loadType === 'fixed' || !prevSets?.length) return null;
    if (track.includes('time')) {
      const times = prevSets.map((s) => s.timeSec).filter((t) => t > 0);
      if (times.length) {
        const shown = times.slice(0, 4).map(formatTime).join(', ');
        return `Last: ${shown}${times.length > 4 ? ' …' : ''}`;
      }
    }
    const weights = prevSets.map((s) => s.actualWeight).filter((w) => w > 0);
    if (!weights.length) return null;
    const min = Math.min(...weights);
    const max = Math.max(...weights);
    return min === max ? `Last: ${min} kg` : `Last: ${min}–${max} kg`;
  })();

  const restLabel = exercise.restSeconds > 0
    ? `${Math.floor(exercise.restSeconds / 60)}:${String(exercise.restSeconds % 60).padStart(2, '0')} rest`
    : null;

  const gridStyle = { gridTemplateColumns: `20px ${track.map(() => '1fr').join(' ')} 52px` };

  return (
    <div className="exercise-card">
      <button className="card-header" onClick={() => setCollapsed((c) => !c)}>
        <h3>{exercise.name}</h3>
        <span className="exercise-meta">
          {isComplete && <span className="card-check">✓ </span>}
          {setCount} × {exercise.repLabel} {collapsed ? '▸' : '▾'}
        </span>
      </button>
      {/* Hidden, not unmounted — SetRow keeps its ticked/typed state while collapsed */}
      <div className={`card-body${collapsed ? ' hidden' : ''}`}>
          <div className="exercise-info-row">
            <span className="load-label">{loadLabel}</span>
            {restLabel && <span className="rest-label">{restLabel}</span>}
          </div>
          {/* The programme's central rule, where the sets are actually logged. */}
          {exercise.cue && <span className="effort-cue">{exercise.cue}</span>}
          {offset !== 0 && (
            <span className="rir-offset-note">
              {offset > 0 ? '+' : '\u2212'}{Math.abs(offset)} kg from how recent sets felt
            </span>
          )}
          {suggestion?.advanced && (
            <span className="progress-note">Rep range filled last time \u2014 load stepped up, back to {exercise.repRange?.[0]} reps</span>
          )}
          {suggestion?.harderVariation && (
            <span className="progress-note">Holding {exercise.timeRange?.[1]} sec \u2014 move to a longer lever instead of adding time</span>
          )}
          {exercise.raceSpec && <span className="race-spec">Race: {exercise.raceSpec}</span>}
          {/* Skipped when the effort guidance is already the load label, which is
              the case for exercises whose only "load" is a pacing instruction. */}
          {exercise.effort && exercise.effort !== loadLabel && (
            <span className="effort-hint">{exercise.effort}</span>
          )}
          {rampLine && <span className="warmup-ramp">Warm-up: {rampLine}</span>}
          {prevHint && <span className="prev-weight-hint">{prevHint}</span>}
          <div className="sets-list" style={gridStyle}>
            <div className="set-header-row">
              <span className="set-num" />
              {track.map((field) => (
                <span key={field} className="set-col-label">{FIELDS[field].label}</span>
              ))}
              <span className="set-done-spacer" />
            </div>
            {Array.from({ length: setCount }, (_, i) => (
              <SetRow
                key={i}
                setNum={i + 1}
                exercise={exercise}
                oneRMs={oneRMs}
                isDeload={isDeload}
                week={week}
                prevSet={prevSets?.[i] ?? null}
                restored={restoredSets?.[i] ?? null}
                offset={offset}
                suggestion={suggestion}
                onChange={handleSetChange}
              />
            ))}
          </div>
      </div>
    </div>
  );
}

export default function SessionScreen({ user, sessionId, isDeload, onFinish, onBack }) {
  const session = getSessionById(sessionId);
  const [oneRMs, setOneRMs] = useState(() => get1RMs(user));
  const [programme] = useState(() => getProgramme(user));
  // key → { name, sets, complete }. Partial entries are kept so a session can
  // be finished early with whatever was actually done.
  // Three sources, in order: an in-progress draft, then a session already
  // finished today (reopened to review or correct), then a blank slate.
  const [{ draftSets, editing }] = useState(() => {
    const draft = getDraft(user, sessionId)?.exerciseSets;
    if (draft && Object.keys(draft).length) return { draftSets: draft, editing: null };
    const sess = getSessionById(sessionId);
    if (!sess) return { draftSets: {}, editing: null };
    const today = findTodaysLog(user, `${sess.day} — ${sess.name}`);
    if (!today) return { draftSets: {}, editing: null };
    return { draftSets: logToExerciseSets(sess, today.entry, isDeload), editing: today };
  });
  const [exerciseSets, setExerciseSets] = useState(draftSets);
  const restored = Object.keys(draftSets).length > 0;
  const [showFatigue, setShowFatigue] = useState(false);
  const [estimatedSummary, setEstimatedSummary] = useState({});
  const blockWeek = useMemo(() => trainingWeek(user), [user]);

  const prevExercises = useMemo(() => {
    if (!session) return {};
    const sessionName = `${session.day} — ${session.name}`;
    const lastLog = getLastSession(user, sessionName);
    if (!lastLog) return {};
    return Object.fromEntries(lastLog.exercises.map((e) => [e.name, e.sets]));
  }, [user, session]);

  function handleSetsChange(key, name, sets, complete) {
    setExerciseSets((prev) => {
      const next = { ...prev };
      if (sets.length) next[key] = { name, sets, complete };
      else delete next[key];
      // Written on every tick, so a reload, a phone call, or backing out of the
      // screen can no longer cost you the session.
      if (Object.keys(next).length) saveDraft(user, sessionId, next);
      else clearDraft(user);
      return next;
    });
  }

  /**
   * Write the session to the log.
   *
   * This is the moment the work is saved — the fatigue rating that follows only
   * patches it. Previously nothing was written until a rating was tapped, so
   * walking away from the fatigue screen discarded the whole session.
   *
   * 1RM updates happen here rather than as sets complete, so un-ticking a set
   * to fix a typo can never leave a wrong estimate behind. Only fully completed
   * exercises count toward an estimate.
   */
  function startFinish() {
    const summary = {};
    const updated = { ...oneRMs };
    for (const { name, sets, complete } of Object.values(exerciseSets)) {
      if (!complete || !TRACKED_LIFTS.includes(name)) continue;
      const est = bestEstimated1RM(sets.map((s) => ({ weight: s.actualWeight, reps: s.reps })));
      if (est && est > (updated[name] ?? 0)) {
        set1RM(user, name, est);
        updated[name] = est;
        summary[name] = est;
      }
    }

    // Move the per-lift load correction from how the sets actually felt.
    //
    // Deliberately separate from the 1RM above: Epley estimates drift,
    // especially off higher-rep sets, so the stored 1RM keeps its own rule
    // (higher only) while RIR corrects the prescription on top of it. Sets with
    // no RIR return 0, which is what leaves old history alone.
    if (!isDeload) {
      for (const ex of session.exercises) {
        // Only percent-loaded lifts read an offset. A double-progression lift
        // answers the same signal with its reps, so storing kg against it would
        // be a correction that nothing applies.
        if (!ex.logRIR || ex.loadType !== 'percent') continue;
        const logged = exerciseSets[keyOf(ex)];
        if (!logged?.complete) continue;
        const delta = rirAdjustment(logged.sets, ex.increment ?? 2.5);
        if (delta !== 0) bumpRirOffset(user, ex.name, delta);
      }
    }

    const block = getBlock(user);
    const entry = {
      user,
      date: localDateStr(),
      session: `${session.day} — ${session.name}`,
      // Correcting a session keeps the rating you already gave it.
      fatigueRating: editing?.entry.fatigueRating ?? null,
      blockWeek,
      isDeload,
      exercises: session.exercises.map((e) => ({
        name: e.name,
        estimatedOneRM: summary[e.name] ?? editing?.entry.exercises?.find((x) => x.name === e.name)?.estimatedOneRM ?? null,
        sets: (exerciseSets[keyOf(e)]?.sets ?? []).map((set, i) => ({ ...set, setNumber: i + 1 })),
      })),
    };

    // Reopening a session already logged today corrects that entry rather than
    // writing a second one for the same workout — and the block counter must
    // not advance twice for one session.
    const written = editing ? replaceLog(user, editing.index, entry) : addLog(user, entry);
    if (!written) {
      alert('Could not save your session — storage may be full. Please free up space and try again.');
      return;
    }

    if (!editing) {
      if (isDeload) {
        setBlock(user, { week: 1, startDate: localDateStr(), lastDeloadDate: localDateStr() });
      } else {
        setBlock(user, { ...block, week: block.week + 1 });
      }
    }
    clearDraft(user);

    setOneRMs(updated);
    setEstimatedSummary(summary);
    setShowFatigue(true);
  }

  const allDone = !!session && session.exercises.every((e) => exerciseSets[keyOf(e)]?.complete);
  // Counts exercises with any sets logged, not just fully completed ones — a
  // half-finished run block still gets written to the log.
  const loggedCount = Object.keys(exerciseSets).length;

  function handleBack() {
    // Progress is already saved as a draft, so backing out is no longer
    // destructive — it just leaves the session to be picked up again.
    onBack();
  }

  function discardDraft() {
    if (!window.confirm('Discard this session? The sets you have logged will be deleted.')) return;
    clearDraft(user);
    onBack();
  }

  useSwipeBack(handleBack);

  function handleFatigue(rating) {
    // Patch the entry as it stands. Writing back the copy captured at mount
    // would undo the corrections startFinish has just saved.
    if (editing) patchLog(user, editing.index, { fatigueRating: rating });
    else updateLastLog(user, { fatigueRating: rating });
    onFinish();
  }

  if (!session) {
    return (
      <div className="session-screen">
        <div className="session-header">
          <button className="btn-back" onClick={onBack}>←</button>
          <div><h2>Session not found</h2></div>
        </div>
      </div>
    );
  }

  if (showFatigue) {
    return (
      <div className="fatigue-screen">
        <h2>Session done!</h2>
        {Object.keys(estimatedSummary).length > 0 && (
          <div className="orm-summary">
            <h3>1RM updates</h3>
            {Object.entries(estimatedSummary).map(([lift, val]) => (
              <div key={lift} className="orm-row">
                <span>{lift}</span>
                <span>{val.toFixed(1)} kg</span>
              </div>
            ))}
          </div>
        )}
        <p className="fatigue-saved">{editing ? 'Session updated ✓' : 'Session saved ✓'}</p>
        <h3>How did it feel?</h3>
        <div className="fatigue-scale">
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} className="fatigue-btn" onClick={() => handleFatigue(n)}>
              {['😴', '🙂', '💪', '😤', '🥵'][n - 1]}
              <span>{n}</span>
            </button>
          ))}
        </div>
        <button className="btn-secondary fatigue-skip" onClick={() => onFinish()}>Skip</button>
      </div>
    );
  }

  return (
    <div className="session-screen">
      <div className="session-header">
        <button className="btn-back" onClick={handleBack}>←</button>
        <div>
          <h2>{session.name}</h2>
          {isDeload && <span className="deload-badge">Deload</span>}
        </div>
      </div>
      <p className="session-note">{session.note}</p>

      <div className="exercises">
        {session.warmup?.length > 0 && <WarmupChecklist items={session.warmup} />}
        {session.exercises.map((ex) => (
          <ExerciseCard
            key={keyOf(ex)}
            exercise={ex}
            oneRMs={oneRMs}
            isDeload={isDeload}
            week={blockWeek}
            prevSets={prevExercises[ex.name] ?? null}
            restoredSets={draftSets[keyOf(ex)]?.sets ?? null}
            programme={programme}
            onSetsChange={handleSetsChange}
          />
        ))}
      </div>

      {restored && loggedCount > 0 && (
        <p className="draft-restored">
          {editing
            ? `Logged earlier today — showing what you did. Change anything and finish again to update it.`
            : `Picked up where you left off — ${loggedCount} of ${session.exercises.length} exercises already logged.`}
          {!editing && <button className="link-btn" onClick={discardDraft}>Start over</button>}
        </p>
      )}

      <div className="finish-bar">
        <button
          className={`btn-primary finish-btn ${allDone ? '' : 'partial'}`}
          onClick={startFinish}
          disabled={loggedCount === 0}
        >
          {loggedCount === 0
            ? 'Tick a set to begin'
            : editing
              ? 'Update session'
              : allDone
                ? 'Finish session'
                : `Finish — ${loggedCount} of ${session.exercises.length} logged`}
        </button>
        <span className="finish-hint">
          {loggedCount === 0
            ? 'Nothing logged yet'
            : editing
              ? 'Already saved — finishing again replaces it'
              : 'Progress is saved as you go'}
        </span>
      </div>
    </div>
  );
}
