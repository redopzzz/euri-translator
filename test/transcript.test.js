import test from "node:test";
import assert from "node:assert/strict";
import { detectLanguage, findPair, isForeign } from "../languages.js";
import { Transcript } from "../transcript.js";
import { readFile } from "node:fs/promises";

const clips = JSON.parse(await readFile(new URL("../eval/clips/tagalog-english.json", import.meta.url)));

function setup(t, target, from = target === "ja" ? "en" : "ja") {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const rows = new Set();
  const closed = [];
  const transcript = new Transcript(from, target, (row) => rows.add(row), (row) => closed.push(row));
  const shown = () => [...rows].map(({ source, translation }) => [source, translation]);
  return { transcript, shown, closed, wait: (ms) => t.mock.timers.tick(ms) };
}

test("detects the spoken language", () => {
  assert.equal(detectLanguage("駅はどこですか"), "ja");
  assert.equal(detectLanguage("AI", "ja-JP"), "ja");
  assert.equal(detectLanguage("Hello"), "en");
  assert.equal(detectLanguage("…"), null);
});

test("detects Tagalog, also mixed with English or named as another language", () => {
  const pair = ["ja", "fil"];
  assert.equal(detectLanguage("I-check mo muna yung drawing", "fil-PH", pair), "fil");
  assert.equal(detectLanguage("Okay, next week na lang", "en", pair), "fil");
  assert.equal(detectLanguage("図面を見て", "ja", pair), "ja");
  assert.equal(detectLanguage("15", "fil", pair), "fil");
  assert.equal(detectLanguage("…", "fil", pair), null);
});

test("two languages with the same letters are told apart by the code, or not at all", () => {
  const pair = ["fil", "en"];
  assert.equal(detectLanguage("Sige", "fil-PH", pair), "fil");
  assert.equal(detectLanguage("Sure", "en-US", pair), "en");
  assert.equal(detectLanguage("Okay", "", pair), null);
});

test("translates Tagalog with English words in it, and hides Japanese", (t) => {
  const { transcript, shown, closed, wait } = setup(t, "ja", "fil");
  transcript.addSource("Na-check mo na ba ", "fil");
  transcript.addSource("yung drawing?", "en");
  transcript.addTranslation("図面はもう確認しましたか？");
  wait(2000);
  transcript.addSource("はい、しました。", "ja");
  transcript.addTranslation("はい、しました。");
  wait(20000);
  assert.deepEqual(shown(), [["Na-check mo na ba yung drawing?", "図面はもう確認しましたか？"]]);
  assert.deepEqual([closed[0].from, closed[0].target], ["fil", "ja"]);
});

test("pairs speech with its translation", (t) => {
  const { transcript, shown } = setup(t, "en");
  transcript.addSource("駅は");
  transcript.addSource("どこ？");
  transcript.addTranslation("Where is ");
  transcript.addTranslation("the station?");
  assert.deepEqual(shown(), [["駅はどこ？", "Where is the station?"]]);
});

test("hides speech already in the target language, even if the model repeats it", (t) => {
  const { transcript, shown } = setup(t, "en");
  transcript.addSource("Hello there");
  transcript.addTranslation("Hello there");
  assert.deepEqual(shown(), []);
  assert.equal(transcript.active, false);
});

test("a quick reply in the other language does not cut off a translation", (t) => {
  const { transcript, shown } = setup(t, "en");
  transcript.addSource("ありがとう");
  transcript.addSource("No problem");
  transcript.addTranslation("Thank you");
  assert.deepEqual(shown(), [["ありがとう", "Thank you"]]);
});

test("waits for a slow translation but starts a new row after a pause", (t) => {
  const { transcript, shown, wait } = setup(t, "ja");
  transcript.addSource("Good morning.");
  wait(8000);
  transcript.addTranslation("おはようございます。");
  wait(4000);
  transcript.addSource("How are you?");
  assert.deepEqual(shown(), [["Good morning.", "おはようございます。"], ["How are you?", ""]]);
});

