// The page that tries Google's voices, see voices.html. It uses the sign-in from the main page.

import { SERVICE_URL } from "../config.js";
import { Follow, KINDS } from "../voices/follow.js";

const SAMPLES = {
  "Men's voices": ["Charon", "Orus", "Iapetus", "Algieba"],
  "Women's voices": ["Kore", "Aoede", "Leda", "Sulafat"],
};
const SENTENCES = ["ja-1554", "en-1562"];
// One voice of each kind, the newer model without a chosen voice, and today's model.
const COMPARED = ["Charon", "Kore", "copy", undefined]; // the man and the woman first
// A man and a woman take turns.
const TALKS = [
  ["ja-1530", "work-12", "ja-1554", "work-05", "ja-1619", "work-01"],
  ["en-1562", "en-id-02", "en-1638", "en-id-04", "en-1544", "en-id-new-01"],
];
const BEGINNINGS = ["ja-1530", "ja-1596", "ja-1619"];

const GAP_MS = 3000; // quiet between two people
const QUICK_MS = 600;
const SETS = ["work", "new", "clips", "casual", "everyday", "everyday-new"]; // for the comparison of mistakes; no list of words was made from the "new" ones

const $ = (id) => document.getElementById(id);
const code = localStorage.getItem("translator-code");
const buttons = ["samples", "talk", "quick", "repeat", "mistakes"];
const label = (voice) => voice ?? "today's model";

async function load(name, clip) {
  const file = await (await fetch(`clips/${name}.flac`)).arrayBuffer();
  const samples = (await new OfflineAudioContext(1, 1, 16000).decodeAudioData(file)).getChannelData(0);
  return { name, lang: name.startsWith("en") ? "en" : "ja", ...clip, pcm: new Uint8Array(Int16Array.from(samples, (sample) => sample * 32767).buffer) };
}

/**
 * Plays `clips` through one connection for each voice, all at the same time. Returns [voice, result] pairs.
 * `options` are { gap, guided } or { score, guided }, see voices-worker.js.
 */
function ask(voices, clips, options = { gap: GAP_MS }) {
  return Promise.all(voices.map((voice) => new Promise((done) => {
    const worker = new Worker("voices-worker.js", { type: "module" });
    const finish = (result) => {
      worker.terminate();
      done([voice, result]);
    };
    worker.onerror = () => finish({ failed: "the test could not run in this browser" });
    worker.onmessage = ({ data }) => finish(data);
    worker.postMessage({ url: SERVICE_URL, code, voice, clips, ...options });
  })));
}

let player;
/** Adds a button that plays `sound` (16-bit, 24 kHz). */
function addSound(place, text, sound) {
  const button = Object.assign(document.createElement("button"), { type: "button", textContent: `▶ ${text}` });
  button.addEventListener("click", () => {
    player?.close();
    player = new AudioContext();
    const buffer = player.createBuffer(1, sound.length, 24000);
    buffer.copyToChannel(Float32Array.from(sound, (value) => value / 32768), 0);
    const node = new AudioBufferSourceNode(player, { buffer });
    node.connect(player.destination);
    node.start();
  });
  place.append(button);
}

/**
 * What a listener would hear: the speakers, quietly, and the translation in the voice that fits.
 * `voices` are the results of the man's and the woman's voice, played at the same moment.
 */
function follow(voices, clips) {
  const [{ judged, clips: spoken, started }] = voices;
  const events = [
    ...judged.map(({ from, known, score }) => ({ time: known - started, run: (voice) => voice.judged(from - started, score) })),
    ...voices.flatMap((result, i) =>
      result.pieces.map(({ time, samples }) => ({ time: time - result.started, run: (voice, now) => voice.add(KINDS[i], samples, now) })),
    ),
  ].sort((a, b) => a.time - b.time);
  const all = new Int16Array(Math.max(...events.map(({ time }) => time + 5000)) * 24);
  let now = 0;
  let until = 0;
  const voice = new Follow((samples) => {
    const at = Math.max(until, Math.round(now * 24));
    all.set(samples.subarray(0, all.length - at), at);
    until = at + samples.length;
  });
  for (const { time, run } of events) run(voice, (now = time));
  const translation = all.slice();
  spoken.forEach(({ from }, i) => {
    const sound = new Int16Array(clips[i].pcm.buffer);
    const loudest = sound.reduce((most, sample) => Math.max(most, Math.abs(sample)), 1);
    const start = Math.round(from * 24000);
    for (let k = 0; k < sound.length * 1.5; k++) {
      all[start + k] = Math.max(-32768, Math.min(32767, all[start + k] + (sound[Math.floor(k / 1.5)] * 5000) / loudest));
    }
  });
  return { translation, all };
}

