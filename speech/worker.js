// Runs the Supertonic 3 voice (see README.md) away from the page.
// Takes { load: true } or { text, lang, voice, steps } and answers with { progress }, { ready },
// { samples, rate, took } or { failed }.

import * as ort from "../voices/ort.js";

ort.env.wasm.numThreads = 1; // more threads need special website settings that GitHub Pages lacks
ort.env.wasm.wasmPaths = { wasm: new URL("../voices/ort-wasm-simd-threaded.wasm", import.meta.url).href };

const FILES = "https://huggingface.co/safwan-o/supertonic-3-int8/resolve/43b1caf218bced93b22f8e4dae830ae7553be8bb/";
const MODELS = { duration_predictor: 3700147, text_encoder: 16257433, vector_estimator: 65623858, vocoder: 25743535 }; // bytes
const ALL = Object.values(MODELS).reduce((sum, size) => sum + size, 0);
const SPEED = 1.05;

const models = {};
let settings;
let letters; // the model's number for each character
let done = 0;

onmessage = async ({ data }) => {
  try {
    if (data.load) await load();
    else await speak(data);
  } catch (error) {
    postMessage({ failed: error.message });
  }
};

async function load() {
  settings = await json("onnx/tts.json");
  letters = await json("onnx/unicode_indexer.json");
  // One after another, so that only one file at a time is in memory twice.
  for (const [name, size] of Object.entries(MODELS)) {
    models[name] = await ort.InferenceSession.create(await download(`onnx/${name}.onnx`, size));
  }
  await Promise.all(["M4", "F2"].map(style)); // so that the first sentence does not wait for them
  postMessage({ ready: true });
}

/** Reads a large file once from the internet, and from the browser's own copy after that. */
async function download(path, size) {
  // Named after the test page, so that whoever tried that page does not download the voice again.
  const cache = await caches.open("voice-test");
  const copy = await cache.match(FILES + path);
  const response = copy ?? (await fetch(FILES + path));
  if (!response.ok) throw new Error(`The voice could not be downloaded (${response.status}).`);
  const bytes = new Uint8Array(size);
  const reader = response.body.getReader();
  let at = 0;
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    bytes.set(part.value, at);
    at += part.value.length;
    done += part.value.length;
    postMessage({ progress: done / ALL });
  }
  if (at !== size) throw new Error("The voice was not downloaded completely.");
  if (!copy) await cache.put(FILES + path, new Response(bytes)).catch(() => {}); // no room: download again next time
  return bytes;
}

async function json(path) {
  const response = await fetch(FILES + path);
  if (!response.ok) throw new Error(`The voice could not be downloaded (${response.status}).`);
  return response.json();
}

const voices = {};
async function style(name) {
  voices[name] ??= await json(`voice_styles/${name}.json`);
  const tensor = ({ data, dims }) => new ort.Tensor("float32", Float32Array.from(data.flat(Infinity)), dims);
  return { text: tensor(voices[name].style_ttl), duration: tensor(voices[name].style_dp) };
}

const ones = (length) => new ort.Tensor("float32", new Float32Array(length).fill(1), [1, 1, length]);
const number = (value) => new ort.Tensor("float32", [value], [1]);
const noise = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());

async function speak({ text, lang, voice, steps }) {
  const { text: style_ttl, duration: style_dp } = await style(voice);
  const start = performance.now();
  const characters = `<${lang}>${text.normalize("NFKD")}</${lang}>`;
  const ids = BigInt64Array.from({ length: characters.length }, (_, i) => BigInt(letters[characters.charCodeAt(i)] ?? -1));
  const text_ids = new ort.Tensor("int64", ids, [1, ids.length]);
  const text_mask = ones(ids.length);

  const { duration } = await models.duration_predictor.run({ text_ids, style_dp, text_mask });
  const { text_emb } = await models.text_encoder.run({ text_ids, style_ttl, text_mask });

  const { ae, ttl } = settings;
  const count = Math.floor((duration.data[0] / SPEED) * ae.sample_rate);
  const length = Math.ceil(count / (ae.base_chunk_size * ttl.chunk_compress_factor));
  const size = ttl.latent_dim * ttl.chunk_compress_factor;
  const latent_mask = ones(length);
  // The model starts from noise and makes it a little more like speech in each step.
  let sound = new ort.Tensor("float32", Float32Array.from({ length: size * length }, noise), [1, size, length]);
  for (let step = 0; step < steps; step++) {
    const feeds = { noisy_latent: sound, text_emb, style_ttl, latent_mask, text_mask };
    const result = await models.vector_estimator.run({ ...feeds, current_step: number(step), total_step: number(steps) });
    sound = result.denoised_latent;
  }
  const { wav_tts } = await models.vocoder.run({ latent: sound });
  const samples = wav_tts.data.slice(0, count);
  postMessage({ samples, rate: ae.sample_rate, took: performance.now() - start }, [samples.buffer]);
}
