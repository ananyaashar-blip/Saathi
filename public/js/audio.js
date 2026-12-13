// Microphone capture for Saathi.
// - listenOnce(): records one spoken answer and stops by itself after a pause (silence detection).
// - startSession(): records a whole doctor's visit, handing over a chunk every N seconds.
// Audio is kept as 16 kHz mono 16-bit PCM, which is what Wispr Flow expects (as WAV).

const TARGET_RATE = 16000;

export class Mic {
  constructor() {
    this.ctx = null;
    this.stream = null;
    this.level = 0;          // 0..1, for the on-screen meter
    this.muted = false;      // true while Saathi is speaking, so it doesn't hear itself
    this.noiseFloor = 0.01;
    this.listeners = new Set();
    // Barge-in: while Saathi speaks, the mic still watches for the person talking over it.
    this.ring = [];            // the last ~1.5 s of audio, so the first words of an interruption aren't lost
    this.onBarge = null;       // set by Voice while speaking; called once with the audio so far
    this._loudMs = 0;
    this.listening = 0;        // how many listenOnce() calls are running (the wake word waits for 0)
  }

  get ready() { return Boolean(this.ctx && this.stream); }

  async open() {
    if (this.ready) {
      if (this.ctx.state === 'suspended') await this.ctx.resume();
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('This browser cannot use the microphone. Try Chrome on Android or a computer.');
    }
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 }
    });
    const Ctx = window.AudioContext || window.webkitAudioContext;
    this.ctx = new Ctx();
    const src = this.ctx.createMediaStreamSource(this.stream);
    // ScriptProcessor is deprecated but works everywhere without serving a worklet file.
    const proc = this.ctx.createScriptProcessor(4096, 1, 1);
    const silent = this.ctx.createGain();
    silent.gain.value = 0;
    src.connect(proc);
    proc.connect(silent);
    silent.connect(this.ctx.destination);
    proc.onaudioprocess = (e) => this._frame(e.inputBuffer.getChannelData(0));
    this.proc = proc;
  }

  close() {
    if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
    if (this.ctx) this.ctx.close();
    this.ctx = null;
    this.stream = null;
  }

  _frame(input) {
    let sum = 0;
    for (let i = 0; i < input.length; i++) sum += input[i] * input[i];
    const rms = Math.sqrt(sum / input.length);
    this.level = Math.min(1, rms * 8);
    const pcm = downsample(input, this.ctx.sampleRate, TARGET_RATE);
    const frameMs = (input.length / this.ctx.sampleRate) * 1000;
    this.ring.push(pcm);
    if (this.ring.length * frameMs > 1500) this.ring.shift();
    if (this.muted) {
      // Saathi is talking. Echo cancellation removes most of its own voice from the mic, so a clearly
      // louder sound held for about a quarter of a second is the person speaking: stop and listen.
      if (this.onBarge) {
        const loud = rms > Math.max(0.045, this.noiseFloor * 4);
        this._loudMs = loud ? this._loudMs + frameMs : Math.max(0, this._loudMs - frameMs / 2);
        if (this._loudMs >= 250) {
          const fn = this.onBarge;
          this.onBarge = null; this._loudMs = 0;
          fn(this.ring.slice(-6));
        }
      }
      return;
    }
    this._loudMs = 0;
    for (const fn of this.listeners) fn(pcm, rms);
  }

  /**
   * Record one answer. Resolves with Int16Array PCM, or null if nobody spoke.
   * @param {object} o
   * @param {number} [o.startTimeoutMs] give up if no speech starts within this time
   * @param {number} [o.silenceMs] stop after this much quiet once speech has started
   * @param {number} [o.maxMs] hard limit
   * @param {AbortSignal} [o.signal] cancel listening
   * @param {(state:string)=>void} [o.onState] 'waiting' | 'speaking' | 'done'
   */
  listenOnce({ startTimeoutMs = 9000, silenceMs = 1500, maxMs = 20000, signal, onState, seed, onPause, onResume } = {}) {
    return new Promise((resolve) => {
      const chunks = [];
      const preroll = [];
      let started = false, quietFor = 0, elapsed = 0, finished = false, voicedMs = 0, paused = false;
      const frameMs = (4096 / this.ctx.sampleRate) * 1000;
      this.listening++;
      // They interrupted Saathi: their first words are already here, so we're mid-sentence from the start.
      if (seed && seed.length) { started = true; chunks.push(...seed); voicedMs = seed.length * frameMs; }

      const finish = (result) => {
        if (finished) return;
        finished = true;
        this.listening--;
        this.listeners.delete(onFrame);
        if (signal) signal.removeEventListener('abort', onAbort);
        onState && onState('done');
        resolve(result);
      };
      const onAbort = () => finish(null);

      const onFrame = (pcm, rms) => {
        elapsed += frameMs;
        // Track background noise so a noisy clinic doesn't count as speech.
        if (!started) this.noiseFloor = this.noiseFloor * 0.95 + rms * 0.05;
        const threshold = Math.max(0.018, this.noiseFloor * 2.6);
        const loud = rms > threshold;

        if (!started) {
          preroll.push(pcm);
          if (preroll.length > 4) preroll.shift();
          if (loud) {
            started = true;
            chunks.push(...preroll);
            onState && onState('speaking');
          } else if (elapsed > startTimeoutMs) {
            finish(null);
          }
          return;
        }
        chunks.push(pcm);
        if (loud) {
          voicedMs += frameMs;
          if (paused) { paused = false; onResume && onResume(); }
          quietFor = 0;
        } else {
          quietFor += frameMs;
        }
        // A short pause may just be thinking ("my lunch is at… one o'clock"): wait a little longer
        // when they've only said a word or two, and the normal time once they've said something.
        // (Soft word endings already count as quiet, so the real pause allowed is a little longer.)
        const needed = voicedMs < 1200 ? Math.max(silenceMs, 1800) : silenceMs;
        // Early in the pause, start understanding what was said, so the reply is quick.
        if (!paused && quietFor >= 500) { paused = true; onPause && onPause(concat(chunks)); }
        if (quietFor >= needed || elapsed >= maxMs) finish(concat(chunks));
      };

      if (signal) {
        if (signal.aborted) { this.listening--; return resolve(null); }
        signal.addEventListener('abort', onAbort);
      }
      onState && onState(started ? 'speaking' : 'waiting');
      this.listeners.add(onFrame);
    });
  }

  /**
   * Record continuously (a doctor's visit). Calls onChunk(Int16Array) every chunkMs,
   * and once more with the remainder when stopped. Returns a controller.
   */
  startSession({ chunkMs = 25000, minChunkMs = 12000, onChunk }) {
    const all = [];
    let current = [];
    let currentMs = 0;
    let quietMs = 0;
    let paused = false;
    const frameMs = (4096 / this.ctx.sampleRate) * 1000;
    const onFrame = (pcm, rms) => {
      if (paused) return;
      all.push(pcm);
      current.push(pcm);
      currentMs += frameMs;
      // Cut at a natural pause so a sentence isn't split between two chunks;
      // never let a chunk pass chunkMs (the speech-to-text limit).
      const quiet = rms < Math.max(0.018, this.noiseFloor * 2.6);
      quietMs = quiet ? quietMs + frameMs : 0;
      if ((currentMs >= minChunkMs && quietMs >= 350) || currentMs >= chunkMs) {
        const chunk = concat(current);
        current = [];
        currentMs = 0;
        onChunk && onChunk(chunk);
      }
    };
    this.listeners.add(onFrame);
    return {
      pause: () => { paused = true; },
      resume: () => { paused = false; },
      get paused() { return paused; },
      stop: () => {
        this.listeners.delete(onFrame);
        const rest = concat(current);
        if (rest.length > TARGET_RATE * 0.5) onChunk && onChunk(rest);
        return concat(all);
      }
    };
  }
}

