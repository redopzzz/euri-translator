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

test("in a trial, a Tagalog clip goes on until now, because its last sentence is often never written", async () => {
  const ends = async (from, trial) => {
    let end;
    const recording = { clip: (_, to) => ((end = to), "") };
    await new Checker({ trial, check: async () => ({}) }, recording).improve({ ...newRow(), from, heardAt: 5 });
    return end === 5 ? "last word" : "now";
  };
  assert.deepEqual(await Promise.all([ends("fil", true), ends("fil", false), ends("ja", true)]), ["now", "last word", "last word"]);
});

test("notices steady noise, but neither a quiet room, nor silence, nor too little sound", () => {
  // Pieces of 100 ms: speech for 8, then a pause of 2.
  const place = (speech, pause, count = 200) => {
    const recording = new Recording();
    for (let i = 0; i < count; i++) {
      const strength = i % 10 < 8 ? speech : pause;
      recording.add(new Uint8Array(Int16Array.from({ length: 1600 }, (_, n) => (n % 2 ? strength : -strength)).buffer));
    }
    return recording.isLoudPlace();
  };
  assert.equal(place(3000, 1000), true);
  assert.equal(place(300, 100), true, "also when everything is recorded quietly");
  assert.equal(place(3000, 100), false);
  assert.equal(place(3000, 0), false);
  assert.equal(place(0, 0), false);
  assert.equal(place(3000, 1000, 50), false);
});
