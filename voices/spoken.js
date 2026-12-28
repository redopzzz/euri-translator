// Speaks one translation direction in a man's or a woman's voice, like the person who is speaking.
// The text on screen does not come from here. When this does not work, the app plays the voice that
// belongs to the text.

import { Session } from "../live.js";
import { Follow, KINDS, QUIET } from "./follow.js";

const NAMES = { man: "Charon", woman: "Kore" }; // Google's names. John listened to both
const PAUSE_MS = 1500; // longer than these voices wait (HOLD), so that they do not repeat the end of a sentence
const TRIED = ["ja", "en"]; // the newer model was only tested between these two languages

export const canSpeak = ({ from, to }) => TRIED.includes(from) && TRIED.includes(to);

/** 16-bit sound from base64. */
export const toSamples = (base64) => new Int16Array(Uint8Array.from(atob(base64), (char) => char.charCodeAt(0)).buffer);

export class Spoken {
  #known = false; // whether it is known who speaks
  #heard = false; // these voices are played, not the one of the text
  #otherSpoke = 0; // when the voice of the text last said something

  /** `play(samples)` plays 16-bit, 24 kHz sound after what is already playing. */
  constructor(service, direction, play) {
    this.follow = new Follow((samples) => this.#heard && play(samples));
    this.sessions = KINDS.map((kind) => {
      const voice = (data) => {
        this.follow.add(kind, toSamples(data), Date.now());
        // Otherwise the very last words would wait for sound that never comes.
        setTimeout(() => this.follow.release(kind, Date.now()), 2 * Follow.HOLD);
      };
      const ignore = () => {};
      const on = { row: ignore, close: ignore, ready: ignore, reconnecting: ignore, fail: ignore, voice };
      return new Session(service, { ...direction, voice: NAMES[kind], guided: true }, on);
    });
  }

  /**
   * Takes sound of the voice that belongs to the text. Returns true when these voices are heard instead.
   * They are not while a connection is missing, or until somebody was heard long enough to choose a voice.
   * They never begin in the middle of a sentence.
   */
  replaces(samples) {
    const now = Date.now();
    const works = this.#known && this.sessions.every(({ socket }) => socket);
    this.#heard = works && (this.#heard || now - this.#otherSpoke > PAUSE_MS);
    if (samples.some((sample) => Math.abs(sample) > QUIET)) this.#otherSpoke = now;
    return this.#heard;
  }

  judged(from, score) {
    this.#known = true;
    this.follow.judged(from, score);
  }

  send(chunk) {
    for (const session of this.sessions) session.send(chunk);
  }

  stop() {
    for (const session of this.sessions) session.stop();
  }
}
