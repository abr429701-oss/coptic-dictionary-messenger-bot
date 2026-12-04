// Oral quiz (اختبار الشفوي) on Messenger — unit tests for
// src/oral-quiz.js + the E2E flow through createMessengerParity +
// the task executor in src/messenger-core.js. No live network: the
// /quiz-data + /quiz-progress + /quiz-done endpoints are a fake
// binding fetch, the recording download is a fake fetch, the Shafawy
// Sheet is a fake fetch.
//
// SINGLE-VOICE design (2026-11-29): one voice per word (base64
// `audio` + fixed `correctSlot`, no shuffling), the lesson fetched
// once at quiz start and kept in the quiz state, shared progress /
// completion by student code, per-word Shafawy posting, and the quiz
// button ONLY inside the lesson view (never in the level menu).
import test from "node:test";
import assert from "node:assert/strict";
import {
  createMessengerParity,
  levelMenuItems,
  levelMenuText,
  isQuizAudioUrlText,
  extractQuizAudioUrl,
} from "../src/messenger-parity.js";
import {
  ORAL_QUIZ_BUTTON,
  ORAL_QUIZ_LESSON_ID,
  QUIZ_DATA_BASE_URL,
  QUIZ_DATA_PATH,
  listQuizLessons,
  listQuizLessonsDetailed,
  fetchQuizLesson,
  quizLessonWord,
  quizTotalMarks,
  quizScore,
  quizWordMessages,
  base64ToBytes,
  parseQuizAnswer,
  parseMp4Duration,
  validateQuizRecording,
  QUIZ_RECORD_MIN_BYTES,
  isValidQuizCode,
  toSharedMarks,
  fromSharedMarks,
  getSharedQuizState,
  saveSharedQuizProgress,
  saveSharedQuizDone,
} from "../src/oral-quiz.js";
import { executeMessengerTask } from "../src/messenger-core.js";

const ADMIN_PSID = "123456789012345";
const USER_PSID = "987654321098765";

const b64 = (s) => Buffer.from(s).toString("base64");

// Two-word lesson (the real L1_03 has 4 — two is enough to exercise
// advance + finish, and keeps the test fast). Single-voice shape:
// one base64 voice + the fixed correct slot (word 0: ٢, word 1: ١).
const QUIZ_LESSON = {
  lessonId: ORAL_QUIZ_LESSON_ID,
  lessonTitle: "الدرس الاول",
  words: [
    { word: "Ⲁⲧ", wordId: "w0", audio: b64("OggS-at-single"), correctSlot: 1 },
    { word: "Ⲧⲁ", wordId: "w1", audio: b64("OggS-ta-single"), correctSlot: 0 },
  ],
};

// Fake TELEGRAM_BOT service binding: answers /quiz-data (list + one
// full lesson), /getcode-registry, /quiz-progress (GET + POST) and
// /quiz-done (POST). Records every call (the quiz fetch must carry
// the Bearer secret and NO AbortSignal — the binding rejects it).
// Shared state is a live store so tests can seed progress/done and
// observe what the flow wrote.
function makeBindingFetch({ registryEntry = null, quizLesson = QUIZ_LESSON, quizDown = false, shared = null } = {}) {
  const calls = [];
  const sharedStore = shared ?? { progress: null, done: null };
  const fn = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    const u = new URL(String(url));
    if (u.pathname === "/quiz-data") {
      if (quizDown) return { ok: false, status: 500, json: async () => ({}) };
      const lessonId = u.searchParams.get("lesson");
      if (!lessonId) {
        return { ok: true, json: async () => ({ ok: true, lessons: [{ lessonId: quizLesson.lessonId, lessonTitle: quizLesson.lessonTitle, wordCount: quizLesson.words.length }] }) };
      }
      if (lessonId !== quizLesson.lessonId) return { ok: true, json: async () => ({ ok: false, error: "no-lesson" }) };
      return { ok: true, json: async () => ({ ok: true, lesson: quizLesson }) };
    }
    if (u.pathname === "/getcode-registry") {
      return { ok: true, json: async () => (registryEntry ?? { found: false }) };
    }
    if (u.pathname === "/quiz-progress") {
      if (quizDown) return { ok: false, status: 500, json: async () => ({}) };
      if ((options.method ?? "GET") === "GET") {
        const progress = sharedStore.progress;
        const done = sharedStore.done;
        return { ok: true, json: async () => ({ ok: true, found: Boolean(progress || done), completed: done, progress }) };
      }
      const body = JSON.parse(String(options.body ?? "{}"));
      sharedStore.progress = { lessonId: body.lessonId, wordIndex: body.wordIndex, marks: body.marks, score: body.score, total: body.total, updatedAt: "2026-11-29T07:00:00.000Z" };
      return { ok: true, json: async () => ({ ok: true, progress: sharedStore.progress }) };
    }
    if (u.pathname === "/quiz-done") {
      if (quizDown) return { ok: false, status: 500, json: async () => ({}) };
      const body = JSON.parse(String(options.body ?? "{}"));
      sharedStore.done = { lessonId: body.lessonId, score: body.score, total: body.total, at: "2026-11-29T07:00:00.000Z" };
      sharedStore.progress = null;
      return { ok: true, json: async () => ({ ok: true, done: sharedStore.done }) };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
  fn.calls = calls;
  fn.shared = sharedStore;
  return fn;
}

// Fake plain fetch: the recording download (5000 opaque bytes — no
// mvhd, so validation accepts on size alone) and the Shafawy POST.
function makeFetch({ recordingBytes = new Uint8Array(5000), shafawyReply = { ok: true, row: 3, total: 7 } } = {}) {
  const calls = [];
  const fn = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    const u = String(url);
    if (u.includes("script.google.com")) {
      return { ok: true, json: async () => shafawyReply };
    }
    return { ok: true, headers: { get: () => "audio/mp4" }, arrayBuffer: async () => recordingBytes.buffer.slice(0) };
  };
  fn.calls = calls;
  return fn;
}

function makeParity(deps = {}) {
  const binding = deps.bindingFetch ?? makeBindingFetch(deps);
  const fetchFn = deps.fetchFn ?? makeFetch(deps);
  return createMessengerParity({
    adminPsids: [ADMIN_PSID],
    getcodeRegistryBaseUrl: "https://telegram.test",
    getcodeRegistrySecret: "test-registry-secret",
    registryFetchImpl: binding,
    fetchImpl: fetchFn,
    getUserRecord: async () => ({
      record: { name: "لمياء", parity: { getcodePhone: "201207829388", getcodeScreenshotName: "لمياء", getcodeScreenshotCode: "" } },
      history: [],
    }),
    ...deps.overrides,
    // The two fetches are set above; overrides must not clobber them.
    registryFetchImpl: binding,
    fetchImpl: fetchFn,
  });
}

function planTexts(plan) {
  return (plan?.texts ?? []).map((t) => t.text).join("\n");
}

