// The "thinking" parts of Saathi: turning a visit transcript into a plan,
// understanding setup answers, applying a spoken correction and answering questions.
// Each uses Sarvam's LLM, and each has a plain fallback so the app still works without a key.
import * as sarvam from './providers/sarvam.js';
import { languageName } from './languages.js';
import { MEDICINE_DICTIONARY } from './providers/wispr.js';

const VISIT_SCHEMA = `{
  "complaint": "what the patient came in with, short",
  "duration": "how long it has been happening, or null",
  "diagnosis": "what the doctor thinks it is, or null",
  "advice": "other advice from the doctor, short, or null",
  "medicines": [
    {
      "name": "medicine name as commonly written, e.g. Metformin",
      "dose": "e.g. 500 mg, or null if not clearly heard",
      "amount": "e.g. 1 tablet",
      "meals": ["breakfast" | "lunch" | "dinner" | "bedtime"],
      "food": "after" | "before" | "with" | "any",
      "days": number of DAYS to take it (one month = 30, two weeks = 14, one week = 7), or null,
      "purpose": "what it is for in plain words, or null",
      "unclear": true if the name, dose or timing was not clearly said, else false
    }
  ],
  "tests": [ { "name": "e.g. HbA1c blood test", "by": "YYYY-MM-DD or null" } ],
  "follow_up": "YYYY-MM-DD or null"
}`;

export async function summarizeVisit({ transcript, today }) {
  const system = `You are Saathi, a careful medical note-taker for patients in rural India.
You read a transcript of a doctor's visit. It may mix Hindi, Kannada, Tamil, Telugu and English.
Extract ONLY what the doctor actually said. Never invent a medicine, dose, test or date.
If a dose, name or timing is uncertain, keep your best reading and set "unclear": true.
Timing words: "subah"/morning = breakfast, "dopahar"/afternoon = lunch, "raat ko"/at night/"sone se pehle" = bedtime,
"khane ke baad"/after food/"<meal> ke baad"/"after <meal>" = "after", "khane se pehle"/before food = "before".
"After breakfast and dinner" means two meals. If only a frequency is given, use: once a day = breakfast, twice a day = breakfast and dinner, three times a day = breakfast, lunch and dinner, at night = bedtime. Set "unclear" only when the medicine name or dose itself is uncertain, not for ordinary wording. If a medicine is mentioned more than once, list it ONCE with the most complete details.
Convert relative dates using today's date. Write values in simple English.
Medicine names may be transcribed in Devanagari or other Indian scripts; write them in English letters,
using the exact spelling from this list when one matches: ${MEDICINE_DICTIONARY.join(', ')}.
Reply with JSON only, matching this shape:
${VISIT_SCHEMA}`;
  const user = `Today is ${today}.\n\nTranscript:\n${transcript}`;
  const plan = await sarvam.chatJson({ system, user, maxTokens: 4096 });
  return normalizePlan(plan);
}

// Keep one entry per medicine: the one with the most detail (dose, then number of meals).
function dedupeMedicines(meds) {
  const score = (m) => (m.dose ? 10 : 0) + (Array.isArray(m.meals) ? m.meals.length : 0) + (m.days ? 1 : 0);
  const byName = new Map();
  for (const m of meds) {
    const key = String(m.name || '').toLowerCase().replace(/[^a-z]/g, '');
    const prev = byName.get(key);
    if (!prev || score(m) > score(prev)) byName.set(key, m);
  }
  return [...byName.values()];
}

