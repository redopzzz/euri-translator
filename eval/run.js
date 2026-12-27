// Plays test recordings through the real services at normal speed and measures
// accuracy and delay, before and after the second check.
//
//   SERVICE_URL=https://… ACCESS_CODE=… node eval/run.js [clips.tsv]
//
// clips.tsv has one recording per line: file, language (such as ja or en), what is said,
// correct translation, and optionally the language to translate into. File names are relative to clips.tsv. Files are 16 kHz, 16-bit, mono raw sound. To test a dialect,
// add your own recordings in the same format.
//
// To test without a command line, open eval/ on the website instead.

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { Service } from "../live.js";
import { details, measure, summary } from "./measure.js";

const { SERVICE_URL, ACCESS_CODE } = process.env;
if (!SERVICE_URL || !ACCESS_CODE) throw new Error("Set SERVICE_URL and ACCESS_CODE.");
const list = process.argv[2] ?? new URL("data/clips.tsv", import.meta.url).pathname;
const clips = readFileSync(list, "utf8").trim().split("\n").map((line) => line.split("\t"));

const service = new Service(SERVICE_URL, ACCESS_CODE);
const results = [];
for (const [name, lang, said, meaning, to] of clips) {
  const pcm = new Uint8Array(readFileSync(resolve(dirname(list), name)));
  const result = await measure(service, null, { name, lang, to, said, meaning, pcm });
  results.push(result);
  console.log(`\n${details(result)}`);
}
writeFileSync(new URL("results.json", import.meta.url), JSON.stringify(results, null, 2));
console.log(`\n${summary(results)}`);
process.exit(0);
