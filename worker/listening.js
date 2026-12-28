// How the second check tells apart Japanese words that sound alike.

/** A field of its own: writing the whole sentence in hiragana made the model lose other words, such as パンチ. */
export const VERB = `"verb": the rough transcript has 変える or 買う, which are often confused, in both directions. Listen once more to only that word, and write what you hear in hiragana with its ending, such as かえない (from 変える, change) or かわない (from 買う, buy). With several such words, write each, in order. Tools, parts and dates can be either changed or bought, so go by え or わ in the recording. Only when the sound does not settle it, decide by the earlier lines and the rest of the sentence. "sounds" and "source" use the word written here, and "translation" follows it.`;

const ALIKE_WORDS = /(?<change>[変替換]え)|(?<canBuy>買え)|(?<buy>買[わっいうお])/g;
const kinds = (text) => [...text.matchAll(ALIKE_WORDS)].map(({ groups }) => Object.keys(groups).find((name) => groups[name]));

/** Whether the rough transcript has a word that the hints are about. In other sentences they caused mistakes. */
export const soundsAlike = (heard) => kinds(heard).length > 0;

// The endings where the two verbs sound different: [how 変える sounds, how 買う sounds, 変える written, 買う written].
const PAIRS = [
  ["かえな", "かわな", "変えな", "買わな"],
  ["かえて", "かって", "変えて", "買って"],
  ["かえた", "かった", "変えた", "買った"],
  ["かえよう", "かおう", "変えよう", "買おう"],
  ["かえま", "かいま", "変えま", "買いま"],
];
const FORMS = /[変替換]え(?:な|て|た|よう|ま)|買(?:わな|って|った|おう|いま)/g;
const kana = (word) => word.replace(/[変替換買]/, "か");
const isChange = (word) => !word.startsWith("買");

/**
 * Asks only which of the two words is spoken, with a gap where the rough transcript has one of them: one question per gap.
 * The model must not see the words: it repeats what it reads, also when the recording says something else.
 * With two gaps in one question it lets one answer decide the other, so each question shows only its own part of the sentence.
 */
export function verbQuestions(audio, heard) {
  const parts = heard.split(/(?<=[、。？！?!\n])/);
  return parts.flatMap((part) =>
    [...part.matchAll(FORMS)].map(({ 0: word, index }) => {
      const [change, buy] = PAIRS.find((pair) => pair.includes(kana(word)));
      const gapped = `${part.slice(0, index)}＿＿${part.slice(index + word.length)}`.replace(FORMS, "…").trim();
      const question = `Part of this Japanese recording, with a gap: ${gapped}\n\nListen to the recording. What is spoken in the gap, ${change} or ${buy}? Go by the sound alone, not by which word is likelier.`;
      return {
        contents: [{ role: "user", parts: [{ inlineData: { mimeType: "audio/wav", data: audio } }, { text: question }] }],
        generationConfig: {
          thinkingConfig: { thinkingLevel: "LOW" },
          responseMimeType: "application/json",
          responseSchema: { type: "OBJECT", properties: { gap: { type: "STRING", enum: [change, buy] } }, required: ["gap"] },
        },
      };
    }),
  );
}

/** Puts the words that were heard, one per gap, into the rough transcript. */
export function withVerbs(heard, sounds) {
  let gap = 0;
  return heard.replace(FORMS, (word) => {
    const [change, buy, changing, buying] = PAIRS.find((pair) => pair.includes(kana(word)));
    const sound = sounds[gap++];
    if (sound === change) return isChange(word) ? word : changing;
    return sound === buy ? buying : word;
  });
}

/** Marks 変える and 買う as unsure where the rough transcript and the second check heard different ones. With `always`, everywhere. */
export function markAlike(heard, source, always = false) {
  const [first, second] = [kinds(heard), kinds(source)];
  if (!always && first.length !== second.length) return source;
  let i = 0;
  return source.replace(ALIKE_WORDS, (word) => (first[i] === second[i++] && !always ? word : `[[${word}]]`)).replace(/\[\[([^\]]*)\[\[([^\]]*)\]\]([^\]]*)\]\]/g, "[[$1$2$3]]");
}
