# euri-translator

Live Japanese ⇄ English, Japanese ⇄ Tagalog, Indonesian ⇄ English, Bisaya ⇄ English, Korean ⇄ English and Tagalog ⇄ English translation in the browser, on phone, laptop and PC.

Open **https://redopzzz.github.io/euri-translator/**, enter your access code, press **Start** and talk. The menu above the buttons sets the languages: Japanese and English (the default), Japanese and Tagalog, Indonesian and English, Bisaya and English, Korean and English, or Tagalog and English. The button with two arrows turns the direction around, and **Two-way** translates both directions at once. Tagalog, Indonesian and Korean may be mixed with English. With one direction, speech in the other language is ignored. The choice is remembered on that device. Text appears while the person talks. When a sentence ends, it is checked against the recording once more and corrected.

- **Loud here, may be wrong**: machines or other steady noise were nearly as loud as the speaker. Hold the microphone close to the person who speaks. People talking nearby are not noticed.
- **Not sure**: part of the line was unclear. Guessed words have a <ins>dotted underline and `?`</ins>.
- Speech in a language you did not choose is not shown as text: the line says **Not sure**, and the status line asks to say it again.
- **Not checked**: the second check did not work for this line, for example because the daily free limit is used up. Only the quick live translation is shown.
- **Say it again**, on all these lines, shows the speaker a large もう一度お願いします (or the version in their language) so they can repeat it.
- **A new version is ready**: press **Refresh**. This clears the lines on the screen.
- Background sounds such as music, traffic or machines are mostly ignored. Other people talking nearby are still voices, so keep the phone close to the speaker. On iPhone, while listening, you can also try **Control Center → Controls → Voice Isolation**.
- The small sound bars above the direction menu show how loud the microphone hears you. If they do not move while someone talks, the microphone is the problem.
- The small arrow above the direction menu hides the buttons, so only the translation shows. The sound bars stay while the app is listening. Press the arrow again to bring the buttons back.
- **Two-way** on a phone opens the **face-to-face** view: lay the phone between two people. Each half shows the whole talk in one language: the translation of what the other person said in large letters, and your own words in small grey ones. The half at the bottom is English (Tagalog with Japanese and Tagalog), whichever way the arrow points, and the other half, upside down, is in the other language. It listens for both languages by itself, so nobody has to tap, but short words, noise or two people talking at once can confuse it. Speak in turns.
  - **Voice** speaks only to the person facing you, for example in Japanese; what they say is for you to read. As with **Two-way**, wait until it has finished before you answer.
  - **Say it again** shows the request on the half of the person who has to repeat it.
  - Earlier lines are hidden from the other person. **Normal view** brings them back. Two-way stays on there until you switch it off, and **Face to face** returns to the talk, until you press **Stop**.
- **Names**: list the people you often mention, one per line, such as `長谷川, はせさん = Hasegawa` (short names after a comma), so the second check recognizes them and spells them right. The live text may first show a wrong name. The list is saved only on that device, not in this public repository, and is sent with the speech while translating.
- **Person 1, Person 2 …** above a line shows who is speaking, once a second voice is heard. Tap the label to save that voice with a name, so it is recognized next time, or to delete it. In noise, or for very short answers, a line may have no label, and a label can be wrong. Ask people before saving their voice.
- A laugh is shown as (笑) and crying as (泣), once the second check has heard it. The live text may first show a word such as そうそう.
- **Voice**: also speaks the translation. Turning it off, or changing the languages, silences it at once. It is always Google's voice. Between Japanese and English, in one direction, a man is heard in a man's voice and a woman in a woman's. When somebody new starts to talk, the first 2 to 3 seconds can still be in the other voice, and a voice between high and low can be taken for the wrong one. With Two-way, with the other languages, and for the first moments, Google chooses the voice and can change it by itself. This needs about three times as much data as with the voice off. With **Two-way** on, the voice waits until nobody talks, says one translation after the other, and the microphone is left out until it has finished, so that the app does not translate itself. Words said during that time are not heard.
- **Mic**: chooses the microphone. **Automatic** leaves it to the device, which often takes the headphones' microphone when they are connected. Choose the phone's own microphone to hear other people in the room. The names appear after the first **Start**, and the choice is remembered on that device. If the chosen microphone is not connected, the app says so and listens with another one. While the phone listens:
  - **Android (Chrome), Bluetooth headset or earbuds of any brand:** the voice should stay in the headset. For this the app turns off the phone's echo, noise and volume control, so quiet speech may be harder to hear.
  - **Android, headset with a cable:** the voice may come from the phone.
  - **iPhone:** works with AirPods. Other Bluetooth headsets are not tested; the iPhone decides where the voice plays, and may play it itself.
  - **PC:** the voice plays wherever the computer's sound is set to go.

  Android and PC have not been tested with real headsets yet.
