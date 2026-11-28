// Small helpers shared by every screen.

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

// Escape text before putting it into HTML.
export function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function render(html) {
  const el = $('#screen');
  el.innerHTML = html;
  el.scrollTop = 0;
  return el;
}

export function on(root, selector, event, fn) {
  $$(selector, root).forEach((el) => el.addEventListener(event, fn));
}

let toastTimer;
export function toast(msg, ms = 3500) {
  const el = $('#toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, ms);
}

export const MIC_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v3"/></svg>';
export const SPEAKER_SVG = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7"/></svg>';
export const CHECK_SVG = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5L20 7"/></svg>';

export function bigMic(id = 'mic', label = 'Tap to talk') {
  return `<div class="mic-wrap" id="${id}-wrap">
    <div class="ring"></div><div class="ring"></div><div class="ring"></div><div class="glow"></div>
    <button class="mic" id="${id}" aria-label="${esc(label)}">${MIC_SVG}</button>
  </div>`;
}

export function miniMic(id = 'minimic', label = 'Answer by voice') {
  return `<div class="mini-wrap" id="${id}-wrap">
    <div class="ring"></div><div class="ring"></div>
    <button class="mic sm" id="${id}" aria-label="${esc(label)}">${MIC_SVG}</button>
  </div>`;
}

export function setListening(id, on) {
  const wrap = $(`#${id}-wrap`);
  if (wrap) wrap.classList.toggle('listening', Boolean(on));
}

export const BARS = '<div class="bars" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>';

// Friendly text for an API error.
export function explain(err) {
  if (!err) return 'Something went wrong.';
  if (err.code === 'key_not_set') return `${err.service} key not set. Add ${err.envVar} to your .env file and restart.`;
  if (err.code === 'offline') return 'No internet right now. I’ll keep your recording safe.';
  if (err.code === 'no_stt' || err.code === 'switched_to_browser') return err.message;
  if (err.name === 'NotAllowedError') return 'Please allow the microphone so I can hear you.';
  return err.message || 'Something went wrong.';
}

export function uid() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

// A sheet listing all 23 languages, each in its own script. Calls back with the chosen code.
export function pickLanguage(onPick, current) {
  import('./i18n.js').then(({ LANGS }) => {
    const box = document.getElementById('overlay');
    box.innerHTML = `<div class="sheet-bg" id="langbg"><div class="sheet" role="dialog" aria-label="Choose your language">
      <p class="eyebrow">Choose your language</p>
      <div class="lang-grid">${Object.entries(LANGS).map(([code, l]) => `
        <button class="lang-opt${code === current ? ' on' : ''}" data-code="${code}" lang="${code}" data-keep>
          <b dir="auto">${esc(l.native)}</b><span>${esc(l.name)}</span></button>`).join('')}</div>
      <button class="link" id="langclose" data-keep>Close</button></div></div>`;
    const close = () => { box.innerHTML = ''; };
    box.querySelector('#langclose').onclick = close;
    box.querySelector('#langbg').onclick = (e) => { if (e.target.id === 'langbg') close(); };
    box.querySelectorAll('[data-code]').forEach((b) => { b.onclick = () => { close(); onPick(b.dataset.code); }; });
  });
}
