// Home: next dose, today's list, what's coming up, the latest visit, and asking Saathi anything.
import { render, esc, $, on, toast, explain, miniMic, setListening, SPEAKER_SVG, MIC_SVG, pillIcon, scriptRow, sampleBanner, SAMPLE_NOTE } from '../ui.js';
import { store } from '../store.js';
import { voice } from '../voice.js';
import { api } from '../api.js';
import { dosesFor, nextDose, upcoming, todayIso, addMinutes, nowHHMM } from '../schedule.js';
import { formatTime, formatDate, t, translateText, slotLabel, langPill } from '../i18n.js';
import { showReminder } from './reminder.js';
import { restartSample } from '../sample.js';

const L = (lang, en, hi) => (lang === 'hi' ? hi : en);
// Toggle on the left, read-aloud and ask on the right, just below the greeting.
const homeRow = (right) => scriptRow('', '').replace('<span class="grow"></span>', '').replace('</button></div>', `</button><span class="grow"></span>${right}</div>`);

export function home({ go }) {
  const p = store.profile;
  const lang = p.lang || 'hi';
  let reading = false;
  let alive = true;

  function draw() {
    if (!alive) return;
    const today = todayIso();
    const doses = dosesFor(today);
    const next = nextDose(today);
    const latest = store.visits[0];
    const ahead = upcoming(today).slice(0, 3);
    const greeting = L(lang, `Namaste, ${p.name} ji`, `नमस्ते, ${p.name} जी`);

    const nextCard = next
      ? `<div class="card teal stack">
          <p class="eyebrow">${esc(L(lang, 'Coming up', 'अगली दवा'))} · ${esc(formatTime(next.time, lang))}${next.status === 'snoozed' ? ' · ' + L(lang, 'snoozed', 'थोड़ी देर बाद') : ''}</p>
          <h2 data-notr>${esc(next.med.name)} ${esc(next.med.dose || '')}</h2>
          <p class="sub"><span data-tr>${esc(next.med.amount || '')}</span> · ${esc(t('food_' + (next.med.food || 'after'), lang))}${next.med.purpose ? ' · <span data-tr>' + esc(next.med.purpose) + '</span>' : ''}</p>
          <div class="grid2"><button class="btn pink" id="taken">${L(lang, 'Taken', 'ले ली')}</button>
          <button class="btn ghost" id="later">${L(lang, 'Later', 'बाद में')}</button></div>
        </div>`
      : doses.length
        ? `<div class="card teal"><h2>${L(lang, 'That’s everything for today!', 'आज की सारी दवाइयाँ हो गईं!')}</h2><p class="sub">${L(lang, `Well done, ${p.name} ji.`, `शाबाश, ${p.name} जी।`)}</p></div>`
        : `<div class="card teal stack"><h2>${L(lang, 'No medicines yet', 'अभी कोई दवा नहीं')}</h2>
           <p class="sub">${L(lang, 'Record your next doctor visit and I’ll set your reminders.', 'अगली बार डॉक्टर के पास जाएँ तो रिकॉर्ड कीजिए, मैं रिमाइंडर लगा दूँगी।')}</p></div>`;

    // One card per time of day, every medicine taken then: pill, name, dose, how many.
    const groups = [];
    for (const d of doses) {
      const key = `${d.time}|${d.meal}`;
      let g = groups.find((x) => x.key === key);
      if (!g) { g = { key, time: d.time, meal: d.meal, food: d.med.food, doses: [] }; groups.push(g); }
      g.doses.push(d);
    }
    groups.sort((x, y) => x.time.localeCompare(y.time));
    const todayList = groups.length
      ? `<p class="eyebrow" style="margin-top:4px">${L(lang, 'Today', 'आज')}</p>${groups.map((g) => {
          const allTaken = g.doses.every((d) => d.status === 'taken');
          const isNext = next && g.doses.some((d) => d.id === next.id);
          const missed = g.doses.some((d) => d.status === 'missed');
          const tag = allTaken ? L(lang, 'Taken', 'ले ली') : isNext ? L(lang, 'Next', 'अगली') : missed ? L(lang, 'Missed', 'छूट गई') : L(lang, 'Later', 'बाद में');
          const tagColor = allTaken ? 'var(--green)' : isNext ? 'var(--teal-text)' : missed ? 'var(--plum)' : 'var(--muted)';
          return `<div class="card slot ${allTaken ? 'taken' : isNext ? 'next' : ''}">
            <div class="slot-head"><span class="dot ${allTaken ? 'taken' : isNext ? 'next' : ''}"></span>
              <p class="eyebrow">${esc(slotLabel(g.meal, g.food, lang))}</p>
              <span class="slot-time">${esc(formatTime(g.time, lang))}</span>
              <span class="slot-tag" style="color:${tagColor}">· ${esc(tag)}</span></div>
            ${g.doses.map((d) => `<div class="med-row">${pillIcon(d.med)}
              <div class="grow" style="min-width:0"><p class="name" data-notr>${esc(d.med.name)} <span>${esc(d.med.dose || '')}</span></p>
              <p class="amount" data-tr>${esc(d.med.amount || '')}</p></div></div>`).join('')}
          </div>`;
        }).join('')}` : '';

    const aheadList = ahead.length
      ? `<div class="card"><p class="eyebrow">${L(lang, 'Coming up', 'आने वाला')}</p>${ahead.map((a) => `<div class="list-row"><span class="grow">${esc(a.kind === 'visit' ? L(lang, 'Next doctor visit', 'अगली बार डॉक्टर') : a.label)}</span><b class="small">${esc(a.date ? formatDate(a.date, lang) : '')}</b></div>`).join('')}</div>` : '';

    const latestCard = latest
      ? `<a class="card" href="#/visit/${esc(latest.id)}" style="text-decoration:none;display:block">
          <p class="eyebrow">${L(lang, 'Latest visit', 'पिछली बार')} · ${esc(formatDate(latest.date, lang))}</p>
          <p style="font-weight:700">${esc((latest.plan && latest.plan.complaint) || L(lang, 'Doctor visit', 'डॉक्टर से मुलाक़ात'))}</p>
          <p class="small">${latest.plan ? (latest.plan.medicines || []).length : 0} ${L(lang, 'medicines', 'दवाइयाँ')}${latest.plan && latest.plan.follow_up ? ' · ' + L(lang, 'next visit ', 'अगली बार ') + esc(formatDate(latest.plan.follow_up, lang)) : ''}</p>
        </a>` : '';

    render(`
      <div><p class="small">${esc(formatDate(today, lang, { weekday: 'long', day: 'numeric', month: 'long' }))}</p><h1 style="font-size:24px">${esc(greeting)}</h1></div>
      ${homeRow(`<span class="row" style="gap:8px">
          <button class="btn small ghost round-btn" id="read" aria-label="${L(lang, 'Read this aloud', 'पढ़कर सुनाओ')}">${SPEAKER_SVG}</button>
          <button class="mic sm round-btn" id="ask" aria-label="${L(lang, 'Ask Saathi', 'साथी से पूछें')}" style="position:relative">${MIC_SVG}</button>
        </span>`)}
      ${p.sample ? sampleBanner(L(lang, 'SAMPLE DATA', 'सैंपल डेटा'), L(lang, SAMPLE_NOTE, 'आवाज़ें और अनुवाद मशीन से बनाए गए हैं, इसलिए इनमें गलतियाँ हो सकती हैं। यह सिर्फ़ डेमो के लिए है।'), L(lang, 'Restart sample', 'सैंपल फिर से शुरू करें')) : ''}
      ${p.setupIncomplete ? `<div class="card stack" style="border-color:#8FC0D0">
          <div class="row"><span class="pill-box" style="width:36px;height:36px;background:var(--teal-soft)"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#1F6278" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg></span>
            <b class="grow">${L(lang, 'Complete your information', 'अपनी जानकारी पूरी करें')}</b></div>
          <p class="small">${L(lang, 'Telling me when you eat and sleep lets me set medicine reminders at the right times. It only takes two minutes.', 'खाने और सोने का समय बताने से मैं दवाइयों के रिमाइंडर सही समय पर लगा पाऊँगी। बस दो मिनट लगेंगे।')}</p>
          <a class="btn primary" href="#/setup">${L(lang, 'Finish setup', 'सेटअप पूरा करें')}</a>
        </div>` : ''}
      ${nextCard}
      ${todayList}
      ${aheadList}
      ${latestCard}
      <div class="grow"></div>
      <a class="btn primary big" href="#/record">${MIC_SVG.replace('<svg', '<svg width="24" height="24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round"')} ${L(lang, 'Record my visit', 'डॉक्टर की बात रिकॉर्ड करें')}</a>
      ${next ? `<button class="link" id="test" style="align-self:center">${L(lang, 'Try a reminder now', 'अभी रिमाइंडर सुनें')}</button>` : ''}
    `);

    const root = $('#screen');
    on(root, '#taken', 'click', () => { mark(next, 'taken'); toast(t('taken', lang)); });
    on(root, '#later', 'click', () => snooze(next));
    on(root, '#read', 'click', () => readAloud(next, doses));
    on(root, '#ask', 'click', askSheet);
    on(root, '#test', 'click', () => showReminder(next, { onDone: draw }));
    on(root, '[data-sample-restart]', 'click', () => { if (restartSample() === 'cleared') { toast(L(lang, 'Sample removed.', 'सैंपल हटा दिया।')); draw(); } });
  }

  function mark(dose, status) {
    store.setDose(todayIso(), dose.id, { status, at: new Date().toISOString() });
    draw();
  }

  function snooze(dose) {
    const snoozes = (dose.snoozes || 0) + 1;
    const until = addMinutes(nowHHMM(), 10);
    store.setDose(todayIso(), dose.id, { status: 'snoozed', snoozes, until });
    toast(t('snoozed', lang, { time: formatTime(until, lang) }));
    draw();
  }

  async function readAloud(next, doses) {
    if (reading) { voice.stopSpeaking(); reading = false; return; }
    reading = true;
    const left = doses.filter((d) => d.status !== 'taken').length;
    const en = next
      ? `Your next medicine is ${next.med.name}, ${next.med.amount}, at ${formatTime(next.time, 'en')}. You have ${left} left today.`
      : 'You have no more medicines today.';
    const text = lang === 'hi'
      ? (next ? `आपकी अगली दवा ${next.med.name} है, ${formatTime(next.time, 'hi')} बजे। आज ${left} दवाइयाँ बाकी हैं।` : 'आज की सारी दवाइयाँ हो गई हैं।')
      : await translateText(en, lang);
    await voice.speak(text, lang);
    reading = false;
  }

  // Ask Saathi: the sheet waits for a tap on the circle, then listens, shows the question, then the answer.
  function askSheet() {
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
        paint(`${asked}<div class="card" style="color:var(--navy);text-align:left"><p lang="${lang}">${esc(answer)}</p></div>
          <div style="display:flex;justify-content:center">${miniMic('askmic', L(lang, 'Ask another', 'और पूछें'))}</div>`);
        await voice.speak(answer, lang);
      } catch (err) {
        idle(explain(err));
      }
    }
    idle();
  }

  draw();
  const refresh = setInterval(draw, 60000);
  return () => { alive = false; clearInterval(refresh); voice.stopSpeaking(); $('#overlay').innerHTML = ''; };
}
