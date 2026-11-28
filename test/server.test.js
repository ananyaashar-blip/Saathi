// Run with: npm test
process.env.NODE_ENV = 'test';
delete process.env.WISPR_API_KEY;
delete process.env.SARVAM_API_KEY;

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guessTime, normalizePlan } from '../server/assistant.js';
import { extractJson, splitText } from '../server/providers/sarvam.js';
import { toSarvam, toIso } from '../server/languages.js';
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
    const page = await fetch(`http://localhost:${port}/`);
    assert.match(await page.text(), /Saathi/);
  } finally {
    server.close();
  }
});
