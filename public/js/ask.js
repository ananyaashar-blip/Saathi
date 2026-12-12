// Ask Saathi, from the bottom bar on any tab: tap the circle, ask, and hear the answer.
import { esc, $, explain, miniMic, setListening, scriptRow } from './ui.js';
import { store } from './store.js';
import { voice } from './voice.js';
import { api } from './api.js';
import { t, langPill } from './i18n.js';

const L = (lang, en, hi) => (lang === 'hi' ? hi : en);

// Ask Saathi: the sheet waits for a tap on the circle, then listens, shows the question, then the answer.
export function askSheet() {
  const p = store.profile || {};
  const lang = p.lang || 'hi';
  const box = $('#overlay');
  let ctl = null;
  const close = () => { if (ctl) ctl.abort(); voice.stopSpeaking(); box.innerHTML = ''; };
  const paint = (inner, listening = false) => {
    box.innerHTML = `<div class="sheet-bg" id="askbg"><div class="sheet">${scriptRow(listening ? langPill(lang, true) : '')}${inner}<button class="link" id="close">${L(lang, 'Close', 'बंद करें')}</button></div></div>`;
    $('#close', box).addEventListener('click', close);
    $('#askbg', box).addEventListener('click', (e) => { if (e.target.id === 'askbg') close(); });
    const mic = $('#askmic', box);
    if (mic) mic.addEventListener('click', listen);
  };
  const idle = (note = '') => paint(`<p class="eyebrow" style="color:#fff">${L(lang, 'Ask me about your visits', 'अपनी डॉक्टर की बातों के बारे में पूछिए')}</p>
    <div style="display:flex;justify-content:center">${miniMic('askmic', L(lang, 'Tap to ask', 'पूछने के लिए दबाएँ'))}</div>
    <p class="status" style="color:#fff">${note ? esc(note) : L(lang, 'Tap the circle, then ask your question', 'गोला दबाइए, फिर अपना सवाल पूछिए')}</p>
    <p class="small" style="color:#fff">${L(lang, 'For example: “When do I go back to the doctor?”', 'जैसे: “डॉक्टर के पास फिर कब जाना है?”')}</p>`);

  async function listen() {
    if (!voice.canHear) { idle(explain({ code: 'key_unavailable' })); return; }
    ctl = new AbortController();
    paint(`<p class="eyebrow" style="color:#fff">${L(lang, 'Ask me about your visits', 'अपनी डॉक्टर की बातों के बारे में पूछिए')}</p>
      <div style="display:flex;justify-content:center">${miniMic('askmic', L(lang, 'Listening', 'सुन रही हूँ'))}</div>
      <p class="status" style="color:#fff">${L(lang, 'Listening…', 'सुन रही हूँ…')}</p>`, true);
    setListening('askmic', true);
    try {
      const r = await voice.hear({ lang, languages: [lang, 'en'], signal: ctl.signal });
      if (!r || !r.text) { idle(t('notHeard', lang)); return; }
      const asked = `<p class="small" style="color:#fff">${L(lang, 'You asked', 'आपने पूछा')}</p><h2 lang="${lang}">“${esc(r.text)}”</h2>`;
      paint(`${asked}<div class="spinner"></div>`);
      const visits = store.visits.filter((v) => v.confirmed).map((v) => ({ date: v.date, plan: v.plan }));
      const { answer } = await api.ask(r.text, visits, { name: p.name, meals: p.meals }, lang);
      paint(`${asked}<div class="card" style="color:var(--navy);text-align:left"><p lang="${lang}"><span data-say="${esc(answer)}">${esc(answer)}</span></p></div>
        <div style="display:flex;justify-content:center">${miniMic('askmic', L(lang, 'Ask another', 'और पूछें'))}</div>`);
      await voice.speak(answer, lang);
    } catch (err) {
      idle(explain(err));
    }
  }
  idle();
}

