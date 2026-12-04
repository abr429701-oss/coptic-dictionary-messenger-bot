// FAQ auto-answers (user order 4 Dec 2026): pointer replies for common
// questions, in the user's approved wording (applied as-is). Matching is
// semantic: spelling mistakes (missing hamza etc.) and paraphrases hit.
// The exam-gating question has NO answer by order and must never match.
import test from "node:test";
import assert from "node:assert/strict";
import { matchFaq, faqAnswerFor, translateContentWordCount, FAQ_ANSWERS, normalizeFaqText } from "../src/faq.js";

const A1 = "للحصول على الرقم الكودي اكتب الأمر /getcode واتبع الخطوات";
const A2 = "اكتب الأمر /learnhere واختار المستوى الأول — 17 درس، والتاني 10 دروس";
const A3 = "اكتب الأمر /start وهتلاقي كل اللي البوت بيعمله";
const A4 = "اكتب الأمر /links وهتلاقي روابط التحميل لكل الأجهزة";
const A5 = "اكتب الأمر /learnhere واختار الشهادة واكتب الرقم الكودي";
const A6 = "اختار زر ⌨️ الكيبورد القبطي من القائمة";
const A7 = "اكتب الأمر /copticname واكتب الاسم";
const A8 = "الخاصية دي غير متاحة";

// Messenger calls matchFaq with { includeKeyboard: false } (the
// keyboard button is Telegram-only); the unit tests below use the same
// option unless a case is about the keyboard intent itself.
const MSGR = { includeKeyboard: false };

test("answers are the user's approved wording, verbatim", () => {
  assert.equal(FAQ_ANSWERS.getcode, A1);
  assert.equal(FAQ_ANSWERS.learning, A2);
  assert.equal(FAQ_ANSWERS.botinfo, A3);
  assert.equal(FAQ_ANSWERS.download, A4);
  assert.equal(FAQ_ANSWERS.certificate, A5);
  assert.equal(FAQ_ANSWERS.keyboard, A6);
  assert.equal(FAQ_ANSWERS.name, A7);
  assert.equal(FAQ_ANSWERS.translatePhrase, A8);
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
    "الكود بتاعي غلط",
    "عايز كود",
    "فين الكود",
    "ازاي اطلع الكود",
    "get code",
    "عايز get code",
    "ينفع اخد الرقم الكودي",
    "الكود ضاع مني",
    "نسيت الكود",
    "الكود مش شغال",
    "بيقولي الكود غلط",
    "عايز رقمي الكودي",
    "عايز استلم الكود",
  ]) {
    assert.equal(faqAnswerFor(text, MSGR), A1, text);
    assert.equal(matchFaq(text, MSGR)?.intent, "getcode", text);
  }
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
    assert.equal(faqAnswerFor(text, MSGR), A2, text);
    assert.equal(matchFaq(text, MSGR)?.intent, "learning", text);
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
    assert.equal(faqAnswerFor(text, MSGR), A3, text);
    assert.equal(matchFaq(text, MSGR)?.intent, "botinfo", text);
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
    assert.equal(faqAnswerFor(text, MSGR), A4, text);
    assert.equal(matchFaq(text, MSGR)?.intent, "download", text);
  }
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
    assert.equal(faqAnswerFor(text, MSGR), A5, text);
    assert.equal(matchFaq(text, MSGR)?.intent, "certificate", text);
  }
});

