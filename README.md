# Saathi · साथी

**A voice-first companion for doctor visits, built for people in rural and semi-rural India.**

Saathi records what the doctor says, in any of India's **22 scheduled languages** or English, mixed however people actually speak. It turns the visit into a simple medicine plan, reads each item back so the patient can confirm it, and then reminds them out loud, in their own language, when it's time for a medicine.

Built for the **Wispr Flow × Scaler** hackathon.


### Latest changes
- **"Hey Saathi":** on a quiet screen, saying it opens the Helper, which greets you by name and listens. Only short bursts of speech (under ~3 s) are checked, and only once the mic is already allowed.
- **Talk over it:** speaking while Saathi talks stops it within about a quarter of a second, and your first words are kept.
- **Natural pauses:** Saathi waits 1.5 s of quiet (1.8 s after only a word or two) so a thinking pause doesn't cut you off; it starts understanding early in the pause so replies stay quick.
- **Faster listening:** medicine-name hints are now sent the way Sarvam accepts them, so each answer takes one speech-to-text call (about 0.9 s) instead of two.
- **Typing turns the mic off** in setup, the Helper and Confirm.
- **Helper** answers from the whole visit (the plan, what was said and the prescription), newest visit first, in short, gender-neutral sentences.
- **Recording player:** the true length, back/forward 10 s, and a speed chip (1×, 1.25×, 1.5×, 0.75×); no browser cast button.
- **Home:** a tick, question mark or stopwatch on each medicine card; the "all done" card fits its text in any language; no scrollbar shift on a computer.
- Setup: "Tap to speak" turns into "Listening…" in the same spot, in front of the pulse; the keyboard sits bottom left and Choose language bottom right; the script toggle sits under the progress bar.
- The script toggle is in the same place on every screen: on the right, on the heading's row.
- Home: square medicine cards, two to a row (pill, name, time; Taken / Upcoming / Forgotten top right); a card for a missed dose ("Looks like you haven't taken your … today", I took it / Not yet, and a note to check with the doctor); a gradient "all done" card with confetti; Record a doctor's visit stays fixed while the page scrolls; Complete setup is a secondary button; no read-aloud button.
- The example visit's doctor switches to English for the instructions; in the transcript those lines are underlined, and a tap shows them in your language (tap again for English).
- Latin script: hand-checked spellings for the app's fixed words (e.g. "Mulakatein"), and better rules for everything else.
- Saathi uses the person's name for greetings and the start of a reminder, not in every line.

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

## Keys

