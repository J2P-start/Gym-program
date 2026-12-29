import { useState, useMemo, useRef } from 'react';
import { TRACKED_LIFTS } from '../data/workout';
import { ZONE2_MODALITIES } from '../data/programme';
import { get1RMs, setAll1RMs, getBlock, setBlock, getLogs, renameUser, getUsers,
         getProgramme, setProgramme } from '../utils/storage';
import { downloadBackup, parseBackup, summariseBackup, restoreBackup } from '../utils/backup';
import { epley, bestEstimated1RM } from '../utils/oneRM';
import { trainingWeek } from '../utils/progression';
import { localDateStr } from '../utils/dates';

/** What a backup holds, per profile — shown before export and before restore. */
function BackupSummary({ summary }) {
  if (!summary) return null;
  return (
    <div className="backup-summary">
      {summary.profiles.length === 0 && <p className="settings-hint">No profile data found.</p>}
      {summary.profiles.map((p) => (
        <div key={p.name} className="backup-profile">
          <div className="backup-profile-head">
            <strong>{p.name}</strong>
            {p.name === summary.activeProfile
              ? <span className="backup-tag">active</span>
              : <span className="backup-tag backup-tag-dim">not shown in app</span>}
          </div>
          <div className="backup-stats">
            <span>{p.sessions} session{p.sessions === 1 ? '' : 's'}</span>
            <span>{p.oneRMs} 1RM{p.oneRMs === 1 ? '' : 's'}</span>
            {p.firstDate && <span>{p.firstDate} → {p.lastDate}</span>}
            {p.hasDraft && <span>draft in progress</span>}
          </div>
          {p.oneRMs > 0 && (
            <div className="backup-lifts">
              {Object.entries(p.lifts).map(([lift, kg]) => (
                <div key={lift} className="backup-lift"><span>{lift}</span><span>{kg} kg</span></div>
              ))}
            </div>
          )}
        </div>
      ))}
      <p className="settings-hint">{summary.keyCount} storage keys in total.</p>
    </div>
  );
}

function RMDelta({ baseline, current }) {
  if (!baseline || !current) return null;
  const diff = Math.round((current - baseline) * 10) / 10;
  if (diff === 0) return <div className="rm-delta">— no change since first session</div>;
  const pct = ((diff / baseline) * 100).toFixed(1);
  const sign = diff > 0 ? '+' : '';
  return (
    <div className={`rm-delta ${diff > 0 ? 'up' : 'down'}`}>
      {diff > 0 ? '▲' : '▼'} {sign}{diff.toFixed(1)} kg ({sign}{pct}%) since first session
    </div>
  );
}

