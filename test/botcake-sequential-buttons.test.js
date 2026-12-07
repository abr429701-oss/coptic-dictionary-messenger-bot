// Sequential buttons (7 Dec 2026, user order): after every list the
// options of THAT turn must appear as buttons below it — not just the
// five fixed nav buttons. Menu plans (plan.menuList) and dictionary
// lists (plan.listIndices) carry their own quick replies, but the
// Botcake flow never reads envelope.quick_replies, so on the envelope
// path the user only ever saw the five fixed buttons. They now ride
// the Worker's direct send, like the word cards. Meta caps a message
// at 13 quick replies, so a 23-item level menu shows buttons for the
// first 13 and the rest stay pickable by number.
import test from "node:test";
import assert from "node:assert/strict";
import worker, { UserStore } from "../src/index.js";
import { MESSENGER_SEND_URL } from "../src/messenger.js";

const BOTCAKE_SECRET = "test-secret-for-botcake-brain";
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
    }), { BOTCAKE_SECRET, MESSENGER_PAGE_TOKEN: PAGE_TOKEN, USERS: kv, USER_STORE: kv });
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

function sendsWithReplies(calls) {
  return directTextSends(calls).filter((c) => Array.isArray(c.body.message.quick_replies) && c.body.message.quick_replies.length);
}

async function registeredKv() {
  const kv = fakeKv();
  kv.store.set(`user:msgr:${PSID}`, { name: "Tester" });
  return kv;
}

test("main menu: the 8 menu options arrive as buttons, envelope cleared", async () => {
  const kv = await registeredKv();
  const calls = [];
  const { envelope } = await postBotcake({ psid: PSID, text: "/learnhere" }, kv, calls);
  assert.equal(envelope.text, "", "menu text rides the direct send, not the envelope");
  assert.equal(envelope.quick_replies, "");
  const withReplies = sendsWithReplies(calls);
  assert.equal(withReplies.length, 1, "exactly one direct send carries the buttons");
  const replies = withReplies[0].body.message.quick_replies;
  assert.equal(replies.length, 8, "all 8 main-menu options are buttons");
  assert.ok(replies.every((r) => typeof r.payload === "string" && r.payload.startsWith("learn|")));
  assert.deepEqual(replies.map((r) => r.payload), [
    "learn|search",
    "learn|levels",
    "learn|certmenu",
    "learn|getcode",
    "learn|help",
    "learn|links",
    "learn|share",
    "learn|copticname",
  ]);
});

test("levels then level menu: 2 level buttons, then the 23-item menu capped at 13", async () => {
  const kv = await registeredKv();
  const calls = [];
  const levels = await postBotcake({ psid: PSID, text: "/learn" }, kv, calls);
  assert.equal(levels.envelope.text, "");
  const levelReplies = sendsWithReplies(calls)[0].body.message.quick_replies;
  assert.equal(levelReplies.length, 2, "two levels as buttons");
  assert.deepEqual(levelReplies.map((r) => r.payload), ["learn|level:m_learn_l1", "learn|level:m_learn_l2"]);

  calls.length = 0;
  const menu = await postBotcake({ psid: PSID, payload: "learn|level:m_learn_l1" }, kv, calls);
  assert.equal(menu.envelope.text, "", "level menu text rides the direct send");
  const menuReplies = sendsWithReplies(calls)[0].body.message.quick_replies;
  assert.equal(menuReplies.length, 13, "Meta cap: first 13 of 23 items as buttons");
  assert.equal(menuReplies[0].payload, "learn|getcode", "get-code stays first");
  assert.ok(menuReplies.every((r) => typeof r.title === "string" && r.title.length <= 20));
});

test("search list: the word options arrive as pick buttons, envelope cleared", async () => {
  const kv = await registeredKv();
  const calls = [];
  const { envelope } = await postBotcake({ psid: PSID, text: "مال" }, kv, calls);
  assert.equal(envelope.text, "", "list text rides the direct send, not the envelope");
  const withReplies = sendsWithReplies(calls);
  assert.equal(withReplies.length, 1, "exactly one direct send carries the buttons");
  const replies = withReplies[0].body.message.quick_replies;
  assert.ok(replies.length >= 1 && replies.length <= 13, "pick buttons within Meta cap");
  assert.ok(replies.some((r) => typeof r.payload === "string" && r.payload.startsWith("pick|")), "word picks are buttons");
});

test("word card: the fallback buttons are the slash commands", async () => {
  const kv = await registeredKv();
  const calls = [];
  await postBotcake({ psid: PSID, text: "مال" }, kv, calls);
  calls.length = 0;
  await postBotcake({ psid: PSID, text: "1" }, kv, calls);
  const withReplies = sendsWithReplies(calls);
  assert.ok(withReplies.length >= 1, "card direct send carries buttons");
  const replies = withReplies[withReplies.length - 1].body.message.quick_replies;
  assert.deepEqual(replies.map((r) => r.title), ["/start", "/learn", "/menu", "/random", "/contact"]);
  assert.deepEqual(replies.map((r) => r.payload), ["/start", "/learn", "/menu", "/random", "/contact"]);
});
