// /donate usage tracking (10 Dec 2026, user-approved): one hit per
// /donate reply, POSTed to the Telegram Worker's /donate-hit AFTER the
// reply is sent — the slash command AND the FAQ phrases («أنا عايز
// أتبرع» / «أنا عايزة أتبرع») both ride the /botcake donateReply block,
// so both are counted here. Handler-level tests: drive the real
// /botcake handler with a fake UserStore and assert the hit POST (URL,
// method, Bearer header, payload shape, order after the reply) in the
// recorded fetch calls — plus unit tests for logDonateHit itself.
// A logging failure must never break or delay the reply.
import test from "node:test";
import assert from "node:assert/strict";
import worker, { UserStore } from "../src/index.js";
import { MESSENGER_SEND_URL } from "../src/messenger.js";
import { DONATE_TEXT } from "../src/messenger-parity.js";
import { logDonateHit, GETCODE_REGISTRY_BASE_URL, DONATE_HIT_PATH } from "../src/getcode.js";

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
    calls.push({ url: String(url), method: options.method ?? "GET", body, headers: options.headers ?? {} });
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
    if (u.includes(DONATE_HIT_PATH)) {
      if (donateHitFails) return new Response("upstream error", { status: 500 });
      return Response.json({ ok: true });
    }
    return Response.json({ recipient_id: PSID, message_id: "mid.test-1" });
  };
}

let donateHitFails = false;

