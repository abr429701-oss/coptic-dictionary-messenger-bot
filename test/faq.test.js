// FAQ direct entry (user order 4 Dec 2026, refined the same day):
// the matcher DETECTS the intent, the caller ENTERS the flow — never a
// pointer ("اكتب الأمر ..."). Matching is semantic: spelling mistakes
// (missing hamza etc.) and paraphrases hit. The exam-gating question
// has NO answer by order and must never match.
// SLASH RULE (user order 4 Dec 2026): a command counts ONLY with its
// slash — bare "start" / "links" / "getcode" / "learnhere" /
// "copticname" are dictionary words and match nothing here.
import test from "node:test";
import assert from "node:assert/strict";
import { matchFaq, faqAnswerFor, translateContentWordCount, FAQ_ANSWERS, FAQ_INTENTS, normalizeFaqText, extractFaqName, faqTokens } from "../src/faq.js";

// The pointer answers (A1–A7) are GONE: the caller enters the flow
// directly, so there is no pointer text to assert. Three direct replies
// survive: A8 (a phrase translation is unavailable), codeError (the
// user's exact words + his Facebook page link, Messenger only) and
// pronounceAny («نعم، قم بكتابة أي كلمة للبحث»).
const A8 = "الخاصية دي غير متاحة";
const CODE_ERROR_REPLY = "تواصل مع المسؤول لحل مشكلتك\nhttps://www.facebook.com/ebram55";
const PRONOUNCE_ANY_REPLY_TOP = "نعم، قم بكتابة أي كلمة للبحث";

test("direct entry: no pointer answers remain — only the three direct replies", () => {
  assert.equal(FAQ_ANSWERS.translatePhrase, A8);
  assert.equal(FAQ_ANSWERS.codeError, CODE_ERROR_REPLY);
  assert.equal(FAQ_ANSWERS.pronounceAny, PRONOUNCE_ANY_REPLY_TOP);
  for (const [intent, answer] of Object.entries(FAQ_ANSWERS)) {
    assert.ok(!answer.includes("اكتب الأمر"), `${intent}: no pointer text`);
    assert.ok(!answer.includes("اضغط"), `${intent}: no اضغط`);
  }
  assert.deepEqual(
    [...FAQ_INTENTS].sort(),
    ["botinfo", "certificate", "codeError", "donate", "download", "electronicExam", "getcode", "learning", "name", "oralQuiz", "pronounceAny", "pronounceWord", "translatePhrase"].sort(),
  );
  // The matcher returns an intent to ENTER, never an answer to send —
  // except translatePhrase, codeError and pronounceAny, whose answers
  // ARE the direct replies.
  assert.equal(matchFaq("عايز اتعلم قبطي")?.answer, undefined);
  assert.equal(matchFaq("عايز الشهادة")?.answer, undefined);
  assert.equal(matchFaq("عايز الكود")?.answer, undefined);
  assert.equal(matchFaq("انت مين")?.answer, undefined);
  assert.equal(matchFaq("عايز انزل التطبيق")?.answer, undefined);
  assert.equal(matchFaq("محتاج اسم مينا")?.answer, undefined);
  assert.equal(matchFaq("ترجم الجملة دي")?.answer, A8);
});

test("normalization: hamza/alef variants, teh marbuta, diacritics, punctuation", () => {
  assert.equal(normalizeFaqText("إزاي أجيب الرَّقْم الكودي؟"), "ازاي اجيب الرقم الكودي");
  assert.equal(normalizeFaqText("تعلّم"), "تعلم");
  assert.equal(normalizeFaqText("الشهادة"), "الشهاده");
  assert.equal(normalizeFaqText("قواعد النُّطق"), "قواعد النطق");
  assert.equal(normalizeFaqText("مُسْتَوَى"), "مستوي");
  assert.equal(normalizeFaqText("المُؤْمِن"), "المومن");
  assert.equal(normalizeFaqText("ترجمة"), "ترجمه");
});

test("A1 get-code: question phrasings, fuzzy hamza, get code", () => {
  for (const text of [
    "ازاي اجيب الرقم الكودي",
    "إزاي أجيب الرقم الكودي؟",
    "عايز الرقم الكودي",
    "عايز احصل على الرقم الكودي",
    "عايز كود",
    "فين الكود",
    "ازاي اطلع الكود",
    "get code",
    "عايز get code",
    "ينفع اخد الرقم الكودي",
    "الكود ضاع مني",
    "نسيت الكود",
    "الكود مش شغال",
    "عايز رقمي الكودي",
    "عايز استلم الكود",
  ]) {
    assert.equal(matchFaq(text)?.intent, "getcode", text);
  }
  // Error-word phrasings are NOT get-code anymore (user order 4 Dec
  // 2026): «الكود بتاعي غلط» / «بيقولي الكود غلط» route to codeError
  // — see the code-error test below.
});

test("A2 learning: learn / lessons / levels / pronunciation rules", () => {
  for (const text of [
    "عايز اتعلم قبطي",
    "ازاي اتعلم اللغة القبطية",
    "ايه هي المستويات",
    "عايز ادخل الدروس",
    "قواعد نطق الحروف",
    "نفسي اتعلم قواعد النطق",
    "عايز اتعلم القراءة",
    "ازاي انطق الحروف القبطية",
    "دروس المستوى الاول فين",
    "ازاي ابدأ",
    "منين ابدأ",
    "علمني قبطي",
    "نفسي اتعلم قبطي",
    "عايز الدروس",
  ]) {
    assert.equal(matchFaq(text)?.intent, "learning", text);
  }
});

// ---------------------------------------------------------------------------
// Oral quiz / electronic exam (user order 4 Dec 2026): both ENTER the
// learning part (the same level choice as learning) — distinct intents
// so each can be tested on its own. No «اضغط» and no «اكتب الأمر» in
// any new user-facing text: the entry IS the level choice itself.
// ---------------------------------------------------------------------------

test("oral quiz: want/take + oral, AR/EN/DE/FR", () => {
  for (const text of [
    "عايز احل الشفوي",
    "عايز الشفوي",
    "حل الشفوي",
    "عايز اختبار الشفوي",
    "عايز أمتحن شفوي",
    "محتاج الشفوي",
    "I want to take the oral quiz",
    "oral quiz",
    "I want the oral exam",
    "oral exam",
    "ich möchte die mündliche Prüfung machen",
    "mündliche Prüfung",
    "je veux passer l'examen oral",
    "examen oral",
  ]) {
    assert.equal(matchFaq(text)?.intent, "oralQuiz", text);
    assert.equal(matchFaq(text)?.answer, undefined, text);
  }
  // Oral beats written: «عايز امتحن شفوي» is the oral quiz, not the
  // electronic exam.
  assert.equal(matchFaq("عايز امتحن شفوي")?.intent, "oralQuiz");
});

test("electronic exam: want/take + exam, AR/EN/DE/FR", () => {
  for (const text of [
    "عايز الامتحان الإلكتروني",
    "عايز امتحن",
    "عايز الامتحان",
    "عايز أمتحن",
    "الامتحان الإلكتروني",
    "محتاج امتحن",
    "I want to take the exam",
    "electronic exam",
    "I want the online exam",
    "ich möchte die Prüfung machen",
    "elektronische Prüfung",
    "je veux passer l'examen",
    "examen électronique",
  ]) {
    assert.equal(matchFaq(text)?.intent, "electronicExam", text);
    assert.equal(matchFaq(text)?.answer, undefined, text);
  }
  assert.equal(matchFaq("عايز امتحن")?.intent, "electronicExam");
});

test("electronic exam negatives: bare words, the FINAL exam, gating/result questions", () => {
  // Bare words alone stay dictionary searches (covered in the bare
  // single-word test too).
  for (const text of ["امتحان", "الامتحان", "الشفوي", "exam", "oral"]) {
    assert.equal(matchFaq(text), null, text);
  }
  // The FINAL exam never routes to the learning entry (follow-up
  // pending): it falls through, unmatched.
  for (const text of [
    "الامتحان النهائي",
    "عايز الامتحان النهائي",
    "الامتحان النهائي امتى",
    "I want to take the final exam",
    "final exam",
    "die Abschlussprüfung",
  ]) {
    assert.equal(matchFaq(text), null, text);
    assert.notEqual(matchFaq(text)?.intent, "learning", text);
    assert.notEqual(matchFaq(text)?.intent, "electronicExam", text);
  }
  // The exam-gating question stays excluded (already covered by the
  // EXCLUDED test — re-asserted here so the new matcher cannot
  // swallow it), and a result question is not an exam entry.
  for (const text of [
    "انا دخلت اول امتحان مش راضي ادخل الامتحان الثاني",
    "انا خلصت الامتحان الاول عايز ادخل الثاني",
    "عايز اعرف نتيجتي في الامتحان",
    "فين الامتحان",
    "الامتحان الثاني امتى",
    "I want to know my result in the exam",
  ]) {
    assert.equal(matchFaq(text), null, text);
  }
  // A plain «عايز ادخل الامتحان» (no ordinal) still enters.
  assert.equal(matchFaq("عايز ادخل الامتحان")?.intent, "electronicExam");
});

