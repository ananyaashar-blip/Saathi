// Photo of the prescription: pick or take it, read it with Sarvam's Document AI, fill in what
// the visit left unclear, and keep the photo on the phone with the visit. Used on Confirm and on a visit.
import { $, esc, toast, explain } from './ui.js';
import { store, saveAudio, loadAudio } from './store.js';
import { voice } from './voice.js';
import { api } from './api.js';

const L = (lang, en, hi) => (lang === 'hi' ? hi : en);
export const UPLOAD_SVG = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h7"/><circle cx="8.5" cy="10.5" r="1.5"/><path d="M21 17l-5-5-9 9"/><path d="M18 9V2M15 5l3-3 3 3"/></svg>';
export const CAMERA_SVG = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8a2 2 0 0 1 2-2h2l2-2h6l2 2h2a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><circle cx="12" cy="13" r="3.5"/></svg>';
export const GALLERY_SVG = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="M21 16l-5-5-9 9"/></svg>';

// Phone photos are large: scale to at most 1600 px on the long side as a JPEG before sending.
export async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    return { data: c.toDataURL('image/jpeg', 0.85).split(',')[1], mime: 'image/jpeg' };
  } finally { URL.revokeObjectURL(url); }
}
export const MEAL = { breakfast: ['breakfast', 'नाश्ते'], lunch: ['lunch', 'दोपहर के खाने'], dinner: ['dinner', 'रात के खाने'], bedtime: ['bedtime', 'सोने से पहले'] };


/** The sheet: Take a photo / Upload from gallery / Cancel. Calls back with the chosen file. */
export function prescriptionSheet(lang, onFile) {
  const box = $('#overlay');
  const close = () => { box.innerHTML = ''; };
  box.innerHTML = `<div class="sheet-bg" id="rxbg"><div class="sheet light" role="dialog" aria-label="${L(lang, 'Add the prescription', 'पर्ची जोड़ें')}">
    <h2>${L(lang, 'Add the prescription', 'पर्ची जोड़ें')}</h2>
    <p class="small">${L(lang, 'I’ll read the medicines and doses from the photo, then check them with you.', 'मैं फ़ोटो से दवाइयाँ और खुराक पढ़ूँगी, फिर आपके साथ देख लूँगी।')}</p>
    <button class="btn primary big" id="rxcamera" type="button">${CAMERA_SVG} ${L(lang, 'Take a photo', 'फ़ोटो लें')}</button>
    <button class="btn ghost big" id="rxgallery" type="button">${GALLERY_SVG} ${L(lang, 'Upload from gallery', 'गैलरी से चुनें')}</button>
    <button class="link" id="rxcancel" type="button">${L(lang, 'Cancel', 'रद्द करें')}</button>
    <input type="file" accept="image/*" capture="environment" id="rxcam" hidden>
    <input type="file" accept="image/*" id="rxpick" hidden></div></div>`;
  $('#rxbg', box).addEventListener('click', (e) => { if (e.target.id === 'rxbg') close(); });
  $('#rxcancel', box).addEventListener('click', close);
  for (const [btn, input] of [['#rxcamera', '#rxcam'], ['#rxgallery', '#rxpick']]) {
    const el = $(input, box);
    el.addEventListener('change', () => { const f = el.files && el.files[0]; close(); if (f) onFile(f); });
    $(btn, box).addEventListener('click', () => el.click());
  }
}

/** Read the photo into the visit: returns true if something was filled in. Keeps the photo too. */
export async function readPrescription(visit, file, lang) {
  if (!voice.services.language) { toast(explain({ code: 'key_unavailable' })); return false; }
  try {
    const { data, mime } = await shrink(file);
    const blob = await (await fetch(`data:${mime};base64,${data}`)).blob();
    await saveAudio(`rx-${visit.id}`, blob);
    const plan = visit.plan || {};
    const r = await api.prescription(data, mime, plan);
    if (!r.text) {
      store.updateVisit(visit.id, { hasRx: true });
      toast(L(lang, 'I couldn’t read any writing in that photo. Try again in good light.', 'फ़ोटो में कुछ पढ़ नहीं पाई। अच्छी रोशनी में फिर से लीजिए।'));
      return false;
    }
    const before = JSON.stringify(plan.medicines || []);
    store.updateVisit(visit.id, { plan: r.plan || plan, rxText: r.text, hasRx: true, rxAt: new Date().toISOString() });
    const changed = JSON.stringify((r.plan || plan).medicines || []) !== before;
    toast(changed ? L(lang, 'Filled in from the prescription. Please check.', 'पर्ची से भर दिया। एक बार देख लीजिए।') : L(lang, 'The prescription matches what I heard.', 'पर्ची वही कहती है जो मैंने सुना।'));
    return changed;
  } catch (err) { toast(explain(err)); return false; }
}

/** The saved photo for a visit, as a URL (or null). Revoke it when done. */
export async function prescriptionUrl(visit) {
  const blob = await loadAudio(`rx-${visit.id}`);
  return blob ? URL.createObjectURL(blob) : null;
}
