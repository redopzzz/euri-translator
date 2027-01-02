// How Bisaya (Cebuano) is really spoken, for the second check between Bisaya and English.
// Only general words belong here: this repository is public.
// Written 2027-01-02 by Claude, not yet checked by a Bisaya speaker.

const WORDS = `
karon: now, today; ugma: tomorrow; gahapon: yesterday; ganiha: earlier today; unya: later, then; kagabii: last night; sunod semana: next week
libog: confused, confusing (never lust); langgam: bird (not ant); bukid: mountain (not field); habol: blanket (not chase); pila: how much, how many (not queue)
hilom: quiet; saba: noisy, be quiet; lami: delicious, feels good; lipong: dizzy; kapoy: tired; gutom: hungry; busog: full; uhaw: thirsty; sakit: painful, sick
sulti: speak; ingon: say; tan-aw: look, watch; dungog: hear; sabot: understand; hinumdom: remember; kalimot: forget; hulat: wait; dali: hurry, come here; lakaw: walk, leave
palit: buy; baligya: sell; hatag: give; kuha: get, take; butang: put; abli: open; sira: close (also fish); human: done, after; sugod: start; guba: broken; ayo: repair, or good
dako: big; gamay: small; taas: long, tall, high; mubo: short; bag-o: new, or just now; daan: old; init: hot; bugnaw: cold; lisod: difficult; sayon: easy; paspas: fast; hinay: slow
balay: house; trabaho, trabahoan: work, workplace; kwarta: money; sakyanan: vehicle; pagkaon: food; tubig: water; bata: child; igsuon: brother or sister; bana: husband; asawa: wife
pataka: saying or doing things without thinking; buotan: kind; gwapa, gwapo: pretty, handsome; yawa, piste, atay: swear words, as strong as the speaker means them
bai, bay, dong, day, bes, pre: friendly ways to address someone, normally left out in English`.trim();

/** Takes the place of the facts, work words and casual speech written for Japanese. */
export const bisaya = (spoken, target) => `Bisaya: this is everyday Bisaya (Cebuano) as spoken in the Visayas and Mindanao. It is its own language, not Tagalog, and many words that look like Tagalog mean something else. People mix in English, and sometimes Tagalog, inside one sentence.
${spoken === "ceb" ? `- The rough transcript, and what the speech recognizer heard in the whole recording, were made separately by programs that know Bisaya. Trust them more than your own first impression, above all for numbers and small words. Where they disagree, listen again and choose what makes sense in Bisaya.
- Mixed-in English words are part of the Bisaya speech. Write them in "source" in English spelling, as spoken, and never leave them out. Write Bisaya in its usual Latin spelling, and never change it into Tagalog.
- When you cannot make out what was said, mark the words you guessed with double square brackets. Never make a smooth sentence out of sounds you did not understand.
` : `- Into Bisaya, write what a Bisaya speaker from Cebu or Davao would really say: natural spoken Bisaya, with the English word where people normally use it, above all for technical, computer and office words. Never write Tagalog: use dili, wala, unsa, kinsa, karon, ug, kaayo, not hindi, wala na, ano, sino, ngayon, at, napaka. Use no bookish words. Use the particle man at most once in a sentence, and only where a speaker really would. "Are you good?" and "Are you okay?" are "Okay ra ka?", not "Maayo ka?". "How are you?" stays "Kumusta ka?". "Are you better now?" is "Okay na ka?".
- Use ba only in a question. What someone else said, such as "someone told me that" or "I heard that", is a statement with kuno, never a question.
- The rough transcript is normally right for English. Change it only where the recording clearly says something else, and never add a word to "source" that is not English or a name.
`}- Negation: dili or di (not, will not), wala (did not, there is none), wala pa (not yet), dili na (no longer), ayaw (do not), dili kinahanglan (no need to). "Dili A, B" means not A but B. Listen to these twice, and never lose or add a "not".
- Small words carry meaning: na (already, now) and pa (still, yet) are opposites; kuno (someone else said it), diay (so that is how it is), gyud or jud (really), lagi (insisting), bitaw (true, by the way), unta (I hope, should have), ra or lang (only), tingali, siguro or basin (maybe), kaayo (very), man and ba (tone).
- Time is in the verb: ni-, mi-, na- or gi- (done), nag- or ga- (going on, or was), mo-, mu-, mag-, -on or i- (still to come, or a request).
- Questions: unsa (what), kinsa (who), asa or diin (where), kanus-a (when), ngano (why), giunsa (how was it done), unsaon (how to), pila (how much, how many).
- Siya and niya can be he or she. When it is not known, write they in English. Kami, mi and namo leave out the listener, kita, ta and nato include the listener.
- Numbers: usa 1, duha 2, tulo 3, upat 4, lima 5, unom 6, pito 7, walo 8, siyam 9, napulo 10, napulo'g lima 15, kawhaan 20, katloan 30, kap-atan 40, kalim-an 50, kan-uman 60, kapitoan 70, kawaloan 80, kasiyaman 90, usa ka gatos 100, usa ka libo 1000. Prices, times and dates are often in Spanish, such as alas tres (3 o'clock), singkwenta 50, or in English. Write them all as digits, exactly as heard. Mark a number you are not sure of as a guess.
- Write the meaning and the tone, casual for casual and polite for polite, not a word-for-word version. Leave out fillers such as kuan, ano or kanang.

Words that are often mixed up, as "Bisaya: meaning":
${WORDS}`;
