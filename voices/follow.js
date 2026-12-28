// Speaks each translation in a man's or a woman's voice, like the person who is speaking.
// Google cannot change the voice of a connection, so two connections translate the same speech, one
// with a man's voice and one with a woman's. This plays the one that fits and leaves out the other.

export const KINDS = ["man", "woman"];

const RATE = 24000;
const FRAME = RATE / 20; // 50 ms
const QUIET = 300; // of 32768: Google's voice is not speaking
const PAUSE = 3; // frames of quiet between two sentences
// Google translates the first words of a new speaker 2.5 to 4.5 s after they start, and is done with the
// speaker before by then (measured 2026-12-28 with 12 changes). So from the first moment on, the voice
// changes at the next pause, and at the last moment also without one.
const SOONEST = 2200;
const LATEST = 4500;
const SURE = 0.7; // a score (see male-female.js) beyond this is enough by itself

export class Follow {
  #changes = []; // { from, kind }: who speaks, from when on
  #doubt = null; // a weak sign of a change
  #streams = Object.fromEntries(KINDS.map((kind) => [kind, { kind: null, next: 0, quiet: PAUSE }]));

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

  /** Takes sound of the connection with a man's or a woman's voice (`name`) that arrived at `time` (ms). */
  add(name, samples, time) {
    const stream = this.#streams[name];
    const parts = [];
    for (let at = 0; at < samples.length; at += FRAME) {
      const frame = samples.subarray(at, at + FRAME);
      stream.quiet = frame.some((sample) => Math.abs(sample) > QUIET) ? 0 : stream.quiet + 1;
      this.#move(stream, time + (at / RATE) * 1000);
      // Until the first speaker is known, one voice is as good as the other.
      if ((stream.kind ?? KINDS[0]) === name) parts.push(frame);
    }
    if (!parts.length) return;
    const all = new Int16Array(parts.reduce((sum, { length }) => sum + length, 0));
    parts.reduce((at, part) => (all.set(part, at), at + part.length), 0);
    this.play(all);
  }

  #move(stream, time) {
    for (let change; (change = this.#changes[stream.next]); stream.next++) {
      const late = time - change.from;
      if (stream.kind !== null && (late < SOONEST || (late < LATEST && stream.quiet < PAUSE))) return;
      stream.kind = change.kind;
    }
  }
}
