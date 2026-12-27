// The languages the app knows, and which of them it translates between.
// Used by the page and by the sign-in service (worker/worker.js).
//
// To add a pair: add its languages here, then its line to PAIRS. The menu, the live text and the
// passes follow from that. How people really talk in a new language belongs in worker/, as in tagalog.js.

import { languageOfWords } from "./common-words.js";

const JAPANESE = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u;
const LATIN = /\p{Script=Latin}/u;

// Codes are the ones Google's live model uses; "fil" is Filipino, the standard form of Tagalog.
//   short: up to this many characters, more may follow ("あれ？どうなった？")
//   long:  characters after which a sentence end closes the row
//   pace:  ms it takes to say one written character
//   again: asks a speaker to repeat
export const LANGUAGES = {
  ja: { name: "Japanese", script: JAPANESE, short: 15, long: 50, pace: 130, again: "もう一度お願いします" },
  en: { name: "English", script: LATIN, short: 40, long: 130, pace: 65, again: "Could you say that again, please?" },
  fil: { name: "Tagalog", script: LATIN, short: 40, long: 130, pace: 65, again: "Puwede po bang pakiulit?" },
  id: { name: "Indonesian", script: LATIN, short: 40, long: 130, pace: 65, again: "Maaf, bisa tolong diulang sekali lagi?" },
};

export const PAIRS = [
  ["ja", "en"],
  ["ja", "fil"],
  ["id", "en"],
];

/** The pair these two languages belong to, in either order, or undefined. */
export const findPair = (from, to) => PAIRS.find((pair) => from !== to && pair.includes(from) && pair.includes(to));

/** True when letters cannot tell the pair's languages apart. Then whole sentences are needed, not single words. */
export const sharesLetters = ([a, b]) => LANGUAGES[a].script === LANGUAGES[b].script;

/**
 * Which language of `pair` was spoken, or null when the text gives no clue (such as "…").
 * `code` is what the live model thinks it heard. It is only a hint: it can name a third language.
 */
export function detectLanguage(text, code = "", pair = PAIRS[0]) {
  if (!/[\p{L}\p{N}]/u.test(text)) return null; // only punctuation
  if (pair.includes("ja") && JAPANESE.test(text)) return "ja";
  // The live model's code names the wrong one more easily when speakers mix the two, so words come first.
  const spoken = sharesLetters(pair) ? languageOfWords(text, pair) : null;
  if (spoken) return spoken;
  const named = pair.find((language) => code.split("-")[0] === language);
  if (named) return named;
  // Without a usable code, letters decide, unless both languages are written with the same ones.
  const possible = pair.filter((language) => LANGUAGES[language].script.test(text));
  return possible.length === 1 ? possible[0] : null;
}
