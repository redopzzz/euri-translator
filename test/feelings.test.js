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

test("other ways to hear a feeling: describe the voice first, or ask about the voice alone", async (t) => {
  const answer = { sounds: "もういい", voice: "loud, tense", feeling: "angry", source: "もういい", translation: "That's enough!" };
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }] }));
  const fields = (i) => JSON.parse(fetch.mock.calls[i].arguments[1].body).generationConfig.responseSchema.propertyOrdering;
  const described = await call("/check", { ...sentence, feelings: "described" });
  assert.deepEqual([described.feeling, described.voice], ["angry", "loud, tense"]);
  assert.deepEqual(fields(0), ["sounds", "voice", "feeling", "source", "translation"]);

  assert.equal((await call("/check", { ...sentence, feelings: "alone" })).feeling, "angry");
  assert.equal(fetch.mock.callCount(), 3);
  assert.deepEqual([fields(1), fields(2)], [["sounds", "source", "translation"], ["voice", "feeling"]]);
  assert.doesNotMatch(fetch.mock.calls[2].arguments[1].body, /もういい/, "it is not told the words");

  assert.equal("feeling" in (await call("/check", { ...sentence, feelings: "toString" })), false);

  fetch.mock.mockImplementation(async (url, { body }) => (body.includes("You judge how a voice sounds") ? Response.json({}, { status: 503 }) : Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }] })));
  const unheard = await call("/check", { ...sentence, feelings: "alone" });
  assert.deepEqual([unheard.translation, unheard.feeling, unheard.unheard], ["That's enough!", "", true], "no answer is not the same as calm");
});

test("the voice with feelings reads, in the chosen voice, and only when asked", async (t) => {
  const asked = google(t, "");
  const setup = async (body) => (await call("/pass", { from: "ja", target: "en", ...body }), asked().bidiGenerateContentSetup);
  const reading = await setup({ reader: "angry", voice: "Charon" });
  assert.equal(reading.model, "models/gemini-4-live");
  assert.equal(reading.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName, "Charon");
  assert.match(reading.systemInstruction.parts[0].text, /in English[^]*angry voice/);
  assert.match((await setup({ reader: "constructor" })).model, /live-translate/);
  assert.match((await setup({ voice: "Charon" })).model, /live-translate/);
  assert.match((await setup({ reader: true })).model, /live-translate/, "Japanese has a live translation");
  const bisaya = await setup({ from: "ceb", reader: true });
  assert.doesNotMatch(bisaya.systemInstruction.parts[0].text, /Read every line/);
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
