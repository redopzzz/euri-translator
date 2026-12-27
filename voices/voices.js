// Shows who said each line: "Person 1", "Person 2", or the name of a person saved on this device.
// Voices are compared on this device only. Voiceprints are never sent anywhere.

import { maleScore } from "./male-female.js";
import { Timeline } from "./timeline.js";

const SAVED_KEY = "translator-people";
const KNOWN = 0.6; // at least this similar to a saved voice, so that strangers rarely get a name
const PIECES_TO_SAVE = 3; // pieces of speech (up to 3 s each) needed to save a voice

export class Voices {
  timeline = new Timeline();
  people = new Map(); // person -> { count, print }
  numbers = new Map(); // person -> the number shown on screen
  saved = JSON.parse(localStorage.getItem(SAVED_KEY) ?? "[]"); // { name, print, voice }, where voice is "man", "woman" or not set

  /** `onChange` runs when lines may have a new speaker. */
  constructor(onChange) {
    this.onChange = onChange;
    this.worker = new Worker(new URL("worker.js", import.meta.url), { type: "module" });
    this.worker.onerror = () => this.stop(); // for example an old browser: everything else keeps working
    this.worker.onmessage = ({ data }) => {
      if (data.failed) return this.stop();
      this.timeline.pieces = data.pieces;
      this.people = new Map(data.people.map((entry) => [entry.person, entry]));
      onChange();
    };
  }

  /** Takes 100 ms of microphone sound that ended at `time`. */
  add(samples, time) {
    this.worker?.postMessage({ samples, time }); // copied, because the caller still needs it
  }

  stop() {
    this.worker?.terminate();
    this.worker = null;
  }

  measure(row) {
    if (row.words) this.timeline.measure(row.words[0], row.words.previous);
  }

  /** The speaker of each row as { person, number, name }, or null when not clear. */
  speakers(rows) {
    const found = rows.map((row) => {
      // Lines from long ago keep their speaker: their sound is no longer in the list.
      if (row.words && !this.timeline.covers(row.words)) return row.person ?? null;
      return (row.person = this.timeline.who(row.words ?? []));
    });
    for (const person of found) {
      if (person !== null && !this.numbers.has(person)) this.numbers.set(person, this.numbers.size + 1);
    }
    return found.map((person) => person && { person, number: this.numbers.get(person), name: this.nameOf(person) });
  }

  /** "man" or "woman": the voice that fits whoever said this row. Null when nobody was heard yet. */
  voiceFor({ words = [] }) {
    const person = this.timeline.who(words);
    const chosen = this.savedAs(person)?.voice;
    if (chosen) return chosen;
    const known = this.people.get(person); // all speech of a person says more than one line
    const score = known ? maleScore(known.print) : (this.timeline.male(words) ?? this.timeline.pieces.at(-1)?.male);
    return score === undefined ? null : score > 0 ? "man" : "woman";
  }

  nameOf(person) {
    return this.savedAs(person)?.name ?? null;
  }

  /** The saved voice that this person has, or null. */
  savedAs(person) {
    const entry = this.people.get(person);
    if (!entry) return null;
    let best = { similarity: KNOWN, saved: null };
    for (const saved of this.saved) {
      const similarity = saved.print.reduce((sum, value, i) => sum + value * entry.print[i], 0);
      if (similarity >= best.similarity) best = { similarity, saved };
    }
    return best.saved;
  }

  canSave(person) {
    return (this.people.get(person)?.count ?? 0) >= PIECES_TO_SAVE;
  }

  /** Remembers this voice as `name`. `old` is the name it had before. `voice` is "man", "woman" or "". */
  save(person, name, old, voice) {
    const print = Array.from(this.people.get(person).print, (value) => Math.round(value * 1e4) / 1e4);
    this.#store([...this.saved.filter((entry) => entry.name !== name && entry.name !== old), { name, print, ...(voice && { voice }) }]);
  }

  forget(name) {
    this.#store(this.saved.filter((entry) => entry.name !== name));
  }

  #store(saved) {
    this.saved = saved;
    localStorage.setItem(SAVED_KEY, JSON.stringify(saved));
    navigator.storage?.persist?.(); // asks the browser not to clear it when the site is not used for a while
    this.onChange();
  }
}
