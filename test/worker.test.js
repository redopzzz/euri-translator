import test from "node:test";
import assert from "node:assert/strict";
import { SLANG } from "../worker/slang.js";
import { TAGALOG, TAGALOG_SLANG, HEARING_TAGALOG } from "../worker/tagalog.js";
import { DIALECTS } from "../worker/dialects.js";
import { VERB, markAlike, verbQuestions, withVerbs } from "../worker/listening.js";
import { WORK } from "../worker/work.js";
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

test("uses the newer model only when a voice is asked for", async (t) => {
  const google = t.mock.method(globalThis, "fetch", async () => Response.json({ name: "auth_tokens/abc" }));
  const setup = async (voice, guided) => {
    assert.equal((await call("johns-long-access-code", { from: "ja", target: "en", voice, guided })).status, 200);
    return JSON.parse(google.mock.calls.at(-1).arguments[1].body).bidiGenerateContentSetup;
  };
  const [today, copy, chosen] = [await setup(), await setup("copy"), await setup("Kore")];
  assert.equal(today.model, "models/gemini-3.5-live-translate-preview");
  assert.equal(today.generationConfig.speechConfig, undefined);
  assert.equal(copy.model, "models/gemini-4-live-translate");
  assert.equal(copy.generationConfig.speechConfig, undefined);
  assert.equal(chosen.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName, "Kore");
  assert.equal(chosen.systemInstruction, undefined);
  assert.match((await setup("Kore", true)).systemInstruction.parts[0].text, /Japanese to English[^]*板厚/);
  assert.equal((await setup(undefined, true)).systemInstruction, undefined, "today's model takes no instructions");
  for (const voice of ["", "../x", 5, null]) assert.equal((await call("johns-long-access-code", { target: "en", voice })).status, 400);
  assert.equal(google.mock.callCount(), 5);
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
    url.includes("3.5-flash-lite") ? Response.json({}, { status: 429 }) : answer(checked),
  );
  const response = await call("johns-long-access-code", row, env, "/check");
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ...checked, model: "gemini-3.1-flash-lite" });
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
    if (url.includes("3.5-flash-lite")) throw new DOMException("slow", "TimeoutError");
    return answer(checked);
  });
  const response = await call("johns-long-access-code", { ...row, live: "I love it" }, env, "/check");
  assert.deepEqual(await response.json(), { ...checked, model: "gemini-3.1-flash-lite" });
  assert.deepEqual(seconds, [6, 6]);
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

test("passes names on to the second check, and refuses a list that is too long", async (t) => {
  const google = t.mock.method(globalThis, "fetch", async () =>
    answer({ source: "はせさん", translation: "Hasegawa" }),
  );
  const sent = (index) => JSON.parse(google.mock.calls[index].arguments[1].body);
  const names = ["長谷川, はせさん = Hasegawa", "Smith"];
  await call("johns-long-access-code", { ...row, names }, env, "/check");
  assert.match(sent(0).contents[0].parts[1].text, /長谷川, はせさん = Hasegawa\nSmith/);

  for (const bad of [Array(101).fill("佐藤"), ["x".repeat(81)], [1], "佐藤"]) {
    assert.equal((await call("johns-long-access-code", { ...row, names: bad }, env, "/check")).status, 400);
  }
  assert.equal(google.mock.callCount(), 1);
});

test("each check model is different, so a used-up free limit never stops the others", async (t) => {
  t.mock.method(console, "error", () => {});
  const google = t.mock.method(globalThis, "fetch", async () => Response.json({}, { status: 429 }));
  assert.equal((await call("johns-long-access-code", row, env, "/check")).status, 502);
  const urls = google.mock.calls.map(({ arguments: [url] }) => url);
  assert.equal(urls.length, 3);
  assert.equal(new Set(urls).size, 3);
});

test("knows Japanese slang when translating from Japanese, and leaves the list out otherwise", async (t) => {
  const google = t.mock.method(globalThis, "fetch", async () => answer({ source: "メロい", translation: "Dreamy" }));
  for (const target of ["en", "ja"]) await call("johns-long-access-code", { ...row, target }, env, "/check");
  const [fromJapanese, fromEnglish] = google.mock.calls.map(
    ({ arguments: [, { body }] }) => JSON.parse(body).systemInstruction.parts[0].text,
  );
  assert.match(fromJapanese, /ドパガキ: /);
  assert.doesNotMatch(fromEnglish, /ドパガキ/);
  for (const line of SLANG.split("\n")) assert.match(line, /^\S.*: \S/, line);
});

