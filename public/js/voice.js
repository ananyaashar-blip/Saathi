// Saathi's ears and voice.
// Hearing: microphone -> 16 kHz WAV -> Sarvam AI (or Wispr Flow). There's no browser fallback:
// with no key (or no credits) the app says so.
// Speaking: Sarvam AI's Bulbul voices. If no Sarvam key, the browser's built-in voice.
import { Mic, wavBase64, durationSeconds } from './audio.js';
import { api } from './api.js';
import { LANGS } from './i18n.js';

// Recordings play at their natural speed: Saathi talks faster by asking Bulbul for a quicker
// pace, so it sounds like a person speaking briskly, not a sped-up tape.
export const PLAYBACK_RATE = 1;
export const DEFAULT_PACE = 1.15;

// A tiny silent WAV, played on the first tap so phones (iOS Safari especially) let Saathi speak later.
const SILENCE = (() => {
  const n = 800, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
  const w = (o, str) => [...str].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 16000, true);
  v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
  let bin = ''; new Uint8Array(buf).forEach((x) => { bin += String.fromCharCode(x); });
  return `data:audio/wav;base64,${btoa(bin)}`;
})();

export class Voice {
  constructor() {
    this.mic = new Mic();
    this.services = { transcription: false, language: false };
    this.pace = DEFAULT_PACE;
    this.audio = new Audio();
    this.audio.preservesPitch = true;
    this.speaking = false;
    this.userName = '';
    this.dictionary = [];
    this.cache = new Map();      // text -> the voice's audio, fetched ahead so replies start sooner
    this._end = null;            // finishes the clip that is playing (used when stopped)
    const unlock = () => {
      if (this.unlocked) return;
      this.unlocked = true;
      if (this.speaking) return;
      this.audio.src = SILENCE;
      this.audio.play().then(() => this.audio.pause()).catch(() => { this.unlocked = false; });
    };
    document.addEventListener('pointerdown', unlock, { capture: true });
    document.addEventListener('keydown', unlock, { capture: true });
  }

  /** Fetch Saathi's voice for a line now, so it plays the moment it's needed. */
  prefetch(text, lang = 'hi') {
    if (text && this.services.language) this._fetch(text, lang).catch(() => {});
  }

  /** Voice audio that arrived with an answer: keep it, so speaking that text starts at once. */
  provide(text, lang, audios, mime) {
    if (!audios || !audios.length) return;
    this.cache.set(`${lang}|${this.pace}|${text}`, Promise.resolve(audios.map((b64) => `data:${mime || 'audio/mpeg'};base64,${b64}`)));
  }

  _fetch(text, lang) {
    const key = `${lang}|${this.pace}|${text}`;
    if (!this.cache.has(key)) {
      const p = api.speak(text, lang, this.pace)
        .then((r) => (r.audios || []).map((b64) => `data:${r.mime || 'audio/mpeg'};base64,${b64}`));
      p.catch(() => this.cache.delete(key));
      this.cache.set(key, p);
      if (this.cache.size > 40) this.cache.delete(this.cache.keys().next().value);
    }
    return this.cache.get(key);
  }

  setServices(s) { this.services = { ...this.services, ...s }; }

  // Browser speech recognition is switched off on purpose: the prototype listens with Sarvam only.
  get browserCanHear() { return false; }

  get canHear() {
    return this.services.transcription || this.browserCanHear;
  }

  async openMic() { await this.mic.open(); }

  /** They spoke over Saathi in the last few seconds, and nobody has listened to it yet. */
  get barged() { return Boolean(this._barge && Date.now() - this._barge.at < 3000); }

  // While Saathi talks, listen for the person talking over it: stop at once and hand their words on.
  _armBarge() {
    if (!this.mic.ready || this.bargeIn === false) return;
    this.mic.onBarge = (frames) => {
      this._barge = { frames, at: Date.now() };
      this.stopSpeaking();
      window.dispatchEvent(new Event('saathi-barge'));
    };
  }

  stopSpeaking() {
    this.mic.onBarge = null;
    this.audio.pause();
    if (this._end) { const end = this._end; this._end = null; end(); }
    if (window.speechSynthesis) window.speechSynthesis.cancel();
    this.speaking = false;
    this.mic.muted = false;
  }

  /** Speak text in a language. Resolves when finished (or stopped). */
  async speak(text, lang = 'hi') {
    if (!text) return;
    // They just interrupted: don't carry on with the next line, listen to them first.
    if (this.barged) return;
    this.stopSpeaking();
    this.speaking = true;
    this.mic.muted = true; // don't let Saathi hear itself
    this._armBarge();
    try {
      if (this.services.language) {
        try {
          const srcs = await this._fetch(text, lang);
          if (!this.speaking) return;
          this._say = { text, n: srcs.length, i: 0 };
          window.dispatchEvent(new Event('saathi-say'));
          for (let i = 0; i < srcs.length; i++) {
            if (!this.speaking) break;
            this._say.i = i;
            await this._play(srcs[i]);
          }
          return;
        } catch { /* fall through to the browser voice */ }
      }
      await this._browserSpeak(text, lang);
    } finally {
      this.mic.onBarge = null;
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
    const d = this.audio.duration;
    const part = Number.isFinite(d) && d > 0 ? Math.min(1, this.audio.currentTime / d) : 0;
    return Math.min(1, (s.i + part) / Math.max(1, s.n));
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
      let over = false;
      const done = () => { if (over) return; over = true; this._end = null; document.removeEventListener('pointerdown', retry, true); resolve(); };
      // The browser blocked sound (no tap yet): play it on the next tap instead of staying silent.
      const retry = () => { this.audio.play().catch(done); };
      this._end = done;
      this.audio.src = src;
      this.audio.playbackRate = PLAYBACK_RATE;
      this.audio.onended = done;
      this.audio.onerror = done;
      this.audio.play().catch((err) => {
        if (err && err.name === 'NotAllowedError') {
          window.dispatchEvent(new Event('saathi-audio-blocked'));
          document.addEventListener('pointerdown', retry, { capture: true, once: true });
          setTimeout(done, 15000);
        } else done();
      });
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
      const seed = this.barged ? this._barge.frames : null;
      this._barge = null;
      const send = (audio) => api.transcribe(wavBase64(audio), languages || (lang ? [lang] : undefined), {
        dictionary: this.dictionary, userName: this.userName || undefined
      });
      // Start understanding at the first pause; if they carry on talking, that guess is dropped.
      let early = null;
      const pcm = await this.mic.listenOnce({
        signal, onState, startTimeoutMs, silenceMs, maxMs, seed,
        onPause: (soFar) => { if (durationSeconds(soFar) >= 0.35) { early = send(soFar); early.catch(() => {}); } },
        onResume: () => { early = null; }
      });
      if (!pcm || durationSeconds(pcm) < 0.35) return null;
      onState && onState('thinking');
      let r;
      try {
        r = early ? await early.catch(() => send(pcm)) : await send(pcm);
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
