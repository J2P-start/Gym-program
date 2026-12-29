import { SESSIONS } from './workout';
import { HYROX_SESSIONS } from './hyrox';
import { PROGRAMME_SESSIONS } from './programme';

// Every session the app has ever scheduled, keyed by id.
//
// Only PROGRAMME_SESSIONS are on the current weekly plan. The Hyrox sessions
// and the original BJJ strength sessions stay in the registry so that logged
// history still resolves to a real session — the Progress tab and the
// same-day resume both look sessions up by id.
const REGISTRY = {
  ...HYROX_SESSIONS,
  ...Object.fromEntries(SESSIONS.map((s) => [s.id, s])),
  ...PROGRAMME_SESSIONS,
};

export function getSessionById(id) {
  return REGISTRY[id] ?? null;
}

export function allSessions() {
  return Object.values(REGISTRY);
}
