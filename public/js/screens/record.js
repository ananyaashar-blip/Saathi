// Recording a doctor's visit: audio goes to Sarvam AI (or Wispr Flow) in 25-second chunks
// so the transcript appears live; when it stops, Sarvam AI turns the transcript into a plan.
// If transcription fails part-way, it switches to the browser's recogniser and keeps going.
import { render, esc, $, on, toast, explain, uid, BARS, scriptRow } from '../ui.js';
import { store, saveAudio } from '../store.js';
import { voice } from '../voice.js';
import { api } from '../api.js';
import { wavBase64, wavBlob } from '../audio.js';
import { tl, LANGS, langPill } from '../i18n.js';
import { todayIso } from '../schedule.js';
import { loadSample, addSampleVisit } from '../sample.js';

const L = (lang, en, hi) => (lang === 'hi' ? hi : en);
const CHUNK_SECONDS = 25; // at most; chunks end at a pause. Sarvam's REST limit is 30 seconds

export function record({ go }) {
  const p = store.profile;
  const lang = p.lang || 'hi';
  const s = { stage: 'ready', secs: 0, paused: false, lines: [], pending: 0, error: '' };
  let session = null, tick = null, meterTimer = null, browserRec = null, alive = true;
  let queue = Promise.resolve();
  let chunkIndex = 0;

  function draw() {
    if (!alive) return;
    const mm = String(Math.floor(s.secs / 60)).padStart(2, '0');
    const ss = String(s.secs % 60).padStart(2, '0');

    if (s.stage === 'ready') {
      render(`
        <a href="#/home" class="link" style="align-self:flex-start">← ${L(lang, 'Back', 'वापस')}</a>
        ${scriptRow()}
        <div class="grow center stack" style="justify-content:center">
          <h1>${L(lang, `Ready when you are, ${p.name} ji`, `जब आप तैयार हों, ${p.name} जी`)}</h1>
          <p class="sub">${L(lang, 'I’ll listen to your visit and write everything down, so you don’t have to remember it all.', 'मैं डॉक्टर की पूरी बात सुनकर लिख लूँगी, ताकि आपको सब याद न रखना पड़े।')}</p>
          <div class="card" style="text-align:left"><p>${L(lang, 'It’s kind to let the doctor know: “I’m recording so I don’t forget.”', 'डॉक्टर को बता देना अच्छा रहेगा: “मैं रिकॉर्ड कर रही हूँ ताकि भूल न जाऊँ।”')}</p></div>
          ${s.error ? `<p class="chip plum">${esc(s.error)}</p>` : ''}
        </div>
        <button class="btn pink big" id="start">${L(lang, 'Start recording', 'रिकॉर्डिंग शुरू करें')}</button>
        <button class="sample-try" id="demo" type="button"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 3l14 9-14 9V3z"/></svg>${L(lang, 'Or try a sample visit', 'या सैंपल मुलाक़ात से आज़माएँ')}</button>
        <p class="small" style="text-align:center;margin-top:-6px">${L(lang, 'Sample voices are machine-generated · for demo only', 'सैंपल आवाज़ें मशीन से बनी हैं · सिर्फ़ डेमो के लिए')}</p>`);
      const root = $('#screen');
      on(root, '#start', 'click', start);
      on(root, '#demo', 'click', useDemo);
      return;
    }

    if (s.stage === 'recording') {
      render(`
        <div class="row between">
          <div class="row">${s.paused ? '' : '<span class="rec-dot"></span>'}<h2>${s.paused ? L(lang, 'Paused', 'रुका हुआ') : L(lang, 'Recording', 'रिकॉर्ड हो रहा है')}</h2></div>
          <h2 id="clock" style="font-variant-numeric:tabular-nums">${mm}:${ss}</h2>
        </div>
        ${scriptRow(s.paused ? '' : langPill(lang))}
        <div class="meter" aria-hidden="true"><i id="meter"></i></div>
        <p class="eyebrow">${L(lang, 'What I’m hearing', 'मैं क्या सुन रही हूँ')} · ${esc(LANGS[lang].name)} + English</p>
        <div class="stack grow" id="lines" style="overflow-y:auto">
          ${s.lines.length ? s.lines.map((l) => `<div class="transcript-line"><p class="eyebrow">${esc(l.at)}</p><p>${esc(l.text)}</p></div>`).join('') : `<p class="small">${L(lang, `Words appear here after each pause, every 15 to 25 seconds.`, `हर ठहराव के बाद शब्द यहाँ दिखेंगे।`)}</p>`}
          ${s.pending ? `<div class="row small">${BARS} ${L(lang, 'Writing down…', 'लिख रही हूँ…')}</div>` : ''}
        </div>
        <div style="display:grid;grid-template-columns:1fr 2fr;gap:10px">
          <button class="btn ghost big" id="pause">${s.paused ? L(lang, 'Resume', 'फिर शुरू') : L(lang, 'Pause', 'रोकें')}</button>
          <button class="btn primary big" id="stop">${L(lang, 'I’m done', 'हो गया')}</button>
        </div>`);
      const root = $('#screen');
      on(root, '#pause', 'click', togglePause);
      on(root, '#stop', 'click', stop);
      const lines = $('#lines');
      if (lines) lines.scrollTop = lines.scrollHeight;
      return;
    }

    render(`<div class="grow center stack" style="justify-content:center">
      <div class="spinner"></div>
      <h1>${L(lang, 'Writing it all down for you…', 'सब कुछ लिख रही हूँ…')}</h1>
      <p class="sub">${L(lang, 'I’m sorting what the doctor said into medicines, tests and your next visit.', 'डॉक्टर की बात को दवाइयों, जाँच और अगली मुलाक़ात में बाँट रही हूँ।')}</p>
      ${s.error ? `<p class="chip plum">${esc(s.error)}</p><button class="btn ghost" id="retry">${L(lang, 'Try again', 'फिर कोशिश करें')}</button>` : ''}
    </div>`);
    on($('#screen'), '#retry', 'click', () => summarize());
  }

  async function start() {
    s.error = '';
    if (!voice.services.transcription && !(window.SpeechRecognition || window.webkitSpeechRecognition)) {
      s.error = L(lang, 'Sarvam AI key not set and this browser can’t listen. Add SARVAM_API_KEY to .env, use Chrome, or try the sample visit.', 'Sarvam AI की key नहीं है और ये ब्राउज़र सुन नहीं सकता। .env में SARVAM_API_KEY जोड़ें, Chrome इस्तेमाल करें, या नमूना मुलाक़ात चलाएँ।');
      return draw();
    }
    try { await voice.openMic(); } catch (err) { s.error = explain(err); return draw(); }
    await voice.speak(await tl('recordReady', lang), lang);
    s.stage = 'recording'; s.secs = 0; s.lines = []; chunkIndex = 0; elapsedSec = 0;
    draw();
    tick = setInterval(() => { if (!s.paused) { s.secs++; const el = $('#clock'); if (el) el.textContent = `${String(Math.floor(s.secs / 60)).padStart(2, '0')}:${String(s.secs % 60).padStart(2, '0')}`; } }, 1000);
    meterTimer = setInterval(() => { const m = $('#meter'); if (m) m.style.width = `${Math.round((s.paused ? 0 : voice.mic.level) * 100)}%`; }, 120);

    if (voice.services.transcription) {
      session = voice.mic.startSession({ chunkMs: CHUNK_SECONDS * 1000, onChunk: (pcm) => enqueue(pcm) });
    } else {
      startBrowserRecognition();
    }
  }

  let elapsedSec = 0;
  function stamp(seconds) {
    const t = Math.round(seconds);
    return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
  }

  function enqueue(pcm) {
    if (browserRec) return; // already switched to the browser's recogniser; audio is still kept
    const at = stamp(elapsedSec);
    elapsedSec += pcm.length / 16000;
    chunkIndex++;
    s.pending++; draw();
    queue = queue.then(async () => {
      try {
        const r = await api.transcribe(wavBase64(pcm), [lang, 'hi', 'en'].filter((v, i, a) => a.indexOf(v) === i), { userName: p.name });
        if (r.text) s.lines.push({ at, text: r.text });
      } catch (err) {
        s.lines.push({ at, text: `[${explain(err)}]`, failed: true });
        // Keep listening another way rather than losing the rest of the visit.
        if (!browserRec && voice.browserCanHear && err.code !== 'offline' && s.stage === 'recording') {
          voice.services.transcription = false;
          window.dispatchEvent(new Event('saathi-stt-switched'));
          toast(L(lang, 'Switched to your phone’s own speech recognition.', 'अब फ़ोन की अपनी आवाज़-पहचान से सुन रही हूँ।'));
          startBrowserRecognition();
        }
      } finally {
        s.pending--; draw();
      }
    });
  }

  // Fallback when there is no Wispr key: the browser's own recogniser, restarted as needed.
  function startBrowserRecognition() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    browserRec = new SR();
    browserRec.lang = LANGS[lang].bcp;
    browserRec.continuous = true;
    browserRec.interimResults = false;
    browserRec.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) s.lines.push({ at: `${String(Math.floor(s.secs / 60)).padStart(2, '0')}:${String(s.secs % 60).padStart(2, '0')}`, text: e.results[i][0].transcript.trim() });
      }
      draw();
    };
    browserRec.onend = () => { if (alive && s.stage === 'recording' && !s.paused) { try { browserRec.start(); } catch { /* already started */ } } };
    browserRec.start();
  }

  function togglePause() {
    s.paused = !s.paused;
    if (session) s.paused ? session.pause() : session.resume();
    if (browserRec) { try { s.paused ? browserRec.stop() : browserRec.start(); } catch { /* ignore */ } }
    draw();
  }

  async function stop() {
    clearInterval(tick); clearInterval(meterTimer);
    s.stage = 'processing'; draw();
    let allPcm = null;
    if (session) { allPcm = session.stop(); session = null; }
    if (browserRec) { const r = browserRec; browserRec = null; r.onend = null; r.stop(); }
    await queue;
    s.visitId = uid();
    if (allPcm && allPcm.length) saveAudio(s.visitId, wavBlob(allPcm));
    summarize();
  }

  async function summarize() {
    s.error = ''; draw();
    const transcript = s.lines.filter((l) => !l.failed).map((l) => `[${l.at}] ${l.text}`).join('\n');
    if (!transcript.trim()) {
      s.stage = 'ready';
      s.error = L(lang, 'I couldn’t hear any words in that recording. Shall we try again?', 'उस रिकॉर्डिंग में मुझे कोई शब्द सुनाई नहीं दिया। फिर से कोशिश करें?');
      return draw();
    }
    try {
      const plan = await api.summarize(transcript);
      saveDraft(s.lines, plan, Boolean(s.visitId));
    } catch (err) {
      s.error = explain(err);
      // Keep the transcript even if the summary failed, so nothing is lost.
      saveDraft(s.lines, null, true, false);
      draw();
    }
  }

  function saveDraft(lines, plan, hasAudio, navigate = true) {
    const id = s.visitId || uid();
    s.visitId = id;
    store.addVisit({ id, date: todayIso(), transcript: lines, plan, confirmed: false, hasAudio, createdAt: new Date().toISOString() });
    if (navigate) go(`#/confirm/${id}`);
  }

  async function useDemo() {
    const sample = await loadSample(lang);
    const visit = await addSampleVisit(sample);
    if (store.profile) store.setProfile({ sample: true });
    toast(L(lang, 'Sample visit added.', 'सैंपल मुलाक़ात खुल गई।'));
    go(`#/confirm/${visit.id}`);
  }

  draw();
  return () => {
    alive = false;
    clearInterval(tick); clearInterval(meterTimer);
    if (session) session.stop();
    if (browserRec) { browserRec.onend = null; try { browserRec.stop(); } catch { /* ignore */ } }
  };
}