function lastQuickReplies(plan) {
  const last = (plan?.texts ?? []).at(-1);
  return last?.quickReplies ?? [];
}

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

test("parseQuizAnswer folds Arabic-Indic / Persian digits and rejects the rest", () => {
  assert.equal(parseQuizAnswer("١"), 0);
  assert.equal(parseQuizAnswer("2"), 1);
  assert.equal(parseQuizAnswer("٣"), 2);
  assert.equal(parseQuizAnswer(" ٢ "), 1);
  assert.equal(parseQuizAnswer("۱"), 0);
  assert.equal(parseQuizAnswer("4"), null);
  assert.equal(parseQuizAnswer("0"), null);
  assert.equal(parseQuizAnswer("١٢"), null);
  assert.equal(parseQuizAnswer("abc"), null);
  assert.equal(parseQuizAnswer(""), null);
  assert.equal(parseQuizAnswer(null), null);
});

test("quizWordMessages sends ONE voice + the question, in order (no captions, no shuffling)", () => {
  const messages = quizWordMessages(QUIZ_LESSON.words[0]);
  assert.equal(messages.length, 2);
  assert.deepEqual(messages.map((m) => m.kind), ["audioBytes", "text"]);
  assert.equal(messages[0].base64, QUIZ_LESSON.words[0].audio);
  assert.equal(messages[0].contentType, "audio/ogg");
  // The prompt fix (user order 29 Nov): one voice — no "three
  // pronunciations above".
  assert.match(messages[1].text, /Ⲁⲧ/);
  assert.match(messages[1].text, /اسمع الفويس/);
  assert.match(messages[1].text, /١ أو ٢ أو ٣/);
  assert.doesNotMatch(messages[1].text, /التلات نطقات/);
  // A leading text (the resume notice) rides first.
  const resumed = quizWordMessages(QUIZ_LESSON.words[1], "▶️ هنكمل من الكلمة رقم 2.");
  assert.equal(resumed.length, 3);
  assert.equal(resumed[0].text, "▶️ هنكمل من الكلمة رقم 2.");
  assert.equal(resumed[1].base64, QUIZ_LESSON.words[1].audio);
});

test("base64ToBytes round-trips", () => {
  const bytes = base64ToBytes(b64("OggS-test"));
  assert.equal(Buffer.from(bytes).toString(), "OggS-test");
});

test("quizLessonWord finds by wordId, falls back to the index", () => {
  assert.equal(quizLessonWord(QUIZ_LESSON, "w1", 0).word, "Ⲧⲁ");
  assert.equal(quizLessonWord(QUIZ_LESSON, "missing", 1).word, "Ⲧⲁ");
  assert.equal(quizLessonWord(QUIZ_LESSON, "", 0).word, "Ⲁⲧ");
  assert.equal(quizLessonWord(null, "w0", 0), null);
});

test("quizTotalMarks is 2 per word; quizScore tolerates both marks shapes", () => {
  assert.equal(quizTotalMarks(QUIZ_LESSON.words), 4);
  assert.equal(quizTotalMarks([]), 0);
  assert.equal(quizScore([{ answer: 1, record: 1 }, { answer: 0, record: 1 }]), 3);
  assert.equal(quizScore([{ poll: 1, record: 1 }, { poll: 0, record: 1 }]), 3);
  assert.equal(quizScore([]), 0);
});

test("isQuizAudioUrlText accepts voice-note URLs only", () => {
  assert.equal(isQuizAudioUrlText("https://cdn.test/voice.mp4"), true);
  assert.equal(isQuizAudioUrlText("https://cdn.test/voice.m4a?x=1"), true);
  assert.equal(isQuizAudioUrlText("https://cdn.test/voice.ogg"), true);
  assert.equal(isQuizAudioUrlText("https://cdn.test/photo.jpg"), false);
  assert.equal(isQuizAudioUrlText("https://cdn.test/voice"), false);
  assert.equal(isQuizAudioUrlText("hello"), false);
  assert.equal(isQuizAudioUrlText(""), false);
});

// The live voice shape (29 Nov 2026): Botcake forwards the voice as a
// garbled blob, not a bare URL — the audio URL is embedded inside it.
test("extractQuizAudioUrl finds an audio URL embedded in a blob", () => {
  // A whole URL passes through unchanged.
  assert.equal(extractQuizAudioUrl("https://cdn.test/voice.mp4"), "https://cdn.test/voice.mp4");
  // JSON-escaped slashes inside a blob.
  assert.equal(
    extractQuizAudioUrl('{"attachments":[{"type":"audio","payload":{"url":"https:\\/\\/cdn.test\\/voice.mp4?oh=abc&x=1"}}]}'),
    "https://cdn.test/voice.mp4?oh=abc&x=1",
  );
  // URL with a query string, surrounded by other text.
  assert.equal(
    extractQuizAudioUrl("see https://cdn.test/voice.m4a?x=1&y=2 ok"),
    "https://cdn.test/voice.m4a?x=1&y=2",
  );
  // Fragment, and an uppercase extension.
  assert.equal(extractQuizAudioUrl("hear https://cdn.test/v.MP4#t=2 now"), "https://cdn.test/v.MP4#t=2");
  // Several URLs, only one audio — the audio one wins.
  assert.equal(
    extractQuizAudioUrl("https://a.test/photo.jpg and https://b.test/voice.ogg then https://c.test/other.png"),
    "https://b.test/voice.ogg",
  );
  // The first audio URL wins when there are two.
  assert.equal(
    extractQuizAudioUrl("https://a.test/one.mp4 https://b.test/two.m4a"),
    "https://a.test/one.mp4",
  );
  // Non-audio URL → null; plain text → null; a garbled blob with no
  // URL at all → null (the flow edit remains the only path then).
  assert.equal(extractQuizAudioUrl("https://cdn.test/photo.jpg"), null);
  assert.equal(extractQuizAudioUrl("hello world"), null);
  assert.equal(extractQuizAudioUrl("Voice message " + "x".repeat(400)), null);
  assert.equal(extractQuizAudioUrl(""), null);
  assert.equal(extractQuizAudioUrl(null), null);
  // An extension that is only a prefix of a longer word is not audio.
  assert.equal(extractQuizAudioUrl("https://cdn.test/voice.mp4a"), null);
  assert.equal(extractQuizAudioUrl("https://cdn.test/mp4/voice.jpg"), null);
});

test("shared-marks mappers convert poll <-> answer at the edge", () => {
  assert.deepEqual(toSharedMarks([{ answer: 1, record: 0 }, { answer: 0, record: 1 }]), [{ poll: 1, record: 0 }, { poll: 0, record: 1 }]);
  assert.deepEqual(fromSharedMarks([{ poll: 1, record: 0 }, { poll: 0, record: 1 }]), [{ answer: 1, record: 0 }, { answer: 0, record: 1 }]);
  assert.equal(isValidQuizCode("5307205"), true);
  assert.equal(isValidQuizCode("12345"), false);
  assert.equal(isValidQuizCode(""), false);
  assert.equal(isValidQuizCode(null), false);
});

