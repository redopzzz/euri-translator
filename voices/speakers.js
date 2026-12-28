// Tells voices apart: finds where someone speaks, turns each piece of speech into a
// "voiceprint" (a list of numbers that is similar for the same person), and groups similar ones.
// This file has no connection to the page or to the model, so it can be tested alone.

const RATE = 16000;

/* ---------- Finding speech ---------- */

const FRAME = 320; // 20 ms
const FLOOR_FRAMES = 500; // the quietest moments of the last 10 s show how loud the background is
const ABOVE_FLOOR = 8; // speech is this many dB louder than the background
const QUIETEST = -70; // dB: below this nobody is speaking, even far from the microphone
const PAUSE = 12; // frames of quiet that end a piece
const LONG_PAUSE = 35; // the same while the piece is still too short to say much about the voice
const LONGEST = 3 * RATE; // cut long speech, because the speaker may change without a pause
const SHORTEST = 0.8 * RATE;

/** Cuts the microphone sound into pieces of speech. */
export class Cutter {
  levels = [];
  piece = []; // spoken frames of the current piece
  from = 0; // ms
  to = 0;
  quiet = 0; // frames since the last spoken one
  rest = new Float32Array(0);

  /** Pieces have at most `longest` samples of speech. */
  constructor(longest = LONGEST) {
    this.longest = longest;
  }

  /** Takes sound that ended at `time` (ms). Returns the finished pieces: { from, to, samples }. */
  add(samples, time) {
    const all = new Float32Array(this.rest.length + samples.length);
    all.set(this.rest);
    all.set(samples, this.rest.length);
    const done = [];
    let at = 0;
    for (; at + FRAME <= all.length; at += FRAME) {
      const end = time - ((all.length - at - FRAME) / RATE) * 1000;
      const piece = this.#frame(all.slice(at, at + FRAME), end);
      if (piece) done.push(piece);
    }
    this.rest = all.slice(at);
    return done;
  }

  #frame(frame, end) {
    const level = 10 * Math.log10(frame.reduce((sum, value) => sum + value * value, 0) / FRAME + 1e-10);
    this.levels.push(level);
    if (this.levels.length > FLOOR_FRAMES) this.levels.shift();
    const floor = [...this.levels].sort((a, b) => a - b)[Math.floor(this.levels.length / 10)];
    const speaking = level > Math.max(QUIETEST, floor + ABOVE_FLOOR);
    if (speaking) {
      if (!this.piece.length) this.from = end - 20;
      this.piece.push(frame);
      this.to = end;
      this.quiet = 0;
    } else if (this.piece.length) {
      this.quiet++;
    }
    const length = this.piece.length * FRAME;
    const finished = length >= this.longest || (this.piece.length && this.quiet >= (length < SHORTEST ? LONG_PAUSE : PAUSE));
    if (!finished) return null;
    const samples = new Float32Array(length);
    this.piece.forEach((part, i) => samples.set(part, i * FRAME));
    this.piece = [];
    return length < SHORTEST ? null : { from: this.from, to: this.to, samples };
  }
}

/* ---------- Preparing sound for the voiceprint model ---------- */

// 80 log-mel bands, 25 ms windows every 10 ms, computed like Kaldi: the model was trained on these.
const WINDOW = 400;
const STEP = 160;
const FFT = 512;
export const BANDS = 80;
const mel = (hertz) => 1127 * Math.log(1 + hertz / 700);
const LOWEST = mel(20);
const GAP = (mel(RATE / 2) - LOWEST) / (BANDS + 1);
const SHAPE = Float64Array.from({ length: WINDOW }, (_, i) => (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (WINDOW - 1))) ** 0.85);
const COS = Float64Array.from({ length: FFT / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / FFT));
const SIN = Float64Array.from({ length: FFT / 2 }, (_, i) => -Math.sin((2 * Math.PI * i) / FFT));
const REVERSED = Uint16Array.from({ length: FFT }, (_, i) => parseInt([...i.toString(2).padStart(9, "0")].reverse().join(""), 2));
const FILTERS = Array.from({ length: BANDS }, (_, band) => {
  const weights = [];
  for (let bin = 0; bin < FFT / 2; bin++) {
    const position = (mel((bin * RATE) / FFT) - LOWEST) / GAP - band;
    const weight = Math.min(position, 2 - position);
    if (weight > 0) weights.push([bin, weight]);
  }
  return weights;
});