test("A6 keyboard: Telegram-only — answers when enabled, never on Messenger", () => {
  for (const text of ["عايز كيبورد قبطي", "فين لوحة المفاتيح", "مسطرة المسافات فين", "عايز الكيبورد"]) {
    assert.equal(faqAnswerFor(text), A6, text);
    assert.equal(matchFaq(text)?.intent, "keyboard", text);
    // Messenger has no Coptic keyboard button/command: no answer there.
    assert.equal(matchFaq(text, MSGR), null, `Messenger must not answer: ${text}`);
  }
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
    assert.equal(faqAnswerFor(text, MSGR), A7, text);
    assert.equal(matchFaq(text, MSGR)?.intent, "name", text);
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
    assert.equal(faqAnswerFor(text, MSGR), A8, text);
    assert.equal(matchFaq(text, MSGR)?.intent, "translatePhrase", text);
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
    const hit = matchFaq(text, MSGR);
    assert.equal(hit?.intent, "translateOneWord", text);
    assert.equal(hit?.word, word, text);
    assert.equal(hit?.answer, undefined, text);
    assert.equal(faqAnswerFor(text, MSGR), null, text);
    assert.equal(translateContentWordCount(text), 1, text);
  }
  // Translation as a TOPIC goes to learning, not the closed feature.
  assert.equal(matchFaq("عايز اتعلم الترجمه", MSGR)?.intent, "learning");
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
    const hit = matchFaq(text, MSGR);
    assert.equal(hit?.intent, "meaningWord", text);
    assert.equal(hit?.word, word, text);
    assert.equal(hit?.answer, undefined, text);
    assert.equal(faqAnswerFor(text, MSGR), null, text);
  }
});

test("meaning extraction fires only on the framing pattern, with exactly one word left", () => {
  // No word after the framing → null (bare «معنى» behaves as before).
  assert.equal(matchFaq("معنى", MSGR), null);
  assert.equal(matchFaq("معنى كلمة", MSGR), null);
  // No framing at all → a bare word is still just a lookup.
  assert.equal(matchFaq("نعمة", MSGR), null);
  // Two content words after the framing → no extraction (intents win).
  assert.equal(matchFaq("عايز اعرف معنى الرقم الكودي", MSGR)?.intent, "getcode");
  // «اعرف» without «كلمه» is not the framing: get-code still wins.
  assert.equal(matchFaq("عايز اعرف الكود", MSGR)?.intent, "getcode");
  // «يعني» without «كلمه»/«اعرف» is not the framing: falls through.
  assert.equal(matchFaq("يعني ايه بوت", MSGR), null);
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
  ]) {
    assert.equal(matchFaq(text, MSGR), null, text);
  }
});

test("no match: commands and taps pass through unchanged", () => {
  for (const text of ["/getcode", "/start", "/learnhere", "/copticname", "/links", "/help", "/cert"]) {
    assert.equal(matchFaq(text, MSGR), null, text);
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
    assert.equal(matchFaq(text, MSGR), null, text);
  }
});

test("no match: plain questions with no FAQ intent", () => {
  for (const text of [
    "اكتب اسمي",
    "ايه ده",
    "السلام عليكم",
    // Writing in Coptic with no name word is a keyboard question —
    // Telegram-only, so Messenger answers nothing.
    "عايز اكتب بالقبطي",
  ]) {
    assert.equal(matchFaq(text, MSGR), null, text);
  }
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
  assert.equal(faqAnswerFor("comment télécharger l'application", MSGR), A4);
  assert.equal(faqAnswerFor("comment telecharger l'application", MSGR), A4);
  assert.equal(faqAnswerFor("où est mon code", MSGR), A1);
  assert.equal(faqAnswerFor("ou est mon code", MSGR), A1);
});

test("A1 get-code (EN/DE/FR)", () => {
  for (const text of [
    "how do I get the code",
    "I forgot my code",
    "my code is wrong",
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
    "mein Code ist falsch",
    "was ist der Code",
    "comment obtenir le code",
    "j'ai oublié mon code",
    "le code ne fonctionne pas",
    "où est mon code",
    "mon code est faux",
    "c'est quoi le code",
  ]) {
    assert.equal(faqAnswerFor(text, MSGR), A1, text);
    assert.equal(matchFaq(text, MSGR)?.intent, "getcode", text);
  }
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
    assert.equal(faqAnswerFor(text, MSGR), A2, text);
    assert.equal(matchFaq(text, MSGR)?.intent, "learning", text);
  }
  // «what does learn mean» behaves like Arabic «يعني ايه تعلم»:
  // the learning intent, not a meaning lookup.
  for (const text of ["what does learn mean", "was bedeutet lernen", "que signifie apprendre", "يعني ايه تعلم"]) {
    assert.equal(matchFaq(text, MSGR)?.intent, "learning", text);
    assert.equal(faqAnswerFor(text, MSGR), A2, text);
  }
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
    assert.equal(faqAnswerFor(text, MSGR), A3, text);
    assert.equal(matchFaq(text, MSGR)?.intent, "botinfo", text);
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
    assert.equal(faqAnswerFor(text, MSGR), A4, text);
    assert.equal(matchFaq(text, MSGR)?.intent, "download", text);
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
    assert.equal(faqAnswerFor(text, MSGR), A5, text);
    assert.equal(matchFaq(text, MSGR)?.intent, "certificate", text);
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
    assert.equal(faqAnswerFor(text, MSGR), A7, text);
    assert.equal(matchFaq(text, MSGR)?.intent, "name", text);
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
    assert.equal(faqAnswerFor(text, MSGR), A7, text);
    assert.equal(matchFaq(text, MSGR)?.intent, "name", text);
  }
});

