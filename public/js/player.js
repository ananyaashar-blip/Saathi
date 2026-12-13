// The visit recording player. Our own controls instead of the browser's: the browser's shows a
// cast button and hides speed in a menu. Here everything is one tap and large enough for a thumb:
// back 10 s, play/pause, forward 10 s, a scrubber with the real times, and a speed chip that steps
// through 1× → 1.25× → 1.5× → 0.75× (the pattern people know from voice notes and podcast apps).

const SPEEDS = [1, 1.25, 1.5, 0.75];
const PLAY = '<svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z" fill="currentColor"/></svg>';
const PAUSE = '<svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="5" width="4.2" height="14" rx="1.3" fill="currentColor"/><rect x="13.8" y="5" width="4.2" height="14" rx="1.3" fill="currentColor"/></svg>';
const skip = (dir) => `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${dir < 0
  ? '<path d="M4 12a8 8 0 1 0 2.4-5.7"/><path d="M4 4v4.5h4.5"/>'
  : '<path d="M20 12a8 8 0 1 1-2.4-5.7"/><path d="M20 4v4.5h-4.5"/>'}<text x="12" y="15.6" text-anchor="middle" font-size="7.5" font-weight="700" fill="currentColor" stroke="none" font-family="inherit">10</text></svg>`;

const clock = (sec) => {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
};
const speedLabel = (r) => `${String(r).replace(/^0\./, '0.')}×`;

export function playerHtml(L) {
  return `<div class="player" id="player">
    <audio preload="metadata" id="pl-audio"></audio>
    <div class="pl-track">
      <input type="range" id="pl-seek" min="0" max="1000" value="0" step="1" aria-label="${L('Position in the recording', 'रिकॉर्डिंग में जगह')}">
      <div class="pl-times"><span id="pl-now">0:00</span><span id="pl-total">0:00</span></div>
    </div>
    <div class="pl-row">
      <span class="pl-side"></span>
      <button class="pl-skip" id="pl-back" type="button" aria-label="${L('Back 10 seconds', '10 सेकंड पीछे')}">${skip(-1)}</button>
      <button class="pl-play" id="pl-play" type="button" aria-label="${L('Play', 'चलाएँ')}">${PLAY}</button>
      <button class="pl-skip" id="pl-fwd" type="button" aria-label="${L('Forward 10 seconds', '10 सेकंड आगे')}">${skip(1)}</button>
      <span class="pl-side"><button class="pl-speed" id="pl-speed" type="button" aria-label="${L('Playback speed', 'चलने की रफ़्तार')}" data-notr>1×</button></span>
    </div>
  </div>`;
}

/** Wire the player to a recording. `seconds` is the true length if known (MP3 headers can lie). */
export function mountPlayer(root, url, { seconds = 0, L, onPlay } = {}) {
  const el = (id) => root.querySelector(id);
  const a = el('#pl-audio'), seek = el('#pl-seek'), play = el('#pl-play');
  if (!a) return () => {};
  a.src = url;
  a.preservesPitch = true;
  let rate = 1, dragging = false;
  const total = () => (Number.isFinite(a.duration) && a.duration > 0 ? a.duration : seconds);
  const paint = () => {
    const t = total();
    el('#pl-total').textContent = clock(t);
    el('#pl-now').textContent = clock(a.currentTime);
    if (!dragging) seek.value = t ? Math.round((a.currentTime / t) * 1000) : 0;
    seek.style.setProperty('--p', `${seek.value / 10}%`);
    play.innerHTML = a.paused ? PLAY : PAUSE;
    play.setAttribute('aria-label', a.paused ? L('Play', 'चलाएँ') : L('Pause', 'रोकें'));
  };
  a.addEventListener('loadedmetadata', paint);
  a.addEventListener('durationchange', paint);
  a.addEventListener('timeupdate', paint);
  a.addEventListener('play', () => { a.playbackRate = rate; paint(); onPlay && onPlay(); });
  a.addEventListener('pause', paint);
  a.addEventListener('ended', () => { a.currentTime = 0; paint(); });
  play.addEventListener('click', () => { if (a.paused) a.play().catch(() => {}); else a.pause(); });
  el('#pl-back').addEventListener('click', () => { a.currentTime = Math.max(0, a.currentTime - 10); paint(); });
  el('#pl-fwd').addEventListener('click', () => { a.currentTime = Math.min(total(), a.currentTime + 10); paint(); });
  seek.addEventListener('input', () => {
    dragging = true;
    seek.style.setProperty('--p', `${seek.value / 10}%`);
    el('#pl-now').textContent = clock((seek.value / 1000) * total());
  });
  seek.addEventListener('change', () => { a.currentTime = (seek.value / 1000) * total(); dragging = false; paint(); });
  el('#pl-speed').addEventListener('click', (e) => {
    rate = SPEEDS[(SPEEDS.indexOf(rate) + 1) % SPEEDS.length];
    a.playbackRate = rate;
    e.currentTarget.textContent = speedLabel(rate);
    e.currentTarget.classList.toggle('on', rate !== 1);
  });
  paint();
  return () => { a.pause(); a.removeAttribute('src'); };
}
