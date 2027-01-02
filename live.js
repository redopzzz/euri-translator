// Talks to the sign-in service and to the live translation model.
// Used by the page (app.js) and by the accuracy test (eval/run.js).

import { isOnlyWritten } from "./languages.js";
import { Transcript } from "./transcript.js";

export const SOCKET_URL =
  "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained";
const MAX_WAITING = 150; // keep up to 15 s of speech while connecting
const MAX_FAILURES = 5;
const ANSWER_MS = 8000; // normally a pass and a connection take about 1 s each; phones sometimes never get an answer
const LAST_WORDS_MS = 5000; // how long a finished connection may still deliver text

const RATE = 16000;
const CHUNK_MS = 100;
const RECORDING_CHUNKS = 600; // keep the last minute in memory for the second check
const LEAD_MS = 6000; // text arrives 3 to 5 s after the sound, so start the clip earlier
const SHORT_LEAD_MS = 500; // enough when it is known when the sound itself began
const MAX_CLIP_CHUNKS = 250;
const NOISE_CHUNKS = 300; // judge the noise by the last 30 s, once there are at least 10 s
// The loudest moments are this many times stronger than the pauses, or less: speech is about 6 dB above the noise.
// On recordings with added machine noise this was right in 96% of cases, and wrong in 1% without noise.
const LOUD_PLACE = 4;
const NOW_CHUNKS = 10; // the last second tells whether somebody is talking
const PAUSE_CHUNKS = 8; // quiet for this long: the speech recognizer may finish the sentence
// Somebody who talks without such a pause, as in a video: then a short breath is enough. Google writes down
// 17 s of speech as one piece otherwise, and its translation came only after that (measured 2027-01-02).
const BREATHS = [
  { after: 10000, chunks: 2 },
  { after: 5000, chunks: 3 },
];
const HISS = 30; // of 32768: a microphone is never quieter than this next to people

export class SignInError extends Error {}

export class Service {
  names = []; // people who may be mentioned, such as "長谷川, はせさん = Hasegawa"

  trial = false; // asks for what is still being tried out in worker/worker.js; only used by eval/

  constructor(url, code) {
    this.url = url;
    this.code = code;
  }