test("A7 name-need guardrail: a thing's name is NOT a person", () => {
  // «عايز اسم الدرس» is a lesson question, never the name intent.
  assert.notEqual(matchFaq("عايز اسم الدرس", MSGR)?.intent, "name");
  assert.notEqual(faqAnswerFor("عايز اسم الدرس", MSGR), A7);
  for (const text of ["اسم الكتاب ايه", "اسم التطبيق ايه", "عايز اسم الكتاب"]) {
    assert.equal(matchFaq(text, MSGR), null, text);
  }
  for (const text of [
    "I want the name of the lesson",
    "the name of the lesson",
    "ich will den Namen der Lektion",
    "je veux le nom de la leçon",
  ]) {
    assert.notEqual(matchFaq(text, MSGR)?.intent, "name", text);
    assert.notEqual(faqAnswerFor(text, MSGR), A7, text);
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
    assert.equal(faqAnswerFor(text, MSGR), A8, text);
    assert.equal(matchFaq(text, MSGR)?.intent, "translatePhrase", text);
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
    const hit = matchFaq(text, MSGR);
    assert.equal(hit?.intent, "translateOneWord", text);
    assert.equal(hit?.word, word, text);
    assert.equal(hit?.answer, undefined, text);
    assert.equal(faqAnswerFor(text, MSGR), null, text);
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
    const hit = matchFaq(text, MSGR);
    assert.equal(hit?.intent, "meaningWord", text);
    assert.equal(hit?.word, word, text);
    assert.equal(hit?.answer, undefined, text);
    assert.equal(faqAnswerFor(text, MSGR), null, text);
  }
  // No word after the framing → null; two content words → null.
  assert.equal(matchFaq("what does it mean", MSGR), null);
  assert.equal(matchFaq("was bedeutet das", MSGR), null);
  assert.equal(matchFaq("what does grace and peace mean", MSGR), null);
  // Identity questions about a bot feature go to the intents, not a lookup.
  assert.equal(matchFaq("what is the code", MSGR)?.intent, "getcode");
  assert.equal(matchFaq("c'est quoi le code", MSGR)?.intent, "getcode");
  assert.equal(matchFaq("was ist der Code", MSGR)?.intent, "getcode");
  assert.equal(matchFaq("what is the certificate", MSGR)?.intent, "certificate");
});

test("no match: bare single words in EN/DE/FR fall through to dictionary search", () => {
  for (const text of ["grace", "Liebe", "amour", "learn", "code", "download", "certificate", "name"]) {
    assert.equal(matchFaq(text, MSGR), null, text);
  }
});

// ---------------------------------------------------------------------------
// Deep anticipation (user order 4 Dec 2026): typos, other dialects,
// code-switching, bare command names, «word + ؟», vague phrasings,
// statements-as-facts, level-specific questions. Answers stay in
// Arabic; «اضغط» appears in NO answer.
// ---------------------------------------------------------------------------

test("no «اضغط» in any FAQ answer: type the command, then choose", () => {
  for (const answer of Object.values(FAQ_ANSWERS)) {
    assert.ok(!answer.includes("اضغط"), answer);
  }
  assert.equal(FAQ_ANSWERS.certificate, A5);
  assert.equal(FAQ_ANSWERS.keyboard, A6);
});

