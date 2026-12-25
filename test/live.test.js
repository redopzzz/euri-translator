import test from "node:test";
import assert from "node:assert/strict";
import { Checker, Recording } from "../live.js";

const newRow = () => ({ target: "en", source: "ガタン", translation: "Clunk", startedAt: 0, heardAt: 0 });
const checker = (answer) => new Checker({ check: async () => answer }, new Recording());

test("marks a line as noise when the second check hears nobody", async () => {
  const check = checker({ source: "", translation: "" });
  const row = newRow();
  assert.equal(await check.improve(row), true);
  assert.equal(row.noise, true);
  assert.deepEqual(check.history, []);
});

test("keeps the live line when the second check gives an incomplete answer", async () => {
  for (const answer of [{ source: "ガタン", translation: "" }, {}]) {
    const row = newRow();
    assert.equal(await checker(answer).improve(row), false);
    assert.equal(row.noise, undefined);
    assert.equal(row.translation, "Clunk");
  }
});
