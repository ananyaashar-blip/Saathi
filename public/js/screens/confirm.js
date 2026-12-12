// Read back and confirm: every medicine, test and the next visit on one screen.
// Fix any one by voice; anything unclear gets no reminder until the person confirms it.
import { render, esc, $, $$, on, toast, explain, miniMic, typeBtn, setListening, SPEAKER_SVG, CHECK_SVG, pillIcon, scriptRow, SCRIPT_TOGGLE, SEND_SVG } from '../ui.js';
import { store } from '../store.js';
import { voice } from '../voice.js';
import { api } from '../api.js';
import { tl, t, formatTime, formatDate, translateText, intentOf, slotLabel, langPill } from '../i18n.js';
import { doseTime, nextDose, todayIso } from '../schedule.js';
import { showReminder } from './reminder.js';

const L = (lang, en, hi) => (lang === 'hi' ? hi : en);
const UPLOAD_SVG = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h7"/><circle cx="8.5" cy="10.5" r="1.5"/><path d="M21 17l-5-5-9 9"/><path d="M18 9V2M15 5l3-3 3 3"/></svg>';
const CAMERA_SVG = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8a2 2 0 0 1 2-2h2l2-2h6l2 2h2a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><circle cx="12" cy="13" r="3.5"/></svg>';
const GALLERY_SVG = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="M21 16l-5-5-9 9"/></svg>';

// Phone photos are large: scale to at most 1600 px on the long side as a JPEG before sending.
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    return { data: c.toDataURL('image/jpeg', 0.85).split(',')[1], mime: 'image/jpeg' };
  } finally { URL.revokeObjectURL(url); }
}
const MEAL = { breakfast: ['breakfast', 'नाश्ते'], lunch: ['lunch', 'दोपहर के खाने'], dinner: ['dinner', 'रात के खाने'], bedtime: ['bedtime', 'सोने से पहले'] };

