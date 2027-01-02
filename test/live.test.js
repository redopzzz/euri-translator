import test from "node:test";
import assert from "node:assert/strict";
import { Checker, Recording, Session } from "../live.js";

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

test("a Tagalog clip goes on until now, because its last sentence is often never written", async () => {
  const ends = async (from) => {
    let end;
    const recording = { clip: (_, to) => ((end = to), "") };
    await new Checker({ check: async () => ({}) }, recording).improve({ ...newRow(), from, heardAt: 5 });
    return end === 5 ? "last word" : "now";
  };
  assert.deepEqual(await Promise.all(["fil", "ja", "en", "id"].map(ends)), ["now", "last word", "last word", "last word"]);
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

test("connects again when the live model never answers, and leaves a working connection alone", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const sockets = [];
  const real = globalThis.WebSocket;
  t.after(() => (globalThis.WebSocket = real));
  globalThis.WebSocket = class {
    static OPEN = 1;
    readyState = 1;
    constructor() {
      sockets.push(this);
    }
    send() {}
    close() {
      this.onclose({ reason: "" });
    }
  };
  const settle = () => new Promise((done) => setImmediate(done));
  let ready = 0;
  const on = { ready: () => ready++, reconnecting() {}, fail: assert.fail };
  new Session({ pass: async () => "pass" }, { from: "ja", to: "en" }, on);
  await settle();
  assert.equal(sockets.length, 1);
  t.mock.timers.tick(8000); // no answer
  await settle();
  t.mock.timers.tick(1000);
  await settle();
  assert.equal(sockets.length, 2);
  sockets[1].onmessage({ data: JSON.stringify({ setupComplete: {} }) });
  t.mock.timers.tick(20_000);
  await settle();
  assert.deepEqual([ready, sockets.length], [1, 2]);
});

test("sends the last 4 lines as context and up to 16 older ones apart", async () => {
  const sent = [];
  const long = new Checker({ check: async (request) => (sent.push(request), { source: request.heard, translation: "x" }) }, new Recording());
  for (let i = 1; i <= 25; i++) await long.improve({ from: "ja", target: "en", source: `line ${i}.`, translation: "x", startedAt: 0, heardAt: 5 });
  assert.equal(sent[3].earlier, "");
  const { context, earlier } = sent.at(-1);
  assert.deepEqual([context.split("\n").length, earlier.split("\n").length], [4, 16]);
  assert.match(context, /^line 21\. => x\n/);
  assert.match(earlier, /^line 5\..*line 20\. => x$/s);
});

test("notices whether somebody is talking right now, and not because of steady noise", () => {
  /** Ten seconds at one level, then one second at another. */
  const isSpeaking = (before, now) => {
    const recording = new Recording();
    for (let i = 0; i < 110; i++) recording.add(new Uint8Array(new Int16Array(1600).fill(i < 100 ? before : now).buffer));
    return recording.isSpeaking();
  };
  assert.equal(new Recording().isSpeaking(), false);
  assert.equal(isSpeaking(50, 2000), true);
  assert.equal(isSpeaking(50, 60), false);
  assert.equal(isSpeaking(0, 20), false, "hiss");
  assert.equal(isSpeaking(3000, 4000), false, "machines");
});

test("tells the speech recognizer once when somebody stops talking, so that it does not wait", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const sent = [];
  let socket;
  const real = globalThis.WebSocket;
  t.after(() => (globalThis.WebSocket = real));
  globalThis.WebSocket = class {
    static OPEN = 1;
    readyState = 1;
    constructor() { socket = this; }
    send(text) { sent.push(JSON.parse(text)); }
    close() {}
  };
  const ignore = () => {};
  const on = { row: ignore, close: ignore, voice: ignore, ready: ignore, reconnecting: ignore, fail: ignore };
  const ends = async (from, to) => {
    const session = new Session({ pass: async () => "token" }, { from, to }, on);
    await new Promise(setImmediate);
    socket.onmessage({ data: JSON.stringify({ setupComplete: {} }) });
    const recording = new Recording();
    sent.length = 0;
    for (const level of [...Array(20).fill(5), ...Array(20).fill(3000), ...Array(20).fill(5)]) {
      recording.add(new Uint8Array(new Int16Array(1600).fill(level).buffer));
      session.send("AA", recording);
    }
    session.stop(true);
    return sent.flatMap(({ realtimeInput }, i) => (realtimeInput.audioStreamEnd ? [i] : []));
  };
  assert.deepEqual(await ends("ceb", "en"), [47], "0.8 s after the last sound");
  assert.deepEqual(await ends("ja", "en"), []);
});

test("gives the second check only the sound of the sentence itself, when it is known where that began", async () => {
  const sizes = [];
  const recording = new Recording();
  for (let i = 0; i < 200; i++) recording.add(new Uint8Array(3200), i * 100);
  const check = async ({ audio }) => (sizes.push((Buffer.from(audio, "base64").length - 44) / 3200), {});
  const row = { from: "ceb", target: "en", source: "Okay ra ka?", translation: "", startedAt: 16000, heardAt: 18000 };
  await new Checker({ check }, recording).improve({ ...row });
  await new Checker({ check }, recording).improve({ ...row, soundFrom: 15000 });
  assert.deepEqual(sizes, [82, 37]);
});

test("keeps words the Bisaya recognizer heard when the check hears only a laugh", async () => {
  const improve = async (source, times) => {
    const row = { from: "en", target: "ceb", source, translation: "first", startedAt: 0, heardAt: 1, times };
    const improved = await checker({ source: "(笑)", translation: "(笑)" }).improve(row);
    return [improved, row.source, row.translation];
  };
  assert.deepEqual(await improve("How are you?", {}), [false, "How are you?", "first"]);
  assert.deepEqual(await improve("Hahaha, haha.", {}), [true, "(笑)", "(笑)"]);
  assert.deepEqual(await improve("そうそう そうそう"), [true, "(笑)", "(笑)"], "other languages stay as they were");
});