// ---------------------------------------------------------------------------
// Code rejected by the exam (user order 4 Dec 2026): the student says
// the code is wrong / refused when they enter it in the exam — the
// reply is the user's exact words + his Facebook page link (Messenger
// only). This is a SPECIFIC intent with an explicit reply he ordered —
// NOT the generic admin-contact fallback.
// ---------------------------------------------------------------------------

test("code-error in the exam: error word + code word, AR/EN/DE/FR", () => {
  for (const text of [
    "بكتب الرقم الكودي في الامتحان وبيقولي خطأ",
    "الرقم الكودي خطأ",
    "الكود غلط في الامتحان",
    "بيقولي الكود غلط",
    "كتبت الكود وطلع خطأ",
    "الامتحان مش قابل الكود",
    "الكود مرفوض",
    "الكود مش شغال في الامتحان",
    "الكود بتاعي غلط",
    "I enter the code in the exam and it says error",
    "the code is wrong",
    "my code doesn't work in the exam",
    "invalid code",
    "ich gebe den Code in der Prüfung ein und es sagt Fehler",
    "der Code ist falsch",
    "der Code funktioniert nicht in der Prüfung",
    "j'entre le code dans l'examen et ça dit erreur",
    "le code est incorrect",
    "le code ne fonctionne pas dans l'examen",
  ]) {
    const hit = matchFaq(text);
    assert.equal(hit?.intent, "codeError", text);
    assert.equal(hit?.answer, CODE_ERROR_REPLY, text);
    assert.equal(faqAnswerFor(text), CODE_ERROR_REPLY, text);
  }
  // The reply is the user's exact words + his page link, verbatim.
  assert.equal(FAQ_ANSWERS.codeError, CODE_ERROR_REPLY);
  assert.ok(CODE_ERROR_REPLY.includes("https://www.facebook.com/ebram55"), "the admin page link rides along");
  assert.ok(!CODE_ERROR_REPLY.includes("اضغط"), "no اضغط");
  assert.ok(!CODE_ERROR_REPLY.includes("اكتب الأمر"), "no pointer text");
});

test("code-error negatives: get-code phrasings without an error word stay get-code", () => {
  for (const text of [
    "عايز الرقم الكودي",
    "الكود ضاع مني",
    "نسيت الكود",
    "الكود مش شغال",
    "الكود مش راضي يطلع",
    "الكود اتمسح",
    "مفيش كود",
    "the code doesn't work",
    "my code is not working",
    "der Code funktioniert nicht",
    "le code ne fonctionne pas",
    // «faux» was never in the ordered error list.
    "mon code est faux",
    "my code still hasn't arrived",
  ]) {
    assert.equal(matchFaq(text)?.intent, "getcode", text);
  }
  // Bare «الكود» alone stays a dictionary search.
  assert.equal(matchFaq("الكود"), null);
  // The generic admin-contact fallback stays unapproved: asking for
  // the admin with no code-error context matches nothing.
  for (const text of ["عايز اكلم الادمن", "عايز اتواصل مع حد", "مين المسؤول"]) {
    assert.equal(matchFaq(text), null, text);
  }
});

test("A3 bot info: bot or person, what can it do, its name", () => {
  for (const text of [
    "ده بوت ولا شخص؟",
    "ده بوت ولا انسان",
    "انت ممكن تساعدني في ايه",
    "تساعدني في ايه",
    "وظائف البوت ايه",
    "أنت اسمك إيه",
    "انت اسمك ايه",
    "بتعمل ايه",
    "انت مين",
    "انت بوت ولا بني آدم",
    "ايه اللي تقدر تعمله",
    "ممكن تعمل ايه",
    "وظيفتك ايه",
  ]) {
    assert.equal(matchFaq(text)?.intent, "botinfo", text);
  }
});

test("A4 download: install the app/program", () => {
  for (const text of [
    "احمل البرنامج منين",
    "عايز انزل التطبيق",
    "فين تحميل التطبيق",
    "ازاي اثبت التطبيق",
    "تثبيت البرنامج",
    "عايز احمل التطبيق للايفون",
    "التطبيق مش بينزل",
    "البرنامج مش راضي ينزل",
    "عايز لينك التحميل",
  ]) {
    assert.equal(matchFaq(text)?.intent, "download", text);
  }
});

// /donate (user order 10 Dec 2026): every listed phrase triggers the
// donate reply — including the bare words «تبرع» / "donate", which are
// a DELIBERATE exception to the single-token guardrail (they are the
// donate ask, not a lookup), and «التبرع» / «اتبرع» with diacritics
// or alef variants folded. A named dictionary word never triggers:
// «سلام», a Coptic word, "grace", a bare "support"/"donation"/«ادعم»
// with no donate context, and the slash command itself never reaches
// the matcher (parity handles /donate).
test("donate: every listed phrase triggers; dictionary words never do", () => {
  for (const text of [
    "تبرع",
    "التبرع",
    "تبرع؟",
    "عايز اتبرع",
    "عايزة اتبرع",
    "أنا عايز أتبرع",
    "أنا عايزة أتبرع",
    "عايزه اتبرع",
    "ازاي اتبرع",
    "ادعم القاموس",
    "عايز ادعم القاموس",
    "ساهم في القاموس",
    "donate",
    "Donate",
    "how can I donate",
    "i want to donate",
    "I want to donate to the dictionary",
    "support the dictionary",
    "how can I support the dictionary",
    "عايز اتبرع للقاموس",
    "ازاي اتبرع للقاموس",
    "عايزاتبرع",
  ]) {
    assert.equal(matchFaq(text)?.intent, "donate", text);
  }
  for (const text of [
    "سلام",
    "ⲁⲅⲁⲡⲏ",
    "grace",
    "support",
    "donation",
    "ادعم",
    "ساهم",
    "التطبيق",
    "/donate",
  ]) {
    assert.equal(matchFaq(text), null, text);
  }
  // «يعني ايه تبرع» stays a meaning question (searches تبرع), not a
  // donate ask — the meaning framing runs before the intents.
  assert.equal(matchFaq("يعني ايه تبرع")?.intent, "meaningWord");
});

test("A5 certificate: شهادة + action context", () => {
  for (const text of [
    "ازاي اخد الشهادة",
    "عايز الشهادة بتاعة الكورس",
    "اطلع الشهادة ازاي",
    "شهادة الكورس",
    "عايز استلم الشهادة",
    "ازاي اعمل الشهادة",
    "الشهادة بتطلع امتى",
    "خلصت وعايز الشهادة",
    "عايز شهادة المستوى الاول",
  ]) {
    assert.equal(matchFaq(text)?.intent, "certificate", text);
  }
});

test("keyboard: Telegram-only — NEVER an answer on Messenger", () => {
  // Messenger has no Coptic keyboard button/command, so every
  // keyboard phrasing (Arabic, English, German, French) returns
  // null and falls through to the dictionary search. The keyboard
  // intent lives only in Telegram's faq.js.
  for (const text of [
    "عايز كيبورد قبطي",
    "عايز الكيبورد القبطي",
    "فين لوحة المفاتيح",
    "مسطرة المسافات فين",
    "عايز الكيبورد",
    "عايز اكتب بالقبطي",
    "Coptic keyboard",
    "koptische Tastatur",
    "clavier copte",
    "الكيبورد؟",
  ]) {
    assert.equal(matchFaq(text), null, text);
    assert.equal(faqAnswerFor(text), null, text);
  }
  assert.equal("keyboard" in FAQ_ANSWERS, false, "no keyboard answer exists on Messenger");
});

test("A7 name writing: name + بالقبطي, with or without اكتب", () => {
  for (const text of [
    "اكتب اسمي بالقبطي",
    "عايز اكتب اسم امي بالحروف القبطية",
    "اكتبلي اسمي بالقبطي",
    "ازاي اكتب اسمي بالقبطي",
    "عايز اسمي بالقبطي",
    "اسمي بالقبطي ايه",
    "ترجم اسمي",
  ]) {
    assert.equal(matchFaq(text)?.intent, "name", text);
  }
});

test("A8 translate a phrase: 2+ content words, or 0 content words", () => {
  for (const text of [
    "ترجم",
    "ترجم الجملة دي",
    "ترجم السلام عليكم ورحمة الله",
    "ترجم من العربي للقبطي",
    "عايز اترجم جملة",
    "ترجم hello world",
    "ترجمي الجملة دي للانجليزي",
    "ترجم الفقرة دي",
    "عايز ترجمة",
    "ترجملي الكلام ده",
  ]) {
    assert.equal(faqAnswerFor(text), A8, text);
    assert.equal(matchFaq(text)?.intent, "translatePhrase", text);
  }
  assert.equal(translateContentWordCount("ترجم"), 0);
  assert.equal(translateContentWordCount("ترجم الجملة دي"), 0);
  assert.equal(translateContentWordCount("ترجم السلام عليكم"), 2);
  assert.equal(translateContentWordCount("ترجم من العربي للقبطي"), 0);
  assert.equal(translateContentWordCount("مال"), -1);
});

