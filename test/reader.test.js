import assert from "node:assert/strict";
import test from "node:test";
import { Reader } from "../voices/reader.js";

/** A reader with a connection that `answer(message, reply)` plays. */
async function open(t, answer) {
  const sent = [];
  const before = globalThis.WebSocket;
  t.after(() => (globalThis.WebSocket = before));
  globalThis.WebSocket = class {
    constructor() {
      this.reply = (message) => this.onmessage({ data: JSON.stringify(message) });
      sockets.push(this);
      queueMicrotask(() => this.onopen());
    }
    send(text) {
      const message = JSON.parse(text);
      if (message.setup) return this.reply({ setupComplete: {} });
      sent.push(message);
      answer?.(message, this.reply);
    }
    close() {}
  };
  const sockets = [];
  const heard = [];
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const reader = new Reader({ pass: async () => "token" }, { from: "ceb", to: "en" }, (data) => heard.push(data), () => heard.push("done"));
  for (let i = 0; i < 10; i++) await null;
  return { reader, sent, heard, sockets };
}
const sound = { serverContent: { modelTurn: { parts: [{ inlineData: { data: "AAAA" } }] } } };
const end = { serverContent: { turnComplete: true } };

test("reads one line after the other", async (t) => {
  const { reader, sent, heard, sockets } = await open(t);
  reader.read("One.");
  reader.read("Two.");
  assert.deepEqual(sent, [{ realtimeInput: { text: "«One.»" } }]);
  sockets[0].reply(sound);
  sockets[0].reply(end);
  assert.deepEqual([sent.length, sent[1].realtimeInput.text, heard.length], [2, "«Two.»", 2]);
});

test("sends a line the other way when no sound comes, and keeps the way that works", async (t) => {
  const { reader, sent } = await open(t, (message, reply) => message.clientContent && [sound, end].forEach(reply));
  reader.read("One.");
  t.mock.timers.tick(4000);
  assert.equal(sent[1].clientContent.turns[0].parts[0].text, "«One.»");
  reader.read("Two.");
  assert.ok(sent[2].clientContent, "the way that worked");
  assert.match(reader.state, /^connected, 2 read, 0 waiting, last problem: no sound after 4 s, way 1/);
});

test("says why it cannot read, and gives up after a while", async (t) => {
  const { reader, sockets } = await open(t);
  for (let i = 0; i < 5; i++) {
    sockets.at(-1).onclose({ code: 1011, reason: "You exceeded your quota" });
    t.mock.timers.tick(20000);
    for (let j = 0; j < 10; j++) await null;
  }
  assert.equal(sockets.length, 5);
  assert.match(reader.state, /^gave up, 0 read, 0 waiting, last problem: connection closed, 1011 You exceeded your quota/);
});

test("says when a line is over or cut off", async (t) => {
  const { reader, heard, sockets } = await open(t);
  reader.read("Stop that.");
  sockets[0].reply(sound);
  assert.deepEqual(heard, ["AAAA"]);
  sockets[0].onclose({ code: 1006, reason: "" });
  assert.deepEqual(heard, ["AAAA", "done"]);
});

test("tries a new connection when nothing is heard, then goes on with the next line", async (t) => {
  let silent = 1; // connections that say nothing
  const { reader, sent, heard, sockets } = await open(t, (message, reply) => sockets.length > silent && [sound, end].forEach(reply));
  const silence = async () => {
    t.mock.timers.tick(4000);
    for (let i = 0; i < 10; i++) await null;
  };
  reader.read("One.");
  await silence();
  await silence();
  assert.deepEqual([sockets.length, sent.length, heard], [2, 3, ["AAAA", "done"]], "read by the new connection");
  silent = 9;
  reader.read("Two.");
  for (let i = 0; i < 4; i++) await silence();
  assert.deepEqual([sockets.length, sent.length, heard.length], [3, 7, 3], "four tries, and no sound");
  silent = 0;
  reader.read("Three.");
  assert.equal(heard.length, 5);
});
