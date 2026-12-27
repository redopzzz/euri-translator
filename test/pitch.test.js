import test from "node:test";
import assert from "node:assert/strict";
import { Ears, SteadyVoice, pitchOfVoice } from "../voices/pitch.js";
import { Timeline } from "../voices/timeline.js";

/** A simple voice: `hertz` buzzes a second, sounding in a mouth, slightly rising and falling. */
function voice(hertz, seconds, rate = 24000) {
  const sound = new Float32Array(seconds * rate);
  let next = 0;
  while (next < sound.length) {
    for (let i = 0; i < rate / 40 && Math.floor(next) + i < sound.length; i++) {
      const t = i / rate;
      sound[Math.floor(next) + i] += 0.3 * Math.exp(-t * 300) * (Math.sin(2 * Math.PI * 600 * t) + 0.5 * Math.sin(2 * Math.PI * 1500 * t));
    }
    next += rate / (hertz * (1 + 0.1 * Math.sin((next / rate) * 6)));
  }
  return sound;
}
const quiet = (seconds) => new Float32Array(seconds * 24000);
const join = (...parts) => Float32Array.from(parts.flatMap((part) => [...part]));
const near = (value, wanted) => assert.ok(value && Math.abs(value / wanted - 1) < 0.08, `${value} instead of ${wanted}`);

function speak(steady, sound, size = 960) {
  const parts = [];
  for (let i = 0; i < sound.length; i += size) parts.push(steady.add(sound.subarray(i, i + size)));
  return join(...parts, steady.flush());
}
const to = (target) => Object.assign(new SteadyVoice(), { target });

test("moves a voice to the pitch of the speaker without changing its length", () => {
  for (const [from, wanted] of [[210, 115], [115, 210], [200, 200]]) {
    for (const size of [480, 4000, 48000]) {
      const sound = join(voice(from, 2), quiet(0.5));
      const result = speak(to(wanted), sound, size);
      assert.equal(result.length, sound.length);
      near(pitchOfVoice(result), wanted);
    }
  }
});

test("leaves a voice alone that is close enough, and when the speaker is not known", () => {
  for (const target of [195, null]) near(pitchOfVoice(speak(to(target), voice(210, 2))), 210);
});

test("keeps one pitch when Google changes the voice, between and inside sentences", () => {
  const result = speak(to(115), join(voice(120, 2), quiet(0.6), voice(220, 2), quiet(0.6), voice(115, 1), voice(220, 3)));
  near(pitchOfVoice(result.subarray(0, 48000)), 118);
  near(pitchOfVoice(result.subarray(2.6 * 24000, 4.6 * 24000)), 115);
  near(pitchOfVoice(result.subarray(7.4 * 24000)), 115);
});

test("the right pitch is there from the first word, at most half a second late", () => {
  const steady = to(115);
  const sound = join(quiet(1), voice(220, 2));
  let first;
  const parts = [];
  for (let i = 0; i < sound.length; i += 480) {
    const part = steady.add(sound.subarray(i, i + 480));
    if (part.some((value) => Math.abs(value) > 0.05)) first ??= i / 24000 - 1;
    parts.push(part);
  }
  assert.ok(first <= 0.55, `${first}`);
  near(pitchOfVoice(join(...parts).subarray(24000, 24000 * 1.4)), 115);
});

test("speaks very short answers, and has nothing left over", () => {
  const steady = to(115);
  const sound = voice(220, 0.3);
  const result = speak(steady, sound);
  assert.equal(result.length, sound.length);
  near(pitchOfVoice(result), 115);
  assert.equal(steady.flush().length, 0);
});

/** Lets ears hear [hertz, seconds, strength] one after another, from time 0. */
function listen(...parts) {
  const ears = new Ears();
  const sound = join(...parts.map(([hertz, seconds, strength = 1]) => voice(hertz, seconds, 16000).map((value) => value * strength)));
  for (let i = 1600; i <= sound.length; i += 1600) ears.add(Int16Array.from(sound.subarray(i - 1600, i), (value) => value * 32767), i / 16);
  return ears;
}
const always = [{ from: 0, to: Infinity }];

test("hears how high someone speaks, also quietly and with a faint echo of another voice", () => {
  for (const hertz of [90, 120, 210, 300]) near(listen([hertz, 2]).pitch(always), hertz);
  near(listen([120, 2, 0.02]).pitch(always), 120);
  near(listen([120, 1], [220, 3, 0.05]).pitch(always), 120);
  assert.equal(new Ears().pitch(always), null);
  assert.equal(listen([120, 0.2]).pitch(always), null, "too short to say");
});

test("finds the pitch of the person who said a line", () => {
  const ears = listen([120, 3], [220, 3]);
  const line = (from, to) => ({ startedAt: from, heardAt: to, words: [{ time: to, length: 15, lang: "ja" }] });
  const timeline = new Timeline();
  timeline.delays = [500];
  timeline.pieces = [{ from: 0, to: 3000, person: 1 }, { from: 3000, to: 6000, person: 2 }];
  near(ears.speaker(line(1500, 3500), timeline), 120);
  near(ears.speaker(line(5500, 6500), timeline), 220);
  near(ears.speaker(line(1500, 3500)), 120); // voices are not told apart on this device
  assert.equal(ears.speaker(null, timeline), null);
});