test("translate ONE word: the dictionary — no FAQ reply, word returned for search", () => {
  for (const [text, word] of [
    ["ترجم سلام", "سلام"],
    ["ترجم كلمة سلام", "سلام"],
    ["ترجم hello", "hello"],
    ["ترجم الكلمة دي سلام", "سلام"],
    ["ترجمه كلمه سلام", "سلام"],
  ]) {
    const hit = matchFaq(text);
    assert.equal(hit?.intent, "translateOneWord", text);
    assert.equal(hit?.word, word, text);
    assert.equal(hit?.answer, undefined, text);
    assert.equal(faqAnswerFor(text), null, text);
    assert.equal(translateContentWordCount(text), 1, text);
  }
  // Translation as a TOPIC goes to learning, not the closed feature.
  assert.equal(matchFaq("عايز اتعلم الترجمه")?.intent, "learning");
});

test("meaning of a word: «معنى كلمة X» searches X itself", () => {
  for (const [text, word] of [
    ["عايز اعرف معنى كلمة نعمة", "نعمه"],
    ["ما معنى عقد باللغة القبطية", "عقد"],
    ["معنى كلمة اهلوج", "اهلوج"],
    ["عايز أعرف كلمة صيق باللغه القبطية", "صيق"],
    ["معنى كلمة سلام", "سلام"],
    ["يعني ايه كلمة نعمة", "نعمه"],
    ["ايه معنى عقد", "عقد"],
    ["عايز اعرف نعمة يعني ايه", "نعمه"],
  ]) {
    const hit = matchFaq(text);
    assert.equal(hit?.intent, "meaningWord", text);
    assert.equal(hit?.word, word, text);
    assert.equal(hit?.answer, undefined, text);
    assert.equal(faqAnswerFor(text), null, text);
  }
});

test("meaning extraction fires only on the framing pattern, with exactly one word left", () => {
  // No word after the framing → null (bare «معنى» behaves as before).
  assert.equal(matchFaq("معنى"), null);
  assert.equal(matchFaq("معنى كلمة"), null);
  // No framing at all → a bare word is still just a lookup.
  assert.equal(matchFaq("نعمة"), null);
  // Two content words after the framing → no extraction (intents win).
  assert.equal(matchFaq("عايز اعرف معنى الرقم الكودي")?.intent, "getcode");
  // «اعرف» without «كلمه» is not the framing: get-code still wins.
  assert.equal(matchFaq("عايز اعرف الكود")?.intent, "getcode");
  // «يعني» without «كلمه»/«اعرف» is not the meaning framing — but
  // «يعني ايه بوت» still asks what a bot is, so the bot-info intent
  // answers it (the يعني + بوت rule), never a meaning extraction.
  assert.equal(matchFaq("يعني ايه بوت")?.intent, "botinfo");
});

test("bot info: «اشرح البوت» / «explain this bot» / «البوت ده ايه» open the main menu", () => {
  for (const text of [
    "اشرح البوت دا",
    "اشرح البوت ده",
    "اشرحلي البوت",
    "اشرحلي البوت ده",
    "اشرح لي البوت",
    "شرح البوت",
    "عايز شرح البوت",
    "عايز شرح للبوت",
    "البوت ده ايه",
    "ايه البوت ده",
    "explain this bot",
    "explain the bot",
    "what is this bot",
  ]) {
    assert.equal(matchFaq(text)?.intent, "botinfo", text);
  }
  // «اشرحلي كلمة سلام» has no «بوت» token: it is NOT bot-info.
  assert.notEqual(matchFaq("اشرحلي كلمة سلام")?.intent, "botinfo");
  assert.equal(matchFaq("اشرحلي كلمة سلام"), null);
});

test("meaning of a word: «يعني ايه X» / «X يعني ايه» searches X itself", () => {
  for (const [text, word] of [
    ["يعني ايه مريم", "مريم"],
    ["مريم يعني ايه", "مريم"],
    ["يعني ايه سلام", "سلام"],
  ]) {
    const hit = matchFaq(text);
    assert.equal(hit?.intent, "meaningWord", text);
    assert.equal(hit?.word, word, text);
    assert.equal(hit?.answer, undefined, text);
  }
  // A feature word is never the meaning word: the intents decide.
  assert.equal(matchFaq("يعني ايه الكود")?.intent, "getcode");
  assert.equal(matchFaq("يعني ايه تعلم")?.intent, "learning");
  assert.equal(matchFaq("يعني ايه الشهاده")?.intent, "certificate");
  assert.equal(matchFaq("يعني ايه البوت")?.intent, "botinfo");
  // The same guard on the existing «ايه معنى X» branch: «الكود» is
  // a feature word, not a dictionary word to look up.
  assert.equal(matchFaq("ايه معنى الكود")?.intent, "getcode");
  assert.equal(matchFaq("ايه معنى الشهاده")?.intent, "certificate");
  assert.equal(matchFaq("ايه معنى تعلم")?.intent, "learning");
  // Negatives: no content word → null; a translate verb is not a
  // meaning word (translatePhrase, unchanged); several content words
  // → no extraction, the code-error reply wins untouched.
  assert.equal(matchFaq("يعني ايه"), null);
  assert.equal(matchFaq("يعني ايه ترجم")?.intent, "translatePhrase");
  assert.notEqual(matchFaq("يعني ايه ترجم")?.intent, "meaningWord");
  assert.equal(matchFaq("يعني ايه الكود بتاعي غلط")?.intent, "codeError");
});

test("no match: bare single words fall through to dictionary search", () => {
  for (const text of [
    "مال",
    "ⲁⲅⲁⲡⲏ",
    "سلام",
    "تعلم",
    "اتعلم",
    "دروس",
    "كود",
    "شهادة",
    "كيبورد",
    "تحميل",
    "تثبيت",
    "بوت",
    "hello",
    // Bare exam/oral words alone stay dictionary searches too (user
    // order 4 Dec 2026): «امتحان» / «الشفوي» / "exam" / "oral".
    "امتحان",
    "الامتحان",
    "الشفوي",
    "شفوي",
    "exam",
    "oral",
  ]) {
    assert.equal(matchFaq(text), null, text);
  }
});

test("no match: commands and taps pass through unchanged", () => {
  for (const text of ["/getcode", "/start", "/learnhere", "/copticname", "/links", "/help", "/cert"]) {
    assert.equal(matchFaq(text), null, text);
  }
});

test("EXCLUDED: the exam-gating question has no answer, in any phrasing", () => {
  for (const text of [
    "انا دخلت اول امتحان مش راضي ادخل الامتحان الثاني",
    "دخلت الامتحان الاول ومش عارف ادخل التاني",
    "فين الامتحان",
    "الامتحان الثاني امتى",
    "عايز اعرف نتيجتي في الامتحان",
    "انا خلصت الامتحان الاول عايز ادخل الثاني",
  ]) {
    assert.equal(matchFaq(text), null, text);
  }
});

test("no match: plain questions with no FAQ intent", () => {
  for (const text of [
    "ايه ده",
    "السلام عليكم",
    // Writing in Coptic with no name word is a keyboard question —
    // Telegram-only, so Messenger answers nothing.
    "عايز اكتب بالقبطي",
  ]) {
    assert.equal(matchFaq(text), null, text);
  }
  // «اكتب اسمي» IS a name ask (user 8 Dec 2026: «اكتبلي اسم ...» is a
  // name ask) — it enters the name flow with the registered name, like
  // «عايز اسمي» already does.
  assert.deepEqual(matchFaq("اكتب اسمي"), { intent: "name", name: undefined });
});

// ---------------------------------------------------------------------------
// Multilingual (user order 4 Dec 2026): the same intents understand
// English, German and French. ANSWERS STAY IN ARABIC exactly as
// approved — only the triggers are multilingual.
// ---------------------------------------------------------------------------

test("normalization (Latin): diacritics folded, accents optional", () => {
  assert.equal(normalizeFaqText("télécharger"), "telecharger");
  assert.equal(normalizeFaqText("où est mon code"), "ou est mon code");
  assert.equal(normalizeFaqText("ich möchte Koptisch lernen"), "ich mochte koptisch lernen");
  assert.equal(normalizeFaqText("Übersetze diesen Satz"), "ubersetze diesen satz");
  assert.equal(normalizeFaqText("j'ai oublié mon code"), "j ai oublie mon code");
  assert.equal(normalizeFaqText("wie heißt du"), "wie heisst du");
  assert.equal(normalizeFaqText("straße"), "strasse");
  assert.equal(normalizeFaqText("je suis débutant"), "je suis debutant");
  // Accented and unaccented forms match the same intent.
});

