import test from "node:test";
import assert from "node:assert/strict";
import { Checker, Recording } from "../live.js";

const newRow = () => ({ from: "ja", target: "en", source: "ガタン", translation: "Clunk", startedAt: 0, heardAt: 0 });
const checker = (answer) => new Checker({ check: async () => answer }, new Recording());

test("keeps the live line when the second check gives an empty or incomplete answer", async () => {
  for (const answer of [{ source: "", translation: "" }, { source: "ガタン", translation: "" }, {}]) {
    const row = newRow();
    assert.equal(await checker(answer).improve(row), false);
    assert.equal(row.translation, "Clunk");
  }
});

test("the clip for the second check starts before a short sentence whose text came late", async () => {
  const recording = new Recording();
  const CHUNK = 3200;
  for (let i = 0; i < 80; i++) recording.add(new Uint8Array(CHUNK).fill(i < 10 ? 1 : 0), 100_000 + i * 100); // speech in the first second
  const wav = Buffer.from(recording.clip(104_800, 104_800), "base64"); // its text came 4.8 s after the start
  assert.equal(wav.subarray(44).filter((byte) => byte === 1).length, 10 * CHUNK);
});
