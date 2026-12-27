// Keeps the spoken translation as high or low as the person who is speaking. Google copies the
// speaker's voice, but sometimes gives a man a woman's voice, or changes it halfway.
// This file has no connection to the page or to the model, so it can be tested alone.

const RATE = 8000; // enough to hear the pitch, and four times less work
const LOWEST = 70; // hertz: from a deep man to an excited woman
const HIGHEST = 420;
const WINDOW = 0.04 * RATE;
const CLEAR = 0.65; // how regular a sound must be to have a pitch (1 is a perfect tone)
const SILENT = 0.0003; // of 1: below this there is nothing to measure

// Lets through only the low part of the sound (below about 900 hertz), where the pitch is easy to see.
const LOW = Float32Array.from({ length: 33 }, (_, i) => {
  const x = (2 * 900 * (i - 16)) / RATE;
  return ((i === 16 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x)) * (0.54 - 0.46 * Math.cos((2 * Math.PI * i) / 32)) * 1800) / RATE;
});

export function median(values) {
  return values.length ? [...values].sort((a, b) => a - b)[values.length >> 1] : null;
}

/** Keeps every `step`-th sample, each the average of its neighbours. */
function thin(samples, step) {
  return Float32Array.from({ length: Math.floor(samples.length / step) }, (_, i) => {
    let sum = 0;
    for (let j = 0; j < step; j++) sum += samples[i * step + j];
    return sum / step;
  });
}

const loudness = (samples) => Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length);

/** The pitch of 40 ms of sound at 8 kHz in hertz, or null when it has none (quiet, "s", noise). */
function pitchOf(sound) {
  if (loudness(sound) < SILENT) return null;
  const frame = new Float32Array(sound.length - LOW.length + 1);
  for (let i = 0; i < frame.length; i++) for (let j = 0; j < LOW.length; j++) frame[i] += sound[i + j] * LOW[j];
  // How much the sound resembles itself when moved by each possible length of one vibration.
  const first = Math.floor(RATE / HIGHEST);
  const last = Math.ceil(RATE / LOWEST);
  const alike = [];
  for (let lag = first - 1; lag <= last + 1; lag++) {
    let product = 0;
    let power = 1e-9;
    for (let i = 0; i + lag < frame.length; i++) {
      product += frame[i] * frame[i + lag];
      power += frame[i] ** 2 + frame[i + lag] ** 2;
    }
    alike.push((2 * product) / power);
  }
  const peaks = [];
  for (let i = 1; i < alike.length - 1; i++) {
    if (alike[i] >= CLEAR && alike[i] >= alike[i - 1] && alike[i] > alike[i + 1]) peaks.push(i);
  }
  if (!peaks.length) return null;
  // Two vibrations look as regular as one, so take the first peak that is about as good as the best.
  const best = Math.max(...peaks.map((i) => alike[i]));
  const i = peaks.find((peak) => alike[peak] >= best * 0.92);
  const [before, at, after] = [alike[i - 1], alike[i], alike[i + 1]];
  return RATE / (first - 1 + i + (before - after) / (2 * (before - 2 * at + after)));
}

/** The usual pitch of a recording at 24 kHz, for tests. */
export function pitchOfVoice(samples) {
  const sound = thin(samples, OUT / RATE);
  const found = [];
  for (let at = 0; at + WINDOW <= sound.length; at += WINDOW / 2) found.push(pitchOf(sound.subarray(at, at + WINDOW)));
  return median(found.filter(Boolean));
}

/* ---------- The person speaking ---------- */

const REMEMBER_MS = 5 * 60_000;
const FAINTER = 0.2; // sound this much weaker than the loudest is not the speaker, but an echo or somebody far away
const LOUDEST_MS = 10_000;
const ENOUGH = 15; // measurements, each 20 ms
const LATEST = 10; // pieces of speech (up to 3 s each) that show how high a person speaks
const LATE_MS = [3000, 500]; // the text of a line arrives this long after its sound, at most and at least

/** Remembers how high the voice at the microphone was at each moment. */
export class Ears {
  heard = []; // { time, hertz, level }