test("A1 get-code (EN/DE/FR)", () => {
  for (const text of [
    "how do I get the code",
    "I forgot my code",
    "where is my code",
    "the code doesn't work",
    "I need my code",
    "how can I get my code",
    "what is the code",
    "my code is not working",
    "wie bekomme ich den Code",
    "ich habe meinen Code vergessen",
    "der Code funktioniert nicht",
    "wo ist mein Code",
    "was ist der Code",
    "comment obtenir le code",
    "j'ai oublié mon code",
    "le code ne fonctionne pas",
    "où est mon code",
    "mon code est faux",
    "c'est quoi le code",
  ]) {
    assert.equal(matchFaq(text)?.intent, "getcode", text);
  }
  // Error-word phrasings are NOT get-code anymore (user order 4 Dec
  // 2026): "my code is wrong" / "mein Code ist falsch" route to
  // codeError — see the code-error test below. "mon code est faux"
  // stays get-code: «faux» was never in the ordered error list.
});

test("A2 learning (EN/DE/FR): learn / start / lessons / levels / pronunciation", () => {
  for (const text of [
    "I want to learn Coptic",
    "how do I start",
    "how to learn",
    "teach me Coptic",
    "I want to learn the Coptic language",
    "how do I pronounce Coptic letters",
    "what are the levels",
    "I am a beginner",
    "how do I read Coptic",
    "ich möchte Koptisch lernen",
    "wie fange ich an",
    "Koptisch lernen",
    "ich will die Aussprache lernen",
    "was sind die Lektionen",
    "ich bin Anfänger",
    "je veux apprendre le copte",
    "comment commencer",
    "apprendre le copte",
    "comment prononcer les lettres coptes",
    "quels sont les niveaux",
    "je suis débutant",
    "je veux suivre des cours de copte",
  ]) {
    assert.equal(matchFaq(text)?.intent, "learning", text);
  }
  // «what does learn mean» behaves like Arabic «يعني ايه تعلم»:
  // the learning intent, not a meaning lookup.
  for (const text of ["what does learn mean", "was bedeutet lernen", "que signifie apprendre", "يعني ايه تعلم"]) {
    assert.equal(matchFaq(text)?.intent, "learning", text);
  }
});

// Pronounce ANY word (user order Dec 2026): the student asks the bot
// to pronounce any word, naming none — the direct reply «نعم، قم
// بكتابة أي كلمة للبحث». Runs BEFORE learning: the pronounce verb
// would otherwise reach the learning intent.
const PRONOUNCE_ANY_REPLY = "نعم، قم بكتابة أي كلمة للبحث";

test("pronounce any word: verb + any-marker + word, no extra content word", () => {
  assert.equal(FAQ_ANSWERS.pronounceAny, PRONOUNCE_ANY_REPLY);
  for (const text of [
    "قبطي انطقلي اي كلمه",
    "انطقلي اي كلمه",
    "انطق لي أي كلمة",
    "ممكن تنطقلي اي كلمة",
    "pronounce any word",
    "say any word",
    "please pronounce any word",
    "pronounce any coptic word",
    "irgendein Wort",
    "n'importe quel mot",
  ]) {
    assert.equal(matchFaq(text)?.intent, "pronounceAny", text);
    assert.equal(matchFaq(text)?.answer, PRONOUNCE_ANY_REPLY, text);
  }
  assert.equal(faqAnswerFor("انطقلي اي كلمه"), PRONOUNCE_ANY_REPLY);
  // A specific named word is NOT pronounceAny: it goes to the
  // dictionary search for THAT word (never learning, never
  // pronounceAny). «ايه» is not «اي»: the any-marker is missing, and
  // the extra word سلام blocks the match either way.
  for (const text of ["ايه نطق كلمه سلام", "انطقلي اي كلمه سلام"]) {
    assert.deepEqual(matchFaq(text), { intent: "pronounceWord", word: "سلام" }, text);
  }
  // A feature word is never the word to look up: «ايه نطق كلمه
  // الكود» is a get-code question.
  assert.equal(matchFaq("ايه نطق كلمه الكود")?.intent, "getcode");
  // Guardrails: «ازاي انطق حرف الالف» stays learning (a letter, not
  // a word, and no «اي» + «كلمه» pair); a Coptic word stays a
  // dictionary search (null).
  assert.equal(matchFaq("ازاي انطق حرف الالف")?.intent, "learning");
  assert.equal(matchFaq("ايه نطق كلمه ⲁⲃⲃⲁ"), null);
  // Pronunciation of letters in EN/DE/FR stays learning too.
  assert.equal(matchFaq("how do I pronounce Coptic letters")?.intent, "learning");
  assert.equal(matchFaq("comment prononcer les lettres coptes")?.intent, "learning");
  // No any-marker («عايز انطق كلمه») is not pronounceAny either.
  assert.equal(matchFaq("عايز انطق كلمه")?.intent, "learning");
});

test("A3 bot info (EN/DE/FR)", () => {
  for (const text of [
    "what can you do",
    "are you a bot or a person",
    "what do you do",
    "who are you",
    "what is your name",
    "are you a robot or a human",
    "what can you help me with",
    "was kannst du",
    "bist du ein Bot oder ein Mensch",
    "was machst du",
    "wer bist du",
    "wie heißt du",
    "que peux-tu faire",
    "es-tu un robot ou une personne",
    "que fais-tu",
    "qui es-tu",
    "comment tu t'appelles",
  ]) {
    assert.equal(matchFaq(text)?.intent, "botinfo", text);
  }
});

test("A4 download (EN/DE/FR)", () => {
  for (const text of [
    "how do I download the app",
    "I can't download the app",
    "download link",
    "where is the download link",
    "how to install the app on Android",
    "wie lade ich die App herunter",
    "ich kann die App nicht herunterladen",
    "ich will die App herunterladen",
    "comment télécharger l'application",
    "je n'arrive pas à télécharger l'application",
    "le lien de téléchargement",
  ]) {
    assert.equal(matchFaq(text)?.intent, "download", text);
  }
});

test("A5 certificate (EN/DE/FR)", () => {
  for (const text of [
    "how do I get the certificate",
    "I want the certificate",
    "when do I get the certificate",
    "my certificate",
    "wie bekomme ich das Zertifikat",
    "ich möchte das Zertifikat",
    "wann bekomme ich das Zertifikat",
    "comment obtenir le certificat",
    "je veux le certificat",
    "quand est-ce que je reçois le certificat",
  ]) {
    assert.equal(matchFaq(text)?.intent, "certificate", text);
  }
});

test("A7 name writing (EN/DE/FR): name + Coptic, with or without a write verb", () => {
  for (const text of [
    "write my name in Coptic",
    "my name in Coptic",
    "how do I write my name in Coptic",
    "schreib meinen Namen auf Koptisch",
    "mein Name auf Koptisch",
    "écris mon nom en copte",
    "mon nom en copte",
    "comment écrire mon nom en copte",
    "translate my name",
    "übersetze meinen Namen",
    "traduis mon nom",
  ]) {
    assert.equal(matchFaq(text)?.intent, "name", text);
  }
});

test("A7 name-need: want/need + a name, Arabic and EN/DE/FR (live example «محتاج اسم مينا»)", () => {
  for (const text of [
    "محتاج اسم مينا",
    "عايز اسم جرجس",
    "عايز اسمي",
    "محتاج اسمي",
    "ابعتلي اسمي بالقبطي",
    "عايز اسمي بالقبطي",
    "هات اسمي",
    "محتاج اسم مينا ضروري",
    "I need the name Mina",
    "I want my name",
    "I need my name",
    "I want the name George",
    "ich brauche den Namen Mina",
    "ich möchte meinen Namen",
    "ich brauche den Namen Georg",
    "je veux mon nom",
    "j'ai besoin du nom Mina",
    "je veux le nom de Mina",
  ]) {
    assert.equal(matchFaq(text)?.intent, "name", text);
  }
});

test("A7 name-need guardrail: a thing's name is NOT a person", () => {
  // «عايز اسم الدرس» is a lesson question, never the name intent.
  assert.notEqual(matchFaq("عايز اسم الدرس")?.intent, "name");
  for (const text of ["اسم الكتاب ايه", "اسم التطبيق ايه", "عايز اسم الكتاب"]) {
    assert.equal(matchFaq(text), null, text);
  }
  for (const text of [
    "I want the name of the lesson",
    "the name of the lesson",
    "ich will den Namen der Lektion",
    "je veux le nom de la leçon",
  ]) {
    assert.notEqual(matchFaq(text)?.intent, "name", text);
  }
});

test("A8 translate a phrase (EN/DE/FR): 2+ content words, or 0 content words", () => {
  for (const text of [
    "translate",
    "translate this sentence",
    "translate this text",
    "translate this sentence into Coptic",
    "translate hello world",
    "übersetze diesen Satz",
    "übersetze diesen Text",
    "Übersetze diesen Satz ins Koptische",
    "traduis cette phrase",
    "traduis ce texte",
    "traduis cette phrase en copte",
  ]) {
    assert.equal(faqAnswerFor(text), A8, text);
    assert.equal(matchFaq(text)?.intent, "translatePhrase", text);
  }
  assert.equal(translateContentWordCount("translate"), 0);
  assert.equal(translateContentWordCount("translate this sentence"), 0);
  assert.equal(translateContentWordCount("translate hello world"), 2);
  assert.equal(translateContentWordCount("übersetze diesen Satz"), 0);
  assert.equal(translateContentWordCount("traduis cette phrase"), 0);
});

