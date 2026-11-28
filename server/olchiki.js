// Ol Chiki (Santali) -> Devanagari, letter by letter, so the Hindi voice can read Santali aloud.
// The language model leaves Ol Chiki unchanged, and the alphabet is small enough to map directly.
const CONS = {
  'ᱛ': 'त', 'ᱜ': 'ग', 'ᱝ': 'ङ', 'ᱞ': 'ल', 'ᱠ': 'क', 'ᱡ': 'ज', 'ᱢ': 'म', 'ᱣ': 'व', 'ᱥ': 'स', 'ᱦ': 'ह',
  'ᱧ': 'ञ', 'ᱨ': 'र', 'ᱪ': 'च', 'ᱫ': 'द', 'ᱬ': 'ण', 'ᱭ': 'य', 'ᱯ': 'प', 'ᱰ': 'ड', 'ᱱ': 'न', 'ᱲ': 'ड़',
  'ᱴ': 'ट', 'ᱵ': 'ब', 'ᱶ': 'व'
};
// [on its own, after a consonant]
const VOWELS = { 'ᱟ': ['आ', 'ा'], 'ᱤ': ['इ', 'ि'], 'ᱩ': ['उ', 'ु'], 'ᱮ': ['ए', 'े'], 'ᱳ': ['ओ', 'ो'], 'ᱚ': ['ओ', 'ो'] };
const ASPIRATE = { 'क': 'ख', 'ग': 'घ', 'च': 'छ', 'ज': 'झ', 'ट': 'ठ', 'ड': 'ढ', 'त': 'थ', 'द': 'ध', 'प': 'फ', 'ब': 'भ' };
const HALANT = '्';

export function olChikiToDevanagari(text) {
  let out = '';
  let pending = false;          // last thing written was a bare consonant
  for (const ch of String(text)) {
    const code = ch.codePointAt(0);
    if (CONS[ch]) {
      if (pending) out += HALANT;
      out += CONS[ch];
      pending = true;
    } else if (ch === 'ᱷ') {    // aspiration mark: ब + ᱷ = भ
      const last = out.slice(-1);
      if (pending && ASPIRATE[last]) out = out.slice(0, -1) + ASPIRATE[last];
      else { if (pending) out += HALANT; out += 'ह'; pending = true; }
    } else if (VOWELS[ch]) {
      out += VOWELS[ch][pending ? 1 : 0];
      pending = false;
    } else if (ch === 'ᱸ') {    // nasal
      out += 'ं';
    } else if (code >= 0x1C78 && code <= 0x1C7F) {
      // length and glottal marks: no Devanagari equivalent needed for reading aloud
    } else if (code >= 0x1C50 && code <= 0x1C59) {
      out += String(code - 0x1C50);
      pending = false;
    } else {
      out += ch;                 // spaces, punctuation, other scripts
      pending = false;
    }
  }
  return out;
}