test("typos and sloppy typing: repeated letters collapse, one-letter slips in key words", () => {
  for (const [text, intent, answer] of [
    ["الكوود مش شغال", "getcode", A1],
    ["اتعلمم قبطي", "learning", A2],
    ["عايز اتعلمم", "learning", A2],
    ["تعللم قبطي", "learning", A2],
    ["الشهااده بتطلع امتى", "certificate", A5],
    ["my cdoe is wrong", "getcode", A1],
    ["i want to leran coptic", "learning", A2],
    ["how do i get the certifcate", "certificate", A5],
    ["dowload the app", "download", A4],
    ["how do i dowload the app", "download", A4],
  ]) {
    assert.equal(matchFaq(text, MSGR)?.intent, intent, text);
    assert.equal(faqAnswerFor(text, MSGR), answer, text);
  }
  // Missing spaces: the intent words survive inside a fused token.
  for (const [text, intent, answer] of [
    ["عايزاتعلم", "learning", A2],
    ["عايزالكود", "getcode", A1],
    ["عايزالشهاده", "certificate", A5],
    ["عايزتحميل التطبيق", "download", A4],
    ["عايزاسمي", "name", A7],
  ]) {
    assert.equal(matchFaq(text, MSGR)?.intent, intent, text);
    assert.equal(faqAnswerFor(text, MSGR), answer, text);
  }
  // A fused thing-name is still not a person.
  assert.notEqual(matchFaq("عايزاسمالدرس", MSGR)?.intent, "name");
  assert.notEqual(faqAnswerFor("عايزاسمالدرس", MSGR), A7);
});

test("other Arabic dialects: Levantine / Gulf / Maghrebi want-how-where words", () => {
  for (const [text, intent, answer] of [
    ["بدي أتعلم", "learning", A2],
    ["بدي الكود", "getcode", A1],
    ["بدي اسمي", "name", A7],
    ["أريد الكود", "getcode", A1],
    ["وين الكود", "getcode", A1],
    ["وين الشهاده", "certificate", A5],
    ["كيفاش نتعلم", "learning", A2],
    ["بغيت نتعلم", "learning", A2],
    ["بغيت نتعلم قبطي", "learning", A2],
    ["شلون أتعلم", "learning", A2],
    ["شنو الكود", "getcode", A1],
    ["كيف اتعلم اللغه القبطيه", "learning", A2],
    ["اريد اسمي", "name", A7],
    ["ابغي اسمي", "name", A7],
  ]) {
    assert.equal(matchFaq(text, MSGR)?.intent, intent, text);
    assert.equal(faqAnswerFor(text, MSGR), answer, text);
  }
});

test("code-switching: Arabic intent words + an English keyword still match", () => {
  for (const [text, intent, answer] of [
    ["عايز اتعلم Coptic", "learning", A2],
    ["I want اتعلم قبطي", "learning", A2],
    ["الكود code", "getcode", A1],
    ["عايز code", "getcode", A1],
    ["فين ال download", "download", A4],
    ["عايز ال download", "download", A4],
    ["عايز ال certificate", "certificate", A5],
    ["عايز my name in Coptic", "name", A7],
  ]) {
    assert.equal(matchFaq(text, MSGR)?.intent, intent, text);
    assert.equal(faqAnswerFor(text, MSGR), answer, text);
  }
});

test("bare command names without the slash point to the command", () => {
  for (const [text, intent, answer] of [
    ["learnhere", "learning", A2],
    ["getcode", "getcode", A1],
    ["copticname", "name", A7],
    ["links", "download", A4],
    ["start", "botinfo", A3],
  ]) {
    assert.equal(matchFaq(text, MSGR)?.intent, intent, text);
    assert.equal(faqAnswerFor(text, MSGR), answer, text);
  }
  // The same names inside a longer message still point there.
  assert.equal(matchFaq("use learnhere", MSGR)?.intent, "learning");
  assert.equal(matchFaq("send me the links", MSGR)?.intent, "download");
  // But «how do I start» in a longer message is a learning question.
  assert.equal(matchFaq("how do I start", MSGR)?.intent, "learning");
});

