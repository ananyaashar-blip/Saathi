// Saathi server: serves the app and keeps API keys on the server.
// Every route works (or explains itself) when a key is missing, so the app always starts.
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as wispr from './providers/wispr.js';
import * as sarvam from './providers/sarvam.js';
import { KeyNotSetError, toErrorBody } from './providers/errors.js';
import { LANGUAGES, toIso } from './languages.js';
import { summarizeVisit, parseAnswer, applyFix, answerQuestion, applyPrescription } from './assistant.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '40mb' }));
// Always check for a newer copy, so a phone never mixes old and new screens after an update.
app.use(express.static(path.join(__dirname, '..', 'public'), {
  extensions: ['html'],
  setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache')
}));

const today = () => new Date().toISOString().slice(0, 10);

// Who does speech-to-text: Sarvam by default, Wispr Flow if chosen (or if it's the only key).
// With neither key, the browser's own speech recognition takes over on the phone.
function sttProvider() {
  const pref = String(process.env.STT_PROVIDER || '').toLowerCase();
  if (pref === 'wispr' && wispr.isConfigured()) return 'wispr';
  if (sarvam.isConfigured()) return 'sarvam';
  if (wispr.isConfigured()) return 'wispr';
  return null;
}
const STT_NAMES = { sarvam: 'Sarvam AI', wispr: 'Wispr Flow' };

// Wrap async routes so errors become friendly JSON instead of crashes.
const route = (fn) => async (req, res) => {
  try {
    res.json(await fn(req.body || {}, req));
  } catch (err) {
    const status = err.status || 500;
    if (!(err instanceof KeyNotSetError)) console.error(`[${req.path}]`, err.message);
    res.status(status).json(toErrorBody(err));
  }
};

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    services: {
      transcription: { provider: STT_NAMES[sttProvider()] || 'Browser', ready: Boolean(sttProvider()), envVar: 'SARVAM_API_KEY' },
      language: { provider: 'Sarvam AI', ready: sarvam.isConfigured(), envVar: 'SARVAM_API_KEY' }
    },
    languages: LANGUAGES
  });
});

// Speech to text. Body: { audio: base64 WAV 16 kHz, languages?: ['hi', ...], dictionary?: [...], userName? }
app.post('/api/transcribe', route(async (b) => {
  const provider = sttProvider();
  if (!provider) throw new KeyNotSetError('Sarvam AI', 'SARVAM_API_KEY');
  const dictionary = Array.isArray(b.dictionary) ? b.dictionary : [];
  if (provider === 'wispr') {
    const r = await wispr.transcribe({ audio: b.audio, languages: b.languages, dictionary, userName: b.userName });
    return { ...r, provider: 'Wispr Flow' };
  }
  const r = await sarvam.transcribe({
    audio: b.audio,
    languages: b.languages,
    keyterms: [...new Set([...dictionary, ...wispr.MEDICINE_DICTIONARY])]
  });
  return { text: r.text, language: toIso(r.language), provider: 'Sarvam AI' };
}));

// Text to text. Body: { text, source?: 'auto' | code, target: code }
app.post('/api/translate', route(async (b) => {
  if (!b.text) return { text: '' };
  const r = await sarvam.translate({ text: b.text, source: b.source || 'auto', target: b.target || 'hi' });
  return { text: r.text, source: toIso(r.source) };
}));

// Text to speech. Body: { text, language, pace? } -> { audios: [base64 mp3], mime }
app.post('/api/speak', route(async (b) => {
  if (!b.text) return { audios: [], mime: 'audio/mpeg' };
  // Only Saathi's own voices may be asked for by name.
  const speaker = ['ishita', 'shubh', 'kavitha'].includes(b.speaker) ? b.speaker : undefined;
  return sarvam.speak({ text: b.text, language: b.language || 'hi', pace: b.pace, speaker });
}));

// Visit transcript -> structured plan. Body: { transcript }
app.post('/api/summarize', route(async (b) => {
  if (!b.transcript || !String(b.transcript).trim()) {
    const e = new Error('The recording had no words in it.');
    e.status = 400; e.code = 'empty_transcript';
    throw e;
  }
  if (!sarvam.isConfigured()) throw new KeyNotSetError('Sarvam AI', 'SARVAM_API_KEY');
  return summarizeVisit({ transcript: String(b.transcript), today: today() });
}));