test("translate ONE word (EN/DE/FR): the dictionary — no FAQ reply, word returned", () => {
  for (const [text, word] of [
    ["translate grace", "grace"],
    ["translate hello", "hello"],
    ["übersetze liebe", "liebe"],
    ["übersetze das Wort liebe", "liebe"],
    ["traduis amour", "amour"],
    ["traduis le mot amour", "amour"],
  ]) {
    const hit = matchFaq(text);
    assert.equal(hit?.intent, "translateOneWord", text);
    assert.equal(hit?.word, word, text);
    assert.equal(hit?.answer, undefined, text);
    assert.equal(faqAnswerFor(text), null, text);
    assert.equal(translateContentWordCount(text), 1, text);
  }
});

test("meaning of a word (EN/DE/FR): «what does X mean» searches X itself", () => {
  for (const [text, word] of [
    ["what does grace mean", "grace"],
    ["what is the meaning of grace", "grace"],
    ["what does grace mean in Coptic", "grace"],
    ["what does the word grace mean", "grace"],
    ["was bedeutet Liebe", "liebe"],
    ["was heißt Liebe auf Koptisch", "liebe"],
    ["que signifie amour", "amour"],
    ["c'est quoi amour", "amour"],
    ["que veut dire amour", "amour"],
    ["que signifie le mot amour", "amour"],
  ]) {
    const hit = matchFaq(text);
    assert.equal(hit?.intent, "meaningWord", text);
    assert.equal(hit?.word, word, text);
    assert.equal(hit?.answer, undefined, text);
    assert.equal(faqAnswerFor(text), null, text);
  }
  // No word after the framing → null; two content words → null.
  assert.equal(matchFaq("what does it mean"), null);
  assert.equal(matchFaq("was bedeutet das"), null);
  assert.equal(matchFaq("what does grace and peace mean"), null);
  // Identity questions about a bot feature go to the intents, not a lookup.
  assert.equal(matchFaq("what is the code")?.intent, "getcode");
  assert.equal(matchFaq("c'est quoi le code")?.intent, "getcode");
  assert.equal(matchFaq("was ist der Code")?.intent, "getcode");
  assert.equal(matchFaq("what is the certificate")?.intent, "certificate");
});

test("no match: bare single words in EN/DE/FR fall through to dictionary search", () => {
  for (const text of ["grace", "Liebe", "amour", "learn", "code", "download", "certificate", "name"]) {
    assert.equal(matchFaq(text), null, text);
  }
});

// ---------------------------------------------------------------------------
// Deep anticipation (user order 4 Dec 2026): typos, other dialects,
// code-switching, bare command names, «word + ؟», vague phrasings,
// statements-as-facts, level-specific questions. Answers stay in
// Arabic; «اضغط» appears in NO answer.
// ---------------------------------------------------------------------------

test("no «اضغط» and no «اكتب الأمر» in any FAQ answer", () => {
  for (const answer of Object.values(FAQ_ANSWERS)) {
    assert.ok(!answer.includes("اضغط"), answer);
    assert.ok(!answer.includes("اكتب الأمر"), answer);
  }
  assert.equal(FAQ_ANSWERS.translatePhrase, A8);
});

test("typos and sloppy typing: repeated letters collapse, one-letter slips in key words", () => {
  for (const [text, intent] of [
    ["الكوود مش شغال", "getcode"],
    ["اتعلمم قبطي", "learning"],
    ["عايز اتعلمم", "learning"],
    ["تعللم قبطي", "learning"],
    ["الشهااده بتطلع امتى", "certificate"],
    // One-letter slip in the code word + an error word: the code-error
    // intent, not get-code (user order 4 Dec 2026).
    ["my cdoe is wrong", "codeError"],
    ["i want to leran coptic", "learning"],
    ["how do i get the certifcate", "certificate"],
    ["dowload the app", "download"],
    ["how do i dowload the app", "download"],
  ]) {
    assert.equal(matchFaq(text)?.intent, intent, text);
  }
  // Missing spaces: the intent words survive inside a fused token.
  for (const [text, intent] of [
    ["عايزاتعلم", "learning"],
    ["عايزالكود", "getcode"],
    ["عايزالشهاده", "certificate"],
    ["عايزتحميل التطبيق", "download"],
    ["عايزاسمي", "name"],
  ]) {
    assert.equal(matchFaq(text)?.intent, intent, text);
  }
  // A fused thing-name is still not a person.
  assert.notEqual(matchFaq("عايزاسمالدرس")?.intent, "name");
});

test("other Arabic dialects: Levantine / Gulf / Maghrebi want-how-where words", () => {
  for (const [text, intent] of [
    ["بدي أتعلم", "learning"],
    ["بدي الكود", "getcode"],
    ["بدي اسمي", "name"],
    ["أريد الكود", "getcode"],
    ["وين الكود", "getcode"],
    ["وين الشهاده", "certificate"],
    ["كيفاش نتعلم", "learning"],
    ["بغيت نتعلم", "learning"],
    ["بغيت نتعلم قبطي", "learning"],
    ["شلون أتعلم", "learning"],
    ["شنو الكود", "getcode"],
    ["كيف اتعلم اللغه القبطيه", "learning"],
    ["اريد اسمي", "name"],
    ["ابغي اسمي", "name"],
  ]) {
    assert.equal(matchFaq(text)?.intent, intent, text);
  }
});

test("code-switching: Arabic intent words + an English keyword still match", () => {
  for (const [text, intent] of [
    ["عايز اتعلم Coptic", "learning"],
    ["I want اتعلم قبطي", "learning"],
    ["الكود code", "getcode"],
    ["عايز code", "getcode"],
    ["فين ال download", "download"],
    ["عايز ال download", "download"],
    ["عايز ال certificate", "certificate"],
    ["عايز my name in Coptic", "name"],
  ]) {
    assert.equal(matchFaq(text)?.intent, intent, text);
  }
});

test("slash rule (user order 4 Dec 2026): a command counts ONLY with its slash — bare names are dictionary words", () => {
  // Bare command names (no slash) match NOTHING — they fall through
  // to dictionary search ("start" is a dictionary word). This
  // overrides the earlier deep-anticipation bare-command feature.
  for (const text of ["learnhere", "getcode", "copticname", "links", "start"]) {
    assert.equal(matchFaq(text), null, text);
    assert.equal(faqAnswerFor(text), null, text);
  }
  // The same names inside a longer message are still just words.
  for (const text of ["use learnhere", "send me the links"]) {
    assert.equal(matchFaq(text), null, text);
  }
  // Commands themselves never reach the matcher (parity handles them).
  for (const text of ["/learnhere", "/getcode", "/copticname", "/links", "/start"]) {
    assert.equal(matchFaq(text), null, text);
  }
  // Natural language never needed a slash — unaffected.
  assert.equal(matchFaq("how do I start")?.intent, "learning");
  assert.equal(matchFaq("get code")?.intent, "getcode");
  assert.equal(matchFaq("download link")?.intent, "download");
  assert.equal(matchFaq("write my name in Coptic")?.intent, "name");
  assert.equal(matchFaq("عايز الكود")?.intent, "getcode");
  assert.equal(matchFaq("عايز الشهادة")?.intent, "certificate");
});

test("name extraction: the name rides with the intent, or null when none is given", () => {
  for (const [text, name] of [
    ["محتاج اسم مينا", "مينا"],
    ["عايز اسم جرجس", "جرجس"],
    ["محتاج اسم مينا ضروري", "مينا"],
    ["عايز اسم مينا جرجس", "مينا جرجس"],
    // Two-part names stay whole (user 8 Dec 2026: «روماني صفوت» is
    // one two-part name — the bot must write both parts).
    ["اكتبلي اسم روماني صفوت", "روماني صفوت"],
    ["محتاج اسم روماني صفوت", "روماني صفوت"],
    ["اكتبلي اسم مينا", "مينا"],
    ["I need the name Mina", "Mina"],
    ["I want the name George", "George"],
    ["ich brauche den Namen Mina", "Mina"],
    ["ich brauche den Namen Georg", "Georg"],
    ["je veux le nom de Mina", "Mina"],
    ["j'ai besoin du nom Mina", "Mina"],
  ]) {
    const hit = matchFaq(text);
    assert.equal(hit?.intent, "name", text);
    assert.equal(hit?.name, name, text);
  }
  // No name in the message: the caller uses the registered name, or
  // asks directly — the matcher reports null, never a guess.
  for (const text of [
    "عايز اسمي",
    "محتاج اسمي",
    "هات اسمي",
    "عايز اسمي بالقبطي",
    "اسمي بالقبطي ايه",
    "عايز اكتب اسم امي بالحروف القبطية",
    "ابعتلي اسمي بالقبطي",
    "write my name in Coptic",
    "my name in Coptic",
    "I want my name",
    "ich möchte meinen Namen",
    "mein Name auf Koptisch",
    "je veux mon nom",
    "mon nom en copte",
    "ترجم اسمي",
    "translate my name",
    "عايزاسمي",
    "copticname",
  ]) {
    const hit = matchFaq(text);
    if (text === "copticname") {
      assert.equal(hit, null, text);
    } else {
      assert.equal(hit?.intent, "name", text);
      assert.equal(hit?.name, undefined, text);
    }
  }
  // extractFaqName directly: a thing's name is never a person.
  assert.equal(extractFaqName(faqTokens("عايز اسم الدرس")), null);
  assert.equal(extractFaqName(faqTokens("I want the name of the lesson")), null);
});

