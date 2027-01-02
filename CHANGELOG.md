# Versions

Version numbers follow [Semantic Versioning](https://semver.org): fixes raise the last number, new features the middle one, and changes that need a new setup the first.

To release: add an entry here, change `version` in `package.json`, merge to `main`, then create a GitHub release with the tag `vX.Y.Z`.

## 1.0.0 (not released yet)

- Live translation: Japanese to English (the default), English to Japanese, or both at once with the Two-way switch. The choice is remembered on each device.
- Live translation between Japanese and Tagalog, one direction or both, with everyday Tagalog mixed with English, its slang and its work words. Not yet checked by a Tagalog speaker.
- Indonesian to English, English to Indonesian, or both at once, with casual Indonesian and English words mixed in. Not yet checked by an Indonesian speaker.
- Second check of each sentence (another model takes over when the first is busy, slow or out of its free limit) for dialects and unclear words, with guesses marked.
- Background sounds are ignored by the second check. Lines spoken next to loud machines are marked, and the app asks to hold the microphone closer.
- A microphone level bar, a message when no sound arrives, and a hint when the speech does not match the direction.
- A choice of microphone, changeable while listening, so the phone can listen while headphones are connected. On Android the voice then stays in a Bluetooth headset. When a microphone is disconnected, the app goes on with another one and says so.
- Casual spoken Japanese and the trend words of 2026 are translated by meaning.
- Words from sheet metal work, CAD/CAM and office IT are recognized, with extra care for numbers and "not".
- 変える (change) and 買う (buy) sound alike: the second check first listens to that word alone, and marks it as not sure when it heard two different ones, or when a sentence has two such words.
- Japanese to English: the second check sees up to 20 earlier lines, by anyone, to choose between words that sound the same, such as 帰社 (return to the office) and 記者 (reporter). They are not saved.
- Japanese to English: dialect words that look like ordinary words, such as なおす (put away) and こわい (exhausted), are translated by their dialect meaning.
- Laughs are shown as (笑), or in words such as (laughs) when neither language is Japanese, and the translation keeps the feeling of the speaker.
- Speech in a language outside the chosen pair, such as Vietnamese, is marked "Not sure" instead of being shown and translated.
- Bisaya (Cebuano) to English, English to Bisaya, or both at once. The voice reads each finished line once. While somebody goes on talking, as in a video, each finished sentence is translated at once.
- Korean to English, English to Korean, or both at once, with casual Korean, its work words and slang. Not yet checked by a Korean speaker.
- Tagalog to English, English to Tagalog, or both at once, with Tagalog and English mixed in one sentence, slang and work words. Not yet checked by a Tagalog speaker.
- Doubtful lines are marked "Not sure" or "Not checked", with a button that asks the speaker to say it again.
- A notice when a new version of the page is ready.
- A list of names, saved on the device, so people are recognized and spelled right.
- Each line shows who is speaking (Person 1, Person 2 …) when several people talk. A voice can be saved with a name, on the device only, and is recognized next time.
- Optional spoken translation. With Two-way on, it waits for a pause and says one translation after the other. Turning it off or changing the languages silences it at once. Between Japanese and English, in one direction, a man is heard in a man's voice and a woman in a woman's. Not yet tried on a real iPhone.
- On trial, not in the app: tap a feeling, such as angry or joking, and the translation is read aloud with it, between Japanese and English (`eval/feelings.html`, and the app with `?trial` at the end of the address while the voice is on).
- The voice that reads finished lines aloud tries a new connection when one stays silent.
- Sign-in with a personal access code, with an eye button that shows what was typed.
- A look of its own: a logo, indigo with a Japanese wave pattern, light and dark. The translation stays on a plain background and the newest line is the largest.
- The controls can be hidden, so that only the translation shows. On phones they are small also when open.
- Face-to-face view on phones, opened by Two-way: the phone lies between two people, and each half shows the whole talk in its reader's language, one half upside down.
- The logo shows who made the app when it is pressed.
- Accuracy and delay test, also as a page on the website (`eval/`), with tests for work words, facts such as numbers and "not", and who is speaking.
- Automatic code and browser tests on every pull request.
- On phones, listening starts again by itself when the phone pauses the sound, and a connection that gets no answer is tried again.
- Clear instructions when the microphone is blocked or the browser does not ask for it.
