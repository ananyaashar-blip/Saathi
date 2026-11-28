// Languages Saathi supports in the first prototype.
// `iso` is what Wispr Flow expects (ISO 639-1), `sarvam` is Sarvam AI's BCP-47 code.
export const LANGUAGES = [
  { iso: 'hi', sarvam: 'hi-IN', name: 'Hindi', native: 'हिंदी' },
  { iso: 'kn', sarvam: 'kn-IN', name: 'Kannada', native: 'ಕನ್ನಡ' },
  { iso: 'ta', sarvam: 'ta-IN', name: 'Tamil', native: 'தமிழ்' },
  { iso: 'te', sarvam: 'te-IN', name: 'Telugu', native: 'తెలుగు' },
  { iso: 'en', sarvam: 'en-IN', name: 'English', native: 'English' }
];

export const ISO_CODES = LANGUAGES.map((l) => l.iso);

export function toSarvam(code) {
  if (!code) return 'hi-IN';
  const c = String(code).toLowerCase();
  const hit = LANGUAGES.find((l) => l.iso === c || l.sarvam.toLowerCase() === c || c.startsWith(l.iso + '-'));
  return hit ? hit.sarvam : 'hi-IN';
}

export function toIso(code) {
  if (!code) return 'hi';
  const c = String(code).toLowerCase();
  const hit = LANGUAGES.find((l) => l.iso === c || l.sarvam.toLowerCase() === c || c.startsWith(l.iso + '-'));
  return hit ? hit.iso : c.slice(0, 2);
}

export function languageName(code) {
  const iso = toIso(code);
  const hit = LANGUAGES.find((l) => l.iso === iso);
  return hit ? hit.name : 'Hindi';
}
