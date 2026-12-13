// First launch + casual setup.
// One tap starts listening and the mic stays on: Saathi asks, listens, confirms, moves on.
// The first sentence tells us the language; everything after is in that language.
import { render, esc, bigMic, setListening, BARS, explain, toast, $, on, pickLanguage, scriptRow, typeBtn, SEND_SVG } from '../ui.js';
import { t, tl, LANGS, intentAsync, mentionsSaathi, formatTime, langPill } from '../i18n.js';
import { api } from '../api.js';
import { store } from '../store.js';
import { setLanguage } from '../localize.js';
import { voice, DEFAULT_PACE } from '../voice.js';
import { DEFAULT_MEALS } from '../schedule.js';
import { loadSample, addSampleVisit } from '../sample.js';

const L = (lang, en, hi) => (lang === 'hi' ? hi : en);
const GLOBE_SVG = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z"/></svg>';

// General questions first; follow-ups are only asked for what the answer left out.
const QUESTIONS = [
  { kind: 'conditions', key: 'q_conditions', label: ['Sees the doctor for', 'डॉक्टर के पास'] },
  { kind: 'meals', key: 'q_meals', label: ['Meals', 'खाने का समय'] },
  { kind: 'carer', key: 'q_carer', label: ['Takes care of you', 'देखभाल करते हैं'] },
  { kind: 'wake', key: 'q_wake', label: ['Wake word', 'बुलाने का शब्द'] }
];
const FOLLOW_UP = {
  breakfast: { kind: 'breakfast', key: 'q_breakfast', parent: 'meals' },
  lunch: { kind: 'lunch', key: 'q_lunch', parent: 'meals' },
  dinner: { kind: 'dinner', key: 'q_dinner', parent: 'meals' },
  phone: { kind: 'phone', key: 'q_phone', parent: 'carer' }
};
const MEAL_LABEL = { breakfast: ['Breakfast', 'नाश्ता'], lunch: ['Lunch', 'दोपहर'], dinner: ['Dinner', 'रात'] };
// Said they don't eat a meal: gently encourage three meals a day instead of asking a time.
const ENCOURAGE = (meal, time) => ({ kind: 'encourage', meal, time, key: 'q_encourage', parent: 'meals' });
const MEAL_WHEN = { breakfast: ['breakfast', 'सुबह'], lunch: ['lunch', 'दोपहर'], dinner: ['dinner', 'रात'] };
const NOT_EATING = /(नहीं|नही|मत|nahi|nahin|nai|don.?t|do not|dont|never|skip|no\b|not\b|ಇಲ್ಲ|இல்லை|లేదు|না|નથી|ਨਹੀਂ|نہیں|ନାହିଁ|ഇല്ല)/i;
// Clauses of one answer: "I eat breakfast at 8 but don't eat lunch" -> two parts.
const CLAUSES = /[,.;।!?]|\b(?:but|and|lekin|par|aur)\b|लेकिन|पर|और|मगर/i;
// Where a skipped meal could fit: between their other meals, else a usual time.
function suggestTime(meal, known) {
  const toMin = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
  const fmt = (n) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
  const ok = (t) => /^\d{2}:\d{2}$/.test(t || '');
  if (meal === 'lunch' && ok(known.breakfast) && ok(known.dinner)) {
    const mid = Math.round((toMin(known.breakfast) + toMin(known.dinner)) / 2 / 30) * 30;
    return fmt(Math.min(14 * 60, Math.max(12 * 60 + 30, mid)));
  }
  if (meal === 'breakfast' && ok(known.lunch)) return fmt(Math.max(7 * 60, Math.min(9 * 60, toMin(known.lunch) - 300)));
  if (meal === 'dinner' && ok(known.lunch)) return fmt(Math.max(19 * 60, Math.min(21 * 60, toMin(known.lunch) + 420)));
  return { breakfast: '08:00', lunch: '13:00', dinner: '20:00' }[meal];
}
// Digits from a spoken or typed phone number, in any Indian script.
function phoneDigits(text) {
  const d = String(text || '').replace(/[०-९০-৯੦-੯૦-૯୦-୯௦-௯౦-౯೦-೯൦-൯۰-۹٠-٩]/g, (c) => String((c.charCodeAt(0) - 0x30) % 16 % 10))
    .replace(/[^\d+]/g, '');
  return d.replace(/\D/g, '').length >= 7 ? d : '';
}
const canPickContact = () => 'contacts' in navigator && 'select' in navigator.contacts;
const MEAL_WORDS = { breakfast: /breakfast|nashta|नाश्ता|सुबह/i, lunch: /lunch|dopahar|दोपहर/i, dinner: /dinner|raat|रात/i };