// ---------------------------------------------------------------------------
// Recording validation (metadata only)
// ---------------------------------------------------------------------------

function mvhdBox({ version = 0, timescale = 1000, duration = 5000 } = {}) {
  // Spec layout (box-relative, "mvhd" at 4): version/flags at 8,
  // v0: creation(4) at 12, modification(4) at 16, timescale(4) at 20, duration(4) at 24;
  // v1: creation(8) at 12, modification(8) at 20, timescale(4) at 28, duration(8) at 32.
  // creation/modification carry REAL Mac-epoch timestamps (~3.87e9, 2026)
  // on purpose: the old parser read modification_time as the timescale,
  // so a real 5 s voice computed to ~0 s and was rejected as "short"
  // (live 29 Nov 2026) — zero timestamps hid the bug in tests.
  const size = version === 1 ? 40 : 32;
  const buf = new Uint8Array(size);
  buf.set([0x6d, 0x76, 0x68, 0x64], 4); // "mvhd" at offset 4
  buf[8] = version;
  const view = new DataView(buf.buffer);
  const MAC_EPOCH_2026 = 3870000000;
  if (version === 1) {
    view.setUint32(16, MAC_EPOCH_2026, false); // creation, low half
    view.setUint32(24, MAC_EPOCH_2026, false); // modification, low half
    view.setUint32(28, timescale, false);
    view.setUint32(36, duration, false); // duration low half (hi at 32 is 0)
  } else {
    view.setUint32(12, MAC_EPOCH_2026, false); // creation
    view.setUint32(16, MAC_EPOCH_2026, false); // modification
    view.setUint32(20, timescale, false);
    view.setUint32(24, duration, false);
  }
  // Pad to a plausible file size (≥ 1 KB) so the size gate passes.
  const out = new Uint8Array(5000);
  out.set(buf, 0);
  return out;
}

test("parseMp4Duration reads v0 and v1 mvhd boxes, null on garbage", () => {
  assert.equal(parseMp4Duration(mvhdBox({ version: 0, timescale: 1000, duration: 5000 })), 5);
  assert.equal(parseMp4Duration(mvhdBox({ version: 1, timescale: 1000, duration: 12000 })), 12);
  assert.equal(parseMp4Duration(new Uint8Array(5000)), null);
  assert.equal(parseMp4Duration(new Uint8Array(10)), null);
});

test("validateQuizRecording: size gate, duration gate, fail-open on unparseable", () => {
  assert.deepEqual(validateQuizRecording(new Uint8Array(500)), { ok: false, reason: "short" });
  assert.deepEqual(validateQuizRecording(new Uint8Array(QUIZ_RECORD_MIN_BYTES - 1)), { ok: false, reason: "short" });
  // No mvhd at all: accept on size alone.
  assert.deepEqual(validateQuizRecording(new Uint8Array(5000)), { ok: true, durationSeconds: null });
  // 1 s → short; 70 s → long; 5 s → ok.
  assert.equal(validateQuizRecording(mvhdBox({ duration: 1000 })).ok, false);
  assert.equal(validateQuizRecording(mvhdBox({ duration: 1000 })).reason, "short");
  assert.equal(validateQuizRecording(mvhdBox({ duration: 70000 })).reason, "long");
  assert.deepEqual(validateQuizRecording(mvhdBox({ duration: 5000 })), { ok: true, durationSeconds: 5 });
  assert.equal(validateQuizRecording(new Uint8Array(11 * 1024 * 1024)).reason, "long");
});

// ---------------------------------------------------------------------------
// /quiz-data endpoint client (new single-voice shape)
// ---------------------------------------------------------------------------

test("listQuizLessons + fetchQuizLesson call the endpoint with the Bearer secret and no signal", async () => {
  const binding = makeBindingFetch();
  const opts = { baseUrl: "https://telegram.test", secret: "test-registry-secret", fetchImpl: binding };
  const lessons = await listQuizLessons(opts);
  assert.deepEqual(lessons, [{ lessonId: ORAL_QUIZ_LESSON_ID, lessonTitle: "الدرس الاول", wordCount: 2 }]);
  const lesson = await fetchQuizLesson(ORAL_QUIZ_LESSON_ID, opts);
  assert.equal(lesson.lessonTitle, "الدرس الاول");
  assert.equal(lesson.words.length, 2);
  assert.deepEqual(lesson.words[0], QUIZ_LESSON.words[0]);
  for (const call of binding.calls) {
    assert.match(call.url, /^https:\/\/telegram\.test\/quiz-data/);
    assert.equal(call.options.headers.authorization, "Bearer test-registry-secret");
    assert.equal(call.options.signal, undefined, "no AbortSignal — the binding rejects it");
  }
  // The default base URL is the Telegram Worker's public address.
  assert.equal(QUIZ_DATA_BASE_URL, "https://coptic-dictionary-bot.abr429701.workers.dev");
  assert.equal(QUIZ_DATA_PATH, "/quiz-data");
});

test("listQuizLessonsDetailed reports the failure reason; a hanging fetch times out", async () => {
  const down = makeBindingFetch({ quizDown: true });
  const downOpts = { baseUrl: "https://telegram.test", secret: "s", fetchImpl: down };
  assert.deepEqual(await listQuizLessonsDetailed(downOpts), { lessons: null, error: "HTTP 500" });
  const binding = makeBindingFetch();
  const okOpts = { baseUrl: "https://telegram.test", secret: "s", fetchImpl: binding };
  const ok = await listQuizLessonsDetailed(okOpts);
  assert.equal(ok.error, null);
  assert.equal(ok.lessons[0].lessonId, ORAL_QUIZ_LESSON_ID);
  const hanging = await listQuizLessonsDetailed({
    baseUrl: "https://telegram.test",
    secret: "s",
    fetchImpl: async () => new Promise(() => {}),
    timeoutMs: 10,
  });
  assert.equal(hanging.lessons, null);
  assert.match(hanging.error, /timeout after 10ms/);
});

// ---------------------------------------------------------------------------
// Lesson-open refresh (29 Nov 2026 radical fix): the quiz button must
// appear the moment quiz data exists — a fresh-but-stale cache never
// hides it. Helpers: a DO-backed adminStore pre-seeded with a cached
// /quiz-data list, and a console.error capture (a failed refresh must
// be logged, not silent).
// ---------------------------------------------------------------------------

function makeAdminStore(seed = {}) {
  const map = new Map(Object.entries(seed));
  return {
    get: async (key) => map.get(String(key)) ?? null,
    put: async (key, value) => { map.set(String(key), value); return true; },
    del: async (key) => map.delete(String(key)),
    map,
  };
}

const QUIZ_CACHE_KEY = "oral:quiz-lessons-cache";
const QUIZ_LESSON_ENTRY = { lessonId: ORAL_QUIZ_LESSON_ID, lessonTitle: "الدرس الاول", wordCount: 2 };