// Setup answer -> value. Body: { kind, text, language }
app.post('/api/parse', route(async (b) => parseAnswer({ kind: b.kind, text: b.text || '', language: b.language || 'hi' })));

// Screen text helpers, cached in memory so each string is only sent once.
const cache = new Map();
async function cachedBatch(kind, target, texts, fn) {
  const list = (Array.isArray(texts) ? texts : []).map((t) => String(t)).slice(0, 200);
  const missing = [...new Set(list.filter((t) => !cache.has(`${kind}|${target}|${t}`)))];
  if (missing.length) {
    const done = await fn(missing);
    missing.forEach((t, k) => cache.set(`${kind}|${target}|${t}`, done[k] || t));
  }
  return list.map((t) => cache.get(`${kind}|${target}|${t}`) || t);
}

// Native script -> everyday Latin letters. Body: { texts: [...] }
app.post('/api/romanize', route(async (b) => {
  if (!sarvam.isConfigured()) throw new KeyNotSetError('Sarvam AI', 'SARVAM_API_KEY');
  return { texts: await cachedBatch('rom', 'latn', b.texts, (m) => sarvam.romanize(m)) };
}));

// English screen labels -> the person's language. Body: { texts: [...], target }
app.post('/api/localize', route(async (b) => {
  if (!sarvam.isConfigured()) throw new KeyNotSetError('Sarvam AI', 'SARVAM_API_KEY');
  const target = toIso(b.target || 'hi');
  if (target === 'en') return { texts: b.texts || [] };
  return { texts: await cachedBatch('tr', target, b.texts, (m) => sarvam.translateBatch(m, target)) };
}));

// Spoken correction on one plan item. Body: { item, kind, correction }
app.post('/api/fix', route(async (b) => {
  if (!sarvam.isConfigured()) throw new KeyNotSetError('Sarvam AI', 'SARVAM_API_KEY');
  return { item: await applyFix({ item: b.item || {}, kind: b.kind || 'medicine', correction: b.correction || '' }) };
}));

// Photo of the prescription: read it, then fill in what the plan is missing.
// Body: { image: base64 (JPEG or PNG), mime?, plan }
app.post('/api/prescription', route(async (b) => {
  if (!sarvam.isConfigured()) throw new KeyNotSetError('Sarvam AI', 'SARVAM_API_KEY');
  if (!b.image) { const e = new Error('No photo was sent.'); e.status = 400; e.code = 'bad_request'; throw e; }
  const mime = /png/i.test(b.mime || '') ? 'image/png' : 'image/jpeg';
  const text = await sarvam.readDocument({ data: Buffer.from(String(b.image), 'base64'), mime, filename: mime === 'image/png' ? 'prescription.png' : 'prescription.jpg' });
  if (!text) return { text: '', plan: b.plan || null };
  return { text, plan: await applyPrescription({ text, plan: b.plan || {} }) };
}));

// Question about saved visits. Body: { question, visits, profile, schedule, language, pace }
// The answer comes back with Saathi's voice already made, so it can play the moment it arrives.
app.post('/api/ask', route(async (b) => {
  if (!sarvam.isConfigured()) throw new KeyNotSetError('Sarvam AI', 'SARVAM_API_KEY');
  const language = b.language || 'hi';
  const answer = await answerQuestion({
    question: b.question || '', visits: b.visits || [], profile: b.profile || {}, schedule: b.schedule || [], language, today: today()
  });
  let voice = null;
  try { voice = await sarvam.speak({ text: answer, language, pace: b.pace }); } catch { /* the app will ask for it separately */ }
  return { answer, audios: voice ? voice.audios : null, mime: voice ? voice.mime : null };
}));

app.use('/api', (req, res) => res.status(404).json({ error: 'not_found', message: 'No such API route.' }));

// Single-page app: any other path gets the app shell.
app.get('*', (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'index.html')));

if (process.env.NODE_ENV !== 'test') {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Saathi is running on http://localhost:${PORT}`);
    console.log(`  Sarvam AI (listening, voice, translation, summaries): ${sarvam.isConfigured() ? 'ready' : 'key not set (SARVAM_API_KEY)'}`);
    console.log(`  Wispr Flow (optional listening): ${wispr.isConfigured() ? 'ready' : 'not set'}`);
    console.log(`  Listening uses: ${STT_NAMES[sttProvider()] || 'the browser’s speech recognition (no key set)'}`);
  });
}

export default app;
