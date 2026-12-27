// Speaks translations in a man's or a woman's voice, sentence by sentence, on this device.
// Google's own voice speaks instead while this one is not ready, and for languages it does not know.

import { canSpeak, spoken } from "./text.js";

const VOICES = { man: "M4", woman: "F2" };
const STEPS = 5; // fewer is faster, more sounds cleaner
const LATE_MS = 700; // the last words after the end of a row come in parts, so wait until they are complete
const LONGEST = { ja: 100, en: 250, id: 250 }; // characters the voice reads well at once
const TRIES = 3; // sentences that show whether this device is fast enough

// Phones close a page that uses too much memory, without a word. When that happened while the voice
// was loading, this device goes on with Google's voice for a while.
const LOADING_KEY = "translator-speech-loading";
const REST_MS = 7 * 24 * 60 * 60_000;

// In Japanese a sentence ends at its sign. In other languages a space must follow, or "1.6" would be cut.
const SENTENCES = {
  ja: /^.*[。！？!?][」』）)]*/s,
  other: /^.*(?<!\b(?:No|Mr|Mrs|Ms|Dr|approx))[.!?]["'”’)]*(?=\s)/s,
};

export class Speaker {
  on = false;
  ready = false;
  voice = "man"; // the last one used, for when the speaker is unknown
  #worker = null;
  #waiting = []; // { row, text } not yet spoken
  #busy = false;
  #timings = []; // { took, length } in ms, of the newest sentences

  /**
   * `play(samples, rate)` plays sound after what is already playing. `voiceFor(row)` answers "man", "woman"
   * or null when unknown, and `canTell()` whether this device tells voices apart at all.
   * `onProgress(part)` runs during the download, and with null at its end.
   */
  constructor({ play, voiceFor, canTell, onProgress }) {
    this.play = play;
    this.voiceFor = voiceFor;
    this.canTell = canTell;
    this.onProgress = onProgress;
  }

  turn(on) {
    this.on = on;
    if (on) this.#load();
    else this.#waiting = [];
  }

  /** Whether new sentences in this language are spoken here. */
  speaks(language) {
    return this.on && this.ready && canSpeak(language) && this.canTell();
  }

  /** Speaks the sentences of `row` that are complete. Call it whenever the row changes, and once when it is `closed`. */
  follow(row, closed = false) {
    row.spoken ??= this.speaks(row.target) ? 0 : Infinity; // one row never changes from one voice to the other
    if (!this.on || !this.#worker) row.spoken = Infinity; // turned off or failed in the middle of the row
    if (row.spoken === Infinity || row.checked) return;
    const text = row.translation; // the second check may replace it at any time
    if (closed) {
      row.closed = true;
      this.#say(row, text, text.length);
    } else if (row.closed) {
      clearTimeout(row.late);
      row.late = setTimeout(() => this.#say(row, text, text.length), LATE_MS);
    } else {
      const [complete] = text.slice(row.spoken).match(SENTENCES[row.target] ?? SENTENCES.other) ?? [""];
      this.#say(row, text, row.spoken + complete.length);
    }
  }

  #say(row, text, end) {
    if (end <= row.spoken || !this.on || !this.#worker) return;
    const words = spoken(text.slice(row.spoken, end), row.target);
    row.spoken = end;
    if (!words) return;
    for (const part of split(words, LONGEST[row.target])) this.#waiting.push({ row, text: part });
    this.#next();
  }

  #next() {
    if (this.#busy || !this.#waiting.length) return;
    this.#busy = true;
    const { row, text } = this.#waiting.shift();
    this.voice = this.voiceFor(row) ?? this.voice; // chosen as late as possible, when more of the speaker was heard
    this.#worker.postMessage({ text, lang: row.target, voice: VOICES[this.voice], steps: STEPS });
  }

  #load() {
    if (this.#worker || navigator.connection?.saveData) return; // 111 MB the first time
    const before = Number(localStorage.getItem(LOADING_KEY));
    if (before && Date.now() - before < REST_MS) return;
    const loading = () => (document.hidden ? localStorage.removeItem(LOADING_KEY) : localStorage.setItem(LOADING_KEY, Date.now()));
    const loaded = () => {
      document.removeEventListener("visibilitychange", loading);
      localStorage.removeItem(LOADING_KEY);
      this.onProgress(null);
    };
    document.addEventListener("visibilitychange", loading); // leaving the page is not a crash
    loading();
    this.#worker = new Worker(new URL("worker.js", import.meta.url), { type: "module" });
    const fail = () => {
      loaded();
      this.#worker?.terminate();
      this.#worker = null; // the next time the voice is turned on, it tries again
      this.ready = this.#busy = false;
      this.#waiting = [];
    };
    this.#worker.onerror = fail; // for example an old browser
    this.#worker.onmessage = ({ data }) => {
      if (data.failed) return fail();
      if (data.progress) return this.onProgress(data.progress);
      if (data.ready) {
        this.ready = true;
        return loaded();
      }
      this.#busy = false;
      if (this.on) this.play(data.samples, data.rate);
      const timing = { took: data.took, length: (data.samples.length / data.rate) * 1000 };
      this.#timings = [...this.#timings, timing].slice(-TRIES);
      const ahead = this.#timings.reduce((sum, { took, length }) => sum + length - took, 0);
      if (this.#timings.length === TRIES && ahead < 0) this.ready = false; // too slow: only what waits is still said
      this.#next();
    };
    this.#worker.postMessage({ load: true });
  }
}

/** Cuts long text at commas or spaces, so that no part is longer than `longest`. */
export function split(text, longest) {
  const parts = [];
  while (text.length > longest) {
    const start = text.slice(0, longest);
    const cut = Math.max(...["、", ", ", "。", ". "].map((sign) => start.lastIndexOf(sign) + 1)) || start.lastIndexOf(" ") + 1 || longest;
    parts.push(text.slice(0, cut).trim());
    text = text.slice(cut);
  }
  return [...parts, text.trim()].filter(Boolean);
}
