// Reads finished translations aloud with Google's conversation model. Used where the live translation has no
// voice of its own (see isOnlyWritten in languages.js). The model is told to read, never to answer (worker/reader.js).

import { SOCKET_URL } from "../live.js";

const MAX_FAILURES = 5;

export class Reader {
  #socket; // set only while it can read
  #waiting = []; // lines that came before the connection was ready
  #failures = 0;
  #stopped = false;

  /** `voice(data)` gets the sound: base64, 24 kHz, 16-bit, mono. */
  constructor(service, direction, voice) {
    this.service = service;
    this.direction = direction;
    this.voice = voice;
    this.#connect();
  }

  read(text) {
    if (!this.#socket) return this.#waiting.push(text);
    this.#socket.send(JSON.stringify({ realtimeInput: { text: `«${text}»` } }));
  }

  stop() {
    this.#stopped = true;
    this.#socket?.close();
  }

  async #connect() {
    const token = await this.service.pass({ ...this.direction, reader: true }).catch(() => null);
    if (this.#stopped) return;
    if (!token) return this.#retry();
    const socket = new WebSocket(`${SOCKET_URL}?access_token=${encodeURIComponent(token)}`);
    socket.binaryType = "arraybuffer";
    socket.onopen = () => socket.send(JSON.stringify({ setup: {} }));
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(typeof data === "string" ? data : new TextDecoder().decode(data));
      if (message.setupComplete) {
        if (this.#stopped) return socket.close();
        this.#socket = socket;
        this.#failures = 0;
        for (const text of this.#waiting.splice(0)) this.read(text);
      }
      if (this.#stopped) return;
      for (const { inlineData } of message.serverContent?.modelTurn?.parts ?? []) if (inlineData) this.voice(inlineData.data);
    };
    socket.onclose = () => {
      this.#socket = undefined;
      this.#retry();
    };
  }

  #retry() {
    if (this.#stopped || ++this.#failures >= MAX_FAILURES) return;
    setTimeout(() => this.#stopped || this.#connect(), 1000 * 2 ** (this.#failures - 1));
  }
}
