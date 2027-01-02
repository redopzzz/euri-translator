import { SERVICE_URL } from "./config.js";
import { LANGUAGES, PAIRS } from "./languages.js";
import { Checker, Recording, Service, Session, SignInError, toBase64 } from "./live.js";
import { watchVersion } from "./version.js";
import { Felt } from "./voices/felt.js";
import { QUIET } from "./voices/follow.js";
import { Reader } from "./voices/reader.js";
import { Spoken, canSpeak, toSamples } from "./voices/spoken.js";
import { Voices } from "./voices/voices.js";
import { FEELINGS } from "./worker/feelings.js";

const CODE_KEY = "translator-code";
const DIRECTION_KEY = "translator-direction";
const NAMES_KEY = "translator-names"; // one per line
const MIC_KEY = "translator-mic"; // { id, label }, nothing for "Automatic"
const $ = (id) => document.getElementById(id);
// With ?trial at the end of the address: the report of what was heard, for finding mistakes.
const TRIAL = new URLSearchParams(location.search).has("trial");

let audio = null; // AudioContext, a new one for each opened microphone
let closing; // done when the sound of the microphone before has ended
let latest = null; // the run that is going on, or the last one, for the report
let running = null; // { sessions, connect, ready, stream, source, mic, lock }
let playUntil = 0;
let muteUntil = 0; // with Two-way on, the microphone is left out while the voice speaks
let voiceOn = false;
let feeling = ""; // what the voice shows in the next lines, "" for calm
let speaks = "man"; // who was heard last, as far as it is known
let voices = null; // tells speakers apart, created on the first Start
let rows = []; // finished and current lines on screen, oldest first
let face = null; // while the face-to-face view is on: { near, far }, see setFace
// Held upright or sideways. Tablets and computers have room for two people on one side.
const phone = matchMedia("(pointer: coarse) and (max-width: 600px), (pointer: coarse) and (max-height: 500px)");

/* ---------- Sign-in ---------- */

function showScreen(message = "") {
  const signedIn = Boolean(localStorage.getItem(CODE_KEY));
  $("login").hidden = signedIn;
  $("app").hidden = !signedIn;
  $("loginError").textContent = SERVICE_URL ? message : "Setup is not finished: add the service address to config.js.";
}

/** The access code is hidden unless the eye in its field is pressed. */
function showCode(shown) {
  $("code").type = shown ? "text" : "password";
  $("showCode").setAttribute("aria-pressed", shown);
}
$("showCode").addEventListener("click", () => showCode($("code").type === "password"));

function signOut(message) {
  for (const session of running?.sessions ?? []) session.transcript.onRow = session.transcript.onClose = () => {};
  stop();
  setFace(false);
  localStorage.removeItem(CODE_KEY);
  $("rows").replaceChildren();
  voices?.stop();
  voices = null;
  rows = [];
  $("empty").hidden = false;
  showPanel(true);
  showScreen(message);
}

$("login").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!SERVICE_URL) return;
  const button = $("login").querySelector("[type=submit]");
  button.disabled = true;
  $("loginError").textContent = "";
  try {
    const code = $("code").value.trim();
    await new Service(SERVICE_URL, code).pass({ from: "ja", to: "en" });
    localStorage.setItem(CODE_KEY, code);
    $("code").value = "";
    showCode(false);
    showScreen();
  } catch (error) {
    $("loginError").textContent =
      error instanceof TypeError || error.name === "TimeoutError" ? "Could not reach the sign-in service. Check your connection." : error.message;
  } finally {
    button.disabled = false;
  }
});

/* ---------- Direction ---------- */

// The menu lists each pair of languages once. The swap button turns the arrow around, and the
// Two-way switch translates both directions at the same time.
const OLD_CHOICES = { en: "ja-en", ja: "en-ja", both: "ja-en,en-ja" }; // saved before there was a second pair
let swapped = false;
let twoWay = false;

/** The chosen directions, such as [{ from: "ja", to: "en" }]. With Two-way on, the reverse follows. */
function directions() {
  const pair = $("direction").value.split("-");
  const [from, to] = swapped ? pair.reverse() : pair;
  return twoWay ? [{ from, to }, { from: to, to: from }] : [{ from, to }];
}

/** Writes every pair in the menu the way it would be translated now. */
function showDirections() {
  [...$("direction").options].forEach((option, i) => {
    const [from, to] = (swapped ? [...PAIRS[i]].reverse() : PAIRS[i]).map((language) => LANGUAGES[language].name);
    option.textContent = `${from} ${twoWay ? "↔" : "→"} ${to}`;
  });
  $("swap").disabled = twoWay; // both directions are on, so there is nothing to turn around
  $("twoWay").setAttribute("aria-checked", twoWay);
  $("face").hidden = !face && !(twoWay && phone.matches);
  showFeelings();
}

function fillDirections() {
  $("direction").replaceChildren(...PAIRS.map((pair) => new Option("", pair.join("-"))));
  const saved = localStorage.getItem(DIRECTION_KEY);
  const [first = "", second] = (OLD_CHOICES[saved] ?? saved ?? "").split(","); // such as "ja-en" or "ja-en,en-ja"
  const languages = first.split("-");
  const pair = PAIRS.find(([a, b]) => languages.includes(a) && languages.includes(b));
  if (pair) {
    $("direction").value = pair.join("-");
    swapped = pair[0] !== languages[0];
    twoWay = Boolean(second);
  }
  showDirections();
}

