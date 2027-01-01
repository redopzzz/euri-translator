// Plays recordings through the app's own code and scores the result.
// Used by run.js (command line) and page.js (browser).

import { Checker, Recording, Session, toBase64 } from "../live.js";
import { Timeline } from "../voices/timeline.js";
import { chrF, hearingError } from "./score.js";

const CHUNK_BYTES = 3200; // 100 ms
const STAGES = ["live", "checked", "trial"]; // the live text, then after each version of the second check
const SETTLE_MS = 20000; // longest wait for the last words and the check
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** Milliseconds of quiet before the first loud sound. */
function startOfSpeech(pcm) {
  const samples = new Int16Array(pcm.buffer, pcm.byteOffset, pcm.length / 2);
  return Math.max(0, samples.findIndex((sample) => Math.abs(sample) > 1600)) / 16;
}

/**
 * Plays one clip { name, lang, to, said, meaning, must, before, pcm } at normal speed and scores it.
 * `before` holds the lines { source, translation } that came just before.
 * With `trial`, a second service, both versions of the second check get exactly the same recording and text.
 */
export async function measure(service, trial, { name, lang, to = lang === "ja" ? "en" : "ja", said, meaning, must = [], before: context = [], pcm }) {
  const problems = [];
  const models = [];
  const trials = []; // answers of the trial version, one per finished row
  const watched = {
    pass: (direction) => service.pass(direction),
    check: (request) => {
      if (request.quick) return service.check(request);
      const answer = trial?.check(request).catch((error) => problems.push(`trial: ${error.message}`) && null);
      trials.push(answer);
      return service.check(request).then(
        (answer) => (models.push(answer.model), answer),
        (error) => {
          problems.push(error.message);
          throw error;
        },
      );
    },
  };
  const recording = new Recording();
  const checker = new Checker(watched, recording);
  checker.history = context;
  const rows = new Set();
  const live = new Map();
  const checks = [];
  let firstWords;
  let lastChange;
  let session;
  await new Promise((ready, fail) => {
    session = new Session(watched, { from: lang, to }, {
      row: (row) => {
        rows.add(row);
        if (live.has(row) && !row.checked) live.set(row, { ...row }); // its last words came late
        lastChange = Date.now();
        if (row.translation) firstWords ??= Date.now();
      },
      close: (row) => {
        live.set(row, { ...row });
        checks.push(row.source ? checker.improve(row).then((ok) => (ok && (lastChange = Date.now()), ok)) : false);
      },
      voice() {},
      ready,
      reconnecting() {},
      fail,
    });
  });

  const started = Date.now();
  const speechStart = started + startOfSpeech(pcm);
  const silence = new Uint8Array(CHUNK_BYTES);
  let spokenUntil = 0;
  for (let i = 0; ; i++) {
    const speaking = i * CHUNK_BYTES < pcm.length;
    if (!speaking) {
      spokenUntil ||= Date.now();
      const quiet = Date.now() - Math.max(spokenUntil, lastChange ?? 0);
      const finished = rows.size > 0 && live.size === rows.size && quiet > 4000;
      if (finished || Date.now() - spokenUntil > SETTLE_MS) break;
    }
    const chunk = speaking ? pcm.subarray(i * CHUNK_BYTES, (i + 1) * CHUNK_BYTES) : silence;
    recording.add(chunk);
    session.send(toBase64(chunk), recording);
    await sleep(started + (i + 1) * 100 - Date.now());
  }
  session.stop();
  const checked = await Promise.all(checks);
  const tried = await Promise.all(trials);

  const join = (items, field) => [...items].map((row) => row[field]).join(" ");
  const before = [...rows].map((row) => live.get(row) ?? row);
  const texts = (items) => ({ source: join(items, "source"), translation: join(items, "translation") });
  const finished = [...live.keys()].filter(({ source }) => source); // in the order of the checks
  const result = {
    name,
    lang,
    said,
    meaning,
    live: texts(before),
    checked: texts(rows),
    // Where the trial version failed, the live text would stay on screen.
    ...(trial && { trial: texts(finished.map((row, i) => (tried[i]?.translation ? tried[i] : live.get(row)))) }),
    problems,
    sounds: tried.flatMap((answer) => (answer?.sounds ? `${answer.sounds} | ${answer.verb || answer.recognized || ""}` : [])), // what the trial version heard, before choosing words
    models: trial ? [...models, ...tried.map((answer) => `trial ${answer?.model ?? "failed"}`)] : models,
    facts: must.length,
    foreign: before.filter((row) => row.foreign).length, // lines heard in a language that was not chosen
    hidden: [...rows].filter((row) => row.foreign && !row.checked).length, // and shown as "Not sure", without text
    lines: rows.size,
    allChecked: checked.length > 0 && checked.every(Boolean),
    firstWordsSeconds: firstWords ? Math.max(0, firstWords - speechStart) / 1000 : null,
    finalSeconds: lastChange ? Math.max(0, lastChange - spokenUntil) / 1000 : null,
  };
  for (const stage of STAGES.filter((name) => result[name])) {
    // Facts that must be right, such as numbers and "not". Each is a pattern to find in the translation.
    result[stage].missing = must.filter((fact) => !new RegExp(fact, "i").test(plain(result[stage].translation)));
    // A clip where nobody speaks has nothing to score: the right answer is no text.
    result[stage].hearingError = said ? hearingError(said, result[stage].source, lang) : null;
    result[stage].chrF = said ? chrF(meaning, result[stage].translation) : null;
  }
  return result;
}

