// Saathi's ears and voice.
// Hearing: microphone -> 16 kHz WAV -> Sarvam AI (or Wispr Flow). With no key, the browser’s own
// speech recognition is used where available (Chrome), so the app still works for a demo.
// Speaking: Sarvam AI's Bulbul voices. If no Sarvam key, the browser's built-in voice.
import { Mic, wavBase64, durationSeconds } from './audio.js';
import { api } from './api.js';
import { LANGS } from './i18n.js';

export class Voice {
  constructor() {
    this.mic = new Mic();
    this.services = { transcription: false, language: false };
    this.pace = 0.9;
    this.audio = new Audio();
    this.speaking = false;
    this.userName = '';
    this.dictionary = [];
  }

  setServices(s) { this.services = { ...this.services, ...s }; }

  get browserCanHear() {
    return Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
  }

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
          for (const b64 of r.audios || []) {
            if (!this.speaking) break;
            await this._play(`data:${r.mime || 'audio/mpeg'};base64,${b64}`);
          }
          return;
        } catch { /* fall through to the browser voice */ }
      }
      await this._browserSpeak(text, lang);
    } finally {
      this.speaking = false;
      // A short gap so the room echo of the last word isn't picked up.
      setTimeout(() => { if (!this.speaking) this.mic.muted = false; }, 250);
    }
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
      setTimeout(() => { if (!this.speaking) this.mic.muted = false; }, 250);
    }
  }

  _play(src) {
    return new Promise((resolve) => {
      this.audio.src = src;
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
      u.rate = Math.max(0.6, this.pace);
      const voice = window.speechSynthesis.getVoices().find((v) => v.lang && v.lang.toLowerCase().startsWith(u.lang.slice(0, 2).toLowerCase()));
      if (voice) u.voice = voice;
      u.onend = resolve;
      u.onerror = resolve;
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
        // Out of credits, key missing, service down: carry on with the browser's recogniser.
        if (this.browserCanHear && err.code !== 'offline') {
          this.services.transcription = false;
          err.code = 'switched_to_browser';
          err.message = 'I’ve switched to your phone’s own speech recognition. Please say that again.';
          window.dispatchEvent(new Event('saathi-stt-switched'));
        }
        throw err;
      }
      return { text: (r.text || '').trim(), language: r.language || lang, seconds: durationSeconds(pcm) };
    }
    return this._browserHear({ lang, signal, onState });
  }

  _browserHear({ lang = 'hi', signal, onState }) {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      const e = new Error('No speech recognition available. Add SARVAM_API_KEY to .env, or use Chrome.');
      e.code = 'no_stt';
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
