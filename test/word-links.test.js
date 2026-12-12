// /links is the 12-link list only (user correction 4 Dec 2026),
// /share is the v3 announcement + poster; word_<id> deep links — POST
// /botcake round-trips (the live Botcake path), plus the /menu wiring
// for /links. The word share line was removed 9 Dec 2026 by user order
// (no share link on word cards); word_<id> links still open the word.
// No live network: the Send API (typing indicator) is stubbed, the DO
// store is the same in-memory UserStore fake messenger.test.js uses.
import test from "node:test";
import assert from "node:assert/strict";
import worker, { UserStore } from "../src/index.js";
import { MESSENGER_SEND_URL } from "../src/messenger.js";
import { SHARE_CLOSING_TEXT, LINKS_TEXT, DONATE_TEXT } from "../src/messenger-parity.js";
import records from "../data/dictionary.json" with { type: "json" };

const BOTCAKE_SECRET = "test-botcake-secret";
const SENDER_ID = "987654321";

// ⲁⲅⲁⲡⲏⲧⲟⲥ has 4 meaning parts (حبيب، محبوب، مُحب، عزيز) — the
// multi-meaning word the «معنى آخر» test in messenger.test.js uses.
const AGAPETOS_ID = 25374;
const NO_RESULT_TEXT = "لا توجد نتائج حالياً لهذه الكلمة.";

function botcakeEnv() {
  return { BOTCAKE_SECRET, MESSENGER_PAGE_TOKEN: "test-page-token", USERS: fakeKv() };
}

// A Botcake env with the test user already registered, so word searches
// exercise search — not the new-user name gate (a brand-new user's
// first word gets the name prompt instead).
function registeredBotcakeEnv() {
  const kv = fakeKv();
  kv.store.set(`user:msgr:${SENDER_ID}`, { name: "اختبار المستخدم", registeredAt: "2026-11-23T00:00:00.000Z" });
  return { BOTCAKE_SECRET, USERS: kv };
}

// In-memory UserStore Durable Object (same shape as messenger.test.js).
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

// Stub the Send API (the typing indicator) — answer like Meta.
function stubFetch() {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ recipient_id: SENDER_ID, message_id: "mid.test-1" });
  return () => { globalThis.fetch = realFetch; };
}

async function postBotcake(body, envOverride) {
  const restore = stubFetch();
  try {
    const response = await worker.fetch(new Request("https://bot.test/botcake", {
      method: "POST",
      headers: { "content-type": "application/json", "x-botcake-secret": BOTCAKE_SECRET },
      body: JSON.stringify(body),
    }), envOverride);
    assert.equal(response.status, 200);
    return await response.json();
  } finally {
    restore();
  }
}

const envelopeText = (envelope) => [envelope.text, envelope.text2, envelope.text3].filter(Boolean).join("\n");

// Text the Worker sent directly via the Send API (8 Dec 2026 stale-echo
// fix: plain texts are direct-sent and cleared from the envelope, so the
// delivered content lives here, not in the envelope).
const deliveredText = (calls) => calls
  .filter((c) => c.url === MESSENGER_SEND_URL && typeof c.body?.message?.text === "string")
  .map((c) => c.body.message.text).join("\n");

// Record the Worker's direct Send API calls (the /links + /share flow
// direct-sends the announcement chunks, poster and closing line, and
// clears the envelope — like botcake-share-direct.test.js).
function recordingFetch(calls) {
  return async (url, options = {}) => {
    let body = null;
    try { body = JSON.parse(options.body ?? "null"); } catch { body = null; }
    calls.push({ url: String(url), body });
    return Response.json({ recipient_id: SENDER_ID, message_id: "mid.test-1" });
  };
}

async function postBotcakeRecorded(body, envOverride) {
  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = recordingFetch(calls);
  try {
    const response = await worker.fetch(new Request("https://bot.test/botcake", {
      method: "POST",
      headers: { "content-type": "application/json", "x-botcake-secret": BOTCAKE_SECRET },
      body: JSON.stringify(body),
    }), envOverride);
    assert.equal(response.status, 200);
    return { envelope: await response.json(), calls };
  } finally {
    globalThis.fetch = realFetch;
  }
}

