// Offline romanisation: any Indian script -> everyday Latin letters ("आप कैसे हैं?" -> "aap kaise hain?").
// Used for the script toggle when Sarvam isn't available, so the toggle always works.
// Brahmic scripts (Devanagari, Bengali, Gurmukhi, Gujarati, Odia, Tamil, Telugu, Kannada, Malayalam)
// share one layout, so each is shifted onto Devanagari and read with one table.

const BLOCKS = [0x0900, 0x0980, 0x0A00, 0x0A80, 0x0B00, 0x0B80, 0x0C00, 0x0C80, 0x0D00];
const CONS = {
  'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'n', 'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ञ': 'n',
  'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n', 'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n', 'ऩ': 'n',
  'प': 'p', 'फ': 'ph', 'ब': 'b', 'भ': 'bh', 'म': 'm', 'य': 'y', 'र': 'r', 'ऱ': 'r', 'ल': 'l', 'ळ': 'l', 'ऴ': 'zh',
  'व': 'v', 'श': 'sh', 'ष': 'sh', 'स': 's', 'ह': 'h',
  'क़': 'q', 'ख़': 'kh', 'ग़': 'g', 'ज़': 'z', 'ड़': 'r', 'ढ़': 'rh', 'फ़': 'f', 'य़': 'y'
};
const VOWELS = { 'अ': 'a', 'आ': 'aa', 'इ': 'i', 'ई': 'ee', 'उ': 'u', 'ऊ': 'oo', 'ऋ': 'ri', 'ऎ': 'e', 'ए': 'e', 'ऐ': 'ai', 'ऒ': 'o', 'ओ': 'o', 'औ': 'au', 'ऑ': 'o', 'ऍ': 'e' };
const SIGNS = { 'ा': 'aa', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo', 'ृ': 'ri', 'ॆ': 'e', 'े': 'e', 'ै': 'ai', 'ॊ': 'o', 'ो': 'o', 'ौ': 'au', 'ॉ': 'o', 'ॅ': 'e', 'ॗ': 'au' };
const VIRAMA = '्', NUKTA = '़';
// Scripts that drop the final "a" the way Hindi does (kamal, not kamala).
const DROPS_SCHWA = new Set(['hi', 'mr', 'ne', 'mai', 'doi', 'brx', 'sa', 'kok', 'pa', 'gu', 'bn', 'as', 'en']);

function toDevanagari(ch) {
  const c = ch.codePointAt(0);
  // Script-specific letters with no Devanagari twin.
  if (c === 0x09F0) return 'र';          // Assamese ra
  if (c === 0x09F1) return 'व';          // Assamese wa
  if (c === 0x0B83) return 'ः';          // Tamil aytham
  if (c >= 0x0D7A && c <= 0x0D7F) return ({ 0x0D7A: 'ण्', 0x0D7B: 'न्', 0x0D7C: 'र्', 0x0D7D: 'ल्', 0x0D7E: 'ळ्', 0x0D7F: 'क्' })[c];
  for (const base of BLOCKS) if (c >= base && c < base + 0x80) return String.fromCodePoint(c - base + 0x0900);
  return ch;
}

function brahmic(text, lang) {
  // Normalise to Devanagari letters, joining nukta forms.
  let chars = Array.from(text.normalize('NFC')).map(toDevanagari).join('');
  chars = Array.from(chars);
  const merged = [];
  for (let i = 0; i < chars.length; i++) {
    if (chars[i + 1] === NUKTA && CONS[chars[i] + NUKTA]) { merged.push(chars[i] + NUKTA); i++; }
    else if (chars[i] !== NUKTA) merged.push(chars[i]);
  }
  const isLetter = (x) => x && (CONS[x] || VOWELS[x] || SIGNS[x] || x === VIRAMA || x === 'ं' || x === 'ँ');
  const drops = DROPS_SCHWA.has(lang);
  let out = '';
  let syllable = 0;                      // position in the word, for Hindi-style schwa dropping
  for (let i = 0; i < merged.length; i++) {
    const x = merged[i];
    if (CONS[x]) {
      out += CONS[x];
      const n = merged[i + 1];
      if (SIGNS[n]) { out += SIGNS[n]; i++; }
      else if (n === VIRAMA) { i++; continue; }
      else {
        const wordEnd = !isLetter(n);
        // "rakhti", "sakte": drop the middle "a" when the next consonant carries its own vowel.
        const n2 = merged[i + 2];
        const dropMiddle = drops && syllable > 0 && CONS[n] && SIGNS[n2] && !wordEnd;
        if (!(drops && wordEnd && syllable > 0) && !dropMiddle) out += 'a';
      }
      syllable++;
    } else if (VOWELS[x]) { out += VOWELS[x]; syllable++; }
    else if (SIGNS[x]) out += SIGNS[x];
    else if (x === 'ं' || x === 'ँ') out += /^[pbm]/.test(CONS[merged[i + 1]] || '') ? 'm' : 'n';
    else if (x === 'ः') out += 'h';
    else if (x === 'ॐ') out += 'om';
    else if (x === '।' || x === '॥') out += '.';
    else if (x >= '०' && x <= '९') out += String(x.codePointAt(0) - 0x0966);
    else { out += x; syllable = 0; }
  }
  // Casual spelling: final "ee"/"oo" are usually typed "i"/"u" (Lakshmi ji, karu).
  out = out.replace(/een\b/g, 'in').replace(/ee\b/g, 'i').replace(/oo\b/g, 'u');
  // Hindi-style everyday spellings: liye, gaye, karein, mein.
  if (drops) out = out.replace(/ie\b/g, 'iye').replace(/ae\b/g, 'aye').replace(/([^aeiou])en\b/g, '$1ein');
  return out;
}

const ARABIC = {
  'ا': 'a', 'آ': 'aa', 'أ': 'a', 'إ': 'i', 'ب': 'b', 'پ': 'p', 'ت': 't', 'ٹ': 't', 'ث': 's', 'ج': 'j', 'چ': 'ch', 'ح': 'h',
  'خ': 'kh', 'د': 'd', 'ڈ': 'd', 'ذ': 'z', 'ر': 'r', 'ڑ': 'r', 'ز': 'z', 'ژ': 'zh', 'س': 's', 'ش': 'sh', 'ص': 's', 'ض': 'z',
  'ط': 't', 'ظ': 'z', 'ع': '', 'غ': 'gh', 'ف': 'f', 'ق': 'q', 'ک': 'k', 'ك': 'k', 'گ': 'g', 'ل': 'l', 'م': 'm', 'ن': 'n',
  'ں': 'n', 'و': 'o', 'ؤ': 'o', 'ہ': 'h', 'ھ': 'h', 'ۃ': 'h', 'ة': 'h', 'ء': '', 'ی': 'i', 'ي': 'i', 'ئ': 'i', 'ے': 'e', 'ۓ': 'e',
  'َ': 'a', 'ِ': 'i', 'ُ': 'u', 'ٰ': 'a', 'ٔ': '', 'ّ': '', 'ْ': '', '۔': '.', '،': ',', '؟': '?',
  // Sindhi and Kashmiri letters
  'ٻ': 'b', 'ڀ': 'bh', 'ٺ': 'th', 'ٽ': 't', 'ٿ': 'th', 'ڄ': 'j', 'ڃ': 'n', 'ڇ': 'chh', 'ڊ': 'd', 'ڌ': 'dh', 'ڍ': 'd', 'ڏ': 'd',
  'ڙ': 'r', 'ڦ': 'ph', 'ڪ': 'k', 'ڳ': 'g', 'ڱ': 'n', 'ڻ': 'n', 'ۄ': 'o', 'ٲ': 'a', 'ۆ': 'o', 'ێ': 'e'
};
function arabic(text) {
  let out = '';
  for (const ch of text) {
    const c = ch.codePointAt(0);
    if (ARABIC[ch] !== undefined) out += ARABIC[ch];
    else if (c >= 0x06F0 && c <= 0x06F9) out += String(c - 0x06F0);
    else if (c >= 0x0660 && c <= 0x0669) out += String(c - 0x0660);
    else out += ch;
  }
  return out;
}

const OLCHIKI = {
  'ᱚ': 'o', 'ᱛ': 't', 'ᱜ': 'g', 'ᱝ': 'ng', 'ᱞ': 'l', 'ᱟ': 'a', 'ᱠ': 'k', 'ᱡ': 'j', 'ᱢ': 'm', 'ᱣ': 'w', 'ᱤ': 'i', 'ᱥ': 's',
  'ᱦ': 'h', 'ᱧ': 'ny', 'ᱨ': 'r', 'ᱩ': 'u', 'ᱪ': 'c', 'ᱫ': 'd', 'ᱬ': 'n', 'ᱭ': 'y', 'ᱮ': 'e', 'ᱯ': 'p', 'ᱰ': 'd', 'ᱱ': 'n',
  'ᱲ': 'r', 'ᱳ': 'o', 'ᱴ': 't', 'ᱵ': 'b', 'ᱶ': 'w', 'ᱷ': 'h', 'ᱸ': 'n', '᱾': '.', '᱿': '.'
};
function olchiki(text) {
  let out = '';
  for (const ch of text) {
    const c = ch.codePointAt(0);
    if (OLCHIKI[ch] !== undefined) out += OLCHIKI[ch];
    else if (c >= 0x1C50 && c <= 0x1C59) out += String(c - 0x1C50);
    else if (c >= 0x1C78 && c <= 0x1C7D) out += '';
    else out += ch;
  }
  return out;
}

const MEETEI = {
  'ꯀ': 'k', 'ꯁ': 's', 'ꯂ': 'l', 'ꯃ': 'm', 'ꯄ': 'p', 'ꯅ': 'n', 'ꯆ': 'ch', 'ꯇ': 't', 'ꯈ': 'kh', 'ꯉ': 'ng', 'ꯊ': 'th', 'ꯋ': 'w',
  'ꯌ': 'y', 'ꯍ': 'h', 'ꯎ': 'u', 'ꯏ': 'i', 'ꯐ': 'ph', 'ꯑ': 'a', 'ꯒ': 'g', 'ꯓ': 'jh', 'ꯔ': 'r', 'ꯕ': 'b', 'ꯖ': 'j', 'ꯗ': 'd',
  'ꯘ': 'gh', 'ꯙ': 'dh', 'ꯚ': 'bh', 'ꯛ': 'k', 'ꯜ': 'l', 'ꯝ': 'm', 'ꯞ': 'p', 'ꯟ': 'n', 'ꯠ': 't', 'ꯡ': 'ng', 'ꯢ': 'i',
  'ꯣ': 'o', 'ꯤ': 'i', 'ꯥ': 'aa', 'ꯦ': 'e', 'ꯧ': 'ou', 'ꯨ': 'u', 'ꯩ': 'ei', 'ꯪ': 'ng', '꯫': '.', '꯬': '', '꯭': ''
};
const MEETEI_CONS = new Set(Array.from('ꯀꯁꯂꯃꯄꯅꯆꯇꯈꯉꯊꯋꯌꯍꯐꯒꯓꯔꯕꯖꯗꯘꯙꯚ'));
const MEETEI_SIGNS = new Set(Array.from('ꯣꯤꯥꯦꯧꯨꯩ꯭'));
function meetei(text) {
  const ch = Array.from(text);
  let out = '';
  for (let i = 0; i < ch.length; i++) {
    const c = ch[i];
    const code = c.codePointAt(0);
    if (MEETEI[c] !== undefined) {
      out += MEETEI[c];
      if (MEETEI_CONS.has(c) && !MEETEI_SIGNS.has(ch[i + 1])) out += 'a';
    } else if (code >= 0xABF0 && code <= 0xABF9) out += String(code - 0xABF0);
    else out += c;
  }
  return out;
}

function capitalise(s) {
  return s.replace(/(^\s*|[.?!।]\s+)([a-z])/g, (m, a, b) => a + b.toUpperCase());
}

import { LOANWORDS } from './loanwords.js';

/**
 * English words written in an Indian script ("सैंपल", "டாக்டர்") back to correct English
 * ("sample", "doctor"). Also catches a word with a short ending attached (டாக்டர்கிட்ட -> doctorகிட்ட).
 */
export function restoreEnglish(text, lang = 'hi') {
  const maps = [LOANWORDS[lang], lang !== 'hi' ? LOANWORDS.hi : null].filter(Boolean);
  if (!maps.length) return String(text || '');
  // Invisible joiners (common in Telugu, Kannada, Malayalam) would stop a match; they don't matter in Latin letters.
  return String(text || '').replace(/[\u200c\u200d]/g, '').replace(/[^\s.,!?;:।॥“”"'‘’()\-–—/]+/g, (word) => {
    for (const m of maps) if (m[word]) return m[word];
    for (const m of maps) {
      let best = '';
      for (const k of Object.keys(m)) if (word.startsWith(k) && k.length > best.length && [...word].length - [...k].length <= 7) best = k;
      if (best && [...best].length >= 3) return m[best] + word.slice(best.length);
    }
    return word;
  });
}

/** Romanise one string. Text with no Indian script comes back unchanged. */
export function romanizeOffline(text, lang = 'hi') {
  const s = restoreEnglish(String(text || ''), lang);
  let out = s.replace(/[ऀ-෿]+(?:[\sऀ-෿.,?!।'"“”‘’-]*[ऀ-෿]+)*/g, (m) => brahmic(m, lang));
  out = out.replace(/[؀-ۿݐ-ݿ]+/g, (m) => arabic(m));
  out = out.replace(/[᱐-᱿]+/g, (m) => olchiki(m));
  out = out.replace(/[ꯀ-꯿]+/g, (m) => meetei(m));
  return out === String(text || '') ? out : capitalise(out);
}
