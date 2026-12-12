// While Saathi talks, the words it is saying light up on screen in step with the voice:
// said words go dark, a soft teal-to-pink glow sits on the current word, words still to come stay pale.
// Any element with data-say="<the text it shows>" takes part when that text is part of what's being said.
// It follows the real audio (voice.progress), so it stays in step even when the screen redraws.
import { voice } from './voice.js';

const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
let raf = 0;

function paint() {
  const p = voice.progress();
  const said = p === null ? '' : norm(voice.sayText);
  let busy = false;
  document.querySelectorAll('[data-say]').forEach((el) => {
    const mine = norm(el.dataset.say);
    const at = said && mine ? said.indexOf(mine) : -1;
    if (at < 0) {
      if (el.classList.contains('saying')) { el.classList.remove('saying'); el.style.backgroundPosition = ''; }
      return;
    }
    busy = true;
    const local = Math.max(0, Math.min(1, (p * said.length - at) / mine.length));
    el.classList.add('saying');
    el.style.backgroundPosition = `${((1 - local) * 100).toFixed(2)}% 0`;
  });
  raf = p !== null || busy ? requestAnimationFrame(paint) : 0;
}

export function startKaraoke() {
  window.addEventListener('saathi-say', () => { if (!raf) raf = requestAnimationFrame(paint); });
}
