// Words Saathi shows and says.
// Hindi and English are written by hand. Kannada, Tamil and Telugu are translated from English
// by Sarvam AI the first time they're needed, then cached on the phone.
import { api } from './api.js';
import { store } from './store.js';

export const LANGS = {
  hi: { name: 'Hindi', native: 'हिंदी', bcp: 'hi-IN' },
  kn: { name: 'Kannada', native: 'ಕನ್ನಡ', bcp: 'kn-IN' },
  ta: { name: 'Tamil', native: 'தமிழ்', bcp: 'ta-IN' },
  te: { name: 'Telugu', native: 'తెలుగు', bcp: 'te-IN' },
  en: { name: 'English', native: 'English', bcp: 'en-IN' }
};

// {name} style placeholders are filled by fill().
const S = {
  greetDetected: { en: 'Namaste, {name} ji! So lovely to meet you. I’ll talk with you in {lang} from now on.', hi: 'नमस्ते, {name} जी! आपसे मिलकर बहुत अच्छा लगा। अब से मैं आपसे हिंदी में बात करूँगी।' },
  setupIntro: { en: 'Let’s set a few things up together. It only takes a minute.', hi: 'चलिए, कुछ बातें साथ में सेट कर लेते हैं। बस एक मिनट लगेगा।' },
  q_conditions: { en: 'Is there anything you see the doctor for regularly?', hi: 'क्या आप किसी बीमारी के लिए नियमित रूप से डॉक्टर के पास जाते हैं?' },
  q_breakfast: { en: 'What time do you usually have breakfast?', hi: 'आप आमतौर पर नाश्ता कितने बजे करते हैं?' },
  q_lunch: { en: 'Lovely. And lunch?', hi: 'बहुत बढ़िया। और दोपहर का खाना?' },
  q_dinner: { en: 'And dinner, usually?', hi: 'और रात का खाना, आमतौर पर?' },
  q_sleep: { en: 'What time do you like to go to sleep?', hi: 'आप कितने बजे सोना पसंद करते हैं?' },
  q_caregiver: { en: 'If you ever miss a medicine, is there someone in the family I can let know?', hi: 'अगर कभी कोई दवा छूट जाए, तो क्या परिवार में किसी को बता दूँ?' },
  q_wake: { en: 'Last one! When you need me, just say “Hey Saathi”. Shall we try it now?', hi: 'आख़िरी सवाल! जब भी मेरी ज़रूरत हो, बस “हे साथी” कहिए। एक बार कहकर देखें?' },
  isThatRight: { en: 'Is that right?', hi: 'क्या ये सही है?' },
  setupDone: { en: 'All set, {name} ji! I’ll remember all of this. You can change any of it later, just by telling me.', hi: 'सब तैयार है, {name} जी! मैं ये सब याद रखूँगी। कभी भी बस बोलकर बदल सकते हैं।' },
  notHeard: { en: 'Sorry, I didn’t quite catch that. Could you say it again?', hi: 'माफ़ कीजिए, मैं ठीक से सुन नहीं पाई। एक बार फिर कहेंगे?' },
  notHeardTap: { en: 'It’s a little noisy. You can also tap your answer.', hi: 'थोड़ा शोर है। आप अपना जवाब दबाकर भी चुन सकते हैं।' },
  wakeHeard: { en: 'Lovely, I know your voice now.', hi: 'बहुत बढ़िया, मैंने आपकी आवाज़ पहचान ली।' },
  remind: { en: '{name} ji, it’s time for your {med}. {amount}, {food}.', hi: '{name} जी, आपकी {med} का समय हो गया है। {amount}, {food}।' },
  remindAgain: { en: 'It’s me again, {name} ji. Is now a good time for your {med}?', hi: 'मैं फिर से, {name} जी। क्या अभी {med} लेने का सही समय है?' },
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
  const text = await translateText(entry.en, lang);
  return fill(text, vars);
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
const YES = /\b(yes|yeah|yep|right|correct|ok|okay|haan|han|ha|sahi|theek|thik)\b|हाँ|हां|सही|ठीक|जी हाँ|ಹೌದು|ಸರಿ|ஆமா|ஆம்|சரி|అవును|సరే|సరి/i;
const NO = /\b(no|nope|wrong|nahi|nahin|galat)\b|नहीं|नही|ग़लत|गलत|ಇಲ್ಲ|ತಪ್ಪು|இல்லை|தவறு|కాదు|లేదు|తప్పు/i;
const LATER = /\b(later|snooze|baad|wait)\b|बाद में|बाद|रुको|ರುಕೋ|ನಂತರ|ಆಮೇಲೆ|அப்புறம்|பிறகு|తర్వాత/i;
const TAKEN = /\b(taken|took|done|kha li|le li|khaya)\b|ले ली|ले लिया|खा ली|खा लिया|ली है|ತಗೊಂಡೆ|ತೆಗೆದುಕೊಂಡೆ|எடுத்துட்டேன்|சாப்பிட்டேன்|వేసుకున్నా|తీసుకున్నా/i;

export function intentOf(text) {
  const s = String(text || '').toLowerCase();
  if (TAKEN.test(s)) return 'taken';
  if (LATER.test(s)) return 'later';
  if (NO.test(s)) return 'no';
  if (YES.test(s)) return 'yes';
  return 'other';
}

export function mentionsSaathi(text) {
  return /saathi|sathi|साथी|ಸಾಥಿ|சாத்தி|సాథీ/i.test(String(text || ''));
}

export function formatTime(hhmm, lang = 'en') {
  if (!hhmm) return '';
  const [h, m] = hhmm.split(':').map(Number);
  const h12 = ((h + 11) % 12) + 1;
  const mm = String(m).padStart(2, '0');
  if (lang === 'hi') {
    const part = h < 12 ? 'सुबह' : h < 16 ? 'दोपहर' : h < 19 ? 'शाम' : 'रात';
    return `${part} ${h12}:${mm}`;
  }
  return `${h12}:${mm} ${h < 12 ? 'am' : 'pm'}`;
}

export function formatDate(iso, lang = 'en', opts = { weekday: 'short', day: 'numeric', month: 'short' }) {
  if (!iso) return '';
  const d = new Date(iso + (iso.length === 10 ? 'T00:00:00' : ''));
  try { return d.toLocaleDateString(LANGS[lang] ? LANGS[lang].bcp : 'en-IN', opts); } catch { return iso; }
}
