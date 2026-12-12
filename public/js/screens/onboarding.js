// First launch + casual setup.
// One tap starts listening and the mic stays on: Saathi asks, listens, confirms, moves on.
// The first sentence tells us the language; everything after is in that language.
import { render, esc, bigMic, setListening, BARS, explain, toast, $, on, pickLanguage, scriptRow, CHECK_SVG } from '../ui.js';
import { t, tl, LANGS, intentAsync, mentionsSaathi, formatTime, langPill } from '../i18n.js';
import { api } from '../api.js';
import { store } from '../store.js';
import { setLanguage } from '../localize.js';
import { voice } from '../voice.js';
import { DEFAULT_MEALS } from '../schedule.js';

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
    keyNote: false,           // the key didn't work: say so and stop
    picked: false,            // chose their language from the list instead of speaking first
    yesSaid: ''               // the words just heard as "yes", shown for a moment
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
    let top = '', title = '', sub = '', en = '';

    // Same top on every setup screen: wordmark, progress (your name is step one) and Skip.
    const cur = s.stage === 'q' ? s.queue[s.i] : null;
    const step = cur ? 1 + QUESTIONS.findIndex((q) => q.kind === (cur.parent || cur.kind)) : 0;
    const total = QUESTIONS.length + 1;
    const dots = Array.from({ length: total }, (_, k) => `<i class="${k < step ? 'done' : k === step ? 'now' : ''}"></i>`).join('');
    // No Skip on the first screen; when the language isn't recognised, Skip opens the language list;
    // during the questions it goes home with a reminder to finish later.
    // Skip appears once the name has been said; when the language wasn't recognised, Choose language opens the list.
    const afterName = s.stage === 'q' || (s.stage === 'hello' && s.detectedText);
    const skipBtn = s.stage === 'unknown' ? '<button class="link" id="skiplang">Choose language</button>'
      : afterName ? `<button class="link" id="skip">${L(lang, 'Skip for now', 'अभी छोड़ें')}</button>` : '<span></span>';
    const keyNote = s.keyNote
      ? `<div class="key-note" role="alert"><p><b>Voice isn’t available right now.</b> The Sarvam key isn’t working in this copy, so I can’t listen or speak. Add SARVAM_API_KEY to the .env file and restart.</p></div>` : '';
    top = `<p class="wordmark" data-keep>SAATHI</p>${keyNote}${s.stage !== 'done' ? `<div class="row between" style="width:100%;min-height:40px"><div class="dots" aria-label="Step ${step + 1} of ${total}">${dots}</div>
      ${skipBtn}</div>` : ''}`;
    if (s.stage === 'unknown') {
      title = 'Sorry, I couldn’t tell which language that was.';
      sub = 'Could you tell me your name once more? Or tap Skip for now to finish setup later.';
    } else if (s.stage === 'hello') {
      title = 'Namaste! I’m Saathi.';
      sub = 'What’s your name? Talk to me in any language you like, and I’ll talk back the same way.';
      if (s.picked && !s.detectedText) {
        title = t('pickedHello', lang, { lang: LANGS[lang].native });
        sub = '';
        if (lang !== 'en') en = t('pickedHello', 'en', { lang: LANGS[lang].name });
      }
      if (s.detectedText) {
        [title, sub] = splitFirst(t('greetDetected', lang, { name: s.name, lang: LANGS[lang].native }));
        if (lang !== 'en') en = `So lovely to meet you, ${s.name} ji. I’ll talk with you in ${LANGS[lang].name} from now on.`;
      }
    } else if (s.stage === 'q') {
      const qv = cur && cur.meal ? { meal: MEAL_WHEN[cur.meal][lang === 'hi' ? 1 : 0] } : {};
      title = s.question || t(s.queue[s.i].key, lang, qv);
      if (lang !== 'en') en = t(s.queue[s.i].key, 'en', cur && cur.meal ? { meal: MEAL_WHEN[cur.meal][0] } : {});
    } else {
      [title, sub] = splitFirst(t('setupDone', lang, { name: s.name }));
    }

    const statusText = {
      idle: s.stage === 'hello' && s.picked ? L(lang, 'Tap and tell me your name', 'माइक दबाकर अपना नाम बताइए') : s.stage === 'hello' ? 'Tap and tell me your name' : s.stage === 'unknown' ? 'Tap and say your name again' : L(lang, 'Paused · tap the mic to carry on', 'रुका हुआ · माइक दबाकर फिर बोलिए'),
      listen: hindiUi ? 'सुन रही हूँ…' : 'Listening…',
      speaking: hindiUi ? 'बोल रही हूँ…' : 'Speaking…',
      thinking: hindiUi ? 'समझ रही हूँ…' : 'Understanding…',
      heard: hindiUi ? 'सुन रही हूँ… सही है तो “हाँ” कहिए' : 'Listening… say “yes” if that’s right',
      notheard: hindiUi ? 'माफ़ कीजिए, ठीक से सुन नहीं पाई। फिर से कहिए।' : 'Sorry, I didn’t catch that. Please say it again.'
    }[s.on ? s.phase : 'idle'] || '';

    const heardCard = (s.stage === 'hello' && s.detectedText) || (s.stage === 'q' && s.answer)
      ? `<div class="heard">
          <p class="eyebrow">${hindiUi ? 'आपने कहा' : 'You said'}</p>
          <p class="said" lang="${lang}">${esc(s.stage === 'hello' ? s.detectedText : s.answer.text)}</p>
          ${s.stage === 'q' && s.answer.saved ? `<p style="text-align:center;margin-top:8px"><span class="chip">${hindiUi ? 'सेव होगा' : 'I’ll save'} · ${esc(s.answer.saved)}</span></p>` : ''}
          ${s.stage === 'q' && s.yesSaid ? `<p class="yes-said">${CHECK_SVG.replace('width="20" height="20"', 'width="16" height="16"')}<span>“${esc(s.yesSaid)}” · ${L(lang, 'counted as yes', 'हाँ माना')}</span></p>` : ''}
        </div>` : '';

    const yesHint = s.stage === 'q' && s.answer && !s.yesSaid
      ? `<p class="small" style="text-align:center">${L(lang, 'Say yes any way you like: yes, haan, haan ji, ji haan, ji, theek hai.', 'जैसे चाहें “हाँ” कहिए: हाँ, हाँ जी, जी हाँ, जी, ठीक है।')}</p>` : '';
    const answerButtons = s.stage === 'q' && s.answer && !s.yesSaid
      ? `<div class="grid2"><button class="btn ghost" id="again">${L(lang, 'Say it again', 'फिर से कहूँ')}</button>
         <button class="btn pink" id="yes">${L(lang, 'Yes, that’s right', 'हाँ, सही है')}</button></div>` : '';

    const typeBox = s.showType && s.stage !== 'done'
      ? `<form id="typeform" class="row"><input class="text-input" id="typed" placeholder="${s.stage === 'hello' ? 'Type your name' : L(lang, 'Type your answer', 'अपना जवाब लिखें')}" autocomplete="off">
         <button class="btn primary" type="submit">OK</button></form>` : '';

    const chips = s.stage === 'hello' && !s.detectedText && !s.on && !s.picked && !s.keyNote
      ? `<button class="link" id="pick" data-keep>Choose your language · 22 Indian languages</button>` : '';

    const summary = s.stage === 'done'
      ? `<div class="card summary">${summaryRows().map(([k, v, tight]) => `<div class="list-row${tight ? ' tight' : ''}"><span class="grow muted">${esc(k)}</span><b style="text-align:right">${esc(v)}</b></div>`).join('')}</div>` : '';
    // While Saathi says the title (and the line under it), the words light up in step with the voice.
    const sayTitle = s.stage !== 'unknown' && !(s.stage === 'hello' && !s.detectedText && !s.picked);

    render(`
      <div class="center stack" style="flex:1">
        ${top}
        ${s.stage !== 'hello' || s.detectedText ? scriptRow(langPill(lang)) : ''}
        ${cur && cur.parent ? `<p class="eyebrow" style="color:var(--plum)">${cur.kind === 'encourage' ? L(lang, 'A note for your health', 'सेहत की एक बात') : L(lang, 'Just one more thing', 'बस एक बात और')}</p>` : ''}
        <h1 lang="${(s.stage === 'hello' && !s.detectedText && !s.picked) || s.stage === 'unknown' ? 'en' : lang}" style="margin-top:8px"><span${sayTitle ? ` data-say="${esc(title)}"` : ''}>${esc(title)}</span></h1>
        ${sub ? `<p class="sub" lang="${lang}"><span${sayTitle ? ` data-say="${esc(sub)}"` : ''}>${esc(sub)}</span></p>` : ''}
        ${en ? `<p class="en" lang="en">${esc(en)}</p>` : ''}
        <div class="grow" style="display:flex;flex-direction:column;justify-content:center;gap:8px;width:100%">
          ${s.stage === 'done' ? summary : `${bigMic('mic', s.on ? 'Pause listening' : 'Start listening')}
            <div class="status">${s.on && (s.phase === 'listen' || s.phase === 'heard') ? BARS : ''}</div>
            <p class="status" style="min-height:0">${esc(statusText)}</p>
            ${s.on && s.stage === 'q' ? `<p class="small">${L(lang, 'Tap the mic to pause', 'रोकने के लिए माइक दबाएँ')}</p>` : ''}
            ${chips}`}
        </div>
        <div class="stack" style="width:100%">
          ${heardCard}
          ${yesHint}
          ${answerButtons}
          ${typeBox}
          ${s.stage === 'done' ? `<button class="btn pink big" id="finish">${L(lang, 'Take me home', 'होम पर चलें')}</button>` : ''}
        </div>
      </div>`);

    setListening('mic', listening);
    bind();
  }

  function bind() {
    const root = $('#screen');
    on(root, '#mic', 'click', () => { if (s.on) pause(); else start(); });
    on(root, '#skip', 'click', skipToHome);
    // Language not recognised: choose it from the list and carry on in it; skipping uses Hindi.
    on(root, '#skiplang', 'click', () => pickLanguage(choose, null, {
      lead: 'I couldn’t tell which language you spoke. Choose the one you’re comfortable with, or skip and I’ll use Hindi. You can finish setup later from Home.',
      skipLabel: 'Skip · continue in Hindi',
      onSkip: () => { s.lang = 'hi'; skipToHome(); }
    }));
    on(root, '#again', 'click', () => decide('again'));
    on(root, '#yes', 'click', () => decide('yes'));
    on(root, '#finish', 'click', finish);
    on(root, '#pick', 'click', () => pickLanguage(choose, null));
    const form = $('#typeform');
    if (form) form.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = $('#typed').value.trim();
      if (v) { s.typed = v; decide('typed'); }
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
    if (s.picked && !s.saidPicked) {
      s.saidPicked = true;
      await say(await tl('pickedHello', s.lang, { lang: LANGS[s.lang].native }));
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
        if (intent === 'yes') {
          // Any way of saying yes counts: show what was heard for a moment, then move on.
          s.yesSaid = r.text; draw();
          await wait(700);
          s.yesSaid = '';
          handle('yes', q); continue;
        }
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
      ...['breakfast', 'lunch', 'dinner'].map((m) => [L(lang, MEAL_LABEL[m][0], MEAL_LABEL[m][1]), a[m] && a[m].value === false ? skipped : formatTime(meals[m], lang), true]),
      [L(lang, 'Bedtime', 'सोने का समय'), a.sleep ? a.sleep.saved : formatTime(DEFAULT_MEALS.sleep, lang)],
      [L(lang, 'Takes care of you', 'देखभाल करते हैं'), a.carer ? a.carer.saved : skipped],
      [L(lang, 'Wake word', 'बुलाने का शब्द'), 'Hey Saathi']
    ];
  }

  // Skip during the questions: save what we have and finish later from Home.
  async function skipToHome() {
    decide('home');
    s.on = false;
    saveProfile({ setupIncomplete: true });
    go('#/home');
  }

  async function finish() {
    if (!store.profile) saveProfile();
    go('#/home');
  }

  draw();
  return () => { alive = false; decide('pause'); };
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
