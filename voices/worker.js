// Runs the voiceprint model away from the page, so that the live text never waits for it.
// Takes { samples, time } and answers with every known piece of
// speech, { from, to, person, male }, and every person, { person, count, print }.

import * as ort from "./ort.js";
import { maleScore } from "./male-female.js";
import { BANDS, Cutter, People, features } from "./speakers.js";

ort.env.wasm.numThreads = 1; // more threads need special website settings that GitHub Pages lacks
ort.env.wasm.wasmPaths = { wasm: new URL("ort-wasm-simd-threaded.wasm", import.meta.url).href };

const cutter = new Cutter();
const people = new People();
const model = ort.InferenceSession.create(new URL("voiceprint.onnx", import.meta.url).href);
model.catch((error) => postMessage({ failed: error.message }));

let queue = Promise.resolve();
onmessage = ({ data: { samples, time } }) => {
  const sound = Float32Array.from(new Int16Array(samples), (value) => value / 32768);
  for (const piece of cutter.add(sound, time)) queue = queue.then(() => recognize(piece)).catch(() => {});
};

async function recognize({ from, to, samples }) {
  const session = await model;
  const input = features(samples);
  const feeds = { feats: new ort.Tensor("float32", input, [1, input.length / BANDS, BANDS]) };
  const { embedding } = await session.run(feeds);
  people.add({ from, to, spoken: samples.length / 16, print: Float64Array.from(embedding.data) });
  postMessage({ pieces: people.pieces.map(({ from, to, person, print }) => ({ from, to, person, male: maleScore(print) })), people: people.list() });
}