test("single intent-word + question mark is a question, not a lookup", () => {
  for (const [text, intent] of [
    ["الكود؟", "getcode"],
    ["الشهادة؟", "certificate"],
    ["الدروس؟", "learning"],
    ["التطبيق؟", "download"],
    ["code?", "getcode"],
    ["الدرس؟", "learning"],
  ]) {
    assert.equal(matchFaq(text)?.intent, intent, text);
  }
  // Not every «word + ؟» matches: a dictionary word stays a lookup,
  // and the keyboard stays OFF on Messenger.
  for (const text of ["سلام؟", "نعمه؟", "الكيبورد؟", "مال؟"]) {
    assert.equal(matchFaq(text), null, text);
  }
});

test("vague / indirect: lost, new, confused → learning or bot-info", () => {
  for (const [text, intent] of [
    ["مش عارف أبدأ منين", "learning"],
    ["أنا جديد ومش عارف أعمل إيه", "botinfo"],
    ["ممكن تساعدني", "botinfo"],
    ["أنا تايه", "botinfo"],
    ["مش فاهم حاجة", "botinfo"],
    ["انا جديد", "botinfo"],
    ["عندي سؤال", "botinfo"],
    ["البوت مش بيرد", "botinfo"],
    ["I'm new here", "botinfo"],
    ["I'm lost", "botinfo"],
    ["I don't understand", "botinfo"],
    ["can you help me", "botinfo"],
    ["ich bin neu", "botinfo"],
    ["ich verstehe nicht", "botinfo"],
    ["je ne comprends pas", "botinfo"],
    ["je suis perdu", "botinfo"],
    ["je suis nouveau", "botinfo"],
    ["I have a question", "botinfo"],
  ]) {
    assert.equal(matchFaq(text)?.intent, intent, text);
  }
});

test("statements as facts: complaints in disguise match the intent", () => {
  for (const [text, intent] of [
    ["الكود مش راضي يطلع", "getcode"],
    ["الشهادة لسه مطلعتش", "certificate"],
    ["التطبيق مش بينزل عندي", "download"],
    ["مش لاقي الدروس", "learning"],
    ["فين شهادتي", "certificate"],
    ["الشهاده ضاعت", "certificate"],
    ["التطبيق مش شغال", "download"],
    ["عايز احدث التطبيق", "download"],
    ["فين الاصدار الجديد", "download"],
    ["ايه هو التطبيق", "download"],
    ["my code still hasn't arrived", "getcode"],
    ["the certificate hasn't arrived yet", "certificate"],
    ["is the app free", "download"],
    ["الكود اتمسح", "getcode"],
    ["مفيش كود", "getcode"],
  ]) {
    assert.equal(matchFaq(text)?.intent, intent, text);
  }
});

test("level-specific questions reach learning", () => {
  for (const text of [
    "عايز اتعلم المستوى التاني",
    "دروس المستوى الأول فين",
    "i want to learn level 2",
    "lessons for level 1",
    "عايز اتعلم من الصفر",
    "انا صفر في القبطي",
    "ايه اول خطوه",
    "فين البدايه",
  ]) {
    assert.equal(matchFaq(text)?.intent, "learning", text);
  }
});

test("round-3 negatives: no admin contact, no other-language lessons, typos stay lookups", () => {
  // No admin-contact fallback, ever.
  for (const text of ["عايز اكلم الادمن", "عايز اتواصل مع حد", "مين المسؤول"]) {
    assert.equal(matchFaq(text), null, text);
  }
  // Learning ANOTHER language is not this bot's lessons.
  assert.equal(matchFaq("عايز اتعلم انجليزي"), null);
  assert.equal(matchFaq("i want to learn french"), null);
  // …unless Coptic is named too.
  assert.equal(matchFaq("عايز اتعلم انجليزي وقبطي")?.intent, "learning");
  // A typo'd dictionary word still searches the dictionary, as-is.
  assert.equal(matchFaq("نعمه"), null);
  assert.equal(matchFaq("نعمة"), null);
  assert.equal(matchFaq("grace"), null);
});

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// End-to-end wiring through POST /botcake (same harness as
// test/botcake-word-card-direct.test.js): the FAQ direct-entry plans
// must ride the Worker's direct send (the flow drops server-prepared
// text) with the envelope cleared, exactly like the word-card / name /
// get-code fixes — and each entry must land in the REAL flow, so a
// follow-up bare number keeps working (level choice -> level menu,
// cert picker -> code prompt, main menu -> its items).
// ---------------------------------------------------------------------------
import worker, { UserStore } from "../src/index.js";
import { MESSENGER_SEND_URL } from "../src/messenger.js";
import { copticNameReply } from "../src/coptic-name.js";
import { SHARE_CLOSING_TEXT, LINKS_TEXT, DONATE_TEXT } from "../src/messenger-parity.js";

const BOTCAKE_SECRET = "test-botcake-secret";
const PAGE_TOKEN = "test-page-token";
const PSID = "555000111333";

function fakeKv() {
  const store = new Map();
  const storage = {
    get: async (key) => store.get(key),
    put: async (key, value) => { store.set(key, value); },
    delete: async (key) => { store.delete(key); },
    list: async ({ prefix = "", startAfter, limit } = {}) => {
      let entries = [...store].filter(([key]) => key.startsWith(prefix)).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
      if (startAfter) entries = entries.filter(([key]) => key > startAfter);
      return new Map(limit ? entries.slice(0, limit) : entries);
    },
    setAlarm: async () => {},
  };
  const object = new UserStore({ storage }, {});
  return {
    store,
    object,
    idFromName: (name) => name,
    get: () => ({ fetch: (url, options) => object.fetch(new Request(url, options)) }),
  };
}

function recordingFetch(calls) {
  return async (url, options = {}) => {
    let body = null;
    try { body = JSON.parse(options.body ?? "null"); } catch { body = null; }
    calls.push({ url: String(url), method: options.method ?? "GET", body });
    return Response.json({ recipient_id: PSID, message_id: "mid.test-1" });
  };
}

async function postBotcake(body, kv, calls) {
  const restoreFetch = globalThis.fetch;
  globalThis.fetch = recordingFetch(calls);
  const tasks = [];
  const ctx = { waitUntil: (p) => { tasks.push(p); return p; } };
  try {
    const response = await worker.fetch(new Request("https://bot.test/botcake", {
      method: "POST",
      headers: { "content-type": "application/json", "x-botcake-secret": BOTCAKE_SECRET },
      body: JSON.stringify(body),
    }), { BOTCAKE_SECRET, MESSENGER_PAGE_TOKEN: PAGE_TOKEN, USERS: kv, RECORDED_AUDIO_BASE_URL: "https://example.r2.dev" }, ctx);
    assert.equal(response.status, 200);
    const envelope = await response.json();
    await Promise.allSettled(tasks);
    return { envelope, tasks };
  } finally {
    globalThis.fetch = restoreFetch;
  }
}

function directTextSends(calls) {
  return calls.filter((c) => c.url === MESSENGER_SEND_URL && typeof c.body?.message?.text === "string");
}

function directAttachmentSends(calls) {
  return calls.filter((c) => c.url === MESSENGER_SEND_URL && c.body?.message?.attachment);
}

function allTexts(envelope, calls) {
  return [envelope.text, envelope.text2, envelope.text3, ...directTextSends(calls).map((c) => c.body.message.text)].join("\n");
}

function namedKv() {
  const kv = fakeKv();
  kv.store.set(`user:msgr:${PSID}`, { name: "Tester" });
  return kv;
}

test("e2e /botcake: learning question opens the level choice directly, then 1 opens level 1", async () => {
  const kv = namedKv();
  const calls = [];
  const { envelope } = await postBotcake({ psid: PSID, text: "عايز اتعلم قبطي" }, kv, calls);
  assert.equal(envelope.text, "", "envelope text cleared after direct send");
  assert.equal(envelope.has_text, "no");
  const direct = directTextSends(calls);
  assert.equal(direct.length, 1, "exactly one direct text send for the level choice");
  assert.match(direct[0].body.message.text, /🎓 التعلم — اختر المستوى:/u, "the level choice itself, not a pointer");
  assert.match(direct[0].body.message.text, /1\. المستوى الأول/u);
  assert.ok(!direct[0].body.message.text.includes("اكتب الأمر"), "no pointer text anywhere");
  assert.equal(direct[0].body.message.quick_replies?.length, 2, "both levels as quick replies");
  // Follow-up: bare 1 picks level 1 from the live menu (flow-entry state).
  const calls2 = [];
  const { envelope: env2 } = await postBotcake({ psid: PSID, text: "1" }, kv, calls2);
  assert.match(allTexts(env2, calls2), /المستوى الأول — اختر:/u, "1 opens level 1's lessons");
});