function changeDirection() {
  hush(); // the voice must not go on in the language from before
  showDirections();
  localStorage.setItem(DIRECTION_KEY, directions().map(({ from, to }) => `${from}-${to}`).join(","));
  connectAgain();
}

function connectAgain() {
  if (!running?.connect) return;
  setStatus("Connecting…");
  running.connect(); // the last words before the change still arrive
}

/* ---------- Start and stop ---------- */

const MIC_HELP = {
  missing: "This app cannot use the microphone. Open this page in Chrome or Safari.",
  waiting: "Allow the microphone. No question on screen? On iPhone: Settings > Apps > your browser > Microphone.",
  NotAllowedError:
    "The microphone is blocked. Allow it in your browser's settings. On iPhone: Settings > Apps > your browser > Microphone.",
  NotFoundError: "No microphone was found.",
  NotReadableError: "Another app is using the microphone. Close it, then press Start.",
};

async function start() {
  const run = (latest = running = { sessions: [] });
  setButton();
  setStatus("Starting…");
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error(MIC_HELP.missing);
    if (!audio) openAudio(); // the first one must start during the tap, or phones stay silent
    await useMic(run);
    if (running === run) setStatus("Connecting…");
    if (running !== run) return release(run);

    run.ready = () => {
      if (running === run && run.sessions.every((session) => session.socket)) setStatus(listening());
    };
    const onFail = (error) => {
      if (running !== run) return;
      if (error instanceof SignInError) signOut(error.message);
      else stop(`Stopped: ${error.message}`);
    };
    const service = new Service(SERVICE_URL, localStorage.getItem(CODE_KEY));
    service.names = savedNames();
    service.trial = TRIAL;
    run.service = service;
    const recording = (run.recording = new Recording());
    const checker = new Checker(service, recording);
    // Needs a 17 MB download the first time, so not when the phone is set to save data.
    if (!navigator.connection?.saveData) voices ??= new Voices(showSpeakers, judged);
    const on = {
      row: (row) => {
        renderRow(row);
        readAloud(row, run);
      },
      close: (row) => {
        voices?.measure(row);
        row.loud = run.loud = recording.isLoudPlace();
        if (running === run) setStatus(listening());
        if (voices) showSpeakers();
        row.closed = Date.now();
        readAloud(row, run);
        finishRow(row, checker).then(() => {
          readAloud(row, run);
          readFelt(row, run);
        });
      },
      ready: run.ready,
      heard: (language, foreign) => running === run && setStatus(listening(language, foreign)),
      reconnecting: () => running === run && setStatus("Reconnecting…"),
      fail: onFail,
    };
    run.connect = () => {
      const before = run.sessions;
      run.sessions = directions().map((direction) => {
        // A direction that stays keeps its connection, so that no words are lost.
        const kept = before.find(({ direction: { from, to } }) => from === direction.from && to === direction.to);
        if (kept) return kept;
        const voice = (data) => {
          const samples = toSamples(data);
          const replaced = session.spoken?.replaces(samples);
          if (!replaced && !isFelt(session)) say(session, samples);
        };
        const session = new Session(service, direction, { ...on, voice });
        return session;
      });
      const ended = before.filter((session) => !run.sessions.includes(session));
      for (const session of ended) session.on.voice = () => {}; // its last words still arrive, but are not spoken
      for (const session of ended) session.felt?.stop();
      stopSessions(ended);
      connectVoices(run);
      run.ready();
    };
    run.connect();

    run.sound = watchSound(run);
    run.hear = ({ data }) => {
      const bytes = new Uint8Array(data);
      const muted = audio?.currentTime < muteUntil;
      if (muted) bytes.fill(0);
      run.sound(new Int16Array(data));
      if (muted) run.lastSound = Date.now(); // this silence is meant to be
      else recording.add(bytes);
      voices?.add(data, Date.now(), run.sessions.some(({ spoken }) => spoken));
      const chunk = toBase64(bytes);
      for (const session of run.sessions) {
        session.send(chunk, muted ? null : recording);
        session.spoken?.send(chunk);
      }
    };
    await connectMic(run);
    if (running !== run) return release(run);
    keepScreenOn();
  } catch (error) {
    if (running !== run) return release(run);
    stop(MIC_HELP[error.name] ?? error.message);
  }
}

function stop(message = "") {
  const run = running;
  running = null;
  if (run) release(run);
  setButton();
  setStatus(message);
}

function release(run) {
  clearInterval(run.watch);
  $("level").value = 0;
  run.source?.disconnect();
  if (run.mic) run.mic.port.onmessage = null;
  closeStream(run.stream);
  stopSessions(run.sessions);
  turns = [];
  run.lock?.release();
}

function stopSessions(sessions) {
  for (const session of sessions) {
    session.stop();
    session.spoken?.stop();
    session.reader?.stop();
    session.felt?.end();
  }
}

