import { useState, useMemo, useRef } from 'react';
import { TRACKED_LIFTS } from '../data/workout';
import { TOTAL_WEEKS } from '../data/hyrox';
import { get1RMs, setAll1RMs, getBlock, setBlock, getLogs, renameUser, getUsers, getHyrox, setHyrox } from '../utils/storage';
import { downloadBackup, parseBackup, summariseBackup, restoreBackup } from '../utils/backup';
import { epley, bestEstimated1RM } from '../utils/oneRM';
import { trainingWeek } from '../utils/progression';
import { localDateStr } from '../utils/dates';
import { planPosition, phaseForWeek, daysUntilRace, planStartFor } from '../utils/hyroxPhase';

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
  const [hyrox, setHyroxState] = useState(() => getHyrox(user));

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
  const derived = planPosition({ ...hyrox, weekOverride: null }, { runInWeek: blockWeek });
  const pos = planPosition(hyrox, { runInWeek: blockWeek });
  const activePhase = phaseForWeek(pos.templateWeek);
  const toRace = daysUntilRace(hyrox);
  const planStart = planStartFor(hyrox);
  const startLabel = planStart
    ? planStart.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
    : 'Set a race date';

  function updateHyrox(patch) {
    setHyroxState((prev) => ({ ...prev, ...patch }));
    setHyrox(user, patch);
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
        <h3>Hyrox plan</h3>
        <p className="settings-hint">
          17 weeks across Base, Build, Peak and Taper. Set your race date and the plan
          positions itself against it — week 17 is race week, so week 1 starts sixteen
          weeks before it. Training earlier than that puts you in a run-in of Base
          weeks, which count toward your block and feed straight into week 1.
        </p>

        <div className="plan-status">
          <div className="plan-status-row">
            <span>Current week</span>
            <strong>
              {pos.isRunIn
                ? `Run-in week ${pos.runInWeek} — ${activePhase.name}`
                : `Week ${pos.week} — ${activePhase.name}`}
            </strong>
          </div>
          {pos.isRunIn && (
            <div className="plan-status-row">
              <span>Plan starts in</span>
              <strong>{pos.weeksToStart} {pos.weeksToStart === 1 ? 'week' : 'weeks'}</strong>
            </div>
          )}
          {toRace !== null && (
            <div className="plan-status-row">
              <span>Race day</span>
              <strong>{toRace >= 0 ? `${toRace} days away` : 'Been and gone'}</strong>
            </div>
          )}
          <div className="plan-status-row">
            <span>Week 1 starts</span>
            <strong>{startLabel}</strong>
          </div>
        </div>

        <label className="settings-field">
          <span>Race date</span>
          <input
            type="date"
            className="name-input"
            value={hyrox.raceDate}
            onChange={(e) => updateHyrox({ raceDate: e.target.value })}
          />
        </label>

        <label className="settings-field">
          <span>Which week am I on?</span>
          <select
            className="name-input"
            value={hyrox.weekOverride ?? ''}
            onChange={(e) => updateHyrox({ weekOverride: e.target.value ? Number(e.target.value) : null })}
          >
            <option value="">
              {derived.isRunIn
                ? `Follow the calendar (run-in week ${derived.runInWeek})`
                : `Follow the calendar (week ${derived.week})`}
            </option>
            {Array.from({ length: TOTAL_WEEKS }, (_, i) => i + 1).map((w) => (
              <option key={w} value={w}>Week {w} — {phaseForWeek(w).name}</option>
            ))}
          </select>
        </label>
        <p className="settings-hint">
          Set this if life has shifted the plan and the calendar no longer matches where you actually are.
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