test("e2e /botcake: oral-quiz question opens the level choice directly, then 1 opens level 1", async () => {
  const kv = namedKv();
  const calls = [];
  const { envelope } = await postBotcake({ psid: PSID, text: "عايز احل الشفوي" }, kv, calls);
  assert.equal(envelope.text, "", "envelope text cleared after direct send");
  assert.equal(envelope.has_text, "no");
  const direct = directTextSends(calls);
  assert.equal(direct.length, 1, "exactly one direct text send for the level choice");
  assert.match(direct[0].body.message.text, /🎓 التعلم — اختر المستوى:/u, "the same level choice as learning, not a pointer");
  assert.match(direct[0].body.message.text, /1\. المستوى الأول/u);
  assert.ok(!direct[0].body.message.text.includes("اكتب الأمر"), "no pointer text anywhere");
  assert.equal(direct[0].body.message.quick_replies?.length, 2, "both levels as quick replies");
  // Follow-up: bare 1 picks level 1 from the live menu (flow-entry state).
  const calls2 = [];
  const { envelope: env2 } = await postBotcake({ psid: PSID, text: "1" }, kv, calls2);
  assert.match(allTexts(env2, calls2), /المستوى الأول — اختر:/u, "1 opens level 1's lessons");
});

test("e2e /botcake: electronic-exam question opens the level choice directly, then 2 opens level 2", async () => {
  const kv = namedKv();
  const calls = [];
  const { envelope } = await postBotcake({ psid: PSID, text: "عايز امتحن" }, kv, calls);
  assert.equal(envelope.text, "", "envelope text cleared after direct send");
  assert.equal(envelope.has_text, "no");
  const direct = directTextSends(calls);
  assert.equal(direct.length, 1, "exactly one direct text send for the level choice");
  assert.match(direct[0].body.message.text, /🎓 التعلم — اختر المستوى:/u, "the same level choice as learning, not a pointer");
  assert.match(direct[0].body.message.text, /2\. المستوى الثاني/u);
  assert.ok(!direct[0].body.message.text.includes("اكتب الأمر"), "no pointer text anywhere");
  // Follow-up: bare 2 picks level 2 from the live menu (flow-entry state).
  const calls2 = [];
  const { envelope: env2 } = await postBotcake({ psid: PSID, text: "2" }, kv, calls2);
  assert.match(allTexts(env2, calls2), /المستوى الثاني — اختر:/u, "2 opens level 2's lessons");
});

test("e2e /botcake: code-error question gets the exact reply + the admin page link", async () => {
  const kv = namedKv();
  const calls = [];
  const { envelope } = await postBotcake({ psid: PSID, text: "الكود غلط في الامتحان" }, kv, calls);
  assert.equal(envelope.text, "", "envelope text cleared after direct send");
  assert.equal(envelope.has_text, "no");
  const direct = directTextSends(calls);
  assert.equal(direct.length, 1, "exactly one direct text send for the reply");
  assert.equal(direct[0].body.message.text, CODE_ERROR_REPLY, "the user's exact words + his page link, verbatim");
  assert.ok(direct[0].body.message.text.includes("https://www.facebook.com/ebram55"), "the admin page link rides along");
});

// /donate (10 Dec 2026, short reply; PHASE 2: standalone donations
// page): the donate ask — Arabic phrase and English phrase alike —
// gets the donate text itself, WHOLE in one direct send (two lines:
// the short line + the standalone donations-page link), with the
// envelope cleared so the flow sends nothing and leaves no stale text
// behind. No payment details ride along — the page carries them.
test("e2e /botcake: donate question gets the donate text whole, in one direct send", async () => {
  for (const text of ["عايز اتبرع", "أنا عايز أتبرع", "how can I donate"]) {
    const kv = namedKv();
    const calls = [];
    const { envelope } = await postBotcake({ psid: PSID, text }, kv, calls);
    assert.equal(envelope.text, "", "envelope text cleared after direct send");
    assert.equal(envelope.text2, "", "envelope text2 cleared");
    assert.equal(envelope.text3, "", "envelope text3 cleared");
    assert.equal(envelope.has_text, "no");
    const direct = directTextSends(calls);
    assert.equal(direct.length, 1, `exactly one direct text send for ${text}`);
    assert.equal(direct[0].body.message.text, DONATE_TEXT, "the donate text verbatim, whole, unsplit");
    assert.equal([...DONATE_TEXT].length, 88, "donate text is 88 chars");
    assert.equal(DONATE_TEXT, `يمكنك التبرع للقاموس القبطي الناطق عن طريق:\nhttps://copticdictionry.neocities.org/donate`, "the donate text verbatim, two lines");
    assert.ok(DONATE_TEXT.includes("https://copticdictionry.neocities.org/donate"), "donate link is the Neocities donations page");
    assert.ok(!DONATE_TEXT.includes("github.io/coptic-dictionary-web/donate"), "old GitHub Pages donate link is gone");
    assert.ok(!DONATE_TEXT.includes("ipn.eg"), "no payment link in the donate text");
    assert.ok(!DONATE_TEXT.includes("ko-fi"), "no payment link in the donate text");
  }
});

test("e2e /botcake: get-code question starts the flow at the phone step", async () => {
  const kv = namedKv();
  const calls = [];
  const { envelope } = await postBotcake({ psid: PSID, text: "how do I get the code" }, kv, calls);
  assert.equal(envelope.text, "", "envelope text cleared after direct send");
  assert.equal(envelope.has_text, "no");
  const direct = directTextSends(calls);
  assert.equal(direct.length, 1, "exactly one direct text send for the phone prompt");
  assert.equal(direct[0].body.message.text, "📱 اكتب رقم موبايلك:", "the phone step itself, not a pointer");
});

test("e2e /botcake: certificate question opens the level picker directly, then 1 asks for the code", async () => {
  const kv = namedKv();
  const calls = [];
  const { envelope } = await postBotcake({ psid: PSID, text: "عايز الشهادة" }, kv, calls);
  assert.equal(envelope.text, "", "envelope text cleared after direct send");
  assert.equal(envelope.has_text, "no");
  const direct = directTextSends(calls);
  assert.equal(direct.length, 1, "exactly one direct text send for the level picker");
  assert.match(direct[0].body.message.text, /🎓 اختر مستوى الشهادة:/u, "the level picker itself, not a pointer");
  assert.match(direct[0].body.message.text, /1\. المستوى الأول/u);
  assert.match(direct[0].body.message.text, /2\. المستوى الثاني/u);
  assert.ok(!direct[0].body.message.text.includes("اكتب الأمر"), "no pointer text anywhere");
  // Follow-up: bare 1 enters level 1's existing cert flow (ask for the code).
  const calls2 = [];
  const { envelope: env2 } = await postBotcake({ psid: PSID, text: "1" }, kv, calls2);
  assert.match(allTexts(env2, calls2), /أدخل الرقم الكودي\./u, "1 asks for the certificate code");
});

test("e2e /botcake: name question with a name answers in Coptic directly", async () => {
  const kv = namedKv();
  for (const text of ["محتاج اسم مينا", "I need the name Mina"]) {
    const calls = [];
    const { envelope } = await postBotcake({ psid: PSID, text }, kv, calls);
    assert.equal(envelope.text, "", "envelope text cleared after direct send");
    assert.equal(envelope.has_text, "no");
    const direct = directTextSends(calls);
    assert.equal(direct.length, 1, "exactly one direct text send for the name");
    assert.equal(direct[0].body.message.text, "كتابة اسمك بالقبطية: Ⲙⲏⲛⲁ", "Mina in Coptic, directly");
  }
});

test("e2e /botcake: name question without a name uses the registered name", async () => {
  const kv = namedKv();
  const calls = [];
  const { envelope } = await postBotcake({ psid: PSID, text: "عايز اسمي" }, kv, calls);
  assert.equal(envelope.text, "", "envelope text cleared after direct send");
  assert.equal(envelope.has_text, "no");
  const direct = directTextSends(calls);
  assert.equal(direct.length, 1, "exactly one direct text send for the name");
  assert.equal(direct[0].body.message.text, copticNameReply("Tester"), "the registered name in Coptic");
});

test("e2e /botcake: name question without a name and no registered name asks directly", async () => {
  const kv = fakeKv();
  kv.store.set(`user:msgr:${PSID}`, {});
  const calls = [];
  const { envelope } = await postBotcake({ psid: PSID, text: "عايز اسمي" }, kv, calls);
  assert.equal(envelope.text, "", "envelope text cleared after direct send");
  assert.equal(envelope.has_text, "no");
  const direct = directTextSends(calls);
  assert.equal(direct.length, 1, "exactly one direct text send for the prompt");
  assert.equal(direct[0].body.message.text, "✍️ اكتب اسمك بالعربي أو بالإنجليزي:", "a direct prompt, never a pointer");
});

