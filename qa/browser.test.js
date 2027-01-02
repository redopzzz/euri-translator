// Opens the real page in Chromium and uses it like a person would.
// Google and the sign-in service are simulated, so this needs no key and proves
// nothing about translation quality: eval/run.js measures that.
//
// Needs Playwright:  npm install --no-save playwright && npx playwright install chromium
// Run:               npm run qa

import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("playwright");
const ROOT = new URL("../", import.meta.url);
const TYPES = {
  ".js": "text/javascript",
  ".css": "text/css",
  ".html": "text/html",
  ".wasm": "application/wasm",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
};
const SERVICE = "https://qa.example.workers.dev";
const CODE = "a-good-access-code";
const SCREENS = { phone: { width: 375, height: 667 }, desktop: { width: 1280, height: 800 } };

let browser;
let site;

before(async () => {
  const server = createServer(async ({ url }, response) => {
    const path = url.split("?")[0].replace(/\/$/, "/index.html");
    const file = await readFile(new URL(`.${path}`, ROOT)).catch(() => null);
    response.writeHead(file ? 200 : 404, { "Content-Type": TYPES[extname(path)] ?? "text/plain" }).end(file);
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  site = { server, url: `http://127.0.0.1:${server.address().port}/` };
  browser = await chromium.launch({
    args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
  });
});

after(async () => {
  await browser?.close();
  site?.server.close();
});

/** A page with simulated services. `check` answers the second check. */
async function open(t, { screen = "phone", signedIn = true, path = "", check = () => ({}), init, touch = false } = {}) {
  const context = await browser.newContext({ viewport: SCREENS[screen], isMobile: touch, hasTouch: touch, permissions: ["microphone"] });
  t.after(() => context.close());
  const page = await context.newPage();
  const errors = [];
  const passes = [];
  const sockets = [];
  let sound = 0;
  let loud = 0; // pieces of sound that are not silence
  page.on("pageerror", (error) => errors.push(error.message));
  if (signedIn) {
    await page.addInitScript((code) => {
      if (!sessionStorage.getItem("qa")) localStorage.setItem("translator-code", code);
      sessionStorage.setItem("qa", "1");
    }, CODE);
  }
  if (init) await page.addInitScript(init);
  await page.route("**/config.js", (route) =>
    route.fulfill({ contentType: "text/javascript", body: `export const SERVICE_URL = "${SERVICE}";` }),
  );
  await page.route(`${SERVICE}/**`, (route) => {
    const request = route.request();
    const headers = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Authorization, Content-Type" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (request.headers().authorization !== `Bearer ${CODE}`) return route.fulfill({ status: 401, headers, json: {} });
    const body = request.postDataJSON();
    if (request.url().endsWith("/check")) return route.fulfill({ headers, json: check(body) });
    const name = [body.target, body.voice, body.reader && (body.reader === true ? "reader" : body.reader)].filter(Boolean).join("-"); // "en", or "en-Kore" for a chosen voice
    passes.push(name);
    return route.fulfill({ headers, json: { token: name } });
  });
  await page.routeWebSocket(/generativelanguage/, (socket) => {
    const target = new URL(socket.url()).searchParams.get("access_token");
    const texts = []; // lines to read aloud
    sockets.push({ target, socket, texts });
    socket.onMessage((text) => {
      const message = JSON.parse(text);
      if (message.setup) socket.send(JSON.stringify({ setupComplete: {} }));
      else if (message.realtimeInput?.text) texts.push(message.realtimeInput.text);
      else if (message.realtimeInput?.audio) {
        sound += message.realtimeInput.audio.data.length;
        if (/[^A=]/.test(message.realtimeInput.audio.data)) loud++;
      }
    });
  });
  await page.goto(site.url + path);

  const status = (text) => page.waitForFunction((want) => document.querySelector("#status").textContent.includes(want), text);
  return {
    page,
    errors,
    passes,
    sockets,
    status,
    sound: () => sound,
    loud: () => loud,
    rows: () => page.locator(".row").allInnerTexts(),
    async start() {
      await page.click("#start");
      await status("Listening");
    },
    /** What the live model sends for one spoken sentence. */
    hear(target, lang, source, translation) {
      const { socket } = sockets.findLast((item) => item.target === target);
      const send = (serverContent) => socket.send(JSON.stringify({ serverContent }));
      send({ inputTranscription: { text: source, languageCode: lang } });
      send({ outputTranscription: { text: translation } });
    },
  };
}

const waitForRows = (page, count) =>
  page.waitForFunction((want) => document.querySelectorAll(".row").length === want, count);

/** The direction as the menu shows it. */
const chosen = (page) => page.locator("#direction option:checked").textContent();

describe("page", { concurrency: 4 }, () => {
  test("the eye in the access code field shows and hides what was typed", async (t) => {
    const { page, errors } = await open(t, { signedIn: false });
    const field = page.locator("#code");
    const eye = page.getByRole("button", { name: "Show access code" });
    const shown = async () => [await field.getAttribute("type"), await eye.getAttribute("aria-pressed")];
    await field.fill(CODE);
    assert.deepEqual(await shown(), ["password", "false"]);
    const [box, button] = [await field.boundingBox(), await eye.boundingBox()];
    assert.ok(button.x > box.x && button.x + button.width <= box.x + box.width + 1, "the eye is inside the field");
    assert.ok(button.width >= 44 && button.height >= 44, "big enough to tap");
    await eye.click();
    assert.deepEqual(await shown(), ["text", "true"]);
    assert.equal(await field.inputValue(), CODE);
    await eye.click();
    assert.deepEqual(await shown(), ["password", "false"]);
    // Signing in while the code is shown leaves it hidden for the next sign-in.
    await eye.click();
    await page.click("#login [type=submit]");
    await page.locator("#app").waitFor();
    await page.click("#signOut");
    assert.deepEqual(await shown(), ["password", "false"]);
    assert.equal(await field.inputValue(), "");
    assert.deepEqual(errors, []);
  });

  for (const screen of Object.keys(SCREENS)) {
    test(`signs in, translates, marks guesses and signs out (${screen})`, async (t) => {
      const checked = { source: "この[[電車]]、混んどるなあ。", translation: "This [[train]] is crowded." };
      const app = await open(t, { screen, signedIn: false, check: () => checked });
      const { page } = app;
      /** The maker's name is not on the page itself, only on a card behind the logo. */
      const findMaker = async (count) => {
        const maker = page.getByText("Made by");
        assert.equal(await maker.isVisible(), false);
        const logos = page.locator(".logo:visible");
        assert.equal(await logos.count(), count);
        for (const logo of await logos.all()) {
          await logo.click();
          assert.equal(await maker.textContent(), "Made by John Garabiles");
          assert.ok(await maker.isVisible());
          await page.click("#makerClose");
          assert.equal(await maker.isVisible(), false);
        }
      };
      await findMaker(1);
      await page.fill("#code", "wrong");
      await page.click("#login button[type=submit]");
      await page.getByText("not valid").waitFor();
      await page.fill("#code", CODE);
      await page.click("#login button[type=submit]");
      await page.locator("#app").waitFor();
      await findMaker(2); // the small and the big logo
      await app.start();
      app.hear("en", "ja", "このでんしゃ、混んどるなあ。", "This is crowded.");
      await page.locator(".guess", { hasText: "train" }).waitFor();
      assert.match((await app.rows())[0], /This train is crowded\./);
      assert.match((await app.rows())[0], /Not sure/);
      await page.getByText("Say it again").click();
      assert.equal(await page.textContent("#againText"), "もう一度お願いします");
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      await page.click("#againClose");
      await page.waitForTimeout(500);
      assert.ok(app.sound() > 0, "sound reaches the live model");
      const wide = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
      assert.equal(wide, false, "nothing is cut off at the side");
      await findMaker(1);
      await page.click("#start");
      assert.equal(await page.textContent("#start"), "Start");
      await page.click("#signOut");
      assert.ok(await page.isVisible("#login"));
      assert.equal(await page.locator(".row").count(), 0);
      assert.deepEqual(app.errors, []);
    });
  }

  test("shows the logo and keeps the translation easy to read, in light and dark, upright and sideways", async (t) => {
    const app = await open(t, { check: ({ heard, live }) => ({ source: heard, translation: live }) });
    const { page } = app;
    const blocked = [];
    page.on("console", (message) => message.type() === "error" && blocked.push(message.text()));
    await page.reload();
    await page.locator("#empty img").waitFor();
    const missing = () => page.evaluate(() => [...document.images].filter((image) => !image.naturalWidth).map(({ src }) => src));
    await page.waitForLoadState("networkidle");
    assert.deepEqual(await missing(), []);
    assert.ok(await page.evaluate(() => document.fonts.check("600 20px 'Red Hat Text'") && document.fonts.size > 0));

    await app.start();
    app.hear("en", "ja", "明日の打ち合わせは三時からに変わりました。", "Tomorrow's meeting has been moved to 3 o'clock.");
    await waitForRows(page, 1);
    await page.waitForTimeout(2200);
    app.hear("en", "ja", "はい、そこで会いましょう。", "Yes, let's meet there.");
    await waitForRows(page, 2);
    for (const colorScheme of ["light", "dark"]) {
      for (const [width, height] of [[375, 667], [667, 375], [1280, 800]]) {
        await page.emulateMedia({ colorScheme });
        await page.setViewportSize({ width, height });
        await page.waitForTimeout(400); // the panel slides to its new width
        const seen = await page.evaluate(() => {
          const light = (color) => {
            const [r, g, b] = color.match(/[\d.]+/g).map((part) => (part / 255 <= 0.04045 ? part / 3294.6 : ((part / 255 + 0.055) / 1.055) ** 2.4));
            return 0.2126 * r + 0.7152 * g + 0.0722 * b;
          };
          const lines = [...document.querySelectorAll(".translation")];
          const levels = [getComputedStyle(lines[0]).color, getComputedStyle(document.body).backgroundColor].map(light).sort((a, b) => b - a);
          const [older, newest] = lines.map((line) => parseFloat(getComputedStyle(line).fontSize));
          // What a finger would hit in the middle of each button.
          const covered = ["start", "voice", "micButton", "names", "direction", "swap", "twoWay", "signOut"].filter((id) => {
            const { x, y, width, height } = document.getElementById(id).getBoundingClientRect();
            return height < 44 || document.elementFromPoint(x + width / 2, y + height / 2)?.id !== id;
          });
          const plain = getComputedStyle(document.getElementById("app")).backgroundImage;
          return { contrast: (levels[0] + 0.05) / (levels[1] + 0.05), older, newest, covered, plain, wide: document.documentElement.scrollWidth > innerWidth };
        });
        const where = `${colorScheme}, ${width} x ${height}`;
        assert.ok(seen.contrast > 12, `contrast ${seen.contrast}, ${where}`);
        assert.ok(seen.newest > seen.older && seen.older >= 21, `${seen.newest} and ${seen.older} px, ${where}`);
        assert.deepEqual([seen.covered, seen.plain, seen.wide], [[], "none", false], where);
      }
    }
    assert.deepEqual(blocked, [], "nothing is blocked by the page's own security rules");
    assert.deepEqual(app.errors, []);
  });

  test("hides the controls and brings them back, and still shows the microphone, news and the newest line", async (t) => {
    const app = await open(t, { check: ({ heard, live }) => ({ source: heard, translation: live }) });
    const { page } = app;
    assert.equal(await page.isVisible("#panel"), false, "nothing to make room for yet");
    await app.start();
    const long = "This is a long line that fills the screen, so that older lines have to scroll away. ".repeat(3);
    for (let count = 1; count <= 3; count++) {
      app.hear("en", "ja", "これは長い文章の例です。", long);
      await waitForRows(page, count);
      await page.waitForTimeout(2200);
    }
    const look = () =>
      page.evaluate(() => {
        const box = (selector) => document.querySelector(selector).getBoundingClientRect();
        const log = document.getElementById("log");
        const { x, y, width, height } = box("#panel");
        const status = document.getElementById("status");
        return {
          text: box("#log").width * box("#log").height,
          atEnd: log.scrollHeight - log.scrollTop - log.clientHeight < 5,
          wide: document.documentElement.scrollWidth > innerWidth,
          handle: width >= 44 && height >= 44 && document.elementFromPoint(x + width / 2, y + height / 2)?.id === "panel",
          bars: box("#level").width === 58 && box("#level").bottom <= innerHeight,
          news: status.offsetHeight > 15 && document.elementFromPoint(box("#status").x + 5, box("#status").y + 5)?.id === "status",
        };
      });
    for (const [width, height, gain] of [[375, 667, 1.3], [667, 375, 1.6], [1280, 800, 1.2]]) {
      const where = `${width} x ${height}`;
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(400);
      const before = await look();
      if (width === 375) assert.ok(before.text > width * height * 0.65, `the open controls leave most of a phone to the text: ${before.text / width} px high`);
      await page.focus("#panel");
      await page.keyboard.press("Enter");
      await page.waitForTimeout(400);
      const after = await look();
      assert.ok(after.text > before.text * gain, `${after.text / before.text} times the room, ${where}`);
      for (const { atEnd, wide, handle, bars } of [before, after]) assert.deepEqual([atEnd, wide, handle, bars], [true, false, true, true], where);
      for (const id of ["start", "voice", "micButton", "names", "direction", "signOut"]) await page.locator(`#${id}`).waitFor({ state: "hidden", timeout: 3000 }); // a slow computer hides them later
      await page.keyboard.press("Tab");
      assert.equal(await page.evaluate(() => Boolean(document.activeElement.closest("#controls, header"))), false, "hidden buttons are skipped");

      app.hear("en", "en", "Hello there.", "Hello there.");
      await app.status("Hearing English");
      await page.evaluate(() => (document.getElementById("update").hidden = false));
      assert.ok((await look()).news, `news is readable, ${where}`);
      const covered = await page.evaluate(() => {
        const [line, news] = [".row:last-child .translation", "#status"].map((selector) => document.querySelector(selector).getBoundingClientRect());
        return line.bottom > news.top;
      });
      assert.equal(covered, false, `news does not cover the newest line, ${where}`);
      assert.ok(await page.locator("#refresh").click({ trial: true }).then(() => true), "the new-version notice is in reach");
      await page.evaluate(() => (document.getElementById("update").hidden = true));

      app.hear("en", "ja", "はい。", "Yes.");
      await app.status("Listening for Japanese");
      await page.waitForTimeout(2200);
      await page.click("#panel");
      await page.waitForTimeout(400);
      const back = await look();
      assert.deepEqual([back.text, back.atEnd], [before.text, true], where);
    }
    await page.click("#panel");
    await page.evaluate(() => document.getElementById("signOut").click());
    assert.ok(await page.isVisible("#login"));
    assert.equal(await page.getAttribute("#panel", "aria-expanded"), "true", "the next sign-in starts with the controls");
    assert.deepEqual(app.errors, []);
  });

  test("saves names on the device and uses them for the second check at once", async (t) => {
    const checks = [];
    const app = await open(t, { check: (body) => (checks.push(body), {}) });
    const { page } = app;
    await app.start();
    await page.click("#names");
    await page.fill("#namesText", " 佐藤＝Sato \n\n鈴木 = Suzuki\n");
    const wide = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    assert.equal(wide, false, "nothing is cut off at the side");
    await page.click("#namesSave");
    await page.waitForFunction(() => !document.querySelector("#namesBox").open);
    const names = ["佐藤=Sato", "鈴木 = Suzuki"];
    app.hear("en", "ja", "砂糖さんが来ました。", "Sugar came.");
    await page.waitForFunction(() => document.querySelectorAll(".row").length === 1);
    await page.waitForTimeout(2200);
    assert.deepEqual(checks[0].names, names);

    await page.reload();
    await page.click("#names");
    assert.equal(await page.inputValue("#namesText"), names.join("\n"));
    await page.fill("#namesText", "x".repeat(81));
    await page.click("#namesSave");
    await page.getByText("at most 100 names").waitFor();
    await page.click("#namesCancel");
    assert.equal(await page.evaluate(() => localStorage.getItem("translator-names")), names.join("\n"));
    assert.deepEqual(app.errors, []);
  });

  test("shows who is speaking with real voices, and knows a saved person again", async (t) => {
    // Plays recordings of two different people as the microphone, about 4 s each, with pauses.
    const init = () => {
      navigator.mediaDevices.getUserMedia = async () => {
        const audio = new AudioContext();
        const out = audio.createMediaStreamDestination();
        const load = async (name) => audio.decodeAudioData(await (await fetch(`eval/clips/${name}.flac`)).arrayBuffer());
        const clips = { a: await load("ja-1530"), b: await load("en-1544") };
        window.talk = (who, from) => {
          const source = new AudioBufferSourceNode(audio, { buffer: clips[who] });
          source.connect(out);
          source.start(0, from, 4);
        };
        return out.stream;
      };
    };
    const app = await open(t, { init, check: ({ heard, live }) => ({ source: heard, translation: live }) });
    const { page } = app;
    const labels = () => page.locator(".row").evaluateAll((rows) => rows.map((row) => row.querySelector(".person:not([hidden])")?.textContent ?? null));
    /** One person talks for 4 s, and the text arrives 1.5 s later. */
    const turn = async (who, from) => {
      await page.evaluate(([name, start]) => window.talk(name, start), [who, from]);
      await page.waitForTimeout(5500);
      app.hear("en", "ja", "これは四秒ぐらいの長さで話している文章の例です。", "An example.");
      await page.waitForTimeout(1500);
    };
    await app.start();
    await turn("a", 1);
    await page.waitForTimeout(1000);
    assert.deepEqual(await labels(), [null], "one person needs no label");
    await turn("b", 0.5);
    await turn("a", 5);
    await page.waitForFunction(() => document.querySelectorAll(".person").length === 3);
    assert.deepEqual(await labels(), ["Person 1", "Person 2", "Person 1"]);

    await page.locator(".person").first().click();
    await page.click("#personSave");
    await page.getByText("Type a name.").waitFor();
    await page.fill("#personName", "Hasegawa");
    await page.click("#personSave");
    await page.getByText("Ask this person first").waitFor();
    assert.equal(await page.evaluate(() => localStorage.getItem("translator-people")), null, "nothing is saved without a yes");
    await page.check("#personAgreed");
    const wide = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    assert.equal(wide, false, "nothing is cut off at the side");
    await page.click("#personCancel");
    await page.locator(".person", { hasText: "Person 2" }).click(); // spoke only once
    await page.fill("#personName", "Mori");
    await page.check("#personAgreed");
    await page.click("#personSave");
    await page.getByText("Not enough speech yet").waitFor();
    await page.click("#personCancel");
    await turn("a", 1);
    await page.locator(".person").first().click();
    await page.fill("#personName", "Hasegawa");
    await page.check("#personAgreed");
    await page.click("#personSave");
    assert.deepEqual(await labels(), ["Hasegawa", "Person 2", "Hasegawa", "Hasegawa"]);

    await page.reload();
    await app.start();
    await turn("a", 3);
    await page.locator(".person", { hasText: "Hasegawa" }).waitFor();
    await page.locator(".person").click();
    await page.click("#personForget");
    assert.equal(await page.evaluate(() => localStorage.getItem("translator-people")), "[]");
    assert.deepEqual(await labels(), [null]);
    assert.deepEqual(app.errors, []);
  });

  test("speaks with Google's voice, unchanged, only while the voice is on", async (t) => {
    const init = () => {
      window.played = [];
      const start = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (...args) {
        window.played.push(...this.buffer.getChannelData(0));
        return start.apply(this, args);
      };
    };
    const app = await open(t, { init });
    const { page } = app;
    await app.start();
    const sound = Int16Array.from({ length: 2400 }, (_, i) => Math.sin(i / 20) * 9000);
    const data = Buffer.from(sound.buffer).toString("base64");
    /** Google translates a line and says it. Returns what was played. */
    const answer = async () => {
      await page.evaluate(() => (window.played = []));
      app.hear("en", "ja", "おはよう。", "Morning.");
      app.sockets[0].socket.send(JSON.stringify({ serverContent: { modelTurn: { parts: [{ inlineData: { data } }] } } }));
      await page.waitForTimeout(300);
      return page.evaluate(() => window.played.map((value) => value * 32768));
    };
    assert.deepEqual(await answer(), []);
    await page.click("#voice");
    assert.equal(await page.textContent("#voice"), "Voice on");
    assert.deepEqual(await answer(), [...sound]);
    await page.click("#voice");
    assert.equal(await page.textContent("#voice"), "Voice off");
    assert.deepEqual(await answer(), []);
    assert.deepEqual(app.errors, []);
  });

  test("with Two-way on, the voice waits for a pause, says one translation after the other, and does not hear itself", async (t) => {
    const init = () => {
      // A microphone that is quiet, or talks while window.talking is true.
      navigator.mediaDevices.getUserMedia = async () => {
        const audio = new AudioContext();
        const out = audio.createMediaStreamDestination();
        const gain = new GainNode(audio, { gain: 0.01 });
        const tone = new OscillatorNode(audio);
        tone.connect(gain).connect(out);
        tone.start();
        window.talk = (on) => (gain.gain.value = on ? 0.5 : 0.01);
        return out.stream;
      };
      window.sounds = []; // what the page plays: { level, from, until, stopped }
      const { start, stop } = AudioBufferSourceNode.prototype;
      AudioBufferSourceNode.prototype.start = function (from) {
        this.sound = { level: Math.round(this.buffer.getChannelData(0)[0] * 32768), from, until: from + this.buffer.duration };
        window.sounds.push(this.sound);
        return start.call(this, from);
      };
      AudioBufferSourceNode.prototype.stop = function () {
        this.sound.stopped = true;
        return stop.call(this);
      };
    };
    const app = await open(t, { init, touch: true, check: ({ heard, live }) => ({ source: heard, translation: live }) });
    const { page } = app;
    // The tone could be taken for a person. Then the man's or woman's voice would speak in one direction.
    await page.route("**/voiceprint.onnx", (route) => route.abort());
    const sounds = () => page.evaluate(() => window.sounds);
    const played = (count) => page.waitForFunction((want) => window.sounds.length === want, count);
    /** One connection says something, as sound of one level. */
    const voice = (target, level, seconds) => {
      const data = Buffer.from(new Int16Array(24000 * seconds).fill(level).buffer).toString("base64");
      app.sockets.findLast((item) => item.target === target).socket.send(JSON.stringify({ serverContent: { modelTurn: { parts: [{ inlineData: { data } }] } } }));
    };
    await app.start();
    await page.click("#voice");
    await page.click("#twoWay");
    await page.click("#face"); // the normal view
    await app.status("Listening…");
    assert.equal(await page.textContent("#voice"), "Voice on");

    // Two people, and both translations arrive mixed.
    await page.evaluate(() => window.talk(true));
    app.hear("en", "ja", "図面はできましたか？", "Is the drawing ready?");
    app.hear("ja", "en", "Yes, it is ready.", "はい、できました。");
    for (let i = 0; i < 2; i++) {
      voice("en", 5000, 1);
      voice("ja", 7000, 1);
    }
    await page.waitForTimeout(2500); // the lines are finished by now
    assert.deepEqual(await sounds(), [], "somebody is still talking");
    await page.evaluate(() => window.talk(false));
    await played(4);
    const all = await sounds();
    assert.deepEqual(all.map(({ level }) => level), [5000, 5000, 7000, 7000], "never mixed");
    all.slice(1).forEach(({ from }, i) => assert.ok(from >= all[i].until - 0.001, "never at the same time"));
    const before = app.loud();
    await page.waitForTimeout(1000);
    assert.equal(app.loud(), before, "the microphone is left out");
    await page.waitForFunction(() => document.getElementById("level").value > 0);
    await page.waitForTimeout(300);
    assert.ok(app.loud() > before, "and listens again afterwards");

    // The same in the face-to-face view. Leaving it stops the voice at once.
    await page.click("#face");
    assert.ok(await page.isVisible("#voice"));
    app.hear("en", "ja", "また明日。", "See you tomorrow.");
    voice("en", 5000, 1); // the owner of the phone reads it
    app.hear("ja", "en", "See you tomorrow.", "また明日。");
    voice("ja", 7000, 20);
    await played(5);
    await page.click("#face");
    assert.deepEqual([(await sounds())[4].level, (await sounds())[4].stopped], [7000, true]);
    await page.click("#twoWay"); // one direction again
    await page.waitForFunction(() => document.getElementById("level").value > 0);
    voice("ja", 7000, 1);
    await page.waitForTimeout(300);
    assert.equal((await sounds()).length, 5, "the other direction is over");
    voice("en", 5000, 1);
    await played(6); // at once, as always in one direction

    await page.click("#twoWay");
    await app.status("Listening…");
    await page.click("#start");
    voice("en", 5000, 1); // the last words after Stop
    await page.waitForTimeout(500);
    assert.equal((await sounds()).length, 6);
    assert.deepEqual(app.errors, []);
  });

  test("swapping the languages cuts off the voice, and the new language is heard at once", async (t) => {
    const init = () => {
      window.sounds = [];
      for (const name of ["start", "stop"]) {
        const real = AudioBufferSourceNode.prototype[name];
        AudioBufferSourceNode.prototype[name] = function (...args) {
          window.sounds.push(`${name} ${Math.round(this.buffer.getChannelData(0)[0] * 32768)}`);
          return real.apply(this, args);
        };
      }
    };
    const app = await open(t, { init });
    const { page } = app;
    await page.route("**/voiceprint.onnx", (route) => route.abort()); // or the simulated microphone is taken for a person
    const sounds = () => page.evaluate(() => window.sounds.splice(0));
    const say = (connection, level) => {
      const data = Buffer.from(new Int16Array(24000 * 20).fill(level).buffer).toString("base64");
      connection.socket.send(JSON.stringify({ serverContent: { modelTurn: { parts: [{ inlineData: { data } }] } } }));
    };
    const connection = (target) => app.sockets.findLast((item) => item.target === target);
    await page.click("#swap");
    await app.start();
    await page.click("#voice");
    app.hear("ja", "en", "Good morning.", "おはよう。");
    const japanese = connection("ja");
    say(japanese, 7000);
    await page.waitForTimeout(200);
    assert.deepEqual(await sounds(), ["start 7000"]);
    await page.click("#swap");
    await app.status("Listening for Japanese");
    say(japanese, 7000);
    await page.waitForTimeout(200);
    assert.deepEqual(await sounds(), ["stop 7000"]);
    app.hear("en", "ja", "おはよう。", "Good morning.");
    say(connection("en"), 5000);
    await page.waitForTimeout(200);
    assert.deepEqual(await sounds(), ["start 5000"]);
    await page.click("#voice");
    assert.deepEqual(await sounds(), ["stop 5000"], "silent at once");
    await page.waitForTimeout(200);
    await page.click("#voice");
    say(connection("en"), 5000);
    await page.waitForTimeout(200);
    assert.deepEqual(await sounds(), ["start 5000"], "and heard at once");
    assert.deepEqual(app.errors, []);
  });

  test("speaks in a man's voice for a man and a woman's for a woman, between Japanese and English", async (t) => {
    const init = () => {
      navigator.mediaDevices.getUserMedia = async () => {
        const audio = new AudioContext();
        const out = audio.createMediaStreamDestination();
        const load = async (name) => audio.decodeAudioData(await (await fetch(`eval/clips/${name}.flac`)).arrayBuffer());
        const clips = { man: await load("ja-1530"), woman: await load("en-1562") };
        window.talk = (who) => {
          const source = new AudioBufferSourceNode(audio, { buffer: clips[who] });
          source.connect(out);
          source.start(0, 0, 4);
        };
        return out.stream;
      };
      window.played = new Set();
      window.spoken = 0; // samples that are not silence
      const start = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (...args) {
        if (this.buffer.sampleRate === 24000) {
          for (const value of this.buffer.getChannelData(0)) {
            window.played.add(Math.round(value * 32768));
            if (value) window.spoken++;
          }
        }
        return start.apply(this, args);
      };
    };
    const app = await open(t, { init });
    const { page } = app;
    await app.start();
    assert.deepEqual(app.passes, ["en"], "no more connections while the voice is off");
    await page.click("#voice");
    const VOICES = { en: 500, "en-Charon": 1000, "en-Kore": 2000 }; // how each one sounds here
    const names = Object.keys(VOICES);
    while (app.sockets.length < 3) await page.waitForTimeout(50);
    assert.deepEqual(app.passes.toSorted(), names.toSorted());
    for (const name of names) app.hear(name, "ja", "これは例です", "This is");
    let speaking = false;
    let missing = false; // the man's and the woman's voice say nothing
    const talking = setInterval(() => {
      for (const name of names) {
        const data = Buffer.from(new Int16Array(6000).fill(speaking && !(missing && name !== "en") ? VOICES[name] : 0).buffer).toString("base64");
        app.sockets.findLast(({ target }) => target === name)?.socket.send(JSON.stringify({ serverContent: { modelTurn: { parts: [{ inlineData: { data } }] } } }));
      }
    }, 250);
    t.after(() => clearInterval(talking));
    /** Google speaks for 1.5 s. Returns what was heard, without silence. */
    const heard = async () => {
      await page.evaluate(() => {
        window.played.clear();
        window.spoken = 0;
      });
      speaking = true;
      await page.waitForTimeout(1500);
      speaking = false;
      await page.waitForTimeout(1800);
      return page.evaluate(() => [...window.played].filter(Boolean));
    };
    /** Somebody talks for 4 s, and the translation starts just before the end. */
    const turn = async (who) => {
      await page.evaluate((name) => window.talk(name), who);
      await page.waitForTimeout(3500);
      return heard();
    };
    assert.deepEqual(await heard(), [VOICES.en], "nobody was heard yet");
    // Every new line must keep the connections of the voices on this speech.
    for (const [who, voice] of [["man", "en-Charon"], ["woman", "en-Kore"], ["man", "en-Charon"]]) {
      for (const name of names) app.hear(name, "ja", "これは例です", "This is");
      assert.deepEqual(await turn(who), [VOICES[voice]], who);
    }
    missing = true;
    assert.deepEqual(await turn("man"), [VOICES.en], "the voice of the text helps out while the others say nothing");
    assert.equal(await page.evaluate(() => window.spoken), 36000, "with the whole sentence, 1.5 s");
    missing = false;

    // Turned off and on while somebody talks: the other voices know only the end of that sentence.
    await page.click("#voice");
    await page.evaluate(() => window.talk("man"));
    await page.waitForTimeout(1500);
    await page.click("#voice");
    await page.waitForTimeout(3000);
    assert.deepEqual(await heard(), [VOICES.en], "the voice of the text says the whole sentence");
    for (const name of names) app.hear(name, "ja", "これは例です", "This is");
    assert.deepEqual(await turn("man"), [VOICES["en-Charon"]]);

    // Swapping the languages while the voice speaks.
    await page.evaluate(() => window.talk("man"));
    await page.waitForTimeout(3500);
    speaking = true;
    await page.waitForTimeout(1500);
    await page.click("#swap");
    await page.evaluate(() => window.played.clear());
    await page.waitForTimeout(2500); // Google goes on with the last words
    speaking = false;
    assert.deepEqual(await page.evaluate(() => [...window.played].filter(Boolean)), [], "no voice in the language from before");
    await page.click("#swap");
    await page.waitForTimeout(500);
    for (const name of names) app.hear(name, "ja", "これは例です", "This is");
    assert.deepEqual(await turn("man"), [VOICES["en-Charon"]]);

    app.sockets.findLast(({ target }) => target === "en-Kore").socket.close();
    await page.waitForTimeout(200);
    assert.deepEqual(await heard(), [VOICES.en], "the voice of the text helps out while one is missing, until the end of its sentence");

    await page.click("#voice");
    assert.deepEqual(await heard(), []);
    await page.selectOption("#direction", { label: "Japanese → Tagalog" });
    await page.click("#voice");
    await page.waitForTimeout(500);
    assert.equal(app.passes.at(-1), "fil", "other languages keep today's voice");
    await page.selectOption("#direction", { label: "Japanese → English" });
    await page.waitForTimeout(500);
    assert.deepEqual(app.passes.slice(-3).toSorted(), names.toSorted());
    const { length } = app.passes;
    await page.click("#twoWay");
    await page.waitForTimeout(500);
    assert.deepEqual(app.passes.slice(length), ["ja"], "Two-way keeps today's voice, and the connection it had");
    assert.deepEqual(app.errors, []);
  });

  test("reads a line with the feeling that was tapped, on trial", async (t) => {
    const init = () => {
      window.played = [];
      const start = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (...args) {
        if (this.buffer.sampleRate === 24000) window.played.push(Math.round(this.buffer.getChannelData(0)[0] * 32768));
        return start.apply(this, args);
      };
    };
    const normal = await open(t);
    await normal.page.click("#voice");
    assert.ok(await normal.page.locator("#feelings").isHidden(), "not in the app yet");

    const app = await open(t, { path: "?trial", init, check: ({ heard }) => ({ source: heard, translation: heard === "遅い。" ? "You're late!" : "All right." }) });
    const { page } = app;
    const tap = (name) => page.locator("#feelings").getByRole("button", { name }).click();
    const speak = (target, value) => {
      const data = Buffer.from(new Int16Array(2400).fill(value).buffer).toString("base64");
      app.sockets.findLast((item) => item.target === target).socket.send(JSON.stringify({ serverContent: { modelTurn: { parts: [{ inlineData: { data } }] } } }));
    };
    const over = (target) => app.sockets.findLast((item) => item.target === target).socket.send(JSON.stringify({ serverContent: { turnComplete: true } }));
    const played = () => page.evaluate(() => window.played.splice(0));
    assert.ok(await page.locator("#feelings").isHidden(), "the voice is off");
    await page.click("#voice");
    await app.start();
    assert.ok(!app.passes.some((name) => /-.*-/.test(name)), "calm needs no connection of its own");
    await tap("Angry");
    while (!app.sockets.some(({ target }) => target === "en-Kore-angry")) await page.waitForTimeout(50);
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-start.png` });

    app.hear("en", "ja", "遅い。", "Late.");
    await waitForRows(page, 1);
    speak("en", 500);
    await tap("Calm"); // the line that has begun stays angry
    await page.getByText("You're late!").waitFor();
    const reader = app.sockets.findLast(({ target }) => target === "en-Charon-angry");
    while (!reader.texts.length) await page.waitForTimeout(50);
    assert.deepEqual(reader.texts, ["«You're late!»"], "the checked words, once");
    speak("en-Charon-angry", 700);
    app.hear("en", "ja", "はい。", "Yes.");
    await waitForRows(page, 2);
    speak("en", 500);
    await page.waitForTimeout(300);
    assert.deepEqual(await played(), [700], "not the ordinary voice as well, and nothing in the middle of the line");
    speak("en-Charon-angry", 701);
    over("en-Charon-angry");
    await page.waitForTimeout(300);
    assert.deepEqual(await played(), [701, 500], "then the calm line in the ordinary voice");
    await page.getByText("All right.").waitFor();
    assert.equal(reader.texts.length, 1, "a calm line is not read again");

    // Stop, before the last line was checked.
    await tap("Sad");
    app.hear("en", "ja", "遅い。", "Late.");
    await waitForRows(page, 3);
    await page.click("#start");
    while (!app.sockets.findLast(({ target }) => target === "en-Charon-sad")?.texts.length) await page.waitForTimeout(50);

    const buttons = await page.locator("#feelings button").evaluateAll((all) => all.map((button) => button.getBoundingClientRect().height));
    assert.ok(buttons.length === 7 && buttons.every((height) => height >= 44), "big enough to tap");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "nothing sticks out at the side");
    await page.click("#twoWay");
    assert.ok(await page.locator("#feelings").isHidden(), "not for two people at once");
    await page.click("#twoWay");
    await page.selectOption("#direction", { label: "Japanese → Tagalog" });
    assert.ok(await page.locator("#feelings").isHidden(), "only tried between Japanese and English");
    assert.deepEqual(app.errors, []);
  });

  test("translates as before when voices cannot be told apart on this device", async (t) => {
    const app = await open(t, { check: ({ heard, live }) => ({ source: heard, translation: live }) });
    await app.page.route("**/voiceprint.onnx", (route) => route.abort());
    await app.start();
    app.hear("en", "ja", "おはよう。", "Morning.");
    await waitForRows(app.page, 1);
    await app.page.waitForTimeout(2200);
    assert.match((await app.rows())[0], /Morning\./);
    assert.deepEqual(app.errors, []);
  });

  test("listens within two seconds when the phone pauses the sound, at the start or later", async (t) => {
    // Like an iPhone, which stops the sound of the page at the moment the microphone opens.
    const init = () => {
      const Real = window.AudioContext;
      window.AudioContext = class extends Real {
        constructor(...options) {
          super(...options);
          window.sound = this;
        }
      };
      const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = async (wanted) => {
        const stream = await open(wanted);
        await window.sound.suspend();
        return stream;
      };
    };
    const app = await open(t, { init });
    const listensAgain = async (when) => {
      const before = app.sound();
      await app.page.waitForTimeout(2000);
      assert.ok(app.sound() > before + 4000, `${when}: ${app.sound() - before}`);
    };
    await app.start();
    await listensAgain("at the start");
    await app.page.evaluate(() => window.sound.suspend());
    await listensAgain("while listening");
    // Paused without telling the page.
    await app.page.evaluate(() => {
      window.sound.onstatechange = null;
      return window.sound.suspend();
    });
    await app.page.waitForTimeout(3000);
    await listensAgain("without any news");
    await app.page.click("#start");
    await app.page.waitForTimeout(300);
    assert.deepEqual(app.errors, []);
  });

  test("never removes a line, even when the second check hears nothing", async (t) => {
    const app = await open(t, { check: () => ({ source: "", translation: "" }) });
    await app.start();
    app.hear("en", "ja", "おはよう。", "Morning.");
    await waitForRows(app.page, 1);
    await app.page.waitForTimeout(2200);
    assert.match((await app.rows())[0], /Morning\./);
  });

  test("shows the microphone level, and says when it goes silent and comes back", async (t) => {
    const app = await open(t, {
      init: () => {
        navigator.mediaDevices.getUserMedia = async () => {
          const audio = new AudioContext();
          const tone = new OscillatorNode(audio);
          window.volume = new GainNode(audio, { gain: 0.5 });
          const out = audio.createMediaStreamDestination();
          tone.connect(window.volume).connect(out);
          tone.start();
          return out.stream;
        };
      },
    });
    await app.start();
    await app.page.waitForFunction(() => document.querySelector("#level").value > 0.3);
    await app.page.evaluate(() => (window.volume.gain.value = 0));
    await app.status("Not hearing anything");
    await app.page.evaluate(() => (window.volume.gain.value = 0.5));
    await app.status("Listening");
    assert.deepEqual(app.errors, []);
  });

  describe("microphone choice", () => {
    /** An iPhone with AirPods: names only after the first yes, and AirPods first. Each microphone has its own loudness. */
    const iPhone = () => {
      const loudness = { "AirPods Pro": 0.1, "iPhone Microphone": 0.8 };
      let allowed = false;
      let last;
      // Like a phone that keeps its microphone for as long as the page has its sound open.
      const Real = window.AudioContext;
      const page = [];
      window.AudioContext = class extends Real {
        constructor(...options) {
          super(...options);
          page.push(this);
        }
      };
      window.prefix = "a-";
      window.connected = ["AirPods Pro", "iPhone Microphone"];
      window.broken = [];
      window.opened = [];
      window.live = [];
      const media = navigator.mediaDevices;
      const id = (label) => window.prefix + label;
      media.enumerateDevices = async () =>
        window.connected.map((label) => ({ kind: "audioinput", label: allowed ? label : "", deviceId: allowed ? id(label) : "" }));
      media.getUserMedia = async ({ audio }) => {
        await new Promise((done) => setTimeout(done, 50));
        const { ideal, exact } = audio.deviceId ?? {};
        const asked = window.connected.find((label) => id(label) === (exact ?? ideal));
        if (exact && !asked) throw new DOMException("x", "OverconstrainedError");
        const label = asked ?? window.connected.find((name) => !window.broken.includes(name));
        if (!label) throw new DOMException("x", "NotFoundError");
        if (window.broken.includes(label)) throw new DOMException("x", "NotReadableError");
        allowed = true;
        window.opened.push(label);
        const context = new Real();
        const stuck = last && page.some(({ state }) => state === "running");
        last = stuck ? last : label;
        const tone = new OscillatorNode(context);
        const out = context.createMediaStreamDestination();
        tone.connect(new GainNode(context, { gain: loudness[last] })).connect(out);
        tone.start();
        const [track] = out.stream.getAudioTracks();
        const settings = { deviceId: id(label) };
        Object.defineProperty(track, "label", { value: label });
        track.getSettings = () => settings;
        window.live.push(track);
        return out.stream;
      };
      window.unplug = (label, quietly) => {
        window.connected = window.connected.filter((name) => name !== label);
        for (const track of window.live.filter((item) => item.label === label && item.readyState === "live")) {
          track.stop();
          if (!quietly) track.dispatchEvent(new Event("ended"));
        }
        media.dispatchEvent(new Event("devicechange"));
      };
      window.plugIn = (label) => {
        window.connected.unshift(label);
        media.dispatchEvent(new Event("devicechange"));
      };
    };
    const hears = (page, label) =>
      page.waitForFunction((want) => {
        const live = window.live.filter((track) => track.readyState === "live").map((track) => track.label);
        const loud = document.querySelector("#level").value > 0.6;
        return live.length === 1 && live[0] === want && loud === (want === "iPhone Microphone");
      }, label);
    const options = (page) => page.locator("#mic option").allTextContents();
    const pick = async (page, label) => {
      await page.click("#micButton");
      await page.selectOption("#mic", { label });
      await page.click("#micClose");
    };
    const remember = () => localStorage.setItem("translator-mic", JSON.stringify({ id: "a-iPhone Microphone", label: "iPhone Microphone" }));

    test("starts on Automatic, changes while listening, and remembers the choice", async (t) => {
      const app = await open(t, { init: iPhone });
      const { page } = app;
      await page.click("#micButton");
      assert.deepEqual(await options(page), ["Automatic"]);
      await page.getByText("Press Start once").waitFor();
      await page.click("#micClose");
      await app.start();
      await hears(page, "AirPods Pro");

      await page.click("#micButton");
      await page.getByText("Listening now with: AirPods Pro").waitFor();
      assert.deepEqual(await options(page), ["Automatic", "AirPods Pro", "iPhone Microphone"]);
      await page.selectOption("#mic", { label: "iPhone Microphone" });
      await page.getByText("Listening now with: iPhone Microphone").waitFor();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      await page.click("#micClose");
      await hears(page, "iPhone Microphone");
      const before = app.sound();
      await page.waitForTimeout(500);
      assert.ok(app.sound() > before, "the new microphone reaches the live model");
      assert.equal(app.passes.length, 1, "the connection stays open");
      app.hear("en", "ja", "聞こえますか？", "Can you hear me?");
      await waitForRows(page, 1);

      await page.reload();
      await app.start();
      await hears(page, "iPhone Microphone");
      // The browser now gives the same microphones new ids.
      await page.click("#start");
      await page.evaluate(() => (window.prefix = "b-"));
      await app.start();
      await hears(page, "iPhone Microphone");
      assert.equal(await page.textContent("#status"), "Listening for Japanese…");
      await pick(page, "Automatic");
      await hears(page, "AirPods Pro");
      assert.equal(await page.evaluate(() => localStorage.getItem("translator-mic")), null);
      await page.click("#start");
      assert.equal(await page.evaluate(() => window.live.some((track) => track.readyState === "live")), false, "nothing keeps listening after Stop");
      assert.deepEqual(app.errors, []);
    });

    for (const quietly of [false, true]) {
      test(`goes on when the chosen microphone is taken away${quietly ? " without a word" : ""}, says so, and returns to it`, async (t) => {
        const app = await open(t, { init: iPhone });
        const { page } = app;
        await app.start();
        await pick(page, "AirPods Pro");
        await page.evaluate((quiet) => window.unplug("AirPods Pro", quiet), quietly);
        await app.status("AirPods Pro is not connected. Listening with iPhone Microphone.");
        await hears(page, "iPhone Microphone");
        await page.click("#micButton");
        assert.deepEqual(await options(page), ["Automatic", "iPhone Microphone", "AirPods Pro (not connected)"]);
        await page.click("#micClose");
        await page.evaluate(() => window.plugIn("AirPods Pro"));
        await app.status("Listening for Japanese");
        await hears(page, "AirPods Pro");
        assert.deepEqual(app.errors, []);
      });
    }

    test("goes on with Automatic when headphones are taken out, and stops clearly without any microphone", async (t) => {
      const app = await open(t, { init: iPhone });
      const { page } = app;
      await app.start();
      await page.evaluate(() => window.unplug("AirPods Pro"));
      await hears(page, "iPhone Microphone");
      await page.evaluate(() => window.unplug("iPhone Microphone"));
      await app.status("The microphone was disconnected.");
      assert.equal(await page.textContent("#start"), "Start");
      assert.deepEqual(app.errors, []);
    });

    test("uses another microphone when the chosen one is busy, without trying for ever", async (t) => {
      const app = await open(t, { init: `(${iPhone})(); (${remember})(); window.broken = ["iPhone Microphone"];` });
      const { page } = app;
      await page.click("#start");
      await app.status("iPhone Microphone cannot be used. Listening with AirPods Pro.");
      const opened = await page.evaluate(() => window.opened.length);
      await page.evaluate(() => navigator.mediaDevices.dispatchEvent(new Event("devicechange")));
      await page.waitForTimeout(500);
      assert.equal(await page.evaluate(() => window.opened.length), opened);
      assert.deepEqual(app.errors, []);
    });

    test("uses the latest of two quick choices", async (t) => {
      const app = await open(t, { init: iPhone });
      const { page } = app;
      await app.start();
      await page.click("#micButton");
      await page.locator("#mic option").nth(2).waitFor({ state: "attached" });
      await page.evaluate(() => {
        const menu = document.getElementById("mic");
        for (const choice of [1, 2]) {
          menu.selectedIndex = choice;
          menu.dispatchEvent(new Event("change"));
        }
      });
      await page.waitForTimeout(500);
      await hears(page, "iPhone Microphone");
      assert.deepEqual(app.errors, []);
    });

    test("uses a choice made between Stop and Start without opening the page again", async (t) => {
      const app = await open(t, { init: iPhone });
      const { page } = app;
      await app.start();
      await hears(page, "AirPods Pro");
      await page.click("#start");
      await pick(page, "iPhone Microphone");
      await app.start();
      await hears(page, "iPhone Microphone");
      assert.deepEqual(app.errors, []);
    });

    /** Chrome on Android: fixed names, and one device for microphone and sound unless all processing is off. */
    const android = () => {
      window.connected = ["Speakerphone", "Headset earpiece", "Bluetooth headset"];
      window.asked = [];
      const media = navigator.mediaDevices;
      media.enumerateDevices = async () =>
        ["Default", ...window.connected].map((label) => ({ kind: "audioinput", label, deviceId: label === "Default" ? "default" : `id ${label}` }));
      media.getUserMedia = async ({ audio }) => {
        const { deviceId, echoCancellation, autoGainControl } = audio;
        const id = deviceId?.exact ?? deviceId?.ideal ?? "default";
        const processing = [echoCancellation, autoGainControl];
        if (audio.noiseSuppression !== false) throw new Error("the noise filter must stay off");
        window.asked.push(`${id.replace("id ", "")}: ${new Set(processing).size > 1 ? "mixed" : processing[0] ? "call" : "plain"}`);
        const context = new AudioContext();
        const tone = new OscillatorNode(context);
        const out = context.createMediaStreamDestination();
        tone.connect(out);
        tone.start();
        const [track] = out.stream.getAudioTracks();
        Object.defineProperty(track, "label", { value: id.replace("id ", "") });
        track.getSettings = () => ({ deviceId: id });
        return out.stream;
      };
      window.connect = (...names) => {
        window.connected = ["Speakerphone", "Headset earpiece", ...names];
        media.dispatchEvent(new Event("devicechange"));
      };
    };
    const asked = (page, list) => page.waitForFunction((want) => window.asked.join() === want, list.join());

    test("on Android, leaves the sound in a Bluetooth headset while the phone listens", async (t) => {
      const app = await open(t, { init: android });
      const { page } = app;
      const steps = ["default: call"];
      const next = (step) => asked(page, (steps.push(step), steps));
      await app.start();
      await asked(page, steps);
      await page.click("#micButton");
      await page.locator("#mic option").nth(2).waitFor({ state: "attached" });
      assert.deepEqual(await options(page), ["Automatic", "Phone microphone", "Bluetooth headset"]);
      await page.selectOption("#mic", { label: "Phone microphone" });
      await page.getByText("Listening now with: Phone microphone").waitFor();
      await page.click("#micClose");
      await next("Speakerphone: plain");

      await page.evaluate(() => window.connect()); // headset off: the phone plays the sound, so it needs echo control
      await next("Speakerphone: call");
      await page.evaluate(() => window.connect("Bluetooth headset"));
      await next("Speakerphone: plain");
      await page.evaluate(() => window.connect("Bluetooth headset", "Wired headset"));
      await next("Speakerphone: call");
      await page.evaluate(() => window.connect("Bluetooth headset"));
      await next("Speakerphone: plain");
      await pick(page, "Bluetooth headset");
      await next("Bluetooth headset: call");
      await page.evaluate(() => window.connect());
      await app.status("Bluetooth headset is not connected.");
      const heard = app.sound();
      await page.waitForTimeout(500);
      assert.ok(app.sound() > heard, "still listening");
      assert.deepEqual(app.errors, []);
    });

    test("on Android, remembers the phone's microphone and opens it only once", async (t) => {
      const app = await open(t, { init: android });
      const { page } = app;
      await pick(page, "Phone microphone"); // Chrome already knows the names here
      await page.reload();
      await app.start();
      await asked(page, ["Speakerphone: plain"]);
      assert.equal(await page.textContent("#status"), "Listening for Japanese…");
      assert.deepEqual(app.errors, []);
    });

    test("opens the chosen one of Chromium's own microphones", async (t) => {
      const app = await open(t);
      const { page } = app;
      await app.start();
      await page.click("#micButton");
      await page.locator("#mic option").nth(1).waitFor({ state: "attached" });
      const names = await options(page);
      assert.ok(names.length > 2 && !names.some((name) => name.includes("Default")), names.join());
      await page.selectOption("#mic", { label: names.at(-1) });
      await page.getByText(`Listening now with: ${names.at(-1)}`).waitFor();
      assert.equal(await page.textContent("#status"), "Listening for Japanese…");
      assert.deepEqual(app.errors, []);
    });
  });

  test("keeps the live text when the second check fails", async (t) => {
    const app = await open(t, { check: () => ({ error: "over the limit" }) });
    await app.start();
    app.hear("en", "ja", "おはよう。", "Morning.");
    await waitForRows(app.page, 1);
    await app.page.getByText("Not checked").waitFor();
    assert.match((await app.rows())[0], /Morning\./);
  });

  test("shows speech in a language nobody chose as not sure, never as text, and recovers what was English", async (t) => {
    const asked = [];
    let result = { source: "", translation: "" };
    const app = await open(t, { check: (body) => (asked.push(body), result) });
    const { page } = app;
    await page.click("#swap");
    await app.start();
    app.hear("ja", "vi", "Tôi không đói, cảm ơn anh.", "お腹は空いていません。");
    await app.status("did not sound like English or Japanese");
    await page.getByText("Not sure").waitFor();
    assert.match(await page.locator(".row").innerText(), /^…\s+Not sure\s+Say it again$/);
    assert.deepEqual([asked[0].foreign, asked[0].live], [true, ""]);

    result = { source: "I can't go.", translation: "行けません。" };
    app.hear("ja", "vi", "Ai cần gâu, đi.", "誰が必要ですか。");
    await page.getByText("行けません。").waitFor();
    assert.equal(asked[1].context, "", "the nonsense is not used for later lines");
    assert.equal(await page.getByText("Not sure").count(), 2);

    app.hear("ja", "en", "I will come tomorrow.", "明日来ます。");
    await waitForRows(page, 3);
    assert.match((await app.rows())[2], /I will come tomorrow\./);
    assert.deepEqual(app.errors, []);
  });

  test("the Bisaya test records a sentence, shows the answer and copies the marks", async (t) => {
    const asked = [];
    const app = await open(t, {
      path: "eval/bisaya.html",
      check: (body) => (asked.push(body), { source: "Wala pa ko gigutom.", translation: "Not hungry yet." }),
      init: () => (navigator.clipboard.writeText = async (text) => (window.copied = text)),
    });
    const { page } = app;
    const say = async (name) => {
      await page.getByRole("button", { name }).first().click();
      await page.getByRole("button", { name: "Stop", exact: true }).click({ delay: 700 });
    };
    await say("Say it in Bisaya");
    await page.locator(".answer").getByText("Not hungry yet.").waitFor();
    assert.deepEqual(asked.map(({ from, target }) => [from, target]), [["ceb", "en"]]);
    assert.ok(asked[0].audio.length > 2000);
    await page.locator(".answer").nth(0).getByText("Right").click();
    await say("Say it in English");
    await page.locator(".answer").nth(1).waitFor();
    assert.deepEqual([asked[1].from, asked[1].target], ["en", "ceb"]);
    await page.click("#copy");
    await page.getByText("Copied.").waitFor();
    assert.match(await page.evaluate(() => window.copied), /1 Bisaya: Right[^]*Not hungry yet\.[^]*1 English: not marked/);
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
    assert.deepEqual(app.errors, []);
  });

  test("the feelings test reads the line with the tapped feeling and without it, and measures recordings", async (t) => {
    const signedOut = await open(t, { signedIn: false, path: "eval/feelings.html" });
    await signedOut.page.getByText("Sign in first").waitFor();

    const asked = [];
    const app = await open(t, {
      path: "eval/feelings.html",
      check: (body) => (asked.push(body), { source: "もういい。", translation: "That's enough!", model: "m", ...(body.feelings && { feeling: "angry" }) }),
    });
    const { page } = app;
    // This Google reads every line with half a second of sound.
    const data = Buffer.from(new Int16Array(12000).fill(900).buffer).toString("base64");
    const lines = [];
    await page.routeWebSocket(/generativelanguage/, (socket) => {
      socket.onMessage((text) => {
        const { setup, realtimeInput } = JSON.parse(text);
        if (setup) return socket.send(JSON.stringify({ setupComplete: {} }));
        lines.push(realtimeInput.text);
        socket.send(JSON.stringify({ serverContent: { modelTurn: { parts: [{ inlineData: { data } }] } } }));
        socket.send(JSON.stringify({ serverContent: { turnComplete: true } }));
      });
    });
    const feeling = (name) => page.locator("#feelings").getByRole("button", { name });
    assert.equal(await feeling("calm").getAttribute("aria-pressed"), "true");
    await feeling("angry").click();
    assert.deepEqual([await feeling("calm").getAttribute("aria-pressed"), await feeling("angry").getAttribute("aria-pressed")], ["false", "true"]);
    await page.click("#ja");
    const stop = page.getByRole("button", { name: "Stop", exact: true });
    await stop.waitFor();
    assert.ok(await feeling("happy").isDisabled(), "no change in the middle of a line");
    await stop.click({ delay: 700 });
    await page.getByRole("button", { name: "Without the feeling" }).waitFor();
    assert.equal(await page.locator(".answer .feeling").innerText(), "angry");
    assert.match(await page.locator(".answer").innerText(), /That's enough![^]*voice after/);
    assert.deepEqual([asked[0].from, asked[0].target, asked[0].feelings], ["ja", "en", undefined]);
    assert.ok(asked[0].audio.length > 2000);
    assert.deepEqual(lines, ["«That's enough!»", "«That's enough!»"]);
    assert.deepEqual(app.passes, ["en-Charon-angry", "en-Charon-calm"]);
    await feeling("calm").click();
    await page.click("#en");
    await stop.click({ delay: 700 });
    await page.getByRole("button", { name: "▶ Again", exact: true }).waitFor();
    assert.equal(await page.locator(".answer .feeling").first().innerText(), "calm");
    assert.deepEqual(app.passes.splice(2), ["ja-Charon-calm"], "a calm line needs one connection");
    app.passes.length = 0;
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT, fullPage: true });

    await page.click("#samples");
    await page.getByText("Finished.").waitFor();
    assert.equal(await page.locator("#sounds button").count(), 28);
    assert.equal(new Set(app.passes).size, 28, "one connection for each language, voice and feeling");

    // Two clips are enough to see that the page and its worker agree.
    const clips = [{ name: "feel-ja-f1-anger", lang: "ja", feeling: "angry", said: "もういい。" }, { name: "feel-en-1001-neu", lang: "en", feeling: "calm", said: "That is exactly what happened." }];
    await page.context().route("**/clips/feelings.json", (route) => route.fulfill({ json: clips }));
    await page.click("#labels");
    await page.getByText("Finished.").waitFor({ timeout: 40000 });
    const report = await page.textContent("#report");
    assert.match(report, /ja: with feeling 1 of 1 right/);
    assert.match(report, /en: [^]*Calm: 1 of 1 with a label/);
    assert.match(report, /Delay of the check, middle of 1/);
    assert.deepEqual(app.errors, []);
  });

  test("translates Bisaya: its own words live, the translation from the second check, and a voice that reads the line once", async (t) => {
    const app = await open(t, {
      path: "?trial",
      check: ({ from, heard, quick }) => (quick ? { translation: from === "ceb" ? "First try." : "Una." } : heard === "Hahaha." ? { source: "(笑)", translation: "(笑)" } : from === "ceb" ? { source: heard, translation: "I'm not hungry yet." } : { source: heard, translation: "Moadto ko ugma." }),
      init: () => {
        localStorage.setItem("translator-direction", "ceb-en");
        navigator.clipboard.writeText = async (text) => (window.copied = text);
      },
    });
    const { page } = app;
    assert.match(await chosen(page), /Bisaya.*English/);
    await app.start();
    const say = (field, text, languageCode) => app.sockets.findLast(({ target }) => !target.endsWith("-reader")).socket.send(JSON.stringify({ serverContent: { [field]: { text, languageCode } } }));
    say("interimInputTranscription", "Wala pa", "ceb");
    await page.getByText("Wala pa", { exact: true }).waitFor();
    say("inputTranscription", "Wala pa ko gigutom.", "ceb");
    await page.getByText("First try.").waitFor();
    await page.getByText("I'm not hungry yet.").waitFor();
    assert.match((await app.rows())[0], /^Wala pa ko gigutom\.\s+I'm not hungry yet\.$/);
    await page.click("#voice");
    await page.waitForTimeout(300);
    const reader = app.sockets.findLast(({ target }) => target === "en-reader");
    say("inputTranscription", "Salamat.", "ceb");
    await waitForRows(page, 2);
    await page.waitForTimeout(1200);
    assert.deepEqual(reader.texts, ["«First try.»"], "read once, and not again when the check changes it");
    say("interimInputTranscription", "Kapoy na ko. Mouli", "ceb");
    await page.getByText("First try. …").waitFor(); // the sentence that is over, while the next one is spoken
    say("inputTranscription", "Hahaha.", "ceb");
    await page.getByText("(laughs)").waitFor();
    await page.getByText("(nikatawa)").waitFor();
    assert.equal(reader.texts.length, 1, "a laugh is not read aloud");
    await page.click("#voice");
    await page.click("#swap");
    await app.status("Listening for English");
    say("inputTranscription", "I will go tomorrow.", "en");
    await page.getByText("Moadto ko ugma.").waitFor();
    await page.click("#report");
    await app.status("Report copied");
    assert.match(await page.evaluate(() => window.copied), /^Voice off[^]*1\. ceb to en\n[^]*first +First try\.[^]*final +I'm not hungry yet\.[^]*4\. en to ceb/);
    assert.deepEqual(app.errors, []);
  });

  test("does not mark a checked line, and asks an English speaker in English", async (t) => {
    let guess = false;
    const app = await open(t, { check: ({ heard, live }) => ({ source: heard, translation: guess ? `[[${live}]]` : live }) });
    const { page } = app;
    await page.click("#swap");
    await app.start();
    app.hear("ja", "en", "Good morning.", "おはよう。");
    await waitForRows(page, 1);
    await page.waitForTimeout(2200);
    assert.equal(await page.locator(".doubt").count(), 0);
    guess = true;
    app.hear("ja", "en", "Fifteen or fifty?", "15ですか？");
    await page.getByText("Not sure").waitFor();
    await page.getByText("Say it again").click();
    assert.equal(await page.textContent("#againText"), "Could you say that again, please?");
    assert.deepEqual(app.errors, []);
  });

  test("marks lines spoken next to loud machines, and asks to hold the microphone closer", async (t) => {
    const init = () => {
      navigator.mediaDevices.getUserMedia = async () => {
        const audio = new AudioContext();
        const out = audio.createMediaStreamDestination();
        const buffer = await audio.decodeAudioData(await (await fetch("eval/clips/loud-05-off.flac")).arrayBuffer());
        const source = new AudioBufferSourceNode(audio, { buffer, loop: true });
        source.connect(out);
        source.start();
        return out.stream;
      };
    };
    const app = await open(t, { init, check: ({ heard, live }) => ({ source: heard, translation: live }) });
    const { page } = app;
    await app.start();
    app.hear("en", "ja", "発音は簡単です。", "Pronunciation is easy.");
    await waitForRows(page, 1);
    await page.waitForTimeout(12000); // it needs 10 s of sound to judge
    assert.equal(await page.locator(".doubt").count(), 0, "too early to judge the first line");
    app.hear("en", "ja", "この板厚は1.6ミリです。", "This sheet is 1.6 mm thick.");
    await page.getByText("Loud here, may be wrong").waitFor();
    await page.getByText("It is loud here. Hold the microphone close").waitFor();
    assert.equal(await page.locator(".unsure").count(), 1);
    assert.deepEqual(app.errors, []);
  });

  test("tells when a new version is ready, even when the browser opened an old copy", async (t) => {
    let style = "body { color: red }";
    const server = createServer(async ({ url }, response) => {
      const path = url === "/" ? "/index.html" : url;
      const file = path === "/style.css" ? style : await readFile(new URL(`.${path}`, ROOT)).catch(() => "");
      response.writeHead(200, { "Content-Type": TYPES[extname(path)], "Cache-Control": "max-age=600" }).end(file);
    });
    await new Promise((done) => server.listen(0, "127.0.0.1", done));
    const context = await browser.newContext();
    t.after(async () => {
      await context.close();
      server.close();
    });
    const page = await context.newPage();
    const color = () => page.evaluate(() => getComputedStyle(document.body).color);
    const url = `http://127.0.0.1:${server.address().port}/`;
    await page.goto(url);
    await page.waitForTimeout(500);
    assert.equal(await page.locator("#update").getAttribute("hidden"), "");

    style = "body { color: blue }";
    await page.goto("about:blank");
    await page.goto(url);
    assert.equal(await color(), "rgb(255, 0, 0)", "the browser opened its old copy");
    await page.click("#refresh");
    await page.waitForFunction(() => getComputedStyle(document.body).color === "rgb(0, 0, 255)");
    await page.waitForTimeout(500);
    assert.equal(await page.locator("#update").getAttribute("hidden"), "");
  });

  test("starts with Japanese to English, switches while listening and remembers it", async (t) => {
    const app = await open(t);
    const { page } = app;
    assert.equal(await chosen(page), "Japanese → English");
    await app.start();
    assert.deepEqual(app.passes, ["en"]);
    app.hear("en", "en", "Hello there.", "Hello there.");
    await page.waitForTimeout(300);
    assert.equal(await page.locator(".row").count(), 0, "the other language is ignored");
    await app.status("Hearing English. Change the direction");
    await page.click("#twoWay");
    await app.status("Listening");
    assert.deepEqual(app.passes.slice(1), ["ja"], "the first direction keeps its connection");
    await page.reload();
    assert.equal(await chosen(page), "Japanese ↔ English");
    assert.deepEqual(app.errors, []);
  });

  test("translates Indonesian and English, one row per sentence, also with both directions on", async (t) => {
    const app = await open(t, { check: ({ heard, live }) => ({ source: heard, translation: `[[${live}]]` }) });
    const { page } = app;
    await page.selectOption("#direction", "id-en");
    await app.start();
    await app.status("Listening for Indonesian");
    app.hear("en", "en", "The drawing is not ready.", "The drawing is not ready.");
    await app.status("Hearing English. Change the direction");
    assert.equal(await page.locator(".row").count(), 0, "English is ignored");

    await page.click("#twoWay");
    await app.status("Listening…");
    for (const [target, translation] of [["en", "The file has not been sent."], ["id", ""]]) {
      app.hear(target, "en", "File-nya belum dikirim.", translation);
    }
    await waitForRows(page, 1);
    assert.equal(await page.locator(".source").getAttribute("lang"), "id");
    await page.getByRole("button", { name: "Say it again" }).click({ timeout: 10000 });
    assert.equal(await page.textContent("#againText"), "Maaf, bisa tolong diulang sekali lagi?");
    assert.deepEqual(app.errors, []);
  });

  test("translates Korean and English, in one direction, both directions and face to face", async (t) => {
    const checks = [];
    const check = (body) => (checks.push(body), { source: body.heard, translation: `[[${body.live}]]` });
    const app = await open(t, { check, touch: true });
    const { page } = app;
    await page.selectOption("#direction", "ko-en");
    await app.start();
    await app.status("Listening for Korean");
    app.hear("en", "ko", "PDF 파일은 아직 안 보냈어요. (笑)", "I haven't sent the PDF file yet. (笑)");
    await page.locator(".row .doubt button").waitFor();
    assert.deepEqual([checks[0].from, checks[0].target], ["ko", "en"]);
    assert.equal(await page.locator(".source").getAttribute("lang"), "ko");
    assert.match(await page.textContent(".source"), /\(웃음\)/);
    await page.getByRole("button", { name: "Say it again" }).click();
    assert.equal(await page.textContent("#againText"), "죄송하지만 다시 한번 말씀해 주시겠어요?");
    assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById("againText")).wordBreak), "keep-all");
    await page.click("#againBox button");

    await page.click("#twoWay");
    await app.status("Listening…");
    for (const id of ["nearHint", "farHint"]) assert.ok(await page.isVisible(`#${id}`), id);
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-hint.png` });
    app.hear("ko", "en", "Is the drawing finished already, or do we have to wait until tomorrow?", "도면은 벌써 다 됐나요, 아니면 내일까지 기다려야 하나요?");
    app.hear("en", "ko", "내일까지 기다려 주세요.", "Please wait until tomorrow.");
    await page.locator("#far .row:not(.own) .doubt button").waitFor();
    await page.locator("#log .row:not(.own) .doubt button:visible").first().waitFor();
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector("#far .row:not(.own) .translation")).wordBreak), "keep-all");
    assert.equal(await page.textContent("#far .row:not(.own) .doubt span"), "확실하지 않아요");
    for (const half of ["#far", "#log"]) assert.ok(await page.locator(half).evaluate((box) => box.scrollWidth <= box.clientWidth), `${half} fits`);
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-talk.png` });
    assert.deepEqual(app.errors, []);
  });

  test("translates Tagalog, alone and in both directions, and asks a Tagalog speaker in Tagalog", async (t) => {
    const checks = [];
    const check = (body) => (checks.push(body), { source: body.heard, translation: `[[${body.live}]]` });
    const app = await open(t, { check });
    const { page } = app;
    await page.selectOption("#direction", { label: "Japanese → Tagalog" });
    await page.click("#swap");
    assert.equal(await chosen(page), "Tagalog → Japanese");
    const wide = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    assert.equal(wide, false, "nothing is cut off at the side");
    await app.start();
    await app.status("Listening for Tagalog");
    assert.deepEqual(app.passes, ["ja"]);
    app.hear("ja", "en", "Na-check mo na ba yung drawing?", "図面はもう確認しましたか？"); // Google may call it English
    await page.getByText("Say it again").click();
    assert.equal(await page.textContent("#againText"), "Puwede po bang pakiulit?");
    await page.click("#againClose");
    assert.deepEqual([checks[0].from, checks[0].target], ["fil", "ja"]);
    assert.equal(await page.getAttribute(".row .source", "lang"), "fil");
    app.hear("ja", "ja", "はい。", "はい。");
    await app.status("Hearing Japanese. Change the direction");

    await page.click("#twoWay");
    await app.status("Listening…");
    assert.deepEqual(app.passes.slice(1), ["fil"]);
    app.hear("fil", "ja", "はい、しました。", "Opo, na-check ko na.");
    app.hear("ja", "ja", "はい、しました。", "はい、しました。");
    await waitForRows(page, 2);
    assert.match((await app.rows())[1], /Opo, na-check ko na\./);
    assert.deepEqual(app.errors, []);
  });

  test("translates Tagalog and English, in one direction, both directions and face to face", async (t) => {
    const checks = [];
    const check = (body) => (checks.push(body), { source: body.heard, translation: `[[${body.live}]]` });
    const app = await open(t, { check, touch: true });
    const { page } = app;
    await page.selectOption("#direction", "fil-en");
    await app.start();
    await app.status("Listening for Tagalog");
    assert.deepEqual(app.passes, ["en"]);
    app.hear("en", "en", "Can you send yung file kasi kailangan ko na. (笑)", "Can you send the file? I need it now. (笑)"); // Google may call it English
    await page.locator(".row .doubt button").waitFor();
    assert.deepEqual([checks[0].from, checks[0].target], ["fil", "en"]);
    assert.equal(await page.locator(".source").getAttribute("lang"), "fil");
    assert.match(await page.textContent(".source"), /\(tumatawa\)/);
    await page.getByRole("button", { name: "Say it again" }).click();
    assert.equal(await page.textContent("#againText"), "Puwede po bang pakiulit?");
    await page.click("#againBox button");

    await page.click("#twoWay");
    await app.status("Listening…");
    app.hear("fil", "en", "Is the drawing finished already?", "Tapos na ba yung drawing?");
    app.hear("en", "fil", "Hindi pa po, bukas pa.", "Not yet, tomorrow.");
    await page.locator("#far .row:not(.own) .doubt button").waitFor();
    await page.locator("#log .row:not(.own) .doubt button:visible").first().waitFor();
    assert.equal(await page.textContent("#far .row:not(.own) .doubt span"), "Hindi sigurado");
    assert.deepEqual(app.errors, []);
  });

  describe("face to face", () => {
    const echo = ({ heard, live }) => ({ source: heard, translation: live });
    const open2 = (t, options) => open(t, { touch: true, check: echo, ...options });
    const lines = (page, half) => page.locator(`${half} .translation`).allInnerTexts();
    /** What can be read on one half. */
    const seen = (page, half) => page.locator(`${half} .row p:visible`).allInnerTexts();

    test("opens from Two-way on phones only, held upright or sideways", async (t) => {
      const { page } = await open2(t);
      const inView = () => page.locator("#app.face").count();
      for (const size of [SCREENS.phone, { width: 667, height: 375 }]) {
        await page.setViewportSize(size);
        assert.equal(await page.isVisible("#face"), false, "one button is enough");
        await page.click("#twoWay");
        assert.equal(await inView(), 1);
        await page.click("#face");
        assert.equal(await inView(), 0);
        assert.equal(await page.getAttribute("#twoWay", "aria-checked"), "true", "Two-way goes on in the normal view");
        assert.equal(await page.textContent("#face"), "Face to face", "and there is a way back");
        await page.click("#twoWay");
        assert.equal(await inView(), 0);
      }
      await page.setViewportSize({ width: 820, height: 1180 }); // a tablet
      await page.click("#twoWay");
      assert.equal(await inView(), 0);
      for (const screen of ["desktop", "phone"]) {
        const { page } = await open(t, { screen }); // with a mouse, also in a small window
        await page.click("#twoWay");
        assert.equal(await page.isVisible("#face"), false, screen);
        assert.equal(await page.locator("#app.face").count(), 0, screen);
      }
    });

    test("gives each person their own half, and everything is back in the normal view", async (t) => {
      const app = await open2(t);
      const { page } = app;
      await app.start();
      await page.click("#voice");
      app.hear("en", "ja", "これは前の話です。", "This was before.");
      await waitForRows(page, 1);
      await page.waitForTimeout(2200);

      await page.click("#twoWay");
      await app.status("Listening…");
      assert.deepEqual(app.passes.slice(3), ["ja"], "listens for both languages");
      assert.equal(await page.textContent("#voice"), "Voice on");
      assert.equal(await page.locator(".row").count(), 0, "the other person does not see earlier lines");
      assert.ok(await page.isVisible("#farHint"));
      assert.equal(await page.getAttribute("#farHint", "lang"), "ja");
      assert.equal(await page.getAttribute("#nearHint", "lang"), "en");

      const say = async (target, lang, source, translation, count) => {
        for (const each of ["en", "ja"]) app.hear(each, lang, source, each === target ? translation : source);
        await waitForRows(page, count * 2); // once on each half
        await page.waitForTimeout(2200);
      };
      await say("en", "ja", "図面はもうできましたか？", "Is the drawing ready yet?", 1);
      await say("ja", "en", "Yes, I finished it this morning.", "はい、今朝できました。", 2);
      assert.deepEqual(await seen(page, "#log"), ["Is the drawing ready yet?", "Yes, I finished it this morning."]);
      assert.deepEqual(await seen(page, "#far"), ["図面はもうできましたか？", "はい、今朝できました。"]);
      assert.equal(await page.isVisible("#farHint"), false);

      for (const [width, height] of [[375, 667], [320, 568], [667, 375]]) {
        await page.setViewportSize({ width, height });
        const seen = await page.evaluate(() => {
          const box = (selector) => document.querySelector(selector).getBoundingClientRect();
          const [far, bar, near] = ["#far", "footer", "#log"].map(box);
          return {
            order: far.top === 0 && far.bottom <= bar.top && bar.bottom <= near.top && near.bottom === innerHeight,
            equal: Math.abs(far.height - near.height) < 1 && near.height > innerHeight * 0.42,
            turned: getComputedStyle(document.getElementById("far")).rotate,
            size: ["#far", "#log"].map((half) => parseFloat(getComputedStyle(document.querySelector(`${half} .row:not(.own) .translation`)).fontSize)),
            covered: ["face", "voice", "start"].filter((id) => {
              const { x, y, width, height } = document.getElementById(id).getBoundingClientRect();
              return height < 44 || document.elementFromPoint(x + width / 2, y + height / 2)?.id !== id;
            }),
            cut: ["face", "voice", "start"].filter((id) => document.getElementById(id).scrollWidth > document.getElementById(id).clientWidth),
            wide: document.documentElement.scrollWidth > innerWidth,
          };
        });
        const good = { order: true, equal: true, turned: "180deg", size: [32, 32], covered: [], cut: [], wide: false };
        assert.deepEqual(seen, good, `${width} x ${height}`);
      }
      await page.setViewportSize(SCREENS.phone);

      await page.click("#face");
      await page.click("#twoWay");
      await app.status("Listening for Japanese");
      assert.equal(await page.textContent("#voice"), "Voice on");
      assert.equal(await chosen(page), "Japanese → English");
      assert.deepEqual(await lines(page, "#log"), ["This was before.", "Is the drawing ready yet?", "はい、今朝できました。"]);
      assert.ok(await page.isVisible(".source >> nth=0"));
      await page.waitForTimeout(300);
      assert.deepEqual(app.passes.slice(4).sort(), ["en-Charon", "en-Kore"], "both voices again, and the text went on");
      assert.deepEqual(app.errors, []);
    });

    test("from English to Japanese, shows English on the near half and Japanese on the far one, whoever speaks", async (t) => {
      const app = await open2(t);
      const { page } = app;
      await page.click("#swap");
      assert.equal(await chosen(page), "English → Japanese");
      await page.click("#twoWay");
      await app.start();
      app.hear("ja", "en", "Where is the drawing?", "図面はどこですか？");
      await waitForRows(page, 2);
      assert.deepEqual([await seen(page, "#log"), await seen(page, "#far")], [["Where is the drawing?"], ["図面はどこですか？"]]);
      app.hear("en", "ja", "机の上です。", "It is on the desk.");
      await waitForRows(page, 4);
      assert.deepEqual(await seen(page, "#log"), ["Where is the drawing?", "It is on the desk."]);
      assert.deepEqual(await seen(page, "#far"), ["図面はどこですか？", "机の上です。"]);
      assert.deepEqual(app.errors, []);
    });

    test("goes back and forth in the middle of a talk without losing words, lines or the connection", async (t) => {
      const app = await open2(t);
      const { page } = app;
      await app.start();
      app.hear("en", "ja", "社内の話です。", "This is internal.");
      await waitForRows(page, 1);
      await page.click("#twoWay"); // the line is not finished yet
      await app.status("Listening…");
      assert.equal(await page.locator(".row").count(), 0);
      app.hear("en", "ja", "こんにちは。", "Hello.");
      await waitForRows(page, 2);
      assert.deepEqual(await seen(page, "#log"), ["Hello."]);

      for (let i = 0; i < 2; i++) {
        await page.click("#face");
        assert.deepEqual(await lines(page, "#log"), ["This is internal.", "Hello."]);
        await page.click("#face");
        assert.deepEqual([await seen(page, "#log"), await seen(page, "#far")], [["Hello."], ["こんにちは。"]], "the talk is still there");
      }
      await app.status("Listening…");
      await page.waitForTimeout(300);
      assert.equal(app.passes.filter((name) => name === "en").length, 1, "the first direction kept its connection");
      app.hear("ja", "en", "Nice to meet you.", "はじめまして。");
      await waitForRows(page, 4);
      assert.deepEqual(await seen(page, "#far"), ["こんにちは。", "はじめまして。"]);

      await page.click("#start");
      await page.click("#face");
      await page.click("#face");
      assert.equal(await page.locator(".row").count(), 0, "a talk that was stopped is not shown to the next person");
      assert.deepEqual(app.errors, []);
    });

    test("keeps the newest line in sight on both halves", async (t) => {
      const app = await open2(t);
      const { page } = app;
      await page.click("#twoWay");
      await app.start();
      for (let count = 1; count <= 8; count += 2) {
        app.hear("en", "ja", "これは長い文章の例です。", "This is a rather long line that needs some room.");
        await waitForRows(page, count * 2);
        app.hear("ja", "en", "This is a rather long line that needs some room.", "これは少し場所が必要な、やや長い文章の例です。");
        await waitForRows(page, count * 2 + 2);
        await page.waitForTimeout(2200);
      }
      const left = await page.evaluate(() =>
        ["far", "log"].map((id) => document.getElementById(id)).map((half) => [half.scrollHeight > half.clientHeight, half.scrollHeight - half.scrollTop - half.clientHeight < 5]),
      );
      assert.deepEqual(left, [[true, true], [true, true]]);
      assert.deepEqual(app.errors, []);
    });

    test("asks to repeat on the speaker's half, and marks doubt in the reader's language", async (t) => {
      const app = await open2(t, { check: ({ heard, live }) => ({ source: heard, translation: `[[${live}]]` }) });
      const { page } = app;
      await page.click("#twoWay");
      assert.ok(await page.isVisible("#faceHelp"));
      await app.start();
      assert.equal(await page.isVisible("#faceHelp"), false);
      const half = () => page.evaluate(() => (document.getElementById("ask").getBoundingClientRect().top === 0 ? "far" : "near"));
      app.hear("ja", "en", "Is it done?", "できましたか？");
      await page.click("#far .doubt button");
      assert.equal(await page.textContent("#far .row:not(.own) .doubt span"), "不確かです");
      assert.equal(await page.textContent("#ask"), "Could you say that again, please?");
      assert.equal(await half(), "near");
      app.hear("en", "ja", "はい。", "Yes.");
      await waitForRows(page, 4);
      assert.equal(await page.isVisible("#ask"), false, "gone once someone speaks");
      await page.click("#log .doubt button:visible");
      assert.equal(await page.textContent("#ask"), "もう一度お願いします");
      assert.equal(await half(), "far");
      await page.click("#ask");
      assert.equal(await page.isVisible("#ask"), false);
      await page.click("#face");
      assert.deepEqual(await page.locator(".doubt span").allTextContents(), ["Not sure", "Not sure"]);
      assert.deepEqual(app.errors, []);
    });

    test("works for every pair and direction", async (t) => {
      const app = await open2(t);
      const { page } = app;
      const hints = () => page.locator("#nearHint, #farHint").evaluateAll((all) => all.map(({ id, lang }) => `${id} ${lang}`).sort());
      for (const pair of ["ja-en", "ja-fil", "id-en", "ceb-en", "ko-en", "fil-en"]) {
        await page.selectOption("#direction", pair);
        const [far, near] = pair.split("-");
        for (const arrow of ["as listed", "turned around"]) {
          await page.click("#twoWay");
          assert.deepEqual(await hints(), [`farHint ${far}`, `nearHint ${near}`], arrow);
          await page.click("#face");
          await page.click("#twoWay");
          await page.click("#swap");
        }
      }
      await page.click("#twoWay");
      await page.reload();
      assert.equal(await chosen(page), "Tagalog ↔ English");
      await app.start();
      const { length } = app.passes;
      await page.click("#face");
      await page.click("#face");
      assert.equal(app.passes.length, length, "no new connection when both directions were on already");
      assert.equal(await page.getAttribute("#twoWay", "aria-checked"), "true");
      assert.deepEqual(app.errors, []);
    });

    test("a sign-in that is no longer valid leads back to the sign-in screen", async (t) => {
      const app = await open2(t);
      const { page } = app;
      await page.click("#twoWay");
      await page.evaluate(() => localStorage.setItem("translator-code", "removed"));
      await page.click("#start");
      await page.locator("#login").waitFor();
      assert.equal(await page.locator(".face").count(), 0);
      assert.deepEqual(app.errors, []);
    });
  });

  test("lists each pair once, and turns the direction around while listening", async (t) => {
    const app = await open(t, { check: ({ heard, live }) => ({ source: heard, translation: live }) });
    const { page } = app;
    const menu = () => page.locator("#direction option").allTextContents();
    assert.deepEqual(await menu(), ["Japanese → English", "Japanese → Tagalog", "Indonesian → English", "Bisaya → English", "Korean → English", "Tagalog → English"]);
    await app.start();
    app.hear("en", "ja", "おはよう。", "Good morning.");
    await waitForRows(page, 1);
    await page.click("#swap");
    assert.deepEqual(await menu(), ["English → Japanese", "Tagalog → Japanese", "English → Indonesian", "English → Bisaya", "English → Korean", "English → Tagalog"]);
    await app.status("Listening for English");
    assert.deepEqual(app.passes, ["en", "ja"]);
    app.hear("ja", "en", "Good morning.", "おはよう。");
    await waitForRows(page, 2); // the line from before stays

    await page.click("#twoWay");
    assert.deepEqual(await menu(), ["English ↔ Japanese", "Tagalog ↔ Japanese", "English ↔ Indonesian", "English ↔ Bisaya", "English ↔ Korean", "English ↔ Tagalog"]);
    assert.ok(await page.isDisabled("#swap"), "nothing to turn around");
    await app.status("Listening…");
    assert.deepEqual(app.passes.slice(2), ["en"]);
    await page.click("#twoWay");
    await app.status("Listening for English");
    assert.equal(await chosen(page), "English → Japanese", "the direction from before comes back");
    await page.reload();
    assert.equal(await chosen(page), "English → Japanese");
    assert.deepEqual(app.errors, []);
  });

  test("keeps the direction that was saved by earlier versions", async (t) => {
    const app = await open(t, { init: () => sessionStorage.getItem("set") || localStorage.setItem("translator-direction", "ja") });
    const { page } = app;
    assert.equal(await chosen(page), "English → Japanese");
    await page.evaluate(() => sessionStorage.setItem("set", "1"));
    const saved = {
      en: "Japanese → English",
      both: "Japanese ↔ English",
      "fil-ja": "Tagalog → Japanese",
      "ja-fil,fil-ja": "Japanese ↔ Tagalog",
      "en-id": "English → Indonesian",
      "xx-yy": "Japanese → English",
    };
    for (const [value, shown] of Object.entries(saved)) {
      await page.evaluate((text) => localStorage.setItem("translator-direction", text), value);
      await page.reload();
      assert.equal(await chosen(page), shown, value);
    }
    assert.deepEqual(app.errors, []);
  });

  test("reconnects before Google ends a connection", async (t) => {
    const app = await open(t);
    await app.start();
    app.sockets[0].socket.send(JSON.stringify({ goAway: { timeLeft: "50s" } }));
    await app.page.waitForTimeout(800);
    assert.equal(app.sockets.length, 2);
    app.hear("en", "ja", "まだ聞こえる？", "Can you still hear me?");
    await waitForRows(app.page, 1);
  });

  const noMicrophone = {
    "is blocked": [() => (navigator.mediaDevices.getUserMedia = async () => { throw new DOMException("x", "NotAllowedError"); }), "is blocked"],
    "is missing": [() => Object.defineProperty(navigator, "mediaDevices", { value: undefined }), "cannot use the microphone"],
    "is never asked for": [() => (navigator.mediaDevices.getUserMedia = () => new Promise(() => {})), "Allow the microphone"],
  };
  for (const [name, [init, message]] of Object.entries(noMicrophone)) {
    test(`explains what to do when the microphone ${name}`, async (t) => {
      const app = await open(t, { init });
      await app.page.click("#start");
      await app.status(message);
      assert.deepEqual(app.errors, []);
    });
  }

  test("the accuracy test needs a sign-in, then plays every clip and reports scores", async (t) => {
    const signedOut = await open(t, { signedIn: false, path: "eval/" });
    await signedOut.page.getByText("Sign in first").waitFor();
    assert.ok(await signedOut.page.isDisabled("#run"));

    // Simulated services cannot reach into a worker, so replace its connections there and speed up its clock.
    const simulated = () => {
      const [wait, now, start] = [setTimeout, Date.now, Date.now()];
      globalThis.setTimeout = (run, ms, ...args) => wait(run, ms / 40, ...args);
      Date.now = () => start + (now() - start) * 40;
      globalThis.fetch = async (url, { body }) => {
        const { target, trial } = JSON.parse(body);
        if (url.endsWith("/pass")) return Response.json({ token: target });
        return Response.json({ source: trial ? "トライ" : "テスト", translation: trial ? "Trial" : "Test", model: "qa-model" });
      };
      globalThis.WebSocket = class {
        static OPEN = 1;
        readyState = 1;
        constructor(url) {
          this.target = new URL(url).searchParams.get("access_token");
          queueMicrotask(() => this.onopen());
        }
        send(text) {
          const say = (message) => queueMicrotask(() => this.onmessage({ data: JSON.stringify(message) }));
          if (JSON.parse(text).setup) return say({ setupComplete: {} });
          if (this.answered) return;
          this.answered = true;
          const [heard, languageCode] = this.target === "en" ? ["テスト", "ja"] : ["Test", "en"];
          say({ serverContent: { inputTranscription: { text: heard, languageCode } } });
          say({ serverContent: { outputTranscription: { text: "ok" } } });
        }
        close() {}
      };
    };
    const code = await readFile(new URL("eval/worker.js", ROOT), "utf8");
    const app = await open(t, { path: "eval/" });
    await app.page.context().route("**/eval/worker.js", (route) =>
      route.fulfill({ contentType: "text/javascript", body: `${code}\n(${simulated})();` }),
    );
    const files = JSON.parse(await readFile(new URL("eval/clips/clips.json", ROOT)));
    await app.page.click("#run");
    await app.page.getByText("Finished.").waitFor({ timeout: 60000 });
    const report = await app.page.textContent("#report");
    assert.match(report, /qa-model/);
    for (const { name } of files) assert.ok(report.includes(name), name);
    for (const group of ["Japanese: 4", "English: 3", "With noise: 3", "Only noise: 1"]) assert.ok(report.includes(group), group);

    await app.page.click("#casual");
    await app.page.getByText("Trend words: 7 clips").waitFor({ timeout: 60000 });
    assert.match(await app.page.textContent("#report"), /Casual Japanese: 7 clips/);

    await app.page.check("#trial");
    await app.page.click("#work");
    await app.page.getByText("Yes or no: 6 clips").waitFor({ timeout: 60000 });
    const work = await app.page.textContent("#report");
    assert.match(work, /work, with trial version/);
    assert.match(work, /checked +heard wrong .*facts right 0 of/);
    assert.match(work, /trial +トライ\n/, "each version shows its own answer");

    await app.page.uncheck("#trial");
    await app.page.click("#tagalog");
    await app.page.getByText("Tagalog, read aloud: 8 clips").waitFor({ timeout: 60000 });
    assert.match(await app.page.textContent("#report"), /Japanese to Tagalog, work: 13 clips/);
    await app.page.click("#taglish");
    await app.page.getByText("Everyday Tagalog, second computer voice: 5 clips").waitFor({ timeout: 60000 });

    await app.page.click("#indonesian");
    await app.page.getByText("Casual Indonesian: 7 clips").waitFor({ timeout: 90000 });

    await app.page.click("#korean");
    await app.page.getByText("Korean work words: 8 clips").waitFor({ timeout: 90000 });
    assert.match(await app.page.textContent("#report"), /Casual Korean: 7 clips/);

    await app.page.click("#tagalog-english");
    await app.page.getByText("Tagalog at work, second computer voice: 9 clips").waitFor({ timeout: 90000 });
    assert.match(await app.page.textContent("#report"), /English to Tagalog: 7 clips/);

    await app.page.click("#hard");
    await app.page.getByText("Loud machines, noise filter on: 8 clips").waitFor({ timeout: 90000 });
    const hard = await app.page.textContent("#report");
    for (const group of ["変える: 4 clips", "買う: 3 clips"]) assert.ok(hard.includes(group), group);

    await app.page.click("#talk");
    await app.page.getByText("Who is speaking: ").waitFor({ timeout: 60000 });
    const talk = await app.page.textContent("#report");
    assert.match(talk, /sound {2}C .* work-12/);
    assert.doesNotMatch(talk, /problem|trial/);

    await app.page.click("#all");
    await app.page.locator("#copy").waitFor({ timeout: 90000 });
    const titles = (await app.page.textContent("#report")).match(/=== .* ===/g);
    assert.deepEqual(titles, ["clips", "new", "work", "casual"].map((set) => `=== ${set} ===`));
    assert.deepEqual(app.errors, []);
  });

  test("the test of Google's voices asks for each voice and tells man from woman", async (t) => {
    const signedOut = await open(t, { signedIn: false, path: "eval/voices.html" });
    await signedOut.page.getByText("Sign in first").waitFor();

    // This Google says back what it hears, so each voice must be judged like the recording itself.
    const simulated = () => {
      const [wait, now, start, load] = [setTimeout, Date.now, Date.now(), fetch];
      globalThis.setTimeout = (run, ms, ...args) => wait(run, ms / 8, ...args);
      Date.now = () => start + (now() - start) * 8;
      globalThis.fetch = (url, options) =>
        String(url).endsWith("/pass") ? Promise.resolve(Response.json({ token: JSON.parse(options.body).target })) : load(url, options);
      globalThis.WebSocket = class {
        static OPEN = 1;
        readyState = 1;
        constructor(url) {
          this.lang = new URL(url).searchParams.get("access_token") === "en" ? "ja" : "en";
          queueMicrotask(() => this.onopen());
        }
        send(text) {
          const say = (message) => queueMicrotask(() => this.onmessage({ data: JSON.stringify(message) }));
          const { setup, realtimeInput } = JSON.parse(text);
          if (setup) return say({ setupComplete: {} });
          if (!realtimeInput.audio) return;
          if (!this.answered) {
            this.answered = true;
            say({ serverContent: { inputTranscription: { text: this.lang === "ja" ? "テスト" : "Test", languageCode: this.lang } } });
            say({ serverContent: { outputTranscription: { text: this.lang === "ja" ? "Test" : "テスト" } } });
          }
          const heard = new Int16Array(Uint8Array.from(atob(realtimeInput.audio.data), (char) => char.charCodeAt(0)).buffer);
          const slower = Int16Array.from({ length: heard.length * 1.5 }, (_, i) => heard[Math.floor(i / 1.5)]);
          const data = btoa(String.fromCharCode(...new Uint8Array(slower.buffer)));
          say({ serverContent: { modelTurn: { parts: [{ inlineData: { data } }] } } });
        }
        close() {}
      };
    };
    const code = await readFile(new URL("eval/voices-worker.js", ROOT), "utf8");
    const app = await open(t, { path: "eval/voices.html" });
    await app.page.context().route("**/eval/voices-worker.js", (route) =>
      route.fulfill({ contentType: "text/javascript", body: `${code}\n(${simulated})();` }),
    );
    await app.page.click("#talk");
    await app.page.getByText("Finished.").waitFor({ timeout: 90000 });
    const report = await app.page.textContent("#report");
    for (const voice of ["Charon", "Kore", "copy", "today's model"]) assert.ok(report.includes(`=== ja talk, ${voice} ===`), voice);
    assert.doesNotMatch(report, /failed/);
    const kinds = (line) => [...report.matchAll(line)].map(([, kind]) => kind);
    const spoken = kinds(/spoken .* s {2}(man|woman)/g);
    assert.equal(spoken.length, 48);
    assert.equal(new Set(spoken).size, 2, "the talk has a man and a woman");
    assert.deepEqual(kinds(/long {2}(man|woman)/g), spoken, report);
    assert.equal(await app.page.locator("#sounds button").count(), 52);

    await app.page.route(/clips\/(work|new|casual|everyday|everyday-new)\.json/, (route) => route.fulfill({ json: [] }));
    await app.page.click("#mistakes");
    await app.page.getByText("Finished.").waitFor({ timeout: 90000 });
    const mistakes = await app.page.textContent("#report");
    for (const model of ["today's model", "newer model", "newer model, with instructions"]) {
      assert.match(mistakes, new RegExp(`=== clips, ${model} ===\nJapanese: 4 clips|=== clips, ${model} ===\nja: 4 clips`));
    }
    assert.doesNotMatch(mistakes, /failed/);
    assert.deepEqual(app.errors, []);
  });

  test("the voice test says when the voice cannot be downloaded, and when the browser closed the page", async (t) => {
    const app = await open(t, {
      path: "voice-test/",
      init: () => sessionStorage.getItem("lost") ?? (sessionStorage.setItem("lost", "1"), localStorage.setItem("voice-test-step", "loading the voice")),
    });
    await app.page.getByText("closed or reloaded the page during: loading the voice").waitFor();
    await app.page.context().route("https://huggingface.co/**", (route) =>
      route.fulfill({ status: 404, headers: { "Access-Control-Allow-Origin": "*" } }),
    );
    await app.page.click("#start");
    await app.page.getByText("FAILED: The voice could not be downloaded (404).").waitFor({ timeout: 20000 });
    assert.match(await app.page.textContent("#report"), /Microphone before the voice: works/);
    assert.equal(await app.page.isEnabled("#start"), true);
    await app.page.reload();
    assert.equal(await app.page.textContent("#report"), "", "a failure with a message is not a closed page");
    assert.deepEqual(app.errors, []);
  });
});
