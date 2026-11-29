// Oral quiz (اختبار الشفوي) on Messenger — unit tests for
// src/oral-quiz.js + the E2E flow through createMessengerParity +
// the task executor in src/messenger-core.js. No live network: the
// /quiz-data endpoint is a fake binding fetch, the recording download
// is a fake fetch, the Shafawy Sheet is a fake fetch.
import test from "node:test";
import assert from "node:assert/strict";
import {
  createMessengerParity,
  levelMenuItems,
  levelMenuText,
  isQuizAudioUrlText,
} from "../src/messenger-parity.js";
import {
  ORAL_QUIZ_BUTTON,
  ORAL_QUIZ_LESSON_ID,
  QUIZ_DATA_BASE_URL,
  QUIZ_DATA_PATH,
  listQuizLessons,
  fetchQuizLesson,
  quizLessonWord,
  quizTotalMarks,
  shuffleQuizOrder,
  quizWordMessages,
  base64ToBytes,
  parseQuizAnswer,
  parseMp4Duration,
  validateQuizRecording,
  QUIZ_RECORD_MIN_BYTES,
} from "../src/oral-quiz.js";
import { executeMessengerTask } from "../src/messenger-core.js";

const ADMIN_PSID = "123456789012345";
const USER_PSID = "987654321098765";

const b64 = (s) => Buffer.from(s).toString("base64");

// Two-word lesson (the real L1_03 has 4 — two is enough to exercise
// advance + finish, and keeps the test fast).
const QUIZ_LESSON = {
  lessonId: ORAL_QUIZ_LESSON_ID,
  lessonTitle: "الدرس الاول",
  words: [
    { word: "Ⲁⲧ", wordId: "w0", files: [b64("OggS-at-correct"), b64("OggS-at-wrong1"), b64("OggS-at-wrong2")] },
    { word: "Ⲧⲁ", wordId: "w1", files: [b64("OggS-ta-correct"), b64("OggS-ta-wrong1"), b64("OggS-ta-wrong2")] },
  ],
};

// Fake TELEGRAM_BOT service binding: answers /quiz-data (list + one
// full lesson) and /getcode-registry. Records every call (the quiz
// fetch must carry the Bearer secret and NO AbortSignal — the binding
// rejects it).
function makeBindingFetch({ registryEntry = null, quizLesson = QUIZ_LESSON, quizDown = false } = {}) {
  const calls = [];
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
    return { ok: false, status: 404, json: async () => ({}) };
  };
  fn.calls = calls;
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

// The word task of a plan: 7 messages (3 audioBytes + 3 captions +
// the question). Returns the position (0-2) holding the CORRECT
// variant (files[0]) — the answer the test must send.
function correctPosOf(task, word) {
  const audios = task.messages.filter((m) => m.kind === "audioBytes");
  assert.equal(audios.length, 3);
  const idx = audios.findIndex((m) => m.base64 === word.files[0]);
  assert.notEqual(idx, -1, "the correct variant is one of the 3 voices");
  return idx;
}

