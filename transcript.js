// Groups speech and translation into rows. One Transcript exists per direction.
// The model hears everything, so each direction must ignore speech that is
// already in its own target language.

import { LANGUAGES, detectLanguage, isForeign, isOnlyWritten, sharesLetters } from "./languages.js";

const SENTENCE_END = /[.!?。！？]["'”」』)]*\s*$/;

const QUIET_MS = 1500; // a pause this long after a translation ends the row
const DONE_MS = 500; // shorter when speech and translation both end like a sentence
const WAIT_MS = 12000; // how long a row waits for its first translated words
const LATE_MS = 5000; // how long after closing a row its last translated words may still arrive

export class Transcript {
  heard = null; // language of the latest speech
  foreign = false; // whether the latest speech was written down in a language that is not in the pair
  row = null;
  wordsAt = undefined; // when the latest words arrived, in any language
  #closed = null; // { row, time } of the latest closed row, until new speech starts
  #timer;
  #speechAt = null; // when words that are not final yet began to arrive
  #sentence = ""; // what was said since the last sentence end or pause, in any language

  /**
   * Turns speech in `from` into rows in `target`.
   * `onRow(row)` runs when a visible row changes, `onClose(row)` once when it is complete.
   */
  constructor(from, target, onRow, onClose) {
    this.from = from;
    this.target = target;
    this.onRow = onRow;
    this.onClose = onClose;
  }

  /** True when the latest speech needs translating in this direction. */
  get active() {
    return Boolean(this.row?.source) || (this.heard !== null && this.heard !== this.target);
  }

  /** Words that may still change, from the speech recognizer. Each call replaces the one before. */
  addInterim(text, code) {
    this.#speechAt ??= Date.now();
    // Shown once the words themselves are clearly in this direction's language.
    if (!this.row && detectLanguage(text, "", [this.from, this.target]) !== this.from) return;
    this.row ??= { from: this.from, target: this.target, source: "", translation: "", startedAt: this.#speechAt };
    Object.assign(this.row, { interim: text, code });
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.close(), WAIT_MS);
    this.onRow(this.row);
  }

  addSource(text, code) {
    const startedAt = this.#speechAt ?? Date.now();
    this.#speechAt = null;
    const shown = Boolean(this.row?.interim);
    if (shown) this.row.interim = "";
    // A row without speech, heard in the target language, is the model repeating the speaker.
    if (this.heard === this.target && !this.row?.source) this.row = null;
    text = this.#detect(text, code);
    this.foreign = isForeign((this.row?.source ?? "") + text, code, [this.from, this.target]);
    this.#closed = null;
    if (shown) this.heard = this.from; // already on screen in this direction
    const previous = this.wordsAt;
    this.wordsAt = Date.now();
    if (this.heard === null || this.heard === this.target) return;

    this.#append("source", text, { foreign: this.foreign });
    // Kept to find out later who was speaking at that moment.
    this.row.words ??= Object.assign([], { previous });
    this.row.words.push({ time: this.wordsAt, length: text.trim().length, lang: this.heard });
    this.row.startedAt ??= startedAt;
    this.row.heardAt = Date.now();
    const { length } = this.row.source;
    const limit = LANGUAGES[this.from].long;
    if (length > limit * 3 || (length > limit && SENTENCE_END.test(this.row.source))) this.close();
  }

  /** Updates `heard`, and returns the text to show if it needs translating. */
  #detect(text, code) {
    const pair = [this.from, this.target];
    if (!sharesLetters(pair)) {
      this.heard = detectLanguage(text, code, pair) ?? this.heard;
      return text;
    }
    // One borrowed word says little about the language, so look at the whole sentence so far.
    if (SENTENCE_END.test(this.#sentence) || Date.now() - this.wordsAt > QUIET_MS) this.#sentence = "";
    const before = this.#sentence;
    this.#sentence += text;
    const hidden = this.heard === this.target;
    this.heard = detectLanguage(this.#sentence, code, pair) ?? this.heard;
    // The sentence only seemed to be in the target language at first: bring back its hidden start.
    return hidden && this.heard === this.from ? before + text : text;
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
    // The final words never came.
    if (this.row?.interim) return this.addSource(this.row.interim, this.row.code);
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
    const short = source.trim().length <= LANGUAGES[this.from].short;
    if (isOnlyWritten([this.from, this.target])) return !short && SENTENCE_END.test(source) ? DONE_MS : QUIET_MS;
    if (!translation) return WAIT_MS;
    return !short && SENTENCE_END.test(source) && SENTENCE_END.test(translation) ? DONE_MS : QUIET_MS;
  }

  #append(field, text, more) {
    this.row ??= { from: this.from, target: this.target, source: "", translation: "" };
    Object.assign(this.row, more);
    this.row[field] += text;
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.close(), this.#patience());
    if (this.active) this.onRow(this.row);
  }
}
