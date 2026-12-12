// Saathi's ears and voice.
// Hearing: microphone -> 16 kHz WAV -> Sarvam AI (or Wispr Flow). There's no browser fallback:
// with no key (or no credits) the app says so.
// Speaking: Sarvam AI's Bulbul voices. If no Sarvam key, the browser's built-in voice.
import { Mic, wavBase64, durationSeconds } from './audio.js';
import { api } from './api.js';
import { LANGS } from './i18n.js';

// Everything Saathi plays (live voice, sample voices, recordings) runs this much faster.
export const PLAYBACK_RATE = 1.3;

// Length of one audio clip in seconds (0 if the browser can't tell).
function probe(src) {
  return new Promise((resolve) => {
    const a = new Audio();
    let over = false;
    const done = (v) => { if (over) return; over = true; resolve(Number.isFinite(v) && v > 0 ? v : 0); };
    a.preload = 'metadata';
    a.onloadedmetadata = () => done(a.duration);
    a.onerror = () => done(0);
    a.src = src;
    setTimeout(() => done(0), 1500);
  });
}

export class Voice {
  constructor() {
    this.mic = new Mic();
    this.services = { transcription: false, language: false };
    this.pace = 0.9;
    this.audio = new Audio();
    this.audio.preservesPitch = true;
    this.speaking = false;
    this.userName = '';
    this.dictionary = [];
  }

  setServices(s) { this.services = { ...this.services, ...s }; }

  // Browser speech recognition is switched off on purpose: the prototype listens with Sarvam only.
  get browserCanHear() { return false; }

  get canHear() {
    return this.services.transcription || this.browserCanHear;
  }

  async openMic() { await this.mic.open(); }

  stopSpeaking() {
    this.audio.pause();
    if (window.speechSynthesis) window.speechSynthesis.cancel();
    this.speaking = false;
    this.mic.muted = false;
  }

  /** Speak text in a language. Resolves when finished (or stopped). */
  async speak(text, lang = 'hi') {
    if (!text) return;
    this.stopSpeaking();
    this.speaking = true;
    this.mic.muted = true; // don't let Saathi hear itself
    try {
      if (this.services.language) {
        try {
          const r = await api.speak(text, lang, this.pace);
          const srcs = (r.audios || []).map((b64) => `data:${r.mime || 'audio/mpeg'};base64,${b64}`);
          if (!this.speaking) return;
          // Know how long the whole line lasts, so the words on screen can light up in step.
          const durs = await Promise.all(srcs.map(probe));
          this._say = { text, durs, done: 0, total: durs.reduce((a, b) => a + b, 0) };
          window.dispatchEvent(new Event('saathi-say'));
          for (let i = 0; i < srcs.length; i++) {
            if (!this.speaking) break;
            await this._play(srcs[i]);
            this._say.done += durs[i];
          }
          return;
        } catch { /* fall through to the browser voice */ }
      }
      await this._browserSpeak(text, lang);
    } finally {
      this.speaking = false;
      this._say = null;
      window.dispatchEvent(new Event('saathi-say'));
      // A short gap so the room echo of the last word isn't picked up.
      setTimeout(() => { if (!this.speaking) this.mic.muted = false; }, 120);
    }
  }

  /** What is being said now, and how far through it (0 to 1); null when quiet. */
  get sayText() { return this._say ? this._say.text : ''; }
  progress() {
    const s = this._say;
    if (!s) return null;
    if (s.browser) return Math.min(1, (performance.now() - s.start) / s.ms);
    if (!s.total) return 0;
    const cur = Number.isFinite(this.audio.currentTime) ? this.audio.currentTime : 0;
    return Math.min(1, (s.done + cur) / s.total);
  }

  /** Play a recorded clip (the sample data's voices). Resolves when it ends. */
  async playClip(url) {
    if (!url) return;
    this.stopSpeaking();
    this.speaking = true;
    this.mic.muted = true;
    try { await this._play(url); }
    finally {
      this.speaking = false;
      setTimeout(() => { if (!this.speaking) this.mic.muted = false; }, 120);
    }
  }

  _play(src) {
    return new Promise((resolve) => {
      this.audio.src = src;
      this.audio.playbackRate = PLAYBACK_RATE;   // a little quicker than recorded; pitch is kept
      this.audio.onended = resolve;
      this.audio.onerror = resolve;
      this.audio.play().catch(resolve);
    });
  }

  _browserSpeak(text, lang) {
    return new Promise((resolve) => {
      if (!window.speechSynthesis) return resolve();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = (LANGS[lang] || LANGS.hi).bcp;
      u.rate = Math.max(0.6, this.pace) * PLAYBACK_RATE;
      const voice = window.speechSynthesis.getVoices().find((v) => v.lang && v.lang.toLowerCase().startsWith(u.lang.slice(0, 2).toLowerCase()));
      if (voice) u.voice = voice;
      u.onend = resolve;
      u.onerror = resolve;
      this._say = { text, browser: true, start: performance.now(), ms: Math.max(800, text.length * 55) };
      window.dispatchEvent(new Event('saathi-say'));
      window.speechSynthesis.speak(u);
      // Some browsers never fire onend; don't hang the conversation.
      setTimeout(resolve, Math.min(20000, 1500 + text.length * 90));
    });
  }

  /**
   * Listen for one answer and transcribe it.
   * Resolves { text, language, seconds } — text is '' if nothing usable was heard,
   * or null if nobody spoke at all.
   */
  async hear({ lang, languages, signal, onState, startTimeoutMs, silenceMs, maxMs } = {}) {
    if (this.services.transcription) {
      await this.openMic();
      const pcm = await this.mic.listenOnce({ signal, onState, startTimeoutMs, silenceMs, maxMs });
      if (!pcm || durationSeconds(pcm) < 0.35) return null;
      onState && onState('thinking');
      let r;
      try {
        r = await api.transcribe(wavBase64(pcm), languages || (lang ? [lang] : undefined), {
          dictionary: this.dictionary, userName: this.userName || undefined
        });
      } catch (err) {
        // Key missing or out of credits: stop listening and say why.
        if (err.code === 'key_not_set' || err.status === 402 || /credit/i.test(err.message || '')) {
          this.services.transcription = false;
          err.code = 'key_unavailable';
          window.dispatchEvent(new Event('saathi-key-unavailable'));
        }
        throw err;
      }
      return { text: (r.text || '').trim(), language: r.language || lang, seconds: durationSeconds(pcm) };
    }
    return this._browserHear({ lang, signal, onState });
  }

  _browserHear({ lang = 'hi', signal, onState }) {
    const SR = null;
    if (!SR) {
      const e = new Error('Live listening needs a Sarvam key, which isn’t available here. Add SARVAM_API_KEY to the .env file and restart.');
      e.code = 'key_unavailable';
      return Promise.reject(e);
    }
    return new Promise((resolve) => {
      const rec = new SR();
      rec.lang = (LANGS[lang] || LANGS.hi).bcp;
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      let done = false;
      const finish = (v) => { if (!done) { done = true; onState && onState('done'); resolve(v); } };
      rec.onresult = (e) => finish({ text: e.results[0][0].transcript.trim(), language: lang, seconds: 0 });
      rec.onspeechstart = () => onState && onState('speaking');
      rec.onerror = () => finish(null);
      rec.onend = () => finish(null);
      if (signal) signal.addEventListener('abort', () => { rec.abort(); finish(null); });
      onState && onState('waiting');
      rec.start();
    });
  }
}

export const voice = new Voice();
