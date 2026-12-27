// How the second check tells apart Japanese words that sound alike.

/** A field of its own: writing the whole sentence in hiragana made the model lose other words, such as パンチ. */
export const VERB = `"verb": the rough transcript has 変える or 買う, which are often confused, in both directions. Listen once more to only that word, and write what you hear in hiragana with its ending, such as かえない (from 変える, change) or かわない (from 買う, buy). With several such words, write each, in order. Tools, parts and dates can be either changed or bought, so go by え or わ in the recording. Only when the sound does not settle it, decide by the earlier lines and the rest of the sentence. "sounds" and "source" use the word written here, and "translation" follows it.`;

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
