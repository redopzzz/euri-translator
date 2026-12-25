// Pairs the downloaded recordings with their translations. Called by prepare.sh.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const count = Number(process.argv[2]);
const read = (lang) =>
  readFileSync(`data/${lang}/dev.tsv`, "utf8")
    .trim()
    .split("\n")
    .map((line) => line.split("\t"))
    .map(([id, file, text]) => ({ id, file: `data/${lang}/audio/dev/${file}`, text }));
const sets = { ja: read("ja_jp"), en: read("en_us") };

const clips = [];
for (const [lang, other] of [["ja", "en"], ["en", "ja"]]) {
  const translations = new Map(sets[other].map(({ id, text }) => [id, text]));
  const seen = new Set();
  for (const { id, file, text } of sets[lang]) {
    if (seen.size === count) break;
    if (seen.has(id) || !translations.has(id) || !existsSync(file)) continue;
    seen.add(id);
    const pcm = `data/${lang}-${id}.pcm`;
    execFileSync("ffmpeg", ["-v", "error", "-y", "-i", file, "-ar", "16000", "-ac", "1", "-f", "s16le", pcm]);
    clips.push([`${lang}-${id}.pcm`, lang, text, translations.get(id)].join("\t"));
  }
}
writeFileSync("data/clips.tsv", clips.join("\n") + "\n");
console.log(`${clips.length} clips ready in eval/data/clips.tsv`);
