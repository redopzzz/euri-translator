// Plays test recordings through the real services at normal speed and measures
// accuracy and delay, before and after the second check.
//
//   SERVICE_URL=https://… ACCESS_CODE=… node eval/run.js [clips.tsv]
//
// clips.tsv has one recording per line: file, language (ja or en), what is said,
// correct translation. File names are relative to clips.tsv. Files are 16 kHz, 16-bit, mono raw sound. To test a dialect,
// add your own recordings in the same format.

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { Checker, Recording, Service, Session, toBase64 } from "../live.js";
import { chrF, hearingError } from "./score.js";

const { SERVICE_URL, ACCESS_CODE } = process.env;
if (!SERVICE_URL || !ACCESS_CODE) throw new Error("Set SERVICE_URL and ACCESS_CODE.");
const list = process.argv[2] ?? new URL("data/clips.tsv", import.meta.url).pathname;
const clips = readFileSync(list, "utf8").trim().split("\n").map((line) => line.split("\t"));

const CHUNK_BYTES = 3200; // 100 ms
const SETTLE_MS = 20000; // longest wait for the last words and the check
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const service = new Service(SERVICE_URL, ACCESS_CODE);

async function play([file, lang, said, meaning]) {
  const pcm = readFileSync(resolve(dirname(list), file));
  const recording = new Recording();
  const checker = new Checker(service, recording);
  const rows = new Set();
  const live = new Map();
  const checks = [];
  let firstWords;
  let lastChange;
  let session;
  await new Promise((ready, fail) => {
    session = new Session(service, lang === "ja" ? "en" : "ja", {
      row: (row) => {
        rows.add(row);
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
  const silence = Buffer.alloc(CHUNK_BYTES);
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
    recording.add(new Uint8Array(chunk));
    session.send(toBase64(chunk));
    await sleep(started + (i + 1) * 100 - Date.now());
  }
  session.stop();
  const checked = await Promise.all(checks);

  const join = (items, field) => [...items].map((row) => row[field]).join(" ");
  const spoken = [...rows].filter((row) => !row.noise);
  const before = [...rows].map((row) => live.get(row) ?? row);
  return {
    file,
    lang,
    said,
    meaning,
    live: { source: join(before, "source"), translation: join(before, "translation") },
    checked: { source: join(spoken, "source"), translation: join(spoken, "translation") },
    allChecked: checked.length > 0 && checked.every(Boolean),
    firstWordsSeconds: firstWords ? (firstWords - started) / 1000 : null,
    finalSeconds: lastChange ? Math.max(0, lastChange - spokenUntil) / 1000 : null,
  };
}

const results = [];
for (const clip of clips) {
  const result = await play(clip);
  for (const stage of ["live", "checked"]) {
    result[stage].hearingError = hearingError(result.said, result[stage].source, result.lang);
    result[stage].chrF = chrF(result.meaning, result[stage].translation);
  }
  results.push(result);
  console.log(`\n${result.file}\n  said     ${result.said}\n  correct  ${result.meaning}`);
  console.log(`  live     ${result.live.translation}\n  checked  ${result.checked.translation}`);
}
writeFileSync(new URL("results.json", import.meta.url), JSON.stringify(results, null, 2));

const average = (items, pick) => {
  const values = items.map(pick).filter((value) => value !== null);
  return values.length ? (values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(2) : "none";
};
for (const lang of ["ja", "en"]) {
  const set = results.filter((result) => result.lang === lang);
  if (!set.length) continue;
  console.log(`\n${lang === "ja" ? "Japanese to English" : "English to Japanese"}, ${set.length} clips`);
  for (const stage of ["live", "checked"]) {
    const error = average(set, (result) => result[stage].hearingError * 100);
    console.log(`  ${stage.padEnd(8)} heard wrong ${error}%   chrF ${average(set, (result) => result[stage].chrF)}`);
  }
  console.log(`  first words after ${average(set, (result) => result.firstWordsSeconds)} s, final text ${average(set, (result) => result.finalSeconds)} s after speech ends`);
  console.log(`  second check worked on ${set.filter((result) => result.allChecked).length} of ${set.length}`);
}
process.exit(0);