function addTitle(text) {
  $("sounds").append(Object.assign(document.createElement("h2"), { textContent: text }));
}

const write = (text) => ($("report").textContent += `${text}\n`);

function report(title, [voice, { failed, clips, bursts }]) {
  write(`=== ${title}, ${label(voice)} ===`);
  if (failed) return write(`failed: ${failed}`);
  for (const { name, from, to, score } of clips) write(`  spoken ${from.toFixed(1)} to ${to.toFixed(1)} s  ${kind(score)}  ${name}`);
  bursts.forEach(({ from, seconds, scores, text }, i) => {
    write(`  heard  ${from.toFixed(1)} s, ${seconds.toFixed(1)} s long  ${scores.map(kind).join(" ")}  ${text}`);
    addSound($("sounds"), `${i + 1}`, bursts[i].sound);
  });
}

const kind = (score) => (score === null ? "?" : `${score > 0 ? "man" : "woman"} ${score.toFixed(1)}`);

const actions = {
  async samples() {
    for (const name of SENTENCES) {
      const clip = await load(name);
      for (const [title, voices] of Object.entries(SAMPLES)) {
        const results = await ask(voices, [clip]);
        addTitle(`${title}, ${clip.lang === "ja" ? "English" : "Japanese"}`);
        for (const [voice, result] of results) {
          if (result.failed) write(`${voice}: ${result.failed}`);
          else addSound($("sounds"), voice, result.all);
          write(`${voice}: ${result.bursts?.flatMap(({ scores }) => scores).map(kind).join(" ")}`);
        }
      }
    }
  },
  async talk(gap = GAP_MS) {
    window.runs = []; // the whole answers, to look into from the browser's console
    for (const talk of TALKS) {
      const clips = await Promise.all(talk.map((name) => load(name)));
      const results = await ask(COMPARED, clips, { gap, guided: true });
      window.runs.push(results);
      const voices = results.slice(0, KINDS.length).map(([, result]) => result);
      if (!voices.some(({ failed }) => failed)) {
        addTitle(`${clips[0].lang === "ja" ? "Japanese" : "English"} talk, voice follows the speaker`);
        const { all, translation } = follow(voices, clips);
        addSound($("sounds"), "Speakers (quiet) and translation", all);
        addSound($("sounds"), "Only the translation", translation);
      }
      for (const result of results) {
        addTitle(`${clips[0].lang === "ja" ? "Japanese" : "English"} talk, ${label(result[0])}`);
        report(`${clips[0].lang} talk`, result);
      }
    }
  },
  quick: () => actions.talk(QUICK_MS),
  /** Which model makes fewer mistakes in its live text: today's, or the newer one with and without instructions. */
  async mistakes() {
    for (const set of SETS) {
      const list = await (await fetch(`clips/${set}.json`)).json();
      const clips = await Promise.all(list.map((clip) => load(clip.file ?? clip.name, clip)));
      const [[today], [plain], [guided]] = await Promise.all([
        ask([undefined], clips, { score: true }),
        ask(["Charon"], clips, { score: true }),
        ask(["Charon"], clips, { score: true, guided: true }),
      ]);
      for (const [title, [, { failed, summary, details }]] of [["today's model", today], ["newer model", plain], ["newer model, with instructions", guided]]) {
        write([`=== ${set}, ${title} ===`, ...(failed.length ? [`failed: ${failed}`] : []), summary, details].join("\n"));
      }
    }
  },
  /** Google's newer model is known to say old words again when a sentence starts like an earlier one. */
  async repeat() {
    const clips = (await Promise.all(BEGINNINGS.map((name) => load(name)))).flatMap((clip) => {
      const half = Math.floor(clip.pcm.length / 4) * 2;
      return [clip, { ...clip, name: `${clip.name}, first half`, pcm: clip.pcm.slice(0, half) }, clip];
    });
    for (const result of await ask(COMPARED, clips)) {
      addTitle(label(result[0]));
      report("repeated beginnings", result);
    }
  },
};

if (code) {
  for (const id of buttons) {
    $(id).addEventListener("click", async () => {
      buttons.forEach((other) => ($(other).disabled = true));
      $("sounds").replaceChildren();
      $("report").textContent = "";
      $("progress").textContent = "Running…";
      await actions[id]().then(() => ($("progress").textContent = "Finished."), (error) => ($("progress").textContent = `Stopped: ${error.message}`));
      buttons.forEach((other) => ($(other).disabled = false));
    });
  }
} else {
  buttons.forEach((id) => ($(id).disabled = true));
  $("progress").replaceChildren(Object.assign(document.createElement("a"), { href: "../", textContent: "Sign in first" }), ", then open this page again.");
}