function planTexts(plan) {
  return (plan?.texts ?? []).map((t) => t.text).join("\n");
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

test("shuffleQuizOrder is a permutation of [0,1,2] with correctPos pointing at variant 0", () => {
  for (let seed = 0; seed < 20; seed += 1) {
    let s = seed + 1;
    const random = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
    const { order, correctPos } = shuffleQuizOrder(random);
    assert.deepEqual([...order].sort(), [0, 1, 2]);
    assert.equal(order[correctPos], 0);
  }
});

test("quizWordMessages sends 3 voices + 3 number captions + the question, in order", () => {
  const messages = quizWordMessages(QUIZ_LESSON.words[0], [2, 0, 1]);
  assert.equal(messages.length, 7);
  assert.deepEqual(messages.map((m) => m.kind), ["audioBytes", "text", "audioBytes", "text", "audioBytes", "text", "text"]);
  assert.equal(messages[0].base64, QUIZ_LESSON.words[0].files[2]);
  assert.equal(messages[1].text, "١");
  assert.equal(messages[2].base64, QUIZ_LESSON.words[0].files[0]);
  assert.equal(messages[3].text, "٢");
  assert.equal(messages[4].base64, QUIZ_LESSON.words[0].files[1]);
  assert.equal(messages[5].text, "٣");
  assert.match(messages[6].text, /Ⲁⲧ/);
  assert.match(messages[6].text, /١ أو ٢ أو ٣/);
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

test("quizTotalMarks is 2 per word", () => {
  assert.equal(quizTotalMarks(QUIZ_LESSON.words), 4);
  assert.equal(quizTotalMarks([]), 0);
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

// ---------------------------------------------------------------------------
// Recording validation (metadata only)
// ---------------------------------------------------------------------------

function mvhdBox({ version = 0, timescale = 1000, duration = 5000 } = {}) {
  // "....mvhd" + version/flags + creation + modification + timescale + duration.
  const size = version === 1 ? 40 : 32;
  const buf = new Uint8Array(size);
  buf.set([0x6d, 0x76, 0x68, 0x64], 4); // "mvhd" at offset 4
  buf[8] = version;
  const view = new DataView(buf.buffer);
  if (version === 1) {
    view.setUint32(24, timescale, false);
    view.setUint32(32, duration, false);
  } else {
    view.setUint32(16, timescale, false);
    view.setUint32(20, duration, false);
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
// /quiz-data endpoint client
// ---------------------------------------------------------------------------

test("listQuizLessons + fetchQuizLesson call the endpoint with the Bearer secret and no signal", async () => {
  const binding = makeBindingFetch();
  const opts = { baseUrl: "https://telegram.test", secret: "test-registry-secret", fetchImpl: binding };
  const lessons = await listQuizLessons(opts);
  assert.deepEqual(lessons, [{ lessonId: ORAL_QUIZ_LESSON_ID, lessonTitle: "الدرس الاول", wordCount: 2 }]);
  const lesson = await fetchQuizLesson(ORAL_QUIZ_LESSON_ID, opts);
  assert.equal(lesson.lessonTitle, "الدرس الاول");
  assert.equal(lesson.words.length, 2);
  assert.deepEqual(lesson.words[0].files, QUIZ_LESSON.words[0].files);
  for (const call of binding.calls) {
    assert.match(call.url, /^https:\/\/telegram\.test\/quiz-data/);
    assert.equal(call.options.headers.authorization, "Bearer test-registry-secret");
    assert.equal(call.options.signal, undefined, "no AbortSignal — the binding rejects it");
  }
  // The default base URL is the Telegram Worker's public address.
  assert.equal(QUIZ_DATA_BASE_URL, "https://coptic-dictionary-bot.abr429701.workers.dev");
  assert.equal(QUIZ_DATA_PATH, "/quiz-data");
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
  // A word with fewer than 3 variants cannot be quizzed and is dropped.
  const thin = makeBindingFetch({ quizLesson: { ...QUIZ_LESSON, words: [{ word: "Ⲁⲧ", wordId: "w0", files: [b64("x")] }] } });
  assert.equal(await fetchQuizLesson(ORAL_QUIZ_LESSON_ID, { baseUrl: "https://telegram.test", secret: "s", fetchImpl: thin }), null);
});

// ---------------------------------------------------------------------------
// E2E through createMessengerParity
// ---------------------------------------------------------------------------

test("level menu shows the quiz button after its lesson (admin only)", async () => {
  const parity = makeParity();
  const adminItems = levelMenuItems("m_learn_l1", undefined, { admin: true, quizLessonIds: new Set([ORAL_QUIZ_LESSON_ID]) });
  const quizIdx = adminItems.findIndex((i) => i.type === "oralquiz");
  const lessonIdx = adminItems.findIndex((i) => i.type === "lesson" && i.lessonId === ORAL_QUIZ_LESSON_ID);
  assert.ok(quizIdx > 0 && quizIdx === lessonIdx + 1, "quiz button sits right after its lesson");
  assert.equal(adminItems[quizIdx].label, ORAL_QUIZ_BUTTON);
  assert.equal(adminItems[quizIdx].payload, `learn|oralquiz:${ORAL_QUIZ_LESSON_ID}`);
  const userItems = levelMenuItems("m_learn_l1", undefined, { admin: false, quizLessonIds: new Set([ORAL_QUIZ_LESSON_ID]) });
  assert.equal(userItems.some((i) => i.type === "oralquiz"), false);
  const noDataItems = levelMenuItems("m_learn_l1", undefined, { admin: true, quizLessonIds: new Set() });
  assert.equal(noDataItems.some((i) => i.type === "oralquiz"), false);
  // The live menu (fetched list, cached) carries the button in its text.
  const menu = await parity.handleText(ADMIN_PSID, "/learn");
  assert.ok(menu, "level picker");
  const level1 = await parity.handleText(ADMIN_PSID, "1");
  assert.match(planTexts(level1), /🎙 اختبار الشفوي/);
  const userMenu = await parity.handleText(USER_PSID, "/learn");
  assert.ok(userMenu);
  const userLevel1 = await parity.handleText(USER_PSID, "1");
  assert.doesNotMatch(planTexts(userLevel1), /🎙 اختبار الشفوي/);
  // levelMenuText with the same opts is consistent.
  assert.match(levelMenuText("m_learn_l1", undefined, { admin: true, quizLessonIds: new Set([ORAL_QUIZ_LESSON_ID]) }), /🎙 اختبار الشفوي/);
});

test("full quiz flow: start → correct answer → record → next word → finish + grade task", async () => {
  const binding = makeBindingFetch({ registryEntry: { found: true, name: "لمياء", code: "5307205" } });
  const parity = makeParity({ bindingFetch: binding });
  const start = await parity.handleText(ADMIN_PSID, "/oralquiz");
  assert.ok(start.task, "the word turn rides a task");
  assert.equal(start.task.type, "oralquiz-word");
  assert.deepEqual(start.texts, [], "the envelope carries no voices");
  const pos0 = correctPosOf(start.task, QUIZ_LESSON.words[0]);
  // A non-number while awaiting an answer re-asks (the wait stays open).
  const reask = await parity.handleText(ADMIN_PSID, "hello");
  assert.match(planTexts(reask), /ابعت رقم ١ أو ٢ أو ٣/);
  assert.equal(reask.task, undefined);
  // The correct answer: feedback + record prompt, no task.
  const feedback = await parity.handleText(ADMIN_PSID, String(pos0 + 1));
  assert.match(planTexts(feedback), /✅ صح/);
  assert.match(planTexts(feedback), /انطق كلمة Ⲁⲧ وسجّلها هنا/);
  // A voice before the recording is awaited is not the quiz (here the
  // recording IS awaited): the voice advances to the next word.
  const next = await parity.handleAudio(ADMIN_PSID, { type: "audio", payload: { url: "https://cdn.test/voice1.mp4" } });
  assert.equal(next.task?.type, "oralquiz-word");
  const pos1 = correctPosOf(next.task, QUIZ_LESSON.words[1]);
  // A wrong answer: the correct number is named, then the record prompt.
  const wrong = (pos1 + 1) % 3;
  const wrongFeedback = await parity.handleText(ADMIN_PSID, String(wrong + 1));
  assert.match(planTexts(wrongFeedback), /❌ غلط/);
  assert.match(planTexts(wrongFeedback), new RegExp(`النطق الصح هو رقم ${pos1 + 1}`));
  // The last recording finishes the quiz: final score + grade task.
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
  // One-attempt gate: the finished lesson cannot be retaken.
  const again = await parity.handleText(ADMIN_PSID, "/oralquiz");
  assert.match(planTexts(again), /خلصت اختبار الشفوي لدرس «الدرس الاول» قبل كده/);
  assert.match(planTexts(again), /جبت 3 من 4 درجة/);
  assert.equal(again.task, undefined);
});

test("a recording that fails validation is rejected and the wait stays open", async () => {
  const shortFetch = makeFetch({ recordingBytes: new Uint8Array(500) });
  const parity = makeParity({ fetchFn: shortFetch });
  await parity.handleText(ADMIN_PSID, "/oralquiz");
  const start = await parity.handleText(ADMIN_PSID, "1"); // may be right or wrong — either way the record prompt follows
  assert.match(planTexts(start), /انطق كلمة/);
  const rejected = await parity.handleAudio(ADMIN_PSID, { type: "audio", payload: { url: "https://cdn.test/short.mp4" } });
  assert.match(planTexts(rejected), /التسجيل قصير جدًا/);
  assert.equal(rejected.task, undefined, "no advance on a rejected recording");
  // A valid recording after the rejection advances.
  const parity2 = makeParity();
  await parity2.handleText(ADMIN_PSID, "/oralquiz");
  await parity2.handleText(ADMIN_PSID, "1");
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

test("a bare audio URL while a recording is awaited is downloaded like an attachment (Botcake shape)", async () => {
  const parity = makeParity();
  await parity.handleText(ADMIN_PSID, "/oralquiz");
  await parity.handleText(ADMIN_PSID, "1");
  const plan = await parity.handleText(ADMIN_PSID, "https://cdn.test/voice.mp4");
  assert.equal(plan.task?.type, "oralquiz-word", "the URL recording advanced to the next word");
});

test("non-admin /oralquiz gets no reply; a stale non-admin quiz wait is dropped silently", async () => {
  const parity = makeParity();
  const silent = await parity.handleText(USER_PSID, "/oralquiz");
  assert.ok(!silent || (silent.texts ?? []).length === 0, "no reply at all");
  assert.equal(silent?.task, undefined);
  // A non-admin holding quiz state (seeded via loadState/saveState —
  // the parity slice, not the adminStore): the wait is cleared and the
  // turn is handled normally (a search, not silence).
  const states = new Map();
  states.set(USER_PSID, { oralQuiz: { lessonId: ORAL_QUIZ_LESSON_ID, lessonTitle: "الدرس الاول", words: [{ word: "Ⲁⲧ", wordId: "w0" }], wordIndex: 0, order: [0, 1, 2], correctPos: 0, awaiting: "answer", marks: [] } });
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
  assert.equal(plan, null, "the stale wait evaporates and the word falls through to dictionary search");
  assert.equal(states.get(USER_PSID).oralQuiz, undefined);
  const silentAudio = await seeded.handleAudio(USER_PSID, { type: "audio", payload: { url: "https://cdn.test/x.mp4" } });
  assert.ok(!silentAudio || (silentAudio.texts ?? []).length === 0);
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

test("menu quiz tap (learn|oralquiz) starts the quiz", async () => {
  const parity = makeParity();
  const plan = await parity.handlePick(ADMIN_PSID, `learn|oralquiz:${ORAL_QUIZ_LESSON_ID}`);
  assert.equal(plan.task?.type, "oralquiz-word");
  const silent = await parity.handlePick(USER_PSID, `learn|oralquiz:${ORAL_QUIZ_LESSON_ID}`);
  assert.ok(!silent || (silent.texts ?? []).length === 0);
});

// ---------------------------------------------------------------------------
// Task executor (src/messenger-core.js)
// ---------------------------------------------------------------------------

const FAKE_ENV = {
  MESSENGER_PAGE_TOKEN: "page-token",
  SHAFAWY_SHEET_URL: "https://script.google.com/macros/s/test/exec",
  SHAFAWY_SHEET_SECRET: "shafawy-secret",
};

test("executeMessengerTask oralquiz-word uploads the 3 voices as bytes + sends the captions and question", async () => {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    return { ok: true, json: async () => ({ recipient_id: ADMIN_PSID, message_id: "mid-1" }) };
  };
  const messages = quizWordMessages(QUIZ_LESSON.words[0], [0, 1, 2]);
  const ok = await executeMessengerTask(FAKE_ENV, { type: "oralquiz-word", to: ADMIN_PSID, messages }, ADMIN_PSID, fetchImpl);
  assert.equal(ok, true);
  assert.equal(calls.length, 7, "3 audio uploads + 3 captions + the question");
  const uploads = calls.filter((c) => c.options.body instanceof FormData);
  assert.equal(uploads.length, 3);
  for (let i = 0; i < 3; i += 1) {
    const entries = Object.fromEntries(uploads[i].options.body.entries());
    assert.equal(entries.recipient, JSON.stringify({ id: ADMIN_PSID }));
    const file = entries.filedata;
    assert.equal(file.name, "voice.ogg");
    assert.equal(file.type, "audio/ogg");
    assert.equal(Buffer.from(await file.arrayBuffer()).toString(), `OggS-at-${["correct", "wrong1", "wrong2"][i]}`);
  }
  const texts = calls.filter((c) => typeof c.options.body === "string").map((c) => JSON.parse(c.options.body).message.text);
  assert.deepEqual(texts, ["١", "٢", "٣", messages[6].text]);
});

test("executeMessengerTask oralquiz-word returns false when a send fails (and keeps going)", async () => {
  let n = 0;
  const fetchImpl = async () => {
    n += 1;
    return n === 2 ? { ok: false, status: 500, json: async () => ({ error: { message: "boom" } }) } : { ok: true, json: async () => ({ recipient_id: ADMIN_PSID, message_id: "mid-1" }) };
  };
  const ok = await executeMessengerTask(FAKE_ENV, { type: "oralquiz-word", to: ADMIN_PSID, messages: quizWordMessages(QUIZ_LESSON.words[0], [0, 1, 2]) }, ADMIN_PSID, fetchImpl);
  assert.equal(ok, false);
  assert.equal(n, 7, "every message was still attempted");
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
