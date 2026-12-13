// "Hey Saathi": while the app is open and nothing else is listening, short bursts of speech
// are checked for Saathi's name, and the Helper opens and says hello.
// Only short phrases (under ~3 s) are sent to be understood, at most one at a time, so a
// conversation in the room isn't transcribed. It runs only once the person has allowed the mic
// (it never asks for it by itself) and stops whenever the app is in the background.
import { voice } from './voice.js';
import { store } from './store.js';
import { durationSeconds } from './audio.js';
import { api } from './api.js';
import { wavBase64 } from './audio.js';

let names = null;   // every way "Saathi" is written, in all 23 languages
async function saathiNames() {
  if (names) return names;
  const set = new Set(['saathi', 'sathi', 'saathee', 'saati', 'sati', 'साथी', 'साथि', 'सारथी']);
  try {
    const { LOANWORDS } = await import('./loanwords.js');
    for (const table of Object.values(LOANWORDS)) {
      for (const [word, en] of Object.entries(table)) if (en === 'Hey Saathi') set.add(word.split(/\s+/).pop().toLowerCase());
    }
  } catch { /* the built-in spellings still work */ }
  names = [...set];
  return names;
}

export function heardSaathi(text, list = names || []) {
  const t = (text || '').toLowerCase().normalize('NFC');
  return list.some((n) => t.includes(n));
}

async function micAllowed() {
  if (voice.mic.ready) return true;
  try {
    const st = await navigator.permissions.query({ name: 'microphone' });
    return st.state === 'granted';
  } catch { return false; }
}

/** Start watching for "Hey Saathi". isIdle() says whether now is a good moment; onWake() opens the Helper. */
export function startWake({ isIdle, onWake }) {
  let on = false, checking = false, lastSent = 0;
  let burst = [], quietMs = 0, voicedMs = 0;
  const frameMs = () => (4096 / (voice.mic.ctx ? voice.mic.ctx.sampleRate : 48000)) * 1000;

  const onFrame = async (pcm, rms) => {
    if (!on || checking || voice.speaking || voice.mic.listening > 0 || !isIdle()) { burst = []; voicedMs = 0; return; }
    const loud = rms > Math.max(0.02, voice.mic.noiseFloor * 3);
    if (!burst.length && !loud) { voice.mic.noiseFloor = voice.mic.noiseFloor * 0.97 + rms * 0.03; return; }
    burst.push(pcm);
    if (loud) { voicedMs += frameMs(); quietMs = 0; } else quietMs += frameMs();
    if (burst.length * frameMs() > 3200) { burst = []; voicedMs = 0; return; }   // too long to be "Hey Saathi"
    if (quietMs < 450) return;
    const audio = concat(burst);
    const spoken = voicedMs;
    burst = []; voicedMs = 0; quietMs = 0;
    if (spoken < 300 || durationSeconds(audio) < 0.4 || Date.now() - lastSent < 1500) return;
    checking = true; lastSent = Date.now();
    try {
      const lang = (store.profile && store.profile.lang) || 'hi';
      const r = await api.transcribe(wavBase64(audio), [lang, 'en'], { dictionary: ['Saathi', 'Hey Saathi'] });
      if (on && isIdle() && heardSaathi(r.text, await saathiNames())) onWake();
    } catch { /* try again next time */ }
    checking = false;
  };

  async function update() {
    const p = store.profile;
    const want = Boolean(p && p.wakeWord && !p.setupIncomplete && voice.services.transcription
      && document.visibilityState === 'visible' && isIdle());
    if (want && !on) {
      if (!(await micAllowed())) return;
      try { await voice.openMic(); } catch { return; }
      saathiNames();
      on = true;
      voice.mic.listeners.add(onFrame);
    } else if (!want && on) {
      on = false;
      voice.mic.listeners.delete(onFrame);
      burst = [];
    }
  }
  document.addEventListener('visibilitychange', update);
  window.addEventListener('hashchange', () => setTimeout(update, 300));
  setInterval(update, 2000);
  update();
}

function concat(parts) {
  let len = 0;
  for (const p of parts) len += p.length;
  const out = new Int16Array(len);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
