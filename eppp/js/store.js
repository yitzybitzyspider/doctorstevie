import { CONFIG } from './config.js';

const VERSION = 1;

function blank() {
  return {
    v: VERSION,
    settings: { ...CONFIG.defaults },
    cards: {},      // itemId -> { due, ivl, ease, reps, lapses, last }
    attempts: [],   // { t, i, g, ms, m, q?, x? }  time, item, grade 0-3, millis, mode, guessed, typed text
    exams: [],      // finished exams
    activeExam: null,
    flags: {},      // conceptId -> { t }   "this explanation still doesn't click"
    notes: {},      // conceptId -> text    her own words
  };
}

/**
 * Progress lives in this browser's localStorage, one record per signed-in account.
 * All reads and writes go through this object so a synced backend can replace it later.
 */
export function createStore(userKey) {
  const key = `eppp:v${VERSION}:data:${userKey}`;
  let state;
  try {
    state = { ...blank(), ...JSON.parse(localStorage.getItem(key) || '{}') };
    state.settings = { ...CONFIG.defaults, ...state.settings };
  } catch {
    state = blank();
  }
  const listeners = new Set();

  function save() {
    try {
      localStorage.setItem(key, JSON.stringify(state));
    } catch (e) {
      console.error('Could not save progress', e);
    }
    listeners.forEach((fn) => fn(state));
  }

  return {
    get state() { return state; },
    update(fn) { fn(state); save(); },
    onChange(fn) { listeners.add(fn); },
    exportJSON() {
      return JSON.stringify({ exported: new Date().toISOString(), ...state }, null, 1);
    },
    importJSON(text) {
      const data = JSON.parse(text);
      if (data.v !== VERSION || !Array.isArray(data.attempts) || typeof data.cards !== 'object') {
        throw new Error('That file is not an EPPP study backup.');
      }
      delete data.exported;
      state = { ...blank(), ...data };
      save();
    },
    reset() { state = blank(); save(); },
  };
}
