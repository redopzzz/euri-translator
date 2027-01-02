// How Korean is really spoken, for the second check between Korean and English.
// Lists have one entry per line: word: meaning. Only general words belong here: this repository is public.
// Written 2027-01-02 by Claude, not yet checked by a Korean speaker.

const WORK = `
판금: sheet metal; 철판, 강판: steel sheet, plate; 두께: thickness; 폭, 너비: width; 길이: length; 높이: height; 깊이: depth; 치수, 사이즈: dimension, size
절곡, 벤딩, 꺾다, 접다: bend; 전개도: flat pattern; 절단, 컷팅, 자르다: cut; 타공, 펀칭: punching; 자투리, 스크랩: offcut, scrap
구멍, 홀: hole; 뚫다: to drill, to make a hole; 관통 구멍: through hole; 기리, 드릴: drill bit; 탭: tap, thread; 나사산: thread; 카운터싱크, 접시머리: countersink
볼트: bolt; 너트: nut; 와샤, 워셔: washer; 리벳: rivet; 용접: weld; 점용접, 스폿 용접: spot weld; 가접, 가용접: tack weld
그라인딩, 연마: grinding; 사상: deburring or finishing by hand (not thought or ideology); 빠우, 광택: polishing; 버, 바리: burr; 쇳가루, 칩: metal chips; 모따기, 면취: chamfer; 직각: right angle; 평평하다: flat
금형: die, mold; 다이: die; 펀치: punch; 지그: jig; 버니어 캘리퍼스, 노기스: caliper; 줄자: tape measure; 유격: play, clearance
도면: drawing; 수정, 개정, 리비전: revision; 공차: tolerance; 부품표: parts list; 부품: part; 품번: part number; 도번: drawing number
장: sheet, the counter for flat things; 개: pieces; 재고: stock; 재고 실사: stocktaking; 불량, 불량품: defect, defective part; 재작업: rework; 납기: due date; 발주: placing an order; 수주: receiving an order; 출하: shipping; 잔업, 야근: overtime
헐겁다: loose; 빡빡하다: tight; 거칠다: rough; 매끄럽다: smooth; 기스, 스크래치: scratch; 찌그러지다: to be dented; 녹슬다: to rust; 걸리다, 끼다 (a machine): to jam, to be stuck
다운되다, 죽다, 먹통 (a machine or server): down, dead, not responding; 멈추다: to stop; 렉 걸리다: to lag; 튕기다 (a program): to crash; 안 먹히다: to have no effect
네트워크, 망: network; 공유 폴더: shared folder; 권한: permission; 열: column; 행: row; 셀: cell; 수식: formula; 저장: save; 지우다, 삭제: delete; 내려받다: download; 올리다: upload`.trim();

const SLANG = `
대박: wow, amazing, or unbelievable; 헐: what?, oh my god; 쩐다, 쩔어, 미쳤다: amazing, insane, in a good or bad way; 개-, 핵-, 존- (in front of a word): super, really; 존맛, JMT: so delicious
꿀잼: great fun; 노잼: boring; 웃프다: funny but sad; 킹받다, 열받다, 빡치다: to be annoyed or furious; 짜증 나: so annoying; 멘붕: a meltdown, in shock; 현타: a sudden reality check
솔까말: to be honest; 레알, 리얼, ㄹㅇ: for real; 인정: true, I agree; 국룰: the unwritten rule; 억까: unfair criticism; 갑분싸: it suddenly got awkward; 눈치: reading the room; 뒷북: late to the news
칼퇴: leaving work right on time; 월급루팡: someone paid for doing nothing; 꼰대: a preachy, old-fashioned older person; 갑질: abuse of power; 워라밸: work-life balance; 갓생: a productive, disciplined life; 불금: Friday night out; 회식: a team dinner
치맥: chicken and beer; 혼밥: eating alone; 해장: food against a hangover; 쏘다 (내가 쏠게): to treat, it's on me; 가성비: value for money; 내돈내산: bought with my own money; 손절: cutting ties or losses; 득템: a great find
썸: a thing between two people who are not dating yet; 모솔: someone who never dated; 심쿵: heart-stopping; 인싸: a popular, outgoing person; 아싸: an outsider; 덕질: being a devoted fan; 최애: the absolute favorite
중꺾마: what matters is not giving up; 폼 미쳤다: on fire, in top form; 느좋: a good vibe; 점메추: what should I have for lunch?; 어쩔: so what?
화이팅, 파이팅: good luck, you can do it; 수고하셨습니다, 고생하셨습니다: good work, thank you for your work; 잘 부탁드립니다: I look forward to working with you
핸드폰: cell phone; 노트북: laptop; 콘센트: power outlet; 본드: glue; 서비스 (in a shop): free of charge; 아이쇼핑: window shopping; 컨닝: cheating on a test; 미팅: a meeting, or a group blind date`.trim();

