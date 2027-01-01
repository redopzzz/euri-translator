// Tells Indonesian or Bisaya and English apart by their everyday words. The two share an alphabet, so letters give no
// clue. Indonesian speakers often mix in English nouns and verbs ("file-nya udah di-upload"), so only small
// words that hold a sentence together count, and words used in both, such as "meeting" or "sorry", do not.

const list = (words) => new Set(words.trim().split(/\s+/));

const WORDS = {
  id: list(`
    yang dan di ke dari untuk dengan pada adalah ini itu itulah tersebut dalam oleh sebagai karena atau juga akan
    telah sudah udah udh belum tidak nggak ngga enggak gak ga tak bukan jangan bisa dapat boleh harus perlu mau ingin
    pengen ada saya aku gue gua gw kamu lu lo elu anda dia ia kita kami mereka beliau kalian apa siapa kapan mana
    dimana kemana bagaimana gimana kenapa mengapa berapa ya iya yuk ayo dong deh sih kok kan nih tuh lah loh lho
    banget sangat sekali lebih paling kurang saja aja lagi lah masih pernah sedang baru lama nanti tadi sekarang
    besok kemarin lusa hari malam pagi siang sore jam minggu bulan tahun satu dua tiga empat lima enam tujuh delapan
    sembilan sepuluh belas puluh ratus ribu juta seorang sebuah orang para semua setiap banyak beberapa sedikit
    seperti kayak kalau kalo jika bila saat ketika sebelum setelah sesudah sejak hingga sampai sampe antara tetapi
    tapi namun sedangkan walaupun meskipun maka jadi makanya soalnya supaya agar bahwa sebab hanya cuma cuman tinggal
    sini sana situ gini gitu begini begitu sama buat bikin kasih tolong mohon terima makasih maaf permisi selamat
    bapak ibu pak bu mas mbak bang kak dekat jauh besar kecil baik bagus benar betul salah rusak mati nyala pakai
    pake lihat liat bilang tahu tau dulu habis abis atas bawah luar kiri kanan depan belakang secara merupakan
    menjadi memiliki lain negara tempat punya cara seluruh hal nya pun terhadap tentang`),
  en: list(`
    the a an and or but if of to in on at from with without for by into about after before between through during
    under over off out up down is are was were be been being am do does did done have has had having will would can
    could should shall may might must not no yes yeah yep nope i you he she it we they me him her us them my your his
    its our their mine yours this that these those there here who what when where why how which whose than then too
    very much many more most some any all each every both few other another such only just also still yet already
    again ever never always often now today tomorrow yesterday tonight let get got gets getting go goes going gone
    went come came make made take took give gave see saw seen know knew think thought say said says tell told want
    need like look looks find found put keep kept leave left don't won't can't isn't gonna wanna gotta because while
    until since so one two three four five six seven eight nine ten eleven twelve fifteen twenty thirty forty fifty
    hundred thousand first last next new old good great long people time year years day days thing things way`),
  ceb: list(`
    ang nga sa og ug kay mga si ni kang ko ka ikaw siya kami kita mi ta mo kamo sila nako nimo niya namo nato ninyo
    nila akong akoa imong imoha iyang iyaha among atong inyong ilang ako kini kana kadto ni na kani kanang kato dinhi
    diri dira didto dili di wala walay ayaw aduna adunay naa naay unsa unsay unsaon giunsa kinsa asa diin kanus-a
    ngano nganong pila oo lagi gyud jud gyod man bitaw diay kuno ba pa ra lang kaayo unta siguro tingali basin kung
    kon pero apan kaso kay mao maong aron para karon ugma gahapon ganiha unya kagabii buntag udto hapon gabii adlaw
    semana bulan tuig usa duha tulo upat lima unom pito walo siyam napulo tanan daghan gamay dako dugay paspas
    maayo nindot lisod sayon tabang palihug salamat pasayloa kuya ate gusto gustong kinahanglan pwede mahimo
    ingon sulti ingna hatag kuha palit lakaw adto balik human nahuman sugod huwat hulat mura sama usab pud sad`),
};

// Word shapes that only one of the two has: "bautnya", "di-upload", "mengirim", "kirimkan"; "they'll", "with".
const SHAPES = {
  id: /^(?:di-.+|.{3,}-?nya|.{4,}kan|(?:meng|meny|peng|peny).{3,}|ber[^aeiou].{3,}an)$/,
  en: /['’](?:s|t|d|m|ll|re|ve)$|th/,
  ceb: /^(?:gi.{4,}|mag.{4,}|nag.{4,}|ni.{5,}|.{3,}-a)$/,
};

/** Which of `pair` the words belong to, or null when they give no clear answer. Knows "id", "ceb" and "en". */
export function languageOfWords(text, pair) {
  const score = Object.fromEntries(pair.map((language) => [language, 0]));
  for (const word of text.toLowerCase().match(/\p{L}[\p{L}'’-]*/gu) ?? []) {
    for (const language of pair) if (WORDS[language]?.has(word) || SHAPES[language]?.test(word)) score[language]++;
  }
  const [a, b] = pair;
  if (score[a] === score[b]) return null;
  return score[a] > score[b] ? a : b;
}

/** How many of the words, from 0 to 1, are everyday words of a language of `pair`. */
export function shareOfWords(text, pair) {
  const words = text.toLowerCase().match(/\p{L}[\p{L}'’-]*/gu) ?? [];
  const known = (word) => pair.some((language) => WORDS[language]?.has(word) || SHAPES[language]?.test(word));
  return words.length ? words.filter(known).length / words.length : 0;
}
