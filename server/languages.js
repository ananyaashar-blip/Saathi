// The 22 scheduled languages of India, plus English.
// `code` is Saathi's own short code (Sarvam's code without "-IN").
// `wispr` is the ISO 639 code Wispr Flow expects (only used if Wispr is chosen).
// `voice` is the Bulbul voice language used to speak it: Bulbul v3 covers 10 Indian
// languages + English, so the rest borrow the closest voice. `voiceScript` marks languages
// whose text must be rewritten into that voice's script before speaking.
export const LANGUAGES = [
  { code: 'as', name: 'Assamese', native: 'অসমীয়া', voice: 'bn' },
  { code: 'bn', name: 'Bengali', native: 'বাংলা', voice: 'bn' },
  { code: 'brx', name: 'Bodo', native: 'बड़ो', voice: 'hi' },
  { code: 'doi', name: 'Dogri', native: 'डोगरी', voice: 'hi' },
  { code: 'gu', name: 'Gujarati', native: 'ગુજરાતી', voice: 'gu' },
  { code: 'hi', name: 'Hindi', native: 'हिंदी', voice: 'hi' },
  { code: 'kn', name: 'Kannada', native: 'ಕನ್ನಡ', voice: 'kn' },
  { code: 'ks', name: 'Kashmiri', native: 'کٲشُر', voice: 'hi', voiceScript: 'Devanagari' },
  { code: 'kok', name: 'Konkani', native: 'कोंकणी', voice: 'mr' },
  { code: 'mai', name: 'Maithili', native: 'मैथिली', voice: 'hi' },
  { code: 'ml', name: 'Malayalam', native: 'മലയാളം', voice: 'ml' },
  { code: 'mni', name: 'Manipuri', native: 'ꯃꯩꯇꯩꯂꯣꯟ', voice: 'bn', voiceScript: 'Bengali' },
  { code: 'mr', name: 'Marathi', native: 'मराठी', voice: 'mr' },
  { code: 'ne', name: 'Nepali', native: 'नेपाली', voice: 'hi' },
  { code: 'od', name: 'Odia', native: 'ଓଡ଼ିଆ', voice: 'od', wispr: 'or' },
  { code: 'pa', name: 'Punjabi', native: 'ਪੰਜਾਬੀ', voice: 'pa' },
  { code: 'sa', name: 'Sanskrit', native: 'संस्कृतम्', voice: 'hi' },
  { code: 'sat', name: 'Santali', native: 'ᱥᱟᱱᱛᱟᱲᱤ', voice: 'hi', voiceScript: 'Devanagari' },
  { code: 'sd', name: 'Sindhi', native: 'سنڌي', voice: 'hi', voiceScript: 'Devanagari' },
  { code: 'ta', name: 'Tamil', native: 'தமிழ்', voice: 'ta' },
  { code: 'te', name: 'Telugu', native: 'తెలుగు', voice: 'te' },
  { code: 'ur', name: 'Urdu', native: 'اردو', voice: 'hi', voiceScript: 'Devanagari' },
  { code: 'en', name: 'English', native: 'English', voice: 'en' }
].map((l) => ({ ...l, sarvam: `${l.code}-IN`, wispr: l.wispr || l.code }));

export const CODES = LANGUAGES.map((l) => l.code);

// Mayura (colloquial, code-mixed translation) covers these; the rest use Sarvam-Translate.
export const MAYURA = new Set(['hi', 'bn', 'gu', 'kn', 'ml', 'mr', 'od', 'pa', 'ta', 'te', 'en']);

const ALIASES = { or: 'od', gom: 'kok', ori: 'od' };

export function lang(code) {
  if (!code) return LANGUAGES.find((l) => l.code === 'hi');
  let c = String(code).toLowerCase().replace(/_/g, '-');
  if (c.endsWith('-in')) c = c.slice(0, -3);
  c = ALIASES[c] || c;
  return LANGUAGES.find((l) => l.code === c) || LANGUAGES.find((l) => l.code === c.split('-')[0]) || null;
}

export function toSarvam(code) {
  const l = lang(code);
  return l ? l.sarvam : 'hi-IN';
}

// Saathi's short code (kept for older callers that called it ISO).
export function toIso(code) {
  const l = lang(code);
  return l ? l.code : 'hi';
}

export function toWispr(code) {
  const l = lang(code);
  return l ? l.wispr : 'hi';
}

export function languageName(code) {
  const l = lang(code);
  return l ? l.name : 'Hindi';
}
