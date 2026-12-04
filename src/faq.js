// src/faq.js
//
// FAQ auto-answers (user order 4 Dec 2026): the student asks about a
// specific thing, the bot tells them which command/button to press to
// reach it. The answers are POINTERS, in the user's approved wording,
// applied as-is — never reworded.
//
// The matcher is SEMANTIC, not literal: spelling mistakes (missing
// hamza etc.) and paraphrases with the same meaning match. Arabic is
// normalized first (alef variants -> ا, ة -> ه, ى -> ي, ؤ -> و, ئ -> ي,
// diacritics/tatweel/punctuation stripped, spaces collapsed) and the
// match runs on intent, not exact text.
//
// GUARDRAIL: a bare single word never matches — it could be a dictionary
// lookup (Coptic letters, or one Arabic/foreign word with no question
// context). The only single-token exception is a bare translate verb
// ("ترجم" with 0 content words), which is explicitly A8. Commands
// (text starting with "/") never match either; the caller runs the FAQ
// check AFTER the parity layer (commands, flows, menus, taps) and AFTER
// the first-time name gate, so those turns never reach this module.
//
// The exam-gating question ("انا دخلت اول امتحان مش راضي ادخل الامتحان
// الثاني") is EXCLUDED by order: there is no exam intent here, no
// answer, and no command to point to — it falls through to dictionary
// search exactly as before.
//
// Translation rule (user order): /translate stays CLOSED to students —
// this module never points anyone to it. A phrase-translation request
// ("ترجم" + 2 or more content words, or 0 content words) gets A8
// ("الخاصية دي غير متاحة"). Exactly ONE content word is the DICTIONARY:
// matchFaq returns { intent: "translateOneWord", word } (no answer) and
// the caller searches that word; no FAQ reply is ever sent for it.
//
// Content words for the translate count are the tokens left after
// removing the translate verb, language words (عربي/انجليزي/فرنسي/
// الماني/قبطي/باللغه ...), function words (prepositions, demonstratives)
// and generic words (جمله/نص/كلمه ...) — none of those is a word to
// translate. So "ترجم كلمه سلام" counts 1 (سلام -> dictionary) while
// "ترجم الجمله دي" counts 0 (-> A8).
//
// The keyboard intent is Telegram-only: the Coptic keyboard is a
// Telegram reply-keyboard button and Messenger has no equivalent (see
// ADMIN_NOT_APPLICABLE in src/messenger-parity.js — keyboard/kbd are
// listed there as having no Messenger counterpart). The intent stays in
// this shared module for the other bots, but Messenger calls matchFaq
// with { includeKeyboard: false } and the intent never answers there.
// No button or command is ever invented: every pointer below names a
// command/button that exists on the platform the caller serves.
//
// Pure module: no imports, no I/O — unit-tested in test/faq.test.js.

export const FAQ_ANSWERS = {
  getcode: "للحصول على الرقم الكودي اكتب الأمر /getcode واتبع الخطوات",
  learning: "اكتب الأمر /learnhere واختار المستوى الأول — 17 درس، والتاني 10 دروس",
  botinfo: "اكتب الأمر /start وهتلاقي كل اللي البوت بيعمله",
  download: "اكتب الأمر /links وهتلاقي روابط التحميل لكل الأجهزة",
  certificate: "من قائمة المستوى اضغط على زر الشهادة واكتب الرقم الكودي",
  keyboard: "اضغط على زر ⌨️ الكيبورد القبطي في القائمة",
  name: "اكتب الأمر /copticname واكتب الاسم",
  translatePhrase: "الخاصية دي غير متاحة",
};

export const FAQ_INTENTS = Object.keys(FAQ_ANSWERS);

// ---------------------------------------------------------------------------
// Normalization (the user's rule, as specified)
// ---------------------------------------------------------------------------

const ALEF_FOLD = { "أ": "ا", "إ": "ا", "آ": "ا", "ٱ": "ا", "ة": "ه", "ى": "ي", "ؤ": "و", "ئ": "ي" };
const FOLD_CHARS_RE = /[أإآٱةىؤئ]/gu;
// Diacritics (tashkeel), superscript alef, tatweel — the exact
// MARK_CHARS ranges from src/messenger-core.js.
const MARK_CHARS_RE = /[̀-ͯؐ-ًؚ-ٰٟۖ-ۭـ]/gu;

