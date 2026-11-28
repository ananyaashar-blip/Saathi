// A sample visit, so the full flow can be shown without a real doctor (or without keys).
import { todayIso } from './schedule.js';

function plusDays(n) {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return todayIso(d);
}

export function demoVisit() {
  return {
    transcript: [
      { at: '00:12', text: 'Doctor: Namaste. How have you been feeling since last month?' },
      { at: '00:20', text: 'रात को चक्कर आते हैं, doctor. दो हफ़्ते से।' },
      { at: '01:05', text: 'Doctor: Sugar is still a bit high. Continue Metformin 500, after breakfast and after dinner, for one month.' },
      { at: '01:40', text: 'Glimepiride 1 mg लंच के बाद लीजिए। BP के लिए Amlodipine रात को, dose मैं लिख देता हूँ।' },
      { at: '02:30', text: 'Doctor: Walk thirty minutes every day. Get an HbA1c test done before you come back. Come back in two weeks.' }
    ],
    plan: {
      complaint: 'High sugar readings, dizziness at night',
      duration: '2 weeks',
      diagnosis: 'Diabetes not fully controlled; watch blood pressure',
      advice: 'Walk 30 minutes every day',
      medicines: [
        { name: 'Metformin', dose: '500 mg', amount: '1 tablet', meals: ['breakfast', 'dinner'], food: 'after', days: 30, purpose: 'Keeps sugar down', unclear: false },
        { name: 'Glimepiride', dose: '1 mg', amount: '1 tablet', meals: ['lunch'], food: 'after', days: 30, purpose: 'Keeps sugar down', unclear: false },
        { name: 'Amlodipine', dose: null, amount: '1 tablet', meals: ['bedtime'], food: 'any', days: 30, purpose: 'For blood pressure', unclear: true }
      ],
      tests: [{ name: 'HbA1c blood test', by: plusDays(12) }],
      follow_up: plusDays(14)
    }
  };
}