test("a hidden repeat does not leak into the next row", (t) => {
  const { transcript, shown, wait } = setup(t, "en");
  transcript.addSource("Hello");
  transcript.addTranslation("Hello");
  wait(500);
  transcript.addSource("こんにちは");
  transcript.addTranslation("Good afternoon");
  assert.deepEqual(shown(), [["こんにちは", "Good afternoon"]]);
});

test("closes long speech at a sentence end, so it is checked without waiting for a pause", (t) => {
  const { transcript, shown, closed } = setup(t, "en");
  transcript.addSource(`${"とても長い話".repeat(10)}。`);
  assert.equal(closed.length, 1);
  transcript.addSource("次の文");
  assert.equal(shown().length, 2);
});

test("closes each visible row once, and never a hidden one", (t) => {
  const { transcript, closed, wait } = setup(t, "en");
  transcript.addSource("おおきに");
  transcript.addTranslation("Thanks");
  wait(20000);
  transcript.addSource("Hello");
  transcript.addTranslation("Hello");
  wait(20000);
  assert.deepEqual(closed.map(({ source }) => source), ["おおきに"]);
});

test("late last words join the closed row instead of starting a new one", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const rows = new Set();
  const closed = [];
  const transcript = new Transcript("en", "ja", (row) => rows.add(row), (row) => closed.push(row));
  transcript.addSource("Find food and mates.", "en");
  transcript.addTranslation("食べ物や");
  t.mock.timers.tick(2000);
  assert.equal(closed.length, 1);
  transcript.addTranslation("配偶者を見つける。");
  assert.equal(rows.size, 1);
  assert.equal(closed[0].translation, "食べ物や配偶者を見つける。");
  closed[0].checked = true;
  transcript.addTranslation("余分");
  assert.equal(closed[0].translation, "食べ物や配偶者を見つける。");
  transcript.addSource("Next one.", "en");
  transcript.addTranslation("次。");
  assert.equal(rows.size, 2);
});

test("closes a complete sentence quickly, and waits longer for an unfinished one", (t) => {
  const { transcript, closed, wait } = setup(t, "en");
  transcript.addSource("すみません、一番近い駅はどこですか？");
  transcript.addTranslation("Excuse me, where is the");
  wait(1000);
  assert.equal(closed.length, 0);
  transcript.addTranslation(" nearest station?");
  wait(600);
  assert.equal(closed.length, 1);
});

test("keeps short sentences said one after another in one row", (t) => {
  const { transcript, shown, closed, wait } = setup(t, "en");
  transcript.addSource("あれ？");
  transcript.addTranslation("Wait, what?");
  wait(1000);
  transcript.addSource("どうなったんだっけ？");
  transcript.addTranslation(" What happened?");
  wait(1000);
  assert.equal(closed.length, 0);
  assert.equal(shown().length, 1);
  wait(600);
  assert.equal(closed.length, 1);
});

test("tells Indonesian and English apart by their words, even when the code is wrong", () => {
  const pair = ["id", "en"];
  for (const text of ["Gambarnya belum direvisi.", "Meeting-nya di-reschedule ke hari Jumat, so please jangan telat ya."]) {
    assert.equal(detectLanguage(text, "en", pair), "id", text);
  }
  for (const text of ["The drawing is not ready.", "Jakarta is hot today."]) assert.equal(detectLanguage(text, "id", pair), "en", text);
  assert.equal(detectLanguage("Server", "en-US", pair), "en");
  assert.equal(detectLanguage("Server", "", pair), null);
});

test("keeps the English words inside an Indonesian sentence", (t) => {
  const { transcript, shown } = setup(t, "en", "id");
  transcript.addSource("Meeting-nya di-reschedule ke hari Jumat,", "id");
  transcript.addSource(" so please", "en");
  transcript.addSource(" jangan telat ya.", "id");
  transcript.addTranslation("The meeting was moved to Friday, so please don't be late.");
  assert.equal(shown()[0][0], "Meeting-nya di-reschedule ke hari Jumat, so please jangan telat ya.");
});

