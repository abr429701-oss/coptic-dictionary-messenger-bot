// src/faq.js
//
// FAQ direct entry (user order 4 Dec 2026, refined the same day): the
// student asks about a specific thing, the bot takes them DIRECTLY
// into it — never a pointer ("اكتب الأمر ..."). The matcher only
// DETECTS the intent; the caller (src/index.js) ENTERS the flow by
// reusing the bot's existing flow code (cert picker, level list,
// get-code phone step, main menu, /links content, Coptic name).
// The answer texts that still live here are translatePhrase
// ("الخاصية دي غير متاحة"), codeError (the user's exact words + his
// Facebook page link) and pronounceAny («نعم، قم بكتابة أي كلمة
// للبحث») — already direct answers, not pointers.
//
// SLASH RULE (user order 4 Dec 2026): a command counts ONLY with its
// leading "/". Bare "start" / "links" / "getcode" / "learnhere" /
// "copticname" (no slash) are dictionary words and match NOTHING here
// — they fall through to dictionary search. Natural-language questions
// ("عايز الكود", "how do I get the code", "محتاج اسم مينا") never
// needed a slash and are unaffected. This overrides the earlier
// deep-anticipation bare-command-name feature.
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
// الثاني") is EXCLUDED by order: there is no exam-LOCKING intent here, no
// answer, and no command to point to — it falls through to dictionary
// search exactly as before. The NEW exam intents below (oralQuiz /
// electronicExam) are about ENTERING the learning part, not exam locking:
// they reuse the learning entry, and the FINAL exam («الامتحان النهائي» /
// "final exam") never routes to them either — it is a different flow
// (follow-up pending). The code-error intent (codeError) is a direct
// reply ordered by the user: a code the exam rejects is an admin
// problem («تواصل مع المسؤول لحل مشكلتك» + his Facebook page link).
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
// The keyboard intent is Telegram-only and is ABSENT from this
// file: the Coptic keyboard is a Telegram reply-keyboard button
// and Messenger has no equivalent (see ADMIN_NOT_APPLICABLE in
// src/messenger-parity.js — keyboard/kbd are listed there as
// having no Messenger counterpart). It lives only in Telegram's
// faq.js — keyboard questions return null here, never a pointer
// to a button that does not exist. No button or command is ever
// invented: every pointer below names a command/button that
// exists on Messenger.
//
// MULTILINGUAL (user order 4 Dec 2026): the same intents understand
// English, German and French — the bots serve users worldwide. Latin
// text is folded in normalizeFaqText (case-insensitive, diacritics
// stripped: «télécharger» = «telecharger», «où» = «ou», «möchte» =
// «mochte», ß → ss), and every Latin rule below mirrors its Arabic
// one. ANSWERS STAY IN ARABIC exactly as approved — only the triggers
// are multilingual. A bare single word never matches in any language
// (dictionary lookup).
//
// NAME-NEED (user order 4 Dec 2026, live example «محتاج اسم مينا»):
// a want/need/send verb + «اسم»/name is a name ask even with no
// «اكتب» and no «بالقبطي» — the matcher only needs to MATCH the
// intent, not extract the name. Guardrail: the word after the name
// must not be a thing («عايز اسم الدرس» / "the name of the lesson" /
// «der Name der Lektion» is not a person).
//
// Pure module: no imports, no I/O — unit-tested in test/faq.test.js.

// The answer texts that live here: a phrase translation is unavailable
// ("الخاصية دي غير متاحة") — already a direct answer, not a pointer —
// and a code the exam rejects gets the user's exact words + his
// Facebook page link (Messenger only, user order 4 Dec 2026), and a
// pronounce-any-word ask gets «نعم، قم بكتابة أي كلمة للبحث» (the bot
// cannot pronounce a word it was not given). Every other intent is
// entered by the caller, so no pointer text exists to drift or reword.
export const FAQ_ANSWERS = {
  translatePhrase: "الخاصية دي غير متاحة",
  codeError: "تواصل مع المسؤول لحل مشكلتك\nhttps://www.facebook.com/ebram55",
  pronounceAny: "نعم، قم بكتابة أي كلمة للبحث",
};

// The intents the matcher can return (the caller enters each one).
export const FAQ_INTENTS = [
  "getcode",
  "certificate",
  "name",
  "learning",
  "oralQuiz",
  "electronicExam",
  "codeError",
  "botinfo",
  "download",
  "donate",
  "translatePhrase",
  "pronounceAny",
  "pronounceWord",
];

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
  // Latin diacritic folding (user order, all three bots): ß → ss,
  // then NFKD + strip combining marks, so «télécharger» and
  // «telecharger», «où» and «ou», «möchte» and «mochte» all match.
  // Arabic is unaffected: its precomposed letters (أ/إ/ؤ/ئ) decompose
  // to base letter + mark, and the mark is stripped by MARK_CHARS_RE
  // below exactly as before.
  out = out.replace(/ß/gu, "ss").normalize("NFKD").replace(/[̀-ͯ]/gu, "");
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
    // Typo-tolerant forms: «الكوود» also adds «الكود», «coode» also
    // adds «code» — the matcher below checks both sides collapsed.
    const c = collapseRepeats(token);
    set.add(c);
    set.add(strippedToken(c));
  }
  return set;
}

// Sloppy typing: collapse runs of a repeated letter («الكوود» →
// «الكود», «اتعلمم» → «اتعلم», «learrn» → «learn»). Used ONLY for
// matching KEY intent words — never for dictionary words (extraction
// still uses the raw tokens).
function collapseRepeats(token) {
  return token.replace(/(.)\1+/gu, "$1");
}

// One-letter typo in a Latin KEY word («cdoe» for «code», «leran»
// for «learn», «certifcate» for «certificate»): Damerau-Levenshtein
// distance ≤ 1 (one substitution, insertion, deletion or adjacent
// transposition). Latin only, words of 4+ letters — short words and
// Arabic are never fuzzy-matched, so dictionary lookups stay exact.
function oneEditAway(a, b) {
  if (a === b) return true;
  if (!/^[a-z]+$/u.test(a) || !/^[a-z]+$/u.test(b)) return false;
  if (a.length < 4 || b.length < 4) return false;
  if (Math.abs(a.length - b.length) > 1) return false;
  if (a.length === b.length) {
    const diffs = [];
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) diffs.push(i);
    if (diffs.length === 1) return true;
    // Adjacent transposition: exactly two neighbouring diffs, swapped.
    return (
      diffs.length === 2 &&
      diffs[1] === diffs[0] + 1 &&
      a[diffs[0]] === b[diffs[1]] &&
      a[diffs[1]] === b[diffs[0]]
    );
  }
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  let i = 0;
  let j = 0;
  let skipped = false;
  while (i < short.length && j < long.length) {
    if (short[i] === long[j]) { i++; j++; continue; }
    if (skipped) return false;
    skipped = true;
    j++;
  }
  return true;
}

// Distinctive Latin key words that may carry a one-letter typo.
// Deliberately NOT «start»/«teach»/«name»: «stars», «reach» and
// «same» are one edit away and are ordinary words.
const EDIT1_LATIN_WORDS = new Set([
  "code", "learn", "lesson", "lessons", "level", "levels",
  "certificate", "certificat", "zertifikat", "download", "coptic",
  "koptisch", "copte", "lernen", "apprendre", "lektion", "lektionen",
  "lecon", "lecons", "niveau", "niveaux", "telecharger",
  "herunterladen", "application", "unterricht", "aussprache",
  // Oral quiz / electronic exam / code-error key words (user order
  // 4 Dec 2026): one-letter slips («orla», «cdoe», «exma») still hit.
  "oral", "quiz", "exam", "exams", "examination", "examen", "epreuve",
  "wrong", "invalid", "error", "incorrect", "erreur", "falsch", "fehler",
  // Donate key words (user order 10 Dec 2026): one-letter slips
  // («donat», «doante») still hit.
  "donate", "donation",
]);

// Typo-tolerant key-word check: exact, repeat-collapsed, or (Latin
// distinctive words only) one edit away.
function hasKeyWord(set, word) {
  if (set.has(word)) return true;
  if (set.has(collapseRepeats(word))) return true;
  if (!EDIT1_LATIN_WORDS.has(word)) return false;
  for (const token of set) {
    if (oneEditAway(token, word)) return true;
  }
  return false;
}

// Typo-tolerant prefix check («تعللم» still starts with «تعلم»).
function startsWithKey(stem, prefix) {
  return stem.startsWith(prefix) || collapseRepeats(stem).startsWith(collapseRepeats(prefix));
}

function hasPhrase(normalized, phrase) {
  // The phrase literal must be normalized the same way (e.g. "وظائف"
  // folds to "وظايف" in the text, so the raw literal would never hit).
  // A repeat-collapsed retry covers sloppy typing inside a phrase
  // («الرقم الكوودي» still contains «الرقم الكودي»).
  const n = ` ${normalized} `;
  const p = ` ${normalizeFaqText(phrase)} `;
  if (n.includes(p)) return true;
  return ` ${collapseRepeats(normalized)} `.includes(` ${collapseRepeats(normalizeFaqText(phrase))} `);
}

// ---------------------------------------------------------------------------
// Translate: verb detection + content-word count
// ---------------------------------------------------------------------------

const TRANSLATE_PREFIXES = ["ا", "ه", "ب", "ي", "ت", "ن"];

