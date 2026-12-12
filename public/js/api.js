// Small wrapper around the Saathi server's API.
// Errors carry `code` ('key_not_set', 'provider_error', ...) and `service`, so screens can explain them kindly.

export class ApiError extends Error {
  constructor(body, status) {
    super((body && body.message) || `Request failed (${status})`);
    this.code = (body && body.error) || 'server_error';
    this.service = body && body.service;
    this.envVar = body && body.envVar;
    this.status = status;
  }
}

const listeners = new Set();
export function onApiError(fn) { listeners.add(fn); return () => listeners.delete(fn); }

async function post(path, body) {
  let res;
  try {
    res = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
  } catch {
    const err = new ApiError({ error: 'offline', message: 'No internet connection right now.' }, 0);
    listeners.forEach((fn) => fn(err));
    throw err;
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new ApiError(json, res.status);
    listeners.forEach((fn) => fn(err));
    throw err;
  }
  return json;
}

export const api = {
  health: () => fetch('/api/health').then((r) => r.json()),
  transcribe: (audio, languages, extra = {}) => post('/api/transcribe', { audio, languages, ...extra }),
  translate: (text, target, source = 'auto') => post('/api/translate', { text, target, source }),
  speak: (text, language, pace, speaker) => post('/api/speak', { text, language, pace, speaker }),
  summarize: (transcript) => post('/api/summarize', { transcript }),
  parse: (kind, text, language) => post('/api/parse', { kind, text, language }),
  fix: (item, kind, correction) => post('/api/fix', { item, kind, correction }),
  prescription: (image, mime, plan) => post('/api/prescription', { image, mime, plan }),
  ask: (question, visits, profile, language, extra = {}) => post('/api/ask', { question, visits, profile, language, ...extra }),
  romanize: (texts) => post('/api/romanize', { texts }),
  localize: (texts, target) => post('/api/localize', { texts, target })
};
