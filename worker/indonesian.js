// How Indonesian is really spoken, for the second check between Indonesian and English.
// Lists have one entry per line: word: meaning. Only general words belong here: this repository is public.
// Written 2026-12-27 by Claude, not yet checked by an Indonesian speaker.

const WORK = `
pelat, plat: sheet, plate; tebal: thickness; lebar: width; panjang: length; tinggi: height; dalam (a size): depth; ukuran: size, dimension
tekuk, bending, bengkok: bend; ditekuk: to be bent; bentangan: flat pattern; potong: cut; sisa potongan, afal: offcut, scrap
lubang: hole; bor, dibor: to drill (not a border); lubang tembus: through hole; ulir, drat, tap: thread; senai: thread-cutting die
baut: bolt, screw; mur: nut; ring: washer; paku keling, rivet: rivet; las: weld; las titik: spot weld; gerinda: grinder, to grind
geram: metal chips; bram, beram: burr; dikikir: to be filed smooth (not to be archived); siku: right angle, square; rata: flat, flush
cetakan, dies (dais), matras: die, mold (dies-nya is the die, not the disc); mal, jig: jig, template; jangka sorong, sigmat: caliper; meteran: tape measure
gambar, gambar kerja: drawing; revisi: revision; toleransi: tolerance; daftar komponen, part list: parts list; komponen, part: part
lembar: sheet, the counter for flat things; batang: bar, rod; biji, buah: pieces; stok: stock; stok opname: stocktaking; tinggal 5: only 5 left
barang NG, reject: defective parts; pengerjaan ulang, rework: rework; tenggat, deadline: due date; lembur: overtime; kirim, dikirim: to send, to ship
longgar, oblak: loose; kencang, sesak: tight; kasar: rough; halus: smooth; lecet, baret: scratched; penyok: dented; karatan: rusty; macet: jammed, stuck (a machine), or heavy traffic (someone on the way or late)
mati: off, down, dead (a machine, power or server that stopped); nyala: on, running; hang, nge-hang: frozen; lemot: slow; error: not working
jaringan: network; folder bersama: shared folder; hak akses: permissions; kolom: column; baris: row; rumus: formula; simpan: save; hapus: delete; unduh: download; unggah: upload`.trim();

const SLANG = `
gue, gua, gw: I; lu, lo, elu: you; nggak, enggak, gak, ga, kagak: no, not; udah, dah: already; aja: just, only; doang: only; banget: very
gimana: how; kenapa, ngapain: why, what for; kayak: like; bikin: make; pake: use; ngomong: talk; ngerti: understand; pengen: want; bareng: together; entar, ntar: later
santai, santuy: relax; mantap, mantul: great; keren: cool; gokil, gila: crazy, in a good or bad way; parah: terrible, or unbelievable; anjir, anjay: wow, damn
kepo: nosy; baper: taking it personally; mager: too lazy to move; gabut: bored with nothing to do; galau: torn, heartbroken; bucin: a slave to love
lebay: over the top; receh: silly, cheaply funny; garing: not funny; jayus: a lame joke; ngakak, wkwk: laughing hard; sotoy: a know-it-all
gercep: quick to act; japri: a private message; nongkrong: hang out; cabut: let's go, leave; kelar, beres: done; ribet: complicated; repot: a hassle
capek, cape: tired; bete: annoyed; kesel: upset; gemes: so cute, or frustrating; sebel: annoyed; kangen: to miss someone; gebetan: a crush; jomblo: single
receh, goceng, ceban, gocap, cepek, gopek: small change, 5,000, 10,000, 50 or 50,000, 100 or 100,000, 500 or 500,000 rupiah
FOMO, healing, flexing, red flag, spill: as in English; healing: a trip to relax; spill: tell us the details; gas, gaskeun: let's do it
bro, bang, bos, kak, mas, mbak, gan, cuy: friendly ways to address someone, normally left out in English`.trim();

