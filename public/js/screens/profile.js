// Profile: everything Saathi remembers, editable by touch or just by saying it.
import { render, esc, $, on, toast, explain, miniMic, setListening, scriptRow, SAMPLE_NOTE } from '../ui.js';
import { loadSample, applySample, clearSample } from '../sample.js';
import { store } from '../store.js';
import { voice } from '../voice.js';
import { api } from '../api.js';
import { LANGS, formatTime, langPill } from '../i18n.js';
import { DEFAULT_MEALS } from '../schedule.js';
import { setLanguage } from '../localize.js';

const L = (lang, en, hi) => (lang === 'hi' ? hi : en);

const MEAL_WORDS = {
  breakfast: /breakfast|nashta|नाश्ता|ತಿಂಡಿ|காலை உணவு|టిఫిన్/i,
  lunch: /lunch|dopahar|दोपहर|ಊಟ|மதிய|భోజనం/i,
  dinner: /dinner|raat ka khana|रात का खाना|ರಾತ್ರಿ ಊಟ|இரவு|రాత్రి/i,
  sleep: /sleep|sona|सो|ನಿದ್ದೆ|தூக்க|నిద్ర/i
};

export function profile({ go, services }) {
  let listening = false;
  let ctl = null;

  function draw() {
    const p = store.profile;
    const lang = p.lang || 'hi';
    const meals = { ...DEFAULT_MEALS, ...(p.meals || {}) };
    const field = (id, label, input) => `<div class="field"><label for="${id}">${esc(label)}</label>${input}</div>`;
    render(`
      <div class="row">
        <span class="item-num ok" style="width:54px;height:54px;font-size:22px">${esc((p.name || '?').charAt(0))}</span>
        <div class="grow"><h1 style="font-size:24px">${esc(p.name || '')}</h1><p class="small">${esc(p.conditions || '')}</p></div>
        ${miniMic('pmic', 'Change something by voice')}
      </div>
      ${scriptRow(listening ? langPill(lang) : '')}
      <div class="card" style="background:var(--mint);border-color:var(--mint)"><p class="small" style="color:var(--navy)">${listening ? L(lang, 'Listening… e.g. “I have lunch at 2 now.”', 'सुन रही हूँ… जैसे “अब मैं दो बजे खाना खाती हूँ।”') : L(lang, 'You can change anything just by telling me, like “I have lunch at 2 now.”', 'आप बस बोलकर कुछ भी बदल सकते हैं, जैसे “अब मैं दो बजे खाना खाती हूँ।”')}</p></div>
      <form class="card" id="pform">
        ${field('name', L(lang, 'Name', 'नाम'), `<input id="name" value="${esc(p.name || '')}">`)}
        ${field('lang', L(lang, 'Language', 'भाषा'), `<select id="lang" data-keep>${Object.entries(LANGS).map(([c, l]) => `<option value="${c}" ${c === lang ? 'selected' : ''}>${esc(l.native)} · ${esc(l.name)}</option>`).join('')}</select>`)}
        ${['breakfast', 'lunch', 'dinner', 'sleep'].map((k) => field(k, { breakfast: L(lang, 'Breakfast', 'नाश्ता'), lunch: L(lang, 'Lunch', 'दोपहर का खाना'), dinner: L(lang, 'Dinner', 'रात का खाना'), sleep: L(lang, 'Bedtime', 'सोने का समय') }[k], `<input type="time" id="${k}" value="${esc(meals[k])}">`)).join('')}
        ${field('conditions', L(lang, 'Sees the doctor for', 'डॉक्टर के पास किस लिए'), `<input id="conditions" value="${esc(p.conditions || '')}">`)}
        ${field('caregiver', L(lang, 'Who takes care of you', 'देखभाल कौन करता है'), `<input id="caregiver" value="${esc(p.caregiver || '')}">`)}
        ${field('pace', L(lang, 'Speaking speed', 'बोलने की रफ़्तार'), `<select id="pace">${[[0.75, L(lang, 'Slow', 'धीरे')], [0.9, L(lang, 'Gentle', 'आराम से')], [1.1, L(lang, 'Normal', 'सामान्य')]].map(([v, n]) => `<option value="${v}" ${Number(p.pace || 0.9) === v ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>`)}
      </form>
      <div class="card stack">
        <p class="eyebrow">${L(lang, 'Services', 'सेवाएँ')}</p>
        <p class="small">${L(lang, 'Listening', 'सुनना')}: <b>${services.transcription && voice.services.transcription ? esc(services.sttName || 'Sarvam AI') : L(lang, 'Browser speech recognition', 'ब्राउज़र की आवाज़-पहचान')}</b></p>
        <p class="small">Sarvam AI (${L(lang, 'voice, translation, summaries', 'आवाज़, अनुवाद, सारांश')}): <b>${services.language ? L(lang, 'ready', 'तैयार') : L(lang, 'key not set', 'key नहीं है')}</b></p>
        ${'Notification' in window && Notification.permission !== 'granted' ? `<button class="btn ghost small" id="notify" type="button">${L(lang, 'Allow reminder notifications', 'रिमाइंडर नोटिफ़िकेशन चालू करें')}</button>` : ''}
      </div>
      <div class="card stack">
        <p class="eyebrow">${L(lang, 'Sample data', 'सैंपल डेटा')}</p>
        <p class="small">${L(lang, 'Fill in a made-up doctor visit in your language, to try Saathi out.', 'अपनी भाषा में एक बनाई हुई डॉक्टर की मुलाक़ात भर दें, ताकि साथी को आज़मा सकें।')}</p>
        <p class="sample-note">${L(lang, SAMPLE_NOTE, 'आवाज़ें और अनुवाद मशीन से बनाए गए हैं, इसलिए इनमें गलतियाँ हो सकती हैं। यह सिर्फ़ डेमो के लिए है।')}</p>
        <div class="grid2"><button class="btn primary small" id="loadsample" type="button">${L(lang, 'Load a sample visit', 'सैंपल मुलाक़ात भरें')}</button>
          <button class="btn ghost small" id="clearsample" type="button">${L(lang, 'Remove sample', 'सैंपल हटाएँ')}</button></div>
      </div>
      <div class="row between"><a class="link" href="#/setup">${L(lang, 'Redo setup', 'सेटअप फिर से')}</a><button class="link" id="reset" type="button" style="color:var(--plum)">${L(lang, 'Reset app', 'ऐप रीसेट करें')}</button></div>`);
    setListening('pmic', listening);

    const root = $('#screen');
    $('#pform').addEventListener('change', save);
    on(root, '#pmic', 'click', byVoice);
    on(root, '#loadsample', 'click', async () => {
      const sample = await loadSample(lang);
      const keep = { ...store.profile };
      await applySample(sample);
      // Keep their own details; only the visit is sample.
      store.setProfile({ name: keep.name, lang: keep.lang, conditions: keep.conditions, caregiver: keep.caregiver, meals: keep.meals, sample: true });
      toast(L(lang, 'Sample visit added.', 'सैंपल मुलाक़ात भर दी गई।'));
      draw();
    });
    on(root, '#clearsample', 'click', () => { clearSample(); toast(L(lang, 'Sample data removed.', 'सैंपल डेटा हटा दिया।')); draw(); });
    on(root, '#notify', 'click', () => Notification.requestPermission().then(draw));
    on(root, '#reset', 'click', () => {
      if (window.confirm(L(lang, 'Delete everything Saathi has saved on this phone?', 'इस फ़ोन पर साथी का सब कुछ मिटा दें?'))) { store.reset(); go('#/welcome'); }
    });
  }

  function save() {
    const val = (id) => $('#' + id).value;
    const meals = {};
    for (const k of ['breakfast', 'lunch', 'dinner', 'sleep']) meals[k] = val(k) || DEFAULT_MEALS[k];
    store.setProfile({ name: val('name').trim(), lang: val('lang'), meals, conditions: val('conditions'), caregiver: val('caregiver'), pace: Number(val('pace')) });
    voice.pace = Number(val('pace'));
    setLanguage(store.profile.lang);
    toast(L(store.profile.lang, 'Saved.', 'सेव हो गया।'));
    draw();
  }

  async function byVoice() {
    const p = store.profile;
    const lang = p.lang || 'hi';
    if (listening) { if (ctl) ctl.abort(); listening = false; return draw(); }
    listening = true; draw();
    ctl = new AbortController();
    try {
      const r = await voice.hear({ lang, languages: [lang, 'en'], signal: ctl.signal });
      listening = false;
      if (!r || !r.text) { toast(L(lang, 'Sorry, I didn’t catch that.', 'माफ़ कीजिए, सुन नहीं पाई।')); return draw(); }
      const text = r.text;
      const meal = Object.keys(MEAL_WORDS).find((k) => MEAL_WORDS[k].test(text));
      const langHit = Object.entries(LANGS).find(([, l]) => text.toLowerCase().includes(l.name.toLowerCase()) || text.includes(l.native));
      if (meal) {
        const { value } = await api.parse(meal, text, lang).catch(() => ({ value: null }));
        if (value) {
          store.setProfile({ meals: { ...DEFAULT_MEALS, ...(p.meals || {}), [meal]: value } });
          const msg = L(lang, `Done. ${meal} is now ${formatTime(value, 'en')}.`, `हो गया। अब समय ${formatTime(value, 'hi')} है।`);
          toast(msg); voice.speak(msg, lang);
        }
      } else if (langHit) {
        store.setProfile({ lang: langHit[0] });
        toast(`${langHit[1].native} · ${langHit[1].name}`);
      } else if (/family|beta|beti|बेटा|बेटी|son|daughter|tell|बताना/i.test(text)) {
        const { value } = await api.parse('caregiver', text, lang).catch(() => ({ value: null }));
        if (value) { store.setProfile({ caregiver: value }); toast(L(lang, `Family contact: ${value}`, `परिवार में: ${value}`)); }
      } else {
        toast(L(lang, `I heard “${text}”. Try “I have lunch at 2 now.”`, `मैंने सुना “${text}”। जैसे कहिए “अब मैं दो बजे खाना खाती हूँ।”`), 5000);
      }
    } catch (err) { listening = false; toast(explain(err)); }
    draw();
  }

  draw();
  return () => { if (ctl) ctl.abort(); };
}
