import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { BANDS, Cutter, People, features } from "../voices/speakers.js";
import { maleScore } from "../voices/male-female.js";
import { Timeline } from "../voices/timeline.js";

const RATE = 16000;
const sound = (seconds, strength) => Float32Array.from({ length: seconds * RATE }, (_, i) => Math.sin(i * 0.3) * strength);

/** Feeds sound in pieces of 100 ms, like the microphone. */
function cut(...parts) {
  const all = parts.flatMap((part) => [...part]);
  const cutter = new Cutter();
  const pieces = [];
  for (let i = 1600; i <= all.length; i += 1600) pieces.push(...cutter.add(Float32Array.from(all.slice(i - 1600, i)), i / 16));
  return pieces.map(({ from, to, samples }) => [Math.round(from), Math.round(to), samples.length / 16]);
}

test("finds speech between pauses, in loud and in quiet recordings", () => {
  for (const strength of [0.5, 0.003]) {
    const pieces = cut(sound(1, 0.0001), sound(1.5, strength), sound(1, 0.0001), sound(1, strength), sound(1, 0.0001));
    assert.deepEqual(pieces, [[1000, 2500, 1500], [3500, 4500, 1000]]);
  }
});

test("cuts long speech, joins short words and leaves out a single short sound", () => {
  assert.deepEqual(cut(sound(1, 0), sound(4, 0.3), sound(1, 0)), [[1000, 4000, 3000], [4000, 5000, 1000]]);
  assert.deepEqual(cut(sound(1, 0), sound(0.5, 0.3), sound(0.4, 0), sound(0.5, 0.3), sound(1, 0)), [[1000, 2400, 1000]]);
  assert.deepEqual(cut(sound(1, 0), sound(0.4, 0.3), sound(2, 0)), []);
});

test("prepares sound for the model: a tone is loudest in its own band", () => {
  const tone = Float32Array.from({ length: RATE }, (_, i) => Math.sin((2 * Math.PI * 1000 * i) / RATE));
  const result = features(tone);
  assert.equal(result.length, 98 * BANDS);
  const middle = result.slice(50 * BANDS, 51 * BANDS);
  const mel = (hertz) => 1127 * Math.log(1 + hertz / 700);
  const expected = ((mel(1000) - mel(20)) / (mel(8000) - mel(20))) * (BANDS + 1) - 1;
  assert.ok(Math.abs(middle.indexOf(Math.max(...middle)) - expected) <= 1);
});

const print = (...values) => Float64Array.from(values, (value) => value / Math.hypot(...values));
const spoken = (...prints) => {
  const people = new People();
  prints.forEach(([values, ms = 3000], i) => people.add({ from: i * 4000, to: i * 4000 + ms, spoken: ms, print: print(...values) }));
  return people.pieces.map(({ person }) => person);
};

test("gives the same person the same number", () => {
  assert.deepEqual(spoken([[1, 0, 0]], [[0, 1, 0]], [[1, 0.2, 0]], [[0.1, 1, 0.2]]), [1, 2, 1, 2]);
});

test("a short unknown sound introduces nobody, and is matched later", () => {
  assert.deepEqual(spoken([[1, 0, 0]], [[0, 1, 0], 1000]), [1, null]);
  assert.deepEqual(spoken([[1, 0, 0]], [[0, 1, 0], 1000], [[0, 1, 0.1]], [[0, 1, 0.2]]), [1, 2, 2, 2]);
});

test("two people who turn out to be one get one number", () => {
  // The first two are unlike each other, the third lies between them.
  assert.deepEqual(spoken([[1, 0.2]], [[-0.2, 1]], [[1, 0.8]], [[0.7, 1]], [[1, 1]]).slice(-3), [1, 1, 1]);
});

const talk = (...turns) => turns.map(([from, to, person]) => ({ from, to, person }));

test("learns how late the text is, and matches it to the speaker", () => {
  for (const late of [500, 2500, 4500]) {
    const timeline = new Timeline();
    timeline.pieces = talk([10_000, 12_000, 1], [12_300, 14_300, 2], [20_000, 22_000, 1]);
    const words = (end) => [{ time: end + late, length: 15, lang: "ja" }]; // about 2 s of speech
    timeline.measure(words(12_000)[0]);
    assert.ok(Math.abs(timeline.delay - late) < 100, `${timeline.delay}`);
    assert.deepEqual([12_000, 14_300, 22_000].map((end) => timeline.who(words(end))), [1, 2, 1]);
  }
});

test("names nobody when a line belongs to two people or to no known sound", () => {
  const timeline = new Timeline();
  timeline.pieces = talk([10_000, 11_000, 1], [11_000, 12_000, 2]);
  timeline.delays = [0];
  assert.equal(timeline.who([{ time: 12_000, length: 15, lang: "ja" }]), null);
  assert.equal(timeline.who([{ time: 30_000, length: 15, lang: "ja" }]), null);
  assert.equal(timeline.who([]), null);
});

test("knows whether a line was said by a man or a woman", () => {
  const timeline = new Timeline();
  timeline.pieces = [
    { from: 10_000, to: 12_000, person: null, male: 2 },
    { from: 12_000, to: 14_000, person: null, male: -2 },
  ];
  timeline.delays = [0];
  const line = (time) => [{ time, length: 15, lang: "ja" }];
  assert.ok(timeline.male(line(12_000)) > 0);
  assert.ok(timeline.male(line(14_000)) < 0);
  assert.equal(timeline.male(line(30_000)), null);
});

test("tells a male voice from a female one", async () => {
  // Voiceprints of two computer voices, made by voiceprint.onnx.
  const { man, woman } = JSON.parse(await readFile(new URL("voiceprints.json", import.meta.url), "utf8"));
  assert.ok(maleScore(man) > 1, `${maleScore(man)}`);
  assert.ok(maleScore(woman) < -1, `${maleScore(woman)}`);
});
