// Turns confirmed medicines + the person's meal times into today's doses.
import { store } from './store.js';

export const DEFAULT_MEALS = { breakfast: '08:00', lunch: '13:00', dinner: '20:30', sleep: '22:00' };

export function todayIso(d = new Date()) {
  const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return z.toISOString().slice(0, 10);
}

export function addMinutes(hhmm, mins) {
  const [h, m] = hhmm.split(':').map(Number);
  let t = h * 60 + m + mins;
  t = ((t % 1440) + 1440) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

export function nowHHMM(d = new Date()) {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function toMin(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function daysBetween(a, b) {
  return Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 86400000);
}

export function doseTime(meal, food, meals) {
  const m = { ...DEFAULT_MEALS, ...(meals || {}) };
  if (meal === 'bedtime') return addMinutes(m.sleep, -30);
  const base = m[meal] || DEFAULT_MEALS[meal] || '09:00';
  if (food === 'before') return addMinutes(base, -15);
  if (food === 'after') return addMinutes(base, 15);
  return base;
}

/** All doses for a date, sorted by time, with their logged status. */
export function dosesFor(date = todayIso()) {
  const profile = store.profile || {};
  const mealTimes = profile.meals || DEFAULT_MEALS;
  const log = store.dayLog(date);
  const doses = [];
  for (const v of store.visits) {
    if (!v.confirmed || !v.plan) continue;
    const since = daysBetween(v.date, date);
    if (since < 0) continue;
    (v.plan.medicines || []).forEach((med, i) => {
      // The visit is confirmed: every medicine on it shows on Home and reminds, even one whose dose is
      // still to be asked (the reminder then names no dose). Only a medicine still marked unclear is left out.
      if (med.unclear && !med.askDoctor) return;
      const days = Number(med.days) || 30;
      if (since >= days) return;
      // No meal was named ("once a day"): remind in the morning, which the person can change on the plan.
      const meals = med.meals && med.meals.length ? med.meals : ['breakfast'];
      meals.forEach((meal) => {
        const id = `${v.id}:${i}:${meal}`;
        const entry = log[id] || {};
        const time = doseTime(meal, med.food, mealTimes);
        let status = entry.status || 'due';
        // Past its 3-hour window today and never answered: count it as missed.
        if (status === 'due' && date === todayIso() && toMin(time) + 180 < toMin(nowHHMM())) status = 'missed';
        doses.push({
          id, visitId: v.id, med, meal,
          time,
          status,
          snoozes: entry.snoozes || 0,
          until: entry.until || null
        });
      });
    });
  }
  return doses.sort((a, b) => a.time.localeCompare(b.time));
}

/** The dose that should ring right now, if any. */
export function dueDose(date = todayIso(), now = nowHHMM()) {
  return dosesFor(date).find((d) => {
    if (d.status === 'taken' || d.status === 'missed') return false;
    if (d.status === 'snoozed') return d.until && d.until <= now;
    // Ring from its time until 3 hours later.
    return toMin(d.time) <= toMin(now) && toMin(d.time) + 180 >= toMin(now);
  }) || null;
}

/** The next dose still to take today. */
export function nextDose(date = todayIso()) {
  return dosesFor(date).find((d) => d.status !== 'taken' && d.status !== 'missed') || null;
}

/** Tests and follow-up visits still ahead. */
export function upcoming(date = todayIso()) {
  const items = [];
  for (const v of store.visits) {
    if (!v.confirmed || !v.plan) continue;
    (v.plan.tests || []).forEach((t) => { if (!t.by || t.by >= date) items.push({ kind: 'test', label: t.name, date: t.by }); });
    if (v.plan.follow_up && v.plan.follow_up >= date) items.push({ kind: 'visit', label: 'Next visit', date: v.plan.follow_up });
  }
  return items.sort((a, b) => String(a.date || '9999').localeCompare(String(b.date || '9999')));
}
