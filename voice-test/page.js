// Measures the new voices on this device, under the same conditions as in the translator:
// the microphone is open and the voiceprint model is loaded at the same time.

import { maleScore } from "../voices/male-female.js";
import { Voices } from "../voices/voices.js";

const $ = (id) => document.getElementById(id);
const STEPS = 5; // fewer is faster, more sounds cleaner
const LINES = [
  { name: "Japanese, man", voice: "M4", lang: "ja", text: "あなけいを12ミリから15ミリに変更してください。" },
  { name: "Japanese, woman", voice: "F2", lang: "ja", text: "明日の朝までに図面を送ります。" },
  { name: "English, man", voice: "M4", lang: "en", text: "Please change the hole from 12 millimeters to 15 millimeters." },
  { name: "English, woman", voice: "F2", lang: "en", text: "I will send the drawing by tomorrow morning." },
  { name: "Indonesian, man", voice: "M4", lang: "id", text: "Saya akan mengirim gambarnya besok pagi." },
  // The voice has no Tagalog of its own. Read as English, with the stress marked, it sounds closest.
  { name: "Tagalog, woman", voice: "F2", lang: "en", text: "Kumústa ka? Matágal na táyong hindí nagkíta." },
];
const LISTEN_MS = 6000;
const SILENT = 30; // of 32768: quieter than any speech

// Safari closes a page that uses too much memory, without saying so. This remembers how far it came.
const STEP_KEY = "voice-test-step";
const reached = (step) => (step ? localStorage.setItem(STEP_KEY, step) : localStorage.removeItem(STEP_KEY));
const lost = localStorage.getItem(STEP_KEY);
if (lost) {
  write(`FAILED: the browser closed or reloaded the page during: ${lost}`);
  $("copy").hidden = false;
  reached(null);
}

function write(line) {
  $("report").textContent += `${line}\n`;
}

$("copy").addEventListener("click", async () => {
  await navigator.clipboard.writeText($("report").textContent);
  $("copy").textContent = "Copied";
});

$("start").addEventListener("click", async () => {
  $("start").disabled = true;
  $("report").textContent = "";
  $("copy").hidden = true;
  const audio = new AudioContext();
  audio.resume(); // must happen during the tap, or phones stay silent
  const worker = new Worker(new URL("worker.js", import.meta.url), { type: "module" });
  let mic;
  try {
    mic = await listen(audio);
    await run(audio, worker, mic);
  } catch (error) {
    write(`FAILED: ${error.message}`);
  } finally {
    worker.terminate();
    mic?.stop();
    audio.close();
    reached(null);
    $("progress").textContent = "";
    $("copy").hidden = false;
    $("start").disabled = false;
  }
});

async function run(audio, worker, mic) {
  write(navigator.userAgent);
  $("progress").textContent = "Please talk for a few seconds…";
  write(`Microphone before the voice: ${await mic.check()}`);

  reached("loading the voice");
  const start = performance.now();
  await ask(worker, { load: true }, (part) => {
    $("progress").textContent = `Getting the voice: ${Math.round(part * 100)}%`;
  });
  write(`Voice ready after ${seconds(performance.now() - start)} (with the download, the first time)`);

  for (const { name, ...line } of LINES) {
    reached(`speaking ${name}`);
    $("progress").textContent = `Making: ${name}`;
    const { samples, rate, took } = await ask(worker, { ...line, steps: STEPS });
    const length = (samples.length / rate) * 1000;
    write(`${name}: ${seconds(took)} to make ${seconds(length)} of speech`);
    $("progress").textContent = `Playing: ${name}`;
    await play(audio, samples, rate);
  }

  reached("checking the microphone");
  $("progress").textContent = "Please talk again for a few seconds…";
  write(`Microphone after the voice: ${await mic.check()}`);
  write("Finished");
}

const seconds = (ms) => `${(ms / 1000).toFixed(1)} s`;

/** Sends one request to the worker and waits for its answer. */
function ask(worker, request, onProgress) {
  return new Promise((resolve, reject) => {
    worker.onerror = () => reject(new Error("This browser cannot run the voice."));
    worker.onmessage = ({ data }) => {
      if (data.failed) reject(new Error(data.failed));
      else if (data.progress) onProgress?.(data.progress);
      else resolve(data);
    };
    worker.postMessage(request);
  });
}

function play(audio, samples, rate) {
  const buffer = audio.createBuffer(1, samples.length, rate);
  buffer.copyToChannel(samples, 0);
  const node = audio.createBufferSource();
  node.buffer = buffer;
  node.connect(audio.destination);
  node.start();
  // A paused sound system never reports the end, so the time also counts.
  return new Promise((resolve) => {
    node.onended = resolve;
    setTimeout(resolve, buffer.duration * 1000 + 2000);
  });
}

/** Opens the microphone like the translator does. */
async function listen(audio) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
  await audio.audioWorklet.addModule("../mic-worklet.js");
  const source = audio.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(audio, "mic", { numberOfOutputs: 0 });
  const voices = new Voices(() => showYou(voices));
  let loudest = 0;
  node.port.onmessage = ({ data }) => {
    for (const sample of new Int16Array(data)) loudest = Math.max(loudest, Math.abs(sample));
    voices.add(data, Date.now());
  };
  source.connect(node);
  return {
    async check() {
      loudest = 0;
      await new Promise((resolve) => setTimeout(resolve, LISTEN_MS));
      return loudest < SILENT ? "NO SOUND" : `works (loudest ${Math.round((loudest / 32768) * 100)}%)`;
    },
    stop() {
      const you = $("you").textContent;
      if (you) write(you);
      voices.stop();
      node.port.onmessage = null;
      stream.getTracks().forEach((track) => track.stop());
    },
  };
}

/** Says whether the person who spoke most sounds male or female. */
function showYou(voices) {
  const [most] = [...voices.people.values()].sort((a, b) => b.count - a.count);
  if (!most) return;
  const score = maleScore(most.print);
  $("you").textContent = `You sound ${score > 0 ? "male" : "female"} (score ${score.toFixed(1)}).`;
}