// A translate-verb token: "ترجم" itself (ترجم/ترجمي/ترجمه/ترجملي ...),
// or a prefixed form (اترجم/هترجم/بترجم/يترجم/تترجم/نترجم). "المترجم"
// (the translator, a noun) must NOT count: stripping its leading ا
// leaves "لمترجم", which does not start with "ترجم".
// Latin verbs (already normalized: ü→u, é→e, ß→ss): EN
// translate/translates/translation, DE übersetzen/Übersetzung, FR
// traduire/traduction. A bare Latin verb ("translate" with 0 content
// words) is A8 exactly like bare "ترجم".
export function isTranslateVerbToken(token) {
  if (token.startsWith("ترجم")) return true;
  if (token.length > 4 && TRANSLATE_PREFIXES.includes(token[0])) {
    return token.slice(1).startsWith("ترجم");
  }
  if (
    token.startsWith("translat") ||
    token.startsWith("ubersetz") ||
    token.startsWith("tradui")
  ) return true;
  if (token === "traduction") return true;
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
  // Latin non-content words for the translate count: articles,
  // function words, generic request words and language names (all
  // normalized). "name"/"nom"/"namen" are deliberately NOT here:
  // "translate my name" must reach the name intent, not the
  // dictionary — "my"/"mon"/"mein" below are stripped instead.
  "this", "that", "the", "a", "an", "sentence", "sentences", "text", "texts",
  "phrase", "phrases", "word", "words", "please", "into", "to", "in", "from",
  "for", "me", "my", "it", "how", "do", "you", "can", "i", "want", "say",
  "your", "his", "her",
  "diesen", "dieser", "dieses", "diese", "den", "der", "die", "das", "satz",
  "satze", "texte", "wort", "worter", "bitte", "mir", "mich", "ins", "im",
  "auf", "aus", "von", "zu", "nach", "einen", "eine", "einem", "einer",
  "meinen", "meine", "mein", "dein", "deinen",
  "cette", "ce", "cet", "ces", "phrase", "texte", "mot", "textes", "mots", "moi", "sil", "vous",
  "plait", "le", "la", "les", "un", "une", "des", "du", "de", "au", "aux",
  "dans", "pour", "je", "tu", "il", "mon", "ma", "ton", "ta", "mes", "son", "sa", "en",
  "coptic", "koptisch", "copte", "arabic", "english", "french", "german",
  "arabisch", "englisch", "franzosisch", "deutsch", "arabe", "anglais",
  "francais", "allemand",
  // German adjective forms of the language names («ins Koptische»,
  // «auf Deutsch»): still not words to translate.
  "koptische", "koptischen", "koptischer", "koptischem",
  "arabische", "arabischen", "englische", "englischen",
  "franzosische", "franzosischen", "deutsche", "deutschen",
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
// or «يعني» with «كلمه» or «اعرف», or «يعني» with «ايه» («يعني ايه
// X» / «X يعني ايه») — and exactly one content word remains; 0 or 2+
// content words → null (fall through, other intents unchanged). A
// feature word («الكود», «تعلم», «البوت» ...) is never the content
// word (MEANING_SKIP below): it is left for the intents. The «اعرف» + «كلمه» pair matters: «عايز اعرف الكود» (no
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

// Feature words are never a word to look up the meaning of: «يعني
// ايه الكود» / «ايه معنى الكود» ask about the code feature, not the
// dictionary word «كود» — the extractor returns null and the intents
// below decide. Checked against the ال-stripped form («الكود» →
// «كود»), the same way tokenSet/hasKeyWord match.
const MEANING_SKIP = new Set([
  "تعلم", "اتعلم", "دروس", "درس", "كود", "كودي", "شهاده", "قبطي",
  "learn", "learning", "lesson", "lessons", "level", "levels",
  "lernen", "apprendre", "code", "codes", "certificate", "certificates",
  "zertifikat", "certificat", "app", "application", "download", "bot",
  "name", "namen", "nom", "coptic", "koptisch", "copte",
  "translate", "translation", "ubersetzung", "traduction",
  "keyboard", "lecon", "lektion", "cours", "kurs",
  "بوت", "تطبيق", "برنامج", "اسم", "امتحان", "ترجم", "ترجمه", "مستوي", "كيبورد",
]);

function isMeaningSkipWord(word) {
  const collapsed = collapseRepeats(word);
  return (
    MEANING_SKIP.has(word) ||
    MEANING_SKIP.has(strippedToken(word)) ||
    MEANING_SKIP.has(collapsed) ||
    MEANING_SKIP.has(strippedToken(collapsed))
  );
}

function extractMeaningWord(tokens) {
  const hasMeaning = tokens.includes("معني");
  const hasKnowWord = tokens.includes("اعرف") && tokens.includes("كلمه");
  // «يعني ايه كلمة نعمة» / «عايز اعرف نعمة يعني ايه»: «يعني» with
  // «كلمه» or «اعرف» is the same question («يعني ايه تعلم» alone has
  // neither, so it still falls through untouched).
  const hasYaniWord =
    tokens.includes("يعني") && (tokens.includes("كلمه") || tokens.includes("اعرف"));
  // «يعني ايه X» / «X يعني ايه»: «يعني» + «ايه» alone frame the
  // question — exactly one content word is the word to look up; a
  // feature word is left for the intents (MEANING_SKIP above).
  const hasYaniEh = tokens.includes("يعني") && tokens.includes("ايه");
  if (!hasMeaning && !hasKnowWord && !hasYaniWord && !hasYaniEh) return extractMeaningWordLatin(tokens);
  const content = tokens.filter((t) => !MEANING_FRAMING.has(t));
  if (content.length !== 1) return null;
  const word = content[0];
  if (isMeaningSkipWord(word)) return null;
  return word;
}

// Latin: «what does X mean» / «what is the meaning of X» /
// «was bedeutet X» / «was heißt X auf Koptisch» / «que signifie X» /
// «c'est quoi X» / «que veut dire X» — same rule as Arabic: exactly
// one content word → search it; 0 or 2+ → null (fall through, other
// intents unchanged). A learn-verb («learn» / «lernen» /
// «apprendre») is NOT a meaning word: «what does learn mean» behaves
// like Arabic «يعني ايه تعلم» and reaches the learning intent. An
// identity question («what is the code» / «c'est quoi le code» /
// «was ist der Code») about a bot feature is not a meaning question
// either: the word is left for the intents (get-code / certificate /
// download / learning / bot-info).
const MEANING_LEARN_WORDS = new Set(["learn", "lernen", "apprendre"]);
const MEANING_IDENTITY_WORDS = new Set([
  "code", "certificate", "certificat", "zertifikat",
  "app", "application", "anwendung",
  "lesson", "lessons", "lektion", "lektionen", "lecon", "lecons", "cours", "kurs", "kurse",
  "bot", "robot",
]);
const MEANING_FRAMING_LATIN = new Set([
  "what", "does", "do", "is", "mean", "means", "meaning", "of", "the", "a", "an",
  "in", "coptic", "arabic", "english", "french", "german", "word", "my",
  "it", "that", "this",
  "was", "bedeutet", "heisst", "auf", "koptisch", "das", "die", "der", "den", "wort", "ist", "es",
  "que", "signifie", "veut", "dire", "quoi", "est", "c", "ce", "ca", "cela",
  "le", "la", "les", "un", "une", "en", "copte", "arabe", "mot", "il", "elle",
]);

function extractMeaningWordLatin(tokens) {
  const hasEn = tokens.includes("mean") || tokens.includes("means") || tokens.includes("meaning");
  const hasDe = tokens.includes("bedeutet") || tokens.includes("heisst");
  const hasFr =
    tokens.includes("signifie") ||
    tokens.includes("quoi") ||
    (tokens.includes("veut") && tokens.includes("dire"));
  const hasQuestion =
    tokens.includes("what") || tokens.includes("was") ||
    tokens.includes("que") || tokens.includes("quoi");
  if (!hasQuestion || (!hasEn && !hasDe && !hasFr)) return null;
  const content = tokens.filter((t) => !MEANING_FRAMING_LATIN.has(t));
  if (content.length !== 1) return null;
  const word = content[0];
  if (MEANING_LEARN_WORDS.has(word)) return null;
  const isIdentity =
    tokens.includes("quoi") ||
    (tokens.includes("what") && tokens.includes("is") && !tokens.includes("mean") && !tokens.includes("meaning")) ||
    (tokens.includes("was") && tokens.includes("ist") && !tokens.includes("bedeutet") && !tokens.includes("heisst"));
  if (isIdentity && MEANING_IDENTITY_WORDS.has(word)) return null;
  return word;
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
  "ضاع", "ضاعت", "ضايع", "ضايعه", "نسيت", "مش", "بتطلع", "امتي", "راحت", "اتمسحت",
  // Statements phrased as facts («الكود مش راضي يطلع»، «الشهادة لسه
  // مطلعتش»، «مفيش كود»، «الكود اتمسح») are complaints/questions in
  // disguise: still/yet, must, gone, wiped.
  "لسه", "لسا", "لازم", "اجباري", "ليه", "مفيش", "مافيش", "فيش", "راح", "اتمسح",
  // Other Arabic dialects (users are worldwide, not only Egyptian):
  // Levantine/Gulf/Maghrebi want/how/where words — «بدي الكود»,
  // «أريد الكود», «وين الكود», «كيفاش نتعلم», «شلون أتعلم», «شنو الكود».
  "بدي", "اريد", "ابغي", "ابغى", "بغيت", "وين", "كيفاش", "شلون", "شنو",
]);

function matchGetcode(tokens, normalized) {
  const set = tokenSet(tokens);
  if (hasKeyWord(set, "رقم") && hasKeyWord(set, "كودي")) return true;
  if (hasKeyWord(set, "get") && hasKeyWord(set, "code")) return true;
  // SLASH RULE: bare "getcode" (no slash) is a dictionary word, never
  // an intent — the /getcode command itself never reaches the matcher.
  const hasQuestionAr = tokens.some((t) => QUESTION_WORDS.has(t) || QUESTION_WORDS.has(strippedToken(t)));
  // "كود" with question context (عايز/ازاي/احصل/ينفع/غلط ...).
  if ((hasKeyWord(set, "كود") || hasKeyWord(set, "كودي")) && hasQuestionAr) return true;
  // Code-switching: «الكود code», «عايز code» — an Arabic question
  // word + the English keyword is still a code question, and naming
  // the code in both languages at once is one too.
  if (hasKeyWord(set, "code") && hasQuestionAr) return true;
  if (hasKeyWord(set, "كود") && hasKeyWord(set, "code")) return true;
  // Missing spaces: «عايزالكود» — «كود» inside a fused token, with a
  // question word fused in or beside it.
  if (
    tokens.some((t) => t.includes("كود")) &&
    tokens.some((t) => QUESTION_WORDS_SUBSTR.some((w) => t.includes(w)))
  ) return true;
  if (hasPhrase(normalized, "رقم كودي")) return true;
  // Latin: «code» + a question/problem word («how do I get the
  // code», «I forgot my code», «my code is wrong», «where is my
  // code», «the code doesn't work», «wie bekomme ich den Code»,
  // «ich habe meinen Code vergessen», «der Code funktioniert nicht»,
  // «comment obtenir le code», «j'ai oublié mon code», «le code ne
  // fonctionne pas», «où est mon code»).
  if (hasKeyWord(set, "code") && tokens.some((t) => CODE_QUESTION_LATIN.has(t))) return true;
  return false;
}

