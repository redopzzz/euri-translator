// Reads finished translations aloud with Google's conversation model. Used where the live translation has no
// voice of its own (see isOnlyWritten in languages.js). The model is told to read, never to answer (worker/reader.js).

import { SOCKET_URL } from "../live.js";

const MAX_FAILURES = 5;
const SILENT_MS = 4000; // no sound this long after a line was sent: try the other way to send it
const MAX_TRIES = 4; // for one line: both ways, then both again with a new connection
const LONGEST_MS = 20000; // a line that never ends must not hold back the next ones

// Google documents both ways to give the model text. Which one makes it speak is tried out with the first line.
const WAYS = [
  (text) => ({ realtimeInput: { text } }),
  (text) => ({ clientContent: { turns: [{ role: "user", parts: [{ text }] }], turnComplete: true } }),
];

export class Reader {
  problem = ""; // why nothing is heard, for the report
  heard = 0; // lines that were read
  #socket; // set only while it can read
  #lines = []; // the first one is being read, once `#sent` is set
  #sent = false;
  #speaking = false;
  #way = 0;
  #tries = 0; // of the first line, without any sound
  #timer;
  #failures = 0;
  #stopped = false;

  /**
   * `voice(data)` gets the sound: base64, 24 kHz, 16-bit, mono. `done()` is called when a line is over.
   * `direction` may also choose a voice, and `reader: "angry"` or another feeling of worker/feelings.js.
   */
  constructor(service, direction, voice, done = () => {}) {
    this.service = service;
    this.direction = direction;
    this.voice = voice;
    this.done = done;
    this.#connect();
  }

  get state() {
    const connection = this.#socket ? "connected" : this.gaveUp ? "gave up" : "not connected";
    return `${connection}, ${this.heard} read, ${this.#lines.length} waiting${this.problem && `, last problem: ${this.problem}`}`;
  }

  get gaveUp() {
    return this.#failures >= MAX_FAILURES;
  }

  /** One line after the other: a new text would cut off the one being spoken. */
  read(text) {
    this.#lines.push(text);
    this.#next();
  }

  stop() {
    this.#stopped = true;
    clearTimeout(this.#timer);
    this.#socket?.close();
  }

  #next() {
    if (!this.#socket || this.#sent || !this.#lines.length) return;
    this.#sent = true;
    this.#speaking = false;
    this.#socket.send(JSON.stringify(WAYS[this.#way](`«${this.#lines[0]}»`)));
    this.#timer = setTimeout(() => this.#silent(), SILENT_MS);
  }

  #silent() {
    this.problem = `no sound after ${SILENT_MS / 1000} s, way ${this.#way + 1}`;
    this.#way = 1 - this.#way;
    this.#sent = false;
    if (++this.#tries === MAX_TRIES) return this.#done();
    if (this.#tries === WAYS.length) this.#renew();
    else this.#next();
  }

  /** Once a connection was open and said nothing to either way (2027-01-02). */
  #renew() {
    const old = this.#socket;
    this.#socket = undefined;
    old.onmessage = old.onclose = null;
    old.close();
    this.#connect();
  }

  /** The first line is over. */
  #done() {
    clearTimeout(this.#timer);
    this.#lines.shift();
    this.#sent = false;
    this.#tries = 0;
    this.done();
    this.#next();
  }

  #sound(data) {
    if (this.#sent && !this.#speaking) {
      this.#speaking = true;
      this.heard++;
      this.#failures = 0;
      clearTimeout(this.#timer);
      this.#timer = setTimeout(() => this.#done(), LONGEST_MS);
    }
    this.voice(data);
  }

  async #connect() {
    let token;
    try {
      token = await this.service.pass({ reader: true, ...this.direction });
    } catch (error) {
      return this.#retry(error.message);
    }
    if (this.#stopped) return;
    const socket = new WebSocket(`${SOCKET_URL}?access_token=${encodeURIComponent(token)}`);
    socket.binaryType = "arraybuffer";
    socket.onopen = () => socket.send(JSON.stringify({ setup: {} }));
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(typeof data === "string" ? data : new TextDecoder().decode(data));
      if (this.#stopped) return socket.close();
      if (message.setupComplete) {
        this.#socket = socket;
        this.#next();
      }
      const content = message.serverContent;
      for (const { inlineData } of content?.modelTurn?.parts ?? []) if (inlineData) this.#sound(inlineData.data);
      if (content?.turnComplete && this.#speaking && this.#sent) this.#done();
    };
    socket.onclose = ({ code, reason }) => {
      this.#socket = undefined;
      clearTimeout(this.#timer);
      const cut = this.#speaking && this.#sent; // its start was heard already, so it is not read again
      if (cut) this.#lines.shift();
      this.#sent = false;
      if (cut) this.done();
      this.#retry(`connection closed, ${code} ${reason}`.trim());
    };
  }

  #retry(problem) {
    if (this.#stopped) return;
    this.problem = problem;
    if (++this.#failures >= MAX_FAILURES) {
      for (const _ of this.#lines.splice(0)) this.done(); // nobody should wait for them
      return;
    }
    setTimeout(() => this.#stopped || this.#connect(), 1000 * 2 ** (this.#failures - 1));
  }
}
