// Shows every screen in the person's language and script.
// - For languages other than Hindi and English, English labels are translated (once, then cached).
// - The script toggle switches any native-script text to everyday Latin letters and back:
//   "आप कैसे हैं?" <-> "aap kaise hain?".
// It works on the finished page (a MutationObserver), so every screen gets it without changes.
import { api } from './api.js';
import { store } from './store.js';
import { LANGS } from './i18n.js';
import { romanizeOffline, restoreEnglish } from './translit.js';

// Indic scripts, Arabic (Urdu, Kashmiri, Sindhi), Ol Chiki (Santali), Meetei Mayek (Manipuri).
const NATIVE = /[ऀ-෿؀-ۿݐ-ݿ᱐-᱿ꯀ-꯿]/;
const LATIN_WORD = /[A-Za-z]{2,}/;
const HAND_WRITTEN = new Set(['hi', 'en']);   // these screens are already written in the language

let lang = 'en';
let mode = store.script;
let enabled = false;                          // false when there's no Sarvam key (or no credits)
let romApi = true;                            // stop asking Sarvam to romanise once it has failed
let trApi = true;                             // same for translating screen labels
const seen = new WeakMap();                   // text node -> { src, out }
const pending = { tr: new Set(), rom: new Set() };
let timer = null;
let root = null;

const cacheKey = (kind) => `__${kind}2`;   // "2": spellings improved, so older saved ones are dropped
const getCache = (kind, text) => store.cachedTranslation(kind === 'rom' ? cacheKey('rom') : lang, text);
const setCache = (kind, text, out) => store.cacheTranslation(kind === 'rom' ? cacheKey('rom') : lang, text, out);

function skip(node) {
  const el = node.parentElement;
  return !el || el.closest('script,style,svg,textarea,[data-keep],[translate="no"]');
}

// English that is meant to stay English: the small English line under a question, medicine names, etc.
const KEEP_ENGLISH = '[lang="en"],.en,[data-notr]';

const keepEnglish = (el) => { const k = el && el.closest(KEEP_ENGLISH); return Boolean(k && root && root.contains(k) && k !== root); };

function wantsTranslation(text, noTr, force) {
  return !noTr && (force ? lang !== 'en' : !HAND_WRITTEN.has(lang)) && LATIN_WORD.test(text) && !NATIVE.test(text) && text.trim().length > 1;
}

// The text a node should show, or null if part of it is still being fetched.
// Latin letters follow English writing rules: full stops instead of "।", and a capital letter
// at the start of the text and of every sentence ("aap kaise hain? main theek hoon." -> "Aap kaise hain? Main theek hoon.").
// Hand-checked Latin spellings for the app's own fixed words, the way people type them
// ("मुलाक़ातें" is "Mulakatein", not "Muqabaten"). Everything else goes through the converter.
const LATIN_FIXED = {
  hi: {
    'होम': 'Home', 'पूछें': 'Poochhein', 'मदद': 'Madad', 'मदद के लिए': 'Madad ke liye', 'मुलाक़ातें': 'Mulakatein', 'प्रोफ़ाइल': 'Profile',
    'आज': 'Aaj', 'ले ली': 'Le li', 'छूट गई': 'Chhoot gayi', 'आने वाली': 'Aane wali', 'बाद में': 'Baad mein',
    'अगली दवा': 'Agli dawa', 'आने वाला': 'Aane wala', 'पिछली बार': 'Pichhli baar', 'दवाइयाँ': 'Dawaiyan',
    'सारांश': 'Saaraansh', 'पूरी बात': 'Poori baat', 'ऑडियो': 'Audio', 'आपकी मुलाक़ातें': 'Aapki mulakatein',
    'सेटअप पूरा करें': 'Setup poora karein', 'डॉक्टर की बात रिकॉर्ड करें': 'Doctor ki baat record karein',
    'वापस': 'Vaapas', 'अभी नहीं': 'Abhi nahin', 'ले ली थी': 'Le li thi', 'साथी से पूछें': 'Saathi se poochhein',
    'लिखकर पूछें': 'Likhkar poochhein', 'फिर से': 'Phir se', 'बोलने के लिए दबाइए': 'Bolne ke liye dabaiye',
    'सुन रही हूँ…': 'Sun rahi hoon…', 'भाषा बदलें': 'Bhasha badlein', 'अभी छोड़ें': 'Abhi chhodein',
    'हाँ, सही है': 'Haan, sahi hai', 'फिर से कहूँ': 'Phir se kahoon', 'होम पर चलें': 'Home par chalein',
    'अभी कोई दवा नहीं': 'Abhi koi dawa nahin', 'आज की सारी दवाइयाँ हो गईं!': 'Aaj ki saari dawaiyan ho gayin!',
    'मेरे रिमाइंडर लगाओ': 'Mere reminder lagao', 'पर्ची जोड़ें': 'Parchi jodein', 'फ़ोटो लें': 'Photo lein',
    'गैलरी से चुनें': 'Gallery se chunein', 'रद्द करें': 'Radd karein'
  }
};