// Question words as substrings, for fused tokens («عايزالكود»).
const QUESTION_WORDS_SUBSTR = [
  "عايز", "عاوز", "ازاي", "ازاى", "كيف", "فين", "احصل", "اجيب",
  "ينفع", "غلط", "اطلع", "اعمل", "استلم", "ضاع", "نسيت", "بدي", "اريد", "وين",
];

// Latin question/problem words for the code («what»/«quoi»/«was»
// cover «what is the code» / «c'est quoi le code» / «was ist der
// Code» — identity questions the meaning extractor leaves alone).
const CODE_QUESTION_LATIN = new Set([
  "how", "get", "got", "forgot", "forget", "forgotten", "wrong", "where",
  "work", "works", "working", "doesnt", "doesn", "dont", "lost", "find",
  "need", "want", "give", "send", "receive", "incorrect", "invalid",
  "expired", "reset", "remember", "missing", "what", "quoi",
  "wie", "bekomme", "bekommen", "vergessen", "funktioniert", "nicht",
  "wo", "falsch", "verloren", "brauche", "mochte", "was", "geht",
  "comment", "obtenir", "oublie", "fonctionne", "ou", "marche", "perdu",
  "besoin", "recuperer", "renvoyer", "faux", "envoyer",
  // Statements as facts: «my code still hasn't arrived».
  "still", "yet", "arrived", "arrive",
]);

function matchLearning(tokens, normalized) {
  const set = tokenSet(tokens);
  // Learning ANOTHER language is not this bot's lessons («عايز اتعلم
  // انجليزي»): no match unless Coptic is named too.
  const otherLang =
    hasKeyWord(set, "انجليزي") || hasKeyWord(set, "فرنسي") || hasKeyWord(set, "الماني") ||
    hasKeyWord(set, "عربي") || hasKeyWord(set, "اسباني") ||
    hasKeyWord(set, "english") || hasKeyWord(set, "french") || hasKeyWord(set, "german") ||
    hasKeyWord(set, "arabic") || hasKeyWord(set, "spanish") || hasKeyWord(set, "italian");
  const hasCopticWord =
    hasKeyWord(set, "قبطي") || hasKeyWord(set, "coptic") ||
    hasKeyWord(set, "koptisch") || hasKeyWord(set, "copte");
  if (otherLang && !hasCopticWord) return false;
  // SLASH RULE: bare "learnhere" (no slash) is a dictionary word,
  // never an intent — the /learnhere command itself never reaches
  // the matcher.
  if (
    hasPhrase(normalized, "قواعد نطق") ||
    hasPhrase(normalized, "قواعد النطق") ||
    hasPhrase(normalized, "نطق حرف") ||
    hasPhrase(normalized, "نطق الحروف") ||
    hasPhrase(normalized, "تعليم القراءه")
  ) return true;
  for (const token of tokens) {
    const stem = strippedToken(token);
    // Dialect verb prefixes: «نتعلم» (we/I learn), «بتعلم»، «يتعلم»،
    // «تتعلم», «هتعلم» — one leading letter off still starts with تعلم.
    const destemmed = stem.length > 4 ? stem.slice(1) : stem;
    if (
      stem === "اتعلم" || stem === "تعلم" || stem === "دروس" || stem === "درس" ||
      stem === "مستويات" || stem === "مستوي" || stem === "مستوى" ||
      stem === "ابدا" || stem === "ابتدي" || stem === "ابدي" || stem === "ابدء" ||
      stem === "بدايه" ||
      startsWithKey(stem, "تعلم") || startsWithKey(stem, "اتعلم") ||
      startsWithKey(destemmed, "تعلم") || startsWithKey(destemmed, "اتعلم") ||
      startsWithKey(stem, "درس") || startsWithKey(stem, "دروس") ||
      startsWithKey(stem, "مستو") ||
      startsWithKey(stem, "نطق") || startsWithKey(stem, "انطق") || startsWithKey(stem, "اقر")
    ) return true;
    // Missing spaces: «عايزاتعلم» still contains «اتعلم».
    if (token.includes("اتعلم") || token.includes("تعلم")) return true;
  }
  // «علمني قبطي»: the teach-stem («علم…») with Coptic/learning context.
  if (
    tokens.some((t) => strippedToken(t).startsWith("علم")) &&
    (hasKeyWord(set, "قبطي") || hasKeyWord(set, "تعلم") || hasKeyWord(set, "اتعلم") || hasKeyWord(set, "دروس") || hasKeyWord(set, "درس"))
  ) return true;
  if (hasKeyWord(set, "قراءه") && hasKeyWord(set, "تعليم")) return true;
  // «انا صفر في القبطي» (a complete beginner), «ايه اول خطوه».
  if (hasKeyWord(set, "صفر") && hasKeyWord(set, "قبطي")) return true;
  if (hasKeyWord(set, "خطوه") && hasKeyWord(set, "اول")) return true;
  // Latin: «I want to learn Coptic» / «how do I start» / «how to
  // learn» / «teach me Coptic», «ich möchte Koptisch lernen» /
  // «wie fange ich an» / «Koptisch lernen», «je veux apprendre le
  // copte» / «comment commencer» / «apprendre le copte» — plus
  // lessons, levels, beginners and pronunciation in all three.
  // wordsMatch tolerates repeats and one-letter typos («leran»,
  // «cdoe»-style slips in the key words only).
  for (const token of tokens) {
    // SLASH RULE: bare "learnhere" starts with "learn", so the prefix
    // check below would catch it — skip the exact token.
    if (token === "learnhere") continue;
    if (
      LATIN_LEARN_WORDS.some((w) => wordsMatch(token, w)) ||
      startsWithKey(token, "learn") || startsWithKey(token, "lern") ||
      startsWithKey(token, "apprend") ||
      startsWithKey(token, "pronounc") || startsWithKey(token, "prononc") ||
      startsWithKey(token, "aussprech")
    ) return true;
  }
  // «how to read/speak Coptic» / «Koptisch lesen» / «lire le copte».
  const hasCopticLat = hasKeyWord(set, "coptic") || hasKeyWord(set, "koptisch") || hasKeyWord(set, "copte");
  if (
    hasCopticLat &&
    (hasKeyWord(set, "read") || hasKeyWord(set, "reading") || hasKeyWord(set, "speak") || hasKeyWord(set, "speaking") ||
      hasKeyWord(set, "lesen") || hasKeyWord(set, "sprechen") || hasKeyWord(set, "lire"))
  ) return true;
  return false;
}

// ---------------------------------------------------------------------------
// Oral quiz / electronic exam (user order 4 Dec 2026): both ENTER the
// learning part — the caller sends the same level choice as the
// learning intent (same 1/2 handling). They are DISTINCT intents so
// each can be tested on its own. A bare exam/oral word alone stays a
// dictionary search (the single-token guardrail in matchFaq), and
// «الامتحان النهائي» / "final exam" NEVER routes here — the final
// exam is a different flow (follow-up pending).
// ---------------------------------------------------------------------------

// Want/take verbs for the oral quiz («عايز الشفوي», «حل الشفوي»).
const ORAL_WANT_AR = new Set([
  "عايز", "عايزه", "عاوز", "عاوزه", "عايزين", "عاوزين",
  "محتاج", "محتاجه", "محتاجين",
  "بدي", "اريد", "ابغي", "ابغى", "بغيت",
  "نفسي",
]);
// Substring forms for fused tokens («عايزالشفوي»).
const ORAL_WANT_SUBSTR = ["عايز", "عاوز", "محتاج", "بدي", "اريد", "ابغي", "بغيت"];
// Latin: «oral» + a quiz/exam word, or «oral» + a want/take verb.
const ORAL_EXAM_LATIN = [
  "quiz", "quizzes", "exam", "exams", "examination", "test", "tests",
  "examen", "examens", "epreuve", "epreuves",
];
const ORAL_WANT_LATIN = [
  "want", "wants", "need", "needs", "take", "takes", "start", "starts",
  "give", "gives", "veux", "veut", "voudrais", "passer", "faire",
];

function matchOralQuiz(tokens, normalized) {
  const set = tokenSet(tokens);
  // DE: «mündliche Prüfung» (normalized «mundliche prufung»).
  const hasMundlich = tokens.some((t) => t.startsWith("mundlich"));
  const hasPruf = tokens.some((t) => t.startsWith("pruf"));
  if (hasMundlich && hasPruf) return true;
  // AR: شفوي/شفهي + a want/take verb («عايز الشفوي», «حل الشفوي»,
  // «عايز اختبار الشفوي», «عايز أمتحن شفوي»).
  const hasOralAr = hasKeyWord(set, "شفوي") || hasKeyWord(set, "شفهي");
  if (hasOralAr) {
    if (tokens.some((t) => {
      const s = strippedToken(t);
      return ORAL_WANT_AR.has(s) || ORAL_WANT_AR.has(t) ||
        s === "حل" || s === "احل" ||
        // The stem is «امتح»: the noun «امتحان» does not start with
        // the verb «امتحن».
        s.startsWith("امتح") || s.startsWith("اختب");
    })) return true;
    // Fused: «عايزالشفوي» — one token holding both.
    if (tokens.some((t) => t.includes("شفوي") && ORAL_WANT_SUBSTR.some((w) => t.includes(w)))) return true;
  }
  // EN/FR: «oral» + a quiz/exam word («oral quiz», «examen oral»),
  // or «oral» + a want/take verb («I want the oral exam»).
  if (tokens.some((t) => wordsMatch(t, "oral"))) {
    if (tokens.some((t) => ORAL_EXAM_LATIN.some((w) => wordsMatch(t, w)))) return true;
    if (tokens.some((t) => ORAL_WANT_LATIN.some((w) => wordsMatch(t, w)))) return true;
  }
  return false;
}