const NO_SOUND_MS = 6000;
const STUCK_MS = 1500; // the microphone sends a piece of sound every 100 ms, also when it is quiet
const SILENT = 30; // of 32768: quieter than any speech

/** Shows how loud the microphone is, and says so when no sound arrives. */
function watchSound(run) {
  run.lastSound = Date.now();
  let warned = false;
  run.watch = setInterval(() => {
    if (Date.now() - run.lastPiece > STUCK_MS) {
      const context = audio;
      // Phones can say "running" while the sound stands still. Only a pause gets it going again.
      if (context?.state === "running") context.suspend();
      context?.resume();
    }
    if (Date.now() - run.lastSound < NO_SOUND_MS) return;
    // Phones pause the microphone for calls, Siri or a changed microphone mode.
    audio?.resume();
    $("level").value = 0;
    warned = true;
    setStatus("Not hearing anything. If someone is talking, press Stop, then Start, or choose another microphone under Mic.");
  }, 1000);
  return (samples) => {
    run.lastPiece = Date.now();
    let loudest = 0;
    for (const sample of samples) loudest = Math.max(loudest, Math.abs(sample));
    $("level").value = Math.sqrt(loudest / 32768);
    if (loudest < SILENT) return;
    run.lastSound = Date.now();
    if (warned) setStatus(listening());
    warned = false;
  };
}

/** The status line while listening. `heard` is the language of the latest speech, `foreign` when it is none of the pair. */
function listening(heard, foreign) {
  const [{ from, to }, other] = directions();
  if (foreign) return `That did not sound like ${LANGUAGES[from].name} or ${LANGUAGES[to].name}. Please say it again.`;
  if (!other && heard === to) return `Hearing ${LANGUAGES[to].name}. Change the direction below to translate it.`;
  if (running?.micProblem) return running.micProblem;
  if (running?.loud) return "It is loud here. Hold the microphone close to the person who speaks.";
  if (other) return "Listening…";
  return `Listening for ${LANGUAGES[from].name}…`;
}

async function keepScreenOn() {
  const run = running;
  try {
    const lock = await navigator.wakeLock?.request("screen");
    if (running === run) run.lock = lock;
    else lock?.release();
  } catch {
    // Not supported or refused: the screen may turn off, nothing else breaks.
  }
}

// Some phones start the sound again only during a tap.
document.addEventListener("click", () => running && audio?.resume());

document.addEventListener("visibilitychange", () => {
  if (document.hidden || !running) return;
  audio?.resume();
  keepScreenOn();
});

/* ---------- Microphone ---------- */

const savedMic = () => JSON.parse(localStorage.getItem(MIC_KEY));
const micTrack = (stream) => stream.getAudioTracks()[0];
const closeStream = (stream) => stream?.getTracks().forEach((track) => track.stop());

/** The microphones by name. Empty until the browser has allowed the microphone once. */
async function microphones() {
  const devices = await navigator.mediaDevices.enumerateDevices();
  // Chrome also lists "default" and "communications", which are what "Automatic" does. On Android
  // the earpiece is the phone's microphone once more, with the sound as quiet as in a phone call.
  return devices.filter(
    ({ kind, label, deviceId }) =>
      kind === "audioinput" && label && label !== "Headset earpiece" && !["default", "communications"].includes(deviceId),
  );
}

// Chrome on Android always uses these names, whatever the brand or the language of the phone.
const ANDROID_PHONE = "Speakerphone";
const ANDROID_BLUETOOTH = "Bluetooth headset";
const ANDROID_WIRED = ["Wired headset", "USB audio"];
const micName = (label) => (label === ANDROID_PHONE ? "Phone microphone" : label);

/**
 * Android normally takes the microphone and the sound from the same device, as in a phone call. Only
 * without echo, noise and volume control does Chrome leave call mode, and then a Bluetooth headset
 * keeps the sound while the phone listens. With a cable, Android would take the headset's microphone.
 */
function soundStaysInHeadset(mics, wanted) {
  const has = (name) => mics.some(({ label }) => label === name);
  return wanted?.label === ANDROID_PHONE && has(ANDROID_BLUETOOTH) && !ANDROID_WIRED.some(has);
}

// Browsers may give a microphone a new id, so its name counts too.
const findMic = (mics, { id, label }) => mics.find((mic) => mic.deviceId === id) ?? mics.find((mic) => mic.label === label);

// The browser's noise filter stays off: it also cuts into the voice. Next to machines, 36% was heard wrong with it and 24% without.
/** Opens the chosen microphone, or another one when that is not possible, and says so in `problem`. */
async function openMic() {
  const open = (deviceId, plain = false) =>
    navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: !plain, autoGainControl: !plain, noiseSuppression: false, ...(deviceId && { deviceId }) },
    });
  const saved = savedMic();
  if (!saved) return { stream: await open() };
  const look = async () => {
    const mics = await microphones();
    const wanted = findMic(mics, saved);
    return { wanted, plain: soundStaysInHeadset(mics, wanted) };
  };
  const { plain: opened } = await look(); // some browsers tell the names only after the first yes
  let stream = await open({ ideal: saved.id }, opened).catch((error) => {
    if (error.name === "NotAllowedError") throw error;
    return open();
  });
  const { wanted, plain } = await look();
  const isWanted = () => micTrack(stream).getSettings().deviceId === wanted?.deviceId;
  if (wanted && (!isWanted() || plain !== opened)) {
    closeStream(stream);
    stream = await open({ exact: wanted.deviceId }, plain).catch(() => open());
  }
  if (isWanted()) return { stream, plain };
  const why = wanted ? "cannot be used" : "is not connected";
  const other = micName(micTrack(stream).label) || "another microphone";
  return { stream, plain, missing: !wanted, problem: `${micName(saved.label)} ${why}. Listening with ${other}.` };
}