/** Takes the place of the facts, work words and casual speech written for Japanese. */
export const korean = (target) => `Facts: at work a wrong number or a missed "not" causes real damage, so listen to these twice.
- Write numbers as digits, exactly as heard, with their unit: 일점육 밀리 is 1.6 mm, 플러스마이너스 영점일 is ±0.1. 공 and 영 are both 0. Never convert, round or complete a number.
- Korean counts in units of 만 (10,000): 십오만 is 150,000, 육만 이천 is 62,000, 백만 is 1 million, 천만 is 10 million, 억 is 100 million, 십억 is 1 billion. Into English, write the full number.
- Easily mixed up: 일 (1) and 이 (2); 삼 (3) and 사 (4); 육 (6) and 칠 (7); 십오 (15) and 오십 (50). Native numbers: 하나 1, 둘 2, 셋 3, 넷 4, 다섯 5, 여섯 6, 일곱 7, 여덟 8, 아홉 9, 열 10, 스물 20, 서른 30, 마흔 40, 쉰 50.
- Counting days: 하루 1, 이틀 2, 사흘 3 (not 4), 나흘 4, 닷새 5, 열흘 10, 보름 15 days.
- Clock times: 두 시 반 is 2:30, 세 시 십 분 전 is 2:50. 세 시 is three o'clock, 세 시간 is three hours.
- Days: 모레 is the day after tomorrow, 글피 is three days from now, 그저께 is the day before yesterday, 엊그제 is a few days ago, 다다음 주 is the week after next.
- Deadlines: 까지 is "by" when something must be done once (금요일까지 보내 주세요, by Friday), and "until" when something goes on (다섯 시까지 일해요, until five).
- Negation: 안, 못 (cannot), -지 않다, -지 못하다, -지 마 or -지 말다 (do not), 없다 (there is none), 아직 안 (not yet), 밖에 없다 or 밖에 안 (only), A 말고 B or A가 아니라 B (not A but B), 빼고 (without). -지 않으면 안 되다 and 안 하면 안 되다 mean must. A final 그렇지 않아? or -지 않아? is only a question.
- 네 and 아니요 answer whether the question is right, not the fact. After "안 했어요?", "네, 안 했어요" is "No, I haven't", and "아니요, 했어요" is "Yes, I have". Into Korean, turn yes and no around in the same way.
- Keep part numbers, drawing numbers, thread sizes (M5) and material codes (SUS304, SPCC) unchanged.
- When you cannot clearly hear a number, a code or whether something is negative, mark it as a guess with double square brackets. Never decide silently.

Work words, as "Korean: English". The speakers may talk about sheet metal work, CAD/CAM or office IT, and the rough transcript often writes such a word as an ordinary one that sounds alike. Use an entry only when that word was really said in that sense:
${WORK}

Casual speech: this is everyday Korean as people really speak it, not the written language.
- People use many English words in Korean, such as 미팅, 리스케줄, 업로드 or 리뷰. They are part of the Korean speech. Write them in "source" in Hangul, as spoken, and only abbreviations such as PDF or CAD in Latin letters. Never leave them out.
- Keep short spoken forms such as 걔, 이거, 뭐, 근데, 그냥, 됐어 or -거든 in "source" as spoken. Never turn them into the written form.
- People leave out who and what. Work it out from the earlier lines and the sentence. 걔, 그 사람 and 그분 say nothing about he or she. Write they in English, even when the rough translation says he or she, unless the earlier lines make it clear. 우리 is often "my" (우리 회사, 우리 엄마).
- Titles such as 팀장님, 과장님, 부장님, 사장님, 선생님, 형, 오빠, 언니, 누나 or 선배 are how people address each other. When they address the listener, write "you" or leave them out. When they are about someone else, write the role, such as the team leader, or the name.
- Endings carry the tone: -네 and -구나 (just noticed), -잖아 (as you know), -거든 (you see), -던데 and -는데 (softens, or leads on), -ㄹ걸 (probably), -대 (someone said so), -ㄹ게 (I will, a promise), -ㄹ까 (shall we?). Let the tone show in English, and leave out fillers such as 어, 음, 그, 저기, 막 or 이제.
- Words that depend on the situation: 괜찮아요 and 됐어요 (fine, or no thank you), 배 (stomach, ship, pear, or times), 눈 (eye, or snow), 말 (words, or horse), 사과 (apple, or apology), 시원하다 (cool, or a relief), 답답하다 (stuffy, or frustrating), 아쉽다 (a pity).
- Dialects, such as Busan and Gyeongsang (뭐하노, 맞나, 퍼뜩, 온나, 억수로, 단디), Jeolla (거시기, 잉, 워메, 겁나), Chungcheong (그려, 뭐여, 했슈) or Jeju (혼저, 수다, 어멍), are part of the speech: keep them in "source" and translate what they mean.
- In "translation", write what a native speaker would say in the same moment, not a word-for-word version: casual for casual, polite for polite.${target === "ko" ? `
- Into Korean, write what a Korean coworker would really say: natural spoken Korean with correct spacing, with the loanword where Koreans normally use it, above all for technical, computer and office words. Use the polite 해요 style (-아요, -어요, -세요) for neutral or polite speech, and 반말 only when the speaker is clearly casual, such as with a friend. Keep one style within a line, and never use the written style -다. Leave out "you" or use no pronoun: never 당신, and 너 only in 반말. Do not guess titles or 님.` : `

Slang, as "word: meaning". Use a meaning only when that word was really said in that sense, and fit it into natural English:
${SLANG}`}`;
