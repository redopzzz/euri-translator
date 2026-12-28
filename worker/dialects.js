// Dialect words that look like ordinary Japanese words but mean something else, one per line:
// word (region): meaning, not ordinary meaning. Words that only exist in a dialect are not needed here:
// the model knows them. Partly checked 2026-12-28 against core.ac.uk/download/291368337.pdf.

export const DIALECTS = `
ほかす, ほかしといて, ほる (Kansai): to throw away; not 他, not to leave it alone
なおす, なおしといて (Kansai, Kyushu), about things that are not broken: to put away, to put back; not to repair
投げる, 投げといて (Hokkaido, Tohoku), about rubbish: to throw away
えらい (Chubu, Kansai, Chugoku), about one's own body or a hard day: exhausted, tough; えらい + adjective: very
こわい (Hokkaido, Tohoku), about one's own body: exhausted; not scared
鍵をかう, 鍵かって, 鍵かっといて (Chubu): to lock; not 買う, unless a new key is needed
つる, 机をつって (Nagoya): to lift and carry a desk together
さら, さらの (Kansai): brand new; not a plate
めげる, めげた (Chugoku, Shikoku), about things: to be broken
たいぎい (Hiroshima): it's a bother, I can't be bothered
冷やす (northern Kanto), about dishes or rice: to soak in water
落ちる (Tohoku), about a bus or train: to get off
自分 (Kansai), asking the other person: you
いける？ (Kansai, Shikoku): are you all right?
ほっといて (Kansai), about rubbish: throw it away; otherwise leave it, leave me alone`.trim();