/** Starts listening with the chosen microphone, also in the middle of a talk. */
async function useMic(run) {
  const turn = (run.micTurn = (run.micTurn ?? 0) + 1);
  const current = () => running === run && run.micTurn === turn; // the latest change wins
  closeStream(run.stream); // iPhones use one microphone at a time
  if (audio?.hasMic) closeAudio(); // a phone may keep the old microphone while the page still plays sound
  await closing;
  if (!current()) return;
  // Some in-app browsers never ask and never answer, so explain what to do.
  const noQuestion = setTimeout(() => current() && setStatus(MIC_HELP.waiting), 4000);
  let opened;
  try {
    opened = await openMic();
  } catch (error) {
    if (current()) throw error;
    return;
  } finally {
    clearTimeout(noQuestion);
  }
  if (!current()) return closeStream(opened.stream);
  run.stream = opened.stream;
  run.micMissing = Boolean(opened.missing);
  run.micProblem = opened.problem;
  run.micPlain = opened.plain;
  run.lastSound = Date.now();
  // Headphones were taken out, for example: go on with the microphone that is left.
  micTrack(run.stream).onended = () => current() && changeMic("The microphone was disconnected.");
  if (!audio) openAudio();
  audio.hasMic = true;
  await connectMic(run);
  showMics();
}

function openAudio() {
  const context = (audio = new AudioContext());
  context.resume();
  // iPhones pause the sound when the microphone opens, or for a call. It has to be started again at once.
  context.onstatechange = () => running && audio === context && context.state !== "running" && context.resume();
  // Closing the sound while this loads also makes it fail, which does not matter then.
  audio.micReady = audio.audioWorklet.addModule("mic-worklet.js").catch((error) => error);
  playUntil = muteUntil = 0;
  playing.clear();
}

function closeAudio() {
  const old = audio;
  audio = null;
  // Never wait long: a phone call can hold the sound.
  closing = Promise.race([old.close(), new Promise((resolve) => setTimeout(resolve, 1000))]);
}

async function connectMic(run) {
  const { stream } = run;
  const context = audio;
  if (!stream || !run.hear) return; // still starting
  const failed = await context.micReady;
  if (running !== run || run.stream !== stream || audio !== context) return; // changed again
  if (failed) throw failed;
  if (run.mic) run.mic.port.onmessage = null;
  run.source?.disconnect();
  run.mic = new AudioWorkletNode(context, "mic", { numberOfOutputs: 0 });
  run.mic.port.onmessage = run.hear;
  run.source = context.createMediaStreamSource(stream);
  run.source.connect(run.mic);
  run.lastPiece = Date.now();
  context.resume();
}

async function changeMic(failed) {
  const run = running;
  try {
    await useMic(run);
    if (running !== run) return;
    run.ready?.();
  } catch (error) {
    if (running === run) stop(failed ?? MIC_HELP[error.name] ?? error.message);
  }
}

/** Fills the microphone box. */
async function showMics() {
  if (!$("micBox").open) return;
  const mics = navigator.mediaDevices ? await microphones() : [];
  const saved = savedMic();
  const found = saved && findMic(mics, saved);
  const options = [new Option("Automatic", ""), ...mics.map(({ label, deviceId }) => new Option(micName(label), deviceId))];
  if (saved && !found) options.push(new Option(micName(saved.label) + (mics.length ? " (not connected)" : ""), saved.id));
  const names = (list) => [...list].map(({ text, value }) => `${text}\n${value}`).join("\n");
  // Not while nothing changed: phones close the open menu and forget the choice.
  if (names($("mic").options) !== names(options)) $("mic").replaceChildren(...options);
  $("mic").value = saved ? (found?.deviceId ?? saved.id) : "";
  const inUse = running?.stream && micName(micTrack(running.stream).label);
  $("micNow").textContent = inUse ? `Listening now with: ${inUse}` : mics.length ? "" : "Press Start once to see your microphones here.";
}

$("micButton").addEventListener("click", () => {
  $("micBox").showModal();
  showMics();
});
$("micClose").addEventListener("click", () => $("micBox").close());
$("mic").addEventListener("change", async () => {
  const { value } = $("mic");
  const picked = value && (await microphones()).find(({ deviceId }) => deviceId === value);
  if (picked) localStorage.setItem(MIC_KEY, JSON.stringify({ id: value, label: picked.label }));
  else if (!value) localStorage.removeItem(MIC_KEY);
  if (running) changeMic();
});