  /** A short-lived pass to the live model, locked to one direction and, if wanted, one voice. */
  async pass({ from, to, voice, guided, reader }) {
    return (await this.#post("/pass", { from, target: to, voice, guided, reader }, AbortSignal.timeout(ANSWER_MS))).token;
  }

  /** A second, careful translation of one finished row, made from its recording. */
  check(request) {
    return this.#post("/check", { ...request, names: this.names, trial: this.trial }, AbortSignal.timeout(22000));
  }

  async #post(path, body, signal) {
    const response = await fetch(this.url.replace(/\/$/, "") + path, {
      method: "POST",
      headers: { Authorization: `Bearer ${encodeURIComponent(this.code)}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
    if (response.status === 401) throw new SignInError("That access code is not valid.");
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error ?? `The sign-in service failed (${response.status}).`);
    return result;
  }
}

/** The last minute of sound, so a finished sentence can be heard again. */
export class Recording {
  chunks = []; // { time, bytes }

  add(bytes, time = Date.now()) {
    this.chunks.push({ time, bytes });
    if (this.chunks.length > RECORDING_CHUNKS) this.chunks.shift();
  }

  /** Whether steady noise, such as machines, is nearly as loud as the speech. People talking nearby are not noticed. */
  isLoudPlace() {
    const levels = this.chunks.slice(-NOISE_CHUNKS).map(({ bytes }) => loudness(bytes)).sort((a, b) => a - b);
    if (levels.length < NOISE_CHUNKS / 3) return false;
    const [pauses, speech] = [0.05, 0.9].map((part) => levels[Math.floor(levels.length * part)]);
    return pauses > 0 && speech / pauses < LOUD_PLACE;
  }

  /** Whether somebody seems to talk now, or did in the last `chunks`. Next to machines this is always false. */
  isSpeaking(chunks = NOW_CHUNKS) {
    const levels = this.chunks.slice(-NOISE_CHUNKS).map(({ bytes }) => loudness(bytes));
    const pauses = Math.max(HISS, [...levels].sort((a, b) => a - b)[Math.floor(levels.length * 0.05)] ?? 0);
    return Math.max(...levels.slice(-chunks)) > pauses * LOUD_PLACE;
  }

  /** Returns the sound between two times as a base64 WAV file, with `lead` ms more at the start. */
  clip(from, to, lead = LEAD_MS) {
    const parts = this.chunks
      .filter(({ time }) => time >= from - lead && time <= to + CHUNK_MS)
      .slice(-MAX_CLIP_CHUNKS)
      .map(({ bytes }) => bytes);
    const size = parts.reduce((sum, part) => sum + part.length, 0);
    const wav = new Uint8Array(44 + size);
    const view = new DataView(wav.buffer);
    const ascii = (offset, text) => [...text].forEach((char, i) => view.setUint8(offset + i, char.charCodeAt(0)));
    ascii(0, "RIFF");
    view.setUint32(4, 36 + size, true);
    ascii(8, "WAVEfmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, 1, true); // mono
    view.setUint32(24, RATE, true);
    view.setUint32(28, RATE * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    ascii(36, "data");
    view.setUint32(40, size, true);
    let offset = 44;
    for (const part of parts) {
      wav.set(part, offset);
      offset += part.length;
    }
    return toBase64(wav);
  }
}

/** Average strength of 16-bit sound. */
function loudness(bytes) {
  const samples = new Int16Array(bytes.buffer, bytes.byteOffset, bytes.length >> 1);
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  return Math.sqrt(sum / samples.length);
}

export function toBase64(bytes) {
  let text = "";
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(text);
}

/** One live translation direction. Reconnects by itself until stopped. */
export class Session {
  socket = null; // set only while ready to receive sound
  waiting = [];
  failures = 0;
  connecting = false;
  stopped = false;

  /** `on` has: row, close, voice, ready, reconnecting, fail, and optionally heard(language, foreign). */
  constructor(service, direction, on) {
    this.service = service;
    this.direction = direction; // { from, to, voice }, such as { from: "ja", to: "en" }
    this.on = on;
    this.onlyWritten = isOnlyWritten([direction.from, direction.to]);
    this.transcript = new Transcript(direction.from, direction.to, on.row, (row) => {
      this.#newWords(row); // long speech closes its line as soon as the words are final
      on.close(row);
    });
    this.#connect();
  }

  /** `recording` already holds the chunk. It tells when somebody stops talking. */
  send(chunk, recording) {
    if (this.onlyWritten && recording) this.#watchPause(recording);
    if (this.socket?.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify({ realtimeInput: { audio: { data: chunk, mimeType: `audio/pcm;rate=${RATE}` } } }));
    } else {
      this.waiting.push(chunk);
      if (this.waiting.length > MAX_WAITING) this.waiting.shift();
    }
  }

  #soundFrom; // when the speech that goes on now began
  #finished; // when the speech before the latest pause began
  #spokenAt; // when somebody was last heard, until the recognizer was told about the pause

  /** Google waits long before it calls a sentence finished. Next to machines nothing is noticed, and it waits as usual. */
  #watchPause(recording) {
    if (recording.isSpeaking(1)) {
      if (!this.#spokenAt) this.#soundFrom = Date.now();
      this.transcript.spokenAt = this.#spokenAt = Date.now();
    }
    const talking = Date.now() - this.#soundFrom;
    const pause = BREATHS.find(({ after }) => talking > after)?.chunks ?? PAUSE_CHUNKS;
    if (!this.#spokenAt || recording.isSpeaking(pause) || this.socket?.readyState !== WebSocket.OPEN) return;
    this.#spokenAt = undefined;
    this.#finished = this.#soundFrom;
    this.socket.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }));
  }

  /** Final words arrived for `row`. */
  #newWords(row) {
    if (!this.onlyWritten || !row?.source || row.live === row.source) return;
    row.times = { spoken: this.transcript.spokenAt, words: Date.now() };
    row.live = row.source;
    row.soundFrom ??= this.#finished;
    this.#translateFirst(row);
  }

  #quick({ from, target }, heard) {
    return this.service.check({ from, target, heard, audio: "", context: "", quick: true }).then(({ translation }) => translation, () => "");
  }

  /** While somebody goes on talking, translates the sentences that are over. Each new sentence asks once. */
  async #translateSoFar(row) {
    const [sentences = ""] = (row.source + row.interim).match(/^.*[.!?]["'”’)]*(?=\s+\S)/s) ?? [];
    if (sentences.length <= (row.soFar ?? 0)) return;
    row.soFar = sentences.length;
    const translation = await this.#quick(row, sentences);
    // Once the words are final, all of them are translated together.
    if (!translation || !row.interim || row.soFar !== sentences.length) return;
    Object.assign(row, { translation, partial: true });
    this.on.row(row);
  }

  /** A first translation from the words alone, in about a second. The second check replaces it. */
  async #translateFirst(row) {
    const { source } = row;
    const translation = await this.#quick(row, source);
    if (!translation || row.checked || row.source !== source || row.interim) return;
    Object.assign(row, { translation, partial: false });
    row.times.first = Date.now();
    this.on.row(row);
  }

  /** Its last words may still arrive, unless `atOnce`. */
  stop(atOnce = false) {
    this.stopped = true;
    const { socket, newest } = this;
    if (newest !== socket) newest?.close();
    if (!socket) return;
    if (atOnce) return socket.close();
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }));
    setTimeout(() => socket.close(), LAST_WORDS_MS);
  }

  async #connect() {
    if (this.connecting || this.stopped) return;
    this.connecting = true;
    try {
      const token = await this.service.pass(this.direction);
      if (!this.stopped) this.#open(token);
    } catch (error) {
      this.connecting = false;
      if (error instanceof SignInError) this.on.fail(error);
      else this.#retry(error.message);
    }
  }

  #open(token) {
    const socket = (this.newest = new WebSocket(`${SOCKET_URL}?access_token=${encodeURIComponent(token)}`));
    socket.binaryType = "arraybuffer";
    setTimeout(() => this.connecting && this.newest === socket && socket.close(), ANSWER_MS); // then it tries again
    // The real settings are locked inside the pass; the protocol still needs a first message.
    socket.onopen = () => socket.send(JSON.stringify({ setup: {} }));
    socket.onmessage = ({ data }) => {
      this.#receive(socket, JSON.parse(typeof data === "string" ? data : new TextDecoder().decode(data)));
    };
    socket.onclose = ({ reason }) => {
      if (this.newest === socket) this.connecting = false;
      if (this.socket === socket) this.socket = null;
      else if (this.newest !== socket) return; // an old connection that was already replaced
      this.#retry(reason);
    };
  }

  #receive(socket, message) {
    if (message.setupComplete) {
      const old = this.socket;
      this.socket = socket;
      this.connecting = false;
      this.failures = 0;
      for (const chunk of this.waiting.splice(0)) this.send(chunk);
      if (old) setTimeout(() => old.close(), LAST_WORDS_MS);
      this.on.ready();
    }
    // Google ends each connection after about 10 minutes and warns first.
    if (message.goAway) this.#connect();

    const content = message.serverContent;
    if (!content) return;
    const { inputTranscription: heard, interimInputTranscription: interim, outputTranscription: translated } = content;
    if (interim?.text) {
      this.transcript.addInterim(interim.text, interim.languageCode);
      if (this.onlyWritten && this.transcript.row?.interim) this.#translateSoFar(this.transcript.row);
    }
    if (heard?.text) {
      this.transcript.addSource(heard.text, heard.languageCode);
      this.#newWords(this.transcript.row);
      this.on.heard?.(this.transcript.heard, this.transcript.foreign);
    }
    if (translated?.text) this.transcript.addTranslation(translated.text);
    for (const part of content.modelTurn?.parts ?? []) {
      if (part.inlineData && this.transcript.active && !this.transcript.foreign) this.on.voice(part.inlineData.data);
    }
  }

  async #retry(reason) {
    if (this.stopped) return;
    if (++this.failures >= MAX_FAILURES) {
      this.on.fail(new Error(reason || "The connection was lost."));
      return;
    }
    if (!this.socket) this.on.reconnecting();
    await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** (this.failures - 1)));
    this.#connect();
  }
}

const CONTEXT_ROWS = 4; // lines just before, for who and what is meant
const EARLIER_ROWS = 16; // and older ones, for the words and the topic

const isOnlyLaughs = (text) => !/\p{L}/u.test(text.replace(/[笑泣]/g, ""));
/**
 * Several words that are not written-out laughs, such as "haha". The speech recognizer used for Bisaya rarely
 * makes up a sentence, but the check once turned a real "How are you?" into a laugh (2027-01-02).
 */
const isSpeech = (text) => (text.match(/\p{L}+/gu) ?? []).filter((word) => !/^([bh]?[aeiou]*h[aeiou]+h?)+$/iu.test(word)).length > 1;

/** Checks finished rows against the recording. Keeps recent rows as context. */
export class Checker {
  history = [];

  constructor(service, recording) {
    this.service = service;
    this.recording = recording;
  }

  /**
   * Where the recording of a row ends. The live model often never writes a short last Tagalog sentence,
   * so the clip has to go on until now instead of stopping at the last written word.
   */
  #end(row) {
    return row.from === "fil" ? Date.now() : row.heardAt;
  }

  /** Improves `row` in place. Returns false when the live version has to stay. */
  async improve(row) {
    const lines = this.history.map(({ source, translation }) => `${source} => ${translation}`);
    const context = lines.slice(-CONTEXT_ROWS).join("\n").slice(-4000);
    const earlier = lines.slice(-CONTEXT_ROWS - EARLIER_ROWS, -CONTEXT_ROWS).join("\n").slice(-4000);
    const remember = () => (this.history = [...this.history, row].slice(-CONTEXT_ROWS - EARLIER_ROWS));
    if (!row.foreign) remember();
    try {
      const { source, translation, recognized } = await this.service.check({
        from: row.from,
        target: row.target,
        audio: row.soundFrom
          ? this.recording.clip(row.soundFrom, this.#end(row), SHORT_LEAD_MS) // without the sentence before
          : this.recording.clip(row.startedAt, this.#end(row)),
        heard: row.source,
        live: row.foreign || row.partial ? "" : row.translation,
        foreign: row.foreign || undefined,
        context,
        earlier,
      });
      if (!source || !translation) return false;
      if (row.times && isOnlyLaughs(source) && isSpeech(row.source)) return false;
      if (row.times) {
        Object.assign(row, { first: row.translation, recognized });
        row.times.checked = Date.now();
      }
      Object.assign(row, { source, translation, partial: false, checked: true });
      if (row.foreign) remember();
      return true;
    } catch {
      return false; // over the free limit or offline
    }
  }
}
