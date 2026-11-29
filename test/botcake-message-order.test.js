// Message order on the Botcake path (live bugs 29 Nov 2026):
// 1. Lesson open: the choice text arrived BEFORE the lesson video
//    (the flagged direct-send text ran before the awaited video
//    block), and the L2 summary photo landed last (flow, delayed).
//    Now the media go first, in manifest order — video, then summary
//    — then the choice text.
// 2. Oral tap (🗣 الشفوي): the quiz voice arrived BEFORE the
//    oral-paper photo (the plan task executes first; the photo rode
//    the envelope and the flow sent it ~17s later). Now the photo
//    goes first, then the voice.
// Handler-level tests: drive the real /botcake handler and assert
// the Send API call order in the recorded fetch calls.
import test from "node:test";
import assert from "node:assert/strict";
import worker, { UserStore } from "../src/index.js";
import { MESSENGER_SEND_URL } from "../src/messenger.js";

const BOTCAKE_SECRET = "test-botcake-secret";
const PAGE_TOKEN = "test-page-token";
const PSID = "555000111333";
const REGISTRY_SECRET = "test-registry-secret";

const b64 = (s) => Buffer.from(s).toString("base64");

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

// Fetch mock: quiz-data list + one full lesson, getcode-registry
// (not found), everything else the Send API OK. Every call recorded
// so the tests can prove the SEND order, not just the plan shape.
function orderFetch(calls) {
  return async (url, options = {}) => {
    let body = null;
    try { body = JSON.parse(options.body ?? "null"); } catch { body = null; }
    calls.push({ url: String(url), method: options.method ?? "GET", body });
    const u = String(url);
    if (u.includes("/quiz-data")) {
      if (u.includes("lesson=m_learn_l1_03")) {
        return Response.json({ ok: true, lesson: { lessonId: "m_learn_l1_03", lessonTitle: "الدرس الاول", words: [{ word: "Ⲁⲧ", wordId: "w0", audio: b64("OggS-at-single"), correctSlot: 1 }] } });
      }
      return Response.json({ ok: true, lessons: [{ lessonId: "m_learn_l1_03", lessonTitle: "الدرس الاول", wordCount: 1 }] });
    }
    if (u.includes("/getcode-registry")) {
      return Response.json({ found: false });
    }
    return Response.json({ recipient_id: PSID, message_id: "mid.test-1" });
  };
}

async function postBotcake(body, kv, calls) {
  const restoreFetch = globalThis.fetch;
  globalThis.fetch = orderFetch(calls);
  const tasks = [];
  const ctx = { waitUntil: (p) => { tasks.push(p); return p; } };
  try {
    const response = await worker.fetch(new Request("https://bot.test/botcake", {
      method: "POST",
      headers: { "content-type": "application/json", "x-botcake-secret": BOTCAKE_SECRET },
      body: JSON.stringify(body),
    }), { BOTCAKE_SECRET, MESSENGER_PAGE_TOKEN: PAGE_TOKEN, USERS: kv, MESSENGER_ADMIN_PSID: PSID, RECORDED_AUDIO_BASE_URL: "https://example.r2.dev", GETCODE_REGISTRY_SECRET: REGISTRY_SECRET }, ctx);
    assert.equal(response.status, 200);
    const envelope = await response.json();
    await Promise.allSettled(tasks);
    return { envelope, tasks };
  } finally {
    globalThis.fetch = restoreFetch;
  }
}

// A returning user (not first-ever): the flagged direct-send branch
// only runs for them, so the order tests seed a record.
function seedReturningUser(kv) {
  kv.store.set(`user:msgr:${PSID}`, { name: "Tester" });
}

function seedQuizLessonsCache(kv) {
  kv.store.set("oral:quiz-lessons-cache", { at: Date.now(), lessons: [{ lessonId: "m_learn_l1_03", lessonTitle: "الدرس الاول", wordCount: 1 }] });
}

const sendIndex = (calls, pred) => calls.findIndex(pred);
const isVideoSend = (c) => c.body?.message?.attachment?.type === "video";
const isImageSend = (c) => c.body?.message?.attachment?.type === "image";
const isChoiceText = (c) => typeof c.body?.message?.text === "string" && c.body.message.text.includes("اختر:");
// The quiz voice goes out as a FormData upload to the Send API —
// the only null-body POST to that URL (JSON sends parse fine).
const isAudioUpload = (c) => c.url === MESSENGER_SEND_URL && c.body === null;