export function normalizePlan(p) {
  const plan = p && typeof p === 'object' ? p : {};
  const meds = dedupeMedicines(Array.isArray(plan.medicines) ? plan.medicines : []);
  return {
    complaint: plan.complaint || null,
    duration: plan.duration || null,
    diagnosis: plan.diagnosis || null,
    advice: plan.advice || null,
    medicines: meds.map((m) => ({
      name: String(m.name || 'Medicine'),
      dose: m.dose || null,
      amount: m.amount || '1 tablet',
      meals: (Array.isArray(m.meals) ? m.meals : []).filter((x) => ['breakfast', 'lunch', 'dinner', 'bedtime'].includes(x)),
      food: ['after', 'before', 'with', 'any'].includes(m.food) ? m.food : 'after',
      days: Number.isFinite(Number(m.days)) && m.days !== null ? Number(m.days) : null,
      purpose: m.purpose || null,
      // No dose or no timing means no reminder until the patient confirms it.
      unclear: Boolean(m.unclear) || !m.dose || !(Array.isArray(m.meals) && m.meals.length)
    })),
    tests: (Array.isArray(plan.tests) ? plan.tests : []).map((t) => ({ name: String(t.name || 'Test'), by: t.by || null })),
    follow_up: plan.follow_up || null
  };
}

// ---- Setup answers -------------------------------------------------------

const HINDI_DIGITS = { 'एक': 1, 'दो': 2, 'तीन': 3, 'चार': 4, 'पांच': 5, 'पाँच': 5, 'छह': 6, 'छः': 6, 'सात': 7, 'आठ': 8, 'नौ': 9, 'दस': 10, 'ग्यारह': 11, 'बारह': 12 };
const EN_DIGITS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };

