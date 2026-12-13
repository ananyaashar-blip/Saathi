// Saathi app shell: routes between screens, checks which services have keys,
// and runs the reminder clock that rings when a dose is due.
import { $, $$, toast } from './ui.js';
import { api, onApiError } from './api.js';
import { store } from './store.js';
import { voice, DEFAULT_PACE } from './voice.js';
import { dueDose, nextDose, nowHHMM, addMinutes } from './schedule.js';
import { onboarding } from './screens/onboarding.js';
import { home } from './screens/home.js';
import { record } from './screens/record.js';
import { confirm } from './screens/confirm.js';
import { visits, visitDetail } from './screens/visits.js';
import { profile } from './screens/profile.js';
import { showReminder, isReminderOpen, prefetchReminder } from './screens/reminder.js';
import { startLocalizer, setLanguage, setEnabled } from './localize.js';
import { splash } from './screens/splash.js';
import { askSheet } from './ask.js';
import { startKaraoke } from './karaoke.js';
import { startScrollbar } from './scrollbar.js';
import { startWake } from './wake.js';

let services = { transcription: false, language: false };
let cleanup = null;
let currentRoute = '';

function go(hash) {
  if (location.hash === hash) route();
  else location.hash = hash;
}

function showBanner() {
  const missing = [];
  // No key, or the key has run out of credits: live listening, voices and summaries are off.
  if (!services.language || !services.transcription) missing.push('Live listening, Saathi’s voice and visit summaries are off. Add SARVAM_API_KEY to the .env file and restart.');
  const el = $('#banner');
  // Setup shows its own note when someone tries to talk, so the banner waits until after setup.
  const inSetup = !store.profile || ['welcome', 'setup', ''].includes(currentRoute) && !(store.profile && store.profile.name && currentRoute === '');
  el.hidden = missing.length === 0 || inSetup;
  el.innerHTML = missing.length ? `<b>Sarvam key not available.</b> ${missing.join(' ')}` : '';
}

function route() {
  if (cleanup) { try { cleanup(); } catch { /* ignore */ } cleanup = null; }
  $('#overlay').innerHTML = '';
  const hash = location.hash || '#/';
  const [, page, id] = hash.split('/');
  const hasProfile = Boolean(store.profile && store.profile.name);
  currentRoute = page || '';
  showBanner();

  // Keep Wispr's vocabulary in step with the medicines this person actually takes.
  voice.dictionary = store.visits.flatMap((v) => ((v.plan && v.plan.medicines) || []).map((m) => m.name));
  // 0.9 was the old default speed; anyone still on it gets the new, brisker default.
  if (store.profile) { voice.userName = store.profile.name || ''; voice.pace = store.profile.pace && store.profile.pace !== 0.9 ? store.profile.pace : DEFAULT_PACE; }

  const ctx = { go, services, id };
  let screen;
  // First launch shows the splash once per visit, until setup is done.
  let splashSeen = false;
  try { splashSeen = sessionStorage.getItem('saathi-splash') === '1'; } catch { /* private mode */ }
  if (!hasProfile && !splashSeen && page !== 'setup') {
    $('#nav').hidden = true;
    $('#banner').hidden = true;
    cleanup = splash({ onStart: () => { try { sessionStorage.setItem('saathi-splash', '1'); } catch { /* ignore */ } location.hash === '#/welcome' ? route() : go('#/welcome'); } });
    return;
  }
  if (!hasProfile || page === 'welcome' || page === '') screen = hasProfile && page === '' ? () => home(ctx) : () => onboarding(ctx);
  else if (page === 'setup') screen = () => onboarding({ ...ctx, startAt: 'setup' });
  else if (page === 'home') screen = () => home(ctx);
  else if (page === 'record') screen = () => record(ctx);
  else if (page === 'confirm') screen = () => confirm(ctx);
  else if (page === 'visits') screen = () => visits(ctx);
  else if (page === 'visit') screen = () => visitDetail(ctx);
  else if (page === 'profile') screen = () => profile(ctx);
  else screen = () => home(ctx);

  const tab = ['home', 'visits', 'profile'].includes(page) || (hasProfile && page === '') ? (page || 'home') : (page === 'visit' ? 'visits' : null);
  $('#nav').hidden = !tab || !hasProfile;
  if (store.profile && store.profile.lang) setLanguage(store.profile.lang);
  const hi = store.profile && store.profile.lang === 'hi';
  const navLabels = { home: hi ? 'होम' : 'Home', ask: hi ? 'मदद' : 'Helper', visits: hi ? 'मुलाक़ातें' : 'Visits', profile: hi ? 'प्रोफ़ाइल' : 'Profile' };
  $$('#nav [data-tab]').forEach((a) => {
    a.classList.toggle('active', a.dataset.tab === tab);
    a.querySelector('span').textContent = navLabels[a.dataset.tab];
  });
  cleanup = screen() || null;
}

// The reminder clock: checks every 20 seconds whether a dose is due.
function reminderClock() {
  setInterval(() => {
    if (!store.profile || isReminderOpen() || currentRoute === 'record' || currentRoute === 'welcome' || currentRoute === 'setup') return;
    // Fetch the next reminder's voice in the 15 minutes before it's due, so it speaks at once.
    const next = nextDose();
    if (next && next.time <= addMinutes(nowHHMM(), 15) && next.time >= nowHHMM()) prefetchReminder(next);
    const dose = dueDose();
    if (dose) showReminder(dose, { onDone: () => { if (currentRoute === 'home' || currentRoute === '') route(); } });
  }, 20000);
}

async function boot() {
  try {
    const h = await api.health();
    services = {
      transcription: Boolean(h.services && h.services.transcription.ready),
      language: Boolean(h.services && h.services.language.ready),
      sttName: (h.services && h.services.transcription.provider) || 'Browser'
    };
  } catch { /* server unreachable: everything shows "key not set" */ }
  voice.setServices(services);
  showBanner();
  startLocalizer($('#app'));
  setLanguage((store.profile && store.profile.lang) || 'hi');
  setEnabled(services.language);

  onApiError((err) => {
    if (err.code === 'key_not_set') {
      if (err.service === 'Sarvam AI') { services.language = false; services.transcription = false; setEnabled(false); }
      if (err.service === 'Wispr Flow') services.transcription = false;
      voice.setServices(services);
    }
    // voice.js may also switch listening to the browser after a failed transcription.
    services.transcription = voice.services.transcription && services.transcription;
    showBanner();
  });

  window.addEventListener('saathi-stt-switched', () => { services.transcription = false; showBanner(); });
  window.addEventListener('saathi-key-unavailable', () => { services.transcription = false; services.language = false; voice.setServices(services); setEnabled(false); showBanner(); });
  window.addEventListener('saathi-audio-blocked', () => toast('Tap the screen to hear Saathi.'));
  window.addEventListener('hashchange', route);
  $('#navask').addEventListener('click', () => askSheet());
  // "Hey Saathi" on a quiet screen (nothing open, nothing listening) opens the Helper with a hello.
  startWake({
    isIdle: () => ['home', 'visits', 'visit', 'profile'].includes(currentRoute) && !$('#overlay').innerHTML.trim() && !isReminderOpen(),
    onWake: () => askSheet({ greet: true })
  });
  startKaraoke();
  startScrollbar();
  if (!location.hash) location.hash = store.profile && store.profile.name ? '#/home' : '#/welcome';
  else route();
  reminderClock();
  // Load browser voices early (Chrome fills the list asynchronously).
  if (window.speechSynthesis) window.speechSynthesis.getVoices();
}

boot();
