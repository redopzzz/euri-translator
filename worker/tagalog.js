// How Tagalog is really spoken, for the second check when one of the two languages is Tagalog.
// Lists have one entry per line: word: meaning. Only general words belong here: this repository is public.
//
// Checked 2026-12-27 against trykaiwa.com (slang 2026) and thesmartlocal.ph (internet slang), and for work
// words against the Japanese-Tagalog welding and crane texts of Japan's Ministry of Health, Labour and Welfare.
// Not yet checked by a Tagalog speaker.

const TAGALOG_WORK = `
kapal: 板厚, thickness; lapad: 幅, width; haba: 長さ, length; taas: 高さ, height; lalim: 深さ, depth; sukat: 寸法, size
plancha, plate, sheet: 板, 板金; yero: トタン, thin galvanized sheet only; piraso: 枚 for sheets, 個 for parts; materyales: 材料
butas: 穴, hole; butasan: 穴を開ける; turnilyo: ねじ, screw; tornilyuhan: ねじを締める
baluktot, tupi, bend: 曲げ; baluktutin, i-bend, tupiin: 曲げる; tuwid: まっすぐ, straight; pantay: 面一 or 水平, flush or level
putol, tabas, cut: 切断; hinang, welding, weld: 溶接; hinangin, i-weld: 溶接する; kiskisin, i-grind: 削る, grind
gasgas: キズ, scratch; kalawang: サビ, rust; yupi: へこみ, dent; bitak, crack: 割れ; talim, burr: バリ
hulmahan, molde, die: 金型 (die is not "mamatay"); kanto: 角, corner; gilid: 端, edge; harap: 表, front; likod: 裏, back
maluwag: ゆるい, loose; masikip: きつい, tight; kulang: 足りない, short or missing; sobra: 多すぎる, too much; sakto: ぴったり, exact
drawing, plano: 図面; sample: 見本; order: 注文; deadline: 納期; reject: 不良品; rework, ulitin: 手直し, やり直し; inspection: 検査
palitan: 交換する, 変える; bilhin: 買う; ayusin: 直す; tanggalin, burahin: 外す, 消す; ilagay: 入れる, 付ける; ipadala, i-ship: 送る, 出荷する
nag-hang: 固まった, froze; nag-down, down ang server: サーバーが落ちた; i-restart: 再起動する; hindi maka-connect: つながらない`.trim();

export const TAGALOG_SLANG = `
sana all, naol: I wish that were me too, lucky you
charot, char, chos, eme, emz: just kidding (often at the end of a sentence)
lodi, lods: idol, someone admired; petmalu: amazing; werpa: power, go for it
ssob: boss; omsim, omcm: exactly, that's right; gege, g: okay, let's go
awit: ouch, that hurts or that's too bad; dasurv, dasurb: well deserved
bet: I like it, I want it; jowa: boyfriend or girlfriend; crush: someone one likes
marites: a gossip; chika, tsismis: gossip, news; epal: attention seeker, butting in; sipsip: someone who flatters the boss
forda ... ang ferson: this person is ...; yarn: playful for yan (that)
kilig: butterflies in the stomach; gigil: so cute or annoying one could squeeze it; tampo: quietly hurt and sulking
hugot: a line full of heartache; walwal: getting very drunk; flex: showing off; skl: just sharing
kaloka: that's crazy; nakakaloka: driving me crazy; hay naku, naku: oh dear; sus: come on, oh please; nge: oops, oh no
petsa de peligro: the broke days before payday; diskarte: resourcefulness, knowing how to get things done
bahala na: whatever happens, happens; bahala ka: it's up to you, suit yourself; sayang: what a waste, too bad
pre, pare, par, tol, bro, mare, mars, bes, beshie: friendly ways to address a friend, normally left out of Japanese`.trim();

