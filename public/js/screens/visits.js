// Visits: every visit, newest first; each opens its summary, transcript and recording.
// Any of it can be read aloud or translated into the person's language.
import { render, esc, $, $$, on, toast, explain, SPEAKER_SVG, headRow } from '../ui.js';
import { store, loadAudio, saveAudio } from '../store.js';
import { joinClips } from '../audio.js';
import { playerHtml, mountPlayer } from '../player.js';
import { voice, PLAYBACK_RATE } from '../voice.js';
import { api } from '../api.js';
import { formatDate, formatTime, t, LANGS, translateText } from '../i18n.js';
import { doseTime } from '../schedule.js';
import { UPLOAD_SVG, prescriptionSheet, readPrescription, prescriptionUrl } from '../rx.js';
const STOP_SVG = '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>';

const L = (lang, en, hi) => (lang === 'hi' ? hi : en);

export function visits() {
  const lang = store.profile.lang || 'hi';
  const list = store.visits;
  const [latest, ...rest] = list;
  render(`
    ${headRow(`<h1>${L(lang, 'Your visits', 'आपकी मुलाक़ातें')}</h1>`)}
    ${!list.length ? `<div class="card stack"><p>${L(lang, 'No visits yet. Record your next doctor visit and it will appear here.', 'अभी कोई मुलाक़ात नहीं। अगली बार डॉक्टर के पास रिकॉर्ड करें, वो यहाँ दिखेगी।')}</p><a class="btn primary" href="#/record">${L(lang, 'Record a visit', 'रिकॉर्ड करें')}</a></div>` : ''}
    ${latest ? `<a class="card teal stack" href="#/visit/${esc(latest.id)}" style="text-decoration:none">
      <p class="eyebrow"><span>${L(lang, 'Latest', 'सबसे नई')}</span> · <span>${esc(formatDate(latest.date, lang))}</span>${latest.confirmed ? '' : ` · <span>${L(lang, 'not checked yet', 'अभी जाँचा नहीं')}</span>`}</p>
      <h2>${esc((latest.plan && latest.plan.complaint) || L(lang, 'Doctor visit', 'डॉक्टर से मुलाक़ात'))}</h2>
      ${latest.plan && latest.plan.advice ? `<p class="sub">${esc(latest.plan.advice)}</p>` : ''}
      <div class="row" style="flex-wrap:wrap;gap:6px">
        ${latest.plan ? `<span class="chip" style="background:var(--teal-dark);color:#fff">${(latest.plan.medicines || []).length} ${L(lang, 'medicines', 'दवाइयाँ')}</span>` : ''}
        ${latest.plan && latest.plan.follow_up ? `<span class="chip" style="background:var(--teal-dark);color:#fff">${L(lang, 'Back', 'वापस')} ${esc(formatDate(latest.plan.follow_up, lang))}</span>` : ''}
      </div></a>` : ''}
    ${rest.length ? `<p class="eyebrow">${L(lang, 'Earlier', 'पहले की')}</p>` : ''}
    ${rest.map((v) => `<a class="card row" href="#/visit/${esc(v.id)}" style="text-decoration:none">
      <div class="grow"><b>${esc((v.plan && v.plan.complaint) || L(lang, 'Doctor visit', 'डॉक्टर से मुलाक़ात'))}</b><p class="small">${esc(formatDate(v.date, lang))}</p></div><span aria-hidden="true">›</span></a>`).join('')}
  `);
  return () => {};
}

