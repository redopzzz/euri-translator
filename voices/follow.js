// Speaks each translation in a man's or a woman's voice, like the person who is speaking.
// Google cannot change the voice of a connection, so two connections translate the same speech, one
// with a man's voice and one with a woman's. This plays the one that fits and leaves out the other.

export const KINDS = ["man", "woman"];

const RATE = 24000;
const FRAME = RATE / 20; // 50 ms
export const QUIET = 300; // of 32768: Google's voice is not speaking
const PAUSE = 3; // frames of quiet between two words, or two sentences
const LONG_PAUSE = 10; // a pause between two sentences for sure
// Google translates the first words of a new speaker 2.5 to 4.5 s after they start, and is done with the
// speaker before by then (measured 2026-12-28 with 12 changes). So from the first moment on, the voice
// changes at the next pause, and at the last moment also without one.
const SOONEST = 2200;
const LATEST = 4500;
const HOLD = 800; // ms that everything waits, so that it is known in time who speaks
const SURE = 0.5; // a score (see male-female.js) beyond this is enough by itself
const NEAR = 1500; // ms: the two connections reach the same pause at most this far apart
const SAME = 250; // ms: near enough to not look for a better pause
const KEPT = 8000 / 50; // frames of the other voice that are kept, to start it where this one stops

export class Follow {
  static HOLD = HOLD;
  #changes = []; // { from, kind }: who speaks, from when on. The first one is the next to come.
  #current = null; // who speaks, as far as the voice has followed
  #last = null; // who speaks, as far as it is known
  #doubt = null; // a weak sign of a change
  #heard = KINDS[0]; // until the first speaker is known, one voice is as good as the other
  #stopped = null; // { at, cut }: the voice that is heard has stopped there, and the other one has not begun
  #seen = null; // the change that was last looked at
  #late = false; // whether it was known too late
  #behind = 0; // frames that are played later than they came
  #streams = Object.fromEntries(KINDS.map((kind) => [kind, { waiting: [], frames: [], quiet: LONG_PAUSE, start: 0, end: 0 }]));

  /** `play(samples)` plays 16-bit, 24 kHz sound after what is already playing. */
  constructor(play) {
    this.play = play;
  }

  /** Takes the score of a piece of speech that started at `from` (ms), in order. */
  judged(from, score) {
    const kind = score > 0 ? "man" : "woman";
    const doubt = this.#doubt;
    this.#doubt = null;
    if (kind === this.#last) return;
    // The first speaker, a clear voice, or two weak signs in a row.
    if (this.#last && Math.abs(score) <= SURE && doubt === null) {
      this.#doubt = from;
      return;
    }
    this.#changes.push({ from: doubt ?? from, kind });
    this.#last = kind;
  }

  /**
   * Takes sound of the connection with a man's or a woman's voice (`name`) that arrived at `now` (ms), and
   * plays what has waited long enough. Google sends sound all the time, also while nobody speaks.
   */
  add(name, samples, now) {
    this.#streams[name].waiting.push({ samples, time: now });
    this.release(name, now);
  }

  /** Plays what has waited long enough. */
  release(name, now) {
    const stream = this.#streams[name];
    const parts = [];
    while (stream.waiting[0]?.time <= now - HOLD) {
      const { samples: sound, time } = stream.waiting.shift();
      for (let at = 0; at < sound.length; at += FRAME) {
        parts.push(...this.#next(name, sound.subarray(at, at + FRAME), time + (at / RATE) * 1000));
      }
    }
    if (!parts.length) return;
    const all = new Int16Array(parts.reduce((sum, { length }) => sum + length, 0));
    parts.reduce((at, part) => (all.set(part, at), at + part.length), 0);
    this.play(all);
  }

  /** Takes 50 ms of a voice. Returns the pieces of sound to play now. */
  #next(name, sound, time) {
    const stream = this.#streams[name];
    const quiet = !sound.some((sample) => Math.abs(sample) > QUIET);
    if (!quiet && stream.quiet >= LONG_PAUSE) stream.start = time;
    if (!quiet) stream.end = time;
    stream.quiet = quiet ? stream.quiet + 1 : 0;
    stream.frames.push({ sound, time, quiet });
    if (stream.frames.length > KEPT) stream.frames.shift();

    if (!this.#stopped && name === this.#heard) this.#stop(stream, time);
    if (this.#stopped) return this.#begin();
    if (name !== this.#heard) return [];
    if (this.#behind && stream.quiet > PAUSE) {
      this.#behind--; // a shorter pause makes up for a late start
      return [];
    }
    return [sound];
  }

  /** Stops the voice that is heard, if somebody else speaks and it is time. */
  #stop(stream, time) {
    if (this.#current === null && this.#changes.length) {
      this.#current = this.#heard;
      if (this.#changes[0].kind !== this.#heard) this.#stopped = { at: time, cut: true }; // the first speaker
      return;
    }
    while (this.#changes[0]?.kind === this.#current) this.#changes.shift();
    // Somebody spoke in between without being translated here, for example in the other language, and is done.
    while (this.#changes[1] && time - this.#changes[1].from >= LATEST) this.#changes.splice(0, 2);
    const [change] = this.#changes;
    if (!change) return;
    // Known too late: the new speaker's sentence has begun in the other voice, so it also ends in it.
    if (this.#seen !== change) this.#late = !stream.quiet && stream.start >= change.from + SOONEST;
    this.#seen = change;
    const age = time - change.from;
    const pause = stream.quiet >= (this.#late ? LONG_PAUSE : PAUSE);
    if (pause ? age >= SOONEST : age >= LATEST && !this.#late) this.#stopped = { at: pause ? stream.end : time, cut: !pause };
  }

  /** Begins the other voice where this one has stopped, so that no words are lost. Returns its sound so far. */
  #begin() {
    const { at, cut } = this.#stopped;
    const name = KINDS.find((kind) => kind !== this.#heard);
    const { frames } = this.#streams[name];
    const now = frames.at(-1)?.time ?? 0;
    // The same pause of the other voice: the nearest one, better a long one.
    const pauses = [];
    let quiet = 0;
    frames.forEach((frame, i) => {
      quiet = frame.quiet ? quiet + 1 : 0;
      const away = Math.abs(frame.time - quiet * 50 - at);
      if (quiet === PAUSE && away <= NEAR) pauses.push({ from: i, away, rank: away });
      if (quiet === LONG_PAUSE && pauses.at(-1)?.from === i - LONG_PAUSE + PAUSE) pauses.at(-1).rank -= NEAR;
    });
    const best = pauses.sort((a, b) => a.rank - b.rank)[0];
    if (!cut && now < at + NEAR && !(best?.away <= SAME)) return []; // the pause may still come
    let from = best?.from ?? frames.findIndex(({ time }) => time >= at);
    if (from < 0) return [];
    while (frames[from]?.quiet) from++;
    const sounds = frames.slice(from).map(({ sound }) => sound);
    this.#behind += sounds.length;
    this.#heard = this.#current = name;
    this.#stopped = null;
    return sounds;
  }
}
