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
  if (err.code === 'key_unavailable') return 'Live listening needs a Sarvam key, which isn’t available here. Tap “Try with sample data” to see the full flow.';
  if (err.name === 'NotAllowedError') return 'Please allow the microphone so I can hear you.';
  return err.message || 'Something went wrong.';
}

export function uid() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

// A sheet listing all 23 languages, each in its own script. Calls back with the chosen code.
export const SAMPLE_NOTE = 'The voices and translations are machine-generated, so there may be mistakes. For demo purposes only.';

// A sheet listing all 23 languages, each in its own script. Calls back with the chosen code.
// opts.sample: the "Try with sample data" version, with its note.
export function pickLanguage(onPick, current, opts = {}) {
  import('./i18n.js').then(({ LANGS }) => {
    const box = document.getElementById('overlay');
    const title = opts.sample ? 'Try with sample data' : 'Choose your language';
    const lead = opts.sample
      ? 'Pick a language. Saathi will play through setup with a sample person, then fill in a sample doctor visit, medicines and reminders.'
      : (opts.lead || '');
    box.innerHTML = `<div class="sheet-bg" id="langbg"><div class="sheet" role="dialog" aria-label="${esc(title)}" style="text-align:left">
      <p class="eyebrow" data-keep>${esc(title)}</p>
      ${lead ? `<p class="small" style="color:#fff" data-keep>${esc(lead)}</p>` : ''}
      ${opts.sample ? `<p class="sample-note dark" data-keep>${esc(SAMPLE_NOTE)}</p>` : ''}
      <div class="lang-grid">${Object.entries(LANGS).map(([code, l]) => `
        <button class="lang-opt${code === current ? ' on' : ''}" data-code="${code}" lang="${code}" data-keep>
          <b dir="auto">${esc(l.native)}</b><span>${esc(l.name)}</span></button>`).join('')}</div>
      ${opts.skipLabel ? `<button class="btn ghost" id="langskip" data-keep style="border-color:rgba(255,255,255,.55);color:#fff;background:transparent">${esc(opts.skipLabel)}</button>` : ''}
      <button class="link" id="langclose" data-keep style="align-self:center">Close</button></div></div>`;
    const close = () => { box.innerHTML = ''; };
    box.querySelector('#langclose').onclick = close;
    if (opts.skipLabel) box.querySelector('#langskip').onclick = () => { close(); (opts.onSkip || (() => {}))(); };
    box.querySelector('#langbg').onclick = (e) => { if (e.target.id === 'langbg') close(); };
    box.querySelectorAll('[data-code]').forEach((b) => { b.onclick = () => { close(); onPick(b.dataset.code); }; });
  });
}

// The pink "sample data" banner, with a restart button.
export function sampleBanner(title, note, restartLabel) {
  return `<div class="sample-banner" role="note">
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v5"/><path d="M12 16.5v.01"/></svg>
    <div class="grow"><p><b>${esc(title)}</b> · ${esc(note)}</p>
    <button class="sample-restart" type="button" data-sample-restart><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/></svg>${esc(restartLabel)}</button></div>
  </div>`;
}

