// Plays recordings through the app's own code and scores the result.
// Used by run.js (command line) and page.js (browser).

import { Checker, Recording, Session, toBase64 } from "../live.js";
import { chrF, hearingError } from "./score.js";

const CHUNK_BYTES = 3200; // 100 ms
const SETTLE_MS = 20000; // longest wait for the last words and the check
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** Milliseconds of quiet before the first loud sound. */
function startOfSpeech(pcm) {
  const samples = new Int16Array(pcm.buffer, pcm.byteOffset, pcm.length / 2);
  return Math.max(0, samples.findIndex((sample) => Math.abs(sample) > 1600)) / 16;
}

/** Plays one clip { name, lang, said, meaning, pcm } at normal speed and scores it. */
export async function measure(service, { name, lang, said, meaning, pcm }) {
  const problems = [];
  const models = [];
  const watched = {
    pass: (target) => service.pass(target),
    check: (request) =>
      service.check(request).then(
        (answer) => (models.push(answer.model), answer),
        (error) => {
          problems.push(error.message);
          throw error;
        },
      ),
  };
  const recording = new Recording();
  const checker = new Checker(watched, recording);
  const rows = new Set();
  const live = new Map();
  const checks = [];
  let firstWords;
  let lastChange;
  let session;
  await new Promise((ready, fail) => {
    session = new Session(watched, lang === "ja" ? "en" : "ja", {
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
    session.send(toBase64(chunk));
    await sleep(started + (i + 1) * 100 - Date.now());
  }
  session.stop();
  const checked = await Promise.all(checks);

  const join = (items, field) => [...items].map((row) => row[field]).join(" ");
  const spoken = [...rows].filter((row) => !row.noise);
  const before = [...rows].map((row) => live.get(row) ?? row);
  const result = {
    name,
    lang,
    said,
    meaning,
    live: { source: join(before, "source"), translation: join(before, "translation") },
    checked: { source: join(spoken, "source"), translation: join(spoken, "translation") },
    problems,
    models,
    allChecked: checked.length > 0 && checked.every(Boolean),
    firstWordsSeconds: firstWords ? Math.max(0, firstWords - speechStart) / 1000 : null,
    finalSeconds: lastChange ? Math.max(0, lastChange - spokenUntil) / 1000 : null,
  };
  for (const stage of ["live", "checked"]) {
    // A clip where nobody speaks has nothing to score: the right answer is no text.
    result[stage].hearingError = said ? hearingError(said, result[stage].source, lang) : null;
    result[stage].chrF = said ? chrF(meaning, result[stage].translation) : null;
  }
  return result;
}

const average = (items, pick) => {
  const values = items.map(pick).filter((value) => value !== null);
  return values.length ? (values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(1) : "none";
};

/** Averages for each group of clips, as text. */
export function summary(results) {
  const lines = [];
  for (const [group, set] of Map.groupBy(results, ({ group, lang }) => group ?? lang)) {
    lines.push(`${group}: ${set.length} clips`);
    for (const stage of ["live", "checked"]) {
      const error = average(set, ({ [stage]: { hearingError: wrong } }) => (wrong === null ? null : wrong * 100));
      lines.push(`  ${stage.padEnd(8)} heard wrong ${error}%   chrF ${average(set, (result) => result[stage].chrF)}`);
    }
    const [first, final] = ["firstWordsSeconds", "finalSeconds"].map((name) => average(set, (result) => result[name]));
    lines.push(`  first words ${first} s after speech starts, final text ${final} s after speech ends`);
    lines.push(`  second check worked on ${set.filter((result) => result.allChecked).length} of ${set.length}`);
  }
  return lines.join("\n");
}

/** One clip in full: what was said, what the app showed, and any errors. */
export function details({ name, said, meaning, live, checked, models, problems, firstWordsSeconds, finalSeconds }) {
  return [
    name,
    `  said     ${said || "(nobody speaks)"}`,
    `  heard    ${checked.source}`,
    `  correct  ${meaning}`,
    `  live     ${live.translation}`,
    `  checked  ${checked.translation}`,
    `  model    ${models.join(", ") || "none"}, first words ${firstWordsSeconds?.toFixed(1)} s, final ${finalSeconds?.toFixed(1)} s`,
    ...problems.map((problem) => `  problem  ${problem}`),
  ].join("\n");
}