navigator.mediaDevices?.addEventListener("devicechange", async () => {
  showMics();
  const run = running;
  const saved = savedMic();
  if (!run?.stream || !saved) return;
  const mics = await microphones();
  const wanted = findMic(mics, saved);
  // The chosen microphone came back, or went away without a word, or a headset for the sound did.
  const changed = Boolean(wanted) === run.micMissing || soundStaysInHeadset(mics, wanted) !== run.micPlain;
  if (running === run && changed) changeMic();
});

/* ---------- Sound ---------- */

const playing = new Set(); // sounds that are heard now or wait for their turn

const ECHO_S = 0.5; // how long the room and the phone may still carry the voice after it ends
const PAUSE_MS = 1500; // nobody talks when no words came for this long
const LONGEST_MS = 5000; // other sounds than words hold the voice back at most this long
const TURN_MS = 1000; // a translation is over when its voice says nothing for this long
let turns = []; // what the voice says next: { session, parts, at }, one translation after the other
let turnTimer;
const isQuiet = (samples) => !samples.some((sample) => Math.abs(sample) > QUIET);

/**
 * With Two-way on, both directions speak, often at the same time, and the microphone hears it. So there
 * a translation waits until nobody talks and the one before is over, and the microphone is left out meanwhile.
 */
function say(session, samples) {
  if (!voiceOn || !twoWay) return session.felt ? session.felt.between(samples) : play(samples);
  if (!running) return; // the last words after Stop
  if (face && session.direction.to !== face.far) return; // the owner of the phone can read it
  let turn = turns.find((item) => item.session === session);
  if (!turn) {
    if (isQuiet(samples)) return; // Google also sends the silence between two sentences
    turns.push((turn = { session, parts: [] }));
  }
  if (!isQuiet(samples)) turn.at = Date.now();
  turn.parts.push(samples);
  sayTurns();
}

function isTalking() {
  const transcripts = running.sessions.map(({ transcript }) => transcript);
  const silence = Date.now() - Math.max(...transcripts.map(({ wordsAt }) => wordsAt ?? 0));
  const open = transcripts.some(({ row, active }) => row && active);
  return open || silence < PAUSE_MS || (silence < LONGEST_MS && running.recording.isSpeaking());
}

function sayTurns() {
  clearTimeout(turnTimer);
  if (!turns.length) return;
  turnTimer = setTimeout(sayTurns, 200);
  if (isTalking()) return;
  const [turn] = turns;
  for (const samples of turn.parts.splice(0)) {
    play(samples);
    if (!isQuiet(samples)) muteUntil = playUntil + ECHO_S;
  }
  if (Date.now() - turn.at > TURN_MS) turns.shift();
}

/** Stops what is being said, and what was still to come. */
function hush() {
  turns = [];
  if (!playing.size) return;
  for (const node of playing) node.stop();
  playing.clear();
  playUntil = 0;
  muteUntil = Math.min(muteUntil, audio ? audio.currentTime + ECHO_S : 0);
}

// Plays the translated voice: 24 kHz, 16-bit, mono.
function play(samples) {
  if (!voiceOn || !audio) return;
  const buffer = audio.createBuffer(1, samples.length, 24000);
  buffer.copyToChannel(Float32Array.from(samples, (value) => value / 32768), 0);
  const node = audio.createBufferSource();
  node.buffer = buffer;
  node.connect(audio.destination);
  playUntil = Math.max(playUntil, audio.currentTime + 0.05);
  node.start(playUntil);
  playing.add(node);
  node.onended = () => playing.delete(node);
  playUntil += buffer.duration;
}

const LAG_CHUNKS = 40; // 4 s: this long after somebody spoke, the translation may still begin

/**
 * While the voice is on, more connections translate the same speech in a man's and a woman's voice. The text
 * and the voice of the first connection go on as they are, and are heard whenever the others cannot be used.
 */
function connectVoices(run) {
  for (const session of run.sessions) {
    session.spoken?.stop();
    session.reader?.stop();
    session.reader = voiceOn && session.onlyWritten ? new Reader(run.service, session.direction, (data) => say(session, toSamples(data))) : null;
    // Two-way would need four more, and Google then refuses some for a while.
    const wanted = voiceOn && !twoWay && voices?.worker && canSpeak(session.direction);
    const late = Boolean(session.transcript.row) || (Boolean(session.socket) && run.recording.isSpeaking(LAG_CHUNKS));
    const speak = (samples) => isFelt(session) || say(session, samples);
    session.spoken = wanted ? new Spoken(run.service, session.direction, speak, late) : null;
    session.felt?.stop();
    session.felt = canFeel() ? new Felt(run.service, session.direction, play) : null;
    session.felt?.choose(feeling);
  }
}

/** Where only words are translated, reads a finished line once, as soon as it has a translation. */
function readAloud(row, run) {
  const session = run.sessions.find(({ direction: { from, to } }) => from === row.from && to === row.target);
  if (!session?.reader || !row.closed || row.read || !row.translation || row.partial || (row.foreign && !row.checked)) return;
  row.read = true;
  const text = row.translation.replace(/\[\[|\]\]|\([笑泣]\)/g, "").trim();
  if (text) session.reader.read(text);
}