  /** Takes 100 ms of microphone sound (16 kHz, 16-bit) that ended at `time`. */
  add(samples, time) {
    const sound = thin(Float32Array.from(samples, (value) => value / 32768), 2);
    for (let at = 0; at + WINDOW <= sound.length; at += WINDOW / 2) {
      const frame = sound.subarray(at, at + WINDOW);
      const hertz = pitchOf(frame);
      if (hertz) this.heard.push({ time: time - ((sound.length - at) / RATE) * 1000, hertz, level: loudness(frame) });
    }
    while (this.heard[0]?.time < time - REMEMBER_MS) this.heard.shift();
  }

  /** The usual pitch during these times ({ from, to } in ms), or null when there was too little speech. */
  pitch(times) {
    const found = this.heard.filter(({ time }) => times.some(({ from, to }) => time >= from && time <= to));
    let loudest = 0;
    for (const { time, level } of found) if (time > found.at(-1).time - LOUDEST_MS) loudest = Math.max(loudest, level);
    const clear = found.filter(({ level }) => level >= loudest * FAINTER);
    return clear.length >= ENOUGH ? median(clear.map(({ hertz }) => hertz)) : null;
  }

  /**
   * How high the person speaks whose words are in `row`, or null when not known. Uses all recent speech
   * of that person when `timeline` (see timeline.js) knows who it is, and otherwise the sound of the line.
   */
  speaker(row, timeline) {
    if (!row?.words) return null;
    const person = timeline?.who(row.words) ?? null;
    const pieces = person === null ? [] : timeline.pieces.filter((piece) => piece.person === person).slice(-LATEST);
    return this.pitch(pieces) ?? this.pitch([{ from: row.startedAt - LATE_MS[0], to: row.heardAt - LATE_MS[1] }]);
  }
}

/* ---------- The translated voice ---------- */

const OUT = 24000; // Google's voice: 24 kHz
const STEP = 0.01 * OUT; // measure the pitch every 10 ms
const LOOK = 0.04 * OUT;
const UNVOICED = 0.005 * OUT; // length of the pieces of sounds without a pitch
const MARGIN = Math.ceil((OUT / LOWEST) * 2.5); // sound needed around a piece
const QUIET = 0.003; // of 1: Google is not speaking
const PAUSE = 25; // quiet measurements that end a phrase
const SURE = 20; // measurements with a pitch before a phrase may start
const LONGEST_WAIT = 0.5 * OUT;
const NEWEST = 150; // measurements that show how high Google's voice is now
const CLOSE = 1.15; // a smaller difference sounds like the same voice, so leave it untouched
const MOST = 2;
const THROAT = 0.28; // voices with twice the pitch come from a throat about 20% shorter (2 ** 0.28)

/** Moves a voice to the pitch `target` (hertz), at the same speed. Null leaves it as it is. */
export class SteadyVoice {
  target = null;
  input = new Float32Array(0); // not yet spoken sound; index 0 is sample number `start`
  start = 0;
  measured = 0; // sound before this sample number has a known pitch
  pitches = []; // of each 10 ms step from `firstStep` on
  firstStep = 0;
  own = []; // Google's latest pitches in this phrase
  quiet = PAUSE; // the first sound starts a phrase
  from = 0; // start of the phrase
  waiting = false; // for enough sound to know the pitch of this phrase
  mark = 0; // middle of the piece of input that was used last
  spoken = 0; // middle of the next piece of output
  output = new Float32Array(0); // unfinished; index 0 is sample number `done`
  done = 0;