export default function Settings({ user, onUserChange }) {
  const [oneRMs, setOneRMs] = useState(() => get1RMs(user));
  const [repMaxInputs, setRepMaxInputs] = useState({});
  const [newName, setNewName] = useState(user);
  const [saved, setSaved] = useState(false);
  const [programme, setProgState] = useState(() => getProgramme(user));

  // Backup state: `pending` holds a parsed file awaiting confirmation, so a
  // restore is never one tap — you see what is in the file before it lands.
  const fileRef = useRef(null);
  const [exported, setExported] = useState(null);
  const [pending, setPending] = useState(null);
  const [backupError, setBackupError] = useState(null);
  const [restored, setRestored] = useState(null);

  function handleExport() {
    setBackupError(null);
    try {
      const backup = downloadBackup();
      setExported(summariseBackup(backup));
    } catch {
      setBackupError('Could not build the export.');
    }
  }

  async function handleFile(e) {
    const file = e.target.files?.[0];
    e.target.value = '';           // so picking the same file twice still fires
    if (!file) return;
    setBackupError(null);
    setRestored(null);
    try {
      const result = parseBackup(await file.text());
      if (!result.ok) { setBackupError(result.error); setPending(null); return; }
      setPending({ backup: result.backup, summary: summariseBackup(result.backup) });
    } catch {
      setBackupError('Could not read that file.');
      setPending(null);
    }
  }

  function confirmRestore() {
    const result = restoreBackup(pending.backup);
    setPending(null);
    if (!result.ok) { setBackupError(result.error); return; }
    setRestored(result.written.length);
  }

  const blockWeek = trainingWeek(user);

  function updateProgramme(patch) {
    setProgState(setProgramme(user, patch));
  }

  // Baseline 1RM per lift, estimated from the raw sets of the earliest session
  // that logged the lift. (The stored estimatedOneRM field can't be used here:
  // it's only written when a session sets a new PR, so it would measure
  // progress from the first PR instead of the first session.)
  const baselines = useMemo(() => {
    const logs = getLogs(user)
      .filter((l) => !l.isDeload)
      .sort((a, b) => a.date.localeCompare(b.date));
    const map = {};
    for (const log of logs) {
      for (const e of log.exercises ?? []) {
        if (map[e.name] !== undefined || !e.sets?.length) continue;
        const est = bestEstimated1RM(e.sets.map((s) => ({ weight: s.actualWeight, reps: s.reps })));
        if (est != null) map[e.name] = est;
      }
    }
    return map;
  }, [user]);

  function handleRMChange(lift, val) {
    const parsed = parseFloat(val);
    const next = { ...oneRMs };
    if (val === '' || isNaN(parsed)) {
      delete next[lift];
    } else {
      next[lift] = parsed;
    }
    setOneRMs(next);
  }

  function handleRepMaxChange(lift, field, val) {
    setRepMaxInputs((prev) => ({ ...prev, [lift]: { ...(prev[lift] ?? {}), [field]: val } }));
  }

  function calcFromRepMax(lift) {
    const { weight, reps } = repMaxInputs[lift] ?? {};
    if (!weight || !reps) return;
    const est = epley(parseFloat(weight), parseInt(reps));
    handleRMChange(lift, Math.round(est * 10) / 10);
  }

  function saveRMs() {
    setAll1RMs(user, oneRMs);
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  }

  function saveName() {
    if (!newName.trim() || newName.trim() === user) return;
    const users = getUsers();
    if (users.includes(newName.trim())) { alert('Name already in use'); return; }
    renameUser(user, newName.trim());
    onUserChange(newName.trim());
  }

  function resetBlock() {
    if (!window.confirm('Reset block counter to week 1?')) return;
    setBlock(user, { ...getBlock(user), week: 1, startDate: localDateStr() });
    alert('Block reset to week 1');
  }

  return (
    <div className="settings-screen">
      <h2>Settings</h2>

      <section className="settings-section">
        <h3>Your data</h3>
        <p className="settings-hint">
          Everything this app knows lives in this browser only — clearing site data
          or switching device loses it. Export writes every profile, session, 1RM and
          setting to a dated file you keep; Import puts it all back.
        </p>

        <div className="backup-actions">
          <button className="btn-primary" onClick={handleExport}>Export data</button>
          <button className="btn-secondary" onClick={() => fileRef.current?.click()}>Import data</button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            onChange={handleFile}
            style={{ display: 'none' }}
          />
        </div>

        {backupError && <p className="backup-error">{backupError}</p>}

        {restored !== null && (
          <p className="backup-ok">
            Restored {restored} storage {restored === 1 ? 'key' : 'keys'}. Reload the app to see it.
          </p>
        )}

        {exported && (
          <>
            <p className="backup-ok">Exported. Keep this file somewhere safe.</p>
            <BackupSummary summary={exported} />
          </>
        )}

        {pending && (
          <div className="backup-confirm">
            <strong>Restore this backup?</strong>
            <p className="settings-hint">
              Taken {pending.summary.exportedAt?.slice(0, 10) ?? 'unknown date'}. This overwrites the
              {' '}{pending.summary.keyCount} {pending.summary.keyCount === 1 ? 'key' : 'keys'} below with the
              file's version. Anything not in the file is left alone.
            </p>
            <BackupSummary summary={pending.summary} />
            <div className="backup-actions">
              <button className="btn-primary" onClick={confirmRestore}>Restore</button>
              <button className="btn-secondary" onClick={() => setPending(null)}>Cancel</button>
            </div>
          </div>
        )}
      </section>

      <section className="settings-section">
        <h3>1RM values</h3>
        <p className="settings-hint">Edit directly or calculate from a recent rep max.</p>
        {TRACKED_LIFTS.map((lift) => (
          <div key={lift} className="rm-row">
            <label>{lift}</label>
            <input
              type="number"
              className="rm-input"
              placeholder="kg"
              value={oneRMs[lift] ?? ''}
              onChange={(e) => handleRMChange(lift, e.target.value)}
            />
            <span className="rm-unit">kg</span>
            <div className="rep-max-row">
              <input
                type="number"
                className="rm-input small"
                placeholder="weight"
                value={repMaxInputs[lift]?.weight ?? ''}
                onChange={(e) => handleRepMaxChange(lift, 'weight', e.target.value)}
              />
              <span>×</span>
              <input
                type="number"
                className="rm-input small"
                placeholder="reps"
                value={repMaxInputs[lift]?.reps ?? ''}
                onChange={(e) => handleRepMaxChange(lift, 'reps', e.target.value)}
              />
              <button className="btn-calc" onClick={() => calcFromRepMax(lift)}>Calc</button>
            </div>
            <RMDelta baseline={baselines[lift]} current={oneRMs[lift]} />
          </div>
        ))}
        <button className="btn-primary" onClick={saveRMs}>{saved ? 'Saved ✓' : 'Save 1RMs'}</button>
      </section>

      <section className="settings-section">
        <h3>Programme</h3>
        <p className="settings-hint">
          Two strength sessions, one easy aerobic session, BJJ three times a week and
          Sunday for recovery.
        </p>

        <label className="settings-toggle">
          <input
            type="checkbox"
            checked={programme.swapStrengthDays}
            onChange={(e) => updateProgramme({ swapStrengthDays: e.target.checked })}
          />
          <span>
            <strong>Squat day on Monday</strong>
            <span className="settings-hint">
              Strength B holds the back squat, and by default it lands on Friday — the day
              before Saturday BJJ. Turn this on to swap the two, putting the heavier
              lower-body work after Sunday&rsquo;s recovery instead.
            </span>
          </span>
        </label>

        <label className="settings-field">
          <span>Zone 2 default</span>
          <select
            className="name-input"
            value={programme.zone2Modality}
            onChange={(e) => updateProgramme({ zone2Modality: e.target.value })}
          >
            {ZONE2_MODALITIES.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </label>
        <p className="settings-hint">
          The bike asks least of knees and ankles, which already take a beating on the
          mats, and it is the easiest to keep genuinely easy. You can change the modality
          on the day either way.
        </p>

        {Object.keys(programme.extraSets ?? {}).length > 0 && (
          <div className="plan-status">
            {Object.entries(programme.extraSets).map(([lift, extra]) => (
              <div className="plan-status-row" key={lift}>
                <span>{lift}</span>
                <strong>+{extra} set</strong>
              </div>
            ))}
            <button className="btn-dismiss" onClick={() => updateProgramme({ extraSets: {} })}>
              Back to 3 sets
            </button>
          </div>
        )}

        {Object.keys(programme.rirOffsets ?? {}).length > 0 && (
          <>
            <h4 className="settings-subhead">Load corrections</h4>
            <p className="settings-hint">
              Adjustments built up from how your sets have actually felt. These sit on top
              of the percentage, never inside your 1RM.
            </p>
            <div className="plan-status">
              {Object.entries(programme.rirOffsets)
                .filter(([, kg]) => kg !== 0)
                .map(([lift, kg]) => (
                  <div className="plan-status-row" key={lift}>
                    <span>{lift}</span>
                    <strong>{kg > 0 ? '+' : '\u2212'}{Math.abs(kg)} kg</strong>
                  </div>
                ))}
              <button className="btn-dismiss" onClick={() => updateProgramme({ rirOffsets: {} })}>
                Reset corrections
              </button>
            </div>
          </>
        )}
      </section>

      <section className="settings-section">
        <h3>How this works</h3>

        <h4 className="settings-subhead">Effort</h4>
        <p className="settings-hint">
          Every working set stops 1&ndash;3 reps short of failure. The percentages are set
          so that holds: 75&ndash;80% for sets of 4&ndash;5, 68&ndash;73% for 6&ndash;8,
          63&ndash;68% for 8&ndash;10. Higher numbers would mean grinding every set, which
          costs you more on the mats than it buys in the gym.
        </p>

        <h4 className="settings-subhead">Reps in reserve</h4>
        <p className="settings-hint">
          After each set you can tap how many reps you had left. If every set of a lift
          ends at 3 or more, the next session adds one increment; if any set hits 0, it
          takes one off. Otherwise it holds. This corrects for the fact that estimated
          1RMs drift, especially when they come from higher-rep sets. The correction sits
          beside your 1RM rather than changing it, and sets logged without an RIR move
          nothing.
        </p>

        <h4 className="settings-subhead">Lifts without a 1RM</h4>
        <p className="settings-hint">
          Rows, split squats, hamstring curls, neck work and weighted pull-ups use double
          progression: build reps to the top of the range on every set, then add the
          smallest increment &mdash; 1.25 kg upper body, 2.5 kg lower &mdash; and drop back
          to the bottom of the range. A flat 2.5 kg jump is over 10% on a dumbbell, which
          buys a stall rather than progress. The Copenhagen plank adds 5 seconds a side up
          to 30, then moves to a longer lever.
        </p>

        <h4 className="settings-subhead">Easier weeks</h4>
        <p className="settings-hint">
          Fatigue comes first and the calendar second. A lighter week is prompted when you
          rate two of three recent sessions at 4 or 5, when a tracked lift&rsquo;s estimate
          declines three sessions running, or when a main lift hits 0 reps in reserve twice
          in a row. Only if none of those has fired does the clock speak at all, and then
          only after eight weeks, as a suggestion. An easier week is the same weights for
          half the sets &mdash; the load is what maintains strength, the volume is what
          costs you.
        </p>

        <h4 className="settings-subhead">Adding volume</h4>
        <p className="settings-hint">
          After eight weeks with no easier week needed and an average of 2 or more reps in
          reserve, the app offers a fourth set on the trap bar deadlift and back squat.
          It is always an offer, never automatic.
        </p>

        <h4 className="settings-subhead">Explosive work</h4>
        <p className="settings-hint">
          Strength A opens with box jumps or med ball throws, 3&times;3 with full rest.
          These are logged but carry no 1RM and no progression rule: rate of force
          development is trained by intent, not by creeping load.
        </p>
      </section>

      <section className="settings-section">
        <h3>Name</h3>
        <div className="name-edit-row">
          <input
            className="name-input"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
          />
          <button className="btn-primary" onClick={saveName} disabled={!newName.trim() || newName.trim() === user}>
            Save
          </button>
        </div>
      </section>

      <section className="settings-section">
        <h3>Block</h3>
        <p>Current block week: <strong>{blockWeek}</strong></p>
        <button className="btn-secondary" onClick={resetBlock}>Reset block to week 1</button>
      </section>

    </div>
  );
}