const LAST_SOUND_MS = 3000; // the voice still says the end of a line this long after its text is complete

/** True when the line that is spoken now gets a feeling. Then the ordinary voice stays silent, and readFelt reads it. */
function isFelt({ transcript, felt }) {
  if (!felt) return false;
  const last = rows.at(-1);
  const row = transcript.row?.element ? transcript.row : Date.now() - last?.closed < LAST_SOUND_MS ? last : null;
  return Boolean(row ? row.feeling : feeling);
}

/** Reads a line with the feeling that was chosen when it began. It waits for the second check, so that numbers are right. */
function readFelt(row, run) {
  const session = run.sessions.find(({ direction: { from, to } }) => from === row.from && to === row.target);
  const text = row.translation.replace(/\[\[|\]\]|\([笑泣]\)/g, "").trim();
  if (row.feeling && text && !(row.foreign && !row.checked)) session?.felt?.read(text, row.feeling, speaks);
}

/** A man (score above 0) or a woman started to speak at `from`. */
function judged(from, score) {
  speaks = score > 0 ? "man" : "woman";
  for (const { spoken } of running?.sessions ?? []) spoken?.judged(from, score);
}

/* ---------- Screen ---------- */

function setStatus(text) {
  $("status").textContent = text;
  // With the panel at the side hidden, only news is shown in words. The sound bars show the rest.
  $("status").classList.toggle("news", Boolean(text) && !text.startsWith("Listening"));
  stayAtEnd(); // the news may take some room
}

function setButton() {
  $("start").textContent = running ? "Stop" : "Start";
  $("app").classList.toggle("on", Boolean(running));
}

const isAtEnd = (log) => log.scrollHeight - log.scrollTop - log.clientHeight < 120;

/** Runs `change`, and keeps the newest line in sight where it was. */
function keepAtEnd(change) {
  const logs = [$("log"), $("far")].filter(isAtEnd);
  change();
  for (const log of logs) log.scrollTop = log.scrollHeight;
}

/** The line on each half of the face-to-face view, or the only one. */
const elementsOf = (row) => [row.element, row.far].filter(Boolean);

function newElement(row) {
  const element = document.createElement("div");
  element.className = "row";
  for (const [name, lang] of [["source", row.from], ["translation", row.target]]) {
    const line = document.createElement("p");
    line.className = name;
    line.lang = lang;
    element.append(line);
  }
  return element;
}

function renderRow(row) {
  keepAtEnd(() => {
    if (!row.element) {
      row.element = newElement(row);
      row.feeling = canFeel() ? feeling : "";
      rows.push(row);
      $("empty").hidden = true;
      $("ask").hidden = true; // someone is speaking again
      $("rows").append(row.element);
      if (face) {
        // Both people see every line, each in their own language: what they said themselves, or its translation.
        row.run = running;
        row.far = newElement(row);
        row.element.classList.toggle("own", row.from === face.near);
        row.far.classList.toggle("own", row.from === face.far);
        $("farRows").append(row.far);
      }
    }
    for (const { children } of elementsOf(row)) {
      // Text in a language nobody chose is nonsense, and so is its translation.
      const nonsense = row.foreign && !row.checked;
      fillLine(children[0], nonsense ? "" : inWords(row.source + (row.interim ?? ""), row.from, row));
      const more = row.partial || !row.translation ? " …" : ""; // more is still to be translated
      fillLine(children[1], nonsense ? "…" : inWords(row.translation, row.target, row) + (row.done && !row.partial ? "" : more));
    }
  });
}

/** Laughs and cries are written as (笑) and (泣), which people without Japanese cannot read. */
function inWords(text, language, { from, target }) {
  if (from === "ja" || target === "ja") return text;
  const { laughs, cries } = LANGUAGES[language];
  return text.replaceAll("(笑)", `(${laughs})`).replaceAll("(泣)", `(${cries})`);
}

// The second check wraps words it had to guess in [[ ]]. Show those as guesses.
function fillLine(line, text) {
  line.replaceChildren(
    ...text.trim().split(/\[\[(.+?)\]\]/s).map((part, i) => {
      if (i % 2 === 0) return part;
      const guess = document.createElement("span");
      guess.className = "guess";
      guess.title = "Unclear in the recording: this is a guess";
      guess.textContent = part;
      return guess;
    }),
  );
}

/** Says under a finished line when it may be wrong, and offers to ask the speaker again. */
function showDoubt(row) {
  const unsure = row.foreign || /\[\[.+?\]\]/s.test(row.source + row.translation);
  if (!unsure && !row.loud && row.checked) return;
  row.doubt = unsure ? "unsure" : row.checked ? "loud" : "unchecked";
  for (const element of elementsOf(row)) {
    element.append(newDoubt(row));
    element.classList.toggle("unsure", unsure || Boolean(row.loud));
  }
  nameDoubt(row);
}

