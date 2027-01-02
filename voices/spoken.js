// Speaks one translation direction in a man's or a woman's voice, like the person who is speaking.
// The text on screen does not come from here. When this does not work, the app plays the voice that
// belongs to the text.

import { Session } from "../live.js";
import { Follow, KINDS, QUIET } from "./follow.js";

export const NAMES = { man: "Charon", woman: "Kore" }; // Google's names. John listened to both
const PAUSE_MS = 1500; // longer than these voices wait (HOLD), so that they do not repeat the end of a sentence
const MISSING_MS = 1500; // the voice of the text speaks this long, or is done, before these voices count as missing
const DONE_MS = 500; // quiet for this long: the sentence is over
const AHEAD_MS = 3000; // these voices usually start about 1 s before the voice of the text
const TRIED = ["ja", "en"]; // the newer model was only tested between these two languages

export const canSpeak = ({ from, to }) => TRIED.includes(from) && TRIED.includes(to);

/** 16-bit sound from base64. */
export const toSamples = (base64) => new Int16Array(Uint8Array.from(atob(base64), (char) => char.charCodeAt(0)).buffer);

const isQuiet = (samples) => !samples.some((sample) => Math.abs(sample) > QUIET);

export class Spoken {
  #known = false; // whether it is known who speaks
  #heard = false; // these voices are played, not the one of the text
  #otherSpoke; // when the voice of the text last said something
  #spoke = 0; // when one of these voices last said something
  #sentence = { start: 0, parts: [], length: 0 }; // what the voice of the text says, in case these voices do not
  #stopped = false;

  /**
   * `play(samples)` plays 16-bit, 24 kHz sound after what is already playing. With `late`, somebody is already
   * talking. These voices would only know the end of that sentence, so the voice of the text says it.
   */
  constructor(service, direction, play, late = false) {
    this.play = play;
    this.#otherSpoke = late ? Infinity : 0;
    this.follow = new Follow((samples) => this.#takesOver() && play(samples));
    this.sessions = KINDS.map((kind) => {
      const voice = (data) => {
        const samples = toSamples(data);
        if (!isQuiet(samples)) this.#spoke = Date.now();
        this.follow.add(kind, samples, Date.now());
        // Otherwise the very last words would wait for sound that never comes.
        setTimeout(() => this.follow.release(kind, Date.now()), 2 * Follow.HOLD);
      };
      const ignore = () => {};
      const on = { row: ignore, close: ignore, ready: ignore, reconnecting: ignore, fail: ignore, voice };
      return new Session(service, { ...direction, voice: NAMES[kind], guided: true }, on);
    });
  }

  #takesOver() {
    const works = this.#known && !this.#stopped && this.sessions.every(({ socket }) => socket);
    return (this.#heard = works && (this.#heard || Date.now() - this.#otherSpoke > PAUSE_MS));
  }

  /**
   * Takes sound of the voice that belongs to the text. Returns true when these voices are heard instead.
   * They are not while a connection is missing, or until somebody was heard long enough to choose a voice.
   * They never begin in the middle of a sentence. If they say nothing, the whole sentence comes from the other.
   */
  replaces(samples) {
    const now = Date.now();
    const heard = this.#takesOver();
    if (!isQuiet(samples)) {
      if (!(now - this.#otherSpoke <= PAUSE_MS)) this.#sentence = { start: now, parts: [], length: 0 };
      this.#otherSpoke = now;
      this.#sentence.length += samples.length / 24;
    }
    if (!heard) return false;
    const { start, parts, length } = this.#sentence;
    if (!length) return true;
    parts.push(samples);
    const done = now - this.#otherSpoke > DONE_MS;
    if (!done && length <= MISSING_MS) return true;
    if (this.#spoke < start - AHEAD_MS) {
      this.#heard = false;
      for (const part of parts) this.play(part);
    }
    if (done || !this.#heard) this.#sentence.length = 0;
    return true;
  }

  judged(from, score) {
    this.#known = true;
    this.follow.judged(from, score);
  }

  send(chunk) {
    for (const session of this.sessions) session.send(chunk);
  }

  stop() {
    this.#stopped = true;
    for (const session of this.sessions) session.stop(true);
  }
}
