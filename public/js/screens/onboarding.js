// First launch + casual setup.
// One tap starts listening and the mic stays on: Saathi asks, listens, confirms, moves on.
// The first sentence tells us the language; everything after is in that language.
import { render, esc, bigMic, setListening, BARS, explain, toast, $, on, pickLanguage, scriptRow, sampleBanner, SAMPLE_NOTE } from '../ui.js';
import { t, tl, LANGS, intentAsync, mentionsSaathi, formatTime, langPill } from '../i18n.js';
import { api } from '../api.js';
import { store } from '../store.js';
import { setLanguage } from '../localize.js';
import { voice } from '../voice.js';
import { DEFAULT_MEALS } from '../schedule.js';
import { loadSample, applySample } from '../sample.js';

const L = (lang, en, hi) => (lang === 'hi' ? hi : en);

// General questions first; follow-ups are only asked for what the answer left out.
const QUESTIONS = [
  { kind: 'conditions', key: 'q_conditions', label: ['Sees the doctor for', 'डॉक्टर के पास'] },
  { kind: 'meals', key: 'q_meals', label: ['Meals', 'खाने का समय'] },
  { kind: 'sleep', key: 'q_sleep', label: ['Bedtime', 'सोने का समय'] },
  { kind: 'carer', key: 'q_carer', label: ['Takes care of you', 'देखभाल करते हैं'] },
  { kind: 'wake', key: 'q_wake', label: ['Wake word', 'बुलाने का शब्द'] }
];
const FOLLOW_UP = {
  breakfast: { kind: 'breakfast', key: 'q_breakfast', parent: 'meals' },
  lunch: { kind: 'lunch', key: 'q_lunch', parent: 'meals' },
  dinner: { kind: 'dinner', key: 'q_dinner', parent: 'meals' }
};
const MEAL_LABEL = { breakfast: ['Breakfast', 'नाश्ता'], lunch: ['Lunch', 'दोपहर'], dinner: ['Dinner', 'रात'] };
// Said they don't eat a meal: gently encourage three meals a day instead of asking a time.
const ENCOURAGE = (meal) => ({ kind: 'encourage', meal, key: 'q_encourage', parent: 'meals' });
const MEAL_WHEN = { breakfast: ['breakfast', 'सुबह'], lunch: ['lunch', 'दोपहर'], dinner: ['dinner', 'रात'] };
const NOT_EATING = /(नहीं|nahi|nahin|don.?t|do not|never|skip|no )/i;
const MEAL_WORDS = { breakfast: /breakfast|nashta|नाश्ता|सुबह/i, lunch: /lunch|dopahar|दोपहर/i, dinner: /dinner|raat|रात/i };