function quizListCalls(binding) {
  return binding.calls.filter((c) => c.url.includes("/quiz-data") && !c.url.includes("lesson="));
}

test("lesson open NEVER fetches the quiz list and never shows a quiz button (tap-time check only)", async () => {
  // 29 Nov 2026: the separate quiz entry is gone — tapping الشفوي IS
  // the entry, and the quiz-data check happens at tap time, not at
  // lesson open. Opening a lesson must not touch /quiz-data at all.
  const binding = makeBindingFetch();
  const store = makeAdminStore({ [QUIZ_CACHE_KEY]: { at: Date.now(), lessons: [] } });
  const parity = makeParity({ bindingFetch: binding, overrides: { adminStore: store } });
  const lesson = await parity.handlePick(ADMIN_PSID, `learn|lesson:${ORAL_QUIZ_LESSON_ID}`);
  assert.equal(quizListCalls(binding).length, 0, "no list fetch on lesson open, even with a fresh-but-empty cache");
  assert.equal(lastQuickReplies(lesson).some((r) => r.title === ORAL_QUIZ_BUTTON), false, "no quiz button in the lesson view");
});

test("oral tap with a FRESH-but-EMPTY cache re-fetches inline and the quiz starts", async () => {
  // The tap-time check: a fresh cache that does not list THIS lesson
  // is stale for this decision — the admin may have recorded the word
  // after the cache was written.
  const binding = makeBindingFetch();
  const store = makeAdminStore({ [QUIZ_CACHE_KEY]: { at: Date.now(), lessons: [] } });
  const parity = makeParity({ bindingFetch: binding, overrides: { adminStore: store } });
  await parity.handlePick(ADMIN_PSID, `learn|lesson:${ORAL_QUIZ_LESSON_ID}`);
  assert.equal(quizListCalls(binding).length, 0, "lesson open still fetches nothing");
  const oral = await parity.handlePick(ADMIN_PSID, `learn|item:oral:${ORAL_QUIZ_LESSON_ID}`);
  assert.equal(quizListCalls(binding).length, 1, "fresh fetch inline on the oral tap despite a fresh cache");
  assert.equal(oral.task?.type, "oralquiz-word", "quiz starts the moment data exists");
  assert.deepEqual(store.map.get(QUIZ_CACHE_KEY).lessons, [QUIZ_LESSON_ENTRY], "cache rewritten with the fresh list");
});

test("oral tap with a cache that already lists the lesson does NOT re-fetch the list", async () => {
  const binding = makeBindingFetch();
  const store = makeAdminStore({ [QUIZ_CACHE_KEY]: { at: Date.now(), lessons: [QUIZ_LESSON_ENTRY] } });
  const parity = makeParity({ bindingFetch: binding, overrides: { adminStore: store } });
  await parity.handlePick(ADMIN_PSID, `learn|lesson:${ORAL_QUIZ_LESSON_ID}`);
  const oral = await parity.handlePick(ADMIN_PSID, `learn|item:oral:${ORAL_QUIZ_LESSON_ID}`);
  assert.equal(quizListCalls(binding).length, 0, "no fetch when the cached list already has the lesson");
  assert.equal(oral.task?.type, "oralquiz-word");
});

test("oral tap: failed refresh falls back to the cached list and logs the actual error", async () => {
  const logged = [];
  const origError = console.error;
  console.error = (...args) => { logged.push(args.map((a) => String(a)).join(" ")); };
  try {
    // Stale cache WITHOUT the lesson + down endpoint: the refresh
    // fails, the tap falls back to the cached list (photo + the
    // no-data text — the cache genuinely has no data for it), the
    // failure is logged instead of silent, and the failed refresh
    // does NOT clobber the cache with null.
    const stale = { at: Date.now() - 10 * 60 * 1000, lessons: [{ lessonId: "m_learn_l1_04", lessonTitle: "الدرس الرابع", wordCount: 0 }] };
    const binding = makeBindingFetch({ quizDown: true });
    const store = makeAdminStore({ [QUIZ_CACHE_KEY]: stale });
    const parity = makeParity({ bindingFetch: binding, overrides: { adminStore: store } });
    await parity.handlePick(ADMIN_PSID, `learn|lesson:${ORAL_QUIZ_LESSON_ID}`);
    const oral = await parity.handlePick(ADMIN_PSID, `learn|item:oral:${ORAL_QUIZ_LESSON_ID}`);
    assert.equal(oral.attachments.length, 1, "the photo still goes out");
    assert.equal(oral.task, undefined, "no quiz start");
    assert.match(planTexts(oral), /الاختبار الشفوي غير متاح حاليًا/);
    assert.ok(logged.some((line) => line.includes("quiz list refresh failed") && line.includes("HTTP 500")), `error logged, got: ${JSON.stringify(logged)}`);
    assert.deepEqual(store.map.get(QUIZ_CACHE_KEY), stale, "failed refresh leaves the cache untouched");
    // Empty cache + down endpoint: photo + no-data text, but the
    // failure is still logged (not a silent miss).
    logged.length = 0;
    const binding2 = makeBindingFetch({ quizDown: true });
    const parity2 = makeParity({ bindingFetch: binding2 });
    await parity2.handlePick(ADMIN_PSID, `learn|lesson:${ORAL_QUIZ_LESSON_ID}`);
    const noData = await parity2.handlePick(ADMIN_PSID, `learn|item:oral:${ORAL_QUIZ_LESSON_ID}`);
    assert.equal(noData.task, undefined);
    assert.match(planTexts(noData), /الاختبار الشفوي غير متاح حاليًا/);
    assert.ok(logged.some((line) => line.includes("quiz list refresh failed") && line.includes("HTTP 500")));
    // Stale cache WITH the lesson + down endpoint: the list decision
    // is already answerable from the cache, so no refresh is
    // attempted — but the lesson fetch itself fails, so the tap still
    // answers photo + the no-data text.
    logged.length = 0;
    const binding3 = makeBindingFetch({ quizDown: true });
    const store3 = makeAdminStore({ [QUIZ_CACHE_KEY]: { at: Date.now() - 10 * 60 * 1000, lessons: [QUIZ_LESSON_ENTRY] } });
    const parity3 = makeParity({ bindingFetch: binding3, overrides: { adminStore: store3 } });
    await parity3.handlePick(ADMIN_PSID, `learn|lesson:${ORAL_QUIZ_LESSON_ID}`);
    const cached = await parity3.handlePick(ADMIN_PSID, `learn|item:oral:${ORAL_QUIZ_LESSON_ID}`);
    assert.equal(quizListCalls(binding3).length, 0, "no refresh when the cache already answers the question");
    assert.equal(cached.task, undefined);
    assert.match(planTexts(cached), /الاختبار الشفوي غير متاح حاليًا/);
    assert.equal(logged.length, 0, "nothing failed at the list step, nothing logged");
  } finally {
    console.error = origError;
  }
});