export function sentenceCase(text) {
  return String(text)
    .replace(/\s*[।॥]/g, '.')
    .replace(/^([\s"“‘'(]*)([a-z])/, (m, pre, c) => pre + c.toUpperCase())
    .replace(/([.!?]["”’']?\s+["“‘'(]*)([a-z])/g, (m, pre, c) => pre + c.toUpperCase());
}

function render(src, noTr, force) {
  let text = src;
  if (enabled && trApi && wantsTranslation(text, noTr, force)) {
    let tr = getCache('tr', text.trim());
    if (tr === text.trim() && !LATIN_WORD.test(LANGS[lang] ? LANGS[lang].native : '')) tr = undefined;   // a saved failure
    if (tr === undefined) { pending.tr.add(text.trim()); return null; }
    text = text.replace(text.trim(), tr);
  }
  if (mode === 'latin' && NATIVE.test(text)) {
    // Sarvam's romanisation when we have it; until then (or without a key) the built-in one,
    // so the toggle always works.
    // Fixed words of the app (bottom bar, buttons, headings) use hand-checked spellings.
    let rom = LATIN_FIXED[lang] && LATIN_FIXED[lang][text.trim()];
    if (rom === undefined) rom = getCache('rom', text.trim());
    if (rom !== undefined && NATIVE.test(rom)) rom = undefined;   // an old failed attempt was saved
    if (rom === undefined) {
      if (enabled && romApi) pending.rom.add(text.trim());
      rom = romanizeOffline(text.trim(), lang);
    }
    text = text.replace(text.trim(), sentenceCase(rom));
  }
  return text;
}

function processNode(node) {
  if (skip(node)) return;
  const value = node.nodeValue;
  if (!value || !value.trim()) return;
  let rec = seen.get(node);
  if (!rec || value !== rec.out) rec = { src: value, out: value };   // new text from the app
  const out = render(rec.src, keepEnglish(node.parentElement), Boolean(node.parentElement.closest('[data-tr]')));
  if (out !== null && out !== value) node.nodeValue = out;
  rec.out = out !== null ? out : value;
  seen.set(node, rec);
}

function processAttributes(el) {
  for (const attr of ['placeholder', 'aria-label']) {
    if (!el.hasAttribute || !el.hasAttribute(attr)) continue;
    const key = `data-src-${attr}`;
    const src = el.getAttribute(key) || el.getAttribute(attr);
    if (!el.hasAttribute(key)) el.setAttribute(key, src);
    const out = render(src, keepEnglish(el));
    if (out !== null && out !== el.getAttribute(attr)) el.setAttribute(attr, out);
  }
}

function walk(el) {
  if (!el) return;
  if (el.nodeType === Node.TEXT_NODE) return processNode(el);
  const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let n = tw.currentNode;
  while (n) {
    if (n.nodeType === Node.TEXT_NODE) processNode(n);
    else processAttributes(n);
    n = tw.nextNode();
  }
  if (pending.tr.size || pending.rom.size) schedule();
}

function schedule() {
  clearTimeout(timer);
  timer = setTimeout(fetchPending, 40);
}

async function fetchPending() {
  const tr = [...pending.tr]; pending.tr.clear();
  const rom = [...pending.rom]; pending.rom.clear();
  try {
    if (tr.length) {
      const { texts } = await api.localize(tr, lang);
      tr.forEach((t, k) => setCache('tr', t, texts[k] || t));
    }
    // Translated text may itself need romanizing.
    if (mode === 'latin') {
      for (const t of tr) { const out = getCache('tr', t); if (out && NATIVE.test(out) && getCache('rom', out) === undefined) rom.push(out); }
    }
    const romList = [...new Set(rom)].filter((t) => getCache('rom', t) === undefined);
    if (romList.length) {
      const { texts } = await api.romanize(romList.map((t) => restoreEnglish(t, lang)));
      romList.forEach((t, k) => setCache('rom', t, texts[k] || t));
    }
  } catch {
    // No key, no credits or offline: don't remember the failure (it would stick); the built-in
    // romanisation covers the toggle, and English labels stay English.
    romApi = false;
    trApi = false;
  }
  walk(root);
}

export function setLanguage(code) {
  if (!code || code === lang) return;
  lang = code;
  document.documentElement.lang = code === 'od' ? 'or' : code;
  updateToggle();
  walk(root);
}

export function setScript(m) {
  mode = m === 'latin' ? 'latin' : 'native';
  store.setScript(mode);
  document.documentElement.dataset.script = mode;
  updateToggle();
  walk(root);
}

export function setEnabled(on) {
  enabled = Boolean(on);
  if (enabled) { romApi = true; trApi = true; }
  updateToggle();
  walk(root);
}

export function scriptMode() { return mode; }

// Every screen draws its own toggle (just below its header); keep them all in step.
function updateToggle() {
  const l = LANGS[lang];
  const show = Boolean(l) && lang !== 'en';
  const seg = l ? (typeof Intl.Segmenter === 'function' ? [...new Intl.Segmenter().segment(l.native)][0].segment : l.native[0]) : '';
  document.querySelectorAll('[data-script-toggle]').forEach((btn) => {
    // Only write what changed: this runs from a MutationObserver, so a write would wake it again.
    if (btn.hidden !== !show) btn.hidden = !show;
    if (!show) return;
    const label = btn.querySelector('[data-native]');
    if (label.textContent !== seg) label.textContent = seg;
    const pressed = mode === 'latin' ? 'true' : 'false';
    if (btn.getAttribute('aria-pressed') !== pressed) btn.setAttribute('aria-pressed', pressed);
    const aria = mode === 'latin' ? `Show ${l.name} script` : 'Show Latin letters';
    if (btn.getAttribute('aria-label') !== aria) btn.setAttribute('aria-label', aria);
    if (btn.dataset.mode !== mode) btn.dataset.mode = mode;
  });
}

export function startLocalizer(el) {
  root = el;
  document.documentElement.dataset.script = mode;
  document.addEventListener('click', (e) => {
    if (e.target.closest && e.target.closest('[data-script-toggle]')) setScript(mode === 'latin' ? 'native' : 'latin');
  });
  new MutationObserver((muts) => {
    let added = false;
    for (const m of muts) {
      if (m.addedNodes && m.addedNodes.length && !(m.target.closest && m.target.closest('[data-script-toggle]'))) added = true;
      if (m.type === 'characterData') processNode(m.target);
      else m.addedNodes.forEach((n) => walk(n));
    }
    if (added) updateToggle();
    if (pending.tr.size || pending.rom.size) schedule();
  }).observe(document.body, { subtree: true, childList: true, characterData: true });
  updateToggle();
  walk(el);
}
