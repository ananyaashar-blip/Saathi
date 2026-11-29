// Builds the sample data for every language: text and spoken audio.
// Run once with a Sarvam key:  node scripts/build-samples.mjs [codes...]
// Output: public/samples/<code>.json and public/samples/<code>/*.mp3
// The results are machine-generated (translation and voices), so the app labels them as samples.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { LANGUAGES, languageName } from '../server/languages.js';
import * as sarvam from '../server/providers/sarvam.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const out = path.join(root, 'public', 'samples');
const script = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'sample-script.json'), 'utf8'));
const EN = script.strings.en;
const KEYS = Object.keys(EN);
const MEDS = ['Metformin', 'Glimepiride', 'Amlodipine', 'HbA1c', 'BP'];

// Who says each spoken line.
const SPEAKERS = {
  'setup.name': 'patient', 'setup.conditions': 'patient', 'setup.meals': 'patient', 'setup.lunch': 'patient',
  'setup.sleep': 'patient', 'setup.carer': 'patient', 'setup.wake': 'patient',
  'visit.1': 'doctor', 'visit.2': 'patient', 'visit.3': 'doctor', 'visit.4': 'doctor',
  'visit.5': 'doctor', 'visit.6': 'patient', 'visit.7': 'doctor', 'visit.8': 'patient',
  'remind.due': 'saathi', 'remind.why': 'saathi', 'remind.later': 'saathi', 'remind.taken': 'saathi'
};

async function translateAll(code) {
  if (script.strings[code]) return script.strings[code];
  const name = languageName(code);
  // Lock medicine names behind placeholders so the translator can't respell them.
  const TOKENS = [['Metformin', '[M1]'], ['Glimepiride', '[M2]'], ['Amlodipine', '[M3]'], ['HbA1c', '[T1]']];
  const lock = (t) => TOKENS.reduce((x, [w, tok]) => x.split(w).join(tok), t);
  const unlock = (t) => TOKENS.reduce((x, [w, tok]) => x.split(tok).join(w), t);
  const list = KEYS.map((k) => lock(EN[k]));
  const reply = await sarvam.chat({
    system: `Translate each English string into natural, everyday ${name}, written in its usual native script, as people would actually say it at a village health clinic in India.
Lakshmi, the patient, is an older woman, and Saathi, the app, speaks as a woman: use feminine forms for both. The doctor is a man.
Copy the placeholders [M1], [M2], [M3] and [T1] exactly as they are (they are medicine and test names). Keep numbers, doses and times (8:45, 500, 1 mg, 30) unchanged. Write the names Lakshmi and Ravi in ${name} script, and keep "Hey Saathi" in English letters.
Reply with only a JSON array of ${list.length} strings in the same order.`,
    user: JSON.stringify(list),
    maxTokens: 6000,
    temperature: 0.1
  });
  const arr = sarvam.extractJson(reply);
  if (!Array.isArray(arr) || arr.length !== list.length) throw new Error(`${code}: expected ${list.length} strings, got ${Array.isArray(arr) ? arr.length : typeof arr}`);
  const res = {};
  KEYS.forEach((k, i) => { res[k] = unlock(String(arr[i] || EN[k]).trim()); });
  for (const k of KEYS) {
    for (const [w] of TOKENS) if (EN[k].includes(w) && !res[k].includes(w)) throw new Error(`${code} ${k}: lost "${w}"`);
  }
  return res;
}

function compress(base64, file) {
  const raw = `${file}.raw.mp3`;
  fs.writeFileSync(raw, Buffer.from(base64, 'base64'));
  // Mono, 32 kbps: small enough to ship ~20 clips for each of 23 languages in the app.
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', raw, '-ac', '1', '-ar', '22050', '-b:a', '32k', file]);
  fs.unlinkSync(raw);
}

async function speakTo(text, code, who, file) {
  const speaker = script.voices[who];
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await sarvam.speak({ text, language: code, pace: who === 'saathi' ? 0.9 : 1, speaker });
      const parts = r.audios || [];
      if (!parts.length) throw new Error('no audio');
      // Long lines can come back in pieces; join the mp3 frames.
      compress(Buffer.concat(parts.map((a) => Buffer.from(a, 'base64'))).toString('base64'), file);
      return { voice: r.voice, borrowed: r.borrowedVoice };
    } catch (err) {
      if (attempt === 2) throw err;
      await new Promise((res) => setTimeout(res, 1500 * (attempt + 1)));
    }
  }
}

async function build(code) {
  const jsonFile = path.join(out, `${code}.json`);
  if (fs.existsSync(jsonFile) && !process.env.FORCE) { console.log(`${code}: already built`); return; }
  const t0 = Date.now();
  const text = await translateAll(code);
  const dir = path.join(out, code);
  fs.mkdirSync(dir, { recursive: true });
  const audio = {};
  let voiceInfo = null;
  for (const [k, who] of Object.entries(SPEAKERS)) {
    const file = path.join(dir, `${k.replace('.', '-')}.mp3`);
    voiceInfo = await speakTo(text[k], code, who, file);
    audio[k] = `/samples/${code}/${path.basename(file)}`;
  }
  const sample = {
    language: code,
    generated: true,
    borrowedVoice: Boolean(voiceInfo && voiceInfo.borrowed),
    voices: script.voices,
    text,
    audio
  };
  fs.writeFileSync(jsonFile, JSON.stringify(sample, null, 1));
  console.log(`${code}: done in ${Math.round((Date.now() - t0) / 1000)}s`);
}

const wanted = process.argv.slice(2);
const codes = (wanted.length ? wanted : LANGUAGES.map((l) => l.code));
fs.mkdirSync(out, { recursive: true });
const queue = codes.slice();
const failed = [];
await Promise.all(Array.from({ length: Number(process.env.JOBS) || 4 }, async () => {
  while (queue.length) {
    const code = queue.shift();
    try { await build(code); } catch (err) { failed.push(code); console.error(`${code}: FAILED: ${err.message}`); }
  }
}));
if (failed.length) { console.error('Failed:', failed.join(' ')); process.exit(1); }