export const TAGALOG = `Tagalog: this is everyday Tagalog (Filipino) as spoken by Filipinos, very often mixed with English inside one sentence (Taglish).
- The rough transcript and rough translation of Tagalog are often badly wrong: Tagalog words become English, Japanese or personal names that sound alike, and hindi (not) becomes the language Hindi. Write "sounds" as Tagalog from the recording first. Where the rough transcript makes no sense, follow the recording, not the transcript.
- Mixed-in English words are part of the Tagalog speech. Write them in "source" in English spelling, as spoken, such as "I-check mo muna yung drawing". Never translate them into Tagalog there, and never leave them out. Write Tagalog in the usual Latin spelling, never in Japanese letters.
- English verbs take Tagalog affixes, and the affix shows the time: na-check, nag-check, chineck (done); nagche-check, chinecheck (going on now); iche-check, magche-check (still to come); i-check, mag-check, paki-check (a request or instruction). Keep that difference in the translation.
- Short forms: 'di (hindi), 'yung, 'to, 'yan, 'dun, meron, pano, san, kelan, bat (bakit), tas (tapos), nalang, muna, wag (huwag), kumbaga, parang, ano as a filler. Understand them, keep them in "source" as spoken, and leave out fillers from the translation.
- Small words carry meaning: na (already, now) and pa (still, yet) are opposites; daw or raw means that someone else said it (って, らしい, そうです); pala is a sudden realization (だったんだ); naman, nga, kasi, sana and yata (maybe) change the tone. Kami leaves out the listener, tayo includes the listener.
- Siya can be he or she. When it is not known, leave the person out in Japanese. Never guess.
- Politeness: po and opo are polite, です・ます in Japanese. Into Tagalog, use po when the Japanese is polite, and leave it out when the Japanese is casual.
- Negation: listen for hindi, 'di, hindi pa (not yet), hindi na (no longer), wala, wala pa, huwag or wag (do not), hindi kailangan or di na kailangan (no need to). "Hindi A, B" means not A but B. Into Tagalog, also use hindi for this ("0.8, hindi 0.5"). Huwag only tells someone not to do something.
- Numbers are often said in English or Spanish: uno 1, dos 2, tres 3, kwatro 4, singko 5, sais 6, syete 7, otso 8, nuwebe 9, diyes 10, onse 11, dose 12, trese 13, katorse 14, kinse 15, bente 20, bente-singko 25, trenta 30, kwarenta 40, singkwenta 50, sisenta 60, setenta 70, otsenta 80, nobenta 90, isang daan 100. Punto or point is the decimal point, kalahati is half. Easily mixed up: sais and syete, dos and dose, tres and trese, sisenta and setenta. Write them all as digits.
- Into Tagalog, write what a Filipino coworker would really say: natural spoken Tagalog, with the English word where Filipinos normally use it, above all for technical, computer and office words. Never bookish Tagalog such as talaksan or kagamitang pampanday. Codes, sizes and software names stay unchanged.
- Say who does it only when the speaker did, and never turn a statement into a request.
- Names: write a listed name in Tagalog with its listed English spelling.

Tagalog work words, as "Tagalog: meaning". Filipinos also use the English words for all work words listed above, such as clearance hole, bend or tolerance:
${TAGALOG_WORK}`;

// Being tried out on eval/ against mistakes the real test found. Move it into TAGALOG once it proves better.
export const TAGALOG_TRIAL = `- Hundreds need daan, raan, siyento or siyentos, or an English number: isang daan or siyento 100, limang daan or singko siyentos 500, isang libo or mil 1000. Singkwenta alone is 50, never 550. In native Tagalog: sampu 10, labinlima 15, dalawampu 20, limampu 50. When the rough transcript has another number than the one you hear, listen to that number again; if it is still unclear, mark it as a guess.
- Charot (just kidding) is often misheard as a name, such as Sheryl, Charlotte or Sharo. A short "Sheryl lang", "Sharo lang" or "Charlotte lang" at the start or end of what someone says, about nobody the speakers mentioned, is "Charot lang": 冗談だよ, なんてね.
- Lang or lamang after an amount or a thing means only: say だけ or しか in Japanese ("30 lang ang dumating" is 30個しか届いてない). In "na lang" or "nalang" it only softens the sentence.
- The rough transcript of Tagalog often misses a short sentence, above all the last one. Include every Tagalog sentence in the recording that comes after the earlier lines, even when the rough transcript does not have it. This replaces the rule about leaving out sentences that the rough transcript does not cover. Still leave out speech that is already in the earlier lines, and speech in Japanese.`;
