// How the second check tells apart Japanese words that sound alike.

export const KANA = `Write Japanese speech in hiragana only, sound by sound, such as ぱんちはかえないとだめ. Kanji would already be a choice between words, and that choice comes later.`;

export const ALIKE = `Words that sound alike: "source" must follow "sounds", not the rough transcript. かえない and かえて are 変える (change), かわない and かって are 買う (buy). The rough transcript often writes 買わない where かえない was said. When the sound does not settle it, the earlier lines and the sentence decide: tools, dies, punches, settings, programs, sizes and dates in use are changed; things out of stock, ordered or priced are bought. When nothing settles it, put the more likely word in [[ ]].`;
