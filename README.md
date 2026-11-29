# Saathi · साथी

**A voice-first companion for doctor visits, built for people in rural and semi-rural India.**

Saathi records what the doctor says, in any of India's **22 scheduled languages** or English, mixed however people actually speak. It turns the visit into a simple medicine plan, reads each item back so the patient can confirm it, and then reminds them out loud, in their own language, when it's time for a medicine.

Built for the **Wispr Flow × Scaler** hackathon.

## Run it

```bash
cp .env.example .env        # then add your SARVAM_API_KEY
docker compose up --build
```

Open **http://localhost:3000**. The app starts **without any keys**; anything that needs one says which key is missing.

Without Docker: `npm install && npm start`. Tests: `npm test`.

> The microphone works on `localhost` or over HTTPS. Chrome (desktop or Android) is recommended.

**Port 3000 already in use?** An older copy is still running: `docker stop $(docker ps -q --filter publish=3000)`, then `docker compose up --force-recreate`.

### Deploy on Vercel

Import the GitHub repo in Vercel. Then, under **Settings → Environment Variables**, add `SARVAM_API_KEY` (and optionally `SARVAM_TTS_SPEAKER`), and **redeploy**, because new variables only apply to a fresh deployment. Anyone with the link can use your Sarvam credits, so share it carefully.

## Try it without speaking: sample data

On the first screen, tap **Try with sample data | 22 Indian Languages** and pick a language. Saathi plays through setup by itself with a sample person, Lakshmi, whose recorded answers play on the device. It then fills in a sample doctor visit (with a two-voice recording), her medicines and today's reminders.

- Sample text and voices are **machine-generated**, so there may be mistakes. Every screen showing sample data says so and has a **Restart sample** button.
- The samples are built into the app (`public/samples/`), so they work **without a key, credits or internet**.
- Profile can also add or remove a sample visit.
- Samples exist for 22 languages. **Manipuri is still to be generated**; until then it opens the English sample.

## Keys

