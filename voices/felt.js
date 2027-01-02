// Reads finished translations aloud with the feeling that the speaker chose, in a man's or a woman's voice.
// One connection has one voice and one feeling (see worker/feelings.js), so each line goes to the one that fits.

import { KINDS } from "./follow.js";
import { Reader } from "./reader.js";
import { NAMES, toSamples } from "./spoken.js";

const LAST_LINES_MS = 15000; // after Stop, the last line is still checked and then read

export class Felt {
  #readers = new Map(); // "angry-Kore" -> Reader
  #lines = []; // { text, feeling, kind }, the first one is being read
  #held = []; // sound of the ordinary voice that waits until the line is over
  #feeling = "";

  /** `play(samples)` plays 16-bit, 24 kHz sound after what is already playing. */
  constructor(service, direction, play) {
    this.service = service;
    this.direction = direction;
    this.play = play;
  }

  /** The feeling of the next lines, or "". Connects now, so that the first line does not wait for it. */
  choose(feeling) {
    this.#feeling = feeling;
    this.#tidy();
    if (feeling) for (const kind of KINDS) this.#reader(feeling, kind);
  }

  /** One line after the other, also when they need different voices. */
  read(text, feeling, kind) {
    this.#lines.push({ text, feeling, kind });
    if (this.#lines.length === 1) this.#next();
  }

  /** Plays the ordinary voice, but never in the middle of a line. */
  between(samples) {
    if (this.#lines.length) this.#held.push(samples);
    else this.play(samples);
  }

  /** Nobody speaks any more. */
  end() {
    setTimeout(() => this.choose(""), LAST_LINES_MS);
  }

  /** Says nothing more. */
  stop() {
    this.#lines = [];
    this.#held = [];
    for (const reader of this.#readers.values()) reader.stop();
    this.#readers.clear();
  }

  get state() {
    return [...this.#readers].map(([key, { state }]) => `${key}: ${state}`).join("; ");
  }

  #next() {
    const [line] = this.#lines;
    if (line) return this.#reader(line.feeling, line.kind).read(line.text);
    for (const samples of this.#held.splice(0)) this.play(samples);
    this.#tidy();
  }

  #reader(feeling, kind) {
    const voice = NAMES[kind];
    const key = `${feeling}-${voice}`;
    if (this.#readers.get(key)?.gaveUp) this.#readers.delete(key);
    if (!this.#readers.has(key)) {
      const over = () => {
        this.#lines.shift();
        this.#next();
      };
      this.#readers.set(key, new Reader(this.service, { ...this.direction, voice, reader: feeling }, (data) => this.play(toSamples(data)), over));
    }
    return this.#readers.get(key);
  }

  /** Closes the connections that no line needs any more. */
  #tidy() {
    for (const [key, reader] of this.#readers) {
      const [feeling] = key.split("-");
      if (feeling === this.#feeling || this.#lines.some((line) => line.feeling === feeling)) continue;
      reader.stop();
      this.#readers.delete(key);
    }
  }
}
