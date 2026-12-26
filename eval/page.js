// The accuracy test in the browser. It uses the sign-in from the main page.

import { SERVICE_URL } from "../config.js";
import { details, summary } from "./measure.js";

const RATE = 16000;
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

// Two people and one computer voice take turns. The second and the last are the same person.
const TALK = { "ja-1530": "A", "ja-1554": "B", "work-12": "C", "ja-1596": "B" };

/** Loads "clips" (read speech, clean and with noise), "casual", "work" or "talk" (several people). */
async function loadClips(set) {
  if (set === "talk") {
    const clips = [...(await loadClips("clips")), ...(await loadClips("work"))];
    const talk = Object.entries(TALK).map(([name, person]) => ({ ...clips.find((clip) => clip.name === name), person }));
    return [...talk, ...talk]; // twice, to see whether everybody keeps their label
  }
  const list = await (await fetch(`clips/${set}.json`)).json();
  const clips = [];
  for (const clip of list) {
    const file = await (await fetch(`clips/${clip.name}.flac`)).arrayBuffer();
    const sound = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(file);
    const samples = sound.getChannelData(0);
    clips.push({ ...clip, group: clip.group ?? (clip.lang === "ja" ? "Japanese" : "English"), pcm: toPcm(samples) });
    if (NOISY.includes(clip.name)) {
      const added = noise(samples.length, loudness(samples) / SPEECH_TO_NOISE);
      const mixed = samples.map((sample, i) => sample + added[i]);
      clips.push({ ...clip, name: `${clip.name} + noise`, group: "With noise", pcm: toPcm(mixed) });
    }
  }
  if (set !== "clips") return clips;
  clips.push({ name: "only noise", group: "Only noise", lang: "ja", said: "", meaning: "", pcm: toPcm(noise(RATE * 6, 0.05)) });
  return clips;
}

const setButtons = (disabled) => ["run", "casual", "work", "talk", "trial"].forEach((id) => ($(id).disabled = disabled));

async function run(set) {
  setButtons(true);
  $("report").textContent = "";
  $("progress").textContent = "Loading the recordings…";
  let worker;
  try {
    const clips = await loadClips(set);
    const results = [];
    const failed = [];
    let talk;
    worker = new Worker("worker.js", { type: "module" });
    await new Promise((finish, stop) => {
      worker.onerror = () => stop(new Error("the test could not run in this browser"));
      worker.onmessage = ({ data }) => {
        if (data.finished) return finish();
        if (data.talk) return (talk = data.talk);
        if (data.result) results.push(data.result);
        else failed.push(data.failed);
        $("progress").textContent = `${results.length + failed.length} of ${clips.length} done`;
      };
      worker.postMessage({ url: SERVICE_URL, code, clips, talk: set === "talk", trial: $("trial").checked });
      $("progress").textContent = set === "talk" ? "Playing a talk between three voices, about 90 seconds…" : `0 of ${clips.length} done`;
    });
    $("progress").textContent = failed.length ? `Finished, but ${failed.length} of ${clips.length} failed.` : "Finished.";
    const version = $("trial").checked && !talk ? "TRIAL VERSION" : "";
    $("report").textContent = [version, talk ?? summary(results), ...failed.map((line) => `failed: ${line}`), ...results.map(details)].filter(Boolean).join("\n\n");
  } catch (error) {
    $("progress").textContent = `Stopped: ${error.message}`;
  }
  worker?.terminate();
  setButtons(false);
}

if (code) {
  $("run").addEventListener("click", () => run("clips"));
  for (const set of ["casual", "work", "talk"]) $(set).addEventListener("click", () => run(set));
} else {
  setButtons(true);
  const link = Object.assign(document.createElement("a"), { href: "../", textContent: "Sign in first" });
  $("progress").replaceChildren(link, ", then open this page again.");
}