/** Returns the features of all windows one after another. */
export function features(samples) {
  const count = Math.max(0, Math.floor((samples.length - WINDOW) / STEP) + 1);
  const result = new Float32Array(count * BANDS);
  const re = new Float64Array(FFT);
  const im = new Float64Array(FFT);
  for (let t = 0; t < count; t++) {
    const part = samples.subarray(t * STEP, t * STEP + WINDOW);
    const mean = part.reduce((sum, value) => sum + value, 0) / WINDOW;
    re.fill(0);
    im.fill(0);
    for (let i = 0; i < WINDOW; i++) re[REVERSED[i]] = (part[i] - mean - 0.97 * (part[i ? i - 1 : 0] - mean)) * SHAPE[i];
    for (let size = 2; size <= FFT; size *= 2) {
      for (let start = 0; start < FFT; start += size) {
        for (let j = 0; j < size / 2; j++) {
          const [c, s] = [COS[(j * FFT) / size], SIN[(j * FFT) / size]];
          const [a, b] = [start + j, start + j + size / 2];
          const x = re[b] * c - im[b] * s;
          const y = re[b] * s + im[b] * c;
          re[b] = re[a] - x;
          im[b] = im[a] - y;
          re[a] += x;
          im[a] += y;
        }
      }
    }
    FILTERS.forEach((weights, band) => {
      let energy = 0;
      for (const [bin, weight] of weights) energy += weight * (re[bin] ** 2 + im[bin] ** 2);
      result[t * BANDS + band] = Math.log(Math.max(energy, 1.1920929e-7));
    });
  }
  return result;
}

/* ---------- Grouping pieces by person ---------- */

const SAME = 0.5; // at least this similar to a person's average voiceprint (1 is identical)
const MERGE = 0.65; // two "people" this similar are one person
const ENOUGH = 1900; // ms of speech that a piece needs to introduce a new person
const MOST_PIECES = 400;

/** Groups voiceprints by person. Corrects earlier pieces when more speech makes it clearer. */
export class People {
  pieces = []; // { from, to, spoken, print, person } where person is a number, or null when not clear
  next = 1;

  add({ from, to, spoken, print }) {
    const piece = { from, to, spoken, print, person: null };
    const people = this.list();
    const best = closest(people, print);
    if (best && best.similarity >= SAME) piece.person = best.person;
    else if (spoken >= ENOUGH) piece.person = this.next++;
    this.pieces.push(piece);
    if (this.pieces.length > MOST_PIECES) this.pieces.shift();
    this.#correct();
  }

  /** The average voiceprint of the person who sounds like `print`, or null for a stranger. */
  known(print) {
    const best = closest(this.list(), print);
    return best?.similarity >= SAME ? best.print : null;
  }

  /** Every person with the average of their voiceprints: { person, count, print }. */
  list() {
    const sums = new Map();
    for (const { person, print, spoken } of this.pieces) {
      if (person === null) continue;
      const sum = sums.get(person) ?? sums.set(person, { person, count: 0, print: new Float64Array(print.length) }).get(person);
      print.forEach((value, i) => (sum.print[i] += value * spoken));
      sum.count++;
    }
    for (const sum of sums.values()) {
      const length = Math.hypot(...sum.print);
      sum.print = sum.print.map((value) => value / length);
    }
    return [...sums.values()];
  }

  #correct() {
    for (let round = 0; round < 3; round++) {
      const people = this.list();
      const twins = people
        .flatMap((a, i) => people.slice(i + 1).map((b) => ({ a, b, similarity: dot(a.print, b.print) })))
        .sort((x, y) => y.similarity - x.similarity)[0];
      if (twins?.similarity >= MERGE) {
        const [keep, drop] = [twins.a.person, twins.b.person].sort((x, y) => x - y);
        for (const piece of this.pieces) if (piece.person === drop) piece.person = keep;
        continue;
      }
      const alone = new Set(people.filter(({ count }) => count === 1).map(({ person }) => person));
      let changed = false;
      for (const piece of this.pieces) {
        if (alone.has(piece.person)) continue;
        const best = closest(people, piece.print);
        const person = best?.similarity >= SAME ? best.person : null;
        changed ||= person !== piece.person;
        piece.person = person;
      }
      if (!changed) return;
    }
  }
}

const dot = (a, b) => a.reduce((sum, value, i) => sum + value * b[i], 0);

function closest(people, print) {
  let best = null;
  for (const { person, print: average } of people) {
    const similarity = dot(average, print);
    if (!best || similarity > best.similarity) best = { person, similarity, print: average };
  }
  return best;
}
