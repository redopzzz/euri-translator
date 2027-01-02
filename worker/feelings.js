// Feelings: how something is said, as one word. On trial in eval/feelings.html, between Japanese and English only.
// The app does not ask for it.

export const CALM = "calm"; // also when it is not clear
export const FEELINGS = ["happy", "angry", "sad", "surprised", "joking", "unsure"];
const TRIED = ["ja", "en"];

export const isTried = ({ from, target }) => TRIED.includes(from) && TRIED.includes(target);

/** What the second check is told about the field "feeling". */
export const FEELING = `"feeling": how the speaker sounds in the part to translate, as one of these words: ${[CALM, ...FEELINGS].join(", ")}. Judge the voice first: loudness, pitch, speed, trembling, sighs, laughing. Then see whether the words fit it. "joking" is teasing, sarcasm or not meaning it seriously; "unsure" is hesitating or doubting. Serious, tired, polite, hurried or loud speech is not a feeling. Words about something sad or bad, said in an ordinary voice, are ${CALM}. Most speech is ${CALM}: choose another word only when anybody listening would clearly hear it.`;

/** Any feeling the model names that the app should show, or "". */
export const shown = (feeling) => (FEELINGS.includes(feeling) ? feeling : "");

/** What the voice that reads aloud is told. */
export const SPEAK = `
Before the line there may be one word in round brackets, such as (angry): how the person who said it sounded. Never say that word. Let your voice carry that feeling as a good interpreter would, clear but not exaggerated, and keep every word of the line. With (joking), sound playful; with (unsure), hesitant. Without such a word, speak calmly.`;