test("single intent-word + question mark is a question, not a lookup", () => {
  for (const [text, intent, answer] of [
    ["الكود؟", "getcode", A1],
    ["الشهادة؟", "certificate", A5],
    ["الدروس؟", "learning", A2],
    ["التطبيق؟", "download", A4],
    ["code?", "getcode", A1],
    ["الدرس؟", "learning", A2],
  ]) {
    assert.equal(matchFaq(text, MSGR)?.intent, intent, text);
    assert.equal(faqAnswerFor(text, MSGR), answer, text);
  }
  // Not every «word + ؟» matches: a dictionary word stays a lookup,
  // and the keyboard stays OFF on Messenger.
  for (const text of ["سلام؟", "نعمه؟", "الكيبورد؟", "مال؟"]) {
    assert.equal(matchFaq(text, MSGR), null, text);
  }
});

test("vague / indirect: lost, new, confused → learning or bot-info", () => {
  for (const [text, intent, answer] of [
    ["مش عارف أبدأ منين", "learning", A2],
    ["أنا جديد ومش عارف أعمل إيه", "botinfo", A3],
    ["ممكن تساعدني", "botinfo", A3],
    ["أنا تايه", "botinfo", A3],
    ["مش فاهم حاجة", "botinfo", A3],
    ["انا جديد", "botinfo", A3],
    ["عندي سؤال", "botinfo", A3],
    ["البوت مش بيرد", "botinfo", A3],
    ["I'm new here", "botinfo", A3],
    ["I'm lost", "botinfo", A3],
    ["I don't understand", "botinfo", A3],
    ["can you help me", "botinfo", A3],
    ["ich bin neu", "botinfo", A3],
    ["ich verstehe nicht", "botinfo", A3],
    ["je ne comprends pas", "botinfo", A3],
    ["je suis perdu", "botinfo", A3],
    ["je suis nouveau", "botinfo", A3],
    ["I have a question", "botinfo", A3],
  ]) {
    assert.equal(matchFaq(text, MSGR)?.intent, intent, text);
    assert.equal(faqAnswerFor(text, MSGR), answer, text);
  }
});

test("statements as facts: complaints in disguise match the intent", () => {
  for (const [text, intent, answer] of [
    ["الكود مش راضي يطلع", "getcode", A1],
    ["الشهادة لسه مطلعتش", "certificate", A5],
    ["التطبيق مش بينزل عندي", "download", A4],
    ["مش لاقي الدروس", "learning", A2],
    ["فين شهادتي", "certificate", A5],
    ["الشهاده ضاعت", "certificate", A5],
    ["التطبيق مش شغال", "download", A4],
    ["عايز احدث التطبيق", "download", A4],
    ["فين الاصدار الجديد", "download", A4],
    ["ايه هو التطبيق", "download", A4],
    ["my code still hasn't arrived", "getcode", A1],
    ["the certificate hasn't arrived yet", "certificate", A5],
    ["is the app free", "download", A4],
    ["الكود اتمسح", "getcode", A1],
    ["مفيش كود", "getcode", A1],
  ]) {
    assert.equal(matchFaq(text, MSGR)?.intent, intent, text);
    assert.equal(faqAnswerFor(text, MSGR), answer, text);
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
    assert.equal(matchFaq(text, MSGR)?.intent, "learning", text);
    assert.equal(faqAnswerFor(text, MSGR), A2, text);
  }
});

test("round-3 negatives: no admin contact, no other-language lessons, typos stay lookups", () => {
  // No admin-contact fallback, ever.
  for (const text of ["عايز اكلم الادمن", "عايز اتواصل مع حد", "مين المسؤول"]) {
    assert.equal(matchFaq(text, MSGR), null, text);
  }
  // Learning ANOTHER language is not this bot's lessons.
  assert.equal(matchFaq("عايز اتعلم انجليزي", MSGR), null);
  assert.equal(matchFaq("i want to learn french", MSGR), null);
  // …unless Coptic is named too.
  assert.equal(matchFaq("عايز اتعلم انجليزي وقبطي", MSGR)?.intent, "learning");
  // A typo'd dictionary word still searches the dictionary, as-is.
  assert.equal(matchFaq("نعمه", MSGR), null);
  assert.equal(matchFaq("نعمة", MSGR), null);
  assert.equal(matchFaq("grace", MSGR), null);
});

