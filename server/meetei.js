// Meetei Mayek (Manipuri) -> Bengali script, letter by letter, so the Bengali voice can read it.
// (Manipuri is also commonly written in Bengali script.) The language model translates
// instead of transliterating, so this is done with a fixed map, like Ol Chiki for Santali.
const CONS = {
  'ꯀ': 'ক', 'ꯁ': 'স', 'ꯂ': 'ল', 'ꯃ': 'ম', 'ꯄ': 'প', 'ꯅ': 'ন', 'ꯆ': 'চ', 'ꯇ': 'ত', 'ꯈ': 'খ', 'ꯉ': 'ঙ',
  'ꯊ': 'থ', 'ꯋ': 'ৱ', 'ꯌ': 'য়', 'ꯍ': 'হ', 'ꯐ': 'ফ', 'ꯒ': 'গ', 'ꯓ': 'ঝ', 'ꯔ': 'র', 'ꯕ': 'ব', 'ꯖ': 'জ',
  'ꯗ': 'দ', 'ꯘ': 'ঘ', 'ꯙ': 'ধ', 'ꯚ': 'ভ'
};
const FINAL = { 'ꯛ': 'ক্', 'ꯜ': 'ল্', 'ꯝ': 'ম্', 'ꯞ': 'প্', 'ꯟ': 'ন্', 'ꯠ': 'ত্', 'ꯡ': 'ং', 'ꯢ': 'ই' };
const SIGNS = { 'ꯣ': 'ো', 'ꯤ': 'ি', 'ꯥ': 'া', 'ꯦ': 'ে', 'ꯧ': 'ৌ', 'ꯨ': 'ু', 'ꯩ': 'ৈ' };
const INDEP = { 'ꯥ': 'আ', 'ꯤ': 'ই', 'ꯨ': 'উ', 'ꯦ': 'এ', 'ꯣ': 'ও', 'ꯩ': 'ঐ', 'ꯧ': 'ঔ' };

export function meeteiToBengali(text) {
  const ch = Array.from(String(text));
  let out = '';
  for (let i = 0; i < ch.length; i++) {
    const c = ch[i];
    const code = c.codePointAt(0);
    if (c === 'ꯑ') {                       // vowel carrier
      const n = ch[i + 1];
      if (INDEP[n]) { out += INDEP[n]; i++; } else out += 'অ';
    } else if (c === 'ꯏ') out += 'ই';
    else if (c === 'ꯎ') out += 'উ';
    else if (CONS[c]) out += CONS[c];
    else if (FINAL[c]) out += FINAL[c];
    else if (SIGNS[c]) out += SIGNS[c];
    else if (c === 'ꯪ') out += 'ং';
    else if (c === '꯭') out += '্';
    else if (c === '꯫') out += '।';
    else if (c === '꯬') { /* tone mark: not needed to read aloud */ }
    else if (code >= 0xABF0 && code <= 0xABF9) out += String(code - 0xABF0);
    else out += c;
  }
  return out;
}