test("endpoint client returns null on no-lesson, on a down endpoint, on no secret, on a throw", async () => {
  const down = makeBindingFetch({ quizDown: true });
  const opts = { baseUrl: "https://telegram.test", secret: "s", fetchImpl: down };
  assert.equal(await listQuizLessons(opts), null);
  assert.equal(await fetchQuizLesson(ORAL_QUIZ_LESSON_ID, opts), null);
  const binding = makeBindingFetch();
  const okOpts = { baseUrl: "https://telegram.test", secret: "s", fetchImpl: binding };
  assert.equal(await fetchQuizLesson("m_learn_l1_04", okOpts), null);
  assert.equal(await listQuizLessons({ baseUrl: "https://telegram.test", secret: "", fetchImpl: binding }), null);
  assert.equal(await fetchQuizLesson(ORAL_QUIZ_LESSON_ID, { baseUrl: "https://telegram.test", secret: "s", fetchImpl: async () => { throw new Error("boom"); } }), null);
  // An old-shape word ({files:[...]}) is obsolete and is dropped; a
  // lesson with only old-shape words has no quiz data.
  const old = makeBindingFetch({ quizLesson: { ...QUIZ_LESSON, words: [{ word: "Ⲁⲧ", wordId: "w0", files: [b64("x"), b64("y"), b64("z")] }] } });
  assert.equal(await fetchQuizLesson(ORAL_QUIZ_LESSON_ID, { baseUrl: "https://telegram.test", secret: "s", fetchImpl: old }), null);
  // A word with no audio, or a correctSlot outside 0..2, is dropped.
  const thin = makeBindingFetch({ quizLesson: { ...QUIZ_LESSON, words: [{ word: "Ⲁⲧ", wordId: "w0", audio: "", correctSlot: 1 }] } });
  assert.equal(await fetchQuizLesson(ORAL_QUIZ_LESSON_ID, { baseUrl: "https://telegram.test", secret: "s", fetchImpl: thin }), null);
});

// ---------------------------------------------------------------------------
// Shared cross-bot state client (/quiz-progress + /quiz-done)
// ---------------------------------------------------------------------------

test("shared state client: read, save progress, save done — Bearer, no signal, poll/record marks", async () => {
  const binding = makeBindingFetch();
  const opts = { baseUrl: "https://telegram.test", secret: "test-registry-secret", fetchImpl: binding };
  // Empty at first.
  assert.deepEqual(await getSharedQuizState(opts, "5307205", ORAL_QUIZ_LESSON_ID), { done: null, progress: null });
  // Save progress after word 0: marks cross as poll/record.
  const saved = await saveSharedQuizProgress(opts, "5307205", ORAL_QUIZ_LESSON_ID, { wordIndex: 1, marks: [{ answer: 1, record: 1 }], score: 2, total: 4 });
  assert.equal(saved.wordIndex, 1);
  assert.deepEqual(saved.marks, [{ poll: 1, record: 1 }]);
  const progressCall = binding.calls.find((c) => c.url.includes("/quiz-progress") && c.options.method === "POST");
  assert.ok(progressCall, "progress was POSTed");
  assert.equal(progressCall.options.headers.authorization, "Bearer test-registry-secret");
  assert.equal(progressCall.options.signal, undefined);
  assert.deepEqual(JSON.parse(progressCall.options.body), { code: "5307205", lessonId: ORAL_QUIZ_LESSON_ID, wordIndex: 1, marks: [{ poll: 1, record: 1 }], score: 2, total: 4 });
  // Read back: marks come back as local answer/record.
  const read = await getSharedQuizState(opts, "5307205", ORAL_QUIZ_LESSON_ID);
  assert.equal(read.progress.wordIndex, 1);
  assert.deepEqual(read.progress.marks, [{ answer: 1, record: 1 }]);
  assert.equal(read.done, null);
  // Done: the progress record is cleared by the endpoint.
  const done = await saveSharedQuizDone(opts, "5307205", ORAL_QUIZ_LESSON_ID, { score: 4, total: 4 });
  assert.equal(done.score, 4);
  const doneCall = binding.calls.find((c) => c.url.includes("/quiz-done"));
  assert.deepEqual(JSON.parse(doneCall.options.body), { code: "5307205", lessonId: ORAL_QUIZ_LESSON_ID, score: 4, total: 4 });
  const after = await getSharedQuizState(opts, "5307205", ORAL_QUIZ_LESSON_ID);
  assert.equal(after.done.score, 4);
  assert.equal(after.progress, null);
  // Invalid code never calls the endpoint.
  const before = binding.calls.length;
  assert.equal(await saveSharedQuizProgress(opts, "123", ORAL_QUIZ_LESSON_ID, { wordIndex: 1, marks: [], score: 0, total: 4 }), null);
  assert.equal(await saveSharedQuizDone(opts, "", ORAL_QUIZ_LESSON_ID, { score: 0, total: 4 }), null);
  assert.deepEqual(await getSharedQuizState(opts, "abc", ORAL_QUIZ_LESSON_ID), { done: null, progress: null });
  assert.equal(binding.calls.length, before);
});

// ---------------------------------------------------------------------------
// Placement: quiz button ONLY inside the lesson view
// ---------------------------------------------------------------------------

test("level menu and lesson view never show a separate quiz button (admin or not)", async () => {
  const parity = makeParity();
  // Level menu: no oralquiz item, no "اختبار شفوي" text — even for the
  // admin, even when the lesson has quiz data (user order 29 Nov).
  const adminItems = levelMenuItems("m_learn_l1", undefined, { admin: true, quizLessonIds: new Set([ORAL_QUIZ_LESSON_ID]) });
  assert.equal(adminItems.some((i) => i.type === "oralquiz"), false);
  assert.doesNotMatch(levelMenuText("m_learn_l1", undefined, { admin: true, quizLessonIds: new Set([ORAL_QUIZ_LESSON_ID]) }), /اختبار شفوي/);
  const menu = await parity.handleText(ADMIN_PSID, "/learn");
  assert.ok(menu, "level picker");
  const level1 = await parity.handleText(ADMIN_PSID, "1");
  assert.doesNotMatch(planTexts(level1), /اختبار شفوي/);
  // Lesson view: no quiz quick reply for anyone now — tapping
  // "🗣 الشفوي" IS the quiz entry (see the oral-tap tests in
  // test/messenger-parity.test.js).
  const lesson = await parity.handlePick(ADMIN_PSID, `learn|lesson:${ORAL_QUIZ_LESSON_ID}`);
  assert.equal(lastQuickReplies(lesson).some((r) => r.title === ORAL_QUIZ_BUTTON), false);
  const userLesson = await parity.handlePick(USER_PSID, `learn|lesson:${ORAL_QUIZ_LESSON_ID}`);
  assert.equal(lastQuickReplies(userLesson).some((r) => r.title === ORAL_QUIZ_BUTTON), false);
  const noData = await parity.handlePick(ADMIN_PSID, "learn|lesson:m_learn_l1_04");
  assert.equal(lastQuickReplies(noData).some((r) => r.title === ORAL_QUIZ_BUTTON), false);
});

