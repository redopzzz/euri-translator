// How the second check tells apart Japanese words that sound alike.

export const KANA = `Write Japanese speech in hiragana only, sound by sound, such as てんきがよくなった. Kanji would already be a choice between words, and that choice comes later.`;

export const ALIKE = `Words that sound alike: "source" follows "sounds", not the rough transcript. In particular, かえない, かえなくて and かえて are 変える (change), while かわない, かわなくて and かって are 買う (buy). The rough transcript confuses the two in both directions, and tools, parts and dates can be either changed or bought, so listen to the recording once more for え or わ. Only when the sound does not settle it, decide by the earlier lines and the rest of the sentence.`;

const ALIKE_WORDS = /(?<change>[変替換]え)|(?<canBuy>買え)|(?<buy>買[わっいうお])/g;
const kinds = (text) => [...text.matchAll(ALIKE_WORDS)].map(({ groups }) => Object.keys(groups).find((name) => groups[name]));

/** Whether the rough transcript has a word that the hints are about. In other sentences they caused mistakes. */
export const soundsAlike = (heard) => kinds(heard).length > 0;

/** Marks 変える and 買う as unsure where the rough transcript and the second check heard different ones. */
export function markAlike(heard, source) {
  const [first, second] = [kinds(heard), kinds(source)];
  if (first.length !== second.length) return source;
  let i = 0;
  return source.replace(ALIKE_WORDS, (word) => (first[i] === second[i++] ? word : `[[${word}]]`)).replace(/\[\[([^\]]*)\[\[([^\]]*)\]\]([^\]]*)\]\]/g, "[[$1$2$3]]");
}