// The /links flow, asserted on the recorded direct sends: the
// 12-link list in envelope chunks (the Worker direct-sends them via
// linksReply), no poster, no closing line — and the envelope cleared
// so the flow sends nothing.
function assertLinksFlow({ envelope, calls }) {
  assert.equal(envelope.text, "", "envelope text cleared after direct send");
  assert.equal(envelope.image_url, "", "envelope image cleared after direct send");
  const texts = calls.filter((c) => c.url === MESSENGER_SEND_URL && typeof c.body?.message?.text === "string");
  const images = calls.filter((c) => c.url === MESSENGER_SEND_URL && c.body?.message?.attachment?.type === "image");
  assert.equal(texts.map((t) => t.body.message.text).join("\n"), LINKS_TEXT, "direct texts rejoin to the verbatim links list");
  assert.equal(images.length, 0, "no poster image on /links");
  assert.ok(!texts.some((t) => t.body.message.text.includes("إطلاق النسخة الثانية")), "no announcement text on /links");
  assert.ok(!texts.some((t) => t.body.message.text.includes(SHARE_CLOSING_TEXT)), "no closing share-ask line on /links");
  const last = texts[texts.length - 1].body.message;
  assert.equal(last.quick_replies?.length, 5, "five fixed nav buttons on the last chunk");
  assert.deepEqual(last.quick_replies.map((q) => q.title), ["البداية", "تعلّم", "القائمة", "كلمة عشوائية", "تواصل معنا"]);
  for (const t of texts.slice(0, -1)) {
    assert.equal(t.body.message.quick_replies, undefined, "earlier chunks carry no quick replies");
  }
}

test("/links sends the 12-link list only: all 12 links, no announcement, no poster, no closing, envelope cleared", async () => {
  // Registered user, like the /share direct-send test: the linksReply
  // direct-send block skips first-ever users (their text rides the
  // first-ever direct send instead, and the envelope stays set).
  // registeredBotcakeEnv carries no page token, so the Send API calls
  // would fail and the envelope would stay set — add the token here
  // (the word-card tests rely on the token-less env as-is).
  const result = await postBotcakeRecorded({ psid: SENDER_ID, text: "/links" }, { ...registeredBotcakeEnv(), MESSENGER_PAGE_TOKEN: "test-page-token" });
  assertLinksFlow(result);
  const allDirect = result.calls
    .filter((c) => c.url === MESSENGER_SEND_URL && typeof c.body?.message?.text === "string")
    .map((c) => c.body.message.text).join("\n");
  assert.match(allDirect, /🔗 روابط القاموس القبطي Ⲭⲏⲙⲓ/u, "direct texts carry the links header");
  for (const url of [
    "https://is.gd/copticdictionary",
    "https://copticdictionry.neocities.org/",
    "https://t.me/Coptic_Dictionary_bot",
    "https://m.me/Copticdictionary",
    "https://wa.me/message/WSYPILDL7WV7C1",
    "https://copticdictionry.neocities.org/iphone",
    "https://is.gd/khmi_iphone_vid",
    "https://is.gd/khmi_windows",
    "https://is.gd/khmi_mac_m1",
    "https://is.gd/khmi_mac_intel",
    "https://is.gd/khmi_linux",
    "https://t.me/Coptic2_bot",
  ]) {
    assert.ok(allDirect.includes(url), `direct texts carry ${url}`);
  }
  assert.ok(!allDirect.includes("Ebram Merzik"), "no announcement signature on /links");
});

test("/donate sends the donate text whole in one direct message, envelope cleared", async () => {
  // Registered user with a page token, like the /links test: the
  // donateReply direct-send block needs the token to land (and clear
  // the envelope). Two lines fit one Messenger bubble — the test
  // would catch a regression to the envelope as a mismatch.
  const envOverride = { ...registeredBotcakeEnv(), MESSENGER_PAGE_TOKEN: "test-page-token" };
  const result = await postBotcakeRecorded({ psid: SENDER_ID, text: "/donate" }, envOverride);
  assert.equal(result.envelope.text, "", "envelope text cleared after direct send");
  assert.equal(result.envelope.text2, "", "envelope text2 cleared");
  assert.equal(result.envelope.text3, "", "envelope text3 cleared");
  assert.equal(result.envelope.has_text, "no");
  const texts = result.calls.filter((c) => c.url === MESSENGER_SEND_URL && typeof c.body?.message?.text === "string");
  assert.equal(texts.length, 1, "exactly one direct text send — the donate text is never split");
  assert.equal(texts[0].body.message.text, DONATE_TEXT, "the donate text verbatim, whole, unsplit");
  assert.ok(texts[0].body.message.text.includes("https://copticdictionry.neocities.org/donate"), "donate link is the Neocities donations page");
  assert.ok(!texts[0].body.message.text.includes("github.io/coptic-dictionary-web/donate"), "old GitHub Pages donate link is gone");
  assert.ok(!texts[0].body.message.text.includes("…"), "no envelope truncation marker");
  const last = texts[0].body.message;
  assert.equal(last.quick_replies?.length, 5, "five fixed nav buttons on the donate message");
  assert.deepEqual(last.quick_replies.map((q) => q.title), ["البداية", "تعلّم", "القائمة", "كلمة عشوائية", "تواصل معنا"]);
});

