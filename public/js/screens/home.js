// Home: next dose, today's list, what's coming up and the latest visit. (Ask lives in the bottom bar.)
import { render, esc, $, on, toast, MIC_SVG, pillIcon, headRow } from '../ui.js';
import { store } from '../store.js';
import { voice } from '../voice.js';
import { dosesFor, nextDose, upcoming, todayIso, addMinutes, nowHHMM } from '../schedule.js';
import { formatTime, formatDate, t } from '../i18n.js';
import { showReminder } from './reminder.js';

const ico = (body) => `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const STATUS_ICON = {
  taken: ico('<path d="M5 12.5l4.2 4.2L19 7"/>'),
  missed: ico('<path d="M9.2 9a2.9 2.9 0 1 1 4.1 2.6c-.8.4-1.3 1.1-1.3 2v.6"/><circle cx="12" cy="18" r=".6" fill="currentColor"/>'),
  upcoming: ico('<circle cx="12" cy="13.5" r="7"/><path d="M12 10v3.8l2.4 1.6M10 3h4M12 3v3.5M18.2 6.3l1.3-1.3"/>')
};

const L = (lang, en, hi) => (lang === 'hi' ? hi : en);
const DOCTOR_SVG = '<svg width="64" height="64" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="32" cy="19" r="9"/><path d="M14 56v-4c0-9 7-15 15-15h6c8 0 15 6 15 15v4"/><path d="M26 37l6 8 6-8"/><path d="M22 39v8a5 5 0 0 0 10 0"/><circle cx="43" cy="47" r="3"/><path d="M43 44v-6"/></svg>';
const CONFETTI_SVG = '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20l4.5-12.5L16.5 15.5z"/><path d="M8.5 7.5c2 .5 6 4.5 8 8"/><path d="M14 4.5v.01M19.5 10v.01M17 3l-.8 2.4M21 7l-2.4.8M13 9.5c.7-1.6 2.3-2.5 4-2.2"/></svg>';
const CONFETTI_COLORS = ['#F4A5FF', '#2C7F9A', '#FCE3FF', '#1F6278', '#D8C4DE', '#F4A5FF', '#2C7F9A', '#E1EEF2', '#F4A5FF', '#1F6278', '#2C7F9A', '#D8C4DE', '#F4A5FF', '#2C7F9A'];
function confettiBits() {
  return CONFETTI_COLORS.map((c, i) => {
    const a = (i / CONFETTI_COLORS.length) * Math.PI * 2 - Math.PI / 2;
    const d = 60 + (i % 3) * 22;
    return `<i class="bit" style="background:${c};--dx:${Math.round(Math.cos(a) * d)}px;--dy:${Math.round(Math.sin(a) * d + 18)}px;--r:${(i * 47) % 360}deg;animation-delay:${(i % 4) * 0.03}s"></i>`;
  }).join('');
}
const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00'); d.setDate(d.getDate() + n); return todayIso(d); };
let celebrated = false;   // once per time the app is opened

export function home({ go }) {
  const p = store.profile;
  const lang = p.lang || 'hi';
  let hideMissed = false;   // "Not yet" hides the missed-dose card until the app is opened again
  let burst = !celebrated;   // confetti bursts the first time Home shows everything done
  celebrated = true;
  let alive = true;

  function draw() {
    if (!alive) return;
    const today = todayIso();
    const doses = dosesFor(today);
    const next = nextDose(today);
    const latest = store.visits[0];
    const ahead = upcoming(today).slice(0, 3);
    const greeting = L(lang, `Namaste, ${p.name} ji`, `नमस्ते, ${p.name} जी`);

    const missed = doses.filter((d) => d.status === 'missed');
    const allTaken = doses.length > 0 && doses.every((d) => d.status === 'taken');
    let statusCard = '';
    if (missed.length && !hideMissed) {
      const m = missed[0];
      statusCard = `<div class="card missed-card stack">
          <div class="row">${pillIcon(m.med, { box: 48, scale: 2.4, bg: 'transparent' })}
            <p class="grow" style="font-size:19px;line-height:1.35;font-weight:600;text-wrap:balance">${L(lang, `Looks like you haven’t taken your ${m.med.name} today.`, `लगता है आज आपने ${m.med.name} नहीं ली।`)}</p></div>
          <div class="grid2"><button class="btn primary" id="tookit">${L(lang, 'I took it', 'ले ली थी')}</button>
            <button class="btn ghost" id="notyet">${L(lang, 'Not yet', 'अभी नहीं')}</button></div>
          <p class="small">${L(lang, 'Check with your doctor on what to do about missed doses.', 'छूटी हुई दवा का क्या करना है, यह डॉक्टर से पूछ लीजिए।')}</p>
        </div>`;
    } else if (next) {
      statusCard = `<div class="card teal stack">
          <p class="eyebrow">${esc(L(lang, 'Coming up', 'अगली दवा'))} · ${esc(formatTime(next.time, lang))}${next.status === 'snoozed' ? ' · ' + L(lang, 'snoozed', 'थोड़ी देर बाद') : ''}</p>
          <h2 data-notr>${esc(next.med.name)} ${esc(next.med.dose || '')}</h2>
          <p class="sub"><span data-tr>${esc(next.med.amount || '')}</span> · ${esc(t('food_' + (next.med.food || 'after'), lang))}${next.med.purpose ? ' · <span data-tr>' + esc(next.med.purpose) + '</span>' : ''}</p>
          <div class="grid2"><button class="btn pink" id="taken">${L(lang, 'Taken', 'ले ली')}</button>
          <button class="btn ghost" id="later">${L(lang, 'Later', 'बाद में')}</button></div>
        </div>`;
    } else if (allTaken) {
      // Every dose today is done: a soft, slowly moving gradient and a burst of confetti once per visit.
      const tomorrow = store.profile && dosesFor(addDays(today, 1))[0];
      statusCard = `<div class="card done-card">
          <button class="confetti-btn" id="confetti" aria-label="${L(lang, 'Celebrate again', 'फिर से')}">${CONFETTI_SVG}${burst ? confettiBits() : ''}</button>
          <div class="done-text">
            <p class="done-title">${L(lang, 'All of today’s medicines are done!', 'आज की सारी दवाइयाँ हो गईं!')}</p>
            ${tomorrow ? `<p class="small">${L(lang, `Next is ${tomorrow.med.name} tomorrow at ${formatTime(tomorrow.time, lang)}.`, `अगली दवा ${tomorrow.med.name} कल ${formatTime(tomorrow.time, lang)} बजे।`)}</p>` : ''}
          </div>
        </div>`;
      burst = false;
    } else if (!doses.length) {
      statusCard = `<div class="first-visit">${DOCTOR_SVG}
             <h2>${L(lang, 'No medicines yet', 'अभी कोई दवा नहीं')}</h2>
             <p>${L(lang, 'Record your next doctor visit, and I’ll set your reminders.', 'अगली बार डॉक्टर के पास जाएँ तो रिकॉर्ड कीजिए, मैं रिमाइंडर लगा दूँगी।')}</p></div>`;
    }

    // Square cards, two to a row: a large pill, the name, the time; Taken / Upcoming / Forgotten at the top right.
    // The state is an icon: a tick when taken, a question mark when not taken or not marked, a stopwatch when it's coming up.
    const label = (d) => (d.status === 'taken' ? ['taken', L(lang, 'Taken', 'ले ली')]
      : d.status === 'missed' ? ['missed', L(lang, 'Not marked as taken', 'ली हुई नहीं दिखी')] : ['upcoming', L(lang, 'Upcoming', 'आने वाली')]);
    const todayList = doses.length
      ? `<p class="eyebrow" style="margin-top:4px">${L(lang, 'Today', 'आज')}</p>
         <div class="med-grid">${doses.map((d) => {
            const [cls, tag] = label(d);
            return `<div class="med-card" aria-label="${esc(`${d.med.name}, ${formatTime(d.time, lang)}, ${tag}`)}">
              <span class="med-tag ${cls}" title="${esc(tag)}">${STATUS_ICON[cls]}</span>
              <div class="med-pill">${pillIcon(d.med, { box: 72, scale: 3.6, bg: 'transparent' })}</div>
              <p class="name" data-notr>${esc(d.med.name)} <span>${esc(d.med.dose || '')}</span></p>
              <p class="time">${esc(formatTime(d.time, lang))}</p>
            </div>`;
          }).join('')}</div>` : '';

    const aheadList = ahead.length
      ? `<div class="card"><p class="eyebrow">${L(lang, 'Coming up', 'आने वाला')}</p>${ahead.map((a) => `<div class="list-row"><span class="grow">${esc(a.kind === 'visit' ? L(lang, 'Next doctor visit', 'अगली बार डॉक्टर') : a.label)}</span><b class="small">${esc(a.date ? formatDate(a.date, lang) : '')}</b></div>`).join('')}</div>` : '';

    const latestCard = latest
      ? `<a class="card" href="#/visit/${esc(latest.id)}" style="text-decoration:none;display:block">
          <p class="eyebrow"><span>${L(lang, 'Latest visit', 'पिछली बार')}</span> · <span>${esc(formatDate(latest.date, lang))}</span></p>
          <p style="font-weight:700">${esc((latest.plan && latest.plan.complaint) || L(lang, 'Doctor visit', 'डॉक्टर से मुलाक़ात'))}</p>
          <p class="small"><span>${latest.plan ? (latest.plan.medicines || []).length : 0} ${L(lang, 'medicines', 'दवाइयाँ')}</span>${latest.plan && latest.plan.follow_up ? ` · <span>${L(lang, 'next visit', 'अगली बार')}</span> <span>${esc(formatDate(latest.plan.follow_up, lang))}</span>` : ''}</p>
        </a>` : '';

    render(`
      <div><p class="small">${esc(formatDate(today, lang, { weekday: 'long', day: 'numeric', month: 'long' }))}</p>
        ${headRow(`<h1 style="font-size:24px">${esc(greeting)}</h1>`)}</div>
      ${p.setupIncomplete ? `<a class="btn ghost" href="#/setup">${L(lang, 'Complete setup', 'सेटअप पूरा करें')}</a>` : ''}
      ${statusCard}
      ${todayList}
      ${aheadList}
      ${latestCard}
      ${next ? `<button class="link" id="test" style="align-self:center">${L(lang, 'Hear how a reminder sounds', 'सुनिए रिमाइंडर कैसा लगेगा')}</button>` : ''}
      <div class="grow"></div>
      <div class="sticky-cta"><a class="btn primary big" href="#/record">${MIC_SVG.replace('<svg', '<svg width="24" height="24" fill="none" stroke="#032935" stroke-width="2.2" stroke-linecap="round"')} ${L(lang, 'Record a doctor’s visit', 'डॉक्टर की बात रिकॉर्ड करें')}</a></div>
    `);

    const root = $('#screen');
    on(root, '#taken', 'click', () => { mark(next, 'taken'); toast(t('taken', lang)); });
    on(root, '#later', 'click', () => snooze(next));
    on(root, '#tookit', 'click', () => { const m = dosesFor(todayIso()).find((d) => d.status === 'missed'); if (m) mark(m, 'taken'); });
    on(root, '#notyet', 'click', () => { hideMissed = true; draw(); });
    on(root, '#confetti', 'click', () => { burst = true; draw(); });
    on(root, '#test', 'click', () => showReminder(next, { onDone: draw, preview: true }));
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

  draw();
  const refresh = setInterval(draw, 60000);
  return () => { alive = false; clearInterval(refresh); voice.stopSpeaking(); $('#overlay').innerHTML = ''; };
}
