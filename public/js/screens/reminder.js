// The spoken reminder, shown like a live activity on the phone's home screen.
// It speaks, then listens for "taken" / "later" / a question, and also has big buttons.
import { $, esc, explain, miniMic, setListening, BARS, pillIcon, scriptRow } from '../ui.js';
import { store } from '../store.js';
import { voice } from '../voice.js';
import { api } from '../api.js';
import { tl, t, intentOf, formatTime, translateText, langPill } from '../i18n.js';
import { todayIso, addMinutes, nowHHMM } from '../schedule.js';
import { loadSample } from '../sample.js';

const L = (lang, en, hi) => (lang === 'hi' ? hi : en);
let open = false;

export function isReminderOpen() { return open; }

export function showReminder(dose, { onDone } = {}) {
  if (!dose || open) return;
  open = true;
  const p = store.profile || {};
  const lang = p.lang || 'hi';
  const box = $('#overlay');
  let ctl = null;
  let mode = 'ring';
  let line = '';
  let listening = false;

  const close = () => {
    open = false;
    if (ctl) ctl.abort();
    voice.stopSpeaking();
    box.innerHTML = '';
    onDone && onDone();
  };

  function paint() {
    const now = new Date();
    const clock = `${((now.getHours() + 11) % 12) + 1}:${String(now.getMinutes()).padStart(2, '0')}`;
    const status = { ring: L(lang, 'Medicine time', 'दवा का समय'), taken: L(lang, 'Done for now', 'हो गया'), snoozed: L(lang, 'Snoozed', 'थोड़ी देर बाद'), why: L(lang, 'Answering', 'जवाब') }[mode];
    box.innerHTML = `<div class="lock" role="dialog" aria-label="Medicine reminder">
      <p class="clock">${clock}</p>
      <p style="text-align:center;font-weight:700;margin-top:6px">${esc(now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' }))}</p>
      ${scriptRow(listening ? langPill(lang) : '', true)}
      <div class="activity">
        <div class="row"><span style="width:28px;height:28px;border-radius:8px;background:var(--pink)"></span>
          <b class="grow" style="font-size:14px">Saathi · ${esc(status)}</b>${voice.speaking ? BARS.replace('class="bars"', 'class="bars" style="height:16px"') : ''}</div>
        <p style="font-family:var(--display);font-size:18px;line-height:1.35" lang="${lang}">${esc(line)}</p>
        <div class="medbox row">${pillIcon(dose.med, { box: 44, scale: 2, bg: 'rgba(255,255,255,.10)' })}
          <div class="grow"><b>${esc(dose.med.name)} ${esc(dose.med.dose || '')}</b><p class="small" style="color:#fff">${esc(dose.med.amount || '')} · ${esc(t('food_' + (dose.med.food || 'after'), lang))}</p></div>
          <b>${esc(formatTime(dose.time, lang))}</b></div>
        ${mode === 'taken' ? `<button class="btn pink" id="r-close">${L(lang, 'Open Saathi', 'साथी खोलें')}</button>` : `
        <div style="display:grid;grid-template-columns:1.2fr 1fr 1fr;gap:8px">
          <button class="btn pink" id="r-taken">${L(lang, 'Taken', 'ले ली')}</button>
          <button class="btn ghost" id="r-later">${L(lang, 'Later', 'बाद में')}</button>
          <button class="btn ghost" id="r-why">${L(lang, 'What for?', 'किस लिए?')}</button>
        </div>
        <div class="row">${miniMic('rmic')}<p class="small grow" style="color:#fff">${listening ? L(lang, 'Listening…', 'सुन रही हूँ…') : L(lang, 'Or just say “Taken” or “Later”.', 'या बस “ले ली” या “बाद में” कहिए।')}</p>
          <button class="link" id="r-dismiss" style="color:#fff">${L(lang, 'Close', 'बंद')}</button></div>`}
      </div>
    </div>`;
    setListening('rmic', listening);
    const q = (id) => $(id, box);
    q('#r-close') && q('#r-close').addEventListener('click', close);
    q('#r-taken') && q('#r-taken').addEventListener('click', () => act('taken'));
    q('#r-later') && q('#r-later').addEventListener('click', () => act('later'));
    q('#r-why') && q('#r-why').addEventListener('click', () => act('why'));
    q('#r-dismiss') && q('#r-dismiss').addEventListener('click', close);
    q('#rmic') && q('#rmic').addEventListener('click', listenLoop);
  }

  // The sample's lunch tablet has recorded reminder lines; play those instead of generating speech.
  let sample = null;
  const sampleLine = (key) => (sample ? { text: sample.text[key], clip: sample.audio[key] } : null);

  async function say(text, clip) {
    line = text;
    const s = clip ? voice.playClip(clip) : voice.speak(text, lang);
    paint();
    await s;
    paint();
  }

  async function act(what) {
    if (ctl) ctl.abort();
    voice.stopSpeaking();
    const today = todayIso();
    if (what === 'taken') {
      store.setDose(today, dose.id, { status: 'taken', at: new Date().toISOString() });
      mode = 'taken';
      const sl = sampleLine('remind.taken');
      await (sl ? say(sl.text, sl.clip) : say(await tl('taken', lang)));
      return;
    }
    if (what === 'later') {
      const snoozes = (dose.snoozes || 0) + 1;
      const until = addMinutes(nowHHMM(), 10);
      store.setDose(today, dose.id, { status: snoozes > 3 ? 'missed' : 'snoozed', snoozes, until });
      mode = 'snoozed';
      const care = p.caregiver || L(lang, 'your family', 'परिवार');
      const sl = snoozes < 3 && sampleLine('remind.later');
      await (sl ? say(sl.text, sl.clip) : say(snoozes >= 3 ? await tl('lastSnooze', lang, { care }) : await tl('snoozed', lang, { time: formatTime(until, lang) })));
      setTimeout(close, 1500);
      return;
    }
    if (what === 'why') {
      mode = 'why';
      const purpose = dose.med.purpose || 'what your doctor prescribed';
      const en = `${dose.med.name} is ${purpose.toLowerCase().startsWith('for') || purpose.toLowerCase().startsWith('keeps') ? '' : 'for '}${purpose.toLowerCase()}. Take ${dose.med.amount || 'it'} ${t('food_' + (dose.med.food || 'after'), 'en')}.`;
      const sl = sampleLine('remind.why');
      await (sl ? say(sl.text, sl.clip) : say(lang === 'en' ? en : await translateText(en, lang)));
      mode = 'ring';
      paint();
      listenLoop();
    }
  }

  async function listenLoop() {
    if (!voice.canHear) return;
    for (let tries = 0; tries < 3 && open && mode === 'ring'; tries++) {
      listening = true; paint();
      ctl = new AbortController();
      let r = null;
      try { r = await voice.hear({ lang, languages: [lang, 'en'], signal: ctl.signal, startTimeoutMs: 8000 }); }
      catch (err) { line = explain(err); listening = false; paint(); return; }
      listening = false;
      if (!open || mode !== 'ring') return;
      if (!r || !r.text) { if (r) await say(await tl('notHeard', lang)); continue; }
      const intent = intentOf(r.text);
      if (intent === 'taken' || intent === 'yes') return act('taken');
      if (intent === 'later' || intent === 'no') return act('later');
      return act('why');
    }
    listening = false; paint();
  }

  (async () => {
    const vars = { name: p.name || '', med: dose.med.name, amount: dose.med.amount || '', food: t('food_' + (dose.med.food || 'after'), lang) };
    const visit = store.visit(dose.visitId);
    // Recorded sample lines name a made-up person and fixed times, so only a full sample profile uses them.
    if (visit && visit.sample && p.sampleProfile && /glimepiride/i.test(dose.med.name)) { try { sample = await loadSample(visit.language); } catch { sample = null; } }
    const due = !dose.snoozes && sampleLine('remind.due');
    line = due ? due.text : await tl(dose.snoozes ? 'remindAgain' : 'remind', lang, vars);
    paint();
    if ('Notification' in window && Notification.permission === 'granted' && document.hidden) {
      try { new Notification('Saathi', { body: line }); } catch { /* ignore */ }
    }
    await say(line, due ? due.clip : null);
    listenLoop();
  })();
}
