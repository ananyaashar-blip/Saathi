// Sarvam AI: translation (Mayura / Sarvam-Translate), text-to-speech (Bulbul) and chat (Sarvam LLM).
// Docs: https://docs.sarvam.ai
import { KeyNotSetError, ProviderError } from './errors.js';
import { toSarvam } from '../languages.js';

const BASE = process.env.SARVAM_API_URL || 'https://api.sarvam.ai';
const CHAT_MODEL = process.env.SARVAM_CHAT_MODEL || 'sarvam-105b';
const TTS_MODEL = process.env.SARVAM_TTS_MODEL || 'bulbul:v3';
const TTS_SPEAKER = process.env.SARVAM_TTS_SPEAKER || '';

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

export async function translate({ text, source = 'auto', target, mode = 'modern-colloquial' }) {
  const src = source === 'auto' ? 'auto' : toSarvam(source);
  const tgt = toSarvam(target);
  if (src === tgt) return { text, source: src };
  const pieces = splitText(text, 900);
  const out = [];
  let detected = src;
  for (const piece of pieces) {
    const r = await call('/translate', {
      input: piece,
      source_language_code: src,
      target_language_code: tgt,
      model: 'mayura:v1',
      mode
    });
    out.push(r.translated_text || '');
    if (r.source_language_code) detected = r.source_language_code;
  }
  return { text: out.join(' '), source: detected };
}

export async function speak({ text, language, pace = 0.9 }) {
  const pieces = splitText(text, 1500);
  const audios = [];
  for (const piece of pieces) {
    const body = {
      text: piece,
      language_code: toSarvam(language),
      model: TTS_MODEL,
      pace: Math.min(2, Math.max(0.5, Number(pace) || 0.9)),
      speech_sample_rate: 22050,
      output_audio_codec: 'mp3'
    };
    if (TTS_SPEAKER) body.speaker = TTS_SPEAKER;
    let r;
    try {
      r = await call('/text-to-speech', body);
    } catch (err) {
      // A speaker name from .env that this model doesn't know shouldn't silence the app.
      if (body.speaker && err.status === 400) {
        delete body.speaker;
        r = await call('/text-to-speech', body);
      } else throw err;
    }
    for (const a of r.audios || []) audios.push(a);
  }
  return { audios, mime: 'audio/mpeg' };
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
    max_tokens: maxTokens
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
