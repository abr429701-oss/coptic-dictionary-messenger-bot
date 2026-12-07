// Repro for the live bug reported 8 Dec 2026 ~01:18 EET (screenshot):
// user sends a word with no results ("عماد حنا") -> "لا توجد نتائج حالياً
// لهذه الكلمة.", then sends "كلمة عشوائية" -> the random word card arrives,
// then the SAME "لا توجد نتائج..." line appears again between the card and
// the voice. The user's theory was that /random was treated as a search.
// This test proves the Worker is innocent on the random turn: its envelope
// is cleared (direct-sent card only) and no direct send carries the
// no-result text — so the stray line can only be Botcake's flow echoing
// the previous run's saved reply fields one run stale (Condition #6 reads
// has_text from the previous run). The fix (direct-send + clear for plain
// text plans too) lives in the /botcake handler; see the second test below.
import test from "node:test";
import assert from "node:assert/strict";
import worker, { UserStore } from "../src/index.js";
import { MESSENGER_SEND_URL } from "../src/messenger.js";

const BOTCAKE_SECRET = "test-botcake-secret";
const PAGE_TOKEN = "test-page-token";
const PSID = "555000111444";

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
    return { envelope };
  } finally {
    globalThis.fetch = restoreFetch;
  }
}

function directTextSends(calls) {
  return calls.filter((c) => c.url === MESSENGER_SEND_URL && typeof c.body?.message?.text === "string");
}

// The screenshot sequence: no-result search, then a random-word request.
// The random turn must NOT emit the no-result text anywhere.
test("random after a no-result search: no no-result text from the Worker", async () => {
  const kv = fakeKv();
  kv.store.set(`user:msgr:${PSID}`, { name: "Tester" });
  const calls = [];
  const first = await postBotcake({ psid: PSID, text: "عماد حنا" }, kv, calls);
  // Turn 1 now direct-sends the no-result text and clears the envelope,
  // so Botcake saves empty fields and has nothing stale to echo.
  assert.equal(first.envelope.text, "", "turn 1 envelope cleared after direct send");
  assert.equal(first.envelope.has_text, "no");
  const firstDirect = directTextSends(calls);
  assert.equal(firstDirect.length, 1, "turn 1 direct-sends the no-result line once");
  assert.match(firstDirect[0].body.message.text, /لا توجد نتائج حالياً لهذه الكلمة/u);
  calls.length = 0;
  const second = await postBotcake({ psid: PSID, text: "كلمة عشوائية" }, kv, calls);
  assert.equal(second.envelope.text, "", "random turn envelope text cleared after direct send");
  assert.equal(second.envelope.has_text, "no");
  const direct = directTextSends(calls);
  assert.equal(direct.length, 1, "exactly one direct text send for the random card");
  assert.match(direct[0].body.message.text, /الكلمة:/u, "direct send is the word card");
  assert.doesNotMatch(direct[0].body.message.text, /لا توجد نتائج/u, "direct send is NOT a no-result text");
});

// Plain text plans (no-result, /start, /help, lists) ride the envelope
// today, so Botcake saves has_text=yes and the NEXT run's flow can echo
// that text one run stale after a direct-sent word card. After the fix
// every plain text is direct-sent and cleared too, so no run ever leaves
// a stale text behind for the flow to echo.
test("plain no-result text is direct-sent and cleared (stale-echo fix)", async () => {
  const kv = fakeKv();
  kv.store.set(`user:msgr:${PSID}`, { name: "Tester" });
  const calls = [];
  const { envelope } = await postBotcake({ psid: PSID, text: "عماد حنا" }, kv, calls);
  assert.equal(envelope.text, "", "no-result envelope text cleared after direct send");
  assert.equal(envelope.has_text, "no");
  const direct = directTextSends(calls);
  assert.equal(direct.length, 1, "exactly one direct text send for the no-result line");
  assert.match(direct[0].body.message.text, /لا توجد نتائج حالياً لهذه الكلمة/u);
});
