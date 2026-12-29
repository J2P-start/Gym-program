import { useState, useEffect } from 'react';
import ProfileSelector from './components/ProfileSelector';
import { getUsers } from './utils/storage';
import { migrate } from './utils/migrate';
import Home from './components/Home';
import SessionScreen from './components/SessionScreen';
import Progress from './components/Progress';
import Settings from './components/Settings';
import Recovery from './components/Recovery';

export default function App() {
  const [user, setUser] = useState(() => getUsers()[0] ?? null);
  const [tab, setTab] = useState('home');
  const [session, setSession] = useState(null); // { id, isDeload }
  const [deloadDismissed, setDeloadDismissed] = useState(false);
  const [lastFinished, setLastFinished] = useState(0);
  const [recoveryChecked, setRecoveryChecked] = useState({});

  // Additive migrations, once per load. Steps are idempotent and swallow their
  // own failures, so a malformed key can never stop the app from opening — a
  // user with broken data still gets an app they can export from.
  useEffect(() => {
    if (user) migrate(user);
  }, [user]);

  if (!user) {
    return <ProfileSelector onSelect={(name) => { setUser(name); setTab('home'); }} />;
  }

  if (session) {
    return (
      <SessionScreen
        user={user}
        sessionId={session.id}
        isDeload={session.isDeload}
        onBack={() => setSession(null)}
        onFinish={() => { setSession(null); setTab('home'); setLastFinished(Date.now()); }}
      />
    );
  }

  return (
    <div className="app">
      <main className="main-content">
        {tab === 'home' && (
          <Home
            user={user}
            deloadDismissed={deloadDismissed}
            lastFinished={lastFinished}
            onDismissDeload={() => setDeloadDismissed(true)}
            onStartSession={(id, isDeload = false) => setSession({ id, isDeload })}
          />
        )}
        {tab === 'progress' && <Progress user={user} />}
        {tab === 'recovery' && (
          <Recovery
            checked={recoveryChecked}
            onToggle={(key) => setRecoveryChecked((p) => ({ ...p, [key]: !p[key] }))}
          />
        )}
        {tab === 'settings' && (
          <Settings
            user={user}
            onUserChange={(name) => setUser(name)}
          />
        )}
      </main>

      <nav className="bottom-nav">
        {[
          { key: 'home',     label: 'Home',     icon: '🏠' },
          { key: 'progress', label: 'Progress', icon: '📈' },
          { key: 'recovery', label: 'Recovery', icon: '🛁' },
          { key: 'settings', label: 'Settings', icon: '⚙️' },
        ].map(({ key, label, icon }) => (
          <button
            key={key}
            className={`nav-btn ${tab === key ? 'active' : ''}`}
            onClick={() => setTab(key)}
          >
            <span className="nav-icon">{icon}</span>
            <span className="nav-label">{label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