function newDoubt(row) {
  const doubt = document.createElement("div");
  doubt.className = "doubt";
  const label = document.createElement("span");
  const button = document.createElement("button");
  button.type = "button";
  button.addEventListener("click", () => {
    const text = $(face ? "ask" : "againText");
    text.textContent = LANGUAGES[row.from].again;
    text.lang = row.from;
    if (!face) return $("againBox").showModal();
    text.classList.toggle("far", row.from === face.far); // on the half of the person who has to repeat it
    text.hidden = false;
  });
  doubt.append(label, button);
  return doubt;
}

/** The app itself is in English, but in the face-to-face view the other person has to read this too. */
function nameDoubt(row) {
  if (!row.doubt) return;
  const language = face ? row.target : "en";
  const words = LANGUAGES[language].face;
  for (const element of elementsOf(row)) {
    const doubt = element.querySelector(".doubt");
    doubt.lang = language;
    doubt.children[0].textContent = words[row.doubt];
    doubt.children[1].textContent = words.repeat;
  }
}
$("ask").addEventListener("click", () => ($("ask").hidden = true));
$("againClose").addEventListener("click", () => $("againBox").close());

/* ---------- Who is speaking ---------- */

const COLORS = 6; // see .person in style.css

/** Labels the lines once a second person speaks, or when a saved person is recognized. */
function showSpeakers() {
  const speakers = voices.speakers(rows);
  const known = speakers.filter(Boolean);
  const several = new Set(known.map(({ person }) => person)).size > 1 || known.some(({ name }) => name);
  rows.forEach((row, i) => {
    const speaker = several ? speakers[i] : null;
    row.label?.toggleAttribute("hidden", !speaker);
    if (!speaker) return;
    if (!row.label) {
      row.label = document.createElement("button");
      row.label.type = "button";
      row.label.addEventListener("click", () => openPerson(row.speaker));
      row.element.append(row.label); // the style sheet shows it above the text
    }
    row.speaker = speaker;
    row.label.className = `person color${(speaker.number - 1) % COLORS}`;
    row.label.textContent = speaker.name ?? `Person ${speaker.number}`;
  });
}

let chosen; // the speaker in the open box

function openPerson(speaker) {
  chosen = speaker;
  $("personName").value = speaker.name ?? "";
  $("personAgreed").checked = Boolean(speaker.name);
  $("personForget").hidden = !speaker.name;
  $("personError").textContent = "";
  $("personBox").showModal();
}
$("personCancel").addEventListener("click", () => $("personBox").close());
$("personForget").addEventListener("click", () => {
  voices.forget(chosen.name);
  $("personBox").close();
});
$("personSave").addEventListener("click", () => {
  const name = $("personName").value.trim();
  const problem =
    (!name && "Type a name.") ||
    (!$("personAgreed").checked && "Ask this person first, then tick the box.") ||
    (!voices.canSave(chosen.person) && "Not enough speech yet. Let this person talk a little more, then try again.");
  $("personError").textContent = problem || "";
  if (problem) return;
  voices.save(chosen.person, name, chosen.name);
  $("personBox").close();
});

async function finishRow(row, checker) {
  if (row.source) await checker.improve(row);
  row.done = true;
  keepAtEnd(() => {
    renderRow(row);
    if (row.source) showDoubt(row);
  });
}

/* ---------- Trial ---------- */

/** What was heard and how long it took, for finding mistakes. Nothing is sent: the person copies it. */
function report() {
  const after = ({ times }, name) => (times.spoken && times[name] ? `${((times[name] - times.spoken) / 1000).toFixed(1)} s` : "-");
  const voice = (latest?.sessions ?? []).map(({ reader, direction: { to } }) => `${to}: ${reader?.state ?? "off"}`).join("; ");
  const felt = (latest?.sessions ?? []).map((session) => session.felt?.state).filter(Boolean).join("; ");
  const head = `Voice ${voiceOn ? "on" : "off"}, sound ${audio?.state ?? "closed"}, ${voice || "not started"}${felt && `, ${felt}`}${running ? "" : ", stopped"}\n`;
  return head + rows.filter(({ times }) => times).map((row, i) => [
    `${i + 1}. ${row.from} to ${row.target}${row.checked ? "" : ", not checked"}`,
    `  live words   ${row.live} (${after(row, "words")})`,
    `  first        ${row.first ?? row.translation} (${after(row, "first")})`,
    `  recognizer   ${row.recognized ?? "-"}`,
    `  final words  ${row.source}`,
    `  final        ${row.checked ? row.translation : "-"} (${after(row, "checked")})`,
  ].join("\n")).join("\n");
}
$("report").hidden = !TRIAL;
$("report").addEventListener("click", async () => {
  await navigator.clipboard.writeText(report());
  setStatus("Report copied.");
});

/* ---------- Names ---------- */

const MAX_NAMES = 100; // the same limits as in worker/worker.js
const MAX_NAME = 80;

const readNames = (text) =>
  (text ?? "")
    .replaceAll("＝", "=")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
const savedNames = () => readNames(localStorage.getItem(NAMES_KEY));

