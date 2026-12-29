// The active training programme: two strength days, one easy aerobic day, BJJ
// three times a week, Sunday recovery.
//
// Exercise names here are deliberately identical to the ones already in
// workout.js wherever the lift already exists — logs and 1RMs are keyed by
// name, so `Barbell bench press` and `Chest-supported DB row` keep their
// spelling even though the programme was written as "bench press" and
// "chest-supported row". Renaming them would orphan the history.
//
// Fields beyond the original exercise shape (all optional, absent = old
// behaviour):
//
//   repRange    — [min, max] for double progression
//   increment   — smallest load step in kg (2.5 lower body, 1.25 upper)
//   progression — 'percent' | 'double' | 'time' | 'none'
//   logRIR      — show the reps-in-reserve tap row on each completed set
//   cue         — the effort instruction shown on the card

import { EFFORT_CUE } from './cues';

/* ------------------------------------------------------------------ */
/* Load prescription                                                    */
/*                                                                      */
/* Percentages are set so three sets at the top of the rep range still   */
/* leave 1–3 reps in reserve. The earlier targets (80–85% for 4–5) were  */
/* roughly a 5RM and contradicted the RIR rule — they would have meant   */
/* training to failure on every set.                                     */
/* ------------------------------------------------------------------ */
export const PERCENT_FOR_REPS = {
  '4-5':  [75, 80],
  '6-8':  [68, 73],
  '8-10': [63, 68],
};

export const UPPER_INCREMENT = 1.25;
export const LOWER_INCREMENT = 2.5;

/** Main lifts eligible for the "add a fourth set" volume suggestion. */
export const VOLUME_BUMP_LIFTS = ['Trap bar deadlift', 'Back squat'];

const STRENGTH_A = {
  id: 'prog-strength-a',
  day: 'Monday',
  name: 'Strength A',
  duration: '45–50 min',
  kind: 'strength',
  note: 'The heavier of the two days, taken after Sunday\'s recovery. Every working set finishes 1–3 reps short of failure — the mat is the priority, not the bar.',
  warmup: [
    { name: 'Easy bike or row', detail: '3–4 min, conversational' },
    { name: 'Leg swings', detail: '10 front-to-back + 10 side-to-side each leg' },
    { name: 'Hip 90/90 switches', detail: '5 each side' },
    { name: 'Band pull-aparts', detail: '15 — shoulders ready to press' },
    { name: 'Scap push-ups', detail: '10' },
  ],
  exercises: [
    // Explosive work first, while the nervous system is fresh. Logged only —
    // no 1RM and no progression rule, because rate of force development is
    // trained by intent and quality, not by creeping load.
    {
      name: 'Box jump', sets: 3, reps: 3, repLabel: '3',
      loadType: 'bodyweight', progression: 'none', restSeconds: 120,
      effort: 'Full rest between sets. Med ball throw works just as well — swap freely.',
      cue: EFFORT_CUE.explosive,
    },
    {
      name: 'Trap bar deadlift', sets: 3, reps: 5, repLabel: '4–5', repRange: [4, 5],
      loadType: 'percent', percentRange: PERCENT_FOR_REPS['4-5'], progression: 'percent',
      increment: LOWER_INCREMENT, isLower: true, restSeconds: 180, logRIR: true,
      cue: EFFORT_CUE.rir,
    },
    {
      name: 'Barbell bench press', sets: 3, reps: 8, repLabel: '6–8', repRange: [6, 8],
      loadType: 'percent', percentRange: PERCENT_FOR_REPS['6-8'], progression: 'percent',
      increment: UPPER_INCREMENT, isLower: false, restSeconds: 150, logRIR: true,
      effort: 'Dumbbell press is a fine substitute — log it here either way.',
      cue: EFFORT_CUE.rir,
    },
    {
      name: 'Chest-supported DB row', sets: 3, reps: 10, repLabel: '8–10', repRange: [8, 10],
      loadType: 'note', note: 'Build to 10 on every set, then add 1.25 kg',
      progression: 'double', increment: UPPER_INCREMENT, restSeconds: 90, logRIR: true,
      cue: EFFORT_CUE.rir,
    },
    {
      name: 'Split squat', sets: 2, reps: 8, repLabel: '8 each side', repRange: [8, 8],
      loadType: 'note', note: 'Build to 8 clean reps each side, then add 2.5 kg',
      progression: 'double', increment: LOWER_INCREMENT, isLower: true, restSeconds: 90, logRIR: true,
      cue: EFFORT_CUE.rir,
    },
    {
      name: 'Neck work', sets: 2, reps: 15, repLabel: '15', repRange: [15, 15],
      loadType: 'note', note: 'Add load only when 15 is genuinely easy',
      progression: 'double', increment: UPPER_INCREMENT, restSeconds: 60,
      effort: 'Flexion, extension and both sides, slow throughout.',
      cue: EFFORT_CUE.neck,
    },
  ],
};

