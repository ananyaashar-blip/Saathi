// Words Saathi shows and says.
// Hindi and English are written by hand. Kannada, Tamil and Telugu are translated from English
// by Sarvam AI the first time they're needed, then cached on the phone.
import { api } from './api.js';
import { store } from './store.js';

// The 22 scheduled languages of India, plus English (codes match the server's).
export const LANGS = {
  hi: { name: 'Hindi', native: 'हिंदी' },
  bn: { name: 'Bengali', native: 'বাংলা' },
  mr: { name: 'Marathi', native: 'मराठी' },
  te: { name: 'Telugu', native: 'తెలుగు' },
  ta: { name: 'Tamil', native: 'தமிழ்' },
  gu: { name: 'Gujarati', native: 'ગુજરાતી' },
  ur: { name: 'Urdu', native: 'اردو', rtl: true },
  kn: { name: 'Kannada', native: 'ಕನ್ನಡ' },
  od: { name: 'Odia', native: 'ଓଡ଼ିଆ', bcp: 'or-IN' },
  ml: { name: 'Malayalam', native: 'മലയാളം' },
  pa: { name: 'Punjabi', native: 'ਪੰਜਾਬੀ' },
  as: { name: 'Assamese', native: 'অসমীয়া' },
  mai: { name: 'Maithili', native: 'मैथिली' },
  sat: { name: 'Santali', native: 'ᱥᱟᱱᱛᱟᱲᱤ' },
  ks: { name: 'Kashmiri', native: 'کٲشُر', rtl: true },
  ne: { name: 'Nepali', native: 'नेपाली' },
  sd: { name: 'Sindhi', native: 'سنڌي', rtl: true },
  kok: { name: 'Konkani', native: 'कोंकणी' },
  doi: { name: 'Dogri', native: 'डोगरी' },
  mni: { name: 'Manipuri', native: 'ꯃꯩꯇꯩꯂꯣꯟ' },
  brx: { name: 'Bodo', native: 'बड़ो' },
  sa: { name: 'Sanskrit', native: 'संस्कृतम्' },
  en: { name: 'English', native: 'English' }
};
for (const [code, l] of Object.entries(LANGS)) l.bcp = l.bcp || `${code}-IN`;
export const LANG_CODES = Object.keys(LANGS);