// Want/take verbs for the electronic exam («عايز امتحن», «عايز الامتحان»).
const EXAM_WANT_AR = new Set([
  "عايز", "عايزه", "عاوز", "عاوزه", "عايزين", "عاوزين",
  "محتاج", "محتاجه", "محتاجين",
  "بدي", "اريد", "ابغي", "ابغى", "بغيت",
  "نفسي", "حل", "احل", "اعمل",
  "ابدا", "ابتدي", "ابدي", "ابدء",
]);
// Substring forms for fused tokens («عايزامتحن»).
const EXAM_WANT_SUBSTR = ["عايز", "عاوز", "محتاج", "بدي", "اريد", "ابغي", "بغيت", "احل"];
const EXAM_WANT_LATIN = [
  "want", "wants", "need", "needs", "take", "takes", "do", "does",
  "start", "starts", "give", "gives",
  "mochte", "mochten", "will", "willst", "brauche", "brauchst",
  "machen", "mache", "ablegen",
  "veux", "veut", "voudrais", "passer", "faire",
];
const EXAM_RESULT_LATIN = [
  "result", "results", "score", "scores", "grade", "grades",
  "ergebnis", "resultat", "resultats",
];

function matchElectronicExam(tokens, normalized) {
  const set = tokenSet(tokens);
  // FINAL: «الامتحان النهائي» / "final exam" — never the learning entry.
  if (set.has("نهايي") || tokens.includes("final")) return false;
  // RESULT: «عايز اعرف نتيجتي في الامتحان» / "my exam result" is a
  // result question, not an exam entry.
  if (tokens.some((t) => strippedToken(t).startsWith("نتيج"))) return false;
  if (tokens.some((t) => EXAM_RESULT_LATIN.includes(t))) return false;
  // GATING: an enter-verb + an ordinal («عايز ادخل الامتحان الثاني»)
  // is the excluded gating question, not an exam entry. A plain
  // «عايز ادخل الامتحان» (no ordinal) still enters.
  const hasEnterAr = tokens.some((t) => {
    const s = strippedToken(t);
    return ["ادخل", "دخلت", "دخل", "يدخل", "تدخل"].includes(s) || s.startsWith("دخل");
  });
  const hasOrdinalAr = tokens.some((t) =>
    ["اول", "الاول", "ثاني", "الثاني", "تاني", "التاني"].includes(strippedToken(t)));
  if (hasEnterAr && hasOrdinalAr) return false;
  const hasEnterLat = tokens.some((t) => ["enter", "enters", "entered", "entering"].includes(t));
  const hasOrdinalLat = tokens.some((t) =>
    ["first", "second", "1st", "2nd", "erste", "zweite", "zweiten", "premier", "premiere", "deuxieme"].includes(t));
  if (hasEnterLat && hasOrdinalLat) return false;
  // AR: امتحن/امتحان/اختبار + a want/take verb, or + «الكتروني».
  // The stem is «امتح», not «امتحن»: the noun «امتحان» (ا-م-ت-ح-ا-ن)
  // does NOT start with the verb «امتحن» (ا-م-ت-ح-ن).
  const hasExamAr = tokens.some((t) => {
    const s = strippedToken(t);
    return s.startsWith("امتح") || s.startsWith("اختب");
  });
  if (hasExamAr) {
    if (tokens.some((t) => EXAM_WANT_AR.has(strippedToken(t)) || EXAM_WANT_AR.has(t))) return true;
    if (hasKeyWord(set, "الكتروني") || hasKeyWord(set, "اونلاين")) return true;
    // Fused: «عايزامتحن» / «عايزالامتحان».
    if (tokens.some((t) => (t.includes("امتح") || t.includes("اختب")) && EXAM_WANT_SUBSTR.some((w) => t.includes(w)))) return true;
  }
  // Latin: exam/Prüfung/examen + a want/take verb («I want to take
  // the exam», «ich möchte die Prüfung machen», «je veux passer
  // l'examen»), or + electronic/online («electronic exam»,
  // «elektronische Prüfung», «examen électronique»).
  const hasExamLat =
    tokens.some((t) => wordsMatch(t, "exam") || wordsMatch(t, "exams") || wordsMatch(t, "examination")) ||
    tokens.some((t) => t.startsWith("pruf")) ||
    tokens.some((t) => wordsMatch(t, "examen") || wordsMatch(t, "examens") || wordsMatch(t, "epreuve") || wordsMatch(t, "epreuves"));
  if (hasExamLat) {
    if (tokens.some((t) => EXAM_WANT_LATIN.some((w) => wordsMatch(t, w)))) return true;
    if (tokens.some((t) => ["electronic", "online", "elektronisch", "elektronische", "elektronischen", "electronique"].includes(t))) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Code rejected by the exam (user order 4 Dec 2026): the student says
// the code is wrong / refused when they enter it in the exam — the
// reply is the user's exact words («تواصل مع المسؤول لحل مشكلتك») +
// his Facebook page link (Messenger only). This is a SPECIFIC intent
// with an explicit reply he ordered — NOT the generic admin-contact
// fallback, which stays unapproved and must not be added anywhere
// else. Where both could match, the error intent wins over get-code
// ONLY when an error word is present: «عايز الرقم الكودي» / «الكود
// ضاع مني» / «نسيت الكود» (no error word) stay get-code. Runs BEFORE
// get-code in matchFaq.
// ---------------------------------------------------------------------------

// Standalone error words («الكود غلط», "the code is wrong", «der Code
// ist falsch», "le code est incorrect", "invalid code", «الكود مرفوض»).
// «faux» is deliberately NOT here: «mon code est faux» stays get-code
// (it was never in the ordered error list).
const CODE_ERROR_AR = new Set(["خطا", "غلط", "مرفوض"]);
const CODE_ERROR_LATIN = [
  "wrong", "invalid", "error", "errors", "incorrect", "erreur",
  "falsch", "fehler",
];

function matchCodeError(tokens, normalized) {
  const set = tokenSet(tokens);
  // Code word: «كود»/«كودي» (or «رقم كودي»), or Latin «code»
  // (typo-tolerant: «cdoe»).
  const hasCode =
    hasKeyWord(set, "كود") || hasKeyWord(set, "كودي") || hasKeyWord(set, "code");
  if (!hasCode) return false;
  // Tier A: a standalone error word.
  if (tokens.some((t) => CODE_ERROR_AR.has(t) || CODE_ERROR_AR.has(strippedToken(t)))) return true;
  if (tokens.some((t) => CODE_ERROR_LATIN.some((w) => wordsMatch(t, w) || t.startsWith(w)))) return true;
  // «مش قابل الكود» / «مش راضي يقبل»: مش + a قبل/يقبل stem.
  if (tokens.includes("مش") && tokens.some((t) => {
    const s = strippedToken(t);
    return s === "قابل" || s.startsWith("قبل") || s.startsWith("يقبل") || s.startsWith("بيقبل");
  })) return true;
  // Tier B: not-working + the exam («الكود مش شغال في الامتحان»,
  // "my code doesn't work in the exam", «der Code funktioniert nicht
  // in der Prüfung», "le code ne fonctionne pas dans l'examen") —
  // without the exam word these stay get-code («الكود مش شغال»,
  // "the code doesn't work").
  const hasExamWord =
    tokens.some((t) => strippedToken(t).startsWith("امتح")) ||
    tokens.some((t) => wordsMatch(t, "exam") || wordsMatch(t, "exams")) ||
    tokens.some((t) => t.startsWith("pruf")) ||
    tokens.some((t) => wordsMatch(t, "examen") || wordsMatch(t, "examens"));
  if (!hasExamWord) return false;
  if (tokens.includes("مش") && tokens.some((t) => strippedToken(t).startsWith("شغال"))) return true;
  // "doesn't" normalizes to the tokens «doesn» + «t» (the apostrophe
  // is a separator), so the negation is «doesn»/«don», never «doesnt».
  if (tokens.some((t) => ["work", "works", "working"].includes(t)) && tokens.some((t) => ["doesn", "don", "not", "never"].includes(t))) return true;
  if (tokens.includes("funktioniert") && tokens.includes("nicht")) return true;
  if (tokens.includes("fonctionne") && (tokens.includes("pas") || tokens.includes("ne"))) return true;
  return false;
}

const LATIN_LEARN_WORDS = [
  "learn", "learning", "learnt", "lernen", "lerne",
  "teach", "teaching",
  "lesson", "lessons", "lektion", "lektionen", "lecon", "lecons",
  "level", "levels", "niveau", "niveaux",
  "start", "starting", "begin", "beginner", "beginners",
  "anfanger", "debutant", "debutants",
  "commencer", "commence", "fange", "anfangen", "anfang",
  "kurs", "kurse", "cours", "unterricht", "aussprache",
];

// Typo-tolerant word equality: exact, repeat-collapsed, or (Latin
// distinctive words only) one edit away.
function wordsMatch(token, word) {
  if (token === word) return true;
  if (collapseRepeats(token) === collapseRepeats(word)) return true;
  return EDIT1_LATIN_WORDS.has(word) && oneEditAway(token, word);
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
    hasPhrase(normalized, "وظيفتك ايه") ||
    // «اشرح البوت» asks what the bot is / does (Telegram parity):
    // «اشرح البوت دا/ده», «اشرحلي البوت», «شرح البوت», «عايز شرح
    // البوت», «البوت ده ايه», «ايه البوت ده», «عايز شرح للبوت».
    hasPhrase(normalized, "اشرح البوت") ||
    hasPhrase(normalized, "اشرح البوت دا") ||
    hasPhrase(normalized, "اشرح البوت ده") ||
    hasPhrase(normalized, "اشرحلي البوت") ||
    hasPhrase(normalized, "اشرحلي البوت ده") ||
    hasPhrase(normalized, "اشرح لي البوت") ||
    hasPhrase(normalized, "اشرح للبوت") ||
    hasPhrase(normalized, "شرح البوت") ||
    hasPhrase(normalized, "شرح للبوت") ||
    hasPhrase(normalized, "عايز شرح البوت") ||
    hasPhrase(normalized, "عايز شرح للبوت") ||
    hasPhrase(normalized, "البوت ده ايه") ||
    hasPhrase(normalized, "ايه البوت ده")
  ) return true;
  const set = tokenSet(tokens);
  if (set.has("بوت") && (set.has("شخص") || set.has("انسان") || set.has("ولا"))) return true;
  if (set.has("اسمك") && (set.has("ايه") || set.has("ما"))) return true;
  if (set.has("بتعمل") && set.has("ايه")) return true;
  if (set.has("تساعدني") && (set.has("ايه") || set.has("ممكن"))) return true;
  // Vague / lost («مش عارف أبدأ منين», «أنا جديد ومش عارف أعمل ايه»,
  // «أنا تايه», «مش فاهم حاجة», «البوت مش بيرد», «عندي سؤال»):
  // bot-info is the safe pointer — /start shows everything the bot
  // does. (Learning runs first, so «الدرس الجديد» still reaches the
  // lessons, and get-code/certificate run first too.)
  // «انا جديد» / «ايه الجديد»: the person is new, not the thing —
  // «فين الاصدار الجديد» is a download question, not bot-info.
  if (set.has("جديد") && (set.has("انا") || set.has("مش") || set.has("عارف") || set.has("اعمل") || set.has("ايه"))) return true;
  if (set.has("تايه") || set.has("تايهه")) return true;
  if ((set.has("فاهم") || set.has("فاهمه")) && set.has("مش")) return true;
  // Normalized forms: ؤ folds to و and ئ to ي, so «سؤال» is the
  // token «سوال» and «اسئله» is «اسيله» — the raw spellings would
  // never match.
  if (set.has("سوال") || set.has("اسيله")) return true;
  if (set.has("بوت") && tokens.some((t) => t.includes("يرد"))) return true;
  // «اشرح البوت» / «اشرحلي البوت» / «شرح البوت»: an explain verb +
  // «بوت» is a bot-info ask. «اشرحلي كلمة سلام» has no «بوت»
  // token, so it never matches here.
  if (
    set.has("بوت") &&
    tokens.some((t) => {
      const s = collapseRepeats(strippedToken(t));
      return s.startsWith("اشرح") || s === "شرح";
    })
  ) return true;
  // «يعني ايه البوت»: «يعني» + «بوت» asks what the bot is.
  if (set.has("بوت") && set.has("يعني")) return true;
  // Latin phrases: «what can you do» / «are you a bot or a person» /
  // «was kannst du» / «bist du ein Bot oder ein Mensch» /
  // «que peux-tu faire» / «es-tu un robot ou une personne».
  if (
    hasPhrase(normalized, "what can you do") ||
    hasPhrase(normalized, "what do you do") ||
    hasPhrase(normalized, "are you a bot") ||
    hasPhrase(normalized, "are you a robot") ||
    hasPhrase(normalized, "are you human") ||
    hasPhrase(normalized, "who are you") ||
    hasPhrase(normalized, "what is your name") ||
    hasPhrase(normalized, "explain this bot") ||
    hasPhrase(normalized, "explain the bot") ||
    hasPhrase(normalized, "what is this bot") ||
    hasPhrase(normalized, "was kannst du") ||
    hasPhrase(normalized, "was machst du") ||
    hasPhrase(normalized, "wer bist du") ||
    hasPhrase(normalized, "wie heisst du") ||
    hasPhrase(normalized, "bist du ein bot") ||
    hasPhrase(normalized, "que peux tu faire") ||
    hasPhrase(normalized, "que fais tu") ||
    hasPhrase(normalized, "qui es tu") ||
    hasPhrase(normalized, "es tu un robot") ||
    hasPhrase(normalized, "comment tu t appelles")
  ) return true;
  if (
    (hasKeyWord(set, "bot") || hasKeyWord(set, "robot")) &&
    (hasKeyWord(set, "person") || hasKeyWord(set, "human") || hasKeyWord(set, "mensch") ||
      hasKeyWord(set, "personne") || hasKeyWord(set, "real") || hasKeyWord(set, "or") ||
      hasKeyWord(set, "oder") || hasKeyWord(set, "ou"))
  ) return true;
  // «what» + «you» + can/do/does: «what can you do» / «what do you
  // do». «you» is required: «what does it mean» is not a bot-info
  // question.
  if (hasKeyWord(set, "what") && hasKeyWord(set, "you") && (hasKeyWord(set, "can") || hasKeyWord(set, "do") || hasKeyWord(set, "does"))) return true;
  if (hasKeyWord(set, "name") && (hasKeyWord(set, "your") || hasKeyWord(set, "ton") || hasKeyWord(set, "dein"))) return true;
  if (hasKeyWord(set, "who") && hasKeyWord(set, "you")) return true;
  if (hasKeyWord(set, "was") && (hasKeyWord(set, "kannst") || hasKeyWord(set, "machst") || hasKeyWord(set, "bist"))) return true;
  if (hasKeyWord(set, "que") && (hasKeyWord(set, "peux") || hasKeyWord(set, "fais") || hasKeyWord(set, "sais"))) return true;
  if (hasKeyWord(set, "wer") && hasKeyWord(set, "bist")) return true;
  if (hasKeyWord(set, "qui") && hasKeyWord(set, "es")) return true;
  if (hasKeyWord(set, "appelles") || hasKeyWord(set, "appelez") || hasKeyWord(set, "heisst") || hasKeyWord(set, "heissen")) return true;
  if (hasKeyWord(set, "help") && hasKeyWord(set, "what")) return true;
  // Vague / lost in EN/DE/FR: «I'm new here», «I'm lost», «I don't
  // understand», «can you help me», «ich bin neu», «ich verstehe
  // nicht», «je suis nouveau», «je ne comprends pas», «je suis
  // perdu», «I have a question» / «ich habe eine Frage».
  if (hasKeyWord(set, "new") && (hasKeyWord(set, "i") || hasKeyWord(set, "am") || hasKeyWord(set, "here"))) return true;
  if (hasKeyWord(set, "lost") && (hasKeyWord(set, "i") || hasKeyWord(set, "am"))) return true;
  if (hasKeyWord(set, "understand") && (hasKeyWord(set, "dont") || hasKeyWord(set, "doesnt") || hasKeyWord(set, "don") || hasKeyWord(set, "not"))) return true;
  if (hasKeyWord(set, "help") && hasKeyWord(set, "can")) return true;
  if (hasKeyWord(set, "question")) return true;
  if (hasKeyWord(set, "neu") && hasKeyWord(set, "bin")) return true;
  if (hasKeyWord(set, "verstehe") && hasKeyWord(set, "nicht")) return true;
  if (hasKeyWord(set, "frage") || hasKeyWord(set, "fragen")) return true;
  if ((hasKeyWord(set, "nouveau") || hasKeyWord(set, "nouvelle")) && (hasKeyWord(set, "suis") || hasKeyWord(set, "je"))) return true;
  if (hasKeyWord(set, "comprends") && (hasKeyWord(set, "ne") || hasKeyWord(set, "pas"))) return true;
  if ((hasKeyWord(set, "perdu") || hasKeyWord(set, "perdue")) && (hasKeyWord(set, "suis") || hasKeyWord(set, "je"))) return true;
  return false;
}

function matchDownload(tokens, normalized) {
  const set = tokenSet(tokens);
  const verbs = ["تحميل", "تثبيت", "تنزيل", "احمل", "انزل", "حمل", "نزل", "حملت", "انزله", "احمله", "اثبت", "ثبت", "ينزل", "بينزل", "احدث", "حدث", "تحديث", "تحديثات"];
  const apps = ["تطبيق", "برنامج", "ابلكيشن", "ايفون", "اندرويد", "ويندوز", "ماك", "لينكس"];
  const hasVerb = tokens.some((t) => verbs.includes(t) || verbs.includes(strippedToken(t)) || verbs.some((v) => startsWithKey(strippedToken(t), v)));
  const hasApp = tokens.some((t) => apps.includes(t) || apps.includes(strippedToken(t)) || startsWithKey(strippedToken(t), "تطبيق") || startsWithKey(strippedToken(t), "برنامج"));
  if (hasVerb && hasApp) return true;
  // «عايز لينك التحميل»: a link/URL word + a download word.
  if (
    (hasKeyWord(set, "لينك") || hasKeyWord(set, "رابط")) &&
    (hasKeyWord(set, "تحميل") || hasKeyWord(set, "تطبيق") || hasKeyWord(set, "برنامج"))
  ) return true;
  if (
    hasPhrase(normalized, "احمل البرنامج") ||
    hasPhrase(normalized, "انزل التطبيق") ||
    hasPhrase(normalized, "تحميل التطبيق")
  ) return true;
  // «فين التحميل» / «وين التحميل»: the download word + a where-word.
  if (hasKeyWord(set, "تحميل") && (hasKeyWord(set, "فين") || hasKeyWord(set, "وين"))) return true;
  // Missing spaces: «عايزتحميل التطبيق».
  if (tokens.some((t) => t.includes("تحميل")) && tokens.some((t) => t.includes("تطبيق") || t.includes("برنامج"))) return true;
  // Complaints as facts: «التطبيق مش شغال» / «التطبيق مش بيفتح» /
  // «البرنامج بيقفل» — the fix is a fresh install via /links.
  // «ايه هو التطبيق» / «فين الاصدار الجديد» name the app too.
  if (hasApp && tokens.some((t) => ["شغال", "بيفتح", "يفتح", "بيقفل", "بيعلق", "بينزل"].some((w) => strippedToken(t).startsWith(w)))) return true;
  if (hasApp && (hasKeyWord(set, "ايه") || hasKeyWord(set, "ما")) && !tokens.some((t) => strippedToken(t) === "اسم" || strippedToken(t) === "اسمي")) return true;
  if (hasKeyWord(set, "اصدار") && !hasKeyWord(set, "شهاده")) return true;
  // Code-switching: «فين ال download», «عايز ال download» — a
  // download word + an Arabic question word.
  const hasQuestionAr = tokens.some((t) => QUESTION_WORDS.has(t) || QUESTION_WORDS.has(strippedToken(t)));
  if (
    (hasKeyWord(set, "download") || hasKeyWord(set, "telecharger") || hasKeyWord(set, "herunterladen")) &&
    hasQuestionAr
  ) return true;
  // Latin: «how do I download the app» / «I can't download the app»
  // / «download link», «wie lade ich die App herunter» / «ich kann
  // die App nicht herunterladen», «comment télécharger
  // l'application» / «je n'arrive pas à télécharger l'application».
  // «links» typed bare is the /links command (see matchFaq).
  const hasVerbLat = tokens.some((t) => DOWNLOAD_VERBS_LATIN.some((v) => wordsMatch(t, v)));
  const hasAppLat = tokens.some((t) => DOWNLOAD_APPS_LATIN.some((v) => wordsMatch(t, v)));
  if (hasVerbLat && hasAppLat) return true;
  // SLASH RULE: bare "links" (no slash) is a dictionary word, never an
  // intent — the /links command itself never reaches the matcher.
  if (
    (hasKeyWord(set, "link") || hasKeyWord(set, "lien")) &&
    (hasKeyWord(set, "download") || hasKeyWord(set, "telechargement") || hasKeyWord(set, "herunterladen") ||
      hasKeyWord(set, "app") || hasKeyWord(set, "application"))
  ) return true;
  // «is the app free» / «ist die App kostenlos» / «l'application
  // est-elle gratuite».
  if (
    (hasKeyWord(set, "app") || hasKeyWord(set, "application")) &&
    (hasKeyWord(set, "free") || hasKeyWord(set, "kostenlos") || hasKeyWord(set, "gratuite") || hasKeyWord(set, "gratuit"))
  ) return true;
  return false;
}

const DOWNLOAD_VERBS_LATIN = [
  "download", "downloaden", "herunterladen", "herunter", "laden", "lade",
  "installieren", "install", "installer", "update", "aktualisieren",
  "telecharger", "telecharge", "telechargement",
];
const DOWNLOAD_APPS_LATIN = [
  "app", "application", "anwendung", "programm", "program",
  "android", "iphone", "ios", "windows", "mac", "linux",
];

// /donate (user order 10 Dec 2026): the student wants to donate /
// support the dictionary — «تبرع», «عايز اتبرع», «ازاي اتبرع»,
// «أنا عايز أتبرع», «أنا عايزة أتبرع» (matched by the تبرع stem),
// «ادعم القاموس», «ساهم في القاموس», "donate", "how can I donate",
// "i want to donate", "support the dictionary".
function matchDonate(tokens, normalized) {
  const set = tokenSet(tokens);
  // Arabic: the تبرع stem in any form — «تبرع», «التبرع», «اتبرع»,
  // «اتبرعي», «تبرعات», fused «عايزاتبرع». The stem alone is
  // unambiguous: it is the verb "to donate", never a feature name.
  if (tokens.some((t) => strippedToken(t).includes("تبرع"))) return true;
  // «ادعم القاموس» / «عايز ادعم القاموس» / «ساهم في القاموس»: a
  // support/contribute verb + the dictionary. The القاموس guard keeps
  // a bare «ادعم» / «ساهم» (any cause) from matching.
  const hasDictionary = tokens.some((t) => strippedToken(t) === "قاموس");
  if (
    hasDictionary &&
    tokens.some((t) => {
      const s = strippedToken(t);
      return s.includes("دعم") || s.includes("ساهم");
    })
  ) return true;
  // Latin: «donate» / «donation» in any phrasing ("how can I donate",
  // "i want to donate"), or «support» + the dictionary ("support the
  // dictionary"). A bare "donate" is the single-token exception in
  // matchFaq below — this matcher needs 2+ tokens.
  if (hasKeyWord(set, "donate") || hasKeyWord(set, "donation")) return true;
  if (
    hasKeyWord(set, "support") &&
    (hasKeyWord(set, "dictionary") || hasKeyWord(set, "coptic"))
  ) return true;
  return false;
}

function matchCertificate(tokens) {
  const set = tokenSet(tokens);
  // «شهادتي» / «شهادتك» / «الشهادات»: the شهاد- stem, not just the
  // bare noun — «فين شهادتي» is a certificate question.
  const hasCertAr = tokens.some((t) => startsWithKey(strippedToken(t), "شهاد"));
  if (hasCertAr) {
    return tokens.some((t) =>
      QUESTION_WORDS.has(t) || QUESTION_WORDS.has(strippedToken(t)) ||
      strippedToken(t) === "كورس" || strippedToken(t) === "اصدار" ||
      startsWithKey(strippedToken(t), "طلع") || startsWithKey(strippedToken(t), "مطلع") ||
      startsWithKey(strippedToken(t), "يطلع"));
  }
  // Missing spaces: «عايزالشهاده» — «شهاده» inside a fused token,
  // with a question word fused in or beside it.
  if (
    tokens.some((t) => t.includes("شهاد")) &&
    tokens.some((t) => QUESTION_WORDS_SUBSTR.some((w) => t.includes(w)))
  ) return true;
  // Latin: «how do I get the certificate» / «I want the
  // certificate» / «when do I get the certificate», «wie bekomme ich
  // das Zertifikat» / «ich möchte das Zertifikat», «comment obtenir
  // le certificat» / «je veux le certificat».
  // Code-switching: «عايز ال certificate» — an Arabic question word
  // + the English/French/German keyword.
  const hasCertLat =
    hasKeyWord(set, "certificate") || hasKeyWord(set, "certificat") || hasKeyWord(set, "zertifikat");
  if (!hasCertLat) return false;
  if (tokens.some((t) => CERT_QUESTION_LATIN.has(t))) return true;
  return tokens.some((t) => QUESTION_WORDS.has(t) || QUESTION_WORDS.has(strippedToken(t)));
}

const CERT_QUESTION_LATIN = new Set([
  "how", "get", "want", "when", "need", "take", "receive", "download",
  "can", "will", "do", "does", "my", "what", "quoi",
  "wie", "bekomme", "bekommen", "mochte", "will", "wann", "brauche",
  "mein", "meinen", "meine", "erhalten", "holen", "was",
  "comment", "obtenir", "veux", "veut", "quand", "mon", "ma", "avoir",
  "recevoir", "telecharger",
  // Statements as facts: «the certificate still hasn't arrived».
  "still", "yet", "arrived", "arrive",
]);

// Possessive name words: «اسمي»/«اسمك»/… name a person, so
// «عايز اسمي بالقبطي» is a name ask with no «اكتب» needed.
const NAME_POSSESSIVE = ["اسمي", "اسمه", "اسمها", "اسمك", "امي", "ابي", "ابويا", "اخويا", "اختي"];

function matchName(tokens, normalized) {
  const set = tokenSet(tokens);
  // SLASH RULE: bare "copticname" (no slash) is a dictionary word,
  // never an intent — the /copticname command itself never reaches
  // the matcher.
  const hasCoptic = set.has("بالقبطي") || hasPhrase(normalized, "بالحروف القبطيه");
  if (hasCoptic) {
    // «عايز اسمي بالقبطي» / «اسمي بالقبطي ايه»: a possessive name word
    // + «بالقبطي» needs no «اكتب».
    if (NAME_POSSESSIVE.some((w) => set.has(w))) return true;
    const hasWrite = tokens.some((t) => strippedToken(t).startsWith("اكتب"));
    if (hasWrite) {
      const hasNameWord = set.has("اسم") || set.has("اسمي") || set.has("امي") || set.has("اسمى");
      if (hasNameWord) return true;
    }
  }
  // Latin, same shape: «write my name in Coptic» / «my name in
  // Coptic», «schreib meinen Namen auf Koptisch» / «mein Name auf
  // Koptisch», «écris mon nom en copte» / «mon nom en copte».
  const hasCopticLat =
    hasKeyWord(set, "coptic") || hasKeyWord(set, "koptisch") || hasKeyWord(set, "copte");
  if (hasCopticLat) {
    const hasNameLat = LATIN_NAME_WORDS.some((w) => hasKeyWord(set, w));
    if (hasNameLat) {
      const possessiveLat =
        (hasKeyWord(set, "my") && hasKeyWord(set, "name")) ||
        ((hasKeyWord(set, "mon") || hasKeyWord(set, "ma")) && hasKeyWord(set, "nom")) ||
        ((hasKeyWord(set, "mein") || hasKeyWord(set, "meinen") || hasKeyWord(set, "meine")) &&
          (hasKeyWord(set, "name") || hasKeyWord(set, "namen")));
      if (possessiveLat) return true;
      const hasWriteLat = tokens.some((t) =>
        t.startsWith("writ") || t.startsWith("schreib") || t.startsWith("ecri"));
      if (hasWriteLat) return true;
    }
  }
  // Need-a-name: «محتاج اسم مينا» / «عايز اسم جرجس» / «عايز اسمي»,
  // "I need the name Mina" / "I want my name", «ich brauche den
  // Namen Mina» / «ich möchte meinen Namen», «je veux mon nom» /
  // «j'ai besoin du nom Mina» — a want/need/send verb + «اسم»/name,
  // with no «اكتب» and no Coptic context needed. The word after the
  // name must not be a thing: «عايز اسم الدرس» / "the name of the
  // lesson" / «der Name der Lektion» / «le nom de la leçon» is not a
  // person (function words in between are skipped first).
  const hasNeedVerb = tokens.some((t) =>
    NAME_NEED_VERBS.has(t) || NAME_NEED_VERBS.has(strippedToken(t)));
  if (hasNeedVerb) {
    for (let i = 0; i < tokens.length; i++) {
      const stem = strippedToken(tokens[i]);
      if (!NAME_WORDS_ALL.has(tokens[i]) && !NAME_WORDS_ALL.has(stem)) continue;
      let j = i + 1;
      while (j < tokens.length && NAME_SKIP_AFTER.has(tokens[j])) j++;
      if (j >= tokens.length) return true;
      const next = strippedToken(tokens[j]);
      if (NON_PERSON_NOUNS.has(tokens[j]) || NON_PERSON_NOUNS.has(next)) return false;
      return true;
    }
  }
  // Missing spaces: «عايزاسمي» — one fused token holding both a need
  // verb and a name word. The thing-name guardrail still applies:
  // «عايزاسمالدرس» names a lesson, not a person.
  if (
    tokens.some((t) => NAME_NEED_SUBSTR.some((v) => t.includes(v))) &&
    tokens.some((t) => t.includes("اسمي") || t.includes("اسم"))
  ) {
    if (tokens.some((t) => NON_PERSON_SUBSTR.some((w) => strippedToken(t).includes(w)))) return false;
    return true;
  }
  return false;
}

const NAME_ANCHORS = new Set(["اسم", "اسمي", "name", "nom", "namen"]);

// A possessive before the name word ("my name", "mon nom", "mein
// Name") means the speaker's own name is meant, not a name that was
// given — nothing to extract.
const NAME_POSSESSIVE_PREV = new Set([
  "my", "mon", "ma", "mein", "meinen", "meine", "ton", "ta",
  "dein", "deinen", "sa", "son",
]);

// Determiners/articles skipped between the name word and the name
// itself ("the name of Mina", "le nom de Mina", "der Name der ...").
// Listed literally (not spread from NAME_SKIP_AFTER, which is defined
// below this point — spreading it here would hit the TDZ at load).
const NAME_EXTRACT_SKIP = new Set([
  "of", "the", "a", "an", "de", "der", "die", "das", "des", "du",
  "la", "le", "les", "au", "aux", "den", "einen", "einem", "einer",
  "un", "une",
]);

// Words after the name word that END the name (language words,
// "بالقبطي", adverbs like "ضروري", verbs, question words) — the
// name is the letter-token(s) before the first of these.
const NAME_EXTRACT_STOP = new Set([
  "بالقبطي", "بالحروف", "القبطيه", "القبطي", "قبطي", "لغه", "اللغه", "باللغه",
  "coptic", "koptisch", "copte", "koptische", "koptischen",
  "ضروري", "في", "على", "من", "الي", "الى", "عن", "مع", "او", "و",
  "in", "auf", "en", "de", "du", "der", "die", "das", "den", "le", "la", "les",
  "is", "ist", "est", "c", "the", "a", "an",
  "عايز", "عايزه", "عاوز", "عاوزه", "محتاج", "محتاجه", "اكتب", "اكتبلي", "هات", "ابعت", "ابعتلي",
  "need", "needs", "want", "wants", "give", "send", "write",
  "brauche", "mochte", "will", "veux", "veut", "besoin",
  "ايه", "ازاي", "كيف", "what", "how", "wie", "comment", "quoi",
]);

// Extract the person name from a matched name ask, or null when the
// message carries no name ("عايز اسمي" / "write my name in Coptic" /
// "عايز اكتب اسم امي بالحروف القبطية" — the caller then uses the
// registered name, or asks directly). The name is the token(s) after
// the name word ("اسم مينا" → "مينا", "I need the name Mina" → "Mina",
// "je veux le nom de Mina" → "Mina", "عايز اسم مينا ضروري" → "مينا").
// Multi-word names are kept ("مينا جرجس"). A thing's name never
// reaches here — matchName's guardrail already rejected it.
export function extractFaqName(tokens) {
  const list = Array.isArray(tokens) ? tokens : [];
  for (let i = 0; i < list.length; i++) {
    const stem = strippedToken(list[i]);
    if (!NAME_ANCHORS.has(list[i]) && !NAME_ANCHORS.has(stem)) continue;
    // A possessive anchor ("اسمي" / "my name" / "mon nom" /
    // "mein Name") names the speaker, not a name that was given.
    if (NAME_POSSESSIVE.includes(list[i]) || NAME_POSSESSIVE.includes(stem)) return null;
    if (i > 0 && NAME_POSSESSIVE_PREV.has(list[i - 1])) return null;
    let j = i + 1;
    while (j < list.length && NAME_EXTRACT_SKIP.has(list[j])) j++;
    if (j >= list.length) return null;
    const first = list[j];
    const firstStem = strippedToken(first);
    if (NAME_POSSESSIVE.includes(first) || NAME_POSSESSIVE.includes(firstStem)) return null;
    if (NON_PERSON_NOUNS.has(first) || NON_PERSON_NOUNS.has(firstStem)) return null;
    if (NAME_EXTRACT_STOP.has(first) || NAME_EXTRACT_STOP.has(firstStem)) return null;
    if (!/^[\p{L}]{2,}$/u.test(first)) return null;
    const parts = [first];
    for (let k = j + 1; k < list.length && parts.length < 4; k++) {
      const t = list[k];
      const s = strippedToken(t);
      if (NAME_EXTRACT_STOP.has(t) || NAME_EXTRACT_STOP.has(s)) break;
      if (NON_PERSON_NOUNS.has(t) || NON_PERSON_NOUNS.has(s)) break;
      if (!/^[\p{L}]{2,}$/u.test(t)) break;
      parts.push(t);
    }
    // Latin names keep their capital (the transliterator capitalizes
    // Coptic output from it); Arabic is unaffected by case.
    return parts
      .map((p) => (/^[a-z]/u.test(p) ? p[0].toUpperCase() + p.slice(1) : p))
      .join(" ");
  }
  return null;
}

const LATIN_NAME_WORDS = ["name", "nom", "namen"];

const NAME_NEED_VERBS = new Set([
  "عايز", "عايزه", "عاوز", "عاوزه", "عايزين", "عاوزين",
  "محتاج", "محتاجه", "محتاجين", "ابعت", "ابعتلي", "هات", "هاتلي",
  // Write verbs: «اكتبلي اسم مينا» / «اكتب اسم روماني صفوت» is a name
  // ask too (user 8 Dec 2026 — same as Telegram/WhatsApp). The
  // thing-name guardrail in matchName still blocks «اكتبلي اسم الدرس».
  "اكتب", "اكتبلي", "اكتبي",
  // Dialects: «بدي اسمي», «اريد اسمي», «ابغي اسمي», «بغيت اسمي».
  "بدي", "اريد", "ابغي", "ابغى", "بغيت",
  "need", "needs", "want", "wants", "give", "send",
  "brauche", "brauchst", "braucht", "mochte", "will", "willst", "benotige", "gib", "schick",
  "veux", "veut", "besoin", "voudrais", "donne", "donnez", "envoie", "envoyez",
]);

// Substring forms for fused tokens («عايزاسمي», «اكتبلياسمي»).
const NAME_NEED_SUBSTR = [
  "عايز", "عاوز", "محتاج", "ابعت", "هات", "بدي", "اريد", "ابغي", "بغيت",
  "اكتب",
];
const NON_PERSON_SUBSTR = [
  "درس", "كتاب", "مستو", "تطبيق", "برنامج", "بوت", "شهاد",
  "لينك", "رابط", "فيديو", "صوره", "صورة",
];

const NAME_WORDS_ALL = new Set(["اسم", "اسمي", "name", "nom", "namen"]);

const NAME_SKIP_AFTER = new Set([
  "of", "the", "a", "an", "de", "der", "die", "das", "des", "du",
  "la", "le", "les", "au", "aux",
]);

const NON_PERSON_NOUNS = new Set([
  "درس", "دروس", "كتاب", "كتب", "مستوى", "مستوي", "مستويات", "تطبيق", "برنامج",
  "بوت", "اغنيه", "اغنية", "ترنيمه", "ترنيمة", "سوره", "سورة", "قناه", "قناة",
  "صفحه", "صفحة", "موقع", "لينك", "رابط", "فيديو", "صوره", "صورة", "فصل",
  "جزء", "شهاده", "شهادة", "كود", "كودي", "رقم",
  "lesson", "lessons", "book", "books", "level", "levels", "app", "application",
  "program", "bot", "song", "hymn", "chapter", "verse", "video", "picture",
  "photo", "website", "link", "course", "class",
  "lektion", "lektionen", "stunde", "buch", "niveau", "stufe", "anwendung",
  "programm", "lied", "hymne", "kapitel", "vers", "bild", "foto", "kurs",
  "lecon", "lecons", "livre", "chanson", "chapitre", "verset", "site", "cours",
  "certificate", "certificat", "zertifikat", "code",
]);

const COPTIC_LETTER_RE = /[\u2c80-\u2cff\u03e2-\u03ef]/u;

// A fused single token («عايزاتعلم», «عايزالكود», «عايزاسمي») is
// NOT a bare word: it holds an intent word AND a question/need word
// in one token. «الكود» / «تعلم» / «اسمي» alone have no second word
// in them, so they stay bare lookups.
function isFusedIntentToken(token) {
  const hasIntentBit =
    token.includes("اتعلم") || token.includes("تعلم") ||
    token.includes("كود") || token.includes("شهاد") ||
    token.includes("تحميل") || token.includes("اسمي") || token.includes("اسم");
  if (!hasIntentBit) return false;
  return (
    NAME_NEED_SUBSTR.some((v) => token.includes(v)) ||
    QUESTION_WORDS_SUBSTR.some((w) => token.includes(w))
  );
}

// ---------------------------------------------------------------------------
// Pronounce ANY word (user order Dec 2026): «انطقلي اي كلمه» /
// "pronounce any word" / «irgendein Wort» / «n'importe quel mot» —
// the student asks the bot to pronounce ANY word, naming none. The
// reply is a direct answer («نعم، قم بكتابة أي كلمة للبحث»): the bot
// cannot pronounce a word it was not given. Runs BEFORE learning in
// matchFaq: the pronounce verb («انطق»/«نطق»/pronounce) would
// otherwise reach the learning intent. A specific named word
// («انطقلي اي كلمه سلام», «ايه نطق كلمه سلام») is NOT this intent:
// the extra word blocks it, and the extractor below sends it to the
// dictionary instead. «ازاي انطق حرف الالف» stays learning: no
// «اي» + «كلمه» pair. «ايه» is framing only — it is NOT «اي» (the
// any-marker), so «ايه نطق كلمه سلام» never matches here either.
// ---------------------------------------------------------------------------

// A pronounce verb, in any language (tokens are already normalized:
// ة → ه, أ/إ → ا, Latin lowercased and de-accented).
function isPronounceVerbToken(token) {
  // Arabic: انطق / انطقلي / تنطقلي / نطق (+ suffixed forms).
  if (token === "انطق" || token.startsWith("انطق") ||
      token === "نطق" || token.startsWith("نطق") ||
      token.startsWith("تنطق")) return true;
  // English: pronounce / say.
  if (token.startsWith("pronounc") || token === "say" || token === "says") return true;
  // German: sprich / sprechen / sagen / aussprechen.
  if (token.startsWith("sprich") || token.startsWith("sprech") ||
      token === "sagen" || token === "sag" || token.startsWith("aussprech")) return true;
  // French: prononcer / dire.
  if (token.startsWith("prononc") || token === "dis" || token === "dire" || token === "dit") return true;
  return false;
}

// The "any" marker, per language: اي / any / irgendein / importe
// («n'importe quel mot» — the marker is «importe»).
const PRONOUNCE_ANY_MARKERS = new Set(["اي", "any", "irgendein", "importe"]);
// The word "word", per language: كلمه / word / Wort / mot.
const PRONOUNCE_ANY_WORDS = new Set(["كلمه", "word", "wort", "mot"]);

// Framing words ONLY — anything else is a content word and blocks
// the match (the user-specified list, tokenized: «من فضلك» is من +
// فضلك, «لو سمحت» is لو + سمحت, «انطق لي» is انطق + لي). «ايه» is
// framing, never the any-marker. French idiom pieces for «n'importe
// quel mot» («n» + «importe» + «quel») and «s'il vous plaît».
const PRONOUNCE_ANY_FRAMING = new Set([
  "قبطي", "بالعربي", "ممكن", "من", "فضلك", "لو", "سمحت", "لي", "يا", "بوت",
  "عايز", "عايزه", "عاوز", "عاوزه", "ازاي", "ايه",
  "please", "bitte", "coptic", "a",
  "n", "quel", "sil", "vous", "plait",
]);

function matchPronounceAny(tokens) {
  const hasAnyMarker = tokens.some((t) => PRONOUNCE_ANY_MARKERS.has(t));
  const hasWordWord = tokens.some((t) => PRONOUNCE_ANY_WORDS.has(t));
  if (!hasAnyMarker || !hasWordWord) return false;
  // German/French name the marker + word with no verb in the ordered
  // trigger («irgendein Wort», «n'importe quel mot»); Arabic/English
  // need the pronounce verb.
  const hasVerb = tokens.some(isPronounceVerbToken);
  const hasGermanFrenchMarker = tokens.includes("irgendein") || tokens.includes("importe");
  if (!hasVerb && !hasGermanFrenchMarker) return false;
  // NO extra content word: every token must be the verb, the marker,
  // the word-word, or an allowed framing word.
  return tokens.every((t) =>
    isPronounceVerbToken(t) ||
    PRONOUNCE_ANY_MARKERS.has(t) ||
    PRONOUNCE_ANY_WORDS.has(t) ||
    PRONOUNCE_ANY_FRAMING.has(t));
}

// A SPECIFIC word to pronounce: «ايه نطق كلمه سلام» / «انطقلي اي
// كلمه سلام» / "pronounce the word سلام" — the student names the
// word, so it is a dictionary search for THAT word (same
// return-the-word pattern as translateOneWord/meaningWord), never
// pronounceAny and never learning. Runs right after pronounceAny:
// pronounceAny already excluded the no-extra-word case, so exactly
// one content word here is the word to look up; 0 or 2+ → null (fall
// through, other intents unchanged). A feature word («الكود»,
// «الشهاده» ...) is never the word to look up: it is left for the
// intents (same guard as the meaning extractor).
function extractPronounceWord(tokens) {
  const hasVerb = tokens.some(isPronounceVerbToken);
  const hasWordWord = tokens.some((t) => PRONOUNCE_ANY_WORDS.has(t));
  if (!hasVerb || !hasWordWord) return null;
  const extra = tokens.filter((t) =>
    !isPronounceVerbToken(t) &&
    !PRONOUNCE_ANY_MARKERS.has(t) &&
    !PRONOUNCE_ANY_WORDS.has(t) &&
    !PRONOUNCE_ANY_FRAMING.has(t));
  if (extra.length !== 1) return null;
  const word = extra[0];
  if (isMeaningSkipWord(word)) return null;
  return word;
}

// Match one FAQ intent for a message. Returns { intent } — the caller
// ENTERS that flow — or { intent: "name", name } when the message
// carries the name to convert (null when it carries none), or
// { intent: "translatePhrase" | "codeError" | "pronounceAny", answer }
// (a direct reply: the unavailable-feature answer, the user's exact
// code-error words + his Facebook page link, or the pronounce-any
// reply «نعم، قم بكتابة أي كلمة للبحث»), or
// { intent: "translateOneWord" | "meaningWord" | "pronounceWord", word }
// (no answer — the caller searches the word), or null (fall through to
// the normal dictionary search).
// No keyboard intent here at all (Telegram-only): keyboard
// questions return null, never a pointer to a button Messenger
// does not have.
export function matchFaq(value) {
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
    // «ترجم اسمي» / "translate my name" / «traduis mon nom» is a
    // name ask, not a translation: the name intent owns «اسمي» /
    // "name" even when it rides in as a translate content word. No
    // name is given here ("ترجم اسمي" / "translate my name") — the
    // caller uses the registered name, or asks directly.
    if (
      NAME_POSSESSIVE.includes(word) || NAME_POSSESSIVE.includes(strippedToken(word)) ||
      LATIN_NAME_WORDS.includes(word)
    ) {
      return { intent: "name" };
    }
    return { intent: "translateOneWord", word };
  }
  // Meaning of a word: «معنى كلمة X» → search X itself.
  const meaningWord = extractMeaningWord(tokens);
  if (meaningWord) return { intent: "meaningWord", word: meaningWord };
  // SLASH RULE: there are NO bare command-name triggers anymore —
  // "start" / "links" / "getcode" / "learnhere" / "copticname" typed
  // without the slash are dictionary words (the single-token guard
  // below returns null for them, like any bare word). A command only
  // counts with its leading "/", and slash commands never reach the
  // matcher at all (the caller runs it after the parity layer).
  if (tokens.length === 1) {
    // Single intent-word + question mark («الكود؟», «الشهادة؟»,
    // «الدروس؟», «التطبيق؟», «code?») is a QUESTION about that thing,
    // not a dictionary lookup — none of these words is a dictionary
    // entry. Conservative list only: «سلام؟» stays a lookup, and
    // «الكيبورد؟» never matches (no keyboard intent on Messenger).
    if (/[؟?]\s*$/u.test(raw)) {
      const q = QUESTION_MARK_INTENTS[strippedToken(tokens[0])] ?? QUESTION_MARK_INTENTS[tokens[0]];
      if (q) return { intent: q };
    }
  }
  // /donate (user order 10 Dec 2026): bare «تبرع» / "donate" IS the
  // donate ask, not a dictionary lookup — the user listed both as
  // triggers. The single-token guardrail below stays for every other
  // word (a bare «سلام» or "grace" is still a lookup). Deliberate
  // exception: «تبرع» with diacritics («تبرُّع») sits in two
  // dictionary meanings, so without this it would search instead of
  // answering — and "donate" is an English meaning of three records.
  if (tokens.length === 1) {
    const only = strippedToken(tokens[0]);
    if (only.includes("تبرع") || tokens[0] === "donate") return { intent: "donate" };
  }
  // GUARDRAIL: a bare single word could be a dictionary lookup —
  // unless it is a fused token («عايزاتعلم»): the intent word rides
  // inside a longer token, so it is not a bare word at all, and the
  // intents below decide it.
  if (tokens.length < 2) {
    if (tokens.length === 1 && isFusedIntentToken(tokens[0])) {
      // Fall through to the intents below.
    } else {
      return null;
    }
  }
  const normalized = normalizeFaqText(raw);
  // The code-error reply wins over get-code only when an error word
  // is present (see matchCodeError) — it runs first.
  if (matchCodeError(tokens, normalized)) return { intent: "codeError", answer: FAQ_ANSWERS.codeError };
  if (matchGetcode(tokens, normalized)) return { intent: "getcode" };
  if (matchCertificate(tokens)) return { intent: "certificate" };
  if (matchName(tokens, normalized)) return { intent: "name", name: extractFaqName(tokens) ?? undefined };
  // Oral quiz / electronic exam enter the learning part (the same
  // level choice as learning) — distinct intents so each can be
  // tested on its own. The oral quiz runs first: «عايز امتحن شفوي»
  // is oral, not written.
  if (matchOralQuiz(tokens, normalized)) return { intent: "oralQuiz" };
  if (matchElectronicExam(tokens, normalized)) return { intent: "electronicExam" };
  // Pronounce ANY word — before learning: the pronounce verb would
  // otherwise reach the learning intent. A specific named word is
  // extracted for the dictionary search right after it.
  if (matchPronounceAny(tokens)) return { intent: "pronounceAny", answer: FAQ_ANSWERS.pronounceAny };
  const pronounceWord = extractPronounceWord(tokens);
  if (pronounceWord) return { intent: "pronounceWord", word: pronounceWord };
  if (matchLearning(tokens, normalized)) return { intent: "learning" };
  if (matchBotinfo(tokens, normalized)) return { intent: "botinfo" };
  if (matchDownload(tokens, normalized)) return { intent: "download" };
  if (matchDonate(tokens, normalized)) return { intent: "donate" };
  return null;
}

// Single intent-word + «؟»/«?» → that intent. Conservative: only the
// clear intent words; «سلام؟» stays a lookup, «الكيبورد؟» never
// matches (no keyboard intent on Messenger — Telegram-only).
const QUESTION_MARK_INTENTS = {
  كود: "getcode",
  شهاده: "certificate",
  دروس: "learning",
  درس: "learning",
  تطبيق: "download",
  code: "getcode",
  certificate: "certificate",
  lessons: "learning",
  lesson: "learning",
  app: "download",
};

// Convenience: the answer text for a message, or null.
export function faqAnswerFor(value) {
  return matchFaq(value)?.answer ?? null;
}
