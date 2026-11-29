// Lesson-open direct send (live bug 29 Nov 2026): opening a lesson on
// Messenger sends ONLY the video — the Botcake flow drops the choice
// text (it reads its saved reply fields one run stale), so the student
// never sees the items to pick. Same dropped-reply bug as the word card,
// the name welcome, the get-code reply and /copticname — the fifth face.
// The Worker now sends the choice text directly too and clears the
// envelope text so the flow sends nothing (no double); the video stays
// in the envelope for the flow. A failed send leaves the text in the
// envelope so the flow tries as a fallback. The lesson plan carries its
// own quick replies (item choices + lesson nav), so they ride — never
// the five fixed buttons. ORDER CAVEAT: the direct send runs before the
// envelope returns, so the choice text lands BEFORE the video (the flow
// sends the video ~17s later); deliberately not fixed with a long delay
// (Botcake API timeout risk).
import test from "node:test";
import assert from "node:assert/strict";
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

// Every Send API call fails: the direct text send must fall back to the
// envelope instead of claiming success.
function failingFetch(calls) {
  return async (url, options = {}) => {
    let body = null;
    try { body = JSON.parse(options.body ?? "null"); } catch { body = null; }
    calls.push({ url: String(url), method: options.method ?? "GET", body });
    return new Response(JSON.stringify({ error: { message: "send failed" } }), { status: 500 });
  };
}

async function postBotcake(body, kv, calls, fetchImpl = null) {
  const restoreFetch = globalThis.fetch;
  globalThis.fetch = fetchImpl ?? recordingFetch(calls);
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

// Registered user opens a lesson: the choice text must go out directly
// from the Worker and the envelope text must be cleared (no double),
// while the video stays in the envelope for the flow.
test("lesson open: choice text sent directly, envelope text cleared, video kept", async () => {
  const kv = fakeKv();
  kv.store.set(`user:msgr:${PSID}`, { name: "Tester" });
  const calls = [];
  const { envelope } = await postBotcake({ psid: PSID, payload: "learn|lesson:m_learn_l1_03" }, kv, calls);
  // The flow must have no text to send (no double) but still the video.
  assert.equal(envelope.text, "", "envelope text cleared after direct send");
  assert.equal(envelope.has_text, "no");
  assert.equal(envelope.quick_replies, "", "envelope quick replies cleared");
  assert.ok(envelope.video_url, "video_url stays in the envelope for the flow");
  assert.match(envelope.video_url, /r2\.dev\//u, "the lesson video");
  // The Worker sent the choice text directly, with the lesson's own
  // quick replies — never the five fixed navigation buttons.
  const direct = directTextSends(calls);
  assert.equal(direct.length, 1, "exactly one direct text send for the choice");
  const choice = direct[0].body.message.text;
  assert.match(choice, /🎓 الدرس الاول/u, "choice carries the lesson title");
  assert.match(choice, /اختر:/u, "choice carries the اختر: header");
  assert.match(choice, /^1\. 🗣 الشفوي$/mu, "choice numbers the oral item");
  assert.match(choice, /^2\. 📝 الامتحان الإلكتروني$/mu, "choice numbers the exam item");
  assert.match(choice, /التالي/u, "choice carries the nav hint");
  const replies = direct[0].body.message.quick_replies ?? [];
  assert.ok(replies.some((q) => q.payload === "learn|item:oral:m_learn_l1_03"), "oral item quick reply rides");
  assert.ok(replies.some((q) => q.payload === "learn|item:exam:m_learn_l1_03"), "exam item quick reply rides");
  assert.notDeepEqual(
    replies.map((q) => q.title),
    ["البداية", "تعلّم", "القائمة", "كلمة عشوائية", "تواصل معنا"],
    "lesson replies, not the five fixed buttons",
  );
});

// Failed direct send: the choice text stays in the envelope so the flow
// tries it as a fallback — never silently dropped.
test("lesson open, failed direct send: text stays in the envelope", async () => {
  const kv = fakeKv();
  kv.store.set(`user:msgr:${PSID}`, { name: "Tester" });
  const calls = [];
  const { envelope } = await postBotcake(
    { psid: PSID, payload: "learn|lesson:m_learn_l1_03" },
    kv,
    calls,
    failingFetch(calls),
  );
  assert.match(envelope.text, /اختر:/u, "envelope keeps the choice text on failure");
  assert.match(envelope.text, /^1\. 🗣 الشفوي$/mu, "envelope keeps the numbered items");
  assert.equal(envelope.has_text, "yes", "has_text stays yes for the fallback");
  assert.notEqual(envelope.quick_replies, "", "quick replies stay for the fallback");
  assert.ok(envelope.video_url, "video_url stays in the envelope for the flow");
  const direct = directTextSends(calls);
  assert.equal(direct.length, 1, "exactly one direct text send attempted");
});