test("brings back the start of an Indonesian sentence that first sounded English", (t) => {
  const { transcript, shown } = setup(t, "en", "id");
  transcript.addSource("File server", "en");
  assert.deepEqual(shown(), []);
  transcript.addSource(" mati lagi, nggak bisa dibuka.", "id");
  assert.equal(shown()[0][0], "File server mati lagi, nggak bisa dibuka.");
});

test("in a talk in both languages, each sentence appears in one direction only", (t) => {
  const { transcript: toEnglish, shown: english, wait } = setup(t, "en", "id");
  const rows = new Set();
  const toIndonesian = new Transcript("en", "id", (row) => rows.add(row), () => {});
  for (const [text, code] of [["Sudah selesai belum?", "id"], [" Not yet.", "en"], [" Oke, saya tunggu.", "id"]]) {
    for (const transcript of [toEnglish, toIndonesian]) transcript.addSource(text, code);
    wait(300);
  }
  assert.deepEqual(english().map(([source]) => source), ["Sudah selesai belum? Oke, saya tunggu."]);
  assert.deepEqual([...rows].map(({ source }) => source), [" Not yet."]);
});

test("notices speech that was written down in a language outside the pair", () => {
  for (const [text, code] of [
    ["Tôi không đói, cảm ơn anh.", "vi"], ["Ngày mai anh đi đâu?", "en"], ["มันไม่ถูกต้อง", "th"], ["안녕하세요", ""],
    ["Mura og dili gyud kato makataronganon para nako", "id"],
  ]) assert.equal(isForeign(text, code), true, text);
  for (const [text, code] of [
    ["I met Nguyễn in the office yesterday.", "en"], ["The drawing is not ready.", "vi"], ["Okay, sorry", "vi"],
    ["図面を見て", "zh"], ["SUS304", "vi"], ["…", "vi"],
  ]) assert.equal(isForeign(text, code), false, text);
  assert.equal(isForeign("Gambarnya belum direvisi, tolong dicek", "ms", ["id", "en"]), false);
  assert.equal(isForeign("Sige, i-check ko muna yung drawing", "es", ["ja", "fil"]), false);
});

test("marks a line in a language nobody chose, and only that line", (t) => {
  const { transcript, closed, wait } = setup(t, "ja");
  transcript.addSource("Tôi không đói, cảm ơn.", "vi");
  transcript.addTranslation("お腹は空いていません。");
  assert.equal(transcript.foreign, true);
  wait(20000);
  transcript.addSource("I am not hungry.", "en");
  transcript.addTranslation("お腹は空いていません。");
  wait(20000);
  assert.deepEqual(closed.map(({ foreign }) => foreign), [true, false]);
});

test("tells Korean and English apart, also with English words in it, and notices other languages", () => {
  const pair = findPair("en", "ko");
  assert.deepEqual(pair, ["ko", "en"]);
  for (const [text, code] of [["PDF 파일은 서버에 있어요.", "en"], ["네", ""], ["OK, 알겠어요", "ja"], ["15", "ko-KR"]]) {
    assert.equal(detectLanguage(text, code, pair), "ko", text);
    assert.equal(isForeign(text, code, pair), false, text);
  }
  assert.equal(detectLanguage("The drawing is not ready.", "en", pair), "en");
  assert.equal(detectLanguage("…", "", pair), null);
  assert.equal(isForeign("図面を見てください", "ja", pair), true);
  assert.equal(isForeign("안녕하세요", "ko", findPair("ja", "en")), true, "Korean is still foreign in the other pairs");
});

test("in a talk in Korean and English, each sentence appears in one direction only", (t) => {
  const { transcript: toEnglish, shown } = setup(t, "en", "ko");
  const rows = new Set();
  const toKorean = new Transcript("en", "ko", (row) => rows.add(row), () => {});
  for (const [text, code] of [["다 됐어요?", "ko"], [" Not yet.", "en"]]) {
    for (const transcript of [toEnglish, toKorean]) transcript.addSource(text, code);
  }
  assert.deepEqual(shown().map(([source]) => source), ["다 됐어요?"]);
  assert.deepEqual([...rows].map(({ source }) => source), [" Not yet."]);
});

