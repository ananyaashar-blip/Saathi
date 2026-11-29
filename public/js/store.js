// Everything is kept on the phone: profile, visits and the dose log in localStorage,
// visit recordings in IndexedDB (they are too big for localStorage).

const KEY = 'saathi.v1';

const DEFAULT = {
  profile: null,          // set after onboarding
  visits: [],             // newest first
  doseLog: {},            // { 'YYYY-MM-DD': { doseId: { status: 'taken'|'snoozed'|'missed', at, snoozes, until } } }
  translations: {},       // cache: lang -> { english text -> translated }
  ui: { script: 'native' } // 'native' or 'latin' letters for the person's language
};

let state = load();

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...DEFAULT, ...JSON.parse(raw) } : structuredClone(DEFAULT);
  } catch {
    return structuredClone(DEFAULT);
  }
}

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* storage full: keep going in memory */ }
}

export const store = {
  get profile() { return state.profile; },
  setProfile(p) { state.profile = { ...(state.profile || {}), ...p }; save(); },

  get visits() { return state.visits; },
  addVisit(v) { state.visits = [v, ...state.visits.filter((x) => x.id !== v.id)]; save(); },
  updateVisit(id, patch) { state.visits = state.visits.map((v) => (v.id === id ? { ...v, ...patch } : v)); save(); },
  visit(id) { return state.visits.find((v) => v.id === id); },
  removeVisit(id) {
    state.visits = state.visits.filter((v) => v.id !== id);
    for (const day of Object.keys(state.doseLog)) {
      for (const k of Object.keys(state.doseLog[day])) if (k.startsWith(id + ':')) delete state.doseLog[day][k];
    }
    save();
  },

  dayLog(date) { return state.doseLog[date] || {}; },
  setDose(date, doseId, entry) {
    state.doseLog[date] = { ...(state.doseLog[date] || {}), [doseId]: { ...((state.doseLog[date] || {})[doseId] || {}), ...entry } };
    save();
  },

  cachedTranslation(lang, text) { return (state.translations[lang] || {})[text]; },
  cacheTranslation(lang, text, out) {
    state.translations[lang] = { ...(state.translations[lang] || {}), [text]: out };
    save();
  },

  get script() { return (state.ui && state.ui.script) || 'native'; },
  setScript(mode) { state.ui = { ...(state.ui || {}), script: mode }; save(); },

  reset() { state = structuredClone(DEFAULT); save(); idbClear(); }
};

// ---- IndexedDB for recordings ------------------------------------------------

function idb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('saathi', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('audio');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveAudio(id, blob) {
  try {
    const db = await idb();
    await new Promise((res, rej) => {
      const tx = db.transaction('audio', 'readwrite');
      tx.objectStore('audio').put(blob, id);
      tx.oncomplete = res; tx.onerror = () => rej(tx.error);
    });
  } catch { /* private mode etc.: recording just won't be kept */ }
}

export async function loadAudio(id) {
  try {
    const db = await idb();
    return await new Promise((res, rej) => {
      const req = db.transaction('audio').objectStore('audio').get(id);
      req.onsuccess = () => res(req.result || null);
      req.onerror = () => rej(req.error);
    });
  } catch { return null; }
}

async function idbClear() {
  try {
    const db = await idb();
    db.transaction('audio', 'readwrite').objectStore('audio').clear();
  } catch { /* ignore */ }
}
