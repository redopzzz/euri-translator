// Scores used by the accuracy test.

const normalize = (text) =>
  text.normalize("NFKC").toLowerCase().replace(/\[\[|\]\]/g, "").replace(/[\p{P}\p{S}]/gu, "");

function editDistance(a, b) {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    previous = current;
  }
  return previous[b.length];
}

/** Share of the speech heard wrong: characters for Japanese and Korean (where spacing varies), words for the others. 0 is perfect. */
export function hearingError(expected, actual, lang) {
  const units = (text) =>
    lang === "ja" || lang === "ko" ? [...normalize(text).replace(/\s/g, "")] : normalize(text).split(/\s+/).filter(Boolean);
  return editDistance(units(expected), units(actual)) / units(expected).length;
}

/** chrF: overlap of 1-6 letter pieces with a human translation. 0-100, higher is better. */
export function chrF(expected, actual) {
  const [a, b] = [expected, actual].map((text) => [...normalize(text).replace(/\s/g, "")]);
  let precision = 0;
  let recall = 0;
  let orders = 0;
  for (let n = 1; n <= 6; n++) {
    if (a.length < n || b.length < n) continue;
    const pieces = new Map();
    for (let i = 0; i + n <= a.length; i++) {
      const piece = a.slice(i, i + n).join("");
      pieces.set(piece, (pieces.get(piece) ?? 0) + 1);
    }
    let same = 0;
    for (let i = 0; i + n <= b.length; i++) {
      const piece = b.slice(i, i + n).join("");
      if (!pieces.get(piece)) continue;
      pieces.set(piece, pieces.get(piece) - 1);
      same++;
    }
    precision += same / (b.length - n + 1);
    recall += same / (a.length - n + 1);
    orders++;
  }
  if (!precision || !recall) return 0;
  precision /= orders;
  recall /= orders;
  return (100 * 5 * precision * recall) / (4 * precision + recall);
}
