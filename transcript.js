// Groups speech and translation into rows. One Transcript exists per direction.
// The model hears everything, so each direction must ignore speech that is
// already in its own target language.

const JAPANESE = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u;
const LATIN = /\p{Script=Latin}/u;
const SENTENCE_END = /[.!?。！？]["'”」』)]*\s*$/;

const QUIET_MS = 1500; // a pause this long after a translation ends the row
const DONE_MS = 500; // shorter when speech and translation both end like a sentence
const WAIT_MS = 12000; // how long a row waits for its first translated words
const LATE_MS = 5000; // how long after closing a row its last translated words may still arrive
const SHORT_SPEECH = { ja: 15, en: 40 }; // up to this many characters, more may follow: "あれ？どうなった？"
const LONG_SPEECH = { ja: 50, en: 130 }; // characters after which a sentence end closes the row

/** Returns "ja", "en", or null when the text gives no clue (such as "…"). */
export function detectLanguage(text, code = "") {
  if (JAPANESE.test(text) || code.startsWith("ja")) return "ja";
  return LATIN.test(text) ? "en" : null;
}

export class Transcript {
  heard = null; // language of the latest speech
  row = null;
  wordsAt = undefined; // when the latest words arrived, in any language
  #closed = null; // { row, time } of the latest closed row, until new speech starts
  #timer;

  /** `onRow(row)` runs when a visible row changes, `onClose(row)` once when it is complete. */
  constructor(target, onRow, onClose) {
    this.target = target;
    this.onRow = onRow;
    this.onClose = onClose;
  }

  /** True when the latest speech needs translating in this direction. */
  get active() {
    return Boolean(this.row?.source) || (this.heard !== null && this.heard !== this.target);
  }

  addSource(text, code) {
    // A row without speech, heard in the target language, is the model repeating the speaker.
    if (this.heard === this.target && !this.row?.source) this.row = null;
    this.heard = detectLanguage(text, code) ?? this.heard;
    this.#closed = null;
    const previous = this.wordsAt;
    this.wordsAt = Date.now();
    if (this.heard === null || this.heard === this.target) return;

    this.#append("source", text);
    // Kept to find out later who was speaking at that moment.
    this.row.words ??= Object.assign([], { previous });
    this.row.words.push({ time: this.wordsAt, length: text.trim().length, lang: this.heard });
    this.row.startedAt ??= Date.now();
    this.row.heardAt = Date.now();
    const { length } = this.row.source;
    const limit = LONG_SPEECH[this.heard];
    if (length > limit * 3 || (length > limit && SENTENCE_END.test(this.row.source))) this.close();
  }

  addTranslation(text) {
    // The last words can arrive after a pause closed the row. They still belong to it.
    if (!this.row && this.#closed && Date.now() - this.#closed.time < LATE_MS) {
      const { row } = this.#closed;
      this.#closed.time = Date.now();
      if (row.checked) return; // already replaced by the second check
      row.translation += text;
      this.onRow(row);
      return;
    }
    this.#append("translation", text);
  }

  close() {
    clearTimeout(this.#timer);
    const row = this.row;
    const visible = this.active;
    this.row = null;
    if (!row || !visible) return;
    this.#closed = { row, time: Date.now() };
    this.onClose(row);
  }

  /** How long to wait for more text before closing the row. */
  #patience() {
    const { source, translation } = this.row;
    if (!translation) return WAIT_MS;
    const short = source.trim().length <= SHORT_SPEECH[detectLanguage(source) ?? "ja"];
    return !short && SENTENCE_END.test(source) && SENTENCE_END.test(translation) ? DONE_MS : QUIET_MS;
  }

  #append(field, text) {
    this.row ??= { target: this.target, source: "", translation: "" };
    this.row[field] += text;
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.close(), this.#patience());
    if (this.active) this.onRow(this.row);
  }
}