test("lesson open (L1): video send before the choice text, envelope cleared", async () => {
  const kv = fakeKv();
  seedReturningUser(kv);
  const calls = [];
  const { envelope } = await postBotcake({ psid: PSID, payload: "learn|lesson:m_learn_l1_03" }, kv, calls);
  const loadingIdx = sendIndex(calls, (c) => typeof c.body?.message?.text === "string" && c.body.message.text.includes("جارٍ تحميل الفيديو"));
  const videoIdx = sendIndex(calls, isVideoSend);
  const textIdx = sendIndex(calls, isChoiceText);
  assert.ok(loadingIdx >= 0, "the loading line was sent directly");
  assert.ok(videoIdx >= 0, "the lesson video was sent directly");
  assert.ok(textIdx >= 0, "the choice text was sent directly");
  assert.ok(loadingIdx < videoIdx, "loading line before the video (the video takes ~15s)");
  assert.ok(videoIdx < textIdx, "video before choice text");
  assert.equal(envelope.video_url, "", "the video left the envelope (no double send)");
  assert.equal(envelope.text, "", "the choice text left the envelope (no double send)");
});

test("lesson open (L2): video, then summary photo, then the choice text", async () => {
  const kv = fakeKv();
  seedReturningUser(kv);
  const calls = [];
  const { envelope } = await postBotcake({ psid: PSID, payload: "learn|lesson:m_learn_l2_06" }, kv, calls);
  const loadingIdx = sendIndex(calls, (c) => typeof c.body?.message?.text === "string" && c.body.message.text.includes("جارٍ تحميل الفيديو"));
  const videoIdx = sendIndex(calls, isVideoSend);
  const imageIdx = sendIndex(calls, isImageSend);
  const textIdx = sendIndex(calls, isChoiceText);
  assert.ok(loadingIdx >= 0, "the loading line was sent directly");
  assert.ok(videoIdx >= 0, "the lesson video was sent directly");
  assert.ok(imageIdx >= 0, "the summary photo was sent directly");
  assert.ok(textIdx >= 0, "the choice text was sent directly");
  assert.ok(loadingIdx < videoIdx, "loading line before the video");
  assert.ok(videoIdx < imageIdx, "video before summary photo");
  assert.ok(imageIdx < textIdx, "summary photo before choice text");
  assert.equal(envelope.video_url, "", "the video left the envelope (no double send)");
  assert.equal(envelope.image_url, "", "the summary photo left the envelope (no double send)");
  assert.equal(envelope.text, "", "the choice text left the envelope (no double send)");
});

test("oral tap: paper photo before the quiz voice, photo out of the envelope", async () => {
  const kv = fakeKv();
  seedReturningUser(kv);
  seedQuizLessonsCache(kv);
  const calls = [];
  const { envelope } = await postBotcake({ psid: PSID, payload: "learn|item:oral:m_learn_l1_03" }, kv, calls);
  const photoIdx = sendIndex(calls, isImageSend);
  const audioIdx = sendIndex(calls, isAudioUpload);
  const captionIdx = sendIndex(calls, (c) => typeof c.body?.message?.text === "string" && c.body.message.text.includes("ورقة الشفوي"));
  assert.ok(photoIdx >= 0, "the oral paper photo was sent directly");
  assert.ok(audioIdx >= 0, "the quiz voice was sent (task)");
  assert.ok(captionIdx >= 0, "the caption text was sent directly too (oralPhotoFirst rides the direct send — live 29 Nov 2026: the envelope dropped it)");
  assert.ok(photoIdx < audioIdx, "photo before quiz voice");
  assert.ok(photoIdx < captionIdx, "photo before caption");
  assert.equal(envelope.image_url, "", "the photo left the envelope (no double send from the flow)");
  assert.equal(envelope.text, "", "the caption left the envelope (no double send from the flow)");
});

// Quiz answer by typed number (live 29 Nov 2026): the button tap
// worked, but typing "1" as the answer showed nothing — the ✅/❌
// feedback + record prompt rode the envelope and the flow dropped it.
// The answer plan (quizAnswer) now rides the direct send too.
test("quiz answer (typed 1): feedback + record prompt sent directly, envelope cleared", async () => {
  const kv = fakeKv();
  seedReturningUser(kv);
  seedQuizLessonsCache(kv);
  const calls = [];
  // Start the quiz (oral tap), then answer with the typed number.
  await postBotcake({ psid: PSID, payload: "learn|item:oral:m_learn_l1_03" }, kv, calls);
  calls.length = 0;
  const { envelope } = await postBotcake({ psid: PSID, text: "1" }, kv, calls);
  const feedbackIdx = sendIndex(calls, (c) => typeof c.body?.message?.text === "string" && c.body.message.text.includes("غلط"));
  assert.ok(feedbackIdx >= 0, "the answer feedback was sent directly (not the envelope)");
  assert.match(calls[feedbackIdx].body.message.text, /انطق كلمة/, "the record prompt rides the same direct text");
  assert.equal(envelope.text, "", "the feedback left the envelope (no double send from the flow)");
});
