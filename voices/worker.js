// Runs the voiceprint model away from the page, so that the live text never waits for it.
// Takes { samples, time } and answers with every known piece of
// speech, { from, to, person }, and every person, { person, count, print }.
// With `judge`, it also answers early whether a man or a woman speaks: { judged: { from, score } }.

import * as ort from "./ort.js";
import { maleScore } from "./male-female.js";
import { BANDS, Cutter, People, features } from "./speakers.js";

ort.env.wasm.numThreads = 1; // more threads need special website settings that GitHub Pages lacks
ort.env.wasm.wasmPaths = { wasm: new URL("ort-wasm-simd-threaded.wasm", import.meta.url).href };

const EARLY = 1.6 * 16000; // the first 1.6 s of 79 test voices said the same about man or woman as 7 s

const cutter = new Cutter();
const early = new Cutter(EARLY);
const people = new People();
const model = ort.InferenceSession.create(new URL("voiceprint.onnx", import.meta.url).href);
model.catch((error) => postMessage({ failed: error.message }));

let queue = Promise.resolve();
onmessage = ({ data: { samples, time, judge } }) => {
  const sound = Float32Array.from(new Int16Array(samples), (value) => value / 32768);
  if (judge) for (const piece of early.add(sound, time)) queue = queue.then(() => judgeVoice(piece)).catch(() => {});
  for (const piece of cutter.add(sound, time)) queue = queue.then(() => recognize(piece)).catch(() => {});
};

async function voiceprint(samples) {
  const session = await model;
  const input = features(samples);
  const feeds = { feats: new ort.Tensor("float32", input, [1, input.length / BANDS, BANDS]) };
  const { embedding } = await session.run(feeds);
  return Float64Array.from(embedding.data);
}

/** When it sounds like somebody who spoke before, everything heard from that person counts. */
async function judgeVoice({ from, samples }) {
  const print = await voiceprint(samples);
  postMessage({ judged: { from, score: maleScore(people.known(print) ?? print) } });
}

async function recognize({ from, to, samples }) {
  people.add({ from, to, spoken: samples.length / 16, print: await voiceprint(samples) });
  postMessage({ pieces: people.pieces.map(({ from, to, person }) => ({ from, to, person })), people: people.list() });
}
