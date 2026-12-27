// How the second check decides when the sound alone is not clear enough.

export const KANA = `Write Japanese speech in hiragana only, sound by sound, such as ぱんちはかえないとだめ. Kanji would already be a choice between words, and that choice comes later.`;

export const DOUBTS = `"doubts": compare "sounds" with the rough transcript. List each word that differs, was partly covered by noise, or could be another word that sounds alike, as "sound: possible words -> choice, sure or not sure". Choose the word that fits the sound best. When two words fit it, choose by the earlier lines and the sentence. A word is "not sure" when neither settles it, or when the choice makes little sense in the sentence. Write "none" when everything is clear.`;

export const ALIKE = `Words that sound alike: "source" must follow "sounds". かえない and かえて are 変える (change), かわない and かって are 買う (buy). The rough transcript often writes 買わない where かえない was said. Tools, dies, punches, settings, programs, sizes and dates in use are changed. Things out of stock, ordered or priced are bought.`;

export const LOUD = `Loud places: machines, traffic or a crowd can cover parts of words, and the rough transcript then often holds words that sound similar but make no sense together. Never smooth this over. Put every word that is "not sure" in "doubts" in double square brackets, in "source" and in "translation". In a loud recording, do this for numbers and names above all.`;
