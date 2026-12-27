# Voice test

A page that tries a male and a female computer voice on a phone or PC. It measures the time, whether the browser survives it, and whether the microphone keeps working. The translator uses the same voice (`speech/`), so this page shows whether a device is fast enough for it.

- Voice: [Supertonic 3](https://huggingface.co/Supertone/supertonic-3) by Supertone, BigScience OpenRAIL-M licence. Its use restrictions (Attachment A of the licence) apply, and listeners must know that the voice is made by a computer.
- Files: the 8-bit copy [safwan-o/supertonic-3-int8](https://huggingface.co/safwan-o/supertonic-3-int8), 111 MB, downloaded by the browser from Hugging Face at a fixed version. They are not part of this repository.
- Male or female is decided on the device, with `voices/male-female.js`. Nothing is recorded or sent.