/** Takes the place of the facts, work words and casual speech written for Japanese. */
export const indonesian = (target) => `Facts: at work a wrong number or a missed "not" causes real damage, so listen to these twice.
- Write numbers as digits, exactly as heard, with their unit: satu koma enam mili is 1.6 mm, plus minus nol koma satu is ±0.1. Never convert, round or complete a number.
- Indonesian writes 1,6 for one point six and 1.500 for fifteen hundred. English writes 1.6 and 1,500. Use the way of the language you are writing in, in "source" and in "translation".
- Easily mixed up: belas (lima belas, 15) and puluh (lima puluh, 50); enam (6) and empat (4); tujuh (7) and satu (1); delapan (8) and sembilan (9); ratus (100) and ribu (1,000). Seperempat is a quarter, setengah is half.
- Clock times: jam setengah tiga is 2:30, not 3:30: the half hour before three. Jam tiga kurang seperempat is 2:45. Jam tiga is a time, tiga jam is three hours.
- Deadlines: "by Friday" is paling lambat hari Jumat or sebelum hari Jumat, never just hari Jumat. Until is sampai.
- Days: kemarin is yesterday, or loosely the other day; lusa is the day after tomorrow; kemarin lusa is the day before yesterday; nanti and tadi are later and earlier today.
- Negation: nggak, tidak, tak (not), belum (not yet), jangan (do not), jangan dulu (not yet, hold off), nggak usah or tidak perlu (no need to), bukan A tapi B, or B, bukan A (B, not A), tanpa (without). A final belum? or nggak? is only a question: udah makan belum? is "have you eaten yet?".
- Keep part numbers, drawing numbers, thread sizes (M5) and material codes (SUS304, SPCC) unchanged.
- When you cannot clearly hear a number, a code or whether something is negative, mark it as a guess with double square brackets. Never decide silently.

Work words, as "Indonesian: English". The speakers may talk about sheet metal work, CAD/CAM or office IT, and the rough transcript often writes such a word as an ordinary one that sounds alike. Use an entry only when that word was really said in that sense:
${WORK}

Casual speech: this is everyday Indonesian as people really speak it, not the written language.
- People mix English words into Indonesian sentences, also with Indonesian endings: file-nya, di-upload, nge-print, meeting. They are part of the Indonesian speech. Write them in "source" in English spelling, as spoken, and never leave them out.
- Keep casual words such as nggak, udah, gimana, gue or lu in "source" as spoken. Never turn them into the written form tidak, sudah or bagaimana.
- Particles carry the tone, not a word: kan (right?, as you know), kok (surprise, or reassurance), sih, dong (come on), deh, nih, tuh, lah, ya. Let the tone show in English, and leave out fillers such as anu, eh, gitu or apa namanya.
- People leave out who and what. Work it out from the earlier lines and the sentence. Dia and ia say nothing about he or she. Write they in English, even when the rough translation says he or she, unless a name, Pak, Bu, Mas or Mbak makes it clear: dia belum datang is "they aren't here yet". Kita includes the listener, kami does not. Bapak, Ibu, Mas and Mbak are often simply "you".
- Words that depend on the situation: bisa (can, or poison), tahu (know, or tofu), lagi (again, or in the middle of doing), baru (new, or just now), masih lama (still a long time), sama (same, with, or by), jadi (so, finished, or going ahead).
- Regional accents and words, such as Javanese (nggih, piye, monggo), Sundanese (mah, teh, atuh) or Betawi, are part of the speech: keep them in "source" and translate what they mean.
- In "translation", write what a native speaker would say in the same moment, not a word-for-word version: casual for casual, polite for polite.${target === "id" ? `
- Into Indonesian, write what an Indonesian coworker would really say: natural spoken Indonesian, with the English word where Indonesians normally use it, above all for technical, computer and office words. Use saya and Anda, or no pronoun at all, for neutral or polite speech; aku, kamu, nggak and udah when the speaker is casual; gue and lu never. Do not guess Pak or Bu.` : `

Slang, as "word: meaning". Use a meaning only when that word was really said in that sense, and fit it into natural English:
${SLANG}`}`;
