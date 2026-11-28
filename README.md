# Saathi · साथी

**A voice-first companion for doctor visits, built for people in rural and semi-rural India.**

Saathi records what the doctor says, in whatever mix of Hindi, Kannada, Tamil, Telugu and English is spoken. It turns the visit into a simple plan, reads each item back so the patient can confirm it, and then reminds them out loud, in their own language, when it's time for a medicine.

Built for the **Wispr Flow × Scaler** hackathon.

## Run it

```bash
cp .env.example .env        # optional: add your keys
docker compose up --build
```

Open **http://localhost:3000**. The app starts and shows its main screen **without any keys**. Anything that needs a key tells you which one is missing.

Without Docker: `npm install && npm start`.

> The microphone works on `localhost` or over HTTPS. Chrome on Android or a desktop browser is recommended.

## Keys

One key runs everything: **`SARVAM_API_KEY`** ([Sarvam AI](https://dashboard.sarvam.ai)). New Sarvam accounts get free credits, which comfortably cover building and demoing.

| Variable | Used for | Without it |
|---|---|---|
| `SARVAM_API_KEY` | Listening (Saaras speech-to-text with language detection), Bulbul voices, Mayura translation, and the Sarvam LLM (`sarvam-105b-conversations`, about 1 second per reply) for visit summaries, setup answers and questions | Listening uses the browser's speech recognition (Chrome) and the browser's voice. Summaries and translation are off, but the **sample visit** still shows the full flow |
| `WISPR_API_KEY` (optional) | [Wispr Flow](https://api-docs.wisprflow.ai) speech-to-text instead of Sarvam. Set `STT_PROVIDER=wispr` to prefer it | Not needed |

**Fallback:** if transcription fails while the app is running (for example, credits run out), Saathi switches to the phone's own speech recognition and keeps going, without losing the visit recording.

Keys stay on the server and are never sent to the browser.

## How it works

1. **First launch.** Tap the mic and say your name in any language. Sarvam detects the language, and Saathi switches to it for everything after that.
2. **Casual setup.** Saathi asks seven short questions out loud: what you see the doctor for, meal times, sleep time, a family contact, and trying "Hey Saathi". The mic stays on; you answer, then say "yes" (हाँ) to confirm, or "Say it again".
3. **Record a visit.** Audio is captured as 16 kHz WAV and sent to Sarvam in 25-second chunks (its limit is 30 seconds per request), so the transcript appears live.
4. **Summary.** Sarvam's LLM turns the transcript into a plan: complaint, medicines (dose, which meals, before or after food, how many days), tests and the follow-up date. It never invents a dose. Anything unclear is flagged.
5. **Read back and confirm.** Every item is listed on one screen and read aloud. Fix any item by voice ("only at night"), or type it. Unclear medicines get **no reminder** until confirmed, or are marked "ask the doctor".
6. **Spoken reminders.** Dose times come from your own meal times (15 minutes after food, 15 before, or 30 minutes before sleep). At the time, a live-activity style reminder speaks: "Lakshmi ji, it's time for your Metformin…". You answer "taken" or "later" by voice or with big buttons. Later snoozes 10 minutes, up to 3 times.
7. **Visits.** Each visit keeps its summary, transcript and audio. Everything can be read aloud or translated into your language.
8. **Ask anything.** "When do I go back to the doctor?" is answered only from your saved visits.

Everything is stored **on the phone** (localStorage and IndexedDB). There is no account and no server database.

### When things go wrong

- **Noise:** silence detection adapts to background noise; the browser's noise suppression and echo cancellation are on.
- **Didn't catch that:** Saathi asks again kindly. After two misses it offers typing or tapping.
- **Mixed languages:** the speech-to-text gets the expected languages and a list of common Indian medicine names as key terms.
- **No key or no internet:** clear "key not set" or "offline" messages. Recordings and transcripts are kept even if the summary fails, with a "make the summary again" button.

## Project layout

```
server/
  index.js            Express server and API routes
  assistant.js        Visit summaries, setup answers, corrections, questions (with fallbacks)
  languages.js        Language codes (Wispr ISO 639-1 <-> Sarvam BCP-47)
  providers/sarvam.js Sarvam speech-to-text, translate, text-to-speech and chat
  providers/wispr.js  Optional Wispr Flow speech-to-text
public/
  index.html, styles.css
  js/audio.js         Microphone, silence detection, 16 kHz WAV encoding
  js/voice.js         Hear (Sarvam, Wispr or browser) and speak (Sarvam or browser)
  js/schedule.js      Dose times from meal times; what's due now
  js/i18n.js          Hindi and English text, cached translations, yes/no/later detection
  js/screens/*.js     Onboarding, home, record, confirm, reminder, visits, profile
test/
  server.test.js      npm test
  mock-providers.js   Stand-in Sarvam/Wispr server for local end-to-end testing
```

## API

| Route | Body | Returns |
|---|---|---|
| `GET /api/health` | | Which services have keys |
| `POST /api/transcribe` | `{ audio, languages?, dictionary? }` | `{ text, language }` |
| `POST /api/translate` | `{ text, target, source? }` | `{ text, source }` |
| `POST /api/speak` | `{ text, language, pace? }` | `{ audios: [base64 mp3] }` |
| `POST /api/summarize` | `{ transcript }` | Visit plan JSON |
| `POST /api/parse` | `{ kind, text, language }` | `{ value, display }` |
| `POST /api/fix` | `{ item, kind, correction }` | `{ item }` |
| `POST /api/ask` | `{ question, visits, profile, language }` | `{ answer }` |

## Limits of this prototype

- "Hey Saathi" works while the app is open. A true always-on wake word would need a native Android app.
- Reminders ring while Saathi is open in the browser. A native app would use system alarms.
- Saathi supports what the doctor said and never replaces it. It does not give medical advice.
