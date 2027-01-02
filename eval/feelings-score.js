// Scores of the feelings test, see feelings.html.

/** `results` are { lang, feeling, heard }, with "calm" for no feeling. Returns the numbers for each language. */
export function scoreFeelings(results) {
  return [...Map.groupBy(results, ({ group, lang }) => group ?? lang)].map(([lang, set]) => {
    const felt = set.filter(({ feeling }) => feeling !== "calm");
    const calm = set.filter(({ feeling }) => feeling === "calm");
    const labels = felt.filter(({ heard }) => heard !== "calm");
    return {
      lang,
      felt: felt.length,
      right: felt.filter(({ feeling, heard }) => heard === feeling).length,
      missed: felt.length - labels.length, // said with feeling, shown without a label
      wrong: labels.filter(({ feeling, heard }) => heard !== feeling).length,
      calm: calm.length,
      falseAlarms: calm.filter(({ heard }) => heard !== "calm").length,
    };
  });
}

export const describe = ({ lang, felt, right, missed, wrong, calm, falseAlarms }) =>
  `${lang}: with feeling ${right} of ${felt} right, ${missed} without a label, ${wrong} with a wrong label. Calm: ${falseAlarms} of ${calm} with a label.`;

export const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor(sorted.length / 2)] : null;
};
