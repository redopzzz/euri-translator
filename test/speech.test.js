import test from "node:test";
import assert from "node:assert/strict";
import { split } from "../speech/speaker.js";
import { canSpeak, spoken } from "../speech/text.js";

test("writes numbers, units and work words the way the voice reads them", () => {
  const cases = {
    ja: [
      ["穴径を12mmから１５ｍｍに変更。", "あなけいを12ミリから15ミリに変更。"],
      ["板厚1.6mmのSUS304", "いたあつ1.6ミリのサス304"],
      ["12,500円、±0.1mm、φ8.5", "12500円、プラスマイナス0.1ミリ、直径8.5"],
      ["[[電車]]が混んどる（笑）", "電車が混んどる"],
      ["9:30に3Mのテープ", "9:30に3Mのテープ"],
    ],
    en: [
      ["25 sheets of 1.6 mm SUS304.", "25 sheets of 1 point 6 millimeters S U S three zero four."],
      ["12,500 yen, 12,000 yen, 1,234,567 yen", "12 thousand 500 yen, 12 thousand yen, 1234567 yen"],
      ["Use SPCC, not SECC.", "Use S P C C, not S E C C."],
      ["Version 1.2.3 at 3:30 PM, M6, 5 minutes", "Version 1.2.3 at 3:30 PM, M6, 5 minutes"],
    ],
    id: [
      ["SUS304 tebal 1,6 mm.", "S U S 3 0 4 tebal 1 koma 6 milimeter."],
      ["12.500 yen", "12 ribu 500 yen"],
    ],
  };
  for (const [language, pairs] of Object.entries(cases)) {
    for (const [text, expected] of pairs) assert.equal(spoken(text, language), expected);
  }
  assert.equal(spoken("（笑）", "ja"), "");
  assert.equal(canSpeak("tl"), false);
});

test("cuts long text at commas or spaces and loses nothing", () => {
  const text = "One two three, four five six seven, eight nine ten.";
  const parts = split(text, 20);
  assert.ok(parts.every((part) => part.length <= 20), parts.join("|"));
  assert.equal(parts.join(" "), text);
  assert.equal(split("あ".repeat(250), 100).join("").length, 250);
});