export function onboarding({ go, startAt = 'hello' }) {
  // Words that fill a question's blanks: which meal and a time for it, or who takes care of them.
  const qVars = (q, lang) => {
    if (!q) return {};
    if (q.kind === 'encourage') return { meal: MEAL_WHEN[q.meal][lang === 'hi' ? 1 : 0], time: formatTime(q.time, lang) };
    if (q.meal) return { meal: MEAL_WHEN[q.meal][lang === 'hi' ? 1 : 0] };
    if (q.kind === 'phone') return { carer: (s.answers.carer && (s.answers.carer.saved || s.answers.carer.value)) || L(lang, 'them', 'उनका') };
    return {};
  };
  const s = {
    stage: startAt === 'setup' && store.profile ? 'q' : 'hello',
    phase: 'idle',          // idle | listen | speaking | thinking | heard | notheard
    on: false,
    lang: (store.profile && store.profile.lang) || 'hi',
    name: (store.profile && store.profile.name) || '',
    detectedText: '',
    i: 0,
    queue: QUESTIONS.slice(),   // grows when an answer needs a follow-up
    answer: null,
    answers: {},
    tries: 0,
    question: '',
    showType: false,
    keyNote: false,           // the key didn't work: say so and stop
    picked: false             // chose their language from the list instead of speaking first
  };
  let ctl = null;
  let decision = null;
  let alive = true;

  const decide = (d) => { decision = d; if (ctl) ctl.abort(); voice.stopSpeaking(); };

  function draw() {
    if (!alive) return;
    const lang = s.lang;
    if (s.stage !== 'hello' || s.detectedText || s.fixedLang) setLanguage(lang);
    const hindiUi = s.stage !== 'hello' && lang === 'hi';
    const listening = s.on && s.stage !== 'done';
    let top = '', title = '', sub = '';

    // Same top on every setup screen: wordmark, progress (your name is step one) and Skip.
    const cur = s.stage === 'q' ? s.queue[s.i] : null;
    const step = cur ? 1 + QUESTIONS.findIndex((q) => q.kind === (cur.parent || cur.kind)) : 0;
    const total = QUESTIONS.length + 1;
    const dots = Array.from({ length: total }, (_, k) => `<i class="${k < step ? 'done' : k === step ? 'now' : ''}"></i>`).join('');
    // No Skip on the first screen; when the language isn't recognised, Skip opens the language list;
    // during the questions it goes home with a reminder to finish later.
    // Skip appears once the name has been said; when the language wasn't recognised, Choose language opens the list.
    const afterName = s.stage === 'q' || (s.stage === 'hello' && s.detectedText);
    const skipBtn = afterName ? `<button class="link" id="skip">${L(lang, 'Skip for now', 'अभी छोड़ें')}</button>` : '<span></span>';
    const keyNote = s.keyNote
      ? `<div class="key-note" role="alert"><p><b>Voice isn’t available right now.</b> The Sarvam key isn’t working in this copy, so I can’t listen or speak. Add SARVAM_API_KEY to the .env file and restart.</p></div>` : '';
    top = `<p class="wordmark" data-keep>SAATHI</p>${keyNote}${s.stage !== 'done' ? `<div class="row between" style="width:100%;min-height:40px"><div class="dots" aria-label="Step ${step + 1} of ${total}">${dots}</div>
      ${skipBtn}</div>` : ''}`;
    if (s.stage === 'unknown') {
      title = 'Sorry, I couldn’t tell which language that was.';
      sub = 'Could you tell me your name once more? Or tap Choose language to pick it from the list.';
    } else if (s.stage === 'hello') {
      title = 'Namaste! I’m Saathi.';
      sub = 'What’s your name? Talk to me in any language you like, and I’ll talk back the same way.';
      if (s.picked && !s.detectedText) {
        title = t('pickedHello', lang, { lang: LANGS[lang].native });
        sub = '';
      }
      if (s.detectedText) {
        [title, sub] = splitFirst(t('greetDetected', lang, { name: s.name, lang: LANGS[lang].native }));
      }
    } else if (s.stage === 'q') {
      title = s.question || t(cur.key, lang, qVars(cur, lang));
    } else {
      [title, sub] = splitFirst(t('setupDone', lang, { name: s.name }));
    }

    const statusText = {
      idle: (s.stage === 'hello' && !s.picked && !s.detectedText) || s.stage === 'unknown' ? 'Tap to speak' : L(lang, 'Tap to speak', 'बोलने के लिए दबाइए'),
      listen: hindiUi ? 'सुन रही हूँ…' : 'Listening…',
      speaking: hindiUi ? 'बोल रही हूँ…' : 'Speaking…',
      thinking: hindiUi ? 'समझ रही हूँ…' : 'Understanding…',
      heard: hindiUi ? 'सुन रही हूँ…' : 'Listening…',
      notheard: hindiUi ? 'माफ़ कीजिए, ठीक से सुन नहीं पाई। फिर से कहिए।' : 'Sorry, I didn’t catch that. Please say it again.'
    }[s.on && !(s.showType && (s.phase === 'listen' || s.phase === 'heard' || s.phase === 'notheard')) ? s.phase : 'idle'] || '';

    const heardCard = (s.stage === 'hello' && s.detectedText) || (s.stage === 'q' && s.answer)
      ? `<div class="heard">
          <p class="eyebrow">${hindiUi ? 'आपने कहा' : 'You said'}</p>
          <p class="said" lang="${lang}">${esc(s.stage === 'hello' ? s.detectedText : s.answer.text)}</p>
          ${s.stage === 'q' && s.answer.saved ? `<p style="text-align:center;margin-top:8px"><span class="chip">${hindiUi ? 'सेव होगा' : 'I’ll save'} · ${esc(s.answer.saved)}</span></p>` : ''}
        </div>` : '';

    // Caretaker's number: say it, type it, or pick it from the phone's contacts.
    const phoneButtons = cur && cur.kind === 'phone' && !s.answer
      ? `<div class="grid2">${canPickContact() ? `<button class="btn ghost" id="contact" type="button">${L(lang, 'Choose from contacts', 'कॉन्टैक्ट से चुनें')}</button>` : `<button class="btn ghost" id="typephone" type="button">${L(lang, 'Type the number', 'नंबर लिखें')}</button>`}
         <button class="btn ghost" id="nophone" type="button">${L(lang, 'Not now', 'अभी नहीं')}</button></div>` : '';
    const answerButtons = s.stage === 'q' && s.answer
      ? `<div class="grid2"><button class="btn ghost" id="again">${L(lang, 'Say it again', 'फिर से कहूँ')}</button>
         <button class="btn pink" id="yes">${L(lang, 'Yes, that’s right', 'हाँ, सही है')}</button></div>` : '';

    const phoneStep = cur && cur.kind === 'phone';
    const typeBox = s.showType && s.stage !== 'done'
      ? `<form id="typeform" class="row"><input class="text-input" id="typed" ${phoneStep ? 'type="tel" inputmode="tel"' : ''} placeholder="${s.stage === 'hello' ? 'Type your name' : phoneStep ? L(lang, 'Phone number', 'फ़ोन नंबर') : L(lang, 'Type your answer', 'अपना जवाब लिखें')}" autocomplete="off">
         <button class="send-btn" type="submit" aria-label="${L(lang, 'Send', 'भेजें')}">${SEND_SVG}</button></form>` : '';

    // Bottom row: keyboard on the far left; Choose language on the far right until the language is known.
    const choose = (s.stage === 'hello' && !s.detectedText) || s.stage === 'unknown'
      ? `<button class="lang-link" id="pick" type="button" data-keep>${s.picked ? L(lang, 'Change language', 'भाषा बदलें') : 'Choose language'}</button>` : '';
    const foot = s.stage !== 'done'
      ? `<div class="setup-foot">${typeBtn('kbd', L(lang, 'Type instead', 'लिखकर बताइए')).replace('class="icon-btn"', `class="icon-btn${s.showType ? ' on' : ''}"`)}<span class="grow"></span>${choose}</div>` : '';
    // Language chip on the left once Saathi knows it; the script toggle always on the right.
    const knownLang = s.stage === 'q' || s.stage === 'done' || s.detectedText || s.picked;

    const summary = s.stage === 'done'
      ? `<div class="card summary">${summaryRows().map(([k, v, tight]) => `<div class="list-row${tight ? ' tight' : ''}"><span class="grow muted">${esc(k)}</span><b style="text-align:right">${esc(v)}</b></div>`).join('')}</div>` : '';
    // While Saathi says the title (and the line under it), the words light up in step with the voice.
    const sayTitle = s.stage !== 'unknown' && !(s.stage === 'hello' && !s.detectedText && !s.picked);

    render(`
      <div class="center stack setup" style="flex:1">
        ${top}
        ${scriptRow(knownLang ? langPill(lang) : '', true)}
        ${cur && cur.parent ? `<p class="eyebrow" style="color:var(--plum)">${cur.kind === 'encourage' ? L(lang, 'A note for your health', 'सेहत की एक बात') : L(lang, 'Just one more thing', 'बस एक बात और')}</p>` : ''}
        <h1 lang="${(s.stage === 'hello' && !s.detectedText && !s.picked) || s.stage === 'unknown' ? 'en' : lang}" style="margin-top:8px"><span${sayTitle ? ` data-say="${esc(title)}"` : ''}>${esc(title)}</span></h1>
        ${sub ? `<p class="sub" lang="${lang}"><span${sayTitle ? ` data-say="${esc(sub)}"` : ''}>${esc(sub)}</span></p>` : ''}
        <div class="grow" style="display:flex;flex-direction:column;justify-content:center;gap:8px;width:100%">
          ${s.stage === 'done' ? summary : `<div class="mic-stage${s.showType ? ' typing' : ''}">${bigMic('mic', s.on ? 'Pause listening' : 'Tap to speak')}
            <p class="mic-status" aria-live="polite">${esc(statusText)}</p></div>`}
        </div>
        <div class="stack" style="width:100%">
          ${heardCard}
          ${answerButtons}
          ${phoneButtons}
          ${typeBox}
          ${foot}
          ${s.stage === 'done' ? `<button class="btn pink big" id="finish">${L(lang, 'Take me home', 'होम पर चलें')}</button>` : ''}
        </div>
      </div>`);

    setListening('mic', listening && !s.showType);
    voice.bargeIn = !s.showType;
    bind();
  }

  function bind() {
    const root = $('#screen');
    on(root, '#mic', 'click', () => {
      // Typing: the mic closes the keyboard and listens again.
      if (s.on && s.showType) { s.showType = false; if (ctl) ctl.abort(); draw(); return; }
      if (s.on) pause(); else { s.showType = false; start(); }
    });
    on(root, '#skip', 'click', skipToHome);
    // Language not recognised: choose it from the list and carry on in it; skipping uses Hindi.
    on(root, '#pick', 'click', () => (s.stage !== 'unknown' ? pickLanguage(choose, null) : pickLanguage(choose, null, {
      lead: 'I couldn’t tell which language you spoke. Choose the one you’re comfortable with, or skip and I’ll use Hindi. You can finish setup later from Home.',
      skipLabel: 'Skip · continue in Hindi',
      onSkip: () => { s.lang = 'hi'; skipToHome(); }
    })));
    on(root, '#again', 'click', () => decide('again'));
    on(root, '#yes', 'click', () => decide('yes'));
    on(root, '#finish', 'click', finish);
    on(root, '#nophone', 'click', () => decide('skip'));
    // Keyboard beside the mic: type instead of speaking (and back again).
    on(root, '#kbd', 'click', () => { s.showType = !s.showType; if (ctl) ctl.abort(); draw(); const el = $('#typed'); if (el) el.focus(); });
    on(root, '#typephone', 'click', () => { s.showType = true; if (ctl) ctl.abort(); draw(); const el = $('#typed'); if (el) el.focus(); });
    on(root, '#contact', 'click', async () => {
      try {
        const [c] = await navigator.contacts.select(['name', 'tel'], { multiple: false });
        const tel = c && c.tel && c.tel[0];
        if (tel) { s.typed = tel; decide('typed'); }
      } catch { /* closed the picker */ }
    });
    const form = $('#typeform');
    if (form) form.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = $('#typed').value.trim();
      if (!v) return;
      // Listening already: hand the words to it. Not started yet: start, and use these words first.
      if (s.on) { s.typed = v; decide('typed'); } else { s.pendingTyped = v; start(); }
    });
  }

  // Picked a language from the list: from here on everything is in it, starting with their name.
  async function choose(code) {
    decide('pause');
    Object.assign(s, { lang: code, fixedLang: true, picked: true, stage: 'hello', detectedText: '', phase: 'idle', on: false, tries: 0 });
    setLanguage(code);
    draw();
    await start();
    if (!s.on) return;
  }

  function pause() {
    s.on = false;
    decide('pause');
    s.phase = 'idle';
    draw();
  }

  // The key isn't working: say so at the top and go no further.
  function stopForKey() {
    decide('pause');
    s.on = false; s.phase = 'idle'; s.showType = false; s.keyNote = true;
    draw();
  }

  async function start() {
    if (!voice.canHear) return stopForKey();
    try { await voice.openMic(); } catch (err) { toast(explain(err)); return; }
    s.on = true;
    decision = null;
    if (s.stage === 'unknown') s.stage = 'hello';
    draw();
    if (s.stage === 'hello') helloLoop();
    else if (s.stage === 'q') questionLoop();
  }

  // While the keyboard is open the mic is off: Saathi waits for the typed answer instead,
  // and starts listening again only when the keyboard is closed.
  async function hear(languages) {
    if (s.pendingTyped) { const text = s.pendingTyped; s.pendingTyped = ''; return { text, language: s.lang }; }
    for (;;) {
      if (!alive || !s.on) return null;
      ctl = new AbortController();
      if (s.showType) {
        const sig = ctl.signal;
        await new Promise((res) => { if (sig.aborted) res(); else sig.addEventListener('abort', res, { once: true }); });
        if (decision) return null;
        continue;
      }
      try {
        const r = await voice.hear({
          lang: s.lang, languages, signal: ctl.signal,
          onState: (st) => { if (st === 'thinking') { s.phase = 'thinking'; draw(); } }
        });
        if (!r && s.showType && !decision) continue;   // stopped because the keyboard opened
        return r;
      } catch (err) {
        if (err.code === 'key_unavailable' || err.code === 'key_not_set' || err.code === 'no_stt' || err.status === 402) { stopForKey(); decision = 'pause'; return null; }
        toast(explain(err));
        return null;
      }
    }
  }

  async function say(text) {
    s.phase = 'speaking'; draw();
    await voice.speak(text, s.lang);
  }

  // ---- Step 1: name + language -------------------------------------------------
  async function helloLoop() {
    if (s.picked && !s.saidPicked) {
      s.saidPicked = true;
      const hello = await tl('pickedHello', s.lang, { lang: LANGS[s.lang].native });
      voice.prefetch(hello, s.lang);
      tl('setupIntro', s.lang).then((x) => voice.prefetch(x, s.lang));
      await say(hello);
      if (decision === 'pause' || !s.on) return;
    }
    while (alive && s.on && s.stage === 'hello') {
      s.phase = 'listen'; draw();
      // No language hint: Sarvam detects any of the 22.
      const langs = s.fixedLang ? [s.lang, 'en'] : ['unknown'];
      let r = await hear(langs);
      if (decision === 'typed') { r = { text: s.typed, language: s.lang }; decision = null; }
      if (decision === 'pause' || !s.on) return;
      if (!r || !r.text) { s.tries++; s.phase = 'notheard'; draw(); if (s.tries >= 2) { s.showType = true; draw(); } await wait(800); continue; }

      if (!s.fixedLang && !LANGS[r.language]) {
        // Couldn't place the language: ask again, or let them pick it.
        s.stage = 'unknown'; s.on = false; s.phase = 'idle'; draw();
        return;
      }
      // Detected once: keep that language for the rest of setup, so it never flips between answers.
      if (!s.fixedLang) { s.lang = r.language; s.fixedLang = true; }
      voice.userName = '';
      s.phase = 'thinking'; draw();
      const parsed = await api.parse('name', r.text, s.lang).catch(() => ({ value: null }));
      s.name = cleanName(parsed.display && s.lang !== 'en' ? parsed.display : parsed.value) || cleanName(r.text.split(/\s+/).pop()) || 'friend';
      voice.userName = parsed.value || s.name;
      s.detectedText = r.text;
      s.tries = 0;
      s.showType = false;
      draw();
      // Fetch all three lines at once, so each starts the moment the last one ends.
      const [greet, intro, first] = await Promise.all([
        tl('greetDetected', s.lang, { name: s.name, lang: LANGS[s.lang].native }), tl('setupIntro', s.lang), tl(s.queue[0].key, s.lang)]);
      [greet, intro, first].forEach((x) => voice.prefetch(x, s.lang));
      await say(greet);
      if (!s.on) return;
      await say(intro);
      s.stage = 'q'; s.i = 0; s.answer = null;
      return questionLoop();
    }
  }

  // ---- Step 2: the setup questions ------------------------------------------------
  async function questionLoop() {
    while (alive && s.on && s.stage === 'q' && s.i < s.queue.length) {
      const q = s.queue[s.i];
      decision = null;
      if (!s.answer) {
        s.question = await tl(q.key, s.lang, qVars(q, s.lang));
        draw();
        await say(s.question);
        if (decision && decision !== 'typed') { if (handle(decision, q)) continue; return; }
      }
      // Listen: either an answer, or a yes/no about the answer we already have.
      let r = null;
      if (decision !== 'typed') { s.phase = s.answer ? 'heard' : 'listen'; draw(); r = await hear([s.lang, 'en']); }
      if (decision === 'typed') { r = { text: s.typed, language: s.lang }; decision = null; }
      if (decision) { if (handle(decision, q)) continue; return; }
      if (!s.on) return;

      if (!r || !r.text) {
        if (s.answer) continue;           // waiting for "yes" — keep listening quietly
        s.tries++;
        s.phase = 'notheard'; draw();
        await say(await tl(s.tries >= 2 ? 'notHeardTap' : 'notHeard', s.lang));
        if (s.tries >= 2) { s.showType = true; draw(); }
        continue;
      }

      if (s.answer) {
        const intent = await intentAsync(r.text, s.lang);
        if (intent === 'yes') { handle('yes', q); continue; }
        if (intent === 'no') { s.answer = null; continue; }
      }
      s.tries = 0;
      s.phase = 'thinking'; draw();
      const ans = await interpret(q, r.text);
      s.showType = false;
      if (ans.skippedMeal) {
        // "No, I don't eat lunch": no time to confirm; gently encourage it instead, with a time that fits.
        s.queue.splice(s.i, 1, ENCOURAGE(q.kind, suggestTime(q.kind, knownMeals())));
        s.answer = null;
        continue;
      }
      s.answer = ans;
      // Agreeing to try a meal, or saying "Hey Saathi", is already the answer: no need to ask "is that right?".
      if (q.kind === 'encourage' || (q.kind === 'wake' && ans.value)) { draw(); handle('yes', q); continue; }
      draw();
      // While they confirm, fetch the next question's voice.
      const nextQ = s.queue[s.i + 1];
      if (nextQ && nextQ.kind !== 'phone') tl(nextQ.key, s.lang, qVars(nextQ, s.lang)).then((x) => voice.prefetch(x, s.lang));
      await say(`${String(s.answer.saved).replace(/[\s.।!]+$/, '')}. ${await tl('isThatRight', s.lang)}`);
    }
    if (alive && s.stage === 'q' && s.i >= s.queue.length) {
      s.stage = 'done'; s.on = false; draw();
      saveProfile();
      addExample();
      await voice.speak(await tl('setupDone', s.lang, { name: s.name }), s.lang);
    }
  }

  // Returns true if the loop should carry on.
  function handle(d, q) {
    decision = null;
    if (d === 'pause') return false;
    if (d === 'yes' && s.answer) {
      s.answers[q.kind === 'encourage' ? `enc_${q.meal}` : q.kind] = s.answer;
      // Someone else takes care of them: offer to save that person's number.
      if (q.kind === 'carer' && s.answer.value && !/^(myself|self|me|none|no one)$/i.test(String(s.answer.value).trim())) s.queue.splice(s.i + 1, 0, FOLLOW_UP.phone);
      if (q.kind === 'meals') {
        // Only ask about the meals they didn't mention.
        const v = s.answer.value || {};
        const skipped = new Set(v.skipped || []);
        const missing = ['breakfast', 'lunch', 'dinner'].filter((m) => !v[m]);
        s.queue.splice(s.i + 1, 0, ...missing.map((m) => (skipped.has(m) ? ENCOURAGE(m, suggestTime(m, v)) : FOLLOW_UP[m])));
      }
      s.answer = null; s.i++; s.tries = 0; return true;
    }
    if (d === 'again') { s.answer = null; return true; }
    if (d === 'skip') { s.answer = null; s.i++; s.tries = 0; s.showType = false; return true; }
    if (d === 'home') return false;
    return true;
  }

  async function interpret(q, text) {
    if (q.kind === 'encourage') {
      // Yes: keep the suggested time, or the time they named instead. No: leave that meal out.
      if ((await intentAsync(text, s.lang)) === 'no') return { text, value: null, saved: L(s.lang, `No ${q.meal} for now`, `अभी ${MEAL_WHEN[q.meal][1]} का खाना नहीं`) };
      const r = /\d|बजे|baje|o.?clock|am|pm/i.test(text) ? await api.parse(q.meal, text, s.lang).catch(() => ({})) : {};
      const time = /^\d{2}:\d{2}$/.test(r.value || '') ? r.value : q.time;
      return { text, value: time, saved: `${L(s.lang, MEAL_LABEL[q.meal][0], MEAL_LABEL[q.meal][1])} ${formatTime(time, s.lang)}` };
    }
    if (q.kind === 'phone') {
      if ((await intentAsync(text, s.lang)) === 'no') return { text, value: '', saved: L(s.lang, 'Not now', 'अभी नहीं') };
      let num = phoneDigits(text);
      if (!num) { const r = await api.parse('phone', text, s.lang).catch(() => ({})); num = phoneDigits(r.value); }
      return { text, value: num, saved: num ? num.replace(/^(\+?\d*?)(\d{5})(\d{5})$/, (m, a, b, c) => `${a ? a + ' ' : ''}${b} ${c}`) : L(s.lang, 'No number heard', 'नंबर सुनाई नहीं दिया') };
    }
    if (['breakfast', 'lunch', 'dinner'].includes(q.kind) && NOT_EATING.test(text) && !/\d/.test(text)) return { text, skippedMeal: true };
    if (q.kind === 'wake') {
      const ok = mentionsSaathi(text);
      return { text, value: ok, saved: ok ? await tl('wakeHeard', s.lang) : L(s.lang, 'Try saying “Hey Saathi”', '“हे साथी” कहकर देखिए') };
    }
    const r = await api.parse(q.kind, text, s.lang).catch(() => ({ value: null }));
    if (['breakfast', 'lunch', 'dinner'].includes(q.kind) && r.skipped) return { text, skippedMeal: true };
    if (q.kind === 'meals') {
      const v = r.value && typeof r.value === 'object' ? { ...r.value } : {};
      // Also catch "I don't eat lunch" when the model didn't mark it: a meal named in a clause
      // that says no is skipped, and never keeps a made-up time.
      const skipped = new Set(v.skipped || []);
      for (const part of text.split(CLAUSES)) if (part && NOT_EATING.test(part)) for (const m of Object.keys(MEAL_WORDS)) if (MEAL_WORDS[m].test(part)) skipped.add(m);
      for (const m of skipped) v[m] = null;
      v.skipped = [...skipped];
      const parts = ['breakfast', 'lunch', 'dinner'].filter((m) => /^\d{2}:\d{2}$/.test(v[m] || ''))
        .map((m) => `${L(s.lang, MEAL_LABEL[m][0], MEAL_LABEL[m][1])} ${formatTime(v[m], s.lang)}`);
      return { text, value: v, saved: parts.length ? parts.join(' · ') : (r.display || text) };
    }
    let saved = r.display || r.value || text;
    // Saathi says it back to them: "my son Ravi" becomes "your son Ravi".
    if (q.kind === 'carer') saved = toYour(saved);
    if (['breakfast', 'lunch', 'dinner'].includes(q.kind) && r.value) saved = formatTime(r.value, s.lang);
    return { text, value: r.value || text, saved };
  }

  function saveProfile(extra = {}) {
    const a = s.answers;
    const meals = { ...DEFAULT_MEALS };
    const said = (a.meals && a.meals.value) || {};
    for (const k of ['breakfast', 'lunch', 'dinner']) if (/^\d{2}:\d{2}$/.test(said[k] || '')) meals[k] = said[k];
    for (const k of ['breakfast', 'lunch', 'dinner']) {
      if (a[k] && /^\d{2}:\d{2}$/.test(a[k].value)) meals[k] = a[k].value;
      if (a[`enc_${k}`] && /^\d{2}:\d{2}$/.test(a[`enc_${k}`].value || '')) meals[k] = a[`enc_${k}`].value;
    }
    store.setProfile({
      name: s.name,
      lang: s.lang,
      conditions: a.conditions ? a.conditions.value : '',
      meals,
      caregiver: a.carer ? a.carer.value : '',
      caregiverPhone: a.phone ? a.phone.value || '' : '',
      wakeWord: 'Hey Saathi',
      pace: DEFAULT_PACE,
      sample: false,
      setupIncomplete: false,
      createdAt: new Date().toISOString(),
      ...extra
    });
  }

  // The meal times known so far: from the meals answer and any follow-ups.
  function knownMeals() {
    const a = s.answers;
    const out = { ...((a.meals && a.meals.value) || {}) };
    for (const m of ['breakfast', 'lunch', 'dinner']) {
      if (a[m] && /^\d{2}:\d{2}$/.test(a[m].value || '')) out[m] = a[m].value;
      if (a[`enc_${m}`]) out[m] = a[`enc_${m}`].value;
    }
    return out;
  }

  function summaryRows() {
    const lang = s.lang;
    const a = s.answers;
    const skipped = L(lang, 'Skipped', 'छोड़ा गया');
    const known = knownMeals();
    const carer = a.carer ? a.carer.saved + (a.phone && a.phone.value ? ` · ${a.phone.saved}` : '') : skipped;
    return [
      [L(lang, 'Sees the doctor for', 'डॉक्टर के पास'), a.conditions ? a.conditions.saved : skipped],
      ...['breakfast', 'lunch', 'dinner'].map((m) => [L(lang, MEAL_LABEL[m][0], MEAL_LABEL[m][1]),
        known[m] === null ? skipped : formatTime(/^\d{2}:\d{2}$/.test(known[m] || '') ? known[m] : DEFAULT_MEALS[m], lang), true]),
      [L(lang, 'Takes care of you', 'देखभाल करते हैं'), carer],
      [L(lang, 'Wake word', 'बुलाने का शब्द'), 'Hey Saathi']
    ];
  }

  // Skip during the questions: save what we have and finish later from Home.
  // After setup, an example visit fills Home and Visits so there's something to look at.
  async function addExample() {
    if (store.visits.length) return;
    try { await addSampleVisit(await loadSample(s.lang)); } catch { /* fine without it */ }
  }

  async function skipToHome() {
    decide('home');
    s.on = false;
    saveProfile({ setupIncomplete: true });
    await addExample();
    go('#/home');
  }

  async function finish() {
    if (!store.profile) saveProfile();
    await addExample();
    go('#/home');
  }

  draw();
  return () => { alive = false; decide('pause'); voice.bargeIn = true; };
}

// "my son Ravi" -> "your son Ravi"; "मेरा बेटा" -> "आपका बेटा" (and मेरी/मेरे).
function toYour(text) {
  return String(text)
    .replace(/\bmy\b/gi, (m) => (m[0] === 'M' ? 'Your' : 'your'))
    .replace(/\bmera\b/gi, 'aapka').replace(/\bmeri\b/gi, 'aapki').replace(/\bmere\b/gi, 'aapke')
    .replace(/मेरा/g, 'आपका').replace(/मेरी/g, 'आपकी').replace(/मेरे/g, 'आपके');
}

// "Namaste, Asha ji! So lovely…" -> ["Namaste, Asha ji!", "So lovely…"]
function splitFirst(text) {
  const m = String(text).match(/^(.+?[!।?])\s*(.*)$/s);
  return m ? [m[1], m[2]] : [String(text), ''];
}

function cleanName(n) {
  if (!n) return '';
  const s = String(n).replace(/[।.!,?"“”]/g, '').trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
