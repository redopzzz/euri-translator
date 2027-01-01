// Lets a Bisaya speaker try the second check with their own voice, and mark what is right.
// Bisaya is not in the menu of the translator until this shows that it is good enough.

import { SERVICE_URL } from "../config.js";
import { Recording, Service } from "../live.js";

const SENTENCES = [
  "I'm not hungry yet.",
  "Where are you going tomorrow?",
  "How much is this? It's too expensive.",
  "Don't touch that, it's still hot.",
  "They said they can't come because they're sick.",
  "Let's meet at three thirty in the afternoon.",
  "I need fifteen pieces, not fifty.",
  "The machine is broken again, please call someone.",
  "Why didn't you call me last night?",
  "I'm confused, please explain it again slowly.",
];
const MARKS = ["Right", "Partly", "Wrong"];
const MAX_MS = 20000; // the service takes up to 28 seconds of sound
const NO_TEXT = "(no rough transcript: translate everything that was said)";

const $ = (id) => document.getElementById(id);
const code = localStorage.getItem("translator-code");
const results = new Map(); // "1 Bisaya A" => { text, mark }
let current = null; // the recording that is being made: { button, stop }

const element = (tag, textContent = "", more = {}) => Object.assign(document.createElement(tag), { textContent, ...more });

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

/** One answer, with buttons to mark it. */
function show(list, key, answer) {
  const result = { text: answer.error ?? `${answer.source || "(nothing)"} => ${answer.translation || "(nothing)"}`, mark: "not marked" };
  results.set(key, result);
  const box = element("div", "", { className: "answer" });
  box.append(element("p", key.split(" ").slice(1).join(" ")), element("p", answer.error ?? answer.source), element("p", answer.error ? "" : answer.translation || "(nothing)"));
  for (const mark of MARKS) {
    const button = element("button", mark, { type: "button" });
    button.setAttribute("aria-pressed", "false");
    button.addEventListener("click", () => {
      result.mark = mark;
      for (const other of box.querySelectorAll("button")) other.setAttribute("aria-pressed", String(other === button));
    });
    box.append(button);
  }
  list.append(box);
}

async function tryOut(number, from, button, list) {
  if (current) return current.button === button && current.stop();
  const label = button.textContent;
  current = { button, stop() {} }; // while the microphone opens
  $("progress").textContent = "";
  try {
    const audio = await record(button);
    button.textContent = "Translating…";
    button.disabled = true;
    if (!audio) throw new Error("No sound arrived from the microphone. Try again.");
    const bisaya = from === "ceb";
    const request = { from, target: bisaya ? "en" : "ceb", audio, heard: NO_TEXT, live: "", context: "" };
    // A: the checking model alone. B: a speech recognizer that knows Bisaya writes it down first.
    const answers = await Promise.all((bisaya ? [false, true] : [false]).map((trial) => {
      const service = Object.assign(new Service(SERVICE_URL, code), { trial });
      return service.check(request).catch((error) => ({ error: `failed: ${error.message}` }));
    }));
    list.replaceChildren();
    answers.forEach((answer, i) => show(list, `${number} ${bisaya ? `Bisaya ${"AB"[i]}` : "English"}`, answer));
  } catch (error) {
    $("progress").textContent = error.name === "NotAllowedError" ? "The microphone is blocked. Allow it in your browser's settings." : error.message;
  } finally {
    current = null;
    button.disabled = false;
    button.textContent = label;
  }
}

SENTENCES.forEach((sentence, i) => {
  const item = element("li");
  item.append(element("p", sentence));
  const lists = [];
  for (const [from, name] of [["ceb", "Say it in Bisaya"], ["en", "Say it in English"]]) {
    const button = element("button", name, { type: "button", disabled: !code });
    const list = element("div");
    button.addEventListener("click", () => tryOut(i + 1, from, button, list));
    item.append(button);
    lists.push(list);
  }
  item.append(...lists);
  $("sentences").append(item);
});

$("copy").addEventListener("click", async () => {
  const lines = [...results].map(([key, { text, mark }]) => `${key}: ${mark}\n  meant  ${SENTENCES[parseInt(key) - 1]}\n  got    ${text}`);
  await navigator.clipboard.writeText(lines.join("\n"));
  $("progress").textContent = lines.length ? "Copied." : "Nothing to copy yet.";
});

if (!code) $("progress").replaceChildren(element("a", "Sign in first", { href: "../" }), ", then open this page again.");
