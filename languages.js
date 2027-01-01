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
//   face:  what a reader of this language sees on their half of the face-to-face view
export const LANGUAGES = {
  ja: { name: "Japanese", script: JAPANESE, short: 15, long: 50, pace: 130, again: "もう一度お願いします",
    face: { hint: "お話しください。翻訳がここに出ます。", unsure: "不確かです", loud: "騒音のため、間違いの可能性あり", unchecked: "未確認", repeat: "もう一度聞く" } },
  en: { name: "English", script: LATIN, short: 40, long: 130, pace: 65, again: "Could you say that again, please?",
    face: { hint: "Just speak. The translation appears here.", unsure: "Not sure", loud: "Loud here, may be wrong", unchecked: "Not checked", repeat: "Say it again" } },
  fil: { name: "Tagalog", script: LATIN, short: 40, long: 130, pace: 65, again: "Puwede po bang pakiulit?",
    face: { hint: "Magsalita lang po. Dito lalabas ang salin.", unsure: "Hindi sigurado", loud: "Maingay dito, baka mali", unchecked: "Hindi pa nasusuri", repeat: "Ipaulit" } },
  id: { name: "Indonesian", script: LATIN, short: 40, long: 130, pace: 65, again: "Maaf, bisa tolong diulang sekali lagi?",
    face: { hint: "Silakan bicara. Terjemahannya muncul di sini.", unsure: "Kurang yakin", loud: "Berisik di sini, mungkin salah", unchecked: "Belum diperiksa", repeat: "Minta ulangi" } },
};

// In the face-to-face view, the half at the bottom of the phone is always in the second language of a pair.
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