$("names").addEventListener("click", () => {
  $("namesText").value = localStorage.getItem(NAMES_KEY) ?? "";
  $("namesError").textContent = "";
  $("namesBox").showModal();
});
$("namesCancel").addEventListener("click", () => $("namesBox").close());
$("namesSave").addEventListener("click", () => {
  const names = readNames($("namesText").value);
  if (names.length > MAX_NAMES || names.some((name) => name.length > MAX_NAME)) {
    $("namesError").textContent = `Use at most ${MAX_NAMES} names, each up to ${MAX_NAME} characters.`;
    return;
  }
  localStorage.setItem(NAMES_KEY, names.join("\n"));
  $("namesBox").close();
  if (running?.service) running.service.names = savedNames();
});

/* ---------- Buttons ---------- */

$("start").addEventListener("click", () => (running ? stop() : start()));
$("direction").addEventListener("change", changeDirection);
$("swap").addEventListener("click", () => {
  swapped = !swapped;
  changeDirection();
});
$("twoWay").addEventListener("click", () => {
  twoWay = !twoWay;
  changeDirection();
  if (twoWay && phone.matches) setFace(true);
});
$("signOut").addEventListener("click", () => signOut());
$("voice").addEventListener("click", () => {
  voiceOn = !voiceOn;
  if (!voiceOn) hush();
  $("voice").textContent = voiceOn ? "Voice on" : "Voice off";
  $("voice").setAttribute("aria-pressed", voiceOn);
  showFeelings();
  if (running?.connect) connectVoices(running);
});

/* ---------- Feelings ---------- */

/** On trial. With Two-way on, two people speak, and a feeling would also be used for the other one. */
const canFeel = () => TRIAL && voiceOn && !twoWay && canSpeak(directions()[0]);

function showFeelings() {
  $("feelings").hidden = !canFeel();
}

for (const name of ["", ...FEELINGS]) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = name ? name[0].toUpperCase() + name.slice(1) : "Calm";
  button.setAttribute("aria-pressed", !name);
  button.addEventListener("click", () => {
    feeling = name;
    for (const other of $("feelings").children) other.setAttribute("aria-pressed", other === button);
    button.scrollIntoView({ block: "nearest", inline: "center" });
    for (const { felt } of running?.sessions ?? []) felt?.choose(name);
  });
  $("feelings").append(button);
}

/* ---------- Face to face ---------- */

/**
 * For a phone that lies between two people. Each half shows the whole talk in its reader's language,
 * and the far half is upside down. Who sits where depends on the pair of languages, not on the arrow.
 * On phones, Two-way opens this view. It stays on in the normal view, until it is switched off there.
 */
function setFace(on) {
  if (on === Boolean(face)) return;
  hush();
  if (on) {
    for (const { transcript } of running?.sessions ?? []) transcript.close(); // what is said from now on is a new line
    const [far, near] = $("direction").value.split("-");
    face = { near, far };
    for (const [id, language] of [["nearHint", near], ["farHint", far]]) {
      $(id).textContent = LANGUAGES[language].face.hint;
      $(id).lang = language;
    }
    // Other lines may not be meant for the other person, also those from a talk that was stopped.
    const shared = rows.filter((row) => row.far && running && row.run === running && [near, far].includes(row.from) && [near, far].includes(row.target));
    $("rows").replaceChildren(...shared.map((row) => row.element));
    $("farRows").replaceChildren(...shared.map((row) => row.far));
  } else {
    face = null;
    $("rows").replaceChildren(...rows.map((row) => row.element));
    $("farRows").replaceChildren();
  }
  rows.forEach(nameDoubt);
  $("ask").hidden = true;
  $("empty").hidden = on || rows.length > 0;
  $("app").classList.toggle("face", on);
  $("face").textContent = on ? "Normal view" : "Face to face";
  for (const log of [$("log"), $("far")]) log.scrollTop = log.scrollHeight;
  showDirections();
}
$("face").addEventListener("click", () => setFace(!face));
phone.addEventListener("change", showDirections);

/* ---------- Who made this ---------- */

for (const logo of document.querySelectorAll(".logo")) logo.addEventListener("click", () => $("maker").showModal());
$("makerClose").addEventListener("click", () => $("maker").close());

/* ---------- Hiding the controls ---------- */

/** Slides the controls away, so that only the translation shows, or back. The handle and the sound bars stay. */
function showPanel(shown) {
  $("app").classList.toggle("bare", !shown);
  $("controls").inert = !shown;
  document.querySelector("header").inert = !shown;
  $("panel").setAttribute("aria-expanded", shown);
  $("panel").setAttribute("aria-label", shown ? "Hide the controls" : "Show the controls");
}
$("panel").addEventListener("click", () => showPanel($("app").classList.contains("bare")));

// Keeps the newest line in sight while the space for the text changes.
const stayers = [$("log"), $("far")].map((log) => {
  let atEnd = true;
  let height = 0;
  log.addEventListener("scroll", () => {
    if (log.clientHeight === height) atEnd = isAtEnd(log);
  });
  const stay = () => {
    height = log.clientHeight;
    if (atEnd) log.scrollTop = log.scrollHeight;
  };
  new ResizeObserver(stay).observe(log);
  return stay;
});
function stayAtEnd() {
  for (const stay of stayers) stay();
}

fillDirections();
showScreen();

$("refresh").addEventListener("click", () => location.reload());
watchVersion(() => ($("update").hidden = false));
