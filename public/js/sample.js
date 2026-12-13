// Sample data: a made-up person (Lakshmi) and doctor visit, in any of the 23 languages.
// Text and voices were generated ahead of time (scripts/build-samples.mjs), so the sample
// works without a key or network. They're machine-made, so the app always labels them.
import { store, saveAudio } from './store.js';
import { joinClips } from './audio.js';
import { todayIso } from './schedule.js';
import { LANGS } from './i18n.js';
import { setLanguage } from './localize.js';
import { api } from './api.js';

const NAMES = {
  en: 'Lakshmi', hi: 'लक्ष्मी', mr: 'लक्ष्मी', ne: 'लक्ष्मी', mai: 'लक्ष्मी', doi: 'लक्ष्मी', brx: 'लक्ष्मी', sa: 'लक्ष्मी', kok: 'लक्ष्मी',
  bn: 'লক্ষ্মী', as: 'লক্ষ্মী', ta: 'லக்ஷ்மி', te: 'లక్ష్మి', kn: 'ಲಕ್ಷ್ಮಿ', ml: 'ലക്ഷ്മി', gu: 'લક્ષ્મી', pa: 'ਲਕਸ਼ਮੀ',
  od: 'ଲକ୍ଷ୍ମୀ', ur: 'لکشمی', ks: 'لکشمی', sd: 'لکشمی', sat: 'ᱞᱚᱠᱥᱢᱤ', mni: 'ꯂꯛꯁ꯭ꯃꯤ'
};
const ALT_NAMES = { brx: ['लक्ष्मि'], ta: ['லட்சுமி'], sd: ['लक्ष्मी'], mni: ['ꯂꯥꯛꯁꯃꯤ'] };
export const SAMPLE_MEALS = { breakfast: '08:00', lunch: '13:00', dinner: '20:30', sleep: '22:00' };

const cache = {};
/** Load a language's sample. Falls back to English if that language isn't built yet. */
export async function loadSample(code) {
  if (cache[code]) return cache[code];
  let r = await fetch(`/samples/${code}.json`).catch(() => null);
  let fallback = false;
  if (!r || !r.ok) { r = await fetch('/samples/en.json'); fallback = true; }
  const data = await r.json();
  data.fallback = fallback;
  data.code = fallback ? 'en' : code;
  data.name = NAMES[data.code] || 'Lakshmi';
  cache[code] = data;
  return data;
}

const shift = (days) => {
  const d = new Date(todayIso() + 'T00:00:00');
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
};

/** The visit, with dates set around today so reminders always look current. */
export function sampleVisit(sample) {
  const T = sample.text;
  const who = ['doctor', 'patient', 'doctor', 'doctor', 'doctor', 'patient', 'doctor', 'patient'];
  const times = ['00:04', '00:11', '00:19', '00:31', '00:40', '00:49', '00:55', '01:08'];
  const transcript = who.map((w, i) => ({ at: times[i], who: w, text: T[`visit.${i + 1}`], audio: sample.audio[`visit.${i + 1}`] }));
  return {
    id: `sample-${sample.code}`,
    sample: true,
    language: sample.code,
    date: shift(-10),
    confirmed: true,
    duration: null,   // set from the real recording once it's built
    transcript,
    plan: {
      complaint: T['plan.complaint'],
      advice: T['plan.advice'],
      medicines: [
        { name: 'Metformin', dose: '500 mg', amount: T['plan.metformin.amount'], meals: ['breakfast', 'dinner'], food: 'after', days: 30, purpose: T['plan.purpose.sugar'], unclear: false },
        { name: 'Glimepiride', dose: '1 mg', amount: T['plan.glimepiride.amount'], meals: ['lunch'], food: 'after', days: 30, purpose: T['plan.purpose.sugar'], unclear: false },
        // The doctor didn't say the dose: Saathi flags it and sets no reminder until it's confirmed.
        { name: 'Amlodipine', dose: null, amount: T['plan.amlodipine.amount'], meals: ['bedtime'], food: 'any', days: 30, purpose: T['plan.purpose.bp'], unclear: true }
      ],
      tests: [{ name: T['plan.test'], by: shift(2) }],
      follow_up: shift(4)
    }
  };
}

/** Add just the sample visit (and its recording), keeping the person's own profile: the doctor
 *  greets them by their own name, and the lines that named the sample person are voiced again. */
