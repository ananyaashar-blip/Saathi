// Sarvam AI: translation (Mayura / Sarvam-Translate), text-to-speech (Bulbul) and chat (Sarvam LLM).
// Docs: https://docs.sarvam.ai
import { KeyNotSetError, ProviderError } from './errors.js';
import { toSarvam, lang as langInfo, MAYURA, languageName } from '../languages.js';
import { olChikiToDevanagari } from '../olchiki.js';
import { meeteiToBengali } from '../meetei.js';

const BASE = process.env.SARVAM_API_URL || 'https://api.sarvam.ai';
// sarvam-105b-conversations answers in about a second with no long reasoning step, which suits
// a voice app. sarvam-105b reasons first; it can be chosen in .env, and gets a bigger token budget.
const CHAT_MODEL = process.env.SARVAM_CHAT_MODEL || 'sarvam-105b-conversations';
const REASONING_BUDGET = /conversations/.test(CHAT_MODEL) ? 1 : 3;
const TTS_MODEL = process.env.SARVAM_TTS_MODEL || 'bulbul:v3';
// A warm female voice by default (Bulbul v3's own default, shubh, is male).
const TTS_SPEAKER = process.env.SARVAM_TTS_SPEAKER || 'ishita';
const TTS_FALLBACK_SPEAKER = 'priya';

export function isConfigured() {
  return Boolean(process.env.SARVAM_API_KEY);
}

function requireKey() {
  if (!isConfigured()) throw new KeyNotSetError('Sarvam AI', 'SARVAM_API_KEY');
}

async function call(path, body) {
  requireKey();
  const res = await fetch(BASE + path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'api-subscription-key': process.env.SARVAM_API_KEY
    },
    body: JSON.stringify(body)
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  if (!res.ok) {
    const e = json && json.error;
    const detail = (e && (e.message || e.code)) || (json && json.message) || text.slice(0, 200);
    throw new ProviderError('Sarvam AI', res.status, detail);
  }
  return json || {};
}

// Split long text at sentence ends so each piece fits the API's length limit.
export function splitText(text, max) {
  const clean = String(text || '').trim();
  if (clean.length <= max) return clean ? [clean] : [];
  const parts = clean.split(/(?<=[.!?।॥\n])\s+/);
  const out = [];
  let cur = '';
  for (const p of parts) {
    if ((cur + ' ' + p).trim().length > max) {
      if (cur) out.push(cur.trim());
      if (p.length > max) {
        for (let i = 0; i < p.length; i += max) out.push(p.slice(i, i + max));
        cur = '';
      } else cur = p;
    } else cur = (cur + ' ' + p).trim();
  }
  if (cur) out.push(cur.trim());
  return out;
}

// ---- Speech to text (Saaras) ----------------------------------------------------
// REST accepts at most 30 seconds per request, so longer WAV audio is split here.
const STT_MODEL = process.env.SARVAM_STT_MODEL || 'saaras:v4';
const STT_MODE = process.env.SARVAM_STT_MODE || 'transcribe';
const MAX_SECONDS = 28;

// Split a 16-bit mono WAV (as made by the app) into pieces of at most MAX_SECONDS.
export function splitWav(buf) {
  if (buf.length < 44 || buf.toString('ascii', 0, 4) !== 'RIFF') return [buf];
  const rate = buf.readUInt32LE(24);
  const bytesPerSec = buf.readUInt32LE(28) || rate * 2;
  // Find the "data" chunk (usually at byte 36).
  let off = 12;
  while (off + 8 <= buf.length && buf.toString('ascii', off, off + 4) !== 'data') off += 8 + buf.readUInt32LE(off + 4);
  if (off + 8 > buf.length) return [buf];
  const data = buf.subarray(off + 8);
  const step = Math.floor((bytesPerSec * MAX_SECONDS) / 2) * 2;
  if (data.length <= step) return [buf];
  const pieces = [];
  for (let i = 0; i < data.length; i += step) {
    const part = data.subarray(i, Math.min(data.length, i + step));
    const head = Buffer.from(buf.subarray(0, 44));
    head.write('data', 36, 'ascii');
    head.writeUInt32LE(36 + part.length, 4);
    head.writeUInt32LE(part.length, 40);
    pieces.push(Buffer.concat([head, part]));
  }
  return pieces;
}

