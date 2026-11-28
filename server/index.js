// Saathi server: serves the app and keeps API keys on the server.
// Every route works (or explains itself) when a key is missing, so the app always starts.
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as wispr from './providers/wispr.js';
import * as sarvam from './providers/sarvam.js';
import { KeyNotSetError, toErrorBody } from './providers/errors.js';
import { LANGUAGES, toIso } from './languages.js';
import { summarizeVisit, parseAnswer, applyFix, answerQuestion } from './assistant.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '40mb' }));
app.use(express.static(path.join(__dirname, '..', 'public'), { extensions: ['html'] }));

const today = () => new Date().toISOString().slice(0, 10);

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
      transcription: { provider: 'Wispr Flow', ready: wispr.isConfigured(), envVar: 'WISPR_API_KEY' },
      language: { provider: 'Sarvam AI', ready: sarvam.isConfigured(), envVar: 'SARVAM_API_KEY' }
    },
    languages: LANGUAGES
  });
});

// Speech to text. Body: { audio: base64 WAV 16 kHz, languages?: ['hi', ...], dictionary?: [...], userName? }
app.post('/api/transcribe', route(async (b) => {
  const r = await wispr.transcribe({
    audio: b.audio,
    languages: b.languages,
    dictionary: Array.isArray(b.dictionary) ? b.dictionary : [],
    userName: b.userName
  });
  return r;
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
  return sarvam.speak({ text: b.text, language: b.language || 'hi', pace: b.pace });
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

// Spoken correction on one plan item. Body: { item, kind, correction }
app.post('/api/fix', route(async (b) => {
  if (!sarvam.isConfigured()) throw new KeyNotSetError('Sarvam AI', 'SARVAM_API_KEY');
  return { item: await applyFix({ item: b.item || {}, kind: b.kind || 'medicine', correction: b.correction || '' }) };
}));

// Question about saved visits. Body: { question, visits, profile, language }
app.post('/api/ask', route(async (b) => {
  if (!sarvam.isConfigured()) throw new KeyNotSetError('Sarvam AI', 'SARVAM_API_KEY');
  const answer = await answerQuestion({
    question: b.question || '', visits: b.visits || [], profile: b.profile || {}, language: b.language || 'hi', today: today()
  });
  return { answer };
}));

app.use('/api', (req, res) => res.status(404).json({ error: 'not_found', message: 'No such API route.' }));

// Single-page app: any other path gets the app shell.
app.get('*', (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'index.html')));

if (process.env.NODE_ENV !== 'test') {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Saathi is running on http://localhost:${PORT}`);
    console.log(`  Wispr Flow (transcription): ${wispr.isConfigured() ? 'ready' : 'key not set (WISPR_API_KEY)'}`);
    console.log(`  Sarvam AI (translate, voice, summaries): ${sarvam.isConfigured() ? 'ready' : 'key not set (SARVAM_API_KEY)'}`);
  });
}

export default app;