test("full quiz flow: start → correct answer → record → next word (per-word grade + shared progress) → finish + done", async () => {
  const binding = makeBindingFetch({ registryEntry: { found: true, name: "لمياء", code: "5307205" } });
  const parity = makeParity({ bindingFetch: binding });
  const start = await parity.handleText(ADMIN_PSID, "/oralquiz");
  assert.ok(start.task, "the word turn rides a task");
  assert.equal(start.task.type, "oralquiz-word");
  assert.deepEqual(start.texts, [], "the envelope carries no voices");
  // One voice (word 0) + the fixed prompt — no captions, no shuffle.
  assert.equal(start.task.messages.length, 2);
  assert.equal(start.task.messages[0].base64, QUIZ_LESSON.words[0].audio);
  assert.match(start.task.messages[1].text, /اسمع الفويس/);
  // The lesson is fetched ONCE: the start is the only /quiz-data?lesson
  // call in the whole run (the next word reuses the state audio).
  assert.equal(binding.calls.filter((c) => c.url.includes("/quiz-data?lesson=")).length, 1);
  // A non-number while awaiting an answer re-asks (the wait stays open).
  const reask = await parity.handleText(ADMIN_PSID, "hello");
  assert.match(planTexts(reask), /ابعت رقم ١ أو ٢ أو ٣/);
  assert.equal(reask.task, undefined);
  // Word 0's correct slot is 1 (answer "٢"): feedback + record prompt.
  const feedback = await parity.handleText(ADMIN_PSID, "٢");
  assert.match(planTexts(feedback), /✅ صح/);
  assert.match(planTexts(feedback), /انطق كلمة Ⲁⲧ وسجّلها هنا/);
  // The recording advances to word 1 — and the solved word posts the
  // RUNNING score to the Sheet (task.grade) AND the shared progress
  // (POST /quiz-progress, wordIndex 1).
  const next = await parity.handleAudio(ADMIN_PSID, { type: "audio", payload: { url: "https://cdn.test/voice1.mp4" } });
  assert.equal(next.task?.type, "oralquiz-word");
  assert.equal(next.task.messages[0].base64, QUIZ_LESSON.words[1].audio, "next word's voice comes from the state, no re-fetch");
  assert.equal(binding.calls.filter((c) => c.url.includes("/quiz-data?lesson=")).length, 1, "still one lesson fetch");
  assert.ok(next.task.grade, "per-word grade rides the next word's task");
  assert.equal(next.task.grade.score, 2, "running score after word 0");
  assert.equal(next.task.grade.total, 4);
  assert.equal(next.task.grade.platform, "مسنجر");
  assert.equal(next.task.grade.code, "5307205");
  const progressCall = binding.calls.find((c) => c.url.includes("/quiz-progress") && c.options.method === "POST");
  assert.ok(progressCall, "shared progress POSTed after the solved word");
  assert.deepEqual(JSON.parse(progressCall.options.body), { code: "5307205", lessonId: ORAL_QUIZ_LESSON_ID, wordIndex: 1, marks: [{ poll: 1, record: 1 }], score: 2, total: 4 });
  // Word 1's correct slot is 0 (answer "١"): a wrong "٢" names the
  // correct number, then the record prompt.
  const wrongFeedback = await parity.handleText(ADMIN_PSID, "٢");
  assert.match(planTexts(wrongFeedback), /❌ غلط/);
  assert.match(planTexts(wrongFeedback), /النطق الصح هو رقم 1/);
  // The last recording finishes the quiz: final score + grade task,
  // and the shared completion (POST /quiz-done).
  const finish = await parity.handleAudio(ADMIN_PSID, { type: "audio", payload: { url: "https://cdn.test/voice2.mp4" } });
  assert.match(planTexts(finish), /جبت 3 من 4 درجة/);
  assert.match(planTexts(finish), /الدرس الاول/);
  assert.equal(finish.task?.type, "oralquiz-grade");
  assert.equal(finish.task.grade.lesson, "الدرس الاول");
  assert.equal(finish.task.grade.score, 3);
  assert.equal(finish.task.grade.total, 4);
  assert.equal(finish.task.grade.platform, "مسنجر");
  assert.equal(finish.task.grade.name, "لمياء", "registry name wins");
  assert.equal(finish.task.grade.code, "5307205", "registry code wins");
  const doneCall = binding.calls.find((c) => c.url.includes("/quiz-done"));
  assert.ok(doneCall, "shared done POSTed at quiz end");
  assert.deepEqual(JSON.parse(doneCall.options.body), { code: "5307205", lessonId: ORAL_QUIZ_LESSON_ID, score: 3, total: 4 });
  // One-attempt gate (admin exempt — Telegram/WhatsApp parity): the
  // admin restarts fresh after finishing, so he can re-test the full
  // lesson; a non-admin would be blocked here instead (live 30 Nov
  // 2026: Messenger blocked the admin after L1_03 while the other
  // bots let him retake — the per-platform gate had no admin check).
  const again = await parity.handleText(ADMIN_PSID, "/oralquiz");
  assert.equal(again.task?.type, "oralquiz-word", "admin restarts fresh after finishing");
  assert.equal(again.task.messages[0].base64, QUIZ_LESSON.words[0].audio, "restart at word 0");
});

test("shared progress resumes mid-quiz (cross-bot): start at word 2 with the saved marks", async () => {
  const shared = { progress: { lessonId: ORAL_QUIZ_LESSON_ID, wordIndex: 1, marks: [{ poll: 1, record: 1 }], score: 2, total: 4, updatedAt: "2026-11-29T06:00:00.000Z" }, done: null };
  const binding = makeBindingFetch({ registryEntry: { found: true, name: "لمياء", code: "5307205" }, shared });
  const parity = makeParity({ bindingFetch: binding });
  const start = await parity.handleText(ADMIN_PSID, "/oralquiz");
  assert.equal(start.task?.type, "oralquiz-word");
  // The resume notice rides first in the task, before the voice.
  assert.equal(start.task.messages.length, 3);
  assert.match(start.task.messages[0].text, /▶️ هنكمل اختبار الشفوي لدرس «الدرس الاول» من الكلمة رقم 2/);
  assert.equal(start.task.messages[1].base64, QUIZ_LESSON.words[1].audio, "resumed at word 2");
  // Word 1 correct ("١") + recording → 4/4 (word 0's saved marks count).
  await parity.handleText(ADMIN_PSID, "١");
  const finish = await parity.handleAudio(ADMIN_PSID, { type: "audio", payload: { url: "https://cdn.test/voice.mp4" } });
  assert.match(planTexts(finish), /جبت 4 من 4 درجة/);
  assert.equal(finish.quizFinished, true, "the final score text rides the Botcake direct send (live 29 Nov 2026: the grade landed in the Sheet but the student saw nothing)");
});