async function sttOnce(wav, languageCode, keyterms) {
  const send = async (withTerms) => {
    const form = new FormData();
    form.append('file', new Blob([wav], { type: 'audio/wav' }), 'speech.wav');
    form.append('model', STT_MODEL);
    form.append('mode', STT_MODE);
    form.append('language_code', languageCode);
    // Sarvam wants the key terms as one JSON array (sent one by one they're rejected, costing a second call).
    if (withTerms) form.append('keyterms', JSON.stringify(keyterms.slice(0, 50).map((k) => String(k).slice(0, 64))));
    const res = await fetch(BASE + '/speech-to-text', {
      method: 'POST',
      headers: { 'api-subscription-key': process.env.SARVAM_API_KEY },
      body: form
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { ok: res.ok, status: res.status, json, text };
  };
  let r = await send(keyterms.length > 0);
  // If the optional key terms are rejected, try once more without them.
  if (!r.ok && keyterms.length && (r.status === 400 || r.status === 422)) r = await send(false);
  if (!r.ok) {
    const e = r.json && r.json.error;
    throw new ProviderError('Sarvam AI', r.status, (e && (e.message || e.code)) || r.text.slice(0, 200));
  }
  return r.json || {};
}

/**
 * @param {object} o
 * @param {string} o.audio base64 WAV
 * @param {string[]} [o.languages] expected languages; one = force it, several = auto-detect
 * @param {string[]} [o.keyterms] words to help recognition (medicine names)
 */
export async function transcribe({ audio, languages, keyterms = [] }) {
  requireKey();
  if (!audio || typeof audio !== 'string') throw new ProviderError('Sarvam AI', 400, 'No audio was sent');
  const wav = Buffer.from(audio, 'base64');
  const langs = Array.isArray(languages) ? languages.filter(Boolean) : [];
  // One known language (with or without English): tell Sarvam which. Its models handle English mixed in,
  // and letting it guess every answer afresh made Hindi come back as Punjabi. Only "unknown" asks it to detect.
  const own = langs.filter((l) => l !== 'en' && l !== 'unknown' && langInfo(l));
  const languageCode = own.length === 1 ? toSarvam(own[0])
    : langs.length === 1 && langs[0] === 'en' ? toSarvam('en') : 'unknown';
  const texts = [];
  let detected = null;
  for (const piece of splitWav(wav)) {
    const r = await sttOnce(piece, languageCode, keyterms);
    if (r.transcript) texts.push(r.transcript.trim());
    if (!detected && r.language_code) detected = r.language_code;
  }
  return { text: texts.join(' ').trim(), language: detected || (langs[0] ? toSarvam(langs[0]) : 'hi-IN') };
}

export async function translate({ text, source = 'auto', target, mode = 'modern-colloquial' }) {
  const tgtInfo = langInfo(target) || langInfo('hi');
  const tgt = tgtInfo.sarvam;
  const src = source === 'auto' ? 'auto' : toSarvam(source);
  if (src === tgt) return { text, source: src };
  // Mayura speaks everyday, code-mixed language but covers 11 languages;
  // Sarvam-Translate covers all 22 (formal style, needs a known source language).
  const srcCode = src === 'auto' ? null : src.slice(0, -3);
  const useMayura = MAYURA.has(tgtInfo.code) && (!srcCode || MAYURA.has(srcCode));
  const pieces = splitText(text, useMayura ? 900 : 1800);
  const out = [];
  let detected = src;
  for (const piece of pieces) {
    const body = useMayura
      ? { input: piece, source_language_code: src, target_language_code: tgt, model: 'mayura:v1', mode }
      : { input: piece, source_language_code: src === 'auto' ? 'en-IN' : src, target_language_code: tgt, model: 'sarvam-translate:v1' };
    const r = await call('/translate', body);
    out.push(r.translated_text || '');
    if (r.source_language_code) detected = r.source_language_code;
  }
  return { text: out.join(' '), source: detected };
}

// Rewrite text into another script without translating (used so a borrowed voice can read it).
export async function toScript(text, script, language) {
  const reply = await chat({
    system: `Rewrite the ${languageName(language)} text in ${script} script so a ${script} reader can read it aloud. Do not translate; keep the same words and sounds. Reply with only the rewritten text.`,
    user: text,
    maxTokens: 2048,
    temperature: 0
  });
  return reply || text;
}

/**
 * Romanize strings into everyday Latin letters, the way people type on WhatsApp.
 * Sarvam's /transliterate only handles Hindi well, so this uses the chat model, in batches.
 */
export async function romanize(texts) {
  const out = [];
  for (let i = 0; i < texts.length; i += 40) {
    const batch = texts.slice(i, i + 40);
    const reply = await chat({
      system: 'Romanize each string into simple, everyday Latin letters, the way people in India type the language on WhatsApp (e.g. "आप कैसे हैं? मैं ठीक हूँ।" -> "Aap kaise hain? Main theek hoon."). Do not translate. Keep numbers, punctuation and any English words unchanged, and write English loanwords that appear in Indian script with their correct English spelling (e.g. "सैंपल" -> "sample", "सेटअप" -> "setup", "डॉक्टर" -> "doctor", "रिमाइंडर" -> "reminder"). Spell words the way most people type them, without accents: write nuqta letters as k, kh, g, z, f (e.g. "मुलाक़ातें" -> "mulakatein", "ज़रूरी" -> "zaroori"), long vowels as "aa", "ee", "oo", and nasal endings with "n" ("दवाइयाँ" -> "dawaiyan", "पूछें" -> "poochhein"). Follow English writing rules: start every sentence with a capital letter, capitalise names (Saathi, people, places, medicines), and use English punctuation, with a full stop in place of "।". Reply with only a JSON array of strings in the same order.',
      user: JSON.stringify(batch),
      maxTokens: 4096,
      temperature: 0
    });
    let arr;
    try { arr = extractJson(reply); } catch { arr = null; }
    out.push(...batch.map((t, k) => (Array.isArray(arr) && typeof arr[k] === 'string' ? arr[k] : t)));
  }
  return out;
}

/** Translate a batch of short UI strings in one call (fast, for screen labels). */
export async function translateBatch(texts, target) {
  const out = [];
  for (let i = 0; i < texts.length; i += 40) {
    const batch = texts.slice(i, i + 40);
    const reply = await chat({
      system: `Translate each English string into simple, warm, everyday ${languageName(target)} as an app for older patients would say it, in its usual native script. Keep medicine names, numbers, times and placeholders like {name} unchanged. Always translate "sample" as the English word "sample" written in the native script (never "dummy" or a word meaning fake). Reply with only a JSON array of strings in the same order.`,
      user: JSON.stringify(batch),
      maxTokens: 4096,
      temperature: 0.1
    });
    let arr;
    try { arr = extractJson(reply); } catch { arr = null; }
    out.push(...batch.map((t, k) => (Array.isArray(arr) && typeof arr[k] === 'string' ? arr[k] : t)));
  }
  return out;
}

export async function speak({ text, language, pace = 0.9, speaker, sampleRate = 22050 }) {
  // Bulbul speaks 10 Indian languages + English; the others borrow the closest voice.
  const info = langInfo(language) || langInfo('hi');
  let spoken = text;
  if (info.code === 'sat') spoken = olChikiToDevanagari(text);
  else if (info.code === 'mni') spoken = meeteiToBengali(text);
  else if (info.voiceScript) {
    try { spoken = await toScript(text, info.voiceScript, info.code); } catch { /* speak as is */ }
  }
  const voiceLang = info.voice;
  const pieces = splitText(spoken, 1500);
  const audios = [];
  for (const piece of pieces) {
    const body = {
      text: piece,
      language_code: toSarvam(voiceLang),
      model: TTS_MODEL,
      pace: Math.min(2, Math.max(0.5, Number(pace) || 0.9)),
      speech_sample_rate: sampleRate,
      output_audio_codec: 'mp3'
    };
    if (speaker || TTS_SPEAKER) body.speaker = speaker || TTS_SPEAKER;
    let r;
    try {
      r = await call('/text-to-speech', body);
    } catch (err) {
      // A speaker name from .env that this model doesn't know shouldn't silence the app.
      if (body.speaker && err.status === 400) {
        body.speaker = body.speaker === TTS_FALLBACK_SPEAKER ? undefined : TTS_FALLBACK_SPEAKER;
        if (!body.speaker) delete body.speaker;
        try { r = await call('/text-to-speech', body); }
        catch (e2) { if (!body.speaker) throw e2; delete body.speaker; r = await call('/text-to-speech', body); }
      } else throw err;
    }
    for (const a of r.audios || []) audios.push(a);
  }
  return { audios, mime: 'audio/mpeg', voice: voiceLang, borrowedVoice: voiceLang !== info.code };
}

// Remove any reasoning the model shows before its answer.
function stripThinking(s) {
  return String(s || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
}

export async function chat({ system, user, maxTokens = 4096, temperature = 0.2 }) {
  const r = await call('/v1/chat/completions', {
    model: CHAT_MODEL,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user }
    ],
    temperature,
    max_tokens: maxTokens * REASONING_BUDGET
  });
  const msg = r.choices && r.choices[0] && r.choices[0].message;
  return stripThinking(msg && msg.content);
}

// Pull the first JSON object or array out of a model reply.
export function extractJson(s) {
  const text = stripThinking(s).replace(/```(?:json)?/gi, '');
  const start = text.search(/[[{]/);
  if (start < 0) throw new Error('No JSON in reply');
  const open = text[start];
  const close = open === '{' ? '}' : ']';
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === open) depth++;
    else if (ch === close && --depth === 0) return JSON.parse(text.slice(start, i + 1));
  }
  throw new Error('Unclosed JSON in reply');
}

export async function chatJson(opts) {
  const reply = await chat(opts);
  try {
    return extractJson(reply);
  } catch {
    // One retry asking only for JSON.
    const again = await chat({ ...opts, user: opts.user + '\n\nReply with only the JSON, nothing else.' });
    return extractJson(again);
  }
}

// ---- Document AI: read a photo of a prescription ---------------------------------
// Submit the image, wait for the job, and return the text it found (markdown).
export async function readDocument({ data, mime = 'image/jpeg', filename = 'prescription.jpg', language = 'en-IN', timeoutMs = 90000 }) {
  requireKey();
  const headers = { 'api-subscription-key': process.env.SARVAM_API_KEY };
  const form = new FormData();
  form.append('file', new Blob([data], { type: mime }), filename);
  form.append('language', language);
  form.append('output_format', 'md');
  form.append('content_type', 'mixed');
  const fail = async (res) => {
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    const e = json && json.error;
    throw new ProviderError('Sarvam AI', res.status, (e && (e.message || e.code)) || (json && json.message) || text.slice(0, 200));
  };
  const sub = await fetch(BASE + '/doc-ai/v1/job/parse', { method: 'POST', headers, body: form });
  if (!sub.ok) await fail(sub);
  const { job_id: id } = await sub.json();
  if (!id) throw new ProviderError('Sarvam AI', 502, 'No job id for the prescription.');

  const until = Date.now() + timeoutMs;
  let status = 'pending';
  while (Date.now() < until) {
    await new Promise((r) => setTimeout(r, 1500));
    const st = await fetch(`${BASE}/doc-ai/v1/job/${id}/status`, { headers });
    if (!st.ok) await fail(st);
    status = String((await st.json()).status || '').toLowerCase();
    if (['completed', 'partially_completed', 'failed', 'rejected'].includes(status)) break;
  }
  if (!['completed', 'partially_completed'].includes(status)) {
    throw new ProviderError('Sarvam AI', 502, status === 'pending' || status === 'running' ? 'Reading the prescription took too long.' : `The prescription couldn’t be read (${status}).`);
  }
  const res = await fetch(`${BASE}/doc-ai/v1/job/${id}/results`, { headers });
  if (!res.ok) await fail(res);
  const out = await res.json();
  const blocks = [];
  for (const d of out.documents || []) for (const pg of d.pages || []) for (const b of pg.blocks || []) if (b.text) blocks.push(b.text);
  return blocks.join('\n').trim();
}