test("e2e /botcake: bot-info question opens the MAIN MENU itself, then 3 opens the cert picker", async () => {
  const kv = namedKv();
  const calls = [];
  const { envelope } = await postBotcake({ psid: PSID, text: "انت مين" }, kv, calls);
  assert.equal(envelope.text, "", "envelope text cleared after direct send");
  assert.equal(envelope.has_text, "no");
  const direct = directTextSends(calls);
  // The menu text is 392 chars and the envelope caps chunks at 300,
  // so it rides as two direct sends; the quick replies ride the last.
  assert.equal(direct.length, 2, "the menu text split into two direct sends at the 300-char chunk cap");
  const menuText = direct.map((c) => c.body.message.text).join("\n");
  assert.match(menuText, /📖 القاموس القبطي — القائمة/u, "the main menu itself, not a capabilities text");
  assert.match(menuText, /1\. 🔍 بحث/u);
  assert.match(menuText, /3\. 🎓 الشهادة/u);
  assert.ok(!menuText.includes("اكتب الأمر"), "no pointer text anywhere");
  assert.equal(direct[direct.length - 1].body.message.quick_replies?.length, 8, "all eight menu items as quick replies");
  // Follow-up: bare 3 picks الشهادة from the live main menu.
  const calls2 = [];
  const { envelope: env2 } = await postBotcake({ psid: PSID, text: "3" }, kv, calls2);
  assert.match(allTexts(env2, calls2), /🎓 اختر مستوى الشهادة:/u, "3 opens the certificate level picker");
});

test("download content covers every system (user order 4 Dec 2026)", () => {
  for (const [label, needle] of [
    ["Android", "التطبيق (أندرويد)"],
    ["iOS", "تطبيق الآيفون (iOS)"],
    ["iPhone video", "فيديو شرح تثبيت تطبيق الآيفون"],
    ["Windows", "تطبيق الويندوز (Windows)"],
    ["Mac M1", "تطبيق الماك بمعالجات Apple Silicon (M1 وما بعدها)"],
    ["Mac Intel", "تطبيق الماك بمعالجات Intel"],
    ["Linux", "تطبيق لينكس (Linux)"],
    ["website", "الموقع الإلكتروني"],
    ["Telegram bot", "تيليجرام"],
    ["Messenger bot", "ماسنجر"],
    ["WhatsApp bot", "واتساب"],
    ["Coptic2 bot", "بوت تعلم اللغات القديمة"],
  ]) {
    assert.ok(LINKS_TEXT.includes(needle), `the /links list links ${label}`);
  }
});

test("e2e /botcake: download question sends the /links list itself (all 12 links, no poster, no share line)", async () => {
  const kv = namedKv();
  const calls = [];
  const { envelope } = await postBotcake({ psid: PSID, text: "عايز انزل التطبيق" }, kv, calls);
  assert.equal(envelope.text, "", "envelope text cleared after direct send");
  assert.equal(envelope.has_text, "no");
  const direct = directTextSends(calls);
  const joined = direct.map((c) => c.body.message.text).join("\n");
  assert.equal(joined, LINKS_TEXT, "the direct reply is the verbatim links list");
  for (const needle of [
    "is.gd/copticdictionary",
    "neocities.org/",
    "t.me/Coptic_Dictionary_bot",
    "m.me/Copticdictionary",
    "wa.me/message/WSYPILDL7WV7C1",
    "neocities.org/iphone",
    "is.gd/khmi_iphone_vid",
    "is.gd/khmi_windows",
    "is.gd/khmi_mac_m1",
    "is.gd/khmi_mac_intel",
    "is.gd/khmi_linux",
    "t.me/Coptic2_bot",
  ]) {
    assert.ok(joined.includes(needle), `the direct reply links ${needle}`);
  }
  assert.ok(!joined.includes("إطلاق النسخة الثانية"), "no announcement text on a download question");
  assert.ok(!joined.includes(SHARE_CLOSING_TEXT), "no share closing line on a download question");
  assert.ok(!joined.includes("اكتب الأمر"), "no pointer text anywhere");
  const images = directAttachmentSends(calls);
  assert.equal(images.length, 0, "no poster image on a download question");
});

test("e2e /botcake: slash rule — slash commands act, bare names are dictionary searches", async () => {
  // Slash commands act through the parity layer.
  const slashCases = [
    ["/start", /اكتب الأمر باللغة الإنجليزية مع علامة \/ لاستدعاء طلبك:/u, "welcome text"],
    ["/links", /روابط القاموس القبطي/u, "links list"],
    ["/getcode", /📱 اكتب رقم موبايلك:/u, "phone prompt"],
    ["/menu", /📖 القاموس القبطي — القائمة/u, "main menu"],
    ["/learnhere", /🎓 التعلم — اختر المستوى:/u, "learn levels"],
    ["/copticname", /✍️ اكتب اسمك بالعربي أو بالإنجليزي:/u, "ask-name prompt"],
  ];
  for (const [text, pattern, label] of slashCases) {
    const kv = namedKv();
    const calls = [];
    const { envelope } = await postBotcake({ psid: PSID, text }, kv, calls);
    assert.match(allTexts(envelope, calls), pattern, `${text} acts (${label})`);
  }
  // Bare names (no slash) are dictionary words: none of the flow
  // entries may fire.
  const flowMarkers = [
    "📖 القاموس القبطي — القائمة",
    "📱 اكتب رقم موبايلك:",
    "🎓 التعلم — اختر المستوى:",
    "🎓 اختر مستوى الشهادة:",
    "كتابة اسمك بالقبطية:",
    "✍️ اكتب اسمك بالعربي أو بالإنجليزي:",
    "إطلاق النسخة الثانية",
  ];
  for (const text of ["start", "links", "getcode", "learnhere", "copticname"]) {
    const kv = namedKv();
    const calls = [];
    const { envelope } = await postBotcake({ psid: PSID, text }, kv, calls);
    const combined = allTexts(envelope, calls);
    for (const marker of flowMarkers) {
      assert.ok(!combined.includes(marker), `bare ${text} must not trigger: ${marker}`);
    }
  }
});

test("e2e /botcake: keyboard question gets NO FAQ answer on Messenger", async () => {
  const kv = namedKv();
  const calls = [];
  const { envelope } = await postBotcake({ psid: PSID, text: "عايز كيبورد قبطي" }, kv, calls);
  const allText = [envelope.text, ...directTextSends(calls).map((c) => c.body.message.text)].join("\n");
  assert.ok(!allText.includes("اختار زر ⌨️ الكيبورد القبطي من القائمة"), "the Telegram-only keyboard pointer must never be sent on Messenger");
});

test("e2e /botcake: translate one word searches the word (no FAQ reply)", async () => {
  const kv = namedKv();
  const calls = [];
  const { envelope } = await postBotcake({ psid: PSID, text: "ترجم مال" }, kv, calls);
  const allText = [envelope.text, envelope.text2, envelope.text3, ...directTextSends(calls).map((c) => c.body.message.text)].join("\n");
  assert.ok(!allText.includes(A8), "one-word translate must not get the unavailable reply");
  assert.match(allText, /مال/u, "the reply is the dictionary search for the word مال");
});

test("e2e /botcake: exam-gating question gets no FAQ answer", async () => {
  const kv = namedKv();
  const calls = [];
  const { envelope } = await postBotcake({ psid: PSID, text: "انا دخلت اول امتحان مش راضي ادخل الامتحان الثاني" }, kv, calls);
  const allText = [envelope.text, envelope.text2, envelope.text3, ...directTextSends(calls).map((c) => c.body.message.text)].join("\n");
  for (const marker of [
    "🎓 اختر مستوى الشهادة:",
    "📱 اكتب رقم موبايلك:",
    "🎓 التعلم — اختر المستوى:",
    "كتابة اسمك بالقبطية:",
    "إطلاق النسخة الثانية",
    "📖 القاموس القبطي — القائمة",
    A8,
  ]) {
    assert.ok(!allText.includes(marker), `exam-gating must not receive: ${marker}`);
  }
});

test("e2e /botcake: first-time name gate runs BEFORE the FAQ match", async () => {
  const kv = fakeKv();
  const calls = [];
  const { envelope } = await postBotcake({ psid: PSID, text: "عايز اتعلم قبطي" }, kv, calls);
  const allText = [envelope.text, envelope.text2, envelope.text3, ...directTextSends(calls).map((c) => c.body.message.text)].join("\n");
  assert.match(allText, /يبدو أنك تستخدم البوت لأول مرة/u, "a brand-new user gets the name prompt first");
  assert.ok(!allText.includes("🎓 التعلم — اختر المستوى:"), "the FAQ entry must not fire before the name gate");
});