// Plain fallback: find an hour (and half / quarter) in the answer.
export function guessTime(text, kind) {
  const s = String(text || '').toLowerCase();
  let h = null, m = 0;
  const num = s.match(/(\d{1,2})(?:[:.](\d{2}))?/);
  if (num) { h = Number(num[1]); m = num[2] ? Number(num[2]) : 0; }
  if (h === null) {
    for (const [w, n] of Object.entries({ ...HINDI_DIGITS, ...EN_DIGITS })) {
      if (s.includes(w)) { h = n; break; }
    }
  }
  if (h === null) return null;
  if (/साढ़े|half|1\/2/.test(s)) m = 30;
  if (/सवा|quarter past/.test(s)) m = 15;
  if (/पौने|quarter to/.test(s)) { h -= 1; m = 45; }
  // Read the hour sensibly for the meal.
  if (kind === 'lunch' && h < 11) h += 12;
  if ((kind === 'dinner' || kind === 'sleep') && h < 12) h += 12;
  if (kind === 'breakfast' && h > 12) h -= 12;
  if (h > 23) h = 23;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

// Plain fallback for "when do you eat": times in the order breakfast, lunch, dinner.
export function guessMeals(text) {
  const s = String(text || '');
  const parts = s.split(/,|और|aur|and|then|फिर|।|\./i).map((x) => x.trim()).filter(Boolean);
  const kinds = ['breakfast', 'lunch', 'dinner'];
  const out = { breakfast: null, lunch: null, dinner: null };
  let k = 0;
  for (const part of parts) {
    if (k >= kinds.length) break;
    const named = kinds.find((m) => new RegExp({ breakfast: 'breakfast|nashta|नाश्ता|नाश्ते|subah|सुबह', lunch: 'lunch|dopahar|दोपहर|लंच', dinner: 'dinner|raat|रात|शाम' }[m], 'i').test(part));
    const t = guessTime(part, named || kinds[k]);
    if (t) { out[named || kinds[k]] = t; k = Math.max(k, kinds.indexOf(named || kinds[k]) + 1); }
  }
  return out;
}

export async function parseAnswer({ kind, text, language }) {
  const fallback = () => {
    if (['breakfast', 'lunch', 'dinner', 'sleep'].includes(kind)) return { value: guessTime(text, kind), display: null, fallback: true };
    if (kind === 'meals') return { value: guessMeals(text), display: null, fallback: true };
    if (kind === 'name') {
      const skip = /^(is|hai|है|हूँ|hoon|my|mera|मेरा|name|naam|नाम|i|am|i'm)$/i;
      const words = String(text).replace(/[।.!,?"“”]/g, ' ').trim().split(/\s+/).filter(Boolean);
      const cue = words.findIndex((w) => /^(naam|नाम|name)$/i.test(w));
      const after = cue >= 0 ? words.slice(cue + 1).filter((w) => !skip.test(w)) : [];
      const rest = words.filter((w) => !skip.test(w));
      const name = after[0] || rest[0] || null;
      return { value: name || null, display: null, fallback: true };
    }
    return { value: String(text).trim() || null, display: null, fallback: true };
  };
  if (!sarvam.isConfigured()) return fallback();

  const instructions = {
    name: 'The person was asked their name. Return {"value": "<their first name in Latin letters, title case>", "display": "<the name as they would write it in their language>"}.',
    conditions: 'The person was asked what they regularly see a doctor for. Return {"value": "<short English list, e.g. Diabetes, high BP>", "display": "<same in the person\'s language>"}.',
    breakfast: 'The person was asked when they usually have breakfast. Return {"value": "HH:MM in 24-hour time", "display": "<the time said naturally in the person\'s language>"}. If they say they do not eat breakfast (e.g. "no, I don\'t eat breakfast", "nahi khati"), return {"value": null, "skipped": true} and never make up a time.',
    lunch: 'The person was asked when they usually have lunch. Return {"value": "HH:MM in 24-hour time", "display": "<the time said naturally in the person\'s language>"}. If they say they do not eat lunch (e.g. "no, I don\'t eat lunch", "nahi khati"), return {"value": null, "skipped": true} and never make up a time.',
    dinner: 'The person was asked when they usually have dinner. Return {"value": "HH:MM in 24-hour time", "display": "<the time said naturally in the person\'s language>"}. If they say they do not eat dinner (e.g. "no, I don\'t eat dinner", "nahi khati"), return {"value": null, "skipped": true} and never make up a time.',
    sleep: 'The person was asked when they usually go to sleep. Return {"value": "HH:MM in 24-hour time", "display": "<the time said naturally in the person\'s language>"}.',
    meals: 'The person was asked when they usually eat their meals. Return {"value": {"breakfast": "HH:MM" or null, "lunch": "HH:MM" or null, "dinner": "HH:MM" or null}, "display": "<the times said naturally in the person\'s language>"}. Use 24-hour time. Use null for any meal they did not mention; never guess a meal they did not say. If they say they do not eat a meal (e.g. "I don\'t eat lunch", "dopahar ko nahi khati"), add "skipped": ["lunch"] inside value and set that meal to null: never put a time on a meal they say they skip.',
    carer: 'The person was asked who usually takes care of them. Return {"value": "<name and relation in English, e.g. Ravi (son)>, or \'Myself\' if they look after themselves", "display": "<the same in the person\'s language, as Saathi would say it back to them: second person, never \"my\" (\"my son Ravi\" -> \"your son Ravi\", \"मेरा बेटा रवि\" -> \"आपका बेटा रवि\")>"}.',
    phone: 'The person was asked for a phone number. Return {"value": "<the digits only, e.g. 9876543210; keep a leading + and country code only if they said one>"}. Convert number words in any language to digits. If they gave no number or said no, value is null.',
    caregiver: 'The person was asked who in the family to tell if they miss a medicine. Return {"value": "<name and relation in English, e.g. Ravi (son)>", "display": "<same in the person\'s language>"}. If they said no one, value is null.',
    yesno: 'Did the person agree (yes / that is right) or disagree? Count every way of saying yes as yes, however short or polite: in Hindi haan, haan ji, ji haan, ji, theek hai, sahi hai, bilkul; and the everyday equivalents in every Indian language (ho, hoy, howdu, avunu, aamaa, athe, hya, hoi, hajur, ok). Return {"value": "yes" | "no" | "unclear"}.'
  }[kind] || 'Return {"value": "<the answer, short>"}.';

  try {
    const r = await sarvam.chatJson({
      system: `You understand short spoken answers in Indian languages (${languageName(language)} here), including mixed languages. ${instructions} Reply with JSON only.`,
      user: String(text),
      maxTokens: 1024
    });
    return { value: r.value ?? null, display: r.display || null, skipped: Boolean(r.skipped) };
  } catch {
    return fallback();
  }
}

// ---- Spoken corrections on the confirm screen -----------------------------

export async function applyFix({ item, kind, correction }) {
  const system = `You update one item in a patient's medicine plan using what the patient just said.
Change only what they asked to change. Keep every other field. Never invent a dose.
If they gave the dose clearly, set "unclear": false. Reply with the updated item as JSON only.`;
  const user = `Item type: ${kind}\nCurrent item: ${JSON.stringify(item)}\nWhat the patient said: ${correction}`;
  const updated = await sarvam.chatJson({ system, user, maxTokens: 1024 });
  return { ...item, ...updated };
}

// ---- A photo of the prescription on the confirm screen --------------------------

export async function applyPrescription({ text, plan }) {
  const system = `You compare a patient's medicine plan (heard at the doctor's visit) with the text read from a photo of the written prescription.
Use the prescription to fill in what the plan is missing or marked "unclear": the dose (e.g. "5 mg"), the spelling of the medicine name, how many to take, which meals, and for how many days.
Add a medicine that is on the prescription but missing from the plan. Never remove a medicine and never invent anything that isn't written.
Mark every medicine you changed or added with "from_rx": true, and set "unclear": false when the prescription makes the dose clear.
Reply with JSON only: the whole plan in the same shape as the input.`;
  const user = `Plan: ${JSON.stringify(plan || {})}\n\nPrescription text:\n${String(text).slice(0, 8000)}`;
  const updated = await sarvam.chatJson({ system, user, maxTokens: 4096 });
  const key = (n) => String(n || '').toLowerCase().replace(/[^a-z]/g, '');
  const raw = (updated && Array.isArray(updated.medicines)) ? updated.medicines : [];
  const out = normalizePlan({ ...(plan || {}), ...(updated || {}) });
  // Show which medicines the prescription changed.
  out.medicines = out.medicines.map((m) => (raw.some((r) => r.from_rx && key(r.name) === key(m.name)) ? { ...m, fixed: true, said: 'From the prescription' } : m));
  return out;
}

// ---- Questions about past visits --------------------------------------------

export async function answerQuestion({ question, visits, profile, schedule, language, today }) {
  const system = `You are Saathi, a kind companion for a patient in rural India.
Answer the patient's question in ${languageName(language)}, in one to three short sentences, the way a kind, patient family member who helps with their medicines would: warm, gentle and respectful (in Indian languages use the polite form, like "aap" in Hindi; in English just be polite, with no Hindi words), never curt, never a bare fact on its own. Speak naturally, as you would to an elder you care about.
Answer what was asked, and only that: don't bring up other medicines or facts they didn't ask about, and don't add filler such as "I hope you are feeling well". Don't start with their name; use it rarely, if at all. If they ask when or what to take, say which medicine, how much and at what time, using the patient's own schedule below (it already uses their meal times); you may add one short, caring line about how to take it if the visit records say so. Do not mention reminders, do not offer to remind them, and do not add anything they didn't ask about.
Use ONLY the saved visit records and schedule below. Each visit has the doctor's plan, the conversation as it was said (who spoke and what they said) and, if one was added, the text read from the prescription; the newest visit comes first, and if visits disagree, go by the newest. If the answer is not in them, say kindly that you only know what the doctor told them, and gently suggest asking the doctor at the next visit.
Never give new medical advice, doses or diagnoses, and never add tips or opinions that aren't in the records (like drinking water, or that something is "very good"). Keep facts exactly as recorded: the same durations, numbers and times. Don't end with an offer of more help or a line about being there for them. Don't assume the patient's gender: where a language marks gender on verbs or adjectives (Hindi "sakti/sakte", for example), use the respectful plural or a neutral wording. Write medicine names exactly as in the records, in Latin letters.
Finally: your reply is only the answer to this one question, usually one or two sentences. Stop as soon as it is answered: no second topic, no reminder about other medicines, tests or BP, no wishes, no closing sentence.`;
  const user = `Today is ${today}.\nPatient: ${JSON.stringify(profile || {})}\nToday's medicine schedule: ${JSON.stringify(schedule || [])}\nSaved visits: ${JSON.stringify(visits || []).slice(0, 12000)}\n\nQuestion: ${question}`;
  return sarvam.chat({ system, user, maxTokens: 2048, temperature: 0.2 });
}
