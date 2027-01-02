// The page that tries feelings in the voice, and measures whether they can be heard, see feelings.html.
// It uses the sign-in from the main page.

import { SERVICE_URL } from "../config.js";
import { Recording, Service } from "../live.js";
import { Reader } from "../voices/reader.js";
import { toSamples } from "../voices/spoken.js";
import { FEELINGS } from "../worker/feelings.js";
import { describe, median, scoreFeelings } from "./feelings-score.js";
import { hearingError } from "./score.js";

const MAX_MS = 20000; // the service takes up to 28 seconds of sound
const LINE_MS = 30000; // longest wait for a line that is read aloud
const NO_TEXT = "(no rough transcript: translate everything that was said)";
const VOICES = { Charon: "a man", Kore: "a woman" };
// Words without a feeling, so that only the voice can show it.
const SAMPLE = { en: "The drawing is finished. Please check it by three o'clock.", ja: "図面ができました。3時までに確認してください。" };
const LANGUAGE = { en: "English", ja: "Japanese" };
const other = (lang) => (lang === "ja" ? "en" : "ja");

const $ = (id) => document.getElementById(id);
const code = localStorage.getItem("translator-code");
const service = new Service(SERVICE_URL, code);
const controls = ["ja", "en", "voice", "samples", "listen", "labels", "ways", "facts"];
const element = (tag, textContent = "", more = {}) => Object.assign(document.createElement(tag), { textContent, ...more });
const write = (text) => ($("report").textContent += `${text}\n`);
const say = (text) => ($("progress").textContent = text);

/* ---------- Sound ---------- */

let player; // opened during a tap, or phones stay silent
let playUntil = 0;
let playing = [];

function openPlayer() {
  player ??= new AudioContext();
  player.resume();
}

function play(samples) {
  const buffer = player.createBuffer(1, samples.length, 24000);
  buffer.copyToChannel(Float32Array.from(samples, (value) => value / 32768), 0);
  const node = new AudioBufferSourceNode(player, { buffer });
  node.connect(player.destination);
  playUntil = Math.max(playUntil, player.currentTime + 0.05);
  node.start(playUntil);
  playUntil += buffer.duration;
  playing.push(node);
}

function hush() {
  for (const node of playing) node.stop();
  playing = [];
  playUntil = 0;
}

/** A voice with one feeling. read() resolves to all its sound, and calls `piece` with each part. */
function openVoice(to, voice, feeling) {
  let pieces = [];
  let onPiece;
  let finish;
  const reader = new Reader(service, { from: other(to), to, voice, reader: feeling || "calm" }, (data) => {
    const samples = toSamples(data);
    pieces.push(samples);
    onPiece?.(samples);
  }, () => finish?.());
  return {
    async read(text, piece) {
      pieces = [];
      onPiece = piece;
      await new Promise((done) => {
        finish = done;
        setTimeout(done, LINE_MS);
        reader.read(text);
      });
      if (!pieces.length) throw new Error(`The voice said nothing (${reader.state}).`);
      const all = new Int16Array(pieces.reduce((sum, { length }) => sum + length, 0));
      let at = 0;
      for (const samples of pieces) {
        all.set(samples, at);
        at += samples.length;
      }
      return all;
    },
    stop: () => reader.stop(),
  };
}

function addSound(place, text, samples) {
  const button = element("button", `▶ ${text}`, { type: "button" });
  button.addEventListener("click", () => {
    openPlayer();
    hush();
    play(samples);
  });
  place.append(button);
}

/* ---------- Your own voice ---------- */

let chosen = ""; // the feeling the next line is read with, "" for calm

const choices = ["", ...FEELINGS].map((feeling) => {
  const button = element("button", feeling || "calm", { type: "button" });
  button.addEventListener("click", () => choose(feeling));
  return { feeling, button };
});
$("feelings").append(...choices.map(({ button }) => button));

function choose(feeling) {
  chosen = feeling;
  for (const choice of choices) choice.button.setAttribute("aria-pressed", choice.feeling === feeling);
}
choose(chosen);

let current = null; // the recording that is being made: { button, stop }

