// Ask Saathi, from the bottom bar on any tab. Voice first: the sheet opens already listening.
// When it's too noisy to hear, or the person prefers, a keyboard button turns it into a chat.
import { esc, $, explain, bigMic, setListening, typeBtn, MIC_SVG, KEYBOARD_SVG } from './ui.js';
import { store } from './store.js';
import { voice } from './voice.js';
import { api } from './api.js';
import { dosesFor } from './schedule.js';
import { formatTime, tl } from './i18n.js';

const L = (lang, en, hi) => (lang === 'hi' ? hi : en);
const CLOSE_SVG = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const SEND_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"/><path d="M13 6l6 6-6 6"/></svg>';

export function askSheet({ greet = false } = {}) {
  const p = store.profile || {};
  const lang = p.lang || 'hi';
  const box = $('#overlay');
  const s = { mode: 'listen', thread: [], busy: false };   // mode: listen | answered | noisy | chat
  let ctl = null;
  let open = true;

  // They talked over an answer: stop (the voice already has) and listen to what they're saying.
  const onBarge = () => { if (open && (s.mode === 'answered' || s.greeting)) { s.greeting = false; listen(); } };
  window.addEventListener('saathi-barge', onBarge);
  const close = () => {
    open = false; if (ctl) ctl.abort(); voice.stopSpeaking(); voice.bargeIn = true;
    window.removeEventListener('saathi-barge', onBarge); box.innerHTML = '';
  };

  function draw() {
    if (!open) return;
    voice.bargeIn = s.mode !== 'chat';   // typing: keyboard taps mustn't cut the answer off
    const thread = s.thread.map((m) => m.me
      ? `<p class="bubble me" lang="${lang}">${esc(m.text)}</p>`
      : `<p class="bubble saathi${m.wait ? ' wait' : ''}" lang="${lang}">${m.wait ? esc(m.text) : `<span data-say="${esc(m.text)}">${esc(m.text)}</span>`}</p>`).join('');
    let body = '';
    let foot = '';
    if (s.mode === 'listen') {
      body = `<div class="ask-center">
        ${bigMic('askmic', L(lang, 'Listening. Tap when you’re done', 'सुन रही हूँ। बोल चुकें तो दबाइए'))}
        ${s.hello ? `<h3 lang="${lang}"><span data-say="${esc(s.hello)}">${esc(s.hello)}</span></h3>` : `<h3>${L(lang, 'I’m listening…', 'सुन रही हूँ…')}</h3>`}
        <div class="ask-bars" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
        <p>${L(lang, 'Ask anything, like “Which medicine do I take after lunch?”', 'कुछ भी पूछिए, जैसे “दोपहर के खाने के बाद कौन-सी दवा लेनी है?”')}</p></div>`;
      foot = `<div class="ask-foot">${typeBtn('askkbd', L(lang, 'Type instead', 'लिखकर पूछें'))}<p class="small">${L(lang, 'Type instead', 'लिखकर पूछें')}</p></div>`;
    } else if (s.mode === 'noisy') {
      body = `<div class="ask-center">
        <div class="ask-noisy-mic">${MIC_SVG}</div>
        <h3>${L(lang, 'It’s a bit noisy. I couldn’t hear you clearly.', 'यहाँ थोड़ा शोर है। मैं ठीक से सुन नहीं पाई।')}</h3>
        <p>${L(lang, 'Move somewhere quieter and try again, or type your question.', 'किसी शांत जगह जाकर फिर कोशिश कीजिए, या अपना सवाल लिखिए।')}</p>
        <div class="grid2" style="width:100%"><button class="btn primary" id="askagain">${L(lang, 'Try again', 'फिर से')}</button>
          <button class="btn ghost" id="asktype">${KEYBOARD_SVG} ${L(lang, 'Type it', 'लिखें')}</button></div></div>`;
    } else {
      body = `<div class="ask-body" id="askthread">${thread}</div>`;
      foot = s.mode === 'chat'
        ? `<form class="chat-bar" id="askform">
            <button class="round voice" type="button" id="askvoice" aria-label="${L(lang, 'Speak instead', 'बोलकर पूछें')}">${MIC_SVG}</button>
            <label for="askbox" class="sr-only">${L(lang, 'Type your question', 'अपना सवाल लिखिए')}</label>
            <input id="askbox" lang="${lang}" autocomplete="off" placeholder="${L(lang, 'Type your question…', 'अपना सवाल लिखिए…')}" ${s.busy ? 'disabled' : ''}>
            <button class="round send" type="submit" aria-label="${L(lang, 'Send', 'भेजें')}">${SEND_SVG}</button></form>`
        : `<div class="ask-foot"><div class="mic-row">${bigMic('askmic', L(lang, 'Ask another question', 'और पूछें'))}${typeBtn('askkbd', L(lang, 'Type instead', 'लिखकर पूछें'))}</div>
            <p class="small">${L(lang, 'Tap to ask another', 'और पूछने के लिए दबाइए')}</p></div>`;
    }
    box.innerHTML = `<div class="sheet-bg" id="askbg"><div class="sheet ask-sheet" role="dialog" aria-label="${L(lang, 'Helper', 'मदद')}">
      <div class="ask-head"><h2>${L(lang, 'Helper', 'मदद')}</h2><button class="ask-close" id="askclose" aria-label="${L(lang, 'Close', 'बंद करें')}">${CLOSE_SVG}</button></div>
      ${body}${foot}</div></div>`;
    if (s.mode === 'answered') { const w = $('#askmic-wrap', box); if (w) w.style.cssText = 'width:84px;height:84px;margin:0'; }
    if (s.mode === 'listen') setListening('askmic', !s.greeting);   // still saying hello: not listening yet
    const th = $('#askthread', box); if (th) th.scrollTop = th.scrollHeight;
    bind();
  }

  function bind() {
    const on = (id, fn) => { const el = $(id, box); if (el) el.addEventListener('click', fn); };
    on('#askclose', close);
    $('#askbg', box).addEventListener('click', (e) => { if (e.target.id === 'askbg') close(); });
    on('#askmic', () => { if (s.mode === 'listen') { if (ctl) ctl.abort(); } else listen(); });
    on('#askkbd', chat);
    on('#asktype', chat);
    on('#askagain', listen);
    on('#askvoice', listen);
    const form = $('#askform', box);
    if (form) {
      form.addEventListener('submit', (e) => { e.preventDefault(); const v = $('#askbox', box).value.trim(); if (v) ask(v); });
      const input = $('#askbox', box); if (input && !s.busy) input.focus();
    }
  }

  function chat() { if (ctl) ctl.abort(); voice.stopSpeaking(); s.mode = 'chat'; draw(); }

  async function listen() {
    voice.stopSpeaking();
    if (!voice.canHear) { s.mode = 'chat'; draw(); return; }
    s.mode = 'listen'; draw();
    ctl = new AbortController();
    const mine = ctl;
    let r = null;
    try {
      r = await voice.hear({ lang, languages: [lang, 'en'], signal: ctl.signal });
    } catch (err) {
      if (!open || mine.signal.aborted) return;
      s.mode = 'noisy'; draw(); return;
    }
    if (!open || s.mode !== 'listen' || (mine.signal.aborted && !(r && r.text))) return;
    // Nothing clear came through: usually noise. Offer to try again or type.
    if (!r || !r.text || r.text.replace(/[^\p{L}\p{N}]/gu, '').length < 2) { s.mode = 'noisy'; draw(); return; }
    await ask(r.text, 'answered');
  }

  async function ask(question, after = s.mode === 'chat' ? 'chat' : 'answered') {
    s.hello = '';
    s.thread.push({ me: true, text: question });
    const wait = { text: L(lang, 'Thinking…', 'सोच रही हूँ…'), wait: true };
    s.thread.push(wait);
    s.mode = after; s.busy = true; draw();
    let answer;
    try {
      // Everything the person can see about each visit, newest first: the plan, what was said, the prescription.
      // The example visit counts like any other, and is rebuilt in the new language when the language changes.
      const visits = store.visits.filter((v) => v.confirmed)
        .sort((a, b) => String(b.date).localeCompare(String(a.date)))
        .map((v) => ({
          date: v.date,
          plan: v.plan,
          conversation: (v.transcript || []).filter((l) => l.text)
            .map((l) => ({ who: l.who, said: l.translation || l.text })),
          prescription: v.rxText || undefined
        }));
      // Today's doses at the person's own meal times, so "when do I take…" gets their real time.
      const schedule = dosesFor().map((d) => ({ medicine: d.med.name, dose: d.med.dose, amount: d.med.amount, meal: d.meal, food: d.med.food, time: formatTime(d.time, 'en'), status: d.status }));
      const r = await api.ask(question, visits, { meals: p.meals }, lang, { schedule, pace: voice.pace });
      answer = r.answer;
      voice.provide(answer, lang, r.audios, r.mime);
    } catch (err) { answer = explain(err); }
    if (!open) return;
    Object.assign(wait, { text: answer, wait: false });
    s.busy = false;
    voice.speak(answer, lang);   // starts right away: the voice came with the answer
    draw();
  }

  if (!greet) { listen(); return; }
  // Opened by "Hey Saathi": say hello by name, then listen.
  (async () => {
    // Same screen as tapping Helper: the listening view, with the hello as its heading.
    s.mode = 'listen'; s.greeting = true; draw();
    const hello = await tl('wakeHello', lang, { name: p.name || '' });
    if (!open) return;
    s.hello = hello; draw();
    await voice.speak(hello, lang);
    s.greeting = false;
    if (open && s.mode === 'listen' && !voice.mic.listening) listen();
  })();
}