// "3mm" and "3 mm" are both right.
const plain = (text) => text.replace(/\[\[|\]\]/g, "").replaceAll("’", "'").replace(/(\d)mm\b/g, "$1 mm");

const average = (items, pick) => {
  const values = items.map(pick).filter((value) => value !== null);
  return values.length ? (values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(1) : "none";
};

/** Averages for each group of clips, as text. */
export function summary(results) {
  const lines = [];
  for (const [group, set] of Map.groupBy(results, ({ group, lang }) => group ?? lang)) {
    lines.push(`${group}: ${set.length} clips`);
    const facts = set.reduce((sum, result) => sum + result.facts, 0);
    for (const stage of STAGES.filter((name) => set[0][name])) {
      const error = average(set, ({ [stage]: { hearingError: wrong } }) => (wrong === null ? null : wrong * 100));
      const wrong = set.reduce((sum, result) => sum + result[stage].missing.length, 0);
      const right = facts ? `   facts right ${facts - wrong} of ${facts}` : "";
      lines.push(`  ${stage.padEnd(8)} heard wrong ${error}%   chrF ${average(set, (result) => result[stage].chrF)}${right}`);
    }
    const [first, final] = ["firstWordsSeconds", "finalSeconds"].map((name) => average(set, (result) => result[name]));
    lines.push(`  first words ${first} s after speech starts, final text ${final} s after speech ends`);
    lines.push(`  second check worked on ${set.filter((result) => result.allChecked).length} of ${set.length}`);
  }
  return lines.join("\n");
}

/** One clip in full: what was said, what the app showed, and any errors. */
export function details(result) {
  const { name, said, meaning, live, checked, trial, sounds, foreign, hidden, lines, models, problems, firstWordsSeconds, finalSeconds } = result;
  const wrong = ({ missing }) => missing.map((fact) => `  WRONG    ${fact}`);
  return [
    name,
    `  said     ${said || "(nobody speaks)"}`,
    `  heard    ${checked.source}`,
    ...(foreign ? [`  first    ${live.source}`, `  other    ${foreign} of ${lines} lines heard in another language, ${hidden} shown without text`] : []),
    ...(trial ? [`  trial    ${trial.source}`] : []),
    `  correct  ${meaning}`,
    `  live     ${live.translation}`,
    `  checked  ${checked.translation}`,
    ...wrong(checked),
    ...(trial ? [`  trial    ${trial.translation}`, ...wrong(trial)] : []),
    ...sounds.map((sound) => `  sounds   ${sound}`),
    `  model    ${models.join(", ") || "none"}, first words ${firstWordsSeconds?.toFixed(1) ?? "-"} s, final ${finalSeconds?.toFixed(1) ?? "-"} s`,
    ...problems.map((problem) => `  problem  ${problem}`),
  ].join("\n");
}

const GAP_MS = 1200; // quiet between two people
const LAST_WORDS_MS = 8000;

/**
 * Plays a talk between several people, one clip { name, said, person, pcm } after another, and
 * checks who the app thinks said each line. Leaves out the second check, so it does not use its limit.
 */
export async function measureTalk(service, clips) {
  const timeline = new Timeline();
  const voices = new Worker(new URL("../voices/worker.js", import.meta.url), { type: "module" });
  let problem = "";
  voices.onmessage = ({ data }) => (data.failed ? (problem = data.failed) : (timeline.pieces = data.pieces));
  const rows = new Set();
  let session;
  await new Promise((ready, fail) => {
    session = new Session(service, { from: "ja", to: "en" }, {
      row: (row) => rows.add(row),
      close: (row) => row.words && timeline.measure(row.words[0], row.words.previous),
      voice() {},
      ready,
      reconnecting() {},
      fail,
    });
  });
  const quiet = new Uint8Array(GAP_MS * 32); // 32 bytes for each ms
  const parts = [...clips.flatMap(({ pcm }) => [pcm, quiet]), new Uint8Array(LAST_WORDS_MS * 32)];
  const sound = new Uint8Array(await new Blob(parts).arrayBuffer());
  const started = Date.now();
  for (let i = 0; i * CHUNK_BYTES < sound.length; i++) {
    const chunk = sound.slice(i * CHUNK_BYTES, (i + 1) * CHUNK_BYTES);
    session.send(toBase64(chunk));
    voices.postMessage({ samples: chunk.buffer, time: Date.now() });
    await sleep(started + (i + 1) * 100 - Date.now());
  }
  session.stop();
  voices.terminate();

  // The line belongs to the clip whose text is most like it, whatever the timing says.
  const lines = [...rows].filter(({ words }) => words).map((row) => {
    const likeness = clips.map(({ said }) => chrF(said, row.source));
    const { person } = clips[likeness.indexOf(Math.max(...likeness))];
    const times = row.words.map(({ time }) => ((time - started) / 1000).toFixed(1));
    return { person, label: timeline.who(row.words), source: row.source, times };
  });
  const { right, none } = matchLabels(lines);
  let at = 0;
  const heard = clips.map(({ name, person, pcm }) => {
    const from = at;
    at += (pcm.length + quiet.length) / 32000;
    return `  sound  ${person}  ${from.toFixed(1)} to ${(from + pcm.length / 32000).toFixed(1)} s  ${name}`;
  });
  const seconds = (time) => ((time - started) / 1000).toFixed(1);
  return [
    `Who is speaking: ${right} of ${lines.length} lines right, ${none} without a label, ${lines.length - right - none} wrong`,
    `  text delay ${(timeline.delay / 1000).toFixed(1)} s, measured ${timeline.delays.length} times`,
    ...(problem ? [`  problem  ${problem}`] : []),
    ...heard,
    ...timeline.pieces.map(({ from, to, person }) => `  voice  ${person ?? "?"}  ${seconds(from)} to ${seconds(to)} s`),
    ...lines.map(({ person, label, source, times }) => `  line   ${person} -> ${label ?? "?"}  ${source}  [${times.join(" ")}]`),
  ].join("\n");
}

/** Counts lines { person, label } with the right label. Each person's own label is the one they got most often. */
export function matchLabels(lines) {
  const labels = new Map(); // label -> person
  const pairs = Map.groupBy(lines.filter(({ label }) => label !== null), ({ label, person }) => `${label} ${person}`);
  for (const [{ label, person }] of [...pairs.values()].sort((a, b) => b.length - a.length)) {
    if (!labels.has(label) && ![...labels.values()].includes(person)) labels.set(label, person);
  }
  return {
    right: lines.filter(({ label, person }) => label !== null && labels.get(label) === person).length,
    none: lines.filter(({ label }) => label === null).length,
  };
}