export async function addSampleVisit(sample, keepId = null) {
  for (const v of store.visits.filter((x) => x.sample)) store.removeVisit(v.id);
  const visit = sampleVisit(sample);
  if (keepId) visit.id = keepId;   // same id, so the doses already marked stay marked
  // Like many doctors, this one switches to English for the instructions: lines 3, 5 and 7 are in English,
  // with the person's own language kept as the translation they can tap to see.
  if (sample.code !== 'en') {
    try {
      const en = await loadSample('en');
      for (const i of [2, 4, 6]) {
        const line = visit.transcript[i];
        Object.assign(line, { translation: line.text, text: en.text[`visit.${i + 1}`], lang: 'en', audio: en.audio[`visit.${i + 1}`] });
      }
    } catch { /* keep it all in their language */ }
  }
  const own = store.profile && store.profile.name;
  // Some samples spell the name a little differently from NAMES.
  const spellings = [sample.name, ...(ALT_NAMES[sample.code] || [])];
  if (own && own !== sample.name) {
    for (const line of visit.transcript) {
      const hit = line.text && spellings.find((n) => line.text.includes(n));
      if (!hit) continue;
      line.text = line.text.split(hit).join(own);
      try {
        const r = await api.speak(line.text, sample.code, 1, line.who === 'doctor' ? 'shubh' : 'kavitha');
        if (r.audios && r.audios.length) line.audio = `data:${r.mime || 'audio/mpeg'};base64,${r.audios[0]}`;
      } catch { /* keep the recorded line */ }
    }
  }
  store.addVisit(visit);
  try {
    const parts = await Promise.all(visit.transcript.map((l) => fetch(l.audio).then((r) => r.arrayBuffer())));
    const { blob, seconds } = await joinClips(parts);
    await saveAudio(visit.id, blob);
    store.updateVisit(visit.id, { hasAudio: true, duration: Math.round(seconds) });
  } catch { /* the transcript still shows */ }
  return visit;
}

/** Fill the app with the sample: profile, visit, its recording. */
export async function applySample(sample) {
  clearSample();
  const T = sample.text;
  store.setProfile({
    name: sample.name, lang: sample.code, conditions: T['saved.conditions'], caregiver: T['saved.carer'],
    meals: { ...SAMPLE_MEALS }, wakeWord: 'Hey Saathi', pace: 0.9, sample: true, sampleProfile: true, setupIncomplete: false,
    createdAt: new Date().toISOString()
  });
  const visit = sampleVisit(sample);
  store.addVisit(visit);
  // One recording for the Audio tab: the visit's lines joined end to end.
  try {
    const parts = await Promise.all(visit.transcript.map((l) => fetch(l.audio).then((r) => r.arrayBuffer())));
    const { blob, seconds } = await joinClips(parts);
    await saveAudio(visit.id, blob);
    store.updateVisit(visit.id, { hasAudio: true, duration: Math.round(seconds) });
  } catch { /* the transcript still plays line by line */ }
  return visit;
}

/** The person changed their language: rebuild the example visit in the new one. */
export async function refreshSampleLanguage(lang) {
  const old = store.visits.find((v) => v.sample);
  if (!old || old.language === lang) return;
  try { await addSampleVisit(await loadSample(lang), old.id); } catch { /* keep the old one */ }
}

export function clearSample() {
  for (const v of store.visits.filter((x) => x.sample)) store.removeVisit(v.id);
  if (store.profile) store.setProfile({ sample: false });
}

/**
 * Restart sample: back to the untouched first screen, no language chosen.
 * If the person set up their own profile and only added a sample visit, keep their profile
 * and just remove the sample.
 */
export function restartSample() {
  if (!store.profile || store.profile.sampleProfile) {
    store.reset();
    setLanguage('hi');           // the first screen is in English; stop translating it
    document.documentElement.lang = 'en';
    if (location.hash === '#/welcome') window.dispatchEvent(new HashChangeEvent('hashchange'));
    else location.hash = '#/welcome';
    return 'reset';
  }
  clearSample();
  return 'cleared';
}

export function sampleFor(visit) { return visit && visit.sample ? cache[visit.language] || null : null; }

export function isSampleLanguage(code) { return Boolean(LANGS[code]); }