One key runs everything: **`SARVAM_API_KEY`** ([Sarvam AI](https://dashboard.sarvam.ai)).

| Variable | Used for | Without it |
|---|---|---|
| `SARVAM_API_KEY` | Listening (Saaras speech-to-text with language detection), Bulbul voices, translation (Mayura, and Sarvam-Translate for all 22 languages), and the Sarvam LLM (`sarvam-105b-conversations`) for summaries, setup answers, questions and Latin-letter versions of each screen | A note says the key isn't available: live listening, recording and summaries are off (Saathi's voice falls back to the browser's). **Sample data** still shows the full flow, and the script toggle still works |
| `SARVAM_TTS_SPEAKER` (optional) | Saathi's voice. Default **`ishita`** (female); other female voices include `priya`, `ritu` and `kavya` | Uses `ishita` |
| `SARVAM_CHAT_MODEL` (optional) | The LLM. Default `sarvam-105b-conversations` | Uses the default |
| `WISPR_API_KEY` (optional) | [Wispr Flow](https://api-docs.wisprflow.ai) speech-to-text instead of Sarvam. Set `STT_PROVIDER=wispr` to prefer it | Not needed |

Listening uses Sarvam only; the browser's own speech recognition is deliberately not used. If the key is missing or runs out of credits, Saathi stops listening and shows a note pointing to the sample data. Keys stay on the server and are never sent to the browser.

## Languages

All 22 scheduled languages plus English: Assamese, Bengali, Bodo, Dogri, Gujarati, Hindi, Kannada, Kashmiri, Konkani, Maithili, Malayalam, Manipuri, Marathi, Nepali, Odia, Punjabi, Sanskrit, Santali, Sindhi, Tamil, Telugu, Urdu.

- **Listening and translation** cover all 22.
- **Voices:** Sarvam has native voices for 10 Indian languages plus English. The other 11 borrow the closest voice:
  - Maithili, Dogri, Nepali, Bodo, Sanskrit, Urdu, Kashmiri, Sindhi and Santali use the Hindi voice.
  - Assamese and Manipuri use the Bengali voice.
  - Konkani uses the Marathi voice.
  - Text is first rewritten into a script that voice can read. Santali (Ol Chiki) and Manipuri (Meetei Mayek) are converted letter by letter.
- **Script toggle (अ / Aa):** below every screen's header, it switches between the language's own script and everyday Latin letters ("आप कैसे हैं?" ↔ "aap kaise hain?"). It uses Sarvam's romanisation when available and a built-in converter otherwise, so it works without a key. English words written in an Indian script (सैंपल, सेटअप, டாக்டர், নভেম্বর) come out in their correct English spelling (sample, setup, doctor, November), using a dictionary built for every language (`public/js/loanwords.js`). Latin text is shown slightly smaller to sit evenly with the Indian scripts. Whenever Saathi is listening, a label beside it shows the language's name.
- **Type:** Noto Sans, with the matching Noto font for every Indian script.

## How it works

1. **First launch.** Tap the mic and say your name in any language. Sarvam detects the language, and Saathi switches to it. If it can't tell, it asks again, and **Skip for now** opens a list to choose a language.
2. **Setup: general questions, follow-ups only when needed.**
   - The questions: do you have conditions you see the doctor for; when do you usually eat your meals; what time do you go to bed; who usually takes care of you; and trying "Hey Saathi".
   - It asks about a single meal only if the meals answer left it out. If you say you skip a meal, Saathi gently encourages three meals a day.
   - **Skip for now** saves what you've said and goes to Home, where a card invites you to finish later.
3. **Record a visit.** Audio is captured as 16 kHz WAV and sent in chunks cut at natural pauses (Sarvam's limit is 30 seconds per request), so the transcript appears live.
4. **Summary.** Sarvam's LLM turns the transcript into a plan: complaint, medicines (dose, which meals, before or after food, how many days), tests and follow-up. It never invents a dose; anything unclear is flagged.
5. **Read back and confirm.** Medicines are grouped into **one card per time of day** ("after breakfast · 8:15 am"). Each medicine shows a pill icon drawn to its shape, size and colour, plus its name, dose and how many to take. Fix anything by voice or by typing. Unclear medicines get **no reminder** until confirmed, or are marked "ask the doctor".
6. **Spoken reminders.** Dose times come from your meal times (15 minutes after food, 15 before, or 30 minutes before bed), shown as am/pm. A reminder styled like a phone's home-screen notification speaks to you; answer "taken" or "later" by voice or with big buttons. Later snoozes 10 minutes, up to 3 times.
7. **Home and visits.** Today's medicines appear as the same time-of-day cards. Each visit keeps its summary, transcript and audio, and everything can be read aloud or translated.
8. **Ask anything.** Tap the circle, then ask, for example "When do I go back to the doctor?". Saathi shows your question, then answers only from your saved visits.

Everything is stored **on the phone** (localStorage and IndexedDB). There is no account and no server database.

### When things go wrong

- **Noise:** silence detection adapts to background noise; the browser's noise suppression and echo cancellation are on.
- **Didn't catch that:** Saathi asks again kindly. After two misses it offers typing or tapping.
- **Mixed languages:** speech-to-text gets the expected languages and common Indian medicine names as key terms.
- **No key, no credits or no internet:** a clear note instead of a silent fallback, pointing to the sample data. Recordings and transcripts are kept even if the summary fails.

## Project layout

```
server/
  index.js            Express server and API routes
  assistant.js        Summaries, setup answers, corrections, questions (with plain fallbacks)
  languages.js        The 23 languages: codes, scripts, which voice each uses
  olchiki.js          Santali (Ol Chiki) -> Devanagari, so the Hindi voice can read it
  meetei.js           Manipuri (Meetei Mayek) -> Bengali script, for the Bengali voice
  providers/sarvam.js Sarvam speech-to-text, translation, voices, chat, romanisation
  providers/wispr.js  Optional Wispr Flow speech-to-text
public/
  index.html, styles.css
  samples/            Built sample data: <lang>.json and recorded voices (<lang>/*.mp3)
  js/audio.js         Microphone, silence detection, 16 kHz WAV encoding
  js/voice.js         Hear (Sarvam, Wispr or browser), speak, play recorded clips
  js/localize.js      Translates screens and powers the script toggle
  js/translit.js      Built-in romanisation for every Indian script (works offline)
  js/sample.js        Loads sample data and fills in the sample visit
  js/schedule.js      Dose times from meal times; what's due now
  js/i18n.js          Languages, Hindi and English text, am/pm times, yes/no/later detection
  js/ui.js            Shared pieces: pill icons, toggle row, language list, sample banner
  js/screens/*.js     Onboarding, home, record, confirm, reminder, visits, profile
scripts/
  sample-script.json  The approved sample script (English source, hand-written Hindi)
  build-samples.mjs   Translates it and records the voices for every language
test/
  server.test.js      npm test
  mock-providers.js   Stand-in Sarvam/Wispr server for local end-to-end testing
```

### Rebuilding the samples

```bash
node scripts/build-samples.mjs            # every language that isn't built yet
node scripts/build-samples.mjs mni        # just Manipuri
FORCE=1 node scripts/build-samples.mjs ta # rebuild one language
```

This needs `SARVAM_API_KEY` and `ffmpeg`. The English-word dictionary for the toggle is rebuilt with `node scripts/build-loanwords.mjs`, then `scan-sample-loanwords.mjs`, `add-month-loanwords.mjs` and `clean-loanwords.mjs`. Lakshmi uses the `kavitha` voice, the doctor `shubh`, and Saathi `ishita`. Medicine names are kept in English in every language.

## API

| Route | Body | Returns |
|---|---|---|
| `GET /api/health` | | Which services have keys |
| `POST /api/transcribe` | `{ audio, languages?, dictionary? }` | `{ text, language }` |
| `POST /api/translate` | `{ text, target, source? }` | `{ text, source }` |
| `POST /api/speak` | `{ text, language, pace? }` | `{ audios: [base64 mp3], voice }` |
| `POST /api/romanize` | `{ texts: [...] }` | `{ texts }` in everyday Latin letters |
| `POST /api/localize` | `{ texts: [...], target }` | `{ texts }` translated screen labels |
| `POST /api/summarize` | `{ transcript }` | Visit plan JSON |
| `POST /api/parse` | `{ kind, text, language }` | `{ value, display }` |
| `POST /api/fix` | `{ item, kind, correction }` | `{ item }` |
| `POST /api/ask` | `{ question, visits, profile, language }` | `{ answer }` |

## Limits of this prototype

- "Hey Saathi" works while the app is open. A true always-on wake word would need a native Android app.
- Reminders ring while Saathi is open in the browser. A native app would use system alarms.
- Translations and the borrowed voices for some languages are machine-generated and haven't been checked by native speakers.
- Saathi supports what the doctor said and never replaces it. It does not give medical advice.