// ---------------------------------------------------------------------------
// End-to-end wiring through POST /botcake (same harness as
// test/botcake-word-card-direct.test.js): the FAQ plan must ride the
// Worker's direct send (the flow drops server-prepared text) with the
// envelope cleared, exactly like the word-card / name / get-code fixes.
// ---------------------------------------------------------------------------
import worker, { UserStore } from "../src/index.js";
import { MESSENGER_SEND_URL } from "../src/messenger.js";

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

test("e2e /botcake: FAQ answer sent directly, envelope cleared (no double)", async () => {
  const kv = fakeKv();
  kv.store.set(`user:msgr:${PSID}`, { name: "Tester" });
  const calls = [];
  const { envelope } = await postBotcake({ psid: PSID, text: "عايز اتعلم قبطي" }, kv, calls);
  assert.equal(envelope.text, "", "envelope text cleared after direct send");
  assert.equal(envelope.has_text, "no");
  const direct = directTextSends(calls);
  assert.equal(direct.length, 1, "exactly one direct text send for the FAQ reply");
  assert.equal(direct[0].body.message.text, A2, "the direct send is the approved A2 wording");
});

test("e2e /botcake: English FAQ answer sent directly, envelope cleared (no double)", async () => {
  const kv = fakeKv();
  kv.store.set(`user:msgr:${PSID}`, { name: "Tester" });
  const calls = [];
  const { envelope } = await postBotcake({ psid: PSID, text: "how do I get the code" }, kv, calls);
  assert.equal(envelope.text, "", "envelope text cleared after direct send");
  assert.equal(envelope.has_text, "no");
  const direct = directTextSends(calls);
  assert.equal(direct.length, 1, "exactly one direct text send for the FAQ reply");
  assert.equal(direct[0].body.message.text, A1, "the direct send is the approved A1 wording, still in Arabic");
});

test("e2e /botcake: keyboard question gets NO FAQ answer on Messenger", async () => {
  const kv = fakeKv();
  kv.store.set(`user:msgr:${PSID}`, { name: "Tester" });
  const calls = [];
  const { envelope } = await postBotcake({ psid: PSID, text: "عايز كيبورد قبطي" }, kv, calls);
  const allText = [envelope.text, ...directTextSends(calls).map((c) => c.body.message.text)].join("\n");
  assert.ok(!allText.includes(A6), "the Telegram-only keyboard pointer must never be sent on Messenger");
});

test("e2e /botcake: translate one word searches the word (no FAQ reply)", async () => {
  const kv = fakeKv();
  kv.store.set(`user:msgr:${PSID}`, { name: "Tester" });
  const calls = [];
  const { envelope } = await postBotcake({ psid: PSID, text: "ترجم مال" }, kv, calls);
  const allText = [envelope.text, envelope.text2, envelope.text3, ...directTextSends(calls).map((c) => c.body.message.text)].join("\n");
  assert.ok(!allText.includes(A8), "one-word translate must not get the unavailable reply");
  assert.match(allText, /مال/u, "the reply is the dictionary search for the word مال");
});

test("e2e /botcake: exam-gating question gets no FAQ answer", async () => {
  const kv = fakeKv();
  kv.store.set(`user:msgr:${PSID}`, { name: "Tester" });
  const calls = [];
  const { envelope } = await postBotcake({ psid: PSID, text: "انا دخلت اول امتحان مش راضي ادخل الامتحان الثاني" }, kv, calls);
  const allText = [envelope.text, envelope.text2, envelope.text3, ...directTextSends(calls).map((c) => c.body.message.text)].join("\n");
  for (const answer of [A1, A2, A3, A4, A5, A6, A7, A8]) {
    assert.ok(!allText.includes(answer), `exam-gating must not receive: ${answer}`);
  }
});

test("e2e /botcake: first-time name gate runs BEFORE the FAQ match", async () => {
  const kv = fakeKv();
  const calls = [];
  const { envelope } = await postBotcake({ psid: PSID, text: "عايز اتعلم قبطي" }, kv, calls);
  const allText = [envelope.text, envelope.text2, envelope.text3, ...directTextSends(calls).map((c) => c.body.message.text)].join("\n");
  assert.match(allText, /يبدو أنك تستخدم البوت لأول مرة/u, "a brand-new user gets the name prompt first");
  assert.ok(!allText.includes(A2), "the FAQ answer must not fire before the name gate");
});
