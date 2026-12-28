// Plays recordings through one live connection and keeps what Google says, for voices.js.
// Away from the page, because browsers slow down the timers of pages in the background.

import { Service, Session, toBase64 } from "../live.js";
import { measure, summary, details } from "./measure.js";
import { maleScore } from "../voices/male-female.js";
import * as ort from "../voices/ort.js";
import { BANDS, Cutter, People, features } from "../voices/speakers.js";

const CHUNK_BYTES = 3200;
const CHUNK_MS = 100;
const LAST_WORDS_MS = 9000;
const IN = 16000;
const OUT = 24000;
const AUDIBLE = 40; // of 32768
const BREAK_MS = 1000; // quiet this long separates two bursts of Google's voice
const PART = 3 * IN; // as long as the pieces that the app judges
const ENOUGH = 1.6 * IN; // the first 1.6 s of 79 test voices said the same about man or woman as 7 s
const WORK_MS = 200; // time for judging one piece on a slow phone, a guess

ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = { wasm: new URL("../voices/ort-wasm-simd-threaded.wasm", import.meta.url).href };
const model = ort.InferenceSession.create(new URL("../voices/voiceprint.onnx", import.meta.url).href);

async function voiceprint(samples) {
  const input = features(samples);
  const { embedding } = await (await model).run({ feats: new ort.Tensor("float32", input, [1, input.length / BANDS, BANDS]) });
  return Float64Array.from(embedding.data);
}

/** Man or woman for each 3 s of 16 kHz sound, or null when it is too short to tell. */
async function judge(samples) {
  const scores = [];
  for (let at = 0; at === 0 || samples.length - at > IN; at += PART) {
    const part = samples.subarray(at, at + PART);
    if (part.length < 0.8 * IN) return [null];
    scores.push(maleScore(await voiceprint(part)));
  }
  return scores;
}

/**
 * Who speaks, as the app would find out during the talk: { from, known, score }, times in ms.
 * A short piece says it early. When it sounds like somebody who spoke before, everything heard from that person counts.
 */
async function judgeTalk(played) {
  const early = new Cutter(ENOUGH);
  const long = new Cutter();
  const people = new People();
  const judged = [];
  for (const { time, sound } of played) {
    for (const { from, to, samples } of early.add(sound, time)) {
      const print = await voiceprint(samples);
      judged.push({ from, known: to + CHUNK_MS + WORK_MS, score: maleScore(people.known(print) ?? print) });
    }
    for (const { from, to, samples } of long.add(sound, time)) {
      people.add({ from, to, spoken: samples.length / 16, print: await voiceprint(samples) });
    }
  }
  return judged;
}

const toFloat = (pcm) => Float32Array.from(pcm, (value) => value / 32768);

/** From 24 to 16 kHz, with a filter against false high tones. */
function resample(sound) {
  const reach = 16;
  return Float32Array.from({ length: Math.floor((sound.length * IN) / OUT) }, (_, i) => {
    const center = (i * OUT) / IN;
    let sum = 0;
    let weights = 0;
    for (let k = Math.ceil(center - reach); k <= center + reach; k++) {
      const x = (k - center) * (IN / OUT);
      const weight = (x ? Math.sin(Math.PI * x) / (Math.PI * x) : 1) * (0.5 + 0.5 * Math.cos((Math.PI * (k - center)) / reach));
      sum += weight * (sound[k] ?? 0);
      weights += weight;
    }
    return sum / weights;
  });
}

function join(parts) {
  const all = new Int16Array(parts.reduce((sum, { length }) => sum + length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

onmessage = async ({ data: { url, code, voice, guided, clips, gap, score } }) => {
  const service = new Service(url, code);
  // Every connection of this worker uses the same voice.
  const chosen = { pass: (direction) => service.pass({ ...direction, voice, guided }) };
  try {
    postMessage(await (score ? compare(chosen, clips) : play(chosen, clips, gap)));
  } catch (error) {
    postMessage({ failed: error.message });
  }
};

/** Scores the live text of each clip, without the second check, so that no corrections are used. */
async function compare(service, clips) {
  const results = [];
  const failed = [];
  const check = () => Promise.reject(new Error("not asked"));
  for (const clip of clips) {
    try {
      results.push({ ...(await measure({ ...service, check }, null, clip)), group: clip.group, problems: [] });
    } catch (error) {
      failed.push(`${clip.name}: ${error.message}`);
    }
  }
  return { results, failed, summary: summary(results), details: results.map(details).join("\n") };
}

/** Plays the clips one after another, with `gap` ms of quiet between them. */
async function play(service, clips, gap) {
  await model; // loading it later would make the sound late
  const from = clips[0].lang;
  const pieces = []; // { time, samples } as they arrive
  const texts = []; // { time, text }
  const rows = new Map(); // row -> length of its translation so far
  let session;
  await new Promise((ready, fail) => {
    session = new Session(service, { from, to: from === "ja" ? "en" : "ja" }, {
      row: (row) => {
        const known = rows.get(row) ?? 0;
        if (row.translation.length > known) texts.push({ time: Date.now(), text: row.translation.slice(known) });
        rows.set(row, row.translation.length);
      },
      close() {},
      voice: (data) => pieces.push({ time: Date.now(), samples: new Int16Array(Uint8Array.from(atob(data), (char) => char.charCodeAt(0)).buffer) }),
      ready,
      reconnecting() {},
      fail,
    });
  });

  const started = Date.now();
  const seconds = (time) => (time - started) / 1000;
  const spoken = [];
  const played = []; // { time, sound }
  let sent = 0;
  const send = async (sound) => {
    for (let at = 0; at < sound.length; at += CHUNK_BYTES) {
      const chunk = sound.subarray(at, at + CHUNK_BYTES);
      session.send(toBase64(chunk));
      played.push({ time: Date.now(), sound: toFloat(new Int16Array(chunk.slice().buffer)) });
      await new Promise((done) => setTimeout(done, started + ++sent * 100 - Date.now()));
    }
  };
  for (const { name, pcm } of clips) {
    const begin = seconds(Date.now());
    await send(pcm);
    spoken.push({ name, from: begin, to: seconds(Date.now()), pcm });
    await send(new Uint8Array(gap * 32));
  }
  await send(new Uint8Array(LAST_WORDS_MS * 32));
  session.stop();

  // Google may also send silence, so only audible pieces start or continue a burst.
  const bursts = [];
  for (const { time, samples } of pieces) {
    const last = bursts.at(-1);
    const audible = samples.some((sample) => Math.abs(sample) > AUDIBLE);
    if (last && time - last.heard < BREAK_MS) last.parts.push(samples);
    else if (audible) bursts.push({ time, parts: [samples], heard: time });
    if (audible) bursts.at(-1).heard = time;
  }
  const result = { started, pieces, clips: [], bursts: [], all: join(bursts.flatMap(({ parts }) => parts)) };
  for (const { pcm, ...clip } of spoken) {
    const [score] = await judge(toFloat(new Int16Array(pcm.buffer, pcm.byteOffset, pcm.length >> 1)));
    result.clips.push({ ...clip, score });
  }
  result.judged = await judgeTalk(played);
  for (const [i, { time, parts }] of bursts.entries()) {
    const sound = join(parts);
    const until = bursts[i + 1]?.time ?? Infinity;
    const text = texts.filter((words) => (i === 0 || words.time >= time - 500) && words.time < until - 500).map(({ text }) => text).join("");
    result.bursts.push({ from: seconds(time), seconds: sound.length / OUT, scores: await judge(resample(toFloat(sound))), text, sound });
  }
  return result;
}