test("shared completion does NOT block the admin (admin exempt from the shared gate only)", async () => {
  const shared = { progress: null, done: { lessonId: ORAL_QUIZ_LESSON_ID, score: 4, total: 4, at: "2026-11-29T06:00:00.000Z" } };
  const binding = makeBindingFetch({ registryEntry: { found: true, name: "لمياء", code: "5307205" }, shared });
  const parity = makeParity({ bindingFetch: binding });
  const start = await parity.handleText(ADMIN_PSID, "/oralquiz");
  assert.equal(start.task?.type, "oralquiz-word", "admin starts fresh despite the shared completion");
  assert.equal(start.task.messages[0].base64, QUIZ_LESSON.words[0].audio);
});

test("a recording that fails validation is rejected and the wait stays open", async () => {
  const shortFetch = makeFetch({ recordingBytes: new Uint8Array(500) });
  const parity = makeParity({ fetchFn: shortFetch });
  await parity.handleText(ADMIN_PSID, "/oralquiz");
  const start = await parity.handleText(ADMIN_PSID, "٢"); // correct for word 0 — either way the record prompt follows
  assert.match(planTexts(start), /انطق كلمة/);
  assert.equal(start.quizAnswer, true, "the answer feedback rides the Botcake direct send (live 29 Nov 2026: typing the number looked dead while the button tap worked)");
  const rejected = await parity.handleAudio(ADMIN_PSID, { type: "audio", payload: { url: "https://cdn.test/short.mp4" } });
  assert.match(planTexts(rejected), /التسجيل قصير جدًا/);
  assert.equal(rejected.task, undefined, "no advance on a rejected recording");
  // A valid recording after the rejection advances.
  const parity2 = makeParity();
  await parity2.handleText(ADMIN_PSID, "/oralquiz");
  await parity2.handleText(ADMIN_PSID, "٢");
  const advanced = await parity2.handleAudio(ADMIN_PSID, { type: "audio", payload: { url: "https://cdn.test/ok.mp4" } });
  assert.equal(advanced.task?.type, "oralquiz-word");
});

test("a voice while the quiz awaits an ANSWER is not a recording", async () => {
  const parity = makeParity();
  await parity.handleText(ADMIN_PSID, "/oralquiz");
  const plan = await parity.handleAudio(ADMIN_PSID, { type: "audio", payload: { url: "https://cdn.test/early.mp4" } });
  assert.match(planTexts(plan), /جاوب على السؤال الأول/);
  assert.equal(plan.task, undefined);
});

test("oral tap plan carries oralPhotoFirst: the paper photo goes before the quiz voice", async () => {
  // 29 Nov 2026, user order: the photo FIRST, then the quiz voice.
  // The /botcake handler sends the photo directly before the task
  // runs when this flag is set; without it the task voice went out
  // first and the photo rode the envelope (~17s later). EVERY oral
  // path carries it (the caption rides the direct send too), because
  // the envelope drops the photo + caption on the no-task paths as
  // well — live 29 Nov 2026, typing "1" for الشفوي on an
  // already-finished lesson showed nothing at all.
  const parity = makeParity();
  const plan = await parity.handlePick(ADMIN_PSID, "learn|item:oral:m_learn_l1_03");
  assert.equal(plan.oralPhotoFirst, true, "the admin oral-tap plan is flagged photo-first");
  assert.equal(plan.task?.type, "oralquiz-word", "the quiz still starts in the same turn");
  assert.ok(plan.attachments.some((a) => a.type === "image"), "the paper photo rides the plan");
  // The student path starts the quiz too (open to all, 30 Nov 2026) —
  // its photo + caption ride the direct send, not the envelope.
  const parity2 = makeParity();
  const nonAdmin = await parity2.handlePick(USER_PSID, "learn|item:oral:m_learn_l1_03");
  assert.equal(nonAdmin.oralPhotoFirst, true, "student path is flagged too");
  assert.equal(nonAdmin.task?.type, "oralquiz-word", "the quiz starts for students too");
});

test("a bare audio URL while a recording is awaited is downloaded like an attachment (Botcake shape)", async () => {
  const parity = makeParity();
  await parity.handleText(ADMIN_PSID, "/oralquiz");
  await parity.handleText(ADMIN_PSID, "٢");
  const plan = await parity.handleText(ADMIN_PSID, "https://cdn.test/voice.mp4");
  assert.equal(plan.task?.type, "oralquiz-word", "the URL recording advanced to the next word");
});

test("non-admin /oralquiz starts the quiz; a student quiz wait answers like the admin (open to all, 30 Nov 2026)", async () => {
  const parity = makeParity();
  const start = await parity.handleText(USER_PSID, "/oralquiz");
  assert.equal(start?.task?.type, "oralquiz-word", "the quiz starts for students too");
  // A student holding quiz state (seeded via loadState/saveState —
  // the parity slice, not the adminStore): a non-number during the
  // answer wait gets the re-ask, and the wait stays open.
  const states = new Map();
  states.set(USER_PSID, { oralQuiz: { lessonId: ORAL_QUIZ_LESSON_ID, lessonTitle: "الدرس الاول", words: [{ word: "Ⲁⲧ", wordId: "w0", audio: b64("x"), correctSlot: 1 }], wordIndex: 0, correctSlot: 1, awaiting: "answer", marks: [] } });
  const seeded = createMessengerParity({
    adminPsids: [ADMIN_PSID],
    getcodeRegistryBaseUrl: "https://telegram.test",
    getcodeRegistrySecret: "test-registry-secret",
    registryFetchImpl: makeBindingFetch(),
    fetchImpl: makeFetch(),
    loadState: async (psid) => ({ ...(states.get(String(psid)) ?? {}) }),
    saveState: async (psid, next) => { states.set(String(psid), { ...next }); },
  });
  const plan = await seeded.handleText(USER_PSID, "ⲁⲑⲙⲟϣⲓ");
  assert.match(planTexts(plan), /ابعت رقم ١ أو ٢ أو ٣/, "the re-ask, not a search");
  assert.equal(states.get(USER_PSID).oralQuiz?.awaiting, "answer", "the wait stays open");
  const audioHint = await seeded.handleAudio(USER_PSID, { type: "audio", payload: { url: "https://cdn.test/x.mp4" } });
  assert.match(planTexts(audioHint), /جاوب على السؤال الأول/);
});

test("/cancel clears the quiz wait with the quiz cancel text", async () => {
  const parity = makeParity();
  await parity.handleText(ADMIN_PSID, "/oralquiz");
  const cancelled = await parity.handleText(ADMIN_PSID, "/cancel");
  assert.match(planTexts(cancelled), /تم إلغاء اختبار الشفوي/);
  // A number afterwards is no longer a quiz answer.
  const after = await parity.handleText(ADMIN_PSID, "١");
  assert.equal(after, null);
});