test("tells Tagalog and English apart, also when a Tagalog sentence is mostly English", () => {
  const pair = findPair("en", "fil");
  assert.deepEqual(pair, ["fil", "en"]);
  for (const [text, code] of [
    ["Can you send me the file today kasi may meeting ako", "en"], ["I-check mo muna yung drawing bago mo i-bend.", "en-US"],
    ["Na-send ko na.", "en"],
    ["The drawing is not yet approved daw so we have to wait na lang for the email", "en"], ["Tapos na po yung drawing.", "id"], ["Gutom", "ms"], ["Share it lang", "en"],
  ]) assert.equal(detectLanguage(text, code, pair), "fil", text);
  for (const [text, code] of [
    ["The drawing is not ready.", "fil"], ["Please finish the welding by Friday, and don't grind it.", "fil"], ["Two of the parts are NG.", "en"], ["There are 15 sheets left, not 50.", "es"],
    ["The magnetic machine is naturally loud.", ""], ["She ate at noon, and may come at two.", "fil"],
  ]) assert.equal(detectLanguage(text, code, pair), "en", text);
  for (const { lang, said } of clips.filter(({ said }) => said)) assert.equal(detectLanguage(said, "", pair), lang, said);
});

test("in a talk in Tagalog and English, each sentence appears in one direction only", (t) => {
  const { transcript: toEnglish, shown } = setup(t, "en", "fil");
  const rows = new Set();
  const toTagalog = new Transcript("en", "fil", (row) => rows.add(row), () => {});
  for (const [text, code] of [["Tapos na ba yung drawing?", "fil"], [" Not yet.", "en"]]) {
    for (const transcript of [toEnglish, toTagalog]) transcript.addSource(text, code);
  }
  assert.deepEqual(shown().map(([source]) => source), ["Tapos na ba yung drawing?"]);
  assert.deepEqual([...rows].map(({ source }) => source), [" Not yet."]);
});

test("tells Bisaya and English apart", () => {
  const pair = findPair("en", "ceb");
  assert.deepEqual(pair, ["ceb", "en"]);
  for (const [text, code] of [["Wala pa ko gigutom.", "en"], ["Tôi không đói", "vi"], ["Sa balay", "fil"]]) {
    assert.equal(detectLanguage(text, code, pair), "ceb", text);
  }
  assert.equal(detectLanguage("I am not hungry yet.", "fil", pair), "en");
});

test("shows Bisaya while it is spoken, and closes the line for its translation soon after the final words", (t) => {
  const { transcript, closed, wait } = setup(t, "en", "ceb");
  const lines = [];
  transcript.onRow = ({ source, interim }) => lines.push(source + (interim ?? ""));
  transcript.addInterim("Wala", "ceb");
  wait(3000);
  transcript.addInterim("Wala pa ko", "ceb");
  wait(3000);
  transcript.addSource("Wala pa ko gigutom.", "ceb");
  assert.deepEqual(lines, ["Wala", "Wala pa ko", "Wala pa ko gigutom."]);
  assert.equal(closed.length, 0);
  wait(1600);
  assert.equal(closed.length, 1);
  assert.equal(closed[0].heardAt - closed[0].startedAt, 6000, "the recording starts with the first words");
  transcript.addInterim("Dili ko", "ceb");
  wait(20000);
  wait(2000);
  assert.equal(closed[1].source, "Dili ko", "nothing is lost when the final words never come");
});

test("with Bisaya and English both ways, each sentence appears in one direction", (t) => {
  const { transcript: toEnglish, closed, wait } = setup(t, "en", "ceb");
  const other = [];
  const toBisaya = new Transcript("en", "ceb", () => {}, (row) => other.push(row));
  for (const [interim, text, code] of [["Asa ka", "Asa ka moadto ugma?", "ceb"], ["I am going", "I am going to the office.", "en"]]) {
    for (const transcript of [toEnglish, toBisaya]) transcript.addInterim(interim, code);
    for (const transcript of [toEnglish, toBisaya]) transcript.addSource(text, code);
    wait(5000);
  }
  assert.deepEqual(closed.map(({ source }) => source), ["Asa ka moadto ugma?"]);
  assert.deepEqual(other.map(({ source }) => source), ["I am going to the office."]);
});