/** Records until stop() is called. Resolves to the sound as a base64 WAV file, or "" when there is none. */
async function record(button) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true },
  });
  const audio = new AudioContext();
  try {
    await audio.resume();
    await audio.audioWorklet.addModule("../mic-worklet.js");
    const recording = new Recording();
    const mic = new AudioWorkletNode(audio, "mic");
    mic.port.onmessage = ({ data }) => recording.add(new Uint8Array(data));
    audio.createMediaStreamSource(stream).connect(mic);
    const started = Date.now();
    button.textContent = "Stop";
    button.disabled = false;
    await new Promise((stop) => {
      current = { button, stop };
      setTimeout(stop, MAX_MS);
    });
    return recording.chunks.length ? recording.clip(started, Date.now()) : "";
  } finally {
    for (const track of stream.getTracks()) track.stop();
    audio.close();
  }
}

/** One answer as the app would show it: the words, the translation and the chosen feeling. */
function showAnswer({ source, translation }, feeling) {
  const box = element("div", "", { className: "answer" });
  box.append(element("p", source || "(nothing)"), element("p", translation || "(nothing)", { className: "translation" }));
  box.append(element("p", feeling || "calm", { className: "feeling" }));
  $("answers").prepend(box);
  return box;
}

async function speak(from, button) {
  const to = other(from);
  const feeling = chosen;
  const text = button.textContent;
  openPlayer();
  hush();
  let voice;
  let calm;
  try {
    const audio = record(button);
    voice = openVoice(to, $("voice").value, feeling); // connects while you speak
    const sound = await audio;
    const stopped = Date.now();
    const seconds = () => `${((Date.now() - stopped) / 1000).toFixed(1)} s`;
    button.textContent = "Translating…";
    button.disabled = true;
    if (!sound) throw new Error("No sound arrived from the microphone. Try again.");
    const answer = await service.check({ from, target: to, audio: sound, heard: NO_TEXT, live: "", context: "" });
    const box = showAnswer(answer, feeling);
    const times = element("p", `Text after ${seconds()}`);
    box.append(times);
    if (!answer.translation) return;
    let first = true;
    const words = answer.translation.replace(/\[\[|\]\]|\([笑泣]\)/g, "").trim();
    const sounded = await voice.read(words, (samples) => {
      if (first) times.textContent += `, voice after ${seconds()}`;
      first = false;
      play(samples);
    });
    addSound(box, feeling ? `Again, ${feeling}` : "Again", sounded);
    if (feeling) {
      calm = openVoice(to, $("voice").value);
      button.textContent = "Making a calm version…";
      addSound(box, "Without the feeling", await calm.read(words));
    }
  } finally {
    calm?.stop();
    voice?.stop();
    button.textContent = text;
    current = null;
  }
}

/* ---------- Tests ---------- */

let samples = []; // { to, voice, feeling, sound }

async function makeSamples() {
  samples = [];
  $("sounds").replaceChildren();
  const total = 2 * 2 * (FEELINGS.length + 1);
  for (const to of Object.keys(SAMPLE)) {
    for (const [name, person] of Object.entries(VOICES)) {
      $("sounds").append(element("h3", `${LANGUAGE[to]}, ${person}`));
      for (const feeling of ["", ...FEELINGS]) {
        say(`${samples.length} of ${total} made`);
        const voice = openVoice(to, name, feeling);
        const sound = await voice.read(SAMPLE[to]).finally(() => voice.stop());
        samples.push({ to, voice: name, feeling, sound });
        addSound($("sounds"), feeling || "calm", sound);
      }
    }
  }
}

async function toClip({ to, voice, feeling, sound }) {
  const context = new OfflineAudioContext(1, Math.ceil((sound.length * 16000) / 24000), 16000);
  const buffer = context.createBuffer(1, sound.length, 24000);
  buffer.copyToChannel(Float32Array.from(sound, (value) => value / 32768), 0);
  const node = new AudioBufferSourceNode(context, { buffer });
  node.connect(context.destination);
  node.start();
  const samples = (await context.startRendering()).getChannelData(0);
  return { way: "alone", name: `${to} ${voice}, ${(sound.length / 24000).toFixed(1)} s`, lang: to, feeling: feeling || "calm", said: SAMPLE[to], pcm: toPcm(samples) };
}

const toPcm = (samples) => new Uint8Array(Int16Array.from(samples, (sample) => Math.max(-1, Math.min(1, sample)) * 32767).buffer);