async function postBotcake(body, kv, calls, opts = {}) {
  donateHitFails = Boolean(opts.donateHitFails);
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
    donateHitFails = false;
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

const donateHitCalls = (calls) => calls.filter((c) => String(c.url).includes(DONATE_HIT_PATH));
const directTextSends = (calls) => calls.filter((c) => c.url === MESSENGER_SEND_URL && typeof c.body?.message?.text === "string");

// A returning student WITH a code + name, so the hit can carry both.
function seedKnownStudent(kv) {
  kv.store.set(`user:msgr:${PSID}`, {
    name: "Tester",
    parity: { getcodeScreenshotCode: "44502222", getcodeScreenshotName: "Mina" },
  });
}


// ---------------------------------------------------------------------------
// Unit: logDonateHit (src/getcode.js) — same registry client as get-code.
// ---------------------------------------------------------------------------

test("logDonateHit: posts the contract payload with the Bearer secret", async () => {
  const seen = [];
  const fetchImpl = async (url, options = {}) => {
    seen.push({ url: String(url), options });
    return Response.json({ ok: true });
  };
  const ok = await logDonateHit(
    { code: "44502222", name: "Mina", ts: 1765380000000 },
    { baseUrl: GETCODE_REGISTRY_BASE_URL, secret: REGISTRY_SECRET, fetchImpl },
  );
  assert.equal(ok, true, "true on {ok:true}");
  assert.equal(seen.length, 1, "exactly one POST");
  assert.equal(seen[0].url, `${GETCODE_REGISTRY_BASE_URL}/donate-hit`, "the Telegram Worker /donate-hit");
  assert.equal(seen[0].options.method, "POST");
  assert.equal(seen[0].options.headers.authorization, `Bearer ${REGISTRY_SECRET}`, "the shared registry secret");
  assert.equal(seen[0].options.headers["content-type"], "application/json");
  assert.deepEqual(JSON.parse(seen[0].options.body), {
    platform: "messenger",
    event: "donate_command",
    code: "44502222",
    name: "Mina",
    ts: 1765380000000,
  }, "the contract payload, verbatim");
});

test("logDonateHit: omits blank code/name; no secret means no call", async () => {
  const seen = [];
  const fetchImpl = async (url, options = {}) => {
    seen.push({ url: String(url), options });
    return Response.json({ ok: true });
  };
  const ok = await logDonateHit(
    { code: "  ", name: "" },
    { baseUrl: GETCODE_REGISTRY_BASE_URL, secret: REGISTRY_SECRET, fetchImpl },
  );
  assert.equal(ok, true);
  assert.deepEqual(JSON.parse(seen[0].options.body), {
    platform: "messenger",
    event: "donate_command",
  }, "no empty code/name keys — an anonymous donor is still counted");
  const seen2 = [];
  const ok2 = await logDonateHit(
    { code: "44502222" },
    { baseUrl: GETCODE_REGISTRY_BASE_URL, secret: "", fetchImpl: async () => { seen2.push(1); return Response.json({ ok: true }); } },
  );
  assert.equal(ok2, false, "no secret: skipped, not attempted");
  assert.equal(seen2.length, 0, "no fetch without a secret");
});

test("logDonateHit: never throws — non-ok and fetch rejection both fail silent", async () => {
  const bad = await logDonateHit(
    { code: "44502222" },
    { baseUrl: GETCODE_REGISTRY_BASE_URL, secret: REGISTRY_SECRET, fetchImpl: async () => new Response("err", { status: 500 }) },
  );
  assert.equal(bad, false, "false on a 500, no throw");
  const down = await logDonateHit(
    { code: "44502222" },
    { baseUrl: GETCODE_REGISTRY_BASE_URL, secret: REGISTRY_SECRET, fetchImpl: async () => { throw new Error("network down"); } },
  );
  assert.equal(down, false, "false on a fetch rejection, no throw");
});

// ---------------------------------------------------------------------------
// E2E: the real /botcake handler — reply first, hit after, never breaking.
// ---------------------------------------------------------------------------

test("e2e /botcake: /donate logs one hit after the reply, with code + name", async () => {
  const kv = fakeKv();
  seedKnownStudent(kv);
  const calls = [];
  const { envelope } = await postBotcake({ psid: PSID, text: "/donate" }, kv, calls);
  assert.equal(envelope.text, "", "envelope cleared after the direct send");
  const direct = directTextSends(calls);
  assert.equal(direct.length, 1, "exactly one direct text send");
  assert.equal(direct[0].body.message.text, DONATE_TEXT, "the donate text verbatim");
  const hits = donateHitCalls(calls);
  assert.equal(hits.length, 1, "exactly one /donate-hit POST per /donate reply");
  const hit = hits[0];
  assert.equal(hit.url, `${GETCODE_REGISTRY_BASE_URL}/donate-hit`);
  assert.equal(hit.method, "POST");
  assert.equal(hit.headers.authorization, `Bearer ${REGISTRY_SECRET}`, "the shared secret, not the page token");
  assert.equal(hit.body.platform, "messenger");
  assert.equal(hit.body.event, "donate_command");
  assert.equal(hit.body.code, "44502222", "the student's code from the record");
  assert.equal(hit.body.name, "Mina", "the student's name from the record");
  assert.equal(typeof hit.body.ts, "number", "a timestamp rides along");
  assert.ok(!("psid" in hit.body) && !JSON.stringify(hit.body).includes(PSID), "no PSID in the hit");
  const replyIdx = calls.indexOf(direct[0]);
  const hitIdx = calls.indexOf(hit);
  assert.ok(hitIdx > replyIdx, "the hit is POSTed AFTER the reply is sent");
});

test("e2e /botcake: FAQ donate phrase logs the same hit (no code, name only)", async () => {
  const kv = fakeKv();
  seedReturningUser(kv); // { name: "Tester" } — no code on record
  const calls = [];
  const { envelope } = await postBotcake({ psid: PSID, text: "أنا عايزة أتبرع" }, kv, calls);
  assert.equal(envelope.text, "", "envelope cleared after the direct send");
  const direct = directTextSends(calls);
  assert.equal(direct.length, 1, "exactly one direct text send");
  assert.equal(direct[0].body.message.text, DONATE_TEXT, "the FAQ phrase gets the donate text itself");
  const hits = donateHitCalls(calls);
  assert.equal(hits.length, 1, "exactly one hit for the FAQ phrase too");
  assert.equal(hits[0].body.platform, "messenger");
  assert.equal(hits[0].body.event, "donate_command");
  assert.equal(hits[0].body.name, "Tester", "the registered name rides along");
  assert.ok(!("code" in hits[0].body), "no code key when the student has none");
});

test("e2e /botcake: a failing /donate-hit still sends the reply, once, unchanged", async () => {
  const kv = fakeKv();
  seedKnownStudent(kv);
  const calls = [];
  const { envelope } = await postBotcake({ psid: PSID, text: "/donate" }, kv, calls, { donateHitFails: true });
  assert.equal(envelope.text, "", "envelope cleared after the direct send");
  const direct = directTextSends(calls);
  assert.equal(direct.length, 1, "exactly one direct text send despite the logging failure");
  assert.equal(direct[0].body.message.text, DONATE_TEXT, "the donate text verbatim, unaffected");
  const hits = donateHitCalls(calls);
  assert.equal(hits.length, 1, "the hit was still attempted once — no retry storm");
});

test("e2e /botcake: no donate hit on a non-donate turn", async () => {
  const kv = fakeKv();
  seedKnownStudent(kv);
  const calls = [];
  await postBotcake({ psid: PSID, text: "عايز اتعلم قبطي" }, kv, calls);
  assert.equal(donateHitCalls(calls).length, 0, "learning turns log nothing");
});