export function normalizeFaqText(value) {
  let out = String(value ?? "").normalize("NFKC").toLowerCase();
  out = out
    .replace(/[٠-٩]/gu, (d) => String(d.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/gu, (d) => String(d.charCodeAt(0) - 0x6f0));
  out = out.replace(MARK_CHARS_RE, "");
  out = out.replace(FOLD_CHARS_RE, (ch) => ALEF_FOLD[ch] ?? ch);
  // Punctuation, symbols and emoji become separators; letters and
  // digits stay. Latin is lowercased already.
  out = out.replace(/[^\p{L}\p{N}\s]/gu, " ");
  return out.replace(/\s+/gu, " ").trim();
}

export function faqTokens(value) {
  const normalized = normalizeFaqText(value);
  return normalized ? normalized.split(" ") : [];
}

// The definite article stripped, for matching ("الرقم" matches "رقم").
// A token is kept both ways so "الرقم الكودي" and "رقم كودي" both hit.
// A leading و clitic is stripped first: "وعايز" matches "عايز",
// "والكود" matches "كود" ("خلصت وعايز الشهادة").
function strippedToken(token) {
  let t = token;
  if (t.startsWith("و") && t.length > 2) t = t.slice(1);
  if (t.startsWith("ال") && t.length > 2) t = t.slice(2);
  return t;
}

function tokenSet(tokens) {
  const set = new Set();
  for (const token of tokens) {
    set.add(token);
    set.add(strippedToken(token));
  }
  return set;
}

function hasPhrase(normalized, phrase) {
  // The phrase literal must be normalized the same way (e.g. "وظائف"
  // folds to "وظايف" in the text, so the raw literal would never hit).
  return ` ${normalized} `.includes(` ${normalizeFaqText(phrase)} `);
}

// ---------------------------------------------------------------------------
// Translate: verb detection + content-word count
// ---------------------------------------------------------------------------

const TRANSLATE_PREFIXES = ["ا", "ه", "ب", "ي", "ت", "ن"];

// A translate-verb token: "ترجم" itself (ترجم/ترجمي/ترجمه/ترجملي ...),
// or a prefixed form (اترجم/هترجم/بترجم/يترجم/تترجم/نترجم). "المترجم"
// (the translator, a noun) must NOT count: stripping its leading ا
// leaves "لمترجم", which does not start with "ترجم".
export function isTranslateVerbToken(token) {
  if (token.startsWith("ترجم")) return true;
  if (token.length > 4 && TRANSLATE_PREFIXES.includes(token[0])) {
    return token.slice(1).startsWith("ترجم");
  }
  return false;
}

// Words that are NOT a word to translate: language names (with or
// without the ال article / ب- prefix), function words, demonstratives
// and generic words ("جمله"/"كلمه" name the request, not its object).
const NON_CONTENT = new Set([
  "عربي", "انجليزي", "فرنسي", "الماني", "قبطي", "لغه",
  "بالعربي", "بالانجليزي", "بالفرنسي", "بالالماني", "بالقبطي", "باللغه",
  "للعربي", "للانجليزي", "للفرنسي", "للماني", "للقبطي", "للغه",
  "من", "الي", "الى", "في", "على", "عن", "مع", "ل", "و", "او",
  "دي", "ده", "دا", "دول", "هذه", "هذا", "ذلك",
  "جمله", "جمل", "نص", "كلمه", "كلام", "عباره", "فقره", "فقرات",
  // Request framing, not words to translate ("عايز اترجم جمله" asks
  // for a sentence, it does not ask to translate "عايز").
  "عايز", "عايزه", "عاوز", "عاوزه", "ازاي", "ازاى", "كيف", "ممكن",
]);
const LANGUAGE_TOKENS = new Set([
  "عربي", "انجليزي", "فرنسي", "الماني", "قبطي",
  "بالعربي", "بالانجليزي", "بالفرنسي", "بالالماني", "بالقبطي", "باللغه",
]);

function isNonContentToken(token) {
  return NON_CONTENT.has(token) || NON_CONTENT.has(strippedToken(token));
}

// Number of content words in a message that asks for a translation:
// tokens minus the verb, minus language/function/generic words. -1 when
// the message has no translate verb at all.
export function translateContentWordCount(value) {
  const tokens = faqTokens(value);
  if (!tokens.some(isTranslateVerbToken)) return -1;
  return translateContentWords(value).length;
}

// The content words themselves (the words to translate), in order.
// Empty when the message has no translate verb; use
// translateContentWordCount to tell "no verb" (-1) from "verb, no
// content words" (0).
export function translateContentWords(value) {
  const tokens = faqTokens(value);
  if (!tokens.some(isTranslateVerbToken)) return [];
  const out = [];
  for (const token of tokens) {
    if (isTranslateVerbToken(token)) continue;
    if (isNonContentToken(token)) continue;
    out.push(token);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Meaning of a word: «معنى كلمة X» / «عايز اعرف معنى كلمة X» /
// «ما معنى X باللغة القبطية» / «عايز أعرف كلمة X ...» — extract X and
// dictionary-search it (same return-the-word pattern as
// translateOneWord). Fires only when the framing pattern is present —
// the tokens contain «معني», or they contain both «اعرف» and «كلمه»,
// or «يعني» with «كلمه» or «اعرف» — and exactly one content word
// remains; 0 or 2+ content words → null (fall through, other intents
// unchanged). The «اعرف» + «كلمه» pair matters: «عايز اعرف الكود» (no
// «كلمه») must still reach the get-code intent.
// ---------------------------------------------------------------------------
const MEANING_FRAMING = new Set([
  "عايز", "عايزه", "عاوز", "عاوزه", "عايزين", "عاوزين",
  "اعرف",
  "ما",
  "معني",
  "يعني",
  "كلمه",
  "باللغه", "اللغه", "لغه", "القبطيه", "القبطي", "بالقبطي",
  "بالعربي", "بالعربيه", "عربي", "عربيه",
  "ايه",
]);

function extractMeaningWord(tokens) {
  const hasMeaning = tokens.includes("معني");
  const hasKnowWord = tokens.includes("اعرف") && tokens.includes("كلمه");
  // «يعني ايه كلمة نعمة» / «عايز اعرف نعمة يعني ايه»: «يعني» with
  // «كلمه» or «اعرف» is the same question («يعني ايه تعلم» alone has
  // neither, so it still falls through untouched).
  const hasYaniWord =
    tokens.includes("يعني") && (tokens.includes("كلمه") || tokens.includes("اعرف"));
  if (!hasMeaning && !hasKnowWord && !hasYaniWord) return null;
  const content = tokens.filter((t) => !MEANING_FRAMING.has(t));
  return content.length === 1 ? content[0] : null;
}

// ---------------------------------------------------------------------------
// Intents (normalized matching; same intent list on all three bots)
// ---------------------------------------------------------------------------

const QUESTION_WORDS = new Set([
  "عايز", "عايزه", "عاوز", "ازاي", "ازاى", "كيف", "احصل", "اجيب",
  "ينفع", "غلط", "اطلع", "فين", "ايه", "ممكن", "اعمل", "استلم",
  // «الكود ضاع مني» / «نسيت الكود» / «الكود مش شغال» / «الشهادة
  // بتطلع امتى»: loss, forgetting, brokenness and timing are question
  // context for the code and the certificate.
  "ضاع", "نسيت", "مش", "بتطلع", "امتي",
]);

function matchGetcode(tokens, normalized) {
  const set = tokenSet(tokens);
  if (set.has("رقم") && set.has("كودي")) return true;
  if (set.has("get") && set.has("code")) return true;
  if (tokens.includes("getcode")) return true;
  // "كود" with question context (عايز/ازاي/احصل/ينفع/غلط ...).
  if ((set.has("كود") || set.has("كودي")) && tokens.some((t) => QUESTION_WORDS.has(t) || QUESTION_WORDS.has(strippedToken(t)))) return true;
  return hasPhrase(normalized, "رقم كودي");
}

function matchLearning(tokens, normalized) {
  const set = tokenSet(tokens);
  if (
    hasPhrase(normalized, "قواعد نطق") ||
    hasPhrase(normalized, "قواعد النطق") ||
    hasPhrase(normalized, "نطق حرف") ||
    hasPhrase(normalized, "نطق الحروف") ||
    hasPhrase(normalized, "تعليم القراءه")
  ) return true;
  for (const token of tokens) {
    const stem = strippedToken(token);
    if (
      stem === "اتعلم" || stem === "تعلم" || stem === "دروس" || stem === "درس" ||
      stem === "مستويات" || stem === "مستوي" || stem === "مستوى" ||
      stem === "ابدا" || stem === "ابتدي" ||
      stem.startsWith("تعلم") || stem.startsWith("اتعلم") ||
      stem.startsWith("نطق") || stem.startsWith("انطق") || stem.startsWith("اقر")
    ) return true;
  }
  // «علمني قبطي»: the teach-stem («علم…») with Coptic/learning context.
  if (
    tokens.some((t) => strippedToken(t).startsWith("علم")) &&
    (set.has("قبطي") || set.has("تعلم") || set.has("اتعلم") || set.has("دروس") || set.has("درس"))
  ) return true;
  return set.has("قراءه") && set.has("تعليم");
}

function matchBotinfo(tokens, normalized) {
  if (
    hasPhrase(normalized, "بوت ولا شخص") ||
    hasPhrase(normalized, "بوت ولا انسان") ||
    hasPhrase(normalized, "تساعدني في ايه") ||
    hasPhrase(normalized, "تساعدني بايه") ||
    hasPhrase(normalized, "وظائف البوت") ||
    hasPhrase(normalized, "وظيفه البوت") ||
    hasPhrase(normalized, "اسمك ايه") ||
    hasPhrase(normalized, "ما اسمك") ||
    hasPhrase(normalized, "بتعمل ايه") ||
    hasPhrase(normalized, "بتعملوا ايه") ||
    hasPhrase(normalized, "انت مين") ||
    hasPhrase(normalized, "ايه اللي بتعمله") ||
    hasPhrase(normalized, "تعمل ايه") ||
    hasPhrase(normalized, "تقدر تعمله") ||
    hasPhrase(normalized, "وظيفتك ايه")
  ) return true;
  const set = tokenSet(tokens);
  if (set.has("بوت") && (set.has("شخص") || set.has("انسان") || set.has("ولا"))) return true;
  if (set.has("اسمك") && (set.has("ايه") || set.has("ما"))) return true;
  if (set.has("بتعمل") && set.has("ايه")) return true;
  if (set.has("تساعدني") && set.has("ايه")) return true;
  return false;
}

function matchDownload(tokens, normalized) {
  const set = tokenSet(tokens);
  const verbs = ["تحميل", "تثبيت", "تنزيل", "احمل", "انزل", "حمل", "نزل", "حملت", "انزله", "احمله", "اثبت", "ثبت", "ينزل", "بينزل"];
  const apps = ["تطبيق", "برنامج", "ابلكيشن", "ايفون", "اندرويد", "ويندوز", "ماك", "لينكس"];
  const hasVerb = tokens.some((t) => verbs.includes(t) || verbs.includes(strippedToken(t)));
  const hasApp = tokens.some((t) => apps.includes(t) || apps.includes(strippedToken(t)));
  if (hasVerb && hasApp) return true;
  // «عايز لينك التحميل»: a link/URL word + a download word.
  if (
    (set.has("لينك") || set.has("رابط")) &&
    (set.has("تحميل") || set.has("تطبيق") || set.has("برنامج"))
  ) return true;
  return (
    hasPhrase(normalized, "احمل البرنامج") ||
    hasPhrase(normalized, "انزل التطبيق") ||
    hasPhrase(normalized, "تحميل التطبيق")
  );
}

function matchCertificate(tokens) {
  const set = tokenSet(tokens);
  if (!set.has("شهاده")) return false;
  return tokens.some((t) => QUESTION_WORDS.has(t) || QUESTION_WORDS.has(strippedToken(t)) || strippedToken(t) === "كورس");
}

function matchKeyboard(tokens, normalized) {
  if (tokens.some((t) => strippedToken(t) === "كيبورد")) return true;
  return (
    hasPhrase(normalized, "لوحه المفاتيح") ||
    hasPhrase(normalized, "لوحه مفاتيح") ||
    hasPhrase(normalized, "مسطره المسافات")
  );
}

// Possessive name words: «اسمي»/«اسمك»/… name a person, so
// «عايز اسمي بالقبطي» is a name ask with no «اكتب» needed.
const NAME_POSSESSIVE = ["اسمي", "اسمه", "اسمها", "اسمك", "امي", "ابي", "ابويا", "اخويا", "اختي"];

function matchName(tokens, normalized) {
  const set = tokenSet(tokens);
  const hasCoptic = set.has("بالقبطي") || hasPhrase(normalized, "بالحروف القبطيه");
  if (!hasCoptic) return false;
  // «عايز اسمي بالقبطي» / «اسمي بالقبطي ايه»: a possessive name word
  // + «بالقبطي» needs no «اكتب».
  if (NAME_POSSESSIVE.some((w) => set.has(w))) return true;
  const hasWrite = tokens.some((t) => strippedToken(t).startsWith("اكتب"));
  if (!hasWrite) return false;
  const hasNameWord = set.has("اسم") || set.has("اسمي") || set.has("امي") || set.has("اسمى");
  if (!hasNameWord) return false;
  return true;
}

const COPTIC_LETTER_RE = /[\u2c80-\u2cff\u03e2-\u03ef]/u;

// Match one FAQ intent for a message. Returns { intent, answer }, or
// { intent: "translateOneWord" | "meaningWord", word } (no answer — the
// caller searches the word), or null (fall through to the normal
// dictionary search).
// Options: { includeKeyboard: true } — Messenger passes false
// (Telegram-only).
export function matchFaq(value, { includeKeyboard = true } = {}) {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  if (raw.startsWith("/")) return null; // commands never FAQ-match
  if (COPTIC_LETTER_RE.test(raw)) return null; // a Coptic lookup
  const tokens = faqTokens(raw);
  if (!tokens.length) return null;
  // Bare translate verb ("ترجم" with 0 content words) is A8 even
  // though it is a single token — the user's explicit rule.
  const contentCount = translateContentWordCount(raw);
  if (contentCount >= 0) {
    if (contentCount === 0 || contentCount >= 2) {
      return { intent: "translatePhrase", answer: FAQ_ANSWERS.translatePhrase };
    }
    // Exactly 1 content word: the DICTIONARY, not an FAQ reply. Return
    // the word itself so the caller searches THAT word ("ترجم سلام"
    // searches "سلام" — searching the raw phrase would return
    // nothing). No FAQ answer is ever sent for this intent.
    const word = translateContentWords(raw)[0];
    // «ترجم اسمي» is a name ask, not a translation: the name intent
    // owns «اسمي» even when it rides in as a translate content word.
    if (NAME_POSSESSIVE.includes(word) || NAME_POSSESSIVE.includes(strippedToken(word))) {
      return { intent: "name", answer: FAQ_ANSWERS.name };
    }
    return { intent: "translateOneWord", word };
  }
  // Meaning of a word: «معنى كلمة X» → search X itself.
  const meaningWord = extractMeaningWord(tokens);
  if (meaningWord) return { intent: "meaningWord", word: meaningWord };
  // GUARDRAIL: a bare single word could be a dictionary lookup.
  if (tokens.length < 2) return null;
  const normalized = normalizeFaqText(raw);
  if (matchGetcode(tokens, normalized)) return { intent: "getcode", answer: FAQ_ANSWERS.getcode };
  if (matchCertificate(tokens)) return { intent: "certificate", answer: FAQ_ANSWERS.certificate };
  if (matchName(tokens, normalized)) return { intent: "name", answer: FAQ_ANSWERS.name };
  if (includeKeyboard && matchKeyboard(tokens, normalized)) return { intent: "keyboard", answer: FAQ_ANSWERS.keyboard };
  if (matchLearning(tokens, normalized)) return { intent: "learning", answer: FAQ_ANSWERS.learning };
  if (matchBotinfo(tokens, normalized)) return { intent: "botinfo", answer: FAQ_ANSWERS.botinfo };
  if (matchDownload(tokens, normalized)) return { intent: "download", answer: FAQ_ANSWERS.download };
  return null;
}

// Convenience: the answer text for a message, or null.
export function faqAnswerFor(value, opts = {}) {
  return matchFaq(value, opts)?.answer ?? null;
}
