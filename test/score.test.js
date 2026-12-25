import test from "node:test";
import assert from "node:assert/strict";
import { chrF, hearingError } from "../eval/score.js";

test("hearing error ignores punctuation and spacing", () => {
  assert.equal(hearingError("駅は、どこ ですか。", "駅はどこですか", "ja"), 0);
  assert.equal(hearingError("駅はどこ", "液はどこ", "ja"), 0.25);
  assert.equal(hearingError("Where is it?", "where was it", "en"), 1 / 3);
});

test("chrF runs from 0 to 100", () => {
  assert.equal(Math.round(chrF("The station is closed.", "the station is closed")), 100);
  assert.equal(chrF("abc", "xyz"), 0);
  const close = chrF("The station is closed today", "The station was closed today");
  assert.ok(close > 50 && close < 100);
});
