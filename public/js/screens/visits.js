// Visits: every visit, newest first; each opens its summary, transcript and recording.
// Any of it can be read aloud or translated into the person's language.
import { restartSample } from '../sample.js';
import { render, esc, $, $$, on, toast, explain, SPEAKER_SVG, scriptRow, sampleBanner, SAMPLE_NOTE } from '../ui.js';
import { store, loadAudio } from '../store.js';
import { voice, PLAYBACK_RATE } from '../voice.js';
import { api } from '../api.js';
import { formatDate, formatTime, t, LANGS, translateText } from '../i18n.js';
import { doseTime } from '../schedule.js';

const L = (lang, en, hi) => (lang === 'hi' ? hi : en);

export function visits() {
  const lang = store.profile.lang || 'hi';
  const list = store.visits;
  const [latest, ...rest] = list;
  render(`
    <h1>${L(lang, 'Your visits', 'आपकी मुलाक़ातें')}</h1>
    ${scriptRow()}
    ${!list.length ? `<div class="card stack"><p>${L(lang, 'No visits yet. Record your next doctor visit and it will appear here.', 'अभी कोई मुलाक़ात नहीं। अगली बार डॉक्टर के पास रिकॉर्ड करें, वो यहाँ दिखेगी।')}</p><a class="btn primary" href="#/record">${L(lang, 'Record a visit', 'रिकॉर्ड करें')}</a></div>` : ''}
    ${latest ? `<a class="card teal stack" href="#/visit/${esc(latest.id)}" style="text-decoration:none">
      <p class="eyebrow">${L(lang, 'Latest', 'सबसे नई')} · ${esc(formatDate(latest.date, lang))}${latest.confirmed ? '' : ' · ' + L(lang, 'not checked yet', 'अभी जाँचा नहीं')}</p>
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
  const s = { tab: 'summary', translated: false, busy: false, cache: {}, reading: false, audioUrl: null };

  function summaryRows() {
    const pl = v.plan;
    if (!pl) return [];
    const rows = [];
    if (pl.complaint) rows.push(['Came in with', pl.complaint + (pl.duration ? ` (${pl.duration})` : '')]);
    if (pl.diagnosis) rows.push(['Doctor said', pl.diagnosis + (pl.advice ? '. ' + pl.advice : '')]);
    else if (pl.advice) rows.push(['Doctor said', pl.advice]);
    (pl.medicines || []).forEach((m) => rows.push(['Medicine', `${m.name}${m.dose ? ' ' + m.dose : ''} · ${(m.meals || []).map((meal) => `${meal} (${formatTime(doseTime(meal, m.food, p.meals), 'en')})`).join(', ')}${m.askDoctor ? ' · ask the doctor about the dose' : ''}`]));
    (pl.tests || []).forEach((x) => rows.push(['Test', `${x.name}${x.by ? ', by ' + formatDate(x.by, 'en') : ''}`]));
    if (pl.follow_up) rows.push(['Next visit', formatDate(pl.follow_up, 'en', { weekday: 'long', day: 'numeric', month: 'long' })]);
    return rows;
  }

  async function translated(text) {
    if (!s.translated || lang === 'en') return text;
    if (s.cache[text]) return s.cache[text];
    const out = await translateText(text, lang);
    s.cache[text] = out;
    return out;
  }

  async function draw() {
    const rows = summaryRows();
    let body = '';
    if (s.tab === 'summary') {
      const shown = await Promise.all(rows.map(async ([k, val]) => [await translated(k), await translated(val)]));
      body = rows.length ? `<div class="card" lang="${s.translated ? lang : 'en'}">${shown.map(([k, val]) => `<div class="list-row" style="display:block"><p class="eyebrow">${esc(k)}</p><p>${esc(val)}</p></div>`).join('')}</div>`
        : `<p class="card">${L(lang, 'No summary yet.', 'अभी सारांश नहीं है।')} <a href="#/confirm/${esc(v.id)}">${L(lang, 'Make one', 'बनाएँ')}</a></p>`;
    } else if (s.tab === 'transcript') {
      const lines = await Promise.all((v.transcript || []).map(async (l) => ({ ...l, text: await translated(l.text) })));
      const whoLabel = (w) => (w === 'doctor' ? L(lang, 'Doctor', 'डॉक्टर') : w === 'patient' ? L(lang, 'You', 'आप') : '');
      body = `<div class="card stack">${lines.length ? lines.map((l) => `<div class="transcript-line"><p class="eyebrow">${esc(l.at)}${l.who ? ' · ' + esc(whoLabel(l.who)) : ''}</p><p>${esc(l.text)}</p></div>`).join('') : L(lang, 'No transcript saved.', 'कोई बातचीत सेव नहीं है।')}</div>`;
    } else {
      body = s.audioUrl
        ? `<div class="card teal stack center"><p>${L(lang, 'Full recording', 'पूरी रिकॉर्डिंग')}</p>${v.sample ? `<p class="sample-note dark">${L(lang, 'Sample recording · the doctor’s and your voices are machine-generated, so there may be mistakes. For demo purposes only.', 'सैंपल रिकॉर्डिंग · डॉक्टर और आपकी आवाज़ें मशीन से बनाई गई हैं, इसलिए गलतियाँ हो सकती हैं। सिर्फ़ डेमो के लिए।')}</p>` : ''}<audio controls src="${s.audioUrl}" style="width:100%" data-rate></audio></div>`
        : `<p class="card">${v.sample ? L(lang, 'The sample visit has no recording.', 'नमूना मुलाक़ात की रिकॉर्डिंग नहीं है।') : L(lang, 'No recording saved on this phone.', 'इस फ़ोन पर रिकॉर्डिंग सेव नहीं है।')}</p>`;
    }
    const tabs = [['summary', L(lang, 'Summary', 'सारांश')], ['transcript', L(lang, 'Transcript', 'पूरी बात')], ['audio', L(lang, 'Audio', 'ऑडियो')]];
    render(`
      <a href="#/visits" class="link" style="align-self:flex-start">← ${L(lang, 'Visits', 'मुलाक़ातें')}</a>
      <div><p class="eyebrow">${esc(formatDate(v.date, lang, { weekday: 'long', day: 'numeric', month: 'long' }))}</p>
      <h1 style="font-size:23px">${esc((v.plan && v.plan.complaint) || L(lang, 'Doctor visit', 'डॉक्टर से मुलाक़ात'))}</h1></div>
      ${scriptRow()}
      ${v.sample ? sampleBanner(L(lang, 'SAMPLE DATA', 'सैंपल डेटा'), L(lang, SAMPLE_NOTE, 'आवाज़ें और अनुवाद मशीन से बनाए गए हैं, इसलिए इनमें गलतियाँ हो सकती हैं। यह सिर्फ़ डेमो के लिए है।'), L(lang, 'Restart sample', 'सैंपल फिर से शुरू करें')) : ''}
      <div class="tabs" role="tablist">${tabs.map(([k, label]) => `<button role="tab" data-tab="${k}" aria-selected="${s.tab === k}">${esc(label)}</button>`).join('')}</div>
      <div class="grid2">
        <button class="btn ghost" id="read">${SPEAKER_SVG} ${s.reading ? L(lang, 'Stop', 'रोकें') : L(lang, 'Read aloud', 'पढ़कर सुनाओ')}</button>
        ${lang !== 'en' ? `<button class="btn ghost" id="tr">${s.busy ? '…' : s.translated ? 'English' : esc(LANGS[lang].native)}</button>` : '<span></span>'}
      </div>
      ${body}
      ${!v.confirmed && v.plan ? `<a class="btn pink" href="#/confirm/${esc(v.id)}">${L(lang, 'Check this visit', 'इस मुलाक़ात को जाँचें')}</a>` : ''}`);
    const root = $('#screen');
    root.querySelectorAll('audio[data-rate]').forEach((a) => { a.preservesPitch = true; a.playbackRate = PLAYBACK_RATE; a.addEventListener('play', () => { a.playbackRate = PLAYBACK_RATE; }); });
    $$('[data-tab]', root).forEach((b) => b.addEventListener('click', () => { s.tab = b.dataset.tab; draw(); }));
    on(root, '#tr', 'click', async () => { s.busy = true; s.translated = !s.translated; await draw(); s.busy = false; draw(); });
    on(root, '#read', 'click', readAloud);
  }

  async function readAloud() {
    if (s.reading) { voice.stopSpeaking(); s.reading = false; return draw(); }
    s.reading = true; draw();
    try {
      const text = s.tab === 'transcript'
        ? (v.transcript || []).map((l) => l.text).join(' ')
        : summaryRows().map(([k, val]) => `${k}: ${val}.`).join(' ');
      const spoken = lang === 'en' ? text : await translateText(text, lang);
      await voice.speak(spoken, lang);
    } catch (err) { toast(explain(err)); }
    s.reading = false; draw();
  }

  const onRestart = (e) => {
    if (e.target.closest('[data-sample-restart]') && restartSample() === 'cleared') location.hash = '#/visits';
  };
  document.getElementById('screen').addEventListener('click', onRestart);
  if (v.hasAudio) loadAudio(v.id).then((blob) => { if (blob) { s.audioUrl = URL.createObjectURL(blob); if (s.tab === 'audio') draw(); } });
  draw();
  return () => { voice.stopSpeaking(); document.getElementById('screen').removeEventListener('click', onRestart); if (s.audioUrl) URL.revokeObjectURL(s.audioUrl); };
}