- Casual speech, slang and trend words are understood by the second check. The lists of trend words are in [`worker/slang.js`](worker/slang.js) and, for Tagalog, Indonesian and Korean, [`worker/tagalog.js`](worker/tagalog.js), [`worker/indonesian.js`](worker/indonesian.js) and [`worker/korean.js`](worker/korean.js); update them when new words appear.
- Indonesian and Tagalog use the same letters as English, so the app tells them apart by their everyday words. When people mix the two, choosing one direction is safer than **Two-way**: a sentence of only names or borrowed words can land in the wrong direction.
- Dialects such as Kansai, Hakata, Tohoku or Okinawan are translated by meaning, mostly by the second check.

No translator is 100% accurate. Do not rely on it alone for medical, legal or safety matters.

## How it works

```
phone / PC  ──access code──▶  sign-in service (Cloudflare)  ── holds the Google key
     │      ◀──15-minute pass──
     │
     ├──sound──▶  Gemini 3.5 Live Translate   first text while talking
     └──finished sentence──▶  sign-in service ──▶  Gemini 3.5 Flash-Lite   corrected text
```

This repository and website are public, so neither contains a password or key. Without a valid access code the page can do nothing.

## Setup (once)

1. **Google key.** Create a free key at [aistudio.google.com/apikey](https://aistudio.google.com/apikey).
2. **Sign-in service.** In the [Cloudflare dashboard](https://dash.cloudflare.com/) (free account) open **Workers & Pages**, choose **Create application**, import this GitHub repository, keep the name `translator`, and deploy.
3. **Secrets.** In that Worker open **Settings → Variables and Secrets → Add**, type **Secret**, and add both, then deploy:
   - `GEMINI_API_KEY`: the key from step 1
   - `ACCESS_CODES`: one long random code per person, separated by commas. Codes under 16 characters are ignored.
4. **Connect the page.** Put the Worker address (`https://translator.….workers.dev`) in [`config.js`](config.js).
5. **Publish.** On GitHub open **Settings → Pages**, choose **Deploy from a branch**, `main`, `/ (root)`.

To remove someone, delete their code from `ACCESS_CODES`. A pass they already hold stops within 15 minutes.

## Cost and privacy

- On Google's free tier it costs nothing, but Google may use the speech to improve its products, and there are daily limits (shown in AI Studio). When the second check runs out, the live text still works.
- With billing turned on, Google does not use the speech that way. Live translation is about $0.04 a minute for each direction that is turned on.
- The app does not save recordings or text. The last minute of sound stays in memory for the second check.
- Voices are compared on the device itself, by a small model that is downloaded once (about 17 MB). A saved voice is a list of 192 numbers (about 2 KB), not a recording. It never leaves the device. It is still personal data: delete it when it is no longer needed. Safari may clear it when the page is not used for some time; opening the page from an icon on the Home Screen makes that less likely.

## Measuring accuracy

Sign in on the website, open **https://redopzzz.github.io/euri-translator/eval/** and press **Run the test**. It plays real recordings with known translations through the app's own code, clean and with added noise. It reports how much was heard wrong, how close the translation is to a human one (chrF, 0 to 100), and the delay. It uses part of the daily free limit.

**https://redopzzz.github.io/euri-translator/voice-test/** tries a male and a female computer voice on a phone or PC (`voice-test/README.md`). The app used them for a short time, but went back to Google's voice because they made it slow.

**Test casual speech** does the same with everyday spoken Japanese and trend words, spoken by a computer voice. **Test work words** plays sentences from sheet metal work, CAD and office IT, and counts whether the facts are right: numbers, units, part numbers and negations. **Test loud places and words that sound alike** plays sentences next to simulated machines, recorded with and without the browser's noise filter, and pairs such as 変える (change) and 買う (buy), with the lines spoken just before them. **Test everyday Japanese** plays short forms, left out words, dialects and words that sound alike; **Test new everyday sentences** plays ones that no hint was written for. **Test the memory of a conversation** plays words that only lines from further back explain, and lines that mislead. **Test Tagalog** plays Tagalog and Japanese recordings in both directions. **Test everyday Tagalog** plays Tagalog mixed with English, spoken by two computer voices. **Test new Tagalog sentences** repeats the ones that failed there and adds new ones. The Tagalog sentences and translations for work and everyday talk were written by Claude and not yet checked by a Tagalog speaker. **Test Indonesian** does the same for Indonesian and English; its casual and work sentences are spoken by an AI voice and were written by Claude, not yet checked by an Indonesian speaker. **Test Korean** does it for Korean and English, and its notes and sentences were not yet checked by a Korean speaker either. **Test Bisaya** plays Bisaya (Cebuano) recordings, and `eval/bisaya.html` lets a Bisaya speaker try it with their own voice and mark the answers. Google's live translation does not know Bisaya, so Google's speech recognizer, which does, writes down what was said, and only the second check translates it. A quick translation of the words comes first, and the check replaces it. **Voice** reads the first translation aloud with another Google model, and does not repeat it when the check changes the text. At https://redopzzz.github.io/euri-translator/?trial the button **Copy report** copies what was heard, how long each step took, and why the voice is silent. **Test who is speaking** plays three voices in turn and checks the labels. The page `eval/voices.html` tries Google's newer model with a man's or a woman's voice of our choice, which the translator uses for its voice, but not for its text.

**Run every Japanese and English test** does those parts in one go, and **Copy the report** copies the result. **Also ask the trial version** sends exactly the same recordings to a second version too, for changes that are not proven yet (`trial` in [`worker/worker.js`](worker/worker.js)). The work words (`worker/work.js`), the dialect words (`worker/dialects.js`), the longer memory and the separate question for 変える and 買う went into the app after such a comparison. Nothing differs at the moment.

For more recordings, use the command line:

```
eval/prepare.sh 10
SERVICE_URL=https://… ACCESS_CODE=… node eval/run.js
```

**https://redopzzz.github.io/euri-translator/eval/feelings.html** is a trial between Japanese and English: you tap a feeling (happy, angry, sad, surprised, joking or unsure), speak, and the translation is read aloud with that feeling. Only the voice changes, not the words. The page can also measure whether the feeling can be heard without tapping. That was wrong too often, mostly following the words and not the voice, so nothing uses it (`feelings` in [`worker/worker.js`](worker/worker.js)). Tell people before you try it on them.

The same buttons are in the translator itself with `?trial` at the end of the address, while the voice is on and one direction between Japanese and English is chosen ([`voices/felt.js`](voices/felt.js)). A line with a feeling is read after the second check, so it is heard later than the ordinary voice.

The recordings with feelings are from the [JVNV corpus](https://sites.google.com/site/shinnosuketakamichi/research-topics/jvnv_corpus) (Japanese, CC BY-SA 4.0) and [CREMA-D](https://github.com/CheyneyComputerScience/CREMA-D) (English, ODbL 1.0), converted to 16 kHz FLAC. The recordings of people reading are from [FLEURS](https://huggingface.co/datasets/google/fleurs) (Google, CC BY 4.0); `eval/run.js` explains how to add dialect recordings.

## Changing the code

There is nothing to build. The page itself needs nothing installed.

The colors and layout are in [`style.css`](style.css); the logo, wave pattern, icons and font are in [`look/`](look). The font is [Red Hat Text](https://github.com/RedHatOfficial/RedHatFont) (SIL Open Font License); Japanese uses the font of the device.

- `npm test` checks the code (Node 22 or newer).
- `npm run qa` uses the real page in a browser like a person would, with Google simulated. [`qa/browser.test.js`](qa/browser.test.js) says what to install.

To add a language pair, start in [`languages.js`](languages.js).

GitHub runs both on every pull request. **Merge only when both pass and the change has a test that proves it.** Record every change in [CHANGELOG.md](CHANGELOG.md).
