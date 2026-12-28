import test from "node:test";
import assert from "node:assert/strict";
import { Follow, KINDS } from "../voices/follow.js";

const MAN = 1000;
const WOMAN = 2000;

/**
 * Two connections that say the same at the same time, `speech` as [from, to] in ms. `judged` is [known, from, score].
 * Returns what is heard as [kind, from, to].
 */
function listen(speech, judged) {
  const heard = [];
  let now;
  const follow = new Follow((samples) => {
    for (const sample of samples.filter((_, i) => i % 1200 === 0)) {
      if (!sample) continue;
      const kind = sample === MAN ? "man" : "woman";
      const last = heard.at(-1);
      const at = now - 1000; // sound comes every 250 ms, so 800 become 1000
      if (last?.[0] === kind && at - last[2] <= 250) last[2] = at;
      else heard.push([kind, at, at]);
    }
  });
  const waiting = [...judged];
  for (now = 0; now < 30000; now += 250) {
    while (waiting[0]?.[0] <= now) follow.judged(...waiting.shift().slice(1));
    const speaking = speech.some(([from, to]) => now >= from && now < to);
    for (const kind of KINDS) follow.add(kind, new Int16Array(6000).fill(speaking ? { man: MAN, woman: WOMAN }[kind] : 0), now);
  }
  return heard.map(([kind, from, to]) => [kind, from, to + 250]);
}

test("each person is heard once, in the voice that fits", () => {
  const heard = listen([[3000, 7000], [8500, 12000], [13500, 16000]], [[1900, 0, 1], [7900, 6000, -1], [12800, 11000, 1]]);
  assert.deepEqual(heard, [["man", 3000, 7000], ["woman", 8500, 12000], ["man", 13500, 16000]]);
});

test("the sentence before is finished in its own voice", () => {
  // The woman starts at 5 s, while the man's sentence is still translated until 7.5 s.
  assert.deepEqual(listen([[3000, 7500], [8000, 12000]], [[1900, 0, 1], [6900, 5000, -1]]), [["man", 3000, 7500], ["woman", 8000, 12000]]);
});

test("without a pause the voice changes at the latest moment", () => {
  assert.deepEqual(listen([[3000, 15000]], [[1900, 0, 1], [6900, 5000, -1]]), [["man", 3000, 9500], ["woman", 9500, 15000]]);
});

test("a speaker who is recognized too late does not change the voice within a sentence", () => {
  // Known at 10 s, when the sentence is already said in the man's voice. The change comes at the next long pause.
  const heard = listen([[3000, 5000], [8000, 12000], [12250, 14000], [15000, 17000]], [[1900, 0, 1], [11000, 5500, -1]]);
  assert.deepEqual(heard, [["man", 3000, 5000], ["man", 8000, 12000], ["man", 12250, 14000], ["woman", 15000, 17000]]);
});

test("one weak sign does not change the voice, two do", () => {
  const speech = [[3000, 6000], [9000, 12000], [13000, 16000]];
  const kinds = (...judged) => listen(speech, [[1900, 0, 1], ...judged]).map(([kind]) => kind);
  assert.deepEqual(kinds([6900, 5000, -0.3], [8900, 7000, 0.4]), ["man", "man", "man"]);
  assert.deepEqual(kinds([6900, 5000, -0.3], [8500, 6600, -0.4]), ["man", "woman", "woman"]);
});

test("somebody is heard before it is known who speaks", () => {
  assert.deepEqual(listen([[1000, 3000]], []), [["man", 1000, 3000]]);
});

test("the new voice waits until the voice before has finished", () => {
  // The woman's connection is ahead: it says everything 1.5 s earlier.
  const played = [];
  const follow = new Follow((samples) => played.push(...samples.filter((_, i) => i % 1200 === 0)));
  follow.judged(0, 1);
  follow.judged(4500, -1);
  const speech = { man: [[3000, 8000], [8500, 11000]], woman: [[1500, 6500], [7000, 9500]] };
  for (let now = 0; now < 20000; now += 250) {
    for (const kind of KINDS) {
      const speaking = speech[kind].some(([from, to]) => now >= from && now < to);
      follow.add(kind, new Int16Array(6000).fill(speaking ? { man: MAN, woman: WOMAN }[kind] : 0), now);
    }
  }
  const spoken = played.filter(Boolean);
  assert.deepEqual(spoken, [...Array(100).fill(MAN), ...Array(50).fill(WOMAN)]); // 5 s and 2.5 s, nothing mixed or lost
});

test("no words are lost when the voice before stops first, and the new one has already begun", () => {
  const played = [];
  const follow = new Follow((samples) => played.push(...samples.filter((_, i) => i % 1200 === 0)));
  const speech = { man: [[1500, 5500], [8000, 10500]], woman: [[1500, 5750], [7000, 9500]] };
  follow.judged(0, 1);
  for (let now = 0; now < 20000; now += 250) {
    if (now === 7500) follow.judged(5000, -1);
    for (const kind of KINDS) {
      const speaking = speech[kind].some(([from, to]) => now >= from && now < to);
      follow.add(kind, new Int16Array(6000).fill(speaking ? { man: MAN, woman: WOMAN }[kind] : 0), now);
    }
  }
  assert.deepEqual(played.filter(Boolean), [...Array(80).fill(MAN), ...Array(50).fill(WOMAN)]); // 4 s and the whole 2.5 s
});

test("a woman who speaks first is heard in a woman's voice at once", () => {
  assert.deepEqual(listen([[3000, 7000]], [[2700, 900, -1]]), [["woman", 3000, 7000]]);
});

test("somebody whose words are not translated here changes nothing, and old sound is not played again", () => {
  // The man speaks Japanese, the woman answers in English from 8 to 14 s, then the man goes on.
  const judged = [[1900, 0, 1], [9800, 8000, -1], [16800, 15000, 1]];
  assert.deepEqual(listen([[3000, 7000], [18000, 21000]], judged), [["man", 3000, 7000], ["man", 18000, 21000]]);
});
