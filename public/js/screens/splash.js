// First launch: "Your Healthcare companion", with "companion" rolling through all 22 Indian
// languages and English like an iOS date picker. Get started opens language setup.
import { render, $, on } from '../ui.js';

// "Companion" in every language Saathi speaks, each in its own script.
const WORDS = ['सहचरः', 'companion', 'साथी', 'সঙ্গী', 'सोबती', 'సహచరుడు', 'துணை', 'સાથી', 'ساتھی', 'ಸಂಗಾತಿ', 'ସାଥୀ', 'കൂട്ടാളി', 'ਸਾਥੀ',
  'সংগী', 'संगी', 'ᱜᱟᱛᱮ', 'ساتھی', 'साथी', 'ساٿي', 'सांगाती', 'साथी', 'ꯃꯔꯨꯞ', 'लोगो'];
const ROW = 52;      // px per word
const STEP = 1.3;    // seconds per word
const HOLD = 0.95;   // of which the word rests this long, then rolls up

// Each word rests, then eases up to the next; the list ends with the first words again, so it loops seamlessly.
function wheelKeyframes() {
  const total = WORDS.length * STEP;
  const pct = (t) => ((t / total) * 100).toFixed(3);
  const frames = [];
  for (let k = 0; k < WORDS.length; k++) {
    frames.push(`${pct(k * STEP)}%{transform:translateY(${-ROW * k}px);animation-timing-function:linear}`);
    frames.push(`${pct(k * STEP + HOLD)}%{transform:translateY(${-ROW * k}px);animation-timing-function:cubic-bezier(.34,0,.2,1)}`);
  }
  frames.push(`100%{transform:translateY(${-ROW * WORDS.length}px)}`);
  return { css: `@keyframes wheel{${frames.join('')}}`, total };
}

export function splash({ onStart }) {
  const { css, total } = wheelKeyframes();
  const list = WORDS.concat(WORDS.slice(0, 5));
  render(`
    <style>${css}</style>
    <div class="splash">
      <div class="blob b1" aria-hidden="true"></div><div class="blob b2" aria-hidden="true"></div><div class="blob b3" aria-hidden="true"></div>
      <div class="in mid">
        <p class="tag" data-keep>Your Healthcare</p>
        <div class="wheel" role="img" aria-label="Companion, in 22 Indian languages and English">
          <div class="wheel-list" aria-hidden="true" data-keep style="animation:wheel ${total}s infinite">${list.map((w) => `<div dir="auto">${w}</div>`).join('')}</div>
        </div>
      </div>
      <div class="in foot">
        <p data-keep>22 Indian languages and English</p>
        <button class="btn pink big" id="start" style="width:100%" data-keep>Get started</button>
      </div>
    </div>`);
  on($('#screen'), '#start', 'click', onStart);
  return null;
}