  /** Takes the next sound (24 kHz) and returns what is ready to be played. */
  add(samples) {
    const input = new Float32Array(this.input.length + samples.length);
    input.set(this.input);
    input.set(samples, this.input.length);
    this.input = input;
    const parts = [];
    const end = () => this.start + this.input.length;
    while (this.measured + LOOK <= end()) {
      if (this.#measure()) parts.push(this.#speak(this.from)); // finish the old phrase with its own pitch
      if (this.waiting && (this.own.length >= SURE || this.measured - this.from >= LONGEST_WAIT)) this.waiting = false;
      if (!this.waiting) parts.push(this.#speak(this.measured));
    }
    return join(parts);
  }

  /** Returns the rest. Call it when no more sound comes for a while. */
  flush() {
    const end = this.start + this.input.length;
    const rest = this.add(new Float32Array(LOOK + MARGIN));
    const last = this.#speak(end + MARGIN, true);
    const all = join([rest, last]).slice(0, Math.max(0, end - this.done + rest.length + last.length));
    Object.assign(this, new SteadyVoice(), { target: this.target });
    return all;
  }

  /** Measures the next 10 ms. Returns true when a new phrase starts there. */
  #measure() {
    const at = this.measured - this.start;
    const frame = thin(this.input.subarray(at, at + LOOK), OUT / RATE);
    const hertz = pitchOf(frame);
    const silent = loudness(frame) < QUIET;
    this.pitches.push(hertz);
    this.measured += STEP;
    const starts = !silent && this.quiet >= PAUSE;
    this.quiet = silent ? this.quiet + 1 : 0;
    if (starts) {
      this.own = [];
      this.from = this.measured - STEP;
      this.waiting = this.target !== null;
    }
    if (hertz) this.own = [...this.own, hertz].slice(-NEWEST);
    return starts;
  }

  get ratio() {
    if (!this.target || this.own.length < SURE / 2) return 1;
    const ratio = Math.min(MOST, Math.max(1 / MOST, this.target / median(this.own)));
    return Math.max(ratio, 1 / ratio) < CLOSE ? 1 : ratio;
  }

  /** Length of one vibration at a sample number, or null without a pitch. */
  #vibration(sample) {
    const hertz = this.pitches[Math.floor((sample - LOOK / 2) / STEP) - this.firstStep];
    return hertz ? OUT / hertz : null;
  }

  /**
   * Speaks the input up to `until`. It cuts the voice into single vibrations and puts them closer
   * together (higher) or further apart (lower), repeating or leaving out some to keep the speed (PSOLA).
   */
  #speak(until, all = false) {
    const ratio = this.ratio;
    const limit = Math.min(until, this.measured, this.start + this.input.length) - (all ? 0 : MARGIN);
    while (this.spoken < limit) {
      // The cut that is closest to the place where the next piece goes.
      let vibration = this.#vibration(this.mark);
      for (;;) {
        const next = this.#nextMark(vibration);
        if (Math.abs(next - this.spoken) >= Math.abs(this.mark - this.spoken)) break;
        this.mark = next;
        vibration = this.#vibration(next);
      }
      const length = vibration ?? UNVOICED;
      const throat = vibration ? ratio ** THROAT : 1;
      const half = length / throat;
      const volume = vibration ? Math.sqrt(throat / ratio) : 1;
      this.#place(half, throat, volume);
      this.spoken += vibration ? length / ratio : length;
    }
    // Later pieces cannot reach back further than this.
    const ready = all ? this.output.length : Math.max(0, Math.floor(this.spoken) - MARGIN - this.done);
    const result = this.output.slice(0, ready);
    this.output = this.output.slice(ready);
    this.done += result.length;
    this.#forget();
    return result;
  }

  /** The next cut: one vibration later, at its strongest point, so that the pieces fit together. */
  #nextMark(vibration) {
    if (!vibration) return this.mark + UNVOICED;
    const reach = Math.floor(vibration * 0.2);
    const middle = Math.round(this.mark + vibration);
    let best = middle;
    let most = -Infinity;
    for (let sample = middle - reach; sample <= middle + reach; sample++) {
      const value = this.input[sample - this.start] ?? 0;
      if (value > most) [best, most] = [sample, value];
    }
    return best;
  }

  /** Adds the piece around `mark` to the output around `spoken`, faded at both sides. */
  #place(half, throat, volume) {
    const first = Math.max(this.done, Math.ceil(this.spoken - half));
    const last = Math.floor(this.spoken + half);
    if (last - this.done >= this.output.length) {
      const output = new Float32Array(last - this.done + OUT / 10);
      output.set(this.output);
      this.output = output;
    }
    for (let sample = first; sample <= last; sample++) {
      const away = sample - this.spoken;
      const at = this.mark + away * throat - this.start;
      const left = Math.floor(at);
      const value = (this.input[left] ?? 0) * (left + 1 - at) + (this.input[left + 1] ?? 0) * (at - left);
      this.output[sample - this.done] += value * volume * (0.5 + 0.5 * Math.cos((Math.PI * away) / half));
    }
  }

  #forget() {
    const steps = Math.floor((Math.min(this.mark, this.measured) - MARGIN) / STEP) - this.firstStep;
    if (steps < 100) return;
    this.pitches.splice(0, steps);
    this.firstStep += steps;
    const start = this.firstStep * STEP;
    this.input = this.input.slice(start - this.start);
    this.start = start;
  }
}

function join(parts) {
  const all = new Float32Array(parts.reduce((sum, { length }) => sum + length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}
