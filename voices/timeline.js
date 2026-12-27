// Finds out who said a line. The text of a line arrives some seconds after the sound, without
// saying when it was spoken. This works out the delay from pauses: the first words after a
// pause belong to the moment someone started to speak again.

import { LANGUAGES } from "../languages.js";

const CLEAR_PAUSE = 3000; // ms of quiet before speech that makes its first words easy to match
const USUAL_DELAY = 1500; // until the first pause has been measured
const LONGEST_DELAY = 6000;
const REMEMBER = 7; // the newest measured delays; the middle one counts
const SURE = 0.6; // this part of the line must belong to one person

export class Timeline {
  pieces = []; // { from, to, person, male } from the voiceprints, in order
  delays = [];
  #measured = 0; // start of the latest speech that was used to measure the delay

  get delay() {
    if (!this.delays.length) return USUAL_DELAY;
    return [...this.delays].sort((a, b) => a - b)[Math.floor(this.delays.length / 2)];
  }

  /**
   * Measures the delay with the first words of a line: { time, length, lang }.
   * `previous` is when the words before them arrived.
   */
  measure(words, previous = -Infinity) {
    const afterPause = ({ from }, i) => from < words.time && from - (this.pieces[i - 1]?.to ?? -Infinity) >= CLEAR_PAUSE;
    const start = this.pieces.findLast(afterPause)?.from;
    // The words before must have arrived before this speech started, or they could be mixed up.
    if (!start || start === this.#measured || previous > start) return;
    this.#measured = start;
    const delay = words.time - start - words.length * LANGUAGES[words.lang].pace;
    this.delays = [...this.delays, Math.min(LONGEST_DELAY, Math.max(0, delay))].slice(-REMEMBER);
  }

  /** False when the sound of `words` is older than every known piece. */
  covers(words) {
    return this.pieces.length > 0 && words.at(-1).time - this.delay > this.pieces[0].from;
  }

  /** Above 0 when the sound of `words` was mostly a male voice, below 0 for a female one, null when unknown. */
  male(words) {
    let sum = 0;
    let all = 0;
    this.#sound(words, (piece, shared) => {
      sum += piece.male * shared;
      all += shared;
    });
    return all ? sum / all : null;
  }

  /** The person who said `words` (a list, one entry per arrival), or null when it is not clear. */
  who(words) {
    const votes = new Map();
    let all = 0;
    this.#sound(words, ({ person }, shared) => {
      all += shared;
      if (person !== null) votes.set(person, (votes.get(person) ?? 0) + shared);
    });
    const [person, most] = [...votes].sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
    return most >= all * SURE ? person : null;
  }

  /** Calls `found(piece, ms)` for each piece of speech that overlaps with when `words` were said. */
  #sound(words, found) {
    for (const { time, length, lang } of words) {
      const to = time - this.delay;
      const from = to - Math.max(300, length * LANGUAGES[lang].pace);
      for (const piece of this.pieces) {
        const shared = Math.min(to, piece.to) - Math.max(from, piece.from);
        if (shared > 0) found(piece, shared);
      }
    }
  }
}
