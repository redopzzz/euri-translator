// The accuracy test in the browser. It uses the sign-in from the main page.

import { SERVICE_URL } from "../config.js";
import { Service } from "../live.js";
import { details, measure, summary } from "./measure.js";

const RATE = 16000;
const AT_ONCE = 3;
const NOISY = ["ja-1530", "ja-1596", "en-1562"]; // played a second time with noise
const SPEECH_TO_NOISE = 2; // speech is twice as strong as the noise (6 dB): a loud street or café

const $ = (id) => document.getElementById(id);
const code = localStorage.getItem("translator-code");

/** Pink noise with the given strength. Fixed, so every run hears the same. */
function noise(length, strength) {
  let seed = 1;
  let [a, b, c] = [0, 0, 0];
  const samples = Float32Array.from({ length }, () => {
    seed = (seed * 48271) % 2147483647;
    const white = (seed / 2147483647) * 2 - 1;
    a = 0.99765 * a + white * 0.099046;
    b = 0.963 * b + white * 0.2965164;
    c = 0.57 * c + white * 1.0526913;
    return a + b + c + white * 0.1848;
  });
  const scale = strength / loudness(samples);
  return samples.map((sample) => sample * scale);
}

const loudness = (samples) => Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length);

const toPcm = (samples) =>
  new Uint8Array(Int16Array.from(samples, (sample) => Math.max(-1, Math.min(1, sample)) * 32767).buffer);

async function loadClips() {
  const list = await (await fetch("clips/clips.json")).json();
  const clips = [];
  for (const clip of list) {
    const file = await (await fetch(`clips/${clip.name}.flac`)).arrayBuffer();
    const sound = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(file);
    const samples = sound.getChannelData(0);
    clips.push({ ...clip, group: clip.lang === "ja" ? "Japanese" : "English", pcm: toPcm(samples) });
    if (NOISY.includes(clip.name)) {
      const added = noise(samples.length, loudness(samples) / SPEECH_TO_NOISE);
      const mixed = samples.map((sample, i) => sample + added[i]);
      clips.push({ ...clip, name: `${clip.name} + noise`, group: "With noise", pcm: toPcm(mixed) });
    }
  }
  clips.push({ name: "only noise", group: "Only noise", lang: "ja", said: "", meaning: "", pcm: toPcm(noise(RATE * 6, 0.05)) });
  return clips;
}

async function run() {
  $("run").disabled = true;
  $("report").textContent = "";
  $("progress").textContent = "Loading the recordings…";
  try {
    const waiting = await loadClips();
    const total = waiting.length;
    const results = [];
    const failed = [];
    const service = new Service(SERVICE_URL, code);
    const show = () => ($("progress").textContent = `${results.length + failed.length} of ${total} done`);
    show();
    const worker = async () => {
      for (let clip; (clip = waiting.shift()); show()) {
        try {
          results.push({ ...(await measure(service, clip)), group: clip.group });
        } catch (error) {
          failed.push(`${clip.name}: ${error.message}`);
        }
      }
    };
    await Promise.all(Array.from({ length: AT_ONCE }, worker));
    $("progress").textContent = failed.length ? `Finished, but ${failed.length} of ${total} failed.` : "Finished.";
    $("report").textContent = [summary(results), ...failed.map((line) => `failed: ${line}`), ...results.map(details)].join("\n\n");
  } catch (error) {
    $("progress").textContent = `Stopped: ${error.message}`;
  }
  $("run").disabled = false;
}

if (code) {
  $("run").addEventListener("click", run);
} else {
  $("run").disabled = true;
  const link = Object.assign(document.createElement("a"), { href: "../", textContent: "Sign in first" });
  $("progress").replaceChildren(link, ", then open this page again.");
}