export function onboarding({ go, startAt = 'hello' }) {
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
    keyNote: false,           // the key didn't work: stop here and point to the sample data
    sample: null              // sample data being played, if any
  };
  let run = 0;                // bumps to cancel a playing sample (restart, leave)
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
    let top = '', title = '', sub = '', en = '';

    // Same top on every setup screen: wordmark, progress (your name is step one) and Skip.
    const cur = s.stage === 'q' ? s.queue[s.i] : null;
    const step = cur ? 1 + QUESTIONS.findIndex((q) => q.kind === (cur.parent || cur.kind)) : 0;
    const total = QUESTIONS.length + 1;
    const dots = Array.from({ length: total }, (_, k) => `<i class="${k < step ? 'done' : k === step ? 'now' : ''}"></i>`).join('');
    // No Skip on the first screen; when the language isn't recognised, Skip opens the language list;
    // during the questions it goes home with a reminder to finish later.
    // Skip appears once the name has been said (sample or real); before that, only if the language wasn't recognised.
    const afterName = s.stage === 'q' || (s.stage === 'hello' && s.detectedText);
    const skipBtn = s.stage === 'unknown' ? '<button class="link" id="skiplang">Skip for now</button>'
      : afterName ? `<button class="link" id="skip">${L(lang, 'Skip for now', 'अभी छोड़ें')}</button>` : '<span></span>';
    const keyNote = s.keyNote && !s.sample
      ? `<div class="key-note" role="alert"><p><b>Voice isn’t available right now.</b> The Sarvam key isn’t working in this copy, so I can’t listen. You can try Saathi with sample data instead: a sample person, doctor visit and reminders, with voices built in.</p>
          <button class="btn pink" id="keysample" type="button">Try with sample data</button></div>` : '';
    top = `<p class="wordmark" data-keep>SAATHI</p>${keyNote}${s.stage !== 'done' ? `<div class="row between" style="width:100%;min-height:40px"><div class="dots" aria-label="Step ${step + 1} of ${total}">${dots}</div>
      ${skipBtn}</div>` : ''}${s.sample ? sampleBanner(L(lang, 'SAMPLE DATA', 'सैंपल डेटा'), L(lang, SAMPLE_NOTE, 'आवाज़ें और अनुवाद मशीन से बनाए गए हैं, इसलिए इनमें गलतियाँ हो सकती हैं। यह सिर्फ़ डेमो के लिए है।'), L(lang, 'Restart sample', 'सैंपल फिर से शुरू करें')) : ''}`;
    if (s.stage === 'unknown') {
      title = 'Sorry, I couldn’t tell which language that was.';
      sub = 'Could you tell me your name once more? Or tap Skip for now to finish setup later.';
    } else if (s.stage === 'hello') {
      title = 'Namaste! I’m Saathi.';
      sub = 'What’s your name? Talk to me in any language you like, and I’ll talk back the same way.';
      if (s.detectedText) {
        title = t('greetDetected', lang, { name: s.name, lang: LANGS[lang].native }).split('!')[0] + '!';
        sub = t('greetDetected', lang, { name: s.name, lang: LANGS[lang].native }).split('!').slice(1).join('!').trim();
        if (lang !== 'en') en = `So lovely to meet you, ${s.name} ji. I’ll talk with you in ${LANGS[lang].name} from now on.`;
      }
    } else if (s.stage === 'q') {
      const qv = cur && cur.meal ? { meal: MEAL_WHEN[cur.meal][lang === 'hi' ? 1 : 0] } : {};
      title = s.question || t(s.queue[s.i].key, lang, qv);
      if (lang !== 'en') en = t(s.queue[s.i].key, 'en', cur && cur.meal ? { meal: MEAL_WHEN[cur.meal][0] } : {});
    } else {
      title = L(lang, `All set, ${s.name} ji!`, `सब तैयार है, ${s.name} जी!`);
      sub = L(lang, 'Here’s what I’ll remember. You can change any of it later, just by telling me.', 'मैं ये सब याद रखूँगी। कभी भी बस बोलकर बदल सकते हैं।');
    }

    const statusText = {
      idle: s.stage === 'hello' ? 'Tap and tell me your name' : s.stage === 'unknown' ? 'Tap and say your name again' : L(lang, 'Paused · tap the mic to carry on', 'रुका हुआ · माइक दबाकर फिर बोलिए'),
      listen: hindiUi ? 'सुन रही हूँ…' : 'Listening…',
      speaking: hindiUi ? 'बोल रही हूँ…' : 'Speaking…',
      thinking: hindiUi ? 'समझ रही हूँ…' : 'Understanding…',
      heard: s.sample ? L(lang, 'Sample answer…', 'सैंपल जवाब…') : hindiUi ? 'सुन रही हूँ… बस “हाँ” कहिए' : 'Listening… just say “yes”',
      notheard: hindiUi ? 'माफ़ कीजिए, ठीक से सुन नहीं पाई। फिर से कहिए।' : 'Sorry, I didn’t catch that. Please say it again.'
    }[s.on ? s.phase : 'idle'] || '';

    const heardCard = (s.stage === 'hello' && s.detectedText) || (s.stage === 'q' && s.answer)
      ? `<div class="heard">
          <p class="eyebrow">${hindiUi ? 'आपने कहा' : 'You said'}</p>
          <p class="said" lang="${lang}">${esc(s.stage === 'hello' ? s.detectedText : s.answer.text)}</p>
          ${s.stage === 'hello' ? `<p class="small">${esc(LANGS[lang].name)} detected</p>` : ''}
          ${s.stage === 'q' && s.answer.saved ? `<p style="text-align:center;margin-top:8px"><span class="chip">${hindiUi ? 'सेव होगा' : 'I’ll save'} · ${esc(s.answer.saved)}</span></p>` : ''}
        </div>` : '';

    const answerButtons = s.stage === 'q' && s.answer && !s.sample
      ? `<div class="grid2"><button class="btn ghost" id="again">${L(lang, 'Say it again', 'फिर से कहूँ')}</button>
         <button class="btn pink" id="yes">${L(lang, 'Yes, that’s right', 'हाँ, सही है')}</button></div>` : '';

    const typeBox = s.showType && s.stage !== 'done'
      ? `<form id="typeform" class="row"><input class="text-input" id="typed" placeholder="${s.stage === 'hello' ? 'Type your name' : L(lang, 'Type your answer', 'अपना जवाब लिखें')}" autocomplete="off">
         <button class="btn primary" type="submit">OK</button></form>` : '';

    const chips = s.stage === 'hello' && !s.detectedText && !s.on && !s.sample && !s.keyNote
      ? `<button class="link" id="pick">Try with sample data | 22 Indian Languages</button>` : '';

    const summary = s.stage === 'done'
      ? `<div class="card summary">${summaryRows().map(([k, v]) => `<div class="list-row"><span class="grow muted">${esc(k)}</span><b>${esc(v)}</b></div>`).join('')}</div>` : '';

    render(`
      <div class="center stack" style="flex:1">
        ${top}
        ${s.stage !== 'hello' || s.detectedText ? scriptRow(langPill(lang)) : ''}
        ${cur && cur.parent ? `<p class="eyebrow" style="color:var(--plum)">${cur.kind === 'encourage' ? L(lang, 'A note for your health', 'सेहत की एक बात') : L(lang, 'Just one more thing', 'बस एक बात और')}</p>` : ''}
        <h1 lang="${(s.stage === 'hello' && !s.detectedText) || s.stage === 'unknown' ? 'en' : lang}" style="margin-top:8px">${esc(title)}</h1>
        ${sub ? `<p class="sub" lang="${lang}">${esc(sub)}</p>` : ''}
        ${en ? `<p class="en" lang="en">${esc(en)}</p>` : ''}
        <div class="grow" style="display:flex;flex-direction:column;justify-content:center;gap:8px;width:100%">
          ${s.stage === 'done' ? summary : `${bigMic('mic', s.on ? 'Pause listening' : 'Start listening')}
            <div class="status">${s.on && (s.phase === 'listen' || s.phase === 'heard') ? BARS : ''}</div>
            <p class="status" style="min-height:0">${esc(statusText)}</p>
            ${s.on && s.stage === 'q' && !s.sample ? `<p class="small">${L(lang, 'Tap the mic to pause', 'रोकने के लिए माइक दबाएँ')}</p>` : ''}
            ${chips}`}
        </div>
        <div class="stack" style="width:100%">
          ${heardCard}
          ${answerButtons}
          ${typeBox}
          ${s.stage === 'done' ? `<button class="btn pink big" id="finish">${s.sample ? L(lang, 'Open Saathi with the sample', 'सैंपल के साथ साथी खोलें') : L(lang, 'Take me home', 'होम पर चलें')}</button>` : ''}
        </div>
      </div>`);

    setListening('mic', listening);
    bind();
  }

  function bind() {
    const root = $('#screen');
    on(root, '#mic', 'click', () => { if (s.sample) return; if (s.on) pause(); else start(); });
    on(root, '#skip', 'click', skipToHome);
    // Language not recognised: ask for it before going home; skipping uses Hindi.
    on(root, '#skiplang', 'click', () => pickLanguage((code) => { s.lang = code; skipToHome(); }, null, {
      lead: 'I couldn’t tell which language you spoke. Choose the one you’re comfortable with, or skip and I’ll use Hindi. You can finish setup later from Home.',
      skipLabel: 'Skip · continue in Hindi',
      onSkip: () => { s.lang = 'hi'; skipToHome(); }
    }));
    // Restart sample: back to the untouched first screen, no language chosen.
    on(root, '[data-sample-restart]', 'click', () => {
      run++; decide('pause'); voice.stopSpeaking();
      Object.assign(s, { sample: null, stage: 'hello', phase: 'idle', on: false, lang: 'hi', fixedLang: false, name: '',
        detectedText: '', i: 0, answer: null, answers: {}, question: '', tries: 0, queue: QUESTIONS.slice() });
      if (store.profile && store.profile.sampleProfile) store.reset();
      setLanguage('hi');
      document.documentElement.lang = 'en';
      draw();
    });
    on(root, '#again', 'click', () => decide('again'));
    on(root, '#yes', 'click', () => decide('yes'));
    on(root, '#finish', 'click', finish);
    on(root, '#pick', 'click', () => pickLanguage((code) => startSample(code), null, { sample: true }));
    on(root, '#keysample', 'click', () => pickLanguage((code) => startSample(code), null, { sample: true }));
    const form = $('#typeform');
    if (form) form.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = $('#typed').value.trim();
      if (v) { s.typed = v; decide('typed'); }
    });
  }

  function pause() {
    s.on = false;
    decide('pause');
    s.phase = 'idle';
    draw();
  }

  // The key isn't working: say so at the top, offer the sample data, and go no further.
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

  async function hear(languages) {
    ctl = new AbortController();
    try {
      return await voice.hear({
        lang: s.lang, languages, signal: ctl.signal,
        onState: (st) => { if (st === 'thinking') { s.phase = 'thinking'; draw(); } }
      });
    } catch (err) {
      if (err.code === 'key_unavailable' || err.code === 'key_not_set' || err.code === 'no_stt' || err.status === 402) { stopForKey(); decision = 'pause'; return null; }
      toast(explain(err));
      return null;
    }
  }

  async function say(text) {
    s.phase = 'speaking'; draw();
    await voice.speak(text, s.lang);
  }

  // ---- Step 1: name + language -------------------------------------------------
  async function helloLoop() {
    while (alive && s.on && s.stage === 'hello') {
      s.phase = 'listen'; draw();
      // No language hint: Sarvam detects any of the 22.
      const langs = s.fixedLang ? [s.lang, 'en'] : ['unknown'];
      let r = await hear(langs);
      if (decision === 'typed') { r = { text: s.typed, language: s.lang }; decision = null; }
      if (decision === 'pause' || !s.on) return;
      if (!r || !r.text) { s.tries++; s.phase = 'notheard'; draw(); if (s.tries >= 2) { s.showType = true; draw(); } await wait(1200); continue; }

      if (!s.fixedLang && !LANGS[r.language]) {
        // Couldn't place the language: ask again, or let them pick it.
        s.stage = 'unknown'; s.on = false; s.phase = 'idle'; draw();
        return;
      }
      if (!s.fixedLang) s.lang = r.language;
      voice.userName = '';
      s.phase = 'thinking'; draw();
      const parsed = await api.parse('name', r.text, s.lang).catch(() => ({ value: null }));
      s.name = cleanName(parsed.display && s.lang !== 'en' ? parsed.display : parsed.value) || cleanName(r.text.split(/\s+/).pop()) || 'friend';
      voice.userName = parsed.value || s.name;
      s.detectedText = r.text;
      s.tries = 0;
      s.showType = false;
      draw();
      await say(await tl('greetDetected', s.lang, { name: s.name, lang: LANGS[s.lang].native }));
      if (!s.on) return;
      await say(await tl('setupIntro', s.lang));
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
        s.question = await tl(q.key, s.lang, q.meal ? { meal: MEAL_WHEN[q.meal][s.lang === 'hi' ? 1 : 0] } : {});
        draw();
        await say(s.question);
        if (decision) { if (handle(decision, q)) continue; return; }
      }
      // Listen: either an answer, or a yes/no about the answer we already have.
      s.phase = s.answer ? 'heard' : 'listen'; draw();
      let r = await hear([s.lang, 'en']);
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
      s.answer = await interpret(q, r.text);
      s.showType = false;
      draw();
      await say(`${s.answer.saved}. ${await tl('isThatRight', s.lang)}`);
    }
    if (alive && s.stage === 'q' && s.i >= s.queue.length) {
      s.stage = 'done'; s.on = false; draw();
      saveProfile();
      await voice.speak(await tl('setupDone', s.lang, { name: s.name }), s.lang);
    }
  }

  // Returns true if the loop should carry on.
  function handle(d, q) {
    decision = null;
    if (d === 'pause') return false;
    if (d === 'yes' && s.answer) {
      s.answers[q.kind] = s.answer;
      if (q.kind === 'meals') {
        // Only ask about the meals they didn't mention.
        const v = s.answer.value || {};
        const skipped = new Set(v.skipped || []);
        const missing = ['breakfast', 'lunch', 'dinner'].filter((m) => !v[m]);
        s.queue.splice(s.i + 1, 0, ...missing.map((m) => (skipped.has(m) ? ENCOURAGE(m) : FOLLOW_UP[m])));
      }
      s.answer = null; s.i++; s.tries = 0; return true;
    }
    if (d === 'again') { s.answer = null; return true; }
    if (d === 'skip') { s.answer = null; s.i++; s.tries = 0; return true; }
    if (d === 'home') return false;
    return true;
  }

  async function interpret(q, text) {
    if (q.kind === 'encourage') {
      const ok = (await intentAsync(text, s.lang)) !== 'no';
      return { text, value: ok, saved: ok ? L(s.lang, `Will try ${q.meal}`, `${MEAL_WHEN[q.meal][1]} में कोशिश करेंगी`) : L(s.lang, 'Noted', 'ठीक है') };
    }
    if (q.kind === 'wake') {
      const ok = mentionsSaathi(text);
      return { text, value: ok, saved: ok ? await tl('wakeHeard', s.lang) : L(s.lang, 'Try saying “Hey Saathi”', '“हे साथी” कहकर देखिए') };
    }
    const r = await api.parse(q.kind, text, s.lang).catch(() => ({ value: null }));
    if (q.kind === 'meals') {
      const v = r.value && typeof r.value === 'object' ? { ...r.value } : {};
      // Also catch "I don't eat lunch" when the model didn't mark it.
      const skipped = new Set(v.skipped || []);
      if (NOT_EATING.test(text)) for (const m of Object.keys(MEAL_WORDS)) if (!v[m] && MEAL_WORDS[m].test(text)) skipped.add(m);
      v.skipped = [...skipped];
      const parts = ['breakfast', 'lunch', 'dinner'].filter((m) => /^\d{2}:\d{2}$/.test(v[m] || ''))
        .map((m) => `${L(s.lang, MEAL_LABEL[m][0], MEAL_LABEL[m][1])} ${formatTime(v[m], s.lang)}`);
      return { text, value: v, saved: parts.length ? parts.join(' · ') : (r.display || text) };
    }
    let saved = r.display || r.value || text;
    if (['breakfast', 'lunch', 'dinner', 'sleep'].includes(q.kind) && r.value) saved = formatTime(r.value, s.lang);
    return { text, value: r.value || text, saved };
  }

  function saveProfile(extra = {}) {
    const a = s.answers;
    const meals = { ...DEFAULT_MEALS };
    const said = (a.meals && a.meals.value) || {};
    for (const k of ['breakfast', 'lunch', 'dinner']) if (/^\d{2}:\d{2}$/.test(said[k] || '')) meals[k] = said[k];
    for (const k of ['breakfast', 'lunch', 'dinner', 'sleep']) if (a[k] && /^\d{2}:\d{2}$/.test(a[k].value)) meals[k] = a[k].value;
    store.setProfile({
      name: s.name,
      lang: s.lang,
      conditions: a.conditions ? a.conditions.value : '',
      meals,
      caregiver: a.carer ? a.carer.value : '',
      wakeWord: 'Hey Saathi',
      pace: 0.9,
      sample: false,
      setupIncomplete: false,
      createdAt: new Date().toISOString(),
      ...extra
    });
  }

  function summaryRows() {
    const lang = s.lang;
    const a = s.answers;
    const skipped = L(lang, 'Skipped', 'छोड़ा गया');
    const meals = { ...DEFAULT_MEALS, ...Object.fromEntries(Object.entries((a.meals && a.meals.value) || {}).filter(([, v]) => v)) };
    for (const m of ['breakfast', 'lunch', 'dinner']) if (a[m] && /^\d{2}:\d{2}$/.test(a[m].value)) meals[m] = a[m].value;
    return [
      [L(lang, 'Sees the doctor for', 'डॉक्टर के पास'), a.conditions ? a.conditions.saved : skipped],
      [L(lang, 'Meals', 'खाने का समय'), ['breakfast', 'lunch', 'dinner'].map((m) => formatTime(meals[m], lang)).join(' · ')],
      [L(lang, 'Bedtime', 'सोने का समय'), a.sleep ? a.sleep.saved : formatTime(DEFAULT_MEALS.sleep, lang)],
      [L(lang, 'Takes care of you', 'देखभाल करते हैं'), a.carer ? a.carer.saved : skipped],
      [L(lang, 'Wake word', 'बुलाने का शब्द'), 'Hey Saathi']
    ];
  }

  // Skip during the questions: save what we have and finish later from Home.
  async function skipToHome() {
    decide('home');
    s.on = false;
    // In the sample, Skip fills everything in and goes home.
    if (s.sample) { run++; await applySample(s.sample); go('#/home'); return; }
    saveProfile({ setupIncomplete: true });
    go('#/home');
  }

  // ---- Sample data: plays the whole setup by itself, with the sample's recorded answers.
  async function startSample(code) {
    const mine = ++run;
    decide('pause');
    voice.stopSpeaking();
    let sample;
    try { sample = await loadSample(code); } catch { toast('Couldn’t load the sample.'); return; }
    if (mine !== run || !alive) return;
    if (sample.fallback) toast(`The ${LANGS[code] ? LANGS[code].name : ''} sample isn’t ready yet, so here’s the English one.`);
    Object.assign(s, {
      keyNote: false,
      sample, lang: sample.code, fixedLang: true, name: sample.name, stage: 'hello', on: true, phase: 'listen',
      detectedText: '', i: 0, answer: null, answers: {}, question: '',
      queue: [QUESTIONS[0], QUESTIONS[1], FOLLOW_UP.lunch, QUESTIONS[2], QUESTIONS[3], QUESTIONS[4]]
    });
    draw();
    const T = sample.text, A = sample.audio;
    const live = () => alive && mine === run;
    const play = async (url) => { if (live()) await voice.playClip(url); };
    await wait(700);
    if (!live()) return;
    s.detectedText = T['setup.name']; s.phase = 'heard'; draw();
    await play(A['setup.name']);
    if (!live()) return;
    await say(await tl('greetDetected', s.lang, { name: s.name, lang: LANGS[s.lang].native }));
    const answers = {
      conditions: { value: T['saved.conditions'], saved: T['saved.conditions'] },
      meals: { value: { breakfast: '08:00', lunch: null, dinner: '20:30' }, saved: `${L(s.lang, 'Breakfast', 'नाश्ता')} ${formatTime('08:00', s.lang)} · ${L(s.lang, 'Dinner', 'डिनर')} ${formatTime('20:30', s.lang)}` },
      lunch: { value: '13:00', saved: formatTime('13:00', s.lang) },
      sleep: { value: '22:00', saved: formatTime('22:00', s.lang) },
      carer: { value: T['saved.carer'], saved: T['saved.carer'] },
      wake: { value: true, saved: await tl('wakeHeard', s.lang) }
    };
    s.stage = 'q';
    for (s.i = 0; s.i < s.queue.length; s.i++) {
      if (!live()) return;
      const q = s.queue[s.i];
      s.answer = null; s.question = await tl(q.key, s.lang); s.phase = 'speaking'; draw();
      await say(s.question);
      if (!live()) return;
      s.answer = { text: T[`setup.${q.kind}`], ...answers[q.kind] }; s.phase = 'heard'; draw();
      await play(A[`setup.${q.kind}`]);
      await wait(900);
      s.answers[q.kind] = s.answer;
    }
    if (!live()) return;
    s.stage = 'done'; s.on = false; s.answer = null; draw();
  }

  async function finish() {
    if (s.sample) {
      run++;
      await applySample(s.sample);
      go('#/home');
      return;
    }
    if (!store.profile) saveProfile();
    go('#/home');
  }

  draw();
  return () => { alive = false; run++; decide('pause'); };
}

function cleanName(n) {
  if (!n) return '';
  const s = String(n).replace(/[।.!,?"“”]/g, '').trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
