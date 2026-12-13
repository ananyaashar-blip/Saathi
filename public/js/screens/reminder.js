// The medicine reminder, shown like a notification on the phone's lock screen.
// Saathi speaks it aloud as soon as it opens; the person answers with the buttons (no listening here).
// Taps never wait for speech: any button stops the voice and acts at once.
// Closing it counts as "later", so a dose that's still due comes back in 10 minutes, not every few seconds.
// A preview (from "Hear how a reminder sounds") changes nothing and has a single "Understood" button.
import { $, esc, pillIcon } from '../ui.js';
import { store } from '../store.js';
import { voice } from '../voice.js';
import { tl, t, formatTime, translateText } from '../i18n.js';
import { todayIso, addMinutes, nowHHMM } from '../schedule.js';

const L = (lang, en, hi) => (lang === 'hi' ? hi : en);
let open = false;

export function isReminderOpen() { return open; }

export function showReminder(dose, { onDone, preview = false } = {}) {
  if (!dose || open) return;
  open = true;
  const bargeWas = voice.bargeIn;
  voice.bargeIn = false;   // no listening in a reminder: noise must not cut it off
  const p = store.profile || {};
  const lang = p.lang || 'hi';
  const box = $('#overlay');
  let mode = 'ring';     // ring | taken | snoozed | why
  let line = '';
  let why = '';
  let closeTimer = 0;

  const close = (keepVoice = false) => {
    if (!open) return;
    open = false;
    if (!keepVoice) voice.stopSpeaking();
    voice.bargeIn = bargeWas === undefined ? true : bargeWas;
    clearTimeout(closeTimer);
    box.innerHTML = '';
    onDone && onDone();
  };

  function paint() {
    if (!open) return;
    const now = new Date();
    const clock = `${((now.getHours() + 11) % 12) + 1}:${String(now.getMinutes()).padStart(2, '0')}`;
    const status = { ring: L(lang, 'Medicine time', 'दवा का समय'), taken: L(lang, 'Marked as taken', 'ले ली, दर्ज हो गया'), snoozed: L(lang, 'Reminding you later', 'थोड़ी देर बाद याद दिलाऊँगी'), why: L(lang, 'Medicine time', 'दवा का समय') }[mode];
    const amount = [dose.med.amount, t('food_' + (dose.med.food || 'after'), lang)].filter(Boolean).join(' · ');
    const buttons = preview
      ? `<button class="btn pink" id="r-ok">${L(lang, 'Understood', 'समझ गए')}</button>`
      : mode === 'ring' || mode === 'why'
        ? `<div class="grid2"><button class="btn pink" id="r-taken">${L(lang, 'Taken', 'ले ली')}</button>
             <button class="btn ghost" id="r-later">${L(lang, 'Later', 'बाद में')}</button></div>
           <div class="row between"><button class="link" id="r-why" style="color:#fff">${L(lang, 'What is it for?', 'यह किस लिए है?')}</button>
             <button class="link" id="r-dismiss" style="color:#fff">${L(lang, 'Close', 'बंद करें')}</button></div>`
        : '';
    box.innerHTML = `<div class="lock" role="dialog" aria-label="${L(lang, 'Medicine reminder', 'दवा का रिमाइंडर')}">
      <p class="clock">${clock}</p>
      <p style="text-align:center;font-weight:700;margin-top:6px">${esc(now.toLocaleDateString(lang === 'en' ? 'en-IN' : `${lang}-IN`, { weekday: 'long', day: 'numeric', month: 'long' }))}</p>
      <div class="activity">
        <div class="row"><span style="width:28px;height:28px;border-radius:8px;background:var(--pink)"></span>
          <b class="grow" style="font-size:14px">Saathi · ${esc(status)}</b></div>
        ${line ? `<p style="font-family:var(--display);font-size:18px;line-height:1.35" lang="${lang}">${esc(line)}</p>` : ''}
        <div class="medbox row">${pillIcon(dose.med, { box: 44, scale: 2, bg: 'rgba(255,255,255,.10)' })}
          <div class="grow"><b data-notr>${esc(dose.med.name)} ${esc(dose.med.dose || '')}</b><p class="small" style="color:#fff">${esc(amount)}</p></div>
          <b>${esc(formatTime(dose.time, lang))}</b></div>
        ${why ? `<p class="small" style="color:#fff" lang="${lang}">${esc(why)}</p>` : ''}
        ${buttons}
      </div>
    </div>`;
    const q = (id) => $(id, box);
    q('#r-ok') && q('#r-ok').addEventListener('click', () => close());
    q('#r-taken') && q('#r-taken').addEventListener('click', () => act('taken'));
    q('#r-later') && q('#r-later').addEventListener('click', () => act('later'));
    q('#r-why') && q('#r-why').addEventListener('click', () => act('why'));
    q('#r-dismiss') && q('#r-dismiss').addEventListener('click', () => act('later', true));
  }

  function act(what, quiet = false) {
    voice.stopSpeaking();
    const today = todayIso();
    if (what === 'taken') {
      store.setDose(today, dose.id, { status: 'taken', at: new Date().toISOString() });
      mode = 'taken';
      line = L(lang, 'Well done! I’ve noted it down.', 'बहुत बढ़िया! मैंने लिख लिया है।');
      paint();
      speakLine(line);
      closeTimer = setTimeout(() => close(true), 1500);
      return;
    }
    if (what === 'later') {
      // "Later" (or closing it): ask again in 10 minutes; after 3 times it counts as not taken.
      const entry = store.dayLog(today)[dose.id] || {};
      const snoozes = (entry.snoozes || 0) + 1;
      const until = addMinutes(nowHHMM(), 10);
      store.setDose(today, dose.id, { status: snoozes > 3 ? 'missed' : 'snoozed', snoozes, until });
      if (quiet) return close();
      mode = 'snoozed';
      line = L(lang, `No problem. I’ll remind you again at ${formatTime(until, 'en')}.`, `कोई बात नहीं। मैं ${formatTime(until, 'hi')} बजे फिर याद दिलाऊँगी।`);
      paint();
      speakLine(line);
      closeTimer = setTimeout(() => close(true), 1500);
      return;
    }
    if (what === 'why') {
      mode = 'why';
      const purpose = dose.med.purpose || 'what your doctor prescribed';
      const en = `${dose.med.name} is ${/^(for|keeps)/i.test(purpose) ? '' : 'for '}${purpose.toLowerCase()}.`;
      why = lang === 'en' ? en : '…';
      paint();
      if (lang !== 'en') translateText(en, lang).then((tx) => { why = tx; paint(); speakLine(tx); });
      else speakLine(en);
    }
  }

  // Speak without blocking: the screen and buttons never wait for the voice.
  function speakLine(text) { if (open && text) voice.speak(text, lang).catch(() => {}); }

  // Show it straight away and speak the moment the line is ready (its voice is usually fetched ahead).
  paint();
  const vars = { name: p.name || '', med: dose.med.name, amount: dose.med.amount || '', food: t('food_' + (dose.med.food || 'after'), lang) };
  tl(dose.snoozes && !preview ? 'remindAgain' : 'remind', lang, vars).then((text) => {
    if (mode !== 'ring') return;
    line = text;
    paint();
    speakLine(text);
    if (!preview && 'Notification' in window && Notification.permission === 'granted' && document.hidden) {
      try { new Notification('Saathi', { body: text, silent: false }); } catch { /* ignore */ }
    }
  }).catch(() => {});
}

/** Fetch a dose's reminder voice ahead of time, so it speaks the instant the reminder opens. */
export function prefetchReminder(dose) {
  if (!dose) return;
  const p = store.profile || {};
  const lang = p.lang || 'hi';
  const vars = { name: p.name || '', med: dose.med.name, amount: dose.med.amount || '', food: t('food_' + (dose.med.food || 'after'), lang) };
  tl(dose.snoozes ? 'remindAgain' : 'remind', lang, vars).then((text) => voice.prefetch(text, lang)).catch(() => {});
}