// {name} style placeholders are filled by fill().
const S = {
  greetDetected: { en: 'Namaste, {name} ji! So lovely to meet you. I’ll talk with you in {lang} from now on.', hi: 'नमस्ते, {name} जी! आपसे मिलकर बहुत अच्छा लगा। अब से मैं आपसे हिंदी में बात करूँगी।' },
  pickedHello: { en: 'Great, let’s talk in {lang}. What’s your name?', hi: 'बढ़िया, हम {lang} में बात करेंगे। आपका नाम क्या है?' },
  setupIntro: { en: 'Let’s set a few things up together. It only takes a minute.', hi: 'चलिए, कुछ बातें साथ में सेट कर लेते हैं। बस एक मिनट लगेगा।' },
  q_conditions: { en: 'Do you have any conditions you see the doctor for?', hi: 'क्या आपको कोई ऐसी बीमारी है जिसके लिए आप डॉक्टर के पास जाते हैं?' },
  q_meals: { en: 'When do you usually eat your meals?', hi: 'आप आमतौर पर खाना कब-कब खाते हैं?' },
  q_breakfast: { en: 'And what time do you usually have breakfast?', hi: 'और नाश्ता आमतौर पर कितने बजे करते हैं?' },
  q_lunch: { en: 'And lunch, around what time?', hi: 'और दोपहर का खाना, लगभग कितने बजे?' },
  q_dinner: { en: 'And dinner, around what time?', hi: 'और रात का खाना, लगभग कितने बजे?' },
  q_encourage: { en: 'Eating three meals a day keeps you healthier, especially with your medicines. Could you have a little something for {meal} around {time}, like fruit or a roti?', hi: 'दिन में तीन बार खाना सेहत के लिए अच्छा है, खासकर दवाइयों के साथ। क्या आप {meal} में लगभग {time} थोड़ा-सा कुछ, जैसे फल या एक रोटी, खा सकती हैं?' },
  q_sleep: { en: 'What time do you usually go to bed?', hi: 'आप आमतौर पर कितने बजे सोने जाते हैं?' },
  q_carer: { en: 'Who usually takes care of you?', hi: 'आपकी देखभाल आमतौर पर कौन करता है?' },
  q_phone: { en: 'Would you like to save {carer}’s phone number? Just say the number, or choose it from your contacts.', hi: 'क्या आप {carer} का फ़ोन नंबर सेव करना चाहेंगी? बस नंबर बोलिए, या कॉन्टैक्ट से चुनिए।' },
  q_wake: { en: 'Last one! When you need me, just say “Hey Saathi”. Shall we try it now?', hi: 'आख़िरी सवाल! जब भी मेरी ज़रूरत हो, बस “हे साथी” कहिए। एक बार कहकर देखें?' },
  isThatRight: { en: 'Is that right?', hi: 'क्या ये सही है?' },
  setupDone: { en: 'All set! I’ll remember all of this. You can change any of it later, just by telling me.', hi: 'सब तैयार है! मैं ये सब याद रखूँगी। कभी भी बस बोलकर बदल सकते हैं।' },
  notHeard: { en: 'Sorry, I didn’t quite catch that. Could you say it again?', hi: 'माफ़ कीजिए, मैं ठीक से सुन नहीं पाई। एक बार फिर कहेंगे?' },
  notHeardTap: { en: 'It’s a little noisy. You can also tap your answer.', hi: 'थोड़ा शोर है। आप अपना जवाब दबाकर भी चुन सकते हैं।' },
  wakeHello: { en: 'Hello {name}, how can I help you?', hi: 'नमस्ते {name} जी, मैं आपकी क्या मदद कर सकती हूँ?' },
  wakeHeard: { en: 'Lovely, I know your voice now.', hi: 'बहुत बढ़िया, मैंने आपकी आवाज़ पहचान ली।' },
  remind: { en: '{name} ji, it’s time for your {med}. {amount}, {food}.', hi: '{name} जी, आपकी {med} का समय हो गया है। {amount}, {food}।' },
  remindAgain: { en: 'It’s me again. Is now a good time for your {med}?', hi: 'मैं फिर से। क्या अभी {med} लेने का सही समय है?' },
  taken: { en: 'Wonderful, well done! I’ve noted it down.', hi: 'बहुत बढ़िया! मैंने लिख लिया है।' },
  snoozed: { en: 'No problem at all. I’ll remind you again at {time}.', hi: 'कोई बात नहीं। मैं {time} बजे फिर याद दिलाऊँगी।' },
  lastSnooze: { en: 'No problem. This is the last reminder. If it’s missed, I’ll gently let {care} know.', hi: 'कोई बात नहीं। ये आख़िरी बार है। अगर दवा छूट गई, तो मैं {care} को बता दूँगी।' },
  readBackIntro: { en: 'Here’s what the doctor said. Please tell me if anything is wrong.', hi: 'डॉक्टर ने ये बताया है। कुछ ग़लत हो तो मुझे बताइए।' },
  recordReady: { en: 'I’m recording. It’s kind to let the doctor know.', hi: 'मैं रिकॉर्ड कर रही हूँ। डॉक्टर को बता देना अच्छा रहेगा।' },
  allChecked: { en: 'All checked! I’ve set up your reminders. I’ll speak to you when it’s time.', hi: 'सब देख लिया! मैंने आपके रिमाइंडर लगा दिए हैं। समय होने पर मैं आपको बताऊँगी।' },
  food_after: { en: 'after food', hi: 'खाने के बाद' },
  food_before: { en: 'before food', hi: 'खाने से पहले' },
  food_with: { en: 'with food', hi: 'खाने के साथ' },
  food_any: { en: 'any time', hi: 'कभी भी' }
};

export function fill(text, vars = {}) {
  return String(text).replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined && vars[k] !== null ? vars[k] : ''));
}

// Immediate text for the screen: Hindi or English, or a cached translation.
export function t(key, lang = 'en', vars = {}) {
  const entry = S[key];
  if (!entry) return key;
  if (entry[lang]) return fill(entry[lang], vars);
  const cached = store.cachedTranslation(lang, entry.en);
  return fill(cached || entry.en, vars);
}

// Text in the person's language, translating (and caching) when needed.
export async function tl(key, lang = 'en', vars = {}) {
  const entry = S[key];
  if (!entry) return key;
  if (entry[lang]) return fill(entry[lang], vars);
  // Fill in the names and numbers first, then translate the whole line: a translator can drop
  // a {placeholder}, but it keeps a name.
  if (Object.keys(vars).length) return translateText(fill(entry.en, vars), lang);
  return translateText(entry.en, lang);
}

export async function translateText(english, lang) {
  if (!english || lang === 'en') return english;
  const cached = store.cachedTranslation(lang, english);
  if (cached) return cached;
  try {
    const r = await api.translate(english, lang, 'en');
    if (r.text) store.cacheTranslation(lang, english, r.text);
    return r.text || english;
  } catch {
    return english;
  }
}