test("/oralquiz says the quiz is unavailable when the endpoint is down", async () => {
  const parity = makeParity({ bindingFetch: makeBindingFetch({ quizDown: true }) });
  const plan = await parity.handleText(ADMIN_PSID, "/oralquiz");
  assert.match(planTexts(plan), /الاختبار الشفوي غير متاح حاليًا/);
  assert.equal(plan.task, undefined);
});

test("stale lesson-view quiz tap (learn|oralquiz) points at الشفوي, never starts the quiz", async () => {
  const parity = makeParity();
  const plan = await parity.handlePick(ADMIN_PSID, `learn|oralquiz:${ORAL_QUIZ_LESSON_ID}`);
  assert.equal(plan.task, undefined, "no quiz starts from the stale route");
  assert.match(planTexts(plan), /اختار «🗣 الشفوي» من عرض الدرس لبدء اختبار الشفوي\./);
  const pointer = await parity.handlePick(USER_PSID, `learn|oralquiz:${ORAL_QUIZ_LESSON_ID}`);
  assert.match(planTexts(pointer), /اختار «🗣 الشفوي» من عرض الدرس لبدء اختبار الشفوي\./, "students get the pointer too (open to all, 30 Nov 2026)");
});

// ---------------------------------------------------------------------------
// Task executor (src/messenger-core.js)
// ---------------------------------------------------------------------------

const FAKE_ENV = {
  MESSENGER_PAGE_TOKEN: "page-token",
  SHAFAWY_SHEET_URL: "https://script.google.com/macros/s/test/exec",
  SHAFAWY_SHEET_SECRET: "shafawy-secret",
};

test("executeMessengerTask oralquiz-word uploads the ONE voice as bytes + sends the question", async () => {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    return { ok: true, json: async () => ({ recipient_id: ADMIN_PSID, message_id: "mid-1" }) };
  };
  const messages = quizWordMessages(QUIZ_LESSON.words[0]);
  const ok = await executeMessengerTask(FAKE_ENV, { type: "oralquiz-word", to: ADMIN_PSID, messages }, ADMIN_PSID, fetchImpl);
  assert.equal(ok, true);
  assert.equal(calls.length, 2, "1 audio upload + the question");
  const uploads = calls.filter((c) => c.options.body instanceof FormData);
  assert.equal(uploads.length, 1);
  const entries = Object.fromEntries(uploads[0].options.body.entries());
  assert.equal(entries.recipient, JSON.stringify({ id: ADMIN_PSID }));
  const file = entries.filedata;
  assert.equal(file.name, "voice.ogg");
  assert.equal(file.type, "audio/ogg");
  assert.equal(Buffer.from(await file.arrayBuffer()).toString(), "OggS-at-single");
  const texts = calls.filter((c) => typeof c.options.body === "string").map((c) => JSON.parse(c.options.body).message.text);
  assert.deepEqual(texts, [messages[1].text]);
});

test("executeMessengerTask oralquiz-word returns false when a send fails (and keeps going)", async () => {
  let n = 0;
  const fetchImpl = async () => {
    n += 1;
    return n === 1 ? { ok: false, status: 500, json: async () => ({ error: { message: "boom" } }) } : { ok: true, json: async () => ({ recipient_id: ADMIN_PSID, message_id: "mid-1" }) };
  };
  const ok = await executeMessengerTask(FAKE_ENV, { type: "oralquiz-word", to: ADMIN_PSID, messages: quizWordMessages(QUIZ_LESSON.words[0]) }, ADMIN_PSID, fetchImpl);
  assert.equal(ok, false);
  assert.equal(n, 2, "every message was still attempted");
});

test("executeMessengerTask oralquiz-word posts task.grade to the Shafawy Sheet (per-word posting)", async () => {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    if (String(url).includes("script.google.com")) return { ok: true, json: async () => ({ ok: true, row: 3 }) };
    return { ok: true, json: async () => ({ recipient_id: ADMIN_PSID, message_id: "mid-1" }) };
  };
  const grade = { name: "لمياء", code: "5307205", lesson: "الدرس الاول", score: 2, total: 4, date: "2026-11-29 06:45", platform: "مسنجر" };
  const ok = await executeMessengerTask(FAKE_ENV, { type: "oralquiz-word", to: ADMIN_PSID, messages: quizWordMessages(QUIZ_LESSON.words[1]), grade }, ADMIN_PSID, fetchImpl);
  assert.equal(ok, true, "the word send decides the return, not the grade post");
  const post = calls.find((c) => c.url.includes("script.google.com"));
  assert.ok(post, "the running grade was POSTed");
  const body = JSON.parse(post.options.body);
  assert.equal(body.secret, "shafawy-secret");
  assert.equal(body.score, 2);
  assert.equal(body.total, 4);
  assert.equal(body.platform, "مسنجر");
  // A Sheet failure never throws and never fails the word turn.
  const failingImpl = async (url, options = {}) => {
    if (String(url).includes("script.google.com")) return { ok: true, json: async () => ({ ok: false, error: "no-column" }) };
    return { ok: true, json: async () => ({ recipient_id: ADMIN_PSID, message_id: "mid-1" }) };
  };
  assert.equal(await executeMessengerTask(FAKE_ENV, { type: "oralquiz-word", to: ADMIN_PSID, messages: quizWordMessages(QUIZ_LESSON.words[1]), grade }, ADMIN_PSID, failingImpl), true);
});

test("executeMessengerTask oralquiz-grade POSTs the grade to the Shafawy Sheet (fire-and-forget)", async () => {
  const fetchFn = makeFetch();
  const grade = { name: "لمياء", code: "5307205", lesson: "الدرس الاول", score: 3, total: 4, date: "2026-11-29 06:45", platform: "مسنجر" };
  const ok = await executeMessengerTask(FAKE_ENV, { type: "oralquiz-grade", grade }, ADMIN_PSID, fetchFn);
  assert.equal(ok, true);
  const post = fetchFn.calls.find((c) => c.url.includes("script.google.com"));
  assert.ok(post, "the grade was POSTed");
  const body = JSON.parse(post.options.body);
  assert.equal(body.secret, "shafawy-secret");
  assert.equal(body.name, "لمياء");
  assert.equal(body.code, "5307205");
  assert.equal(body.lesson, "الدرس الاول");
  assert.equal(body.score, 3);
  assert.equal(body.total, 4);
  assert.equal(body.platform, "مسنجر");
  // A Sheet failure never throws and never fails the quiz reply.
  const failing = makeFetch({ shafawyReply: { ok: false, error: "no-column" } });
  const notOk = await executeMessengerTask(FAKE_ENV, { type: "oralquiz-grade", grade }, ADMIN_PSID, failing);
  assert.equal(notOk, false);
  const throwing = async () => { throw new Error("network down"); };
  assert.equal(await executeMessengerTask(FAKE_ENV, { type: "oralquiz-grade", grade }, ADMIN_PSID, throwing), false);
});