const STRENGTH_B = {
  id: 'prog-strength-b',
  day: 'Friday',
  name: 'Strength B',
  duration: '35–40 min',
  kind: 'strength',
  note: 'Deliberately shorter, because Saturday is BJJ. If your legs still feel heavy on the mats, swap this with Strength A in Settings so the squat lands on Monday instead.',
  warmup: [
    { name: 'Easy bike', detail: '3 min' },
    { name: 'Bodyweight squats', detail: '10 slow, full depth' },
    { name: 'Glute bridges', detail: '15' },
    { name: 'Band pull-aparts', detail: '15' },
    { name: 'Dead hang', detail: '20–30 sec — open the lats before pulling' },
  ],
  exercises: [
    {
      name: 'Back squat', sets: 3, reps: 5, repLabel: '5', repRange: [5, 5],
      loadType: 'percent', percentRange: PERCENT_FOR_REPS['4-5'], progression: 'percent',
      increment: LOWER_INCREMENT, isLower: true, restSeconds: 180, logRIR: true,
      cue: EFFORT_CUE.rir,
    },
    {
      name: 'Weighted pull-ups', sets: 3, reps: 6, repLabel: '5–6', repRange: [5, 6],
      loadType: 'added', addedNote: 'Added weight — log what hung from the belt',
      progression: 'double', increment: UPPER_INCREMENT, restSeconds: 150, logRIR: true,
      cue: EFFORT_CUE.rir,
    },
    {
      name: 'Overhead press', sets: 3, reps: 8, repLabel: '6–8', repRange: [6, 8],
      loadType: 'percent', percentRange: PERCENT_FOR_REPS['6-8'], progression: 'percent',
      increment: UPPER_INCREMENT, isLower: false, restSeconds: 120, logRIR: true,
      cue: EFFORT_CUE.rir,
    },
    {
      name: 'Hamstring curl', sets: 2, reps: 10, repLabel: '10', repRange: [10, 10],
      loadType: 'note', note: 'Build to 10 on both sets, then add 2.5 kg',
      progression: 'double', increment: LOWER_INCREMENT, isLower: true, restSeconds: 90, logRIR: true,
      cue: EFFORT_CUE.rir,
    },
    {
      name: 'Copenhagen plank', sets: 2, reps: null, repLabel: '20–30 sec each side',
      loadType: 'bodyweight', track: ['time'], progression: 'time',
      timeRange: [20, 30], timeStep: 5, restSeconds: 60,
      effort: 'Add 5 sec a side until you hold 30, then move to a longer lever (top foot further out).',
      cue: EFFORT_CUE.copenhagen,
    },
  ],
};

export const ZONE2_MODALITIES = ['Bike', 'Row', 'Incline walk'];

const ZONE2 = {
  id: 'prog-zone2',
  day: 'Wednesday',
  name: 'Zone 2 Cardio',
  duration: '30–45 min',
  kind: 'cardio',
  note: 'Easy aerobic work between two BJJ days — it should leave you fresher, not more tired. Bike by default: it asks the least of knees and ankles, which already take a beating on the mats, and it is the easiest to keep genuinely easy.',
  warmup: [],
  exercises: [
    {
      name: 'Zone 2 cardio', sets: 1, reps: null, repLabel: '30–45 min',
      loadType: 'note', note: 'Conversational pace throughout',
      track: ['time', 'modality', 'hr'], defaults: { modality: 'Bike' },
      progression: 'none', restSeconds: 0,
      effort: 'If you cannot hold a conversation, you are going too hard.',
      cue: EFFORT_CUE.zone2,
    },
  ],
};

export const PROGRAMME_SESSIONS = Object.fromEntries(
  [STRENGTH_A, STRENGTH_B, ZONE2].map((s) => [s.id, s]),
);

export const STRENGTH_A_ID = STRENGTH_A.id;
export const STRENGTH_B_ID = STRENGTH_B.id;
export const ZONE2_ID = ZONE2.id;

export const DAY_CARD_COPY = {
  bjj: { title: 'BJJ', body: 'The reason for everything else. Nothing in the gym should cost you a session here.' },
  recovery: { title: 'Recovery day', body: 'Mobility, sauna and food — see the Recovery tab.' },
  rest: { title: 'Rest day', body: 'Genuinely rest. Light mobility only if you want it.' },
};

/**
 * The week. Identical every week — there are no phases or blocks to schedule
 * around, only the deload, which changes how a session is run rather than
 * which sessions appear.
 *
 * `swapStrengthDays` moves the squat day to Monday, after Sunday's recovery,
 * for when Friday's legs are showing up on Saturday's mats.
 */
export function getWeek({ swapStrengthDays = false } = {}) {
  const monday = swapStrengthDays ? STRENGTH_B : STRENGTH_A;
  const friday = swapStrengthDays ? STRENGTH_A : STRENGTH_B;
  return [
    { day: 'Monday',    type: 'gym',      label: monday.name.replace('Strength ', 'Str '), sessionId: monday.id },
    { day: 'Tuesday',   type: 'bjj',      label: 'BJJ',  sessionId: null },
    { day: 'Wednesday', type: 'cardio',   label: 'Zone 2', sessionId: ZONE2.id },
    { day: 'Thursday',  type: 'bjj',      label: 'BJJ',  sessionId: null },
    { day: 'Friday',    type: 'gym',      label: friday.name.replace('Strength ', 'Str '), sessionId: friday.id },
    { day: 'Saturday',  type: 'bjj',      label: 'BJJ',  sessionId: null },
    { day: 'Sunday',    type: 'recovery', label: 'Rec',  sessionId: null },
  ];
}

/** If fatigue forces a cut, this is the order things come out. */
export const RUN_DOWN = [
  'Short on time — drop Zone 2 first. It is the least specific to why you train.',
  'Genuinely fatigued — drop Strength B instead and keep the easy spin. Easy aerobic work helps you recover; another hard session does not.',
  'Keep Strength A either way. It holds the trap bar and the neck work: the most strength per session and the most protection.',
];
