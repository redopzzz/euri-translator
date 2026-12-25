import test from "node:test";
import assert from "node:assert/strict";
import worker from "../worker/worker.js";

const env = { GEMINI_API_KEY: "key", ACCESS_CODES: "short, johns-long-access-code,日本語でもいい長いアクセスコード" };
const call = (code, body = { target: "en" }, environment = env, path = "/pass") =>
  worker.fetch(
    new Request(`https://x.workers.dev${path}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${encodeURIComponent(code)}` },
      body: JSON.stringify(body),
    }),
    environment,
  );

test("refuses wrong, short, empty and unconfigured codes without calling Google", async (t) => {
  const google = t.mock.method(globalThis, "fetch", () => assert.fail("must not be called"));
  assert.equal((await call("wrong-but-long-enough-code")).status, 401);
  assert.equal((await call("short")).status, 401);
  assert.equal((await call("")).status, 401);
  assert.equal((await call("", {}, {})).status, 401);
  assert.equal((await call("johns-long-access-code", { target: "fr" })).status, 400);
  assert.equal(google.mock.callCount(), 0);
});

test("gives a single-use pass locked to translation, and never the key", async (t) => {
  const google = t.mock.method(globalThis, "fetch", async () => Response.json({ name: "auth_tokens/abc" }));
  for (const code of ["johns-long-access-code", "日本語でもいい長いアクセスコード"]) {
    const response = await call(code, { target: "ja" });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { token: "auth_tokens/abc" });
  }
  const sent = JSON.parse(google.mock.calls[0].arguments[1].body);
  assert.equal(sent.uses, 1);
  assert.equal(sent.bidiGenerateContentSetup.generationConfig.translationConfig.targetLanguageCode, "ja");
});

test("reports a Google failure without exposing details", async (t) => {
  t.mock.method(console, "error", () => {});
  t.mock.method(globalThis, "fetch", async () => Response.json({ error: { message: "secret detail" } }, { status: 400 }));
  const response = await call("johns-long-access-code");
  assert.equal(response.status, 502);
  assert.doesNotMatch(await response.text(), /secret detail/);
});

const row = { target: "en", audio: "UklGRg==", heard: "めっちゃ好きやねん", context: "" };
const answer = (value) => Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(value) }] } }] });

test("checks a sentence, and uses the second model when the first is over its limit", async (t) => {
  t.mock.method(console, "error", () => {});
  const checked = { source: "めっちゃ好きやねん", translation: "I really [[love]] it" };
  const google = t.mock.method(globalThis, "fetch", async (url) =>
    url.includes("flash-lite") ? Response.json({}, { status: 429 }) : answer(checked),
  );
  const response = await call("johns-long-access-code", row, env, "/check");
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ...checked, model: "gemini-3.8-flash" });
  assert.equal(google.mock.callCount(), 2);
});

test("check needs a valid code and a sensible size", async (t) => {
  t.mock.method(globalThis, "fetch", () => assert.fail("must not be called"));
  assert.equal((await call("wrong-but-long-enough-code", row, env, "/check")).status, 401);
  assert.equal((await call("johns-long-access-code", { ...row, audio: "A".repeat(1_300_000) }, env, "/check")).status, 400);
  assert.equal((await call("johns-long-access-code", { target: "en" }, env, "/check")).status, 400);
});

test("stops requests over the limit before looking at the code", async (t) => {
  t.mock.method(globalThis, "fetch", () => assert.fail("must not be called"));
  const limited = { ...env, LIMIT: { limit: async () => ({ success: false }) } };
  assert.equal((await call("johns-long-access-code", undefined, limited)).status, 429);
});

test("check moves on to the second model when the first is too slow", async (t) => {
  t.mock.method(console, "error", () => {});
  const seconds = [];
  t.mock.method(AbortSignal, "timeout", (ms) => (seconds.push(ms / 1000), new AbortController().signal));
  const checked = { source: "好き", translation: "I like it" };
  t.mock.method(globalThis, "fetch", async (url) => {
    if (url.includes("flash-lite")) throw new DOMException("slow", "TimeoutError");
    return answer(checked);
  });
  const response = await call("johns-long-access-code", { ...row, live: "I love it" }, env, "/check");
  assert.deepEqual(await response.json(), { ...checked, model: "gemini-3.8-flash" });
  assert.deepEqual(seconds, [6, 8]);
});

test("check tries again when Google is busy, then gives up", async (t) => {
  t.mock.method(console, "error", () => {});
  const checked = { source: "好き", translation: "I like it" };
  let busy = 2;
  t.mock.method(globalThis, "fetch", async () => (busy-- > 0 ? Response.json({}, { status: 503 }) : answer(checked)));
  assert.equal((await call("johns-long-access-code", row, env, "/check")).status, 200);
  busy = 3;
  assert.equal((await call("johns-long-access-code", row, env, "/check")).status, 502);
});

test("check always shows laughs and crying with the same kanji", async (t) => {
  const google = { sounds: "(笑)", source: "（笑）やめて（泣）", translation: "(Laughs) Stop it (crying) (really)" };
  t.mock.method(globalThis, "fetch", async () => answer(google));
  const { source, translation } = await (await call("johns-long-access-code", row, env, "/check")).json();
  assert.equal(source, "(笑)やめて(泣)");
  assert.equal(translation, "(笑) Stop it (泣) (really)");
});

test("passes names on to both models, and refuses a list that is too long", async (t) => {
  const google = t.mock.method(globalThis, "fetch", async (url) =>
    url.includes("auth_tokens") ? Response.json({ name: "x" }) : answer({ source: "佐藤さん", translation: "Sato" }),
  );
  const sent = (index) => JSON.parse(google.mock.calls[index].arguments[1].body);
  const names = ["長谷川, はせさん = Hasegawa", "Smith"];
  await call("johns-long-access-code", { target: "en", names });
  const { inputAudioTranscription } = sent(0).bidiGenerateContentSetup;
  assert.deepEqual(inputAudioTranscription.customVocabulary, ["長谷川", "はせさん", "Hasegawa", "Smith"]);
  await call("johns-long-access-code", { ...row, names }, env, "/check");
  assert.match(sent(1).contents[0].parts[1].text, /長谷川, はせさん = Hasegawa\nSmith/);

  for (const bad of [Array(101).fill("佐藤"), ["x".repeat(81)], [1], "佐藤"]) {
    assert.equal((await call("johns-long-access-code", { target: "en", names: bad })).status, 400);
  }
  assert.equal(google.mock.callCount(), 2);
});