One key runs everything: **`SARVAM_API_KEY`** ([Sarvam AI](https://dashboard.sarvam.ai)).

| Variable | Used for | Without it |
|---|---|---|
| `SARVAM_API_KEY` | Listening (Saaras speech-to-text with language detection), Bulbul voices, translation (Mayura, and Sarvam-Translate for all 22 languages), and the Sarvam LLM (`sarvam-105b-conversations`) for summaries, setup answers, questions and Latin-letter versions of each screen | A note says the key isn't available: live listening, recording and summaries are off (Saathi's voice falls back to the browser's). The script toggle still works |
| `SARVAM_TTS_SPEAKER` (optional) | Saathi's voice. Default **`ishita`** (female); other female voices include `priya`, `ritu` and `kavya` | Uses `ishita` |
| `SARVAM_CHAT_MODEL` (optional) | The LLM. Default `sarvam-105b-conversations` | Uses the default |
| `WISPR_API_KEY` (optional) | [Wispr Flow](https://api-docs.wisprflow.ai) speech-to-text instead of Sarvam. Set `STT_PROVIDER=wispr` to prefer it | Not needed |

Listening uses Sarvam only; the browser's own speech recognition is deliberately not used. If the key is missing or runs out of credits, Saathi stops listening and shows a note saying which key to add. Keys stay on the server and are never sent to the browser.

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

1. **First launch.** A splash reads "Your Healthcare companion", with the last word rolling through all 22 Indian languages and English like a date picker. **Get started** opens setup.
   - Tap the mic and say your name in any language. Sarvam detects the language, and Saathi switches to it.
   - Or tap **Choose your language · 22 Indian languages** and pick one: setup carries on in that language straight away.
   - If Saathi can't tell the language, it asks again, and **Choose language** opens the list.
2. **Setup: general questions, follow-ups only when needed.**
   - The questions: do you have conditions you see the doctor for; when do you usually eat your meals; who usually takes care of you (and, if someone does, their phone number, said aloud, typed or picked from contacts); and trying "Hey Saathi".
   - It asks about a single meal only if the meals answer left it out. If you say you skip a meal ("no, I don't eat lunch"), Saathi never makes up a time: it gently encourages three meals a day and suggests a time that fits between your other meals.
   - Saathi fetches its next lines while you're still answering, so replies start sooner. It speaks at a brisker pace from the voice itself (not by speeding up playback); Profile has Slower / Normal / Quicker.
   - Questions appear only in your language, with balanced lines.
   - A keyboard button beside the mic (in setup, Ask and Confirm) lets you type instead of speaking.
   - In Latin script, text follows English writing rules: every sentence starts with a capital letter, with English punctuation.
   - Any way of saying yes confirms an answer: "haan", "haan ji", "ji haan", "ji", "theek hai", "yes", and the everyday equivalents in every language.
   - After setup, an example doctor visit (with medicines and reminders) is added so Home and Visits have something to show. Profile → **Remove the example visit** clears it.
   - While Saathi talks, the words on screen light up in step with the voice: a soft teal-to-pink glow moves through the text as it's spoken.
   - **Skip for now** saves what you've said and goes to Home, where a card invites you to finish later.
3. **Record a visit.** Audio is captured as 16 kHz WAV and sent in chunks cut at natural pauses (Sarvam's limit is 30 seconds per request), so the transcript appears live.
4. **Summary.** Sarvam's LLM turns the transcript into a plan: complaint, medicines (dose, which meals, before or after food, how many days), tests and follow-up. It never invents a dose; anything unclear is flagged.
5. **Read back and confirm.** Medicines are grouped into **one card per time of day** ("after breakfast · 8:15 am"). Each medicine shows a pill icon drawn to its shape, size and colour, plus its name, dose and how many to take. Fix anything by voice or by typing, or tap the photo button beside the mic to **add the prescription** (take a photo or pick one from the gallery): Sarvam's Document AI reads it and fills in doses and medicines the visit left unclear. Unclear medicines get **no reminder** until confirmed, or are marked "ask the doctor". **Set My Reminders** finishes.
6. **Spoken reminders.** Dose times come from your meal times (15 minutes after food, 15 before, or 30 minutes before bed), shown as am/pm. A reminder styled like a phone's home-screen notification speaks to you; answer "taken" or "later" by voice or with big buttons. Later snoozes 10 minutes, up to 3 times.
7. **Home and visits.** Today's medicines appear as the same time-of-day cards. Each visit keeps its summary, transcript and audio, and everything can be read aloud or translated.
8. **Ask anything.** Tap **Helper** in the bottom bar (Home, Helper, Visits, Profile) on any tab, or say **"Hey Saathi"**: it opens already listening. If it's too noisy to hear you, Saathi says so and offers **Try again** or **Type it**; the keyboard button turns Ask into a chat at any time. Ask, for example "When do I go back to the doctor?". Saathi shows your question, then answers only from your saved visits.

Everything is stored **on the phone** (localStorage and IndexedDB). There is no account and no server database.

### When things go wrong

- **Noise:** silence detection adapts to background noise; the browser's noise suppression and echo cancellation are on.
- **Didn't catch that:** Saathi asks again kindly. After two misses it offers typing or tapping.
- **Mixed languages:** speech-to-text gets the expected languages and common Indian medicine names as key terms.
- **No key, no credits or no internet:** a clear note instead of a silent fallback, saying which key to add. Recordings and transcripts are kept even if the summary fails.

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
  js/sample.js        Sample data loader (no longer offered in the app; kept for demos)
  js/schedule.js      Dose times from meal times; what's due now
  js/i18n.js          Languages, Hindi and English text, am/pm times, yes/no/later detection
  js/ui.js            Shared pieces: pill icons, toggle row, language list
  js/karaoke.js       Lights up the words on screen in step with Saathi's voice
  js/ask.js           The Ask sheet, opened from the bottom bar
  js/screens/splash.js  First-launch splash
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
| `POST /api/prescription` | `{ image: base64 JPEG/PNG, mime?, plan }` | `{ text, plan }`: the prescription's text and the plan with gaps filled |
| `POST /api/ask` | `{ question, visits, profile, language }` | `{ answer }` |

## Limits of this prototype

- "Hey Saathi" works while the app is open. A true always-on wake word would need a native Android app.
- Reminders ring while Saathi is open in the browser. A native app would use system alarms.
- Translations and the borrowed voices for some languages are machine-generated and haven't been checked by native speakers.
- Saathi supports what the doctor said and never replaces it. It does not give medical advice.