// Quick, local check for "yes" / "no" / "later" in the supported languages, so short
// replies don't need a round trip to the language model.
// "Yes" said any way: yes, haan, haan ji, ji haan, ji, theek hai… across the languages.
const YES = /\b(yes|yeah|yep|yup|yes please|right|correct|ok|okay|sure|haan|haanji|hanji|han|haa|ha|ji haan|haan ji|sahi|theek|thik|bilkul|accha|achha|acha|hoy|howdu|avunu|aamaa|aama|athe|sari|seri)\b|हाँ|हां|सही|ठीक|जी हाँ|हाँ जी|बिल्कुल|अच्छा|होय|बरोबर|हजुर|ಹೌದು|ಸರಿ|ஆமா|ஆம்|ஆமாம்|சரி|అవును|ఔను|సరే|సరి|হ্যাঁ|হাঁ|ঠিক|হয়|হ'ব|ਹਾਂ|ਹਾਂਜੀ|ਠੀਕ|ਬਿਲਕੁਲ|હા|હાજી|બરાબર|ઠીક|ହଁ|ହଉ|ଠିକ|അതെ|ശരി|ഉവ്വ്|ہاں|جی ہاں|ٹھیک|بالکل|ٺيڪ/i;
// Short words that mean yes only when they're (nearly) the whole reply: "ji", "ho", "haa".
const YES_SHORT = /^(ji|jee|ho|haa|hmm|hm|han|जी|हो|हम्म|জী|ਜੀ|جی|हय)$/i;
const NO = /\b(no|nope|wrong|nahi|nahin|galat)\b|नहीं|नही|ग़लत|गलत|ಇಲ್ಲ|ತಪ್ಪು|இல்லை|தவறு|కాదు|లేదు|తప్పు/i;
const LATER = /\b(later|snooze|baad|wait)\b|बाद में|बाद|रुको|ರುಕೋ|ನಂತರ|ಆಮೇಲೆ|அப்புறம்|பிறகு|తర్వాత/i;
const TAKEN = /\b(taken|took|done|kha li|le li|khaya)\b|ले ली|ले लिया|खा ली|खा लिया|ली है|ತಗೊಂಡೆ|ತೆಗೆದುಕೊಂಡೆ|எடுத்துட்டேன்|சாப்பிட்டேன்|వేసుకున్నా|తీసుకున్నా/i;

export function intentOf(text) {
  const s = String(text || '').toLowerCase();
  if (TAKEN.test(s)) return 'taken';
  if (LATER.test(s)) return 'later';
  if (NO.test(s)) return 'no';
  if (YES.test(s)) return 'yes';
  const words = s.replace(/[.,!?।"“”]/g, ' ').trim().split(/\s+/).filter(Boolean);
  if (words.length && words.length <= 3 && words.every((w) => YES_SHORT.test(w))) return 'yes';
  return 'other';
}

export function mentionsSaathi(text) {
  return /saathi|sathi|साथी|ಸಾಥಿ|சாத்தி|సాథీ/i.test(String(text || ''));
}

// Short yes/no/later replies in the 22 languages that the patterns above don't cover:
// ask the language model (only when the local check is unsure).
export async function intentAsync(text, lang) {
  const local = intentOf(text);
  if (local !== 'other' || ['hi', 'en'].includes(lang)) return local;
  try {
    const r = await api.parse('yesno', text, lang);
    return r.value === 'yes' ? 'yes' : r.value === 'no' ? 'no' : 'other';
  } catch { return 'other'; }
}

export function formatTime(hhmm, lang = 'en') {
  if (!hhmm) return '';
  const [h, m] = hhmm.split(':').map(Number);
  const h12 = ((h + 11) % 12) + 1;
  const mm = String(m).padStart(2, '0');
  // Same clock style in every language: 8:15 am, 1:15 pm.
  return `${h12}:${mm} ${h < 12 ? 'am' : 'pm'}`;
}

export function formatDate(iso, lang = 'en', opts = { weekday: 'short', day: 'numeric', month: 'short' }) {
  if (!iso) return '';
  const d = new Date(iso + (iso.length === 10 ? 'T00:00:00' : ''));
  try { return d.toLocaleDateString(LANGS[lang] && lang !== 'sat' && lang !== 'mni' ? LANGS[lang].bcp : 'en-IN', opts); } catch { return iso; }
}

// "हिंदी · हिंदी में बात हो रही है": shown beside the script toggle whenever Saathi is listening.
export function langPill(lang, dark = false) {
  const l = LANGS[lang] || LANGS.hi;
  const text = l.native;
  return `<span class="lang-pill${dark ? ' dark' : ''}">${text}</span>`;
}

// "नाश्ते के बाद" / "After breakfast": when a medicine is taken, in words.
const MEAL_WORD = { breakfast: ['breakfast', 'नाश्ते'], lunch: ['lunch', 'दोपहर के खाने'], dinner: ['dinner', 'रात के खाने'] };
export function slotLabel(meal, food, lang) {
  const hi = lang === 'hi';
  if (meal === 'bedtime') return hi ? 'रात को सोने से पहले' : 'At bedtime';
  const [en, h] = MEAL_WORD[meal] || [meal, meal];
  if (food === 'before') return hi ? `${h} से पहले` : `Before ${en}`;
  if (food === 'any' || food === 'with') return hi ? `${h} के साथ` : `With ${en}`;
  return hi ? `${h} के बाद` : `After ${en}`;
}
