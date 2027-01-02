import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { matchLabels } from "../eval/measure.js";

test("counts who is speaking, whatever numbers the voices got", () => {
  const lines = (...pairs) => pairs.map(([person, label]) => ({ person, label }));
  assert.deepEqual(matchLabels(lines(["A", 2], ["B", 1], ["A", 2], ["B", null])), { right: 3, none: 1 });
  assert.deepEqual(matchLabels(lines(["A", 1], ["B", 1], ["A", 1])), { right: 2, none: 0 }, "two people under one label");
  assert.deepEqual(matchLabels(lines(["A", 1], ["A", 2], ["A", 1])), { right: 2, none: 0 }, "one person under two labels");
});

test("every fact in the work test is found in its own correct translation", async () => {
  const read = async (name) => JSON.parse(await readFile(new URL(`../eval/clips/${name}.json`, import.meta.url)));
  const clips = [...(await read("work")), ...(await read("new")), ...(await read("everyday")), ...(await read("everyday-new")), ...(await read("memory")), ...(await read("hard")).filter(({ must }) => must), ...(await read("casual")).filter(({ must }) => must), ...(await read("tagalog")).filter(({ must }) => must), ...(await read("taglish")), ...(await read("indonesian")).filter(({ must }) => must), ...(await read("tagalog-english")).filter(({ must }) => must)];
  for (const { meaning, must } of clips) {
    assert.ok(must.length > 0);
    for (const fact of must) assert.match(meaning, new RegExp(fact, "i"));
  }
});