export function confirm({ go, id }) {
  const p = store.profile;
  const lang = p.lang || 'hi';
  let visit = store.visit(id);
  if (!visit) { go('#/home'); return () => {}; }
  const s = { busy: null, editing: null, last: null, finished: false, reading: false, micOn: false, reading_rx: false };
  let ctl = null, alive = true;

  const plan = () => visit.plan;

  function items() {
    const pl = plan();
    if (!pl) return [];
    const out = [];
    (pl.medicines || []).forEach((m, i) => out.push({ kind: 'medicine', i, data: m }));
    (pl.tests || []).forEach((tt, i) => out.push({ kind: 'test', i, data: tt }));
    if (pl.follow_up) out.push({ kind: 'visit', i: 0, data: { date: pl.follow_up } });
    return out;
  }

  function describe(it, l = lang) {
    if (it.kind === 'medicine') {
      const m = it.data;
      const when = (m.meals || []).map((meal) => {
        const name = (MEAL[meal] || [meal, meal])[l === 'hi' ? 1 : 0];
        return `${l === 'hi' ? name : (m.food === 'before' ? 'before ' : m.food === 'after' ? 'after ' : '') + name} (${formatTime(doseTime(meal, m.food, p.meals), l)})`;
      }).join(l === 'hi' ? ' और ' : ' and ');
      const dose = m.dose || L(l, 'dose not clear', 'खुराक साफ़ नहीं');
      return {
        title: `${m.name}${m.dose ? ' ' + m.dose : ''}`,
        detail: `${m.amount || ''} · ${when || L(l, 'time not clear', 'समय साफ़ नहीं')} · ${m.days ? m.days + L(l, ' days', ' दिन') : ''}`.replace(/ · $/, ''),
        speak: `${m.name}, ${m.dose ? dose + ', ' : ''}${m.amount || ''}, ${when}${m.days ? ', ' + m.days + L(l, ' days', ' दिन तक') : ''}.`
      };
    }
    if (it.kind === 'test') return { title: it.data.name, detail: it.data.by ? L(l, 'By ', '') + formatDate(it.data.by, l) + L(l, '', ' तक') : L(l, 'No date given', 'कोई तारीख़ नहीं'), speak: `${it.data.name}${it.data.by ? ', ' + formatDate(it.data.by, l) : ''}.` };
    return { title: L(l, 'Next visit', 'अगली बार डॉक्टर के पास'), detail: formatDate(it.data.date, l, { weekday: 'long', day: 'numeric', month: 'long' }), speak: `${L(l, 'Next visit', 'अगली बार')}: ${formatDate(it.data.date, l, { weekday: 'long', day: 'numeric', month: 'long' })}.` };
  }

  function draw() {
    if (!alive) return;
    if (!plan()) return drawNoPlan();
    if (s.finished) return drawDone();
    const list = items();
    
    render(`
      <div class="row between" style="align-items:flex-end">
        <div><p class="eyebrow">${L(lang, 'From your visit', 'आपकी मुलाक़ात से')} · ${esc(formatDate(visit.date, lang))}</p>
        <h1 style="font-size:22px">${L(lang, 'Let’s check these together', 'चलिए, इन्हें साथ में देख लेते हैं')}</h1></div>
        <div class="row" style="gap:8px"><button class="btn small ghost" id="read" style="width:44px;height:44px;border-radius:50%;padding:0" aria-label="${s.reading ? 'Stop reading' : 'Read aloud'}">${SPEAKER_SVG}</button>${SCRIPT_TOGGLE}</div>
      </div>
      ${scriptRow(s.micOn || s.busy !== null ? langPill(lang) : '')}
      <p class="small">${s.reading ? L(lang, 'Reading them to you…', 'पढ़कर सुना रही हूँ…') : L(lang, 'Tap the speaker to hear them again.', 'फिर से सुनने के लिए स्पीकर दबाएँ।')}</p>
      <div class="stack">${slotCards(list)}${list.map((it, k) => (it.kind === 'medicine' ? '' : card(it, k))).join('')}</div>
      <div class="grow"></div>
      <p class="small" style="text-align:center">${s.reading_rx ? L(lang, 'Reading the prescription…', 'पर्ची पढ़ रही हूँ…') : s.micOn ? L(lang, 'Listening…', 'सुन रही हूँ…') : L(lang, 'Or just say “all correct”, or tell me which one to change.', 'या बस “सब सही है” कहिए, या बताइए क्या बदलना है।')}</p>
      ${s.typing ? `<form class="row" id="cform"><input class="text-input grow" id="ctext" lang="${lang}" autocomplete="off" placeholder="${L(lang, 'e.g. “All correct” or “Amlodipine is 5 mg”', 'जैसे “सब सही है” या “Amlodipine 5 mg है”')}"><button class="send-btn" type="submit" aria-label="${L(lang, 'Send', 'भेजें')}">${SEND_SVG}</button></form>` : ''}
      <div class="row">${miniMic('cmic')}${typeBtn('ckbd', L(lang, 'Type instead', 'लिखकर बताइए')).replace('class="icon-btn"', `class="icon-btn${s.typing ? ' on' : ''}"`)}
        <button class="upload-btn" id="upload" type="button" aria-label="${L(lang, 'Add a photo of the prescription', 'पर्ची की फ़ोटो जोड़ें')}" ${s.reading_rx ? 'disabled' : ''}>${s.reading_rx ? '<span class="spinner sm"></span>' : UPLOAD_SVG}</button>
        <button class="btn primary big grow" id="all">${L(lang, 'Set My Reminders', 'मेरे रिमाइंडर लगाओ')}</button></div>
      <input type="file" accept="image/*" capture="environment" id="rxcam" hidden>
      <input type="file" accept="image/*" id="rxpick" hidden>`);

    setListening('cmic', s.micOn);
    const root = $('#screen');
    on(root, '#read', 'click', readAll);
    on(root, '#all', 'click', confirmAll);
    on(root, '#cmic', 'click', voiceConfirm);
    on(root, '#upload', 'click', uploadSheet);
    on(root, '#ckbd', 'click', () => { s.typing = !s.typing; draw(); const el = $('#ctext'); if (el) el.focus(); });
    const cform = $('#cform');
    if (cform) cform.addEventListener('submit', (e) => { e.preventDefault(); const v = $('#ctext').value.trim(); if (v) { s.typing = false; handleSaid(v); } });
    ['#rxcam', '#rxpick'].forEach((sel) => { const el = $(sel); if (el) el.addEventListener('change', () => { if (el.files && el.files[0]) readPrescription(el.files[0]); }); });
    $$('[data-fix]', root).forEach((b) => b.addEventListener('click', () => fixByVoice(Number(b.dataset.fix))));
    $$('[data-type]', root).forEach((b) => b.addEventListener('click', () => { s.editing = Number(b.dataset.type); draw(); }));
    $$('[data-later]', root).forEach((b) => b.addEventListener('click', () => askLater(Number(b.dataset.later))));
    const form = $('#editform');
    if (form) form.addEventListener('submit', (e) => { e.preventDefault(); applyText(s.editing, $('#edittext').value); });
  }

  // Medicines: one card per time of day, each medicine on its own line with its pill.
  function slotCards(list) {
    const meds = list.map((it, k) => ({ it, k })).filter((x) => x.it.kind === 'medicine');
    const order = ['breakfast', 'lunch', 'dinner', 'bedtime'];
    const groups = order.map((meal) => ({ meal, meds: meds.filter((x) => (x.it.data.meals || []).includes(meal)) })).filter((g) => g.meds.length);
    const noTime = meds.filter((x) => !(x.it.data.meals || []).length);
    if (noTime.length) groups.push({ meal: null, meds: noTime });
    return groups.map((g) => {
      const food = (g.meds[0].it.data.food) || 'after';
      const label = g.meal ? slotLabel(g.meal, food, lang) : L(lang, 'Time not clear', 'समय साफ़ नहीं');
      const time = g.meal ? formatTime(doseTime(g.meal, food, p.meals), lang) : '';
      const days = [...new Set(g.meds.map((x) => x.it.data.days).filter(Boolean))];
      const foot = days.length === 1 ? L(lang, `Every day, for ${days[0]} days`, `रोज़, ${days[0]} दिन तक`) : '';
      const flagged = g.meds.some((x) => x.it.data.unclear && !x.it.data.askDoctor);
      return `<div class="card slot${flagged ? ' flag' : ''}">
        <div class="slot-head"><p class="eyebrow">${esc(label)}</p><span class="slot-time">${esc(time)}</span></div>
        ${g.meds.map((x) => medRow(x.it, x.k)).join('')}
        ${foot ? `<p class="slot-foot">${esc(foot)}</p>` : ''}
      </div>`;
    }).join('');
  }

  function medRow(it, k) {
    const m = it.data;
    const unclear = m.unclear && !m.askDoctor;
    const later = m.askDoctor;
    let note = '';
    if (s.busy === k) note = `<p class="small" style="color:var(--teal-text);font-weight:600">${L(lang, 'Listening… tell me what’s different.', 'सुन रही हूँ… बताइए क्या अलग है।')}</p>`;
    else if (s.last === k && m.fixed) note = `<p class="chip" style="margin-top:6px">${L(lang, 'Updated', 'बदल दिया')}${m.said ? ' · “' + esc(m.said) + '”' : ''}</p>`;
    else if (unclear) note = `<p class="small" style="color:var(--plum);font-weight:600">${L(lang, 'No reminder until the dose is clear', 'खुराक साफ़ होने तक रिमाइंडर नहीं')}</p>`;
    else if (later) note = `<p class="small" style="color:var(--plum);font-weight:600">${L(lang, 'I’ll remind you to ask the doctor.', 'मैं याद दिलाऊँगी कि डॉक्टर से पूछ लें।')}</p>`;
    const editor = s.editing === k
      ? `<form id="editform" class="row"><input class="text-input" id="edittext" placeholder="${L(lang, 'e.g. 5 mg, one at night', 'जैसे: 5 mg, रात को एक')}" autocomplete="off"><button class="btn primary small" type="submit">OK</button></form>` : '';
    const actions = unclear && s.busy !== k
      ? `<div class="grid2"><button class="btn primary small" data-fix="${k}">${L(lang, 'Tell me the dose', 'खुराक बताइए')}</button>
         <button class="btn ghost small" data-type="${k}">${L(lang, 'Type it', 'लिखें')}</button></div>
         <button class="link" data-later="${k}" style="align-self:flex-start">${L(lang, 'Ask the doctor later', 'डॉक्टर से बाद में पूछूँगी')}</button>` : '';
    return `<div class="stack" style="gap:8px"><div class="med-row">${pillIcon(m, { box: 44, scale: 2 })}
        <div class="grow" style="min-width:0"><p class="name" data-notr>${esc(m.name)} <span>${esc(m.dose || '')}</span></p>
        <p class="amount${unclear ? ' unclear' : ''}" data-tr>${esc(unclear && !m.dose ? L(lang, 'Dose not clear', 'खुराक साफ़ नहीं') : (m.amount || ''))}</p>${note}</div>
        ${!unclear && s.busy !== k ? `<button class="btn ghost small" data-fix="${k}">${L(lang, 'Fix', 'बदलें')}</button>` : ''}
      </div>${actions}${editor}</div>`;
  }

  function card(it, k) {
    const d = describe(it);
    const unclear = it.kind === 'medicine' && it.data.unclear && !it.data.askDoctor;
    const later = it.kind === 'medicine' && it.data.askDoctor;
    const fixed = it.data.fixed;
    const cls = unclear ? 'flag' : fixed ? 'ok' : '';
    const num = fixed ? `<span class="item-num ok">${CHECK_SVG.replace('width="20" height="20"', 'width="14" height="14"')}</span>` : unclear || later ? '<span class="item-num flag">?</span>' : `<span class="item-num">${k + 1}</span>`;
    let note = '';
    if (s.busy === k) note = `<p class="small" style="color:var(--teal-text);font-weight:700">${L(lang, 'Listening… tell me what’s different.', 'सुन रही हूँ… बताइए क्या अलग है।')}</p>`;
    else if (s.last === k && fixed) note = `<p class="chip" style="margin-top:6px">${L(lang, 'Updated', 'बदल दिया')}${it.data.said ? ' · “' + esc(it.data.said) + '”' : ''}</p>`;
    else if (unclear) note = `<p class="small" style="color:var(--plum);font-weight:700">${L(lang, 'Couldn’t hear the dose clearly: no reminder yet', 'खुराक साफ़ सुनाई नहीं दी: अभी रिमाइंडर नहीं')}</p>`;
    else if (later) note = `<p class="small" style="color:var(--plum);font-weight:700">${L(lang, 'I’ll remind you to ask the doctor.', 'मैं याद दिलाऊँगी कि डॉक्टर से पूछ लें।')}</p>`;

    const editor = s.editing === k
      ? `<form id="editform" class="row" style="margin-top:8px"><input class="text-input" id="edittext" placeholder="${L(lang, 'e.g. 5 mg, one at night', 'जैसे: 5 mg, रात को एक')}" autocomplete="off"><button class="btn primary small" type="submit">OK</button></form>` : '';

    const actions = unclear && s.busy !== k
      ? `<div class="grid2" style="margin-top:8px"><button class="btn primary small" data-fix="${k}">${L(lang, 'Tell me the dose', 'खुराक बताइए')}</button>
         <button class="btn ghost small" data-type="${k}">${L(lang, 'Type it', 'लिखें')}</button></div>
         <button class="link" data-later="${k}">${L(lang, 'Ask the doctor later', 'डॉक्टर से बाद में पूछूँगी')}</button>` : '';

    return `<div class="card ${cls}">
      <div class="row" style="align-items:flex-start">${num}
        <div class="grow" style="min-width:0"><b>${esc(d.title)}</b><p class="small">${esc(d.detail)}</p>${note}</div>
        ${!unclear && s.busy !== k ? `<button class="btn ghost small" data-fix="${k}">${L(lang, 'Fix', 'बदलें')}</button>` : ''}
      </div>${actions}${editor}</div>`;
  }

  function setItem(it, patch) {
    const pl = { ...plan() };
    if (it.kind === 'medicine') { pl.medicines = pl.medicines.map((m, i) => (i === it.i ? { ...m, ...patch } : m)); }
    else if (it.kind === 'test') { pl.tests = pl.tests.map((x, i) => (i === it.i ? { ...x, ...patch } : x)); }
    else if (patch.date) { pl.follow_up = patch.date; }
    store.updateVisit(visit.id, { plan: pl });
    visit = store.visit(visit.id);
  }

  async function applyCorrection(k, said) {
    const it = items()[k];
    try {
      const { item } = await api.fix(it.kind === 'visit' ? { follow_up: it.data.date } : it.data, it.kind, said);
      const patch = it.kind === 'visit' ? { date: item.follow_up || item.date || it.data.date } : { ...item, fixed: true, said, unclear: it.kind === 'medicine' ? Boolean(item.unclear) && !item.dose : false };
      setItem(it, patch);
      s.last = k;
    } catch (err) {
      toast(explain(err));
      if (err.code === 'key_not_set') { s.editing = k; }
    }
  }

  async function fixByVoice(k) {
    if (!voice.canHear) { s.editing = k; draw(); return; }
    if (ctl) ctl.abort();
    s.busy = k; draw();
    const it = items()[k];
    await voice.speak(L(lang, `What should I change for ${describe(it).title}?`, `${describe(it).title} में क्या बदलना है?`), lang);
    ctl = new AbortController();
    try {
      const r = await voice.hear({ lang, languages: [lang, 'en'], signal: ctl.signal });
      if (r && r.text) await applyCorrection(k, r.text);
      else toast(t('notHeard', lang));
    } catch (err) { toast(explain(err)); }
    s.busy = null; draw();
  }

  async function applyText(k, text) {
    if (!text || !text.trim()) return;
    s.editing = null;
    const it = items()[k];
    if (it.kind === 'medicine' && !voice.services.language) {
      // No language model: take the typed text as the dose directly.
      setItem(it, { dose: text.trim(), unclear: false, fixed: true, said: text.trim() });
      s.last = k;
    } else {
      s.busy = k; draw();
      await applyCorrection(k, text.trim());
      s.busy = null;
    }
    draw();
  }

  function askLater(k) {
    setItem(items()[k], { askDoctor: true });
    draw();
  }

  async function readAll() {
    if (s.reading) { voice.stopSpeaking(); s.reading = false; draw(); return; }
    s.reading = true; draw();
    const intro = await tl('readBackIntro', lang);
    const lines = items().map((it, k) => `${k + 1}. ${describe(it, lang === 'hi' ? 'hi' : 'en').speak}`).join(' ');
    const text = lang === 'hi' || lang === 'en' ? `${intro} ${lines}` : `${intro} ${await translateText(lines, lang)}`;
    await voice.speak(text, lang);
    s.reading = false; draw();
  }

  async function voiceConfirm() {
    if (s.micOn) { if (ctl) ctl.abort(); s.micOn = false; draw(); return; }
    s.micOn = true; draw();
    ctl = new AbortController();
    try {
      const r = await voice.hear({ lang, languages: [lang, 'en'], signal: ctl.signal });
      s.micOn = false;
      if (!r || !r.text) { toast(t('notHeard', lang)); return draw(); }
      return handleSaid(r.text);
    } catch (err) { s.micOn = false; toast(explain(err)); }
    draw();
  }

  // Said or typed: "all correct" sets the reminders; anything else corrects the medicine it names.
  async function handleSaid(text) {
    if (intentOf(text) === 'yes') return confirmAll();
    const list = items();
    const k = list.findIndex((it) => text.toLowerCase().includes(String(it.data.name || '').toLowerCase().slice(0, 5)));
    if (k >= 0) { s.busy = k; draw(); try { await applyCorrection(k, text); } catch (err) { toast(explain(err)); } s.busy = null; }
    else toast(L(lang, 'Which one should I change? Tap “Fix” next to it.', 'कौन-सी बदलनी है? उसके पास “बदलें” दबाइए।'));
    draw();
  }

  // ---- Photo of the prescription: read it and fill in what the visit left unclear ----------
  function uploadSheet() {
    const box = $('#overlay');
    const close = () => { box.innerHTML = ''; };
    box.innerHTML = `<div class="sheet-bg" id="rxbg"><div class="sheet light" role="dialog" aria-label="${L(lang, 'Add the prescription', 'पर्ची जोड़ें')}">
      <h2>${L(lang, 'Add the prescription', 'पर्ची जोड़ें')}</h2>
      <p class="small">${L(lang, 'I’ll read the medicines and doses from the photo, then check them with you.', 'मैं फ़ोटो से दवाइयाँ और खुराक पढ़ूँगी, फिर आपके साथ देख लूँगी।')}</p>
      <button class="btn primary big" id="rxcamera" type="button">${CAMERA_SVG} ${L(lang, 'Take a photo', 'फ़ोटो लें')}</button>
      <button class="btn ghost big" id="rxgallery" type="button">${GALLERY_SVG} ${L(lang, 'Upload from gallery', 'गैलरी से चुनें')}</button>
      <button class="link" id="rxcancel" type="button">${L(lang, 'Cancel', 'रद्द करें')}</button></div></div>`;
    $('#rxbg', box).addEventListener('click', (e) => { if (e.target.id === 'rxbg') close(); });
    $('#rxcancel', box).addEventListener('click', close);
    $('#rxcamera', box).addEventListener('click', () => { close(); $('#rxcam').click(); });
    $('#rxgallery', box).addEventListener('click', () => { close(); $('#rxpick').click(); });
  }

  async function readPrescription(file) {
    if (!voice.services.language) { toast(explain({ code: 'key_unavailable' })); return; }
    s.reading_rx = true; draw();
    try {
      const { data, mime } = await shrink(file);
      const r = await api.prescription(data, mime, plan());
      if (!r.text) toast(L(lang, 'I couldn’t read any writing in that photo. Try again in good light.', 'फ़ोटो में कुछ पढ़ नहीं पाई। अच्छी रोशनी में फिर से लीजिए।'));
      else if (r.plan) {
        const before = JSON.stringify(plan().medicines || []);
        store.updateVisit(visit.id, { plan: r.plan, rxText: r.text });
        visit = store.visit(visit.id);
        const changed = JSON.stringify(plan().medicines || []) !== before;
        toast(changed ? L(lang, 'Filled in from the prescription. Please check.', 'पर्ची से भर दिया। एक बार देख लीजिए।') : L(lang, 'The prescription matches what I heard.', 'पर्ची वही कहती है जो मैंने सुना।'));
      }
    } catch (err) { toast(explain(err)); }
    s.reading_rx = false; draw();
  }

  async function confirmAll() {
    if (ctl) ctl.abort();
    voice.stopSpeaking();
    const pl = { ...plan() };
    pl.medicines = (pl.medicines || []).map((m) => (m.unclear && !m.askDoctor ? { ...m, askDoctor: true } : m));
    store.updateVisit(visit.id, { plan: pl, confirmed: true, confirmedAt: new Date().toISOString() });
    visit = store.visit(visit.id);
    s.finished = true;
    draw();
    if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
    await voice.speak(await tl('allChecked', lang), lang);
  }

  function drawDone() {
    const list = items();
    const next = nextDose(todayIso());
    render(`
      <div class="grow center stack" style="justify-content:center">
        <h1>${L(lang, 'All checked!', 'सब देख लिया!')}</h1>
        <p class="sub">${L(lang, 'Here’s what I’ve set up for you. I’ll speak to you when it’s time.', 'मैंने आपके लिए ये सब लगा दिया है। समय होने पर मैं आपको बताऊँगी।')}</p>
        <div class="card" style="width:100%;text-align:left">${list.map((it) => {
          const d = describe(it);
          const flagged = it.kind === 'medicine' && it.data.askDoctor;
          const state = flagged ? L(lang, 'Ask the doctor', 'डॉक्टर से पूछें') : it.kind === 'medicine' ? `${(it.data.meals || []).length} ${L(lang, 'daily reminder' + ((it.data.meals || []).length > 1 ? 's' : ''), 'रोज़ के रिमाइंडर')}` : L(lang, 'Reminder set', 'रिमाइंडर लगा');
          return `<div class="list-row"><span class="grow">${esc(d.title)}</span><b class="small" style="color:${flagged ? 'var(--plum)' : 'var(--green)'}">${esc(state)}</b></div>`;
        }).join('')}</div>
      </div>
      ${next ? `<button class="btn primary big" id="hear">${L(lang, 'Hear how a reminder sounds', 'सुनिए रिमाइंडर कैसा लगेगा')}</button>` : ''}
      <a class="btn ghost big" href="#/home">${L(lang, 'Go home', 'होम पर चलें')}</a>`);
    on($('#screen'), '#hear', 'click', () => showReminder(next, {}));
  }

  function drawNoPlan() {
    render(`
      <a href="#/home" class="link" style="align-self:flex-start">← ${L(lang, 'Home', 'होम')}</a>
      <h1>${L(lang, 'I saved your recording', 'आपकी रिकॉर्डिंग सेव हो गई')}</h1>
      <p class="sub">${L(lang, 'I couldn’t make the summary yet. Your words are safe below; let’s try again.', 'अभी सारांश नहीं बन पाया। आपकी बातें नीचे सुरक्षित हैं, फिर कोशिश करते हैं।')}</p>
      <button class="btn primary big" id="retry">${L(lang, 'Make the summary again', 'सारांश फिर से बनाओ')}</button>
      <div class="card stack">${(visit.transcript || []).map((l) => `<div class="transcript-line"><p class="eyebrow">${esc(l.at)}</p><p>${esc(l.text)}</p></div>`).join('')}</div>`);
    on($('#screen'), '#retry', 'click', async () => {
      try {
        const transcript = (visit.transcript || []).map((l) => `[${l.at}] ${l.text}`).join('\n');
        const pl = await api.summarize(transcript);
        store.updateVisit(visit.id, { plan: pl });
        visit = store.visit(visit.id);
        draw();
      } catch (err) { toast(explain(err)); }
    });
  }

  draw();
  if (plan() && !visit.confirmed) setTimeout(() => { if (alive && !s.reading) readAll(); }, 400);
  return () => { alive = false; if (ctl) ctl.abort(); voice.stopSpeaking(); };
}