export function visitDetail({ id, go }) {
  const p = store.profile;
  const lang = p.lang || 'hi';
  const v = store.visit(id);
  if (!v) { go('#/visits'); return () => {}; }
  let unmount = null;
  const s = { tab: 'summary', translated: lang !== 'en', rxUrl: null, rxBusy: false, busy: false, cache: {}, reading: false, audioUrl: null, open: {}, lineTr: {} };

  function summaryRows() {
    const pl = v.plan;
    if (!pl) return [];
    const rows = [];
    if (pl.complaint) rows.push(['Came in with', pl.complaint + (pl.duration ? ` (${pl.duration})` : '')]);
    if (pl.diagnosis) rows.push(['Doctor said', pl.diagnosis + (pl.advice ? '. ' + pl.advice : '')]);
    else if (pl.advice) rows.push(['Doctor said', pl.advice]);
    (pl.medicines || []).forEach((m) => rows.push(['Medicine', `${m.name}${m.dose ? ' ' + m.dose : ''} · ${(m.meals || []).map((meal) => `${meal} (${formatTime(doseTime(meal, m.food, p.meals), 'en')})`).join(', ')}${m.askDoctor ? ' · ask the doctor about the dose' : ''}`]));
    (pl.tests || []).forEach((x) => rows.push(['Test', `${x.name}${x.by ? ' · ' + formatDate(x.by, lang) : ''}`]));
    if (pl.follow_up) rows.push(['Next visit', formatDate(pl.follow_up, 'en', { weekday: 'long', day: 'numeric', month: 'long' })]);
    return rows;
  }

  // Shown at once: text already in the person's language (or script) needs no translation. Anything still
  // being translated shows as a skeleton line, and the screen redraws when it arrives.
  let alive = true;
  const pending = new Map();
  const needsTr = (text) => s.translated && lang !== 'en' && text && !/[^\x00-\x7F‘’“”…–—·]/.test(text);
  function tr(text) {
    if (!needsTr(text)) return text;
    if (s.cache[text] != null) return s.cache[text];
    if (!pending.has(text)) {
      pending.set(text, translateText(text, lang)
        .then((out) => { s.cache[text] = out; }, () => { s.cache[text] = text; })
        .finally(() => { pending.delete(text); soon(); }));
    }
    return null;
  }
  let redraw = 0;   // lines fill in as their translations arrive, a few at a time
  const soon = () => { if (!redraw) redraw = setTimeout(() => { redraw = 0; if (alive) draw(); }, 60); };
  const SKEL = '<span class="skel" aria-hidden="true"></span>';
  const show = (text, wide) => { const t = tr(text); return t == null ? SKEL.replace('skel', wide ? 'skel wide' : 'skel') : esc(t); };

  function draw() {
    if (!alive) return;
    const rows = summaryRows();
    let body = '';
    if (s.tab === 'summary') {
      body = rows.length ? `<div class="card" lang="${s.translated ? lang : 'en'}" aria-busy="${pending.size > 0}">${rows.map(([k, val]) => `<div class="list-row" style="display:block"><p class="eyebrow">${show(k)}</p><p>${show(val, true)}</p></div>`).join('')}</div>`
        : `<p class="card">${L(lang, 'No summary yet.', 'अभी सारांश नहीं है।')} <a href="#/confirm/${esc(v.id)}">${L(lang, 'Make one', 'बनाएँ')}</a></p>`;
    } else if (s.tab === 'transcript') {
      const raw = v.transcript || [];
      // Lines said in English (the doctor often switches): underlined; a tap shows them in the person's language and back.
      const english = raw.map((l) => lang !== 'en' && (l.lang === 'en' || (!l.lang && /^[\x00-\x7F‘’“”…–—]+$/.test(l.text || '') && /[a-z]{3}/i.test(l.text || ''))));
      const lines = raw.map((l, i) => {
        if (!english[i]) return { ...l, html: show(l.text, true) };
        if (!s.open[i]) return { ...l };
        if (s.lineTr[i] == null && l.translation) s.lineTr[i] = l.translation;
        if (s.lineTr[i] == null) {
          s.lineTr[i] = translateText(l.text, lang).catch(() => l.text);
          s.lineTr[i].then((out) => { s.lineTr[i] = out; if (alive) draw(); });
        }
        return { ...l, shown: typeof s.lineTr[i] === 'string' ? s.lineTr[i] : null };
      });
      const whoLabel = (w) => (w === 'doctor' ? L(lang, 'Doctor', 'डॉक्टर') : w === 'patient' ? L(lang, 'You', 'आप') : '');
      const lineHtml = (l, i) => english[i]
        ? `<button class="tr-line" type="button" data-line="${i}" lang="${s.open[i] ? lang : 'en'}" ${s.open[i] ? '' : 'data-notr'}>${s.open[i] ? (l.shown == null ? SKEL.replace('skel', 'skel wide') : esc(l.shown)) : esc(l.text)}</button>
           <p class="tr-tag">${s.open[i] ? L(lang, 'Translated · tap to see the English', 'हिंदी अनुवाद · अंग्रेज़ी में देखने के लिए दबाइए') : L(lang, `English · tap to see it in ${LANGS[lang].name}`, 'English · हिंदी में देखने के लिए दबाइए')}</p>`
        : `<p>${l.html}</p>`;
      body = `${english.some(Boolean) ? `<p class="small">${L(lang, `Tap an English line to see it in ${LANGS[lang].name}.`, 'अंग्रेज़ी वाली लाइन दबाइए, हिंदी में दिखेगी।')}</p>` : ''}
        <div class="card stack">${lines.length ? lines.map((l, i) => `<div class="transcript-line ${l.who === 'patient' ? 'you' : 'doc'}"><p class="eyebrow">${esc(l.at)}${l.who ? ' · ' + esc(whoLabel(l.who)) : ''}</p>${lineHtml(l, i)}</div>`).join('') : L(lang, 'No transcript saved.', 'कोई बातचीत सेव नहीं है।')}</div>`;
    } else if (s.tab === 'prescription') {
      // The prescription photo and what Saathi read from it; add one (or a clearer one) from here.
      const read = v.rxText ? `<div class="card stack"><p class="eyebrow">${L(lang, 'What I read', 'मैंने क्या पढ़ा')}</p><p data-notr style="white-space:pre-line;font-size:15px">${esc(v.rxText)}</p></div>` : '';
      body = s.rxBusy
        ? `<div class="card stack center"><span class="spinner"></span><p>${L(lang, 'Reading the prescription…', 'पर्ची पढ़ रही हूँ…')}</p></div>`
        : v.hasRx
          ? `${s.rxUrl ? `<img class="rx-photo" src="${s.rxUrl}" alt="${L(lang, 'Photo of the prescription', 'पर्ची की फ़ोटो')}">` : ''}${read}
             <button class="btn ghost" id="addrx">${UPLOAD_SVG} ${L(lang, 'Add a new photo', 'नई फ़ोटो जोड़ें')}</button>`
          : `<div class="first-visit" style="padding:20px 8px">${UPLOAD_SVG.replace('width="22" height="22"', 'width="56" height="56"')}
               <h2>${L(lang, 'No prescription yet', 'अभी कोई पर्ची नहीं')}</h2>
               <p>${L(lang, 'Add a photo of the doctor’s prescription. I’ll read it and fill in any doses I missed.', 'डॉक्टर की पर्ची की फ़ोटो जोड़िए। मैं उसे पढ़कर छूटी हुई खुराक भर दूँगी।')}</p></div>
             <button class="btn primary" id="addrx">${L(lang, 'Add the prescription', 'पर्ची जोड़ें')}</button>`;
    } else {
      body = s.audioUrl
        ? `<div class="card stack"><p class="eyebrow">${L(lang, 'Full recording', 'पूरी रिकॉर्डिंग')}</p>${playerHtml((en, hi) => L(lang, en, hi))}</div>`
        : `<p class="card">${L(lang, 'No recording saved on this phone.', 'इस फ़ोन पर रिकॉर्डिंग सेव नहीं है।')}</p>`;
    }
    const tabs = [['summary', L(lang, 'Summary', 'सारांश')], ['transcript', L(lang, 'Transcript', 'पूरी बात')], ['prescription', L(lang, 'Prescription', 'पर्ची')], ['audio', L(lang, 'Audio', 'ऑडियो')]];
    const speaker = `<button class="icon-btn small${s.reading ? ' on' : ''}" id="read" type="button" aria-pressed="${s.reading}" aria-label="${s.reading ? L(lang, 'Stop reading', 'पढ़ना रोकें') : L(lang, 'Read this aloud', 'पढ़कर सुनाओ')}">${s.reading ? STOP_SVG : SPEAKER_SVG}</button>`;
    render(`
      <a href="#/visits" class="link" style="align-self:flex-start">← ${L(lang, 'Visits', 'मुलाक़ातें')}</a>
      <div><p class="eyebrow">${esc(formatDate(v.date, lang, { weekday: 'long', day: 'numeric', month: 'long' }))}</p>
      ${headRow(`<h1 style="font-size:23px">${esc((v.plan && v.plan.complaint) || L(lang, 'Doctor visit', 'डॉक्टर से मुलाक़ात'))}</h1>`, s.tab === 'audio' ? '' : speaker)}</div>
      <div class="tabs" role="tablist">${tabs.map(([k, label]) => `<button role="tab" data-tab="${k}" aria-selected="${s.tab === k}">${esc(label)}</button>`).join('')}</div>
      ${body}
      ${!v.confirmed && v.plan ? `<a class="btn pink" href="#/confirm/${esc(v.id)}">${L(lang, 'Check this visit', 'इस मुलाक़ात को जाँचें')}</a>` : ''}`);
    const root = $('#screen');
    if (unmount) { unmount(); unmount = null; }
    if (s.tab === 'audio' && s.audioUrl) unmount = mountPlayer(root, s.audioUrl, { seconds: v.duration || 0, L: (en, hi) => L(lang, en, hi), onPlay: () => voice.stopSpeaking() });
    $$('[data-tab]', root).forEach((b) => b.addEventListener('click', () => { s.tab = b.dataset.tab; draw(); }));
    $$('[data-line]', root).forEach((b) => b.addEventListener('click', () => { const i = Number(b.dataset.line); s.open[i] = !s.open[i]; draw(); }));
    on(root, '#addrx', 'click', () => prescriptionSheet(lang, async (file) => {
      s.rxBusy = true; s.tab = 'prescription'; draw();
      await readPrescription(store.visit(v.id), file, lang);
      Object.assign(v, store.visit(v.id));
      if (s.rxUrl) URL.revokeObjectURL(s.rxUrl);
      s.rxUrl = await prescriptionUrl(v);
      s.rxBusy = false; draw();
    }));
    on(root, '#read', 'click', readAloud);
  }

  async function readAloud() {
    if (s.reading) { voice.stopSpeaking(); s.reading = false; return draw(); }
    s.reading = true; draw();
    try {
      const text = s.tab === 'transcript'
        ? (v.transcript || []).map((l) => l.text).join(' ')
        : s.tab === 'prescription'
          ? (v.rxText || L(lang, 'No prescription yet.', 'अभी कोई पर्ची नहीं।'))
        : summaryRows().map(([k, val]) => `${k}: ${val}.`).join(' ');
      const spoken = lang === 'en' ? text : await translateText(text, lang);
      await voice.speak(spoken, lang);
    } catch (err) { toast(explain(err)); }
    s.reading = false; draw();
  }

  if (v.hasRx) prescriptionUrl(v).then((u) => { s.rxUrl = u; if (s.tab === 'prescription') draw(); });
  if (v.hasAudio) loadAudio(v.id).then(async (blob) => {
    if (!blob) return;
    // Older example recordings were MP3 clips glued together, which report the first clip's length.
    // Rebuild them once as one WAV with the true length.
    if (/mpeg|mp3/.test(blob.type)) {
      try {
        const { blob: wav, seconds } = await joinClips([await blob.arrayBuffer()], 0);
        await saveAudio(v.id, wav);
        store.updateVisit(v.id, { duration: Math.round(seconds) });
        v.duration = Math.round(seconds);
        blob = wav;
      } catch { /* play it as it is */ }
    }
    s.audioUrl = URL.createObjectURL(blob);
    if (s.tab === 'audio') draw();
  });
  draw();
  return () => { alive = false; if (unmount) unmount(); voice.stopSpeaking(); if (s.audioUrl) URL.revokeObjectURL(s.audioUrl); if (s.rxUrl) URL.revokeObjectURL(s.rxUrl); $('#overlay').innerHTML = ''; };
}
