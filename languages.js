// The languages the app knows, and which of them it translates between.
// Used by the page and by the sign-in service (worker/worker.js).
//
// To add a pair: add its languages here, then its line to PAIRS. The menu, the live text and the
// passes follow from that. How people really talk in a new language belongs in worker/, as in tagalog.js.

import { languageOfWords, shareOfWords } from "./common-words.js";

const JAPANESE = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u;
const KOREAN = /\p{Script=Hangul}/u;
const LATIN = /\p{Script=Latin}/u;

// Codes are the ones Google's live model uses; "fil" is Filipino, the standard form of Tagalog.
//   short: up to this many characters, more may follow ("あれ？どうなった？")
//   long:  characters after which a sentence end closes the row
//   pace:  ms it takes to say one written character
//   again: asks a speaker to repeat
//   laughs, cries: written in a line for these sounds, in pairs without Japanese
//   face:  what a reader of this language sees on their half of the face-to-face view
export const LANGUAGES = {
  ja: { name: "Japanese", script: JAPANESE, short: 15, long: 50, pace: 130, again: "もう一度お願いします",
    face: { hint: "お話しください。翻訳がここに出ます。", unsure: "不確かです", loud: "騒音のため、間違いの可能性あり", unchecked: "未確認", repeat: "もう一度聞く" } },
  en: { name: "English", script: LATIN, short: 40, long: 130, pace: 65, again: "Could you say that again, please?", laughs: "laughs", cries: "cries",
    face: { hint: "Just speak. The translation appears here.", unsure: "Not sure", loud: "Loud here, may be wrong", unchecked: "Not checked", repeat: "Say it again" } },
  fil: { name: "Tagalog", script: LATIN, short: 40, long: 130, pace: 65, again: "Puwede po bang pakiulit?", laughs: "tumatawa", cries: "umiiyak",
    face: { hint: "Magsalita lang po. Dito lalabas ang salin.", unsure: "Hindi sigurado", loud: "Maingay dito, baka mali", unchecked: "Hindi pa nasusuri", repeat: "Ipaulit" } },
  id: { name: "Indonesian", script: LATIN, short: 40, long: 130, pace: 65, again: "Maaf, bisa tolong diulang sekali lagi?", laughs: "tertawa", cries: "menangis",
    face: { hint: "Silakan bicara. Terjemahannya muncul di sini.", unsure: "Kurang yakin", loud: "Berisik di sini, mungkin salah", unchecked: "Belum diperiksa", repeat: "Minta ulangi" } },
  // Cebuano. Google's live translation does not know it, see isOnlyWritten.
  ceb: { name: "Bisaya", script: LATIN, short: 40, long: 130, pace: 65, again: "Palihug usba og sulti?", laughs: "nikatawa", cries: "nihilak",
    face: { hint: "Sulti lang. Dinhi mugawas ang hubad.", unsure: "Dili sigurado", loud: "Saba dinhi, basin sayop", unchecked: "Wala pa masusi", repeat: "Ipausab" } },
  ko: { name: "Korean", script: KOREAN, short: 18, long: 60, pace: 130, again: "죄송하지만 다시 한번 말씀해 주시겠어요?", laughs: "웃음", cries: "울음",
    face: { hint: "편하게 말씀하세요. 번역이 여기에 나와요.", unsure: "확실하지 않아요", loud: "주변이 시끄러워 틀릴 수 있어요", unchecked: "확인 안 됨", repeat: "다시 말해 달라고 하기" } },
};

// In the face-to-face view, the half at the bottom of the phone is always in the second language of a pair.
export const PAIRS = [
  ["ja", "en"],
  ["ja", "fil"],
  ["id", "en"],
  ["ceb", "en"],
  ["ko", "en"],
  ["fil", "en"],
];

/** Pairs that are still being tested: the menu shows them only with ?trial at the end of the address. */
export const TRIAL_PAIRS = ["fil-en"];

/** The pair these two languages belong to, in either order, or undefined. */
export const findPair = (from, to) => PAIRS.find((pair) => from !== to && pair.includes(from) && pair.includes(to));

/**
 * True when the live model cannot translate this pair. Google's live speech recognizer then writes down what is
 * said, and the translation comes only from the second check. The voice comes from voices/reader.js.
 */
export const isOnlyWritten = (pair) => pair.includes("ceb");

/** True when letters cannot tell the pair's languages apart. Then whole sentences are needed, not single words. */
export const sharesLetters = ([a, b]) => LANGUAGES[a].script === LANGUAGES[b].script;

/**
 * Which language of `pair` was spoken, or null when the text gives no clue (such as "…").
 * `code` is what the live model thinks it heard. It is only a hint: it can name a third language.
 */
export function detectLanguage(text, code = "", pair = PAIRS[0]) {
  if (!/[\p{L}\p{N}]/u.test(text)) return null; // only punctuation
  // People mix English words into Japanese and Korean, so one letter of their own is enough.
  const own = pair.find((language) => LANGUAGES[language].script !== LATIN && LANGUAGES[language].script.test(text));
  if (own) return own;
  // The live model's code names the wrong one more easily when speakers mix the two, so words come first.
  const spoken = sharesLetters(pair) ? languageOfWords(text, pair) : null;
  if (spoken) return spoken;
  const named = pair.find((language) => code.split("-")[0] === language);
  if (named) return named;
  // Bisaya and Tagalog are sometimes taken for a language that sounds alike.
  if (code && sharesLetters(pair)) {
    const mistaken = pair.find((language) => language === "ceb" || language === "fil");
    if (mistaken) return mistaken;
  }
  // Without a usable code, letters decide, unless both languages are written with the same ones.
  const possible = pair.filter((language) => LANGUAGES[language].script.test(text));
  return possible.length === 1 ? possible[0] : null;
}

// Letters that only Vietnamese has. No language of the app uses them.
const VIETNAMESE = /[ăđơư\u1EA0-\u1EF9]/i;
const MIN_WORDS = 3; // fewer say too little about the language
const MIN_SHARE = 0.15; // English sentences have far more everyday words than this

/**
 * True when `text` is clearly in none of the languages of `pair`. The live model writes speech it does not
 * know, or hears badly, in another language, and then translates that.
 */
export function isForeign(text, code = "", pair = PAIRS[0]) {
  const words = text.match(/\p{L}[\p{L}\p{M}'’-]*/gu) ?? [];
  const other = (word) => VIETNAMESE.test(word) || !pair.some((language) => LANGUAGES[language].script.test(word) || LATIN.test(word));
  // One foreign name in a sentence is fine.
  const strange = words.filter(other).length;
  if (strange && strange * 3 >= words.length) return true;
  // Without such letters, both the code and the words must say so: the code alone is wrong too often.
  // Tagalog and Bisaya are often written down as nonsense, which the second check repairs.
  if (!code || pair.includes(code.split("-")[0]) || pair.includes("fil") || pair.includes("ceb")) return false;
  if (pair.some((language) => LANGUAGES[language].script !== LATIN && LANGUAGES[language].script.test(text))) return false;
  return words.length >= MIN_WORDS && shareOfWords(text, pair) < MIN_SHARE;
}
