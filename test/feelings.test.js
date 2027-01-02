import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { describe, median, scoreFeelings } from "../eval/feelings-score.js";
import { CALM, FEELINGS } from "../worker/feelings.js";
import worker from "../worker/worker.js";

const call = async (path, body) => {
  const response = await worker.fetch(
    new Request(`https://x.workers.dev${path}`, { method: "POST", headers: { Authorization: "Bearer a-good-access-code" }, body: JSON.stringify(body) }),
    { GEMINI_API_KEY: "key", ACCESS_CODES: "a-good-access-code" },
  );
  return response.json();
};
const sentence = { from: "ja", target: "en", audio: "UklGRg==", heard: "もういい", context: "" };

/** Google answers every check with this feeling. Returns what it was asked. */
function google(t, feeling) {
  const answer = { sounds: "もういい", feeling, source: "もういい", translation: "That's enough!" };
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({ name: "auth_tokens/abc", candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }] }));
  return () => JSON.parse(fetch.mock.calls.at(-1).arguments[1].body);
}

test("the check names a feeling only when asked, and only a clear one", async (t) => {
  const asked = google(t, "angry");
  assert.equal((await call("/check", { ...sentence, feelings: true })).feeling, "angry");
  const withFeelings = asked();
  assert.deepEqual(withFeelings.generationConfig.responseSchema.propertyOrdering, ["sounds", "feeling", "source", "translation"]);
  assert.match(withFeelings.systemInstruction.parts[0].text, /"feeling": how the speaker sounds/);

  assert.equal("feeling" in (await call("/check", sentence)), false);
  const normal = asked();
  assert.deepEqual(normal.generationConfig.responseSchema.propertyOrdering, ["sounds", "source", "translation"]);
  assert.doesNotMatch(normal.systemInstruction.parts[0].text, /"feeling"/);

  assert.equal("feeling" in (await call("/check", { ...sentence, from: "fil", target: "ja", feelings: true })), false, "not tried with other languages");
  t.mock.restoreAll();
  for (const word of [CALM, "ANGRY!", "constructor", undefined]) {
    google(t, word);
    assert.equal((await call("/check", { ...sentence, feelings: true })).feeling, "", String(word));
    t.mock.restoreAll();
  }
});

test("the voice with feelings reads, in the chosen voice, and only when asked", async (t) => {
  const asked = google(t, "");
  const setup = async (body) => (await call("/pass", { from: "ja", target: "en", ...body }), asked().bidiGenerateContentSetup);
  const reading = await setup({ reader: "feelings", voice: "Charon" });
  assert.equal(reading.model, "models/gemini-4-live");
  assert.equal(reading.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName, "Charon");
  assert.match(reading.systemInstruction.parts[0].text, /in English[^]*\(angry\)/);
  assert.match((await setup({ voice: "Charon" })).model, /live-translate/);
  assert.match((await setup({ reader: true })).model, /live-translate/, "Japanese has a live translation");
  const bisaya = await setup({ from: "ceb", reader: true });
  assert.doesNotMatch(bisaya.systemInstruction.parts[0].text, /round brackets/);
});

test("scores labels: right, missed, wrong, and false alarms on calm speech", () => {
  const said = [["angry", "angry"], ["sad", "calm"], ["happy", "surprised"], ["calm", "calm"], ["calm", "sad"]];
  const [score, ...more] = scoreFeelings(said.map(([feeling, heard]) => ({ lang: "ja", feeling, heard })));
  assert.deepEqual(score, { lang: "ja", felt: 3, right: 1, missed: 1, wrong: 1, calm: 2, falseAlarms: 1 });
  assert.equal(more.length, 0);
  assert.match(describe(score), /1 of 3 right, 1 without a label, 1 with a wrong label. Calm: 1 of 2/);
  assert.deepEqual([median([3, 1, 2]), median([])], [2, null]);
});

test("every test recording exists and has a known feeling", () => {
  const clips = new URL("../eval/clips/", import.meta.url);
  const list = JSON.parse(readFileSync(new URL("feelings.json", clips)));
  for (const { name, feeling, said, lang } of list) {
    assert.ok(existsSync(new URL(`${name}.flac`, clips)), name);
    assert.ok([CALM, ...FEELINGS].includes(feeling) && said && ["ja", "en"].includes(lang), name);
  }
});