function downsample(input, fromRate, toRate) {
  const ratio = fromRate / toRate;
  const outLen = Math.floor(input.length / ratio);
  const out = new Int16Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let s = 0;
    for (let j = start; j < end; j++) s += input[j];
    const v = s / Math.max(1, end - start);
    out[i] = Math.max(-1, Math.min(1, v)) * 0x7fff;
  }
  return out;
}

function concat(parts) {
  let len = 0;
  for (const p of parts) len += p.length;
  const out = new Int16Array(len);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

export function durationSeconds(pcm) {
  return pcm ? pcm.length / TARGET_RATE : 0;
}

// 16-bit PCM -> WAV file bytes.
export function toWav(pcm, rate = TARGET_RATE) {
  const buf = new ArrayBuffer(44 + pcm.length * 2);
  const v = new DataView(buf);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + pcm.length * 2, true); w(8, 'WAVE');
  w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  w(36, 'data'); v.setUint32(40, pcm.length * 2, true);
  new Int16Array(buf, 44).set(pcm);
  return new Uint8Array(buf);
}

export function toBase64(bytes) {
  let s = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) s += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
  return btoa(s);
}

export function wavBase64(pcm) {
  return toBase64(toWav(pcm));
}

export function wavBlob(pcm) {
  return new Blob([toWav(pcm)], { type: 'audio/wav' });
}

/**
 * Join several recorded clips (MP3 or any format the browser decodes) into one clean 16 kHz WAV,
 * with a short pause between them. Gluing MP3 files end to end keeps the first file's header,
 * so players report the first clip's length (13 s) for the whole thing; a WAV has the true length.
 * Resolves { blob, seconds }.
 */
export async function joinClips(arrayBuffers, gapSeconds = 0.35) {
  const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const decoder = new Offline(1, 1, TARGET_RATE);
  const decoded = [];
  for (const ab of arrayBuffers) decoded.push(await decoder.decodeAudioData(ab.slice(0)));
  const seconds = decoded.reduce((t, b) => t + b.duration, 0) + gapSeconds * Math.max(0, decoded.length - 1);
  const ctx = new Offline(1, Math.ceil(seconds * TARGET_RATE) + 1, TARGET_RATE);
  let at = 0;
  for (const b of decoded) {
    const src = ctx.createBufferSource();
    src.buffer = b;
    src.connect(ctx.destination);
    src.start(at);
    at += b.duration + gapSeconds;
  }
  const out = (await ctx.startRendering()).getChannelData(0);
  const pcm = new Int16Array(out.length);
  for (let i = 0; i < out.length; i++) pcm[i] = Math.max(-1, Math.min(1, out[i])) * 0x7fff;
  return { blob: wavBlob(pcm), seconds: pcm.length / TARGET_RATE };
}
