// Run with: npm test
process.env.NODE_ENV = 'test';
delete process.env.WISPR_API_KEY;
delete process.env.SARVAM_API_KEY;

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guessTime, guessMeals, normalizePlan } from '../server/assistant.js';
import { extractJson, splitText } from '../server/providers/sarvam.js';
import { toSarvam, toIso, LANGUAGES, lang } from '../server/languages.js';
import app from '../server/index.js';

test('guesses meal times from spoken Hindi and English', () => {
  assert.equal(guessTime('आठ बजे', 'breakfast'), '08:00');
  assert.equal(guessTime('एक बजे', 'lunch'), '13:00');
  assert.equal(guessTime('साढ़े आठ बजे', 'dinner'), '20:30');
  assert.equal(guessTime('around 10', 'sleep'), '22:00');
});

test('pulls JSON out of a model reply with thinking around it', () => {
  assert.deepEqual(extractJson('<think>let me see</think>Sure: ```json\n{"value": "13:00"}\n```'), { value: '13:00' });
});

test('splits long text at sentence ends', () => {
  const parts = splitText('One. Two. Three.', 9);
  assert.ok(parts.length >= 2);
  assert.ok(parts.every((p) => p.length <= 9));
});

test('marks medicines without a clear dose as unclear', () => {
  const plan = normalizePlan({ medicines: [{ name: 'Amlodipine', dose: null, meals: ['bedtime'] }] });
  assert.equal(plan.medicines[0].unclear, true);
});

test('maps language codes between Wispr and Sarvam', () => {
  assert.equal(toSarvam('kn'), 'kn-IN');
  assert.equal(toIso('ta-IN'), 'ta');
});

test('starts without keys and says which key is missing', async () => {
  const server = app.listen(0);
  const port = server.address().port;
  try {
    const health = await (await fetch(`http://localhost:${port}/api/health`)).json();
    assert.equal(health.services.transcription.ready, false);
    const r = await fetch(`http://localhost:${port}/api/transcribe`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"audio":"x"}' });
    assert.equal(r.status, 503);
    assert.equal((await r.json()).error, 'key_not_set');
    const rx = await fetch(`http://localhost:${port}/api/prescription`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"image":"x"}' });
    assert.equal(rx.status, 503);
    const page = await fetch(`http://localhost:${port}/`);
    assert.match(await page.text(), /Saathi/);
  } finally {
    server.close();
  }
});

test('splits WAV audio longer than Sarvam’s 30-second limit', async () => {
  const { splitWav } = await import('../server/providers/sarvam.js');
  const rate = 16000, seconds = 70;
  const data = Buffer.alloc(rate * 2 * seconds);
  const head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVE', 8);
  head.write('fmt ', 12); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34);
  head.write('data', 36); head.writeUInt32LE(data.length, 40);
  const pieces = splitWav(Buffer.concat([head, data]));
  assert.equal(pieces.length, 3);
  assert.ok(pieces.every((p) => p.readUInt32LE(40) <= rate * 2 * 28));
});

test('keeps one entry per medicine, the most complete one', () => {
  const plan = normalizePlan({ medicines: [
    { name: 'Metformin', dose: '500 mg', meals: ['dinner'] },
    { name: 'metformin', dose: '500 mg', meals: ['breakfast', 'dinner'] }
  ] });
  assert.equal(plan.medicines.length, 1);
  assert.deepEqual(plan.medicines[0].meals, ['breakfast', 'dinner']);
});

test('covers the 22 scheduled languages plus English', () => {
  assert.equal(LANGUAGES.length, 23);
  assert.equal(toSarvam('od'), 'od-IN');
  assert.equal(toIso('or'), 'od');
  assert.equal(lang('sat').voice, 'hi');
  assert.equal(lang('ur').voiceScript, 'Devanagari');
  assert.equal(lang('unknown'), null);
});

test('reads several meal times from one answer and leaves the rest empty', () => {
  assert.deepEqual(guessMeals('नाश्ता आठ बजे, दोपहर एक बजे और रात को साढ़े आठ'), { breakfast: '08:00', lunch: '13:00', dinner: '20:30' });
  assert.equal(guessMeals('8 baje aur 1 baje').dinner, null);
});

test('script and translation helpers say the key is missing without one', async () => {
  const server = app.listen(0);
  const port = server.address().port;
  try {
    for (const path of ['/api/romanize', '/api/localize']) {
      const r = await fetch(`http://localhost:${port}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"texts":["आप कैसे हैं?"],"target":"ta"}' });
      assert.equal(r.status, 503);
    }
  } finally {
    server.close();
  }
});

test('every built sample has all its lines and recordings', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const dir = path.join(process.cwd(), 'public', 'samples');
  const script = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'scripts', 'sample-script.json'), 'utf8'));
  const keys = Object.keys(script.strings.en);
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
  assert.ok(files.includes('en.json') && files.includes('hi.json'));
  for (const f of files) {
    const s = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    for (const k of keys) assert.ok(s.text[k], `${f} is missing ${k}`);
    for (const [k, url] of Object.entries(s.audio)) assert.ok(fs.existsSync(path.join(process.cwd(), 'public', url)), `${f} ${k} audio missing`);
    for (const m of ['Metformin', 'Glimepiride', 'Amlodipine']) assert.ok(Object.values(s.text).join(' ').includes(m), `${f} lost ${m}`);
  }
});

test('hears every everyday way of saying yes', async () => {
  globalThis.localStorage = globalThis.localStorage || { getItem: () => null, setItem: () => {} };
  const { intentOf } = await import('../public/js/i18n.js');
  for (const w of ['haan', 'Haan ji', 'ji haan', 'ji', 'theek hai', 'yes', 'हाँ जी', 'जी', 'ठीक है', 'হ্যাঁ', 'ஆமாம்', 'ಹೌದು', 'అవును']) assert.equal(intentOf(w), 'yes', w);
  for (const w of ['nahi', 'नहीं', 'ji nahi']) assert.equal(intentOf(w), 'no', w);
  assert.equal(intentOf('8 baje'), 'other');
});
