// Profile: everything Saathi remembers, editable by touch or just by saying it.
import { render, esc, $, on, toast, explain, miniMic, setListening, scriptRow, SCRIPT_TOGGLE } from '../ui.js';
import { store } from '../store.js';
import { refreshSampleLanguage } from '../sample.js';
import { voice, DEFAULT_PACE } from '../voice.js';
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

// "Lunch changed from 1:00 pm to 2:00 pm." One sentence per field that changed, naming the field as the form does.
function describeChanges(before, after, lang) {
  const meals0 = { ...DEFAULT_MEALS, ...(before.meals || {}) };
  const meals1 = { ...DEFAULT_MEALS, ...(after.meals || {}) };
  const paceName = (v) => (Number(v) <= 0.95 ? L(lang, 'Slower', 'धीरे') : Number(v) >= 1.3 ? L(lang, 'Quicker', 'तेज़') : L(lang, 'Normal', 'सामान्य'));
  const langName = (c) => (LANGS[c] ? `${LANGS[c].native} (${LANGS[c].name})` : c || '');
  const fields = [
    [L(lang, 'Name', 'नाम'), before.name, after.name],
    [L(lang, 'Language', 'भाषा'), langName(before.lang), langName(after.lang)],
    ...['breakfast', 'lunch', 'dinner', 'sleep'].map((k) => [
      { breakfast: L(lang, 'Breakfast', 'नाश्ता'), lunch: L(lang, 'Lunch', 'दोपहर का खाना'), dinner: L(lang, 'Dinner', 'रात का खाना'), sleep: L(lang, 'Bedtime', 'सोने का समय') }[k],
      formatTime(meals0[k], lang), formatTime(meals1[k], lang)]),
    [L(lang, 'Sees the doctor for', 'डॉक्टर के पास किस लिए'), before.conditions, after.conditions],
    [L(lang, 'Who takes care of you', 'देखभाल कौन करता है'), before.caregiver, after.caregiver],
    [L(lang, 'Their phone number', 'उनका फ़ोन नंबर'), before.caregiverPhone, after.caregiverPhone],
    [L(lang, 'Speaking speed', 'बोलने की रफ़्तार'), before.pace != null ? paceName(before.pace) : paceName(DEFAULT_PACE), after.pace != null ? paceName(after.pace) : paceName(DEFAULT_PACE)]
  ];
  return fields.filter(([, a, b]) => (a || '') !== (b || '')).map(([label, a, b]) => {
    if (!a) return L(lang, `${label} set to ${b}.`, `${label}: ${b} जोड़ दिया।`);
    if (!b) return L(lang, `${label} removed (it was ${a}).`, `${label} हटा दिया (पहले ${a} था)।`);
    return L(lang, `${label} changed from ${a} to ${b}.`, `${label} ${a} से बदलकर ${b} कर दिया।`);
  }).join(' ');
}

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
        ${SCRIPT_TOGGLE}
      </div>
      ${scriptRow(listening ? langPill(lang) : '')}
      <div class="card" style="background:var(--mint);border-color:var(--mint)"><p class="small" style="color:var(--navy)">${listening ? L(lang, 'Listening… e.g. “I have lunch at 2 now.”', 'सुन रही हूँ… जैसे “अब मैं दो बजे खाना खाती हूँ।”') : L(lang, 'You can change anything just by telling me, like “I have lunch at 2 now.”', 'आप बस बोलकर कुछ भी बदल सकते हैं, जैसे “अब मैं दो बजे खाना खाती हूँ।”')}</p></div>
      <form class="card" id="pform">
        ${field('name', L(lang, 'Name', 'नाम'), `<input id="name" value="${esc(p.name || '')}">`)}
        ${field('lang', L(lang, 'Language', 'भाषा'), `<select id="lang" data-keep>${Object.entries(LANGS).map(([c, l]) => `<option value="${c}" ${c === lang ? 'selected' : ''}>${esc(l.native)} · ${esc(l.name)}</option>`).join('')}</select>`)}
        ${['breakfast', 'lunch', 'dinner', 'sleep'].map((k) => field(k, { breakfast: L(lang, 'Breakfast', 'नाश्ता'), lunch: L(lang, 'Lunch', 'दोपहर का खाना'), dinner: L(lang, 'Dinner', 'रात का खाना'), sleep: L(lang, 'Bedtime', 'सोने का समय') }[k], `<input type="time" id="${k}" value="${esc(meals[k])}">`)).join('')}
        ${field('conditions', L(lang, 'Sees the doctor for', 'डॉक्टर के पास किस लिए'), `<input id="conditions" value="${esc(p.conditions || '')}">`)}
        ${field('caregiver', L(lang, 'Who takes care of you', 'देखभाल कौन करता है'), `<input id="caregiver" value="${esc(p.caregiver || '')}">`)}
        ${field('caregiverPhone', L(lang, 'Their phone number', 'उनका फ़ोन नंबर'), `<input id="caregiverPhone" type="tel" inputmode="tel" value="${esc(p.caregiverPhone || '')}">`)}
        ${field('pace', L(lang, 'Speaking speed', 'बोलने की रफ़्तार'), `<select id="pace">${[[0.95, L(lang, 'Slower', 'धीरे')], [DEFAULT_PACE, L(lang, 'Normal', 'सामान्य')], [1.3, L(lang, 'Quicker', 'तेज़')]].map(([v, n]) => `<option value="${v}" ${voice.pace === v ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>`)}
      </form>
      <div class="card stack">
        <p class="eyebrow">${L(lang, 'Services', 'सेवाएँ')}</p>
        <p class="small">${L(lang, 'Listening', 'सुनना')}: <b>${services.transcription && voice.services.transcription ? esc(services.sttName || 'Sarvam AI') : L(lang, 'Browser speech recognition', 'ब्राउज़र की आवाज़-पहचान')}</b></p>
        <p class="small">Sarvam AI (${L(lang, 'voice, translation, summaries', 'आवाज़, अनुवाद, सारांश')}): <b>${services.language ? L(lang, 'ready', 'तैयार') : L(lang, 'key not set', 'key नहीं है')}</b></p>
        ${'Notification' in window && Notification.permission !== 'granted' ? `<button class="btn ghost small" id="notify" type="button">${L(lang, 'Allow reminder notifications', 'रिमाइंडर नोटिफ़िकेशन चालू करें')}</button>` : ''}
      </div>
      ${store.visits.some((v) => v.sample) ? `<button class="link" id="noexample" type="button" style="align-self:flex-start">${L(lang, 'Remove the example visit', 'उदाहरण वाली मुलाक़ात हटाएँ')}</button>` : ''}
      <div class="row between"><a class="link" href="#/setup">${L(lang, 'Redo setup', 'सेटअप फिर से')}</a><button class="link" id="reset" type="button" style="color:var(--plum)">${L(lang, 'Reset app', 'ऐप रीसेट करें')}</button></div>`);
    setListening('pmic', listening);

    const root = $('#screen');
    $('#pform').addEventListener('change', save);
    on(root, '#pmic', 'click', byVoice);
    on(root, '#noexample', 'click', () => { for (const v of store.visits.filter((x) => x.sample)) store.removeVisit(v.id); toast(L(lang, 'Removed.', 'हटा दिया।')); draw(); });
    on(root, '#notify', 'click', () => Notification.requestPermission().then(draw));
    on(root, '#reset', 'click', () => {
      if (window.confirm(L(lang, 'Delete everything Saathi has saved on this phone?', 'इस फ़ोन पर साथी का सब कुछ मिटा दें?'))) { store.reset(); go('#/welcome'); }
    });
  }

  function save() {
    const val = (id) => $('#' + id).value;
    const meals = {};
    for (const k of ['breakfast', 'lunch', 'dinner', 'sleep']) meals[k] = val(k) || DEFAULT_MEALS[k];
    const before = { ...store.profile, pace: store.profile.pace != null ? store.profile.pace : voice.pace };
    store.setProfile({ name: val('name').trim(), lang: val('lang'), meals, conditions: val('conditions'), caregiver: val('caregiver'), caregiverPhone: val('caregiverPhone').trim(), pace: Number(val('pace')) });
    voice.pace = Number(val('pace'));
    setLanguage(store.profile.lang);
    refreshSampleLanguage(store.profile.lang).then(draw);
    const said = describeChanges(before, store.profile, store.profile.lang);
    if (said) toast(said, 6000);   // nothing changed: nothing to say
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
          const before = { ...p };
          store.setProfile({ meals: { ...DEFAULT_MEALS, ...(p.meals || {}), [meal]: value } });
          const msg = describeChanges(before, store.profile, lang) || L(lang, 'That’s already the time I have.', 'यही समय पहले से है।');
          toast(msg, 6000); voice.speak(msg, lang);
        }
      } else if (langHit) {
        const before = { ...p };
        store.setProfile({ lang: langHit[0] });
        setLanguage(langHit[0]);
        await refreshSampleLanguage(langHit[0]);
        toast(describeChanges(before, store.profile, langHit[0]) || `${langHit[1].native} · ${langHit[1].name}`, 6000);
      } else if (/family|beta|beti|बेटा|बेटी|son|daughter|tell|बताना/i.test(text)) {
        const { value } = await api.parse('caregiver', text, lang).catch(() => ({ value: null }));
        if (value) {
          const before = { ...p };
          store.setProfile({ caregiver: value });
          const msg = describeChanges(before, store.profile, lang);
          if (msg) { toast(msg, 6000); voice.speak(msg, lang); }
        }
      } else {
        toast(L(lang, `I heard “${text}”. Try “I have lunch at 2 now.”`, `मैंने सुना “${text}”। जैसे कहिए “अब मैं दो बजे खाना खाती हूँ।”`), 5000);
      }
    } catch (err) { listening = false; toast(explain(err)); }
    draw();
  }

  draw();
  return () => { if (ctl) ctl.abort(); };
}