test("every check knows work words and takes care with numbers; older lines are only for Japanese to English", async (t) => {
  const google = t.mock.method(globalThis, "fetch", async () => answer({ source: "バカ穴", translation: "Clearance hole" }));
  const earlier = "明日、大学の先生が話します。 => A professor speaks tomorrow.";
  await call("johns-long-access-code", { ...row, earlier }, env, "/check");
  await call("johns-long-access-code", { ...row, from: "en", target: "ja", earlier }, env, "/check");
  const [japanese, english] = google.mock.calls.map(({ arguments: [, { body }] }) => JSON.parse(body));
  const all = (body) => JSON.stringify(body);
  for (const text of ["clearance hole", "missed \\\"not\\\""]) {
    assert.ok(all(japanese).includes(text), text);
  }
  assert.ok(all(japanese).includes(earlier));
  assert.ok(!all(english).includes(earlier));
  assert.equal((await call("johns-long-access-code", { ...row, earlier: "x".repeat(4001) }, env, "/check")).status, 400);
  for (const line of WORK.split("\n")) assert.match(line, /^\S.*: \S/, line);
});

test("accepts only the pairs the app translates, and a page from before there were pairs", async (t) => {
  const google = t.mock.method(globalThis, "fetch", async () => Response.json({ name: "auth_tokens/abc" }));
  const heardIn = (index) =>
    JSON.parse(google.mock.calls[index].arguments[1].body).bidiGenerateContentSetup.inputAudioTranscription.languageCodes;
  assert.equal((await call("johns-long-access-code", { from: "ja", target: "fil" })).status, 200);
  assert.equal((await call("johns-long-access-code", { from: "fil", target: "ja" })).status, 200);
  assert.equal((await call("johns-long-access-code", { target: "ja" })).status, 200);
  assert.deepEqual([0, 1, 2].map(heardIn), [["ja", "fil"], ["ja", "fil"], ["ja", "en"]]);
  for (const [from, target] of [["ko", "fil"], ["ja", "ja"], ["constructor", "en"], [["ja"], "en"]]) {
    assert.equal((await call("johns-long-access-code", { from, target })).status, 400, `${from} ${target}`);
  }
  assert.equal((await call("johns-long-access-code", null)).status, 400);
});