// ---- Pill icons ---------------------------------------------------------------------
// Each medicine gets a small tablet drawn to its real shape and proportion.
// Known medicines use their usual look; others are guessed from what was said
// ("small", "round", "pink"…) and otherwise get a steady shape/colour from their name.
const PILL_LOOKS = {
  metformin: { shape: 'oblong', color: 'blue' },
  glimepiride: { shape: 'oval', color: 'pink' },
  amlodipine: { shape: 'round', color: 'yellow' }
};
const PILL_COLORS = {
  blue: ['#D7EEF5', '#5F9FB4', '#8CBFD0', '#F3FAFC'],
  pink: ['#F9C8EE', '#C97BBB', '#E3A4D8', '#FDEDF9'],
  yellow: ['#FFEDB8', '#C9A13F', '#E2C676', '#FFF8E1'],
  white: ['#FFFFFF', '#9FB2BC', '#C3CFD6', '#F1F5F7'],
  peach: ['#FFD9C7', '#CC8B6E', '#E8B39B', '#FFF0E8'],
  green: ['#D5EDDC', '#5E9C72', '#8DC09D', '#F0F8F2']
};
export function pillLook(med = {}) {
  const name = String(med.name || '').toLowerCase();
  const known = Object.keys(PILL_LOOKS).find((k) => name.includes(k));
  if (known) return PILL_LOOKS[known];
  const said = `${med.amount || ''} ${med.purpose || ''} ${med.look || ''}`.toLowerCase();
  const color = /pink|गुलाबी/.test(said) ? 'pink' : /yellow|पीली|पीला/.test(said) ? 'yellow' : /white|सफ़ेद|सफेद/.test(said) ? 'white'
    : /blue|नीली|नीला/.test(said) ? 'blue' : /orange|peach|नारंगी/.test(said) ? 'peach' : /green|हरी|हरा/.test(said) ? 'green' : null;
  const shape = /round|गोल/.test(said) ? 'round' : /capsule|कैप्सूल/.test(said) ? 'capsule' : /small|छोटी|छोटा/.test(said) ? 'oval' : null;
  let h = 0; for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return { shape: shape || ['oblong', 'round', 'oval', 'capsule'][h % 4], color: color || Object.keys(PILL_COLORS)[h % 6] };
}
export function pillIcon(med, { box = 40, scale = 1.8, bg = '#F1F6F8' } = {}) {
  const { shape, color } = pillLook(med);
  const [fill, stroke, score, shine] = PILL_COLORS[color] || PILL_COLORS.white;
  let vb, w, body;
  if (shape === 'round') {
    vb = '0 0 9 9'; w = 9;
    body = `<circle cx="4.5" cy="4.5" r="3.5" fill="${fill}" stroke="${stroke}" stroke-width=".5"/><path d="M2.2 4.5h4.6" stroke="${score}" stroke-width=".45" stroke-linecap="round"/><path d="M2.6 3.2c.4-.6 1-1 1.7-1.1" stroke="${shine}" stroke-width=".5" stroke-linecap="round" fill="none"/>`;
  } else if (shape === 'oval') {
    vb = '0 0 11 7.5'; w = 11;
    body = `<ellipse cx="5.5" cy="3.75" rx="4.5" ry="2.75" fill="${fill}" stroke="${stroke}" stroke-width=".5"/><path d="M2.6 2.9c.6-.7 1.4-1 2.3-1.1" stroke="${shine}" stroke-width=".55" stroke-linecap="round" fill="none"/>`;
  } else if (shape === 'capsule') {
    vb = '0 0 19 9'; w = 19;
    body = `<path d="M5 1.5h4.5v6H5a3 3 0 0 1 0-6z" fill="${fill}" stroke="${stroke}" stroke-width=".55"/><path d="M9.5 1.5H14a3 3 0 0 1 0 6H9.5z" fill="#FFFFFF" stroke="${stroke}" stroke-width=".55"/>`;
  } else {
    vb = '0 0 19 10'; w = 19;
    body = `<rect x="1" y="1" width="17" height="8" rx="4" fill="${fill}" stroke="${stroke}" stroke-width=".6"/><path d="M9.5 2.3v5.4" stroke="${score}" stroke-width=".55" stroke-linecap="round"/><path d="M3.2 3.4c.8-.8 2-1.2 3.4-1.2" stroke="${shine}" stroke-width=".7" stroke-linecap="round" fill="none"/>`;
  }
  const [, , vw, vh] = vb.split(' ').map(Number);
  return `<span class="pill-box" style="width:${box}px;height:${box}px;background:${bg}" aria-hidden="true"><svg width="${(vw * scale).toFixed(1)}" height="${(vh * scale).toFixed(1)}" viewBox="${vb}">${body}</svg></span>`;
}

// ---- Script toggle row ----------------------------------------------------------------
// Sits just below each screen's header. `left` is what shares the row (a label, buttons).
export function scriptRow(left = '', right = '') {
  return `<div class="script-row">${left}<span class="grow"></span>${right}<button class="script-toggle" type="button" data-script-toggle data-keep hidden aria-pressed="false"><span data-native>अ</span><span data-latin>Aa</span></button></div>`;
}