test("/menu lists روابط القاموس, and picking it (number 6 or payload) runs the /links flow", async () => {
  // Same token note as the /links test above: the links flow's direct
  // sends need a page token to land (and clear the envelope).
  const envOverride = { ...registeredBotcakeEnv(), MESSENGER_PAGE_TOKEN: "test-page-token" };
  const menu = await postBotcakeRecorded({ psid: SENDER_ID, text: "/menu" }, envOverride);
  assert.equal(menu.envelope.text, "", "menu envelope cleared after direct send");
  assert.ok(deliveredText(menu.calls).includes("6. 🔗 روابط القاموس"), "menu lists the links item");
  assert.ok(!deliveredText(menu.calls).includes("شارك الكلمة"), "menu carries no share line");
  const byNumber = await postBotcakeRecorded({ psid: SENDER_ID, text: "6" }, envOverride);
  assertLinksFlow(byNumber);
  const byPayload = await postBotcakeRecorded({ psid: SENDER_ID, text: "", payload: "learn|links" }, envOverride);
  assertLinksFlow(byPayload);
});

test("a word card carries no share line (removed 9 Dec 2026)", async () => {
  const envOverride = registeredBotcakeEnv();
  await postBotcake({ psid: SENDER_ID, text: "ⲁⲅⲁⲡⲏ" }, envOverride);
  const pick = await postBotcake({ psid: SENDER_ID, text: "2" }, envOverride);
  const first = envelopeText(pick);
  assert.ok(first.includes("حبيب"), "first card shows the first meaning");
  assert.ok(!first.includes("شارك الكلمة"), "initial card carries no share line");
  // Stepped-meaning card: same word, still no share line.
  const second = envelopeText(await postBotcake({ psid: SENDER_ID, text: "معنى آخر" }, envOverride));
  assert.ok(second.includes("محبوب"), "second step shows the second meaning");
  assert.ok(!second.includes("شارك الكلمة"), "stepped card carries no share line");
});

test("text word_<id> opens that word's card directly", async () => {
  const { envelope, calls } = await postBotcakeRecorded({ psid: SENDER_ID, text: `word_${AGAPETOS_ID}` }, botcakeEnv());
  const text = deliveredText(calls);
  assert.equal(envelope.text, "", "envelope cleared after direct send");
  assert.ok(text.includes("ⲁⲅⲁⲡⲏⲧⲟⲥ"), "card shows the word's Coptic headword");
  assert.ok(text.includes("حبيب"), "card shows the first meaning");
  assert.ok(!text.includes("شارك الكلمة"), "deep-linked card carries no share line");
});

test("text word_<id>_<lang> renders the card in that language", async () => {
  const { envelope, calls } = await postBotcakeRecorded({ psid: SENDER_ID, text: `word_${AGAPETOS_ID}_en` }, botcakeEnv());
  const text = deliveredText(calls);
  assert.equal(envelope.text, "", "envelope cleared after direct send");
  assert.ok(text.includes("beloved"), "English card shows the English translation");
  assert.ok(text.includes("Word:"), "English card uses English labels");
  assert.ok(!text.includes("شارك الكلمة"), "language card carries no share line");
});

test("payload word_<id> opens that word's card directly", async () => {
  const { envelope, calls } = await postBotcakeRecorded({ psid: SENDER_ID, text: "", payload: `word_${AGAPETOS_ID}` }, botcakeEnv());
  const text = deliveredText(calls);
  assert.equal(envelope.text, "", "envelope cleared after direct send");
  assert.ok(text.includes("ⲁⲅⲁⲡⲏⲧⲟⲥ"), "payload card shows the word's Coptic headword");
  assert.ok(!text.includes("شارك الكلمة"), "payload card carries no share line");
});

test("word_<unknown id> answers with the standard no-result text", async () => {
  const byText = await postBotcakeRecorded({ psid: SENDER_ID, text: "word_999999999" }, botcakeEnv());
  assert.equal(byText.envelope.text, "", "envelope cleared after direct send");
  assert.equal(deliveredText(byText.calls), NO_RESULT_TEXT);
  const byPayload = await postBotcakeRecorded({ psid: SENDER_ID, text: "", payload: "word_999999999" }, botcakeEnv());
  assert.equal(byPayload.envelope.text, "", "envelope cleared after direct send");
  assert.equal(deliveredText(byPayload.calls), NO_RESULT_TEXT);
});

test("the share line never appears on a suggestion list or on /menu", async () => {
  const envOverride = registeredBotcakeEnv();
  const list = await postBotcake({ psid: SENDER_ID, text: "ⲁⲅⲁⲡⲏ" }, envOverride);
  assert.ok(envelopeText(list).includes("اختر من الاقتراحات التالية:"), "search returns a suggestion list");
  assert.ok(!envelopeText(list).includes("شارك الكلمة"), "suggestion list carries no share line");
  const menu = await postBotcake({ psid: SENDER_ID, text: "/menu" }, envOverride);
  assert.ok(!envelopeText(menu).includes("شارك الكلمة"), "/menu carries no share line");
});

test("word_<id> resolves against the real dictionary ids", () => {
  const record = records.find((r) => Number(r.id) === AGAPETOS_ID);
  assert.ok(record, "the test word id exists in the dictionary");
  assert.equal(String(record.meaning).split("،")[0].trim(), "حبيب");
  assert.ok(!records.some((r) => Number(r.id) === 999999999), "the unknown test id has no record");
});
