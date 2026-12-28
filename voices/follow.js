// Speaks each translation in a man's or a woman's voice, like the person who is speaking.
// Google cannot change the voice of a connection, so two connections translate the same speech, one
// with a man's voice and one with a woman's. This plays the one that fits and leaves out the other.

export const KINDS = ["man", "woman"];

const RATE = 24000;
const FRAME = RATE / 20; // 50 ms
const QUIET = 300; // of 32768: Google's voice is not speaking
const PAUSE = 3; // frames of quiet between two words, or two sentences
const LONG_PAUSE = 10; // a pause between two sentences for sure
// Google translates the first words of a new speaker 2.5 to 4.5 s after they start, and is done with the
// speaker before by then (measured 2026-12-28 with 12 changes). So from the first moment on, the voice
// changes at the next pause, and at the last moment also without one.
const SOONEST = 2200;
const LATEST = 4500;
const HOLD = 800; // ms that everything waits, so that it is known in time who speaks
const SURE = 0.5; // a score (see male-female.js) beyond this is enough by itself

export class Follow {
  #changes = []; // { from, kind }: who speaks, from when on
  #doubt = null; // a weak sign of a change
  #held = []; // the start of a new voice, while the voice before still speaks
  #speaking = null; // the voice that is played now
  #behind = 0; // frames that are played later than they came
  #streams = Object.fromEntries(KINDS.map((kind) => [kind, { kind: null, next: 0, quiet: LONG_PAUSE, start: 0, seen: null, late: false, waiting: [] }]));

  /** `play(samples)` plays 16-bit, 24 kHz sound after what is already playing. */
  constructor(play) {
    this.play = play;
  }

  /** Takes the score of a piece of speech that started at `from` (ms), in order. */
  judged(from, score) {
    const kind = score > 0 ? "man" : "woman";
    const doubt = this.#doubt;
    this.#doubt = null;
    if (kind === this.#changes.at(-1)?.kind) return;
    // The first speaker, a clear voice, or two weak signs in a row.
    if (!this.#changes.length || Math.abs(score) > SURE || doubt) this.#changes.push({ from: doubt ?? from, kind });
    else this.#doubt = from;
  }

  /**
   * Takes sound of the connection with a man's or a woman's voice (`name`) that arrived at `now` (ms), and
   * plays what has waited long enough. Google sends sound all the time, also while nobody speaks.
   */
  add(name, samples, now) {
    const stream = this.#streams[name];
    stream.waiting.push({ samples, time: now });
    while (stream.waiting[0]?.time <= now - HOLD) this.#release(name, stream, stream.waiting.shift());
  }

  #release(name, stream, { samples, time }) {
    const parts = [];
    for (let at = 0; at < samples.length; at += FRAME) {
      const frame = samples.subarray(at, at + FRAME);
      const moment = time + (at / RATE) * 1000;
      const quiet = !frame.some((sample) => Math.abs(sample) > QUIET);
      if (!quiet && stream.quiet >= LONG_PAUSE) stream.start = moment;
      stream.quiet = quiet ? stream.quiet + 1 : 0;
      this.#move(stream, moment);
      if (!this.#isHeard(name)) continue;
      const both = this.#isHeard(KINDS.find((kind) => kind !== name));
      if (both && name !== this.#speaking) {
        if (!quiet || this.#held.length) this.#held.push(frame); // the two never speak at the same time
        continue;
      }
      this.#speaking = name;
      if (!both && this.#held.length) {
        parts.push(...this.#held);
        this.#behind += this.#held.length;
        this.#held = [];
      }
      if (this.#behind && stream.quiet > PAUSE) this.#behind--; // a shorter pause makes up for the wait
      else parts.push(frame);
    }
    if (!parts.length) return;
    const all = new Int16Array(parts.reduce((sum, { length }) => sum + length, 0));
    parts.reduce((at, part) => (all.set(part, at), at + part.length), 0);
    this.play(all);
  }

  /** Whether it is this voice's turn. Until the first speaker is known, one is as good as the other. */
  #isHeard(name) {
    return (this.#streams[name].kind ?? KINDS[0]) === name;
  }

  /** Changes the kind of voice that is heard at this moment of a stream, when it is time. */
  #move(stream, time) {
    for (let change; (change = this.#changes[stream.next]); stream.next++) {
      const age = time - change.from;
      // Known too late: the new speaker's sentence has begun in the other voice, so it also ends in it.
      if (stream.seen !== change) stream.late = !stream.quiet && stream.start >= change.from + SOONEST;
      stream.seen = change;
      const ready = stream.late
        ? stream.quiet >= LONG_PAUSE
        : age >= LATEST || (age >= SOONEST && stream.quiet >= PAUSE);
      if (stream.kind !== null && !ready) return;
      stream.kind = change.kind;
    }
  }
}