test("uses the Tagalog notes only for Tagalog, and its slang only from Tagalog", async (t) => {
  const google = t.mock.method(globalThis, "fetch", async () => answer({ source: "Sige", translation: "了解" }));
  for (const [from, target] of [["fil", "ja"], ["ja", "fil"], ["ja", "en"], ["en", "ja"]]) {
    await call("johns-long-access-code", { ...row, from, target }, env, "/check");
  }
  const sent = google.mock.calls.map(({ arguments: [, { body }] }) => JSON.parse(body).systemInstruction.parts[0].text);
  assert.match(sent[0], /^You are an expert Tagalog to Japanese interpreter/);
  assert.match(sent[1], /^You are an expert Japanese to Tagalog interpreter/);
  assert.deepEqual(sent.map((text) => text.includes(TAGALOG)), [true, true, false, false]);
  assert.deepEqual(sent.map((text) => text.includes(TAGALOG_SLANG)), [true, false, false, false]);
  assert.deepEqual(sent.map((text) => text.includes(SLANG)), [false, true, true, false]);
  assert.deepEqual(sent.map((text) => text.includes(HEARING_TAGALOG)), [true, false, false, false]);
  for (const text of sent) assert.doesNotMatch(text, /undefined|\[object/);
});

test("uses its own notes for Tagalog and English, without anything about Japanese", async (t) => {
  const google = t.mock.method(globalThis, "fetch", async () => answer({ source: "Charot lang! (tumatawa)", translation: "Just kidding! (laughs)" }));
  const last = () => JSON.parse(google.mock.calls.at(-1).arguments[1].body);
  const sent = [];
  for (const [from, target] of [["fil", "en"], ["en", "fil"], ["fil", "ja"], ["id", "en"]]) {
    const response = await call("johns-long-access-code", { ...row, from, target }, env, "/check");
    sent.push(last().systemInstruction.parts[0].text);
    if (sent.length === 1) assert.equal((await response.json()).source, "Charot lang! (笑)");
  }
  assert.match(sent[0], /^You are an expert Tagalog to English interpreter/);
  assert.match(sent[1], /^You are an expert English to Tagalog interpreter/);
  assert.deepEqual(sent.map((text) => text.includes("kapal: thickness")), [true, true, false, false]);
  assert.deepEqual(sent.map((text) => text.includes("petmalu: amazing")), [true, false, true, false]);
  assert.deepEqual(sent.map((text) => text.includes("Into Tagalog, write")), [false, true, true, false]);
  for (const text of sent) assert.doesNotMatch(text, /undefined|\[object/);
  for (const text of sent.slice(0, 2)) assert.doesNotMatch(text, /板厚|left out of Japanese|です・ます/);
  await call("johns-long-access-code", { from: "en", target: "fil" });
  assert.equal(last().bidiGenerateContentSetup.model, "models/gemini-3.5-live-translate-preview");
  assert.deepEqual(last().bidiGenerateContentSetup.inputAudioTranscription.languageCodes, ["fil", "en"]);
});

test("asks the speech recognizer for Tagalog to English only in the trial version", async (t) => {
  const google = t.mock.method(globalThis, "fetch", async () => answer({ source: "Sige", translation: "Okay" }));
  const asked = async (input) => {
    const before = google.mock.callCount();
    await call("johns-long-access-code", { ...row, ...input }, env, "/check");
    return google.mock.callCount() - before;
  };
  assert.equal(await asked({ from: "fil", target: "en", trial: true }), 2);
  assert.equal(await asked({ from: "fil", target: "en" }), 1);
  assert.equal(await asked({ from: "en", target: "fil", trial: true }), 1);
  assert.equal(await asked({ from: "fil", target: "ja", trial: true }), 1);
});

test("uses the Indonesian notes in place of the Japanese ones for Indonesian and English", async (t) => {
  const google = t.mock.method(globalThis, "fetch", async () => answer({ source: "Belum", translation: "Not yet" }));
  for (const [from, target] of [["id", "en"], ["en", "id"], ["ja", "en"], ["fil", "ja"]]) {
    await call("johns-long-access-code", { ...row, from, target }, env, "/check");
  }
  const sent = google.mock.calls.map(({ arguments: [, { body }] }) => JSON.parse(body).systemInstruction.parts[0].text);
  assert.match(sent[0], /^You are an expert Indonesian to English interpreter/);
  assert.match(sent[1], /^You are an expert English to Indonesian interpreter/);
  assert.deepEqual(sent.map((text) => text.includes("jam setengah tiga is 2:30")), [true, true, false, false]);
  assert.deepEqual(sent.map((text) => text.includes("kepo: nosy")), [true, false, false, false]);
  assert.deepEqual(sent.map((text) => text.includes(WORK)), [false, false, true, true]);
  for (const text of sent) assert.doesNotMatch(text, /undefined|\[object/);
});

test("uses the Korean notes only for Korean and English, and its slang only from Korean", async (t) => {
  const google = t.mock.method(globalThis, "fetch", async () => answer({ source: "안 됐어 (웃음)", translation: "Not done (laughs)" }));
  const pairs = [["ko", "en"], ["en", "ko"], ["ja", "en"], ["id", "en"], ["ceb", "en"]];
  const last = () => JSON.parse(google.mock.calls.at(-1).arguments[1].body);
  const sent = [];
  for (const [from, target] of pairs) {
    const response = await call("johns-long-access-code", { ...row, from, target }, env, "/check");
    sent.push(last().systemInstruction.parts[0].text);
    if (from === "ko") assert.equal((await response.json()).source, "안 됐어 (笑)");
  }
  assert.match(sent[0], /^You are an expert Korean to English interpreter/);
  assert.match(sent[1], /^You are an expert English to Korean interpreter/);
  assert.deepEqual(sent.map((text) => text.includes("두 시 반 is 2:30")), [true, true, false, false, false]);
  assert.deepEqual(sent.map((text) => text.includes("칼퇴: leaving")), [true, false, false, false, false]);
  assert.deepEqual(sent.map((text) => text.includes("never 당신")), [false, true, false, false, false]);
  for (const text of sent) assert.doesNotMatch(text, /undefined|\[object/);
  await call("johns-long-access-code", { from: "ko", target: "en" });
  assert.equal(last().bidiGenerateContentSetup.model, "models/gemini-3.5-live-translate-preview");
  assert.deepEqual(last().bidiGenerateContentSetup.inputAudioTranscription.languageCodes, ["ko", "en"]);
});

test("tells the check when the rough transcript is in another language, and only then", async (t) => {
  const google = t.mock.method(globalThis, "fetch", async () => answer({ source: "", translation: "" }));
  const send = async (more) => {
    const response = await call("johns-long-access-code", { ...row, from: "en", target: "ja", heard: "Tôi không đói", ...more }, env, "/check");
    return [await response.json(), JSON.parse(google.mock.calls.at(-1).arguments[1].body).systemInstruction.parts[0].text];
  };
  const [result, text] = await send({ foreign: true });
  assert.equal(result.source, "");
  assert.match(text, /a language that is not English/);
  for (const foreign of [undefined, false, "yes"]) assert.doesNotMatch((await send({ foreign }))[1], /Another language/);
});

test("for Bisaya, uses the speech recognizers that know it, and its own notes", async (t) => {
  t.mock.method(console, "error", () => {});
  let recognizer = () => Response.json({ candidates: [{ content: { parts: [{ audioTranscription: { text: "Wala pa ko gigutom." } }] } }] });
  const google = t.mock.method(globalThis, "fetch", async (url) =>
    url.endsWith("/auth_tokens") ? Response.json({ name: "auth_tokens/abc" })
    : url.includes("gemini-transcribe-1") ? recognizer()
    : answer({ source: "Wala pa ko gigutom.", translation: "I'm not hungry yet." }));
  const sent = () => JSON.parse(google.mock.calls.at(-1).arguments[1].body);

  await call("johns-long-access-code", { from: "en", target: "ceb" });
  assert.deepEqual(sent().bidiGenerateContentSetup, {
    model: "models/gemini-transcribe-live-1",
    generationConfig: { responseModalities: ["TEXT"] },
    inputAudioTranscription: { languageCodes: ["ceb", "en"] },
  });

  await call("johns-long-access-code", { from: "ceb", target: "en", reader: true });
  assert.equal(sent().bidiGenerateContentSetup.model, "models/gemini-4-live");
  assert.match(sent().bidiGenerateContentSetup.systemInstruction.parts[0].text, /in English\. Say exactly/);
  await call("johns-long-access-code", { from: "ja", target: "en", reader: true });
  assert.equal(sent().bidiGenerateContentSetup.model, "models/gemini-3.5-live-translate-preview", "only where there is no voice");

  const check = (more) => call("johns-long-access-code", { ...row, from: "ceb", target: "en", ...more }, env, "/check");
  google.mock.resetCalls();
  assert.equal((await (await check({ trial: true })).json()).recognized, "Wala pa ko gigutom.");
  assert.match(sent().systemInstruction.parts[0].text, /^You are an expert Bisaya to English interpreter[^]*langgam: bird/);
  const [recognize] = google.mock.calls;
  assert.deepEqual(JSON.parse(recognize.arguments[1].body).generationConfig, { audioTranscriptionConfig: { languageCodes: ["ceb", "en"] } });
  assert.match(sent().contents[0].parts[1].text, /speech recognizer[^]*Wala pa ko gigutom/);

  recognizer = () => Response.json({}, { status: 429 });
  assert.equal((await (await check()).json()).translation, "I'm not hungry yet.", "goes on without the recognizer");

  google.mock.resetCalls();
  assert.deepEqual(await (await check({ quick: true, audio: "" })).json(), { translation: "I'm not hungry yet." });
  assert.equal(google.mock.callCount(), 1, "only words, without the recognizer");
  assert.equal(sent().contents[0].parts.length, 1);
  assert.match(google.mock.calls[0].arguments[0], /gemini-3\.1-flash-lite/);

  await call("johns-long-access-code", { ...row, from: "en", target: "ceb", trial: true }, env, "/check");
  assert.match(sent().systemInstruction.parts[0].text, /Never write Tagalog/);
});

test("listens again to words that sound alike only in Japanese that has them, and not with Tagalog", async (t) => {
  const google = t.mock.method(globalThis, "fetch", async () => answer({ source: "変える", translation: "Change" }));
  for (const [from, target, heard] of [
    ["ja", "en", "買わない"], ["en", "ja", "買わない"], ["ja", "fil", "買わない"], ["ja", "en", "寒い"],
  ]) {
    await call("johns-long-access-code", { ...row, from, target, heard }, env, "/check");
  }
  const sent = google.mock.calls.map(({ arguments: [, { body }] }) => JSON.parse(body).systemInstruction?.parts[0].text ?? "question");
  assert.deepEqual(sent.map((text) => text === "question" || text.includes(VERB)), [true, true, false, false, false]);
});

test("marks 変える and 買う only where the two hearings disagree", () => {
  assert.equal(markAlike("パンチは買わないで", "パンチは変えないで"), "パンチは[[変え]]ないで");
  assert.equal(markAlike("うちは買わなくて、ダイは買わないと", "パンチは変えなくて、ダイは買わないと"), "パンチは[[変え]]なくて、ダイは買わないと");
  assert.equal(markAlike("予定を変えないと", "予定を換えないと"), "予定を換えないと");
  assert.equal(markAlike("パンチは買わない", "パンチは買えない"), "パンチは[[買え]]ない");
  assert.equal(markAlike("パンチは買わないで", "[[パンチは変え]]ないで"), "[[パンチは変え]]ないで");
  assert.equal(markAlike("今日は寒い", "変えない"), "変えない");
});

test("asks which word is spoken without showing it, and corrects the rough transcript", () => {
  const heard = "ダイは買わなくていいけど、パンチは変えて工具を買った";
  const texts = verbQuestions("AA", heard).map(({ contents }) => contents[0].parts[1].text);
  assert.deepEqual(texts.map((text) => text.split("\n")[0].split(": ")[1]), ["ダイは＿＿くていいけど、", "パンチは＿＿工具を…", "パンチは…工具を＿＿"]);
  for (const text of texts) assert.doesNotMatch(text, /[変買]/);
  assert.equal(withVerbs(heard, ["かえな", "かって", "かえた"]), "ダイは変えなくていいけど、パンチは買って工具を変えた");
  assert.equal(withVerbs(heard, []), heard);
  assert.equal(withVerbs("金型を替えて", ["かえて"]), "金型を替えて");
  assert.deepEqual(verbQuestions("AA", "今日は寒い"), []);
});

test("the word that was heard replaces the one in the rough transcript", async (t) => {
  const google = t.mock.method(globalThis, "fetch", async (_, { body }) =>
    answer(body.includes("gap") ? { gap: "かえな" } : { source: "パンチは変えないと", translation: "Change it" }),
  );
  const heard = "パンチは買わないと";
  const response = await call("johns-long-access-code", { ...row, heard }, env, "/check");
  assert.equal(google.mock.callCount(), 2);
  const sent = JSON.parse(google.mock.calls[1].arguments[1].body).contents[0].parts[1].text;
  assert.match(sent, /パンチは変えないと\n\nRough translation:\n\(none\)/);
  assert.equal((await response.json()).source, "パンチは変えないと");
  const two = await call("johns-long-access-code", { ...row, heard: "ダイは買わない、パンチは買わない" }, env, "/check");
  assert.equal((await two.json()).source, "パンチは[[変え]]ないと", "with two such words, it is not sure");
});

test("when the question about one word fails, the check goes on with the rough transcript", async (t) => {
  const google = t.mock.method(globalThis, "fetch", async (_, { body }) =>
    body.includes("gap") ? Response.json({}, { status: 503 }) : answer({ source: "パンチは買わないと", translation: "Buy it" }),
  );
  const response = await call("johns-long-access-code", { ...row, heard: "パンチは買わないと" }, env, "/check");
  assert.equal((await response.json()).source, "パンチは買わないと");
  assert.equal(google.mock.callCount(), 3, "two models for the question, then the check");
});

test("the dialect list is only for Japanese to English, and well formed", async (t) => {
  const google = t.mock.method(globalThis, "fetch", async () => answer({ source: "寒い", translation: "Cold" }));
  for (const [from, target] of [["ja", "en"], ["en", "ja"], ["ja", "fil"]]) {
    await call("johns-long-access-code", { ...row, from, target }, env, "/check");
  }
  const sent = google.mock.calls.map(({ arguments: [, { body }] }) => JSON.parse(body).systemInstruction.parts[0].text);
  assert.deepEqual(sent.map((text) => text.includes(DIALECTS)), [true, false, false]);
  for (const line of DIALECTS.split("\n")) assert.match(line, /^\S.*: \S/, line);
});
