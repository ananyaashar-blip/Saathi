// Stand-in for Wispr Flow and Sarvam AI, used only by tests.
// Run: node test/mock-providers.js  (listens on MOCK_PORT, default 4999)
import http from 'node:http';

const answers = [
  ['मेरा नाम लक्ष्मी है।', 'hi'],
  ['शुगर और BP के लिए।', 'hi'], ['हाँ', 'hi'],
  ['सुबह आठ बजे नाश्ता और रात को साढ़े आठ बजे खाना', 'hi'], ['हाँ', 'hi'],
  ['एक बजे', 'hi'], ['हाँ', 'hi'],
  ['दस बजे', 'hi'], ['हाँ', 'hi'],
  ['मेरा बेटा रवि', 'hi'], ['हाँ', 'hi'],
  ['हे साथी', 'hi'], ['हाँ', 'hi']
];
let n = 0;

function reply(res, obj, status = 200) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(obj));
}

// Rough Devanagari -> Latin, only so previews look real without calling the AI.
const V = { 'अ': 'a', 'आ': 'aa', 'इ': 'i', 'ई': 'ee', 'उ': 'u', 'ऊ': 'oo', 'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au', 'ऋ': 'ri' };
const M = { 'ा': 'aa', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ृ': 'ri', 'ॉ': 'o' };
const C = { 'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'n', 'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ञ': 'n', 'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n', 'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n', 'प': 'p', 'फ': 'ph', 'ब': 'b', 'भ': 'bh', 'म': 'm', 'य': 'y', 'र': 'r', 'ल': 'l', 'व': 'v', 'श': 'sh', 'ष': 'sh', 'स': 's', 'ह': 'h', 'ड़': 'd', 'ढ़': 'dh', 'क़': 'q', 'ख़': 'kh', 'ग़': 'g', 'ज़': 'z', 'फ़': 'f' };
function roughLatin(text) {
  const ch = Array.from(String(text).normalize('NFC'));
  let out = '';
  for (let i = 0; i < ch.length; i++) {
    let c = ch[i];
    if (ch[i + 1] === '़') { c += '़'; i++; }
    if (C[c] !== undefined) {
      out += C[c];
      const n = ch[i + 1];
      const wordEnd = !n || !/[\u0900-\u097F]/.test(n) || n === '।';
      if (M[n]) { out += M[n]; i++; } else if (n === '्') { i++; } else if (!wordEnd && !(C[ch[i + 2]] === undefined && M[ch[i + 2]] === undefined && n !== 'ं')) { out += 'a'; } else if (!wordEnd) out += 'a';
    } else if (V[c]) out += V[c];
    else if (c === 'ं' || c === 'ँ') out += 'n';
    else if (c === 'ः') out += 'h';
    else if (c === '।') out += '.';
    else out += c;
  }
  return out;
}

function chatFor(system, user) {
  if (system.includes('medical note-taker')) {
    return JSON.stringify({ complaint: 'High sugar, dizziness at night', duration: '2 weeks', diagnosis: 'Diabetes', advice: 'Walk daily',
      medicines: [{ name: 'Metformin', dose: '500 mg', amount: '1 tablet', meals: ['breakfast', 'dinner'], food: 'after', days: 30, purpose: 'Keeps sugar down', unclear: false },
                  { name: 'Amlodipine', dose: null, amount: '1 tablet', meals: ['bedtime'], food: 'any', days: 30, purpose: 'For BP', unclear: true }],
      tests: [{ name: 'HbA1c blood test', by: null }], follow_up: null });
  }
  if (system.includes('update one item')) return JSON.stringify({ dose: '5 mg', unclear: false });
  if (system.includes('kind companion')) return 'आपकी अगली मुलाक़ात की तारीख़ अभी तय नहीं है।';
  if (system.startsWith('Romanize')) return JSON.stringify(JSON.parse(user).map(roughLatin));
  if (system.startsWith('Translate each English string')) return JSON.stringify(JSON.parse(user).map((t) => `ta:${t}`));
  if (system.includes('when they usually eat their meals')) return '{"value":{"breakfast":"08:00","lunch":null,"dinner":"20:30"},"display":"नाश्ता 8 बजे, रात 8:30"}';
  if (system.includes('who usually takes care of them')) return '{"value":"Ravi (son)","display":"रवि (बेटा)"}';
  if (system.includes('asked their name')) return '<think>hmm</think>{"value":"Lakshmi","display":"लक्ष्मी"}';
  if (system.includes('breakfast')) return '{"value":"08:00","display":"सुबह 8 बजे"}';
  if (system.includes('lunch')) return '{"value":"13:00","display":"दोपहर 1 बजे"}';
  if (system.includes('dinner')) return '{"value":"20:30","display":"रात 8:30"}';
  if (system.includes('go to sleep')) return '{"value":"22:00","display":"रात 10 बजे"}';
  if (system.includes('who in the family')) return '{"value":"Ravi (son)","display":"रवि (बेटा)"}';
  if (system.includes('regularly see a doctor')) return '{"value":"Diabetes, high BP","display":"शुगर, BP"}';
  return '{"value":"ok"}';
}

http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    if (req.url === '/speech-to-text' && process.env.MOCK_STT_FAIL) return reply(res, { error: { message: 'Insufficient credits', code: 'insufficient_quota' } }, 429);
    if (req.url === '/speech-to-text') {
      if (!req.headers['api-subscription-key']) return reply(res, { error: { message: 'no key' } }, 403);
      if (!String(req.headers['content-type']).includes('multipart/form-data') || !body.includes('saaras')) return reply(res, { error: { message: 'bad form' } }, 400);
      const [text, lang] = answers[Math.min(n, answers.length - 1)];
      n++;
      return reply(res, { request_id: 'x', transcript: n > answers.length ? 'Doctor said take Metformin 500 after breakfast and dinner. Amlodipine at night.' : text, language_code: lang + '-IN', language_probability: 0.9 });
    }
    const b = body ? JSON.parse(body) : {};
    if (req.url.includes('/dash/api')) {
      if (!req.headers.authorization) return reply(res, { detail: 'no auth' }, 401);
      const [text, lang] = answers[Math.min(n, answers.length - 1)];
      n++;
      return reply(res, { id: 'x', text: n > answers.length ? 'Doctor said take Metformin 500 after breakfast and dinner. Amlodipine at night.' : text, detected_language: lang, total_time: 100 });
    }
    if (!req.headers['api-subscription-key']) return reply(res, { error: { message: 'no key' } }, 403);
    if (req.url === '/translate') return reply(res, { translated_text: `[${b.target_language_code}] ${b.input}`, source_language_code: 'en-IN' });
    if (req.url === '/text-to-speech') return reply(res, { request_id: 'x', audios: [] });
    if (req.url === '/v1/chat/completions') {
      const m = b.messages || [];
      return reply(res, { choices: [{ message: { role: 'assistant', content: chatFor(m[0].content, m[1].content) } }] });
    }
    reply(res, { error: 'nope' }, 404);
  });
}).listen(Number(process.env.MOCK_PORT) || 4999, () => console.log('mock providers up'));
