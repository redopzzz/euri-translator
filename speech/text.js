// Writes text the way the voice can read it. The voice reads letters, not meaning, so it stumbles over
// units, codes and rare readings of Chinese characters. Every rule here was needed when listening
// back with speech recognition.

const UNITS = {
  ja: { mm: "ミリ", cm: "センチ", m: "メートル", kg: "キロ", g: "グラム", "%": "パーセント", "℃": "度", t: "トン" },
  en: { mm: "millimeters", cm: "centimeters", m: "meters", kg: "kilograms", g: "grams", "%": "percent", "℃": "degrees" },
  id: { mm: "milimeter", cm: "sentimeter", m: "meter", kg: "kilogram", g: "gram", "%": "persen", "℃": "derajat" },
};

const DIAMETER = { ja: "直径", en: "diameter ", id: "diameter " };
const PLUS_MINUS = { ja: "プラスマイナス", en: "plus or minus ", id: "plus minus " };

const READINGS = {
  ja: [
    ["cncKad", "シーエヌシーキャド"],
    ["穴径", "あなけい"],
    ["板厚", "いたあつ"],
    ["内R", "うちアール"],
    ["外R", "そとアール"],
    ["金型", "かながた"],
    ["端材", "はざい"],
    ["長穴", "ながあな"],
    ["皿穴", "さらあな"],
    ["作番", "さくばん"],
    ["員数", "いんずう"],
    ["検図", "けんず"],
    ["開先", "かいさき"],
    ["脚長", "きゃくちょう"],
    ["出図", "しゅつず"],
    ["歩留まり", "ぶどまり"],
    ["SUS", "サス"],
    ["NAS", "ナス"],
  ],
  en: [["cncKad", "C N C cad"]],
  id: [
    ["cncKad", "C N C ked"],
    ["NAS", "Nas"],
  ],
};

const THOUSAND = { en: "thousand", id: "ribu" };
// The numbers of steel grades are read digit by digit.
const DIGITS = {
  en: ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"],
  id: [..."0123456789"],
};
const POINT = { en: "point", id: "koma" };

/** The languages this voice speaks. */
export const canSpeak = (language) => language in UNITS;

/** Returns `text` ready to be spoken, or "" when nothing is left to say. */
export function spoken(text, language) {
  let result = text
    .replace(/\[\[|\]\]/g, "") // marks of a guess
    .replace(/[（(](笑|laughs?|laughing|tertawa)[)）]/gi, "")
    .normalize("NFC")
    .replace(/[０-９Ａ-Ｚａ-ｚ．，％]/g, (wide) => String.fromCharCode(wide.charCodeAt(0) - 0xfee0))
    .replace(/[φΦ⌀]\s*(?=\d)/g, DIAMETER[language])
    .replace(/±\s*/g, PLUS_MINUS[language]);
  // 12,500 is one number. Indonesian writes it as 12.500, and 1,6 for one point six.
  const [thousands, point] = language === "id" ? [".", ","] : [",", "."];
  result = result.replace(new RegExp(`\\d{1,3}(?:[${thousands}]\\d{3})+(?!\\d)`, "g"), (number) => {
    const digits = number.replaceAll(thousands, "");
    if (language === "ja" || digits.length > 6) return digits;
    return `${digits.slice(0, -3)} ${THOUSAND[language]} ${Number(digits.slice(-3)) || ""}`.trim();
  });
  if (language !== "ja") {
    // Not in dates and versions such as 1.2.3
    const decimal = new RegExp(`(?<![\\d.,])(\\d+)[${point}](\\d+)(?![.,]?\\d)`, "g");
    result = result.replace(decimal, (_, whole, part) => `${whole} ${POINT[language]} ${[...part].join(" ")}`);
  }
  result = result.replace(/(?<=\d)\s*(mm|cm|kg|m|g|t|%|℃)(?![\p{Script=Latin}\d²³])/gu, (unit, name) => {
    const word = UNITS[language][name];
    if (!word) return unit;
    return language === "ja" ? word : ` ${word}`;
  });
  for (const [written, read] of READINGS[language]) result = result.replaceAll(written, read);
  // Grades of steel are spelled: SUS304, SPCC
  if (language !== "ja") result = result.replace(/\b(SUS|SPCC|SECC|SPHC|SGCC)(?=\b|\d)/g, (code) => [...code].join(" ") + " ");
  else result = result.replace(/SECC/g, "エスイーシーシー").replace(/SPCC/g, "エスピーシーシー");
  if (DIGITS[language]) {
    const read = (grade) => [...grade.trim()].map((digit) => DIGITS[language][digit]).join(" ");
    result = result.replace(/(?<=S U S )\s?\d+/g, read);
  }
  result = result.replace(/ +(?=[ .,!?]|$)/g, "");
  return /[\p{L}\p{N}]/u.test(result) ? result.trim() : "";
}
