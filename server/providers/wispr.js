// Wispr Flow speech-to-text (REST).
// Docs: https://api-docs.wisprflow.ai/rest_api_transcribe.md
// Expects base64-encoded 16 kHz WAV audio, at most 25 MB or 6 minutes.
import { KeyNotSetError, ProviderError } from './errors.js';
import { toWispr, toIso } from '../languages.js';

const DEFAULT_LANGS = ['hi', 'bn', 'mr', 'ta', 'te', 'kn', 'gu', 'en'];

const ENDPOINT = process.env.WISPR_API_URL || 'https://platform-api.wisprflow.ai/api/v1/dash/api';

// Words Wispr is likely to mishear in a clinic: common Indian generic and brand names.
export const MEDICINE_DICTIONARY = [
  'Metformin', 'Glimepiride', 'Gliclazide', 'Sitagliptin', 'Vildagliptin', 'Teneligliptin', 'Insulin',
  'Amlodipine', 'Telmisartan', 'Losartan', 'Atenolol', 'Metoprolol', 'Hydrochlorothiazide', 'Cilnidipine',
  'Atorvastatin', 'Rosuvastatin', 'Aspirin', 'Clopidogrel', 'Ecosprin', 'Thyronorm', 'Levothyroxine',
  'Pantoprazole', 'Omeprazole', 'Paracetamol', 'Dolo', 'Calcium', 'Vitamin D3', 'Shelcal', 'HbA1c',
  'Glycomet', 'Telma', 'Amlong', 'Saathi'
];

export function isConfigured() {
  return Boolean(process.env.WISPR_API_KEY);
}

async function post(body) {
  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${process.env.WISPR_API_KEY}`
    },
    body: JSON.stringify(body)
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { ok: res.ok, status: res.status, json, text };
}

/**
 * Transcribe one utterance or one chunk of a visit.
 * @param {object} opts
 * @param {string} opts.audio base64 WAV, 16 kHz mono
 * @param {string[]} [opts.languages] ISO 639-1 codes the speaker may use
 * @param {string[]} [opts.dictionary] extra words to help recognition
 * @param {string} [opts.userName]
 */
export async function transcribe({ audio, languages, dictionary = [], userName }) {
  if (!isConfigured()) throw new KeyNotSetError('Wispr Flow', 'WISPR_API_KEY');
  if (!audio || typeof audio !== 'string') throw new ProviderError('Wispr Flow', 400, 'No audio was sent');

  const langs = (Array.isArray(languages) && languages.length ? languages : DEFAULT_LANGS).map(toWispr);
  const context = {
    app: { name: 'Saathi', type: 'other' },
    dictionary_context: [...MEDICINE_DICTIONARY, ...dictionary].slice(0, 200)
  };
  if (userName) context.user_first_name = userName;

  let r = await post({ audio, language: langs, context });

  // The OpenAPI spec and the prose docs differ on where `language` goes.
  // If the first shape is rejected, retry once with the legacy `properties` shape.
  if (!r.ok && (r.status === 400 || r.status === 422)) {
    r = await post({
      audio,
      properties: { language: langs[0], app_type: 'other', dictionary: context.dictionary_context }
    });
  }

  if (!r.ok) {
    const detail = (r.json && (r.json.detail || r.json.message || r.json.error)) || r.text.slice(0, 200);
    throw new ProviderError('Wispr Flow', r.status, typeof detail === 'string' ? detail : JSON.stringify(detail));
  }

  const body = r.json || {};
  return {
    text: (body.text || '').trim(),
    language: toIso(body.detected_language || langs[0]),
    id: body.id || null,
    ms: body.total_time || null
  };
}