async function load(set) {
  const list = await (await fetch(`clips/${set}.json`)).json();
  return Promise.all(list.map(async (clip) => {
    const file = await (await fetch(`clips/${clip.file ?? clip.name}.flac`)).arrayBuffer();
    return { ...clip, pcm: toPcm((await new OfflineAudioContext(1, 1, 16000).decodeAudioData(file)).getChannelData(0)) };
  }));
}

/** Runs a job of feelings-worker.js and returns its results. */
async function run(job, clips) {
  const worker = new Worker("feelings-worker.js", { type: "module" });
  const results = [];
  try {
    await new Promise((finish, stop) => {
      worker.onerror = () => stop(new Error("the test could not run in this browser"));
      worker.onmessage = ({ data: { result, failed, report, finished } }) => {
        if (finished) return finish();
        if (failed) write(`failed: ${failed}`);
        if (report) write(report);
        if (result) say(`${results.push(result)} of ${clips.length} done`);
      };
      worker.postMessage({ job, url: SERVICE_URL, code, clips });
    });
  } finally {
    worker.terminate();
  }
  return results;
}

/** Writes the scores and every answer. */
function reportLabels(title, results) {
  write(`=== ${title} ===`);
  const answered = results.filter(({ answer }) => !answer.failed).map((result) => ({ ...result, heard: result.answer.feeling || "calm" }));
  if (answered.length < results.length) write(`failed: ${results.length - answered.length} of ${results.length}, not in the scores`);
  for (const score of scoreFeelings(answered)) write(describe(score));
  const pairs = answered.filter(({ without }) => without && !without.failed);
  if (pairs.length) {
    const [withFeeling, without] = ["answer", "without"].map((name) => median(pairs.map((result) => result[name].ms)) / 1000);
    write(`Delay of the check, middle of ${pairs.length}: ${withFeeling.toFixed(1)} s with feelings, ${without.toFixed(1)} s as in the app`);
  }
  for (const { name, lang, said, feeling, answer, without } of results) {
    if (answer.failed) {
      write(`${name}  failed: ${answer.failed}`);
      continue;
    }
    const heard = answer.feeling || "calm";
    write(`${heard === feeling ? "right" : "WRONG"}  ${name}  ${feeling} -> ${heard}  (${answer.model}, ${(answer.ms / 1000).toFixed(1)} s, heard wrong ${Math.round(hearingError(said, answer.source ?? "", lang) * 100)}%)`);
    write(`       ${answer.voice ? `${answer.voice}\n       ` : ""}${answer.source}\n       ${answer.translation}`);
    if (without) write(`  app  ${without.failed ?? without.translation}`);
  }
}

const actions = {
  ja: () => speak("ja", $("ja")),
  en: () => speak("en", $("en")),
  samples: makeSamples,
  async listen() {
    reportLabels("Samples, heard again", await run("labels", await Promise.all(samples.map(toClip))));
  },
  async labels() {
    const clips = (await load("feelings")).filter(({ group }) => !group).map((clip) => ({ ...clip, both: clip.lang === "ja" && clip.feeling !== "calm" }));
    reportLabels("Recordings", await run("labels", clips));
  },
  /** The same recordings with each way of worker/feelings.js. Only the voice tells the feeling in these. */
  async ways() {
    const clips = (await load("feelings")).filter(({ name, group }) => group || name.startsWith("ja-"));
    for (const way of [true, "described", "alone"]) reportLabels(`Recordings, ${way === true ? "together" : way}`, await run("labels", clips.map((clip) => ({ ...clip, way }))));
  },
  async facts() {
    write("=== Work facts: checked is the app, trial is with feelings ===");
    await run("facts", [...(await load("work")), ...(await load("new"))]);
  },
};

const lock = (locked) => {
  for (const control of [...controls.map($), ...choices.map(({ button }) => button)]) control.disabled = locked;
};

if (code) {
  for (const [id, action] of Object.entries(actions)) {
    $(id).addEventListener("click", async () => {
      if (current) return current.stop();
      lock(true);
      say("");
      try {
        await action();
        say(id in LANGUAGE ? "" : "Finished.");
      } catch (error) {
        say(error.name === "NotAllowedError" ? "The microphone is blocked. Allow it in your browser's settings." : `Stopped: ${error.message}`);
      }
      lock(false);
      $("listen").hidden = !samples.length;
    });
  }
} else {
  lock(true);
  $("progress").replaceChildren(element("a", "Sign in first", { href: "../" }), ", then open this page again.");
}
