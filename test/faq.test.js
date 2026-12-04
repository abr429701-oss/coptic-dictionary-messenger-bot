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
const A5 = "من قائمة المستوى اضغط على زر الشهادة واكتب الرقم الكودي";
const A6 = "اضغط على زر ⌨️ الكيبورد القبطي في القائمة";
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
